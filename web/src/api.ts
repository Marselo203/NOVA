import type { components } from './schema'

/** Tipos del backend, generados desde /api/schema/ (`npm run api`). */
export type S<K extends keyof components['schemas']> = components['schemas'][K]
export type Pagina<T> = { count: number; next: string | null; previous: string | null; results: T[] }

const ORIGEN_API = import.meta.env.VITE_API_URL ?? ''
const BASE = ORIGEN_API + '/api'
/** Las fotos vienen como ruta relativa (/media/...) del servidor de la API. */
export const media = (url: string) => ORIGEN_API + url
const CLAVE_TOKENS = 'nova.tokens'

type Tokens = { access: string; refresh: string }

export const tokens = {
  get: (): Tokens | null => {
    try {
      return JSON.parse(localStorage.getItem(CLAVE_TOKENS) ?? 'null')
    } catch {
      return null
    }
  },
  set: (t: Tokens | null) => {
    try {
      if (t) localStorage.setItem(CLAVE_TOKENS, JSON.stringify(t))
      else localStorage.removeItem(CLAVE_TOKENS)
    } catch {
      /* sin storage: la sesión dura lo que la pestaña */
    }
  },
}

/** Error de la API con los mensajes por campo tal como los devuelve DRF. */
export class ApiError extends Error {
  status: number
  campos: Record<string, unknown>
  constructor(status: number, data: unknown) {
    const campos = data && typeof data === 'object' ? (data as Record<string, unknown>) : {}
    super(typeof campos.detail === 'string' ? campos.detail : `Error ${status}`)
    this.status = status
    this.campos = campos
  }
  /** Todos los mensajes en texto plano, "campo: mensaje". */
  get mensajes(): string[] {
    const salida: string[] = []
    const recorrer = (valor: unknown, prefijo: string) => {
      if (typeof valor === 'string') salida.push(prefijo ? `${prefijo}: ${valor}` : valor)
      else if (Array.isArray(valor)) valor.forEach((v) => recorrer(v, prefijo))
      else if (valor && typeof valor === 'object')
        Object.entries(valor).forEach(([k, v]) => recorrer(v, k === 'detail' || k === 'non_field_errors' ? prefijo : prefijo ? `${prefijo} › ${k}` : k))
    }
    recorrer(this.campos, '')
    return salida.length ? salida : [this.message]
  }
}

let renovando: Promise<boolean> | null = null

async function renovar(): Promise<boolean> {
  const t = tokens.get()
  if (!t) return false
  const r = await fetch(`${BASE}/auth/token/refresh/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh: t.refresh }),
  })
  if (!r.ok) return false
  const { access } = await r.json()
  tokens.set({ ...t, access })
  return true
}

/** fetch contra la API: agrega el JWT, renueva el access una vez si expiró y lanza ApiError si falla. */
export async function api<T = unknown>(ruta: string, opciones: { method?: string; body?: unknown } = {}, reintento = true): Promise<T> {
  const t = tokens.get()
  // FormData (fotos) viaja como multipart: el navegador pone el Content-Type con su boundary.
  const esArchivo = opciones.body instanceof FormData
  const r = await fetch(BASE + ruta, {
    method: opciones.method ?? (opciones.body === undefined ? 'GET' : 'POST'),
    headers: { ...(esArchivo ? {} : { 'Content-Type': 'application/json' }), ...(t ? { Authorization: `Bearer ${t.access}` } : {}) },
    body: opciones.body === undefined ? undefined : esArchivo ? (opciones.body as FormData) : JSON.stringify(opciones.body),
  })
  if (r.status === 401 && reintento && t) {
    renovando ??= renovar().finally(() => (renovando = null))
    if (await renovando) return api<T>(ruta, opciones, false)
    tokens.set(null)
    window.dispatchEvent(new Event('nova:sesion-expirada'))
  }
  const data = r.status === 204 ? null : await r.json().catch(() => null)
  if (!r.ok) throw new ApiError(r.status, data)
  return data as T
}

/** Arma "?a=1&b=2" omitiendo vacíos. */
export function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v))
  const s = p.toString()
  return s ? `?${s}` : ''
}

/** Lista completa para selectores (hasta 1000). */
export const todos = <T,>(ruta: string) => api<Pagina<T>>(ruta + (ruta.includes('?') ? '&' : '?') + 'page_size=1000').then((p) => p.results)

const formatoMoneda = new Intl.NumberFormat('es-BO', { style: 'currency', currency: 'BOB' })
export const moneda = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? '—' : formatoMoneda.format(Number(v)))
const formatoCorto = new Intl.NumberFormat('es-BO', { maximumFractionDigits: 2 })
/** Rubros que admiten piezas usadas. Espejo de RUBROS_SEGUNDA_MANO del backend. */
export const admiteSegundaMano = (rubro?: string) => rubro === 'videojuego' || rubro === 'consola'
/** Sin decimales si no hacen falta: "Bs 4.950". Para pantallas de lectura rápida. */
export const bs = (v: string | number) => `Bs ${formatoCorto.format(Number(v))}`
export const usd = (v: string | number) => `$us ${formatoCorto.format(Number(v))}`
export const fecha = (v: string | null | undefined) => (v ? new Date(v).toLocaleString('es-BO', { dateStyle: 'medium', timeStyle: 'short' }) : '—')
export const soloFecha = (v: string) => new Date(v + 'T00:00:00').toLocaleDateString('es-BO', { day: '2-digit', month: 'short' })
export const hoyISO = (diasAtras = 0) => {
  const d = new Date()
  d.setDate(d.getDate() - diasAtras)
  return d.toLocaleDateString('en-CA') // YYYY-MM-DD en hora local
}
