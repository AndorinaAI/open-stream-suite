
// Exponer en window para retrocompatibilidad total
window.cachedWidgetsConfig = cachedWidgetsConfig;
window.currentMiniAppWidget = currentMiniAppWidget;
window.activeMiniAppTab = activeMiniAppTab;
window.loadWidgetsConfig = loadWidgetsConfig;
window.renderWidgetsGrid = renderWidgetsGrid;
window.openWidgetMiniApp = openWidgetMiniApp;
window.closeWidgetMiniApp = closeWidgetMiniApp;
window.switchMiniAppTab = switchMiniAppTab;
window.renderMiniAppControls = renderMiniAppControls;
window.saveMiniAppControls = saveMiniAppControls;
window.renderMiniAppCodeEditor = renderMiniAppCodeEditor;
window.saveMiniAppCodeEditor = saveMiniAppCodeEditor;
window.closeMiniAppModal = closeMiniAppModal;
window.openWidgetDevGuideModal = openWidgetDevGuideModal;
window.openWidgetCssGuideModal = openWidgetCssGuideModal;

let currentPipZoom = 'fit';
const PIP_WIDGET_NATURAL_WIDTHS = {
  ticker: 700,
  shoutout: 640,
  promo: 640,
  goal: 540,
  timer: 500,
  chat: 460
};

function applyPipTransform() {
  const iframe = document.getElementById('miniapp-live-iframe');
  const wrap = iframe ? iframe.parentElement : null;
  if (!iframe || !wrap) return;

  let scale = 1.0;
  if (currentPipZoom === 'fit') {
    const availW = Math.max(240, wrap.clientWidth - 16);
    const wid = window.currentMiniAppWidget || 'timer';
    const natW = PIP_WIDGET_NATURAL_WIDTHS[wid] || 560;
    scale = Math.min(1.0, Math.max(0.5, availW / natW));
  } else {
    scale = parseFloat(currentPipZoom) || 1.0;
  }

  if (scale < 0.995) {
    iframe.style.width = (100 / scale).toFixed(2) + '%';
    iframe.style.height = (100 / scale).toFixed(2) + '%';
    iframe.style.transform = `scale(${scale.toFixed(4)})`;
    iframe.style.transformOrigin = 'center center';
  } else {
    iframe.style.width = '100%';
    iframe.style.height = '100%';
    iframe.style.transform = 'none';
  }
}

function setPipZoom(zoom) {
  currentPipZoom = zoom;
  ['100', '85', '75', '50', 'fit'].forEach(id => {
    const btn = document.getElementById('btn-pip-zoom-' + id);
    if (btn) {
      btn.classList.toggle(
        'active',
        (zoom === 1.0 && id === '100') ||
        (zoom === 0.85 && id === '85') ||
        (zoom === 0.75 && id === '75') ||
        (zoom === 0.5 && id === '50') ||
        (zoom === 'fit' && id === 'fit')
      );
    }
  });
  const iframe = document.getElementById('miniapp-live-iframe');
  const wrap = iframe ? iframe.parentElement : null;
  if (wrap && typeof ResizeObserver !== 'undefined' && !wrap._ossPipResizeObs) {
    wrap._ossPipResizeObs = new ResizeObserver(() => applyPipTransform());
    wrap._ossPipResizeObs.observe(wrap);
  }
  applyPipTransform();
}
window.setPipZoom = setPipZoom;
window.applyPipTransform = applyPipTransform;
