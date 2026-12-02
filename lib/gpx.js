'use strict';

const { whichCountry } = require('./countries');

const EARTH_RADIUS_KM = 6371;

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function attr(attrs, name) {
  const match = attrs.match(new RegExp(`${name}\\s*=\\s*"([^"]*)"`, 'i'));
  return match ? match[1] : '';
}

/**
 * Minimal GPX reader. GPX is simple, regular XML, so a regex pass is reliable
 * here and avoids a parser dependency. Handles both <trkpt> and <rtept>, with
 * or without an <ele> child, including self-closing tags.
 */
function parseGpxPoints(text) {
  const points = [];
  const re = /<(trkpt|rtept)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/gi;
  let match;
  while ((match = re.exec(text)) !== null) {
    const attrs = match[2] || '';
    const inner = match[3] || '';
    const lat = parseFloat(attr(attrs, 'lat'));
    const lon = parseFloat(attr(attrs, 'lon'));
    if (!isFinite(lat) || !isFinite(lon)) continue;

    let ele = null;
    const eleMatch = inner.match(/<ele>\s*([-+0-9.eE]+)\s*<\/ele>/i);
    if (eleMatch) {
      const value = parseFloat(eleMatch[1]);
      if (isFinite(value)) ele = value;
    }
    points.push([lat, lon, ele]);
  }
  return points;
}

function distanceKm(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += haversineKm(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
  }
  return total;
}

function elevationGain(points) {
  let gain = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1][2];
    const b = points[i][2];
    if (a == null || b == null) continue;
    const diff = b - a;
    if (diff > 0) gain += diff;
  }
  return gain;
}

/**
 * Decimates a track so that consecutive kept points are at least
 * `minSpacingKm` apart. Used for country sampling (cheap, regular spacing).
 */
function simplifyByDistance(points, minSpacingKm) {
  if (points.length <= 2) return points.slice();

  const out = [points[0]];
  let last = points[0];

  for (let i = 1; i < points.length - 1; i++) {
    const point = points[i];
    if (haversineKm(last[0], last[1], point[0], point[1]) >= minSpacingKm) {
      out.push(point);
      last = point;
    }
  }

  const finalPoint = points[points.length - 1];
  if (out[out.length - 1] !== finalPoint) out.push(finalPoint);
  return out;
}

/**
 * Perpendicular distance (metres) from `point` to the segment `a`-`b`, using a
 * local equirectangular projection around the segment's mid-latitude. Accurate
 * enough for GPX-scale geometry.
 */
function perpendicularDistanceM(point, a, b) {
  const R = 6371000;
  const latRef = toRad((a[0] + b[0]) / 2);
  const cosLat = Math.cos(latRef);

  const x = (point[1] - a[1]) * cosLat * (Math.PI / 180) * R;
  const y = (point[0] - a[0]) * (Math.PI / 180) * R;
  const bx = (b[1] - a[1]) * cosLat * (Math.PI / 180) * R;
  const by = (b[0] - a[0]) * (Math.PI / 180) * R;

  const len2 = bx * bx + by * by;
  if (len2 === 0) return Math.hypot(x, y);

  let t = (x * bx + y * by) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - t * bx, y - t * by);
}

/**
 * Ramer-Douglas-Peucker simplification. Keeps the points that define the shape
 * of the route and drops those lying along straight lines, so the drawn track
 * stays faithful at any zoom while using a fraction of the points.
 */
function simplifyRdp(points, toleranceM) {
  if (points.length <= 2) return points.slice();

  // Safety valve for pathological files: bound the work before RDP.
  let source = points;
  if (points.length > 150000) {
    source = simplifyByDistance(points, 0.02); // ~20 m
  }

  const keep = new Uint8Array(source.length);
  keep[0] = 1;
  keep[source.length - 1] = 1;

  const stack = [[0, source.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let maxDist = -1;
    let index = -1;

    for (let i = first + 1; i < last; i++) {
      const dist = perpendicularDistanceM(source[i], source[first], source[last]);
      if (dist > maxDist) {
        maxDist = dist;
        index = i;
      }
    }

    if (maxDist > toleranceM && index !== -1) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }

  return source.filter((_, i) => keep[i]);
}

/** Set of ISO country codes touched by the track (sampled at `sampleKm`). */
function countriesVisited(points, sampleKm) {
  const sampled = simplifyByDistance(points, sampleKm);
  const found = new Set();
  for (const point of sampled) {
    const cc = whichCountry(point[0], point[1]);
    if (cc) found.add(cc);
  }
  return [...found].sort();
}

function escapeXml(value) {
  return String(value == null ? '' : value).replace(/[<>&"']/g, (c) => {
    switch (c) {
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '&': return '&amp;';
      case '"': return '&quot;';
      default: return '&apos;';
    }
  });
}

/** Serialises points back into a small, valid GPX document. */
function toGpx(points, name) {
  const trkpts = points
    .map(([lat, lon, ele]) =>
      ele == null
        ? `      <trkpt lat="${lat}" lon="${lon}"></trkpt>`
        : `      <trkpt lat="${lat}" lon="${lon}"><ele>${ele}</ele></trkpt>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="gpx-map-site" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>${escapeXml(name)}</name>
    <trkseg>
${trkpts}
    </trkseg>
  </trk>
</gpx>
`;
}

module.exports = {
  haversineKm,
  parseGpxPoints,
  distanceKm,
  elevationGain,
  simplifyByDistance,
  simplifyRdp,
  countriesVisited,
  toGpx,
};
