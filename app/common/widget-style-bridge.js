/**
 * Open Stream Suite — Puente de estilo libre -> capa de override.
 * Contrato v3: la edición independiente del usuario (config local del widget)
 * se publica como tokens --override-* en el body. Sin pack asignado estos
 * tokens son inertes (gana la base local); con pack, ganan porque --override-*
 * es el primer var() de la cascada. Así la edición independiente SOBREVIVE al
 * cambio de pack, sin CSS paralelo ni !important.
 */
window.WidgetStyleBridge = (function () {
  'use strict';
  var FONTS = {
    inter: "'Inter', sans-serif", outfit: "'Outfit', sans-serif",
    rajdhani: "'Rajdhani', sans-serif", orbitron: "'Orbitron', sans-serif",
    montserrat: "'Montserrat', sans-serif", poppins: "'Poppins', sans-serif",
    comfortaa: "'Comfortaa', cursive", quicksand: "'Quicksand', sans-serif",
    jetbrains_mono: "'JetBrains Mono', monospace", share_tech_mono: "'Share Tech Mono', monospace",
    teko: "'Teko', sans-serif", press_start_2p: "'Press Start 2P', cursive",
    cinzel: "'Cinzel', serif", bebas_neue: "'Bebas Neue', sans-serif",
    fira_code: "'Fira Code', monospace"
  };
  function set(name, val) {
    if (val === undefined || val === null || val === '') return;
    document.body.style.setProperty(name, val);
  }
  // Valores de fábrica: NO se publican como override (si no, el override
  // pisaría siempre al pack y rompería la portabilidad). Solo lo que el
  // usuario cambió respecto al defecto sobrevive como edición independiente.
  var FACTORY_BG = ['#191d21', '#0b0d0f'];
  var FACTORY_ACCENT = ['#57d6c4', '#38bdf8', '#ff783f'];
  var FACTORY_FONT = ['outfit', 'rajdhani', 'jetbrains_mono', 'inter'];
  function isFactory(list, v) { return list.indexOf(String(v).toLowerCase()) !== -1; }
  function apply(s) {
    if (!s) return;
    if (s.bg && !isFactory(FACTORY_BG, s.bg)) set('--override-panel-bg', s.bg);
    if (s.border && !isFactory(FACTORY_ACCENT, s.border)) set('--override-border-color', s.border);
    if (s.accent && !isFactory(FACTORY_ACCENT, s.accent)) set('--override-accent-primary', s.accent);
    if (s.borderWidth !== undefined && [2, 3].indexOf(s.borderWidth) === -1) set('--override-border-width', s.borderWidth + 'px');
    if (s.radius !== undefined) set('--override-panel-radius', s.radius + 'px');
    if (s.opacity !== undefined && [94, 92, 88, 100].indexOf(s.opacity) === -1) set('--override-panel-opacity', s.opacity + '%');
    if (s.font && !isFactory(FACTORY_FONT, s.font)) set('--override-font-body', FONTS[s.font] || s.font);
    if (s.glow !== undefined && s.glow > 0 && [35, 40].indexOf(s.glow) === -1) {
      var c = s.accent || s.border || '#57D6C4';
      set('--override-glow', '0 0 ' + Math.round(s.glow * 0.4) + 'px ' + c);
    }
  }
  function clear() {
    ['--override-panel-bg','--override-border-color','--override-accent-primary',
     '--override-border-width','--override-panel-radius','--override-panel-opacity',
     '--override-font-body','--override-glow'].forEach(function (n) {
      document.body.style.removeProperty(n);
    });
  }
  return { apply: apply, clear: clear, fonts: FONTS };
})();
