// Shared by the server and the browser so the screen and the saved bill always agree.
// All money is in paise (whole numbers).
export const fyOf = d => { const [y, m] = d.split('-').map(Number); const s = m >= 4 ? y : y - 1; return `${s}-${String((s + 1) % 100).padStart(2, '0')}`; };
// A season runs from month a to month b (it may cross the new year). It is closed for one financial year at a time.
export const SEASONS = [{ name: 'Garma', a: 4, b: 5 }, { name: 'Kharif', a: 6, b: 10 }, { name: 'Rabi', a: 11, b: 3 }];
export const closedKey = (name, fy) => `${name}|${fy}`;
// The open season for a date. If two seasons share the month, the one added last is used. '' = none is open.
export const seasonOf = (d, list = SEASONS, closed = []) => { const m = Number(d.split('-')[1]), fy = fyOf(d); return list.filter(s => (s.a <= s.b ? m >= s.a && m <= s.b : m >= s.a || m <= s.b) && !closed.includes(closedKey(s.name, fy))).at(-1)?.name || ''; };

export function calcLine({ qty, rate, disc = 0, gst = 0, mode = 'incl', inter = false }) {
  const gross = Math.round((qty || 0) * (rate || 0)) - (disc || 0);
  let taxable, cgst = 0, sgst = 0, igst = 0;
  const f = mode === 'incl' ? gst / (100 + gst) : gst / 100;
  if (inter) igst = Math.round(gross * f); else cgst = sgst = Math.round(gross * f / 2);
  const tax = igst + cgst + sgst;
  taxable = mode === 'incl' ? gross - tax : gross;
  return { taxable, cgst, sgst, igst, total: taxable + tax };
}
// Chemical subsidy: a share of the bill, but never more than a fixed amount per acre. chem_acre is in paise.
export const CHEM = { chem_pct: 50, chem_acre: 20000, chem_max: 15 };
export function chemSubsidy(lines, acres, c) {
  const all = lines.reduce((a, l) => a + l.total, 0), sub = Math.max(0, Math.min(Math.floor(all * c.chem_pct / 100), Math.floor((acres || 0) * c.chem_acre + 1e-6)));
  let left = sub; lines.forEach((l, n) => { l.subsidy = n === lines.length - 1 ? left : all ? Math.floor(sub * l.total / all) : 0; left -= l.subsidy; });
  return sub;
}
export function sumLines(lines) {
  const t = { taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0, subsidy: 0 };
  for (const l of lines) for (const k in t) t[k] += l[k] || 0;
  t.round_off = Math.round(t.total / 100) * 100 - t.total;
  t.total += t.round_off;
  t.payable = t.total - t.subsidy;
  return t;
}

const C = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export function gstinCheckChar(s14) {
  let sum = 0;
  for (let i = 0; i < 14; i++) { const p = C.indexOf(s14[i]) * (i % 2 ? 2 : 1); sum += Math.floor(p / 36) + p % 36; }
  return C[(36 - sum % 36) % 36];
}
export const gstinOk = g => /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z][0-9A-Z][0-9A-Z]$/.test(g) && gstinCheckChar(g) === g[14];

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function w(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return (TENS[Math.floor(n / 10)] + ' ' + ONES[n % 10]).trim();
  for (const [v, name] of [[1e7, 'Crore'], [1e5, 'Lakh'], [1000, 'Thousand'], [100, 'Hundred']])
    if (n >= v) return (w(Math.floor(n / v)) + ' ' + name + ' ' + w(n % v)).trim();
}
export const words = paise => { const r = Math.floor(paise / 100), p = paise % 100; return 'Rupees ' + (w(r) || 'Zero') + (p ? ' and ' + w(p) + ' Paise' : '') + ' Only'; };
export const inr = p => ((p || 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const dmy = d => d ? d.split('-').reverse().join('-') : '';
