/**
 * OPEN STREAM SUITE v5 — Bootstrap único ES Module del Panel Web
 */
import { initThemesHub } from './themes-hub.js';

let themesHubInstance = null;

function mountSection(secId) {
  if (secId === 'sec-themes') {
    const el = document.getElementById('app-themes-root');
    if (el) {
      if (!themesHubInstance) themesHubInstance = initThemesHub(el);
      else themesHubInstance.refresh();
    }
  }
}

window.OSSUI = {
  onSectionShown: mountSection,
  refreshThemes: () => themesHubInstance && themesHubInstance.refresh(),
};

document.addEventListener('DOMContentLoaded', () => {
  const active = document.querySelector('.section-view.active');
  if (active && active.id) mountSection(active.id);
});
