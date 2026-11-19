"""Contrato de la separación contenido / aspecto en los widgets.

Un `preset` es una **plantilla de contenido** (qué meta, qué anuncio, qué
frase). El aspecto lo define el tema del pack. Antes cada preset llevaba dentro
un look completo con colores fijos, así que aplicar una plantilla machacaba el
tema.

El aspecto del usuario vive en `styleOverrides`, que
`common/widget-overrides.js` traduce a variables `--widget-*`.
"""
import json
import unittest
from pathlib import Path

from server.config import BASE_DIR

APP = Path(BASE_DIR)
WIDGETS = ["chat", "goal", "promo", "shoutout", "ticker", "timer"]
VISUAL_KEYS = (
    "shape", "bgType", "bgColor", "bgGradient", "bgOpacity",
    "borderStyle", "borderWidth", "borderColor", "borderRadius",
    "accentColor", "glowIntensity", "fontFamily", "fontSize",
    "barColorStart", "barColorEnd", "barPattern", "barHeight",
    "animation", "textColor",
)
OVERRIDE_KEYS = (
    "accentColor", "bgColor", "bgOpacity", "borderColor", "borderWidth",
    "borderStyle", "glowIntensity", "fontFamily", "fontSize",
    "barPattern", "barHeight",
)


def _config(widget):
    return json.loads((APP / "widgets" / widget / "config.json").read_text(encoding="utf-8"))


class ContentAspectSeparationContract(unittest.TestCase):
    def test_no_visual_keys_in_presets(self):
        """Ningún preset puede volver a llevar aspecto."""
        for w in WIDGETS:
            for preset in (_config(w).get("presets") or []):
                found = [k for k in VISUAL_KEYS if k in preset]
                self.assertEqual(
                    found, [],
                    f"{w}/{preset.get('id')}: el preset lleva claves visuales {found}",
                )

    def test_style_overrides_exists(self):
        for w in WIDGETS:
            data = _config(w)
            self.assertIn("styleOverrides", data,
                          f"{w}: falta styleOverrides")
            self.assertIsInstance(data["styleOverrides"], dict)

    def test_overrides_only_use_known_keys(self):
        for w in WIDGETS:
            for key in (_config(w).get("styleOverrides") or {}):
                self.assertIn(key, OVERRIDE_KEYS,
                              f"{w}: '{key}' no tiene variable --widget-* asociada")


class OverridesLayerContract(unittest.TestCase):
    def test_mapping_is_complete(self):
        # v4: el mapeo override->variable vive en el backend unificado
        # (appearance_service), no en un módulo JS por widget.
        py = (APP / "server/services/appearance_service.py").read_text(encoding="utf-8")
        self.assertIn("def overrides_to_css_vars", py)
        for key in ("accentPrimary", "borderColor", "panelBg", "panelOpacity",
                    "borderWidth", "glowIntensity", "fontScale"):
            self.assertIn(f'"{key}"', py, f"falta {key} en el mapeo unificado")
        for var in ("--override-accent-primary", "--override-border-color", "--override-panel-bg"):
            self.assertIn(var, py, f"falta {var} en el mapeo unificado")

    def test_css_consumes_override_variables(self):
        # Contrato v3: el aspecto independiente vive en la cascada unica de
        # tokens (--override-* > --widget-* > --shape-* > --theme-*).
        css = (APP / "common" / "oss-tokens.css").read_text(encoding="utf-8")
        for var in ("--widget-border", "--widget-bg", "--widget-font", "--widget-accent"):
            self.assertIn(var, css, f"oss-tokens.css no consume {var}")

    def test_no_overrides_means_no_change(self):
        """Sin `--widget-*`/`--override-*` definidas, la cadena cae al tema."""
        css = (APP / "common" / "oss-tokens.css").read_text(encoding="utf-8")
        self.assertIn("var(--widget-border,", css)
        self.assertIn("var(--widget-bg,", css)
        self.assertIn("var(--theme-panel-bg,", css)


if __name__ == "__main__":
    unittest.main()
