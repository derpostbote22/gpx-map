'use strict';

/**
 * Zero-dependency local preview server for the GPX map site.
 *
 * Serves the static frontend and emulates just enough of the Vercel
 * serverless API to render the site from the checked-in `data/` folder.
 * This means you can preview frontend/map changes without configuring
 * GitHub or installing/running the Vercel CLI.
 *
 * It is READ-ONLY: uploading, editing and deleting rides are disabled,
 * because those operations need GitHub credentials and would modify the
 * real data repository.
 *
 * Usage:
 *   npm run dev
 *   # then open http://localhost:3000
 *
 * Environment:
 *   PORT  Port to listen on (default 3000).
 *   HOST  Interface to bind (default 127.0.0.1).
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.gpx': 'application/gpx+xml; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function sendJson(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(data),
  });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 5_000_000) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
  });
}

function loadTracks() {
  try {
    const text = fs.readFileSync(path.join(ROOT, 'data', 'tracks.json'), 'utf8');
    const tracks = JSON.parse(text);
    return Array.isArray(tracks) ? tracks : [];
  } catch (err) {
    console.warn('Could not read data/tracks.json:', err.message);
    return [];
  }
}

async function handleApi(req, res, pathname) {
  if (pathname === '/api/tracks' && req.method === 'GET') {
    return sendJson(res, 200, {
      tracks: loadTracks(),
      // `rawBase` tells the frontend to load GPX files from this server
      // instead of raw.githubusercontent.com (see js/repo.js).
      repo: { owner: 'local', name: 'local', branch: 'local', rawBase: '' },
      configured: true,
    });
  }

  if (pathname === '/api/login' && req.method === 'POST') {
    const { verifyLogin, signToken } = require('../lib/auth');
    const { username, password } = await readBody(req);
    const user = verifyLogin(username, password);
    if (!user) return sendJson(res, 401, { error: 'Invalid username or password.' });
    return sendJson(res, 200, { token: signToken(user), user });
  }

  const mutations = ['/api/upload', '/api/edit', '/api/delete'];
  if (mutations.includes(pathname)) {
    return sendJson(res, 501, {
      error:
        'This is a read-only local preview. Uploading, editing and deleting rides are disabled.',
    });
  }

  return sendJson(res, 404, { error: 'Not found' });
}

function serveStatic(req, res, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400);
    return res.end('Bad request');
  }
  if (rel === '/' || rel === '') rel = '/index.html';

  // Resolve inside ROOT and reject path-traversal attempts.
  const filePath = path.resolve(ROOT, '.' + rel);
  if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
      'Content-Length': stat.size,
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  let pathname;
  try {
    pathname = new URL(req.url, `http://${req.headers.host || 'localhost'}`).pathname;
  } catch {
    res.writeHead(400);
    return res.end('Bad request');
  }

  if (pathname.startsWith('/api/')) {
    handleApi(req, res, pathname).catch((err) => {
      console.error(err);
      sendJson(res, 500, { error: 'Internal error' });
    });
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405);
    return res.end('Method not allowed');
  }

  serveStatic(req, res, pathname);
});

server.listen(PORT, HOST, () => {
  console.log(`\n  GPX map local preview running at http://${HOST}:${PORT}\n`);
  console.log('  Serving the checked-in data/ folder (read-only).');
  console.log('  Map switcher: "Map (local names)" / "Terrain (Latin)" / "Light (Latin)".');
  console.log('  Press Ctrl+C to stop.\n');
});
