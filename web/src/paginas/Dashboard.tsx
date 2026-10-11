import { useState } from 'react'
import { Link } from 'react-router'
import { hoyISO, moneda, qs, soloFecha, type S } from '../api'
import { useSesion } from '../auth'
import { Encabezado, ErrorApi, Selector, Tabla, useCarga } from '../ui'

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

function BarrasPorDia({ datos }: { datos: S<'_Dia'>[] }) {
  const [activo, setActivo] = useState<number | null>(null)
  const max = Math.max(1, ...datos.map((d) => Number(d.total)))
  return (
    <>
      <div className="fila separar tenue" style={{ fontSize: '0.75rem' }}><span>máx. {moneda(max)}</span></div>
      <div className="grafico-barras" onMouseLeave={() => setActivo(null)}>
        {datos.map((d, i) => (
          <div
            key={d.dia}
            className="barra-col"
            tabIndex={0}
            aria-label={`${soloFecha(d.dia)}: ${moneda(d.total)}, ${d.cantidad} ventas`}
            onMouseEnter={() => setActivo(i)}
            onFocus={() => setActivo(i)}
            onBlur={() => setActivo(null)}
          >
            <div className="barra" style={{ height: `${(Number(d.total) / max) * 100}%` }} />
            {activo === i && (
              <div className="tooltip"><strong>{soloFecha(d.dia)}</strong><br />{moneda(d.total)} · {d.cantidad} venta{d.cantidad === 1 ? '' : 's'}</div>
            )}
          </div>
        ))}
      </div>
      <div className="grafico-ejes">
        <span>{datos[0] && soloFecha(datos[0].dia)}</span>
        <span>{datos.length > 2 && soloFecha(datos[Math.floor(datos.length / 2)].dia)}</span>
        <span>{datos.length > 1 && soloFecha(datos[datos.length - 1].dia)}</span>
      </div>
      <details className="tabla-datos">
        <summary>Ver como tabla</summary>
        <Tabla filas={datos.filter((d) => d.cantidad)} clave={(d) => d.dia} columnas={[
          { titulo: 'Día', celda: (d) => soloFecha(d.dia) },
          { titulo: 'Ventas', celda: (d) => d.cantidad, num: true },
          { titulo: 'Total', celda: (d) => moneda(d.total), num: true },
        ]} />
      </details>
    </>
  )
}

/** Barras horizontales de una sola serie con el valor escrito (sirven de tabla). */
function BarrasH<T>({ filas, etiqueta, valor, texto }: { filas: T[]; etiqueta: (f: T) => string; valor: (f: T) => number; texto: (f: T) => string }) {
  if (!filas.length) return <p className="vacio">Sin datos en el periodo.</p>
  const max = Math.max(1, ...filas.map(valor))
  return (
    <div className="hbarras">
      {filas.map((f) => (
        <div key={etiqueta(f)} title={`${etiqueta(f)}: ${texto(f)}`}>
          <div className="hbarra-etiqueta"><span>{etiqueta(f)}</span><span className="num">{texto(f)}</span></div>
          <div className="hbarra-pista"><div className="hbarra-relleno" style={{ width: `${(valor(f) / max) * 100}%` }} /></div>
        </div>
      ))}
    </div>
  )
}

function Kpi({ etiqueta, valor, detalle }: { etiqueta: string; valor: string; detalle?: string }) {
  return (
    <div className="tarjeta kpi">
      <div className="kpi-etiqueta">{etiqueta}</div>
      <div className="kpi-valor">{valor}</div>
      {detalle && <div className="kpi-detalle">{detalle}</div>}
    </div>
  )
}

export default function Dashboard() {
  const { usuario, puede } = useSesion()
  const jefe = puede('verCostos')
  const [desde, setDesde] = useState(hoyISO(29))
  const [hasta, setHasta] = useState(hoyISO())
  const [sucursal, setSucursal] = useState<number | null>(null)
  const { data: d, error } = useCarga<S<'Dashboard'>>('/dashboard/' + qs({ desde, hasta, sucursal }))

  return (
    <>
      <Encabezado titulo={`Hola, ${usuario?.username}`} subtitulo={jefe ? 'Resumen del negocio' : 'Resumen de tus ventas'}>
        <input type="date" value={desde} max={hasta} onChange={(e) => e.target.value && setDesde(e.target.value)} aria-label="Desde" />
        <input type="date" value={hasta} min={desde} onChange={(e) => e.target.value && setHasta(e.target.value)} aria-label="Hasta" />
        <Selector<S<'Ubicacion'>> ruta="/ubicaciones/?tipo=sucursal" valor={sucursal} onCambio={setSucursal} texto={(u) => u.nombre} vacio="Todas las sucursales" />
      </Encabezado>
      <ErrorApi error={error} />
      {d && (
        <div className="pila">
          <div className="rejilla rejilla-kpi">
            <Kpi etiqueta="Ventas del periodo" valor={moneda(d.ventas.total)} detalle={`${d.ventas.cantidad} ventas`} />
            <Kpi etiqueta="Ventas de hoy" valor={moneda(d.ventas_hoy.total)} detalle={`${d.ventas_hoy.cantidad} ventas`} />
            <Kpi etiqueta="Ticket promedio" valor={moneda(d.ticket_promedio)} />
            {d.ganancia !== null && <Kpi etiqueta="Ganancia bruta" valor={moneda(d.ganancia)} detalle="venta − costo de compra" />}
            <Kpi etiqueta="Cambios" valor={String(d.cambios)} detalle="en el periodo" />
          </div>

          <section className="tarjeta">
            <h2>Ventas por día</h2>
            <BarrasPorDia datos={diasCompletos(d.desde, d.hasta, d.por_dia)} />
          </section>

          <div className="rejilla rejilla-2">
            <section className="tarjeta">
              <h2>Productos más vendidos</h2>
              <BarrasH filas={d.top_productos} etiqueta={(p) => p.nombre} valor={(p) => p.unidades} texto={(p) => `${p.unidades} u · ${moneda(p.total)}`} />
            </section>
            <section className="tarjeta">
              <h2>Ventas por sucursal</h2>
              <BarrasH filas={d.por_sucursal} etiqueta={(s) => s.nombre} valor={(s) => Number(s.total)} texto={(s) => moneda(s.total)} />
            </section>
            {jefe && (
              <section className="tarjeta">
                <h2>Ventas por vendedor</h2>
                <BarrasH filas={d.por_vendedor} etiqueta={(s) => s.nombre} valor={(s) => Number(s.total)} texto={(s) => `${moneda(s.total)} · ${s.cantidad}`} />
              </section>
            )}
            <section className="tarjeta">
              <h2>Stock disponible por ubicación</h2>
              <BarrasH filas={d.stock_por_ubicacion} etiqueta={(s) => s.nombre} valor={(s) => s.stock} texto={(s) => `${s.stock} piezas`} />
            </section>
          </div>

          <section className="tarjeta">
            <h2>Stock bajo <span className="tenue" style={{ fontWeight: 400, fontSize: '0.85rem' }}>(2 piezas o menos, todas las ubicaciones)</span></h2>
            <Tabla filas={d.stock_bajo} clave={(p) => p.id} vacio="Nada con stock bajo." columnas={[
              { titulo: 'SKU', celda: (p) => <span className="mono">{p.codigo_sku}</span> },
              { titulo: 'Producto', celda: (p) => <Link to={`/productos/${p.id}`}>{p.nombre}</Link> },
              { titulo: 'Stock', celda: (p) => p.stock, num: true },
            ]} />
          </section>
        </div>
      )}
    </>
  )
}
