import { initDesign } from '/core/oss-runtime.js';
import { renderQrSvg } from '/core/qr-svg.js';

const isPreview = new URLSearchParams(window.location.search).get('preview') === '1';

const cardEl = document.getElementById('promo-card');
const imgEl = document.getElementById('promo-img');
const eyebrowEl = document.getElementById('promo-eyebrow');
const priceEl = document.getElementById('promo-price');
const titleEl = document.getElementById('promo-title');
const subEl = document.getElementById('promo-sub');
const linkEl = document.getElementById('promo-link');
const qrEl = document.getElementById('promo-qr');

let hideTimer = null;
let rotTimer = null;
let rotIdx = 0;

function showPromo(data = {}, persistVisible = false) {
  eyebrowEl.textContent = data.eyebrow || '🛍️ DESTACADO';
  titleEl.textContent = data.title || data.display_name || 'Promoción Especial';
  subEl.textContent = data.subtitle || data.message || '';
  linkEl.textContent = data.link || '';

  if (data.price) {
    priceEl.textContent = data.price;
    priceEl.classList.remove('is-hidden');
  } else {
    priceEl.classList.add('is-hidden');
  }

  if (data.image_url) {
    imgEl.src = data.image_url;
    imgEl.classList.remove('is-hidden');
  } else {
    imgEl.classList.add('is-hidden');
  }

  const link = data.qr_data || data.link || '';
  if (data.show_qr !== false && link) {
    qrEl.innerHTML = renderQrSvg(link, { size: 92 });
    qrEl.classList.remove('is-hidden');
  } else {
    qrEl.innerHTML = '';
    qrEl.classList.add('is-hidden');
  }

  cardEl.classList.remove('is-hidden');
  clearTimeout(hideTimer);
  if (!persistVisible) {
    const dur = Math.max(3000, Number(data.duration || 9000));
    hideTimer = setTimeout(() => cardEl.classList.add('is-hidden'), dur);
  }
}

function configureRotation(cfg = {}) {
  clearInterval(rotTimer);
  const items = Array.isArray(cfg.items) ? cfg.items : [];
  if (isPreview) {
    showPromo(items[0] || { eyebrow: '🛍️ PROMO', title: 'Discord Oficial', subtitle: 'Comparte tus proyectos con la comunidad', link: 'https://discord.gg', show_qr: cfg.showQR !== false }, true);
    return;
  }
  if (cfg.autoRotate && items.length) {
    const sec = Math.max(15, Number(cfg.rotateInterval || 60));
    rotTimer = setInterval(() => {
      const it = items[rotIdx % items.length];
      rotIdx += 1;
      showPromo({ ...it, show_qr: cfg.showQR !== false, duration: cfg.duration || 9000 }, false);
    }, sec * 1000);
  }
}

await initDesign({ target: 'widget:promo' });

try {
  const res = await fetch('/api/widgets/promo/config', { cache: 'no-store' });
  if (res.ok) {
    const d = await res.json();
    configureRotation(d?.config || {});
  }
} catch (_) {
  if (isPreview) configureRotation({});
}

window.addEventListener('message', (ev) => {
  const m = ev?.data;
  if (!m || m.type !== 'oss:widget-preview' || m.widget !== 'promo') return;
  showPromo(m.config || {}, true);
});

const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
const connectWs = () => {
  let ws;
  try { ws = new WebSocket(`${proto}//${window.location.host}/ws`); } catch (_) { return; }
  ws.onmessage = (ev) => {
    try {
      const m = JSON.parse(ev.data);
      // Independiente de shoutout: solo escucha promo
      if (m.type === 'promo') {
        showPromo(m, isPreview);
      } else if (m.type === 'widgets_config_updated' && m.config?.promo) {
        configureRotation(m.config.promo);
      }
    } catch (_) {}
  };
  ws.onclose = () => setTimeout(connectWs, 3000);
};
connectWs();
