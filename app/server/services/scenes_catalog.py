"""Catálogo único de escenas (fuente de verdad compartida backend/frontend).

`app/scenes.json` se GENERA desde `app/alerts/js/themes/05-scenes-data.js`
(ver `scripts/build_scenes_json.py`) y es lo que el backend usa para:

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

import json
import logging
import threading
from pathlib import Path
from typing import Optional

from server.config import BASE_DIR

logger = logging.getLogger("OpenStreamSuite")

CATALOG_FILE = BASE_DIR / "scenes.json"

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


def _load() -> dict:
    """Carga el catálogo (con caché invalidada por mtime de scenes.json y overlay.json)."""
    global _cache, _cache_mtime
    if not CATALOG_FILE.exists():
        try_autobuild()
    if not CATALOG_FILE.exists():
        if _cache is None:
            logger.warning("⚠️ Catálogo de escenas ausente (%s): usa scripts/build_scenes_json.py", CATALOG_FILE)
            return {"scenes": [], "alias_map": {}, "default_themes": {}}
        return _cache

    try:
        from server.services.library_service import discover_overlay_manifests
        overlay_manifests = discover_overlay_manifests()
    except Exception:
        overlay_manifests = []

    ov_sig = tuple((m.get("id"), m.get("path"), len(m.get("fields") or [])) for m in overlay_manifests)
    mtime_key = (CATALOG_FILE.stat().st_mtime, ov_sig)

    with _lock:
        if _cache is None or mtime_key != _cache_mtime:
            with open(CATALOG_FILE, "r", encoding="utf-8") as f:
                raw_data = json.load(f)

            base_scenes = [dict(s) for s in raw_data.get("scenes", [])]
            alias_map = dict(raw_data.get("alias_map", {}))
            def_themes = dict(raw_data.get("default_themes", {}))

            by_key = {s["key"]: s for s in base_scenes if s.get("key")}
            by_path = {s.get("path"): s for s in base_scenes if s.get("path")}

            for mf in overlay_manifests:
                mf_id = str(mf.get("id") or "").strip()
                mf_path = str(mf.get("path") or "").strip()
                existing = by_key.get(mf_id) or by_path.get(mf_path)
                if existing is not None:
                    # Enriquecer escena conocida con metadatos declarativos de overlay.json
                    existing["fields"] = list(mf.get("fields") or [])
                    existing["hasEmbeddedChat"] = bool(mf.get("hasEmbeddedChat", False))
                    existing["defaultShape"] = str(mf.get("defaultShape") or "original")
                    if mf.get("description") and not existing.get("desc"):
                        existing["desc"] = mf["description"]
                elif mf_id and mf_path:
                    # Escena descubierta dinámicamente (p. ej. de un 5º pack importado o fusión exportada)
                    new_scene = {
                        "key": mf_id,
                        "packId": str(mf.get("packId") or ""),
                        "name": str(mf.get("name") or mf_id),
                        "cat": str(mf.get("category") or "stream"),
                        "icon": str(mf.get("icon") or "🎬"),
                        "badge": str(mf.get("badge") or "OVERLAY"),
                        "desc": str(mf.get("description") or ""),
                        "path": mf_path,
                        "defaultTheme": str(mf.get("defaultTheme") or "maker"),
                        "defaultShape": str(mf.get("defaultShape") or "original"),
                        "hasEmbeddedChat": bool(mf.get("hasEmbeddedChat", False)),
                        "fields": list(mf.get("fields") or []),
                    }
                    base_scenes.append(new_scene)
                    by_key[mf_id] = new_scene
                    by_path[mf_path] = new_scene
                    def_themes[mf_id] = new_scene["defaultTheme"]
                    for candidate_alias in {
                        mf_id,
                        mf_id.lower(),
                        mf_id.replace("-", "_"),
                        mf_id.replace("_", "-"),
                    }:
                        alias_map.setdefault(candidate_alias, mf_id)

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
