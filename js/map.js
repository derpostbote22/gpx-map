import { state } from './state.js';
import { USER_COLORS, EVERYONE_COLOR, HIGHLIGHT_COLOR, DIMMED_COLOR } from './config.js';
import { loadPoints } from './gpxCache.js';

let map;
let layerGroup;
let onSelect = null;
const polylinesByTrack = new Map();

const BASE_WEIGHT = 3;
const SELECTED_WEIGHT = 7;

export function initMap(options = {}) {
  onSelect = options.onSelect || null;

  map = L.map('map', { worldCopyJump: true, scrollWheelZoom: true, preferCanvas: true }).setView(
    [30, 10],
    3
  );

  // Keyless basemaps.
  //
  // "Map" intentionally uses OpenStreetMap, which labels places in the local
  // script (so it can show e.g. Greek, Cyrillic or Arabic names). "Terrain"
  // and "Light" use Esri layers whose place names stay in the Latin alphabet.
  // The layer-control labels make that difference clear to the user.
  const esri = 'https://server.arcgisonline.com/ArcGIS/rest/services';

  const streets = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  });

  const terrain = L.tileLayer(`${esri}/World_Topo_Map/MapServer/tile/{z}/{y}/{x}`, {
    maxZoom: 19,
    attribution: 'Tiles &copy; Esri &mdash; Esri, USGS, NOAA',
  });

  // Light Gray Canvas has no labels of its own; the "Boundaries and Places"
  // reference layer adds the (Latin) place names on top.
  const light = L.layerGroup([
    L.tileLayer(`${esri}/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}`, {
      maxZoom: 19,
      maxNativeZoom: 16,
      attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ',
    }),
    L.tileLayer(`${esri}/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, {
      maxZoom: 19,
      maxNativeZoom: 16,
      attribution: 'Tiles &copy; Esri',
    }),
  ]);

  streets.addTo(map);

  L.control
    .layers(
      {
        'Map (local names)': streets,
        'Terrain (Latin)': terrain,
        'Light (Latin)': light,
      },
      {},
      { position: 'topright', collapsed: true }
    )
    .addTo(map);

  layerGroup = L.layerGroup().addTo(map);

  // Clicking empty map clears any selection.
  map.on('click', () => {
    if (onSelect) onSelect(null);
  });
}

function addLine(latlngs, options, trackId) {
  const line = L.polyline(latlngs, options).addTo(layerGroup);
  line.on('click', (event) => {
    L.DomEvent.stopPropagation(event);
    if (onSelect) onSelect(trackId);
  });
  return line;
}

function drawTrack(track, points) {
  if (!points.length) return;
  const latlngs = points.map((p) => [p[0], p[1]]);
  const created = [];

  // Focus mode: only the selected rider matters, so their rides all share one
  // high-contrast colour and everything else fades into the background.
  if (state.focusUser) {
    const match = (track.users || []).includes(state.focusUser);
    const line = addLine(
      latlngs,
      {
        color: match ? HIGHLIGHT_COLOR : DIMMED_COLOR,
        weight: match ? BASE_WEIGHT + 1.5 : BASE_WEIGHT,
        opacity: match ? 1 : 0.12,
      },
      track.id
    );
    polylinesByTrack.set(track.id, [line]);
    return;
  }

  const owners = (track.users || []).filter((u) => USER_COLORS[u]);

  if (owners.length >= 4) {
    created.push(addLine(latlngs, { color: EVERYONE_COLOR, weight: BASE_WEIGHT, opacity: 0.9 }, track.id));
  } else if (owners.length === 3) {
    // Alternate the three riders' colours. Leaflet's canvas renderer ignores
    // dashOffset, so the phase is baked into multi-element dash arrays: each
    // pattern has period 3d but its "on" segment sits at a different point.
    const d = BASE_WEIGHT * 3;
    const patterns = [`${d} ${2 * d}`, `0 ${d} ${d} ${d}`, `0 ${2 * d} ${d} 0`];
    owners.slice(0, 3).forEach((username, k) => {
      created.push(
        addLine(
          latlngs,
          {
            color: USER_COLORS[username],
            weight: BASE_WEIGHT,
            opacity: 1,
            dashArray: patterns[k],
          },
          track.id
        )
      );
    });
  } else if (owners.length === 2) {
    created.push(addLine(latlngs, { color: USER_COLORS[owners[0]], weight: BASE_WEIGHT, opacity: 0.9 }, track.id));
    created.push(
      addLine(
        latlngs,
        { color: USER_COLORS[owners[1]], weight: BASE_WEIGHT, opacity: 1, dashArray: '6 6' },
        track.id
      )
    );
  } else {
    created.push(
      addLine(
        latlngs,
        { color: owners[0] ? USER_COLORS[owners[0]] : '#666', weight: BASE_WEIGHT, opacity: 0.9 },
        track.id
      )
    );
  }

  polylinesByTrack.set(track.id, created);
}

/** Restyles every line according to the current selection. */
export function updateMapSelection() {
  const selectedId = state.selectedId;
  for (const [id, lines] of polylinesByTrack) {
    const selected = id === selectedId;
    const dimmed = selectedId && !selected;
    for (const line of lines) {
      line.setStyle({
        weight: selected ? SELECTED_WEIGHT : BASE_WEIGHT,
        opacity: selected ? 1 : dimmed ? 0.2 : 0.9,
      });
      if (selected) line.bringToFront();
    }
  }
}

/** Zooms the map to a specific track. */
export function fitTrack(id) {
  const lines = polylinesByTrack.get(id);
  if (!lines || !lines.length) return;
  const bounds = L.latLngBounds([]);
  for (const line of lines) bounds.extend(line.getBounds());
  if (bounds.isValid()) map.fitBounds(bounds, { padding: [40, 40], maxZoom: 13 });
}

export async function renderMap() {
  if (!layerGroup) return;
  layerGroup.clearLayers();
  polylinesByTrack.clear();

  const loaded = await Promise.all(
    state.tracks.map(async (track) => ({ track, points: await loadPoints(track) }))
  );

  const allPoints = [];
  for (const { track, points } of loaded) {
    drawTrack(track, points);
    const matches = !state.focusUser || (track.users || []).includes(state.focusUser);
    if (matches) for (const point of points) allPoints.push([point[0], point[1]]);
  }

  if (allPoints.length && !state.selectedId) {
    map.fitBounds(L.latLngBounds(allPoints), { padding: [30, 30] });
  }

  updateMapSelection();
}
