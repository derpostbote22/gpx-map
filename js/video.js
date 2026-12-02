import { state } from './state.js';
import { loadAllPoints } from './gpxCache.js';
import {
  buildVideoBackground,
  drawVideoFrame,
  mainMapAspect,
} from './render.js';
import { formatDate, toast } from './ui.js';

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

/** Sorts rides by date and computes cumulative distances along each track. */
function buildTimeline(loaded) {
  const sorted = [...loaded].sort((a, b) =>
    String(a.track.date || '').localeCompare(String(b.track.date || ''))
  );

  let total = 0;
  const segments = sorted.map(({ track, points }) => {
    const cum = [0];
    let d = 0;
    for (let i = 1; i < points.length; i++) {
      d += distKm(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
      cum.push(d);
    }
    const segment = { track, points, cum, dist: d, start: total };
    total += d;
    return segment;
  });

  return { segments, total };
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

function revealAt(segments, targetKm) {
  const items = [];
  let latest = null;

  for (const segment of segments) {
    if (targetKm >= segment.start + segment.dist) {
      items.push({ track: segment.track, points: segment.points });
      latest = segment.track;
    } else if (targetKm > segment.start) {
      const local = targetKm - segment.start;
      items.push({ track: segment.track, points: partialPoints(segment.points, segment.cum, local) });
      break;
    } else {
      break;
    }
  }

  return { items, latest };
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
  let videoBlob = null;
  let recording = false;
  let rafId = null;
  let recorder = null;

  function drawStatic() {
    if (!background || !timeline) return;
    const { items, latest } = revealAt(timeline.segments, 0);
    drawVideoFrame(ctx, background, project, {
      loaded: items,
      dateLabel: latest ? formatDate(latest.date, latest.date_precision) : '—',
      distanceKm: 0,
      progress: 0,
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
    if (!timeline.segments.length || timeline.total <= 0) {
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
      const { items, latest } = revealAt(timeline.segments, target);
      drawVideoFrame(ctx, background, project, {
        loaded: items,
        dateLabel: latest ? formatDate(latest.date, latest.date_precision) : '—',
        distanceKm: target,
        progress: t,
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
