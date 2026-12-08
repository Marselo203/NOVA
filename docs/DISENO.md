# Diseño de CITRIC

Guía para que otra plataforma se vea y se comporte como CITRIC. Los valores salen del código: `web/src/index.css` (base y panel) y `web/src/tienda/tienda.css` (tienda).

## 1. Idea

- **Oro sobre neutros cálidos.** El logo dorado es el protagonista. El acento marca precios, la acción principal y lo seleccionado; nada más.
- **Sobrio y plano.** Superficies lisas, esquinas de 4 px y casi sin sombras. La jerarquía la dan el tamaño y el espacio.
- **Dos voces.** Cinzel, con aire de inscripción, para la marca y los títulos de la tienda. Albert Sans para todo lo que se lee o se usa.
- **Claro y oscuro** según el sistema de cada persona. Los dos son oficiales.

## 2. Marca

| Recurso | Archivo |
|---|---|
| Símbolo (SVG con degradado dorado) | `web/public/favicon.svg` |
| Proyecto original del logo | `Logo CITRIC-project/` |

- **Nombre:** CITRIC, en mayúsculas, Cinzel 600, espaciado `0.24em`, color de acento.
- **Firma:** símbolo a la izquierda (1,8 veces el tamaño del texto), separación de 10 px. En el inicio de sesión va apilado y centrado.
- **Degradado del símbolo:** `#F8E39A` → `#DDB14E` 32 % → `#B4842B` 58 % → `#EBC76A` 80 % → `#A0711F`. Es solo para el símbolo: no se usa en botones, textos ni fondos.

## 3. Colores

Copia este bloque y usa siempre las variables, nunca el valor directo.

```css
:root {
  color-scheme: light;
  --fondo: #f6f1e6;          /* página */
  --superficie: #fffdf8;     /* tarjetas, campos, menú */
  --superficie-2: #f1eadb;   /* hover, tarjeta dentro de modal */
  --borde: #e3d9c3;          /* divisiones */
  --borde-fuerte: #8c7f66;   /* contorno de campos y botones */
  --texto: #1c1914;
  --texto-2: #564e40;        /* secundario */
  --texto-3: #6f6554;        /* ayudas */
  --acento: #856220;         /* precios, acción principal, selección */
  --acento-texto: #ffffff;   /* texto sobre acento */
  --acento-suave: #f5e9cb;   /* fondo de lo seleccionado */
  --serie-1: #a87b28;        /* barras horizontales */
  --serie-2: #ae883c;        /* barras del gráfico por día */
  --bien: #1d7a43;   --bien-fondo: #e3f4e9;
  --aviso: #a8430a;  --aviso-fondo: #fde9dc;   /* también «Agotado» */
  --grave: #b42318;  --grave-fondo: #fde8e6;
  --info: #1c5cab;   --info-fondo: #e6f0fc;
  --neutro: #564e40; --neutro-fondo: #ece5d6;
  --radio: 4px;
  --sombra: 0 1px 2px rgb(0 0 0 / 0.06), 0 4px 16px rgb(0 0 0 / 0.06);
}

@media screen and (prefers-color-scheme: dark) {
  :root {
    color-scheme: dark;
    --fondo: #0f0e0c;
    --superficie: #191713;
    --superficie-2: #24211b;
    --borde: #38332a;
    --borde-fuerte: #7a6e55;
    --texto: #f4eee0;
    --texto-2: #cbc2ae;
    --texto-3: #978d79;
    --acento: #d8b160;
    --acento-texto: #0f0e0c;
    --acento-suave: #332a17;
    --serie-1: #d8b160;
    --serie-2: #8a7140;
    --bien: #6fd49a;   --bien-fondo: #16301f;
    --aviso: #ffa566;  --aviso-fondo: #3a2010;
    --grave: #ff8a80;  --grave-fondo: #3a1714;
    --info: #86b6ef;   --info-fondo: #18263a;
    --neutro: #cbc2ae; --neutro-fondo: #2b2820;
    --sombra: 0 1px 2px rgb(0 0 0 / 0.4), 0 4px 16px rgb(0 0 0 / 0.3);
  }
}
```

Contraste medido sobre `--fondo` (el mínimo para texto normal, WCAG AA, es 4,5):

| | Texto | Secundario | Ayudas | Acento | Texto del botón principal |
|---|:-:|:-:|:-:|:-:|:-:|
| Claro | 15,6 | 7,3 | 5,1 | 5,0 | 5,6 |
| Oscuro | 16,7 | 10,9 | 5,9 | 9,5 | 9,5 |

El acento cambia entre temas a propósito: el dorado claro `#d8b160` no se lee sobre fondo crema.

## 4. Tipografía

Archivos en `web/public/`: `cinzel.woff2` (500 a 600) y `albert-sans.woff2` (400 a 700). Respaldo: Georgia y `system-ui`.

| Uso | Fuente y peso | Tamaño |
|---|---|---|
| Título de la portada | Cinzel 500 | 38 a 66 px según el ancho |
| Títulos de página de la tienda | Cinzel 500 | 34 a 48 px |
| Nombre en la ficha de producto | Albert Sans 600 | 30 a 42 px |
| Secciones de la tienda | Albert Sans 600 | 30 px |
| Título de página del panel | Albert Sans 600 | 32 px |
| Secciones del panel | Albert Sans 600 | 20 px |
| Texto | Albert Sans 400, interlineado 1,5 | 16 px |
| Secundario | Albert Sans 400 | 14 px |
| Códigos de pieza | Monoespaciada del sistema | 0,9 del texto |

Las cifras en columnas van a la derecha y con `font-variant-numeric: tabular-nums`.

## 5. Espacio y medidas

- **Contenido:** máximo 1240 px en la tienda y 1400 px en el panel.
- **Márgenes laterales:** 20 a 48 px en la tienda, 16 a 40 px en el panel.
- **Separaciones habituales:** 4, 8, 12, 16, 24, 32, 48 y 72 px.
- **Radio:** 4 px en todo, salvo insignias (píldora).
- **Altura mínima para tocar:** 44 px. Botones de la tienda, 52 px; botón de cobro, 60 px. Los botones secundarios dentro de tablas bajan a 36 px.
- **Sombra:** solo en lo que flota (modal, carrito, resultados de búsqueda, menú móvil).

| Ancho | Qué cambia |
|---|---|
| Hasta 1080 px | Nueva venta pasa a una columna; el total y el botón de cobrar quedan fijos abajo |
| Hasta 860 px | El menú lateral se oculta tras un botón; los filtros del catálogo se ponen en fila |

Las rejillas se acomodan solas (`auto-fill` / `auto-fit`): cuatro productos por fila en escritorio, dos en celular.

## 6. Componentes

| Componente | Cómo es | Clase |
|---|---|---|
| Botón principal | Fondo acento. **Uno por zona** | `.btn-primario`, `.t-btn-primario` |
| Botón normal | Transparente, contorno fuerte | `.btn`, `.t-btn` |
| Botón de riesgo | Texto rojo y confirmación previa | `.btn-peligro` |
| Campo | Etiqueta siempre visible arriba, ayuda debajo, 44 px | `.campo` |
| Opciones en cajas | Radio con título y detalle; al elegir, contorno acento doble | `.t-cajas` |
| Segmentos | Botones juntos; el activo con acento suave | `.segmentos` |
| Tarjeta | Superficie lisa, sin borde, relleno de 24 px | `.tarjeta` |
| Tarjeta de producto | Foto cuadrada, plataforma, nombre, precio y, si toca, «Agotado». Toda la tarjeta es el enlace | `.t-tarjeta` |
| Tabla | Solo líneas horizontales; números a la derecha | `.tabla` |
| Insignia de estado | Píldora de color suave con texto, nunca solo color | `.insignia-*` |
| Aviso | Fondo suave del color del caso, junto a lo que lo causó | `.aviso-*` |
| Modal | Centrado, título y cerrar arriba, acciones abajo a la derecha | `.modal` |

**Foto de producto:** cuadrada (1:1), recortada al centro. Si no hay, se muestra un dibujo de línea del rubro en color acento: mando, consola, caja de juego o audífonos; para cualquier otro, una caja. Los trazos están en `web/src/dibujo.tsx`.

## 7. Estructura de pantallas

### Tienda

```
Cabecera   Marca · Catálogo · Sucursales · Carrito (n)
├── /                 Portada: título y símbolo → rubros → lo más nuevo → sucursales
├── /catalogo         Filtros a la izquierda; resultados y orden a la derecha
└── /producto/:id     Foto | nombre, precio, estado, sucursal, agregar
                      Descripción | ficha → productos parecidos
Pie        Marca · WhatsApp · TikTok · Acceso del personal
```

Compra en cuatro pasos: elegir **nuevo o segunda mano** → elegir **dónde recoger** → agregar al carrito → enviar el pedido por **WhatsApp**. El carrito se abre bajo la cabecera, sin cambiar de página.

### Panel (`/panel`)

```
Menú lateral   [Nueva venta] · Resumen · Productos · Ventas · Inventario
               Compras · Proveedores · Configuración · usuario
├── Resumen         Total del periodo y gráfico → reponer | más vendidos → barras
├── Nueva venta     Buscar o escanear y productos | ticket con total y cobrar
├── Listados        Título y acción → filtros → tabla → paginador
├── Detalle         Título y acciones → datos → tablas relacionadas
└── Configuración   Rubros, categorías, plataformas, precios, sucursales, usuarios
```

Cada persona ve solo lo que su rol permite. La relación de roles está en [API.md](API.md#7-referencia-de-rutas).

## 8. Textos

- Español, de tú, frases cortas: «Elige tu sucursal», «Ya agregaste todas».
- Los botones dicen lo que pasa: «Cobrar y registrar», no «Aceptar».
- Los errores explican y orientan: «Está en "Sucursal Norte", no en esta sucursal».
- **Moneda:** `Bs 4.950` en la tienda y en lectura rápida; `Bs 4.950,00` en detalles y facturas. Dólares: `$us 30`, solo en el panel.
- **Nombres fijos:** pieza (unidad física), producto (ficha), sucursal, almacén, segunda mano, rubro, agotado.

## 9. Accesibilidad

- Foco visible: contorno de 2 px en acento.
- Todo se puede usar con teclado, y cada campo tiene etiqueta.
- El color nunca es la única señal: siempre hay texto.
- Los mensajes que aparecen solos, como «Agregado al carrito», se anuncian con `role="status"`.

## 10. Para replicarlo

1. Copia las variables de la sección 3 y las dos fuentes.
2. Usa `favicon.svg` como símbolo y escribe la marca según la sección 2.
3. Empieza por botón, campo y tarjeta de producto: con esos tres se arma casi toda la tienda.
4. Conecta los datos con `GET /tienda/productos/` y `GET /tienda/sucursales/` ([API.md](API.md#5-tienda-pública-sin-credenciales)).
5. Revisa cada pantalla en claro, en oscuro y a 390 px de ancho.
