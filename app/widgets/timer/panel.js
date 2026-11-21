import { esc, showToast } from '/ui/api-client.js';
import { openMediaPicker } from '/ui/media-picker.js';

export function mountWidgetPanel(container, { config, saveConfig, sendAction, postPreview }) {
  const st = config.styles || {};
  let state = {
    mode: config.mode || 'countdown',
    title: config.title || 'TEMPORIZADOR',
    subtitle: config.subtitle || 'MODO DIRECTO',
    defaultSeconds: Number(config.defaultSeconds ?? config.initialSeconds ?? 300),
    focusSeconds: Number(config.focusSeconds ?? 1500),
    shortBreakSeconds: Number(config.shortBreakSeconds ?? 300),
    longBreakSeconds: Number(config.longBreakSeconds ?? 900),
    digitSize: Number(config.digitSize ?? st.fontSize ?? 64),
    endSound: config.endSound || 'chime',
    customSoundUrl: config.customSoundUrl || '',
  };

  const emitPreview = () => {
    postPreview({ type: 'oss:widget-preview', widget: 'timer', config: { ...config, ...state, styles: { ...st, fontSize: state.digitSize } } });
  };

  const render = () => {
    container.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:14px;">
        <div class="oss-card" style="display:flex;flex-direction:column;gap:10px;">
          <div class="oss-card-title"><span>⏯️ Control en Vivo</span></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="oss-btn oss-btn-primary" data-tm="start">▶ Iniciar</button>
            <button type="button" class="oss-btn" data-tm="pause">⏸ Pausar</button>
            <button type="button" class="oss-btn" data-tm="reset">↺ Reset</button>
            <button type="button" class="oss-btn oss-btn-sm" data-tm="add" data-sec="60">+1 min</button>
            <button type="button" class="oss-btn oss-btn-sm" data-tm="add" data-sec="300">+5 min</button>
            <button type="button" class="oss-btn oss-btn-sm" data-tm="sub" data-sec="60">-1 min</button>
          </div>
        </div>

        <div class="oss-card" style="display:flex;flex-direction:column;gap:12px;">
          <div class="oss-card-title"><span>⏱️ Configuración del Temporizador</span></div>
          <div class="oss-grid-2">
            <div class="oss-field">
              <label class="oss-label">Modo</label>
              <select class="oss-select" id="tm-mode">
                <option value="countdown"${state.mode === 'countdown' ? ' selected' : ''}>Cuenta Atrás</option>
                <option value="countup"${state.mode === 'countup' ? ' selected' : ''}>Cronómetro Ascendente</option>
                <option value="pomodoro"${state.mode === 'pomodoro' ? ' selected' : ''}>Ciclos Pomodoro</option>
              </select>
            </div>
            <div class="oss-field">
              <label class="oss-label"><span>Tamaño de Dígitos</span><span id="tm-digit-lbl">${state.digitSize}px</span></label>
              <input type="range" id="tm-digit-size" min="36" max="128" value="${state.digitSize}">
            </div>
            <div class="oss-field">
              <label class="oss-label">Título</label>
              <input class="oss-input" id="tm-title" value="${esc(state.title)}">
            </div>
            <div class="oss-field">
              <label class="oss-label">Subtítulo</label>
              <input class="oss-input" id="tm-sub" value="${esc(state.subtitle)}">
            </div>
            <div class="oss-field">
              <label class="oss-label">Duración base (segundos)</label>
              <input type="number" class="oss-input" id="tm-default" min="5" max="86400" value="${state.defaultSeconds}">
            </div>
            <div class="oss-field">
              <label class="oss-label">Sonido al terminar</label>
              <select class="oss-select" id="tm-sound">
                <option value="chime"${state.endSound === 'chime' ? ' selected' : ''}>Campana suave</option>
                <option value="bell"${state.endSound === 'bell' ? ' selected' : ''}>Timbre estudio</option>
                <option value="arcade"${state.endSound === 'arcade' ? ' selected' : ''}>Arcade Retro</option>
                <option value="none"${state.endSound === 'none' ? ' selected' : ''}>Silencio</option>
              </select>
            </div>
          </div>

          <div class="oss-grid-3">
            <div class="oss-field">
              <label class="oss-label">Pomodoro Foco (s)</label>
              <input type="number" class="oss-input" id="tm-pomo-focus" min="60" value="${state.focusSeconds}">
            </div>
            <div class="oss-field">
              <label class="oss-label">Descanso Corto (s)</label>
              <input type="number" class="oss-input" id="tm-pomo-short" min="30" value="${state.shortBreakSeconds}">
            </div>
            <div class="oss-field">
              <label class="oss-label">Descanso Largo (s)</label>
              <input type="number" class="oss-input" id="tm-pomo-long" min="60" value="${state.longBreakSeconds}">
            </div>
          </div>

          <div class="oss-field">
            <label class="oss-label">Audio personalizado al finalizar (opcional)</label>
            <div style="display:flex;gap:8px;">
              <input class="oss-input" id="tm-custom-sound" value="${esc(state.customSoundUrl)}" placeholder="/media/sounds/...">
              <button type="button" class="oss-btn oss-btn-sm" id="tm-pick-sound">📁 Elegir Audio</button>
            </div>
          </div>

          <div style="display:flex;justify-content:flex-end;">
            <button type="button" class="oss-btn oss-btn-primary" id="tm-save">💾 Guardar Temporizador</button>
          </div>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-tm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.tm;
        const sec = btn.dataset.sec ? Number(btn.dataset.sec) : state.defaultSeconds;
        sendAction(act, { seconds: sec, title: state.title });
      });
    });

    container.querySelector('#tm-digit-size').addEventListener('input', (e) => {
      state.digitSize = Number(e.target.value);
      container.querySelector('#tm-digit-lbl').textContent = `${state.digitSize}px`;
      emitPreview();
    });

    container.querySelector('#tm-pick-sound').addEventListener('click', () => {
      openMediaPicker({
        filter: 'audio',
        onSelect: ({ url }) => { container.querySelector('#tm-custom-sound').value = url; },
      });
    });

    container.querySelector('#tm-save').addEventListener('click', async () => {
      state.mode = container.querySelector('#tm-mode').value;
      state.title = container.querySelector('#tm-title').value;
      state.subtitle = container.querySelector('#tm-sub').value;
      state.defaultSeconds = Number(container.querySelector('#tm-default').value || 300);
      state.focusSeconds = Number(container.querySelector('#tm-pomo-focus').value || 1500);
      state.shortBreakSeconds = Number(container.querySelector('#tm-pomo-short').value || 300);
      state.longBreakSeconds = Number(container.querySelector('#tm-pomo-long').value || 900);
      state.digitSize = Number(container.querySelector('#tm-digit-size').value || 64);
      state.endSound = container.querySelector('#tm-sound').value;
      state.customSoundUrl = container.querySelector('#tm-custom-sound').value.trim();

      const nextCfg = {
        ...config,
        ...state,
        initialSeconds: state.defaultSeconds,
        styles: { ...st, fontSize: state.digitSize },
      };
      await saveConfig(nextCfg);
      emitPreview();
      showToast('✓ Temporizador guardado y sincronizado');
    });
  };

  render();
}
