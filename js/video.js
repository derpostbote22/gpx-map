import { state } from './state.js';
import { loadAllPoints } from './gpxCache.js';
import {
  buildVideoBackground,
  buildOffsetMap,
  drawVideoFrame,
  mainMapAspect,
} from './render.js';
import { formatDate } from './ui.js';

const WIDTH = 1280;
const HEIGHT = Math.round(WIDTH / mainMapAspect());

// Playback tuning: aim for a sensible clip length around the chosen pace.
const SECONDS_PER_WEEK = 0.12;
const MIN_SECONDS = 12;
const MAX_SECONDS = 90;

function distKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function pickMimeType() {
  if (!window.MediaRecorder) return '';
  const types = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  for (const type of types) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return '';
}

/**
 * Sorts rides by date and computes cumulative distances along each track, then
 * groups them by month. Rides in the same month animate together; different
 * months play strictly one after another.
 */
function buildTimeline(loaded) {
  const sorted = [...loaded].sort((a, b) =>
    String(a.track.date || '').localeCompare(String(b.track.date || ''))
  );

  const rides = sorted.map(({ track, points }) => {
    const cum = [0];
    let d = 0;
    for (let i = 1; i < points.length; i++) {
      d += distKm(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
      cum.push(d);
    }
    return { track, points, cum, dist: d };
  });

  const groups = [];
  let current = null;
  for (const ride of rides) {
    const key = ride.track.date || 'unknown';
    if (!current || current.key !== key) {
      current = { key, precision: ride.track.date_precision, rides: [], total: 0, start: 0 };
      groups.push(current);
    }
    current.rides.push(ride);
    current.total += ride.dist;
  }

  let total = 0;
  for (const group of groups) {
    group.start = total;
    total += group.total;
  }

  return { groups, total };
}

/** Points of a track drawn up to `localKm` along it. */
function partialPoints(points, cum, localKm) {
  const out = [];
  for (let i = 0; i < points.length; i++) {
    if (cum[i] <= localKm) out.push(points[i]);
    else break;
  }
  while (out.length < 2 && out.length < points.length && points.length >= 2) {
    out.push(points[out.length]);
  }
  return out;
}

function revealAt(timeline, targetKm) {
  const items = [];
  let label = null;

  for (const group of timeline.groups) {
    if (targetKm >= group.start + group.total) {
      for (const ride of group.rides) {
        items.push({ track: ride.track, points: ride.points });
      }
      label = formatDate(group.key, group.precision);
    } else if (targetKm > group.start) {
      const fraction = group.total > 0 ? (targetKm - group.start) / group.total : 1;
      for (const ride of group.rides) {
        items.push({
          track: ride.track,
          points: partialPoints(ride.points, ride.cum, ride.dist * fraction),
        });
      }
      label = formatDate(group.key, group.precision);
      break;
    } else {
      break;
    }
  }

  return { items, label };
}

export function initVideo() {
  const modal = document.getElementById('video');
  const canvas = document.getElementById('video-canvas');
  const paceInput = document.getElementById('video-pace');
  const playBtn = document.getElementById('video-play');
  const downloadBtn = document.getElementById('video-download');
  const status = document.getElementById('video-status');
  const closeBtn = document.getElementById('video-close');
  const toggle = document.getElementById('video-toggle');

  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');

  let background = null;
  let project = null;
  let loadedPoints = null;
  let timeline = null;
  let offsets = null;
  let videoBlob = null;
  let recording = false;
  let rafId = null;
  let recorder = null;

  function drawStatic() {
    if (!background || !timeline) return;
    const { items, label } = revealAt(timeline, 0);
    drawVideoFrame(ctx, background, project, {
      loaded: items,
      dateLabel: label || '—',
      distanceKm: 0,
      progress: 0,
      offsets,
    });
  }

  async function prepare() {
    status.textContent = 'Loading rides…';
    loadedPoints = await loadAllPoints(state.tracks, (done, total) => {
      status.textContent = `Loading rides ${done}/${total}…`;
    });
    if (!background) {
      const built = await buildVideoBackground(WIDTH, HEIGHT);
      background = built.canvas;
      project = built.project;
    }
    timeline = buildTimeline(loadedPoints);
    offsets = buildOffsetMap(loadedPoints);
    drawStatic();
    status.textContent = state.tracks.length
      ? 'Ready — press Play to watch and record.'
      : 'No rides to animate yet.';
  }

  function open() {
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    prepare().catch((err) => {
      status.textContent = (err && err.message) || 'Could not prepare the video.';
    });
  }

  function close() {
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    recording = false;
    playBtn.disabled = false;
  }

  function finish() {
    recording = false;
    playBtn.disabled = false;
    rafId = null;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      status.textContent = 'Done.';
    }
  }

  async function play() {
    if (recording || !timeline) return;
    if (!timeline.groups.length || timeline.total <= 0) {
      status.textContent = 'No rides to animate yet.';
      return;
    }

    videoBlob = null;
    downloadBtn.disabled = true;

    const pace = Math.max(1, parseFloat(paceInput.value) || 100);
    const weeks = timeline.total / pace;
    const duration =
      Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, weeks * SECONDS_PER_WEEK)) * 1000;

    const mimeType = pickMimeType();
    const chunks = [];
    if (mimeType && canvas.captureStream) {
      const stream = canvas.captureStream(30);
      recorder = new MediaRecorder(stream, { mimeType });
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onstop = () => {
        videoBlob = new Blob(chunks, { type: 'video/webm' });
        downloadBtn.disabled = false;
        status.textContent = 'Finished — you can download the video.';
      };
      recorder.start();
      status.textContent = `Recording… (~${Math.round(duration / 1000)} s)`;
    } else {
      status.textContent = `Playing… (recording not supported in this browser)`;
    }

    recording = true;
    playBtn.disabled = true;
    const start = performance.now();

    function frame(now) {
      const t = Math.min(1, (now - start) / duration);
      const target = timeline.total * t;
      const { items, label } = revealAt(timeline, target);
      drawVideoFrame(ctx, background, project, {
        loaded: items,
        dateLabel: label || '—',
        distanceKm: target,
        progress: t,
        offsets,
      });
      if (t < 1) {
        rafId = requestAnimationFrame(frame);
      } else {
        finish();
      }
    }

    rafId = requestAnimationFrame(frame);
  }

  toggle.addEventListener('click', open);
  closeBtn.addEventListener('click', close);
  modal.addEventListener('click', (event) => {
    if (event.target === modal) close();
  });
  playBtn.addEventListener('click', play);

  downloadBtn.addEventListener('click', () => {
    if (!videoBlob) return;
    const url = URL.createObjectURL(videoBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `our-rides-${new Date().toISOString().slice(0, 10)}.webm`;
    link.click();
    URL.revokeObjectURL(url);
  });
}
