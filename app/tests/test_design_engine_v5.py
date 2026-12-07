#!/usr/bin/env python3
"""Tests de Contrato y API — Fase 1 v5: Motor Unificado de Diseño (Tema × Forma × Overrides)."""
import io
import json
import re
import shutil
import sys
import unittest
import zipfile
from pathlib import Path

import aiohttp
from aiohttp.test_utils import AioHTTPTestCase

APP = Path(__file__).resolve().parents[1]
if str(APP) not in sys.path:
    sys.path.insert(0, str(APP))

from server.app import create_app  # noqa: E402
from server.config import LOCAL_AUTH_TOKEN  # noqa: E402
from server.services import design_service, scenes_catalog, validation_utils  # noqa: E402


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
        backdrops_css = (APP / "core" / "generated" / "backdrops.css").read_text(encoding="utf-8")
        clean_backdrops = re.sub(r"/\*.*?\*/", "", backdrops_css, flags=re.S)
        self.assertIn(".oss-backdrop-preset-studio_slate", clean_backdrops)
        self.assertNotIn("!important", clean_backdrops)
        oss_core = (APP / "core" / "oss-core.css").read_text(encoding="utf-8")
        self.assertNotIn("minimal_ghost", oss_core, "oss-core.css no debe acoplarse a minimal_ghost")

        # Ni shapes.css ni los archivos core usan !important
        for fname in ("reset.css", "design-tokens.css", "surface.css", "oss-core.css"):
            src = (APP / "core" / fname).read_text(encoding="utf-8")
            clean_src = re.sub(r"/\*.*?\*/", "", src, flags=re.S)
            self.assertNotIn("!important", clean_src, f"app/core/{fname} contiene !important")

        for pack_dir in sorted((APP / "streamthemes").iterdir()):
            shape_file = pack_dir / "shapes.css"
            if shape_file.is_file():
                s_src = shape_file.read_text(encoding="utf-8")
                self.assertIn("[data-oss-bar]", s_src, f"{pack_dir.name}/shapes.css debe soportar [data-oss-bar]")
                self.assertIn(".oss-cam-tag", s_src, f"{pack_dir.name}/shapes.css debe adaptar .oss-cam-tag")

        cozy_shapes = (APP / "streamthemes" / "Cozy_LoFi_Pack" / "shapes.css").read_text(encoding="utf-8")
        self.assertIn(':root[data-shape="cozy_polaroid"] [data-oss-cam]', cozy_shapes)
        self.assertIn("border-bottom-width:", cozy_shapes)
        self.assertIn(':root[data-shape="cozy_polaroid"] [data-oss-cam] .oss-cam-tag', cozy_shapes)

        hub_js = (APP / "ui" / "themes-hub.js").read_text(encoding="utf-8")
        self.assertNotIn(".slice(0, 12)", hub_js, "No debe truncar escenas en la vista previa global")
        self.assertIn("data-apply-pack", hub_js)
        self.assertIn("data-quick-scene-style", hub_js)
        self.assertIn("oss-global-copy-obs", hub_js)
        self.assertIn("mountSceneControls", hub_js)
        self.assertIn("oss-save-as-profile", hub_js)
        self.assertNotIn("oss-palette-edit-src", hub_js)

        engine_js = (APP / "core" / "overlay-engine.js").read_text(encoding="utf-8")
        self.assertIn("oss:preview-texts", engine_js)
        self.assertIn("oss:scene-control", engine_js)

        ae_js = (APP / "ui" / "appearance-editor.js").read_text(encoding="utf-8")
        self.assertNotIn("CURATED_STYLE_PRESETS", ae_js, "No debe haber presets hardcodeados en JS")
        self.assertIn("data-style-preset-select", ae_js)

        for tid in ("maker", "print", "pcb_classic", "latte_caramel", "clean_minimal", "stealth_mono"):
            m = re.search(rf':root\[data-theme="{tid}"\]\s*\{{([^}}]+)\}}', clean_themes)
            self.assertIsNotNone(m, f"Falta bloque de tema {tid}")
            self.assertIn("--th-glow: 0 0 0 transparent;", m.group(1), f"{tid} no debe llevar glow por defecto")

    def test_2_cascada_ejes_independientes_en_design_tokens(self):
        tokens = (APP / "core" / "design-tokens.css").read_text(encoding="utf-8")
        # Color: Override > Tema (sin --sh- bloqueando colores)
        self.assertIn("--oss-surface-raw: var(--ov-surface,     var(--th-surface", tokens)
        self.assertIn("--oss-border:      var(--ov-border,      var(--th-border", tokens)
        self.assertIn("--oss-cam-raw:     var(--ov-cam-bg,      var(--ov-surface, var(--th-cam-bg", tokens)
        self.assertIn("--oss-cam-bg:      color-mix(in srgb, var(--oss-cam-raw) var(--oss-opacity), transparent);", tokens)
        self.assertNotIn("--sh-surface", tokens)
        self.assertNotIn("--sh-border-color", tokens)
        # Geometria: Override > Forma (incluye bar-clip)
        self.assertIn("--oss-radius:       var(--ov-radius,       var(--sh-radius", tokens)
        self.assertIn("--oss-clip:         var(--ov-clip,         var(--sh-clip", tokens)
        self.assertIn("--oss-bar-clip:     var(--ov-clip,         var(--sh-bar-clip, var(--sh-clip", tokens)
        self.assertIn("--oss-border-style: var(--ov-border-style, var(--sh-border-style", tokens)

        surface = (APP / "core" / "surface.css").read_text(encoding="utf-8")
        m_bar = re.search(r"\[data-oss-bar\]\s*\{([^}]+)\}", surface)
        self.assertIsNotNone(m_bar)
        self.assertIn("clip-path: var(--oss-bar-clip);", m_bar.group(1))

    def test_3_clean_backdrops_without_pinstripes_or_dots(self):
        design_service.build_assets(strict=True)
        bd_css = (APP / "core" / "generated" / "backdrops.css").read_text(encoding="utf-8")
        for cls in ("pcb_traces", "studio_slate", "cyber_grid", "minimal_vignette"):
            m = re.search(rf"\.oss-backdrop-preset-{cls}\s*\{{([^}}]+)\}}", bd_css)
            self.assertIsNotNone(m, f"Falta bloque .oss-backdrop-preset-{cls}")
            block = m.group(1)
            self.assertNotIn("repeating-linear-gradient(0deg", block, f"{cls} no debe llevar rayas horizontales finas")
            self.assertNotIn("48px 48px", block, f"{cls} no debe llevar trama de puntos densa 48px")
            self.assertNotIn("18px 18px", block, f"{cls} no debe llevar trama de puntos densa 18px")


class TestDesignEngineV5API(AioHTTPTestCase):
    def setUp(self):
        super().setUp()
        self._state_backup = (
            design_service.DESIGN_STATE_FILE.read_bytes()
            if design_service.DESIGN_STATE_FILE.exists()
            else None
        )
        design_service.DESIGN_STATE_FILE.unlink(missing_ok=True)

    def tearDown(self):
        for temp_pack in ("Demo_ThirdParty_Pack", "Created_Plugin_Pack", "Bad_XSS_Pack", "Bad_Hex_Pack", "Mis_Paletas"):
            shutil.rmtree(design_service.STREAMTHEMES_DIR / temp_pack, ignore_errors=True)
        design_service.build_assets()
        scenes_catalog.reload()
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

    def _build_pack_zip(self, pack_id: str, *, pack_meta: dict, theme_id: str = "demo_amber", shapes_css: str = "", shapes: list = None, backdrops: list = None, backdrops_css: str = "", include_scene: bool = True) -> bytes:
        buf = io.BytesIO()
        shapes_list = shapes if shapes is not None else [
            {
                "id": "demo_tape_alt",
                "name": "Cinta Diagonal Terceros",
                "icon": "🩹",
                "recommendedTheme": theme_id,
                "presetLabel": "Terceros Cinta",
                "radius": "6px",
                "clip": "none",
                "borderWidth": "2px",
                "borderStyle": "solid",
                "blur": "blur(10px)",
                "fontDisplay": "'Outfit', sans-serif",
                "fontBody": "'Inter', sans-serif",
            },
            {
                "id": "demo_frame_box",
                "name": "Marco Bisel Terceros",
                "icon": "🧩",
                "recommendedTheme": theme_id,
                "presetLabel": "Terceros Bisel",
                "radius": "0px",
                "clip": "polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 14px 100%, 0 calc(100% - 14px))",
                "borderWidth": "2px",
                "borderStyle": "solid",
                "blur": "blur(12px)",
                "fontDisplay": "'JetBrains Mono', monospace",
                "fontBody": "'Inter', sans-serif",
            },
        ]
        css = shapes_css or (
            ':root[data-shape="demo_tape_alt"] :is([data-oss-surface], [data-oss-bar], [data-oss-cam]) {\n'
            '  border-bottom-width: calc(var(--oss-border-width) * 4 + 12px);\n'
            '}\n'
            ':root[data-shape="demo_frame_box"] :is(.oss-cam-tag, [data-oss-pill]) {\n'
            '  border-radius: 0px;\n'
            '  border-left: 4px solid var(--oss-accent-2);\n'
            '}\n'
        )
        theme_doc = {
            "id": theme_id,
            "name": "Demo Amber",
            "colors": {
                "bg": "#14110B",
                "surface": "#221C12",
                "border": "#F59E0B",
                "accent": "#FBBF24",
                "accent2": "#F97316",
                "text": "#FEF3C7",
                "textMuted": "#D97706",
                "glow": "none",
            },
        }
        scene_html = (
            '<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">'
            '<title>Entrevista Demo Terceros — Pack Demo</title>'
            '<link rel="stylesheet" href="/core/oss-core.css">'
            '<link rel="stylesheet" href="/core/overlay-scene.css"></head>'
            '<body><div id="oss-backdrop-layer" class="oss-backdrop-layer"></div>'
            '<div class="oss-scene">'
            '<header class="oss-topbar" data-oss-bar><span class="oss-brand-name" data-text-key="channel.name">ANDORINA</span>'
            '<span class="oss-live-pill" data-oss-pill><span class="oss-live-dot"></span>LIVE</span></header>'
            '<main class="oss-stage-main"><div class="oss-cam-frame" data-oss-cam>'
            '<div class="oss-cam-hole" data-oss-viewport></div>'
            '<span class="oss-cam-tag">INVITADO DEMO</span></div></main></div>'
            '<script type="module">import { initScene } from "/core/overlay-engine.js"; initScene({ sceneKey: "demo_interview" });</script>'
            '</body></html>'
        )
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr(f"{pack_id}/pack.json", json.dumps(pack_meta, ensure_ascii=False, indent=2))
            zf.writestr(f"{pack_id}/styles/{theme_id}/theme.json", json.dumps(theme_doc, ensure_ascii=False, indent=2))
            zf.writestr(f"{pack_id}/shapes.json", json.dumps({"shapes": shapes_list}, ensure_ascii=False, indent=2))
            zf.writestr(f"{pack_id}/shapes.css", css)
            if backdrops is not None:
                zf.writestr(f"{pack_id}/backdrops.json", json.dumps({"backdrops": backdrops}, ensure_ascii=False, indent=2))
            if backdrops_css:
                zf.writestr(f"{pack_id}/backdrops.css", backdrops_css)
            if include_scene:
                zf.writestr(f"{pack_id}/overlays/demo_interview/index.html", scene_html)
        return buf.getvalue()

    async def test_3_third_party_pack_plug_and_play_zip_and_create_pack(self):
        # 1. Crear pack desde 0: debe ser autosuficiente (tema y forma propios válidos)
        r_cp = await self.client.post(
            "/api/design/pack",
            headers=self._headers(),
            json={"id": "Created_Plugin_Pack", "name": "Plugin Creado", "icon": "🧩"},
        )
        self.assertEqual(200, r_cp.status, await r_cp.text())
        cp_pack = (await r_cp.json())["pack"]
        self.assertEqual("created_plugin_pack_base", cp_pack["defaultTheme"])
        self.assertEqual("created_plugin_pack_frame", cp_pack["defaultShape"])
        self.assertTrue(validation_utils.is_valid_shape_id("created_plugin_pack_frame"))
        self.assertEqual([], design_service.build_assets(strict=True)["problems"])

        # 2. Importar pack completo de terceros con 1 tema, 2 formas, 1 fondo propio y 1 escena declarada en overlays/
        good_zip = self._build_pack_zip(
            "Demo_ThirdParty_Pack",
            pack_meta={
                "id": "Demo_ThirdParty_Pack",
                "name": "Demo Terceros",
                "icon": "🧪",
                "description": "Pack externo independiente",
                "defaultTheme": "demo_amber",
                "defaultShape": "demo_tape_alt",
                "scenes": [
                    {
                        "key": "demo_interview",
                        "name": "Entrevista Demo Terceros",
                        "path": "/streamthemes/Demo_ThirdParty_Pack/overlays/demo_interview/index.html",
                        "family": "custom",
                    }
                ],
            },
            backdrops=[
                {"id": "demo_horizon", "name": "Horizonte Demo", "icon": "🏜️", "description": "Fondo externo del pack"}
            ],
            backdrops_css='.oss-backdrop-preset-demo_horizon { background: linear-gradient(180deg, var(--oss-bg), var(--oss-accent)); }\n',
        )
        fd = aiohttp.FormData()
        fd.add_field("file", good_zip, filename="Demo_ThirdParty_Pack.zip", content_type="application/zip")
        r_imp = await self.client.post("/api/design/import", headers=self._headers(), data=fd)
        self.assertEqual(200, r_imp.status, await r_imp.text())
        d_imp = await r_imp.json()
        self.assertEqual("Demo_ThirdParty_Pack", d_imp["packId"])
        self.assertEqual(1, d_imp["themes"])
        self.assertEqual(2, d_imp["shapes"])
        self.assertEqual(1, d_imp["scenes"])

        # 3. Catálogo, validación y rutas /scenes/... autodescubren sin tocar ficheros centrales
        r_cat = await self.client.get("/api/design/catalog")
        self.assertEqual(200, r_cat.status)
        cat = await r_cat.json()
        tp_pack = next((p for p in cat["packs"] if p["id"] == "Demo_ThirdParty_Pack"), None)
        self.assertIsNotNone(tp_pack)
        self.assertEqual(["demo_tape_alt", "demo_frame_box"], [s["id"] for s in tp_pack["shapes"]])
        self.assertEqual(["demo_horizon"], [b["id"] for b in tp_pack.get("backdrops", [])])
        self.assertTrue(any(b["id"] == "demo_horizon" and b.get("packId") == "Demo_ThirdParty_Pack" for b in cat["backdrops"]))
        self.assertIn(".oss-backdrop-preset-demo_horizon", (APP / "core" / "generated" / "backdrops.css").read_text(encoding="utf-8"))
        self.assertTrue(any(sc["key"] == "demo_interview" and sc["packId"] == "Demo_ThirdParty_Pack" and sc.get("family") == "custom" for sc in cat["scenes"]))
        self.assertTrue(scenes_catalog.is_known_scene("demo_interview"))
        self.assertTrue(validation_utils.is_valid_shape_id("demo_frame_box"))

        r_redir = await self.client.get("/scenes/demo_interview/index.html", allow_redirects=False)
        self.assertIn(r_redir.status, (301, 302))
        self.assertEqual("/streamthemes/Demo_ThirdParty_Pack/overlays/demo_interview/index.html", r_redir.headers.get("Location"))

        # 4. Cruce bidireccional: escena externa + Polaroid oficial, y Podcast oficial + forma/tema externos
        r_t1 = await self.client.post(
            "/api/design/target/scene:demo_interview",
            headers=self._headers(),
            json={"inherit": False, "theme": "latte_caramel", "shape": "cozy_polaroid"},
        )
        self.assertEqual(200, r_t1.status)
        self.assertEqual("cozy_polaroid", (await r_t1.json())["effective"]["scene:demo_interview"]["shape"])

        r_t2 = await self.client.post(
            "/api/design/target/scene:oss_podcast",
            headers=self._headers(),
            json={"inherit": False, "theme": "demo_amber", "shape": "demo_frame_box"},
        )
        self.assertEqual(200, r_t2.status)
        eff_pod = (await r_t2.json())["effective"]["scene:oss_podcast"]
        self.assertEqual("demo_amber", eff_pod["theme"])
        self.assertEqual("demo_frame_box", eff_pod["shape"])

        # 5. Rechazo HTTP 400 antes de tocar disco ante XSS en pack.json o hex en shapes.css
        xss_zip = self._build_pack_zip(
            "Bad_XSS_Pack",
            pack_meta={"id": "Bad_XSS_Pack", "name": "<script>alert(1)</script>"},
            theme_id="bad_th",
            shapes=[],
            shapes_css="/* ok */\n",
            include_scene=False,
        )
        fd_xss = aiohttp.FormData()
        fd_xss.add_field("file", xss_zip, filename="Bad_XSS_Pack.zip", content_type="application/zip")
        r_xss = await self.client.post("/api/design/import", headers=self._headers(), data=fd_xss)
        self.assertEqual(400, r_xss.status)
        self.assertFalse((design_service.STREAMTHEMES_DIR / "Bad_XSS_Pack").exists())

        hex_zip = self._build_pack_zip(
            "Bad_Hex_Pack",
            pack_meta={"id": "Bad_Hex_Pack", "name": "Bad Hex"},
            theme_id="bad_hex_th",
            shapes=[],
            shapes_css=':root[data-shape="bad"] [data-oss-surface] { color: #ff0000; }\n',
            include_scene=False,
        )
        fd_hex = aiohttp.FormData()
        fd_hex.add_field("file", hex_zip, filename="Bad_Hex_Pack.zip", content_type="application/zip")
        r_hex = await self.client.post("/api/design/import", headers=self._headers(), data=fd_hex)
        self.assertEqual(400, r_hex.status)
        self.assertFalse((design_service.STREAMTHEMES_DIR / "Bad_Hex_Pack").exists())

        bd_hex_zip = self._build_pack_zip(
            "Bad_Hex_Pack",
            pack_meta={"id": "Bad_Hex_Pack", "name": "Bad Backdrop Hex"},
            theme_id="bad_bd_th",
            shapes=[],
            shapes_css="/* ok */\n",
            backdrops=[{"id": "bad_bd", "name": "Bad", "icon": "✖️"}],
            backdrops_css=".oss-backdrop-preset-bad_bd { background: #ff0000; }\n",
            include_scene=False,
        )
        fd_bd_hex = aiohttp.FormData()
        fd_bd_hex.add_field("file", bd_hex_zip, filename="Bad_Hex_Pack.zip", content_type="application/zip")
        r_bd_hex = await self.client.post("/api/design/import", headers=self._headers(), data=fd_bd_hex)
        self.assertEqual(400, r_bd_hex.status)
        self.assertFalse((design_service.STREAMTHEMES_DIR / "Bad_Hex_Pack").exists())

    async def test_4_independent_user_palettes_create_edit_and_delete(self):
        # 1. Guardar paleta en Mis_Paletas aunque la carpeta no exista todavía
        r_save = await self.client.post(
            "/api/design/theme",
            headers=self._headers(),
            json={
                "packId": "Mis_Paletas",
                "id": "mi_test_paleta",
                "name": "Mi Test Paleta",
                "colors": {
                    "bg": "#0B0F14",
                    "surface": "#16202A",
                    "border": "#4ADE80",
                    "accent": "#4ADE80",
                    "accent2": "#FACC15",
                    "text": "#F8FAFC",
                    "textMuted": "#94A3B8",
                },
            },
        )
        self.assertEqual(200, r_save.status, await r_save.text())
        self.assertTrue((design_service.STREAMTHEMES_DIR / "Mis_Paletas" / "styles" / "mi_test_paleta" / "theme.json").is_file())

        # Activarla en Global
        r_act = await self.client.post("/api/design/global", headers=self._headers(), json={"theme": "mi_test_paleta"})
        self.assertEqual(200, r_act.status)
        self.assertEqual("mi_test_paleta", (await r_act.json())["effective"]["global"]["theme"])

        # 2. Actualizar la misma paleta y verificar themes.css compilado
        r_upd = await self.client.post(
            "/api/design/theme",
            headers=self._headers(),
            json={
                "packId": "Mis_Paletas",
                "id": "mi_test_paleta",
                "name": "Mi Test Paleta Editada",
                "colors": {
                    "bg": "#0B0F14",
                    "surface": "#16202A",
                    "border": "#38BDF8",
                    "accent": "#38BDF8",
                    "accent2": "#FACC15",
                    "text": "#F8FAFC",
                    "textMuted": "#94A3B8",
                },
            },
        )
        self.assertEqual(200, r_upd.status)
        themes_css = (APP / "core" / "generated" / "themes.css").read_text(encoding="utf-8")
        self.assertIn("#38BDF8", themes_css)

        # 3. Rechazar borrado de temas oficiales
        r_forbid = await self.client.delete("/api/design/theme/Maker_Theme_Pack/maker", headers=self._headers())
        self.assertEqual(400, r_forbid.status)

        # 4. Borrar paleta personalizada -> limpia carpeta y hace fallback seguro en global
        r_del = await self.client.delete("/api/design/theme/Mis_Paletas/mi_test_paleta", headers=self._headers())
        self.assertEqual(200, r_del.status, await r_del.text())
        d_del = await r_del.json()
        self.assertFalse((design_service.STREAMTHEMES_DIR / "Mis_Paletas" / "styles" / "mi_test_paleta").exists())
        self.assertNotEqual("mi_test_paleta", d_del["effective"]["global"]["theme"])

    async def test_5_scene_control_and_fusion_apply_to_global(self):
        # 1. Endpoint /api/overlays/control valida action y emite 200
        r_bad = await self.client.post("/api/overlays/control", headers=self._headers(), json={"sceneKey": "cozy_pomodoro"})
        self.assertEqual(400, r_bad.status)

        r_ok = await self.client.post(
            "/api/overlays/control",
            headers=self._headers(),
            json={"sceneKey": "gamer_speedrun", "action": "next_split", "params": {}},
        )
        self.assertEqual(200, r_ok.status)
        d_ok = await r_ok.json()
        self.assertEqual("next_split", d_ok["event"]["action"])

        # 2. Guardar perfil con applyToGlobal=True + overrides y activarlo
        r_fs = await self.client.post(
            "/api/design/fusions",
            headers=self._headers(),
            json={
                "name": "Perfil Test Global",
                "theme": "latte_caramel",
                "shape": "cozy_polaroid",
                "overrides": {"accent": "#22C55E", "opacity": 80},
                "applyToGlobal": True,
                "members": [],
            },
        )
        self.assertEqual(200, r_fs.status)
        fid = (await r_fs.json())["fusion"]["id"]

        r_act = await self.client.post(f"/api/design/fusions/{fid}/activate", headers=self._headers(), json={})
        self.assertEqual(200, r_act.status)
        eff_g = (await r_act.json())["effective"]["global"]
        self.assertEqual("latte_caramel", eff_g["theme"])
        self.assertEqual("cozy_polaroid", eff_g["shape"])
        self.assertEqual("#22C55E", eff_g["overrides"]["accent"])
        self.assertEqual(80, eff_g["overrides"]["opacity"])

    async def test_6_global_and_scene_backdrop_and_changed_sections(self):
        # 1. Backdrop gradient global con blur/opacity/dimmer -> heredado en escenas
        r_bd = await self.client.post(
            "/api/design/global",
            headers=self._headers(),
            json={
                "backdrop": {
                    "mode": "gradient",
                    "gradient": {"type": "linear", "angle": 120, "from": "#0F172A", "to": "#312E81"},
                    "opacity": 85,
                    "blur": 12,
                    "dimmer": 30,
                }
            },
        )
        self.assertEqual(200, r_bd.status, await r_bd.text())
        d_bd = await r_bd.json()
        g_bd = d_bd["effective"]["global"]["backdrop"]
        self.assertEqual("gradient", g_bd["mode"])
        self.assertEqual(85, g_bd["opacity"])
        self.assertEqual(12, g_bd["blur"])
        self.assertEqual(30, g_bd["dimmer"])
        eff_pod = design_service.resolve_effective(d_bd["state"], "scene:oss_podcast")
        self.assertEqual("gradient", eff_pod["backdrop"]["mode"])

        # 2. Forzar transparente explícito solo en scene:gamer_gameplay
        r_sc = await self.client.post(
            "/api/design/target/scene:gamer_gameplay",
            headers=self._headers(),
            json={"backdrop": {"mode": "none", "opacity": 100, "blur": 0, "dimmer": 0}},
        )
        self.assertEqual(200, r_sc.status)
        d_sc = await r_sc.json()
        self.assertEqual("none", d_sc["effective"]["scene:gamer_gameplay"]["backdrop"]["mode"])
        # Podcast sigue heredando el fondo global
        eff_pod2 = design_service.resolve_effective(d_sc["state"], "scene:oss_podcast")
        self.assertEqual("gradient", eff_pod2["backdrop"]["mode"])

        # 3. Reset backdrop de escena a heredar global (inherit=True)
        r_inh = await self.client.post(
            "/api/design/target/scene:gamer_gameplay",
            headers=self._headers(),
            json={"backdrop": {"inherit": True}},
        )
        self.assertEqual(200, r_inh.status)
        eff_gp = design_service.resolve_effective((await r_inh.json())["state"], "scene:gamer_gameplay")
        self.assertEqual("gradient", eff_gp["backdrop"]["mode"])

        # 4. POST /api/overlays/texts funciona con parche parcial
        r_txt = await self.client.post(
            "/api/overlays/texts",
            headers=self._headers(),
            json={"texts": {"victory": {"badgeText": "GG WP TEST"}}},
        )
        self.assertEqual(200, r_txt.status)
        self.assertEqual("GG WP TEST", (await r_txt.json())["texts"]["victory"]["badgeText"])

    async def test_6_live_sync_versions_and_clear_scene_backdrops(self):
        r_st = await self.client.get("/api/design/state")
        self.assertEqual(200, r_st.status)
        d_st = await r_st.json()
        self.assertTrue(bool(d_st.get("assetsVersion")), f"Falta assetsVersion en /api/design/state: {d_st.keys()}")

        # Fondo propio en una escena bloquea herencia hasta usar clearSceneBackdrops
        r_scene = await self.client.post(
            "/api/design/target/scene:oss_starting",
            headers=self._headers(),
            json={"backdrop": {"mode": "preset", "preset": "aurora_glow", "opacity": 100, "blur": 0, "dimmer": 0}},
        )
        self.assertEqual(200, r_scene.status)

        r_glob = await self.client.post(
            "/api/design/global",
            headers=self._headers(),
            json={
                "theme": "pcb_classic",
                "backdrop": {"mode": "preset", "preset": "pcb_traces", "opacity": 100, "blur": 0, "dimmer": 0},
                "clearSceneBackdrops": True,
            },
        )
        self.assertEqual(200, r_glob.status, await r_glob.text())
        d_glob = await r_glob.json()
        self.assertTrue(bool(d_glob.get("assetsVersion")))
        eff_start = design_service.resolve_effective(d_glob["state"], "scene:oss_starting")
        self.assertEqual("pcb_traces", eff_start["backdrop"]["preset"])

        # WebSocket inicial incluye serverBootId y assetsVersion
        async with self.client.ws_connect("/ws", headers={"Origin": "http://localhost:8080"}) as ws:
            msg = await ws.receive_json(timeout=3)
            self.assertEqual("system_status", msg.get("type"))
            self.assertTrue(bool(msg.get("serverBootId")), f"Falta serverBootId en system_status: {msg}")
            self.assertTrue(bool(msg.get("assetsVersion")), f"Falta assetsVersion en system_status: {msg}")


if __name__ == "__main__":
    unittest.main()
