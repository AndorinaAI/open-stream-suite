import { initDesign } from '/core/oss-runtime.js';
import { renderQrSvg } from '/core/qr-svg.js';

const isPreview = new URLSearchParams(window.location.search).get('preview') === '1';

const cardEl = document.getElementById('so-card');
const avatarEl = document.getElementById('so-avatar');
const fbEl = document.getElementById('so-avatar-fallback');
const nameEl = document.getElementById('so-name');
const gameEl = document.getElementById('so-game');
const msgEl = document.getElementById('so-msg');
const qrEl = document.getElementById('so-qr');

let hideTimer = null;

function showShoutout(data = {}, persistVisible = false) {
  nameEl.textContent = data.display_name || data.streamer || 'Streamer';
  gameEl.textContent = data.game || data.subtitle || 'Canal recomendado en Twitch';
  msgEl.textContent = data.message || `¡Sigue a twitch.tv/${data.streamer || 'streamer'}!`;

  if (data.avatar) {
    avatarEl.src = data.avatar;
    avatarEl.classList.remove('is-hidden');
    fbEl.classList.add('is-hidden');
  } else {
    avatarEl.classList.add('is-hidden');
    fbEl.classList.remove('is-hidden');
  }

  const link = data.qr_data || data.link || (data.streamer ? `https://twitch.tv/${data.streamer}` : 'https://twitch.tv');
  if (data.show_qr !== false) {
    qrEl.innerHTML = renderQrSvg(link, { size: 92 });
    qrEl.classList.remove('is-hidden');
  } else {
    qrEl.innerHTML = '';
    qrEl.classList.add('is-hidden');
  }

  cardEl.classList.remove('is-hidden');
  clearTimeout(hideTimer);
  if (!persistVisible) {
    const dur = Math.max(3000, Number(data.duration || 8000));
    hideTimer = setTimeout(() => cardEl.classList.add('is-hidden'), dur);
  }
}

await initDesign({ target: 'widget:shoutout' });

try {
  const res = await fetch('/api/widgets/shoutout/config', { cache: 'no-store' });
  if (res.ok && isPreview) {
    const d = await res.json();
    const cfg = d?.config || {};
    showShoutout({
      streamer: cfg.defaultStreamer || 'andorina',
      display_name: cfg.defaultDisplayName || 'Andorina',
      game: cfg.defaultGame || 'Electronics & Maker Lab',
      message: cfg.defaultMessage || '¡Gran creador recomendado para seguir!',
      show_qr: cfg.showQR !== false,
    }, true);
  }
} catch (_) {
  if (isPreview) showShoutout({}, true);
}

window.addEventListener('message', (ev) => {
  const m = ev?.data;
  if (!m || m.type !== 'oss:widget-preview' || m.widget !== 'shoutout') return;
  showShoutout(m.config || {}, true);
});

const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
const connectWs = () => {
  let ws;
  try { ws = new WebSocket(`${proto}//${window.location.host}/ws`); } catch (_) { return; }
  ws.onmessage = (ev) => {
    try {
      const m = JSON.parse(ev.data);
      // Independiente de promo: solo escucha shoutout
      if (m.type === 'shoutout') {
        showShoutout(m, isPreview);
      }
    } catch (_) {}
  };
  ws.onclose = () => setTimeout(connectWs, 3000);
};
connectWs();
