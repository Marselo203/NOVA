"""Importa el PDF de inventario del proveedor: actualiza precios, corrige títulos y añade los juegos nuevos.

Uso: python manage.py importar_pdf "INVENTARIO DE JUEGOS 19-12-26.pdf" --cambio 12.1 [--titulos titulos.csv] [--simular]

El PDF trae secciones (PLAY STATION 4, PLAY STATION 5, NINTENDO SWICH, NINTENDO SWICH 2) y filas "Nombre   precio USD".
Cada fila se busca, en orden:
  1. por el nombre del proveedor tal cual (va dentro del SKU, ver importar_juegos);
  2. por parecido con un juego de la misma plataforma que no salió en el paso 1 (el proveedor cambió la escritura);
  3. si no existe, es nuevo: toma el título del juego más parecido del catálogo (otra plataforma) o deja el del PDF.
     Los que quedan con el nombre del PDF salen en "Para revisar": se corrigen una vez en el admin y el SKU los recuerda.
Precio por mayor = USD x cambio; precio final = por mayor + 100 Bs. Los cambios quedan en el historial de precios.
--simular muestra todo sin guardar nada.
"""
import csv
import difflib
import re
from decimal import Decimal

import pypdf
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils.text import slugify

from catalogo.models import CAMPOS_PRECIO, Plataforma, Producto, TipoProducto, VideojuegoExt, registrar_precios

from .importar_juegos import MARGEN, PLATAFORMAS, generar_sku

SECCIONES = [  # el más largo primero: 'NINTENDO SWICH 2' también empieza por 'NINTENDO SWICH'
    ('PLAY STATION 4', 'PS4'), ('PLAY STATION 5', 'PS5'),
    ('NINTENDO SWICH 2', 'Switch 2'), ('NINTENDO SWITCH 2', 'Switch 2'),
    ('NINTENDO SWICH', 'Switch 1'), ('NINTENDO SWITCH', 'Switch 1'),
]
PARECIDO_MIN = 0.8  # mismo juego, el proveedor cambió la escritura
TITULO_MIN = 0.85  # juego nuevo que el catálogo ya conoce en otra plataforma; más bajo trae títulos equivocados


def leer_pdf(ruta):
    """[(plataforma, nombre del proveedor, precio USD)] en el orden del PDF."""
    texto = '\n'.join(p.extract_text(extraction_mode='layout') for p in pypdf.PdfReader(ruta).pages)
    plataforma, filas = None, []
    for linea in texto.splitlines():
        linea = linea.strip()
        seccion = next((v for k, v in SECCIONES if linea.upper().startswith(k)), None)
        if seccion:
            plataforma = seccion
            continue
        m = re.fullmatch(r'(.+?)\s{2,}(\d+(?:[.,]\d+)?)', linea)
        if m and plataforma:
            filas.append((plataforma, ' '.join(m[1].split()), Decimal(m[2].replace(',', '.'))))
    return filas


def parecido(sku_a, sku_b, plat):
    """0..1 entre los nombres dentro de dos SKU (sin 'VJ-' ni la plataforma, que inflan el parecido de nombres cortos).
    Números distintos = juegos distintos (Black Ops 6 ≠ Black Ops 7), por mucho que se parezca el resto."""
    a, b = (re.sub(rf'-{slugify(plat).upper()}(-\d+)?$', '', s.removeprefix('VJ-')) for s in (sku_a, sku_b))
    if re.findall(r'\d+', a) != re.findall(r'\d+', b):
        return 0
    return difflib.SequenceMatcher(None, a, b).ratio()


def emparejar(filas, skus_por_plataforma, todos):
    """Devuelve (sku nuevo de cada fila, {fila: sku existente}, {fila: sku existente por parecido}).
    `skus_por_plataforma`: {plataforma: set(sku)} de lo que ya hay en el catálogo; `todos`: todos los SKU."""
    usados = set()
    nuevos_skus = [generar_sku(nombre, plat, usados) for plat, nombre, _ in filas]
    exactos = {i: sku for i, sku in enumerate(nuevos_skus) if sku in todos}
    libres = {plat: skus - set(exactos.values()) for plat, skus in skus_por_plataforma.items()}
    # ponytail: emparejado voraz por mejor parecido; si dos filas pelean por el mismo SKU, gana la de más parecido.
    candidatos = sorted(
        ((parecido(nuevos_skus[i], sku, plat), i, sku)
         for i, (plat, _, _) in enumerate(filas) if i not in exactos for sku in libres.get(plat, ())),
        reverse=True,
    )
    parecidos = {}
    for puntaje, i, sku in candidatos:
        if puntaje < PARECIDO_MIN:
            break
        if i not in parecidos and sku not in parecidos.values():
            parecidos[i] = sku
    return nuevos_skus, exactos, parecidos


def titulo_del_catalogo(nombre_prov, productos):
    """(producto, parecido) del catálogo, de cualquier plataforma, cuyo título o nombre del proveedor más se parece.
    Así "Hollow Night" nuevo en PS4 toma "Hollow Knight" de PS5. Gratis, pero solo conoce lo que ya está en el catálogo."""
    a = slugify(nombre_prov)
    mejor = (None, 0)
    for p in productos:
        for b in (slugify(p.nombre), re.sub(r'-(ps4|ps5|switch-[12])(-\d+)?$', '', p.codigo_sku.lower().removeprefix('vj-'))):
            if re.findall(r'\d+', a) == re.findall(r'\d+', b):
                mejor = max(mejor, (p, difflib.SequenceMatcher(None, a, b).ratio()), key=lambda x: x[1])
    return mejor


class Command(BaseCommand):
    help = 'Importa el PDF de inventario del proveedor: precios, títulos corregidos y juegos nuevos.'

    def add_arguments(self, parser):
        parser.add_argument('archivo')
        parser.add_argument('--cambio', type=Decimal, required=True, help='Bs por dólar, p. ej. 12.1')
        parser.add_argument('--usuario', help='Usuario que firma el historial de precios (por defecto, el primer superusuario).')
        parser.add_argument('--titulos', help='CSV con títulos corregidos a mano (columnas Plataforma, Nombre_en_inventario, '
                                               'Nombre, Descripcion, Genero, Observaciones): manda sobre lo que se deduce.')
        parser.add_argument('--simular', action='store_true', help='Muestra lo que haría sin guardar nada.')

    @transaction.atomic
    def handle(self, archivo, cambio, usuario, titulos, simular, **opts):
        User = get_user_model()
        usuario = User.objects.get(username=usuario) if usuario else User.objects.filter(is_superuser=True).order_by('pk').first()
        if not usuario:
            raise CommandError('No hay superusuario para el historial de precios: pasa --usuario.')
        filas = leer_pdf(archivo)
        corregidos = {}
        if titulos:
            with open(titulos, encoding='utf-8-sig', newline='') as f:
                corregidos = {(t['Plataforma'], t['Nombre_en_inventario']): t for t in csv.DictReader(f)}
        if not filas:
            raise CommandError('No se encontraron juegos en el PDF: ¿cambió el formato?')

        tipo = TipoProducto.objects.get(codigo='videojuego')
        plataformas = {k: Plataforma.objects.get_or_create(nombre=v)[0] for k, v in PLATAFORMAS.items()}
        productos = {p.codigo_sku: p for p in Producto.objects.filter(tipo=tipo).prefetch_related('plataformas').select_related('videojuego')}
        nombre_a_clave = {v.lower(): k for k, v in PLATAFORMAS.items()}
        skus_por_plataforma = {}
        for p in productos.values():
            for plat in p.plataformas.all():
                if plat.nombre.lower() in nombre_a_clave:
                    skus_por_plataforma.setdefault(nombre_a_clave[plat.nombre.lower()], set()).add(p.codigo_sku)

        nuevos_skus, exactos, parecidos = emparejar(filas, skus_por_plataforma, set(productos))
        encontrados = exactos | parecidos  # {fila: sku existente}
        cambiados, sin_cambio, creados, revisar = [], 0, [], []

        # Título de cada fila nueva: el del CSV de correcciones, el del juego más parecido del catálogo o el del PDF.
        titulos_nuevos = {}
        for i in (i for i in range(len(filas)) if i not in encontrados):
            plat, nombre_prov, _ = filas[i]
            base, puntaje = titulo_del_catalogo(nombre_prov, productos.values())
            t = corregidos.get((plat, nombre_prov))
            if t:
                titulos_nuevos[i] = (t['Nombre'], t['Descripcion'], t['Genero'], t.get('Observaciones', ''))
            elif puntaje >= TITULO_MIN:
                titulos_nuevos[i] = (base.nombre, base.descripcion, getattr(getattr(base, 'videojuego', None), 'genero', ''),
                                     '' if puntaje == 1 else f'título tomado de "{base.nombre}", verificar edición')
            else:
                titulos_nuevos[i] = (nombre_prov, '', '', 'título sin corregir, falta descripción y género')
            # Ya existe con ese título en la plataforma (p. ej. creado a mano con otro SKU): es ese, no uno nuevo.
            mismo = next((sku for sku in skus_por_plataforma.get(plat, ()) if sku not in encontrados.values()
                          and productos[sku].nombre.casefold() == titulos_nuevos[i][0].casefold()), None)
            if mismo:
                encontrados[i] = mismo
                revisar.append(f'  {PLATAFORMAS[plat]}: "{nombre_prov}" se tomó como {mismo} (mismo título).')
                del titulos_nuevos[i]

        for i, sku in encontrados.items():
            plat, nombre_prov, usd = filas[i]
            p = productos[sku]
            if i in parecidos:
                revisar.append(f'  {PLATAFORMAS[plat]}: "{nombre_prov}" se tomó como {sku} ({p.nombre}).')
            mayor = (usd * cambio).quantize(Decimal('0.01'))
            if p.precio_mayor == mayor and p.precio_unitario == mayor + MARGEN:
                sin_cambio += 1
                continue
            anteriores = {c: getattr(p, c) for c in CAMPOS_PRECIO}
            p.precio_mayor, p.precio_unitario = mayor, mayor + MARGEN
            p.save(update_fields=[*CAMPOS_PRECIO, 'updated_at'])
            registrar_precios(p, anteriores, usuario)
            cambiados.append(f'  {p.nombre} ({PLATAFORMAS[plat]}): {anteriores["precio_unitario"]} → {p.precio_unitario} Bs')

        for i, (nombre, descripcion, genero, duda) in titulos_nuevos.items():
            plat, nombre_prov, usd = filas[i]
            mayor = (usd * cambio).quantize(Decimal('0.01'))
            p = Producto.objects.create(codigo_sku=nuevos_skus[i], tipo=tipo, nombre=nombre, descripcion=descripcion,
                                        precio_mayor=mayor, precio_unitario=mayor + MARGEN)
            VideojuegoExt.objects.create(producto=p, genero=genero)
            p.plataformas.set([plataformas[plat]])
            registrar_precios(p, {}, usuario)
            creados.append(f'  "{nombre_prov}" → {nombre} ({PLATAFORMAS[plat]}): {p.precio_unitario} Bs')
            if duda:
                revisar.append(f'  {p.codigo_sku}: {duda}')

        ausentes = sorted(f'  {p.nombre} ({p.codigo_sku})' for sku, p in productos.items()
                          if p.activo and sku not in encontrados.values() and any(sku in s for s in skus_por_plataforma.values()))

        for titulo, lineas in [('Precios cambiados', cambiados), ('Nuevos', creados),
                               ('Para revisar a mano', revisar), ('Ya no están en el PDF (siguen activos)', ausentes)]:
            if lineas:
                self.stdout.write(f'\n{titulo} ({len(lineas)}):\n' + '\n'.join(lineas))
        self.stdout.write(self.style.SUCCESS(
            f'\n{len(filas)} filas: {len(cambiados)} con precio nuevo, {sin_cambio} sin cambio, {len(creados)} nuevos.'))
        if simular:
            transaction.set_rollback(True)
            self.stdout.write(self.style.WARNING('Simulación: no se guardó nada.'))
