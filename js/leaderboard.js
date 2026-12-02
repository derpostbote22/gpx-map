import { state } from './state.js';
import { USERS } from './config.js';
import { escapeHtml } from './ui.js';

export function aggregate() {
  const perUser = new Map();
  for (const user of USERS) {
    perUser.set(user.username, {
      ...user,
      distance: 0,
      elevation: 0,
      countries: new Set(),
      rides: 0,
    });
  }

  for (const track of state.tracks) {
    for (const username of track.users || []) {
      const record = perUser.get(username);
      if (!record) continue;
      record.distance += Number(track.distance_km) || 0;
      record.elevation += Number(track.elevation_gain_m) || 0;
      record.rides += 1;
      for (const code of track.countries || []) record.countries.add(code);
    }
  }

  return [...perUser.values()];
}

function formatKm(km) {
  return km >= 100 ? Math.round(km).toLocaleString() : km.toFixed(1);
}

function column(title, rows, valueOf, format) {
  const sorted = [...rows].sort((a, b) => valueOf(b) - valueOf(a));
  return `
    <div class="lb-col">
      <h3>${title}</h3>
      <table>
        <tbody>
          ${sorted.map((row, index) => `
            <tr>
              <td class="rank">${index + 1}</td>
              <td><span class="lb-name"><span class="swatch" style="background:${row.color}"></span>${escapeHtml(row.name)}</span></td>
              <td class="value">${format(valueOf(row), row)}</td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
}

export function renderLeaderboard(container) {
  if (!state.tracks.length) {
    container.innerHTML = '<p class="muted">No rides yet — the leaderboard will appear once rides are uploaded.</p>';
    return;
  }

  const rows = aggregate();
  container.innerHTML = [
    column('Total distance', rows, (r) => r.distance, (v) => `${formatKm(v)} km`),
    column('Metres climbed', rows, (r) => r.elevation, (v) => `${Math.round(v).toLocaleString()} m`),
    column(
      'Countries visited',
      rows,
      (r) => r.countries.size,
      (v, r) => `${v} <span class="muted">${[...r.countries].sort().join(' ')}</span>`
    ),
  ].join('');
}
