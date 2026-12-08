from datetime import timedelta

from django.db.models import Count, DecimalField, ExpressionWrapper, F, Q, Sum
from django.db.models.functions import TruncDate
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers, viewsets
from rest_framework.response import Response

from catalogo.models import Producto
from catalogo.stock import agotados, stock_por_ubicacion, sucursales_activas
from inventario.models import EstadoItem, Item, TipoUbicacion, Ubicacion
from ventas.models import CambioVenta, EstadoVenta, Venta, VentaDetalle

from .permisos import JEFE, VENDEDOR, es_jefe, permitir


class _Total(serializers.Serializer):
    total = serializers.DecimalField(max_digits=14, decimal_places=2)
    cantidad = serializers.IntegerField()


class _Dia(_Total):
    dia = serializers.DateField()


class _Nombre(_Total):
    nombre = serializers.CharField()


class _Producto(serializers.Serializer):
    nombre = serializers.CharField()
    unidades = serializers.IntegerField()
    total = serializers.DecimalField(max_digits=14, decimal_places=2)


class _Stock(serializers.Serializer):
    nombre = serializers.CharField()
    tipo = serializers.CharField()
    stock = serializers.IntegerField()


class _StockBajo(serializers.Serializer):
    id = serializers.IntegerField()
    codigo_sku = serializers.CharField()
    nombre = serializers.CharField()
    stock = serializers.IntegerField()


class _Reponer(serializers.Serializer):
    id = serializers.IntegerField()
    nombre = serializers.CharField()
    agotado_en = serializers.ListField(child=serializers.CharField())
    almacen = serializers.IntegerField(help_text='Piezas disponibles en almacenes.')


def _reponer(sucursales):
    """Productos agotados en alguna de `sucursales` ({id: nombre}); primero los que se pueden traer del almacén."""
    almacenes = set(Ubicacion.objects.filter(tipo=TipoUbicacion.ALMACEN).values_list('id', flat=True))
    en_almacen = Count('items', filter=Q(items__estado=EstadoItem.DISPONIBLE, items__ubicacion__in=almacenes))
    productos = agotados(Producto.objects.filter(activo=True), list(sucursales)).annotate(almacen=en_almacen, stock_ubicaciones=stock_por_ubicacion())
    filas = []
    for p in productos.order_by('-almacen', 'nombre')[:8]:
        con_stock = {f['ubicacion'] for f in p.stock_ubicaciones}
        filas.append({'id': p.id, 'nombre': p.nombre, 'almacen': p.almacen, 'agotado_en': [n for i, n in sucursales.items() if i not in con_stock]})
    return filas


class DashboardSerializer(serializers.Serializer):
    desde = serializers.DateField()
    hasta = serializers.DateField()
    ventas = _Total()
    ventas_hoy = _Total()
    ticket_promedio = serializers.DecimalField(max_digits=14, decimal_places=2)
    ganancia = serializers.DecimalField(max_digits=14, decimal_places=2, allow_null=True, help_text='Solo jefe/admin.')
    cambios = serializers.IntegerField()
    por_dia = _Dia(many=True)
    por_sucursal = _Nombre(many=True)
    por_vendedor = _Nombre(many=True)
    top_productos = _Producto(many=True)
    stock_por_ubicacion = _Stock(many=True)
    stock_bajo = _StockBajo(many=True)
    reponer = _Reponer(many=True)


def _resumen(qs):
    r = qs.aggregate(total=Sum('total'), cantidad=Count('id'))
    return {'total': r['total'] or 0, 'cantidad': r['cantidad']}


class DashboardViewSet(viewsets.ViewSet):
    """Métricas del periodo. Un vendedor solo ve sus propias ventas y no ve la ganancia."""
    permisos = permitir({JEFE, VENDEDOR}, 'list')

    @extend_schema(
        responses=DashboardSerializer,
        parameters=[OpenApiParameter('desde', str), OpenApiParameter('hasta', str), OpenApiParameter('sucursal', int), OpenApiParameter('umbral', int, description='Stock bajo: <= umbral (por defecto 2).')],
    )
    def list(self, request):
        p = request.query_params
        hoy = timezone.localdate()
        desde = p.get('desde') or (hoy - timedelta(days=29)).isoformat()
        hasta = p.get('hasta') or hoy.isoformat()
        jefe = es_jefe(request.user)

        ventas = Venta.objects.filter(estado=EstadoVenta.COMPLETADA)
        if not jefe:
            ventas = ventas.filter(vendedor=request.user)
        if sucursal := p.get('sucursal'):
            ventas = ventas.filter(sucursal=sucursal)
        periodo = ventas.filter(fecha_venta__date__gte=desde, fecha_venta__date__lte=hasta)
        # Lo que el cliente se llevó (sin lo entregado en cambios).
        vigentes = VentaDetalle.objects.filter(venta__in=periodo, devuelto_en__isnull=True)
        neto = ExpressionWrapper(F('precio_unitario_aplicado') - F('descuento'), output_field=DecimalField())

        resumen = _resumen(periodo)
        ganancia = None
        if jefe:
            costo = ExpressionWrapper(F('precio_unitario_aplicado') - F('descuento') - F('item__compra_detalle__precio_unitario_compra'), output_field=DecimalField())
            ganancia = vigentes.aggregate(g=Sum(costo))['g'] or 0

        disponibles = Item.objects.filter(estado=EstadoItem.DISPONIBLE)
        sucursales = sucursales_activas().order_by('nombre')
        if sucursal:
            sucursales = sucursales.filter(pk=sucursal)
        umbral = int(p.get('umbral') or 2)
        data = {
            'desde': desde, 'hasta': hasta,
            'ventas': resumen,
            'ventas_hoy': _resumen(ventas.filter(fecha_venta__date=hoy)),
            'ticket_promedio': resumen['total'] / resumen['cantidad'] if resumen['cantidad'] else 0,
            'ganancia': ganancia,
            'cambios': CambioVenta.objects.filter(venta__in=ventas, fecha__date__gte=desde, fecha__date__lte=hasta).count(),
            'por_dia': periodo.annotate(dia=TruncDate('fecha_venta')).values('dia').annotate(total=Sum('total'), cantidad=Count('id')).order_by('dia'),
            'por_sucursal': periodo.values(nombre=F('sucursal__nombre')).annotate(total=Sum('total'), cantidad=Count('id')).order_by('-total'),
            'por_vendedor': periodo.values(nombre=F('vendedor__username')).annotate(total=Sum('total'), cantidad=Count('id')).order_by('-total'),
            'top_productos': vigentes.values(nombre=F('item__producto__nombre')).annotate(unidades=Count('id'), total=Sum(neto)).order_by('-unidades', '-total')[:10],
            'stock_por_ubicacion': disponibles.values(nombre=F('ubicacion__nombre'), tipo=F('ubicacion__tipo')).annotate(stock=Count('id')).order_by('nombre'),
            'stock_bajo': Producto.objects.filter(activo=True)
                .annotate(stock=Count('items', filter=Q(items__estado=EstadoItem.DISPONIBLE)))
                .filter(stock__lte=umbral).order_by('stock', 'nombre').values('id', 'codigo_sku', 'nombre', 'stock')[:20],
            'reponer': _reponer(dict(sucursales.values_list('id', 'nombre'))),
        }
        return Response(DashboardSerializer(data).data)
