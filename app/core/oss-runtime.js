/**
 * OPEN STREAM SUITE v5 — RUNTIME ÚNICO DE DISEÑO (ES Module)
 * Resuelve: Tema × Forma × Overrides, escucha WS (/ws) y postMessage ('oss:preview').
 */

const OVERRIDE_PROPS = [
  '--ov-bg',
  '--ov-surface',
  '--ov-opacity',
  '--ov-bar-bg',
  '--ov-cam-bg',
  '--ov-text',
  '--ov-text-muted',
  '--ov-accent',
  '--ov-accent-2',
  '--ov-border',
  '--ov-border-width',
  '--ov-border-style',
  '--ov-glow',
  '--ov-shadow',
  '--ov-radius',
  '--ov-clip',
  '--ov-blur',
  '--ov-font-display',
  '--ov-font-body',
  '--ov-font-scale',
];

const DIRECT_STRING_OVERRIDES = {
  bg: '--ov-bg',
  bgCanvas: '--ov-bg',
  surface: '--ov-surface',
  panelBg: '--ov-surface',
  barBg: '--ov-bar-bg',
  camBg: '--ov-cam-bg',
  text: '--ov-text',
  textPrimary: '--ov-text',
  textMuted: '--ov-text-muted',
  accent: '--ov-accent',
  accentPrimary: '--ov-accent',
  accent2: '--ov-accent-2',
  accentSecondary: '--ov-accent-2',
  border: '--ov-border',
  borderColor: '--ov-border',
  borderStyle: '--ov-border-style',
  fontDisplay: '--ov-font-display',
  fontBody: '--ov-font-body',
  radius: '--ov-radius',
  clip: '--ov-clip',
  shadow: '--ov-shadow',
};

function clearOverrideVars(root) {
  for (const prop of OVERRIDE_PROPS) {
    root.style.removeProperty(prop);
  }
  root.removeAttribute('data-ov-surface');
  root.removeAttribute('data-ov-border');
}

export function applyOverrides(overrides = {}, targetRoot = document.documentElement) {
  clearOverrideVars(targetRoot);
  if (!overrides || typeof overrides !== 'object') return;

  for (const [key, cssVar] of Object.entries(DIRECT_STRING_OVERRIDES)) {
    const val = overrides[key];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      targetRoot.style.setProperty(cssVar, String(val).trim());
    }
  }

  const hasCustomSurface =
    (overrides.surface !== undefined && overrides.surface !== null && String(overrides.surface).trim() !== '') ||
    (overrides.panelBg !== undefined && overrides.panelBg !== null && String(overrides.panelBg).trim() !== '');
  if (hasCustomSurface) {
    targetRoot.setAttribute('data-ov-surface', 'true');
  }

  const opacityRaw = overrides.opacity ?? overrides.panelOpacity;
  if (opacityRaw !== undefined && opacityRaw !== null && opacityRaw !== '') {
    const pct = Math.max(0, Math.min(100, Math.round(Number(opacityRaw))));
    if (!Number.isNaN(pct)) {
      targetRoot.style.setProperty('--ov-opacity', `${pct}%`);
    }
  }

  const bwRaw = overrides.borderWidth;
  if (bwRaw !== undefined && bwRaw !== null && bwRaw !== '') {
    const num = Number(bwRaw);
    if (!Number.isNaN(num) && num >= 0) {
      targetRoot.style.setProperty('--ov-border-width', `${num}px`);
      targetRoot.setAttribute('data-ov-border', 'true');
    }
  }

  const glowRaw = overrides.glowIntensity;
  if (glowRaw !== undefined && glowRaw !== null && glowRaw !== '') {
    const glow = Math.max(0, Math.min(100, Math.round(Number(glowRaw))));
    if (!Number.isNaN(glow)) {
      if (glow === 0) {
        targetRoot.style.setProperty('--ov-glow', '0 0 0 transparent');
      } else {
        const radius = Math.max(4, Math.round(glow * 0.28));
        const alpha = Math.max(12, Math.round(glow * 0.75));
        targetRoot.style.setProperty(
          '--ov-glow',
          `0 0 ${radius}px color-mix(in srgb, var(--oss-accent) ${alpha}%, transparent)`
        );
      }
    }
  }

  const fsRaw = overrides.fontScale;
  if (fsRaw !== undefined && fsRaw !== null && fsRaw !== '') {
    const scale = Number(fsRaw);
    if (!Number.isNaN(scale) && scale > 0) {
      targetRoot.style.setProperty('--ov-font-scale', String(scale));
    }
  }
}

export function applyDesign(design = {}, targetRoot = document.documentElement) {
  const root = targetRoot || document.documentElement;
  if (design.theme) {
    root.dataset.theme = String(design.theme);
  } else {
    delete root.dataset.theme;
  }

  if (design.shape && design.shape !== 'original') {
    root.dataset.shape = String(design.shape);
  } else {
    delete root.dataset.shape;
  }

  applyOverrides(design.overrides || {}, root);
}

export function resolveEffectiveForTarget(state, targetId) {
  const defaultBackdrop = { mode: 'none', opacity: 100, blur: 0, dimmer: 0 };
  if (!state || typeof state !== 'object') {
    return { inherit: true, theme: 'maker', shape: 'maker_blueprint', overrides: {}, backdrop: null };
  }
  const globalCfg = state.global || { theme: 'maker', shape: 'maker_blueprint', overrides: {}, backdrop: defaultBackdrop };
  const globalBd = (globalCfg.backdrop && typeof globalCfg.backdrop === 'object') ? globalCfg.backdrop : defaultBackdrop;
  if (!targetId || targetId === 'global') {
    return {
      inherit: false,
      theme: globalCfg.theme || 'maker',
      shape: globalCfg.shape || 'maker_blueprint',
      overrides: globalCfg.overrides || {},
      backdrop: globalBd,
    };
  }
  const isScene = String(targetId).startsWith('scene:');
  const tCfg = (state.targets && state.targets[targetId]) || null;
  const resolveSceneBackdrop = () => {
    if (!isScene) return null;
    if (tCfg && tCfg.backdrop && typeof tCfg.backdrop === 'object' && !tCfg.backdrop.inherit) {
      return tCfg.backdrop;
    }
    return globalBd;
  };
  if (!tCfg || tCfg.inherit !== false) {
    return {
      inherit: true,
      theme: globalCfg.theme || 'maker',
      shape: globalCfg.shape || 'maker_blueprint',
      overrides: globalCfg.overrides || {},
      backdrop: resolveSceneBackdrop(),
    };
  }
  return {
    inherit: false,
    theme: tCfg.theme || globalCfg.theme || 'maker',
    shape: tCfg.shape || globalCfg.shape || 'maker_blueprint',
    overrides: tCfg.overrides || {},
    backdrop: resolveSceneBackdrop(),
  };
}

export async function initDesign({ target, onUpdate, connectWs = true, root = document.documentElement } = {}) {
  const params = new URLSearchParams(window.location.search);
  const queryTheme = params.get('theme');
  const queryShape = params.get('shape');
  const isPreview = params.get('preview') === '1' || params.get('preview') === 'true';

  if (queryTheme) root.dataset.theme = queryTheme;
  if (queryShape && queryShape !== 'original') root.dataset.shape = queryShape;

  let currentState = null;
  let previewActive = false;
  let lastOverrides = {};
  let lastServerBootId = null;
  let lastAssetsVersion = null;
  let hasConnectedOnce = false;

  const hotReloadCoreStylesheets = (version) => {
    const v = String(version || Date.now());
    document.querySelectorAll('link[rel="stylesheet"]').forEach((link) => {
      const rawHref = link.getAttribute('href') || '';
      if (!rawHref.includes('/core/oss-core.css') && !rawHref.includes('/core/generated/')) return;
      try {
        const u = new URL(link.href, window.location.origin);
        u.searchParams.set('v', v);
        const nextLink = link.cloneNode();
        nextLink.href = u.toString();
        const cleanup = () => {
          if (link.parentNode) link.remove();
        };
        nextLink.addEventListener('load', cleanup, { once: true });
        nextLink.addEventListener('error', cleanup, { once: true });
        setTimeout(cleanup, 4000);
        link.after(nextLink);
      } catch (_) {}
    });
  };

  // Registrar preview antes del fetch inicial para evitar carreras durante la carga del iframe
  window.addEventListener('message', (ev) => {
    const msg = ev && ev.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'oss:preview') {
      if (msg.target && target && msg.target !== target && msg.target !== 'global') return;
      previewActive = true;
      if (msg.overrides !== undefined) {
        lastOverrides = msg.overrides && typeof msg.overrides === 'object' ? { ...msg.overrides } : {};
      }
      const gBd = currentState?.global?.backdrop || { mode: 'none', opacity: 100, blur: 0, dimmer: 0 };
      const previewBd = msg.backdrop && msg.backdrop.inherit ? gBd : msg.backdrop;
      const nextDesign = {
        theme: msg.theme !== undefined ? msg.theme : root.dataset.theme,
        shape: msg.shape !== undefined ? msg.shape : root.dataset.shape,
        overrides: lastOverrides,
        ...(msg.backdrop !== undefined ? { backdrop: previewBd } : {}),
      };
      applyDesign(nextDesign, root);
      if (typeof onUpdate === 'function') onUpdate(nextDesign, currentState);
    }
  });

  async function syncFromServer() {
    try {
      const res = await fetch('/api/design/state', { cache: 'no-store' });
      if (!res.ok) return null;
      const data = await res.json();
      if (data.assetsVersion) {
        if (lastAssetsVersion && lastAssetsVersion !== data.assetsVersion) {
          hotReloadCoreStylesheets(data.assetsVersion);
        }
        lastAssetsVersion = data.assetsVersion;
      }
      currentState = data.state || data;
      const eff = resolveEffectiveForTarget(currentState, target);
      if (queryTheme && !isPreview) eff.theme = queryTheme;
      if (queryShape && !isPreview) eff.shape = queryShape;
      if (!previewActive) {
        lastOverrides = { ...(eff.overrides || {}) };
        applyDesign(eff, root);
        if (typeof onUpdate === 'function') onUpdate(eff, currentState);
      }
      return eff;
    } catch (_) {
      return null;
    }
  }

  await syncFromServer();

  if (connectWs) {
    let retry = 0;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws`;

    const connect = () => {
      let ws;
      try {
        ws = new WebSocket(wsUrl);
      } catch (_) {
        return;
      }
      ws.onopen = () => {
        retry = 0;
        if (hasConnectedOnce && !previewActive) syncFromServer();
        hasConnectedOnce = true;
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'system_status') {
            if (msg.serverBootId) {
              if (lastServerBootId && lastServerBootId !== msg.serverBootId && !isPreview) {
                window.location.reload();
                return;
              }
              lastServerBootId = msg.serverBootId;
            }
            if (msg.assetsVersion) {
              if (lastAssetsVersion && lastAssetsVersion !== msg.assetsVersion) {
                hotReloadCoreStylesheets(msg.assetsVersion);
              }
              lastAssetsVersion = msg.assetsVersion;
            }
          } else if (msg.type === 'design_assets_updated') {
            if (msg.assetsVersion && msg.assetsVersion !== lastAssetsVersion) {
              lastAssetsVersion = msg.assetsVersion;
              hotReloadCoreStylesheets(msg.assetsVersion);
            }
            syncFromServer();
          } else if (msg.type === 'design_update') {
            previewActive = false;
            if (msg.assetsVersion) {
              if (lastAssetsVersion && lastAssetsVersion !== msg.assetsVersion) {
                hotReloadCoreStylesheets(msg.assetsVersion);
              }
              lastAssetsVersion = msg.assetsVersion;
            }
            if (msg.state) {
              currentState = msg.state;
              const eff = resolveEffectiveForTarget(currentState, target);
              lastOverrides = { ...(eff.overrides || {}) };
              applyDesign(eff, root);
              if (typeof onUpdate === 'function') onUpdate(eff, currentState);
            } else {
              syncFromServer();
            }
          } else if (msg.type === 'theme_change' && msg.theme) {
            if (!target || !currentState || !currentState.targets?.[target] || currentState.targets[target].inherit !== false) {
              const shape = msg.shape || root.dataset.shape;
              lastOverrides = { ...((currentState?.global?.overrides) || {}) };
              applyDesign({ theme: msg.theme, shape, overrides: lastOverrides }, root);
              if (typeof onUpdate === 'function') onUpdate({ theme: msg.theme, shape }, currentState);
            }
          }
        } catch (_) {}
      };
      ws.onclose = () => {
        retry = Math.min(retry + 1, 6);
        setTimeout(connect, Math.min(10000, 1000 * retry));
      };
    };
    connect();
  }

  return {
    syncFromServer,
    apply: (d) => applyDesign(d, root),
    getState: () => currentState,
  };
}

// Exposicion opcional para depuracion y herramientas de browser test
window.OSSDesign = {
  initDesign,
  applyDesign,
  applyOverrides,
  resolveEffectiveForTarget,
};
