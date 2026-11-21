import { esc, showToast } from '/ui/api-client.js';
import { openMediaPicker } from '/ui/media-picker.js';

export function mountWidgetPanel(container, { config, saveConfig, sendAction, postPreview }) {
  let state = {
    duration: Number(config.duration || 9000),
    showQR: config.showQR !== false,
    autoRotate: Boolean(config.autoRotate),
    rotateInterval: Number(config.rotateInterval || 60),
    items: Array.isArray(config.items) && config.items.length
      ? config.items.map((x) => ({ ...x }))
      : [{ eyebrow: '🛍️ PROMO', title: 'Discord Oficial', subtitle: 'Únete a la comunidad', price: '', link: 'https://discord.gg', image_url: '' }],
  };
  let activeIdx = 0;

  const render = () => {
    const cur = state.items[activeIdx] || state.items[0] || {};
    container.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:14px;">
        <div class="oss-card" style="display:flex;flex-direction:column;gap:12px;">
          <div class="oss-card-title">
            <span>🛍️ Editor de Promociones (${state.items.length})</span>
            <button type="button" class="oss-btn oss-btn-sm" id="pr-add">➕ Nueva Promo</button>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${state.items.map((it, idx) => `
              <button type="button" class="oss-btn oss-btn-sm ${idx === activeIdx ? 'oss-btn-primary' : ''}" data-pr-pick="${idx}">${esc(it.title || `Promo ${idx + 1}`)}</button>
            `).join('')}
          </div>
          <div class="oss-grid-2">
            <div class="oss-field">
              <label class="oss-label">Etiqueta / Badge</label>
              <input class="oss-input" id="pr-eyebrow" value="${esc(cur.eyebrow || '')}">
            </div>
            <div class="oss-field">
              <label class="oss-label">Precio / Código (opcional)</label>
              <input class="oss-input" id="pr-price" value="${esc(cur.price || '')}">
            </div>
            <div class="oss-field">
              <label class="oss-label">Título</label>
              <input class="oss-input" id="pr-title" value="${esc(cur.title || '')}">
            </div>
            <div class="oss-field">
              <label class="oss-label">Enlace URL / QR</label>
              <input class="oss-input" id="pr-link" value="${esc(cur.link || '')}">
            </div>
          </div>
          <div class="oss-field">
            <label class="oss-label">Descripción / Subtítulo</label>
            <input class="oss-input" id="pr-sub" value="${esc(cur.subtitle || '')}">
          </div>
          <div class="oss-field">
            <label class="oss-label">Imagen (opcional)</label>
            <div style="display:flex;gap:8px;">
              <input class="oss-input" id="pr-img" value="${esc(cur.image_url || '')}" placeholder="/media/images/...">
              <button type="button" class="oss-btn oss-btn-sm" id="pr-pick-img">📁 Elegir Imagen</button>
            </div>
          </div>
          <div class="oss-grid-2">
            <div class="oss-field">
              <label class="oss-label">Duración en pantalla (ms)</label>
              <input type="number" class="oss-input" id="pr-dur" min="3000" max="60000" step="500" value="${state.duration}">
            </div>
            <div class="oss-field">
              <label class="oss-label">Rotación automática (seg)</label>
              <div style="display:flex;gap:8px;align-items:center;">
                <input type="checkbox" id="pr-rot" ${state.autoRotate ? 'checked' : ''}>
                <input type="number" class="oss-input" id="pr-rot-int" min="15" value="${state.rotateInterval}">
              </div>
            </div>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <label style="display:flex;align-items:center;gap:6px;font-size:13px;">
              <input type="checkbox" id="pr-qr-en" ${state.showQR ? 'checked' : ''}> Mostrar QR
            </label>
            <div style="display:flex;gap:8px;">
              <button type="button" class="oss-btn" id="pr-save">💾 Guardar Promos</button>
              <button type="button" class="oss-btn oss-btn-primary" id="pr-launch">🚀 Mostrar Ahora</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const collect = () => {
      state.items[activeIdx] = {
        eyebrow: container.querySelector('#pr-eyebrow').value.trim(),
        price: container.querySelector('#pr-price').value.trim(),
        title: container.querySelector('#pr-title').value.trim(),
        link: container.querySelector('#pr-link').value.trim(),
        subtitle: container.querySelector('#pr-sub').value.trim(),
        image_url: container.querySelector('#pr-img').value.trim(),
      };
      state.duration = Number(container.querySelector('#pr-dur').value || 9000);
      state.autoRotate = container.querySelector('#pr-rot').checked;
      state.rotateInterval = Number(container.querySelector('#pr-rot-int').value || 60);
      state.showQR = container.querySelector('#pr-qr-en').checked;
    };

    container.querySelectorAll('[data-pr-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        collect();
        activeIdx = Number(btn.dataset.prPick);
        render();
        postPreview({ type: 'oss:widget-preview', widget: 'promo', config: { ...state.items[activeIdx], show_qr: state.showQR } });
      });
    });

    container.querySelector('#pr-add').addEventListener('click', () => {
      collect();
      state.items.push({ eyebrow: '✨ OFERTA', title: 'Nuevo Producto', subtitle: 'Descripción breve', price: '', link: 'https://twitch.tv', image_url: '' });
      activeIdx = state.items.length - 1;
      render();
    });

    container.querySelector('#pr-pick-img').addEventListener('click', () => {
      openMediaPicker({ filter: 'image', onSelect: ({ url }) => { container.querySelector('#pr-img').value = url; } });
    });

    container.querySelector('#pr-save').addEventListener('click', async () => {
      collect();
      await saveConfig({ ...config, ...state });
      postPreview({ type: 'oss:widget-preview', widget: 'promo', config: { ...state.items[activeIdx], show_qr: state.showQR } });
      showToast('✓ Promociones guardadas');
    });

    container.querySelector('#pr-launch').addEventListener('click', async () => {
      collect();
      const it = state.items[activeIdx];
      await sendAction('promote', { type: 'product', ...it, duration: state.duration, show_qr: state.showQR });
      showToast(`🛍️ Promo '${it.title}' lanzada`);
    });
  };

  render();
}
