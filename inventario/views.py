from django.db import transaction
from django.db.models import Q
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from config.api import FiltrosMixin
from config.permisos import JEFE, LECTURA, VENDEDOR, permitir
from proveedores.models import ProductoProveedor

from .models import Compra, CompraDetalle, EstadoCompra, EstadoItem, Item, Traspaso, Ubicacion
from .serializers import CambioCompraSerializer, CompraSerializer, ItemSerializer, TraspasoSerializer, UbicacionSerializer


class UbicacionViewSet(FiltrosMixin, viewsets.ModelViewSet):
    queryset = Ubicacion.objects.order_by('tipo', 'nombre')
    serializer_class = UbicacionSerializer
    permisos = permitir({JEFE, VENDEDOR}, *LECTURA)
    filtros = {'tipo': 'tipo', 'activo': 'activo'}


class ItemViewSet(FiltrosMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """Las unidades nacen con las compras; aquí solo se consultan y se edita su estado o notas."""
    queryset = Item.objects.select_related('producto', 'ubicacion').order_by('-fecha_entrada', 'codigo_unico')
    serializer_class = ItemSerializer
    permisos = permitir({JEFE, VENDEDOR}, *LECTURA)
    filtros = {'producto': 'producto', 'ubicacion': 'ubicacion', 'estado': 'estado', 'codigo': 'codigo_unico', 'compra': 'compra_detalle__compra', 'segunda_mano': 'segunda_mano'}


class CompraViewSet(FiltrosMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin, viewsets.GenericViewSet):
    queryset = Compra.objects.select_related('proveedor').prefetch_related('detalles__producto', 'detalles__items', 'cambios__devueltos', 'cambios__recibidos__producto', 'cambios__recibidos__items', 'cambios__usuario').order_by('-fecha_compra')
    serializer_class = CompraSerializer
    permisos = permitir({JEFE}, *LECTURA, 'create', 'cancelar', 'cambiar')
    filtros = {'proveedor': 'proveedor', 'ubicacion': 'ubicacion', 'estado': 'estado', 'desde': 'fecha_compra__date__gte', 'hasta': 'fecha_compra__date__lte'}

    @extend_schema(request=None, responses=CompraSerializer)
    @action(detail=True, methods=['post'])
    @transaction.atomic
    def cancelar(self, request, pk=None):
        """Quita del inventario las unidades de la compra. Solo si no tiene cambios y ninguna pieza se vendió, reservó ni traspasó."""
        compra = Compra.objects.select_for_update().get(pk=self.get_object().pk)
        if compra.estado == EstadoCompra.CANCELADA:
            return Response({'detail': 'La compra ya está cancelada.'}, status=status.HTTP_409_CONFLICT)
        if compra.cambios.exists():
            return Response({'detail': 'La compra tiene cambios con el proveedor; no se puede cancelar.'}, status=status.HTTP_409_CONFLICT)

        # Bloquea las unidades: una venta en curso no puede tomarlas mientras se cancela.
        ids = list(Item.objects.select_for_update().filter(compra_detalle__compra=compra).values_list('pk', flat=True))
        items = Item.objects.filter(pk__in=ids)
        # Una unidad que pasó por una venta (aunque se haya anulado) o por un traspaso es historial: no se borra.
        bloqueadas = sorted(items.filter(Q(estado=EstadoItem.RESERVADO) | Q(ventas__isnull=False) | Q(traspasos__isnull=False)).values_list('codigo_unico', flat=True).distinct())
        if bloqueadas:
            return Response(
                {'detail': 'Hay unidades vendidas, reservadas o traspasadas; no se puede cancelar.', 'unidades': bloqueadas},
                status=status.HTTP_409_CONFLICT,
            )

        items.delete()
        compra.estado = EstadoCompra.CANCELADA
        compra.save(update_fields=['estado'])
        recalcular_precios_compra(compra)
        return Response(self.get_serializer(self.get_queryset().get(pk=compra.pk)).data)

    @extend_schema(request=CambioCompraSerializer, responses={201: CambioCompraSerializer})
    @action(detail=True, methods=['post'])
    def cambiar(self, request, pk=None):
        """Entrega piezas de la compra al proveedor y registra lo que da a cambio (mismo producto u otros)."""
        serializer = CambioCompraSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save(compra=self.get_object(), usuario=request.user)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class TraspasoViewSet(FiltrosMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin, viewsets.GenericViewSet):
    queryset = Traspaso.objects.select_related('origen', 'destino', 'usuario').prefetch_related('items').order_by('-fecha')
    serializer_class = TraspasoSerializer
    filtros = {'origen': 'origen', 'destino': 'destino', 'desde': 'fecha__date__gte', 'hasta': 'fecha__date__lte'}

    def perform_create(self, serializer):
        serializer.save(usuario=self.request.user)


def recalcular_precios_compra(compra):
    """Deshace los precios de referencia que dejó una compra cancelada: vuelve al último precio de una compra vigente."""
    vigentes = CompraDetalle.objects.exclude(compra__estado=EstadoCompra.CANCELADA).order_by('-id')
    for detalle in compra.detalles.select_related('producto'):
        producto = detalle.producto
        ultimo = vigentes.filter(producto=producto).first()
        if ultimo:
            producto.precio_compra_referencia = ultimo.precio_unitario_compra
            producto.save(update_fields=['precio_compra_referencia'])
        ultimo_proveedor = vigentes.filter(producto=producto, compra__proveedor=compra.proveedor).first()
        if ultimo_proveedor:
            ProductoProveedor.objects.filter(producto=producto, proveedor=compra.proveedor).update(precio_compra_actual=ultimo_proveedor.precio_unitario_compra)
