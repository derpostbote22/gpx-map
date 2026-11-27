import { state } from './state.js';
import { USER_COLORS, EVERYONE_COLOR } from './config.js';
import { loadPoints } from './gpxCache.js';

let map;
let layerGroup;

export function initMap() {
  map = L.map('map', { worldCopyJump: true, scrollWheelZoom: true }).setView([30, 10], 3);

  L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
    subdomains: 'abcd',
    maxZoom: 19,
  }).addTo(map);

  layerGroup = L.layerGroup().addTo(map);
}

function drawTrack(track, points) {
  if (!points.length) return;
  const latlngs = points.map((p) => [p[0], p[1]]);
  const owners = (track.users || []).filter((u) => USER_COLORS[u]);

  if (owners.length >= 3) {
    L.polyline(latlngs, { color: EVERYONE_COLOR, weight: 3, opacity: 0.9 }).addTo(layerGroup);
  } else if (owners.length === 2) {
    L.polyline(latlngs, { color: USER_COLORS[owners[0]], weight: 3, opacity: 0.9 }).addTo(layerGroup);
    L.polyline(latlngs, {
      color: USER_COLORS[owners[1]],
      weight: 3,
      opacity: 1,
      dashArray: '6 6',
    }).addTo(layerGroup);
  } else {
    L.polyline(latlngs, {
      color: owners[0] ? USER_COLORS[owners[0]] : '#666',
      weight: 3,
      opacity: 0.9,
    }).addTo(layerGroup);
  }
}

export async function renderMap() {
  if (!layerGroup) return;
  layerGroup.clearLayers();

  const loaded = await Promise.all(
    state.tracks.map(async (track) => ({ track, points: await loadPoints(track) }))
  );

  const allPoints = [];
  for (const { track, points } of loaded) {
    drawTrack(track, points);
    for (const point of points) allPoints.push([point[0], point[1]]);
  }

  if (allPoints.length) {
    map.fitBounds(L.latLngBounds(allPoints), { padding: [30, 30] });
  }
}
