/**
 * Overrides de estilo por widget + selector de temas del pack.
 *
 * Un tema del pack define el aspecto; `styleOverrides` permite cambiarlo
 * encima sin perderlo. Este fichero es el ÚNICO sitio que decide qué variable
 * CSS representa cada override, para que los 6 widgets no vuelvan a divergir.
 *
 * Los temas salen de `config.js.themeCatalog` (generado desde disco): un pack
 * o un tema nuevos aparecen solos en el desplegable.
 */
window.WidgetOverrides = (function () {
  'use strict';

  var MAP = {
    accentColor: '--widget-accent',
    bgColor: '--widget-bg',
    bgOpacity: '--widget-bg-opacity',
    borderColor: '--widget-border',
    borderWidth: '--widget-border-width',
    borderStyle: '--widget-border-style',
    glowIntensity: '--widget-glow',
    fontFamily: '--widget-font',
    fontSize: '--widget-font-size',
    barPattern: '--widget-bar-pattern',
    barHeight: '--widget-bar-height'
  };

  function clear() {
    var s = document.body.style;
    Object.keys(MAP).forEach(function (k) { s.removeProperty(MAP[k]); });
    s.removeProperty('--oss-bg-opacity');
  }

  function resolve(overrides) {
    var out = {};
    var o = overrides || {};
    Object.keys(MAP).forEach(function (k) {
      if (o[k] !== undefined && o[k] !== null && o[k] !== '') out[MAP[k]] = o[k];
    });
    return out;
  }

  function apply(widgetId, overrides) {
    clear();
    var resolved = resolve(overrides);
    var s = document.body.style;
    Object.keys(resolved).forEach(function (k) { s.setProperty(k, resolved[k]); });
    // glowIntensity (0-100) -> --widget-glow con el acento resuelto
    if (resolved['--widget-glow'] != null) {
      var n = Number(resolved['--widget-glow']);
      var accent = resolved['--widget-accent'] || 'currentColor';
      s.setProperty('--widget-glow', '0 0 ' + (isFinite(n) ? n / 2 : 20) + 'px ' + accent);
    }
    if (resolved['--widget-bg-opacity'] != null) {
      s.setProperty('--oss-bg-opacity', resolved['--widget-bg-opacity'] + '%');
    }
    return resolved;
  }

  function set(widgetId, key, value) {
    if (!MAP[key]) return null;
    if (value === '' || value === null || value === undefined) {
      document.body.style.removeProperty(MAP[key]);
    } else {
      document.body.style.setProperty(MAP[key], value);
    }
    return value;
  }

  return { MAP: MAP, apply: apply, clear: clear, set: set, resolve: resolve };
})();

window.ThemePicker = (function () {
  'use strict';

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function catalog() {
    return (window.OSS_CONFIG && window.OSS_CONFIG.themeCatalog) || { packs: [] };
  }

  function pretty(id) {
    return String(id || '').replace(/_/g, ' ');
  }

  // Formas disponibles POR COMPONENTE, agrupadas por pack.
  //
  // No vale ofrecer las 29 formas del catálogo: `chat` solo admite 9 y el
  // backend rechaza el resto («Forma no soportada por widget:chat»). La lista
  // válida la publica `/api/components/catalog`; el nombre y el pack, el
  // catálogo de packs. Un componente nuevo aparece solo.
  var shapesCache = {};

  function loadShapes(widgetId) {
    if (shapesCache[widgetId]) return Promise.resolve(shapesCache[widgetId]);
    var j = function (url) {
      return fetch(url, { headers: { 'Accept': 'application/json' } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; });
    };
    return Promise.all([j('/api/themes/packs'), j('/api/components/catalog')])
      .then(function (res) {
        var packs = (res[0] && res[0].packs) || [];
        var allowed = {};
        ((res[1] && res[1].widgets) || []).forEach(function (w) {
          if (w && w.id === widgetId) {
            (w.shapes || []).forEach(function (s) { allowed[s] = 1; });
          }
        });
        var groups = [];
        packs.forEach(function (p) {
          var list = (p.shapes || []).filter(function (s) {
            return s && s.id && allowed[s.id];
          });
          if (list.length) groups.push({ pack: p.id, shapes: list });
        });
        shapesCache[widgetId] = groups;
        return groups;
      });
  }

  function shapeOptions(groups, current) {
    var opts = '<option value="">— Sin forma propia (la del tema) —</option>';
    (groups || []).forEach(function (g) {
      opts += '<optgroup label="' + esc(pretty(g.pack)) + '">';
      g.shapes.forEach(function (s) {
        opts += '<option value="' + esc(s.id) + '"' +
          (String(s.id) === String(current) ? ' selected' : '') + '>' +
          esc(pretty(s.name || s.id)) + '</option>';
      });
      opts += '</optgroup>';
    });
    return opts;
  }

  /** Panel completo: tema + forma + personalización, todo en el mismo sitio. */
  function render(widgetId, current, currentShape, overrides) {
    // No reconstruir mientras el usuario tiene un <select> abierto/enfocado:
    // reemplazar el DOM cerraba el desplegable al soltar el clic.
    var ae = document.activeElement;
    if (ae && ae.tagName === 'SELECT' && ae.classList.contains('form-select')) {
      return;
    }
    var packs = catalog().packs || [];
    var opts = '<option value="">— Heredar tema global —</option>';
    packs.forEach(function (p) {
      var themes = p.themes || [];
      if (!themes.length) return;
      opts += '<optgroup label="' + esc(pretty(p.id)) + '">';
      themes.forEach(function (t) {
        opts += '<option value="' + esc(t) + '"' +
          (String(t) === String(current) ? ' selected' : '') + '>' + esc(pretty(t)) + '</option>';
      });
      opts += '</optgroup>';
    });
    var o = overrides || {};
    return '' +
      // ---------------- TEMA (paleta) ----------------
      '<div class="miniapp-section-card">' +
        '<div class="miniapp-section-header"><div class="miniapp-section-title">' +
          '<span>🎨</span><span>TEMA — colores y tipografía</span>' +
        '</div></div>' +
        '<div class="form-group" style="margin-bottom:8px;">' +
          '<label for="cfg-widget-pack-theme" style="font-size:12px;font-weight:600;color:#fff;display:block;margin-bottom:6px;">' +
            'Tema del pack' +
          '</label>' +
          '<select id="cfg-widget-pack-theme" class="form-select" ' +
            'onchange="ThemePicker.onChange(\'' + esc(widgetId) + '\', \'theme\', this.value)">' + opts + '</select>' +
        '</div>' +
        '<div style="font-size:10px;color:var(--color-text-dim);line-height:1.5;">' +
          'De aquí salen los <strong>colores</strong>: acento, fondo, bordes y tipografía.' +
        '</div>' +
        '<div id="cfg-theme-palette" style="margin-top:10px;"></div>' +
      '</div>' +

      // ---------------- FORMA (geometría) ----------------
      '<div class="miniapp-section-card">' +
        '<div class="miniapp-section-header"><div class="miniapp-section-title">' +
          '<span>🧩</span><span>FORMA — geometría</span>' +
        '</div></div>' +
        '<div class="form-group" style="margin-bottom:8px;">' +
          '<label for="cfg-widget-pack-shape" style="font-size:12px;font-weight:600;color:#fff;display:block;margin-bottom:6px;">' +
            'Silueta del componente' +
          '</label>' +
          '<select id="cfg-widget-pack-shape" class="form-select" ' +
            'onchange="ThemePicker.onChange(\'' + esc(widgetId) + '\', \'shape\', this.value)">' +
            shapeOptions(shapesCache[widgetId] || [], currentShape) + '</select>' +
        '</div>' +
        '<div style="font-size:10px;color:var(--color-text-dim);line-height:1.5;">' +
          'De aquí salen los <strong>radios, recortes y decoración</strong>. ' +
          'Se combina con cualquier tema: forma <em>PCB</em> con paleta <em>caramelo</em> es válido.' +
        '</div>' +
      '</div>' +

      // ---------------- PERSONALIZACIÓN (override unificado, persistido) ----------------
      '<div class="miniapp-section-card">' +
        '<div class="miniapp-section-header"><div class="miniapp-section-title">' +
          '<span>🎛️</span><span>Personalización independiente (encima del pack)</span>' +
        '</div></div>' +
        '<div style="font-size:10px;color:var(--color-text-dim);margin-bottom:8px;line-height:1.5;">' +
          'Cada control se guarda como <strong>override</strong> del widget y se aplica en vivo ' +
          'sin perder el tema/forma del pack. «Restaurar» vuelve al pack.' +
        '</div>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;">' +
          ovColor('cfg-ov-accent', 'Acento', 'accentPrimary', o.accentPrimary, widgetId) +
          ovColor('cfg-ov-border', 'Borde', 'borderColor', o.borderColor, widgetId) +
          ovColor('cfg-ov-bg', 'Fondo', 'panelBg', o.panelBg, widgetId) +
        '</div>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px;">' +
          ovRange('cfg-ov-opacity', 'Opacidad fondo', 'panelOpacity', o.panelOpacity, 0, 100, 100, '%', widgetId) +
          ovRange('cfg-ov-glow', 'Brillo neón', 'glowIntensity', o.glowIntensity, 0, 100, 0, '%', widgetId) +
          ovRange('cfg-ov-bw', 'Grosor borde', 'borderWidth', o.borderWidth, 0, 8, 1.5, 'px', widgetId) +
          ovRange('cfg-ov-fs', 'Escala texto', 'fontScale', o.fontScale, 0.75, 1.5, 1, '×', widgetId, 0.05) +
        '</div>' +
        '<button type="button" class="btn-action-test" style="font-size:11px;padding:5px 10px;margin-top:10px;" ' +
          'onclick="ThemePicker.clearOverrides(\'' + esc(widgetId) + '\')">↺ Restaurar apariencia del pack</button>' +
      '</div>';
  }

  function ovColor(id, label, key, val, widgetId) {
    return '<div class="form-group" style="margin-bottom:0;">' +
      '<label for="' + id + '" style="font-size:11px;display:block;margin-bottom:4px;">' + label + '</label>' +
      '<input type="color" id="' + id + '" value="' + esc(val || '#57D6C4') + '" ' +
        'style="height:32px;width:100%;border:1px solid var(--color-border-dim);background:transparent;border-radius:4px;" ' +
        'onchange="ThemePicker.setOverride(\'' + esc(widgetId) + '\', \'' + key + '\', this.value)">' +
      '</div>';
  }

  function ovRange(id, label, key, val, min, max, def, unit, widgetId, step) {
    var v = (val === undefined || val === null || val === '') ? def : val;
    return '<div class="form-group" style="margin-bottom:0;">' +
      '<label for="' + id + '" style="font-size:11px;display:block;margin-bottom:4px;">' + label +
        ' <span id="' + id + '-lbl" style="color:var(--color-accent-cyan);">' + esc(v) + unit + '</span></label>' +
      '<input type="range" id="' + id + '" min="' + min + '" max="' + max + '" step="' + (step || 1) + '" value="' + esc(v) + '" ' +
        'style="width:100%;" ' +
        'oninput="document.getElementById(\'' + id + '-lbl\').textContent=this.value+\'' + unit + '\'; ThemePicker.setOverride(\'' + esc(widgetId) + '\', \'' + key + '\', this.value)">' +
      '</div>';
  }

  /** Persiste un override granular del widget (capa --override-*, en vivo). */
  var _ovTimers = {};
  async function setOverride(widgetId, key, value) {
    var api = (typeof API !== 'undefined' && API) || window.API || null;
    if (!api || typeof api.saveTargetAppearance !== 'function') return false;
    clearTimeout(_ovTimers[widgetId + key]);
    _ovTimers[widgetId + key] = setTimeout(async function () {
      try {
        var ov = {}; ov[key] = value;
        await api.saveTargetAppearance({ targetId: 'widget:' + widgetId, overrides: ov });
      } catch (e) {
        if (window.UI && UI.showToast) UI.showToast('Override no aplicado: ' + e.message, 'error');
      }
    }, 120);
    return true;
  }

  /** Borra todos los overrides del widget (vuelve al pack). */
  async function clearOverrides(widgetId) {
    var api = (typeof API !== 'undefined' && API) || window.API || null;
    if (!api || typeof api.resetTargetAppearance !== 'function') return false;
    try {
      await api.resetTargetAppearance('widget:' + widgetId);
      if (window.UI && UI.showToast) UI.showToast('↺ Apariencia del pack restaurada', 'success');
      return true;
    } catch (e) {
      if (window.UI && UI.showToast) UI.showToast('No se pudo restaurar: ' + e.message, 'error');
      return false;
    }
  }

  /** Carga las formas del componente la primera vez y rellena el selector. */
  function ensureShapes(widgetId, currentShape) {
    loadShapes(widgetId).then(function (groups) {
      var sel = document.getElementById('cfg-widget-pack-shape');
      if (sel && sel.options.length <= 1) sel.innerHTML = shapeOptions(groups, currentShape);
    });
  }

  // Paleta REAL del tema (tokens de su theme.json). Antes la personalizacion
  // ofrecia colores fijos que no pertenecian a ningun pack: de ahi la sensacion
  // de "todo mezclado". Ahora se ven los colores del tema elegido.
  var paletteCache = null;

  function loadPalette() {
    if (paletteCache) return Promise.resolve(paletteCache);
    return fetch('/api/themes/palette', { headers: { 'Accept': 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { paletteCache = (d && d.palette) || {}; return paletteCache; })
      .catch(function () { paletteCache = {}; return paletteCache; });
  }

  var PALETTE_KEYS = [
    '--color-accent-cyan', '--color-accent-orange', '--color-panel-bg',
    '--color-bg-dark', '--color-text-light', '--color-border-cyan'
  ];

  /** Pinta las muestras del tema elegido en `#cfg-theme-palette`. */
  function ensurePalette(themeId) {
    var box = document.getElementById('cfg-theme-palette');
    if (!box) return;
    if (!themeId) {
      box.innerHTML = '<div style="font-size:10px;color:var(--color-text-dim);">' +
        'Elige un tema del pack para ver su paleta.</div>';
      return;
    }
    loadPalette().then(function (pal) {
      var t = pal[themeId];
      if (!t) { box.innerHTML = ''; return; }
      var chips = PALETTE_KEYS.map(function (k) {
        var v = (t.tokens || {})[k];
        if (!v) return '';
        return '<span title="' + esc(k) + ' = ' + esc(v) + '" style="display:inline-block;' +
          'width:22px;height:22px;border-radius:4px;background:' + esc(v) +
          ';border:1px solid rgba(255,255,255,.25);"></span>';
      }).join('');
      var radii = ['--panel-radius', '--frame-radius', '--badge-radius']
        .map(function (k) { return (t.tokens || {})[k] ? k.replace('--', '') + ': ' + esc(t.tokens[k]) : ''; })
        .filter(Boolean).join(' · ');
      box.innerHTML =
        '<div style="font-size:10px;color:var(--color-text-dim);margin-bottom:4px;">' +
          'Paleta de «' + esc(t.name) + '» · pack ' + esc(pretty(t.pack)) + '</div>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">' + chips + '</div>' +
        (radii ? '<div style="font-size:10px;color:var(--color-text-dim);margin-top:4px;">' + radii + '</div>' : '');
    });
  }

  /** Guarda tema o forma del widget. `kind`: 'theme' | 'shape'. */
  async function onChange(widgetId, kind, value) {
    var api = (typeof API !== 'undefined' && API) || window.API || null;
    if (!api || typeof api.assignComponent !== 'function') {
      if (window.UI && UI.showToast) {
        UI.showToast('No se pudo guardar: la API del panel no está disponible', 'error');
      }
      return false;
    }
    // El backend trata '' como «heredar» (lo convierte en __clear__ y borra la
    // asignación), así que un valor vacío es una acción válida.
    var payload = (kind === 'shape') ? { shapeId: value || '' } : { themeId: value || '' };

    // Una forma física pertenece a un pack, y ese pack tiene una paleta. Si el
    // widget no tiene tema propio, aplicar la forma trae tambien su tema: es
    // lo que el usuario espera al elegir "PCB" (verde con recorte diagonal).
    var appliedTheme = '';
    if (kind === 'shape' && value) {
      var groups = shapesCache[widgetId] || [];
      var group = groups.filter(function (g) {
        return (g.shapes || []).some(function (s) { return String(s.id) === String(value); });
      })[0];
      if (group && group.defaultTheme) {
        var st = (window.ComponentThemes && ComponentThemes.themeStateFor)
          ? ComponentThemes.themeStateFor('widget:' + widgetId)
          : {};
        if (!st || !st.theme) {
          payload.themeId = group.defaultTheme;
          appliedTheme = group.defaultTheme;
        }
      }
    }

    try {
      await api.assignComponent('widget:' + widgetId, payload);
      if (window.UI && UI.showToast) {
        var msg;
        if (kind === 'shape') {
          msg = value ? '✓ Forma aplicada: ' + pretty(value) : '↺ Sin forma propia (la del tema)';
          if (appliedTheme) msg += ' + tema ' + pretty(appliedTheme) + ' del pack';
        } else {
          msg = value ? '✓ Tema aplicado: ' + pretty(value) : '↺ Heredando el tema global';
        }
        UI.showToast(msg, 'success');
      }
      // Solo se repintan los chips: reconstruir la cuadrícula cerraba el
      // <select> que el usuario acababa de usar.
      if (window.ComponentThemes && ComponentThemes.paintStatusChips) {
        try { ComponentThemes.paintStatusChips(); } catch (e2) {}
      }
      return true;
    } catch (e) {
      if (window.UI && UI.showToast) UI.showToast('No se pudo aplicar: ' + e.message, 'error');
      return false;
    }
  }

  return {
    render: render, onChange: onChange, catalog: catalog,
    ensureShapes: ensureShapes, ensurePalette: ensurePalette,
    loadShapes: loadShapes, loadPalette: loadPalette,
    setOverride: setOverride, clearOverrides: clearOverrides
  };
})();
