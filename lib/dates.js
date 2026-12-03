'use strict';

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
  const month = hasMonth ? parseInt(match[2], 10) : 6;
  if (month < 1 || month > 12) return null;

  return {
    date: `${year}-${String(month).padStart(2, '0')}`,
    precision: hasMonth ? 'month' : 'year',
  };
}

module.exports = { normalizeDate };
