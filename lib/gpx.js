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
 * `minSpacingKm` apart. The first and last points are always kept.
 */
function simplify(points, minSpacingKm) {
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

/** Set of ISO country codes touched by the track (sampled at `sampleKm`). */
function countriesVisited(points, sampleKm) {
  const sampled = simplify(points, sampleKm);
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
  simplify,
  countriesVisited,
  toGpx,
};
