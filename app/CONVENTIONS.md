# CONVENCIONES DE CÓDIGO, ARQUITECTURA Y ESTRUCTURA
## Open Stream Suite — Suite Modular de Overlays, Widgets y Triggers

<p align="center">
  <b>Español</b> | <a href="CONVENTIONS.en.md">English</a>
</p>

Este documento define la arquitectura oficial, convenciones de estructura de directorios y estándares de código del proyecto para permitir **Vibe Coding Autónomo con Inteligencia Artificial** de forma fluida, modular y sin regresiones.

---

## 1. Principios Fundamentales para IA Autónoma (Vibe Coding)

1. **Archivos Pequeños y Modulares**:
   - Ningún archivo debe convertirse en un monolito inmanejable. 
   - Tamaño objetivo: **100 - 400 líneas por módulo**.
   - Cada fichero tiene una única responsabilidad bien definida (Separation of Concerns).
2. **Cero Dependencias Pesadas en Frontend**:
   - Todo el frontend funciona con **Vanilla JavaScript (ES6+), HTML5 semántico y CSS3 nativo** (variables CSS y diseño responsivo/glassmorphism).
   - No utilizar bundlers complejos (Webpack, Vite, Tailwind CLI) a menos que se solicite explícitamente: las fuentes de OBS Studio y el panel se cargan instantáneamente en el navegador sin proceso de build.
3. **Desacoplamiento Backend / Frontend**:
   - El backend en Python expone endpoints REST (`/api/...`) y canales en tiempo real mediante WebSockets (`/ws`).
   - El frontend consume el backend a través del cliente unificado `alerts/js/api.js`.
4. **Respeto a OBS Studio**:
   - Los overlays (`index.html`) deben tener fondo transparente por defecto (`background: transparent`), resolución estándar 1920x1080 (o la del widget específico) y cero desbordamientos con barras de scroll (`overflow: hidden`).
5. **Cero Regresiones**:
   - Antes de dar por finalizada cualquier modificación, se debe validar:
     - El servidor Python inicia sin errores de importación ni conflictos de puerto.
     - Los endpoints REST clave responden `200 OK`.
     - La consola del navegador en `panel.html` y en los widgets se mantiene con **0 errores de JavaScript**.

---

## 2. Mapa y Estructura del Proyecto

```
app/                           # Carpeta principal del proyecto
├── server.py                  # Entrypoint raíz (~35 líneas) para iniciar_alertas.sh
├── server/                    # Backend modular en Python (aiohttp + WebSockets)
│   ├── config.py              # Constantes, rutas (BASE_DIR, MEDIA_DIR, DONATIONS_CONFIG_FILE)
│   ├── state.py               # Singleton TwitchAlertSystem y coordinador de estado (~127 líneas)
│   ├── eventsub.py            # Twitch EventSub WebSocket (Follows, Subs, Bits, Puntos de Canal)
│   ├── irc.py                 # Twitch IRC WebSocket (Comandos chat, artistas, moderación)
│   ├── app.py                 # Factory create_app() y configuración del servidor
│   ├── routes/                # Controladores REST y WS desacoplados por dominio
│   │   ├── deck_routes.py     # /api/deck/* (control de Stream Deck, Ajazz, Loupedeck)
│   │   ├── media_routes.py    # /api/media, /api/upload, /api/media/delete
│   │   ├── overlay_routes.py  # /api/overlays/texts (GET, POST, reset)
│   │   ├── rewards_routes.py  # /api/twitch/rewards (Twitch Helix CRUD)
│   │   ├── themes_routes.py   # /api/themes/* (packs, creación, restauración, chat-anchor)
│   │   ├── fusions_routes.py  # /api/fusions (fusiones híbridas de overlays)
│   │   ├── webhooks_routes.py # /api/webhooks/* (Ko-fi, PayPal, Buy Me a Coffee, Streamlabs)
│   │   ├── widgets_routes.py  # /api/widgets/config (GET, POST, reset)
│   │   └── actions / alerts / auth / roles / triggers / updates / ws  # Resto de dominios (un módulo por dominio)
│   └── services/              # Capa de servicios y lógica de negocio
│       ├── actions/           # Submódulos de acciones para widgets (Deck, comandos, API)
│       │   └── chat_actions.py, goal_actions.py, promo_actions.py, ticker_actions.py, timer_actions.py
│       ├── alerts_service.py      # Motor de alertas y disparadores
│       ├── bot_timers_service.py  # Mensajes periódicos automáticos del bot en IRC
│       ├── deck_service.py        # Orquestador de hardware macro pads
│       ├── donations_service.py   # Procesamiento unificado de propinas y donaciones
│       ├── media_service.py       # Gestión física de archivos multimedia
│       ├── overlay_service.py     # Persistencia y sincronización de textos de escenas
│       ├── theme_manager.py       # Gestión física de temas y carpetas
│       ├── theme_defaults.py      # Datos canónicos por defecto (pack Maker, temas, mapeos)
│       ├── theme_service.py       # Lógica de packs, herencia y anclaje
│       ├── fusions_service.py     # Fusiones híbridas de overlays y estilado en lote
│       ├── triggers_service.py    # Búsqueda de triggers, roles y payloads OBS
│       ├── twitch_service.py      # Operaciones con la API Helix de Twitch
│       └── widgets_service.py     # Configuración y presets de widgets
│
├── alerts/                    # Panel de control del streamer y overlay de alertas
│   ├── panel.html             # Dashboard de control para el streamer
│   ├── index.html             # Overlay transparente para OBS Studio (~60 líneas)
│   ├── css/
│   │   ├── panel/             # Estilos del panel modularizados por componente (01-08)
│   │   ├── alerts-widget.css  # Estilos para el overlay de alertas en OBS
│   │   ├── alerts-themes.css  # Temas procedurales de alertas (cyberpunk, neon, etc.)
│   │   └── panel.css          # Importador unificado de css/panel/*.css
│   └── js/                    # Módulos frontend desacoplados
│   │   ├── api.js             # Cliente REST API unificado con X-Local-Token (LA BASE)
│   │   ├── audio.js           # Reproductor y generador de audio (LA BASE)
│   │   ├── media/             # Explorador multimedia (01-06) (LA BASE)
│   │   ├── rewards/           # Gestor de recompensas Twitch (01-03) (LA BASE)
│   │   ├── roles/             # Gestor de funciones y VIPs (01-04) (LA BASE)
│   │   ├── triggers/          # Editor de triggers y memes (01-03) (LA BASE)
│   │   ├── monitor.js         # Monitor interactivo 16:9 (LA BASE)
│   │   ├── ui-feedback.js     # Feedback y utilidades UI (LA BASE)
│   │   └── main.js            # Navegación entre tabs y coordinador panel + módulos UI v5
│   ├── alerts.css             # Estilos OBS de alertas Card & Banner (@layer widget)
│   └── alerts-runtime.js      # Runtime OBS FIFO (alert:card, alert:banner y triggers)
│
├── core/                      # Motor visual y de escenas v5 (reconstruido desde 0)
│   ├── reset.css              # Reset seguro para @layer reset
│   ├── design-tokens.css      # Tokens v5 (--th-*, --sh-*, --ov-*) y fallbacks
│   ├── surface.css            # Primitivas visuales .oss-surface / .oss-bar (@layer shape)
│   ├── oss-core.css           # Orden canónico @layer reset, theme, shape, base, widget, override
│   ├── generated/             # CSS compilado automáticamente por design_service (themes.css, shapes.css)
│   ├── oss-runtime.js         # Runtime universal v5 (WS + resolución Efectiva + overrides en vivo)
│   ├── overlay-scene.css      # Primitivas compartidas de escenas (HUD, Aperture, retículas)
│   ├── overlay-engine.js      # Motor v5 de las 27 escenas + ApertureManager + editor en vivo
│   ├── qr-svg.js              # Generador QR SVG 100% offline para Promo/Shoutout
│   └── test-harness.html      # Arnés de verificación visual aislada para el sistema de diseño
│
├── ui/                        # Interfaz Web v5 modular montada dentro de panel.html
│   ├── api-client.js          # Cliente v5 para /api/design/*, /api/widgets/*, /api/alerts/*
│   ├── appearance-editor.js   # Editor reutilizable Tema × Forma × Overrides + Vista Previa Live
│   ├── themes-hub.js          # Pestaña Temas, Escenas (27), Textos/Audio y Fusiones
│   ├── widgets-hub.js         # Pestaña Widgets v5 (6 tarjetas + PiP + atajos/actions)
│   ├── alerts-studio.js       # Pestaña Alerts Studio v5 (Card/Banner + modal Webhooks)
│   ├── media-picker.js        # Selector visual de medios para escenas y alertas
│   ├── bootstrap.js           # Montaje ES/global limpio de los hubs v5 en panel.html
│   └── ui.css                 # Hojas de estilo aisladas del UI v5
│
├── widgets/                   # 6 Widgets modulares v5 (OBS Overlay + Panel dedicado)
│   ├── chat/                  # Chat Twitch IRC + ?embed=1 para escenas + física de emotes
│   ├── goal/                  # Barra de meta unificada (inline / stacked / pill) sin doble superficie
│   ├── promo/                 # Tarjeta promocional + QR SVG offline (comparte panel.js con shoutout)
│   ├── shoutout/              # Tarjeta de shoutout independiente a promo
│   ├── ticker/                # Marquesina de eventos y flash noticias en tiempo real
│   └── timer/                 # Cronómetro, cuenta atrás y pomodoro con tamaño proporcional
│   # Cada widget v5 contiene: index.html, widget.css (@layer widget), widget.js, panel.js, widget.json, config.json
│
├── streamthemes/              # Packs de temas y overlays para OBS Studio (1920×1080)
│   └── <Pack>/                # pack.json + styles/<tema>/ + shapes/ + overlays/<escena>/
│       ├── overlays/          # Escenas v5 del pack (27 en total entre los 4 packs)
│       ├── shapes/            # Formas artesanales recolorables (shapes.json + shapes.css)
│       └── styles/            # Paletas de color (theme.json + style.css)
│
├── common/                    # Recursos compartidos base (LA BASE conservada)
│   ├── fonts/                 # Tipografías locales offline (WOFF2)
│   ├── fonts.css              # Declaraciones @font-face locales
│   ├── audio-synth.js         # Sintetizador Web Audio para alertas
│   ├── components.css         # Componentes UI base del panel (#sec-triggers, #sec-media)
│   ├── i18n.js                # Sistema de traducción internacional ES / EN
│   ├── oss-contrast.js        # Utilidades de contraste accesible
│   ├── oss-tokens.css         # Tokens de diseño base del dashboard
│   └── styles.css             # Estilos base del dashboard
│
├── launcher/                  # Lanzador de escritorio multiplataforma (Tkinter) (LA BASE)
│   ├── gui.py, server_ctl.py, twitch_ctl.py, updater.py, i18n.py
│   └── tabs/                  # Pestañas desacopladas (server, twitch, logs, guide)
│
├── assets/                    # Identidad de marca y recursos gráficos
│   └── imagencorp/            # Logos (SVG/PNG), favicon y capturas de pantalla
│
├── languages/                 # Diccionarios de internacionalización (i18n)
│   ├── es.json, en.json       # Diccionarios unificados principales
│   └── *.alerts.json, *.widgets.json, *.overlays.json # Subdiccionarios modulares
│
├── scripts/                   # Asistentes de despliegue y scripts de arranque
│   ├── iniciar_stream.sh/.bat # Arranque directo del launcher
│   ├── iniciar_alertas.sh     # Servidor backend directo
│   ├── iniciar_preview.sh     # Previsualizador local ligero
│   └── setup_cloudflare.sh, setup_vps_tunnel.sh # Automatización de túneles
│
├── tests/                     # Suite de pruebas unitarias automatizadas (unittest)
├── docs/                      # Guías del proyecto
└── iniciar_stream.sh/.bat     # Wrappers de compatibilidad en la raíz de app/
```

> [!NOTE]
> **Actualización backend v5 (`server/`):** El motor de diseño v5 sustituye los módulos heredados de temas/apariencia/fusiones por `server/routes/design_routes.py` (`/api/design/*`) y `server/services/design_service.py` (estado en `design_state.json` + compilación automática en `app/core/generated/{themes,shapes}.css`), junto con los controladores reconstruidos `alerts_routes.py` / `alerts_service.py` y `overlay_routes.py` / `overlay_service.py`.

---

## 3. Arquitectura v5 (Tema × Forma × Overrides)

### A. Motor de Diseño Ortogonal v5 (`app/core/` + `design_service.py`)
El sistema visual separa tres ejes independientes aplicados mediante la cascada explícita:
`@layer reset, theme, shape, base, widget, override;` (declarada en `app/core/oss-core.css`):
1. **Eje Tema (`--th-*`)**: Paleta cromática compilada en `core/generated/themes.css` (desde `streamthemes/*/styles/<tema>/` + temas personalizados en `design_state.json`).
2. **Eje Forma Artesanal Recoloreable (`--sh-*`)**: Geometría, marcos, retículas y ornamentos compilados en `core/generated/shapes.css` desde `streamthemes/*/shapes/shapes.{json,css}`, usando únicamente `var(--th-*)` / `var(--ov-*)` (sin colores literales). Incluye `minimal_ghost` para mostrar solo el contenido sin caja de fondo.
3. **Eje Overrides (`--ov-*`) y Targets Independientes**: Cada elemento objetivo (`global`, `scene:<clave>`, `widget:<id>`, `alert:card`, `alert:banner`) hereda o sobreescribe su configuración desde `/api/design/*` y `oss-runtime.js`.

### B. 6 Widgets Modulares Reconstruidos y Control Hardware (`/api/widgets/*`, `/api/deck/*`)
Los 6 widgets (`chat`, `goal`, `promo`, `shoutout`, `ticker`, `timer`) viven desacoplados en `widgets/<nombre>/` con:
- **Overlay OBS** (`index.html`, `widget.css` en `@layer widget`, `widget.js`): fondo transparente, sin doble superficie en barra de metas (`goal`), generador QR SVG 100% offline (`core/qr-svg.js`) en `promo` y `shoutout`, y modo embebido `?embed=1` en `chat`.
- **Panel dedicado** (`panel.js` montado en `ui/widgets-hub.js`) con Live PiP preview, controles visuales e independencia estricta entre `widget:shoutout` y `widget:promo`.
- **Control universal**: `POST /api/widgets/action` y endpoints `/api/deck/*` (`server/routes/deck_routes.py`) para Stream Deck / OpenDeck / Ajazz AKP / Touch Portal / `curl`.

### C. Motor de Escenas v5 (`overlay-engine.js`, `overlay_service.py`, 27 Escenas)
- Las 27 escenas de los 4 packs (`Maker_Theme_Pack`, `Open_stream_Pack`, `Gamer_Pro_Pack`, `Cozy_LoFi_Pack`) cargan `core/oss-core.css`, `core/overlay-scene.css`, `core/oss-runtime.js` y `core/overlay-engine.js`.
- **ApertureManager (Máscara SVG)**: Perfora dinámicamente con `fill="#000000"` todos los visores `[data-oss-cam-cutout]` / marcos de cámara sin tapar fuentes de vídeo OBS debajo, soportando distribución dinámica de 2/3/4 cámaras (`oss_podcast`) y conmutación del panel de chat (`showChatPanel`).
- **Sincronización y modos**: Edición en caliente con sincronización vía `/api/overlays/texts` y WebSocket (`overlay_texts_update`), idioma por `?lang=es|en`, bloqueo de escena por `?lock=1` y paso limpio en modo preview `?preview=1`.

### D. Sistema de Alertas FIFO & Estudio v5 (`alerts/` + `ui/alerts-studio.js`)
- **Overlay OBS (`alerts/index.html`, `alerts-runtime.js`, `alerts.css`)**: Cola FIFO unificada que separa de forma independiente los estilos de `alert:card` (follows, subs, cheers, raids, donaciones) y `alert:banner`, más reproducción de audio Web Audio / personalizado / TTS y triggers de vídeo, imagen, sonido y lluvia de emotes.
- **Preservación de LA BASE**: Los flujos de Launcher, EventSub/IRC, Puntos de Canal (`rewards`, `roles`, `triggers`), Explorador Multimedia (`media`), Webhooks de donaciones (`donations_service.py`), Decks, Timers del bot y Seguridad se mantienen íntegros.

---

## 4. Convenciones de Código y Nomenclatura

### Backend (Python):
- **Funciones asíncronas**: Todos los endpoints de rutas y eventos Twitch deben ser `async def`.
- **Rutas a archivos**: Utilizar siempre `pathlib.Path` referenciadas a través de `server.config.BASE_DIR`.
- **Respuestas JSON**:
  - Éxito: `web.json_response({"status": "ok", ...})`
  - Error: `web.json_response({"status": "error", "error": "..."}, status=400)`
- **Nombres**: Snake_case para funciones y variables (`handle_irc_command`, `auto_register_artist`), CamelCase para clases (`TwitchAlertSystem`).

### Frontend (JavaScript):
- **Modularidad**: Módulos v5 desacoplados en `core/` y `ui/` con bootstrap limpio (`ui/bootstrap.js`), manteniendo los módulos base en `alerts/js/`.
- **Peticiones HTTP**: Usar `ui/api-client.js` en módulos v5 y `alerts/js/api.js` en módulos base (todos con `X-Local-Token`).
- **Nombres**: CamelCase para funciones y variables, UPPER_SNAKE_CASE para constantes.
- **Manejo de Errores**: `try...catch` con retroalimentación visual no bloqueante.

### CSS:
- **Cascada v5 (`@layer`)**: Respetar `@layer reset, theme, shape, base, widget, override` usando tokens `--th-*`, `--sh-*` y `--ov-*` en overlays, alertas y widgets, sin colores literales en `shapes.css`.
- **Tokens del Dashboard (LA BASE)**: Utilizar `--color-accent-*`, `--color-bg-dark`, `--font-primary` y `--font-tech` en `common/styles.css` y `ui/ui.css`.

---

*Documento actualizado para la arquitectura v5 limpia (Open Stream Suite).*
