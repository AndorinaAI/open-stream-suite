"""
server/services/appearance_service.py — Motor unificado de apariencia (Tema × Forma × Overrides).

Gestiona el estado declarativo de apariencia global y por objetivo (`scene:<key>`,
`widget:<id>`, `alert:card`, `alert:banner`) con soporte de overrides granulares
(`--override-*`) y sincronización bidireccional limpia con `themes_state.json`
y `config.js`.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

from server.config import BASE_DIR, logger
from server.state import system
from server.services import components_catalog, scenes_catalog
from server.services.fs_utils import atomic_write_json, lock_for
from server.services.theme_defaults import DEFAULT_OVERLAY_THEMES
from server.services.theme_manager import (
    derive_explicit_theme_map,
    get_theme_archetype_map,
    infer_archetype,
    load_theme_state,
    save_theme_state,
)
from server.services.theme_service import resolve_shape_archetype
from server.services.validation_utils import (
    is_valid_pack_id,
    is_valid_scene_key,
    is_valid_shape_id,
    is_valid_theme_id,
    normalize_scene_key,
)

APPEARANCE_STATE_FILE = BASE_DIR / "appearance_state.json"

_HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
_SAFE_FONT_RE = re.compile(r"^[a-zA-Z0-9\s,'\"_-]{1,120}$")
_FORBIDDEN_FONT_TOKENS = ("url(", "expression(", ";", "{", "}", "<", ">", "\x00", "\\")

VALID_BORDER_STYLES = {"solid", "dashed", "dotted", "double", "none"}

COLOR_OVERRIDE_KEYS = (
    "textPrimary",
    "textMuted",
    "accentPrimary",
    "accentSecondary",
    "bgCanvas",
    "panelBg",
    "borderColor",
)

ALL_OVERRIDE_KEYS = COLOR_OVERRIDE_KEYS + (
    "panelOpacity",
    "borderWidth",
    "borderStyle",
    "glowIntensity",
    "fontDisplay",
    "fontBody",
    "fontScale",
)

_CLEAR = object()


def _hex_to_rgb(hex_color: str) -> tuple[int, int, int]:
    clean = hex_color.lstrip("#")
    return int(clean[0:2], 16), int(clean[2:4], 16), int(clean[4:6], 16)


def _validate_hex(value, field: str) -> str:
    text = str(value).strip()
    if not _HEX_RE.fullmatch(text):
        raise ValueError(f"Override '{field}' inválido: usa formato #RRGGBB")
    return text.upper()


def _validate_int_range(value, field: str, low: int, high: int) -> int:
    if isinstance(value, bool):
        raise ValueError(f"Override '{field}' debe ser un número entre {low} y {high}")
    try:
        num = int(round(float(value)))
    except (TypeError, ValueError):
        raise ValueError(f"Override '{field}' debe ser un número entre {low} y {high}")
    if not low <= num <= high:
        raise ValueError(f"Override '{field}' fuera de rango ({low}..{high})")
    return num


def _validate_float_range(value, field: str, low: float, high: float) -> float:
    if isinstance(value, bool):
        raise ValueError(f"Override '{field}' debe ser un número entre {low} y {high}")
    try:
        num = round(float(value), 3)
    except (TypeError, ValueError):
        raise ValueError(f"Override '{field}' debe ser un número entre {low} y {high}")
    if not low <= num <= high:
        raise ValueError(f"Override '{field}' fuera de rango ({low}..{high})")
    return num


def _validate_font_family(value, field: str) -> str:
    text = str(value).strip()
    lower = text.lower()
    if not text or any(tok in lower for tok in _FORBIDDEN_FONT_TOKENS) or not _SAFE_FONT_RE.fullmatch(text):
        raise ValueError(f"Override '{field}' contiene una fuente no permitida")
    return text


def normalize_overrides(raw: dict | None, *, allow_clear: bool = True) -> dict:
    """Valida un diccionario de overrides granulares.

    Si `allow_clear=True`, valores `None` o `""` producen `_CLEAR` para permitir
    borrar una propiedad concreta en operaciones parciales (`mergeOverrides`).
    """
    if raw is None:
        return {}
    if not isinstance(raw, dict):
        raise ValueError("overrides debe ser un objeto JSON")

    out = {}
    for key, val in raw.items():
        if key not in ALL_OVERRIDE_KEYS:
            raise ValueError(f"Propiedad de override desconocida: '{key}'")
        if val is None or (isinstance(val, str) and val.strip() == ""):
            if allow_clear:
                out[key] = _CLEAR
            continue

        if key in COLOR_OVERRIDE_KEYS:
            out[key] = _validate_hex(val, key)
        elif key == "panelOpacity":
            out[key] = _validate_int_range(val, key, 0, 100)
        elif key == "glowIntensity":
            out[key] = _validate_int_range(val, key, 0, 100)
        elif key == "borderWidth":
            out[key] = _validate_float_range(val, key, 0.0, 16.0)
        elif key == "borderStyle":
            style = str(val).strip().lower()
            if style not in VALID_BORDER_STYLES:
                raise ValueError(f"Override 'borderStyle' inválido: {val}")
            out[key] = style
        elif key in ("fontDisplay", "fontBody"):
            out[key] = _validate_font_family(val, key)
        elif key == "fontScale":
            out[key] = _validate_float_range(val, key, 0.75, 1.5)
    return out


def _sanitize_stored_overrides(raw) -> dict:
    """Sanea overrides leídos de disco descartando entradas corruptas sin lanzar."""
    if not isinstance(raw, dict):
        return {}
    clean = {}
    for k, v in raw.items():
        if k not in ALL_OVERRIDE_KEYS or v is None or v == "":
            continue
        try:
            parsed = normalize_overrides({k: v}, allow_clear=False)
            if k in parsed:
                clean[k] = parsed[k]
        except ValueError:
            continue
    return clean


sanitize_overrides = _sanitize_stored_overrides


def merge_override_patch(existing: dict, patch: dict, *, merge: bool = True) -> dict:
    """Aplica un parche validado por `normalize_overrides` sobre `existing`."""
    base = dict(existing or {}) if merge else {}
    for key, val in (patch or {}).items():
        if val is _CLEAR:
            base.pop(key, None)
        else:
            base[key] = val
    return base


def overrides_to_css_vars(overrides: dict | None) -> dict[str, str]:
    """Convierte un objeto `overrides` normalizado en variables CSS `--override-*`."""
    if not isinstance(overrides, dict) or not overrides:
        return {}
    css: dict[str, str] = {}
    direct_map = {
        "textPrimary": "--override-text-primary",
        "textMuted": "--override-text-muted",
        "accentPrimary": "--override-accent-primary",
        "accentSecondary": "--override-accent-secondary",
        "bgCanvas": "--override-bg-canvas",
        "borderColor": "--override-border-color",
        "borderStyle": "--override-border-style",
        "fontDisplay": "--override-font-display",
        "fontBody": "--override-font-body",
    }
    for key, token in direct_map.items():
        if key in overrides and overrides[key] is not None:
            css[token] = str(overrides[key])

    has_panel_bg = "panelBg" in overrides and overrides["panelBg"] is not None
    has_panel_op = "panelOpacity" in overrides and overrides["panelOpacity"] is not None
    if has_panel_bg and has_panel_op:
        r, g, b = _hex_to_rgb(str(overrides["panelBg"]))
        alpha = round(max(0, min(100, int(overrides["panelOpacity"]))) / 100.0, 3)
        css["--override-panel-bg"] = f"rgba({r}, {g}, {b}, {alpha})"
    elif has_panel_bg:
        css["--override-panel-bg"] = str(overrides["panelBg"])
    elif has_panel_op:
        pct = max(0, min(100, int(overrides["panelOpacity"])))
        css["--override-panel-bg"] = (
            f"color-mix(in srgb, var(--shape-surface-bg, var(--theme-panel-bg, #10141A)) {pct}%, transparent)"
        )

    if "borderWidth" in overrides and overrides["borderWidth"] is not None:
        bw = float(overrides["borderWidth"])
        bw_str = f"{int(bw)}px" if bw.is_integer() else f"{bw}px"
        css["--override-border-width"] = bw_str

    if "glowIntensity" in overrides and overrides["glowIntensity"] is not None:
        glow = max(0, min(100, int(overrides["glowIntensity"])))
        if glow == 0:
            css["--override-glow"] = "none"
        else:
            radius = max(4, round(glow * 0.28))
            alpha_pct = max(12, round(glow * 0.75))
            if "accentPrimary" in overrides and _HEX_RE.fullmatch(str(overrides["accentPrimary"])):
                r, g, b = _hex_to_rgb(str(overrides["accentPrimary"]))
                css["--override-glow"] = f"0 0 {radius}px rgba({r}, {g}, {b}, {round(alpha_pct / 100.0, 2)})"
            else:
                css["--override-glow"] = (
                    f"0 0 {radius}px color-mix(in srgb, var(--oss-accent-primary) {alpha_pct}%, transparent)"
                )

    if "fontScale" in overrides and overrides["fontScale"] is not None:
        css["--override-font-scale"] = str(overrides["fontScale"])

    return css


def parse_target_id(raw_target: str) -> tuple[str, str, str, str]:
    """Normaliza cualquier identificador de objetivo a `(kind, item_id, target_id, legacy_key)`.

    Acepta:
    - `'global'` -> `('global', 'global', 'global', 'global')`
    - `'scene:<key>'` o `<key>` -> `('scene', '<canonical>', 'scene:<canonical>', '<canonical>')`
    - `'widget:<id>'` -> `('widget', '<id>', 'widget:<id>', 'widget:<id>')`
    - `'alert:<id>'` -> `('alert', '<id>', 'alert:<id>', 'alert:<id>')`
    """
    text = str(raw_target or "").strip()
    if not text:
        raise ValueError("targetId requerido")
    if text == "global":
        return "global", "global", "global", "global"

    if text.startswith("scene:"):
        raw_scene = text.split(":", 1)[1].strip()
        canonical = is_valid_scene_key(raw_scene) and normalize_scene_key(raw_scene)
        if not canonical:
            raise ValueError(f"Escena desconocida: {raw_target}")
        return "scene", canonical, f"scene:{canonical}", canonical

    comp = components_catalog.parse_key(text)
    if comp:
        kind, cid = comp
        if not components_catalog.is_valid_component(kind, cid):
            raise ValueError(f"Componente desconocido: {raw_target}")
        canonical_comp = f"{kind}:{cid}"
        return kind, cid, canonical_comp, canonical_comp

    canonical = is_valid_scene_key(text) and normalize_scene_key(text)
    if canonical:
        return "scene", canonical, f"scene:{canonical}", canonical

    raise ValueError(f"Objetivo de apariencia desconocido: {raw_target}")


def normalize_target_id(raw_target: str) -> str:
    """Devuelve el `targetId` canónico (`scene:<key>`, `widget:<id>`, `alert:<id>`, `global`) o `""` si no es válido."""
    try:
        _kind, _item_id, canonical_tid, _legacy = parse_target_id(raw_target)
        return canonical_tid
    except ValueError:
        return ""


def _read_raw_appearance_file() -> dict:
    if not APPEARANCE_STATE_FILE.exists():
        return {}
    try:
        with lock_for(APPEARANCE_STATE_FILE):
            data = json.loads(APPEARANCE_STATE_FILE.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else {}
    except Exception as exc:
        logger.warning(f"No se pudo leer appearance_state.json: {exc}")
        return {}


def _write_raw_appearance_file(data: dict) -> None:
    try:
        with lock_for(APPEARANCE_STATE_FILE):
            atomic_write_json(APPEARANCE_STATE_FILE, data)
    except Exception as exc:
        logger.warning(f"No se pudo guardar appearance_state.json: {exc}")


def load_appearance_state() -> dict:
    """Construye el estado completo reconciliando `themes_state.json` + `appearance_state.json`."""
    t_state = load_theme_state() or {}
    raw = _read_raw_appearance_file()
    raw_global = raw.get("global") if isinstance(raw.get("global"), dict) else {}
    raw_targets = raw.get("targets") if isinstance(raw.get("targets"), dict) else {}

    overlay_themes = t_state.get("overlayThemes") if isinstance(t_state.get("overlayThemes"), dict) else {}
    overlay_shapes = t_state.get("overlayShapes") if isinstance(t_state.get("overlayShapes"), dict) else {}
    explicit_map = derive_explicit_theme_map(t_state)
    backdrops = t_state.get("backdrops") if isinstance(t_state.get("backdrops"), dict) else {}

    global_block = {
        "enabled": bool(t_state.get("globalThemeActive", False)),
        "pack": str(t_state.get("activePack") or "Maker_Theme_Pack"),
        "theme": str(t_state.get("activeTheme") or "maker"),
        "shape": str(t_state.get("activeShape") or "original"),
        "overrides": _sanitize_stored_overrides(raw_global.get("overrides")),
    }

    targets: dict[str, dict] = {}

    for sk in scenes_catalog.canonical_scene_keys():
        tid = f"scene:{sk}"
        stored = raw_targets.get(tid) if isinstance(raw_targets.get(tid), dict) else {}
        is_explicit = bool(explicit_map.get(sk, False))
        inherit_global = not is_explicit
        targets[tid] = {
            "kind": "scene",
            "id": sk,
            "targetId": tid,
            "inheritGlobal": inherit_global,
            "theme": overlay_themes.get(sk) or DEFAULT_OVERLAY_THEMES.get(sk),
            "defaultTheme": DEFAULT_OVERLAY_THEMES.get(sk),
            "shape": overlay_shapes.get(sk) or None,
            "overrides": _sanitize_stored_overrides(stored.get("overrides")),
            "backdrop": backdrops.get(sk),
        }

    for kind, ids in (("widget", components_catalog.widget_ids()), ("alert", components_catalog.alert_ids())):
        for cid in ids:
            tid = f"{kind}:{cid}"
            stored = raw_targets.get(tid) if isinstance(raw_targets.get(tid), dict) else {}
            assigned_theme = overlay_themes.get(tid) or None
            pinned_native = bool(stored.get("pinnedNative", False)) and assigned_theme is None
            inherit_global = (assigned_theme is None) and (not pinned_native)
            targets[tid] = {
                "kind": kind,
                "id": cid,
                "targetId": tid,
                "inheritGlobal": inherit_global,
                "pinnedNative": pinned_native,
                "theme": assigned_theme,
                "defaultTheme": None,
                "shape": overlay_shapes.get(tid) or None,
                "overrides": _sanitize_stored_overrides(stored.get("overrides")),
            }

    return {
        "version": 2,
        "global": global_block,
        "targets": targets,
    }


def resolve_effective_appearance(target_id: str, state: dict | None = None) -> dict:
    """Resuelve la apariencia efectiva final (`theme`, `shape`, `archetype`, `overrides`, `cssVars`)."""
    kind, item_id, canonical_tid, _legacy = parse_target_id(target_id)
    full = state if isinstance(state, dict) and "global" in state else load_appearance_state()
    g = full["global"]

    if kind == "global":
        eff_theme = g.get("theme") or "maker"
        eff_shape = g.get("shape") or "original"
        eff_overrides = dict(g.get("overrides") or {})
        arch = resolve_shape_archetype(eff_shape) if eff_shape and eff_shape != "original" else ""
        if not arch:
            arch = get_theme_archetype_map().get(eff_theme) or infer_archetype(g.get("pack", ""), eff_theme)
        return {
            "targetId": "global",
            "kind": "global",
            "theme": eff_theme,
            "shape": eff_shape,
            "archetype": arch,
            "overrides": eff_overrides,
            "cssVars": overrides_to_css_vars(eff_overrides),
        }

    t = (full.get("targets") or {}).get(canonical_tid) or {
        "inheritGlobal": True,
        "theme": DEFAULT_OVERLAY_THEMES.get(item_id) if kind == "scene" else None,
        "shape": None,
        "overrides": {},
    }
    inherit_global = bool(t.get("inheritGlobal", True))

    # 1. Tema efectivo
    if not inherit_global:
        eff_theme = t.get("theme")
    elif g.get("enabled") and g.get("theme"):
        eff_theme = g.get("theme")
    else:
        eff_theme = t.get("theme")

    # 2. Forma efectiva
    target_shape = t.get("shape")
    global_shape = g.get("shape")
    if target_shape:
        eff_shape = target_shape
    elif inherit_global and global_shape and global_shape != "original":
        if kind == "scene" or components_catalog.supports_shape(kind, item_id, global_shape):
            eff_shape = global_shape
        else:
            eff_shape = None
    else:
        eff_shape = "original" if kind == "scene" else None

    # 3. Overrides efectivos: si hereda del global y el modo global está activo,
    # los overrides del objetivo se superponen sobre los overrides globales.
    if inherit_global and g.get("enabled"):
        eff_overrides = {**(g.get("overrides") or {}), **(t.get("overrides") or {})}
    else:
        eff_overrides = dict(t.get("overrides") or {})

    # 4. Arquetipo gobernado SIEMPRE por la forma primero
    shape_arch = resolve_shape_archetype(eff_shape) if eff_shape and eff_shape != "original" else ""
    if shape_arch:
        eff_arch = shape_arch
    elif kind == "scene" and eff_shape == "original":
        eff_arch = "original"
    elif eff_theme:
        eff_arch = get_theme_archetype_map().get(eff_theme) or infer_archetype("", eff_theme)
    else:
        eff_arch = ""

    return {
        "targetId": canonical_tid,
        "kind": kind,
        "id": item_id,
        "inheritGlobal": inherit_global,
        "theme": eff_theme,
        "shape": eff_shape,
        "archetype": eff_arch,
        "overrides": eff_overrides,
        "targetOverrides": dict(t.get("overrides") or {}),
        "cssVars": overrides_to_css_vars(eff_overrides),
    }


resolve_effective = resolve_effective_appearance


def get_appearance_bootstrap() -> dict:
    """Resumen ligero para publicar en `config.js`, `/api/themes/packs` y `build_theme_bootstrap()`."""
    full = load_appearance_state()
    compact_targets = {}
    for tid, entry in (full.get("targets") or {}).items():
        compact_targets[tid] = {
            "inheritGlobal": bool(entry.get("inheritGlobal", True)),
            "pinnedNative": bool(entry.get("pinnedNative", False)),
            "theme": entry.get("theme"),
            "shape": entry.get("shape"),
            "overrides": dict(entry.get("overrides") or {}),
        }
    return {
        "version": 2,
        "global": dict(full["global"]),
        "targets": compact_targets,
    }


def _persist_overrides_entry(
    *,
    global_overrides: dict | None = None,
    target_id: str | None = None,
    target_overrides: dict | None = None,
    pinned_native: bool | None = None,
) -> None:
    raw = _read_raw_appearance_file()
    raw["version"] = 2
    g = raw.setdefault("global", {})
    if global_overrides is not None:
        g["overrides"] = dict(global_overrides)
    targets = raw.setdefault("targets", {})
    if target_id:
        entry = targets.setdefault(target_id, {})
        if target_overrides is not None:
            entry["overrides"] = dict(target_overrides)
        if pinned_native is not None:
            if pinned_native:
                entry["pinnedNative"] = True
            else:
                entry.pop("pinnedNative", None)
        if not entry.get("overrides") and not entry.get("pinnedNative"):
            targets.pop(target_id, None)
    _write_raw_appearance_file(raw)


async def set_global_appearance(body: dict) -> dict:
    """Actualiza el bloque global (`enabled`, `pack`, `theme`, `shape`, `overrides`)."""
    if not isinstance(body, dict):
        raise ValueError("Payload JSON inválido")

    t_state = load_theme_state()
    current_full = load_appearance_state()
    cur_global = current_full["global"]

    next_pack = str(body.get("pack", cur_global["pack"]) or "Maker_Theme_Pack").strip()
    next_theme = str(body.get("theme", cur_global["theme"]) or "maker").strip()
    next_shape = str(body.get("shape", cur_global["shape"]) or "original").strip()
    next_enabled = bool(body.get("enabled", cur_global["enabled"]))

    if "pack" in body and not is_valid_pack_id(next_pack):
        raise ValueError(f"Pack ID inválido: {next_pack}")
    if "theme" in body:
        pack_check = next_pack if "pack" in body else None
        if not is_valid_theme_id(pack_check, next_theme):
            raise ValueError(f"Tema desconocido: {next_theme}")
    if "shape" in body:
        if next_shape.lower() in ("", "auto", "__clear__", "none", "null"):
            next_shape = "original"
        elif next_shape != "original" and not is_valid_shape_id(next_shape):
            raise ValueError(f"Forma física desconocida: {next_shape}")

    next_overrides = dict(cur_global["overrides"])
    if "overrides" in body:
        merge_flag = bool(body.get("mergeOverrides", True))
        patch = normalize_overrides(body.get("overrides"), allow_clear=True)
        next_overrides = merge_override_patch(next_overrides, patch, merge=merge_flag)

    t_state["activePack"] = next_pack
    t_state["activeTheme"] = next_theme
    t_state["activeShape"] = next_shape
    t_state["globalThemeActive"] = next_enabled

    _persist_overrides_entry(global_overrides=next_overrides)
    save_theme_state(t_state)

    updated = load_appearance_state()
    eff_global = resolve_effective_appearance("global", updated)

    await system.broadcast({
        "type": "appearance_change",
        "scope": "global",
        "global": updated["global"],
        "effective": eff_global,
    })
    if "theme" in body or "enabled" in body:
        await system.broadcast({
            "type": "theme_change",
            "theme": next_theme if next_enabled else None,
            "pack": next_pack,
            "shape": next_shape,
            "globalThemeActive": next_enabled,
            "archetype": eff_global["archetype"],
        })
    if "shape" in body:
        await system.broadcast({
            "type": "global_shape_change",
            "shape": next_shape,
        })

    return {
        "global": updated["global"],
        "effective": eff_global,
        "appearanceState": get_appearance_bootstrap(),
    }


async def set_target_appearance(target_id: str, body: dict) -> dict:
    """Actualiza la apariencia (`inheritGlobal`, `theme`, `shape`, `overrides`, `backdrop`) de un objetivo."""
    if not isinstance(body, dict):
        raise ValueError("Payload JSON inválido")

    kind, item_id, canonical_tid, legacy_key = parse_target_id(target_id)
    if kind == "global":
        return await set_global_appearance(body)

    t_state = load_theme_state()
    overlay_themes = t_state.setdefault("overlayThemes", dict(DEFAULT_OVERLAY_THEMES))
    overlay_shapes = t_state.setdefault("overlayShapes", {})
    overlay_explicit = t_state.setdefault("overlayThemeExplicit", derive_explicit_theme_map(t_state))
    backdrops = t_state.setdefault("backdrops", {})

    current_full = load_appearance_state()
    cur_target = current_full["targets"].get(canonical_tid, {})
    next_overrides = dict(cur_target.get("overrides") or {})
    pinned_native = bool(cur_target.get("pinnedNative", False))

    # 1.Overrides
    if "overrides" in body:
        merge_flag = bool(body.get("mergeOverrides", True))
        patch = normalize_overrides(body.get("overrides"), allow_clear=True)
        next_overrides = merge_override_patch(next_overrides, patch, merge=merge_flag)

    # 2. Tema e inheritGlobal
    has_inherit_param = "inheritGlobal" in body
    inherit_param = bool(body.get("inheritGlobal")) if has_inherit_param else None

    if "theme" in body:
        raw_theme = body.get("theme")
        clean_theme = "" if raw_theme is None else str(raw_theme).strip()
        if clean_theme in ("", "__clear__", "null", "none", "auto"):
            if kind == "scene":
                factory = DEFAULT_OVERLAY_THEMES.get(legacy_key)
                if factory:
                    overlay_themes[legacy_key] = factory
                else:
                    overlay_themes.pop(legacy_key, None)
                overlay_explicit.pop(legacy_key, None)
            else:
                overlay_themes.pop(legacy_key, None)
                overlay_explicit.pop(legacy_key, None)
                pinned_native = (inherit_param is False)
        else:
            if not is_valid_theme_id(None, clean_theme):
                raise ValueError(f"Tema desconocido: {clean_theme}")
            overlay_themes[legacy_key] = clean_theme
            overlay_explicit[legacy_key] = False if inherit_param is True else True
            pinned_native = False
    elif has_inherit_param:
        if inherit_param:
            overlay_explicit.pop(legacy_key, None)
            if kind != "scene":
                overlay_themes.pop(legacy_key, None)
            pinned_native = False
        else:
            if kind == "scene":
                cur_t = overlay_themes.get(legacy_key) or DEFAULT_OVERLAY_THEMES.get(legacy_key)
                if cur_t:
                    overlay_themes[legacy_key] = cur_t
                overlay_explicit[legacy_key] = True
            else:
                if overlay_themes.get(legacy_key):
                    overlay_explicit[legacy_key] = True
                    pinned_native = False
                else:
                    pinned_native = True

    # 3. Forma
    if "shape" in body:
        raw_shape = body.get("shape")
        clean_shape = "" if raw_shape is None else str(raw_shape).strip()
        if kind == "scene":
            reset_tokens = ("", "auto", "__clear__", "null", "none")
        else:
            reset_tokens = ("", "auto", "original", "__clear__", "null", "none")

        if clean_shape.lower() in reset_tokens:
            overlay_shapes.pop(legacy_key, None)
        else:
            if kind == "scene":
                if clean_shape != "original" and not is_valid_shape_id(clean_shape):
                    raise ValueError(f"Forma física desconocida: {clean_shape}")
            else:
                if not components_catalog.is_valid_component_shape(kind, item_id, clean_shape):
                    raise ValueError(f"Forma no soportada por {canonical_tid}: {clean_shape}")
            overlay_shapes[legacy_key] = clean_shape

    # 4. Backdrop opcional en escenas
    if kind == "scene" and "backdrop" in body:
        bd = body.get("backdrop")
        if bd is None or (isinstance(bd, dict) and bd.get("mode") == "none"):
            backdrops.pop(legacy_key, None)
        elif isinstance(bd, dict):
            backdrops[legacy_key] = bd

    _persist_overrides_entry(
        target_id=canonical_tid,
        target_overrides=next_overrides,
        pinned_native=pinned_native,
    )
    save_theme_state(t_state)

    updated = load_appearance_state()
    target_entry = updated["targets"].get(canonical_tid, {})
    effective = resolve_effective_appearance(canonical_tid, updated)

    is_explicit = not effective["inheritGlobal"]
    await system.broadcast({
        "type": "appearance_change",
        "scope": "target",
        "targetId": canonical_tid,
        "legacyKey": legacy_key,
        "target": target_entry,
        "effective": effective,
    })

    # Eventos de compatibilidad en tiempo real
    await system.broadcast({
        "type": "overlay_theme_change",
        "overlayKey": legacy_key,
        "theme": target_entry.get("theme"),
        "shape": target_entry.get("shape"),
        "archetype": effective["archetype"],
        "explicit": is_explicit,
        "overrides": effective["overrides"],
    })
    if kind in ("widget", "alert"):
        await system.broadcast({
            "type": "widget_theme_change" if kind == "widget" else "alert_theme_change",
            "id": item_id,
            "key": legacy_key,
            "theme": effective["theme"],
            "shape": effective["shape"],
            "archetype": effective["archetype"],
            "explicit": is_explicit,
            "overrides": effective["overrides"],
        })

    return {
        "targetId": canonical_tid,
        "target": target_entry,
        "effective": effective,
        "appearanceState": get_appearance_bootstrap(),
    }


async def reset_target_appearance(target_id: str) -> dict:
    """Restaura por completo un objetivo (tema, forma, herencia global y overrides)."""
    kind, item_id, canonical_tid, legacy_key = parse_target_id(target_id)
    if kind == "global":
        return await set_global_appearance({
            "enabled": False,
            "pack": "Maker_Theme_Pack",
            "theme": "maker",
            "shape": "original",
            "overrides": {},
            "mergeOverrides": False,
        })

    t_state = load_theme_state()
    overlay_themes = t_state.setdefault("overlayThemes", dict(DEFAULT_OVERLAY_THEMES))
    overlay_shapes = t_state.setdefault("overlayShapes", {})
    overlay_explicit = t_state.setdefault("overlayThemeExplicit", {})

    if kind == "scene":
        factory = DEFAULT_OVERLAY_THEMES.get(legacy_key)
        if factory:
            overlay_themes[legacy_key] = factory
        else:
            overlay_themes.pop(legacy_key, None)
    else:
        overlay_themes.pop(legacy_key, None)

    overlay_shapes.pop(legacy_key, None)
    overlay_explicit.pop(legacy_key, None)

    _persist_overrides_entry(target_id=canonical_tid, target_overrides={}, pinned_native=False)
    save_theme_state(t_state)

    updated = load_appearance_state()
    target_entry = updated["targets"].get(canonical_tid, {})
    effective = resolve_effective_appearance(canonical_tid, updated)

    await system.broadcast({
        "type": "appearance_change",
        "scope": "target",
        "targetId": canonical_tid,
        "legacyKey": legacy_key,
        "reset": True,
        "target": target_entry,
        "effective": effective,
    })
    await system.broadcast({
        "type": "overlay_theme_change",
        "overlayKey": legacy_key,
        "theme": target_entry.get("theme"),
        "shape": None,
        "archetype": effective["archetype"] or ("original" if kind == "scene" else ""),
        "explicit": False,
        "overrides": effective["overrides"],
    })
    if kind in ("widget", "alert"):
        await system.broadcast({
            "type": "widget_theme_change" if kind == "widget" else "alert_theme_change",
            "id": item_id,
            "key": legacy_key,
            "theme": effective["theme"],
            "shape": effective["shape"],
            "archetype": effective["archetype"],
            "explicit": False,
            "reset": True,
            "overrides": effective["overrides"],
        })

    return {
        "targetId": canonical_tid,
        "target": target_entry,
        "effective": effective,
        "appearanceState": get_appearance_bootstrap(),
    }


async def reset_override_key(target_id: str, key: str = "all") -> dict:
    """Restaura una única propiedad de override (`↺`) o `'all'` sin perder Tema ni Forma."""
    kind, item_id, canonical_tid, legacy_key = parse_target_id(target_id)
    prop = str(key or "all").strip()
    if prop != "all" and prop not in ALL_OVERRIDE_KEYS:
        raise ValueError(f"Propiedad de override desconocida: '{prop}'")

    full = load_appearance_state()
    if kind == "global":
        cur = dict(full["global"].get("overrides") or {})
        if prop == "all":
            cur = {}
        else:
            cur.pop(prop, None)
        _persist_overrides_entry(global_overrides=cur)
        # Re-sincronizar config.js con el nuevo appearanceState
        save_theme_state(load_theme_state())
        updated = load_appearance_state()
        eff = resolve_effective_appearance("global", updated)
        await system.broadcast({
            "type": "appearance_change",
            "scope": "global",
            "global": updated["global"],
            "effective": eff,
        })
        return {
            "targetId": "global",
            "global": updated["global"],
            "effective": eff,
            "appearanceState": get_appearance_bootstrap(),
        }

    cur_target = full["targets"].get(canonical_tid, {})
    cur = dict(cur_target.get("overrides") or {})
    if prop == "all":
        cur = {}
    else:
        cur.pop(prop, None)
    _persist_overrides_entry(
        target_id=canonical_tid,
        target_overrides=cur,
        pinned_native=bool(cur_target.get("pinnedNative", False)),
    )
    save_theme_state(load_theme_state())

    updated = load_appearance_state()
    target_entry = updated["targets"].get(canonical_tid, {})
    effective = resolve_effective_appearance(canonical_tid, updated)

    await system.broadcast({
        "type": "appearance_change",
        "scope": "target",
        "targetId": canonical_tid,
        "legacyKey": legacy_key,
        "target": target_entry,
        "effective": effective,
    })
    return {
        "targetId": canonical_tid,
        "target": target_entry,
        "effective": effective,
        "appearanceState": get_appearance_bootstrap(),
    }
