#!/usr/bin/env python3
"""Contratos de la Fase 6: Inspector Unificado de Apariencia en el Panel.

Verifica:
1. Existencia e inclusión en panel.html de `appearance-inspector.css` y
   `appearance-inspector.js` con sus 14 controles granulares, reset individual
   (`↺`), reset global de colores y vista previa `oss:appearance-preview` sin
   recarga.
2. Montaje reutilizable en Mini-App de Widgets (`01-miniapp.js`), Editor de
   Escenas (`11-scene-editor.js`), Tabla de Temas por Componente
   (`component-themes.js`) y Estudio de Alertas (`02a-layout-dom.js`).
3. Corrección del bug de formas en `02-packs.js` (`const shapeVal = s.id;` en
   lugar de `s.archetype || s.id`).
4. Retirada completa de controles legacy (`sameStyleAsChat`, `same-as-chat`,
   `edit-theme-chat-anchored`, `inherit_chat_styles`, `copyStylesFromChat`).
5. Independencia de `WidgetModules['promo']` y `WidgetModules['shoutout']`.
"""

import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
APP = ROOT / "app"


class TestPhase6InspectorContract(unittest.TestCase):
    def setUp(self):
        self.panel_html = (APP / "alerts" / "panel.html").read_text(encoding="utf-8")
        self.inspector_js = (APP / "alerts" / "js" / "appearance-inspector.js").read_text(encoding="utf-8")
        self.inspector_css = (APP / "alerts" / "css" / "panel" / "appearance-inspector.css").read_text(encoding="utf-8")
        self.api_js = (APP / "alerts" / "js" / "api.js").read_text(encoding="utf-8")
        self.packs_js = (APP / "alerts" / "js" / "themes" / "02-packs.js").read_text(encoding="utf-8")
        self.scene_editor_js = (APP / "alerts" / "js" / "themes" / "11-scene-editor.js").read_text(encoding="utf-8")
        self.miniapp_js = (APP / "alerts" / "js" / "widgets-core" / "01-miniapp.js").read_text(encoding="utf-8")
        self.comp_themes_js = (APP / "alerts" / "js" / "component-themes.js").read_text(encoding="utf-8")
        self.alerts_dom_js = (APP / "alerts" / "js" / "alerts-studio" / "02a-layout-dom.js").read_text(encoding="utf-8")

    def test_1_inspector_assets_linked_and_api_methods_present(self):
        self.assertIn("css/panel/appearance-inspector.css", self.panel_html)
        self.assertIn("js/appearance-inspector.js", self.panel_html)
        self.assertTrue(len(self.inspector_css) > 500)
        for fn in (
            "getAppearanceState",
            "saveGlobalAppearance",
            "saveTargetAppearance",
            "saveTargetAppearanceBulk",
            "resetAppearanceOverride",
            "resetTargetAppearance",
            "getThemePalettes",
        ):
            self.assertIn(fn, self.api_js, f"Falta método API.{fn}")

    def test_2_inspector_supports_all_granular_overrides_and_live_preview(self):
        self.assertIn("window.AppearanceInspector", self.inspector_js)
        for key in (
            "textPrimary",
            "textMuted",
            "accentPrimary",
            "accentSecondary",
            "panelBg",
            "panelOpacity",
            "bgCanvas",
            "borderColor",
            "borderWidth",
            "borderStyle",
            "glowIntensity",
            "fontDisplay",
            "fontBody",
            "fontScale",
        ):
            self.assertIn(key, self.inspector_js, f"Falta clave de override granular: {key}")

        self.assertIn('data-ai-action="reset-key"', self.inspector_js)
        self.assertIn('data-ai-action="reset-all-overrides"', self.inspector_js)
        self.assertIn("oss:appearance-preview", self.inspector_js)
        self.assertIn("minimal_ghost", self.inspector_js)

    def test_3_mounted_across_scenes_widgets_and_alerts(self):
        self.assertIn("AppearanceInspector.mount", self.miniapp_js)
        self.assertIn("AppearanceInspector.mount", self.scene_editor_js)
        self.assertIn("scene-subtab-appearance", self.panel_html)
        self.assertIn("scene-view-appearance-pane", self.panel_html)
        self.assertIn("AppearanceInspector.openModal", self.comp_themes_js)
        self.assertIn("ComponentThemes.openColors('alert:card'", self.alerts_dom_js)
        self.assertIn("ComponentThemes.openColors('alert:banner'", self.alerts_dom_js)

    def test_4_packs_shape_selector_uses_shape_id_not_archetype(self):
        self.assertIn("const shapeVal = s.id;", self.packs_js)
        self.assertNotIn("s.archetype || s.id", self.packs_js)

    def test_5_legacy_chat_style_anchors_completely_retired_from_ui(self):
        forbidden = (
            "edit-theme-chat-anchored",
            "sameStyleAsChat",
            "cfg-timer-same-as-chat",
            "cfg-promo-same-as-chat",
            "cfg-goal-same-as-chat",
            "inherit_chat_styles",
            "copyStylesFromChat",
        )
        for needle in forbidden:
            self.assertNotIn(needle, self.panel_html, f"panel.html conserva {needle}")

        panel_js_files = list((APP / "widgets").glob("*/panel/*.js")) + list((APP / "alerts" / "js").rglob("*.js"))
        self.assertGreater(len(panel_js_files), 25)
        for js_file in panel_js_files:
            src = js_file.read_text(encoding="utf-8")
            for needle in forbidden:
                self.assertNotIn(needle, src, f"{js_file} conserva referencia legacy {needle}")

    def test_6_promo_and_shoutout_both_registered_independently(self):
        for folder in ("promo", "shoutout"):
            save_js = (APP / "widgets" / folder / "panel" / "08-save.js").read_text(encoding="utf-8")
            self.assertIn("window.WidgetModules['promo']", save_js)
            self.assertIn("window.WidgetModules['shoutout']", save_js)
            shortcuts_js = (APP / "widgets" / folder / "panel" / "01-shortcuts.js").read_text(encoding="utf-8")
            self.assertIn("getActivePromoWidgetKey", shortcuts_js)


if __name__ == "__main__":
    unittest.main()
