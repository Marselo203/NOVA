from decimal import Decimal

from django.test import SimpleTestCase

from catalogo.management.commands.importar_juegos import generar_sku
from catalogo.management.commands.importar_pdf import emparejar


class EmparejarPdf(SimpleTestCase):
    def test_exacto_parecido_y_nuevo(self):
        usados = set()
        viejos = {'PS4': {generar_sku(n, 'PS4', usados) for n in
                          ['Crash Trylogy', 'Call Of Duty Black Ops 6', 'Rayman', 'Ratchet Y Clank']}}
        filas = [('PS4', n, Decimal(20)) for n in
                 ['Call Of Duty Black Ops 6', 'Call Of Duty Black Ops 7', 'Crash Trilogy', 'Stray', 'Ratchet And Clank']]
        _, exactos, parecidos = emparejar(filas, viejos, viejos['PS4'])
        self.assertEqual(list(exactos), [0])                                      # mismo nombre
        self.assertEqual(parecidos, {2: 'VJ-CRASH-TRYLOGY-PS4', 4: 'VJ-RATCHET-Y-CLANK-PS4'})  # el proveedor cambió la escritura
        # Black Ops 7 no se confunde con Black Ops 6 (número distinto) y Stray no se toma por Rayman: son nuevos.
