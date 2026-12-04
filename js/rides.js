import { state, clearSession } from './state.js';
import { USERS } from './config.js';
import * as api from './api.js';
import { rawUrl } from './repo.js';
import { formatDate, escapeHtml, toast } from './ui.js';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** Wires up the (once-only) edit-modal close behaviour. */
export function initRides() {
  const modal = document.getElementById('edit');
  document.getElementById('edit-close').addEventListener('click', closeEdit);
  modal.addEventListener('click', (event) => {
    if (event.target === modal) closeEdit();
  });
}

function closeEdit() {
  const modal = document.getElementById('edit');
  modal.classList.remove('open');
  modal.setAttribute('aria-hidden', 'true');
}

/** Renders the sidebar list of rides. callbacks = { onSelect, onChange }. */
export function renderRides(container, callbacks = {}) {
  const { onSelect, onChange } = callbacks;

  if (!state.tracks.length) {
    container.innerHTML = '<p class="muted">No rides yet.</p>';
    return;
  }

  const sorted = [...state.tracks].sort((a, b) =>
    String(b.date || '').localeCompare(String(a.date || ''))
  );

  container.innerHTML = sorted
    .map((track) => {
      const owners = (track.users || [])
        .map((username) => (USERS.find((u) => u.username === username) || {}).name || username)
        .join(', ');
      const km = track.distance_km != null ? `${Number(track.distance_km).toLocaleString()} km` : '';
      const actions = state.user
        ? `<button class="link-btn" data-action="edit" title="Edit date &amp; riders">✎</button>
           <button class="link-btn" data-action="delete" title="Delete ride">🗑</button>`
        : '';
      const selected = track.id === state.selectedId ? ' selected' : '';

      return `
        <div class="ride${selected}" data-id="${track.id}">
          <div class="ride-main" role="button" tabindex="0" title="Show on map &amp; elevation profile">
            <div class="ride-name" title="${escapeHtml(track.name || '')}">${escapeHtml(track.name || 'track')}</div>
            <div class="ride-meta">${escapeHtml(formatDate(track.date, track.date_precision))}${km ? ' · ' + km : ''}<br>${escapeHtml(owners)}</div>
          </div>
          <div class="ride-actions">
            <button class="link-btn" data-action="download" title="Download original GPX">⤓</button>
            ${actions}
          </div>
        </div>`;
    })
    .join('');

  container.querySelectorAll('.ride').forEach((row) => {
    const id = row.dataset.id;
    const track = state.tracks.find((t) => t.id === id);
    const main = row.querySelector('.ride-main');
    const downloadBtn = row.querySelector('[data-action=download]');
    const editBtn = row.querySelector('[data-action=edit]');
    const deleteBtn = row.querySelector('[data-action=delete]');

    if (main && onSelect) {
      main.addEventListener('click', () => onSelect(id));
      main.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect(id);
        }
      });
    }
    if (downloadBtn && track) downloadBtn.addEventListener('click', () => downloadGpx(track));
    if (editBtn) editBtn.addEventListener('click', () => openEdit(id, onChange));
    if (deleteBtn) deleteBtn.addEventListener('click', () => removeRide(id, onChange));
  });
}

/** Fetches the GPX and saves it, rather than opening the raw text in a tab. */
async function downloadGpx(track) {
  const url = rawUrl(track.original_file || track.file);
  if (!url) {
    toast('No file available to download.', 'error');
    return;
  }
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.blob();
    const objectUrl = URL.createObjectURL(new Blob([data], { type: 'application/gpx+xml' }));
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = track.name || 'ride.gpx';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 2000);
  } catch (err) {
    toast('Could not download the file.', 'error');
  }
}

function openEdit(id, onChange) {
  const track = state.tracks.find((t) => t.id === id);
  if (!track) return;

  const modal = document.getElementById('edit');
  const body = document.getElementById('edit-body');
  const year = String(track.date || '').slice(0, 4) || String(new Date().getFullYear());
  const month = track.date_precision === 'year' ? '' : String(track.date || '').slice(5, 7);

  body.innerHTML = `
    <p class="muted" style="margin: 0 0 10px">${escapeHtml(track.name || 'ride')}</p>
    <form id="edit-form">
      <div class="row">
        <label class="field">
          <span>Year <em>(required)</em></span>
          <input type="number" name="year" min="1900" max="2100" value="${year}" required />
        </label>
        <label class="field">
          <span>Month <em>(optional)</em></span>
          <select name="month">
            <option value="">Default (June)</option>
            ${MONTHS.map((m, i) => {
              const value = String(i + 1).padStart(2, '0');
              return `<option value="${value}" ${value === month ? 'selected' : ''}>${m}</option>`;
            }).join('')}
          </select>
        </label>
      </div>
      <fieldset class="owners">
        <legend>Attributed to</legend>
        ${USERS.map((u) => `
          <label class="check">
            <input type="checkbox" name="owner" value="${u.username}" ${(track.users || []).includes(u.username) ? 'checked' : ''} />
            <span>${escapeHtml(u.name)}</span>
          </label>`).join('')}
      </fieldset>
      <button type="submit" class="primary">Save changes</button>
      <p class="status" id="edit-status"></p>
    </form>`;

  modal.classList.add('open');
  modal.setAttribute('aria-hidden', 'false');

  const form = body.querySelector('#edit-form');
  const status = body.querySelector('#edit-status');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const enteredYear = form.year.value.trim();
    const enteredMonth = form.month.value;
    const owners = [...form.querySelectorAll('input[name=owner]:checked')].map((i) => i.value);

    if (!/^\d{4}$/.test(enteredYear) || +enteredYear < 1900 || +enteredYear > 2100) {
      status.textContent = 'Please enter a valid year.';
      return;
    }

    const date = enteredMonth ? `${enteredYear}-${enteredMonth}` : enteredYear;
    try {
      const data = await api.editRide(id, date, owners);
      closeEdit();
      state.tracks = data.tracks || state.tracks;
      toast('Ride updated', 'success');
      if (onChange) onChange();
    } catch (err) {
      if (err.unauthorized) {
        clearSession();
        closeEdit();
        toast('Session expired — please log in again.', 'error');
        if (onChange) onChange();
      } else {
        status.textContent = err.message;
      }
    }
  });
}

async function removeRide(id, onChange) {
  const track = state.tracks.find((t) => t.id === id);
  if (!track) return;

  const label = track.name || 'this ride';
  if (!window.confirm(`Delete "${label}"?\n\nThis removes the GPX file from the repository and cannot be undone.`)) {
    return;
  }

  try {
    const data = await api.deleteRide(id);
    state.tracks = data.tracks || state.tracks.filter((t) => t.id !== id);
    if (state.selectedId === id) state.selectedId = null;
    toast('Ride deleted', 'success');
    if (onChange) onChange();
  } catch (err) {
    if (err.unauthorized) {
      clearSession();
      toast('Session expired — please log in again.', 'error');
      if (onChange) onChange();
    } else {
      toast(err.message, 'error');
    }
  }
}
