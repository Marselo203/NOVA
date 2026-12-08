from django.contrib.postgres.expressions import ArraySubquery
from django.db.models import Count, OuterRef, Q
from django.db.models.functions import JSONObject

from inventario.models import EstadoItem, Item, TipoUbicacion, Ubicacion


def sucursales_activas():
    return Ubicacion.objects.filter(tipo=TipoUbicacion.SUCURSAL, activo=True)


def stock_por_ubicacion():
    """Anotación para Producto: [{'ubicacion': id, 'stock': n}], sin las ubicaciones en cero."""
    return ArraySubquery(
        Item.objects.filter(producto=OuterRef('pk'), estado=EstadoItem.DISPONIBLE)
        .order_by().values('ubicacion').annotate(n=Count('id')).order_by('ubicacion')
        .values(fila=JSONObject(ubicacion='ubicacion', stock='n'))
    )


def agotados(productos, sucursales):
    """Productos sin piezas disponibles en al menos una de `sucursales` (lista de ids)."""
    con_stock = Count('items__ubicacion', distinct=True, filter=Q(items__estado=EstadoItem.DISPONIBLE, items__ubicacion__in=sucursales))
    return productos.annotate(sucursales_con_stock=con_stock).filter(sucursales_con_stock__lt=len(sucursales))
