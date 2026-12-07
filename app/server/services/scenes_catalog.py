"""Catálogo único de escenas (fuente de verdad compartida backend/frontend).

`app/scenes.json` se GENERA y valida con `scripts/build_scenes_json.py` y es
lo que el backend usa para:

  * traducir cualquier forma de clave (camelCase, kebab-case, snake_case,
    nombre de carpeta o ruta `maker/desk`) a la clave CANÓNICA de escena;
  * resolver las rutas heredadas `/scenes/<clave>/index.html`;
  * validar claves antes de escribir estado (temas, formas, fusiones).

Antes de este catálogo, la validación usaba una lista escrita a mano con claves
que no existían (`maker_desk`, `starting-soon`, …) y rechazaba claves reales
(`maker-desk`, `startingSoon`), además de interpretar las rutas de streamthemes
en relativo al cwd (siempre fallaban las validaciones de pack/tema).
"""
from __future__ import annotations

import html
import json
import logging
import re
import threading
from pathlib import Path
from typing import Optional

from server.config import BASE_DIR

logger = logging.getLogger("OpenStreamSuite")

CATALOG_FILE = BASE_DIR / "scenes.json"
STREAMTHEMES_DIR = BASE_DIR / "streamthemes"
_SAFE_KEY_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")

_lock = threading.Lock()
_cache: dict | None = None
_cache_mtime: tuple = ()


def try_autobuild() -> bool:
    """Genera `app/scenes.json` si falta, usando el generador de `scripts/`.

    `scenes.json` es un fichero GENERADO y llegó a estar sin versionar: si un clon
    del repo no lo traía, el backend arrancaba sin catálogo (degradado: sin
    resolución de alias de escena, sin validación de claves). Ahora se
    autoconstruye la primera vez que hace falta. Devuelve True si quedó generado.
    """
    if CATALOG_FILE.exists():
        return False
    builder = BASE_DIR.parent / "scripts" / "build_scenes_json.py"
    if not builder.is_file():
        logger.warning("⚠️ Catálogo de escenas ausente (%s) y sin generador (%s)", CATALOG_FILE, builder)
        return False
    try:
        import importlib.util
        spec = importlib.util.spec_from_file_location("oss_build_scenes_json", builder)
        if spec is None or spec.loader is None:
            logger.warning("⚠️ No se pudo cargar el generador de catálogo: %s", builder)
            return False
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        data = module.build()
        CATALOG_FILE.parent.mkdir(parents=True, exist_ok=True)
        CATALOG_FILE.write_text(
            json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
        logger.info(
            "✓ Catálogo de escenas generado automáticamente (%s escenas, %s alias)",
            data["scene_count"], len(data["alias_map"]),
        )
        return True
    except Exception as e:
        logger.warning("⚠️ No se pudo generar el catálogo de escenas: %s", e)
        return False


def _clean_scene_text(value, default: str = "", max_len: int = 80) -> str:
    if value is None:
        return default
    s = "".join(ch for ch in str(value) if ch in "\n\t" or ord(ch) >= 32)
    s = s.replace("<", "").replace(">", "")
    s = re.sub(r"\s+", " ", s).strip()
    return s[:max_len] if s else default


def _discovery_fingerprint() -> tuple:
    cat_mtime = CATALOG_FILE.stat().st_mtime_ns if CATALOG_FILE.exists() else 0
    files: list[tuple[str, int]] = []
    if STREAMTHEMES_DIR.is_dir():
        for pack_dir in sorted(p for p in STREAMTHEMES_DIR.iterdir() if p.is_dir() and not p.name.startswith(".")):
            pjson = pack_dir / "pack.json"
            if pjson.is_file():
                try:
                    files.append((str(pjson.relative_to(STREAMTHEMES_DIR)), pjson.stat().st_mtime_ns))
                except OSError:
                    pass
            ov_dir = pack_dir / "overlays"
            if ov_dir.is_dir():
                for idx in sorted(ov_dir.rglob("index.html")):
                    try:
                        files.append((str(idx.relative_to(STREAMTHEMES_DIR)), idx.stat().st_mtime_ns))
                    except OSError:
                        pass
    return (cat_mtime, tuple(files))


def _discover_pack_scenes(base_scenes: list[dict], alias_map: dict, def_themes: dict) -> None:
    """Autodescubre escenas en packs externos (`pack.json['scenes']` u `overlays/**/index.html`)."""
    if not STREAMTHEMES_DIR.is_dir():
        return

    existing_paths = {s.get("path") for s in base_scenes if s.get("path")}
    existing_keys = {s.get("key") for s in base_scenes if s.get("key")}

    for pack_dir in sorted(p for p in STREAMTHEMES_DIR.iterdir() if p.is_dir()):
        pack_id = pack_dir.name
        if pack_id.startswith("."):
            continue
        pack_resolved = pack_dir.resolve()
        pack_slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", pack_id.lower()).strip("_") or "pack"

        pack_meta = {}
        pjson = pack_dir / "pack.json"
        if pjson.is_file():
            try:
                loaded = json.loads(pjson.read_text(encoding="utf-8"))
                if isinstance(loaded, dict):
                    pack_meta = loaded
            except Exception as exc:
                logger.warning("Pack %s tiene pack.json inválido para escenas: %s", pack_id, exc)

        pack_icon = _clean_scene_text(pack_meta.get("icon"), "🎬", max_len=8)
        raw_def_theme = str(pack_meta.get("defaultTheme") or "").strip()
        pack_default_theme = raw_def_theme if _SAFE_KEY_RE.match(raw_def_theme) else ""

        def _alloc_key(raw_key: str) -> str:
            base = re.sub(r"[^a-zA-Z0-9_-]+", "_", str(raw_key or "").strip()).strip("_")[:64]
            if not base:
                base = f"{pack_slug}_scene"[:64]
            cand = base
            if cand in existing_keys:
                cand = f"{pack_slug}_{base}"[:64]
            n = 2
            while cand in existing_keys:
                suffix = f"_{n}"
                cand = f"{base[: 64 - len(suffix)]}{suffix}"
                n += 1
            existing_keys.add(cand)
            return cand

        def _register_aliases(key: str, extra: list[str]) -> None:
            for al in extra:
                if al:
                    alias_map.setdefault(al, key)
                    alias_map.setdefault(al.lower(), key)

        # Pasada A: escenas declaradas explícitamente en pack.json["scenes"]
        for entry in pack_meta.get("scenes") or []:
            if not isinstance(entry, dict) or not entry.get("path"):
                continue
            raw_p = str(entry["path"]).strip().replace("\\", "/")
            prefix = f"/streamthemes/{pack_id}/"
            if raw_p.startswith(prefix):
                rel_p = raw_p[len(prefix):]
            elif raw_p.startswith("/"):
                continue
            else:
                rel_p = raw_p.lstrip("./")
            try:
                cand = (pack_dir / rel_p).resolve()
                if not cand.is_relative_to(pack_resolved) or not cand.is_file():
                    continue
            except (OSError, ValueError):
                continue
            if cand.suffix.lower() not in (".html", ".htm"):
                continue
            rel_posix = cand.relative_to(pack_resolved).as_posix()
            web_path = f"/streamthemes/{pack_id}/{rel_posix}"
            if web_path in existing_paths:
                continue

            raw_k = str(entry.get("key") or cand.parent.name).strip()
            key = _alloc_key(raw_k)
            name = _clean_scene_text(entry.get("name"), cand.parent.name.replace("_", " ").replace("-", " ").title(), 80)
            icon = _clean_scene_text(entry.get("icon"), pack_icon, 8)
            badge = _clean_scene_text(entry.get("badge"), key.upper(), 48)
            category = _clean_scene_text(entry.get("category"), "custom", 32)
            rel_dir = cand.parent.relative_to(pack_resolved).as_posix()
            aliases = list(dict.fromkeys([
                key,
                key.replace("_", "-"),
                key.replace("-", "_"),
                rel_dir,
                f"{pack_id}/{rel_dir}",
            ]))
            entry_family = str(entry.get("family") or "").strip().lower()
            entry_def_shape = str(entry.get("defaultShape") or "").strip()
            scene_obj = {
                "key": key,
                "packId": pack_id,
                "category": category,
                "name": name,
                "icon": icon,
                "path": web_path,
                "badge": badge,
                "aliases": aliases,
            }
            if entry_family and _SAFE_KEY_RE.match(entry_family):
                scene_obj["family"] = entry_family
            if entry_def_shape and _SAFE_KEY_RE.match(entry_def_shape):
                scene_obj["defaultShape"] = entry_def_shape
            base_scenes.append(scene_obj)
            existing_paths.add(web_path)
            _register_aliases(key, aliases)
            entry_theme = str(entry.get("defaultTheme") or "").strip()
            chosen_theme = entry_theme if _SAFE_KEY_RE.match(entry_theme) else pack_default_theme
            if chosen_theme:
                def_themes.setdefault(key, chosen_theme)

        # Pasada B: autodescubrimiento de overlays/**/index.html sin necesidad de registrar nada
        overlays_dir = pack_dir / "overlays"
        if not overlays_dir.is_dir():
            continue
        for idx_html in sorted(overlays_dir.rglob("index.html")):
            try:
                rel_posix = idx_html.relative_to(pack_dir).as_posix()
            except ValueError:
                continue
            web_path = f"/streamthemes/{pack_id}/{rel_posix}"
            if web_path in existing_paths:
                continue

            try:
                head = idx_html.read_text(encoding="utf-8", errors="ignore")[:8192]
            except OSError:
                head = ""

            rel_dir = idx_html.parent.relative_to(overlays_dir).as_posix()
            rel_slug = "main" if rel_dir == "." else rel_dir.replace("/", "_")
            m_key = re.search(r"sceneKey\s*:\s*['\"]([a-zA-Z0-9_-]{1,64})['\"]", head)
            raw_k = m_key.group(1) if m_key else f"{pack_slug}_{rel_slug}"
            key = _alloc_key(raw_k)

            fallback_title = ("Escena Principal" if rel_dir == "." else rel_dir.split("/")[-1]).replace("_", " ").replace("-", " ").title()
            m_title = re.search(r"<title[^>]*>(.*?)</title>", head, re.I | re.S)
            raw_title = html.unescape(m_title.group(1)) if m_title else fallback_title
            raw_title = re.split(r"\s+[—|]\s+Open Stream Suite", raw_title, maxsplit=1)[0]
            name = _clean_scene_text(raw_title, fallback_title, 80)

            m_family = re.search(r'<meta[^>]+name\s*=\s*["\']oss-scene-family["\'][^>]+content\s*=\s*["\']([a-zA-Z0-9_-]{1,32})["\']', head, re.I)
            meta_family = m_family.group(1).lower() if m_family else ""

            category = rel_dir.split("/", 1)[0] if "/" in rel_dir else "custom"
            aliases = list(dict.fromkeys([
                key,
                key.replace("_", "-"),
                key.replace("-", "_"),
                rel_dir,
                f"{pack_id}/{rel_dir}",
            ]))
            disc_obj = {
                "key": key,
                "packId": pack_id,
                "category": _clean_scene_text(category, "custom", 32),
                "name": name,
                "icon": pack_icon,
                "path": web_path,
                "badge": _clean_scene_text(key.upper(), "CUSTOM", 48),
                "aliases": aliases,
            }
            if meta_family and _SAFE_KEY_RE.match(meta_family):
                disc_obj["family"] = meta_family
            base_scenes.append(disc_obj)
            existing_paths.add(web_path)
            _register_aliases(key, aliases)
            if pack_default_theme:
                def_themes.setdefault(key, pack_default_theme)


def _load() -> dict:
    """Carga el catálogo + autodescubrimiento de packs (caché invalidada por mtime)."""
    global _cache, _cache_mtime
    if not CATALOG_FILE.exists():
        try_autobuild()
    if not CATALOG_FILE.exists():
        if _cache is None:
            logger.warning("⚠️ Catálogo de escenas ausente (%s): usa scripts/build_scenes_json.py", CATALOG_FILE)
            return {"scenes": [], "alias_map": {}, "default_themes": {}}
        return _cache

    mtime_key = _discovery_fingerprint()

    with _lock:
        if _cache is None or mtime_key != _cache_mtime:
            with open(CATALOG_FILE, "r", encoding="utf-8") as f:
                raw_data = json.load(f)

            base_scenes = [dict(s) for s in raw_data.get("scenes", [])]
            alias_map = dict(raw_data.get("alias_map", {}))
            def_themes = dict(raw_data.get("default_themes", {}))

            _discover_pack_scenes(base_scenes, alias_map, def_themes)

            raw_data["scenes"] = base_scenes
            raw_data["scene_count"] = len(base_scenes)
            raw_data["alias_map"] = alias_map
            raw_data["default_themes"] = def_themes
            _cache = raw_data
            _cache_mtime = mtime_key

        current = _cache or {"scenes": [], "alias_map": {}, "default_themes": {}}
        return current


def reload() -> dict:
    """Fuerza la recarga (tests / cambios en caliente)."""
    global _cache, _cache_mtime
    with _lock:
        _cache = None
        _cache_mtime = ()
    return _load()


def get_scenes() -> list[dict]:
    return list(_load().get("scenes", []))


def canonical_scene_keys() -> list[str]:
    return [s["key"] for s in get_scenes()]


def normalize_scene_key(raw_key) -> Optional[str]:
    """Devuelve la clave canónica de escena o None si no es una escena conocida."""
    if raw_key is None:
        return None
    key = str(raw_key).strip().strip("/")
    if not key:
        return None
    alias_map = _load().get("alias_map", {})
    if key in alias_map:
        return alias_map[key]
    low = key.lower()
    if low in alias_map:
        return alias_map[low]
    squashed = low.replace("-", "").replace("_", "")
    for alias, target in alias_map.items():
        if alias.lower().replace("-", "").replace("_", "") == squashed:
            return target
    return None


def is_known_scene(raw_key) -> bool:
    return normalize_scene_key(raw_key) is not None


def get_scene(raw_key) -> Optional[dict]:
    canonical = normalize_scene_key(raw_key)
    if not canonical:
        return None
    for scene in get_scenes():
        if scene["key"] == canonical:
            return scene
    return None


def scene_path(raw_key) -> Optional[str]:
    scene = get_scene(raw_key)
    return scene["path"] if scene else None


def default_themes() -> dict:
    return dict(_load().get("default_themes", {}))


def legacy_scene_target(raw_scene: str) -> Optional[str]:
    """Ruta a la que redirigir `/scenes/<raw_scene>/index.html`.

    - Las escenas del pack Maker viven bajo `/overlays/…` (el servidor monta
      `/overlays/` en Maker_Theme_Pack/overlays).
    - El resto se sirve por su ruta real `/streamthemes/<Pack>/overlays/…`.
    - `screens/…`, `maker/desk`, `just_chatting`… se aceptan como alias.
    """
    if raw_scene is None:
        return None
    raw = str(raw_scene).strip().strip("/")
    if raw.endswith("/index.html"):
        raw = raw[: -len("/index.html")]
    if not raw:
        return None

    scene = get_scene(raw)
    if scene is None:
        # último intento: quitar el prefijo de subcarpeta (screens/…) y reintentar
        if "/" in raw:
            scene = get_scene(raw.split("/", 1)[1])
    if scene is None:
        return None

    path = scene["path"]
    maker_prefix = "/streamthemes/Maker_Theme_Pack/overlays/"
    if path.startswith(maker_prefix):
        return "/overlays/" + path[len(maker_prefix):]
    return path


def describe() -> dict:
    """Resumen para diagnósticos (/api/status no lo usa; útil en tests)."""
    data = _load()
    return {
        "scenes": len(data.get("scenes", [])),
        "aliases": len(data.get("alias_map", {})),
        "catalog_file": str(CATALOG_FILE),
    }


__all__ = [
    "CATALOG_FILE",
    "canonical_scene_keys",
    "default_themes",
    "describe",
    "get_scene",
    "get_scenes",
    "is_known_scene",
    "legacy_scene_target",
    "normalize_scene_key",
    "reload",
    "scene_path",
]
