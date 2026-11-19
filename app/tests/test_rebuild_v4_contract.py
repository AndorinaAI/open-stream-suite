#!/usr/bin/env python3
"""Contrato v4 (rebuild desde cero): ejes separados, packs datos, sin !important."""
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
APP = ROOT / "app"
sys.path.insert(0, str(APP))
from server.services import theme_engine as te  # noqa: E402

SHAPES = APP / "common" / "generated" / "shapes.css"
TOK = SHAPES.parent.parent / "oss-tokens.css"


class TestRebuildV4(unittest.TestCase):
    def test_1_formas_sin_color(self):
        css = SHAPES.read_text(encoding="utf-8")
        self.assertIsNone(re.search(r"--shape-[a-z-]*(bg|color|accent|surface|glow|shadow)[a-z-]*\s*:", css),
                          "la forma no debe aportar color")

    def test_2_shapes_sin_important_ni_piel_de_componente(self):
        css = SHAPES.read_text(encoding="utf-8")
        self.assertNotIn("!important", css)
        self.assertNotIn("data-oss-panel", css)
        self.assertNotIn(".camera-frame", css)

    def test_3_cascada_color_solo_tema(self):
        css = TOK.read_text(encoding="utf-8")
        # el eje color no debe leer tokens de forma
        for axis in ("--oss-border-color:", "--oss-panel-bg-raw:", "--oss-accent-primary:"):
            line = css.split(axis, 1)[1].split(";", 1)[0]
            self.assertNotIn("--shape-", line, f"{axis} lee color de la forma")
            self.assertIn("--theme-", line, f"{axis} no lee el tema")

    def test_4_packs_fuente_sin_piel_de_componente(self):
        for p in (APP / "streamthemes").glob("*/shapes.css"):
            css = p.read_text(encoding="utf-8")
            for sel, body in te._css_blocks(css):
                self.assertFalse(te._is_component_skin(sel, body),
                                 f"{p.parent.name}: piel de componente en pack")

    def test_5_generador_normaliza_clip(self):
        for poly in re.findall(r"--shape-panel-clip: (polygon\([^;]*\));", SHAPES.read_text(encoding="utf-8")):
            self.assertEqual(poly.count(",") + 1, te.CLIP_VERTEX_COUNT)

    def test_6_desplegable_no_se_reconstruye_enfocado(self):
        js = (APP / "common" / "widget-overrides.js").read_text(encoding="utf-8")
        self.assertIn("ae.tagName === 'SELECT'", js)


if __name__ == "__main__":
    unittest.main()
