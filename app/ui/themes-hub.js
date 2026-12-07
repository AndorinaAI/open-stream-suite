/**
 * OPEN STREAM SUITE v5 — Hub de Temas, Packs, Escenas y Perfiles (app/ui/themes-hub.js)
 */
import { DesignAPI, OverlayTextsAPI, copyToClipboard, esc, showToast } from './api-client.js';
import { buildStylePresets, mountAppearanceEditor } from './appearance-editor.js';
import { describeBackdrop, mountBackdropEditor } from './backdrop-editor.js';
import { mountSceneControls } from './scene-controls.js';
import { openMediaPicker } from './media-picker.js';
import { getObsPresence, togglePinScene } from './obs-presence.js';

export function fitIframeInStage(stageEl, iframeEl, logicalW = 1920, logicalH = 1080) {
  if (!stageEl || !iframeEl) return;
  const rect = stageEl.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const scale = Math.min(rect.width / logicalW, rect.height / logicalH);
  iframeEl.style.width = `${logicalW}px`;
  iframeEl.style.height = `${logicalH}px`;
  iframeEl.style.transform = `scale(${scale})`;
  iframeEl.style.left = `${(rect.width - logicalW * scale) / 2}px`;
  iframeEl.style.top = `${(rect.height - logicalH * scale) / 2}px`;
}

export function attachStageScaler(stageEl, iframeEl, logicalW = 1920, logicalH = 1080) {
  const update = () => fitIframeInStage(stageEl, iframeEl, logicalW, logicalH);
  update();
  const ro = new ResizeObserver(update);
  ro.observe(stageEl);
  return ro;
}

export function initThemesHub(rootEl) {
  let catalog = null;
  let state = null;
  let overlayTexts = null;
  let activeTab = 'global';
  let scenePackFilter = 'all';
  let sceneSearch = '';
  let previewBg = 'dark';
  let previewScenePath = '';
  let editorHandle = null;
  let backdropHandle = null;
  let controlsHandle = null;
  let stageRo = null;

  const loadAll = async (forceCat = false) => {
    const [catRes, stRes, txtRes] = await Promise.all([
      DesignAPI.getCatalog(forceCat),
      DesignAPI.getState(),
      OverlayTextsAPI.get().catch(() => ({ texts: {} })),
    ]);
    catalog = catRes;
    state = stRes.state || stRes;
    overlayTexts = txtRes.texts || {};
  };

  const isPodcastScene = (sceneOrPath) => {
    if (!sceneOrPath) return false;
    if (typeof sceneOrPath === 'string') return sceneOrPath.includes('podcast_talk');
    return String(sceneOrPath.key || '').includes('podcast') || String(sceneOrPath.path || '').includes('podcast_talk');
  };

  const findShapeInfo = (shapeId) => {
    for (const p of catalog?.packs || []) {
      const sh = (p.shapes || []).find((s) => s.id === shapeId);
      if (sh) return sh;
    }
    if (shapeId === 'original') return { id: 'original', name: 'Original', icon: '○' };
    return { id: shapeId || '', name: shapeId || '', icon: '◈' };
  };

  const postTextsPreview = (iframeEl, patch) => {
    if (!iframeEl || !iframeEl.contentWindow || !patch) return;
    try {
      iframeEl.contentWindow.postMessage({ type: 'oss:preview-texts', texts: patch }, window.location.origin);
    } catch (_) {}
  };

  const renderRoot = async () => {
    await loadAll();
    if (!previewScenePath) {
      previewScenePath = (catalog.scenes || []).find((s) => s.key === 'oss_podcast')?.path
        || catalog.scenes?.[0]?.path
        || '/core/test-harness.html';
    }
    if (stageRo) { stageRo.disconnect(); stageRo = null; }
    if (editorHandle) { editorHandle.destroy(); editorHandle = null; }
    if (backdropHandle) { backdropHandle.destroy(); backdropHandle = null; }
    if (controlsHandle) { controlsHandle.destroy(); controlsHandle = null; }

    rootEl.innerHTML = `
      <div class="oss-ui">
        <div class="oss-header">
          <div>
            <h1>🎨 Temas, Formas y Escenas OBS</h1>
            <p>Elige la escena que quieres preparar, ajusta sus controles en vivo y su estilo visual, y copia su URL directa para OBS.</p>
          </div>
          <span class="oss-badge">GLOBAL: ${esc(state.global.theme)} · ${esc(state.global.shape)}</span>
        </div>

        <div class="oss-tabs">
          <button type="button" class="oss-tab-btn ${activeTab === 'global' ? 'is-active' : ''}" data-tab="global">🎨 Diseñador Global y Packs</button>
          <button type="button" class="oss-tab-btn ${activeTab === 'scenes' ? 'is-active' : ''}" data-tab="scenes">🎬 Escenas OBS (${(catalog.scenes || []).length})</button>
          <button type="button" class="oss-tab-btn ${activeTab === 'fusions' ? 'is-active' : ''}" data-tab="fusions">⚡ Perfiles / Fusiones</button>
        </div>

        <div id="oss-themes-tab-body"></div>
      </div>
    `;

    rootEl.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab;
        renderRoot();
      });
    });

    const body = rootEl.querySelector('#oss-themes-tab-body');
    if (activeTab === 'global') renderGlobalTab(body);
    else if (activeTab === 'scenes') renderScenesTab(body);
    else renderFusionsTab(body);
  };

  const renderGlobalTab = (body) => {
    if (stageRo) { stageRo.disconnect(); stageRo = null; }
    if (editorHandle) { editorHandle.destroy(); editorHandle = null; }
    if (backdropHandle) { backdropHandle.destroy(); backdropHandle = null; }
    if (controlsHandle) { controlsHandle.destroy(); controlsHandle = null; }

    const scenesByPack = new Map();
    for (const s of catalog.scenes || []) {
      if (!scenesByPack.has(s.packId)) scenesByPack.set(s.packId, []);
      scenesByPack.get(s.packId).push(s);
    }
    const knownPackIds = new Set((catalog.packs || []).map((p) => p.id));
    const orphanScenes = (catalog.scenes || []).filter((s) => !knownPackIds.has(s.packId));
    const pres = getObsPresence();
    const obsKeysOrdered = [];
    const obsKeySeen = new Set();
    const pushObsKey = (k) => {
      if (!k || obsKeySeen.has(k)) return;
      if (!(catalog.scenes || []).some((s) => s.key === k)) return;
      obsKeySeen.add(k);
      obsKeysOrdered.push(k);
    };
    if (pres.activeSceneKey) pushObsKey(pres.activeSceneKey);
    for (const c of pres.connected || []) pushObsKey(c.sceneKey);
    for (const k of pres.pinned || []) pushObsKey(k);
    for (const k of pres.recentObs || []) pushObsKey(k);
    const obsGroupHtml = obsKeysOrdered.length
      ? `<optgroup label="🟢 En tu OBS / Fijadas">${obsKeysOrdered.map((k) => {
          const s = (catalog.scenes || []).find((item) => item.key === k);
          const tag = pres.activeSceneKey === k ? '🔴 ' : '';
          return `<option value="${esc(s.path)}"${previewScenePath === s.path ? ' selected' : ''}>${tag}${esc(s.icon)} ${esc(s.name)}</option>`;
        }).join('')}</optgroup>`
      : '';
    const sceneOptGroups = [
      obsGroupHtml,
      ...(catalog.packs || []).map((p) => {
        const list = scenesByPack.get(p.id) || [];
        if (!list.length) return '';
        return `<optgroup label="${esc(p.icon)} ${esc(p.name)}">${list.map((s) => `<option value="${esc(s.path)}"${previewScenePath === s.path ? ' selected' : ''}>${esc(s.icon)} ${esc(s.name)}</option>`).join('')}</optgroup>`;
      }),
      orphanScenes.length
        ? `<optgroup label="Otras escenas">${orphanScenes.map((s) => `<option value="${esc(s.path)}"${previewScenePath === s.path ? ' selected' : ''}>${esc(s.icon)} ${esc(s.name)}</option>`).join('')}</optgroup>`
        : '',
    ].join('');
    const activePreviewScene = (catalog.scenes || []).find((s) => s.path === previewScenePath) || null;
    const isPreviewPodcast = isPodcastScene(previewScenePath);
    const isHarnessPreview = previewScenePath === '/core/test-harness.html';
    const fullPreviewObsUrl = `${window.location.origin}${previewScenePath}`;
    const fusionsList = Object.values(state.fusions || {});
    const globalBd = state.global?.backdrop || { mode: 'none' };
    const activeTargetCfg = activePreviewScene ? state.targets?.[`scene:${activePreviewScene.key}`] : null;
    const previewHasCustomStyle = Boolean(activeTargetCfg && activeTargetCfg.inherit === false);
    const previewHasCustomBackdrop = Boolean(activeTargetCfg?.backdrop && !activeTargetCfg.backdrop.inherit);
    const customReason = [
      previewHasCustomStyle ? `estilo propio (<b>${esc(activeTargetCfg.theme || state.global.theme)}</b> · <b>${esc(activeTargetCfg.shape || state.global.shape)}</b>)` : '',
      previewHasCustomBackdrop ? `fondo propio (<b>${esc(describeBackdrop(activeTargetCfg.backdrop))}</b>)` : '',
    ].filter(Boolean).join(' y ');

    body.innerHTML = `
      <div class="oss-split">
        <div class="oss-preview-box">
          <div class="oss-card">
            <div class="oss-preview-toolbar" style="margin-bottom:10px;">
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                <strong style="font-size:13px;">👁️ Vista Previa en Directo</strong>
                <span class="oss-badge" id="oss-global-bd-status">OBS: ${esc(describeBackdrop(globalBd))}</span>
              </div>
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                <select class="oss-select" style="width:auto;max-width:270px;padding:4px 8px;font-size:11px;" id="oss-global-preview-src">
                  ${sceneOptGroups}
                  <option value="/core/test-harness.html"${isHarnessPreview ? ' selected' : ''}>🧪 Banco de Pruebas (Panel+Cam+Barra)</option>
                </select>
                ${!isHarnessPreview ? `<button type="button" class="oss-btn oss-btn-primary oss-btn-sm" id="oss-global-copy-obs-top">📋 Copiar URL OBS</button>` : ''}
                <div class="oss-bg-switcher" title="Solo cambia el fondo de contraste aquí en el panel; NO afecta a OBS">
                  <button type="button" class="${previewBg === 'dark' ? 'is-active' : ''}" data-pbg="dark">Oscuro</button>
                  <button type="button" class="${previewBg === 'checker' ? 'is-active' : ''}" data-pbg="checker">Ajedrez</button>
                  <button type="button" class="${previewBg === 'light' ? 'is-active' : ''}" data-pbg="light">Claro</button>
                </div>
              </div>
            </div>
            ${(previewHasCustomStyle || previewHasCustomBackdrop) ? `
              <div id="oss-global-custom-scene-notice" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:8px 12px;margin-bottom:10px;border-radius:8px;border:1px solid var(--ui-accent);background:rgba(245,158,11,0.12);font-size:12px;">
                <span>⚠️ Esta escena tiene ${customReason}, por eso no refleja todos los cambios Globales.</span>
                <button type="button" class="oss-btn oss-btn-sm" data-reset-preview-scene="${esc(activePreviewScene.key)}">↺ Hacer que herede el Global</button>
              </div>
            ` : ''}
            <div id="oss-global-stage" class="oss-stage ${previewBg === 'checker' ? 'bg-checker' : (previewBg === 'light' ? 'bg-light' : '')}">
              <iframe id="oss-global-iframe" src="${esc(previewScenePath)}?preview=1" title="Preview Global"></iframe>
            </div>
            <div class="oss-obs-url-bar">
              ${isHarnessPreview ? `
                <div class="oss-obs-url-hint">💡 Estás viendo el <b>Banco de Pruebas</b>. Elige arriba una escena real (ej. Podcast, Pomodoro, Speedrun...) para ver su URL directa de OBS y sus controles propios.</div>
              ` : `
                <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                  <div class="oss-url-pill" style="flex:1;min-width:200px;cursor:pointer;" id="oss-global-obs-url" title="Clic para copiar URL OBS: ${esc(fullPreviewObsUrl)}">${esc(fullPreviewObsUrl)}</div>
                  <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" id="oss-global-copy-obs">📋 Copiar URL OBS</button>
                  <a class="oss-btn oss-btn-sm" href="${esc(previewScenePath)}" target="_blank">🖥️ 1920×1080</a>
                </div>
                <div class="oss-obs-url-hint">💡 Pega esta URL en OBS (Fuente Navegador <b>1920×1080</b>). Oscuro/Ajedrez/Claro arriba es solo fondo de prueba del visor; para poner un fondo real en OBS usa <b>🖼️ Fondo de Escena</b> a la derecha.</div>
              `}
            </div>
          </div>

          <div id="oss-global-controls-mount"></div>
        </div>

        <div style="display:flex;flex-direction:column;gap:14px;">
          <div id="oss-global-ae-mount"></div>
          <div id="oss-global-backdrop-mount"></div>
          <div class="oss-card">
            <div class="oss-card-title">
              <span>⚡ Perfiles Guardados</span>
              <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" id="oss-save-as-profile">⚡ Guardar estilo actual como Perfil</button>
            </div>
            ${fusionsList.length ? `
              <div style="display:flex;flex-wrap:wrap;gap:6px;">
                ${fusionsList.map((f) => `
                  <button type="button" class="oss-btn oss-btn-sm" data-quick-fusion="${esc(f.id)}" title="${esc(f.theme || '')} · ${esc(f.shape || '')}">
                    ${esc(f.icon || '⚡')} ${esc(f.name)}
                  </button>
                `).join('')}
              </div>
            ` : `<div style="font-size:12px;color:var(--ui-text-dim);">Guarda esta combinación exacta de colores, forma, fondo y ajustes como un Perfil reutilizable en 1 clic.</div>`}
          </div>
        </div>
      </div>

      <div class="oss-card" style="margin-top:18px;">
        <div class="oss-card-title">
          <span>📦 Biblioteca de Packs (${(catalog.packs || []).length})</span>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <label class="oss-btn oss-btn-sm" style="cursor:pointer;">
              📥 Importar Pack (.zip)
              <input type="file" accept=".zip" id="oss-import-zip" hidden>
            </label>
            <button type="button" class="oss-btn oss-btn-sm" id="oss-new-pack-btn">➕ Nuevo Pack</button>
          </div>
        </div>
        <div class="oss-cards-grid">
          ${(catalog.packs || []).map((p) => {
            const themeCount = (p.themes || []).length;
            const shapeCount = (p.shapes || []).length;
            const hasApplyTarget = themeCount > 0 || shapeCount > 0;
            const defShape = findShapeInfo(p.defaultShape);
            const isPackActive = Boolean(hasApplyTarget)
              && (!p.defaultTheme || state.global.theme === p.defaultTheme)
              && (!p.defaultShape || state.global.shape === p.defaultShape);
            return `
            <div class="oss-pack-card">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <div>
                  <strong style="font-size:14px;">${esc(p.icon)} ${esc(p.name)}</strong>
                  <div style="font-size:11px;color:var(--ui-text-dim);margin-top:2px;">${themeCount} paletas · ${shapeCount} formas</div>
                </div>
                <a class="oss-btn oss-btn-sm" href="${esc(DesignAPI.exportPackUrl(p.id))}">📤 .zip</a>
              </div>
              <div style="font-size:12px;color:var(--ui-text-dim);">${esc(p.description)}</div>
              ${hasApplyTarget ? `
                <button type="button" class="oss-btn ${isPackActive ? 'oss-btn-primary' : ''} oss-btn-sm" data-apply-pack="${esc(p.id)}" title="Activa la paleta y forma principal del pack en Global">
                  ✨ Aplicar Pack${p.defaultShape ? ` (${esc(defShape.icon)} ${esc(defShape.name)})` : ''}
                </button>
              ` : ''}
              ${themeCount ? `
                <div class="oss-pack-section-label">Paletas de color</div>
                <div style="display:flex;flex-wrap:wrap;gap:6px;">
                  ${(p.themes || []).map((t) => `
                    <button type="button" class="oss-btn oss-btn-sm ${state.global.theme === t.id ? 'oss-btn-primary' : ''}" data-quick-theme="${esc(t.id)}">
                      <span style="width:10px;height:10px;border-radius:50%;background:${esc(t.colors.accent)};display:inline-block;"></span>
                      ${t.custom ? '⭐ ' : ''}${esc(t.name)}
                    </button>
                  `).join('')}
                </div>
              ` : ''}
            </div>`;
          }).join('')}
        </div>
      </div>
    `;

    const stage = body.querySelector('#oss-global-stage');
    const iframe = body.querySelector('#oss-global-iframe');
    stageRo = attachStageScaler(stage, iframe, isHarnessPreview ? 960 : 1920, isHarnessPreview ? 540 : 1080);

    if (iframe && isPreviewPodcast) {
      iframe.addEventListener('load', () => {
        const curCams = Math.max(1, Math.min(8, Number(overlayTexts?.chill?.podcastCameras || 2)));
        postTextsPreview(iframe, { chill: { podcastCameras: curCams } });
      });
    }

    const bdBadgeEl = body.querySelector('#oss-global-bd-status');
    editorHandle = mountAppearanceEditor(body.querySelector('#oss-global-ae-mount'), {
      targetId: 'global',
      isGlobal: true,
      getPreviewIframe: () => body.querySelector('#oss-global-iframe'),
      catalog,
      state,
      onSaved: (res) => {
        if (res?.state) state = res.state;
        const badge = rootEl.querySelector('.oss-header .oss-badge');
        if (badge) badge.textContent = `GLOBAL: ${state.global.theme} · ${state.global.shape}`;
        body.querySelectorAll('[data-quick-theme]').forEach((btn) => {
          btn.classList.toggle('oss-btn-primary', btn.dataset.quickTheme === state.global.theme);
        });
      },
    });

    backdropHandle = mountBackdropEditor(body.querySelector('#oss-global-backdrop-mount'), {
      targetId: 'global',
      isGlobal: true,
      getPreviewIframe: () => body.querySelector('#oss-global-iframe'),
      catalog,
      state,
      onPreviewChanged: (effBd) => {
        if (bdBadgeEl) bdBadgeEl.textContent = `OBS: ${describeBackdrop(effBd)}`;
      },
      onSaved: (res) => {
        if (res?.state) state = res.state;
        if (bdBadgeEl) bdBadgeEl.textContent = `OBS: ${describeBackdrop(state.global?.backdrop)}`;
      },
    });

    controlsHandle = mountSceneControls(body.querySelector('#oss-global-controls-mount'), {
      scene: activePreviewScene,
      overlayTexts,
      getPreviewIframe: () => body.querySelector('#oss-global-iframe'),
      onTextsUpdated: (nextTexts) => { overlayTexts = nextTexts; },
    });

    body.querySelector('#oss-global-preview-src').addEventListener('change', (e) => {
      previewScenePath = e.target.value;
      renderGlobalTab(body);
    });

    body.querySelectorAll('[data-pbg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        previewBg = btn.dataset.pbg;
        stage.className = `oss-stage ${previewBg === 'checker' ? 'bg-checker' : (previewBg === 'light' ? 'bg-light' : '')}`;
        body.querySelectorAll('[data-pbg]').forEach((b) => b.classList.toggle('is-active', b.dataset.pbg === previewBg));
      });
    });

    body.querySelectorAll('#oss-global-copy-obs, #oss-global-copy-obs-top, #oss-global-obs-url').forEach((el) => {
      el.addEventListener('click', () => copyToClipboard(fullPreviewObsUrl, 'URL de escena OBS'));
    });

    const resetPreviewBtn = body.querySelector('[data-reset-preview-scene]');
    if (resetPreviewBtn) {
      resetPreviewBtn.addEventListener('click', async () => {
        try {
          const res = await DesignAPI.resetTarget(`scene:${resetPreviewBtn.dataset.resetPreviewScene}`);
          state = res.state;
          showToast('↺ Escena sincronizada con el Estilo Global');
          renderGlobalTab(body);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }

    body.querySelector('#oss-save-as-profile').addEventListener('click', async () => {
      const name = window.prompt('Nombre del nuevo Perfil (guarda Paleta + Forma + ajustes + fondo actuales):');
      if (!name || !name.trim()) return;
      const dr = editorHandle?.getDraft?.() || state.global || {};
      const bdDraft = backdropHandle?.getDraft?.() || state.global?.backdrop;
      try {
        await DesignAPI.saveFusion({
          name: name.trim(),
          theme: dr.theme || state.global.theme,
          shape: dr.shape || state.global.shape,
          overrides: dr.overrides || {},
          ...(bdDraft ? { backdrop: bdDraft } : {}),
          applyToGlobal: true,
          members: [],
        });
        showToast(`⚡ Perfil '${name.trim()}' guardado`);
        await renderRoot();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    body.querySelectorAll('[data-quick-fusion]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const res = await DesignAPI.activateFusion(btn.dataset.quickFusion);
          state = res.state;
          showToast('⚡ Perfil activado en directo');
          await renderRoot();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    body.querySelectorAll('[data-apply-pack]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pack = (catalog.packs || []).find((p) => p.id === btn.dataset.applyPack);
        if (!pack) return;
        const allThemeIds = new Set((catalog.packs || []).flatMap((pk) => (pk.themes || []).map((t) => t.id)));
        const allShapeIds = new Set((catalog.packs || []).flatMap((pk) => (pk.shapes || []).map((s) => s.id)));
        const nextTheme = allThemeIds.has(pack.defaultTheme) ? pack.defaultTheme : pack.themes?.[0]?.id;
        const nextShape = allShapeIds.has(pack.defaultShape) ? pack.defaultShape : pack.shapes?.[0]?.id;
        const patch = { overrides: {}, replaceOverrides: true };
        if (nextTheme) patch.theme = nextTheme;
        if (nextShape) patch.shape = nextShape;
        try {
          const res = await DesignAPI.saveGlobal(patch);
          state = res.state;
          renderRoot();
          showToast(`✨ Pack '${pack.name}' aplicado (${state.global.theme} · ${state.global.shape})`);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    body.querySelectorAll('[data-quick-theme]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await DesignAPI.saveGlobal({ theme: btn.dataset.quickTheme });
        state = res.state;
        renderRoot();
        showToast(`🎨 Paleta global cambiada a ${btn.dataset.quickTheme}`);
      });
    });

    body.querySelector('#oss-import-zip').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const res = await DesignAPI.importPackZip(file);
        DesignAPI.invalidateCatalog();
        showToast(`✓ Pack '${res.packId}' importado (${res.themes ?? 0} temas, ${res.shapes ?? 0} formas, ${res.scenes ?? 0} escenas)`);
        await renderRoot();
      } catch (err) {
        showToast(`Error importando ZIP: ${err.message}`, 'error');
      }
    });

    body.querySelector('#oss-new-pack-btn').addEventListener('click', async () => {
      const name = window.prompt('Nombre del nuevo Pack de Temas:');
      if (!name) return;
      try {
        await DesignAPI.createPack({ name });
        DesignAPI.invalidateCatalog();
        showToast(`✓ Pack '${name}' creado`);
        await renderRoot();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  };

  const renderScenesTab = (body) => {
    const presets = buildStylePresets(catalog);
    const pres = getObsPresence();
    const obsConnMap = new Map((pres.connected || []).map((c) => [c.sceneKey, c]));
    const obsPinnedSet = new Set(pres.pinned || []);
    const obsRecentSet = new Set(pres.recentObs || []);
    const isMyObsScene = (key) => pres.activeSceneKey === key || obsConnMap.has(key) || obsPinnedSet.has(key) || obsRecentSet.has(key);

    const scenes = (catalog.scenes || []).filter((s) => {
      if (scenePackFilter === '__obs__' && !isMyObsScene(s.key)) return false;
      else if (scenePackFilter !== 'all' && scenePackFilter !== '__obs__' && s.packId !== scenePackFilter) return false;
      if (sceneSearch && !`${s.name} ${s.key} ${s.category || ''}`.toLowerCase().includes(sceneSearch.toLowerCase())) return false;
      return true;
    });

    const gShapeInfo = findShapeInfo(state.global.shape);

    body.innerHTML = `
      <div class="oss-info-banner">
        💡 Todas las escenas son plantillas de layout: a cualquiera (ej. <b>Podcast</b>, <b>Just Chatting</b> o <b>Gameplay</b>) puedes aplicarle la apariencia o el fondo que quieras al instante.
      </div>

      <div class="oss-card" style="margin-bottom:16px;display:flex;gap:10px;flex-wrap:wrap;align-items:center;">
        <select class="oss-select" style="width:260px;" id="oss-scenes-pack-filter">
          <option value="all"${scenePackFilter === 'all' ? ' selected' : ''}>Todos los Packs (${(catalog.scenes || []).length} escenas)</option>
          <option value="__obs__"${scenePackFilter === '__obs__' ? ' selected' : ''}>🟢 En tu OBS / Fijadas</option>
          ${(catalog.packs || []).map((p) => `<option value="${esc(p.id)}"${scenePackFilter === p.id ? ' selected' : ''}>${esc(p.icon)} ${esc(p.name)}</option>`).join('')}
        </select>
        <input type="text" class="oss-input" style="flex:1;min-width:200px;" placeholder="Buscar escena (ej: podcast, chatting, desk, speedrun...)" value="${esc(sceneSearch)}" id="oss-scenes-search">
      </div>

      <div class="oss-cards-grid">
        ${scenes.map((s) => {
          const tid = `scene:${s.key}`;
          const tState = (state.targets || {})[tid];
          const isCustom = tState && tState.inherit === false;
          const effTheme = isCustom ? (tState.theme || state.global.theme) : state.global.theme;
          const effShape = isCustom ? (tState.shape || state.global.shape) : state.global.shape;
          const shInfo = findShapeInfo(effShape);
          const matchedPreset = isCustom ? presets.find((p) => p.theme === effTheme && p.shape === effShape) : null;
          const bdLabel = describeBackdrop(tState?.backdrop, state.global?.backdrop);
          const fullUrl = `${window.location.origin}${s.path}`;
          const connInfo = obsConnMap.get(s.key);
          const isOnAir = pres.activeSceneKey === s.key;
          const isPinned = obsPinnedSet.has(s.key);
          return `
            <div class="oss-scene-card">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                <div>
                  <div style="font-size:14px;font-weight:700;">${esc(s.icon)} ${esc(s.name)} ${isOnAir ? '<span class="oss-chip-state is-air">🔴 EN AIRE</span>' : (connInfo?.source === 'obs' ? '<span class="oss-chip-state is-obs">🟢 OBS</span>' : '')}</div>
                  <div style="font-size:11px;color:var(--ui-text-dim);margin-top:2px;">Layout de ${esc(s.packId)} · Fondo: ${esc(bdLabel)}</div>
                </div>
                <div style="display:flex;align-items:center;gap:6px;">
                  <button type="button" class="oss-chip-pin ${isPinned ? 'is-pinned' : ''}" data-pin-scene="${esc(s.key)}" title="${isPinned ? 'Quitar de En Directo' : 'Fijar en Directo'}">${isPinned ? '★' : '☆'}</button>
                  <span class="oss-badge">${isCustom ? `🎯 ${esc(effTheme)} · ${esc(shInfo.icon)} ${esc(shInfo.name)}` : `🌐 Global (${esc(gShapeInfo.icon)} ${esc(gShapeInfo.name)})`}</span>
                </div>
              </div>
              <div class="oss-field">
                <label class="oss-label">Estilo visual aplicado a esta escena</label>
                <select class="oss-select oss-select-sm" data-quick-scene-style="${esc(s.key)}">
                  <option value="__global__"${!isCustom ? ' selected' : ''}>🌐 Seguir estilo Global (${esc(state.global.theme)} · ${esc(gShapeInfo.icon)})</option>
                  ${isCustom && !matchedPreset ? `<option value="__custom__" selected>🎨 Personalizado (${esc(effTheme)} · ${esc(shInfo.name)})</option>` : ''}
                  <optgroup label="✨ Vestir esta escena con un Estilo (Tema + Forma)">
                    ${presets.map((p) => `<option value="${esc(p.theme)}::${esc(p.shape)}"${matchedPreset?.id === p.id ? ' selected' : ''}>${esc(p.icon)} ${esc(p.label)}</option>`).join('')}
                  </optgroup>
                </select>
              </div>
              <div class="oss-url-pill" style="cursor:pointer;" data-copy-url="${esc(fullUrl)}" title="Clic para copiar URL OBS: ${esc(fullUrl)}">${esc(fullUrl)}</div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" data-copy-url="${esc(fullUrl)}">📋 Copiar URL OBS</button>
                <button type="button" class="oss-btn oss-btn-sm" data-edit-scene="${esc(s.key)}">🎛️ Configurar</button>
                <button type="button" class="oss-btn oss-btn-sm" data-edit-scene-bd="${esc(s.key)}">🖼️ Fondo</button>
                <a class="oss-btn oss-btn-sm" href="${esc(s.path)}" target="_blank">🖥️ 1920×1080</a>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    body.querySelector('#oss-scenes-pack-filter').addEventListener('change', (e) => {
      scenePackFilter = e.target.value;
      renderScenesTab(body);
    });
    body.querySelector('#oss-scenes-search').addEventListener('input', (e) => {
      sceneSearch = e.target.value;
      renderScenesTab(body);
      const inp = body.querySelector('#oss-scenes-search');
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    });
    body.querySelectorAll('[data-quick-scene-style]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const sceneKey = sel.dataset.quickSceneStyle;
        const targetId = `scene:${sceneKey}`;
        const val = sel.value;
        try {
          if (val === '__global__') {
            const res = await DesignAPI.resetTarget(targetId);
            state = res.state;
            showToast('🌐 Escena restaurada al estilo global');
          } else if (val.includes('::')) {
            const [theme, shape] = val.split('::');
            const res = await DesignAPI.saveTarget(targetId, {
              inherit: false,
              theme,
              shape,
              overrides: {},
              replaceOverrides: true,
            });
            state = res.state;
            showToast(`✨ Estilo aplicado en directo (${theme} · ${shape})`);
          }
          renderScenesTab(body);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
    body.querySelectorAll('[data-copy-url]').forEach((btn) => {
      btn.addEventListener('click', () => copyToClipboard(btn.dataset.copyUrl, 'URL de escena OBS'));
    });
    body.querySelectorAll('[data-edit-scene]').forEach((btn) => {
      btn.addEventListener('click', () => openSceneModal(btn.dataset.editScene, 'appearance'));
    });
    body.querySelectorAll('[data-edit-scene-bd]').forEach((btn) => {
      btn.addEventListener('click', () => openSceneModal(btn.dataset.editSceneBd, 'backdrop'));
    });
    body.querySelectorAll('[data-pin-scene]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await togglePinScene(btn.dataset.pinScene);
          renderScenesTab(body);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  };

  const openSceneModal = (sceneKey, initialTab = 'appearance') => {
    const scene = (catalog.scenes || []).find((s) => s.key === sceneKey);
    if (!scene) return;
    const targetId = `scene:${scene.key}`;
    const fullUrl = `${window.location.origin}${scene.path}`;
    const isPodcast = isPodcastScene(scene);
    let modalTab = initialTab || 'appearance';
    let modalBg = previewBg || 'dark';
    let modalAe = null;
    let modalBd = null;
    let modalControls = null;
    let modalRo = null;

    const backdrop = document.createElement('div');
    backdrop.className = 'oss-ui oss-modal-backdrop';
    backdrop.innerHTML = `
      <div class="oss-modal">
        <div class="oss-modal-header">
          <div style="display:flex;align-items:center;gap:10px;">
            <span style="font-size:20px;">${esc(scene.icon)}</span>
            <div>
              <strong style="font-size:15px;">${esc(scene.name)}</strong>
              <div style="font-size:11px;color:var(--ui-text-dim);">${esc(scene.path)}</div>
            </div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <button type="button" class="oss-btn oss-btn-sm" data-copy-obs>📋 Copiar URL OBS</button>
            <a class="oss-btn oss-btn-sm" href="${esc(scene.path)}" target="_blank">🖥️ Pantalla Completa</a>
            <button type="button" class="oss-btn oss-btn-sm" data-close>✕ Cerrar</button>
          </div>
        </div>
        <div class="oss-modal-body">
          <div class="oss-split">
            <div class="oss-preview-box">
              <div class="oss-preview-toolbar">
                <strong style="font-size:12px;">👁️ Vista Previa 1920×1080</strong>
                <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                  <div class="oss-bg-switcher" title="Solo cambia el fondo de prueba del visor; no afecta a OBS">
                    <button type="button" class="${modalBg === 'dark' ? 'is-active' : ''}" data-mbg="dark">Oscuro</button>
                    <button type="button" class="${modalBg === 'checker' ? 'is-active' : ''}" data-mbg="checker">Ajedrez</button>
                    <button type="button" class="${modalBg === 'light' ? 'is-active' : ''}" data-mbg="light">Claro</button>
                  </div>
                </div>
              </div>
              <div class="oss-stage ${modalBg === 'checker' ? 'bg-checker' : (modalBg === 'light' ? 'bg-light' : '')}" id="oss-modal-stage">
                <iframe id="oss-modal-iframe" src="${esc(scene.path)}?preview=1" title="${esc(scene.name)}"></iframe>
              </div>
              <div class="oss-tabs" style="margin-bottom:0;">
                <button type="button" class="oss-tab-btn" data-mtab="appearance">🎨 Apariencia y Forma</button>
                <button type="button" class="oss-tab-btn" data-mtab="texts">🎛️ Controles y Textos</button>
                <button type="button" class="oss-tab-btn" data-mtab="backdrop">🖼️ Fondo / Backdrop</button>
              </div>
            </div>
            <div id="oss-scene-modal-pane"></div>
          </div>
        </div>
      </div>
    `;

    const cleanup = () => {
      if (modalAe) modalAe.destroy();
      if (modalBd) modalBd.destroy();
      if (modalControls) modalControls.destroy();
      if (modalRo) modalRo.disconnect();
      backdrop.remove();
      renderRoot();
    };

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop || e.target.closest('[data-close]')) cleanup();
    });
    backdrop.querySelector('[data-copy-obs]').addEventListener('click', () => copyToClipboard(fullUrl, scene.name));

    const pane = backdrop.querySelector('#oss-scene-modal-pane');
    const stage = backdrop.querySelector('#oss-modal-stage');
    const iframe = backdrop.querySelector('#oss-modal-iframe');

    if (iframe && isPodcast) {
      iframe.addEventListener('load', () => {
        const cams = Math.max(1, Math.min(8, Number(overlayTexts?.chill?.podcastCameras || 2)));
        postTextsPreview(iframe, { chill: { podcastCameras: cams } });
      });
    }

    backdrop.querySelectorAll('[data-mbg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        modalBg = btn.dataset.mbg;
        stage.className = `oss-stage ${modalBg === 'checker' ? 'bg-checker' : (modalBg === 'light' ? 'bg-light' : '')}`;
        backdrop.querySelectorAll('[data-mbg]').forEach((b) => b.classList.toggle('is-active', b.dataset.mbg === modalBg));
      });
    });

    const renderModalPane = () => {
      if (modalAe) { modalAe.destroy(); modalAe = null; }
      if (modalBd) { modalBd.destroy(); modalBd = null; }
      if (modalControls) { modalControls.destroy(); modalControls = null; }
      backdrop.querySelectorAll('[data-mtab]').forEach((b) => b.classList.toggle('is-active', b.dataset.mtab === modalTab));

      if (modalTab === 'appearance') {
        modalAe = mountAppearanceEditor(pane, {
          targetId,
          isGlobal: false,
          getPreviewIframe: () => iframe,
          catalog,
          state,
          onSaved: (res) => { if (res?.state) state = res.state; },
        });
      } else if (modalTab === 'texts') {
        modalControls = mountSceneControls(pane, {
          scene,
          overlayTexts,
          getPreviewIframe: () => iframe,
          onTextsUpdated: (nextTexts) => {
            overlayTexts = nextTexts;
          },
        });
      } else {
        modalBd = mountBackdropEditor(pane, {
          targetId,
          isGlobal: false,
          getPreviewIframe: () => iframe,
          catalog,
          state,
          onSaved: (res) => { if (res?.state) state = res.state; },
        });
      }
    };

    backdrop.querySelectorAll('[data-mtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        modalTab = btn.dataset.mtab;
        renderModalPane();
      });
    });

    document.body.appendChild(backdrop);
    modalRo = attachStageScaler(stage, iframe, 1920, 1080);
    renderModalPane();
  };

  const renderFusionsTab = (body) => {
    const fusions = Object.values(state.fusions || {});
    const allTargets = [
      ...(catalog.widgets || []).map((w) => ({ id: `widget:${w.id}`, label: `${w.icon} Widget: ${w.name}` })),
      ...(catalog.alerts || []).map((a) => ({ id: a.targetId, label: `${a.icon} ${a.name}` })),
      ...(catalog.scenes || []).map((s) => ({ id: `scene:${s.key}`, label: `${s.icon} ${s.name}` })),
    ];
    let editingOverrides = { ...(state.global?.overrides || {}) };
    const ovCount = Object.keys(editingOverrides).length;

    body.innerHTML = `
      <div class="oss-info-banner">
        💡 Los <b>Perfiles / Fusiones</b> guardan tus combinaciones completas (<b>Tema + Forma + colores y bordes personalizados</b>) independientes de cualquier pack para cambiar tu directo en 1 clic.
      </div>
      <div class="oss-split">
        <form class="oss-card" id="oss-fusion-form" style="display:flex;flex-direction:column;gap:12px;">
          <input type="hidden" name="fusionId" value="">
          <div class="oss-card-title">
            <span id="oss-fusion-form-title">⚡ Nuevo Perfil / Fusión de Directo</span>
            <button type="button" class="oss-btn oss-btn-sm" id="oss-fusion-capture-current">📋 Capturar diseño actual</button>
          </div>
          <div class="oss-grid-2">
            <div class="oss-field">
              <label class="oss-label">Nombre del Perfil</label>
              <input class="oss-input" name="name" placeholder="Ej: Podcast Polaroid + Mis Colores" required>
            </div>
            <div class="oss-field">
              <label class="oss-label">Paleta / Tema</label>
              <select class="oss-select" name="theme">
                ${(catalog.packs || []).filter((p) => (p.themes || []).length > 0).map((p) => `<optgroup label="${esc(p.name)}">${(p.themes || []).map((t) => `<option value="${esc(t.id)}"${t.id === state.global.theme ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</optgroup>`).join('')}
              </select>
            </div>
            <div class="oss-field">
              <label class="oss-label">Forma Física</label>
              <select class="oss-select" name="shape">
                ${(catalog.packs || []).filter((p) => (p.shapes || []).length > 0).map((p) => `<optgroup label="${esc(p.name)}">${(p.shapes || []).map((s) => `<option value="${esc(s.id)}"${s.id === state.global.shape ? ' selected' : ''}>${esc(s.icon)} ${esc(s.name)}</option>`).join('')}</optgroup>`).join('')}
              </select>
            </div>
            <div class="oss-field" style="justify-content:flex-end;">
              <span class="oss-badge" id="oss-fusion-ov-badge">${ovCount ? `✓ Incluye ${ovCount} ajustes propios` : 'Solo Tema + Forma'}</span>
            </div>
          </div>
          <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
            <input type="checkbox" name="applyToGlobal" checked>
            🌐 Aplicar a todo el directo (Diseño Global)
          </label>
          <div class="oss-field">
            <label class="oss-label">Y / O aplicar a elementos concretos</label>
            <div style="max-height:200px;overflow-y:auto;border:1px solid var(--ui-border);border-radius:8px;padding:8px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;background:var(--ui-bg-input);">
              ${allTargets.map((t) => `
                <label style="display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;">
                  <input type="checkbox" name="members" value="${esc(t.id)}">
                  <span>${esc(t.label)}</span>
                </label>
              `).join('')}
            </div>
          </div>
          <div style="display:flex;gap:8px;justify-content:flex-end;">
            <button type="button" class="oss-btn oss-btn-sm" id="oss-fusion-cancel-edit" hidden>✕ Cancelar edición</button>
            <button type="submit" class="oss-btn oss-btn-primary" id="oss-fusion-submit-btn">💾 Guardar Perfil</button>
          </div>
        </form>

        <div class="oss-card">
          <div class="oss-card-title"><span>📋 Perfiles Guardados (${fusions.length})</span></div>
          ${fusions.length ? `
            <div style="display:flex;flex-direction:column;gap:10px;">
              ${fusions.map((f) => {
                const memCount = (f.members || []).length;
                const ovLen = Object.keys(f.overrides || {}).length;
                const scopeLabel = (f.applyToGlobal || !memCount) ? '🌐 Global' : `${memCount} elementos`;
                return `
                <div class="oss-scene-card" style="padding:12px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                    <strong>${esc(f.icon || '⚡')} ${esc(f.name)}</strong>
                    <span class="oss-badge">${esc(scopeLabel)}${memCount && f.applyToGlobal ? ` + ${memCount}` : ''}</span>
                  </div>
                  <div style="font-size:12px;color:var(--ui-text-dim);">Tema: <b>${esc(f.theme)}</b> · Forma: <b>${esc(f.shape)}</b>${ovLen ? ` · ${ovLen} ajustes` : ''}</div>
                  <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" data-act-fusion="${esc(f.id)}">⚡ Activar en Directo</button>
                    <button type="button" class="oss-btn oss-btn-sm" data-edit-fusion="${esc(f.id)}">✏️ Editar</button>
                    <button type="button" class="oss-btn oss-btn-danger oss-btn-sm" data-del-fusion="${esc(f.id)}">🗑️ Borrar</button>
                  </div>
                </div>`;
              }).join('')}
            </div>
          ` : `<div style="font-size:13px;color:var(--ui-text-dim);padding:16px;">Aún no tienes perfiles guardados. Crea uno arriba (o desde el Diseñador) para cambiar todo tu directo en 1 clic.</div>`}
        </div>
      </div>
    `;

    const fForm = body.querySelector('#oss-fusion-form');
    const fOvBadge = body.querySelector('#oss-fusion-ov-badge');
    const fTitle = body.querySelector('#oss-fusion-form-title');
    const fSubmit = body.querySelector('#oss-fusion-submit-btn');
    const fCancel = body.querySelector('#oss-fusion-cancel-edit');

    const updateOvBadge = () => {
      const cnt = Object.keys(editingOverrides || {}).length;
      fOvBadge.textContent = cnt ? `✓ Incluye ${cnt} ajustes propios` : 'Solo Tema + Forma';
    };

    body.querySelector('#oss-fusion-capture-current').addEventListener('click', () => {
      fForm.querySelector('[name="theme"]').value = state.global.theme;
      fForm.querySelector('[name="shape"]').value = state.global.shape;
      editingOverrides = { ...(state.global.overrides || {}) };
      updateOvBadge();
      showToast('📋 Estilo, colores y ajustes actuales capturados');
    });

    fCancel.addEventListener('click', () => {
      fForm.reset();
      fForm.querySelector('[name="fusionId"]').value = '';
      fForm.querySelector('[name="theme"]').value = state.global.theme;
      fForm.querySelector('[name="shape"]').value = state.global.shape;
      fForm.querySelector('[name="applyToGlobal"]').checked = true;
      editingOverrides = { ...(state.global.overrides || {}) };
      fTitle.textContent = '⚡ Nuevo Perfil / Fusión de Directo';
      fSubmit.textContent = '💾 Guardar Perfil';
      fCancel.hidden = true;
      updateOvBadge();
    });

    body.querySelectorAll('[data-edit-fusion]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const f = (state.fusions || {})[btn.dataset.editFusion];
        if (!f) return;
        fForm.querySelector('[name="fusionId"]').value = f.id;
        fForm.querySelector('[name="name"]').value = f.name || '';
        if (f.theme) fForm.querySelector('[name="theme"]').value = f.theme;
        if (f.shape) fForm.querySelector('[name="shape"]').value = f.shape;
        fForm.querySelector('[name="applyToGlobal"]').checked = Boolean(f.applyToGlobal) || !(f.members || []).length;
        const memSet = new Set(f.members || []);
        fForm.querySelectorAll('input[name="members"]').forEach((chk) => {
          chk.checked = memSet.has(chk.value);
        });
        editingOverrides = { ...(f.overrides || {}) };
        fTitle.textContent = `✏️ Editando Perfil: ${f.name}`;
        fSubmit.textContent = '💾 Actualizar Perfil';
        fCancel.hidden = false;
        updateOvBadge();
      });
    });

    fForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const fid = String(fd.get('fusionId') || '').trim();
      try {
        await DesignAPI.saveFusion({
          ...(fid ? { id: fid } : {}),
          name: fd.get('name'),
          theme: fd.get('theme'),
          shape: fd.get('shape'),
          overrides: editingOverrides,
          applyToGlobal: fForm.querySelector('[name="applyToGlobal"]').checked,
          members: fd.getAll('members'),
        });
        showToast(fid ? '✓ Perfil actualizado' : '✓ Perfil guardado');
        await renderRoot();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    body.querySelectorAll('[data-act-fusion]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await DesignAPI.activateFusion(btn.dataset.actFusion);
        state = res.state;
        showToast('⚡ Perfil activado en directo');
        await renderRoot();
      });
    });

    body.querySelectorAll('[data-del-fusion]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (btn.dataset.armed !== '1') {
          btn.dataset.armed = '1';
          const orig = btn.textContent;
          btn.dataset.origLabel = orig;
          btn.textContent = '⚠️ ¿Confirmar borrar?';
          setTimeout(() => {
            if (btn.isConnected && btn.dataset.armed === '1') {
              btn.dataset.armed = '';
              btn.textContent = btn.dataset.origLabel || '🗑️ Borrar';
            }
          }, 3500);
          return;
        }
        await DesignAPI.deleteFusion(btn.dataset.delFusion);
        showToast('✓ Perfil eliminado');
        await renderRoot();
      });
    });
  };

  renderRoot();
  return {
    refresh: renderRoot,
    async selectScene(sceneKey) {
      if (!catalog) await loadAll();
      const s = (catalog?.scenes || []).find((item) => item.key === sceneKey);
      if (!s) return;
      previewScenePath = s.path;
      activeTab = 'global';
      await renderRoot();
    },
  };
}
