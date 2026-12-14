from decimal import Decimal

from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q

from config.texto import clave


class Proveedor(models.Model):
    nombre = models.CharField(max_length=255)
    fecha_contacto = models.DateField(null=True, blank=True)
    activo = models.BooleanField(default=True)
    tipo_cambio = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True, validators=[MinValueValidator(Decimal('0.01'))], help_text='Bs por dólar con este proveedor. Es el valor inicial de sus próximas compras.')
    productos = models.ManyToManyField('catalogo.Producto', through='ProductoProveedor', related_name='proveedores')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'proveedores'
        constraints = [models.UniqueConstraint(clave('nombre'), name='proveedor_nombre_unico')]

    def __str__(self):
        return self.nombre


class Contacto(models.Model):
    proveedor = models.ForeignKey(Proveedor, on_delete=models.CASCADE, related_name='contactos')
    nombre = models.CharField(max_length=100)
    telefono = models.CharField(max_length=20, blank=True)
    correo = models.EmailField(max_length=100, blank=True)
    principal = models.BooleanField(default=False)

    class Meta:
        db_table = 'contactos'
        constraints = [
            models.UniqueConstraint(fields=['proveedor'], condition=Q(principal=True), name='un_contacto_principal_por_proveedor'),
        ]

    def __str__(self):
        return self.nombre


class ProductoProveedor(models.Model):
    producto = models.ForeignKey('catalogo.Producto', on_delete=models.CASCADE)
    proveedor = models.ForeignKey(Proveedor, on_delete=models.CASCADE)
    precio_compra_actual = models.DecimalField(max_digits=10, decimal_places=2)
    codigo_proveedor = models.CharField(max_length=50, blank=True)

    class Meta:
        db_table = 'producto_proveedor'
        constraints = [
            models.UniqueConstraint(fields=['producto', 'proveedor'], name='producto_proveedor_unico'),
            models.CheckConstraint(condition=Q(precio_compra_actual__gte=0), name='producto_proveedor_precio_gte_0'),
        ]
