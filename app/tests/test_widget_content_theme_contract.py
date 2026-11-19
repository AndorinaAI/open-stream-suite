#!/usr/bin/env python3
"""Contrato de "el tema llega al contenido de los widgets" (Fase 5).

El bug: solo se pintaba el contenedor (`.chat-container`, `.timer-card`). Los
mensajes, filas y tarjetas seguian con el estilo base del widget, asi que
aplicar un tema no se notaba.

La guarda `body[data-theme-archetype][data-oss-widget]` garantiza que SIN tema
no exista ni una regla: el comportamiento actual queda intacto (eso lo demuestra
`docs/regression/widget-content-metrics.json`).
"""
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
APP = ROOT / "app"
if str(APP) not in sys.path:
    sys.path.insert(0, str(APP))

SKIN_CSS = APP / "common" / "oss-skin.css"
SKIN_JS = APP / "common" / "oss-skin.js"
SNAPSHOT = APP / "docs" / "regression" / "widget-content-metrics.json"
EVIDENCE = APP / "docs" / "regression" / "widget-content-metrics-after.md"

WIDGETS = ("chat", "goal", "ticker", "shoutout", "promo", "timer")
CONTENT_RULES = (
    ".chat-msg",
    ".prompter-item",
    ".goal-item",
    ".shoutout-card-body",
)


class TestWidgetContentTheme(unittest.TestCase):
    def setUp(self):
        self.css = SKIN_CSS.read_text(encoding="utf-8")
        self.js = SKIN_JS.read_text(encoding="utf-8")

    def test_1_hay_regla_de_contenido_con_guarda(self):
        import re
        for sel in CONTENT_RULES:
            self.assertIn(sel, self.css, f"falta la regla de contenido para {sel}")
        # todas las reglas de contenido exigen widget + (tema/forma/override)
        clean = re.sub(r"/\*.*?\*/", "", self.css, flags=re.S)
        for selector, _body in re.findall(r"([^{}]+)\{([^{}]*)\}", clean):
            if any(sel in selector for sel in CONTENT_RULES):
                self.assertIn("[data-oss-widget]", selector,
                              f"regla de contenido sin guarda: {selector.strip()[:80]}")

    def test_2_usa_tokens_y_no_colores_literales(self):
        import re
        idx = self.css.lower().index("contenido de widgets")
        block = self.css[idx:]
        for token in ("--oss-panel-radius", "--oss-panel-bg", "--oss-border-color", "--oss-font-body"):
            self.assertIn(token, block, f"el contenido no consume {token}")
        rules = re.findall(r"\[data-oss-widget\][^{]*\{[^}]*\}", self.css)
        self.assertTrue(rules, "no se encontraron reglas de contenido")
        for rule in rules:
            sin_fallbacks = re.sub(r"var\([^()]*(?:\([^()]*\)[^()]*)*#[0-9A-Fa-f]{3,8}[^()]*\)", "var()", rule)
            self.assertIsNone(re.search(r"#[0-9A-Fa-f]{3,8}\b", sin_fallbacks),
                              f"color literal en regla de contenido: {rule[:80]}")

    def test_3_el_contenido_se_tematiza_solo_por_css(self):
        # Contrato v3: sin shim JS. El contenido lo viste la skin (CSS) y el
        # motor ya no declara scopes ni marcadores muertos.
        self.assertNotIn("adoptWidgetContentStyles", self.js)
        self.assertNotIn("CONTENT_THEME_SCOPES", self.js)
        for sel in CONTENT_RULES:
            self.assertIn(sel, self.css, f"la skin no viste {sel}")

    def test_4_sin_marcador_muerto_en_el_motor(self):
        # El atributo data-oss-content-theme era un marcador que ningun CSS
        # consumia; tras el rebuild no debe quedar en el motor.
        self.assertNotIn("data-oss-content-theme", self.js)

    def test_5_la_evidencia_de_regresion_existe(self):
        self.assertTrue(SNAPSHOT.is_file(), "falta el snapshot de metricas")
        data = json.loads(SNAPSHOT.read_text(encoding="utf-8"))
        widgets = data.get("widgets") or {}
        self.assertEqual(set(WIDGETS), set(widgets), "el snapshot no cubre los 6 widgets")
        for widget, states in widgets.items():
            self.assertEqual({"none", "maker", "cozy"}, set(states), f"{widget}: faltan estados")
            # sin tema: estilo base del widget (sin tocar)
            self.assertNotIn("error", states["none"], f"{widget}/none fallo al medir")
            # con tema: el contenido ya no es el estilo base
            self.assertNotEqual(states["none"], states["cozy"],
                                f"{widget}: el tema no cambia el contenido")
        self.assertTrue(EVIDENCE.is_file(), "falta el informe antes->despues")


if __name__ == "__main__":
    unittest.main()
