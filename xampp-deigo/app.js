const form = document.querySelector('#url-form');
const input = document.querySelector('#url-input');
const field = document.querySelector('#url-field');
const clearButton = document.querySelector('#clear-button');
const submitButton = document.querySelector('#inspect-button');
const errorBox = document.querySelector('#form-error');
const resultPanel = document.querySelector('#result-panel');
const fileName = document.querySelector('#file-name');
const fileDetail = document.querySelector('#file-detail');
const downloadLink = document.querySelector('#real-download');
const fileIcon = document.querySelector('#file-icon');
const fieldHint = document.querySelector('#field-hint');
document.querySelector('#year').textContent = new Date().getFullYear();

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = false;
  field.classList.add('has-error');
}
function clearError() {
  errorBox.hidden = true;
  errorBox.textContent = '';
  field.classList.remove('has-error');
}
function niceSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return 'Tamaño no informado';
  if (bytes === 0) return '0 bytes';
  const units = ['bytes', 'KB', 'MB', 'GB'];
  const place = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / (1024 ** place)).toFixed(place ? 1 : 0)} ${units[place]}`;
}
function formatLabel(type, name) {
  const extension = name.includes('.') ? name.split('.').pop().toUpperCase() : '';
  const primary = type.split(';')[0].split('/').pop().toUpperCase();
  return extension || primary || 'Archivo';
}
function setCategoryIcon(type) {
  let symbol = '▤';
  if (type.startsWith('audio/')) symbol = '♫';
  else if (type.startsWith('video/')) symbol = '▶';
  else if (type.startsWith('image/')) symbol = '▧';
  fileIcon.textContent = symbol;
}
function makeDownloadUrl(url) {
  return `api/download.php?url=${encodeURIComponent(url)}`;
}
function resetResult() {
  resultPanel.hidden = true;
  clearError();
}

input.addEventListener('input', () => {
  clearButton.hidden = !input.value;
  clearError();
  resultPanel.hidden = true;
});
clearButton.addEventListener('click', () => {
  input.value = '';
  clearButton.hidden = true;
  input.focus();
  resetResult();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  resetResult();
  const value = input.value.trim();
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    showError('Pega una URL completa, por ejemplo: https://ejemplo.com/audio.mp3');
    input.focus();
    return;
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) {
    showError('Usa un enlace público que comience con http:// o https://.');
    input.focus();
    return;
  }
  const platformHost = parsed.hostname.toLowerCase();
  if (/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(platformHost)) {
    showError('Este enlace es una página de YouTube, no un archivo directo. Para videos tuyos, usa las opciones oficiales de exportación de YouTube. Deigo solo descarga archivos directos que tengas derecho a guardar.');
    fieldHint.textContent = 'Pega un enlace directo a un archivo público, por ejemplo un MP3 o MP4.';
    return;
  }
  if (/(^|\.)tiktok\.com$/.test(platformHost)) {
    showError('Este enlace es una publicación de TikTok, no un archivo directo. Usa la opción Guardar video de TikTok cuando esté habilitada por el creador. Deigo solo descarga archivos directos autorizados.');
    fieldHint.textContent = 'Pega un enlace directo a un archivo público, por ejemplo un MP3 o MP4.';
    return;
  }

  submitButton.disabled = true;
  submitButton.innerHTML = '<span class="loading-spinner" aria-hidden="true"></span><span>Comprobando enlace…</span>';
  fieldHint.textContent = 'Revisando que el enlace apunte a un archivo directo.';
  clearError();
  try {
    const response = await fetch(`api/inspect.php?url=${encodeURIComponent(parsed.href)}`, {
      headers: { Accept: 'application/json' }
    });
    const info = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(info.error || 'No pudimos comprobar este enlace.');
    fileName.textContent = info.name || 'archivo';
    fileDetail.textContent = `${formatLabel(info.type || '', info.name || '')} · ${niceSize(info.size)}`;
    setCategoryIcon(info.type || '');
    downloadLink.href = makeDownloadUrl(parsed.href);
    resultPanel.hidden = false;
    fieldHint.textContent = 'Archivo encontrado. Descárgalo en su formato original.';
  } catch (error) {
    showError(error.message || 'No pudimos acceder al archivo. Comprueba que el enlace sea público y directo.');
    fieldHint.textContent = 'Verifica que sea una URL directa y que el archivo esté disponible públicamente.';
  } finally {
    submitButton.disabled = false;
    submitButton.innerHTML = '<span>Analizar enlace</span><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
});

downloadLink.addEventListener('click', (event) => {
  event.preventDefault();
  if (!downloadLink.href || downloadLink.getAttribute('href') === '#') return;
  const url = new URL(downloadLink.href, window.location.href);
  const original = input.value.trim();
  url.searchParams.set('url', original);
  window.location.assign(url.href);
});
