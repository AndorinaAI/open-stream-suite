// ====================================================================
// PROMO / SHOUTOUT PANEL - PESTAÑA 3 Y 4: HISTORIAL Y ESTILOS
// ====================================================================

window.buildPromoHistoryTabHtml = function(activeTab, historyHtml) {
  return `
    <div id="promo-tab-history" style="display: ${activeTab === 'history' ? 'block' : 'none'};">
      <div class="miniapp-section-card" style="margin-bottom: 0;">
        <div class="miniapp-section-header">
          <div class="miniapp-section-title">
            <span>📜</span>
            <span>Historial de Promociones Emitidas</span>
          </div>
          <button type="button" class="btn-stage-preset" style="font-size: 10px; padding: 3px 8px; color: #EF4444;" onclick="clearPromoHistory()">
            🗑️ Limpiar Historial
          </button>
        </div>
        <p style="font-size: 11px; color: var(--color-text-dim); margin-top: -6px; margin-bottom: 12px;">
          Si algún espectador llega tarde o pide volver a ver el código QR de un producto o streamer, pulsa <strong>🔄 Repetir Promo</strong> para volver a lanzarlo a OBS Studio al instante.
        </p>
        <div id="promo-history-list-container">
          ${historyHtml}
        </div>
      </div>
    </div>
  `;
};

window.buildPromoStylesTabHtml = function(activeTab, s) {
  const activeKey = typeof getActivePromoWidgetKey === 'function' ? getActivePromoWidgetKey() : 'promo';
  return `
    <div id="promo-tab-styles" style="display: ${activeTab === 'styles' ? 'block' : 'none'};">
      <div class="miniapp-section-card" style="margin-bottom: 0;">
        <div class="miniapp-section-header">
          <div class="miniapp-section-title">
            <span>🎨</span>
            <span>Apariencia y Personalización Visual</span>
          </div>
        </div>

        <!-- APARIENCIA: se edita en el inspector unificado (pestaña Tema) -->
        <div id="promo-style-controls-wrapper">
          <div style="background: rgba(87,214,196,0.08); border: 1px solid rgba(87,214,196,0.35); border-radius: 6px; padding: 10px 14px; margin-bottom: 12px; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;">
            <div style="font-size: 11px; color: #CBD5E1; line-height: 1.45;">
              <strong style="color: #57D6C4;">🎨 Forma, colores, borde, brillo y fuente</strong><br>
              <span>Se editan en el inspector unificado <strong>Tema × Forma × Overrides</strong> (se aplican en vivo y se guardan por widget).</span>
            </div>
            <button type="button" class="btn-action-primary" style="font-size: 11px; padding: 6px 12px; white-space: nowrap;" onclick="switchMiniAppTab('theme')">🎨 Abrir inspector de apariencia</button>
          </div>
          <div style="display: grid; grid-template-columns: 1fr; gap: 12px; margin-bottom: 10px;">
            <div class="form-group" style="margin-bottom: 0;">
              <label style="font-size: 11px; font-weight: 600; color: #fff; margin-bottom: 4px; display: block;">Animación Entrada:</label>
              <select id="cfg-promo-anim" class="form-select" onchange="updatePromoPipPreview()">
                <option value="slide_up" ${(s.animation || 'slide_up') === 'slide_up' ? 'selected' : ''}>⬆️ Slide Up</option>
                <option value="pop_scale" ${s.animation === 'pop_scale' ? 'selected' : ''}>🎯 Pop Scale</option>
                <option value="neon_flash" ${s.animation === 'neon_flash' ? 'selected' : ''}>⚡ Flash Neón</option>
                <option value="flip_in" ${s.animation === 'flip_in' ? 'selected' : ''}>🔄 Flip In 3D</option>
              </select>
            </div>
          </div>
          <!-- CSS Personalizado Adicional -->
          <div class="form-group" style="margin-top: 8px; margin-bottom: 0;">
            <label style="font-size: 10px; font-weight: 600; color: var(--color-text-dim); display: block; margin-bottom: 2px;">CSS Personalizado Adicional:</label>
            <textarea id="cfg-promo-custom-css" placeholder="/* CSS adicional para la tarjeta de promo */" style="width: 100%; height: 50px; font-family: monospace; font-size: 11px; background: #0B0D0F; color: #57D6C4; border: 1px solid var(--color-border-dim); border-radius: 4px; padding: 6px; box-sizing: border-box; resize: vertical;" oninput="updatePromoPipPreview()">${s.customCSS || ''}</textarea>
          </div>
        </div>

        <div style="margin-top: 14px; border-top: 1px solid var(--color-border-dim); padding-top: 10px; display: flex; gap: 8px; flex-wrap: wrap;">
          <button type="button" class="btn-action-primary" style="font-size: 12px; padding: 8px 16px;" onclick="saveMiniAppControls('${activeKey}')">
            💾 Guardar Ajustes de Estilo
          </button>
          <button type="button" class="btn-stage-preset" style="font-size: 11px; padding: 6px 12px; color: #57D6C4; border-color: rgba(87,214,196,0.4);" onclick="openWidgetDevGuideModal('${activeKey}')">
            📖 Guía de Tokens & Stream Deck
          </button>
          <button type="button" class="btn-stage-preset" style="font-size: 11px; padding: 6px 12px; color: #38BDF8; border-color: rgba(56,189,248,0.4);" onclick="openWidgetCssGuideModal('${activeKey}')">
            🎨 Guía CSS & Clases
          </button>
        </div>
      </div>
    </div>
  `;
};
