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

/** Formats a stored date ("2021-07" / "2021-06") for display. */
export function formatDate(date, precision) {
  if (!date) return '';
  const [year, month] = String(date).split('-');
  if (precision === 'year' || !month) return year;
  const index = parseInt(month, 10) - 1;
  return `${MONTHS[index] || ''} ${year}`.trim();
}
