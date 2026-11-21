import { initDesign } from '/core/oss-runtime.js';

const rootEl = document.documentElement;
const cardEl = document.getElementById('timer-card');
const titleEl = document.getElementById('timer-title');
const badgeEl = document.getElementById('timer-badge');
const digitsEl = document.getElementById('timer-digits');
const subtitleEl = document.getElementById('timer-subtitle');

let cfg = {
  mode: 'countdown',
  title: 'TEMPORIZADOR',
  subtitle: 'MODO FOCUS',
  defaultSeconds: 300,
  focusSeconds: 1500,
  shortBreakSeconds: 300,
  longBreakSeconds: 900,
  digitSize: 64,
  endSound: 'chime',
  customSoundUrl: '',
};

let remaining = 300;
let elapsed = 0;
let running = false;
let pomoPhase = 'focus'; // focus | short | long
let pomoCount = 0;

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function draw() {
  titleEl.textContent = cfg.title || 'TEMPORIZADOR';
  subtitleEl.textContent = cfg.subtitle || '';
  rootEl.style.setProperty('--timer-digit-size', `${Math.max(28, Math.min(160, Number(cfg.digitSize) || 64))}px`);
  if (cfg.mode === 'countup') {
    badgeEl.textContent = running ? 'CRONÓMETRO ●' : 'CRONÓMETRO';
    digitsEl.textContent = formatTime(elapsed);
  } else if (cfg.mode === 'pomodoro') {
    const lbl = pomoPhase === 'focus' ? 'FOCO' : (pomoPhase === 'short' ? 'DESCANSO CORTO' : 'DESCANSO LARGO');
    badgeEl.textContent = `POMODORO · ${lbl}`;
    digitsEl.textContent = formatTime(remaining);
  } else {
    badgeEl.textContent = running ? 'EN MARCHA ●' : 'CUENTA ATRÁS';
    digitsEl.textContent = formatTime(remaining);
  }
}

function playEndSound() {
  if (cfg.customSoundUrl) {
    const a = new Audio(cfg.customSoundUrl);
    a.volume = 0.7;
    a.play().catch(() => {});
    return;
  }
  if (cfg.endSound !== 'none' && window.AudioSynth && typeof window.AudioSynth.play === 'function') {
    try { window.AudioSynth.play(cfg.endSound || 'chime'); } catch (_) {}
  }
}

function applyConfig(raw = {}) {
  const st = raw.styles || {};
  const nextDigitSize = Number(raw.digitSize ?? st.fontSize ?? raw.styleOverrides?.digitSize ?? 64);
  const prevDefault = cfg.defaultSeconds;
  const prevMode = cfg.mode;
  cfg = {
    mode: raw.mode || 'countdown',
    title: raw.title || 'TEMPORIZADOR',
    subtitle: raw.subtitle || '',
    defaultSeconds: Math.max(5, Number(raw.defaultSeconds ?? raw.initialSeconds ?? 300)),
    focusSeconds: Math.max(60, Number(raw.focusSeconds ?? 1500)),
    shortBreakSeconds: Math.max(30, Number(raw.shortBreakSeconds ?? 300)),
    longBreakSeconds: Math.max(60, Number(raw.longBreakSeconds ?? 900)),
    digitSize: Number.isFinite(nextDigitSize) ? nextDigitSize : 64,
    endSound: raw.endSound || raw.alerts?.soundPreset || 'chime',
    customSoundUrl: raw.customSoundUrl || '',
  };
  if (!running && (prevMode !== cfg.mode || prevDefault !== cfg.defaultSeconds)) {
    remaining = cfg.mode === 'pomodoro' ? cfg.focusSeconds : cfg.defaultSeconds;
    elapsed = 0;
  }
  draw();
}

function handleControl(msg) {
  const act = String(msg.action || '').toLowerCase();
  if (act === 'start' || act === 'play' || act === 'resume') {
    if (msg.seconds && !running) remaining = Number(msg.seconds);
    running = true;
  } else if (act === 'pause' || act === 'stop') {
    running = false;
  } else if (act === 'toggle') {
    running = !running;
  } else if (act === 'reset') {
    running = false;
    pomoPhase = 'focus';
    remaining = cfg.mode === 'pomodoro' ? cfg.focusSeconds : Number(msg.seconds || cfg.defaultSeconds);
    elapsed = 0;
  } else if (act === 'add') {
    const delta = Number(msg.seconds ?? 60);
    remaining = Math.max(0, remaining + delta);
  } else if (act === 'sub') {
    const delta = Number(msg.seconds ?? 60);
    remaining = Math.max(0, remaining - delta);
  } else if (act === 'set' && msg.seconds !== undefined) {
    remaining = Math.max(0, Number(msg.seconds));
  }
  draw();
}

setInterval(() => {
  if (!running) return;
  if (cfg.mode === 'countup') {
    elapsed += 1;
    draw();
    return;
  }
  if (remaining > 0) {
    remaining -= 1;
    draw();
    if (remaining === 0) {
      playEndSound();
      if (cfg.mode === 'pomodoro') {
        if (pomoPhase === 'focus') {
          pomoCount += 1;
          pomoPhase = pomoCount % 4 === 0 ? 'long' : 'short';
          remaining = pomoPhase === 'long' ? cfg.longBreakSeconds : cfg.shortBreakSeconds;
        } else {
          pomoPhase = 'focus';
          remaining = cfg.focusSeconds;
        }
        draw();
      } else {
        running = false;
        draw();
      }
    }
  }
}, 1000);

await initDesign({ target: 'widget:timer' });

try {
  const res = await fetch('/api/widgets/timer/config', { cache: 'no-store' });
  if (res.ok) {
    const data = await res.json();
    if (data?.config) applyConfig(data.config);
  }
} catch (_) {}

window.addEventListener('message', (ev) => {
  const m = ev?.data;
  if (!m || m.type !== 'oss:widget-preview' || m.widget !== 'timer') return;
  if (m.config) applyConfig(m.config);
});

const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
const connectWs = () => {
  let ws;
  try { ws = new WebSocket(`${proto}//${window.location.host}/ws`); } catch (_) { return; }
  ws.onmessage = (ev) => {
    try {
      const m = JSON.parse(ev.data);
      if (m.type === 'timer_control') handleControl(m);
      else if (m.type === 'widgets_config_updated' && m.config?.timer) applyConfig(m.config.timer);
    } catch (_) {}
  };
  ws.onclose = () => setTimeout(connectWs, 3000);
};
connectWs();
