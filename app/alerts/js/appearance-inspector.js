/**
 * ====================================================================
 * OPEN STREAM SUITE — INSPECTOR UNIFICADO DE APARIENCIA (FASE 6)
 * ====================================================================
 * Componente reutilizable para gestionar la cascada de 3 capas:
 *   Capa 1A: Tema (Paleta cromática + Brillo + Animación ambiental)
 *   Capa 1B: Forma Física / Silueta (Geometría, arquetipo, ornamentos y minimal_ghost)
 *   Capa 2 : Overrides Granulares (Colores, opacidad, bordes y fuentes con ↺ individual)
 *
 * Se monta de forma idéntica para:
 *   - 'global'
 *   - 'scene:<key>'
 *   - 'widget:<id>'
 *   - 'alert:card' | 'alert:banner'
 */
window.AppearanceInspector = (function () {
  'use strict';

  var instances = new Map();
  var catalogCache = null;
  var paletteCache = null;
  var modalState = { instanceId: null, targetId: null, onUpdated: null };

  var GENERIC_SHAPES = [
    { id: 'rounded', name: '🟦 Redondeada (Glass)' },
    { id: 'box', name: '🔲 Caja Técnica' },
    { id: 'bubble', name: '💬 Burbuja Cómic' },
    { id: 'scifi', name: '⚡ Sci-Fi Biselado' },
    { id: 'pill', name: '💊 Píldora Suave' },
    { id: 'arcade', name: '👾 Arcade Retro' },
    { id: 'tag', name: '🏷️ Etiqueta Maker' },
    { id: 'slant', name: '📐 Inclinada (Slant)' },
    { id: 'soft_card', name: '☁️ Tarjeta Suave' }
  ];

  var FONT_OPTIONS = [
    { value: '', label: '— Heredar del Tema / Forma —' },
    { value: 'Outfit, sans-serif', label: 'Outfit (Moderna & Redonda)' },
    { value: 'Inter, sans-serif', label: 'Inter (UI Limpia)' },
    { value: "'JetBrains Mono', monospace", label: 'JetBrains Mono (Terminal & Maker)' },
    { value: 'Rajdhani, sans-serif', label: 'Rajdhani (Técnica & Cyber)' },
    { value: 'Orbitron, sans-serif', label: 'Orbitron (Sci-Fi Esports)' },
    { value: "'Space Grotesk', sans-serif", label: 'Space Grotesk (Editorial Tech)' },
    { value: "'Press Start 2P', monospace", label: 'Press Start 2P (Pixel 8-Bit)' },
    { value: 'Fredoka, sans-serif', label: 'Fredoka (Cozy & Redonda)' },
    { value: 'Montserrat, sans-serif', label: 'Montserrat (Titulares Sólidos)' },
    { value: 'Georgia, serif', label: 'Georgia (Editorial Clásica)' }
  ];

  var COLOR_FIELDS = [
    { key: 'textPrimary', label: 'Texto Principal', fallback: '#F2EEE5', tokenHint: '--color-text-light' },
    { key: 'textMuted', label: 'Texto Secundario / Etiquetas', fallback: '#94A3B8', tokenHint: '--color-text-dim' },
    { key: 'accentPrimary', label: 'Acento Primario', fallback: '#57D6C4', tokenHint: '--color-accent-cyan' },
    { key: 'accentSecondary', label: 'Acento Secundario', fallback: '#FF783F', tokenHint: '--color-accent-orange' },
    { key: 'panelBg', label: 'Fondo de Panel / Tarjeta', fallback: '#141920', tokenHint: '--color-bg-dark' },
    { key: 'borderColor', label: 'Color de Borde', fallback: '#57D6C4', tokenHint: '--color-accent-cyan' }
  ];

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function normalizeTargetId(raw) {
    if (window.OSSAppearance && typeof OSSAppearance.normalizeTargetId === 'function') {
      return OSSAppearance.normalizeTargetId(raw);
    }
    var s = String(raw || '').trim();
    if (!s) return 'global';
    if (s === 'global' || s.indexOf('scene:') === 0 || s.indexOf('widget:') === 0 || s.indexOf('alert:') === 0) {
      return s;
    }
    return 'scene:' + s;
  }

  function splitTarget(tid) {
    if (tid === 'global') return { kind: 'global', id: 'global' };
    var idx = tid.indexOf(':');
    if (idx === -1) return { kind: 'scene', id: tid };
    return { kind: tid.slice(0, idx), id: tid.slice(idx + 1) };
  }

  function extractHex(val, fallback) {
    var m = /#[0-9a-fA-F]{6}/.exec(String(val || ''));
    return m ? m[0].toUpperCase() : (fallback || '#57D6C4');
  }

  function toast(msg, type) {
    if (window.UI && typeof UI.showToast === 'function') {
      UI.showToast(msg, type || 'success');
    } else if (window.OverlayTexts && typeof OverlayTexts.showToast === 'function') {
      OverlayTexts.showToast(msg, type || 'success');
    }
  }

  async function ensureCatalogs(force) {
    if (!force && catalogCache && paletteCache) {
      return { catalog: catalogCache, palettes: paletteCache };
    }
    var api = window.API;
    var packsPromise = api && api.getThemePacks
      ? api.getThemePacks()
      : fetch('/api/themes/packs').then(function (r) { return r.json(); });
    var compPromise = api && api.getComponentsCatalog
      ? api.getComponentsCatalog().catch(function () { return { widgets: [], alerts: [] }; })
      : fetch('/api/components/catalog').then(function (r) { return r.json(); }).catch(function () { return { widgets: [], alerts: [] }; });
    var statePromise = api && api.getAppearanceState
      ? api.getAppearanceState()
      : fetch('/api/appearance/state').then(function (r) { return r.json(); });
    var palPromise = api && api.getThemePalettes
      ? api.getThemePalettes().catch(function () { return { palette: {} }; })
      : fetch('/api/themes/palette').then(function (r) { return r.json(); }).catch(function () { return { palette: {} }; });

    var res = await Promise.all([packsPromise, compPromise, statePromise, palPromise]);
    var packsData = res[0] || {};
    var compData = res[1] || { widgets: [], alerts: [] };
    var appData = res[2] || {};
    var palData = res[3] || {};

    if (appData && appData.global && appData.targets && window.OSSAppearance) {
      OSSAppearance.setState({
        version: appData.version || 2,
        global: appData.global,
        targets: appData.targets
      });
    } else if (packsData.appearanceState && window.OSSAppearance) {
      OSSAppearance.setState(packsData.appearanceState);
    }

    catalogCache = {
      packs: packsData.packs || [],
      components: compData,
      state: {
        version: appData.version || 2,
        global: appData.global || (packsData.appearanceState && packsData.appearanceState.global) || { enabled: false, theme: 'maker', shape: 'original', overrides: {} },
        targets: appData.targets || (packsData.appearanceState && packsData.appearanceState.targets) || {}
      }
    };
    paletteCache = palData.palette || {};
    return { catalog: catalogCache, palettes: paletteCache };
  }

  function syncLegacyPanelState(appState) {
    if (!appState || typeof appState !== 'object') return;
    if (window.OSSAppearance && typeof OSSAppearance.setState === 'function') {
      OSSAppearance.setState(appState);
    }
    var targets = appState.targets || {};
    if (typeof window.cachedOverlayThemes === 'object' && window.cachedOverlayThemes) {
      Object.keys(targets).forEach(function (tid) {
        var entry = targets[tid] || {};
        var sp = splitTarget(tid);
        var legacyKey = sp.kind === 'scene' ? sp.id : tid;
        if (entry.theme) {
          window.cachedOverlayThemes[legacyKey] = entry.theme;
        }
        if (window.cachedOverlayShapes && typeof window.cachedOverlayShapes === 'object') {
          if (entry.shape && entry.shape !== 'original') {
            window.cachedOverlayShapes[legacyKey] = entry.shape;
          } else {
            delete window.cachedOverlayShapes[legacyKey];
          }
        }
      });
    }
    if (window.ComponentThemes && typeof ComponentThemes.paintStatusChips === 'function') {
      try { ComponentThemes.paintStatusChips(); } catch (e) {}
    }
    if (window.AlertsStudio && typeof AlertsStudio.updatePreview === 'function') {
      try { AlertsStudio.updatePreview(false); } catch (e2) {}
    }
  }

  function getAllowedShapesForTarget(tid, catalog) {
    var sp = splitTarget(tid);
    var packs = (catalog && catalog.packs) || [];
    var allowedSet = null;
    if (sp.kind === 'widget' || sp.kind === 'alert') {
      allowedSet = {};
      var list = sp.kind === 'widget'
        ? ((catalog.components && catalog.components.widgets) || [])
        : ((catalog.components && catalog.components.alerts) || []);
      list.forEach(function (item) {
        if (item && item.id === sp.id) {
          (item.shapes || []).forEach(function (s) { allowedSet[s] = true; });
        }
      });
    }

    var groups = [];
    packs.forEach(function (p) {
      var pShapes = (p.shapes || []).filter(function (s) {
        if (!s || !s.id || s.id === 'minimal_ghost') return false;
        return allowedSet ? !!allowedSet[s.id] : true;
      });
      if (pShapes.length) {
        groups.push({
          label: (p.icon ? p.icon + ' ' : '📦 ') + (p.name || p.id),
          shapes: pShapes.map(function (s) {
            return { id: s.id, name: (s.icon ? s.icon + ' ' : '📐 ') + (s.name || s.id) };
          })
        });
      }
    });

    if (sp.kind === 'widget' || sp.kind === 'alert') {
      var genericFiltered = GENERIC_SHAPES.filter(function (g) {
        return !allowedSet || !!allowedSet[g.id];
      });
      if (genericFiltered.length) {
        groups.push({
          label: '🔷 Siluetas Universales de Componente',
          shapes: genericFiltered
        });
      }
    }

    return groups;
  }

  function getPaletteSwatches(themeId) {
    var pal = (paletteCache && themeId && paletteCache[themeId]) ? paletteCache[themeId] : null;
    if (!pal || !pal.tokens) return [];
    var keys = [
      '--color-accent-cyan',
      '--color-accent-orange',
      '--color-text-light',
      '--color-text-dim',
      '--color-bg-dark',
      '--color-panel-bg'
    ];
    var seen = {};
    var out = [];
    keys.forEach(function (k) {
      var hex = extractHex(pal.tokens[k], '');
      if (hex && !seen[hex]) {
        seen[hex] = true;
        out.push({ hex: hex, label: k.replace('--color-', '') + ' (' + hex + ')' });
      }
    });
    return out;
  }

  function resolveThemeDefaultHex(themeId, tokenHint, fallback) {
    var pal = (paletteCache && themeId && paletteCache[themeId]) ? paletteCache[themeId] : null;
    if (pal && pal.tokens && pal.tokens[tokenHint]) {
      return extractHex(pal.tokens[tokenHint], fallback);
    }
    return fallback;
  }

  function postLivePreview(inst) {
    var iframe = typeof inst.previewIframe === 'function' ? inst.previewIframe() : inst.previewIframe;
    if (!iframe || !iframe.contentWindow) return;
    var draft = inst.draft;
    var effTheme = (!draft.inheritGlobal || inst.targetId === 'global')
      ? (draft.theme || '')
      : ((catalogCache && catalogCache.state && catalogCache.state.global && catalogCache.state.global.enabled && catalogCache.state.global.theme) || draft.theme || '');
    var globalShape = (catalogCache && catalogCache.state && catalogCache.state.global && catalogCache.state.global.enabled && catalogCache.state.global.shape) || 'original';
    var effShape = (draft.shape && draft.shape !== 'original')
      ? draft.shape
      : ((draft.inheritGlobal && inst.targetId !== 'global') ? globalShape : (draft.shape || 'original'));
    var msg = {
      type: 'oss:appearance-preview',
      targetId: inst.targetId,
      inheritGlobal: draft.inheritGlobal,
      theme: effTheme || null,
      shape: effShape === 'original' ? null : effShape,
      overrides: Object.assign({}, draft.overrides || {})
    };
    try {
      iframe.contentWindow.postMessage(msg, '*');
    } catch (e) {}
  }

  function buildHtml(inst) {
    var uid = inst.uid;
    var tid = inst.targetId;
    var sp = splitTarget(tid);
    var d = inst.draft;
    var packs = (catalogCache && catalogCache.packs) || [];
    var shapeGroups = getAllowedShapesForTarget(tid, catalogCache);

    var activeThemeForSwatches = d.theme || (catalogCache && catalogCache.state && catalogCache.state.global && catalogCache.state.global.theme) || 'maker';
    var swatches = getPaletteSwatches(activeThemeForSwatches);

    // 1. Theme options
    var emptyThemeLabel = sp.kind === 'scene'
      ? '— Tema original de la escena / Global —'
      : (sp.kind === 'global' ? '— Seleccionar tema base —' : '— Sin tema forzado (nativo / global) —');
    var themeOpts = '<option value="">' + esc(emptyThemeLabel) + '</option>';
    packs.forEach(function (p) {
      var pThemes = p.themes || [];
      if (!pThemes.length) return;
      themeOpts += '<optgroup label="' + esc((p.icon ? p.icon + ' ' : '') + (p.name || p.id)) + '">';
      pThemes.forEach(function (t) {
        var tId = t.id || t;
        var tName = t.name || tId;
        themeOpts += '<option value="' + esc(tId) + '"' + (String(tId) === String(d.theme || '') ? ' selected' : '') + '>' + esc(tName) + '</option>';
      });
      themeOpts += '</optgroup>';
    });

    // 2. Shape options
    var curShape = d.shape || 'original';
    var shapeOpts = '<option value="original"' + (curShape === 'original' || !curShape ? ' selected' : '') + '>— Forma original del Tema / Pack —</option>';
    shapeOpts += '<option value="minimal_ghost"' + (curShape === 'minimal_ghost' ? ' selected' : '') + '>👻 Minimal Ghost (100% Transparente · Solo Texto)</option>';
    shapeGroups.forEach(function (g) {
      shapeOpts += '<optgroup label="' + esc(g.label) + '">';
      g.shapes.forEach(function (s) {
        shapeOpts += '<option value="' + esc(s.id) + '"' + (String(s.id) === String(curShape) ? ' selected' : '') + '>' + esc(s.name) + '</option>';
      });
      shapeOpts += '</optgroup>';
    });

    // 3. Mode bar (for non-global targets)
    var modeBarHtml = '';
    if (sp.kind !== 'global') {
      modeBarHtml =
        '<div class="oss-ai-mode-bar">' +
          '<div class="oss-ai-mode-pills" role="group" aria-label="Modo de herencia de apariencia">' +
            '<button type="button" class="oss-ai-mode-btn ' + (d.inheritGlobal ? 'is-active' : '') + '" data-ai-action="set-inherit" data-val="true">' +
              '🌐 Seguir Tema/Forma Global' +
            '</button>' +
            '<button type="button" class="oss-ai-mode-btn ' + (!d.inheritGlobal ? 'is-active' : '') + '" data-ai-action="set-inherit" data-val="false">' +
              '🎯 Personalizar este elemento' +
            '</button>' +
          '</div>' +
          '<button type="button" class="btn-action-test" style="font-size:10px;padding:4px 9px;" data-ai-action="reset-target" title="Restaurar este elemento a sus valores de fábrica" aria-label="Restaurar elemento completo a fábrica">' +
            '↺ Restaurar todo a Fábrica' +
          '</button>' +
        '</div>';
    }

    // 4. Palette swatches strip
    var paletteStripHtml = swatches.length
      ? '<div class="oss-ai-palette-strip">' +
          '<span style="font-size:10px;color:var(--color-text-dim);">Muestras del tema:</span>' +
          swatches.map(function (sw) {
            return '<button type="button" class="oss-ai-swatch-chip" style="background:' + esc(sw.hex) + ';" title="Copiar color ' + esc(sw.label) + '" aria-label="Copiar color ' + esc(sw.hex) + '" data-ai-action="copy-hex" data-hex="' + esc(sw.hex) + '"></button>';
          }).join('') +
        '</div>'
      : '';

    // 5. Color Override Fields
    var colorFieldsList = COLOR_FIELDS.slice();
    if (sp.kind === 'scene' || sp.kind === 'global') {
      colorFieldsList.push({ key: 'bgCanvas', label: 'Fondo de Lienzo (Escena)', fallback: '#0E1217', tokenHint: '--color-bg-dark' });
    }

    var ov = d.overrides || {};
    var colorCardsHtml = colorFieldsList.map(function (cf) {
      var rawVal = ov[cf.key];
      var isEdited = rawVal !== undefined && rawVal !== null && rawVal !== '';
      var displayHex = isEdited
        ? extractHex(rawVal, cf.fallback)
        : resolveThemeDefaultHex(activeThemeForSwatches, cf.tokenHint, cf.fallback);
      var inputId = uid + '-ov-' + cf.key;
      var hexId = uid + '-hex-' + cf.key;
      var miniSwatches = swatches.slice(0, 5).map(function (sw) {
        return '<button type="button" class="oss-ai-mini-swatch" style="background:' + esc(sw.hex) + ';" title="Aplicar ' + esc(sw.hex) + ' a ' + esc(cf.label) + '" aria-label="Aplicar ' + esc(sw.hex) + ' a ' + esc(cf.label) + '" data-ai-action="quick-color" data-key="' + esc(cf.key) + '" data-hex="' + esc(sw.hex) + '"></button>';
      }).join('');

      return (
        '<div class="oss-ai-field ' + (isEdited ? 'is-overridden' : '') + '" data-ai-field="' + esc(cf.key) + '">' +
          '<div class="oss-ai-field-top">' +
            '<label class="oss-ai-field-label" for="' + esc(inputId) + '">' +
              '<span>' + esc(cf.label) + '</span>' +
              (isEdited ? '<span class="oss-ai-edited-dot">Editado</span>' : '') +
            '</label>' +
            '<button type="button" class="oss-ai-reset-btn" data-ai-action="reset-key" data-key="' + esc(cf.key) + '" title="Restaurar ' + esc(cf.label) + ' al color del Tema" aria-label="Restaurar ' + esc(cf.label) + '"' + (isEdited ? '' : ' disabled') + '>↺</button>' +
          '</div>' +
          '<div class="oss-ai-color-row">' +
            '<input type="color" id="' + esc(inputId) + '" class="oss-ai-color-input" value="' + esc(displayHex) + '" data-ai-color="' + esc(cf.key) + '">' +
            '<input type="text" id="' + esc(hexId) + '" class="oss-ai-hex-input" aria-label="Código HEX para ' + esc(cf.label) + '" value="' + esc(isEdited ? rawVal : displayHex) + '" maxlength="7" data-ai-hex="' + esc(cf.key) + '">' +
          '</div>' +
          (miniSwatches ? '<div class="oss-ai-mini-swatches">' + miniSwatches + '</div>' : '') +
        '</div>'
      );
    }).join('');

    // 6. Sliders & Selects (panelOpacity, glowIntensity, borderWidth, borderStyle, fontDisplay, fontBody, fontScale)
    var opEdited = ov.panelOpacity !== undefined && ov.panelOpacity !== null && ov.panelOpacity !== '';
    var opVal = opEdited ? Number(ov.panelOpacity) : 88;

    var glowEdited = ov.glowIntensity !== undefined && ov.glowIntensity !== null && ov.glowIntensity !== '';
    var glowVal = glowEdited ? Number(ov.glowIntensity) : 55;

    var bwEdited = ov.borderWidth !== undefined && ov.borderWidth !== null && ov.borderWidth !== '';
    var bwVal = bwEdited ? Number(ov.borderWidth) : 2;

    var bsEdited = ov.borderStyle !== undefined && ov.borderStyle !== null && ov.borderStyle !== '';
    var bsVal = bsEdited ? String(ov.borderStyle) : '';

    var fdEdited = ov.fontDisplay !== undefined && ov.fontDisplay !== null && ov.fontDisplay !== '';
    var fdVal = fdEdited ? String(ov.fontDisplay) : '';

    var fbEdited = ov.fontBody !== undefined && ov.fontBody !== null && ov.fontBody !== '';
    var fbVal = fbEdited ? String(ov.fontBody) : '';

    var fsEdited = ov.fontScale !== undefined && ov.fontScale !== null && ov.fontScale !== '';
    var fsPct = fsEdited ? Math.round(Number(ov.fontScale) * 100) : 100;

    function fontSelectOptions(selected) {
      return FONT_OPTIONS.map(function (fo) {
        return '<option value="' + esc(fo.value) + '"' + (fo.value === selected ? ' selected' : '') + '>' + esc(fo.label) + '</option>';
      }).join('');
    }

    var extraControlsHtml =
      // Panel Opacity
      '<div class="oss-ai-field ' + (opEdited ? 'is-overridden' : '') + '">' +
        '<div class="oss-ai-field-top">' +
          '<label class="oss-ai-field-label" for="' + esc(uid + '-ov-panelOpacity') + '">' +
            '<span>Opacidad de Panel</span>' +
            (opEdited ? '<span class="oss-ai-edited-dot">Editado</span>' : '') +
          '</label>' +
          '<button type="button" class="oss-ai-reset-btn" data-ai-action="reset-key" data-key="panelOpacity" title="Restaurar opacidad de panel" aria-label="Restaurar opacidad de panel"' + (opEdited ? '' : ' disabled') + '>↺</button>' +
        '</div>' +
        '<div class="oss-ai-range-row">' +
          '<input type="range" id="' + esc(uid + '-ov-panelOpacity') + '" min="0" max="100" step="1" value="' + opVal + '" data-ai-range="panelOpacity">' +
          '<span class="oss-ai-range-val" data-ai-range-lbl="panelOpacity">' + opVal + '%</span>' +
        '</div>' +
      '</div>' +

      // Glow Intensity
      '<div class="oss-ai-field ' + (glowEdited ? 'is-overridden' : '') + '">' +
        '<div class="oss-ai-field-top">' +
          '<label class="oss-ai-field-label" for="' + esc(uid + '-ov-glowIntensity') + '">' +
            '<span>Resplandor / Glow</span>' +
            (glowEdited ? '<span class="oss-ai-edited-dot">Editado</span>' : '') +
          '</label>' +
          '<button type="button" class="oss-ai-reset-btn" data-ai-action="reset-key" data-key="glowIntensity" title="Restaurar brillo neón" aria-label="Restaurar brillo neón"' + (glowEdited ? '' : ' disabled') + '>↺</button>' +
        '</div>' +
        '<div class="oss-ai-range-row">' +
          '<input type="range" id="' + esc(uid + '-ov-glowIntensity') + '" min="0" max="100" step="1" value="' + glowVal + '" data-ai-range="glowIntensity">' +
          '<span class="oss-ai-range-val" data-ai-range-lbl="glowIntensity">' + glowVal + '%</span>' +
        '</div>' +
      '</div>' +

      // Border Width
      '<div class="oss-ai-field ' + (bwEdited ? 'is-overridden' : '') + '">' +
        '<div class="oss-ai-field-top">' +
          '<label class="oss-ai-field-label" for="' + esc(uid + '-ov-borderWidth') + '">' +
            '<span>Grosor de Borde</span>' +
            (bwEdited ? '<span class="oss-ai-edited-dot">Editado</span>' : '') +
          '</label>' +
          '<button type="button" class="oss-ai-reset-btn" data-ai-action="reset-key" data-key="borderWidth" title="Restaurar grosor de borde" aria-label="Restaurar grosor de borde"' + (bwEdited ? '' : ' disabled') + '>↺</button>' +
        '</div>' +
        '<div class="oss-ai-range-row">' +
          '<input type="range" id="' + esc(uid + '-ov-borderWidth') + '" min="0" max="12" step="0.5" value="' + bwVal + '" data-ai-range="borderWidth">' +
          '<span class="oss-ai-range-val" data-ai-range-lbl="borderWidth">' + bwVal + 'px</span>' +
        '</div>' +
      '</div>' +

      // Border Style
      '<div class="oss-ai-field ' + (bsEdited ? 'is-overridden' : '') + '">' +
        '<div class="oss-ai-field-top">' +
          '<label class="oss-ai-field-label" for="' + esc(uid + '-ov-borderStyle') + '">' +
            '<span>Trazo de Borde</span>' +
            (bsEdited ? '<span class="oss-ai-edited-dot">Editado</span>' : '') +
          '</label>' +
          '<button type="button" class="oss-ai-reset-btn" data-ai-action="reset-key" data-key="borderStyle" title="Restaurar estilo de borde" aria-label="Restaurar estilo de borde"' + (bsEdited ? '' : ' disabled') + '>↺</button>' +
        '</div>' +
        '<select id="' + esc(uid + '-ov-borderStyle') + '" class="form-select" style="font-size:11px;padding:5px 8px;" data-ai-select="borderStyle">' +
          '<option value=""' + (!bsVal ? ' selected' : '') + '>— Heredar de la Forma —</option>' +
          '<option value="solid"' + (bsVal === 'solid' ? ' selected' : '') + '>Línea Sólida (Solid)</option>' +
          '<option value="dashed"' + (bsVal === 'dashed' ? ' selected' : '') + '>Discontinua / Blueprint (Dashed)</option>' +
          '<option value="double"' + (bsVal === 'double' ? ' selected' : '') + '>Doble Marco (Double)</option>' +
          '<option value="dotted"' + (bsVal === 'dotted' ? ' selected' : '') + '>Punteada (Dotted)</option>' +
          '<option value="none"' + (bsVal === 'none' ? ' selected' : '') + '>Sin Borde (None)</option>' +
        '</select>' +
      '</div>' +

      // Font Display
      '<div class="oss-ai-field ' + (fdEdited ? 'is-overridden' : '') + '">' +
        '<div class="oss-ai-field-top">' +
          '<label class="oss-ai-field-label" for="' + esc(uid + '-ov-fontDisplay') + '">' +
            '<span>Fuente de Titulares</span>' +
            (fdEdited ? '<span class="oss-ai-edited-dot">Editado</span>' : '') +
          '</label>' +
          '<button type="button" class="oss-ai-reset-btn" data-ai-action="reset-key" data-key="fontDisplay" title="Restaurar fuente de titulares" aria-label="Restaurar fuente de titulares"' + (fdEdited ? '' : ' disabled') + '>↺</button>' +
        '</div>' +
        '<select id="' + esc(uid + '-ov-fontDisplay') + '" class="form-select" style="font-size:11px;padding:5px 8px;" data-ai-select="fontDisplay">' +
          fontSelectOptions(fdVal) +
        '</select>' +
      '</div>' +

      // Font Body
      '<div class="oss-ai-field ' + (fbEdited ? 'is-overridden' : '') + '">' +
        '<div class="oss-ai-field-top">' +
          '<label class="oss-ai-field-label" for="' + esc(uid + '-ov-fontBody') + '">' +
            '<span>Fuente de Lectura / Cuerpo</span>' +
            (fbEdited ? '<span class="oss-ai-edited-dot">Editado</span>' : '') +
          '</label>' +
          '<button type="button" class="oss-ai-reset-btn" data-ai-action="reset-key" data-key="fontBody" title="Restaurar fuente de cuerpo" aria-label="Restaurar fuente de cuerpo"' + (fbEdited ? '' : ' disabled') + '>↺</button>' +
        '</div>' +
        '<select id="' + esc(uid + '-ov-fontBody') + '" class="form-select" style="font-size:11px;padding:5px 8px;" data-ai-select="fontBody">' +
          fontSelectOptions(fbVal) +
        '</select>' +
      '</div>' +

      // Font Scale
      '<div class="oss-ai-field ' + (fsEdited ? 'is-overridden' : '') + '">' +
        '<div class="oss-ai-field-top">' +
          '<label class="oss-ai-field-label" for="' + esc(uid + '-ov-fontScale') + '">' +
            '<span>Escala de Texto</span>' +
            (fsEdited ? '<span class="oss-ai-edited-dot">Editado</span>' : '') +
          '</label>' +
          '<button type="button" class="oss-ai-reset-btn" data-ai-action="reset-key" data-key="fontScale" title="Restaurar escala de texto" aria-label="Restaurar escala de texto"' + (fsEdited ? '' : ' disabled') + '>↺</button>' +
        '</div>' +
        '<div class="oss-ai-range-row">' +
          '<input type="range" id="' + esc(uid + '-ov-fontScale') + '" min="75" max="150" step="5" value="' + fsPct + '" data-ai-range="fontScale">' +
          '<span class="oss-ai-range-val" data-ai-range-lbl="fontScale">' + fsPct + '%</span>' +
        '</div>' +
      '</div>';

    var activeOverridesCount = Object.keys(ov).filter(function (k) {
      return ov[k] !== undefined && ov[k] !== null && ov[k] !== '';
    }).length;

    return (
      '<div class="oss-ai-root" data-ai-target="' + esc(tid) + '">' +
        modeBarHtml +

        // CAPA 1: TEMA × FORMA
        '<div class="oss-ai-card">' +
          '<div class="oss-ai-card-head">' +
            '<span class="oss-ai-card-title"><span>🎨</span><span>Capa 1 · Base Combinable (Tema × Forma)</span></span>' +
            (d.inheritGlobal && sp.kind !== 'global'
              ? '<span style="font-size:10px;color:var(--color-accent-cyan);">🌐 Heredando del Stream Global (elegir abajo pasa a modo personalizado)</span>'
              : '<span style="font-size:10px;color:#FF783F;">🎯 Asignación específica activa</span>') +
          '</div>' +
          '<div class="oss-ai-grid-2">' +
            '<div>' +
              '<label style="font-size:11px;font-weight:700;color:#E2E8F0;display:block;margin-bottom:5px;" for="' + esc(uid + '-base-theme') + '">🎨 Tema (Paleta y Luz)</label>' +
              '<select id="' + esc(uid + '-base-theme') + '" class="form-select" style="font-size:12px;" data-ai-base="theme">' +
                themeOpts +
              '</select>' +
            '</div>' +
            '<div>' +
              '<label style="font-size:11px;font-weight:700;color:#E2E8F0;display:block;margin-bottom:5px;" for="' + esc(uid + '-base-shape') + '">📐 Forma Física / Silueta</label>' +
              '<select id="' + esc(uid + '-base-shape') + '" class="form-select" style="font-size:12px;" data-ai-base="shape">' +
                shapeOpts +
              '</select>' +
            '</div>' +
          '</div>' +
          paletteStripHtml +
        '</div>' +

        // CAPA 2: OVERRIDES GRANULARES
        '<div class="oss-ai-card">' +
          '<div class="oss-ai-card-head">' +
            '<span class="oss-ai-card-title"><span>🎛️</span><span>Capa 2 · Colores y Tipografía Independientes (' + activeOverridesCount + ' activos)</span></span>' +
            '<button type="button" class="btn-action-test" style="font-size:10px;padding:4px 9px;" data-ai-action="reset-all-overrides" title="Borrar solo los overrides de color/fuente conservando el Tema y la Forma" aria-label="Restaurar todos los colores al Tema"' + (activeOverridesCount ? '' : ' disabled') + '>' +
              '↺ Restaurar todos los colores al Tema' +
            '</button>' +
          '</div>' +
          '<div style="font-size:11px;color:var(--color-text-dim);line-height:1.45;">' +
            'Cualquier ajuste que toques aquí <strong>gana limpiamente</strong> sobre el Tema y sobre el material de la Forma (p. ej. poner textos en rojo manteniendo marcos Cozy o PCB). Usa <strong>↺</strong> para devolver cualquier propiedad individual al Tema.' +
          '</div>' +
          '<div class="oss-ai-overrides-grid">' +
            colorCardsHtml +
            extraControlsHtml +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  function hydrateDraftFromState(tid) {
    var st = (catalogCache && catalogCache.state) || { global: {}, targets: {} };
    if (tid === 'global') {
      var g = st.global || {};
      return {
        inheritGlobal: true,
        theme: g.theme || 'maker',
        shape: g.shape || 'original',
        overrides: Object.assign({}, g.overrides || {})
      };
    }
    var t = (st.targets && st.targets[tid]) || {};
    return {
      inheritGlobal: t.inheritGlobal !== false,
      theme: t.theme || '',
      shape: t.shape || 'original',
      overrides: Object.assign({}, t.overrides || {})
    };
  }

  async function persistChange(inst, patch, toastMsg) {
    var api = window.API;
    if (!api) return;
    try {
      var res;
      if (inst.targetId === 'global') {
        res = await api.saveGlobalAppearance(patch);
      } else {
        res = await api.saveTargetAppearance(Object.assign({ targetId: inst.targetId }, patch));
      }
      if (res && res.appearanceState) {
        catalogCache.state = res.appearanceState;
        syncLegacyPanelState(res.appearanceState);
      } else {
        await ensureCatalogs(true);
        syncLegacyPanelState(catalogCache.state);
      }
      inst.draft = hydrateDraftFromState(inst.targetId);
      postLivePreview(inst);
      if (typeof inst.onUpdated === 'function') {
        try { inst.onUpdated(inst.draft, res); } catch (cbErr) {}
      }
      if (toastMsg) toast(toastMsg, 'success');
    } catch (err) {
      toast('✗ No se pudo guardar apariencia: ' + (err && err.message ? err.message : err), 'error');
    }
  }

  function scheduleOverrideSave(inst, key, value) {
    if (inst.saveTimers[key]) {
      clearTimeout(inst.saveTimers[key]);
    }
    inst.saveTimers[key] = setTimeout(async function () {
      delete inst.saveTimers[key];
      var ovPatch = {};
      ovPatch[key] = value;
      await persistChange(inst, { overrides: ovPatch, mergeOverrides: true }, null);
      renderInstance(inst);
    }, 180);
  }

  function bindEvents(inst) {
    var root = inst.el;
    if (!root || root.__ossAiBound) return;
    root.__ossAiBound = true;

    root.addEventListener('click', async function (ev) {
      var btn = ev.target.closest('[data-ai-action]');
      if (!btn) return;
      var action = btn.getAttribute('data-ai-action');

      if (action === 'set-inherit') {
        var nextInherit = btn.getAttribute('data-val') === 'true';
        inst.draft.inheritGlobal = nextInherit;
        await persistChange(inst, { inheritGlobal: nextInherit }, nextInherit ? '🌐 Siguiendo apariencia global' : '🎯 Modo personalizado activado');
        renderInstance(inst);
      } else if (action === 'reset-target') {
        if (!window.API || !API.resetTargetAppearance) return;
        try {
          var r = await API.resetTargetAppearance(inst.targetId);
          if (r && r.appearanceState) {
            catalogCache.state = r.appearanceState;
            syncLegacyPanelState(r.appearanceState);
          } else {
            await ensureCatalogs(true);
            syncLegacyPanelState(catalogCache.state);
          }
          inst.draft = hydrateDraftFromState(inst.targetId);
          renderInstance(inst);
          postLivePreview(inst);
          if (typeof inst.onUpdated === 'function') inst.onUpdated(inst.draft, r);
          toast('↺ Elemento restaurado a sus valores de fábrica', 'success');
        } catch (err) {
          toast('✗ Error al restaurar: ' + err.message, 'error');
        }
      } else if (action === 'reset-key') {
        var key = btn.getAttribute('data-key');
        if (!key || !window.API || !API.resetAppearanceOverride) return;
        delete inst.draft.overrides[key];
        postLivePreview(inst);
        try {
          var rk = await API.resetAppearanceOverride(inst.targetId, key);
          if (rk && rk.appearanceState) {
            catalogCache.state = rk.appearanceState;
            syncLegacyPanelState(rk.appearanceState);
          } else {
            await ensureCatalogs(true);
          }
          inst.draft = hydrateDraftFromState(inst.targetId);
          renderInstance(inst);
          if (typeof inst.onUpdated === 'function') inst.onUpdated(inst.draft, rk);
          toast('↺ Propiedad restaurada al Tema', 'info');
        } catch (err2) {
          toast('✗ No se pudo restaurar propiedad: ' + err2.message, 'error');
        }
      } else if (action === 'reset-all-overrides') {
        if (!window.API || !API.resetAppearanceOverride) return;
        inst.draft.overrides = {};
        postLivePreview(inst);
        try {
          var ra = await API.resetAppearanceOverride(inst.targetId, 'all');
          if (ra && ra.appearanceState) {
            catalogCache.state = ra.appearanceState;
            syncLegacyPanelState(ra.appearanceState);
          } else {
            await ensureCatalogs(true);
          }
          inst.draft = hydrateDraftFromState(inst.targetId);
          renderInstance(inst);
          if (typeof inst.onUpdated === 'function') inst.onUpdated(inst.draft, ra);
          toast('↺ Todos los colores restaurados al Tema', 'success');
        } catch (err3) {
          toast('✗ No se pudieron restaurar los colores: ' + err3.message, 'error');
        }
      } else if (action === 'quick-color') {
        var qKey = btn.getAttribute('data-key');
        var qHex = btn.getAttribute('data-hex');
        if (!qKey || !qHex) return;
        inst.draft.overrides[qKey] = qHex.toUpperCase();
        postLivePreview(inst);
        await persistChange(inst, { overrides: (function () { var o = {}; o[qKey] = qHex.toUpperCase(); return o; })(), mergeOverrides: true }, null);
        renderInstance(inst);
      } else if (action === 'copy-hex') {
        var cHex = btn.getAttribute('data-hex');
        if (cHex && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(cHex).then(function () {
            toast('📋 Color ' + cHex + ' copiado', 'info');
          }).catch(function () {});
        }
      }
    });

    root.addEventListener('input', function (ev) {
      var t = ev.target;
      var colorKey = t.getAttribute('data-ai-color');
      if (colorKey) {
        var hex = String(t.value || '').toUpperCase();
        inst.draft.overrides[colorKey] = hex;
        var hexInput = root.querySelector('[data-ai-hex="' + colorKey + '"]');
        if (hexInput) hexInput.value = hex;
        postLivePreview(inst);
        scheduleOverrideSave(inst, colorKey, hex);
        return;
      }

      var hexKey = t.getAttribute('data-ai-hex');
      if (hexKey) {
        var rawHex = String(t.value || '').trim().toUpperCase();
        if (/^#[0-9A-F]{6}$/.test(rawHex)) {
          inst.draft.overrides[hexKey] = rawHex;
          var picker = root.querySelector('[data-ai-color="' + hexKey + '"]');
          if (picker) picker.value = rawHex;
          postLivePreview(inst);
          scheduleOverrideSave(inst, hexKey, rawHex);
        }
        return;
      }

      var rangeKey = t.getAttribute('data-ai-range');
      if (rangeKey) {
        var rawNum = Number(t.value);
        var lbl = root.querySelector('[data-ai-range-lbl="' + rangeKey + '"]');
        if (rangeKey === 'fontScale') {
          var scale = Number((rawNum / 100).toFixed(2));
          inst.draft.overrides.fontScale = scale;
          if (lbl) lbl.textContent = Math.round(rawNum) + '%';
          postLivePreview(inst);
          scheduleOverrideSave(inst, 'fontScale', scale);
        } else if (rangeKey === 'borderWidth') {
          inst.draft.overrides.borderWidth = rawNum;
          if (lbl) lbl.textContent = rawNum + 'px';
          postLivePreview(inst);
          scheduleOverrideSave(inst, 'borderWidth', rawNum);
        } else {
          inst.draft.overrides[rangeKey] = Math.round(rawNum);
          if (lbl) lbl.textContent = Math.round(rawNum) + '%';
          postLivePreview(inst);
          scheduleOverrideSave(inst, rangeKey, Math.round(rawNum));
        }
      }
    });

    root.addEventListener('change', async function (ev) {
      var t = ev.target;
      var baseRole = t.getAttribute('data-ai-base');
      if (baseRole === 'theme') {
        var chosenTheme = t.value || '';
        inst.draft.theme = chosenTheme;
        if (inst.targetId !== 'global') {
          inst.draft.inheritGlobal = !chosenTheme;
        }
        postLivePreview(inst);
        await persistChange(
          inst,
          inst.targetId === 'global'
            ? { theme: chosenTheme || 'maker', enabled: true }
            : { theme: chosenTheme, inheritGlobal: !chosenTheme },
          chosenTheme ? '✓ Tema aplicado' : '🌐 Heredando tema'
        );
        renderInstance(inst);
        return;
      }

      if (baseRole === 'shape') {
        var chosenShape = t.value || 'original';
        inst.draft.shape = chosenShape;
        postLivePreview(inst);
        var shapePatch = { shape: chosenShape };
        await persistChange(inst, shapePatch, chosenShape !== 'original' ? '✓ Forma aplicada' : '↺ Forma original del tema');
        renderInstance(inst);
        return;
      }

      var selKey = t.getAttribute('data-ai-select');
      if (selKey) {
        var selVal = t.value || '';
        if (!selVal) {
          delete inst.draft.overrides[selKey];
          postLivePreview(inst);
          if (window.API && API.resetAppearanceOverride) {
            var r = await API.resetAppearanceOverride(inst.targetId, selKey);
            if (r && r.appearanceState) {
              catalogCache.state = r.appearanceState;
              syncLegacyPanelState(r.appearanceState);
            }
          }
        } else {
          inst.draft.overrides[selKey] = selVal;
          postLivePreview(inst);
          var ovP = {};
          ovP[selKey] = selVal;
          await persistChange(inst, { overrides: ovP, mergeOverrides: true }, null);
        }
        renderInstance(inst);
      }
    });
  }

  function renderInstance(inst) {
    if (!inst || !inst.el) return;
    inst.el.innerHTML = buildHtml(inst);
  }

  var nextUidCounter = 1;

  async function mount(containerOrId, opts) {
    var el = typeof containerOrId === 'string' ? document.getElementById(containerOrId) : containerOrId;
    if (!el) return null;
    opts = opts || {};
    var tid = normalizeTargetId(opts.targetId || 'global');

    el.innerHTML = '<div style="font-size:11px;color:var(--color-text-dim);padding:10px;">Cargando inspector de apariencia…</div>';
    await ensureCatalogs(!!opts.forceReload);

    var uid = el.getAttribute('data-oss-ai-uid');
    if (!uid) {
      uid = 'oss-ai-' + (nextUidCounter++);
      el.setAttribute('data-oss-ai-uid', uid);
    }

    var inst = {
      uid: uid,
      el: el,
      targetId: tid,
      previewIframe: opts.previewIframe || null,
      onUpdated: opts.onUpdated || null,
      draft: hydrateDraftFromState(tid),
      saveTimers: {}
    };
    instances.set(uid, inst);
    renderInstance(inst);
    bindEvents(inst);
    setTimeout(function () { postLivePreview(inst); }, 120);
    return inst;
  }

  function previewUrlForTarget(tid) {
    var sp = splitTarget(tid);
    if (sp.kind === 'widget') {
      return { url: '/widgets/' + encodeURIComponent(sp.id) + '/index.html?preview=true&t=' + Date.now(), isWidget: true, widgetId: sp.id };
    }
    if (sp.kind === 'alert') {
      return { url: '/alerts/index.html?preview=true&mode=' + encodeURIComponent(sp.id) + '&t=' + Date.now(), isWidget: false };
    }
    if (sp.kind === 'scene') {
      var sc = (typeof window.getSceneByKey === 'function' && window.getSceneByKey(sp.id)) ||
        ((window.OSS_SCENES || []).find(function (x) { return x.key === sp.id; }));
      var p = (sc && sc.path) ? sc.path : ('/scenes/' + encodeURIComponent(sp.id) + '/index.html');
      return { url: p + '?t=' + Date.now(), isWidget: false };
    }
    return { url: '/scenes/game/index.html?t=' + Date.now(), isWidget: false };
  }

  function ensureModalDom() {
    var existing = document.getElementById('oss-appearance-inspector-modal');
    if (existing) return existing;

    var modal = document.createElement('div');
    modal.id = 'oss-appearance-inspector-modal';
    modal.className = 'oss-ai-modal-backdrop';
    modal.addEventListener('click', function (ev) {
      if (ev.target === modal) closeModal();
    });
    modal.innerHTML =
      '<div class="oss-ai-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="oss-ai-modal-title">' +
        '<div class="oss-ai-modal-header">' +
          '<div style="display:flex;align-items:center;gap:10px;">' +
            '<span style="font-size:20px;">🎨</span>' +
            '<div>' +
              '<div id="oss-ai-modal-title" style="font-size:14px;font-weight:800;color:#fff;">Inspector de Apariencia y Colores</div>' +
              '<div id="oss-ai-modal-sub" style="font-family:var(--font-tech);font-size:11px;color:var(--color-accent-cyan);"></div>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="btn-action-test" style="padding:4px 10px;font-size:13px;" aria-label="Cerrar inspector de apariencia" onclick="AppearanceInspector.closeModal()">✕ Cerrar</button>' +
        '</div>' +
        '<div class="oss-ai-modal-body">' +
          '<div id="oss-ai-modal-mount"></div>' +
          '<div class="oss-ai-preview-stage">' +
            '<div style="padding:8px 12px;border-bottom:1px solid rgba(255,255,255,0.08);display:flex;justify-content:space-between;align-items:center;font-family:var(--font-tech);font-size:10px;color:var(--color-accent-cyan);">' +
              '<span>📺 VISTA PREVIA EN VIVO (60 FPS SIN RECARGA)</span>' +
              '<span style="color:var(--color-text-dim);">OBS CANVAS</span>' +
            '</div>' +
            '<div id="oss-ai-modal-iframe-wrap" class="oss-ai-preview-iframe-wrap">' +
              '<iframe id="oss-ai-modal-iframe" title="Vista previa en vivo de apariencia"></iframe>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(modal);
    return modal;
  }

  var WIDGET_NATURAL_WIDTHS = {
    ticker: 720,
    shoutout: 640,
    promo: 640,
    goal: 540,
    timer: 500,
    chat: 480
  };

  function scaleModalIframe() {
    var wrap = document.getElementById('oss-ai-modal-iframe-wrap');
    var iframe = document.getElementById('oss-ai-modal-iframe');
    if (!wrap || !iframe) return;
    var w = wrap.clientWidth || 480;
    if (wrap.classList.contains('is-widget')) {
      var wid = wrap.getAttribute('data-widget-id') || '';
      var natW = WIDGET_NATURAL_WIDTHS[wid] || 560;
      var wScale = Math.min(1, w / natW);
      if (wScale < 0.99) {
        iframe.style.width = (100 / wScale).toFixed(2) + '%';
        iframe.style.height = (100 / wScale).toFixed(2) + '%';
        iframe.style.transform = 'scale(' + wScale.toFixed(4) + ')';
        iframe.style.transformOrigin = 'center center';
      } else {
        iframe.style.width = '100%';
        iframe.style.height = '100%';
        iframe.style.transform = 'none';
      }
      return;
    }
    iframe.style.width = '1920px';
    iframe.style.height = '1080px';
    iframe.style.transformOrigin = 'top left';
    var scale = w / 1920;
    iframe.style.transform = 'scale(' + scale.toFixed(4) + ')';
  }

  async function openModal(opts) {
    opts = opts || {};
    var tid = normalizeTargetId(opts.targetId || 'global');
    var modal = ensureModalDom();
    var titleEl = document.getElementById('oss-ai-modal-title');
    var subEl = document.getElementById('oss-ai-modal-sub');
    var wrap = document.getElementById('oss-ai-modal-iframe-wrap');
    var iframe = document.getElementById('oss-ai-modal-iframe');
    var mountEl = document.getElementById('oss-ai-modal-mount');

    if (titleEl) titleEl.textContent = opts.title || 'Inspector de Apariencia y Colores';
    if (subEl) subEl.textContent = tid;

    var prevInfo = previewUrlForTarget(tid);
    if (wrap) {
      wrap.classList.toggle('is-widget', !!prevInfo.isWidget);
      wrap.setAttribute('data-widget-id', prevInfo.widgetId || '');
      if (typeof ResizeObserver !== 'undefined' && !wrap._ossResizeObs) {
        wrap._ossResizeObs = new ResizeObserver(function () { scaleModalIframe(); });
        wrap._ossResizeObs.observe(wrap);
      }
    }
    if (iframe) {
      iframe.src = prevInfo.url;
    }

    modal.style.display = 'flex';
    setTimeout(scaleModalIframe, 40);

    var inst = await mount(mountEl, {
      targetId: tid,
      previewIframe: iframe,
      forceReload: true,
      onUpdated: opts.onUpdated || null
    });
    if (iframe && inst) {
      iframe.onload = function () {
        scaleModalIframe();
        setTimeout(function () { postLivePreview(inst); }, 150);
      };
    }
    modalState.instanceId = inst ? inst.uid : null;
    modalState.targetId = tid;
    return inst;
  }

  function closeModal() {
    var modal = document.getElementById('oss-appearance-inspector-modal');
    if (modal) modal.style.display = 'none';
    var iframe = document.getElementById('oss-ai-modal-iframe');
    if (iframe) iframe.src = 'about:blank';
  }

  window.addEventListener('resize', scaleModalIframe);

  return {
    mount: mount,
    openModal: openModal,
    closeModal: closeModal,
    ensureCatalogs: ensureCatalogs
  };
})();

