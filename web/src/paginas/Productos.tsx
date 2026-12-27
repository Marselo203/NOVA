import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { admiteSegundaMano, api, bs, fecha, media, moneda, qs, usd, type S } from '../api'
import { useSesion } from '../auth'
import { Campo, Confirmar, Encabezado, ErrorApi, Estado, Miniatura, Modal, Paginador, Selector, Tabla, invalidarListas, useAccion, useCarga, useLista, useListado } from '../ui'

type Producto = S<'Producto'> & { precio_compra_referencia?: string | null }

/** "Padre › Hija" para mostrar categorías con su jerarquía. */
function useNombresCategoria() {
  const categorias = useLista<S<'Categoria'>>('/categorias/')
  const porId = new Map(categorias.map((c) => [c.id, c]))
  const nombre = (id: number | null | undefined): string => {
    const c = id ? porId.get(id) : undefined
    if (!c) return ''
    return c.padre ? `${nombre(c.padre)} › ${c.nombre}` : c.nombre
  }
  return { categorias, nombre }
}

function useNombresTipo() {
  const tipos = useLista<S<'TipoProducto'>>('/tipos/')
  return { tipos, nombre: (id: number) => tipos.find((t) => t.id === id)?.nombre ?? '' }
}

export function Productos() {
  const { puede } = useSesion()
  const navegar = useNavigate()
  const [params] = useSearchParams()
  const [f, setF] = useState({ q: '', tipo: '', categoria: undefined as number | undefined, activo: 'true', agotado: params.get('agotado') === 'true' || undefined,
    plataforma: '', genero: '', precio_min: '', precio_max: '', orden: '' })
  const plataformas = useLista<S<'Plataforma'>>('/plataformas/')
  const listado = useListado<Producto>('/productos/', f)
  const { tipos } = useNombresTipo()
  const { nombre: nombreCategoria } = useNombresCategoria()
  // Primero las sucursales, después los almacenes.
  const ubicaciones = [...useLista<S<'Ubicacion'>>('/ubicaciones/?activo=true')].sort((a, b) => b.tipo.localeCompare(a.tipo))
  const enUbicacion = (p: Producto, u: S<'Ubicacion'>) => p.stock_ubicaciones.find((s) => s.ubicacion === u.id)?.stock || <span className="agotado">Agotado</span>
  const [nuevo, setNuevo] = useState(false)

  return (
    <>
      <Encabezado titulo="Productos">
        {puede('editarCatalogo') && <button className="btn btn-primario" onClick={() => setNuevo(true)}>Nuevo producto</button>}
      </Encabezado>
      <div className="filtros">
        <input type="search" placeholder="Buscar por nombre, SKU, marca…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <select value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value, genero: '' })}>
          <option value="">Todos los rubros</option>
          {tipos.map((t) => <option key={t.id} value={t.codigo}>{t.nombre}</option>)}
        </select>
        <Selector<S<'Categoria'>> ruta="/categorias/" valor={f.categoria} onCambio={(v) => setF({ ...f, categoria: v ?? undefined })} texto={(c) => nombreCategoria(c.id)} vacio="Todas las categorías" />
        <select value={f.plataforma} onChange={(e) => setF({ ...f, plataforma: e.target.value })}>
          <option value="">Todas las plataformas</option>
          {plataformas.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </select>
        {f.tipo === 'videojuego' && <input type="search" placeholder="Género (RPG, Lucha…)" value={f.genero} onChange={(e) => setF({ ...f, genero: e.target.value })} />}
        <input type="number" min="0" placeholder="Precio desde" value={f.precio_min} onChange={(e) => setF({ ...f, precio_min: e.target.value })} />
        <input type="number" min="0" placeholder="Precio hasta" value={f.precio_max} onChange={(e) => setF({ ...f, precio_max: e.target.value })} />
        <select value={f.orden} onChange={(e) => setF({ ...f, orden: e.target.value })}>
          <option value="">Ordenar por nombre</option>
          <option value="precio">Más económicos primero</option>
          <option value="-precio">Más caros primero</option>
        </select>
        <select value={f.activo} onChange={(e) => setF({ ...f, activo: e.target.value })}>
          <option value="true">Activos</option>
          <option value="false">Inactivos</option>
          <option value="">Todos</option>
        </select>
        <label className="check"><input type="checkbox" checked={Boolean(f.agotado)} onChange={(e) => setF({ ...f, agotado: e.target.checked || undefined })} />Solo agotados en alguna sucursal</label>
      </div>
      <ErrorApi error={listado.error} />
      <Tabla filas={listado.data?.results} clave={(p) => p.id} cargando={listado.cargando} alClic={(p) => navegar(`/productos/${p.id}`)} columnas={[
        { titulo: 'Producto', celda: (p) => (
          <span className="producto"><Miniatura producto={p} tam={44} /><span><strong>{p.nombre}</strong><span className="tenue">{[p.marca, p.codigo_sku].filter(Boolean).join(', ')}</span></span></span>
        ) },
        { titulo: 'Precio', celda: (p) => bs(p.precio_unitario), num: true },
        { titulo: 'Segunda mano', celda: (p) => (p.precio_segunda_mano ? bs(p.precio_segunda_mano) : '—'), num: true },
        ...(puede('verPrecioMayor') ? [{ titulo: 'Por mayor', celda: (p: Producto) => (p.precio_mayor ? bs(p.precio_mayor) : '—'), num: true }] : []),
        ...(puede('verCostos') ? [{ titulo: 'Costo', celda: (p: Producto) => (p.precio_compra_referencia ? <>{bs(p.precio_compra_referencia)}{p.precio_compra_usd && <div className="tenue">{usd(p.precio_compra_usd)}</div>}</> : '—'), num: true }] : []),
        ...ubicaciones.map((u) => ({ titulo: u.nombre, celda: (p: Producto) => enUbicacion(p, u), num: true })),
        { titulo: 'Total', celda: (p) => p.stock, num: true },
      ]} />
      <Paginador pagina={listado.pagina} total={listado.data?.count ?? 0} setPagina={listado.setPagina} />
      {nuevo && <FormProducto onCerrar={() => setNuevo(false)} onGuardado={(p) => navegar(`/productos/${p.id}`)} />}
    </>
  )
}

type FormDatos = {
  tipo: number | null; categoria: number | null; codigo_sku: string; nombre: string; marca: string; modelo: string; descripcion: string
  precio_unitario: string; precio_mayor: string; precio_segunda_mano: string; plataformas: number[]; activo: boolean; contenido: string
  genero: string; jugadores_loc: string; trama: string; almacenamiento: string; cant_controles: string
}

function FormProducto({ producto, onCerrar, onGuardado }: { producto?: Producto; onCerrar: () => void; onGuardado: (p: Producto) => void }) {
  const { puede } = useSesion()
  const { tipos } = useNombresTipo()
  const { categorias, nombre: nombreCategoria } = useNombresCategoria()
  const plataformas = useLista<S<'Plataforma'>>('/plataformas/')
  const contenido = producto?.contenido as { items?: string[] } | null | undefined
  const [d, setD] = useState<FormDatos>({
    tipo: producto?.tipo ?? null, categoria: producto?.categoria ?? null, codigo_sku: producto?.codigo_sku ?? '', nombre: producto?.nombre ?? '',
    marca: producto?.marca ?? '', modelo: producto?.modelo ?? '', descripcion: producto?.descripcion ?? '',
    precio_unitario: producto?.precio_unitario ?? '', precio_mayor: producto?.precio_mayor ?? '', precio_segunda_mano: producto?.precio_segunda_mano ?? '', plataformas: producto?.plataformas ?? [],
    activo: producto?.activo ?? true, contenido: contenido?.items?.join(', ') ?? '',
    genero: producto?.videojuego?.genero ?? '', jugadores_loc: String(producto?.videojuego?.jugadores_loc ?? ''), trama: producto?.videojuego?.trama ?? '',
    almacenamiento: producto?.consola?.almacenamiento ?? '', cant_controles: String(producto?.consola?.cant_controles ?? ''),
  })
  const accion = useAccion()
  const set = <K extends keyof FormDatos>(k: K, v: FormDatos[K]) => setD((x) => ({ ...x, [k]: v }))
  const codigoTipo = tipos.find((t) => t.id === d.tipo)?.codigo

  const guardar = (e: React.FormEvent) => {
    e.preventDefault()
    const cuerpo = {
      tipo: d.tipo, categoria: d.categoria, codigo_sku: d.codigo_sku, nombre: d.nombre, marca: d.marca, modelo: d.modelo, descripcion: d.descripcion,
      precio_unitario: d.precio_unitario, ...(puede('precioMayor') ? { precio_mayor: d.precio_mayor || null } : {}),
      precio_segunda_mano: (admiteSegundaMano(codigoTipo) && d.precio_segunda_mano) || null, plataformas: d.plataformas, activo: d.activo,
      contenido: d.contenido.trim() ? { items: d.contenido.split(',').map((s) => s.trim()).filter(Boolean) } : null,
      // Los atributos del rubro se mandan siempre: null borra los de un rubro anterior.
      videojuego: codigoTipo === 'videojuego' ? { genero: d.genero, jugadores_loc: d.jugadores_loc ? Number(d.jugadores_loc) : null, trama: d.trama } : null,
      consola: codigoTipo === 'consola' ? { almacenamiento: d.almacenamiento, cant_controles: d.cant_controles ? Number(d.cant_controles) : null } : null,
    }
    accion.ejecutar(async () => {
      const p = await api<Producto>(producto ? `/productos/${producto.id}/` : '/productos/', { method: producto ? 'PATCH' : 'POST', body: cuerpo })
      invalidarListas()
      onGuardado(p)
    })
  }

  return (
    <Modal abierto titulo={producto ? `Editar ${producto.nombre}` : 'Nuevo producto'} onCerrar={onCerrar} ancho={760}>
      <form className="formulario" onSubmit={guardar}>
        <Campo etiqueta="Rubro">
          <select required value={d.tipo ?? ''} onChange={(e) => set('tipo', Number(e.target.value) || null)}>
            <option value="">Selecciona…</option>
            {tipos.filter((t) => t.activo || t.id === d.tipo).map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
          </select>
        </Campo>
        <Campo etiqueta="Categoría">
          <select value={d.categoria ?? ''} onChange={(e) => set('categoria', Number(e.target.value) || null)}>
            <option value="">— Sin categoría —</option>
            {categorias.map((c) => <option key={c.id} value={c.id}>{nombreCategoria(c.id)}</option>)}
          </select>
        </Campo>
        <Campo etiqueta="SKU"><input required value={d.codigo_sku} onChange={(e) => set('codigo_sku', e.target.value.toUpperCase())} placeholder="VJ-ZELDA-TOTK" /></Campo>
        <Campo etiqueta="Nombre" ancho="completo"><input required value={d.nombre} onChange={(e) => set('nombre', e.target.value)} /></Campo>
        <Campo etiqueta="Marca"><input value={d.marca} onChange={(e) => set('marca', e.target.value)} /></Campo>
        <Campo etiqueta="Modelo"><input value={d.modelo} onChange={(e) => set('modelo', e.target.value)} /></Campo>
        <Campo etiqueta="Precio de venta"><input required type="number" min="0" step="0.01" value={d.precio_unitario} onChange={(e) => set('precio_unitario', e.target.value)} /></Campo>
        {admiteSegundaMano(codigoTipo) && <Campo etiqueta="Precio de segunda mano" ayuda="Vacío = las usadas se venden al precio normal."><input type="number" min="0" step="0.01" value={d.precio_segunda_mano} onChange={(e) => set('precio_segunda_mano', e.target.value)} /></Campo>}
        {puede('precioMayor') && <Campo etiqueta="Precio por mayor"><input type="number" min="0" step="0.01" value={d.precio_mayor} onChange={(e) => set('precio_mayor', e.target.value)} /></Campo>}
        <Campo etiqueta="Descripción" ancho="completo"><textarea value={d.descripcion} onChange={(e) => set('descripcion', e.target.value)} /></Campo>
        <Campo etiqueta="Contenido de la caja" ayuda="Separado por comas" ancho="completo"><input value={d.contenido} onChange={(e) => set('contenido', e.target.value)} placeholder="Consola, mando, cable HDMI" /></Campo>
        <Campo etiqueta="Plataformas compatibles" ancho="completo">
          <div className="fila">
            {plataformas.map((p) => (
              <span key={p.id} className="check">
                <input type="checkbox" checked={d.plataformas.includes(p.id)} onChange={(e) => set('plataformas', e.target.checked ? [...d.plataformas, p.id] : d.plataformas.filter((x) => x !== p.id))} />
                {p.nombre}
              </span>
            ))}
            {!plataformas.length && <span className="tenue">No hay plataformas cargadas.</span>}
          </div>
        </Campo>
        {codigoTipo === 'videojuego' && (
          <>
            <Campo etiqueta="Género"><input value={d.genero} onChange={(e) => set('genero', e.target.value)} /></Campo>
            <Campo etiqueta="Jugadores en local"><input type="number" min="1" value={d.jugadores_loc} onChange={(e) => set('jugadores_loc', e.target.value)} /></Campo>
            <Campo etiqueta="Trama" ancho="completo"><textarea value={d.trama} onChange={(e) => set('trama', e.target.value)} /></Campo>
          </>
        )}
        {codigoTipo === 'consola' && (
          <>
            <Campo etiqueta="Almacenamiento"><input value={d.almacenamiento} onChange={(e) => set('almacenamiento', e.target.value)} placeholder="1TB SSD" /></Campo>
            <Campo etiqueta="Controles incluidos"><input type="number" min="0" value={d.cant_controles} onChange={(e) => set('cant_controles', e.target.value)} /></Campo>
          </>
        )}
        <Campo etiqueta="" ancho="completo"><span className="check"><input type="checkbox" checked={d.activo} onChange={(e) => set('activo', e.target.checked)} /> Activo (a la venta)</span></Campo>
        <div className="campo-completo"><ErrorApi error={accion.error} /></div>
        <div className="pie-formulario">
          <button type="button" className="btn" onClick={onCerrar}>Cancelar</button>
          <button className="btn btn-primario" disabled={accion.enviando}>{accion.enviando ? 'Guardando…' : 'Guardar'}</button>
        </div>
      </form>
    </Modal>
  )
}

const MAX_FOTOS = 3

/** Recorta y reduce la foto en el navegador: del celular sube ~200 KB en vez de varios MB. El servidor igual la valida y la procesa. */
async function reducir(archivo: File, lado = 1000): Promise<Blob> {
  try {
    const img = await createImageBitmap(archivo)  // respeta la orientación EXIF
    const corte = Math.min(img.width, img.height)
    const final = Math.min(corte, lado)
    const lienzo = document.createElement('canvas')
    lienzo.width = lienzo.height = final
    lienzo.getContext('2d')!.drawImage(img, (img.width - corte) / 2, (img.height - corte) / 2, corte, corte, 0, 0, final, final)
    return await new Promise<Blob>((ok, mal) => lienzo.toBlob((b) => (b ? ok(b) : mal()), 'image/jpeg', 0.9))
  } catch {
    return archivo  // formato que el navegador no abre (p. ej. HEIC): el servidor decide
  }
}

/** Hasta 3 fotos; el servidor las recorta en 1:1. La primera es la principal. */
function FotosProducto({ producto, editable, onCambio }: { producto: Producto; editable: boolean; onCambio: () => void }) {
  const accion = useAccion()
  const fotos = producto.fotos ?? []
  const subir = (archivo: File | undefined) => {
    if (!archivo) return
    accion.ejecutar(async () => {
      const datos = new FormData()
      datos.append('imagen', await reducir(archivo), 'foto.jpg')
      await api(`/productos/${producto.id}/fotos/`, { body: datos })
      onCambio()
    })
  }
  const borrar = (id: number) => accion.ejecutar(async () => (await api(`/productos/${producto.id}/fotos/${id}/`, { method: 'DELETE' }), onCambio()))
  const principal = (id: number) => accion.ejecutar(async () => (await api(`/productos/${producto.id}/fotos/${id}/principal/`, { method: 'POST' }), onCambio()))

  if (!editable && !fotos.length) return null
  return (
    <section className="tarjeta">
      <div className="fila separar" style={{ marginBottom: 12 }}>
        <h2>Fotos <span className="tenue" style={{ fontWeight: 400, fontSize: '0.85rem' }}>{fotos.length} de {MAX_FOTOS}</span></h2>
        {editable && <span className="tenue" style={{ fontSize: '0.8rem' }}>Cualquier foto sirve: se recorta al centro en formato cuadrado.</span>}
      </div>
      <div className="fotos">
        {fotos.map((f) => (
          <figure key={f.id} className="foto">
            <img src={media(f.url_miniatura)} alt={`${producto.nombre}, foto ${f.orden + 1}`} />
            {f.orden === 0 && <span className="insignia insignia-info foto-insignia">principal</span>}
            {editable && (
              <figcaption className="foto-acciones">
                {f.orden !== 0 && <button className="btn btn-chico" disabled={accion.enviando} onClick={() => principal(f.id)}>Hacer principal</button>}
                <Confirmar clase="btn btn-chico btn-peligro" texto="¿Eliminar esta foto?" onSi={() => borrar(f.id)}>Eliminar</Confirmar>
              </figcaption>
            )}
          </figure>
        ))}
        {editable && fotos.length < MAX_FOTOS && (
          <label className="foto foto-agregar" aria-busy={accion.enviando}>
            <input type="file" accept="image/*" hidden disabled={accion.enviando} onChange={(e) => (subir(e.target.files?.[0]), (e.target.value = ''))} />
            <span>{accion.enviando ? 'Subiendo…' : '+ Agregar foto'}</span>
          </label>
        )}
      </div>
      <ErrorApi error={accion.error} />
    </section>
  )
}

export function ProductoDetalle() {
  const { id } = useParams()
  const { puede } = useSesion()
  const { data: p, error, recargar } = useCarga<Producto>(`/productos/${id}/`)
  const stock = useCarga<S<'StockUbicacion'>[]>(`/productos/${id}/stock/`)
  const historial = useCarga<{ results: S<'HistorialPrecio'>[] }>(puede('historialPrecios') ? `/historial-precios/${qs({ producto: id })}` : null)
  const [editando, setEditando] = useState(false)
  const [estado, setEstado] = useState('disponible')
  const piezas = useListado<S<'Item'>>('/inventario/', { producto: id, estado })
  const { nombre: nombreTipo } = useNombresTipo()
  const { nombre: nombreCategoria } = useNombresCategoria()
  const plataformas = useLista<S<'Plataforma'>>('/plataformas/')

  if (!p) return <ErrorApi error={error} />
  return (
    <>
      <Encabezado titulo={p.nombre} subtitulo={<><Link to="/productos">← Productos</Link> · <span className="mono">{p.codigo_sku}</span></>}>
        {!p.activo && <Estado valor="inactivo" />}
        {puede('editarCatalogo') && <button className="btn btn-primario" onClick={() => setEditando(true)}>Editar</button>}
      </Encabezado>
      <div className="pila">
        <dl className="datos tarjeta">
          <div><dt>Rubro</dt><dd>{nombreTipo(p.tipo)}</dd></div>
          <div><dt>Categoría</dt><dd>{nombreCategoria(p.categoria) || '—'}</dd></div>
          <div><dt>Marca / modelo</dt><dd>{[p.marca, p.modelo].filter(Boolean).join(' · ') || '—'}</dd></div>
          <div><dt>Precio de venta</dt><dd>{moneda(p.precio_unitario)}</dd></div>
          {admiteSegundaMano(p.rubro) && <div><dt>Precio de segunda mano</dt><dd>{moneda(p.precio_segunda_mano)}</dd></div>}
          {puede('verPrecioMayor') && <div><dt>Precio por mayor</dt><dd>{moneda(p.precio_mayor)}</dd></div>}
          {puede('verCostos') && <div><dt>Último costo de compra</dt><dd>{p.precio_compra_usd && `${usd(p.precio_compra_usd)} = `}{moneda(p.precio_compra_referencia)}</dd></div>}
          <div><dt>Plataformas</dt><dd>{p.plataformas?.map((x) => plataformas.find((pl) => pl.id === x)?.nombre).join(', ') || '—'}</dd></div>
          {p.videojuego && <div><dt>Género · jugadores</dt><dd>{p.videojuego.genero || '—'} · {p.videojuego.jugadores_loc ?? '—'}</dd></div>}
          {p.consola && <div><dt>Almacenamiento · controles</dt><dd>{p.consola.almacenamiento || '—'} · {p.consola.cant_controles ?? '—'}</dd></div>}
          {(p.contenido as { items?: string[] } | null)?.items && <div><dt>Contenido</dt><dd>{(p.contenido as { items: string[] }).items.join(', ')}</dd></div>}
        </dl>
        <FotosProducto producto={p} editable={puede('editarCatalogo')} onCambio={recargar} />
        {p.descripcion && <p className="tarjeta" style={{ margin: 0 }}>{p.descripcion}</p>}
        {p.videojuego?.trama && <p className="tarjeta" style={{ margin: 0 }}><strong>Trama: </strong>{p.videojuego.trama}</p>}

        <div className="rejilla rejilla-2">
          <section>
            <h2 style={{ marginBottom: 8 }}>Stock disponible por ubicación</h2>
            <Tabla filas={stock.data ?? undefined} clave={(s) => s.ubicacion} vacio="Sin stock disponible." columnas={[
              { titulo: 'Ubicación', celda: (s) => s.ubicacion__nombre },
              { titulo: 'Tipo', celda: (s) => s.ubicacion__tipo },
              { titulo: 'Piezas', celda: (s) => s.stock, num: true },
            ]} />
          </section>
          {historial.data && (
            <section>
              <h2 style={{ marginBottom: 8 }}>Historial de precios</h2>
              <Tabla filas={historial.data.results} clave={(h) => h.id} columnas={[
                { titulo: 'Fecha', celda: (h) => fecha(h.fecha) },
                { titulo: 'Precio', celda: (h) => <>{h.precio_unitario_anterior && <span className="tenue">{moneda(h.precio_unitario_anterior)} → </span>}{moneda(h.precio_unitario)}</>, num: true },
                ...(puede('verPrecioMayor') ? [{ titulo: 'Mayor', celda: (h: S<'HistorialPrecio'>) => moneda(h.precio_mayor), num: true }] : []),
                { titulo: 'Por', celda: (h) => h.usuario_nombre },
              ]} />
            </section>
          )}
        </div>

        <section>
          <div className="fila separar" style={{ marginBottom: 8 }}>
            <h2>Piezas</h2>
            <select style={{ width: 'auto' }} value={estado} onChange={(e) => setEstado(e.target.value)} aria-label="Estado de las piezas">
              <option value="">Todas</option>
              {['disponible', 'reservado', 'defectuoso', 'devuelto', 'vendido', 'devuelto_proveedor'].map((e) => <option key={e} value={e}>{e}</option>)}
            </select>
          </div>
          <TablaPiezas filas={piezas.data?.results} cargando={piezas.cargando} />
          <Paginador pagina={piezas.pagina} total={piezas.data?.count ?? 0} setPagina={piezas.setPagina} />
        </section>
      </div>
      {editando && <FormProducto producto={p} onCerrar={() => setEditando(false)} onGuardado={() => (setEditando(false), recargar(), historial.recargar())} />}
    </>
  )
}

export function TablaPiezas({ filas, cargando, alClic, conProducto }: { filas: S<'Item'>[] | undefined; cargando?: boolean; alClic?: (i: S<'Item'>) => void; conProducto?: boolean }) {
  return (
    <Tabla filas={filas} clave={(i) => i.id} cargando={cargando} alClic={alClic} columnas={[
      { titulo: 'Código', celda: (i) => <span className="mono">{i.codigo_unico}</span> },
      ...(conProducto ? [{ titulo: 'Producto', celda: (i: S<'Item'>) => <Link to={`/productos/${i.producto}`} onClick={(e) => e.stopPropagation()}>{i.producto_nombre}</Link> }] : []),
      { titulo: 'Ubicación', celda: (i) => i.ubicacion_nombre },
      { titulo: 'Estado', celda: (i) => <Estado valor={i.estado!} /> },
      { titulo: 'Usado', celda: (i) => (i.segunda_mano ? 'Sí' : '') },
      { titulo: 'N.º serie', celda: (i) => i.num_serie_fabricante },
      { titulo: 'Ingreso', celda: (i) => fecha(i.fecha_entrada) },
      { titulo: 'Notas', celda: (i) => i.notas },
    ]} />
  )
}
