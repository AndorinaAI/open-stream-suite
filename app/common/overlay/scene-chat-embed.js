/**
 * Sincroniza en tiempo real la apariencia completa de la escena padre
 * (`theme`, `shape`, `archetype` y `overrides`) con el chat embebido (`?embed=1`).
 * El iframe aplica los cambios vía postMessage sin recargar ni perder mensajes.
 */
(function () {
  'use strict';

  function getFrames() {
    return Array.prototype.slice.call(document.querySelectorAll('iframe.scene-chat-embed'));
  }

  function buildPayload() {
    var overrides = {};
    if (window.OSSAppearance && typeof window.OSSAppearance.currentOverrides === 'function') {
      overrides = window.OSSAppearance.currentOverrides();
    }
    return {
      type: 'oss:theme',
      embedded: true,
      scene: document.body ? (document.body.getAttribute('data-scene') || null) : null,
      theme: document.body ? (document.body.getAttribute('data-theme') || null) : null,
      shape: document.body ? (document.body.getAttribute('data-theme-shape') || null) : null,
      archetype: document.body ? (document.body.getAttribute('data-theme-archetype') || null) : null,
      overrides: overrides
    };
  }

  function sendToFrame(frame) {
    try {
      if (frame && frame.contentWindow) {
        frame.contentWindow.postMessage(buildPayload(), '*');
      }
    } catch (e) {}
  }

  function broadcastAll() {
    getFrames().forEach(sendToFrame);
  }

  getFrames().forEach(function (frame) {
    frame.addEventListener('load', function () {
      sendToFrame(frame);
    });
  });

  // Handshake determinista: cuando el iframe `?embed=1` arranca, avisa con
  // `oss:embed-ready` y recibe al instante la apariencia exacta de su escena.
  window.addEventListener('message', function (ev) {
    try {
      if (ev.data && ev.data.type === 'oss:embed-ready') {
        broadcastAll();
      }
    } catch (e) {}
  });

  window.addEventListener('oss:themechange', broadcastAll);
  window.addEventListener('oss:appearancechange', broadcastAll);

  if (document.body && typeof MutationObserver !== 'undefined') {
    new MutationObserver(broadcastAll).observe(document.body, {
      attributes: true,
      attributeFilter: [
        'data-theme',
        'data-theme-shape',
        'data-theme-archetype',
        'data-oss-override',
        'style'
      ]
    });
  }

  setTimeout(broadcastAll, 150);
  setTimeout(broadcastAll, 500);
})();
