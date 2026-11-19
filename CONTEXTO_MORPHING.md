# CONTEXTO — MORPHING DE OPEN STREAM SUITE

> Documento autocontenido para entregar a otra IA o a otro desarrollador.
> Repositorio: `/home/andorina/Imágenes/twitchoverlay`
> Fecha de este análisis: 2026-11-19
> Rama actual: `dev` — HEAD `c2d8335` (`savepoint/audit-v3-complete`, `punto-seguro-pre-v5`)

---

## 0. RESUMEN EJECUTIVO (leer esto primero)

**Qué se quiere conseguir:**
Que los overlays de Open Stream Suite hagan *morphing* real: que al cambiar de **forma** (`shape`), de **tema** (`theme`) o de **layout/escena**, la geometría, la pintura, los colores, la tipografía y las posiciones de cámaras, paneles, badges y ornamentos se **interpolen suavemente durante ~450 ms**, en lugar de cambiar de golpe. Es el equivalente visual al plugin **OBS Move**: transiciones fluidas entre estados, no un "corte" seco.

**Dónde estaba conseguido (punto de referencia que recuerda el usuario):**
- Rama **`morphing-restored`** → commit **`bbb7713`** ("fix(chat): give it a shape target and bring the pack palette with the shape", 2026-10-30 22:25:14 +0100).
- También existe la rama **`backup/clean-morphing-bbb7713`** → mismo commit `bbb7713`.
- NO es el commit `59fa907`. Ese es el commit donde nació el motor de morphing (22-oct-2026), pero el usuario se refiere al estado restaurado del 30-oct (`bbb7713`).

**Qué se rompió después:**
El refactor de apariencia "v2" (fases 1–8, 14 commits entre `bbb7713` y `c2d8335`, **120 archivos, +11 850/−3 273 líneas**) trasladó la geometría desde `styles.css` hacia `app/common/generated/shapes.css` y `app/common/oss-skin.css`. El motor de morphing **se quedó literalmente donde estaba** (`app/common/styles.css:58-79`), pero las capas nuevas que ahora aplican la geometría **no tienen ninguna transición** y usan `clip-path` poligonal, que CSS **no puede interpolar** en la mayoría de los casos. Resultado: el morphing sigue "declarado" pero ya no controla las propiedades que realmente cambian.

**Qué falla exactamente:**
1. `shapes.css` aplica `border-radius` y `clip-path` sin `transition` (0 transiciones en 275 reglas).
2. `oss-skin.css` aplica geometría/pintura/tipografía con 58 `!important` y **0 transiciones**.
3. El motor de `styles.css` solo declara `transition` en una lista de clases legacy (`.camera-frame`, `.panel-card`, etc.) y no en los hooks del sistema nuevo (`[data-oss-cam]`, `[data-oss-panel]`, `[data-oss-shape-target]`).
4. `clip-path: none` ↔ `polygon(...)`, y polígonos con distinto número de puntos, **no son interpolables** por CSS. Las formas del catálogo usan polígonos de 2, 3, 4, 5 y 16 puntos (20+29+4+1+4 reglas), así que casi ningún par de formas puede morphar.
5. Los tokens CSS (`--shape-panel-clip`, `--skin-panel-clip`, `--color-*`, etc.) cambian instantáneamente porque no están registrados con `@property`.
6. El pipeline `updateOverlayThemeAndShape()` cambia varios atributos del `<body>` y recalcula las aperturas SVG en el mismo frame; el navegador agrupa los cambios y pinta el estado final, sin dar tiempo a la transición.
7. No existe ningún código que anime ** posición/tamaño** (el "OBS Move" de layout). Solo se declara `transition: transform`, pero nadie cambia `transform` al cambiar de forma/tema.

**Qué hay que hacer (resumen):**
Diseñar una capa de morphing única que (a) cubra los hooks nuevos, (b) resuelva la interpolación de `clip-path` (normalizar polígonos al mismo número de puntos, o crossfade, o SVG mask animado), (c) registre/ anime las custom properties, (d) separe "aplicar estilo" de "recalcular layout", y (e) funcione igual en escenas, widgets, alertas y preview del panel. No se debe volver a meter geometría en los temas ni añadir `!important`.

---

## 1. QUÉ ES EL MORPHING EN ESTE PROYECTO

No es una animación decorativa. Es un requisito de producto:

- El usuario elige una **forma** (por ejemplo `cozy_polaroid`, `gamer_mecha`, `maker_circuit_pcb`, `original`).
- El overlay debe **transformarse** de la forma anterior a la nueva sin que la escena "parpadee" ni se descoloque.
- Lo mismo al cambiar de **tema** (solo colores) y al cambiar de **escena/estado** (posición y tamaño de cámaras/paneles).
- Debe ocurrir en **escenas**, **widgets sueltos**, **alertas** y en la **preview del panel**.
- Debe funcionar dentro de OBS (CEF/Chromium) y en navegador normal.

El comentario original del motor lo dice literalmente:

```
app/common/styles.css:58-61
/* ====================================================================
   MOTOR DE MORPHING Y TRANSICIÓN DINÁMICA (TIPO OBS MOVE PLUGIN)
   Interpola fluidamente clip-path, border-radius, colores, sombras y posiciones
   ==================================================================== */
```

---

## 2. EL PUNTO DE REFERENCIA: RAMA `morphing-restored` (bbb7713)

Verificado con:

```bash
git for-each-ref --format='%(refname:short) | %(creatordate:iso) | %(objectname:short)' refs/tags refs/heads | grep -i morph
# backup/clean-morphing-bbb7713 | 2026-10-30 22:25:14 +0100 | bbb7713
# morphing-restored            | 2026-10-30 22:25:14 +0100 | bbb7713
```

- `bbb7713` es el último commit donde el morphing se consideró "restaurado y limpio".
- Ese commit solo tocó 4 archivos (`alerts/panel.html`, `common/widget-overrides.js`, `tests/test_cache_busting_contract.py`, `widgets/chat/index.html`): el trabajo pesado de morphing ya estaba consolidado antes.
- En `bbb7713`, `app/common/generated/shapes.css` aplicaba `border-radius` a `#alert-card`, `#banner-alert-root` y `[data-oss-shape-target]`; solo algunas formas añadían `clip-path`.
- En `bbb7713`, `app/common/oss-skin.css` tenía **0 transiciones y 28 `!important`**.
- El bloque de morphing de `styles.css` es **idéntico** entre `bbb7713` y el HEAD actual: el diff de esas líneas no muestra cambios.

**Conclusión:** el motor no se borró; se quedó huérfano. Lo que cambió fue la capa que aplica la geometría.

---

## 3. ARQUITECTURA ACTUAL (POST-REFACTOR V2)

La apariencia se resuelve en 3 capas (documentado en `implementation_plan.md` y `app/common/oss-appearance.js`):

| Capa | Qué controla | Dónde vive | Cómo se aplica |
|------|--------------|------------|----------------|
| **Tema** | Solo colores (`--color-*`, `--theme-glow`) | `app/common/themes.css` (generado desde los `theme.json` de cada pack) | `body[data-theme="..."]` |
| **Forma** | Geometría, pintura, tipografía, ornamentos (`--shape-*`, `--skin-*`) | `app/common/generated/shapes.css` + `app/common/generated/archetypes.css` + `app/common/oss-skin.css` | `body[data-theme-shape="..."]` y `body[data-theme-archetype="..."]` |
| **Overrides** | 4 deltas de color + tipografía | `app/common/oss-appearance.js` | Variables `--override-*` inline en `<body>` |

### Flujo de cambio en escenas (`app/common/overlay.js:494-543`)

```js
function updateOverlayThemeAndShape(newTheme, newShape) {
  if (newTheme) { activeTheme = newTheme; document.body.setAttribute('data-theme', newTheme); }
  if (newShape !== undefined) activeShape = (newShape === null || ...) ? 'original' : newShape;
  const res = resolveArchetypeAndShape(activeTheme, activeShape);

  // Idempotencia
  const applied = window.__OSS_APPLIED_THEME__;
  if (applied && applied.theme === activeTheme && applied.shape === res.effectiveShape
      && applied.archetype === res.archetype && applied.mode === res.mode) return;
  window.__OSS_APPLIED_THEME__ = { theme: activeTheme, shape: res.effectiveShape, archetype: res.archetype, mode: res.mode };

  document.body.setAttribute('data-theme-archetype', res.archetype);
  document.body.setAttribute('data-theme-shape-mode', res.mode);
  document.body.setAttribute('data-theme-shape', res.effectiveShape);

  adaptAtmosphereForArchetype(res.archetype, res.effectiveShape); // reetiqueta textos
  tagSemanticElements();                                        // añade data-oss-* a clases legacy

  if (window.OSSAperture) window.OSSAperture.recalculateApertures(); // borra y recrea SVG mask
  window.dispatchEvent(new CustomEvent('oss:themechange', { ... }));
}
```

Ese pipeline hace **demasiado trabajo síncrono en el mismo frame**: cambia 3 atributos del body, reetiqueta DOM, recalcula el SVG de aperturas y dispara un evento. El navegador ve un solo "estado final" y no tiene un estado anterior estable desde el que interpolar.

### Flujo de cambio en widgets (`app/common/widget-theme.js:61-88`)

```js
function applyShape(shape) {
  var cleanShape = normalizeShapeValue(shape);
  var generic = ... OSSShape.shapes.indexOf(cleanShape) !== -1;
  if (cleanShape && !generic) document.body.setAttribute('data-theme-shape', cleanShape);
  else document.body.removeAttribute('data-theme-shape');

  if (generic) {
    if (id === 'chat') { document.body.setAttribute('data-chat-shape', cleanShape); OSSShape.clear(target); }
    else OSSShape.apply(target, cleanShape); // inline + !important
    document.body.removeAttribute('data-theme-shape');
  } else {
    document.body.removeAttribute('data-chat-shape');
    OSSShape.clear(target);
  }
  if (id === 'chat') applyChatShape(cleanShape);
}
```

### Dónde se aplica realmente la geometría

- `app/common/generated/shapes.css` (275 reglas con `data-theme-shape`): `border-radius` y `clip-path` para `#alert-card`, `#banner-alert-root`, `[data-oss-shape-target]`, `[data-oss-panel]`, `[data-oss-cam]`, `[data-oss-bar]`, `[data-oss-badge]`, etc. **0 transiciones.**
- `app/common/oss-skin.css` (58 `!important`): `border-radius`, `clip-path`, `background-image`, `font-family`, `display` de ornamentos, etc. **0 transiciones.**
- `app/common/oss-shape.js`: formas genéricas (`rounded`, `box`, `bubble`, `scifi`, `pill`, `arcade`, `tag`, `slant`, `soft_card`) aplicadas **inline con `!important`**. Sin transición.
- `app/common/generated/archetypes.css`: tokens `--skin-*` por arquetipo (`--skin-panel-radius`, `--skin-panel-clip`, `--skin-font-*`, `--skin-ornament-*`). Sin transición.

### Dónde está el motor de morphing

Únicamente en `app/common/styles.css:58-79`:

```css
.camera-frame, .cam-box, .cam-frame, .hud-cam-box, .stream-frame,
.canvas-frame, .face-frame, .desktop-main-viewport, .cam-inner-viewport,
.scene-header, .bottom-project-bar, .side-info-panel, .chat-column,
.chat-card, .panel-card, .pomodoro-card, .tasks-card, .lofi-player-bar,
.tools-palette-bar, .washi-tape, .frame-label, .canvas-tag,
.project-phases .phase-item, .mode-badge, .brand-badge, .chat-message {
  transition:
    clip-path 0.45s cubic-bezier(0.16, 1, 0.3, 1),
    border-radius 0.45s cubic-bezier(0.16, 1, 0.3, 1),
    border-width 0.35s ease,
    border-color 0.35s ease,
    background-color 0.35s ease,
    box-shadow 0.4s ease,
    backdrop-filter 0.35s ease,
    transform 0.45s cubic-bezier(0.16, 1, 0.3, 1),
    opacity 0.3s ease !important;
  will-change: clip-path, border-radius, transform;
}
```

Esa lista es de **clases legacy**. No incluye los hooks que el sistema nuevo usa para aplicar la forma (`[data-oss-cam]`, `[data-oss-panel]`, `[data-oss-shape-target]`, `[data-oss-bar]`, `[data-oss-badge]`, `[data-oss-pill]`), ni los pseudo-elementos `::before`/`::after` que `shapes.css` usa para ornamentos y aperturas.

---

## 4. QUÉ SE QUIERE CONSEGUIR (COMPORTAMIENTO ESPERADO)

### Caso A — Cambio de forma en una escena
Estado inicial: `data-theme-shape="original"` (geometría nativa).
Estado final: `data-theme-shape="cozy_polaroid"`.
Esperado durante ~450 ms:
- El marco de cámara pasa de rectangular a polaroid con radio/esquinas interpolados.
- El panel de chat ajusta radio y recorte.
- Los badges y píldoras cambian su radio.
- El washi tape / brackets / reticle aparecen con fade, no de golpe.
- La tipografía cambia con un crossfade (no un "flash").
- No hay saltos de layout ni elementos descolocados.

### Caso B — Cambio de tema
Estado inicial: `data-theme="maker"`.
Estado final: `data-theme="cyberpunk"`.
Esperado: fondo, texto, acentos, bordes y glow se interpolan; la geometría **no** cambia (eso es la forma).

### Caso C — Cambio de layout/escena (el "OBS Move")
Estado inicial: cámara principal a la izquierda, panel de chat a la derecha.
Estado final: cámara a la derecha, panel a la izquierda.
Esperado: posiciones y tamaños se interpolan suavemente (FLIP/Web Animations), no un salto.

### Caso D — Coherencia total
El mismo comportamiento en:
- Escenas de los 4 packs (`Maker_Theme_Pack`, `Gamer_Pro_Pack`, `Cozy_LoFi_Pack`, `Open_stream_Pack`).
- Widgets sueltos (`chat`, `goal`, `ticker`, `timer`, `shoutout`, `promo`).
- Alertas (`alert:card`, `alert:banner`).
- Preview del panel (`postMessage` → `enablePreviewBridge`).

### Caso E — Sin regresiones
- `pytest -q` verde (451+ tests).
- Auditoría de apariencia verde (`scripts/audit_appearance_sources.py`).
- Baseline visual < 2 % de superficies cambiadas.
- Sin nuevos `!important`, sin geometría en los temas, sin duplicar capas.

---

## 5. DIAGNÓSTICO: QUÉ SE CONSIGUE HOY Y QUÉ NO

### Lo que sí se consigue hoy
- Los **colores** de tema sí pueden interpolarse en los elementos que tienen `transition` declarada (`background-color`, `border-color`, `box-shadow`, `backdrop-filter`). Es un morphing parcial.
- Los **radios** (`border-radius`) sí se interpolan en los elementos cubiertos por la lista de `styles.css` cuando la forma solo cambia el radio.
- La **opacidad** y algunos `transform` puntuales pueden animarse.

### Lo que NO se consigue hoy
1. **El morphing de geometría real** (el que define cada forma física) no ocurre: el `clip-path` cambia de golpe.
2. **El morphing de layout** (posición/tamaño de cámaras y paneles) no existe: nadie anima `top/left/width/height` y no hay FLIP.
3. **El morphing de tipografía** no existe: `font-family` salta.
4. **El morphing de ornamentos** no existe: `display: none` ↔ `block` salta.
5. **El morphing de tokens** (`--shape-*`, `--skin-*`, `--color-*`) no existe: las custom properties cambian instantáneamente.
6. **La coherencia preview/real** no está garantizada: la preview del panel usa `postMessage` y aplica los mismos atributos, pero el momento del repintado y el tamaño del iframe pueden diferir.
7. **El efecto "OBS Move"** (transición de escena) no está implementado en absoluto.

### Por qué el usuario percibe que "no funciona"
Porque al cambiar de forma, el `border-radius` puede animarse durante 450 ms, pero el `clip-path` (que es lo que realmente define la silueta: polaroid, hexágono, chaflán, zigzag, etc.) aparece de golpe al final o al principio de la transición y **tapa visualmente** el redondeo. El resultado es un salto seco con un pequeño "rebote" de radio, no un morphing.

---

## 6. CAUSAS TÉCNICAS, UNA POR UNA

### 6.1 `clip-path` no es interpolable en la mayoría de los casos
CSS Transitions solo interpola `clip-path` si:
- ambos valores son del mismo tipo, y
- ambos tienen **el mismo número de puntos** (para `polygon()`), o son `inset()`/`circle()`/`ellipse()` compatibles.

En el catálogo actual:
```text
20 polígonos de 2 puntos
29 polígonos de 3 puntos
 4 polígonos de 4 puntos
 1 polígono  de 5 puntos
 4 polígonos de 16 puntos
+ muchas formas con `clip-path: none`
```
Cualquier cambio entre formas de distinto grupo es **discreto** (salta). Incluso dentro del mismo grupo, `none` ↔ `polygon` no interpola.

### 6.2 Las capas nuevas no declaran `transition`
```text
app/common/generated/shapes.css  → 0 transiciones, 275 reglas con data-theme-shape
app/common/oss-skin.css          → 0 transiciones, 58 !important
app/common/oss-shape.js          → estilos inline con !important, 0 transiciones
app/common/generated/archetypes.css → 0 transiciones
```
La única transición del sistema está en `styles.css` y cubre selectores legacy. Un elemento que recibe la forma por `[data-oss-panel]` o `[data-oss-cam]` sin la clase `.panel-card`/`.camera-frame` **no tiene transición en absoluto**.

### 6.3 Las custom properties no son animables por defecto
`--shape-panel-clip`, `--shape-panel-radius`, `--skin-panel-clip`, `--skin-panel-radius`, `--color-*`, `--theme-glow` son variables CSS normales. Sin `@property` (con `syntax`, `inherits` e `initial-value`) el navegador no las interpola: cambian de golpe en el `<body>` y las propiedades que las consumen recalculan su valor final instantáneamente. Aunque el elemento tenga `transition: clip-path`, el valor computado de `clip-path` cambia de un token a otro sin fase intermedia.

### 6.4 Propiedades que no se animan o que no están en la lista
- `font-family` **no es animable** (la tipografía salta; hace falta crossfade de capas).
- `display: none` ↔ `block` (ornamentos) no es animable sin `transition-behavior: allow-discrete` (soporte limitado en CEF).
- `background-image` (gradientes, texturas, SVG) no interpola entre imágenes.
- `padding`, `margin`, `width`, `height`, `top`, `left` **no están** en la lista de `transition` del motor.
- `shapes.css` usa 49 `padding`, 77 `box-shadow`, 4 `transform` y 41 `font-family`; la mayoría de esos cambios no se animan.

### 6.5 El pipeline cambia demasiado en el mismo frame
`updateOverlayThemeAndShape()` (ver §3) hace en una sola llamada síncrona:
1. `data-theme` (colores),
2. `data-theme-archetype` (tipografía/ornamentos),
3. `data-theme-shape` (geometría),
4. `adaptAtmosphereForArchetype()` (reetiqueta textos),
5. `tagSemanticElements()` (recorre el DOM y añade `data-oss-*`),
6. `OSSAperture.recalculateApertures()` (borra y recrea el SVG mask),
7. `dispatchEvent('oss:themechange')`.

El navegador agrupa todos los cambios de estilo en un solo frame y pinta el estado final. Para que una transición CSS arranque, el navegador necesita ver un **estado anterior estable** y luego un cambio; si todo ocurre en el mismo tick, la transición puede no iniciarse o iniciarse desde un valor ya contaminado. Además, `backdrop-aperture.js` usa `requestAnimationFrame` y recrea `<mask>`/`<rect>`, lo que provoca reflow y "saltos" de apertura.

### 6.6 `!important` y especificidad
`oss-skin.css` tiene 58 `!important`; `oss-shape.js` aplica `style.setProperty(prop, value, 'important')`. Eso garantiza que la apariencia asignada gane, pero:
- impide que una capa de morphing de menor prioridad controle el valor final,
- hace que el cambio se perciba como "de golpe" en cuanto se aplica la regla,
- y complica la interpolación de tokens (la propiedad final se escribe directamente, no a través de una variable animable).

### 6.7 Cobertura de selectores: legacy vs hooks
El motor de `styles.css` cubre `.camera-frame`, `.panel-card`, `.chat-card`, etc. El sistema nuevo aplica la forma a `[data-oss-cam]`, `[data-oss-panel]`, `[data-oss-shape-target]`, `[data-oss-bar]`, `[data-oss-badge]`, `[data-oss-pill]`.
Datos reales en `app/streamthemes/**/*.html`:
- 50 instancias de `data-oss-cam`.
- 37 instancias de `data-oss-panel`.
- 0 instancias de `data-oss-shape-target` en escenas (solo en widgets/alertas).
La mayoría de cámaras/paneles principales también llevan `.camera-frame`/`.panel-card`, pero hay elementos (`warm-card`, `victory-podium`, `studio-side-card`, `signoff-hero-card`, `post-hero-card`, `intermission-card`, etc.) que **no** están en la lista del motor.

### 6.8 No existe motor de layout ("OBS Move")
El comentario promete "posiciones", pero no hay ningún código que:
- mida el layout antes/después,
- anime `top/left/width/height` o `transform` entre estados,
- haga FLIP con `getBoundingClientRect()` + `element.animate()`.
Solo se declara `transition: transform`, y nada cambia `transform` al cambiar de forma/tema.

### 6.9 Restricciones de OBS/CEF y accesibilidad
- `prefers-reduced-motion: reduce` y `.no-animations` desactivan todas las transiciones (`styles.css`).
- CEF/Chromium de OBS puede limitar `backdrop-filter` y `clip-path` animados; `will-change` solo está en la lista legacy.
- En la preview del panel, el iframe puede tener un tamaño distinto y disparar `resize`, lo que recalcula aperturas y rompe la continuidad.

### 6.10 El refactor v2 no incluyó una fase de morphing
`implementation_plan.md` define 10 fases (0–9): tokens, formas, binding, runtime, widgets, alertas, escenas, fusiones, limpieza. **Ninguna fase cubre el morphing**. El motor se quedó como legado en `styles.css` y nunca se trasladó a `shapes.css`/`oss-skin.css`. Ese es el vacío de diseño que hay que cerrar.

---

## 7. QUÉ HARÍA FALTA PARA CONSEGUIRLO

Hay tres familias de solución. No son excluyentes; lo razonable es combinarlas.

### Opción A — Morphing CSS puro, bien hecho
**Idea:** hacer que las transiciones CSS sean capaces de interpolar las formas reales.

Pasos:
1. **Normalizar todos los `clip-path` a polígonos con el mismo número de puntos.**
   - Elegir un `N` canónico (por ejemplo 16 o 24 puntos).
   - Resamplear cada forma a `N` puntos (añadir puntos colineales en los tramos rectos).
   - Evitar `none`: sustituirlo por un `polygon()` rectangular equivalente con los mismos `N` puntos.
   - Así `polygon(N)` ↔ `polygon(N)` sí interpola en CSS.
2. **Registrar las custom properties con `@property`.**
   - `--shape-panel-radius`: `syntax: '<length-percentage>'`.
   - `--shape-panel-clip`: no se puede registrar como `<clip-path>` en todos los motores; si no, animar la propiedad directamente.
   - `--color-*`: `syntax: '<color>'`.
3. **Añadir `transition` en una capa única** que cubra los hooks:
   - `[data-oss-cam]`, `[data-oss-panel]`, `[data-oss-shape-target]`, `[data-oss-bar]`, `[data-oss-badge]`, `[data-oss-pill]`, `[data-oss-cam-label]`.
   - Sus `::before`/`::after`.
   - Propiedades: `clip-path`, `border-radius`, `border-*`, `background-color`, `box-shadow`, `backdrop-filter`, `transform`, `opacity`, `padding`, `width`, `height`.
4. **Mover el `transition` fuera de `styles.css`** a una nueva capa (`common/morph.css`) que se cargue después de `shapes.css` y `oss-skin.css`.
5. **Separar el pipeline**: primero aplicar atributos, forzar un reflow (`getBoundingClientRect()`), y luego aplicar la clase/atributo que dispara la transición en el siguiente frame (`requestAnimationFrame`).

**Pros:** sin JS pesado, compatible con OBS, fácil de auditar.
**Contras:** el resampleo de polígonos es trabajo de generación; no resuelve `font-family`, `display` ni `background-image`; el morphing de layout (posición/tamaño) sigue sin resolverse.

### Opción B — Morphing JS con Web Animations API / FLIP
**Idea:** medir el estado anterior y el nuevo, y animar con `element.animate()`.

Pasos:
1. Antes de cambiar `data-theme-shape`, capturar `getBoundingClientRect()` y `getComputedStyle()` de los elementos objetivo.
2. Aplicar el nuevo estado (atributos/tokens).
3. En el siguiente frame, calcular el delta y animar `transform`, `width`, `height`, `clip-path` (si es interpolable) y `opacity` con `element.animate()`.
4. Para `clip-path` no interpolable, hacer **crossfade de dos capas** o animar un `<path>` SVG con `requestAnimationFrame`.
5. Usar `Element.animate()` con `fill: 'both'`, `duration: 450`, `easing: 'cubic-bezier(0.16, 1, 0.3, 1)'`.
6. Respetar `prefers-reduced-motion`.

**Pros:** resuelve layout, tipografía (crossfade) y geometría no interpolable; control total.
**Contras:** más código, más complejidad, riesgo de "jank" en OBS; hay que probar en CEF.

### Opción C — Crossfade de capas
**Idea:** duplicar el elemento (o un clon visual) con la forma anterior, aplicar la nueva forma al original y hacer un fade entre ambos.

Pasos:
1. Clonar el nodo con `cloneNode(true)` y posicionarlo exactamente encima (`position: absolute`, mismo `getBoundingClientRect()`).
2. Aplicar la nueva forma al original.
3. Animar `opacity` del clon de 1 → 0 y del original de 0 → 1 (o al revés).
4. Eliminar el clon al terminar.

**Pros:** funciona con cualquier propiedad no interpolable (`clip-path`, `font-family`, `display`, `background-image`); es robusto.
**Contras:** duplica DOM (cuidado con IDs y `data-text-key`), puede romper eventos, y es más caro en escenas grandes. Requiere excluir elementos interactivos.

### Recomendación
1. **Corto plazo:** Opción A para geometría + tokens (lo que ya se intentaba), con normalización de polígonos y `@property`.
2. **Medio plazo:** Opción B para layout (posición/tamaño) y para el crossfade de tipografía/ornamentos.
3. **Fallback:** Opción C cuando el navegador no soporte la interpolación (o para formas muy dispares).

### Lo que NO hay que hacer
- No volver a meter geometría en los temas (`theme.json` = solo color).
- No añadir más `!important`; si hace falta, aislar en una capa y documentarlo.
- No duplicar el motor en cada pack: el morphing es transversal.
- No romper la autonomía de packs (copiar un pack y que siga funcionando).
- No tocar `morphing-restored`/`bbb7713` como si fuera el estado actual: es el punto de referencia histórico.

---

## 8. CRITERIOS DE ACEPTACIÓN Y CÓMO PROBARLO

### Criterios funcionales
- [ ] Cambiar forma en una escena (`original` → `cozy_polaroid` → `gamer_mecha`) no produce salto visible: la silueta se interpola o hace crossfade en ~450 ms.
- [ ] Cambiar tema (`maker` → `cyberpunk`) interpola colores de fondo, texto, acentos, bordes y glow.
- [ ] Cambiar layout/posición mueve cámaras/paneles suavemente (si se implementa OBS Move).
- [ ] Los ornamentos (washi tape, brackets, reticle) aparecen/desaparecen con fade.
- [ ] La tipografía cambia con crossfade, no con "flash".
- [ ] Widgets, alertas y preview del panel se comportan igual que las escenas.
- [ ] `prefers-reduced-motion: reduce` desactiva el morphing (accesibilidad).
- [ ] Sin parpadeos, sin reflows que descoloquen el layout, sin elementos que se queden con la forma anterior.

### Criterios técnicos
- [ ] `pytest -q` verde (451+ tests).
- [ ] `python app/scripts/audit_appearance_sources.py` verde.
- [ ] Baseline visual: `python app/scripts/visual_baseline.py --out after --compare before after --threshold 2` → 0 superficies fuera de umbral (salvo escenas animadas conocidas).
- [ ] Sin `!important` nuevos en la capa de morphing.
- [ ] Sin geometría en `theme.json`/`themes.css`.
- [ ] Sin romper la autonomía de packs (`pack.json` + `styles/` + `overlays/`).
- [ ] Compatibilidad probada en OBS (CEF) y en Chrome/Firefox.

### Cómo reproducir el problema hoy
1. Arrancar el servidor: `cd app && ./venv/bin/python server.py` (si el venv falla, usar el Python del sistema con las dependencias instaladas).
2. Abrir una escena con forma: `http://localhost:8080/streamthemes/Maker_Theme_Pack/overlays/game/index.html?shape=cozy_polaroid&theme=maker&lock=1`.
3. Cambiar `shape` en la URL o desde el panel y observar: el `border-radius` puede animarse, pero la silueta (`clip-path`) salta.
4. Repetir con `?shape=gamer_mecha`, `?shape=fantasy_parchment`, `?shape=pop_synth_neon`, etc.
5. Comparar con el estado `morphing-restored` (bbb7713) usando `git worktree add /tmp/morphing bbb7713` y abrir la misma escena.

### Cómo probar el morphing en la preview
- El panel usa `postMessage` (`oss:appearance-preview`) y `enablePreviewBridge` (`oss-appearance.js:313-336`).
- Verificar que la preview recibe el mismo `theme`/`shape`/`overrides` y que el iframe no reinicia el pipeline a mitad de la animación.

---

## 9. ARCHIVOS, COMANDOS Y DATOS DE REFERENCIA

### Archivos clave
| Archivo | Papel |
|---------|-------|
| `app/common/styles.css:58-79` | Motor de morphing (legacy, sin cambios desde bbb7713) |
| `app/common/generated/shapes.css` | Geometría/pintura/tipografía por forma (275 reglas, 0 transiciones) |
| `app/common/generated/archetypes.css` | Tokens `--skin-*` por arquetipo (0 transiciones) |
| `app/common/oss-skin.css` | Capa de skin de componentes (58 `!important`, 0 transiciones) |
| `app/common/oss-shape.js` | Formas genéricas inline con `!important` |
| `app/common/widget-theme.js:61-88` | Aplicación de forma en widgets |
| `app/common/overlay.js:494-543` | Pipeline `updateOverlayThemeAndShape` |
| `app/common/overlay.js:215-252` | `tagSemanticElements` (hooks `data-oss-*`) |
| `app/common/overlay.js:334-371` | `resolveArchetypeAndShape` |
| `app/common/oss-appearance.js` | Resolución de overrides y preview bridge |
| `app/common/overlay/backdrop-aperture.js` | Recalcula SVG mask en cada cambio |
| `app/common/widget-overrides.js` | Overrides de widget (usado por bbb7713) |
| `app/server/services/theme_engine.py` | Genera `shapes.css`/`archetypes.css` |
| `app/server/services/theme_render.py` | Genera `themes.css` |
| `app/tests/test_audit_v3_regressions.py` | Tests de regresión de las fases 1-5 |

### Comandos útiles
```bash
# Estado actual
git log --oneline --decorate -20
git branch -vv
git tag -l

# Punto de referencia
git worktree add /tmp/morphing bbb7713   # rama morphing-restored
git diff --stat bbb7713 HEAD

# Tests
cd app && ./venv/bin/python -m pytest tests -q

# Auditoría
python app/scripts/audit_appearance_sources.py

# Baseline visual
python app/scripts/visual_baseline.py --out after --compare before after --threshold 2

# Buscar el motor y las transiciones
grep -rn "MOTOR DE MORPHING" app/common
grep -rn "transition" app/common/*.css app/common/generated/*.css
```

### Datos verificados
- `morphing-restored` = `bbb7713` (30-oct-2026).
- `backup/clean-morphing-bbb7713` = `bbb7713`.
- HEAD = `c2d8335` (`dev`), 14 commits después de `bbb7713`.
- Diff `bbb7713..HEAD`: 120 archivos, +11 850/−3 273.
- Bloque de morphing de `styles.css`: idéntico entre `bbb7713` y HEAD.
- `shapes.css`: +1 246/−600 entre `bbb7713` y HEAD.
- `oss-skin.css`: 0 transiciones y 58 `!important` en HEAD (28 en bbb7713).
- Polígonos en `shapes.css` HEAD: 20 de 2 puntos, 29 de 3, 4 de 4, 1 de 5, 4 de 16.
- `data-oss-cam` en escenas: 50; `data-oss-panel`: 37; `data-oss-shape-target`: 0.

---

## 10. PROMPT SUGERIDO PARA LA IA QUE RECIBA ESTE DOCUMENTO

> Eres un ingeniero front-end experto en CSS Transitions, Web Animations API, `clip-path` y rendering en OBS/CEF. Trabajas en el repositorio `/home/andorina/Imágenes/twitchoverlay` (rama `dev`, HEAD `c2d8335`).
>
> Objetivo: restaurar el morphing real de Open Stream Suite (equivalente a OBS Move) que funcionaba en la rama `morphing-restored` (`bbb7713`) y que se perdió tras el refactor v2. Debes hacer que al cambiar de forma (`data-theme-shape`), tema (`data-theme`) o layout, las cámaras, paneles, badges y ornamentos se transformen suavemente en ~450 ms, en escenas, widgets, alertas y preview del panel, sin saltos y sin regresiones.
>
> Restricciones:
> - No metas geometría en los temas (`theme.json` = solo color).
> - No añadas `!important` nuevos; si es imprescindible, aísla y documenta.
> - No rompas la autonomía de packs.
> - Mantén `pytest -q` verde y el baseline visual < 2 %.
> - Prueba en OBS (CEF) y en Chrome/Firefox.
>
> Entrega: (1) diagnóstico reproducible, (2) diseño de la capa de morphing, (3) implementación completa, (4) pruebas y comandos de validación, (5) comparación visual antes/después. Empieza leyendo este documento y el código citado; no asumas nada que no esté verificado.


