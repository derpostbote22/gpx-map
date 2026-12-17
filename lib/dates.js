'use strict';

const DEFAULT_MONTH = 6; // when only a year is given, treat it as June

function pad2(n) {
  return String(n).padStart(2, '0');
}

/** Number of days in a 1-based month. */
function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Parses "YYYY-MM-DD" (also accepts single-digit month/day). Returns {y,m,d} or null. */
function parseIsoDate(input) {
  if (typeof input !== 'string') return null;
  const match = input.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!match) return null;
  const y = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  const d = parseInt(match[3], 10);
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return { y, m, d };
}

function iso({ y, m, d }) {
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

/**
 * Accepts "2021" or "2021-07". No month -> June (06), while remembering that
 * the month was not explicit so the UI can display just "2021".
 * Returns { date: "YYYY-MM", precision: "month" | "year" } or null.
 */
function normalizeDate(input) {
  if (typeof input !== 'string') return null;
  const match = input.trim().match(/^(\d{4})(?:-(\d{1,2}))?$/);
  if (!match) return null;

  const year = parseInt(match[1], 10);
  if (year < 1900 || year > 2100) return null;

  const hasMonth = Boolean(match[2]);
  const month = hasMonth ? parseInt(match[2], 10) : DEFAULT_MONTH;
  if (month < 1 || month > 12) return null;

  return {
    date: `${year}-${pad2(month)}`,
    precision: hasMonth ? 'month' : 'year',
  };
}

/**
 * Normalises whatever the client sent into a canonical period:
 *
 *   { start_date, end_date, date, date_precision }
 *
 * Exact start (and optional end) dates win; otherwise a coarse "YYYY-MM" or
 * "YYYY" is expanded to first..last of that month (June for a bare year). This
 * is the single source of truth for both new uploads and edits, so old and new
 * clients are all handled consistently.
 */
function normalizePeriod(body) {
  if (!body || typeof body !== 'object') return null;

  const start = parseIsoDate(body.startDate);
  if (start) {
    const end = parseIsoDate(body.endDate) || start;
    const startIso = iso(start);
    const endIso = iso(end);
    const from = startIso <= endIso ? start : end;
    return {
      start_date: startIso <= endIso ? startIso : endIso,
      end_date: startIso <= endIso ? endIso : startIso,
      date: `${from.y}-${pad2(from.m)}`,
      date_precision: 'day',
    };
  }

  const coarse = normalizeDate(body.date);
  if (!coarse) return null;
  const year = parseInt(coarse.date.slice(0, 4), 10);
  const month = parseInt(coarse.date.slice(5, 7), 10);
  return {
    start_date: `${coarse.date}-01`,
    end_date: `${coarse.date}-${pad2(daysInMonth(year, month))}`,
    date: coarse.date,
    // Rough input is only a convenience: it is stored as exact dates.
    date_precision: 'day',
  };
}

/**
 * Normalises a stored entry to the exact-date model. Entries that already have
 * start_date/end_date keep them; older ones are derived from their coarse
 * "date" (month -> first–last of the month, year -> 1–30 June). Either way the
 * result is exact and date_precision becomes "day". Returns a new object.
 */
function withPeriod(track) {
  if (!track || typeof track !== 'object') return track;

  const period = normalizePeriod({
    startDate: track.start_date,
    endDate: track.end_date,
    date: track.date,
  });
  if (!period) return track;

  return {
    ...track,
    start_date: period.start_date,
    end_date: period.end_date,
    date: track.date || period.date,
    date_precision: 'day',
  };
}

module.exports = { normalizeDate, normalizePeriod, withPeriod, parseIsoDate, daysInMonth };
