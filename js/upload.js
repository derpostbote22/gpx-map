import { state, clearSession } from './state.js';
import { USERS } from './config.js';
import * as api from './api.js';
import { toast, escapeHtml } from './ui.js';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// Vercel caps the request body at ~4.5 MB, so the GPX is gzipped before it is
// sent. This is a sanity cap on the original (uncompressed) file size; the real
// gate is the compressed payload size below.
const MAX_RAW_BYTES = 100 * 1000 * 1000;
// Kept under Vercel's ~4.5 MB request-body limit (4,718,592 bytes), with room
// for the surrounding JSON.
const MAX_BODY_BASE64 = 4_400_000;

/** Gzips text and returns it base64-encoded, so uploads stay small. */
async function gzipToBase64(text) {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/** Shared HTML for the date-range fields (used by upload and edit). */
export function dateFieldsHtml({
  allowRough = true,
  mode = 'exact',
  startDate = '',
  endDate = '',
  year = '',
  month = '',
} = {}) {
  const currentYear = new Date().getFullYear();
  const exact = allowRough ? mode === 'exact' : true;

  const toggle = allowRough
    ? `<div class="field">
        <span>When was the ride? <em>(enter the exact dates if you know them)</em></span>
        <div class="seg" role="radiogroup">
          <label class="seg-opt"><input type="radio" name="dateMode" value="exact" ${exact ? 'checked' : ''} /> Exact dates</label>
          <label class="seg-opt"><input type="radio" name="dateMode" value="rough" ${exact ? '' : 'checked'} /> Only month / year</label>
        </div>
      </div>`
    : '';

  const roughRow = allowRough
    ? `<div class="row" data-dates="rough" ${exact ? 'hidden' : ''}>
        <label class="field">
          <span>Year <em>(required)</em></span>
          <input type="number" name="year" min="1900" max="2100" value="${year || currentYear}" />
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
      </div>`
    : '';

  return `
    ${toggle}
    <div class="row" data-dates="exact" ${exact ? '' : 'hidden'}>
      <label class="field">
        <span>Start date <em>(required)</em></span>
        <input type="date" name="startDate" min="1900-01-01" max="2100-12-31" value="${startDate}" />
      </label>
      <label class="field">
        <span>End date <em>(required)</em></span>
        <input type="date" name="endDate" min="1900-01-01" max="2100-12-31" value="${endDate}" />
      </label>
    </div>
    ${roughRow}`;
}

/** Wires the exact/rough toggle. Returns the form element. */
export function wireDateFields(form) {
  const exact = form.querySelector('[data-dates=exact]');
  const rough = form.querySelector('[data-dates=rough]');
  const setMode = (mode) => {
    const isExact = mode === 'exact';
    if (exact) exact.hidden = !isExact;
    if (rough) rough.hidden = isExact;
  };
  form.querySelectorAll('input[name=dateMode]').forEach((radio) => {
    radio.addEventListener('change', () => setMode(radio.value));
  });
  const initial = form.querySelector('input[name=dateMode]:checked');
  setMode(initial ? initial.value : 'exact');
  return form;
}

/**
 * Reads the date fields into a payload the API understands.
 * Returns { payload } or { error }.
 */
export function readDateFields(form) {
  const radio = form.querySelector('input[name=dateMode]:checked');
  const mode = radio ? radio.value : 'exact';
  if (mode === 'exact') {
    const startDate = form.startDate.value;
    const endDate = form.endDate.value;
    if (!startDate || !endDate) {
      return { error: 'Please enter both a start and an end date (or switch to “Only month / year”).' };
    }
    if (endDate < startDate) {
      return { error: 'The end date cannot be before the start date.' };
    }
    return { payload: { startDate, endDate } };
  }

  const year = form.year.value.trim();
  if (!/^\d{4}$/.test(year) || +year < 1900 || +year > 2100) {
    return { error: 'Please enter a valid year.' };
  }
  const month = form.month.value;
  return { payload: { date: month ? `${year}-${month}` : year } };
}

export function renderUpload(container, callbacks) {
  const { onUploaded, onSessionExpired } = callbacks;

  if (!state.user) {
    container.hidden = true;
    container.innerHTML = '';
    return;
  }
  container.hidden = false;

  container.innerHTML = `
    <h2>Upload a GPX file</h2>
    <form id="upload-form">
      <label class="field">
        <span>GPX file <em>(required)</em></span>
        <input type="file" name="file" accept=".gpx,application/gpx+xml,application/xml,text/xml" required />
      </label>
      ${dateFieldsHtml()}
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

  const form = wireDateFields(container.querySelector('#upload-form'));
  const status = container.querySelector('#upload-status');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const file = form.querySelector('input[type=file]').files[0];
    let owners = [...form.querySelectorAll('input[name=owner]:checked')].map((i) => i.value);
    if (!owners.includes(state.user.username)) owners.push(state.user.username);

    if (!file) {
      status.textContent = 'Please choose a GPX file.';
      return;
    }
    const dates = readDateFields(form);
    if (dates.error) {
      status.textContent = dates.error;
      return;
    }
    if (file.size > MAX_RAW_BYTES) {
      status.textContent = 'That file is larger than 100 MB.';
      return;
    }

    const submitBtn = form.querySelector('button[type=submit]');
    submitBtn.disabled = true;
    status.textContent = 'Uploading…';

    try {
      const gpxText = await file.text();
      let payload;

      if (typeof CompressionStream !== 'undefined') {
        const gpxGzip = await gzipToBase64(gpxText);
        if (gpxGzip.length > MAX_BODY_BASE64) {
          status.textContent = 'That GPX file is too large to upload.';
          return;
        }
        payload = { gpxGzip, originalName: file.name, ...dates.payload, users: owners };
      } else {
        if (gpxText.length > MAX_BODY_BASE64) {
          status.textContent = 'This browser cannot compress the file and it is too large.';
          return;
        }
        payload = { gpxText, originalName: file.name, ...dates.payload, users: owners };
      }

      const data = await api.upload(payload);
      status.textContent = '';
      toast('GPX uploaded', 'success');
      onUploaded(data);
      renderUpload(container, callbacks);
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
