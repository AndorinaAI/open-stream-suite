/**
 * OPEN STREAM SUITE v5 — Bootstrap único ES Module del Panel Web
 */
import { initThemesHub } from './themes-hub.js';
import { initWidgetsHub } from './widgets-hub.js';

let themesHubInstance = null;
let widgetsHubInstance = null;

function mountSection(secId) {
  if (secId === 'sec-themes') {
    const el = document.getElementById('app-themes-root');
    if (el) {
      if (!themesHubInstance) themesHubInstance = initThemesHub(el);
      else themesHubInstance.refresh();
    }
  } else if (secId === 'sec-widgets') {
    const el = document.getElementById('app-widgets-root');
    if (el) {
      if (!widgetsHubInstance) widgetsHubInstance = initWidgetsHub(el);
      else widgetsHubInstance.refresh();
    }
  }
}

window.OSSUI = {
  onSectionShown: mountSection,
  refreshThemes: () => themesHubInstance && themesHubInstance.refresh(),
  refreshWidgets: () => widgetsHubInstance && widgetsHubInstance.refresh(),
};

document.addEventListener('DOMContentLoaded', () => {
  const active = document.querySelector('.section-view.active');
  if (active && active.id) mountSection(active.id);
});
