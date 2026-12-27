import { useState } from 'react'
import { Link } from 'react-router'
import { api, fecha, moneda, type S } from '../api'
import { NOMBRE_ROL, useSesion, type Rol } from '../auth'
import { Campo, Encabezado, ErrorApi, Modal, Paginador, Selector, Tabla, invalidarListas, useAccion, useListado } from '../ui'

export function HistorialPrecios() {
  const [f, setF] = useState({ usuario: undefined as number | undefined, desde: '', hasta: '' })
  const listado = useListado<S<'HistorialPrecio'>>('/historial-precios/', f)
  const { puede } = useSesion()
  return (
    <>
      <Encabezado titulo="Historial de precios" subtitulo="Cada cambio de precio de venta, quién lo hizo y cuándo." />
      <div className="filtros">
        {puede('usuarios') && <Selector<S<'Usuario'>> ruta="/usuarios/" valor={f.usuario} onCambio={(v) => setF({ ...f, usuario: v ?? undefined })} texto={(u) => u.username} vacio="Todos los usuarios" />}
        <input type="date" value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value })} aria-label="Desde" />
        <input type="date" value={f.hasta} onChange={(e) => setF({ ...f, hasta: e.target.value })} aria-label="Hasta" />
      </div>
      <ErrorApi error={listado.error} />
      <Tabla filas={listado.data?.results} clave={(h) => h.id} cargando={listado.cargando} columnas={[
        { titulo: 'Fecha', celda: (h) => fecha(h.fecha) },
        { titulo: 'Producto', celda: (h) => <Link to={`/productos/${h.producto}`}>{h.producto_nombre}</Link> },
        { titulo: 'Precio anterior', celda: (h) => (h.precio_unitario_anterior ? moneda(h.precio_unitario_anterior) : <span className="tenue">alta</span>), num: true },
        { titulo: 'Precio nuevo', celda: (h) => moneda(h.precio_unitario), num: true },
        {
          titulo: 'Variación', num: true,
          celda: (h) => {
            if (!h.precio_unitario_anterior || Number(h.precio_unitario_anterior) === Number(h.precio_unitario)) return ''
            const v = (Number(h.precio_unitario) / Number(h.precio_unitario_anterior) - 1) * 100
            return `${v > 0 ? '▲ +' : '▼ '}${v.toFixed(1)} %`
          },
        },
        ...(puede('verPrecioMayor') ? [{ titulo: 'Mayor', celda: (h: S<'HistorialPrecio'>) => <>{h.precio_mayor_anterior !== h.precio_mayor && h.precio_mayor_anterior && <span className="tenue">{moneda(h.precio_mayor_anterior)} → </span>}{moneda(h.precio_mayor)}</>, num: true }] : []),
        { titulo: 'Por', celda: (h) => h.usuario_nombre },
      ]} />
      <Paginador pagina={listado.pagina} total={listado.data?.count ?? 0} setPagina={listado.setPagina} />
    </>
  )
}

const ROLES: Rol[] = ['admin', 'jefe_ventas', 'vendedor']

function FormUsuario({ usuario, onCerrar, onHecho }: { usuario?: S<'Usuario'>; onCerrar: () => void; onHecho: () => void }) {
  const [d, setD] = useState({
    username: usuario?.username ?? '', first_name: usuario?.first_name ?? '', last_name: usuario?.last_name ?? '', email: usuario?.email ?? '',
    is_active: usuario?.is_active ?? true, rol: (usuario?.roles?.[0] as Rol | undefined) ?? 'vendedor', password: '',
  })
  const accion = useAccion()
  const guardar = (e: React.FormEvent) => {
    e.preventDefault()
    const { rol, password, ...resto } = d
    const cuerpo = { ...resto, roles: [rol], ...(password ? { password } : {}) }
    accion.ejecutar(async () => (await api(usuario ? `/usuarios/${usuario.id}/` : '/usuarios/', { method: usuario ? 'PATCH' : 'POST', body: cuerpo }), invalidarListas(), onHecho()))
  }
  return (
    <Modal abierto titulo={usuario ? `Editar ${usuario.username}` : 'Nuevo usuario'} onCerrar={onCerrar}>
      <form className="formulario" onSubmit={guardar}>
        <Campo etiqueta="Usuario"><input required autoComplete="off" value={d.username} onChange={(e) => setD({ ...d, username: e.target.value })} /></Campo>
        <Campo etiqueta="Rol">
          <select value={d.rol} onChange={(e) => setD({ ...d, rol: e.target.value as Rol })}>
            {ROLES.map((r) => <option key={r} value={r}>{NOMBRE_ROL[r]}</option>)}
          </select>
        </Campo>
        <Campo etiqueta="Nombre"><input value={d.first_name} onChange={(e) => setD({ ...d, first_name: e.target.value })} /></Campo>
        <Campo etiqueta="Apellido"><input value={d.last_name} onChange={(e) => setD({ ...d, last_name: e.target.value })} /></Campo>
        <Campo etiqueta="Correo" ancho="completo"><input type="email" value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} /></Campo>
        <Campo etiqueta={usuario ? 'Nueva contraseña' : 'Contraseña'} ayuda={usuario ? 'Vacío = no cambiarla.' : 'Mínimo 8 caracteres, no solo números.'} ancho="completo">
          <input type="password" autoComplete="new-password" required={!usuario} value={d.password} onChange={(e) => setD({ ...d, password: e.target.value })} />
        </Campo>
        <Campo etiqueta="" ancho="completo"><span className="check"><input type="checkbox" checked={d.is_active} onChange={(e) => setD({ ...d, is_active: e.target.checked })} /> Activo (puede iniciar sesión)</span></Campo>
        <div className="campo-completo"><ErrorApi error={accion.error} /></div>
        <div className="pie-formulario">
          <button type="button" className="btn" onClick={onCerrar}>Cancelar</button>
          <button className="btn btn-primario" disabled={accion.enviando}>Guardar</button>
        </div>
      </form>
    </Modal>
  )
}

export function Usuarios() {
  const [f, setF] = useState({ q: '', activo: 'true' })
  const listado = useListado<S<'Usuario'>>('/usuarios/', f)
  const [editando, setEditando] = useState<S<'Usuario'> | 'nuevo' | null>(null)
  const cerrar = () => setEditando(null)
  return (
    <>
      <Encabezado titulo="Usuarios" subtitulo="Los usuarios no se eliminan (tienen ventas e historial): se desactivan.">
        <button className="btn btn-primario" onClick={() => setEditando('nuevo')}>Nuevo usuario</button>
      </Encabezado>
      <div className="filtros">
        <input type="search" placeholder="Buscar usuario" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <select value={f.activo} onChange={(e) => setF({ ...f, activo: e.target.value })}>
          <option value="true">Activos</option>
          <option value="false">Inactivos</option>
          <option value="">Todos</option>
        </select>
      </div>
      <ErrorApi error={listado.error} />
      <Tabla filas={listado.data?.results} clave={(u) => u.id} cargando={listado.cargando} alClic={setEditando} columnas={[
        { titulo: 'Usuario', celda: (u) => u.username },
        { titulo: 'Nombre', celda: (u) => [u.first_name, u.last_name].filter(Boolean).join(' ') },
        { titulo: 'Rol', celda: (u) => (u.roles?.length ? u.roles.map((r) => NOMBRE_ROL[r as Rol] ?? r).join(', ') : <span className="insignia insignia-aviso">sin rol</span>) },
        { titulo: 'Último acceso', celda: (u) => fecha(u.last_login) },
        { titulo: 'Estado', celda: (u) => <span className={`insignia insignia-${u.is_active ? 'bien' : 'neutro'}`}>{u.is_active ? 'activo' : 'inactivo'}</span> },
      ]} />
      <Paginador pagina={listado.pagina} total={listado.data?.count ?? 0} setPagina={listado.setPagina} />
      {editando && <FormUsuario usuario={editando === 'nuevo' ? undefined : editando} onCerrar={cerrar} onHecho={() => (cerrar(), listado.recargar())} />}
    </>
  )
}
