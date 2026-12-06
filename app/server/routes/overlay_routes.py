"""
server/routes/overlay_routes.py — Rutas HTTP para gestión de textos de overlays y escenas
"""

from aiohttp import web
from server.config import logger
from server.state import system
from server.routes.errors import read_json_object
from server.services.overlay_service import (
    OVERLAY_TEXTS_FILE,
    CONFIG_JS_FILE,
    DEFAULT_OVERLAY_TEXTS,
    deep_merge,
    load_overlay_texts,
    save_overlay_texts_to_disk,
    reset_overlay_texts,
)

# Alias de compatibilidad hacia atrás
load_overlay_texts_from_disk = load_overlay_texts


async def handle_get_overlay_texts(request):
    """Devuelve todos los textos de las escenas y overlays en JSON"""
    lang = request.query.get("lang")
    data = load_overlay_texts(lang=lang)
    return web.json_response({"status": "ok", "texts": data})


async def handle_save_overlay_texts(request):
    """Guarda los textos modificados y emite evento WebSocket a todas las escenas conectadas en OBS"""
    body = await read_json_object(request)
    if body is None:
        return web.json_response({"error": "Payload JSON inválido"}, status=400)

    texts = body.get("texts", body)
    if not isinstance(texts, dict):
        return web.json_response({"error": "Estructura de textos no válida"}, status=400)

    merged = save_overlay_texts_to_disk(texts)
    full_merged = deep_merge(DEFAULT_OVERLAY_TEXTS, merged if isinstance(merged, dict) else texts)

    # Emitir evento en caliente a OBS Studio para actualizar textos y layout al instante
    await system.broadcast({
        "type": "overlay_texts_update",
        "changedSections": list(texts.keys()),
        "texts": full_merged,
    })

    logger.info("📢 Textos de escenas y overlays actualizados en vivo")
    return web.json_response({"status": "ok", "texts": full_merged})


async def handle_reset_overlay_texts(request):
    """Restaura todos los textos de overlays o una sección específica a los valores originales de fábrica"""
    section = "all"
    scene_key = None
    if request.can_read_body:
        body = await read_json_object(request)
        if body is None:
            return web.json_response({"error": "Payload JSON inválido"}, status=400)
        section = body.get("section", "all")
        scene_key = body.get("sceneKey")

    current_texts = reset_overlay_texts(section, scene_key=scene_key)
    await system.broadcast({
        "type": "overlay_texts_update",
        "texts": current_texts
    })
    logger.info(f"↺ Textos de overlays restaurados (sección: {section}, escena: {scene_key})")
    return web.json_response({"status": "ok", "texts": current_texts, "reset_section": section, "sceneKey": scene_key})


async def handle_scene_control(request):
    """Emite acciones en directo a escenas OBS (start/pause/reset/split/mode) vía WebSocket."""
    body = await read_json_object(request)
    if body is None:
        return web.json_response({"error": "Payload JSON inválido"}, status=400)
    action = str(body.get("action") or "").strip()
    if not action:
        return web.json_response({"error": "Falta 'action'"}, status=400)
    scene_key = str(body.get("sceneKey") or "*").strip() or "*"
    params = body.get("params") if isinstance(body.get("params"), dict) else {}
    event = {
        "type": "scene_control",
        "sceneKey": scene_key,
        "action": action,
        "params": params,
    }
    await system.broadcast(event)
    return web.json_response({"status": "ok", "event": event})


def register_overlay_routes(app):
    """Registra los endpoints para gestión de textos de overlays y escenas"""
    # Inicializar archivo si no existe
    if not OVERLAY_TEXTS_FILE.exists():
        save_overlay_texts_to_disk(DEFAULT_OVERLAY_TEXTS)

    app.router.add_get("/api/overlays/texts", handle_get_overlay_texts)
    app.router.add_post("/api/overlays/texts", handle_save_overlay_texts)
    app.router.add_post("/api/overlays/texts/reset", handle_reset_overlay_texts)
    app.router.add_post("/api/overlays/control", handle_scene_control)
