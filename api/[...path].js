import crypto from 'node:crypto';
import path from 'node:path';

process.env.ERP_DATA ||= path.join('/tmp', 'agri-shop-erp');

const UP = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const SESSION_SECONDS = 12 * 60 * 60;
let modules;
const load = async () => modules ||= await Promise.all([
  import('../server/logic.js'), import('../server/db.js'), import('../server/excel.js'), import('../server/cloud-store.js'),
]);

function json(res, status, value) {
  res.statusCode = status; res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store'); res.end(JSON.stringify(value));
}
function sign(value) { return crypto.createHmac('sha256', process.env.ERP_SESSION_SECRET || '').update(value).digest('base64url'); }
function tokenFor(user) {
  const payload = Buffer.from(JSON.stringify({ user, exp: Date.now() + SESSION_SECONDS * 1000 })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}
function session(req) {
  const raw = String(req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('erp_session='))?.slice(12);
  if (!raw) return null;
  const [payload, signature] = raw.split('.'); if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload)), got = Buffer.from(signature);
  if (expected.length !== got.length || !crypto.timingSafeEqual(expected, got)) return null;
  try { const data = JSON.parse(Buffer.from(payload, 'base64url').toString()); return data.exp > Date.now() && data.user === process.env.ERP_ADMIN_USER ? data : null; } catch { return null; }
}
function equal(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function setCookie(res, value, maxAge) {
  res.setHeader('set-cookie', `erp_session=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`);
}
async function body(req, limit) {
  if (Buffer.isBuffer(req.body)) { if (req.body.length > limit) throw Object.assign(new Error('This upload exceeds Vercel’s 4 MB request limit'), { status: 413 }); return req.body; }
  if (typeof req.body === 'string') { if (Buffer.byteLength(req.body) > limit) throw Object.assign(new Error('This upload exceeds Vercel’s 4 MB request limit'), { status: 413 }); return Buffer.from(req.body); }
  if (req.body != null && typeof req.body === 'object') {
    const encoded = Buffer.from(JSON.stringify(req.body));
    if (encoded.length > limit) throw Object.assign(new Error('Request is too large'), { status: 413 });
    return encoded;
  }
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > limit) throw Object.assign(new Error('This upload exceeds Vercel’s 4 MB request limit'), { status: 413 }); chunks.push(chunk); }
  return Buffer.concat(chunks);
}
function params(req) {
  const url = new URL(req.url, `https://${req.headers.host || 'localhost'}`);
  return { url, query: Object.fromEntries(url.searchParams), pathname: decodeURIComponent(url.pathname) };
}
function safeOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}
function requireConfig() {
  for (const key of ['ERP_ADMIN_USER', 'ERP_ADMIN_PASSWORD', 'ERP_SESSION_SECRET', 'FIREBASE_SERVICE_ACCOUNT_JSON']) {
    if (!process.env[key]) throw new Error(`Vercel environment variable ${key} is required`);
  }
}

export default async function handler(req, res) {
  res.setHeader('x-content-type-options', 'nosniff');
  try {
  const { query: o, pathname: p } = params(req);
    if (req.method === 'POST' && !safeOrigin(req)) return json(res, 403, { error: 'Blocked' });
    if (p === '/api/auth/session' && req.method === 'GET') return session(req) ? json(res, 200, { authenticated: true }) : json(res, 401, { authenticated: false });
    if (p === '/api/auth/login' && req.method === 'POST') {
      requireConfig();
      const input = JSON.parse((await body(req, 10000)).toString() || '{}');
      if (!equal(input.user, process.env.ERP_ADMIN_USER) || !equal(input.password, process.env.ERP_ADMIN_PASSWORD)) return json(res, 401, { error: 'ID or password is incorrect' });
      setCookie(res, tokenFor(process.env.ERP_ADMIN_USER), SESSION_SECONDS); return json(res, 200, { ok: true });
    }
    if (p === '/api/auth/logout' && req.method === 'POST') { setCookie(res, '', 0); return json(res, 200, { ok: true }); }
    if (!session(req)) return json(res, 401, { error: 'Sign in to continue' });
    requireConfig();
    const [L, D, X, C] = await load();
    const GET = {
      '/api/boot': () => L.boot(), '/api/invoices': x => L.listInvoices(x), '/api/invoice': x => L.getInvoice(x.id),
      '/api/purchases': x => L.listPurchases(x.shop), '/api/purchase': x => L.getPurchase(x.id), '/api/ledger': x => L.ledger(x),
      '/api/applications': x => L.listApplications(x), '/api/gst': x => X.gstData(x), '/api/stock': x => X.stockData(x),
    };
    const POST = {
      '/api/shop': L.saveShop, '/api/product': L.saveProduct, '/api/party': b => L.saveParty(b), '/api/scheme': L.saveScheme, '/api/chem-rule': L.saveChemRule, '/api/season': L.saveSeason, '/api/adjust': L.adjust, '/api/transfer': L.transfer,
      '/api/invoice': L.saveInvoice, '/api/invoice/cancel': b => L.cancelInvoice(b.id, b.reason), '/api/payment': L.addPayment, '/api/payment/remove': b => L.removePayment(b.id), '/api/portal': L.setPortal,
      '/api/purchase': L.savePurchase, '/api/purchase/cancel': b => L.cancelPurchase(b.id),
      '/api/setting': b => { if (b.k !== 'spray_gst' || !(Number(b.v) >= 0 && Number(b.v) <= 40)) throw new L.Bad('Not valid'); D.run('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', b.k, String(Number(b.v))); return { ok: true }; },
      '/api/auto': L.autoBills, '/api/application/outside': L.markOutside, '/api/invoice/printed': L.markPrinted, '/api/application/remove': b => L.removeApplication(b.id),
      '/api/backup': () => ({ remote: true }),
      '/api/file/remove': async b => {
        const f = D.one('SELECT * FROM files WHERE id=?', Number(b.id)); if (!f) throw new L.Bad('File not found');
        D.run('DELETE FROM files WHERE id=?', f.id); return { ok: true, stored: f.stored };
      },
    };
    if (req.method === 'POST' && p === '/api/file') {
      const ext = String(o.name || '').split('.').pop().toLowerCase(), table = { invoice: 'invoices', purchase: 'purchases' }[o.owner_type];
      if (!UP[ext]) throw new L.Bad('Only PDF, JPG, PNG or WEBP files can be added');
      if (!table) throw new L.Bad('Save the bill first');
      if (!['signed', 'photo', 'bill', 'order', 'other'].includes(o.kind)) throw new L.Bad('Unknown file type');
      const buf = await body(req, 4 * 1024 * 1024); if (!buf.length) throw new L.Bad('The file is empty');
      const stored = `${crypto.randomUUID()}.${ext}`;
      const id = await C.withCloudDatabase(async () => {
        if (!D.one(`SELECT 1 FROM ${table} WHERE id=?`, Number(o.owner_id))) throw new L.Bad('Save the bill first');
        await C.storageBucket().file(`erp-files/${stored}`).save(buf, { metadata: { contentType: UP[ext] } });
        return D.insert('files', { owner_type: o.owner_type, owner_id: Number(o.owner_id), kind: o.kind, name: String(o.name).slice(0, 200), stored, mime: UP[ext], created_at: D.now() });
      }, { write: true });
      return json(res, 200, { id });
    }
    if (req.method === 'POST' && p === '/api/import') {
      const raw = await body(req, 4 * 1024 * 1024);
      const result = await C.withCloudDatabase(() => L.importPortal(raw, o), { write: true });
      return json(res, 200, result);
    }
    if (req.method === 'POST') {
      const fn = POST[p]; if (!fn) return json(res, 404, { error: 'Not found' });
      const b = JSON.parse((await body(req, 2e6)).toString() || '{}');
      const result = await C.withCloudDatabase(() => fn(b), { write: true, backup: p === '/api/backup' });
      if (p === '/api/file/remove' && result.stored) {
        try { await C.storageBucket().file(`erp-files/${result.stored}`).delete({ ignoreNotFound: true }); }
        catch (e) { console.error('Removed attachment could not be deleted from Storage:', e); }
      }
      return json(res, 200, result);
    }
    if (req.method !== 'GET') return json(res, 405, { error: 'Not allowed' });
    if (p.startsWith('/files/')) {
      const signed = await C.withCloudDatabase(async () => {
        const f = D.one('SELECT * FROM files WHERE id=?', Number(p.slice(7))); if (!f) return json(res, 404, { error: 'File not found' });
        const [location] = await C.storageBucket().file(`erp-files/${f.stored}`).getSignedUrl({ version: 'v4', action: 'read', expires: Date.now() + 5 * 60 * 1000, responseType: f.mime, responseDisposition: `inline; filename="${String(f.name).replace(/["\\]/g, '_')}"` });
        return location;
      });
      if (signed) { res.statusCode = 302; res.setHeader('cache-control', 'no-store'); res.setHeader('location', signed); res.end(); }
      return;
    }
    if (GET[p]) return await C.withCloudDatabase(() => json(res, 200, GET[p](o)));
    const xl = { '/export/season': [X.seasonXlsx, () => `Season-report-${o.season || 'All'}-${o.fy}`], '/export/gst': [X.gstXlsx, () => `GST-shop${o.shop}-${o.from}-to-${o.to}`], '/export/stock': [X.stockXlsx, () => `Stock-register-${o.from}-to-${o.to}`] }[p];
    if (xl) {
      const filename = `${xl[1]().replace(/[^\w.-]/g, '')}.xlsx`;
      const result = await C.withCloudDatabase(async () => {
        const buf = Buffer.from(await xl[0](o));
        if (buf.length <= 4 * 1024 * 1024) return { buf };
        const file = C.storageBucket().file(`erp-exports/${crypto.randomUUID()}.xlsx`);
        await file.save(buf, { metadata: { contentType: XLSX } });
        const [location] = await file.getSignedUrl({ version: 'v4', action: 'read', expires: Date.now() + 10 * 60 * 1000, responseType: XLSX, responseDisposition: `attachment; filename="${filename}"` });
        return { location };
      });
      if (result.location) { res.statusCode = 302; res.setHeader('cache-control', 'no-store'); res.setHeader('location', result.location); res.end(); }
      else { res.statusCode = 200; res.setHeader('content-type', XLSX); res.setHeader('content-disposition', `attachment; filename="${filename}"`); res.end(result.buf); }
      return;
    }
    json(res, 404, { error: 'Not found' });
  } catch (e) {
    if (e?.status) return json(res, e.status, { error: e.message });
    if (e?.name === 'Warn') return json(res, 409, { warnings: e.list });
    if (e?.name === 'Bad') return json(res, 400, { error: e.message });
    console.error(e);
    if (!res.headersSent) json(res, 500, { error: 'The request could not be completed. Check Vercel function logs and Firebase setup.' });
  }
}
