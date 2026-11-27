import { rawUrl } from './repo.js';
import { parseGpx } from './geo.js';

const cache = new Map();

export function clearGpxCache() {
  cache.clear();
}

/** Loads (and caches) the simplified coordinates for a track. */
export async function loadPoints(track) {
  const path = track.simplified_file || track.file;
  if (!path) return [];
  if (cache.has(path)) return cache.get(path);

  const url = rawUrl(path, track.uploaded_at);
  if (!url) return [];

  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const points = parseGpx(await res.text());
    cache.set(path, points);
    return points;
  } catch (err) {
    console.warn('Failed to load GPX:', path, err);
    cache.set(path, []);
    return [];
  }
}
