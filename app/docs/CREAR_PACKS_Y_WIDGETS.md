# Guía de Creación de Packs, Temas, Formas, Escenas y Widgets (SDK Cero Acoplamiento)

En **Open Stream Suite**, cualquier usuario o creador puede programar un **Pack**, **Tema**, **Forma física**, **Escena (Overlay)** o **Widget** completamente nuevo y compartirlo en formato `.zip` **sin tocar ningún archivo del núcleo** y **sin conocer la existencia de otros packs o widgets**.

---

## 1. Principio de Cero Acoplamiento y Cascada de 3 Capas

Toda vista de OBS (escena, widget o alerta) consume únicamente los tokens públicos semánticos de `/common/oss-tokens.css` a través del SDK público:

```html
<link rel="stylesheet" href="/common/oss-sdk.css">
<script src="/common/oss-sdk.js"></script>
```

La cascada de apariencia se resuelve en **3 capas sin guerras de `!important`**:

1. **Capa 1A — Tema (`--theme-*`)**: Paleta cromática, brillo base (`--theme-glow-base`) y animación ambiental.
2. **Capa 1B — Forma Física (`--shape-*` + `--skin-*`)**: Geometría (`border-radius`, `clip-path`), ornamentos (`tape`, `brackets`, `reticle`), arquetipo estructural (`data-theme-archetype` gobernado por la Forma) y materiales por defecto (`--shape-surface-bg`, `--shape-border-color`, `--shape-text-primary`, etc.).
3. **Capa 2 — Overrides Granulares del Usuario (`--override-*`)**: Colores, opacidad, bordes, resplandor y tipografía/escala personalizados por el usuario desde el `AppearanceInspector` del Panel. **Siempre tienen prioridad limpia sobre el Tema y la Forma.**

### Variables CSS Semánticas que debes usar en tu CSS

| Token Público | Descripción |
| :--- | :--- |
| `var(--oss-text-primary)` / `var(--color-text-light)` | Texto principal |
| `var(--oss-text-muted)` / `var(--color-text-dim)` | Texto secundario / subtítulos |
| `var(--oss-accent-primary)` / `var(--color-accent-cyan)` | Color de acento primario |
| `var(--oss-accent-secondary)` / `var(--color-accent-orange)` | Color de acento secundario |
| `var(--oss-bg-canvas)` / `var(--color-bg-dark)` | Fondo principal de escena |
| `var(--oss-surface-bg)` / `var(--color-panel-bg)` | Fondo de tarjeta / panel |
| `var(--oss-border-color)` / `var(--color-border-cyan)` | Color de borde |
| `var(--oss-border-width)` / `var(--frame-border-width)` | Grosor de borde |
| `var(--oss-border-style)` / `var(--frame-border-style)` | Estilo de borde (`solid`, `dashed`, `double`) |
| `var(--oss-glow)` / `var(--theme-glow)` | Sombra / resplandor activo |
| `var(--oss-font-display)` / `var(--skin-font-display)` | Tipografía de titulares |
| `var(--oss-font-body)` / `var(--skin-font-body)` | Tipografía de cuerpo |
| `var(--oss-font-scale)` | Factor de escala tipográfica (`0.75` a `1.5`) |

> **Regla de oro:** Nunca escribas colores hexadecimales con `!important` en el CSS de tus formas ni estilos inline fijos en JS. Usa siempre `var(--oss-*)` o `var(--color-*)`.

---

## 2. Estructura de un Pack (`streamthemes/<Mi_Pack>/`)

```text
streamthemes/Mi_Pack/
├── pack.json
├── shapes.css                  (Opcional: se autogenera si no existe)
├── styles/
│   └── mi_tema/
│       ├── theme.json          (Se autocompila en caliente a style.css)
│       └── style.css
└── overlays/
    └── mi_escena/
        ├── overlay.json        (Manifiesto declarativo de la escena)
        └── index.html
```

### 2.1 Plantilla de `pack.json`

```json
{
  "id": "Mi_Pack",
  "name": "Mi Pack Personalizado",
  "icon": "✨",
  "badge": "CUSTOM PACK",
  "description": "Pack modular de escenas, temas y formas.",
  "version": "1.0.0",
  "archetype": "openstream",
  "defaultTheme": "mi_tema",
  "defaultShape": "mi_forma_cristal",
  "shapes": [
    {
      "id": "mi_forma_cristal",
      "name": "Cristal Biselado",
      "icon": "💎",
      "archetype": "openstream",
      "description": "Tarjeta biselada traslúcida",
      "appliesTo": ["scene", "component"],
      "geometry": {
        "frameRadius": "16px",
        "panelRadius": "14px",
        "borderWidth": "2px",
        "borderStyle": "solid",
        "ornaments": ["brackets"]
      },
      "tokens": {
        "--shape-accent": "var(--color-accent-cyan)",
        "--shape-border": "var(--color-border-cyan)"
      }
    }
  ]
}
```

### 2.2 Plantilla de `styles/<tema>/theme.json`

Basta con crear `theme.json`; el motor compila `style.css` en caliente automáticamente:

```json
{
  "id": "mi_tema",
  "name": "Neón Boreal",
  "badge": "BOREAL",
  "archetype": "openstream",
  "accentCyan": "#38BDF8",
  "accentOrange": "#F472B6",
  "bgDark": "#090D16",
  "textLight": "#F8FAFC",
  "borderStyle": "rounded",
  "animationEffect": "pulse",
  "glowIntensity": 65
}
```

### 2.3 Plantilla de `overlays/<escena>/overlay.json`

Cada escena declara sus metadatos y sus campos de texto editables (`fields[]`). El Panel genera automáticamente su tarjeta y su formulario de edición:

```json
{
  "id": "mi_escena",
  "packId": "Mi_Pack",
  "name": "Mi Escena Principal",
  "category": "stream",
  "icon": "🎬",
  "badge": "DIRECTO",
  "description": "Escena principal con cámara, barra superior y chat integrado.",
  "entry": "index.html",
  "defaultTheme": "mi_tema",
  "defaultShape": "mi_forma_cristal",
  "hasEmbeddedChat": true,
  "fields": [
    {
      "key": "heroTitle",
      "label": "Título Principal",
      "type": "text",
      "default": "BIENVENIDOS AL STREAM"
    },
    {
      "key": "heroSubtitle",
      "label": "Subtítulo",
      "type": "text",
      "default": "Charla y proyectos en directo"
    }
  ]
}
```

En tu `index.html`, cualquier elemento con `data-text-key="heroTitle"` recibirá automáticamente el texto editado desde el Panel, y cualquier contenedor con `<div class="chat-messages" data-chat-embed="true"></div>` montará el chat en vivo con la apariencia de la escena.

---

## 3. Estructura de un Widget Independiente (`widgets/<mi_widget>/`)

```text
widgets/mi_widget/
├── widget.json
├── config.json                 (Se autogenera desde defaults si no existe)
├── index.html
├── style.css
└── widget.js
```

### 3.1 Plantilla de `widget.json`

```json
{
  "id": "mi_widget",
  "name": "Contador de Café",
  "icon": "☕",
  "description": "Muestra las tazas de café del directo en tiempo real.",
  "entry": "index.html",
  "recommendedSize": {
    "width": 360,
    "height": 120
  },
  "supportsShapes": true,
  "defaults": {
    "label": "CAFÉS DE HOY",
    "count": 1,
    "showIcon": true,
    "styleOverrides": {}
  },
  "settingsSchema": [
    {
      "key": "label",
      "label": "Título del contador",
      "type": "text",
      "default": "CAFÉS DE HOY"
    },
    {
      "key": "count",
      "label": "Cantidad actual",
      "type": "number",
      "default": 1,
      "min": 0,
      "max": 99
    },
    {
      "key": "showIcon",
      "label": "Mostrar icono",
      "type": "boolean",
      "default": true
    }
  ]
}
```

### 3.2 Plantilla de `widgets/<mi_widget>/index.html`

```html
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>Mi Widget</title>
  <link rel="stylesheet" href="/common/oss-sdk.css">
  <link rel="stylesheet" href="style.css">
  <script src="/common/theme-bootstrap.js" data-widget-id="mi_widget" data-shape-target="#widget-root"></script>
</head>
<body>
  <div id="widget-root" class="oss-card" data-oss-shape-target="1">
    <span id="lbl-title">CAFÉS DE HOY</span>
    <strong id="lbl-count">1</strong>
  </div>
  <script src="/common/oss-sdk.js"></script>
  <script src="/common/widget-theme.js"></script>
  <script src="widget.js"></script>
</body>
</html>
```

---

## 4. Importar y Exportar Paquetes (`.zip`)

- **Exportar:** En el Panel (`Biblioteca de Packs` o `Mini-App de Widget`), haz clic en **`📤 .zip`** (o usa `GET /api/library/export?kind=pack|widget&id=<id>`).
- **Importar:** Haz clic en **`📥 Importar Pack / Widget (.zip)`** en la barra de herramientas de `Biblioteca de Packs` (o usa `POST /api/library/import`).
- **Recarga en caliente:** Si editas archivos directamente en disco, pulsa **`🔄 Actualizar Biblioteca`** (`POST /api/library/refresh`) para compilar `theme.json -> style.css`, `shapes.css` y registrar nuevos `overlay.json` y `widget.json` al instante sin reiniciar el servidor.

