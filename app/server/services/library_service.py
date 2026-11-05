"""
server/services/library_service.py — Biblioteca dinámica en caliente e Importación/Exportación (.zip)

Proporciona:
  1. Autodescubrimiento en caliente por `mtime` de:
     - Packs (`streamthemes/<Pack>/pack.json`),
     - Temas (`streamthemes/<Pack>/styles/<Theme>/theme.json` -> autocompila `style.css`),
     - Formas (`streamthemes/<Pack>/shapes.css` -> asegura archivo si falta),
     - Escenas (`streamthemes/<Pack>/overlays/**/overlay.json`),
     - Widgets (`widgets/<Widget>/widget.json`).
  2. Exportación empaquetada en `.zip` (`GET /api/library/export?kind=pack|widget&id=<id>`),
     resolviendo archivos reales (sin enlaces simbólicos colgantes).
  3. Importación segura en `.zip` (`POST /api/library/import`):
     - Protección estricta anti-Zip-Slip (`..`, rutas absolutas, unidades Windows),
     - Rechazo explícito de enlaces simbólicos POSIX en el archivo `.zip`,
     - Lista blanca de extensiones web/multimedia seguras (rechaza `.py`, `.sh`, `.exe`, `.env`, etc.),
     - Control de límites anti-Zip-Bomb (máx. 500 entradas y 64 MB descomprimidos),
     - Detección de código ejecutable web (`.html`, `.js`) con soporte de confirmación,
     - Validación de manifiesto (`pack.json` o `widget.json`) y resolución de colisión de ID.
"""
from __future__ import annotations

import io
import json
import os
import re
import shutil
import tempfile
import threading
import zipfile
from pathlib import Path
from typing import Any

from server.config import BASE_DIR, WIDGETS_DIR, logger
from server.services.fs_utils import atomic_write_json, atomic_write_text

STREAMTHEMES_DIR = BASE_DIR / "streamthemes"

# Extensiones permitidas dentro de un paquete .zip importado
ALLOWED_ZIP_EXTENSIONS = {
    ".json",
    ".css",
    ".html",
    ".htm",
    ".js",
    ".svg",
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
    ".gif",
    ".avif",
    ".ico",
    ".woff",
    ".woff2",
    ".ttf",
    ".otf",
    ".mp3",
    ".wav",
    ".ogg",
    ".webm",
    ".mp4",
    ".md",
    ".txt",
}

FORBIDDEN_ZIP_EXTENSIONS = {
    ".py",
    ".pyc",
    ".pyo",
    ".pyd",
    ".sh",
    ".bash",
    ".zsh",
    ".exe",
    ".dll",
    ".so",
    ".dylib",
    ".bat",
    ".cmd",
    ".ps1",
    ".php",
    ".pl",
    ".rb",
    ".jar",
    ".bin",
    ".env",
}

EXECUTABLE_WEB_EXTENSIONS = {".js", ".html", ".htm"}

MAX_ZIP_ENTRIES = 500
MAX_ZIP_UNCOMPRESSED_BYTES = 64 * 1024 * 1024  # 64 MB
SAFE_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")

_lock = threading.Lock()
_overlay_cache: dict[str, Any] = {"sig": None, "items": []}
_widget_cache: dict[str, Any] = {"sig": None, "items": []}


class LibrarySecurityError(ValueError):
    """Error de seguridad o validación al inspeccionar/importar un archivo .zip."""


class LibraryCollisionError(FileExistsError):
    """El pack o widget ya existe y no se solicitó sobrescritura ni renombrado."""


def _stat_sig(paths: list[Path]) -> tuple:
    sig = []
    for p in paths:
        try:
            st = p.stat()
            sig.append((str(p), st.st_mtime_ns, st.st_size))
        except OSError:
            continue
    return tuple(sig)


def ensure_compiled_assets() -> dict[str, int]:
    """Compila automáticamente `theme.json -> style.css` y asegura `shapes.css` si faltan o son antiguos."""
    from server.services import theme_engine, theme_manager, theme_render

    compiled_themes = 0
    compiled_shapes = 0

    if not STREAMTHEMES_DIR.is_dir():
        return {"compiledThemes": 0, "compiledShapes": 0}

    for pack_dir in sorted(STREAMTHEMES_DIR.iterdir()):
        if not pack_dir.is_dir() or pack_dir.name.startswith("."):
            continue

        # 1. Compilar theme.json -> style.css cuando falte o haya cambiado theme.json
        styles_dir = pack_dir / "styles"
        if styles_dir.is_dir():
            for theme_dir in sorted(styles_dir.iterdir()):
                if not theme_dir.is_dir():
                    continue
                tj = theme_dir / "theme.json"
                css_file = theme_dir / "style.css"
                if not tj.is_file():
                    continue
                try:
                    need_build = (not css_file.is_file()) or (
                        css_file.stat().st_size == 0
                        or tj.stat().st_mtime_ns > css_file.stat().st_mtime_ns
                    )
                    if need_build:
                        t_data = json.loads(tj.read_text(encoding="utf-8"))
                        spec = theme_render.spec_from_meta(
                            t_data, pack_id=pack_dir.name, theme_id=theme_dir.name
                        )
                        css_text = theme_render.render_theme_css(spec)
                        atomic_write_text(css_file, css_text)
                        compiled_themes += 1
                except Exception as exc:
                    logger.warning(f"No se pudo autocompilar {tj}: {exc}")

        # 2. Asegurar shapes.css si el pack declara shapes y no existe shapes.css
        pack_json = pack_dir / "pack.json"
        shapes_css = pack_dir / "shapes.css"
        if pack_json.is_file() and not shapes_css.is_file():
            try:
                p_data = json.loads(pack_json.read_text(encoding="utf-8"))
                lines = [f"/* Auto-generated shapes.css for {pack_dir.name} */"]
                for sh in p_data.get("shapes", []) or []:
                    if not isinstance(sh, dict) or not sh.get("id"):
                        continue
                    sid = sh["id"]
                    tokens = sh.get("tokens") or {}
                    lines.append(f'body[data-theme-shape="{sid}"], [data-oss-shape="{sid}"] {{')
                    for tk, tv in tokens.items():
                        tk_css = tk if str(tk).startswith("--") else f"--shape-{tk}"
                        lines.append(f"  {tk_css}: {tv};")
                    lines.append("}")
                atomic_write_text(shapes_css, "\n".join(lines) + "\n")
                compiled_shapes += 1
            except Exception as exc:
                logger.warning(f"No se pudo generar shapes.css para {pack_dir.name}: {exc}")

    try:
        theme_manager._sync_themes_css_if_stale()
    except Exception as exc:
        logger.warning(f"Aviso sincronizando common/themes.css: {exc}")

    try:
        theme_engine.sync_if_stale()
    except Exception as exc:
        logger.warning(f"Aviso sincronizando theme_engine: {exc}")

    return {"compiledThemes": compiled_themes, "compiledShapes": compiled_shapes}


def discover_overlay_manifests(force: bool = False) -> list[dict]:
    """Descubre todos los `overlay.json` en `streamthemes/*/overlays/**/overlay.json` con caché por mtime."""
    if not STREAMTHEMES_DIR.is_dir():
        return []
    files = sorted(STREAMTHEMES_DIR.glob("*/overlays/**/overlay.json"))
    sig = _stat_sig(files)
    with _lock:
        if not force and _overlay_cache["sig"] == sig:
            return [dict(item) for item in _overlay_cache["items"]]

        items: list[dict] = []
        for mf in files:
            try:
                data = json.loads(mf.read_text(encoding="utf-8"))
                if not isinstance(data, dict):
                    continue
                pack_id = mf.parents[len(mf.relative_to(STREAMTHEMES_DIR).parts) - 2].name
                rel_folder = mf.parent.relative_to(BASE_DIR).as_posix()
                entry = str(data.get("entry") or "index.html").strip().lstrip("/")
                web_path = f"/{rel_folder}/{entry}"
                raw_id = str(data.get("id") or mf.parent.name).strip()
                if not raw_id:
                    continue
                item = {
                    "id": raw_id,
                    "key": raw_id,
                    "packId": str(data.get("packId") or pack_id),
                    "name": str(data.get("name") or raw_id),
                    "category": str(data.get("category") or "stream"),
                    "icon": str(data.get("icon") or "🎬"),
                    "badge": str(data.get("badge") or "OVERLAY"),
                    "description": str(data.get("description") or data.get("desc") or ""),
                    "path": web_path,
                    "defaultTheme": str(data.get("defaultTheme") or "maker"),
                    "defaultShape": str(data.get("defaultShape") or "original"),
                    "hasEmbeddedChat": bool(data.get("hasEmbeddedChat", False)),
                    "fields": list(data.get("fields") or []),
                }
                items.append(item)
            except Exception as exc:
                logger.warning(f"Error leyendo manifiesto overlay.json ({mf}): {exc}")

        _overlay_cache["sig"] = sig
        _overlay_cache["items"] = items
        return [dict(item) for item in items]


def discover_widget_manifests(force: bool = False) -> list[dict]:
    """Descubre todos los widgets en `widgets/*` leyendo su `widget.json` (o generando metadatos por defecto)."""
    if not WIDGETS_DIR.is_dir():
        return []
    dirs = sorted(
        p for p in WIDGETS_DIR.iterdir()
        if p.is_dir() and not p.name.startswith(".") and p.name != "__pycache__"
    )
    manifest_files = [d / "widget.json" for d in dirs if (d / "widget.json").is_file()]
    sig = (tuple(d.name for d in dirs), _stat_sig(manifest_files))
    with _lock:
        if not force and _widget_cache["sig"] == sig:
            return [dict(item) for item in _widget_cache["items"]]

        items: list[dict] = []
        for wdir in dirs:
            wid = wdir.name
            wjson = wdir / "widget.json"
            data: dict = {}
            if wjson.is_file():
                try:
                    loaded = json.loads(wjson.read_text(encoding="utf-8"))
                    if isinstance(loaded, dict):
                        data = loaded
                except Exception as exc:
                    logger.warning(f"Error leyendo widget.json de {wid}: {exc}")

            entry = str(data.get("entry") or "index.html").strip().lstrip("/")
            rec_size = data.get("recommendedSize")
            if not isinstance(rec_size, dict):
                rec_size = {"width": 500, "height": 200}

            items.append({
                "id": wid,
                "name": str(data.get("name") or wid.replace("_", " ").title()),
                "icon": str(data.get("icon") or "🧩"),
                "description": str(data.get("description") or f"Widget modular {wid}"),
                "entry": entry,
                "path": f"/widgets/{wid}/{entry}",
                "recommendedSize": rec_size,
                "supportsShapes": bool(data.get("supportsShapes", True)),
                "defaults": dict(data.get("defaults") or {}),
                "settingsSchema": list(data.get("settingsSchema") or []),
                "isBuiltin": wid in {"chat", "timer", "goal", "ticker", "shoutout", "promo"},
            })

        _widget_cache["sig"] = sig
        _widget_cache["items"] = items
        return [dict(item) for item in items]


def refresh_library() -> dict:
    """Fuerza el reescaneo en caliente de packs, temas, formas, escenas y widgets sin reiniciar el servidor."""
    compile_stats = ensure_compiled_assets()

    from server.services import components_catalog, scenes_catalog, theme_engine, theme_manager

    with _lock:
        _overlay_cache["sig"] = None
        _widget_cache["sig"] = None

    components_catalog.invalidate_shape_cache()
    try:
        theme_manager.sync_common_themes_css()
    except Exception as exc:
        logger.warning(f"Aviso sincronizando common/themes.css en refresh_library: {exc}")

    try:
        theme_engine.build_all()
    except Exception as exc:
        logger.warning(f"Aviso sincronizando theme_engine en refresh_library: {exc}")

    scenes_catalog.reload()

    try:
        from server.services.overlay_service import write_config_js
        write_config_js()
    except Exception as exc:
        logger.warning(f"Aviso regenerando config.js en refresh_library: {exc}")

    return build_library_catalog(force=True, compile_stats=compile_stats)


def build_library_catalog(force: bool = False, compile_stats: dict | None = None) -> dict:
    """Construye el catálogo completo de la Biblioteca (Packs, Escenas con fields[] y Widgets con settingsSchema[])."""
    if compile_stats is None:
        compile_stats = ensure_compiled_assets()

    from server.services.theme_manager import get_all_packs_and_themes

    packs_payload = get_all_packs_and_themes()
    packs = packs_payload.get("packs", []) if isinstance(packs_payload, dict) else []
    overlays = discover_overlay_manifests(force=force)
    widgets = discover_widget_manifests(force=force)

    return {
        "status": "ok",
        "packs": packs,
        "overlays": overlays,
        "widgets": widgets,
        "compiled": compile_stats,
    }


def _validate_zip_entry(info: zipfile.ZipInfo) -> tuple[str, str]:
    """Valida una entrada de ZipInfo contra Zip-Slip, symlinks y extensiones prohibidas.

    Devuelve `(clean_rel_path, ext_lower)`.
    """
    raw_name = info.filename.replace("\\", "/")
    if not raw_name or raw_name.startswith("/") or re.match(r"^[A-Za-z]:", raw_name):
        raise LibrarySecurityError(f"Ruta absoluta o inválida en ZIP rechazada: {info.filename!r}")

    parts = [p for p in raw_name.split("/") if p and p != "."]
    if any(p == ".." for p in parts):
        raise LibrarySecurityError(f"Intento de Path Traversal (Zip-Slip) rechazado: {info.filename!r}")

    # Detectar symlink POSIX en external_attr (modo S_IFLNK = 0o120000)
    unix_mode = (info.external_attr >> 16) & 0o170000
    if unix_mode == 0o120000:
        raise LibrarySecurityError(f"Enlace simbólico dentro del ZIP rechazado por seguridad: {info.filename!r}")

    clean_rel = "/".join(parts)
    if info.is_dir() or raw_name.endswith("/"):
        return clean_rel, ""

    ext = Path(parts[-1]).suffix.lower()
    if ext in FORBIDDEN_ZIP_EXTENSIONS:
        raise LibrarySecurityError(f"Tipo de archivo ejecutable/servidor no permitido en ZIP ({ext}): {info.filename!r}")
    if ext not in ALLOWED_ZIP_EXTENSIONS:
        raise LibrarySecurityError(f"Extensión de archivo no permitida en biblioteca ({ext or 'sin extensión'}): {info.filename!r}")

    return clean_rel, ext


def inspect_library_zip(zip_bytes: bytes) -> dict:
    """Inspecciona y valida un archivo `.zip` en memoria antes de extraerlo."""
    if not zip_bytes:
        raise LibrarySecurityError("El archivo .zip está vacío.")
    try:
        zf = zipfile.ZipFile(io.BytesIO(zip_bytes), "r")
    except Exception as exc:
        raise LibrarySecurityError(f"El archivo no es un .zip válido: {exc}") from exc

    with zf:
        infos = zf.infolist()
        if not infos:
            raise LibrarySecurityError("El archivo .zip no contiene ficheros.")
        if len(infos) > MAX_ZIP_ENTRIES:
            raise LibrarySecurityError(f"El archivo .zip supera el máximo de {MAX_ZIP_ENTRIES} entradas.")

        total_uncompressed = 0
        file_entries: list[tuple[zipfile.ZipInfo, str, str]] = []
        has_executable_web = False

        for info in infos:
            clean_rel, ext = _validate_zip_entry(info)
            if not clean_rel or info.is_dir() or info.filename.endswith("/"):
                continue
            # Omitir basura de macOS / sistema
            if "__MACOSX" in clean_rel.split("/") or clean_rel.endswith(".DS_Store"):
                continue
            total_uncompressed += max(0, int(info.file_size or 0))
            if total_uncompressed > MAX_ZIP_UNCOMPRESSED_BYTES:
                raise LibrarySecurityError("El tamaño descomprimido del .zip supera el límite de 64 MB.")
            if ext in EXECUTABLE_WEB_EXTENSIONS:
                has_executable_web = True
            file_entries.append((info, clean_rel, ext))

        if not file_entries:
            raise LibrarySecurityError("El archivo .zip no contiene archivos válidos.")

        # Detectar si todas las rutas comparten una carpeta raíz única
        first_parts = {rel.split("/")[0] for _, rel, _ in file_entries if "/" in rel}
        all_have_slash = all("/" in rel for _, rel, _ in file_entries)
        common_prefix = next(iter(first_parts)) if (all_have_slash and len(first_parts) == 1) else ""

        def strip_prefix(rel_path: str) -> str:
            if common_prefix and rel_path.startswith(common_prefix + "/"):
                return rel_path[len(common_prefix) + 1 :]
            return rel_path

        normalized_map = {strip_prefix(rel): info for info, rel, _ in file_entries}

        kind = None
        manifest_data = None
        if "pack.json" in normalized_map:
            kind = "pack"
            try:
                manifest_data = json.loads(zf.read(normalized_map["pack.json"]).decode("utf-8"))
            except Exception as exc:
                raise LibrarySecurityError(f"pack.json inválido en el .zip: {exc}") from exc
        elif "widget.json" in normalized_map:
            kind = "widget"
            try:
                manifest_data = json.loads(zf.read(normalized_map["widget.json"]).decode("utf-8"))
            except Exception as exc:
                raise LibrarySecurityError(f"widget.json inválido en el .zip: {exc}") from exc
        else:
            raise LibrarySecurityError(
                "El archivo .zip debe incluir un manifiesto 'pack.json' (para un Pack) o 'widget.json' (para un Widget) en su raíz."
            )

        if not isinstance(manifest_data, dict):
            raise LibrarySecurityError("El manifiesto principal debe ser un objeto JSON.")

        item_id = str(manifest_data.get("id") or common_prefix or "").strip()
        if not item_id or not SAFE_ID_RE.match(item_id):
            raise LibrarySecurityError(
                f"Identificador de paquete inválido ({item_id!r}). Usa solo letras, números, guiones y guiones bajos."
            )

        return {
            "kind": kind,
            "id": item_id,
            "name": str(manifest_data.get("name") or item_id),
            "manifest": manifest_data,
            "commonPrefix": common_prefix,
            "fileCount": len(file_entries),
            "uncompressedBytes": total_uncompressed,
            "hasExecutableWebCode": has_executable_web,
        }


def import_library_zip(
    zip_bytes: bytes,
    *,
    overwrite: bool = False,
    confirm_executable: bool = True,
    new_id: str | None = None,
) -> dict:
    """Valida e instala de forma atómica un Pack o Widget desde un `.zip`."""
    inspection = inspect_library_zip(zip_bytes)
    if inspection["hasExecutableWebCode"] and not confirm_executable:
        return {
            "status": "confirmation_required",
            "requiresConfirmation": True,
            "hasExecutableWebCode": True,
            "kind": inspection["kind"],
            "id": inspection["id"],
            "name": inspection["name"],
            "message": "El paquete contiene archivos HTML/JS que se ejecutarán en las vistas de OBS/Panel. Confirma la importación para continuar.",
        }

    kind = inspection["kind"]
    target_id = str(new_id or inspection["id"]).strip()
    if not SAFE_ID_RE.match(target_id):
        raise LibrarySecurityError(f"ID destino inválido: {target_id!r}")

    dest_parent = STREAMTHEMES_DIR if kind == "pack" else WIDGETS_DIR
    dest_parent.mkdir(parents=True, exist_ok=True)
    dest_dir = (dest_parent / target_id).resolve()
    if not dest_dir.is_relative_to(dest_parent.resolve()):
        raise LibrarySecurityError("Ruta de destino fuera del directorio de la biblioteca.")

    if dest_dir.exists() and not overwrite:
        raise LibraryCollisionError(
            f"Ya existe un {kind} con el identificador '{target_id}'. Activa 'overwrite' o indica 'newId' para importarlo como copia."
        )

    common_prefix = inspection["commonPrefix"]

    with tempfile.TemporaryDirectory(prefix="oss_zip_import_") as tmp_root_str:
        tmp_extract = Path(tmp_root_str) / target_id
        tmp_extract.mkdir(parents=True, exist_ok=True)
        tmp_extract_resolved = tmp_extract.resolve()

        with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as zf:
            for info in zf.infolist():
                clean_rel, _ = _validate_zip_entry(info)
                if not clean_rel or info.is_dir() or info.filename.endswith("/"):
                    continue
                if "__MACOSX" in clean_rel.split("/") or clean_rel.endswith(".DS_Store"):
                    continue
                rel_inside = clean_rel
                if common_prefix and rel_inside.startswith(common_prefix + "/"):
                    rel_inside = rel_inside[len(common_prefix) + 1 :]
                if not rel_inside:
                    continue

                out_file = (tmp_extract / rel_inside).resolve()
                if not out_file.is_relative_to(tmp_extract_resolved):
                    raise LibrarySecurityError(f"Ruta fuera de sandbox al extraer: {rel_inside!r}")

                out_file.parent.mkdir(parents=True, exist_ok=True)
                with zf.open(info, "r") as src_f, open(out_file, "wb") as dst_f:
                    shutil.copyfileobj(src_f, dst_f)

        # Si se renombró con new_id, actualizar el campo id del manifiesto y evitar colisiones
        manifest_filename = "pack.json" if kind == "pack" else "widget.json"
        mf_path = tmp_extract / manifest_filename
        renamed_shapes: dict[str, str] = {}
        if mf_path.is_file():
            try:
                mdata = json.loads(mf_path.read_text(encoding="utf-8"))
                mdata["id"] = target_id
                if kind == "pack" and target_id != inspection["id"]:
                    from server.services.components_catalog import get_pack_shape_ids
                    existing_shapes = get_pack_shape_ids()
                    prefix = re.sub(r"[^a-z0-9]+", "_", target_id.lower()).strip("_") or "custom"
                    for sh in mdata.get("shapes") or []:
                        if isinstance(sh, dict) and sh.get("id"):
                            old_sid = str(sh["id"])
                            if old_sid in existing_shapes and not old_sid.startswith(prefix + "_"):
                                new_sid = f"{prefix}_{old_sid}"
                                renamed_shapes[old_sid] = new_sid
                                sh["id"] = new_sid
                    if mdata.get("defaultShape") in renamed_shapes:
                        mdata["defaultShape"] = renamed_shapes[mdata["defaultShape"]]
                atomic_write_json(mf_path, mdata)
            except Exception as exc:
                raise LibrarySecurityError(f"No se pudo actualizar {manifest_filename}: {exc}") from exc

        if kind == "pack" and target_id != inspection["id"]:
            prefix = re.sub(r"[^a-z0-9]+", "_", target_id.lower()).strip("_") or "custom"
            if renamed_shapes:
                shapes_css_file = tmp_extract / "shapes.css"
                if shapes_css_file.is_file():
                    try:
                        css_txt = shapes_css_file.read_text(encoding="utf-8")
                        for old_sid, new_sid in renamed_shapes.items():
                            css_txt = css_txt.replace(f'"{old_sid}"', f'"{new_sid}"')
                        atomic_write_text(shapes_css_file, css_txt)
                    except Exception as exc:
                        logger.warning(f"No se pudo renombrar shapes en shapes.css: {exc}")

            for ov_mf in sorted(tmp_extract.glob("overlays/**/overlay.json")):
                try:
                    ov_data = json.loads(ov_mf.read_text(encoding="utf-8"))
                    if isinstance(ov_data, dict):
                        ov_data["packId"] = target_id
                        old_oid = str(ov_data.get("id") or ov_mf.parent.name).strip()
                        if not old_oid.startswith(prefix + "_"):
                            ov_data["id"] = f"{prefix}_{old_oid}"
                        if ov_data.get("defaultShape") in renamed_shapes:
                            ov_data["defaultShape"] = renamed_shapes[ov_data["defaultShape"]]
                        atomic_write_json(ov_mf, ov_data)
                except Exception as exc:
                    logger.warning(f"No se pudo actualizar overlay.json en import ({ov_mf}): {exc}")

        if kind == "widget":
            # Asegurar config.json inicial si el widget no lo trae
            cfg_path = tmp_extract / "config.json"
            if not cfg_path.is_file():
                defaults = dict((inspection["manifest"].get("defaults") or {}))
                defaults.setdefault("styleOverrides", {})
                atomic_write_json(cfg_path, defaults)

        if dest_dir.exists():
            shutil.rmtree(dest_dir)
        shutil.move(str(tmp_extract), str(dest_dir))

    catalog = refresh_library()
    logger.info(f"📦 Paquete importado en biblioteca: kind={kind}, id={target_id}")
    return {
        "status": "ok",
        "kind": kind,
        "id": target_id,
        "name": inspection["name"],
        "fileCount": inspection["fileCount"],
        "hasExecutableWebCode": inspection["hasExecutableWebCode"],
        "catalog": catalog,
    }


def export_library_zip(kind: str, item_id: str) -> tuple[bytes, str]:
    """Empaqueta un Pack (`streamthemes/<id>`) o Widget (`widgets/<id>`) en un `.zip` autónomo y sin symlinks."""
    kind_clean = str(kind or "").strip().lower()
    id_clean = str(item_id or "").strip()
    if kind_clean not in ("pack", "widget"):
        raise ValueError("El parámetro 'kind' debe ser 'pack' o 'widget'.")
    if not id_clean or not SAFE_ID_RE.match(id_clean):
        raise ValueError(f"Identificador inválido: {id_clean!r}")

    ensure_compiled_assets()

    base_parent = STREAMTHEMES_DIR if kind_clean == "pack" else WIDGETS_DIR
    source_dir = (base_parent / id_clean).resolve()
    if not source_dir.is_dir() or not source_dir.is_relative_to(base_parent.resolve()):
        raise FileNotFoundError(f"No existe el {kind_clean} '{id_clean}' en la biblioteca.")

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for root, dirs, files in os.walk(source_dir, followlinks=True):
            dirs[:] = sorted(
                d for d in dirs
                if not d.startswith(".") and d not in ("__pycache__", "node_modules")
            )
            root_path = Path(root)
            rel_dir = root_path.relative_to(source_dir).as_posix()
            for fname in sorted(files):
                if fname.startswith(".") or fname.endswith((".pyc", ".pyo", ".bak")):
                    continue
                fpath = root_path / fname
                if not fpath.is_file():
                    continue
                ext = fpath.suffix.lower()
                if ext not in ALLOWED_ZIP_EXTENSIONS:
                    continue
                arc_rel = f"{id_clean}/{fname}" if rel_dir == "." else f"{id_clean}/{rel_dir}/{fname}"
                zf.write(fpath.resolve(), arcname=arc_rel)

    filename = f"{id_clean}.zip"
    return buf.getvalue(), filename
