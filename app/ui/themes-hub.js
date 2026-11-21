/**
 * OPEN STREAM SUITE v5 — Hub de Temas, Packs, Escenas y Perfiles (app/ui/themes-hub.js)
 */
import { DesignAPI, OverlayTextsAPI, copyToClipboard, esc, showToast } from './api-client.js';
import { mountAppearanceEditor } from './appearance-editor.js';
import { openMediaPicker } from './media-picker.js';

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
  let previewScenePath = '/core/test-harness.html';
  let editorHandle = null;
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

  const renderRoot = async () => {
    await loadAll();
    if (stageRo) { stageRo.disconnect(); stageRo = null; }
    if (editorHandle) { editorHandle.destroy(); editorHandle = null; }

    rootEl.innerHTML = `
      <div class="oss-ui">
        <div class="oss-header">
          <div>
            <h1>🎨 Temas, Formas y Escenas OBS</h1>
            <p>Un solo motor: la Paleta (Tema) y el Diseño Físico (Forma recoloreable) funcionan juntos sin pisarse.</p>
          </div>
          <span class="oss-badge">GLOBAL: ${esc(state.global.theme)} · ${esc(state.global.shape)}</span>
        </div>

        <div class="oss-tabs">
          <button type="button" class="oss-tab-btn ${activeTab === 'global' ? 'is-active' : ''}" data-tab="global">🌐 Apariencia Global & Packs</button>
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
    body.innerHTML = `
      <div class="oss-split">
        <div class="oss-preview-box">
          <div class="oss-card">
            <div class="oss-preview-toolbar" style="margin-bottom:10px;">
              <strong style="font-size:13px;">👁️ Vista Previa en Directo</strong>
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                <select class="oss-select" style="width:auto;padding:4px 8px;font-size:11px;" id="oss-global-preview-src">
                  <option value="/core/test-harness.html"${previewScenePath === '/core/test-harness.html' ? ' selected' : ''}>🧪 Banco de Pruebas (Panel+Cam+Barra)</option>
                  ${(catalog.scenes || []).slice(0, 12).map((s) => `<option value="${esc(s.path)}"${previewScenePath === s.path ? ' selected' : ''}>${esc(s.icon)} ${esc(s.name)}</option>`).join('')}
                </select>
                <div class="oss-bg-switcher">
                  <button type="button" class="${previewBg === 'dark' ? 'is-active' : ''}" data-pbg="dark">Oscuro</button>
                  <button type="button" class="${previewBg === 'checker' ? 'is-active' : ''}" data-pbg="checker">Ajedrez</button>
                  <button type="button" class="${previewBg === 'light' ? 'is-active' : ''}" data-pbg="light">Claro</button>
                </div>
              </div>
            </div>
            <div id="oss-global-stage" class="oss-stage ${previewBg === 'checker' ? 'bg-checker' : (previewBg === 'light' ? 'bg-light' : '')}">
              <iframe id="oss-global-iframe" src="${esc(previewScenePath)}?preview=1" title="Preview Global"></iframe>
            </div>
          </div>

          <div class="oss-card">
            <div class="oss-card-title">
              <span>✨ Crear / Editar Tema Personalizado</span>
              <div style="display:flex;gap:6px;">
                <label class="oss-btn oss-btn-sm" style="cursor:pointer;">
                  📥 Importar Pack (.zip)
                  <input type="file" accept=".zip" id="oss-import-zip" hidden>
                </label>
                <button type="button" class="oss-btn oss-btn-sm" id="oss-new-pack-btn">➕ Nuevo Pack</button>
              </div>
            </div>
            <form id="oss-custom-theme-form" class="oss-grid-2">
              <div class="oss-field">
                <label class="oss-label">Pack destino</label>
                <select class="oss-select" name="packId">
                  ${(catalog.packs || []).map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}
                </select>
              </div>
              <div class="oss-field">
                <label class="oss-label">Nombre del Tema</label>
                <input class="oss-input" name="name" placeholder="Mi Tema Neón" required>
              </div>
              <div class="oss-field">
                <label class="oss-label">Fondo Superficie</label>
                <input type="color" class="oss-input" style="height:36px;padding:3px;" name="surface" value="#151E29">
              </div>
              <div class="oss-field">
                <label class="oss-label">Color Borde</label>
                <input type="color" class="oss-input" style="height:36px;padding:3px;" name="border" value="#57D6C4">
              </div>
              <div class="oss-field">
                <label class="oss-label">Acento Principal</label>
                <input type="color" class="oss-input" style="height:36px;padding:3px;" name="accent" value="#57D6C4">
              </div>
              <div class="oss-field">
                <label class="oss-label">Acento Secundario</label>
                <input type="color" class="oss-input" style="height:36px;padding:3px;" name="accent2" value="#FF783F">
              </div>
              <div class="oss-field">
                <label class="oss-label">Fondo Escena</label>
                <input type="color" class="oss-input" style="height:36px;padding:3px;" name="bg" value="#0B0F14">
              </div>
              <div class="oss-field">
                <label class="oss-label">Color Texto</label>
                <input type="color" class="oss-input" style="height:36px;padding:3px;" name="text" value="#F1F5F9">
              </div>
              <div style="grid-column:1/-1;display:flex;justify-content:flex-end;">
                <button type="submit" class="oss-btn oss-btn-primary">💾 Guardar Tema y Activar</button>
              </div>
            </form>
          </div>
        </div>

        <div id="oss-global-ae-mount"></div>
      </div>

      <div class="oss-card" style="margin-top:18px;">
        <div class="oss-card-title"><span>📦 Biblioteca de Packs (${(catalog.packs || []).length})</span></div>
        <div class="oss-cards-grid">
          ${(catalog.packs || []).map((p) => `
            <div class="oss-pack-card">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <strong style="font-size:14px;">${esc(p.icon)} ${esc(p.name)}</strong>
                <a class="oss-btn oss-btn-sm" href="${esc(DesignAPI.exportPackUrl(p.id))}">📤 .zip</a>
              </div>
              <div style="font-size:12px;color:var(--ui-text-dim);">${esc(p.description)}</div>
              <div style="display:flex;flex-wrap:wrap;gap:6px;">
                ${(p.themes || []).map((t) => `
                  <button type="button" class="oss-btn oss-btn-sm ${state.global.theme === t.id ? 'oss-btn-primary' : ''}" data-quick-theme="${esc(t.id)}">
                    <span style="width:10px;height:10px;border-radius:50%;background:${esc(t.colors.accent)};display:inline-block;"></span>
                    ${esc(t.name)}
                  </button>
                `).join('')}
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;

    const stage = body.querySelector('#oss-global-stage');
    const iframe = body.querySelector('#oss-global-iframe');
    const isHarness = previewScenePath === '/core/test-harness.html';
    stageRo = attachStageScaler(stage, iframe, isHarness ? 960 : 1920, isHarness ? 540 : 1080);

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

    body.querySelectorAll('[data-quick-theme]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await DesignAPI.saveGlobal({ theme: btn.dataset.quickTheme });
        state = res.state;
        renderRoot();
        showToast(`🎨 Tema global cambiado a ${btn.dataset.quickTheme}`);
      });
    });

    body.querySelector('#oss-custom-theme-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const name = String(fd.get('name') || '').trim();
      const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || `custom_${Date.now()}`;
      try {
        await DesignAPI.saveCustomTheme({
          packId: fd.get('packId'),
          id,
          name,
          colors: {
            bg: fd.get('bg'),
            surface: fd.get('surface'),
            border: fd.get('border'),
            accent: fd.get('accent'),
            accent2: fd.get('accent2'),
            text: fd.get('text'),
            textMuted: '#94A3B8',
          },
        });
        DesignAPI.invalidateCatalog();
        const saved = await DesignAPI.saveGlobal({ theme: id });
        state = saved.state;
        await renderRoot();
        showToast(`✓ Tema '${name}' guardado y activado`);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    body.querySelector('#oss-import-zip').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const res = await DesignAPI.importPackZip(file);
        showToast(`✓ Pack '${res.packId}' importado`);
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
    const scenes = (catalog.scenes || []).filter((s) => {
      if (scenePackFilter !== 'all' && s.packId !== scenePackFilter) return false;
      if (sceneSearch && !`${s.name} ${s.key} ${s.cat}`.toLowerCase().includes(sceneSearch.toLowerCase())) return false;
      return true;
    });

    body.innerHTML = `
      <div class="oss-card" style="margin-bottom:16px;display:flex;gap:10px;flex-wrap:wrap;align-items:center;">
        <select class="oss-select" style="width:240px;" id="oss-scenes-pack-filter">
          <option value="all"${scenePackFilter === 'all' ? ' selected' : ''}>Todos los Packs (${(catalog.scenes || []).length} escenas)</option>
          ${(catalog.packs || []).map((p) => `<option value="${esc(p.id)}"${scenePackFilter === p.id ? ' selected' : ''}>${esc(p.icon)} ${esc(p.name)}</option>`).join('')}
        </select>
        <input type="text" class="oss-input" style="flex:1;min-width:200px;" placeholder="Buscar escena (ej: podcast, chatting, desk, speedrun...)" value="${esc(sceneSearch)}" id="oss-scenes-search">
      </div>

      <div class="oss-cards-grid">
        ${scenes.map((s) => {
          const tid = `scene:${s.key}`;
          const tState = (state.targets || {})[tid];
          const isCustom = tState && tState.inherit === false;
          const fullUrl = `${window.location.origin}${s.path}`;
          return `
            <div class="oss-scene-card">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                <div>
                  <div style="font-size:14px;font-weight:700;">${esc(s.icon)} ${esc(s.name)}</div>
                  <div style="font-size:11px;color:var(--ui-text-dim);margin-top:2px;">${esc(s.packId)}</div>
                </div>
                <span class="oss-badge">${isCustom ? `🎯 ${esc(tState.theme || state.global.theme)}` : '🌐 Global'}</span>
              </div>
              <div class="oss-url-pill" title="${esc(fullUrl)}">${esc(s.path)}</div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" data-edit-scene="${esc(s.key)}">✏️ Configurar</button>
                <button type="button" class="oss-btn oss-btn-sm" data-copy-url="${esc(fullUrl)}">📋 Copiar URL OBS</button>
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
    body.querySelectorAll('[data-copy-url]').forEach((btn) => {
      btn.addEventListener('click', () => copyToClipboard(btn.dataset.copyUrl, 'URL de escena OBS'));
    });
    body.querySelectorAll('[data-edit-scene]').forEach((btn) => {
      btn.addEventListener('click', () => openSceneModal(btn.dataset.editScene));
    });
  };

  const openSceneModal = (sceneKey) => {
    const scene = (catalog.scenes || []).find((s) => s.key === sceneKey);
    if (!scene) return;
    const targetId = `scene:${scene.key}`;
    const fullUrl = `${window.location.origin}${scene.path}`;
    let modalTab = 'appearance';
    let modalAe = null;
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
              <div class="oss-stage" id="oss-modal-stage">
                <iframe id="oss-modal-iframe" src="${esc(scene.path)}?preview=1" title="${esc(scene.name)}"></iframe>
              </div>
              <div class="oss-tabs" style="margin-bottom:0;">
                <button type="button" class="oss-tab-btn is-active" data-mtab="appearance">🎨 Apariencia y Forma</button>
                <button type="button" class="oss-tab-btn" data-mtab="texts">📝 Textos y Cámaras</button>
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

    const renderModalPane = () => {
      if (modalAe) { modalAe.destroy(); modalAe = null; }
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
        const ch = overlayTexts.channel || {};
        const cl = overlayTexts.chill || {};
        const oss = overlayTexts.oss || {};
        const mk = overlayTexts.maker || {};
        const pr = overlayTexts.print || {};
        const isPodcast = scene.key.includes('podcast') || scene.path.includes('podcast_talk');
        const isChatScene = scene.key === 'chill' || scene.key.includes('chat') || scene.path.includes('just_chatting') || scene.path.includes('cafe_chat');
        const cams = Number(cl.podcastCameras || 2);
        const guests = Array.isArray(cl.guestNameplates) ? cl.guestNameplates : ['INVITADO 1', 'INVITADO 2', 'INVITADO 3'];

        pane.innerHTML = `
          <form class="oss-card" id="oss-scene-texts-form" style="display:flex;flex-direction:column;gap:12px;">
            <div class="oss-card-title"><span>📝 Textos y Opciones en Vivo</span></div>
            <div class="oss-grid-2">
              <div class="oss-field">
                <label class="oss-label">Nombre del Canal</label>
                <input class="oss-input" name="channel.name" value="${esc(ch.name || 'ANDORINA')}">
              </div>
              <div class="oss-field">
                <label class="oss-label">Eslogan / Subtítulo</label>
                <input class="oss-input" name="channel.tagline" value="${esc(ch.tagline || '')}">
              </div>
            </div>
            ${isPodcast ? `
              <div class="oss-card" style="background:var(--ui-bg-elevated);padding:12px;">
                <div class="oss-label" style="margin-bottom:8px;color:var(--ui-accent);">🎙️ Configuración de Podcast / Entrevista</div>
                <div class="oss-grid-2">
                  <div class="oss-field">
                    <label class="oss-label">Número de Cámaras</label>
                    <select class="oss-select" name="chill.podcastCameras">
                      <option value="2"${cams === 2 ? ' selected' : ''}>2 Cámaras (Host + Invitado)</option>
                      <option value="3"${cams === 3 ? ' selected' : ''}>3 Cámaras (Host arriba + 2 abajo 16:9)</option>
                      <option value="4"${cams === 4 ? ' selected' : ''}>4 Cámaras (Cuadrícula 2×2)</option>
                    </select>
                  </div>
                  <div class="oss-field">
                    <label class="oss-label">Título del Podcast</label>
                    <input class="oss-input" name="chill.podcastTitle" value="${esc(cl.podcastTitle || 'MESA DE DEBATE')}">
                  </div>
                  <div class="oss-field"><label class="oss-label">Invitado 1</label><input class="oss-input" name="guest.0" value="${esc(guests[0] || 'INVITADO 1')}"></div>
                  <div class="oss-field"><label class="oss-label">Invitado 2</label><input class="oss-input" name="guest.1" value="${esc(guests[1] || 'INVITADO 2')}"></div>
                  <div class="oss-field"><label class="oss-label">Invitado 3</label><input class="oss-input" name="guest.2" value="${esc(guests[2] || 'INVITADO 3')}"></div>
                </div>
              </div>
            ` : ''}
            ${isChatScene ? `
              <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
                <input type="checkbox" name="oss.showChatPanel" ${oss.showChatPanel !== false ? 'checked' : ''}>
                Mostrar columna lateral de chat (si se desmarca, la cámara se expande al 100%)
              </label>
            ` : ''}
            <div class="oss-grid-2">
              <div class="oss-field">
                <label class="oss-label">Proyecto Maker</label>
                <input class="oss-input" name="maker.projectName" value="${esc(mk.projectName || '')}">
              </div>
              <div class="oss-field">
                <label class="oss-label">Fase Actual Maker</label>
                <input class="oss-input" name="maker.currentPhase" value="${esc(mk.currentPhase || '')}">
              </div>
              <div class="oss-field">
                <label class="oss-label">Trabajo Print</label>
                <input class="oss-input" name="print.projectName" value="${esc(pr.projectName || '')}">
              </div>
              <div class="oss-field">
                <label class="oss-label">Tema Charla / Barra Inferior</label>
                <input class="oss-input" name="chill.topic" value="${esc(cl.topic || '')}">
              </div>
            </div>
            <div style="display:flex;justify-content:flex-end;">
              <button type="submit" class="oss-btn oss-btn-primary">💾 Guardar y Aplicar en OBS</button>
            </div>
          </form>
        `;

        pane.querySelector('#oss-scene-texts-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const patch = {
            channel: { ...(overlayTexts.channel || {}), name: fd.get('channel.name'), tagline: fd.get('channel.tagline') },
            maker: { ...(overlayTexts.maker || {}), projectName: fd.get('maker.projectName'), currentPhase: fd.get('maker.currentPhase') },
            print: { ...(overlayTexts.print || {}), projectName: fd.get('print.projectName') },
            chill: { ...(overlayTexts.chill || {}), topic: fd.get('chill.topic') },
          };
          if (isPodcast) {
            patch.chill.podcastCameras = Number(fd.get('chill.podcastCameras') || 2);
            patch.chill.podcastTitle = fd.get('chill.podcastTitle');
            patch.chill.guestNameplates = [fd.get('guest.0'), fd.get('guest.1'), fd.get('guest.2')];
          }
          if (isChatScene) {
            patch.oss = { ...(overlayTexts.oss || {}), showChatPanel: e.target.querySelector('[name="oss.showChatPanel"]').checked };
            patch.chill.showChatPanel = patch.oss.showChatPanel;
          }
          try {
            const res = await OverlayTextsAPI.save(patch);
            overlayTexts = res.texts || patch;
            showToast('✓ Textos y layout guardados en directo para OBS');
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      } else {
        const curBd = ((state.targets || {})[targetId]?.backdrop) || { mode: 'none', color: '#0B0E14', preset: 'studio_slate', url: '' };
        pane.innerHTML = `
          <form class="oss-card" id="oss-backdrop-form" style="display:flex;flex-direction:column;gap:12px;">
            <div class="oss-card-title"><span>🖼️ Fondo y Apertura Automática OBS</span></div>
            <p style="font-size:12px;color:var(--ui-text-dim);margin:0;">Cuando activas un fondo, las cámaras con <code>data-oss-viewport</code> recortan automáticamente una ventana transparente limpia.</p>
            <div class="oss-field">
              <label class="oss-label">Modo de Fondo</label>
              <select class="oss-select" name="mode" id="oss-bd-mode">
                <option value="none"${curBd.mode === 'none' ? ' selected' : ''}>🚫 Sin fondo (100% Transparente en OBS)</option>
                <option value="preset"${curBd.mode === 'preset' ? ' selected' : ''}>✨ Preset de Estudio</option>
                <option value="solid"${curBd.mode === 'solid' ? ' selected' : ''}>🎨 Color Sólido</option>
                <option value="image"${curBd.mode === 'image' ? ' selected' : ''}>🖼️ Imagen desde Biblioteca</option>
                <option value="video"${curBd.mode === 'video' ? ' selected' : ''}>🎬 Vídeo en Bucle</option>
              </select>
            </div>
            <div class="oss-field">
              <label class="oss-label">Preset</label>
              <select class="oss-select" name="preset">
                ${(catalog.backdrops || []).filter((b) => b.id !== 'none').map((b) => `<option value="${esc(b.id)}"${curBd.preset === b.id ? ' selected' : ''}>${esc(b.icon)} ${esc(b.name)}</option>`).join('')}
              </select>
            </div>
            <div class="oss-grid-2">
              <div class="oss-field">
                <label class="oss-label">Color Sólido</label>
                <input type="color" class="oss-input" style="height:36px;padding:3px;" name="color" value="${esc(curBd.color || '#0B0E14')}">
              </div>
              <div class="oss-field">
                <label class="oss-label">Archivo Media (/media/...)</label>
                <div style="display:flex;gap:6px;">
                  <input class="oss-input" name="url" id="oss-bd-url" value="${esc(curBd.url || '')}" placeholder="/media/images/...">
                  <button type="button" class="oss-btn oss-btn-sm" id="oss-bd-pick">📁</button>
                </div>
              </div>
            </div>
            <div style="display:flex;justify-content:flex-end;">
              <button type="submit" class="oss-btn oss-btn-primary">💾 Aplicar Fondo en Escena</button>
            </div>
          </form>
        `;
        pane.querySelector('#oss-bd-pick').addEventListener('click', () => {
          openMediaPicker({
            filter: 'all',
            onSelect: ({ url }) => { pane.querySelector('#oss-bd-url').value = url; },
          });
        });
        pane.querySelector('#oss-backdrop-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const backdrop = { mode: fd.get('mode'), preset: fd.get('preset'), color: fd.get('color'), url: fd.get('url') };
          try {
            const res = await DesignAPI.saveTarget(targetId, { backdrop });
            state = res.state;
            if (iframe?.contentWindow) {
              iframe.contentWindow.postMessage({ type: 'oss:preview', target: targetId, backdrop }, window.location.origin);
            }
            showToast('✓ Fondo / Backdrop actualizado');
          } catch (err) {
            showToast(err.message, 'error');
          }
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

    body.innerHTML = `
      <div class="oss-split">
        <form class="oss-card" id="oss-fusion-form" style="display:flex;flex-direction:column;gap:12px;">
          <div class="oss-card-title"><span>⚡ Nuevo Perfil / Fusión de Directo</span></div>
          <div class="oss-grid-2">
            <div class="oss-field">
              <label class="oss-label">Nombre del Perfil</label>
              <input class="oss-input" name="name" placeholder="Ej: Torneo FPS Nocturno" required>
            </div>
            <div class="oss-field">
              <label class="oss-label">Tema del Perfil</label>
              <select class="oss-select" name="theme">
                ${(catalog.packs || []).map((p) => `<optgroup label="${esc(p.name)}">${(p.themes || []).map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</optgroup>`).join('')}
              </select>
            </div>
            <div class="oss-field">
              <label class="oss-label">Forma del Perfil</label>
              <select class="oss-select" name="shape">
                ${(catalog.packs || []).map((p) => `<optgroup label="${esc(p.name)}">${(p.shapes || []).map((s) => `<option value="${esc(s.id)}">${esc(s.icon)} ${esc(s.name)}</option>`).join('')}</optgroup>`).join('')}
              </select>
            </div>
          </div>
          <div class="oss-field">
            <label class="oss-label">Elementos incluidos</label>
            <div style="max-height:220px;overflow-y:auto;border:1px solid var(--ui-border);border-radius:8px;padding:8px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;background:var(--ui-bg-input);">
              ${allTargets.map((t) => `
                <label style="display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;">
                  <input type="checkbox" name="members" value="${esc(t.id)}">
                  <span>${esc(t.label)}</span>
                </label>
              `).join('')}
            </div>
          </div>
          <button type="submit" class="oss-btn oss-btn-primary">💾 Guardar Perfil</button>
        </form>

        <div class="oss-card">
          <div class="oss-card-title"><span>📋 Perfiles Guardados (${fusions.length})</span></div>
          ${fusions.length ? `
            <div style="display:flex;flex-direction:column;gap:10px;">
              ${fusions.map((f) => `
                <div class="oss-scene-card" style="padding:12px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                    <strong>${esc(f.icon || '⚡')} ${esc(f.name)}</strong>
                    <span class="oss-badge">${(f.members || []).length} elementos</span>
                  </div>
                  <div style="font-size:12px;color:var(--ui-text-dim);">Tema: <b>${esc(f.theme)}</b> · Forma: <b>${esc(f.shape)}</b></div>
                  <div style="display:flex;gap:8px;">
                    <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" data-act-fusion="${esc(f.id)}">⚡ Activar en Directo</button>
                    <button type="button" class="oss-btn oss-btn-danger oss-btn-sm" data-del-fusion="${esc(f.id)}">🗑️ Borrar</button>
                  </div>
                </div>
              `).join('')}
            </div>
          ` : `<div style="font-size:13px;color:var(--ui-text-dim);padding:16px;">Aún no tienes perfiles guardados. Crea uno para cambiar múltiples escenas, widgets y alertas en 1 clic.</div>`}
        </div>
      </div>
    `;

    body.querySelector('#oss-fusion-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await DesignAPI.saveFusion({
          name: fd.get('name'),
          theme: fd.get('theme'),
          shape: fd.get('shape'),
          members: fd.getAll('members'),
        });
        showToast('✓ Perfil guardado');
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
      });
    });

    body.querySelectorAll('[data-del-fusion]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await DesignAPI.deleteFusion(btn.dataset.delFusion);
        showToast('✓ Perfil eliminado');
        await renderRoot();
      });
    });
  };

  renderRoot();
  return { refresh: renderRoot };
}
