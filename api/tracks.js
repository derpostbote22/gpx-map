'use strict';

const { getRepoConfig, getFile } = require('../lib/github');

/**
 * Returns the current track index (data/tracks.json), read fresh from GitHub
 * so that a just-uploaded ride shows up immediately.
 */
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  const cfg = getRepoConfig();
  if (!cfg || !process.env.GITHUB_TOKEN) {
    return res.status(200).json({ tracks: [], repo: null, configured: false });
  }

  try {
    const file = await getFile(cfg.full, 'data/tracks.json', cfg.branch);
    let tracks = [];
    if (file.exists && file.content && file.content.trim()) {
      tracks = JSON.parse(file.content);
      if (!Array.isArray(tracks)) tracks = [];
    }
    return res.status(200).json({
      tracks,
      repo: { owner: cfg.owner, name: cfg.name, branch: cfg.branch },
      configured: true,
    });
  } catch (err) {
    return res.status(200).json({
      tracks: [],
      repo: null,
      configured: false,
      error: String((err && err.message) || err),
    });
  }
};
