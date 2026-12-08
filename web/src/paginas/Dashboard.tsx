import { useState } from 'react'
import { Link } from 'react-router'
import { bs, hoyISO, qs, soloFecha, type S } from '../api'
import { useSesion } from '../auth'
import { Encabezado, ErrorApi, Selector, useCarga } from '../ui'

/** Rellena con 0 los días sin ventas para que el eje de tiempo no mienta. */
function diasCompletos(desde: string, hasta: string, por_dia: S<'_Dia'>[]) {
  const mapa = new Map(por_dia.map((d) => [d.dia, d]))
  const dias: S<'_Dia'>[] = []
  for (let d = new Date(desde + 'T00:00:00'); d <= new Date(hasta + 'T00:00:00'); d.setDate(d.getDate() + 1)) {
    const iso = d.toLocaleDateString('en-CA')
    dias.push(mapa.get(iso) ?? { dia: iso, total: '0', cantidad: 0 })
  }
  return dias
}

const frase = (d: S<'_Dia'>) => `${soloFecha(d.dia)}: ${bs(d.total)}, ${d.cantidad} venta${d.cantidad === 1 ? '' : 's'}`

function VentasPorDia({ dias }: { dias: S<'_Dia'>[] }) {
  const [visto, setVisto] = useState<string | null>(null)
  const mejor = dias.reduce((a, b) => (Number(b.total) > Number(a.total) ? b : a))
  const max = Number(mejor.total)
  if (!max) return <p className="vacio">Sin ventas en este periodo.</p>
  const elegido = dias.find((d) => d.dia === visto)
  return (
    <div>
      <div className="num-tab" role="status">{elegido ? frase(elegido) : `Mejor día, ${frase(mejor)}`}</div>
      <div className="grafico">
        {dias.map((d) => (
          <button key={d.dia} type="button" aria-label={frase(d)} aria-pressed={d === (elegido ?? mejor)} onClick={() => setVisto(d.dia)} onFocus={() => setVisto(d.dia)} onMouseEnter={() => setVisto(d.dia)}>
            <span style={{ height: `${(Number(d.total) / max) * 100}%` }} />
          </button>
        ))}
      </div>
      <div className="grafico-ejes"><span>{soloFecha(dias[0].dia)}</span><span>{soloFecha(dias[dias.length - 1].dia)}</span></div>
    </div>
  )
}

/** Barras horizontales de una sola serie con el valor escrito (sirven de tabla). */
function Barras({ titulo, filas }: { titulo: string; filas: { nombre: string; valor: number; texto: string }[] }) {
  const max = Math.max(1, ...filas.map((f) => f.valor))
  return (
    <section>
      <h2>{titulo}</h2>
      {!filas.length && <p className="tenue">Sin datos en el periodo.</p>}
      {filas.map((f) => (
        <div key={f.nombre} className="hbarra">
          <div><span>{f.nombre}</span><span className="num">{f.texto}</span></div>
          <div className="hbarra-pista"><div style={{ width: `${(f.valor / max) * 100}%` }} /></div>
        </div>
      ))}
    </section>
  )
}

const PERIODOS = [7, 15, 30]

export default function Dashboard() {
  const { puede } = useSesion()
  const jefe = puede('verCostos')
  const [dias, setDias] = useState<number | null>(30) // null = fechas a mano
  const [fechas, setFechas] = useState({ desde: hoyISO(29), hasta: hoyISO() })
  const [sucursal, setSucursal] = useState<number | null>(null)
  const { desde, hasta } = dias ? { desde: hoyISO(dias - 1), hasta: hoyISO() } : fechas
  const { data: d, error } = useCarga<S<'Dashboard'>>('/dashboard/' + qs({ desde, hasta, sucursal }))

  const metricas: [string, string | number][] = d ? [
    ['Hoy', bs(d.ventas_hoy.total)], ['Ventas', d.ventas.cantidad], ['Ticket promedio', bs(d.ticket_promedio)],
    ...(d.ganancia !== null ? [['Ganancia bruta', bs(d.ganancia)] as [string, string]] : []), ['Cambios', d.cambios],
  ] : []

  return (
    <>
      <Encabezado titulo="Resumen" subtitulo={jefe ? undefined : 'Solo tus ventas'}>
        <div className="segmentos" role="group" aria-label="Periodo">
          {PERIODOS.map((n) => <button key={n} className="btn" aria-pressed={dias === n} onClick={() => setDias(n)}>{n} días</button>)}
          <button className="btn" aria-pressed={dias === null} onClick={() => (setFechas({ desde, hasta }), setDias(null))}>Otras fechas</button>
        </div>
        {dias === null && (
          <>
            <input type="date" value={desde} max={hasta} onChange={(e) => e.target.value && setFechas({ desde: e.target.value, hasta })} aria-label="Desde" />
            <input type="date" value={hasta} min={desde} onChange={(e) => e.target.value && setFechas({ desde, hasta: e.target.value })} aria-label="Hasta" />
          </>
        )}
        <Selector<S<'Ubicacion'>> ruta="/ubicaciones/?tipo=sucursal" valor={sucursal} onCambio={setSucursal} texto={(u) => u.nombre} vacio="Todas las sucursales" />
      </Encabezado>
      <ErrorApi error={error} />
      {d && (
        <div className="resumen">
          <section className="tarjeta resumen-ventas" aria-label="Ventas del periodo">
            <div>
              <div><span className="tenue">Ventas del periodo</span><strong className="cifra">{bs(d.ventas.total)}</strong></div>
              <dl>{metricas.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
            </div>
            <VentasPorDia dias={diasCompletos(d.desde, d.hasta, d.por_dia)} />
          </section>

          <div className="resumen-columnas">
            <section>
              <header className="fila separar"><h2>Reponer en sucursales</h2><Link to="/productos?agotado=true">Ver todos</Link></header>
              {d.reponer.length ? (
                <table className="lista">
                  <thead><tr><th>Producto agotado</th><th className="num">En almacén</th></tr></thead>
                  <tbody>{d.reponer.map((p) => (
                    <tr key={p.id}><td><Link to={`/productos/${p.id}`}>{p.nombre}</Link><span className="agotado">Sin piezas en {p.agotado_en.join(', ')}</span></td><td className="num">{p.almacen}</td></tr>
                  ))}</tbody>
                </table>
              ) : <p className="tenue">No falta ningún producto.</p>}
            </section>
            <section>
              <h2>Más vendidos del periodo</h2>
              {d.top_productos.length ? (
                <table className="lista">
                  <thead><tr><th>Producto</th><th className="num">Unidades</th><th className="num">Total</th></tr></thead>
                  <tbody>{d.top_productos.slice(0, 6).map((p) => <tr key={p.nombre}><td>{p.nombre}</td><td className="num">{p.unidades}</td><td className="num">{bs(p.total)}</td></tr>)}</tbody>
                </table>
              ) : <p className="tenue">Sin ventas en este periodo.</p>}
            </section>
          </div>

          <div className="resumen-columnas resumen-barras">
            <Barras titulo="Por sucursal" filas={d.por_sucursal.map((s) => ({ nombre: s.nombre, valor: Number(s.total), texto: bs(s.total) }))} />
            {jefe && <Barras titulo="Por vendedor" filas={d.por_vendedor.map((s) => ({ nombre: s.nombre, valor: Number(s.total), texto: bs(s.total) }))} />}
            <Barras titulo="Piezas disponibles" filas={d.stock_por_ubicacion.map((s) => ({ nombre: s.nombre, valor: s.stock, texto: `${s.stock} piezas` }))} />
          </div>
        </div>
      )}
    </>
  )
}
