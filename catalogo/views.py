from django.contrib.postgres.search import SearchQuery
from django.db import transaction
from django.db.models import Case, Count, F, Q, Value, When
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response

from config.api import FiltrosMixin
from config.permisos import ESCRITURA, JEFE, LECTURA, VENDEDOR, es_admin, permitir
from inventario.models import EstadoItem, Item

from .models import MAX_FOTOS, Categoria, HistorialPrecio, Plataforma, Producto, ProductoFoto, TipoProducto, normalizar_barras
from .serializers import CategoriaSerializer, HistorialPrecioSerializer, PlataformaSerializer, ProductoFotoSerializer, ProductoSerializer, TipoProductoSerializer
from .stock import agotados, stock_por_ubicacion, sucursales_activas


class TipoProductoViewSet(FiltrosMixin, viewsets.ModelViewSet):
    queryset = TipoProducto.objects.order_by('nombre')
    serializer_class = TipoProductoSerializer
    permisos = permitir({JEFE, VENDEDOR}, *LECTURA) | permitir({JEFE}, *ESCRITURA)
    filtros = {'activo': 'activo'}


class CategoriaViewSet(FiltrosMixin, viewsets.ModelViewSet):
    queryset = Categoria.objects.order_by('nombre')
    serializer_class = CategoriaSerializer
    permisos = permitir({JEFE, VENDEDOR}, *LECTURA) | permitir({JEFE}, *ESCRITURA)
    filtros = {'padre': 'padre'}
    filtros_extra = ('raiz',)

    def get_queryset(self):
        qs = super().get_queryset()
        return qs.filter(padre__isnull=True) if self.request.query_params.get('raiz') == 'true' else qs


class PlataformaViewSet(viewsets.ModelViewSet):
    queryset = Plataforma.objects.order_by('nombre')
    serializer_class = PlataformaSerializer
    permisos = permitir({JEFE, VENDEDOR}, *LECTURA) | permitir({JEFE}, *ESCRITURA)


class StockUbicacionSerializer(serializers.Serializer):
    ubicacion = serializers.IntegerField()
    ubicacion__nombre = serializers.CharField()
    ubicacion__tipo = serializers.CharField()
    stock = serializers.IntegerField()


class ProductoViewSet(FiltrosMixin, viewsets.ModelViewSet):
    """?q= busca por texto completo y por coincidencia parcial de SKU o nombre, y por código de barras exacto. ?ubicacion= hace que `stock` sea el de esa ubicación.
    ?agotado=true deja los que faltan en alguna sucursal activa. ?orden=disponibles pone primero los que tienen stock;
    ?orden=precio / -precio, del más barato al más caro o al revés. ?genero= busca dentro del género del videojuego."""
    queryset = Producto.objects.select_related('tipo', 'videojuego', 'consola').prefetch_related('plataformas', 'fotos').order_by('nombre')
    serializer_class = ProductoSerializer
    permisos = permitir({JEFE, VENDEDOR}, *LECTURA, 'stock') | permitir({JEFE}, *ESCRITURA, 'subir_foto', 'borrar_foto', 'foto_principal')
    filtros = {'tipo': 'tipo__codigo', 'categoria': 'categoria', 'plataforma': 'plataformas', 'marca': 'marca__sin_acentos__iexact', 'activo': 'activo',
               'genero': 'videojuego__genero__sin_acentos__icontains', 'precio_min': 'precio_unitario__gte', 'precio_max': 'precio_unitario__lte'}
    filtros_extra = ('q', 'ubicacion', 'agotado', 'orden')

    def get_queryset(self):
        disponibles = Q(items__estado=EstadoItem.DISPONIBLE)
        if ubicacion := self.request.query_params.get('ubicacion'):
            disponibles &= Q(items__ubicacion=ubicacion)
        qs = super().get_queryset().annotate(stock=Count('items', filter=disponibles), stock_ubicaciones=stock_por_ubicacion())
        if self.request.query_params.get('agotado') == 'true':
            qs = agotados(qs, list(sucursales_activas().values_list('id', flat=True)))
        orden = self.request.query_params.get('orden')
        if orden == 'disponibles':
            qs = qs.order_by(Case(When(stock__gt=0, then=Value(0)), default=Value(1)), 'nombre')
        elif orden in ('precio', '-precio'):
            qs = qs.order_by(orden.replace('precio', 'precio_unitario'), 'nombre')
        if q := self.request.query_params.get('q'):
            qs = qs.filter(
                Q(palabras_clave=SearchQuery(q, config='spanish', search_type='websearch'))
                | Q(codigo_sku__icontains=q)
                | Q(nombre__sin_acentos__icontains=q)
                | Q(codigo_barras=normalizar_barras(q))
            )
        return qs

    @extend_schema(responses=StockUbicacionSerializer(many=True))
    @action(detail=True)
    def stock(self, request, pk=None):
        """Piezas disponibles de este producto en cada ubicación."""
        filas = (
            Item.objects.filter(producto=self.get_object(), estado=EstadoItem.DISPONIBLE)
            .values('ubicacion', 'ubicacion__nombre', 'ubicacion__tipo')
            .annotate(stock=Count('id'))
            .order_by('ubicacion__nombre')
        )
        return Response(StockUbicacionSerializer(filas, many=True).data)


    @extend_schema(request={'multipart/form-data': ProductoFotoSerializer}, responses={201: ProductoFotoSerializer})
    @action(detail=True, methods=['post'], url_path='fotos', parser_classes=[MultiPartParser])
    @transaction.atomic
    def subir_foto(self, request, pk=None):
        """Agrega una foto en la primera posición libre (máx. 3)."""
        producto = Producto.objects.select_for_update().get(pk=self.get_object().pk)
        serializer = ProductoFotoSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        libres = set(range(MAX_FOTOS)) - set(producto.fotos.values_list('orden', flat=True))
        if not libres:
            raise ValidationError({'imagen': [f'Máximo {MAX_FOTOS} fotos por producto. Elimina una primero.']})
        serializer.save(producto=producto, orden=min(libres))
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @extend_schema(request=None, responses={204: None})
    @action(detail=True, methods=['delete'], url_path=r'fotos/(?P<foto_id>\d+)')
    @transaction.atomic
    def borrar_foto(self, request, pk=None, foto_id=None):
        """Si se borra la principal, la siguiente pasa a serlo."""
        producto = self.get_object()
        ProductoFoto.objects.filter(producto=producto, pk=foto_id).delete()
        for orden, foto in enumerate(producto.fotos.order_by('orden')):
            ProductoFoto.objects.filter(pk=foto.pk).update(orden=orden)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(request=None, responses=ProductoFotoSerializer(many=True))
    @action(detail=True, methods=['post'], url_path=r'fotos/(?P<foto_id>\d+)/principal')
    @transaction.atomic
    def foto_principal(self, request, pk=None, foto_id=None):
        """Pone esta foto primera; las demás conservan su orden relativo."""
        producto = self.get_object()
        fotos = list(producto.fotos.order_by('orden'))
        elegida = next((f for f in fotos if f.pk == int(foto_id)), None)
        if elegida is None:
            raise ValidationError({'detail': 'La foto no es de este producto.'})
        # El índice único es diferible: los cruces de posición se validan al final de la transacción.
        for orden, foto in enumerate([elegida] + [f for f in fotos if f is not elegida]):
            ProductoFoto.objects.filter(pk=foto.pk).update(orden=orden)
        return Response(ProductoFotoSerializer(producto.fotos.order_by('orden'), many=True).data)

class HistorialPrecioViewSet(FiltrosMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """Solo consulta: se registra solo al crear un producto o cambiar sus precios."""
    queryset = HistorialPrecio.objects.select_related('producto', 'usuario').order_by('-fecha', '-id')
    serializer_class = HistorialPrecioSerializer
    permisos = permitir({JEFE}, *LECTURA)
    filtros = {'producto': 'producto', 'usuario': 'usuario', 'desde': 'fecha__date__gte', 'hasta': 'fecha__date__lte'}

    def get_queryset(self):
        qs = super().get_queryset()
        # Si solo cambió el precio por mayor, a quien no es admin la fila no le diría nada.
        return qs if es_admin(self.request.user) else qs.exclude(precio_unitario_anterior=F('precio_unitario'))
