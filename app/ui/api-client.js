/**
 * OPEN STREAM SUITE v5 — Cliente API unificado (ES Module)
 */

let cachedLocalToken = null;
let catalogCache = null;

export async function ensureLocalToken() {
  if (window.__LOCAL_AUTH_TOKEN__) return window.__LOCAL_AUTH_TOKEN__;
  if (cachedLocalToken) return cachedLocalToken;
  try {
    const res = await fetch('/api/local-token', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data?.token) {
        cachedLocalToken = data.token;
        window.__LOCAL_AUTH_TOKEN__ = data.token;
        return cachedLocalToken;
      }
    }
  } catch (_) {}
  return '';
}

export async function apiGet(url) {
  const res = await fetch(url, { cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || data.message || `HTTP ${res.status}`);
  }
  return data;
}

export async function apiPost(url, body = {}) {
  const send = async () => {
    const token = await ensureLocalToken();
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-Local-Token'] = token;
    return fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
  };
  let res = await send();
  if (res.status === 403) {
    cachedLocalToken = null;
    window.__LOCAL_AUTH_TOKEN__ = '';
    res = await send();
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || data.message || `HTTP ${res.status}`);
  }
  return data;
}

export async function apiDelete(url) {
  const send = async () => {
    const token = await ensureLocalToken();
    const headers = {};
    if (token) headers['X-Local-Token'] = token;
    return fetch(url, { method: 'DELETE', headers });
  };
  let res = await send();
  if (res.status === 403) {
    cachedLocalToken = null;
    window.__LOCAL_AUTH_TOKEN__ = '';
    res = await send();
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || data.message || `HTTP ${res.status}`);
  }
  return data;
}

export function showToast(msg, type = 'success') {
  if (window.UI && typeof window.UI.showToast === 'function') {
    window.UI.showToast(msg, type);
    return;
  }
  let el = document.getElementById('oss-v5-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'oss-v5-toast';
    Object.assign(el.style, {
      position: 'fixed',
      bottom: '22px',
      right: '22px',
      zIndex: '99999',
      padding: '10px 16px',
      borderRadius: '8px',
      fontSize: '13px',
      fontWeight: '600',
      boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
      transition: 'opacity 0.2s',
    });
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.style.background = type === 'error' ? '#7f1d1d' : '#0f2924';
  el.style.border = type === 'error' ? '1px solid #f87171' : '1px solid #57d6c4';
  el.style.color = '#f8fafc';
  el.style.opacity = '1';
  clearTimeout(el._hideTimer);
  el._hideTimer = setTimeout(() => { el.style.opacity = '0'; }, 2800);
}

export async function copyToClipboard(text, label = 'URL') {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      showToast(`✓ ${label} copiada para OBS`, 'success');
      return true;
    }
  } catch (_) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    Object.assign(ta.style, { position: 'fixed', top: '-9999px', left: '-9999px', opacity: '0' });
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    if (ok) {
      showToast(`✓ ${label} copiada para OBS`, 'success');
      return true;
    }
  } catch (_) {}
  showToast(`No se pudo copiar automáticamente: ${text}`, 'error');
  return false;
}

export function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export async function getCatalog(force = false) {
  if (!force && catalogCache) return catalogCache;
  catalogCache = await apiGet('/api/design/catalog');
  return catalogCache;
}

export function invalidateCatalog() {
  catalogCache = null;
}

export const DesignAPI = {
  getCatalog,
  invalidateCatalog,
  getState: () => apiGet('/api/design/state'),
  saveGlobal: (payload) => apiPost('/api/design/global', payload),
  saveTarget: (targetId, payload) => apiPost(`/api/design/target/${encodeURIComponent(targetId)}`, payload),
  resetTarget: (targetId) => apiPost(`/api/design/target/${encodeURIComponent(targetId)}/reset`, {}),
  saveCustomTheme: (payload) => apiPost('/api/design/theme', payload),
  deleteCustomTheme: (packId, themeId) => apiDelete(`/api/design/theme/${encodeURIComponent(packId)}/${encodeURIComponent(themeId)}`),
  createPack: (payload) => apiPost('/api/design/pack', payload),
  exportPackUrl: (packId) => `/api/design/export/${encodeURIComponent(packId)}`,
  importPackZip: async (file) => {
    const token = await ensureLocalToken();
    const form = new FormData();
    form.append('file', file);
    const headers = token ? { 'X-Local-Token': token } : {};
    const res = await fetch('/api/design/import', { method: 'POST', headers, body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    invalidateCatalog();
    return data;
  },
  getFusions: () => apiGet('/api/design/fusions'),
  saveFusion: (payload) => apiPost('/api/design/fusions', payload),
  deleteFusion: (id) => apiDelete(`/api/design/fusions/${encodeURIComponent(id)}`),
  activateFusion: (id) => apiPost(`/api/design/fusions/${encodeURIComponent(id)}/activate`, {}),
};

export const OverlayTextsAPI = {
  get: () => apiGet('/api/overlays/texts'),
  save: (texts) => apiPost('/api/overlays/texts', { texts }),
  reset: (section = 'all', sceneKey = null) => apiPost('/api/overlays/texts/reset', { section, sceneKey }),
  control: (sceneKey, action, params = {}) => apiPost('/api/overlays/control', { sceneKey, action, params }),
};

export const ObsPresenceAPI = {
  get: () => apiGet('/api/obs/presence'),
  ping: () => apiPost('/api/obs/presence/ping', {}),
  togglePin: (sceneKey, pinned) => apiPost(
    '/api/obs/presence/pin',
    pinned === undefined ? { sceneKey } : { sceneKey, pinned },
  ),
  clearRecent: () => apiPost('/api/obs/presence/clear-recent', {}),
};

export const WidgetsAPI = {
  getAll: () => apiGet('/api/widgets/config'),
  getWidget: (widget) => apiGet(`/api/widgets/${encodeURIComponent(widget)}/config`),
  saveWidget: (widget, config) => apiPost(`/api/widgets/${encodeURIComponent(widget)}/config`, { config }),
  action: (widget, action, params = {}) => apiPost('/api/widgets/action', { widget, action, params }),
  syncTwitch: () => apiGet('/api/twitch/channel'),
  fetchRss: (url) => apiGet(`/api/rss/feed?url=${encodeURIComponent(url)}`),
};

export const AlertsAPI = {
  getConfig: () => apiGet('/api/alerts/config'),
  saveConfig: (alerts) => apiPost('/api/alerts/config', { alerts }),
  testAlert: (alertType, eventData = {}) => apiPost('/api/alerts/test', { alertType, eventData }),
};
