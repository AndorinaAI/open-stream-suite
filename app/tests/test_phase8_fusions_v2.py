"""
tests/test_phase8_fusions_v2.py — Tests de contrato de Fase 8:
Fusions 2.0 (perfiles de stream con memberAppearances, activación en 1 clic,
tarjetas editables para escenas/widgets/alertas y exportación de Packs 100%
standalone sin symlinks).
"""

import io
import json
import shutil
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock

from aiohttp.test_utils import AioHTTPTestCase
from server.app import create_app
from server.config import BASE_DIR, LOCAL_AUTH_TOKEN
from server.services import (
    appearance_service,
    fusions_service,
    library_service,
    scenes_catalog,
    theme_engine,
    theme_manager,
)


class TestPhase8FusionsV2(AioHTTPTestCase):
    async def get_application(self):
        return create_app()

    def setUp(self):
        super().setUp()
        self.headers = {"X-Local-Token": LOCAL_AUTH_TOKEN}
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp_path = Path(self._tmp.name)
        self.fusions_file = self.tmp_path / "fusions_config.json"
        self.appearance_file = self.tmp_path / "appearance_state.json"
        self.themes_state_file = self.tmp_path / "themes_state.json"
        if theme_manager.THEMES_STATE_FILE.exists():
            shutil.copy2(theme_manager.THEMES_STATE_FILE, self.themes_state_file)

        self._patches = [
            mock.patch.object(fusions_service, "FUSIONS_FILE", self.fusions_file),
            mock.patch.object(appearance_service, "APPEARANCE_STATE_FILE", self.appearance_file),
            mock.patch.object(theme_manager, "THEMES_STATE_FILE", self.themes_state_file),
        ]
        for p in self._patches:
            p.start()

        self._exported_packs = []

    def tearDown(self):
        for pack_dir in self._exported_packs:
            if pack_dir and pack_dir.exists():
                shutil.rmtree(pack_dir, ignore_errors=True)
        if self._exported_packs:
            theme_manager.sync_common_themes_css()
        for p in reversed(self._patches):
            p.stop()
        self._tmp.cleanup()
        super().tearDown()

    async def test_1_fusion_persists_member_appearances_and_activates_profile_in_1_click(self):
        """Una fusión guarda memberAppearances para escenas, widgets y alertas y los activa en 1 clic."""
        create_res = await self.client.post(
            "/api/fusions",
            headers=self.headers,
            json={
                "id": "fusion_pro_stream",
                "name": "Pro Stream Hybrid",
                "icon": "⚡",
                "description": "Perfil completo de directo",
                "defaultTheme": "cyberpunk",
                "defaultShape": "gamer_mecha",
                "scenes": ["maker-desk", "chill"],
                "widgets": ["chat", "timer", "goal"],
                "alerts": ["card", "banner"],
                "memberAppearances": {
                    "scene:chill": {
                        "inheritGlobal": False,
                        "theme": "latte_caramel",
                        "shape": "cozy_polaroid",
                        "overrides": {"textPrimary": "#FFEEAA"},
                    },
                    "widget:timer": {
                        "inheritGlobal": False,
                        "theme": "maker",
                        "shape": "maker_blueprint",
                        "overrides": {"accentPrimary": "#00FFAA", "fontScale": 1.15},
                    },
                },
            },
        )
        self.assertEqual(create_res.status, 200)
        created = (await create_res.json())["fusion"]
        self.assertIn("scene:chill", created["memberAppearances"])
        self.assertEqual(
            created["memberAppearances"]["scene:chill"]["overrides"]["textPrimary"],
            "#FFEEAA",
        )

        # Guardar apariencia individual de un miembro adicional vía endpoint dedicado
        member_res = await self.client.post(
            "/api/fusions/fusion_pro_stream/member-appearance",
            headers=self.headers,
            json={
                "targetId": "alert:card",
                "appearance": {
                    "inheritGlobal": False,
                    "theme": "crimson_esport",
                    "shape": "gamer_arcade_retro",
                    "overrides": {"borderColor": "#FF0055", "glowIntensity": 85},
                },
                "applyLive": False,
            },
        )
        self.assertEqual(member_res.status, 200)
        member_data = await member_res.json()
        self.assertEqual(member_data["entry"]["theme"], "crimson_esport")
        self.assertEqual(member_data["entry"]["overrides"]["borderColor"], "#FF0055")

        # Activar el perfil completo de la fusión en 1 clic
        act_res = await self.client.post(
            "/api/fusions/fusion_pro_stream/activate", headers=self.headers, json={}
        )
        self.assertEqual(act_res.status, 200)
        act_data = await act_res.json()
        self.assertTrue(act_data["ok"])
        self.assertIn("maker-desk", act_data["appliedScenes"])
        self.assertIn("chill", act_data["appliedScenes"])
        self.assertIn("timer", act_data["appliedWidgets"])
        self.assertIn("card", act_data["appliedAlerts"])

        # Verificar resolución efectiva en appearance_service
        eff_desk = appearance_service.resolve_effective("scene:maker-desk")
        self.assertEqual(eff_desk["theme"], "cyberpunk")
        self.assertEqual(eff_desk["shape"], "gamer_mecha")

        eff_chill = appearance_service.resolve_effective("scene:chill")
        self.assertEqual(eff_chill["theme"], "latte_caramel")
        self.assertEqual(eff_chill["shape"], "cozy_polaroid")
        self.assertEqual(eff_chill["overrides"].get("textPrimary"), "#FFEEAA")

        eff_timer = appearance_service.resolve_effective("widget:timer")
        self.assertEqual(eff_timer["theme"], "maker")
        self.assertEqual(eff_timer["shape"], "maker_blueprint")
        self.assertEqual(eff_timer["overrides"].get("accentPrimary"), "#00FFAA")

        eff_alert = appearance_service.resolve_effective("alert:card")
        self.assertEqual(eff_alert["theme"], "crimson_esport")
        self.assertEqual(eff_alert["shape"], "gamer_arcade_retro")
        self.assertEqual(eff_alert["overrides"].get("borderColor"), "#FF0055")

    async def test_2_apply_appearance_batch_with_overrides(self):
        """POST /api/fusions/{id}/apply-appearance aplica tema, forma y overrides en lote."""
        await self.client.post(
            "/api/fusions",
            headers=self.headers,
            json={
                "id": "fusion_batch_test",
                "name": "Batch Fusion",
                "defaultTheme": "maker",
                "defaultShape": "maker_blueprint",
                "scenes": ["maker-desk"],
                "widgets": ["chat"],
                "alerts": ["card"],
            },
        )
        res = await self.client.post(
            "/api/fusions/fusion_batch_test/apply-appearance",
            headers=self.headers,
            json={
                "themeId": "cyberpunk",
                "shapeId": "gamer_mecha",
                "overrides": {"textPrimary": "#11FF99", "glowIntensity": 90},
            },
        )
        self.assertEqual(res.status, 200)
        data = await res.json()
        self.assertTrue(data["ok"])

        eff_chat = appearance_service.resolve_effective("widget:chat")
        self.assertEqual(eff_chat["theme"], "cyberpunk")
        self.assertEqual(eff_chat["shape"], "gamer_mecha")
        self.assertEqual(eff_chat["overrides"].get("textPrimary"), "#11FF99")

    async def test_3_export_fusion_as_standalone_pack_zero_symlinks_and_zip_ready(self):
        """export_fusion_as_pack genera un pack 100% standalone sin symlinks, hornea overrides y pasa validate_manifest."""
        await self.client.post(
            "/api/fusions",
            headers=self.headers,
            json={
                "id": "fusion_standalone_test",
                "name": "Standalone Zero Symlink",
                "icon": "🚀",
                "description": "Pack exportado autocontenido",
                "defaultTheme": "maker",
                "defaultShape": "original",
                "scenes": ["maker-desk", "chill"],
                "widgets": ["chat"],
                "alerts": ["card"],
                "memberAppearances": {
                    "scene:maker-desk": {
                        "inheritGlobal": False,
                        "theme": "maker",
                        "shape": "maker_blueprint",
                        "overrides": {
                            "textPrimary": "#FF4488",
                            "accentPrimary": "#33FFCC",
                        },
                    }
                },
            },
        )

        exp_res = await self.client.post(
            "/api/fusions/fusion_standalone_test/export-pack",
            headers=self.headers,
            json={"bakeOverrides": True},
        )
        self.assertEqual(exp_res.status, 200)
        exp_data = await exp_res.json()
        self.assertEqual(exp_data["status"], "ok")

        pack_id = exp_data["packId"]
        pack_dir = theme_manager.STREAMTHEMES_DIR / pack_id
        self._exported_packs.append(pack_dir)
        self.assertTrue(pack_dir.is_dir())

        # 1. CERO symlinks en todo el árbol del pack exportado
        symlinks = [p for p in pack_dir.rglob("*") if p.is_symlink()]
        self.assertEqual(symlinks, [], f"El pack exportado no debe tener symlinks: {symlinks}")

        # 2. pack.json válido y defaultShape real (!= 'original')
        manifest = json.loads((pack_dir / "pack.json").read_text(encoding="utf-8"))
        self.assertNotEqual(manifest.get("defaultShape"), "original")
        self.assertTrue((pack_dir / "shapes.css").is_file())

        # 3. Tema horneado con los overrides de la fusión
        self.assertIsNotNone(exp_data.get("bakedTheme"))
        baked_id = exp_data["bakedTheme"]
        self.assertTrue((pack_dir / "styles" / baked_id / "theme.json").is_file())
        self.assertTrue((pack_dir / "styles" / baked_id / "style.css").is_file())

        # 4. Cada escena copiada tiene su propio overlay.json con ID sin colisión
        for sc_name in exp_data["scenes"]:
            ov_dir = pack_dir / "overlays" / sc_name
            self.assertTrue((ov_dir / "index.html").is_file())
            self.assertTrue((ov_dir / "overlay.json").is_file())
            ov_meta = json.loads((ov_dir / "overlay.json").read_text(encoding="utf-8"))
            self.assertEqual(ov_meta["packId"], pack_id)
            self.assertNotIn(ov_meta["id"], ("maker-desk", "chill"))

        # 5. El motor de temas valida todos los manifiestos sin errores ni duplicados
        self.assertEqual(theme_engine.validate_manifest(), [])

        # 6. El pack exportado se puede empaquetar en .zip para compartir
        zip_bytes, filename = library_service.export_library_zip("pack", pack_id)
        self.assertTrue(filename.endswith(".zip"))
        with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as zf:
            names = zf.namelist()
            self.assertIn(f"{pack_id}/pack.json", names)
            self.assertIn(f"{pack_id}/shapes.css", names)

    def test_4_frontend_fusions_v2_ui_contracts(self):
        """13-fusions.js y api.js exponen las acciones de Fusions 2.0 y tarjetas editables para todos los miembros."""
        fusions_js = (BASE_DIR / "alerts" / "js" / "themes" / "13-fusions.js").read_text(encoding="utf-8")
        api_js = (BASE_DIR / "alerts" / "js" / "api.js").read_text(encoding="utf-8")

        for fn_name in (
            "activateFusionInLive",
            "openFusionMemberInspector",
            "assignMemberThemeInFusion",
            "assignMemberShapeInFusion",
            "exportFusionAsPack",
            "exportFusionAsZip",
            "widgetCardsHtml",
            "alertCardsHtml",
        ):
            self.assertIn(fn_name, fusions_js, f"Falta {fn_name} en 13-fusions.js")

        for api_method in (
            "activateFusion",
            "applyFusionAppearanceBatch",
            "saveFusionMemberAppearance",
            "exportFusionPack",
        ):
            self.assertIn(api_method, api_js, f"Falta {api_method} en api.js")


if __name__ == "__main__":
    unittest.main()

