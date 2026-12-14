from decimal import Decimal

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q
from django.utils import timezone

from config.texto import clave


class EstadoCompra(models.TextChoices):
    PENDIENTE = 'pendiente'
    COMPLETADA = 'completada'
    CANCELADA = 'cancelada'


class EstadoItem(models.TextChoices):
    DISPONIBLE = 'disponible'
    VENDIDO = 'vendido'
    RESERVADO = 'reservado'
    DEFECTUOSO = 'defectuoso'
    DEVUELTO = 'devuelto'
    DEVUELTO_PROVEEDOR = 'devuelto_proveedor'


class TipoUbicacion(models.TextChoices):
    SUCURSAL = 'sucursal'
    ALMACEN = 'almacen'


class Ubicacion(models.Model):
    """Dónde está físicamente una pieza: una sucursal (vende) o un almacén (guarda)."""
    nombre = models.CharField(max_length=100)
    tipo = models.CharField(max_length=20, choices=TipoUbicacion)
    direccion = models.CharField(max_length=255, blank=True)
    horario = models.CharField(max_length=255, blank=True, help_text='Se muestra en la tienda pública.')
    activo = models.BooleanField(default=True)

    class Meta:
        db_table = 'ubicaciones'
        constraints = [
            models.CheckConstraint(condition=Q(tipo__in=TipoUbicacion.values), name='ubicacion_tipo_valido'),
            models.UniqueConstraint(clave('nombre'), name='ubicacion_nombre_unico'),
        ]

    def __str__(self):
        return self.nombre


class Compra(models.Model):
    proveedor = models.ForeignKey('proveedores.Proveedor', on_delete=models.PROTECT, related_name='compras')
    ubicacion = models.ForeignKey(Ubicacion, on_delete=models.PROTECT, related_name='compras', help_text='Destino de las piezas compradas.')
    fecha_compra = models.DateTimeField(default=timezone.now)
    numero_factura = models.CharField(max_length=50, blank=True)
    total = models.DecimalField(max_digits=12, decimal_places=2)
    estado = models.CharField(max_length=20, choices=EstadoCompra, default=EstadoCompra.COMPLETADA)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'compras'
        constraints = [
            models.CheckConstraint(condition=Q(total__gte=0), name='compra_total_gte_0'),
            models.CheckConstraint(condition=Q(estado__in=EstadoCompra.values), name='compra_estado_valido'),
        ]


class CompraDetalle(models.Model):
    compra = models.ForeignKey(Compra, on_delete=models.CASCADE, related_name='detalles')
    producto = models.ForeignKey('catalogo.Producto', on_delete=models.PROTECT)
    cantidad = models.PositiveIntegerField()
    precio_unitario_compra = models.DecimalField(max_digits=10, decimal_places=2, help_text='Siempre en Bs. Si hay `precio_usd`, lo calcula el servidor.')
    # Solo si se compró en dólares: el precio pactado y los Bs por dólar de ese día.
    precio_usd = models.DecimalField(max_digits=7, decimal_places=2, null=True, blank=True, validators=[MinValueValidator(0)])
    tipo_cambio = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True, validators=[MinValueValidator(Decimal('0.01'))])
    cambio = models.ForeignKey('CambioCompra', null=True, blank=True, on_delete=models.PROTECT, related_name='recibidos')

    class Meta:
        db_table = 'compra_detalle'
        constraints = [
            models.CheckConstraint(condition=Q(cantidad__gt=0), name='compra_detalle_cantidad_gt_0'),
            models.CheckConstraint(condition=Q(precio_unitario_compra__gte=0), name='compra_detalle_precio_gte_0'),
            models.CheckConstraint(condition=Q(precio_usd__isnull=True, tipo_cambio__isnull=True) | Q(precio_usd__gte=0, tipo_cambio__gt=0), name='compra_detalle_usd_con_cambio'),
        ]


class Item(models.Model):
    """Una unidad física."""
    id = models.BigAutoField(primary_key=True)
    producto = models.ForeignKey('catalogo.Producto', on_delete=models.PROTECT, related_name='items')
    ubicacion = models.ForeignKey(Ubicacion, on_delete=models.PROTECT, related_name='items')
    codigo_unico = models.CharField(max_length=100, unique=True)
    compra_detalle = models.ForeignKey(CompraDetalle, null=True, blank=True, on_delete=models.SET_NULL, related_name='items')
    estado = models.CharField(max_length=20, choices=EstadoItem, default=EstadoItem.DISPONIBLE)
    segunda_mano = models.BooleanField(default=False)
    num_serie_fabricante = models.CharField(max_length=100, blank=True)
    fecha_entrada = models.DateTimeField(auto_now_add=True)
    fecha_venta = models.DateTimeField(null=True, blank=True)
    notas = models.TextField(blank=True)
    cambio_compra = models.ForeignKey('CambioCompra', null=True, blank=True, on_delete=models.PROTECT, related_name='devueltos')

    class Meta:
        db_table = 'inventario'
        indexes = [models.Index(fields=['producto', 'estado', 'ubicacion'])]
        constraints = [models.CheckConstraint(condition=Q(estado__in=EstadoItem.values), name='item_estado_valido')]

    def __str__(self):
        return self.codigo_unico


class SecuenciaCodigo(models.Model):
    producto = models.OneToOneField('catalogo.Producto', primary_key=True, on_delete=models.CASCADE)
    ultimo_numero = models.BigIntegerField(default=0)

    class Meta:
        db_table = 'secuencias_codigos'


class CambioCompra(models.Model):
    """Piezas que se le entregan al proveedor a cambio de otras. `diferencia` = lo que se le paga de más."""
    compra = models.ForeignKey(Compra, on_delete=models.PROTECT, related_name='cambios')
    ubicacion = models.ForeignKey(Ubicacion, on_delete=models.PROTECT, related_name='cambios_compra', help_text='Destino de las piezas recibidas.')
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='cambios_compra')
    fecha = models.DateTimeField(default=timezone.now)
    motivo = models.TextField(blank=True)
    valor_devuelto = models.DecimalField(max_digits=12, decimal_places=2)
    valor_nuevo = models.DecimalField(max_digits=12, decimal_places=2)
    diferencia = models.DecimalField(max_digits=12, decimal_places=2)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'cambios_compra'
        constraints = [models.CheckConstraint(condition=Q(diferencia__gte=0), name='cambio_compra_diferencia_gte_0')]


class Traspaso(models.Model):
    """Mueve piezas de una ubicación a otra (p. ej. almacén → sucursal)."""
    origen = models.ForeignKey(Ubicacion, on_delete=models.PROTECT, related_name='traspasos_salida')
    destino = models.ForeignKey(Ubicacion, on_delete=models.PROTECT, related_name='traspasos_entrada')
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='traspasos')
    fecha = models.DateTimeField(default=timezone.now)
    notas = models.TextField(blank=True)
    items = models.ManyToManyField(Item, db_table='traspaso_detalle', related_name='traspasos')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'traspasos'
        constraints = [models.CheckConstraint(condition=~Q(origen=models.F('destino')), name='traspaso_origen_distinto_destino')]
