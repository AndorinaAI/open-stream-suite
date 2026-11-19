/**
 * Open Stream Suite — Motor de formas genéricas para widgets y alertas.
 * Contrato v3: la forma se publica como TOKENS (--shape-panel-radius/clip)
 * sobre el target, SIN !important. La capa única oss-skin.css los consume y
 * los interpola (morphing). El override del usuario sigue ganando porque
 * --override-* es el primer var() de la cascada.
 */
window.OSSShape = (function () {
  var SHAPES = {
    rounded:  { radius: '8px' },
    box:      { radius: '2px' },
    bubble:   { radius: '20px 20px 20px 4px' },
    scifi:    { radius: '0', clip: 'polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 14px 100%, 0 calc(100% - 14px))' },
    pill:     { radius: '9999px' },
    arcade:   { radius: '0' },
    tag:      { radius: '0', clip: 'polygon(0 0, calc(100% - 16px) 0, 100% 16px, 100% 100%, 0 100%)' },
    slant:    { radius: '0', clip: 'polygon(14px 0, 100% 0, calc(100% - 14px) 100%, 0 100%)' },
    soft_card:{ radius: '18px' }
  };

  // Igualar nº de vértices para que clip-path interpole (morphing suave).
  function normClip(value, n) {
    n = n || 24;
    if (!value || value === 'none') {
      var r = ['0 0', '100% 0', '100% 100%', '0 100%'];
      while (r.length < n) r.push(r[r.length - 1]);
      return 'polygon(' + r.join(', ') + ')';
    }
    if (value.indexOf('polygon(') !== 0) return value;
    var inner = value.slice(8, -1), depth = 0, cur = '', pts = [];
    for (var i = 0; i < inner.length; i++) {
      var ch = inner[i];
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) { pts.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    if (cur.trim()) pts.push(cur.trim());
    while (pts.length < n) pts.push(pts[pts.length - 1]);
    return 'polygon(' + pts.slice(0, n).join(', ') + ')';
  }

  function clear(el) {
    if (!el) return;
    try {
      var saved = JSON.parse(el.dataset.ossShapeSaved || '{}');
      Object.keys(saved).forEach(function (prop) {
        el.style.setProperty(prop, saved[prop] || '');
      });
    } catch (e) {}
    delete el.dataset.ossShapeSaved;
    el.removeAttribute('data-oss-shape');
  }

  function apply(el, shape) {
    if (!el) return false;
    clear(el);
    if (!shape || !SHAPES[shape]) return false;
    var def = SHAPES[shape], saved = {};
    var tokens = { '--shape-panel-radius': def.radius || '0' };
    if (def.clip) tokens['--shape-panel-clip'] = normClip(def.clip);
    Object.keys(tokens).forEach(function (prop) {
      saved[prop] = el.style.getPropertyValue(prop);
      el.style.setProperty(prop, tokens[prop]); // sin !important
    });
    el.dataset.ossShapeSaved = JSON.stringify(saved);
    el.setAttribute('data-oss-shape', shape);
    return true;
  }

  return { apply: apply, clear: clear, shapes: Object.keys(SHAPES) };
})();
