from decimal import ROUND_HALF_UP, Decimal

from django.db import connection, transaction
from rest_framework import serializers

from catalogo.serializers import validar_segunda_mano
from proveedores.models import ProductoProveedor

from .models import CambioCompra, Compra, CompraDetalle, EstadoCompra, EstadoItem, Item, SecuenciaCodigo, Traspaso, Ubicacion


def validar_activa(ubicacion):
    if not ubicacion.activo:
        raise serializers.ValidationError(f'"{ubicacion}" está inactiva.')
    return ubicacion


def generar_items(detalle, ubicacion, segunda_mano=False):
    """Crea una unidad en inventario por cada pieza comprada, con código `<SKU>-<0001>`."""
    producto = detalle.producto
    # Upsert atómico: dos compras simultáneas del mismo producto nunca repiten número.
    with connection.cursor() as cursor:
        cursor.execute(
            f'INSERT INTO {SecuenciaCodigo._meta.db_table} (producto_id, ultimo_numero) VALUES (%s, %s) '
            f'ON CONFLICT (producto_id) DO UPDATE SET ultimo_numero = {SecuenciaCodigo._meta.db_table}.ultimo_numero + EXCLUDED.ultimo_numero '
            'RETURNING ultimo_numero',
            [producto.pk, detalle.cantidad],
        )
        fin = cursor.fetchone()[0]
    Item.objects.bulk_create(
        Item(producto=producto, ubicacion=ubicacion, compra_detalle=detalle, segunda_mano=segunda_mano, codigo_unico=f'{producto.codigo_sku}-{n:04d}')
        for n in range(fin - detalle.cantidad + 1, fin + 1)
    )


def fijar_costo(producto, detalle):
    producto.precio_compra_referencia, producto.precio_compra_usd = detalle.precio_unitario_compra, detalle.precio_usd
    producto.save(update_fields=['precio_compra_referencia', 'precio_compra_usd'])


def registrar_linea(compra, linea, ubicacion, cambio=None):
    """Crea la línea de compra, genera sus unidades en `ubicacion` y deja su precio como referencia. Devuelve el subtotal."""
    segunda_mano = linea.pop('segunda_mano', False)
    detalle = CompraDetalle.objects.create(compra=compra, cambio=cambio, **linea)
    generar_items(detalle, ubicacion, segunda_mano)
    ProductoProveedor.objects.update_or_create(
        producto=detalle.producto, proveedor=compra.proveedor,
        defaults={'precio_compra_actual': detalle.precio_unitario_compra},
    )
    fijar_costo(detalle.producto, detalle)
    return detalle.cantidad * detalle.precio_unitario_compra


class UbicacionSerializer(serializers.ModelSerializer):
    class Meta:
        model = Ubicacion
        fields = '__all__'


class ItemSerializer(serializers.ModelSerializer):
    ESTADOS_EDITABLES = {EstadoItem.DISPONIBLE, EstadoItem.RESERVADO, EstadoItem.DEFECTUOSO, EstadoItem.DEVUELTO}

    producto_sku = serializers.CharField(source='producto.codigo_sku', read_only=True)
    producto_nombre = serializers.CharField(source='producto.nombre', read_only=True)
    ubicacion_nombre = serializers.CharField(source='ubicacion.nombre', read_only=True)

    class Meta:
        model = Item
        fields = '__all__'
        # La ubicación solo cambia con traspasos.
        read_only_fields = ['producto', 'ubicacion', 'codigo_unico', 'compra_detalle', 'cambio_compra', 'fecha_entrada', 'fecha_venta']

    def validate(self, data):
        if data.get('segunda_mano'):
            validar_segunda_mano(self.instance.producto.tipo)
        return data

    def validate_estado(self, estado):
        # "vendido" y "devuelto_proveedor" solo entran y salen por ventas y cambios.
        if estado not in self.ESTADOS_EDITABLES or (self.instance and self.instance.estado not in self.ESTADOS_EDITABLES):
            raise serializers.ValidationError('Los estados "vendido" y "devuelto_proveedor" solo cambian con ventas o cambios.')
        return estado


class CompraDetalleSerializer(serializers.ModelSerializer):
    segunda_mano = serializers.BooleanField(default=False, write_only=True)
    producto_nombre = serializers.CharField(source='producto.nombre', read_only=True)
    items = serializers.SlugRelatedField(many=True, read_only=True, slug_field='codigo_unico')

    class Meta:
        model = CompraDetalle
        exclude = ['compra']
        read_only_fields = ['cambio']  # lo pone el servidor
        extra_kwargs = {'precio_unitario_compra': {'required': False}}

    def validate(self, data):
        if data['segunda_mano']:
            validar_segunda_mano(data['producto'].tipo)
        if data.get('precio_usd') is not None:
            if data.get('tipo_cambio') is None:
                raise serializers.ValidationError({'tipo_cambio': 'Indica el valor del dólar.'})
            data['precio_unitario_compra'] = (data['precio_usd'] * data['tipo_cambio']).quantize(Decimal('0.01'), ROUND_HALF_UP)
        else:
            data['tipo_cambio'] = None
            if 'precio_unitario_compra' not in data:
                raise serializers.ValidationError({'precio_unitario_compra': 'Indica el costo en Bs o en dólares.'})
        return data


class CambioCompraSerializer(serializers.ModelSerializer):
    # Se entrega lo que sigue en tienda; lo vendido o reservado no.
    ESTADOS_CAMBIABLES = {EstadoItem.DISPONIBLE, EstadoItem.DEFECTUOSO, EstadoItem.DEVUELTO}

    devueltos = serializers.SlugRelatedField(many=True, slug_field='codigo_unico', queryset=Item.objects.all())
    nuevos = CompraDetalleSerializer(many=True, source='recibidos')
    usuario_nombre = serializers.CharField(source='usuario.username', read_only=True)

    class Meta:
        model = CambioCompra
        fields = '__all__'
        read_only_fields = ['compra', 'usuario', 'valor_devuelto', 'valor_nuevo', 'diferencia']
        extra_kwargs = {'ubicacion': {'required': False, 'help_text': 'Destino de lo recibido. Por defecto, el de la compra.'}}

    def validate_ubicacion(self, ubicacion):
        return validar_activa(ubicacion)

    def validate_devueltos(self, items):
        if not items:
            raise serializers.ValidationError('Indica qué piezas se entregan al proveedor.')
        if len(items) != len(set(items)):
            raise serializers.ValidationError('Hay códigos repetidos.')
        return items

    def validate_nuevos(self, lineas):
        if not lineas:
            raise serializers.ValidationError('Indica qué se recibe a cambio.')
        return lineas

    @transaction.atomic
    def create(self, data):
        devueltos, nuevos = data.pop('devueltos'), data.pop('recibidos')
        # Bloquea la compra (choca con una cancelación) y las piezas (choca con una venta).
        compra = Compra.objects.select_for_update().get(pk=data['compra'].pk)
        if compra.estado == EstadoCompra.CANCELADA:
            raise serializers.ValidationError({'detail': 'La compra está cancelada.'})
        items = list(Item.objects.select_for_update(of=('self',)).select_related('compra_detalle').filter(pk__in=[i.pk for i in devueltos]))
        errores = {}
        for item in items:
            if item.compra_detalle is None or item.compra_detalle.compra_id != compra.pk:
                errores[item.codigo_unico] = 'No pertenece a esta compra.'
            elif item.estado not in self.ESTADOS_CAMBIABLES:
                errores[item.codigo_unico] = f'No se puede entregar (estado: {item.estado}).'
        if errores:
            raise serializers.ValidationError({'devueltos': errores})

        valor_devuelto = sum(i.compra_detalle.precio_unitario_compra for i in items)
        valor_nuevo = sum(l['cantidad'] * l['precio_unitario_compra'] for l in nuevos)
        if valor_nuevo < valor_devuelto:
            raise serializers.ValidationError({'nuevos': [f'Lo recibido ({valor_nuevo}) vale menos que lo entregado ({valor_devuelto}). No hay devolución de dinero.']})

        data.setdefault('ubicacion', compra.ubicacion)
        cambio = CambioCompra.objects.create(valor_devuelto=valor_devuelto, valor_nuevo=valor_nuevo, diferencia=valor_nuevo - valor_devuelto, **data)
        Item.objects.filter(pk__in=[i.pk for i in items]).update(estado=EstadoItem.DEVUELTO_PROVEEDOR, cambio_compra=cambio)
        for linea in nuevos:
            registrar_linea(compra, linea, cambio.ubicacion, cambio)
        compra.total += cambio.diferencia
        compra.save(update_fields=['total'])
        return cambio


class CompraSerializer(serializers.ModelSerializer):
    detalles = CompraDetalleSerializer(many=True)
    cambios = CambioCompraSerializer(many=True, read_only=True)
    proveedor_nombre = serializers.CharField(source='proveedor.nombre', read_only=True)

    class Meta:
        model = Compra
        fields = '__all__'
        read_only_fields = ['total', 'estado', 'numero_factura']

    def validate_ubicacion(self, ubicacion):
        return validar_activa(ubicacion)

    def validate_detalles(self, detalles):
        if not detalles:
            raise serializers.ValidationError('La compra necesita al menos una línea.')
        return detalles

    @transaction.atomic
    def create(self, data):
        detalles = data.pop('detalles')
        compra = Compra.objects.create(total=0, **data)
        compra.total = sum(registrar_linea(compra, linea, compra.ubicacion) for linea in detalles)
        compra.numero_factura = f'FC-{compra.pk:06d}'  # sale del id: no se repite
        compra.save(update_fields=['total', 'numero_factura'])
        return compra


class TraspasoSerializer(serializers.ModelSerializer):
    # Lo vendido, reservado o devuelto al proveedor no se mueve.
    ESTADOS_MOVIBLES = {EstadoItem.DISPONIBLE, EstadoItem.DEFECTUOSO, EstadoItem.DEVUELTO}

    items = serializers.SlugRelatedField(many=True, slug_field='codigo_unico', queryset=Item.objects.all())
    origen_nombre = serializers.CharField(source='origen.nombre', read_only=True)
    destino_nombre = serializers.CharField(source='destino.nombre', read_only=True)
    usuario_nombre = serializers.CharField(source='usuario.username', read_only=True)

    class Meta:
        model = Traspaso
        fields = '__all__'
        read_only_fields = ['usuario']

    def validate_destino(self, destino):
        return validar_activa(destino)

    def validate_items(self, items):
        if not items:
            raise serializers.ValidationError('Indica qué piezas se mueven.')
        if len(items) != len(set(items)):
            raise serializers.ValidationError('Hay códigos repetidos.')
        return items

    def validate(self, data):
        if data['origen'] == data['destino']:
            raise serializers.ValidationError({'destino': 'El destino debe ser distinto del origen.'})
        return data

    @transaction.atomic
    def create(self, data):
        pedidos = data.pop('items')
        # Bloquea las piezas: no se pueden vender ni mover desde otra caja mientras tanto.
        items = list(Item.objects.select_for_update(of=('self',)).select_related('ubicacion').filter(pk__in=[i.pk for i in pedidos]))
        errores = {}
        for item in items:
            if item.ubicacion_id != data['origen'].pk:
                errores[item.codigo_unico] = f'Está en "{item.ubicacion}", no en el origen.'
            elif item.estado not in self.ESTADOS_MOVIBLES:
                errores[item.codigo_unico] = f'No se puede mover (estado: {item.estado}).'
        if errores:
            raise serializers.ValidationError({'items': errores})
        traspaso = Traspaso.objects.create(**data)
        traspaso.items.set(items)
        Item.objects.filter(pk__in=[i.pk for i in items]).update(ubicacion=traspaso.destino)
        return traspaso
