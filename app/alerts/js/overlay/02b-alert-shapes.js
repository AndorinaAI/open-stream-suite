/**
 * Formas y apariencia unificada de alertas (`alert:card` y `alert:banner`):
 *  - 9 formas genéricas (`OSSShape` inline) + formas físicas de Pack (`data-theme-shape`, incluida `minimal_ghost`).
 *  - Arquetipo estructural resuelto por Forma primero (`OSSSkin.apply(theme, undefined, shape)`).
 *  - Overrides granulares independientes (`--override-*`) por tipo (`card` vs `banner`) vía `OSSAppearance`.
 */
window.AlertShapes = (function () {
  var assigned = { card: null, banner: null };
  var themes = { card: null, banner: null };
  var explicit = { card: false, banner: false };
  var overrides = { card: {}, banner: {} };
  var globalTheme = null;
  var globalShape = null;
  var locked = false;

  function node(type) {
    return document.getElementById(type === 'banner' ? 'banner-alert-root' : 'alert-card');
  }

  function isGeneric(shape) {
    return !!(window.OSSShape && OSSShape.shapes.indexOf(shape) !== -1);
  }

  function clearBodyShape() {
    if (document.body.hasAttribute('data-theme-shape')) {
      document.body.removeAttribute('data-theme-shape');
    }
  }

  function apply(type, shape) {
    var el = node(type);
    if (!el) return;
    if (window.OSSShape) OSSShape.clear(el);
    clearBodyShape();
    var sibling = type === 'banner' ? 'card' : 'banner';
    var effShape = shape || (!explicit[type] ? globalShape : null) || assigned[sibling] || null;
    if (!effShape || effShape === 'original') return;
    if (isGeneric(effShape)) {
      if (window.OSSShape) OSSShape.apply(el, effShape);
      return;
    }
    document.body.setAttribute('data-theme-shape', effShape);
  }

  function set(type, shape) {
    assigned[type] = (shape && shape !== 'original') ? shape : null;
  }

  function setOverrides(type, ov) {
    overrides[type] = (ov && typeof ov === 'object') ? Object.assign({}, ov) : {};
  }

  function applyAssigned(type) {
    apply(type, assigned[type]);
  }

  function applyOverridesFor(type) {
    if (window.OSSAppearance && typeof OSSAppearance.applyOverrides === 'function') {
      OSSAppearance.applyOverrides(overrides[type] || {});
    }
  }

  function syncFromAppearance() {
    if (!window.OSSAppearance || typeof OSSAppearance.resolveEffective !== 'function') return false;
    var st = OSSAppearance.getState() || {};
    var g = st.global || {};
    globalTheme = g.enabled ? (g.theme || null) : null;
    globalShape = (g.enabled && g.shape && g.shape !== 'original') ? g.shape : null;

    ['card', 'banner'].forEach(function (t) {
      var eff = OSSAppearance.resolveEffective('alert:' + t);
      explicit[t] = !eff.inheritGlobal;
      themes[t] = !eff.inheritGlobal ? (eff.theme || null) : null;
      assigned[t] = (eff.shape && eff.shape !== 'original') ? eff.shape : null;
      overrides[t] = eff.overrides || {};
    });
    return true;
  }

  function configure(cfg) {
    cfg = cfg || {};
    if (cfg.appearanceState && window.OSSAppearance && typeof OSSAppearance.setState === 'function') {
      OSSAppearance.setState(cfg.appearanceState);
      syncFromAppearance();
    } else {
      var ot = cfg.overlayThemes || {};
      var os = cfg.overlayShapes || {};
      var oe = cfg.overlayThemeExplicit || {};
      themes.card = ot['alert:card'] || null;
      themes.banner = ot['alert:banner'] || null;
      assigned.card = (os['alert:card'] && os['alert:card'] !== 'original') ? os['alert:card'] : null;
      assigned.banner = (os['alert:banner'] && os['alert:banner'] !== 'original') ? os['alert:banner'] : null;
      explicit.card = !!oe['alert:card'] || !!themes.card;
      explicit.banner = !!oe['alert:banner'] || !!themes.banner;
      overrides.card = {};
      overrides.banner = {};
      globalTheme = cfg.globalThemeActive ? (cfg.activeTheme || null) : null;
      globalShape = null;
    }
    applyUrlOverrides();
  }

  /**
   * `?theme=` / `?shape=` / `?lock=1` en la URL de OBS cuentan como asignación
   * explícita y congelan el aspecto si se pide lock.
   */
  function applyUrlOverrides() {
    try {
      var p = new URLSearchParams(window.location.search);
      var theme = p.get('theme');
      var shape = p.get('shape');
      if (theme) {
        themes.card = theme;
        themes.banner = theme;
        explicit.card = true;
        explicit.banner = true;
      }
      if (shape) {
        var cleanShape = shape === 'original' ? null : shape;
        assigned.card = cleanShape;
        assigned.banner = cleanShape;
      }
      if (p.get('lock') === '1' || p.get('lockTheme') === '1') locked = true;
    } catch (e) {}
  }

  function visibleType() {
    var banner = document.getElementById('banner-alert-root');
    if (banner && (banner.classList.contains('visible') || getComputedStyle(banner).display !== 'none')) {
      return 'banner';
    }
    var card = document.getElementById('alert-card');
    if (card && card.classList.contains('visible')) return 'card';
    return null;
  }

  function setTheme(type, theme, isExplicit) {
    themes[type] = theme || null;
    explicit[type] = isExplicit !== undefined ? !!isExplicit : !!theme;
  }

  function setGlobalTheme(theme, shape) {
    globalTheme = theme || null;
    if (shape !== undefined) {
      globalShape = (shape && shape !== 'original') ? shape : null;
    }
  }

  /** Tema efectivo del miembro: el asignado manda sobre el global; si un modo de alerta no tiene tema propio pero su hermano sí, lo hereda. */
  function effectiveTheme(type) {
    var sibling = type === 'banner' ? 'card' : 'banner';
    return (themes[type] || globalTheme) || themes[sibling] || null;
  }

  function applyThemeFor(type) {
    var theme = effectiveTheme(type);
    if (theme) document.body.setAttribute('data-theme', theme);
    else document.body.removeAttribute('data-theme');
    applySkin();
  }

  /** Skin de componentes: arquetipo resuelto por Forma primero -> `data-theme-archetype`. */
  function applySkin() {
    if (!window.OSSSkin) return null;
    var active = document.body.getAttribute('data-theme');
    var activeShape = document.body.getAttribute('data-theme-shape');
    if (active || activeShape) {
      return window.OSSSkin.apply(active || null, undefined, activeShape || null);
    }
    window.OSSSkin.clear();
    return null;
  }

  function applyAll(type) {
    var targetType = type === 'banner' ? 'banner' : 'card';
    applyAssigned(targetType);
    applyThemeFor(targetType);
    applyOverridesFor(targetType);
  }

  return {
    set: set, apply: apply, applyAssigned: applyAssigned,
    setOverrides: setOverrides, applyOverridesFor: applyOverridesFor,
    syncFromAppearance: syncFromAppearance,
    configure: configure, setTheme: setTheme, setGlobalTheme: setGlobalTheme, applyThemeFor: applyThemeFor,
    applyAll: applyAll, visibleType: visibleType, applySkin: applySkin, effectiveTheme: effectiveTheme,
    isExplicit: function (type) { return !!explicit[type]; },
    isLocked: function () { return !!locked; },
    assigned: assigned, themes: themes, overrides: overrides
  };
})();
