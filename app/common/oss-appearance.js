/**
 * ====================================================================
 * OPEN STREAM SUITE — MOTOR CLIENTE UNIFICADO DE APARIENCIA
 * ====================================================================
 * Resuelve y aplica en tiempo real la cascada de 3 capas:
 *   Capa 1A (Tema)      -> body[data-theme]
 *   Capa 1B (Forma)     -> body[data-theme-shape] + body[data-theme-archetype]
 *   Capa 2  (Overrides) -> variables CSS `--override-*` en body (sin !important)
 *
 * Compatible con Escenas, Widgets (sueltos y embebidos) y Alertas.
 */
window.OSSAppearance = (function () {
  'use strict';

  var ALL_OVERRIDE_CSS_PROPS = [
    '--override-bg-canvas',
    '--override-panel-bg',
    '--override-text-primary',
    '--override-text-muted',
    '--override-accent-primary',
    '--override-accent-secondary',
    '--override-border-color',
    '--override-border-width',
    '--override-border-style',
    '--override-glow',
    '--override-font-display',
    '--override-font-body',
    '--override-font-scale'
  ];

  var OVERRIDE_ATTRS = [
    'data-oss-override',
    'data-oss-override-text',
    'data-oss-override-font-display',
    'data-oss-override-font-body',
    'data-oss-override-font-scale'
  ];

  var stateCache = null;
  var activeOverridesMap = {};
  var previewRegistered = false;
  var previewHandlerFn = null;
  var previewExpectedTid = '';

  function hexToRgb(hex) {
    var m = /^#?([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(String(hex || '').trim());
    if (!m) return null;
    return {
      r: parseInt(m[1], 16),
      g: parseInt(m[2], 16),
      b: parseInt(m[3], 16)
    };
  }

  function cloneObj(obj) {
    if (!obj || typeof obj !== 'object') return {};
    var out = {};
    var keys = Object.keys(obj);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') {
        out[k] = obj[k];
      }
    }
    return out;
  }

  function getState() {
    if (stateCache) return stateCache;
    try {
      var cfg = window.OSS_CONFIG || {};
      if (cfg.appearanceState && typeof cfg.appearanceState === 'object') {
        stateCache = cfg.appearanceState;
        return stateCache;
      }
    } catch (e) {}
    return { version: 2, global: { enabled: false, overrides: {} }, targets: {} };
  }

  function setState(nextState) {
    if (!nextState || typeof nextState !== 'object') return getState();
    stateCache = nextState;
    try {
      if (window.OSS_CONFIG && typeof window.OSS_CONFIG === 'object') {
        window.OSS_CONFIG.appearanceState = nextState;
      }
    } catch (e) {}
    return stateCache;
  }

  function updateFromSocketPayload(msg) {
    if (!msg || typeof msg !== 'object') return getState();
    var st = getState();
    st.global = st.global || { enabled: false, overrides: {} };
    st.targets = st.targets || {};
    if (msg.scope === 'global' && msg.global) {
      st.global = Object.assign({}, st.global, msg.global);
    } else if (msg.scope === 'target' && msg.targetId) {
      if (msg.target) {
        st.targets[msg.targetId] = Object.assign({}, st.targets[msg.targetId] || {}, msg.target);
      } else if (msg.effective) {
        st.targets[msg.targetId] = Object.assign({}, st.targets[msg.targetId] || {}, msg.effective);
      }
    }
    stateCache = st;
    return st;
  }

  function normalizeTargetId(targetId) {
    var raw = String(targetId || '').trim();
    if (!raw) return '';
    if (raw === 'global' || raw.indexOf('scene:') === 0 || raw.indexOf('widget:') === 0 || raw.indexOf('alert:') === 0) {
      return raw;
    }
    return 'scene:' + raw;
  }

  function overridesToCssVars(overrides) {
    var ov = overrides && typeof overrides === 'object' ? overrides : {};
    var css = {};
    var direct = {
      textPrimary: '--override-text-primary',
      textMuted: '--override-text-muted',
      accentPrimary: '--override-accent-primary',
      accentSecondary: '--override-accent-secondary',
      bgCanvas: '--override-bg-canvas',
      borderColor: '--override-border-color',
      borderStyle: '--override-border-style',
      fontDisplay: '--override-font-display',
      fontBody: '--override-font-body'
    };

    var dKeys = Object.keys(direct);
    for (var i = 0; i < dKeys.length; i++) {
      var k = dKeys[i];
      if (ov[k] !== undefined && ov[k] !== null && ov[k] !== '') {
        css[direct[k]] = String(ov[k]);
      }
    }

    var hasPanelBg = ov.panelBg !== undefined && ov.panelBg !== null && ov.panelBg !== '';
    var hasPanelOp = ov.panelOpacity !== undefined && ov.panelOpacity !== null && ov.panelOpacity !== '';
    if (hasPanelBg && hasPanelOp) {
      var rgb = hexToRgb(ov.panelBg);
      var alpha = Math.max(0, Math.min(100, Number(ov.panelOpacity))) / 100;
      if (rgb && !isNaN(alpha)) {
        css['--override-panel-bg'] = 'rgba(' + rgb.r + ', ' + rgb.g + ', ' + rgb.b + ', ' + Number(alpha.toFixed(3)) + ')';
      } else {
        css['--override-panel-bg'] = String(ov.panelBg);
      }
    } else if (hasPanelBg) {
      css['--override-panel-bg'] = String(ov.panelBg);
    } else if (hasPanelOp) {
      var pct = Math.max(0, Math.min(100, Math.round(Number(ov.panelOpacity))));
      if (!isNaN(pct)) {
        css['--override-panel-bg'] = 'color-mix(in srgb, var(--shape-surface-bg, var(--theme-panel-bg, #10141A)) ' + pct + '%, transparent)';
      }
    }

    if (ov.borderWidth !== undefined && ov.borderWidth !== null && ov.borderWidth !== '') {
      var bw = Number(ov.borderWidth);
      if (!isNaN(bw)) {
        css['--override-border-width'] = bw + 'px';
      }
    }

    if (ov.glowIntensity !== undefined && ov.glowIntensity !== null && ov.glowIntensity !== '') {
      var glow = Math.max(0, Math.min(100, Math.round(Number(ov.glowIntensity))));
      if (!isNaN(glow)) {
        if (glow === 0) {
          css['--override-glow'] = 'none';
        } else {
          var radius = Math.max(4, Math.round(glow * 0.28));
          var alphaPct = Math.max(12, Math.round(glow * 0.75));
          var accRgb = ov.accentPrimary ? hexToRgb(ov.accentPrimary) : null;
          if (accRgb) {
            css['--override-glow'] = '0 0 ' + radius + 'px rgba(' + accRgb.r + ', ' + accRgb.g + ', ' + accRgb.b + ', ' + Number((alphaPct / 100).toFixed(2)) + ')';
          } else {
            css['--override-glow'] = '0 0 ' + radius + 'px color-mix(in srgb, var(--oss-accent-primary) ' + alphaPct + '%, transparent)';
          }
        }
      }
    }

    if (ov.fontScale !== undefined && ov.fontScale !== null && ov.fontScale !== '') {
      var fs = Number(ov.fontScale);
      if (!isNaN(fs) && fs > 0) {
        css['--override-font-scale'] = String(fs);
      }
    }

    return css;
  }

  function clearOverrides(targetEl) {
    var el = targetEl || document.body;
    if (!el || !el.style) return;
    for (var i = 0; i < ALL_OVERRIDE_CSS_PROPS.length; i++) {
      el.style.removeProperty(ALL_OVERRIDE_CSS_PROPS[i]);
    }
    for (var j = 0; j < OVERRIDE_ATTRS.length; j++) {
      el.removeAttribute(OVERRIDE_ATTRS[j]);
    }
    if (el === document.body) {
      activeOverridesMap = {};
    }
  }

  function applyOverrides(overrides, targetEl) {
    var el = targetEl || document.body;
    if (!el || !el.style) return {};
    var clean = cloneObj(overrides);
    var cssVars = overridesToCssVars(clean);

    for (var i = 0; i < ALL_OVERRIDE_CSS_PROPS.length; i++) {
      var prop = ALL_OVERRIDE_CSS_PROPS[i];
      if (Object.prototype.hasOwnProperty.call(cssVars, prop)) {
        el.style.setProperty(prop, cssVars[prop]);
      } else {
        el.style.removeProperty(prop);
      }
    }

    var hasAny = Object.keys(cssVars).length > 0;
    if (hasAny) el.setAttribute('data-oss-override', 'true');
    else el.removeAttribute('data-oss-override');

    if (clean.textPrimary || clean.textMuted) el.setAttribute('data-oss-override-text', '1');
    else el.removeAttribute('data-oss-override-text');

    if (clean.fontDisplay) el.setAttribute('data-oss-override-font-display', '1');
    else el.removeAttribute('data-oss-override-font-display');

    if (clean.fontBody) el.setAttribute('data-oss-override-font-body', '1');
    else el.removeAttribute('data-oss-override-font-body');

    if (clean.fontScale) el.setAttribute('data-oss-override-font-scale', '1');
    else el.removeAttribute('data-oss-override-font-scale');

    if (el === document.body) {
      activeOverridesMap = clean;
      try {
        window.dispatchEvent(new CustomEvent('oss:appearancechange', {
          detail: {
            overrides: cloneObj(activeOverridesMap),
            cssVars: cssVars,
            theme: document.body.getAttribute('data-theme') || null,
            shape: document.body.getAttribute('data-theme-shape') || null,
            archetype: document.body.getAttribute('data-theme-archetype') || null
          }
        }));
      } catch (e) {}
    }

    return cssVars;
  }

  function resolveEffective(targetId, customState) {
    var tid = normalizeTargetId(targetId);
    var st = customState || getState() || {};
    var g = st.global || {};
    if (tid === 'global') {
      return {
        targetId: 'global',
        inheritGlobal: true,
        theme: g.theme || null,
        shape: g.shape || 'original',
        overrides: cloneObj(g.overrides)
      };
    }

    var targets = st.targets || {};
    var t = targets[tid] || { inheritGlobal: true, theme: null, shape: null, overrides: {} };
    var inheritGlobal = t.inheritGlobal !== false;
    var kind = tid.split(':')[0];

    var effTheme = null;
    if (!inheritGlobal) {
      effTheme = t.pinnedNative ? null : (t.theme || null);
    } else if (g.enabled && g.theme) {
      effTheme = g.theme;
    } else {
      effTheme = t.theme || null;
    }

    var effShape = null;
    if (t.shape) {
      effShape = t.shape;
    } else if (inheritGlobal && g.shape && g.shape !== 'original') {
      effShape = g.shape;
    } else {
      effShape = kind === 'scene' ? 'original' : null;
    }

    var effOverrides = {};
    if (inheritGlobal && g.enabled && g.overrides) {
      Object.assign(effOverrides, cloneObj(g.overrides));
    }
    if (t.overrides) {
      Object.assign(effOverrides, cloneObj(t.overrides));
    }

    return {
      targetId: tid,
      inheritGlobal: inheritGlobal,
      pinnedNative: !!t.pinnedNative,
      theme: effTheme,
      shape: effShape,
      overrides: effOverrides
    };
  }

  function enablePreviewBridge(targetId, onPreview) {
    previewExpectedTid = normalizeTargetId(targetId);
    if (typeof onPreview === 'function') {
      previewHandlerFn = onPreview;
    }
    if (previewRegistered) return;
    previewRegistered = true;

    window.addEventListener('message', function (ev) {
      try {
        if (ev.origin && ev.origin !== 'null' && ev.origin !== window.location.origin) return;
        var d = ev.data;
        if (!d || d.type !== 'oss:appearance-preview') return;
        if (d.targetId && previewExpectedTid && normalizeTargetId(d.targetId) !== previewExpectedTid && d.targetId !== '*') {
          return;
        }
        if (typeof previewHandlerFn === 'function') {
          previewHandlerFn(d);
        } else if (d.overrides !== undefined) {
          applyOverrides(d.overrides);
        }
      } catch (e) {}
    });
  }

  function currentOverrides() {
    return cloneObj(activeOverridesMap);
  }

  return {
    getState: getState,
    setState: setState,
    updateFromSocketPayload: updateFromSocketPayload,
    handleAppearanceEvent: updateFromSocketPayload,
    normalizeTargetId: normalizeTargetId,
    overridesToCssVars: overridesToCssVars,
    applyOverrides: applyOverrides,
    clearOverrides: clearOverrides,
    resolveEffective: resolveEffective,
    enablePreviewBridge: enablePreviewBridge,
    currentOverrides: currentOverrides
  };
})();
