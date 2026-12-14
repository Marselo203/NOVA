"""Texto sin distinguir mayúsculas ni acentos: se guarda como se escribe, se compara normalizado.

`nombre__sin_acentos__icontains=q` busca 'accion' y encuentra 'Acción'.
`clave('nombre')` en un UniqueConstraint impide 'PS5' y 'ps5' a la vez.
"""
from django.db.models import CharField, TextField, Transform
from django.db.models.functions import Lower


class SinAcentos(Transform):
    """f_unaccent (migración catalogo 0010) es unaccent marcado inmutable, así sirve en índices.
    Bilateral: el valor buscado también pierde los acentos."""
    lookup_name = 'sin_acentos'
    function = 'f_unaccent'
    bilateral = True


CharField.register_lookup(SinAcentos)
TextField.register_lookup(SinAcentos)


def clave(campo):
    return Lower(SinAcentos(campo))
