import { useState } from 'react'
import { api, fecha, qs, todos, type S } from '../api'
import { useSesion } from '../auth'
import { Campo, Encabezado, ErrorApi, Modal, Paginador, Selector, Tabla, useAccion, useListado } from '../ui'
import { TablaPiezas } from './Productos'

const ESTADOS = ['disponible', 'reservado', 'defectuoso', 'devuelto', 'vendido', 'devuelto_proveedor']
const EDITABLES = ['disponible', 'reservado', 'defectuoso', 'devuelto']

function ModalPieza({ item, onCerrar, onHecho }: { item: S<'Item'>; onCerrar: () => void; onHecho: () => void }) {
  const editableEstado = EDITABLES.includes(item.estado!)
  const [d, setD] = useState({ estado: item.estado!, notas: item.notas ?? '', num_serie_fabricante: item.num_serie_fabricante ?? '' })
  const accion = useAccion()
  const guardar = (e: React.FormEvent) => {
    e.preventDefault()
    const cuerpo = editableEstado ? d : { notas: d.notas, num_serie_fabricante: d.num_serie_fabricante }
    accion.ejecutar(async () => (await api(`/inventario/${item.id}/`, { method: 'PATCH', body: cuerpo }), onHecho()))
  }
  return (
    <Modal abierto titulo={`Pieza ${item.codigo_unico}`} onCerrar={onCerrar}>
      <form className="formulario" onSubmit={guardar}>
        <p className="campo-completo tenue" style={{ margin: 0 }}>{item.producto_nombre} · {item.ubicacion_nombre}</p>
        <Campo etiqueta="Estado" ayuda={editableEstado ? 'Tras un cambio con cliente, revisa la pieza y pásala a disponible o defectuoso.' : '"Vendido" y "devuelto a proveedor" solo cambian con ventas y cambios.'} ancho="completo">
          <select value={d.estado} disabled={!editableEstado} onChange={(e) => setD({ ...d, estado: e.target.value as typeof d.estado })}>
            {(editableEstado ? EDITABLES : [item.estado!]).map((e) => <option key={e} value={e}>{e}</option>)}
          </select>
        </Campo>
        <Campo etiqueta="N.º de serie de fábrica" ancho="completo"><input value={d.num_serie_fabricante} onChange={(e) => setD({ ...d, num_serie_fabricante: e.target.value })} /></Campo>
        <Campo etiqueta="Notas" ancho="completo"><textarea value={d.notas} onChange={(e) => setD({ ...d, notas: e.target.value })} /></Campo>
        <div className="campo-completo"><ErrorApi error={accion.error} /></div>
        <div className="pie-formulario">
          <button type="button" className="btn" onClick={onCerrar}>Cancelar</button>
          <button className="btn btn-primario" disabled={accion.enviando}>Guardar</button>
        </div>
      </form>
    </Modal>
  )
}

export function Inventario() {
  const { puede } = useSesion()
  const [f, setF] = useState({ codigo: '', estado: 'disponible', ubicacion: undefined as number | undefined, segunda_mano: '' })
  const listado = useListado<S<'Item'>>('/inventario/', f)
  const [pieza, setPieza] = useState<S<'Item'> | null>(null)

  return (
    <>
      <Encabezado titulo="Inventario" subtitulo="Cada fila es una pieza física con su código único." />
      <div className="filtros">
        <input type="search" placeholder="Código exacto (lector)" value={f.codigo} onChange={(e) => setF({ ...f, codigo: e.target.value.trim() })} />
        <Selector<S<'Ubicacion'>> ruta="/ubicaciones/" valor={f.ubicacion} onCambio={(v) => setF({ ...f, ubicacion: v ?? undefined })} texto={(u) => u.nombre} vacio="Todas las ubicaciones" />
        <select value={f.estado} onChange={(e) => setF({ ...f, estado: e.target.value })}>
          <option value="">Todos los estados</option>
          {ESTADOS.map((e) => <option key={e} value={e}>{e}</option>)}
        </select>
        <select value={f.segunda_mano} onChange={(e) => setF({ ...f, segunda_mano: e.target.value })}>
          <option value="">Nuevas y usadas</option>
          <option value="false">Solo nuevas</option>
          <option value="true">Solo usadas</option>
        </select>
      </div>
      <ErrorApi error={listado.error} />
      <TablaPiezas conProducto filas={listado.data?.results} cargando={listado.cargando} alClic={puede('editarInventario') ? setPieza : undefined} />
      <Paginador pagina={listado.pagina} total={listado.data?.count ?? 0} setPagina={listado.setPagina} />
      {pieza && <ModalPieza item={pieza} onCerrar={() => setPieza(null)} onHecho={() => (setPieza(null), listado.recargar())} />}
    </>
  )
}

const MOVIBLES = ['disponible', 'defectuoso', 'devuelto']

function ModalTraspaso({ onCerrar, onHecho }: { onCerrar: () => void; onHecho: () => void }) {
  const [origen, setOrigen] = useState<number | null>(null)
  const [destino, setDestino] = useState<number | null>(null)
  const [piezas, setPiezas] = useState<S<'Item'>[]>([])
  const [elegidas, setElegidas] = useState<string[]>([])
  const [filtro, setFiltro] = useState('')
  const [notas, setNotas] = useState('')
  const accion = useAccion()

  const elegirOrigen = (id: number | null) => {
    setOrigen(id)
    setElegidas([])
    setPiezas([])
    // ponytail: trae hasta 1000 piezas del origen; paginar/buscar en servidor si un almacén supera eso.
    if (id) todos<S<'Item'>>('/inventario/' + qs({ ubicacion: id })).then((l) => setPiezas(l.filter((i) => MOVIBLES.includes(i.estado!))))
  }

  const t = filtro.toLowerCase()
  const visibles = piezas.filter((i) => !t || i.codigo_unico.toLowerCase().includes(t) || i.producto_nombre.toLowerCase().includes(t))
  const alternar = (c: string, si: boolean) => setElegidas((xs) => (si ? [...xs, c] : xs.filter((x) => x !== c)))

  const enviar = () => accion.ejecutar(async () => (await api('/traspasos/', { body: { origen, destino, items: elegidas, notas } }), onHecho()))

  return (
    <Modal abierto titulo="Nuevo traspaso" onCerrar={onCerrar} ancho={860}>
      <div className="pila">
        <div className="formulario">
          <Campo etiqueta="Desde"><Selector<S<'Ubicacion'>> ruta="/ubicaciones/" valor={origen} onCambio={elegirOrigen} texto={(u) => u.nombre} /></Campo>
          <Campo etiqueta="Hacia"><Selector<S<'Ubicacion'>> ruta="/ubicaciones/?activo=true" valor={destino} onCambio={setDestino} texto={(u) => u.nombre} filtrar={(u) => u.id !== origen} /></Campo>
          <Campo etiqueta="Notas" ancho="completo"><input value={notas} onChange={(e) => setNotas(e.target.value)} placeholder="Ej.: reposición semanal" /></Campo>
        </div>
        {origen && (
          <>
            <div className="fila separar">
              <input type="search" style={{ maxWidth: 320 }} placeholder="Filtrar por código o producto" value={filtro} onChange={(e) => setFiltro(e.target.value)} />
              <span className="fila">
                <span className="tenue">{elegidas.length} elegidas</span>
                <button className="btn btn-chico" onClick={() => setElegidas([...new Set([...elegidas, ...visibles.map((i) => i.codigo_unico)])])}>Elegir visibles</button>
                <button className="btn btn-chico" onClick={() => setElegidas([])}>Ninguna</button>
              </span>
            </div>
            <div style={{ maxHeight: 340, overflowY: 'auto' }}>
              <Tabla filas={visibles} clave={(i) => i.id} vacio="No hay piezas movibles en el origen." columnas={[
                { titulo: '', ancho: '40px', celda: (i) => <input type="checkbox" aria-label={`Mover ${i.codigo_unico}`} checked={elegidas.includes(i.codigo_unico)} onChange={(e) => alternar(i.codigo_unico, e.target.checked)} /> },
                { titulo: 'Código', celda: (i) => <span className="mono">{i.codigo_unico}</span> },
                { titulo: 'Producto', celda: (i) => i.producto_nombre },
                { titulo: 'Estado', celda: (i) => i.estado },
              ]} />
            </div>
          </>
        )}
        <ErrorApi error={accion.error} />
        <div className="pie-formulario">
          <button className="btn" onClick={onCerrar}>Cancelar</button>
          <button className="btn btn-primario" disabled={!origen || !destino || !elegidas.length || accion.enviando} onClick={enviar}>Mover {elegidas.length || ''} pieza{elegidas.length === 1 ? '' : 's'}</button>
        </div>
      </div>
    </Modal>
  )
}

export function Traspasos() {
  const [f, setF] = useState({ origen: undefined as number | undefined, destino: undefined as number | undefined })
  const listado = useListado<S<'Traspaso'>>('/traspasos/', f)
  const [nuevo, setNuevo] = useState(false)
  return (
    <>
      <Encabezado titulo="Traspasos" subtitulo="Movimientos de piezas entre almacenes y sucursales.">
        <button className="btn btn-primario" onClick={() => setNuevo(true)}>Nuevo traspaso</button>
      </Encabezado>
      <div className="filtros">
        <Selector<S<'Ubicacion'>> ruta="/ubicaciones/" valor={f.origen} onCambio={(v) => setF({ ...f, origen: v ?? undefined })} texto={(u) => `Desde ${u.nombre}`} vacio="Cualquier origen" />
        <Selector<S<'Ubicacion'>> ruta="/ubicaciones/" valor={f.destino} onCambio={(v) => setF({ ...f, destino: v ?? undefined })} texto={(u) => `Hacia ${u.nombre}`} vacio="Cualquier destino" />
      </div>
      <ErrorApi error={listado.error} />
      <Tabla filas={listado.data?.results} clave={(t) => t.id} cargando={listado.cargando} columnas={[
        { titulo: 'Fecha', celda: (t) => fecha(t.fecha) },
        { titulo: 'Desde', celda: (t) => t.origen_nombre },
        { titulo: 'Hacia', celda: (t) => t.destino_nombre },
        { titulo: 'Piezas', celda: (t) => <span title={t.items.join(', ')}>{t.items.length}</span>, num: true },
        { titulo: 'Por', celda: (t) => t.usuario_nombre },
        { titulo: 'Notas', celda: (t) => t.notas },
      ]} />
      <Paginador pagina={listado.pagina} total={listado.data?.count ?? 0} setPagina={listado.setPagina} />
      {nuevo && <ModalTraspaso onCerrar={() => setNuevo(false)} onHecho={() => (setNuevo(false), listado.recargar())} />}
    </>
  )
}
