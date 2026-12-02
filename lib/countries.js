'use strict';

/**
 * Offline country lookup using a bundled, slimmed-down Natural Earth dataset
 * (lib/countries.geo.json, ~166 KB). This is the JavaScript equivalent of the
 * notebook's `reverse_geocoder` step, but it needs no network access and no
 * extra dependencies.
 */

const geo = require('../assets/countries.geo.json');

function toPolygons(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates;
  return [];
}

function bboxOf(polygon) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const ring of polygon) {
    for (const point of ring) {
      const x = point[0];
      const y = point[1];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  return [minX, minY, maxX, maxY];
}

const FEATURES = geo.map((feature) => {
  const polygons = toPolygons(feature.geometry);
  return { iso2: feature.iso2, name: feature.name, polygons, boxes: polygons.map(bboxOf) };
});

/** Standard ray-casting point-in-polygon. */
function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersects =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function pointInPolygon(x, y, polygon) {
  if (!pointInRing(x, y, polygon[0])) return false;
  for (let i = 1; i < polygon.length; i++) {
    if (pointInRing(x, y, polygon[i])) return false; // inside a hole
  }
  return true;
}

/** Returns the ISO 3166-1 alpha-2 country code for a coordinate, or null. */
function whichCountry(lat, lon) {
  let x = lon;
  while (x < -180) x += 360;
  while (x > 180) x -= 360;
  const y = lat;

  for (const feature of FEATURES) {
    if (!feature.iso2) continue;
    for (let i = 0; i < feature.polygons.length; i++) {
      const box = feature.boxes[i];
      if (x < box[0] || x > box[2] || y < box[1] || y > box[3]) continue;
      if (pointInPolygon(x, y, feature.polygons[i])) return feature.iso2;
    }
  }
  return null;
}

module.exports = { whichCountry };
