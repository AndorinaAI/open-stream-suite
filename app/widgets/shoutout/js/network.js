/**
 * app/widgets/shoutout/js/network.js
 * Conexión WebSocket para recibir eventos de shoutout y cambios de apariencia en vivo.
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
          const my = data.config['shoutout'];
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
        if (data.type === 'shoutout') {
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
      setTimeout(() => {
        if (window.ShoutoutRenderer) {
          window.ShoutoutRenderer.showShoutout({
            promo_type: 'shoutout',
            streamer: 'streameramigo',
            display_name: 'StreamerAmigo',
            game: 'Cacharreo & DIY Electronics',
            link: 'https://twitch.tv/streameramigo',
            message: '¡Pasaos a saludar a este crack!',
            show_qr: true,
            soundChime: false,
            duration: 600000
          });
        }
      }, 250);
    }
  }
};
