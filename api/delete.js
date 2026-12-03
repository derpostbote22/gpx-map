'use strict';

const { requireUser } = require('../lib/auth');
const { getRepoConfig, getFile, commitFiles } = require('../lib/github');

/** Deletes a ride: removes its index entry and both GPX files. */
module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const user = requireUser(req);
  if (!user) return res.status(401).json({ error: 'Please log in first.' });

  const cfg = getRepoConfig();
  if (!cfg || !process.env.GITHUB_TOKEN) {
    return res
      .status(500)
      .json({ error: 'Server is not configured (missing GITHUB_TOKEN or GITHUB_REPO).' });
  }

  const { id } = req.body || {};
  if (!id) return res.status(400).json({ error: 'Missing ride id.' });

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

  const remaining = tracks.filter((t) => t.id !== id);
  const content = Buffer.from(JSON.stringify(remaining, null, 2) + '\n', 'utf8').toString('base64');
  const deletes = [track.original_file, track.simplified_file].filter(Boolean);

  await commitFiles(
    cfg.full,
    cfg.branch,
    `Delete ride: ${track.name || track.id}`,
    [{ path: 'data/tracks.json', contentBase64: content }],
    deletes
  );

  return res.status(200).json({ ok: true, tracks: remaining });
};
