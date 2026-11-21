"""
server/routes/alerts_routes.py — Rutas HTTP v5 de Alertas en Vivo.
Mantiene exportado `format_alert_event` para EventSub, WS y Stream Deck.
"""
from aiohttp import web

from server.config import logger
from server.routes.errors import (
    internal_error_response,
    invalid_json_response,
    read_json_object,
)
from server.services import design_service
from server.services.alerts_service import (
    ALERTS_CONFIG_FILE,
    DEFAULT_ALERTS,
    format_alert_event,
    load_alerts_config,
    save_alerts_config,
    test_alert_service,
)
from server.state import system


async def handle_get_alerts_config(request):
    """Devuelve toda la configuración de alertas + estado de diseño Card/Banner v5."""
    cfg = load_alerts_config()
    return web.json_response({
        "status": "ok",
        "config": {"alerts": cfg},
        "alerts": cfg,
        "designState": design_service.get_state_payload(),
    })


async def handle_save_alerts_config(request):
    """Guarda alerts_config.json y difunde actualización a OBS por WebSocket."""
    data = await read_json_object(request)
    if data is None:
        return invalid_json_response(with_status_key=False)
    try:
        new_cfg = data.get("alerts", data)
        if not isinstance(new_cfg, dict):
            return web.json_response({"error": "Estructura de alertas no válida"}, status=400)
        if not save_alerts_config(new_cfg):
            return web.json_response({"error": "No se pudo guardar alerts_config.json"}, status=500)
        saved = load_alerts_config()
        await system.broadcast({
            "type": "alerts_config_updated",
            "config": {"alerts": saved},
            "alerts": saved,
        })
        return web.json_response({"status": "ok", "config": {"alerts": saved}, "alerts": saved})
    except Exception as exc:
        return internal_error_response("guardando configuración de alertas", exc, with_status_key=False)


async def handle_test_alert(request):
    """Dispara una alerta de prueba completa desde el Studio o Stream Deck."""
    data = await read_json_object(request)
    if data is None:
        return invalid_json_response(with_status_key=False)
    try:
        alert_type = str(data.get("alertType") or data.get("type") or "follow").strip()
        event_data = data.get("eventData") if isinstance(data.get("eventData"), dict) else data
        payload = await test_alert_service(alert_type, event_data)
        logger.info(f"⚡ Alerta de prueba emitida: {alert_type}")
        return web.json_response({"status": "ok", "payload": payload})
    except Exception as exc:
        return internal_error_response("enviando alerta de prueba", exc, with_status_key=False)


def register_alerts_routes(app):
    """Registra las rutas limpias de alertas v5."""
    if not ALERTS_CONFIG_FILE.exists():
        save_alerts_config(DEFAULT_ALERTS)
    app.router.add_get("/api/alerts/config", handle_get_alerts_config)
    app.router.add_post("/api/alerts/config", handle_save_alerts_config)
    app.router.add_post("/api/alerts/test", handle_test_alert)
