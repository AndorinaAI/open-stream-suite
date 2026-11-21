import { initDesign } from '/core/oss-runtime.js';

const barEl = document.getElementById('ticker-bar');
const badgeEl = document.getElementById('ticker-badge');
const trackEl = document.getElementById('ticker-track');
const rotEl = document.getElementById('ticker-rotator');

let cfg = {
  layoutMode: 'marquee',
  speed: 60,
  rotationInterval: 6,
  topicSeparator: '  ✦  ',
  fixedMessage: '',
  phrases: ['Bienvenidos al directo', 'Usa !discord para unirte a la comunidad'],
  rss: { enabled: false, url: '' },
};

let rssTitles = [];
let eventChips = [];
let flashText = '';
let flashTimer = null;
let rotTimer = null;
let rotIdx = 0;

function collectEntries() {
  const out = [];
  if (cfg.fixedMessage) out.push(cfg.fixedMessage);
  for (const p of cfg.phrases || []) {
    const t = typeof p === 'string' ? p : (p?.text || '');
    if (t.trim()) out.push(t.trim());
  }
  for (const chip of eventChips) out.push(chip);
  for (const r of rssTitles) out.push(`📰 ${r}`);
  return out.length ? out : ['Open Stream Suite v5 · En Directo'];
}

function renderTicker() {
  if (flashText) {
    barEl.classList.add('is-flash');
    badgeEl.textContent = '🚨 ÚLTIMA HORA';
    trackEl.classList.add('is-hidden');
    rotEl.classList.remove('is-hidden');
    rotEl.textContent = flashText;
    return;
  }

  barEl.classList.remove('is-flash');
  badgeEl.textContent = '📰 EN VIVO';
  const items = collectEntries();
  const mode = cfg.layoutMode || cfg.displayMode || 'marquee';
  const sep = cfg.topicSeparator || cfg.separator || ' ✦ ';

  if (mode === 'rotator') {
    trackEl.classList.add('is-hidden');
    rotEl.classList.remove('is-hidden');
    rotEl.textContent = items[rotIdx % items.length];
    return;
  }

  rotEl.classList.add('is-hidden');
  trackEl.classList.remove('is-hidden');
  trackEl.innerHTML = '';

  const buildPass = () => {
    const frag = document.createDocumentFragment();
    items.forEach((txt) => {
      const span = document.createElement('span');
      span.className = 'ticker-item';
      const label = document.createElement('span');
      label.textContent = txt;
      const divider = document.createElement('span');
      divider.className = 'ticker-sep';
      divider.textContent = sep;
      span.append(label, divider);
      frag.appendChild(span);
    });
    return frag;
  };
  trackEl.append(buildPass(), buildPass());
  const chars = items.join('').length;
  const spd = Math.max(20, Number(cfg.speed || 60));
  const dur = Math.max(10, Math.round((chars * 11) / spd + 10));
  barEl.style.setProperty('--ticker-dur', `${dur}s`);
}

function restartRotator() {
  if (rotTimer) { clearInterval(rotTimer); rotTimer = null; }
  const mode = cfg.layoutMode || cfg.displayMode || 'marquee';
  if (mode === 'rotator') {
    const sec = Math.max(2, Number(cfg.rotationInterval || 6));
    rotTimer = setInterval(() => {
      rotIdx += 1;
      renderTicker();
    }, sec * 1000);
  }
}

async function refreshRss() {
  if (!cfg.rss?.enabled || !cfg.rss?.url) {
    rssTitles = [];
    renderTicker();
    return;
  }
  try {
    const res = await fetch(`/api/rss/feed?url=${encodeURIComponent(cfg.rss.url)}`, { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      rssTitles = (data.items || []).slice(0, 8).map((x) => x.title).filter(Boolean);
      renderTicker();
    }
  } catch (_) {}
}

function applyConfig(raw = {}) {
  cfg = { ...cfg, ...raw };
  renderTicker();
  restartRotator();
  refreshRss();
}

await initDesign({ target: 'widget:ticker' });

try {
  const res = await fetch('/api/widgets/ticker/config', { cache: 'no-store' });
  if (res.ok) {
    const data = await res.json();
    if (data?.config) applyConfig(data.config);
  }
} catch (_) {}

setInterval(refreshRss, 300000);

window.addEventListener('message', (ev) => {
  const m = ev?.data;
  if (!m || m.type !== 'oss:widget-preview' || m.widget !== 'ticker') return;
  if (m.config) applyConfig(m.config);
});

const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
const connectWs = () => {
  let ws;
  try { ws = new WebSocket(`${proto}//${window.location.host}/ws`); } catch (_) { return; }
  ws.onmessage = (ev) => {
    try {
      const m = JSON.parse(ev.data);
      if (m.type === 'ticker_message') {
        cfg.fixedMessage = m.message || '';
        renderTicker();
      } else if (m.type === 'ticker_flash') {
        flashText = m.message || '🚨 ÚLTIMA HORA';
        renderTicker();
        clearTimeout(flashTimer);
        flashTimer = setTimeout(() => { flashText = ''; renderTicker(); }, Math.max(3, Number(m.duration || 10)) * 1000);
      } else if (m.type === 'ticker_pause') {
        const next = m.paused === undefined ? !barEl.classList.contains('is-paused') : Boolean(m.paused);
        barEl.classList.toggle('is-paused', next);
      } else if (m.type === 'ticker_update' && m.config) {
        applyConfig(m.config);
      } else if (m.type === 'widgets_config_updated' && m.config?.ticker) {
        applyConfig(m.config.ticker);
      } else if (m.type === 'follow' || m.type === 'sub' || m.type === 'bits' || m.type === 'raid') {
        const who = m.user || m.name || 'Viewer';
        eventChips.unshift(`★ ${m.type.toUpperCase()}: ${who}`);
        if (eventChips.length > 5) eventChips.pop();
        renderTicker();
      }
    } catch (_) {}
  };
  ws.onclose = () => setTimeout(connectWs, 3000);
};
connectWs();
