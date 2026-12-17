import { state } from './state.js';
import * as api from './api.js';
import { USERS, EVERYONE_COLOR, HIGHLIGHT_COLOR } from './config.js';
import { exportCombinedGpx, exportCsv } from './export.js';
import { renderAuth } from './auth.js';
import { renderUpload } from './upload.js';
import { initMap, renderMap, updateMapSelection, fitTrack } from './map.js';
import { renderLeaderboard } from './leaderboard.js';
import { initSnapshot } from './snapshot.js';
import { initVideo } from './video.js';
import { initRides, renderRides } from './rides.js';
import { loadPoints } from './gpxCache.js';
import { renderProfile } from './profile.js';
import { toast, escapeHtml } from './ui.js';

const authSection = document.getElementById('auth-section');
const uploadSection = document.getElementById('upload-section');
const legendEl = document.getElementById('legend');
const ridesEl = document.getElementById('rides');
const profileEl = document.getElementById('profile');
const leaderboardEl = document.getElementById('leaderboard');
const leaderboardBody = document.getElementById('leaderboard-body');
const emptyState = document.getElementById('empty-state');
const configBanner = document.getElementById('config-banner');

const ridesCallbacks = {
  onSelect: (id) => selectTrack(id, { fit: true }),
  onChange: () => {
    renderPanels();
    draw();
  },
};

/** Selects (or toggles off) a ride, updating map, list and profile. */
function selectTrack(id, options = {}) {
  state.selectedId = id && state.selectedId !== id ? id : null;
  updateMapSelection();
  if (state.selectedId && options.fit) fitTrack(state.selectedId);
  renderRides(ridesEl, ridesCallbacks);
  updateProfile();
}

async function updateProfile() {
  const track = state.tracks.find((t) => t.id === state.selectedId);
  if (!track) {
    profileEl.hidden = true;
    return;
  }
  const points = await loadPoints(track);
  renderProfile(profileEl, track, points);
}

async function setFocus(username) {
  state.focusUser = username && state.focusUser !== username ? username : null;
  if (state.focusUser) state.selectedId = null;
  renderPanels();
  await draw();
}

function renderLegend() {
  const focus = state.focusUser;
  const riderRows = USERS.map((u) => {
    const active = focus === u.username ? ' active' : '';
    const dim = focus && !active ? ' dim' : '';
    return `<button type="button" class="legend-row rider${active}${dim}" data-user="${u.username}">
      <span class="swatch" style="background:${focus ? HIGHLIGHT_COLOR : u.color}"></span>${escapeHtml(u.name)}
    </button>`;
  }).join('');

  const extras = `
    <div class="legend-row"><span class="swatch" style="background:${EVERYONE_COLOR}"></span>Everyone (4+)</div>
    <div class="legend-row"><span class="dash-sample"></span>Dashed = shared by 2</div>
    <div class="legend-row"><span class="dash3-sample"></span>Alternating = shared by 3</div>`;

  const focusBar = focus
    ? `<div class="focus-bar">
         <span>Focus: <strong>${escapeHtml((USERS.find((u) => u.username === focus) || {}).name || focus)}</strong></span>
         <span class="focus-actions">
           <button type="button" class="link-btn" data-export="gpx" title="Download all their GPX tracks">GPX</button>
           <button type="button" class="link-btn" data-export="csv" title="Download a CSV list">CSV</button>
           <button type="button" class="link-btn" data-focus-clear>Show all</button>
         </span>
       </div>`
    : '<p class="muted" style="margin:8px 0 0">Click a rider to focus on their rides and export them.</p>';

  legendEl.innerHTML = `${riderRows}${extras}${focusBar}`;

  legendEl.querySelectorAll('[data-user]').forEach((btn) => {
    btn.addEventListener('click', () => setFocus(btn.dataset.user));
  });
  const clearBtn = legendEl.querySelector('[data-focus-clear]');
  if (clearBtn) clearBtn.addEventListener('click', () => setFocus(null));
  const gpxBtn = legendEl.querySelector('[data-export=gpx]');
  if (gpxBtn) gpxBtn.addEventListener('click', () => exportCombinedGpx());
  const csvBtn = legendEl.querySelector('[data-export=csv]');
  if (csvBtn) csvBtn.addEventListener('click', () => exportCsv());
}

function renderPanels() {
  renderAuth(authSection, () => {
    renderPanels();
    draw();
  });

  renderUpload(uploadSection, {
    onUploaded: (data) => {
      state.tracks = data.tracks || state.tracks;
      renderPanels();
      draw();
    },
    onSessionExpired: () => {
      toast('Session expired — please log in again.', 'error');
      renderPanels();
    },
  });

  renderLegend();
  renderRides(ridesEl, ridesCallbacks);
}

async function draw() {
  if (state.selectedId && !state.tracks.some((t) => t.id === state.selectedId)) {
    state.selectedId = null;
  }
  emptyState.hidden = state.tracks.length > 0;
  await renderMap();
  updateProfile();
  if (leaderboardEl.classList.contains('open')) renderLeaderboard(leaderboardBody);
}

async function loadTracks() {
  try {
    const data = await api.getTracks();
    state.tracks = data.tracks || [];
    state.repo = data.repo || null;
    state.configured = data.configured !== false;
  } catch {
    state.tracks = [];
    state.repo = null;
    state.configured = false;
    toast('Could not load tracks.', 'error');
  }

  if (!state.configured) {
    configBanner.hidden = false;
    configBanner.textContent =
      'Server not configured yet — set GITHUB_TOKEN and GITHUB_REPO in your Vercel project. See README.md.';
  } else {
    configBanner.hidden = true;
  }

  renderPanels();
  await draw();
}

function setupMenu() {
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('overlay');

  const open = () => {
    sidebar.classList.add('open');
    sidebar.setAttribute('aria-hidden', 'false');
    overlay.classList.add('show');
  };
  const close = () => {
    sidebar.classList.remove('open');
    sidebar.setAttribute('aria-hidden', 'true');
    overlay.classList.remove('show');
  };

  document.getElementById('menu-toggle').addEventListener('click', open);
  document.getElementById('menu-close').addEventListener('click', close);
  overlay.addEventListener('click', close);
}

function setupLeaderboard() {
  const open = () => {
    renderLeaderboard(leaderboardBody);
    leaderboardEl.classList.add('open');
    leaderboardEl.setAttribute('aria-hidden', 'false');
  };
  const close = () => {
    leaderboardEl.classList.remove('open');
    leaderboardEl.setAttribute('aria-hidden', 'true');
  };

  document.getElementById('leaderboard-toggle').addEventListener('click', open);
  document.getElementById('leaderboard-close').addEventListener('click', close);
  leaderboardEl.addEventListener('click', (event) => {
    if (event.target === leaderboardEl) close();
  });
}

document.getElementById('profile-close').addEventListener('click', () => selectTrack(null));
window.addEventListener('resize', () => {
  if (state.selectedId) updateProfile();
});

initMap({ onSelect: (id) => selectTrack(id) });
setupMenu();
setupLeaderboard();
initSnapshot();
initVideo();
initRides();
renderPanels();
loadTracks();
