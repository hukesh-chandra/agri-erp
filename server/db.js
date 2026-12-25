import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const DATA = path.resolve(process.env.ERP_DATA || path.join(import.meta.dirname, '..', 'data'));
fs.mkdirSync(path.join(DATA, 'files'), { recursive: true });
fs.mkdirSync(path.join(DATA, 'backups'), { recursive: true });
export const db = new DatabaseSync(path.join(DATA, 'shop.db'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS shops(id INTEGER PRIMARY KEY, name TEXT NOT NULL, prefix TEXT NOT NULL UNIQUE, gstin TEXT DEFAULT '', address TEXT DEFAULT '', block TEXT DEFAULT '', district TEXT DEFAULT '', pin TEXT DEFAULT '', phone TEXT DEFAULT '', email TEXT DEFAULT '', pest_licence TEXT DEFAULT '', other_licence TEXT DEFAULT '', bank_name TEXT DEFAULT '', bank_ac TEXT DEFAULT '', bank_ifsc TEXT DEFAULT '', start_n INTEGER DEFAULT 1, start_s INTEGER DEFAULT 1, start_fy TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT DEFAULT '', manufacturer TEXT DEFAULT '', hsn TEXT DEFAULT '', unit TEXT DEFAULT 'pcs', gst REAL NOT NULL DEFAULT 0, sale_price INTEGER DEFAULT 0, purchase_price INTEGER DEFAULT 0, low_stock REAL DEFAULT 0, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS batches(id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id), batch_no TEXT NOT NULL, expiry TEXT, UNIQUE(product_id,batch_no));
CREATE TABLE IF NOT EXISTS moves(id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id), batch_id INTEGER NOT NULL REFERENCES batches(id), date TEXT NOT NULL, qty REAL NOT NULL, type TEXT NOT NULL, ref_type TEXT DEFAULT '', ref_id INTEGER, note TEXT DEFAULT '');
CREATE INDEX IF NOT EXISTS moves_b ON moves(batch_id,shop_id,date); CREATE INDEX IF NOT EXISTS moves_r ON moves(ref_type,ref_id);
CREATE TABLE IF NOT EXISTS parties(id INTEGER PRIMARY KEY, type TEXT NOT NULL, name TEXT NOT NULL, father TEXT DEFAULT '', mobile TEXT DEFAULT '', dbt_reg TEXT DEFAULT '', village TEXT DEFAULT '', panchayat TEXT DEFAULT '', block TEXT DEFAULT '', district TEXT DEFAULT '', address TEXT DEFAULT '', gstin TEXT DEFAULT '', state TEXT DEFAULT '10');
CREATE TABLE IF NOT EXISTS schemes(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, name_hi TEXT NOT NULL, cost INTEGER NOT NULL, subsidy INTEGER NOT NULL, per_acre INTEGER DEFAULT 0, max_trees INTEGER DEFAULT 0, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS invoices(id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id), kind TEXT NOT NULL, series TEXT NOT NULL, fy TEXT NOT NULL, seq INTEGER NOT NULL, number TEXT NOT NULL, date TEXT NOT NULL, season TEXT NOT NULL, party_id INTEGER REFERENCES parties(id), party TEXT NOT NULL, inter INTEGER DEFAULT 0, application_no TEXT DEFAULT '', acres REAL DEFAULT 0, tal INTEGER DEFAULT 0, taxable INTEGER, cgst INTEGER, sgst INTEGER, igst INTEGER, round_off INTEGER, total INTEGER, subsidy INTEGER, payable INTEGER, note TEXT DEFAULT '', status TEXT DEFAULT 'active', cancel_reason TEXT DEFAULT '', portal TEXT DEFAULT '', portal_note TEXT DEFAULT '', uploaded_on TEXT, subsidy_received INTEGER DEFAULT 0, subsidy_on TEXT, revised INTEGER DEFAULT 0, created_at TEXT, UNIQUE(shop_id,series,fy,seq));
CREATE TABLE IF NOT EXISTS invoice_items(id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL REFERENCES invoices(id), role TEXT NOT NULL, product_id INTEGER REFERENCES products(id), batch_id INTEGER REFERENCES batches(id), scheme_id INTEGER REFERENCES schemes(id), description TEXT, hsn TEXT, unit TEXT, qty REAL, rate INTEGER, disc INTEGER DEFAULT 0, gst REAL, taxable INTEGER, cgst INTEGER, sgst INTEGER, igst INTEGER, total INTEGER, subsidy INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS ii ON invoice_items(invoice_id);
CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL REFERENCES invoices(id), date TEXT NOT NULL, amount INTEGER NOT NULL, mode TEXT DEFAULT 'Cash');
CREATE TABLE IF NOT EXISTS purchases(id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id), supplier_id INTEGER REFERENCES parties(id), supplier TEXT NOT NULL, status TEXT NOT NULL, bill_no TEXT DEFAULT '', date TEXT NOT NULL, inter INTEGER DEFAULT 0, taxable INTEGER, cgst INTEGER, sgst INTEGER, igst INTEGER, round_off INTEGER, total INTEGER, note TEXT DEFAULT '', transfer_invoice_id INTEGER REFERENCES invoices(id), created_at TEXT);
CREATE TABLE IF NOT EXISTS purchase_items(id INTEGER PRIMARY KEY, purchase_id INTEGER NOT NULL REFERENCES purchases(id), product_id INTEGER NOT NULL REFERENCES products(id), batch_no TEXT DEFAULT '', expiry TEXT, qty REAL, free REAL DEFAULT 0, rate INTEGER, disc INTEGER DEFAULT 0, gst REAL, taxable INTEGER, cgst INTEGER, sgst INTEGER, igst INTEGER, total INTEGER);
CREATE TABLE IF NOT EXISTS files(id INTEGER PRIMARY KEY, owner_type TEXT NOT NULL, owner_id INTEGER NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, stored TEXT NOT NULL, mime TEXT NOT NULL, created_at TEXT);
CREATE TABLE IF NOT EXISTS revisions(id INTEGER PRIMARY KEY, owner_type TEXT, owner_id INTEGER, action TEXT, at TEXT, before TEXT);
CREATE TABLE IF NOT EXISTS applications(id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id), kind TEXT NOT NULL, fy TEXT NOT NULL, round INTEGER NOT NULL, fruit TEXT NOT NULL DEFAULT '', application_no TEXT NOT NULL, dbt_reg TEXT NOT NULL, name TEXT NOT NULL, father TEXT, mobile TEXT, district TEXT, block TEXT, panchayat TEXT, village TEXT, apply_date TEXT, applied REAL, approved REAL, source TEXT, created_at TEXT, UNIQUE(kind,application_no,fruit,round));
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT);
`);

if (!db.prepare('PRAGMA table_info(invoices)').all().some(c => c.name === 'application_id')) db.exec('ALTER TABLE invoices ADD COLUMN application_id INTEGER REFERENCES applications(id)');// outside = the bill was made before this app was used, so it must never be made here
if (!db.prepare('PRAGMA table_info(applications)').all().some(c => c.name === 'outside')) db.exec('ALTER TABLE applications ADD COLUMN outside INTEGER DEFAULT 0');

if (!db.prepare('PRAGMA table_info(invoices)').all().some(c => c.name === 'printed_at')) db.exec('ALTER TABLE invoices ADD COLUMN printed_at TEXT');
// mrp is what is printed on the pack, so each batch keeps its own; sale_price is the price for scheme bills. Both include GST.
for (const [t, c] of [['products', 'mrp'], ['batches', 'mrp'], ['purchase_items', 'mrp'], ['purchase_items', 'sale_price']]) if (!db.prepare(`PRAGMA table_info(${t})`).all().some(x => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} INTEGER DEFAULT 0`);

export const q = (sql, ...a) => db.prepare(sql).all(...a);
export const one = (sql, ...a) => db.prepare(sql).get(...a);
export const run = (sql, ...a) => db.prepare(sql).run(...a);
export const insert = (t, o) => { const k = Object.keys(o); return Number(run(`INSERT INTO ${t}(${k}) VALUES(${k.map(() => '?')})`, ...Object.values(o)).lastInsertRowid); };
export const update = (t, id, o) => { const k = Object.keys(o); run(`UPDATE ${t} SET ${k.map(x => x + '=?')} WHERE id=?`, ...Object.values(o), id); };
export function tx(fn) { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }
export const now = () => new Date().toLocaleString('sv-SE');
export const today = () => now().slice(0, 10);

if (!one('SELECT 1 FROM shops')) tx(() => {
  insert('shops', { name: 'Shop 1', prefix: 'A' }); insert('shops', { name: 'Shop 2', prefix: 'B' });
  insert('settings', { k: 'spray_gst', v: '0' });
  // Bihar Plant Protection guidelines FY 2026-27 (letters 568 of 17-08-2026 and 565 of 14-08-2026)
  const P = 'Pheromone trap set (1 trap + 3 lures)', PH = 'फेरोमोन ट्रैप सेट (1 ट्रैप + 3 ल्योर)';
  for (const [n, h, c, s, a] of [
    [`${P} - gram pod borer, brinjal shoot & fruit borer, paddy stem borer`, `${PH} - चना फली छेदक, बैगन तना एवं फल छेदक, धान तना छेदक`, 129, 96, 5],
    [`${P} - maize fall armyworm`, `${PH} - मक्का फॉल आर्मी वार्म`, 216, 162, 5],
    [`${P} - tobacco caterpillar, top borer`, `${PH} - तंबाकू की सुंडी एवं टॉप बोरर`, 144, 108, 5],
    [`${P} - tomato leaf miner`, `${PH} - टमाटर का लीफ माइनर`, 237, 177, 5],
    [`${P} - wheat stem borer, diamondback moth`, `${PH} - गेहूँ का तना छेदक, डायमंडबैक मॉथ`, 228, 171, 5],
    ['Sticky trap set (A4, yellow or blue) - all crops', 'स्टिकी ट्रैप सेट (ए-4, पीला अथवा नीला) - सभी फसल', 40, 30, 12],
    ['Fruit fly trap set for vegetables (1 trap + 1 lure)', 'सब्जी हेतु फ्रुट फ्लाई ट्रैप सेट (1 ट्रैप + 1 ल्योर)', 204, 153, 5],
    ['Fruit fly trap set for fruits (1 trap + 3 lures)', 'फल हेतु फ्रुट फ्लाई ट्रैप सेट (1 ट्रैप + 3 ल्योर)', 221, 165, 5],
  ]) insert('schemes', { kind: 'trap', name: n, name_hi: h, cost: c * 100, subsidy: s * 100, per_acre: a });
  for (const [n, h, r, rh, c, s, m] of [
    ['Mango', 'आम', 'first', 'प्रथम', 76, 57, 112], ['Mango', 'आम', 'second', 'द्वितीय', 96, 72, 112],
    ['Guava', 'अमरूद', 'first', 'प्रथम', 44, 33, 56], ['Guava', 'अमरूद', 'second', 'द्वितीय', 60, 45, 56],
    ['Litchi', 'लीची', 'first', 'प्रथम', 216, 162, 84], ['Litchi', 'लीची', 'second', 'द्वितीय', 152, 114, 84],
  ]) insert('schemes', { kind: 'spray', name: `${n} - ${r} spray (with pesticide)`, name_hi: `${h} - ${rh} छिड़काव (कीटनाशी सहित)`, cost: c * 100, subsidy: s * 100, max_trees: m });
});

export function backup(tag = '') {
  const dir = path.join(DATA, 'backups'), f = path.join(dir, `shop-${now().replace(/[: ]/g, '-')}${tag}.db`);
  if (!fs.existsSync(f)) db.prepare('VACUUM INTO ?').run(f);
  const all = fs.readdirSync(dir).filter(x => /^shop-.*\.db$/.test(x)).sort();
  for (const x of all.slice(0, -40)) fs.unlinkSync(path.join(dir, x));
  return f;
}
export function dailyBackup() {
  if (!fs.readdirSync(path.join(DATA, 'backups')).some(x => x.startsWith('shop-' + today()))) backup();
}
