"""
Tests automáticos de contrato para Fase 3:
- Chat embebido (`?embed=1`) esclavo puro de su escena padre (`theme`, `shape`, `archetype`, `overrides`).
- Aislamiento total entre `?embed=1` y el widget independiente `widget:chat`.
- Eliminación de `!important` en `widgets/chat/js/styles.js` y eliminación de escritura acoplada en `widgets/chat/config.json`.
"""
from __future__ import annotations

import unittest
from pathlib import Path

from server.config import BASE_DIR
from server.services.theme_manager import CHAT_CONFIG_FILE, sync_chat_with_theme

APP_DIR = Path(BASE_DIR)


class Phase3ChatEmbedAndWidgetTests(unittest.TestCase):
    def test_1_scene_chat_embed_syncs_full_appearance_and_overrides(self):
        js = (APP_DIR / "common/overlay/scene-chat-embed.js").read_text(encoding="utf-8")
        for token in (
            "type: 'oss:theme'",
            "embedded: true",
            "data-theme",
            "data-theme-shape",
            "data-theme-archetype",
            "overrides:",
            "oss:embed-ready",
            "oss:themechange",
            "oss:appearancechange",
        ):
            self.assertIn(token, js, f"scene-chat-embed.js: falta {token}")

    def test_2_chat_styles_js_has_zero_important_and_guards_embedded_mode(self):
        import re
        raw = (APP_DIR / "widgets/chat/js/styles.js").read_text(encoding="utf-8")
        no_comments = re.sub(r"/\*.*?\*/", "", raw, flags=re.S)
        no_comments = re.sub(r"//[^\n]*", "", no_comments)
        self.assertNotIn("!important", no_comments, "chat/js/styles.js no debe inyectar reglas con !important")
        self.assertIn("body:not(.embedded):not([data-theme]):not([data-oss-override])", no_comments)
        self.assertIn("applyFunctionalConfig", no_comments)

    def test_3_chat_widget_and_network_isolate_embedded_from_standalone(self):
        w_js = (APP_DIR / "widgets/chat/widget.js").read_text(encoding="utf-8")
        n_js = (APP_DIR / "widgets/chat/js/network.js").read_text(encoding="utf-8")
        self.assertIn("isEmbedded", w_js)
        self.assertIn("oss:embed-ready", w_js)
        self.assertIn("applyEmbeddedSceneAppearance", w_js)
        self.assertIn("if (!isEmbedded)", n_js)
        self.assertIn("applyFunctionalConfig", n_js)

    def test_4_oss_skin_prevents_double_panel_frame_in_embedded_chat(self):
        skin_css = (APP_DIR / "common/oss-skin.css").read_text(encoding="utf-8")
        self.assertIn("body[data-theme-archetype].embedded #chat-box", skin_css)

    def test_5_sync_chat_with_theme_never_mutates_chat_config_json(self):
        before = CHAT_CONFIG_FILE.read_bytes()
        sync_chat_with_theme({
            "id": "cyber_glitch",
            "accentCyan": "#FF00AA",
            "bgDark": "#010203",
            "glowIntensity": 99,
        })
        after = CHAT_CONFIG_FILE.read_bytes()
        self.assertEqual(before, after, "sync_chat_with_theme no debe modificar widgets/chat/config.json")


if __name__ == "__main__":
    unittest.main()
