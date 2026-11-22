/**
 * OPEN STREAM SUITE v5 — Runtime de Alertas & Triggers OBS (ES Module)
 * Independencia estricta entre `alert:card` y `alert:banner`.
 */
import { applyDesign, resolveEffectiveForTarget } from '/core/oss-runtime.js';

const params = new URLSearchParams(window.location.search);
const isPreview = params.get('preview') === '1' || params.get('preview') === 'true';

const stageEl = document.getElementById('alert-stage');
const cardBox = document.getElementById('alert-card-box');
const acMedia = document.getElementById('ac-media');
const acTitle = document.getElementById('ac-title');
const acSub = document.getElementById('ac-sub');
const acMsg = document.getElementById('ac-msg');

const bannerBox = document.getElementById('alert-banner-box');
const abIcon = document.getElementById('ab-icon');
const abTitle = document.getElementById('ab-title');
const abSub = document.getElementById('ab-sub');
const abMsg = document.getElementById('ab-msg');

const triggerStage = document.getElementById('trigger-stage');
const triggerFrame = document.getElementById('trigger-frame');
const triggerWrap = document.getElementById('trigger-media-wrap');
const triggerCap = document.getElementById('trigger-caption');
const emoteLayer = document.getElementById('emote-layer');
const particlesCanvas = document.getElementById('particles-canvas');

let designState = null;
let previewLockedDesign = null;
const alertQueue = [];
let alertBusy = false;
let currentAlertLayout = 'card';
let hideTimer = null;
let triggerTimer = null;

function applyLayoutDesign(layout) {
  if (previewLockedDesign) {
    applyDesign(previewLockedDesign, document.documentElement);
    return;
  }
  const targetId = layout === 'banner' ? 'alert:banner' : 'alert:card';
  const eff = resolveEffectiveForTarget(designState, targetId);
  applyDesign(eff, document.documentElement);
}

async function syncDesignState() {
  try {
    const res = await fetch('/api/design/state', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      designState = data.state || data;
      if (!previewLockedDesign) {
        applyLayoutDesign(currentAlertLayout);
      }
    }
  } catch (_) {}
}

function renderMediaSlot(slotEl, alert) {
  slotEl.innerHTML = '';
  const mode = alert.mediaMode || 'icon';
  const url = alert.mediaUrl || '';
  if (mode === 'video' && url) {
    const v = document.createElement('video');
    v.src = url;
    v.autoplay = true;
    v.loop = true;
    v.muted = (alert.videoVolume ?? 0) === 0;
    v.volume = Math.max(0, Math.min(1, Number(alert.videoVolume ?? 70) / 100));
    v.playsInline = true;
    slotEl.appendChild(v);
  } else if (mode === 'image' && url) {
    const img = document.createElement('img');
    img.src = url;
    img.alt = '';
    slotEl.appendChild(img);
  } else {
    slotEl.textContent = alert.icon || '⚡';
  }
}

function playSoundAndTts(alert) {
  const mode = alert.soundMode || 'synth';
  const vol = Math.max(0, Math.min(1, Number(alert.soundVolume ?? 70) / 100));
  if (mode === 'custom' && alert.soundUrl) {
    const audio = new Audio(alert.soundUrl);
    audio.volume = vol;
    audio.play().catch(() => {});
  } else if (mode === 'synth' && alert.synthTone !== 'none' && window.AudioSynth?.play) {
    try { window.AudioSynth.play(alert.synthTone || 'chime', vol); } catch (_) {}
  }

  if (alert.ttsEnabled && alert.ttsText && 'speechSynthesis' in window) {
    try {
      const u = new SpeechSynthesisUtterance(alert.ttsText);
      u.lang = 'es-ES';
      window.speechSynthesis.speak(u);
    } catch (_) {}
  }
}

function spawnParticles() {
  const ctx = particlesCanvas.getContext('2d');
  if (!ctx) return;
  const w = (particlesCanvas.width = window.innerWidth || 1280);
  const h = (particlesCanvas.height = window.innerHeight || 720);
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--oss-accent').trim() || '#57d6c4';
  const accent2 = getComputedStyle(document.documentElement).getPropertyValue('--oss-accent-2').trim() || '#ff783f';
  const dots = Array.from({ length: 28 }, () => ({
    x: w * 0.5 + (Math.random() - 0.5) * 180,
    y: h * 0.25 + (Math.random() - 0.5) * 60,
    vx: (Math.random() - 0.5) * 7,
    vy: -Math.random() * 5 - 1,
    r: Math.random() * 4 + 2,
    color: Math.random() > 0.5 ? accent : accent2,
    alpha: 1,
  }));
  let frame = 0;
  const step = () => {
    ctx.clearRect(0, 0, w, h);
    for (const d of dots) {
      d.x += d.vx;
      d.y += d.vy;
      d.vy += 0.18;
      d.alpha -= 0.018;
      if (d.alpha > 0) {
        ctx.globalAlpha = d.alpha;
        ctx.fillStyle = d.color;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    frame += 1;
    if (frame < 55) requestAnimationFrame(step);
    else ctx.clearRect(0, 0, w, h);
  };
  requestAnimationFrame(step);
}

function displayAlert(alert, sticky = false) {
  const layout = alert.layout === 'banner' ? 'banner' : 'card';
  currentAlertLayout = layout;
  applyLayoutDesign(layout);

  const pos = String(alert.position || 'top-center');
  stageEl.className = `alert-stage pos-${pos}`;

  cardBox.classList.add('is-hidden');
  bannerBox.classList.add('is-hidden');

  if (layout === 'banner') {
    renderMediaSlot(abIcon, alert);
    abTitle.textContent = alert.title || '¡NUEVA ALERTA!';
    abSub.textContent = alert.subtitle || alert.user || '';
    if (alert.message) {
      abMsg.textContent = alert.message;
      abMsg.classList.remove('is-hidden');
    } else {
      abMsg.classList.add('is-hidden');
    }
    bannerBox.classList.remove('is-hidden');
  } else {
    renderMediaSlot(acMedia, alert);
    acTitle.textContent = alert.title || '¡NUEVA ALERTA!';
    acSub.textContent = alert.subtitle || alert.user || '';
    if (alert.message) {
      acMsg.textContent = alert.message;
      acMsg.classList.remove('is-hidden');
    } else {
      acMsg.classList.add('is-hidden');
    }
    cardBox.classList.remove('is-hidden');
  }

  if (!sticky) {
    playSoundAndTts(alert);
    if (alert.particles !== false) spawnParticles();
  }
}

async function pumpQueue() {
  if (alertBusy || !alertQueue.length) return;
  alertBusy = true;
  const next = alertQueue.shift();
  displayAlert(next, false);
  const dur = Math.max(1500, Number(next.duration || 5000));
  clearTimeout(hideTimer);
  await new Promise((resolve) => {
    hideTimer = setTimeout(() => {
      cardBox.classList.add('is-hidden');
      bannerBox.classList.add('is-hidden');
      setTimeout(() => {
        alertBusy = false;
        resolve();
        pumpQueue();
      }, 280);
    }, dur);
  });
}

function enqueueAlert(alert) {
  alertQueue.push(alert);
  pumpQueue();
}

function renderTrigger(data) {
  const mode = String(data.type || 'image').toLowerCase();
  if (mode === 'explode_emotes') {
    const count = Math.min(60, Math.max(4, Number(data.count || 28)));
    for (let i = 0; i < count; i++) {
      const s = document.createElement('span');
      s.className = 'emote-item';
      s.textContent = data.emoji || '🎉';
      s.style.left = `${Math.random() * 90 + 5}%`;
      s.style.animationDelay = `${(Math.random() * 0.4).toFixed(2)}s`;
      emoteLayer.appendChild(s);
      setTimeout(() => s.remove(), 2900);
    }
    return;
  }

  if (mode === 'sound') {
    const url = data.sound_url || data.url;
    if (url) {
      const a = new Audio(url);
      a.volume = Math.max(0, Math.min(1, Number(data.sound_volume ?? data.volume ?? 70) / 100));
      a.play().catch(() => {});
    }
    return;
  }

  applyLayoutDesign('card');
  triggerWrap.innerHTML = '';
  const url = data.url || data.mediaUrl || '';
  const size = Math.max(120, Math.min(1000, Number(data.size || 420)));
  if (mode === 'video' && url) {
    const v = document.createElement('video');
    v.src = url;
    v.autoplay = true;
    v.playsInline = true;
    v.style.width = `${size}px`;
    v.volume = Math.max(0, Math.min(1, Number(data.volume ?? 70) / 100));
    triggerWrap.appendChild(v);
  } else if (url) {
    const img = document.createElement('img');
    img.src = url;
    img.alt = '';
    img.style.width = `${size}px`;
    triggerWrap.appendChild(img);
  }

  if (data.sound_url) {
    const a = new Audio(data.sound_url);
    a.volume = Math.max(0, Math.min(1, Number(data.sound_volume ?? 70) / 100));
    a.play().catch(() => {});
  }

  if (data.caption || data.title || data.bannerText) {
    triggerCap.textContent = data.caption || data.bannerText || data.title;
    triggerCap.classList.remove('is-hidden');
  } else {
    triggerCap.classList.add('is-hidden');
  }

  const posMode = data.position_mode || 'center';
  triggerStage.style.alignItems = posMode.includes('top') ? 'flex-start' : (posMode.includes('bottom') ? 'flex-end' : 'center');
  triggerStage.style.justifyContent = posMode.includes('left') ? 'flex-start' : (posMode.includes('right') ? 'flex-end' : 'center');
  triggerStage.classList.remove('is-hidden');

  clearTimeout(triggerTimer);
  const dur = Math.max(1500, Number(data.duration || 5000));
  triggerTimer = setTimeout(() => {
    triggerStage.classList.add('is-hidden');
    triggerWrap.innerHTML = '';
  }, dur);
}

window.addEventListener('message', (ev) => {
  const m = ev?.data;
  if (!m || typeof m !== 'object') return;
  if (m.type === 'oss:preview') {
    previewLockedDesign = {
      theme: m.theme,
      shape: m.shape,
      overrides: m.overrides || {},
    };
    const targetLayout = m.target === 'alert:banner' ? 'banner' : (m.target === 'alert:card' ? 'card' : currentAlertLayout);
    if (m.target === 'alert:banner' || m.target === 'alert:card') {
      displayAlert({
        layout: targetLayout,
        position: 'center',
        title: targetLayout === 'banner' ? 'PREVIEW BANNER' : 'PREVIEW TARJETA',
        subtitle: 'StreamerTest',
        message: 'Apariencia independiente en directo',
        icon: targetLayout === 'banner' ? '🏷️' : '🪪',
      }, true);
    }
    applyDesign(previewLockedDesign, document.documentElement);
  } else if (m.type === 'oss:alert-preview' && m.alert) {
    previewLockedDesign = null;
    displayAlert({ ...m.alert, position: 'center' }, true);
  }
});

await syncDesignState();

if (isPreview && !previewLockedDesign) {
  const layout = params.get('layout') === 'banner' ? 'banner' : 'card';
  displayAlert({
    layout,
    position: 'center',
    title: layout === 'banner' ? '¡NUEVO SEGUIDOR!' : '¡NUEVA SUSCRIPCIÓN!',
    subtitle: 'AndorinaTester · Vista Previa',
    message: 'Tarjeta y Banner tienen su diseño 100% independiente.',
    icon: layout === 'banner' ? '💖' : '⭐',
  }, true);
}

const ALERT_EVENT_TYPES = new Set([
  'follow', 'sub_t1', 'sub_prime', 'sub_t2', 'sub_t3',
  'resub', 'sub_gift', 'sub_community_gift', 'cheer',
  'raid', 'donation', 'custom',
]);

const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
const connectWs = () => {
  let ws;
  try { ws = new WebSocket(`${proto}//${window.location.host}/ws`); } catch (_) { return; }
  ws.onmessage = (ev) => {
    try {
      const m = JSON.parse(ev.data);
      if (m.type === 'design_update' && m.state) {
        previewLockedDesign = null;
        designState = m.state;
        applyLayoutDesign(currentAlertLayout);
      } else if (m.type === 'theme_change' && m.theme) {
        previewLockedDesign = null;
        syncDesignState();
      } else if (m.isAlert || ALERT_EVENT_TYPES.has(m.type)) {
        previewLockedDesign = null;
        enqueueAlert(m);
      } else if (['video', 'image', 'trigger', 'sound', 'explode_emotes'].includes(m.type)) {
        renderTrigger(m);
      }
    } catch (_) {}
  };
  ws.onclose = () => setTimeout(connectWs, 3000);
};
connectWs();
