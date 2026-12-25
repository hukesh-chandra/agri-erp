import { q, one, run, insert, update, tx, now, today, backup } from './db.js';
import { readPortalPdf } from './portal-pdf.js';
import { calcLine, sumLines, chemSubsidy, CHEM, fyOf, seasonOf, closedKey, SEASONS, gstinOk } from '../public/calc.js';

export class Bad extends Error {}
export class Warn extends Error { constructor(list) { super('Please check'); this.list = list; } }
const bad = m => { throw new Bad(m); };
const isDate = d => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && !isNaN(Date.parse(d));
const str = (v, n = 300) => String(v ?? '').trim().slice(0, n);
const int = v => { const n = Number(v ?? 0); if (!Number.isFinite(n)) bad('A number is not valid'); return Math.round(n); };
const num = v => { const n = Number(v ?? 0); if (!Number.isFinite(n)) bad('A number is not valid'); return Math.round(n * 1000) / 1000; };
const shopOf = id => one('SELECT * FROM shops WHERE id=?', int(id)) || bad('Choose a shop');
const checkDate = d => { if (!isDate(d)) bad('Enter a valid date'); if (d > today()) bad('The date cannot be in the future'); return d; };
const log = (t, id, action, before) => insert('revisions', { owner_type: t, owner_id: id, action, at: now(), before: JSON.stringify(before) });

// ---------- stock ----------
export const batchInfo = id => one('SELECT b.*, p.name, p.unit, p.hsn, p.gst, p.category, p.manufacturer, COALESCE(NULLIF(b.mrp,0), p.mrp, 0) pack_mrp FROM batches b JOIN products p ON p.id=b.product_id WHERE b.id=?', int(id)) || bad('Choose the item again: batch not found');

function getBatch(product_id, no, expiry) {
  no = str(no, 60).toUpperCase() || '-'; expiry = expiry || null;
  if (expiry && !isDate(expiry)) bad('Enter a valid expiry date');
  const b = one('SELECT * FROM batches WHERE product_id=? AND batch_no=?', product_id, no);
  if (!b) return insert('batches', { product_id, batch_no: no, expiry });
  if (expiry && b.expiry && b.expiry !== expiry) bad(`Batch ${no} is already saved with expiry ${b.expiry}. Check the packet.`);
  if (expiry && !b.expiry) update('batches', b.id, { expiry });
  return b.id;
}
// Stock may never go below zero on any date, so the stock register is always explainable.
function checkStock(pairs) {
  for (const key of new Set(pairs)) {
    const [shop, batch] = key.split(':').map(Number);
    let bal = 0;
    for (const m of q('SELECT date, SUM(qty) s FROM moves WHERE shop_id=? AND batch_id=? GROUP BY date ORDER BY date', shop, batch)) {
      bal += m.s;
      if (bal < -1e-6) { const b = batchInfo(batch); bad(`Not enough stock of ${b.name} (batch ${b.batch_no}) in ${shopOf(shop).name} on ${m.date.split('-').reverse().join('-')}: short by ${num(-bal)} ${b.unit}.`); }
    }
  }
}
const touched = (t, id) => q('SELECT DISTINCT shop_id, batch_id FROM moves WHERE ref_type=? AND ref_id=?', t, id).map(m => `${m.shop_id}:${m.batch_id}`);

export function adjust(b) {
  const shop = shopOf(b.shop_id), p = one('SELECT * FROM products WHERE id=?', int(b.product_id)) || bad('Choose a product');
  const qty = num(b.qty); if (!qty) bad('Enter the quantity');
  const type = ['opening', 'damage', 'correction'].includes(b.type) ? b.type : bad('Choose the reason');
  if (type === 'opening' && qty < 0) bad('Opening stock must be more than zero');
  return tx(() => {
    const batch_id = b.batch_id ? batchInfo(b.batch_id).id : getBatch(p.id, b.batch_no, b.expiry);
    insert('moves', { shop_id: shop.id, batch_id, date: checkDate(b.date), qty: type === 'damage' ? -Math.abs(qty) : qty, type, ref_type: 'adjust', note: str(b.note) });
    checkStock([`${shop.id}:${batch_id}`]);
    return { ok: true };
  });
}

// ---------- masters ----------
export function saveShop(b) {
  const old = shopOf(b.id), o = {};
  for (const k of ['name', 'prefix', 'gstin', 'address', 'block', 'district', 'pin', 'phone', 'email', 'pest_licence', 'other_licence', 'bank_name', 'bank_ac', 'bank_ifsc', 'start_fy']) o[k] = str(b[k] ?? old[k]);
  o.gstin = o.gstin.toUpperCase(); o.prefix = o.prefix.toUpperCase(); o.bank_ifsc = o.bank_ifsc.toUpperCase();
  if (!o.name) bad('Enter the shop name');
  if (!/^[A-Z0-9]{1,4}$/.test(o.prefix)) bad('Bill prefix must be 1 to 4 letters or numbers');
  if (one('SELECT 1 FROM shops WHERE prefix=? AND id<>?', o.prefix, old.id)) bad('Both shops cannot use the same bill prefix');
  if (o.gstin && !gstinOk(o.gstin)) bad('This GSTIN is not valid. Check each letter and number.');
  o.start_n = Math.max(1, int(b.start_n ?? old.start_n)); o.start_s = Math.max(1, int(b.start_s ?? old.start_s));
  o.start_fy = fyOf(today());
  update('shops', old.id, o); return { id: old.id };
}
export function saveProduct(b) {
  const o = { name: str(b.name), category: str(b.category), manufacturer: str(b.manufacturer), hsn: str(b.hsn, 8), unit: str(b.unit, 20) || 'pcs', gst: Number(b.gst), mrp: int(b.mrp), sale_price: int(b.sale_price), purchase_price: int(b.purchase_price), low_stock: num(b.low_stock), active: b.active === 0 ? 0 : 1 };
  if (!o.name) bad('Enter the product name');
  if (b.gst === '' || b.gst == null || !(o.gst >= 0 && o.gst <= 40)) bad('Choose the GST rate (it is on your supplier bill)');
  if (o.hsn && !/^\d{4,8}$/.test(o.hsn)) bad('HSN must be 4 to 8 digits');
  if (o.mrp < 0 || o.sale_price < 0 || o.purchase_price < 0) bad('Price cannot be negative');
  if (o.mrp && o.sale_price > o.mrp) bad('Scheme price cannot be more than the MRP');
  if (one('SELECT 1 FROM products WHERE lower(name)=lower(?) AND id<>?', o.name, int(b.id))) bad('A product with this name already exists');
  if (b.id) { const was = one('SELECT mrp FROM products WHERE id=?', int(b.id)); if (was?.mrp && o.mrp && was.mrp !== o.mrp) run('UPDATE batches SET mrp=? WHERE product_id=? AND mrp=?', o.mrp, int(b.id), was.mrp); update('products', int(b.id), o); return { id: int(b.id) }; }
  return { id: insert('products', o) };
}
export function saveParty(b, type) {
  const o = { type: type || (['supplier', 'customer', 'farmer'].includes(b.type) ? b.type : 'customer') };
  for (const k of ['name', 'father', 'mobile', 'dbt_reg', 'village', 'panchayat', 'block', 'district', 'address', 'gstin']) o[k] = str(b[k]);
  o.gstin = o.gstin.toUpperCase();
  if (!o.name) bad('Enter the name');
  if (o.gstin && !gstinOk(o.gstin)) bad('This GSTIN is not valid. Check each letter and number.');
  if (o.mobile && !/^\d{10}$/.test(o.mobile)) bad('Mobile number must be 10 digits');
  o.state = o.gstin ? o.gstin.slice(0, 2) : (str(b.state, 2) || '10');
  if (o.dbt_reg) { const d = one('SELECT name FROM parties WHERE dbt_reg=? AND id<>?', o.dbt_reg, int(b.id)); if (d) bad(`DBT registration ${o.dbt_reg} already belongs to ${d.name}. Pick that farmer from the list.`); }
  if (b.id && one('SELECT 1 FROM parties WHERE id=?', int(b.id))) { update('parties', int(b.id), o); return { id: int(b.id), ...o }; }
  return { id: insert('parties', o), ...o };
}
export function saveScheme(b) {
  const s = one('SELECT * FROM schemes WHERE id=?', int(b.id)) || bad('Not found');
  const o = { cost: int(b.cost), subsidy: int(b.subsidy), per_acre: int(b.per_acre), max_trees: int(b.max_trees), active: b.active ? 1 : 0 };
  if (o.cost <= 0 || o.subsidy < 0 || o.subsidy > o.cost) bad('Subsidy must be between 0 and the full rate');
  update('schemes', s.id, o); return { id: s.id };
}
const chemRule = () => { const c = { ...CHEM }; for (const k in c) { const r = one('SELECT v FROM settings WHERE k=?', k); if (r) c[k] = Number(r.v); } return c; };
const setting = (k, v) => run('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, JSON.stringify(v));
const readSetting = (k, d) => { const r = one('SELECT v FROM settings WHERE k=?', k); return r ? JSON.parse(r.v) : d; };
const seasons = () => ({ seasons: readSetting('seasons', SEASONS), closed: readSetting('closed', []) });
export function saveSeason(b) {
  const S = seasons(), name = str(b.name, 30), has = S.seasons.find(s => s.name.toLowerCase() === name.toLowerCase());
  if (b.action === 'add') {
    const a = int(b.a), e = int(b.b);
    if (!name) bad('Enter the season name'); if (name.includes('|')) bad('Do not use | in the name'); if (has) bad('This season is already in the list');
    if (!(a >= 1 && a <= 12 && e >= 1 && e <= 12)) bad('Choose the months');
    setting('seasons', [...S.seasons, { name, a, b: e }]); return { ok: true };
  }
  if (!has) bad('Season not found');
  if (b.action === 'remove') {
    if (one('SELECT 1 FROM invoices WHERE season=?', has.name)) bad('Bills were made in this season, so it cannot be removed. Close it instead.');
    if (S.seasons.length === 1) bad('Keep at least one season');
    setting('seasons', S.seasons.filter(s => s !== has)); setting('closed', S.closed.filter(k => !k.startsWith(has.name + '|'))); return { ok: true };
  }
  if (!['close', 'open'].includes(b.action) || !/^20\d\d-\d\d$/.test(b.fy)) bad('Not valid');
  const k = closedKey(has.name, b.fy), rest = S.closed.filter(x => x !== k);
  setting('closed', b.action === 'close' ? [...rest, k] : rest); return { ok: true };
}
export function saveChemRule(b) {
  const o = { chem_pct: num(b.chem_pct), chem_acre: int(b.chem_acre), chem_max: num(b.chem_max) };
  if (!(o.chem_pct > 0 && o.chem_pct <= 100)) bad('Subsidy % must be between 1 and 100');
  if (o.chem_acre <= 0 || o.chem_max <= 0) bad('Enter the amount per acre and the acre limit');
  tx(() => { for (const k in o) run('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, String(o[k])); });
  return { ok: true };
}

// ---------- invoices ----------
export function getInvoice(id) {
  const i = one('SELECT * FROM invoices WHERE id=?', int(id)) || bad('Bill not found');
  i.party = JSON.parse(i.party);
  i.items = q('SELECT x.*, b.batch_no, b.expiry, p.manufacturer, p.name product_name FROM invoice_items x LEFT JOIN batches b ON b.id=x.batch_id LEFT JOIN products p ON p.id=x.product_id WHERE invoice_id=? ORDER BY x.id', i.id);
  i.payments = q('SELECT * FROM payments WHERE invoice_id=? ORDER BY date,id', i.id);
  i.paid = i.payments.reduce((a, p) => a + p.amount, 0);
  i.files = q("SELECT id,kind,name,mime FROM files WHERE owner_type='invoice' AND owner_id=?", i.id);
  i.shop = shopOf(i.shop_id);
  return i;
}
const RATE_FY = '2026-27';
const APPROVED = ['ultima', 'suraj shree', 'krishi vik', 'innovac'];

export function saveInvoice(b) { return tx(() => _saveInvoice(b)); }
function _saveInvoice(b) {
  const old = b.id ? getInvoice(b.id) : null;
  if (old) {
    if (old.status !== 'active') bad('This bill is cancelled and cannot be changed');
    if (old.kind === 'transfer') bad('Cancel this transfer and make a new one');
    if (['approved', 'paid'].includes(old.portal)) bad('This bill is already approved on the portal, so it is locked');
  }
  const kind = old ? old.kind : b.kind; if (!['normal', 'trap', 'chemical', 'spray', 'transfer'].includes(kind)) bad('Unknown bill type');
  const shop = shopOf(old ? old.shop_id : b.shop_id), date = checkDate(b.date), fy = fyOf(date);
  const S = seasons(), season = S.seasons.some(s => s.name === b.season) || (old && old.season === b.season) ? b.season : bad('Choose the season');
  if (kind !== 'transfer' && !(old && old.season === season) && S.closed.includes(closedKey(season, fy))) bad(`${season} ${fy} is closed. Open it in Settings, or choose another season.`);
  if (old && old.fy !== fy) bad('The bill date must stay in the same financial year');
  const subsidy = ['trap', 'chemical', 'spray'].includes(kind), warn = [];
  const pin = b.party || {};
  if (subsidy && !shop.gstin) warn.push('Shop GSTIN is not filled in Settings. The portal needs a GST bill.');

  const appId = int(old ? old.application_id : b.application_id), app = !appId ? null : one('SELECT * FROM applications WHERE id=?', appId) || bad('This farmer is no longer in the portal list');
  if (app) {
    if (app.outside && !old) bad(`${app.name} is marked as already billed`);
    if (app.shop_id !== shop.id) bad(`This application belongs to ${shopOf(app.shop_id).name}`);
    if (!(app.kind === 'spray' ? ['spray'] : ['trap', 'chemical']).includes(kind)) bad('This bill type does not match the portal application');
    if (str(pin.dbt_reg) !== app.dbt_reg) bad(`This application is for DBT registration ${app.dbt_reg} (${app.name})`);
    if (str(b.application_no) !== app.application_no) bad(`The application number must be ${app.application_no}`);
    const d = one("SELECT number FROM invoices WHERE application_id=? AND status='active' AND id<>?", app.id, old?.id || 0); if (d) bad(`Bill ${d.number} is already made for this application`);
    if (app.fy !== fy) warn.push(`This application is from ${app.fy}, but the bill date is in ${fy}. Check the bill date.`);
  }
  if (subsidy && kind !== 'chemical' && fy !== RATE_FY) warn.push(`The saved subsidy rates are for ${RATE_FY}. Check that they are right for a ${fy} bill.`);

  let party;
  if (kind === 'transfer') party = { id: null, ...pin };
  else if (!str(pin.name) && kind === 'normal') party = { id: null, name: 'Cash Customer', state: '10', gstin: '' };
  else if (kind === 'normal' && !pin.id && !str(pin.mobile) && !str(pin.gstin)) party = { id: null, name: str(pin.name), village: str(pin.village), state: '10', gstin: '' };
  else {
    const prev = pin.id ? one('SELECT * FROM parties WHERE id=?', int(pin.id)) : null;
    party = saveParty({ ...prev, ...pin }, subsidy ? 'farmer' : prev?.type || 'customer');
  }
  const inter = party.state && party.state !== '10' ? 1 : 0, lines = [];

  const stockLine = (l, role) => {
    const bt = batchInfo(l.batch_id), qty = num(l.qty);
    if (qty <= 0) bad(`Enter the quantity for ${bt.name}`);
    if (bt.expiry && bt.expiry < date) bad(`${bt.name} batch ${bt.batch_no} expired on ${bt.expiry.split('-').reverse().join('-')}. It cannot be sold.`);
    return { role, product_id: bt.product_id, batch_id: bt.id, scheme_id: null, description: bt.name, hsn: bt.hsn, unit: bt.unit, qty, rate: 0, disc: 0, gst: bt.gst, taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0, subsidy: 0, bt };
  };
  if (kind === 'normal' || kind === 'transfer') for (const l of b.items || []) {
    const x = stockLine(l, 'item'); x.rate = int(l.rate); x.disc = int(l.disc);
    if (x.rate <= 0) bad(`Enter the price for ${x.description}`);
    Object.assign(x, calcLine({ ...x, inter, mode: kind === 'transfer' ? 'excl' : 'incl' }));
    if (x.disc < 0 || x.total < 0) bad(`Discount is more than the price for ${x.description}`);
    if (!x.hsn) warn.push(`${x.description} has no HSN code.`);
    lines.push(x);
  }
  const farmerWhere = `i.status='active' AND i.fy=? AND i.id<>? AND i.party_id=?`;
  if (kind === 'trap') {
    const acres = num(b.acres), max = b.tal ? 10 : 5;
    if (acres <= 0) bad('Enter the land area in acres');
    if (app && acres > app.approved) bad(`The portal approved only ${app.approved} acres for this farmer`);
    if (acres > max) { if (app) warn.push(`${acres} acres is more than the ${max} acre limit in the 2026-27 guideline, though the portal list shows ${app.approved} acres approved. Check before billing.`); else bad(`Subsidy is allowed for at most ${max} acres in one season`); }
    const sets = {};
    for (const l of b.items || []) {
      const s = one("SELECT * FROM schemes WHERE id=? AND kind='trap'", int(l.scheme_id)) || bad('Choose the trap type from the subsidy list');
      const x = stockLine(l, 'item');
      if (!Number.isInteger(x.qty)) bad('Trap sets must be a whole number');
      Object.assign(x, { scheme_id: s.id, description: `${s.name_hi}`, unit: 'set', rate: s.cost, subsidy: Math.round(s.subsidy * x.qty) });
      Object.assign(x, calcLine({ ...x, inter: 0 }));
      sets[s.id] = (sets[s.id] || 0) + x.qty;
      const lim = Math.floor(acres * s.per_acre + 1e-9);
      if (sets[s.id] > lim) bad(`${s.name}: only ${lim} sets are allowed for ${acres} acres (${s.per_acre} per acre)`);
      if (!x.hsn) bad(`Fill the HSN code of ${x.bt.name} in Products first`);
      if (!APPROVED.some(a => x.bt.manufacturer.toLowerCase().includes(a))) warn.push(`${x.bt.name}: manufacturer "${x.bt.manufacturer || 'not filled'}" is not one of the 4 approved for 2026-27 (Ultima Search, Suraj Shree Chemicals, Krishi Vikash Sahkari Samiti, Innovac Bioscience).`);
      lines.push(x);
    }
    for (const id of Object.keys(sets)) {
      const prev = one(`SELECT SUM(acres) a, group_concat(number,', ') n FROM invoices i WHERE ${farmerWhere} AND i.season=? AND EXISTS(SELECT 1 FROM invoice_items x WHERE x.invoice_id=i.id AND x.scheme_id=?)`, fy, old?.id || 0, party.id, season, Number(id));
      if (prev.a && prev.a + acres > Math.max(max, app?.approved || 0)) bad(`This farmer already has ${prev.a} acres this season for the same trap (bill ${prev.n}). The limit is ${max} acres.`);
    }
  }
  if (kind === 'chemical') {
    const acres = num(b.acres), c = chemRule();
    if (acres <= 0) bad('Enter the land area in acres');
    if (app && acres > app.approved) bad(`The portal approved only ${app.approved} acres for this farmer`);
    if (acres > c.chem_max) bad(`Chemical subsidy is allowed for at most ${c.chem_max} acres`);
    for (const l of b.items || []) {
      const x = stockLine(l, 'item'); x.rate = int(l.rate); x.disc = int(l.disc);
      if (x.bt.category === 'Trap') bad(`${x.description} is a trap. Use a trap bill for it.`);
      if (x.rate <= 0) bad(`Enter the price for ${x.description}`);
      Object.assign(x, calcLine({ ...x, inter: 0 }));
      if (x.disc < 0 || x.total < 0) bad(`Discount is more than the price for ${x.description}`);
      if (!x.hsn) warn.push(`${x.description} has no HSN code.`);
      lines.push(x);
    }
    chemSubsidy(lines, acres, c);
    const prev = one(`SELECT SUM(acres) a, group_concat(number,', ') n FROM invoices i WHERE ${farmerWhere} AND i.season=? AND i.kind='chemical'`, fy, old?.id || 0, party.id, season);
    if (prev.a && prev.a + acres > c.chem_max) warn.push(`This farmer already has a chemical bill for ${prev.a} acres this season (bill ${prev.n}). Together it is more than ${c.chem_max} acres.`);
  }
  if (kind === 'spray') {
    const gst = Number(one("SELECT v FROM settings WHERE k='spray_gst'")?.v || 0), seen = new Set();
    for (const l of b.sprays || []) {
      const s = one("SELECT * FROM schemes WHERE id=? AND kind='spray'", int(l.scheme_id)) || bad('Choose the fruit and spray');
      const trees = num(l.trees);
      if (!Number.isInteger(trees) || trees <= 0) bad(`Enter the number of trees for ${s.name}`);
      if (app) { const want = `${app.fruit} - ${app.round === 2 ? 'second' : 'first'}`; if (!s.name.startsWith(want)) bad(`This application is for ${want} spray only`); if (trees > app.approved) bad(`The portal approved only ${app.approved} trees for this farmer`); }
      if (seen.has(s.id)) bad(`${s.name} is added twice`); seen.add(s.id);
      const prev = one(`SELECT SUM(x.qty) t, group_concat(i.number,', ') n FROM invoices i JOIN invoice_items x ON x.invoice_id=i.id WHERE ${farmerWhere} AND x.scheme_id=?`, fy, old?.id || 0, party.id, s.id);
      if ((prev.t || 0) + trees > s.max_trees) bad(`${s.name}: the limit is ${s.max_trees} trees per farmer${prev.t ? `, and ${prev.t} are already billed (bill ${prev.n})` : ''}.`);
      const x = { role: 'service', product_id: null, batch_id: null, scheme_id: s.id, description: s.name_hi, hsn: '998611', unit: 'tree', qty: trees, rate: s.cost, disc: 0, gst, subsidy: s.subsidy * trees };
      lines.push(Object.assign(x, calcLine({ ...x, inter: 0 })));
    }
    if (!lines.length) bad('Add at least one spray');
    for (const l of b.materials || []) lines.push(stockLine(l, 'material'));
    if (!(b.materials || []).length) warn.push('No chemical is added, so stock will not reduce.');
  }
  if (!lines.length) bad('Add at least one item');
  if (kind === 'normal' || kind === 'chemical') for (const x of lines) if (x.bt.pack_mrp && x.rate > x.bt.pack_mrp) warn.push(`${x.description}: price Rs ${x.rate / 100} is more than the MRP Rs ${x.bt.pack_mrp / 100}.`);
  if (subsidy) {
    if (!party.dbt_reg) bad('Enter the farmer DBT registration number');
    if (!/^\d{13}$/.test(party.dbt_reg)) warn.push('DBT registration number is usually 13 digits. Please check it.');
    for (const [k, n] of [['father', "father / husband's name"], ['mobile', 'mobile number'], ['village', 'village'], ['panchayat', 'panchayat'], ['block', 'block'], ['district', 'district']]) if (!party[k]) warn.push(`Farmer ${n} is empty.`);
    if (!str(b.application_no)) warn.push('Application number is empty.');
    else { const d = one("SELECT number FROM invoices WHERE application_no=? AND status='active' AND id<>?", str(b.application_no), old?.id || 0); if (d && !app) warn.push(`Application number is already used on bill ${d.number}.`); }
  }
  const series = subsidy ? 'S' : 'N';
  if (!old) { const last = one('SELECT number,date FROM invoices WHERE shop_id=? AND series=? AND fy=? ORDER BY seq DESC LIMIT 1', shop.id, series, fy); if (last && last.date > date) warn.push(`Date is earlier than the last bill ${last.number} (${last.date.split('-').reverse().join('-')}).`); }
  if (old && old.portal === 'uploaded') warn.push('This bill was already uploaded. After saving, print it, sign it and upload it again.');
  if (warn.length && !b.force) throw new Warn([...new Set(warn)]);

  const t = sumLines(lines);
  const row = { date, season, party_id: party.id, party: JSON.stringify(party), inter, application_no: subsidy ? str(b.application_no) : '', acres: kind === 'trap' || kind === 'chemical' ? num(b.acres) : 0, tal: b.tal ? 1 : 0, taxable: t.taxable, cgst: t.cgst, sgst: t.sgst, igst: t.igst, round_off: t.round_off, total: t.total, subsidy: t.subsidy, payable: t.payable, note: str(b.note, 500) };
  let id; const pairs = [];
  if (old) {
    id = old.id; pairs.push(...touched('invoice', id)); log('invoice', id, 'edit', old);
    run("DELETE FROM moves WHERE ref_type='invoice' AND ref_id=?", id); run('DELETE FROM invoice_items WHERE invoice_id=?', id);
    update('invoices', id, { ...row, revised: old.revised + 1, printed_at: null, ...(subsidy ? { portal: 'pending', uploaded_on: null } : {}) });
    if (old.paid > t.payable) bad(`Customer has already paid ₹${old.paid / 100}, which is more than the new amount. Remove a payment first.`);
  } else {
    const m = one('SELECT MAX(seq) m FROM invoices WHERE shop_id=? AND series=? AND fy=?', shop.id, series, fy).m || 0;
    const seq = Math.max(m + 1, shop.start_fy === fy ? (series === 'S' ? shop.start_s : shop.start_n) : 1);
    const number = `${shop.prefix}${series === 'S' ? 'S' : ''}/${fy.slice(2)}/${String(seq).padStart(4, '0')}`;
    if (one('SELECT 1 FROM invoices WHERE number=?', number)) bad(`Bill number ${number} already exists. Change the bill prefix in Settings.`);
    id = insert('invoices', { ...row, shop_id: shop.id, kind, series, fy, seq, number, portal: subsidy ? 'pending' : '', application_id: app?.id || null, created_at: now() });
    const paid = int(b.paid);
    if (paid < 0 || paid > t.payable) bad('Amount paid cannot be more than the amount to pay');
    if (paid) insert('payments', { invoice_id: id, date, amount: paid, mode: str(b.pay_mode, 20) || 'Cash' });
  }
  for (const { bt, ...l } of lines) {
    insert('invoice_items', { invoice_id: id, ...l });
    if (l.batch_id) { insert('moves', { shop_id: shop.id, batch_id: l.batch_id, date, qty: -l.qty, type: l.role === 'material' ? 'spray use' : kind === 'transfer' ? 'transfer out' : 'sale', ref_type: 'invoice', ref_id: id }); pairs.push(`${shop.id}:${l.batch_id}`); }
  }
  checkStock(pairs);
  return { id };
}
export function cancelInvoice(id, reason) {
  return tx(() => {
    const i = getInvoice(id); if (i.status !== 'active') bad('Already cancelled');
    if (['approved', 'paid'].includes(i.portal)) bad('This bill is already approved on the portal, so it is locked');
    if (!str(reason)) bad('Write the reason for cancelling');
    log('invoice', i.id, 'cancel', i);
    run("DELETE FROM moves WHERE ref_type='invoice' AND ref_id=?", i.id);
    update('invoices', i.id, { status: 'cancelled', cancel_reason: str(reason) });
    const p = one("SELECT id FROM purchases WHERE transfer_invoice_id=? AND status<>'cancelled'", i.id);
    if (p) _cancelPurchase(p.id, true);
    return { ok: true };
  });
}
export function addPayment(b) {
  const i = getInvoice(b.invoice_id), amount = int(b.amount);
  if (i.status !== 'active') bad('This bill is cancelled');
  if (amount <= 0 || amount > i.payable - i.paid) bad(`Amount must be between 0 and ₹${(i.payable - i.paid) / 100}`);
  return { id: insert('payments', { invoice_id: i.id, date: checkDate(b.date), amount, mode: str(b.mode, 20) || 'Cash' }) };
}
export function removePayment(id) {
  const p = one('SELECT * FROM payments WHERE id=?', int(id)) || bad('Payment not found');
  return tx(() => { log('payment', p.id, 'remove', p); run('DELETE FROM payments WHERE id=?', p.id); return { ok: true }; });
}
export function setPortal(b) {
  const i = getInvoice(b.id); if (!i.portal) bad('This is not a subsidy bill'); if (i.status !== 'active') bad('This bill is cancelled');
  if (!['pending', 'uploaded', 'rejected', 'approved', 'paid'].includes(b.portal)) bad('Choose a status');
  const o = { portal: b.portal, portal_note: str(b.portal_note), subsidy_received: 0, subsidy_on: null };
  if (b.portal === 'pending') o.uploaded_on = null; else if (!i.uploaded_on) o.uploaded_on = today();
  if (b.portal === 'paid') { o.subsidy_received = int(b.subsidy_received); o.subsidy_on = checkDate(b.subsidy_on || today()); if (o.subsidy_received <= 0 || o.subsidy_received > i.subsidy) bad(`Subsidy received must be between 0 and ₹${i.subsidy / 100}`); }
  update('invoices', i.id, o); return { ok: true };
}

// ---------- purchases ----------
export function getPurchase(id) {
  const p = one('SELECT * FROM purchases WHERE id=?', int(id)) || bad('Purchase not found');
  p.supplier = JSON.parse(p.supplier);
  p.items = q('SELECT x.*, p.name, p.unit FROM purchase_items x JOIN products p ON p.id=x.product_id WHERE purchase_id=? ORDER BY x.id', p.id);
  p.files = q("SELECT id,kind,name,mime FROM files WHERE owner_type='purchase' AND owner_id=?", p.id);
  return p;
}
export function savePurchase(b) { return tx(() => _savePurchase(b)); }
function _savePurchase(b, transfer = null) {
  const old = b.id ? getPurchase(b.id) : null;
  if (old?.status === 'cancelled') bad('This purchase is cancelled');
  if (old?.transfer_invoice_id) bad('This came from a stock transfer. Cancel the transfer bill instead.');
  const shop = shopOf(b.shop_id), date = checkDate(b.date), status = b.status === 'ordered' ? 'ordered' : 'received';
  if (old?.status === 'received' && status === 'ordered') bad('Stock is already received for this purchase');
  const sup = transfer ? b.supplier : one("SELECT * FROM parties WHERE id=? AND type='supplier'", int(b.supplier_id)) || bad('Choose a supplier');
  const bill_no = str(b.bill_no, 60);
  if (status === 'received' && !bill_no) bad('Enter the supplier bill number');
  if (!transfer && bill_no && status === 'received') { const d = one("SELECT date FROM purchases WHERE supplier_id=? AND lower(bill_no)=lower(?) AND status='received' AND id<>?", sup.id, bill_no, old?.id || 0); if (d && fyOf(d.date) === fyOf(date)) bad(`Bill ${bill_no} from ${sup.name} is already entered`); }
  const inter = sup.state && sup.state !== '10' ? 1 : 0;
  const items = (b.items || []).map(l => {
    const p = one('SELECT * FROM products WHERE id=?', int(l.product_id)) || bad('Choose a product on every row');
    const x = { product_id: p.id, batch_no: str(l.batch_no, 60).toUpperCase(), expiry: l.expiry || null, qty: num(l.qty), free: num(l.free), rate: int(l.rate), disc: int(l.disc), gst: Number(l.gst ?? p.gst), mrp: int(l.mrp), sale_price: int(l.sale_price) };
    if (x.mrp < 0 || x.sale_price < 0) bad(`Check the MRP and scheme price for ${p.name}`);
    if (x.mrp && x.sale_price > x.mrp) bad(`${p.name}: scheme price cannot be more than the MRP`);
    if (x.qty <= 0 || x.free < 0) bad(`Enter the quantity for ${p.name}`);
    if (x.rate < 0 || x.disc < 0 || !(x.gst >= 0 && x.gst <= 40)) bad(`Check the rate and GST for ${p.name}`);
    if (status === 'received' && !x.rate) bad(`Enter the rate for ${p.name}`);
    Object.assign(x, calcLine({ ...x, inter, mode: 'excl' })); if (x.taxable < 0) bad(`Discount is too large for ${p.name}`);
    return x;
  });
  if (!items.length) bad('Add at least one product');
  const t = sumLines(items);
  const row = { shop_id: shop.id, supplier_id: sup.id || null, supplier: JSON.stringify(sup), status, bill_no, date, inter, taxable: t.taxable, cgst: t.cgst, sgst: t.sgst, igst: t.igst, round_off: t.round_off, total: t.total, note: str(b.note, 500) };
  const pairs = []; let id;
  if (old) { id = old.id; log('purchase', id, 'edit', old); pairs.push(...touched('purchase', id)); run("DELETE FROM moves WHERE ref_type='purchase' AND ref_id=?", id); run('DELETE FROM purchase_items WHERE purchase_id=?', id); update('purchases', id, row); }
  else id = insert('purchases', { ...row, transfer_invoice_id: transfer, created_at: now() });
  for (const x of items) {
    insert('purchase_items', { purchase_id: id, ...x });
    if (status !== 'received') continue;
    const batch_id = getBatch(x.product_id, x.batch_no, x.expiry);
    insert('moves', { shop_id: shop.id, batch_id, date, qty: num(x.qty + x.free), type: transfer ? 'transfer in' : 'purchase', ref_type: 'purchase', ref_id: id });
    pairs.push(`${shop.id}:${batch_id}`);
    if (transfer) continue;
    update('products', x.product_id, { purchase_price: x.rate });
    // Changing an old bill must not bring back its old prices, so only prices that were changed are used.
    const was = old?.status === 'received' ? old.items.find(y => y.product_id === x.product_id && (y.batch_no || '') === x.batch_no) : null;
    if (x.mrp && x.mrp !== was?.mrp) { update('batches', batch_id, { mrp: x.mrp }); update('products', x.product_id, { mrp: x.mrp }); }
    if (x.sale_price && x.sale_price !== was?.sale_price) update('products', x.product_id, { sale_price: x.sale_price });
  }
  checkStock(pairs);
  return { id };
}
function _cancelPurchase(id, viaTransfer) {
  const p = getPurchase(id); if (p.status === 'cancelled') bad('Already cancelled');
  if (p.transfer_invoice_id && !viaTransfer) bad('This came from a stock transfer. Cancel the transfer bill instead.');
  log('purchase', p.id, 'cancel', p); const pairs = touched('purchase', p.id);
  run("DELETE FROM moves WHERE ref_type='purchase' AND ref_id=?", p.id); update('purchases', p.id, { status: 'cancelled' });
  checkStock(pairs); return { ok: true };
}
export const cancelPurchase = id => tx(() => _cancelPurchase(id, false));

// The two shops have different GSTINs, so moving goods is a taxable supply: a GST bill from one, a purchase in the other.
export function transfer(b) {
  return tx(() => {
    const from = shopOf(b.from), to = shopOf(b.to); if (from.id === to.id) bad('Choose two different shops');
    if (!from.gstin || !to.gstin) bad('Fill the GSTIN of both shops in Settings first. A transfer needs a GST bill.');
    const party = { name: to.name, gstin: to.gstin, state: to.gstin.slice(0, 2), address: to.address, block: to.block, district: to.district, mobile: to.phone };
    const { id } = _saveInvoice({ kind: 'transfer', shop_id: from.id, date: b.date, season: b.season, party, items: b.items, note: 'Stock transfer between own shops', force: true });
    const inv = getInvoice(id);
    _savePurchase({ shop_id: to.id, status: 'received', bill_no: inv.number, date: b.date, note: 'Stock transfer', supplier: { id: null, name: from.name, gstin: from.gstin, state: from.gstin.slice(0, 2) }, items: inv.items.map(l => ({ product_id: l.product_id, batch_no: l.batch_no, expiry: l.expiry, qty: l.qty, rate: l.rate, gst: l.gst })) }, id);
    return { id };
  });
}

// ---------- one bill for every farmer in the portal list ----------
// dry: work everything out with the real rules, then undo it, so the preview is exactly what will be saved.
export function autoBills(o) {
  const want = new Set((o.ids || []).map(int)), date = checkDate(o.date), rows = listApplications({}).filter(a => want.has(a.id) && !a.invoice_id && !a.outside);
  if (!rows.length) bad('No farmer is waiting for a bill');
  const S = seasons(), season = seasonOf(date, S.seasons, S.closed) || bad('No season is open on this date. Open or add one in Settings.');
  const out = { made: [], left: [], warnings: {}, total: 0, subsidy: 0, payable: 0 }, UNDO = {};
  if (!o.dry) backup('-before-bills');
  try {
    tx(() => {
      for (const a of rows) {
        run('SAVEPOINT one_bill');
        try {
          const kind = a.kind === 'spray' ? 'spray' : o.kind, b = { kind, shop_id: a.shop_id, date, season, application_id: a.id, application_no: a.application_no, items: [], sprays: [], materials: [],
            party: { id: one('SELECT id FROM parties WHERE dbt_reg=?', a.dbt_reg)?.id, ...Object.fromEntries(['name', 'father', 'mobile', 'dbt_reg', 'village', 'panchayat', 'block', 'district'].map(k => [k, a[k]])) } };
          if (kind === 'spray') {
            b.sprays = [{ scheme_id: one("SELECT id FROM schemes WHERE kind='spray' AND name LIKE ?", `${a.fruit} - ${a.round === 2 ? 'second' : 'first'}%`)?.id, trees: a.approved }];
            b.materials = (o.items || []).map(x => ({ batch_id: x.batch_id, qty: num(x.by === 'farmer' ? x.qty : x.qty * a.approved) }));
          } else {
            b.acres = Math.min(a.approved, num(o.max_acres) || a.approved);
            b.items = (o.items || []).map(x => {
              if (kind === 'trap') { const s = one("SELECT per_acre FROM schemes WHERE id=? AND kind='trap'", int(x.scheme_id)) || bad('Choose the trap type'); return { batch_id: x.batch_id, scheme_id: x.scheme_id, qty: x.by === 'farmer' ? num(x.qty) : Math.floor(b.acres * (num(x.qty) || s.per_acre) + 1e-6) }; }
              return { batch_id: x.batch_id, rate: x.rate, qty: x.by === 'farmer' ? num(x.qty) : Math.ceil(b.acres * num(x.qty) - 1e-6) };
            });
          }
          let id; try { id = _saveInvoice(b).id; } catch (e) { if (!(e instanceof Warn)) throw e; run('ROLLBACK TO one_bill'); for (const w of e.list) (out.warnings[w] ??= []).push(a.name); id = _saveInvoice({ ...b, force: true }).id; }
          const i = one('SELECT * FROM invoices WHERE id=?', id);
          if (o.paid && i.payable) insert('payments', { invoice_id: id, date, amount: i.payable, mode: 'Cash' });
          out.made.push({ id, number: i.number, name: a.name }); for (const k of ['total', 'subsidy', 'payable']) out[k] += i[k];
          run('RELEASE one_bill');
        } catch (e) { if (!(e instanceof Bad)) throw e; run('ROLLBACK TO one_bill'); run('RELEASE one_bill'); out.left.push({ name: a.name, why: e.message }); }
      }
      if (o.dry) throw UNDO;
    });
  } catch (e) { if (e !== UNDO) throw e; }
  return out;
}

// ---------- farmer lists from the portal ----------
// The PDF spells some letters badly, so match on a word that only one shop's name has.
const guessShop = company => { const S = q('SELECT id,name FROM shops').map(s => ({ id: s.id, w: s.name.split(/\s+/).filter(w => w.length > 3) })), hit = S.filter(s => s.w.some(w => company.includes(w) && !S.some(t => t !== s && t.w.includes(w)))); return hit.length === 1 ? hit[0].id : 0; };
const FIELDS = ['dbt_reg', 'name', 'father', 'mobile', 'district', 'block', 'panchayat', 'village', 'apply_date', 'applied', 'approved'];
export async function importPortal(buf, o) {
  let r; try { r = await readPortalPdf(buf); } catch { bad('This PDF could not be read. Open the list on the portal and save it as PDF again.'); }
  if (!r.kind) bad('No farmers were found. Use the PDF of the farmer list saved from the portal, not a scan or photo.');
  const key = 'portal:' + r.company.replace(/[^\p{L}\p{M}\d]/gu, '').slice(0, 14), known = Number(one('SELECT v FROM settings WHERE k=?', key)?.v || 0) || guessShop(r.company);
  const find = x => one('SELECT a.*, (SELECT number FROM invoices i WHERE i.application_id=a.id AND i.status=\'active\') bill FROM applications a WHERE kind=? AND application_no=? AND fruit=? AND round=?', r.kind, x.application_no, x.fruit, r.round);
  const seen = new Set();
  for (const x of r.rows) {
    const id = x.application_no + x.fruit, e = find(x);
    x.state = x.missing.length || !/^20\d\d-\d\d$/.test(r.fy) ? 'problem' : seen.has(id) ? 'repeat' : !e ? 'new' : FIELDS.every(k => String(e[k]) === String(x[k])) ? 'same' : e.bill ? 'billed' : 'changed'; seen.add(id);
  }
  const n = s => r.rows.filter(x => x.state === s).length;
  const out = { ...r, shop_id: known, counts: { new: n('new'), changed: n('changed'), same: n('same') + n('repeat'), billed: n('billed'), problem: n('problem') } };
  if (!o.save) return out;
  const shop = shopOf(o.shop_id);
  tx(() => {
    run('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', key, String(shop.id));
    for (const x of r.rows) {
      const f = Object.fromEntries(FIELDS.map(k => [k, x[k]]));
      if (x.state === 'new') insert('applications', { shop_id: shop.id, kind: r.kind, fy: r.fy, round: r.round, fruit: x.fruit, application_no: x.application_no, ...f, source: str(o.name, 200), created_at: now() });
      else if (x.state === 'changed') update('applications', find(x).id, f);
    }
  });
  return { ...out, shop_id: shop.id };
}
export const listApplications = o => q(`SELECT a.*, s.name shop_name, i.id invoice_id, i.number, i.portal, i.printed_at FROM applications a JOIN shops s ON s.id=a.shop_id LEFT JOIN invoices i ON i.application_id=a.id AND i.status='active' WHERE (?1=0 OR a.shop_id=?1) AND (?2=0 OR a.id=?2) ORDER BY a.fy DESC, a.apply_date, a.id`, Number(o.shop) || 0, Number(o.id) || 0);
export function markOutside(b) {
  const v = b.outside ? 1 : 0;
  return tx(() => { let n = 0; for (const id of b.ids || []) n += Number(run("UPDATE applications SET outside=? WHERE id=? AND outside<>? AND NOT EXISTS(SELECT 1 FROM invoices i WHERE i.application_id=applications.id AND i.status='active')", v, int(id), v).changes); return { n }; });
}
// The paper copy is out. Changing a bill clears this, because the old paper is then wrong.
export function markPrinted(b) {
  const v = b.printed ? now() : null;
  return tx(() => { let n = 0; for (const id of b.ids || []) n += Number(run("UPDATE invoices SET printed_at=? WHERE id=? AND status='active' AND (printed_at IS NULL)=?", v, int(id), v ? 1 : 0).changes); return { n }; });
}
export function removeApplication(id) {
  if (one('SELECT 1 FROM invoices WHERE application_id=?', int(id))) bad('A bill was made for this farmer, so it cannot be removed');
  run('DELETE FROM applications WHERE id=?', int(id)); return { ok: true };
}

// ---------- reads ----------
export function boot() {
  const bal = q('SELECT batch_id, shop_id, ROUND(SUM(qty),3) s FROM moves GROUP BY 1,2'), m = {};
  for (const r of bal) (m[r.batch_id] ??= {})[r.shop_id] = r.s;
  return { today: today(), shops: q('SELECT * FROM shops ORDER BY id'), products: q('SELECT * FROM products ORDER BY name COLLATE NOCASE'), parties: q('SELECT * FROM parties ORDER BY name COLLATE NOCASE'), schemes: q('SELECT * FROM schemes ORDER BY id'), settings: { ...Object.fromEntries(q('SELECT * FROM settings').map(s => [s.k, s.v])), ...chemRule(), ...seasons() }, batches: q('SELECT * FROM batches ORDER BY expiry IS NULL, expiry').map(b => ({ ...b, q: m[b.id] || {} })) };
}
export function listInvoices({ shop, fy, season, kind, from, to }) {
  const w = ['1=1'], a = [];
  if (Number(shop)) { w.push('i.shop_id=?'); a.push(Number(shop)); }
  if (fy) { w.push('i.fy=?'); a.push(fy); } if (season) { w.push('i.season=?'); a.push(season); }
  if (kind === 'subsidy') w.push("i.kind IN('trap','chemical','spray')"); else if (kind) { w.push('i.kind=?'); a.push(kind); }
  if (from) { w.push('i.date>=?'); a.push(from); } if (to) { w.push('i.date<=?'); a.push(to); }
  return q(`SELECT i.*, s.name shop_name, s.gstin shop_gstin, (SELECT COALESCE(SUM(amount),0) FROM payments p WHERE p.invoice_id=i.id) paid, (SELECT group_concat(kind) FROM files f WHERE f.owner_type='invoice' AND f.owner_id=i.id) file_kinds FROM invoices i JOIN shops s ON s.id=i.shop_id WHERE ${w.join(' AND ')} ORDER BY i.date DESC, i.id DESC`, ...a).map(i => ({ ...i, party: JSON.parse(i.party) }));
}
export const listPurchases = shop => q(`SELECT p.*, s.name shop_name, (SELECT COUNT(*) FROM files f WHERE f.owner_type='purchase' AND f.owner_id=p.id) nfiles FROM purchases p JOIN shops s ON s.id=p.shop_id WHERE (?=0 OR p.shop_id=?) ORDER BY p.date DESC,p.id DESC`, Number(shop) || 0, Number(shop) || 0).map(p => ({ ...p, supplier: JSON.parse(p.supplier) }));
export function ledger({ shop, from, to, product }) {
  return q(`SELECT m.*, s.name shop_name, b.batch_no, b.expiry, b.product_id, p.name, p.unit, COALESCE(i.number, pu.bill_no, '') ref_no, i.party iparty, pu.supplier psup FROM moves m JOIN shops s ON s.id=m.shop_id JOIN batches b ON b.id=m.batch_id JOIN products p ON p.id=b.product_id LEFT JOIN invoices i ON m.ref_type='invoice' AND i.id=m.ref_id LEFT JOIN purchases pu ON m.ref_type='purchase' AND pu.id=m.ref_id WHERE (?1=0 OR m.shop_id=?1) AND m.date>=?2 AND m.date<=?3 AND (?4=0 OR p.id=?4) ORDER BY m.date, m.qty<0, m.id`, Number(shop) || 0, from || '0', to || '9', Number(product) || 0)
    .map(({ iparty, psup, ...m }) => ({ ...m, party: JSON.parse(iparty || psup || '{}').name || '' }));
}
