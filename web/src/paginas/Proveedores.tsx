import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { api, bs, fecha, moneda, qs, type Pagina, type S } from '../api'
import { BuscadorProducto, Campo, Confirmar, Encabezado, ErrorApi, Estado, Modal, Paginador, Tabla, invalidarListas, useAccion, useCarga, useListado } from '../ui'

function FormProveedor({ proveedor, onCerrar, onGuardado }: { proveedor?: S<'Proveedor'>; onCerrar: () => void; onGuardado: (p: S<'Proveedor'>) => void }) {
  const [d, setD] = useState({ nombre: proveedor?.nombre ?? '', fecha_contacto: proveedor?.fecha_contacto ?? '', tipo_cambio: proveedor?.tipo_cambio ?? '', activo: proveedor?.activo ?? true })
  const accion = useAccion()
  const guardar = (e: React.FormEvent) => {
    e.preventDefault()
    accion.ejecutar(async () => {
      const p = await api<S<'Proveedor'>>(proveedor ? `/proveedores/${proveedor.id}/` : '/proveedores/', { method: proveedor ? 'PATCH' : 'POST', body: { ...d, fecha_contacto: d.fecha_contacto || null, tipo_cambio: d.tipo_cambio || null } })
      invalidarListas()
      onGuardado(p)
    })
  }
  return (
    <Modal abierto titulo={proveedor ? 'Editar proveedor' : 'Nuevo proveedor'} onCerrar={onCerrar}>
      <form className="formulario" onSubmit={guardar}>
        <Campo etiqueta="Razón social" ancho="completo"><input required value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} /></Campo>
        <Campo etiqueta="Inicio de la relación"><input type="date" value={d.fecha_contacto} onChange={(e) => setD({ ...d, fecha_contacto: e.target.value })} /></Campo>
        <Campo etiqueta="Valor del dólar (Bs)" ayuda="Se usa en sus próximas compras en $us; las ya registradas no cambian."><input type="number" min="0.01" max="999.99" step="0.01" value={d.tipo_cambio} onChange={(e) => setD({ ...d, tipo_cambio: e.target.value })} /></Campo>
        <Campo etiqueta=""><span className="check"><input type="checkbox" checked={d.activo} onChange={(e) => setD({ ...d, activo: e.target.checked })} /> Activo</span></Campo>
        <div className="campo-completo"><ErrorApi error={accion.error} /></div>
        <div className="pie-formulario">
          <button type="button" className="btn" onClick={onCerrar}>Cancelar</button>
          <button className="btn btn-primario" disabled={accion.enviando}>Guardar</button>
        </div>
      </form>
    </Modal>
  )
}

export function Proveedores() {
  const navegar = useNavigate()
  const [f, setF] = useState({ q: '', activo: 'true' })
  const listado = useListado<S<'Proveedor'>>('/proveedores/', f)
  const [nuevo, setNuevo] = useState(false)
  return (
    <>
      <Encabezado titulo="Proveedores">
        <button className="btn btn-primario" onClick={() => setNuevo(true)}>Nuevo proveedor</button>
      </Encabezado>
      <div className="filtros">
        <input type="search" placeholder="Buscar por nombre" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <select value={f.activo} onChange={(e) => setF({ ...f, activo: e.target.value })}>
          <option value="true">Activos</option>
          <option value="false">Inactivos</option>
          <option value="">Todos</option>
        </select>
      </div>
      <ErrorApi error={listado.error} />
      <Tabla filas={listado.data?.results} clave={(p) => p.id} cargando={listado.cargando} alClic={(p) => navegar(`/proveedores/${p.id}`)} columnas={[
        { titulo: 'Proveedor', celda: (p) => p.nombre },
        { titulo: 'Contacto principal', celda: (p) => { const c = p.contactos.find((x) => x.principal) ?? p.contactos[0]; return c ? `${c.nombre}${c.telefono ? ' · ' + c.telefono : ''}` : '—' } },
        { titulo: 'Desde', celda: (p) => p.fecha_contacto ?? '—' },
        { titulo: 'Estado', celda: (p) => <Estado valor={p.activo ? 'activo' : 'inactivo'} /> },
      ]} />
      <Paginador pagina={listado.pagina} total={listado.data?.count ?? 0} setPagina={listado.setPagina} />
      {nuevo && <FormProveedor onCerrar={() => setNuevo(false)} onGuardado={(p) => navegar(`/proveedores/${p.id}`)} />}
    </>
  )
}

function FormContacto({ proveedor, contacto, onCerrar, onHecho }: { proveedor: number; contacto?: S<'Contacto'>; onCerrar: () => void; onHecho: () => void }) {
  const [d, setD] = useState({ nombre: contacto?.nombre ?? '', telefono: contacto?.telefono ?? '', correo: contacto?.correo ?? '', principal: contacto?.principal ?? false })
  const accion = useAccion()
  const guardar = (e: React.FormEvent) => {
    e.preventDefault()
    accion.ejecutar(async () => (await api(contacto ? `/contactos/${contacto.id}/` : '/contactos/', { method: contacto ? 'PATCH' : 'POST', body: { ...d, proveedor } }), onHecho()))
  }
  const borrar = () => contacto && accion.ejecutar(async () => (await api(`/contactos/${contacto.id}/`, { method: 'DELETE' }), onHecho()))
  return (
    <Modal abierto titulo={contacto ? 'Editar contacto' : 'Nuevo contacto'} onCerrar={onCerrar}>
      <form className="formulario" onSubmit={guardar}>
        <Campo etiqueta="Nombre" ancho="completo"><input required value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} /></Campo>
        <Campo etiqueta="Teléfono"><input value={d.telefono} onChange={(e) => setD({ ...d, telefono: e.target.value })} /></Campo>
        <Campo etiqueta="Correo"><input type="email" value={d.correo} onChange={(e) => setD({ ...d, correo: e.target.value })} /></Campo>
        <Campo etiqueta="" ancho="completo"><span className="check"><input type="checkbox" checked={d.principal} onChange={(e) => setD({ ...d, principal: e.target.checked })} /> Contacto principal (solo uno por proveedor)</span></Campo>
        <div className="campo-completo"><ErrorApi error={accion.error} /></div>
        <div className="pie-formulario">
          {contacto && <Confirmar clase="btn btn-peligro" texto="¿Eliminar el contacto?" onSi={borrar}>Eliminar</Confirmar>}
          <span style={{ flex: 1 }} />
          <button type="button" className="btn" onClick={onCerrar}>Cancelar</button>
          <button className="btn btn-primario" disabled={accion.enviando}>Guardar</button>
        </div>
      </form>
    </Modal>
  )
}

export function Proveedor() {
  const { id } = useParams()
  const { data: p, error, recargar } = useCarga<S<'Proveedor'>>(`/proveedores/${id}/`)
  const precios = useCarga<Pagina<S<'ProductoProveedor'>>>(`/producto-proveedor/${qs({ proveedor: id, page_size: 1000 })}`)
  const compras = useCarga<Pagina<S<'Compra'>>>(`/compras/${qs({ proveedor: id, page_size: 10 })}`)
  const [editando, setEditando] = useState(false)
  const [contacto, setContacto] = useState<S<'Contacto'> | 'nuevo' | null>(null)
  const accion = useAccion()

  if (!p) return <ErrorApi error={error} />
  const agregarProducto = (producto: S<'Producto'>) =>
    accion.ejecutar(async () => {
      const precio = window.prompt(`Costo actual de "${producto.nombre}" con ${p.nombre}:`, '0.00')
      if (precio === null) return
      await api('/producto-proveedor/', { body: { proveedor: p.id, producto: producto.id, precio_compra_actual: precio } })
      precios.recargar()
    })
  const quitarProducto = (pp: S<'ProductoProveedor'>) => accion.ejecutar(async () => (await api(`/producto-proveedor/${pp.id}/`, { method: 'DELETE' }), precios.recargar()))

  return (
    <>
      <Encabezado titulo={p.nombre} subtitulo={<Link to="/proveedores">← Proveedores</Link>}>
        {p.tipo_cambio && <span className="tenue">Dólar a {bs(p.tipo_cambio)}</span>}
        <Estado valor={p.activo ? 'activo' : 'inactivo'} />
        <Link className="btn" to={`/compras/nueva?proveedor=${p.id}`}>Nueva compra</Link>
        <button className="btn btn-primario" onClick={() => setEditando(true)}>Editar</button>
      </Encabezado>
      <ErrorApi error={accion.error} />
      <div className="rejilla rejilla-2">
        <section>
          <div className="fila separar" style={{ marginBottom: 8 }}>
            <h2>Contactos</h2>
            <button className="btn btn-chico" onClick={() => setContacto('nuevo')}>Agregar</button>
          </div>
          <Tabla filas={p.contactos} clave={(c) => c.id} alClic={setContacto} vacio="Sin contactos." columnas={[
            { titulo: 'Nombre', celda: (c) => <>{c.nombre} {c.principal && <span className="insignia insignia-info">principal</span>}</> },
            { titulo: 'Teléfono', celda: (c) => c.telefono },
            { titulo: 'Correo', celda: (c) => c.correo },
          ]} />
        </section>
        <section>
          <h2 style={{ marginBottom: 8 }}>Últimas compras</h2>
          <Tabla filas={compras.data?.results} clave={(c) => c.id} vacio="Sin compras." columnas={[
            { titulo: '#', celda: (c) => <Link to={`/compras/${c.id}`}>{c.id}</Link> },
            { titulo: 'Fecha', celda: (c) => fecha(c.fecha_compra) },
            { titulo: 'Total', celda: (c) => moneda(c.total), num: true },
            { titulo: 'Estado', celda: (c) => <Estado valor={c.estado!} /> },
          ]} />
        </section>
      </div>
      <section style={{ marginTop: 16 }}>
        <div className="fila separar" style={{ marginBottom: 8 }}>
          <h2>Productos que surte</h2>
          <div style={{ width: 340 }}><BuscadorProducto placeholder="Agregar producto…" onElegir={agregarProducto} /></div>
        </div>
        <p className="tenue" style={{ marginTop: 0 }}>El costo se actualiza solo con cada compra a este proveedor.</p>
        <Tabla filas={precios.data?.results} clave={(x) => x.id} vacio="Aún no hay productos asociados." columnas={[
          { titulo: 'Producto', celda: (x) => <Link to={`/productos/${x.producto}`}>{x.producto_nombre}</Link> },
          { titulo: 'Código del proveedor', celda: (x) => x.codigo_proveedor },
          { titulo: 'Costo actual', celda: (x) => moneda(x.precio_compra_actual), num: true },
          { titulo: '', celda: (x) => <Confirmar clase="btn btn-chico" texto="¿Quitar el producto de este proveedor?" onSi={() => quitarProducto(x)}>Quitar</Confirmar> },
        ]} />
      </section>
      {editando && <FormProveedor proveedor={p} onCerrar={() => setEditando(false)} onGuardado={() => (setEditando(false), recargar())} />}
      {contacto && <FormContacto proveedor={p.id} contacto={contacto === 'nuevo' ? undefined : contacto} onCerrar={() => setContacto(null)} onHecho={() => (setContacto(null), recargar())} />}
    </>
  )
}
