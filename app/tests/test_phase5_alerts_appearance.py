"""Tests de contrato e integración para la Fase 5:
Refactor limpio de Alertas (`alert:card`, `alert:banner`) y `AlertsStudio`
bajo la cascada unificada `Tema × Forma × Overrides` (`OSSAppearance`).
"""

import json
import unittest
from pathlib import Path

from aiohttp.test_utils import AioHTTPTestCase
from server.app import create_app, LOCAL_AUTH_TOKEN
from server.config import BASE_DIR
from server.services.alerts_service import format_alert_event, load_alerts_config, save_alerts_config

APP = Path(BASE_DIR)


class TestPhase5AlertsStaticContracts(unittest.TestCase):
    def test_1_alerts_service_has_no_chat_contamination_or_forced_hex_defaults(self):
        src = (APP / "server" / "services" / "alerts_service.py").read_text(encoding="utf-8")
        self.assertNotIn("widgets/chat/config.json", src)
        self.assertNotIn('"chat" / "config.json"', src)
        # Por defecto (sin customEventColors), format_alert_event no fuerza #57D6C4 ni #FFFFFF
        ev = format_alert_event("follow", {"user": "StreamFan"})
        self.assertIsNotNone(ev)
        self.assertFalse(ev["customEventColors"])
        self.assertEqual(ev["bannerBorderColor"], "")
        self.assertEqual(ev["bannerTextColor"], "")
        self.assertEqual(ev["bannerFontFamily"], "")

    def test_2_alert_shapes_resolves_shape_first_archetype_and_per_target_overrides(self):
        js = (APP / "alerts" / "js" / "overlay" / "02b-alert-shapes.js").read_text(encoding="utf-8")
        self.assertIn("OSSSkin.apply(active || null, undefined, activeShape || null)", js)
        self.assertIn("OSSAppearance.resolveEffective('alert:' + t)", js)
        self.assertIn("OSSAppearance.applyOverrides(overrides[type] || {})", js)
        self.assertIn("effShape === 'original'", js)

    def test_3_ws_client_listens_to_appearance_change_and_preview_bridge(self):
        js = (APP / "alerts" / "js" / "overlay" / "04-ws-client.js").read_text(encoding="utf-8")
        self.assertIn("data.type === 'appearance_change'", js)
        self.assertIn("OSSAppearance.handleAppearanceEvent", js)
        self.assertIn("OSSAppearance.enablePreviewBridge", js)

    def test_4_alerts_css_uses_oss_tokens_without_important_wars(self):
        themes_css = (APP / "alerts" / "css" / "alerts-themes.css").read_text(encoding="utf-8")
        tail_themes = themes_css.split("Cascada unificada Tema x Forma x Overrides")[-1]
        self.assertIn("var(--oss-panel-bg)", tail_themes)
        self.assertIn("var(--oss-text-primary)", tail_themes)
        self.assertIn("var(--oss-accent-primary)", tail_themes)
        self.assertIn('body[data-oss-override="true"] #banner-alert-root', tail_themes)
        self.assertNotIn("!important", tail_themes)

        widget_css = (APP / "alerts" / "css" / "alerts-widget.css").read_text(encoding="utf-8")
        tail_widget = widget_css.split("Cascada unificada Tema x Forma x Overrides")[-1]
        self.assertIn("var(--oss-panel-bg)", tail_widget)
        self.assertIn("var(--oss-text-primary)", tail_widget)
        self.assertIn('body[data-theme-shape="minimal_ghost"] .alert-corner-tr', tail_widget)
        self.assertNotIn("!important", tail_widget)

    def test_5_legacy_9_theme_gallery_and_chat_link_retired_from_studio_ui(self):
        dom_js = (APP / "alerts" / "js" / "alerts-studio" / "02a-layout-dom.js").read_text(encoding="utf-8")
        state_js = (APP / "alerts" / "js" / "alerts-studio" / "01-state-data.js").read_text(encoding="utf-8")
        donations_js = (APP / "alerts" / "js" / "alerts-studio" / "05-donations.js").read_text(encoding="utf-8")
        self.assertNotIn("btn-chat-link", dom_js)
        self.assertNotIn("themes-preset-gallery", dom_js)
        self.assertNotIn("BASE_STYLES", state_js)
        self.assertNotIn("toggleChatLink", donations_js)
        self.assertIn("cfg-custom-event-colors", dom_js)


class TestPhase5AlertsIntegration(AioHTTPTestCase):
    def setUp(self):
        super().setUp()
        self._backups = {}
        for name in ("alerts_config.json", "themes_state.json", "appearance_state.json"):
            p = APP / name
            self._backups[name] = p.read_bytes() if p.exists() else None

    def tearDown(self):
        for name, raw in self._backups.items():
            p = APP / name
            if raw is None:
                if p.exists():
                    p.unlink()
            else:
                p.write_bytes(raw)
        super().tearDown()

    async def get_application(self):
        return create_app()

    def _headers(self):
        return {
            "X-Local-Token": LOCAL_AUTH_TOKEN,
            "Origin": "http://localhost:8080",
        }

    async def test_alert_card_and_banner_independent_appearance_and_event_override(self):
        # 1. Asignar apariencia independiente a alert:card y alert:banner
        r_card = await self.client.post(
            "/api/appearance/target",
            json={
                "targetId": "alert:card",
                "inheritGlobal": False,
                "theme": "maker",
                "shape": "minimal_ghost",
                "overrides": {"textPrimary": "#FF2244"},
            },
            headers=self._headers(),
        )
        self.assertEqual(r_card.status, 200)

        r_banner = await self.client.post(
            "/api/appearance/target",
            json={
                "targetId": "alert:banner",
                "inheritGlobal": False,
                "theme": "latte_caramel",
                "shape": "cozy_polaroid",
                "overrides": {"textPrimary": "#22FF88", "accentPrimary": "#FFB800"},
            },
            headers=self._headers(),
        )
        self.assertEqual(r_banner.status, 200)

        # 2. Verificar que /api/alerts/config publica ambos targets con sus overrides
        cfg_resp = await self.client.get("/api/alerts/config")
        self.assertEqual(cfg_resp.status, 200)
        cfg_data = await cfg_resp.json()
        targets = cfg_data["appearanceState"]["targets"]
        self.assertEqual(targets["alert:card"]["shape"], "minimal_ghost")
        self.assertEqual(targets["alert:card"]["overrides"]["textPrimary"], "#FF2244")
        self.assertEqual(targets["alert:banner"]["theme"], "latte_caramel")
        self.assertEqual(targets["alert:banner"]["shape"], "cozy_polaroid")
        self.assertEqual(targets["alert:banner"]["overrides"]["textPrimary"], "#22FF88")

        # 3. Verificar override opcional por disparador (customEventColors)
        alerts_cfg = load_alerts_config()
        alerts_cfg["raid"]["customEventColors"] = True
        alerts_cfg["raid"]["bannerBorderColor"] = "#FFAA00"
        alerts_cfg["raid"]["bannerTextColor"] = "#FFF4CC"
        save_alerts_config(alerts_cfg)

        ev_raid = format_alert_event("raid", {"user": "RaiderBoss", "viewers": 42})
        self.assertTrue(ev_raid["customEventColors"])
        self.assertEqual(ev_raid["bannerBorderColor"], "#FFAA00")
        self.assertEqual(ev_raid["bannerTextColor"], "#FFF4CC")


if __name__ == "__main__":
    unittest.main()
