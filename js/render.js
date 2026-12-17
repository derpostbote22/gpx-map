import { USERS, USER_COLORS, EVERYONE_COLOR, HIGHLIGHT_COLOR, DIMMED_COLOR } from './config.js';

/**
 * Canvas renderer used by both the downloadable snapshot and the time-lapse
 * video. It draws a world map from the bundled country boundaries (no tiles),
 * so the output looks like the original notebook figure and works offline.
 */

const WORLD_URL = 'assets/world.json';

export const MAIN_EXTENT = { lonMin: -169.9, lonMax: 169.9, latMin: -57, latMax: 75 };
export const EUROPE_EXTENT = { lonMin: -6, lonMax: 25, latMin: 41, latMax: 65 };

let worldPromise = null;

export function loadWorld() {
  if (!worldPromise) {
    worldPromise = fetch(WORLD_URL).then((res) => {
      if (!res.ok) throw new Error('Could not load world map data');
      return res.json();
    });
  }
  return worldPromise;
}

// ---------------------------------------------------------------- projections

const MERCATOR_LAT_LIMIT = 85.05112878;

export function mercY(lat) {
  const clamped = Math.max(-MERCATOR_LAT_LIMIT, Math.min(MERCATOR_LAT_LIMIT, lat));
  const s = Math.sin((clamped * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
}

/** Natural width:height of the main Mercator extent (so maps aren't stretched). */
export function mainMapAspect() {
  const yRange = mercY(MAIN_EXTENT.latMin) - mercY(MAIN_EXTENT.latMax);
  const xRange = (MAIN_EXTENT.lonMax - MAIN_EXTENT.lonMin) / 360;
  return xRange / yRange;
}

/** Natural width:height of the Europe inset extent. */
export function europeAspect() {
  return (
    (EUROPE_EXTENT.lonMax - EUROPE_EXTENT.lonMin) /
    (EUROPE_EXTENT.latMax - EUROPE_EXTENT.latMin)
  );
}

/** Web-Mercator projector (matches the notebook's main map). */
export function mercatorProjector(extent, box) {
  const yTop = mercY(extent.latMax);
  const yBottom = mercY(extent.latMin);
  return (lat, lon) => [
    box.x + ((lon - extent.lonMin) / (extent.lonMax - extent.lonMin)) * box.w,
    box.y + ((mercY(lat) - yTop) / (yBottom - yTop)) * box.h,
  ];
}

/** Equirectangular projector (matches the notebook's Europe inset). */
export function plateCarreeProjector(extent, box) {
  return (lat, lon) => [
    box.x + ((lon - extent.lonMin) / (extent.lonMax - extent.lonMin)) * box.w,
    box.y + ((extent.latMax - lat) / (extent.latMax - extent.latMin)) * box.h,
  ];
}

// -------------------------------------------------------------------- drawing

function polygonsOf(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates;
  return [];
}

/** Traces a polygon, unwrapping longitudes so shapes crossing the antimeridian
 *  don't smear across the map. */
function tracePolygon(ctx, polygon, project) {
  for (const ring of polygon) {
    let prevLon = null;
    for (let i = 0; i < ring.length; i++) {
      let lon = ring[i][0];
      const lat = ring[i][1];
      if (prevLon !== null) {
        while (lon - prevLon > 180) lon -= 360;
        while (lon - prevLon < -180) lon += 360;
      }
      prevLon = lon;
      const [x, y] = project(lat, lon);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
}

export function drawWorld(ctx, world, project, { land, border, lineWidth = 1 }) {
  ctx.fillStyle = land;
  ctx.strokeStyle = border;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = 'round';
  for (const feature of world) {
    for (const polygon of polygonsOf(feature.geometry)) {
      ctx.beginPath();
      tracePolygon(ctx, polygon, project);
      ctx.fill();
      ctx.stroke();
    }
  }
}

function strokePath(ctx, points, color, lineWidth, opacity, dash) {
  ctx.save();
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.globalAlpha = opacity;
  ctx.lineCap = dash ? 'butt' : 'round';
  ctx.lineJoin = 'round';
  if (dash) ctx.setLineDash(dash);
  for (let i = 0; i < points.length; i++) {
    const [x, y] = points[i];
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws tracks by ownership: one owner solid, two owners solid + dashed, three
 * owners alternating the three colours, four or more black ("Everyone").
 * `items` is [{ track, points }] where points are [lat, lon] pairs.
 */
export function drawTracks(
  ctx,
  items,
  project,
  { lineWidth = 2, opacity = 0.9, focusUser = null, focusColor = HIGHLIGHT_COLOR } = {}
) {
  for (const { track, points } of items) {
    if (!points || points.length < 2) continue;
    const path = points.map((p) => project(p[0], p[1]));

    if (focusUser) {
      const match = (track.users || []).includes(focusUser);
      strokePath(ctx, path, match ? focusColor : DIMMED_COLOR, lineWidth, match ? 1 : 0.12);
      continue;
    }

    const owners = (track.users || []).filter((u) => USER_COLORS[u]);

    if (owners.length >= 4) {
      strokePath(ctx, path, EVERYONE_COLOR, lineWidth, opacity);
    } else if (owners.length === 3) {
      // Alternate the three riders' colours. The phase is baked into
      // multi-element dash arrays (each has period 3d, "on" at a different
      // point), which works on both canvas and SVG renderers.
      const d = lineWidth * 3;
      const patterns = [
        [d, d * 2],
        [0, d, d, d],
        [0, d * 2, d, 0],
      ];
      owners.slice(0, 3).forEach((username, k) => {
        strokePath(ctx, path, USER_COLORS[username], lineWidth, 1, patterns[k]);
      });
    } else if (owners.length === 2) {
      strokePath(ctx, path, USER_COLORS[owners[0]], lineWidth, opacity);
      strokePath(ctx, path, USER_COLORS[owners[1]], lineWidth, 1, [
        lineWidth * 2.2,
        lineWidth * 2.2,
      ]);
    } else {
      strokePath(ctx, path, owners[0] ? USER_COLORS[owners[0]] : '#666', lineWidth, opacity);
    }
  }
}

// ------------------------------------------------------------------- helpers

function roundRect(ctx, x, y, w, h, r) {
  if (ctx.roundRect) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function panel(ctx, x, y, w, h, r, alpha = 0.9) {
  roundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = `rgba(255,255,255,${alpha})`;
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.15)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function countryCount(row) {
  if (row.countries && typeof row.countries.size === 'number') return row.countries.size;
  return Number(row.countryCount) || 0;
}

function formatKm(km) {
  return km >= 100 ? Math.round(km).toLocaleString() : km.toFixed(1);
}

function legendEntries() {
  const entries = USERS.map((u) => ({ color: u.color, label: u.name, dash: false }));
  entries.push({ color: EVERYONE_COLOR, label: 'Everyone (4+)', dash: false });
  entries.push({ color: '#555555', label: 'Dashed = shared by 2', dash: true });
  entries.push({ color: '#555555', label: 'Alternating = shared by 3', dash: 'triple' });
  return entries;
}

export function drawLegend(ctx, x, y, { scale = 1 } = {}) {
  const pad = 14 * scale;
  const rowH = 28 * scale;
  const sw = 30 * scale;
  const width = 260 * scale;
  const entries = legendEntries();
  const height = pad * 2 + entries.length * rowH;

  panel(ctx, x, y, width, height, 12 * scale, 0.9);

  ctx.textBaseline = 'middle';
  ctx.font = `${15 * scale}px system-ui, -apple-system, Segoe UI, sans-serif`;
  entries.forEach((entry, i) => {
    const cy = y + pad + rowH * i + rowH / 2;
    if (entry.dash === 'triple') {
      const colors = USERS.slice(0, 3).map((u) => u.color);
      const seg = sw / 3;
      colors.forEach((color, idx) => {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 4 * scale;
        ctx.lineCap = 'butt';
        ctx.beginPath();
        ctx.moveTo(x + pad + idx * seg, cy);
        ctx.lineTo(x + pad + (idx + 1) * seg, cy);
        ctx.stroke();
        ctx.restore();
      });
    } else {
      ctx.save();
      ctx.strokeStyle = entry.color;
      ctx.lineWidth = 4 * scale;
      ctx.lineCap = 'round';
      if (entry.dash) ctx.setLineDash([6 * scale, 5 * scale]);
      ctx.beginPath();
      ctx.moveTo(x + pad, cy);
      ctx.lineTo(x + pad + sw, cy);
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = '#222';
    ctx.fillText(entry.label, x + pad + sw + 12 * scale, cy);
  });

  return { w: width, h: height };
}

export function drawLeaderboard(ctx, x, y, rows, { scale = 1 } = {}) {
  const pad = 18 * scale;
  const rowH = 34 * scale;
  const width = 720 * scale;
  const headerH = 42 * scale;
  const titleH = 44 * scale;
  const height = titleH + headerH + rows.length * rowH + pad;

  panel(ctx, x, y, width, height, 12 * scale, 0.92);

  const left = x + pad;
  const right = x + width - pad;
  const colKm = x + width * 0.52;
  const colM = x + width * 0.72;
  const colCc = right;

  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#111';
  ctx.font = `bold ${22 * scale}px system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.fillText('Leaderboard', left, y + titleH / 2 + 6 * scale);

  const headerY = y + titleH + headerH / 2;
  ctx.fillStyle = '#6b7280';
  ctx.font = `bold ${15 * scale}px system-ui, sans-serif`;
  ctx.fillText('Rider', left, headerY);
  ctx.textAlign = 'right';
  ctx.fillText('Distance', colKm, headerY);
  ctx.fillText('Climbed', colM, headerY);
  ctx.fillText('Countries', colCc, headerY);
  ctx.textAlign = 'left';

  const byDistance = [...rows].sort((a, b) => b.distance - a.distance);
  const bestKm = Math.max(...rows.map((r) => r.distance), 0);
  const bestM = Math.max(...rows.map((r) => r.elevation), 0);
  const bestCc = Math.max(...rows.map(countryCount), 0);

  byDistance.forEach((row, i) => {
    const cy = y + titleH + headerH + rowH * i + rowH / 2;
    if (i % 2 === 0) {
      ctx.fillStyle = 'rgba(0,0,0,0.03)';
      ctx.fillRect(x + 6 * scale, cy - rowH / 2, width - 12 * scale, rowH);
    }

    ctx.fillStyle = row.color;
    ctx.beginPath();
    ctx.arc(left + 7 * scale, cy, 7 * scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#222';
    ctx.font = `${17 * scale}px system-ui, sans-serif`;
    ctx.fillText(row.name, left + 22 * scale, cy);

    ctx.textAlign = 'right';
    ctx.font = `${row.distance === bestKm ? 'bold ' : ''}${17 * scale}px system-ui, sans-serif`;
    ctx.fillText(`${formatKm(row.distance)} km`, colKm, cy);
    ctx.font = `${row.elevation === bestM ? 'bold ' : ''}${17 * scale}px system-ui, sans-serif`;
    ctx.fillText(`${Math.round(row.elevation).toLocaleString()} m`, colM, cy);
    ctx.font = `${countryCount(row) === bestCc ? 'bold ' : ''}${17 * scale}px system-ui, sans-serif`;
    ctx.fillText(String(countryCount(row)), colCc, cy);
    ctx.textAlign = 'left';
  });

  return { w: width, h: height };
}

function drawTitle(ctx, x, y, title, subtitle, scale) {
  const pad = 20 * scale;
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${44 * scale}px system-ui, -apple-system, Segoe UI, sans-serif`;
  const titleW = ctx.measureText(title).width;
  ctx.font = `${20 * scale}px system-ui, sans-serif`;
  const subW = subtitle ? ctx.measureText(subtitle).width : 0;
  const w = Math.max(titleW, subW) + pad * 2;
  const h = (subtitle ? 92 : 64) * scale;

  panel(ctx, x, y, w, h, 12 * scale, 0.9);

  ctx.fillStyle = '#111';
  ctx.font = `bold ${44 * scale}px system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.fillText(title, x + pad, y + h / 2 - (subtitle ? 12 * scale : 0));

  if (subtitle) {
    ctx.fillStyle = '#6b7280';
    ctx.font = `${20 * scale}px system-ui, sans-serif`;
    ctx.fillText(subtitle, x + pad, y + h / 2 + 22 * scale);
  }

  return { w, h };
}

// -------------------------------------------------------------- scene render

/**
 * Renders the full downloadable snapshot: world map, all tracks, Europe inset,
 * title and legend, optionally the leaderboard.
 */
export async function renderSnapshotScene(canvas, { loaded, rows, title, subtitle, focusUser = null, focusColor = HIGHLIGHT_COLOR }) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const s = W / 2400;
  const world = await loadWorld();

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#c6e2ff';
  ctx.fillRect(0, 0, W, H);

  // Main map (Mercator), fills the canvas.
  const project = mercatorProjector(MAIN_EXTENT, { x: 0, y: 0, w: W, h: H });
  drawWorld(ctx, world, project, { land: '#e6e6e6', border: '#bcbcbc', lineWidth: 1.2 * s });
  drawTracks(ctx, loaded, project, { lineWidth: 2.6 * s, opacity: 0.9, focusUser, focusColor });

  // Europe inset (Plate Carrée), bottom-right, right edge aligned with the leaderboard.
  const insetW = 0.3 * W;
  const insetH = insetW / europeAspect();
  const insetRight = W - 40 * s;
  const inset = { x: insetRight - insetW, y: H - 40 * s - insetH, w: insetW, h: insetH };
  ctx.save();
  ctx.fillStyle = '#c6e2ff';
  ctx.fillRect(inset.x, inset.y, inset.w, inset.h);
  ctx.beginPath();
  ctx.rect(inset.x, inset.y, inset.w, inset.h);
  ctx.clip();
  const insetProject = plateCarreeProjector(EUROPE_EXTENT, inset);
  drawWorld(ctx, world, insetProject, { land: '#f2f2f2', border: '#bcbcbc', lineWidth: 1.3 * s });
  drawTracks(ctx, loaded, insetProject, { lineWidth: 1.4 * s, opacity: 0.95, focusUser, focusColor });
  ctx.restore();
  ctx.strokeStyle = '#222';
  ctx.lineWidth = 3 * s;
  ctx.strokeRect(inset.x, inset.y, inset.w, inset.h);

  // Title / subtitle.
  drawTitle(ctx, 40 * s, 40 * s, title, subtitle, s);

  // Legend, bottom-left.
  const legendScale = 1.25 * s;
  const legendHeight = 14 * legendScale * 2 + (USERS.length + 3) * 28 * legendScale;
  drawLegend(ctx, 40 * s, H - 40 * s - legendHeight, { scale: legendScale });

  // Leaderboard, top-right (optional).
  if (rows) {
    const width = 720 * s;
    drawLeaderboard(ctx, W - 40 * s - width, 40 * s, rows, { scale: s });
  }

  return canvas;
}

// ------------------------------------------------------------- video camera

/** Longitude -> normalised Web-Mercator x in [0, 1]. */
export function lonToMercX(lon) {
  return (lon + 180) / 360;
}

/** Mercator-space extent of the backdrop map. */
export function mainExtentMercator() {
  return {
    xMin: lonToMercX(MAIN_EXTENT.lonMin),
    xMax: lonToMercX(MAIN_EXTENT.lonMax),
    yMin: mercY(MAIN_EXTENT.latMax), // top
    yMax: mercY(MAIN_EXTENT.latMin), // bottom
  };
}

/** Inverse Web-Mercator: normalised y -> latitude in degrees. */
function invMercY(y) {
  const clamped = Math.max(0, Math.min(1, y));
  return (180 / Math.PI) * Math.atan(Math.sinh(Math.PI * (1 - 2 * clamped)));
}

/**
 * Precomputes each land polygon's lon/lat bounds once, so drawing can skip the
 * polygons that lie outside the current view.
 */
export function prepareWorld(world) {
  const prepared = [];
  for (const feature of world) {
    for (const polygon of polygonsOf(feature.geometry)) {
      let lonMin = Infinity;
      let lonMax = -Infinity;
      let latMin = Infinity;
      let latMax = -Infinity;
      for (const ring of polygon) {
        for (const [lon, lat] of ring) {
          if (lon < lonMin) lonMin = lon;
          if (lon > lonMax) lonMax = lon;
          if (lat < latMin) latMin = lat;
          if (lat > latMax) latMax = lat;
        }
      }
      prepared.push({ polygon, lonMin, lonMax, latMin, latMax });
    }
  }
  return prepared;
}

/**
 * Draws the bundled land as vectors for the current camera view. Redrawing each
 * frame (rather than scaling a pre-rendered bitmap) keeps the map sharp at any
 * zoom level.
 */
export function drawWorldView(ctx, prepared, project, view, { land, border, lineWidth = 1 } = {}) {
  const lonMin = view.xMin * 360 - 180;
  const lonMax = view.xMax * 360 - 180;
  const latMax = invMercY(view.yMin);
  const latMin = invMercY(view.yMax);

  ctx.fillStyle = land;
  ctx.strokeStyle = border;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = 'round';
  for (const item of prepared) {
    if (
      item.lonMax < lonMin ||
      item.lonMin > lonMax ||
      item.latMax < latMin ||
      item.latMin > latMax
    ) {
      continue;
    }
    ctx.beginPath();
    tracePolygon(ctx, item.polygon, project);
    ctx.fill();
    ctx.stroke();
  }
}

/** Projector for an arbitrary Mercator view window onto a canvas. */
export function cameraProjector(view, width, height) {
  const sx = width / (view.xMax - view.xMin);
  const sy = height / (view.yMax - view.yMin);
  return (lat, lon) => [
    (lonToMercX(lon) - view.xMin) * sx,
    (mercY(lat) - view.yMin) * sy,
  ];
}

/** Draws one camera frame: vector basemap, completed history, active tracks, chrome. */
export function drawCameraFrame(
  ctx,
  world,
  view,
  { completed = [], active = [], dateLabel = '', activeCount = 0, distanceKm = 0, progress = 0 }
) {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const s = W / 1280;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#c6e2ff';
  ctx.fillRect(0, 0, W, H);

  const project = cameraProjector(view, W, H);
  drawWorldView(ctx, world, project, view, { land: '#e6e6e6', border: '#bcbcbc', lineWidth: 1.2 * s });
  drawTracks(ctx, completed, project, { lineWidth: 1.8 * s, opacity: 0.3 });
  drawTracks(ctx, active, project, { lineWidth: 2.6 * s, opacity: 0.95 });

  // Title.
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  roundRect(ctx, 20 * s, 20 * s, 210 * s, 52 * s, 10 * s);
  ctx.fill();
  ctx.fillStyle = '#111';
  ctx.font = `bold ${26 * s}px system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.fillText('🚲 Our Rides', 36 * s, 47 * s);

  // Date + status, top-right.
  ctx.font = `bold ${38 * s}px system-ui, -apple-system, Segoe UI, sans-serif`;
  const dateW = Math.max(260 * s, ctx.measureText(dateLabel).width + 60 * s);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  roundRect(ctx, W - 20 * s - dateW, 20 * s, dateW, 76 * s, 10 * s);
  ctx.fill();
  ctx.textAlign = 'right';
  ctx.fillStyle = '#111';
  ctx.font = `bold ${38 * s}px system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.fillText(dateLabel, W - 36 * s, 48 * s);
  ctx.fillStyle = '#6b7280';
  ctx.font = `${18 * s}px system-ui, sans-serif`;
  const status = activeCount > 0 ? `${activeCount} ride${activeCount === 1 ? '' : 's'} now` : '—';
  ctx.fillText(`${status} · ${formatKm(distanceKm)} km`, W - 36 * s, 78 * s);
  ctx.textAlign = 'left';

  // Progress bar.
  const barX = 20 * s;
  const barY = H - 16 * s;
  const barW = W - 40 * s;
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  roundRect(ctx, barX, barY, barW, 7 * s, 4 * s);
  ctx.fill();
  ctx.fillStyle = '#2563eb';
  roundRect(ctx, barX, barY, Math.max(2, barW * progress), 7 * s, 4 * s);
  ctx.fill();
}
