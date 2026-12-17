'use strict';

/**
 * Backfills exact start_date / end_date onto every entry in data/tracks.json
 * that predates them:
 *
 *   - "month" precision -> first .. last day of that month
 *   - "year" precision  -> 1 .. 30 June of that year (same as the app)
 *
 * The app already derives these on the fly, so running this is optional — but
 * it makes the repository data explicit and self-describing. Run once:
 *
 *   npm run migrate-dates
 *
 * Pass a path to migrate a different file, e.g. the local sandbox:
 *
 *   node scripts/migrate-dates.js .local-data/data/tracks.json
 */

const fs = require('fs');
const path = require('path');
const { withPeriod } = require('./../lib/dates');

const file = process.argv[2] || path.join(__dirname, '..', 'data', 'tracks.json');
const tracks = JSON.parse(fs.readFileSync(file, 'utf8'));
if (!Array.isArray(tracks)) throw new Error(`${file} is not a JSON array`);

let changed = 0;
const out = tracks.map((track) => {
  const next = withPeriod(track);
  if (
    next.start_date !== track.start_date ||
    next.end_date !== track.end_date ||
    next.date_precision !== track.date_precision ||
    next.date !== track.date
  ) {
    changed += 1;
  }
  return next;
});

fs.writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
console.log(`Updated ${changed} of ${tracks.length} entries in ${file}`);
