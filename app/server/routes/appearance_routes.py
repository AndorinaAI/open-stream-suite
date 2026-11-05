"""
server/routes/appearance_routes.py — API HTTP unificada de Apariencia (Tema × Forma × Overrides).
"""
from __future__ import annotations

from aiohttp import web

from server.routes.errors import internal_error_response, read_json_object
from server.services.appearance_service import (
    ALL_OVERRIDE_KEYS,
    get_appearance_bootstrap,
    load_appearance_state,
    reset_override_key,
    reset_target_appearance,
    resolve_effective_appearance,
    set_global_appearance,
    set_target_appearance,
)


async def handle_get_appearance_state(request: web.Request) -> web.Response:
    """Devuelve el estado declarativo completo y las propiedades soportadas."""
    target_q = (request.query.get("target") or "").strip()
    try:
        state = load_appearance_state()
        payload = {
            "status": "ok",
            "version": state["version"],
            "global": state["global"],
            "targets": state["targets"],
            "supportedOverrides": list(ALL_OVERRIDE_KEYS),
        }
        if target_q:
            payload["effective"] = resolve_effective_appearance(target_q, state)
        return web.json_response(payload)
    except ValueError as exc:
        return web.json_response({"error": str(exc)}, status=400)
    except Exception as exc:  # noqa: BLE001
        return internal_error_response("obteniendo el estado de apariencia", exc)


async def handle_post_global_appearance(request: web.Request) -> web.Response:
    """Actualiza el bloque global (`enabled`, `pack`, `theme`, `shape`, `overrides`)."""
    body = await read_json_object(request)
    if body is None:
        return web.json_response({"error": "Payload JSON inválido"}, status=400)
    try:
        res = await set_global_appearance(body)
        return web.json_response({"status": "ok", **res})
    except ValueError as exc:
        return web.json_response({"error": str(exc)}, status=400)
    except Exception as exc:  # noqa: BLE001
        return internal_error_response("actualizando la apariencia global", exc)


async def handle_post_target_appearance(request: web.Request) -> web.Response:
    """Actualiza un objetivo concreto (`scene:<key>`, `widget:<id>`, `alert:<id>`)."""
    body = await read_json_object(request)
    if body is None:
        return web.json_response({"error": "Payload JSON inválido"}, status=400)
    target_id = str(body.get("targetId") or body.get("overlayKey") or "").strip()
    if not target_id:
        return web.json_response({"error": "targetId requerido"}, status=400)
    try:
        res = await set_target_appearance(target_id, body)
        return web.json_response({"status": "ok", **res})
    except ValueError as exc:
        return web.json_response({"error": str(exc)}, status=400)
    except Exception as exc:  # noqa: BLE001
        return internal_error_response("actualizando la apariencia del elemento", exc)


async def handle_post_target_appearance_bulk(request: web.Request) -> web.Response:
    """Aplica cambios de apariencia (incluidos overrides) a una lista de miembros en lote."""
    body = await read_json_object(request)
    if body is None:
        return web.json_response({"error": "Payload JSON inválido"}, status=400)
    assignments = body.get("assignments")
    if not isinstance(assignments, list) or not assignments:
        return web.json_response({"error": "assignments debe ser una lista no vacía"}, status=400)
    if len(assignments) > 200:
        return web.json_response({"error": "Demasiadas asignaciones (máximo 200)"}, status=400)

    applied, failed = [], []
    for item in assignments:
        if not isinstance(item, dict):
            failed.append({"targetId": "", "error": "entrada inválida"})
            continue
        tid = str(item.get("targetId") or item.get("overlayKey") or "").strip()
        if not tid:
            failed.append({"targetId": "", "error": "targetId requerido"})
            continue
        try:
            res = await set_target_appearance(tid, item)
            applied.append(res["targetId"])
        except ValueError as exc:
            failed.append({"targetId": tid, "error": str(exc)})
        except Exception:  # noqa: BLE001
            failed.append({"targetId": tid, "error": "error interno"})

    if not applied:
        return web.json_response(
            {"status": "error", "error": "Ninguna asignación válida en el lote", "applied": [], "failed": failed},
            status=400,
        )
    return web.json_response({
        "status": "ok" if not failed else "partial",
        "applied": applied,
        "failed": failed,
        "appearanceState": get_appearance_bootstrap(),
    })


async def handle_post_reset_target(request: web.Request) -> web.Response:
    """Restaura un objetivo completo a sus valores de fábrica / herencia global."""
    body = await read_json_object(request)
    if body is None:
        return web.json_response({"error": "Payload JSON inválido"}, status=400)
    target_id = str(body.get("targetId") or body.get("overlayKey") or "").strip()
    if not target_id:
        return web.json_response({"error": "targetId requerido"}, status=400)
    try:
        res = await reset_target_appearance(target_id)
        return web.json_response({"status": "ok", **res})
    except ValueError as exc:
        return web.json_response({"error": str(exc)}, status=400)
    except Exception as exc:  # noqa: BLE001
        return internal_error_response("restaurando la apariencia del elemento", exc)


async def handle_post_reset_override(request: web.Request) -> web.Response:
    """Restaura una propiedad concreta (`↺`) o `'all'` sin perder Tema ni Forma."""
    body = await read_json_object(request)
    if body is None:
        return web.json_response({"error": "Payload JSON inválido"}, status=400)
    target_id = str(body.get("targetId") or body.get("overlayKey") or "").strip()
    key = str(body.get("key") or "all").strip()
    if not target_id:
        return web.json_response({"error": "targetId requerido"}, status=400)
    try:
        res = await reset_override_key(target_id, key)
        return web.json_response({"status": "ok", **res})
    except ValueError as exc:
        return web.json_response({"error": str(exc)}, status=400)
    except Exception as exc:  # noqa: BLE001
        return internal_error_response("restaurando el override", exc)


def register_appearance_routes(app: web.Application) -> None:
    app.router.add_get("/api/appearance/state", handle_get_appearance_state)
    app.router.add_post("/api/appearance/global", handle_post_global_appearance)
    app.router.add_post("/api/appearance/target", handle_post_target_appearance)
    app.router.add_post("/api/appearance/bulk", handle_post_target_appearance_bulk)
    app.router.add_post("/api/appearance/reset-target", handle_post_reset_target)
    app.router.add_post("/api/appearance/reset-override", handle_post_reset_override)

