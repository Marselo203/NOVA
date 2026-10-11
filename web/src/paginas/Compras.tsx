import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { api, fecha, moneda, qs, type Pagina, type S } from '../api'
import { BuscadorProducto, Campo, Confirmar, Encabezado, ErrorApi, Estado, Modal, Paginador, Selector, Tabla, useAccion, useCarga, useLista, useListado } from '../ui'

type LineaCompra = { producto: number; nombre: string; cantidad: string; precio: string; segunda_mano: boolean }
type ProductoConCosto = S<'Producto'> & { precio_compra_referencia?: string | null }

const totalCompra = (ls: LineaCompra[]) => ls.reduce((s, l) => s + Number(l.cantidad || 0) * Number(l.precio || 0), 0)
const lineasCompraApi = (ls: LineaCompra[]) => ls.map((l) => ({ producto: l.producto, cantidad: Number(l.cantidad), precio_unitario_compra: l.precio, segunda_mano: l.segunda_mano }))

function LineasCompra({ lineas, setLineas }: { lineas: LineaCompra[]; setLineas: (ls: LineaCompra[]) => void }) {
  const editar = (i: number, cambio: Partial<LineaCompra>) => setLineas(lineas.map((l, j) => (j === i ? { ...l, ...cambio } : l)))
  return (
    <div className="pila">
      <BuscadorProducto
        placeholder="Agregar producto (nombre o SKU)…"
        onElegir={(p: ProductoConCosto) => setLineas([...lineas, { producto: p.id, nombre: p.nombre, cantidad: '1', precio: p.precio_compra_referencia ?? '', segunda_mano: false }])}
      />
      <Tabla filas={lineas.map((l, i) => ({ ...l, i }))} clave={(l) => l.i} vacio="Agrega los productos comprados." columnas={[
        { titulo: 'Producto', celda: (l) => l.nombre },
        { titulo: 'Cantidad', ancho: '100px', celda: (l) => <input type="number" min="1" required value={l.cantidad} onChange={(e) => editar(l.i, { cantidad: e.target.value })} aria-label="Cantidad" /> },
        { titulo: 'Costo unitario', ancho: '140px', celda: (l) => <input type="number" min="0" step="0.01" required value={l.precio} onChange={(e) => editar(l.i, { precio: e.target.value })} aria-label="Costo unitario" /> },
        { titulo: 'Usado', celda: (l) => <input type="checkbox" checked={l.segunda_mano} onChange={(e) => editar(l.i, { segunda_mano: e.target.checked })} aria-label="Segunda mano" /> },
        { titulo: 'Subtotal', num: true, celda: (l) => moneda(Number(l.cantidad || 0) * Number(l.precio || 0)) },
        { titulo: '', celda: (l) => <button type="button" className="btn btn-icono" aria-label="Quitar" onClick={() => setLineas(lineas.filter((_, j) => j !== l.i))}>✕</button> },
      ]} />
    </div>
  )
}

export function Compras() {
  const navegar = useNavigate()
  const [f, setF] = useState({ proveedor: undefined as number | undefined, ubicacion: undefined as number | undefined, estado: '', desde: '', hasta: '' })
  const listado = useListado<S<'Compra'>>('/compras/', f)
  return (
    <>
      <Encabezado titulo="Compras">
        <Link className="btn btn-primario" to="/compras/nueva">Nueva compra</Link>
      </Encabezado>
      <div className="filtros">
        <Selector<S<'Proveedor'>> ruta="/proveedores/" valor={f.proveedor} onCambio={(v) => setF({ ...f, proveedor: v ?? undefined })} texto={(p) => p.nombre} vacio="Todos los proveedores" />
        <Selector<S<'Ubicacion'>> ruta="/ubicaciones/" valor={f.ubicacion} onCambio={(v) => setF({ ...f, ubicacion: v ?? undefined })} texto={(u) => u.nombre} vacio="Cualquier destino" />
        <select value={f.estado} onChange={(e) => setF({ ...f, estado: e.target.value })}>
          <option value="">Todos los estados</option>
          <option value="completada">Completadas</option>
          <option value="cancelada">Canceladas</option>
        </select>
        <input type="date" value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value })} aria-label="Desde" />
        <input type="date" value={f.hasta} onChange={(e) => setF({ ...f, hasta: e.target.value })} aria-label="Hasta" />
      </div>
      <ErrorApi error={listado.error} />
      <Tabla filas={listado.data?.results} clave={(c) => c.id} cargando={listado.cargando} alClic={(c) => navegar(`/compras/${c.id}`)} columnas={[
        { titulo: '#', celda: (c) => c.id },
        { titulo: 'Fecha', celda: (c) => fecha(c.fecha_compra) },
        { titulo: 'Proveedor', celda: (c) => c.proveedor_nombre },
        { titulo: 'Factura', celda: (c) => c.numero_factura },
        { titulo: 'Piezas', celda: (c) => c.detalles.reduce((s, d) => s + d.cantidad, 0), num: true },
        { titulo: 'Cambios', celda: (c) => c.cambios.length || '', num: true },
        { titulo: 'Total', celda: (c) => moneda(c.total), num: true },
        { titulo: 'Estado', celda: (c) => <Estado valor={c.estado!} /> },
      ]} />
      <Paginador pagina={listado.pagina} total={listado.data?.count ?? 0} setPagina={listado.setPagina} />
    </>
  )
}

export function NuevaCompra() {
  const navegar = useNavigate()
  const [d, setD] = useState({ proveedor: null as number | null, ubicacion: null as number | null, numero_factura: '', fecha: '' })
  const [lineas, setLineas] = useState<LineaCompra[]>([])
  const accion = useAccion()

  const guardar = (e: React.FormEvent) => {
    e.preventDefault()
    accion.ejecutar(async () => {
      const c = await api<S<'Compra'>>('/compras/', {
        body: { proveedor: d.proveedor, ubicacion: d.ubicacion, numero_factura: d.numero_factura, ...(d.fecha ? { fecha_compra: new Date(d.fecha).toISOString() } : {}), detalles: lineasCompraApi(lineas) },
      })
      navegar(`/compras/${c.id}`)
    })
  }

  return (
    <>
      <Encabezado titulo="Nueva compra" subtitulo={<Link to="/compras">← Compras</Link>} />
      <form className="pila" onSubmit={guardar}>
        <div className="tarjeta formulario">
          <Campo etiqueta="Proveedor"><Selector<S<'Proveedor'>> ruta="/proveedores/?activo=true" valor={d.proveedor} onCambio={(v) => setD({ ...d, proveedor: v })} texto={(p) => p.nombre} requerido /></Campo>
          <Campo etiqueta="Destino de la mercadería" ayuda="Un almacén o directo a una sucursal."><Selector<S<'Ubicacion'>> ruta="/ubicaciones/?activo=true" valor={d.ubicacion} onCambio={(v) => setD({ ...d, ubicacion: v })} texto={(u) => `${u.nombre} (${u.tipo})`} requerido /></Campo>
          <Campo etiqueta="N.º de factura"><input value={d.numero_factura} onChange={(e) => setD({ ...d, numero_factura: e.target.value })} /></Campo>
          <Campo etiqueta="Fecha" ayuda="Vacío = ahora."><input type="datetime-local" value={d.fecha} onChange={(e) => setD({ ...d, fecha: e.target.value })} /></Campo>
        </div>
        <section className="tarjeta">
          <h2>Productos</h2>
          <LineasCompra lineas={lineas} setLineas={setLineas} />
        </section>
        <ErrorApi error={accion.error} />
        <div className="fila separar tarjeta">
          <span>Total: <strong className="kpi-valor" style={{ fontSize: '1.3rem' }}>{moneda(totalCompra(lineas))}</strong> <span className="tenue">· se crearán {lineas.reduce((s, l) => s + Number(l.cantidad || 0), 0)} piezas con código único</span></span>
          <button className="btn btn-primario" disabled={!lineas.length || accion.enviando}>{accion.enviando ? 'Registrando…' : 'Registrar compra'}</button>
        </div>
      </form>
    </>
  )
}

const CAMBIABLES = ['disponible', 'defectuoso', 'devuelto']

function ModalCambioProveedor({ compra, onCerrar, onHecho }: { compra: S<'Compra'>; onCerrar: () => void; onHecho: () => void }) {
  const piezas = useCarga<Pagina<S<'Item'>>>(`/inventario/${qs({ compra: compra.id, page_size: 1000 })}`).data?.results ?? []
  const [devueltos, setDevueltos] = useState<string[]>([])
  const [nuevos, setNuevos] = useState<LineaCompra[]>([])
  const [ubicacion, setUbicacion] = useState<number | null>(compra.ubicacion)
  const [motivo, setMotivo] = useState('')
  const accion = useAccion()
  const costo = new Map(compra.detalles.map((d) => [d.id, Number(d.precio_unitario_compra)]))

  const cambiables = piezas.filter((i) => CAMBIABLES.includes(i.estado!))
  const valorDevuelto = cambiables.filter((i) => devueltos.includes(i.codigo_unico)).reduce((s, i) => s + (costo.get(i.compra_detalle!) ?? 0), 0)
  const diferencia = totalCompra(nuevos) - valorDevuelto

  const enviar = () =>
    accion.ejecutar(async () => (await api(`/compras/${compra.id}/cambiar/`, { body: { devueltos, nuevos: lineasCompraApi(nuevos), ubicacion, motivo } }), onHecho()))

  return (
    <Modal abierto titulo={`Cambio con ${compra.proveedor_nombre}`} onCerrar={onCerrar} ancho={900}>
      <div className="pila">
        <section>
          <h3>1. Piezas que se entregan al proveedor</h3>
          <Tabla filas={cambiables} clave={(i) => i.id} vacio="Ninguna pieza de esta compra se puede entregar (vendidas o ya devueltas)." columnas={[
            { titulo: '', ancho: '40px', celda: (i) => <input type="checkbox" aria-label={`Entregar ${i.codigo_unico}`} checked={devueltos.includes(i.codigo_unico)} onChange={(e) => setDevueltos((xs) => (e.target.checked ? [...xs, i.codigo_unico] : xs.filter((x) => x !== i.codigo_unico)))} /> },
            { titulo: 'Código', celda: (i) => <span className="mono">{i.codigo_unico}</span> },
            { titulo: 'Producto', celda: (i) => i.producto_nombre },
            { titulo: 'Ubicación', celda: (i) => i.ubicacion_nombre },
            { titulo: 'Estado', celda: (i) => <Estado valor={i.estado!} /> },
            { titulo: 'Costo', celda: (i) => moneda(costo.get(i.compra_detalle!)), num: true },
          ]} />
        </section>
        <section>
          <h3>2. Lo que el proveedor da a cambio</h3>
          <LineasCompra lineas={nuevos} setLineas={setNuevos} />
        </section>
        <div className="formulario">
          <Campo etiqueta="Destino de lo recibido"><Selector<S<'Ubicacion'>> ruta="/ubicaciones/?activo=true" valor={ubicacion} onCambio={setUbicacion} texto={(u) => u.nombre} /></Campo>
          <Campo etiqueta="Motivo"><input value={motivo} onChange={(e) => setMotivo(e.target.value)} /></Campo>
        </div>
        <dl className="datos tarjeta">
          <div><dt>Se entrega</dt><dd>{moneda(valorDevuelto)}</dd></div>
          <div><dt>Se recibe</dt><dd>{moneda(totalCompra(nuevos))}</dd></div>
          <div><dt>Se paga de diferencia</dt><dd className="kpi-valor" style={{ fontSize: '1.3rem' }}>{moneda(Math.max(0, diferencia))}</dd></div>
        </dl>
        {diferencia < 0 && nuevos.length > 0 && <div className="aviso aviso-error">Lo recibido vale menos que lo entregado. No hay devolución de dinero.</div>}
        <ErrorApi error={accion.error} />
        <div className="pie-formulario">
          <button className="btn" onClick={onCerrar}>Cancelar</button>
          <button className="btn btn-primario" disabled={!devueltos.length || !nuevos.length || diferencia < 0 || accion.enviando} onClick={enviar}>Registrar cambio</button>
        </div>
      </div>
    </Modal>
  )
}

export function Compra() {
  const { id } = useParams()
  const { data: c, error, recargar } = useCarga<S<'Compra'>>(`/compras/${id}/`)
  const ubicaciones = useLista<S<'Ubicacion'>>('/ubicaciones/')
  const [cambiando, setCambiando] = useState(false)
  const accion = useAccion()
  if (!c) return <ErrorApi error={error} />
  const destino = ubicaciones.find((u) => u.id === c.ubicacion)?.nombre
  const cancelar = () => accion.ejecutar(async () => (await api(`/compras/${c.id}/cancelar/`, { method: 'POST' }), recargar()))

  return (
    <>
      <Encabezado titulo={`Compra #${c.id}`} subtitulo={<Link to="/compras">← Compras</Link>}>
        {c.estado !== 'cancelada' && <button className="btn btn-primario" onClick={() => setCambiando(true)}>Cambio con proveedor</button>}
        {c.estado !== 'cancelada' && !c.cambios.length && (
          <Confirmar clase="btn btn-peligro" texto="¿Cancelar la compra? Sus piezas salen del inventario. Solo se puede si ninguna se vendió ni traspasó." onSi={cancelar}>Cancelar compra</Confirmar>
        )}
      </Encabezado>
      <ErrorApi error={accion.error} />
      <div className="pila">
        <dl className="datos tarjeta">
          <div><dt>Proveedor</dt><dd><Link to={`/proveedores/${c.proveedor}`}>{c.proveedor_nombre}</Link></dd></div>
          <div><dt>Fecha</dt><dd>{fecha(c.fecha_compra)}</dd></div>
          <div><dt>Factura</dt><dd>{c.numero_factura || '—'}</dd></div>
          <div><dt>Destino</dt><dd>{destino}</dd></div>
          <div><dt>Estado</dt><dd><Estado valor={c.estado!} /></dd></div>
          <div><dt>Total pagado</dt><dd className="kpi-valor" style={{ fontSize: '1.3rem' }}>{moneda(c.total)}</dd></div>
        </dl>
        <section>
          <h2 style={{ marginBottom: 8 }}>Líneas</h2>
          <Tabla filas={c.detalles} clave={(d) => d.id} columnas={[
            { titulo: 'Producto', celda: (d) => <Link to={`/productos/${d.producto}`}>{d.producto_nombre}</Link> },
            { titulo: 'Cantidad', celda: (d) => d.cantidad, num: true },
            { titulo: 'Costo', celda: (d) => moneda(d.precio_unitario_compra), num: true },
            { titulo: 'Piezas generadas', celda: (d) => <span className="mono">{d.items.join(', ') || '—'}</span> },
            { titulo: 'Origen', celda: (d) => (d.cambio ? <span className="insignia insignia-info">por cambio</span> : '') },
          ]} />
        </section>
        {c.cambios.length > 0 && (
          <section>
            <h2 style={{ marginBottom: 8 }}>Cambios con el proveedor</h2>
            <Tabla filas={c.cambios} clave={(x) => x.id} columnas={[
              { titulo: 'Fecha', celda: (x) => fecha(x.fecha) },
              { titulo: 'Por', celda: (x) => x.usuario_nombre },
              { titulo: 'Entregado', celda: (x) => <span className="mono">{x.devueltos.join(', ')}</span> },
              { titulo: 'Recibido', celda: (x) => <span className="mono">{x.nuevos.flatMap((n) => n.items).join(', ')}</span> },
              { titulo: 'Motivo', celda: (x) => x.motivo },
              { titulo: 'Diferencia', celda: (x) => moneda(x.diferencia), num: true },
            ]} />
          </section>
        )}
      </div>
      {cambiando && <ModalCambioProveedor compra={c} onCerrar={() => setCambiando(false)} onHecho={() => (setCambiando(false), recargar())} />}
    </>
  )
}
