/**
 * Open Stream Suite — Motor FLIP de layout (el "OBS Move" de posiciones).
 * Anima suavemente cualquier cambio de posición/tamaño de los hooks
 * (cámaras, paneles, targets) al cambiar tema/forma/escena: mide antes,
 * muta, mide después y compensa con transform hasta volver a la identidad.
 * Respeta prefers-reduced-motion y body.no-animations.
 */
window.OSSFlip = (function () {
  'use strict';
  var SEL = '[data-oss-cam],[data-oss-panel],[data-oss-shape-target],[data-oss-bar]';
  var DUR = 450, EASE = 'cubic-bezier(.16,1,.3,1)';
  var first = null;

  function reduced() {
    return document.body.classList.contains('no-animations') ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  function capture(selector) {
    if (reduced()) { first = null; return; }
    first = new Map();
    document.querySelectorAll(selector || SEL).forEach(function (el) {
      first.set(el, el.getBoundingClientRect());
    });
  }
  function play(selector) {
    if (!first || reduced()) { first = null; return; }
    var prev = first; first = null;
    requestAnimationFrame(function () {
      document.querySelectorAll(selector || SEL).forEach(function (el) {
        var a = prev.get(el); if (!a) return;
        var b = el.getBoundingClientRect();
        var dx = a.left - b.left, dy = a.top - b.top;
        var sx = b.width ? a.width / b.width : 1, sy = b.height ? a.height / b.height : 1;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < .01 && Math.abs(sy - 1) < .01) return;
        el.animate([
          { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + sx + ',' + sy + ')', transformOrigin: 'top left' },
          { transform: 'translate(0,0) scale(1,1)', transformOrigin: 'top left' }
        ], { duration: DUR, easing: EASE });
      });
    });
  }
  function run(mutate, selector) { capture(selector); mutate(); play(selector); }
  return { capture: capture, play: play, run: run };
})();
