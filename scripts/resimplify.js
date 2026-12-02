'use strict';

/**
 * Re-runs the map simplification for every track in data/tracks.json using the
 * original GPX files. Useful after changing the simplification tolerance.
 *
 *   node scripts/resimplify.js          # uses SIMPLIFY_M or 75 m
 *   node scripts/resimplify.js 40       # explicit tolerance in metres
 *
 * It only rewrites files locally; commit and push afterwards.
 */

const fs = require('fs');
const path = require('path');
const gpx = require('../lib/gpx');

const tolerance = (() => {
  const value = parseFloat(process.argv[2] || process.env.SIMPLIFY_M);
  return isFinite(value) && value > 0 ? value : 75;
})();

const root = path.join(__dirname, '..');
const manifestPath = path.join(root, 'data', 'tracks.json');
const tracks = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

let changed = 0;
for (const track of tracks) {
  const original = path.join(root, track.original_file);
  const simplified = path.join(root, track.simplified_file);

  if (!fs.existsSync(original)) {
    console.warn('  ! missing original:', track.original_file);
    continue;
  }

  const points = gpx.parseGpxPoints(fs.readFileSync(original, 'utf8'));
  const simplifiedPoints = gpx.simplifyRdp(points, tolerance);
  fs.writeFileSync(simplified, gpx.toGpx(simplifiedPoints, track.name));

  track.points = points.length;
  track.simplified_points = simplifiedPoints.length;
  changed += 1;

  console.log(`  ${track.name}: ${points.length} -> ${simplifiedPoints.length} points`);
}

fs.writeFileSync(manifestPath, JSON.stringify(tracks, null, 2) + '\n');
console.log(`Re-simplified ${changed} track(s) at ${tolerance} m tolerance.`);
