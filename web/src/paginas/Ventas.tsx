import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { api, fecha, moneda, type S } from '../api'
import { useSesion } from '../auth'
import { Campo, Confirmar, Encabezado, ErrorApi, Estado, Modal, Paginador, Selector, Tabla, useAccion, useCarga, useListado } from '../ui'
import { LineasVenta, lineasParaApi, totalLineas, type Linea } from './LineasVenta'

export function Ventas() {
  const { puede } = useSesion()
  const navegar = useNavigate()
  const [f, setF] = useState({ estado: '', sucursal: undefined as number | undefined, vendedor: undefined as number | undefined, desde: '', hasta: '' })
  const listado = useListado<S<'Venta'>>('/ventas/', f)

  return (
    <>
      <Encabezado titulo="Ventas">
        {puede('vender') && <Link className="btn btn-primario" to="/vender">Nueva venta</Link>}
      </Encabezado>
      <div className="filtros">
        <Selector<S<'Ubicacion'>> ruta="/ubicaciones/?tipo=sucursal" valor={f.sucursal} onCambio={(v) => setF({ ...f, sucursal: v ?? undefined })} texto={(u) => u.nombre} vacio="Todas las sucursales" />
        {puede('usuarios') && (
          <Selector<S<'Usuario'>> ruta="/usuarios/" valor={f.vendedor} onCambio={(v) => setF({ ...f, vendedor: v ?? undefined })} texto={(u) => u.username} vacio="Todos los vendedores" />
        )}
        <select value={f.estado} onChange={(e) => setF({ ...f, estado: e.target.value })}>
          <option value="">Todos los estados</option>
          <option value="completada">Completadas</option>
          <option value="cancelada">Canceladas</option>
        </select>
        <input type="date" value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value })} aria-label="Desde" />
        <input type="date" value={f.hasta} onChange={(e) => setF({ ...f, hasta: e.target.value })} aria-label="Hasta" />
      </div>
      <ErrorApi error={listado.error} />
      <Tabla filas={listado.data?.results} clave={(v) => v.id} cargando={listado.cargando} alClic={(v) => navegar(`/ventas/${v.id}`)} columnas={[
        { titulo: '#', celda: (v) => v.id },
        { titulo: 'Fecha', celda: (v) => fecha(v.fecha_venta) },
        { titulo: 'Sucursal', celda: (v) => v.sucursal_nombre },
        { titulo: 'Vendedor', celda: (v) => v.vendedor_nombre },
        { titulo: 'Piezas', celda: (v) => v.detalles.filter((d) => !d.devuelto_en).length, num: true },
        { titulo: 'Cambios', celda: (v) => v.cambios.length || '', num: true },
        { titulo: 'Total', celda: (v) => moneda(v.total), num: true },
        { titulo: 'Estado', celda: (v) => <Estado valor={v.estado!} /> },
      ]} />
      <Paginador pagina={listado.pagina} total={listado.data?.count ?? 0} setPagina={listado.setPagina} />
    </>
  )
}

function ModalCambio({ venta, onCerrar, onHecho }: { venta: S<'Venta'>; onCerrar: () => void; onHecho: () => void }) {
  const { puede } = useSesion()
  const fijaPrecio = puede('fijarPrecio')
  const vigentes = venta.detalles.filter((d) => !d.devuelto_en)
  const [devueltos, setDevueltos] = useState<string[]>([])
  const [nuevos, setNuevos] = useState<Linea[]>([])
  const [motivo, setMotivo] = useState('')
  const accion = useAccion()

  const valorDevuelto = vigentes.filter((d) => devueltos.includes(d.codigo_unico)).reduce((s, d) => s + Number(d.precio_unitario_aplicado) - Number(d.descuento ?? 0), 0)
  const valorNuevo = totalLineas(nuevos)
  const diferencia = valorNuevo - valorDevuelto

  const enviar = () =>
    accion.ejecutar(async () => {
      await api(`/ventas/${venta.id}/cambiar/`, { body: { devueltos, nuevos: lineasParaApi(nuevos, fijaPrecio), motivo } })
      onHecho()
    })

  return (
    <Modal abierto titulo={`Cambio en la venta #${venta.id}`} onCerrar={onCerrar} ancho={900}>
      <div className="pila">
        <section>
          <h3>1. ¿Qué entrega el cliente?</h3>
          <Tabla filas={vigentes} clave={(d) => d.id} columnas={[
            { titulo: '', ancho: '40px', celda: (d) => (
              <input type="checkbox" aria-label={`Entrega ${d.codigo_unico}`} checked={devueltos.includes(d.codigo_unico)}
                onChange={(e) => setDevueltos((xs) => (e.target.checked ? [...xs, d.codigo_unico] : xs.filter((x) => x !== d.codigo_unico)))} />
            ) },
            { titulo: 'Pieza', celda: (d) => <span className="mono">{d.codigo_unico}</span> },
            { titulo: 'Producto', celda: (d) => d.producto_nombre },
            { titulo: 'Pagó', celda: (d) => moneda(Number(d.precio_unitario_aplicado) - Number(d.descuento ?? 0)), num: true },
          ]} />
        </section>
        <section>
          <h3>2. ¿Qué se lleva a cambio? <span className="tenue" style={{ fontWeight: 400 }}>(de {venta.sucursal_nombre})</span></h3>
          <LineasVenta sucursal={venta.sucursal} lineas={nuevos} setLineas={setNuevos} fijaPrecio={fijaPrecio} />
        </section>
        <Campo etiqueta="Motivo"><input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej.: no lee el disco" /></Campo>
        <dl className="datos tarjeta">
          <div><dt>Entrega</dt><dd>{moneda(valorDevuelto)}</dd></div>
          <div><dt>Se lleva</dt><dd>{moneda(valorNuevo)}</dd></div>
          <div><dt>Paga de diferencia</dt><dd className="kpi-valor" style={{ fontSize: '1.3rem' }}>{moneda(Math.max(0, diferencia))}</dd></div>
        </dl>
        {diferencia < 0 && nuevos.length > 0 && (
          <div className="aviso aviso-error">Lo nuevo vale menos que lo que entrega. No se devuelve dinero: agrega piezas{fijaPrecio ? ' o ajusta el precio' : ''}.</div>
        )}
        <ErrorApi error={accion.error} />
        <div className="pie-formulario">
          <button className="btn" onClick={onCerrar}>Cancelar</button>
          <button className="btn btn-primario" disabled={!devueltos.length || !nuevos.length || diferencia < 0 || accion.enviando} onClick={enviar}>Registrar cambio</button>
        </div>
      </div>
    </Modal>
  )
}

export function Venta() {
  const { id } = useParams()
  const { puede } = useSesion()
  const { data: v, error, recargar } = useCarga<S<'Venta'>>(`/ventas/${id}/`)
  const [cambiando, setCambiando] = useState(false)
  const accion = useAccion()

  if (!v) return <ErrorApi error={error} />
  const anular = () => accion.ejecutar(async () => (await api(`/ventas/${v.id}/anular/`, { method: 'POST' }), recargar()))

  return (
    <>
      <Encabezado titulo={`Venta #${v.id}`} subtitulo={<Link to="/ventas">← Ventas</Link>}>
        {v.estado === 'completada' && puede('vender') && <button className="btn btn-primario" onClick={() => setCambiando(true)}>Registrar cambio</button>}
        {v.estado === 'completada' && puede('anularVentas') && !v.cambios.length && (
          <Confirmar clase="btn btn-peligro" texto="¿Anular esta venta? Las piezas vuelven a estar disponibles." onSi={anular}>Anular venta</Confirmar>
        )}
      </Encabezado>
      <ErrorApi error={accion.error} />
      <div className="pila">
        <dl className="datos tarjeta">
          <div><dt>Fecha</dt><dd>{fecha(v.fecha_venta)}</dd></div>
          <div><dt>Sucursal</dt><dd>{v.sucursal_nombre}</dd></div>
          <div><dt>Vendedor</dt><dd>{v.vendedor_nombre}</dd></div>
          <div><dt>Canal</dt><dd>{v.tipo}</dd></div>
          <div><dt>Estado</dt><dd><Estado valor={v.estado!} /></dd></div>
          <div><dt>Total cobrado</dt><dd className="kpi-valor" style={{ fontSize: '1.3rem' }}>{moneda(v.total)}</dd></div>
        </dl>
        <section>
          <h2 style={{ marginBottom: 8 }}>Piezas</h2>
          <Tabla filas={v.detalles} clave={(d) => d.id} columnas={[
            { titulo: 'Pieza', celda: (d) => <span className="mono">{d.codigo_unico}</span> },
            { titulo: 'Producto', celda: (d) => d.producto_nombre },
            { titulo: 'Precio', celda: (d) => moneda(d.precio_unitario_aplicado), num: true },
            { titulo: 'Descuento', celda: (d) => (Number(d.descuento) ? moneda(d.descuento) : ''), num: true },
            { titulo: 'Situación', celda: (d) => (d.devuelto_en ? <span className="insignia insignia-aviso">entregada en cambio</span> : d.cambio ? <span className="insignia insignia-info">recibida en cambio</span> : <span className="insignia insignia-bien">vigente</span>) },
          ]} />
        </section>
        {v.cambios.length > 0 && (
          <section>
            <h2 style={{ marginBottom: 8 }}>Cambios</h2>
            <Tabla filas={v.cambios} clave={(c) => c.id} columnas={[
              { titulo: 'Fecha', celda: (c) => fecha(c.fecha) },
              { titulo: 'Por', celda: (c) => c.usuario_nombre },
              { titulo: 'Entregó', celda: (c) => c.piezas_devueltas.join(', ') },
              { titulo: 'Se llevó', celda: (c) => c.piezas_nuevas.join(', ') },
              { titulo: 'Motivo', celda: (c) => c.motivo },
              { titulo: 'Diferencia', celda: (c) => moneda(c.diferencia), num: true },
            ]} />
          </section>
        )}
      </div>
      {cambiando && <ModalCambio venta={v} onCerrar={() => setCambiando(false)} onHecho={() => (setCambiando(false), recargar())} />}
    </>
  )
}
