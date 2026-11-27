import { state, clearSession } from './state.js';
import { USERS } from './config.js';
import * as api from './api.js';
import { toast, escapeHtml } from './ui.js';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function renderUpload(container, callbacks) {
  const { onUploaded, onSessionExpired } = callbacks;

  if (!state.user) {
    container.hidden = true;
    container.innerHTML = '';
    return;
  }
  container.hidden = false;

  const currentYear = new Date().getFullYear();
  container.innerHTML = `
    <h2>Upload a GPX file</h2>
    <form id="upload-form">
      <label class="field">
        <span>GPX file <em>(required)</em></span>
        <input type="file" name="file" accept=".gpx,application/gpx+xml,application/xml,text/xml" required />
      </label>
      <div class="row">
        <label class="field">
          <span>Year <em>(required)</em></span>
          <input type="number" name="year" min="1900" max="2100" value="${currentYear}" required />
        </label>
        <label class="field">
          <span>Month <em>(optional)</em></span>
          <select name="month">
            <option value="">Default (June)</option>
            ${MONTHS.map((m, i) => `<option value="${String(i + 1).padStart(2, '0')}">${m}</option>`).join('')}
          </select>
        </label>
      </div>
      <fieldset class="owners">
        <legend>Attribute this ride to</legend>
        ${USERS.map((u) => `
          <label class="check">
            <input type="checkbox" name="owner" value="${u.username}"
              ${u.username === state.user.username ? 'checked disabled' : ''} />
            <span>${escapeHtml(u.name)}</span>
          </label>`).join('')}
      </fieldset>
      <button type="submit" class="primary">Upload</button>
      <p class="status" id="upload-status"></p>
    </form>
  `;

  const form = container.querySelector('#upload-form');
  const status = container.querySelector('#upload-status');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const file = form.querySelector('input[type=file]').files[0];
    const year = form.year.value.trim();
    const month = form.month.value;
    let owners = [...form.querySelectorAll('input[name=owner]:checked')].map((i) => i.value);
    if (!owners.includes(state.user.username)) owners.push(state.user.username);

    if (!file) {
      status.textContent = 'Please choose a GPX file.';
      return;
    }
    if (!/^\d{4}$/.test(year) || +year < 1900 || +year > 2100) {
      status.textContent = 'Please enter a valid year.';
      return;
    }
    if (file.size > 4_000_000) {
      status.textContent = 'That file is larger than 4 MB.';
      return;
    }

    const date = month ? `${year}-${month}` : year;
    const submitBtn = form.querySelector('button[type=submit]');
    submitBtn.disabled = true;
    status.textContent = 'Uploading…';

    try {
      const gpxText = await file.text();
      const data = await api.upload({ gpxText, originalName: file.name, date, users: owners });
      status.textContent = '';
      toast('GPX uploaded', 'success');
      form.reset();
      onUploaded(data);
    } catch (err) {
      if (err.unauthorized) {
        clearSession();
        onSessionExpired();
      } else {
        status.textContent = err.message;
      }
    } finally {
      submitBtn.disabled = false;
    }
  });
}
