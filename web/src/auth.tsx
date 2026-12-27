import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api, ApiError, tokens } from './api'

export type Rol = 'admin' | 'jefe_ventas' | 'vendedor'
export type Usuario = { id: number; username: string; roles: Rol[] }

/** Qué puede hacer cada rol. Espejo de los permisos del backend (admin siempre puede). */
const PERMISOS = {
  vender: ['jefe_ventas', 'vendedor'],
  verCatalogo: ['jefe_ventas', 'vendedor'],
  editarCatalogo: ['jefe_ventas'],
  fijarPrecio: ['jefe_ventas'], // precio libre en ventas; el vendedor solo descuenta
  verCostos: ['jefe_ventas'],
  proveedores: ['jefe_ventas'],
  compras: ['jefe_ventas'],
  historialPrecios: ['jefe_ventas'],
  verPrecioMayor: ['jefe_ventas'],
  precioMayor: [], // fijarlo
  anularVentas: [],
  traspasos: [],
  editarInventario: [],
  ubicaciones: [],
  usuarios: [],
} satisfies Record<string, Rol[]>

export type Permiso = keyof typeof PERMISOS

type Sesion = {
  usuario: Usuario | null
  cargando: boolean
  entrar: (username: string, password: string) => Promise<void>
  salir: () => void
  puede: (permiso: Permiso) => boolean
}

const Contexto = createContext<Sesion | null>(null)

export function SesionProvider({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null)
  const [cargando, setCargando] = useState(Boolean(tokens.get()))

  const salir = useCallback(() => {
    tokens.set(null)
    setUsuario(null)
  }, [])

  useEffect(() => {
    if (tokens.get())
      api<Usuario>('/auth/yo/')
        .then(setUsuario)
        .catch(salir)
        .finally(() => setCargando(false))
    window.addEventListener('nova:sesion-expirada', salir)
    return () => window.removeEventListener('nova:sesion-expirada', salir)
  }, [salir])

  const entrar = async (username: string, password: string) => {
    try {
      tokens.set(await api('/auth/token/', { body: { username, password } }, false))
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) throw new Error('Usuario o contraseña incorrectos.')
      throw e
    }
    setUsuario(await api<Usuario>('/auth/yo/'))
  }

  const puede = (permiso: Permiso) =>
    Boolean(usuario && (usuario.roles.includes('admin') || usuario.roles.some((r) => (PERMISOS[permiso] as Rol[]).includes(r))))

  return <Contexto.Provider value={{ usuario, cargando, entrar, salir, puede }}>{children}</Contexto.Provider>
}

export function useSesion() {
  const s = useContext(Contexto)
  if (!s) throw new Error('useSesion fuera de SesionProvider')
  return s
}

export const NOMBRE_ROL: Record<Rol, string> = { admin: 'Administrador', jefe_ventas: 'Jefe de ventas', vendedor: 'Vendedor' }
