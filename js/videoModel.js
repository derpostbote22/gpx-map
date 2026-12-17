import { mainExtentMercator, mercY, lonToMercX } from './render.js';

export const DAY_MS = 86400000;
export const CAMERA_TAU = 0.25; // camera easing time constant, seconds
export const PAD_FACTOR = 1.4; // margin kept around the active rides
export const MIN_SPAN_DEG = 9; // never zoom in closer than this (~Germany-sized view)

export function distKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function isoToMs(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!match) return null;
  return Date.UTC(+match[1], +match[2] - 1, +match[3]);
}

export function msToIso(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/**
 * Turns loaded tracks into animation-ready rides: cumulative distance, a
 * [start, end) time window (ms, inclusive of the final day) and a Mercator
 * bounding box used to cull off-screen history.
 */
export function buildRides(loaded) {
  const rides = [];
  for (const { track, points } of loaded) {
    if (!points || points.length < 2) continue;
    const start = isoToMs(track.start_date || track.date);
    if (start == null) continue;
    let end = isoToMs(track.end_date || track.start_date || track.date);
    if (end == null || end < start) end = start;
    end += DAY_MS;

    const cum = [];
    let distance = 0;
    let xMin = Infinity;
    let yMin = Infinity;
    let xMax = -Infinity;
    let yMax = -Infinity;
    for (let i = 0; i < points.length; i += 1) {
      if (i > 0) {
        distance += distKm(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
      }
      cum.push(distance);
      const mx = lonToMercX(points[i][1]);
      const my = mercY(points[i][0]);
      if (mx < xMin) xMin = mx;
      if (mx > xMax) xMax = mx;
      if (my < yMin) yMin = my;
      if (my > yMax) yMax = my;
    }

    rides.push({ track, points, cum, dist: distance, start, end, bbox: { xMin, yMin, xMax, yMax } });
  }
  rides.sort((a, b) => a.start - b.start);
  return rides;
}

/**
 * Splits calendar time into phases where the set of active rides is constant.
 * Empty gaps get a tiny weight so the video keeps moving; busy periods get full
 * weight. `cum`/`totalWeight` map video progress to calendar time.
 */
export function buildTimeline(rides) {
  const marks = new Set();
  for (const ride of rides) {
    marks.add(ride.start);
    marks.add(ride.end);
  }
  const times = [...marks].sort((a, b) => a - b);
  const phases = [];
  for (let i = 0; i < times.length - 1; i += 1) {
    const from = times[i];
    const to = times[i + 1];
    const active = rides.filter((ride) => ride.start <= from && ride.end >= to);
    const weight = active.length ? 1 : 0.12;
    phases.push({ from, to, active, weight });
  }
  let acc = 0;
  for (const phase of phases) {
    phase.cum = acc;
    acc += phase.weight;
  }
  return { phases, totalWeight: acc, start: times[0], end: times[times.length - 1] };
}

export function timeAt(timeline, progress) {
  const w = progress * timeline.totalWeight;
  const { phases } = timeline;
  let i = 0;
  while (i < phases.length - 1 && w >= phases[i].cum + phases[i].weight) i += 1;
  const phase = phases[i];
  const local = phase.weight > 0 ? (w - phase.cum) / phase.weight : 0;
  const clamped = Math.max(0, Math.min(1, local));
  return phase.from + clamped * (phase.to - phase.from);
}

/** Track points drawn up to `fraction` of a ride's length. */
export function revealedPoints(ride, fraction) {
  const target = ride.dist * fraction;
  const out = [];
  for (let i = 0; i < ride.points.length; i += 1) {
    if (ride.cum[i] <= target) out.push(ride.points[i]);
    else break;
  }
  if (out.length < 2) out.push(ride.points[out.length]);
  return out;
}

export function frameState(rides, t) {
  const active = [];
  const completed = [];
  let distanceKm = 0;
  for (const ride of rides) {
    if (ride.end <= t) {
      completed.push({ track: ride.track, points: ride.points, bbox: ride.bbox });
      distanceKm += ride.dist;
    } else if (ride.start <= t) {
      const fraction = Math.max(0, Math.min(1, (t - ride.start) / (ride.end - ride.start)));
      active.push({ track: ride.track, points: revealedPoints(ride, fraction) });
      distanceKm += ride.dist * fraction;
    }
  }
  return { active, completed, distanceKm };
}

export function mercatorBBox(items) {
  let xMin = Infinity;
  let yMin = Infinity;
  let xMax = -Infinity;
  let yMax = -Infinity;
  let any = false;
  for (const item of items) {
    for (const point of item.points) {
      const mx = lonToMercX(point[1]);
      const my = mercY(point[0]);
      if (mx < xMin) xMin = mx;
      if (mx > xMax) xMax = mx;
      if (my < yMin) yMin = my;
      if (my > yMax) yMax = my;
      any = true;
    }
  }
  return any ? { xMin, yMin, xMax, yMax } : null;
}

export function worldCamera(aspect) {
  const merc = mainExtentMercator();
  const extentW = merc.xMax - merc.xMin;
  const extentH = merc.yMax - merc.yMin;
  let spanX = Math.max(extentW, extentH * aspect);
  let spanY = spanX / aspect;
  const shrink = Math.max(spanX / extentW, spanY / extentH, 1);
  spanX /= shrink;
  spanY /= shrink;
  return { cx: (merc.xMin + merc.xMax) / 2, cy: (merc.yMin + merc.yMax) / 2, spanX };
}

/** Camera target that frames `bbox`, clamped to the backdrop extent. */
export function fitCamera(bbox, aspect) {
  const merc = mainExtentMercator();
  const extentW = merc.xMax - merc.xMin;
  const extentH = merc.yMax - merc.yMin;

  const bboxW = Math.max(bbox.xMax - bbox.xMin, 1e-6);
  const bboxH = Math.max(bbox.yMax - bbox.yMin, 1e-6);

  let spanX = Math.max(bboxW, bboxH * aspect) * PAD_FACTOR;
  spanX = Math.max(spanX, MIN_SPAN_DEG / 360);
  let spanY = spanX / aspect;

  const shrink = Math.max(spanX / extentW, spanY / extentH, 1);
  spanX /= shrink;
  spanY /= shrink;

  const halfX = spanX / 2;
  const halfY = spanY / 2;
  let cx = (bbox.xMin + bbox.xMax) / 2;
  let cy = (bbox.yMin + bbox.yMax) / 2;
  cx = spanX >= extentW ? (merc.xMin + merc.xMax) / 2 : Math.min(Math.max(cx, merc.xMin + halfX), merc.xMax - halfX);
  cy = spanY >= extentH ? (merc.yMin + merc.yMax) / 2 : Math.min(Math.max(cy, merc.yMin + halfY), merc.yMax - halfY);
  return { cx, cy, spanX };
}

export function viewOf(camera, aspect) {
  const spanY = camera.spanX / aspect;
  return {
    xMin: camera.cx - camera.spanX / 2,
    xMax: camera.cx + camera.spanX / 2,
    yMin: camera.cy - spanY / 2,
    yMax: camera.cy + spanY / 2,
  };
}

export function ease(camera, target, dt) {
  const k = 1 - Math.exp(-dt / CAMERA_TAU);
  camera.cx += (target.cx - camera.cx) * k;
  camera.cy += (target.cy - camera.cy) * k;
  camera.spanX = Math.exp(Math.log(camera.spanX) * (1 - k) + Math.log(target.spanX) * k);
}

function viewContains(view, bbox) {
  return (
    bbox.xMin >= view.xMin &&
    bbox.xMax <= view.xMax &&
    bbox.yMin >= view.yMin &&
    bbox.yMax <= view.yMax
  );
}

/**
 * Advances the camera by one frame while guaranteeing the active ride stays on
 * screen. If the current view no longer contains it we cut straight to the
 * action; otherwise we ease smoothly toward the newly fitted view. Returns the
 * (possibly replaced) camera.
 */
export function updateCamera(camera, bbox, aspect, dt) {
  if (!bbox) return camera; // no active ride: hold the current view
  const target = fitCamera(bbox, aspect);
  if (viewContains(viewOf(camera, aspect), bbox)) {
    ease(camera, target, dt);
    return camera;
  }
  return target;
}

export function visibleItems(items, view) {
  return items.filter((item) => {
    const b = item.bbox;
    if (!b) return true;
    return b.xMax >= view.xMin && b.xMin <= view.xMax && b.yMax >= view.yMin && b.yMin <= view.yMax;
  });
}
