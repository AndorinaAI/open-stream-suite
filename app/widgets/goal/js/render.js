// widgets/goal/js/render.js - Motor de renderizado visual y barras de progreso de metas

window.GoalRenderer = (function() {
  function hexToRgba(hex, alpha = 1) {
    let c = String(hex || '#57D6C4').replace('#', '');
    if (c.length === 3) c = c.split('').map(x => x + x).join('');
    const num = parseInt(c, 16);
    if (isNaN(num)) return `rgba(87, 214, 196, ${alpha})`;
    return `rgba(${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}, ${alpha})`;
  }

  function escapeHtml(val) {
    if (val === null || val === undefined) return '';
    return String(val).replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  function formatSubtext(format, current, target, pct) {
    if (!format) return `${pct}% COMPLETADO`;
    return format
      .replace(/{current}/g, current)
      .replace(/{target}/g, target)
      .replace(/{remaining}/g, Math.max(0, target - current))
      .replace(/{pct}/g, pct);
  }

  function ensureGoalStyleTag() {
    let el = document.getElementById('goal-custom-css');
    if (!el) {
      el = document.createElement('style');
      el.id = 'goal-custom-css';
      document.head.appendChild(el);
    }
    return el;
  }

  function renderGoal(goalState, currentRotationIndex) {
    const card = document.getElementById('goal-card');
    const itemsContainer = document.getElementById('goal-items-container');
    if (!card || !itemsContainer) return false;

    const s = goalState.styles || {};
    const accent = s.accentColor || s.borderColor || '#57D6C4';
    const barStart = s.barColorStart || accent;
    const barEnd = s.barColorEnd || '#38BDF8';
    const glow = s.glowIntensity !== undefined ? s.glowIntensity : 40;
    if (window.WidgetStyleBridge) WidgetStyleBridge.apply({
      bg: s.bgColor, border: s.borderColor || accent, accent: accent, glow: glow,
      font: s.fontFamily, radius: s.borderRadius, opacity: s.bgOpacity, borderWidth: s.borderWidth
    });

    const barPattern = s.barPattern || 'smooth';
    const barHeight = s.barHeight || 'medium';

    // Limpiar estilos inline antiguos sobre #goal-card para no bloquear Tema × Forma × Overrides
    card.removeAttribute('style');

    const fontMap = {
      'outfit': "'Outfit', sans-serif",
      'inter': "'Inter', sans-serif",
      'rajdhani': "'Rajdhani', sans-serif",
      'orbitron': "'Orbitron', sans-serif",
      'space_grotesk': "'Space Grotesk', sans-serif",
      'arcade': "'Press Start 2P', monospace",
      'fredoka': "'Fredoka', sans-serif",
      'montserrat': "'Montserrat', sans-serif"
    };
    const chosenFont = fontMap[s.fontFamily || 'outfit'] || fontMap['outfit'];

    const bgOpacity = s.bgOpacity !== undefined ? (s.bgOpacity / 100) : 0.94;
    let bgRule = '';
    if (s.bgType === 'transparent') {
      bgRule = 'background: transparent; backdrop-filter: none; -webkit-backdrop-filter: none;';
    } else if (s.bgType === 'solid') {
      bgRule = `background: ${s.bgColor || '#191D21'}; backdrop-filter: none; -webkit-backdrop-filter: none;`;
    } else if (s.bgType === 'gradient') {
      const c1 = hexToRgba(s.bgColor || '#191D21', bgOpacity);
      const c2 = hexToRgba(s.bgGradient || '#0B0D0F', bgOpacity);
      bgRule = `background: linear-gradient(135deg, ${c1}, ${c2}); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);`;
    } else {
      bgRule = `background: ${hexToRgba(s.bgColor || '#191D21', bgOpacity)}; backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);`;
    }

    const bWidth = s.borderWidth !== undefined ? s.borderWidth : 3;
    const bColor = s.borderColor || accent;
    const bStyle = s.borderStyle || 'left_neon';
    let borderRule = `border-color: ${bColor};`;

    card.classList.remove('border-none', 'border-left_neon', 'border-all_neon', 'border-tech_corners');
    if (bStyle === 'none') {
      card.classList.add('border-none');
    } else if (bStyle === 'left_neon') {
      card.classList.add('border-left_neon');
      borderRule += ` border-left-width: ${bWidth}px; border-right-width: 1px; border-top-width: 1px; border-bottom-width: 1px;`;
    } else if (bStyle === 'all_neon') {
      card.classList.add('border-all_neon');
      borderRule += ` border-width: ${bWidth}px;`;
    } else if (bStyle === 'tech_corners') {
      card.classList.add('border-tech_corners');
      borderRule += ` border-width: ${Math.max(1, bWidth)}px;`;
    }

    const glowAlpha = Math.min(0.9, (glow / 100) * 0.7);
    const shadowRule = `box-shadow: 0 10px 30px rgba(0, 0, 0, 0.6), 0 0 ${glow * 0.4}px ${hexToRgba(bColor, glowAlpha)};`;

    card.classList.remove('shape-rounded', 'shape-scifi', 'shape-arcade', 'shape-pill', 'shape-slant', 'shape-soft_card', 'shape-box', 'shape-bubble', 'shape-tag');
    const activeShape = window.OSS_WIDGET_SHAPE || s.shape || 'rounded';
    if (!document.body.hasAttribute('data-theme-shape')) {
      card.classList.add(`shape-${activeShape}`);
    }

    // Reglas por defecto solo activas cuando NO hay Tema, Forma ni Overrides asignados (Cero !important)
    const guard = 'body:not([data-theme]):not([data-theme-shape]):not([data-oss-override])';
    const styleEl = ensureGoalStyleTag();
    styleEl.textContent = `
      ${guard} #goal-card {
        --goal-accent: ${accent};
        --goal-bar-start: ${barStart};
        --goal-bar-end: ${barEnd};
        --goal-glow-color: ${hexToRgba(barStart, (glow / 100) * 0.8)};
        font-family: ${chosenFont};
        ${bgRule}
        ${borderRule}
        ${shadowRule}
      }
      ${s.customCSS || ''}
    `;

    let goalsList = (goalState.goals || []).filter(g => g.active !== false);
    if (goalsList.length === 0) {
      goalsList = [{
        id: 'default',
        title: goalState.title || 'OBJETIVO',
        current: goalState.current || 0,
        target: goalState.target || 100,
        prefix: goalState.prefix || '',
        suffix: goalState.suffix || '',
        subtextFormat: goalState.subtextFormat || '{pct}% COMPLETADO',
        color: accent,
        barColorStart: barStart,
        barColorEnd: barEnd,
        icon: '🎯'
      }];
    }

    const mode = goalState.displayMode || 'stacked';
    let displayedGoals = [];

    if (mode === 'single') {
      const single = goalsList.find(g => g.id === goalState.activeGoalId) || goalsList[0];
      displayedGoals = [single];
    } else if (mode === 'rotative') {
      if (currentRotationIndex >= goalsList.length) currentRotationIndex = 0;
      displayedGoals = [goalsList[currentRotationIndex] || goalsList[0]];
    } else {
      displayedGoals = goalsList;
    }

    itemsContainer.innerHTML = '';
    let anyCompleted = false;

    displayedGoals.forEach((g) => {
      const curr = Math.max(0, parseInt(g.current, 10) || 0);
      const targ = Math.max(1, parseInt(g.target, 10) || 100);
      const pct = Math.min(100, Math.round((curr / targ) * 100));
      const isCompleted = curr >= targ;
      if (isCompleted) anyCompleted = true;

      const itemDiv = document.createElement('div');
      itemDiv.className = `goal-item ${isCompleted ? 'goal-completed' : ''}`;

      const icon = g.icon || '🎯';
      const prefix = g.prefix || '';
      const suffix = g.suffix || '';
      const customSubtext = formatSubtext(g.subtextFormat || '{pct}% COMPLETADO', curr, targ, pct);

      const gColor = window.OSSContrast
        ? OSSContrast.ensureReadable(g.color || accent, OSSContrast.themeBackground('#191D21'))
        : (g.color || accent);
      const gBarStart = g.barColorStart || barStart;
      const gBarEnd = g.barColorEnd || barEnd;

      // Solo se estampa color por ítem si la meta trae color PROPIO (edición
      // independiente). Sin él, manda el acento del pack vía tokens --oss-*.
      if (g.color) itemDiv.style.setProperty('--goal-item-color', gColor);
      if (g.barColorStart) itemDiv.style.setProperty('--goal-item-bar-start', gBarStart);
      if (g.barColorEnd) itemDiv.style.setProperty('--goal-item-bar-end', gBarEnd);

      itemDiv.innerHTML = `
        <div class="goal-item-header goal-top-row">
          <div class="goal-item-title-box goal-title-wrapper">
            <span class="goal-item-icon">${escapeHtml(icon)}</span>
            <span class="goal-item-title goal-title">${escapeHtml(g.title || 'META')}</span>
          </div>
          <div class="goal-item-count goal-count-label">
            <span class="count-curr">${escapeHtml(prefix)}${curr}${escapeHtml(suffix)}</span>
            <span class="count-div">/</span>
            <span class="count-target">${escapeHtml(prefix)}${targ}${escapeHtml(suffix)}</span>
          </div>
        </div>

        <div class="goal-track goal-progress-track bar-${escapeHtml(barHeight)}" data-oss-bar>
          <div class="goal-fill goal-progress-bar pattern-${escapeHtml(barPattern)}" style="width: ${pct}%;"></div>
        </div>

        <div class="goal-item-footer">
          <span class="goal-subtext">${escapeHtml(customSubtext)}</span>
          <span class="goal-pct">${pct}%</span>
        </div>
      `;

      itemsContainer.appendChild(itemDiv);
    });

    if (window.OSSTheme && typeof window.OSSTheme.reapplyShape === 'function') {
      window.OSSTheme.reapplyShape();
    }

    return anyCompleted;
  }

  return {
    hexToRgba,
    formatSubtext,
    renderGoal
  };
})();
