import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as L from './logic.js';
import { DATA, one, run, insert, backup, dailyBackup, now } from './db.js';
import { seasonXlsx, gstXlsx, stockXlsx, gstData, stockData } from './excel.js';

const PORT = Number(process.env.ERP_PORT || 4780), PUB = path.join(import.meta.dirname, '..', 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const UP = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const GET = {
  '/api/boot': () => L.boot(), '/api/invoices': o => L.listInvoices(o), '/api/invoice': o => L.getInvoice(o.id),
  '/api/purchases': o => L.listPurchases(o.shop), '/api/purchase': o => L.getPurchase(o.id), '/api/ledger': o => L.ledger(o),
  '/api/applications': o => L.listApplications(o), '/api/gst': o => gstData(o), '/api/stock': o => stockData(o),
};
const POST = {
  '/api/shop': L.saveShop, '/api/product': L.saveProduct, '/api/party': b => L.saveParty(b), '/api/scheme': L.saveScheme, '/api/chem-rule': L.saveChemRule, '/api/season': L.saveSeason, '/api/adjust': L.adjust, '/api/transfer': L.transfer,
  '/api/invoice': L.saveInvoice, '/api/invoice/cancel': b => L.cancelInvoice(b.id, b.reason), '/api/payment': L.addPayment, '/api/payment/remove': b => L.removePayment(b.id), '/api/portal': L.setPortal,
  '/api/purchase': L.savePurchase, '/api/purchase/cancel': b => L.cancelPurchase(b.id),
  '/api/setting': b => { if (b.k !== 'spray_gst' || !(Number(b.v) >= 0 && Number(b.v) <= 40)) throw new L.Bad('Not valid'); run('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', b.k, String(Number(b.v))); return { ok: true }; },
  '/api/auto': L.autoBills, '/api/application/outside': L.markOutside, '/api/invoice/printed': L.markPrinted, '/api/application/remove': b => L.removeApplication(b.id),
  '/api/backup': () => ({ file: backup('-manual') }),
  '/api/file/remove': b => { const f = one('SELECT * FROM files WHERE id=?', Number(b.id)); if (!f) throw new L.Bad('File not found'); run('DELETE FROM files WHERE id=?', f.id); fs.rmSync(path.join(DATA, 'files', f.stored), { force: true }); return { ok: true }; },
};
const readBody = (req, max) => new Promise((ok, no) => { const c = []; let n = 0; req.on('data', d => { n += d.length; if (n > max) { no(new L.Bad('File is too big (limit 20 MB)')); req.resume(); } else c.push(d); }); req.on('end', () => ok(Buffer.concat(c))); req.on('error', no); });

const server = http.createServer(async (req, res) => {
  const json = (code, o) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); };
  try {
    // Only this computer, and only our own page, may use the app.
    const hosts = [`localhost:${PORT}`, `127.0.0.1:${PORT}`];
    if (!hosts.includes(req.headers.host)) return json(403, { error: 'Blocked' });
    if (req.method !== 'GET' && !hosts.some(h => req.headers.origin === 'http://' + h)) return json(403, { error: 'Blocked' });
    const u = new URL(req.url, 'http://localhost'), o = Object.fromEntries(u.searchParams), p = decodeURIComponent(u.pathname);
    res.setHeader('x-content-type-options', 'nosniff');
    if (req.method === 'POST' && p === '/api/file') {
      const ext = String(o.name || '').split('.').pop().toLowerCase(), table = { invoice: 'invoices', purchase: 'purchases' }[o.owner_type];
      if (!UP[ext]) throw new L.Bad('Only PDF, JPG, PNG or WEBP files can be added');
      if (!table || !one(`SELECT 1 FROM ${table} WHERE id=?`, Number(o.owner_id))) throw new L.Bad('Save the bill first');
      if (!['signed', 'photo', 'bill', 'order', 'other'].includes(o.kind)) throw new L.Bad('Unknown file type');
      const buf = await readBody(req, 20 * 1024 * 1024); if (!buf.length) throw new L.Bad('The file is empty');
      const stored = crypto.randomUUID() + '.' + ext;
      fs.writeFileSync(path.join(DATA, 'files', stored), buf);
      return json(200, { id: insert('files', { owner_type: o.owner_type, owner_id: Number(o.owner_id), kind: o.kind, name: String(o.name).slice(0, 200), stored, mime: UP[ext], created_at: now() }) });
    }
    if (req.method === 'POST' && p === '/api/import') return json(200, await L.importPortal(await readBody(req, 20 * 1024 * 1024), o));
    if (req.method === 'POST') { const fn = POST[p]; if (!fn) return json(404, { error: 'Not found' }); return json(200, fn(JSON.parse((await readBody(req, 2e6)).toString() || '{}'))); }
    if (req.method !== 'GET') return json(405, { error: 'Not allowed' });
    if (GET[p]) return json(200, GET[p](o));
    const xl = { '/export/season': [seasonXlsx, () => `Season-report-${o.season || 'All'}-${o.fy}`], '/export/gst': [gstXlsx, () => `GST-shop${o.shop}-${o.from}-to-${o.to}`], '/export/stock': [stockXlsx, () => `Stock-register-${o.from}-to-${o.to}`] }[p];
    if (xl) { const buf = await xl[0](o); res.writeHead(200, { 'content-type': XLSX, 'content-disposition': `attachment; filename="${xl[1]().replace(/[^\w.-]/g, '')}.xlsx"` }); return res.end(Buffer.from(buf)); }
    if (p.startsWith('/files/')) {
      const f = one('SELECT * FROM files WHERE id=?', Number(p.slice(7))); if (!f) return json(404, { error: 'File not found' });
      res.writeHead(200, { 'content-type': f.mime, 'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(f.name)}` });
      return fs.createReadStream(path.join(DATA, 'files', f.stored)).on('error', () => res.destroy()).pipe(res);
    }
    const f = path.join(PUB, p === '/' ? 'index.html' : p);
    if (!f.startsWith(PUB + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return json(404, { error: 'Not found' });
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    fs.createReadStream(f).pipe(res);
  } catch (e) {
    if (e instanceof L.Warn) return json(409, { warnings: e.list });
    if (e instanceof L.Bad) return json(400, { error: e.message });
    console.error(e);
    if (!res.headersSent) json(500, { error: 'Something went wrong and nothing was saved. Details are in the black window.' });
  }
});
server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? 'The app is already running.' : e); process.exit(1); });
server.listen(PORT, '127.0.0.1', () => { dailyBackup(); setInterval(dailyBackup, 3600e3).unref(); console.log(`Agri Shop ERP is running at http://localhost:${PORT}\nKeep this window open while you work. Close it to stop the app.`); });
