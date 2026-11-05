"""
Tests de Fase 7 — Biblioteca Dinámica (Zero-Coupling SDK), Manifiestos Declarativos
(`overlay.json`, `widget.json`) e Importación/Exportación Segura (.zip).
"""
import io
import json
import shutil
import unittest
import zipfile
from pathlib import Path

from server.config import BASE_DIR, WIDGETS_DIR
from server.services import components_catalog, library_service, scenes_catalog, theme_engine


class TestPhase7LibraryAndZip(unittest.TestCase):
    def setUp(self):
        self._cleanup_paths = []

    def tearDown(self):
        for p in self._cleanup_paths:
            if p.exists():
                shutil.rmtree(p, ignore_errors=True)
        if self._cleanup_paths:
            library_service.refresh_library()

    def test_1_builtin_overlay_and_widget_manifests_discovered(self):
        overlays = library_service.discover_overlay_manifests(force=True)
        self.assertGreaterEqual(len(overlays), 27)
        by_id = {o["id"]: o for o in overlays}
        for key in ("maker-desk", "cozy_cafe", "gamer_gameplay", "oss_chatting"):
            self.assertIn(key, by_id)
            self.assertIsInstance(by_id[key].get("fields"), list)

        widgets = library_service.discover_widget_manifests(force=True)
        w_by_id = {w["id"]: w for w in widgets}
        for wid in ("chat", "timer", "goal", "ticker", "shoutout", "promo"):
            self.assertIn(wid, w_by_id)
            self.assertTrue(len(w_by_id[wid].get("settingsSchema") or []) > 0)

    def test_2_zip_security_rejects_traversal_symlinks_and_server_scripts(self):
        # 1. Zip-Slip (../)
        buf_slip = io.BytesIO()
        with zipfile.ZipFile(buf_slip, "w") as zf:
            zf.writestr("../evil.json", '{"id":"evil"}')
        with self.assertRaises(library_service.LibrarySecurityError):
            library_service.inspect_library_zip(buf_slip.getvalue())

        # 2. POSIX Symlink
        buf_sym = io.BytesIO()
        with zipfile.ZipFile(buf_sym, "w") as zf:
            zf.writestr("widget.json", '{"id":"sym_widget","name":"Sym"}')
            info = zipfile.ZipInfo("link.css")
            info.external_attr = (0o120777 << 16)
            zf.writestr(info, "/etc/passwd")
        with self.assertRaises(library_service.LibrarySecurityError):
            library_service.inspect_library_zip(buf_sym.getvalue())

        # 3. Server script (.py / .sh)
        buf_py = io.BytesIO()
        with zipfile.ZipFile(buf_py, "w") as zf:
            zf.writestr("widget.json", '{"id":"py_widget","name":"Py"}')
            zf.writestr("backdoor.py", "import os")
        with self.assertRaises(library_service.LibrarySecurityError):
            library_service.inspect_library_zip(buf_py.getvalue())

    def test_3_executable_web_code_confirmation_gate_and_widget_roundtrip(self):
        zip_bytes, fname = library_service.export_library_zip("widget", "goal")
        self.assertEqual(fname, "goal.zip")
        self.assertGreater(len(zip_bytes), 500)

        # Sin confirmación explícita para código HTML/JS debe pedir confirmación sin extraer
        clone_id = "goal_clone_p7"
        dest_dir = WIDGETS_DIR / clone_id
        self._cleanup_paths.append(dest_dir)

        gate = library_service.import_library_zip(
            zip_bytes, confirm_executable=False, new_id=clone_id
        )
        self.assertEqual(gate.get("status"), "confirmation_required")
        self.assertFalse(dest_dir.exists())

        # Con confirmación explícita instala el widget clonado y lo descubre en caliente
        res = library_service.import_library_zip(
            zip_bytes, confirm_executable=True, new_id=clone_id, overwrite=True
        )
        self.assertEqual(res.get("status"), "ok")
        self.assertTrue((dest_dir / "widget.json").is_file())
        cat_widgets = {w["id"]: w for w in components_catalog.catalog()["widgets"]}
        self.assertIn(clone_id, cat_widgets)
        self.assertTrue(len(cat_widgets[clone_id].get("settingsSchema") or []) > 0)

    def test_4_pack_zip_import_hot_compiles_theme_and_discovers_overlay(self):
        pack_id = "Custom_Pack_P7"
        pack_dir = BASE_DIR / "streamthemes" / pack_id
        self._cleanup_paths.append(pack_dir)

        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            zf.writestr(
                f"{pack_id}/pack.json",
                json.dumps({
                    "id": pack_id,
                    "name": "Pack de Prueba P7",
                    "version": "1.0.0",
                    "archetype": "openstream",
                    "defaultTheme": "p7_neon",
                    "defaultShape": "p7_glass_frame",
                    "shapes": [
                        {
                            "id": "p7_glass_frame",
                            "name": "Cristal P7",
                            "icon": "💎",
                            "archetype": "openstream",
                            "description": "Forma de prueba P7",
                            "appliesTo": ["scene", "component"],
                            "geometry": {
                                "frameRadius": "14px",
                                "panelRadius": "12px",
                                "borderWidth": "2px",
                                "borderStyle": "solid"
                            },
                            "tokens": {
                                "accent": "var(--color-accent-cyan)"
                            }
                        }
                    ]
                }),
            )
            # Solo incluimos theme.json (sin style.css) para verificar autocompilación en caliente
            zf.writestr(
                f"{pack_id}/styles/p7_neon/theme.json",
                json.dumps({
                    "id": "p7_neon",
                    "name": "P7 Neon",
                    "badge": "P7",
                    "archetype": "openstream",
                    "accentCyan": "#38BDF8",
                    "accentOrange": "#F472B6",
                    "bgDark": "#090D16",
                    "textLight": "#F8FAFC"
                }),
            )
            zf.writestr(
                f"{pack_id}/overlays/p7_stage/overlay.json",
                json.dumps({
                    "id": "p7_stage",
                    "packId": pack_id,
                    "name": "Escenario P7",
                    "category": "stream",
                    "icon": "✨",
                    "badge": "P7",
                    "description": "Escena descubierta en caliente",
                    "entry": "index.html",
                    "defaultTheme": "p7_neon",
                    "defaultShape": "p7_glass_frame",
                    "hasEmbeddedChat": True,
                    "fields": [
                        {"key": "headline", "label": "Titular", "type": "text", "default": "HOLA P7"}
                    ]
                }),
            )
            zf.writestr(
                f"{pack_id}/overlays/p7_stage/index.html",
                '<!DOCTYPE html><html><body data-scene="p7_stage"><span data-text-key="headline">HOLA P7</span></body></html>',
            )

        res = library_service.import_library_zip(
            buf.getvalue(), confirm_executable=True, overwrite=True
        )
        self.assertEqual(res.get("status"), "ok")

        # Verificar que style.css y shapes.css se compilaron automáticamente
        self.assertTrue((pack_dir / "styles" / "p7_neon" / "style.css").is_file())
        self.assertTrue((pack_dir / "shapes.css").is_file())

        # Verificar que scenes_catalog descubrió p7_stage en caliente sin tocar scenes.json
        sc = scenes_catalog.get_scene("p7_stage")
        self.assertIsNotNone(sc)
        self.assertEqual(sc["key"], "p7_stage")
        self.assertEqual(sc["defaultTheme"], "p7_neon")
        self.assertEqual(len(sc.get("fields") or []), 1)

        # Verificar que el manifiesto global sigue 100% válido
        self.assertEqual(theme_engine.validate_manifest(), [])

    def test_5_creator_guide_exists(self):
        guide = BASE_DIR / "docs" / "CREAR_PACKS_Y_WIDGETS.md"
        self.assertTrue(guide.is_file())
        txt = guide.read_text(encoding="utf-8")
        self.assertIn("overlay.json", txt)
        self.assertIn("widget.json", txt)
        self.assertIn("/common/oss-sdk.css", txt)


if __name__ == "__main__":
    unittest.main()
