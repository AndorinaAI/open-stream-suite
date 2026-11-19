#!/usr/bin/env python3
"""Contrato de Fase 1: Motor unificado `oss-tokens.css` y cascada `Tema × Forma × Overrides`."""
import json
import re
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
APP = ROOT / "app"
if str(APP) not in sys.path:
    sys.path.insert(0, str(APP))

from server.services import overlay_service, theme_engine, theme_manager, theme_render  # noqa: E402


class TestPhase1TokensCascade(unittest.TestCase):
    def setUp(self):
        self.tokens_css = (APP / "common" / "oss-tokens.css").read_text(encoding="utf-8")
        self.styles_css = (APP / "common" / "styles.css").read_text(encoding="utf-8")
        self.skin_js = (APP / "common" / "oss-skin.js").read_text(encoding="utf-8")
        self.shapes_css = (APP / "common" / "generated" / "shapes.css").read_text(encoding="utf-8")

    def test_1_oss_tokens_existe_y_se_importa_en_styles(self):
        self.assertIn("@import url('./oss-tokens.css');", self.styles_css)
        for tok in (
            "--oss-bg-canvas:",
            "--oss-panel-bg:",
            "--oss-text-primary:",
            "--oss-text-muted:",
            "--oss-accent-primary:",
            "--oss-accent-secondary:",
            "--oss-border-color:",
            "--oss-border-width:",
            "--oss-glow:",
            "--oss-font-display:",
            "--oss-font-body:",
            "--oss-font-scale:",
        ):
            self.assertIn(tok, self.tokens_css, f"Falta el token {tok} en oss-tokens.css")

    def test_2_cascada_sin_referencias_circulares_a_color(self):
        """Las definiciones `--oss-*` leen `--override-* > --shape-* > --theme-*`, nunca `--color-*`."""
        first_block = self.tokens_css.split("PUENTE DE COMPATIBILIDAD")[0]
        self.assertNotIn("var(--color-", first_block,
                         "Referencia circular detectada entre --oss-* y --color-*")
        self.assertIn("var(--override-text-primary", first_block)
        self.assertNotIn("var(--shape-text-primary", first_block)
        self.assertIn("var(--theme-text-light", first_block)
        self.assertIn("var(--theme-text-light", first_block)
        # Puente de compatibilidad con especificidad (0,2,1)
        self.assertIn("body[data-theme][data-theme]", self.tokens_css)
        self.assertRegex(self.tokens_css, r"--color-text-light:\s*var\(--oss-text-primary\);")

    def test_3_theme_render_emite_capa_1a_y_roundtrip_limpio(self):
        meta = {
            "id": "demo_p1",
            "colors": {
                "bgDark": "#111218",
                "textLight": "#FAFAFA",
                "accentCyan": "#00E5FF",
                "accentOrange": "#FF6D00",
                "panelBg": "rgba(20, 22, 30, 0.88)",
                "textDim": "#90A4AE",
            },
        }
        spec = theme_render.spec_from_meta(meta)
        css = theme_render.render_theme_css(spec)
        self.assertIn("--theme-bg-dark: #111218;", css)
        self.assertIn("--theme-text-light: #FAFAFA;", css)
        self.assertIn("--theme-accent-cyan: #00E5FF;", css)
        self.assertIn("--theme-panel-bg: rgba(20, 22, 30, 0.88);", css)
        parsed_tokens, _ = theme_render.tokens_from_css(css, "demo_p1")
        self.assertNotIn("--theme-bg-dark", parsed_tokens,
                         "tokens_from_css no debe duplicar aliases derivados --theme-* en theme.json")

    def test_4_autocompilacion_de_theme_json_sin_style_css(self):
        """Un creador que solo deja `theme.json` ve su `style.css` y `themes.css` generados solos."""
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            tdir = root / "Creator_Pack" / "styles" / "sunset_wave"
            tdir.mkdir(parents=True)
            (tdir / "theme.json").write_text(json.dumps({
                "id": "sunset_wave",
                "name": "Sunset Wave",
                "archetype": "cozy",
                "colors": {
                    "bgDark": "#1A1025",
                    "textLight": "#FFEBF0",
                    "accentCyan": "#FF5E7E",
                    "accentOrange": "#FFB347",
                    "panelBg": "#2A1B38",
                    "textDim": "#C8A8D8",
                },
            }), encoding="utf-8")
            themes_css_out = root / "themes.css"
            with mock.patch.object(theme_manager, "STREAMTHEMES_DIR", root), \
                 mock.patch.object(theme_manager, "COMMON_THEMES_CSS", themes_css_out):
                self.assertTrue(theme_manager.themes_css_is_stale())
                theme_manager.sync_common_themes_css()
                self.assertTrue((tdir / "style.css").is_file(), "No se autocompiló style.css")
                compiled = themes_css_out.read_text(encoding="utf-8")
                self.assertIn('body[data-theme="sunset_wave"]', compiled)
                self.assertIn("--theme-accent-cyan: #FF5E7E;", compiled)
                self.assertIn("--theme-accent-cyan-text:", compiled)
                self.assertFalse(theme_manager.themes_css_is_stale())

    def test_5_packs_mixtos_y_arquetipos_custom_validan_sin_tocar_nucleo(self):
        """Un pack puede combinar temas/formas de distintos arquetipos o declarar uno propio."""
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            pdir = root / "Hybrid_Creator_Pack"
            (pdir / "styles" / "warm").mkdir(parents=True)
            (pdir / "styles" / "cyber").mkdir(parents=True)
            custom_tokens = dict(theme_engine.load_archetypes()["openstream"].tokens)
            custom_skin = dict(theme_engine.load_archetypes()["openstream"].skin)
            (pdir / "pack.json").write_text(json.dumps({
                "id": "Hybrid_Creator_Pack",
                "name": "Hybrid Creator Pack",
                "archetype": "custom_retro",
                "version": "1.0.0",
                "archetypes": [{
                    "id": "custom_retro",
                    "label": "Custom Retro",
                    "tokens": custom_tokens,
                    "skin": custom_skin,
                }],
                "shapes": [
                    {
                        "id": "hybrid_cozy_card",
                        "name": "Hybrid Cozy",
                        "icon": "✨",
                        "archetype": "cozy",
                        "description": "Forma cozy en pack híbrido",
                        "geometry": {"panelRadius": "20px"},
                    },
                    {
                        "id": "hybrid_retro_frame",
                        "name": "Hybrid Retro",
                        "icon": "🕹️",
                        "archetype": "custom_retro",
                        "description": "Forma con arquetipo propio del pack",
                        "geometry": {"panelRadius": "4px"},
                    },
                ],
            }), encoding="utf-8")
            (pdir / "styles" / "warm" / "theme.json").write_text(
                json.dumps({"id": "warm", "name": "Warm", "archetype": "cozy"}), encoding="utf-8")
            (pdir / "styles" / "cyber" / "theme.json").write_text(
                json.dumps({"id": "cyber", "name": "Cyber", "archetype": "gamer"}), encoding="utf-8")

            with mock.patch.object(theme_engine, "STREAMTHEMES_DIR", root):
                self.assertEqual([], theme_engine.validate_manifest())
                smap = theme_engine.get_shape_archetype_map()
                self.assertEqual("cozy", smap["hybrid_cozy_card"])
                self.assertEqual("custom_retro", smap["hybrid_retro_frame"])

    def test_6_minimal_ghost_y_resolucion_de_arquetipo_por_forma(self):
        archetypes = theme_engine.load_archetypes()
        self.assertIn("minimal", archetypes)
        smap = theme_engine.get_shape_archetype_map()
        self.assertEqual("minimal", smap.get("minimal_ghost"))
        boot = overlay_service.build_theme_bootstrap()
        self.assertIn("shapeArchetypes", boot)
        self.assertEqual("gamer", boot["shapeArchetypes"].get("gamer_mecha"))
        self.assertEqual("minimal", boot["shapeArchetypes"].get("minimal_ghost"))
        self.assertIn("shapeArchetype", self.skin_js)
        self.assertIn("var arch = fromShape || archetypeOverride || archetype(theme);", self.skin_js)

    def test_7_formas_artesanales_usan_tokens_sobreescribibles(self):
        for craft_shape in (
            "maker_circuit_pcb",
            "cozy_canvas",
            "fantasy_parchment",
            "vintage_crt_monitor",
            "comic_manga_action",
            "pop_synth_neon",
            "gamer_cyber_glitch",
            "gamer_arcade_retro",
            "fantasy_runic_stone",
            "gothic_vampire",
            "minimal_ghost",
        ):
            self.assertIn(f'body[data-theme-shape="{craft_shape}"]', self.shapes_css)
        # Ninguna declaración `--shape-*` puede llevar !important para no bloquear overrides
        shape_var_importants = re.findall(r"--shape-[a-z0-9-]+\s*:[^;]*!important", self.shapes_css)
        self.assertEqual([], shape_var_importants,
                         f"Tokens --shape-* con !important bloquearían overrides: {shape_var_importants}")


if __name__ == "__main__":
    unittest.main()

