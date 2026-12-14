from rest_framework import viewsets

from config.api import FiltrosMixin
from config.permisos import ESCRITURA, JEFE, LECTURA, permitir

from .models import Contacto, ProductoProveedor, Proveedor
from .serializers import ContactoSerializer, ProductoProveedorSerializer, ProveedorSerializer


class ProveedorViewSet(FiltrosMixin, viewsets.ModelViewSet):
    queryset = Proveedor.objects.prefetch_related('contactos').order_by('nombre')
    serializer_class = ProveedorSerializer
    permisos = permitir({JEFE}, *LECTURA, *ESCRITURA)  # borrar: admin; el jefe los desactiva
    filtros = {'activo': 'activo', 'q': 'nombre__sin_acentos__icontains'}


class ContactoViewSet(FiltrosMixin, viewsets.ModelViewSet):
    queryset = Contacto.objects.order_by('-principal', 'nombre')
    serializer_class = ContactoSerializer
    permisos = permitir({JEFE}, *LECTURA, *ESCRITURA, 'destroy')
    filtros = {'proveedor': 'proveedor'}


class ProductoProveedorViewSet(FiltrosMixin, viewsets.ModelViewSet):
    queryset = ProductoProveedor.objects.select_related('producto', 'proveedor').order_by('precio_compra_actual')
    serializer_class = ProductoProveedorSerializer
    permisos = permitir({JEFE}, *LECTURA, *ESCRITURA, 'destroy')
    filtros = {'producto': 'producto', 'proveedor': 'proveedor'}
