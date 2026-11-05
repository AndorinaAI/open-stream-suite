#!/usr/bin/env python3
"""Tests de Contrato — Fase 4: Refactor Limpio de los 5 Widgets (`timer`, `goal`, `ticker`, `shoutout`, `promo`)."""

import json
import re
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from aiohttp.test_utils import AioHTTPTestCase
from aiohttp import web

from server.config import BASE_DIR, LOCAL_AUTH_TOKEN
from server.routes.widgets_routes import register_widgets_routes
import server.services.widgets_service as WS

APP = Path(BASE_DIR)


def _strip_js_comments(src: str) -> str:
    no_block = re.sub(r"/\*.*?\*/", "", src, flags=re.S)
    return re.sub(r"//[^\n]*", "", no_block)


class TestPhase4BootstrapAndWidgetThemeContract(unittest.TestCase):
    def test_1_theme_bootstrap_uses_oss_theme_id_and_appearance_state(self):
        boot = (APP / "common/theme-bootstrap.js").read_text(encoding="utf-8")
        self.assertIn("window.OSSTheme.id", boot)
        self.assertIn("OSSAppearance.setState", boot)
        self.assertIn("OSSAppearance.resolveEffective", boot)
        self.assertIn("OSSAppearance.applyOverrides", boot)

    def test_2_widget_theme_supports_shape_first_skin_and_appearance_events(self):
        wt = (APP / "common/widget-theme.js").read_text(encoding="utf-8")
        self.assertIn("window.OSSSkin.apply(active || null, undefined, activeShape || null)", wt)
        self.assertIn("type === 'appearance_change'", wt)
        self.assertIn("OSSAppearance.enablePreviewBridge", wt)

    def test_3_minimal_ghost_compiles_transparent_shape_tokens(self):
        shapes_css = (APP / "common/generated/shapes.css").read_text(encoding="utf-8")
        self.assertIn('body[data-theme-shape="minimal_ghost"]', shapes_css)
        self.assertIn("--shape-surface-bg: transparent;", shapes_css)
        self.assertIn("--shape-border-width: 0px;", shapes_css)


class TestPhase4WidgetsCleanCascadeContract(unittest.TestCase):
    def test_1_all_five_widget_renderers_have_zero_important_and_unthemed_guard(self):
        targets = [
            APP / "widgets/timer/js/render.js",
            APP / "widgets/goal/js/render.js",
            APP / "widgets/ticker/js/render.js",
            APP / "widgets/shoutout/js/styles.js",
            APP / "widgets/promo/js/styles.js",
        ]
        guard = "body:not([data-theme]):not([data-theme-shape]):not([data-oss-override])"
        for path in targets:
            src = path.read_text(encoding="utf-8")
            clean = _strip_js_comments(src)
            self.assertNotIn("!important", clean, f"{path}: no debe inyectar !important")
            self.assertIn(guard, src, f"{path}: debe acotar los estilos base con {guard}")

    def test_2_goal_uses_real_track_fill_and_patterns_without_inline_colors(self):
        goal_js = (APP / "widgets/goal/js/render.js").read_text(encoding="utf-8")
        self.assertIn("goal-track", goal_js)
        self.assertIn("goal-fill", goal_js)
        self.assertIn("pattern-${escapeHtml(barPattern)}", goal_js)
        self.assertIn("bar-${escapeHtml(barHeight)}", goal_js)
        self.assertNotIn('style="color:', goal_js)
        self.assertNotIn("background: linear-gradient(90deg, ${gBarStart}", goal_js)
        self.assertNotIn("card.style.background =", goal_js)

    def test_3_shoutout_and_promo_do_not_stamp_inline_eyebrow_or_card_colors(self):
        for w in ("shoutout", "promo"):
            r_js = (APP / f"widgets/{w}/js/render.js").read_text(encoding="utf-8")
            s_js = (APP / f"widgets/{w}/js/styles.js").read_text(encoding="utf-8")
            n_js = (APP / f"widgets/{w}/js/network.js").read_text(encoding="utf-8")
            self.assertNotIn("eyebrow.style.color =", r_js)
            self.assertNotIn("inherit_chat_styles", r_js)
            self.assertNotIn("card.style.background =", s_js)
            self.assertIn("appearance_change", n_js)

    def test_4_all_six_widgets_handle_appearance_change_in_ws(self):
        for w in ("chat", "timer", "goal", "ticker", "shoutout", "promo"):
            n_js = (APP / f"widgets/{w}/js/network.js").read_text(encoding="utf-8")
            self.assertIn("appearance_change", n_js, f"{w}: network.js no escucha appearance_change")


class TestPhase4PromoShoutoutIndependentPersistence(AioHTTPTestCase):
    async def get_application(self):
        self.tmp = tempfile.TemporaryDirectory()
        tmp_path = Path(self.tmp.name)
        widgets_dir = tmp_path / "widgets"
        (widgets_dir / "promo").mkdir(parents=True)
        (widgets_dir / "shoutout").mkdir(parents=True)
        promo_cfg_path = widgets_dir / "promo" / "config.json"
        shoutout_cfg_path = widgets_dir / "shoutout" / "config.json"
        promo_cfg_path.write_text(json.dumps({"title": "Promo Inicial", "duration": 8000}), encoding="utf-8")
        shoutout_cfg_path.write_text(json.dumps({"title": "Shoutout Inicial", "duration": 6000}), encoding="utf-8")

        mapping = {
            "promo": promo_cfg_path,
            "shoutout": shoutout_cfg_path,
        }
        self._patches = [
            patch.object(WS, "WIDGETS_DIR", widgets_dir),
            patch.object(WS, "WIDGETS_CONFIG_FILE", tmp_path / "widgets_config.json"),
            patch.object(WS, "WIDGET_CONFIG_MAPPING", mapping),
        ]
        for p in self._patches:
            p.start()

        app = web.Application()
        register_widgets_routes(app)
        return app

    async def tearDownAsync(self):
        for p in reversed(self._patches):
            p.stop()
        self.tmp.cleanup()
        await super().tearDownAsync()

    async def test_saving_shoutout_does_not_overwrite_promo_and_vice_versa(self):
        headers = {"X-Local-Token": LOCAL_AUTH_TOKEN}

        resp1 = await self.client.post(
            "/api/widgets/shoutout/config",
            json={"config": {"title": "Solo Shoutout", "duration": 9500}},
            headers=headers,
        )
        self.assertEqual(resp1.status, 200)
        body1 = await resp1.json()
        self.assertEqual(body1["widget"], "shoutout")

        resp_promo = await self.client.get("/api/widgets/promo/config")
        self.assertEqual(resp_promo.status, 200)
        self.assertEqual((await resp_promo.json())["config"]["title"], "Promo Inicial")

        resp2 = await self.client.post(
            "/api/widgets/promo/config",
            json={"config": {"title": "Solo Promo QR", "duration": 12000}},
            headers=headers,
        )
        self.assertEqual(resp2.status, 200)

        resp_so = await self.client.get("/api/widgets/shoutout/config")
        self.assertEqual((await resp_so.json())["config"]["title"], "Solo Shoutout")
        resp_pr = await self.client.get("/api/widgets/promo/config")
        self.assertEqual((await resp_pr.json())["config"]["title"], "Solo Promo QR")


if __name__ == "__main__":
    unittest.main()

