/**
 * app/widgets/shoutout/js/styles.js
 * Estilos base para el modo sin tema asignado (Cero inline / Cero !important).
 * Cuando hay Tema, Forma o Overrides activos, el aspecto lo gobierna `--oss-*` + `oss-skin.css`.
 */

window.ShoutoutStyles = {
  _lastStyles: null,
  _lastFallback: '#57D6C4',
  applyPromoStyles(styles = {}, fallbackColor = '#57D6C4') {
    this._lastStyles = styles;
    this._lastFallback = fallbackColor;
    const card = document.getElementById('so-card');
    const corner = document.getElementById('so-corner');
    const avatar = document.getElementById('so-avatar');
    const ring = document.getElementById('so-ring');
    const mediaBox = document.getElementById('so-media-box');
    const eyebrow = document.getElementById('so-eyebrow-text');
    const customCssTag = document.getElementById('so-custom-injected-css');
    if (!card) return;

    // Limpiar estilos inline residuales para no pisar Tema × Forma × Overrides
    [card, corner, avatar, ring, mediaBox, eyebrow].forEach((el) => {
      if (!el || !el.style) return;
      ['background', 'border', 'borderLeft', 'borderColor', 'boxShadow', 'fontFamily', 'color'].forEach((prop) => {
        el.style[prop] = '';
      });
    });
    document.documentElement.style.removeProperty('--promo-accent');
    document.documentElement.style.removeProperty('--promo-glow');

    const color = styles.borderColor || styles.accentColor || fallbackColor || '#57D6C4';
    const glow = styles.glowIntensity !== undefined ? styles.glowIntensity : 40;
    const font = styles.fontFamily || 'outfit';
    const shape = window.OSS_WIDGET_SHAPE || styles.shape || 'rounded';
    const bgType = styles.bgType || 'glass';
    const bgColor = styles.bgColor || '#191D21';
    const bgGrad = styles.bgGradient || '#0B0D0F';
    const bgOpacity = (styles.bgOpacity !== undefined ? styles.bgOpacity : 94) / 100;
    if (window.WidgetStyleBridge) WidgetStyleBridge.apply({
      bg: bgColor, border: styles.borderColor, accent: styles.accentColor || styles.borderColor,
      glow: styles.glowIntensity, font: styles.fontFamily, radius: styles.borderRadius,
      opacity: Math.round(bgOpacity*100), borderWidth: styles.borderWidth
    });

    const borderStyle = styles.borderStyle || 'left_neon';
    const borderWidth = styles.borderWidth || 4;

    const fontMap = {
      'outfit': "'Outfit', sans-serif",
      'inter': "'Inter', sans-serif",
      'rajdhani': "'Rajdhani', sans-serif",
      'orbitron': "'Orbitron', sans-serif",
      'press_start': "'Press Start 2P', monospace",
      'jetbrains_mono': "'JetBrains Mono', monospace"
    };
    const chosenFont = fontMap[font] || fontMap['outfit'];

    card.className = card.className.replace(/\bshape-\w+/g, '').trim();
    if (!document.body.hasAttribute('data-theme-shape')) {
      card.classList.add(`shape-${shape}`);
    }
    if (window.OSSTheme && typeof window.OSSTheme.reapplyShape === 'function') {
      window.OSSTheme.reapplyShape();
    }

    let bgCss = `background: rgba(25, 29, 33, ${bgOpacity});`;
    if (bgType === 'solid') {
      bgCss = `background: ${bgColor};`;
    } else if (bgType === 'gradient') {
      bgCss = `background: linear-gradient(135deg, ${bgColor}, ${bgGrad});`;
    } else if (bgType === 'transparent') {
      bgCss = 'background: transparent;';
    }

    let borderCss = 'border: none; box-shadow: 0 14px 38px rgba(0, 0, 0, 0.7);';
    if (borderStyle === 'left_neon') {
      borderCss = `border: 1px solid rgba(255, 255, 255, 0.1); border-left: ${borderWidth}px solid ${color}; box-shadow: 0 14px 38px rgba(0, 0, 0, 0.7), -4px 0 ${glow}px ${color}55;`;
    } else if (borderStyle === 'full_neon') {
      borderCss = `border: ${borderWidth}px solid ${color}; box-shadow: 0 14px 38px rgba(0, 0, 0, 0.7), 0 0 ${glow}px ${color}66;`;
    } else if (borderStyle === 'subtle') {
      borderCss = 'border: 1px solid rgba(255, 255, 255, 0.15); box-shadow: 0 14px 38px rgba(0, 0, 0, 0.7);';
    }

    const guard = 'body:not([data-theme]):not([data-theme-shape]):not([data-oss-override])';
    if (customCssTag) {
      customCssTag.textContent = `
        ${guard} {
          --promo-accent: ${color};
          --promo-glow: ${glow}px;
        }
        ${guard} #so-card {
          font-family: ${chosenFont};
          ${bgCss}
          ${borderCss}
        }
        ${styles.customCSS || ''}
      `;
    }
  }
};

window.addEventListener('oss:widget-appearance', () => {
  if (window.ShoutoutStyles && window.ShoutoutStyles._lastStyles) {
    window.ShoutoutStyles.applyPromoStyles(window.ShoutoutStyles._lastStyles, window.ShoutoutStyles._lastFallback);
  }
});
