from django.core.exceptions import ValidationError
from django.db import IntegrityError
from django.middleware.gzip import GZipMiddleware
from django.db.models import ProtectedError
from drf_spectacular.openapi import AutoSchema
from drf_spectacular.utils import OpenApiParameter
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import exception_handler


class Comprimir(GZipMiddleware):
    """Gzip para el JSON (el catálogo baja de tamaño ~5 veces); las fotos ya vienen comprimidas."""
    def process_response(self, request, response):
        return response if response.get('Content-Type', '').startswith('image/') else super().process_response(request, response)


class FiltrosMixin:
    """`filtros = {'param': 'lookup'}` aplica ?param=valor como .filter(lookup=valor)."""
    filtros = {}
    filtros_extra = ()  # params que la vista maneja a mano; solo para documentarlos

    def get_queryset(self):
        qs = super().get_queryset()
        for param, lookup in self.filtros.items():
            valor = self.request.query_params.get(param)
            if valor not in (None, ''):
                if valor in ('true', 'false'):
                    valor = valor == 'true'
                qs = qs.filter(**{lookup: valor})
        return qs


def manejar_errores(exc, context):
    """Traduce errores de la DB a respuestas 4xx en vez de 500."""
    if isinstance(exc, ProtectedError):
        return Response({'detail': 'No se puede eliminar: tiene registros relacionados.'}, status=status.HTTP_409_CONFLICT)
    if isinstance(exc, IntegrityError) and '_nombre_unico' in str(exc):
        return Response({'nombre': ['Ya existe uno con ese nombre (sin importar mayúsculas ni acentos).']}, status=status.HTTP_400_BAD_REQUEST)
    if isinstance(exc, IntegrityError):
        return Response({'detail': f'Datos inválidos: {exc.args[0].splitlines()[0]}'}, status=status.HTTP_400_BAD_REQUEST)
    # Un filtro con valor imposible (?vendedor=abc, ?desde=mal) falla al armar la consulta.
    if isinstance(exc, (ValueError, ValidationError)) and context['request'].method == 'GET' and context['request'].query_params:
        return Response({'detail': 'Algún parámetro de la URL tiene un valor inválido.'}, status=status.HTTP_400_BAD_REQUEST)
    return exception_handler(exc, context)


class Esquema(AutoSchema):
    """Documenta en Swagger los filtros declarados en `filtros` / `filtros_extra`."""
    def get_override_parameters(self):
        params = super().get_override_parameters()
        if self.method == 'GET' and self._is_list_view():
            nombres = [*getattr(self.view, 'filtros', {}), *getattr(self.view, 'filtros_extra', ())]
            params += [OpenApiParameter(nombre, str) for nombre in nombres]
        return params
