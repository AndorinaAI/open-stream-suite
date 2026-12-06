#!/usr/bin/env python3
"""Tests de Contrato y API — Fase 3 v5: Overlays Engine, Aperture Mask y 27 Escenas."""
import json
import re
import sys
import unittest
from html.parser import HTMLParser
from pathlib import Path

from aiohttp.test_utils import AioHTTPTestCase

APP = Path(__file__).resolve().parents[1]
if str(APP) not in sys.path:
    sys.path.insert(0, str(APP))

from server.app import create_app  # noqa: E402
from server.config import LOCAL_AUTH_TOKEN  # noqa: E402
from server.services import overlay_service, scenes_catalog  # noqa: E402


LEGACY_NEEDLES = (
    "/common/themes.css",
    "/common/overlay.js",
    "/common/overlay-editor.js",
    "/common/overlay-backdrop.js",
    "/common/overlay-aperture.js",
    "/common/oss-skin",
    "/common/oss-shape",
    "/common/oss-appearance",
    "/common/scene-layout.css",
)


class TestOverlaysV5Static(unittest.TestCase):
    def test_1_all_27_scenes_use_v5_core_and_zero_legacy(self):
        scenes = scenes_catalog.get_scenes()
        self.assertEqual(27, len(scenes), f"Se esperaban 27 escenas, hay {len(scenes)}")

        for s in scenes:
            html_path = APP / s["path"].lstrip("/")
            self.assertTrue(html_path.is_file(), f"Falta archivo de escena: {html_path}")
            src = html_path.read_text(encoding="utf-8")
            self.assertIn("/core/oss-core.css", src, f"{s['key']} debe cargar oss-core.css")
            self.assertIn("/core/overlay-scene.css", src, f"{s['key']} debe cargar overlay-scene.css")
            self.assertIn("/core/overlay-engine.js", src, f"{s['key']} debe usar overlay-engine.js")
            self.assertIn(f"sceneKey: '{s['key']}'", src, f"{s['key']} debe inicializar su sceneKey canónico")
            for bad in LEGACY_NEEDLES:
                self.assertNotIn(bad, src, f"{s['key']} aún referencia legacy {bad}")

    def test_2_overlay_engine_has_required_features(self):
        eng = (APP / "core" / "overlay-engine.js").read_text(encoding="utf-8")
        for needle in (
            "ApertureManager",
            "data-oss-viewport",
            "oss-aperture-mask",
            "overlay_texts_update",
            "api/overlays/texts?lang=",
            "mountCountdown",
            "initScene",
        ):
            self.assertIn(needle, eng)

    def test_3_shapes_have_no_hardcoded_words_in_content(self):
        for shape_css in sorted((APP / "streamthemes").glob("*/shapes.css")):
            clean = re.sub(r"/\*.*?\*/", "", shape_css.read_text(encoding="utf-8"), flags=re.S)
            for m in re.finditer(r'content\s*:\s*"([^"]*)"', clean):
                val = m.group(1)
                self.assertFalse(
                    re.search(r"[A-Za-z0-9]", val),
                    f"{shape_css} tiene texto hardcodeado en content: {val!r}",
                )

    def test_4_all_overlay_texts_editable_and_no_hardcoded_html_labels(self):
        es_cfg = overlay_service.deep_merge(
            overlay_service.DEFAULT_OVERLAY_TEXTS,
            json.loads((APP / "overlay_texts_config.json").read_text(encoding="utf-8")),
        )
        en_cfg = overlay_service.deep_merge(
            overlay_service.DEFAULT_OVERLAY_TEXTS,
            json.loads((APP / "overlay_texts_config.en.json").read_text(encoding="utf-8")),
        )

        sc_src = (APP / "ui" / "scene-controls.js").read_text(encoding="utf-8")
        exposed = set()
        for raw_name in re.findall(r'name="([^"]+)"', sc_src):
            if "$" not in raw_name:
                exposed.add(raw_name)
            elif "${sec}." in raw_name:
                suffix = raw_name.split("${sec}.", 1)[1]
                for sec in ("maker", "print", "art"):
                    exposed.add(f"{sec}.{suffix}")
            elif "${prefix}." in raw_name:
                suffix = raw_name.split("${prefix}.", 1)[1]
                for sec in ("game", "oss", "print"):
                    exposed.add(f"{sec}.{suffix}")
            else:
                exposed.update(re.findall(r"'([a-zA-Z0-9_.]+)'", raw_name))
        # Campos sincronizados por listas dinámicas u omitidos de name="" por diseño de control en vivo
        exposed.update({
            "oss.mainCamLabel", "chill.guestNameplates", "chill.guestRoles", "chill.speakerStates",
            "victory.stats", "game.stats", "maker.phases", "print.phases", "art.phases",
            "startingSoon.agendaItems", "beRightBack.statusPhrases", "ending.credits",
            "pomodoro.tasks", "speedrun.splits",
        })

        def _has_path(cfg, key):
            cur = cfg
            for part in key.split("."):
                if isinstance(cur, list) and part.isdigit():
                    idx = int(part)
                    if idx >= len(cur):
                        return False
                    cur = cur[idx]
                elif isinstance(cur, dict) and part in cur:
                    cur = cur[part]
                else:
                    return False
            return True

        class _StaticTextScanner(HTMLParser):
            def __init__(self):
                super().__init__()
                self.stack = []
                self.unkeyed = []

            def handle_starttag(self, tag, attrs):
                ad = dict(attrs)
                self.stack.append((tag, ad.get("data-text-key")))

            def handle_endtag(self, tag):
                if self.stack:
                    self.stack.pop()

            def handle_data(self, data):
                txt = data.strip()
                if not txt:
                    return
                if any(t in ("style", "script", "title", "svg") for t, _ in self.stack):
                    return
                if any(k for _, k in self.stack):
                    return
                # Permitir únicamente contadores/relojes puros y separadores sin palabras
                if re.fullmatch(r"[\d\s:./%+\-—✓○●·|]+", txt):
                    return
                self.unkeyed.append(txt)

        for s in scenes_catalog.get_scenes():
            html_path = APP / s["path"].lstrip("/")
            src = html_path.read_text(encoding="utf-8")
            scanner = _StaticTextScanner()
            scanner.feed(src)
            self.assertEqual(
                [],
                scanner.unkeyed,
                f"{s['key']} ({s['path']}) tiene textos HTML estáticos sin data-text-key: {scanner.unkeyed}",
            )
            for key in re.findall(r'data-text-key="([^"]+)"', src):
                if "${" in key:
                    continue
                self.assertTrue(_has_path(es_cfg, key), f"Falta clave '{key}' en ES config (escena {s['key']})")
                self.assertTrue(_has_path(en_cfg, key), f"Falta clave '{key}' en EN config (escena {s['key']})")
                base_key = re.sub(r"\.\d+$", "", key)
                self.assertTrue(
                    key in exposed or base_key in exposed,
                    f"Clave '{key}' de {s['key']} no está expuesta/editable en ui/scene-controls.js",
                )


class TestOverlaysV5API(AioHTTPTestCase):
    def setUp(self):
        super().setUp()
        self._texts_backup = (
            overlay_service.OVERLAY_TEXTS_FILE.read_bytes()
            if overlay_service.OVERLAY_TEXTS_FILE.exists()
            else None
        )
        self._cfg_backup = (
            overlay_service.CONFIG_JS_FILE.read_bytes()
            if overlay_service.CONFIG_JS_FILE.exists()
            else None
        )

    def tearDown(self):
        if self._texts_backup is None:
            overlay_service.OVERLAY_TEXTS_FILE.unlink(missing_ok=True)
        else:
            overlay_service.OVERLAY_TEXTS_FILE.write_bytes(self._texts_backup)
        if self._cfg_backup is None:
            overlay_service.CONFIG_JS_FILE.unlink(missing_ok=True)
        else:
            overlay_service.CONFIG_JS_FILE.write_bytes(self._cfg_backup)
        super().tearDown()

    async def get_application(self):
        return create_app()

    def _headers(self):
        return {
            "X-Local-Token": LOCAL_AUTH_TOKEN,
            "Origin": "http://localhost:8080",
        }

    async def test_1_partial_save_preserves_podcast_cameras_and_deep_merges(self):
        # 1. Fijar podcastCameras = 3
        r1 = await self.client.post(
            "/api/overlays/texts",
            headers=self._headers(),
            json={"texts": {"chill": {"podcastCameras": 3, "podcastTitle": "MESA v5"}}},
        )
        self.assertEqual(200, r1.status)
        d1 = await r1.json()
        self.assertEqual(3, d1["texts"]["chill"]["podcastCameras"])
        self.assertEqual("MESA v5", d1["texts"]["chill"]["podcastTitle"])
        # Otras secciones por defecto siguen íntegras
        self.assertIn("phases", d1["texts"]["maker"])
        self.assertIn("statusPhrases", d1["texts"]["beRightBack"])

        # 2. Guardar un parche de otra sección (channel) NO debe borrar podcastCameras
        r2 = await self.client.post(
            "/api/overlays/texts",
            headers=self._headers(),
            json={"texts": {"channel": {"name": "CANAL_V5"}}},
        )
        self.assertEqual(200, r2.status)
        d2 = await r2.json()
        self.assertEqual(3, d2["texts"]["chill"]["podcastCameras"])
        self.assertEqual("CANAL_V5", d2["texts"]["channel"]["name"])

        # 3. GET devuelve la mezcla persistida
        r3 = await self.client.get("/api/overlays/texts")
        self.assertEqual(200, r3.status)
        d3 = await r3.json()
        self.assertEqual(3, d3["texts"]["chill"]["podcastCameras"])

    async def test_2_scene_routes_and_alias_redirects_work(self):
        r_scene = await self.client.get("/streamthemes/Open_stream_Pack/overlays/podcast_talk/index.html")
        self.assertEqual(200, r_scene.status)

        r_alias = await self.client.get("/scenes/desk/index.html", allow_redirects=False)
        self.assertIn(r_alias.status, (301, 302, 200))
        r_alias2 = await self.client.get("/scenes/maker/desk/index.html", allow_redirects=False)
        self.assertIn(r_alias2.status, (301, 302, 200))


if __name__ == "__main__":
    unittest.main()
