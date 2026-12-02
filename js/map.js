import { state } from './state.js';
import { USER_COLORS, EVERYONE_COLOR } from './config.js';
import { loadPoints } from './gpxCache.js';

let map;
let layerGroup;

export function initMap() {
  map = L.map('map', { worldCopyJump: true, scrollWheelZoom: true, preferCanvas: true }).setView(
    [30, 10],
    3
  );

  // Keyless basemaps only (Carto now requires an API key).
  const streets = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  });

  const terrain = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
    maxZoom: 17,
    attribution:
      'Map data &copy; OpenStreetMap contributors, SRTM | Map style &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
  });

  const light = L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    {
      maxZoom: 16,
      attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ',
    }
  );

  streets.addTo(map);

  L.control
    .layers(
      { Map: streets, Terrain: terrain, Light: light },
      {},
      { position: 'topright', collapsed: true }
    )
    .addTo(map);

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
