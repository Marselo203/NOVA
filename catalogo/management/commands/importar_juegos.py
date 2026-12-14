"""Importa juegos desde un CSV al catálogo (solo productos, sin stock).

Uso: python manage.py importar_juegos inventario_juegos.csv
Columnas: Nombre, Descripcion, Genero, Plataforma, Precio_Bs (precio por mayor), Nombre_en_inventario, Observaciones.
Volver a correrlo actualiza los mismos productos (el SKU sale del orden de las filas).
"""
import csv
from decimal import Decimal

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils.text import slugify

from catalogo.models import Plataforma, Producto, TipoProducto, VideojuegoExt

MARGEN = Decimal('100')  # Precio_Bs del CSV es el precio por mayor; el final lleva 100 Bs más.
PLATAFORMAS = {'PS4': 'PlayStation 4', 'PS5': 'PlayStation 5', 'Switch 1': 'Nintendo Switch', 'Switch 2': 'Nintendo Switch 2'}


def generar_sku(nombre_inv, plataforma, usados):
    base = f"VJ-{slugify(nombre_inv)}-{slugify(plataforma)}".upper()[:45]
    sku, n = base, 1
    while sku in usados:
        n += 1
        sku = f'{base}-{n}'
    usados.add(sku)
    return sku


class Command(BaseCommand):
    help = 'Importa videojuegos desde un CSV al catálogo.'

    def add_arguments(self, parser):
        parser.add_argument('archivo')

    @transaction.atomic
    def handle(self, archivo, **opts):
        tipo = TipoProducto.objects.get(codigo='videojuego')
        plataformas = {k: Plataforma.objects.get_or_create(nombre=v)[0] for k, v in PLATAFORMAS.items()}
        usados, creados, revisar = set(), 0, []
        with open(archivo, encoding='utf-8-sig', newline='') as f:
            for i, fila in enumerate(csv.DictReader(f), start=2):
                if fila['Plataforma'] not in plataformas:
                    raise CommandError(f"Fila {i}: plataforma desconocida '{fila['Plataforma']}'")
                sku = generar_sku(fila['Nombre_en_inventario'] or fila['Nombre'], fila['Plataforma'], usados)
                producto, nuevo = Producto.objects.update_or_create(codigo_sku=sku, defaults={
                    'tipo': tipo, 'nombre': fila['Nombre'], 'descripcion': fila['Descripcion'],
                    'precio_mayor': Decimal(fila['Precio_Bs']), 'precio_unitario': Decimal(fila['Precio_Bs']) + MARGEN,
                })
                VideojuegoExt.objects.update_or_create(producto=producto, defaults={'genero': fila['Genero']})
                producto.plataformas.set([plataformas[fila['Plataforma']]])
                creados += nuevo
                if fila['Observaciones']:
                    revisar.append(f"  {sku}: {fila['Observaciones']}")
        self.stdout.write(self.style.SUCCESS(f'{creados} creados, {len(usados) - creados} actualizados.'))
        if revisar:
            self.stdout.write(f'{len(revisar)} para revisar a mano:\n' + '\n'.join(revisar))
