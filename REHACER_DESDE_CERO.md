# PLAN: RECONSTRUIR DESDE CERO (temas · packs · widgets · alertas)
Objetivo: BORRAR todo lo relativo al sistema de temas/apariencia y rehacerlo de 0,
limpio y funcional. NO es editar ni parchear. La lógica funcional (motor, colas,
red, audio, config, estructura de escenas) se CONSERVA; solo se rehace la apariencia.
Rama de trabajo: `rebuild-themes-v4` (backup previo: tag `pre-rebuild-v4`).

## 0. Diagnóstico de base (por qué hay que rehacer, verificado)
- Las formas emiten COLOR (`--shape-border-color/surface-bg/...`) y la cascada lo
  ponía sobre el tema → cambiar colores no cambiaba bordes/fondos.
- Los packs llevan CSS de componente (322/481/192/278 reglas) → no son datos.
- Alertas con motor paralelo `AlertShapes` fuera de la skin → incoherencia.
- Widgets con paleta/bordes hardcodeados que pisan o bloquean el token.
- Desplegables del panel se cierran al soltar el clic.
Conclusión: la base mezcla capas; se rehace con un contrato único y ejes separados.

## 1. Contrato único (la base nueva)
Ejes independientes, una cascada por eje, SIN `!important`:
- COLOR:   `--oss-X = var(--override-X, var(--theme-X, base))`
- GEOMETRÍA:`--oss-X = var(--override-X, var(--shape-X, var(--skin-X, base)))`
- MATERIAL:`--oss-X = var(--override-X, var(--skin-X, base))`
Reglas:
- Tema (pack) = SOLO color. Forma = SOLO geometría (radius/clip, normalizado 24 vtx).
  Arquetipo = SOLO material (blur/fuentes/decor/ornamentos). Override = usuario, primer
  var(), por componente, persistido y en vivo.
- Una skin única pinta hooks `data-oss-*` + ids universales, cargada al final, con
  transiciones ~450ms y FLIP de layout.
- Widgets/alertas: CSS solo estructura + `--sem-*` (identidad semántica). Cero
  apariencia hardcodeada; todo lo tematizable sale de `--oss-*`.
- Packs = datos (pack.json + theme.json color + shapes.json geometría) + HTML con hooks.
- SDK (`oss-sdk.js/css`) = única puerta de entrada de vistas; pila canónica por @import.

## 2. Qué se BORRA (exhaustivo) y qué se CONSERVA
### Sistema de temas (common/) — BORRAR y rehacer:
oss-tokens.css, oss-skin.css, oss-skin.js, oss-shape.js, oss-appearance.js,
widget-theme.js, widget-overrides.js, widget-style-bridge.js, theme-bootstrap.js,
oss-flip.js, themes.css, archetypes.json, generated/*, oss-sdk.css, oss-sdk.js.
CONSERVAR: oss-contrast.js (util a11y); styles.css SOLO reset/layout (se limpia);
components.css se rehace como layout puro (sin piel).
### Backend (server/services/) — REHACER:
theme_engine.py, theme_render.py, theme_manager.py, appearance_service.py,
components_catalog.py, theme_defaults.py, theme_service.py.
CONSERVAR: overlay_service.py (config/WS) adaptado a la nueva API.
### Scripts — REHACER: build_theme_engine.py, regenerate_themes.py,
normalize_view_links.py; BORRAR migrate_theme_unification.py.
### Packs (streamthemes/*/) — BORRAR apariencia, CONSERVAR datos+estructura:
BORRAR shapes.css (CSS componente); styles/*/style.css se regenera como tokens.
REHACER pack.json/theme.json/shapes.json como datos puros. CONSERVAR HTML de escena
(estructura) re-enganchado a hooks; overlays con lógica propia intacta.
### Widgets (widgets/*/) — BORRAR apariencia, CONSERVAR lógica:
BORRAR style.css (piel) y js/styles.js (inyección de estilo). REHACER como
structure.css + consumo de tokens. CONSERVAR engine/network/render(lógica)/parser/
state-data/confetti. Render deja de estampar color de fábrica.
### Alertas (alerts/) — BORRAR apariencia+motor paralelo, CONSERVAR lógica:
BORRAR css/alerts-themes.css, css/alerts-widget.css (piel), js/overlay/02b-alert-shapes.js.
CONSERVAR 01-audio, 02-particle, 03-queue, 04-ws, panel(lógica). Rehacer alerts.css
estructura + skin/hooks; alertas usan OSSTheme+skin (sin AlertShapes).
### Tests — BORRAR los que codifican el contrato viejo y ESCRIBIR nuevos del v4:
test_*theme*, test_*skin*, test_*widget*(apariencia), test_phase1..8, test_view_links,
test_native_theming, test_component_shapes_render, test_audit_v3, test_widget_content,
test_widget_style_overrides, test_theme_* (lista completa en inventario de tests).
CONSERVAR tests de lógica funcional (colas, audio, ws, parser, e2e no-apariencia).

## 3. Arquitectura nueva (ficheros a crear)
common/oss-tokens.css      cascada por ejes + @property + --sem-*.
common/oss-skin.css        skin única hooks + transiciones.
common/oss-theme.js        OSSTheme unificado (widgets+alertas+escenas): apply(theme,shape),
                           resuelve arquetipo desde datos, sin shims ni reintentos.
common/oss-shape.js        formas genéricas vía tokens (sin !important).
common/oss-override.js     capa override por componente (Inspector+config local), persistida.
common/oss-flip.js         FLIP layout.
common/oss-sdk.js/css      puerta única + pila canónica.
server/services/theme_engine.py  generador: tema->color; forma->geometría; arquetipo->material;
                           normaliza clip; valida contratos.
server/services/theme_api.py     API config/apariencia/override.
scripts/build_themes.py    CLI build/validate/stale.
widgets/*/structure.css    solo estructura; apariencia vía skin.
alerts/alerts.css          estructura; apariencia vía skin.
streamthemes/*/theme.json  color; shapes.json geometría; pack.json metadatos.

## 4. Orden de construcción (cada fase: tests nuevos + verificación headless)
F0 CONTRATO+GENERADOR: esquemas JSON (theme/shapes/pack), generador geometry-only/color-only,
   normalización clip, validación. Tests de contrato del generador.
F1 NÚCLEO VISUAL: oss-tokens.css (ejes) + oss-skin.css + oss-theme.js + oss-shape.js +
   oss-flip.js + sdk. Verificar: con pcb puesta, cambiar tema cambia borde/fondo/acento;
   cambiar forma cambia geometría sin tocar color; override gana.
F2 PACKS DATOS: convertir los 4 packs a datos puros; regenerar themes.css/shapes.css;
   re-enganchar HTML de escena a hooks; checklist pack-por-pack (§5).
F3 WIDGETS: rehacer capa de apariencia de los 6 (structure.css + tokens + --sem-*);
   render sin inline de fábrica; override único. Verificar cada widget cross-pack.
F4 ALERTAS: eliminar AlertShapes; alertas vía OSSTheme+skin; card y banner misma cascada;
   colas/sonido/partículas intactos. Verificar alertas cross-pack.
F5 PANEL/UX: arreglar desplegables (permanecen abiertos hasta selección/click-fuera),
   preview==overlay, Inspector override por componente en vivo.
F6 LIMPIEZA+DOCS: borrar legacy restante, CONVENTIONS/README actualizados, auditoría verde,
   baseline visual <2%, suite completa verde.

## 5. Checklist pack-por-pack (Cozy, Gamer, Maker, Open_stream)
[ ] pack.json/theme.json/shapes.json válidos y solo datos (sin CSS componente).
[ ] Cada tema publica tokens de color completos (bg/panel/text/accent/border/glow/shadow).
[ ] Cada forma publica solo geometría; clip normalizado; sin color.
[ ] Arquetipo declarado y resuelto automáticamente (sin listas hardcodeadas).
[ ] Escenas del pack usan hooks data-oss-* y adoptan temas de OTROS packs.
[ ] El pack no referencia clases/ids de otros packs ni de widgets.
[ ] Preview del panel == overlay real para todo tema/forma del pack.

## 6. UX / desplegables
- Sustituir manejos mousedown/mouseup que cierran al soltar por apertura en click y
  cierre solo en selección o click-fuera explícito (o <select> nativo estilizado).
- Verificar con interacción real (browser) cada desplegable de tema/forma/override.

## 7. Aceptación global
- Cambiar tema con cualquier forma → cambia color de borde/fondo/texto/acento.
- Cambiar forma con cualquier tema → cambia geometría sin tocar color.
- Override independiente gana y sobrevive al cambio de pack, por componente.
- Widgets y alertas de cualquier pack adoptan cualquier tema/forma con morphing ~450ms.
- Packs = datos; un pack nuevo no conoce a los demás.
- Desplegables permanecen abiertos hasta selección.
- Sin !important nuevos; sin color en formas; sin geometría en temas; tests verdes.

## 8. Seguridad del proceso
- Tag `pre-rebuild-v4` + rama `rebuild-themes-v4`; nada se pierde.
- La lógica funcional nunca se borra; solo la capa de apariencia.
- Cada fase deja la app funcional y verificada antes de pasar a la siguiente.
