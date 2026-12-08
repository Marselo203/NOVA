# CITRIC

Sistema de gestión para una tienda de videojuegos y electrónicos que puede crecer a más rubros. Cubre catálogo, proveedores, inventario por unidad con sucursales y almacenes, compras, ventas, cambios con clientes y proveedores, roles y dashboard.

- **Backend:** API REST en Django + DRF con PostgreSQL. Usa autenticación JWT y está documentado con Swagger. Pensado para que lo consuman la web, móviles y escritorio.
- **Frontend:** web en React + TypeScript (Vite) que consume la API. Incluye la tienda pública (`/`) y el panel del personal (`/panel`).
- **Despliegue:** Railway (Postgres, API y web como servicios separados).

---

## Índice

1. [Stack](#stack)
2. [Estructura del proyecto](#estructura-del-proyecto)
3. [Instalación local con Docker](#instalación-local-con-docker)
4. [Datos de prueba y usuarios](#datos-de-prueba-y-usuarios)
5. [Roles y permisos](#roles-y-permisos)
6. [Reglas de negocio y flujos](#reglas-de-negocio-y-flujos)
7. [Modelo de datos](#modelo-de-datos)
8. [API](#api)
9. [Frontend web](#frontend-web)
10. [Tests](#tests)
11. [Despliegue en Railway](#despliegue-en-railway)
12. [Variables de entorno](#variables-de-entorno)
13. [Comandos útiles](#comandos-útiles)
14. [Problemas comunes](#problemas-comunes)

---

## Stack

| Capa | Tecnología |
|---|---|
| Lenguaje backend | Python 3.13 |
| Framework | Django 6.1, Django REST Framework 3.18 |
| Autenticación | JWT con `djangorestframework-simplejwt` (access 15 min, refresh 7 días) |
| Documentación | `drf-spectacular` (OpenAPI 3 + Swagger UI) |
| Base de datos | PostgreSQL 17 (`psycopg` 3), configurada con `DATABASE_URL` |
| Imágenes | Pillow (fotos 1:1 convertidas a WebP) |
| Servidor | gunicorn + whitenoise (estáticos) |
| Frontend | React 19, TypeScript 6 (strict), react-router 7, Vite 8 y CSS sin librerías |
| Tipos del frontend | generados desde el esquema OpenAPI con `openapi-typescript` |
| Web en producción | Caddy (sirve la SPA compilada) |
| Desarrollo | Docker Compose |

## Estructura del proyecto

```
NOVA/
├── config/                 # Proyecto Django: settings, urls y piezas transversales
│   ├── settings.py         # Todo configurable por variables de entorno
│   ├── urls.py             # Router de la API, auth, docs, /health/, /media/
│   ├── permisos.py         # Roles y permiso PorRol (permisos por acción)
│   ├── api.py              # Filtros por query, manejo de errores y esquema OpenAPI
│   ├── paginacion.py       # ?page y ?page_size (máx. 1000)
│   ├── usuarios.py         # CRUD de usuarios y roles (solo admin)
│   └── dashboard.py        # Métricas de ventas, ganancia y stock
├── catalogo/               # Rubros, categorías, plataformas, productos, fotos e historial de precios
├── proveedores/            # Proveedores, contactos y producto-proveedor
├── inventario/             # Ubicaciones, piezas, compras, cambios con proveedor y traspasos
│   └── management/commands/cargar_demo.py
├── ventas/                 # Ventas, detalle, cambios con clientes y tests de flujo
├── web/                    # Frontend React (servicio aparte en Railway)
│   ├── src/
│   │   ├── dibujo.tsx      # Dibujo por rubro para productos sin foto
│   │   ├── api.ts          # Cliente HTTP: JWT, renovación del token y formatos
│   │   ├── auth.tsx        # Sesión y permisos del lado cliente
│   │   ├── ui.tsx          # Componentes compartidos (tabla, modal, buscador…)
│   │   ├── crud.tsx        # CRUD genérico para catálogos simples
│   │   ├── paginas/        # Pantallas del panel
│   │   ├── tienda/         # Tienda pública
│   │   └── schema.d.ts     # Tipos generados desde la API (no editar a mano)
│   ├── Dockerfile, Caddyfile, railway.json
├── Dockerfile              # Imagen del backend (producción)
├── railway.json            # Backend: migra antes de desplegar; healthcheck /health/
├── docker-compose.yml      # Desarrollo: db + web (API) + frontend
├── requirements.txt
└── .env.example            # Variables para Railway
```

## Instalación local con Docker

### Requisitos

- Docker y Docker Compose.
- Git.
- Node 24 solo si quieres correr el frontend fuera de Docker. No hace falta.

### Pasos

```bash
git clone <repo> NOVA && cd NOVA
docker compose up -d
```

Esto levanta tres servicios:

| Servicio | Qué es | URL en tu PC |
|---|---|---|
| `db` | PostgreSQL 17 (usuario, clave y base: `nova`) | `localhost:5433` |
| `web` | API Django con `runserver` y recarga automática; migra al iniciar | http://localhost:8001 |
| `frontend` | Vite con recarga en caliente; reenvía `/api` y `/media` a la API | http://localhost:5173 |

> Los puertos 5433 y 8001 se eligieron para no chocar con otros proyectos que usan 5432 y 8000. Si los cambias en `docker-compose.yml`, ajusta también `API_URL` del servicio `frontend`.

En el primer arranque el contenedor `frontend` ejecuta `npm install`, así que tarda un poco. Puedes ver el avance con `docker compose logs -f frontend`.

Luego elige una de dos opciones:

- **Datos de prueba** (recomendado para conocer el sistema):

  ```bash
  docker compose exec web python manage.py cargar_demo
  ```

- **Base vacía con un admin propio:**

  ```bash
  docker compose exec web python manage.py createsuperuser
  ```

Entra a http://localhost:5173 (tienda) o a http://localhost:5173/panel (personal).

### Qué crean las migraciones

Sin datos de prueba, las migraciones dejan creados:

- **Rubros base:** accesorio, videojuego, consola, electrónico y otro.
- **Grupos de rol:** `vendedor` y `jefe_ventas`.

`cargar_demo` agrega el resto.

### Sin Docker (opcional)

**Backend:**

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
export DEBUG=1 SECRET_KEY=dev DATABASE_URL=postgres://nova:nova@localhost:5433/nova
python manage.py migrate && python manage.py runserver 8001
```

**Frontend:**

```bash
cd web && npm install && npm run dev   # reenvía /api a http://localhost:8001
```

## Datos de prueba y usuarios

`python manage.py cargar_demo` solo funciona con `DEBUG=1` y si no hay productos cargados. Hace todo a través de la API real, así que también pone a prueba los permisos de cada rol. Crea:

- **Usuarios:**

  | Usuario | Contraseña | Rol |
  |---|---|---|
  | `admin` | `admin123` | admin (superusuario) |
  | `jefe` | `jefe123` | jefe_ventas |
  | `vendedor1` | `vendedor123` | vendedor |
  | `vendedor2` | `vendedor123` | vendedor |

- **Ubicaciones:** Almacén principal, Sucursal Centro y Sucursal Norte.
- **Catálogo:** 10 productos con categorías y plataformas.
- **Proveedores:** 2, con contactos.
- **Movimientos:** compras al almacén y a sucursal, traspasos, ventas con descuento, un cambio con cliente, una venta anulada y un cambio con proveedor.

> Estas contraseñas son solo para desarrollo. En producción crea los usuarios con contraseñas reales.

**Para volver a empezar de cero** (borra toda la base):

```bash
docker compose down -v && docker compose up -d
docker compose exec web python manage.py cargar_demo
```

## Roles y permisos

Hay tres roles:

- **admin:** es el superusuario.
- **jefe_ventas** y **vendedor:** son grupos de Django.

El permiso `config.permisos.PorRol` se aplica en toda la API. Cada vista declara qué roles pueden hacer cada acción, y **lo que no se declara queda solo para admin**.

| Funcionalidad | vendedor | jefe_ventas | admin |
|---|:-:|:-:|:-:|
| Vender (POS) y ver ventas | ✔ (solo las suyas en el dashboard) | ✔ | ✔ |
| Aplicar descuentos | ✔ | ✔ | ✔ |
| Cambiar el precio aplicado en una venta | ✘ | ✔ | ✔ |
| Cambios con clientes (producto falla, otro producto…) | ✔ | ✔ | ✔ |
| Anular una venta | ✘ | ✘ | ✔ |
| Ver catálogo y stock | ✔ | ✔ | ✔ |
| Ver costo de compra (`precio_compra_referencia`) | ✘ (no viene en la API) | ✔ | ✔ |
| Ver y fijar el precio por mayor (`precio_mayor`) | ✘ | ✘ (no viene en la API) | ✔ |
| Crear y editar productos, categorías, plataformas, rubros y fotos | ✘ | ✔ | ✔ |
| Fijar precios (queda en el historial) | ✘ | ✔ | ✔ |
| Ver historial de precios | ✘ | ✔ | ✔ |
| Proveedores y contactos | ✘ | ✔ (no borra proveedores; los desactiva) | ✔ |
| Compras, cancelar compras y cambios con proveedor | ✘ | ✔ | ✔ |
| Ver ganancia en el dashboard | ✘ | ✔ | ✔ |
| Sucursales y almacenes (crear/editar) | ✘ | ✘ | ✔ |
| Traspasos entre ubicaciones | ✘ | ✘ | ✔ |
| Editar piezas de inventario | ✘ | ✘ | ✔ |
| Usuarios y roles | ✘ | ✘ | ✔ |

La web muestra u oculta menús y botones con la misma tabla (`web/src/auth.tsx`). Aun así, **la seguridad real está en el backend**.

## Reglas de negocio y flujos

### Inventario por unidad

- **Una compra genera piezas.** Cada unidad comprada se registra como una pieza (`Item`) con un **código único** (por ejemplo `VJ-ZELDA-TOTK-0001`), su ubicación y su estado.
- **Estados de una pieza:** `disponible`, `vendido`, `reservado`, `defectuoso`, `devuelto` y `devuelto_proveedor`.
- **Stock por ubicación.** Cada sucursal y cada almacén tiene su propio stock. Puede haber varios almacenes y varias sucursales.

### Compras

- El jefe registra la compra a un proveedor con destino a un **almacén o a una sucursal**. Las piezas se crean en ese destino.
- Cada compra actualiza la relación producto-proveedor (último costo) y el costo de referencia del producto.
- **Costo en dólares:** en cada línea se elige Bs o $us. En $us se envían `precio_usd` y `tipo_cambio`, y el servidor calcula los Bs. Cada proveedor guarda su valor del dólar, que se puede corregir en la compra; lo ya comprado conserva el suyo. Las ganancias se calculan siempre en Bs.
- **Factura:** el sistema la numera sola (`FC-000001`, según el id de la compra) y se imprime desde el detalle de la compra. Es un comprobante interno, no una factura fiscal.
- **Cancelar una compra** quita sus piezas del inventario. Solo se permite si la compra no tiene cambios con el proveedor y ninguna de sus piezas se vendió, reservó ni traspasó (esas piezas son historial).

### Ventas

- **Una venta se hace en una sucursal**, nunca en un almacén. Las piezas se toman por su código, deben estar `disponible` y estar en esa sucursal.
- **Vendedor:** la venta guarda quién vendió. El precio sale del catálogo; el vendedor solo puede aplicar descuento por línea. El jefe y el admin sí pueden cambiar el precio aplicado.
- **Anular una venta** (solo admin) es para corregir una venta mal registrada: las piezas vuelven a `disponible`. No se puede anular si la venta ya tuvo cambios.

### Cambios (nunca se devuelve dinero)

- **Con el cliente:** el cliente entrega piezas de su venta y se lleva otras. Si lo nuevo vale más, **paga la diferencia**. Si vale menos o lo mismo, no se le devuelve nada. Las piezas que entrega quedan como `defectuoso` o `devuelto`.
- **Con el proveedor:** se le entregan piezas de una compra (`devuelto_proveedor`) y él da a cambio el mismo producto u otros. Lo que entrega el proveedor entra como piezas nuevas. Si se recibe más valor, se registra la diferencia pagada. La diferencia nunca puede ser negativa.

### Traspasos

- El admin mueve piezas disponibles de una ubicación a otra (almacén → sucursal, sucursal → sucursal, etc.).
- Queda registrado quién, cuándo y qué piezas se movieron.

### Segunda mano

- Solo **videojuegos y consolas**. La API rechaza piezas usadas de otros rubros.
- Se marca como usada al registrar la compra. Nuevas y usadas comparten producto, pero cada pieza se vende a su precio: `precio_segunda_mano`, o el precio normal si está vacío.

### Precios

- **Historial:** cada cambio de `precio_unitario` o `precio_mayor` (por la API o por el admin de Django) guarda el precio anterior, el nuevo, el usuario y la fecha en `historial_precios`, para analizarlo después.

### Fotos de productos

- **Cantidad y formato:** hasta **3 fotos por producto**. Al subirlas se recortan al centro a formato **1:1**, se corrige la orientación EXIF, se limitan a 1000 px y se guardan como WebP. El archivo puede pesar hasta 10 MB.
- **Orden:** la foto con orden 0 es la principal. Se puede elegir otra principal y borrar fotos; el orden se renumera solo.

## Modelo de datos

```
TipoProducto (rubro) ─┐
Categoria (árbol) ────┼── Producto ──┬── VideojuegoExt / ConsolaExt (datos propios del rubro)
Plataforma ── M2M ────┘              ├── ProductoFoto (≤3)
                                     ├── HistorialPrecio
                                     └── ProductoProveedor ── Proveedor ── Contacto

Ubicacion (sucursal | almacen)
Compra ── CompraDetalle ── Item (pieza, código único, ubicación, estado)
   └── CambioCompra (con proveedor)
Traspaso ── M2M Item
Venta (vendedor, sucursal) ── VentaDetalle (item, precio aplicado, descuento)
   └── CambioVenta (con cliente)
```

### Cómo agregar un rubro nuevo

1. Crea el rubro desde la web (Configuración → Rubros) o con `POST /api/tipos/`.
2. Si el rubro necesita atributos propios, tienes dos opciones:
   - Usa el campo JSON `contenido` del producto.
   - Si los atributos son estructurados y se filtran seguido, crea un modelo `XxxExt` uno a uno, como `VideojuegoExt`.

### Detalles técnicos

- **Búsqueda:** el texto completo en español usa una columna generada (`palabras_clave`) con índice GIN.
- **Consistencia:** las restricciones de la base (precios ≥ 0, un contacto principal por proveedor, un código por pieza, orden de fotos, origen ≠ destino) aseguran los datos aunque alguien escriba directo en la base.
- **Concurrencia:** las ventas, cambios y cancelaciones bloquean las piezas con `SELECT … FOR UPDATE`, así una misma pieza no se vende dos veces.

## API

Todas las rutas están bajo `/api/`.

| Recurso | Ruta |
|---|---|
| Swagger UI | `/api/docs/` |
| Esquema OpenAPI | `/api/schema/` |
| Healthcheck | `/health/` |
| Admin de Django | `/admin/` |

### Autenticación

```bash
# 1. Obtener tokens
curl -X POST http://localhost:8001/api/auth/token/ \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"admin123"}'
# → {"refresh":"…","access":"…"}

# 2. Usar el access en cada petición
curl http://localhost:8001/api/productos/ -H 'Authorization: Bearer <access>'

# 3. Renovar el access cuando expira (15 min)
curl -X POST http://localhost:8001/api/auth/token/refresh/ \
  -H 'Content-Type: application/json' -d '{"refresh":"<refresh>"}'

# Datos y roles del usuario actual
curl http://localhost:8001/api/auth/yo/ -H 'Authorization: Bearer <access>'
```

En Swagger, pulsa **Authorize** y pega el `access`.

### Endpoints

| Recurso | Ruta | Acciones extra |
|---|---|---|
| Rubros | `/api/tipos/` | |
| Categorías | `/api/categorias/` | `?raiz=true`, `?padre=` |
| Plataformas | `/api/plataformas/` | |
| Productos | `/api/productos/` | `?agotado=true` (faltan en alguna sucursal), `?orden=disponibles`, `GET {id}/stock/`, `POST {id}/fotos/` (multipart, campo `imagen`), `DELETE {id}/fotos/{foto}/`, `POST {id}/fotos/{foto}/principal/` |
| Historial de precios | `/api/historial-precios/` | solo lectura |
| Proveedores | `/api/proveedores/` | |
| Contactos | `/api/contactos/` | |
| Producto-proveedor | `/api/producto-proveedor/` | |
| Ubicaciones | `/api/ubicaciones/` | |
| Inventario (piezas) | `/api/inventario/` | `?codigo=`, `?estado=`, `?ubicacion=` |
| Traspasos | `/api/traspasos/` | |
| Compras | `/api/compras/` | `POST {id}/cancelar/`, `POST {id}/cambiar/` |
| Ventas | `/api/ventas/` | `POST {id}/anular/`, `POST {id}/cambiar/` |
| Usuarios | `/api/usuarios/` | |
| Dashboard | `/api/dashboard/` | `?desde=&hasta=&sucursal=&umbral=` |
| Tienda (pública, sin token) | `/api/tienda/productos/`, `/api/tienda/sucursales/` | solo lectura |

Para conectar otra plataforma: [guía de integración](docs/API.md), [OpenAPI](docs/openapi.json) y [guía de diseño](docs/DISENO.md).

Los formatos exactos de cada cuerpo y respuesta están en Swagger. Estos son algunos ejemplos.

**Compra:**

```json
POST /api/compras/
{
  "proveedor": 1,
  "ubicacion": 1,
  "detalles": [{ "producto": 3, "cantidad": 2, "precio_unitario_compra": "300.00" }, { "producto": 4, "cantidad": 1, "precio_usd": "30.00", "tipo_cambio": "12.35" }]
}
```

**Venta:**

```json
POST /api/ventas/
{
  "sucursal": 2,
  "tipo": "tienda",
  "items": [{ "codigo_unico": "VJ-ZELDA-TOTK-0001", "descuento": "20.00" }]
}
```

**Cambio con cliente:**

```json
POST /api/ventas/5/cambiar/
{
  "devueltos": ["VJ-ZELDA-TOTK-0001"],
  "nuevos": [{ "codigo_unico": "ACC-DUALSENSE-0004" }],
  "motivo": "No lee el disco"
}
```

### Convenciones

- **Paginación:** `?page=` y `?page_size=` (por defecto 50, máximo 1000). La respuesta trae `{count, next, previous, results}`.
- **Filtros:** van por query string y aparecen en Swagger para cada listado. Los booleanos se envían como `true` o `false`. `?q=` busca por texto.
- **Formato:** todo es JSON. La única excepción es la subida de fotos (`multipart/form-data`).
- **Errores:**
  - Los errores de validación (`400`) vienen por campo, como en DRF.
  - Borrar algo que está en uso devuelve `409`.
  - Una acción sin permiso devuelve `403`.

## Frontend web

`web/` es una SPA en React que consume la API. Tiene dos partes, y cada una se descarga solo cuando se usa.

### Tienda pública (`/`)

- **Pantallas:** portada, catálogo con filtros y ficha de producto. No pide login.
- **Qué muestra:** los productos activos de rubros activos, con su precio (nuevo y de segunda mano), fotos y en qué sucursales hay piezas. No publica costos, precios por mayor ni cantidades. Lo que está solo en un almacén aparece como agotado.
- **Pedidos:** el carrito se guarda en el navegador y se envía por WhatsApp. No aparta piezas ni registra la venta: el personal confirma y la registra en el panel.
- **Segunda mano:** se elige en la ficha y muestra su propio precio. Si el producto no lo tiene, dice «Precio a confirmar».
- **Horarios:** se editan en el panel, en Configuración → Sucursales y almacenes.

### Panel del personal (`/panel`)

Tiene estas pantallas:

- Login.
- Resumen: ventas del periodo y por día, por sucursal y por vendedor, más vendidos y qué reponer en cada sucursal.
- Nueva venta: escanea una pieza, busca o toca un producto. Si está agotado, dice dónde queda.
- Ventas y cambios.
- Productos con fotos, historial de precios y stock en cada ubicación.
- Inventario y traspasos.
- Compras y cambios con proveedor.
- Proveedores.
- Configuración: rubros, categorías, plataformas, historial de precios, sucursales y almacenes, y usuarios.

Además:

- El menú se adapta al rol.
- Funciona en el celular y tiene modo oscuro automático.
- La sesión se guarda en `localStorage`. El token se renueva solo y, si el refresh vence, el sistema vuelve al login.

Scripts, dentro de `web/` o con `docker compose exec frontend …`:

```bash
npm run dev        # servidor de desarrollo
npm run build      # typecheck + build de producción en dist/
npm run typecheck  # solo TypeScript
npm run lint       # oxlint
npm run api        # regenera src/schema.d.ts desde la API (http://localhost:8001)
```

**Cuando cambies la API**, corre `npm run api` y luego `npm run typecheck`. TypeScript te va a mostrar qué pantallas hay que ajustar.

## Tests

```bash
docker compose exec web python manage.py test
```

**Cobertura:**

- Flujo completo de compra y venta.
- JWT obligatorio y documentación pública.
- Cancelación de compras.
- Cambios con cliente y con proveedor.
- Ubicaciones y traspasos.
- Permisos por rol.
- Usuarios y dashboard.
- Fotos.
- Tienda pública: qué se publica y qué no.

Verificar que el esquema OpenAPI no tenga advertencias:

```bash
docker compose exec web python manage.py spectacular --validate --fail-on-warn --file /dev/null
```

## Despliegue en Railway

El proyecto en Railway lleva **tres servicios**.

### 1. PostgreSQL

Agrega el plugin **PostgreSQL**.

### 2. API (raíz del repo)

1. Crea un servicio desde el repo, con root directory `/`. Railway detecta el `Dockerfile` y lo levanta con gunicorn en `$PORT`. En Settings → Deploy configura a mano (Railway ya no lee `railway.json` en servicios nuevos):
   - **Pre-deploy command:** `python manage.py migrate --noinput`. Sin esto la base queda sin tablas y la API da error 500.
   - **Healthcheck path:** `/health/`.
2. Configura las variables (ver `.env.example`):

   ```
   SECRET_KEY=<cadena larga aleatoria>
   DEBUG=0
   DATABASE_URL=${{Postgres.DATABASE_URL}}
   ALLOWED_HOSTS=.up.railway.app
   CSRF_TRUSTED_ORIGINS=https://*.up.railway.app
   CORS_ALLOWED_ORIGINS=https://<dominio-de-la-web>.up.railway.app
   MEDIA_ROOT=/app/media
   ```

3. **Fotos:** agrega un **Volume** montado en `/app/media`. Sin el volumen, las fotos se pierden en cada despliegue.
4. Genera el dominio público (Settings → Networking).
5. Crea el primer admin. Necesitas una llave SSH registrada en Railway (`railway ssh keys add`):

   ```bash
   railway ssh --service api -- python manage.py createsuperuser
   ```

   Los demás usuarios se crean desde la web, en Usuarios.

### 3. Web (carpeta `web/`)

1. Crea otro servicio desde el mismo repo, con root directory `/web`. Usa `web/Dockerfile`: compila con Node y sirve con Caddy, con todas las rutas apuntando a `index.html`.
2. Configura la variable `VITE_API_URL=https://<dominio-de-la-api>.up.railway.app`, sin `/` al final.
   - Se lee **al compilar**: si la cambias, vuelve a desplegar.
   - Railway la pasa como build arg automáticamente.
   - Agrega también `VITE_WHATSAPP` y `VITE_TIKTOK` para la tienda.
3. Genera el dominio y ponlo en `CORS_ALLOWED_ORIGINS` de la API.

> `cargar_demo` no corre en producción porque exige `DEBUG=1`.

## Variables de entorno

### Backend

| Variable | Por defecto | Descripción |
|---|---|---|
| `SECRET_KEY` | (obligatoria) | Clave de Django |
| `DEBUG` | `0` | `1` solo en desarrollo |
| `DATABASE_URL` | (obligatoria) | `postgres://usuario:clave@host:puerto/base` |
| `ALLOWED_HOSTS` | `localhost,127.0.0.1,.up.railway.app` | Hosts aceptados, separados por comas |
| `CSRF_TRUSTED_ORIGINS` | `https://*.up.railway.app` | Orígenes https para el admin de Django |
| `CORS_ALLOWED_ORIGINS` | vacío | Orígenes de la web, y de otros clientes de navegador, que pueden llamar a la API |
| `MEDIA_ROOT` | `<repo>/media` | Carpeta de las fotos (en Railway, el Volume) |

### Web

| Variable | Dónde | Descripción |
|---|---|---|
| `VITE_API_URL` | build de producción | URL pública de la API. En desarrollo va vacía, porque usa el proxy de Vite |
| `VITE_WHATSAPP` | build (en desarrollo, `web/.env.local`) | Número con código de país, p. ej. `59170000000`. Vacío: la tienda no muestra el botón de pedido |
| `VITE_TIKTOK` | build (en desarrollo, `web/.env.local`) | Usuario de TikTok, p. ej. `citric_store`. Vacío: no se muestra |
| `API_URL` | dev (`vite.config.ts`) | Adónde reenvía Vite `/api` y `/media` (en compose: `http://web:8000`) |

## Comandos útiles

```bash
docker compose up -d                                   # levantar
docker compose logs -f web                             # logs de la API
docker compose exec web python manage.py migrate       # migrar
docker compose exec web python manage.py makemigrations
docker compose exec web python manage.py createsuperuser
docker compose exec web python manage.py cargar_demo   # datos de prueba
docker compose exec web python manage.py shell
docker compose exec db psql -U nova nova               # consola SQL
docker compose down                                    # apagar (conserva datos)
docker compose down -v                                 # apagar y BORRAR la base
```

## Problemas comunes

- **`DisallowedHost` al usar la web en desarrollo:** el proxy de Vite llama a la API con el host `web`, así que `ALLOWED_HOSTS` del servicio `web` en compose debe incluir `web`. Ya está incluido.
- **El puerto ya está en uso:** cambia el puerto izquierdo en `docker-compose.yml` (por ejemplo `"8002:8000"`) y, si es el de la API, también `API_URL` del frontend.
- **Archivos creados como root:** el servicio `web` corre como `1000:1000`. Si tu usuario tiene otro UID, ajusta `user:` en compose. Puedes ver tu UID con `id -u`.
- **La web muestra datos viejos después de vaciar la base:** recarga con F5. Algunas listas se guardan en memoria durante la sesión.
- **Las fotos no se ven en producción:** revisa que exista el Volume en `/app/media` y que `MEDIA_ROOT` apunte ahí.
- **Errores de CORS en producción:** el dominio de la web debe estar exacto en `CORS_ALLOWED_ORIGINS` (con `https://` y sin `/` final).
