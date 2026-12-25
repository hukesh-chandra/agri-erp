import ExcelJS from 'exceljs';
import { q, one } from './db.js';
import { listInvoices, ledger } from './logic.js';
import { dmy } from '../public/calc.js';

const KIND = { normal: 'Normal', trap: 'Trap subsidy', chemical: 'Chemical subsidy', spray: 'Spray subsidy', transfer: 'Shop transfer' };
const PORTAL = { pending: 'To upload', uploaded: 'Uploaded', rejected: 'Sent back', approved: 'Approved', paid: 'Subsidy received' };
const R = p => (p || 0) / 100;
const M = '#,##0.00';
const D = s => s ? new Date(s + 'T00:00:00Z') : null;

function sheet(wb, name, title, cols, rows, totals = true) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 3 }], pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.getCell(1, 1).value = title; ws.getCell(1, 1).font = { bold: true, size: 14 };
  const h = ws.getRow(3);
  cols.forEach((c, i) => {
    h.getCell(i + 1).value = c.h; ws.getColumn(i + 1).width = c.w || 14;
    if (c.t === 'm') ws.getColumn(i + 1).numFmt = M; if (c.t === 'd') ws.getColumn(i + 1).numFmt = 'dd-mm-yyyy';
  });
  h.font = { bold: true, color: { argb: 'FFFFFFFF' } }; h.alignment = { wrapText: true, vertical: 'middle' };
  cols.forEach((_, i) => { h.getCell(i + 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F5B3A' } }; });
  for (const r of rows) ws.addRow(cols.map(c => { const v = c.v(r); return c.t === 'm' ? R(v) : c.t === 'd' ? D(v) : v ?? ''; }));
  if (rows.length) {
    ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3 + rows.length, column: cols.length } };
    if (totals && cols.some(c => c.t === 'm' && !c.nosum)) {
      const last = 3 + rows.length, tr = ws.getRow(last + 1); tr.getCell(1).value = 'TOTAL'; tr.font = { bold: true };
      cols.forEach((c, i) => { if ((c.t === 'm' || c.sum) && !c.nosum) { const L = ws.getColumn(i + 1).letter, k = c.t === 'm' ? R : x => x; tr.getCell(i + 1).value = { formula: `SUM(${L}4:${L}${last})`, result: rows.reduce((a, r) => a + k(c.v(r) || 0), 0) }; } });
    }
  }
  return ws;
}
const shopName = s => Number(s) ? one('SELECT name FROM shops WHERE id=?', Number(s))?.name || '' : 'Both shops';
const act = i => i.status === 'active';
const z = (i, k) => act(i) ? i[k] : 0;

export async function seasonXlsx({ shop, fy, season }) {
  const wb = new ExcelJS.Workbook(), inv = listInvoices({ shop, fy, season }).reverse();
  const head = `${shopName(shop)} - ${season || 'All seasons'} ${fy}`;
  const live = inv.filter(act), groups = [];
  for (const s of [...new Set(live.map(i => i.shop_name))]) for (const k of Object.keys(KIND)) {
    const g = live.filter(i => i.shop_name === s && i.kind === k); if (!g.length) continue;
    const S = f => g.reduce((a, i) => a + (i[f] || 0), 0);
    groups.push({ s, k: KIND[k], n: g.length, total: S('total'), subsidy: S('subsidy'), payable: S('payable'), paid: S('paid'), rec: S('subsidy_received') });
  }
  sheet(wb, 'Summary', head, [
    { h: 'Shop', v: r => r.s, w: 22 }, { h: 'Bill type', v: r => r.k, w: 18 }, { h: 'No. of bills', v: r => r.n, sum: 1 }, { h: 'Bill total', v: r => r.total, t: 'm' }, { h: 'Govt subsidy', v: r => r.subsidy, t: 'm' }, { h: 'Customer share', v: r => r.payable, t: 'm' }, { h: 'Customer paid', v: r => r.paid, t: 'm' }, { h: 'Subsidy received', v: r => r.rec, t: 'm' }], groups);
  const base = [{ h: 'Bill no.', v: i => i.number, w: 17 }, { h: 'Date', v: i => i.date, t: 'd', w: 12 }, { h: 'Shop', v: i => i.shop_name, w: 18 }, { h: 'Type', v: i => KIND[i.kind], w: 15 }, { h: 'Season', v: i => i.season, w: 10 }];
  sheet(wb, 'All bills', `All bills - ${head}`, [...base, { h: 'Customer', v: i => i.party.name, w: 24 }, { h: 'Mobile', v: i => i.party.mobile, w: 13 }, { h: 'GSTIN', v: i => i.party.gstin, w: 18 },
    { h: 'Taxable', v: i => z(i, 'taxable'), t: 'm' }, { h: 'CGST', v: i => z(i, 'cgst'), t: 'm' }, { h: 'SGST', v: i => z(i, 'sgst'), t: 'm' }, { h: 'IGST', v: i => z(i, 'igst'), t: 'm' }, { h: 'Round off', v: i => z(i, 'round_off'), t: 'm', w: 10 }, { h: 'Bill total', v: i => z(i, 'total'), t: 'm' }, { h: 'Subsidy', v: i => z(i, 'subsidy'), t: 'm' }, { h: 'Customer share', v: i => z(i, 'payable'), t: 'm' }, { h: 'Paid', v: i => z(i, 'paid'), t: 'm' }, { h: 'Balance', v: i => act(i) ? i.payable - i.paid : 0, t: 'm' }, { h: 'Status', v: i => act(i) ? 'Active' : 'CANCELLED', w: 12 }], inv);
  const items = id => q('SELECT x.*, b.batch_no FROM invoice_items x LEFT JOIN batches b ON b.id=x.batch_id WHERE invoice_id=?', id);
  const sub = inv.filter(i => ['trap', 'chemical', 'spray'].includes(i.kind)).map(i => ({ ...i, items: items(i.id) }));
  sheet(wb, 'Subsidy register', `Subsidy register - ${head}`, [...base, { h: 'Farmer', v: i => i.party.name, w: 22 }, { h: 'Father / husband', v: i => i.party.father, w: 20 }, { h: 'DBT registration', v: i => i.party.dbt_reg, w: 17 }, { h: 'Application no.', v: i => i.application_no, w: 17 }, { h: 'Mobile', v: i => i.party.mobile, w: 13 }, { h: 'Village', v: i => i.party.village }, { h: 'Panchayat', v: i => i.party.panchayat }, { h: 'Block', v: i => i.party.block }, { h: 'District', v: i => i.party.district }, { h: 'Acres', v: i => i.acres || '', w: 8 },
    { h: 'Item / service', v: i => i.items.filter(x => x.role !== 'material').map(x => `${x.description} x ${x.qty}`).join('; '), w: 48 }, { h: 'Quantity', v: i => act(i) ? i.items.filter(x => x.role !== 'material').reduce((a, x) => a + x.qty, 0) : 0, sum: 1, w: 10 },
    { h: 'Bill total', v: i => z(i, 'total'), t: 'm' }, { h: 'Govt subsidy', v: i => z(i, 'subsidy'), t: 'm' }, { h: 'Farmer share', v: i => z(i, 'payable'), t: 'm' }, { h: 'Farmer paid', v: i => z(i, 'paid'), t: 'm' }, { h: 'Portal status', v: i => act(i) ? PORTAL[i.portal] : 'CANCELLED', w: 16 }, { h: 'Uploaded on', v: i => i.uploaded_on, t: 'd', w: 12 }, { h: 'Subsidy received', v: i => z(i, 'subsidy_received'), t: 'm' }, { h: 'Received on', v: i => i.subsidy_on, t: 'd', w: 12 }, { h: 'Portal note', v: i => i.portal_note, w: 24 }], sub);
  const lines = live.flatMap(i => items(i.id).map(x => ({ ...x, i })));
  sheet(wb, 'Items', `Item details - ${head}`, [{ h: 'Bill no.', v: x => x.i.number, w: 17 }, { h: 'Date', v: x => x.i.date, t: 'd', w: 12 }, { h: 'Shop', v: x => x.i.shop_name, w: 18 }, { h: 'Customer', v: x => x.i.party.name, w: 22 }, { h: 'Item', v: x => x.description, w: 48 }, { h: 'Use', v: x => x.role === 'material' ? 'Used in spray' : 'Billed', w: 13 }, { h: 'Batch', v: x => x.batch_no }, { h: 'HSN/SAC', v: x => x.hsn, w: 10 }, { h: 'Qty', v: x => x.qty, w: 8 }, { h: 'Unit', v: x => x.unit, w: 8 }, { h: 'Rate', v: x => x.rate, t: 'm', nosum: 1 }, { h: 'GST %', v: x => x.gst, w: 8 }, { h: 'Taxable', v: x => x.taxable, t: 'm' }, { h: 'Total', v: x => x.total, t: 'm' }, { h: 'Subsidy', v: x => x.subsidy, t: 'm' }], lines);
  return wb.xlsx.writeBuffer();
}

export function gstData({ shop, from, to }) {
  const inv = listInvoices({ shop, from, to }).reverse(), live = inv.filter(act);
  const lines = live.flatMap(i => q("SELECT * FROM invoice_items WHERE invoice_id=? AND role<>'material'", i.id).map(x => ({ ...x, i })));
  const group = (arr, key, init) => { const m = new Map(); for (const x of arr) { const k = key(x); if (!m.has(k)) m.set(k, { ...init(x), taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0, qty: 0 }); const g = m.get(k); for (const f of ['taxable', 'cgst', 'sgst', 'igst', 'total', 'qty']) g[f] += x[f] || 0; } return [...m.values()]; };
  const tax = lines.filter(x => x.gst > 0), nil = lines.filter(x => !(x.gst > 0));
  const pos = x => x.i.party.state || '10';
  const pur = q("SELECT p.*, s.name shop_name FROM purchases p JOIN shops s ON s.id=p.shop_id WHERE p.status='received' AND p.shop_id=? AND p.date>=? AND p.date<=? ORDER BY p.date", Number(shop), from, to).map(p => ({ ...p, supplier: JSON.parse(p.supplier) }));
  const S = (a, f) => a.reduce((t, x) => t + (x[f] || 0), 0);
  const T = a => ({ taxable: S(a, 'taxable'), cgst: S(a, 'cgst'), sgst: S(a, 'sgst'), igst: S(a, 'igst') });
  const docs = [];
  for (const k of [...new Set(inv.map(i => i.series + i.fy))]) { const g = inv.filter(i => i.series + i.fy === k).sort((a, b) => a.seq - b.seq); docs.push({ s: g[0].series === 'S' ? 'Subsidy bills' : 'Normal bills', from: g[0].number, to: g.at(-1).number, n: g.length, c: g.filter(i => !act(i)).length }); }
  return {
    b2b: group(tax.filter(x => x.i.party.gstin), x => x.i.id + '|' + x.gst, x => ({ i: x.i, gst: x.gst, pos: pos(x) })),
    b2cl: group(tax.filter(x => !x.i.party.gstin && x.i.inter && x.i.total > 1e7), x => x.i.id + '|' + x.gst, x => ({ i: x.i, gst: x.gst, pos: pos(x) })),
    b2cs: group(tax.filter(x => !x.i.party.gstin && !(x.i.inter && x.i.total > 1e7)), x => pos(x) + '|' + x.gst, x => ({ gst: x.gst, pos: pos(x) })),
    nil: group(nil, x => (x.i.party.gstin ? 'Registered' : 'Unregistered') + (x.i.inter ? ' - inter-state' : ' - within Bihar'), x => ({ k: (x.i.party.gstin ? 'Registered' : 'Unregistered') + (x.i.inter ? ' - inter-state' : ' - within Bihar') })),
    hsn: group(lines, x => [x.hsn, x.unit, x.gst, x.i.party.gstin ? 'B2B' : 'B2C'].join('|'), x => ({ hsn: x.hsn, unit: x.unit, gst: x.gst, t: x.i.party.gstin ? 'B2B' : 'B2C' })),
    docs, pur, out: T(tax), exempt: S(nil, 'taxable'), itc: T(pur), bills: live.length,
  };
}
export async function gstXlsx(o) {
  const g = gstData(o), wb = new ExcelJS.Workbook(), s = one('SELECT * FROM shops WHERE id=?', Number(o.shop));
  const head = `${s.name} (GSTIN ${s.gstin || 'not filled'}) ${dmy(o.from)} to ${dmy(o.to)}`;
  const tx = [{ h: 'Taxable value', v: r => r.taxable, t: 'm' }, { h: 'CGST', v: r => r.cgst, t: 'm' }, { h: 'SGST', v: r => r.sgst, t: 'm' }, { h: 'IGST', v: r => r.igst, t: 'm' }];
  const ws = sheet(wb, 'GSTR-3B summary', `GSTR-3B summary - ${head}`, [{ h: 'Part', v: r => r.n, w: 58 }, ...tx], [
    { n: '3.1(a) Outward taxable supplies', ...g.out }, { n: '3.1(c) Nil rated / exempt supplies', taxable: g.exempt }, { n: '4(A)(5) Input tax credit on purchases (before any reversal)', ...g.itc }], false);
  ws.addRow([]); ws.addRow(['Check with your CA: input credit on chemicals used in exempt (0% GST) spraying may have to be reversed.']);
  ws.addRow(['Match the purchase credit with GSTR-2B on the GST portal before filing.']);
  const bill = [{ h: 'GSTIN', v: r => r.i.party.gstin, w: 18 }, { h: 'Name', v: r => r.i.party.name, w: 24 }, { h: 'Bill no.', v: r => r.i.number, w: 17 }, { h: 'Bill date', v: r => r.i.date, t: 'd', w: 12 }, { h: 'Bill value', v: r => r.i.total, t: 'm', nosum: 1 }, { h: 'Place of supply', v: r => r.pos }, { h: 'GST %', v: r => r.gst, w: 8 }, ...tx];
  sheet(wb, 'B2B', `GSTR-1 B2B - ${head}`, bill, g.b2b);
  sheet(wb, 'B2C large', `GSTR-1 B2C large, inter-state above 1 lakh - ${head}`, bill, g.b2cl);
  sheet(wb, 'B2C small', `GSTR-1 B2C others - ${head}`, [{ h: 'Place of supply', v: r => r.pos }, { h: 'GST %', v: r => r.gst, w: 8 }, ...tx], g.b2cs);
  sheet(wb, 'Nil and exempt', `GSTR-1 nil / exempt - ${head}`, [{ h: 'Type', v: r => r.k, w: 30 }, { h: 'Value', v: r => r.taxable, t: 'm' }], g.nil);
  sheet(wb, 'HSN', `GSTR-1 HSN summary - ${head}`, [{ h: 'Table', v: r => r.t, w: 8 }, { h: 'HSN/SAC', v: r => r.hsn }, { h: 'Unit', v: r => r.unit }, { h: 'Qty', v: r => r.qty }, { h: 'GST %', v: r => r.gst, w: 8 }, { h: 'Total value', v: r => r.total, t: 'm' }, ...tx], g.hsn);
  sheet(wb, 'Documents', `GSTR-1 documents issued - ${head}`, [{ h: 'Series', v: r => r.s, w: 18 }, { h: 'From', v: r => r.from, w: 18 }, { h: 'To', v: r => r.to, w: 18 }, { h: 'Total', v: r => r.n }, { h: 'Cancelled', v: r => r.c }, { h: 'Net issued', v: r => r.n - r.c }], g.docs, false);
  sheet(wb, 'Purchases', `Purchase register - ${head}`, [{ h: 'Date', v: r => r.date, t: 'd', w: 12 }, { h: 'Supplier', v: r => r.supplier.name, w: 26 }, { h: 'GSTIN', v: r => r.supplier.gstin, w: 18 }, { h: 'Bill no.', v: r => r.bill_no, w: 18 }, ...tx, { h: 'Bill total', v: r => r.total, t: 'm' }], g.pur);
  return wb.xlsx.writeBuffer();
}

export function stockData({ shop, from, to }) {
  return q(`SELECT s.name shop_name, p.name, p.category, p.unit, p.hsn, b.batch_no, b.expiry,
    ROUND(SUM(CASE WHEN m.date<?1 THEN m.qty ELSE 0 END),3) opening, ROUND(SUM(CASE WHEN m.date>=?1 AND m.qty>0 THEN m.qty ELSE 0 END),3) qin,
    ROUND(SUM(CASE WHEN m.date>=?1 AND m.qty<0 THEN -m.qty ELSE 0 END),3) qout, ROUND(SUM(m.qty),3) closing, p.purchase_price price
    FROM moves m JOIN shops s ON s.id=m.shop_id JOIN batches b ON b.id=m.batch_id JOIN products p ON p.id=b.product_id
    WHERE m.date<=?2 AND (?3=0 OR m.shop_id=?3) GROUP BY m.shop_id,b.id ORDER BY s.id,p.name COLLATE NOCASE,b.expiry`, from, to, Number(shop) || 0);
}
export async function stockXlsx(o) {
  const wb = new ExcelJS.Workbook(), head = `${shopName(o.shop)} ${dmy(o.from)} to ${dmy(o.to)}`;
  sheet(wb, 'Stock register', `Stock register - ${head}`, [{ h: 'Shop', v: r => r.shop_name, w: 18 }, { h: 'Product', v: r => r.name, w: 34 }, { h: 'Category', v: r => r.category }, { h: 'HSN', v: r => r.hsn, w: 10 }, { h: 'Batch', v: r => r.batch_no }, { h: 'Expiry', v: r => r.expiry, t: 'd', w: 12 }, { h: 'Unit', v: r => r.unit, w: 8 }, { h: 'Opening', v: r => r.opening }, { h: 'In', v: r => r.qin }, { h: 'Out', v: r => r.qout }, { h: 'Closing', v: r => r.closing }, { h: 'Value at last purchase rate', v: r => Math.round(r.closing * r.price), t: 'm', w: 18 }], stockData(o));
  sheet(wb, 'Every movement', `Stock movements - ${head}`, [{ h: 'Date', v: r => r.date, t: 'd', w: 12 }, { h: 'Shop', v: r => r.shop_name, w: 18 }, { h: 'Product', v: r => r.name, w: 34 }, { h: 'Batch', v: r => r.batch_no }, { h: 'Type', v: r => r.type }, { h: 'Bill no.', v: r => r.ref_no, w: 18 }, { h: 'Party', v: r => r.party, w: 24 }, { h: 'In', v: r => r.qty > 0 ? r.qty : '' }, { h: 'Out', v: r => r.qty < 0 ? -r.qty : '' }, { h: 'Unit', v: r => r.unit, w: 8 }, { h: 'Note', v: r => r.note, w: 24 }], ledger(o));
  return wb.xlsx.writeBuffer();
}
