/**
 * ====================================================================
 * OPEN STREAM SUITE — SDK JS PÚBLICO PARA CREADORES (AISLAMIENTO TOTAL)
 * ====================================================================
 * Permite programar Escenas (`OSSScene.init`) y Widgets (`OSSWidget.init`)
 * sin conocer ningún otro pack, escena o archivo interno del núcleo.
 *
 * Uso en una Escena:
 *   <link rel="stylesheet" href="/common/oss-sdk.css">
 *   <script src="/common/oss-sdk.js"></script>
 *   <script>OSSScene.init({ id: 'mi_escena' });</script>
 *
 * Uso en un Widget:
 *   <link rel="stylesheet" href="/common/oss-sdk.css">
 *   <script src="/common/oss-sdk.js"></script>
 *   <script>
 *     OSSWidget.init({
 *       id: 'mi_widget',
 *       onConfig(settings) { ... },
 *       onEvent(event) { ... }
 *     });
 *   </script>
 */
(function () {
  'use strict';

  function loadScriptOnce(src, checkFn) {
    if (checkFn && checkFn()) return Promise.resolve();
    return new Promise(function (resolve) {
      var existing = document.querySelector('script[data-oss-sdk-dep="' + src + '"]');
      if (existing) {
        existing.addEventListener('load', function () { resolve(); }, { once: true });
        existing.addEventListener('error', function () { resolve(); }, { once: true });
        return;
      }
      var s = document.createElement('script');
      s.src = src;
      s.setAttribute('data-oss-sdk-dep', src);
      s.onload = function () { resolve(); };
      s.onerror = function () { resolve(); };
      document.head.appendChild(s);
    });
  }

  function ensureCoreRuntime(mode) {
    return loadScriptOnce('/config.js', function () { return !!window.OSS_CONFIG; })
      .then(function () {
        return Promise.all([
          loadScriptOnce('/common/oss-shape.js', function () { return !!window.OSSShape; }),
          loadScriptOnce('/common/oss-skin.js', function () { return !!window.OSSSkin; }),
          loadScriptOnce('/common/oss-appearance.js', function () { return !!window.OSSAppearance; })
        ]);
      })
      .then(function () {
        if (mode === 'scene') {
          return loadScriptOnce('/common/overlay.js', function () { return !!window.OSSOverlay; });
        }
        return loadScriptOnce('/common/theme-bootstrap.js', function () { return !!window.ThemeBootstrap; })
          .then(function () {
            return loadScriptOnce('/common/widget-theme.js', function () { return !!window.OSSTheme; });
          });
      });
  }

  function applyDeclarativeFields(values, root) {
    if (!values || typeof values !== 'object') return;
    var container = root || document;
    var nodes = container.querySelectorAll('[data-oss-field]');
    nodes.forEach(function (el) {
      var key = el.getAttribute('data-oss-field');
      if (!key || !Object.prototype.hasOwnProperty.call(values, key)) return;
      var val = values[key];
      if (typeof val === 'boolean') {
        el.style.display = val ? '' : 'none';
      } else if (Array.isArray(val)) {
        el.innerHTML = '';
        val.forEach(function (item) {
          var chip = document.createElement('span');
          chip.className = 'oss-field-item';
          chip.textContent = String(item);
          el.appendChild(chip);
        });
      } else if (val !== null && val !== undefined) {
        el.textContent = String(val);
      }
    });
  }

  var OSSScene = {
    init: function (options) {
      var opts = options || {};
      if (opts.id && document.body) {
        document.body.setAttribute('data-scene', opts.id);
      }
      if (opts.pack && document.body) {
        document.body.setAttribute('data-pack', opts.pack);
      }
      return ensureCoreRuntime('scene').then(function () {
        var cfg = window.OSS_CONFIG || {};
        var customScenes = cfg.customScenes || {};
        var sceneId = opts.id || (document.body && document.body.getAttribute('data-scene')) || '';
        if (sceneId && customScenes[sceneId]) {
          applyDeclarativeFields(customScenes[sceneId]);
        }
        if (typeof opts.onReady === 'function') {
          opts.onReady({
            config: cfg,
            channel: cfg.channel || {},
            appearance: window.OSSAppearance || null
          });
        }
      });
    }
  };

  var OSSWidget = {
    init: function (options) {
      var opts = options || {};
      var widgetId = String(opts.id || '').trim();
      if (!widgetId) {
        var m = (window.location.pathname || '').match(/\/widgets\/([^/]+)\//);
        if (m && m[1]) widgetId = m[1];
      }
      return ensureCoreRuntime('widget').then(function () {
        if (window.OSSTheme && widgetId) {
          window.OSSTheme.init(widgetId);
        }
        if (window.OSSAppearance && widgetId) {
          var eff = window.OSSAppearance.resolveEffective('widget:' + widgetId);
          window.OSSAppearance.applyOverrides(eff.overrides);
          window.OSSAppearance.enablePreviewBridge('widget:' + widgetId, function (preview) {
            if (window.OSSTheme && (preview.theme !== undefined || preview.shape !== undefined)) {
              window.OSSTheme.apply(preview.theme, preview.shape, { explicit: true });
            }
            if (preview.overrides !== undefined) {
              window.OSSAppearance.applyOverrides(preview.overrides);
            }
          });
        }

        // Cargar config funcional propia del widget y conectar WebSocket en vivo
        fetch('/api/widgets/config?id=' + encodeURIComponent(widgetId), { cache: 'no-store' })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (payload) {
            if (!payload) return;
            if (payload.appearanceState && window.OSSAppearance) {
              window.OSSAppearance.setState(payload.appearanceState);
              var eff2 = window.OSSAppearance.resolveEffective('widget:' + widgetId);
              window.OSSAppearance.applyOverrides(eff2.overrides);
            }
            var allWidgets = payload.widgets || payload.configs || {};
            var myCfg = allWidgets[widgetId] || payload.config || {};
            applyDeclarativeFields(myCfg);
            if (typeof opts.onConfig === 'function') opts.onConfig(myCfg, payload);
          })
          .catch(function () {});

        var wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        var wsUrl = wsProto + '//' + (window.location.host || 'localhost:8080') + '/ws';
        function connect() {
          var ws;
          try { ws = new WebSocket(wsUrl); } catch (e) { return; }
          ws.onmessage = function (ev) {
            try {
              var msg = JSON.parse(ev.data);
              if (msg.type === 'appearance_change' && window.OSSAppearance) {
                window.OSSAppearance.updateFromSocketPayload(msg);
                var eff = window.OSSAppearance.resolveEffective('widget:' + widgetId);
                if (window.OSSTheme) {
                  window.OSSTheme.apply(eff.theme, eff.shape, { explicit: !eff.inheritGlobal });
                }
                window.OSSAppearance.applyOverrides(eff.overrides);
              } else if (window.OSSTheme && (msg.type === 'theme_change' || (msg.type === 'widget_theme_change' && (!msg.id || msg.id === widgetId)))) {
                window.OSSTheme.handleMessage(msg);
              } else if (msg.type === 'widget_config_update' && (!msg.widget || msg.widget === widgetId)) {
                var nextCfg = msg.config || {};
                applyDeclarativeFields(nextCfg);
                if (typeof opts.onConfig === 'function') opts.onConfig(nextCfg, msg);
              } else if (typeof opts.onEvent === 'function') {
                opts.onEvent(msg);
              }
            } catch (err) {}
          };
          ws.onclose = function () {
            setTimeout(connect, 2500);
          };
        }
        connect();
      });
    }
  };

  window.OSSScene = OSSScene;
  window.OSSWidget = OSSWidget;
  window.OSS = {
    version: '2.0.0',
    Scene: OSSScene,
    Widget: OSSWidget,
    applyFields: applyDeclarativeFields,
    get channel() { return ((window.OSS_CONFIG || {}).channel) || {}; },
    get appearance() { return window.OSSAppearance || null; }
  };
})();

