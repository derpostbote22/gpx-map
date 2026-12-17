import { state } from './state.js';
import { USERS } from './config.js';
import { rawUrl } from './repo.js';
import { toast } from './ui.js';

/** The rides currently in scope: one rider's, or all of them. */
export function focusedTracks() {
  if (!state.focusUser) return state.tracks;
  return state.tracks.filter((t) => (t.users || []).includes(state.focusUser));
}

function download(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function slug(value) {
  return (
    String(value)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'rides'
  );
}

function exportName(extension) {
  return state.focusUser ? `${slug(state.focusUser)}-rides.${extension}` : `our-rides.${extension}`;
}

/** Wraps the <trk>/<rte> blocks of several GPX files into one document. */
function combineGpx(texts) {
  const blocks = [];
  for (const text of texts) {
    if (!text) continue;
    const trks = text.match(/<trk\b[\s\S]*?<\/trk>/gi) || [];
    if (trks.length) blocks.push(trks.join('\n'));
    else {
      const rtes = text.match(/<rte\b[\s\S]*?<\/rte>/gi) || [];
      if (rtes.length) blocks.push(rtes.join('\n'));
    }
  }
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<gpx version="1.1" creator="Our Rides" xmlns="http://www.topografix.com/GPX/1/1">\n' +
    `${blocks.join('\n')}\n</gpx>\n`
  );
}

function toCsv(tracks) {
  const header = [
    'name', 'start_date', 'end_date', 'precision',
    'distance_km', 'elevation_gain_m', 'countries', 'riders',
  ];
  const rows = tracks.map((t) => [
    t.name || '',
    t.start_date || '',
    t.end_date || '',
    t.date_precision || '',
    t.distance_km != null ? t.distance_km : '',
    t.elevation_gain_m != null ? t.elevation_gain_m : '',
    (t.countries || []).join(' '),
    (t.users || []).map((u) => (USERS.find((x) => x.username === u) || {}).name || u).join('; '),
  ]);
  const esc = (value) => {
    const s = String(value);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [header, ...rows].map((row) => row.map(esc).join(',')).join('\n') + '\n';
}

/** Downloads every in-scope ride as a single multi-track GPX file. */
export async function exportCombinedGpx() {
  const tracks = focusedTracks().filter((t) => t.original_file || t.file);
  if (!tracks.length) {
    toast('No rides to export.', 'error');
    return;
  }

  toast(`Preparing ${tracks.length} GPX file${tracks.length === 1 ? '' : 's'}…`);
  const texts = [];
  for (const track of tracks) {
    try {
      const res = await fetch(rawUrl(track.original_file || track.file));
      texts.push(res.ok ? await res.text() : '');
    } catch {
      texts.push('');
    }
  }

  download(exportName('gpx'), combineGpx(texts), 'application/gpx+xml');
  toast(`Exported ${tracks.length} rides.`, 'success');
}

/** Downloads the in-scope rides as a CSV list. */
export function exportCsv() {
  const tracks = focusedTracks();
  if (!tracks.length) {
    toast('No rides to export.', 'error');
    return;
  }
  download(exportName('csv'), toCsv(tracks), 'text/csv');
}
