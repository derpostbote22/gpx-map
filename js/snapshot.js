import { state } from './state.js';
import { loadAllPoints } from './gpxCache.js';
import { renderSnapshotScene, mainMapAspect } from './render.js';
import { aggregate } from './leaderboard.js';
import { toast } from './ui.js';

export function initSnapshot() {
  const modal = document.getElementById('snapshot');
  const canvas = document.getElementById('snapshot-canvas');
  const sizeSelect = document.getElementById('snapshot-size');
  const includeLeaderboard = document.getElementById('snapshot-leaderboard');
  const downloadBtn = document.getElementById('snapshot-download');
  const status = document.getElementById('snapshot-status');
  const closeBtn = document.getElementById('snapshot-close');
  const toggle = document.getElementById('snapshot-toggle');

  let loaded = null;

  function subtitle() {
    if (!state.tracks.length) return 'No rides yet';
    const dates = state.tracks.map((t) => t.date).filter(Boolean).sort();
    const totalKm = state.tracks.reduce((sum, t) => sum + (Number(t.distance_km) || 0), 0);
    return `${dates[0]} to ${dates[dates.length - 1]}  ·  ${state.tracks.length} rides  ·  ${Math.round(totalKm).toLocaleString()} km`;
  }

  async function draw() {
    const width = parseInt(sizeSelect.value, 10) || 2400;
    canvas.width = width;
    canvas.height = Math.round(width / mainMapAspect());

    status.textContent = `Rendering ${canvas.width} × ${canvas.height} px…`;
    // Let the status paint before the (synchronous) render blocks the thread.
    await new Promise((resolve) => setTimeout(resolve, 0));

    try {
      loaded = await loadAllPoints(state.tracks);
      await renderSnapshotScene(canvas, {
        loaded,
        rows: includeLeaderboard.checked ? aggregate() : null,
        title: 'Our Rides',
        subtitle: subtitle(),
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
}
