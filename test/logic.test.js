import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
process.env.ERP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-'));
const L = await import('../server/logic.js'), { one, q, today } = await import('../server/db.js'), X = await import('../server/excel.js');
const C = await import('../public/calc.js');
const ExcelJS = (await import('exceljs')).default;
const T = today(), season = C.seasonOf(T), gst = s => s + C.gstinCheckChar(s);
const A = gst('10ABCDE1234F1Z'), B = gst('10ABCDF1234F1Z');
const bal = (s, b) => one('SELECT ROUND(COALESCE(SUM(qty),0),3) s FROM moves WHERE shop_id=? AND batch_id=?', s, b).s;
const farmer = (n, x) => ({ name: 'Farmer ' + n, father: 'F', mobile: '9000000000', dbt_reg: String(1000000000000 + n), village: 'V', panchayat: 'P', block: 'B', district: 'Vaishali', ...x });
let chem, trap, sup, bc, bt;

test('money', () => {
  assert.deepEqual(C.calcLine({ qty: 1, rate: 11800, gst: 18 }), { taxable: 10000, cgst: 900, sgst: 900, igst: 0, total: 11800 });
  assert.equal(C.calcLine({ qty: 2, rate: 10000, gst: 18, mode: 'excl', inter: true }).igst, 3600);
  for (let r = 1; r < 3000; r += 7) for (const g of [0, 5, 12, 18]) { const l = C.calcLine({ qty: 3, rate: r, gst: g }); assert.equal(l.total, 3 * r); assert.equal(l.cgst, l.sgst); }
  assert.equal(C.words(12345600), 'Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six Only');
  assert.equal(C.fyOf('2027-03-31'), '2026-27'); assert.equal(C.fyOf('2027-04-01'), '2027-28');
  assert.ok(C.gstinOk('27AAPFU0939F1ZV')); assert.ok(!C.gstinOk('27AAPFU0939F1ZW'));
});
test('setup and purchase', () => {
  L.saveShop({ id: 1, prefix: 'A', gstin: A }); L.saveShop({ id: 2, prefix: 'B', gstin: B });
  assert.throws(() => L.saveShop({ id: 2, prefix: 'A' }), /same bill prefix/);
  chem = L.saveProduct({ name: 'Imidacloprid 17.8% SL', hsn: '3808', gst: 18, unit: 'btl', sale_price: 11800 }).id;
  trap = L.saveProduct({ name: 'Pheromone trap', hsn: '3808', gst: 18, manufacturer: 'Innovac Bioscience Pvt Ltd' }).id;
  sup = L.saveParty({ type: 'supplier', name: 'Dist' }).id;
  const items = [{ product_id: chem, batch_no: 'c1', expiry: '2099-01-01', qty: 100, free: 10, rate: 8000 }, { product_id: trap, batch_no: 't1', qty: 200, rate: 9000 }];
  const o = L.savePurchase({ shop_id: 1, supplier_id: sup, status: 'ordered', date: T, items }).id;
  assert.equal(q('SELECT * FROM moves').length, 0);
  L.savePurchase({ id: o, shop_id: 1, supplier_id: sup, status: 'received', bill_no: 'X1', date: T, items });
  [bc, bt] = [chem, trap].map(p => one('SELECT id FROM batches WHERE product_id=?', p).id);
  assert.equal(bal(1, bc), 110); assert.equal(one('SELECT total FROM purchases').total, 3068000);
  assert.throws(() => L.savePurchase({ shop_id: 1, supplier_id: sup, status: 'received', bill_no: 'x1', date: T, items }), /already entered/);
});
test('MRP and scheme price from the supplier bill', () => {
  const p = L.saveProduct({ name: 'Priced', hsn: '3808', gst: 18 }).id, P = () => one('SELECT mrp, sale_price FROM products WHERE id=?', p), M = n => one('SELECT mrp FROM batches WHERE product_id=? AND batch_no=?', p, n).mrp;
  const buy = (bill_no, batch_no, mrp, sale_price, id, status = 'received') => L.savePurchase({ id, shop_id: 1, supplier_id: sup, status, bill_no, date: T, items: [{ product_id: p, batch_no, qty: 5, rate: 5000, mrp, sale_price }] }).id;
  assert.throws(() => buy('P0', 'A', 10000, 10001), /more than the MRP/);
  const o = buy('', 'A', 10000, 8000, undefined, 'ordered'); assert.deepEqual({ ...P() }, { mrp: 0, sale_price: 0 }, 'an order changes nothing');
  buy('P1', 'A', 10000, 8000, o); assert.deepEqual({ ...P() }, { mrp: 10000, sale_price: 8000 });
  buy('P2', 'B', 12000, 9000); assert.deepEqual([M('A'), M('B')], [10000, 12000]);
  buy('P1', 'A', 10000, 8000, o); assert.deepEqual({ ...P() }, { mrp: 12000, sale_price: 9000 }, 'old bill keeps new prices');
  buy('P3', 'C', 0, 0); assert.deepEqual({ ...P() }, { mrp: 12000, sale_price: 9000 }, 'empty price changes nothing');
  const a = one("SELECT id FROM batches WHERE product_id=? AND batch_no='A'", p).id, sell = rate => L.saveInvoice({ kind: 'normal', shop_id: 2, date: T, season, items: [{ batch_id: a, qty: 1, rate }] });
  assert.throws(() => sell(10001), e => e instanceof L.Warn && /more than the MRP/.test(e.list.join()));
  assert.throws(() => sell(10000), /Not enough stock/);
});
test('normal bill, edit, cancel, oversell', () => {
  const b = { kind: 'normal', shop_id: 1, date: T, season, items: [{ batch_id: bc, qty: 10, rate: 11800 }], paid: 50000 };
  const id = L.saveInvoice(b).id, i = L.getInvoice(id);
  assert.equal(i.total, 118000); assert.equal(i.cgst, 9000); assert.equal(bal(1, bc), 100); assert.equal(i.number, `A/${C.fyOf(T).slice(2)}/0001`);
  L.saveInvoice({ ...b, id, items: [{ batch_id: bc, qty: 5, rate: 11800 }] });
  assert.equal(bal(1, bc), 105); assert.equal(L.getInvoice(id).number, i.number);
  assert.throws(() => L.saveInvoice({ ...b, items: [{ batch_id: bc, qty: 106, rate: 11800 }] }), /Not enough stock/);
  assert.equal(bal(1, bc), 105);
  assert.throws(() => L.saveInvoice({ ...b, shop_id: 2 }), /Not enough stock/);
  assert.throws(() => L.addPayment({ invoice_id: id, amount: 9000001, date: T }), /between/);
  assert.throws(() => L.cancelPurchase(1), /Not enough stock/);
  L.cancelInvoice(id, 'test'); assert.equal(bal(1, bc), 110);
  assert.equal(L.getInvoice(L.saveInvoice(b).id).seq, 2);
});
test('trap subsidy rules', () => {
  const b = { kind: 'trap', shop_id: 1, date: T, season, acres: 2, application_no: 'T1', party: farmer(1), items: [{ scheme_id: 1, batch_id: bt, qty: 10 }] };
  assert.throws(() => L.saveInvoice({ ...b, items: [{ scheme_id: 1, batch_id: bt, qty: 11 }] }), /only 10 sets/);
  assert.throws(() => L.saveInvoice({ ...b, acres: 6 }), /at most 5/);
  assert.throws(() => L.saveInvoice({ ...b, party: farmer(1, { village: '' }) }), L.Warn);
  assert.equal(q("SELECT * FROM parties WHERE type='farmer'").length, 0, 'warning must not save');
  const i = L.getInvoice(L.saveInvoice(b).id);
  assert.deepEqual([i.total, i.subsidy, i.payable], [129000, 96000, 33000]); assert.equal(i.number, `AS/${C.fyOf(T).slice(2)}/0001`); assert.equal(bal(1, bt), 190);
  const p = { ...farmer(1), id: i.party.id };
  assert.throws(() => L.saveInvoice({ ...b, acres: 4, application_no: 'T2', party: p }), /already has 2 acres/);
  L.setPortal({ id: i.id, portal: 'approved' }); assert.throws(() => L.saveInvoice({ ...b, id: i.id, party: p }), /locked/); assert.throws(() => L.cancelInvoice(i.id, 'x'), /locked/);
});
test('spray subsidy rules', () => {
  const mango = q("SELECT * FROM schemes WHERE kind='spray'")[0], b = { kind: 'spray', shop_id: 1, date: T, season, application_no: 'S1', party: farmer(2), sprays: [{ scheme_id: mango.id, trees: 100 }], materials: [{ batch_id: bc, qty: 1.5 }] };
  const before = bal(1, bc), i = L.getInvoice(L.saveInvoice(b).id);
  assert.deepEqual([i.total, i.subsidy, i.payable, i.cgst], [760000, 570000, 190000, 0]); assert.equal(bal(1, bc), before - 1.5);
  const p = { ...farmer(2), id: i.party.id };
  assert.throws(() => L.saveInvoice({ ...b, party: p, application_no: 'S2', sprays: [{ scheme_id: mango.id, trees: 13 }] }), /100 are already billed/);
  L.saveInvoice({ ...b, id: i.id, party: p, sprays: [{ scheme_id: mango.id, trees: 112 }] });
  assert.throws(() => L.saveInvoice({ ...b, party: farmer(2), application_no: 'S3' }), /already belongs/);
});
test('expired stock is blocked', () => {
  L.adjust({ shop_id: 1, product_id: chem, batch_no: 'OLD', expiry: '2020-01-01', qty: 5, type: 'opening', date: T });
  const b = one("SELECT id FROM batches WHERE batch_no='OLD'").id;
  assert.throws(() => L.saveInvoice({ kind: 'normal', shop_id: 1, date: T, season, items: [{ batch_id: b, qty: 1, rate: 100 }] }), /expired/);
});
test('transfer between shops moves stock and tax both sides', () => {
  const a0 = bal(1, bc), id = L.transfer({ from: 1, to: 2, date: T, season, items: [{ batch_id: bc, qty: 20, rate: 8000 }] }).id;
  assert.equal(bal(1, bc), a0 - 20); assert.equal(bal(2, bc), 20);
  assert.equal(one('SELECT total FROM purchases WHERE transfer_invoice_id=?', id).total, L.getInvoice(id).total);
  assert.equal(X.gstData({ shop: 1, from: T, to: T }).b2b[0].taxable, 160000); assert.equal(X.gstData({ shop: 2, from: T, to: T }).itc.cgst, 14400);
  const s = L.saveInvoice({ kind: 'normal', shop_id: 2, date: T, season, items: [{ batch_id: bc, qty: 1, rate: 100 }] }).id;
  assert.throws(() => L.cancelInvoice(id, 'x'), /Not enough stock/); assert.equal(bal(2, bc), 19);
  L.cancelInvoice(s, 'x'); L.cancelInvoice(id, 'x'); assert.equal(bal(1, bc), a0); assert.equal(bal(2, bc), 0);
});
test('excel files open and totals match the bills', async () => {
  const fy = C.fyOf(T), live = L.listInvoices({ fy }).filter(i => i.status === 'active');
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await X.seasonXlsx({ shop: 0, fy, season }));
  const ws = wb.getWorksheet('All bills'), last = ws.lastRow; let col; ws.getRow(3).eachCell((c, n) => { if (c.value === 'Bill total') col = n; });
  assert.equal(Math.round(last.getCell(col).result * 100), live.reduce((a, i) => a + i.total, 0));
  for (const f of [X.gstXlsx, X.stockXlsx]) { const w = new ExcelJS.Workbook(); await w.xlsx.load(await f({ shop: 1, from: T, to: T })); assert.ok(w.worksheets.length); }
  const g = X.gstData({ shop: 1, from: T, to: T }), sum = live.filter(i => i.shop_id === 1).reduce((a, i) => a + i.taxable, 0);
  assert.equal(g.out.taxable + g.exempt, sum);
});
test('portal list: parse, limits and one bill per application', async () => {
  const { parsePortalText } = await import('../server/portal-pdf.js'), { insert } = await import('../server/db.js');
  const r = parsePortalText(`प्रपत्र-2025-26 Company Name : मे0 Test Address: X\nवृक्ष\nआम\nछिड़काव\nद्वितीय छिड़काव\n1.\nRegistration\nId :-\n1000000000777\nApplication\nID :-\n10000000000777PP25\nApply Date\n:-\n1/8/2026 3:25:41 PM\nName : A B\nFather/Husband Name : C\nD\nMobile No: 9000000009\nDistrict :\nNALANDA\nBlock :\nBIND\n1/27/26, 3:09 AM\nPlant Protection || Aministrator\nhttps://x.test/a.aspx\n1/5\nPanchayat :\nP Q\nVillage : V W\nछिड़काव हेतु वृक्ष\nका नाम :- आम\nवृक्ष की संख्याा :-\n112\nPlant\nApproval :\nआम : 0, अमरुद : 0\nPlant Approval :\n65\n`);
  assert.deepEqual([r.kind, r.fy, r.round, r.company, r.count], ['spray', '2025-26', 2, 'मे0 Test', 1]);
  const { missing, ...x } = r.rows[0]; assert.deepEqual(missing, []);
  assert.deepEqual([x.name, x.father, x.panchayat, x.village, x.fruit, x.applied, x.approved, x.apply_date], ['A B', 'C D', 'P Q', 'V W', 'Mango', 112, 65, '2026-01-08']);
  const id = insert('applications', { shop_id: 1, kind: 'spray', fy: C.fyOf(T), round: 2, ...x }), s = one("SELECT id FROM schemes WHERE name LIKE 'Mango - second%'").id;
  const b = { kind: 'spray', shop_id: 1, date: T, season, application_id: id, application_no: x.application_no, party: { ...x }, sprays: [{ scheme_id: s, trees: 65 }], materials: [{ batch_id: bc, qty: 1 }], force: true };
  assert.throws(() => L.saveInvoice({ ...b, sprays: [{ scheme_id: s, trees: 66 }] }), /approved only 65/);
  assert.throws(() => L.saveInvoice({ ...b, shop_id: 2 }), /belongs to/);
  const i = L.saveInvoice(b).id; assert.throws(() => L.saveInvoice(b), /already made/);
  assert.equal(L.listApplications({ id })[0].invoice_id, i); L.cancelInvoice(i, 'x'); assert.equal(L.listApplications({ id })[0].invoice_id, null);
  assert.throws(() => L.removeApplication(id), /cannot be removed/);
});
test('chemical subsidy: 50% of the bill, at most 200 per acre, 15 acres', async () => {
  const { insert } = await import('../server/db.js'), f = farmer(9), fy = C.fyOf(T);
  const id = insert('applications', { shop_id: 1, kind: 'chemical', fy, round: 1, application_no: '1DS26', ...f, applied: 20, approved: 20 });
  const b = { kind: 'chemical', shop_id: 1, date: T, season, acres: 3, application_id: id, application_no: '1DS26', party: f, items: [{ batch_id: bc, qty: 10, rate: 10000 }] };
  assert.throws(() => L.saveInvoice({ ...b, acres: 15.5 }), /at most 15 acres/);
  assert.throws(() => L.saveInvoice({ ...b, acres: 21 }), /approved only 20/);
  const before = bal(1, bc), i = L.getInvoice(L.saveInvoice(b).id), p = { ...f, id: i.party.id };
  assert.deepEqual([i.total, i.subsidy, i.payable, i.acres], [100000, 50000, 50000, 3]); assert.equal(bal(1, bc), before - 10);
  L.saveInvoice({ ...b, id: i.id, party: p, items: [{ batch_id: bc, qty: 10, rate: 15000 }, { batch_id: bc, qty: 1, rate: 3333 }] });
  const j = L.getInvoice(i.id); assert.equal(j.subsidy, 60000); assert.equal(j.items.reduce((a, x) => a + x.subsidy, 0), 60000);
  assert.throws(() => L.saveInvoice({ ...b, kind: 'trap', party: p }), /already made/);
  assert.throws(() => L.saveInvoice({ ...b, application_id: 0, application_no: 'Z', acres: 13, party: p }), L.Warn);
  L.saveChemRule({ chem_pct: 40, chem_acre: 20000, chem_max: 15 }); assert.equal(L.boot().settings.chem_pct, 40); L.saveChemRule({ chem_pct: 50, chem_acre: 20000, chem_max: 15 });
});
test('all bills from a list: preview saves nothing, no farmer is billed twice', async () => {
  const { insert } = await import('../server/db.js'), base = { shop_id: 1, kind: 'spray', fy: C.fyOf(T), round: 1, fruit: 'Mango' };
  const add = (n, approved) => insert('applications', { ...base, application_no: `${n}PP26`, ...farmer(n, n === 22 ? { village: '' } : {}), apply_date: T, applied: approved, approved });
  const ids = [add(21, 10), add(22, 20), add(23, 500)], n = () => one('SELECT count(*) n FROM invoices').n, before = n(), s0 = bal(1, bc);
  const o = { ids, date: T, paid: 1, items: [{ batch_id: bc, qty: 0.1, by: 'unit' }] }, d = L.autoBills({ ...o, dry: 1 });
  assert.deepEqual([d.made.length, d.left.length, d.total], [2, 1, 30 * 7600]); assert.match(d.left[0].why, /limit is 112/);
  assert.deepEqual(Object.values(d.warnings), [['Farmer 22']]);
  assert.deepEqual([n(), bal(1, bc)], [before, s0], 'preview must not save');
  assert.equal(q("SELECT * FROM parties WHERE dbt_reg=?", farmer(23).dbt_reg).length, 0);
  const r = L.autoBills(o); assert.equal(n(), before + 2); assert.equal(bal(1, bc), Math.round((s0 - 3) * 1000) / 1000);
  assert.equal(q("SELECT * FROM parties WHERE dbt_reg=?", farmer(23).dbt_reg).length, 0, 'left out farmer leaves no trace');
  const i = L.getInvoice(r.made[0].id); assert.equal(i.paid, i.payable); assert.equal(i.cgst, 0);
  const again = L.autoBills({ ...o, dry: 1 }); assert.equal(again.made.length, 0, 'same list again makes nothing');
  const x = insert('applications', { ...base, kind: 'chemical', fruit: '', application_no: '1DS27', ...farmer(21), apply_date: T, applied: 12, approved: 12 });
  const c = L.getInvoice(L.autoBills({ ids: [x], date: T, kind: 'chemical', max_acres: 15, items: [{ batch_id: bc, qty: 0.4, by: 'unit', rate: 100000 }] }).made[0].id);
  assert.deepEqual([c.items[0].qty, c.total, c.subsidy, c.party_id], [5, 500000, 240000, i.party_id]);
});
test('farmers billed before the app are never billed here', async () => {
  const { insert } = await import('../server/db.js'), add = n => insert('applications', { shop_id: 1, kind: 'spray', fy: C.fyOf(T), round: 1, fruit: 'Guava', application_no: `${n}PP26`, ...farmer(n), apply_date: T, applied: 10, approved: 10 });
  const a = add(31), b = add(32), o = { ids: [a, b], date: T, items: [] };
  assert.equal(L.markOutside({ ids: [a], outside: 1 }).n, 1);
  assert.deepEqual(L.autoBills({ ...o, dry: 1 }).made.map(x => x.name), ['Farmer 32']);
  const s = one("SELECT id FROM schemes WHERE name LIKE 'Guava - first%'").id;
  assert.throws(() => L.saveInvoice({ kind: 'spray', shop_id: 1, date: T, season, application_id: a, application_no: '31PP26', party: farmer(31), sprays: [{ scheme_id: s, trees: 10 }], force: true }), /already billed/);
  L.markOutside({ ids: [a], outside: 0 }); assert.equal(L.autoBills(o).made.length, 2);
  assert.equal(L.markOutside({ ids: [a], outside: 1 }).n, 0, 'a farmer with a bill here cannot be marked');
});
test('printed status is kept, and cleared when the bill changes', async () => {
  const { insert } = await import('../server/db.js'), id = insert('applications', { shop_id: 1, kind: 'spray', fy: C.fyOf(T), round: 1, fruit: 'Guava', application_no: '41PP26', ...farmer(41), apply_date: T, applied: 10, approved: 10 });
  const at = () => L.listApplications({ id })[0].printed_at, s = one("SELECT id FROM schemes WHERE name LIKE 'Guava - first%'").id, inv = L.autoBills({ ids: [id], date: T, items: [] }).made[0].id;
  assert.equal(at(), null); assert.equal(L.markPrinted({ ids: [inv], printed: 1 }).n, 1); assert.ok(at()); assert.equal(L.markPrinted({ ids: [inv], printed: 1 }).n, 0);
  L.markPrinted({ ids: [inv], printed: 0 }); assert.equal(at(), null); L.markPrinted({ ids: [inv], printed: 1 });
  L.saveInvoice({ id: inv, kind: 'spray', shop_id: 1, date: T, season, application_id: id, application_no: '41PP26', party: { ...farmer(41), id: L.getInvoice(inv).party.id }, sprays: [{ scheme_id: s, trees: 9 }], force: true });
  assert.equal(at(), null);
});
test('seasons can be added, closed for a year and opened again', async () => {
  const { insert } = await import('../server/db.js'), fy = C.fyOf(T), S = () => L.boot().settings, at = d => C.seasonOf(d, S().seasons, S().closed);
  assert.deepEqual(['2026-04-01', '2026-10-31', '2026-11-01', '2027-03-31'].map(d => C.seasonOf(d)), ['Garma', 'Kharif', 'Rabi', 'Rabi']);
  const id = insert('applications', { shop_id: 1, kind: 'spray', fy, round: 1, fruit: 'Guava', application_no: '51PP26', ...farmer(51), apply_date: T, applied: 10, approved: 10 }), o = { ids: [id], date: T, items: [] };
  L.saveSeason({ action: 'close', name: season, fy });
  assert.equal(at(T), ''); assert.throws(() => L.autoBills({ ...o, dry: 1 }), /No season is open/);
  const s = one("SELECT id FROM schemes WHERE name LIKE 'Guava - first%'").id, b = { kind: 'spray', shop_id: 1, date: T, season, application_id: id, application_no: '51PP26', party: farmer(51), sprays: [{ scheme_id: s, trees: 10 }], force: true };
  assert.throws(() => L.saveInvoice(b), /is closed/);
  const m = Number(T.split('-')[1]); L.saveSeason({ action: 'add', name: 'Zaid', a: m, b: m }); assert.throws(() => L.saveSeason({ action: 'add', name: 'zaid', a: 1, b: 2 }), /already/);
  assert.equal(at(T), 'Zaid'); const i = L.autoBills(o).made[0].id; assert.equal(L.getInvoice(i).season, 'Zaid');
  L.saveSeason({ action: 'close', name: 'Zaid', fy });
  L.saveInvoice({ ...b, id: i, season: 'Zaid', party: { ...farmer(51), id: L.getInvoice(i).party.id }, sprays: [{ scheme_id: s, trees: 9 }] });
  assert.throws(() => L.saveSeason({ action: 'remove', name: 'Zaid' }), /cannot be removed/);
  L.saveSeason({ action: 'open', name: season, fy }); assert.equal(at(T), season);
});
