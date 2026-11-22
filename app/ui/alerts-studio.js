/**
 * OPEN STREAM SUITE v5 — Estudio de Alertas y Webhooks (app/ui/alerts-studio.js)
 */
import { AlertsAPI, DesignAPI, apiGet, apiPost, copyToClipboard, esc, showToast } from './api-client.js';
import { mountAppearanceEditor } from './appearance-editor.js';
import { openMediaPicker } from './media-picker.js';
import { attachStageScaler } from './themes-hub.js';

const EVENT_ORDER = [
  'follow', 'sub_t1', 'sub_prime', 'sub_t2', 'sub_t3',
  'resub', 'sub_gift', 'sub_community_gift', 'cheer',
  'raid', 'donation', 'custom',
];

export function initAlertsStudio(rootEl) {
  let activeTab = 'events';
  let activeEvent = 'follow';
  let activeDesignTarget = 'alert:card';
  let previewBg = 'dark';
  let catalog = null;
  let designState = null;
  let alertsCfg = {};
  let stageRo = null;
  let aeHandle = null;

  const loadData = async () => {
    const [catRes, stRes, alRes] = await Promise.all([
      DesignAPI.getCatalog(),
      DesignAPI.getState(),
      AlertsAPI.getConfig(),
    ]);
    catalog = catRes;
    designState = stRes.state || stRes;
    alertsCfg = alRes.alerts || alRes.config?.alerts || {};
  };

  const openWebhooksModal = async () => {
    let cfg = {};
    try {
      const res = await apiGet('/api/donations/config');
      cfg = res.config || res || {};
    } catch (err) {
      showToast(`Error cargando webhooks: ${err.message}`, 'error');
      return;
    }

    const base = window.location.origin;
    const backdrop = document.createElement('div');
    backdrop.className = 'oss-ui oss-modal-backdrop';
    backdrop.innerHTML = `
      <div class="oss-modal" style="max-width:640px;">
        <div class="oss-modal-header">
          <strong>💸 Configurar Webhooks de Donaciones</strong>
          <button type="button" class="oss-btn oss-btn-sm" data-close>✕ Cerrar</button>
        </div>
        <div class="oss-modal-body">
          <form id="oss-donations-form" style="display:flex;flex-direction:column;gap:12px;">
            <div class="oss-field">
              <label class="oss-label">URL Webhook Ko-fi (${esc(base)}/api/webhooks/kofi)</label>
              <input class="oss-input" name="kofiVerificationToken" value="${esc(cfg.kofiVerificationToken || '')}" placeholder="Token verificación Ko-fi">
            </div>
            <div class="oss-field">
              <label class="oss-label">Token Streamlabs Socket API</label>
              <input class="oss-input" name="streamlabsSocketToken" value="${esc(cfg.streamlabsSocketToken || '')}" placeholder="Socket API Token">
            </div>
            <div class="oss-field">
              <label class="oss-label">Secreto Buy Me a Coffee (${esc(base)}/api/webhooks/bmc)</label>
              <input class="oss-input" name="bmcWebhookSecret" value="${esc(cfg.bmcWebhookSecret || '')}" placeholder="Webhook Secret">
            </div>
            <div class="oss-field">
              <label class="oss-label">Secreto PayPal IPN/Webhook (${esc(base)}/api/webhooks/paypal)</label>
              <input class="oss-input" name="paypalWebhookSecret" value="${esc(cfg.paypalWebhookSecret || '')}" placeholder="Webhook Secret">
            </div>
            <div style="display:flex;justify-content:flex-end;gap:8px;">
              <button type="button" class="oss-btn" data-close>Cancelar</button>
              <button type="submit" class="oss-btn oss-btn-primary">💾 Guardar Webhooks</button>
            </div>
          </form>
        </div>
      </div>
    `;
    const close = () => backdrop.remove();
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop || e.target.closest('[data-close]')) close();
    });
    backdrop.querySelector('#oss-donations-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await apiPost('/api/donations/config', {
          kofiVerificationToken: fd.get('kofiVerificationToken'),
          streamlabsSocketToken: fd.get('streamlabsSocketToken'),
          bmcWebhookSecret: fd.get('bmcWebhookSecret'),
          paypalWebhookSecret: fd.get('paypalWebhookSecret'),
        });
        showToast('✓ Configuración de Webhooks guardada');
        close();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
    document.body.appendChild(backdrop);
  };

  const renderRightPane = (pane, iframeGetter) => {
    if (aeHandle) { aeHandle.destroy(); aeHandle = null; }

    if (activeTab === 'appearance') {
      pane.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:12px;">
          <div class="oss-card" style="padding:12px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
            <div>
              <strong style="font-size:13px;">Estilo independiente: Tarjeta vs Banner</strong>
              <div style="font-size:11px;color:var(--ui-text-dim);">Edita cada formato por separado sin que uno afecte al otro.</div>
            </div>
            <div class="oss-segmented">
              <button type="button" class="${activeDesignTarget === 'alert:card' ? 'is-active' : ''}" data-al-target="alert:card">🪪 Tarjeta (Card)</button>
              <button type="button" class="${activeDesignTarget === 'alert:banner' ? 'is-active' : ''}" data-al-target="alert:banner">🏷️ Banner (Inferior)</button>
            </div>
          </div>
          <div id="oss-alert-ae-mount"></div>
        </div>
      `;
      pane.querySelectorAll('[data-al-target]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeDesignTarget = btn.dataset.alTarget;
          renderRightPane(pane, iframeGetter);
        });
      });
      aeHandle = mountAppearanceEditor(pane.querySelector('#oss-alert-ae-mount'), {
        targetId: activeDesignTarget,
        isGlobal: false,
        getPreviewIframe: iframeGetter,
        catalog,
        state: designState,
        onSaved: (res) => { if (res?.state) designState = res.state; },
      });
      return;
    }

    const rule = alertsCfg[activeEvent] || { enabled: true, label: activeEvent, layout: 'card', templateTitle: '', templateMessage: '', duration: 5500, position: 'top-center', mediaMode: 'icon', mediaUrl: '', bannerIcon: '⚡', soundMode: 'synth', synthTone: 'chime', soundUrl: '', soundVolume: 70, videoVolume: 70, ttsEnabled: false };
    const eventKeys = EVENT_ORDER.filter((k) => k in alertsCfg || k === activeEvent);
    for (const k of Object.keys(alertsCfg)) {
      if (!eventKeys.includes(k)) eventKeys.push(k);
    }

    pane.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:14px;">
        <div class="oss-card" style="padding:12px;">
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${eventKeys.map((k) => {
              const info = alertsCfg[k] || {};
              return `<button type="button" class="oss-btn oss-btn-sm ${k === activeEvent ? 'oss-btn-primary' : ''}" data-al-ev="${esc(k)}">${esc(info.bannerIcon || '🔔')} ${esc(info.label || k)}</button>`;
            }).join('')}
          </div>
        </div>

        <form class="oss-card" id="oss-alert-event-form" style="display:flex;flex-direction:column;gap:12px;">
          <div class="oss-card-title">
            <span>⚙️ ${esc(rule.label || activeEvent)}</span>
            <label style="display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;">
              <input type="checkbox" name="enabled" ${rule.enabled !== false ? 'checked' : ''}> Alerta de ${esc(rule.label || activeEvent)} activa
            </label>
          </div>

          <div class="oss-grid-3">
            <div class="oss-field">
              <label class="oss-label">Formato Visual</label>
              <select class="oss-select" name="layout">
                <option value="card"${rule.layout !== 'banner' ? ' selected' : ''}>🪪 Tarjeta (alert:card)</option>
                <option value="banner"${rule.layout === 'banner' ? ' selected' : ''}>🏷️ Banner (alert:banner)</option>
              </select>
            </div>
            <div class="oss-field">
              <label class="oss-label">Posición</label>
              <select class="oss-select" name="position">
                ${['top-center', 'center', 'bottom-center', 'top-left', 'top-right', 'bottom-left', 'bottom-right'].map((pos) => `
                  <option value="${pos}"${rule.position === pos ? ' selected' : ''}>${pos}</option>
                `).join('')}
              </select>
            </div>
            <div class="oss-field">
              <label class="oss-label">Duración (ms)</label>
              <input type="number" class="oss-input" name="duration" min="1500" max="30000" step="250" value="${Number(rule.duration || 5500)}">
            </div>
          </div>

          <div class="oss-grid-2">
            <div class="oss-field">
              <label class="oss-label">Título (tokens: {user}, {amount}, {months})</label>
              <input class="oss-input" name="templateTitle" value="${esc(rule.templateTitle || '')}">
            </div>
            <div class="oss-field">
              <label class="oss-label">Subtítulo / Mensaje</label>
              <input class="oss-input" name="templateMessage" value="${esc(rule.templateMessage || '')}">
            </div>
          </div>

          <div class="oss-grid-3">
            <div class="oss-field">
              <label class="oss-label">Tipo Media</label>
              <select class="oss-select" name="mediaMode">
                <option value="icon"${rule.mediaMode === 'icon' ? ' selected' : ''}>Emoji / Icono</option>
                <option value="image"${rule.mediaMode === 'image' ? ' selected' : ''}>Imagen / GIF</option>
                <option value="video"${rule.mediaMode === 'video' ? ' selected' : ''}>Vídeo</option>
              </select>
            </div>
            <div class="oss-field">
              <label class="oss-label">Icono</label>
              <input class="oss-input" name="bannerIcon" value="${esc(rule.bannerIcon || '⚡')}">
            </div>
            <div class="oss-field">
              <label class="oss-label">Archivo Media</label>
              <div style="display:flex;gap:6px;">
                <input class="oss-input" name="mediaUrl" id="al-media-url" value="${esc(rule.mediaUrl || '')}" placeholder="/media/...">
                <button type="button" class="oss-btn oss-btn-sm" id="al-pick-media">📁</button>
              </div>
            </div>
          </div>

          <div class="oss-grid-3">
            <div class="oss-field">
              <label class="oss-label">Audio</label>
              <select class="oss-select" name="soundMode">
                <option value="synth"${rule.soundMode === 'synth' ? ' selected' : ''}>Sintetizador WebAudio</option>
                <option value="custom"${rule.soundMode === 'custom' ? ' selected' : ''}>Audio Personalizado</option>
                <option value="none"${rule.soundMode === 'none' ? ' selected' : ''}>Silencio</option>
              </select>
            </div>
            <div class="oss-field">
              <label class="oss-label">Tono Synth</label>
              <select class="oss-select" name="synthTone">
                ${['chime', 'bell', 'arcade', 'levelup', 'fanfare'].map((t) => `<option value="${t}"${rule.synthTone === t ? ' selected' : ''}>${t}</option>`).join('')}
              </select>
            </div>
            <div class="oss-field">
              <label class="oss-label">Audio Propio (/media/...)</label>
              <div style="display:flex;gap:6px;">
                <input class="oss-input" name="soundUrl" id="al-sound-url" value="${esc(rule.soundUrl || '')}">
                <button type="button" class="oss-btn oss-btn-sm" id="al-pick-sound">📁</button>
              </div>
            </div>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
            <label style="display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;">
              <input type="checkbox" name="ttsEnabled" ${rule.ttsEnabled ? 'checked' : ''}> Leer mensaje por voz (TTS)
            </label>
            <div style="display:flex;gap:8px;">
              <button type="button" class="oss-btn" id="al-btn-test-this">🧪 Probar Evento</button>
              <button type="submit" class="oss-btn oss-btn-primary">💾 Guardar Alertas</button>
            </div>
          </div>
        </form>
      </div>
    `;

    pane.querySelectorAll('[data-al-ev]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeEvent = btn.dataset.alEv;
        renderRightPane(pane, iframeGetter);
        const ifr = iframeGetter();
        const r = alertsCfg[activeEvent];
        if (ifr?.contentWindow && r) {
          ifr.contentWindow.postMessage({
            type: 'oss:alert-preview',
            alert: {
              layout: r.layout || 'card',
              title: r.templateTitle || activeEvent,
              subtitle: r.templateMessage || 'ViewerTest',
              icon: r.bannerIcon || '⚡',
              mediaMode: r.mediaMode || 'icon',
              mediaUrl: r.mediaUrl || '',
            },
          }, window.location.origin);
        }
      });
    });

    const formEl = pane.querySelector('#oss-alert-event-form');
    const postFormPreview = () => {
      const ifr = iframeGetter();
      if (!ifr?.contentWindow || !formEl) return;
      const fd = new FormData(formEl);
      ifr.contentWindow.postMessage({
        type: 'oss:alert-preview',
        alert: {
          layout: fd.get('layout') || 'card',
          title: fd.get('templateTitle') || activeEvent,
          subtitle: fd.get('templateMessage') || 'ViewerTest',
          icon: fd.get('bannerIcon') || '⚡',
          mediaMode: fd.get('mediaMode') || 'icon',
          mediaUrl: fd.get('mediaUrl') || '',
        },
      }, window.location.origin);
    };

    formEl.querySelectorAll('select[name="layout"], select[name="mediaMode"], input[name="templateTitle"], input[name="templateMessage"], input[name="bannerIcon"]').forEach((ctrl) => {
      ctrl.addEventListener('change', postFormPreview);
      if (ctrl.tagName === 'INPUT') ctrl.addEventListener('input', postFormPreview);
    });

    pane.querySelector('#al-pick-media').addEventListener('click', () => {
      openMediaPicker({ filter: 'all', onSelect: ({ url }) => { pane.querySelector('#al-media-url').value = url; postFormPreview(); } });
    });
    pane.querySelector('#al-pick-sound').addEventListener('click', () => {
      openMediaPicker({ filter: 'audio', onSelect: ({ url }) => { pane.querySelector('#al-sound-url').value = url; } });
    });

    const saveCurrent = async (form) => {
      const fd = new FormData(form);
      alertsCfg[activeEvent] = {
        ...rule,
        enabled: form.querySelector('[name="enabled"]').checked,
        layout: fd.get('layout'),
        position: fd.get('position'),
        duration: Number(fd.get('duration') || 5500),
        templateTitle: fd.get('templateTitle'),
        templateMessage: fd.get('templateMessage'),
        mediaMode: fd.get('mediaMode'),
        bannerIcon: fd.get('bannerIcon'),
        mediaUrl: fd.get('mediaUrl'),
        soundMode: fd.get('soundMode'),
        synthTone: fd.get('synthTone'),
        soundUrl: fd.get('soundUrl'),
        ttsEnabled: form.querySelector('[name="ttsEnabled"]').checked,
      };
      const res = await AlertsAPI.saveConfig(alertsCfg);
      if (res?.alerts) alertsCfg = res.alerts;
    };

    pane.querySelector('#oss-alert-event-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await saveCurrent(e.target);
        showToast('✓ Alertas guardadas y sincronizadas con OBS');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    pane.querySelector('#al-btn-test-this').addEventListener('click', async () => {
      try {
        await saveCurrent(pane.querySelector('#oss-alert-event-form'));
        await AlertsAPI.testAlert(activeEvent, { user: 'AndorinaTester' });
        showToast(`⚡ Alerta '${activeEvent}' emitida en OBS`);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  };

  const renderRoot = async () => {
    await loadData();
    if (stageRo) { stageRo.disconnect(); stageRo = null; }
    if (aeHandle) { aeHandle.destroy(); aeHandle = null; }

    const obsUrl = `${window.location.origin}/alerts/index.html`;
    rootEl.innerHTML = `
      <div class="oss-ui">
        <div class="oss-header">
          <div>
            <h1>⚡ Estudio de Alertas v5</h1>
            <p>Tarjeta (Card) y Banner (Inferior) independientes, cola FIFO y soporte completo de Triggers de Puntos.</p>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <button type="button" class="oss-btn oss-btn-sm" id="al-btn-webhooks">💸 Webhooks Donaciones</button>
            <button type="button" class="oss-btn oss-btn-sm" id="al-copy-url">📋 Copiar URL OBS</button>
            <a class="oss-btn oss-btn-sm" href="/alerts/index.html" target="_blank">↗ Abrir</a>
          </div>
        </div>

        <div class="oss-tabs">
          <button type="button" class="oss-tab-btn ${activeTab === 'events' ? 'is-active' : ''}" data-atab="events">⚙️ Eventos y Contenidos</button>
          <button type="button" class="oss-tab-btn ${activeTab === 'appearance' ? 'is-active' : ''}" data-atab="appearance">🎨 Apariencia (Tarjeta vs Banner)</button>
        </div>

        <div class="oss-split">
          <div class="oss-preview-box">
            <div class="oss-card">
              <div class="oss-preview-toolbar" style="margin-bottom:10px;">
                <strong style="font-size:13px;">👁️ Vista Previa Alerta</strong>
                <div class="oss-bg-switcher">
                  <button type="button" class="${previewBg === 'dark' ? 'is-active' : ''}" data-a-bg="dark">Oscuro</button>
                  <button type="button" class="${previewBg === 'checker' ? 'is-active' : ''}" data-a-bg="checker">Ajedrez</button>
                  <button type="button" class="${previewBg === 'light' ? 'is-active' : ''}" data-a-bg="light">Claro</button>
                </div>
              </div>
              <div id="oss-alert-stage" class="oss-stage ${previewBg === 'checker' ? 'bg-checker' : (previewBg === 'light' ? 'bg-light' : '')}">
                <iframe id="oss-alert-iframe" src="/alerts/index.html?preview=1" title="Preview Alertas"></iframe>
              </div>
              <div style="display:flex;gap:8px;margin-top:10px;justify-content:flex-end;">
                <button type="button" class="oss-btn oss-btn-sm" id="al-prev-card">🪪 Ver Tarjeta</button>
                <button type="button" class="oss-btn oss-btn-sm" id="al-prev-banner">🏷️ Ver Banner</button>
              </div>
            </div>
          </div>

          <div id="oss-alert-pane"></div>
        </div>
      </div>
    `;

    const stage = rootEl.querySelector('#oss-alert-stage');
    const getIframe = () => rootEl.querySelector('#oss-alert-iframe');
    stageRo = attachStageScaler(stage, getIframe(), 960, 540);

    rootEl.querySelector('#al-copy-url').addEventListener('click', () => copyToClipboard(obsUrl, 'URL de Alertas OBS'));
    rootEl.querySelector('#al-btn-webhooks').addEventListener('click', openWebhooksModal);

    rootEl.querySelector('#al-prev-card').addEventListener('click', () => {
      if (activeTab === 'appearance') {
        activeDesignTarget = 'alert:card';
        renderRightPane(rootEl.querySelector('#oss-alert-pane'), getIframe);
        return;
      }
      getIframe()?.contentWindow?.postMessage({ type: 'oss:alert-preview', alert: { layout: 'card', title: '¡NUEVA SUSCRIPCIÓN!', subtitle: 'AndorinaTester' } }, window.location.origin);
    });
    rootEl.querySelector('#al-prev-banner').addEventListener('click', () => {
      if (activeTab === 'appearance') {
        activeDesignTarget = 'alert:banner';
        renderRightPane(rootEl.querySelector('#oss-alert-pane'), getIframe);
        return;
      }
      getIframe()?.contentWindow?.postMessage({ type: 'oss:alert-preview', alert: { layout: 'banner', title: '¡NUEVO SEGUIDOR!', subtitle: 'AndorinaTester' } }, window.location.origin);
    });

    rootEl.querySelectorAll('[data-a-bg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        previewBg = btn.dataset.aBg;
        stage.className = `oss-stage ${previewBg === 'checker' ? 'bg-checker' : (previewBg === 'light' ? 'bg-light' : '')}`;
        rootEl.querySelectorAll('[data-a-bg]').forEach((b) => b.classList.toggle('is-active', b.dataset.aBg === previewBg));
      });
    });

    rootEl.querySelectorAll('[data-atab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.atab;
        rootEl.querySelectorAll('[data-atab]').forEach((b) => b.classList.toggle('is-active', b.dataset.atab === activeTab));
        renderRightPane(rootEl.querySelector('#oss-alert-pane'), getIframe);
      });
    });

    renderRightPane(rootEl.querySelector('#oss-alert-pane'), getIframe);
  };

  renderRoot().catch((err) => showToast(`Error en Estudio de Alertas: ${err.message}`, 'error'));
  return { refresh: renderRoot };
}
