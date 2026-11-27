import { state } from './state.js';
import * as api from './api.js';
import { USERS, EVERYONE_COLOR } from './config.js';
import { renderAuth } from './auth.js';
import { renderUpload } from './upload.js';
import { initMap, renderMap } from './map.js';
import { renderLeaderboard } from './leaderboard.js';
import { rawUrl } from './repo.js';
import { toast, escapeHtml } from './ui.js';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const authSection = document.getElementById('auth-section');
const uploadSection = document.getElementById('upload-section');
const legendEl = document.getElementById('legend');
const ridesEl = document.getElementById('rides');
const leaderboardEl = document.getElementById('leaderboard');
const leaderboardBody = document.getElementById('leaderboard-body');
const emptyState = document.getElementById('empty-state');
const configBanner = document.getElementById('config-banner');

function formatDate(date, precision) {
  if (!date) return '';
  const [year, month] = date.split('-');
  if (precision === 'year' || !month) return year;
  const index = parseInt(month, 10) - 1;
  return `${MONTHS[index] || ''} ${year}`.trim();
}

function renderLegend() {
  const rows = USERS.map(
    (u) =>
      `<div class="legend-row"><span class="swatch" style="background:${u.color}"></span>${escapeHtml(u.name)}</div>`
  );
  rows.push(
    `<div class="legend-row"><span class="swatch" style="background:${EVERYONE_COLOR}"></span>Everyone (3+)</div>`
  );
  rows.push('<div class="legend-row"><span class="dash-sample"></span>Dashed = shared by 2</div>');
  legendEl.innerHTML = rows.join('');
}

function renderRides() {
  if (!state.tracks.length) {
    ridesEl.innerHTML = '<p class="muted">No rides yet.</p>';
    return;
  }

  const sorted = [...state.tracks].sort((a, b) =>
    String(b.date || '').localeCompare(String(a.date || ''))
  );

  ridesEl.innerHTML = sorted
    .map((track) => {
      const owners = (track.users || [])
        .map((username) => (USERS.find((u) => u.username === username) || {}).name || username)
        .join(', ');
      const url = rawUrl(track.original_file || track.file);
      const km = track.distance_km != null ? `${Number(track.distance_km).toLocaleString()} km` : '';
      return `
        <div class="ride">
          <div class="ride-main">
            <div class="ride-name" title="${escapeHtml(track.name || '')}">${escapeHtml(track.name || 'track')}</div>
            <div class="ride-meta">${escapeHtml(formatDate(track.date, track.date_precision))}${km ? ' · ' + km : ''}<br>${escapeHtml(owners)}</div>
          </div>
          ${url ? `<a href="${url}" download>original</a>` : ''}
        </div>`;
    })
    .join('');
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
  renderRides();
}

async function draw() {
  emptyState.hidden = state.tracks.length > 0;
  await renderMap();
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

initMap();
setupMenu();
setupLeaderboard();
renderPanels();
loadTracks();
