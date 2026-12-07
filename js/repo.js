import { state } from './state.js';

/** Builds a raw.githubusercontent.com URL for a file in the data repo. */
export function rawUrl(path, version) {
  if (!state.repo || !path) return null;
  const { owner, name, branch, rawBase } = state.repo;
  const suffix = version ? `?v=${encodeURIComponent(version)}` : '';

  // `rawBase` is only set by the local dev server (scripts/dev-server.js), so
  // GPX files are served from the local data/ folder instead of GitHub.
  // Production responses omit the field and fall through to GitHub below.
  if (rawBase != null) {
    const prefix = String(rawBase).replace(/\/+$/, '');
    return `${prefix}/${path}${suffix}`;
  }

  return `https://raw.githubusercontent.com/${owner}/${name}/${branch}/${path}${suffix}`;
}
