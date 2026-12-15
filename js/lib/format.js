// Formatting helpers (pure, no DOM).

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export function money(n, symbol = '₹') {
  const v = Number(n) || 0;
  const abs = Math.abs(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (v < 0 ? '-' : '') + symbol + abs;
}

export function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function todayISO() {
  return new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in local time
}

export function addDays(iso, days) {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString('en-CA');
}

/** Indian financial year label for a date, e.g. 2026-12-15 -> "26-27" */
export function financialYear(iso) {
  const d = new Date((iso || todayISO()) + 'T00:00:00');
  const y = d.getFullYear();
  const start = d.getMonth() >= 3 ? y : y - 1; // April starts the year
  return `${String(start).slice(2)}-${String(start + 1).slice(2)}`;
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function two(n) {
  if (n < 20) return ONES[n];
  return TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '');
}

function three(n) {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return (h ? ONES[h] + ' Hundred' : '') + (h && r ? ' ' : '') + (r ? two(r) : '');
}

/** Amount in words in the Indian system: 1,23,45,678 -> "One Crore Twenty Three Lakh ..." */
export function amountInWords(amount) {
  const v = Math.abs(Number(amount) || 0);
  let rupees = Math.floor(v);
  const paise = Math.round((v - rupees) * 100);
  if (rupees === 0 && paise === 0) return 'Zero Rupees Only';

  const parts = [];
  const crore = Math.floor(rupees / 1e7); rupees %= 1e7;
  const lakh = Math.floor(rupees / 1e5); rupees %= 1e5;
  const thou = Math.floor(rupees / 1e3); rupees %= 1e3;
  if (crore) parts.push(three(crore) + ' Crore');
  if (lakh) parts.push(two(lakh) + ' Lakh');
  if (thou) parts.push(two(thou) + ' Thousand');
  if (rupees) parts.push(three(rupees));

  let s = (parts.join(' ') || 'Zero') + ' Rupees';
  if (paise) s += ' and ' + two(paise) + ' Paise';
  return (Number(amount) < 0 ? 'Minus ' : '') + s + ' Only';
}
