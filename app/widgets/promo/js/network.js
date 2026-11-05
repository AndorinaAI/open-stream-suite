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

        if (
          data.type === 'appearance_change' ||
          (data.type === 'theme_change' && data.theme) ||
          (data.type === 'widget_theme_change' && (!data.id || data.id === window.OSS_WIDGET_ID))
        ) {
          window.OSSTheme.handleMessage(data);
          return;
        }
        if (data.type === 'shoutout' || data.type === 'promo') {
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
            promo_type: 'product',
            title: 'Pegatinas Holográficas Maker',
            subtitle: 'Vinilo troquelado impermeable para portátil',
            price: '3.50€',
            link: 'https://twitch.tv/andorina',
            message: '¡Nuevos diseños disponibles este mes!',
            show_qr: true,
            soundChime: false,
            duration: 600000
          });
        }
      }, 250);
    }
  }
};

