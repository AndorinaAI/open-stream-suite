/**
 * OPEN STREAM SUITE v5 — Store reactivo de presencia en vivo de OBS (app/ui/obs-presence.js)
 * Escucha /ws (obs_presence_update) y consulta /api/obs/presence para saber al instante
 * qué overlays están cargados en OBS, cuál está EN AIRE ahora, recientes y fijados.
 */
import { ObsPresenceAPI } from './api-client.js';

let currentPresence = {
  connected: [],
  activeSceneKey: null,
  obsScenes: [],
  recentObs: [],
  pinned: [],
};
let presenceMeta = {
  serverOutdated: false,
  totalWsClients: 0,
};

const listeners = new Set();
let ws = null;
let initialized = false;
let textUpdateListeners = new Set();

function normalizePresence(raw) {
  if (!raw || typeof raw !== 'object') {
    return { connected: [], activeSceneKey: null, obsScenes: [], recentObs: [], pinned: [] };
  }
  return {
    connected: Array.isArray(raw.connected) ? raw.connected : [],
    activeSceneKey: raw.activeSceneKey || null,
    obsScenes: Array.isArray(raw.obsScenes) ? raw.obsScenes : [],
    recentObs: Array.isArray(raw.recentObs) ? raw.recentObs : [],
    pinned: Array.isArray(raw.pinned) ? raw.pinned : [],
  };
}

function updateSidebarIndicator(snap) {
  const lbl = document.getElementById('sidebar-obs-active');
  const dot = document.getElementById('sidebar-obs-dot');
  if (!lbl) return;
  if (presenceMeta.serverOutdated) {
    lbl.textContent = 'OBS · Reinicia el servidor';
    if (dot) dot.style.background = '#f59e0b';
    return;
  }
  const obsConnected = snap.connected.filter((c) => c.source === 'obs');
  const activeKey = snap.activeSceneKey;
  if (activeKey) {
    lbl.textContent = obsConnected.length > 1
      ? `EN AIRE: ${activeKey} (${obsConnected.length} OBS)`
      : `EN AIRE: ${activeKey}`;
    if (dot) dot.style.background = '#f87171';
    return;
  }
  if (obsConnected.length) {
    lbl.textContent = `OBS · ${obsConnected.length} cargada(s)`;
    if (dot) dot.style.background = '#3FB950';
    return;
  }
  if (snap.connected.length) {
    lbl.textContent = `DIRECTO · ${snap.connected.length} abierta(s)`;
    if (dot) dot.style.background = '#38bdf8';
    return;
  }
  lbl.textContent = 'OBS · En espera (clic para ir a Directo)';
  if (dot) dot.style.background = '#64748b';
}

function notifyListeners() {
  updateSidebarIndicator(currentPresence);
  listeners.forEach((fn) => {
    try { fn(currentPresence, presenceMeta); } catch (_) {}
  });
}

function setPresence(next) {
  currentPresence = normalizePresence(next);
  notifyListeners();
}

export async function refreshPresenceFromApi() {
  try {
    const res = await ObsPresenceAPI.get();
    presenceMeta = {
      serverOutdated: false,
      totalWsClients: Number(res?.totalWsClients || 0),
    };
    if (res?.presence) setPresence(res.presence);
    else notifyListeners();
  } catch (err) {
    const msg = String(err?.message || '');
    const is404 = msg.includes('404') || msg.toLowerCase().includes('not found');
    let totalWsClients = 0;
    try {
      const stRes = await fetch('/api/status', { cache: 'no-store' });
      if (stRes.ok) {
        const stData = await stRes.json();
        totalWsClients = Number(stData?.connected_obs_clients || 0);
      }
    } catch (_) {}
    presenceMeta = {
      serverOutdated: is404,
      totalWsClients,
    };
    notifyListeners();
  }
  return { presence: currentPresence, meta: { ...presenceMeta } };
}

export async function pingObsPresence() {
  try {
    const res = await ObsPresenceAPI.ping();
    presenceMeta = {
      serverOutdated: false,
      totalWsClients: Number(res?.totalWsClients || 0),
    };
    if (res?.presence) setPresence(res.presence);
    else notifyListeners();
    // Dar unos ms para que los overlays conectados respondan por WS y refrescar totalWsClients si hiciera falta
    setTimeout(() => {
      if (initialized) refreshPresenceFromApi().catch(() => {});
    }, 350);
  } catch (_) {
    await refreshPresenceFromApi();
  }
  return { presence: currentPresence, meta: { ...presenceMeta } };
}

function connectWs() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  try {
    ws = new WebSocket(`${proto}//${window.location.host}/ws`);
  } catch (_) {
    return;
  }
  ws.onopen = () => {
    refreshPresenceFromApi().catch(() => {});
  };
  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'obs_presence_update' && msg.presence) {
        presenceMeta.serverOutdated = false;
        setPresence(msg.presence);
      } else if (msg.type === 'overlay_texts_update' && msg.texts) {
        textUpdateListeners.forEach((fn) => {
          try { fn(msg.texts); } catch (_) {}
        });
      }
    } catch (_) {}
  };
  ws.onclose = () => {
    ws = null;
    setTimeout(connectWs, 3000);
  };
}

export function initObsPresence() {
  if (initialized) return currentPresence;
  initialized = true;
  connectWs();
  refreshPresenceFromApi().catch(() => updateSidebarIndicator(currentPresence));
  return currentPresence;
}

export function getObsPresence() {
  return currentPresence;
}

export function getObsPresenceMeta() {
  return { ...presenceMeta };
}

export function subscribeObsPresence(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  initObsPresence();
  try { listener(currentPresence, presenceMeta); } catch (_) {}
  return () => listeners.delete(listener);
}

export function subscribeOverlayTextsSync(listener) {
  if (typeof listener !== 'function') return () => {};
  textUpdateListeners.add(listener);
  return () => textUpdateListeners.delete(listener);
}

export async function togglePinScene(sceneKey, pinned) {
  const res = await ObsPresenceAPI.togglePin(sceneKey, pinned);
  if (res?.presence) setPresence(res.presence);
  return res?.presence || currentPresence;
}

export async function clearRecentObsScenes() {
  const res = await ObsPresenceAPI.clearRecent();
  if (res?.presence) setPresence(res.presence);
  return res?.presence || currentPresence;
}
