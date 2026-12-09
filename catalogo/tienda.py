"""Tienda pública: solo lectura y sin login. Los campos se listan uno por uno: nada nuevo del modelo se publica solo."""
from django.db.models import Prefetch
from django.utils.decorators import method_decorator
from django.views.decorators.cache import cache_page
from rest_framework import mixins, serializers, viewsets
from rest_framework.permissions import AllowAny

from inventario.models import EstadoItem, Item, TipoUbicacion, Ubicacion

from .models import Producto
from .serializers import ConsolaExtSerializer, ProductoFotoSerializer, VideojuegoExtSerializer

SUCURSALES = Ubicacion.objects.filter(tipo=TipoUbicacion.SUCURSAL, activo=True).order_by('nombre')


class SucursalTiendaSerializer(serializers.ModelSerializer):
    class Meta:
        model = Ubicacion
        fields = ['id', 'nombre', 'direccion', 'horario']


class DisponibilidadSerializer(serializers.Serializer):
    sucursal = serializers.IntegerField(source='ubicacion_id')
    segunda_mano = serializers.BooleanField()


class ProductoTiendaSerializer(serializers.ModelSerializer):
    rubro = serializers.CharField(source='tipo.codigo')
    rubro_nombre = serializers.CharField(source='tipo.nombre')
    plataformas = serializers.SlugRelatedField(slug_field='nombre', many=True, read_only=True)
    videojuego = VideojuegoExtSerializer(read_only=True, allow_null=True)
    consola = ConsolaExtSerializer(read_only=True, allow_null=True)
    fotos = ProductoFotoSerializer(many=True, read_only=True)
    incluye = serializers.SerializerMethodField()
    disponibilidad = DisponibilidadSerializer(source='en_sucursales', many=True, help_text='Dónde hay al menos una pieza; no revela cantidades.')

    class Meta:
        model = Producto
        fields = [
            'id', 'codigo_sku', 'nombre', 'marca', 'modelo', 'descripcion', 'precio_unitario', 'precio_segunda_mano', 'rubro', 'rubro_nombre',
            'plataformas', 'videojuego', 'consola', 'fotos', 'incluye', 'disponibilidad',
        ]
        read_only_fields = fields

    def get_incluye(self, producto) -> list[str]:
        items = producto.contenido.get('items') if isinstance(producto.contenido, dict) else None
        return [str(i) for i in items] if isinstance(items, list) else []


# Cada visita a la tienda pide el catálogo completo: se arma una vez por minuto, no en cada visita.
# El navegador también lo guarda ese minuto. Un cambio de precio o stock tarda hasta 1 minuto en verse.
@method_decorator(cache_page(60), name='list')
class Publica(mixins.ListModelMixin, viewsets.GenericViewSet):
    authentication_classes = []  # un token vencido del panel no debe dar 401 en la tienda
    permission_classes = [AllowAny]


class ProductoTiendaViewSet(Publica):
    """Catálogo público: productos activos, del más nuevo al más antiguo."""
    serializer_class = ProductoTiendaSerializer
    queryset = (
        Producto.objects.filter(activo=True, tipo__activo=True)
        .select_related('tipo', 'videojuego', 'consola')
        .prefetch_related('plataformas', 'fotos', Prefetch(
            'items', to_attr='en_sucursales',
            # Una fila por producto, sucursal y estado (nuevo/usado), no una por pieza.
            queryset=Item.objects.filter(estado=EstadoItem.DISPONIBLE, ubicacion__in=SUCURSALES.order_by())
            .order_by('producto', 'ubicacion_id', 'segunda_mano').distinct('producto', 'ubicacion_id', 'segunda_mano'),
        ))
        .order_by('-id')
    )


class SucursalTiendaViewSet(Publica):
    serializer_class = SucursalTiendaSerializer
    queryset = SUCURSALES
