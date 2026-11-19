/**
 * app/widgets/promo/js/network.js
 * Conexión WebSocket para recibir eventos de promoción y cambios de apariencia en vivo.
 */

window.ShoutoutNetwork = {
  ws: null,

  connectWS() {
    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${wsProtocol}//${window.location.host}/ws`;
    this.ws = new WebSocket(wsUrl);

    this.ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);

        // Estilos independientes en vivo: al guardar en el panel llega el
        // config y se re-aplica la apariencia al widget (misma cascada).
        if ((data.type === 'widgets_config_update' || data.type === 'widgets_config_updated') && data.config) {
          const my = data.config['promo'];
          if (my && window.ShoutoutStyles) {
            window.ShoutoutStyles.applyPromoStyles(my.styles || {});
            if (window.OSSTheme && OSSTheme.reapplyShape) OSSTheme.reapplyShape();
          }
          return;
        }

        if (
          data.type === 'appearance_change' ||
          (data.type === 'theme_change' && data.theme) ||
          (data.type === 'widget_theme_change' && (!data.id || data.id === window.OSS_WIDGET_ID))
        ) {
          window.OSSTheme.handleMessage(data);
          return;
        }
        if (data.type === 'promo') {
          if (window.ShoutoutRenderer) {
            window.ShoutoutRenderer.showShoutout(data);
          }
        }
      } catch (e) {}
    };

    this.ws.onclose = () => {
      setTimeout(() => this.connectWS(), 3000);
    };
  },

  checkPreviewMode() {
    if (window.location.search.includes('preview=true')) {
      // El preview debe reflejar los estilos GUARDADOS (no los de fábrica).
      fetch('/api/widgets/config', { headers: { 'Accept': 'application/json' } })
        .then(r => r.ok ? r.json() : null)
        .catch(() => null)
        .then(cfg => {
          const styles = (cfg && cfg.promo && cfg.promo.styles) || {};
          if (window.ShoutoutStyles) window.ShoutoutStyles.applyPromoStyles(styles);
          setTimeout(() => {
            if (window.ShoutoutRenderer) {
              window.ShoutoutRenderer.showShoutout({
                promo_type: 'product',
                title: 'Pegatinas Holográficas Maker',
                subtitle: 'Vinilo troquelado impermeable para portátil',
                price: '3.50€',
                link: 'https://twitch.tv/andorina',
                message: '¡Nuevos diseños disponibles este mes!',
                show_qr: true,
                soundChime: false,
                duration: 600000,
                styles: styles
              });
            }
          }, 250);
        });
    }
  }
};

