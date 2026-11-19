#!/usr/bin/env python3
"""Suite de regresión para la Auditoría Exhaustiva v3 (Fases 1 a 5).

Verifica mediante contratos estáticos y de servicio que ninguna de las
incidencias detectadas en la auditoría limpia vuelva a ocurrir:
  - Fase 1: Inicialización de desplegables, acordeón de Alertas, desasignación ("")
            y tarjetas de MiniApps #3 (Shoutout+Promo) y #6 (Alertas).
  - Fase 2: Reactividad en vivo de Alertas (`appearance_change`), `data-oss-override`,
            herencia hermana `alert:card` <-> `alert:banner` y `#preview-stage`.
  - Fase 3: Adaptación de MiniApps (`chat`, `ticker`, `goal`, `timer`, `shoutout`, `promo`),
            aislamiento WS de `promo`, `previewSticky` y banner puente de tema activo.
  - Fase 4: Auto-Fit (`ResizeObserver`) en las 4 previsualizaciones y modo `?preview=true`
            en `/alerts/index.html`.
  - Fase 5: Cascada `--oss-*` en `shapes.css` de los 4 packs, transparencia de cámaras
            con `data-oss-panel` y compilación al día de `theme_engine`.
"""
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
APP = ROOT / "app"
if str(APP) not in sys.path:
    sys.path.insert(0, str(APP))

from server.services import theme_engine  # noqa: E402


class TestAuditV3Regressions(unittest.TestCase):
    """Contratos de regresión de las Fases 1–5."""

    # --- Fase 1: Desplegables, Ciclo de Vida y MiniApps #3 / #6 ---

    def test_fase1_dropdowns_and_accordion_lifecycle(self):
        comp_js = (APP / "alerts/js/component-themes.js").read_text(encoding="utf-8")
        layout_js = (APP / "alerts/js/alerts-studio/02a-layout-dom.js").read_text(encoding="utf-8")
        state_js = (APP / "alerts/js/alerts-studio/01-state-data.js").read_text(encoding="utf-8")
        panel_html = (APP / "alerts/panel.html").read_text(encoding="utf-8")

        self.assertIn("const anyEmpty = boxes.some(b => b.children.length === 0)", comp_js)
        self.assertIn("d.dataset.ossAccordionBound = '1'", comp_js)
        self.assertIn("const isAlertTarget = kind === 'alert' || id === 'alerts'", comp_js)
        self.assertIn("alert-themes-sync-both", layout_js)
        self.assertIn("this._initialized = true", state_js)
        self.assertIn("ComponentThemes.openColors('widget:promo'", panel_html)

    def test_fase1_fusions_and_backend_reset_sync(self):
        fusions_js = (APP / "alerts/js/themes/13-fusions.js").read_text(encoding="utf-8")
        theme_srv = (APP / "server/services/theme_service.py").read_text(encoding="utf-8")

        self.assertIn("const prevVal = themeSelect.value || currentActiveThemeId || 'maker'", fusions_js)
        self.assertIn("resolve_effective_appearance(canonical_tid, app_state)", theme_srv)
        self.assertIn('"type": "appearance_change"', theme_srv)

    # --- Fase 2: Sistema de Alertas y cambio de tema en vivo ---

    def test_fase2_alerts_live_appearance_and_override_attr(self):
        app_js = (APP / "common/oss-appearance.js").read_text(encoding="utf-8")
        ws_js = (APP / "alerts/js/overlay/04-ws-client.js").read_text(encoding="utf-8")
        shapes_js = (APP / "alerts/js/overlay/02b-alert-shapes.js").read_text(encoding="utf-8")
        preview_js = (APP / "alerts/js/alerts-studio/06-preview-test.js").read_text(encoding="utf-8")

        self.assertIn("setAttribute('data-oss-override', 'true')", app_js)
        self.assertIn("removeAttribute('data-oss-override')", app_js)
        self.assertIn("data.type === 'appearance_change'", ws_js)
        self.assertIn("AlertShapes.syncFromAppearance()", ws_js)
        self.assertIn("var sibling = type === 'banner' ? 'card' : 'banner'", shapes_js)
        self.assertIn("box.setAttribute('data-theme-archetype', previewArchetype)", preview_js)

    def test_fase2_shape_and_oss_tokens_in_skin_and_styles(self):
        styles_css = (APP / "common/styles.css").read_text(encoding="utf-8")
        skin_css = (APP / "common/oss-skin.css").read_text(encoding="utf-8")

        self.assertIn("var(--oss-bar-bg", skin_css)
        tokens_css = (APP / "common" / "oss-tokens.css").read_text(encoding="utf-8")
        self.assertIn("var(--override-panel-bg,", tokens_css)
        self.assertIn("var(--theme-panel-bg,", tokens_css)
        self.assertNotIn("var(--shape-surface-bg,", tokens_css)

    # --- Fase 3: Adaptación de MiniApps y Aislamiento de Promo ---

    def test_fase3_miniapps_theme_adaptation_and_promo_isolation(self):
        ticker_html = (APP / "widgets/ticker/index.html").read_text(encoding="utf-8")
        ticker_save = (APP / "widgets/ticker/panel/03-preview-save.js").read_text(encoding="utf-8")
        chat_css = (APP / "widgets/chat/style.css").read_text(encoding="utf-8")
        promo_net = (APP / "widgets/promo/js/network.js").read_text(encoding="utf-8")
        so_render = (APP / "widgets/shoutout/js/render.js").read_text(encoding="utf-8")
        pr_render = (APP / "widgets/promo/js/render.js").read_text(encoding="utf-8")
        miniapp_js = (APP / "alerts/js/widgets-core/01-miniapp.js").read_text(encoding="utf-8")

        self.assertIn('id="ticker-bottom-tier" data-oss-panel data-oss-shape-target', ticker_html)
        for input_id in ("cfg-ticker-border-color", "cfg-ticker-bg-color", "cfg-top-bg-type", "cfg-top-bg-color", "cfg-top-border-color", "cfg-ticker-brand-badge"):
            self.assertIn(input_id, ticker_save)
        self.assertIn("--chat-msg-radius", chat_css)
        self.assertIn("--chat-msg-clip", chat_css)
        self.assertIn("data.type === 'promo'", promo_net)
        self.assertNotIn("data.type === 'shoutout'", promo_net)
        self.assertIn("if (!isPreview && duration > 0)", so_render)
        self.assertIn("if (!isPreview && duration > 0)", pr_render)
        self.assertIn("injectMiniAppThemeBridgeBanner", miniapp_js)
        self.assertIn("resetMiniAppThemeToLocal", miniapp_js)

    # --- Fase 4: Auto-Fit en Previsualizaciones y Modo Preview de Alertas ---

    def test_fase4_previews_autofit_and_alerts_preview_mode(self):
        ws_js = (APP / "alerts/js/overlay/04-ws-client.js").read_text(encoding="utf-8")
        insp_js = (APP / "alerts/js/appearance-inspector.js").read_text(encoding="utf-8")
        pip_js = (APP / "alerts/js/widgets-core/04-pip-zoom.js").read_text(encoding="utf-8")
        studio_preview = (APP / "alerts/js/alerts-studio/06-preview-test.js").read_text(encoding="utf-8")
        modal_js = (APP / "alerts/js/themes/03a-editor-modal.js").read_text(encoding="utf-8")
        save_js = (APP / "alerts/js/themes/03b-editor-save.js").read_text(encoding="utf-8")

        self.assertIn("const isExplicitPreview = params.get('preview') === 'true'", ws_js)
        self.assertIn("preview-mode", ws_js)
        self.assertIn("WIDGET_NATURAL_WIDTHS", insp_js)
        self.assertIn("applyPipTransform", pip_js)
        self.assertIn("fitPreviewStage", studio_preview)
        self.assertIn("resolvePreviewScenePath", modal_js)
        self.assertIn("populateVisualEditorFields", modal_js)
        self.assertIn("scaleThemePreviewIframe", modal_js)
        self.assertIn("populateVisualEditorFields(currentEditingTheme)", save_js)

    # --- Fase 5: Packs, Overlays, Temas y Formas ---

    def test_fase5_packs_shapes_and_camera_transparency(self):
        self.assertFalse(theme_engine.is_stale(), "common/generated/shapes.css está desfasado")
        skin_css = (APP / "common/oss-skin.css").read_text(encoding="utf-8")
        ov_js = (APP / "common/overlay.js").read_text(encoding="utf-8")
        cozy_shapes = (APP / "streamthemes/Cozy_LoFi_Pack/shapes.css").read_text(encoding="utf-8")
        maker_shapes = (APP / "streamthemes/Maker_Theme_Pack/shapes.css").read_text(encoding="utf-8")
        oss_shapes = (APP / "streamthemes/Open_stream_Pack/shapes.css").read_text(encoding="utf-8")

        self.assertIn("[data-oss-cam][data-oss-panel]", skin_css)
        self.assertNotIn(".hud-top-bar, .game-tag-bar, .starting-top-bar", ov_js)
        # v4: los packs son datos; su shapes.css ya no trae piel de componente.
        for _css in (cozy_shapes, maker_shapes, oss_shapes):
            self.assertNotIn("!important", _css)
            self.assertNotIn("data-oss-panel", _css)


if __name__ == "__main__":
    unittest.main()
