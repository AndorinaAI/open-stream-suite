"""
server/services/alerts_service.py — Servicio y formateador unificado v5 de Alertas en Directo.
Preserva compatibilidad con EventSub, Donaciones/Webhooks, WS y Stream Deck.
"""
from __future__ import annotations

import copy
import json
from typing import Any

from server.config import BASE_DIR, logger
from server.services.fs_utils import atomic_write_json, lock_for
from server.state import system

ALERTS_CONFIG_FILE = BASE_DIR / "alerts_config.json"


def _base_alert(
    label: str,
    title: str,
    message: str,
    *,
    layout: str = "card",
    icon: str = "⚡",
    synth_tone: str = "chime",
    duration: int = 5500,
    position: str = "top-center",
) -> dict[str, Any]:
    return {
        "enabled": True,
        "label": label,
        "layout": layout,
        "templateTitle": title,
        "templateMessage": message,
        "mediaMode": "icon",
        "mediaUrl": "",
        "bannerIcon": icon,
        "soundMode": "synth",
        "soundUrl": "",
        "synthTone": synth_tone,
        "soundVolume": 70,
        "videoVolume": 70,
        "duration": duration,
        "position": position,
        "customX": 50,
        "customY": 20,
        "ttsEnabled": False,
        "ttsTemplate": "",
        "particles": True,
    }


DEFAULT_ALERTS: dict[str, dict[str, Any]] = {
    "follow": _base_alert("Nuevo Seguidor", "¡NUEVO SEGUIDOR!", "{user} se ha unido al directo", layout="banner", icon="💖", synth_tone="chime", duration=4500),
    "sub_t1": _base_alert("Suscripción Nivel 1", "¡NUEVA SUSCRIPCIÓN!", "{user} se ha suscrito ({tier})", layout="card", icon="⭐", synth_tone="fanfare"),
    "sub_prime": _base_alert("Twitch Prime", "¡SUSCRIPCIÓN PRIME!", "{user} usó Twitch Prime", layout="card", icon="👑", synth_tone="fanfare"),
    "sub_t2": _base_alert("Suscripción Nivel 2", "¡SUB TIER 2!", "{user} se suscribió en Nivel 2", layout="card", icon="💎", synth_tone="levelup"),
    "sub_t3": _base_alert("Suscripción Nivel 3", "¡SUB TIER 3!", "{user} subió al Nivel 3", layout="card", icon="🔥", synth_tone="levelup", duration=7000),
    "resub": _base_alert("Resuscripción", "¡{months} MESES SUSCRITO!", "{user} renovó: {message}", layout="card", icon="🎉", synth_tone="fanfare"),
    "sub_gift": _base_alert("Suscripción Regalada", "¡SUB REGALADA!", "{user} regaló una sub a {recipient}", layout="card", icon="🎁", synth_tone="bell"),
    "sub_community_gift": _base_alert("Regalos a la Comunidad", "¡{count} SUBS REGALADAS!", "{user} repartió {count} subs en el chat", layout="card", icon="🎊", synth_tone="levelup", duration=6500),
    "cheer": _base_alert("Bits / Cheers", "¡{amount} BITS!", "{user} envió {amount} bits: {message}", layout="banner", icon="💠", synth_tone="arcade"),
    "raid": _base_alert("Raid Entrante", "¡RAID DE {viewers} VIEWERS!", "{user} trae refuerzos al canal", layout="card", icon="🚀", synth_tone="levelup", duration=7000),
    "donation": {
        **_base_alert("Donación / Tip", "¡DONACIÓN DE {amount}!", "{user}: {message}", layout="card", icon="☕", synth_tone="bell", duration=6500),
        "perPlatformEnabled": False,
        "platforms": {
            "kofi": {"enabled": True, "label": "Ko-fi", "templateTitle": "¡CAFÉ EN KO-FI ({amount})!", "templateMessage": "{user}: {message}", "bannerIcon": "☕"},
            "streamelements": {"enabled": True, "label": "StreamElements", "templateTitle": "¡TIP STREAMELEMENTS ({amount})!", "templateMessage": "{user}: {message}", "bannerIcon": "💠"},
            "streamlabs": {"enabled": True, "label": "Streamlabs", "templateTitle": "¡DONACIÓN STREAMLABS ({amount})!", "templateMessage": "{user}: {message}", "bannerIcon": "💸"},
            "paypal": {"enabled": True, "label": "PayPal", "templateTitle": "¡DONACIÓN PAYPAL ({amount})!", "templateMessage": "{user}: {message}", "bannerIcon": "💳"},
            "bmc": {"enabled": True, "label": "Buy Me a Coffee", "templateTitle": "¡BUY ME A COFFEE ({amount})!", "templateMessage": "{user}: {message}", "bannerIcon": "🥐"},
        },
    },
    "custom": _base_alert("Alerta Personalizada", "¡AVISO EN DIRECTO!", "{user}: {message}", layout="banner", icon="🔔", synth_tone="chime"),
}

ALERT_ALIASES = {
    "sub": "sub_t1",
    "bits": "cheer",
    "gift_sub": "sub_gift",
    "tip": "donation",
    "kofi": "donation",
    "streamelements": "donation",
    "streamlabs": "donation",
    "paypal": "donation",
    "bmc": "donation",
}


def _merge_defaults(raw: dict | None) -> dict[str, dict[str, Any]]:
    result = copy.deepcopy(DEFAULT_ALERTS)
    if not isinstance(raw, dict):
        return result
    for key, val in raw.items():
        if not isinstance(val, dict):
            continue
        if key in result and isinstance(result[key], dict):
            merged = copy.deepcopy(result[key])
            for sk, sv in val.items():
                if sk == "platforms" and isinstance(sv, dict) and isinstance(merged.get("platforms"), dict):
                    for pk, pv in sv.items():
                        if isinstance(pv, dict):
                            merged["platforms"][pk] = {**merged["platforms"].get(pk, {}), **pv}
                else:
                    merged[sk] = copy.deepcopy(sv)
            result[key] = merged
        else:
            result[key] = copy.deepcopy(val)
    return result


def load_alerts_config() -> dict[str, dict[str, Any]]:
    """Carga alerts_config.json combinado sobre DEFAULT_ALERTS."""
    if ALERTS_CONFIG_FILE.exists():
        try:
            with open(ALERTS_CONFIG_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
            return _merge_defaults(data)
        except Exception as exc:
            logger.warning(f"Error leyendo alerts_config.json: {exc}")
    return copy.deepcopy(DEFAULT_ALERTS)


def save_alerts_config(cfg: dict) -> bool:
    """Guarda alerts_config.json de forma atómica."""
    try:
        clean = _merge_defaults(cfg)
        with lock_for(ALERTS_CONFIG_FILE):
            atomic_write_json(ALERTS_CONFIG_FILE, clean)
        return True
    except Exception as exc:
        logger.error(f"Error guardando alerts_config.json: {exc}")
        return False


def _render_template(tmpl: str, tokens: dict[str, Any]) -> str:
    out = str(tmpl or "")
    for k, v in tokens.items():
        out = out.replace("{" + k + "}", str(v if v is not None else ""))
    return out.strip()


def format_alert_event(alert_type: str, event_data: dict | None = None, *, force: bool = False) -> dict | None:
    """Formatea un evento de alerta para emitirlo por WebSocket al overlay OBS."""
    data = dict(event_data or {})
    raw_type = str(alert_type or "custom").strip().lower()
    canonical = ALERT_ALIASES.get(raw_type, raw_type)
    cfg = load_alerts_config()
    rule = dict(cfg.get(canonical) or cfg.get("custom") or DEFAULT_ALERTS["custom"])

    if not force and not data.get("_force") and rule.get("enabled") is False:
        return None

    platform = str(data.get("platform") or (raw_type if raw_type in ("kofi", "streamelements", "streamlabs", "paypal", "bmc") else "")).lower()
    if canonical == "donation" and platform and rule.get("perPlatformEnabled"):
        p_cfg = (rule.get("platforms") or {}).get(platform)
        if isinstance(p_cfg, dict):
            if not force and p_cfg.get("enabled") is False:
                return None
            rule = {**rule, **{k: v for k, v in p_cfg.items() if v not in (None, "")}}

    user = str(data.get("user") or data.get("display_name") or "Viewer")
    amount = data.get("amount") if data.get("amount") not in (None, "") else data.get("bits", "")
    tokens = {
        "user": user,
        "amount": amount or "1",
        "bits": data.get("bits", amount or 100),
        "months": data.get("months", 1),
        "tier": data.get("tier", "Nivel 1"),
        "viewers": data.get("viewers", amount or 10),
        "count": data.get("count", amount or 5),
        "recipient": data.get("recipient", "Alguien"),
        "message": data.get("message", ""),
        "platform": platform.upper() if platform else "TWITCH",
    }

    title = data.get("title") or _render_template(rule.get("templateTitle", "¡NUEVA ALERTA!"), tokens)
    subtitle = _render_template(rule.get("templateMessage", "{user}"), tokens)
    if data.get("message") and "{message}" not in str(rule.get("templateMessage", "")):
        user_msg = str(data["message"])
    else:
        user_msg = ""

    tts_text = _render_template(rule.get("ttsTemplate") or f"{title}. {subtitle}", tokens) if rule.get("ttsEnabled") else ""

    layout = str(data.get("layout") or rule.get("layout") or "card").lower()
    if layout not in ("card", "banner"):
        layout = "card"

    return {
        "type": canonical,
        "eventType": canonical,
        "isAlert": True,
        "platform": platform or "twitch",
        "user": user,
        "amount": str(amount or ""),
        "title": title,
        "subtitle": subtitle,
        "message": user_msg,
        "layout": layout,
        "position": rule.get("position", "top-center"),
        "customX": rule.get("customX", 50),
        "customY": rule.get("customY", 20),
        "duration": int(data.get("duration") or rule.get("duration") or 5500),
        "mediaMode": rule.get("mediaMode", "icon"),
        "mediaUrl": rule.get("mediaUrl", ""),
        "icon": data.get("icon") or rule.get("bannerIcon", "⚡"),
        "soundMode": rule.get("soundMode", "synth"),
        "soundUrl": rule.get("soundUrl", ""),
        "synthTone": rule.get("synthTone", "chime"),
        "soundVolume": int(rule.get("soundVolume", 70)),
        "videoVolume": int(rule.get("videoVolume", 70)),
        "ttsEnabled": bool(rule.get("ttsEnabled", False)),
        "ttsText": tts_text,
        "particles": bool(rule.get("particles", True)),
    }


async def test_alert_service(alert_type: str, event_data: dict | None = None) -> dict:
    """Emite una alerta de prueba garantizada por WebSocket incluso si está desactivada."""
    defaults = {
        "user": "StreamerTest",
        "amount": "15.00 EUR" if "don" in str(alert_type) or alert_type in ("kofi", "paypal", "streamlabs", "streamelements", "bmc") else 250,
        "months": 6,
        "tier": "Nivel 1",
        "viewers": 42,
        "count": 5,
        "recipient": "MakerFan",
        "message": "¡Alerta de prueba en directo v5!",
    }
    merged = {**defaults, **(event_data or {})}
    payload = format_alert_event(alert_type, merged, force=True)
    if payload:
        await system.broadcast(payload)
    return payload or {}
