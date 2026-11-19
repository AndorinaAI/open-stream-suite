"""Contrato de la capa de skin de componentes (tokens -> apariencia).

Fija el objetivo arquitectónico del sistema: **un componente se programa con su
aspecto base** y adopta el skin que se le asigne sin escribir CSS propio;
**un tema nuevo solo declara tokens** y llega a widgets y alertas a la vez
(el catálogo y el mapa de arquetipos salen de disco, así que también aparece
solo en los menús del panel).

Regresión de esta ronda: los widgets y alertas recibían solo los colores del
pack (`--color-*`) porque nadie les ponía `data-theme-archetype`, la familia
`--skin-*` que sí usaban las escenas; y las alertas además perdían
`?theme=`/`?shape=` de la URL al arrancar.
"""
import re
import unittest
from pathlib import Path

from server.config import BASE_DIR
from server.services.overlay_service import build_config_payload
from server.services.theme_manager import get_theme_archetype_map

APP = Path(BASE_DIR)
WIDGETS = ["chat", "goal", "promo", "shoutout", "ticker", "timer"]
COMPONENTS = [(f"widgets/{w}/index.html", w) for w in WIDGETS] + [("alerts/index.html", "alerts")]
HOOKS = ("data-oss-shape-target", "data-oss-panel")
ARCHETYPES = ("cozy", "gamer", "maker", "openstream", "minimal")
# Propiedades donde el `!important` es intencionado (marco y decoración): la
# apariencia asignada manda sobre el aspecto base, que varios widgets aplican
# con CSS inyectado o estilos en línea.
# Selectores de CONTENIDO de widget (no compiten con la forma fisica).
CONTENT_SELECTORS = (".chat-msg", ".prompter-item", ".goal-item", ".shoutout-card-body")
IMPORTANT_ALLOWED = ("border-width", "border-style", "border-color", "box-shadow",
                     "background-color", "background-image", "background-position",
                     "background-size", "background-repeat",
                     # Overrides del usuario (--widget-*): igual que el tema,
                     # deben ganar al CSS base que el widget inyecta en
                     # `#custom-user-css` y a sus estilos en línea.
                     "font-family", "font-size", "color")
# El radio y el recorte NO pueden llevarlo: la forma física debe seguir ganando.
IMPORTANT_FORBIDDEN = ("border-radius", "clip-path")


def rules(css_text: str):
    """Reglas (selector, cuerpo) del CSS, sin comentarios."""
    clean = re.sub(r"/\*.*?\*/", "", css_text, flags=re.S)
    return re.findall(r"([^{}]+)\{([^{}]*)\}", clean)


def archetype_block(styles_css: str, archetype: str) -> str:
    """Cuerpo del bloque `[data-theme-archetype="<arch>"]` de styles.css."""
    clean = re.sub(r"/\*.*?\*/", "", styles_css, flags=re.S)
    for selector, body in rules(clean):
        if f'[data-theme-archetype="{archetype}"]' in selector:
            return body
    return ""

class TestComponentSkinContract(unittest.TestCase):
    def setUp(self):
        self.css = (APP / "common" / "oss-skin.css").read_text(encoding="utf-8")
        self.skin_js = (APP / "common" / "oss-skin.js").read_text(encoding="utf-8")
        self.styles = (APP / "common" / "styles.css").read_text(encoding="utf-8")

    def test_1_todos_los_componentes_cargan_la_capa(self):
        for rel, name in COMPONENTS:
            html = (APP / rel).read_text(encoding="utf-8")
            self.assertIn("common/oss-skin.css", html, f"{name}: no carga la capa de skin")
            self.assertIn("common/oss-skin.js", html, f"{name}: no carga el resolutor de skin")

    def test_2_todos_los_componentes_exponen_hook_universal(self):
        for rel, name in COMPONENTS:
            html = (APP / rel).read_text(encoding="utf-8")
            self.assertTrue(any(h in html for h in HOOKS),
                            f"{name}: su raíz no declara hook universal {HOOKS}")

    def test_3_la_capa_solo_actua_con_skin_asignado(self):
        # Contrato v3: la guarda es tema/forma/override (no arquetipo). Sin
        # ninguno asignado no existe regla y el componente conserva su base.
        for selector, _ in rules(self.css):
            if "no-animations" in selector:
                continue
            self.assertIn("body[data-theme", selector,
                          f"regla sin skin asignado (aplicaría siempre): {selector.strip()[:60]}")

    def test_4_la_capa_consume_el_contrato_de_tokens(self):
        # La skin consume la cascada unificada --oss-* (+ decoracion/badges).
        for token in ("--oss-panel-bg", "--oss-panel-radius", "--oss-panel-clip",
                      "--oss-border-color", "--oss-border-width", "--oss-border-style",
                      "--oss-text-primary", "--oss-accent-primary", "--oss-glow",
                      "--oss-panel-shadow", "--oss-font-body", "--oss-font-display",
                      "--skin-panel-decor", "--skin-badge-radius", "--skin-pill-radius",
                      "--skin-frame-radius"):
            self.assertIn(token, self.css, f"la capa no consume {token}")

    def test_5_las_formas_fisicas_siguen_mandando(self):
        # La forma gana por la cascada de tokens: --shape-* antes que --skin-*.
        self.assertIn("var(--oss-panel-radius)", self.css)
        tokens = (APP / "common" / "oss-tokens.css").read_text(encoding="utf-8")
        self.assertIn("var(--shape-panel-radius", tokens)
        self.assertLess(tokens.index("--shape-panel-radius"), tokens.index("--skin-panel-radius"))

    def test_8_el_tema_puede_afinar_la_geometria(self):
        # Precedencia forma > arquetipo > tema > base, resuelta en tokens.
        self.assertIn("var(--oss-panel-radius)", self.css)
        self.assertIn("var(--skin-badge-radius", self.css)
        tokens = (APP / "common" / "oss-tokens.css").read_text(encoding="utf-8")
        self.assertIn("var(--skin-panel-radius, 12px)", tokens)

    def test_6_important_solo_en_marco_y_decoracion(self):
        for selector, body in rules(self.css):
            if any(sel in selector for sel in CONTENT_SELECTORS):
                # El widget inyecta su estilo base con !important en
                # `#custom-user-css`; para que el tema gane hace falta !important.
                continue
            for prop in re.findall(r"([a-z-]+)\s*:[^;]*!important", body):
                self.assertNotIn(prop, IMPORTANT_FORBIDDEN,
                                 f"{prop} con !important bloquearía la forma física")
                self.assertIn(prop, IMPORTANT_ALLOWED,
                              f"{prop} con !important no está justificado en la capa")

    def test_7_el_arquetipo_declara_decoracion_de_componente(self):
        """Los tokens de decoración viven en el manifiesto, no en `styles.css`.

        Antes estaban en los dos sitios y el bloque de `styles.css` pisaba al
        generado: editar `archetypes.json` no cambiaba nada.
        """
        from server.services import theme_engine

        archetypes = theme_engine.load_archetypes()
        generated = (APP / "common" / "generated" / "archetypes.css").read_text(encoding="utf-8")
        for arch in ARCHETYPES:
            self.assertIn(arch, archetypes, f"archetypes.json: falta el arquetipo {arch}")
            # La decoración vive en `skin` (lo que aporta el arquetipo como
            # skin), no en `tokens` (la geometría base). El generador emite las
            # dos familias en el mismo bloque.
            tokens = {**archetypes[arch].tokens, **archetypes[arch].skin}
            for token in ("--skin-panel-decor", "--skin-panel-decor-position",
                          "--skin-panel-decor-size", "--skin-panel-decor-repeat"):
                self.assertIn(token, tokens, f"arquetipo {arch}: falta {token} en el manifiesto")
                self.assertIn(token, generated, f"arquetipo {arch}: el generado no publica {token}")
        # Una sola fuente de verdad: `styles.css` no vuelve a declararlos.
        self.assertNotIn("--skin-panel-decor:", self.styles,
                         "los tokens --skin-* han vuelto a duplicarse en styles.css")

    def test_8_el_mapa_de_arquetipos_sale_de_disco(self):
        on_disk = {d.name for d in (APP / "streamthemes").glob("*/styles/*") if d.is_dir()}
        mapping = get_theme_archetype_map()
        self.assertEqual(on_disk, set(mapping),
                         "todo tema del disco debe resolver arquetipo (menús automáticos)")
        self.assertTrue(on_disk, "no se encontraron temas en disco")
        for theme, arch in mapping.items():
            self.assertIn(arch, ARCHETYPES, f"{theme}: arquetipo desconocido {arch}")

    def test_9_config_js_publica_el_mapa(self):
        payload = build_config_payload({})
        self.assertIn("themeArchetypes", payload, "config.js no publica el mapa de arquetipos")
        self.assertEqual(payload["themeArchetypes"], get_theme_archetype_map())

    def test_12_el_acento_del_pack_gana_sin_shim(self):
        """Contrato v3: sin parche de adopcion de color.

        El acento del widget sale de la cascada de tokens (--oss-accent-primary);
        el render solo estampa color por ítem cuando la meta trae color PROPIO
        (edición independiente). El shim adoptThemeColors se retiró.
        """
        self.assertNotIn("adoptThemeColors", self.skin_js)
        self.assertNotIn("THEME_COLOR_AXES", self.skin_js)
        goal = (APP / "widgets" / "goal" / "js" / "render.js").read_text(encoding="utf-8")
        self.assertIn("if (g.color) itemDiv.style.setProperty('--goal-item-color'", goal)
        tokens = (APP / "common" / "oss-tokens.css").read_text(encoding="utf-8")
        self.assertIn("--oss-accent-primary", tokens)

    def test_13_los_widgets_pintan_el_fondo_del_tema(self):
        """Un widget con tema cozy no puede conservar el gris del maker.

        Los widgets fijaban su fondo en su propio `style.css`; con el tema
        asignado manda `--color-panel-bg`. Se acota con `data-oss-widget` para
        no tocar escenas ni alertas.
        """
        css = (APP / "common" / "oss-skin.css").read_text(encoding="utf-8")
        self.assertIn("[data-oss-widget]", css)
        self.assertIn("--oss-panel-bg", css)
        tokens = (APP / "common" / "oss-tokens.css").read_text(encoding="utf-8")
        self.assertIn("color-mix", tokens, "se pierde la opacidad configurada")
        widget_theme = (APP / "common" / "widget-theme.js").read_text(encoding="utf-8")
        self.assertIn("data-oss-widget", widget_theme,
                      "widget-theme.js no marca el widget en el body")

    def test_10_los_aplicadores_conectan_el_skin(self):
        self.assertIn("window.OSSSkin", self.skin_js)
        self.assertIn("data-theme-archetype", self.skin_js)
        widget_theme = (APP / "common" / "widget-theme.js").read_text(encoding="utf-8")
        self.assertIn("OSSSkin.apply", widget_theme, "widget-theme.js no aplica el skin")
        alert_shapes = (APP / "alerts" / "js" / "overlay" / "02b-alert-shapes.js").read_text(encoding="utf-8")
        self.assertIn("OSSSkin.apply", alert_shapes, "las alertas no aplican el skin")

    def test_11_las_alertas_respetan_theme_y_shape_de_la_url(self):
        alert_shapes = (APP / "alerts" / "js" / "overlay" / "02b-alert-shapes.js").read_text(encoding="utf-8")
        self.assertIn("applyUrlOverrides", alert_shapes)
        self.assertIn("URLSearchParams", alert_shapes)
        self.assertIn("isLocked", alert_shapes)
        ws = (APP / "alerts" / "js" / "overlay" / "04-ws-client.js").read_text(encoding="utf-8")
        self.assertIn("isLocked", ws, "el WS debe respetar el lock de la URL")


if __name__ == "__main__":
    unittest.main(verbosity=2)
