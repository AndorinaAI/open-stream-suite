#!/usr/bin/env python3
"""Tests de Contrato y API — Fase 1 v5: Motor Unificado de Diseño (Tema × Forma × Overrides)."""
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
from server.config import LOCAL_AUTH_TOKEN  # noqa: E402
from server.services import design_service  # noqa: E402


class TestDesignEngineV5Static(unittest.TestCase):
    def test_1_compilacion_estricta_cero_hex_cero_important_en_shapes(self):
        res = design_service.build_assets(strict=True)
        self.assertEqual([], res["problems"], f"Validación estricta falló: {res['problems']}")
        self.assertGreaterEqual(res["packs"], 4)
        self.assertGreaterEqual(res["themes"], 22)
        self.assertGreaterEqual(res["shapes"], 21)

        themes_css = (APP / "core" / "generated" / "themes.css").read_text(encoding="utf-8")
        shapes_css = (APP / "core" / "generated" / "shapes.css").read_text(encoding="utf-8")
        clean_themes = re.sub(r"/\*.*?\*/", "", themes_css, flags=re.S)
        clean_shapes = re.sub(r"/\*.*?\*/", "", shapes_css, flags=re.S)
        self.assertIn(':root[data-theme="pcb_classic"]', clean_themes)
        self.assertIn(':root[data-shape="maker_circuit_pcb"]', clean_shapes)
        self.assertNotIn("!important", clean_themes)
        self.assertNotIn("!important", clean_shapes)
        self.assertNotIn("*:not(", clean_shapes)

        # Ni shapes.css ni los archivos core usan !important
        for fname in ("reset.css", "design-tokens.css", "surface.css", "oss-core.css"):
            src = (APP / "core" / fname).read_text(encoding="utf-8")
            clean_src = re.sub(r"/\*.*?\*/", "", src, flags=re.S)
            self.assertNotIn("!important", clean_src, f"app/core/{fname} contiene !important")

    def test_2_cascada_ejes_independientes_en_design_tokens(self):
        tokens = (APP / "core" / "design-tokens.css").read_text(encoding="utf-8")
        # Color: Override > Tema (sin --sh- bloqueando colores)
        self.assertIn("--oss-surface-raw: var(--ov-surface,     var(--th-surface", tokens)
        self.assertIn("--oss-border:      var(--ov-border,      var(--th-border", tokens)
        self.assertIn("--oss-cam-raw:     var(--ov-cam-bg,      var(--ov-surface, var(--th-cam-bg", tokens)
        self.assertIn("--oss-cam-bg:      color-mix(in srgb, var(--oss-cam-raw) var(--oss-opacity), transparent);", tokens)
        self.assertNotIn("--sh-surface", tokens)
        self.assertNotIn("--sh-border-color", tokens)
        # Geometria: Override > Forma
        self.assertIn("--oss-radius:       var(--ov-radius,       var(--sh-radius", tokens)
        self.assertIn("--oss-clip:         var(--ov-clip,         var(--sh-clip", tokens)
        self.assertIn("--oss-border-style: var(--ov-border-style, var(--sh-border-style", tokens)


class TestDesignEngineV5API(AioHTTPTestCase):
    def setUp(self):
        super().setUp()
        self._state_backup = (
            design_service.DESIGN_STATE_FILE.read_bytes()
            if design_service.DESIGN_STATE_FILE.exists()
            else None
        )

    def tearDown(self):
        if self._state_backup is None:
            design_service.DESIGN_STATE_FILE.unlink(missing_ok=True)
        else:
            design_service.DESIGN_STATE_FILE.write_bytes(self._state_backup)
        super().tearDown()

    async def get_application(self):
        return create_app()

    def _headers(self):
        return {
            "X-Local-Token": LOCAL_AUTH_TOKEN,
            "Origin": "http://localhost:8080",
        }

    async def test_1_catalog_and_core_static_served(self):
        r_cat = await self.client.get("/api/design/catalog")
        self.assertEqual(200, r_cat.status)
        data = await r_cat.json()
        self.assertEqual("ok", data["status"])
        self.assertGreaterEqual(len(data["packs"]), 4)
        self.assertEqual(6, len(data["widgets"]))
        self.assertEqual(2, len(data["alerts"]))
        self.assertTrue(any(s["key"] == "oss_podcast" for s in data["scenes"]))

        for path in ("/core/oss-core.css", "/core/oss-runtime.js", "/core/test-harness.html"):
            r_static = await self.client.get(path)
            self.assertEqual(200, r_static.status, f"{path} debe servirse con HTTP 200")

    async def test_2_global_and_independent_target_overrides_with_persistence(self):
        # 1. Cambiar Global a PCB + tema neon_streamer
        r_glob = await self.client.post(
            "/api/design/global",
            headers=self._headers(),
            json={"theme": "neon_streamer", "shape": "maker_circuit_pcb", "overrides": {"opacity": 75}},
        )
        self.assertEqual(200, r_glob.status)
        d_glob = await r_glob.json()
        self.assertEqual("neon_streamer", d_glob["effective"]["global"]["theme"])
        self.assertEqual("maker_circuit_pcb", d_glob["effective"]["global"]["shape"])
        self.assertEqual(75, d_glob["effective"]["global"]["overrides"]["opacity"])
        # Widget heredado sigue al global
        self.assertTrue(d_glob["effective"]["widget:timer"]["inherit"])
        self.assertEqual("neon_streamer", d_glob["effective"]["widget:timer"]["theme"])

        # 2. Personalizar alert:card independiente sin contaminar alert:banner
        r_card = await self.client.post(
            "/api/design/target/alert:card",
            headers=self._headers(),
            json={
                "inherit": False,
                "theme": "pcb_classic",
                "shape": "maker_circuit_pcb",
                "overrides": {"surface": "#331144", "borderStyle": "dashed", "borderWidth": 3, "glowIntensity": 0},
            },
        )
        self.assertEqual(200, r_card.status)
        d_card = await r_card.json()
        eff_card = d_card["effective"]["alert:card"]
        eff_banner = d_card["effective"]["alert:banner"]
        self.assertFalse(eff_card["inherit"])
        self.assertEqual("pcb_classic", eff_card["theme"])
        self.assertEqual("#331144", eff_card["overrides"]["surface"])
        self.assertEqual("dashed", eff_card["overrides"]["borderStyle"])
        # Banner NO contaminado por Card
        self.assertTrue(eff_banner["inherit"])
        self.assertEqual("neon_streamer", eff_banner["theme"])
        self.assertNotIn("surface", eff_banner["overrides"])

        # 3. Reset target vuelve a herencia global limpia
        r_reset = await self.client.post("/api/design/target/alert:card/reset", headers=self._headers(), json={})
        self.assertEqual(200, r_reset.status)
        d_reset = await r_reset.json()
        self.assertTrue(d_reset["effective"]["alert:card"]["inherit"])
        self.assertEqual("neon_streamer", d_reset["effective"]["alert:card"]["theme"])

        # 4. Personalizar target y luego volver a inherit=True NO debe filtrar el tema custom previo
        r_cust = await self.client.post(
            "/api/design/target/widget:goal",
            headers=self._headers(),
            json={"inherit": False, "theme": "cyberpunk", "shape": "gamer_hex_shield"},
        )
        self.assertEqual(200, r_cust.status)
        self.assertEqual("cyberpunk", (await r_cust.json())["effective"]["widget:goal"]["theme"])

        r_inh = await self.client.post(
            "/api/design/target/widget:goal",
            headers=self._headers(),
            json={"inherit": True},
        )
        self.assertEqual(200, r_inh.status)
        eff_goal = (await r_inh.json())["effective"]["widget:goal"]
        self.assertTrue(eff_goal["inherit"])
        self.assertEqual("neon_streamer", eff_goal["theme"])
        self.assertEqual("maker_circuit_pcb", eff_goal["shape"])


if __name__ == "__main__":
    unittest.main()
