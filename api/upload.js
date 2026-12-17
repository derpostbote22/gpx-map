'use strict';

const crypto = require('crypto');
const zlib = require('zlib');
const { requireUser } = require('../lib/auth');
const { getUsers } = require('../lib/users');
const { getRepoConfig, isConfigured, getFile, commitFiles } = require('../lib/github');
const { normalizePeriod, withPeriod } = require('../lib/dates');
const gpx = require('../lib/gpx');

// The browser gzips the GPX before sending, so the request body stays under
// Vercel's ~4.5 MB limit while much larger originals are accepted. This caps the
// decompressed GPX text (also guards against decompression bombs).
const MAX_TEXT_LENGTH = 100 * 1000 * 1000;

/** Shape tolerance (metres) for the simplified geometry drawn on the map. */
function getSimplifyMeters() {
  const value = parseFloat(process.env.SIMPLIFY_M);
  return isFinite(value) && value > 0 ? value : 75;
}

/** Spacing (km) at which the track is sampled for country detection. */
const COUNTRY_SAMPLE_KM = 10;

function slugify(value) {
  const slug = String(value)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\.gpx$/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || 'track';
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const user = requireUser(req);
  if (!user) return res.status(401).json({ error: 'Please log in first.' });

  const cfg = getRepoConfig();
  if (!isConfigured(cfg)) {
    return res
      .status(500)
      .json({ error: 'Server is not configured (missing GITHUB_TOKEN or GITHUB_REPO).' });
  }

  const body = req.body || {};
  const originalName = String(body.originalName || 'track.gpx');
  const period = normalizePeriod(body);

  // Accept either a gzipped payload (base64) or plain GPX text.
  let gpxText = body.gpxText;
  if (!gpxText && body.gpxGzip) {
    try {
      gpxText = zlib
        .gunzipSync(Buffer.from(String(body.gpxGzip), 'base64'), {
          maxOutputLength: MAX_TEXT_LENGTH,
        })
        .toString('utf8');
    } catch {
      return res.status(400).json({ error: 'Could not read the uploaded GPX file.' });
    }
  }

  if (!gpxText || typeof gpxText !== 'string') {
    return res.status(400).json({ error: 'No GPX file received.' });
  }
  if (gpxText.length > MAX_TEXT_LENGTH) {
    return res.status(413).json({ error: 'The GPX file is too large (max ~25 MB).' });
  }
  if (!/<gpx[\s>]/i.test(gpxText)) {
    return res.status(400).json({ error: 'That does not look like a valid GPX file.' });
  }
  if (!period) {
    return res
      .status(400)
      .json({ error: 'Please provide a valid date range (a start date, or a year/month).' });
  }

  const points = gpx.parseGpxPoints(gpxText);
  if (points.length < 2) {
    return res.status(400).json({ error: 'No track points were found in that GPX file.' });
  }

  const simplifyMeters = getSimplifyMeters();
  const simplifiedPoints = gpx.simplifyRdp(points, simplifyMeters);
  const distanceKm = Math.round(gpx.distanceKm(points) * 10) / 10;
  const elevationGainM = Math.round(gpx.elevationGain(points));
  const countries = gpx.countriesVisited(points, COUNTRY_SAMPLE_KM);

  const validUsernames = getUsers().map((u) => u.username);
  let owners = Array.isArray(body.users)
    ? body.users.filter((u) => validUsernames.includes(u))
    : [];
  if (!owners.includes(user.username)) owners.push(user.username);
  owners = Array.from(new Set(owners));

  const shortId = crypto.randomBytes(3).toString('hex');
  const filename = `${period.date}_${slugify(originalName)}_${shortId}.gpx`;
  const originalPath = `data/gpx/original/${filename}`;
  const simplifiedPath = `data/gpx/simplified/${filename}`;

  // Read the current index so we can append to it.
  const manifest = await getFile(cfg.full, 'data/tracks.json', cfg.branch);
  let tracks = [];
  if (manifest.exists && manifest.content && manifest.content.trim()) {
    try {
      tracks = JSON.parse(manifest.content);
    } catch {
      tracks = [];
    }
  }
  if (!Array.isArray(tracks)) tracks = [];

  const entry = {
    id: crypto.randomUUID(),
    name: originalName,
    date: period.date,
    date_precision: period.date_precision,
    start_date: period.start_date,
    end_date: period.end_date,
    uploaded_by: user.username,
    users: owners,
    uploaded_at: new Date().toISOString(),
    original_file: originalPath,
    simplified_file: simplifiedPath,
    distance_km: distanceKm,
    elevation_gain_m: elevationGainM,
    countries,
    points: points.length,
    simplified_points: simplifiedPoints.length,
  };

  tracks.push(entry);

  // One commit containing the original, the simplified copy and the index.
  const simplifiedGpx = gpx.toGpx(simplifiedPoints, originalName);
  await commitFiles(cfg.full, cfg.branch, `Add ride: ${filename}`, [
    {
      path: originalPath,
      contentBase64: Buffer.from(gpxText, 'utf8').toString('base64'),
    },
    {
      path: simplifiedPath,
      contentBase64: Buffer.from(simplifiedGpx, 'utf8').toString('base64'),
    },
    {
      path: 'data/tracks.json',
      contentBase64: Buffer.from(JSON.stringify(tracks, null, 2) + '\n', 'utf8').toString('base64'),
    },
  ]);

  return res.status(200).json({ ok: true, track: entry, tracks: tracks.map(withPeriod) });
};
