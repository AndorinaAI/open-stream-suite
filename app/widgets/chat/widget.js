import { initDesign } from '/core/oss-runtime.js';

const params = new URLSearchParams(window.location.search);
const isEmbed = params.get('embed') === '1' || params.get('embed') === 'true';
const isPreview = params.get('preview') === '1' || params.get('preview') === 'true';

const rootEl = document.getElementById('chat-root');
const listEl = document.getElementById('chat-messages');
const spotEl = document.getElementById('chat-spotlight');
const spotUserEl = document.getElementById('spot-user');
const spotMsgEl = document.getElementById('spot-msg');
const burstLayer = document.getElementById('emote-burst-layer');

if (isEmbed) {
  document.documentElement.dataset.embed = '1';
  rootEl.removeAttribute('data-oss-surface');
}

let cfg = {
  maxMessages: 18,
  fadeSeconds: 0,
  layout: 'cards',
  showBadges: true,
  showTimestamps: false,
  fontSize: 15,
};

function applyChatConfig(raw = {}) {
  const st = raw.styles || {};
  cfg = {
    maxMessages: Math.max(3, Number(raw.maxMessages ?? st.maxMessages ?? 18)),
    fadeSeconds: Math.max(0, Number(raw.fadeSeconds ?? st.fadeSeconds ?? 0)),
    layout: raw.layout || st.layout || 'cards',
    showBadges: raw.showBadges ?? st.showBadges ?? true,
    showTimestamps: raw.showTimestamps ?? st.showTimestamps ?? false,
    fontSize: Math.max(11, Math.min(28, Number(raw.fontSize ?? st.fontSize ?? 15))),
  };
  rootEl.dataset.layout = cfg.layout;
  rootEl.style.setProperty('--chat-font-size', `${cfg.fontSize}px`);
  if (raw.spotlight) applySpotlight(raw.spotlight);
}

function parseBadges(badgesStr) {
  const str = String(badgesStr || '');
  const tags = [];
  if (str.includes('broadcaster/')) tags.push({ cls: 'role-broadcaster', label: 'STREAMER' });
  if (str.includes('moderator/')) tags.push({ cls: 'role-mod', label: 'MOD' });
  if (str.includes('vip/')) tags.push({ cls: 'role-vip', label: 'VIP' });
  if (str.includes('artist')) tags.push({ cls: 'role-artist', label: 'ART' });
  if (str.includes('subscriber/') || str.includes('founder/')) tags.push({ cls: 'role-sub', label: 'SUB' });
  return tags;
}

function appendMessage(data) {
  const item = document.createElement('div');
  item.className = 'chat-msg';

  if (cfg.showTimestamps) {
    const t = document.createElement('span');
    t.className = 'chat-time';
    t.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    item.appendChild(t);
  }

  if (cfg.showBadges) {
    const badges = parseBadges(data.badges);
    if (badges.length) {
      const wrap = document.createElement('span');
      wrap.className = 'chat-badges';
      for (const b of badges) {
        const chip = document.createElement('span');
        chip.className = `chat-role-badge ${b.cls}`;
        chip.textContent = b.label;
        wrap.appendChild(chip);
      }
      item.appendChild(wrap);
    }
  }

  const userEl = document.createElement('span');
  userEl.className = 'chat-user';
  userEl.textContent = `${data.user || 'Viewer'}:`;
  userEl.style.color = data.color || 'var(--oss-accent)';
  item.appendChild(userEl);

  const msgEl = document.createElement('span');
  msgEl.className = 'chat-text';
  msgEl.textContent = data.message || '';
  item.appendChild(msgEl);

  listEl.appendChild(item);
  while (listEl.children.length > cfg.maxMessages) {
    listEl.firstElementChild.remove();
  }

  if (cfg.fadeSeconds > 0) {
    setTimeout(() => item.remove(), cfg.fadeSeconds * 1000);
  }
}

function applySpotlight(msg) {
  if (!msg || !msg.active) {
    spotEl.classList.add('is-hidden');
    return;
  }
  spotUserEl.textContent = msg.user || 'Streamer';
  spotMsgEl.textContent = msg.message || '';
  spotEl.classList.remove('is-hidden');
}

function explodeEmotes(emoji = '🎉', count = 28) {
  const safeCount = Math.min(60, Math.max(4, Number(count) || 24));
  for (let i = 0; i < safeCount; i++) {
    const el = document.createElement('span');
    el.className = 'chat-burst-item';
    el.textContent = emoji;
    el.style.left = `${Math.random() * 92 + 4}%`;
    el.style.animationDelay = `${(Math.random() * 0.45).toFixed(2)}s`;
    burstLayer.appendChild(el);
    setTimeout(() => el.remove(), 2900);
  }
}

await initDesign({ target: 'widget:chat', connectWs: !isEmbed });

try {
  const res = await fetch('/api/widgets/chat/config', { cache: 'no-store' });
  if (res.ok) {
    const data = await res.json();
    if (data?.config) applyChatConfig(data.config);
  }
} catch (_) {}

if (isPreview && !listEl.children.length) {
  appendMessage({ user: 'Andorina', badges: 'broadcaster/1', color: '#FF783F', message: '¡Bienvenidos al directo v5! Todo listo.' });
  appendMessage({ user: 'TechMod', badges: 'moderator/1', color: '#22C55E', message: 'Sistema Tema × Forma sincronizado en vivo.' });
  appendMessage({ user: 'MakerFan', badges: 'subscriber/6', color: '#57D6C4', message: 'Ese borde PCB recolorable queda brutal.' });
}

window.addEventListener('message', (ev) => {
  const m = ev?.data;
  if (!m || m.type !== 'oss:widget-preview' || m.widget !== 'chat') return;
  if (m.config) applyChatConfig(m.config);
});

const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
const connectWs = () => {
  let ws;
  try { ws = new WebSocket(`${proto}//${window.location.host}/ws`); } catch (_) { return; }
  ws.onmessage = (ev) => {
    try {
      const m = JSON.parse(ev.data);
      if (m.type === 'chat_message') appendMessage(m);
      else if (m.type === 'chat_spotlight') applySpotlight(m);
      else if (m.type === 'chat_clear') listEl.innerHTML = '';
      else if (m.type === 'explode_emotes') explodeEmotes(m.emoji, m.count);
      else if (m.type === 'widgets_config_updated' && m.config?.chat) applyChatConfig(m.config.chat);
    } catch (_) {}
  };
  ws.onclose = () => setTimeout(connectWs, 3000);
};
connectWs();
