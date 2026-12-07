"""
server/services/presence_service.py — Registro de presencia en vivo de overlays en OBS / navegador.
Mantiene en memoria qué escenas están conectadas, cuál está EN AIRE en OBS, y persiste
de forma atómica las escenas fijadas (⭐) y el historial reciente de uso real en OBS.
"""

import re
import time
from typing import Optional
from server.config import BASE_DIR, logger
from server.services.fs_utils import atomic_write_json

PRESENCE_STATE_FILE = BASE_DIR / "obs_presence_state.json"
MAX_RECENT_OBS = 12
_KEY_RE = re.compile(r"[^A-Za-z0-9_.:-]")

_live_clients: dict[int, dict] = {}
_persisted_state: Optional[dict] = None


def _clean_scene_key(val) -> str:
    raw = str(val or "").strip()
    if not raw:
        return ""
    cleaned = _KEY_RE.sub("", raw)[:80]
    return cleaned


def _clean_path(val) -> str:
    raw = str(val or "").strip()
    if not raw or len(raw) > 200:
        return ""
    return raw if raw.startswith("/") else f"/{raw}"


def _load_persisted_state() -> dict:
    global _persisted_state
    if _persisted_state is not None:
        return _persisted_state
    data = {"pinned": [], "recentObs": []}
    if PRESENCE_STATE_FILE.exists():
        try:
            import json
            with open(PRESENCE_STATE_FILE, "r", encoding="utf-8") as f:
                raw = json.load(f)
            if isinstance(raw, dict):
                pinned = [_clean_scene_key(k) for k in raw.get("pinned", []) if _clean_scene_key(k)]
                recent = [_clean_scene_key(k) for k in raw.get("recentObs", []) if _clean_scene_key(k)]
                data = {
                    "pinned": list(dict.fromkeys(pinned)),
                    "recentObs": list(dict.fromkeys(recent))[:MAX_RECENT_OBS],
                }
        except Exception as exc:
            logger.warning(f"No se pudo leer {PRESENCE_STATE_FILE.name}: {exc}")
    _persisted_state = data
    return _persisted_state


def _save_persisted_state() -> None:
    state = _load_persisted_state()
    atomic_write_json(PRESENCE_STATE_FILE, state)


def reset_live_state(clear_persisted: bool = False) -> None:
    """Reinicia clientes en memoria (útil en tests aislados)."""
    global _persisted_state
    _live_clients.clear()
    if clear_persisted:
        _persisted_state = {"pinned": [], "recentObs": []}


def reload_persisted_state() -> dict:
    """Fuerza recarga desde disco (útil tras restaurar archivos en tests)."""
    global _persisted_state
    _persisted_state = None
    return _load_persisted_state()


def get_presence_snapshot() -> dict:
    """Devuelve el snapshot agregado de clientes conectados, escena activa en aire, recientes y fijadas."""
    state = _load_persisted_state()
    by_key: dict[str, dict] = {}
    obs_scenes_seen: list[str] = []
    obs_scenes_set: set[str] = set()
    for entry in _live_clients.values():
        key = entry["sceneKey"]
        ctrl_lvl = entry.get("controlLevel")
        if entry.get("source") == "obs":
            for sname in entry.get("obsScenes") or []:
                if sname not in obs_scenes_set:
                    obs_scenes_set.add(sname)
                    obs_scenes_seen.append(sname)
        agg = by_key.get(key)
        if not agg:
            by_key[key] = {
                "sceneKey": key,
                "path": entry.get("path", ""),
                "source": entry.get("source", "browser"),
                "active": bool(entry.get("active")),
                "visible": bool(entry.get("visible")),
                "controlLevel": ctrl_lvl if isinstance(ctrl_lvl, int) else None,
                "count": 1,
                "lastSeen": float(entry.get("lastSeen") or 0),
            }
        else:
            if entry.get("source") == "obs":
                agg["source"] = "obs"
            if entry.get("active"):
                agg["active"] = True
            if entry.get("visible"):
                agg["visible"] = True
            if isinstance(ctrl_lvl, int):
                prev_lvl = agg.get("controlLevel")
                agg["controlLevel"] = max(prev_lvl, ctrl_lvl) if isinstance(prev_lvl, int) else ctrl_lvl
            if entry.get("path") and not agg["path"]:
                agg["path"] = entry["path"]
            agg["count"] += 1
            agg["lastSeen"] = max(agg["lastSeen"], float(entry.get("lastSeen") or 0))

    connected = sorted(
        by_key.values(),
        key=lambda item: (
            0 if (item["source"] == "obs" and item["active"])
            else 1 if (item["source"] == "obs" and item["visible"])
            else 2 if item["source"] == "obs"
            else 3 if item["active"]
            else 4,
            -item["lastSeen"],
        ),
    )

    active_key = None
    for item in connected:
        if item["source"] == "obs" and item["active"]:
            active_key = item["sceneKey"]
            break
    if active_key is None:
        for item in connected:
            if item["source"] == "obs" and item["visible"]:
                active_key = item["sceneKey"]
                break
    if active_key is None:
        for item in connected:
            if item["active"]:
                active_key = item["sceneKey"]
                break

    return {
        "connected": [
            {
                "sceneKey": item["sceneKey"],
                "path": item["path"],
                "source": item["source"],
                "active": item["active"],
                "visible": item["visible"],
                "controlLevel": item.get("controlLevel"),
                "count": item["count"],
            }
            for item in connected
        ],
        "activeSceneKey": active_key,
        "obsScenes": obs_scenes_seen,
        "recentObs": list(state.get("recentObs", [])),
        "pinned": list(state.get("pinned", [])),
    }


def _clean_control_level(val) -> Optional[int]:
    if isinstance(val, bool) or val is None:
        return None
    try:
        lvl = int(val)
    except (TypeError, ValueError):
        return None
    return lvl if 0 <= lvl <= 5 else None


def _clean_obs_scenes(raw_list) -> list[str]:
    if not isinstance(raw_list, list):
        return []
    out: list[str] = []
    seen: set[str] = set()
    for item in raw_list:
        s = str(item or "").strip()[:120]
        if s and s not in seen:
            seen.add(s)
            out.append(s)
            if len(out) >= 100:
                break
    return out


def register_presence(ws, payload: dict) -> tuple[bool, dict]:
    """Registra o actualiza presencia WS de un overlay; ignora previews del propio panel."""
    if not isinstance(payload, dict):
        return False, get_presence_snapshot()
    raw_source = str(payload.get("source") or "browser").strip().lower()
    if raw_source == "preview":
        return False, get_presence_snapshot()

    scene_key = _clean_scene_key(payload.get("sceneKey"))
    if not scene_key:
        return False, get_presence_snapshot()

    source = "obs" if raw_source == "obs" else "browser"
    active = bool(payload.get("active", False))
    visible = bool(payload.get("visible", active))
    path = _clean_path(payload.get("path"))
    control_level = _clean_control_level(payload.get("controlLevel")) if source == "obs" else None
    obs_scenes = _clean_obs_scenes(payload.get("obsScenes")) if source == "obs" else []
    now = time.time()
    ws_id = id(ws)
    prev = _live_clients.get(ws_id)

    new_entry = {
        "sceneKey": scene_key,
        "path": path,
        "source": source,
        "active": active,
        "visible": visible,
        "controlLevel": control_level,
        "obsScenes": obs_scenes,
        "connectedAt": prev["connectedAt"] if prev else now,
        "lastSeen": now,
    }
    _live_clients[ws_id] = new_entry

    changed = (
        prev is None
        or prev["sceneKey"] != scene_key
        or prev["source"] != source
        or prev["active"] != active
        or prev["visible"] != visible
        or prev["path"] != path
        or prev.get("controlLevel") != control_level
        or prev.get("obsScenes") != obs_scenes
    )

    if source == "obs":
        state = _load_persisted_state()
        cur_recent = state.get("recentObs", [])
        if not cur_recent or cur_recent[0] != scene_key:
            state["recentObs"] = [scene_key, *[k for k in cur_recent if k != scene_key]][:MAX_RECENT_OBS]
            _save_persisted_state()
            changed = True

    return changed, get_presence_snapshot()


def unregister_presence(ws) -> tuple[bool, dict]:
    """Elimina un cliente WS al desconectarse y devuelve el nuevo snapshot."""
    existed = _live_clients.pop(id(ws), None) is not None
    return existed, get_presence_snapshot()


def set_pin(scene_key: str, pinned: Optional[bool] = None) -> dict:
    """Fija o desfija una escena favorita para acceso rápido aunque no esté cargada en OBS."""
    key = _clean_scene_key(scene_key)
    if not key:
        raise ValueError("sceneKey inválido")
    state = _load_persisted_state()
    cur = list(state.get("pinned", []))
    is_pinned = key in cur
    target = (not is_pinned) if pinned is None else bool(pinned)
    if target and not is_pinned:
        cur.append(key)
    elif not target and is_pinned:
        cur = [k for k in cur if k != key]
    state["pinned"] = cur
    _save_persisted_state()
    return get_presence_snapshot()


def clear_recent() -> dict:
    """Limpia el historial reciente de escenas detectadas en OBS."""
    state = _load_persisted_state()
    if state.get("recentObs"):
        state["recentObs"] = []
        _save_persisted_state()
    return get_presence_snapshot()
