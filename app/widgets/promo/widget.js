// widgets/promo/widget.js — Coordinador y punto de entrada autónomo de Promo

(function() {

  window.OSSTheme.init('promo');
  // Apariencia unificada: aplica overrides guardados y activa el puente de
  // preview para que los controles independientes del inspector lleguen en vivo.
  if (window.OSSAppearance) {
    var eff = window.OSSAppearance.resolveEffective('widget:promo');
    if (eff && eff.overrides) window.OSSAppearance.applyOverrides(eff.overrides);
    window.OSSAppearance.enablePreviewBridge('widget:promo', function (preview) {
      if (window.OSSTheme && (preview.theme !== undefined || preview.shape !== undefined)) {
        window.OSSTheme.apply(preview.theme, preview.shape, { explicit: true });
      }
      if (preview.overrides !== undefined) window.OSSAppearance.applyOverrides(preview.overrides);
    });
  }
  function init() {
    if (window.ShoutoutNetwork) {
      window.ShoutoutNetwork.connectWS();
      window.ShoutoutNetwork.checkPreviewMode();
    }
  }

  // Compatibilidad hacia atrás con llamadas externas
  window.showShoutout = function(data) {
    if (window.ShoutoutRenderer) {
      window.ShoutoutRenderer.showShoutout(data);
    }
  };

  if (window.ShoutoutStyles && window.ShoutoutRenderer && window.ShoutoutNetwork) {
    init();
  } else {
    const basePath = (function() {
      const scripts = document.querySelectorAll('script');
      for (const s of scripts) {
        if (s.src && s.src.includes('promo/widget.js')) {
          return s.src.replace(/widget\.js(\?.*)?$/, 'js/');
        }
      }
      return '/widgets/promo/js/';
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
      loadScript('styles.js'),
      loadScript('render.js'),
      loadScript('network.js')
    ]).then(init).catch(err => console.error('Error cargando submódulos de Promo:', err));
  }
})();

