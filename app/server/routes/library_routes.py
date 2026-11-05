"""
server/routes/library_routes.py — Rutas HTTP para Biblioteca Dinámica, Manifiestos e Importar/Exportar (.zip)

Rutas expuestas:
  - GET  /api/library/catalog       -> Catálogo unificado en caliente (packs, overlays con fields[], widgets con settingsSchema[])
  - POST /api/library/refresh       -> Reescaneo inmediato en caliente + autocompilación de temas/formas sin reiniciar
  - GET  /api/library/export        -> Descarga un Pack o Widget como archivo `.zip` autónomo (`?kind=pack|widget&id=...`)
  - POST /api/library/import        -> Importa un archivo `.zip` (multipart `file` o base64 JSON) con validación anti-Zip-Slip
"""
from __future__ import annotations

import base64
from aiohttp import web

from server.config import logger
from server.state import system
from server.services.library_service import (
    LibraryCollisionError,
    LibrarySecurityError,
    build_library_catalog,
    export_library_zip,
    import_library_zip,
    refresh_library,
)


async def handle_get_library_catalog(request: web.Request) -> web.Response:
    force = request.query.get("force", "").lower() in ("1", "true", "yes")
    data = refresh_library() if force else build_library_catalog(force=False)
    return web.json_response(data)


async def handle_refresh_library(request: web.Request) -> web.Response:
    data = refresh_library()
    await system.broadcast({
        "type": "library_refreshed",
        "packsCount": len(data.get("packs") or []),
        "overlaysCount": len(data.get("overlays") or []),
        "widgetsCount": len(data.get("widgets") or []),
    })
    return web.json_response(data)


async def handle_export_library_zip(request: web.Request) -> web.Response:
    kind = request.query.get("kind", "pack").strip().lower()
    item_id = request.query.get("id", "").strip()
    if not item_id:
        return web.json_response(
            {"status": "error", "error": "Falta el parámetro 'id' a exportar."},
            status=400,
        )
    try:
        zip_bytes, filename = export_library_zip(kind, item_id)
    except FileNotFoundError as exc:
        return web.json_response({"status": "error", "error": str(exc)}, status=404)
    except ValueError as exc:
        return web.json_response({"status": "error", "error": str(exc)}, status=400)
    except Exception as exc:
        logger.error(f"Error exportando {kind}:{item_id} en .zip: {exc}")
        return web.json_response({"status": "error", "error": "Error al generar el archivo .zip"}, status=500)

    return web.Response(
        body=zip_bytes,
        content_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
    )


async def handle_import_library_zip(request: web.Request) -> web.Response:
    overwrite = request.query.get("overwrite", "").lower() in ("1", "true", "yes")
    confirm_exec = request.query.get("confirmExecutable", "true").lower() in ("1", "true", "yes")
    new_id = request.query.get("newId", "").strip() or None
    zip_bytes = b""

    content_type = (request.content_type or "").lower()
    if "multipart" in content_type:
        reader = await request.multipart()
        while True:
            part = await reader.next()
            if part is None:
                break
            if part.name == "file":
                zip_bytes = await part.read(decode=False)
            elif part.name == "overwrite":
                val = (await part.text()).strip().lower()
                overwrite = val in ("1", "true", "yes")
            elif part.name == "confirmExecutable":
                val = (await part.text()).strip().lower()
                confirm_exec = val in ("1", "true", "yes")
            elif part.name == "newId":
                val = (await part.text()).strip()
                if val:
                    new_id = val
    elif "application/json" in content_type:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"status": "error", "error": "JSON inválido"}, status=400)
        b64_data = body.get("zipBase64") or body.get("data") or ""
        if isinstance(b64_data, str) and b64_data:
            if "," in b64_data and b64_data.startswith("data:"):
                b64_data = b64_data.split(",", 1)[1]
            try:
                zip_bytes = base64.b64decode(b64_data)
            except Exception:
                return web.json_response({"status": "error", "error": "Base64 inválido"}, status=400)
        if "overwrite" in body:
            overwrite = bool(body.get("overwrite"))
        if "confirmExecutable" in body:
            confirm_exec = bool(body.get("confirmExecutable"))
        if body.get("newId"):
            new_id = str(body.get("newId")).strip()
    else:
        zip_bytes = await request.read()

    try:
        result = import_library_zip(
            zip_bytes,
            overwrite=overwrite,
            confirm_executable=confirm_exec,
            new_id=new_id,
        )
    except LibraryCollisionError as exc:
        return web.json_response(
            {"status": "collision", "error": str(exc)},
            status=409,
        )
    except LibrarySecurityError as exc:
        return web.json_response(
            {"status": "error", "error": str(exc)},
            status=400,
        )
    except Exception as exc:
        logger.error(f"Error importando paquete .zip: {exc}")
        return web.json_response(
            {"status": "error", "error": f"No se pudo importar el archivo .zip: {exc}"},
            status=500,
        )

    if result.get("status") == "ok":
        await system.broadcast({
            "type": "library_refreshed",
            "importedKind": result.get("kind"),
            "importedId": result.get("id"),
        })
    return web.json_response(result)


def register_library_routes(app: web.Application) -> None:
    app.router.add_get("/api/library/catalog", handle_get_library_catalog)
    app.router.add_post("/api/library/refresh", handle_refresh_library)
    app.router.add_get("/api/library/export", handle_export_library_zip)
    app.router.add_post("/api/library/import", handle_import_library_zip)

