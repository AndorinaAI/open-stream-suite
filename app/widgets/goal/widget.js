import { initDesign } from '/core/oss-runtime.js';

const listEl = document.getElementById('goal-list');

let cfg = {
  displayMode: 'single',
  rotationInterval: 8,
  activeGoalId: null,
  celebrateOnFinish: true,
  goals: [],
};
let rotateIdx = 0;
let rotateTimer = null;

function activeGoals() {
  const all = Array.isArray(cfg.goals) ? cfg.goals : [];
  if (!all.length) {
    return [{ id: 'default', title: cfg.title || 'META DEL DIRECTO', current: Number(cfg.current || 0), target: Number(cfg.target || 100), prefix: cfg.prefix || '', suffix: cfg.suffix || '', active: true, barColor: '' }];
  }
  const enabled = all.filter((g) => g.active !== false);
  return enabled.length ? enabled : [all[0]];
}

function renderGoals() {
  const items = activeGoals();
  let visible = items;
  if (cfg.displayMode === 'single') {
    const pick = items.find((g) => g.id === cfg.activeGoalId) || items[0];
    visible = pick ? [pick] : [];
  } else if (cfg.displayMode === 'rotate' && items.length > 1) {
    visible = [items[rotateIdx % items.length]];
  }

  listEl.innerHTML = '';
  for (const g of visible) {
    const cur = Math.max(0, Number(g.current || 0));
    const tgt = Math.max(1, Number(g.target || 100));
    const pct = Math.min(100, Math.round((cur / tgt) * 100));

    const row = document.createElement('div');
    row.className = `goal-row${cur >= tgt ? ' is-complete' : ''}`;
    if (g.barColor) row.style.setProperty('--goal-bar-color', g.barColor);

    const head = document.createElement('div');
    head.className = 'goal-row-head';

    const title = document.createElement('span');
    title.className = 'goal-row-title';
    title.textContent = g.title || 'Meta';

    const stats = document.createElement('span');
    stats.className = 'goal-row-stats';
    const pre = g.prefix || '';
    const suf = g.suffix || '';
    stats.textContent = `${pre}${cur}${suf} / ${pre}${tgt}${suf} (${pct}%)`;

    head.append(title, stats);

    const track = document.createElement('div');
    track.className = 'goal-track';
    const fill = document.createElement('div');
    fill.className = 'goal-fill';
    fill.style.width = `${pct}%`;
    track.appendChild(fill);

    row.append(head, track);
    listEl.appendChild(row);
  }
}

function restartRotation() {
  if (rotateTimer) { clearInterval(rotateTimer); rotateTimer = null; }
  if (cfg.displayMode === 'rotate') {
    const sec = Math.max(3, Number(cfg.rotationInterval || 8));
    rotateTimer = setInterval(() => {
      rotateIdx += 1;
      renderGoals();
    }, sec * 1000);
  }
}

function applyGoalConfig(raw = {}) {
  cfg = {
    ...cfg,
    ...raw,
    goals: Array.isArray(raw.goals) ? raw.goals : cfg.goals,
  };
  renderGoals();
  restartRotation();
}

await initDesign({ target: 'widget:goal' });

try {
  const res = await fetch('/api/widgets/goal/config', { cache: 'no-store' });
  if (res.ok) {
    const data = await res.json();
    if (data?.config) applyGoalConfig(data.config);
  }
} catch (_) {}

window.addEventListener('message', (ev) => {
  const m = ev?.data;
  if (!m || m.type !== 'oss:widget-preview' || m.widget !== 'goal') return;
  if (m.config) applyGoalConfig(m.config);
});

const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
const connectWs = () => {
  let ws;
  try { ws = new WebSocket(`${proto}//${window.location.host}/ws`); } catch (_) { return; }
  ws.onmessage = (ev) => {
    try {
      const m = JSON.parse(ev.data);
      if (m.type === 'goal_update' || m.type === 'update_goal') {
        if (Array.isArray(m.goals)) applyGoalConfig({ ...cfg, goals: m.goals, activeGoalId: m.activeGoalId || cfg.activeGoalId, displayMode: m.displayMode || cfg.displayMode });
      } else if (m.type === 'widgets_config_updated' && m.config?.goal) {
        applyGoalConfig(m.config.goal);
      }
    } catch (_) {}
  };
  ws.onclose = () => setTimeout(connectWs, 3000);
};
connectWs();
