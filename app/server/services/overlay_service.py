"""
server/services/overlay_service.py — Servicio de persistencia y sincronización de textos de escenas y overlays
Gestiona la lectura/escritura de overlay_texts_config.json y la regeneración de config.js para soporte offline.
"""

import copy
import json
from pathlib import Path
from server.config import BASE_DIR, logger
from server.services.fs_utils import atomic_write_json, atomic_write_text

OVERLAY_TEXTS_FILE = BASE_DIR / "overlay_texts_config.json"
OVERLAY_TEXTS_EN_FILE = BASE_DIR / "overlay_texts_config.en.json"
CONFIG_JS_FILE = BASE_DIR / "config.js"

DEFAULT_OVERLAY_TEXTS = {
    "channel": {
        "name": "ANDORINA",
        "tagline": "JUGAR · CREAR · TRASTEAR",
        "visible": True,
        "showLiveIndicator": True,
        "liveText": "EN DIRECTO",
        "socials": {
            "visible": False,
            "twitch": "andorina",
            "youtube": "andorina",
            "twitter": "andorina",
            "instagram": "andorina",
            "github": "andorina"
        }
    },
    "game": {
        "badgeText": "GAME MODE",
        "tagline": "MODO JUEGO / GAMEPLAY",
        "runTitle": "MODO JUEGO",
        "camLabel": "STREAMER",
        "fps": "60 FPS",
        "runCategory": "ANY%",
        "personalBest": "00:42:18",
        "camCorner": "bl",
        "showCam": True,
        "stats": [
            {"label": "RANGO", "value": "ORO"},
            {"label": "RACHA", "value": "3W"}
        ]
    },
    "maker": {
        "projectName": "NAS CON RASPBERRY PI",
        "currentPhase": "02 MONTAJE",
        "currentPhaseIndex": 1,
        "detail": "Armbian OS · PCB v1.2 · Caja a medida",
        "specs": "Raspberry Pi · Linux",
        "eta": "En progreso",
        "panelTitle": "ESTADO DEL PROYECTO",
        "projectPrefix": "PROYECTO:",
        "frames": {
            "main": "CÁMARA CENITAL · BANCO DE TRABAJO",
            "face": "STREAMER",
            "aux": "PC / TERMINAL"
        },
        "phases": [
            "01 PLAN",
            "02 MONTAJE",
            "03 SOFTWARE",
            "04 PRUEBAS"
        ],
        "showAuxView": True,
        "showChatInPc": False
    },
    "print": {
        "projectName": "PEGATINAS PERSONALIZADAS",
        "material": "Vinilo Holográfico Adhesivo",
        "currentPhase": "CORTE DE VINILO",
        "currentPhaseIndex": 1,
        "eta": "01:15h",
        "progress": 45,
        "settings": "0.2mm · Estándar",
        "camCorner": "br",
        "showCam": True,
        "panelTitle": "TRABAJO DE CORTE / IMPRESIÓN",
        "projectPrefix": "TRABAJO:",
        "frames": {
            "main": "CÁMARA PLOTTER / MÁQUINA",
            "face": "STREAMER",
            "aux": "SOFTWARE & CORTE"
        },
        "phases": [
            "DISEÑO VECTORIAL",
            "CORTE DE VINILO",
            "PELADO & TRANSFER",
            "APLICACIÓN"
        ],
        "showAuxView": True
    },
    "chill": {
        "subtitle": "CHARLA TRANQUILA · CAFÉ · COMUNIDAD",
        "chatTitle": "CHAT DEL STREAM",
        "chatStatus": "CONECTADO A TWITCH",
        "podcastTitle": "OPEN STREAM PODCAST",
        "episodeBadge": "EP. 01",
        "episodeTopic": "Mesa redonda con la comunidad",
        "footerBadge": "CHARLA EN DIRECTO",
        "podcastCameras": 2,
        "camCountSingular": "CÁMARA",
        "camCountLabel": "CÁMARAS",
        "statusLabels": {
            "normal": "● EN VIVO",
            "speaking": "🎙️ HABLANDO",
            "muted": "🔇 MUTE"
        },
        "showChatPanel": True,
        "topic": "CHARLA EN DIRECTO · COMUNIDAD",
        "frames": {
            "main": "CÁMARA PRINCIPAL",
            "guest": "INVITADO"
        },
        "guestNameplates": [
            "INVITADO 1",
            "INVITADO 2",
            "INVITADO 3",
            "INVITADO 4",
            "INVITADO 5",
            "INVITADO 6",
            "INVITADO 7"
        ],
        "guestRoles": [
            "",
            "",
            "",
            "",
            "",
            "",
            ""
        ],
        "speakerStates": [
            "normal",
            "normal",
            "normal",
            "normal",
            "normal",
            "normal",
            "normal",
            "normal"
        ],
        "calloutLabel": "💬 PREGUNTA EN DIRECTO",
        "calloutText": "",
        "calloutVisible": False,
        "spotlightSlot": 0,
        "vdoNinja": {
            "enabled": False,
            "room": "",
            "password": "",
            "quality": "1080p",
            "proAudio": False,
            "embedSlots": [False, False, False, False, False, False, False, False],
            "customUrls": ["", "", "", "", "", "", "", ""]
        }
    },
    "startingSoon": {
        "title": "EL STREAM EMPIEZA PRONTO",
        "subtitle": "PREPARANDO CAFÉ Y REVISANDO CABLES...",
        "countdownSeconds": 300,
        "badgeText": "INICIANDO",
        "liveStatusText": "EMPEZANDO...",
        "heroTag": "// DIRECTO EN BREVE",
        "highlight": "¡ARRANCAMOS EN DIRECTO!",
        "footerNote": "ANDORINA · OPEN STREAM SUITE",
        "agendaTitle": "HOY EN EL DIRECTO",
        "agendaItems": [
            "Bienvenida y charla inicial",
            "Bloque principal de hoy",
            "Preguntas y comunidad"
        ],
        "showChatPanel": False,
        "autoSwitchObsScene": False,
        "targetObsScene": "",
        "autoSwitchDelaySeconds": 2
    },
    "beRightBack": {
        "title": "YA VUELVO",
        "subtitle": "UN BREVE DESCANSO · EL STREAM CONTINÚA EN BREVE",
        "countdownSeconds": 300,
        "badgeText": "PAUSA TÉCNICA",
        "liveStatusText": "PAUSA",
        "showTimer": True,
        "showChatPanel": False,
        "footerNote": "EL DIRECTO CONTINÚA EN BREVES INSTANTES",
        "statusPhrases": [
            "UN BREVE DESCANSO · VOLVEMOS ENSEGUIDA",
            "RECARGANDO ENERGÍAS Y CAFÉ...",
            "CONTINUAMOS EN UNOS MOMENTOS"
        ],
        "phraseIntervalSeconds": 5
    },
    "ending": {
        "title": "STREAM FINALIZADO",
        "subtitle": "¡MUCHAS GRACIAS POR ACOMPAÑARME!",
        "badgeText": "OFFLINE",
        "liveStatusText": "FIN DEL STREAM",
        "farewellTag": "// HASTA LA PRÓXIMA",
        "farewellMessage": "¡Gracias por acompañarme en este directo! Nos vemos muy pronto.",
        "footerNote": "ANDORINA · TRANSMISIÓN FINALIZADA",
        "nextStream": "PRÓXIMO DIRECTO · MUY PRONTO",
        "creditsTitle": "CRÉDITOS & COMUNIDAD",
        "showSocials": True,
        "credits": [
            "Gracias por el apoyo a todos los suscriptores y vips",
            "Nos vemos en el próximo directo",
            "¡Que tengáis un buen día!"
        ]
    },
    "pomodoro": {
        "taskName": "SESIÓN DE CONCENTRACIÓN & ESTUDIO",
        "subtitle": "Sesión de enfoque y productividad",
        "panelTitle": "CICLO POMODORO",
        "mode": "focus",
        "focusSeconds": 1500,
        "shortBreakSeconds": 300,
        "longBreakSeconds": 900,
        "cycleCurrent": 1,
        "cycleTotal": 4,
        "showChatPanel": True,
        "modeLabels": {
            "focus": "CONCENTRACIÓN",
            "shortBreak": "DESCANSO CORTO",
            "longBreak": "DESCANSO LARGO"
        },
        "autoAdvance": False,
        "chimeEnabled": True,
        "tasks": [
            {"text": "Revisar objetivos de la sesión", "done": False},
            {"text": "Bloque principal de trabajo", "done": False},
            {"text": "Repaso y notas finales", "done": False}
        ]
    },
    "speedrun": {
        "game": "SPEEDRUN",
        "category": "ANY% GLITCHLESS",
        "runnerCam": "RUNNER",
        "captureLabel": "GAMEPLAY",
        "personalBest": "42:18",
        "pbLabel": "PB OBJETIVO",
        "attemptPrefix": "INTENTO",
        "colSplit": "SEGMENTO",
        "colDelta": "DELTA",
        "colTime": "TIEMPO",
        "splitsLabel": "SPLITS",
        "attemptNumber": 1,
        "currentSplit": 0,
        "splits": [
            {"name": "1. Prólogo / Intro", "time": "04:12"},
            {"name": "2. Sector Central", "time": "16:40"},
            {"name": "3. Jefes Finales", "time": "34:05"},
            {"name": "4. Meta Final", "time": "42:18"}
        ]
    },
    "victory": {
        "title": "¡VICTORIA!",
        "subtitle": "REMONTADA DEL DÍA · GG WP",
        "badgeText": "VICTORIA · GG",
        "camLabel": "STREAMER",
        "stats": [
            {"label": "RESULTADO", "value": "1º LUGAR"},
            {"label": "K/D/A", "value": "14 / 2 / 7"},
            {"label": "RANGO", "value": "MVP S+"}
        ]
    },
    "art": {
        "canvasLabel": "MESA DE ARTE / LIENZO",
        "faceLabel": "ARTISTA",
        "panelTitle": "OBRA ACTUAL",
        "projectName": "ILUSTRACIÓN DIGITAL",
        "currentPhase": "BOCETO",
        "phases": ["BOCETO", "LINEART", "COLOR", "SOMBRAS", "DETALLES"],
        "detail": "Tinta · Acuarela · Trazo",
        "showChatPanel": True,
        "paletteColors": ["", "", ""]
    },
    "oss": {
        "mainCamLabel": "CÁMARA PRINCIPAL",
        "screenCamLabel": "PANTALLA COMPARTIDA",
        "topicBadge": "TEMA",
        "desktopNote": "Compartiendo escritorio y proyectos en vivo",
        "desktopLayout": "pip",
        "camCorner": "br",
        "showCam": True,
        "newsHeadline": "BIENVENIDOS AL DIRECTO",
        "podcastHost": "HOST",
        "podcastGuest": "INVITADO",
        "desktopCam": "WEBCAM",
        "showChatPanel": True
    },
    "cozy": {
        "cafeCamLabel": "CÁMARA PRINCIPAL",
        "cafeBadge": "CAFÉ & CHARLA",
        "coffeeBadge": "PAUSA DE CAFÉ",
        "moodText": "☕ Café recién hecho",
        "musicLabel": "🎵 Lo-Fi Beats",
        "chatTitle": "CAFÉ & CHAT",
        "studyCamLabel": "ESTUDIO LO-FI",
        "showChatPanel": True
    },
    "performance": {
        "enableAnimations": True
    }
}


def deep_merge(base: dict, override: dict) -> dict:
    """Combina dos dicts de forma profunda: los valores de override sobreescriben base,
    para sub-dicts se combina recursivamente, los arrays se reemplazan (no se concatenan)."""
    result = copy.deepcopy(base)
    for k, v in override.items():
        if k in result and isinstance(result[k], dict) and isinstance(v, dict):
            result[k] = deep_merge(result[k], v)
        else:
            result[k] = copy.deepcopy(v)
    return result


def load_overlay_texts(lang: str = None) -> dict:
    """Carga los textos configurados desde overlay_texts_config.json o overlay_texts_config.en.json"""
    target_file = OVERLAY_TEXTS_EN_FILE if lang == "en" and OVERLAY_TEXTS_EN_FILE.exists() else OVERLAY_TEXTS_FILE
    if target_file.exists():
        try:
            with open(target_file, "r", encoding="utf-8") as f:
                data = json.load(f)
                return deep_merge(DEFAULT_OVERLAY_TEXTS, data)
        except Exception as e:
            logger.warning(f"Error leyendo {target_file.name}: {e}")

    return json.loads(json.dumps(DEFAULT_OVERLAY_TEXTS))


def build_config_payload(texts: dict) -> dict:
    """Textos + estado unificado v5 (`design_service`), incrustado en `config.js`."""
    payload = dict(texts)
    try:
        from server.services import design_service
        design = design_service.get_state_payload()
        g = (design.get("state") or {}).get("global") or {}
        payload["activeTheme"] = g.get("theme", "maker")
        payload["activeShape"] = g.get("shape", "maker_blueprint")
        payload["globalThemeActive"] = True
        payload["designState"] = design
    except Exception as exc:  # nunca debe romper el guardado de textos
        logger.warning(f"No se pudo leer design_state para config.js: {exc}")
        payload.setdefault("designState", {})
    payload.setdefault("overlayThemes", {})
    payload.setdefault("overlayShapes", {})
    payload.setdefault("overlayThemeExplicit", {})
    payload.setdefault("defaultOverlayThemes", {})
    payload.setdefault("themeArchetypes", {})
    return payload


def build_theme_catalog() -> dict:
    """Resumen ligero del catálogo v5 desde `design_service`."""
    from server.services import design_service
    cat = design_service.get_catalog_payload()
    return {
        "packs": [
            {
                "id": p["id"],
                "defaultTheme": p["defaultTheme"],
                "defaultShape": p["defaultShape"],
                "themes": [t["id"] for t in p.get("themes", [])],
            }
            for p in cat.get("packs", [])
        ],
    }


def write_config_js(texts: "dict | None" = None) -> None:
    """(Re)genera `config.js` con los textos y el estado actual de escenas/temas."""
    if texts is None:
        texts = load_overlay_texts()
    json_str = json.dumps(build_config_payload(texts), indent=2, ensure_ascii=False)
    js_content = f"""/**
 * ====================================================================
 * OPEN STREAM SUITE — CONFIGURACIÓN CENTRALIZADA DE OVERLAYS Y ESCENAS
 * ====================================================================
 * Generado automáticamente por el panel de control Open Stream Suite.
 * Modifica desde el panel web o directamente en este archivo.
 */

window.OSS_CONFIG = {json_str};
window.TALLER_CONFIG = window.OSS_CONFIG;  // alias de compatibilidad hacia atrás
"""
    try:
        atomic_write_text(CONFIG_JS_FILE, js_content)
        logger.info("✓ config.js regenerado con los textos actualizados")
    except Exception as e:
        logger.warning(f"Error actualizando config.js: {e}")


def _deep_merge_texts(base: dict, incoming: dict) -> dict:
    """Mezcla los textos del panel sobre los existentes sin borrar secciones.

    El formulario del panel sólo envía las secciones que edita; antes el guardado
    reemplazaba el archivo completo y eliminaba `cozy`, `oss`, `pomodoro`,
    `victory`, `art` y `speedrun`.
    """
    out = dict(base or {})
    for key, value in (incoming or {}).items():
        if isinstance(value, dict) and isinstance(out.get(key), dict):
            out[key] = _deep_merge_texts(out[key], value)
        else:
            out[key] = value
    return out


def save_overlay_texts_to_disk(texts: dict, replace: bool = False) -> dict:
    """Guarda los textos en overlay_texts_config.json y regenera config.js."""
    merged = texts
    try:
        existing = {}
        if OVERLAY_TEXTS_FILE.exists():
            existing = json.loads(OVERLAY_TEXTS_FILE.read_text(encoding="utf-8"))
        merged = texts if replace else _deep_merge_texts(existing, texts)
        atomic_write_json(OVERLAY_TEXTS_FILE, merged)
    except Exception as e:
        logger.warning(f"Error guardando overlay_texts_config.json: {e}")
    write_config_js(merged)
    return merged


def sync_config_js_state() -> None:
    """Regenera config.js si le falta designState."""
    try:
        current = CONFIG_JS_FILE.read_text(encoding="utf-8") if CONFIG_JS_FILE.exists() else ""
    except Exception:
        current = ""
    if "designState" in current:
        return
    write_config_js()


def reset_overlay_texts(section: str = "all", scene_key: str = None) -> dict:
    """Restaura los textos de overlays globalmente o para una sección/escena específica"""
    current_texts = load_overlay_texts()
    if section == "all":
        current_texts = copy.deepcopy(DEFAULT_OVERLAY_TEXTS)
    else:
        if section in DEFAULT_OVERLAY_TEXTS:
            current_texts[section] = copy.deepcopy(DEFAULT_OVERLAY_TEXTS[section])
        if "customScenes" in current_texts:
            targets = {section}
            if scene_key:
                targets.add(scene_key)
            for t in targets:
                current_texts["customScenes"].pop(t, None)
                for k in list(current_texts["customScenes"].keys()):
                    if k == t or k.startswith(t) or t.startswith(k):
                        current_texts["customScenes"].pop(k, None)

    save_overlay_texts_to_disk(current_texts, replace=True)
    return current_texts


def build_theme_palette() -> dict:
    """Paleta desde `design_service` (compatibilidad transitoria hasta purga Fase 6)."""
    from server.services import design_service
    out = {}
    for pack in design_service.load_packs():
        for t in pack.get("themes", []):
            out[t["id"]] = {"pack": pack["id"], "name": t["name"], "colors": t["colors"]}
    return out


def build_theme_bootstrap() -> dict:
    """Bootstrap unificado backed by `design_service` hasta refactor de widgets/alertas en Fases 4-5."""
    from server.services import design_service
    payload = design_service.get_state_payload()
    g = (payload.get("state") or {}).get("global") or {}
    return {
        "globalThemeActive": True,
        "activeTheme": g.get("theme", "maker"),
        "activeShape": g.get("shape", "maker_blueprint"),
        "overlayThemes": {},
        "overlayShapes": {},
        "overlayThemeExplicit": {},
        "defaultOverlayThemes": {},
        "themeArchetypes": {},
        "shapeArchetypes": {},
        "designState": payload,
    }
