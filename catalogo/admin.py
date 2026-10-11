from django.apps import apps
from django.contrib import admin

from .models import CAMPOS_PRECIO, Producto, registrar_precios


@admin.register(Producto)
class ProductoAdmin(admin.ModelAdmin):
    def save_model(self, request, obj, form, change):
        anteriores = Producto.objects.values(*CAMPOS_PRECIO).get(pk=obj.pk) if change else {}
        super().save_model(request, obj, form, change)
        registrar_precios(obj, anteriores, request.user)


for model in apps.get_app_config('catalogo').get_models():
    if not admin.site.is_registered(model):
        admin.site.register(model)
