import { USERS } from './config.js';
import { formatDate } from './ui.js';

function distKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Draws the elevation profile of a track onto the panel's canvas. */
export function renderProfile(container, track, points) {
  container.hidden = false;

  const title = container.querySelector('#profile-title');
  const canvas = container.querySelector('#profile-canvas');
  const ctx = canvas.getContext('2d');

  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(320, Math.round(rect.width * dpr));
  canvas.height = Math.max(100, Math.round(rect.height * dpr));

  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  const owners = (track.users || [])
    .map((username) => (USERS.find((u) => u.username === username) || {}).name || username)
    .join(', ');
  const label = formatDate(track.date, track.date_precision);
  title.textContent = `${track.name || 'ride'}${label ? ' — ' + label : ''}${owners ? '  ·  ' + owners : ''}`;

  // Cumulative distance and elevation series.
  const series = [];
  let distance = 0;
  let hasElevation = false;
  for (let i = 0; i < points.length; i++) {
    if (i > 0) {
      distance += distKm(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
    }
    const ele = points[i][2];
    if (ele != null) hasElevation = true;
    series.push({ dist: distance, ele });
  }

  if (!hasElevation || series.length < 2) {
    ctx.fillStyle = '#6b7280';
    ctx.font = `${14 * dpr}px system-ui, -apple-system, Segoe UI, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('No elevation data for this ride.', W / 2, H / 2);
    return;
  }

  const withEle = series.filter((p) => p.ele != null);
  const totalDist = series[series.length - 1].dist || 1;
  let minE = Infinity;
  let maxE = -Infinity;
  let ascent = 0;
  let descent = 0;
  for (const p of withEle) {
    if (p.ele < minE) minE = p.ele;
    if (p.ele > maxE) maxE = p.ele;
  }
  for (let i = 1; i < withEle.length; i++) {
    const diff = withEle[i].ele - withEle[i - 1].ele;
    if (diff > 0) ascent += diff;
    else descent -= diff;
  }

  const padL = 52 * dpr;
  const padR = 14 * dpr;
  const padT = 16 * dpr;
  const padB = 24 * dpr;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const xFor = (d) => padL + (d / totalDist) * plotW;
  const yFor = (e) => padT + (1 - (e - minE) / Math.max(1, maxE - minE)) * plotH;

  // Area fill.
  ctx.beginPath();
  ctx.moveTo(xFor(0), padT + plotH);
  for (const p of withEle) ctx.lineTo(xFor(p.dist), yFor(p.ele));
  ctx.lineTo(xFor(totalDist), padT + plotH);
  ctx.closePath();
  ctx.fillStyle = 'rgba(37, 99, 235, 0.15)';
  ctx.fill();

  // Profile line.
  ctx.beginPath();
  withEle.forEach((p, i) => {
    const x = xFor(p.dist);
    const y = yFor(p.ele);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = '#2563eb';
  ctx.lineWidth = 1.6 * dpr;
  ctx.stroke();

  // Axis labels.
  ctx.fillStyle = '#6b7280';
  ctx.font = `${11 * dpr}px system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.round(maxE)} m`, padL - 8 * dpr, padT + 6 * dpr);
  ctx.fillText(`${Math.round(minE)} m`, padL - 8 * dpr, padT + plotH);

  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillText('0 km', padL, H - 6 * dpr);
  ctx.textAlign = 'right';
  ctx.fillText(`${totalDist.toFixed(0)} km`, W - padR, H - 6 * dpr);

  // Summary, top-right.
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#374151';
  ctx.font = `${12 * dpr}px system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.fillText(
    `↑ ${Math.round(ascent).toLocaleString()} m    ↓ ${Math.round(descent).toLocaleString()} m`,
    W - padR,
    padT - 2 * dpr
  );
}
