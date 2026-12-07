"""
server/services/design_service.py — Motor unificado de diseño v5 (Tema × Forma × Overrides).

Fuente única de verdad para:
  1. Packs de temas (`streamthemes/<Pack>/styles/*/theme.json`), compilados en
     `core/generated/themes.css` (solo paleta cromática `--th-*`).
  2. Formas físicas recoloreables (`streamthemes/<Pack>/shapes.json` + `shapes.css`),
     compiladas en `core/generated/shapes.css` con validación estricta (cero
     colores hex literales, cero `!important`, cero wildcards de fuente).
  3. Estado persistente único en `app/design_state.json` (`global`, `targets`,
     `fusions`) y difusión en vivo vía WebSocket (`design_update`).
"""
from __future__ import annotations

import hashlib
import io
import json
import re
import shutil
import zipfile
from pathlib import Path
from typing import Any, Optional

from server.config import BASE_DIR, logger
from server.services import scenes_catalog
from server.services.fs_utils import atomic_write_json, lock_for
from server.services.validation_utils import (
    METADATA_DESC_MAX,
    METADATA_NAME_MAX,
    sanitize_metadata_text,
)
from server.state import system

STREAMTHEMES_DIR = BASE_DIR / "streamthemes"
DESIGN_STATE_FILE = BASE_DIR / "design_state.json"
CORE_GENERATED_DIR = BASE_DIR / "core" / "generated"
THEMES_CSS_OUT = CORE_GENERATED_DIR / "themes.css"
SHAPES_CSS_OUT = CORE_GENERATED_DIR / "shapes.css"
BACKDROPS_CSS_OUT = CORE_GENERATED_DIR / "backdrops.css"
USER_PALETTES_PACK_ID = "Mis_Paletas"

SAFE_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
HEX_COLOR_RE = re.compile(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$")
RGBA_COLOR_RE = re.compile(r"^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$")
HEX_IN_CSS_RE = re.compile(r"#[0-9a-fA-F]{3,8}\b")
SAFE_FONT_RE = re.compile(r"^[a-zA-Z0-9\s,'\"_-]{1,120}$")
FORBIDDEN_CSS_TOKENS = ("url(", "expression(", ";", "{", "}", "<", ">", "\x00", "\\")
VALID_BORDER_STYLES = {"solid", "dashed", "dotted", "double", "none"}

WIDGET_DEFS = [
    {"id": "chat", "name": "Chat en Pantalla", "icon": "💬", "url": "/widgets/chat/index.html"},
    {"id": "timer", "name": "Temporizador & Pomodoro", "icon": "⏱️", "url": "/widgets/timer/index.html"},
    {"id": "goal", "name": "Barra de Metas", "icon": "🎯", "url": "/widgets/goal/index.html"},
    {"id": "ticker", "name": "Ticker & Noticias", "icon": "📰", "url": "/widgets/ticker/index.html"},
    {"id": "shoutout", "name": "Shoutout Streamer", "icon": "📣", "url": "/widgets/shoutout/index.html"},
    {"id": "promo", "name": "Promos & Productos", "icon": "🛍️", "url": "/widgets/promo/index.html"},
]

ALERT_DEFS = [
    {"id": "card", "targetId": "alert:card", "name": "Tarjeta de Alerta (Card)", "icon": "🪪"},
    {"id": "banner", "targetId": "alert:banner", "name": "Banner de Alerta (Lower Third)", "icon": "🏷️"},
]

BACKDROP_PRESETS = [
    {"id": "none", "name": "Sin fondo (Transparente OBS)", "icon": "🚫"},
    {"id": "studio_slate", "name": "Plató & Focos de Estudio", "icon": "🎙️"},
    {"id": "carbon_mesh", "name": "Fibra de Carbono 3D", "icon": "🕸️"},
    {"id": "cyber_grid", "name": "Horizonte Retro & Rejilla", "icon": "🌆"},
    {"id": "warm_paper", "name": "Cuaderno Rayado Artesanal", "icon": "📜"},
    {"id": "pcb_traces", "name": "Pistas y Vías PCB", "icon": "📟"},
    {"id": "aurora_glow", "name": "Aurora Boreal Estrellada", "icon": "🌌"},
    {"id": "lofi_sunset", "name": "Ventana Atardecer Lo-Fi", "icon": "🌅"},
    {"id": "minimal_vignette", "name": "Galería Editorial Semitono", "icon": "🎬"},
]

CORE_BACKDROPS_CSS = """/* Fondos Base de Estudio — Recoloreables con var(--oss-*) sin colores hex */
.oss-backdrop-preset-studio_slate {
  background-color: var(--oss-bg);
  background-image:
    conic-gradient(from 155deg at 18% -8%, color-mix(in srgb, var(--oss-accent) 28%, transparent) 0deg, transparent 54deg),
    conic-gradient(from 205deg at 82% -8%, color-mix(in srgb, var(--oss-accent-2) 24%, transparent) 0deg, transparent 54deg),
    radial-gradient(ellipse at 50% 0%, color-mix(in srgb, var(--oss-surface-raw) 68%, transparent) 0%, transparent 64%);
}

.oss-backdrop-preset-carbon_mesh {
  background-color: var(--oss-bg);
  background-image:
    linear-gradient(125deg, color-mix(in srgb, var(--oss-accent) 16%, transparent) 0%, transparent 48%),
    linear-gradient(27deg, color-mix(in srgb, var(--oss-surface-raw) 78%, var(--oss-bg)) 5px, transparent 5px),
    linear-gradient(207deg, color-mix(in srgb, var(--oss-surface-raw) 78%, var(--oss-bg)) 5px, transparent 5px),
    linear-gradient(27deg, color-mix(in srgb, var(--oss-accent-2) 22%, transparent) 5px, transparent 5px),
    linear-gradient(207deg, color-mix(in srgb, var(--oss-accent) 22%, transparent) 5px, transparent 5px);
  background-position: 0 0, 0 0, 10px 5px, 0 1px, 10px 6px;
  background-size: 100% 100%, 20px 10px, 20px 10px, 20px 10px, 20px 10px;
}

.oss-backdrop-preset-cyber_grid {
  background-color: var(--oss-bg);
  background-image:
    radial-gradient(ellipse 68% 28% at 50% 56%, color-mix(in srgb, var(--oss-accent-2) 44%, transparent) 0%, transparent 72%),
    linear-gradient(180deg, transparent 0%, transparent 55%, color-mix(in srgb, var(--oss-accent-2) 78%, transparent) 56%, color-mix(in srgb, var(--oss-accent) 42%, transparent) 58%, transparent 60%),
    linear-gradient(to right, color-mix(in srgb, var(--oss-accent) 30%, transparent) 1px, transparent 1px),
    linear-gradient(to bottom, color-mix(in srgb, var(--oss-accent-2) 24%, transparent) 1px, transparent 1px);
  background-position: 0 0, 0 0, 0 56%, 0 56%;
  background-size: 100% 100%, 100% 100%, 56px 56px, 56px 56px;
}

.oss-backdrop-preset-warm_paper {
  background-color: color-mix(in srgb, var(--oss-surface-raw) 64%, var(--oss-bg));
  background-image:
    radial-gradient(circle at 78% 18%, color-mix(in srgb, var(--oss-accent-2) 24%, transparent) 0%, transparent 52%),
    linear-gradient(90deg, transparent 0, transparent 74px, color-mix(in srgb, var(--oss-accent-2) 38%, transparent) 74px, color-mix(in srgb, var(--oss-accent-2) 38%, transparent) 76px, transparent 76px, transparent 81px, color-mix(in srgb, var(--oss-accent-2) 22%, transparent) 81px, color-mix(in srgb, var(--oss-accent-2) 22%, transparent) 82px, transparent 82px),
    repeating-linear-gradient(0deg, transparent 0, transparent 35px, color-mix(in srgb, var(--oss-accent) 18%, transparent) 35px, color-mix(in srgb, var(--oss-accent) 18%, transparent) 36px),
    repeating-linear-gradient(45deg, color-mix(in srgb, var(--oss-text) 3%, transparent) 0 2px, transparent 2px 6px);
}

.oss-backdrop-preset-pcb_traces {
  background-color: var(--oss-bg);
  background-image:
    radial-gradient(ellipse at 18% 14%, color-mix(in srgb, var(--oss-accent-2) 18%, transparent) 0%, transparent 48%),
    radial-gradient(ellipse at 86% 84%, color-mix(in srgb, var(--oss-accent) 16%, transparent) 0%, transparent 52%),
    radial-gradient(circle, var(--oss-bg) 0 5px, var(--oss-accent-2) 5.5px, var(--oss-accent-2) 8px, transparent 8.5px),
    radial-gradient(circle, var(--oss-bg) 0 5px, var(--oss-accent) 5.5px, var(--oss-accent) 8px, transparent 8.5px),
    linear-gradient(135deg, transparent 48.2%, color-mix(in srgb, var(--oss-accent) 28%, transparent) 48.8%, color-mix(in srgb, var(--oss-accent) 28%, transparent) 50.2%, transparent 50.8%),
    linear-gradient(45deg, transparent 48.4%, color-mix(in srgb, var(--oss-accent-2) 22%, transparent) 49%, color-mix(in srgb, var(--oss-accent-2) 22%, transparent) 50.2%, transparent 50.8%);
  background-position: 0 0, 0 0, 64px 64px, 194px 194px, 0 0, 0 0;
  background-size: 100% 100%, 100% 100%, 260px 260px, 260px 260px, 260px 260px, 260px 260px;
}

.oss-backdrop-preset-aurora_glow {
  background-color: var(--oss-bg);
  background-image:
    radial-gradient(circle, color-mix(in srgb, var(--oss-text) 55%, transparent) 1.2px, transparent 1.6px),
    radial-gradient(circle, color-mix(in srgb, var(--oss-accent) 55%, transparent) 1px, transparent 1.4px),
    conic-gradient(from 215deg at 22% 88%, color-mix(in srgb, var(--oss-accent) 38%, transparent) 0deg, transparent 62deg, color-mix(in srgb, var(--oss-accent-2) 34%, transparent) 115deg, transparent 180deg),
    linear-gradient(122deg, transparent 18%, color-mix(in srgb, var(--oss-accent) 30%, transparent) 42%, color-mix(in srgb, var(--oss-accent-2) 28%, transparent) 64%, transparent 86%);
  background-position: 0 0, 34px 28px, 0 0, 0 0;
  background-size: 92px 92px, 138px 138px, 100% 100%, 100% 100%;
}

.oss-backdrop-preset-lofi_sunset {
  background-color: var(--oss-bg);
  background-image:
    repeating-linear-gradient(128deg, transparent 0 42px, color-mix(in srgb, var(--oss-bg) 42%, transparent) 42px 58px),
    radial-gradient(circle at 72% 46%, color-mix(in srgb, var(--oss-accent-2) 62%, var(--oss-accent)) 0, color-mix(in srgb, var(--oss-accent) 52%, transparent) 15%, transparent 15.5%),
    repeating-linear-gradient(0deg, transparent 0 11px, color-mix(in srgb, var(--oss-bg) 34%, transparent) 11px 15px),
    linear-gradient(175deg, color-mix(in srgb, var(--oss-accent-2) 32%, var(--oss-bg)) 0%, color-mix(in srgb, var(--oss-surface-raw) 76%, var(--oss-bg)) 52%, color-mix(in srgb, var(--oss-accent) 28%, var(--oss-bg)) 100%);
}

.oss-backdrop-preset-minimal_vignette {
  background-color: var(--oss-bg);
  background-image:
    linear-gradient(to right, color-mix(in srgb, var(--oss-border) 42%, transparent) 0, color-mix(in srgb, var(--oss-border) 42%, transparent) 100%),
    radial-gradient(circle at 50% 44%, color-mix(in srgb, var(--oss-surface-raw) 82%, var(--oss-bg)) 0%, transparent 68%),
    linear-gradient(135deg, color-mix(in srgb, var(--oss-accent) 12%, transparent) 0%, transparent 45%, color-mix(in srgb, var(--oss-accent-2) 10%, transparent) 100%);
  background-position: center 22px, 0 0, 0 0;
  background-size: calc(100% - 72px) 1px, 100% 100%, 100% 100%;
  background-repeat: no-repeat, no-repeat, no-repeat;
}
"""

_UNSET = object()

DEFAULT_GLOBAL_BACKDROP = {
    "mode": "none",
    "opacity": 100,
    "blur": 0,
    "dimmer": 0,
}

OFFLINE_FONTS = [
    {"value": "", "label": "— Según Forma activa —"},
    {"value": "'Inter', sans-serif", "label": "Inter (Limpia moderna)"},
    {"value": "'Outfit', sans-serif", "label": "Outfit (Geométrica display)"},
    {"value": "'JetBrains Mono', monospace", "label": "JetBrains Mono (Técnica / Código)"},
    {"value": "'Fira Code', monospace", "label": "Fira Code (Monoespacio terminal)"},
    {"value": "'Share Tech Mono', monospace", "label": "Share Tech Mono (eSports / HUD)"},
    {"value": "'Rajdhani', sans-serif", "label": "Rajdhani (Sci-Fi compacta)"},
    {"value": "'Orbitron', sans-serif", "label": "Orbitron (Futurista)"},
    {"value": "'Comfortaa', cursive, sans-serif", "label": "Comfortaa (Redondeada cozy)"},
    {"value": "'Quicksand', sans-serif", "label": "Quicksand (Suave orgánica)"},
    {"value": "'Cinzel', 'Georgia', serif", "label": "Cinzel (Fantasía / Clásica)"},
    {"value": "'Impact', 'Arial Black', sans-serif", "label": "Impact (Cómic / Manga)"},
]


def _read_json(path: Path) -> Any:
    try:
        if path.is_file():
            return json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:
        logger.warning(f"No se pudo leer JSON {path}: {exc}")
    return None


def _hex_to_rgb(hex_str: str) -> Optional[tuple[int, int, int]]:
    if not isinstance(hex_str, str):
        return None
    s = hex_str.strip()
    if not re.match(r"^#[0-9a-fA-F]{6}$", s):
        if re.match(r"^#[0-9a-fA-F]{3}$", s):
            s = "#" + "".join(ch * 2 for ch in s[1:])
        else:
            return None
    return int(s[1:3], 16), int(s[3:5], 16), int(s[5:7], 16)


def _rgba_from_hex(hex_str: str, alpha: float, fallback: str) -> str:
    rgb = _hex_to_rgb(hex_str)
    if not rgb:
        return fallback
    return f"rgba({rgb[0]}, {rgb[1]}, {rgb[2]}, {alpha:.2f})"


def _normalize_theme_colors(raw: dict) -> dict:
    """Extrae la paleta cromática limpia de theme.json (formato v5 o legacy)."""
    colors = dict(raw.get("colors") or {})
    toks = raw.get("tokens") or {}

    bg = str(colors.get("bg") or raw.get("bgDark") or toks.get("--color-bg-dark") or "#0f1419").strip()
    surface = str(colors.get("surface") or raw.get("panelBg") or toks.get("--color-panel-bg") or "#1a222b").strip()
    bar_bg = str(colors.get("barBg") or surface).strip()
    cam_bg = str(colors.get("camBg") or surface).strip()
    text = str(colors.get("text") or raw.get("textLight") or toks.get("--color-text-light") or "#f1f5f9").strip()
    text_muted = str(colors.get("textMuted") or raw.get("textDim") or toks.get("--color-text-dim") or "#94a3b8").strip()
    accent = str(colors.get("accent") or raw.get("accentCyan") or toks.get("--color-accent-cyan") or "#57d6c4").strip()
    accent2 = str(colors.get("accent2") or raw.get("accentOrange") or toks.get("--color-accent-orange") or "#ff783f").strip()

    default_border = _rgba_from_hex(accent, 0.45, accent)
    border = str(colors.get("border") or toks.get("--color-border-cyan-bright") or toks.get("--color-border-cyan") or default_border).strip()
    # Evitar bordes casi transparentes cuando la forma necesita contorno visible
    if border.startswith("rgba(") and border.endswith(")") and ", 0." in border:
        try:
            alpha_part = float(border.rsplit(",", 1)[1].rstrip(" )"))
            if alpha_part < 0.35:
                border = accent
        except ValueError:
            pass

    glow_raw = colors.get("glow") or toks.get("--theme-glow")
    if glow_raw:
        glow = str(glow_raw).strip()
        if glow.lower() == "none":
            glow = "0 0 0 transparent"
    elif "glowIntensity" in raw and raw.get("glowIntensity") is not None:
        gi = int(raw.get("glowIntensity") or 0)
        if gi <= 0:
            glow = "0 0 0 transparent"
        else:
            radius = max(4, min(14, round(gi * 0.22)))
            alpha = min(0.4, max(0.14, gi / 180.0))
            glow = f"0 0 {radius}px {_rgba_from_hex(accent, alpha, accent)}"
    else:
        glow = "0 0 0 transparent"

    shadow = str(colors.get("shadow") or toks.get("--panel-shadow") or "0 10px 28px rgba(0, 0, 0, 0.45)").strip()

    return {
        "bg": bg,
        "surface": surface,
        "barBg": bar_bg,
        "camBg": cam_bg,
        "text": text,
        "textMuted": text_muted,
        "accent": accent,
        "accent2": accent2,
        "border": border,
        "glow": glow,
        "shadow": shadow,
    }


def _normalize_shape(raw: dict, pack_id: str) -> Optional[dict]:
    if not isinstance(raw, dict):
        return None
    sid = str(raw.get("id") or "").strip()
    if not sid or not SAFE_ID_RE.match(sid):
        return None
    geom = raw.get("geometry") or {}
    radius = str(raw.get("radius") or geom.get("panelRadius") or "12px").strip()
    if radius == "0":
        radius = "0px"
    clip = str(raw.get("clip") or geom.get("panelClipPath") or "none").strip()
    bar_clip = str(raw.get("barClip") or "").strip()
    border_width = str(raw.get("borderWidth") or geom.get("borderWidth") or "1.5px").strip()
    border_style = str(raw.get("borderStyle") or geom.get("borderStyle") or "solid").strip()
    blur = str(raw.get("blur") or geom.get("blur") or "blur(14px)").strip()
    font_display = str(raw.get("fontDisplay") or "'Outfit', sans-serif").strip()
    font_body = str(raw.get("fontBody") or "'Inter', sans-serif").strip()
    tokens = {
        "radius": radius,
        "clip": clip,
        "borderWidth": border_width,
        "borderStyle": border_style,
        "blur": blur,
        "fontDisplay": font_display,
        "fontBody": font_body,
    }
    if bar_clip:
        tokens["barClip"] = bar_clip

    rec_theme = str(raw.get("recommendedTheme") or geom.get("recommendedTheme") or "").strip()
    raw_preset_label = raw.get("presetLabel") or geom.get("presetLabel") or ""
    preset_label = ""
    if raw_preset_label:
        try:
            preset_label = sanitize_metadata_text(
                raw_preset_label, "Etiqueta preset", max_length=METADATA_NAME_MAX, default=""
            )
        except ValueError:
            preset_label = ""

    try:
        sh_name = sanitize_metadata_text(
            raw.get("name") or sid, "Nombre de forma", max_length=METADATA_NAME_MAX, default=sid
        )
    except ValueError:
        sh_name = sid
    try:
        sh_icon = sanitize_metadata_text(raw.get("icon") or "◈", "Icono de forma", max_length=8, default="◈")
    except ValueError:
        sh_icon = "◈"
    try:
        sh_desc = sanitize_metadata_text(
            raw.get("description") or "", "Descripción de forma", max_length=METADATA_DESC_MAX, default=""
        )
    except ValueError:
        sh_desc = ""

    out = {
        "id": sid,
        "packId": pack_id,
        "name": sh_name,
        "icon": sh_icon,
        "description": sh_desc,
        "tokens": tokens,
    }
    if rec_theme and SAFE_ID_RE.match(rec_theme):
        out["recommendedTheme"] = rec_theme
    if preset_label:
        out["presetLabel"] = preset_label
    return out


def validate_shape_css(css_text: str, source_name: str) -> list[str]:
    """Garantiza cero `!important`, cero hex literales y cero wildcards de fuente en shapes.css."""
    problems: list[str] = []
    clean = re.sub(r"/\*.*?\*/", "", css_text, flags=re.S)
    if "!important" in clean.lower():
        problems.append(f"{source_name}: contiene '!important' (prohibido en v5)")
    hex_matches = HEX_IN_CSS_RE.findall(clean)
    if hex_matches:
        problems.append(f"{source_name}: contiene colores hex literales {hex_matches[:4]} (debe usar var(--oss-*))")
    if "*:not(" in clean or re.search(r"(^|[\s,}])\*\s*\{", clean):
        problems.append(f"{source_name}: contiene wildcard '*' que machaca tipografías")
    return problems


def load_packs() -> list[dict]:
    """Escanea `streamthemes/*/` y devuelve packs con temas (paletas) y formas (geometría)."""
    packs: list[dict] = []
    if not STREAMTHEMES_DIR.is_dir():
        return packs

    for pack_dir in sorted(p for p in STREAMTHEMES_DIR.iterdir() if p.is_dir()):
        pack_id = pack_dir.name
        if pack_id.startswith("."):
            continue
        meta = _read_json(pack_dir / "pack.json")
        if not isinstance(meta, dict):
            meta = {}

        # Temas desde styles/*/theme.json
        themes: list[dict] = []
        styles_dir = pack_dir / "styles"
        if styles_dir.is_dir():
            for tdir in sorted(d for d in styles_dir.iterdir() if d.is_dir()):
                tmeta = _read_json(tdir / "theme.json")
                if not isinstance(tmeta, dict):
                    continue
                tid = str(tmeta.get("id") or tdir.name).strip()
                if not SAFE_ID_RE.match(tid):
                    continue
                themes.append({
                    "id": tid,
                    "packId": pack_id,
                    "name": str(tmeta.get("name") or tid),
                    "badge": str(tmeta.get("badge") or tid.upper()),
                    "desc": str(tmeta.get("desc") or tmeta.get("description") or ""),
                    "colors": _normalize_theme_colors(tmeta),
                    "custom": bool(tmeta.get("custom", False)),
                })

        # Formas desde shapes.json (prioritario) o pack.json["shapes"]
        shapes_doc = _read_json(pack_dir / "shapes.json")
        raw_shapes = (shapes_doc.get("shapes") if isinstance(shapes_doc, dict) else None) or meta.get("shapes") or []
        shapes: list[dict] = []
        for rs in raw_shapes:
            sh = _normalize_shape(rs, pack_id)
            if sh is not None:
                shapes.append(sh)

        # Presets declarativos opcionales del pack en pack.json
        presets: list[dict] = []
        raw_presets = meta.get("presets") if isinstance(meta.get("presets"), list) else []
        for rp in raw_presets:
            if not isinstance(rp, dict):
                continue
            ptheme = str(rp.get("theme") or "").strip()
            pshape = str(rp.get("shape") or "").strip()
            pid_val = str(rp.get("id") or f"{ptheme}_{pshape}").strip()
            if not (SAFE_ID_RE.match(ptheme) and SAFE_ID_RE.match(pshape) and SAFE_ID_RE.match(pid_val)):
                continue
            try:
                plabel = sanitize_metadata_text(
                    rp.get("label") or pid_val, "Preset del pack", max_length=METADATA_NAME_MAX, default=pid_val
                )
            except ValueError:
                continue
            presets.append({
                "id": pid_val,
                "label": plabel,
                "theme": ptheme,
                "shape": pshape,
            })

        # Fondos declarativos opcionales del pack en backdrops.json o pack.json["backdrops"]
        bd_doc = _read_json(pack_dir / "backdrops.json")
        raw_backdrops = (bd_doc.get("backdrops") if isinstance(bd_doc, dict) else None) or meta.get("backdrops") or []
        backdrops: list[dict] = []
        for rb in raw_backdrops:
            if not isinstance(rb, dict):
                continue
            bid = str(rb.get("id") or "").strip()
            if not bid or bid == "none" or not SAFE_ID_RE.match(bid):
                continue
            try:
                bname = sanitize_metadata_text(rb.get("name") or bid, "Nombre de fondo", max_length=METADATA_NAME_MAX, default=bid)
                bicon = sanitize_metadata_text(rb.get("icon") or "✨", "Icono de fondo", max_length=8, default="✨")
                bdesc = sanitize_metadata_text(rb.get("description") or "", "Descripción de fondo", max_length=METADATA_DESC_MAX, default="")
            except ValueError:
                continue
            backdrops.append({
                "id": bid,
                "packId": pack_id,
                "name": bname,
                "icon": bicon,
                "description": bdesc,
            })

        packs.append({
            "id": pack_id,
            "name": str(meta.get("name") or pack_id),
            "icon": str(meta.get("icon") or "🎨"),
            "badge": str(meta.get("badge") or f"{len(themes)} TEMAS"),
            "description": str(meta.get("description") or ""),
            "version": str(meta.get("version") or "5.0.0"),
            "author": str(meta.get("author") or "Open Stream Suite"),
            "defaultTheme": str(meta.get("defaultTheme") or (themes[0]["id"] if themes else "")),
            "defaultShape": str(meta.get("defaultShape") or (shapes[0]["id"] if shapes else "")),
            "themes": themes,
            "shapes": shapes,
            "backdrops": backdrops,
            "presets": presets,
            "dir": str(pack_dir),
        })
    return packs


def build_themes_css(packs: list[dict]) -> str:
    lines = [
        "/* GENERADO AUTOMÁTICAMENTE POR design_service.py — NO EDITAR A MANO */",
        "/* Eje Color exclusivo (--th-*); cascada limpia sin prioridades forzadas. */\n",
    ]
    for pack in packs:
        for theme in pack["themes"]:
            c = theme["colors"]
            lines.append(f':root[data-theme="{theme["id"]}"] {{')
            lines.append(f'  --th-bg: {c["bg"]};')
            lines.append(f'  --th-surface: {c["surface"]};')
            lines.append(f'  --th-bar-bg: {c["barBg"]};')
            lines.append(f'  --th-cam-bg: {c["camBg"]};')
            lines.append(f'  --th-text: {c["text"]};')
            lines.append(f'  --th-text-muted: {c["textMuted"]};')
            lines.append(f'  --th-accent: {c["accent"]};')
            lines.append(f'  --th-accent-2: {c["accent2"]};')
            lines.append(f'  --th-border: {c["border"]};')
            lines.append(f'  --th-glow: {c["glow"]};')
            lines.append(f'  --th-shadow: {c["shadow"]};')
            lines.append("}\n")
    return "\n".join(lines)


def build_shapes_css(packs: list[dict]) -> tuple[str, list[str]]:
    parts = [
        "/* GENERADO AUTOMÁTICAMENTE POR design_service.py — NO EDITAR A MANO */",
        "/* Geometría y decoración física recoloreable (--sh-* + var(--oss-*)). */\n",
    ]
    problems: list[str] = []

    for pack in packs:
        for sh in pack["shapes"]:
            t = sh["tokens"]
            parts.append(f':root[data-shape="{sh["id"]}"] {{')
            parts.append(f'  --sh-radius: {t["radius"]};')
            parts.append(f'  --sh-clip: {t["clip"]};')
            if t.get("barClip"):
                parts.append(f'  --sh-bar-clip: {t["barClip"]};')
            parts.append(f'  --sh-border-width: {t["borderWidth"]};')
            parts.append(f'  --sh-border-style: {t["borderStyle"]};')
            parts.append(f'  --sh-blur: {t["blur"]};')
            parts.append(f'  --sh-font-display: {t["fontDisplay"]};')
            parts.append(f'  --sh-font-body: {t["fontBody"]};')
            parts.append("}\n")

    for pack in packs:
        css_file = Path(pack["dir"]) / "shapes.css"
        if not css_file.is_file():
            continue
        css_body = css_file.read_text(encoding="utf-8").strip()
        if not css_body:
            continue
        problems.extend(validate_shape_css(css_body, f"{pack['id']}/shapes.css"))
        parts.append(f"/* === Pack: {pack['id']} === */")
        parts.append(css_body + "\n")

    return "\n".join(parts), problems


def build_backdrops_css(packs: list[dict]) -> tuple[str, list[str]]:
    parts = [
        "/* GENERADO AUTOMÁTICAMENTE POR design_service.py — NO EDITAR A MANO */",
        "/* Fondos Base + Fondos declarativos de cada Pack (100% recoloreables con var(--oss-*)). */\n",
        CORE_BACKDROPS_CSS.strip() + "\n",
    ]
    problems: list[str] = validate_shape_css(CORE_BACKDROPS_CSS, "CORE_BACKDROPS_CSS")

    for pack in packs:
        bd_file = Path(pack["dir"]) / "backdrops.css"
        if not bd_file.is_file():
            continue
        css_body = bd_file.read_text(encoding="utf-8").strip()
        if not css_body:
            continue
        problems.extend(validate_shape_css(css_body, f"{pack['id']}/backdrops.css"))
        parts.append(f"/* === Pack Backdrops: {pack['id']} === */")
        parts.append(css_body + "\n")

    return "\n".join(parts), problems


_ASSETS_VERSION: str = ""


def _compute_assets_version() -> str:
    h = hashlib.sha1()
    for path in (THEMES_CSS_OUT, SHAPES_CSS_OUT, BACKDROPS_CSS_OUT):
        if path.is_file():
            h.update(path.read_bytes())
    return h.hexdigest()[:12]


def get_assets_version() -> str:
    global _ASSETS_VERSION
    if not _ASSETS_VERSION:
        _ASSETS_VERSION = _compute_assets_version()
    return _ASSETS_VERSION


def build_assets(*, strict: bool = False) -> dict:
    """Compila `app/core/generated/{themes, shapes, backdrops}.css` y valida contratos."""
    packs = load_packs()
    CORE_GENERATED_DIR.mkdir(parents=True, exist_ok=True)

    themes_css = build_themes_css(packs)
    shapes_css, problems = build_shapes_css(packs)
    backdrops_css, bd_problems = build_backdrops_css(packs)
    problems.extend(bd_problems)

    if strict and problems:
        raise ValueError("; ".join(problems))
    if problems:
        for p in problems:
            logger.warning(f"[design_service] Validación estética: {p}")

    changed = False
    for out_path, content in (
        (THEMES_CSS_OUT, themes_css),
        (SHAPES_CSS_OUT, shapes_css),
        (BACKDROPS_CSS_OUT, backdrops_css),
    ):
        prev = out_path.read_text(encoding="utf-8") if out_path.is_file() else None
        if prev != content:
            tmp = out_path.with_suffix(".tmp")
            tmp.write_text(content, encoding="utf-8")
            tmp.replace(out_path)
            changed = True

    globals()["_ASSETS_VERSION"] = _compute_assets_version()

    return {
        "changed": changed,
        "packs": len(packs),
        "themes": sum(len(p["themes"]) for p in packs),
        "shapes": sum(len(p["shapes"]) for p in packs),
        "backdrops": len(BACKDROP_PRESETS) - 1 + sum(len(p.get("backdrops", [])) for p in packs),
        "problems": problems,
    }


def _latest_manifest_mtime() -> float:
    latest = 0.0
    if not STREAMTHEMES_DIR.is_dir():
        return latest
    for p in STREAMTHEMES_DIR.rglob("*"):
        if p.name in ("pack.json", "shapes.json", "shapes.css", "backdrops.json", "backdrops.css", "theme.json") and p.is_file():
            mt = p.stat().st_mtime
            if mt > latest:
                latest = mt
    return latest


def sync_if_stale() -> bool:
    if not THEMES_CSS_OUT.is_file() or not SHAPES_CSS_OUT.is_file() or not BACKDROPS_CSS_OUT.is_file():
        return build_assets()["changed"]
    gen_mtime = min(
        THEMES_CSS_OUT.stat().st_mtime,
        SHAPES_CSS_OUT.stat().st_mtime,
        BACKDROPS_CSS_OUT.stat().st_mtime,
    )
    if _latest_manifest_mtime() > gen_mtime:
        return build_assets()["changed"]
    return False


# =====================================================================
# VALIDACIÓN Y SANITIZACIÓN DE OVERRIDES & ESTADO
# =====================================================================

def _is_valid_color(val: Any) -> bool:
    if not isinstance(val, str):
        return False
    s = val.strip()
    if s.lower() == "transparent":
        return True
    return bool(HEX_COLOR_RE.match(s) or RGBA_COLOR_RE.match(s))


def sanitize_overrides(raw: Any) -> dict:
    if not isinstance(raw, dict):
        return {}
    out: dict[str, Any] = {}
    color_map = {
        "bg": ("bg", "bgCanvas"),
        "surface": ("surface", "panelBg"),
        "barBg": ("barBg",),
        "camBg": ("camBg",),
        "text": ("text", "textPrimary"),
        "textMuted": ("textMuted",),
        "accent": ("accent", "accentPrimary"),
        "accent2": ("accent2", "accentSecondary"),
        "border": ("border", "borderColor"),
    }
    for canonical, aliases in color_map.items():
        for key in aliases:
            if key in raw and raw[key] not in (None, ""):
                if _is_valid_color(raw[key]):
                    out[canonical] = str(raw[key]).strip()
                break

    if "opacity" in raw or "panelOpacity" in raw:
        val = raw.get("opacity", raw.get("panelOpacity"))
        if val not in (None, ""):
            try:
                out["opacity"] = max(0, min(100, int(round(float(val)))))
            except (TypeError, ValueError):
                pass

    if "borderWidth" in raw and raw["borderWidth"] not in (None, ""):
        try:
            out["borderWidth"] = round(max(0.0, min(16.0, float(raw["borderWidth"]))), 2)
        except (TypeError, ValueError):
            pass

    if "borderStyle" in raw and raw["borderStyle"] not in (None, ""):
        bs = str(raw["borderStyle"]).strip().lower()
        if bs in VALID_BORDER_STYLES:
            out["borderStyle"] = bs

    if "glowIntensity" in raw and raw["glowIntensity"] not in (None, ""):
        try:
            out["glowIntensity"] = max(0, min(100, int(round(float(raw["glowIntensity"])))))
        except (TypeError, ValueError):
            pass

    if "fontScale" in raw and raw["fontScale"] not in (None, ""):
        try:
            out["fontScale"] = round(max(0.5, min(2.5, float(raw["fontScale"]))), 2)
        except (TypeError, ValueError):
            pass

    for fkey in ("fontDisplay", "fontBody"):
        if fkey in raw and raw[fkey] not in (None, ""):
            fval = str(raw[fkey]).strip()
            low = fval.lower()
            if SAFE_FONT_RE.match(fval) and not any(bad in low for bad in FORBIDDEN_CSS_TOKENS):
                out[fkey] = fval

    return out


def _clamp_int(val: Any, lo: int, hi: int, default: int) -> int:
    try:
        return max(lo, min(hi, int(round(float(val)))))
    except Exception:
        return default


def sanitize_backdrop(raw: Any) -> Optional[dict]:
    if raw is None or not isinstance(raw, dict):
        return None
    if raw.get("inherit") is True:
        return {"inherit": True}
    mode = str(raw.get("mode") or "none").strip().lower()
    if mode not in ("none", "solid", "gradient", "preset", "image", "video"):
        mode = "none"
    out: dict[str, Any] = {
        "mode": mode,
        "opacity": _clamp_int(raw.get("opacity"), 0, 100, 100),
        "blur": _clamp_int(raw.get("blur"), 0, 40, 0),
        "dimmer": _clamp_int(raw.get("dimmer"), 0, 90, 0),
    }
    fit = str(raw.get("fit") or "cover").strip().lower()
    if fit in ("cover", "contain"):
        out["fit"] = fit
    if mode == "solid":
        out["color"] = str(raw["color"]).strip() if _is_valid_color(raw.get("color")) else "#0B0E14"
    elif mode == "gradient":
        grad = raw.get("gradient") if isinstance(raw.get("gradient"), dict) else {}
        gtype = str(grad.get("type") or "linear").strip().lower()
        if gtype not in ("linear", "radial"):
            gtype = "linear"
        gfrom = str(grad["from"]).strip() if _is_valid_color(grad.get("from")) else "#0F172A"
        gto = str(grad["to"]).strip() if _is_valid_color(grad.get("to")) else "#1E1B4B"
        out["gradient"] = {
            "type": gtype,
            "angle": _clamp_int(grad.get("angle"), 0, 360, 135),
            "from": gfrom,
            "to": gto,
        }
    elif mode == "preset":
        preset = str(raw.get("preset") or "studio_slate").strip()
        out["preset"] = preset if SAFE_ID_RE.match(preset) else "studio_slate"
    elif mode in ("image", "video"):
        url = str(raw.get("url") or "").strip()
        if url.startswith(("/media/", "/assets/")) and ".." not in url:
            out["url"] = url
    return out


def _fallback_defaults(packs: Optional[list[dict]] = None) -> tuple[str, str]:
    loaded = packs if packs is not None else load_packs()
    has_maker = any(t["id"] == "maker" for p in loaded for t in p.get("themes", []))
    has_bp = any(s["id"] == "maker_blueprint" for p in loaded for s in p.get("shapes", []))
    first_theme = next((t["id"] for p in loaded for t in p.get("themes", [])), "maker")
    first_shape = next((s["id"] for p in loaded for s in p.get("shapes", [])), "maker_blueprint")
    return ("maker" if has_maker else first_theme, "maker_blueprint" if has_bp else first_shape)


def _default_state() -> dict:
    def_theme, def_shape = _fallback_defaults()
    return {
        "version": 5,
        "global": {
            "theme": def_theme,
            "shape": def_shape,
            "overrides": {},
            "backdrop": dict(DEFAULT_GLOBAL_BACKDROP),
        },
        "targets": {},
        "fusions": {},
    }


def load_state() -> dict:
    def_theme, def_shape = _fallback_defaults()
    with lock_for(DESIGN_STATE_FILE):
        if DESIGN_STATE_FILE.is_file():
            try:
                data = json.loads(DESIGN_STATE_FILE.read_text(encoding="utf-8"))
                if isinstance(data, dict) and isinstance(data.get("global"), dict):
                    data.setdefault("version", 5)
                    data.setdefault("targets", {})
                    data.setdefault("fusions", {})
                    data["global"].setdefault("theme", def_theme)
                    data["global"].setdefault("shape", def_shape)
                    data["global"].setdefault("overrides", {})
                    if not isinstance(data["global"].get("backdrop"), dict):
                        data["global"]["backdrop"] = dict(DEFAULT_GLOBAL_BACKDROP)
                    return data
            except Exception as exc:
                logger.warning(f"No se pudo leer design_state.json, usando defaults: {exc}")
        state = _default_state()
        atomic_write_json(DESIGN_STATE_FILE, state)
        return state


def save_state(state: dict) -> dict:
    with lock_for(DESIGN_STATE_FILE):
        atomic_write_json(DESIGN_STATE_FILE, state)
    return state


def find_theme(theme_id: str, pack_id: Optional[str] = None) -> Optional[dict]:
    tid = str(theme_id or "").strip()
    if not tid:
        return None
    for pack in load_packs():
        if pack_id and pack["id"] != pack_id:
            continue
        for theme in pack["themes"]:
            if theme["id"] == tid:
                return theme
    return None


def find_shape(shape_id: str) -> Optional[dict]:
    sid = str(shape_id or "").strip()
    if not sid or sid == "original":
        return None
    for pack in load_packs():
        for shape in pack["shapes"]:
            if shape["id"] == sid:
                return shape
    return None


def is_valid_target_id(target_id: str) -> bool:
    tid = str(target_id or "").strip()
    if tid in ("global", "alert:card", "alert:banner"):
        return True
    if tid.startswith("widget:"):
        wid = tid.split(":", 1)[1]
        return any(w["id"] == wid for w in WIDGET_DEFS) or (BASE_DIR / "widgets" / wid).is_dir()
    if tid.startswith("scene:"):
        skey = tid.split(":", 1)[1]
        return SAFE_ID_RE.match(skey) is not None
    return False


def resolve_effective(state: dict, target_id: str) -> dict:
    g = state.get("global") or {}
    g_theme = g.get("theme") or "maker"
    g_shape = g.get("shape") or "maker_blueprint"
    g_ov = g.get("overrides") or {}
    g_bd = sanitize_backdrop(g.get("backdrop")) or dict(DEFAULT_GLOBAL_BACKDROP)
    if target_id == "global":
        return {"inherit": False, "theme": g_theme, "shape": g_shape, "overrides": dict(g_ov), "backdrop": g_bd}
    t = (state.get("targets") or {}).get(target_id)
    is_scene = target_id.startswith("scene:")
    t_bd_raw = t.get("backdrop") if isinstance(t, dict) else None
    t_bd = sanitize_backdrop(t_bd_raw) if isinstance(t_bd_raw, dict) else None
    eff_bd = None
    if is_scene:
        eff_bd = g_bd if (not t_bd or t_bd.get("inherit")) else t_bd

    if not isinstance(t, dict) or t.get("inherit", True):
        return {
            "inherit": True,
            "theme": g_theme,
            "shape": g_shape,
            "overrides": dict(g_ov),
            "backdrop": eff_bd,
        }
    return {
        "inherit": False,
        "theme": t.get("theme") or g_theme,
        "shape": t.get("shape") or g_shape,
        "overrides": dict(t.get("overrides") or {}),
        "backdrop": eff_bd,
    }


def get_state_payload() -> dict:
    sync_if_stale()
    state = load_state()
    effective: dict[str, dict] = {"global": resolve_effective(state, "global")}
    for w in WIDGET_DEFS:
        tid = f"widget:{w['id']}"
        effective[tid] = resolve_effective(state, tid)
    for a in ALERT_DEFS:
        effective[a["targetId"]] = resolve_effective(state, a["targetId"])
    for tid in list((state.get("targets") or {}).keys()):
        if tid not in effective:
            effective[tid] = resolve_effective(state, tid)
    return {"state": state, "effective": effective, "assetsVersion": get_assets_version()}


def get_catalog_payload() -> dict:
    sync_if_stale()
    packs = load_packs()
    scenes = scenes_catalog.get_scenes()
    merged_backdrops = [dict(b) for b in BACKDROP_PRESETS]
    seen_bd = {b["id"] for b in merged_backdrops}
    for p in packs:
        for b in p.get("backdrops") or []:
            if b["id"] not in seen_bd:
                seen_bd.add(b["id"])
                merged_backdrops.append(dict(b))
    return {
        "packs": [
            {
                "id": p["id"],
                "name": p["name"],
                "icon": p["icon"],
                "badge": p["badge"],
                "description": p["description"],
                "version": p["version"],
                "author": p["author"],
                "defaultTheme": p["defaultTheme"],
                "defaultShape": p["defaultShape"],
                "themes": p["themes"],
                "shapes": p["shapes"],
                "backdrops": p.get("backdrops", []),
                "presets": p.get("presets", []),
            }
            for p in packs
        ],
        "scenes": scenes,
        "widgets": WIDGET_DEFS,
        "alerts": ALERT_DEFS,
        "backdrops": merged_backdrops,
        "fonts": OFFLINE_FONTS,
    }


async def set_global_design(
    *,
    theme: Optional[str] = None,
    shape: Optional[str] = None,
    overrides: Optional[dict] = None,
    replace_overrides: bool = False,
    backdrop: Any = _UNSET,
    clear_scene_backdrops: bool = False,
) -> dict:
    state = load_state()
    g = state["global"]
    if theme is not None:
        if not find_theme(theme):
            raise ValueError(f"Tema desconocido: {theme}")
        g["theme"] = theme
    if shape is not None:
        if shape not in ("", "original") and not find_shape(shape):
            raise ValueError(f"Forma desconocida: {shape}")
        g["shape"] = shape if shape not in ("", "original") else "original"
    if overrides is not None:
        clean = sanitize_overrides(overrides)
        if replace_overrides:
            g["overrides"] = clean
        else:
            merged = dict(g.get("overrides") or {})
            for k, v in clean.items():
                merged[k] = v
            # Permitir borrar claves poniendo null/"" en raw overrides
            for k, v in overrides.items():
                if v in (None, "") and k in merged:
                    merged.pop(k, None)
            g["overrides"] = merged
    if backdrop is not _UNSET:
        bd = sanitize_backdrop(backdrop)
        if bd is None or bd.get("inherit"):
            g["backdrop"] = dict(DEFAULT_GLOBAL_BACKDROP)
        else:
            g["backdrop"] = bd
    if clear_scene_backdrops:
        for tid, cfg_t in list((state.get("targets") or {}).items()):
            if isinstance(tid, str) and tid.startswith("scene:") and isinstance(cfg_t, dict):
                cfg_t["backdrop"] = None

    save_state(state)
    payload = get_state_payload()
    await system.broadcast({
        "type": "design_update",
        "scope": "global",
        "targetId": "global",
        **payload,
    })
    await system.broadcast({
        "type": "theme_change",
        "theme": g["theme"],
        "shape": g["shape"],
    })
    return payload


async def set_target_design(target_id: str, patch: dict) -> dict:
    if not is_valid_target_id(target_id):
        raise ValueError(f"Target inválido: {target_id}")
    if target_id == "global":
        return await set_global_design(
            theme=patch.get("theme"),
            shape=patch.get("shape"),
            overrides=patch.get("overrides"),
            replace_overrides=bool(patch.get("replaceOverrides", False)),
            backdrop=patch["backdrop"] if "backdrop" in patch else _UNSET,
        )

    state = load_state()
    targets = state.setdefault("targets", {})
    cur = dict(targets.get(target_id) or {"inherit": True, "theme": None, "shape": None, "overrides": {}, "backdrop": None})

    if "inherit" in patch:
        cur["inherit"] = bool(patch["inherit"])
    if "theme" in patch:
        th = patch["theme"]
        if th not in (None, ""):
            if not find_theme(th):
                raise ValueError(f"Tema desconocido: {th}")
            cur["theme"] = th
        else:
            cur["theme"] = None
    if "shape" in patch:
        sh = patch["shape"]
        if sh not in (None, "", "original"):
            if not find_shape(sh):
                raise ValueError(f"Forma desconocida: {sh}")
            cur["shape"] = sh
        else:
            cur["shape"] = None if sh in (None, "") else "original"
    if "overrides" in patch and isinstance(patch["overrides"], dict):
        clean = sanitize_overrides(patch["overrides"])
        if patch.get("replaceOverrides"):
            cur["overrides"] = clean
        else:
            merged = dict(cur.get("overrides") or {})
            merged.update(clean)
            for k, v in patch["overrides"].items():
                if v in (None, "") and k in merged:
                    merged.pop(k, None)
            cur["overrides"] = merged
    if "backdrop" in patch:
        bd = sanitize_backdrop(patch["backdrop"])
        cur["backdrop"] = None if (bd is None or bd.get("inherit")) else bd

    targets[target_id] = cur
    save_state(state)
    payload = get_state_payload()
    await system.broadcast({
        "type": "design_update",
        "scope": "target",
        "targetId": target_id,
        **payload,
    })
    return payload


async def reset_target_design(target_id: str) -> dict:
    if not is_valid_target_id(target_id):
        raise ValueError(f"Target inválido: {target_id}")
    state = load_state()
    if target_id == "global":
        state["global"] = _default_state()["global"]
    else:
        state.setdefault("targets", {}).pop(target_id, None)
    save_state(state)
    payload = get_state_payload()
    await system.broadcast({
        "type": "design_update",
        "scope": "reset",
        "targetId": target_id,
        **payload,
    })
    return payload


def save_custom_theme(pack_id: str, theme_payload: dict) -> dict:
    pid = str(pack_id or USER_PALETTES_PACK_ID).strip()
    if not SAFE_ID_RE.match(pid):
        raise ValueError("Pack ID inválido")

    tid = str(theme_payload.get("id") or "").strip().lower().replace(" ", "_")
    if not SAFE_ID_RE.match(tid):
        raise ValueError("Theme ID inválido (usa letras, números, '-' o '_')")

    colors_in = theme_payload.get("colors") or {}
    clean_colors = _normalize_theme_colors({"colors": colors_in})
    for ck in ("bg", "surface", "text", "textMuted", "accent", "accent2", "border"):
        if not _is_valid_color(clean_colors[ck]):
            raise ValueError(f"Color inválido en '{ck}': {clean_colors[ck]}")

    clean_name = sanitize_metadata_text(theme_payload.get("name") or tid, "Nombre del tema", max_length=METADATA_NAME_MAX, required=True)
    clean_badge = sanitize_metadata_text(theme_payload.get("badge") or tid.upper(), "Badge del tema", max_length=METADATA_NAME_MAX, default=tid.upper())
    clean_desc = sanitize_metadata_text(theme_payload.get("desc") or "Tema personalizado", "Descripción del tema", max_length=METADATA_DESC_MAX, default="Tema personalizado")

    pack_dir = STREAMTHEMES_DIR / pid
    if not pack_dir.is_dir():
        if pid != USER_PALETTES_PACK_ID:
            raise ValueError(f"El pack '{pid}' no existe")
        pack_dir.mkdir(parents=True, exist_ok=True)
        (pack_dir / "styles").mkdir(exist_ok=True)
        atomic_write_json(pack_dir / "shapes.json", {"shapes": []})
        (pack_dir / "shapes.css").write_text("/* Pack dedicado a paletas de colores propias */\n", encoding="utf-8")
        atomic_write_json(pack_dir / "pack.json", {
            "id": USER_PALETTES_PACK_ID,
            "name": "Mis Paletas Propias",
            "icon": "⭐",
            "badge": "PALETAS CUSTOM",
            "description": "Paletas de colores creadas por ti, independientes de los packs oficiales.",
            "version": "1.0.0",
            "archetype": "custom",
            "author": "Usuario",
            "defaultTheme": tid,
            "defaultShape": "",
        })
    elif pid == USER_PALETTES_PACK_ID:
        pjson_path = pack_dir / "pack.json"
        pmeta = _read_json(pjson_path) if pjson_path.is_file() else None
        if isinstance(pmeta, dict):
            def_t = str(pmeta.get("defaultTheme") or "").strip()
            if not def_t or not (pack_dir / "styles" / def_t / "theme.json").is_file():
                pmeta["defaultTheme"] = tid
                atomic_write_json(pjson_path, pmeta)

    tdir = pack_dir / "styles" / tid
    tdir.mkdir(parents=True, exist_ok=True)
    meta = {
        "id": tid,
        "packId": pid,
        "name": clean_name,
        "badge": clean_badge,
        "desc": clean_desc,
        "bgDark": clean_colors["bg"],
        "panelBg": clean_colors["surface"],
        "textLight": clean_colors["text"],
        "textDim": clean_colors["textMuted"],
        "accentCyan": clean_colors["accent"],
        "accentOrange": clean_colors["accent2"],
        "colors": clean_colors,
        "custom": True,
    }
    atomic_write_json(tdir / "theme.json", meta)
    build_assets()
    return meta


async def delete_custom_theme(pack_id: str, theme_id: str) -> dict:
    pid = str(pack_id or "").strip()
    tid = str(theme_id or "").strip()
    if not SAFE_ID_RE.match(pid) or not SAFE_ID_RE.match(tid):
        raise ValueError("Identificador de pack o paleta inválido")

    root_res = STREAMTHEMES_DIR.resolve()
    pack_dir = (STREAMTHEMES_DIR / pid).resolve()
    theme_dir = (pack_dir / "styles" / tid).resolve()
    if not pack_dir.is_dir() or not pack_dir.is_relative_to(root_res):
        raise ValueError(f"Pack no encontrado: {pid}")
    if not theme_dir.is_dir() or not theme_dir.is_relative_to(pack_dir):
        raise ValueError(f"Paleta no encontrada: {tid}")

    meta = _read_json(theme_dir / "theme.json")
    if not isinstance(meta, dict) or not meta.get("custom", False):
        raise ValueError("Solo se pueden eliminar paletas personalizadas")

    shutil.rmtree(theme_dir)
    build_assets()

    fallback = "maker" if find_theme("maker") else None
    if not fallback:
        for p in load_packs():
            if p.get("themes"):
                fallback = p["themes"][0]["id"]
                break
    fallback = fallback or "maker"

    state = load_state()
    state_changed = False
    if state.get("global", {}).get("theme") == tid:
        state["global"]["theme"] = fallback
        state_changed = True
    for tcfg in (state.get("targets") or {}).values():
        if isinstance(tcfg, dict) and tcfg.get("theme") == tid:
            tcfg["theme"] = fallback
            state_changed = True
    for fcfg in (state.get("fusions") or {}).values():
        if isinstance(fcfg, dict) and fcfg.get("theme") == tid:
            fcfg["theme"] = fallback
            state_changed = True
    if state_changed:
        save_state(state)

    pjson_path = pack_dir / "pack.json"
    if pjson_path.is_file():
        pmeta = _read_json(pjson_path)
        if isinstance(pmeta, dict) and pmeta.get("defaultTheme") == tid:
            rem_pack = next((p for p in load_packs() if p["id"] == pid), None)
            pmeta["defaultTheme"] = rem_pack["themes"][0]["id"] if rem_pack and rem_pack.get("themes") else fallback
            atomic_write_json(pjson_path, pmeta)

    payload = get_state_payload()
    if state_changed:
        await system.broadcast({
            "type": "design_update",
            "scope": "global",
            "targetId": "global",
            **payload,
        })
        await system.broadcast({
            "type": "theme_change",
            "theme": state["global"]["theme"],
            "shape": state["global"]["shape"],
        })
    return {"deleted": tid, "packId": pid, **payload}


def create_pack(payload: dict) -> dict:
    raw_name = sanitize_metadata_text(payload.get("name") or "", "Nombre del pack", max_length=METADATA_NAME_MAX, required=True)
    clean_icon = sanitize_metadata_text(payload.get("icon") or "🎨", "Icono del pack", max_length=8, default="🎨")
    clean_badge = sanitize_metadata_text(payload.get("badge") or "PACK CUSTOM", "Badge del pack", max_length=METADATA_NAME_MAX, default="PACK CUSTOM")
    clean_desc = sanitize_metadata_text(payload.get("description") or "", "Descripción del pack", max_length=METADATA_DESC_MAX, default="")
    pid = str(payload.get("id") or re.sub(r"[^a-zA-Z0-9_-]+", "_", raw_name)).strip("_")
    if not SAFE_ID_RE.match(pid):
        raise ValueError("ID de pack inválido")
    pack_dir = STREAMTHEMES_DIR / pid
    if pack_dir.exists():
        raise ValueError(f"Ya existe un pack con id '{pid}'")

    slug = re.sub(r"[^a-z0-9]+", "_", pid.lower()).strip("_") or "custom"
    theme_id = f"{slug}_base"[:56]
    shape_id = f"{slug}_frame"[:56]

    pack_dir.mkdir(parents=True, exist_ok=True)
    theme_dir = pack_dir / "styles" / theme_id
    theme_dir.mkdir(parents=True, exist_ok=True)
    (pack_dir / "overlays").mkdir(exist_ok=True)

    starter_colors = {
        "bg": "#0F1419",
        "surface": "#1A222B",
        "barBg": "#1A222B",
        "camBg": "#1A222B",
        "text": "#F1F5F9",
        "textMuted": "#94A3B8",
        "accent": "#57D6C4",
        "accent2": "#FF783F",
        "border": "#57D6C4",
        "glow": "none",
        "shadow": "0 10px 28px rgba(0, 0, 0, 0.45)",
    }
    atomic_write_json(theme_dir / "theme.json", {
        "id": theme_id,
        "packId": pid,
        "name": f"{raw_name} Base",
        "badge": clean_badge,
        "desc": clean_desc or f"Paleta base del pack {raw_name}",
        "colors": starter_colors,
        "custom": True,
    })

    starter_shape = {
        "id": shape_id,
        "name": f"Marco {raw_name}",
        "icon": clean_icon,
        "description": f"Forma física inicial recoloreable de {raw_name}.",
        "recommendedTheme": theme_id,
        "presetLabel": raw_name,
        "radius": "12px",
        "clip": "none",
        "borderWidth": "1.5px",
        "borderStyle": "solid",
        "blur": "blur(14px)",
        "fontDisplay": "'Outfit', sans-serif",
        "fontBody": "'Inter', sans-serif",
    }
    atomic_write_json(pack_dir / "shapes.json", {"shapes": [starter_shape]})

    shapes_css_tpl = (
        f"/* Formas físicas 100% recoloreables de {pid} (usa solo var(--oss-*), cero hex y cero !important) */\n"
        f':root[data-shape="{shape_id}"] :is([data-oss-surface], [data-oss-bar], [data-oss-cam]) {{\n'
        "  box-shadow:\n"
        "    inset 0 1px 0 color-mix(in srgb, var(--oss-text) 14%, transparent),\n"
        "    var(--oss-shadow),\n"
        "    var(--oss-glow);\n"
        "}\n"
        f':root[data-shape="{shape_id}"] :is(.oss-cam-tag, [data-oss-pill]) {{\n'
        "  border-radius: var(--oss-radius);\n"
        "  border-left: 3px solid var(--oss-accent);\n"
        "}\n"
    )
    (pack_dir / "shapes.css").write_text(shapes_css_tpl, encoding="utf-8")

    meta = {
        "id": pid,
        "name": raw_name,
        "icon": clean_icon,
        "badge": clean_badge,
        "description": clean_desc,
        "version": "1.0.0",
        "archetype": "custom",
        "author": str(payload.get("author") or "Usuario")[:60],
        "defaultTheme": theme_id,
        "defaultShape": shape_id,
    }
    atomic_write_json(pack_dir / "pack.json", meta)
    build_assets()
    scenes_catalog.reload()
    return meta


def export_pack_zip(pack_id: str) -> bytes:
    if not SAFE_ID_RE.match(pack_id or ""):
        raise ValueError("Pack ID inválido")
    pack_dir = (STREAMTHEMES_DIR / pack_id).resolve()
    if not pack_dir.is_dir() or not pack_dir.is_relative_to(STREAMTHEMES_DIR.resolve()):
        raise ValueError(f"Pack no encontrado: {pack_id}")

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for file_path in sorted(pack_dir.rglob("*")):
            if file_path.is_file() and "__pycache__" not in file_path.parts:
                rel = file_path.relative_to(pack_dir)
                zf.write(file_path, arcname=f"{pack_id}/{rel}")
    return buf.getvalue()


def import_pack_zip(zip_bytes: bytes) -> dict:
    with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as zf:
        infos = zf.infolist()
        if not infos:
            raise ValueError("Archivo ZIP vacío")
        top_dirs = {info.filename.split("/", 1)[0] for info in infos if "/" in info.filename and not info.filename.startswith("__MACOSX")}
        if len(top_dirs) != 1:
            raise ValueError("El ZIP debe contener una única carpeta raíz con pack.json")
        pack_id = next(iter(top_dirs))
        if not SAFE_ID_RE.match(pack_id):
            raise ValueError(f"Nombre de carpeta de pack inválido: {pack_id}")
        dest_root = (STREAMTHEMES_DIR / pack_id).resolve()
        if not dest_root.is_relative_to(STREAMTHEMES_DIR.resolve()):
            raise ValueError("Ruta destino inválida")

        # Validar todo antes de escribir (ZipSlip + shapes.css + metadatos JSON sin HTML)
        allowed_ext = {".json", ".css", ".html", ".svg", ".png", ".jpg", ".jpeg", ".webp", ".woff2"}
        for info in infos:
            if info.is_dir() or info.filename.startswith("__MACOSX"):
                continue
            rel_path = Path(info.filename)
            if rel_path.is_absolute() or ".." in rel_path.parts:
                raise ValueError(f"Entrada ZIP insegura: {info.filename}")
            if rel_path.suffix.lower() not in allowed_ext:
                raise ValueError(f"Extensión no permitida en pack: {info.filename}")
            if rel_path.name in ("shapes.css", "backdrops.css"):
                css_text = zf.read(info).decode("utf-8", errors="replace")
                probs = validate_shape_css(css_text, info.filename)
                if probs:
                    raise ValueError("; ".join(probs))
            elif rel_path.name in ("pack.json", "theme.json", "shapes.json", "backdrops.json"):
                try:
                    doc = json.loads(zf.read(info).decode("utf-8"))
                except Exception as exc:
                    raise ValueError(f"JSON inválido en {info.filename}: {exc}") from exc
                if not isinstance(doc, dict):
                    raise ValueError(f"JSON debe ser un objeto en {info.filename}")
                if rel_path.name in ("pack.json", "theme.json"):
                    for k, max_len in (("name", METADATA_NAME_MAX), ("badge", METADATA_NAME_MAX), ("description", METADATA_DESC_MAX), ("desc", METADATA_DESC_MAX), ("icon", 8)):
                        if k in doc and doc[k] is not None:
                            sanitize_metadata_text(doc[k], f"{rel_path.name}.{k}", max_length=max_len)
                elif rel_path.name == "shapes.json":
                    for sh in doc.get("shapes") or []:
                        if isinstance(sh, dict):
                            for k, max_len in (("name", METADATA_NAME_MAX), ("presetLabel", METADATA_NAME_MAX), ("description", METADATA_DESC_MAX), ("icon", 8)):
                                if k in sh and sh[k] is not None:
                                    sanitize_metadata_text(sh[k], f"shapes.json.{k}", max_length=max_len)
                elif rel_path.name == "backdrops.json":
                    for bd in doc.get("backdrops") or []:
                        if isinstance(bd, dict):
                            for k, max_len in (("name", METADATA_NAME_MAX), ("description", METADATA_DESC_MAX), ("icon", 8)):
                                if k in bd and bd[k] is not None:
                                    sanitize_metadata_text(bd[k], f"backdrops.json.{k}", max_length=max_len)

        dest_root.mkdir(parents=True, exist_ok=True)
        for info in infos:
            if info.is_dir() or info.filename.startswith("__MACOSX"):
                continue
            target = (STREAMTHEMES_DIR / info.filename).resolve()
            if not target.is_relative_to(dest_root):
                raise ValueError("Ruta fuera del directorio del pack")
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(zf.read(info))

    build_assets()
    scenes_catalog.reload()
    imp_pack = next((p for p in load_packs() if p["id"] == pack_id), None)
    imp_scenes = sum(1 for s in scenes_catalog.get_scenes() if s.get("packId") == pack_id)
    return {
        "packId": pack_id,
        "themes": len(imp_pack["themes"]) if imp_pack else 0,
        "shapes": len(imp_pack["shapes"]) if imp_pack else 0,
        "scenes": imp_scenes,
    }


async def save_fusion(fusion_data: dict) -> dict:
    raw_id = str(fusion_data.get("id") or "").strip()
    raw_name = fusion_data.get("name") or raw_id or "perfil"
    name = sanitize_metadata_text(raw_name, "Nombre del perfil", max_length=METADATA_NAME_MAX, required=True)
    icon = sanitize_metadata_text(fusion_data.get("icon") or "⚡", "Icono del perfil", max_length=8, default="⚡")
    fid = raw_id or re.sub(r"[^a-zA-Z0-9_-]+", "_", name).strip("_")
    if not SAFE_ID_RE.match(fid):
        raise ValueError("ID de perfil inválido")
    f_theme = str(fusion_data.get("theme") or "").strip() or None
    f_shape = str(fusion_data.get("shape") or "").strip() or None
    if f_theme and not find_theme(f_theme):
        raise ValueError(f"Tema desconocido: {f_theme}")
    if f_shape and f_shape != "original" and not find_shape(f_shape):
        raise ValueError(f"Forma desconocida: {f_shape}")

    members = [str(m) for m in (fusion_data.get("members") or []) if is_valid_target_id(str(m))]
    apply_to_global = bool(fusion_data.get("applyToGlobal", False))
    if not members and "applyToGlobal" not in fusion_data:
        apply_to_global = True

    f_backdrop = sanitize_backdrop(fusion_data.get("backdrop")) if "backdrop" in fusion_data else None
    if isinstance(f_backdrop, dict) and f_backdrop.get("inherit"):
        f_backdrop = None

    preset = {
        "id": fid,
        "name": name,
        "icon": icon,
        "theme": f_theme,
        "shape": f_shape,
        "overrides": sanitize_overrides(fusion_data.get("overrides") or {}),
        **({"backdrop": f_backdrop} if f_backdrop is not None else {}),
        "applyToGlobal": apply_to_global,
        "members": members,
    }
    state = load_state()
    state.setdefault("fusions", {})[fid] = preset
    save_state(state)
    return preset


async def delete_fusion(fusion_id: str) -> bool:
    state = load_state()
    removed = state.setdefault("fusions", {}).pop(fusion_id, None) is not None
    if removed:
        save_state(state)
    return removed


async def activate_fusion(fusion_id: str) -> dict:
    state = load_state()
    fusions = state.get("fusions") or {}
    if fusion_id not in fusions:
        raise ValueError(f"Perfil no encontrado: {fusion_id}")
    f = fusions[fusion_id]
    members = f.get("members") or []
    apply_global = bool(f.get("applyToGlobal")) or ("global" in members) or (not members)
    if apply_global:
        g = state.setdefault("global", {})
        if f.get("theme"):
            g["theme"] = f["theme"]
        if f.get("shape"):
            g["shape"] = f["shape"]
        g["overrides"] = dict(f.get("overrides") or {})
        if isinstance(f.get("backdrop"), dict) and not f["backdrop"].get("inherit"):
            bd = sanitize_backdrop(f["backdrop"])
            if bd:
                g["backdrop"] = bd

    targets = state.setdefault("targets", {})
    for tid in members:
        if tid == "global" or not is_valid_target_id(tid):
            continue
        targets[tid] = {
            "inherit": False,
            "theme": f.get("theme") or state["global"]["theme"],
            "shape": f.get("shape") or state["global"]["shape"],
            "overrides": dict(f.get("overrides") or {}),
            "backdrop": (targets.get(tid) or {}).get("backdrop"),
        }
    save_state(state)
    payload = get_state_payload()
    await system.broadcast({
        "type": "design_update",
        "scope": "fusion",
        "fusionId": fusion_id,
        **payload,
    })
    if apply_global:
        await system.broadcast({
            "type": "theme_change",
            "theme": state["global"]["theme"],
            "shape": state["global"]["shape"],
        })
    return payload
