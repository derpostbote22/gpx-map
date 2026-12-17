'use strict';

const { getRepoConfig, isConfigured, getFile } = require('../lib/github');
const { withPeriod } = require('../lib/dates');

/**
 * Returns the current track index (data/tracks.json), read fresh from GitHub
 * so that a just-uploaded ride shows up immediately.
 */
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  const cfg = getRepoConfig();
  if (!isConfigured(cfg)) {
    return res.status(200).json({ tracks: [], repo: null, configured: false });
  }

  try {
    const file = await getFile(cfg.full, 'data/tracks.json', cfg.branch);
    let tracks = [];
    if (file.exists && file.content && file.content.trim()) {
      tracks = JSON.parse(file.content);
      if (!Array.isArray(tracks)) tracks = [];
    }
    // Backfill exact start/end dates for entries created before they existed.
    tracks = tracks.map(withPeriod);
    const repo = { owner: cfg.owner, name: cfg.name, branch: cfg.branch };
    // The local dev server serves the sandbox data folder under a known prefix.
    if (cfg.local) repo.rawBase = process.env.LOCAL_RAW_BASE || '/local-data';
    return res.status(200).json({ tracks, repo, configured: true });
  } catch (err) {
    return res.status(200).json({
      tracks: [],
      repo: null,
      configured: false,
      error: String((err && err.message) || err),
    });
  }
};
