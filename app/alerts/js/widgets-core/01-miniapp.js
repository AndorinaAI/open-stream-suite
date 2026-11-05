// ====================================================================
// WIDGETS CORE: CONFIGURACIÓN CENTRAL, DRAWER, PESTAÑAS Y REGISTRO
// ====================================================================

var cachedWidgetsConfig = null;
var currentMiniAppWidget = null;
var activeMiniAppTab = 'controls'; // 'controls' | 'shortcuts' | 'code'

// Registro global de módulos de widgets
window.WidgetModules = window.WidgetModules || {};

// Cargar configuración de widgets desde el backend
async function loadWidgetsConfig() {
  try {
    if (!window.cachedWidgetManifests && window.API && typeof API.getLibraryCatalog === 'function') {
      try {
        const libCat = await API.getLibraryCatalog();
        if (typeof syncDynamicLibraryCatalog === 'function') {
          syncDynamicLibraryCatalog(libCat);
        } else if (libCat && Array.isArray(libCat.widgets)) {
          window.cachedWidgetManifests = {};
          libCat.widgets.forEach(w => { if (w && w.id) window.cachedWidgetManifests[w.id] = w; });
        }
      } catch (_) {}
    }
    const data = await API.getWidgetsConfig();
    if (data && data.config) {
      cachedWidgetsConfig = data.config;
      renderWidgetsGrid();
    }
  } catch (e) {
    console.error('Error cargando configuración de widgets:', e);
  }
}

// Renderizar la lista de tarjetas y sus accesos directos personalizados
function renderWidgetsGrid() {
  if (!cachedWidgetsConfig) return;

  // 1. Temporizador
  if (typeof renderTimerShortcuts === 'function') renderTimerShortcuts();

  // 2. Promoción (Shoutout)
  if (typeof renderPromoShortcuts === 'function') renderPromoShortcuts();

  // 3. Chat & Partículas
  if (typeof renderChatShortcuts === 'function') renderChatShortcuts();

  // 4. Barra de Objetivo
  if (typeof renderGoalShortcuts === 'function') renderGoalShortcuts();

  // 5. Marquesina (Ticker)
  if (typeof renderTickerShortcuts === 'function') renderTickerShortcuts();

  // 6. Widgets de terceros descubiertos por widget.json
  renderDynamicThirdPartyWidgets();

  if (window.i18n && typeof window.i18n.applyTranslations === 'function') {
    window.i18n.applyTranslations(document.getElementById('sec-widgets') || document);
  }
}

function renderDynamicThirdPartyWidgets() {
  const grid = document.querySelector('#sec-widgets .widget-showcase-grid');
  if (!grid || !window.cachedWidgetManifests) return;

  grid.querySelectorAll('[data-custom-widget-card="1"]').forEach(el => el.remove());
  const accordion = document.getElementById('widget-themes-accordion');

  Object.values(window.cachedWidgetManifests).forEach(mf => {
    if (!mf || !mf.id || mf.isBuiltin) return;
    const wid = String(mf.id);
    const rec = mf.recommendedSize || { width: 500, height: 200 };
    const card = document.createElement('div');
    card.className = 'widget-box';
    card.setAttribute('data-custom-widget-card', '1');
    const urlStr = `${window.location.origin}${mf.path || (`/widgets/${wid}/index.html`)}`;
    card.innerHTML = `
      <div class="widget-box-top">
        <div class="widget-header-row">
          <span class="widget-name">${escapeWidgetHtml(mf.icon || '🧩')} ${escapeWidgetHtml(mf.name || wid)}</span>
          <span class="widget-size-pill">${Number(rec.width) || 500} × ${Number(rec.height) || 200}</span>
        </div>
        <div class="widget-desc-text">
          ${escapeWidgetHtml(mf.description || `Widget modular de biblioteca (${wid})`)}
        </div>
        <div style="background: rgba(25, 29, 33, 0.5); border: 1px solid var(--color-border-dim); border-radius: 4px; padding: 12px; margin-top: 6px;">
          <div style="display: flex; gap: 6px; flex-wrap: wrap;">
            <button type="button" class="btn-action-primary" style="font-size: 11px; padding: 4px 10px;" onclick="openWidgetMiniApp('${escapeWidgetHtml(wid)}', 'controls')">⚙️ Configurar Widget</button>
            <button type="button" class="btn-stage-preset" style="font-size: 11px; padding: 4px 10px;" onclick="openWidgetMiniApp('${escapeWidgetHtml(wid)}', 'theme')">🎨 Apariencia</button>
            <button type="button" class="btn-stage-preset" style="font-size: 11px; padding: 4px 10px;" onclick="openWidgetMiniApp('${escapeWidgetHtml(wid)}', 'code')">💻 JSON</button>
            <button type="button" class="btn-stage-preset" style="font-size: 11px; padding: 4px 10px;" onclick="if(window.exportLibraryItem) exportLibraryItem('widget', '${escapeWidgetHtml(wid)}')">📤 .zip</button>
          </div>
        </div>
      </div>
      <div class="widget-url-box" style="margin-top: 10px;">
        <span class="widget-url-string">${escapeWidgetHtml(urlStr)}</span>
        <button class="btn-action-copy" onclick="copyText('${escapeWidgetHtml(urlStr)}')">📋 Copiar URL</button>
      </div>
    `;
    if (accordion && accordion.parentNode === grid) {
      grid.insertBefore(card, accordion);
    } else {
      grid.appendChild(card);
    }
  });
}

function escapeWidgetHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// ====================================================================
// APERTURA Y CONTROL DE MINI-APPS DE WIDGETS
// ====================================================================

async function openWidgetMiniApp(widgetId, initialTab = 'controls') {
  // Si la config aún no está cargada, la cargamos primero
  if (!cachedWidgetsConfig) {
    await loadWidgetsConfig();
  }
  currentMiniAppWidget = widgetId;
  const drawer = document.getElementById('widget-miniapp-drawer');
  if (!drawer) return;

  drawer.style.display = 'block';
  drawer.scrollIntoView({ behavior: 'smooth', block: 'start' });

  // Título e icono
  const tr = (k, fb) => (window.i18n && window.i18n.tr(k)) || fb;
  const titles = {
    timer: tr('widgets.timer_drawer_title', '⏱️ TEMPORIZADOR'),
    promo: tr('widgets.promo_drawer_title', '📢 GESTOR DE PROMOCIONES, PRODUCTOS Y QR'),
    shoutout: tr('widgets.shoutout_drawer_title', '📣 SHOUTOUT DE STREAMERS & QR'),
    chat: tr('widgets.chat_drawer_title', '💬 CHAT, PARTÍCULAS Y PERSONALIZACIÓN CSS'),
    goal: tr('widgets.goal_drawer_title', '🎯 BARRA DE METAS Y OBJETIVOS'),
    ticker: tr('widgets.ticker_drawer_title', '📰 MARQUESINA DE EVENTOS Y NOTICIAS')
  };
  document.getElementById('miniapp-title').textContent = titles[widgetId] || (`🧩 ${String(widgetId || '').toUpperCase()}`);

  // Configurar iframe de previsualización (modo preview=true para auto-escalado responsive)
  const iframes = {
    timer: '/widgets/timer/index.html?preview=true&t=' + Date.now(),
    promo: '/widgets/promo/index.html?preview=true&t=' + Date.now(),
    shoutout: '/widgets/shoutout/index.html?preview=true&t=' + Date.now(),
    chat: '/widgets/chat/index.html?preview=true&t=' + Date.now(),
    goal: '/widgets/goal/index.html?preview=true&t=' + Date.now(),
    ticker: '/widgets/ticker/index.html?preview=true&t=' + Date.now()
  };
  const pip = document.getElementById('miniapp-live-iframe');
  if (pip) {
    pip.src = iframes[widgetId] || (`/widgets/${encodeURIComponent(widgetId)}/index.html?preview=true&t=` + Date.now());
    setTimeout(() => {
      if (typeof setPipZoom === 'function') setPipZoom('fit');
    }, 30);
  }

  if (widgetId === 'chat') {
    setTimeout(() => {
      if (typeof simulateChatMessage === 'function') {
        simulateChatMessage('sub');
        simulateChatMessage('normal');
      }
    }, 400);
  } else if (widgetId === 'timer') {
    setTimeout(() => {
      if (typeof updateTimerPipPreview === 'function') updateTimerPipPreview();
    }, 400);
  } else if (widgetId === 'promo' || widgetId === 'shoutout') {
    setTimeout(() => {
      if (typeof updatePromoPipPreview === 'function') updatePromoPipPreview();
      if (typeof updateQRGeneratorPreview === 'function') updateQRGeneratorPreview();
    }, 400);
  } else if (widgetId === 'goal') {
    setTimeout(() => {
      if (typeof updateGoalPipPreview === 'function') updateGoalPipPreview();
    }, 400);
  }

  const chatProfilesTabBtn = document.getElementById('tab-btn-chat-profiles');
  if (chatProfilesTabBtn) {
    chatProfilesTabBtn.style.display = (widgetId === 'chat') ? 'inline-flex' : 'none';
  }

  switchMiniAppTab(initialTab);
}

function closeWidgetMiniApp() {
  const drawer = document.getElementById('widget-miniapp-drawer');
  if (drawer) drawer.style.display = 'none';
  currentMiniAppWidget = null;
}

function switchMiniAppTab(tabName) {
  activeMiniAppTab = tabName;
  document.querySelectorAll('.miniapp-tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-tab') === tabName);
  });

  const controlsView = document.getElementById('miniapp-view-controls');
  const chatProfilesView = document.getElementById('miniapp-view-chat-profiles');
  const shortcutsView = document.getElementById('miniapp-view-shortcuts');
  const codeView = document.getElementById('miniapp-view-code');
  const themeView = document.getElementById('miniapp-view-theme');

  if (controlsView) controlsView.style.display = (tabName === 'controls') ? 'block' : 'none';
  if (chatProfilesView) chatProfilesView.style.display = (tabName === 'chat-profiles') ? 'block' : 'none';
  if (shortcutsView) shortcutsView.style.display = (tabName === 'shortcuts') ? 'block' : 'none';
  if (codeView) codeView.style.display = (tabName === 'code') ? 'block' : 'none';
  if (themeView) themeView.style.display = (tabName === 'theme') ? 'block' : 'none';

  if (tabName === 'controls') renderMiniAppControls();
  if (tabName === 'theme') renderMiniAppTheme();
  if (tabName === 'chat-profiles') {
    if (typeof renderChatProfilesManager === 'function') renderChatProfilesManager();
  }
  if (tabName === 'shortcuts') {
    if (typeof renderMiniAppShortcutsManager === 'function') renderMiniAppShortcutsManager();
  }
  if (tabName === 'code') renderMiniAppCodeEditor();

  if (window.i18n && typeof window.i18n.applyTranslations === 'function') {
    const drawer = document.getElementById('widget-miniapp-drawer');
    if (drawer) setTimeout(() => window.i18n.applyTranslations(drawer), 40);
  }
}

// 1. Pestaña de Apariencia Unificada (Tema × Forma × Overrides Granulares)
function renderMiniAppTheme() {
  const container = document.getElementById('miniapp-theme-content');
  if (!container || !currentMiniAppWidget) return;
  const w = currentMiniAppWidget;

  if (window.AppearanceInspector && typeof AppearanceInspector.mount === 'function') {
    AppearanceInspector.mount(container, {
      targetId: 'widget:' + w,
      previewIframe: () => document.getElementById('miniapp-live-iframe'),
      onUpdated: () => {
        if (window.ComponentThemes && typeof ComponentThemes.paintStatusChips === 'function') {
          try { ComponentThemes.paintStatusChips(); } catch (_) {}
        }
      }
    });
    return;
  }

  const cfg = (cachedWidgetsConfig && cachedWidgetsConfig[w]) || {};
  const state = (window.ComponentThemes && ComponentThemes.themeStateFor)
    ? ComponentThemes.themeStateFor('widget:' + w)
    : {};
  if (!(window.ThemePicker && ThemePicker.render)) {
    container.innerHTML = '<div style="font-size:11px;color:var(--color-text-dim);">No se pudo cargar el selector de temas.</div>';
    return;
  }
  container.innerHTML = ThemePicker.render(w, state.theme || '', state.shape || '', cfg.styleOverrides || {});
  if (ThemePicker.ensureShapes) ThemePicker.ensureShapes(w, state.shape || '');
  if (ThemePicker.ensurePalette) ThemePicker.ensurePalette(state.theme || '');
}

function injectMiniAppThemeBridgeBanner(container, widgetId) {
  if (!container || !widgetId) return;
  const oldBanner = container.querySelector('#miniapp-theme-bridge-banner');
  if (oldBanner) oldBanner.remove();

  const targetKey = 'widget:' + widgetId;
  const eff = (window.OSSAppearance && typeof OSSAppearance.resolveEffective === 'function')
    ? OSSAppearance.resolveEffective(targetKey)
    : ((window.ComponentThemes && typeof ComponentThemes.themeStateFor === 'function')
        ? ComponentThemes.themeStateFor(targetKey)
        : {});
  const hasTheme = !!(eff && eff.theme);
  const hasShape = !!(eff && eff.shape && eff.shape !== 'original' && eff.shape !== 'auto');
  const hasOverrides = !!(eff && eff.overrides && Object.keys(eff.overrides).length > 0);
  const isManaged = hasTheme || hasShape || hasOverrides;

  const banner = document.createElement('div');
  banner.id = 'miniapp-theme-bridge-banner';
  if (isManaged) {
    const labelParts = [];
    if (hasTheme) labelParts.push(`Tema: <strong>${escapeWidgetHtml(eff.theme)}</strong>${eff.inheritGlobal ? ' <em>(Global)</em>' : ''}`);
    if (hasShape) labelParts.push(`Forma: <strong>${escapeWidgetHtml(eff.shape)}</strong>`);
    if (hasOverrides) labelParts.push(`<strong>Overrides personalizados</strong>`);
    banner.style.cssText = 'background: rgba(87, 214, 196, 0.1); border: 1px solid rgba(87, 214, 196, 0.4); border-radius: 8px; padding: 10px 14px; margin-bottom: 12px; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;';
    banner.innerHTML = `
      <div style="flex: 1; min-width: 220px;">
        <div style="font-size: 11px; font-weight: 800; color: var(--color-accent-cyan, #57D6C4);">
          🎨 Apariencia de Pack Activa — ${labelParts.join(' · ')}
        </div>
        <div style="font-size: 11px; color: var(--color-text-dim); margin-top: 2px;">
          Los colores, bordes, fondo y silueta visual están gobernados por el Tema/Forma del Pack. Los controles funcionales de esta pestaña siguen activos.
        </div>
      </div>
      <div style="display: flex; gap: 8px; flex-wrap: wrap;">
        <button type="button" class="btn-action-primary" style="font-size: 11px; padding: 5px 10px;" onclick="switchMiniAppTab('theme')">
          🎨 Editar Tema / Colores del Pack
        </button>
        <button type="button" class="btn-stage-preset" style="font-size: 11px; padding: 5px 10px;" onclick="resetMiniAppThemeToLocal('${escapeWidgetHtml(widgetId)}')">
          ↺ Usar Estilo Libre Local
        </button>
      </div>
    `;
  } else {
    banner.style.cssText = 'background: rgba(255, 255, 255, 0.03); border: 1px solid var(--color-border-dim); border-radius: 8px; padding: 8px 12px; margin-bottom: 12px; display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;';
    banner.innerHTML = `
      <div style="font-size: 11px; color: var(--color-text-dim);">
        ✨ <strong>Modo de Estilo Libre Local:</strong> Este widget usa los colores y bordes de esta pestaña.
      </div>
      <button type="button" class="btn-stage-preset" style="font-size: 11px; padding: 4px 10px; color: var(--color-accent-cyan);" onclick="switchMiniAppTab('theme')">
        🎨 Asignar Tema o Forma de Pack
      </button>
    `;
  }
  container.prepend(banner);
}

async function resetMiniAppThemeToLocal(widgetId) {
  const w = widgetId || currentMiniAppWidget;
  if (!w) return;
  const targetKey = 'widget:' + w;
  try {
    if (window.API && typeof API.resetTargetAppearance === 'function') {
      await API.resetTargetAppearance(targetKey);
    }
    if (window.API && typeof API.setComponentTheme === 'function') {
      await API.setComponentTheme('widget', w, '', '');
    }
    if (window.ComponentThemes && typeof ComponentThemes.load === 'function') {
      await ComponentThemes.load({ force: true });
    }
    const pip = document.getElementById('miniapp-live-iframe');
    if (pip && pip.src) {
      pip.src = pip.src.replace(/([?&])t=\d+/, '$1t=' + Date.now());
    }
    renderMiniAppControls();
    if (window.UI && typeof UI.showToast === 'function') {
      UI.showToast('↺ Tema desvinculado: usando estilo libre local.', 'info');
    }
  } catch (e) {
    console.warn('Error al desvincular tema del widget:', e);
  }
}
window.resetMiniAppThemeToLocal = resetMiniAppThemeToLocal;

function renderMiniAppControls() {
  const container = document.getElementById('miniapp-controls-content');
  if (!container || !cachedWidgetsConfig || !currentMiniAppWidget) return;

  const mod = window.WidgetModules && window.WidgetModules[currentMiniAppWidget];
  if (mod && typeof mod.renderControls === 'function') {
    mod.renderControls(container);
    injectMiniAppThemeBridgeBanner(container, currentMiniAppWidget);
    return;
  }

  const mf = window.cachedWidgetManifests && window.cachedWidgetManifests[currentMiniAppWidget];
  const schema = (mf && Array.isArray(mf.settingsSchema)) ? mf.settingsSchema : [];
  const cfg = cachedWidgetsConfig[currentMiniAppWidget] || (mf && mf.defaults) || {};

  if (schema.length > 0) {
    container.innerHTML = `
      <div style="background: rgba(87, 214, 196, 0.08); border: 1px solid rgba(87, 214, 196, 0.3); border-radius: 6px; padding: 12px 14px; margin-bottom: 14px;">
        <div style="font-family: var(--font-tech); font-size: 11px; font-weight: 800; color: var(--color-accent-cyan);">
          🧩 AJUSTES DECLARATIVOS DEL WIDGET (${escapeWidgetHtml(mf.name || currentMiniAppWidget)})
        </div>
        <div style="font-size: 11px; color: var(--color-text-dim); margin-top: 4px;">
          Formulario generado automáticamente desde <code>widgets/${escapeWidgetHtml(currentMiniAppWidget)}/widget.json</code>.
        </div>
      </div>
      <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 12px;">
        ${schema.map(field => {
          const key = String(field.key || '');
          const label = String(field.label || key);
          const type = String(field.type || 'text');
          const curVal = cfg[key] !== undefined ? cfg[key] : (field.default !== undefined ? field.default : '');
          if (type === 'boolean') {
            return `
              <div class="form-group" style="margin-bottom:0;display:flex;align-items:center;gap:8px;padding-top:18px;">
                <input type="checkbox" data-widget-schema-key="${escapeWidgetHtml(key)}" data-widget-schema-type="boolean" ${curVal ? 'checked' : ''}>
                <label style="margin:0;font-size:12px;">${escapeWidgetHtml(label)}</label>
              </div>
            `;
          }
          if (type === 'select' && Array.isArray(field.options)) {
            return `
              <div class="form-group" style="margin-bottom:0;">
                <label style="font-size:11px;">${escapeWidgetHtml(label)}</label>
                <select class="form-select" data-widget-schema-key="${escapeWidgetHtml(key)}" data-widget-schema-type="select">
                  ${field.options.map(opt => {
                    const oVal = typeof opt === 'object' ? opt.value : opt;
                    const oLbl = typeof opt === 'object' ? (opt.label || opt.value) : opt;
                    return `<option value="${escapeWidgetHtml(oVal)}" ${String(curVal) === String(oVal) ? 'selected' : ''}>${escapeWidgetHtml(oLbl)}</option>`;
                  }).join('')}
                </select>
              </div>
            `;
          }
          if (type === 'number' || type === 'range') {
            return `
              <div class="form-group" style="margin-bottom:0;">
                <label style="font-size:11px;">${escapeWidgetHtml(label)}</label>
                <input type="number" class="form-input" data-widget-schema-key="${escapeWidgetHtml(key)}" data-widget-schema-type="number"
                  value="${escapeWidgetHtml(curVal)}"
                  ${field.min !== undefined ? `min="${Number(field.min)}"` : ''}
                  ${field.max !== undefined ? `max="${Number(field.max)}"` : ''}
                  ${field.step !== undefined ? `step="${Number(field.step)}"` : ''}>
              </div>
            `;
          }
          if (type === 'color') {
            return `
              <div class="form-group" style="margin-bottom:0;">
                <label style="font-size:11px;">${escapeWidgetHtml(label)}</label>
                <input type="color" class="form-input" style="height:36px;padding:2px;" data-widget-schema-key="${escapeWidgetHtml(key)}" data-widget-schema-type="color" value="${escapeWidgetHtml(curVal || '#57D6C4')}">
              </div>
            `;
          }
          if (type === 'string_list') {
            const listStr = Array.isArray(curVal) ? curVal.join('\n') : String(curVal || '');
            return `
              <div class="form-group" style="margin-bottom:0;grid-column:1 / -1;">
                <label style="font-size:11px;">${escapeWidgetHtml(label)} (una línea por ítem)</label>
                <textarea class="form-input" rows="4" data-widget-schema-key="${escapeWidgetHtml(key)}" data-widget-schema-type="string_list">${escapeWidgetHtml(listStr)}</textarea>
              </div>
            `;
          }
          return `
            <div class="form-group" style="margin-bottom:0;">
              <label style="font-size:11px;">${escapeWidgetHtml(label)}</label>
              <input type="text" class="form-input" data-widget-schema-key="${escapeWidgetHtml(key)}" data-widget-schema-type="text" value="${escapeWidgetHtml(curVal)}">
            </div>
          `;
        }).join('')}
      </div>
      <div style="display:flex;justify-content:flex-end;margin-top:14px;">
        <button type="button" class="btn-action-primary" onclick="saveMiniAppControls('${escapeWidgetHtml(currentMiniAppWidget)}')">💾 Guardar y Aplicar en Directo</button>
      </div>
    `;
  } else {
    container.innerHTML = `<div style="padding:20px; color:var(--color-text-dim);">Usa la pestaña <b>💻 Código / JSON</b> o añade <code>settingsSchema</code> en <code>widget.json</code> para personalizar controles de ${escapeWidgetHtml(currentMiniAppWidget)}.</div>`;
  }
}

// Guardar controles del widget activo
async function saveMiniAppControls(widgetId) {
  if (!cachedWidgetsConfig) return;

  const targetWidget = widgetId || currentMiniAppWidget;
  const mod = window.WidgetModules && window.WidgetModules[targetWidget];
  if (mod && typeof mod.saveControls === 'function') {
    await mod.saveControls();
  } else if (targetWidget) {
    if (!cachedWidgetsConfig[targetWidget] || typeof cachedWidgetsConfig[targetWidget] !== 'object') {
      cachedWidgetsConfig[targetWidget] = {};
    }
    document.querySelectorAll('#miniapp-controls-content [data-widget-schema-key]').forEach(el => {
      const k = el.getAttribute('data-widget-schema-key');
      const t = el.getAttribute('data-widget-schema-type');
      if (!k) return;
      if (t === 'boolean') {
        cachedWidgetsConfig[targetWidget][k] = !!el.checked;
      } else if (t === 'number') {
        const n = parseFloat(el.value);
        if (!isNaN(n)) cachedWidgetsConfig[targetWidget][k] = n;
      } else if (t === 'string_list') {
        cachedWidgetsConfig[targetWidget][k] = String(el.value || '')
          .split('\n')
          .map(s => s.trim())
          .filter(Boolean);
      } else {
        cachedWidgetsConfig[targetWidget][k] = el.value;
      }
    });
  }

  await API.saveWidgetsConfig(cachedWidgetsConfig);
  renderWidgetsGrid();
  if (typeof updateChatPipPreview === 'function') updateChatPipPreview();
  if (typeof updateTimerPipPreview === 'function') updateTimerPipPreview();
  if (typeof updatePromoPipPreview === 'function') updatePromoPipPreview();
  if (typeof updateGoalPipPreview === 'function') updateGoalPipPreview();
  if (window.UI && typeof UI.showToast === 'function') {
    UI.showToast('✓ ¡Ajustes guardados con éxito!', 'success');
  }
}

function exportCurrentMiniAppWidget() {
  if (!currentMiniAppWidget || typeof exportLibraryItem !== 'function') return;
  exportLibraryItem('widget', currentMiniAppWidget);
}
window.exportCurrentMiniAppWidget = exportCurrentMiniAppWidget;

// 3. Pestaña de Edición por Código / JSON
function renderMiniAppCodeEditor() {
  const textarea = document.getElementById('miniapp-code-textarea');
  if (!textarea || !cachedWidgetsConfig || !currentMiniAppWidget) return;

  const wConfig = cachedWidgetsConfig[currentMiniAppWidget] || {};
  textarea.value = JSON.stringify(wConfig, null, 2);
}

async function saveMiniAppCodeEditor() {
  const textarea = document.getElementById('miniapp-code-textarea');
  if (!textarea || !cachedWidgetsConfig || !currentMiniAppWidget) return;

  try {
    const parsed = JSON.parse(textarea.value);
    cachedWidgetsConfig[currentMiniAppWidget] = parsed;
    await API.saveWidgetsConfig(cachedWidgetsConfig);
    renderWidgetsGrid();
    if (window.UI && typeof UI.showToast === 'function') {
      UI.showToast('✓ ¡Código JSON guardado y sincronizado con OBS Studio!', 'success');
    }
  } catch (err) {
    if (window.UI && typeof UI.showToast === 'function') {
      UI.showToast('❌ Error de sintaxis JSON: ' + err.message, 'error');
    }
  }
}

// ====================================================================
// MODALES UNIVERSALES DE GUÍAS TÉCNICAS (PROGRAMACIÓN API & CSS)
// ====================================================================

function closeMiniAppModal() {
  const modalContainer = document.getElementById('miniapp-modal-container');
  if (modalContainer) modalContainer.innerHTML = '';
}
