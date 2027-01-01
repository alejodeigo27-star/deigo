const STORE_KEY = 'villaNortePreviewShipmentsV1';
const form = document.querySelector('#shipment-form');
const guideInput = document.querySelector('#guide-number');
const destination = document.querySelector('#destination');
const customDestinationWrap = document.querySelector('#custom-destination-wrap');
const dispatchToggle = document.querySelector('#dispatch-toggle');
const dispatchFields = document.querySelector('#dispatch-fields');
const feedback = document.querySelector('#form-feedback');
const photoPreview = document.querySelector('#photo-preview');
const photoThumb = document.querySelector('#photo-thumb');
const photoFileName = document.querySelector('#photo-file-name');
const toast = document.querySelector('#toast');
let attachedPhoto = '';
let attachedPhotoName = '';
let currentDetailId = null;
let toastTimer;

const today = new Date();
document.querySelector('#today-label').textContent = new Intl.DateTimeFormat('es-BO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(today);

function formatDate(value, options = { day: '2-digit', month: 'short', year: 'numeric' }) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('es-BO', options).format(date);
}
function formatTime(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('es-BO', { hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}
function defaultRecords() {
  const now = Date.now();
  return [
    { id: 'demo-1', guide: 'VDN-2026-0008', sender: 'María Rojas', receiver: 'Carlos Méndez', destination: 'Tarija', createdAt: new Date(now - 1000 * 60 * 48).toISOString(), status: 'warehouse', photo: '', photoName: '', fleet: '', driver: '', dispatchAt: '' },
    { id: 'demo-2', guide: 'VDN-2026-0007', sender: 'Rosa Flores', receiver: 'Ana Vargas', destination: 'Camargo', createdAt: new Date(now - 1000 * 60 * 110).toISOString(), status: 'dispatched', photo: '', photoName: '', fleet: 'Flota 12', driver: 'Luis Gutiérrez', dispatchAt: new Date(now - 1000 * 60 * 85).toISOString() },
  ];
}
function loadRecords() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY));
    return Array.isArray(saved) ? saved : defaultRecords();
  } catch { return defaultRecords(); }
}
let records = loadRecords();
function saveRecords() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(records)); return true; }
  catch { showToast('No hay espacio suficiente en este navegador. Prueba con una foto más pequeña.'); return false; }
}
function makeGuide() {
  const prefix = `VDN-${new Date().getFullYear()}-`;
  let max = 0;
  for (const row of records) {
    const match = String(row.guide).match(/(\d+)$/);
    if (match) max = Math.max(max, Number(match[1]));
  }
  let next = max + 1;
  let candidate = `${prefix}${String(next).padStart(4, '0')}`;
  while (records.some((row) => row.guide.toLowerCase() === candidate.toLowerCase())) {
    next += 1;
    candidate = `${prefix}${String(next).padStart(4, '0')}`;
  }
  return candidate;
}
function showToast(message) {
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 2600);
}
function updateStats() {
  const todayKey = new Date().toLocaleDateString('en-CA');
  const todayRecords = records.filter((row) => new Date(row.createdAt).toLocaleDateString('en-CA') === todayKey);
  document.querySelector('#stat-total').textContent = todayRecords.length;
  document.querySelector('#stat-warehouse').textContent = records.filter((row) => row.status === 'warehouse').length;
  document.querySelector('#stat-dispatched').textContent = records.filter((row) => row.status === 'dispatched').length;
  document.querySelector('#tab-count').textContent = records.length;
}
function renderList() {
  updateStats();
  const query = document.querySelector('#search-input').value.trim().toLocaleLowerCase('es');
  const filter = document.querySelector('#status-filter').value;
  const matched = records.filter((row) => {
    const content = `${row.guide} ${row.sender} ${row.receiver} ${row.destination} ${row.fleet} ${row.driver}`.toLocaleLowerCase('es');
    return (!query || content.includes(query)) && (filter === 'all' || row.status === filter);
  }).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const list = document.querySelector('#shipment-list');
  list.innerHTML = matched.map((row) => `<article class="shipment-card" data-record-id="${escapeHtml(row.id)}" tabindex="0" role="button" aria-label="Ver encomienda ${escapeHtml(row.guide)}">
    <div class="shipment-thumb">${row.photo ? `<img src="${row.photo}" alt="Foto de paquete">` : '▧'}</div>
    <div class="shipment-main"><div class="shipment-top"><strong>${escapeHtml(row.guide)}</strong><span class="status-badge ${row.status}">${row.status === 'dispatched' ? '↗ En ruta' : '◷ En bodega'}</span></div><p>${escapeHtml(row.sender)} <span aria-hidden="true">→</span> ${escapeHtml(row.receiver)}</p><div class="shipment-meta"><span>⌖ ${escapeHtml(row.destination)}</span><span>◷ ${escapeHtml(formatTime(row.createdAt))}</span>${row.fleet ? `<span>▤ ${escapeHtml(row.fleet)}</span>` : ''}</div></div><span class="card-chevron">›</span>
  </article>`).join('');
  document.querySelector('#empty-state').classList.toggle('hidden', matched.length !== 0);
  list.classList.toggle('hidden', matched.length === 0);
  list.querySelectorAll('[data-record-id]').forEach((card) => {
    const open = () => openDetail(card.dataset.recordId);
    card.addEventListener('click', open);
    card.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); } });
  });
}
function switchTab(tab) {
  document.querySelectorAll('.tab-button').forEach((button) => button.classList.toggle('active', button.dataset.tab === tab));
  document.querySelector('#register-panel').classList.toggle('hidden', tab !== 'register');
  document.querySelector('#shipments-panel').classList.toggle('hidden', tab !== 'shipments');
  if (tab === 'shipments') renderList();
}
function attachPhoto(file) {
  if (!file) return;
  if (!file.type.startsWith('image/')) { showToast('Elige una imagen para la encomienda.'); return; }
  if (file.size > 7 * 1024 * 1024) { showToast('La foto supera 7 MB. Elige una imagen más pequeña.'); return; }
  const reader = new FileReader();
  reader.onload = () => {
    attachedPhoto = String(reader.result || '');
    attachedPhotoName = file.name || 'Foto de la encomienda';
    photoThumb.src = attachedPhoto;
    photoFileName.textContent = attachedPhotoName;
    photoPreview.classList.remove('hidden');
  };
  reader.readAsDataURL(file);
}
function formatTimestamp(value) {
  return `${formatDate(value, { day: '2-digit', month: 'long', year: 'numeric' })} · ${formatTime(value)}`;
}
function openDetail(id) {
  const row = records.find((entry) => entry.id === id);
  if (!row) return;
  currentDetailId = id;
  const modal = document.querySelector('#detail-modal');
  document.querySelector('#modal-guide').textContent = row.guide;
  document.querySelector('#modal-destination').textContent = row.destination;
  document.querySelector('#modal-sender').textContent = row.sender;
  document.querySelector('#modal-receiver').textContent = row.receiver;
  document.querySelector('#modal-created').textContent = formatTimestamp(row.createdAt);
  const status = document.querySelector('#modal-status');
  status.textContent = row.status === 'dispatched' ? '↗ En ruta' : '◷ En bodega';
  status.className = `status-badge ${row.status}`;
  const photoWrap = document.querySelector('#modal-photo-wrap');
  photoWrap.classList.toggle('hidden', !row.photo);
  if (row.photo) document.querySelector('#modal-photo').src = row.photo;
  const hasDispatch = row.status === 'dispatched';
  document.querySelector('#modal-fleet-row').classList.toggle('hidden', !hasDispatch);
  document.querySelector('#modal-driver-row').classList.toggle('hidden', !hasDispatch);
  document.querySelector('#modal-dispatch-row').classList.toggle('hidden', !hasDispatch);
  document.querySelector('#modal-fleet').textContent = row.fleet || '—';
  document.querySelector('#modal-driver').textContent = row.driver || '—';
  document.querySelector('#modal-dispatch-time').textContent = formatTimestamp(row.dispatchAt);
  document.querySelector('#modal-dispatch-button').classList.toggle('hidden', hasDispatch);
  modal.classList.remove('hidden');
}
function closeModal() { document.querySelector('#detail-modal').classList.add('hidden'); }
function dispatchCurrent() {
  const row = records.find((entry) => entry.id === currentDetailId);
  if (!row || row.status === 'dispatched') return;
  const fleet = window.prompt('Número o nombre de flota/camión:');
  if (!fleet?.trim()) return;
  const driver = window.prompt('Nombre del conductor:');
  if (!driver?.trim()) return;
  row.fleet = fleet.trim();
  row.driver = driver.trim();
  row.status = 'dispatched';
  row.dispatchAt = new Date().toISOString();
  saveRecords();
  renderList();
  openDetail(row.id);
  showToast('Salida de bodega registrada con fecha y hora.');
}

document.querySelector('#generate-guide').addEventListener('click', () => {
  guideInput.value = makeGuide();
  guideInput.focus();
});
guideInput.value = makeGuide();
destination.addEventListener('change', () => {
  customDestinationWrap.classList.toggle('hidden', destination.value !== 'otro');
  document.querySelector('#custom-destination').required = destination.value === 'otro';
});
dispatchToggle.addEventListener('change', () => {
  dispatchFields.classList.toggle('hidden', !dispatchToggle.checked);
  document.querySelector('#fleet-number').required = dispatchToggle.checked;
  document.querySelector('#driver-name').required = dispatchToggle.checked;
  document.querySelector('#dispatch-timestamp').textContent = dispatchToggle.checked ? formatTimestamp(new Date()) : 'Se registran al guardar la salida';
});
document.querySelector('#take-photo').addEventListener('click', () => document.querySelector('#camera-input').click());
document.querySelector('#choose-photo').addEventListener('click', () => document.querySelector('#gallery-input').click());
for (const id of ['camera-input', 'gallery-input']) document.querySelector(`#${id}`).addEventListener('change', (event) => { attachPhoto(event.target.files?.[0]); event.target.value = ''; });
document.querySelector('#remove-photo').addEventListener('click', () => { attachedPhoto = ''; attachedPhotoName = ''; photoPreview.classList.add('hidden'); photoThumb.removeAttribute('src'); });
photoPreview.addEventListener('click', (event) => { if (event.target.closest('#remove-photo')) return; openImage(attachedPhoto); });
function openImage(src) { if (!src) return; document.querySelector('#full-image').src = src; document.querySelector('#image-viewer').classList.remove('hidden'); }
document.querySelector('#close-image').addEventListener('click', () => document.querySelector('#image-viewer').classList.add('hidden'));
document.querySelector('#modal-photo').addEventListener('click', (event) => openImage(event.currentTarget.src));
document.querySelector('#expand-photo').addEventListener('click', () => openImage(document.querySelector('#modal-photo').src));
document.querySelector('#modal-dispatch-button').addEventListener('click', dispatchCurrent);
document.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', closeModal));
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') { closeModal(); document.querySelector('#image-viewer').classList.add('hidden'); } });

document.querySelectorAll('.tab-button').forEach((button) => button.addEventListener('click', () => switchTab(button.dataset.tab)));
document.querySelector('#new-shipment').addEventListener('click', () => switchTab('register'));
document.querySelector('#empty-register').addEventListener('click', () => switchTab('register'));
document.querySelector('#search-input').addEventListener('input', renderList);
document.querySelector('#status-filter').addEventListener('change', renderList);

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const guide = guideInput.value.trim();
  if (records.some((row) => row.guide.toLocaleLowerCase('es') === guide.toLocaleLowerCase('es'))) {
    guideInput.setCustomValidity('Ese número de guía ya existe.');
    guideInput.reportValidity();
    guideInput.setCustomValidity('');
    return;
  }
  const chosenDestination = destination.value === 'otro' ? document.querySelector('#custom-destination').value.trim() : destination.value;
  const now = new Date().toISOString();
  const isDispatched = dispatchToggle.checked;
  const row = {
    id: `ship-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`,
    guide,
    sender: document.querySelector('#sender').value.trim(),
    receiver: document.querySelector('#receiver').value.trim(),
    destination: chosenDestination,
    createdAt: now,
    status: isDispatched ? 'dispatched' : 'warehouse',
    photo: attachedPhoto,
    photoName: attachedPhotoName,
    fleet: isDispatched ? document.querySelector('#fleet-number').value.trim() : '',
    driver: isDispatched ? document.querySelector('#driver-name').value.trim() : '',
    dispatchAt: isDispatched ? now : '',
  };
  records.unshift(row);
  if (!saveRecords()) { records.shift(); return; }
  form.reset();
  attachedPhoto = '';
  attachedPhotoName = '';
  photoPreview.classList.add('hidden');
  dispatchFields.classList.add('hidden');
  customDestinationWrap.classList.add('hidden');
  document.querySelector('#custom-destination').required = false;
  document.querySelector('#fleet-number').required = false;
  document.querySelector('#driver-name').required = false;
  document.querySelector('#dispatch-timestamp').textContent = 'Se registran al guardar la salida';
  guideInput.value = makeGuide();
  feedback.textContent = `Encomienda ${row.guide} guardada ${isDispatched ? 'y salida registrada' : 'en bodega'}.`;
  feedback.hidden = false;
  setTimeout(() => { feedback.hidden = true; }, 4200);
  renderList();
  showToast('Registro guardado en este dispositivo.');
});

document.querySelector('#profile-button').addEventListener('click', () => showToast('La vista previa no tiene cuentas de usuario configuradas.'));
renderList();
