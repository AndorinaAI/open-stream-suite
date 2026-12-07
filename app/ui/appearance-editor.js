/**
 * OPEN STREAM SUITE v5 — AppearanceEditor Único (ES Module)
 * Reutilizado exactamente igual en Global, Escenas, 6 Widgets y Alertas (Card/Banner).
 */
import { DesignAPI, esc, showToast } from './api-client.js';

const COLOR_FIELDS = [
  { key: 'surface', label: 'Fondo / Superficie', tokenKey: 'surface', fb: '#1A222B' },
  { key: 'border', label: 'Borde', tokenKey: 'border', fb: '#57D6C4' },
  { key: 'accent', label: 'Acento Principal', tokenKey: 'accent', fb: '#57D6C4' },
  { key: 'accent2', label: 'Acento Secundario', tokenKey: 'accent2', fb: '#FF783F' },
  { key: 'text', label: 'Texto Principal', tokenKey: 'text', fb: '#F1F5F9' },
  { key: 'textMuted', label: 'Texto Secundario', tokenKey: 'textMuted', fb: '#94A3B8' },
];

export function buildStylePresets(catalog) {
  const themeMap = new Map();
  const shapeMap = new Map();
  let firstTheme = null;
  for (const p of catalog?.packs || []) {
    for (const t of p.themes || []) {
      themeMap.set(t.id, t);
      if (!firstTheme) firstTheme = t;
    }
    for (const s of p.shapes || []) shapeMap.set(s.id, s);
  }
  if (!firstTheme) return [];

  const out = [];
  const seenShapes = new Set();
  const seenPairs = new Set();

  // 1. Presets declarativos definidos por cada pack en pack.json
  for (const p of catalog?.packs || []) {
    for (const rp of p.presets || []) {
      const t = themeMap.get(rp.theme);
      const s = shapeMap.get(rp.shape);
      if (!t || !s) continue;
      const pairKey = `${t.id}::${s.id}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);
      seenShapes.add(s.id);
      out.push({
        id: rp.id || s.id,
        packId: p.id,
        label: rp.label || s.presetLabel || s.name || s.id,
        theme: t.id,
        shape: s.id,
        icon: s.icon || p.icon || '✨',
        accent: t.colors?.accent || '#57D6C4',
        shapeName: s.name || s.id,
      });
    }
  }

  // 2. TODAS las formas de TODOS los packs (oficiales, custom o importados por ZIP)
  for (const p of catalog?.packs || []) {
    for (const s of p.shapes || []) {
      if (seenShapes.has(s.id)) continue;
      const t = themeMap.get(s.recommendedTheme)
        || themeMap.get(p.defaultTheme)
        || (p.themes && p.themes[0])
        || firstTheme;
      const pairKey = `${t.id}::${s.id}`;
      seenShapes.add(s.id);
      seenPairs.add(pairKey);
      out.push({
        id: s.id,
        packId: p.id,
        label: s.presetLabel || s.name || s.id,
        theme: t.id,
        shape: s.id,
        icon: s.icon || p.icon || '✨',
        accent: t.colors?.accent || '#57D6C4',
        shapeName: s.name || s.id,
      });
    }
  }

  return out;
}

function extractHex(val, fallback) {
  const m = /#[0-9a-fA-F]{6}/.exec(String(val || ''));
  if (m) return m[0].toUpperCase();
  const m3 = /#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])\b/.exec(String(val || ''));
  if (m3) return `#${m3[1]}${m3[1]}${m3[2]}${m3[2]}${m3[3]}${m3[3]}`.toUpperCase();
  return fallback || '#57D6C4';
}

export function mountAppearanceEditor(container, opts = {}) {
  const {
    targetId = 'global',
    isGlobal = targetId === 'global',
    getPreviewIframe = () => null,
    onSaved = null,
    catalog = null,
    state = null,
  } = opts;

  let curCatalog = catalog;
  let curState = state;
  let draft = null;
  let saveTimer = null;
  let pendingSave = false;
  let syncStatus = 'synced';
  let destroyed = false;
  let boundIframe = null;
  const onIframeLoad = () => postPreview();

  const SYNC_LABELS = {
    synced: '● Auto-guardado en OBS',
    saving: '⏳ Guardando...',
    error: '⚠️ Error al guardar',
  };

  const setSyncBadge = (status) => {
    syncStatus = status;
    const badge = container.querySelector('[data-ae-sync-status]');
    if (!badge) return;
    badge.textContent = SYNC_LABELS[status] || SYNC_LABELS.synced;
    badge.style.color = status === 'error'
      ? 'var(--ui-danger)'
      : (status === 'saving' ? 'var(--ui-accent)' : 'var(--ui-success, #34d399)');
  };

  const attachIframeListener = () => {
    const iframe = typeof getPreviewIframe === 'function' ? getPreviewIframe() : getPreviewIframe;
    if (boundIframe === iframe) return;
    if (boundIframe) boundIframe.removeEventListener('load', onIframeLoad);
    boundIframe = iframe || null;
    if (boundIframe) boundIframe.addEventListener('load', onIframeLoad);
  };

  const findThemeColors = (themeId) => {
    for (const p of curCatalog?.packs || []) {
      const t = (p.themes || []).find((x) => x.id === themeId);
      if (t) return t.colors || {};
    }
    return {};
  };

  const getDefaultThemeId = () => {
    for (const p of curCatalog?.packs || []) {
      if ((p.themes || []).length) return p.themes[0].id;
    }
    return curState?.global?.theme || '';
  };

  const getDefaultShapeId = () => {
    for (const p of curCatalog?.packs || []) {
      if ((p.shapes || []).length) return p.shapes[0].id;
    }
    return curState?.global?.shape || '';
  };

  const findShapeMeta = (shapeId) => {
    for (const p of curCatalog?.packs || []) {
      const s = (p.shapes || []).find((x) => x.id === shapeId);
      if (s) return s;
    }
    return null;
  };

  const hydrateDraft = () => {
    const defT = getDefaultThemeId();
    const defS = getDefaultShapeId();
    const g = curState?.global || { theme: defT, shape: defS, overrides: {} };
    if (isGlobal) {
      draft = {
        inherit: false,
        theme: g.theme || defT,
        shape: g.shape || defS,
        overrides: { ...(g.overrides || {}) },
      };
      return;
    }
    const rawT = (curState?.targets || {})[targetId];
    const inherit = !rawT || rawT.inherit !== false;
    draft = {
      inherit,
      theme: (rawT && rawT.theme) || g.theme || defT,
      shape: (rawT && rawT.shape) || g.shape || defS,
      overrides: inherit ? { ...(g.overrides || {}) } : { ...((rawT && rawT.overrides) || {}) },
    };
  };

  const postPreview = () => {
    attachIframeListener();
    const iframe = boundIframe || (typeof getPreviewIframe === 'function' ? getPreviewIframe() : getPreviewIframe);
    if (!iframe || !iframe.contentWindow || !draft) return;
    const g = curState?.global || {};
    const payload = draft.inherit && !isGlobal
      ? { type: 'oss:preview', target: targetId, theme: g.theme, shape: g.shape, overrides: g.overrides || {} }
      : { type: 'oss:preview', target: targetId, theme: draft.theme, shape: draft.shape, overrides: draft.overrides || {} };
    try {
      iframe.contentWindow.postMessage(payload, window.location.origin);
    } catch (_) {}
  };

  const persistDraftNow = async (snapshot) => {
    const snap = snapshot || (draft ? {
      inherit: draft.inherit,
      theme: draft.theme,
      shape: draft.shape,
      overrides: { ...(draft.overrides || {}) },
    } : null);
    if (!snap) return;
    pendingSave = false;
    try {
      let res;
      if (isGlobal) {
        res = await DesignAPI.saveGlobal({
          theme: snap.theme,
          shape: snap.shape,
          overrides: snap.overrides,
          replaceOverrides: true,
        });
      } else {
        res = await DesignAPI.saveTarget(targetId, {
          inherit: snap.inherit,
          theme: snap.theme,
          shape: snap.shape,
          overrides: snap.overrides,
          replaceOverrides: true,
        });
      }
      if (res?.state) curState = res.state;
      if (!destroyed) setSyncBadge('synced');
      if (typeof onSaved === 'function') onSaved(res, draft);
    } catch (err) {
      if (!destroyed) {
        setSyncBadge('error');
        showToast(`Error guardando apariencia: ${err.message}`, 'error');
      }
    }
  };

  const schedulePersist = (delay = 220) => {
    pendingSave = true;
    setSyncBadge('saving');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (destroyed || !draft) return;
      persistDraftNow();
    }, delay);
  };

  const render = () => {
    if (destroyed || !curCatalog || !draft) return;
    const g = curState?.global || {};
    const defT = getDefaultThemeId();
    const defS = getDefaultShapeId();
    const activeThemeId = (draft.inherit && !isGlobal) ? (g.theme || defT) : (draft.theme || defT);
    const activeShapeId = (draft.inherit && !isGlobal) ? (g.shape || defS) : (draft.shape || defS);
    const themeColors = findThemeColors(activeThemeId);
    const shapeMeta = findShapeMeta(activeShapeId);
    const ov = draft.overrides || {};

    const fields = [...COLOR_FIELDS];
    if (isGlobal || targetId.startsWith('scene:')) {
      fields.push({ key: 'bg', label: 'Color Base del Tema (Presets/Detalles)', tokenKey: 'bg', fb: '#0F1419' });
    }

    const themeOptGroups = (curCatalog.packs || [])
      .filter((p) => (p.themes || []).length > 0)
      .map((p) => `
      <optgroup label="${esc(p.icon || '')} ${esc(p.name)}">
        ${(p.themes || []).map((t) => `<option value="${esc(t.id)}"${t.id === activeThemeId ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}
      </optgroup>
    `).join('');

    const shapeOptGroups = (curCatalog.packs || [])
      .filter((p) => (p.shapes || []).length > 0)
      .map((p) => `
      <optgroup label="${esc(p.icon || '')} ${esc(p.name)}">
        ${(p.shapes || []).map((s) => `<option value="${esc(s.id)}"${s.id === activeShapeId ? ' selected' : ''}>${esc(s.icon || '')} ${esc(s.name)}</option>`).join('')}
      </optgroup>
    `).join('');

    const presets = buildStylePresets(curCatalog);
    const presetsByPack = new Map();
    for (const pr of presets) {
      const pid = pr.packId || 'other';
      if (!presetsByPack.has(pid)) presetsByPack.set(pid, []);
      presetsByPack.get(pid).push(pr);
    }
    const presetOptGroups = (curCatalog.packs || [])
      .map((p) => {
        const list = presetsByPack.get(p.id) || [];
        if (!list.length) return '';
        return `
          <optgroup label="${esc(p.icon || '')} ${esc(p.name)}">
            ${list.map((pr) => {
              const val = `${pr.theme}::${pr.shape}`;
              const isExact = activeThemeId === pr.theme && activeShapeId === pr.shape;
              return `<option value="${esc(val)}" data-preset-id="${esc(pr.id)}" data-preset-shape="${esc(pr.shape)}"${isExact ? ' selected' : ''}>${esc(pr.icon)} ${esc(pr.label)}</option>`;
            }).join('')}
          </optgroup>
        `;
      }).join('');

    const fontOpts = (curCatalog.fonts || []).map((f) => ({ value: f.value, label: f.label }));
    const swatches = ['accent', 'accent2', 'border', 'surface', 'text']
      .map((k) => extractHex(themeColors[k], ''))
      .filter((h, i, arr) => h && arr.indexOf(h) === i);

    const opVal = ov.opacity ?? 92;
    const bwVal = ov.borderWidth ?? parseFloat(shapeMeta?.tokens?.borderWidth || '1.5');
    const bsVal = ov.borderStyle ?? '';
    const themeHasGlow = Boolean(themeColors.glow && themeColors.glow !== 'none' && !themeColors.glow.startsWith('0 0 0'));
    const glowVal = ov.glowIntensity ?? (themeHasGlow ? 35 : 0);
    const fsVal = ov.fontScale ?? 1;
    const fdVal = ov.fontDisplay ?? '';
    const fbVal = ov.fontBody ?? '';
    const disabledAttr = (!isGlobal && draft.inherit) ? 'disabled' : '';

    container.innerHTML = `
      <div class="oss-card">
        ${!isGlobal ? `
          <div class="oss-ae-modebar">
            <div class="oss-segmented" role="group" aria-label="Modo de herencia">
              <button type="button" data-action="inherit-true" class="${draft.inherit ? 'is-active' : ''}">🌐 Seguir Global</button>
              <button type="button" data-action="inherit-false" class="${!draft.inherit ? 'is-active' : ''}">🎯 Personalizar este elemento</button>
            </div>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
              <span class="oss-badge" data-ae-sync-status>${esc(SYNC_LABELS[syncStatus] || SYNC_LABELS.synced)}</span>
              <button type="button" class="oss-btn oss-btn-sm" data-action="reset-all">↺ Restaurar a Global</button>
            </div>
          </div>
          ${draft.inherit ? `<div style="font-size:12px;color:var(--ui-text-dim);margin-bottom:12px;">Este elemento sigue el estilo global (<b style="color:var(--ui-accent);">${esc(activeThemeId)}</b> · <b>${esc(shapeMeta?.name || activeShapeId)}</b>). Elige un estilo rápido o pulsa <b>Personalizar</b>.</div>` : ''}
        ` : `
          <div class="oss-card-title" style="flex-wrap:wrap;gap:8px;">
            <span>🎛️ Forma × Paleta × Ajustes</span>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
              <span class="oss-badge" data-ae-sync-status>${esc(SYNC_LABELS[syncStatus] || SYNC_LABELS.synced)}</span>
              <button type="button" class="oss-btn oss-btn-sm" data-action="reset-overrides">↺ Limpiar Overrides</button>
            </div>
          </div>
        `}

        ${presets.length ? `
          <div class="oss-field" style="margin-bottom:12px;">
            <label class="oss-label" for="ae-${esc(targetId)}-preset">✨ Estilo Completo Rápido (cambia Paleta + Forma a la vez)</label>
            <select id="ae-${esc(targetId)}-preset" class="oss-select" data-style-preset-select>
              <option value="">— Elegir combinación de Pack (o mezclar abajo manualmente) —</option>
              ${presetOptGroups}
            </select>
          </div>
        ` : ''}

        <div class="oss-grid-2">
          <div class="oss-field">
            <label class="oss-label" for="ae-${esc(targetId)}-theme">🎨 Paleta de Colores (Tema)</label>
            <select id="ae-${esc(targetId)}-theme" class="oss-select" data-base="theme" ${disabledAttr}>
              ${themeOptGroups}
            </select>
          </div>
          <div class="oss-field">
            <label class="oss-label" for="ae-${esc(targetId)}-shape">📐 Forma Física (Marcos y Adornos)</label>
            <select id="ae-${esc(targetId)}-shape" class="oss-select" data-base="shape" ${disabledAttr}>
              ${shapeOptGroups}
              <option value="original"${activeShapeId === 'original' ? ' selected' : ''}>— Sin decoracion especial —</option>
            </select>
          </div>
        </div>
        ${shapeMeta?.description ? `<div style="font-size:11px;color:var(--ui-text-dim);margin-top:6px;">ℹ️ ${esc(shapeMeta.description)}</div>` : ''}

        ${swatches.length ? `
          <div class="oss-swatches">
            <span style="font-size:11px;color:var(--ui-text-dim);">Muestras del tema:</span>
            ${swatches.map((hex) => `<button type="button" class="oss-swatch-btn" style="background:${esc(hex)};" title="Color ${esc(hex)}" data-swatch="${esc(hex)}"></button>`).join('')}
          </div>
        ` : ''}

        <div class="oss-color-grid">
          ${fields.map((f) => {
            const raw = ov[f.key];
            const edited = raw !== undefined && raw !== null && raw !== '';
            const hex = edited ? extractHex(raw, f.fb) : extractHex(themeColors[f.tokenKey], f.fb);
            return `
              <div class="oss-color-card ${edited ? 'is-edited' : ''}" data-color-card="${esc(f.key)}">
                <div class="oss-label">
                  <span>${esc(f.label)}</span>
                  <button type="button" class="oss-btn oss-btn-sm" style="padding:2px 6px;" data-reset-key="${esc(f.key)}" ${(!edited || disabledAttr) ? 'disabled' : ''} title="Restaurar al tema">↺</button>
                </div>
                <div class="oss-color-row">
                  <input type="color" value="${esc(hex)}" data-ov-color="${esc(f.key)}" ${disabledAttr}>
                  <input type="text" value="${esc(edited ? raw : hex)}" maxlength="7" data-ov-hex="${esc(f.key)}" ${disabledAttr}>
                </div>
              </div>
            `;
          }).join('')}
        </div>

        <div class="oss-grid-2" style="margin-top:10px;">
          <div class="oss-field">
            <label class="oss-label"><span>Opacidad Fondo</span><span data-lbl="opacity">${opVal}%</span></label>
            <input type="range" min="0" max="100" value="${opVal}" data-ov-range="opacity" ${disabledAttr}>
          </div>
          <div class="oss-field">
            <label class="oss-label"><span>Grosor de Borde</span><span data-lbl="borderWidth">${bwVal}px</span></label>
            <input type="range" min="0" max="8" step="0.5" value="${bwVal}" data-ov-range="borderWidth" ${disabledAttr}>
          </div>
          <div class="oss-field">
            <label class="oss-label"><span>Brillo / Glow</span><span data-lbl="glowIntensity">${glowVal}%</span></label>
            <input type="range" min="0" max="100" value="${glowVal}" data-ov-range="glowIntensity" ${disabledAttr}>
          </div>
          <div class="oss-field">
            <label class="oss-label"><span>Escala Tipográfica</span><span data-lbl="fontScale">${fsVal}×</span></label>
            <input type="range" min="0.75" max="1.5" step="0.05" value="${fsVal}" data-ov-range="fontScale" ${disabledAttr}>
          </div>
        </div>

        <div class="oss-grid-3" style="margin-top:12px;">
          <div class="oss-field">
            <label class="oss-label">Trazo de Borde</label>
            <select class="oss-select" data-ov-select="borderStyle" ${disabledAttr}>
              <option value=""${bsVal === '' ? ' selected' : ''}>— De la Forma —</option>
              <option value="solid"${bsVal === 'solid' ? ' selected' : ''}>Sólido</option>
              <option value="dashed"${bsVal === 'dashed' ? ' selected' : ''}>Guiones (Dashed)</option>
              <option value="dotted"${bsVal === 'dotted' ? ' selected' : ''}>Puntos (Dotted)</option>
              <option value="double"${bsVal === 'double' ? ' selected' : ''}>Doble</option>
              <option value="none"${bsVal === 'none' ? ' selected' : ''}>Sin borde (None)</option>
            </select>
          </div>
          <div class="oss-field">
            <label class="oss-label">Fuente Títulos</label>
            <select class="oss-select" data-ov-select="fontDisplay" ${disabledAttr}>
              ${fontOpts.map((fo) => `<option value="${esc(fo.value)}"${fo.value === fdVal ? ' selected' : ''}>${esc(fo.label)}</option>`).join('')}
            </select>
          </div>
          <div class="oss-field">
            <label class="oss-label">Fuente Texto</label>
            <select class="oss-select" data-ov-select="fontBody" ${disabledAttr}>
              ${fontOpts.map((fo) => `<option value="${esc(fo.value)}"${fo.value === fbVal ? ' selected' : ''}>${esc(fo.label)}</option>`).join('')}
            </select>
          </div>
        </div>
      </div>
    `;

    // Bind events SIN destruir el nodo al cambiar sliders/pickers
    const presetSel = container.querySelector('[data-style-preset-select]');
    if (presetSel) {
      presetSel.addEventListener('change', () => {
        const val = presetSel.value;
        if (!val || !val.includes('::')) return;
        const [theme, shape] = val.split('::');
        if (!isGlobal && draft.inherit) {
          draft.inherit = false;
        }
        draft.theme = theme;
        draft.shape = shape;
        draft.overrides = {};
        const label = presetSel.options[presetSel.selectedIndex]?.textContent?.trim() || shape;
        render();
        postPreview();
        schedulePersist(40);
        showToast(`✨ Estilo aplicado: ${label}`);
      });
    }

    container.querySelectorAll('[data-action]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const act = btn.dataset.action;
        if (act === 'inherit-true') {
          draft.inherit = true;
          draft.overrides = { ...(curState?.global?.overrides || {}) };
          render();
          postPreview();
          schedulePersist(40);
        } else if (act === 'inherit-false') {
          draft.inherit = false;
          const curG = curState?.global || {};
          const rawT = (curState?.targets || {})[targetId];
          draft.theme = (rawT && rawT.theme) || curG.theme || getDefaultThemeId();
          draft.shape = (rawT && rawT.shape) || curG.shape || getDefaultShapeId();
          draft.overrides = (rawT && rawT.overrides && Object.keys(rawT.overrides).length)
            ? { ...rawT.overrides }
            : { ...(curG.overrides || {}) };
          render();
          postPreview();
          schedulePersist(40);
        } else if (act === 'reset-all') {
          const res = await DesignAPI.resetTarget(targetId);
          curState = res.state;
          hydrateDraft();
          render();
          postPreview();
          if (typeof onSaved === 'function') onSaved(res, draft);
          showToast('↺ Restaurado al estilo global');
        } else if (act === 'reset-overrides') {
          draft.overrides = {};
          render();
          postPreview();
          schedulePersist(40);
          showToast('↺ Colores y bordes restaurados al Tema');
        }
      });
    });

    container.querySelectorAll('[data-swatch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!isGlobal && draft.inherit) return;
        const val = String(btn.dataset.swatch || '').toUpperCase();
        if (!val) return;
        draft.overrides.accent = val;
        const card = container.querySelector('[data-color-card="accent"]');
        if (card) {
          card.classList.add('is-edited');
          const cp = card.querySelector('[data-ov-color="accent"]');
          if (cp) cp.value = val;
          const txt = card.querySelector('[data-ov-hex="accent"]');
          if (txt) txt.value = val;
          const rst = card.querySelector('[data-reset-key="accent"]');
          if (rst) rst.disabled = false;
        }
        postPreview();
        schedulePersist(150);
      });
    });

    container.querySelectorAll('[data-base]').forEach((sel) => {
      sel.addEventListener('change', () => {
        draft[sel.dataset.base] = sel.value;
        postPreview();
        schedulePersist(50);
        render();
      });
    });

    container.querySelectorAll('[data-ov-color]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const key = inp.dataset.ovColor;
        const val = inp.value.toUpperCase();
        draft.overrides[key] = val;
        const card = inp.closest('[data-color-card]');
        if (card) {
          card.classList.add('is-edited');
          const txt = card.querySelector(`[data-ov-hex="${key}"]`);
          if (txt) txt.value = val;
          const rst = card.querySelector(`[data-reset-key="${key}"]`);
          if (rst) rst.disabled = false;
        }
        postPreview();
        schedulePersist(200);
      });
    });

    container.querySelectorAll('[data-ov-hex]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const key = inp.dataset.ovHex;
        const val = inp.value.trim();
        if (/^#[0-9a-fA-F]{6}$/.test(val)) {
          draft.overrides[key] = val.toUpperCase();
          const card = inp.closest('[data-color-card]');
          const cp = card?.querySelector(`[data-ov-color="${key}"]`);
          if (cp) cp.value = val.toUpperCase();
          if (card) card.classList.add('is-edited');
          const rst = card?.querySelector(`[data-reset-key="${key}"]`);
          if (rst) rst.disabled = false;
          postPreview();
          schedulePersist(220);
        }
      });
    });

    container.querySelectorAll('[data-reset-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        delete draft.overrides[btn.dataset.resetKey];
        postPreview();
        schedulePersist(50);
        render();
      });
    });

    container.querySelectorAll('[data-ov-range]').forEach((rng) => {
      rng.addEventListener('input', () => {
        const key = rng.dataset.ovRange;
        draft.overrides[key] = Number(rng.value);
        const lbl = container.querySelector(`[data-lbl="${key}"]`);
        if (lbl) {
          const unit = key === 'borderWidth' ? 'px' : (key === 'fontScale' ? '×' : '%');
          lbl.textContent = `${rng.value}${unit}`;
        }
        postPreview();
        schedulePersist(180);
      });
    });

    container.querySelectorAll('[data-ov-select]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const key = sel.dataset.ovSelect;
        if (sel.value === '') delete draft.overrides[key];
        else draft.overrides[key] = sel.value;
        postPreview();
        schedulePersist(50);
      });
    });
    setSyncBadge(syncStatus);
  };

  const initSyncOrAsync = () => {
    if (curCatalog && curState) {
      hydrateDraft();
      render();
      postPreview();
      if (targetId.startsWith('alert:')) {
        requestAnimationFrame(() => postPreview());
      }
      return;
    }
    (async () => {
      if (!curCatalog) curCatalog = await DesignAPI.getCatalog();
      if (!curState) {
        const stRes = await DesignAPI.getState();
        curState = stRes.state || stRes;
      }
      if (destroyed) return;
      hydrateDraft();
      render();
      postPreview();
      if (targetId.startsWith('alert:')) {
        requestAnimationFrame(() => postPreview());
      }
    })();
  };
  initSyncOrAsync();

  return {
    destroy() {
      if (pendingSave && draft) {
        persistDraftNow({
          inherit: draft.inherit,
          theme: draft.theme,
          shape: draft.shape,
          overrides: { ...(draft.overrides || {}) },
        });
      }
      destroyed = true;
      clearTimeout(saveTimer);
      if (boundIframe) {
        boundIframe.removeEventListener('load', onIframeLoad);
        boundIframe = null;
      }
    },
    refresh(nextState, nextCatalog) {
      if (nextCatalog) curCatalog = nextCatalog;
      if (nextState) curState = nextState;
      hydrateDraft();
      render();
      postPreview();
    },
    getDraft() {
      const g = curState?.global || {};
      const defT = getDefaultThemeId();
      const defS = getDefaultShapeId();
      if (draft?.inherit && !isGlobal) {
        return {
          theme: g.theme || defT,
          shape: g.shape || defS,
          overrides: { ...(g.overrides || {}) },
        };
      }
      return {
        theme: draft?.theme || defT,
        shape: draft?.shape || defS,
        overrides: { ...(draft?.overrides || {}) },
      };
    },
    getActiveColors() {
      const g = curState?.global || {};
      const defT = getDefaultThemeId();
      const activeThemeId = (draft?.inherit && !isGlobal) ? (g.theme || defT) : (draft?.theme || defT);
      const themeColors = findThemeColors(activeThemeId);
      const ov = (draft?.inherit && !isGlobal) ? (g.overrides || {}) : (draft?.overrides || {});
      return {
        bg: extractHex(ov.bg ?? themeColors.bg, '#0B0F14'),
        surface: extractHex(ov.surface ?? themeColors.surface, '#151E29'),
        border: extractHex(ov.border ?? themeColors.border, '#57D6C4'),
        accent: extractHex(ov.accent ?? themeColors.accent, '#57D6C4'),
        accent2: extractHex(ov.accent2 ?? themeColors.accent2, '#FF783F'),
        text: extractHex(ov.text ?? themeColors.text, '#F1F5F9'),
        textMuted: extractHex(ov.textMuted ?? themeColors.textMuted, '#94A3B8'),
      };
    },
    syncPreview: postPreview,
  };
}
