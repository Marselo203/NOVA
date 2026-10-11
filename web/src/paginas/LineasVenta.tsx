import { useState } from 'react'
import { api, moneda, qs, type Pagina, type S } from '../api'
import { BuscadorProducto, ErrorApi, Tabla } from '../ui'

export type Linea = {
  codigo_unico: string
  producto: string
  precio_catalogo: string
  precio: string // precio aplicado; solo editable con permiso
  descuento: string
}

export const netoLinea = (l: Linea) => Math.max(0, Number(l.precio || 0) - Number(l.descuento || 0))
export const totalLineas = (ls: Linea[]) => ls.reduce((s, l) => s + netoLinea(l), 0)

/** Lo que se envía a la API: el precio solo viaja si lo cambió alguien con permiso. */
export const lineasParaApi = (ls: Linea[], fijaPrecio: boolean) =>
  ls.map((l) => ({
    codigo_unico: l.codigo_unico,
    descuento: l.descuento || '0',
    ...(fijaPrecio && Number(l.precio) !== Number(l.precio_catalogo) ? { precio_unitario_aplicado: l.precio } : {}),
  }))

/** Agrega piezas por código (lector) o por búsqueda de producto en la sucursal. */
export function LineasVenta({ sucursal, lineas, setLineas, fijaPrecio }: {
  sucursal: number
  lineas: Linea[]
  setLineas: (f: (ls: Linea[]) => Linea[]) => void
  fijaPrecio: boolean
}) {
  const [codigo, setCodigo] = useState('')
  const [error, setError] = useState<unknown>(null)

  const agregar = (item: S<'Item'>, producto: S<'Producto'>) =>
    setLineas((ls) => [...ls, { codigo_unico: item.codigo_unico, producto: producto.nombre, precio_catalogo: producto.precio_unitario, precio: producto.precio_unitario, descuento: '' }])

  const porCodigo = async (e: React.FormEvent) => {
    e.preventDefault()
    const cod = codigo.trim()
    if (!cod) return
    setError(null)
    try {
      if (lineas.some((l) => l.codigo_unico === cod)) throw new Error(`${cod} ya está en la lista.`)
      const [item] = (await api<Pagina<S<'Item'>>>('/inventario/' + qs({ codigo: cod }))).results
      if (!item) throw new Error(`No existe la pieza ${cod}.`)
      if (item.estado !== 'disponible') throw new Error(`${cod} no está disponible (${item.estado}).`)
      if (item.ubicacion !== sucursal) throw new Error(`${cod} está en "${item.ubicacion_nombre}", no en esta sucursal.`)
      agregar(item, await api<S<'Producto'>>(`/productos/${item.producto}/`))
      setCodigo('')
    } catch (e) {
      setError(e)
    }
  }

  const porProducto = async (producto: S<'Producto'>) => {
    setError(null)
    try {
      const libres = (await api<Pagina<S<'Item'>>>('/inventario/' + qs({ producto: producto.id, ubicacion: sucursal, estado: 'disponible', page_size: 100 }))).results
      // Primero piezas nuevas; las de segunda mano se eligen escaneando su código.
      const item = libres.filter((i) => !lineas.some((l) => l.codigo_unico === i.codigo_unico)).sort((a, b) => Number(a.segunda_mano) - Number(b.segunda_mano))[0]
      if (!item) throw new Error(`No quedan piezas disponibles de "${producto.nombre}" en esta sucursal.`)
      agregar(item, producto)
    } catch (e) {
      setError(e)
    }
  }

  const editar = (codigo: string, cambio: Partial<Linea>) => setLineas((ls) => ls.map((l) => (l.codigo_unico === codigo ? { ...l, ...cambio } : l)))

  return (
    <div className="pila">
      <div className="formulario">
        <form onSubmit={porCodigo} className="campo">
          <span className="campo-etiqueta">Código de pieza (lector)</span>
          <input value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="Escanea o escribe y presiona Enter" />
        </form>
        <div className="campo">
          <span className="campo-etiqueta">O busca un producto</span>
          <BuscadorProducto onElegir={porProducto} ubicacion={sucursal} />
        </div>
      </div>
      <ErrorApi error={error} />
      <Tabla filas={lineas} clave={(l) => l.codigo_unico} vacio="Agrega piezas para empezar." columnas={[
        { titulo: 'Pieza', celda: (l) => <span className="mono">{l.codigo_unico}</span> },
        { titulo: 'Producto', celda: (l) => l.producto },
        {
          titulo: 'Precio', num: true, ancho: '130px',
          celda: (l) => fijaPrecio
            ? <input type="number" min="0" step="0.01" value={l.precio} onChange={(e) => editar(l.codigo_unico, { precio: e.target.value })} aria-label="Precio" />
            : moneda(l.precio),
        },
        { titulo: 'Descuento', num: true, ancho: '120px', celda: (l) => <input type="number" min="0" step="0.01" max={l.precio} value={l.descuento} placeholder="0" onChange={(e) => editar(l.codigo_unico, { descuento: e.target.value })} aria-label="Descuento" /> },
        { titulo: 'Subtotal', num: true, celda: (l) => moneda(netoLinea(l)) },
        { titulo: '', celda: (l) => <button className="btn btn-icono" aria-label="Quitar" onClick={() => setLineas((ls) => ls.filter((x) => x.codigo_unico !== l.codigo_unico))}>✕</button> },
      ]} />
    </div>
  )
}
