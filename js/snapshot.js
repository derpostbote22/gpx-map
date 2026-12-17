import { state } from './state.js';
import { USERS, HIGHLIGHT_COLOR } from './config.js';
import { loadAllPoints } from './gpxCache.js';
import { renderSnapshotScene, mainMapAspect } from './render.js';
import { aggregate } from './leaderboard.js';
import { toast, formatIsoDate } from './ui.js';

/** Builds a minimal single-page PDF (A-series size) with the snapshot as a JPEG. */
function buildPdf(jpegBytes, imgW, imgH, pageWmm, pageHmm) {
  const mmToPt = (mm) => (mm * 72) / 25.4;
  const pageW = mmToPt(pageWmm);
  const pageH = mmToPt(pageHmm);

  const encoder = new TextEncoder();
  const parts = [];
  let length = 0;
  const offsets = [];
  const push = (data) => {
    const bytes = typeof data === 'string' ? encoder.encode(data) : data;
    parts.push(bytes);
    length += bytes.length;
  };

  // Fit the image to the page, centred.
  const scale = Math.min(pageW / imgW, pageH / imgH);
  const drawW = imgW * scale;
  const drawH = imgH * scale;
  const x = (pageW - drawW) / 2;
  const y = (pageH - drawH) / 2;
  const content = encoder.encode(
    `q\n${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm\n/Im0 Do\nQ\n`
  );

  push('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // binary marker

  offsets[1] = length;
  push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  offsets[2] = length;
  push('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
  offsets[3] = length;
  push(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] ` +
      '/Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>\nendobj\n'
  );
  offsets[4] = length;
  push(`4 0 obj\n<< /Length ${content.length} >>\nstream\n`);
  push(content);
  push('endstream\nendobj\n');
  offsets[5] = length;
  push(
    `5 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  push(jpegBytes);
  push('\nendstream\nendobj\n');

  const xrefStart = length;
  let xref = 'xref\n0 6\n0000000000 65535 f \n';
  for (let i = 1; i <= 5; i += 1) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  push(xref);
  push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let pos = 0;
  for (const part of parts) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

export function initSnapshot() {
  const modal = document.getElementById('snapshot');
  const canvas = document.getElementById('snapshot-canvas');
  const sizeSelect = document.getElementById('snapshot-size');
  const includeLeaderboard = document.getElementById('snapshot-leaderboard');
  const downloadBtn = document.getElementById('snapshot-download');
  const pdfBtn = document.getElementById('snapshot-pdf');
  const status = document.getElementById('snapshot-status');
  const closeBtn = document.getElementById('snapshot-close');
  const toggle = document.getElementById('snapshot-toggle');

  let loaded = null;

  function visibleTracks() {
    return state.focusUser
      ? state.tracks.filter((t) => (t.users || []).includes(state.focusUser))
      : state.tracks;
  }

  function focusName() {
    const user = USERS.find((u) => u.username === state.focusUser);
    return user ? user.name : state.focusUser;
  }

  function subtitle(tracks) {
    if (!tracks.length) return 'No rides yet';
    const starts = tracks.map((t) => t.start_date || t.date).filter(Boolean).sort();
    const ends = tracks.map((t) => t.end_date || t.date).filter(Boolean).sort();
    const totalKm = tracks.reduce((sum, t) => sum + (Number(t.distance_km) || 0), 0);
    const from = formatIsoDate(starts[0]);
    const to = formatIsoDate(ends[ends.length - 1]);
    return `${from} \u2013 ${to}  ·  ${tracks.length} rides  ·  ${Math.round(totalKm).toLocaleString()} km`;
  }

  async function draw() {
    const width = parseInt(sizeSelect.value, 10) || 2400;
    canvas.width = width;
    canvas.height = Math.round(width / mainMapAspect());

    status.textContent = `Rendering ${canvas.width} × ${canvas.height} px…`;
    // Let the status paint before the (synchronous) render blocks the thread.
    await new Promise((resolve) => setTimeout(resolve, 0));

    try {
      const tracks = visibleTracks();
      loaded = await loadAllPoints(tracks);
      const rows = includeLeaderboard.checked
        ? aggregate().filter((r) => !state.focusUser || r.username === state.focusUser)
        : null;
      await renderSnapshotScene(canvas, {
        loaded,
        rows,
        title: state.focusUser ? `${focusName()}'s Rides` : 'Our Rides',
        subtitle: subtitle(tracks),
        focusUser: state.focusUser,
        focusColor: HIGHLIGHT_COLOR,
      });
      status.textContent = `Ready — ${canvas.width} × ${canvas.height} px${
        includeLeaderboard.checked ? ', with leaderboard' : ''
      }.`;
    } catch (err) {
      status.textContent =
        (err && err.message) ||
        'Could not render the snapshot — try a smaller print size.';
    }
  }

  function open() {
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    draw();
  }

  function close() {
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
  }

  toggle.addEventListener('click', open);
  closeBtn.addEventListener('click', close);
  modal.addEventListener('click', (event) => {
    if (event.target === modal) close();
  });
  includeLeaderboard.addEventListener('change', draw);
  sizeSelect.addEventListener('change', draw);

  downloadBtn.addEventListener('click', () => {
    canvas.toBlob((blob) => {
      if (!blob) {
        toast('Could not create the image — try a smaller print size.', 'error');
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `our-rides-map-${canvas.width}px-${new Date().toISOString().slice(0, 10)}.png`;
      link.click();
      URL.revokeObjectURL(url);
    }, 'image/png');
  });

  pdfBtn.addEventListener('click', async () => {
    const option = sizeSelect.selectedOptions[0];
    const [pageWmm, pageHmm] = (option.dataset.mm || '420x297').split('x').map(Number);
    const jpegBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.95));
    if (!jpegBlob) {
      toast('Could not create the PDF — try a smaller print size.', 'error');
      return;
    }
    const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
    const pdf = buildPdf(jpegBytes, canvas.width, canvas.height, pageWmm, pageHmm);
    const url = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `our-rides-map-${canvas.width}px-${new Date().toISOString().slice(0, 10)}.pdf`;
    link.click();
    URL.revokeObjectURL(url);
  });
}
