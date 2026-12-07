/**
 * OPEN STREAM SUITE v5 — OVERLAY ENGINE UNIFICADO (ES Module)
 * Gestiona para todas las escenas OBS:
 *  - Diseño via /core/oss-runtime.js (`scene:<key>`)
 *  - Textos declarativos `[data-text-key]` + `?lang=` + WS `overlay_texts_update`
 *  - Fondo + Recorte automático SVG `<mask>` para `[data-oss-viewport]` (ApertureManager)
 *  - Editor HUD ligero en navegador normal (oculto en OBS y `?preview=1`)
 */
import { initDesign } from '/core/oss-runtime.js';

function getByPath(obj, path) {
  if (!obj || !path) return undefined;
  const parts = String(path).split('.');
  let cur = obj;
  for (const p of parts) {
    if (cur === null || cur === undefined) return undefined;
    const idx = /^\d+$/.test(p) ? Number(p) : p;
    cur = cur[idx];
  }
  return cur;
}

function setByPath(obj, path, value) {
  const parts = String(path).split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i];
    if (!cur[k] || typeof cur[k] !== 'object') cur[k] = {};
    cur = cur[k];
  }
  cur[parts[parts.length - 1]] = value;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function deepMerge(base, patch) {
  const out = { ...(base && typeof base === 'object' ? base : {}) };
  if (!patch || typeof patch !== 'object') return out;
  for (const [k, v] of Object.entries(patch)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = deepMerge(out[k], v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export class ApertureManager {
  constructor() {
    this.active = false;
    this.rafId = 0;
    this.svg = null;
    this.mask = null;
    this.ro = null;
    this.mo = null;
    this._ensureSvg();
  }

  _ensureSvg() {
    let svg = document.getElementById('oss-aperture-svg');
    if (!svg) {
      svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.id = 'oss-aperture-svg';
      svg.setAttribute('aria-hidden', 'true');
      Object.assign(svg.style, {
        position: 'fixed',
        inset: '0',
        width: '0',
        height: '0',
        pointerEvents: 'none',
      });
      const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
      const mask = document.createElementNS('http://www.w3.org/2000/svg', 'mask');
      mask.id = 'oss-aperture-mask';
      mask.setAttribute('maskUnits', 'userSpaceOnUse');
      defs.appendChild(mask);
      svg.appendChild(defs);
      document.body.appendChild(svg);
    }
    this.svg = svg;
    this.mask = svg.querySelector('#oss-aperture-mask');
  }

  setEnabled(enabled) {
    this.active = Boolean(enabled);
    const layer = document.getElementById('oss-backdrop-layer');
    if (this.active) {
      this._attachObservers();
      this.scheduleUpdate();
    } else {
      this.mask.innerHTML = '';
      this.svg.setAttribute('data-cutout-count', '0');
      if (layer) layer.classList.remove('has-aperture-mask');
    }
  }

  _attachObservers() {
    if (!this.ro && typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.scheduleUpdate());
      this.ro.observe(document.documentElement);
      document.querySelectorAll('[data-oss-viewport]').forEach((el) => this.ro.observe(el));
    }
    if (!this.mo && typeof MutationObserver !== 'undefined') {
      this.mo = new MutationObserver(() => this.scheduleUpdate());
      this.mo.observe(document.body, {
        attributes: true,
        childList: true,
        subtree: true,
        attributeFilter: ['class', 'style', 'data-cams', 'data-shape'],
      });
    }
    if (!this._boundResize) {
      this._boundResize = () => this.scheduleUpdate();
      window.addEventListener('resize', this._boundResize);
    }
  }

  scheduleUpdate() {
    if (!this.active) return;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(() => {
      this.rafId = 0;
      this.updateNow();
    });
  }

  updateNow() {
    this._ensureSvg();
    if (!this.active || !this.mask) return;
    const w = window.innerWidth || 1920;
    const h = window.innerHeight || 1080;
    this.mask.setAttribute('x', '0');
    this.mask.setAttribute('y', '0');
    this.mask.setAttribute('width', String(w));
    this.mask.setAttribute('height', String(h));

    const frag = document.createDocumentFragment();
    const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bgRect.setAttribute('x', '0');
    bgRect.setAttribute('y', '0');
    bgRect.setAttribute('width', String(w));
    bgRect.setAttribute('height', String(h));
    bgRect.setAttribute('fill', 'white');
    frag.appendChild(bgRect);

    let count = 0;
    document.querySelectorAll('[data-oss-viewport]').forEach((vp) => {
      const style = getComputedStyle(vp);
      if (style.display === 'none' || style.visibility === 'hidden') return;
      const host = vp.closest('[data-oss-cam]') || vp;
      if (getComputedStyle(host).display === 'none') return;
      const r = vp.getBoundingClientRect();
      if (r.width <= 2 || r.height <= 2) return;

      const radRaw = parseFloat(style.borderRadius || getComputedStyle(host).borderRadius || '0') || 0;
      const rx = Math.max(0, Math.min(radRaw, r.width / 2, r.height / 2));

      const hole = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      hole.setAttribute('x', r.left.toFixed(1));
      hole.setAttribute('y', r.top.toFixed(1));
      hole.setAttribute('width', r.width.toFixed(1));
      hole.setAttribute('height', r.height.toFixed(1));
      if (rx > 0) {
        hole.setAttribute('rx', rx.toFixed(1));
        hole.setAttribute('ry', rx.toFixed(1));
      }
      hole.setAttribute('fill', 'black');
      frag.appendChild(hole);
      count += 1;
    });

    this.mask.innerHTML = '';
    this.mask.appendChild(frag);
    this.svg.setAttribute('data-cutout-count', String(count));
    const layer = document.getElementById('oss-backdrop-layer');
    if (layer) layer.classList.toggle('has-aperture-mask', this.active && count > 0);
  }
}

function applyBackdrop(backdrop, aperture) {
  let layer = document.getElementById('oss-backdrop-layer');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'oss-backdrop-layer';
    layer.className = 'oss-backdrop-layer';
    layer.setAttribute('aria-hidden', 'true');
    document.body.prepend(layer);
  }

  const mode = (backdrop && backdrop.mode) || 'none';
  layer.className = 'oss-backdrop-layer';
  layer.style.backgroundColor = '';
  layer.style.backgroundImage = '';
  layer.style.removeProperty('--oss-bd-opacity');
  layer.style.removeProperty('--oss-bd-blur');
  layer.style.removeProperty('--oss-bd-dimmer');
  layer.innerHTML = '';

  if (mode === 'none') {
    aperture.setEnabled(false);
    return;
  }

  const opacity = Math.max(0, Math.min(100, Number(backdrop?.opacity ?? 100)));
  const blurPx = Math.max(0, Math.min(40, Number(backdrop?.blur ?? 0)));
  const dimmer = Math.max(0, Math.min(90, Number(backdrop?.dimmer ?? 0)));
  layer.style.setProperty('--oss-bd-opacity', String(opacity));
  layer.style.setProperty('--oss-bd-blur', `${blurPx}px`);
  layer.style.setProperty('--oss-bd-dimmer', String(dimmer));

  layer.classList.add('is-active');
  if (mode === 'solid') {
    const bgDiv = document.createElement('div');
    bgDiv.className = 'oss-backdrop-media';
    bgDiv.style.backgroundColor = backdrop.color || '#0B0E14';
    layer.appendChild(bgDiv);
  } else if (mode === 'gradient') {
    const g = backdrop.gradient || {};
    const from = g.from || '#0F172A';
    const to = g.to || '#1E1B4B';
    const ang = Number.isFinite(Number(g.angle)) ? Number(g.angle) : 135;
    const bgDiv = document.createElement('div');
    bgDiv.className = 'oss-backdrop-media';
    bgDiv.style.background = g.type === 'radial'
      ? `radial-gradient(circle at center, ${from} 0%, ${to} 100%)`
      : `linear-gradient(${ang}deg, ${from} 0%, ${to} 100%)`;
    layer.appendChild(bgDiv);
  } else if (mode === 'preset') {
    const preset = backdrop.preset || 'studio_slate';
    const bgDiv = document.createElement('div');
    bgDiv.className = `oss-backdrop-media oss-backdrop-preset-${preset}`;
    if (blurPx > 0) bgDiv.classList.add('has-blur');
    layer.appendChild(bgDiv);
  } else if (mode === 'image' && backdrop.url) {
    const img = document.createElement('img');
    img.className = 'oss-backdrop-media';
    if (backdrop.fit === 'contain') img.classList.add('is-contain');
    if (blurPx > 0) img.classList.add('has-blur');
    img.src = backdrop.url;
    img.alt = '';
    layer.appendChild(img);
  } else if (mode === 'video' && backdrop.url) {
    const vid = document.createElement('video');
    vid.className = 'oss-backdrop-media';
    if (backdrop.fit === 'contain') vid.classList.add('is-contain');
    if (blurPx > 0) vid.classList.add('has-blur');
    vid.src = backdrop.url;
    vid.autoplay = true;
    vid.loop = true;
    vid.muted = true;
    vid.playsInline = true;
    layer.appendChild(vid);
  } else if (mode === 'image' && !backdrop.url) {
    layer.classList.remove('is-active', 'has-aperture-mask');
    aperture.setEnabled(false);
    return;
  } else if (mode === 'video' && !backdrop.url) {
    layer.classList.remove('is-active', 'has-aperture-mask');
    aperture.setEnabled(false);
    return;
  } else {
    const bgDiv = document.createElement('div');
    bgDiv.className = 'oss-backdrop-media oss-backdrop-preset-studio_slate';
    layer.appendChild(bgDiv);
  }

  if (dimmer > 0) {
    const dim = document.createElement('div');
    dim.className = 'oss-backdrop-dimmer';
    layer.appendChild(dim);
  }

  aperture.setEnabled(true);
  aperture.updateNow();
}

function applyDeclarativeTexts(texts) {
  document.querySelectorAll('[data-text-key]').forEach((el) => {
    const key = el.dataset.textKey;
    const val = getByPath(texts, key);
    if (val !== undefined && val !== null) {
      const prefix = el.dataset.textPrefix || '';
      const suffix = el.dataset.textSuffix || '';
      el.textContent = `${prefix}${val}${suffix}`;
    }
  });
}

function mountBrowserHudEditor(getTexts, onSaved) {
  if (typeof window.obsstudio !== 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  if (params.get('preview') === '1' || params.get('preview') === 'true') return;

  const fab = document.createElement('button');
  fab.type = 'button';
  fab.className = 'oss-hud-fab';
  fab.textContent = '✏️ Textos';
  document.body.appendChild(fab);

  let drawer = null;
  const toggle = () => {
    if (drawer) {
      drawer.remove();
      drawer = null;
      return;
    }
    const keys = [];
    const seen = new Set();
    document.querySelectorAll('[data-text-key]').forEach((el) => {
      const k = el.dataset.textKey;
      if (k && !seen.has(k)) {
        seen.add(k);
        keys.push({ key: k, value: el.textContent || '' });
      }
    });
    if (!keys.length) return;

    drawer = document.createElement('form');
    drawer.className = 'oss-hud-drawer';
    drawer.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong style="font-size:13px;">✏️ Edición rápida de escena</strong>
        <button type="button" data-close-hud style="background:none;border:0;color:#94a3b8;cursor:pointer;font-size:15px;">✕</button>
      </div>
      ${keys.map((k) => `
        <label>
          <span>${escapeHtml(k.key)}</span>
          <input name="${escapeHtml(k.key)}" value="${escapeHtml(k.value)}">
        </label>
      `).join('')}
      <button type="submit" style="padding:8px 12px;border-radius:8px;border:0;background:#57d6c4;color:#0b0f14;font-weight:700;cursor:pointer;">💾 Guardar en OBS</button>
    `;
    drawer.querySelector('[data-close-hud]').addEventListener('click', toggle);
    drawer.addEventListener('submit', async (e) => {
      e.preventDefault();
      const patch = {};
      const fd = new FormData(drawer);
      for (const [k, v] of fd.entries()) {
        setByPath(patch, k, String(v));
      }
      try {
        const tokRes = await fetch('/api/local-token', { cache: 'no-store' });
        const tokData = await tokRes.json().catch(() => ({}));
        const headers = { 'Content-Type': 'application/json' };
        if (tokData?.token) headers['X-Local-Token'] = tokData.token;
        const res = await fetch('/api/overlays/texts', {
          method: 'POST',
          headers,
          body: JSON.stringify({ texts: patch }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.texts && typeof onSaved === 'function') onSaved(data.texts);
          toggle();
        }
      } catch (_) {}
    });
    document.body.appendChild(drawer);
  };
  fab.addEventListener('click', toggle);
}

export function mountCountdown(el, totalSeconds = 300, opts = {}) {
  if (!el) {
    return {
      setSeconds() {}, setDefaultSeconds() {}, applySecondsNow() {}, adjustSeconds() {},
      start() {}, pause() {}, reset() {}, toggle() {},
      isRunning: () => false, hasProgressed: () => false, getRemaining: () => 0, getBaseSeconds: () => 0, destroy() {},
    };
  }
  const onTick = typeof opts.onTick === 'function' ? opts.onTick : null;
  const onComplete = typeof opts.onComplete === 'function' ? opts.onComplete : null;
  let baseSeconds = Math.max(0, Number(totalSeconds) || 300);
  let remaining = baseSeconds;
  let running = opts.autoStart !== false;
  let progressed = false;
  let completed = false;
  const draw = () => {
    const mins = Math.floor(remaining / 60);
    const secs = remaining % 60;
    el.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    if (onTick) onTick(remaining, baseSeconds);
  };
  draw();
  const id = setInterval(() => {
    if (running && remaining > 0) {
      remaining -= 1;
      progressed = true;
      draw();
      if (remaining === 0 && !completed) {
        completed = true;
        if (onComplete) onComplete();
      }
    }
  }, 1000);
  return {
    setDefaultSeconds(sec) {
      const next = Math.max(0, Number(sec) || 0);
      if (next !== baseSeconds) {
        baseSeconds = next;
        if (!running && !progressed) {
          remaining = next;
          completed = false;
          draw();
        }
      }
    },
    setSeconds(sec) {
      this.setDefaultSeconds(sec);
    },
    applySecondsNow(sec, cfg = {}) {
      const next = Math.max(0, Number(sec) || 0);
      baseSeconds = next;
      remaining = next;
      progressed = false;
      completed = false;
      if (typeof cfg.start === 'boolean') running = cfg.start;
      draw();
      if (next === 0 && cfg.triggerComplete === true && !completed) {
        completed = true;
        if (onComplete) onComplete();
      }
    },
    adjustSeconds(delta) {
      const wasPositive = remaining > 0;
      remaining = Math.max(0, remaining + (Number(delta) || 0));
      if (remaining > 0) {
        completed = false;
      } else if (wasPositive && remaining === 0 && !completed) {
        completed = true;
        if (onComplete) onComplete();
      }
      draw();
    },
    start() { running = true; draw(); },
    pause() { running = false; draw(); },
    reset(sec) {
      if (sec !== undefined) baseSeconds = Math.max(0, Number(sec) || 0);
      remaining = baseSeconds;
      progressed = false;
      completed = false;
      draw();
    },
    toggle() { running = !running; draw(); },
    isRunning: () => running,
    hasProgressed: () => progressed,
    getRemaining: () => remaining,
    getBaseSeconds: () => baseSeconds,
    destroy() { clearInterval(id); },
  };
}

export function mountStopwatch(el, opts = {}) {
  const onTick = typeof opts.onTick === 'function' ? opts.onTick : null;
  const fmt = (ms) => {
    const totalTenths = Math.max(0, Math.floor(ms / 100));
    const tenths = totalTenths % 10;
    const totalSecs = Math.floor(totalTenths / 10);
    const secs = totalSecs % 60;
    const totalMins = Math.floor(totalSecs / 60);
    const mins = totalMins % 60;
    const hrs = Math.floor(totalMins / 60);
    if (hrs > 0) {
      return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
  };
  let elapsedMs = 0;
  let running = false;
  let lastTick = 0;
  const draw = () => {
    if (el) el.textContent = fmt(elapsedMs);
    if (onTick) onTick(elapsedMs);
  };
  draw();
  const id = setInterval(() => {
    if (!running) return;
    const now = Date.now();
    elapsedMs += Math.max(0, now - lastTick);
    lastTick = now;
    draw();
  }, 100);
  return {
    start() {
      if (!running) {
        running = true;
        lastTick = Date.now();
      }
      draw();
    },
    pause() {
      if (running) {
        elapsedMs += Math.max(0, Date.now() - lastTick);
        running = false;
      }
      draw();
    },
    reset() {
      running = false;
      elapsedMs = 0;
      draw();
    },
    setElapsedMs(ms) {
      elapsedMs = Math.max(0, Number(ms) || 0);
      if (running) lastTick = Date.now();
      draw();
    },
    getElapsedMs: () => elapsedMs + (running ? Math.max(0, Date.now() - lastTick) : 0),
    getFormatted: () => fmt(elapsedMs + (running ? Math.max(0, Date.now() - lastTick) : 0)),
    hasStarted: () => running || elapsedMs > 0,
    isRunning: () => running,
    destroy() { clearInterval(id); },
  };
}

export function mountPhraseRotator(el, phrases = [], intervalSeconds = 5) {
  if (!el) return { update() {}, destroy() {} };
  let list = Array.isArray(phrases) ? phrases.map((s) => String(s ?? '')).filter(Boolean) : [];
  let curSec = Math.max(2, Number(intervalSeconds) || 5);
  let idx = 0;
  let timer = null;
  const setFadeText = (txt) => {
    if (el.textContent === txt) return;
    el.style.opacity = '0.35';
    setTimeout(() => {
      el.textContent = txt;
      el.style.opacity = '';
    }, 120);
  };
  const start = (sec) => {
    if (timer) { clearInterval(timer); timer = null; }
    if (!list.length) {
      el.textContent = '';
      return;
    }
    if (list.length === 1) {
      el.textContent = list[0];
      return;
    }
    el.textContent = list[idx % list.length];
    timer = setInterval(() => {
      idx = (idx + 1) % list.length;
      setFadeText(list[idx]);
    }, Math.max(2, Number(sec) || 5) * 1000);
  };
  start(curSec);
  return {
    update(nextList, sec) {
      const cleanNext = Array.isArray(nextList) ? nextList.map((s) => String(s ?? '')).filter(Boolean) : [];
      const nextSec = Math.max(2, Number(sec) || curSec);
      const sameList = cleanNext.length === list.length && cleanNext.every((v, i) => v === list[i]);
      if (sameList && nextSec === curSec) return;
      list = cleanNext;
      curSec = nextSec;
      if (!list.length) {
        if (timer) { clearInterval(timer); timer = null; }
        el.textContent = '';
        return;
      }
      idx = idx % list.length;
      start(curSec);
    },
    destroy() { if (timer) clearInterval(timer); },
  };
}

export async function initScene({ sceneKey, onTexts, onDesign, onControl, controls = [] } = {}) {
  const params = new URLSearchParams(window.location.search);
  const isPreview = params.get('preview') === '1' || params.get('preview') === 'true';
  if (isPreview) document.documentElement.dataset.preview = '1';
  if (typeof window.obsstudio !== 'undefined') document.documentElement.classList.add('obs-browser');
  const langParam = params.get('lang');
  if (langParam) document.documentElement.lang = langParam;

  const aperture = new ApertureManager();
  let currentTexts = {};
  let previewTextsPatch = null;
  let currentBackdrop = null;

  const isObsClient = typeof window.obsstudio !== 'undefined';
  let obsVisible = document.visibilityState !== 'hidden';
  let obsActive = obsVisible;
  let obsControlLevel = null;
  let obsScenes = [];
  let autoSwitchTimer = null;
  let activeTextWs = null;

  const cancelObsSceneSwitch = () => {
    if (autoSwitchTimer) {
      clearTimeout(autoSwitchTimer);
      autoSwitchTimer = null;
    }
  };

  const switchObsScene = (sceneName, { force = false } = {}) => {
    const target = String(sceneName || '').trim();
    if (!target || isPreview) return false;
    if (typeof window.obsstudio?.setCurrentScene !== 'function') return false;
    if (!force && !obsActive) return false;
    try {
      window.obsstudio.setCurrentScene(target);
      return true;
    } catch (_) {
      return false;
    }
  };

  const scheduleObsSceneSwitch = ({ enabled, targetScene, delaySeconds = 2 } = {}) => {
    cancelObsSceneSwitch();
    const target = String(targetScene || '').trim();
    if (!enabled || !target || isPreview || !isObsClient || !obsActive) return false;
    const delayMs = Math.max(0, Math.min(30, Number(delaySeconds) || 0)) * 1000;
    if (delayMs === 0) {
      return switchObsScene(target);
    }
    autoSwitchTimer = setTimeout(() => {
      autoSwitchTimer = null;
      switchObsScene(target);
    }, delayMs);
    return true;
  };

  const sendPresence = () => {
    if (isPreview || !sceneKey) return;
    if (!activeTextWs || activeTextWs.readyState !== WebSocket.OPEN) return;
    try {
      const payload = {
        type: 'client_presence',
        sceneKey,
        path: window.location.pathname,
        source: isObsClient ? 'obs' : 'browser',
        active: Boolean(obsActive),
        visible: Boolean(obsVisible),
      };
      if (isObsClient && typeof obsControlLevel === 'number') {
        payload.controlLevel = obsControlLevel;
      }
      if (isObsClient && obsScenes.length) {
        payload.obsScenes = obsScenes;
      }
      activeTextWs.send(JSON.stringify(payload));
    } catch (_) {}
  };

  const refreshObsCapabilities = () => {
    if (isPreview || !isObsClient) return;
    try {
      if (typeof window.obsstudio?.getControlLevel === 'function') {
        window.obsstudio.getControlLevel((lvl) => {
          const parsed = Number(lvl);
          obsControlLevel = Number.isFinite(parsed) ? parsed : null;
          sendPresence();
        });
      }
      if (typeof window.obsstudio?.getScenes === 'function') {
        window.obsstudio.getScenes((scenes) => {
          if (Array.isArray(scenes)) {
            obsScenes = scenes.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 100);
            sendPresence();
          }
        });
      }
    } catch (_) {}
  };

  const applyAllTexts = (texts, meta = { isPreview: false, changedSections: null }) => {
    currentTexts = texts || {};
    if (currentTexts.performance && typeof currentTexts.performance.enableAnimations === 'boolean') {
      document.documentElement.classList.toggle('no-animations', !currentTexts.performance.enableAnimations);
    }
    applyDeclarativeTexts(currentTexts);
    if (typeof onTexts === 'function') onTexts(currentTexts, meta);
    aperture.scheduleUpdate();
  };

  const seenControlIds = [];
  const dispatchControl = (action, rawParams) => {
    if (!action) return;
    const cid = rawParams && rawParams._cid ? String(rawParams._cid) : '';
    if (cid) {
      if (seenControlIds.includes(cid)) return;
      seenControlIds.push(cid);
      if (seenControlIds.length > 64) seenControlIds.shift();
    }
    const cleanParams = rawParams && typeof rawParams === 'object' ? { ...rawParams } : {};
    if ('_cid' in cleanParams) delete cleanParams._cid;
    if (action === 'switch_obs_scene') {
      switchObsScene(cleanParams.sceneName, { force: Boolean(cleanParams.force) });
      return;
    }
    if (typeof onControl !== 'function') return;
    onControl(action, cleanParams);
  };

  // Escuchar preview de textos/cámaras, descubrimiento de campos y comandos en vivo
  window.addEventListener('message', (ev) => {
    const msg = ev && ev.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'oss:preview-texts' && msg.texts && typeof msg.texts === 'object') {
      previewTextsPatch = previewTextsPatch ? deepMerge(previewTextsPatch, msg.texts) : deepMerge({}, msg.texts);
      applyAllTexts(deepMerge(currentTexts, previewTextsPatch), {
        isPreview: true,
        changedSections: Object.keys(msg.texts),
      });
    } else if (msg.type === 'oss:scene-control' && msg.action) {
      if (!msg.sceneKey || msg.sceneKey === sceneKey || msg.sceneKey === '*') {
        dispatchControl(msg.action, msg.params || {});
      }
    } else if (msg.type === 'oss:get-fields') {
      const seen = new Set();
      const fields = [];
      document.querySelectorAll('[data-text-key]').forEach((el) => {
        const key = el.dataset.textKey;
        if (key && !seen.has(key)) {
          seen.add(key);
          fields.push({
            key,
            label: el.dataset.textLabel ? String(el.dataset.textLabel).slice(0, 80) : '',
            value: el.textContent || '',
          });
        }
      });
      const safeControls = Array.isArray(controls)
        ? controls
          .filter((c) => c && typeof c.action === 'string' && c.action.trim() !== '')
          .slice(0, 24)
          .map((c) => ({
            action: String(c.action).trim().slice(0, 64),
            label: String(c.label || c.action).trim().slice(0, 64),
            icon: String(c.icon || '⚡').trim().slice(0, 8),
            confirmLabel: c.confirmLabel ? String(c.confirmLabel).trim().slice(0, 64) : '',
          }))
        : [];
      try {
        ev.source?.postMessage({ type: 'oss:scene-fields', sceneKey, fields, controls: safeControls }, ev.origin || '*');
      } catch (_) {}
    }
  });

  await initDesign({
    target: sceneKey ? `scene:${sceneKey}` : 'global',
    connectWs: true,
    onUpdate: (eff) => {
      if (eff && eff.backdrop !== undefined) {
        currentBackdrop = eff.backdrop;
        applyBackdrop(currentBackdrop, aperture);
      }
      if (typeof onDesign === 'function') onDesign(eff);
      setTimeout(() => aperture.scheduleUpdate(), 450);
    },
  });

  const textsUrl = langParam ? `/api/overlays/texts?lang=${encodeURIComponent(langParam)}` : '/api/overlays/texts';
  try {
    const res = await fetch(textsUrl, { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data?.texts) {
        applyAllTexts(
          previewTextsPatch ? deepMerge(data.texts, previewTextsPatch) : data.texts,
          { isPreview: false, changedSections: null },
        );
      }
    }
  } catch (_) {}

  // Escucha WebSocket propia para overlay_texts_update, scene_control y presencia OBS en tiempo real
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';

  if (!isPreview && sceneKey) {
    window.addEventListener('obsSourceActiveChanged', (ev) => {
      obsActive = Boolean(ev?.detail?.active);
      if (obsActive) obsVisible = true;
      else cancelObsSceneSwitch();
      sendPresence();
    });
    window.addEventListener('obsSourceVisibleChanged', (ev) => {
      obsVisible = Boolean(ev?.detail?.visible);
      if (!obsVisible) {
        obsActive = false;
        cancelObsSceneSwitch();
      }
      sendPresence();
    });
    document.addEventListener('visibilitychange', () => {
      const vis = document.visibilityState !== 'hidden';
      obsVisible = vis;
      if (!isObsClient) obsActive = vis;
      else if (!vis) {
        obsActive = false;
        cancelObsSceneSwitch();
      }
      sendPresence();
    });
    try {
      if (isObsClient && typeof window.obsstudio?.getStatus === 'function') {
        window.obsstudio.getStatus((status) => {
          if (status && typeof status === 'object') {
            if (typeof status.showing === 'boolean') obsVisible = status.showing;
            if (typeof status.active === 'boolean') obsActive = status.active;
            sendPresence();
          }
        });
      }
    } catch (_) {}
    refreshObsCapabilities();
  }

  let hasTextWsConnectedOnce = false;
  const connectTextWs = () => {
    let ws;
    try { ws = new WebSocket(`${proto}//${window.location.host}/ws`); } catch (_) { return; }
    activeTextWs = ws;
    ws.onopen = () => {
      sendPresence();
      if (hasTextWsConnectedOnce) {
        fetch(textsUrl, { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (d?.texts) {
              applyAllTexts(
                previewTextsPatch ? deepMerge(d.texts, previewTextsPatch) : d.texts,
                { isPreview: false, changedSections: null },
              );
            }
          })
          .catch(() => {});
      }
      hasTextWsConnectedOnce = true;
    };
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'overlay_texts_update') {
          previewTextsPatch = null;
          const changedSections = Array.isArray(msg.changedSections) ? msg.changedSections : null;
          if (langParam) {
            fetch(textsUrl, { cache: 'no-store' })
              .then((r) => (r.ok ? r.json() : null))
              .then((d) => { if (d?.texts) applyAllTexts(d.texts, { isPreview: false, changedSections }); })
              .catch(() => {});
          } else if (msg.texts) {
            applyAllTexts(msg.texts, { isPreview: false, changedSections });
          }
        } else if (msg.type === 'scene_control' && msg.action) {
          if (!msg.sceneKey || msg.sceneKey === sceneKey || msg.sceneKey === '*') {
            dispatchControl(msg.action, msg.params || {});
          }
        } else if (msg.type === 'request_presence') {
          refreshObsCapabilities();
          sendPresence();
        }
      } catch (_) {}
    };
    ws.onclose = () => {
      if (activeTextWs === ws) activeTextWs = null;
      setTimeout(connectTextWs, 3000);
    };
  };
  connectTextWs();

  mountBrowserHudEditor(() => currentTexts, applyAllTexts);

  window.__OSS_SCENE__ = {
    sceneKey,
    refreshApertures: () => aperture.updateNow(),
    getTexts: () => currentTexts,
    control: (action, p = {}) => dispatchControl(action, p),
    switchObsScene,
    scheduleObsSceneSwitch,
    cancelObsSceneSwitch,
    getObsCapabilities: () => ({
      isObs: isObsClient,
      active: obsActive,
      controlLevel: obsControlLevel,
      scenes: [...obsScenes],
    }),
  };

  return {
    aperture,
    getTexts: () => currentTexts,
    applyTexts: applyAllTexts,
    control: (action, p = {}) => dispatchControl(action, p),
    switchObsScene,
    scheduleObsSceneSwitch,
    cancelObsSceneSwitch,
    getObsCapabilities: () => ({
      isObs: isObsClient,
      active: obsActive,
      controlLevel: obsControlLevel,
      scenes: [...obsScenes],
    }),
  };
}
