/**
 * OPEN STREAM SUITE v5 — Hub Unificado de los 6 Widgets (app/ui/widgets-hub.js)
 */
import { DesignAPI, WidgetsAPI, copyToClipboard, esc, showToast } from './api-client.js';
import { mountAppearanceEditor } from './appearance-editor.js';
import { attachStageScaler } from './themes-hub.js';

const WIDGET_META = {
  chat:     { w: 540, h: 640, url: '/widgets/chat/index.html', desc: 'Chat en vivo con roles, badges, Spotlight y Timers de Bot.' },
  timer:    { w: 640, h: 320, url: '/widgets/timer/index.html', desc: 'Cuenta atrás, cronómetro y Pomodoro con control de dígitos.' },
  goal:     { w: 640, h: 360, url: '/widgets/goal/index.html', desc: 'Metas individuales o apiladas sin doble caja, con color por barra.' },
  ticker:   { w: 960, h: 160, url: '/widgets/ticker/index.html', desc: 'Marquesina o rotador de frases, eventos de Twitch y feeds RSS.' },
  shoutout: { w: 680, h: 320, url: '/widgets/shoutout/index.html', desc: 'Tarjeta independiente para recomendar canales con avatar y QR.' },
  promo:    { w: 680, h: 320, url: '/widgets/promo/index.html', desc: 'Promociones, enlaces y productos rotativos con QR offline.' },
};

const DECK_COMMANDS = {
  chat: [
    { label: 'Explosión Emotes', method: 'POST', path: '/api/deck/widget', body: { widget: 'chat', action: 'explode', params: { emoji: '🔥', count: 35 } } },
    { label: 'Limpiar Chat', method: 'POST', path: '/api/deck/widget', body: { widget: 'chat', action: 'clear', params: {} } },
  ],
  timer: [
    { label: 'Iniciar / Reanudar', method: 'POST', path: '/api/deck/timer', body: { action: 'start' } },
    { label: 'Pausar', method: 'POST', path: '/api/deck/timer', body: { action: 'pause' } },
    { label: 'Añadir +1 min', method: 'POST', path: '/api/deck/timer', body: { action: 'add', seconds: 60 } },
    { label: 'Reiniciar', method: 'POST', path: '/api/deck/timer', body: { action: 'reset' } },
  ],
  goal: [
    { label: 'Sumar +1 Meta', method: 'POST', path: '/api/deck/goal', body: { action: 'increment', amount: 1 } },
    { label: 'Restar -1 Meta', method: 'POST', path: '/api/deck/goal', body: { action: 'increment', amount: -1 } },
  ],
  ticker: [
    { label: 'Pausar / Reanudar', method: 'POST', path: '/api/deck/widget', body: { widget: 'ticker', action: 'toggle_pause', params: {} } },
    { label: 'Noticia Flash', method: 'POST', path: '/api/deck/widget', body: { widget: 'ticker', action: 'flash_news', params: { message: '🔴 EN DIRECTO AHORA', duration: 10 } } },
  ],
  shoutout: [
    { label: 'Shoutout desde panel / Deck', method: 'POST', path: '/api/deck/widget', body: { widget: 'shoutout', action: 'promote', params: { type: 'shoutout', streamer: 'andorina', duration: 9000 } } },
  ],
  promo: [
    { label: 'Lanzar Promo rápida', method: 'POST', path: '/api/deck/widget', body: { widget: 'promo', action: 'promote', params: { type: 'product', title: 'Discord Comunidad', link: 'https://discord.gg', duration: 9000 } } },
  ],
};

export function initWidgetsHub(rootEl) {
  let activeId = 'chat';
  let activeTab = 'content';
  let previewBg = 'dark';
  let catalog = null;
  let designState = null;
  let widgetsConfig = null;
  let stageRo = null;
  let aeHandle = null;
  let panelCleanup = null;

  const loadData = async () => {
    const [catRes, stRes, wRes] = await Promise.all([
      DesignAPI.getCatalog(),
      DesignAPI.getState(),
      WidgetsAPI.getAll(),
    ]);
    catalog = catRes;
    designState = stRes.state || stRes;
    widgetsConfig = wRes.config || {};
  };

  const cleanupRightPane = () => {
    if (aeHandle) { aeHandle.destroy(); aeHandle = null; }
    if (typeof panelCleanup === 'function') { panelCleanup(); panelCleanup = null; }
  };

  const renderRightTab = async (pane, iframeGetter) => {
    cleanupRightPane();
    if (activeTab === 'appearance') {
      aeHandle = mountAppearanceEditor(pane, {
        targetId: `widget:${activeId}`,
        isGlobal: false,
        getPreviewIframe: iframeGetter,
        catalog,
        state: designState,
        onSaved: (res) => { if (res?.state) designState = res.state; },
      });
      return;
    }

    if (activeTab === 'deck') {
      const cmds = DECK_COMMANDS[activeId] || [];
      const base = window.location.origin;
      pane.innerHTML = `
        <div class="oss-card" style="display:flex;flex-direction:column;gap:12px;">
          <div class="oss-card-title"><span>🎛️ Atajos HTTP / Stream Deck (${esc(activeId)})</span></div>
          <p style="font-size:12px;color:var(--ui-text-dim);margin:0;">Úsalos en Stream Deck, Companion, Touch Portal o scripts locales con tu cabecera o token Deck.</p>
          ${cmds.map((c, idx) => {
            const full = `${base}${c.path}`;
            const jsonStr = JSON.stringify(c.body);
            return `
              <div class="oss-scene-card" style="padding:12px;gap:8px;">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <strong style="font-size:13px;">${esc(c.label)}</strong>
                  <button type="button" class="oss-btn oss-btn-sm" data-copy-cmd="${idx}">📋 Copiar JSON</button>
                </div>
                <div class="oss-url-pill">${esc(c.method)} ${esc(full)}</div>
                <code style="font-size:11px;color:var(--ui-accent);background:var(--ui-bg-input);padding:6px 8px;border-radius:6px;word-break:break-all;">${esc(jsonStr)}</code>
              </div>
            `;
          }).join('')}
        </div>
      `;
      pane.querySelectorAll('[data-copy-cmd]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = cmds[Number(btn.dataset.copyCmd)];
          copyToClipboard(JSON.stringify(item.body), item.label);
        });
      });
      return;
    }

    // Tab 1: Contenido y Control (/widgets/<id>/panel.js)
    pane.innerHTML = '<div class="oss-card" style="font-size:13px;color:var(--ui-text-dim);">Cargando controles del widget...</div>';
    try {
      const mod = await import(`/widgets/${activeId}/panel.js?v=5`);
      if (typeof mod.mountWidgetPanel === 'function') {
        panelCleanup = await mod.mountWidgetPanel(pane, {
          widgetId: activeId,
          config: widgetsConfig[activeId] || {},
          getAllConfig: () => widgetsConfig,
          saveConfig: async (nextCfg) => {
            const res = await WidgetsAPI.saveWidget(activeId, nextCfg);
            widgetsConfig[activeId] = res.config || nextCfg;
            return res;
          },
          sendAction: async (action, params = {}) => WidgetsAPI.action(activeId, action, params),
          postPreview: (msg) => {
            const ifr = iframeGetter();
            if (ifr?.contentWindow) ifr.contentWindow.postMessage(msg, window.location.origin);
          },
        });
      }
    } catch (err) {
      pane.innerHTML = `<div class="oss-card" style="color:var(--ui-danger);">Error cargando panel de ${esc(activeId)}: ${esc(err.message)}</div>`;
    }
  };

  const renderRoot = async () => {
    await loadData();
    if (stageRo) { stageRo.disconnect(); stageRo = null; }
    cleanupRightPane();

    const widgetsList = catalog?.widgets || [];
    const meta = WIDGET_META[activeId] || { w: 640, h: 360, url: `/widgets/${activeId}/index.html`, desc: '' };
    const fullUrl = `${window.location.origin}${meta.url}`;

    rootEl.innerHTML = `
      <div class="oss-ui">
        <div class="oss-header">
          <div>
            <h1>🧩 Widgets Modulares v5</h1>
            <p>${esc(meta.desc)}</p>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <span class="oss-url-pill" style="max-width:340px;">${esc(meta.url)}</span>
            <button type="button" class="oss-btn oss-btn-sm" id="w-copy-url">📋 Copiar URL OBS</button>
            <a class="oss-btn oss-btn-sm" href="${esc(meta.url)}" target="_blank">↗ Abrir</a>
          </div>
        </div>

        <div class="oss-tabs">
          ${widgetsList.map((w) => `
            <button type="button" class="oss-tab-btn ${w.id === activeId ? 'is-active' : ''}" data-widget-id="${esc(w.id)}">
              <span>${esc(w.icon)}</span><span>${esc(w.name)}</span>
            </button>
          `).join('')}
        </div>

        <div class="oss-split">
          <div class="oss-preview-box">
            <div class="oss-card">
              <div class="oss-preview-toolbar" style="margin-bottom:10px;">
                <strong style="font-size:13px;">👁️ Vista Previa (${meta.w}×${meta.h})</strong>
                <div class="oss-bg-switcher">
                  <button type="button" class="${previewBg === 'dark' ? 'is-active' : ''}" data-w-bg="dark">Oscuro</button>
                  <button type="button" class="${previewBg === 'checker' ? 'is-active' : ''}" data-w-bg="checker">Ajedrez</button>
                  <button type="button" class="${previewBg === 'light' ? 'is-active' : ''}" data-w-bg="light">Claro</button>
                </div>
              </div>
              <div id="oss-widget-stage" class="oss-stage ${previewBg === 'checker' ? 'bg-checker' : (previewBg === 'light' ? 'bg-light' : '')}">
                <iframe id="oss-widget-iframe" src="${esc(meta.url)}?preview=1" title="Preview ${esc(activeId)}"></iframe>
              </div>
            </div>
          </div>

          <div>
            <div class="oss-tabs" style="margin-bottom:12px;">
              <button type="button" class="oss-tab-btn ${activeTab === 'content' ? 'is-active' : ''}" data-wtab="content">⚙️ Contenido y Control</button>
              <button type="button" class="oss-tab-btn ${activeTab === 'appearance' ? 'is-active' : ''}" data-wtab="appearance">🎨 Apariencia (${esc(activeId)})</button>
              <button type="button" class="oss-tab-btn ${activeTab === 'deck' ? 'is-active' : ''}" data-wtab="deck">🎛️ Stream Deck</button>
            </div>
            <div id="oss-widget-pane"></div>
          </div>
        </div>
      </div>
    `;

    rootEl.querySelector('#w-copy-url').addEventListener('click', () => copyToClipboard(fullUrl, `Widget ${activeId}`));
    rootEl.querySelectorAll('[data-widget-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeId = btn.dataset.widgetId;
        renderRoot();
      });
    });

    const stage = rootEl.querySelector('#oss-widget-stage');
    const getIframe = () => rootEl.querySelector('#oss-widget-iframe');
    stageRo = attachStageScaler(stage, getIframe(), meta.w, meta.h);

    rootEl.querySelectorAll('[data-w-bg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        previewBg = btn.dataset.wBg;
        stage.className = `oss-stage ${previewBg === 'checker' ? 'bg-checker' : (previewBg === 'light' ? 'bg-light' : '')}`;
        rootEl.querySelectorAll('[data-w-bg]').forEach((b) => b.classList.toggle('is-active', b.dataset.wBg === previewBg));
      });
    });

    rootEl.querySelectorAll('[data-wtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.wtab;
        rootEl.querySelectorAll('[data-wtab]').forEach((b) => b.classList.toggle('is-active', b.dataset.wtab === activeTab));
        renderRightTab(rootEl.querySelector('#oss-widget-pane'), getIframe);
      });
    });

    await renderRightTab(rootEl.querySelector('#oss-widget-pane'), getIframe);
  };

  renderRoot().catch((err) => showToast(`Error en Widgets: ${err.message}`, 'error'));
  return { refresh: renderRoot };
}
