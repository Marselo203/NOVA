import { useEffect, useRef, useState } from 'react'
import { api, moneda, qs, type Pagina, type S } from '../api'
import { BuscadorProducto, ErrorApi, Tabla } from '../ui'

export type Linea = {
  codigo_unico: string
  producto_id: number
  producto: string
  segunda_mano: boolean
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

/** Agrega piezas a la venta por código, por texto o por producto. Los pedidos van en fila: dos toques seguidos son dos piezas distintas. */
export function useAgregarPieza(sucursal: number, lineas: Linea[], setLineas: (f: (ls: Linea[]) => Linea[]) => void) {
  const [error, setError] = useState<unknown>(null)
  const actuales = useRef(lineas)
  const fila = useRef(Promise.resolve())
  useEffect(() => {
    actuales.current = lineas
  }, [lineas])

  const encolar = (fn: () => Promise<void>) => {
    fila.current = fila.current.then(() => (setError(null), fn())).catch(setError)
    return fila.current
  }

  const agregar = (item: S<'Item'>, p: S<'Producto'>) => {
    const precio = (item.segunda_mano ? p.precio_segunda_mano : null) ?? p.precio_unitario
    const nueva: Linea = { codigo_unico: item.codigo_unico, producto_id: p.id, producto: p.nombre, segunda_mano: Boolean(item.segunda_mano), precio_catalogo: precio, precio, descuento: '' }
    actuales.current = [...actuales.current, nueva]
    setLineas((ls) => [...ls, nueva])
  }

  const tomarPieza = async (producto: S<'Producto'>) => {
    const libres = (await api<Pagina<S<'Item'>>>('/inventario/' + qs({ producto: producto.id, ubicacion: sucursal, estado: 'disponible', page_size: 100 }))).results
    // Primero piezas nuevas; una de segunda mano en particular se elige escaneando su código.
    const item = libres.filter((i) => !actuales.current.some((l) => l.codigo_unico === i.codigo_unico)).sort((a, b) => Number(a.segunda_mano) - Number(b.segunda_mano))[0]
    if (!item) throw new Error(`No quedan piezas disponibles de "${producto.nombre}" en esta sucursal.`)
    agregar(item, producto)
  }

  /** Código de pieza (lector) o, si no existe, un nombre que corresponda a un solo producto. */
  const porTexto = (texto: string) =>
    encolar(async () => {
      const t = texto.trim()
      if (!t) return
      if (actuales.current.some((l) => l.codigo_unico === t)) throw new Error(`${t} ya está en la lista.`)
      const [item] = (await api<Pagina<S<'Item'>>>('/inventario/' + qs({ codigo: t }))).results
      if (item) {
        if (item.estado !== 'disponible') throw new Error(`${t} no está disponible (${item.estado}).`)
        if (item.ubicacion !== sucursal) throw new Error(`${t} está en "${item.ubicacion_nombre}", no en esta sucursal.`)
        return agregar(item, await api<S<'Producto'>>(`/productos/${item.producto}/`))
      }
      const { count, results } = await api<Pagina<S<'Producto'>>>('/productos/' + qs({ q: t, activo: true, page_size: 1 }))
      if (!count) throw new Error(`No hay ninguna pieza ni producto con "${t}".`)
      if (count > 1) throw new Error(`Hay ${count} productos con "${t}". Elige uno de la lista.`)
      await tomarPieza(results[0])
    })

  return { error, porTexto, porProducto: (p: S<'Producto'>) => encolar(() => tomarPieza(p)) }
}

/** Versión en tabla, para el cambio con el cliente. */
export function LineasVenta({ sucursal, lineas, setLineas, fijaPrecio }: {
  sucursal: number
  lineas: Linea[]
  setLineas: (f: (ls: Linea[]) => Linea[]) => void
  fijaPrecio: boolean
}) {
  const [codigo, setCodigo] = useState('')
  const { error, porTexto, porProducto } = useAgregarPieza(sucursal, lineas, (f) => (setCodigo(''), setLineas(f)))

  const editar = (codigo: string, cambio: Partial<Linea>) => setLineas((ls) => ls.map((l) => (l.codigo_unico === codigo ? { ...l, ...cambio } : l)))

  return (
    <div className="pila">
      <div className="formulario">
        <form onSubmit={(e) => (e.preventDefault(), porTexto(codigo))} className="campo">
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
