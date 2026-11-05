"""
Tests automáticos de contrato para Fase 2:
- `appearance_service.py` + `appearance_routes.py` (Global + Targets + Overrides + Reset individual `↺`).
- Sincronización bidireccional con `themes_state.json` y `build_theme_bootstrap()`.
- SDK público (`common/oss-appearance.js`, `common/oss-sdk.css`, `common/oss-sdk.js`).
- Integración en `common/overlay.js` y limpieza de colores de texto fijos en las 27 escenas.
"""
from __future__ import annotations

import json
import re
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from aiohttp.test_utils import AioHTTPTestCase, unittest_run_loop

from server.app import create_app
from server.config import BASE_DIR, LOCAL_AUTH_TOKEN
from server.services import appearance_service, theme_manager
from server.services.overlay_service import build_config_payload, build_theme_bootstrap

APP_DIR = Path(BASE_DIR)


class Phase2AppearanceServiceTests(unittest.TestCase):
    def test_1_overrides_validation_and_css_vars(self):
        norm = appearance_service.normalize_overrides({
            "textPrimary": "#ff2244",
            "textMuted": "#aa99bb",
            "accentPrimary": "#00ffcc",
            "panelBg": "#101820",
            "panelOpacity": 75,
            "borderColor": "#ffaa00",
            "borderWidth": 3,
            "borderStyle": "dashed",
            "glowIntensity": 60,
            "fontDisplay": "Space Grotesk, sans-serif",
            "fontScale": 1.15,
        })
        self.assertEqual(norm["textPrimary"], "#FF2244")
        css = appearance_service.overrides_to_css_vars(norm)
        self.assertEqual(css["--override-text-primary"], "#FF2244")
        self.assertEqual(css["--override-text-muted"], "#AA99BB")
        self.assertEqual(css["--override-panel-bg"], "rgba(16, 24, 32, 0.75)")
        self.assertEqual(css["--override-border-width"], "3px")
        self.assertEqual(css["--override-border-style"], "dashed")
        self.assertIn("rgba(0, 255, 204", css["--override-glow"])
        self.assertEqual(css["--override-font-scale"], "1.15")

    def test_2_overrides_reject_invalid_or_unsafe_values(self):
        with self.assertRaises(ValueError):
            appearance_service.normalize_overrides({"textPrimary": "red"})
        with self.assertRaises(ValueError):
            appearance_service.normalize_overrides({"panelOpacity": 150})
        with self.assertRaises(ValueError):
            appearance_service.normalize_overrides({"fontScale": 3.0})
        with self.assertRaises(ValueError):
            appearance_service.normalize_overrides({"fontBody": "Inter; background:url(evil)"})
        with self.assertRaises(ValueError):
            appearance_service.normalize_overrides({"unknownKey": "#112233"})

    def test_3_sdk_and_overlay_contracts_present(self):
        for rel in ("common/oss-appearance.js", "common/oss-sdk.css", "common/oss-sdk.js"):
            self.assertTrue((APP_DIR / rel).exists(), f"Falta {rel}")

        sdk_css = (APP_DIR / "common/oss-sdk.css").read_text(encoding="utf-8")
        for imp in ("fonts.css", "styles.css", "generated/archetypes.css", "generated/shapes.css", "themes.css", "components.css", "oss-skin.css"):
            self.assertIn(imp, sdk_css)

        sdk_js = (APP_DIR / "common/oss-sdk.js").read_text(encoding="utf-8")
        self.assertIn("window.OSSScene", sdk_js)
        self.assertIn("window.OSSWidget", sdk_js)

        ov_js = (APP_DIR / "common/overlay.js").read_text(encoding="utf-8")
        self.assertIn("appearance_change", ov_js)
        self.assertIn("enablePreviewBridge", ov_js)
        self.assertIn("OSSAppearance.applyOverrides", ov_js)

    def test_4_scenes_have_no_hardcoded_slate_text_hex_in_inline_styles(self):
        forbidden_inline = re.compile(r"(?<![-\w])color\s*:\s*#(f8fafc|f1f5f9|e2e8f0|94a3b8|cbd5e1|64748b|8a7568)\b", re.I)
        offenders = []
        for html_path in sorted((APP_DIR / "streamthemes").glob("*/overlays/**/index.html")):
            html = html_path.read_text(encoding="utf-8")
            self.assertIn("common/oss-appearance.js", html, f"{html_path}: no carga oss-appearance.js")
            for m in forbidden_inline.finditer(html):
                offenders.append(f"{html_path.relative_to(APP_DIR)}: {m.group(0)}")
        self.assertEqual([], offenders, f"Colores de texto fijos restantes en escenas: {offenders}")


class Phase2AppearanceRoutesTests(AioHTTPTestCase):
    async def get_application(self):
        self._tmp = tempfile.TemporaryDirectory()
        tmp_path = Path(self._tmp.name)
        self._orig_themes_state = theme_manager.THEMES_STATE_FILE
        self._orig_app_state = appearance_service.APPEARANCE_STATE_FILE
        if self._orig_themes_state.exists():
            (tmp_path / "themes_state.json").write_text(
                self._orig_themes_state.read_text(encoding="utf-8"), encoding="utf-8"
            )
        self._p1 = patch.object(theme_manager, "THEMES_STATE_FILE", tmp_path / "themes_state.json")
        self._p2 = patch.object(appearance_service, "APPEARANCE_STATE_FILE", tmp_path / "appearance_state.json")
        self._p3 = patch("server.services.overlay_service.write_config_js", lambda *a, **kw: None)
        self._p1.start()
        self._p2.start()
        self._p3.start()
        self.headers = {"X-Local-Token": LOCAL_AUTH_TOKEN}
        return create_app()

    async def tearDownAsync(self):
        self._p3.stop()
        self._p2.stop()
        self._p1.stop()
        self._tmp.cleanup()
        await super().tearDownAsync()

    @unittest_run_loop
    async def test_target_overrides_individual_reset_and_sync(self):
        # 1. Asignar Tema + Forma + 2 Overrides independientes a una escena
        r = await self.client.post(
            "/api/appearance/target",
            json={
                "targetId": "scene:oss_chatting",
                "inheritGlobal": False,
                "theme": "latte_caramel",
                "shape": "cozy_polaroid",
                "overrides": {
                    "textPrimary": "#FF1122",
                    "accentPrimary": "#00DDAA",
                },
            },
            headers=self.headers,
        )
        self.assertEqual(r.status, 200)
        body = await r.json()
        eff = body["effective"]
        self.assertEqual(eff["theme"], "latte_caramel")
        self.assertEqual(eff["shape"], "cozy_polaroid")
        # Arquetipo sale de la forma Polaroid (cozy)
        self.assertEqual(eff["archetype"], "cozy")
        self.assertEqual(eff["overrides"]["textPrimary"], "#FF1122")
        self.assertEqual(eff["overrides"]["accentPrimary"], "#00DDAA")
        self.assertEqual(eff["cssVars"]["--override-text-primary"], "#FF1122")

        # 2. Verificar sincronización con themes_state.json y bootstrap
        t_state = theme_manager.load_theme_state()
        self.assertEqual(t_state["overlayThemes"]["oss_chatting"], "latte_caramel")
        self.assertEqual(t_state["overlayShapes"]["oss_chatting"], "cozy_polaroid")
        boot = build_theme_bootstrap()
        self.assertEqual(
            boot["appearanceState"]["targets"]["scene:oss_chatting"]["overrides"]["textPrimary"],
            "#FF1122",
        )
        cfg_payload = build_config_payload({})
        self.assertIn("appearanceState", cfg_payload)

        # 3. Reset individual (`↺`) SOLO de textPrimary conserva accentPrimary, Tema y Forma
        r2 = await self.client.post(
            "/api/appearance/reset-override",
            json={"targetId": "scene:oss_chatting", "key": "textPrimary"},
            headers=self.headers,
        )
        self.assertEqual(r2.status, 200)
        eff2 = (await r2.json())["effective"]
        self.assertNotIn("textPrimary", eff2["overrides"])
        self.assertEqual(eff2["overrides"]["accentPrimary"], "#00DDAA")
        self.assertEqual(eff2["theme"], "latte_caramel")
        self.assertEqual(eff2["shape"], "cozy_polaroid")

        # 4. Reset completo de la escena restaura su tema de fábrica y limpia overrides
        r3 = await self.client.post(
            "/api/appearance/reset-target",
            json={"targetId": "scene:oss_chatting"},
            headers=self.headers,
        )
        self.assertEqual(r3.status, 200)
        eff3 = (await r3.json())["effective"]
        self.assertEqual(eff3["overrides"], {})
        self.assertEqual(eff3["shape"], "original")
        self.assertTrue(eff3["inheritGlobal"])

    @unittest_run_loop
    async def test_global_inheritance_and_minimal_ghost_widget(self):
        # Activar apariencia global con override de acento
        rg = await self.client.post(
            "/api/appearance/global",
            json={
                "enabled": True,
                "pack": "Gamer_Pro_Pack",
                "theme": "cyber_glitch",
                "shape": "gamer_mecha",
                "overrides": {"accentPrimary": "#FFEE00"},
            },
            headers=self.headers,
        )
        self.assertEqual(rg.status, 200)

        # Un widget que hereda recibe el tema global + override global, y puede elegir minimal_ghost + texto propio
        rw = await self.client.post(
            "/api/appearance/target",
            json={
                "targetId": "widget:timer",
                "inheritGlobal": True,
                "shape": "minimal_ghost",
                "overrides": {"textPrimary": "#FF0033"},
            },
            headers=self.headers,
        )
        self.assertEqual(rw.status, 200)
        eff_w = (await rw.json())["effective"]
        self.assertEqual(eff_w["theme"], "cyber_glitch")
        self.assertEqual(eff_w["shape"], "minimal_ghost")
        self.assertEqual(eff_w["archetype"], "minimal")
        self.assertEqual(eff_w["overrides"]["accentPrimary"], "#FFEE00")
        self.assertEqual(eff_w["overrides"]["textPrimary"], "#FF0033")


if __name__ == "__main__":
    unittest.main()

