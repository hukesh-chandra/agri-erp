// Reads the "Plant Protection || Administrator" farmer lists that the portal prints to PDF.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const FRUIT = [['Mango', /^(आम|Mango)/i], ['Guava', /^(अमर|Guava)/i], ['Litchi', /^(ल[ीि]*च|Litchi)/i]];
const clean = s => (s || '').replace(/\s+/g, ' ').trim();

export async function readPortalPdf(buf) {
  const task = getDocument({ data: new Uint8Array(buf), useSystemFonts: false, isEvalSupported: false, verbosity: 0 }), doc = await task.promise;
  if (doc.numPages > 300) throw new Error('This PDF is too long');
  let t = '';
  for (let n = 1; n <= doc.numPages; n++) {
    const c = await (await doc.getPage(n)).getTextContent();
    t += c.items.map(i => i.str + (i.hasEOL ? '\n' : '')).join('') + '\n';
  }
  await task.destroy();
  return parsePortalText(t);
}
export function parsePortalText(raw) {
  // drop the browser's own header/footer lines, which can fall in the middle of a farmer
  const t = raw.replace(/\d{1,2}\/\d{1,2}\/\d{2}, \d{1,2}:\d\d [AP]M/g, ' ').replace(/Plant Protection \|\| Aministrator/g, ' ').replace(/https?:\/\/\S+/g, ' ').replace(/\n\s*\d+\/\d+\s*(?=\n)/g, '\n');
  const flat = clean(t), first = flat.search(/Registration Id\s*:/i), head = first < 0 ? flat : flat.slice(0, first);
  const kind = /DS\d\d\b/.test(flat) && /Approved Land/i.test(flat) ? 'chemical' : /Plant Approval/i.test(flat) ? 'spray' : null;
  if (!kind || first < 0) return { kind: null, rows: [], count: 0 };
  const company = clean(head.match(/Company Name\s*:\s*(.*?)\s*Address\s*:/i)?.[1]), fy = head.match(/(20\d\d-\d\d)/)?.[1] || '';
  const round = kind === 'chemical' ? (/\bSecond\b/i.test(head) ? 2 : 1) : /द्वि/.test(head) ? 2 : 1;
  const rows = flat.slice(first).split(/(?=Registration Id\s*:)/i).map(s => {
    const g = re => clean(s.match(re)?.[1]);
    const r = { dbt_reg: g(/Registration Id\s*:-?\s*(\d+)/i), application_no: g(/Application ID\s*:-?\s*(\d+\s*[A-Z]{2}\s*\d\d)\b/i).replace(/\s/g, ''),
      name: g(/ Name\s*:\s*(.*?)\s*Father\/Husband/i), father: g(/Father\/Husband Name\s*:\s*(.*?)\s*Mobile No/i), mobile: g(/Mobile No\s*:\s*(\d{10})/i),
      district: g(/District\s*:\s*(.*?)\s*Block\s*:/i), block: g(/Block\s*:\s*(.*?)\s*Panchayat\s*:/i), panchayat: g(/Panchayat\s*:\s*(.*?)\s*Village\s*:/i), village: g(/Village\s*:\s*([\x20-\x7e]*)/i) };
    const d = s.match(/Apply Date\s*:-?\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/i); r.apply_date = d ? `${d[3]}-${d[1].padStart(2, '0')}-${d[2].padStart(2, '0')}` : '';
    if (kind === 'spray') {
      const f = s.match(/न\S*म\s*:-\s*(\S+)[^:]*?:-\s*(\d+)/); r.fruit = f ? FRUIT.find(([, re]) => re.test(f[1]))?.[0] || '' : ''; r.applied = f ? Number(f[2]) : 0;
      const a = [...s.matchAll(/Plant Approval\s*:\s*(\d+)/gi)].at(-1); r.approved = a ? Number(a[1]) : 0;
    } else { r.fruit = ''; r.approved = Number(s.match(/Approved Land\s*:\s*([\d.]+)/i)?.[1] || 0); r.applied = r.approved; }
    r.missing = ['dbt_reg', 'application_no', 'name', 'father', 'mobile', 'district', 'block', 'panchayat', 'village', 'apply_date', 'approved', ...(kind === 'spray' ? ['fruit', 'applied'] : [])].filter(k => !r[k]);
    return r;
  });
  return { kind, company, fy, round, rows, count: (flat.match(/Registration Id\s*:/gi) || []).length };
}
