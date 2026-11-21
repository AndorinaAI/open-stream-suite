#!/usr/bin/env python3
"""Tests de Contrato y API — Fase 4 v5: 6 Widgets Reconstruidos desde 0."""
import json
import re
import sys
import unittest
from pathlib import Path

from aiohttp.test_utils import AioHTTPTestCase

APP = Path(__file__).resolve().parents[1]
if str(APP) not in sys.path:
    sys.path.insert(0, str(APP))

from server.app import create_app  # noqa: E402
from server.config import LOCAL_AUTH_TOKEN, WIDGET_CONFIG_MAPPING  # noqa: E402


WIDGET_IDS = ("chat", "timer", "goal", "ticker", "shoutout", "promo")
LEGACY_WIDGET_NEEDLES = (
    "/common/themes.css",
    "/common/oss-skin",
    "/common/oss-shape",
    "/common/oss-appearance",
    "/common/widget-theme.js",
    "/common/widget-style-bridge.js",
    "/common/theme-bootstrap.js",
    "/common/widget-overrides.js",
)


class TestWidgetsV5Static(unittest.TestCase):
    def test_1_all_6_widgets_have_clean_v5_files_and_no_double_surfaces(self):
        for wid in WIDGET_IDS:
            wdir = APP / "widgets" / wid
            for fname in ("index.html", "widget.css", "widget.js", "panel.js"):
                self.assertTrue((wdir / fname).is_file(), f"Falta {wid}/{fname}")

            html_src = (wdir / "index.html").read_text(encoding="utf-8")
            self.assertIn("/core/oss-core.css", html_src)
            self.assertIn("./widget.css", html_src)
            self.assertIn("./widget.js", html_src)
            for bad in LEGACY_WIDGET_NEEDLES:
                self.assertNotIn(bad, html_src, f"{wid}/index.html referencia legacy {bad}")

            # Verificar que como mucho hay 1 surface/bar raiz (sin dobles cajas)
            surfaces = len(re.findall(r"data-oss-(?:surface|bar)\b", html_src))
            self.assertEqual(1, surfaces, f"{wid}/index.html debe tener exactamente 1 superficie raíz, tiene {surfaces}")

            css_src = (wdir / "widget.css").read_text(encoding="utf-8")
            self.assertIn("@layer widget", css_src)
            self.assertNotIn("!important", css_src)


class TestWidgetsV5API(AioHTTPTestCase):
    def setUp(self):
        super().setUp()
        self._cfg_backups = {
            k: (p.read_bytes() if p.exists() else None)
            for k, p in WIDGET_CONFIG_MAPPING.items()
        }

    def tearDown(self):
        for k, raw in self._cfg_backups.items():
            p = WIDGET_CONFIG_MAPPING[k]
            if raw is None:
                p.unlink(missing_ok=True)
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

    async def test_1_widgets_config_and_bot_timers_roundtrip(self):
        r_all = await self.client.get("/api/widgets/config")
        self.assertEqual(200, r_all.status)
        d_all = await r_all.json()
        self.assertIn("designState", d_all)

        # Verificar botTimers para compatibilidad con bot_timers_service.py
        r_chat = await self.client.get("/api/widgets/chat/config")
        self.assertEqual(200, r_chat.status)
        chat_cfg = (await r_chat.json())["config"]
        chat_cfg["botTimers"] = [
            {
                "id": "bt_test",
                "name": "Discord",
                "enabled": True,
                "intervalMinutes": 10,
                "minChatLines": 2,
                "message": "Hola desde v5!",
            }
        ]
        r_save = await self.client.post(
            "/api/widgets/chat/config",
            headers=self._headers(),
            json={"config": chat_cfg},
        )
        self.assertEqual(200, r_save.status)

        r_chat2 = await self.client.get("/api/widgets/chat/config")
        self.assertEqual("Hola desde v5!", (await r_chat2.json())["config"]["botTimers"][0]["message"])

    async def test_2_widget_actions_for_all_6_widgets(self):
        cases = [
            ("timer", "start", {"seconds": 120}),
            ("ticker", "flash_news", {"message": "Flash v5", "duration": 5}),
            ("chat", "simulate", {"user": "Tester", "message": "Mensaje OK"}),
            ("shoutout", "promote", {"type": "shoutout", "streamer": "andorina", "duration": 5000}),
            ("promo", "promote", {"type": "product", "title": "Promo v5", "link": "https://twitch.tv", "duration": 5000}),
        ]
        for wid, act, params in cases:
            r = await self.client.post(
                "/api/widgets/action",
                headers=self._headers(),
                json={"widget": wid, "action": act, "params": params},
            )
            self.assertEqual(200, r.status, f"Action {wid}/{act} falló: {await r.text()}")


if __name__ == "__main__":
    unittest.main()
