/**
 * OPEN STREAM SUITE v5 — Editor Reutilizable de Fondo / Backdrop (Global y por Escena)
 */
import { DesignAPI, esc, showToast } from './api-client.js';
import { openMediaPicker } from './media-picker.js';

const MODE_OPTIONS = [
  { id: 'none', icon: '🫥', label: 'Transparente OBS' },
  { id: 'preset', icon: '✨', label: 'Estudio Preset' },
  { id: 'solid', icon: '🎨', label: 'Color Sólido' },
  { id: 'gradient', icon: '🌈', label: 'Degradado' },
  { id: 'image', icon: '🖼️', label: 'Imagen' },
  { id: 'video', icon: '🎬', label: 'Vídeo Bucle' },
];

export function describeBackdrop(bd, fallbackGlobal = null) {
  const isInherited = !bd || bd.inherit === true;
  const eff = isInherited ? (fallbackGlobal || { mode: 'none' }) : bd;
  const m = eff?.mode || 'none';
  const badge = m === 'none'
    ? '🫥 Transparente'
    : (m === 'preset' ? `✨ ${eff.preset || 'studio_slate'}`
      : (m === 'solid' ? `🎨 ${eff.color || '#0B0E14'}`
        : (m === 'gradient' ? '🌈 Degradado'
          : (m === 'image' ? '🖼️ Imagen' : '🎬 Vídeo'))));
  return isInherited && fallbackGlobal ? `🌐 Global (${badge})` : badge;
}

export function mountBackdropEditor(container, opts = {}) {
  if (!container) return { destroy() {}, getDraft: () => ({}) };
  const {
    targetId = 'global',
    isGlobal = targetId === 'global',
    getPreviewIframe = () => null,
    catalog = {},
    state = {},
    onSaved = null,
    onPreviewChanged = null,
  } = opts;

  let destroyed = false;
  let curState = state;
  let saveTimer = null;
  let pendingSave = false;
  let syncStatus = 'synced';
  let boundIframe = null;
  const presets = (catalog.backdrops || []).filter((b) => b.id !== 'none');
  const defaultPresetId = presets[0]?.id || 'studio_slate';

  const SYNC_LABELS = {
    synced: '● Auto-guardado en OBS',
    saving: '⏳ Guardando en OBS...',
    error: '⚠️ Error al guardar',
  };

  const setSyncBadge = (status) => {
    syncStatus = status;
    const badge = container.querySelector('[data-bd-sync-status]');
    if (!badge) return;
    badge.textContent = SYNC_LABELS[status] || SYNC_LABELS.synced;
    badge.style.color = status === 'error'
      ? 'var(--ui-danger)'
      : (status === 'saving' ? 'var(--ui-accent)' : 'var(--ui-success, #34d399)');
  };

  const normalizeBd = (raw, allowInherit = false) => {
    const src = raw && typeof raw === 'object' ? raw : {};
    if (allowInherit && (src.inherit === true || Object.keys(src).length === 0)) {
      return {
        inherit: true,
        mode: 'none',
        preset: defaultPresetId,
        color: '#0B0E14',
        gradient: { type: 'linear', angle: 135, from: '#0F172A', to: '#1E1B4B' },
        url: '',
        opacity: 100,
        blur: 0,
        dimmer: 0,
        fit: 'cover',
      };
    }
    const g = src.gradient && typeof src.gradient === 'object' ? src.gradient : {};
    return {
      inherit: false,
      mode: src.mode || 'none',
      preset: src.preset || defaultPresetId,
      color: src.color || '#0B0E14',
      gradient: {
        type: g.type === 'radial' ? 'radial' : 'linear',
        angle: Number.isFinite(Number(g.angle)) ? Number(g.angle) : 135,
        from: g.from || '#0F172A',
        to: g.to || '#1E1B4B',
      },
      url: src.url || '',
      opacity: Number.isFinite(Number(src.opacity)) ? Number(src.opacity) : 100,
      blur: Number.isFinite(Number(src.blur)) ? Number(src.blur) : 0,
      dimmer: Number.isFinite(Number(src.dimmer)) ? Number(src.dimmer) : 0,
      fit: src.fit === 'contain' ? 'contain' : 'cover',
    };
  };

  let draft = isGlobal
    ? normalizeBd(curState?.global?.backdrop, false)
    : normalizeBd((curState?.targets || {})[targetId]?.backdrop, true);

  const getIframe = () => (typeof getPreviewIframe === 'function' ? getPreviewIframe() : getPreviewIframe);

  const buildPayload = () => {
    if (!isGlobal && draft.inherit) return { inherit: true };
    const out = {
      mode: draft.mode,
      opacity: Number(draft.opacity ?? 100),
      blur: Number(draft.blur ?? 0),
      dimmer: Number(draft.dimmer ?? 0),
      fit: draft.fit || 'cover',
    };
    if (draft.mode === 'solid') out.color = draft.color;
    else if (draft.mode === 'preset') out.preset = draft.preset;
    else if (draft.mode === 'gradient') out.gradient = { ...draft.gradient };
    else if (draft.mode === 'image' || draft.mode === 'video') out.url = draft.url;
    return out;
  };

  const sendPreview = () => {
    const iframe = getIframe();
    if (iframe && iframe !== boundIframe) {
      if (boundIframe) boundIframe.removeEventListener('load', onIframeLoad);
      boundIframe = iframe;
      boundIframe.addEventListener('load', onIframeLoad);
    }
    const bd = buildPayload();
    const effBd = bd.inherit ? (curState?.global?.backdrop || { mode: 'none' }) : bd;
    if (typeof onPreviewChanged === 'function') onPreviewChanged(effBd, bd);
    if (!iframe || !iframe.contentWindow) return;
    try {
      iframe.contentWindow.postMessage({
        type: 'oss:preview',
        target: targetId,
        backdrop: effBd,
      }, window.location.origin);
    } catch (_) {}
  };

  function onIframeLoad() {
    sendPreview();
  }

  const persistPayload = async (toastMsg = null) => {
    clearTimeout(saveTimer);
    saveTimer = null;
    pendingSave = false;
    const backdrop = buildPayload();
    if (!destroyed) setSyncBadge('saving');
    try {
      const res = isGlobal
        ? await DesignAPI.saveGlobal({ backdrop })
        : await DesignAPI.saveTarget(targetId, { backdrop });
      if (res?.state) curState = res.state;
      if (!destroyed) {
        setSyncBadge('synced');
        const descBadge = container.querySelector('[data-bd-desc]');
        if (descBadge) descBadge.textContent = describeBackdrop(buildPayload(), curState?.global?.backdrop);
        sendPreview();
      }
      if (typeof onSaved === 'function') onSaved(res);
      if (toastMsg && !destroyed) showToast(toastMsg);
    } catch (err) {
      if (!destroyed) {
        setSyncBadge('error');
        showToast(err.message, 'error');
      }
    }
  };

  const schedulePersist = (delay = 220) => {
    pendingSave = true;
    setSyncBadge('saving');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (!destroyed) persistPayload(null);
    }, delay);
  };

  const render = () => {
    if (destroyed) return;
    const isInherited = !isGlobal && draft.inherit;
    const mode = draft.mode || 'none';
    const gDesc = describeBackdrop(curState?.global?.backdrop);
    const customSceneKeys = isGlobal
      ? Object.entries(curState?.targets || {})
        .filter(([k, v]) => k.startsWith('scene:') && v && v.backdrop && !v.backdrop.inherit)
        .map(([k]) => k.slice(6))
      : [];

    container.innerHTML = `
      <div class="oss-card" style="display:flex;flex-direction:column;gap:12px;">
        <div class="oss-card-title" style="flex-wrap:wrap;gap:8px;">
          <span>🖼️ Fondo de Escena (Backdrop OBS)</span>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
            <span class="oss-badge" data-bd-sync-status>${esc(SYNC_LABELS[syncStatus] || SYNC_LABELS.synced)}</span>
            <span class="oss-badge" data-bd-desc>${esc(describeBackdrop(buildPayload(), curState?.global?.backdrop))}</span>
          </div>
        </div>

        <p style="font-size:12px;color:var(--ui-text-dim);margin:0;">
          En OBS las escenas son <b>transparentes</b> por defecto para ver tu juego o cámara debajo. Activa un fondo aquí si quieres imagen, vídeo, degradado o estudio — las cámaras con hueco automático seguirán dejando ver tu fuente limpia.
        </p>

        ${customSceneKeys.length > 0 ? `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 12px;border-radius:8px;border:1px solid var(--ui-accent);background:rgba(245,158,11,0.12);font-size:12px;">
            <span>⚠️ <b>${customSceneKeys.length} escena(s)</b> tienen fondo propio y no heredan este Global (<code>${esc(customSceneKeys.join(', '))}</code>).</span>
            <button type="button" class="oss-btn oss-btn-sm" data-bd-apply-all>↺ Aplicar este Fondo Global a todas las escenas</button>
          </div>
        ` : ''}

        ${!isGlobal ? `
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <button type="button" class="oss-btn oss-btn-sm ${isInherited ? 'oss-btn-primary' : ''}" data-bd-scope="inherit">
              🌐 Usar Global (${esc(gDesc)})
            </button>
            <button type="button" class="oss-btn oss-btn-sm ${!isInherited ? 'oss-btn-primary' : ''}" data-bd-scope="custom">
              🎯 Fondo propio aquí
            </button>
            <button type="button" class="oss-btn oss-btn-sm" data-bd-force-none title="Útil para escenas de juego o pantalla compartida aunque el Global tenga fondo">
              🫥 Forzar transparente solo aquí
            </button>
          </div>
        ` : ''}

        ${isInherited ? `
          <div style="padding:10px 12px;border-radius:8px;border:1px dashed var(--ui-border);font-size:12px;color:var(--ui-text-dim);">
            Esta escena hereda automáticamente el <b>Fondo Global</b> (${esc(gDesc)}). Pulsa <b>Fondo propio aquí</b> o <b>Forzar transparente</b> si quieres diferenciarla.
          </div>
        ` : `
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(115px,1fr));gap:6px;">
            ${MODE_OPTIONS.map((opt) => `
              <button type="button" class="oss-btn oss-btn-sm ${mode === opt.id ? 'oss-btn-primary' : ''}" data-bd-mode="${esc(opt.id)}">
                ${opt.icon} ${esc(opt.label)}
              </button>
            `).join('')}
          </div>

          ${mode === 'preset' ? `
            <div class="oss-field">
              <label class="oss-label">Preset de Estudio (reacciona a tu paleta de colores)</label>
              <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;">
                ${presets.map((p) => `
                  <button type="button" class="oss-btn oss-btn-sm oss-bd-preset-btn ${draft.preset === p.id ? 'oss-btn-primary' : ''}" data-bd-preset="${esc(p.id)}" title="${esc(p.description || p.name)}">
                    <span class="oss-bd-swatch oss-backdrop-preset-${esc(p.id)}" aria-hidden="true"></span>
                    <span>${esc(p.icon || '✨')} ${esc(p.name)}</span>
                  </button>
                `).join('')}
              </div>
            </div>
          ` : ''}

          ${mode === 'solid' ? `
            <div class="oss-field">
              <label class="oss-label">Color de Fondo Sólido</label>
              <div style="display:flex;gap:8px;align-items:center;">
                <input type="color" class="oss-input" style="width:64px;height:36px;padding:3px;" data-bd-color value="${esc(draft.color || '#0B0E14')}">
                <input type="text" class="oss-input oss-input-sm" data-bd-color-txt value="${esc(draft.color || '#0B0E14')}" style="width:120px;">
              </div>
            </div>
          ` : ''}

          ${mode === 'gradient' ? `
            <div class="oss-grid-2">
              <div class="oss-field">
                <label class="oss-label">Color Inicial</label>
                <input type="color" class="oss-input" style="height:36px;padding:3px;" data-bd-gfrom value="${esc(draft.gradient.from)}">
              </div>
              <div class="oss-field">
                <label class="oss-label">Color Final</label>
                <input type="color" class="oss-input" style="height:36px;padding:3px;" data-bd-gto value="${esc(draft.gradient.to)}">
              </div>
              <div class="oss-field">
                <label class="oss-label">Tipo</label>
                <select class="oss-select oss-select-sm" data-bd-gtype>
                  <option value="linear"${draft.gradient.type === 'linear' ? ' selected' : ''}>Lineal (en ángulo)</option>
                  <option value="radial"${draft.gradient.type === 'radial' ? ' selected' : ''}>Radial (desde el centro)</option>
                </select>
              </div>
              <div class="oss-field">
                <label class="oss-label">Ángulo (<span id="oss-bd-ang-val">${esc(draft.gradient.angle)}</span>°)</label>
                <input type="range" min="0" max="360" step="5" data-bd-gangle value="${esc(draft.gradient.angle)}"${draft.gradient.type === 'radial' ? ' disabled' : ''}>
              </div>
            </div>
          ` : ''}

          ${mode === 'image' || mode === 'video' ? `
            <div class="oss-field">
              <label class="oss-label">${mode === 'video' ? 'Archivo de Vídeo Bucle (.mp4 / .webm)' : 'Imagen o GIF de Fondo'}</label>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <input type="text" class="oss-input oss-input-sm" style="flex:1;min-width:180px;" data-bd-url value="${esc(draft.url || '')}" placeholder="/media/images/...">
                <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" data-bd-pick>📁 Biblioteca / Subir</button>
              </div>
            </div>
            <div class="oss-field">
              <label class="oss-label">Encaje</label>
              <select class="oss-select oss-select-sm" data-bd-fit>
                <option value="cover"${draft.fit === 'cover' ? ' selected' : ''}>Rellenar pantalla (Cover)</option>
                <option value="contain"${draft.fit === 'contain' ? ' selected' : ''}>Ajustar completo (Contain)</option>
              </select>
            </div>
          ` : ''}

          ${mode !== 'none' ? `
            <div class="oss-grid-2" style="gap:10px;">
              <div class="oss-field">
                <label class="oss-label">Opacidad (<span id="oss-bd-op-val">${esc(draft.opacity)}</span>%)</label>
                <input type="range" min="10" max="100" step="5" data-bd-opacity value="${esc(draft.opacity)}">
              </div>
              <div class="oss-field">
                <label class="oss-label">Desenfoque / Blur (<span id="oss-bd-bl-val">${esc(draft.blur)}</span>px)</label>
                <input type="range" min="0" max="30" step="1" data-bd-blur value="${esc(draft.blur)}">
              </div>
              <div class="oss-field" style="grid-column:1/-1;">
                <label class="oss-label">Oscurecedor para contraste de textos (<span id="oss-bd-dm-val">${esc(draft.dimmer)}</span>%)</label>
                <input type="range" min="0" max="85" step="5" data-bd-dimmer value="${esc(draft.dimmer)}">
              </div>
            </div>
          ` : ''}
        `}

        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <span style="font-size:11px;color:var(--ui-text-dim);">Los cambios de fondo se guardan y envían en tiempo real a OBS.</span>
          <button type="button" class="oss-btn oss-btn-sm" data-bd-save>
            ✓ Sincronizar ahora con OBS
          </button>
        </div>
      </div>
    `;

    bindEvents();
    setSyncBadge(syncStatus);
  };

  const bindEvents = () => {
    container.querySelectorAll('[data-bd-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draft.inherit = btn.dataset.bdScope === 'inherit';
        sendPreview();
        render();
        schedulePersist(40);
      });
    });

    const forceNoneBtn = container.querySelector('[data-bd-force-none]');
    if (forceNoneBtn) {
      forceNoneBtn.addEventListener('click', async () => {
        draft.inherit = false;
        draft.mode = 'none';
        sendPreview();
        await persistPayload('🫥 Fondo transparente forzado en esta escena');
        render();
      });
    }

    container.querySelectorAll('[data-bd-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draft.inherit = false;
        draft.mode = btn.dataset.bdMode;
        sendPreview();
        render();
        schedulePersist(40);
      });
    });

    container.querySelectorAll('[data-bd-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draft.preset = btn.dataset.bdPreset;
        sendPreview();
        render();
        schedulePersist(40);
      });
    });

    const cInp = container.querySelector('[data-bd-color]');
    const cTxt = container.querySelector('[data-bd-color-txt]');
    if (cInp && cTxt) {
      cInp.addEventListener('input', () => {
        draft.color = cInp.value;
        cTxt.value = cInp.value;
        sendPreview();
        schedulePersist(200);
      });
      cTxt.addEventListener('input', () => {
        const val = cTxt.value.trim();
        if (/^#[0-9a-fA-F]{6}$/.test(val)) {
          draft.color = val.toUpperCase();
          cInp.value = draft.color;
          sendPreview();
          schedulePersist(240);
        }
      });
      cTxt.addEventListener('change', () => {
        draft.color = cTxt.value.trim() || '#0B0E14';
        if (/^#[0-9a-fA-F]{6}$/.test(draft.color)) cInp.value = draft.color;
        sendPreview();
        schedulePersist(60);
      });
    }

    const gFrom = container.querySelector('[data-bd-gfrom]');
    const gTo = container.querySelector('[data-bd-gto]');
    const gType = container.querySelector('[data-bd-gtype]');
    const gAng = container.querySelector('[data-bd-gangle]');
    if (gFrom) gFrom.addEventListener('input', () => { draft.gradient.from = gFrom.value; sendPreview(); schedulePersist(200); });
    if (gTo) gTo.addEventListener('input', () => { draft.gradient.to = gTo.value; sendPreview(); schedulePersist(200); });
    if (gType) gType.addEventListener('change', () => { draft.gradient.type = gType.value; sendPreview(); render(); schedulePersist(40); });
    if (gAng) gAng.addEventListener('input', () => {
      draft.gradient.angle = Number(gAng.value);
      const lbl = container.querySelector('#oss-bd-ang-val');
      if (lbl) lbl.textContent = String(draft.gradient.angle);
      sendPreview();
      schedulePersist(180);
    });

    const uInp = container.querySelector('[data-bd-url]');
    const pickBtn = container.querySelector('[data-bd-pick]');
    const fitSel = container.querySelector('[data-bd-fit]');
    if (uInp) uInp.addEventListener('input', () => { draft.url = uInp.value.trim(); sendPreview(); schedulePersist(320); });
    if (fitSel) fitSel.addEventListener('change', () => { draft.fit = fitSel.value; sendPreview(); schedulePersist(40); });
    if (pickBtn) {
      pickBtn.addEventListener('click', () => {
        openMediaPicker({
          filter: draft.mode === 'video' ? 'video' : 'image',
          title: draft.mode === 'video' ? 'Elegir o subir vídeo de fondo' : 'Elegir o subir imagen de fondo',
          onSelect: ({ url, kind }) => {
            draft.inherit = false;
            if (kind === 'video') draft.mode = 'video';
            else if (kind === 'image') draft.mode = 'image';
            draft.url = url;
            sendPreview();
            render();
            schedulePersist(40);
          },
        });
      });
    }

    const opInp = container.querySelector('[data-bd-opacity]');
    const blInp = container.querySelector('[data-bd-blur]');
    const dmInp = container.querySelector('[data-bd-dimmer]');
    if (opInp) opInp.addEventListener('input', () => {
      draft.opacity = Number(opInp.value);
      const v = container.querySelector('#oss-bd-op-val');
      if (v) v.textContent = String(draft.opacity);
      sendPreview();
      schedulePersist(180);
    });
    if (blInp) blInp.addEventListener('input', () => {
      draft.blur = Number(blInp.value);
      const v = container.querySelector('#oss-bd-bl-val');
      if (v) v.textContent = String(draft.blur);
      sendPreview();
      schedulePersist(180);
    });
    if (dmInp) dmInp.addEventListener('input', () => {
      draft.dimmer = Number(dmInp.value);
      const v = container.querySelector('#oss-bd-dm-val');
      if (v) v.textContent = String(draft.dimmer);
      sendPreview();
      schedulePersist(180);
    });

    const saveBtn = container.querySelector('[data-bd-save]');
    if (saveBtn) {
      saveBtn.addEventListener('click', () => persistPayload(isGlobal ? '✓ Fondo Global aplicado en OBS' : '✓ Fondo de escena aplicado en OBS'));
    }

    const applyAllBtn = container.querySelector('[data-bd-apply-all]');
    if (applyAllBtn) {
      applyAllBtn.addEventListener('click', async () => {
        clearTimeout(saveTimer);
        saveTimer = null;
        pendingSave = false;
        const backdrop = buildPayload();
        setSyncBadge('saving');
        try {
          const res = await DesignAPI.saveGlobal({ backdrop, clearSceneBackdrops: true });
          if (res?.state) curState = res.state;
          if (!destroyed) {
            setSyncBadge('synced');
            render();
            sendPreview();
          }
          if (typeof onSaved === 'function') onSaved(res);
          showToast('↺ Fondo Global aplicado a todas las escenas en OBS');
        } catch (err) {
          if (!destroyed) {
            setSyncBadge('error');
            showToast(err.message, 'error');
          }
        }
      });
    }
  };

  render();

  return {
    destroy() {
      if (pendingSave) persistPayload(null);
      destroyed = true;
      clearTimeout(saveTimer);
      if (boundIframe) {
        boundIframe.removeEventListener('load', onIframeLoad);
        boundIframe = null;
      }
    },
    getDraft: () => buildPayload(),
    syncState(nextState) {
      if (!nextState) return;
      curState = nextState;
      draft = isGlobal
        ? normalizeBd(curState?.global?.backdrop, false)
        : normalizeBd((curState?.targets || {})[targetId]?.backdrop, true);
      render();
    },
  };
}
