// widgets/ticker/js/render.js - Motor de renderizado y visualización de Fila Superior y Prompter

window.TickerRenderer = (function() {
  const S = window.TickerStateData;

  // Escapa el texto antes de interpolarlo en HTML. Los títulos del RSS son
  // contenido externo (feed configurado por el usuario) y antes se inyectaban
  // sin escapar: un <img onerror=...> en un título se ejecutaba en OBS.
  function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function buildPrompterGroupHTML(items) {
    const topicSep = S.state.config.topicSeparator || '///';
    let html = '<div class="prompter-group">';
    
    items.forEach((item) => {
      html += `
        <div class="prompter-item">
          ${item.badge ? `
            <span class="${escapeHtml(item.badgeClass)}">
              <span>${escapeHtml(item.icon || '📌')}</span>
              <span>${escapeHtml(item.badge)}</span>
            </span>
          ` : ''}
          <span class="prompter-text">${escapeHtml(item.text)}</span>
        </div>
      `;
      html += `<span class="topic-separator">${escapeHtml(topicSep)}</span>`;
    });

    html += '</div>';
    return html;
  }

  function renderTopTier() {
    const topTierEl = document.getElementById('ticker-top-tier');
    if (!topTierEl) return;

    const layout = S.state.config.layoutMode || 'two_tier';
    if (layout === 'single_bar') {
      topTierEl.style.display = 'none';
      return;
    }

    const items = S.getActiveEventChips();
    if (items.length === 0) {
      topTierEl.style.display = 'none';
      return;
    }

    topTierEl.style.display = 'inline-flex';
    const s = S.state.config.styles || {};
    topTierEl.className = `ticker-top-tier top-shape-${s.topTierShape || 'capsule'} top-chips-${s.topTierChipStyle || 'badge_filled'}`;
    topTierEl.style.justifyContent = s.topTierAlign || 'center';
    const sep = S.state.config.eventSeparator || '│';

    let html = '';
    items.forEach((item, idx) => {
      html += `
        <div class="metric-chip">
          <span class="metric-chip-icon ${item.colorClass}">${item.icon}</span>
          <span class="metric-chip-label">${item.label}</span>
          <span class="metric-chip-value ${item.colorClass}">${item.value}</span>
        </div>
      `;
      if (idx < items.length - 1) {
        html += `<span class="metric-chip-sep">${sep}</span>`;
      }
    });

    topTierEl.innerHTML = html;
  }

  function renderRotatorItem(items) {
    const track = document.getElementById('prompter-track');
    if (!track || items.length === 0) return;

    const anim = S.state.config.rotatorAnimation || 'slide';
    const index = S.state.rotatorIndex % items.length;
    const item = items[index];

    track.innerHTML = `
      <div class="prompter-item anim-${escapeHtml(anim)}-in" style="justify-content: center;">
        ${item.badge ? `
          <span class="${escapeHtml(item.badgeClass)}">
            <span>${escapeHtml(item.icon || '📌')}</span>
            <span>${escapeHtml(item.badge)}</span>
          </span>
        ` : ''}
        <span class="prompter-text">${escapeHtml(item.text)}</span>
      </div>
    `;
    adjustPreviewScale();
  }

  function renderBottomTier() {
    const bottomTier = document.getElementById('ticker-bottom-tier');
    const track = document.getElementById('prompter-track');
    if (!bottomTier || !track) return;

    const cfg = S.state.config;
    const layout = cfg.layoutMode || 'two_tier';

    let prompterItems = S.getActivePrompterItems();
    if (layout === 'single_bar') {
      const eventChips = S.getActiveEventChips();
      const eventPrompterItems = eventChips.map(c => ({
        id: 'event_' + c.id,
        badge: c.label.replace(':', ''),
        badgeClass: 'topic-badge',
        icon: c.icon,
        text: c.value
      }));
      prompterItems = [...eventPrompterItems, ...prompterItems];
    }

    if (S.state.rotatorTimer) {
      clearInterval(S.state.rotatorTimer);
      S.state.rotatorTimer = null;
    }

    if (layout === 'rotator') {
      track.style.display = 'flex';
      track.className = 'rotator-viewport';
      track.style.animation = 'none';
      renderRotatorItem(prompterItems);

      const intervalMs = Math.max(3000, (cfg.rotationInterval || 6) * 1000);
      S.state.rotatorTimer = setInterval(() => {
        if (!S.state.isPaused) {
          S.state.rotatorIndex = (S.state.rotatorIndex + 1) % prompterItems.length;
          renderRotatorItem(prompterItems);
        }
      }, intervalMs);

    } else {
      track.style.display = 'inline-flex';
      track.className = 'prompter-track';

      const groupA = buildPrompterGroupHTML(prompterItems);
      const groupB = buildPrompterGroupHTML(prompterItems);
      track.innerHTML = groupA + groupB;

      if (S.state.isPaused) {
        track.style.animationPlayState = 'paused';
      } else {
        track.style.animationPlayState = 'running';
      }
    }
  }

  function hasManagedAppearance() {
    if (!document.body) return false;
    return !!(
      document.body.getAttribute('data-theme') ||
      document.body.getAttribute('data-theme-shape') ||
      document.body.getAttribute('data-oss-override')
    );
  }

  function renderTicker() {
    const wrapper = document.getElementById('ticker-wrapper');
    const bottomTier = document.getElementById('ticker-bottom-tier');
    const customStyleTag = document.getElementById('ticker-custom-injected-css');
    if (!wrapper || !bottomTier) return;

    const cfg = S.state.config;
    const s = cfg.styles || {};

    const root = document.documentElement;
    const accent = s.accentColor || s.borderColor || '#57D6C4';
    const bg = s.bgColor || '#191D21';
    if (window.WidgetStyleBridge) WidgetStyleBridge.apply({
      bg: bg, border: s.borderColor || accent, accent: accent, glow: s.glowIntensity,
      font: s.fontFamily, radius: s.borderRadius, opacity: s.bgOpacity, borderWidth: s.borderWidth
    });

    const bgGrad = s.bgGradient || '#0B0D0F';
    const opacity = (s.bgOpacity !== undefined ? s.bgOpacity : 92) / 100;

    let r = 25, g = 29, b = 33;
    if (bg.startsWith('#') && bg.length >= 7) {
      r = parseInt(bg.slice(1, 3), 16);
      g = parseInt(bg.slice(3, 5), 16);
      b = parseInt(bg.slice(5, 7), 16);
    }
    const rgbaBg = `rgba(${r}, ${g}, ${b}, ${opacity})`;

    // Limpiar posibles propiedades inline heredadas en <html> para no bloquear Tema × Forma × Overrides
    ['--tk-accent', '--tk-bg', '--tk-bg-gradient', '--tk-border', '--tk-glow', '--tk-top-bg', '--tk-top-border', '--tk-goal'].forEach((p) => {
      root.style.removeProperty(p);
    });

    // Variables funcionales y colores semánticos por plataforma
    root.style.setProperty('--tk-speed', `${cfg.speed || 45}s`);
    root.style.setProperty('--tk-font-size', `${s.fontSize || 13}px`);
    root.style.setProperty('--tk-follow', s.followColor || '#F43F5E');
    root.style.setProperty('--tk-sub', s.subColor || '#A78BFA');
    const panelBg = (window.OSSContrast && OSSContrast.themeBackground()) || '#121518';
    const safeColor = (value, fallback) => (window.OSSContrast
      ? OSSContrast.ensureReadable(value || fallback, panelBg)
      : (value || fallback));
    root.style.setProperty('--tk-resub', safeColor(s.resubColor, '#818CF8'));
    root.style.setProperty('--tk-bits', safeColor(s.bitsColor, '#FBBF24'));
    root.style.setProperty('--tk-top-bits', safeColor(s.topBitsColor, '#F59E0B'));
    root.style.setProperty('--tk-raid', safeColor(s.raidColor, '#38BDF8'));
    root.style.setProperty('--tk-tip', safeColor(s.tipColor, '#10B981'));
    root.style.setProperty('--tk-kofi', safeColor(s.kofiColor, '#29ABE2'));
    root.style.setProperty('--tk-paypal', safeColor(s.paypalColor, '#268DCA'));
    root.style.setProperty('--tk-bmc', safeColor(s.bmcColor, '#FFDD00'));

    const topBg = s.topTierBgColor || '#121518';
    const topOpacity = (s.topTierBgOpacity !== undefined ? s.topTierBgOpacity : 88) / 100;
    let tr = 18, tg = 21, tb = 24;
    if (topBg.startsWith('#') && topBg.length >= 7) {
      tr = parseInt(topBg.slice(1, 3), 16);
      tg = parseInt(topBg.slice(3, 5), 16);
      tb = parseInt(topBg.slice(5, 7), 16);
    }
    const rgbaTopBg = `rgba(${tr}, ${tg}, ${tb}, ${topOpacity})`;
    root.style.setProperty('--tk-top-glow', `${s.topTierGlow !== undefined ? s.topTierGlow : 15}px`);
    root.style.setProperty('--tk-top-font-size', `${s.topTierFontSize || 12}px`);
    root.style.setProperty('--tk-top-spacing', `${s.topTierSpacing || 8}px`);

    const activeShape = window.OSS_WIDGET_SHAPE || s.shape || 'rounded';
    bottomTier.className = 'ticker-bottom-tier';
    if (!document.body.hasAttribute('data-theme-shape')) {
      bottomTier.classList.add(`shape-${activeShape}`);
    }
    if (!hasManagedAppearance()) {
      bottomTier.classList.add(`bg-${s.bgType || 'glass'}`);
      bottomTier.classList.add(`border-${s.borderStyle || 'left_neon'}`);
      bottomTier.classList.add(`font-${s.fontFamily || 'rajdhani'}`);
    }
    if (window.OSSTheme && typeof window.OSSTheme.reapplyShape === 'function') {
      window.OSSTheme.reapplyShape();
    }

    if (cfg.pauseOnHover) {
      bottomTier.classList.add('pause-on-hover');
    }

    wrapper.className = 'ticker-main-wrapper';
    wrapper.classList.add(`mode-${cfg.layoutMode || 'two_tier'}`);

    const guard = 'body:not([data-theme]):not([data-theme-shape]):not([data-oss-override])';
    if (customStyleTag) {
      customStyleTag.textContent = `
        ${guard} {
          --tk-accent: ${accent};
          --tk-bg: ${rgbaBg};
          --tk-bg-gradient: ${bgGrad};
          --tk-border: ${s.borderColor || accent};
          --tk-glow: ${s.glowIntensity !== undefined ? s.glowIntensity : 35}px;
          --tk-goal: ${safeColor(s.goalColor, accent)};
          --tk-top-bg: ${rgbaTopBg};
          --tk-top-border: ${s.topTierBorderColor || 'rgba(255, 255, 255, 0.14)'};
        }
        ${s.customCSS || ''}
      `;
    }

    renderTopTier();
    renderBottomTier();
    adjustPreviewScale();
  }

  window.addEventListener('oss:widget-appearance', () => {
    renderTicker();
  });

  function adjustPreviewScale() {
    if (window.self !== window.top || window.location.search.includes('preview=true')) {
      document.body.classList.add('is-preview');
      const wrapper = document.getElementById('ticker-wrapper');
      if (wrapper) {
        const params = new URLSearchParams(window.location.search);
        const zoomParam = params.get('zoom');
        let sc = 1.0;
        if (zoomParam === 'fit') {
          const availW = window.innerWidth - 24;
          const naturalW = Math.max(wrapper.clientWidth, 520);
          sc = Math.min(1.0, Math.max(0.75, availW / naturalW));
        } else if (zoomParam) {
          sc = parseFloat(zoomParam) || 1.0;
        }
        wrapper.style.transform = sc !== 1.0 ? `scale(${sc.toFixed(2)})` : 'none';
        wrapper.style.transformOrigin = 'center center';
        wrapper.style.width = '100%';
        wrapper.style.maxWidth = '100%';
      }
    }
  }

  return {
    renderTicker,
    renderTopTier,
    renderBottomTier,
    adjustPreviewScale
  };
})();
