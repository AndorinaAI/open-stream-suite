#!/usr/bin/env python3
"""Genera y valida `app/scenes.json` (catálogo único de escenas v5).

Fuente de verdad v5:
  * Escenas canónicas (`CANONICAL_SCENES`, 27 escenas repartidas en los 4 packs)
  * HTML reales en `app/streamthemes/<packId>/overlays/.../index.html`
  * Temas por defecto (`DEFAULT_THEMES`)

Uso:
  python3 scripts/build_scenes_json.py          # regenera app/scenes.json
  python3 scripts/build_scenes_json.py --check  # valida sincronización y rutas reales en disco
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
APP_DIR = REPO / "app"
STREAMTHEMES_DIR = APP_DIR / "streamthemes"
OUT = APP_DIR / "scenes.json"

CANONICAL_SCENES: list[dict[str, str]] = [
    {
        "key": "maker-desk",
        "packId": "Maker_Theme_Pack",
        "category": "maker",
        "name": "Overlay: Escena Principal (Cámara + Webcam)",
        "icon": "🛠️",
        "path": "/streamthemes/Maker_Theme_Pack/overlays/maker/desk/index.html",
        "badge": "ESCENA PRINCIPAL · CÁMARA",
    },
    {
        "key": "maker-pc",
        "packId": "Maker_Theme_Pack",
        "category": "maker",
        "name": "Overlay: Pantalla Compartida (PC + Webcam)",
        "icon": "💻",
        "path": "/streamthemes/Maker_Theme_Pack/overlays/maker/pc/index.html",
        "badge": "PANTALLA COMPARTIDA · PC",
    },
    {
        "key": "print-machine",
        "packId": "Maker_Theme_Pack",
        "category": "print",
        "name": "Overlay: Cámara Secundaria (Proceso / Acción)",
        "icon": "🖨️",
        "path": "/streamthemes/Maker_Theme_Pack/overlays/print/machine/index.html",
        "badge": "CÁMARA SECUNDARIA · PROCESO",
    },
    {
        "key": "print-design",
        "packId": "Maker_Theme_Pack",
        "category": "print",
        "name": "Overlay: Pantalla Diseño / CAD (Full Screen)",
        "icon": "📐",
        "path": "/streamthemes/Maker_Theme_Pack/overlays/print/design/index.html",
        "badge": "PANTALLA COMPLETA · DISEÑO",
    },
    {
        "key": "game",
        "packId": "Maker_Theme_Pack",
        "category": "stream",
        "name": "Overlay: Gameplay (Juego + Cámara)",
        "icon": "🎮",
        "path": "/streamthemes/Maker_Theme_Pack/overlays/game/index.html",
        "badge": "GAMEPLAY + WEBCAM",
    },
    {
        "key": "chill",
        "packId": "Maker_Theme_Pack",
        "category": "stream",
        "name": "Overlay: Charla y Chat (Just Chatting)",
        "icon": "💬",
        "path": "/streamthemes/Maker_Theme_Pack/overlays/chill/index.html",
        "badge": "JUST CHATTING",
    },
    {
        "key": "startingSoon",
        "packId": "Maker_Theme_Pack",
        "category": "screens",
        "name": "Pantalla: Inicio de Stream (Starting Soon)",
        "icon": "⏳",
        "path": "/streamthemes/Maker_Theme_Pack/overlays/screens/starting-soon/index.html",
        "badge": "INICIO DE EMISIÓN",
    },
    {
        "key": "beRightBack",
        "packId": "Maker_Theme_Pack",
        "category": "screens",
        "name": "Pantalla: Pausa Técnica (Be Right Back)",
        "icon": "☕",
        "path": "/streamthemes/Maker_Theme_Pack/overlays/screens/be-right-back/index.html",
        "badge": "PAUSA TÉCNICA",
    },
    {
        "key": "ending",
        "packId": "Maker_Theme_Pack",
        "category": "screens",
        "name": "Pantalla: Despedida (Ending)",
        "icon": "🎬",
        "path": "/streamthemes/Maker_Theme_Pack/overlays/screens/ending/index.html",
        "badge": "FIN DE TRANSMISIÓN",
    },
    {
        "key": "oss_chatting",
        "packId": "Open_stream_Pack",
        "category": "chat",
        "name": "Overlay: Just Chatting & Talk",
        "icon": "💬",
        "path": "/streamthemes/Open_stream_Pack/overlays/just_chatting/index.html",
        "badge": "JUST CHATTING PRO",
    },
    {
        "key": "oss_desktop",
        "packId": "Open_stream_Pack",
        "category": "screen",
        "name": "Overlay: Pantalla Compartida (Escritorio + PiP)",
        "icon": "🖥️",
        "path": "/streamthemes/Open_stream_Pack/overlays/desktop_share/index.html",
        "badge": "ESCRITORIO + WEBCAM",
    },
    {
        "key": "oss_podcast",
        "packId": "Open_stream_Pack",
        "category": "chat",
        "name": "Overlay: Podcast & Entrevista (Dual Cam)",
        "icon": "🎙️",
        "path": "/streamthemes/Open_stream_Pack/overlays/podcast_talk/index.html",
        "badge": "PODCAST & ENTREVISTA",
    },
    {
        "key": "oss_starting",
        "packId": "Open_stream_Pack",
        "category": "screens",
        "name": "Pantalla: Inicio de Stream (Starting Soon)",
        "icon": "⏳",
        "path": "/streamthemes/Open_stream_Pack/overlays/screens/starting-soon/index.html",
        "badge": "INICIO DE EMISIÓN",
    },
    {
        "key": "oss_brb",
        "packId": "Open_stream_Pack",
        "category": "screens",
        "name": "Pantalla: Pausa Técnica (Be Right Back)",
        "icon": "⏸️",
        "path": "/streamthemes/Open_stream_Pack/overlays/screens/be-right-back/index.html",
        "badge": "PAUSA TÉCNICA",
    },
    {
        "key": "oss_ending",
        "packId": "Open_stream_Pack",
        "category": "screens",
        "name": "Pantalla: Despedida y Créditos (Ending)",
        "icon": "🎬",
        "path": "/streamthemes/Open_stream_Pack/overlays/screens/ending/index.html",
        "badge": "FIN DE TRANSMISIÓN",
    },
    {
        "key": "gamer_gameplay",
        "packId": "Gamer_Pro_Pack",
        "category": "game",
        "name": "Overlay: Gameplay HUD Táctico",
        "icon": "🎯",
        "path": "/streamthemes/Gamer_Pro_Pack/overlays/gameplay_hud/index.html",
        "badge": "GAMEPLAY HUD ESPORTS",
    },
    {
        "key": "gamer_speedrun",
        "packId": "Gamer_Pro_Pack",
        "category": "game",
        "name": "Overlay: Speedrun & Splits HUD",
        "icon": "⏱️",
        "path": "/streamthemes/Gamer_Pro_Pack/overlays/speedrun_split/index.html",
        "badge": "SPEEDRUN & SPLITS",
    },
    {
        "key": "gamer_victory",
        "packId": "Gamer_Pro_Pack",
        "category": "event",
        "name": "Overlay: Victoria & Clutch Showcase",
        "icon": "🏆",
        "path": "/streamthemes/Gamer_Pro_Pack/overlays/victory_clutch/index.html",
        "badge": "VICTORIA & CLUTCH",
    },
    {
        "key": "gamer_starting",
        "packId": "Gamer_Pro_Pack",
        "category": "screens",
        "name": "Pantalla: Calentamiento & Start (Esports)",
        "icon": "🚀",
        "path": "/streamthemes/Gamer_Pro_Pack/overlays/screens/starting-soon/index.html",
        "badge": "CALENTAMIENTO · START",
    },
    {
        "key": "gamer_brb",
        "packId": "Gamer_Pro_Pack",
        "category": "screens",
        "name": "Pantalla: Intermisión Táctica (Be Right Back)",
        "icon": "🛑",
        "path": "/streamthemes/Gamer_Pro_Pack/overlays/screens/be-right-back/index.html",
        "badge": "INTERMISIÓN TÁCTICA",
    },
    {
        "key": "gamer_ending",
        "packId": "Gamer_Pro_Pack",
        "category": "screens",
        "name": "Pantalla: GG & Fin de Partida (Ending)",
        "icon": "👾",
        "path": "/streamthemes/Gamer_Pro_Pack/overlays/screens/ending/index.html",
        "badge": "GG · FIN DE PARTIDA",
    },
    {
        "key": "cozy_pomodoro",
        "packId": "Cozy_LoFi_Pack",
        "category": "study",
        "name": "Overlay: Study & Pomodoro (25:00)",
        "icon": "📖",
        "path": "/streamthemes/Cozy_LoFi_Pack/overlays/study_pomodoro/index.html",
        "badge": "POMODORO & ESTUDIO",
    },
    {
        "key": "cozy_art",
        "packId": "Cozy_LoFi_Pack",
        "category": "creative",
        "name": "Overlay: Arte & Lienzo Dual Cam",
        "icon": "🎨",
        "path": "/streamthemes/Cozy_LoFi_Pack/overlays/art_dual_cam/index.html",
        "badge": "ARTE & LIENZO DUAL",
    },
    {
        "key": "cozy_cafe",
        "packId": "Cozy_LoFi_Pack",
        "category": "creative",
        "name": "Overlay: Café & Charla Chill",
        "icon": "☕",
        "path": "/streamthemes/Cozy_LoFi_Pack/overlays/cafe_chat/index.html",
        "badge": "CAFÉ & CHARLA CHILL",
    },
    {
        "key": "cozy_starting",
        "packId": "Cozy_LoFi_Pack",
        "category": "screens",
        "name": "Pantalla: Bienvenida Acogedora (Starting Soon)",
        "icon": "🌅",
        "path": "/streamthemes/Cozy_LoFi_Pack/overlays/screens/starting-soon/index.html",
        "badge": "BIENVENIDA ACOGEDORA",
    },
    {
        "key": "cozy_brb",
        "packId": "Cozy_LoFi_Pack",
        "category": "screens",
        "name": "Pantalla: Pausa de Café (Coffee Break)",
        "icon": "🫖",
        "path": "/streamthemes/Cozy_LoFi_Pack/overlays/screens/coffee-break/index.html",
        "badge": "PAUSA DE CAFÉ",
    },
    {
        "key": "cozy_ending",
        "packId": "Cozy_LoFi_Pack",
        "category": "screens",
        "name": "Pantalla: Hasta Pronto & Buenas Noches (Ending)",
        "icon": "🌙",
        "path": "/streamthemes/Cozy_LoFi_Pack/overlays/screens/ending/index.html",
        "badge": "HASTA PRONTO · RELAX",
    },
]

DEFAULT_THEMES: dict[str, str] = {
    "beRightBack": "synthwave",
    "chill": "chill",
    "cozy_art": "sakura_sunset",
    "cozy_brb": "latte_caramel",
    "cozy_cafe": "matcha_bamboo",
    "cozy_ending": "nordic_twilight",
    "cozy_pomodoro": "latte_caramel",
    "cozy_starting": "lavender_dream",
    "ending": "synthwave",
    "game": "cyberpunk",
    "gamer_brb": "stealth_mono",
    "gamer_ending": "golden_glory",
    "gamer_gameplay": "cyber_glitch",
    "gamer_speedrun": "toxic_rad",
    "gamer_starting": "crimson_esport",
    "gamer_victory": "golden_glory",
    "maker-desk": "maker",
    "maker-pc": "terminal",
    "oss_brb": "emerald_matrix",
    "oss_chatting": "neon_streamer",
    "oss_desktop": "clean_minimal",
    "oss_ending": "neon_streamer",
    "oss_podcast": "sunset_glow",
    "oss_starting": "crimson_pulse",
    "print-design": "print",
    "print-machine": "print",
    "startingSoon": "synthwave",
}

ALIAS_OVERRIDES: dict[str, str] = {
    "starting-soon": "startingSoon",
    "starting_soon": "startingSoon",
    "screens/starting-soon": "startingSoon",
    "maker-starting-soon": "startingSoon",
    "brb": "beRightBack",
    "be-right-back": "beRightBack",
    "be_right_back": "beRightBack",
    "screens/be-right-back": "beRightBack",
    "screens/ending": "ending",
    "desk": "maker-desk",
    "maker/desk": "maker-desk",
    "maker_desk": "maker-desk",
    "pc": "maker-pc",
    "maker/pc": "maker-pc",
    "maker_pc": "maker-pc",
    "machine": "print-machine",
    "print/machine": "print-machine",
    "print_machine": "print-machine",
    "design": "print-design",
    "print/design": "print-design",
    "print_design": "print-design",
    "just_chatting": "oss_chatting",
    "just-chatting": "oss_chatting",
    "desktop_share": "oss_desktop",
    "desktop-share": "oss_desktop",
    "podcast_talk": "oss_podcast",
    "podcast-talk": "oss_podcast",
    "gameplay_hud": "gamer_gameplay",
    "speedrun_split": "gamer_speedrun",
    "victory_clutch": "gamer_victory",
    "study_pomodoro": "cozy_pomodoro",
    "art_dual_cam": "cozy_art",
    "cafe_chat": "cozy_cafe",
    "coffee-break": "cozy_brb",
    "coffee_break": "cozy_brb",
}


def build() -> dict:
    scenes = [dict(scene) for scene in CANONICAL_SCENES]
    keys = {s["key"] for s in scenes}

    aliases: dict[str, str] = {}
    for alias, target in ALIAS_OVERRIDES.items():
        if target in keys:
            aliases.setdefault(alias, target)
    for scene in scenes:
        key = scene["key"]
        aliases.setdefault(key, key)
        aliases.setdefault(key.replace("_", "-"), key)
        aliases.setdefault(key.replace("-", "_"), key)
        rel = re.match(r".*/overlays/(.+)/index\.html$", scene["path"] or "")
        if rel:
            aliases.setdefault(rel.group(1), key)
        folder = (scene["path"] or "").rstrip("/").split("/")[-2] if scene["path"] else ""
        if folder:
            aliases.setdefault(folder, key)

    for scene in scenes:
        scene["aliases"] = sorted(a for a, t in aliases.items() if t == scene["key"])

    defaults = {k: v for k, v in DEFAULT_THEMES.items() if k in keys}

    return {
        "_comment": "GENERADO por scripts/build_scenes_json.py — no editar a mano. Catálogo v5 validado contra app/streamthemes/.",
        "_canonical_convention": "key = clave canónica de escena v5; es la ÚNICA que se persiste en design_state.json",
        "scene_count": len(scenes),
        "scenes": scenes,
        "alias_map": dict(sorted(aliases.items())),
        "default_themes": dict(sorted(defaults.items())),
    }


def validate_disk_paths(data: dict) -> list[str]:
    problems: list[str] = []
    declared_paths: set[str] = set()
    for scene in data.get("scenes", []):
        rel_path = (scene.get("path") or "").lstrip("/")
        declared_paths.add(rel_path)
        full_path = APP_DIR / rel_path
        if not full_path.is_file():
            problems.append(f"Escena {scene.get('key')}: falta en disco {rel_path}")
    for html_file in sorted(STREAMTHEMES_DIR.glob("*/overlays/**/index.html")):
        rel_path = html_file.relative_to(APP_DIR).as_posix()
        if rel_path not in declared_paths:
            problems.append(f"Overlay sin registrar en scenes.json: {rel_path}")
    return problems


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except (OSError, ValueError):
                pass
    data = build()
    payload = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    check = "--check" in sys.argv
    if check:
        problems = validate_disk_paths(data)
        if problems:
            for item in problems:
                print(f"✗ {item}", file=sys.stderr)
            return 1
        current = OUT.read_text(encoding="utf-8") if OUT.exists() else ""
        if current != payload:
            print("✗ app/scenes.json está DESINCRONIZADO respecto a scripts/build_scenes_json.py", file=sys.stderr)
            return 1
        print(f"✓ app/scenes.json sincronizado ({data['scene_count']} escenas, {len(data['alias_map'])} alias)")
        return 0
    try:
        OUT.write_text(payload, encoding="utf-8", newline="\n")
    except TypeError:
        OUT.write_text(payload, encoding="utf-8")
    print(
        f"✓ escrito {OUT.relative_to(REPO)}: {data['scene_count']} escenas, "
        f"{len(data['alias_map'])} alias, {len(data['default_themes'])} temas por defecto"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
