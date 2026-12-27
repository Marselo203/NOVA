# API de CITRIC: guía de integración

Para conectar otra plataforma (tienda, app móvil, ERP, automatización) con el catálogo, el inventario, las compras y las ventas de CITRIC.

| | |
|---|---|
| URL base | `https://api-production-5a4c4ab7.up.railway.app/api` |
| Documentación interactiva | [`/api/docs/`](https://api-production-5a4c4ab7.up.railway.app/api/docs/) |
| Especificación OpenAPI 3 | [`openapi.json`](openapi.json), o siempre al día en `/api/schema/?format=json` |
| Formato | JSON. Solo la subida de fotos usa `multipart/form-data` |
| Moneda y hora | Bolivianos (Bs), hora de Bolivia (`-04:00`) |

`openapi.json` se puede importar en Postman, Insomnia o un generador de clientes. Ahí están todos los campos; esta guía explica cómo usarlos.

## 1. Elige cómo conectarte

| Quieres… | Usa | Credenciales |
|---|---|---|
| Mostrar el catálogo a clientes | `/tienda/…` | Ninguna |
| Vender, o consultar precios y stock exacto | `/productos/`, `/inventario/`, `/ventas/` | Usuario con rol `vendedor` |
| Administrar productos, proveedores y compras | Además `/compras/`, `/proveedores/` | Usuario con rol `jefe_ventas` |
| Traspasos, usuarios, anular ventas, precio por mayor | Todo | Usuario con rol `admin` |

**Recomendaciones**

- Crea un usuario solo para la integración (Panel → Configuración → Usuarios), con el menor rol que alcance. Así queda registrado qué hizo, y se puede desactivar sin afectar a nadie.
- Guarda su contraseña en el servidor de la otra plataforma, nunca en el código que llega al navegador o a la app.
- Si la otra plataforma llama a la API **desde el navegador**, agrega su dominio a `CORS_ALLOWED_ORIGINS` en el servicio `api` de Railway, separado por comas. De servidor a servidor no hace falta.

## 2. Autenticación

```http
POST /api/auth/token/
Content-Type: application/json

{ "username": "integracion", "password": "…" }
```

```json
{ "access": "eyJ…", "refresh": "eyJ…" }
```

Envía el `access` en cada petición: `Authorization: Bearer eyJ…`

| Token | Dura | Al vencer |
|---|---|---|
| `access` | 15 minutos | `POST /auth/token/refresh/` con `{"refresh": "…"}` devuelve otro `access` |
| `refresh` | 7 días | Vuelve a iniciar sesión |

`GET /auth/yo/` dice quién eres: `{"id": 2, "username": "jefe", "roles": ["jefe_ventas"]}`.

```js
// Servidor (Node 18+). Renueva la sesión sola si el token venció.
const BASE = 'https://api-production-5a4c4ab7.up.railway.app/api'
let access

async function entrar() {
  const r = await fetch(`${BASE}/auth/token/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: process.env.CITRIC_USUARIO, password: process.env.CITRIC_CLAVE }),
  })
  if (!r.ok) throw new Error(`Inicio de sesión: ${r.status}`)
  access = (await r.json()).access
}

export async function citric(ruta, { method = 'GET', body } = {}, reintento = true) {
  if (!access) await entrar()
  const r = await fetch(BASE + ruta, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${access}` },
    body: body && JSON.stringify(body),
  })
  if (r.status === 401 && reintento) {
    access = null
    return citric(ruta, { method, body }, false)
  }
  const datos = r.status === 204 ? null : await r.json()
  if (!r.ok) throw Object.assign(new Error(`CITRIC ${r.status}`), { status: r.status, datos })
  return datos
}
```

## 3. Convenciones

- **Barra final:** todas las rutas terminan en `/`.
- **Dinero:** llega como texto con dos decimales (`"450.00"`). No lo sumes como número flotante.
- **Fechas:** ISO 8601. Los filtros `desde` y `hasta` usan `AAAA-MM-DD` e incluyen ambos días.
- **Paginación:** 50 por página; `?page=2` y `?page_size=` hasta 1000. La respuesta es `{"count", "next", "previous", "results"}`. Para traer todo, sigue `next` hasta que sea `null`.
- **Booleanos en la URL:** `true` o `false`.
- **Editar:** usa `PATCH` y envía solo lo que cambia.
- **Fotos:** `url` es relativa (`/media/…`). Antepón el dominio de la API, sin `/api`. Cada archivo tiene nombre único y no cambia nunca: se puede guardar en caché para siempre (la API lo indica con `Cache-Control: immutable`).
- **Compresión:** envía `Accept-Encoding: gzip` (los navegadores y casi todas las librerías lo hacen solos); el JSON llega unas 4 veces más liviano.

### Errores

| Código | Significa | Qué hacer |
|---|---|---|
| `400` | Datos inválidos | Mostrar el mensaje; no reintentar igual |
| `401` | Sin sesión o vencida | Renovar y reintentar una vez |
| `403` | El rol no alcanza | Usar un usuario con otro rol |
| `404` | No existe | |
| `409` | El estado actual no lo permite | Leer `detail` |
| `5xx` | Falla del servidor | Reintentar más tarde las lecturas; para escrituras, ver [reintentos](#8-límites-y-reintentos) |

Los `400` indican el campo, y en las ventas, la pieza:

```json
{ "sucursal": ["Este campo es requerido."] }
{ "items": { "VJ-FC25-PS5-0011": "No está disponible (estado: vendido)." } }
```

Los demás traen `{"detail": "…"}`.

## 4. Conceptos clave

- **Producto y pieza son cosas distintas.** El producto es la ficha («EA Sports FC 25»). La pieza es cada unidad física, con código propio (`VJ-FC25-PS5-0011`), ubicación y estado. **Se venden piezas, no cantidades.**
- **El stock no se edita.** Sale de contar las piezas `disponible`. Entran con una compra y salen con una venta.
- **Ubicaciones:** la `sucursal` vende; el `almacen` solo guarda. Se mueve de una a otra con un traspaso.
- **Estados de una pieza:** `disponible`, `vendido`, `reservado`, `defectuoso`, `devuelto`, `devuelto_proveedor`.
- **Segunda mano:** solo videojuegos y consolas. Es una marca de la pieza, no otro producto.

| Precio | Campo | Quién lo recibe |
|---|---|---|
| Unitario | `precio_unitario` | Todos, también la tienda pública |
| Segunda mano | `precio_segunda_mano` (`null` = sin precio propio) | Todos, también la tienda pública |
| Por mayor | `precio_mayor` | `admin` y `jefe_ventas`; solo el `admin` lo cambia |
| Costo | `precio_compra_referencia` (Bs) y `precio_compra_usd` | `jefe_ventas` y `admin` |

Si tu rol no puede ver un campo, **no viene en la respuesta**. No asumas que siempre existe.

## 5. Tienda pública (sin credenciales)

### `GET /tienda/productos/`

Productos activos, del más nuevo al más antiguo. No tiene filtros: trae todo y filtra en tu lado.

La respuesta se guarda 1 minuto en el servidor y en el navegador (`Cache-Control: max-age=60`): un cambio de precio o stock puede tardar hasta un minuto en verse aquí.

```json
{
  "count": 10, "next": null, "previous": null,
  "results": [{
    "id": 1,
    "codigo_sku": "VJ-ZELDA-TOTK",
    "nombre": "The Legend of Zelda: Tears of the Kingdom",
    "marca": "Nintendo", "modelo": "", "descripcion": "",
    "precio_unitario": "450.00",
    "precio_segunda_mano": "300.00",
    "rubro": "videojuego", "rubro_nombre": "Videojuego",
    "plataformas": ["Nintendo Switch"],
    "videojuego": { "trama": "Link explora las islas del cielo de Hyrule.", "jugadores_loc": 1, "genero": "Aventura" },
    "consola": null,
    "fotos": [],
    "incluye": [],
    "disponibilidad": [
      { "sucursal": 2, "segunda_mano": false },
      { "sucursal": 2, "segunda_mano": true }
    ]
  }]
}
```

- `disponibilidad` dice **dónde hay al menos una pieza**, no cuántas. Vacía = agotado.
- `fotos` trae hasta 3: `{"id", "orden", "url", "url_miniatura"}`. La de `orden` 0 es la principal. Usa `url_miniatura` (480 px, ~30 KB) en listas y tarjetas, y `url` (1000 px) solo en la vista ampliada.
- Si hay una pieza usada y `precio_segunda_mano` es `null`, muestra «Precio a confirmar».

### `GET /tienda/sucursales/`

```json
{ "id": 2, "nombre": "Sucursal Centro", "direccion": "Av. Principal 123", "horario": "" }
```

## 6. Flujos principales

### Vender

1. **Busca una pieza disponible** en la sucursal que vende:

   ```http
   GET /api/inventario/?producto=2&ubicacion=2&estado=disponible&segunda_mano=false
   ```

2. **Registra la venta** con su `codigo_unico`:

   ```http
   POST /api/ventas/

   { "sucursal": 2, "tipo": "online", "items": [{ "codigo_unico": "VJ-FC25-PS5-0011", "descuento": "20.00" }] }
   ```

   ```json
   {
     "id": 11, "total": "360.00", "estado": "completada", "tipo": "online",
     "sucursal": 2, "sucursal_nombre": "Sucursal Centro", "vendedor": 3, "vendedor_nombre": "vendedor1",
     "fecha_venta": "2026-12-08T14:28:21.825949-04:00",
     "detalles": [{ "codigo_unico": "VJ-FC25-PS5-0011", "producto_nombre": "EA Sports FC 25", "precio_unitario_aplicado": "380.00", "descuento": "20.00" }],
     "cambios": []
   }
   ```

   *(Respuesta resumida.)*

- `tipo` es `tienda` u `online`.
- El precio lo pone el servidor según la pieza sea nueva o usada. Solo `jefe_ventas` y `admin` pueden enviar `precio_unitario_aplicado`.
- El vendedor es el usuario del token.
- Se registra todo o nada: si una pieza falla, no se vende ninguna.
- Si entre los pasos 1 y 2 otra caja vendió la pieza, recibes `400`. Busca otra y reintenta.

**Cambio con el cliente:** entrega piezas de esa venta y se lleva otras. Nunca se devuelve dinero: lo nuevo debe valer igual o más.

```http
POST /api/ventas/11/cambiar/

{ "devueltos": ["VJ-FC25-PS5-0011"], "nuevos": [{ "codigo_unico": "VJ-FC25-PS5-0010" }], "motivo": "No lee el disco" }
```

La respuesta trae `diferencia`, lo que paga el cliente (`"20.00"`).

**Anular** (solo `admin`): `POST /api/ventas/11/anular/`, sin cuerpo. Las piezas vuelven a `disponible`. Da `409` si la venta ya tuvo cambios.

### Comprar (crea el stock)

Cada línea lleva el costo en Bs **o** en dólares:

```http
POST /api/compras/

{
  "proveedor": 1,
  "ubicacion": 1,
  "detalles": [
    { "producto": 2, "cantidad": 2, "precio_usd": "30.00", "tipo_cambio": "12.35" },
    { "producto": 7, "cantidad": 1, "precio_unitario_compra": "380.00" }
  ]
}
```

```json
{
  "id": 5, "numero_factura": "FC-000005", "total": "1121.00", "estado": "completada",
  "detalles": [
    { "producto": 2, "cantidad": 2, "precio_usd": "30.00", "tipo_cambio": "12.35", "precio_unitario_compra": "370.50", "items": ["VJ-FC25-PS5-0012", "VJ-FC25-PS5-0013"] },
    { "producto": 7, "cantidad": 1, "precio_usd": null, "tipo_cambio": null, "precio_unitario_compra": "380.00", "items": ["ACC-DUALSENSE-0011"] }
  ]
}
```

*(Respuesta resumida.)*

- `items` son los códigos de las piezas creadas.
- El servidor calcula los Bs y numera la factura.
- `"segunda_mano": true` marca la línea como usada.
- El valor del dólar sugerido está en `tipo_cambio` de cada proveedor.

**Cancelar:** `POST /api/compras/5/cancelar/`. Da `409` si alguna pieza ya se vendió, reservó o traspasó, o si la compra tuvo cambios.

**Cambio con el proveedor:** `POST /api/compras/5/cambiar/` con `devueltos` (códigos) y `nuevos` (líneas como las de una compra).

### Traspasar entre ubicaciones (solo `admin`)

```http
POST /api/traspasos/

{ "origen": 1, "destino": 2, "items": ["ELE-JBL-GO3-0008"] }
```

### Crear un producto

```http
POST /api/productos/

{
  "tipo": 2, "codigo_sku": "VJ-EJEMPLO-PS5", "nombre": "Juego de ejemplo",
  "precio_unitario": "450.00", "precio_segunda_mano": "300.00",
  "plataformas": [1],
  "videojuego": { "genero": "Aventura", "jugadores_loc": 1 }
}
```

- Los ids salen de `/tipos/`, `/categorias/` y `/plataformas/`.
- Nace sin stock: hay que registrar una compra.
- La respuesta al crear no incluye `stock` ni `stock_ubicaciones`; aparecen al consultarlo.
- Foto: `POST /api/productos/{id}/fotos/` con el campo `imagen` en `multipart/form-data`. Máximo 3 por producto y 10 MB cada una; se recortan al centro en cuadrado. Para ahorrar datos, redúcela a 1000 px antes de enviarla, como hace el panel.
- Para retirarlo, `PATCH` con `{"activo": false}`. Solo se puede borrar si no tiene historial.

## 7. Referencia de rutas

V = `vendedor`, J = `jefe_ventas`, A = `admin`. El admin puede todo.

| Ruta | Leer | Crear y editar | Borrar | Filtros |
|---|:-:|:-:|:-:|---|
| `/tienda/productos/`, `/tienda/sucursales/` | público | | | |
| `/productos/` | V J A | J A | A | `q` (texto, SKU o código de barras exacto), `tipo`, `categoria`, `marca`, `plataforma`, `activo`, `ubicacion`, `agotado`, `orden=disponibles` |
| `/productos/{id}/stock/` | V J A | | | |
| `/productos/{id}/fotos/` | | J A | J A | |
| `/productos/{id}/fotos/{foto_id}/principal/` | | J A | | |
| `/tipos/` (rubros) | V J A | J A | A | `activo` |
| `/categorias/` | V J A | J A | A | `padre`, `raiz` |
| `/plataformas/` | V J A | J A | A | |
| `/ubicaciones/` | V J A | A | A | `tipo`, `activo` |
| `/inventario/` (piezas) | V J A | A, solo editar | | `producto`, `ubicacion`, `estado`, `codigo`, `compra`, `segunda_mano` |
| `/ventas/` | V J A | V J A, solo crear | | `sucursal`, `vendedor`, `estado`, `tipo`, `desde`, `hasta` |
| `/ventas/{id}/cambiar/` | | V J A | | |
| `/ventas/{id}/anular/` | | A | | |
| `/compras/` | J A | J A, solo crear | | `proveedor`, `ubicacion`, `estado`, `desde`, `hasta` |
| `/compras/{id}/cambiar/`, `/compras/{id}/cancelar/` | | J A | | |
| `/traspasos/` | A | A, solo crear | | `origen`, `destino`, `desde`, `hasta` |
| `/proveedores/` | J A | J A | A | `q`, `activo` |
| `/contactos/` | J A | J A | J A | `proveedor` |
| `/producto-proveedor/` | J A | J A | J A | `producto`, `proveedor` |
| `/historial-precios/` | J A | | | `producto`, `usuario`, `desde`, `hasta` |
| `/dashboard/` | V J A | | | `desde`, `hasta`, `sucursal`, `umbral` |
| `/usuarios/` | A | A | | `q`, `rol`, `activo` |

- En `/productos/`, `ubicacion` no quita productos de la lista: hace que `stock` cuente solo esa ubicación. `stock_ubicaciones` siempre trae el detalle de todas.
- En `/dashboard/`, un `vendedor` solo ve sus ventas, y `ganancia` le llega en `null`.

## 8. Límites y reintentos

- **No hay webhooks.** Para enterarte de cambios, consulta cada cierto tiempo (cada 5 a 15 minutos suele alcanzar para un catálogo).
- **No hay reserva desde la tienda.** Un carrito no aparta piezas; la pieza se asegura al registrar la venta.
- **No registra pagos.** La venta guarda el total, no el medio de pago ni los datos del cliente.
- **Si una escritura se corta sin respuesta, no la repitas a ciegas:**
  - Venta: repetirla no duplica, porque la pieza ya figura vendida y devuelve `400`. Confirma en `/ventas/`.
  - Compra: repetirla **sí duplica** el stock. Revisa antes `/compras/?proveedor=…&desde=…`.
- **No hay límite de peticiones**, pero el servidor es pequeño y se paga por consumo: guarda el catálogo en caché, no lo consultes más de una vez por minuto y evita consultas en paralelo masivas.

## 9. Lista para salir a producción

- [ ] Usuario propio para la integración, con el menor rol posible.
- [ ] Contraseña en variables de entorno del servidor.
- [ ] Dominio agregado a CORS, si llamas desde el navegador.
- [ ] Manejo de `401` (renovar) y de `400` por pieza ya vendida.
- [ ] Textos «Agotado» y «Precio a confirmar».
- [ ] Prueba completa contra un entorno local con `cargar_demo` (ver el README), no contra las ventas reales.
