/**
 * Open Stream Suite — Tema, forma y overrides nativos para widgets.
 *
 * Fuente de verdad: `appearance_state.json` + `themes_state.json`
 * (servido en `/api/widgets/config` vía `ThemeBootstrap`).
 * Precedencia: Override del Usuario > Material de Forma > Tema Activo > Base.
 *
 * API:
 *   OSSTheme.init('chat')                 // arranque (?theme -> config -> defecto)
 *   OSSTheme.apply(theme, shape, opts)    // cambio en vivo (WS o panel)
 *   OSSTheme.current()                    // {theme, shape, assigned}
 */
window.OSSTheme = (function () {
  var id = null;
  var liveExplicitTheme = null; // null = desconocido; true/false = asignación explícita conocida
  var liveGlobalTheme = null;   // último theme_change global recibido

  function cfg() { return window.OSS_CONFIG || {}; }
  function key() { return 'widget:' + id; }
  function isExplicitTheme() {
    if (liveExplicitTheme !== null) return liveExplicitTheme;
    return !!(cfg().overlayThemeExplicit || {})[key()];
  }
  function assignedTheme() {
    // La presencia en `overlayThemes` YA es una asignación explícita. Antes se
    // condicionaba a `overlayThemeExplicit`, un mapa derivado que se
    // desincroniza y que no trae claves `widget:*`: el tema asignado en el
    // panel se ignoraba y `assignedTheme()` devolvía null siempre.
    return (cfg().overlayThemes || {})[key()] || null;
  }
  function globalTheme() { return liveGlobalTheme || (cfg().globalThemeActive ? (cfg().activeTheme || null) : null); }
  function assignedShape() { return (cfg().overlayShapes || {})[key()] || null; }

  function shapeTarget() { return document.querySelector('[data-oss-shape-target]'); }

  function applyChatShape(shape) {
    // El chat refleja la forma en su propio config porque su CSS base la lee.
    // Ya NO es la única vía de aplicar una forma: eso lo hace `applyShape`.
    if (!window.ChatStyles || !window.ChatStyles.config) return;
    try {
      window.ChatStyles.config.shape = shape || null;
      if (typeof window.ChatStyles.applyChatConfig === 'function') window.ChatStyles.applyChatConfig();
    } catch (e) {}
  }

  function normalizeShapeValue(shape) {
    var s = String(shape || '').trim();
    if (!s || s === 'original' || s === 'auto' || s === 'none' || s === '__clear__' || s === 'null') {
      return null;
    }
    return s;
  }

  /**
   * Aplica una forma a CUALQUIER widget, genérica o física.
   *
   *   - genérica (rounded, bubble…): la pinta `OSSShape` en línea.
   *   - física (maker_circuit_pcb, cozy_polaroid, minimal_ghost…): la pinta
   *     `common/generated/shapes.css` + `oss-skin.css` vía `body[data-theme-shape]`.
   */
  function applyShape(shape) {
    var cleanShape = normalizeShapeValue(shape);
    window.OSS_WIDGET_SHAPE = cleanShape;
    var target = shapeTarget();
    var generic = !!(cleanShape && window.OSSShape && OSSShape.shapes &&
                     OSSShape.shapes.indexOf(cleanShape) !== -1);

    if (cleanShape && !generic) document.body.setAttribute('data-theme-shape', cleanShape);
    else document.body.removeAttribute('data-theme-shape');

    if (generic) {
      if (id === 'chat') {
        document.body.setAttribute('data-chat-shape', cleanShape);
        if (window.OSSShape && target) OSSShape.clear(target);
      } else if (window.OSSShape) {
        OSSShape.apply(target, cleanShape);
      }
      document.body.removeAttribute('data-theme-shape');
    } else {
      document.body.removeAttribute('data-chat-shape');
      if (window.OSSShape && target) {
        OSSShape.clear(target);
      }
    }

    if (id === 'chat') applyChatShape(cleanShape);
    return cleanShape;
  }

  function emitAppearanceEvent() {
    try {
      window.dispatchEvent(new CustomEvent('oss:widget-appearance', {
        detail: {
          widgetId: id,
          theme: document.body.getAttribute('data-theme') || null,
          shape: window.OSS_WIDGET_SHAPE || null,
          archetype: document.body.getAttribute('data-theme-archetype') || null,
          overrides: (window.OSSAppearance && OSSAppearance.currentOverrides) ? OSSAppearance.currentOverrides() : {}
        }
      }));
    } catch (e) {}
  }

  function apply(theme, shape, opts) {
    opts = opts || {};
    // Un tema global no debe pisar una asignación explícita del componente.
    if (opts.global && isExplicitTheme()) return false;

    if (opts.reset) {
      liveExplicitTheme = false;
      theme = null;
      shape = null;
    } else if (typeof opts.explicit === 'boolean' && !opts.global) {
      liveExplicitTheme = opts.explicit;
    }

    // `undefined` = no tocar; `null` = limpiar. Así un theme_change global no
    // borra una forma asignada y un cambio sólo de forma conserva el tema.
    if (theme !== undefined) {
      if (theme) document.body.setAttribute('data-theme', theme);
      else document.body.removeAttribute('data-theme');
    }
    if (shape !== undefined) {
      applyShape(shape);
    }

    // Skin de componentes: el arquetipo estructural sale SIEMPRE primero de la
    // Forma física elegida (`data-theme-shape`), cayendo al Tema solo si no hay
    // forma física activa. También activa el arquetipo si solo hay forma física.
    if (window.OSSSkin) {
      var active = document.body.getAttribute('data-theme');
      var activeShape = document.body.getAttribute('data-theme-shape');
      if (active || activeShape) {
        window.OSSSkin.apply(active || null, undefined, activeShape || null);
      } else {
        window.OSSSkin.clear();
      }
    }

    emitAppearanceEvent();
    return true;
  }

  function handleMessage(data) {
    if (!data) return;
    var type = data.type;

    if (type === 'appearance_change' && window.OSSAppearance) {
      var targetKey = key();
      if (data.scope === 'global' || (data.scope === 'target' && data.targetId === targetKey)) {
        OSSAppearance.updateFromSocketPayload(data);
        var eff = OSSAppearance.resolveEffective(targetKey);
        OSSAppearance.applyOverrides(eff.overrides || {});
        apply(eff.theme || null, eff.shape || null, { explicit: !eff.inheritGlobal });
      }
      return;
    }

    if (type === 'theme_change') {
      liveGlobalTheme = data.theme || null;
      apply(data.theme, undefined, { global: true });
      return;
    }
    if (type !== 'widget_theme_change') return;
    if (data.id && id && data.id !== id) return;
    if (data.reset) {
      apply(null, null, { reset: true, explicit: false });
      if (window.OSSAppearance) OSSAppearance.clearOverrides();
      // Si hay un tema global activo, el componente vuelve a él de inmediato.
      if (globalTheme()) apply(globalTheme(), undefined, {});
      return;
    }
    var hasTheme = Object.prototype.hasOwnProperty.call(data, 'theme');
    var hasShape = Object.prototype.hasOwnProperty.call(data, 'shape');
    var explicit = (typeof data.explicit === 'boolean') ? data.explicit : undefined;
    if (data.theme != null) {
      apply(data.theme, hasShape ? data.shape : undefined, { explicit: explicit === undefined ? true : explicit });
    } else if (hasTheme && data.theme === null) {
      apply(globalTheme() || null, hasShape ? data.shape : undefined, { explicit: false });
    } else if (hasShape) {
      // Sólo forma: conserva el tema actual.
      apply(undefined, data.shape, { explicit: explicit === undefined ? false : explicit });
    } else if (explicit !== undefined) {
      apply(undefined, undefined, { explicit: explicit });
    }
  }

  function init(widgetId) {
    id = widgetId;
    window.OSS_WIDGET_ID = widgetId;
    // Marca el widget en el body: permite que `oss-skin.css` aplique el fondo
    // del TEMA solo a widgets (nunca a las escenas).
    try { document.body.setAttribute('data-oss-widget', widgetId); } catch (e) {}

    var queryTheme = null;
    var queryShape = null;
    try {
      var p = new URLSearchParams(window.location.search);
      queryTheme = p.get('theme');
      queryShape = p.get('shape');
      var effInit = (window.OSSAppearance && OSSAppearance.resolveEffective)
        ? OSSAppearance.resolveEffective(key())
        : null;
      var theme = queryTheme || (effInit && effInit.theme) || assignedTheme() || globalTheme();
      var shape = queryShape || (effInit && effInit.shape) || assignedShape();
      apply(theme, shape, queryTheme ? { explicit: true } : {});
      if (effInit && window.OSSAppearance && !queryTheme) {
        OSSAppearance.applyOverrides(effInit.overrides || {});
      }
    } catch (e) {}

    // Puente de previsualización en vivo desde el Panel (`AppearanceInspector`)
    try {
      if (window.OSSAppearance && typeof OSSAppearance.enablePreviewBridge === 'function') {
        OSSAppearance.enablePreviewBridge(key(), function (preview) {
          var nextTheme = preview.theme !== undefined ? preview.theme : undefined;
          var nextShape = preview.shape !== undefined ? preview.shape : undefined;
          if (nextTheme !== undefined || nextShape !== undefined) {
            apply(nextTheme, nextShape, { explicit: true });
          }
          if (preview.overrides !== undefined) {
            OSSAppearance.applyOverrides(preview.overrides || {});
          }
          emitAppearanceEvent();
        });
      }
    } catch (e) {}

    // Arranque de tema real desde `/api/widgets/config` (incluye `appearanceState`).
    try {
      if (window.ThemeBootstrap) {
        ThemeBootstrap.load('/api/widgets/config').then(function (bootCfg) {
          if (bootCfg && !queryTheme && !queryShape) {
            ThemeBootstrap.apply(bootCfg, 'widget');
          } else if (bootCfg && window.OSSAppearance && bootCfg.appearanceState) {
            OSSAppearance.setState(bootCfg.appearanceState);
          }
        });
      }
    } catch (e) {}
  }

  return {
    init: init,
    apply: apply,
    reapplyShape: function () { return applyShape(window.OSS_WIDGET_SHAPE); },
    handleMessage: handleMessage,
    get id() { return id; },
    current: function () {
      return {
        theme: document.body.getAttribute('data-theme'),
        shape: window.OSS_WIDGET_SHAPE || null,
        assigned: isExplicitTheme()
      };
    }
  };
})();
