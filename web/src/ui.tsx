import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { api, ApiError, media, qs, todos, type Pagina, type S } from './api'
import { Dibujo } from './dibujo'

/** GET a la API que se recarga cuando cambia la ruta. `null` = no cargar todavía. */
export function useCarga<T>(ruta: string | null) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [cargando, setCargando] = useState(false)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (ruta === null) return
    let vigente = true
    setCargando(true)
    setError(null)
    api<T>(ruta)
      .then((d) => vigente && setData(d))
      .catch((e) => vigente && setError(e))
      .finally(() => vigente && setCargando(false))
    return () => {
      vigente = false
    }
  }, [ruta, version])

  const recargar = useCallback(() => setVersion((v) => v + 1), [])
  return { data, error, cargando, recargar }
}

/** Lista completa para selectores, cacheada por ruta durante la sesión de la página. */
const cacheListas = new Map<string, Promise<unknown[]>>()
export function useLista<T>(ruta: string | null) {
  const [lista, setLista] = useState<T[]>([])
  useEffect(() => {
    if (!ruta) return
    if (!cacheListas.has(ruta)) cacheListas.set(ruta, todos<unknown>(ruta).catch((e) => (cacheListas.delete(ruta), Promise.reject(e))))
    let vigente = true
    cacheListas.get(ruta)!.then((l) => vigente && setLista(l as T[]), () => {})
    return () => {
      vigente = false
    }
  }, [ruta])
  return lista
}
/** Tras crear/editar algo que aparece en selectores. */
export const invalidarListas = () => cacheListas.clear()

/** Ejecuta una acción async guardando estado de envío y error. */
export function useAccion() {
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const ejecutar = async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setEnviando(true)
    setError(null)
    try {
      return await fn()
    } catch (e) {
      setError(e)
    } finally {
      setEnviando(false)
    }
  }
  return { enviando, error, setError, ejecutar }
}

export function Encabezado({ titulo, subtitulo, children }: { titulo: string; subtitulo?: ReactNode; children?: ReactNode }) {
  return (
    <header className="encabezado">
      <div>
        <h1>{titulo}</h1>
        {subtitulo && <p className="tenue">{subtitulo}</p>}
      </div>
      {children && <div className="acciones">{children}</div>}
    </header>
  )
}

export function ErrorApi({ error }: { error: unknown }) {
  if (!error) return null
  const mensajes = error instanceof ApiError ? error.mensajes : [error instanceof Error ? error.message : String(error)]
  return (
    <div className="aviso aviso-error" role="alert">
      {mensajes.length === 1 ? mensajes[0] : <ul>{mensajes.map((m, i) => <li key={i}>{m}</li>)}</ul>}
    </div>
  )
}

export type Columna<T> = { titulo: string; celda: (fila: T) => ReactNode; num?: boolean; ancho?: string }

export function Tabla<T>({ filas, columnas, clave, alClic, vacio = 'Sin resultados.', cargando }: {
  filas: T[] | undefined
  columnas: Columna<T>[]
  clave: (fila: T) => string | number
  alClic?: (fila: T) => void
  vacio?: string
  cargando?: boolean
}) {
  return (
    <div className="tabla-envoltura" aria-busy={cargando}>
      <table className="tabla">
        <thead>
          <tr>{columnas.map((c) => <th key={c.titulo} className={c.num ? 'num' : undefined} style={{ width: c.ancho }}>{c.titulo}</th>)}</tr>
        </thead>
        <tbody>
          {filas?.map((f) => (
            <tr
              key={clave(f)}
              className={alClic ? 'clicable' : undefined}
              onClick={alClic ? () => alClic(f) : undefined}
              onKeyDown={alClic ? (e) => e.key === 'Enter' && alClic(f) : undefined}
              tabIndex={alClic ? 0 : undefined}
            >
              {columnas.map((c) => <td key={c.titulo} className={c.num ? 'num' : undefined}>{c.celda(f)}</td>)}
            </tr>
          ))}
          {!cargando && filas?.length === 0 && (
            <tr><td colSpan={columnas.length} className="vacio">{vacio}</td></tr>
          )}
        </tbody>
      </table>
      {cargando && !filas && <p className="vacio">Cargando…</p>}
    </div>
  )
}

export function Paginador({ pagina, total, setPagina, tamano = 50 }: { pagina: number; total: number; setPagina: (p: number) => void; tamano?: number }) {
  const paginas = Math.max(1, Math.ceil(total / tamano))
  if (paginas === 1) return <p className="tenue paginador">{total} resultado{total === 1 ? '' : 's'}</p>
  return (
    <div className="paginador">
      <button className="btn" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>‹ Anterior</button>
      <span className="tenue">Página {pagina} de {paginas} · {total} resultados</span>
      <button className="btn" disabled={pagina >= paginas} onClick={() => setPagina(pagina + 1)}>Siguiente ›</button>
    </div>
  )
}

/** Listado paginado con filtros por query string. */
export function useListado<T>(ruta: string, filtros: Record<string, string | number | boolean | undefined>) {
  // La página vuelve a 1 al cambiar los filtros (derivado, sin efecto: una sola petición).
  const clave = JSON.stringify(filtros)
  const [estado, setEstado] = useState({ clave, pagina: 1 })
  const pagina = estado.clave === clave ? estado.pagina : 1
  const setPagina = (p: number) => setEstado({ clave, pagina: p })
  const carga = useCarga<Pagina<T>>(ruta + qs({ ...filtros, page: pagina > 1 ? pagina : undefined }))
  return { ...carga, pagina, setPagina }
}

export function Modal({ abierto, titulo, onCerrar, children, ancho = 560 }: { abierto: boolean; titulo: string; onCerrar: () => void; children: ReactNode; ancho?: number }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (abierto && !d.open) d.showModal()
    if (!abierto && d.open) d.close()
  }, [abierto])
  return (
    <dialog ref={ref} className="modal" style={{ maxWidth: ancho }} onClose={onCerrar} onCancel={onCerrar}>
      {abierto && (
        <>
          <header className="modal-cabecera">
            <h2>{titulo}</h2>
            <button className="btn btn-icono" onClick={onCerrar} aria-label="Cerrar">✕</button>
          </header>
          <div className="modal-cuerpo">{children}</div>
        </>
      )}
    </dialog>
  )
}

export function Campo({ etiqueta, children, ayuda, ancho }: { etiqueta: string; children: ReactNode; ayuda?: ReactNode; ancho?: 'completo' }) {
  return (
    <label className={`campo ${ancho === 'completo' ? 'campo-completo' : ''}`}>
      <span className="campo-etiqueta">{etiqueta}</span>
      {children}
      {ayuda && <span className="campo-ayuda">{ayuda}</span>}
    </label>
  )
}

const TONO: Record<string, 'bien' | 'aviso' | 'grave' | 'neutro' | 'info'> = {
  disponible: 'bien', completada: 'bien', activo: 'bien',
  reservado: 'info', pendiente: 'info',
  defectuoso: 'aviso', devuelto: 'aviso',
  vendido: 'neutro', devuelto_proveedor: 'neutro', inactivo: 'neutro',
  cancelada: 'grave',
}
const TEXTO: Record<string, string> = { devuelto_proveedor: 'devuelto a proveedor' }

/** Estado con color + texto (nunca solo color). */
export function Estado({ valor }: { valor: string }) {
  return <span className={`insignia insignia-${TONO[valor] ?? 'neutro'}`}>{TEXTO[valor] ?? valor}</span>
}

export function Selector<T extends { id: number }>({ ruta, valor, onCambio, texto, vacio = 'Selecciona…', requerido, filtrar }: {
  ruta: string
  valor: number | null | undefined
  onCambio: (id: number | null) => void
  texto: (o: T) => string
  vacio?: string
  requerido?: boolean
  filtrar?: (o: T) => boolean
}) {
  const lista = useLista<T>(ruta)
  return (
    <select value={valor ?? ''} required={requerido} onChange={(e) => onCambio(e.target.value ? Number(e.target.value) : null)}>
      <option value="">{vacio}</option>
      {(filtrar ? lista.filter(filtrar) : lista).map((o) => <option key={o.id} value={o.id}>{texto(o)}</option>)}
    </select>
  )
}

/** Búsqueda de productos con resultados desplegables. */
export function BuscadorProducto({ onElegir, ubicacion, placeholder = 'Buscar producto por nombre o SKU…', autoFocus }: {
  onElegir: (p: S<'Producto'>) => void
  ubicacion?: number | null
  placeholder?: string
  autoFocus?: boolean
}) {
  const [texto, setTexto] = useState('')
  const [resultados, setResultados] = useState<S<'Producto'>[]>([])
  const [abierto, setAbierto] = useState(false)

  useEffect(() => {
    if (texto.trim().length < 2) return setResultados([])
    const t = setTimeout(() => {
      api<Pagina<S<'Producto'>>>('/productos/' + qs({ q: texto.trim(), activo: true, ubicacion: ubicacion ?? undefined, page_size: 8 }))
        .then((p) => setResultados(p.results))
        .catch(() => setResultados([]))
    }, 250)
    return () => clearTimeout(t)
  }, [texto, ubicacion])

  const elegir = (p: S<'Producto'>) => {
    onElegir(p)
    setTexto('')
    setAbierto(false)
  }

  return (
    <div className="buscador" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setAbierto(false)}>
      <input
        type="search"
        value={texto}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onChange={(e) => (setTexto(e.target.value), setAbierto(true))}
        onFocus={() => setAbierto(true)}
        onKeyDown={(e) => e.key === 'Enter' && resultados[0] && (e.preventDefault(), elegir(resultados[0]))}
      />
      {abierto && resultados.length > 0 && (
        <ul className="buscador-resultados" role="listbox">
          {resultados.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => elegir(p)}>
                <span className="fila" style={{ gap: 8, flexWrap: 'nowrap' }}><Miniatura producto={p} tam={32} /><span>{p.nombre} <span className="tenue">· {p.codigo_sku}</span></span></span>
                <span className="tenue">stock {p.stock}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function Confirmar({ texto, onSi, children, clase = 'btn' }: { texto: string; onSi: () => void; children: ReactNode; clase?: string }) {
  return <button className={clase} onClick={() => window.confirm(texto) && onSi()}>{children}</button>
}

/** Foto principal del producto (o el dibujo de su rubro si no tiene). */
export function Miniatura({ producto, tam = 40 }: { producto: Pick<S<'Producto'>, 'rubro' | 'fotos'>; tam?: number }) {
  const foto = producto.fotos?.[0]
  return foto
    ? <img className="miniatura" src={media(foto.url_miniatura)} alt="" width={tam} height={tam} loading="lazy" />
    : <span className="miniatura" style={{ width: tam, height: tam }}><Dibujo rubro={producto.rubro} /></span>
}
