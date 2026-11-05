"""
server/routes/fusions_routes.py — Rutas HTTP de la API de Fusiones (Fusions)
Controladores REST para crear, listar, modificar, eliminar y aplicar estilos en lote a fusiones de overlays.
"""

from aiohttp import web
from server.routes.errors import internal_error_response, read_json_object
from server.services.fusions_service import (
    reset_fusion_batch,
    load_fusions,
    get_fusion_by_id,
    create_or_update_fusion,
    delete_fusion,
    apply_fusion_theme_batch,
    apply_fusion_shape_batch,
    apply_fusion_appearance_batch,
    save_fusion_member_appearance,
    activate_fusion_profile,
    export_fusion_as_pack,
)


async def handle_get_fusions(request):
    """Devuelve la lista de todas las fusiones configuradas"""
    fusions = load_fusions()
    return web.json_response({"status": "ok", "fusions": fusions})


async def handle_get_single_fusion(request):
    """Devuelve los datos de una fusión concreta"""
    fusion_id = request.match_info.get("id", "").strip()
    fusion = get_fusion_by_id(fusion_id)
    if not fusion:
        return web.json_response({"error": "Fusión no encontrada"}, status=404)
    return web.json_response({"status": "ok", "fusion": fusion})


async def handle_save_fusion(request):
    """Crea o actualiza una fusión de overlays"""
    body = await read_json_object(request)
    if body is None:
        return web.json_response({"error": "Payload JSON inválido"}, status=400)

    try:
        fusion = create_or_update_fusion(body)
        return web.json_response({"status": "ok", "fusion": fusion})
    except ValueError as e:
        return web.json_response({"error": str(e)}, status=400)
    except Exception as e:
        return internal_error_response("guardando la fusión", e)


async def handle_delete_fusion(request):
    """Elimina una fusión de overlays"""
    fusion_id = request.match_info.get("id", "").strip()
    if not fusion_id:
        return web.json_response({"error": "ID de fusión requerido"}, status=400)

    success = delete_fusion(fusion_id)
    if not success:
        return web.json_response({"error": "Fusión no encontrada"}, status=404)
    return web.json_response({"status": "ok", "deletedId": fusion_id})


def _value_error_status(error: Exception, fusion_id: str) -> int:
    """404 si lo que no existe es la fusión; 400 si el dato enviado es inválido.

    Antes TODO ValueError devolvía 404, así que un `themeId`/`shapeId` inexistente
    se reportaba como "no encontrado" (y con el fallo silencioso del servicio ni
    siquiera eso: ver `fusions_service._batch_result`).
    """
    message = str(error)
    if "no encontrada" in message and fusion_id in message:
        return 404
    return 400


async def handle_apply_fusion_theme(request):
    """Aplica un tema visual a todos los overlays pertenecientes a una fusión"""
    fusion_id = request.match_info.get("id", "").strip()
    body = await read_json_object(request)
    if body is None:
        return web.json_response({"error": "Payload JSON inválido"}, status=400)

    theme_id = str(body.get("themeId", "")).strip()
    if not theme_id:
        return web.json_response({"error": "themeId requerido"}, status=400)

    try:
        res = await apply_fusion_theme_batch(fusion_id, theme_id)
        return web.json_response(res)
    except ValueError as e:
        return web.json_response({"error": str(e)}, status=_value_error_status(e, fusion_id))
    except Exception as e:
        return internal_error_response("aplicando tema a la fusión", e)


async def handle_apply_fusion_shape(request):
    """Aplica una forma física a todos los overlays pertenecientes a una fusión"""
    fusion_id = request.match_info.get("id", "").strip()
    body = await read_json_object(request)
    if body is None:
        return web.json_response({"error": "Payload JSON inválido"}, status=400)

    shape_id = str(body.get("shapeId", "original")).strip()

    try:
        res = await apply_fusion_shape_batch(fusion_id, shape_id)
        return web.json_response(res)
    except ValueError as e:
        return web.json_response({"error": str(e)}, status=_value_error_status(e, fusion_id))
    except Exception as e:
        return internal_error_response("aplicando forma a la fusión", e)


async def handle_apply_fusion_appearance(request):
    """Aplica tema, forma y/u overrides en lote a todos los miembros de la fusión."""
    fusion_id = request.match_info.get("id", "").strip()
    body = await read_json_object(request)
    if body is None:
        return web.json_response({"error": "Payload JSON inválido"}, status=400)

    theme_id = body.get("themeId") if "themeId" in body else body.get("theme")
    shape_id = body.get("shapeId") if "shapeId" in body else body.get("shape")
    overrides = body.get("overrides")
    clear_overrides = bool(body.get("clearOverrides", False))

    try:
        res = await apply_fusion_appearance_batch(
            fusion_id,
            theme_id=theme_id,
            shape_id=shape_id,
            overrides=overrides,
            clear_overrides=clear_overrides,
        )
        return web.json_response(res)
    except ValueError as e:
        return web.json_response({"error": str(e)}, status=_value_error_status(e, fusion_id))
    except Exception as e:
        return internal_error_response("aplicando apariencia en lote a la fusión", e)


async def handle_save_fusion_member_appearance(request):
    """Guarda la apariencia individual (tema, forma, overrides) de un miembro dentro de una fusión."""
    fusion_id = request.match_info.get("id", "").strip()
    body = await read_json_object(request)
    if body is None:
        return web.json_response({"error": "Payload JSON inválido"}, status=400)

    target_id = str(body.get("targetId", "")).strip()
    if not target_id:
        return web.json_response({"error": "targetId requerido"}, status=400)

    appearance = body.get("appearance") if isinstance(body.get("appearance"), dict) else body
    apply_live = bool(body.get("applyLive", True))

    try:
        res = await save_fusion_member_appearance(fusion_id, target_id, appearance, apply_live=apply_live)
        return web.json_response(res)
    except ValueError as e:
        return web.json_response({"error": str(e)}, status=_value_error_status(e, fusion_id))
    except Exception as e:
        return internal_error_response("guardando apariencia del miembro de la fusión", e)


async def handle_activate_fusion(request):
    """Activa en 1 clic todo el perfil de la fusión (escenas, widgets, alertas y sus overrides) en directo."""
    fusion_id = request.match_info.get("id", "").strip()
    try:
        res = await activate_fusion_profile(fusion_id)
        return web.json_response(res)
    except ValueError as e:
        return web.json_response({"error": str(e)}, status=_value_error_status(e, fusion_id))
    except Exception as e:
        return internal_error_response("activando la fusión en directo", e)


async def handle_export_fusion_pack(request):
    """Exporta una fusión como pack propio standalone en `streamthemes/`.

    El pack resultante es un pack real autocontenido (cero symlinks), así que
    aparece solo en el catálogo y se puede exportar en .zip para compartir.
    """
    fusion_id = request.match_info.get("id", "").strip()
    body = await read_json_object(request)
    bake_overrides = True
    if isinstance(body, dict) and "bakeOverrides" in body:
        bake_overrides = bool(body.get("bakeOverrides"))
    try:
        res = export_fusion_as_pack(fusion_id, bake_overrides=bake_overrides)
        return web.json_response(res)
    except FileNotFoundError as e:
        return web.json_response({"error": str(e)}, status=404)
    except FileExistsError as e:
        return web.json_response({"error": str(e)}, status=409)
    except ValueError as e:
        return web.json_response({"error": str(e)}, status=400)
    except Exception as e:
        return internal_error_response("exportando la fusión como pack", e)


def register_fusions_routes(app):
    """Registra los endpoints HTTP para la gestión de Fusiones de overlays"""
    app.router.add_get("/api/fusions", handle_get_fusions)
    app.router.add_post("/api/fusions", handle_save_fusion)
    app.router.add_get("/api/fusions/{id}", handle_get_single_fusion)
    app.router.add_delete("/api/fusions/{id}", handle_delete_fusion)
    app.router.add_post("/api/fusions/{id}/apply-theme", handle_apply_fusion_theme)
    app.router.add_post("/api/fusions/{id}/apply-shape", handle_apply_fusion_shape)
    app.router.add_post("/api/fusions/{id}/apply-appearance", handle_apply_fusion_appearance)
    app.router.add_post("/api/fusions/{id}/member-appearance", handle_save_fusion_member_appearance)
    app.router.add_post("/api/fusions/{id}/activate", handle_activate_fusion)
    app.router.add_post("/api/fusions/{id}/reset", handle_reset_fusion)
    app.router.add_post("/api/fusions/{id}/export-pack", handle_export_fusion_pack)


async def handle_reset_fusion(request):
    """Restaura tema y forma de fábrica en todos los miembros de la fusión."""
    fusion_id = request.match_info.get("id", "").strip()
    try:
        res = await reset_fusion_batch(fusion_id)
        return web.json_response(res)
    except ValueError as e:
        return web.json_response({"error": str(e)}, status=_value_error_status(e, fusion_id))
    except Exception as e:
        return internal_error_response("reiniciando la fusión", e)
