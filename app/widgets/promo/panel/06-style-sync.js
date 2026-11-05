
async function saveCurrentPromoAsShortcut() {
  if (!cachedWidgetsConfig) return;
  const targetCfg = typeof getActivePromoConfig === 'function' ? getActivePromoConfig(true) : cachedWidgetsConfig.promo;
  if (!targetCfg) return;

  const mode = document.getElementById('cfg-promo-current-mode')?.value || 'shoutout';
  const color = document.getElementById('cfg-promo-color')?.value || '#57D6C4';

  let labelVal = '';
  let titleVal = '';
  let subtitleVal = '';
  let priceVal = '';
  let linkVal = '';
  let streamerVal = '';

  if (mode === 'shoutout') {
    streamerVal = document.getElementById('cfg-promo-streamer')?.value.trim() || 'andorina';
    labelVal = `📢 SO @${streamerVal}`;
    titleVal = document.getElementById('cfg-promo-display-name')?.value.trim() || streamerVal;
    subtitleVal = document.getElementById('cfg-promo-game')?.value.trim() || 'Cacharreo & Directos';
    linkVal = `https://twitch.tv/${streamerVal.toLowerCase()}`;
  } else {
    titleVal = document.getElementById('cfg-promo-title')?.value.trim() || 'Producto';
    labelVal = `🛒 ${titleVal}`;
    subtitleVal = document.getElementById('cfg-promo-subtitle')?.value.trim() || '';
    priceVal = document.getElementById('cfg-promo-price')?.value.trim() || '';
    linkVal = document.getElementById('cfg-promo-link')?.value.trim() || '';
  }

  const promptLabel = prompt('Nombre para este botón de acceso rápido:', labelVal);
  if (!promptLabel || !promptLabel.trim()) return;

  const newSc = {
    id: 'sc_promo_' + Date.now(),
    label: promptLabel.trim(),
    type: mode,
    title: titleVal,
    subtitle: subtitleVal,
    streamer: streamerVal,
    price: priceVal,
    link: linkVal,
    showQR: true,
    color,
    pinned: true
  };

  if (!targetCfg.shortcuts) targetCfg.shortcuts = [];
  targetCfg.shortcuts.push(newSc);

  await API.saveWidgetsConfig(cachedWidgetsConfig);
  renderWidgetsGrid();
  renderMiniAppShortcutsManager();

  alert(`✓ ¡Acción Rápida "${promptLabel.trim()}" creada con éxito! Visible en el panel exterior.`);
}

// ----------------------------------------------------------------------
// GESTIÓN DE SUBPESTAÑAS DE PROMO (LAYOUT SIN SCROLLING)
// ----------------------------------------------------------------------
window.activePromoTab = window.activePromoTab || 'creator';
