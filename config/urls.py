from django.contrib import admin
from django.http import JsonResponse
from django.conf import settings
from django.urls import include, path, re_path
from django.views.static import serve
from drf_spectacular.utils import extend_schema, inline_serializer
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.routers import DefaultRouter
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from catalogo.tienda import ProductoTiendaViewSet, SucursalTiendaViewSet
from catalogo.views import CategoriaViewSet, HistorialPrecioViewSet, PlataformaViewSet, ProductoViewSet, TipoProductoViewSet
from config.dashboard import DashboardViewSet
from config.permisos import roles
from config.usuarios import UsuarioViewSet
from inventario.views import CompraViewSet, ItemViewSet, TraspasoViewSet, UbicacionViewSet
from proveedores.views import ContactoViewSet, ProductoProveedorViewSet, ProveedorViewSet
from ventas.views import VentaViewSet


@extend_schema(responses=inline_serializer('Yo', {'id': serializers.IntegerField(), 'username': serializers.CharField(), 'roles': serializers.ListField(child=serializers.CharField())}))
@api_view(['GET'])
@permission_classes([IsAuthenticated])
def yo(request):
    """Usuario actual y sus roles, para que las apps muestren solo lo permitido."""
    return Response({'id': request.user.id, 'username': request.user.username, 'roles': sorted(roles(request.user))})


def media(request, path):
    respuesta = serve(request, path, document_root=settings.MEDIA_ROOT)
    # Cada foto tiene un nombre único y nunca se reescribe: el navegador la guarda un año y no vuelve a pedirla.
    respuesta['Cache-Control'] = 'public, max-age=31536000, immutable'
    return respuesta


router = DefaultRouter()
router.register('tipos', TipoProductoViewSet)
router.register('categorias', CategoriaViewSet)
router.register('plataformas', PlataformaViewSet)
router.register('productos', ProductoViewSet)
router.register('historial-precios', HistorialPrecioViewSet)
router.register('proveedores', ProveedorViewSet)
router.register('contactos', ContactoViewSet)
router.register('producto-proveedor', ProductoProveedorViewSet)
router.register('ubicaciones', UbicacionViewSet)
router.register('inventario', ItemViewSet)
router.register('traspasos', TraspasoViewSet)
router.register('compras', CompraViewSet)
router.register('ventas', VentaViewSet)
router.register('usuarios', UsuarioViewSet)
router.register('dashboard', DashboardViewSet, basename='dashboard')
router.register('tienda/productos', ProductoTiendaViewSet, basename='tienda-productos')
router.register('tienda/sucursales', SucursalTiendaViewSet, basename='tienda-sucursales')

urlpatterns = [
    path('admin/', admin.site.urls),
    path('health/', lambda r: JsonResponse({'status': 'ok'})),
    path('api/auth/token/', TokenObtainPairView.as_view()),
    path('api/auth/token/refresh/', TokenRefreshView.as_view()),
    path('api/auth/yo/', yo),
    path('api/schema/', SpectacularAPIView.as_view(), name='schema'),
    path('api/docs/', SpectacularSwaggerView.as_view(url_name='schema')),
    path('api/', include(router.urls)),
    # ponytail: Django sirve las fotos desde el volumen; pasar a S3/CDN si el tráfico de imágenes crece.
    re_path(r'^media/(?P<path>.*)$', media),
]
