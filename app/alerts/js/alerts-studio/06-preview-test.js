/**
 * alerts-studio/06-preview-test.js — Motor de previsualización en vivo, simulación y guardado
 */
function previewEscape(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function previewColor(value, fallback) {
  const s = String(value == null ? '' : value).trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s : fallback;
}
function previewClass(value, fallback) {
  const s = String(value == null ? '' : value).replace(/[^A-Za-z0-9_-]/g, '');
  return s || fallback;
}
function previewFont(value) {
  const s = String(value == null ? '' : value).trim();
  if (!s) return '';
  return /^[A-Za-z0-9 ,'()_-]+$/.test(s) ? s : '';
}

Object.assign(AlertsStudio, {
  updatePreview(animate = false) {
    const box = document.getElementById('preview-alert-box');
    if (!box) return;

    const c = this.config ? this.config.alerts[this.currentType] : null;
    if (!c) return;

    const user = (document.getElementById('sim-user') || {}).value || 'AndorinaDev';
    const extraVal = (document.getElementById('sim-extra-val') || {}).value || '10.00 EUR';
    const msg = (document.getElementById('sim-msg') || {}).value || '¡Gran directo!';
    const chosenPlat = (document.getElementById('sim-plat-choice') || {}).value || this.currentDonationPlatform || 'kofi';

    const platNames = { kofi: 'Ko-fi', paypal: 'PayPal', buymeacoffee: 'Buy Me a Coffee', streamlabs: 'Streamlabs' };
    const displayPlat = platNames[chosenPlat] || chosenPlat;

    const resolveTpl = (tpl) => {
      return (tpl || '')
        .replace(/\{user\}/gi, user)
        .replace(/\{username\}/gi, user)
        .replace(/\{amount\}/gi, extraVal)
        .replace(/\{months\}/gi, extraVal)
        .replace(/\{viewers\}/gi, extraVal)
        .replace(/\{bits\}/gi, extraVal)
        .replace(/\{currency\}/gi, 'EUR')
        .replace(/\{platform\}/gi, displayPlat)
        .replace(/\{message\}/gi, msg);
    };

    let titleTpl = c.titleTemplate || c.templateTitle || '¡ALERTA DE DIRECTO!';
    let subtitleTpl = c.subtitleTemplate || c.templateMessage || '';
    let effectiveMediaMode = c.mediaMode || 'banner';
    let effectiveMediaUrl = c.mediaUrl || '';
    let useCustomEventColors = !!c.customEventColors;
    let effectiveBorderColor = useCustomEventColors ? previewColor(c.bannerBorderColor || c.borderColor || '', '') : '';
    let effectiveTextColor = useCustomEventColors ? previewColor(c.bannerTextColor || '', '') : '';
    let effectiveFont = useCustomEventColors ? previewFont(c.bannerFontFamily || c.fontFamily || '') : '';
    let effectiveBadge = '';

    const typeMeta = this.ALERT_TYPES.find(t => t.id === this.currentType) || this.ALERT_TYPES[0];
    effectiveBadge = typeMeta.badge.replace('{months}', extraVal).replace('{amount}', extraVal).replace('{viewers}', extraVal);

    if (this.currentType === 'donation' && c.perPlatformEnabled && c.platforms && c.platforms[chosenPlat]) {
      const p = c.platforms[chosenPlat];
      if (p.titleTemplate) titleTpl = p.titleTemplate;
      if (p.subtitleTemplate) subtitleTpl = p.subtitleTemplate;
      if (p.badge) effectiveBadge = p.badge;
      else effectiveBadge = displayPlat.toUpperCase();

      if (p.mediaMode === 'banner') {
        effectiveMediaMode = 'banner';
        if (p.bannerBorderColor) {
          useCustomEventColors = true;
          effectiveBorderColor = previewColor(p.bannerBorderColor, '');
        }
      } else if (p.mediaMode === 'media') {
        effectiveMediaMode = 'media';
        if (p.mediaUrl) effectiveMediaUrl = p.mediaUrl;
      }
    }

    const titleText = previewEscape(resolveTpl(titleTpl));
    const subtitleText = previewEscape(resolveTpl(subtitleTpl));
    const badgeText = previewEscape(effectiveBadge);
    const userText = previewEscape(user);
    const anim = previewClass(c.bannerAnimation || 'pop', 'pop');

    const previewKey = (this._lastEditedAlertKey === 'alert:card' || this._lastEditedAlertKey === 'alert:banner')
      ? this._lastEditedAlertKey
      : (effectiveMediaMode === 'banner' ? 'alert:banner' : 'alert:card');
    const previewTheme = (window.ComponentThemes && ComponentThemes.themeStateFor)
      ? (ComponentThemes.themeStateFor(previewKey) || {})
      : {};
    let effAppearance = null;
    if (window.OSSAppearance && typeof OSSAppearance.resolveEffective === 'function') {
      effAppearance = OSSAppearance.resolveEffective(previewKey);
    }

    const previewThemeId = previewTheme.theme || previewTheme.globalTheme || (effAppearance && effAppearance.theme) || '';
    const previewShapeId = previewTheme.shape || (effAppearance && effAppearance.shape !== 'original' ? effAppearance.shape : '') || '';
    const previewArchetype = previewTheme.archetype || (effAppearance && effAppearance.archetype) || '';
    const previewOverrides = (effAppearance && effAppearance.overrides) || previewTheme.overrides || {};
    const hasOverrides = Object.keys(previewOverrides).length > 0;

    if (previewArchetype) {
      box.setAttribute('data-theme-archetype', previewArchetype);
    } else {
      box.removeAttribute('data-theme-archetype');
    }
    if (previewThemeId) {
      box.setAttribute('data-theme', previewThemeId);
    } else {
      box.removeAttribute('data-theme');
    }
    if (previewShapeId) {
      box.setAttribute('data-theme-shape', previewShapeId);
    } else {
      box.removeAttribute('data-theme-shape');
    }

    const packAttrs = [
      ' data-oss-panel="true"',
      ' data-oss-shape-target="true"',
      previewThemeId ? ` data-theme="${previewEscape(previewThemeId)}"` : '',
      previewShapeId ? ` data-theme-shape="${previewEscape(previewShapeId)}"` : '',
      previewArchetype ? ` data-theme-archetype="${previewEscape(previewArchetype)}"` : '',
      hasOverrides ? ' data-oss-override="true"' : ''
    ].join('');

    const legacyClass = '';

    // Construir estilos en línea únicamente para overrides granulares / tokens de forma / evento explícito
    const inlineParts = [];
    if (previewTheme.shapeTokens && typeof previewTheme.shapeTokens === 'object') {
      const st = previewTheme.shapeTokens;
      if (st.surfaceBg) inlineParts.push(`--shape-surface-bg: ${st.surfaceBg}`);
      if (st.borderColor) inlineParts.push(`--shape-border-color: ${st.borderColor}`);
      if (st.borderWidth) inlineParts.push(`--shape-border-width: ${st.borderWidth}`);
      if (st.textPrimary) inlineParts.push(`--shape-text-primary: ${st.textPrimary}`);
      if (st.textMuted) inlineParts.push(`--shape-text-muted: ${st.textMuted}`);
      if (st.glow) inlineParts.push(`--shape-glow: ${st.glow}`);
    }
    if (previewTheme.shapeGeometry && typeof previewTheme.shapeGeometry === 'object') {
      const sg = previewTheme.shapeGeometry;
      const clip = sg.panelClipPath || sg.panelClip;
      if (sg.panelRadius) {
        inlineParts.push(`--shape-panel-radius: ${sg.panelRadius}`);
        inlineParts.push(`border-radius: ${sg.panelRadius} !important`);
      } else if (clip && clip !== 'none') {
        inlineParts.push('border-radius: 0px !important');
      }
      if (clip && clip !== 'none') {
        inlineParts.push(`--shape-panel-clip: ${clip}`);
        inlineParts.push(`clip-path: ${clip} !important`);
      }
      if (sg.borderWidth) {
        inlineParts.push(`--shape-border-width: ${sg.borderWidth}`);
        inlineParts.push(`border-width: ${sg.borderWidth} !important`);
      }
      if (sg.borderStyle) {
        inlineParts.push(`--shape-border-style: ${sg.borderStyle}`);
        inlineParts.push(`border-style: ${sg.borderStyle} !important`);
      }
      if (sg.shadow) inlineParts.push(`--shape-panel-shadow: ${sg.shadow}`);
      if (sg.glow) inlineParts.push(`--shape-glow: ${sg.glow}`);
    }
    if (previewShapeId === 'minimal_ghost') {
      inlineParts.push('--shape-surface-bg: transparent');
      inlineParts.push('--shape-border-color: transparent');
      inlineParts.push('--shape-border-width: 0px');
      inlineParts.push('--shape-glow: none');
    }
    if (hasOverrides && window.OSSAppearance && typeof OSSAppearance.overridesToCssVars === 'function') {
      const ovVars = OSSAppearance.overridesToCssVars(previewOverrides);
      Object.keys(ovVars).forEach((varName) => {
        inlineParts.push(`${varName}: ${ovVars[varName]}`);
      });
    }
    if (useCustomEventColors) {
      if (effectiveBorderColor) {
        inlineParts.push(`--banner-border: ${effectiveBorderColor}`);
        inlineParts.push(`--banner-accent: ${effectiveBorderColor}`);
      }
      if (effectiveTextColor) {
        inlineParts.push(`--banner-text: ${effectiveTextColor}`);
      }
      if (effectiveFont) {
        inlineParts.push(`font-family: ${effectiveFont}`);
      }
    }
    const rootStyleAttr = inlineParts.length ? ` style="${previewEscape(inlineParts.join('; '))};"` : '';

    if (effectiveMediaMode === 'banner') {
      box.innerHTML = `
        <div id="preview-alert-element" class="banner-alert-root${legacyClass} anim-${anim}"${packAttrs}${rootStyleAttr}>
          <div class="banner-icon-box" style="width: 52px; height: 52px; font-size: 24px; display: flex; align-items: center; justify-content: center;">
            ${this.getAlertIconSvg(this.currentType, chosenPlat)}
          </div>
          <div class="banner-text-col" style="margin-left: 14px;">
            <div class="banner-badge-tag">
              ${badgeText}
            </div>
            <div class="banner-primary-title" style="font-size: 11px;">
              ${titleText}
            </div>
            <div class="banner-user-display" style="font-size: 22px;">
              ${userText}
            </div>
            ${subtitleText ? `<div class="banner-subtitle-msg" style="font-size: 11px;">${subtitleText}</div>` : ''}
          </div>
        </div>
      `;
    } else {
      // Modo Multimedia
      const isVideo = effectiveMediaUrl && (effectiveMediaUrl.endsWith('.webm') || effectiveMediaUrl.endsWith('.mp4'));
      const capBorder = (useCustomEventColors && effectiveBorderColor) ? effectiveBorderColor : 'var(--oss-border-color, #57D6C4)';
      const capText = (useCustomEventColors && effectiveTextColor) ? effectiveTextColor : 'var(--oss-text-primary, #FFF)';
      const mediaStyle = `position: relative; width: 340px; text-align: center; ${inlineParts.join('; ')}`;
      box.innerHTML = `
        <div id="preview-alert-element" class="preview-media-container anim-${anim}"${packAttrs} style="${previewEscape(mediaStyle)}">
          ${effectiveMediaUrl ? (isVideo ? `
            <video src="${previewEscape(effectiveMediaUrl)}" autoplay loop muted playsinline style="max-width: 100%; max-height: 180px; border-radius: 8px; box-shadow: 0 8px 24px rgba(0,0,0,0.6);"></video>
          ` : `
            <img src="${previewEscape(effectiveMediaUrl)}" style="max-width: 100%; max-height: 180px; border-radius: 8px; box-shadow: 0 8px 24px rgba(0,0,0,0.6);" alt="Media Preview">
          `) : `
            <div style="background: rgba(255,255,255,0.05); border: 2px dashed #475569; border-radius: 8px; padding: 24px; color: var(--color-text-dim); font-size: 11px;">
              [No has seleccionado archivo multimedia]<br>Elige un archivo de vídeo o GIF en el menú.
            </div>
          `}
          <div style="margin-top: 8px; display: inline-block; padding: 6px 14px; background: var(--oss-panel-bg, rgba(18, 22, 26, 0.94)); border: var(--oss-border-width, 2px) var(--oss-border-style, solid) ${capBorder}; border-radius: 6px; font-weight: 800; font-size: 12px; color: ${capText}; font-family: var(--oss-font-display); box-shadow: var(--oss-glow, 0 0 16px rgba(87, 214, 196, 0.3));">
            ${titleText}: ${userText}
          </div>
        </div>
      `;
    }

    const previewEl = document.getElementById('preview-alert-element');
    if (previewEl && previewShapeId && window.OSSShape && OSSShape.shapes.indexOf(previewShapeId) !== -1) {
      OSSShape.apply(previewEl, previewShapeId);
    }

    this.fitPreviewStage();
    const stageEl = document.getElementById('preview-stage');
    if (stageEl && typeof ResizeObserver !== 'undefined' && !stageEl._ossPreviewResizeObs) {
      stageEl._ossPreviewResizeObs = new ResizeObserver(() => this.fitPreviewStage());
      stageEl._ossPreviewResizeObs.observe(stageEl);
    }

    if (animate) {
      this.playPreviewAnimation();
    }
  },

  fitPreviewStage() {
    const stage = document.getElementById('preview-stage');
    const box = document.getElementById('preview-alert-box');
    const el = document.getElementById('preview-alert-element');
    if (!stage || !box || !el) return;
    box.style.transform = 'none';
    const availW = Math.max(200, stage.clientWidth - 36);
    const availH = Math.max(140, stage.clientHeight - 36);
    const elW = Math.max(el.scrollWidth || 0, el.offsetWidth || 0, 320);
    const elH = Math.max(el.scrollHeight || 0, el.offsetHeight || 0, 100);
    const scale = Math.min(1, availW / elW, availH / elH);
    box.style.transform = scale < 0.99 ? `scale(${scale.toFixed(3)})` : 'none';
    box.style.transformOrigin = 'center center';
  },

  playPreviewAnimation() {
    const el = document.getElementById('preview-alert-element');
    if (!el) return;

    const c = this.config.alerts[this.currentType] || {};
    const anim = c.bannerAnimation || 'pop';

    el.classList.remove('preview-play-anim');
    this.ANIMATIONS_LIST.forEach(a => el.classList.remove(`anim-${a.id}`));
    void el.offsetWidth;

    el.classList.add('preview-play-anim', `anim-${anim}`);

    const soundChk = document.getElementById('cfg-preview-sound');
    if (soundChk && soundChk.checked && typeof AudioEngine !== 'undefined') {
      const soundMode = c.soundMode || 'synth';
      if (soundMode === 'synth') {
        const tone = c.synthTone || (this.currentType === 'donation' ? 'coin' : 'sub');
        AudioEngine.playChime(tone);
      } else if (soundMode === 'custom' && c.soundUrl) {
        const snd = new Audio(c.soundUrl);
        snd.volume = typeof c.soundVolume === 'number' ? (c.soundVolume / 100) : 0.8;
        snd.play().catch(() => {});
      }
    }
  },

  togglePreviewLoop(enabled) {
    if (this.previewLoopTimer) {
      clearInterval(this.previewLoopTimer);
      this.previewLoopTimer = null;
    }
    if (enabled) {
      this.playPreviewAnimation();
      this.previewLoopTimer = setInterval(() => {
        this.playPreviewAnimation();
      }, 4000);
    }
  },

  async saveConfig() {
    try {
      const res = await fetch('/api/alerts/config', {
        method: 'POST',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ alerts: this.config.alerts })
      });
      const data = await res.json();
      if (data.status === 'ok') {
        if (window.UI && UI.clearDirtyScope) UI.clearDirtyScope('alert');
        this.showToast('✓ Configuración de alertas guardada con éxito.');
      } else {
        if (window.UI && UI.showToast) UI.showToast('No se pudo guardar: ' + (data.error || 'Respuesta inesperada'), 'error');
      }
    } catch (e) {
      if (window.UI && UI.showToast) UI.showToast('Error de conexión al guardar: ' + e, 'error');
    }
  },

  async triggerCurrentTest() {
    const user = (document.getElementById('sim-user') || {}).value || 'AndorinaDev';
    const extraVal = (document.getElementById('sim-extra-val') || {}).value || '10.00 EUR';
    const msg = (document.getElementById('sim-msg') || {}).value || '¡Saludos!';
    const chosenPlat = (document.getElementById('sim-plat-choice') || {}).value || 'kofi';

    const testPayload = {
      alertType: this.currentType,
      user: user,
      message: msg,
      months: extraVal,
      amount: extraVal,
      currency: 'EUR',
      viewers: extraVal,
      platform: chosenPlat
    };

    try {
      const res = await fetch('/api/alerts/test', {
        method: 'POST',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(testPayload)
      });
      const data = await res.json();
      if (data.status === 'ok') {
        this.showToast(`🚀 Alerta de [${this.currentType.toUpperCase()}] emitida a OBS`);
      } else {
        alert('Error en prueba: ' + (data.error || ''));
      }
    } catch (e) {
      alert('Error enviando prueba: ' + e);
    }
  }
});

// Inicializar cuando el DOM esté listo
document.addEventListener('DOMContentLoaded', () => {
  AlertsStudio.init();
});
