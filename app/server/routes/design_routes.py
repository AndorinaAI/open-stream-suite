"""
server/routes/design_routes.py — API HTTP limpia v5 para Tema × Forma × Overrides.
"""
from aiohttp import web

from server.routes.errors import (
    internal_error_response,
    invalid_json_response,
    read_json_object,
)
from server.services import design_service
from server.state import system


async def handle_get_catalog(request):
    return web.json_response({"status": "ok", **design_service.get_catalog_payload()})


async def handle_get_state(request):
    return web.json_response({"status": "ok", **design_service.get_state_payload()})


async def handle_save_global(request):
    body = await read_json_object(request)
    if body is None:
        return invalid_json_response(with_status_key=True)
    try:
        res = await design_service.set_global_design(
            theme=body.get("theme"),
            shape=body.get("shape"),
            overrides=body.get("overrides"),
            replace_overrides=bool(body.get("replaceOverrides", False)),
            backdrop=body.get("backdrop") if "backdrop" in body else design_service._UNSET,
            clear_scene_backdrops=bool(body.get("clearSceneBackdrops", False)),
        )
        return web.json_response({"status": "ok", **res})
    except ValueError as exc:
        return web.json_response({"status": "error", "error": str(exc)}, status=400)
    except Exception as exc:
        return internal_error_response("guardando diseño global", exc, with_status_key=True)


async def handle_save_target(request):
    target_id = request.match_info.get("target_id", "")
    body = await read_json_object(request)
    if body is None:
        return invalid_json_response(with_status_key=True)
    try:
        res = await design_service.set_target_design(target_id, body)
        return web.json_response({"status": "ok", **res})
    except ValueError as exc:
        return web.json_response({"status": "error", "error": str(exc)}, status=400)
    except Exception as exc:
        return internal_error_response("guardando diseño de componente", exc, with_status_key=True)


async def handle_reset_target(request):
    target_id = request.match_info.get("target_id", "")
    try:
        res = await design_service.reset_target_design(target_id)
        return web.json_response({"status": "ok", **res})
    except ValueError as exc:
        return web.json_response({"status": "error", "error": str(exc)}, status=400)
    except Exception as exc:
        return internal_error_response("restaurando diseño de componente", exc, with_status_key=True)


async def handle_save_theme(request):
    body = await read_json_object(request)
    if body is None:
        return invalid_json_response(with_status_key=True)
    try:
        meta = design_service.save_custom_theme(body.get("packId") or design_service.USER_PALETTES_PACK_ID, body)
        await system.broadcast({
            "type": "design_assets_updated",
            "assetsVersion": design_service.get_assets_version(),
        })
        return web.json_response({"status": "ok", "theme": meta, "assetsVersion": design_service.get_assets_version()})
    except ValueError as exc:
        return web.json_response({"status": "error", "error": str(exc)}, status=400)
    except Exception as exc:
        return internal_error_response("guardando tema personalizado", exc, with_status_key=True)


async def handle_delete_theme(request):
    pack_id = request.match_info.get("pack_id", "")
    theme_id = request.match_info.get("theme_id", "")
    try:
        res = await design_service.delete_custom_theme(pack_id, theme_id)
        return web.json_response({"status": "ok", **res})
    except ValueError as exc:
        return web.json_response({"status": "error", "error": str(exc)}, status=400)
    except Exception as exc:
        return internal_error_response("eliminando paleta personalizada", exc, with_status_key=True)


async def handle_create_pack(request):
    body = await read_json_object(request)
    if body is None:
        return invalid_json_response(with_status_key=True)
    try:
        meta = design_service.create_pack(body)
        await system.broadcast({
            "type": "design_assets_updated",
            "assetsVersion": design_service.get_assets_version(),
        })
        return web.json_response({"status": "ok", "pack": meta, "assetsVersion": design_service.get_assets_version()})
    except ValueError as exc:
        return web.json_response({"status": "error", "error": str(exc)}, status=400)
    except Exception as exc:
        return internal_error_response("creando pack de temas", exc, with_status_key=True)


async def handle_export_pack(request):
    pack_id = request.match_info.get("pack_id", "")
    try:
        raw = design_service.export_pack_zip(pack_id)
        return web.Response(
            body=raw,
            content_type="application/zip",
            headers={"Content-Disposition": f'attachment; filename="{pack_id}.zip"'},
        )
    except ValueError as exc:
        return web.json_response({"status": "error", "error": str(exc)}, status=404)
    except Exception as exc:
        return internal_error_response("exportando pack ZIP", exc, with_status_key=True)


async def handle_import_pack(request):
    try:
        reader = await request.multipart()
        field = await reader.next()
        if field is None:
            return web.json_response({"status": "error", "error": "Falta archivo .zip"}, status=400)
        data = await field.read(decode=False)
        res = design_service.import_pack_zip(data)
        await system.broadcast({
            "type": "design_assets_updated",
            "assetsVersion": design_service.get_assets_version(),
        })
        return web.json_response({"status": "ok", **res, "assetsVersion": design_service.get_assets_version()})
    except ValueError as exc:
        return web.json_response({"status": "error", "error": str(exc)}, status=400)
    except Exception as exc:
        return internal_error_response("importando pack ZIP", exc, with_status_key=True)


async def handle_list_fusions(request):
    state = design_service.load_state()
    return web.json_response({"status": "ok", "fusions": state.get("fusions", {})})


async def handle_save_fusion(request):
    body = await read_json_object(request)
    if body is None:
        return invalid_json_response(with_status_key=True)
    try:
        fusion = await design_service.save_fusion(body)
        return web.json_response({"status": "ok", "fusion": fusion})
    except ValueError as exc:
        return web.json_response({"status": "error", "error": str(exc)}, status=400)
    except Exception as exc:
        return internal_error_response("guardando perfil de fusión", exc, with_status_key=True)


async def handle_delete_fusion(request):
    fid = request.match_info.get("fusion_id", "")
    removed = await design_service.delete_fusion(fid)
    if not removed:
        return web.json_response({"status": "error", "error": "Perfil no encontrado"}, status=404)
    return web.json_response({"status": "ok", "deleted": fid})


async def handle_activate_fusion(request):
    fid = request.match_info.get("fusion_id", "")
    try:
        res = await design_service.activate_fusion(fid)
        return web.json_response({"status": "ok", **res})
    except ValueError as exc:
        return web.json_response({"status": "error", "error": str(exc)}, status=404)
    except Exception as exc:
        return internal_error_response("activando perfil de fusión", exc, with_status_key=True)


def register_design_routes(app):
    design_service.build_assets()
    app.router.add_get("/api/design/catalog", handle_get_catalog)
    app.router.add_get("/api/design/state", handle_get_state)
    app.router.add_post("/api/design/global", handle_save_global)
    app.router.add_post("/api/design/target/{target_id:.+}/reset", handle_reset_target)
    app.router.add_post("/api/design/target/{target_id:.+}", handle_save_target)
    app.router.add_post("/api/design/theme", handle_save_theme)
    app.router.add_delete("/api/design/theme/{pack_id}/{theme_id}", handle_delete_theme)
    app.router.add_post("/api/design/pack", handle_create_pack)
    app.router.add_get("/api/design/export/{pack_id}", handle_export_pack)
    app.router.add_post("/api/design/import", handle_import_pack)
    app.router.add_get("/api/design/fusions", handle_list_fusions)
    app.router.add_post("/api/design/fusions", handle_save_fusion)
    app.router.add_delete("/api/design/fusions/{fusion_id}", handle_delete_fusion)
    app.router.add_post("/api/design/fusions/{fusion_id}/activate", handle_activate_fusion)
