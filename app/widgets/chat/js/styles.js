/**
 * app/widgets/chat/js/styles.js — Configuración funcional y respaldo base del widget de chat.
 *
 * Arquitectura limpia (Sin Parches):
 *   1. En modo embebido (`?embed=1` / `.embedded`), NO inyecta jamás reglas visuales
 *      en `#custom-user-css`; la apariencia proviene al 100% de la escena padre.
 *   2. En modo widget independiente, cualquier regla base sin tema se acota a
 *      `body:not(.embedded):not([data-theme]):not([data-oss-override])` y SIN `!important`
 *      en colores, fondos ni bordes, de forma que `oss-tokens.css`, `themes.css`,
 *      las formas físicas y los `--override-*` del usuario mandan siempre limpiamente.
 */

window.ChatStyles = (function () {
  'use strict';

  const urlParams = new URLSearchParams(window.location.search);
  const isPreviewMode = urlParams.get('preview') === 'true';
  const isEmbeddedMode = urlParams.get('embed') === '1';
  const themeParam = urlParams.get('theme');
  const layoutParam = urlParams.get('layout');
  const posParam = urlParams.get('pos');

  let chatConfig = {
    themePreset: 'maker_glass',
    shape: 'rounded',
    bgType: 'glass',
    bgColor: '#191D21',
    bgGradient: '#0B0D0F',
    borderColor: '#57D6C4',
    borderStyle: 'left_neon',
    borderWidth: 3,
    glowIntensity: 40,
    fontFamily: 'outfit',
    fontSize: 14,
    bgOpacity: 88,
    accentColor: '#57D6C4',
    fadeSeconds: 18,
    maxMessages: 12,
    showBadges: true,
    hideBotCommands: true,
    hideBotUsers: true,
    soundNotify: false,
    autoParticles: true,
    roleColors: {
      broadcaster: '#EF4444',
      moderator: '#22C55E',
      vip: '#EC4899',
      subscriber: '#F59E0B',
      artist: '#8B5CF6'
    },
    customCSS: ''
  };

  function hexToRgba(hex, alpha = 1) {
    if (!hex || hex === 'transparent') return 'transparent';
    let cleanHex = String(hex).replace('#', '').trim();
    if (cleanHex.length === 3) {
      cleanHex = cleanHex.split('').map(c => c + c).join('');
    }
    if (cleanHex.length !== 6) return `rgba(25, 29, 33, ${alpha})`;
    const r = parseInt(cleanHex.substring(0, 2), 16);
    const g = parseInt(cleanHex.substring(2, 4), 16);
    const b = parseInt(cleanHex.substring(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function applyRoleColors(rc) {
    if (!rc || typeof rc !== 'object') return;
    if (rc.broadcaster) document.documentElement.style.setProperty('--color-broadcaster', rc.broadcaster);
    if (rc.moderator) document.documentElement.style.setProperty('--color-moderator', rc.moderator);
    if (rc.vip) document.documentElement.style.setProperty('--color-vip', rc.vip);
    if (rc.subscriber) document.documentElement.style.setProperty('--color-subscriber', rc.subscriber);
    if (rc.artist) document.documentElement.style.setProperty('--color-artist', rc.artist);
    if (rc.follower) document.documentElement.style.setProperty('--color-follower', rc.follower);
    if (rc.viewer) document.documentElement.style.setProperty('--color-viewer', rc.viewer);
  }

  function applyFunctionalConfig(newConfig) {
    if (!newConfig || typeof newConfig !== 'object') return;
    const functionalKeys = [
      'fadeSeconds', 'maxMessages', 'showBadges',
      'hideBotCommands', 'hideBotUsers', 'soundNotify',
      'autoParticles', 'roleColors'
    ];
    functionalKeys.forEach(function (k) {
      if (newConfig[k] !== undefined) {
        chatConfig[k] = newConfig[k];
      }
    });
    applyRoleColors(chatConfig.roleColors);
    const customStyleEl = document.getElementById('custom-user-css');
    if (customStyleEl) customStyleEl.textContent = '';
  }

  function applyChatConfig(newConfig) {
    const embeddedNow = isEmbeddedMode || document.body.classList.contains('embedded');
    if (embeddedNow) {
      applyFunctionalConfig(newConfig);
      return;
    }
    if (newConfig && typeof newConfig === 'object') {
      chatConfig = Object.assign({}, chatConfig, newConfig);
    }

    const activeTheme = themeParam || chatConfig.themePreset || chatConfig.activePreset || 'maker_glass';

    Array.from(document.body.classList).forEach(function (cls) {
      if (cls.indexOf('theme-') === 0 || cls.indexOf('pos-') === 0 || cls === 'is-preview' || cls === 'layout-box') {
        document.body.classList.remove(cls);
      }
    });
    if (isPreviewMode) {
      document.body.classList.add('is-preview');
    }
    if (layoutParam === 'box' || isPreviewMode) {
      document.body.classList.add('layout-box');
    } else if (posParam) {
      document.body.classList.add(`pos-${posParam}`);
    }
    document.body.classList.add(`theme-${activeTheme}`);

    applyRoleColors(chatConfig.roleColors);

    const shapeParam = urlParams.get('shape') || window.OSS_WIDGET_SHAPE || null;
    const bgTypeParam = urlParams.get('bgtype') || urlParams.get('bg_type');
    const opacityParam = urlParams.get('opacity');
    const fontParam = urlParams.get('font');
    const sizeParam = urlParams.get('size');
    const borderParam = urlParams.get('border');
    const borderStyleParam = urlParams.get('borderstyle');

    const shape = shapeParam || chatConfig.shape || 'rounded';
    const bgType = bgTypeParam || chatConfig.bgType || (activeTheme === 'ghost' ? 'transparent' : 'glass');
    const fontFamily = fontParam || chatConfig.fontFamily || 'outfit';
    const borderStyle = borderStyleParam || chatConfig.borderStyle || (activeTheme === 'ghost' ? 'none' : 'left_neon');
    const borderWidth = (chatConfig.borderWidth !== undefined) ? chatConfig.borderWidth : 2;
    const borderColor = borderParam ? ('#' + borderParam.replace('#', '')) : (chatConfig.borderColor || '#57D6C4');
    const bgColor = chatConfig.bgColor || '#191D21';
    const bgGradient = chatConfig.bgGradient || '#0B0D0F';
    const glow = (chatConfig.glowIntensity !== undefined) ? chatConfig.glowIntensity : 35;
    if (window.WidgetStyleBridge && !document.body.classList.contains('embedded')) WidgetStyleBridge.apply({
      bg: bgColor, border: borderColor, accent: borderColor, glow: glow,
      font: chatConfig.fontFamily, radius: chatConfig.borderRadius,
      opacity: Math.round(opacity*100), borderWidth: borderWidth
    });

    const opacity = (opacityParam !== null && opacityParam !== undefined
      ? parseInt(opacityParam, 10)
      : (chatConfig.bgOpacity !== undefined ? chatConfig.bgOpacity : (activeTheme === 'ghost' ? 0 : 88))) / 100;
    const fSize = (sizeParam ? parseInt(sizeParam, 10) : null) || chatConfig.fontSize || 14;

    let shapeCss = 'border-radius: 6px;';
    if (shape === 'box') shapeCss = 'border-radius: 2px;';
    else if (shape === 'bubble') shapeCss = 'border-radius: 20px 20px 20px 4px; padding: 12px 18px;';
    else if (shape === 'scifi') shapeCss = 'clip-path: polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 14px 100%, 0 calc(100% - 14px)); border-radius: 0;';
    else if (shape === 'pill') shapeCss = 'border-radius: 9999px; padding: 8px 20px;';
    else if (shape === 'arcade') shapeCss = 'border-radius: 0;';
    else if (shape === 'tag') shapeCss = 'clip-path: polygon(0 0, calc(100% - 16px) 0, 100% 16px, 100% 100%, 0 100%); border-radius: 0; padding: 10px 18px;';
    else if (shape === 'slant') shapeCss = 'clip-path: polygon(14px 0, 100% 0, calc(100% - 14px) 100%, 0 100%); border-radius: 0; padding: 10px 22px;';
    else if (shape === 'soft_card') shapeCss = 'border-radius: 18px; padding: 12px 18px;';

    let bgCss = '';
    if (bgType === 'transparent' || opacity === 0 || activeTheme === 'ghost') {
      bgCss = 'background: transparent; backdrop-filter: none; -webkit-backdrop-filter: none; box-shadow: none; border: none;';
    } else if (bgType === 'solid') {
      bgCss = `background: ${hexToRgba(bgColor, opacity)}; backdrop-filter: none; -webkit-backdrop-filter: none;`;
    } else if (bgType === 'gradient') {
      bgCss = `background: linear-gradient(135deg, ${hexToRgba(bgColor, opacity)}, ${hexToRgba(bgGradient, opacity)}); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);`;
    } else {
      bgCss = `background: ${hexToRgba(bgColor, opacity)}; backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);`;
    }

    let borderCss = '';
    if (bgType === 'transparent' || borderStyle === 'none' || activeTheme === 'ghost') {
      borderCss = 'border: none;';
    } else if (borderStyle === 'left_neon') {
      borderCss = `border: 1px solid rgba(255, 255, 255, 0.08); border-left: ${borderWidth}px solid ${borderColor};`;
    } else if (borderStyle === 'double') {
      borderCss = `border: ${borderWidth}px double ${borderColor};`;
    } else {
      borderCss = `border: ${borderWidth}px solid ${borderColor};`;
    }

    let shadowCss = '';
    if (bgType === 'transparent' || opacity === 0 || activeTheme === 'ghost') {
      shadowCss = 'box-shadow: none;';
    } else if (shape === 'arcade' || activeTheme === 'retro') {
      shadowCss = 'box-shadow: 4px 4px 0px rgba(0, 0, 0, 0.95);';
    } else if (glow > 0) {
      shadowCss = `box-shadow: 0 0 ${Math.round(glow * 0.35)}px ${hexToRgba(borderColor, (glow / 100) * 0.55)}, 0 4px 20px rgba(0, 0, 0, 0.5);`;
    } else {
      shadowCss = 'box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);';
    }

    const fontMap = {
      inter: "'Inter', -apple-system, sans-serif",
      poppins: "'Poppins', sans-serif",
      montserrat: "'Montserrat', sans-serif",
      rajdhani: "'Rajdhani', sans-serif",
      orbitron: "'Orbitron', sans-serif",
      russo_one: "'Russo One', sans-serif",
      comfortaa: "'Comfortaa', cursive, sans-serif",
      mono: "'JetBrains Mono', monospace",
      courier: "'Courier New', Courier, monospace",
      press_start: "'Press Start 2P', monospace, cursive",
      silkscreen: "'Silkscreen', monospace",
      outfit: "'Outfit', sans-serif"
    };
    const resolvedFont = fontMap[fontFamily] || fontMap.outfit;

    const customStyleEl = document.getElementById('custom-user-css');
    if (customStyleEl) {
      const baseGuard = 'body:not(.embedded):not([data-theme]):not([data-oss-override]):not([data-theme-shape])';
      const ghostShadow = (bgType === 'transparent' || opacity <= 0.4 || activeTheme === 'ghost' || activeTheme === 'screen_no_overlay')
        ? 'text-shadow: 0 1px 3px #000, 0 2px 8px rgba(0,0,0,0.95), 0 0 14px #000; font-weight: 600;'
        : '';
      customStyleEl.textContent = `
        body:not(.embedded) .chat-msg,
        body:not(.embedded) .msg-body {
          font-size: calc(${fSize}px * var(--oss-font-scale, 1));
        }
        body:not(.embedded):not([data-theme-shape]) .chat-msg {
          ${shapeCss}
        }
        ${baseGuard} {
          --chat-accent: ${borderColor};
        }
        ${baseGuard} .chat-msg {
          font-family: ${resolvedFont};
          ${shapeCss}
          ${bgCss}
          ${borderCss}
          ${shadowCss}
        }
        ${baseGuard} .msg-body {
          font-family: ${resolvedFont};
          ${ghostShadow}
        }
        ${baseGuard} .username-text {
          font-family: ${resolvedFont};
          ${ghostShadow}
          ${shape === 'arcade' || activeTheme === 'retro' ? 'text-transform: uppercase;' : ''}
        }
        ${chatConfig.customCSS || ''}
      `;
    }
  }

  return {
    get config() { return chatConfig; },
    set config(v) { chatConfig = v; },
    isPreviewMode,
    isEmbeddedMode,
    hexToRgba,
    applyFunctionalConfig,
    applyChatConfig
  };
})();
