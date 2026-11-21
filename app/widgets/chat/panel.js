import { esc, showToast } from '/ui/api-client.js';

export function mountWidgetPanel(container, { config, saveConfig, sendAction, postPreview }) {
  const st = config.styles || {};
  let state = {
    maxMessages: Number(config.maxMessages ?? st.maxMessages ?? 18),
    fadeSeconds: Number(config.fadeSeconds ?? st.fadeSeconds ?? 0),
    layout: config.layout || st.layout || 'cards',
    showBadges: config.showBadges ?? st.showBadges ?? true,
    showTimestamps: config.showTimestamps ?? st.showTimestamps ?? false,
    fontSize: Number(config.fontSize ?? st.fontSize ?? 15),
    botTimers: Array.isArray(config.botTimers) ? config.botTimers.map((t) => ({ ...t })) : [],
  };

  const persist = async () => {
    const nextCfg = {
      ...config,
      ...state,
      styles: { ...st, layout: state.layout, maxMessages: state.maxMessages, fadeSeconds: state.fadeSeconds, fontSize: state.fontSize, showBadges: state.showBadges, showTimestamps: state.showTimestamps },
    };
    await saveConfig(nextCfg);
    postPreview({ type: 'oss:widget-preview', widget: 'chat', config: nextCfg });
    showToast('✓ Configuración de Chat guardada');
  };

  const render = () => {
    container.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:14px;">
        <div class="oss-card" style="display:flex;flex-direction:column;gap:10px;">
          <div class="oss-card-title"><span>⚡ Acciones Rápidas en Directo</span></div>
          <div class="oss-grid-2">
            <input id="chat-sim-user" class="oss-input" value="ViewerPro" placeholder="Usuario">
            <input id="chat-sim-msg" class="oss-input" value="¡Increíble stream! 🔥" placeholder="Mensaje">
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" id="chat-btn-sim">💬 Simular Mensaje</button>
            <button type="button" class="oss-btn oss-btn-sm" id="chat-btn-spot">📌 Destacar (Spotlight)</button>
            <button type="button" class="oss-btn oss-btn-sm" id="chat-btn-unspot">✖️ Quitar Spotlight</button>
            <button type="button" class="oss-btn oss-btn-sm" id="chat-btn-boom">🎉 Lluvia Emotes</button>
            <button type="button" class="oss-btn oss-btn-danger oss-btn-sm" id="chat-btn-clear">🧹 Limpiar Chat</button>
          </div>
        </div>

        <div class="oss-card" style="display:flex;flex-direction:column;gap:12px;">
          <div class="oss-card-title"><span>💬 Presentación del Chat</span></div>
          <div class="oss-grid-2">
            <div class="oss-field">
              <label class="oss-label">Modo visual</label>
              <select class="oss-select" id="chat-layout">
                <option value="cards"${state.layout === 'cards' ? ' selected' : ''}>Tarjetas separadas</option>
                <option value="compact"${state.layout === 'compact' ? ' selected' : ''}>Compacto sin cajas internas</option>
              </select>
            </div>
            <div class="oss-field">
              <label class="oss-label">Tamaño de fuente (${state.fontSize}px)</label>
              <input type="range" id="chat-fontsize" min="11" max="26" value="${state.fontSize}">
            </div>
            <div class="oss-field">
              <label class="oss-label">Máximo mensajes visibles</label>
              <input type="number" class="oss-input" id="chat-max" min="3" max="50" value="${state.maxMessages}">
            </div>
            <div class="oss-field">
              <label class="oss-label">Auto-ocultar mensajes (seg, 0=nunca)</label>
              <input type="number" class="oss-input" id="chat-fade" min="0" max="300" value="${state.fadeSeconds}">
            </div>
          </div>
          <div style="display:flex;gap:16px;flex-wrap:wrap;font-size:13px;">
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input type="checkbox" id="chat-badges" ${state.showBadges ? 'checked' : ''}> Mostrar insignias de rol (Mod/VIP/Sub)
            </label>
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input type="checkbox" id="chat-times" ${state.showTimestamps ? 'checked' : ''}> Mostrar hora
            </label>
          </div>
          <div style="display:flex;justify-content:flex-end;">
            <button type="button" class="oss-btn oss-btn-primary" id="chat-save-main">💾 Guardar Ajustes de Chat</button>
          </div>
        </div>

        <div class="oss-card" style="display:flex;flex-direction:column;gap:10px;">
          <div class="oss-card-title">
            <span>🤖 Mensajes Programados del Bot (${state.botTimers.length})</span>
            <button type="button" class="oss-btn oss-btn-sm" id="chat-add-timer">➕ Añadir Timer</button>
          </div>
          ${state.botTimers.length ? state.botTimers.map((t, idx) => `
            <div class="oss-scene-card" style="padding:10px;gap:8px;">
              <div style="display:flex;gap:8px;align-items:center;justify-content:space-between;">
                <label style="display:flex;align-items:center;gap:6px;font-size:12px;">
                  <input type="checkbox" data-bt-en="${idx}" ${t.enabled !== false ? 'checked' : ''}>
                  <strong>${esc(t.name || `Timer ${idx + 1}`)}</strong>
                </label>
                <button type="button" class="oss-btn oss-btn-danger oss-btn-sm" data-bt-del="${idx}">🗑️</button>
              </div>
              <div class="oss-grid-2">
                <input class="oss-input" placeholder="Nombre" data-bt-name="${idx}" value="${esc(t.name || '')}">
                <div style="display:flex;gap:6px;">
                  <input type="number" class="oss-input" min="1" title="Cada N minutos" data-bt-min="${idx}" value="${Number(t.intervalMinutes || 15)}">
                  <input type="number" class="oss-input" min="0" title="Mínimo líneas de chat" data-bt-lines="${idx}" value="${Number(t.minChatLines ?? 3)}">
                </div>
              </div>
              <input class="oss-input" placeholder="Mensaje que enviará el bot..." data-bt-msg="${idx}" value="${esc(t.message || '')}">
            </div>
          `).join('') : '<div style="font-size:12px;color:var(--ui-text-dim);">Sin mensajes programados todavía.</div>'}
          <div style="display:flex;justify-content:flex-end;">
            <button type="button" class="oss-btn oss-btn-sm oss-btn-primary" id="chat-save-timers">💾 Guardar Timers del Bot</button>
          </div>
        </div>
      </div>
    `;

    container.querySelector('#chat-btn-sim').addEventListener('click', () =>
      sendAction('simulate', {
        user: container.querySelector('#chat-sim-user').value || 'Viewer',
        message: container.querySelector('#chat-sim-msg').value || 'Hola!',
        badges: 'moderator/1',
      })
    );
    container.querySelector('#chat-btn-spot').addEventListener('click', () =>
      sendAction('spotlight', {
        active: true,
        user: container.querySelector('#chat-sim-user').value || 'Streamer',
        message: container.querySelector('#chat-sim-msg').value || 'Mensaje fijado',
      })
    );
    container.querySelector('#chat-btn-unspot').addEventListener('click', () => sendAction('spotlight', { active: false }));
    container.querySelector('#chat-btn-boom').addEventListener('click', () => sendAction('explode', { emoji: '🔥', count: 30 }));
    container.querySelector('#chat-btn-clear').addEventListener('click', () => sendAction('clear', {}));

    container.querySelector('#chat-fontsize').addEventListener('input', (e) => {
      state.fontSize = Number(e.target.value);
      postPreview({ type: 'oss:widget-preview', widget: 'chat', config: { ...config, ...state } });
    });

    const syncFields = () => {
      state.layout = container.querySelector('#chat-layout').value;
      state.fontSize = Number(container.querySelector('#chat-fontsize').value);
      state.maxMessages = Number(container.querySelector('#chat-max').value);
      state.fadeSeconds = Number(container.querySelector('#chat-fade').value);
      state.showBadges = container.querySelector('#chat-badges').checked;
      state.showTimestamps = container.querySelector('#chat-times').checked;
      state.botTimers = state.botTimers.map((t, i) => ({
        ...t,
        enabled: container.querySelector(`[data-bt-en="${i}"]`)?.checked ?? true,
        name: container.querySelector(`[data-bt-name="${i}"]`)?.value ?? t.name,
        intervalMinutes: Number(container.querySelector(`[data-bt-min="${i}"]`)?.value || 15),
        minChatLines: Number(container.querySelector(`[data-bt-lines="${i}"]`)?.value || 0),
        message: container.querySelector(`[data-bt-msg="${i}"]`)?.value ?? t.message,
      }));
    };

    container.querySelector('#chat-save-main').addEventListener('click', async () => { syncFields(); await persist(); });
    container.querySelector('#chat-save-timers').addEventListener('click', async () => { syncFields(); await persist(); });
    container.querySelector('#chat-add-timer').addEventListener('click', () => {
      syncFields();
      state.botTimers.push({ id: `bt_${Date.now()}`, name: 'Redes / Discord', enabled: true, intervalMinutes: 15, minChatLines: 3, message: '¡Únete a nuestro Discord con !discord!' });
      render();
    });
    container.querySelectorAll('[data-bt-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncFields();
        state.botTimers.splice(Number(btn.dataset.btDel), 1);
        render();
      });
    });
  };

  render();
}
