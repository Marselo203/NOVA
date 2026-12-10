import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { Link, Route, Routes, useLocation, useParams, useSearchParams } from 'react-router'
import { bs, media, todos, type S } from '../api'
import { Dibujo } from '../dibujo'
import './tienda.css'

type Producto = S<'ProductoTienda'>
type Sucursal = S<'SucursalTienda'>
type Linea = { producto: number; sucursal: number; segunda_mano: boolean; cantidad: number }

const WHATSAPP = (import.meta.env.VITE_WHATSAPP ?? '').replace(/\D/g, '')
const TIKTOK = (import.meta.env.VITE_TIKTOK ?? '').replace(/^@/, '')
const CLAVE_CARRITO = 'citric.carrito'

const plano = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const rubrosDe = (ps: Producto[]) => [...new Map(ps.map((p) => [p.rubro, p.rubro_nombre]))].sort((a, b) => a[1].localeCompare(b[1], 'es'))
/** Precio según estado; null = usada sin precio fijado, se confirma en la sucursal. */
const precioDe = (p: Producto, usado: boolean) => (usado ? p.precio_segunda_mano : p.precio_unitario)
/** El precio del listado: el de segunda mano solo si es lo único que queda. */
const precioListado = (p: Producto) => precioDe(p, p.disponibilidad.length > 0 && p.disponibilidad.every((d) => d.segunda_mano)) ?? p.precio_unitario
const mismaLinea = (a: Linea, b: Linea) => a.producto === b.producto && a.sucursal === b.sucursal && a.segunda_mano === b.segunda_mano

function leerCarrito(): Linea[] {
  try {
    const guardado = JSON.parse(localStorage.getItem(CLAVE_CARRITO) ?? '[]')
    return Array.isArray(guardado) ? guardado : []
  } catch {
    return []
  }
}

type Datos = { productos: Producto[]; sucursales: Sucursal[]; agregar: (l: Linea) => void }
const Contexto = createContext<Datos | null>(null)
const useTienda = () => useContext(Contexto)!

/* ---------- Piezas ---------- */

function Tarjeta({ p }: { p: Producto }) {
  return (
    <Link to={`/producto/${p.id}`} className="t-tarjeta">
      <span className="t-foto">{p.fotos[0] ? <img src={media(p.fotos[0].url_miniatura)} alt="" loading="lazy" /> : <Dibujo rubro={p.rubro} />}</span>
      <span className="t-tenue">{p.plataformas.join(' y ') || p.rubro_nombre}</span>
      <strong>{p.nombre}</strong>
      <span className="t-precio">{bs(precioListado(p))}</span>
      {!p.disponibilidad.length && <span className="t-tenue">Agotado</span>}
    </Link>
  )
}

function Opciones<T extends string | number | boolean>({ titulo, nombre, opciones, valor, onCambio, cajas }: {
  titulo: string; nombre: string; valor: T; onCambio: (v: T) => void; cajas?: boolean
  opciones: { valor: T; texto: string; detalle?: string }[]
}) {
  return (
    <fieldset className={cajas ? 't-opciones t-cajas' : 't-opciones'}>
      <legend>{titulo}</legend>
      {opciones.map((o) => (
        <label key={String(o.valor)}>
          <input type="radio" name={nombre} checked={o.valor === valor} onChange={() => onCambio(o.valor)} />
          <span>{o.texto}{o.detalle && <span className="t-tenue">{o.detalle}</span>}</span>
        </label>
      ))}
    </fieldset>
  )
}

const useTitulo = (titulo?: string) => useEffect(() => void (document.title = titulo ? `${titulo} | CITRIX` : 'CITRIX'), [titulo])

/* ---------- Carrito ---------- */

function Carrito({ lineas, cambiar }: { lineas: Linea[]; cambiar: (l: Linea, cantidad: number) => void }) {
  const { productos, sucursales } = useTienda()
  if (!lineas.length) return <p className="t-tenue">Todavía no agregaste productos.</p>

  const filas = lineas.map((l) => ({ l, p: productos.find((p) => p.id === l.producto)!, s: sucursales.find((s) => s.id === l.sucursal)! }))
  const sinPrecio = filas.some(({ l, p }) => precioDe(p, l.segunda_mano) === null)
  const total = filas.reduce((suma, { l, p }) => suma + Number(precioDe(p, l.segunda_mano) ?? 0) * l.cantidad, 0)
  const precio = (l: Linea, p: Producto) => {
    const unitario = precioDe(p, l.segunda_mano)
    return unitario === null ? 'precio a confirmar' : bs(Number(unitario) * l.cantidad)
  }
  const mensaje = [
    'Hola CITRIX, quiero pedir:',
    ...filas.map(({ l, p, s }) => `- ${l.cantidad} x ${p.nombre} (${p.codigo_sku}), ${l.segunda_mano ? 'segunda mano' : 'nuevo'}, recojo en ${s.nombre}: ${precio(l, p)}`),
    ...(total ? [`Total${sinPrecio ? ' sin lo que está por confirmar' : ''}: ${bs(total)}`] : []),
  ].join('\n')

  return (
    <>
      <ul className="t-lineas">
        {filas.map(({ l, p, s }) => (
          <li key={`${l.producto}-${l.sucursal}-${l.segunda_mano}`}>
            <strong>{p.nombre}</strong>
            <span className="t-tenue">{l.segunda_mano ? 'Segunda mano' : 'Nuevo'}, {s.nombre}</span>
            <span className="t-cantidad">
              <button type="button" aria-label={`Quitar uno de ${p.nombre}`} onClick={() => cambiar(l, l.cantidad - 1)}>−</button>
              <span>{l.cantidad}</span>
              <button type="button" aria-label={`Agregar uno de ${p.nombre}`} onClick={() => cambiar(l, l.cantidad + 1)}>+</button>
              <span className="t-precio">{precio(l, p)}</span>
            </span>
          </li>
        ))}
      </ul>
      {total > 0 && <div className="t-total"><span>Total{sinPrecio && ' sin lo que está por confirmar'}</span><strong>{bs(total)}</strong></div>}
      {WHATSAPP
        ? <a className="t-btn t-btn-primario" href={`https://wa.me/${WHATSAPP}?text=${encodeURIComponent(mensaje)}`} target="_blank" rel="noreferrer">Pedir por WhatsApp</a>
        : <p>Muestra esta lista en la sucursal para comprar.</p>}
      <p className="t-tenue">Agregar al carrito no aparta los productos: la sucursal confirma tu pedido.</p>
    </>
  )
}

/* ---------- Páginas ---------- */

function Portada() {
  const { productos, sucursales } = useTienda()
  useTitulo()
  const rubros = rubrosDe(productos)
  return (
    <main>
      <section className="t-hero">
        <div className="t-ancho">
          <div>
            <h1>Elige tu próxima partida</h1>
            <p>Mira precios y disponibilidad, arma tu pedido y recógelo en la sucursal que te quede cerca.</p>
            <div className="t-botones">
              <Link className="t-btn t-btn-primario" to="/catalogo">Ver catálogo</Link>
              <Link className="t-btn" to="/#sucursales">Sucursales</Link>
            </div>
          </div>
          <img src="/favicon.svg" alt="" />
        </div>
      </section>
      <nav className="t-rubros" aria-label="Rubros">
        <div className="t-ancho">
          {rubros.map(([codigo, nombre]) => {
            const n = productos.filter((p) => p.rubro === codigo).length
            return (
              <Link key={codigo} to={`/catalogo?rubro=${codigo}`}>
                <Dibujo rubro={codigo} />
                <span><strong>{nombre}</strong><span className="t-tenue">{n} producto{n === 1 ? '' : 's'}</span></span>
              </Link>
            )
          })}
        </div>
      </nav>
      <section className="t-ancho t-seccion">
        <header><h2>Lo más nuevo</h2><Link to="/catalogo">Ver todo el catálogo</Link></header>
        <div className="t-rejilla">{productos.slice(0, 8).map((p) => <Tarjeta key={p.id} p={p} />)}</div>
      </section>
      <section className="t-ancho t-sucursales" id="sucursales">
        <div><h2>Recoge en sucursal</h2><p className="t-tenue">Cada producto muestra en qué sucursal está disponible.</p></div>
        {sucursales.map((s) => <div key={s.id} className="t-sucursal"><h3>{s.nombre}</h3><span>{s.direccion}</span><span className="t-tenue">{s.horario}</span></div>)}
      </section>
    </main>
  )
}

function Catalogo() {
  const { productos } = useTienda()
  const [params, setParams] = useSearchParams()
  useTitulo('Catálogo')
  const f = (k: string) => params.get(k) ?? ''
  // Los filtros viven en la URL: se pueden compartir y sobreviven al botón Atrás.
  const poner = (k: string, v: string) => setParams((p) => (v ? p.set(k, v) : p.delete(k), p), { replace: true })

  const rubros = rubrosDe(productos).map(([valor, texto]) => ({ valor, texto }))
  const plataformas = [...new Set(productos.flatMap((p) => p.plataformas))].sort().map((v) => ({ valor: v, texto: v }))
  const palabras = plano(f('q')).split(/\s+/)
  const visibles = productos
    .filter((p) => (!f('rubro') || p.rubro === f('rubro')) && (!f('plataforma') || p.plataformas.includes(f('plataforma'))))
    .filter((p) => palabras.every((w) => plano(`${p.nombre} ${p.marca} ${p.modelo} ${p.codigo_sku}`).includes(w)))
  if (f('orden') === 'menor') visibles.sort((a, b) => Number(precioListado(a)) - Number(precioListado(b)))
  if (f('orden') === 'mayor') visibles.sort((a, b) => Number(precioListado(b)) - Number(precioListado(a)))
  if (f('orden') === 'nombre') visibles.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))

  return (
    <main className="t-ancho t-catalogo">
      <h1>Catálogo</h1>
      <div className="t-columnas">
        <div className="t-filtros">
          <label className="t-campo">Buscar<input type="search" placeholder="Nombre o marca" value={f('q')} onChange={(e) => poner('q', e.target.value)} /></label>
          <Opciones titulo="Rubro" nombre="rubro" valor={f('rubro')} onCambio={(v) => poner('rubro', v)} opciones={[{ valor: '', texto: 'Todos' }, ...rubros]} />
          {plataformas.length > 0 && <Opciones titulo="Plataforma" nombre="plataforma" valor={f('plataforma')} onCambio={(v) => poner('plataforma', v)} opciones={[{ valor: '', texto: 'Todas' }, ...plataformas]} />}
        </div>
        <div className="t-resultados">
          <header>
            <span role="status" className="t-tenue">{visibles.length} producto{visibles.length === 1 ? '' : 's'}</span>
            <label>Ordenar por
              <select value={f('orden')} onChange={(e) => poner('orden', e.target.value)}>
                <option value="">Más nuevos</option><option value="nombre">Nombre</option><option value="menor">Menor precio</option><option value="mayor">Mayor precio</option>
              </select>
            </label>
          </header>
          {visibles.length
            ? <div className="t-rejilla t-rejilla-3">{visibles.map((p) => <Tarjeta key={p.id} p={p} />)}</div>
            : <div className="t-vacio"><p>Ningún producto coincide con estos filtros.</p><button type="button" className="t-btn" onClick={() => setParams({}, { replace: true })}>Quitar filtros</button></div>}
        </div>
      </div>
    </main>
  )
}

function PaginaProducto() {
  const { productos } = useTienda()
  const { id } = useParams()
  const p = productos.find((x) => String(x.id) === id)
  return p ? <Ficha key={p.id} p={p} /> : <NoEncontrado />
}

function Ficha({ p }: { p: Producto }) {
  const { productos, sucursales, agregar } = useTienda()
  useTitulo(p.nombre)
  const hayNuevo = p.disponibilidad.some((d) => !d.segunda_mano)
  const hayUsado = p.disponibilidad.some((d) => d.segunda_mano)
  const precioUsado = p.precio_segunda_mano && bs(p.precio_segunda_mano)
  const [usado, setUsado] = useState(!hayNuevo && hayUsado)
  const [elegida, setElegida] = useState<number | null>(null)
  const [foto, setFoto] = useState(0)
  const [mensaje, setMensaje] = useState('')
  const donde = sucursales.filter((s) => p.disponibilidad.some((d) => d.sucursal === s.id && d.segunda_mano === usado))
  const sucursal = donde.find((s) => s.id === elegida) ?? donde[0]

  const datos: [string, ReactNode][] = [
    ['Marca', p.marca], ['Modelo', p.modelo], ['Género', p.videojuego?.genero], ['Jugadores en la misma consola', p.videojuego?.jugadores_loc],
    ['Almacenamiento', p.consola?.almacenamiento], ['Controles incluidos', p.consola?.cant_controles], ['La caja incluye', p.incluye.join(', ')],
    ['Código', p.codigo_sku],
  ]
  const texto = p.descripcion || p.videojuego?.trama
  const parecidos = productos.filter((x) => x.id !== p.id && (p.plataformas.length ? x.plataformas.some((n) => p.plataformas.includes(n)) : x.rubro === p.rubro)).slice(0, 4)

  return (
    <main className="t-producto">
      <div className="t-ancho">
        <Link className="t-volver" to="/catalogo">Volver al catálogo</Link>
        <div className="t-mitades">
          <div>
            <div className="t-foto">{p.fotos[foto] ? <img src={media(p.fotos[foto].url)} alt={p.nombre} /> : <Dibujo rubro={p.rubro} />}</div>
            {p.fotos.length > 1 && (
              <div className="t-miniaturas">
                {p.fotos.map((f, i) => <button type="button" key={f.id} aria-label={`Ver foto ${i + 1}`} aria-pressed={i === foto} onClick={() => setFoto(i)}><img src={media(f.url_miniatura)} alt="" /></button>)}
              </div>
            )}
          </div>
          <div className="t-compra">
            <div>
              <span className="t-tenue">{p.plataformas.join(' y ') || p.rubro_nombre}</span>
              <h1>{p.nombre}</h1>
              <span className="t-precio">{usado ? precioUsado || 'Precio a confirmar' : bs(p.precio_unitario)}</span>
            </div>
            {sucursal ? (
              <>
                {hayUsado && (
                  <Opciones cajas titulo="Estado" nombre="estado" valor={usado} onCambio={(v) => (setUsado(v), setMensaje(''))}
                    opciones={[...(hayNuevo ? [{ valor: false, texto: 'Nuevo', detalle: bs(p.precio_unitario) }] : []), { valor: true, texto: 'Segunda mano', detalle: precioUsado || 'Precio a confirmar' }]} />
                )}
                <Opciones cajas titulo="Recoger en" nombre="sucursal" valor={sucursal.id} onCambio={(v) => (setElegida(v), setMensaje(''))}
                  opciones={donde.map((s) => ({ valor: s.id, texto: s.nombre, detalle: s.direccion || 'Disponible' }))} />
                <button type="button" className="t-btn t-btn-primario" onClick={() => {
                  agregar({ producto: p.id, sucursal: sucursal.id, segunda_mano: usado, cantidad: 1 })
                  setMensaje(`Agregado al carrito. Lo recoges en ${sucursal.nombre}.`)
                }}>Agregar al carrito</button>
                <span role="status" className="t-tenue t-mensaje">{mensaje}</span>
              </>
            ) : <p>Agotado: por ahora no hay unidades en las sucursales.</p>}
          </div>
        </div>
        <div className="t-mitades t-detalle">
          {texto && <div><h2>Descripción</h2><p>{texto}</p></div>}
          <div><h2>Ficha</h2><dl>{datos.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></div>
        </div>
      </div>
      {parecidos.length > 0 && (
        <section className="t-ancho t-seccion"><header><h2>También te puede interesar</h2></header><div className="t-rejilla">{parecidos.map((x) => <Tarjeta key={x.id} p={x} />)}</div></section>
      )}
    </main>
  )
}

function NoEncontrado() {
  useTitulo('No encontrado')
  return <main className="t-ancho t-aviso"><h1>No encontramos esta página</h1><Link className="t-btn" to="/catalogo">Ver catálogo</Link></main>
}

/* ---------- Armazón ---------- */

export default function Tienda() {
  const { pathname, hash } = useLocation()
  const [datos, setDatos] = useState<{ productos: Producto[]; sucursales: Sucursal[] } | null>(null)
  const [error, setError] = useState(false)
  const [guardadas, setGuardadas] = useState(leerCarrito)
  const [abierto, setAbierto] = useState(false)

  useEffect(() => {
    // ponytail: el catálogo completo se carga una vez y se filtra en el navegador (tope 1000); paginar en el servidor si lo supera.
    Promise.all([todos<Producto>('/tienda/productos/'), todos<Sucursal>('/tienda/sucursales/')])
      .then(([productos, sucursales]) => setDatos({ productos, sucursales }), () => setError(true))
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(CLAVE_CARRITO, JSON.stringify(guardadas))
    } catch {
      /* sin storage: el carrito dura lo que la pestaña */
    }
  }, [guardadas])

  const cargado = datos !== null
  useEffect(() => {
    const destino = hash && document.getElementById(hash.slice(1))
    if (destino) destino.scrollIntoView()
    else window.scrollTo(0, 0)
  }, [pathname, hash, cargado])

  // Solo cuenta lo que sigue disponible: un producto agotado desaparece del carrito y vuelve si hay stock.
  const lineas = guardadas.filter((l) => datos?.productos.some((p) => p.id === l.producto && p.disponibilidad.some((d) => d.sucursal === l.sucursal && d.segunda_mano === l.segunda_mano)))
  const agregar = (n: Linea) => setGuardadas((ls) => (ls.some((l) => mismaLinea(l, n)) ? ls.map((l) => (mismaLinea(l, n) ? { ...l, cantidad: l.cantidad + 1 } : l)) : [...ls, n]))
  const cambiar = (n: Linea, cantidad: number) => setGuardadas((ls) => ls.map((l) => (mismaLinea(l, n) ? { ...l, cantidad } : l)).filter((l) => l.cantidad > 0))
  const cerrar = () => setAbierto(false)

  return (
    <div className="tienda" onKeyDown={(e) => e.key === 'Escape' && cerrar()}>
      <header className="t-cabecera">
        <div className="t-ancho">
          <Link to="/" className="marca" onClick={cerrar}>CITRIX</Link>
          <nav aria-label="Principal"><Link to="/catalogo" onClick={cerrar}>Catálogo</Link><Link to="/#sucursales" onClick={cerrar}>Sucursales</Link></nav>
          <button type="button" className="t-btn t-btn-chico" aria-expanded={abierto} onClick={() => setAbierto(!abierto)}>Carrito ({lineas.reduce((n, l) => n + l.cantidad, 0)})</button>
        </div>
        {abierto && datos && <section className="t-carrito" aria-label="Carrito"><h2>Tu carrito</h2><Contexto.Provider value={{ ...datos, agregar }}><Carrito lineas={lineas} cambiar={cambiar} /></Contexto.Provider></section>}
      </header>
      {error && <main className="t-ancho t-aviso" role="alert"><h1>No pudimos cargar la tienda</h1><button type="button" className="t-btn" onClick={() => window.location.reload()}>Reintentar</button></main>}
      {!datos && !error && <main className="t-ancho t-aviso"><p className="t-tenue">Cargando…</p></main>}
      {datos && (
        <Contexto.Provider value={{ ...datos, agregar }}>
          <Routes>
            <Route index element={<Portada />} />
            <Route path="catalogo" element={<Catalogo />} />
            <Route path="producto/:id" element={<PaginaProducto />} />
            <Route path="*" element={<NoEncontrado />} />
          </Routes>
        </Contexto.Provider>
      )}
      <footer className="t-pie">
        <div className="t-ancho">
          <span className="t-firma">CITRIX</span>
          {WHATSAPP && <a href={`https://wa.me/${WHATSAPP}`} target="_blank" rel="noreferrer">WhatsApp</a>}
          {TIKTOK && <a href={`https://www.tiktok.com/@${TIKTOK}`} target="_blank" rel="noreferrer">TikTok</a>}
          <span>Precios en bolivianos</span>
          <a href="/panel">Acceso del personal</a>
        </div>
      </footer>
    </div>
  )
}
