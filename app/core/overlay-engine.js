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
    if (this.active) {
      this._attachObservers();
      this.scheduleUpdate();
    } else {
      this.mask.innerHTML = '';
      this.svg.setAttribute('data-cutout-count', '0');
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
  layer.innerHTML = '';

  if (mode === 'none') {
    aperture.setEnabled(false);
    return;
  }

  layer.classList.add('is-active');
  if (mode === 'solid') {
    layer.style.backgroundColor = backdrop.color || '#0B0E14';
  } else if (mode === 'preset') {
    const preset = backdrop.preset || 'studio_slate';
    layer.classList.add(`oss-backdrop-preset-${preset}`);
  } else if (mode === 'image' && backdrop.url) {
    const img = document.createElement('img');
    img.src = backdrop.url;
    img.alt = '';
    layer.appendChild(img);
  } else if (mode === 'video' && backdrop.url) {
    const vid = document.createElement('video');
    vid.src = backdrop.url;
    vid.autoplay = true;
    vid.loop = true;
    vid.muted = true;
    vid.playsInline = true;
    layer.appendChild(vid);
  } else {
    layer.classList.add('oss-backdrop-preset-studio_slate');
  }

  aperture.setEnabled(true);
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

export function mountCountdown(el, totalSeconds = 300) {
  if (!el) return { setSeconds() {}, destroy() {} };
  let remaining = Math.max(0, Number(totalSeconds) || 300);
  const draw = () => {
    const mins = Math.floor(remaining / 60);
    const secs = remaining % 60;
    el.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };
  draw();
  const id = setInterval(() => {
    if (remaining > 0) remaining -= 1;
    draw();
  }, 1000);
  return {
    setSeconds(sec) {
      const next = Math.max(0, Number(sec) || 0);
      if (next !== remaining) {
        remaining = next;
        draw();
      }
    },
    destroy() { clearInterval(id); },
  };
}

export function mountPhraseRotator(el, phrases = [], intervalSeconds = 5) {
  if (!el) return { update() {}, destroy() {} };
  let list = Array.isArray(phrases) && phrases.length ? phrases : [el.textContent || ''];
  let idx = 0;
  let timer = null;
  const start = (sec) => {
    if (timer) clearInterval(timer);
    if (list.length <= 1) {
      if (list[0]) el.textContent = list[0];
      return;
    }
    el.textContent = list[idx % list.length];
    timer = setInterval(() => {
      idx = (idx + 1) % list.length;
      el.textContent = list[idx];
    }, Math.max(2, Number(sec) || 5) * 1000);
  };
  start(intervalSeconds);
  return {
    update(nextList, sec) {
      if (Array.isArray(nextList) && nextList.length) list = nextList;
      idx = 0;
      start(sec);
    },
    destroy() { if (timer) clearInterval(timer); },
  };
}

export async function initScene({ sceneKey, onTexts, onDesign } = {}) {
  const params = new URLSearchParams(window.location.search);
  const isPreview = params.get('preview') === '1' || params.get('preview') === 'true';
  if (isPreview) document.documentElement.dataset.preview = '1';
  if (typeof window.obsstudio !== 'undefined') document.documentElement.classList.add('obs-browser');

  const aperture = new ApertureManager();
  let currentTexts = {};
  let currentBackdrop = null;

  const applyAllTexts = (texts) => {
    currentTexts = texts || {};
    applyDeclarativeTexts(currentTexts);
    if (typeof onTexts === 'function') onTexts(currentTexts);
    aperture.scheduleUpdate();
  };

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

  const lang = params.get('lang');
  const textsUrl = lang ? `/api/overlays/texts?lang=${encodeURIComponent(lang)}` : '/api/overlays/texts';
  try {
    const res = await fetch(textsUrl, { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data?.texts) applyAllTexts(data.texts);
    }
  } catch (_) {}

  // Escucha WebSocket propia para overlay_texts_update (sin colisión con initDesign)
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const connectTextWs = () => {
    let ws;
    try { ws = new WebSocket(`${proto}//${window.location.host}/ws`); } catch (_) { return; }
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'overlay_texts_update') {
          if (lang) {
            fetch(textsUrl, { cache: 'no-store' })
              .then((r) => (r.ok ? r.json() : null))
              .then((d) => { if (d?.texts) applyAllTexts(d.texts); })
              .catch(() => {});
          } else if (msg.texts) {
            applyAllTexts(msg.texts);
          }
        }
      } catch (_) {}
    };
    ws.onclose = () => setTimeout(connectTextWs, 3000);
  };
  connectTextWs();

  mountBrowserHudEditor(() => currentTexts, applyAllTexts);

  window.__OSS_SCENE__ = {
    sceneKey,
    refreshApertures: () => aperture.updateNow(),
    getTexts: () => currentTexts,
  };

  return {
    aperture,
    getTexts: () => currentTexts,
    applyTexts: applyAllTexts,
  };
}
