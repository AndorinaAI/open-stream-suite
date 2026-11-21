#!/usr/bin/env python3
"""Tests de Contrato y API — Fase 5 v5: Sistema de Alertas, Card vs Banner y Triggers."""
import json
import sys
import unittest
from pathlib import Path

from aiohttp.test_utils import AioHTTPTestCase

APP = Path(__file__).resolve().parents[1]
if str(APP) not in sys.path:
    sys.path.insert(0, str(APP))

from server.app import create_app  # noqa: E402
from server.config import LOCAL_AUTH_TOKEN  # noqa: E402
from server.routes.alerts_routes import format_alert_event  # noqa: E402
from server.services import alerts_service, design_service  # noqa: E402


class TestAlertsV5Static(unittest.TestCase):
    def test_1_alerts_overlay_uses_v5_core_and_no_legacy(self):
        html_src = (APP / "alerts" / "index.html").read_text(encoding="utf-8")
        self.assertIn("/core/oss-core.css", html_src)
        self.assertIn("./alerts.css", html_src)
        self.assertIn("./alerts-runtime.js", html_src)
        for bad in ("AlertShapes", "03-alert-queue.js", "04-ws-client.js", "common/themes.css", "oss-skin"):
            self.assertNotIn(bad, html_src)


class TestAlertsV5API(AioHTTPTestCase):
    def setUp(self):
        super().setUp()
        self._al_bak = (
            alerts_service.ALERTS_CONFIG_FILE.read_bytes()
            if alerts_service.ALERTS_CONFIG_FILE.exists()
            else None
        )
        self._st_bak = (
            design_service.DESIGN_STATE_FILE.read_bytes()
            if design_service.DESIGN_STATE_FILE.exists()
            else None
        )

    def tearDown(self):
        if self._al_bak is None:
            alerts_service.ALERTS_CONFIG_FILE.unlink(missing_ok=True)
        else:
            alerts_service.ALERTS_CONFIG_FILE.write_bytes(self._al_bak)
        if self._st_bak is None:
            design_service.DESIGN_STATE_FILE.unlink(missing_ok=True)
        else:
            design_service.DESIGN_STATE_FILE.write_bytes(self._st_bak)
        super().tearDown()

    async def get_application(self):
        return create_app()

    def _headers(self):
        return {
            "X-Local-Token": LOCAL_AUTH_TOKEN,
            "Origin": "http://localhost:8080",
        }

    def test_1_format_alert_event_contracts_for_labase(self):
        ev_follow = format_alert_event("follow", {"user": "Ana"}, force=True)
        self.assertIsNotNone(ev_follow)
        self.assertEqual("follow", ev_follow["type"])
        self.assertIn("Ana", ev_follow["subtitle"])

        ev_sub = format_alert_event("sub_prime", {"user": "Luis"}, force=True)
        self.assertEqual("sub_prime", ev_sub["type"])
        self.assertEqual("card", ev_sub["layout"])

        ev_don = format_alert_event("donation", {"user": "Carlos", "amount": "12 EUR", "message": "Ánimo!", "platform": "kofi"}, force=True)
        self.assertEqual("donation", ev_don["type"])
        self.assertIn("12 EUR", ev_don["title"])

    async def test_2_config_and_test_endpoints_and_card_banner_independence(self):
        r_get = await self.client.get("/api/alerts/config")
        self.assertEqual(200, r_get.status)
        d_get = await r_get.json()
        self.assertIn("follow", d_get["alerts"])
        self.assertIn("donation", d_get["alerts"])

        r_bad = await self.client.post("/api/alerts/config", headers=self._headers(), data="{invalid")
        self.assertEqual(400, r_bad.status)

        r_test = await self.client.post(
            "/api/alerts/test",
            headers=self._headers(),
            json={"alertType": "raid", "eventData": {"user": "Raider", "viewers": 35}},
        )
        self.assertEqual(200, r_test.status)
        d_test = await r_test.json()
        self.assertEqual("raid", d_test["payload"]["type"])

        # Card y Banner independientes en design_service
        r_c = await self.client.post(
            "/api/design/target/alert:card",
            headers=self._headers(),
            json={"inherit": False, "theme": "neon_streamer", "shape": "maker_circuit_pcb"},
        )
        r_b = await self.client.post(
            "/api/design/target/alert:banner",
            headers=self._headers(),
            json={"inherit": False, "theme": "matcha_bamboo", "shape": "cozy_polaroid"},
        )
        self.assertEqual(200, r_c.status)
        self.assertEqual(200, r_b.status)
        eff = (await (await self.client.get("/api/design/state")).json())["effective"]
        self.assertEqual("maker_circuit_pcb", eff["alert:card"]["shape"])
        self.assertEqual("cozy_polaroid", eff["alert:banner"]["shape"])


if __name__ == "__main__":
    unittest.main()
