from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone


class TipoVenta(models.TextChoices):
    TIENDA = 'tienda'
    ONLINE = 'online'


class EstadoVenta(models.TextChoices):
    COMPLETADA = 'completada'
    CANCELADA = 'cancelada'


class Venta(models.Model):
    fecha_venta = models.DateTimeField(default=timezone.now)
    vendedor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='ventas')
    sucursal = models.ForeignKey('inventario.Ubicacion', on_delete=models.PROTECT, related_name='ventas')
    tipo = models.CharField(max_length=10, choices=TipoVenta, default=TipoVenta.TIENDA)
    total = models.DecimalField(max_digits=12, decimal_places=2)
    estado = models.CharField(max_length=20, choices=EstadoVenta, default=EstadoVenta.COMPLETADA)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'ventas'
        constraints = [
            models.CheckConstraint(condition=Q(total__gte=0), name='venta_total_gte_0'),
            models.CheckConstraint(condition=Q(tipo__in=TipoVenta.values), name='venta_tipo_valido'),
            models.CheckConstraint(condition=Q(estado__in=EstadoVenta.values), name='venta_estado_valido'),
        ]


class VentaDetalle(models.Model):
    venta = models.ForeignKey(Venta, on_delete=models.CASCADE, related_name='detalles')
    item = models.ForeignKey('inventario.Item', on_delete=models.PROTECT, related_name='ventas')
    precio_unitario_aplicado = models.DecimalField(max_digits=10, decimal_places=2)
    descuento = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    cambio = models.ForeignKey('CambioVenta', null=True, blank=True, on_delete=models.PROTECT, related_name='nuevos')
    devuelto_en = models.ForeignKey('CambioVenta', null=True, blank=True, on_delete=models.PROTECT, related_name='devueltos')

    class Meta:
        db_table = 'venta_detalle'
        constraints = [
            models.CheckConstraint(condition=Q(precio_unitario_aplicado__gte=0), name='venta_detalle_precio_gte_0'),
            models.CheckConstraint(condition=Q(descuento__gte=0), name='venta_detalle_descuento_gte_0'),
        ]


class CambioVenta(models.Model):
    """El cliente entrega piezas de la venta y se lleva otras. `diferencia` = lo que paga de más."""
    venta = models.ForeignKey(Venta, on_delete=models.PROTECT, related_name='cambios')
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='cambios_venta')
    fecha = models.DateTimeField(default=timezone.now)
    motivo = models.TextField(blank=True)
    valor_devuelto = models.DecimalField(max_digits=12, decimal_places=2)
    valor_nuevo = models.DecimalField(max_digits=12, decimal_places=2)
    diferencia = models.DecimalField(max_digits=12, decimal_places=2)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'cambios_venta'
        constraints = [models.CheckConstraint(condition=Q(diferencia__gte=0), name='cambio_venta_diferencia_gte_0')]
