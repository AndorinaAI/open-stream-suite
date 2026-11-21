"""Regresión de V3-01/V3-06: metadatos que llegan a `innerHTML`."""
import asyncio
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from server.config import BASE_DIR
from server.services import design_service, validation_utils
from server.services.validation_utils import (
    METADATA_DESC_MAX,
    METADATA_NAME_MAX,
    sanitize_metadata_text,
)

XSS = '<img src=x onerror=window.__auditXss=1>'
UI_DIR = BASE_DIR / "ui"


class TestSanitizeMetadataText(unittest.TestCase):
    def test_rejects_html_tags(self):
        for payload in (XSS, "<b>hola</b>", "a > b", "5 < 3"):
            with self.assertRaises(ValueError, msg=payload):
                sanitize_metadata_text(payload, "Nombre del tema", required=True)

    def test_rejects_html_in_all_metadata_fields(self):
        with self.assertRaises(ValueError):
            sanitize_metadata_text(XSS, "Badge del tema")
        with self.assertRaises(ValueError):
            sanitize_metadata_text(XSS, "Descripción del tema", max_length=METADATA_DESC_MAX)
        with self.assertRaises(ValueError):
            sanitize_metadata_text(XSS, "Icono", max_length=8)

    def test_strips_control_chars_and_collapses_spaces(self):
        cleaned = sanitize_metadata_text("  Tema\x00  de\n\nprueba\t ", "Nombre")
        self.assertEqual(cleaned, "Tema de prueba")

    def test_keeps_ampersands_accents_and_emoji(self):
        for value in ("Pack Cozy Lo-Fi & Arte", "Vúmetros estéreo", "⚡", "Chill & Relax (5 temas)"):
            self.assertEqual(sanitize_metadata_text(value, "Nombre"), value)

    def test_length_limit(self):
        self.assertEqual(len(sanitize_metadata_text("a" * METADATA_NAME_MAX, "Nombre")), METADATA_NAME_MAX)
        with self.assertRaises(ValueError):
            sanitize_metadata_text("a" * (METADATA_NAME_MAX + 1), "Nombre")


class TestFactoryCatalogSurvivesRule(unittest.TestCase):
    def test_every_factory_metadata_is_accepted_unchanged(self):
        streamthemes = BASE_DIR / "streamthemes"
        files = list(streamthemes.glob("*/pack.json")) + list(streamthemes.glob("*/styles/*/theme.json"))
        self.assertGreater(len(files), 20)
        checked = 0
        for path in files:
            data = json.loads(path.read_text(encoding="utf-8"))
            for key, max_len in (
                ("name", METADATA_NAME_MAX),
                ("badge", METADATA_NAME_MAX),
                ("description", METADATA_DESC_MAX),
                ("desc", METADATA_DESC_MAX),
                ("icon", 8),
            ):
                value = data.get(key)
                if not isinstance(value, str):
                    continue
                self.assertEqual(
                    sanitize_metadata_text(value, f"{path.name}:{key}", max_length=max_len),
                    value,
                    f"{path} → {key}",
                )
                checked += 1
        self.assertGreater(checked, 50)


class TestDesignServiceRejectsHtmlMetadata(unittest.TestCase):
    def test_create_pack_rejects_html_and_creates_nothing(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            with patch.object(design_service, "STREAMTHEMES_DIR", root):
                with self.assertRaises(ValueError):
                    design_service.create_pack({"id": "xss_pack", "name": XSS})
            self.assertEqual(list(root.iterdir()), [])

    def test_save_custom_theme_rejects_html_before_touching_disk(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            (root / "Maker_Theme_Pack").mkdir()
            with patch.object(design_service, "STREAMTHEMES_DIR", root), \
                 patch.object(design_service, "build_assets", lambda *a, **k: {}):
                for body in ({"id": "t_ok", "name": XSS}, {"id": "t_ok", "name": "Ok", "badge": XSS},
                             {"id": "t_ok", "name": "Ok", "desc": XSS}):
                    with self.assertRaises(ValueError, msg=repr(body)):
                        design_service.save_custom_theme("Maker_Theme_Pack", body)
            self.assertFalse((root / "Maker_Theme_Pack" / "styles").exists())

    def test_fusion_rejects_html_and_unsafe_id(self):
        with tempfile.TemporaryDirectory() as td:
            st_file = Path(td) / "design_state.json"
            with patch.object(design_service, "DESIGN_STATE_FILE", st_file):
                with self.assertRaises(ValueError):
                    asyncio.run(design_service.save_fusion({"id": "bad'); alert(1); //", "name": "Safe"}))
                with self.assertRaises(ValueError):
                    asyncio.run(design_service.save_fusion({"id": "safe_id", "name": XSS}))


class TestPanelSinksAreEscaped(unittest.TestCase):
    def test_v5_ui_modules_escape_dynamic_metadata(self):
        for fname in ("themes-hub.js", "widgets-hub.js", "alerts-studio.js", "appearance-editor.js"):
            src = (UI_DIR / fname).read_text(encoding="utf-8")
            self.assertIn("esc(", src, f"ui/{fname} debe usar esc() al renderizar HTML")


if __name__ == "__main__":
    unittest.main()
