// ====================================================================
// EDITOR DE TEMA - PARTE B: GUARDADO Y RESTAURACIÓN DE FÁBRICA
// ====================================================================

async function saveCurrentThemeChanges() {
  if (!currentEditingTheme || !currentEditingPackId) return;

  const name = document.getElementById('edit-theme-name').value.trim();
  const badge = document.getElementById('edit-theme-badge').value.trim();
  const cyan = document.getElementById('edit-theme-cyan-hex').value.trim();
  const orange = document.getElementById('edit-theme-orange-hex').value.trim();
  const bg = document.getElementById('edit-theme-bg-hex').value.trim();
  const text = document.getElementById('edit-theme-text-hex').value.trim();
  const border = document.getElementById('edit-theme-border-style').value;
  const glow = parseInt(document.getElementById('edit-theme-glow').value, 10);
  const css = document.getElementById('theme-code-css-textarea').value;

  const payload = {
    packId: currentEditingPackId,
    id: currentEditingTheme.id,
    name: name || currentEditingTheme.name,
    badge: badge || currentEditingTheme.badge,
    accentCyan: cyan,
    accentOrange: orange,
    bgDark: bg,
    textLight: text,
    borderStyle: border,
    glowIntensity: glow,
    css: css
  };

  try {
    await API.saveTheme(payload);
    if (window.UI && typeof UI.showToast === 'function') {
      UI.showToast(`✓ ¡Tema "${payload.name}" guardado y sincronizado!`, 'success');
    }
    closeThemeEditor();
    await loadThemePacks();
  } catch (e) {
    if (window.UI && typeof UI.showToast === 'function') {
      UI.showToast('Error al guardar el tema.', 'error');
    }
  }
}

async function applyCurrentThemeLive() {
  if (!currentEditingTheme || !currentEditingPackId) return;
  await saveCurrentThemeChanges();
  await activateTheme(currentEditingTheme.id, currentEditingPackId);
}

async function resetThemeCodeToDefaults() {
  if (!currentEditingTheme || !currentEditingPackId) return;
  const themeName = currentEditingTheme.name || currentEditingTheme.id;
  const tr = (k, fb, params) => (window.i18n && window.i18n.tr(k, params)) || fb;
  if (!confirm(tr('themes.confirm_restore_theme', `¿Restablecer el estilo "${themeName}" a sus colores y código CSS original de fábrica?\n\nSe revertirán todas las modificaciones guardadas en este tema.`, { name: themeName }))) {
    return;
  }

  try {
    const res = await API.restoreTheme(currentEditingPackId, currentEditingTheme.id);
    if (res && res.status === 'ok') {
      currentEditingTheme = Object.assign({}, currentEditingTheme, res.theme);
      currentEditingTheme.css = res.css || '';

      // Recargar campos del editor visual y editores de código
      populateVisualEditorFields(currentEditingTheme);
      const cssEditor = document.getElementById('theme-code-css-textarea');
      const jsonEditor = document.getElementById('theme-code-json-textarea');
      if (cssEditor) cssEditor.value = currentEditingTheme.css;
      if (jsonEditor) jsonEditor.value = JSON.stringify(currentEditingTheme, null, 2);

      // Recargar iframe de previsualización
      const previewIframe = document.getElementById('theme-preview-iframe');
      if (previewIframe && previewIframe.contentWindow) {
        previewIframe.contentWindow.location.reload();
      }

      await loadThemePacks();
      if (window.UI && typeof UI.showToast === 'function') {
        UI.showToast(`✓ ¡Estilo "${themeName}" restaurado a sus valores originales de fábrica!`, 'success');
      }
    } else {
      if (window.UI && typeof UI.showToast === 'function') {
        UI.showToast(`⚠️ No se pudo restaurar: ${res.error || 'Error desconocido'}`, 'error');
      }
    }
  } catch (err) {
    console.error('Error restaurando tema:', err);
    if (window.UI && typeof UI.showToast === 'function') {
      UI.showToast('⚠️ Error al comunicarse con el servidor para restaurar el tema.', 'error');
    }
  }
}
