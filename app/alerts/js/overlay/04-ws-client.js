/**
 * app/alerts/js/overlay/04-ws-client.js
 * Conexión WebSocket al servidor local y despacho de eventos en tiempo real para OBS.
 */

/**
 * Tema nativo de packs (OSS): ?theme=<id> aplica el tema al overlay de alertas.
 * El WebSocket (theme_change / appearance_change) lo actualiza en vivo.
 */
(function () {
  try {
    var t = new URLSearchParams(window.location.search).get('theme');
    if (t) document.body.setAttribute('data-theme', t);
  } catch (e) {}
})();

function jsonParse(str) {
  try { return JSON.parse(str); } catch (e) { return null; }
}

// Asignación de tema/forma/overrides de las alertas desde `/api/alerts/config`.
(function () {
  function applyFromPayload(cfg) {
    if (!cfg || !window.ThemeBootstrap) return false;
    return ThemeBootstrap.apply(cfg, 'alert');
  }

  try { applyFromPayload(window.OSS_CONFIG || {}); } catch (e) {}
  try {
    if (window.ThemeBootstrap) {
      ThemeBootstrap.load('/api/alerts/config').then(function (cfg) {
        if (cfg) applyFromPayload(cfg);
      });
    }
  } catch (e) {}

  // Puente de vista previa en vivo por postMessage desde `AppearanceInspector`
  if (window.OSSAppearance && typeof OSSAppearance.enablePreviewBridge === 'function') {
    OSSAppearance.enablePreviewBridge(null, function (payload) {
      if (!window.AlertShapes || AlertShapes.isLocked()) return;
      var tid = payload.targetId || 'alert:card';
      if (tid !== 'alert:card' && tid !== 'alert:banner' && tid !== 'global') return;
      var targetType = tid === 'alert:banner' ? 'banner' : (tid === 'alert:card' ? 'card' : (AlertShapes.visibleType() || 'card'));
      if (payload.theme !== undefined) {
        AlertShapes.setTheme(targetType, payload.theme || null, payload.inheritGlobal === false);
      }
      if (payload.shape !== undefined) {
        AlertShapes.set(targetType, payload.shape || null);
      }
      if (payload.overrides !== undefined) {
        AlertShapes.setOverrides(targetType, payload.overrides || {});
      }
      AlertShapes.applyAll(targetType);
    });
  }
})();

function connectWS() {
  const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${wsProtocol}//${window.location.host}/ws`;
  const ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    const ind = document.getElementById('ws-indicator');
    if (ind) {
      ind.style.opacity = '1';
      setTimeout(() => ind.style.opacity = '0', 2500);
    }
  };

  ws.onmessage = (event) => {
    try {
      const data = jsonParse(event.data);
      if (!data || data.type === 'system_status') return;

      if (data.type === 'appearance_change') {
        if (window.OSSAppearance && typeof OSSAppearance.handleAppearanceEvent === 'function') {
          OSSAppearance.handleAppearanceEvent(data);
        }
        if (window.AlertShapes && !AlertShapes.isLocked()) {
          if (data.scope === 'target' && (data.targetId === 'alert:card' || data.targetId === 'alert:banner')) {
            var tType = data.targetId === 'alert:banner' ? 'banner' : 'card';
            var eff = data.effective || {};
            AlertShapes.setTheme(tType, eff.theme || null, !eff.inheritGlobal);
            AlertShapes.set(tType, eff.shape || null);
            AlertShapes.setOverrides(tType, eff.overrides || {});
          } else {
            AlertShapes.syncFromAppearance();
          }
          var activeVis = AlertShapes.visibleType() || (data.targetId === 'alert:banner' ? 'banner' : 'card');
          AlertShapes.applyAll(activeVis);
        }
        return;
      }

      if (data.type === 'theme_change' && data.theme) {
        if (window.AlertShapes) {
          if (AlertShapes.isLocked()) return;
          AlertShapes.setGlobalTheme(data.theme, data.shape);
        }
        var visible = window.AlertShapes ? AlertShapes.visibleType() : null;
        if (!window.AlertShapes || !visible || !AlertShapes.isExplicit(visible)) {
          document.body.setAttribute('data-theme', data.theme);
          if (window.AlertShapes) {
            AlertShapes.applyAll(visible || 'card');
          } else if (window.OSSSkin) {
            window.OSSSkin.apply(data.theme);
          }
        }
        return;
      }

      if (data.type === 'alert_theme_change') {
        if (window.AlertShapes && AlertShapes.isLocked()) return;
        var shapeType = data.id === 'banner' ? 'banner' : 'card';
        if (window.AlertShapes) {
          AlertShapes.setTheme(shapeType, data.theme, data.explicit);
          AlertShapes.set(shapeType, data.shape);
          if (data.overrides !== undefined) {
            AlertShapes.setOverrides(shapeType, data.overrides || {});
          }
          var visibleNow = AlertShapes.visibleType();
          if (!visibleNow || visibleNow === shapeType) {
            AlertShapes.applyAll(shapeType);
          } else {
            AlertShapes.apply(shapeType, data.shape);
          }
        } else if (window.OSSShape) {
          var targetId = data.id === 'banner' ? 'banner-alert-root' : 'alert-card';
          var el = document.getElementById(targetId);
          if (data.shape) window.OSSShape.apply(el, data.shape);
          else window.OSSShape.clear(el);
        }
        return;
      }

      if (data.type === 'explode_emotes') {
        if (window.ParticleEngine) {
          window.ParticleEngine.explode(data.emoji || '🎉', data.count || 45);
        }
        return;
      }

      if (data.type === 'sound' && data.sound_url) {
        const snd = new Audio(data.sound_url);
        snd.volume = typeof data.volume === 'number' ? data.volume : 0.8;
        snd.play().catch(() => {});
        return;
      }

      if (window.AlertQueue) {
        window.AlertQueue.push(data);
      }
    } catch (e) {
      console.warn('Error procesando evento WS de alerta:', e);
    }
  };

  ws.onclose = () => {
    setTimeout(connectWS, 2500);
  };
}

window.addEventListener('DOMContentLoaded', () => {
  const params = new URLSearchParams(window.location.search);
  const isExplicitPreview = params.get('preview') === 'true';
  if (isExplicitPreview || typeof window.obsstudio === 'undefined') {
    document.documentElement.classList.add('preview-mode');
    document.body.classList.add('preview-mode');
  }
  if (isExplicitPreview) {
    const mode = params.get('mode') === 'banner' ? 'banner' : 'card';
    const cardEl = document.getElementById('alert-card');
    const bannerEl = document.getElementById('banner-alert-root');
    if (mode === 'banner' && bannerEl) {
      if (cardEl) {
        cardEl.classList.remove('visible');
        cardEl.style.display = 'none';
      }
      bannerEl.style.display = 'flex';
      bannerEl.classList.add('visible');
      const bIcon = document.getElementById('banner-icon-container');
      const bBadge = document.getElementById('banner-alert-badge');
      const bTitle = document.getElementById('banner-alert-title');
      const bUser = document.getElementById('banner-alert-user');
      const bMsg = document.getElementById('banner-alert-msg');
      if (bIcon && !bIcon.innerHTML.trim()) {
        bIcon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z"/></svg>';
      }
      if (bBadge) bBadge.textContent = 'SUSCRIPCIÓN';
      if (bTitle) bTitle.textContent = '¡NUEVO SUSCRIPTOR!';
      if (bUser) bUser.textContent = 'AndorinaDev';
      if (bMsg) bMsg.textContent = '«¡Gran directo, me encanta el diseño!»';
      if (window.AlertShapes) AlertShapes.applyAll('banner');
    } else if (cardEl) {
      if (bannerEl) {
        bannerEl.classList.remove('visible');
        bannerEl.style.display = 'none';
      }
      cardEl.style.display = 'flex';
      cardEl.classList.add('visible');
      const cIcon = document.getElementById('alert-icon');
      if (cIcon && !cIcon.innerHTML.trim()) {
        cIcon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>';
      }
      if (window.AlertShapes) AlertShapes.applyAll('card');
    }
  }
  connectWS();
});
