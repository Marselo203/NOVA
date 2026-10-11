from django.db import transaction
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from config.api import FiltrosMixin
from config.permisos import JEFE, LECTURA, VENDEDOR, permitir
from inventario.models import EstadoItem, Item

from .models import EstadoVenta, Venta
from .serializers import CambioVentaSerializer, VentaSerializer


class VentaViewSet(FiltrosMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin, viewsets.GenericViewSet):
    queryset = Venta.objects.select_related('vendedor', 'sucursal').prefetch_related('detalles__item__producto', 'cambios__devueltos__item', 'cambios__nuevos__item', 'cambios__usuario').order_by('-fecha_venta')
    serializer_class = VentaSerializer
    permisos = permitir({JEFE, VENDEDOR}, *LECTURA, 'create', 'cambiar')  # anular: admin
    filtros = {'sucursal': 'sucursal', 'vendedor': 'vendedor', 'estado': 'estado', 'tipo': 'tipo', 'desde': 'fecha_venta__date__gte', 'hasta': 'fecha_venta__date__lte'}

    def perform_create(self, serializer):
        serializer.save(vendedor=self.request.user)

    @extend_schema(request=None, responses=VentaSerializer)
    @action(detail=True, methods=['post'])
    @transaction.atomic
    def anular(self, request, pk=None):
        """Corrige una venta mal registrada: las piezas vuelven a "disponible". No aplica si ya tuvo cambios."""
        venta = Venta.objects.select_for_update().get(pk=self.get_object().pk)
        if venta.estado != EstadoVenta.COMPLETADA:
            return Response({'detail': f'La venta ya está {venta.estado}.'}, status=status.HTTP_409_CONFLICT)
        if venta.cambios.exists():
            return Response({'detail': 'La venta tiene cambios; no se puede anular.'}, status=status.HTTP_409_CONFLICT)
        venta.estado = EstadoVenta.CANCELADA
        venta.save(update_fields=['estado'])
        Item.objects.filter(ventas__venta=venta).update(estado=EstadoItem.DISPONIBLE, fecha_venta=None)
        return Response(self.get_serializer(self.get_queryset().get(pk=venta.pk)).data)

    @extend_schema(request=CambioVentaSerializer, responses={201: CambioVentaSerializer})
    @action(detail=True, methods=['post'])
    def cambiar(self, request, pk=None):
        """El cliente entrega piezas de esta venta y se lleva otras; paga la diferencia si la hay."""
        serializer = CambioVentaSerializer(data=request.data, context=self.get_serializer_context())
        serializer.is_valid(raise_exception=True)
        serializer.save(venta=self.get_object(), usuario=request.user)
        return Response(serializer.data, status=status.HTTP_201_CREATED)
