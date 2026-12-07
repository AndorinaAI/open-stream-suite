/**
 * OPEN STREAM SUITE v5 — Bootstrap único ES Module del Panel Web
 */
import { initThemesHub } from './themes-hub.js';
import { initWidgetsHub } from './widgets-hub.js';
import { initAlertsStudio } from './alerts-studio.js';
import { initLiveDeck } from './live-deck.js';
import { initObsPresence } from './obs-presence.js';

let liveDeckInstance = null;
let themesHubInstance = null;
let widgetsHubInstance = null;
let alertsStudioInstance = null;

const urlParams = new URLSearchParams(window.location.search);
const isDockMode = urlParams.get('dock') === '1' || urlParams.get('dock') === 'true';

function openSceneDesign(sceneKey) {
  if (typeof window.showSection === 'function') window.showSection('sec-themes');
  const el = document.getElementById('app-themes-root');
  if (el && !themesHubInstance) {
    themesHubInstance = initThemesHub(el);
  }
  setTimeout(() => {
    if (themesHubInstance && typeof themesHubInstance.selectScene === 'function') {
      themesHubInstance.selectScene(sceneKey);
    }
  }, 50);
}

function mountSection(secId) {
  if (secId === 'sec-live') {
    const el = document.getElementById('app-live-root');
    if (el) {
      if (!liveDeckInstance) {
        liveDeckInstance = initLiveDeck(el, {
          dockMode: isDockMode,
          onEditStyle: openSceneDesign,
        });
      } else {
        liveDeckInstance.refresh();
      }
    }
  } else if (secId === 'sec-themes') {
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
  } else if (secId === 'sec-alerts') {
    const el = document.getElementById('app-alerts-root');
    if (el) {
      if (!alertsStudioInstance) alertsStudioInstance = initAlertsStudio(el);
      else alertsStudioInstance.refresh();
    }
  }
}

window.OSSUI = {
  onSectionShown: mountSection,
  openSceneDesign,
  refreshLive: () => liveDeckInstance && liveDeckInstance.refresh(),
  refreshThemes: () => themesHubInstance && themesHubInstance.refresh(),
  refreshWidgets: () => widgetsHubInstance && widgetsHubInstance.refresh(),
  refreshAlerts: () => alertsStudioInstance && alertsStudioInstance.refresh(),
};

document.addEventListener('DOMContentLoaded', () => {
  const sidebarLbl = document.getElementById('sidebar-obs-active');
  if (sidebarLbl) sidebarLbl.dataset.livePresenceOwned = '1';
  initObsPresence();

  if (isDockMode) {
    document.body.classList.add('oss-dock-mode');
    if (typeof window.showSection === 'function') {
      window.showSection('sec-live');
    } else {
      mountSection('sec-live');
    }
    return;
  }

  const active = document.querySelector('.section-view.active');
  if (active && active.id) mountSection(active.id);
});
