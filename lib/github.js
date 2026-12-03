'use strict';

const API = 'https://api.github.com';

/** Reads GITHUB_REPO ("owner/name") and GITHUB_BRANCH from the environment. */
function getRepoConfig() {
  const repo = process.env.GITHUB_REPO;
  const branch = process.env.GITHUB_BRANCH || 'main';
  if (!repo || !repo.includes('/')) return null;
  const [owner, name] = repo.split('/');
  if (!owner || !name) return null;
  return { owner, name, branch, full: repo };
}

function encodePath(path) {
  return String(path)
    .split('/')
    .map(encodeURIComponent)
    .join('/');
}

async function gh(path, opts = {}) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'gpx-map-site',
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  if (opts.body) headers['Content-Type'] = 'application/json';

  return fetch(`${API}${path}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
}

async function ghJson(path, opts) {
  const res = await gh(path, opts);
  if (!res.ok) {
    throw new Error(`GitHub request failed (${res.status}) ${path}: ${await res.text()}`);
  }
  return res.json();
}

/** Reads a file from the repo. Returns { exists, content, sha }. */
async function getFile(repo, path, branch) {
  const res = await gh(
    `/repos/${repo}/contents/${encodePath(path)}?ref=${encodeURIComponent(branch)}`
  );
  if (res.status === 404) return { exists: false, content: null, sha: null };
  if (!res.ok) {
    throw new Error(`GitHub read failed (${res.status}): ${await res.text()}`);
  }
  const data = await res.json();
  const content = data.content ? Buffer.from(data.content, 'base64').toString('utf8') : '';
  return { exists: true, content, sha: data.sha };
}

/**
 * Commits several files (and optionally deletes paths) in a single commit using
 * the Git Data API.
 *
 * `files` is an array of { path, contentBase64 }. `deletes` is an array of
 * paths to remove. Using one commit keeps history clean and triggers a single
 * Vercel redeploy per change.
 */
async function commitFiles(repo, branch, message, files, deletes = []) {
  // 1. Resolve the current tip of the branch.
  const ref = await ghJson(`/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`);
  const parentSha = ref.object.sha;

  // 2. Base tree of that commit.
  const parentCommit = await ghJson(`/repos/${repo}/git/commits/${parentSha}`);
  const baseTree = parentCommit.tree.sha;

  // 3. Create a blob per file.
  const tree = [];
  for (const file of files) {
    const blob = await ghJson(`/repos/${repo}/git/blobs`, {
      method: 'POST',
      body: { content: file.contentBase64, encoding: 'base64' },
    });
    tree.push({ path: file.path, mode: '100644', type: 'blob', sha: blob.sha });
  }

  // 4. Mark deleted paths (sha: null removes the file from the tree).
  for (const path of deletes) {
    tree.push({ path, mode: '100644', type: 'blob', sha: null });
  }

  // 4. Create the new tree on top of the existing one.
  const newTree = await ghJson(`/repos/${repo}/git/trees`, {
    method: 'POST',
    body: { base_tree: baseTree, tree },
  });

  // 5. Create the commit.
  const commit = await ghJson(`/repos/${repo}/git/commits`, {
    method: 'POST',
    body: { message, tree: newTree.sha, parents: [parentSha] },
  });

  // 6. Move the branch pointer.
  const res = await gh(`/repos/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, {
    method: 'PATCH',
    body: { sha: commit.sha },
  });
  if (!res.ok) {
    throw new Error(`GitHub ref update failed (${res.status}): ${await res.text()}`);
  }

  return commit;
}

module.exports = { getRepoConfig, getFile, commitFiles };