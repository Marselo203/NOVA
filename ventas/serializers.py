from django.db import transaction
from rest_framework import serializers

from inventario.models import EstadoItem, Item, TipoUbicacion
from config.permisos import es_jefe
from inventario.serializers import validar_activa

from .models import CambioVenta, EstadoVenta, Venta, VentaDetalle


class LineaVentaSerializer(serializers.Serializer):
    codigo_unico = serializers.CharField()
    precio_unitario_aplicado = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=0, required=False)
    descuento = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=0, default=0)


def validar_codigos(lineas):
    if len({l['codigo_unico'] for l in lineas}) != len(lineas):
        raise serializers.ValidationError('Hay códigos repetidos.')
    return lineas


def tomar_items(lineas, campo, sucursal, fija_precio):
    """Bloquea y valida las piezas a vender en `sucursal`; completa precio de catálogo. Devuelve {codigo: item}.
    Sin `fija_precio` (vendedor) se vende a precio de catálogo; el descuento sí está permitido."""
    # Bloquea las unidades hasta el commit: dos cajas no pueden vender la misma pieza.
    items = {i.codigo_unico: i for i in Item.objects.select_for_update(of=('self',)).select_related('producto', 'ubicacion').filter(codigo_unico__in=[l['codigo_unico'] for l in lineas])}
    errores = {}
    for linea in lineas:
        item = items.get(linea['codigo_unico'])
        if item is None:
            errores[linea['codigo_unico']] = 'No existe.'
        elif item.estado != EstadoItem.DISPONIBLE:
            errores[linea['codigo_unico']] = f'No está disponible (estado: {item.estado}).'
        elif item.ubicacion_id != sucursal.pk:
            errores[linea['codigo_unico']] = f'Está en "{item.ubicacion}", no en esta sucursal.'
        elif not fija_precio and 'precio_unitario_aplicado' in linea:
            errores[linea['codigo_unico']] = 'Solo jefe de ventas o admin pueden cambiar el precio; usa un descuento.'
        else:
            linea.setdefault('precio_unitario_aplicado', item.producto.precio_catalogo(item.segunda_mano))
            if linea['descuento'] > linea['precio_unitario_aplicado']:
                errores[linea['codigo_unico']] = 'El descuento supera al precio.'
    if errores:
        raise serializers.ValidationError({campo: errores})
    return items


def vender_items(venta, lineas, items, fecha, cambio=None):
    VentaDetalle.objects.bulk_create(
        VentaDetalle(venta=venta, cambio=cambio, item=items[l['codigo_unico']], precio_unitario_aplicado=l['precio_unitario_aplicado'], descuento=l['descuento'])
        for l in lineas
    )
    Item.objects.filter(pk__in=[i.pk for i in items.values()]).update(estado=EstadoItem.VENDIDO, fecha_venta=fecha)


def subtotal(lineas):
    return sum(l['precio_unitario_aplicado'] - l['descuento'] for l in lineas)


class VentaDetalleSerializer(serializers.ModelSerializer):
    codigo_unico = serializers.CharField(source='item.codigo_unico')
    producto_nombre = serializers.CharField(source='item.producto.nombre')

    class Meta:
        model = VentaDetalle
        exclude = ['venta']


class CambioVentaSerializer(serializers.ModelSerializer):
    devueltos = serializers.ListField(child=serializers.CharField(), write_only=True, allow_empty=False)
    nuevos = LineaVentaSerializer(many=True, write_only=True, allow_empty=False)
    piezas_devueltas = serializers.SerializerMethodField()
    piezas_nuevas = serializers.SerializerMethodField()
    usuario_nombre = serializers.CharField(source='usuario.username', read_only=True)

    class Meta:
        model = CambioVenta
        fields = '__all__'
        read_only_fields = ['venta', 'usuario', 'valor_devuelto', 'valor_nuevo', 'diferencia']

    def get_piezas_devueltas(self, cambio) -> list[str]:
        return [d.item.codigo_unico for d in cambio.devueltos.all()]

    def get_piezas_nuevas(self, cambio) -> list[str]:
        return [d.item.codigo_unico for d in cambio.nuevos.all()]

    def validate_devueltos(self, codigos):
        if len(codigos) != len(set(codigos)):
            raise serializers.ValidationError('Hay códigos repetidos.')
        return codigos

    def validate_nuevos(self, lineas):
        return validar_codigos(lineas)

    @transaction.atomic
    def create(self, data):
        codigos, nuevos = data.pop('devueltos'), data.pop('nuevos')
        # Bloquea la venta: dos cambios o una anulación simultánea no se pisan.
        venta = Venta.objects.select_for_update().get(pk=data['venta'].pk)
        if venta.estado != EstadoVenta.COMPLETADA:
            raise serializers.ValidationError({'detail': f'La venta está {venta.estado}.'})
        # Solo piezas que el cliente tiene ahora: de esta venta y no entregadas en un cambio anterior.
        vigentes = {d.item.codigo_unico: d for d in venta.detalles.select_related('item').filter(devuelto_en__isnull=True, item__codigo_unico__in=codigos)}
        if faltan := [c for c in codigos if c not in vigentes]:
            raise serializers.ValidationError({'devueltos': {c: 'No es una pieza vigente de esta venta.' for c in faltan}})
        items = tomar_items(nuevos, 'nuevos', venta.sucursal, es_jefe(self.context['request'].user))

        valor_devuelto = sum(d.precio_unitario_aplicado - d.descuento for d in vigentes.values())
        valor_nuevo = subtotal(nuevos)
        if valor_nuevo < valor_devuelto:
            raise serializers.ValidationError({'nuevos': [f'Lo nuevo ({valor_nuevo}) vale menos que lo devuelto ({valor_devuelto}). No hay devolución de dinero.']})

        cambio = CambioVenta.objects.create(valor_devuelto=valor_devuelto, valor_nuevo=valor_nuevo, diferencia=valor_nuevo - valor_devuelto, **data)
        VentaDetalle.objects.filter(pk__in=[d.pk for d in vigentes.values()]).update(devuelto_en=cambio)
        # Lo que el cliente entrega queda en "devuelto" para revisarlo antes de volver a venderlo.
        Item.objects.filter(pk__in=[d.item_id for d in vigentes.values()]).update(estado=EstadoItem.DEVUELTO, fecha_venta=None)
        vender_items(venta, nuevos, items, cambio.fecha, cambio)
        venta.total += cambio.diferencia
        venta.save(update_fields=['total'])
        return cambio


class VentaSerializer(serializers.ModelSerializer):
    items = LineaVentaSerializer(many=True, write_only=True)
    detalles = VentaDetalleSerializer(many=True, read_only=True)
    vendedor_nombre = serializers.CharField(source='vendedor.username', read_only=True)
    cambios = CambioVentaSerializer(many=True, read_only=True)
    sucursal_nombre = serializers.CharField(source='sucursal.nombre', read_only=True)

    class Meta:
        model = Venta
        fields = '__all__'
        read_only_fields = ['total', 'estado', 'vendedor']

    def validate_sucursal(self, sucursal):
        if sucursal.tipo != TipoUbicacion.SUCURSAL:
            raise serializers.ValidationError('Solo se vende desde una sucursal.')
        return validar_activa(sucursal)

    def validate_items(self, lineas):
        if not lineas:
            raise serializers.ValidationError('La venta necesita al menos un ítem.')
        return validar_codigos(lineas)

    @transaction.atomic
    def create(self, data):
        lineas = data.pop('items')
        items = tomar_items(lineas, 'items', data['sucursal'], es_jefe(self.context['request'].user))
        venta = Venta.objects.create(total=subtotal(lineas), **data)
        vender_items(venta, lineas, items, venta.fecha_venta)
        return venta
