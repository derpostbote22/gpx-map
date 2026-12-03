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
    if (file.size > MAX_RAW_BYTES) {
      status.textContent = 'That file is larger than 100 MB.';
      return;
    }

    const date = month ? `${year}-${month}` : year;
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
        payload = { gpxGzip, originalName: file.name, date, users: owners };
      } else {
        if (gpxText.length > MAX_BODY_BASE64) {
          status.textContent = 'This browser cannot compress the file and it is too large.';
          return;
        }
        payload = { gpxText, originalName: file.name, date, users: owners };
      }

      const data = await api.upload(payload);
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
