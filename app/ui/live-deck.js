/**
 * OPEN STREAM SUITE v5 — Consola En Directo (OBS) y Dock Embebible (?dock=1) (app/ui/live-deck.js)
 * Detecta automáticamente los overlays cargados en OBS y cuál está EN AIRE,
 * permite seguir a OBS automáticamente y reutiliza al 100% mountSceneControls().
 */
import { DesignAPI, OverlayTextsAPI, copyToClipboard, esc, showToast } from './api-client.js';
import {
  clearRecentObsScenes,
  getObsPresence,
  getObsPresenceMeta,
  pingObsPresence,
  subscribeObsPresence,
  subscribeOverlayTextsSync,
  togglePinScene,
} from './obs-presence.js';
import { mountSceneControls } from './scene-controls.js';

const FOLLOW_STORAGE_KEY = 'oss-live-follow-obs';

export function initLiveDeck(rootEl, opts = {}) {
  const { dockMode = false, onEditStyle = null } = opts;

  let catalog = null;
  let overlayTexts = {};
  let presence = getObsPresence();
  let presenceMeta = getObsPresenceMeta();
  let selectedSceneKey = '';
  let manualOverride = false;
  let lastActiveKeySeen = presence?.activeSceneKey || null;
  let followObs = localStorage.getItem(FOLLOW_STORAGE_KEY) !== '0';
  let showDraftInDock = !dockMode;
  let controlsHandle = null;
  let unsubPresence = null;
  let unsubTexts = null;
  let destroyed = false;

  const findScene = (key) => (catalog?.scenes || []).find((s) => s.key === key) || null;

  const pickOrderedKeys = () => {
    const connMap = new Map();
    for (const item of presence.connected || []) {
      connMap.set(item.sceneKey, item);
    }
    const pinnedSet = new Set(presence.pinned || []);
    const ordered = [];
    const seen = new Set();
    const pushKey = (key) => {
      if (!key || seen.has(key) || !findScene(key)) return;
      seen.add(key);
      ordered.push(key);
    };

    if (presence.activeSceneKey) pushKey(presence.activeSceneKey);
    for (const c of presence.connected || []) pushKey(c.sceneKey);
    for (const k of presence.pinned || []) pushKey(k);
    for (const k of presence.recentObs || []) pushKey(k);

    if (!ordered.length) {
      for (const fallback of ['oss_podcast', 'oss_chatting', 'cozy_pomodoro', 'gamer_gameplay']) {
        if (findScene(fallback)) pushKey(fallback);
      }
      if (!ordered.length && catalog?.scenes?.[0]) pushKey(catalog.scenes[0].key);
    }

    return { ordered, connMap, pinnedSet };
  };

  const ensureSelectedScene = (ordered) => {
    if (followObs && presence.activeSceneKey && !manualOverride && findScene(presence.activeSceneKey)) {
      selectedSceneKey = presence.activeSceneKey;
      return;
    }
    if (selectedSceneKey && findScene(selectedSceneKey)) return;
    selectedSceneKey = ordered[0] || catalog?.scenes?.[0]?.key || '';
  };

  const renderControlsInto = () => {
    const mountEl = rootEl.querySelector('#oss-live-controls-mount');
    if (!mountEl) return;
    if (controlsHandle) {
      controlsHandle.destroy();
      controlsHandle = null;
    }
    const scene = findScene(selectedSceneKey);
    controlsHandle = mountSceneControls(mountEl, {
      scene,
      overlayTexts,
      onTextsUpdated(nextTexts) {
        if (nextTexts) overlayTexts = nextTexts;
      },
    });
  };

  const render = () => {
    if (destroyed || !catalog) return;
    const { ordered, connMap, pinnedSet } = pickOrderedKeys();
    ensureSelectedScene(ordered);

    const activeScene = findScene(selectedSceneKey);
    const liveActiveKey = presence.activeSceneKey;
    const liveActiveScene = liveActiveKey ? findScene(liveActiveKey) : null;
    const hasConnected = (presence.connected || []).length > 0;
    const orderedSet = new Set(ordered);
    const catalogExtras = (catalog.scenes || []).filter((s) => !orderedSet.has(s.key));
    const dockUrl = `${window.location.origin}/alerts/panel.html?dock=1`;

    const obsConnCount = (presence.connected || []).filter((c) => c.source === 'obs').length;
    const hasPinnedOrRecent = (presence.pinned || []).length > 0 || (presence.recentObs || []).length > 0;
    const showReturnBanner = Boolean(liveActiveKey && liveActiveKey !== selectedSceneKey && liveActiveScene);

    let diagnosticBannerHtml = '';
    if (presenceMeta.serverOutdated) {
      diagnosticBannerHtml = `
        <div id="oss-live-diagnostic-banner" style="padding:10px 12px;margin-bottom:10px;border-radius:9px;border:1px solid rgba(245,158,11,0.55);background:rgba(245,158,11,0.12);font-size:12px;line-height:1.45;">
          ⚠️ <b>Servidor local sin reiniciar:</b> el servidor que está corriendo ahora arrancó antes de esta actualización (<code>/api/obs/presence</code> no responde todavía). Ve al <b>Lanzador de Open Stream Suite</b>, pulsa <b>Detener Servidor → Iniciar Servidor</b> y vuelve a pulsar <b>🔄 Detectar OBS</b>.
        </div>
      `;
    } else if (!hasConnected && presenceMeta.totalWsClients > 1) {
      const approxObs = Math.max(1, presenceMeta.totalWsClients - 1);
      diagnosticBannerHtml = `
        <div id="oss-live-diagnostic-banner" style="padding:10px 12px;margin-bottom:10px;border-radius:9px;border:1px solid rgba(56,189,248,0.45);background:rgba(56,189,248,0.10);font-size:12px;line-height:1.45;">
          ℹ️ <b>Detectadas ~${approxObs} fuente(s) conectadas con una versión en caché anterior:</b> en OBS haz clic derecho en tu fuente de navegador → <i>Propiedades → Actualizar caché de la página actual</i> (o reinicia OBS una sola vez) para que aparezcan aquí al instante.
        </div>
      `;
    } else if (!hasConnected) {
      diagnosticBannerHtml = `
        <div id="oss-live-diagnostic-banner" style="padding:8px 12px;margin-bottom:10px;border-radius:9px;border:1px solid var(--ui-border);background:color-mix(in srgb,var(--ui-surface,#141a24) 55%,transparent);font-size:11px;color:var(--ui-text-dim);line-height:1.4;">
          💡 Cuando tengas abierta una escena en OBS (como <i>Fuente de navegador</i> con su URL local), aparecerá aquí automáticamente marcada como <b style="color:#fca5a5;">🔴 EN AIRE</b> o <b style="color:#86efac;">🟢 OBS</b>.
        </div>
      `;
    }

    const stripHeaderText = hasConnected
      ? `📡 DETECTADAS (${obsConnCount ? `${obsConnCount} EN OBS` : `${presence.connected.length} EN VIVO`})`
      : (hasPinnedOrRecent
        ? '⭐ TUS ESCENAS FIJADAS / RECIENTES'
        : '⚡ ACCESO RÁPIDO (SIN FUENTES OBS DETECTADAS TODAVÍA)');

    rootEl.innerHTML = `
      <div class="oss-ui oss-live-deck ${dockMode ? 'is-dock' : ''} ${dockMode && !showDraftInDock ? 'oss-dock-hide-draft' : ''}">
        <div class="oss-live-topbar">
          <div>
            <h1 style="margin:0;font-size:${dockMode ? '16px' : '20px'};font-weight:800;">🎛️ ${dockMode ? 'Control Directo OBS' : 'Consola En Directo (OBS)'}</h1>
            ${dockMode ? '' : `<p style="margin:3px 0 0;font-size:12px;color:var(--ui-text-dim);">Solo tus overlays cargados en OBS, fijados con ⭐ o usados recientemente. Cambia de escena en OBS y el panel te sigue solo.</p>`}
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <label class="oss-live-follow-toggle" title="Al cambiar de escena en OBS Studio, abre automáticamente sus controles aquí">
              <input type="checkbox" id="oss-live-follow-chk"${followObs ? ' checked' : ''}>
              <span>🔄 Seguir a OBS</span>
            </label>
            <button type="button" class="oss-btn oss-btn-sm" id="oss-live-ping-obs" title="Solicitar a todas las fuentes OBS conectadas que se identifiquen ahora">
              🔄 Detectar OBS
            </button>
            ${dockMode ? `
              <button type="button" class="oss-btn oss-btn-sm ${showDraftInDock ? 'oss-btn-primary' : ''}" id="oss-dock-toggle-draft" title="Mostrar u ocultar los textos en borrador para dejar solo controles rápidos">
                ${showDraftInDock ? '⚡ Solo Directo' : '📝 Ver Textos'}
              </button>
              <a class="oss-btn oss-btn-sm" href="/alerts/panel.html#sec-live" target="_blank" rel="noopener">↗ Panel</a>
            ` : `
              <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" id="oss-live-copy-dock" title="Pega esta URL en OBS → Paneles → Paneles de navegador personalizados">
                📺 Copiar URL Dock OBS
              </button>
            `}
          </div>
        </div>

        ${!dockMode ? `
          <div style="font-size:11px;color:var(--ui-text-dim);margin-bottom:10px;">
            💡 <b>Control dentro de OBS:</b> en OBS ve a <i>Paneles → Paneles de navegador personalizados</i> y pega <code>${esc(dockUrl)}</code> para manejar tus overlays sin salir de OBS.
          </div>
        ` : ''}

        ${diagnosticBannerHtml}

        <div class="oss-card" style="margin-bottom:12px;padding:${dockMode ? '10px' : '12px 14px'};">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            <span style="font-size:11px;font-weight:800;letter-spacing:0.05em;color:var(--ui-text-dim);">
              ${stripHeaderText}
            </span>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
              ${catalogExtras.length ? `
                <select id="oss-live-pin-select" class="oss-select" style="width:auto;max-width:210px;padding:4px 8px;font-size:11px;">
                  <option value="">＋ Fijar escena...</option>
                  ${catalogExtras.map((s) => `<option value="${esc(s.key)}">${esc(s.icon)} ${esc(s.name)}</option>`).join('')}
                </select>
              ` : ''}
              ${(presence.recentObs || []).length ? `<button type="button" class="oss-btn oss-btn-sm" id="oss-live-clear-recent" title="Limpiar escenas recientes no conectadas">🧹 Limpiar recientes</button>` : ''}
            </div>
          </div>

          <div class="oss-live-strip" id="oss-live-chips">
            ${ordered.map((key) => {
              const s = findScene(key);
              if (!s) return '';
              const conn = connMap.get(key);
              const isOnAir = liveActiveKey === key;
              const isPinned = pinnedSet.has(key);
              const isSelected = selectedSceneKey === key;
              let statusTag = '';
              if (isOnAir) statusTag = '<span class="oss-chip-state is-air">🔴 EN AIRE</span>';
              else if (conn?.source === 'obs') statusTag = '<span class="oss-chip-state is-obs">🟢 OBS</span>';
              else if (conn) statusTag = '<span class="oss-chip-state is-web">🌐 WEB</span>';
              else if (!isPinned) statusTag = '<span class="oss-chip-state is-recent">🕒</span>';

              return `
                <div class="oss-live-chip ${isSelected ? 'is-selected' : ''} ${isOnAir ? 'is-onair' : ''}" data-live-select="${esc(key)}">
                  <span class="oss-chip-title">${esc(s.icon)} ${esc(s.name)}</span>
                  ${statusTag}
                  <button type="button" class="oss-chip-pin ${isPinned ? 'is-pinned' : ''}" data-live-pin="${esc(key)}" title="${isPinned ? 'Quitar de fijadas' : 'Fijar arriba siempre'}">${isPinned ? '★' : '☆'}</button>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        ${showReturnBanner ? `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 12px;margin-bottom:10px;border-radius:9px;border:1px solid rgba(248,113,113,0.45);background:rgba(248,113,113,0.10);font-size:12px;">
            <span>🔴 <b>${esc(liveActiveScene.icon)} ${esc(liveActiveScene.name)}</b> está ahora EN AIRE en OBS.</span>
            <button type="button" class="oss-btn oss-btn-sm oss-btn-primary" id="oss-live-return-air">↩ Volver a EN AIRE</button>
          </div>
        ` : ''}

        ${activeScene ? `
          <div class="oss-card" style="padding:${dockMode ? '10px' : '12px 14px'};margin-bottom:10px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0;">
                <strong style="font-size:${dockMode ? '14px' : '15px'};">${esc(activeScene.icon)} ${esc(activeScene.name)}</strong>
                ${liveActiveKey === activeScene.key
                  ? '<span class="oss-badge" style="border-color:rgba(248,113,113,0.5);color:#fca5a5;">🔴 EN AIRE EN OBS</span>'
                  : (connMap.has(activeScene.key)
                    ? '<span class="oss-badge">🟢 Cargada en OBS</span>'
                    : '<span class="oss-badge">⚡ Preparación</span>')}
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="oss-btn oss-btn-sm" id="oss-live-copy-scene-url" data-url="${esc(`${window.location.origin}${activeScene.path}`)}">📋 URL Escena</button>
                ${!dockMode && typeof onEditStyle === 'function'
                  ? `<button type="button" class="oss-btn oss-btn-sm" id="oss-live-edit-style" data-scene-key="${esc(activeScene.key)}">🎨 Editar estilo</button>`
                  : ''}
              </div>
            </div>
          </div>
        ` : ''}

        <div id="oss-live-controls-mount"></div>
      </div>
    `;

    rootEl.querySelector('#oss-live-follow-chk')?.addEventListener('change', (e) => {
      followObs = Boolean(e.target.checked);
      localStorage.setItem(FOLLOW_STORAGE_KEY, followObs ? '1' : '0');
      if (followObs) {
        manualOverride = false;
        render();
      }
    });

    rootEl.querySelector('#oss-dock-toggle-draft')?.addEventListener('click', () => {
      showDraftInDock = !showDraftInDock;
      const box = rootEl.querySelector('.oss-live-deck');
      const btn = rootEl.querySelector('#oss-dock-toggle-draft');
      if (box) box.classList.toggle('oss-dock-hide-draft', !showDraftInDock);
      if (btn) {
        btn.textContent = showDraftInDock ? '⚡ Solo Directo' : '📝 Ver Textos';
        btn.classList.toggle('oss-btn-primary', showDraftInDock);
      }
    });

    rootEl.querySelector('#oss-live-copy-dock')?.addEventListener('click', () => {
      copyToClipboard(dockUrl, 'URL Dock OBS');
    });

    rootEl.querySelector('#oss-live-ping-obs')?.addEventListener('click', async () => {
      const { presence: nextPres, meta: nextMeta } = await pingObsPresence();
      presence = nextPres;
      presenceMeta = nextMeta || getObsPresenceMeta();
      setTimeout(() => {
        if (destroyed) return;
        presence = getObsPresence();
        presenceMeta = getObsPresenceMeta();
        render();
        const count = (presence.connected || []).length;
        if (presenceMeta.serverOutdated) {
          showToast('El servidor local necesita reiniciarse para activar la detección OBS', 'error');
        } else if (count > 0) {
          showToast(`📡 ${count} escena(s) detectada(s) en vivo`);
        } else if (presenceMeta.totalWsClients > 1) {
          showToast('Hay fuentes OBS con caché anterior; recarga su caché en OBS', 'error');
        } else {
          showToast('Ping enviado a OBS; abre un overlay en OBS para detectarlo');
        }
      }, 380);
    });

    rootEl.querySelector('#oss-live-copy-scene-url')?.addEventListener('click', (e) => {
      copyToClipboard(e.currentTarget.dataset.url || '', 'URL escena OBS');
    });

    rootEl.querySelector('#oss-live-edit-style')?.addEventListener('click', (e) => {
      if (typeof onEditStyle === 'function') onEditStyle(e.currentTarget.dataset.sceneKey);
    });

    rootEl.querySelector('#oss-live-return-air')?.addEventListener('click', () => {
      manualOverride = false;
      render();
    });

    rootEl.querySelector('#oss-live-pin-select')?.addEventListener('change', async (e) => {
      const k = e.target.value;
      if (!k) return;
      selectedSceneKey = k;
      manualOverride = Boolean(presence.activeSceneKey && k !== presence.activeSceneKey);
      try {
        await togglePinScene(k, true);
        render();
        showToast('⭐ Escena fijada arriba');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    rootEl.querySelector('#oss-live-clear-recent')?.addEventListener('click', async () => {
      try {
        await clearRecentObsScenes();
        showToast('🧹 Historial reciente limpiado');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    rootEl.querySelectorAll('[data-live-select]').forEach((chip) => {
      chip.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-live-pin]')) return;
        const k = chip.dataset.liveSelect;
        if (!k) return;
        selectedSceneKey = k;
        manualOverride = Boolean(presence.activeSceneKey && k !== presence.activeSceneKey);
        render();
      });
    });

    rootEl.querySelectorAll('[data-live-pin]').forEach((btn) => {
      btn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const k = btn.dataset.livePin;
        if (!k) return;
        try {
          await togglePinScene(k);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    renderControlsInto();
  };

  const loadAndStart = async () => {
    try {
      const [catRes, txtRes] = await Promise.all([
        DesignAPI.getCatalog(),
        OverlayTextsAPI.get().catch(() => ({ texts: {} })),
      ]);
      if (destroyed) return;
      catalog = catRes;
      overlayTexts = txtRes?.texts || {};
      unsubPresence = subscribeObsPresence((next, nextMeta) => {
        const prevActive = lastActiveKeySeen;
        presence = next;
        if (nextMeta) presenceMeta = nextMeta;
        lastActiveKeySeen = next?.activeSceneKey || null;
        if (followObs && lastActiveKeySeen && lastActiveKeySeen !== prevActive) {
          manualOverride = false;
        }
        render();
      });
      unsubTexts = subscribeOverlayTextsSync((nextTexts) => {
        overlayTexts = nextTexts;
        const dirtyBadge = rootEl.querySelector('#oss-sc-dirty-badge');
        const hasUnsavedDraft = dirtyBadge && !dirtyBadge.hidden;
        if (!hasUnsavedDraft && controlsHandle) {
          controlsHandle.refresh(overlayTexts);
        }
      });
      render();
    } catch (err) {
      rootEl.innerHTML = `<div class="oss-card" style="color:var(--ui-danger);">Error cargando Consola En Directo: ${esc(err.message)}</div>`;
    }
  };

  loadAndStart();

  return {
    destroy() {
      destroyed = true;
      if (controlsHandle) controlsHandle.destroy();
      if (unsubPresence) unsubPresence();
      if (unsubTexts) unsubTexts();
    },
    refresh: async () => {
      const txtRes = await OverlayTextsAPI.get().catch(() => null);
      if (txtRes?.texts) overlayTexts = txtRes.texts;
      render();
    },
  };
}
