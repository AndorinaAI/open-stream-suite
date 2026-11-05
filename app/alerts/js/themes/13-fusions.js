/**
 * app/alerts/js/themes/13-fusions.js — Gestor Frontend de "Fusiones" (Fusions)
 * Permite crear packs híbridos personalizados combinando overlays de diferentes packs
 * y aplicar estilos visuales en lote a todas las escenas de la fusión.
 */

let cachedFusions = [];
let cachedComponentCatalog = { widgets: [], alerts: [] };
let currentOpenFusionId = null;

async function loadAndRenderFusions() {
  const grid = document.getElementById('fusions-grid');
  if (grid) {
    grid.innerHTML = '<div style="padding: 24px; color: var(--color-text-dim); text-align: center;">⏳ Cargando fusiones...</div>';
  }

  try {
    const res = await API.getFusions();
    cachedFusions = (res && res.fusions) ? res.fusions : [];
    try {
      cachedComponentCatalog = await API.getComponentsCatalog();
    } catch (e) {
      console.warn('Catálogo de componentes no disponible:', e);
    }
  } catch (e) {
    console.error('Error cargando fusiones:', e);
    cachedFusions = [];
  }

  renderFusionsList();
}

function renderFusionsList() {
  const listView = document.getElementById('fusions-list-view');
  const detailsView = document.getElementById('fusion-details-view');
  const grid = document.getElementById('fusions-grid');
  const countBadge = document.getElementById('fusions-total-count-badge');

  if (currentOpenFusionId) {
    if (listView) listView.style.display = 'none';
    if (detailsView) detailsView.style.display = 'block';
    renderFusionDetails(currentOpenFusionId);
    return;
  }

  if (listView) listView.style.display = 'block';
  if (detailsView) detailsView.style.display = 'none';

  if (countBadge) {
    const tr = (k, fb, params) => (window.i18n && window.i18n.tr(k, params)) || fb;
    countBadge.textContent = tr('fusions.badge_total', `${cachedFusions.length} FUSIONES ACTIVAS`, { count: cachedFusions.length });
  }

  if (!grid) return;

  if (cachedFusions.length === 0) {
    const tr = (k, fb) => (window.i18n && window.i18n.tr(k)) || fb;
    grid.innerHTML = `
      <div style="grid-column: 1 / -1; padding: 40px; text-align: center; background: rgba(14, 18, 24, 0.6); border: 1.5px dashed rgba(87, 214, 196, 0.3); border-radius: 8px;">
        <span style="font-size: 40px; display: block; margin-bottom: 12px;">⚡</span>
        <div style="font-size: 16px; font-weight: 800; color: #FFFFFF; margin-bottom: 6px;">
          ${tr('fusions.empty_title', 'Aún no tienes ninguna Fusión creada')}
        </div>
        <div style="font-size: 12px; color: var(--color-text-dim); max-width: 500px; margin: 0 auto 18px auto;">
          ${tr('fusions.empty_desc', 'Crea una Fusión para combinar escenas de diferentes packs (ej. la cámara de taller Maker, la pantalla de charla Cozy y el HUD Gamer) y gestionarlas juntas.')}
        </div>
        <button type="button" class="btn-action-primary" onclick="openNewFusionModal()" style="font-size: 12px; padding: 8px 18px;">
          ${tr('fusions.btn_create_first', '➕ Crear Mi Primera Fusión')}
        </button>
      </div>
    `;
    return;
  }

  const tr = (k, fb, params) => (window.i18n && window.i18n.tr(k, params)) || fb;
  grid.innerHTML = cachedFusions.map(fusion => {
    const sceneCount = (fusion.scenes || []).length;
    const widgetCount = (fusion.widgets || []).length;
    const alertCount = (fusion.alerts || []).length;
    const badgeText = tr(
      'fusions.card_member_count',
      `${sceneCount} OVERLAYS · ${widgetCount} WIDGETS · ${alertCount} ALERTAS`,
      { count: sceneCount, scenes: sceneCount, widgets: widgetCount, alerts: alertCount }
    );
    const openBtnText = tr('fusions.btn_open_fusion', '⚡ Abrir y Personalizar →');
    const batchBtnText = tr('fusions.btn_batch_style', '🎨 Estilo en Lote');

    // Muestreo de procedencia de packs y miembros en la fusión
    const scenePackBadges = (fusion.scenes || []).map(scKey => {
      const sc = (typeof window.getSceneByKey === 'function') ? window.getSceneByKey(scKey) : OSS_SCENES.find(s => s.key === scKey);
      if (!sc) return '';
      const pack = OVERLAY_FOLDERS.find(f => f.id === sc.packId) || { name: sc.packId, icon: '📁' };
      return `<span style="font-size: 10px; background: rgba(255,255,255,0.06); padding: 2px 6px; border-radius: 3px; border: 1px solid rgba(255,255,255,0.12); color: var(--color-text-light);" title="${themeEscapeHtml(sc.name)}">${themeEscapeHtml(pack.icon)} ${themeEscapeHtml(sc.name)}</span>`;
    }).join(' ');
    const widgetBadges = (fusion.widgets || []).map(wId =>
      `<span style="font-size: 10px; background: rgba(87, 214, 196, 0.1); padding: 2px 6px; border-radius: 3px; border: 1px solid rgba(87, 214, 196, 0.28); color: var(--color-accent-cyan);">🧩 ${themeEscapeHtml(wId)}</span>`
    ).join(' ');
    const alertBadges = (fusion.alerts || []).map(aId =>
      `<span style="font-size: 10px; background: rgba(255, 120, 63, 0.12); padding: 2px 6px; border-radius: 3px; border: 1px solid rgba(255, 120, 63, 0.3); color: #FF783F;">🔔 ${themeEscapeHtml(aId)}</span>`
    ).join(' ');

    return `
      <div class="dash-card theme-pack-card" style="padding: 20px; border: 1.5px solid rgba(87, 214, 196, 0.35); border-radius: 10px; background: rgba(14, 18, 24, 0.95); box-shadow: 0 8px 24px rgba(0,0,0,0.45); display: flex; flex-direction: column; justify-content: space-between; gap: 14px; transition: all 0.2s;" onmouseover="this.style.borderColor='var(--color-accent-cyan)'" onmouseout="this.style.borderColor='rgba(87, 214, 196, 0.35)'">
        <div>
          <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 10px; gap: 8px;">
            <div style="display: flex; align-items: center; gap: 10px;">
              <span style="font-size: 32px;">${escapeHtml(fusion.icon || '⚡')}</span>
              <div>
                <div style="font-size: 16px; font-weight: 800; color: #FFFFFF;">${escapeHtml(fusion.name)}</div>
                <span class="badge-pill" style="font-size: 10px; background: rgba(87, 214, 196, 0.15); color: var(--color-accent-cyan); font-weight: 800;">
                  ${badgeText}
                </span>
              </div>
            </div>
            <div style="display: flex; gap: 6px;">
              <button type="button" class="btn-action-test" onclick="openEditFusionModal(${themeJsArg(fusion.id)})" title="${tr('fusions.title_edit', 'Editar esta fusión')}" style="padding: 4px 8px; font-size: 11px;">
                ✏️
              </button>
              <button type="button" class="btn-action-danger" onclick="deleteFusionPrompt(${themeJsArg(fusion.id)})" title="${tr('fusions.title_delete', 'Eliminar esta fusión')}" style="padding: 4px 8px; font-size: 11px;">
                🗑️
              </button>
            </div>
          </div>

          <div style="font-size: 12px; color: var(--color-text-dim); line-height: 1.4; margin-bottom: 12px;">
            ${escapeHtml(fusion.description || '')}
          </div>

          <div style="display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 12px;">
            ${scenePackBadges} ${widgetBadges} ${alertBadges}
          </div>
        </div>

        <div style="display: flex; gap: 8px; flex-wrap: wrap; border-top: 1px solid rgba(87, 214, 196, 0.15); padding-top: 12px;">
          <button type="button" class="btn-action-primary" onclick="activateFusionInLive(${themeJsArg(fusion.id)})" style="font-size: 11px; padding: 7px 12px; font-weight: 800; background: linear-gradient(135deg, #57D6C4, #22C55E); color: #0B0F14; border: none;" title="Activar esta fusión completa en directo (escenas, widgets, alertas y overrides)">
            ⚡ En Directo
          </button>
          <button type="button" class="btn-action-primary" onclick="openFusionDetails(${themeJsArg(fusion.id)})" style="flex: 2; font-size: 11px; padding: 7px 12px; font-weight: 800;">
            ${openBtnText}
          </button>
          <div style="display: flex; align-items: center; gap: 4px; flex: 1;">
            <select id="fusion-quick-theme-${themeEscapeHtml(fusion.id)}" class="monitor-select" style="font-size: 11px; padding: 4px 8px; width: 100%;">
              ${buildThemeOptionsHtml(fusion.defaultTheme || 'maker')}
            </select>
            <button type="button" class="btn-action-test" onclick="applyQuickFusionTheme(${themeJsArg(fusion.id)})" title="${batchBtnText}" style="padding: 5px 8px; font-size: 11px;">
              ✨
            </button>
          </div>
          <button type="button" class="btn-action-test" onclick="exportFusionAsPack(${themeJsArg(fusion.id)})" title="Guardar esta fusión como pack propio standalone" style="font-size: 11px; padding: 5px 8px;">
            📦
          </button>
          <button type="button" class="btn-action-test" onclick="exportFusionAsZip(${themeJsArg(fusion.id)})" title="Exportar esta fusión como paquete .zip compartible" style="font-size: 11px; padding: 5px 8px;">
            📤 .zip
          </button>
        </div>
      </div>
    `;
  }).join('');
}

function openFusionDetails(fusionId) {
  currentOpenFusionId = fusionId;
  renderFusionsList();
}

function showFusionsListView() {
  currentOpenFusionId = null;
  renderFusionsList();
}

function renderFusionDetails(fusionId) {
  const fusion = cachedFusions.find(f => f.id === fusionId);
  if (!fusion) {
    showFusionsListView();
    return;
  }

  const tr = (k, fb, params) => (window.i18n && window.i18n.tr(k, params)) || fb;
  const nameEl = document.getElementById('fusion-detail-name');
  const iconEl = document.getElementById('fusion-detail-icon');
  const badgeEl = document.getElementById('fusion-detail-badge');
  const descEl = document.getElementById('fusion-detail-desc');
  const themeSelect = document.getElementById('fusion-batch-theme-select');
  const scenesGrid = document.getElementById('fusion-scenes-grid');

  if (nameEl) nameEl.textContent = fusion.name;
  if (iconEl) iconEl.textContent = fusion.icon || '⚡';
  if (descEl) descEl.textContent = fusion.description || '';

  const sceneCount = (fusion.scenes || []).length;
  const widgetCount = (fusion.widgets || []).length;
  const alertCount = (fusion.alerts || []).length;
  if (badgeEl) {
    badgeEl.textContent = tr('fusions.badge_members',
      `${sceneCount} OVERLAYS · ${widgetCount} WIDGETS · ${alertCount} ALERTAS`,
      { scenes: sceneCount, widgets: widgetCount, alerts: alertCount });
  }

  renderFusionMemberChips(fusion);

  // Reset de fábrica (tema + forma) de todos los miembros de la fusión.
  let resetBtn = document.getElementById('fusion-reset-btn');
  if (!resetBtn) {
    resetBtn = document.createElement('button');
    resetBtn.id = 'fusion-reset-btn';
    resetBtn.type = 'button';
    resetBtn.className = 'btn-action-test';
    resetBtn.style.cssText = 'font-size: 10px; padding: 4px 10px; margin: 6px 0;';
    const anchorEl = document.getElementById('fusion-scenes-grid');
    if (anchorEl && anchorEl.parentElement) anchorEl.parentElement.insertBefore(resetBtn, anchorEl);
  }
  if (resetBtn) {
    resetBtn.textContent = tr('fusions.btn_reset', '↺ Restaurar fusión');
    resetBtn.onclick = () => resetCurrentFusion(fusionId);
  }

  if (themeSelect) {
    themeSelect.innerHTML = buildThemeOptionsHtml(fusion.defaultTheme || 'maker');
  }

  const shapeSelect = document.getElementById('fusion-batch-shape-select');
  if (shapeSelect) {
    shapeSelect.innerHTML = buildShapeOptionsHtml(fusion.defaultShape || 'original');
  }

  if (!scenesGrid) return;

  // Normaliza las claves guardadas en la fusión a claves canónicas de escena:
  // así una fusión con 'maker/desk' o 'starting-soon' sigue resolviendo bien.
  const unknownSceneKeys = [];
  const scenesInFusion = (fusion.scenes || []).map(scKey => {
    const scene = (typeof window.getSceneByKey === 'function')
      ? window.getSceneByKey(scKey)
      : OSS_SCENES.find(s => s.key === scKey);
    if (!scene) unknownSceneKeys.push(scKey);
    return scene;
  }).filter(Boolean);

  const widgetsInFusion = (fusion.widgets || []).filter(Boolean);
  const alertsInFusion = (fusion.alerts || []).filter(Boolean);

  if (scenesInFusion.length === 0 && widgetsInFusion.length === 0 && alertsInFusion.length === 0) {
    scenesGrid.innerHTML = `
      <div style="grid-column: 1 / -1; padding: 30px; text-align: center; color: var(--color-text-dim); background: rgba(0,0,0,0.3); border-radius: 8px;">
        ${tr('fusions.no_scenes_warning', 'Esta fusión no tiene ningún miembro seleccionado.')}
        <br><br>
        <button type="button" class="btn-action-primary" onclick="openEditFusionModal(${themeJsArg(fusion.id)})" style="font-size: 11px; padding: 6px 14px;">
          ${tr('fusions.btn_select_scenes', '➕ Seleccionar Miembros para esta Fusión')}
        </button>
      </div>
    `;
    return;
  }

  const memberAppearances = (fusion && fusion.memberAppearances && typeof fusion.memberAppearances === 'object')
    ? fusion.memberAppearances
    : {};

  const resolveMemberEntry = (targetId, fallbackKey) => {
    const saved = memberAppearances[targetId] || {};
    const liveTheme = fallbackKey ? getAssignedThemeForScene(fallbackKey) : '';
    const liveShape = fallbackKey ? getAssignedShapeForScene(fallbackKey) : '';
    const theme = saved.theme || liveTheme || fusion.defaultTheme || 'maker';
    const rawShape = saved.shape || liveShape || fusion.defaultShape || 'original';
    const shape = (rawShape && rawShape !== 'auto') ? rawShape : (fusion.defaultShape || 'original');
    const overrides = (saved.overrides && typeof saved.overrides === 'object') ? saved.overrides : {};
    return { theme, shape, overrides };
  };

  const sceneCardsHtml = scenesInFusion.map(scene => {
    const packObj = OVERLAY_FOLDERS.find(f => f.id === scene.packId) || { name: scene.packId, icon: '📁' };
    const targetId = `scene:${scene.key}`;
    const entry = resolveMemberEntry(targetId, scene.key);
    const overrideCount = Object.keys(entry.overrides).length;

    return `
      <div class="dash-card scene-card" id="fusion-scene-card-${scene.key}" style="border: 1px solid rgba(87, 214, 196, 0.3); padding: 14px; border-radius: 8px; background: rgba(14, 18, 24, 0.95); display: flex; flex-direction: column; justify-content: space-between; gap: 10px;">
        <div>
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <span style="font-size: 10px; font-family: var(--font-tech); font-weight: 800; background: rgba(255,255,255,0.08); color: var(--color-accent-cyan); padding: 2px 8px; border-radius: 3px; border: 1px solid rgba(87, 214, 196, 0.3);">
              🎬 ${packObj.icon} ${packObj.name}
            </span>
            <span style="font-size: 10px; color: var(--color-text-dim); font-family: var(--font-tech);">
              ${scene.key}
            </span>
          </div>

          <div style="font-size: 15px; font-weight: 800; color: #FFFFFF; margin-bottom: 4px;">
            ${escapeHtml(scene.name)}
          </div>
          <div style="font-size: 11px; color: var(--color-text-dim); margin-bottom: 10px;">
            ${escapeHtml(scene.desc || '')}
          </div>
        </div>

        <div>
          <div style="display: flex; flex-direction: column; gap: 6px; margin-bottom: 8px;">
            <div style="display: flex; align-items: center; gap: 6px;">
              <span style="font-size: 10px; color: var(--color-text-dim); font-weight: 700; width: 42px;">Color:</span>
              <select class="monitor-select" style="font-size: 10px; padding: 3px 6px; flex: 1;" onchange="assignMemberThemeInFusion(${themeJsArg(fusion.id)}, ${themeJsArg(targetId)}, this.value)">
                ${buildThemeOptionsHtml(entry.theme)}
              </select>
            </div>
            <div style="display: flex; align-items: center; gap: 6px;">
              <span style="font-size: 10px; color: var(--color-text-dim); font-weight: 700; width: 42px;">Forma:</span>
              <select class="monitor-select" style="font-size: 10px; padding: 3px 6px; flex: 1;" onchange="assignMemberShapeInFusion(${themeJsArg(fusion.id)}, ${themeJsArg(targetId)}, this.value)">
                ${buildShapeOptionsHtml(entry.shape)}
              </select>
            </div>
          </div>

          <div style="display: flex; gap: 6px; flex-wrap: wrap;">
            <button type="button" class="btn-action-test" onclick="openFusionMemberInspector(${themeJsArg(fusion.id)}, ${themeJsArg(targetId)}, ${themeJsArg(scene.name)})" style="font-size: 10px; padding: 5px 8px; color: var(--color-accent-cyan); border-color: rgba(87, 214, 196, 0.45);" title="Personalizar colores y overrides granulares de esta escena en la fusión">
              🎨 Colores${overrideCount ? ` (${overrideCount})` : ''}
            </button>
            <button type="button" class="btn-action-primary" onclick="copyOverlaySceneUrl('${scene.key}', '${scene.path}')" style="flex: 1; font-size: 10px; padding: 5px 8px;" title="Copiar URL para OBS">
              📋 OBS
            </button>
            <button type="button" class="btn-action-test" onclick="openOverlayFullscreen('${scene.key}', '${scene.path}')" style="font-size: 10px; padding: 5px 8px;" title="Abrir y probar">
              👁️
            </button>
            <button type="button" class="btn-action-test" onclick="openSceneEditor('${scene.key}')" style="font-size: 10px; padding: 5px 8px;" title="Editar textos">
              ✏️
            </button>
          </div>
        </div>
      </div>
    `;
  });

  const widgetCardsHtml = widgetsInFusion.map(wId => {
    const targetId = `widget:${wId}`;
    const entry = resolveMemberEntry(targetId, targetId);
    const overrideCount = Object.keys(entry.overrides).length;
    const wMeta = ((cachedComponentCatalog && cachedComponentCatalog.widgets) || []).find(w => w.id === wId) || {};
    const wLabel = wMeta.name || (window.i18n && window.i18n.tr(`widgets.${wId}.name`)) || wId.toUpperCase();
    const wPath = `/widgets/${wId}/`;

    return `
      <div class="dash-card scene-card" id="fusion-widget-card-${escapeHtml(wId)}" style="border: 1px solid rgba(87, 214, 196, 0.35); padding: 14px; border-radius: 8px; background: rgba(14, 18, 24, 0.95); display: flex; flex-direction: column; justify-content: space-between; gap: 10px;">
        <div>
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <span style="font-size: 10px; font-family: var(--font-tech); font-weight: 800; background: rgba(87, 214, 196, 0.12); color: var(--color-accent-cyan); padding: 2px 8px; border-radius: 3px; border: 1px solid rgba(87, 214, 196, 0.35);">
              🧩 WIDGET STREAM
            </span>
            <span style="font-size: 10px; color: var(--color-text-dim); font-family: var(--font-tech);">
              ${escapeHtml(targetId)}
            </span>
          </div>
          <div style="font-size: 15px; font-weight: 800; color: #FFFFFF; margin-bottom: 4px;">
            ${escapeHtml(wLabel)}
          </div>
          <div style="font-size: 11px; color: var(--color-text-dim); margin-bottom: 10px;">
            Widget modular sincronizado con el perfil de esta fusión.
          </div>
        </div>

        <div>
          <div style="display: flex; flex-direction: column; gap: 6px; margin-bottom: 8px;">
            <div style="display: flex; align-items: center; gap: 6px;">
              <span style="font-size: 10px; color: var(--color-text-dim); font-weight: 700; width: 42px;">Color:</span>
              <select class="monitor-select" style="font-size: 10px; padding: 3px 6px; flex: 1;" onchange="assignMemberThemeInFusion(${themeJsArg(fusion.id)}, ${themeJsArg(targetId)}, this.value)">
                ${buildThemeOptionsHtml(entry.theme)}
              </select>
            </div>
            <div style="display: flex; align-items: center; gap: 6px;">
              <span style="font-size: 10px; color: var(--color-text-dim); font-weight: 700; width: 42px;">Forma:</span>
              <select class="monitor-select" style="font-size: 10px; padding: 3px 6px; flex: 1;" onchange="assignMemberShapeInFusion(${themeJsArg(fusion.id)}, ${themeJsArg(targetId)}, this.value)">
                ${buildShapeOptionsHtml(entry.shape)}
              </select>
            </div>
          </div>

          <div style="display: flex; gap: 6px; flex-wrap: wrap;">
            <button type="button" class="btn-action-test" onclick="openFusionMemberInspector(${themeJsArg(fusion.id)}, ${themeJsArg(targetId)}, ${themeJsArg(wLabel)})" style="font-size: 10px; padding: 5px 8px; color: var(--color-accent-cyan); border-color: rgba(87, 214, 196, 0.45);" title="Personalizar colores y overrides granulares de este widget en la fusión">
              🎨 Colores${overrideCount ? ` (${overrideCount})` : ''}
            </button>
            <button type="button" class="btn-action-primary" onclick="copyOverlaySceneUrl('${escapeHtml(wId)}', '${wPath}')" style="flex: 1; font-size: 10px; padding: 5px 8px;" title="Copiar URL para OBS">
              📋 OBS
            </button>
            <button type="button" class="btn-action-test" onclick="window.open('${wPath}', '_blank')" style="font-size: 10px; padding: 5px 8px;" title="Abrir widget en nueva pestaña">
              👁️
            </button>
            <button type="button" class="btn-action-danger" onclick="removeFusionMember('widget', ${themeJsArg(wId)}, ${themeJsArg(fusion.id)})" style="font-size: 10px; padding: 5px 8px;" title="Quitar widget de la fusión">
              ✕
            </button>
          </div>
        </div>
      </div>
    `;
  });

  const alertCardsHtml = alertsInFusion.map(aId => {
    const targetId = `alert:${aId}`;
    const entry = resolveMemberEntry(targetId, targetId);
    const overrideCount = Object.keys(entry.overrides).length;
    const aLabel = aId === 'banner' ? 'Rótulo / Banner de Alerta' : 'Tarjeta Principal de Alerta';
    const aPath = '/alerts/';

    return `
      <div class="dash-card scene-card" id="fusion-alert-card-${escapeHtml(aId)}" style="border: 1px solid rgba(255, 120, 63, 0.35); padding: 14px; border-radius: 8px; background: rgba(14, 18, 24, 0.95); display: flex; flex-direction: column; justify-content: space-between; gap: 10px;">
        <div>
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <span style="font-size: 10px; font-family: var(--font-tech); font-weight: 800; background: rgba(255, 120, 63, 0.14); color: #FF783F; padding: 2px 8px; border-radius: 3px; border: 1px solid rgba(255, 120, 63, 0.35);">
              🔔 ALERTA EN VIVO
            </span>
            <span style="font-size: 10px; color: var(--color-text-dim); font-family: var(--font-tech);">
              ${escapeHtml(targetId)}
            </span>
          </div>
          <div style="font-size: 15px; font-weight: 800; color: #FFFFFF; margin-bottom: 4px;">
            ${escapeHtml(aLabel)}
          </div>
          <div style="font-size: 11px; color: var(--color-text-dim); margin-bottom: 10px;">
            Componente de alertas sincronizado con el perfil de esta fusión.
          </div>
        </div>

        <div>
          <div style="display: flex; flex-direction: column; gap: 6px; margin-bottom: 8px;">
            <div style="display: flex; align-items: center; gap: 6px;">
              <span style="font-size: 10px; color: var(--color-text-dim); font-weight: 700; width: 42px;">Color:</span>
              <select class="monitor-select" style="font-size: 10px; padding: 3px 6px; flex: 1;" onchange="assignMemberThemeInFusion(${themeJsArg(fusion.id)}, ${themeJsArg(targetId)}, this.value)">
                ${buildThemeOptionsHtml(entry.theme)}
              </select>
            </div>
            <div style="display: flex; align-items: center; gap: 6px;">
              <span style="font-size: 10px; color: var(--color-text-dim); font-weight: 700; width: 42px;">Forma:</span>
              <select class="monitor-select" style="font-size: 10px; padding: 3px 6px; flex: 1;" onchange="assignMemberShapeInFusion(${themeJsArg(fusion.id)}, ${themeJsArg(targetId)}, this.value)">
                ${buildShapeOptionsHtml(entry.shape)}
              </select>
            </div>
          </div>

          <div style="display: flex; gap: 6px; flex-wrap: wrap;">
            <button type="button" class="btn-action-test" onclick="openFusionMemberInspector(${themeJsArg(fusion.id)}, ${themeJsArg(targetId)}, ${themeJsArg(aLabel)})" style="font-size: 10px; padding: 5px 8px; color: #FF783F; border-color: rgba(255, 120, 63, 0.45);" title="Personalizar colores y overrides granulares de esta alerta en la fusión">
              🎨 Colores${overrideCount ? ` (${overrideCount})` : ''}
            </button>
            <button type="button" class="btn-action-primary" onclick="copyOverlaySceneUrl('alerts', '${aPath}')" style="flex: 1; font-size: 10px; padding: 5px 8px;" title="Copiar URL para OBS">
              📋 OBS
            </button>
            <button type="button" class="btn-action-test" onclick="window.open('${aPath}', '_blank')" style="font-size: 10px; padding: 5px 8px;" title="Abrir receptor de alertas en nueva pestaña">
              👁️
            </button>
            <button type="button" class="btn-action-danger" onclick="removeFusionMember('alert', ${themeJsArg(aId)}, ${themeJsArg(fusion.id)})" style="font-size: 10px; padding: 5px 8px;" title="Quitar alerta de la fusión">
              ✕
            </button>
          </div>
        </div>
      </div>
    `;
  });

  scenesGrid.innerHTML = [...sceneCardsHtml, ...widgetCardsHtml, ...alertCardsHtml].join('');

  // Avisar (en vez de ocultar) de claves de fusión que ya no existen como escena
  if (unknownSceneKeys.length) {
    scenesGrid.insertAdjacentHTML('afterbegin', `
      <div style="grid-column: 1 / -1; padding: 12px 14px; background: rgba(255, 120, 63, 0.12); border: 1px solid rgba(255, 120, 63, 0.45); border-radius: 6px; color: #FF783F; font-size: 12px;">
        ${tr('fusions.warn_unknown_scenes', '⚠️ Esta fusión referencia escenas que ya no existen y se han omitido:')}
        <b>${escapeHtml(unknownSceneKeys.join(', '))}</b>.
        ${tr('fusions.warn_unknown_scenes_fix', 'Edita la fusión para quitar o sustituir esas claves.')}
      </div>
    `);
  }
}

async function applyBatchThemeToCurrentFusion() {
  if (!currentOpenFusionId) return;
  const sel = document.getElementById('fusion-batch-theme-select');
  if (!sel || !sel.value) return;
  const chosenTheme = sel.value;
  await applyFusionThemeAction(currentOpenFusionId, chosenTheme);
  if (window.ComponentThemes) ComponentThemes.load();
}

async function applyQuickFusionTheme(fusionId) {
  const sel = document.getElementById(`fusion-quick-theme-${fusionId}`);
  if (!sel || !sel.value) return;
  const chosenTheme = sel.value;
  await applyFusionThemeAction(fusionId, chosenTheme);
}

function formatBatchSummary(res) {
  const count = (v) => Array.isArray(v) ? v.length : 0;
  const label = (key, fallback, n) =>
    (window.i18n && window.i18n.tr(key, { count: n })) || fallback.replace('{count}', n);
  const parts = [];
  const scenes = count(res.appliedScenes);
  const widgets = count(res.appliedWidgets);
  const alerts = count(res.appliedAlerts);
  const skipped = count(res.skippedScenes) + count(res.skippedWidgets) + count(res.skippedAlerts);
  const failed = count(res.failedScenes) + count(res.failedWidgets) + count(res.failedAlerts);
  if (scenes) parts.push(label('fusions.batch_scenes', '{count} escena(s)', scenes));
  if (widgets) parts.push(label('fusions.batch_widgets', '{count} widget(s)', widgets));
  if (alerts) parts.push(label('fusions.batch_alerts', '{count} alerta(s)', alerts));
  if (skipped) parts.push(label('fusions.batch_skipped', '{count} omitido(s)', skipped));
  if (failed) parts.push(label('fusions.batch_failed', '{count} fallo(s)', failed));
  return parts.join(' · ') || label('fusions.batch_no_changes', 'sin cambios', 0);
}

async function applyFusionThemeAction(fusionId, themeId) {
  const tr = (k, fb, params) => (window.i18n && window.i18n.tr(k, params)) || fb;
  try {
    const res = await API.applyFusionTheme(fusionId, themeId);
    const applied = Array.isArray(res.appliedScenes) ? res.appliedScenes : [];

    // El servidor informa ahora de `ok`/`status`: un fallo total ya no se disfraza
    // de "aplicado a 0 escenas" (fallo silencioso corregido en fusions_service).
    if (res.ok === false || res.status === 'error') {
      const detail = (res.failedScenes && res.failedScenes[0] && res.failedScenes[0].error) || '';
      console.error('La fusión no se pudo aplicar:', res);
      if (window.OverlayTexts && OverlayTexts.showToast) {
        OverlayTexts.showToast(tr('fusions.toast_theme_error', 'Error aplicando estilo en lote') + (detail ? ` — ${detail}` : ''), 'error');
      }
      return;
    }

    // Sincronizar estado en frontend (normalizando cualquier alias recibido)
    applied.forEach(k => {
      const canonical = (typeof window.normalizeSceneKey === 'function' && window.normalizeSceneKey(k)) || k;
      cachedOverlayThemes[canonical] = themeId;
    });
    window.cachedOverlayThemes = cachedOverlayThemes;

    const fusion = cachedFusions.find(f => f.id === fusionId);
    if (fusion) fusion.defaultTheme = themeId;

    if (currentOpenFusionId === fusionId) {
      renderFusionDetails(fusionId);
    } else {
      renderFusionsList();
    }
    // Mantener sincronizadas las tarjetas de la vista de carpetas abierta
    if (window.currentOpenOverlayFolderId && typeof renderOverlayFolders === 'function') {
      renderOverlayFolders();
    }

    if (window.OverlayTexts && OverlayTexts.showToast) {
      const summary = formatBatchSummary(res);
      if (res.status === 'partial') {
        OverlayTexts.showToast(
          tr('fusions.toast_theme_partial', `⚠️ Estilo "${themeId}" — ${summary}`, { summary }),
          'error'
        );
      } else {
        OverlayTexts.showToast(
          tr('fusions.toast_theme_applied', `✓ Estilo "${themeId}" — ${summary}`, { summary }),
          'success'
        );
      }
    }
  } catch (e) {
    console.error('Error aplicando estilo a la fusión:', e);
    if (window.OverlayTexts && OverlayTexts.showToast) {
      OverlayTexts.showToast(tr('fusions.toast_theme_error', 'Error aplicando estilo en lote') + ` — ${e.message || e}`, 'error');
    }
  }
}

function getThemePacksCache() {
  // `cachedThemePacks` se declara con `let` en 01-state.js: NO es propiedad de
  // window, por lo que leer `window.cachedThemePacks` devolvía siempre undefined
  // y el selector de formas caía al listado hardcoded (sin formas reales de pack).
  if (typeof cachedThemePacks !== 'undefined' && Array.isArray(cachedThemePacks) && cachedThemePacks.length) {
    return cachedThemePacks;
  }
  if (Array.isArray(window.cachedThemePacks) && window.cachedThemePacks.length) {
    return window.cachedThemePacks;
  }
  return [];
}

function buildShapeOptionsHtml(selectedShape = 'auto') {
  let html = `
    <option value="auto" ${selectedShape === 'auto' ? 'selected' : ''}>⚡ Forma: Automática (según estilo)</option>
    <option value="original" ${selectedShape === 'original' ? 'selected' : ''}>📐 Forma: Original del Pack</option>
  `;
  const packsForShapes = getThemePacksCache();
  if (packsForShapes.length > 0) {
    packsForShapes.forEach(p => {
      if (p.shapes && p.shapes.length > 0) {
        html += `<optgroup label="${themeEscapeHtml(p.icon || '📁')} ${themeEscapeHtml(p.name)}">`;
        p.shapes.forEach(s => {
          const val = s.id;
          const isSel = (val === selectedShape || s.id === selectedShape);
          html += `<option value="${themeEscapeHtml(val)}" ${isSel ? 'selected' : ''}>${themeEscapeHtml(s.icon || '📐')} ${themeEscapeHtml(s.name)}</option>`;
        });
        html += `</optgroup>`;
      }
    });
  } else {
    html += `
      <optgroup label="☕ Cozy Lo-Fi & Arte">
        <option value="cozy_polaroid" ${selectedShape === 'cozy_polaroid' ? 'selected' : ''}>☕ Polaroid Vintage con Cinta</option>
        <option value="cozy_canvas" ${selectedShape === 'cozy_canvas' ? 'selected' : ''}>🎨 Lienzo de Arte con Chinchetas</option>
        <option value="cozy_soft" ${selectedShape === 'cozy_soft' ? 'selected' : ''}>☁️ Píldora Soft Minimal</option>
      </optgroup>
      <optgroup label="🎮 Gamer Pro & Esports">
        <option value="gamer_mecha" ${selectedShape === 'gamer_mecha' ? 'selected' : ''}>🎮 Mecha Tournament 45°</option>
        <option value="gamer_tactical_hud" ${selectedShape === 'gamer_tactical_hud' ? 'selected' : ''}>🎯 Tactical FPS HUD</option>
        <option value="gamer_stealth" ${selectedShape === 'gamer_stealth' ? 'selected' : ''}>🕶️ Stealth Dark Cyber</option>
        <option value="gamer_hex_shield" ${selectedShape === 'gamer_hex_shield' ? 'selected' : ''}>🛡️ Hex Shield Blindaje</option>
        <option value="gamer_cyber_glitch" ${selectedShape === 'gamer_cyber_glitch' ? 'selected' : ''}>⚡ Cyber Glitch Neón</option>
        <option value="gamer_arcade_retro" ${selectedShape === 'gamer_arcade_retro' ? 'selected' : ''}>👾 Arcade 8-Bit Pixel</option>
      </optgroup>
      <optgroup label="🛠️ Maker & Taller">
        <option value="maker_blueprint" ${selectedShape === 'maker_blueprint' ? 'selected' : ''}>🛠️ Blueprint Técnico CAD</option>
        <option value="maker_workbench" ${selectedShape === 'maker_workbench' ? 'selected' : ''}>📐 Banco de Trabajo Studio</option>
        <option value="maker_circuit_pcb" ${selectedShape === 'maker_circuit_pcb' ? 'selected' : ''}>📟 Placa de Circuito PCB</option>
      </optgroup>
      <optgroup label="⚡ Open Stream Suite">
        <option value="openstream_glass" ${selectedShape === 'openstream_glass' ? 'selected' : ''}>⚡ Swiss Frosted Glass</option>
        <option value="openstream_studio" ${selectedShape === 'openstream_studio' ? 'selected' : ''}>🎙️ Broadcast Pro Studio</option>
      </optgroup>
      <optgroup label="📜 Fantasía, Rol & Terror">
        <option value="fantasy_parchment" ${selectedShape === 'fantasy_parchment' ? 'selected' : ''}>📜 Pergamino Rol & Sello Cera</option>
        <option value="fantasy_runic_stone" ${selectedShape === 'fantasy_runic_stone' ? 'selected' : ''}>🗿 Piedra Rúnica Mística</option>
        <option value="gothic_vampire" ${selectedShape === 'gothic_vampire' ? 'selected' : ''}>🦇 Gótico Victoriano Dark</option>
      </optgroup>
      <optgroup label="💥 Cómic, Pop Art & Retro TV">
        <option value="comic_manga_action" ${selectedShape === 'comic_manga_action' ? 'selected' : ''}>💥 Manga / Shonen Comic</option>
        <option value="pop_synth_neon" ${selectedShape === 'pop_synth_neon' ? 'selected' : ''}>🌆 Synthwave 80s Grid</option>
        <option value="vintage_crt_monitor" ${selectedShape === 'vintage_crt_monitor' ? 'selected' : ''}>📺 Monitor CRT Retro 90s</option>
      </optgroup>
    `;
  }
  return html;
}

async function assignShapeToScene(sceneKey, shapeId) {
  const canonical = (typeof window.normalizeSceneKey === 'function' && window.normalizeSceneKey(sceneKey)) || sceneKey;
  if (typeof window.cachedOverlayShapes === 'undefined') window.cachedOverlayShapes = {};
  if (shapeId === 'auto') {
    delete window.cachedOverlayShapes[canonical];
  } else {
    window.cachedOverlayShapes[canonical] = shapeId;
  }
  try {
    await API.setOverlayTheme(canonical, null, shapeId);
    if (window.OverlayTexts && OverlayTexts.showToast) {
      OverlayTexts.showToast(`📐 Forma "${shapeId}" asignada a ${sceneKey}`, 'success');
    }
  } catch (e) {
    console.warn('Error al asignar forma a escena:', e);
  }
}

async function applyBatchShapeToCurrentFusion() {
  if (!currentOpenFusionId) return;
  const sel = document.getElementById('fusion-batch-shape-select');
  if (!sel || !sel.value) return;
  const chosenShape = sel.value;

  try {
    const res = await API.applyFusionShape(currentOpenFusionId, chosenShape);
    const applied = Array.isArray(res.appliedScenes) ? res.appliedScenes : [];

    // Mismo criterio que en el tema: no dar por bueno un fallo total.
    if (res.ok === false || res.status === 'error') {
      const detail = (res.failedScenes && res.failedScenes[0] && res.failedScenes[0].error) || '';
      console.error('La forma no se pudo aplicar:', res);
      if (window.OverlayTexts && OverlayTexts.showToast) {
        OverlayTexts.showToast(`Error aplicando forma en lote${detail ? ' — ' + detail : ''}`, 'error');
      }
      return;
    }

    if (typeof window.cachedOverlayShapes === 'undefined') window.cachedOverlayShapes = {};
    applied.forEach(k => {
      const canonical = (typeof window.normalizeSceneKey === 'function' && window.normalizeSceneKey(k)) || k;
      if (chosenShape === 'auto') delete window.cachedOverlayShapes[canonical];
      else window.cachedOverlayShapes[canonical] = chosenShape;
    });

    const fusion = cachedFusions.find(f => f.id === currentOpenFusionId);
    if (fusion) fusion.defaultShape = chosenShape;

    renderFusionDetails(currentOpenFusionId);
    if (window.currentOpenOverlayFolderId && typeof renderOverlayFolders === 'function') {
      renderOverlayFolders();
    }

    if (window.OverlayTexts && OverlayTexts.showToast) {
      if (res.status === 'partial') {
        OverlayTexts.showToast(`⚠️ Forma "${chosenShape}" — ${formatBatchSummary(res)}`, 'error');
      } else {
        OverlayTexts.showToast(`✓ Forma "${chosenShape}" — ${formatBatchSummary(res)}`, 'success');
      }
    }
  } catch (e) {
    console.error('Error aplicando forma a la fusión:', e);
    if (window.OverlayTexts && OverlayTexts.showToast) {
      OverlayTexts.showToast(`Error aplicando forma en lote — ${e.message || e}`, 'error');
    }
  }
  if (window.ComponentThemes) ComponentThemes.load();
}

function openNewFusionModal() {
  openFusionEditorModal(null);
}

function openEditFusionModal(fusionId) {
  const fusion = cachedFusions.find(f => f.id === fusionId);
  openFusionEditorModal(fusion);
}

function openFusionEditorModal(fusion = null) {
  const modal = document.getElementById('modal-fusion-editor');
  if (!modal) return;

  const titleEl = document.getElementById('fusion-modal-title');
  const idInput = document.getElementById('fusion-modal-id');
  const nameInput = document.getElementById('fusion-modal-name');
  const iconInput = document.getElementById('fusion-modal-icon');
  const descInput = document.getElementById('fusion-modal-desc');
  const themeSelect = document.getElementById('fusion-modal-theme');
  const shapeSelect = document.getElementById('fusion-modal-shape');
  const scenesContainer = document.getElementById('fusion-modal-scenes-list');

  const tr = (k, fb) => (window.i18n && window.i18n.tr(k)) || fb;

  if (titleEl) {
    titleEl.textContent = fusion ? tr('fusions.modal_edit_title', '✏️ Editar Fusión de Overlays') : tr('fusions.modal_new_title', '⚡ Crear Nueva Fusión de Overlays');
  }

  if (idInput) idInput.value = fusion ? fusion.id : '';
  if (nameInput) nameInput.value = fusion ? fusion.name : '';
  if (iconInput) iconInput.value = (fusion && fusion.icon) ? fusion.icon : '⚡';
  if (descInput) descInput.value = (fusion && fusion.description) ? fusion.description : '';
  if (themeSelect) themeSelect.innerHTML = buildThemeOptionsHtml((fusion && fusion.defaultTheme) ? fusion.defaultTheme : 'maker');
  if (shapeSelect) shapeSelect.innerHTML = buildShapeOptionsHtml((fusion && fusion.defaultShape) ? fusion.defaultShape : 'original');

  // Renderizar checkboxes de escenas agrupadas por Pack
  if (scenesContainer) {
    let initialScenes = [];
    if (fusion && fusion.scenes) {
      initialScenes = fusion.scenes;
    } else if (window.selectedFusionScenes && window.selectedFusionScenes.size > 0) {
      initialScenes = Array.from(window.selectedFusionScenes);
    } else {
      initialScenes = ['oss_chatting', 'maker-desk'];
    }
    const selectedScenes = new Set(initialScenes);

    scenesContainer.innerHTML = OVERLAY_FOLDERS.map(folder => {
      const folderScenes = OSS_SCENES.filter(s => folder.keys.includes(s.key));
      return `
        <div style="background: rgba(0,0,0,0.3); border: 1px solid rgba(87, 214, 196, 0.25); border-radius: 6px; padding: 12px; margin-bottom: 12px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <span style="font-size: 13px; font-weight: 800; color: var(--color-accent-cyan);">
              ${folder.icon} ${folder.name}
            </span>
            <div style="display: flex; gap: 6px;">
              <button type="button" class="btn-action-test" onclick="toggleFolderScenesSelection('${folder.id}', true)" style="font-size: 10px; padding: 2px 6px;">
                ✓ Todos
              </button>
              <button type="button" class="btn-action-test" onclick="toggleFolderScenesSelection('${folder.id}', false)" style="font-size: 10px; padding: 2px 6px;">
                ✕ Ninguno
              </button>
            </div>
          </div>
          <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px;">
            ${folderScenes.map(sc => {
              const isChecked = selectedScenes.has(sc.key);
              return `
                <label style="display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--color-text-light); background: rgba(255,255,255,0.03); padding: 6px 8px; border-radius: 4px; cursor: pointer;">
                  <input type="checkbox" class="fusion-scene-checkbox folder-checkbox-${folder.id}" value="${sc.key}" ${isChecked ? 'checked' : ''} style="cursor: pointer;">
                  <span>${escapeHtml(sc.name)}</span>
                </label>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }).join('');
  }

  renderFusionMemberPickers(fusion);
  modal.style.display = 'flex';
}

function renderFusionMemberPickers(fusion) {
  const selW = new Set((fusion && fusion.widgets) || []);
  const selA = new Set((fusion && fusion.alerts) || []);
  const wBox = document.getElementById('fusion-modal-widgets-list');
  const aBox = document.getElementById('fusion-modal-alerts-list');
  const empty = '<div style="font-size: 11px; color: var(--color-text-dim);">Sin miembros disponibles</div>';

  if (wBox) {
    const widgets = (cachedComponentCatalog && cachedComponentCatalog.widgets) || [];
    wBox.innerHTML = widgets.length ? widgets.map(w => `
      <label style="display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--color-text-light); background: rgba(255,255,255,0.03); padding: 6px 8px; border-radius: 4px; cursor: pointer;">
        <input type="checkbox" class="fusion-widget-checkbox" value="${escapeHtml(w.id)}" ${selW.has(w.id) ? 'checked' : ''} style="cursor: pointer;">
        <span>🧩 ${escapeHtml((window.i18n && i18n.tr(`widgets.${w.id}.name`)) || w.id)}</span>
      </label>`).join('') : empty;
  }
  if (aBox) {
    const alerts = (cachedComponentCatalog && cachedComponentCatalog.alerts) || [];
    aBox.innerHTML = alerts.length ? alerts.map(a => `
      <label style="display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--color-text-light); background: rgba(255,255,255,0.03); padding: 6px 8px; border-radius: 4px; cursor: pointer;">
        <input type="checkbox" class="fusion-alert-checkbox" value="${escapeHtml(a.id)}" ${selA.has(a.id) ? 'checked' : ''} style="cursor: pointer;">
        <span>🔔 ${escapeHtml((window.i18n && i18n.tr(`widgets.alert_${a.id}_name`)) || a.id)}</span>
      </label>`).join('') : empty;
  }
}

function toggleFolderScenesSelection(folderId, selectAll) {
  document.querySelectorAll(`.folder-checkbox-${folderId}`).forEach(cb => {
    cb.checked = !!selectAll;
  });
}

function closeFusionModal() {
  const modal = document.getElementById('modal-fusion-editor');
  if (modal) modal.style.display = 'none';
}

async function saveFusionFromModal(event) {
  if (event) event.preventDefault();

  const idInput = document.getElementById('fusion-modal-id');
  const nameInput = document.getElementById('fusion-modal-name');
  const iconInput = document.getElementById('fusion-modal-icon');
  const descInput = document.getElementById('fusion-modal-desc');
  const themeSelect = document.getElementById('fusion-modal-theme');
  const shapeSelect = document.getElementById('fusion-modal-shape');

  const name = nameInput ? nameInput.value.trim() : '';
  if (!name) {
    alert('Por favor introduce un nombre para la fusión');
    return;
  }

  const selectedScenes = [];
  document.querySelectorAll('.fusion-scene-checkbox:checked').forEach(cb => {
    selectedScenes.push(cb.value);
  });

  const existingFusion = cachedFusions.find(f => f.id === (idInput ? idInput.value.trim() : ''));
  const payload = {
    id: idInput ? idInput.value.trim() : '',
    name: name,
    icon: iconInput ? iconInput.value.trim() : '⚡',
    description: descInput ? descInput.value.trim() : '',
    defaultTheme: themeSelect ? themeSelect.value : 'maker',
    defaultShape: shapeSelect ? shapeSelect.value : 'original',
    scenes: selectedScenes,
    widgets: Array.from(document.querySelectorAll('.fusion-widget-checkbox:checked')).map(cb => cb.value),
    alerts: Array.from(document.querySelectorAll('.fusion-alert-checkbox:checked')).map(cb => cb.value),
    memberAppearances: (existingFusion && existingFusion.memberAppearances) ? existingFusion.memberAppearances : {}
  };

  const tr = (k, fb, params) => (window.i18n && window.i18n.tr(k, params)) || fb;
  try {
    const res = await API.saveFusion(payload);
    const saved = (res && res.fusion) || {};
    closeFusionModal();
    await loadAndRenderFusions();

    if (currentOpenFusionId === payload.id || currentOpenFusionId === saved.id) {
      renderFusionDetails(saved.id || payload.id);
    }

    const ignored = [];
    if (Array.isArray(saved.unknownScenes) && saved.unknownScenes.length) {
      ignored.push(tr('fusions.members_ignored_scenes', 'Escenas ignoradas: {list}', { list: saved.unknownScenes.join(', ') }));
    }
    if (Array.isArray(saved.unknownWidgets) && saved.unknownWidgets.length) {
      ignored.push(tr('fusions.members_ignored_widgets', 'Widgets ignorados: {list}', { list: saved.unknownWidgets.join(', ') }));
    }
    if (Array.isArray(saved.unknownAlerts) && saved.unknownAlerts.length) {
      ignored.push(tr('fusions.members_ignored_alerts', 'Alertas ignoradas: {list}', { list: saved.unknownAlerts.join(', ') }));
    }
    if (window.OverlayTexts && OverlayTexts.showToast) {
      if (ignored.length) {
        OverlayTexts.showToast('⚠️ ' + ignored.join(' · '), 'warning');
      }
      OverlayTexts.showToast(tr('fusions.toast_saved', '✓ Fusión guardada correctamente'), 'success');
    }
  } catch (e) {
    console.error('Error guardando fusión:', e);
    alert(tr('fusions.save_error', 'Error al guardar la fusión: {error}', { error: e.message || e }));
  }
}

async function deleteFusionPrompt(fusionId) {
  const fusion = cachedFusions.find(f => f.id === fusionId);
  const name = fusion ? fusion.name : fusionId;
  const tr = (k, fb, params) => (window.i18n && window.i18n.tr(k, params)) || fb;

  if (!confirm(tr('fusions.confirm_delete', `¿Seguro que deseas eliminar la fusión "${name}"?`, { name }))) {
    return;
  }

  try {
    await API.deleteFusion(fusionId);
    if (currentOpenFusionId === fusionId) {
      currentOpenFusionId = null;
    }
    await loadAndRenderFusions();
    if (window.OverlayTexts && OverlayTexts.showToast) {
      OverlayTexts.showToast(tr('fusions.toast_deleted', `🗑️ Fusión "${name}" eliminada`), 'success');
    }
  } catch (e) {
    console.error('Error eliminando fusión:', e);
    alert('Error al eliminar fusión: ' + e.message);
  }
}

function escapeHtml(text) {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// ====================================================================
// GESTOR DE MULTI-SELECCIÓN DE ESCENAS PARA FUSIONES & BARRA FLOTANTE
// ====================================================================

window.selectedFusionScenes = window.selectedFusionScenes || new Set();

function toggleSceneForFusionSelection(sceneKey, isChecked) {
  window.selectedFusionScenes = window.selectedFusionScenes || new Set();
  if (isChecked) {
    window.selectedFusionScenes.add(sceneKey);
  } else {
    window.selectedFusionScenes.delete(sceneKey);
  }
  updateFolderSelectAllButton();
  updateFusionFloatingBar();
}

function updateFolderSelectAllButton() {
  const btn = document.getElementById('btn-toggle-folder-fusion');
  if (!btn) return;
  const tr = (k, fb) => (window.i18n && window.i18n.tr(k)) || fb;
  const folder = OVERLAY_FOLDERS.find(f => f.id === currentOpenOverlayFolderId);
  if (!folder) return;
  window.selectedFusionScenes = window.selectedFusionScenes || new Set();
  const allSelected = folder.keys.length > 0 && folder.keys.every(k => window.selectedFusionScenes.has(k));
  if (allSelected) {
    btn.textContent = tr('fusions.btn_deselect_all_fusion', '☐ Desmarcar Fusión');
    btn.style.color = '#FF783F';
    btn.style.borderColor = 'rgba(255, 120, 63, 0.5)';
  } else {
    btn.textContent = tr('fusions.btn_select_all_fusion', '☑️ Marcar todos para Fusión');
    btn.style.color = 'var(--color-accent-cyan)';
    btn.style.borderColor = 'var(--color-accent-cyan)';
  }
}

function updateFusionFloatingBar() {
  const bar = document.getElementById('fusion-selection-floating-bar');
  const countEl = document.getElementById('fusion-floating-count');
  const themeSelect = document.getElementById('floating-batch-theme-select');
  if (!bar) return;

  const count = window.selectedFusionScenes.size;
  if (count > 0) {
    bar.style.display = 'flex';
    if (countEl) {
      const tr = (k, fb, params) => (window.i18n && window.i18n.tr(k, params)) || fb;
      countEl.textContent = tr('fusions.floating_selected', `${count} OVERLAYS SELECCIONADOS`, { count });
    }
    if (themeSelect) {
      const prevVal = themeSelect.value || currentActiveThemeId || 'maker';
      themeSelect.innerHTML = buildThemeOptionsHtml(prevVal);
      if ([...themeSelect.options].some(o => o.value === prevVal)) {
        themeSelect.value = prevVal;
      }
    }
  } else {
    bar.style.display = 'none';
  }
}

function clearFusionSelection() {
  window.selectedFusionScenes.clear();
  document.querySelectorAll('.cb-fusion-scene-picker').forEach(cb => {
    cb.checked = false;
  });
  updateFolderSelectAllButton();
  updateFusionFloatingBar();
}

function toggleAllInCurrentFolderForFusion() {
  const folder = OVERLAY_FOLDERS.find(f => f.id === currentOpenOverlayFolderId);
  if (!folder) return;

  const allSelected = folder.keys.length > 0 && folder.keys.every(k => window.selectedFusionScenes.has(k));
  if (allSelected) {
    folder.keys.forEach(k => window.selectedFusionScenes.delete(k));
  } else {
    folder.keys.forEach(k => window.selectedFusionScenes.add(k));
  }

  document.querySelectorAll('.cb-fusion-scene-picker').forEach(cb => {
    const key = cb.getAttribute('data-key');
    if (folder.keys.includes(key)) {
      cb.checked = !allSelected;
    }
  });

  updateFolderSelectAllButton();
  updateFusionFloatingBar();
}

function openCreateFusionFromSelected() {
  openFusionEditorModal(null);
}

function openAddToExistingFusionModal() {
  const tr = (k, fb, params) => (window.i18n && window.i18n.tr(k, params)) || fb;

  if (!cachedFusions || cachedFusions.length === 0) {
    if (window.OverlayTexts && OverlayTexts.showToast) {
      OverlayTexts.showToast(tr('fusions.empty_title', 'Aún no tienes ninguna Fusión creada. ¡Crea tu primera Fusión!'), 'info');
    }
    openCreateFusionFromSelected();
    return;
  }

  const modal = document.getElementById('modal-add-to-existing-fusion');
  const select = document.getElementById('select-target-fusion');
  const preview = document.getElementById('modal-add-fusion-scenes-preview');
  const hint = document.getElementById('modal-add-fusion-hint');

  if (hint) {
    hint.textContent = tr('fusions.label_choose_fusion', `Elige la Fusión donde añadir las ${window.selectedFusionScenes.size} escenas seleccionadas:`, { count: window.selectedFusionScenes.size });
  }

  if (select) {
    select.innerHTML = cachedFusions.map(f => {
      const count = (f.scenes || []).length;
      return `<option value="${escapeHtml(f.id)}">${escapeHtml(f.icon || '⚡')} ${escapeHtml(f.name)} (${count} overlays)</option>`;
    }).join('');
  }

  if (preview) {
    const names = Array.from(window.selectedFusionScenes).map(k => {
      const sc = OSS_SCENES.find(s => s.key === k);
      return sc ? sc.name : k;
    });
    preview.innerHTML = `<b>Escenas a añadir (${names.length}):</b><br>` + names.join(' · ');
  }

  if (modal) modal.style.display = 'flex';
}

function closeAddToExistingFusionModal() {
  const modal = document.getElementById('modal-add-to-existing-fusion');
  if (modal) modal.style.display = 'none';
}

async function confirmAddSelectedToFusion() {
  const select = document.getElementById('select-target-fusion');
  if (!select || !select.value) return;
  const fusionId = select.value;
  const fusion = cachedFusions.find(f => f.id === fusionId);
  if (!fusion) return;

  const tr = (k, fb, params) => (window.i18n && window.i18n.tr(k, params)) || fb;
  const sceneSet = new Set(fusion.scenes || []);
  let addedCount = 0;
  window.selectedFusionScenes.forEach(k => {
    if (!sceneSet.has(k)) {
      sceneSet.add(k);
      addedCount++;
    }
  });

  fusion.scenes = Array.from(sceneSet);

  try {
    await API.saveFusion(fusion);
    closeAddToExistingFusionModal();
    clearFusionSelection();
    await loadAndRenderFusions();

    if (window.OverlayTexts && OverlayTexts.showToast) {
      OverlayTexts.showToast(tr('fusions.toast_added_to_fusion', `✓ ${addedCount} escenas añadidas a la fusión "${fusion.name}"`, { count: addedCount, name: fusion.name }), 'success');
    }
  } catch (e) {
    console.error('Error añadiendo escenas a la fusión:', e);
    alert('Error al añadir escenas: ' + e.message);
  }
}

async function applyBatchThemeToSelectedScenes() {
  const select = document.getElementById('floating-batch-theme-select');
  if (!select || !select.value) return;
  const themeId = select.value;
  const tr = (k, fb, params) => (window.i18n && window.i18n.tr(k, params)) || fb;

  if (window.selectedFusionScenes.size === 0) return;

  const count = window.selectedFusionScenes.size;
  // Una sola petición para todo el lote (antes: una por escena seleccionada).
  const entries = [];
  for (const sceneKey of window.selectedFusionScenes) {
    const canonical = (typeof window.normalizeSceneKey === 'function' && window.normalizeSceneKey(sceneKey)) || sceneKey;
    cachedOverlayThemes[canonical] = themeId;
    window.cachedOverlayThemes = cachedOverlayThemes;
    entries.push({ overlayKey: canonical, themeId });
  }
  try {
    await API.setOverlayThemeBulk(entries);
  } catch (e) {
    console.warn('Error aplicando tema al lote de overlays', e);
  }

  // Si estamos en la vista de carpeta, re-renderizar tarjetas
  if (currentOpenOverlayFolderId) {
    renderOverlayFolders();
  }

  if (window.OverlayTexts && OverlayTexts.showToast) {
    OverlayTexts.showToast(tr('fusions.toast_batch_applied_selected', `✓ Estilo "${themeId}" aplicado a ${count} overlays seleccionados`, { theme: themeId, count }), 'success');
  }
}

function goToThemeEditorForCurrentPack() {
  const folder = OVERLAY_FOLDERS.find(f => f.id === currentOpenOverlayFolderId);
  if (!folder) return;

  // Cambiar a la pestaña de Temas
  if (typeof switchTab === 'function') {
    switchTab('themes');
  } else {
    const tabBtn = document.getElementById('tab-btn-themes');
    if (tabBtn) tabBtn.click();
  }

  // Buscar el pack correspondiente en cachedThemePacks
  const targetPack = cachedThemePacks.find(p => {
    return p.id.toLowerCase() === folder.id.toLowerCase() ||
           p.id.toLowerCase() === (folder.packId || '').toLowerCase() ||
           folder.id.toLowerCase().includes(p.id.toLowerCase());
  }) || cachedThemePacks[0];

  if (targetPack && typeof openThemePack === 'function') {
    openThemePack(targetPack.id);
  }
}

// Exportación global a window
window.loadAndRenderFusions = loadAndRenderFusions;
window.renderFusionsList = renderFusionsList;
window.openFusionDetails = openFusionDetails;
window.showFusionsListView = showFusionsListView;
window.renderFusionDetails = renderFusionDetails;
window.applyBatchThemeToCurrentFusion = applyBatchThemeToCurrentFusion;
window.applyQuickFusionTheme = applyQuickFusionTheme;
window.openNewFusionModal = openNewFusionModal;
window.openEditFusionModal = openEditFusionModal;
window.closeFusionModal = closeFusionModal;
window.saveFusionFromModal = saveFusionFromModal;
window.deleteFusionPrompt = deleteFusionPrompt;
window.toggleFolderScenesSelection = toggleFolderScenesSelection;
window.toggleSceneForFusionSelection = toggleSceneForFusionSelection;
window.updateFusionFloatingBar = updateFusionFloatingBar;
window.clearFusionSelection = clearFusionSelection;
window.toggleAllInCurrentFolderForFusion = toggleAllInCurrentFolderForFusion;
window.openCreateFusionFromSelected = openCreateFusionFromSelected;
window.openAddToExistingFusionModal = openAddToExistingFusionModal;
window.closeAddToExistingFusionModal = closeAddToExistingFusionModal;
window.confirmAddSelectedToFusion = confirmAddSelectedToFusion;
window.applyBatchThemeToSelectedScenes = applyBatchThemeToSelectedScenes;
window.goToThemeEditorForCurrentPack = goToThemeEditorForCurrentPack;
window.updateFolderSelectAllButton = updateFolderSelectAllButton;
async function resetCurrentFusion(fusionId) {
  const tr = (k, fb) => (window.i18n && window.i18n.tr(k)) || fb;
  if (!confirm(tr('fusions.confirm_reset', '¿Restaurar tema y forma de fábrica en TODOS los miembros de esta fusión?'))) return;
  try {
    await API.resetFusion(fusionId);
    await loadAndRenderFusions();
    renderFusionDetails(fusionId);
    if (window.OverlayTexts && OverlayTexts.showToast) {
      OverlayTexts.showToast(tr('fusions.toast_reset', '↺ Fusión restaurada a sus valores de fábrica'), 'success');
    }
  } catch (e) {
    console.error('Error restaurando fusión:', e);
    alert(tr('fusions.error_reset', 'No se pudo restaurar la fusión: ') + e.message);
  }
  if (window.ComponentThemes) ComponentThemes.load();
}
window.resetCurrentFusion = resetCurrentFusion;

function renderFusionMemberChips(fusion) {
  const box = document.getElementById('fusion-members-list');
  if (!box) return;
  const tr = (k, fb) => (window.i18n && window.i18n.tr(k)) || fb;
  const scenes = fusion.scenes || [];
  const widgets = fusion.widgets || [];
  const alerts = fusion.alerts || [];
  const sceneName = (key) => {
    const s = (window.OSS_SCENES || []).find(x => x.key === key);
    return s ? s.name : key;
  };
  const chip = (type, key, label, icon) => `
    <span style="display:inline-flex;align-items:center;gap:6px;background:rgba(255,255,255,0.05);border:1px solid var(--color-border-dim);border-radius:12px;padding:3px 8px;font-size:11px;color:var(--color-text-light);">
      ${icon} ${escapeHtml(label)}
      <button type="button" title="${tr('fusions.remove_member', 'Quitar de la fusión')}" onclick="removeFusionMember('${type}','${key}','${fusion.id}')" style="background:none;border:none;color:#F87171;cursor:pointer;font-weight:800;padding:0 2px;">×</button>
    </span>`;
  const chips = [
    ...scenes.map(k => chip('scene', k, sceneName(k), '🎬')),
    ...widgets.map(k => chip('widget', k, k, '🧩')),
    ...alerts.map(k => chip('alert', k, k, '🔔'))
  ];
  box.innerHTML = `<div style="font-size:10px;font-weight:800;color:var(--color-text-dim);letter-spacing:.6px;margin-bottom:6px;">${tr('fusions.members_title', 'MIEMBROS DE LA FUSIÓN')}</div>
    <div style="display:flex;flex-wrap:wrap;gap:6px;">${chips.join('') || `<span style="font-size:11px;color:var(--color-text-dim);">${tr('fusions.members_empty', 'Sin miembros')}</span>`}</div>`;
}

async function removeFusionMember(type, key, fusionId) {
  const targetId = fusionId || currentOpenFusionId;
  const fusion = cachedFusions.find(f => f.id === targetId);
  if (!fusion) return;
  const tr = (k, fb) => (window.i18n && window.i18n.tr(k)) || fb;
  const payload = {
    id: fusion.id, name: fusion.name, icon: fusion.icon, description: fusion.description,
    defaultTheme: fusion.defaultTheme || 'maker', defaultShape: fusion.defaultShape || 'original',
    scenes: [...(fusion.scenes || [])], widgets: [...(fusion.widgets || [])], alerts: [...(fusion.alerts || [])],
    memberAppearances: { ...(fusion.memberAppearances || {}) }
  };
  const field = type === 'scene' ? 'scenes' : (type === 'widget' ? 'widgets' : 'alerts');
  payload[field] = payload[field].filter(k => k !== key);
  delete payload.memberAppearances[`${type}:${key}`];
  try {
    await API.saveFusion(payload);
    await loadAndRenderFusions();
    renderFusionDetails(targetId);
    if (window.OverlayTexts && OverlayTexts.showToast) OverlayTexts.showToast(tr('fusions.toast_member_removed', '✓ Miembro quitado de la fusión'), 'success');
  } catch (e) {
    alert(tr('fusions.error_remove_member', 'No se pudo quitar el miembro: ') + e.message);
  }
}
window.removeFusionMember = removeFusionMember;


window.applyBatchShapeToCurrentFusion = applyBatchShapeToCurrentFusion;
window.assignShapeToScene = assignShapeToScene;
window.buildShapeOptionsHtml = buildShapeOptionsHtml;


/* Activa en 1 clic todo el perfil de la fusión (escenas, widgets, alertas y sus overrides) en directo */
async function activateFusionInLive(fusionId) {
  const targetId = fusionId || currentOpenFusionId;
  if (!targetId) return;
  const tr = (k, fb) => (window.i18n && window.i18n.tr(k)) || fb;
  try {
    const res = await API.activateFusion(targetId);
    if (res.ok === false || res.status === 'error') {
      if (window.OverlayTexts && OverlayTexts.showToast) {
        OverlayTexts.showToast(tr('fusions.toast_activate_error', 'No se pudo activar la fusión en directo'), 'error');
      }
      return;
    }
    if (window.AppearanceInspector && typeof window.AppearanceInspector.reload === 'function') {
      await window.AppearanceInspector.reload();
    }
    if (window.ComponentThemes && typeof window.ComponentThemes.load === 'function') {
      window.ComponentThemes.load();
    }
    const summary = formatBatchSummary(res);
    if (window.OverlayTexts && OverlayTexts.showToast) {
      OverlayTexts.showToast(`⚡ Fusión "${res.fusionName || targetId}" activa en directo (${summary})`, 'success');
    }
  } catch (err) {
    console.error('Error activando fusión en directo:', err);
    if (window.OverlayTexts && OverlayTexts.showToast) {
      OverlayTexts.showToast(`Error activando fusión — ${err.message || err}`, 'error');
    }
  }
}
window.activateFusionInLive = activateFusionInLive;

async function assignMemberThemeInFusion(fusionId, targetId, themeId) {
  try {
    const fusion = cachedFusions.find(f => f.id === fusionId);
    const existing = (fusion && fusion.memberAppearances && fusion.memberAppearances[targetId]) || {};
    const nextAppearance = {
      ...existing,
      inheritGlobal: false,
      theme: themeId
    };
    const res = await API.saveFusionMemberAppearance(fusionId, targetId, nextAppearance, true);
    if (res && res.fusion) {
      const idx = cachedFusions.findIndex(f => f.id === fusionId);
      if (idx >= 0) cachedFusions[idx] = res.fusion;
    }
    if (targetId.startsWith('scene:')) {
      const scKey = targetId.slice('scene:'.length);
      cachedOverlayThemes[scKey] = themeId;
      window.cachedOverlayThemes = cachedOverlayThemes;
    }
    if (window.OverlayTexts && OverlayTexts.showToast) {
      OverlayTexts.showToast(`🎨 Tema "${themeId}" guardado en ${targetId} de la fusión`, 'success');
    }
  } catch (err) {
    console.error('Error asignando tema a miembro de fusión:', err);
  }
}
window.assignMemberThemeInFusion = assignMemberThemeInFusion;

async function assignMemberShapeInFusion(fusionId, targetId, shapeId) {
  try {
    const fusion = cachedFusions.find(f => f.id === fusionId);
    const existing = (fusion && fusion.memberAppearances && fusion.memberAppearances[targetId]) || {};
    const nextAppearance = {
      ...existing,
      inheritGlobal: false,
      shape: shapeId
    };
    const res = await API.saveFusionMemberAppearance(fusionId, targetId, nextAppearance, true);
    if (res && res.fusion) {
      const idx = cachedFusions.findIndex(f => f.id === fusionId);
      if (idx >= 0) cachedFusions[idx] = res.fusion;
    }
    if (targetId.startsWith('scene:')) {
      const scKey = targetId.slice('scene:'.length);
      if (typeof window.cachedOverlayShapes === 'undefined') window.cachedOverlayShapes = {};
      if (shapeId === 'auto') delete window.cachedOverlayShapes[scKey];
      else window.cachedOverlayShapes[scKey] = shapeId;
    }
    if (window.OverlayTexts && OverlayTexts.showToast) {
      OverlayTexts.showToast(`📐 Forma "${shapeId}" guardada en ${targetId} de la fusión`, 'success');
    }
  } catch (err) {
    console.error('Error asignando forma a miembro de fusión:', err);
  }
}
window.assignMemberShapeInFusion = assignMemberShapeInFusion;

function openFusionMemberInspector(fusionId, targetId, label) {
  if (!window.AppearanceInspector) return;
  window.AppearanceInspector.openModal({
    targetId,
    title: label || targetId,
    subtitle: `Miembro de Fusión (${fusionId}) · Se guarda también en el perfil de la fusión`,
    onChange: async () => {
      try {
        const stateRes = await API.getAppearanceState();
        const targetEntry = (stateRes && stateRes.state && stateRes.state.targets && stateRes.state.targets[targetId]) || null;
        if (targetEntry) {
          const saved = await API.saveFusionMemberAppearance(fusionId, targetId, targetEntry, false);
          if (saved && saved.fusion) {
            const idx = cachedFusions.findIndex(f => f.id === fusionId);
            if (idx >= 0) cachedFusions[idx] = saved.fusion;
            if (currentOpenFusionId === fusionId) renderFusionDetails(fusionId);
          }
        }
      } catch (e) {
        console.warn('No se pudo sincronizar memberAppearance de la fusión:', e);
      }
    }
  });
}
window.openFusionMemberInspector = openFusionMemberInspector;


/* Exporta la fusión como pack propio standalone (cero symlinks). El pack aparece
   solo en el catálogo y en los menús del panel: no hay listas que mantener. */
async function exportFusionAsPack(fusionId) {
  const tr = (k, fb) => (window.i18n && window.i18n.tr(k)) || fb;
  try {
    const res = await API.exportFusionPack(fusionId, { bakeOverrides: true });
    const packId = res.packId || '';
    if (window.OverlayTexts && OverlayTexts.showToast) {
      OverlayTexts.showToast(
        tr('fusions.toast_export_ok', '✓ Fusión exportada como pack standalone') + (packId ? `: ${packId}` : ''),
        'success');
    }
    if (typeof window.refreshLibraryHot === 'function') {
      await window.refreshLibraryHot();
    } else if (typeof loadFusions === 'function') {
      loadFusions();
    }
    return res;
  } catch (err) {
    console.error('No se pudo exportar la fusión:', err);
    if (window.OverlayTexts && OverlayTexts.showToast) {
      OverlayTexts.showToast(
        tr('fusions.toast_export_error', 'No se pudo exportar la fusión') + ` — ${err.message}`,
        'error');
    }
    return null;
  }
}
window.exportFusionAsPack = exportFusionAsPack;

async function exportFusionAsZip(fusionId) {
  try {
    let packId = '';
    try {
      const res = await API.exportFusionPack(fusionId, { bakeOverrides: true });
      packId = (res && res.packId) || '';
    } catch (e) {
      const fusion = cachedFusions.find(f => f.id === fusionId);
      if (fusion && fusion.name) {
        packId = 'Fusion_' + fusion.name.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
      }
    }
    if (packId && typeof window.exportLibraryItemZip === 'function') {
      window.exportLibraryItemZip('pack', packId);
    } else if (packId && window.API && typeof window.API.getLibraryExportUrl === 'function') {
      window.location.href = window.API.getLibraryExportUrl('pack', packId);
    }
  } catch (err) {
    console.error('Error exportando fusión como .zip:', err);
  }
}
window.exportFusionAsZip = exportFusionAsZip;
