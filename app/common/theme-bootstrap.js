/**
 * ARRANQUE DE TEMA PARA OVERLAYS — un solo camino.
 *
 * `config.js` es el config de ESCENAS y no publica las claves `widget:*` ni
 * `alert:*`. Cada overlay tiene que pedir su propio arranque a su endpoint:
 *
 *     widgets  -> /api/widgets/config
 *     alertas  -> /api/alerts/config
 *
 * Los dos devuelven el MISMO payload (`build_theme_bootstrap()` en
 * `server/services/overlay_service.py`), así que aquí hay una única forma de
 * aplicarlo.
 *
 * Antes cada overlay lo hacía a su manera y dos de ellos estaban mal: widgets
 * exigía `overlayThemeExplicit` (que no llega) y alertas leía `config.js`
 * (que no trae `alert:*`). Resultado: el tema se borraba en cada arranque.
 */
window.ThemeBootstrap = (function () {
  'use strict';

  var inflight = null;   // single-flight: dos llamadas = una petición
  var last = null;

  /** @param {string} url '/api/widgets/config' | '/api/alerts/config' */
  function load(url) {
    if (inflight) return inflight;
    inflight = fetch(url, { headers: { 'Accept': 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (cfg) { return cfg || null; })
      .catch(function () { return null; })
      .then(function (cfg) { inflight = null; return cfg; });
    return inflight;
  }

  /**
   * Aplica el payload al documento.
   * @param {object} cfg  payload de build_theme_bootstrap()
   * @param {string} type 'widget' | 'alert'
   */
  function apply(cfg, type) {
    if (!cfg) return false;
    last = cfg;

    if (cfg.appearanceState && window.OSSAppearance && typeof OSSAppearance.setState === 'function') {
      OSSAppearance.setState(cfg.appearanceState);
    }

    if (type === 'alert' && window.AlertShapes) {
      var shapes = cfg.overlayShapes || {};
      AlertShapes.configure(cfg);
      AlertShapes.set('card', shapes['alert:card']);
      AlertShapes.set('banner', shapes['alert:banner']);
      AlertShapes.applyAll('card');
      if (window.OSSAppearance && typeof OSSAppearance.resolveEffective === 'function') {
        var effAlert = OSSAppearance.resolveEffective('alert:card');
        OSSAppearance.applyOverrides(effAlert.overrides || {});
      }
      return true;
    }

    if (type === 'widget' && window.OSSTheme && typeof OSSTheme.apply === 'function') {
      var id = window.OSSTheme.id || window.OSS_WIDGET_ID || null;
      if (!id && window.OSSTheme.current) {
        var cur = OSSTheme.current();
        if (typeof cur === 'string') id = cur;
      }
      if (!id) return false;

      if (cfg.appearanceState && window.OSSAppearance && typeof OSSAppearance.resolveEffective === 'function') {
        var eff = OSSAppearance.resolveEffective('widget:' + id);
        OSSTheme.apply(eff.theme || null, eff.shape || null, { explicit: !eff.inheritGlobal });
        OSSAppearance.applyOverrides(eff.overrides || {});
        return true;
      }

      var ot = cfg.overlayThemes || {};
      var os = cfg.overlayShapes || {};
      var assigned = ot['widget:' + id] || null;
      var globalT = cfg.globalThemeActive ? (cfg.activeTheme || null) : null;
      OSSTheme.apply(assigned || globalT, os['widget:' + id] || null, { explicit: !!assigned });
      return true;
    }

    return false;
  }

  /** Último payload aplicado (para depurar desde la consola). */
  function current() { return last; }

  return { load: load, apply: apply, current: current };
})();
