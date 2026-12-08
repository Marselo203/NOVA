import { useState, type ReactNode } from 'react'
import { Link, NavLink, Route, Routes, useLocation } from 'react-router'
import type { S } from './api'
import { NOMBRE_ROL, SesionProvider, useSesion, type Permiso } from './auth'
import { Crud } from './crud'
import { HistorialPrecios, Usuarios } from './paginas/Administracion'
import { Compra, Compras, NuevaCompra } from './paginas/Compras'
import Dashboard from './paginas/Dashboard'
import { Inventario, Traspasos } from './paginas/Inventario'
import Login from './paginas/Login'
import Pos from './paginas/Pos'
import { ProductoDetalle, Productos } from './paginas/Productos'
import { Proveedor, Proveedores } from './paginas/Proveedores'
import { Venta, Ventas } from './paginas/Ventas'
import { Encabezado, useLista } from './ui'

type Enlace = { a: string; texto: string; permiso?: Permiso; detalle?: string }
const MENU: Enlace[] = [
  { a: '/', texto: 'Resumen' },
  { a: '/productos', texto: 'Productos', permiso: 'verCatalogo' },
  { a: '/ventas', texto: 'Ventas', permiso: 'vender' },
  { a: '/inventario', texto: 'Inventario', permiso: 'verCatalogo' },
  { a: '/traspasos', texto: 'Traspasos', permiso: 'traspasos' },
  { a: '/compras', texto: 'Compras', permiso: 'compras' },
  { a: '/proveedores', texto: 'Proveedores', permiso: 'proveedores' },
]
const CONFIGURACION: Enlace[] = [
  { a: '/catalogo/tipos', texto: 'Rubros', permiso: 'verCatalogo', detalle: 'Videojuegos, consolas y lo que vendas después' },
  { a: '/catalogo/categorias', texto: 'Categorías', permiso: 'verCatalogo', detalle: 'Cómo se agrupan los productos' },
  { a: '/catalogo/plataformas', texto: 'Plataformas', permiso: 'verCatalogo', detalle: 'PlayStation 5, Nintendo Switch, PC' },
  { a: '/historial-precios', texto: 'Historial de precios', permiso: 'historialPrecios', detalle: 'Quién cambió cada precio y cuándo' },
  { a: '/ubicaciones', texto: 'Sucursales y almacenes', permiso: 'ubicaciones', detalle: 'Direcciones y horarios de la tienda' },
  { a: '/usuarios', texto: 'Usuarios', permiso: 'usuarios', detalle: 'Accesos y roles del personal' },
]

function Configuracion() {
  const { puede } = useSesion()
  return (
    <>
      <Encabezado titulo="Configuración" />
      <nav className="configuracion" aria-label="Configuración">
        {CONFIGURACION.filter((e) => !e.permiso || puede(e.permiso)).map((e) => <Link key={e.a} to={e.a}><strong>{e.texto}</strong><span className="tenue">{e.detalle}</span></Link>)}
      </nav>
    </>
  )
}

function Protegida({ permiso, children }: { permiso: Permiso; children: ReactNode }) {
  const { puede } = useSesion()
  return puede(permiso) ? children : <div className="aviso aviso-error">No tienes permiso para ver esta sección.</div>
}

function Categorias() {
  const { puede } = useSesion()
  const categorias = useLista<S<'Categoria'>>('/categorias/')
  const nombre = (id: unknown) => categorias.find((c) => c.id === id)?.nombre ?? ''
  return (
    <Crud
      titulo="Categorías" subtitulo="Pueden anidarse: Electrónica › Audio › Audífonos." ruta="/categorias/"
      editable={puede('editarCatalogo')} borrable={puede('usuarios')}
      columnas={[{ titulo: 'Nombre', celda: (f) => String(f.nombre) }, { titulo: 'Dentro de', celda: (f) => nombre(f.padre) || '—' }]}
      campos={[{ nombre: 'nombre', etiqueta: 'Nombre', requerido: true }, { nombre: 'padre', etiqueta: 'Dentro de', tipo: 'relacion', ruta: '/categorias/' }]}
    />
  )
}

function Rutas() {
  const { puede } = useSesion()
  const editaCatalogo = puede('editarCatalogo')
  const admin = puede('usuarios')
  const activo = { titulo: 'Estado', celda: (f: Record<string, unknown>) => <span className={`insignia insignia-${f.activo ? 'bien' : 'neutro'}`}>{f.activo ? 'activo' : 'inactivo'}</span> }
  return (
    <Routes>
      <Route index element={<Dashboard />} />
      <Route path="configuracion" element={<Configuracion />} />
      <Route path="vender" element={<Protegida permiso="vender"><Pos /></Protegida>} />
      <Route path="ventas" element={<Protegida permiso="vender"><Ventas /></Protegida>} />
      <Route path="ventas/:id" element={<Protegida permiso="vender"><Venta /></Protegida>} />
      <Route path="productos" element={<Protegida permiso="verCatalogo"><Productos /></Protegida>} />
      <Route path="productos/:id" element={<Protegida permiso="verCatalogo"><ProductoDetalle /></Protegida>} />
      <Route path="catalogo/tipos" element={<Protegida permiso="verCatalogo">
        <Crud titulo="Rubros" subtitulo="Abrir un rubro nuevo es agregar una fila: sin cambios de código." ruta="/tipos/" editable={editaCatalogo} borrable={admin}
          columnas={[{ titulo: 'Código', celda: (f) => <span className="mono">{String(f.codigo)}</span> }, { titulo: 'Nombre', celda: (f) => String(f.nombre) }, activo]}
          campos={[{ nombre: 'codigo', etiqueta: 'Código', requerido: true, ayuda: 'Corto y sin espacios, p. ej. "ropa".' }, { nombre: 'nombre', etiqueta: 'Nombre', requerido: true }, { nombre: 'activo', etiqueta: 'Activo', tipo: 'check' }]} />
      </Protegida>} />
      <Route path="catalogo/categorias" element={<Protegida permiso="verCatalogo"><Categorias /></Protegida>} />
      <Route path="catalogo/plataformas" element={<Protegida permiso="verCatalogo">
        <Crud titulo="Plataformas" ruta="/plataformas/" editable={editaCatalogo} borrable={admin}
          columnas={[{ titulo: 'Nombre', celda: (f) => String(f.nombre) }]} campos={[{ nombre: 'nombre', etiqueta: 'Nombre', requerido: true }]} />
      </Protegida>} />
      <Route path="historial-precios" element={<Protegida permiso="historialPrecios"><HistorialPrecios /></Protegida>} />
      <Route path="inventario" element={<Protegida permiso="verCatalogo"><Inventario /></Protegida>} />
      <Route path="traspasos" element={<Protegida permiso="traspasos"><Traspasos /></Protegida>} />
      <Route path="ubicaciones" element={<Protegida permiso="ubicaciones">
        <Crud titulo="Sucursales y almacenes" subtitulo="Las sucursales venden; los almacenes guardan. Una ubicación con piezas no se elimina: se desactiva." ruta="/ubicaciones/" editable borrable
          columnas={[{ titulo: 'Nombre', celda: (f) => String(f.nombre) }, { titulo: 'Tipo', celda: (f) => String(f.tipo) }, { titulo: 'Dirección', celda: (f) => String(f.direccion ?? '') }, activo]}
          campos={[
            { nombre: 'nombre', etiqueta: 'Nombre', requerido: true },
            { nombre: 'tipo', etiqueta: 'Tipo', tipo: 'opciones', requerido: true, opciones: [{ valor: 'sucursal', texto: 'Sucursal (vende)' }, { valor: 'almacen', texto: 'Almacén' }] },
            { nombre: 'direccion', etiqueta: 'Dirección' },
            { nombre: 'horario', etiqueta: 'Horario', ayuda: 'Se muestra en la tienda, p. ej. "Lun a sáb, 9:00 a 19:00".' },
            { nombre: 'activo', etiqueta: 'Activa', tipo: 'check' },
          ]} />
      </Protegida>} />
      <Route path="compras" element={<Protegida permiso="compras"><Compras /></Protegida>} />
      <Route path="compras/nueva" element={<Protegida permiso="compras"><NuevaCompra /></Protegida>} />
      <Route path="compras/:id" element={<Protegida permiso="compras"><Compra /></Protegida>} />
      <Route path="proveedores" element={<Protegida permiso="proveedores"><Proveedores /></Protegida>} />
      <Route path="proveedores/:id" element={<Protegida permiso="proveedores"><Proveedor /></Protegida>} />
      <Route path="usuarios" element={<Protegida permiso="usuarios"><Usuarios /></Protegida>} />
      <Route path="*" element={<div className="aviso aviso-info">Página no encontrada.</div>} />
    </Routes>
  )
}

export default function App() {
  return <SesionProvider><Panel /></SesionProvider>
}

function Panel() {
  const { usuario, cargando, salir, puede } = useSesion()
  const { pathname } = useLocation()
  const [menuAbierto, setMenuAbierto] = useState(false)
  const cerrarMenu = () => setMenuAbierto(false)
  const enConfiguracion = pathname === '/configuracion' || CONFIGURACION.some((e) => pathname.startsWith(e.a))

  if (cargando) return <p className="vacio">Cargando…</p>
  if (!usuario) return <Login />

  return (
    <div className={`app ${menuAbierto ? 'menu-abierto' : ''}`}>
      <div className="menu-movil">
        <button className="btn btn-icono" aria-label="Menú" onClick={() => setMenuAbierto(!menuAbierto)}>☰</button>
        <div className="marca">CITRIC</div>
      </div>
      <nav className="lateral" aria-label="Principal">
        <div className="marca">CITRIC</div>
        {puede('vender') && <Link to="/vender" className="btn btn-primario" onClick={cerrarMenu}>Nueva venta</Link>}
        <div className="nav-enlaces">
          {MENU.filter((e) => !e.permiso || puede(e.permiso)).map((e) => <NavLink key={e.a} to={e.a} end={e.a === '/'} className="nav-enlace" onClick={cerrarMenu}>{e.texto}</NavLink>)}
          {CONFIGURACION.some((e) => !e.permiso || puede(e.permiso)) && (
            <Link to="/configuracion" className={`nav-enlace ${enConfiguracion ? 'active' : ''}`} aria-current={enConfiguracion ? 'page' : undefined} onClick={cerrarMenu}>Configuración</Link>
          )}
        </div>
        <div className="usuario-caja">
          <div><strong>{usuario.username}</strong><div className="tenue" style={{ fontSize: '0.8rem' }}>{usuario.roles.map((r) => NOMBRE_ROL[r]).join(', ') || 'Sin rol'}</div></div>
          <a className="btn btn-chico" href="/">Ver tienda</a>
          <button className="btn btn-chico" onClick={salir}>Cerrar sesión</button>
        </div>
      </nav>
      <main className="principal"><Rutas /></main>
    </div>
  )
}
