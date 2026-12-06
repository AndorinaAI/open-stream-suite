/**
 * OPEN STREAM SUITE v5 — Selector Modal Reutilizable de Biblioteca de Medios
 */
import { apiGet, ensureLocalToken, esc, showToast } from './api-client.js';

export async function openMediaPicker({ filter = 'all', title = 'Seleccionar de Biblioteca Multimedia', onSelect }) {
  let files = [];
  const loadMedia = async () => {
    const res = await apiGet('/api/media');
    files = res.files || res.items || [];
  };
  try {
    await loadMedia();
  } catch (err) {
    showToast(`No se pudo cargar /api/media: ${err.message}`, 'error');
    return;
  }

  const acceptAttr = filter === 'video'
    ? 'video/*'
    : (filter === 'image' ? 'image/*' : (filter === 'audio' || filter === 'sound' ? 'audio/*' : 'image/*,video/*,audio/*'));

  const backdrop = document.createElement('div');
  backdrop.className = 'oss-ui oss-modal-backdrop';
  backdrop.innerHTML = `
    <div class="oss-modal" style="max-width: 820px;">
      <div class="oss-modal-header">
        <div style="display:flex;align-items:center;gap:10px;">
          <span style="font-size:18px;">📁</span>
          <strong style="font-size:15px;">${esc(title)}</strong>
        </div>
        <button type="button" class="oss-btn oss-btn-sm" data-close>✕ Cerrar</button>
      </div>
      <div class="oss-modal-body">
        <div style="display:flex;gap:10px;margin-bottom:14px;flex-wrap:wrap;align-items:center;">
          <input type="text" class="oss-input" style="flex:1;min-width:180px;" placeholder="Buscar archivo..." data-search>
          <select class="oss-select" style="width:170px;" data-filter>
            <option value="all"${filter === 'all' ? ' selected' : ''}>Todos los medios</option>
            <option value="image"${filter === 'image' ? ' selected' : ''}>Imágenes / GIF</option>
            <option value="video"${filter === 'video' ? ' selected' : ''}>Vídeos</option>
            <option value="audio"${filter === 'audio' || filter === 'sound' ? ' selected' : ''}>Audio</option>
          </select>
          <label class="oss-btn oss-btn-primary oss-btn-sm" style="cursor:pointer;">
            📤 Subir nuevo archivo
            <input type="file" accept="${esc(acceptAttr)}" data-upload hidden>
          </label>
        </div>
        <div class="oss-cards-grid" data-list></div>
      </div>
    </div>
  `;

  const close = () => backdrop.remove();
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop || e.target.closest('[data-close]')) close();
  });

  const searchInput = backdrop.querySelector('[data-search]');
  const filterSel = backdrop.querySelector('[data-filter]');
  const uploadInput = backdrop.querySelector('[data-upload]');
  const listEl = backdrop.querySelector('[data-list]');

  const normalizeType = (f) => {
    const t = String(f.type || '').toLowerCase();
    const ext = String(f.name || f.url || '').toLowerCase();
    if (t.includes('image') || /\.(png|jpe?g|gif|webp)$/.test(ext)) return 'image';
    if (t.includes('video') || /\.(mp4|webm|mov)$/.test(ext)) return 'video';
    if (t.includes('audio') || t.includes('sound') || /\.(mp3|wav|ogg|m4a)$/.test(ext)) return 'audio';
    return 'other';
  };

  const renderList = () => {
    const q = searchInput.value.trim().toLowerCase();
    const flt = filterSel.value;
    const filtered = files.filter((f) => {
      const kind = normalizeType(f);
      if (flt !== 'all' && kind !== flt) return false;
      if (q && !String(f.name || f.path || '').toLowerCase().includes(q)) return false;
      return true;
    });

    if (!filtered.length) {
      listEl.innerHTML = `<div style="grid-column:1/-1;padding:24px;text-align:center;color:var(--ui-text-dim);">No hay archivos coincidentes en tu Biblioteca Multimedia. Súbelos primero en <b>Explorador Multimedia</b>.</div>`;
      return;
    }

    listEl.innerHTML = filtered.map((f, idx) => {
      const kind = normalizeType(f);
      const url = f.url || `/media/${String(f.path || f.name).replace(/^\/+/, '')}`;
      const thumb = kind === 'image'
        ? `<img src="${esc(url)}" alt="${esc(f.name)}" style="width:44px;height:44px;object-fit:cover;border-radius:6px;">`
        : `<span style="width:44px;height:44px;display:inline-flex;align-items:center;justify-content:center;background:#0d1117;border-radius:6px;font-size:20px;">${kind === 'video' ? '🎬' : '🔊'}</span>`;
      return `
        <div class="oss-scene-card" style="padding:10px;gap:8px;">
          <div style="display:flex;align-items:center;gap:10px;">
            ${thumb}
            <div style="min-width:0;flex:1;">
              <div style="font-size:12px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(f.name || url)}</div>
              <div style="font-size:10px;color:var(--ui-text-dim);">${esc(kind.toUpperCase())}</div>
            </div>
          </div>
          <button type="button" class="oss-btn oss-btn-primary oss-btn-sm" data-pick-idx="${idx}">✓ Usar este archivo</button>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('[data-pick-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const f = filtered[Number(btn.dataset.pickIdx)];
        const url = f.url || `/media/${String(f.path || f.name).replace(/^\/+/, '')}`;
        if (typeof onSelect === 'function') onSelect({ url, file: f, kind: normalizeType(f) });
        close();
      });
    });
  };

  searchInput.addEventListener('input', renderList);
  filterSel.addEventListener('change', renderList);
  if (uploadInput) {
    uploadInput.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const fd = new FormData();
        fd.append('file', file);
        const token = await ensureLocalToken();
        const headers = token ? { 'X-Local-Token': token } : {};
        const res = await fetch('/api/media/upload', { method: 'POST', headers, body: fd });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        await loadMedia();
        renderList();
        showToast(`✓ Archivo '${file.name}' subido`);
      } catch (err) {
        showToast(`Error subiendo archivo: ${err.message}`, 'error');
      }
    });
  }
  document.body.appendChild(backdrop);
  renderList();
}
