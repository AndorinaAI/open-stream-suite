import { WidgetsAPI, esc, showToast } from '/ui/api-client.js';

export function mountWidgetPanel(container, { config, saveConfig, sendAction, postPreview }) {
  let state = {
    ...config,
    displayMode: config.displayMode || 'single',
    rotationInterval: Number(config.rotationInterval || 8),
    activeGoalId: config.activeGoalId || '',
    celebrateOnFinish: config.celebrateOnFinish !== false,
    goals: Array.isArray(config.goals) ? config.goals.map((g) => ({ ...g })) : [],
  };

  const emitPreview = () => postPreview({ type: 'oss:widget-preview', widget: 'goal', config: state });

  const render = () => {
    container.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:14px;">
        <div class="oss-card" style="display:flex;flex-direction:column;gap:12px;">
          <div class="oss-card-title">
            <span>🎯 Modo de Visualización</span>
            <button type="button" class="oss-btn oss-btn-sm" id="goal-sync-twitch">🟣 Sincronizar Twitch</button>
          </div>
          <div class="oss-grid-2">
            <div class="oss-field">
              <label class="oss-label">Modo</label>
              <select class="oss-select" id="goal-mode">
                <option value="single"${state.displayMode === 'single' ? ' selected' : ''}>Una Meta (Principal)</option>
                <option value="stacked"${state.displayMode === 'stacked' ? ' selected' : ''}>Todas Apiladas (1 sola caja)</option>
                <option value="rotate"${state.displayMode === 'rotate' ? ' selected' : ''}>Rotación Automática</option>
              </select>
            </div>
            <div class="oss-field">
              <label class="oss-label">Intervalo Rotación (seg)</label>
              <input type="number" class="oss-input" id="goal-rot" min="3" max="120" value="${state.rotationInterval}">
            </div>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <button type="button" class="oss-btn oss-btn-sm" id="goal-add-new">➕ Nueva Meta Personalizada</button>
            <button type="button" class="oss-btn oss-btn-primary" id="goal-save-all">💾 Guardar Metas</button>
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:10px;">
          ${state.goals.map((g, idx) => {
            const isTwitch = g.category === 'twitch' || ['followers', 'subscribers', 'subs', 'bits'].includes(g.type);
            const barHex = g.barColor || '#57D6C4';
            return `
              <div class="oss-card" style="padding:12px;display:flex;flex-direction:column;gap:10px;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                  <div style="display:flex;align-items:center;gap:8px;">
                    <input type="checkbox" data-g-active="${idx}" ${g.active !== false ? 'checked' : ''} title="Visible">
                    <strong>${esc(g.title || 'Meta')}</strong>
                    ${isTwitch ? '<span class="oss-badge">🟣 Twitch Oficial</span>' : '<span class="oss-badge">Custom</span>'}
                  </div>
                  <div style="display:flex;gap:6px;align-items:center;">
                    <button type="button" class="oss-btn oss-btn-sm ${state.activeGoalId === g.id ? 'oss-btn-primary' : ''}" data-g-main="${esc(g.id)}">★ Principal</button>
                    ${!isTwitch ? `
                      <button type="button" class="oss-btn oss-btn-sm" data-g-step="${idx}" data-delta="-1">-1</button>
                      <button type="button" class="oss-btn oss-btn-sm" data-g-step="${idx}" data-delta="1">+1</button>
                      <button type="button" class="oss-btn oss-btn-danger oss-btn-sm" data-g-del="${idx}">🗑️</button>
                    ` : ''}
                  </div>
                </div>
                <div class="oss-grid-3">
                  <div class="oss-field">
                    <label class="oss-label">Título</label>
                    <input class="oss-input" data-g-title="${idx}" value="${esc(g.title || '')}">
                  </div>
                  <div class="oss-field">
                    <label class="oss-label">Actual</label>
                    <input type="number" class="oss-input" data-g-cur="${idx}" value="${Number(g.current || 0)}" ${isTwitch ? 'disabled' : ''}>
                  </div>
                  <div class="oss-field">
                    <label class="oss-label">Objetivo</label>
                    <input type="number" class="oss-input" min="1" data-g-tgt="${idx}" value="${Number(g.target || 100)}">
                  </div>
                </div>
                <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                  <label class="oss-label" style="margin:0;">Color barra propio:</label>
                  <input type="color" data-g-color="${idx}" value="${esc(barHex)}" style="height:28px;width:44px;border:none;border-radius:4px;cursor:pointer;">
                  <button type="button" class="oss-btn oss-btn-sm" data-g-color-reset="${idx}">${g.barColor ? '↺ Usar acento del Tema' : 'Usando Tema'}</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;

    const collectFields = () => {
      state.displayMode = container.querySelector('#goal-mode').value;
      state.rotationInterval = Number(container.querySelector('#goal-rot').value || 8);
      state.goals = state.goals.map((g, i) => ({
        ...g,
        active: container.querySelector(`[data-g-active="${i}"]`)?.checked ?? true,
        title: container.querySelector(`[data-g-title="${i}"]`)?.value ?? g.title,
        current: Number(container.querySelector(`[data-g-cur="${i}"]`)?.value ?? g.current ?? 0),
        target: Math.max(1, Number(container.querySelector(`[data-g-tgt="${i}"]`)?.value ?? g.target ?? 100)),
      }));
    };

    container.querySelector('#goal-sync-twitch').addEventListener('click', async () => {
      try {
        const res = await WidgetsAPI.syncTwitch();
        if (res?.config?.goals) state.goals = res.config.goals;
        render();
        emitPreview();
        showToast('✓ Metas sincronizadas con Twitch');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    container.querySelector('#goal-add-new').addEventListener('click', () => {
      collectFields();
      const gid = `goal_${Date.now()}`;
      state.goals.push({ id: gid, category: 'custom', type: 'custom', title: 'Meta Comunidad', current: 0, target: 50, active: true, prefix: '', suffix: '', barColor: '' });
      if (!state.activeGoalId) state.activeGoalId = gid;
      render();
      emitPreview();
    });

    container.querySelector('#goal-mode').addEventListener('change', () => {
      collectFields();
      emitPreview();
    });

    container.querySelectorAll('[data-g-main]').forEach((btn) => {
      btn.addEventListener('click', () => {
        collectFields();
        state.activeGoalId = btn.dataset.gMain;
        render();
        emitPreview();
      });
    });

    container.querySelectorAll('[data-g-color]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const idx = Number(inp.dataset.gColor);
        state.goals[idx].barColor = inp.value.toUpperCase();
        emitPreview();
      });
    });

    container.querySelectorAll('[data-g-color-reset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.gColorReset);
        state.goals[idx].barColor = '';
        render();
        emitPreview();
      });
    });

    container.querySelectorAll('[data-g-step]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.dataset.gStep);
        const delta = Number(btn.dataset.delta);
        const g = state.goals[idx];
        try {
          const res = await sendAction('increment', { goal_id: g.id, amount: delta });
          if (res?.payload?.goals) state.goals = res.payload.goals;
          render();
          emitPreview();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    container.querySelectorAll('[data-g-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        collectFields();
        state.goals.splice(Number(btn.dataset.gDel), 1);
        render();
        emitPreview();
      });
    });

    container.querySelector('#goal-save-all').addEventListener('click', async () => {
      collectFields();
      await sendAction('save', {
        displayMode: state.displayMode,
        rotationInterval: state.rotationInterval,
        activeGoalId: state.activeGoalId,
        goals: state.goals,
        celebrateOnFinish: state.celebrateOnFinish,
      });
      emitPreview();
      showToast('✓ Metas guardadas y aplicadas');
    });
  };

  render();
}
