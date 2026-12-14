from django.conf import settings
from django.contrib.postgres.indexes import GinIndex
from django.contrib.postgres.search import SearchVector, SearchVectorField
from django.db import models
from django.db.models import Q
from django.db.models.signals import post_delete
from django.dispatch import receiver

from config.texto import clave


# Códigos de rubro que admiten piezas de segunda mano.
RUBROS_SEGUNDA_MANO = ('videojuego', 'consola')


class TipoProducto(models.Model):
    """Rubro: accesorio, videojuego, consola, ropa... Nuevo rubro = nueva fila, sin migración."""
    codigo = models.SlugField(max_length=30, unique=True)
    nombre = models.CharField(max_length=100)
    activo = models.BooleanField(default=True)

    class Meta:
        db_table = 'tipos_producto'

    def __str__(self):
        return self.nombre


class Categoria(models.Model):
    nombre = models.CharField(max_length=100)
    padre = models.ForeignKey('self', null=True, blank=True, on_delete=models.PROTECT, related_name='hijas')

    class Meta:
        db_table = 'categorias'
        constraints = [models.UniqueConstraint('padre', clave('nombre'), name='categoria_nombre_unico', nulls_distinct=False)]

    def __str__(self):
        return self.nombre


class Plataforma(models.Model):
    nombre = models.CharField(max_length=50)

    class Meta:
        db_table = 'plataformas'
        constraints = [models.UniqueConstraint(clave('nombre'), name='plataforma_nombre_unico')]

    def __str__(self):
        return self.nombre


def normalizar_barras(codigo):
    """Un mismo UPC se lee con 12 dígitos o, según el lector, con un 0 delante (EAN-13). Se guarda y se busca siempre sin ese 0."""
    codigo = codigo.strip()
    return codigo[1:] if len(codigo) == 13 and codigo.isdigit() and codigo[0] == '0' else codigo


class Producto(models.Model):
    tipo = models.ForeignKey(TipoProducto, on_delete=models.PROTECT, related_name='productos')
    categoria = models.ForeignKey(Categoria, null=True, blank=True, on_delete=models.SET_NULL, related_name='productos')
    codigo_sku = models.CharField(max_length=50, unique=True)
    codigo_barras = models.CharField(max_length=50, null=True, blank=True, unique=True, help_text='El que trae la caja de fábrica (EAN o UPC). Al buscarlo en ?q= aparece el producto.')
    nombre = models.CharField(max_length=255)
    marca = models.CharField(max_length=100, blank=True)
    modelo = models.CharField(max_length=100, blank=True)
    descripcion = models.TextField(blank=True)
    contenido = models.JSONField(null=True, blank=True)
    precio_unitario = models.DecimalField(max_digits=10, decimal_places=2)
    precio_mayor = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    precio_segunda_mano = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True, help_text='Solo videojuegos y consolas. Vacío = las usadas se venden al precio normal.')
    precio_compra_referencia = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    precio_compra_usd = models.DecimalField(max_digits=7, decimal_places=2, null=True, blank=True, editable=False, help_text='Último costo en dólares; vacío si la última compra fue en Bs.')
    plataformas = models.ManyToManyField(Plataforma, blank=True, db_table='producto_plataforma', related_name='productos')
    palabras_clave = models.GeneratedField(
        expression=SearchVector('nombre', 'marca', 'modelo', 'codigo_sku', 'descripcion', config='spanish'),
        output_field=SearchVectorField(),
        db_persist=True,
    )
    activo = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'productos'
        indexes = [GinIndex(fields=['palabras_clave'])]
        constraints = [
            models.CheckConstraint(condition=Q(precio_unitario__gte=0), name='producto_precio_unitario_gte_0'),
            models.CheckConstraint(condition=Q(precio_mayor__gte=0), name='producto_precio_mayor_gte_0'),
            models.CheckConstraint(condition=Q(precio_segunda_mano__gte=0), name='producto_precio_segunda_mano_gte_0'),
            models.CheckConstraint(condition=Q(precio_compra_referencia__gte=0), name='producto_precio_compra_ref_gte_0'),
        ]

    def __str__(self):
        return f'{self.codigo_sku} - {self.nombre}'

    def precio_catalogo(self, segunda_mano):
        return self.precio_segunda_mano if segunda_mano and self.precio_segunda_mano is not None else self.precio_unitario


class VideojuegoExt(models.Model):
    producto = models.OneToOneField(Producto, primary_key=True, on_delete=models.CASCADE, related_name='videojuego')
    trama = models.TextField(blank=True)
    jugadores_loc = models.PositiveSmallIntegerField(null=True, blank=True)
    genero = models.CharField(max_length=100, blank=True)

    class Meta:
        db_table = 'videojuegos_ext'
        constraints = [models.CheckConstraint(condition=Q(jugadores_loc__gte=1), name='videojuego_jugadores_gte_1')]


class ConsolaExt(models.Model):
    producto = models.OneToOneField(Producto, primary_key=True, on_delete=models.CASCADE, related_name='consola')
    almacenamiento = models.CharField(max_length=100, blank=True)
    cant_controles = models.PositiveSmallIntegerField(null=True, blank=True)

    class Meta:
        db_table = 'consolas_ext'


MAX_FOTOS = 3


class ProductoFoto(models.Model):
    """Hasta 3 fotos cuadradas por producto. `orden` 0 es la principal."""
    producto = models.ForeignKey(Producto, on_delete=models.CASCADE, related_name='fotos')
    imagen = models.ImageField(upload_to='productos/')
    miniatura = models.ImageField(upload_to='productos/', blank=True)
    orden = models.PositiveSmallIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'producto_fotos'
        ordering = ['orden']
        constraints = [
            # Posiciones 0..2 y sin repetir: la base de datos impide una cuarta foto.
            models.UniqueConstraint(fields=['producto', 'orden'], name='foto_orden_unico', deferrable=models.Deferrable.DEFERRED),
            models.CheckConstraint(condition=Q(orden__lt=MAX_FOTOS), name='foto_orden_max'),
        ]


@receiver(post_delete, sender=ProductoFoto)
def _borrar_archivo(sender, instance, **kwargs):
    """Al borrar la foto (también en cascada con el producto) se borra el archivo."""
    instance.imagen.delete(save=False)
    instance.miniatura.delete(save=False)


CAMPOS_PRECIO = ('precio_unitario', 'precio_mayor')


class HistorialPrecio(models.Model):
    """Cada cambio de precio de venta, con quién y cuándo. Para análisis posterior."""
    producto = models.ForeignKey(Producto, on_delete=models.CASCADE, related_name='historial_precios')
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='cambios_precio')
    fecha = models.DateTimeField(auto_now_add=True)
    precio_unitario_anterior = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    precio_unitario = models.DecimalField(max_digits=10, decimal_places=2)
    precio_mayor_anterior = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    precio_mayor = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)

    class Meta:
        db_table = 'historial_precios'
        indexes = [models.Index(fields=['producto', 'fecha'])]


def registrar_precios(producto, anteriores, usuario):
    """`anteriores`: {campo: valor} antes de guardar, o {} si el producto es nuevo. Si nada cambió, no registra."""
    if anteriores and all(anteriores[c] == getattr(producto, c) for c in CAMPOS_PRECIO):
        return
    HistorialPrecio.objects.create(
        producto=producto, usuario=usuario,
        precio_unitario_anterior=anteriores.get('precio_unitario'), precio_unitario=producto.precio_unitario,
        precio_mayor_anterior=anteriores.get('precio_mayor'), precio_mayor=producto.precio_mayor,
    )
