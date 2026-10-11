import { useState, type ReactNode } from 'react'
import { api } from './api'
import { Campo, Confirmar, Encabezado, ErrorApi, Modal, Paginador, Selector, Tabla, invalidarListas, useAccion, useListado, type Columna } from './ui'

type Valor = string | number | boolean | null
type Fila = { id: number } & Record<string, unknown>

export type CampoCrud = {
  nombre: string
  etiqueta: string
  tipo?: 'texto' | 'check' | 'opciones' | 'relacion'
  opciones?: { valor: string; texto: string }[]
  ruta?: string // para 'relacion'
  textoRelacion?: (o: Fila) => string
  requerido?: boolean
  ayuda?: ReactNode
  porDefecto?: Valor
}

/** Listado + alta/edición en modal para catálogos simples. */
export function Crud({ titulo, subtitulo, ruta, columnas, campos, editable, borrable }: {
  titulo: string
  subtitulo?: string
  ruta: string
  columnas: Columna<Fila>[]
  campos: CampoCrud[]
  editable: boolean
  borrable: boolean
}) {
  const listado = useListado<Fila>(ruta, {})
  const [editando, setEditando] = useState<Fila | 'nuevo' | null>(null)
  const [form, setForm] = useState<Record<string, Valor>>({})
  const accion = useAccion()

  const abrir = (fila: Fila | 'nuevo') => {
    setForm(Object.fromEntries(campos.map((c) => [c.nombre, fila === 'nuevo' ? (c.porDefecto ?? (c.tipo === 'check' ? true : null)) : (fila[c.nombre] as Valor)])))
    accion.setError(null)
    setEditando(fila)
  }
  const cerrar = () => setEditando(null)
  const hecho = () => (invalidarListas(), listado.recargar(), cerrar())

  const guardar = (e: React.FormEvent) => {
    e.preventDefault()
    accion.ejecutar(async () => {
      if (editando === 'nuevo') await api(ruta, { body: form })
      else if (editando) await api(`${ruta}${editando.id}/`, { method: 'PATCH', body: form })
      hecho()
    })
  }
  const borrar = () => editando !== 'nuevo' && editando && accion.ejecutar(async () => (await api(`${ruta}${editando.id}/`, { method: 'DELETE' }), hecho()))

  const set = (nombre: string, valor: Valor) => setForm((f) => ({ ...f, [nombre]: valor }))

  return (
    <>
      <Encabezado titulo={titulo} subtitulo={subtitulo}>
        {editable && <button className="btn btn-primario" onClick={() => abrir('nuevo')}>Nuevo</button>}
      </Encabezado>
      <ErrorApi error={listado.error} />
      <Tabla filas={listado.data?.results} columnas={columnas} clave={(f) => f.id} alClic={editable ? abrir : undefined} cargando={listado.cargando} />
      <Paginador pagina={listado.pagina} total={listado.data?.count ?? 0} setPagina={listado.setPagina} />

      <Modal abierto={editando !== null} titulo={editando === 'nuevo' ? `Nuevo: ${titulo.toLowerCase()}` : 'Editar'} onCerrar={cerrar}>
        <form className="formulario" onSubmit={guardar}>
          {campos.map((c) => (
            <Campo key={c.nombre} etiqueta={c.tipo === 'check' ? '' : c.etiqueta} ayuda={c.ayuda} ancho="completo">
              {c.tipo === 'check' ? (
                <span className="check"><input type="checkbox" checked={Boolean(form[c.nombre])} onChange={(e) => set(c.nombre, e.target.checked)} /> {c.etiqueta}</span>
              ) : c.tipo === 'opciones' ? (
                <select required={c.requerido} value={(form[c.nombre] as string) ?? ''} onChange={(e) => set(c.nombre, e.target.value)}>
                  <option value="">Selecciona…</option>
                  {c.opciones!.map((o) => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
                </select>
              ) : c.tipo === 'relacion' ? (
                <Selector<Fila>
                  ruta={c.ruta!}
                  valor={form[c.nombre] as number | null}
                  onCambio={(v) => set(c.nombre, v)}
                  texto={c.textoRelacion ?? ((o) => String(o.nombre))}
                  vacio="— Ninguno —"
                  filtrar={(o) => editando === 'nuevo' || o.id !== editando?.id}
                />
              ) : (
                <input required={c.requerido} value={(form[c.nombre] as string) ?? ''} onChange={(e) => set(c.nombre, e.target.value)} />
              )}
            </Campo>
          ))}
          <div className="campo-completo"><ErrorApi error={accion.error} /></div>
          <div className="pie-formulario">
            {borrable && editando !== 'nuevo' && <Confirmar clase="btn btn-peligro" texto="¿Eliminar este registro?" onSi={borrar}>Eliminar</Confirmar>}
            <span style={{ flex: 1 }} />
            <button type="button" className="btn" onClick={cerrar}>Cancelar</button>
            <button className="btn btn-primario" disabled={accion.enviando}>{accion.enviando ? 'Guardando…' : 'Guardar'}</button>
          </div>
        </form>
      </Modal>
    </>
  )
}
