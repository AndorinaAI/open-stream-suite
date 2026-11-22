/**
 * OPEN STREAM SUITE v5 — Controles Dedicados por Escena (app/ui/scene-controls.js)
 * Muestra dinámicamente las funciones y controles propios de la escena seleccionada.
 */
import { OverlayTextsAPI, esc, showToast } from './api-client.js';

export function detectSceneFamily(scene) {
  if (!scene) return 'custom';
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
  podcast: { title: '🎙️ Controles de Podcast / Entrevista', badge: '2-4 CÁMARAS' },
  pomodoro: { title: '⏱️ Controles de Estudio Pomodoro', badge: 'RELOJ EN VIVO' },
  speedrun: { title: '🏁 Controles de Speedrun & Splits', badge: 'CRONÓMETRO + SPLITS' },
  maker: { title: '🛠️ Controles de Taller Maker', badge: 'FASES DEL PROYECTO' },
  print: { title: '🖨️ Controles de Corte / Impresión', badge: 'FASES DE TRABAJO' },
  art: { title: '🎨 Controles de Estudio de Arte', badge: 'OBRA Y FASE' },
  starting: { title: '🌅 Controles de Starting Soon', badge: 'CUENTA ATRÁS' },
  brb: { title: '☕ Controles de Pausa / BRB', badge: 'PAUSA + FRASES' },
  ending: { title: '🌙 Controles de Fin de Stream', badge: 'CRÉDITOS' },
  chat: { title: '💬 Controles de Charla & Chat', badge: 'LAYOUT CHAT' },
  gameplay: { title: '🎮 Controles de Gameplay HUD', badge: 'MODO JUEGO' },
  desktop: { title: '🖥️ Controles de Escritorio Compartido', badge: 'TITULAR Y CÁMARA' },
  victory: { title: '🏆 Controles de Pantalla Victoria', badge: 'CLUTCH' },
  custom: { title: '🎬 Controles de Escena', badge: 'CANAL' },
};

const DEFAULT_SPLITS = [
  { name: '1. Prólogo / Intro', time: '04:12' },
  { name: '2. Sector Central', time: '16:40' },
  { name: '3. Jefes Finales', time: '34:05' },
  { name: '4. Meta Final', time: '42:18' },
];

function parseLines(raw) {
  return String(raw || '').split('\n').map((s) => s.trim()).filter(Boolean);
}

function parseSplitsText(raw) {
  return parseLines(raw).map((line) => {
    const idx = line.indexOf('|');
    if (idx === -1) return { name: line, time: '' };
    return {
      name: line.slice(0, idx).trim(),
      time: line.slice(idx + 1).trim(),
    };
  });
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
        <p style="font-size:12px;color:var(--ui-text-dim);margin:0;">Elige arriba una escena real (ej. Podcast, Pomodoro, Speedrun, Taller Maker, Starting Soon...) para ver y controlar sus funciones en directo.</p>
      </div>
    `;
    return { destroy() {}, refresh() {} };
  }

  let destroyed = false;
  let curTexts = JSON.parse(JSON.stringify(overlayTexts || {}));
  const family = detectSceneFamily(scene);
  const meta = FAMILY_META[family] || FAMILY_META.custom;

  const getIframe = () => (typeof getPreviewIframe === 'function' ? getPreviewIframe() : getPreviewIframe);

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
        iframe.contentWindow.postMessage({ type: 'oss:scene-control', sceneKey: scene.key, action, params: payloadParams }, window.location.origin);
      } catch (_) {}
    }
    OverlayTextsAPI.control(scene.key, action, payloadParams).catch(() => {});
  };

  const persistPatch = async (patch, toastMsg = '✓ Cambios aplicados en directo para OBS') => {
    try {
      const res = await OverlayTextsAPI.save(patch);
      if (res?.texts) curTexts = res.texts;
      sendPreview(curTexts);
      if (typeof onTextsUpdated === 'function') onTextsUpdated(curTexts);
      if (toastMsg) showToast(toastMsg);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const renderFamilyBody = () => {
    const cl = curTexts.chill || {};
    const oss = curTexts.oss || {};
    const mk = curTexts.maker || {};
    const pr = curTexts.print || {};
    const st = curTexts.startingSoon || {};
    const brb = curTexts.beRightBack || {};
    const ed = curTexts.ending || {};
    const pm = curTexts.pomodoro || {};
    const sp = curTexts.speedrun || {};
    const gm = curTexts.game || {};
    const art = curTexts.art || {};
    const cz = curTexts.cozy || {};
    const vic = curTexts.victory || {};

    if (family === 'podcast') {
      const cams = Math.max(2, Math.min(4, Number(cl.podcastCameras || 2)));
      const guests = Array.isArray(cl.guestNameplates) ? cl.guestNameplates : ['INVITADO 1', 'INVITADO 2', 'INVITADO 3'];
      return `
        <div class="oss-field">
          <label class="oss-label">Número de Cámaras</label>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${[2, 3, 4].map((n) => `
              <button type="button" class="oss-btn oss-btn-sm ${cams === n ? 'oss-btn-primary' : ''}" data-sc-cams="${n}">
                🎙️ ${n} Cámaras
              </button>
            `).join('')}
          </div>
          <input type="hidden" name="chill.podcastCameras" value="${cams}">
        </div>
        <div class="oss-grid-2">
          <div class="oss-field">
            <label class="oss-label">Título del Podcast</label>
            <input class="oss-input" name="chill.podcastTitle" value="${esc(cl.podcastTitle || 'OPEN STREAM PODCAST')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Subtítulo Barra Inferior</label>
            <input class="oss-input" name="chill.subtitle" value="${esc(cl.subtitle || '')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Rótulo Host</label>
            <input class="oss-input" name="oss.podcastHost" value="${esc(oss.podcastHost || 'HOST')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Invitado 1</label>
            <input class="oss-input" name="guest.0" value="${esc(guests[0] || 'INVITADO 1')}">
          </div>
          <div class="oss-field" data-guest-slot="2" ${cams < 3 ? 'style="display:none;"' : ''}>
            <label class="oss-label">Invitado 2</label>
            <input class="oss-input" name="guest.1" value="${esc(guests[1] || 'INVITADO 2')}">
          </div>
          <div class="oss-field" data-guest-slot="3" ${cams < 4 ? 'style="display:none;"' : ''}>
            <label class="oss-label">Invitado 3</label>
            <input class="oss-input" name="guest.2" value="${esc(guests[2] || 'INVITADO 3')}">
          </div>
        </div>
      `;
    }

    if (family === 'pomodoro') {
      const mode = String(pm.mode || 'focus');
      const focusMin = Math.max(1, Math.round(Number(pm.focusSeconds || 1500) / 60));
      const shortMin = Math.max(1, Math.round(Number(pm.shortBreakSeconds || 300) / 60));
      const longMin = Math.max(1, Math.round(Number(pm.longBreakSeconds || 900) / 60));
      return `
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" data-sc-ctrl="start">▶ Iniciar</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-ctrl="pause">⏸ Pausar</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-ctrl="reset">↺ Reiniciar</button>
        </div>
        <div class="oss-field">
          <label class="oss-label">Modo del Ciclo</label>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="oss-btn oss-btn-sm ${mode === 'focus' ? 'oss-btn-primary' : ''}" data-pomo-mode="focus">🎯 Concentración</button>
            <button type="button" class="oss-btn oss-btn-sm ${mode === 'shortBreak' ? 'oss-btn-primary' : ''}" data-pomo-mode="shortBreak">☕ Descanso Corto</button>
            <button type="button" class="oss-btn oss-btn-sm ${mode === 'longBreak' ? 'oss-btn-primary' : ''}" data-pomo-mode="longBreak">🛋️ Descanso Largo</button>
          </div>
          <input type="hidden" name="pomodoro.mode" value="${esc(mode)}">
        </div>
        <div class="oss-grid-3">
          <div class="oss-field">
            <label class="oss-label">Min. Concentración</label>
            <input type="number" min="1" max="180" class="oss-input" name="pomodoro.focusMin" value="${focusMin}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Min. Descanso Corto</label>
            <input type="number" min="1" max="60" class="oss-input" name="pomodoro.shortMin" value="${shortMin}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Min. Descanso Largo</label>
            <input type="number" min="1" max="90" class="oss-input" name="pomodoro.longMin" value="${longMin}">
          </div>
        </div>
        <div class="oss-grid-2">
          <div class="oss-field">
            <label class="oss-label">Tarea Actual</label>
            <input class="oss-input" name="pomodoro.taskName" value="${esc(pm.taskName || '')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Título del Panel</label>
            <input class="oss-input" name="pomodoro.panelTitle" value="${esc(pm.panelTitle || 'CICLO POMODORO')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Rótulo Cámara</label>
            <input class="oss-input" name="cozy.studyCamLabel" value="${esc(cz.studyCamLabel || 'ESTUDIO LO-FI')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Subtítulo Superior</label>
            <input class="oss-input" name="chill.subtitle" value="${esc(cl.subtitle || '')}">
          </div>
        </div>
      `;
    }

    if (family === 'speedrun') {
      const splits = Array.isArray(sp.splits) && sp.splits.length ? sp.splits : DEFAULT_SPLITS;
      const curIdx = Math.max(0, Math.min(splits.length - 1, Number(sp.currentSplit || 0)));
      const splitsText = splits.map((s) => (s.time ? `${s.name} | ${s.time}` : s.name)).join('\n');
      return `
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" data-sc-ctrl="start">▶ Start Run</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-ctrl="pause">⏸ Pausa</button>
          <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" data-sc-ctrl="next_split">🚩 Siguiente Split</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-ctrl="prev_split">◀ Split Anterior</button>
          <button type="button" class="oss-btn oss-btn-danger oss-btn-sm" data-sc-ctrl="reset">↺ Reset Run</button>
        </div>
        <div class="oss-grid-2">
          <div class="oss-field">
            <label class="oss-label">Juego</label>
            <input class="oss-input" name="speedrun.game" value="${esc(sp.game || 'SPEEDRUN')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Categoría</label>
            <input class="oss-input" name="speedrun.category" value="${esc(sp.category || 'ANY% GLITCHLESS')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Récord Personal (PB)</label>
            <input class="oss-input" name="game.personalBest" value="${esc(gm.personalBest || '00:42:18')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Split Activo</label>
            <select class="oss-select" name="speedrun.currentSplit">
              ${splits.map((s, idx) => `<option value="${idx}"${idx === curIdx ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="oss-field">
          <label class="oss-label">Rótulo Cámara Runner</label>
          <input class="oss-input" name="speedrun.runnerCam" value="${esc(sp.runnerCam || 'RUNNER')}">
        </div>
        <div class="oss-field">
          <label class="oss-label">Lista de Splits (Nombre | Tiempo, uno por línea)</label>
          <textarea class="oss-textarea" rows="4" name="speedrun.splitsText">${esc(splitsText)}</textarea>
        </div>
      `;
    }

    if (family === 'maker' || family === 'print') {
      const sec = family;
      const data = sec === 'maker' ? mk : pr;
      const phases = Array.isArray(data.phases) && data.phases.length ? data.phases : ['01 INICIO', '02 PROCESO', '03 FIN'];
      const curPhase = String(data.currentPhase || phases[0] || '');
      const hasAuxCam = scene.key === 'maker-desk' || scene.key === 'print-machine';
      return `
        <div class="oss-field">
          <label class="oss-label">Fase Actual en Directo (1 clic)</label>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${phases.map((p) => `
              <button type="button" class="oss-btn oss-btn-sm ${String(p).trim().toUpperCase() === curPhase.trim().toUpperCase() ? 'oss-btn-primary' : ''}" data-sc-phase="${esc(p)}" data-phase-sec="${sec}">
                ● ${esc(p)}
              </button>
            `).join('')}
          </div>
          <input type="hidden" name="${sec}.currentPhase" value="${esc(curPhase)}">
        </div>
        ${hasAuxCam ? `
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer;">
            <input type="checkbox" name="${sec}.showAuxView" ${data.showAuxView !== false ? 'checked' : ''}>
            Mostrar cámara auxiliar / terminal
          </label>
        ` : ''}
        <div class="oss-grid-2">
          <div class="oss-field">
            <label class="oss-label">${sec === 'maker' ? 'Proyecto Maker' : 'Trabajo Actual'}</label>
            <input class="oss-input" name="${sec}.projectName" value="${esc(data.projectName || '')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">${sec === 'maker' ? 'Detalle Técnico' : 'Material / Filamento'}</label>
            <input class="oss-input" name="${sec}.${sec === 'maker' ? 'detail' : 'material'}" value="${esc(sec === 'maker' ? (data.detail || '') : (data.material || ''))}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Título del Panel</label>
            <input class="oss-input" name="${sec}.panelTitle" value="${esc(data.panelTitle || '')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Rótulo Cámara Cara</label>
            <input class="oss-input" name="${sec}.frames.face" value="${esc(data.frames?.face || 'STREAMER')}">
          </div>
          ${hasAuxCam ? `
            <div class="oss-field">
              <label class="oss-label">Rótulo Cámara Principal</label>
              <input class="oss-input" name="${sec}.frames.main" value="${esc(data.frames?.main || '')}">
            </div>
            <div class="oss-field">
              <label class="oss-label">Rótulo Cámara Auxiliar</label>
              <input class="oss-input" name="${sec}.frames.aux" value="${esc(data.frames?.aux || '')}">
            </div>
          ` : ''}
        </div>
        <div class="oss-field">
          <label class="oss-label">Lista de Fases (una por línea)</label>
          <textarea class="oss-textarea" rows="3" name="${sec}.phasesText">${esc(phases.join('\n'))}</textarea>
        </div>
      `;
    }

    if (family === 'art') {
      const artPhases = ['BOCETO', 'LINEART', 'COLOR', 'SOMBRAS', 'DETALLES'];
      const curArtPhase = String(art.currentPhase || 'BOCETO');
      return `
        <div class="oss-field">
          <label class="oss-label">Fase Artística Rápida</label>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${artPhases.map((p) => `
              <button type="button" class="oss-btn oss-btn-sm ${curArtPhase.toUpperCase() === p ? 'oss-btn-primary' : ''}" data-sc-phase="${p}" data-phase-sec="art">
                ${p}
              </button>
            `).join('')}
          </div>
        </div>
        <div class="oss-grid-2">
          <div class="oss-field">
            <label class="oss-label">Obra Actual</label>
            <input class="oss-input" name="art.projectName" value="${esc(art.projectName || '')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Fase (Editable)</label>
            <input class="oss-input" name="art.currentPhase" value="${esc(curArtPhase)}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Técnica / Detalle</label>
            <input class="oss-input" name="art.detail" value="${esc(art.detail || '')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Título Panel</label>
            <input class="oss-input" name="art.panelTitle" value="${esc(art.panelTitle || 'OBRA ACTUAL')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Rótulo Lienzo</label>
            <input class="oss-input" name="art.canvasLabel" value="${esc(art.canvasLabel || 'MESA DE ARTE / LIENZO')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Rótulo Artista</label>
            <input class="oss-input" name="art.faceLabel" value="${esc(art.faceLabel || 'ARTISTA')}">
          </div>
        </div>
      `;
    }

    if (family === 'starting') {
      const mins = Math.max(1, Math.round(Number(st.countdownSeconds || 300) / 60));
      return `
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" data-sc-ctrl="start">▶ Iniciar</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-ctrl="pause">⏸ Pausar</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-ctrl="reset">↺ Reiniciar</button>
          <span style="width:1px;height:18px;background:var(--ui-border);"></span>
          ${[3, 5, 10, 15].map((m) => `
            <button type="button" class="oss-btn oss-btn-sm ${mins === m ? 'oss-btn-primary' : ''}" data-cd-preset="${m * 60}" data-cd-sec="startingSoon">${m} min</button>
          `).join('')}
        </div>
        <div class="oss-grid-2">
          <div class="oss-field">
            <label class="oss-label">Duración (minutos)</label>
            <input type="number" min="1" max="120" class="oss-input" name="startingSoon.minutes" value="${mins}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Badge Estado</label>
            <input class="oss-input" name="startingSoon.badgeText" value="${esc(st.badgeText || 'STARTING SOON')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Título Principal</label>
            <input class="oss-input" name="startingSoon.title" value="${esc(st.title || '')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Subtítulo</label>
            <input class="oss-input" name="startingSoon.subtitle" value="${esc(st.subtitle || '')}">
          </div>
        </div>
      `;
    }

    if (family === 'brb') {
      const mins = Math.max(1, Math.round(Number(brb.countdownSeconds || 300) / 60));
      const phrases = Array.isArray(brb.statusPhrases) ? brb.statusPhrases : [];
      return `
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" data-sc-ctrl="start">▶ Iniciar</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-ctrl="pause">⏸ Pausar</button>
          <button type="button" class="oss-btn oss-btn-sm" data-sc-ctrl="reset">↺ Reiniciar</button>
          <span style="width:1px;height:18px;background:var(--ui-border);"></span>
          ${[3, 5, 10].map((m) => `
            <button type="button" class="oss-btn oss-btn-sm ${mins === m ? 'oss-btn-primary' : ''}" data-cd-preset="${m * 60}" data-cd-sec="beRightBack">${m} min</button>
          `).join('')}
        </div>
        <div class="oss-grid-3">
          <div class="oss-field">
            <label class="oss-label">Duración (min)</label>
            <input type="number" min="1" max="120" class="oss-input" name="beRightBack.minutes" value="${mins}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Rotación Frases (seg)</label>
            <input type="number" min="2" max="60" class="oss-input" name="beRightBack.phraseIntervalSeconds" value="${Number(brb.phraseIntervalSeconds || 5)}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Badge Pausa</label>
            <input class="oss-input" name="beRightBack.badgeText" value="${esc(brb.badgeText || 'PAUSA TÉCNICA')}">
          </div>
        </div>
        <div class="oss-grid-2">
          <div class="oss-field">
            <label class="oss-label">Título Pausa</label>
            <input class="oss-input" name="beRightBack.title" value="${esc(brb.title || 'YA VUELVO')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Subtítulo</label>
            <input class="oss-input" name="beRightBack.subtitle" value="${esc(brb.subtitle || '')}">
          </div>
        </div>
        <div class="oss-field">
          <label class="oss-label">Frases Rotativas (una por línea)</label>
          <textarea class="oss-textarea" rows="3" name="beRightBack.phrasesText">${esc(phrases.join('\n'))}</textarea>
        </div>
      `;
    }

    if (family === 'ending') {
      const credits = Array.isArray(ed.credits) ? ed.credits : [];
      return `
        <div class="oss-grid-2">
          <div class="oss-field">
            <label class="oss-label">Título Final</label>
            <input class="oss-input" name="ending.title" value="${esc(ed.title || 'STREAM FINALIZADO')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Badge Estado</label>
            <input class="oss-input" name="ending.badgeText" value="${esc(ed.badgeText || 'OFFLINE')}">
          </div>
        </div>
        <div class="oss-field">
          <label class="oss-label">Subtítulo</label>
          <input class="oss-input" name="ending.subtitle" value="${esc(ed.subtitle || '')}">
        </div>
        <div class="oss-field">
          <label class="oss-label">Créditos / Agradecimientos (uno por línea)</label>
          <textarea class="oss-textarea" rows="4" name="ending.creditsText">${esc(credits.join('\n'))}</textarea>
        </div>
      `;
    }

    if (family === 'chat') {
      const showChat = oss.showChatPanel !== false && cl.showChatPanel !== false && cz.showChatPanel !== false;
      const camField = scene.key === 'cozy_cafe' ? 'cozy.cafeCamLabel' : (scene.key === 'chill' ? 'chill.frames.main' : 'oss.mainCamLabel');
      const camVal = scene.key === 'cozy_cafe' ? (cz.cafeCamLabel || 'CÁMARA PRINCIPAL') : (scene.key === 'chill' ? (cl.frames?.main || 'CÁMARA PRINCIPAL') : (oss.mainCamLabel || 'CÁMARA PRINCIPAL'));
      return `
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
          <input type="checkbox" name="oss.showChatPanel" ${showChat ? 'checked' : ''}>
          Mostrar columna lateral de chat (si se desmarca, la cámara se expande al 100%)
        </label>
        <div class="oss-grid-2">
          <div class="oss-field">
            <label class="oss-label">Tema Charla / Barra Inferior</label>
            <input class="oss-input" name="chill.topic" value="${esc(cl.topic || '')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Rótulo Cámara</label>
            <input class="oss-input" name="${camField}" value="${esc(camVal)}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Título Columna Chat</label>
            <input class="oss-input" name="${scene.key === 'cozy_cafe' ? 'cozy.chatTitle' : 'chill.chatTitle'}" value="${esc(scene.key === 'cozy_cafe' ? (cz.chatTitle || 'CAFÉ & CHAT') : (cl.chatTitle || 'CHAT DEL STREAM'))}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Estado Chat</label>
            <input class="oss-input" name="chill.chatStatus" value="${esc(cl.chatStatus || 'CONECTADO A TWITCH')}">
          </div>
        </div>
      `;
    }

    if (family === 'gameplay') {
      return `
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <span style="font-size:11px;color:var(--ui-text-dim);">FPS Rápido:</span>
          ${['60 FPS', '120 FPS', '240 FPS'].map((fps) => `
            <button type="button" class="oss-btn oss-btn-sm ${String(gm.fps || '') === fps ? 'oss-btn-primary' : ''}" data-fps-preset="${fps}">${fps}</button>
          `).join('')}
        </div>
        <div class="oss-grid-2">
          <div class="oss-field">
            <label class="oss-label">Badge Modo Juego</label>
            <input class="oss-input" name="game.badgeText" value="${esc(gm.badgeText || 'GAME MODE')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Categoría / Run</label>
            <input class="oss-input" name="game.runCategory" value="${esc(gm.runCategory || 'ANY%')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">FPS</label>
            <input class="oss-input" name="game.fps" value="${esc(gm.fps || '60 FPS')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Rótulo Webcam</label>
            <input class="oss-input" name="game.camLabel" value="${esc(gm.camLabel || 'STREAMER')}">
          </div>
        </div>
        <div class="oss-field">
          <label class="oss-label">Subtítulo Gameplay</label>
          <input class="oss-input" name="game.tagline" value="${esc(gm.tagline || 'MODO JUEGO / GAMEPLAY')}">
        </div>
      `;
    }

    if (family === 'desktop') {
      return `
        <div class="oss-grid-2">
          <div class="oss-field">
            <label class="oss-label">Titular Superior</label>
            <input class="oss-input" name="oss.newsHeadline" value="${esc(oss.newsHeadline || 'BIENVENIDOS AL DIRECTO')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Rótulo Webcam</label>
            <input class="oss-input" name="oss.desktopCam" value="${esc(oss.desktopCam || 'WEBCAM')}">
          </div>
        </div>
        <div class="oss-field">
          <label class="oss-label">Barra Inferior / Tema</label>
          <input class="oss-input" name="chill.topic" value="${esc(cl.topic || '')}">
        </div>
      `;
    }

    if (family === 'victory') {
      return `
        <div class="oss-grid-2">
          <div class="oss-field">
            <label class="oss-label">Título Victoria</label>
            <input class="oss-input" name="victory.title" value="${esc(vic.title || '¡VICTORIA!')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Subtítulo</label>
            <input class="oss-input" name="victory.subtitle" value="${esc(vic.subtitle || '')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Badge Trofeo</label>
            <input class="oss-input" name="game.badgeText" value="${esc(gm.badgeText || 'CLUTCH GG')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Rótulo Webcam</label>
            <input class="oss-input" name="victory.camLabel" value="${esc(vic.camLabel || 'STREAMER')}">
          </div>
        </div>
      `;
    }

    return `<p style="font-size:12px;color:var(--ui-text-dim);margin:0;">Escena de pack externo: ajusta aquí los textos globales del canal o cambia su apariencia física y colores.</p>`;
  };

  const buildPatchFromForm = (formEl) => {
    const fd = new FormData(formEl);
    const ch = curTexts.channel || {};
    const patch = {
      channel: {
        ...ch,
        name: fd.get('channel.name') ?? ch.name,
        tagline: fd.get('channel.tagline') ?? ch.tagline,
        liveText: fd.get('channel.liveText') ?? ch.liveText,
      },
    };

    if (family === 'podcast') {
      patch.chill = {
        ...(curTexts.chill || {}),
        podcastCameras: Number(fd.get('chill.podcastCameras') || 2),
        podcastTitle: fd.get('chill.podcastTitle'),
        subtitle: fd.get('chill.subtitle'),
        guestNameplates: [fd.get('guest.0') || 'INVITADO 1', fd.get('guest.1') || 'INVITADO 2', fd.get('guest.2') || 'INVITADO 3'],
      };
      patch.oss = { ...(curTexts.oss || {}), podcastHost: fd.get('oss.podcastHost') };
    } else if (family === 'pomodoro') {
      const fMin = Math.max(1, Number(fd.get('pomodoro.focusMin') || 25));
      const sMin = Math.max(1, Number(fd.get('pomodoro.shortMin') || 5));
      const lMin = Math.max(1, Number(fd.get('pomodoro.longMin') || 15));
      patch.pomodoro = {
        ...(curTexts.pomodoro || {}),
        mode: fd.get('pomodoro.mode') || 'focus',
        focusSeconds: Math.round(fMin * 60),
        shortBreakSeconds: Math.round(sMin * 60),
        longBreakSeconds: Math.round(lMin * 60),
        taskName: fd.get('pomodoro.taskName'),
        panelTitle: fd.get('pomodoro.panelTitle'),
      };
      patch.cozy = { ...(curTexts.cozy || {}), studyCamLabel: fd.get('cozy.studyCamLabel') };
      patch.chill = { ...(curTexts.chill || {}), subtitle: fd.get('chill.subtitle') };
    } else if (family === 'speedrun') {
      const splits = parseSplitsText(fd.get('speedrun.splitsText'));
      patch.speedrun = {
        ...(curTexts.speedrun || {}),
        game: fd.get('speedrun.game'),
        category: fd.get('speedrun.category'),
        runnerCam: fd.get('speedrun.runnerCam'),
        currentSplit: Number(fd.get('speedrun.currentSplit') || 0),
        splits: splits.length ? splits : DEFAULT_SPLITS,
      };
      patch.game = { ...(curTexts.game || {}), personalBest: fd.get('game.personalBest') };
    } else if (family === 'maker' || family === 'print') {
      const baseSec = curTexts[family] || {};
      const phases = parseLines(fd.get(`${family}.phasesText`));
      patch[family] = {
        ...baseSec,
        projectName: fd.get(`${family}.projectName`),
        currentPhase: fd.get(`${family}.currentPhase`),
        panelTitle: fd.get(`${family}.panelTitle`),
        phases: phases.length ? phases : baseSec.phases,
        frames: {
          ...(baseSec.frames || {}),
          face: fd.get(`${family}.frames.face`) ?? baseSec.frames?.face,
          main: fd.get(`${family}.frames.main`) ?? baseSec.frames?.main,
          aux: fd.get(`${family}.frames.aux`) ?? baseSec.frames?.aux,
        },
      };
      if (family === 'maker') patch.maker.detail = fd.get('maker.detail');
      else patch.print.material = fd.get('print.material');
      const auxChk = formEl.querySelector(`[name="${family}.showAuxView"]`);
      if (auxChk) patch[family].showAuxView = auxChk.checked;
    } else if (family === 'art') {
      patch.art = {
        ...(curTexts.art || {}),
        projectName: fd.get('art.projectName'),
        currentPhase: fd.get('art.currentPhase'),
        detail: fd.get('art.detail'),
        panelTitle: fd.get('art.panelTitle'),
        canvasLabel: fd.get('art.canvasLabel'),
        faceLabel: fd.get('art.faceLabel'),
      };
    } else if (family === 'starting') {
      const mins = Math.max(1, Number(fd.get('startingSoon.minutes') || 5));
      patch.startingSoon = {
        ...(curTexts.startingSoon || {}),
        countdownSeconds: Math.round(mins * 60),
        badgeText: fd.get('startingSoon.badgeText'),
        title: fd.get('startingSoon.title'),
        subtitle: fd.get('startingSoon.subtitle'),
      };
    } else if (family === 'brb') {
      const mins = Math.max(1, Number(fd.get('beRightBack.minutes') || 5));
      const phrases = parseLines(fd.get('beRightBack.phrasesText'));
      patch.beRightBack = {
        ...(curTexts.beRightBack || {}),
        countdownSeconds: Math.round(mins * 60),
        phraseIntervalSeconds: Math.max(2, Number(fd.get('beRightBack.phraseIntervalSeconds') || 5)),
        badgeText: fd.get('beRightBack.badgeText'),
        title: fd.get('beRightBack.title'),
        subtitle: fd.get('beRightBack.subtitle'),
        statusPhrases: phrases.length ? phrases : (curTexts.beRightBack?.statusPhrases || []),
      };
    } else if (family === 'ending') {
      const credits = parseLines(fd.get('ending.creditsText'));
      patch.ending = {
        ...(curTexts.ending || {}),
        title: fd.get('ending.title'),
        subtitle: fd.get('ending.subtitle'),
        badgeText: fd.get('ending.badgeText'),
        credits,
      };
    } else if (family === 'chat') {
      const show = Boolean(formEl.querySelector('[name="oss.showChatPanel"]')?.checked);
      patch.oss = { ...(curTexts.oss || {}), showChatPanel: show };
      patch.chill = { ...(curTexts.chill || {}), showChatPanel: show, topic: fd.get('chill.topic'), chatStatus: fd.get('chill.chatStatus') };
      patch.cozy = { ...(curTexts.cozy || {}), showChatPanel: show };
      if (scene.key === 'cozy_cafe') {
        patch.cozy.cafeCamLabel = fd.get('cozy.cafeCamLabel');
        patch.cozy.chatTitle = fd.get('cozy.chatTitle');
      } else if (scene.key === 'chill') {
        patch.chill.frames = { ...(curTexts.chill?.frames || {}), main: fd.get('chill.frames.main') };
        patch.chill.chatTitle = fd.get('chill.chatTitle');
      } else {
        patch.oss.mainCamLabel = fd.get('oss.mainCamLabel');
        patch.chill.chatTitle = fd.get('chill.chatTitle');
      }
    } else if (family === 'gameplay') {
      patch.game = {
        ...(curTexts.game || {}),
        badgeText: fd.get('game.badgeText'),
        runCategory: fd.get('game.runCategory'),
        fps: fd.get('game.fps'),
        camLabel: fd.get('game.camLabel'),
        tagline: fd.get('game.tagline'),
      };
    } else if (family === 'desktop') {
      patch.oss = { ...(curTexts.oss || {}), newsHeadline: fd.get('oss.newsHeadline'), desktopCam: fd.get('oss.desktopCam') };
      patch.chill = { ...(curTexts.chill || {}), topic: fd.get('chill.topic') };
    } else if (family === 'victory') {
      patch.victory = {
        ...(curTexts.victory || {}),
        title: fd.get('victory.title'),
        subtitle: fd.get('victory.subtitle'),
        camLabel: fd.get('victory.camLabel'),
      };
      patch.game = { ...(curTexts.game || {}), badgeText: fd.get('game.badgeText') };
    }

    return patch;
  };

  const render = () => {
    if (destroyed) return;
    const ch = curTexts.channel || {};
    container.innerHTML = `
      <form class="oss-card" id="oss-scene-controls-form" style="display:flex;flex-direction:column;gap:12px;">
        <div class="oss-card-title">
          <span>${esc(meta.title)}</span>
          <span class="oss-badge">${esc(meta.badge)}</span>
        </div>

        ${renderFamilyBody()}

        <details style="border-top:1px solid var(--ui-border);padding-top:10px;">
          <summary style="cursor:pointer;font-size:12px;font-weight:600;color:var(--ui-text-dim);">🏷️ Datos generales del canal (nombre, eslogan, estado EN DIRECTO)</summary>
          <div class="oss-grid-3" style="margin-top:10px;">
            <div class="oss-field">
              <label class="oss-label">Nombre Canal</label>
              <input class="oss-input" name="channel.name" value="${esc(ch.name || 'ANDORINA')}">
            </div>
            <div class="oss-field">
              <label class="oss-label">Eslogan</label>
              <input class="oss-input" name="channel.tagline" value="${esc(ch.tagline || '')}">
            </div>
            <div class="oss-field">
              <label class="oss-label">Etiqueta Directo</label>
              <input class="oss-input" name="channel.liveText" value="${esc(ch.liveText || 'EN DIRECTO')}">
            </div>
          </div>
        </details>

        <div style="display:flex;justify-content:flex-end;">
          <button type="submit" class="oss-btn oss-btn-primary">💾 Guardar y Aplicar en OBS</button>
        </div>
      </form>
    `;

    const form = container.querySelector('#oss-scene-controls-form');

    form.addEventListener('input', () => sendPreview(buildPatchFromForm(form)));
    form.addEventListener('change', () => sendPreview(buildPatchFromForm(form)));

    form.querySelectorAll('[data-sc-cams]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const cams = Number(btn.dataset.scCams || 2);
        form.querySelector('input[name="chill.podcastCameras"]').value = String(cams);
        form.querySelectorAll('[data-sc-cams]').forEach((b) => b.classList.toggle('oss-btn-primary', Number(b.dataset.scCams) === cams));
        form.querySelectorAll('[data-guest-slot]').forEach((el) => {
          el.style.display = Number(el.dataset.guestSlot) <= cams - 1 ? '' : 'none';
        });
        const patch = buildPatchFromForm(form);
        await persistPatch(patch, `🎙️ Podcast ajustado a ${cams} cámaras en OBS`);
      });
    });

    form.querySelectorAll('[data-sc-ctrl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.scCtrl;
        sendControl(act, {});
        if (family === 'speedrun' && act === 'next_split') {
          const sel = form.querySelector('select[name="speedrun.currentSplit"]');
          if (sel && sel.options.length) {
            sel.selectedIndex = Math.min(sel.options.length - 1, sel.selectedIndex + 1);
          }
        } else if (family === 'speedrun' && act === 'prev_split') {
          const sel = form.querySelector('select[name="speedrun.currentSplit"]');
          if (sel && sel.options.length) {
            sel.selectedIndex = Math.max(0, sel.selectedIndex - 1);
          }
        } else if (family === 'speedrun' && act === 'reset') {
          const sel = form.querySelector('select[name="speedrun.currentSplit"]');
          if (sel && sel.options.length) sel.selectedIndex = 0;
        }
        showToast(`⚡ Comando enviado a OBS: ${act}`);
      });
    });

    form.querySelectorAll('[data-pomo-mode]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextMode = btn.dataset.pomoMode;
        form.querySelector('input[name="pomodoro.mode"]').value = nextMode;
        form.querySelectorAll('[data-pomo-mode]').forEach((b) => b.classList.toggle('oss-btn-primary', b.dataset.pomoMode === nextMode));
        const patch = buildPatchFromForm(form);
        const secs = nextMode === 'shortBreak'
          ? patch.pomodoro.shortBreakSeconds
          : (nextMode === 'longBreak' ? patch.pomodoro.longBreakSeconds : patch.pomodoro.focusSeconds);
        sendControl('set_mode', { mode: nextMode, seconds: secs });
        await persistPatch(patch, `⏱️ Modo Pomodoro cambiado`);
      });
    });

    form.querySelectorAll('[data-sc-phase]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const phaseVal = btn.dataset.scPhase;
        const sec = btn.dataset.phaseSec;
        const inp = form.querySelector(`[name="${sec}.currentPhase"]`);
        if (inp) inp.value = phaseVal;
        form.querySelectorAll('[data-sc-phase]').forEach((b) => b.classList.toggle('oss-btn-primary', b.dataset.scPhase === phaseVal));
        const patch = buildPatchFromForm(form);
        await persistPatch(patch, `● Fase activa: ${phaseVal}`);
      });
    });

    form.querySelectorAll('[data-cd-preset]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const secTotal = Number(btn.dataset.cdPreset || 300);
        const secName = btn.dataset.cdSec;
        const mins = Math.max(1, Math.round(secTotal / 60));
        const minInp = form.querySelector(`[name="${secName}.minutes"]`);
        if (minInp) minInp.value = String(mins);
        form.querySelectorAll('[data-cd-preset]').forEach((b) => b.classList.toggle('oss-btn-primary', Number(b.dataset.cdPreset) === secTotal));
        const patch = buildPatchFromForm(form);
        sendControl('reset', { seconds: secTotal });
        await persistPatch(patch, `⏱️ Contador fijado en ${mins} minutos`);
      });
    });

    form.querySelectorAll('[data-fps-preset]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const fpsVal = btn.dataset.fpsPreset;
        const inp = form.querySelector('input[name="game.fps"]');
        if (inp) inp.value = fpsVal;
        form.querySelectorAll('[data-fps-preset]').forEach((b) => b.classList.toggle('oss-btn-primary', b.dataset.fpsPreset === fpsVal));
        const patch = buildPatchFromForm(form);
        await persistPatch(patch, `🎮 FPS actualizados a ${fpsVal}`);
      });
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      await persistPatch(buildPatchFromForm(form));
    });
  };

  render();

  return {
    destroy() { destroyed = true; },
    refresh(nextTexts) {
      if (nextTexts) curTexts = JSON.parse(JSON.stringify(nextTexts));
      render();
    },
  };
}
