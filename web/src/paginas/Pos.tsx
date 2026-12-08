import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { api, bs, qs, type Pagina, type S } from '../api'
import { useSesion } from '../auth'
import { Encabezado, ErrorApi, Miniatura, Selector, useAccion, useCarga, useLista } from '../ui'
import { lineasParaApi, netoLinea, totalLineas, useAgregarPieza, type Linea } from './LineasVenta'

const CLAVE_SUCURSAL = 'nova.sucursal'
const MAX_VISIBLES = 24
const leerSucursal = () => {
  try {
    return Number(localStorage.getItem(CLAVE_SUCURSAL)) || null
  } catch {
    return null
  }
}

export default function Pos() {
  const [sucursal, setSucursal] = useState<number | null>(leerSucursal)

  useEffect(() => {
    try {
      if (sucursal) localStorage.setItem(CLAVE_SUCURSAL, String(sucursal))
    } catch { /* recordatorio opcional */ }
  }, [sucursal])

  return (
    <>
      <Encabezado titulo="Nueva venta">
        <Selector<S<'Ubicacion'>> ruta="/ubicaciones/?tipo=sucursal&activo=true" valor={sucursal} onCambio={setSucursal} texto={(u) => u.nombre} vacio="Elige tu sucursal…" />
      </Encabezado>
      {sucursal ? <VentaEnCurso key={sucursal} sucursal={sucursal} /> : <div className="aviso aviso-info">Elige la sucursal donde estás vendiendo.</div>}
    </>
  )
}

function VentaEnCurso({ sucursal }: { sucursal: number }) {
  const { puede } = useSesion()
  const fijaPrecio = puede('fijarPrecio')
  const [lineas, setLineas] = useState<Linea[]>([])
  const [ultima, setUltima] = useState<S<'Venta'> | null>(null)
  const [texto, setTexto] = useState('')
  const [buscado, setBuscado] = useState('')
  const campo = useRef<HTMLInputElement>(null)
  const cobro = useAccion()
  const ubicaciones = useLista<S<'Ubicacion'>>('/ubicaciones/')
  const productos = useCarga<Pagina<S<'Producto'>>>('/productos/' + qs({ q: buscado, activo: true, ubicacion: sucursal, orden: 'disponibles', page_size: MAX_VISIBLES }))
  const { error, porTexto, porProducto } = useAgregarPieza(sucursal, lineas, (f) => (setUltima(null), setTexto(''), setLineas(f)))

  useEffect(() => {
    const t = setTimeout(() => setBuscado(texto.trim()), 250)
    return () => clearTimeout(t)
  }, [texto])

  const editar = (codigo: string, cambio: Partial<Linea>) => setLineas((ls) => ls.map((l) => (l.codigo_unico === codigo ? { ...l, ...cambio } : l)))
  const vaciar = () => (setLineas([]), cobro.setError(null), setUltima(null), campo.current?.focus())
  const cobrar = () =>
    cobro.ejecutar(async () => {
      setUltima(await api<S<'Venta'>>('/ventas/', { body: { sucursal, items: lineasParaApi(lineas, fijaPrecio) } }))
      setLineas([])
    }).finally(productos.recargar)

  const disponibilidad = (p: S<'Producto'>) => {
    const quedan = p.stock - lineas.filter((l) => l.producto_id === p.id).length
    if (quedan > 0) return { quedan, texto: quedan === 1 ? 'Queda 1' : `Quedan ${quedan}` }
    if (p.stock) return { quedan: 0, texto: 'Ya agregaste todas' }
    const otras = p.stock_ubicaciones.map((s) => `${ubicaciones.find((u) => u.id === s.ubicacion)?.nombre ?? 'Otra ubicación'}: ${s.stock}`)
    return { quedan: 0, texto: otras.length ? `Agotado aquí. ${otras.join(', ')}` : 'Agotado' }
  }

  const descuentos = lineas.reduce((s, l) => s + Number(l.descuento || 0), 0)
  const total = productos.data?.count ?? 0

  return (
    <div className="pos">
      <section aria-label="Agregar piezas">
        <form className="pos-buscar" onSubmit={(e) => (e.preventDefault(), porTexto(texto), campo.current?.focus(), campo.current?.select())}>
          <label htmlFor="pieza">Escanea una pieza o busca un producto</label>
          <div><input id="pieza" ref={campo} type="search" autoFocus autoComplete="off" placeholder="Código, nombre o marca" value={texto} onChange={(e) => setTexto(e.target.value)} /><button className="btn">Agregar</button></div>
        </form>
        <ErrorApi error={error ?? productos.error} />
        <div className="pos-productos" aria-busy={productos.cargando}>
          {productos.data?.results.map((p) => {
            const d = disponibilidad(p)
            return (
              <button key={p.id} type="button" disabled={!d.quedan} onClick={() => porProducto(p)}>
                <Miniatura producto={p} tam={56} />
                <strong>{p.nombre}</strong>
                <span className="precio">{bs(p.precio_unitario)}</span>
                <span className="tenue">{d.texto}</span>
              </button>
            )
          })}
        </div>
        {productos.data && !total && <p className="vacio">Ningún producto coincide con la búsqueda.</p>}
        {total > MAX_VISIBLES && <p className="tenue">Se muestran {MAX_VISIBLES} de {total} productos. Busca para encontrar los demás.</p>}
      </section>

      <section className="tarjeta pos-ticket" aria-label="Venta en curso">
        {ultima ? (
          <div className="pos-cobro">
            <div role="status"><span className="tenue">Venta #{ultima.id} registrada</span><strong className="cifra">{bs(ultima.total)}</strong></div>
            <button className="btn btn-primario btn-grande" onClick={vaciar}>Empezar otra venta</button>
            <Link to={`/ventas/${ultima.id}`}>Ver esta venta</Link>
          </div>
        ) : (
          <>
            <div className="fila separar">
              <h2>{lineas.length} pieza{lineas.length === 1 ? '' : 's'}</h2>
              {lineas.length > 0 && <button className="btn btn-chico" onClick={vaciar}>Vaciar</button>}
            </div>
            {!lineas.length && <p className="tenue">Escanea una pieza o toca un producto para empezar.</p>}
            {lineas.map((l) => (
              <div key={l.codigo_unico} className="pos-linea">
                <div><span><strong>{l.producto}</strong><span className="tenue">{l.codigo_unico}{l.segunda_mano && ', segunda mano'}</span></span><strong className="num">{bs(netoLinea(l))}</strong></div>
                <div>
                  {fijaPrecio && <label>Precio<input type="number" min="0" step="0.01" value={l.precio} onChange={(e) => editar(l.codigo_unico, { precio: e.target.value })} /></label>}
                  <label>Descuento<input type="number" min="0" step="0.01" max={l.precio} placeholder="0" value={l.descuento} onChange={(e) => editar(l.codigo_unico, { descuento: e.target.value })} /></label>
                  <button className="btn" aria-label={`Quitar ${l.producto}`} onClick={() => setLineas((ls) => ls.filter((x) => x !== l))}>Quitar</button>
                </div>
              </div>
            ))}
            <div className="pos-cobro">
              <div className="pos-total"><span>Total a cobrar</span><strong>{bs(totalLineas(lineas))}</strong></div>
              {descuentos > 0 && <span className="tenue">Incluye {bs(descuentos)} de descuento</span>}
              <ErrorApi error={cobro.error} />
              <button className="btn btn-primario btn-grande" disabled={!lineas.length || cobro.enviando} onClick={cobrar}>{cobro.enviando ? 'Registrando…' : 'Cobrar y registrar'}</button>
            </div>
          </>
        )}
      </section>
    </div>
  )
}
