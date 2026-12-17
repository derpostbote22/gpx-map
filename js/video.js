import { state } from './state.js';
import { loadAllPoints } from './gpxCache.js';
import { loadWorld, prepareWorld, drawCameraFrame, mainMapAspect } from './render.js';
import {
  buildRides,
  buildTimeline,
  timeAt,
  frameState,
  mercatorBBox,
  worldCamera,
  viewOf,
  updateCamera,
  visibleItems,
  msToIso,
} from './videoModel.js';
import { formatIsoDate } from './ui.js';

// Higher output resolution than before: the basemap is now drawn as vectors
// every frame, so it stays sharp instead of being magnified.
const WIDTH = 1920;
const HEIGHT = Math.round(WIDTH / mainMapAspect());

function pickMimeType() {
  if (!window.MediaRecorder) return '';
  const types = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  for (const type of types) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return '';
}

export function initVideo() {
  const modal = document.getElementById('video');
  const canvas = document.getElementById('video-canvas');
  const durationSelect = document.getElementById('video-duration');
  const playBtn = document.getElementById('video-play');
  const downloadBtn = document.getElementById('video-download');
  const status = document.getElementById('video-status');
  const closeBtn = document.getElementById('video-close');
  const toggle = document.getElementById('video-toggle');

  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  const aspect = WIDTH / HEIGHT;

  let world = null;
  let rides = null;
  let timeline = null;
  let camera = null;
  let videoBlob = null;
  let recording = false;
  let rafId = null;
  let recorder = null;

  function renderFrame(t, dt, progress) {
    const { active, completed, distanceKm } = frameState(rides, t);
    // Always keep the active ride(s) in frame; cut to them when needed.
    camera = updateCamera(camera, mercatorBBox(active), aspect, dt);
    const view = viewOf(camera, aspect);
    drawCameraFrame(ctx, world, view, {
      completed: visibleItems(completed, view),
      active,
      dateLabel: formatIsoDate(msToIso(t)),
      activeCount: active.length,
      distanceKm,
      progress,
    });
  }

  function drawPreview() {
    // Static poster: every ride shown at once on the full map.
    camera = worldCamera(aspect);
    const all = rides.map((ride) => ({ track: ride.track, points: ride.points }));
    drawCameraFrame(ctx, world, viewOf(camera, aspect), {
      completed: [],
      active: all,
      dateLabel: formatIsoDate(msToIso(timeline.start)),
      activeCount: 0,
      distanceKm: rides.reduce((sum, ride) => sum + ride.dist, 0),
      progress: 0,
    });
  }

  async function prepare() {
    status.textContent = 'Loading rides…';
    const loaded = await loadAllPoints(state.tracks, (done, total) => {
      status.textContent = `Loading rides ${done}/${total}…`;
    });
    if (!world) {
      status.textContent = 'Loading map…';
      world = prepareWorld(await loadWorld());
    }
    rides = buildRides(loaded);
    timeline = rides.length ? buildTimeline(rides) : null;
    if (timeline) drawPreview();
    status.textContent = rides.length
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
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    else status.textContent = 'Done.';
  }

  function play() {
    if (recording || !timeline) return;
    if (!rides.length || timeline.end <= timeline.start) {
      status.textContent = 'No rides to animate yet.';
      return;
    }

    videoBlob = null;
    downloadBtn.disabled = true;
    camera = worldCamera(aspect);

    const durationMs = (parseFloat(durationSelect.value) || 45) * 1000;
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
      status.textContent = `Recording… (~${Math.round(durationMs / 1000)} s)`;
    } else {
      status.textContent = 'Playing… (recording not supported in this browser)';
    }

    recording = true;
    playBtn.disabled = true;
    const start = performance.now();
    let last = start;

    function frame(now) {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const progress = Math.min(1, (now - start) / durationMs);
      renderFrame(timeAt(timeline, progress), dt, progress);
      if (progress < 1) {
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
