import shutil
import tempfile
from io import BytesIO

from django.contrib.auth.models import Group, User
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from PIL import Image
from rest_framework.test import APIClient, APITestCase


class Base(APITestCase):
    def setUp(self):
        cache.clear()  # la tienda pública se guarda en caché entre pruebas
        self.admin = User.objects.create_user('caja', is_superuser=True)
        self.client.force_authenticate(self.admin)
        self.suc = self.client.post('/api/ubicaciones/', {'nombre': 'Centro', 'tipo': 'sucursal'}).data['id']

    def post(self, url, data, esperado=201):
        r = self.client.post(url, data, format='json')
        self.assertEqual(r.status_code, esperado, r.data)
        return r.data

    def crear_producto(self, sku, precio, tipo='videojuego'):
        tipo_id = next(t['id'] for t in self.client.get('/api/tipos/').data['results'] if t['codigo'] == tipo)
        return self.post('/api/productos/', {'tipo': tipo_id, 'codigo_sku': sku, 'nombre': sku, 'precio_unitario': precio})

    def estado(self, codigo):
        return self.client.get(f'/api/inventario/?codigo={codigo}').data['results'][0]['estado']



class FlujoCompraVentaTest(Base):
    def test_flujo_completo(self):
        tipo = self.client.get('/api/tipos/').data['results']
        consola = next(t['id'] for t in tipo if t['codigo'] == 'consola')
        prod = self.post('/api/productos/', {
            'tipo': consola, 'codigo_sku': 'CON-PS5', 'nombre': 'PlayStation 5', 'precio_unitario': '4000.00',
            'consola': {'almacenamiento': '1TB SSD', 'cant_controles': 1},
        })
        self.assertEqual(prod['consola']['almacenamiento'], '1TB SSD')
        prov = self.post('/api/proveedores/', {'nombre': 'Distribuidora X'})

        # Compra: genera una unidad por pieza con código correlativo por producto.
        compra = self.post('/api/compras/', {'ubicacion': self.suc, 'proveedor': prov['id'], 'detalles': [{'producto': prod['id'], 'cantidad': 3, 'precio_unitario_compra': '3000.00'}]})
        self.assertEqual(compra['total'], '9000.00')
        self.assertEqual(compra['detalles'][0]['items'], ['CON-PS5-0001', 'CON-PS5-0002', 'CON-PS5-0003'])
        compra2 = self.post('/api/compras/', {'ubicacion': self.suc, 'proveedor': prov['id'], 'detalles': [{'producto': prod['id'], 'cantidad': 1, 'precio_unitario_compra': '3100.00', 'segunda_mano': True}]})
        self.assertEqual(compra2['detalles'][0]['items'], ['CON-PS5-0004'])
        self.assertEqual(self.client.get(f'/api/productos/{prod["id"]}/').data['precio_compra_referencia'], '3100.00')
        self.assertEqual(self.client.get(f'/api/producto-proveedor/?producto={prod["id"]}').data['results'][0]['precio_compra_actual'], '3100.00')
        self.assertEqual(self.client.get(f'/api/productos/{prod["id"]}/').data['stock'], 4)

        # Venta: precio de catálogo por defecto, descuento por línea, total calculado en el servidor.
        venta = self.post('/api/ventas/', {'sucursal': self.suc, 'items': [{'codigo_unico': 'CON-PS5-0001'}, {'codigo_unico': 'CON-PS5-0002', 'precio_unitario_aplicado': '3800.00', 'descuento': '100.00'}]})
        self.assertEqual(venta['total'], '7700.00')
        self.assertEqual(venta['vendedor_nombre'], 'caja')  # sale del JWT, no del cliente
        self.assertEqual(self.client.get('/api/ventas/?vendedor=999').data['count'], 0)
        self.assertEqual(self.client.get('/api/inventario/?codigo=CON-PS5-0001').data['results'][0]['estado'], 'vendido')
        self.assertEqual(self.client.get(f'/api/productos/{prod["id"]}/').data['stock'], 2)

        # No se puede vender dos veces la misma pieza, ni piezas inexistentes, ni con descuento mayor al precio.
        self.post('/api/ventas/', {'sucursal': self.suc, 'items': [{'codigo_unico': 'CON-PS5-0001'}]}, esperado=400)
        self.post('/api/ventas/', {'sucursal': self.suc, 'items': [{'codigo_unico': 'NO-EXISTE'}]}, esperado=400)
        self.post('/api/ventas/', {'sucursal': self.suc, 'items': [{'codigo_unico': 'CON-PS5-0003', 'descuento': '5000'}]}, esperado=400)
        self.assertEqual(self.client.get('/api/inventario/?codigo=CON-PS5-0003').data['results'][0]['estado'], 'disponible')

        # "vendido" no se toca a mano.
        item = self.client.get('/api/inventario/?codigo=CON-PS5-0001').data['results'][0]
        self.assertEqual(self.client.patch(f'/api/inventario/{item["id"]}/', {'estado': 'disponible'}, format='json').status_code, 400)

        # Anular: cancelada devuelve las piezas a stock; no se anula dos veces.
        anulada = self.post(f'/api/ventas/{venta["id"]}/anular/', None, esperado=200)
        self.assertEqual(anulada['estado'], 'cancelada')
        self.assertEqual(self.client.get(f'/api/productos/{prod["id"]}/').data['stock'], 4)
        self.post(f'/api/ventas/{venta["id"]}/anular/', None, esperado=409)

        # Producto con unidades no se borra (409, no 500); búsqueda parcial y por texto.
        self.assertEqual(self.client.delete(f'/api/productos/{prod["id"]}/').status_code, 409)
        self.assertEqual(self.client.get('/api/productos/?q=play').data['count'], 1)
        self.assertEqual(self.client.get('/api/productos/?q=playstation&tipo=accesorio').data['count'], 0)

    def test_requiere_jwt(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get('/api/productos/').status_code, 401)

    def test_docs_publicas(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get('/api/schema/').status_code, 200)
        self.assertEqual(self.client.get('/api/docs/').status_code, 200)

    def test_cancelar_compra(self):
        tipo = next(t['id'] for t in self.client.get('/api/tipos/').data['results'] if t['codigo'] == 'accesorio')
        prod = self.post('/api/productos/', {'tipo': tipo, 'codigo_sku': 'ACC-1', 'nombre': 'Mando', 'precio_unitario': '300.00'})
        prov = self.post('/api/proveedores/', {'nombre': 'P'})
        stock = lambda: self.client.get(f'/api/productos/{prod["id"]}/').data['stock']
        ref = lambda: self.client.get(f'/api/productos/{prod["id"]}/').data['precio_compra_referencia']
        pp = lambda: self.client.get(f'/api/producto-proveedor/?producto={prod["id"]}').data['results'][0]['precio_compra_actual']
        comprar = lambda precio: self.post('/api/compras/', {'ubicacion': self.suc, 'proveedor': prov['id'], 'detalles': [{'producto': prod['id'], 'cantidad': 2, 'precio_unitario_compra': precio}]})

        c1 = comprar('100.00')
        c2 = comprar('150.00')
        self.assertEqual((stock(), ref(), pp()), (4, '150.00', '150.00'))

        # Cancelar la última: sus unidades salen del inventario y los precios vuelven a los de la compra vigente.
        cancelada = self.post(f'/api/compras/{c2["id"]}/cancelar/', None, esperado=200)
        self.assertEqual(cancelada['estado'], 'cancelada')
        self.assertEqual(cancelada['detalles'][0]['items'], [])
        self.assertEqual((stock(), ref(), pp()), (2, '100.00', '100.00'))
        self.assertEqual(self.client.get('/api/inventario/?codigo=ACC-1-0003').data['count'], 0)
        self.post(f'/api/compras/{c2["id"]}/cancelar/', None, esperado=409)
        self.assertEqual(self.client.get('/api/compras/?estado=cancelada').data['count'], 1)

        # Con una unidad vendida (aunque la venta se anule después) no se cancela, y nada cambia.
        v = self.post('/api/ventas/', {'sucursal': self.suc, 'items': [{'codigo_unico': 'ACC-1-0001'}]})
        r = self.client.post(f'/api/compras/{c1["id"]}/cancelar/')
        self.assertEqual((r.status_code, r.data['unidades']), (409, ['ACC-1-0001']))
        self.post(f'/api/ventas/{v["id"]}/anular/', None, esperado=200)
        self.assertEqual(self.client.post(f'/api/compras/{c1["id"]}/cancelar/').status_code, 409)
        self.assertEqual(stock(), 2)

        # Los códigos no se reutilizan tras cancelar.
        self.assertEqual(comprar('120.00')['detalles'][0]['items'], ['ACC-1-0005', 'ACC-1-0006'])

    def test_cambio_venta(self):
        zelda, mario, mando = self.crear_producto('ZEL', '500.00'), self.crear_producto('MAR', '400.00'), self.crear_producto('MAN', '300.00', 'accesorio')
        prov = self.post('/api/proveedores/', {'nombre': 'P'})
        self.post('/api/compras/', {'ubicacion': self.suc, 'proveedor': prov['id'], 'detalles': [
            {'producto': p['id'], 'cantidad': 2, 'precio_unitario_compra': '100.00'} for p in (zelda, mario, mando)
        ]})
        venta = self.post('/api/ventas/', {'sucursal': self.suc, 'items': [{'codigo_unico': 'MAR-0001'}, {'codigo_unico': 'MAN-0001', 'descuento': '50.00'}]})
        self.assertEqual(venta['total'], '650.00')
        cambiar = f'/api/ventas/{venta["id"]}/cambiar/'

        # Mismo producto por fallado: diferencia 0.
        c1 = self.post(cambiar, {'devueltos': ['MAR-0001'], 'nuevos': [{'codigo_unico': 'MAR-0002'}], 'motivo': 'No lee el disco'})
        self.assertEqual((c1['valor_devuelto'], c1['valor_nuevo'], c1['diferencia']), ('400.00', '400.00', '0.00'))
        self.assertEqual((c1['piezas_devueltas'], c1['piezas_nuevas'], c1['usuario_nombre']), (['MAR-0001'], ['MAR-0002'], 'caja'))
        self.assertEqual((self.estado('MAR-0001'), self.estado('MAR-0002')), ('devuelto', 'vendido'))

        # Mando (pagó 250) por Zelda (500): paga 250 de diferencia; el total de la venta lo refleja.
        c2 = self.post(cambiar, {'devueltos': ['MAN-0001'], 'nuevos': [{'codigo_unico': 'ZEL-0001'}]})
        self.assertEqual(c2['diferencia'], '250.00')
        v = self.client.get(f'/api/ventas/{venta["id"]}/').data
        self.assertEqual(v['total'], '900.00')
        vigentes = sorted(d['codigo_unico'] for d in v['detalles'] if d['devuelto_en'] is None)
        self.assertEqual(vigentes, ['MAR-0002', 'ZEL-0001'])
        self.assertEqual(len(v['cambios']), 2)

        # Rechazos: sin devolución de dinero, pieza ya entregada, pieza de otra venta, pieza no disponible.
        r = self.client.post(cambiar, {'devueltos': ['ZEL-0001'], 'nuevos': [{'codigo_unico': 'MAN-0002'}]}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertIn('No hay devolución de dinero', r.data['nuevos'][0])
        self.assertEqual(self.estado('MAN-0002'), 'disponible')  # nada quedó a medias
        self.post(cambiar, {'devueltos': ['MAR-0001'], 'nuevos': [{'codigo_unico': 'ZEL-0002'}]}, esperado=400)
        self.post(cambiar, {'devueltos': ['ZEL-0002'], 'nuevos': [{'codigo_unico': 'ZEL-0002'}]}, esperado=400)
        self.post(cambiar, {'devueltos': ['ZEL-0001'], 'nuevos': [{'codigo_unico': 'MAR-0002'}]}, esperado=400)

        # Bajar el precio al nuevo para igualar sí vale (decisión del vendedor).
        self.post(cambiar, {'devueltos': ['ZEL-0001'], 'nuevos': [{'codigo_unico': 'MAN-0002', 'precio_unitario_aplicado': '500.00'}]})

        # Con cambios ya no se anula; la pieza devuelta se revisa y vuelve a la venta.
        self.post(f'/api/ventas/{venta["id"]}/anular/', None, esperado=409)
        item = self.client.get('/api/inventario/?codigo=MAR-0001').data['results'][0]
        self.assertEqual(self.client.patch(f'/api/inventario/{item["id"]}/', {'estado': 'disponible'}, format='json').status_code, 200)

    def test_cambio_proveedor(self):
        zelda, mario = self.crear_producto('ZEL', '500.00'), self.crear_producto('MAR', '400.00')
        prov = self.post('/api/proveedores/', {'nombre': 'P'})
        compra = self.post('/api/compras/', {'ubicacion': self.suc, 'proveedor': prov['id'], 'detalles': [{'producto': zelda['id'], 'cantidad': 3, 'precio_unitario_compra': '300.00'}]})
        otra = self.post('/api/compras/', {'ubicacion': self.suc, 'proveedor': prov['id'], 'detalles': [{'producto': mario['id'], 'cantidad': 1, 'precio_unitario_compra': '250.00'}]})
        cambiar = f'/api/compras/{compra["id"]}/cambiar/'
        stock = lambda p: self.client.get(f'/api/productos/{p["id"]}/').data['stock']
        self.post('/api/ventas/', {'sucursal': self.suc, 'items': [{'codigo_unico': 'ZEL-0001'}]})

        # Mismo producto: entra una pieza nueva con código nuevo, la entregada sale del stock.
        c1 = self.post(cambiar, {'devueltos': ['ZEL-0002'], 'nuevos': [{'producto': zelda['id'], 'cantidad': 1, 'precio_unitario_compra': '300.00'}], 'motivo': 'Caja dañada'})
        self.assertEqual((c1['diferencia'], c1['devueltos'], c1['nuevos'][0]['items']), ('0.00', ['ZEL-0002'], ['ZEL-0004']))
        self.assertEqual((self.estado('ZEL-0002'), self.estado('ZEL-0004'), stock(zelda)), ('devuelto_proveedor', 'disponible', 2))

        # Por otros productos pagando diferencia: 2 Mario a 250 por 1 Zelda de 300 → se paga 200.
        c2 = self.post(cambiar, {'devueltos': ['ZEL-0003'], 'nuevos': [{'producto': mario['id'], 'cantidad': 2, 'precio_unitario_compra': '250.00'}]})
        self.assertEqual((c2['diferencia'], c2['nuevos'][0]['items']), ('200.00', ['MAR-0002', 'MAR-0003']))
        c = self.client.get(f'/api/compras/{compra["id"]}/').data
        self.assertEqual((c['total'], len(c['cambios'])), ('1100.00', 2))
        self.assertEqual((stock(zelda), stock(mario)), (1, 3))

        # Rechazos: vale menos, pieza vendida, de otra compra, ya entregada. Nada queda a medias.
        r = self.client.post(cambiar, {'devueltos': ['ZEL-0004'], 'nuevos': [{'producto': mario['id'], 'cantidad': 1, 'precio_unitario_compra': '100.00'}]}, format='json')
        self.assertIn('No hay devolución de dinero', r.data['nuevos'][0])
        self.assertEqual((self.estado('ZEL-0004'), stock(mario)), ('disponible', 3))
        nuevo = [{'producto': zelda['id'], 'cantidad': 1, 'precio_unitario_compra': '300.00'}]
        for codigo in ('ZEL-0001', 'MAR-0001', 'ZEL-0002'):
            self.post(cambiar, {'devueltos': [codigo], 'nuevos': nuevo}, esperado=400)

        # Las piezas recibidas en un cambio también se pueden volver a cambiar; con cambios no se cancela.
        self.post(cambiar, {'devueltos': ['MAR-0002'], 'nuevos': [{'producto': mario['id'], 'cantidad': 1, 'precio_unitario_compra': '250.00'}]})
        self.assertEqual(self.client.post(f'/api/compras/{compra["id"]}/cancelar/').status_code, 409)
        self.post(f'/api/compras/{otra["id"]}/cancelar/', None, esperado=200)
        self.post(f'/api/compras/{otra["id"]}/cambiar/', {'devueltos': ['MAR-0001'], 'nuevos': nuevo}, esperado=400)

    def test_ubicaciones_y_traspasos(self):
        ubic = {u['nombre']: u['id'] for u in self.client.get('/api/ubicaciones/').data['results']}
        almacen, centro = ubic['Almacén principal'], self.suc
        norte = self.post('/api/ubicaciones/', {'nombre': 'Norte', 'tipo': 'sucursal'})['id']
        prod = self.crear_producto('ZEL', '500.00')
        prov = self.post('/api/proveedores/', {'nombre': 'P'})
        stock = lambda u=None: self.client.get(f'/api/productos/{prod["id"]}/' + (f'?ubicacion={u}' if u else '')).data['stock']
        donde = lambda c: self.client.get(f'/api/inventario/?codigo={c}').data['results'][0]['ubicacion_nombre']

        # Compra directa al almacén y compra directa a una sucursal.
        self.post('/api/compras/', {'ubicacion': almacen, 'proveedor': prov['id'], 'detalles': [{'producto': prod['id'], 'cantidad': 3, 'precio_unitario_compra': '300.00'}]})
        compra_norte = self.post('/api/compras/', {'ubicacion': norte, 'proveedor': prov['id'], 'detalles': [{'producto': prod['id'], 'cantidad': 1, 'precio_unitario_compra': '300.00'}]})
        self.assertEqual((stock(), stock(almacen), stock(centro), stock(norte)), (4, 3, 0, 1))
        self.assertEqual(self.client.get(f'/api/inventario/?ubicacion={almacen}').data['count'], 3)
        por_ubicacion = {f['ubicacion__nombre']: f['stock'] for f in self.client.get(f'/api/productos/{prod["id"]}/stock/').data}
        self.assertEqual(por_ubicacion, {'Almacén principal': 3, 'Norte': 1})

        # El listado trae el stock de cada ubicación y encuentra lo agotado en alguna sucursal, sin alterar `stock`.
        sin_stock = self.crear_producto('AAA', '10.00')['id']
        listar = lambda q: self.client.get(f'/api/productos/?{q}').data['results']
        reponer = lambda q='': [(f['id'], f['agotado_en'], f['almacen']) for f in self.client.get(f'/api/dashboard/{q}').data['reponer']]
        self.assertEqual({f['ubicacion']: f['stock'] for f in listar('q=ZEL')[0]['stock_ubicaciones']}, {almacen: 3, norte: 1})
        self.assertEqual([(p['id'], p['stock']) for p in listar('agotado=true&orden=disponibles')], [(prod['id'], 4), (sin_stock, 0)])
        self.assertEqual(reponer(), [(prod['id'], ['Centro'], 3), (sin_stock, ['Centro', 'Norte'], 0)])
        self.assertEqual(reponer(f'?sucursal={norte}'), [(sin_stock, ['Norte'], 0)])

        # Solo se vende en una sucursal y lo que está en ella.
        self.post('/api/ventas/', {'sucursal': almacen, 'items': [{'codigo_unico': 'ZEL-0001'}]}, esperado=400)
        r = self.client.post('/api/ventas/', {'sucursal': centro, 'items': [{'codigo_unico': 'ZEL-0001'}]}, format='json')
        self.assertIn('Almacén principal', r.data['items']['ZEL-0001'])

        # Traspaso almacén → Centro; ahora sí se vende en Centro.
        t = self.post('/api/traspasos/', {'origen': almacen, 'destino': centro, 'items': ['ZEL-0001', 'ZEL-0002'], 'notas': 'Reposición'})
        self.assertEqual((t['usuario_nombre'], t['items'], donde('ZEL-0001')), ('caja', ['ZEL-0001', 'ZEL-0002'], 'Centro'))
        self.assertEqual((stock(almacen), stock(centro)), (1, 2))
        self.assertNotIn(prod['id'], [p['id'] for p in listar('agotado=true')])
        venta = self.post('/api/ventas/', {'sucursal': centro, 'items': [{'codigo_unico': 'ZEL-0001'}]})
        self.assertEqual(venta['sucursal_nombre'], 'Centro')

        # Rechazos de traspaso: origen equivocado, pieza vendida, mismo origen y destino. Nada se mueve.
        r = self.client.post('/api/traspasos/', {'origen': almacen, 'destino': norte, 'items': ['ZEL-0003', 'ZEL-0002']}, format='json')
        self.assertEqual((r.status_code, list(r.data['items'])), (400, ['ZEL-0002']))
        self.assertEqual(donde('ZEL-0003'), 'Almacén principal')
        self.post('/api/traspasos/', {'origen': centro, 'destino': norte, 'items': ['ZEL-0001']}, esperado=400)
        self.post('/api/traspasos/', {'origen': centro, 'destino': centro, 'items': ['ZEL-0002']}, esperado=400)

        # La ubicación no se cambia a mano; cambio de venta toma piezas de la sucursal de la venta.
        item = self.client.get('/api/inventario/?codigo=ZEL-0003').data['results'][0]
        self.client.patch(f'/api/inventario/{item["id"]}/', {'ubicacion': norte}, format='json')
        self.assertEqual(donde('ZEL-0003'), 'Almacén principal')
        self.post(f'/api/ventas/{venta["id"]}/cambiar/', {'devueltos': ['ZEL-0001'], 'nuevos': [{'codigo_unico': 'ZEL-0004'}]}, esperado=400)  # está en Norte
        self.post(f'/api/ventas/{venta["id"]}/cambiar/', {'devueltos': ['ZEL-0001'], 'nuevos': [{'codigo_unico': 'ZEL-0002'}]})

        # Cambio con proveedor: lo recibido va al destino de la compra o al indicado.
        c = self.post(f'/api/compras/{compra_norte["id"]}/cambiar/', {'devueltos': ['ZEL-0004'], 'nuevos': [{'producto': prod['id'], 'cantidad': 1, 'precio_unitario_compra': '300.00'}]})
        self.assertEqual((c['ubicacion'], donde(c['nuevos'][0]['items'][0])), (norte, 'Norte'))
        c = self.post(f'/api/compras/{compra_norte["id"]}/cambiar/', {'ubicacion': almacen, 'devueltos': [c['nuevos'][0]['items'][0]], 'nuevos': [{'producto': prod['id'], 'cantidad': 1, 'precio_unitario_compra': '300.00'}]})
        self.assertEqual(donde(c['nuevos'][0]['items'][0]), 'Almacén principal')

        # Ubicación inactiva no recibe compras ni traspasos; con piezas no se borra; compra con traspasos no se cancela.
        self.client.patch(f'/api/ubicaciones/{norte}/', {'activo': False}, format='json')
        self.post('/api/compras/', {'ubicacion': norte, 'proveedor': prov['id'], 'detalles': [{'producto': prod['id'], 'cantidad': 1, 'precio_unitario_compra': '1'}]}, esperado=400)
        self.post('/api/traspasos/', {'origen': almacen, 'destino': norte, 'items': ['ZEL-0003']}, esperado=400)
        self.assertEqual(self.client.delete(f'/api/ubicaciones/{almacen}/').status_code, 409)
        compra_almacen = self.client.get(f'/api/compras/?ubicacion={almacen}').data['results'][0]
        self.assertEqual(self.client.post(f'/api/compras/{compra_almacen["id"]}/cancelar/').status_code, 409)

    def test_roles_y_permisos(self):
        def usuario(nombre, grupo=None):
            u = User.objects.create_user(nombre)
            if grupo:
                u.groups.add(Group.objects.get(name=grupo))
            return u
        vendedor, jefe, nadie = usuario('vende', 'vendedor'), usuario('jefe', 'jefe_ventas'), usuario('nadie')
        como = self.client.force_authenticate
        codigo = lambda r: r.status_code

        # Datos base (admin). Crear el producto deja su precio inicial en el historial.
        prod = self.crear_producto('ZEL', '500.00')
        prov = self.post('/api/proveedores/', {'nombre': 'P'})
        compra = self.post('/api/compras/', {'ubicacion': self.suc, 'proveedor': prov['id'], 'detalles': [{'producto': prod['id'], 'cantidad': 5, 'precio_unitario_compra': '300.00'}]})

        # Sin rol: autenticado pero sin acceso a nada (salvo saber quién es).
        como(nadie)
        self.assertEqual(codigo(self.client.get('/api/productos/')), 403)
        self.assertEqual(self.client.get('/api/auth/yo/').data['roles'], [])

        # Vendedor: consulta catálogo y stock (sin costos), vende a precio de catálogo con descuento, hace cambios. Nada más.
        como(vendedor)
        self.assertEqual(self.client.get('/api/auth/yo/').data['roles'], ['vendedor'])
        self.assertNotIn('precio_mayor', self.client.get(f'/api/productos/{prod["id"]}/').data)
        for url in ('/api/productos/', f'/api/productos/{prod["id"]}/stock/', '/api/inventario/', '/api/ubicaciones/', '/api/ventas/'):
            self.assertEqual(codigo(self.client.get(url)), 200, url)
        for url in ('/api/proveedores/', '/api/compras/', '/api/historial-precios/', '/api/traspasos/'):
            self.assertEqual(codigo(self.client.get(url)), 403, url)
        self.assertEqual(codigo(self.client.patch(f'/api/productos/{prod["id"]}/', {'precio_unitario': '1.00'})), 403)
        self.assertEqual(codigo(self.client.post('/api/compras/', {})), 403)
        self.assertEqual(codigo(self.client.post('/api/productos/', {})), 403)
        self.assertEqual(codigo(self.client.post('/api/categorias/', {'nombre': 'X'})), 403)
        self.assertNotIn('precio_compra_referencia', self.client.get(f'/api/productos/{prod["id"]}/').data)
        self.assertNotIn('precio_compra_referencia', self.client.get('/api/productos/').data['results'][0])
        r = self.client.post('/api/ventas/', {'sucursal': self.suc, 'items': [{'codigo_unico': 'ZEL-0001', 'precio_unitario_aplicado': '450.00'}]})
        self.assertIn('Solo jefe de ventas', r.data['items']['ZEL-0001'])
        venta = self.post('/api/ventas/', {'sucursal': self.suc, 'items': [{'codigo_unico': 'ZEL-0001', 'descuento': '50.00'}]})
        self.assertEqual((venta['total'], venta['vendedor_nombre']), ('450.00', 'vende'))
        self.post(f'/api/ventas/{venta["id"]}/cambiar/', {'devueltos': ['ZEL-0001'], 'nuevos': [{'codigo_unico': 'ZEL-0002', 'descuento': '50.00'}], 'motivo': 'Falla'})
        self.post(f'/api/ventas/{venta["id"]}/cambiar/', {'devueltos': ['ZEL-0002'], 'nuevos': [{'codigo_unico': 'ZEL-0005', 'precio_unitario_aplicado': '450.00'}]}, esperado=400)
        self.assertEqual(codigo(self.client.post(f'/api/ventas/{venta["id"]}/anular/')), 403)
        item = self.client.get('/api/inventario/?codigo=ZEL-0001').data['results'][0]
        self.assertEqual(codigo(self.client.patch(f'/api/inventario/{item["id"]}/', {'estado': 'disponible'})), 403)

        # Jefe de ventas: proveedores, compras, catálogo completo, precios (con historial), costos y ventas con precio libre.
        como(jefe)
        prov2 = self.post('/api/proveedores/', {'nombre': 'Nuevo'})
        self.assertEqual(codigo(self.client.delete(f'/api/proveedores/{prov2["id"]}/')), 403)
        self.post('/api/compras/', {'ubicacion': self.suc, 'proveedor': prov2['id'], 'detalles': [{'producto': prod['id'], 'cantidad': 1, 'precio_unitario_compra': '310.00'}]})
        self.post(f'/api/compras/{compra["id"]}/cambiar/', {'devueltos': ['ZEL-0003'], 'nuevos': [{'producto': prod['id'], 'cantidad': 1, 'precio_unitario_compra': '300.00'}]})
        self.assertEqual(codigo(self.client.patch(f'/api/productos/{prod["id"]}/', {'precio_unitario': '550.00', 'precio_mayor': '480.00'})), 200)
        self.assertEqual(codigo(self.client.patch(f'/api/productos/{prod["id"]}/', {'precio_unitario': '550.00'})), 200)  # sin cambio real: no registra
        self.assertEqual(codigo(self.client.patch(f'/api/productos/{prod["id"]}/', {'descripcion': 'Edición estándar'})), 200)  # sin cambio de precio: no registra
        self.assertEqual(self.client.get(f'/api/productos/{prod["id"]}/').data['precio_compra_referencia'], '300.00')
        cat = self.post('/api/categorias/', {'nombre': 'Aventura'})
        tipo = self.post('/api/tipos/', {'codigo': 'ropa', 'nombre': 'Ropa'})
        nuevo = self.post('/api/productos/', {'tipo': tipo['id'], 'categoria': cat['id'], 'codigo_sku': 'POL-1', 'nombre': 'Polera', 'precio_unitario': '80.00'})
        self.assertEqual(codigo(self.client.delete(f'/api/productos/{nuevo["id"]}/')), 403)
        self.assertEqual(codigo(self.client.post('/api/traspasos/', {})), 403)
        self.assertEqual(codigo(self.client.post(f'/api/ventas/{venta["id"]}/anular/')), 403)
        self.post('/api/ventas/', {'sucursal': self.suc, 'items': [{'codigo_unico': 'ZEL-0004', 'precio_unitario_aplicado': '520.00', 'descuento': '20.00'}]})

        # El precio por mayor lo fija solo el admin: el jefe lo ve, pero no lo cambia (arriba lo intentó).
        self.assertIsNone(self.client.get(f'/api/productos/{prod["id"]}/').data['precio_mayor'])
        self.assertLessEqual({'precio_mayor', 'precio_mayor_anterior'}, set(self.client.get('/api/historial-precios/').data['results'][0]))
        como(self.admin)
        historial = self.client.get(f'/api/historial-precios/?producto={prod["id"]}').data['results']
        self.assertEqual([(h['precio_unitario_anterior'], h['precio_unitario'], h['precio_mayor'], h['usuario_nombre']) for h in historial], [
            ('500.00', '550.00', None, 'jefe'),
            (None, '500.00', None, 'caja'),
        ])
        self.client.patch(f'/api/productos/{prod["id"]}/', {'precio_mayor': '470.00'})
        self.assertEqual(self.client.get(f'/api/productos/{prod["id"]}/').data['precio_mayor'], '470.00')
        contar = lambda: self.client.get(f'/api/historial-precios/?producto={prod["id"]}').data['count']
        self.assertEqual(contar(), 3)
        como(jefe)
        self.assertEqual(self.client.get(f'/api/productos/{prod["id"]}/').data['precio_mayor'], '470.00')
        self.assertEqual(contar(), 2)  # alta y cambio de precio; el de por mayor no
        self.assertEqual(self.client.get(f'/api/historial-precios/?producto={nuevo["id"]}').data['results'][0]['usuario_nombre'], 'jefe')

        # Admin: todo, incluido lo no asignado a ningún rol.
        como(self.admin)
        self.assertEqual(self.client.get('/api/auth/yo/').data['roles'], ['admin'])
        self.post(f'/api/ventas/{venta["id"]}/anular/', None, esperado=409)  # pasa el permiso; la regla de negocio (tiene cambios) decide
        self.assertEqual(codigo(self.client.patch(f'/api/productos/{prod["id"]}/', {'nombre': 'Zelda'})), 200)

    def test_usuarios_y_dashboard(self):
        # Admin crea un vendedor; el vendedor entra con su contraseña y ve solo lo suyo.
        nuevo = self.post('/api/usuarios/', {'username': 'ana', 'password': 'clave-segura-123', 'roles': ['vendedor']})
        self.assertEqual(nuevo['roles'], ['vendedor'])
        self.post('/api/usuarios/', {'username': 'sin_clave', 'roles': ['vendedor']}, esperado=400)
        self.post('/api/usuarios/', {'username': 'debil', 'password': '123', 'roles': ['vendedor']}, esperado=400)
        token = self.client.post('/api/auth/token/', {'username': 'ana', 'password': 'clave-segura-123'}).data
        self.assertIn('access', token)
        # Ascenso a jefe y luego a admin; nadie se quita a sí mismo el rol admin.
        self.assertEqual(self.client.patch(f'/api/usuarios/{nuevo["id"]}/', {'roles': ['jefe_ventas']}).data['roles'], ['jefe_ventas'])
        self.assertEqual(self.client.patch(f'/api/usuarios/{self.admin.id}/', {'roles': ['vendedor']}).status_code, 400)
        self.assertEqual(self.client.patch(f'/api/usuarios/{self.admin.id}/', {'is_active': False}).status_code, 400)
        ana = User.objects.get(username='ana')
        self.client.patch(f'/api/usuarios/{ana.id}/', {'roles': ['vendedor']})

        prod = self.crear_producto('ZEL', '500.00')
        prov = self.post('/api/proveedores/', {'nombre': 'P'})
        self.post('/api/compras/', {'ubicacion': self.suc, 'proveedor': prov['id'], 'detalles': [{'producto': prod['id'], 'cantidad': 4, 'precio_unitario_compra': '300.00'}]})
        self.post('/api/ventas/', {'sucursal': self.suc, 'items': [{'codigo_unico': 'ZEL-0001'}]})  # admin
        self.client.force_authenticate(ana)
        self.assertEqual(self.client.get('/api/usuarios/').status_code, 403)
        self.post('/api/ventas/', {'sucursal': self.suc, 'items': [{'codigo_unico': 'ZEL-0002', 'descuento': '100.00'}]})
        d = self.client.get('/api/dashboard/').data
        self.assertEqual((d['ventas']['total'], d['ventas']['cantidad'], d['ganancia']), ('400.00', 1, None))

        self.client.force_authenticate(self.admin)
        d = self.client.get(f'/api/dashboard/?sucursal={self.suc}&umbral=2').data
        self.assertEqual((d['ventas']['total'], d['ventas_hoy']['cantidad'], d['ganancia']), ('900.00', 2, '300.00'))  # (500-300)+(400-300)
        self.assertEqual((d['top_productos'][0]['unidades'], d['stock_bajo'][0]['stock']), (2, 2))
        self.assertEqual(sorted(v['nombre'] for v in d['por_vendedor']), ['ana', 'caja'])


MEDIA_PRUEBAS = tempfile.mkdtemp()


class CompraEnDolaresTest(Base):
    def test_codigo_de_barras(self):
        a, b = self.crear_producto('VJ-A', '100'), self.crear_producto('VJ-B', '100')
        self.assertIsNone(a['codigo_barras'])  # varios productos pueden no tenerlo
        cambiar = lambda p, codigo: self.client.patch(f'/api/productos/{p["id"]}/', {'codigo_barras': codigo}, format='json')
        self.assertEqual(cambiar(a, '0045496590420').data['codigo_barras'], '045496590420')
        for leido in ('045496590420', '0045496590420'):  # UPC de 12 dígitos y el mismo como EAN-13
            self.assertEqual([p['id'] for p in self.client.get(f'/api/productos/?q={leido}').data['results']], [a['id']])
            self.assertEqual(cambiar(b, leido).status_code, 400)
        self.assertEqual(self.client.get('/api/productos/?q=04549659').data['count'], 0)  # a medias no vale
        self.assertIsNone(cambiar(a, None).data['codigo_barras'])
        self.assertEqual(cambiar(b, '045496590420').status_code, 200)

    def test_costo_en_dolares(self):
        prod = self.crear_producto('ZEL', '500.00')
        prov = self.post('/api/proveedores/', {'nombre': 'P', 'tipo_cambio': '12.35'})
        self.post('/api/proveedores/', {'nombre': 'Q', 'tipo_cambio': '0'}, esperado=400)

        def comprar(esperado=201, **linea):
            return self.post('/api/compras/', {'ubicacion': self.suc, 'proveedor': prov['id'], 'detalles': [{'producto': prod['id'], 'cantidad': 2, **linea}]}, esperado)

        def costo():
            p = self.client.get(f'/api/productos/{prod["id"]}/').data
            return p['precio_compra_referencia'], p['precio_compra_usd']

        # Los Bs los calcula el servidor (aunque el cliente mande otros), redondeando el medio centavo hacia arriba.
        c = comprar(precio_usd='30.10', tipo_cambio='12.35', precio_unitario_compra='1.00')
        self.assertEqual((c['total'], c['detalles'][0]['precio_unitario_compra']), ('743.48', '371.74'))  # 371,735
        self.assertEqual(costo(), ('371.74', '30.10'))

        # Cambiar el valor del proveedor no toca lo ya comprado.
        self.client.patch(f'/api/proveedores/{prov["id"]}/', {'tipo_cambio': '14.00'})
        d = self.client.get(f'/api/compras/{c["id"]}/').data['detalles'][0]
        self.assertEqual((d['precio_usd'], d['tipo_cambio'], d['precio_unitario_compra']), ('30.10', '12.35', '371.74'))

        # En Bs no queda nada de dólares; al cancelarla vuelve el costo anterior en las dos monedas.
        en_bs = comprar(precio_unitario_compra='400.00', tipo_cambio='12.35')
        self.assertIsNone(en_bs['detalles'][0]['tipo_cambio'])
        self.assertEqual(costo(), ('400.00', None))
        self.post(f'/api/compras/{en_bs["id"]}/cancelar/', None, esperado=200)
        self.assertEqual(costo(), ('371.74', '30.10'))

        # El cambio con el proveedor usa el dólar de ese día.
        cambio = self.post(f'/api/compras/{c["id"]}/cambiar/', {'devueltos': ['ZEL-0001'], 'nuevos': [{'producto': prod['id'], 'cantidad': 1, 'precio_usd': '30.10', 'tipo_cambio': '14.00'}]})
        self.assertEqual(cambio['diferencia'], '49.66')  # 421,40 - 371,74

        # Lo que una integración puede mandar mal: campo interno (se ignora) y filtros imposibles (400, no 500).
        self.assertIsNone(comprar(precio_unitario_compra='1.00', cambio=cambio['id'])['detalles'][0]['cambio'])
        for url in ('ventas/?vendedor=abc', 'ventas/?desde=mal', 'dashboard/?desde=mal', 'productos/?ubicacion=x'):
            self.assertEqual(self.client.get(f'/api/{url}').status_code, 400, url)

        comprar(400, precio_usd='30.00')
        comprar(400, precio_usd='30.00', tipo_cambio='0')
        comprar(400, precio_usd='-1', tipo_cambio='12.35')
        comprar(400)
        vendedor = User.objects.create_user('vende')
        vendedor.groups.add(Group.objects.get(name='vendedor'))
        self.client.force_authenticate(vendedor)
        self.assertNotIn('precio_compra_usd', self.client.get(f'/api/productos/{prod["id"]}/').data)
        self.assertNotIn('precio_compra_usd', APIClient().get('/api/tienda/productos/').data['results'][0])


class SegundaManoTest(Base):
    def test_segunda_mano_y_factura(self):
        juego, mando = self.crear_producto('ZEL', '500.00'), self.crear_producto('MANDO', '200.00', tipo='accesorio')
        prov = self.post('/api/proveedores/', {'nombre': 'P'})['id']
        url = f'/api/productos/{juego["id"]}/'

        def comprar(producto, usado, esperado=201):
            return self.post('/api/compras/', {'ubicacion': self.suc, 'proveedor': prov, 'numero_factura': 'A-MANO', 'detalles': [
                {'producto': producto['id'], 'cantidad': 2, 'precio_unitario_compra': '100.00', 'segunda_mano': usado}]}, esperado)

        def vender(codigo):
            return self.post('/api/ventas/', {'sucursal': self.suc, 'items': [{'codigo_unico': codigo}]})['total']

        # El número de factura lo pone el sistema, aunque el cliente mande otro.
        compra = comprar(juego, True)
        self.assertEqual(compra['numero_factura'], f'FC-{compra["id"]:06d}')
        self.assertNotEqual(comprar(juego, False)['numero_factura'], compra['numero_factura'])

        # Sin precio propio la usada sale al precio normal; con él, cada pieza usa el suyo.
        self.assertEqual(vender('ZEL-0001'), '500.00')
        self.assertEqual(self.client.patch(url, {'precio_segunda_mano': '300.00'}).status_code, 200)
        self.assertEqual((vender('ZEL-0002'), vender('ZEL-0003')), ('300.00', '500.00'))

        # Solo videojuegos y consolas: ni en la compra, ni en la pieza, ni en el precio, ni cambiando el rubro.
        comprar(mando, True, esperado=400)
        comprar(mando, False)
        pieza = self.client.get('/api/inventario/?codigo=MANDO-0001').data['results'][0]['id']
        self.assertEqual(self.client.patch(f'/api/inventario/{pieza}/', {'segunda_mano': True}).status_code, 400)
        self.assertEqual(self.client.patch(f'/api/productos/{mando["id"]}/', {'precio_segunda_mano': '90.00'}).status_code, 400)
        self.assertEqual(self.client.patch(url, {'tipo': mando['tipo']}).status_code, 400)


class TiendaPublicaTest(Base):
    def test_catalogo_publico(self):
        almacen = self.post('/api/ubicaciones/', {'nombre': 'Depósito', 'tipo': 'almacen'})['id']
        prov = self.post('/api/proveedores/', {'nombre': 'X'})['id']
        visible, oculto = self.crear_producto('VISIBLE', '100.00'), self.crear_producto('OCULTO', '50.00')
        self.client.patch(f'/api/productos/{oculto["id"]}/', {'activo': False})

        def comprar(ubicacion, cantidad, usado=False):
            self.post('/api/compras/', {'ubicacion': ubicacion, 'proveedor': prov, 'detalles': [
                {'producto': visible['id'], 'cantidad': cantidad, 'precio_unitario_compra': '60.00', 'segunda_mano': usado}]})

        def tienda(cliente=APIClient()):
            cache.clear()  # la tienda se guarda 1 minuto; aquí se mira cada cambio al instante
            r = cliente.get('/api/tienda/productos/')
            self.assertEqual(r.status_code, 200)
            return r.data['results']

        comprar(almacen, 2)
        self.assertEqual([p['codigo_sku'] for p in tienda()], ['VISIBLE'])
        self.assertEqual(tienda()[0]['disponibilidad'], [])  # lo del almacén no se recoge
        comprar(self.suc, 3)
        comprar(self.suc, 1, usado=True)
        producto = tienda()[0]
        self.assertEqual([dict(d) for d in producto['disponibilidad']], [{'sucursal': self.suc, 'segunda_mano': False}, {'sucursal': self.suc, 'segunda_mano': True}])
        for campo in ('precio_unitario', 'precio_segunda_mano', 'precio_compra_referencia', 'precio_mayor', 'stock'):  # la tienda no publica precios: se consultan por WhatsApp
            self.assertNotIn(campo, producto)

        publico = APIClient()
        self.assertEqual([s['nombre'] for s in publico.get('/api/tienda/sucursales/').data['results']], ['Centro'])
        publico.credentials(HTTP_AUTHORIZATION='Bearer vencido')
        self.assertEqual(len(tienda(publico)), 1)
        self.assertEqual(publico.post('/api/tienda/productos/', {}).status_code, 405)
        self.client.patch(f'/api/ubicaciones/{self.suc}/', {'activo': False})
        self.assertEqual(publico.get('/api/tienda/productos/')['Cache-Control'], 'max-age=60')
        self.assertTrue(publico.get('/api/tienda/productos/').data['results'][0]['disponibilidad'])  # guardada: aún no se ve el cambio
        self.assertEqual(tienda()[0]['disponibilidad'], [])


@override_settings(MEDIA_ROOT=MEDIA_PRUEBAS)
class FotosProductoTest(Base):
    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(MEDIA_PRUEBAS, ignore_errors=True)
        super().tearDownClass()

    def imagen(self, ancho, alto, nombre='foto.jpg'):
        buf = BytesIO()
        Image.new('RGB', (ancho, alto), (200, 30, 30)).save(buf, 'JPEG')
        return SimpleUploadedFile(nombre, buf.getvalue(), content_type='image/jpeg')

    def subir(self, producto, archivo, esperado=201):
        r = self.client.post(f'/api/productos/{producto}/fotos/', {'imagen': archivo}, format='multipart')
        self.assertEqual(r.status_code, esperado, r.data)
        return r.data

    def test_fotos(self):
        prod = self.crear_producto('ZEL', '500.00')['id']
        # Rectangular → cuadrada; grande → 1000px; siempre WebP.
        f1 = self.subir(prod, self.imagen(1600, 900))
        f2 = self.subir(prod, self.imagen(3000, 4000))
        f3 = self.subir(prod, self.imagen(500, 500))
        self.assertEqual([f['orden'] for f in (f1, f2, f3)], [0, 1, 2])
        with Image.open(f'{MEDIA_PRUEBAS}/{f1["url"].removeprefix("/media/")}') as img:
            self.assertEqual((img.size, img.format), ((900, 900), 'WEBP'))
        with Image.open(f'{MEDIA_PRUEBAS}/{f2["url"].removeprefix("/media/")}') as img:
            self.assertEqual(img.size, (1000, 1000))
        with Image.open(f'{MEDIA_PRUEBAS}/{f2["url_miniatura"].removeprefix("/media/")}') as img:
            self.assertEqual((img.size, img.format), ((480, 480), 'WEBP'))
        with Image.open(f'{MEDIA_PRUEBAS}/{f3["url_miniatura"].removeprefix("/media/")}') as img:
            self.assertEqual(img.size, (480, 480))

        # Máximo 3; un archivo que no es imagen se rechaza.
        self.assertIn('Máximo 3', str(self.subir(prod, self.imagen(10, 10), esperado=400)))
        otro = self.crear_producto('MAR', '400.00')['id']
        self.subir(otro, SimpleUploadedFile('x.jpg', b'no soy una imagen', content_type='image/jpeg'), esperado=400)

        # El producto trae sus fotos; elegir principal reordena.
        self.assertEqual([f['id'] for f in self.client.get(f'/api/productos/{prod}/').data['fotos']], [f1['id'], f2['id'], f3['id']])
        r = self.client.post(f'/api/productos/{prod}/fotos/{f3["id"]}/principal/')
        self.assertEqual([f['id'] for f in r.data], [f3['id'], f1['id'], f2['id']])

        # Borrar la principal: la siguiente pasa a 0, el archivo desaparece y se libera un lugar.
        archivo = f'{MEDIA_PRUEBAS}/{f3["url"].removeprefix("/media/")}'
        chica = f'{MEDIA_PRUEBAS}/{f3["url_miniatura"].removeprefix("/media/")}'
        self.assertEqual(self.client.delete(f'/api/productos/{prod}/fotos/{f3["id"]}/').status_code, 204)
        fotos = self.client.get(f'/api/productos/{prod}/').data['fotos']
        self.assertEqual([(f['id'], f['orden']) for f in fotos], [(f1['id'], 0), (f2['id'], 1)])
        self.assertFalse(shutil.os.path.exists(archivo) or shutil.os.path.exists(chica))
        self.assertEqual(self.subir(prod, self.imagen(800, 800))['orden'], 2)

        # El vendedor ve las fotos pero no las gestiona; la foto se sirve como archivo.
        vendedor = User.objects.create_user('v')
        vendedor.groups.add(Group.objects.get(name='vendedor'))
        self.client.force_authenticate(vendedor)
        self.assertEqual(len(self.client.get(f'/api/productos/{prod}/').data['fotos']), 3)
        self.subir(prod, self.imagen(100, 100), esperado=403)
        self.assertEqual(self.client.delete(f'/api/productos/{prod}/fotos/{f1["id"]}/').status_code, 403)
        self.client.force_authenticate(None)
        foto = self.client.get(f1['url'])
        self.assertEqual((foto.status_code, foto['Cache-Control'], foto.get('Content-Encoding')), (200, 'public, max-age=31536000, immutable', None))
        # El JSON viaja comprimido si el cliente lo acepta.
        self.assertEqual(self.client.get('/api/tienda/productos/', HTTP_ACCEPT_ENCODING='gzip')['Content-Encoding'], 'gzip')
