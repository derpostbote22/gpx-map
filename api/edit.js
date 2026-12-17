'use strict';

const { requireUser } = require('../lib/auth');
const { getUsers } = require('../lib/users');
const { getRepoConfig, isConfigured, getFile, commitFiles } = require('../lib/github');
const { normalizePeriod, withPeriod } = require('../lib/dates');

/** Updates a ride's date and attributed members. */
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

  const { id, users } = req.body || {};
  if (!id) return res.status(400).json({ error: 'Missing ride id.' });

  const period = normalizePeriod(req.body);
  if (!period) {
    return res
      .status(400)
      .json({ error: 'Please provide a valid date range (a start date, or a year/month).' });
  }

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

  const track = tracks.find((t) => t.id === id);
  if (!track) return res.status(404).json({ error: 'Ride not found.' });

  track.date = period.date;
  track.date_precision = period.date_precision;
  track.start_date = period.start_date;
  track.end_date = period.end_date;

  const validUsernames = getUsers().map((u) => u.username);
  const owners = Array.isArray(users) ? users.filter((u) => validUsernames.includes(u)) : [];
  if (owners.length) track.users = Array.from(new Set(owners));
  if (!track.users || !track.users.length) {
    track.users = [track.uploaded_by].filter(Boolean);
  }

  const content = Buffer.from(JSON.stringify(tracks, null, 2) + '\n', 'utf8').toString('base64');
  await commitFiles(cfg.full, cfg.branch, `Edit ride: ${track.name || track.id}`, [
    { path: 'data/tracks.json', contentBase64: content },
  ]);

  return res.status(200).json({ ok: true, track, tracks: tracks.map(withPeriod) });
};
