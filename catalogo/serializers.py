import uuid
from io import BytesIO

from django.core.files.base import ContentFile
from django.db import transaction
from PIL import Image, ImageOps
from rest_framework import serializers
from rest_framework.validators import UniqueValidator

from config.permisos import es_admin, es_jefe

from .models import CAMPOS_PRECIO, RUBROS_SEGUNDA_MANO, Categoria, ConsolaExt, HistorialPrecio, Plataforma, Producto, ProductoFoto, TipoProducto, VideojuegoExt, normalizar_barras, registrar_precios


class TipoProductoSerializer(serializers.ModelSerializer):
    class Meta:
        model = TipoProducto
        fields = '__all__'


class CategoriaSerializer(serializers.ModelSerializer):
    class Meta:
        model = Categoria
        fields = '__all__'


class PlataformaSerializer(serializers.ModelSerializer):
    class Meta:
        model = Plataforma
        fields = '__all__'


class VideojuegoExtSerializer(serializers.ModelSerializer):
    class Meta:
        model = VideojuegoExt
        exclude = ['producto']


class ConsolaExtSerializer(serializers.ModelSerializer):
    class Meta:
        model = ConsolaExt
        exclude = ['producto']


LADO_FOTO = 1000  # px; las fotos quedan de LADO_FOTO x LADO_FOTO como máximo
LADO_MINIATURA = 480  # px; para listas y tarjetas: pesa ~5 veces menos
MAX_MB_FOTO = 10


def cuadrar(archivo):
    """Recorta al centro en 1:1 y reduce a LADO_FOTO. Respeta la orientación EXIF del celular."""
    img = Image.open(archivo)
    img.draft('RGB', (LADO_FOTO, LADO_FOTO))  # un JPEG grande se decodifica ya reducido: mucha menos CPU y memoria
    img = ImageOps.exif_transpose(img)
    return ImageOps.fit(img.convert('RGB'), (min(min(img.size), LADO_FOTO),) * 2, method=Image.Resampling.LANCZOS)


def webp(img, nombre, lado=None):
    salida = BytesIO()
    if lado and img.width > lado:
        img = img.resize((lado, lado), Image.Resampling.LANCZOS)
    img.save(salida, 'WEBP', quality=85)
    return ContentFile(salida.getvalue(), name=f'{nombre}.webp')


class ProductoFotoSerializer(serializers.ModelSerializer):
    imagen = serializers.ImageField(write_only=True, help_text=f'Cualquier proporción: se recorta al centro en 1:1 ({LADO_FOTO}px, WebP). Máx. {MAX_MB_FOTO} MB.')
    url = serializers.SerializerMethodField()
    url_miniatura = serializers.SerializerMethodField()

    class Meta:
        model = ProductoFoto
        fields = ['id', 'orden', 'url', 'url_miniatura', 'imagen']
        read_only_fields = ['orden']

    def get_url(self, foto) -> str:
        return foto.imagen.url  # relativa (/media/...): el cliente le antepone la URL de la API

    def get_url_miniatura(self, foto) -> str:
        """La misma foto a 480 px, para listas y tarjetas."""
        return (foto.miniatura or foto.imagen).url

    def validate_imagen(self, archivo):
        if archivo.size > MAX_MB_FOTO * 1024 * 1024:
            raise serializers.ValidationError(f'La foto pesa más de {MAX_MB_FOTO} MB.')
        return cuadrar(archivo)

    def create(self, datos):
        img, nombre = datos['imagen'], uuid.uuid4().hex
        datos.update(imagen=webp(img, nombre), miniatura=webp(img, f'{nombre}-chica', LADO_MINIATURA))
        return super().create(datos)


def validar_segunda_mano(tipo):
    if tipo.codigo not in RUBROS_SEGUNDA_MANO:
        raise serializers.ValidationError({'segunda_mano': f'Solo videojuegos y consolas pueden ser de segunda mano, no "{tipo}".'})


class SoloAdminMixin:
    """Los precios por mayor los ve el jefe de ventas y los fija solo el admin; el vendedor no los recibe (Swagger los documenta igual)."""
    def get_fields(self):
        fields = super().get_fields()
        request, view = self.context.get('request'), self.context.get('view')
        if request and not getattr(view, 'swagger_fake_view', False) and not es_admin(request.user):
            for campo in ('precio_mayor', 'precio_mayor_anterior'):
                if campo not in fields:
                    continue
                if es_jefe(request.user):
                    fields[campo].read_only = True
                else:
                    fields.pop(campo)
        return fields


class StockEnUbicacionSerializer(serializers.Serializer):
    ubicacion = serializers.IntegerField()
    stock = serializers.IntegerField()


class CodigoBarrasField(serializers.CharField):
    def to_internal_value(self, data):
        return normalizar_barras(super().to_internal_value(data))


class ProductoSerializer(SoloAdminMixin, serializers.ModelSerializer):
    EXTS = {'videojuego': VideojuegoExt, 'consola': ConsolaExt}

    codigo_barras = CodigoBarrasField(
        max_length=50, required=False, allow_null=True, validators=[UniqueValidator(Producto.objects.all(), message='Ya lo tiene otro producto.')],
        help_text='El que trae la caja de fábrica (EAN o UPC). null = sin código.',
    )
    videojuego = VideojuegoExtSerializer(required=False, allow_null=True)
    consola = ConsolaExtSerializer(required=False, allow_null=True)
    rubro = serializers.CharField(source='tipo.codigo', read_only=True)
    stock = serializers.IntegerField(read_only=True)
    stock_ubicaciones = StockEnUbicacionSerializer(many=True, read_only=True, help_text='Piezas disponibles por ubicación; las que no aparecen están en cero.')
    fotos = ProductoFotoSerializer(many=True, read_only=True)

    class Meta:
        model = Producto
        exclude = ['palabras_clave']

    def get_fields(self):
        fields = super().get_fields()
        # El costo de compra solo lo ven jefe de ventas y admin (Swagger lo documenta igual).
        request, view = self.context.get('request'), self.context.get('view')
        if request and not getattr(view, 'swagger_fake_view', False) and not es_jefe(request.user):
            fields.pop('precio_compra_referencia')
            fields.pop('precio_compra_usd')
        return fields

    def validate(self, data):
        actual = lambda campo: data.get(campo, getattr(self.instance, campo, None))
        if actual('precio_segunda_mano') is not None:
            validar_segunda_mano(actual('tipo'))
        return data

    @transaction.atomic
    def create(self, data):
        ext = {campo: data.pop(campo, None) for campo in self.EXTS}
        producto = super().create(data)
        self._guardar_ext(producto, ext)
        registrar_precios(producto, {}, self.context['request'].user)
        return producto

    @transaction.atomic
    def update(self, producto, data):
        ext = {campo: data.pop(campo) for campo in self.EXTS if campo in data}
        anteriores = {campo: getattr(producto, campo) for campo in CAMPOS_PRECIO}
        producto = super().update(producto, data)
        registrar_precios(producto, anteriores, self.context['request'].user)
        self._guardar_ext(producto, ext)
        return producto

    def _guardar_ext(self, producto, ext):
        """`null` borra los atributos extra; un objeto los crea o actualiza."""
        for campo, datos in ext.items():
            modelo = self.EXTS[campo]
            if datos is None:
                modelo.objects.filter(producto=producto).delete()
            else:
                modelo.objects.update_or_create(producto=producto, defaults=datos)


class HistorialPrecioSerializer(SoloAdminMixin, serializers.ModelSerializer):
    producto_nombre = serializers.CharField(source='producto.nombre', read_only=True)
    usuario_nombre = serializers.CharField(source='usuario.username', read_only=True)

    class Meta:
        model = HistorialPrecio
        fields = '__all__'
