/**
 * OPEN STREAM SUITE v5 — Controles Dedicados, Editores Dinámicos y Live-Safety (app/ui/scene-controls.js)
 * Separa estrictamente "⚡ Controles en Directo (OBS)" (con confirmación rápida en 2 clics para acciones
 * destructivas) de "📝 Configuración y Textos (Borrador)" (editar jamás reinicia relojes ni borra splits).
 */
import { OverlayTextsAPI, esc, showToast } from './api-client.js';
import { getObsPresence } from './obs-presence.js';

export function detectSceneFamily(scene) {
  if (!scene) return 'custom';
  const explicit = String(scene.family || '').trim().toLowerCase();
  if (explicit && Object.prototype.hasOwnProperty.call(FAMILY_META, explicit)) {
    return explicit;
  }
  const k = String(scene.key || '').toLowerCase();
  const p = String(scene.path || '').toLowerCase();
  if (k.includes('podcast') || p.includes('podcast_talk')) return 'podcast';
  if (k.includes('pomodoro') || p.includes('pomodoro')) return 'pomodoro';
  if (k.includes('speedrun') || p.includes('speedrun')) return 'speedrun';
  if (k.startsWith('maker') || p.includes('/maker/')) return 'maker';
  if (k.startsWith('print') || p.includes('/print/')) return 'print';
  if (k === 'cozy_art' || p.includes('art_dual_cam')) return 'art';
  if (k.includes('starting') || p.includes('starting-soon')) return 'starting';
  if (k.includes('brb') || k === 'berightback' || p.includes('be-right-back') || p.includes('coffee-break')) return 'brb';
  if (k.includes('ending') || p.includes('/ending')) return 'ending';
  if (k === 'chill' || k.includes('chat') || k === 'cozy_cafe' || p.includes('just_chatting') || p.includes('cafe_chat')) return 'chat';
  if (k === 'game' || k.includes('gameplay') || p.includes('gameplay_hud')) return 'gameplay';
  if (k.includes('desktop') || p.includes('desktop_share')) return 'desktop';
  if (k.includes('victory') || p.includes('victory_clutch')) return 'victory';
  return 'custom';
}

const FAMILY_META = {
  podcast: { title: '🎙️ Controles de Podcast / Entrevista', badge: '1-8 CÁMARAS' },
  pomodoro: { title: '⏱️ Controles de Estudio Pomodoro', badge: 'LIVE-SAFE' },
  speedrun: { title: '🏁 Controles de Speedrun & Splits', badge: 'CRONO + SPLITS' },
  maker: { title: '🛠️ Controles de Taller Maker', badge: 'FASES DINÁMICAS' },
  print: { title: '🖨️ Controles de Corte / Impresión', badge: 'TELEMETRÍA + FASES' },
  art: { title: '🎨 Controles de Estudio de Arte', badge: 'OBRA Y FASES' },
  starting: { title: '🌅 Controles de Starting Soon', badge: 'RELOJ + AGENDA' },
  brb: { title: '☕ Controles de Pausa / BRB', badge: 'PAUSA + FRASES' },
  ending: { title: '🌙 Controles de Fin de Stream', badge: 'CRÉDITOS + REDES' },
  chat: { title: '💬 Controles de Charla & Chat', badge: 'CHAT + TEMA' },
  gameplay: { title: '🎮 Controles de Gameplay HUD', badge: 'PIP + STATS' },
  desktop: { title: '🖥️ Controles de Escritorio Compartido', badge: 'PIP / SIDEBAR' },
  victory: { title: '🏆 Controles de Pantalla Victoria', badge: 'CLUTCH + KPIS' },
  custom: { title: '🧩 Controles de Escena Personalizada', badge: 'AUTODETECCIÓN' },
};

const DEFAULT_SPLITS = [
  { name: '1. Prólogo / Intro', time: '04:12' },
  { name: '2. Sector Central', time: '16:40' },
  { name: '3. Jefes Finales', time: '34:05' },
  { name: '4. Meta Final', time: '42:18' },
];

function getByPath(obj, dotPath) {
  let cur = obj;
  for (const part of String(dotPath || '').split('.')) {
    if (!cur || typeof cur !== 'object') return undefined;
    cur = cur[part];
  }
  return cur;
}

function setByPath(obj, dotPath, value) {
  const parts = String(dotPath || '').split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i];
    if (!cur[k] || typeof cur[k] !== 'object' || Array.isArray(cur[k])) cur[k] = {};
    cur = cur[k];
  }
  cur[parts[parts.length - 1]] = value;
}

function armTwoStepButton(btn, confirmLabel, onConfirmed) {
  if (!btn) return;
  let timer = null;
  const origHtml = btn.innerHTML;
  const origDanger = btn.classList.contains('oss-btn-danger');
  const disarm = () => {
    clearTimeout(timer);
    btn.dataset.armed = '';
    btn.innerHTML = origHtml;
    if (!origDanger) btn.classList.remove('oss-btn-danger');
  };
  btn.addEventListener('click', () => {
    if (btn.dataset.armed === '1') {
      disarm();
      onConfirmed();
      return;
    }
    btn.dataset.armed = '1';
    btn.innerHTML = esc(confirmLabel);
    btn.classList.add('oss-btn-danger');
    clearTimeout(timer);
    timer = setTimeout(() => { if (btn.isConnected) disarm(); }, 3500);
  });
}

function sanitizeVdoRoom(raw) {
  return String(raw || '').trim().replace(/[^A-Za-z0-9_-]/g, '');
}

function speakerShortLabel(spk, idx) {
  const clean = String(spk?.name || '').trim();
  if (spk?.isHost || idx === 0) {
    if (!clean || /^host(\s*\/\/.*)?$/i.test(clean) || /^c[aá]mara principal$/i.test(clean)) return 'Host';
    return clean.slice(0, 14);
  }
  if (!clean) return `Inv.${idx}`;
  return clean.slice(0, 14);
}

function speakerVdoLabel(spk, idx) {
  const clean = String(spk?.name || '').trim();
  if (spk?.isHost || idx === 0) {
    if (!clean || /^host$/i.test(clean)) return 'Host (#1)';
    return `Host · ${clean}`;
  }
  return `#${idx + 1} · ${clean || `Invitado ${idx}`}`;
}

function buildVdoUrls(vdoCfg = {}, slotIdx = 0, label = '') {
  const room = sanitizeVdoRoom(vdoCfg.room);
  if (!room) return { room: '', directorUrl: '', pushUrl: '', viewUrl: '', roomInviteUrl: '' };
  const pass = vdoCfg.password ? `&password=${encodeURIComponent(String(vdoCfg.password))}` : '';
  const qParam = vdoCfg.quality === '720p' ? '&quality=1' : '&quality=2';
  const proParam = vdoCfg.proAudio ? '&proaudio=1' : '';
  const streamId = slotIdx === 0 ? 'host' : `guest${slotIdx}`;
  const lblParam = label ? `&label=${encodeURIComponent(String(label).slice(0, 40))}` : '';
  return {
    room,
    directorUrl: `https://vdo.ninja/?director=${encodeURIComponent(room)}${pass}`,
    roomInviteUrl: `https://vdo.ninja/?room=${encodeURIComponent(room)}${pass}${qParam}${proParam}`,
    pushUrl: `https://vdo.ninja/?room=${encodeURIComponent(room)}&push=${streamId}${lblParam}${pass}${qParam}${proParam}`,
    viewUrl: `https://vdo.ninja/?room=${encodeURIComponent(room)}&view=${streamId}&cleanoutput=1&autostart=1&transparent=1${pass}${qParam}${proParam}`,
  };
}

async function copyTextWithButtonFeedback(btn, text, toastMsg) {
  if (!text) return;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    if (btn) {
      const prev = btn.textContent;
      btn.textContent = '✓ Copiado';
      setTimeout(() => { if (btn.isConnected) btn.textContent = prev; }, 1600);
    }
    if (toastMsg) showToast(toastMsg);
  } catch (_) {
    showToast('No se pudo copiar automáticamente; revisa permisos del portapapeles', 'error');
  }
}

function stepFirstInteger(raw, delta) {
  const str = String(raw ?? '').trim();
  const match = str.match(/-?\d+/);
  if (!match) return String(Math.max(0, delta));
  const cur = parseInt(match[0], 10);
  const next = Math.max(0, cur + delta);
  return str.slice(0, match.index) + String(next) + str.slice(match.index + match[0].length);
}

function renderPipSelector(prefix, corner = 'br', showCam = true, size = 'md') {
  const corners = [
    { id: 'tl', label: '↖ Arriba Izq' },
    { id: 'tr', label: '↗ Arriba Der' },
    { id: 'bl', label: '↙ Abajo Izq' },
    { id: 'br', label: '↘ Abajo Der' },
  ];
  const sizes = [
    { id: 'sm', label: 'S' },
    { id: 'md', label: 'M' },
    { id: 'lg', label: 'L' },
  ];
  const safeSize = ['sm', 'md', 'lg'].includes(size) ? size : 'md';
  return `
    <div class="oss-field">
      <label class="oss-label">Posición y Tamaño Webcam Flotante (PiP) en vivo</label>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
        ${corners.map((c) => `
          <button type="button" class="oss-btn oss-btn-sm ${showCam && corner === c.id ? 'oss-btn-primary' : ''}" data-pip-corner="${esc(c.id)}" data-pip-prefix="${esc(prefix)}">${c.label}</button>
        `).join('')}
        <span style="display:inline-flex;gap:4px;align-items:center;margin-left:4px;">
          ${sizes.map((sz) => `
            <button type="button" class="oss-btn oss-btn-sm ${showCam && safeSize === sz.id ? 'oss-btn-primary' : ''}" data-pip-size="${esc(sz.id)}" data-pip-prefix="${esc(prefix)}" title="Tamaño PiP ${sz.label}">${sz.label}</button>
          `).join('')}
        </span>
        <button type="button" class="oss-btn oss-btn-sm ${!showCam ? 'oss-btn-primary' : ''}" data-pip-toggle="${esc(prefix)}">${showCam ? '🙈 Ocultar PiP' : '👁️ Mostrar PiP'}</button>
      </div>
      <input type="hidden" name="${esc(prefix)}.camCorner" value="${esc(corner)}">
      <input type="hidden" name="${esc(prefix)}.camSize" value="${esc(safeSize)}">
      <input type="hidden" name="${esc(prefix)}.showCam" value="${showCam ? 'true' : 'false'}">
    </div>
  `;
}

export function mountSceneControls(container, opts = {}) {
  const {
    scene = null,
    overlayTexts = {},
    getPreviewIframe = () => null,
    onTextsUpdated = null,
  } = opts;

  if (!container) return { destroy() {}, refresh() {} };
  if (!scene) {
    container.innerHTML = `
      <div class="oss-card">
        <div class="oss-card-title"><span>🧪 Controles de Escena</span></div>
        <p style="font-size:12px;color:var(--ui-text-dim);margin:0;">Elige arriba una escena real (Podcast, Pomodoro, Speedrun, Taller Maker, Starting Soon...) para manejar sus controles en vivo.</p>
      </div>
    `;
    return { destroy() {}, refresh() {} };
  }

  let destroyed = false;
  let curTexts = JSON.parse(JSON.stringify(overlayTexts || {}));
  let customDiscoveredFields = [];
  let customDiscoveredControls = [];
  let previewDebounceTimer = null;
  let dirty = false;

  const family = detectSceneFamily(scene);
  const meta = FAMILY_META[family] || FAMILY_META.custom;
  const skey = String(scene.key || '');
  const getIframe = () => (typeof getPreviewIframe === 'function' ? getPreviewIframe() : getPreviewIframe);

  // Estado local de listas dinámicas (se sincroniza al guardar)
  const listDrafts = {
    speakers: [],
    phases: [],
    splits: [],
    tasks: [],
    stats: [],
    agenda: [],
    phrases: [],
    credits: [],
  };

  const syncListDraftsFromCurTexts = () => {
    const cl = curTexts.chill || {};
    const oss = curTexts.oss || {};
    const mk = curTexts.maker || {};
    const pr = curTexts.print || {};
    const art = curTexts.art || {};
    const sp = curTexts.speedrun || {};
    const pm = curTexts.pomodoro || {};
    const gm = curTexts.game || {};
    const vic = curTexts.victory || {};
    const st = curTexts.startingSoon || {};
    const brb = curTexts.beRightBack || {};
    const ed = curTexts.ending || {};

    const guests = Array.isArray(cl.guestNameplates) ? cl.guestNameplates : [];
    const roles = Array.isArray(cl.guestRoles) ? cl.guestRoles : [];
    const states = Array.isArray(cl.speakerStates) ? cl.speakerStates : [];
    const camCount = Math.max(1, Math.min(8, Number(cl.podcastCameras || 2)));
    const slotCount = Math.max(8, guests.length + 1, camCount);
    listDrafts.speakers = [
      {
        name: oss.mainCamLabel || 'HOST // PRESENTADOR',
        role: 'HOST',
        state: states[0] || 'normal',
        isHost: true,
      },
      ...Array.from({ length: slotCount - 1 }, (_, i) => ({
        name: guests[i] ?? `INVITADO ${i + 1}`,
        role: roles[i] ?? '',
        state: states[i + 1] || 'normal',
        isHost: false,
      })),
    ];

    if (family === 'maker') {
      listDrafts.phases = Array.isArray(mk.phases) && mk.phases.length ? [...mk.phases] : ['01 PLAN', '02 MONTAJE', '03 SOFTWARE', '04 PRUEBAS'];
    } else if (family === 'print') {
      listDrafts.phases = Array.isArray(pr.phases) && pr.phases.length ? [...pr.phases] : ['01 DISEÑO', '02 CORTE', '03 PELADO', '04 APLICACIÓN'];
    } else if (family === 'art') {
      listDrafts.phases = Array.isArray(art.phases) && art.phases.length ? [...art.phases] : ['BOCETO', 'LINEART', 'COLOR', 'SOMBRAS', 'DETALLES'];
    }

    listDrafts.splits = (Array.isArray(sp.splits) && sp.splits.length ? sp.splits : DEFAULT_SPLITS)
      .map((s) => ({ name: String(s?.name || ''), time: String(s?.time || '') }));

    listDrafts.tasks = (Array.isArray(pm.tasks) ? pm.tasks : [])
      .map((t) => ({ text: String(t?.text || ''), done: Boolean(t?.done) }));

    const statSource = (family === 'victory' || skey === 'gamer_ending') ? vic.stats : gm.stats;
    listDrafts.stats = (Array.isArray(statSource) ? statSource : [])
      .map((x) => ({ label: String(x?.label || ''), value: String(x?.value || '') }));

    listDrafts.agenda = Array.isArray(st.agendaItems) ? st.agendaItems.map(String) : [];
    listDrafts.phrases = Array.isArray(brb.statusPhrases) ? brb.statusPhrases.map(String) : [];
    listDrafts.credits = Array.isArray(ed.credits) ? ed.credits.map(String) : [];
  };
  syncListDraftsFromCurTexts();

  const sendPreview = (patch) => {
    const iframe = getIframe();
    if (!iframe || !iframe.contentWindow || !patch) return;
    try {
      iframe.contentWindow.postMessage({ type: 'oss:preview-texts', texts: patch }, window.location.origin);
    } catch (_) {}
  };

  const sendControl = (action, params = {}) => {
    const cid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const payloadParams = { ...(params || {}), _cid: cid };
    const iframe = getIframe();
    if (iframe && iframe.contentWindow) {
      try {
        iframe.contentWindow.postMessage({ type: 'oss:scene-control', sceneKey: skey, action, params: payloadParams }, window.location.origin);
      } catch (_) {}
    }
    OverlayTextsAPI.control(skey, action, payloadParams).catch(() => {});
  };

  const persistPatch = async (patch, toastMsg = '✓ Cambios guardados en OBS') => {
    try {
      const res = await OverlayTextsAPI.save(patch);
      if (res?.texts) curTexts = res.texts;
      dirty = false;
      const dBadge = container.querySelector('#oss-sc-dirty-badge');
      if (dBadge) dBadge.hidden = true;
      sendPreview(patch);
      if (typeof onTextsUpdated === 'function') onTextsUpdated(curTexts);
      if (toastMsg) showToast(toastMsg);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const markDirty = () => {
    dirty = true;
    const dBadge = container.querySelector('#oss-sc-dirty-badge');
    if (dBadge) dBadge.hidden = false;
  };

  // Descubrir campos y controles declarativos dinámicamente para escenas personalizadas / terceros
  const onFieldReply = (ev) => {
    const m = ev?.data;
    if (destroyed || !m || m.type !== 'oss:scene-fields' || (m.sceneKey && m.sceneKey !== skey)) return;
    const keys = Array.isArray(m.fields) ? m.fields : [];
    const ctrls = Array.isArray(m.controls) ? m.controls : [];
    if (family === 'custom' && (keys.length || ctrls.length)) {
      const prevStr = JSON.stringify({
        f: customDiscoveredFields.map((f) => [f.key, f.label || '']),
        c: customDiscoveredControls.map((c) => c.action),
      });
      const nextStr = JSON.stringify({
        f: keys.map((f) => [f.key, f.label || '']),
        c: ctrls.map((c) => c.action),
      });
      if (prevStr !== nextStr) {
        customDiscoveredFields = keys;
        customDiscoveredControls = ctrls;
        render();
      }
    }
  };
  window.addEventListener('message', onFieldReply);
  const queryCustomFields = () => {
    if (family !== 'custom') return;
    const iframe = getIframe();
    if (iframe?.contentWindow) {
      try { iframe.contentWindow.postMessage({ type: 'oss:get-fields' }, window.location.origin); } catch (_) {}
    }
  };

  const renderSocialsFields = () => {
    const soc = curTexts.channel?.socials || {};
    return `
      <details style="border:1px solid var(--ui-border);border-radius:8px;padding:8px 10px;">
        <summary style="cursor:pointer;font-size:12px;font-weight:700;">🌐 Redes sociales del canal (opcional)</summary>
        <div style="margin-top:10px;display:flex;flex-direction:column;gap:8px;">
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer;">
            <input type="checkbox" name="channel.socials.visible"${soc.visible !== false ? ' checked' : ''}>
            Mostrar chips de redes sociales en las pantallas
          </label>
          <div class="oss-grid-2">
            <div class="oss-field"><label class="oss-label">Twitch</label><input class="oss-input oss-input-sm" name="channel.socials.twitch" value="${esc(soc.twitch || '')}"></div>
            <div class="oss-field"><label class="oss-label">YouTube</label><input class="oss-input oss-input-sm" name="channel.socials.youtube" value="${esc(soc.youtube || '')}"></div>
            <div class="oss-field"><label class="oss-label">X / Twitter</label><input class="oss-input oss-input-sm" name="channel.socials.twitter" value="${esc(soc.twitter || '')}"></div>
            <div class="oss-field"><label class="oss-label">Instagram</label><input class="oss-input oss-input-sm" name="channel.socials.instagram" value="${esc(soc.instagram || '')}"></div>
            <div class="oss-field" style="grid-column:1/-1;"><label class="oss-label">GitHub</label><input class="oss-input oss-input-sm" name="channel.socials.github" value="${esc(soc.github || '')}"></div>
          </div>
        </div>
      </details>
    `;
  };

  const renderChannelHeaderFields = () => {
    const ch = curTexts.channel || {};
    return `
      <details style="border:1px solid var(--ui-border);border-radius:8px;padding:8px 10px;">
        <summary style="cursor:pointer;font-size:12px;font-weight:700;">📺 Cabecera y Canal (Nombre, Tagline, Estado Live)</summary>
        <div class="oss-grid-2" style="margin-top:10px;">
          <div class="oss-field"><label class="oss-label">Nombre del Canal</label><input class="oss-input oss-input-sm" name="channel.name" value="${esc(ch.name || 'ANDORINA')}"></div>
          <div class="oss-field"><label class="oss-label">Indicador En Directo</label><input class="oss-input oss-input-sm" name="channel.liveText" value="${esc(ch.liveText || 'EN DIRECTO')}"></div>
          <div class="oss-field" style="grid-column:1/-1;"><label class="oss-label">Tagline del Canal</label><input class="oss-input oss-input-sm" name="channel.tagline" value="${esc(ch.tagline || '')}"></div>
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer;">
            <input type="checkbox" name="channel.visible"${ch.visible !== false ? ' checked' : ''}>
            Mostrar marca / nombre del canal
          </label>
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer;">
            <input type="checkbox" name="channel.showLiveIndicator"${ch.showLiveIndicator !== false ? ' checked' : ''}>
            Mostrar badge En Directo
          </label>
        </div>
      </details>
    `;
  };

  const renderCalloutLiveHtml = (calloutTextVal = '', placeholder = 'Ej: @usuario pregunta qué micro usas hoy') => `
    <div class="oss-field" style="border-top:1px solid color-mix(in srgb,var(--ui-border) 55%,transparent);padding-top:8px;margin-top:2px;">
      <label class="oss-label">💬 Pregunta / Aviso destacado en pantalla (en directo)</label>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
        <input class="oss-input oss-input-sm" style="flex:1;min-width:200px;" data-callout-input value="${esc(calloutTextVal)}" placeholder="${esc(placeholder)}">
        <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" data-callout-show>📢 Mostrar en pantalla</button>
        <button type="button" class="oss-btn oss-btn-sm" data-callout-hide>✕ Ocultar</button>
      </div>
    </div>
  `;

  const renderLiveSectionHtml = () => {
    const cl = curTexts.chill || {};
    const pm = curTexts.pomodoro || {};
    const mk = curTexts.maker || {};
    const pr = curTexts.print || {};
    const art = curTexts.art || {};
    const gm = curTexts.game || {};
    const oss = curTexts.oss || {};
    const sp = curTexts.speedrun || {};
    const st = curTexts.startingSoon || {};
    const brb = curTexts.beRightBack || {};

    if (family === 'podcast') {
      const cams = Math.max(1, Math.min(8, Number(cl.podcastCameras || 2)));
      const spotSlot = Math.max(0, Math.min(8, Number(cl.spotlightSlot || 0)));
      const activeSpeakers = listDrafts.speakers.slice(0, cams);
      return `
        <div class="oss-field">
          <label class="oss-label">Número de Cámaras en Pantalla (1 a 8 sin deformar 16:9)</label>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `
              <button type="button" class="oss-btn oss-btn-sm ${cams === n ? 'oss-btn-primary' : ''}" data-sc-cams="${n}">
                🎙️ ${n} ${n === 1 ? 'Solo' : 'Cams'}
              </button>
            `).join('')}
          </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;">
          ${activeSpeakers.map((s, idx) => `
            <div style="display:inline-flex;align-items:center;gap:4px;padding:4px 8px;border:1px solid var(--ui-border);border-radius:8px;font-size:11px;">
              <b data-spk-label="${idx}">${esc(speakerShortLabel(s, idx))}</b>
              <button type="button" class="oss-btn oss-btn-sm ${s.state === 'speaking' ? 'oss-btn-primary' : ''}" data-spk-state="speaking" data-spk-idx="${idx}" title="Resaltar hablando">🎙️</button>
              <button type="button" class="oss-btn oss-btn-sm ${s.state === 'muted' ? 'oss-btn-danger' : ''}" data-spk-state="muted" data-spk-idx="${idx}" title="Marcar mute">🔇</button>
              <button type="button" class="oss-btn oss-btn-sm ${s.state === 'normal' ? 'oss-btn-primary' : ''}" data-spk-state="normal" data-spk-idx="${idx}" title="Estado normal">●</button>
            </div>
          `).join('')}
        </div>
        <div class="oss-field">
          <label class="oss-label">⭐ Spotlight / Enfoque de Ponente en directo (${cams} activos)</label>
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            <button type="button" class="oss-btn oss-btn-sm ${spotSlot === 0 ? 'oss-btn-primary' : ''}" data-spotlight-slot="0">Todos igual</button>
            ${activeSpeakers.map((s, idx) => `
              <button type="button" class="oss-btn oss-btn-sm ${spotSlot === idx + 1 ? 'oss-btn-primary' : ''}" data-spotlight-slot="${idx + 1}">⭐ <span data-spot-label="${idx}">${esc(speakerShortLabel(s, idx))}</span></button>
            `).join('')}
          </div>
        </div>
        ${renderCalloutLiveHtml(cl.calloutText || '', 'Ej: Pregunta de @usuario sobre el tema de hoy...')}
      `;
    }

    if (family === 'pomodoro') {
      const mode = pm.mode || 'focus';
      const cycCur = Number(pm.cycleCurrent || 1);
      const cycTot = Number(pm.cycleTotal || 4);
      return `
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" data-sc-ctrl="start">▶ Iniciar</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-ctrl="pause">⏸ Pausar</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-adj="-60">-1 min</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-adj="60">+1 min</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-ctrl="skip_phase">⏭ Saltar fase</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-confirm-ctrl="reset" data-confirm-label="⚠️ ¿Reiniciar reloj?">↺ Reiniciar</button>
        </div>
        <div class="oss-field">
          <label class="oss-label">Cambiar Fase (pausa el reloj y carga su duración; doble clic para evitar fallos)</label>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="oss-btn oss-btn-sm ${mode === 'focus' ? 'oss-btn-primary' : ''}" data-pomo-mode="focus">🎯 Concentración</button>
            <button type="button" class="oss-btn oss-btn-sm ${mode === 'shortBreak' ? 'oss-btn-primary' : ''}" data-pomo-mode="shortBreak">☕ Descanso Corto</button>
            <button type="button" class="oss-btn oss-btn-sm ${mode === 'longBreak' ? 'oss-btn-primary' : ''}" data-pomo-mode="longBreak">🛋️ Descanso Largo</button>
          </div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <span class="oss-label" style="margin:0;">Ciclo en directo: <b id="sc-pomo-cycle-lbl">${cycCur} / ${cycTot}</b></span>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-ctrl="prev_cycle">-1 Ciclo</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-ctrl="next_cycle">+1 Ciclo</button>
        </div>
      `;
    }

    if (family === 'speedrun') {
      const att = Number(sp.attemptNumber || 1);
      return `
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" data-sc-ctrl="start">▶ Start Run</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-ctrl="pause">⏸ Pausa</button>
          <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" data-sc-ctrl="next_split">🚩 Siguiente Split</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-ctrl="prev_split">◀ Anterior</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-ctrl="skip_split">⏭ Saltar</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-confirm-ctrl="reset" data-confirm-label="⚠️ ¿Reset Run?">↺ Reset Run</button>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <span style="font-size:12px;color:var(--ui-text-dim);">Intento actual: <b id="sc-sp-att-lbl">#${att}</b></span>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-ctrl="dec_attempt">-1 Intento</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-ctrl="inc_attempt">+1 Intento</button>
        </div>
      `;
    }

    if (family === 'maker' || family === 'print' || family === 'art') {
      const sec = family === 'maker' ? 'maker' : (family === 'print' ? 'print' : 'art');
      const curPhase = String((family === 'maker' ? mk.currentPhase : (family === 'print' ? pr.currentPhase : art.currentPhase)) || '');
      return `
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <button type="button" class="oss-btn oss-btn-sm" data-phase-step="-1" data-phase-sec="${sec}">⏮ Fase Anterior</button>
          <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" data-phase-step="1" data-phase-sec="${sec}">⏭ Siguiente Fase</button>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;">
          ${listDrafts.phases.map((p, idx) => `
            <button type="button" class="oss-btn oss-btn-sm ${String(p).trim().toUpperCase() === curPhase.trim().toUpperCase() ? 'oss-btn-primary' : ''}" data-sc-phase="${esc(p)}" data-sc-phase-idx="${idx}" data-phase-sec="${sec}">
              ${String(p).trim().toUpperCase() === curPhase.trim().toUpperCase() ? '● ' : ''}${esc(p)}
            </button>
          `).join('')}
        </div>
        ${family === 'print' ? `
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            ${skey === 'print-machine' ? `
              <span class="oss-label" style="margin:0;">Progreso: <b id="sc-print-pct-lbl">${Math.max(0, Math.min(100, Number(pr.progress ?? 45)))}%</b></span>
              <button type="button" class="oss-btn oss-btn-sm" data-print-pct-delta="-10">-10%</button>
              <button type="button" class="oss-btn oss-btn-sm" data-print-pct-delta="10">+10%</button>
              <button type="button" class="oss-btn oss-btn-sm" data-print-pct-set="100">✓ 100%</button>
              <span class="oss-label" style="margin:0 0 0 6px;">ETA:</span>
            ` : '<span class="oss-label" style="margin:0;">ETA rápido:</span>'}
            ${['15m', '30m', '1h', '2h'].map((e) => `<button type="button" class="oss-btn oss-btn-sm" data-print-eta="${e}">${e}</button>`).join('')}
          </div>
        ` : ''}
        ${skey === 'print-design' ? renderPipSelector('print', pr.camCorner || 'br', pr.showCam !== false, pr.camSize || 'md') : ''}
      `;
    }

    if (family === 'starting' || family === 'brb') {
      const secName = family === 'starting' ? 'startingSoon' : 'beRightBack';
      const autoSwitchOn = family === 'starting' && st.autoSwitchObsScene === true && String(st.targetObsScene || '').trim() !== '';
      return `
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" data-sc-ctrl="start">▶ Iniciar reloj</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-ctrl="pause">⏸ Pausar</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-adj="-60">-1 min</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-adj="60">+1 min</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-adj="300">+5 min</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-apply-draft-time="${secName}" title="Requiere 2 clics para evitar reinicios accidentales">⏱️ Fijar tiempo del borrador</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-confirm-ctrl="reset" data-confirm-label="⚠️ ¿Reiniciar cuenta atrás?">↺ Reiniciar</button>
          ${family === 'starting' ? `<button type="button" class="oss-btn oss-btn-sm" data-sc-confirm-zero data-confirm-label="⚠️ ¿Poner a 00:00 ya?">🔥 ¡Arrancamos ya!</button>` : ''}
        </div>
        ${autoSwitchOn ? `<div style="font-size:11px;color:var(--ui-accent,#57d6c4);">🎬 Al llegar a <b>00:00</b> saltará automáticamente a la escena OBS: <b>${esc(String(st.targetObsScene || '').trim())}</b> (+${Math.max(0, Math.min(30, Number(st.autoSwitchDelaySeconds ?? 2) || 0))}s)</div>` : ''}
        <div style="font-size:11px;color:var(--ui-text-dim);">🔒 Seguridad: editar textos o minutos abajo <b>NO</b> reinicia el reloj en marcha. Usa <b>⏱️ Fijar tiempo del borrador</b> (2 clics) si quieres aplicarlo ya.</div>
      `;
    }

    if (family === 'ending') {
      return `
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" data-sc-ctrl="replay_credits">🎞️ Reproducir scroll de créditos</button>
        </div>
      `;
    }

    if (family === 'gameplay') {
      return renderPipSelector('game', gm.camCorner || (skey === 'game' ? 'br' : 'bl'), gm.showCam !== false, gm.camSize || 'md');
    }

    if (family === 'desktop') {
      const layout = oss.desktopLayout || 'pip';
      return `
        <div class="oss-field">
          <label class="oss-label">Modo de Diseño en Directo</label>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="oss-btn oss-btn-sm ${layout === 'pip' ? 'oss-btn-primary' : ''}" data-desktop-layout="pip">🪟 Pantalla + Webcam PiP</button>
            <button type="button" class="oss-btn oss-btn-sm ${layout === 'sidebar' ? 'oss-btn-primary' : ''}" data-desktop-layout="sidebar">📐 Escritorio + Barra Lateral (no tapa pantalla)</button>
          </div>
          <input type="hidden" name="oss.desktopLayout" value="${esc(layout)}">
        </div>
        ${layout === 'pip' ? renderPipSelector('oss', oss.camCorner || 'br', oss.showCam !== false, oss.camSize || 'md') : ''}
      `;
    }

    if (family === 'victory') {
      return `
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" data-sc-ctrl="celebrate">🎉 Disparar Celebración en OBS</button>
        </div>
      `;
    }

    if (family === 'chat') {
      const curShow = skey === 'oss_chatting' ? oss.showChatPanel !== false
        : (skey === 'cozy_cafe' ? curTexts.cozy?.showChatPanel !== false : cl.showChatPanel !== false);
      const chatSide = cl.chatSide || 'right';
      const cafePresets = [
        { mood: '☕ Café recién hecho', music: '🎵 Lo-Fi Beats' },
        { mood: '🌧️ Lluvia nocturna', music: '🎧 Chillhop Rain' },
        { mood: '🍵 Té verde & Charla', music: '🎹 Piano Acústico' },
        { mood: '🌙 Late Night Café', music: '💿 Synth Chill' },
      ];
      return `
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <button type="button" class="oss-btn oss-btn-sm ${curShow ? 'oss-btn-primary' : ''}" data-chat-toggle-live>
            ${curShow ? '💬 Chat visible (clic para ocultar)' : '💬 Chat oculto (clic para mostrar)'}
          </button>
          <button type="button" class="oss-btn oss-btn-sm" data-chat-side-toggle>
            ⇄ Chat a la ${chatSide === 'left' ? 'Derecha' : 'Izquierda'}
          </button>
        </div>
        ${skey === 'cozy_cafe' ? `
          <div class="oss-field">
            <label class="oss-label">Presets rápidos Mood &amp; Música</label>
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              ${cafePresets.map((p) => `<button type="button" class="oss-btn oss-btn-sm" data-cafe-mood="${esc(p.mood)}" data-cafe-music="${esc(p.music)}">${esc(p.mood)}</button>`).join('')}
            </div>
          </div>
        ` : ''}
        ${renderCalloutLiveHtml(cl.calloutText || '', 'Ej: ¡Nuevo directo especial este viernes a las 20h!')}
      `;
    }

    if (customDiscoveredControls.length) {
      return `
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          ${customDiscoveredControls.map((c, idx) => `
            <button type="button" class="oss-btn oss-btn-sm ${idx === 0 ? 'oss-btn-primary' : ''}" data-custom-ctrl="${esc(c.action)}" data-custom-confirm="${esc(c.confirmLabel || '')}">
              ${esc(c.icon || '⚡')} ${esc(c.label || c.action)}
            </button>
          `).join('')}
        </div>
      `;
    }

    return `<div style="font-size:12px;color:var(--ui-text-dim);">Esta escena personalizada escucha automáticamente sus campos <code>data-text-key</code> y acciones declaradas en <code>initScene({ controls })</code>.</div>`;
  };

  const renderDraftSectionHtml = () => {
    const cl = curTexts.chill || {};
    const oss = curTexts.oss || {};
    const cozy = curTexts.cozy || {};
    const mk = curTexts.maker || {};
    const pr = curTexts.print || {};
    const st = curTexts.startingSoon || {};
    const brb = curTexts.beRightBack || {};
    const ed = curTexts.ending || {};
    const pm = curTexts.pomodoro || {};
    const sp = curTexts.speedrun || {};
    const gm = curTexts.game || {};
    const art = curTexts.art || {};
    const vic = curTexts.victory || {};

    const wrapBody = (html) => `${html}${renderChannelHeaderFields()}`;

    if (family === 'podcast') {
      const cams = Math.max(1, Math.min(8, Number(cl.podcastCameras || 2)));
      const sl = cl.statusLabels || {};
      const vdo = cl.vdoNinja || {};
      const embedArr = Array.isArray(vdo.embedSlots) ? vdo.embedSlots : [];
      const customUrls = Array.isArray(vdo.customUrls) ? vdo.customUrls : [];
      const roomUrls = buildVdoUrls(vdo, 0, listDrafts.speakers[0]?.name || 'Host');
      return wrapBody(`
        <input type="hidden" name="chill.podcastCameras" value="${cams}">
        <input type="hidden" name="chill.spotlightSlot" value="${esc(cl.spotlightSlot || 0)}">
        <div class="oss-grid-2">
          <div class="oss-field"><label class="oss-label">Título del Podcast</label><input class="oss-input oss-input-sm" name="chill.podcastTitle" value="${esc(cl.podcastTitle || '')}"></div>
          <div class="oss-field"><label class="oss-label">Etiqueta Episodio</label><input class="oss-input oss-input-sm" name="chill.episodeBadge" value="${esc(cl.episodeBadge || 'EP. 01')}"></div>
          <div class="oss-field"><label class="oss-label">Tema del Debate (barra inferior)</label><input class="oss-input oss-input-sm" name="chill.episodeTopic" value="${esc(cl.episodeTopic || '')}"></div>
          <div class="oss-field"><label class="oss-label">Etiqueta Pregunta en Pantalla</label><input class="oss-input oss-input-sm" name="chill.calloutLabel" value="${esc(cl.calloutLabel || '💬 PREGUNTA EN DIRECTO')}"></div>
        </div>
        <div class="oss-field">
          <label class="oss-label">Participantes activos (${cams} de 8 cámaras)</label>
          <div style="font-size:11px;color:var(--ui-text-dim);margin-bottom:6px;">
            En pantalla se muestra: <b>Nombre · Etiqueta opcional</b> (ej. <i>Ana · Co-Host</i>). Deja la etiqueta vacía si solo quieres mostrar su nombre.
          </div>
          <div style="display:flex;gap:6px;align-items:center;font-size:10px;font-weight:700;color:var(--ui-text-dim);letter-spacing:0.04em;margin-bottom:4px;padding:0 2px;">
            <span style="min-width:46px;text-align:center;">CÁM</span>
            <span style="flex:1.4;">NOMBRE EN PANTALLA</span>
            <span style="flex:0.9;">ETIQUETA / CARGO (OPCIONAL)</span>
          </div>
          <div id="sc-list-speakers" style="display:flex;flex-direction:column;gap:6px;"></div>
          <button type="button" class="oss-btn oss-btn-sm" data-add-item="speakers" style="margin-top:6px;${cams >= 8 ? 'display:none;' : ''}">➕ Añadir cámara (${cams}/8)</button>
        </div>
        <div style="border:1px solid color-mix(in srgb,var(--ui-accent,#57d6c4) 35%,var(--ui-border));border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:8px;background:color-mix(in srgb,var(--ui-surface,#141a24) 60%,transparent);">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong style="font-size:12px;">🎥 Estudio VDO.Ninja (Enlaces para Invitados y Director en 1 clic)</strong>
            <label style="display:flex;align-items:center;gap:6px;font-size:11px;cursor:pointer;">
              <input type="checkbox" name="chill.vdoNinja.enabled"${vdo.enabled ? ' checked' : ''}>
              Activar integración / embed en tarjetas
            </label>
          </div>
          <div class="oss-grid-2">
            <div class="oss-field">
              <label class="oss-label">ID de Sala (Room)</label>
              <div style="display:flex;gap:5px;">
                <input class="oss-input oss-input-sm" style="flex:1;" name="chill.vdoNinja.room" value="${esc(vdo.room || '')}" placeholder="ej: oss-pod-2026">
                <button type="button" class="oss-btn oss-btn-sm" data-vdo-gen-room title="Generar sala aleatoria">🎲</button>
              </div>
            </div>
            <div class="oss-field">
              <label class="oss-label">Contraseña (opcional)</label>
              <input class="oss-input oss-input-sm" name="chill.vdoNinja.password" value="${esc(vdo.password || '')}" placeholder="Sin contraseña">
            </div>
            <div class="oss-field">
              <label class="oss-label">Calidad Vídeo</label>
              <select class="oss-input oss-input-sm" name="chill.vdoNinja.quality">
                <option value="1080p"${vdo.quality !== '720p' ? ' selected' : ''}>1080p HD (Recomendado)</option>
                <option value="720p"${vdo.quality === '720p' ? ' selected' : ''}>720p Ligero</option>
              </select>
            </div>
            <div class="oss-field" style="justify-content:flex-end;">
              <label style="display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;margin-top:18px;">
                <input type="checkbox" name="chill.vdoNinja.proAudio"${vdo.proAudio ? ' checked' : ''}>
                Pro Audio (Estéreo sin compresión)
              </label>
            </div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" data-vdo-open-director>🎛️ Abrir Sala Director</button>
            <button type="button" class="oss-btn oss-btn-sm" data-vdo-copy-url="${esc(roomUrls.roomInviteUrl)}" data-vdo-needs-room>📋 Copiar invitación sala</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:5px;">
            ${listDrafts.speakers.slice(0, cams).map((s, idx) => {
              return `
                <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:space-between;padding:5px 8px;border:1px solid var(--ui-border);border-radius:8px;font-size:11px;">
                  <span style="font-weight:700;min-width:110px;" data-vdo-slot-label="${idx}">${esc(speakerVdoLabel(s, idx))}</span>
                  <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
                    <button type="button" class="oss-btn oss-btn-sm" data-vdo-copy-slot="${idx}" data-vdo-kind="push">📋 ${s.isHost ? 'Enlace Host' : 'Enlace Invitado'}</button>
                    <button type="button" class="oss-btn oss-btn-sm" data-vdo-copy-slot="${idx}" data-vdo-kind="view" title="Para añadir manualmente como Fuente Navegador en OBS si prefieres">📺 URL OBS</button>
                    <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;" title="Incrustar vídeo VDO.Ninja directamente dentro de este marco en el overlay">
                      <input type="checkbox" name="chill.vdoNinja.embedSlots.${idx}"${embedArr[idx] ? ' checked' : ''}>
                      Embeber aquí
                    </label>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
          <details style="font-size:11px;">
            <summary style="cursor:pointer;color:var(--ui-text-dim);">🔗 URLs personalizadas de VDO.Ninja por hueco (opcional)</summary>
            <div style="display:flex;flex-direction:column;gap:5px;margin-top:6px;">
              ${listDrafts.speakers.slice(0, cams).map((s, idx) => `
                <div class="oss-field">
                  <label class="oss-label">URL vista personalizada (${esc(speakerVdoLabel(s, idx))})</label>
                  <input class="oss-input oss-input-sm" name="chill.vdoNinja.customUrls.${idx}" value="${esc(customUrls[idx] || '')}" placeholder="https://vdo.ninja/?view=...">
                </div>
              `).join('')}
            </div>
          </details>
        </div>
        <details style="border:1px solid var(--ui-border);border-radius:8px;padding:8px 10px;">
          <summary style="cursor:pointer;font-size:12px;font-weight:700;">🏷️ Etiquetas de estado y contador</summary>
          <div class="oss-grid-2" style="margin-top:10px;">
            <div class="oss-field"><label class="oss-label">Estado Normal</label><input class="oss-input oss-input-sm" name="chill.statusLabels.normal" value="${esc(sl.normal || '● EN VIVO')}"></div>
            <div class="oss-field"><label class="oss-label">Estado Hablando</label><input class="oss-input oss-input-sm" name="chill.statusLabels.speaking" value="${esc(sl.speaking || '🎙️ HABLANDO')}"></div>
            <div class="oss-field"><label class="oss-label">Estado Silenciado</label><input class="oss-input oss-input-sm" name="chill.statusLabels.muted" value="${esc(sl.muted || '🔇 MUTE')}"></div>
            <div class="oss-field"><label class="oss-label">Texto 1 Cámara</label><input class="oss-input oss-input-sm" name="chill.camCountSingular" value="${esc(cl.camCountSingular || 'CÁMARA')}"></div>
            <div class="oss-field" style="grid-column:1/-1;"><label class="oss-label">Texto N Cámaras (plural)</label><input class="oss-input oss-input-sm" name="chill.camCountLabel" value="${esc(cl.camCountLabel || 'CÁMARAS')}"></div>
          </div>
        </details>
      `);
    }

    if (family === 'pomodoro') {
      const fMin = Math.max(1, Math.round((pm.focusSeconds || 1500) / 60));
      const sMin = Math.max(1, Math.round((pm.shortBreakSeconds || 300) / 60));
      const lMin = Math.max(1, Math.round((pm.longBreakSeconds || 900) / 60));
      const ml = pm.modeLabels || {};
      return wrapBody(`
        <input type="hidden" name="pomodoro.mode" value="${esc(pm.mode || 'focus')}">
        <input type="hidden" name="pomodoro.cycleCurrent" value="${esc(pm.cycleCurrent || 1)}">
        <div class="oss-grid-2">
          <div class="oss-field"><label class="oss-label">Concentración (min)</label><input type="number" min="1" max="180" class="oss-input oss-input-sm" name="pomodoro.focusMin" value="${fMin}"></div>
          <div class="oss-field"><label class="oss-label">Descanso Corto (min)</label><input type="number" min="1" max="60" class="oss-input oss-input-sm" name="pomodoro.shortMin" value="${sMin}"></div>
          <div class="oss-field"><label class="oss-label">Descanso Largo (min)</label><input type="number" min="1" max="90" class="oss-input oss-input-sm" name="pomodoro.longMin" value="${lMin}"></div>
          <div class="oss-field"><label class="oss-label">Total Ciclos / Meta</label><input type="number" min="1" max="12" class="oss-input oss-input-sm" name="pomodoro.cycleTotal" value="${esc(pm.cycleTotal || 4)}"></div>
        </div>
        <div class="oss-grid-2">
          <div class="oss-field"><label class="oss-label">Título Objetivo Principal</label><input class="oss-input oss-input-sm" name="pomodoro.taskName" value="${esc(pm.taskName || '')}"></div>
          <div class="oss-field"><label class="oss-label">Título Panel Reloj</label><input class="oss-input oss-input-sm" name="pomodoro.panelTitle" value="${esc(pm.panelTitle || 'SESIÓN POMODORO')}"></div>
          <div class="oss-field"><label class="oss-label">Subtítulo Topbar</label><input class="oss-input oss-input-sm" name="pomodoro.subtitle" value="${esc(pm.subtitle || '')}"></div>
          <div class="oss-field"><label class="oss-label">Rótulo Cámara</label><input class="oss-input oss-input-sm" name="cozy.studyCamLabel" value="${esc(cozy.studyCamLabel || '')}"></div>
          <div class="oss-field" style="grid-column:1/-1;display:flex;gap:14px;flex-wrap:wrap;margin-top:4px;">
            <label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer;">
              <input type="checkbox" name="pomodoro.showChatPanel"${pm.showChatPanel !== false ? ' checked' : ''}>
              Mostrar Chat debajo del Pomodoro
            </label>
            <label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer;">
              <input type="checkbox" name="pomodoro.autoAdvance"${pm.autoAdvance ? ' checked' : ''}>
              Avance automático al llegar a 00:00
            </label>
            <label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer;">
              <input type="checkbox" name="pomodoro.chimeEnabled"${pm.chimeEnabled !== false ? ' checked' : ''}>
              Campanilla suave al terminar fase
            </label>
          </div>
        </div>
        <div class="oss-field">
          <label class="oss-label">Checklist de Objetivos de la Sesión (visible bajo cámara)</label>
          <div id="sc-list-tasks" style="display:flex;flex-direction:column;gap:6px;"></div>
          <button type="button" class="oss-btn oss-btn-sm" data-add-item="tasks" style="margin-top:6px;">➕ Añadir objetivo</button>
        </div>
        <details style="border:1px solid var(--ui-border);border-radius:8px;padding:8px 10px;">
          <summary style="cursor:pointer;font-size:12px;font-weight:700;">🏷️ Etiquetas de fases y chat</summary>
          <div class="oss-grid-2" style="margin-top:10px;">
            <div class="oss-field"><label class="oss-label">Etiqueta Concentración</label><input class="oss-input oss-input-sm" name="pomodoro.modeLabels.focus" value="${esc(ml.focus || 'CONCENTRACIÓN')}"></div>
            <div class="oss-field"><label class="oss-label">Etiqueta Descanso Corto</label><input class="oss-input oss-input-sm" name="pomodoro.modeLabels.shortBreak" value="${esc(ml.shortBreak || 'DESCANSO CORTO')}"></div>
            <div class="oss-field"><label class="oss-label">Etiqueta Descanso Largo</label><input class="oss-input oss-input-sm" name="pomodoro.modeLabels.longBreak" value="${esc(ml.longBreak || 'DESCANSO LARGO')}"></div>
            <div class="oss-field"><label class="oss-label">Título Chat</label><input class="oss-input oss-input-sm" name="cozy.chatTitle" value="${esc(cozy.chatTitle || '')}"></div>
            <div class="oss-field" style="grid-column:1/-1;"><label class="oss-label">Estado Conexión Chat</label><input class="oss-input oss-input-sm" name="chill.chatStatus" value="${esc(cl.chatStatus || '')}"></div>
          </div>
        </details>
      `);
    }

    if (family === 'speedrun') {
      const pb = sp.personalBest || curTexts.game?.personalBest || '42:18';
      return wrapBody(`
        <div class="oss-grid-2">
          <div class="oss-field"><label class="oss-label">Juego</label><input class="oss-input oss-input-sm" name="speedrun.game" value="${esc(sp.game || '')}"></div>
          <div class="oss-field"><label class="oss-label">Categoría</label><input class="oss-input oss-input-sm" name="speedrun.category" value="${esc(sp.category || '')}"></div>
          <div class="oss-field"><label class="oss-label">Etiqueta PB (ej: PB OBJETIVO)</label><input class="oss-input oss-input-sm" name="speedrun.pbLabel" value="${esc(sp.pbLabel || 'PB OBJETIVO')}"></div>
          <div class="oss-field"><label class="oss-label">Tiempo PB</label><input class="oss-input oss-input-sm" name="speedrun.personalBest" value="${esc(pb)}"></div>
          <div class="oss-field"><label class="oss-label">Rótulo Cámara Runner</label><input class="oss-input oss-input-sm" name="speedrun.runnerCam" value="${esc(sp.runnerCam || '')}"></div>
          <div class="oss-field"><label class="oss-label">Rótulo Captura Juego</label><input class="oss-input oss-input-sm" name="speedrun.captureLabel" value="${esc(sp.captureLabel || 'GAMEPLAY')}"></div>
          <div class="oss-field"><label class="oss-label">Número de Intento (#)</label><input type="number" min="1" class="oss-input oss-input-sm" name="speedrun.attemptNumber" value="${esc(sp.attemptNumber || 1)}"></div>
        </div>
        <div class="oss-field">
          <label class="oss-label">Splits / Tramos de la Run (añade o reordena sin límite)</label>
          <div id="sc-list-splits" style="display:flex;flex-direction:column;gap:6px;"></div>
          <button type="button" class="oss-btn oss-btn-sm" data-add-item="splits" style="margin-top:6px;">➕ Añadir split</button>
        </div>
        <details style="border:1px solid var(--ui-border);border-radius:8px;padding:8px 10px;">
          <summary style="cursor:pointer;font-size:12px;font-weight:700;">🏷️ Cabeceras de tabla y prefijos</summary>
          <div class="oss-grid-2" style="margin-top:10px;">
            <div class="oss-field"><label class="oss-label">Prefijo Intento</label><input class="oss-input oss-input-sm" name="speedrun.attemptPrefix" value="${esc(sp.attemptPrefix || 'INTENTO')}"></div>
            <div class="oss-field"><label class="oss-label">Etiqueta Progreso Splits</label><input class="oss-input oss-input-sm" name="speedrun.splitsLabel" value="${esc(sp.splitsLabel || 'SPLITS')}"></div>
            <div class="oss-field"><label class="oss-label">Columna Segmento</label><input class="oss-input oss-input-sm" name="speedrun.colSplit" value="${esc(sp.colSplit || 'SEGMENTO')}"></div>
            <div class="oss-field"><label class="oss-label">Columna Delta</label><input class="oss-input oss-input-sm" name="speedrun.colDelta" value="${esc(sp.colDelta || 'DELTA')}"></div>
            <div class="oss-field" style="grid-column:1/-1;"><label class="oss-label">Columna Tiempo</label><input class="oss-input oss-input-sm" name="speedrun.colTime" value="${esc(sp.colTime || 'TIEMPO')}"></div>
          </div>
        </details>
      `);
    }

    if (family === 'maker' || family === 'print' || family === 'art') {
      const sec = family === 'maker' ? 'maker' : (family === 'print' ? 'print' : 'art');
      const curObj = family === 'maker' ? mk : (family === 'print' ? pr : art);
      const isDesk = skey === 'maker-desk';
      const isPc = skey === 'maker-pc';
      const isMachine = skey === 'print-machine';
      const isDesign = skey === 'print-design';
      const curIdx = listDrafts.phases.findIndex((p) => String(p).trim().toUpperCase() === String(curObj.currentPhase || '').trim().toUpperCase());
      return wrapBody(`
        <input type="hidden" name="${sec}.currentPhase" value="${esc(curObj.currentPhase || '')}">
        <input type="hidden" name="${sec}.currentPhaseIndex" value="${curIdx >= 0 ? curIdx : 0}">
        <div class="oss-grid-2">
          ${(family === 'maker' || isMachine) ? `<div class="oss-field"><label class="oss-label">${family === 'print' ? 'Prefijo Trabajo' : 'Prefijo Proyecto'}</label><input class="oss-input oss-input-sm" name="${sec}.projectPrefix" value="${esc(curObj.projectPrefix || (family === 'print' ? 'TRABAJO:' : 'PROYECTO:'))}"></div>` : ''}
          <div class="oss-field"><label class="oss-label">${family === 'print' ? 'Trabajo' : (family === 'art' ? 'Título de la Obra' : 'Proyecto')}</label><input class="oss-input oss-input-sm" name="${sec}.projectName" value="${esc(curObj.projectName || '')}"></div>
          ${family === 'print'
            ? `<div class="oss-field"><label class="oss-label">Material</label><input class="oss-input oss-input-sm" name="print.material" value="${esc(pr.material || '')}"></div>`
            : `<div class="oss-field"><label class="oss-label">Subtítulo / Detalles</label><input class="oss-input oss-input-sm" name="${sec}.detail" value="${esc(curObj.detail || '')}"></div>`
          }
          ${family === 'maker' ? `
            <div class="oss-field"><label class="oss-label">Hardware / Stack (chips)</label><input class="oss-input oss-input-sm" name="maker.specs" value="${esc(mk.specs || '')}"></div>
            <div class="oss-field"><label class="oss-label">ETA / Estado breve</label><input class="oss-input oss-input-sm" name="maker.eta" value="${esc(mk.eta || '')}"></div>
          ` : ''}
          ${family === 'print' ? `
            <div class="oss-field"><label class="oss-label">Tiempo Restante / ETA</label><input class="oss-input oss-input-sm" name="print.eta" value="${esc(pr.eta || '')}"></div>
            ${isMachine ? `
              <div class="oss-field"><label class="oss-label">Progreso Fabricación (%)</label><input type="number" min="0" max="100" class="oss-input oss-input-sm" name="print.progress" value="${esc(pr.progress ?? 45)}"></div>
              <div class="oss-field" style="grid-column:1/-1;"><label class="oss-label">Parámetros (Boquilla / Capa / Velocidad)</label><input class="oss-input oss-input-sm" name="print.settings" value="${esc(pr.settings || '')}"></div>
            ` : ''}
          ` : ''}
          <div class="oss-field"><label class="oss-label">Título del Panel</label><input class="oss-input oss-input-sm" name="${sec}.panelTitle" value="${esc(curObj.panelTitle || '')}"></div>
          ${family === 'art' ? `
            <div class="oss-field"><label class="oss-label">Rótulo Lienzo</label><input class="oss-input oss-input-sm" name="art.canvasLabel" value="${esc(art.canvasLabel || '')}"></div>
            <div class="oss-field"><label class="oss-label">Rótulo Artista</label><input class="oss-input oss-input-sm" name="art.faceLabel" value="${esc(art.faceLabel || '')}"></div>
          ` : `
            ${(isDesk || isMachine) ? `<div class="oss-field"><label class="oss-label">Rótulo Cámara Principal</label><input class="oss-input oss-input-sm" name="${sec}.frames.main" value="${esc(curObj.frames?.main || '')}"></div>` : ''}
            <div class="oss-field"><label class="oss-label">Rótulo Cámara Streamer</label><input class="oss-input oss-input-sm" name="${sec}.frames.face" value="${esc(curObj.frames?.face || '')}"></div>
            <div class="oss-field"><label class="oss-label">${(isPc || isDesign) ? 'Rótulo Pantalla Principal (PC / CAD)' : 'Rótulo Cámara Auxiliar'}</label><input class="oss-input oss-input-sm" name="${sec}.frames.aux" value="${esc(curObj.frames?.aux || '')}"></div>
          `}
        </div>
        ${(isDesk || isMachine) ? `
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer;">
            <input type="checkbox" name="${sec}.showAuxView"${curObj.showAuxView !== false ? ' checked' : ''}>
            Mostrar cámara auxiliar en barra lateral (sin deformar webcam 16:9)
          </label>
        ` : ''}
        ${isPc ? `
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer;">
            <input type="checkbox" name="maker.showChatInPc"${mk.showChatInPc ? ' checked' : ''}>
            Mostrar chat en directo debajo de las fases
          </label>
          <details style="border:1px solid var(--ui-border);border-radius:8px;padding:8px 10px;">
            <summary style="cursor:pointer;font-size:12px;font-weight:700;">💬 Etiquetas de chat (Maker PC)</summary>
            <div class="oss-grid-2" style="margin-top:10px;">
              <div class="oss-field"><label class="oss-label">Título del Chat</label><input class="oss-input oss-input-sm" name="chill.chatTitle" value="${esc(cl.chatTitle || '')}"></div>
              <div class="oss-field"><label class="oss-label">Estado Conexión Chat</label><input class="oss-input oss-input-sm" name="chill.chatStatus" value="${esc(cl.chatStatus || '')}"></div>
            </div>
          </details>
        ` : ''}
        ${family === 'art' ? `
          <div class="oss-field">
            <label class="oss-label">🎨 Paleta de tu obra (3 muestras opcionales en el dock)</label>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              ${[0, 1, 2].map((i) => {
                const pal = Array.isArray(art.paletteColors) ? art.paletteColors : [];
                const val = String(pal[i] || '').trim();
                const isHex = /^#[0-9a-fA-F]{6}$/.test(val);
                return `
                  <label style="display:inline-flex;align-items:center;gap:5px;font-size:11px;padding:3px 8px;border:1px solid var(--ui-border);border-radius:8px;cursor:pointer;">
                    <span>Color ${i + 1}</span>
                    <input type="color" data-art-swatch="${i}" value="${esc(isHex ? val : ['#f472b6', '#38bdf8', '#facc15'][i])}" style="width:26px;height:22px;padding:0;border:0;background:transparent;cursor:pointer;">
                    <input type="hidden" name="art.paletteColors.${i}" value="${esc(isHex ? val : '')}">
                  </label>
                `;
              }).join('')}
              <button type="button" class="oss-btn oss-btn-sm" data-art-palette-reset>↺ Usar colores del tema</button>
            </div>
          </div>
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer;">
            <input type="checkbox" name="art.showChatPanel"${art.showChatPanel !== false ? ' checked' : ''}>
            Mostrar mini-chat en barra lateral
          </label>
          <details style="border:1px solid var(--ui-border);border-radius:8px;padding:8px 10px;">
            <summary style="cursor:pointer;font-size:12px;font-weight:700;">💬 Etiquetas de mini-chat</summary>
            <div class="oss-grid-2" style="margin-top:10px;">
              <div class="oss-field"><label class="oss-label">Título del Chat</label><input class="oss-input oss-input-sm" name="cozy.chatTitle" value="${esc(cozy.chatTitle || '')}"></div>
              <div class="oss-field"><label class="oss-label">Estado Conexión Chat</label><input class="oss-input oss-input-sm" name="chill.chatStatus" value="${esc(cl.chatStatus || '')}"></div>
            </div>
          </details>
        ` : ''}
        <div class="oss-field">
          <label class="oss-label">Fases / Pasos del Proyecto (ilimitados, haz clic en ● para activar)</label>
          <div id="sc-list-phases" style="display:flex;flex-direction:column;gap:6px;"></div>
          <button type="button" class="oss-btn oss-btn-sm" data-add-item="phases" style="margin-top:6px;">➕ Añadir fase</button>
        </div>
      `);
    }

    if (family === 'starting') {
      const mins = Math.max(1, Math.round((st.countdownSeconds || 300) / 60));
      const pres = getObsPresence();
      const obsScenes = Array.isArray(pres?.obsScenes) ? pres.obsScenes : [];
      const obsConn = (pres?.connected || []).find((c) => c.sceneKey === skey && c.source === 'obs');
      const lvl = typeof obsConn?.controlLevel === 'number' ? obsConn.controlLevel : null;
      const delaySecs = Number.isFinite(Number(st.autoSwitchDelaySeconds))
        ? Math.max(0, Math.min(30, Number(st.autoSwitchDelaySeconds)))
        : 2;
      const permNotice = lvl !== null && lvl >= 3
        ? `<div style="font-size:11px;color:#86efac;">✅ Permisos de OBS listos (Nivel ${lvl}) — cambio automático operativo.</div>`
        : (lvl !== null && lvl < 3
          ? `<div style="font-size:11px;color:#fcd34d;">⚠️ Permiso insuficiente en OBS (Nivel ${lvl}/3): abre <i>Propiedades</i> de esta fuente en OBS → <i>Permisos de página</i> → <b>Acceso básico a OBS</b>.</div>`
          : `<div style="font-size:11px;color:var(--ui-text-dim);">ℹ️ En OBS: clic derecho en esta fuente → <i>Propiedades</i> → <i>Permisos de página</i> → elige <b>Acceso básico a OBS</b> (sin plugins). Solo se dispara si esta escena está EN AIRE.</div>`);
      const ctxHtml = skey === 'cozy_starting' ? `
        <div class="oss-field"><label class="oss-label">Mood / Bebida</label><input class="oss-input oss-input-sm" name="cozy.moodText" value="${esc(cozy.moodText || '')}"></div>
        <div class="oss-field"><label class="oss-label">Música Lo-Fi sonando</label><input class="oss-input oss-input-sm" name="cozy.musicLabel" value="${esc(cozy.musicLabel || '')}"></div>
        <div class="oss-field"><label class="oss-label">Título Chat</label><input class="oss-input oss-input-sm" name="cozy.chatTitle" value="${esc(cozy.chatTitle || '')}"></div>
        <div class="oss-field"><label class="oss-label">Estado Chat</label><input class="oss-input oss-input-sm" name="chill.chatStatus" value="${esc(cl.chatStatus || '')}"></div>
      ` : (skey === 'gamer_starting' ? `
        <div class="oss-field"><label class="oss-label">Juego / Título</label><input class="oss-input oss-input-sm" name="game.runTitle" value="${esc(gm.runTitle || '')}"></div>
        <div class="oss-field"><label class="oss-label">Categoría / Modo</label><input class="oss-input oss-input-sm" name="game.runCategory" value="${esc(gm.runCategory || '')}"></div>
        <div class="oss-field"><label class="oss-label">Título Chat</label><input class="oss-input oss-input-sm" name="chill.chatTitle" value="${esc(cl.chatTitle || '')}"></div>
        <div class="oss-field"><label class="oss-label">Estado Chat</label><input class="oss-input oss-input-sm" name="chill.chatStatus" value="${esc(cl.chatStatus || '')}"></div>
      ` : (skey === 'startingSoon' ? `
        <div class="oss-field"><label class="oss-label">Prefijo Proyecto</label><input class="oss-input oss-input-sm" name="maker.projectPrefix" value="${esc(mk.projectPrefix || 'PROYECTO:')}"></div>
        <div class="oss-field"><label class="oss-label">Nombre Proyecto</label><input class="oss-input oss-input-sm" name="maker.projectName" value="${esc(mk.projectName || '')}"></div>
        <div class="oss-field"><label class="oss-label">Detalle Proyecto</label><input class="oss-input oss-input-sm" name="maker.detail" value="${esc(mk.detail || '')}"></div>
        <div class="oss-field"><label class="oss-label">Hardware / Stack</label><input class="oss-input oss-input-sm" name="maker.specs" value="${esc(mk.specs || '')}"></div>
        <div class="oss-field"><label class="oss-label">Título Chat</label><input class="oss-input oss-input-sm" name="chill.chatTitle" value="${esc(cl.chatTitle || '')}"></div>
        <div class="oss-field"><label class="oss-label">Estado Chat</label><input class="oss-input oss-input-sm" name="chill.chatStatus" value="${esc(cl.chatStatus || '')}"></div>
      ` : `
        <div class="oss-field"><label class="oss-label">Título Chat</label><input class="oss-input oss-input-sm" name="chill.chatTitle" value="${esc(cl.chatTitle || '')}"></div>
        <div class="oss-field"><label class="oss-label">Estado Chat</label><input class="oss-input oss-input-sm" name="chill.chatStatus" value="${esc(cl.chatStatus || '')}"></div>
      `));
      return wrapBody(`
        <div class="oss-grid-2">
          <div class="oss-field">
            <label class="oss-label">Duración por defecto (minutos)</label>
            <input type="number" min="1" max="180" class="oss-input oss-input-sm" name="startingSoon.minutes" value="${mins}">
            <div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:4px;">
              ${[3, 5, 10, 15].map((m) => `<button type="button" class="oss-btn oss-btn-sm" data-draft-mins="${m}" data-draft-sec="startingSoon" title="Solo rellena el borrador; no reinicia el reloj activo">${m}m</button>`).join('')}
            </div>
          </div>
          <div class="oss-field"><label class="oss-label">Badge Estado (Topbar)</label><input class="oss-input oss-input-sm" name="startingSoon.badgeText" value="${esc(st.badgeText || 'INICIANDO')}"></div>
          <div class="oss-field"><label class="oss-label">Etiqueta Hero</label><input class="oss-input oss-input-sm" name="startingSoon.heroTag" value="${esc(st.heroTag || '')}"></div>
          <div class="oss-field"><label class="oss-label">Estado Inferior</label><input class="oss-input oss-input-sm" name="startingSoon.liveStatusText" value="${esc(st.liveStatusText || '')}"></div>
          <div class="oss-field" style="grid-column:1/-1;"><label class="oss-label">Título Principal</label><input class="oss-input oss-input-sm" name="startingSoon.title" value="${esc(st.title || '')}"></div>
          <div class="oss-field" style="grid-column:1/-1;"><label class="oss-label">Subtítulo</label><input class="oss-input oss-input-sm" name="startingSoon.subtitle" value="${esc(st.subtitle || '')}"></div>
          <div class="oss-field"><label class="oss-label">Mensaje al llegar a 00:00</label><input class="oss-input oss-input-sm" name="startingSoon.highlight" value="${esc(st.highlight || '')}"></div>
          <div class="oss-field"><label class="oss-label">Nota Pie (Footer)</label><input class="oss-input oss-input-sm" name="startingSoon.footerNote" value="${esc(st.footerNote || '')}"></div>
          <div class="oss-field" style="grid-column:1/-1;"><label class="oss-label">Título Bloque Agenda</label><input class="oss-input oss-input-sm" name="startingSoon.agendaTitle" value="${esc(st.agendaTitle || 'HOY EN EL DIRECTO')}"></div>
        </div>
        <label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer;">
          <input type="checkbox" name="startingSoon.showChatPanel"${st.showChatPanel ? ' checked' : ''}>
          Mostrar chat embebido en el bloque de agenda
        </label>
        <div style="border:1px solid color-mix(in srgb,var(--ui-accent,#57d6c4) 35%,var(--ui-border));border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:8px;background:color-mix(in srgb,var(--ui-surface,#141a24) 60%,transparent);">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong style="font-size:12px;">🎬 Salto automático de escena en OBS al llegar a 00:00</strong>
            <button type="button" class="oss-btn oss-btn-sm" data-test-obs-switch title="Prueba el salto en 2 clics">🎬 Probar cambio en OBS</button>
          </div>
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer;">
            <input type="checkbox" name="startingSoon.autoSwitchObsScene"${st.autoSwitchObsScene ? ' checked' : ''}>
            Al terminar el contador, cambiar automáticamente a otra escena de OBS
          </label>
          <div class="oss-grid-2">
            <div class="oss-field">
              <label class="oss-label">Escena destino en OBS (nombre exacto)</label>
              <input class="oss-input oss-input-sm" list="oss-obs-scenes-list" name="startingSoon.targetObsScene" value="${esc(st.targetObsScene || '')}" placeholder="Ej: Charla / Just Chatting">
              ${obsScenes.length ? `
                <datalist id="oss-obs-scenes-list">
                  ${obsScenes.map((sc) => `<option value="${esc(sc)}"></option>`).join('')}
                </datalist>
              ` : ''}
            </div>
            <div class="oss-field">
              <label class="oss-label">Espera antes de cambiar (seg)</label>
              <input type="number" min="0" max="30" class="oss-input oss-input-sm" name="startingSoon.autoSwitchDelaySeconds" value="${esc(delaySecs)}">
            </div>
          </div>
          ${obsScenes.length ? `
            <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
              <span style="font-size:11px;color:var(--ui-text-dim);">Escenas detectadas en tu OBS:</span>
              ${obsScenes.map((sc) => `<button type="button" class="oss-btn oss-btn-sm" data-pick-obs-scene="${esc(sc)}">${esc(sc)}</button>`).join('')}
            </div>
          ` : ''}
          ${permNotice}
        </div>
        <div class="oss-field">
          <label class="oss-label">Puntos de la Agenda de Hoy</label>
          <div id="sc-list-agenda" style="display:flex;flex-direction:column;gap:6px;"></div>
          <button type="button" class="oss-btn oss-btn-sm" data-add-item="agenda" style="margin-top:6px;">➕ Añadir punto de agenda</button>
        </div>
        ${ctxHtml ? `
          <details style="border:1px solid var(--ui-border);border-radius:8px;padding:8px 10px;">
            <summary style="cursor:pointer;font-size:12px;font-weight:700;">🎨 Detalles propios de esta pantalla</summary>
            <div class="oss-grid-2" style="margin-top:10px;">${ctxHtml}</div>
          </details>
        ` : ''}
        ${renderSocialsFields()}
      `);
    }

    if (family === 'brb') {
      const mins = Math.max(1, Math.round((brb.countdownSeconds || 300) / 60));
      const ctxHtml = skey === 'oss_brb' ? `
        <div class="oss-field"><label class="oss-label">Badge Temático</label><input class="oss-input oss-input-sm" name="chill.footerBadge" value="${esc(cl.footerBadge || '')}"></div>
        <div class="oss-field"><label class="oss-label">Tema Actual</label><input class="oss-input oss-input-sm" name="chill.topic" value="${esc(cl.topic || '')}"></div>
        <div class="oss-field"><label class="oss-label">Título Chat</label><input class="oss-input oss-input-sm" name="chill.chatTitle" value="${esc(cl.chatTitle || '')}"></div>
        <div class="oss-field"><label class="oss-label">Estado Chat</label><input class="oss-input oss-input-sm" name="chill.chatStatus" value="${esc(cl.chatStatus || '')}"></div>
      ` : (skey === 'cozy_brb' ? `
        <div class="oss-field"><label class="oss-label">Mood / Bebida</label><input class="oss-input oss-input-sm" name="cozy.moodText" value="${esc(cozy.moodText || '')}"></div>
        <div class="oss-field"><label class="oss-label">Música Lo-Fi</label><input class="oss-input oss-input-sm" name="cozy.musicLabel" value="${esc(cozy.musicLabel || '')}"></div>
        <div class="oss-field"><label class="oss-label">Título Chat</label><input class="oss-input oss-input-sm" name="cozy.chatTitle" value="${esc(cozy.chatTitle || '')}"></div>
        <div class="oss-field"><label class="oss-label">Estado Chat</label><input class="oss-input oss-input-sm" name="chill.chatStatus" value="${esc(cl.chatStatus || '')}"></div>
      ` : (skey === 'gamer_brb' ? `
        <div class="oss-field"><label class="oss-label">Juego en Curso</label><input class="oss-input oss-input-sm" name="game.runTitle" value="${esc(gm.runTitle || '')}"></div>
        <div class="oss-field"><label class="oss-label">Categoría / Modo</label><input class="oss-input oss-input-sm" name="game.runCategory" value="${esc(gm.runCategory || '')}"></div>
        <div class="oss-field"><label class="oss-label">Subtítulo Gameplay</label><input class="oss-input oss-input-sm" name="game.tagline" value="${esc(gm.tagline || '')}"></div>
        <div class="oss-field"><label class="oss-label">Badge Modo Juego</label><input class="oss-input oss-input-sm" name="game.badgeText" value="${esc(gm.badgeText || '')}"></div>
        <div class="oss-field"><label class="oss-label">Título Chat</label><input class="oss-input oss-input-sm" name="chill.chatTitle" value="${esc(cl.chatTitle || '')}"></div>
        <div class="oss-field"><label class="oss-label">Estado Chat</label><input class="oss-input oss-input-sm" name="chill.chatStatus" value="${esc(cl.chatStatus || '')}"></div>
      ` : `
        <div class="oss-field"><label class="oss-label">Título Panel Proyecto</label><input class="oss-input oss-input-sm" name="maker.panelTitle" value="${esc(mk.panelTitle || '')}"></div>
        <div class="oss-field"><label class="oss-label">Nombre Proyecto</label><input class="oss-input oss-input-sm" name="maker.projectName" value="${esc(mk.projectName || '')}"></div>
        <div class="oss-field"><label class="oss-label">Fase Actual</label><input class="oss-input oss-input-sm" name="maker.currentPhase" value="${esc(mk.currentPhase || '')}"></div>
        <div class="oss-field"><label class="oss-label">Detalle Proyecto</label><input class="oss-input oss-input-sm" name="maker.detail" value="${esc(mk.detail || '')}"></div>
        <div class="oss-field"><label class="oss-label">Título Chat</label><input class="oss-input oss-input-sm" name="chill.chatTitle" value="${esc(cl.chatTitle || '')}"></div>
        <div class="oss-field"><label class="oss-label">Estado Chat</label><input class="oss-input oss-input-sm" name="chill.chatStatus" value="${esc(cl.chatStatus || '')}"></div>
      `));
      return wrapBody(`
        <div class="oss-grid-2">
          <div class="oss-field">
            <label class="oss-label">Duración por defecto (minutos)</label>
            <input type="number" min="1" max="180" class="oss-input oss-input-sm" name="beRightBack.minutes" value="${mins}">
            <div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:4px;">
              ${[3, 5, 10, 15].map((m) => `<button type="button" class="oss-btn oss-btn-sm" data-draft-mins="${m}" data-draft-sec="beRightBack" title="Solo rellena el borrador; no reinicia el reloj activo">${m}m</button>`).join('')}
            </div>
          </div>
          <div class="oss-field"><label class="oss-label">Intervalo Rotación (seg)</label><input type="number" min="2" max="60" class="oss-input oss-input-sm" name="beRightBack.phraseIntervalSeconds" value="${esc(brb.phraseIntervalSeconds || 5)}"></div>
          <div class="oss-field"><label class="oss-label">Título Pausa</label><input class="oss-input oss-input-sm" name="beRightBack.title" value="${esc(brb.title || '')}"></div>
          <div class="oss-field"><label class="oss-label">${skey === 'cozy_brb' ? 'Badge Café (Cozy)' : 'Badge Pausa'}</label><input class="oss-input oss-input-sm" name="${skey === 'cozy_brb' ? 'cozy.coffeeBadge' : 'beRightBack.badgeText'}" value="${esc(skey === 'cozy_brb' ? (cozy.coffeeBadge || brb.badgeText || '') : (brb.badgeText || ''))}"></div>
          <div class="oss-field" style="grid-column:1/-1;"><label class="oss-label">Subtítulo Fijo (siempre visible)</label><input class="oss-input oss-input-sm" name="beRightBack.subtitle" value="${esc(brb.subtitle || '')}"></div>
          <div class="oss-field"><label class="oss-label">Estado Inferior</label><input class="oss-input oss-input-sm" name="beRightBack.liveStatusText" value="${esc(brb.liveStatusText || '')}"></div>
          <div class="oss-field"><label class="oss-label">Nota Pie (Footer)</label><input class="oss-input oss-input-sm" name="beRightBack.footerNote" value="${esc(brb.footerNote || '')}"></div>
        </div>
        <div style="display:flex;gap:14px;flex-wrap:wrap;">
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer;">
            <input type="checkbox" name="beRightBack.showTimer"${brb.showTimer !== false ? ' checked' : ''}>
            Mostrar reloj de cuenta atrás
          </label>
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer;">
            <input type="checkbox" name="beRightBack.showChatPanel"${brb.showChatPanel ? ' checked' : ''}>
            Mostrar panel lateral de chat
          </label>
        </div>
        <div class="oss-field">
          <label class="oss-label">Frases Rotativas en Píldora (vacíala si no quieres rotación)</label>
          <div id="sc-list-phrases" style="display:flex;flex-direction:column;gap:6px;"></div>
          <button type="button" class="oss-btn oss-btn-sm" data-add-item="phrases" style="margin-top:6px;">➕ Añadir frase</button>
        </div>
        <details style="border:1px solid var(--ui-border);border-radius:8px;padding:8px 10px;">
          <summary style="cursor:pointer;font-size:12px;font-weight:700;">🎨 Detalles propios de esta pantalla</summary>
          <div class="oss-grid-2" style="margin-top:10px;">${ctxHtml}</div>
        </details>
        ${renderSocialsFields()}
      `);
    }

    if (family === 'ending') {
      const isGamerEnd = skey === 'gamer_ending';
      const isCozyEnd = skey === 'cozy_ending';
      const isMakerEnd = skey === 'ending';
      return wrapBody(`
        <div class="oss-grid-2">
          <div class="oss-field"><label class="oss-label">Etiqueta Despedida</label><input class="oss-input oss-input-sm" name="ending.farewellTag" value="${esc(ed.farewellTag || '')}"></div>
          <div class="oss-field"><label class="oss-label">Badge Estado (Topbar)</label><input class="oss-input oss-input-sm" name="ending.badgeText" value="${esc(ed.badgeText || 'OFFLINE')}"></div>
          <div class="oss-field" style="grid-column:1/-1;"><label class="oss-label">Título Despedida</label><input class="oss-input oss-input-sm" name="ending.title" value="${esc(ed.title || '')}"></div>
          <div class="oss-field" style="grid-column:1/-1;"><label class="oss-label">Subtítulo</label><input class="oss-input oss-input-sm" name="ending.subtitle" value="${esc(ed.subtitle || '')}"></div>
          <div class="oss-field" style="grid-column:1/-1;"><label class="oss-label">Mensaje de Cierre</label><input class="oss-input oss-input-sm" name="ending.farewellMessage" value="${esc(ed.farewellMessage || '')}"></div>
          <div class="oss-field"><label class="oss-label">Próximo Directo</label><input class="oss-input oss-input-sm" name="ending.nextStream" value="${esc(ed.nextStream || '')}"></div>
          <div class="oss-field"><label class="oss-label">Título Bloque Créditos</label><input class="oss-input oss-input-sm" name="ending.creditsTitle" value="${esc(ed.creditsTitle || 'CRÉDITOS & COMUNIDAD')}"></div>
          <div class="oss-field"><label class="oss-label">Nota Pie (Footer)</label><input class="oss-input oss-input-sm" name="ending.footerNote" value="${esc(ed.footerNote || '')}"></div>
          <div class="oss-field"><label class="oss-label">Estado Inferior</label><input class="oss-input oss-input-sm" name="ending.liveStatusText" value="${esc(ed.liveStatusText || '')}"></div>
        </div>
        ${isCozyEnd ? `
          <div class="oss-field"><label class="oss-label">Música Lo-Fi sonando</label><input class="oss-input oss-input-sm" name="cozy.musicLabel" value="${esc(cozy.musicLabel || '')}"></div>
        ` : ''}
        ${isGamerEnd ? `
          <div class="oss-grid-2">
            <div class="oss-field"><label class="oss-label">Juego del Resumen</label><input class="oss-input oss-input-sm" name="game.runTitle" value="${esc(gm.runTitle || '')}"></div>
            <div class="oss-field"><label class="oss-label">Categoría / Modo</label><input class="oss-input oss-input-sm" name="game.runCategory" value="${esc(gm.runCategory || '')}"></div>
            <div class="oss-field" style="grid-column:1/-1;"><label class="oss-label">Etiqueta Tarjeta Juego</label><input class="oss-input oss-input-sm" name="game.badgeText" value="${esc(gm.badgeText || '')}"></div>
          </div>
          <div class="oss-field">
            <label class="oss-label">Tarjetas KPI Post-Stream (Scoreboard)</label>
            <div id="sc-list-stats" style="display:flex;flex-direction:column;gap:6px;"></div>
            <button type="button" class="oss-btn oss-btn-sm" data-add-item="stats" style="margin-top:6px;">➕ Añadir KPI</button>
          </div>
        ` : ''}
        ${isMakerEnd ? `
          <div class="oss-grid-2">
            <div class="oss-field"><label class="oss-label">Prefijo Proyecto</label><input class="oss-input oss-input-sm" name="maker.projectPrefix" value="${esc(mk.projectPrefix || 'PROYECTO:')}"></div>
            <div class="oss-field"><label class="oss-label">Nombre Proyecto</label><input class="oss-input oss-input-sm" name="maker.projectName" value="${esc(mk.projectName || '')}"></div>
            <div class="oss-field" style="grid-column:1/-1;"><label class="oss-label">Fase Completada / Actual</label><input class="oss-input oss-input-sm" name="maker.currentPhase" value="${esc(mk.currentPhase || '')}"></div>
          </div>
        ` : ''}
        <div class="oss-field">
          <label class="oss-label">Líneas de Créditos y Agradecimientos</label>
          <div id="sc-list-credits" style="display:flex;flex-direction:column;gap:6px;"></div>
          <button type="button" class="oss-btn oss-btn-sm" data-add-item="credits" style="margin-top:6px;">➕ Añadir crédito</button>
        </div>
        ${renderSocialsFields()}
      `);
    }

    if (family === 'chat') {
      const isOss = skey === 'oss_chatting';
      const isCafe = skey === 'cozy_cafe';
      const showChat = isOss ? oss.showChatPanel !== false : (isCafe ? cozy.showChatPanel !== false : cl.showChatPanel !== false);
      const side = cl.chatSide || 'right';
      return wrapBody(`
        <input type="hidden" name="chill.chatSide" value="${esc(side)}">
        <div style="display:flex;gap:14px;flex-wrap:wrap;">
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer;">
            <input type="checkbox" name="__chat_show"${showChat ? ' checked' : ''}>
            Mostrar columna de Chat en Directo
          </label>
        </div>
        <div class="oss-grid-2">
          <div class="oss-field"><label class="oss-label">Título del Chat</label><input class="oss-input oss-input-sm" name="${isCafe ? 'cozy.chatTitle' : 'chill.chatTitle'}" value="${esc(isCafe ? (cozy.chatTitle || '') : (cl.chatTitle || ''))}"></div>
          <div class="oss-field"><label class="oss-label">Estado Conexión Chat</label><input class="oss-input oss-input-sm" name="chill.chatStatus" value="${esc(cl.chatStatus || '')}"></div>
          <div class="oss-field"><label class="oss-label">Rótulo Cámara Principal</label><input class="oss-input oss-input-sm" name="${isOss ? 'oss.mainCamLabel' : (isCafe ? 'cozy.cafeCamLabel' : 'chill.frames.main')}" value="${esc(isOss ? (oss.mainCamLabel || '') : (isCafe ? (cozy.cafeCamLabel || '') : (cl.frames?.main || '')))}"></div>
          <div class="oss-field"><label class="oss-label">Badge / Titular</label><input class="oss-input oss-input-sm" name="${isOss ? 'oss.newsHeadline' : (isCafe ? 'cozy.cafeBadge' : 'chill.footerBadge')}" value="${esc(isOss ? (oss.newsHeadline || '') : (isCafe ? (cozy.cafeBadge || '') : (cl.footerBadge || '')))}"></div>
          ${isOss ? `
            <div class="oss-field"><label class="oss-label">Etiqueta Tema (Badge)</label><input class="oss-input oss-input-sm" name="oss.topicBadge" value="${esc(oss.topicBadge || 'TEMA')}"></div>
            <div class="oss-field"><label class="oss-label">Píldora Cabecera (Topbar)</label><input class="oss-input oss-input-sm" name="chill.footerBadge" value="${esc(cl.footerBadge || 'CHARLA EN DIRECTO')}"></div>
          ` : ''}
          <div class="oss-field"><label class="oss-label">Subtítulo Cabecera (Topbar)</label><input class="oss-input oss-input-sm" name="chill.subtitle" value="${esc(cl.subtitle || '')}"></div>
          <div class="oss-field"><label class="oss-label">Etiqueta Pregunta en Pantalla</label><input class="oss-input oss-input-sm" name="chill.calloutLabel" value="${esc(cl.calloutLabel || '💬 PREGUNTA EN DIRECTO')}"></div>
          <div class="oss-field" style="grid-column:1/-1;"><label class="oss-label">Tema Actual / Agenda</label><input class="oss-input oss-input-sm" name="chill.topic" value="${esc(cl.topic || '')}"></div>
          ${isCafe ? `
            <div class="oss-field"><label class="oss-label">Mood / Bebida</label><input class="oss-input oss-input-sm" name="cozy.moodText" value="${esc(cozy.moodText || '')}"></div>
            <div class="oss-field"><label class="oss-label">Música Lo-Fi sonando</label><input class="oss-input oss-input-sm" name="cozy.musicLabel" value="${esc(cozy.musicLabel || '')}"></div>
          ` : ''}
        </div>
        ${!isCafe ? renderSocialsFields() : ''}
      `);
    }

    if (family === 'desktop') {
      return wrapBody(`
        <div class="oss-grid-2">
          <div class="oss-field"><label class="oss-label">Rótulo Escritorio / Pantalla</label><input class="oss-input oss-input-sm" name="oss.screenCamLabel" value="${esc(oss.screenCamLabel || 'PANTALLA COMPARTIDA')}"></div>
          <div class="oss-field"><label class="oss-label">Rótulo Cámara Streamer</label><input class="oss-input oss-input-sm" name="oss.desktopCam" value="${esc(oss.desktopCam || '')}"></div>
          <div class="oss-field" style="grid-column:1/-1;"><label class="oss-label">Nota / Qué estamos haciendo (barra inferior)</label><input class="oss-input oss-input-sm" name="oss.desktopNote" value="${esc(oss.desktopNote || '')}"></div>
          <div class="oss-field" style="grid-column:1/-1;"><label class="oss-label">Subtítulo / Tema derecho</label><input class="oss-input oss-input-sm" name="chill.topic" value="${esc(cl.topic || '')}"></div>
        </div>
      `);
    }

    if (family === 'gameplay') {
      const isGamer = skey === 'gamer_gameplay';
      return wrapBody(`
        <div class="oss-grid-2">
          <div class="oss-field"><label class="oss-label">Juego / Título en vivo</label><input class="oss-input oss-input-sm" name="game.runTitle" value="${esc(gm.runTitle || '')}"></div>
          <div class="oss-field"><label class="oss-label">Subtítulo</label><input class="oss-input oss-input-sm" name="game.tagline" value="${esc(gm.tagline || '')}"></div>
          <div class="oss-field"><label class="oss-label">Badge Modo Juego</label><input class="oss-input oss-input-sm" name="game.badgeText" value="${esc(gm.badgeText || '')}"></div>
          <div class="oss-field"><label class="oss-label">Rótulo Webcam</label><input class="oss-input oss-input-sm" name="game.camLabel" value="${esc(gm.camLabel || '')}"></div>
          ${isGamer ? `
            <div class="oss-field"><label class="oss-label">Categoría / Modo Run</label><input class="oss-input oss-input-sm" name="game.runCategory" value="${esc(gm.runCategory || '')}"></div>
            <div class="oss-field"><label class="oss-label">FPS en pantalla</label><input class="oss-input oss-input-sm" name="game.fps" value="${esc(gm.fps || '60 FPS')}"></div>
          ` : ''}
        </div>
        ${isGamer ? `
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <span class="oss-label" style="margin:0;">FPS rápidos:</span>
            ${['60 FPS', '120 FPS', '144 FPS', '240 FPS'].map((f) => `
              <button type="button" class="oss-btn oss-btn-sm ${String(gm.fps) === f ? 'oss-btn-primary' : ''}" data-fps-preset="${esc(f)}">${esc(f)}</button>
            `).join('')}
          </div>
          <div class="oss-field">
            <label class="oss-label">Badges de Estadísticas en Topbar</label>
            <div id="sc-list-stats" style="display:flex;flex-direction:column;gap:6px;"></div>
            <button type="button" class="oss-btn oss-btn-sm" data-add-item="stats" style="margin-top:6px;">➕ Añadir estadística</button>
          </div>
        ` : ''}
      `);
    }

    if (family === 'victory') {
      return wrapBody(`
        <div class="oss-grid-2">
          <div class="oss-field"><label class="oss-label">Badge Trofeo</label><input class="oss-input oss-input-sm" name="victory.badgeText" value="${esc(vic.badgeText || 'VICTORIA · GG')}"></div>
          <div class="oss-field"><label class="oss-label">Rótulo Cámara Reacción</label><input class="oss-input oss-input-sm" name="victory.camLabel" value="${esc(vic.camLabel || '')}"></div>
          <div class="oss-field" style="grid-column:1/-1;"><label class="oss-label">Título Victoria</label><input class="oss-input oss-input-sm" name="victory.title" value="${esc(vic.title || '')}"></div>
          <div class="oss-field" style="grid-column:1/-1;"><label class="oss-label">Subtítulo / Destacado</label><input class="oss-input oss-input-sm" name="victory.subtitle" value="${esc(vic.subtitle || '')}"></div>
        </div>
        <div class="oss-field">
          <label class="oss-label">Tarjetas KPI de Resultado</label>
          <div id="sc-list-stats" style="display:flex;flex-direction:column;gap:6px;"></div>
          <button type="button" class="oss-btn oss-btn-sm" data-add-item="stats" style="margin-top:6px;">➕ Añadir KPI</button>
        </div>
      `);
    }

    // Fallback inteligente para escenas de packs externos (campos detectados desde el DOM del iframe)
    if (customDiscoveredFields.length) {
      return wrapBody(`
        <div class="oss-grid-2">
          ${customDiscoveredFields.map((f) => {
            const curV = getByPath(curTexts, f.key);
            return `
              <div class="oss-field">
                <label class="oss-label">${esc(f.label || f.key)}</label>
                <input class="oss-input oss-input-sm" data-custom-key="${esc(f.key)}" value="${esc(curV !== undefined ? curV : f.value)}">
              </div>
            `;
          }).join('')}
        </div>
      `);
    }

    return wrapBody(`<div style="font-size:12px;color:var(--ui-text-dim);">Edita los textos principales del canal debajo; cualquier etiqueta <code>data-text-key</code> extra se cargará al iniciar la vista previa.</div>`);
  };

  // Construye un patch SOLO de textos/visuales (previewSafe=true omite valores numéricos de duración/splits activos para Live-Safety)
  const buildPatchFromForm = (form, { previewSafe = false } = {}) => {
    const fd = new FormData(form);
    const patch = {};
    const chName = fd.get('channel.name');
    const chTagline = fd.get('channel.tagline');
    const chLive = fd.get('channel.liveText');
    if (chName !== null || chTagline !== null || chLive !== null) {
      const visChk = form.querySelector('[name="channel.visible"]');
      const liveChk = form.querySelector('[name="channel.showLiveIndicator"]');
      patch.channel = {
        ...(chName !== null ? { name: String(chName) } : {}),
        ...(chTagline !== null ? { tagline: String(chTagline) } : {}),
        ...(chLive !== null ? { liveText: String(chLive) } : {}),
        ...(visChk ? { visible: visChk.checked !== false } : {}),
        ...(liveChk ? { showLiveIndicator: liveChk.checked !== false } : {}),
      };
    }

    if (form.querySelector('[name="channel.socials.twitch"]')) {
      patch.channel = patch.channel || {};
      patch.channel.socials = {
        visible: form.querySelector('[name="channel.socials.visible"]')?.checked !== false,
        twitch: String(fd.get('channel.socials.twitch') || ''),
        youtube: String(fd.get('channel.socials.youtube') || ''),
        twitter: String(fd.get('channel.socials.twitter') || ''),
        instagram: String(fd.get('channel.socials.instagram') || ''),
        github: String(fd.get('channel.socials.github') || ''),
      };
    }

    if (family === 'podcast') {
      const cams = Math.max(1, Math.min(8, Number(fd.get('chill.podcastCameras') || 2)));
      const host = listDrafts.speakers[0] || { name: 'HOST // PRESENTADOR', state: 'normal' };
      const guests = listDrafts.speakers.slice(1);
      const prevVdo = curTexts.chill?.vdoNinja || {};
      const prevEmbeds = Array.isArray(prevVdo.embedSlots) ? prevVdo.embedSlots : [];
      const prevUrls = Array.isArray(prevVdo.customUrls) ? prevVdo.customUrls : [];
      const embedSlots = Array.from({ length: 8 }, (_, idx) => {
        const chk = form.querySelector(`[name="chill.vdoNinja.embedSlots.${idx}"]`);
        return chk ? Boolean(chk.checked) : Boolean(prevEmbeds[idx]);
      });
      const customUrls = Array.from({ length: 8 }, (_, idx) => {
        const val = fd.get(`chill.vdoNinja.customUrls.${idx}`);
        return val !== null ? String(val).trim() : String(prevUrls[idx] || '');
      });
      patch.oss = { mainCamLabel: host.name };
      patch.chill = {
        podcastCameras: cams,
        podcastTitle: String(fd.get('chill.podcastTitle') || ''),
        episodeBadge: String(fd.get('chill.episodeBadge') || 'EP. 01'),
        episodeTopic: String(fd.get('chill.episodeTopic') || ''),
        calloutLabel: String(fd.get('chill.calloutLabel') || '💬 PREGUNTA EN DIRECTO'),
        spotlightSlot: Math.max(0, Math.min(8, Number(fd.get('chill.spotlightSlot') || 0))),
        camCountSingular: String(fd.get('chill.camCountSingular') || 'CÁMARA'),
        camCountLabel: String(fd.get('chill.camCountLabel') || 'CÁMARAS'),
        statusLabels: {
          normal: String(fd.get('chill.statusLabels.normal') || '● EN VIVO'),
          speaking: String(fd.get('chill.statusLabels.speaking') || '🎙️ HABLANDO'),
          muted: String(fd.get('chill.statusLabels.muted') || '🔇 MUTE'),
        },
        guestNameplates: guests.map((g) => g.name),
        guestRoles: guests.map((g) => g.role),
        speakerStates: listDrafts.speakers.map((s) => s.state || 'normal'),
        vdoNinja: {
          enabled: Boolean(form.querySelector('[name="chill.vdoNinja.enabled"]')?.checked),
          room: sanitizeVdoRoom(fd.get('chill.vdoNinja.room')),
          password: String(fd.get('chill.vdoNinja.password') || ''),
          quality: fd.get('chill.vdoNinja.quality') === '720p' ? '720p' : '1080p',
          proAudio: Boolean(form.querySelector('[name="chill.vdoNinja.proAudio"]')?.checked),
          embedSlots,
          customUrls,
        },
      };
    } else if (family === 'pomodoro') {
      patch.cozy = {
        studyCamLabel: String(fd.get('cozy.studyCamLabel') || ''),
        ...(fd.get('cozy.chatTitle') !== null ? { chatTitle: String(fd.get('cozy.chatTitle')) } : {}),
      };
      patch.pomodoro = {
        taskName: String(fd.get('pomodoro.taskName') || ''),
        panelTitle: String(fd.get('pomodoro.panelTitle') || 'SESIÓN POMODORO'),
        subtitle: String(fd.get('pomodoro.subtitle') || ''),
        cycleTotal: Math.max(1, Math.min(12, Number(fd.get('pomodoro.cycleTotal') || 4))),
        showChatPanel: form.querySelector('[name="pomodoro.showChatPanel"]')?.checked !== false,
        autoAdvance: Boolean(form.querySelector('[name="pomodoro.autoAdvance"]')?.checked),
        chimeEnabled: form.querySelector('[name="pomodoro.chimeEnabled"]')?.checked !== false,
        tasks: listDrafts.tasks.map((t) => ({ text: t.text, done: Boolean(t.done) })),
        ...(fd.get('pomodoro.modeLabels.focus') !== null ? {
          modeLabels: {
            focus: String(fd.get('pomodoro.modeLabels.focus') || 'CONCENTRACIÓN'),
            shortBreak: String(fd.get('pomodoro.modeLabels.shortBreak') || 'DESCANSO CORTO'),
            longBreak: String(fd.get('pomodoro.modeLabels.longBreak') || 'DESCANSO LARGO'),
          },
        } : {}),
      };
      if (!previewSafe) {
        patch.pomodoro.mode = String(fd.get('pomodoro.mode') || 'focus');
        patch.pomodoro.cycleCurrent = Math.max(1, Number(fd.get('pomodoro.cycleCurrent') || 1));
        patch.pomodoro.focusSeconds = Math.max(60, Number(fd.get('pomodoro.focusMin') || 25) * 60);
        patch.pomodoro.shortBreakSeconds = Math.max(60, Number(fd.get('pomodoro.shortMin') || 5) * 60);
        patch.pomodoro.longBreakSeconds = Math.max(60, Number(fd.get('pomodoro.longMin') || 15) * 60);
      }
    } else if (family === 'speedrun') {
      patch.speedrun = {
        game: String(fd.get('speedrun.game') || ''),
        category: String(fd.get('speedrun.category') || ''),
        pbLabel: String(fd.get('speedrun.pbLabel') || 'PB OBJETIVO'),
        personalBest: String(fd.get('speedrun.personalBest') || ''),
        runnerCam: String(fd.get('speedrun.runnerCam') || ''),
        captureLabel: String(fd.get('speedrun.captureLabel') || 'GAMEPLAY'),
        attemptNumber: Math.max(1, Number(fd.get('speedrun.attemptNumber') || 1)),
        attemptPrefix: String(fd.get('speedrun.attemptPrefix') || 'INTENTO'),
        splitsLabel: String(fd.get('speedrun.splitsLabel') || 'SPLITS'),
        colSplit: String(fd.get('speedrun.colSplit') || 'SEGMENTO'),
        colDelta: String(fd.get('speedrun.colDelta') || 'DELTA'),
        colTime: String(fd.get('speedrun.colTime') || 'TIEMPO'),
        ...(!previewSafe ? { splits: listDrafts.splits.map((s) => ({ name: s.name, time: s.time })) } : {}),
      };
    } else if (family === 'maker' || family === 'print' || family === 'art') {
      const sec = family === 'maker' ? 'maker' : (family === 'print' ? 'print' : 'art');
      const prev = curTexts[sec] || {};
      patch[sec] = {
        projectName: String(fd.get(`${sec}.projectName`) || ''),
        currentPhase: String(fd.get(`${sec}.currentPhase`) || ''),
        currentPhaseIndex: Math.max(0, Number(fd.get(`${sec}.currentPhaseIndex`) || 0)),
        phases: listDrafts.phases.filter((p) => String(p).trim() !== ''),
      };
      if (fd.get(`${sec}.projectPrefix`) !== null) patch[sec].projectPrefix = String(fd.get(`${sec}.projectPrefix`) || '');
      const panelTitle = fd.get(`${sec}.panelTitle`);
      if (panelTitle !== null) patch[sec].panelTitle = String(panelTitle);
      if (family === 'print') {
        patch.print.material = String(fd.get('print.material') || '');
        patch.print.eta = String(fd.get('print.eta') || '');
        if (fd.get('print.progress') !== null) {
          patch.print.progress = Math.max(0, Math.min(100, Number(fd.get('print.progress') || 0)));
        }
        if (fd.get('print.settings') !== null) {
          patch.print.settings = String(fd.get('print.settings') || '');
        }
        if (skey === 'print-design') {
          patch.print.camCorner = String(fd.get('print.camCorner') || curTexts.print?.camCorner || 'br');
          patch.print.camSize = String(fd.get('print.camSize') || curTexts.print?.camSize || 'md');
          patch.print.showCam = fd.get('print.showCam') !== null ? fd.get('print.showCam') !== 'false' : (curTexts.print?.showCam !== false);
        } else {
          patch.print.showAuxView = form.querySelector('[name="print.showAuxView"]')?.checked !== false;
        }
        patch.print.frames = {
          ...(prev.frames || {}),
          ...(fd.get('print.frames.main') !== null ? { main: String(fd.get('print.frames.main')) } : {}),
          face: String(fd.get('print.frames.face') || ''),
          aux: String(fd.get('print.frames.aux') || ''),
        };
      } else if (family === 'maker') {
        patch.maker.detail = String(fd.get('maker.detail') || '');
        patch.maker.specs = String(fd.get('maker.specs') || '');
        patch.maker.eta = String(fd.get('maker.eta') || '');
        if (skey === 'maker-desk') {
          patch.maker.showAuxView = form.querySelector('[name="maker.showAuxView"]')?.checked !== false;
        } else {
          patch.maker.showChatInPc = Boolean(form.querySelector('[name="maker.showChatInPc"]')?.checked);
        }
        patch.maker.frames = {
          ...(prev.frames || {}),
          ...(fd.get('maker.frames.main') !== null ? { main: String(fd.get('maker.frames.main')) } : {}),
          face: String(fd.get('maker.frames.face') || ''),
          aux: String(fd.get('maker.frames.aux') || ''),
        };
      } else {
        patch.art.detail = String(fd.get('art.detail') || '');
        patch.art.canvasLabel = String(fd.get('art.canvasLabel') || '');
        patch.art.faceLabel = String(fd.get('art.faceLabel') || '');
        patch.art.showChatPanel = form.querySelector('[name="art.showChatPanel"]')?.checked !== false;
        patch.art.paletteColors = [0, 1, 2].map((i) => String(fd.get(`art.paletteColors.${i}`) || '').trim());
      }
    } else if (family === 'starting') {
      patch.startingSoon = {
        badgeText: String(fd.get('startingSoon.badgeText') || ''),
        heroTag: String(fd.get('startingSoon.heroTag') || ''),
        title: String(fd.get('startingSoon.title') || ''),
        subtitle: String(fd.get('startingSoon.subtitle') || ''),
        highlight: String(fd.get('startingSoon.highlight') || ''),
        footerNote: String(fd.get('startingSoon.footerNote') || ''),
        liveStatusText: String(fd.get('startingSoon.liveStatusText') || ''),
        agendaTitle: String(fd.get('startingSoon.agendaTitle') || ''),
        agendaItems: listDrafts.agenda.filter((x) => x.trim() !== ''),
        showChatPanel: Boolean(form.querySelector('[name="startingSoon.showChatPanel"]')?.checked),
        autoSwitchObsScene: Boolean(form.querySelector('[name="startingSoon.autoSwitchObsScene"]')?.checked),
        targetObsScene: String(fd.get('startingSoon.targetObsScene') || '').trim(),
        autoSwitchDelaySeconds: Math.max(0, Math.min(30, Number(fd.get('startingSoon.autoSwitchDelaySeconds') ?? 2) || 0)),
        ...(!previewSafe ? { countdownSeconds: Math.max(60, Number(fd.get('startingSoon.minutes') || 5) * 60) } : {}),
      };
    } else if (family === 'brb') {
      patch.beRightBack = {
        title: String(fd.get('beRightBack.title') || ''),
        subtitle: String(fd.get('beRightBack.subtitle') || ''),
        liveStatusText: String(fd.get('beRightBack.liveStatusText') || ''),
        footerNote: String(fd.get('beRightBack.footerNote') || ''),
        phraseIntervalSeconds: Math.max(2, Number(fd.get('beRightBack.phraseIntervalSeconds') || 5)),
        showTimer: form.querySelector('[name="beRightBack.showTimer"]')?.checked !== false,
        showChatPanel: Boolean(form.querySelector('[name="beRightBack.showChatPanel"]')?.checked),
        statusPhrases: listDrafts.phrases.map((x) => x.trim()).filter(Boolean),
        ...(!previewSafe ? { countdownSeconds: Math.max(60, Number(fd.get('beRightBack.minutes') || 5) * 60) } : {}),
      };
      if (skey === 'cozy_brb') {
        patch.cozy = { coffeeBadge: String(fd.get('cozy.coffeeBadge') || '') };
      } else {
        patch.beRightBack.badgeText = String(fd.get('beRightBack.badgeText') || '');
      }
    } else if (family === 'ending') {
      patch.ending = {
        farewellTag: String(fd.get('ending.farewellTag') || ''),
        badgeText: String(fd.get('ending.badgeText') || 'OFFLINE'),
        title: String(fd.get('ending.title') || ''),
        subtitle: String(fd.get('ending.subtitle') || ''),
        farewellMessage: String(fd.get('ending.farewellMessage') || ''),
        nextStream: String(fd.get('ending.nextStream') || ''),
        creditsTitle: String(fd.get('ending.creditsTitle') || 'CRÉDITOS & COMUNIDAD'),
        footerNote: String(fd.get('ending.footerNote') || ''),
        liveStatusText: String(fd.get('ending.liveStatusText') || ''),
        credits: listDrafts.credits.map((x) => x.trim()).filter(Boolean),
      };
      if (skey === 'gamer_ending') {
        patch.victory = { stats: listDrafts.stats.filter((s) => s.label || s.value) };
      }
    } else if (family === 'chat') {
      const showChat = form.querySelector('[name="__chat_show"]')?.checked !== false;
      const side = String(fd.get('chill.chatSide') || 'right');
      patch.chill = {
        chatStatus: String(fd.get('chill.chatStatus') || ''),
        subtitle: String(fd.get('chill.subtitle') || ''),
        topic: String(fd.get('chill.topic') || ''),
        calloutLabel: String(fd.get('chill.calloutLabel') || '💬 PREGUNTA EN DIRECTO'),
        chatSide: side,
      };
      if (skey === 'oss_chatting') {
        patch.oss = {
          showChatPanel: showChat,
          mainCamLabel: String(fd.get('oss.mainCamLabel') || ''),
          newsHeadline: String(fd.get('oss.newsHeadline') || ''),
          topicBadge: String(fd.get('oss.topicBadge') || 'TEMA'),
        };
        patch.chill.chatTitle = String(fd.get('chill.chatTitle') || '');
        patch.chill.footerBadge = String(fd.get('chill.footerBadge') || 'CHARLA EN DIRECTO');
      } else if (skey === 'cozy_cafe') {
        patch.cozy = {
          showChatPanel: showChat,
          cafeCamLabel: String(fd.get('cozy.cafeCamLabel') || ''),
          cafeBadge: String(fd.get('cozy.cafeBadge') || ''),
          chatTitle: String(fd.get('cozy.chatTitle') || ''),
          moodText: String(fd.get('cozy.moodText') || ''),
          musicLabel: String(fd.get('cozy.musicLabel') || ''),
        };
      } else {
        patch.chill.showChatPanel = showChat;
        patch.chill.chatTitle = String(fd.get('chill.chatTitle') || '');
        patch.chill.footerBadge = String(fd.get('chill.footerBadge') || '');
        patch.chill.frames = { ...(curTexts.chill?.frames || {}), main: String(fd.get('chill.frames.main') || '') };
      }
    } else if (family === 'desktop') {
      patch.oss = {
        desktopLayout: String(fd.get('oss.desktopLayout') || curTexts.oss?.desktopLayout || 'pip'),
        camCorner: String(fd.get('oss.camCorner') || curTexts.oss?.camCorner || 'br'),
        camSize: String(fd.get('oss.camSize') || curTexts.oss?.camSize || 'md'),
        showCam: fd.get('oss.showCam') !== null ? fd.get('oss.showCam') !== 'false' : (curTexts.oss?.showCam !== false),
        screenCamLabel: String(fd.get('oss.screenCamLabel') || ''),
        desktopCam: String(fd.get('oss.desktopCam') || ''),
        desktopNote: String(fd.get('oss.desktopNote') || ''),
      };
      patch.chill = { topic: String(fd.get('chill.topic') || '') };
    } else if (family === 'gameplay') {
      patch.game = {
        runTitle: String(fd.get('game.runTitle') || ''),
        tagline: String(fd.get('game.tagline') || ''),
        badgeText: String(fd.get('game.badgeText') || ''),
        camLabel: String(fd.get('game.camLabel') || ''),
        camCorner: String(fd.get('game.camCorner') || curTexts.game?.camCorner || (skey === 'game' ? 'br' : 'bl')),
        camSize: String(fd.get('game.camSize') || curTexts.game?.camSize || 'md'),
        showCam: fd.get('game.showCam') !== null ? fd.get('game.showCam') !== 'false' : (curTexts.game?.showCam !== false),
      };
      if (skey === 'gamer_gameplay') {
        patch.game.runCategory = String(fd.get('game.runCategory') || '');
        patch.game.fps = String(fd.get('game.fps') || '60 FPS');
        patch.game.stats = listDrafts.stats.filter((s) => s.label || s.value);
      }
    } else if (family === 'victory') {
      patch.victory = {
        badgeText: String(fd.get('victory.badgeText') || ''),
        camLabel: String(fd.get('victory.camLabel') || ''),
        title: String(fd.get('victory.title') || ''),
        subtitle: String(fd.get('victory.subtitle') || ''),
        stats: listDrafts.stats.filter((s) => s.label || s.value),
      };
    } else if (family === 'custom' && customDiscoveredFields.length) {
      form.querySelectorAll('[data-custom-key]').forEach((inp) => {
        setByPath(patch, inp.dataset.customKey, inp.value);
      });
    }

    // Recoger campos contextuales adicionales si están presentes en la escena actual
    [
      ['cozy', 'moodText'], ['cozy', 'musicLabel'], ['cozy', 'chatTitle'],
      ['game', 'runTitle'], ['game', 'runCategory'], ['game', 'tagline'], ['game', 'badgeText'],
      ['maker', 'projectPrefix'], ['maker', 'projectName'], ['maker', 'detail'],
      ['maker', 'specs'], ['maker', 'panelTitle'], ['maker', 'currentPhase'],
      ['chill', 'footerBadge'], ['chill', 'topic'], ['chill', 'chatTitle'],
      ['chill', 'chatStatus'], ['chill', 'subtitle'], ['oss', 'topicBadge'],
    ].forEach(([section, key]) => {
      const val = fd.get(`${section}.${key}`);
      if (val !== null) {
        patch[section] = patch[section] || {};
        if (patch[section][key] === undefined) patch[section][key] = String(val);
      }
    });

    return patch;
  };

  // Renderizadores de Listas Dinámicas dentro del formulario
  const renderDynamicLists = (form) => {
    const moveItem = (arr, idx, dir) => {
      const next = idx + dir;
      if (next < 0 || next >= arr.length) return;
      [arr[idx], arr[next]] = [arr[next], arr[idx]];
    };

    const speakersEl = form.querySelector('#sc-list-speakers');
    if (speakersEl) {
      const curCams = Math.max(1, Math.min(8, Number(form.querySelector('input[name="chill.podcastCameras"]')?.value || 2)));
      const activeList = listDrafts.speakers.slice(0, curCams);
      speakersEl.innerHTML = activeList.map((s, i) => `
        <div style="display:flex;gap:6px;align-items:center;">
          <span class="oss-badge" style="min-width:46px;text-align:center;">${s.isHost ? 'HOST' : `#${i + 1}`}</span>
          <input class="oss-input oss-input-sm" style="flex:1.4;" data-spk-field="name" data-idx="${i}" value="${esc(s.name)}" placeholder="Nombre en pantalla">
          ${s.isHost
            ? `<span style="flex:0.9;font-size:11px;color:var(--ui-text-dim);padding:0 6px;">Presentador principal</span>`
            : `<span style="color:var(--ui-text-dim);font-weight:700;" aria-hidden="true">·</span>
               <div style="flex:0.9;display:flex;gap:4px;align-items:center;">
                 <input class="oss-input oss-input-sm" style="flex:1;" data-spk-field="role" data-idx="${i}" value="${esc(s.role)}" placeholder="Opcional (ej: @usuario, Co-Host)">
                 ${String(s.role || '').trim() ? `<button type="button" class="oss-btn oss-btn-sm" data-clear-spk-role="${i}" title="Quitar etiqueta opcional">✕</button>` : ''}
               </div>`}
          ${!s.isHost && curCams > 1 ? `<button type="button" class="oss-btn oss-btn-sm" data-list-del="speakers" data-idx="${i}" title="Quitar cámara #${i + 1}">🗑️</button>` : ''}
        </div>
      `).join('');
      speakersEl.querySelectorAll('[data-clear-spk-role]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.clearSpkRole);
          if (listDrafts.speakers[idx]) listDrafts.speakers[idx].role = '';
          markDirty();
          renderDynamicLists(form);
          sendPreview(buildPatchFromForm(form, { previewSafe: true }));
        });
      });
      speakersEl.querySelectorAll('[data-spk-field]').forEach((inp) => {
        inp.addEventListener('input', () => {
          const idx = Number(inp.dataset.idx);
          const field = inp.dataset.spkField;
          const spk = listDrafts.speakers[idx];
          if (spk) spk[field] = inp.value;
          if (field === 'name' && spk) {
            const shortTxt = speakerShortLabel(spk, idx);
            const vdoTxt = speakerVdoLabel(spk, idx);
            const spkLbl = container.querySelector(`[data-spk-label="${idx}"]`);
            const spotLbl = container.querySelector(`[data-spot-label="${idx}"]`);
            const vdoLbl = container.querySelector(`[data-vdo-slot-label="${idx}"]`);
            if (spkLbl) spkLbl.textContent = shortTxt;
            if (spotLbl) spotLbl.textContent = shortTxt;
            if (vdoLbl) vdoLbl.textContent = vdoTxt;
          }
          markDirty();
          sendPreview(buildPatchFromForm(form, { previewSafe: true }));
        });
      });
    }

    const phasesEl = form.querySelector('#sc-list-phases');
    if (phasesEl) {
      const sec = family === 'maker' ? 'maker' : (family === 'print' ? 'print' : 'art');
      const curPhaseVal = String(form.querySelector(`[name="${sec}.currentPhase"]`)?.value || '').trim().toUpperCase();
      phasesEl.innerHTML = listDrafts.phases.map((p, i) => {
        const isCur = String(p).trim().toUpperCase() === curPhaseVal;
        return `
        <div style="display:flex;gap:5px;align-items:center;">
          <button type="button" class="oss-btn oss-btn-sm ${isCur ? 'oss-btn-primary' : ''}" data-phase-activate="${i}" title="Marcar fase como activa en vivo">●</button>
          <input class="oss-input oss-input-sm" style="flex:1;" data-list-text="phases" data-idx="${i}" value="${esc(p)}">
          <button type="button" class="oss-btn oss-btn-sm" data-list-move="phases" data-dir="-1" data-idx="${i}">▲</button>
          <button type="button" class="oss-btn oss-btn-sm" data-list-move="phases" data-dir="1" data-idx="${i}">▼</button>
          ${listDrafts.phases.length > 1 ? `<button type="button" class="oss-btn oss-btn-sm" data-list-del="phases" data-idx="${i}">🗑️</button>` : ''}
        </div>`;
      }).join('');
      phasesEl.querySelectorAll('[data-phase-activate]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const i = Number(btn.dataset.phaseActivate);
          const val = listDrafts.phases[i];
          const inpPhase = form.querySelector(`[name="${sec}.currentPhase"]`);
          const inpIdx = form.querySelector(`[name="${sec}.currentPhaseIndex"]`);
          if (inpPhase) inpPhase.value = val;
          if (inpIdx) inpIdx.value = String(i);
          await persistPatch(buildPatchFromForm(form), `● Fase activa: ${val}`);
          render();
        });
      });
    }

    const splitsEl = form.querySelector('#sc-list-splits');
    if (splitsEl) {
      splitsEl.innerHTML = listDrafts.splits.map((s, i) => `
        <div style="display:flex;gap:5px;align-items:center;">
          <span class="oss-badge">${i + 1}</span>
          <input class="oss-input oss-input-sm" style="flex:1.6;" data-split-field="name" data-idx="${i}" value="${esc(s.name)}" placeholder="Nombre del Split">
          <input class="oss-input oss-input-sm" style="width:90px;" data-split-field="time" data-idx="${i}" value="${esc(s.time)}" placeholder="04:12">
          <button type="button" class="oss-btn oss-btn-sm" data-list-move="splits" data-dir="-1" data-idx="${i}">▲</button>
          <button type="button" class="oss-btn oss-btn-sm" data-list-move="splits" data-dir="1" data-idx="${i}">▼</button>
          ${listDrafts.splits.length > 1 ? `<button type="button" class="oss-btn oss-btn-sm" data-list-del="splits" data-idx="${i}">🗑️</button>` : ''}
        </div>
      `).join('');
      splitsEl.querySelectorAll('[data-split-field]').forEach((inp) => {
        inp.addEventListener('input', () => {
          listDrafts.splits[Number(inp.dataset.idx)][inp.dataset.splitField] = inp.value;
          markDirty();
        });
      });
    }

    const tasksEl = form.querySelector('#sc-list-tasks');
    if (tasksEl) {
      tasksEl.innerHTML = listDrafts.tasks.map((t, i) => `
        <div style="display:flex;gap:6px;align-items:center;">
          <input type="checkbox" data-task-done="${i}"${t.done ? ' checked' : ''} title="Marcar objetivo completado">
          <input class="oss-input oss-input-sm" style="flex:1;${t.done ? 'text-decoration:line-through;opacity:0.7;' : ''}" data-task-text="${i}" value="${esc(t.text)}" placeholder="Objetivo de estudio...">
          <button type="button" class="oss-btn oss-btn-sm" data-list-del="tasks" data-idx="${i}">🗑️</button>
        </div>
      `).join('');
      tasksEl.querySelectorAll('[data-task-done]').forEach((chk) => {
        chk.addEventListener('change', async () => {
          listDrafts.tasks[Number(chk.dataset.taskDone)].done = chk.checked;
          await persistPatch(buildPatchFromForm(form), '✓ Objetivo actualizado');
          renderDynamicLists(form);
        });
      });
      tasksEl.querySelectorAll('[data-task-text]').forEach((inp) => {
        inp.addEventListener('input', () => {
          listDrafts.tasks[Number(inp.dataset.taskText)].text = inp.value;
          markDirty();
          sendPreview(buildPatchFromForm(form, { previewSafe: true }));
        });
      });
    }

    const statsEl = form.querySelector('#sc-list-stats');
    if (statsEl) {
      statsEl.innerHTML = listDrafts.stats.map((stItem, i) => `
        <div style="display:flex;gap:5px;align-items:center;">
          <input class="oss-input oss-input-sm" style="flex:1;" data-stat-field="label" data-idx="${i}" value="${esc(stItem.label)}" placeholder="Etiqueta (ej: RANGO)">
          <input class="oss-input oss-input-sm" style="flex:1;" data-stat-field="value" data-idx="${i}" value="${esc(stItem.value)}" placeholder="Valor (ej: ORO II)">
          <button type="button" class="oss-btn oss-btn-sm" data-stat-step="-1" data-idx="${i}" title="Restar 1 al primer número">-1</button>
          <button type="button" class="oss-btn oss-btn-sm" data-stat-step="1" data-idx="${i}" title="Sumar 1 al primer número">+1</button>
          <button type="button" class="oss-btn oss-btn-sm" data-list-del="stats" data-idx="${i}">🗑️</button>
        </div>
      `).join('');
      statsEl.querySelectorAll('[data-stat-field]').forEach((inp) => {
        inp.addEventListener('input', () => {
          listDrafts.stats[Number(inp.dataset.idx)][inp.dataset.statField] = inp.value;
          markDirty();
          sendPreview(buildPatchFromForm(form, { previewSafe: true }));
        });
      });
      statsEl.querySelectorAll('[data-stat-step]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const i = Number(btn.dataset.idx);
          const delta = Number(btn.dataset.statStep || 1);
          const nextVal = stepFirstInteger(listDrafts.stats[i]?.value || '0', delta);
          listDrafts.stats[i].value = nextVal;
          const inp = statsEl.querySelector(`[data-stat-field="value"][data-idx="${i}"]`);
          if (inp) inp.value = nextVal;
          await persistPatch(buildPatchFromForm(form), `📊 ${listDrafts.stats[i].label || 'Dato'}: ${nextVal}`);
        });
      });
    }

    [['agenda', '#sc-list-agenda'], ['phrases', '#sc-list-phrases'], ['credits', '#sc-list-credits']].forEach(([key, sel]) => {
      const box = form.querySelector(sel);
      if (!box) return;
      box.innerHTML = listDrafts[key].map((txt, i) => `
        <div style="display:flex;gap:5px;align-items:center;">
          <input class="oss-input oss-input-sm" style="flex:1;" data-list-text="${key}" data-idx="${i}" value="${esc(txt)}">
          <button type="button" class="oss-btn oss-btn-sm" data-list-move="${key}" data-dir="-1" data-idx="${i}">▲</button>
          <button type="button" class="oss-btn oss-btn-sm" data-list-move="${key}" data-dir="1" data-idx="${i}">▼</button>
          <button type="button" class="oss-btn oss-btn-sm" data-list-del="${key}" data-idx="${i}">🗑️</button>
        </div>
      `).join('');
    });

    form.querySelectorAll('[data-list-text]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const key = inp.dataset.listText;
        listDrafts[key][Number(inp.dataset.idx)] = inp.value;
        markDirty();
        if (key !== 'splits') sendPreview(buildPatchFromForm(form, { previewSafe: true }));
      });
    });
    form.querySelectorAll('[data-list-move]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.listMove;
        moveItem(listDrafts[key], Number(btn.dataset.idx), Number(btn.dataset.dir));
        markDirty();
        renderDynamicLists(form);
        sendPreview(buildPatchFromForm(form, { previewSafe: true }));
      });
    });
    form.querySelectorAll('[data-list-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const key = btn.dataset.listDel;
        const idx = Number(btn.dataset.idx);
        if (key === 'speakers') {
          const camInp = form.querySelector('input[name="chill.podcastCameras"]');
          const curCams = Math.max(1, Math.min(8, Number(camInp?.value || 2)));
          if (idx < 1 || curCams <= 1) return;
          listDrafts.speakers.splice(idx, 1);
          while (listDrafts.speakers.length < 8) {
            listDrafts.speakers.push({
              name: `INVITADO ${listDrafts.speakers.length}`,
              role: '',
              state: 'normal',
              isHost: false,
            });
          }
          const nextCams = Math.max(1, curCams - 1);
          if (camInp) camInp.value = String(nextCams);

          const spotInp = form.querySelector('input[name="chill.spotlightSlot"]');
          const curSpot = Number(spotInp?.value || 0);
          if (curSpot === idx + 1) {
            if (spotInp) spotInp.value = '0';
            sendControl('set_spotlight', { slot: 0 });
          } else if (curSpot > idx + 1) {
            const shiftedSpot = curSpot - 1;
            if (spotInp) spotInp.value = String(shiftedSpot);
            sendControl('set_spotlight', { slot: shiftedSpot });
          }

          // Realign per-slot VDO settings after removing slot idx
          for (let j = idx; j < 7; j += 1) {
            const curChk = form.querySelector(`[name="chill.vdoNinja.embedSlots.${j}"]`);
            const nxtChk = form.querySelector(`[name="chill.vdoNinja.embedSlots.${j + 1}"]`);
            if (curChk) curChk.checked = nxtChk ? nxtChk.checked : false;
            const curUrl = form.querySelector(`[name="chill.vdoNinja.customUrls.${j}"]`);
            const nxtUrl = form.querySelector(`[name="chill.vdoNinja.customUrls.${j + 1}"]`);
            if (curUrl) curUrl.value = nxtUrl ? nxtUrl.value : '';
          }
          const lastChk = form.querySelector('[name="chill.vdoNinja.embedSlots.7"]');
          const lastUrl = form.querySelector('[name="chill.vdoNinja.customUrls.7"]');
          if (lastChk) lastChk.checked = false;
          if (lastUrl) lastUrl.value = '';

          await persistPatch(buildPatchFromForm(form), `🎙️ Participante #${idx + 1} quitado (${nextCams}/8 cámaras)`);
          render();
          return;
        }
        listDrafts[key].splice(idx, 1);
        markDirty();
        renderDynamicLists(form);
        if (key !== 'splits') sendPreview(buildPatchFromForm(form, { previewSafe: true }));
      });
    });
  };

  const render = () => {
    if (destroyed) return;
    container.innerHTML = `
      <div class="oss-card" style="display:flex;flex-direction:column;gap:14px;">
        <div class="oss-card-title">
          <span>${esc(meta.title)}</span>
          <span class="oss-badge">${esc(meta.badge)}</span>
        </div>

        <div style="padding:10px 12px;border-radius:10px;border:1px solid color-mix(in srgb,var(--ui-accent,#57d6c4) 35%,transparent);background:color-mix(in srgb,var(--ui-accent,#57d6c4) 6%,transparent);display:flex;flex-direction:column;gap:8px;">
          <div style="font-size:11px;font-weight:800;letter-spacing:0.06em;color:var(--ui-accent,#57d6c4);">⚡ CONTROLES EN DIRECTO (OBS)</div>
          <div id="oss-sc-live-zone" style="display:flex;flex-direction:column;gap:8px;">
            ${renderLiveSectionHtml()}
          </div>
        </div>

        <form id="oss-scene-controls-form" class="oss-sc-form">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <span style="font-size:11px;font-weight:800;letter-spacing:0.06em;color:var(--ui-text-dim);">📝 CONFIGURACIÓN Y TEXTOS (BORRADOR SEGURO)</span>
            <span class="oss-badge" id="oss-sc-dirty-badge"${dirty ? '' : ' hidden'}>● Cambios sin guardar</span>
          </div>
          ${renderDraftSectionHtml()}
          <div style="display:flex;justify-content:flex-end;gap:8px;padding-top:4px;">
            <button type="submit" class="oss-btn oss-btn-primary oss-btn-sm">💾 Guardar Configuración y Textos en OBS</button>
          </div>
        </form>
      </div>
    `;

    const liveZone = container.querySelector('#oss-sc-live-zone');
    const form = container.querySelector('#oss-scene-controls-form');
    renderDynamicLists(form);

    // Debounce de preview solo para textos/opciones visuales (NUNCA resetea relojes ni splits)
    form.addEventListener('input', () => {
      markDirty();
      clearTimeout(previewDebounceTimer);
      previewDebounceTimer = setTimeout(() => {
        if (!destroyed) sendPreview(buildPatchFromForm(form, { previewSafe: true }));
      }, 150);
    });
    form.addEventListener('change', (e) => {
      markDirty();
      if (e.target && e.target.type === 'checkbox') {
        sendPreview(buildPatchFromForm(form, { previewSafe: true }));
      }
    });

    form.querySelectorAll('[data-add-item]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const key = btn.dataset.addItem;
        if (key === 'speakers') {
          const camInp = form.querySelector('input[name="chill.podcastCameras"]');
          const curCams = Math.max(1, Math.min(8, Number(camInp?.value || 2)));
          if (curCams >= 8) {
            showToast('Máximo de 8 cámaras alcanzado', 'error');
            return;
          }
          const nextCams = curCams + 1;
          while (listDrafts.speakers.length < nextCams) {
            listDrafts.speakers.push({
              name: `INVITADO ${listDrafts.speakers.length}`,
              role: '',
              state: 'normal',
              isHost: false,
            });
          }
          if (camInp) camInp.value = String(nextCams);
          await persistPatch(buildPatchFromForm(form), `🎙️ Cámara #${nextCams} añadida (${nextCams}/8)`);
          render();
          return;
        }
        if (key === 'phases') listDrafts.phases.push(`FASE ${listDrafts.phases.length + 1}`);
        else if (key === 'splits') listDrafts.splits.push({ name: `${listDrafts.splits.length + 1}. Nuevo Split`, time: '00:00' });
        else if (key === 'tasks') listDrafts.tasks.push({ text: 'Nuevo objetivo', done: false });
        else if (key === 'stats') listDrafts.stats.push({ label: 'DATO', value: '0' });
        else if (key === 'agenda') listDrafts.agenda.push('Nuevo punto de la escaleta');
        else if (key === 'phrases') listDrafts.phrases.push('Nueva frase en pausa...');
        else if (key === 'credits') listDrafts.credits.push('Gracias a la comunidad');
        markDirty();
        renderDynamicLists(form);
        if (key !== 'splits') sendPreview(buildPatchFromForm(form, { previewSafe: true }));
      });
    });

    // Botones Live (sin confirmación destructiva)
    liveZone.querySelectorAll('[data-sc-cams]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const cams = Math.max(1, Math.min(8, Number(btn.dataset.scCams || 2)));
        form.querySelector('input[name="chill.podcastCameras"]').value = String(cams);
        const spotInp = form.querySelector('input[name="chill.spotlightSlot"]');
        if (spotInp && Number(spotInp.value || 0) > cams) {
          spotInp.value = '0';
          sendControl('set_spotlight', { slot: 0 });
        }
        await persistPatch(buildPatchFromForm(form), `🎙️ Podcast ajustado a ${cams} cámara(s)`);
        render();
      });
    });

    liveZone.querySelectorAll('[data-spk-state]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.dataset.spkIdx);
        const st = btn.dataset.spkState;
        if (listDrafts.speakers[idx]) listDrafts.speakers[idx].state = st;
        sendControl('set_speaker_state', { slotIndex: idx, state: st });
        await persistPatch({ chill: { speakerStates: listDrafts.speakers.map((s) => s.state || 'normal') } }, `🎙️ Estado altavoz actualizado`);
        render();
      });
    });

    liveZone.querySelectorAll('[data-sc-ctrl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.scCtrl;
        sendControl(act, {});
        if (family === 'pomodoro' && (act === 'next_cycle' || act === 'prev_cycle')) {
          const cycInp = form.querySelector('input[name="pomodoro.cycleCurrent"]');
          const cycTot = Number(form.querySelector('input[name="pomodoro.cycleTotal"]')?.value || 4);
          if (cycInp) {
            const curV = Number(cycInp.value || 1);
            const nxt = Math.max(1, Math.min(cycTot, curV + (act === 'next_cycle' ? 1 : -1)));
            cycInp.value = String(nxt);
            curTexts.pomodoro = { ...(curTexts.pomodoro || {}), cycleCurrent: nxt };
            const lbl = liveZone.querySelector('#sc-pomo-cycle-lbl');
            if (lbl) lbl.textContent = `${nxt} / ${cycTot}`;
          }
        } else if (family === 'speedrun' && (act === 'inc_attempt' || act === 'dec_attempt')) {
          const attInp = form.querySelector('input[name="speedrun.attemptNumber"]');
          if (attInp) {
            const delta = act === 'dec_attempt' ? -1 : 1;
            const nextAtt = Math.max(1, Number(attInp.value || 1) + delta);
            attInp.value = String(nextAtt);
            if (!curTexts.speedrun) curTexts.speedrun = {};
            curTexts.speedrun.attemptNumber = nextAtt;
            const lbl = liveZone.querySelector('#sc-sp-att-lbl');
            if (lbl) lbl.textContent = `#${nextAtt}`;
          }
        }
        showToast(`⚡ Comando enviado a OBS: ${act}`);
      });
    });

    liveZone.querySelectorAll('[data-sc-adj]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const delta = Number(btn.dataset.scAdj || 0);
        sendControl('adjust', { delta });
        showToast(`⏱️ Tiempo ajustado ${delta > 0 ? `+${delta}s` : `${delta}s`}`);
      });
    });

    // Botones destructivos con confirmación de 2 clics (Live-Safety)
    liveZone.querySelectorAll('[data-sc-confirm-ctrl]').forEach((btn) => {
      armTwoStepButton(btn, btn.dataset.confirmLabel || '⚠️ ¿Confirmar?', () => {
        const act = btn.dataset.scConfirmCtrl;
        sendControl(act, {});
        showToast(`↺ Acción confirmada en OBS: ${act}`);
      });
    });

    liveZone.querySelectorAll('[data-sc-confirm-zero]').forEach((btn) => {
      armTwoStepButton(btn, btn.dataset.confirmLabel || '⚠️ ¿Poner a 00:00?', () => {
        sendControl('set_time', { seconds: 0 });
        showToast('🔥 ¡Cuenta atrás llevada a 00:00!');
      });
    });

    liveZone.querySelectorAll('[data-custom-ctrl]').forEach((btn) => {
      const act = btn.dataset.customCtrl;
      const confirmLbl = btn.dataset.customConfirm;
      if (confirmLbl) {
        armTwoStepButton(btn, confirmLbl, () => {
          sendControl(act, {});
          showToast(`⚡ Comando enviado a OBS: ${act}`);
        });
      } else {
        btn.addEventListener('click', () => {
          sendControl(act, {});
          showToast(`⚡ Comando enviado a OBS: ${act}`);
        });
      }
    });

    form.querySelectorAll('[data-pick-obs-scene]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const inp = form.querySelector('input[name="startingSoon.targetObsScene"]');
        const chk = form.querySelector('input[name="startingSoon.autoSwitchObsScene"]');
        const name = btn.dataset.pickObsScene || '';
        if (inp) inp.value = name;
        if (chk && !chk.checked) chk.checked = true;
        markDirty();
        showToast(`🎬 Escena destino seleccionada: ${name}`);
      });
    });

    const testObsSwitchBtn = form.querySelector('[data-test-obs-switch]');
    if (testObsSwitchBtn) {
      armTwoStepButton(testObsSwitchBtn, '⚠️ ¿Cambiar escena en OBS ya?', () => {
        const inp = form.querySelector('input[name="startingSoon.targetObsScene"]');
        const sceneName = String(inp?.value || '').trim();
        if (!sceneName) {
          showToast('Escribe o elige primero el nombre de la escena de OBS', 'error');
          inp?.focus();
          return;
        }
        sendControl('switch_obs_scene', { sceneName, force: true });
        showToast(`🎬 Orden de salto enviada a OBS → ${sceneName}`);
      });
    }

    // Spotlight Podcast en directo
    liveZone.querySelectorAll('[data-spotlight-slot]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const slot = Number(btn.dataset.spotlightSlot || 0);
        const inp = form.querySelector('input[name="chill.spotlightSlot"]');
        if (inp) inp.value = String(slot);
        sendControl('set_spotlight', { slot });
        await persistPatch({ chill: { spotlightSlot: slot } }, slot ? `⭐ Spotlight en ponente #${slot}` : '⭐ Spotlight desactivado');
        render();
      });
    });

    // Callout / Pregunta en pantalla en directo (Podcast & Chat)
    const calloutInp = liveZone.querySelector('[data-callout-input]');
    const calloutShowBtn = liveZone.querySelector('[data-callout-show]');
    const calloutHideBtn = liveZone.querySelector('[data-callout-hide]');
    if (calloutShowBtn && calloutInp) {
      calloutShowBtn.addEventListener('click', async () => {
        const text = String(calloutInp.value || '').trim();
        const label = String(form.querySelector('input[name="chill.calloutLabel"]')?.value || '💬 PREGUNTA EN DIRECTO');
        if (!text) {
          showToast('Escribe primero una pregunta o aviso para mostrar en pantalla', 'error');
          calloutInp.focus();
          return;
        }
        sendControl('show_callout', { text, label });
        await persistPatch({ chill: { calloutVisible: true, calloutText: text, calloutLabel: label } }, '📢 Pregunta mostrada en pantalla');
      });
    }
    if (calloutHideBtn) {
      calloutHideBtn.addEventListener('click', async () => {
        sendControl('hide_callout', {});
        await persistPatch({ chill: { calloutVisible: false } }, '✕ Aviso ocultado');
      });
    }

    // Progreso y ETA rápidos de Print
    const applyPrintPct = async (nextPct) => {
      const pct = Math.max(0, Math.min(100, Math.round(nextPct)));
      const inp = form.querySelector('input[name="print.progress"]');
      if (inp) inp.value = String(pct);
      const lbl = liveZone.querySelector('#sc-print-pct-lbl');
      if (lbl) lbl.textContent = `${pct}%`;
      sendControl('set_progress', { progress: pct });
      await persistPatch({ print: { progress: pct } }, `🖨️ Progreso: ${pct}%`);
    };
    liveZone.querySelectorAll('[data-print-pct-delta]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const cur = Number(form.querySelector('input[name="print.progress"]')?.value || 0);
        await applyPrintPct(cur + Number(btn.dataset.printPctDelta || 0));
      });
    });
    liveZone.querySelectorAll('[data-print-pct-set]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await applyPrintPct(Number(btn.dataset.printPctSet || 100));
      });
    });
    liveZone.querySelectorAll('[data-print-eta]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const eta = btn.dataset.printEta;
        const inp = form.querySelector('input[name="print.eta"]');
        if (inp) inp.value = eta;
        await persistPatch(buildPatchFromForm(form), `⏱️ ETA ajustado a ${eta}`);
      });
    });

    // Presets Mood & Música en Cozy Café
    liveZone.querySelectorAll('[data-cafe-mood]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const mood = btn.dataset.cafeMood;
        const music = btn.dataset.cafeMusic;
        const mInp = form.querySelector('input[name="cozy.moodText"]');
        const muInp = form.querySelector('input[name="cozy.musicLabel"]');
        if (mInp) mInp.value = mood;
        if (muInp) muInp.value = music;
        await persistPatch(buildPatchFromForm(form), `☕ Ambiente: ${mood}`);
      });
    });

    liveZone.querySelectorAll('[data-sc-apply-draft-time]').forEach((btn) => {
      armTwoStepButton(btn, '⚠️ ¿Aplicar tiempo ya?', async () => {
        const secName = btn.dataset.scApplyDraftTime;
        const mins = Math.max(1, Number(form.querySelector(`[name="${secName}.minutes"]`)?.value || 5));
        const secs = mins * 60;
        sendControl('set_time', { seconds: secs });
        await persistPatch({ [secName]: { countdownSeconds: secs } }, `⏱️ Reloj fijado en ${mins} minutos`);
      });
    });

    liveZone.querySelectorAll('[data-pomo-mode]').forEach((btn) => {
      armTwoStepButton(btn, '⚠️ ¿Cambiar fase?', async () => {
        const nextMode = btn.dataset.pomoMode;
        form.querySelector('input[name="pomodoro.mode"]').value = nextMode;
        const patch = buildPatchFromForm(form);
        const secs = nextMode === 'shortBreak'
          ? patch.pomodoro.shortBreakSeconds
          : (nextMode === 'longBreak' ? patch.pomodoro.longBreakSeconds : patch.pomodoro.focusSeconds);
        sendControl('set_mode', { mode: nextMode, seconds: secs });
        await persistPatch(patch, `⏱️ Fase Pomodoro cambiada`);
        render();
      });
    });

    liveZone.querySelectorAll('[data-sc-phase]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const phaseVal = btn.dataset.scPhase;
        const idx = Number(btn.dataset.scPhaseIdx || 0);
        const sec = btn.dataset.phaseSec;
        const inp = form.querySelector(`[name="${sec}.currentPhase"]`);
        const inpIdx = form.querySelector(`[name="${sec}.currentPhaseIndex"]`);
        if (inp) inp.value = phaseVal;
        if (inpIdx) inpIdx.value = String(idx);
        await persistPatch(buildPatchFromForm(form), `● Fase activa: ${phaseVal}`);
        render();
      });
    });

    liveZone.querySelectorAll('[data-phase-step]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const step = Number(btn.dataset.phaseStep || 1);
        const sec = btn.dataset.phaseSec;
        if (!listDrafts.phases.length) return;
        const inpIdx = form.querySelector(`[name="${sec}.currentPhaseIndex"]`);
        const curIdx = Number(inpIdx?.value || 0);
        const nextIdx = Math.max(0, Math.min(listDrafts.phases.length - 1, curIdx + step));
        const nextVal = listDrafts.phases[nextIdx];
        const inp = form.querySelector(`[name="${sec}.currentPhase"]`);
        if (inp) inp.value = nextVal;
        if (inpIdx) inpIdx.value = String(nextIdx);
        sendControl(step > 0 ? 'next_phase' : 'prev_phase', { index: nextIdx, phase: nextVal });
        await persistPatch(buildPatchFromForm(form), `● Fase: ${nextVal}`);
        render();
      });
    });

    liveZone.querySelectorAll('[data-pip-corner]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const corner = btn.dataset.pipCorner;
        const prefix = btn.dataset.pipPrefix;
        const cInp = liveZone.querySelector(`input[name="${prefix}.camCorner"]`);
        const sInp = liveZone.querySelector(`input[name="${prefix}.showCam"]`);
        if (cInp) cInp.value = corner;
        if (sInp) sInp.value = 'true';
        sendControl('set_cam_layout', { corner, showCam: true });
        await persistPatch({ [prefix]: { camCorner: corner, showCam: true } }, `📷 PiP movida`);
        render();
      });
    });

    liveZone.querySelectorAll('[data-pip-size]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const size = btn.dataset.pipSize;
        const prefix = btn.dataset.pipPrefix;
        const szInp = liveZone.querySelector(`input[name="${prefix}.camSize"]`);
        const sInp = liveZone.querySelector(`input[name="${prefix}.showCam"]`);
        if (szInp) szInp.value = size;
        if (sInp) sInp.value = 'true';
        sendControl('set_cam_layout', { size, showCam: true });
        await persistPatch({ [prefix]: { camSize: size, showCam: true } }, `📐 Tamaño PiP: ${size.toUpperCase()}`);
        render();
      });
    });

    liveZone.querySelectorAll('[data-pip-toggle]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const prefix = btn.dataset.pipToggle;
        const sInp = liveZone.querySelector(`input[name="${prefix}.showCam"]`);
        const nextShow = sInp ? sInp.value !== 'true' : true;
        if (sInp) sInp.value = nextShow ? 'true' : 'false';
        sendControl('set_cam_layout', { showCam: nextShow });
        await persistPatch({ [prefix]: { showCam: nextShow } }, nextShow ? '👁️ Webcam visible' : '🙈 Webcam oculta');
        render();
      });
    });

    liveZone.querySelectorAll('[data-desktop-layout]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const layout = btn.dataset.desktopLayout;
        const lInp = liveZone.querySelector('input[name="oss.desktopLayout"]');
        if (lInp) lInp.value = layout;
        sendControl('set_cam_layout', { layout });
        await persistPatch({ oss: { desktopLayout: layout } }, `🖥️ Modo Escritorio: ${layout}`);
        render();
      });
    });

    const chatToggleBtn = liveZone.querySelector('[data-chat-toggle-live]');
    if (chatToggleBtn) {
      chatToggleBtn.addEventListener('click', async () => {
        const chk = form.querySelector('[name="__chat_show"]');
        if (chk) chk.checked = !chk.checked;
        await persistPatch(buildPatchFromForm(form), chk?.checked ? '💬 Chat visible en OBS' : '💬 Chat oculto en OBS');
        render();
      });
    }

    const chatSideBtn = liveZone.querySelector('[data-chat-side-toggle]');
    if (chatSideBtn) {
      chatSideBtn.addEventListener('click', async () => {
        const inp = form.querySelector('input[name="chill.chatSide"]');
        const nextSide = inp?.value === 'left' ? 'right' : 'left';
        if (inp) inp.value = nextSide;
        await persistPatch(buildPatchFromForm(form), `⇄ Chat movido a la ${nextSide === 'left' ? 'izquierda' : 'derecha'}`);
        render();
      });
    }

    form.querySelectorAll('[data-draft-mins]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mins = btn.dataset.draftMins;
        const sec = btn.dataset.draftSec;
        const inp = form.querySelector(`input[name="${sec}.minutes"]`);
        if (inp) inp.value = String(mins);
        markDirty();
        showToast(`📝 Borrador ajustado a ${mins} min (no reinicia el reloj en directo)`);
      });
    });

    form.querySelectorAll('[data-fps-preset]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const fpsVal = btn.dataset.fpsPreset;
        const inp = form.querySelector('input[name="game.fps"]');
        if (inp) inp.value = fpsVal;
        markDirty();
        await persistPatch(buildPatchFromForm(form), `🎮 FPS actualizados a ${fpsVal}`);
        render();
      });
    });

    // VDO.Ninja Studio (Podcast)
    const getLiveVdoCfg = () => ({
      enabled: Boolean(form.querySelector('[name="chill.vdoNinja.enabled"]')?.checked),
      room: sanitizeVdoRoom(form.querySelector('[name="chill.vdoNinja.room"]')?.value),
      password: String(form.querySelector('[name="chill.vdoNinja.password"]')?.value || ''),
      quality: form.querySelector('[name="chill.vdoNinja.quality"]')?.value === '720p' ? '720p' : '1080p',
      proAudio: Boolean(form.querySelector('[name="chill.vdoNinja.proAudio"]')?.checked),
    });

    const ensureRoomSlug = () => {
      const inp = form.querySelector('[name="chill.vdoNinja.room"]');
      let slug = sanitizeVdoRoom(inp?.value);
      if (!slug && inp) {
        slug = `oss-pod-${Math.random().toString(36).slice(2, 7)}`;
        inp.value = slug;
        markDirty();
      }
      return slug;
    };

    const genRoomBtn = form.querySelector('[data-vdo-gen-room]');
    if (genRoomBtn) {
      genRoomBtn.addEventListener('click', async () => {
        const inp = form.querySelector('[name="chill.vdoNinja.room"]');
        const slug = `oss-pod-${Math.random().toString(36).slice(2, 8)}`;
        if (inp) inp.value = slug;
        await persistPatch(buildPatchFromForm(form), `🎲 Sala VDO.Ninja generada: ${slug}`);
        render();
      });
    }

    const dirBtn = form.querySelector('[data-vdo-open-director]');
    if (dirBtn) {
      dirBtn.addEventListener('click', () => {
        ensureRoomSlug();
        const urls = buildVdoUrls(getLiveVdoCfg(), 0);
        if (urls.directorUrl) window.open(urls.directorUrl, '_blank', 'noopener,noreferrer');
      });
    }

    form.querySelectorAll('[data-vdo-copy-url]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ensureRoomSlug();
        const urls = buildVdoUrls(getLiveVdoCfg(), 0);
        copyTextWithButtonFeedback(btn, urls.roomInviteUrl, '📋 Enlace general de sala VDO.Ninja copiado');
      });
    });

    form.querySelectorAll('[data-vdo-copy-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.vdoCopySlot || 0);
        const kind = btn.dataset.vdoKind === 'view' ? 'view' : 'push';
        ensureRoomSlug();
        const cfg = getLiveVdoCfg();
        const label = listDrafts.speakers[idx]?.name || (idx === 0 ? 'Host' : `Invitado ${idx}`);
        const urls = buildVdoUrls(cfg, idx, label);
        const url = kind === 'view' ? urls.viewUrl : urls.pushUrl;
        copyTextWithButtonFeedback(
          btn,
          url,
          kind === 'view' ? `📺 URL OBS copiada (${label})` : `📋 Enlace de invitación copiado (${label})`,
        );
      });
    });

    // Art Studio 3-color palette pickers
    form.querySelectorAll('[data-art-swatch]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const idx = Number(inp.dataset.artSwatch);
        const hidden = form.querySelector(`input[name="art.paletteColors.${idx}"]`);
        if (hidden) hidden.value = inp.value;
        markDirty();
        sendPreview(buildPatchFromForm(form, { previewSafe: true }));
      });
    });

    const artResetBtn = form.querySelector('[data-art-palette-reset]');
    if (artResetBtn) {
      artResetBtn.addEventListener('click', async () => {
        [0, 1, 2].forEach((i) => {
          const h = form.querySelector(`input[name="art.paletteColors.${i}"]`);
          if (h) h.value = '';
        });
        await persistPatch(buildPatchFromForm(form), '🎨 Paleta sincronizada con el tema activo');
        render();
      });
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      await persistPatch(buildPatchFromForm(form));
    });

    queryCustomFields();
  };

  render();

  return {
    destroy() {
      destroyed = true;
      clearTimeout(previewDebounceTimer);
      window.removeEventListener('message', onFieldReply);
    },
    refresh(nextTexts) {
      if (nextTexts) {
        curTexts = JSON.parse(JSON.stringify(nextTexts));
        syncListDraftsFromCurTexts();
      }
      render();
    },
  };
}
