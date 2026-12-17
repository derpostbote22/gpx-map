'use strict';

/**
 * Local development server for the GPX map site.
 *
 * Serves the static frontend, runs the real `/api/*` serverless handlers, and
 * gives them a throwaway, writable data folder (the "sandbox") instead of
 * GitHub. This lets you test the UI *and* the upload / edit / delete flow
 * end-to-end locally, without committing anything or touching the real
 * repository.
 *
 *   npm run dev            # http://localhost:3000  (writable sandbox)
 *   npm run dev -- --port 4000
 *   npm run dev:reset      # wipe the sandbox and re-seed from data/tracks.json
 *
 * How the sandbox works:
 *   - On first run, data/tracks.json is copied into `.local-data/`.
 *   - Uploads / edits / deletes write only inside `.local-data/` (git-ignored).
 *   - GPX files that were not created locally are served read-only from `data/`.
 *   - No GitHub token is required or used. Login uses the built-in accounts.
 *
 * Environment:
 *   PORT             Port to listen on (default 3000).
 *   HOST             Interface to bind (default 127.0.0.1).
 *   LOCAL_DATA_DIR   Override the sandbox folder (default `.local-data`).
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const API_DIR = path.join(ROOT, 'api');
const LIB_DIR = path.join(ROOT, 'lib');
const SANDBOX = path.resolve(process.env.LOCAL_DATA_DIR || path.join(ROOT, '.local-data'));

let PORT = Number(process.env.PORT) || 3000;
let HOST = process.env.HOST || '127.0.0.1';

// Support `npm run dev -- --port 4000` / `--host 0.0.0.0`.
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 1) {
  if (argv[i] === '--port' && argv[i + 1]) PORT = Number(argv[i + 1]);
  if (argv[i] === '--host' && argv[i + 1]) HOST = argv[i + 1];
}

// Put lib/github.js into local mode before any API handler is loaded, so all
// reads and writes are routed to the sandbox rather than GitHub.
process.env.LOCAL_DATA_DIR = SANDBOX;
process.env.LOCAL_RAW_BASE = '/local-data';
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'local-dev-secret-change-me';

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

/** Resolves a repo-relative path inside `root`, rejecting traversal escapes. */
function safeJoin(root, relPath) {
  const full = path.resolve(root, String(relPath));
  if (full !== root && !full.startsWith(root + path.sep)) {
    throw new Error(`Refusing to access a path outside the root: ${relPath}`);
  }
  return full;
}

/** Creates the sandbox (if needed) and seeds the manifest from data/. */
function seedSandbox() {
  fs.mkdirSync(SANDBOX, { recursive: true });
  const manifest = path.join(SANDBOX, 'data', 'tracks.json');
  if (fs.existsSync(manifest)) return false;

  fs.mkdirSync(path.dirname(manifest), { recursive: true });
  const source = path.join(DATA_DIR, 'tracks.json');
  if (fs.existsSync(source)) {
    fs.copyFileSync(source, manifest);
  } else {
    fs.writeFileSync(manifest, '[]\n');
  }
  return true;
}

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
      if (raw.length > 30_000_000) req.destroy();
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

/**
 * Loads an `/api/<name>` handler, clearing the api/ and lib/ require cache so
 * code edits are picked up without restarting the server.
 */
function loadApiHandler(pathname) {
  const name = pathname.slice('/api/'.length);
  if (!name || !/^[A-Za-z0-9_-]+$/.test(name)) return null;

  const file = path.join(API_DIR, `${name}.js`);
  if (!fs.existsSync(file)) return null;

  for (const key of Object.keys(require.cache)) {
    if (key.startsWith(API_DIR + path.sep) || key.startsWith(LIB_DIR + path.sep)) {
      delete require.cache[key];
    }
  }
  return require(file);
}

/** Minimal Express/Vercel-style `res` shim wrapping a Node response. */
function apiResponse(nodeRes) {
  let statusCode = 200;
  const headers = {};
  const res = {
    status(code) {
      statusCode = code;
      return res;
    },
    setHeader(key, value) {
      headers[key] = value;
    },
    json(body) {
      const data = JSON.stringify(body);
      nodeRes.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Length': Buffer.byteLength(data),
        ...headers,
      });
      nodeRes.end(data);
    },
    end(chunk) {
      nodeRes.writeHead(statusCode, headers);
      nodeRes.end(chunk);
    },
  };
  return res;
}

async function handleApi(req, res, pathname) {
  const handler = loadApiHandler(pathname);
  if (!handler) return sendJson(res, 404, { error: 'Not found' });

  if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
    req.body = await readBody(req);
  } else {
    req.body = {};
  }

  await handler(req, apiResponse(res));
}

function sendFile(req, res, filePath) {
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

function serveStatic(req, res, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400);
    return res.end('Bad request');
  }
  if (rel === '/' || rel === '') rel = '/index.html';

  // GPX files requested through the local rawBase: prefer the sandbox (rides
  // uploaded locally), then fall back to the checked-in data/ folder.
  if (rel === '/local-data' || rel.startsWith('/local-data/')) {
    const inner = rel.slice('/local-data'.length).replace(/^\/+/, '');
    for (const base of [SANDBOX, ROOT]) {
      let candidate;
      try {
        candidate = safeJoin(base, inner);
      } catch {
        continue;
      }
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return sendFile(req, res, candidate);
      }
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not found');
  }

  let filePath;
  try {
    filePath = safeJoin(ROOT, '.' + rel);
  } catch {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  sendFile(req, res, filePath);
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
      if (!res.headersSent) sendJson(res, 500, { error: 'Internal error' });
    });
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405);
    return res.end('Method not allowed');
  }

  serveStatic(req, res, pathname);
});

const seeded = seedSandbox();

server.listen(PORT, HOST, () => {
  console.log(`\n  GPX map running at http://${HOST}:${PORT}\n`);
  if (seeded) console.log('  Seeded sandbox from data/tracks.json.');
  console.log(`  Writable sandbox: ${SANDBOX}`);
  console.log('  Upload / edit / delete write there only — GitHub is never touched.');
  console.log('  Reset it any time with: npm run dev:reset');
  console.log('  Press Ctrl+C to stop.\n');
});
