// widgets/chat/widget.js — Coordinador y punto de entrada modular del chat
// Soporta dos modos limpios y aislados:
//   1. Embebido en escena (`?embed=1`): esclavo visual puro de la escena padre.
//   2. Widget independiente (`/widgets/chat/index.html`): miembro autónomo `widget:chat`.

(function () {
  'use strict';

  const urlParams = new URLSearchParams(window.location.search);
  const isEmbedded = urlParams.get('embed') === '1';
  window.__OSS_CHAT_EMBEDDED__ = isEmbedded;

  function applyEmbeddedSceneAppearance(payload) {
    if (!payload) return;
    const theme = payload.theme || null;
    const shape = (payload.shape && payload.shape !== 'original') ? payload.shape : null;
    const archetype = payload.archetype || null;

    if (theme) document.body.setAttribute('data-theme', theme);
    else document.body.removeAttribute('data-theme');

    if (window.OSSSkin && typeof window.OSSSkin.apply === 'function') {
      window.OSSSkin.apply(theme, archetype, shape);
    } else if (archetype) {
      document.body.setAttribute('data-theme-archetype', archetype);
    }

    if (window.OSSAppearance && typeof window.OSSAppearance.applyOverrides === 'function') {
      window.OSSAppearance.applyOverrides(payload.overrides || {});
    }
  }

  if (isEmbedded) {
    document.body.classList.add('embedded');
    document.body.setAttribute('data-oss-embedded', '1');
    document.body.setAttribute('data-oss-widget', 'chat');
    window.OSS_WIDGET_ID = 'chat';

    window.addEventListener('message', function (e) {
      if (!e.data) return;
      if (e.data.type === 'oss:theme' || e.data.type === 'oss:appearance-preview') {
        applyEmbeddedSceneAppearance(e.data);
      }
    });

    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'oss:embed-ready' }, '*');
      }
    } catch (err) {}
  } else {
    window.OSSTheme.init('chat');
    if (window.OSSAppearance) {
      const eff = window.OSSAppearance.resolveEffective('widget:chat');
      if (eff && eff.overrides) {
        window.OSSAppearance.applyOverrides(eff.overrides);
      }
      window.OSSAppearance.enablePreviewBridge('widget:chat', function (preview) {
        if (window.OSSTheme && (preview.theme !== undefined || preview.shape !== undefined)) {
          window.OSSTheme.apply(preview.theme, preview.shape, { explicit: true });
        }
        if (preview.overrides !== undefined) {
          window.OSSAppearance.applyOverrides(preview.overrides);
        }
      });
    }
    window.addEventListener('message', function (e) {
      if (!e.data || e.data.type !== 'oss:theme') return;
      if (window.OSSTheme) {
        window.OSSTheme.apply(e.data.theme || null, e.data.shape || null, { global: true });
      }
      if (e.data.overrides && window.OSSAppearance) {
        window.OSSAppearance.applyOverrides(e.data.overrides);
      }
    });
  }

  async function init() {
    if (window.ParticleEngine && typeof window.ParticleEngine.init === 'function') {
      window.ParticleEngine.init('particle-canvas');
    }

    if (window.ChatNetwork && window.ChatRenderer) {
      await window.ChatNetwork.fetchInitialConfig();

      if (urlParams.get('preview') === 'true') {
        document.body.classList.add('is-preview');
        window.ChatRenderer.renderMessage('AndorinaDev', '#EF4444', '¡Bienvenidos al stream! 🎮', '', 'broadcaster/1');
        window.ChatRenderer.renderMessage('MakerFan', '#F59E0B', '¿Qué filamento usas para esa pieza? ⭐', '', 'subscriber/6');
        window.ChatRenderer.renderMessage('AlexTech', '#38BDF8', '¡Nuevo seguidor por aquí, qué buena pinta! 💜', '', 'follower/1');
        window.ChatRenderer.renderMessage('AnonUser', '#94A3B8', 'Hola a todos, probando el chat sin lag 👤', '', '');
      }

      if (isEmbedded) {
        try {
          if (window.parent && window.parent !== window) {
            window.parent.postMessage({ type: 'oss:embed-ready' }, '*');
          }
        } catch (err) {}
      }

      window.ChatNetwork.connectTwitchIRC();
      window.ChatNetwork.connectLocalWS();
    }
  }

  window.applyChatConfig = function (cfg) {
    if (window.ChatStyles) window.ChatStyles.applyChatConfig(cfg);
  };
  window.renderChatMessage = function (...args) {
    if (window.ChatRenderer) window.ChatRenderer.renderMessage(...args);
  };

  if (window.ChatStyles && window.ChatParser && window.ChatRenderer && window.ChatNetwork) {
    if (document.readyState === 'loading') {
      window.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  } else {
    const basePath = (function () {
      const scripts = document.querySelectorAll('script');
      for (const s of scripts) {
        if (s.src && s.src.includes('chat/widget.js')) {
          return s.src.replace(/widget\.js(\?.*)?$/, 'js/');
        }
      }
      return '/widgets/chat/js/';
    })();

    function loadScript(file) {
      return new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = basePath + file + '?v=50';
        s.onload = resolve;
        s.onerror = reject;
        document.head.appendChild(s);
      });
    }

    Promise.all([
      loadScript('particles.js'),
      loadScript('styles.js'),
      loadScript('parser.js'),
      loadScript('render.js'),
      loadScript('network.js')
    ]).then(() => {
      if (document.readyState === 'loading') {
        window.addEventListener('DOMContentLoaded', init);
      } else {
        init();
      }
    }).catch(err => console.error('Error cargando submódulos de Chat:', err));
  }
})();
