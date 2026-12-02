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

/**
 * Loads every track's points with a small concurrency limit (so a large
 * collection doesn't fire hundreds of requests at once).
 */
export async function loadAllPoints(tracks, onProgress) {
  const results = new Array(tracks.length);
  let next = 0;
  let done = 0;
  const workers = Math.min(6, tracks.length || 1);

  async function worker() {
    while (next < tracks.length) {
      const index = next++;
      const track = tracks[index];
      results[index] = { track, points: await loadPoints(track) };
      done += 1;
      if (onProgress) onProgress(done, tracks.length);
    }
  }

  await Promise.all(Array.from({ length: workers }, worker));
  return results;
}
