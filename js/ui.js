let timer;

export function toast(message, type = 'info') {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.className = `toast ${type}`;
  el.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => {
    el.hidden = true;
  }, 4000);
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** Formats a stored coarse date ("2021-07" / "2021-06") for display. */
export function formatDate(date, precision) {
  if (!date) return '';
  const [year, month] = String(date).split('-');
  if (precision === 'year' || !month) return year;
  const index = parseInt(month, 10) - 1;
  return `${MONTHS[index] || ''} ${year}`.trim();
}

function parseIso(value) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return { y: +match[1], m: +match[2], d: +match[3] };
}

function shortDate({ y, m, d }) {
  return `${d} ${MONTHS[m - 1].slice(0, 3)} ${y}`;
}

/** Formats a full ISO date ("2021-07-14") for display. */
export function formatIsoDate(value) {
  const d = parseIso(value);
  if (!d) return String(value || '');
  return `${d.d} ${MONTHS[d.m - 1]} ${d.y}`;
}

/**
 * Human-friendly label for a ride's date range, honouring precision:
 *   year  -> "2021"
 *   month -> "July 2021"
 *   day   -> "14 July 2021" / "14–18 July 2021" / "28 July – 3 Aug 2021"
 */
export function formatRange(track) {
  if (!track) return '';
  const precision = track.date_precision || 'day';
  if (precision === 'year') {
    return String(track.start_date || track.date || '').slice(0, 4);
  }
  if (precision === 'month') {
    const [year, month] = String(track.date || track.start_date || '').split('-');
    if (!month) return year || '';
    return `${MONTHS[parseInt(month, 10) - 1] || ''} ${year}`.trim();
  }

  const start = parseIso(track.start_date);
  if (!start) return formatDate(track.date, track.date_precision);
  const end = parseIso(track.end_date) || start;

  if (start.y === end.y && start.m === end.m) {
    if (start.d === end.d) return `${start.d} ${MONTHS[start.m - 1]} ${start.y}`;
    return `${start.d}\u2013${end.d} ${MONTHS[start.m - 1]} ${start.y}`;
  }
  if (start.y === end.y) {
    return `${start.d} ${MONTHS[start.m - 1]} \u2013 ${end.d} ${MONTHS[end.m - 1]} ${start.y}`;
  }
  return `${shortDate(start)} \u2013 ${shortDate(end)}`;
}
