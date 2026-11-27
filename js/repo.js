import { state } from './state.js';

/** Builds a raw.githubusercontent.com URL for a file in the data repo. */
export function rawUrl(path, version) {
  if (!state.repo || !path) return null;
  const { owner, name, branch } = state.repo;
  const suffix = version ? `?v=${encodeURIComponent(version)}` : '';
  return `https://raw.githubusercontent.com/${owner}/${name}/${branch}/${path}${suffix}`;
}
