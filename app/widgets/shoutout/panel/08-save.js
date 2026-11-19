
async function triggerShoutout() {
  const usernameInput = document.getElementById('shoutout-username');
  const user = (usernameInput?.value || '').trim().replace(/^@/, '');
  if (!user) {
    alert('Introduce un usuario de Twitch para promocionar.');
    return;
  }

  await API.triggerWidgetAction('shoutout', 'promote', {
    type: 'shoutout',
    streamer: user,
    title: user,
    display_name: user,
    link: `https://twitch.tv/${user.toLowerCase()}`,
    show_qr: true
  });

  alert(`📢 ¡Promocionando a @${user} en pantalla!`);
}



async function savePromoControls() {
  if (!cachedWidgetsConfig) return;
  const pr = typeof getActivePromoConfig === 'function'
    ? getActivePromoConfig(true)
    : (cachedWidgetsConfig.promo = cachedWidgetsConfig.promo || {});
  pr.duration = (parseInt(document.getElementById('cfg-promo-duration')?.value, 10) || 8) * 1000;
  pr.soundChime = document.getElementById('cfg-promo-sound')?.checked !== false;

  const activePresetId = document.getElementById('cfg-promo-preset-select')?.value || 'streamer_neon';
  pr.activePreset = activePresetId;

  if (!pr.styles) pr.styles = {};
  const s = pr.styles;
  s.themePreset = activePresetId;
  // Solo se actualiza lo que tiene control visible; la apariencia (forma,
  // colores, borde, brillo, fuente) se edita en el inspector unificado de
  // Tema y se conserva aquí si su control ya no existe en esta pestaña.
  const gv = (id) => { const el = document.getElementById(id); return el ? el.value : null; };
  const setIf = (id, key, def, parse) => {
    const v = gv(id);
    if (v === null) { if (s[key] === undefined) s[key] = def; return; }
    s[key] = parse ? parse(v) : v;
  };
  setIf('cfg-promo-shape', 'shape', 'rounded');
  setIf('cfg-promo-bgtype', 'bgType', 'glass');
  setIf('cfg-promo-bgcolor', 'bgColor', '#191D21');
  setIf('cfg-promo-bggrad', 'bgGradient', '#0B0D0F');
  setIf('cfg-promo-borderstyle', 'borderStyle', 'left_neon');
  setIf('cfg-promo-border', 'borderColor', '#57D6C4');
  if (gv('cfg-promo-border') !== null) s.accentColor = s.borderColor;
  setIf('cfg-promo-glow', 'glowIntensity', 45, (v) => parseInt(v, 10) || 0);
  setIf('cfg-promo-font', 'fontFamily', 'outfit');
  setIf('cfg-promo-anim', 'animation', 'slide_up');
  setIf('cfg-promo-custom-css', 'customCSS', '');

  // Actualizar preset en la lista de presets
  const curP = (pr.presets || []).find(p => p.id === activePresetId);
  if (curP) {
    curP.shape = s.shape;
    curP.bgType = s.bgType;
    curP.bgColor = s.bgColor;
    curP.bgGradient = s.bgGradient;
    curP.borderStyle = s.borderStyle;
    curP.borderColor = s.borderColor;
    curP.glowIntensity = s.glowIntensity;
    curP.fontFamily = s.fontFamily;
    curP.animation = s.animation;
    curP.customCSS = s.customCSS;
  }
}



// Registro de los módulos independientes Promo y Shoutout
window.renderPromoShortcuts = renderPromoShortcuts;
window.triggerPromoShortcut = triggerPromoShortcut;
window.renderPromoControls = renderPromoControls;
window.savePromoControls = savePromoControls;

window.WidgetModules = window.WidgetModules || {};
window.WidgetModules['promo'] = {
  renderControls: renderPromoControls,
  saveControls: savePromoControls,
  renderShortcuts: renderPromoShortcuts,
  updatePreview: typeof updatePromoPipPreview === 'function' ? updatePromoPipPreview : () => {}
};
window.WidgetModules['shoutout'] = {
  renderControls: renderPromoControls,
  saveControls: savePromoControls,
  renderShortcuts: renderPromoShortcuts,
  updatePreview: typeof updatePromoPipPreview === 'function' ? updatePromoPipPreview : () => {}
};

