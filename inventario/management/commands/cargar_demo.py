"""Datos de prueba que recorren todos los flujos con cada rol, usando la API real (permisos incluidos).

Uso: docker compose exec web python manage.py cargar_demo
Para empezar de cero: docker compose down -v && docker compose up -d
"""
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.models import Group, User
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from rest_framework.test import APIClient

from catalogo.models import Producto
from inventario.models import EstadoItem, Item, Ubicacion
from proveedores.models import Contacto

USUARIOS = [
    # usuario, contraseña, grupo (None = superusuario)
    ('admin', 'admin123', None),
    ('jefe', 'jefe123', 'jefe_ventas'),
    ('vendedor1', 'vendedor123', 'vendedor'),
    ('vendedor2', 'vendedor123', 'vendedor'),
]

PRODUCTOS = [
    # tipo, sku, nombre, marca, categoría, precio, precio mayor, plataformas, extra
    ('videojuego', 'VJ-ZELDA-TOTK', 'The Legend of Zelda: Tears of the Kingdom', 'Nintendo', 'RPG', '450.00', '400.00', ['Nintendo Switch'],
     {'videojuego': {'genero': 'Aventura', 'jugadores_loc': 1, 'trama': 'Link explora las islas del cielo de Hyrule.'}, 'precio_segunda_mano': '300.00'}),
    ('videojuego', 'VJ-FC25-PS5', 'EA Sports FC 25', 'EA', 'Deportes', '420.00', None, ['PlayStation 5'],
     {'videojuego': {'genero': 'Deportes', 'jugadores_loc': 4}}),
    ('videojuego', 'VJ-GOW-PS5', 'God of War Ragnarök', 'Sony', 'Acción', '380.00', None, ['PlayStation 5'],
     {'videojuego': {'genero': 'Acción', 'jugadores_loc': 1}}),
    ('videojuego', 'VJ-MARIO-KART', 'Mario Kart 8 Deluxe', 'Nintendo', 'Carreras', '400.00', '360.00', ['Nintendo Switch'],
     {'videojuego': {'genero': 'Carreras', 'jugadores_loc': 4}}),
    ('consola', 'CON-PS5-SLIM', 'PlayStation 5 Slim', 'Sony', 'Consolas', '4800.00', None, [],
     {'consola': {'almacenamiento': '1TB SSD', 'cant_controles': 1}, 'contenido': {'items': ['Consola', 'DualSense', 'Cable HDMI', 'Cable de poder']}}),
    ('consola', 'CON-SWITCH-OLED', 'Nintendo Switch OLED', 'Nintendo', 'Consolas', '3200.00', None, [],
     {'consola': {'almacenamiento': '64GB', 'cant_controles': 2}}),
    ('accesorio', 'ACC-DUALSENSE', 'Mando inalámbrico DualSense', 'Sony', 'Mandos', '550.00', '480.00', ['PlayStation 5', 'PC'], {}),
    ('accesorio', 'ACC-PRO-CTRL', 'Nintendo Switch Pro Controller', 'Nintendo', 'Mandos', '520.00', None, ['Nintendo Switch'], {}),
    ('electronico', 'ELE-HX-CLOUD2', 'Audífonos HyperX Cloud II', 'HyperX', 'Audio', '650.00', '590.00', ['PC', 'PlayStation 5'], {}),
    ('electronico', 'ELE-JBL-GO3', 'Parlante JBL Go 3', 'JBL', 'Audio', '300.00', None, [], {}),
]

CATEGORIAS = {'Videojuegos': ['RPG', 'Deportes', 'Acción', 'Carreras'], 'Accesorios': ['Mandos'], 'Electrónica': ['Audio'], 'Consolas': []}


def hace(dias):
    return (timezone.now() - timedelta(days=dias)).isoformat()


class Api:
    def __init__(self):
        self.client = APIClient(SERVER_NAME='localhost')

    def como(self, usuario):
        self.client.force_authenticate(usuario)
        return self

    def _ok(self, r, metodo, url, esperado):
        if r.status_code != esperado:
            raise CommandError(f'{metodo} {url} → {r.status_code} (esperado {esperado}): {r.data}')
        return r.data

    def get(self, url):
        return self._ok(self.client.get(url), 'GET', url, 200)

    def post(self, url, data=None, esperado=201):
        return self._ok(self.client.post(url, data, format='json'), 'POST', url, esperado)

    def patch(self, url, data):
        return self._ok(self.client.patch(url, data, format='json'), 'PATCH', url, 200)


class Command(BaseCommand):
    help = 'Carga datos de prueba (solo desarrollo) recorriendo los flujos con cada rol.'

    def handle(self, *args, **opts):
        if not settings.DEBUG:
            raise CommandError('Solo con DEBUG=1: crea usuarios con contraseñas conocidas.')
        if Producto.objects.exists():
            raise CommandError('Ya hay productos. Para empezar de cero: docker compose down -v && docker compose up -d')
        with transaction.atomic():
            self.cargar()

    def cargar(self):
        u = self.usuarios()
        api = Api()
        log = lambda msg: self.stdout.write(f'  · {msg}')

        # --- Admin: ubicaciones y plataformas (solo admin las administra).
        api.como(u['admin'])
        almacen = Ubicacion.objects.get(nombre='Almacén principal').pk
        centro = api.post('/api/ubicaciones/', {'nombre': 'Sucursal Centro', 'tipo': 'sucursal', 'direccion': 'Av. Principal 123'})['id']
        norte = api.post('/api/ubicaciones/', {'nombre': 'Sucursal Norte', 'tipo': 'sucursal', 'direccion': 'Calle Norte 456'})['id']
        plataformas = {n: api.post('/api/plataformas/', {'nombre': n})['id'] for n in ('PlayStation 5', 'Nintendo Switch', 'PC')}
        log('admin: ubicaciones (Almacén principal, Sucursal Centro, Sucursal Norte) y plataformas')

        # --- Jefe de ventas: catálogo, proveedores, compras, precios.
        api.como(u['jefe'])
        categorias = {}
        for padre, hijas in CATEGORIAS.items():
            categorias[padre] = api.post('/api/categorias/', {'nombre': padre})['id']
            for hija in hijas:
                categorias[hija] = api.post('/api/categorias/', {'nombre': hija, 'padre': categorias[padre]})['id']
        tipos = {t['codigo']: t['id'] for t in api.get('/api/tipos/')['results']}
        prod = {}
        for tipo, sku, nombre, marca, cat, precio, mayor, plats, extra in PRODUCTOS:
            prod[sku] = api.post('/api/productos/', {
                'tipo': tipos[tipo], 'codigo_sku': sku, 'nombre': nombre, 'marca': marca, 'categoria': categorias[cat],
                'precio_unitario': precio, 'plataformas': [plataformas[p] for p in plats], **extra,
            })['id']
        log(f'jefe: {len(categorias)} categorías y {len(prod)} productos de 4 rubros')

        gamezone = api.post('/api/proveedores/', {'nombre': 'Distribuidora GameZone', 'fecha_contacto': '2025-03-01'})['id']
        tecno = api.post('/api/proveedores/', {'nombre': 'TecnoImport SRL', 'fecha_contacto': '2025-06-15'})['id']
        api.post('/api/contactos/', {'proveedor': gamezone, 'nombre': 'Carla Rojas', 'telefono': '70011122', 'correo': 'carla@gamezone.test', 'principal': True})
        api.post('/api/contactos/', {'proveedor': gamezone, 'nombre': 'Luis Pérez', 'telefono': '70033344'})
        api.post('/api/contactos/', {'proveedor': tecno, 'nombre': 'Ana Vargas', 'correo': 'ventas@tecnoimport.test', 'principal': True})
        log('jefe: 2 proveedores con contactos')

        def comprar(proveedor, ubicacion, dias, lineas):
            return api.post('/api/compras/', {
                'proveedor': proveedor, 'ubicacion': ubicacion, 'fecha_compra': hace(dias),
                'detalles': [{'producto': prod[sku], 'cantidad': n, 'precio_unitario_compra': p, 'segunda_mano': usado} for sku, n, p, usado in lineas],
            })

        compra1 = comprar(gamezone, almacen, 30, [
            ('VJ-ZELDA-TOTK', 6, '300.00', False), ('VJ-FC25-PS5', 8, '280.00', False), ('VJ-GOW-PS5', 5, '250.00', False),
            ('VJ-MARIO-KART', 6, '270.00', False), ('CON-PS5-SLIM', 4, '3900.00', False), ('ACC-DUALSENSE', 10, '380.00', False),
        ])
        comprar(tecno, almacen, 25, [
            ('CON-SWITCH-OLED', 3, '2600.00', False), ('ACC-PRO-CTRL', 6, '350.00', False),
            ('ELE-HX-CLOUD2', 5, '450.00', False), ('ELE-JBL-GO3', 8, '190.00', False),
        ])
        comprar(gamezone, centro, 20, [('VJ-FC25-PS5', 3, '285.00', False), ('VJ-ZELDA-TOTK', 2, '200.00', True)])
        erronea = comprar(tecno, norte, 19, [('ELE-JBL-GO3', 2, '195.00', False)])
        api.post(f'/api/compras/{erronea["id"]}/cancelar/', esperado=200)
        log('jefe: 3 compras (2 al almacén, 1 directa a Centro con usados) y 1 compra cancelada por error')

        api.patch(f'/api/productos/{prod["VJ-FC25-PS5"]}/', {'precio_unitario': '380.00'})
        api.patch(f'/api/productos/{prod["CON-PS5-SLIM"]}/', {'precio_unitario': '4950.00'})
        log('jefe: 2 cambios de precio (quedan en el historial)')

        # --- Admin: precios por mayor, traspasos del almacén a las sucursales y una pieza defectuosa.
        api.como(u['admin'])
        for _, sku, _, _, _, _, mayor, _, _ in PRODUCTOS:
            if mayor:
                api.patch(f'/api/productos/{prod[sku]}/', {'precio_mayor': mayor})

        def piezas(sku, ubicacion, n, segunda_mano=False):
            codigos = list(Item.objects.filter(producto=prod[sku], ubicacion=ubicacion, estado=EstadoItem.DISPONIBLE, segunda_mano=segunda_mano)
                           .order_by('codigo_unico').values_list('codigo_unico', flat=True)[:n])
            if len(codigos) < n:
                raise CommandError(f'Faltan piezas de {sku}: hay {len(codigos)}, se piden {n}.')
            return codigos

        def traspasar(destino, cantidades, notas):
            items = [c for sku, n in cantidades.items() for c in piezas(sku, almacen, n)]
            api.post('/api/traspasos/', {'origen': almacen, 'destino': destino, 'items': items, 'notas': notas, 'fecha': hace(18)})

        traspasar(centro, {'VJ-ZELDA-TOTK': 2, 'VJ-GOW-PS5': 2, 'VJ-MARIO-KART': 2, 'CON-PS5-SLIM': 1, 'ACC-DUALSENSE': 4,
                           'CON-SWITCH-OLED': 1, 'ELE-HX-CLOUD2': 3, 'ELE-JBL-GO3': 3, 'ACC-PRO-CTRL': 2}, 'Apertura Centro')
        traspasar(norte, {'VJ-ZELDA-TOTK': 2, 'VJ-FC25-PS5': 4, 'VJ-MARIO-KART': 2, 'CON-PS5-SLIM': 1, 'ACC-DUALSENSE': 3,
                          'CON-SWITCH-OLED': 1, 'ACC-PRO-CTRL': 2, 'ELE-JBL-GO3': 3}, 'Apertura Norte')
        dualsense = Item.objects.get(codigo_unico=piezas('ACC-DUALSENSE', almacen, 1)[0]).pk
        api.patch(f'/api/inventario/{dualsense}/', {'estado': 'defectuoso', 'notas': 'Drift en el stick izquierdo'})
        log('admin: 2 traspasos almacén → sucursales y 1 mando marcado defectuoso')

        # --- Ventas por rol y sucursal.
        def vender(usuario, sucursal, dias, lineas):
            api.como(u[usuario])
            return api.post('/api/ventas/', {'sucursal': sucursal, 'fecha_venta': hace(dias), 'items': lineas})

        def linea(sku, sucursal, segunda_mano=False, **extra):
            return {'codigo_unico': piezas(sku, sucursal, 1, segunda_mano)[0], **extra}

        vender('vendedor1', centro, 15, [linea('VJ-ZELDA-TOTK', centro), linea('ACC-DUALSENSE', centro)])
        vender('vendedor1', centro, 12, [linea('CON-PS5-SLIM', centro), linea('ACC-DUALSENSE', centro, descuento='50.00')])
        fc25 = piezas('VJ-FC25-PS5', norte, 2)
        vender('vendedor2', norte, 10, [{'codigo_unico': c} for c in fc25])
        vender('vendedor2', norte, 8, [linea('VJ-MARIO-KART', norte), linea('ACC-PRO-CTRL', norte)])
        hx = piezas('ELE-HX-CLOUD2', centro, 2)
        vender('jefe', centro, 6, [{'codigo_unico': c, 'precio_unitario_aplicado': '600.00'} for c in hx])
        vender('vendedor2', norte, 3, [linea('CON-SWITCH-OLED', norte)])
        vender('vendedor1', centro, 1, [linea('VJ-ZELDA-TOTK', centro, segunda_mano=True)])
        log('vendedores y jefe: 7 ventas (descuento de vendedor, precio especial del jefe, artículo usado)')

        # --- Cambios con el cliente (vendedor1).
        gow_vendido = linea('VJ-GOW-PS5', centro)
        venta_gow = vender('vendedor1', centro, 5, [gow_vendido])
        api.post(f'/api/ventas/{venta_gow["id"]}/cambiar/', {
            'devueltos': [gow_vendido['codigo_unico']], 'nuevos': [linea('VJ-GOW-PS5', centro)], 'motivo': 'El disco no lee',
        })
        jbl = linea('ELE-JBL-GO3', centro)
        venta_jbl = vender('vendedor1', centro, 4, [jbl])
        api.post(f'/api/ventas/{venta_jbl["id"]}/cambiar/', {
            'devueltos': [jbl['codigo_unico']], 'nuevos': [linea('ELE-HX-CLOUD2', centro)], 'motivo': 'Prefiere audífonos; paga la diferencia',
        })
        log('vendedor1: cambio por el mismo producto (falla) y cambio por otro producto pagando la diferencia')

        # --- Admin anula una venta mal registrada.
        venta_error = vender('vendedor1', centro, 2, [linea('VJ-MARIO-KART', centro)])
        api.como(u['admin']).post(f'/api/ventas/{venta_error["id"]}/anular/', esperado=200)
        log('admin: anula una venta mal registrada (la pieza vuelve a stock)')

        # --- Jefe: el GOW fallado vuelve al proveedor a cambio de uno nuevo, directo a Centro.
        api.como(u['jefe']).post(f'/api/compras/{compra1["id"]}/cambiar/', {
            'devueltos': [gow_vendido['codigo_unico']], 'ubicacion': centro, 'motivo': 'Disco defectuoso devuelto por cliente',
            'nuevos': [{'producto': prod['VJ-GOW-PS5'], 'cantidad': 1, 'precio_unitario_compra': '250.00'}],
        })
        log('jefe: cambio con el proveedor del juego fallado (el reemplazo entra a Centro)')

        self.resumen(centro, norte, almacen)

    def usuarios(self):
        usuarios = {}
        for nombre, clave, grupo in USUARIOS:
            user, creado = User.objects.get_or_create(username=nombre, defaults={'is_superuser': grupo is None, 'is_staff': grupo is None})
            if creado:
                user.set_password(clave)
                user.save()
            if grupo:
                user.groups.add(Group.objects.get(name=grupo))
            usuarios[nombre] = user
        return usuarios

    def resumen(self, centro, norte, almacen):
        disponibles = Item.objects.filter(estado=EstadoItem.DISPONIBLE)
        self.stdout.write(self.style.SUCCESS('\nDatos de prueba cargados.'))
        self.stdout.write(
            f'Stock disponible → Almacén: {disponibles.filter(ubicacion=almacen).count()}, '
            f'Centro: {disponibles.filter(ubicacion=centro).count()}, Norte: {disponibles.filter(ubicacion=norte).count()}'
        )
        self.stdout.write('\nUsuarios (contraseña):')
        for nombre, clave, grupo in USUARIOS:
            self.stdout.write(f'  {nombre:<10} {clave:<12} {grupo or "admin (superusuario)"}')
        self.stdout.write(f'\nContactos de proveedores: {Contacto.objects.count()}. Prueba en http://localhost:8001/api/docs/')
