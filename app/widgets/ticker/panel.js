import { WidgetsAPI, esc, showToast } from '/ui/api-client.js';

export function mountWidgetPanel(container, { config, saveConfig, sendAction, postPreview }) {
  let state = {
    ...config,
    layoutMode: config.layoutMode || config.displayMode || 'marquee',
    speed: Number(config.speed || 60),
    rotationInterval: Number(config.rotationInterval || 6),
    topicSeparator: config.topicSeparator || config.separator || '  ✦  ',
    fixedMessage: config.fixedMessage || '',
    phrases: Array.isArray(config.phrases)
      ? config.phrases.map((p) => (typeof p === 'string' ? p : p?.text || '')).filter(Boolean)
      : ['Bienvenidos al directo'],
    rss: { enabled: Boolean(config.rss?.enabled), url: config.rss?.url || '' },
  };

  const emitPreview = () => postPreview({ type: 'oss:widget-preview', widget: 'ticker', config: state });

  const render = () => {
    container.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:14px;">
        <div class="oss-card" style="display:flex;flex-direction:column;gap:10px;">
          <div class="oss-card-title"><span>🚨 Noticia Flash & Control en Vivo</span></div>
          <div style="display:flex;gap:8px;">
            <input class="oss-input" id="tk-flash-msg" value="🔴 ¡ATENCIÓN EN DIRECTO!" placeholder="Mensaje flash urgente...">
            <button type="button" class="oss-btn oss-btn-primary" id="tk-btn-flash">⚡ Emitir Flash</button>
            <button type="button" class="oss-btn oss-btn-sm" id="tk-btn-pause">⏯️ Pausar</button>
          </div>
        </div>

        <div class="oss-card" style="display:flex;flex-direction:column;gap:12px;">
          <div class="oss-card-title"><span>📰 Frases, Modo y RSS</span></div>
          <div class="oss-grid-2">
            <div class="oss-field">
              <label class="oss-label">Modo</label>
              <select class="oss-select" id="tk-mode">
                <option value="marquee"${state.layoutMode === 'marquee' ? ' selected' : ''}>Desplazamiento continuo (Marquee)</option>
                <option value="rotator"${state.layoutMode === 'rotator' ? ' selected' : ''}>Rotación por frases</option>
              </select>
            </div>
            <div class="oss-field">
              <label class="oss-label">Separador</label>
              <input class="oss-input" id="tk-sep" value="${esc(state.topicSeparator)}">
            </div>
            <div class="oss-field">
              <label class="oss-label">Velocidad (${state.speed})</label>
              <input type="range" id="tk-speed" min="20" max="140" value="${state.speed}">
            </div>
            <div class="oss-field">
              <label class="oss-label">Mensaje Fijo Superior (opcional)</label>
              <input class="oss-input" id="tk-fixed" value="${esc(state.fixedMessage)}">
            </div>
          </div>

          <div class="oss-field">
            <label class="oss-label">Frases del Ticker (una por línea)</label>
            <textarea class="oss-input" id="tk-phrases" style="min-height:92px;">${esc(state.phrases.join('\n'))}</textarea>
          </div>

          <div class="oss-card" style="background:var(--ui-bg-elevated);padding:10px;display:flex;flex-direction:column;gap:8px;">
            <label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer;">
              <input type="checkbox" id="tk-rss-en" ${state.rss.enabled ? 'checked' : ''}> Activar titular RSS externo
            </label>
            <div style="display:flex;gap:8px;">
              <input class="oss-input" id="tk-rss-url" value="${esc(state.rss.url)}" placeholder="https://...">
              <button type="button" class="oss-btn oss-btn-sm" id="tk-rss-test">🧪 Probar RSS</button>
            </div>
          </div>

          <div style="display:flex;justify-content:flex-end;">
            <button type="button" class="oss-btn oss-btn-primary" id="tk-save">💾 Guardar Ticker</button>
          </div>
        </div>
      </div>
    `;

    container.querySelector('#tk-btn-flash').addEventListener('click', () =>
      sendAction('flash_news', { message: container.querySelector('#tk-flash-msg').value, duration: 8 })
    );
    container.querySelector('#tk-btn-pause').addEventListener('click', () => sendAction('toggle_pause', {}));

    container.querySelector('#tk-rss-test').addEventListener('click', async () => {
      const url = container.querySelector('#tk-rss-url').value.trim();
      if (!url) return showToast('Introduce una URL de RSS válida', 'error');
      try {
        const res = await WidgetsAPI.fetchRss(url);
        showToast(`✓ RSS OK: ${res.count || 0} titulares cargados`);
      } catch (err) {
        showToast(`Error RSS: ${err.message}`, 'error');
      }
    });

    container.querySelector('#tk-save').addEventListener('click', async () => {
      state.layoutMode = container.querySelector('#tk-mode').value;
      state.displayMode = state.layoutMode;
      state.topicSeparator = container.querySelector('#tk-sep').value;
      state.speed = Number(container.querySelector('#tk-speed').value || 60);
      state.fixedMessage = container.querySelector('#tk-fixed').value.trim();
      state.phrases = container.querySelector('#tk-phrases').value.split('\n').map((l) => l.trim()).filter(Boolean);
      state.rss = {
        enabled: container.querySelector('#tk-rss-en').checked,
        url: container.querySelector('#tk-rss-url').value.trim(),
      };
      await saveConfig(state);
      emitPreview();
      showToast('✓ Ticker guardado');
    });
  };

  render();
}
