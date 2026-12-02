import { state } from './state.js';
import { loadAllPoints } from './gpxCache.js';
import { renderSnapshotScene, mainMapAspect } from './render.js';
import { aggregate } from './leaderboard.js';
import { toast } from './ui.js';

const WIDTH = 2400;
const HEIGHT = Math.round(WIDTH / mainMapAspect());

export function initSnapshot() {
  const modal = document.getElementById('snapshot');
  const canvas = document.getElementById('snapshot-canvas');
  const includeLeaderboard = document.getElementById('snapshot-leaderboard');
  const downloadBtn = document.getElementById('snapshot-download');
  const status = document.getElementById('snapshot-status');
  const closeBtn = document.getElementById('snapshot-close');
  const toggle = document.getElementById('snapshot-toggle');

  canvas.width = WIDTH;
  canvas.height = HEIGHT;

  let loaded = null;

  function subtitle() {
    if (!state.tracks.length) return 'No rides yet';
    const dates = state.tracks.map((t) => t.date).filter(Boolean).sort();
    const totalKm = state.tracks.reduce((sum, t) => sum + (Number(t.distance_km) || 0), 0);
    return `${dates[0]} to ${dates[dates.length - 1]}  ·  ${state.tracks.length} rides  ·  ${Math.round(totalKm).toLocaleString()} km`;
  }

  async function draw() {
    status.textContent = 'Loading rides…';
    try {
      loaded = await loadAllPoints(state.tracks);
      await renderSnapshotScene(canvas, {
        loaded,
        rows: includeLeaderboard.checked ? aggregate() : null,
        title: 'Our Rides',
        subtitle: subtitle(),
      });
      status.textContent = includeLeaderboard.checked
        ? 'Snapshot ready, with leaderboard.'
        : 'Snapshot ready.';
    } catch (err) {
      status.textContent = (err && err.message) || 'Could not render the snapshot.';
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

  downloadBtn.addEventListener('click', () => {
    canvas.toBlob((blob) => {
      if (!blob) {
        toast('Could not create the image.', 'error');
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `our-rides-map-${new Date().toISOString().slice(0, 10)}.png`;
      link.click();
      URL.revokeObjectURL(url);
    }, 'image/png');
  });
}
