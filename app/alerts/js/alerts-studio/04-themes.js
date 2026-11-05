/**
 * alerts-studio/04-themes.js — Animación de entrada y override de color opcional por evento
 * (La antigua galería paralela de 9 estilos se jubiló en favor del motor unificado de Packs/Apariencia).
 */
Object.assign(AlertsStudio, {
  onAnimationChange(anim) {
    this.onFieldChange('bannerAnimation', anim);
    const animObj = this.ANIMATIONS_LIST.find(a => a.id === anim);
    const animLbl = document.getElementById('lbl-preview-anim-name');
    if (animLbl && animObj) animLbl.textContent = animObj.name;
    this.playPreviewAnimation();
  },

  toggleCustomEventColors(enabled, triggerPreview = true) {
    if (!this.config || !this.config.alerts[this.currentType]) return;
    this.config.alerts[this.currentType].customEventColors = !!enabled;
    const box = document.getElementById('event-custom-colors-box');
    if (box) box.style.display = enabled ? 'flex' : 'none';
    if (window.UI && UI.markDirty) UI.markDirty('alert:' + this.currentType, 'alert');
    if (triggerPreview) this.updatePreview(true);
  }
});
