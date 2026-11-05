"""
server/services/fusions_service.py — Servicio de gestión de "Fusiones" (Fusions)
Permite agrupar overlays procedentes de diferentes packs en packs personalizados híbridos
y aplicar estilos en lote (batch styling) a los overlays de cada fusión.
"""

import copy
import json
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from server.config import BASE_DIR, logger
from server.services.fs_utils import atomic_write_json, lock_for
from server.services.theme_service import (
    reset_overlay_assignment_service,
    set_overlay_theme_service,
)
from server.services import components_catalog, scenes_catalog
from server.services.validation_utils import (
    is_valid_theme_id,
    is_valid_shape_id,
    sanitize_metadata_text,
    METADATA_NAME_MAX,
    METADATA_DESC_MAX,
    METADATA_ICON_MAX,
)

# V3-06: el id que envía el cliente se interpola en `onclick="..."` y en `id="..."`
# del panel, así que se bloquea lo que rompería un atributo HTML o un argumento
# JS inline (comillas, paréntesis, `;`, `<`, espacios…). Se admiten letras con
# acentos porque el generador histórico ya creó ids así y siguen en disco.
FUSION_ID_MAX = 64
FUSION_ID_FORBIDDEN = set("<>\"'`(){}[];:,/\\ \t\r\n")


def _is_safe_fusion_id(value: str) -> bool:
    """True si el id es seguro para `onclick`, `id="..."` y URLs."""
    return bool(value) and len(value) <= FUSION_ID_MAX and not (set(value) & FUSION_ID_FORBIDDEN)


def _slugify_ascii(value: str, max_length: int = 20) -> str:
    """Slug ASCII para ids nuevos: sin acentos ni caracteres problemáticos."""
    normalized = unicodedata.normalize("NFKD", str(value))
    ascii_only = "".join(c for c in normalized if not unicodedata.combining(c))
    slug = "".join(c if (c.isascii() and c.isalnum()) else "_" for c in ascii_only.lower())
    return slug[:max_length].strip("_")

FUSIONS_FILE = BASE_DIR / "fusions.json"

DEFAULT_FUSIONS = [
    {
        "id": "fusion_starter_mix",
        "name": "Mix Destacado Stream",
        "icon": "⚡",
        "description": "Fusión híbrida con lo mejor de cada pack: charla relajada, taller maker y pausas.",
        "scenes": [
            "oss_chatting",
            "maker-desk",
            "cozy_brb",
            "gamer_victory"
        ],
        "widgets": [],
        "alerts": [],
        "defaultTheme": "maker",
        "defaultShape": "original",
        "memberAppearances": {},
        "createdAt": "2026-10-22T02:00:00Z"
    }
]


def _normalize_loaded_fusions(items) -> list:
    """Contrato de lectura uniforme: toda fusión expone scenes/widgets/alerts como listas y memberAppearances como dict.

    Las fusiones antiguas sólo tienen `scenes`; sin esto la API devolvía
    `widgets: null` y cada consumidor tenía que defenderse con `|| []`.
    """
    out = []
    for item in items or []:
        if not isinstance(item, dict):
            continue
        item.setdefault("scenes", [])
        item.setdefault("widgets", [])
        item.setdefault("alerts", [])
        item.setdefault("defaultTheme", "maker")
        item.setdefault("defaultShape", "original")
        item.setdefault("memberAppearances", {})
        for key in ("scenes", "widgets", "alerts"):
            if not isinstance(item.get(key), list):
                item[key] = []
        if not isinstance(item.get("memberAppearances"), dict):
            item["memberAppearances"] = {}
        out.append(item)
    return out


def _sanitize_member_appearances(
    raw_map: dict | None,
    existing_map: dict | None,
    clean_scenes: list[str],
    clean_widgets: list[str],
    clean_alerts: list[str],
    default_theme: str,
    default_shape: str,
) -> dict:
    """Construye y sanea el mapa `memberAppearances` para todos los miembros de la fusión."""
    from server.services import appearance_service

    merged_input = {}
    if isinstance(existing_map, dict):
        merged_input.update(copy.deepcopy(existing_map))
    if isinstance(raw_map, dict):
        for k, v in raw_map.items():
            norm_k = appearance_service.normalize_target_id(k)
            if norm_k and isinstance(v, dict):
                merged_input[norm_k] = copy.deepcopy(v)

    valid_targets = (
        [f"scene:{s}" for s in clean_scenes]
        + [f"widget:{w}" for w in clean_widgets]
        + [f"alert:{a}" for a in clean_alerts]
    )

    out = {}
    for target_id in valid_targets:
        raw_entry = merged_input.get(target_id)
        if isinstance(raw_entry, dict):
            t_val = str(raw_entry.get("theme") or default_theme or "maker").strip()
            if not is_valid_theme_id(theme_id=t_val):
                t_val = default_theme or "maker"
            s_val = str(raw_entry.get("shape") or default_shape or "original").strip()
            ov_val = appearance_service.sanitize_overrides(raw_entry.get("overrides") or {})
            out[target_id] = {
                "inheritGlobal": bool(raw_entry.get("inheritGlobal", False)),
                "theme": t_val,
                "shape": s_val,
                "overrides": ov_val,
            }
    return out


def _validate_fusion_defaults(default_theme, default_shape):
    """Valida los defaults contra el catálogo real (M1).

    Un default es una referencia del editor, no una asignación: puede ser una
    forma de escena, una genérica de widget o una de alerta. Se acepta cualquier
    forma del catálogo unificado; la aplicación por miembro decide después quién
    la soporta (M3).
    """
    theme = str(default_theme or "").strip() or "maker"
    if not is_valid_theme_id(theme_id=theme):
        raise ValueError(f"Tema predeterminado desconocido: {theme}")

    shape = str(default_shape or "").strip() or "original"
    if shape.lower() not in ("auto", "original"):
        if shape not in components_catalog.get_alert_shapes() and not is_valid_shape_id(shape):
            raise ValueError(f"Forma predeterminada desconocida: {shape}")
    return theme, shape


def load_fusions() -> list:
    """Carga fusiones, normaliza el esquema y persiste una sola vez si cambió."""
    if not FUSIONS_FILE.exists():
        save_fusions(DEFAULT_FUSIONS)
        return _normalize_loaded_fusions(copy.deepcopy(DEFAULT_FUSIONS))

    try:
        with lock_for(FUSIONS_FILE):
            with open(FUSIONS_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, list):
                normalized = _normalize_loaded_fusions(copy.deepcopy(data))
            elif isinstance(data, dict) and "fusions" in data and isinstance(data["fusions"], list):
                normalized = _normalize_loaded_fusions(copy.deepcopy(data["fusions"]))
            else:
                normalized = _normalize_loaded_fusions(copy.deepcopy(DEFAULT_FUSIONS))
            # L3: API y disco con el mismo esquema; no reescribe en cada lectura.
            if data != normalized:
                save_fusions(normalized)
            return normalized
    except Exception as e:
        logger.warning(f"Error cargando fusions.json: {e}")
        return _normalize_loaded_fusions(copy.deepcopy(DEFAULT_FUSIONS))

def save_fusions(fusions: list) -> bool:
    """Guarda la lista de fusiones en fusions.json (atómico + lock por archivo)."""
    try:
        atomic_write_json(FUSIONS_FILE, fusions)
        return True
    except Exception as e:
        logger.error(f"Error guardando fusions.json: {e}")
        return False


def get_fusion_by_id(fusion_id: str) -> dict | None:
    fusions = load_fusions()
    for f in fusions:
        if f.get("id") == fusion_id:
            return f
    return None


def create_or_update_fusion(data: dict) -> dict:
    """Crea/actualiza una fusión bajo un lock de mutación (M13)."""
    with lock_for(FUSIONS_FILE):
        return _create_or_update_fusion(data)


def _create_or_update_fusion(data: dict) -> dict:
    """Implementación interna; el wrapper mantiene el lock de lectura/escritura."""

    # V3-01: los metadatos de la fusión se pintan con innerHTML en el panel
    # (nombre, icono y descripción) → se sanean antes de persistir.
    name = sanitize_metadata_text(
        data.get("name", ""), "El nombre de la fusión",
        max_length=METADATA_NAME_MAX, required=True
    )

    default_theme, default_shape = _validate_fusion_defaults(
        data.get("defaultTheme"), data.get("defaultShape")
    )

    fusions = load_fusions()
    fusion_id = str(data.get("id", "")).strip()
    # V3-06: el id llega del cliente y se interpola en onclick/id del panel.
    if fusion_id and not _is_safe_fusion_id(fusion_id):
        raise ValueError("ID de fusión inválido: no puede contener comillas, paréntesis ni '<>'")

    if not fusion_id:
        # Generar un ID único basado en timestamp (slug ASCII: se usa en onclick,
        # en `id="..."` y en URLs, así que nada de acentos ni caracteres raros).
        timestamp = int(datetime.now(timezone.utc).timestamp())
        slug = _slugify_ascii(name) or "custom"
        fusion_id = f"fusion_{slug}_{timestamp}"

    scenes = data.get("scenes", [])
    if not isinstance(scenes, list):
        scenes = []
    raw_widgets = data.get("widgets") if isinstance(data.get("widgets"), list) else []
    raw_alerts = data.get("alerts") if isinstance(data.get("alerts"), list) else []
    raw_member_count = len(scenes) + len(raw_widgets) + len(raw_alerts)

    # Normalizar a claves canónicas de escena (el panel puede enviar alias como
    # 'maker/desk' o 'starting-soon'). Las claves que no corresponden a ninguna
    # escena NO se persisten: antes quedaban guardadas y luego la vista de la
    # fusión no podía resolverlas (escenas que "desaparecían" de la fusión).
    clean_scenes, unknown_scenes = [], []
    for raw in scenes:
        raw_key = str(raw).strip()
        if not raw_key:
            continue
        canonical = scenes_catalog.normalize_scene_key(raw_key)
        if not canonical:
            unknown_scenes.append(raw_key)
            continue
        if canonical not in clean_scenes:
            clean_scenes.append(canonical)
    if unknown_scenes:
        logger.warning(f"⚠️ Fusión '{name}': ignoradas claves de escena desconocidas {unknown_scenes}")

    # Miembros no-escena: widgets y alertas de panel (claves planas, sin prefijo).
    clean_widgets, unknown_widgets = [], []
    for raw in raw_widgets:
        wid = str(raw).strip()
        if not wid:
            continue
        if not components_catalog.is_valid_component("widget", wid):
            unknown_widgets.append(wid)
            continue
        if wid not in clean_widgets:
            clean_widgets.append(wid)
    clean_alerts, unknown_alerts = [], []
    for raw in raw_alerts:
        aid = str(raw).strip()
        if not aid:
            continue
        if not components_catalog.is_valid_component("alert", aid):
            unknown_alerts.append(aid)
            continue
        if aid not in clean_alerts:
            clean_alerts.append(aid)
    if unknown_widgets:
        logger.warning(f"⚠️ Fusión '{name}': widgets desconocidos ignorados {unknown_widgets}")
    if unknown_alerts:
        logger.warning(f"⚠️ Fusión '{name}': alertas desconocidas ignoradas {unknown_alerts}")

    if raw_member_count and not (clean_scenes or clean_widgets or clean_alerts):
        raise ValueError(
            "La fusión no tiene miembros válidos. "
            f"Escenas: {unknown_scenes or '—'}; widgets: {unknown_widgets or '—'}; "
            f"alertas: {unknown_alerts or '—'}"
        )

    existing_idx = None
    existing_member_apps = {}
    for idx, item in enumerate(fusions):
        if item.get("id") == fusion_id:
            existing_idx = idx
            existing_member_apps = item.get("memberAppearances") or {}
            break

    member_appearances = _sanitize_member_appearances(
        data.get("memberAppearances") if isinstance(data.get("memberAppearances"), dict) else None,
        existing_member_apps,
        clean_scenes,
        clean_widgets,
        clean_alerts,
        default_theme,
        default_shape,
    )

    fusion_obj = {
        "id": fusion_id,
        "name": name,
        "icon": sanitize_metadata_text(
            data.get("icon"), "Icono de la fusión", max_length=METADATA_ICON_MAX, default="⚡"
        ) or "⚡",
        "description": sanitize_metadata_text(
            data.get("description"), "Descripción de la fusión", max_length=METADATA_DESC_MAX,
            default="Fusión personalizada de overlays para streaming."
        ) or "Fusión personalizada de overlays para streaming.",
        "scenes": clean_scenes,
        "widgets": clean_widgets,
        "alerts": clean_alerts,
        "defaultTheme": default_theme,
        "defaultShape": default_shape,
        "memberAppearances": member_appearances,
        "updatedAt": datetime.now(timezone.utc).isoformat()
    }

    if existing_idx is not None:
        fusion_obj["createdAt"] = fusions[existing_idx].get("createdAt", fusion_obj["updatedAt"])
        fusions[existing_idx] = fusion_obj
    else:
        fusion_obj["createdAt"] = fusion_obj["updatedAt"]
        fusions.append(fusion_obj)

    save_fusions(fusions)
    logger.info(
        f"⚡ Fusión guardada: {fusion_id} ('{name}') con {len(clean_scenes)} escenas, "
        f"{len(clean_widgets)} widgets y {len(clean_alerts)} alertas"
    )
    warnings = []
    if unknown_scenes:
        fusion_obj["unknownScenes"] = unknown_scenes
        warnings.append(f"Escenas ignoradas: {', '.join(unknown_scenes)}")
    if unknown_widgets:
        fusion_obj["unknownWidgets"] = unknown_widgets
        warnings.append(f"Widgets ignorados: {', '.join(unknown_widgets)}")
    if unknown_alerts:
        fusion_obj["unknownAlerts"] = unknown_alerts
        warnings.append(f"Alertas ignoradas: {', '.join(unknown_alerts)}")
    if warnings:
        fusion_obj["warnings"] = warnings
    return fusion_obj


def delete_fusion(fusion_id: str) -> bool:
    """Elimina una fusión por su ID."""
    with lock_for(FUSIONS_FILE):
        return _delete_fusion(fusion_id)


def _delete_fusion(fusion_id: str) -> bool:
    fusions = load_fusions()
    filtered = [f for f in fusions if f.get("id") != fusion_id]
    if len(filtered) == len(fusions):
        return False
    save_fusions(filtered)
    logger.info(f"🗑️ Fusión eliminada: {fusion_id}")
    return True


def _batch_result(status: str, **extra) -> dict:
    """Respuesta homogénea de las operaciones en lote sobre una fusión.

    `ok` es False cuando NO se aplicó nada por un fallo real, de modo que el panel
    puede distinguir "0 escenas aplicadas" (fusión vacía) de "no se pudo aplicar".
    """
    result = {"ok": status != "error", "status": status}
    result.update(extra)
    return result


async def apply_fusion_theme_batch(fusion_id: str, theme_id: str) -> dict:
    """Aplica un tema visual a todas las escenas que componen la fusión.

    Contrato (T4):
      * Si el `themeId` no existe se lanza ValueError ANTES de tocar nada (la ruta
        lo traduce a 400). Antes cada escena fallaba por dentro, el error quedaba
        sólo en `logger.warning` y la respuesta era **200 con `appliedScenes: []`**,
        así que el panel no podía distinguir "0 escenas" de "fallo silencioso".
      * Devuelve siempre `ok` (bool), `status` ("ok" | "partial" | "error"),
        `appliedScenes`, `failedScenes` y `skippedScenes` (claves de escena que ya
        no existen en el catálogo).
    """
    fusion = get_fusion_by_id(fusion_id)
    if not fusion:
        raise ValueError(f"Fusión '{fusion_id}' no encontrada")

    theme_id = str(theme_id or "").strip()
    if not theme_id:
        raise ValueError("themeId requerido")
    if not is_valid_theme_id(theme_id=theme_id):
        raise ValueError(f"Tema desconocido: {theme_id}")

    scenes = fusion.get("scenes", [])
    applied_scenes = []
    failed_scenes = []
    skipped_scenes = []

    for sc_key in scenes:
        canonical = scenes_catalog.normalize_scene_key(sc_key)
        if not canonical:
            logger.warning(f"Fusión '{fusion_id}': clave de escena desconocida '{sc_key}' (omitida)")
            skipped_scenes.append(sc_key)
            continue
        try:
            await set_overlay_theme_service(canonical, theme_id)
            applied_scenes.append(canonical)
        except Exception as e:
            logger.warning(f"Error asignando tema '{theme_id}' a escena '{sc_key}' en fusión: {e}")
            failed_scenes.append({"sceneKey": canonical, "error": str(e)})

    # Miembros no-escena: widgets y alertas comparten la misma asignación única.
    applied_widgets, failed_widgets = [], []
    applied_alerts, failed_alerts = [], []
    for wid in fusion.get("widgets", []):
        try:
            await set_overlay_theme_service(f"widget:{wid}", theme_id)
            applied_widgets.append(wid)
        except Exception as e:
            logger.warning(f"Error asignando tema a widget '{wid}' en fusión: {e}")
            failed_widgets.append({"widgetId": wid, "error": str(e)})
    for aid in fusion.get("alerts", []):
        try:
            await set_overlay_theme_service(f"alert:{aid}", theme_id)
            applied_alerts.append(aid)
        except Exception as e:
            logger.warning(f"Error asignando tema a alerta '{aid}' en fusión: {e}")
            failed_alerts.append({"alertId": aid, "error": str(e)})

    members = scenes or fusion.get("widgets") or fusion.get("alerts")
    any_applied = applied_scenes or applied_widgets or applied_alerts
    any_failed = failed_scenes or failed_widgets or failed_alerts
    if any_applied or not members:
        fusion["defaultTheme"] = theme_id
        m_apps = fusion.get("memberAppearances") if isinstance(fusion.get("memberAppearances"), dict) else {}
        for sc in applied_scenes:
            m_apps.setdefault(f"scene:{sc}", {})["theme"] = theme_id
        for wid in applied_widgets:
            m_apps.setdefault(f"widget:{wid}", {})["theme"] = theme_id
        for aid in applied_alerts:
            m_apps.setdefault(f"alert:{aid}", {})["theme"] = theme_id
        fusion["memberAppearances"] = m_apps
        create_or_update_fusion(fusion)

    status = "error" if (any_failed and not any_applied) else ("partial" if any_failed else "ok")
    logger.info(
        f"✨ Estilo '{theme_id}' aplicado en lote a {len(applied_scenes)}/{len(scenes)} escenas "
        f"de la fusión '{fusion_id}' (estado: {status})"
    )
    return _batch_result(
        status,
        fusionId=fusion_id,
        themeId=theme_id,
        appliedScenes=applied_scenes,
        failedScenes=failed_scenes,
        skippedScenes=skipped_scenes,
        appliedWidgets=applied_widgets,
        failedWidgets=failed_widgets,
        appliedAlerts=applied_alerts,
        failedAlerts=failed_alerts,
    )


async def apply_fusion_shape_batch(fusion_id: str, shape_id: str) -> dict:
    """Aplica una forma a cada miembro de la fusión según su capacidad real.

    Contrato:
      * La forma debe estar soportada por al menos un miembro (si no, 400).
      * Cada escena recibe solo formas físicas de escena; cada widget, las 9
        genéricas; cada alerta, las 9 genéricas + las 20 físicas de pack.
      * Un miembro que no soporta la forma se informa en `skipped*`, no se
        intenta y no convierte el lote en un error total.
      * `original`/`auto` son válidos en todos: en componentes equivalen a
        quitar la forma (se normaliza en `set_overlay_theme_service`).
    """
    fusion = get_fusion_by_id(fusion_id)
    if not fusion:
        raise ValueError(f"Fusión '{fusion_id}' no encontrada")

    shape_id = str(shape_id or "").strip() or "original"
    scenes = fusion.get("scenes", [])
    widgets = fusion.get("widgets", [])
    alerts = fusion.get("alerts", [])

    supported_members = []
    for sc_key in scenes:
        canonical = scenes_catalog.normalize_scene_key(sc_key)
        if canonical and components_catalog.supports_shape("scene", canonical, shape_id):
            supported_members.append(("scene", canonical))
    for wid in widgets:
        if components_catalog.supports_shape("widget", wid, shape_id):
            supported_members.append(("widget", wid))
    for aid in alerts:
        if components_catalog.supports_shape("alert", aid, shape_id):
            supported_members.append(("alert", aid))
    if not supported_members and (scenes or widgets or alerts):
        raise ValueError(f"Forma no soportada por ningún miembro de la fusión: {shape_id}")

    applied_scenes, failed_scenes, skipped_scenes = [], [], []
    for sc_key in scenes:
        canonical = scenes_catalog.normalize_scene_key(sc_key)
        if not canonical:
            logger.warning(f"Fusión '{fusion_id}': clave de escena desconocida '{sc_key}' (omitida)")
            skipped_scenes.append(sc_key)
            continue
        if not components_catalog.supports_shape("scene", canonical, shape_id):
            skipped_scenes.append(canonical)
            continue
        try:
            await set_overlay_theme_service(canonical, shape_id=shape_id)
            applied_scenes.append(canonical)
        except Exception as e:
            logger.warning(f"Error asignando forma '{shape_id}' a escena '{sc_key}' en fusión: {e}")
            failed_scenes.append({"sceneKey": canonical, "error": str(e)})

    applied_widgets, skipped_widgets, failed_widgets = [], [], []
    for wid in widgets:
        if not components_catalog.supports_shape("widget", wid, shape_id):
            skipped_widgets.append(wid)
            continue
        try:
            await set_overlay_theme_service(f"widget:{wid}", shape_id=shape_id)
            applied_widgets.append(wid)
        except Exception as e:
            logger.warning(f"Error asignando forma a widget '{wid}' en fusión: {e}")
            failed_widgets.append({"widgetId": wid, "error": str(e)})

    applied_alerts, skipped_alerts, failed_alerts = [], [], []
    for aid in alerts:
        if not components_catalog.supports_shape("alert", aid, shape_id):
            skipped_alerts.append(aid)
            continue
        try:
            await set_overlay_theme_service(f"alert:{aid}", shape_id=shape_id)
            applied_alerts.append(aid)
        except Exception as e:
            logger.warning(f"Error asignando forma a alerta '{aid}' en fusión: {e}")
            failed_alerts.append({"alertId": aid, "error": str(e)})

    members = scenes or widgets or alerts
    any_applied = applied_scenes or applied_widgets or applied_alerts
    any_failed = failed_scenes or failed_widgets or failed_alerts
    any_skipped = skipped_scenes or skipped_widgets or skipped_alerts
    if any_applied or not members:
        fusion["defaultShape"] = shape_id
        m_apps = fusion.get("memberAppearances") if isinstance(fusion.get("memberAppearances"), dict) else {}
        for sc in applied_scenes:
            m_apps.setdefault(f"scene:{sc}", {})["shape"] = shape_id
        for wid in applied_widgets:
            m_apps.setdefault(f"widget:{wid}", {})["shape"] = shape_id
        for aid in applied_alerts:
            m_apps.setdefault(f"alert:{aid}", {})["shape"] = shape_id
        fusion["memberAppearances"] = m_apps
        create_or_update_fusion(fusion)

    if any_failed and not any_applied:
        status = "error"
    elif any_failed or any_skipped:
        status = "partial"
    else:
        status = "ok"
    logger.info(
        f"✨ Forma '{shape_id}' aplicada en lote: {len(applied_scenes)} escena(s), "
        f"{len(applied_widgets)} widget(s), {len(applied_alerts)} alerta(s); "
        f"omitidos {len(skipped_scenes) + len(skipped_widgets) + len(skipped_alerts)} "
        f"(estado: {status})"
    )
    return _batch_result(
        status,
        fusionId=fusion_id,
        shapeId=shape_id,
        appliedScenes=applied_scenes,
        failedScenes=failed_scenes,
        skippedScenes=skipped_scenes,
        appliedWidgets=applied_widgets,
        failedWidgets=failed_widgets,
        skippedWidgets=skipped_widgets,
        appliedAlerts=applied_alerts,
        failedAlerts=failed_alerts,
        skippedAlerts=skipped_alerts,
    )

async def reset_fusion_batch(fusion_id: str) -> dict:
    """Restaura tema, forma y overrides de fábrica en TODOS los miembros de la fusión."""
    from server.services import appearance_service

    fusion = get_fusion_by_id(fusion_id)
    if not fusion:
        raise ValueError(f"Fusión '{fusion_id}' no encontrada")

    reset_scenes, reset_widgets, reset_alerts, failed = [], [], [], []
    for sc_key in fusion.get("scenes", []):
        canonical = scenes_catalog.normalize_scene_key(sc_key)
        if not canonical:
            continue
        try:
            await reset_overlay_assignment_service(canonical)
            await appearance_service.reset_target_appearance(f"scene:{canonical}")
            reset_scenes.append(canonical)
        except Exception as e:
            failed.append({"key": canonical, "error": str(e)})
    for wid in fusion.get("widgets", []):
        try:
            await reset_overlay_assignment_service(f"widget:{wid}")
            await appearance_service.reset_target_appearance(f"widget:{wid}")
            reset_widgets.append(wid)
        except Exception as e:
            failed.append({"key": f"widget:{wid}", "error": str(e)})
    for aid in fusion.get("alerts", []):
        try:
            await reset_overlay_assignment_service(f"alert:{aid}")
            await appearance_service.reset_target_appearance(f"alert:{aid}")
            reset_alerts.append(aid)
        except Exception as e:
            failed.append({"key": f"alert:{aid}", "error": str(e)})

    fusion["defaultTheme"] = "maker"
    fusion["defaultShape"] = "original"
    fusion["memberAppearances"] = {}
    create_or_update_fusion(fusion)

    status = "error" if (failed and not (reset_scenes or reset_widgets or reset_alerts)) else ("partial" if failed else "ok")
    logger.info(
        f"↺ Fusión '{fusion_id}' restaurada: {len(reset_scenes)} escenas, "
        f"{len(reset_widgets)} widgets, {len(reset_alerts)} alertas"
    )
    return _batch_result(
        status, fusionId=fusion_id,
        resetScenes=reset_scenes, resetWidgets=reset_widgets, resetAlerts=reset_alerts,
        failed=failed,
    )


async def save_fusion_member_appearance(
    fusion_id: str,
    target_id: str,
    payload: dict,
    *,
    apply_live: bool = True,
) -> dict:
    """Guarda la apariencia (`theme`, `shape`, `overrides`, `inheritGlobal`) de un miembro de la fusión."""
    from server.services import appearance_service
    from server.state import system

    fusion = get_fusion_by_id(fusion_id)
    if not fusion:
        raise ValueError(f"Fusión '{fusion_id}' no encontrada")

    canonical_target = appearance_service.normalize_target_id(target_id)
    if not canonical_target:
        raise ValueError(f"Destino de apariencia inválido: {target_id}")

    m_apps = fusion.get("memberAppearances") if isinstance(fusion.get("memberAppearances"), dict) else {}
    current_entry = dict(m_apps.get(canonical_target) or {})

    theme_val = str(
        payload.get("theme")
        or current_entry.get("theme")
        or fusion.get("defaultTheme")
        or "maker"
    ).strip()
    if not is_valid_theme_id(theme_id=theme_val):
        raise ValueError(f"Tema desconocido: {theme_val}")

    shape_val = str(
        payload.get("shape")
        or current_entry.get("shape")
        or fusion.get("defaultShape")
        or "original"
    ).strip()

    raw_ov = payload.get("overrides")
    if isinstance(raw_ov, dict):
        if payload.get("mergeOverrides", True):
            merged_ov = dict(current_entry.get("overrides") or {})
            merged_ov.update(raw_ov)
            ov_val = appearance_service.sanitize_overrides(merged_ov)
        else:
            ov_val = appearance_service.sanitize_overrides(raw_ov)
    elif payload.get("clearOverrides"):
        ov_val = {}
    else:
        ov_val = appearance_service.sanitize_overrides(current_entry.get("overrides") or {})

    entry = {
        "inheritGlobal": bool(payload.get("inheritGlobal", False)),
        "theme": theme_val,
        "shape": shape_val,
        "overrides": ov_val,
    }
    m_apps[canonical_target] = entry
    fusion["memberAppearances"] = m_apps
    updated_fusion = create_or_update_fusion(fusion)

    resolved_eff = entry
    if apply_live:
        kind, _, item_id = canonical_target.partition(":")
        overlay_key = item_id if kind == "scene" else canonical_target
        try:
            if components_catalog.supports_shape(kind, item_id, shape_val):
                await set_overlay_theme_service(overlay_key, theme_val, shape_val)
            else:
                await set_overlay_theme_service(overlay_key, theme_val)
        except Exception as exc:
            logger.warning(f"Aviso aplicando tema/forma en vivo para {canonical_target}: {exc}")

        set_res = await appearance_service.set_target_appearance(
            canonical_target,
            {
                "inheritGlobal": entry["inheritGlobal"],
                "theme": theme_val,
                "shape": shape_val,
                "overrides": ov_val,
                "mergeOverrides": False,
            },
        )
        resolved_eff = set_res.get("effective", entry)

    return {
        "status": "ok",
        "fusionId": fusion_id,
        "targetId": canonical_target,
        "entry": entry,
        "memberAppearance": entry,
        "effective": resolved_eff,
        "fusion": updated_fusion,
        "appearanceState": appearance_service.get_appearance_bootstrap(),
    }


async def apply_fusion_appearance_batch(
    fusion_id: str,
    payload: dict | None = None,
    *,
    theme_id: str | None = None,
    shape_id: str | None = None,
    overrides: dict | None = None,
    clear_overrides: bool = False,
) -> dict:
    """Aplica en lote `themeId`, `shapeId` y/o `overrides` (o `clearOverrides`) a todos los miembros de la fusión."""
    from server.services import appearance_service
    from server.state import system

    fusion = get_fusion_by_id(fusion_id)
    if not fusion:
        raise ValueError(f"Fusión '{fusion_id}' no encontrada")

    body = payload if isinstance(payload, dict) else {}
    theme_id = str(theme_id if theme_id is not None else (body.get("themeId") or body.get("theme") or "")).strip() or None
    if theme_id and not is_valid_theme_id(theme_id=theme_id):
        raise ValueError(f"Tema desconocido: {theme_id}")

    shape_id = str(shape_id if shape_id is not None else (body.get("shapeId") or body.get("shape") or "")).strip() or None
    raw_overrides = overrides if isinstance(overrides, dict) else (body.get("overrides") if isinstance(body.get("overrides"), dict) else None)
    clear_overrides = bool(clear_overrides or body.get("clearOverrides", False))
    clean_ov = appearance_service.sanitize_overrides(raw_overrides or {}) if raw_overrides is not None else None

    if theme_id:
        await apply_fusion_theme_batch(fusion_id, theme_id)
    if shape_id:
        await apply_fusion_shape_batch(fusion_id, shape_id)

    fusion = get_fusion_by_id(fusion_id) or fusion
    m_apps = fusion.get("memberAppearances") if isinstance(fusion.get("memberAppearances"), dict) else {}

    targets = (
        [f"scene:{scenes_catalog.normalize_scene_key(s) or s}" for s in fusion.get("scenes", [])]
        + [f"widget:{w}" for w in fusion.get("widgets", [])]
        + [f"alert:{a}" for a in fusion.get("alerts", [])]
    )

    updated_targets = []
    for tid in targets:
        norm_tid = appearance_service.normalize_target_id(tid)
        if not norm_tid:
            continue
        cur = dict(m_apps.get(norm_tid) or {})
        t_use = theme_id or cur.get("theme") or fusion.get("defaultTheme") or "maker"
        s_use = shape_id or cur.get("shape") or fusion.get("defaultShape") or "original"
        if clear_overrides:
            ov_use = {}
        elif clean_ov is not None:
            merged_ov = dict(cur.get("overrides") or {})
            merged_ov.update(clean_ov)
            ov_use = appearance_service.sanitize_overrides(merged_ov)
        else:
            ov_use = appearance_service.sanitize_overrides(cur.get("overrides") or {})

        m_apps[norm_tid] = {
            "inheritGlobal": False,
            "theme": t_use,
            "shape": s_use,
            "overrides": ov_use,
        }
        await appearance_service.set_target_appearance(
            norm_tid,
            {
                "inheritGlobal": False,
                "theme": t_use,
                "shape": s_use,
                "overrides": ov_use,
                "mergeOverrides": False,
            },
        )
        updated_targets.append(norm_tid)

    fusion["memberAppearances"] = m_apps
    updated_fusion = create_or_update_fusion(fusion)

    await system.broadcast({
        "action": "appearance_change",
        "fusionId": fusion_id,
        "appearanceState": appearance_service.get_appearance_bootstrap(),
    })

    return _batch_result(
        "ok",
        fusionId=fusion_id,
        updatedTargets=updated_targets,
        fusion=updated_fusion,
        appearanceState=appearance_service.get_appearance_bootstrap(),
    )


async def activate_fusion_profile(fusion_id: str) -> dict:
    """⚡ Activa en directo el perfil completo de la fusión (`memberAppearances`) en OBS Studio."""
    from server.services import appearance_service
    from server.state import system

    fusion = get_fusion_by_id(fusion_id)
    if not fusion:
        raise ValueError(f"Fusión '{fusion_id}' no encontrada")

    m_apps = fusion.get("memberAppearances") if isinstance(fusion.get("memberAppearances"), dict) else {}
    def_theme = str(fusion.get("defaultTheme") or "maker")
    def_shape = str(fusion.get("defaultShape") or "original")

    activated_scenes, activated_widgets, activated_alerts = [], [], []

    for raw_sc in fusion.get("scenes", []):
        sc = scenes_catalog.normalize_scene_key(raw_sc)
        if not sc:
            continue
        tid = f"scene:{sc}"
        entry = m_apps.get(tid) or {}
        t_val = str(entry.get("theme") or def_theme)
        s_val = str(entry.get("shape") or def_shape)
        ov_val = appearance_service.sanitize_overrides(entry.get("overrides") or {})
        try:
            if components_catalog.supports_shape("scene", sc, s_val):
                await set_overlay_theme_service(sc, t_val, s_val)
            else:
                await set_overlay_theme_service(sc, t_val)
        except Exception as exc:
            logger.warning(f"Aviso activando escena {sc} en fusión: {exc}")
        await appearance_service.set_target_appearance(
            tid,
            {
                "inheritGlobal": False,
                "theme": t_val,
                "shape": s_val,
                "overrides": ov_val,
                "mergeOverrides": False,
            },
        )
        activated_scenes.append(sc)

    for wid in fusion.get("widgets", []):
        tid = f"widget:{wid}"
        entry = m_apps.get(tid) or {}
        t_val = str(entry.get("theme") or def_theme)
        s_val = str(entry.get("shape") or def_shape)
        ov_val = appearance_service.sanitize_overrides(entry.get("overrides") or {})
        try:
            if components_catalog.supports_shape("widget", wid, s_val):
                await set_overlay_theme_service(tid, t_val, s_val)
            else:
                await set_overlay_theme_service(tid, t_val)
        except Exception as exc:
            logger.warning(f"Aviso activando widget {wid} en fusión: {exc}")
        await appearance_service.set_target_appearance(
            tid,
            {
                "inheritGlobal": False,
                "theme": t_val,
                "shape": s_val,
                "overrides": ov_val,
                "mergeOverrides": False,
            },
        )
        activated_widgets.append(wid)

    for aid in fusion.get("alerts", []):
        tid = f"alert:{aid}"
        entry = m_apps.get(tid) or {}
        t_val = str(entry.get("theme") or def_theme)
        s_val = str(entry.get("shape") or def_shape)
        ov_val = appearance_service.sanitize_overrides(entry.get("overrides") or {})
        try:
            if components_catalog.supports_shape("alert", aid, s_val):
                await set_overlay_theme_service(tid, t_val, s_val)
            else:
                await set_overlay_theme_service(tid, t_val)
        except Exception as exc:
            logger.warning(f"Aviso activando alerta {aid} en fusión: {exc}")
        await appearance_service.set_target_appearance(
            tid,
            {
                "inheritGlobal": False,
                "theme": t_val,
                "shape": s_val,
                "overrides": ov_val,
                "mergeOverrides": False,
            },
        )
        activated_alerts.append(aid)

    boot = appearance_service.get_appearance_bootstrap()
    await system.broadcast({
        "action": "appearance_change",
        "fusionId": fusion_id,
        "activated": True,
        "appearanceState": boot,
    })

    logger.info(
        f"⚡ Fusión '{fusion_id}' activada en directo: "
        f"{len(activated_scenes)} escenas, {len(activated_widgets)} widgets, {len(activated_alerts)} alertas"
    )
    return _batch_result(
        "ok",
        fusionId=fusion_id,
        fusionName=fusion.get("name") or fusion_id,
        appliedScenes=activated_scenes,
        appliedWidgets=activated_widgets,
        appliedAlerts=activated_alerts,
        appearanceState=boot,
    )


# =============================================================================
# Exportar una fusion como pack propio autónomo y sin symlinks (Fase 8)
# =============================================================================

STREAMTHEMES_DIR = BASE_DIR / "streamthemes"


def _theme_dir_of(theme_id: str):
    """Directorio de un tema en cualquier pack, o None."""
    theme_id = str(theme_id or "").strip()
    if not theme_id:
        return None
    for path in sorted(STREAMTHEMES_DIR.glob(f"*/styles/{theme_id}")):
        if path.is_dir():
            return path
    return None


def _pack_of_theme(theme_id: str):
    theme_dir = _theme_dir_of(theme_id)
    return theme_dir.parent.parent if theme_dir else None


def _copy_theme_into_pack(theme_id: str, pack_dir: Path, archetype: str, overrides: dict | None = None, custom_theme_id: str | None = None) -> str:
    """Copia un tema a `pack_dir/styles/` y, si recibe overrides de color, los hornea en el tema exportado."""
    import shutil
    from server.services import theme_render

    src_dir = _theme_dir_of(theme_id)
    if not src_dir:
        return theme_id

    out_id = custom_theme_id or theme_id
    target_theme = pack_dir / "styles" / out_id
    target_theme.mkdir(parents=True, exist_ok=True)

    for name in ("theme.json", "theme.default.json", "style.css", "style.default.css"):
        source = src_dir / name
        if source.is_file():
            shutil.copy2(source, target_theme / name)

    if overrides:
        tj_path = target_theme / "theme.json"
        try:
            meta = json.loads(tj_path.read_text(encoding="utf-8")) if tj_path.is_file() else {}
            meta["id"] = out_id
            if custom_theme_id:
                meta["name"] = f"{meta.get('name') or theme_id} (Custom)"
            if overrides.get("accentPrimary"):
                meta["accentCyan"] = overrides["accentPrimary"]
            if overrides.get("accentSecondary"):
                meta["accentOrange"] = overrides["accentSecondary"]
            if overrides.get("bgCanvas"):
                meta["bgDark"] = overrides["bgCanvas"]
            if overrides.get("textPrimary"):
                meta["textLight"] = overrides["textPrimary"]
            if overrides.get("glowIntensity") is not None:
                meta["glowIntensity"] = int(overrides["glowIntensity"])
            atomic_write_json(tj_path, meta)
            spec = theme_render.spec_from_meta(meta, pack_id=pack_dir.name, theme_id=out_id)
            css_txt = theme_render.render_theme_css(spec)
            (target_theme / "style.css").write_text(css_txt, encoding="utf-8")
            (target_theme / "style.default.css").write_text(css_txt, encoding="utf-8")
        except Exception as exc:
            logger.warning(f"No se pudieron hornear overrides en tema exportado {out_id}: {exc}")

    try:
        from server.services.theme_render import regenerate_factory_copy
        regenerate_factory_copy(target_theme)
    except Exception:
        pass

    return out_id


def export_fusion_as_pack(fusion_id: str, *, bake_overrides: bool = True) -> dict:
    """Guarda una fusión como pack propio autónomo en `streamthemes/` (cero symlinks).

    Genera un pack 100% real y compartible:
      - `pack.json` con su tema y forma física válida (nunca 'original' inválido),
      - `styles/<tema>/` copiados físicamente (y temas personalizados horneados si hay overrides),
      - `shapes.css` copiado de los packs de origen,
      - `overlays/<escena>/` copiados físicamente con `shutil.copytree` (cero symlinks)
        y su `overlay.json` autónomo con ID sin colisión (`<slug>_<scene>`).
    """
    import shutil

    fusion = get_fusion_by_id(fusion_id)
    if not fusion:
        raise FileNotFoundError("Fusion no encontrada")

    theme_id = str(fusion.get("defaultTheme") or "").strip() or "maker"
    raw_shape_id = str(fusion.get("defaultShape") or "").strip()
    theme_dir = _theme_dir_of(theme_id)
    if not theme_dir:
        raise ValueError(f"El tema '{theme_id}' no existe en ningun pack")
    source_pack = theme_dir.parent.parent

    slug = _slugify_ascii(str(fusion.get("name") or fusion.get("id") or "fusion"), 24)
    pack_id = f"{slug}_Pack"
    pack_dir = STREAMTHEMES_DIR / pack_id
    if pack_dir.exists():
        raise FileExistsError(f"Ya existe un pack con ese nombre: {pack_id}")

    source_pack_json = {}
    try:
        source_pack_json = json.loads((source_pack / "pack.json").read_text(encoding="utf-8"))
    except Exception:
        source_pack_json = {}
    archetype = str(source_pack_json.get("archetype") or "maker")

    source_shapes = list(source_pack_json.get("shapes") or [])
    if raw_shape_id in ("", "original", "auto"):
        shape_id = str(source_pack_json.get("defaultShape") or (source_shapes[0]["id"] if source_shapes else "maker_blueprint"))
    else:
        shape_id = raw_shape_id

    # Reunir las formas del pack origen y cualquier otra forma física referenciada por miembros
    shapes_by_id = {s["id"]: s for s in source_shapes if isinstance(s, dict) and s.get("id")}
    m_apps = fusion.get("memberAppearances") if isinstance(fusion.get("memberAppearances"), dict) else {}
    referenced_shape_ids = {shape_id} | {
        str(v.get("shape") or "")
        for v in m_apps.values()
        if isinstance(v, dict) and v.get("shape") not in (None, "", "original", "auto")
    }
    referenced_packs_for_shapes = {source_pack}

    for sid in referenced_shape_ids:
        if sid and sid not in shapes_by_id:
            for p_json in sorted(STREAMTHEMES_DIR.glob("*/pack.json")):
                try:
                    p_data = json.loads(p_json.read_text(encoding="utf-8"))
                    for sh in p_data.get("shapes") or []:
                        if isinstance(sh, dict) and sh.get("id") == sid:
                            shapes_by_id[sid] = sh
                            referenced_packs_for_shapes.add(p_json.parent)
                except Exception:
                    continue

    shapes = list(shapes_by_id.values())

    pack_meta = {
        "id": pack_id,
        "name": str(fusion.get("name") or pack_id),
        "icon": str(fusion.get("icon") or "⚡"),
        "description": str(fusion.get("description") or "Pack creado a partir de una fusion."),
        "version": "1.0.0",
        "author": "Open Stream Suite",
        "archetype": archetype,
        "defaultTheme": theme_id,
        "defaultShape": shape_id,
        "exportedFromFusion": fusion_id,
        "shapes": shapes,
    }

    pack_dir.mkdir(parents=True)
    (pack_dir / "styles").mkdir()
    atomic_write_json(pack_dir / "pack.json", pack_meta)

    # Copiar shapes.css de los packs referenciados para que el pack sea 100% autónomo
    shapes_css_parts = []
    for sp in sorted(referenced_packs_for_shapes, key=lambda p: p.name):
        sp_css = sp / "shapes.css"
        if sp_css.is_file():
            try:
                shapes_css_parts.append(sp_css.read_text(encoding="utf-8").strip())
            except Exception:
                pass
    if shapes_css_parts:
        (pack_dir / "shapes.css").write_text("\n\n".join(shapes_css_parts) + "\n", encoding="utf-8")

    # Copiar el tema por defecto
    _copy_theme_into_pack(theme_id, pack_dir, archetype)

    # Copiar escenas físicamente (sin symlinks) y generar su overlay.json autónomo
    overlays_dir = pack_dir / "overlays"
    overlays_dir.mkdir()
    exported = []
    baked_themes = []
    for raw_scene in fusion.get("scenes") or []:
        try:
            scene_key = scenes_catalog.normalize_scene_key(raw_scene)
            rel = scenes_catalog.scene_path(scene_key) if scene_key else None
        except Exception:
            rel = None
        if not rel:
            continue
        source_html = (BASE_DIR / str(rel).lstrip("/")).resolve()
        if not source_html.is_file():
            continue
        folder = str(scene_key).replace("_", "-")
        target = overlays_dir / folder
        shutil.copytree(source_html.parent, target, symlinks=False, dirs_exist_ok=True)

        # Resolver tema, forma y overrides de esta escena en la fusión
        sc_entry = m_apps.get(f"scene:{scene_key}") or {}
        sc_theme = str(sc_entry.get("theme") or theme_id)
        sc_shape = str(sc_entry.get("shape") or shape_id)
        if sc_shape in ("", "original", "auto"):
            sc_shape = shape_id
        sc_overrides = sc_entry.get("overrides") if isinstance(sc_entry.get("overrides"), dict) else {}

        if sc_theme != theme_id and not (pack_dir / "styles" / sc_theme).is_dir():
            _copy_theme_into_pack(sc_theme, pack_dir, archetype)

        if bake_overrides and any(
            k in sc_overrides for k in ("accentPrimary", "accentSecondary", "bgCanvas", "textPrimary", "glowIntensity")
        ):
            baked_theme_id = f"{slug}_{_slugify_ascii(scene_key, 16)}_style"
            sc_theme = _copy_theme_into_pack(
                sc_theme, pack_dir, archetype, overrides=sc_overrides, custom_theme_id=baked_theme_id
            )
            baked_themes.append(sc_theme)

        # Actualizar overlay.json de la escena exportada con un ID único sin colisión
        ov_mf_path = target / "overlay.json"
        ov_meta = {}
        if ov_mf_path.is_file():
            try:
                ov_meta = json.loads(ov_mf_path.read_text(encoding="utf-8"))
            except Exception:
                ov_meta = {}
        ov_meta["id"] = f"{slug}_{scene_key}"
        ov_meta["packId"] = pack_id
        ov_meta["name"] = ov_meta.get("name") or scene_key
        ov_meta["defaultTheme"] = sc_theme
        ov_meta["defaultShape"] = sc_shape
        ov_meta.setdefault("entry", "index.html")
        ov_meta.setdefault("fields", [])
        atomic_write_json(ov_mf_path, ov_meta)

        exported.append(folder)

    # Sincronizar themes.css, motor de formas y biblioteca en caliente
    try:
        from server.services.theme_manager import sync_common_themes_css
        sync_common_themes_css()
    except Exception as exc:
        logger.warning(f"No se pudo sincronizar themes.css tras exportar: {exc}")

    try:
        from server.services import library_service
        library_service.refresh_library()
    except Exception as exc:
        logger.warning(f"Aviso refrescando biblioteca tras exportar pack: {exc}")

    logger.info(f"📦 Fusion exportada como pack autónomo: {pack_id} ({len(exported)} escenas)")
    return {
        "status": "ok",
        "packId": pack_id,
        "theme": theme_id,
        "shape": shape_id,
        "archetype": archetype,
        "scenes": exported,
        "bakedTheme": baked_themes[0] if baked_themes else None,
        "bakedThemes": baked_themes,
        "path": str(pack_dir.relative_to(BASE_DIR)),
    }
