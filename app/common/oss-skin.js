/**
 * Open Stream Suite — Resolutor de skin para widgets y alertas.
 *
 * Convierte el tema asignado en `data-theme-archetype` sobre el <body>, que es
 * lo que activa la familia de tokens `--skin-*` (geometría, adornos y
 * tipografía por arquetipo) y con ella la capa `common/oss-skin.css`.
 *
 * El mapa `tema -> arquetipo` lo publica el servidor en `config.js`
 * (`themeArchetypes`), derivado de `streamthemes/<Pack>/styles/<tema>`: cualquier
 * pack o tema nuevo queda resuelto automáticamente, sin listas ni código por
 * componente.
 *
 * API:
 *   OSSSkin.apply(theme, archetype?)   // fija tema + arquetipo (archetype manda)
 *   OSSSkin.clear()                    // quita el skin (vuelve al aspecto base)
 *   OSSSkin.archetype(theme)           // arquetipo de un tema, o null
 */
window.OSSSkin = (function () {
  function cfg() { return window.OSS_CONFIG || {}; }

  var BUILTIN_SHAPE_ARCHETYPES = {
    cozy_polaroid: 'cozy',
    cozy_canvas: 'cozy',
    cozy_soft: 'cozy',
    fantasy_parchment: 'cozy',
    vintage_crt_monitor: 'cozy',
    gamer_mecha: 'gamer',
    gamer_tactical_hud: 'gamer',
    gamer_stealth: 'gamer',
    gamer_hex_shield: 'gamer',
    gamer_cyber_glitch: 'gamer',
    gamer_arcade_retro: 'gamer',
    fantasy_runic_stone: 'gamer',
    gothic_vampire: 'gamer',
    maker_blueprint: 'maker',
    maker_workbench: 'maker',
    maker_circuit_pcb: 'maker',
    openstream_glass: 'openstream',
    openstream_studio: 'openstream',
    comic_manga_action: 'openstream',
    pop_synth_neon: 'openstream',
    minimal_ghost: 'minimal',
    minimal: 'minimal'
  };

  function archetype(theme) {
    if (!theme) return null;
    var boot = (window.ThemeBootstrap && ThemeBootstrap.current && ThemeBootstrap.current()) || {};
    var map = cfg().themeArchetypes || boot.themeArchetypes || {};
    return map[theme] || null;
  }

  function shapeArchetype(shape) {
    if (!shape || shape === 'original' || shape === 'auto') return null;
    var boot = (window.ThemeBootstrap && ThemeBootstrap.current && ThemeBootstrap.current()) || {};
    var dynMap = cfg().shapeArchetypes
      || ((cfg().themeCatalog || {}).shapeArchetypes)
      || boot.shapeArchetypes
      || {};
    return dynMap[shape] || BUILTIN_SHAPE_ARCHETYPES[shape] || null;
  }

  function apply(theme, archetypeOverride, shapeOverride) {
    var body = document.body;
    if (!body) return null;
    if (shapeOverride !== undefined) {
      if (shapeOverride && shapeOverride !== 'auto') body.setAttribute('data-theme-shape', shapeOverride);
      else body.removeAttribute('data-theme-shape');
    }
    var activeShape = shapeOverride !== undefined ? shapeOverride : body.getAttribute('data-theme-shape');
    var fromShape = shapeArchetype(activeShape);
    // El arquetipo estructural sale SIEMPRE primero de la Forma elegida;
    // solo cae al override/tema cuando no hay forma física o es 'original'.
    var arch = fromShape || archetypeOverride || archetype(theme);
    if (theme) body.setAttribute('data-theme', theme);
    else body.removeAttribute('data-theme');
    if (arch) body.setAttribute('data-theme-archetype', arch);
    else body.removeAttribute('data-theme-archetype');
    return arch;
  }

  function clear() {
    var body = document.body;
    if (!body) return;
    body.removeAttribute('data-theme');
    body.removeAttribute('data-theme-archetype');
  }

  /** ¿El arquetipo declarado por el tema es alguno de los conocidos?
   *  Se resuelve con el catalogo publicado por el servidor: un arquetipo nuevo
   *  aparece solo (antes estaba hardcodeado a los cuatro de fabrica). */
  function isKnown(arch) {
    if (!arch) return false;
    var atmo = ((cfg().themeCatalog || {}).archetypeAtmosphere) || {};
    if (Object.prototype.hasOwnProperty.call(atmo, arch)) return true;
    var packs = ((cfg().themeCatalog || {}).packs) || [];
    for (var i = 0; i < packs.length; i++) {
      if (packs[i] && packs[i].archetype === arch) return true;
    }
    return arch === 'cozy' || arch === 'gamer' || arch === 'maker' || arch === 'openstream' || arch === 'minimal';
  }

  /* ------------------------------------------------------------------
     AUTO-ETIQUETA DE TEXTOS (`data-text-key`)
     `dom-injector.js` ya sabe APLICAR los textos por `data-text-key`, pero
     solo los elementos que ya traian el atributo eran editables (~180 textos
     del producto se quedaban fuera). Aqui se generan las claves que faltan:

       * clave estable y legible: `<escena>.<tag>[.<clase>]#<n>`;
       * no pisa una clave manual existente;
       * respeta `common/overlay/static-texts.json` (selectores y patrones:
         relojes, telemetria, iconos) y la marca explicita `data-oss-static`;
       * idempotente: ejecutarla dos veces no cambia nada.
     ------------------------------------------------------------------ */
  var staticRules = null;

  function loadStaticRules() {
    if (staticRules) return Promise.resolve(staticRules);
    var url = '/common/overlay/static-texts.json';
    return fetch(url, { cache: 'no-store' })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) { staticRules = (data && typeof data === 'object') ? data : {}; return staticRules; })
      .catch(function () { staticRules = {}; return staticRules; });
  }

  function matchesAny(el, selectors) {
    for (var i = 0; i < selectors.length; i++) {
      try {
        if (el.matches(selectors[i]) || el.closest(selectors[i])) return true;
      } catch (e) { /* selector invalido: se ignora */ }
    }
    return false;
  }

  function textMatchesAny(text, patterns) {
    for (var i = 0; i < patterns.length; i++) {
      try {
        if (new RegExp(patterns[i]).test(text)) return true;
      } catch (e) { /* patron invalido: se ignora */ }
    }
    return false;
  }

  function isStaticText(el, text, rules) {
    if (el.hasAttribute('data-oss-static')) return true;
    if (matchesAny(el, rules.selectors || [])) return true;
    return textMatchesAny(text, rules.textPatterns || []);
  }

  function textKeyFor(el, scene, counters) {
    var tag = (el.tagName || 'el').toLowerCase();
    var cls = String(el.className || '').split(/\s+/).filter(Boolean)[0] || '';
    var base = scene + '.' + tag + (cls ? '.' + cls : '');
    counters[base] = (counters[base] || 0) + 1;
    return base + '#' + counters[base];
  }

  function autoTagTexts(root) {
    root = root || document.body;
    if (!root) return 0;
    var rules = staticRules || { selectors: ['[data-oss-static]'], textPatterns: [] };
    var scene = window.__CURRENT_SCENE_KEY__ || (document.body && document.body.dataset.scene) || 'scene';
    var counters = {};
    var tagged = 0;
    var elements = root.querySelectorAll('*');
    for (var i = 0; i < elements.length; i++) {
      var el = elements[i];
      if (el.hasAttribute('data-text-key')) continue;
      if (el.closest('script, style, textarea, pre, code, svg')) continue;
      // Solo hojas: un contenedor con hijos no es un texto editable.
      var hasElementChild = false;
      for (var c = 0; c < el.childNodes.length; c++) {
        if (el.childNodes[c].nodeType === 1) { hasElementChild = true; break; }
      }
      if (hasElementChild) continue;
      var text = (el.textContent || '').trim();
      if (text.length < 2 || text.length > 220) continue;
      if (isStaticText(el, text, rules)) continue;
      el.setAttribute('data-text-key', textKeyFor(el, scene, counters));
      tagged++;
    }
    return tagged;
  }

  // Carga temprana de las reglas; si aun no han llegado, autoTagTexts usa el
  // fallback minimo y una segunda pasada con las reglas reales es inocua.
  loadStaticRules().then(function () {
    if (document.body) autoTagTexts(document.body);
  });

  return {
    apply: apply,
    clear: clear,
    archetype: archetype,
    shapeArchetype: shapeArchetype,
    isKnown: isKnown,
    autoTagTexts: autoTagTexts,
    loadStaticRules: loadStaticRules,
    get current() { return document.body ? document.body.getAttribute('data-theme-archetype') : null; },
    get map() { return cfg().themeArchetypes || {}; },
    get shapeMap() { return cfg().shapeArchetypes || ((cfg().themeCatalog || {}).shapeArchetypes) || BUILTIN_SHAPE_ARCHETYPES; }
  };
})();
