import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { api, moneda, type S } from '../api'
import { useSesion } from '../auth'
import { Encabezado, ErrorApi, Selector, useAccion } from '../ui'
import { LineasVenta, lineasParaApi, totalLineas, type Linea } from './LineasVenta'

const CLAVE_SUCURSAL = 'nova.sucursal'
const leerSucursal = () => {
  try {
    return Number(localStorage.getItem(CLAVE_SUCURSAL)) || null
  } catch {
    return null
  }
}

export default function Pos() {
  const { puede } = useSesion()
  const fijaPrecio = puede('fijarPrecio')
  const [sucursal, setSucursal] = useState<number | null>(leerSucursal)
  const [lineas, setLineas] = useState<Linea[]>([])
  const [ultima, setUltima] = useState<S<'Venta'> | null>(null)
  const accion = useAccion()

  useEffect(() => {
    try {
      if (sucursal) localStorage.setItem(CLAVE_SUCURSAL, String(sucursal))
    } catch { /* recordatorio opcional */ }
  }, [sucursal])

  const cobrar = () =>
    accion.ejecutar(async () => {
      const venta = await api<S<'Venta'>>('/ventas/', { body: { sucursal, items: lineasParaApi(lineas, fijaPrecio) } })
      setUltima(venta)
      setLineas([])
    })

  const total = totalLineas(lineas)
  const descuentos = lineas.reduce((s, l) => s + Number(l.descuento || 0), 0)

  return (
    <>
      <Encabezado titulo="Nueva venta" subtitulo={fijaPrecio ? 'Puedes ajustar precio y descuento por pieza.' : 'Precio de catálogo; puedes aplicar descuento por pieza.'}>
        <Selector<S<'Ubicacion'>>
          ruta="/ubicaciones/?tipo=sucursal&activo=true"
          valor={sucursal}
          onCambio={(v) => (setSucursal(v), setLineas([]))}
          texto={(u) => u.nombre}
          vacio="Elige tu sucursal…"
        />
      </Encabezado>

      {ultima && (
        <div className="aviso aviso-bien fila separar">
          <span>Venta #{ultima.id} registrada por {moneda(ultima.total)}.</span>
          <Link to={`/ventas/${ultima.id}`}>Ver venta</Link>
        </div>
      )}

      {!sucursal ? (
        <div className="aviso aviso-info">Elige la sucursal donde estás vendiendo.</div>
      ) : (
        <div className="pos">
          <section className="tarjeta">
            <LineasVenta sucursal={sucursal} lineas={lineas} setLineas={(f) => (setUltima(null), setLineas(f))} fijaPrecio={fijaPrecio} />
          </section>
          <aside className="tarjeta pila">
            <div>
              <div className="tenue">Total a cobrar</div>
              <div className="pos-total">{moneda(total)}</div>
              <div className="tenue">{lineas.length} pieza{lineas.length === 1 ? '' : 's'}{descuentos > 0 && ` · descuentos ${moneda(descuentos)}`}</div>
            </div>
            <ErrorApi error={accion.error} />
            <button className="btn btn-primario" style={{ padding: '12px' }} disabled={!lineas.length || accion.enviando} onClick={cobrar}>
              {accion.enviando ? 'Registrando…' : 'Cobrar y registrar venta'}
            </button>
            {lineas.length > 0 && <button className="btn" onClick={() => setLineas([])}>Vaciar</button>}
          </aside>
        </div>
      )}
    </>
  )
}
