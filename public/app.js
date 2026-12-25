import { calcLine, sumLines, chemSubsidy, fyOf, seasonOf, closedKey, SEASONS, inr, dmy } from './calc.js';

async function signInIfHosted() {
  let check; try { check = await fetch('/api/auth/session', { cache: 'no-store' }); } catch { return false; }
  if (check.status === 200) return 'hosted';
  if (check.status !== 401) return false;
  document.body.innerHTML = `<main style="min-height:100vh;display:grid;place-items:center;padding:24px;background:#f4f6ef;font:16px system-ui"><form id="login" style="box-sizing:border-box;width:min(390px,100%);padding:30px;background:white;border:1px solid #dce3d2;border-radius:14px;box-shadow:0 12px 40px #20301012"><h1 style="margin:0 0 8px;color:#254b2a">Agri Shop ERP</h1><p style="margin:0 0 24px;color:#5b6658">Sign in to open your shop records.</p><label style="display:block;margin:14px 0 6px">User ID</label><input name="user" autocomplete="username" required style="box-sizing:border-box;width:100%;padding:12px;border:1px solid #bbc7b4;border-radius:7px"><label style="display:block;margin:14px 0 6px">Password</label><input name="password" type="password" autocomplete="current-password" required style="box-sizing:border-box;width:100%;padding:12px;border:1px solid #bbc7b4;border-radius:7px"><p id="login-error" role="alert" style="min-height:22px;color:#a32924"></p><button style="width:100%;padding:12px;border:0;border-radius:7px;background:#326d38;color:white;font-weight:650;cursor:pointer">Sign in</button></form></main>`;
  document.querySelector('#login').onsubmit = async event => {
    event.preventDefault(); const button = event.submitter, error = document.querySelector('#login-error'); button.disabled = true; error.textContent = '';
    try {
      const values = Object.fromEntries(new FormData(event.target));
      const response = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(values) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Sign in failed'); location.reload();
    } catch (e) { error.textContent = e.message; button.disabled = false; }
  };
  return 'login';
}
const hostedSignIn = await signInIfHosted();
if (hostedSignIn === 'login') throw new Error('Sign-in required');

// ---------- helpers ----------
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(esc).join('') : v == null || v === false ? '' : String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const h = (s, ...v) => new Raw(s.map((x, i) => x + (i < v.length ? esc(v[i]) : '')).join(''));
const put = (el, x) => { el.innerHTML = esc(x); return el; };
const paise = v => Math.round((parseFloat(v) || 0) * 100), rs = p => p ? String(p / 100) : '';
const toast = (m, bad) => { const t = $('#toast'); t.textContent = m; t.className = 'on' + (bad ? ' bad' : ''); clearTimeout(toast.t); toast.t = setTimeout(() => t.className = '', bad ? 7000 : 3000); };
const qs = o => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null)).toString();
async function api(p, body) {
  let r; try { r = await fetch('/api/' + p, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); }
  catch { throw new Error('The app is not running. Open "Start Shop ERP" again. Nothing was saved.'); }
  const j = await r.json(); if (r.status === 401) {
    let check; try { check = await fetch('/api/auth/session', { cache: 'no-store' }); } catch {}
    if (check?.status === 401) { location.reload(); throw new Error('Sign in again to continue'); }
    if (check?.status === 404) throw new Error('Vercel is missing the auth API routes. Deploy the latest api/ folder from the ERP project root.');
    throw new Error(`The ERP API rejected this request (${r.status}). Check that the latest API files are deployed to this Vercel project.`);
  } if (r.status === 409) throw Object.assign(new Error('check'), { warnings: j.warnings }); if (!r.ok) throw new Error(j.error); return j;
}
const guard = fn => async (...a) => { const e = a[0], b = e?.type === 'submit' ? e.submitter : e?.currentTarget?.tagName === 'BUTTON' ? e.currentTarget : null; if (e?.type === 'submit') e.preventDefault(); if (b) b.disabled = true; try { return await fn(...a); } catch (x) { toast(x.message, true); } finally { if (b) b.disabled = false; } };
const on = (sel, ev, fn, root = $('#main')) => $$(sel, root).forEach(el => el.addEventListener(ev, guard(fn)));
function dialog(title, body, onsave, save = 'Save') {
  const d = $('#dlg');
  put(d, h`<form><h2>${title}</h2><div class="body">${body}</div><p class="note bad" hidden></p><div class="end"><button type="button" data-close>Close</button>${onsave ? h`<button class="p">${save}</button>` : ''}</div></form>`);
  $('[data-close]', d).onclick = () => d.close();
  $('form', d).onsubmit = async e => { e.preventDefault(); if (!onsave) return; const b = e.submitter; if (b) b.disabled = true; try { await onsave(Object.fromEntries(new FormData(e.target)), d); d.close(); } catch (x) { const n = $('.note.bad', d); n.hidden = false; n.textContent = x.message; } finally { if (b) b.disabled = false; } };
  if (!d.open) d.showModal(); return d;
}
const F = (label, name, val = '', o = {}) => h`<label class="f ${o.w || ''}">${label}<input name="${name}" value="${val}" type="${o.t || 'text'}" ${o.t === 'number' ? h`step="${o.step || 'any'}"` : ''} ${o.req ? 'required' : ''} ${o.a ? new Raw(o.a) : ''}></label>`;
const Sel = (label, name, opts, val, w = '') => h`<label class="f ${w}">${label}<select name="${name}">${opts.map(([v, t]) => h`<option value="${v}" ${String(v) === String(val) ? 'selected' : ''}>${t}</option>`)}</select></label>`;
function combo(el, { items, placeholder, value = '', pick }) {
  put(el, h`<div class="combo"><input placeholder="${placeholder}" value="${value}" autocomplete="off" role="combobox" aria-expanded="false" aria-label="${placeholder}"><ul hidden></ul></div>`);
  const inp = $('input', el), ul = $('ul', el); let list = [], at = 0;
  const close = () => { ul.hidden = true; inp.setAttribute('aria-expanded', 'false'); };
  const draw = () => { const w = inp.value.toLowerCase().split(/\s+/).filter(Boolean); list = items().filter(i => { const t = (i.label + ' ' + (i.sub || '')).toLowerCase(); return w.every(x => t.includes(x)); }).slice(0, 40); at = Math.min(at, Math.max(0, list.length - 1)); put(ul, list.length ? list.map((i, n) => h`<li class="${n === at ? 'on' : ''}" data-n="${n}">${i.label}<small>${i.sub}</small></li>`) : h`<li class="muted">Nothing found</li>`); ul.hidden = false; inp.setAttribute('aria-expanded', 'true'); $('.on', ul)?.scrollIntoView({ block: 'nearest' }); };
  const choose = i => { if (!i) return; close(); inp.value = i.label; pick(i); };
  inp.onfocus = () => { inp.select(); at = 0; const v = inp.value; inp.value = ''; draw(); inp.value = v; }; inp.oninput = () => { at = 0; draw(); }; inp.onblur = () => setTimeout(close, 150);
  inp.onkeydown = e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = Math.max(0, Math.min(list.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1))); draw(); } else if (e.key === 'Enter') { e.preventDefault(); if (!ul.hidden) choose(list[at]); } else if (e.key === 'Escape') close(); };
  ul.onmousedown = e => { e.preventDefault(); const l = e.target.closest('[data-n]'); if (l) choose(list[l.dataset.n]); };
}

// ---------- state ----------
let D, shop = Number(localStorage.shop ?? 0);
const load = async () => { D = await api('boot'); D.P = Object.fromEntries(D.products.map(p => [p.id, p])); D.B = Object.fromEntries(D.batches.map(b => [b.id, b])); D.S = Object.fromEntries(D.schemes.map(s => [s.id, s])); };
const stockOf = (pid, s) => D.batches.filter(b => b.product_id === pid).reduce((a, b) => a + (s ? b.q[s] || 0 : Object.values(b.q).reduce((x, y) => x + y, 0)), 0);
const r3 = n => Math.round(n * 1000) / 1000;
const shopOpts = both => [...(both ? [[0, 'Both shops']] : []), ...D.shops.map(s => [s.id, s.name])];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], months = s => s.a === s.b ? MON[s.a - 1] : `${MON[s.a - 1]}-${MON[s.b - 1]}`;
const allSeasons = () => D.settings.seasons || SEASONS, isClosed = (n, fy) => (D.settings.closed || []).includes(closedKey(n, fy)), nowSeason = d => seasonOf(d, allSeasons(), D.settings.closed || []);
// Closed seasons are not offered, except the one already on the bill being changed.
const seasonOpts = (b, old) => { const l = allSeasons().filter(s => !isClosed(s.name, fyOf(b.date)) || s.name === old?.season); return h`${l.some(s => s.name === b.season) ? '' : h`<option value="">Choose season</option>`}${l.map(s => h`<option ${s.name === b.season ? 'selected' : ''}>${s.name}</option>`)}`; };
const KIND = { normal: 'Normal', trap: 'Trap subsidy', chemical: 'Chemical subsidy', spray: 'Spray subsidy', transfer: 'Shop transfer' };
const PORTAL = { pending: ['To upload', 'warn'], uploaded: ['Uploaded', 'info'], rejected: ['Sent back', 'bad'], approved: ['Approved', 'ok'], paid: ['Subsidy received', 'ok'] };
const tag = s => s ? h`<span class="tag ${PORTAL[s][1]}">${PORTAL[s][0]}</span>` : '';
const MODES = ['Cash', 'UPI', 'Bank', 'Card'];
const days = d => Math.round((Date.parse(d) - Date.parse(D.today)) / 864e5);
const expTag = d => !d ? '' : days(d) < 0 ? h`<span class="tag bad">Expired ${dmy(d)}</span>` : days(d) <= 60 ? h`<span class="tag warn">${dmy(d)}</span>` : dmy(d);

// ---------- pages ----------
const pages = {
  home: ['Home', async m => {
    const inv = (await api('invoices?' + qs({ shop, fy: fyOf(D.today) }))).filter(i => i.status === 'active'), sale = inv.filter(i => i.kind !== 'transfer');
    const S = (a, f) => a.reduce((t, i) => t + f(i), 0), sub = inv.filter(i => i.portal), todo = sub.filter(i => ['pending', 'rejected'].includes(i.portal)), wait = sub.filter(i => i.portal !== 'paid');
    const low = D.products.filter(p => p.active && p.low_stock > 0 && stockOf(p.id, shop) <= p.low_stock), exp = D.batches.filter(b => b.expiry && days(b.expiry) <= 60 && (shop ? b.q[shop] > 0 : Object.values(b.q).some(x => x > 0)));
    const setup = D.shops.filter(s => !s.gstin || !s.address);
    put(m, h`${setup.length ? h`<div class="note">First step: fill the name, address, GSTIN and licence of ${setup.map(s => s.name).join(' and ')} in <a href="#settings">Settings</a>. They print on every bill.</div>` : ''}
      ${!D.products.length ? h`<div class="note info">Then add your items in <a href="#products">Products</a>, and enter what you have now in <a href="#stock">Stock</a> as opening stock.</div>` : ''}
      <div class="stats"><a class="stat" href="#bills"><span>Sales today</span><b>₹${inr(S(sale.filter(i => i.date === D.today), i => i.total))}</b></a><a class="stat" href="#bills"><span>Sales this month</span><b>₹${inr(S(sale.filter(i => i.date.slice(0, 7) === D.today.slice(0, 7)), i => i.total))}</b></a><a class="stat" href="#subsidy"><span>Subsidy still to come</span><b>₹${inr(S(wait, i => i.subsidy))}</b></a><a class="stat" href="#bills"><span>Customer balance this year</span><b>₹${inr(S(sale, i => i.payable - i.paid))}</b></a></div>
      <div class="card"><div class="row sp"><h2>Subsidy bills to upload (${todo.length})</h2><a class="btn p" href="#bill/trap">New subsidy bill</a></div>${todo.length ? table(['Bill', 'Farmer', 'Date', '-Subsidy', ''], todo.slice(0, 10).map(i => h`<tr><td><a href="#view/${i.id}">${i.number}</a></td><td>${i.party.name}</td><td>${dmy(i.date)} ${i.date < D.today ? h`<span class="tag bad">24 hours over</span>` : ''}</td><td class="n">${inr(i.subsidy)}</td><td>${tag(i.portal)}</td></tr>`)) : h`<p class="empty">Nothing waiting to upload.</p>`}</div>
      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr))"><div class="card"><h2>Low stock</h2>${low.length ? table(['Product', '-Left'], low.map(p => h`<tr><td>${p.name}</td><td class="n">${r3(stockOf(p.id, shop))} ${p.unit}</td></tr>`)) : h`<p class="empty">No product is below its low-stock level.</p>`}</div>
      <div class="card"><h2>Expired or expiring in 60 days</h2>${exp.length ? table(['Product', 'Batch', 'Expiry'], exp.map(b => h`<tr><td>${D.P[b.product_id].name}</td><td>${b.batch_no}</td><td>${expTag(b.expiry)}</td></tr>`)) : h`<p class="empty">Nothing is expiring soon.</p>`}</div></div>`);
  }],
  bill: ['New bill', (m, a) => billPage(m, a)],
  auto: ['Bills from portal list', autoPage],
  portal: ['Portal farmer list', async m => {
    const l = await api('applications?shop=' + shop), what = a => a.kind === 'spray' ? `${a.fruit}, ${a.round === 2 ? 'second' : 'first'} spray` : 'Chemical purchase (रसायन क्रय)', U = f => [...new Set(l.map(f))].sort();
    put(m, h`<div class="card"><div class="row"><button class="p" id="im">Upload PDF from portal</button><input type="file" id="pf" accept=".pdf" multiple hidden><input id="t" placeholder="Search name, mobile, DBT, application" style="width:290px"><select id="st"><option value="">All farmers</option><option value="0">Bill not made</option><option value="1">Bill made</option></select><select id="pr" aria-label="Printed"><option value="">Printed and not printed</option><option value="0">Not printed</option><option value="1">Printed</option></select><select id="w"><option value="">All types</option>${U(what).map(x => h`<option>${x}</option>`)}</select><select id="bl"><option value="">All blocks</option>${U(a => a.block).map(x => h`<option>${x}</option>`)}</select><select id="fy"><option value="">All years</option>${U(a => a.fy).map(x => h`<option>${x}</option>`)}</select></div></div><div class="card scroll" id="out"></div>`);
    const tick = new Set(), setPrinted = async (ids, printed) => { await api('invoice/printed', { ids, printed }); const x = await api('applications?shop=' + shop); l.splice(0, l.length, ...x); tick.clear(); draw(); };
    const draw = () => { const w = $('#t').value.toLowerCase(), v = s => $(s).value, f = l.filter(a => (!w || [a.name, a.father, a.mobile, a.dbt_reg, a.application_no, a.village].join(' ').toLowerCase().includes(w)) && (v('#st') === '' || !!(a.invoice_id || a.outside) === (v('#st') === '1')) && (v('#pr') === '' || (v('#pr') === '1' ? !!a.printed_at : !a.printed_at && !a.outside)) && (!v('#w') || what(a) === v('#w')) && (!v('#bl') || a.block === v('#bl')) && (!v('#fy') || a.fy === v('#fy')));
      put($('#out'), l.length ? h`<p class="muted">${f.length} shown. ${l.filter(a => a.invoice_id || a.outside).length} of ${l.length} bills made. ${l.filter(a => a.printed_at).length} printed, ${l.filter(a => !a.printed_at && !a.outside).length} not printed.</p><div class="row" style="margin-bottom:10px"><label class="c"><input type="checkbox" id="ta" ${f.length && f.every(a => tick.has(a.id)) ? 'checked' : ''}> Select all shown</label><button class="p" id="ps">Print selected (<span id="tn">${tick.size}</span>)</button><button id="mp">Mark selected as printed</button></div>${table(['', 'Farmer', 'Village', 'For', '-Applied', '-Approved', 'Shop', ''], f.slice(0, 500).map(a => h`<tr><td><input type="checkbox" data-tk="${a.id}" aria-label="Select ${a.name}" ${tick.has(a.id) ? 'checked' : ''}></td><td><b>${a.name}</b><br><small>${a.father}, ${a.mobile}<br>DBT ${a.dbt_reg}<br>App. ${a.application_no}</small></td><td>${a.village}<br><small>${a.panchayat}, ${a.block}</small></td><td>${what(a)}<br><small>${a.fy}</small></td><td class="n">${a.applied}</td><td class="n"><b>${a.approved}</b> ${a.kind === 'spray' ? 'trees' : 'acres'}${a.approved !== a.applied ? h`<br><span class="tag warn">Changed</span>` : ''}</td><td>${a.shop_name}</td><td>${a.invoice_id ? h`<a href="#view/${a.invoice_id}">${a.number}</a> <button class="s p" data-pr1="${a.id}">Print</button><br>${a.printed_at ? h`<span class="tag ok">Printed ${dmy(a.printed_at.slice(0, 10))}</span> <button class="s" data-np="${a.invoice_id}" aria-label="Mark ${a.name} as not printed">Undo</button>` : h`<span class="tag">Not printed</span>`} ${tag(a.portal)}` : a.outside ? h`<span class="tag">Billed before</span> <button class="s" data-un="${a.id}">Undo</button>` : h`<button class="s p" data-pr1="${a.id}">Print</button>${a.kind === 'spray' ? '' : h` <a class="btn s" href="#bill/app/${a.id}">Trap bill</a> <a class="btn s" href="#bill/app/${a.id}/chemical">Chemical bill</a>`} <button class="s x" data-rm="${a.id}" aria-label="Remove ${a.name}">✕</button>`}</td></tr>`))}` : h`<p class="empty">No farmers yet. On the portal, open your farmer list, press Ctrl+P and choose "Save as PDF". Then import that file here.</p>`);
      const byId = id => l.find(a => a.id === Number(id)), n = () => $('#tn').textContent = tick.size;
      on('[data-tk]', 'change', e => { const id = Number(e.currentTarget.dataset.tk); e.currentTarget.checked ? tick.add(id) : tick.delete(id); n(); $('#ta').checked = f.every(a => tick.has(a.id)); });
      if ($('#ta')) { $('#ta').onchange = e => { f.forEach(a => e.target.checked ? tick.add(a.id) : tick.delete(a.id)); draw(); }; $('#ps').onclick = guard(() => printFarmers(l.filter(a => tick.has(a.id))));
        $('#mp').onclick = guard(async () => { const x = l.filter(a => tick.has(a.id) && a.invoice_id && !a.printed_at); if (!x.length) throw new Error('Tick farmers whose bill is made but not marked as printed'); await setPrinted(x.map(a => a.invoice_id), 1); }); }
      on('[data-np]', 'click', guard(e => setPrinted([Number(e.currentTarget.dataset.np)], 0)));
      on('[data-pr1]', 'click', e => printFarmers([byId(e.currentTarget.dataset.pr1)]));
      on('[data-un]', 'click', async e => { await api('application/outside', { ids: [e.currentTarget.dataset.un], outside: 0 }); route(); });
      on('[data-rm]', 'click', async e => { if (!confirm('Remove this farmer from the list?')) return; await api('application/remove', { id: e.currentTarget.dataset.rm }); route(); }); };
    // A new filter starts with no ticks, so hidden farmers are never printed by mistake.
    $('#t').oninput = draw; ['#st', '#pr', '#w', '#bl', '#fy'].forEach(s => $(s).onchange = () => { tick.clear(); draw(); }); $('#im').onclick = () => $('#pf').click(); $('#pf').onchange = guard(e => importDlg([...e.target.files])); draw();
  }],
  bills: ['Bills', async m => {
    const st = { kind: '', season: '', text: '' }, fy = fyOf(D.today);
    put(m, h`<div class="card"><div class="row"><input id="t" placeholder="Search bill, name, mobile" style="width:260px"><select id="fy">${fys().map(f => h`<option>${f}</option>`)}</select><select id="k"><option value="">All types</option>${Object.entries(KIND).map(([k, v]) => h`<option value="${k}">${v}</option>`)}</select><select id="s"><option value="">All seasons</option>${allSeasons().map(s => h`<option>${s.name}</option>`)}</select><select id="d"><option value="">Paid and unpaid</option><option value="1">With balance</option></select><button id="pa">Print all shown</button></div></div><div class="card scroll" id="out"></div>`);
    let list = [];
    const shown = () => { const t = $('#t').value.toLowerCase(); return list.filter(i => (!t || [i.number, i.party.name, i.party.mobile, i.party.dbt_reg, i.application_no].join(' ').toLowerCase().includes(t)) && (!$('#d').value || (i.status === 'active' && i.payable > i.paid))); };
    const draw = () => { const l = shown();
      put($('#out'), l.length ? table(['Bill', 'Date', 'Shop', 'Type', 'Customer', '-Total', '-Subsidy', '-Balance', ''], l.slice(0, 500).map(i => h`<tr class="${i.status !== 'active' ? 'off' : ''}"><td><a href="#view/${i.id}">${i.number}</a></td><td>${dmy(i.date)}</td><td>${i.shop_name}</td><td>${KIND[i.kind]}</td><td>${i.party.name}</td><td class="n">${inr(i.total)}</td><td class="n">${i.subsidy ? inr(i.subsidy) : ''}</td><td class="n">${i.payable - i.paid ? inr(i.payable - i.paid) : 'Paid'}</td><td>${i.status !== 'active' ? 'Cancelled' : tag(i.portal)}</td></tr>`)) : h`<p class="empty">No bills found.</p>`); };
    $('#pa').onclick = () => { const l = shown().filter(i => i.status === 'active').slice(0, 500); if (!l.length) return toast('No bills to print', true); window.open('print.html?id=' + l.map(i => i.id).reverse(), '_blank'); };
    const get = async () => { list = await api('invoices?' + qs({ shop, fy: $('#fy').value, kind: $('#k').value, season: $('#s').value })); draw(); };
    $('#t').oninput = draw; $('#d').onchange = draw; on('#fy,#k,#s', 'change', get); await get();
  }],
  subsidy: ['Subsidy tracker', async m => {
    put(m, h`<div class="card"><div class="row"><select id="fy">${fys().map(f => h`<option>${f}</option>`)}</select><select id="s"><option value="">All seasons</option>${allSeasons().map(s => h`<option>${s.name}</option>`)}</select><select id="p"><option value="">All statuses</option>${Object.entries(PORTAL).map(([k, v]) => h`<option value="${k}">${v[0]}</option>`)}</select><a class="btn" href="https://onlinedbtagriservice.bihar.gov.in/pp/index2.html" target="_blank" rel="noreferrer">Open govt portal</a></div></div><div id="out"></div>`);
    const get = async () => { const l = (await api('invoices?' + qs({ shop, kind: 'subsidy', fy: $('#fy').value, season: $('#s').value }))).filter(i => i.status === 'active'), f = l.filter(i => !$('#p').value || i.portal === $('#p').value), T = (a, k) => a.reduce((t, i) => t + (i[k] || 0), 0);
      put($('#out'), h`<div class="stats"><div class="stat"><span>Bills</span><b>${l.length}</b></div><div class="stat"><span>Total subsidy</span><b>₹${inr(T(l, 'subsidy'))}</b></div><div class="stat"><span>Received</span><b>₹${inr(T(l, 'subsidy_received'))}</b></div><div class="stat"><span>Still to come</span><b>₹${inr(T(l.filter(i => i.portal !== 'paid'), 'subsidy'))}</b></div></div>
      <div class="card scroll">${f.length ? table(['Bill', 'Date', 'Farmer', 'Application', '-Subsidy', 'Signed bill', 'Geo photo', 'Status', ''], f.map(i => { const k = (i.file_kinds || '').split(','); const y = b => b ? h`<span class="tag ok">Added</span>` : h`<span class="tag">Missing</span>`; return h`<tr><td><a href="#view/${i.id}">${i.number}</a></td><td>${dmy(i.date)}</td><td>${i.party.name}<br><small>${i.party.dbt_reg}</small></td><td>${i.application_no}</td><td class="n">${inr(i.subsidy)}</td><td>${y(k.includes('signed'))}</td><td>${y(k.includes('photo'))}</td><td>${tag(i.portal)}${i.portal_note ? h`<br><small>${i.portal_note}</small>` : ''}</td><td><button class="s" data-p="${i.id}">Update</button></td></tr>`; })) : h`<p class="empty">No subsidy bills here yet.</p>`}</div>`);
      on('[data-p]', 'click', e => portalDlg(l.find(i => i.id == e.currentTarget.dataset.p), get)); };
    on('#fy,#s,#p', 'change', get); await get();
  }],
  stock: ['Stock', async m => {
    put(m, h`<div class="card"><div class="row"><input id="t" placeholder="Search product or batch" style="width:280px"><label class="c"><input type="checkbox" id="z"> Show finished stock</label><button class="p" id="op">Add opening stock</button><button id="tr">Move between shops</button></div></div><div class="card scroll" id="out"></div>`);
    const ss = shop ? D.shops.filter(s => s.id === shop) : D.shops;
    const draw = () => { const w = $('#t').value.toLowerCase(), rows = [];
      for (const p of D.products) { const bs = D.batches.filter(b => b.product_id === p.id && (`${p.name} ${b.batch_no}`.toLowerCase().includes(w)) && ($('#z').checked || ss.some(s => b.q[s.id]))); if (!bs.length) continue;
        rows.push(h`<tr style="background:#f3f6f2"><td><b>${p.name}</b></td><td></td><td></td>${ss.map(s => h`<td class="n"><b>${r3(stockOf(p.id, s.id))}</b></td>`)}${ss.length > 1 ? h`<td class="n"><b>${r3(stockOf(p.id, 0))}</b></td>` : ''}<td>${p.unit}</td><td><button class="s" data-l="${p.id}">History</button></td></tr>`);
        for (const b of bs) rows.push(h`<tr><td></td><td>${b.batch_no}</td><td>${expTag(b.expiry)}</td>${ss.map(s => h`<td class="n">${b.q[s.id] || 0}</td>`)}${ss.length > 1 ? h`<td class="n">${r3(ss.reduce((a, s) => a + (b.q[s.id] || 0), 0))}</td>` : ''}<td></td><td><button class="s" data-a="${b.id}">Correct</button></td></tr>`); }
      put($('#out'), rows.length ? table(['Product', 'Batch', 'Expiry', ...ss.map(s => '-' + s.name), ...(ss.length > 1 ? ['-Total'] : []), 'Unit', ''], rows) : h`<p class="empty">No stock yet. Enter a purchase, or add opening stock for what you have now.</p>`);
      on('[data-l]', 'click', e => historyDlg(e.currentTarget.dataset.l)); on('[data-a]', 'click', e => correctDlg(D.B[e.currentTarget.dataset.a])); };
    $('#t').oninput = draw; $('#z').onchange = draw; $('#op').onclick = openingDlg; $('#tr').onclick = () => location.hash = 'transfer'; draw();
  }],
  transfer: ['Move stock between shops', m => transferPage(m)],
  purchases: ['Purchases and orders', async m => {
    const l = await api('purchases?shop=' + shop);
    put(m, h`<div class="card"><div class="row"><a class="btn p" href="#purchase/bill">Enter supplier bill</a><a class="btn" href="#purchase/order">New purchase order</a></div></div><div class="card scroll">${l.length ? table(['Date', 'Shop', 'Supplier', 'Bill no.', 'Status', '-Total', 'Files', ''], l.map(p => h`<tr class="${p.status === 'cancelled' ? 'off' : ''}"><td>${dmy(p.date)}</td><td>${p.shop_name}</td><td>${p.supplier.name}</td><td>${p.bill_no}</td><td>${p.status === 'ordered' ? h`<span class="tag warn">Ordered</span>` : p.status === 'received' ? h`<span class="tag ok">Stock received</span>` : 'Cancelled'}</td><td class="n">${inr(p.total)}</td><td>${p.nfiles || ''}</td><td><a class="btn s" href="#purchase/${p.id}">${p.status === 'ordered' ? 'Receive' : 'Open'}</a></td></tr>`)) : h`<p class="empty">No purchases yet.</p>`}</div>`);
  }],
  purchase: ['Purchase', (m, a) => purchasePage(m, a)],
  products: ['Products', m => {
    put(m, h`<div class="card"><div class="row"><input id="t" placeholder="Search products" style="width:280px"><button class="p" id="add">Add product</button></div></div><div class="card scroll" id="out"></div>`);
    const draw = () => { const w = $('#t').value.toLowerCase(), l = D.products.filter(p => `${p.name} ${p.category} ${p.manufacturer}`.toLowerCase().includes(w));
      put($('#out'), l.length ? table(['Product', 'Category', 'Manufacturer', 'HSN', '-GST %', '-MRP', '-Scheme price', '-Buy rate', '-Stock', ''], l.map(p => h`<tr><td>${p.name} ${p.active ? '' : h`<span class="tag">Hidden</span>`}</td><td>${p.category}</td><td>${p.manufacturer}</td><td>${p.hsn || h`<span class="tag warn">Missing</span>`}</td><td class="n">${p.gst}</td><td class="n">${p.mrp ? inr(p.mrp) : ''}</td><td class="n">${p.sale_price ? inr(p.sale_price) : ''}</td><td class="n">${inr(p.purchase_price)}</td><td class="n">${r3(stockOf(p.id, shop))} ${p.unit}</td><td><button class="s" data-e="${p.id}">Edit</button></td></tr>`)) : h`<p class="empty">No products yet. Add the items you sell.</p>`);
      on('[data-e]', 'click', e => productDlg(D.P[e.currentTarget.dataset.e], draw)); };
    $('#t').oninput = draw; $('#add').onclick = () => productDlg({}, draw); draw();
  }],
  people: ['Farmers and suppliers', m => {
    put(m, h`<div class="card"><div class="row"><input id="t" placeholder="Search name, mobile, DBT number" style="width:280px"><select id="k"><option value="">Everyone</option><option value="farmer">Farmers</option><option value="customer">Customers</option><option value="supplier">Suppliers</option></select><button class="p" id="adds">Add supplier</button><button id="add">Add farmer / customer</button></div></div><div class="card scroll" id="out"></div>`);
    const draw = () => { const w = $('#t').value.toLowerCase(), l = D.parties.filter(p => (!$('#k').value || p.type === $('#k').value) && [p.name, p.mobile, p.dbt_reg, p.village].join(' ').toLowerCase().includes(w));
      put($('#out'), l.length ? table(['Name', 'Type', 'Mobile', 'DBT registration', 'Village', 'GSTIN', ''], l.slice(0, 500).map(p => h`<tr><td>${p.name}</td><td>${p.type}</td><td>${p.mobile}</td><td>${p.dbt_reg}</td><td>${p.village}</td><td>${p.gstin}</td><td><button class="s" data-e="${p.id}">Edit</button></td></tr>`)) : h`<p class="empty">Nobody here yet. Farmers are also saved when you make their first bill.</p>`);
      on('[data-e]', 'click', e => partyDlg(D.parties.find(p => p.id == e.currentTarget.dataset.e), draw)); };
    $('#t').oninput = draw; $('#k').onchange = draw; $('#add').onclick = () => partyDlg({ type: $('#k').value === 'customer' ? 'customer' : 'farmer' }, draw); $('#adds').onclick = () => partyDlg({ type: 'supplier' }, draw); draw();
  }],
  reports: ['Reports', m => reportsPage(m)],
  settings: ['Settings', m => settingsPage(m)],
  view: ['Bill', (m, a) => viewPage(m, a)],
};
const NAV = [['home', 'Home'], ['bill', 'New bill'], ['auto', 'Bills from portal list'], ['portal', 'Portal farmer list'], ['bills', 'Bills'], ['subsidy', 'Subsidy tracker'], ['stock', 'Stock'], ['purchases', 'Purchases'], ['products', 'Products'], ['people', 'Farmers & suppliers'], ['reports', 'Reports'], ['settings', 'Settings']];
const fys = () => { const y = Number(fyOf(D.today).slice(0, 4)); return [0, 1, 2, 3].map(n => fyOf(`${y - n}-04-01`)); };
const table = (cols, rows) => h`<table><thead><tr>${cols.map(c => c.startsWith('-') ? h`<th class="n">${c.slice(1)}</th>` : h`<th>${c}</th>`)}</tr></thead><tbody>${rows}</tbody></table>`;

// Scheme bills start at the scheme price. Other sales start at the MRP, and the price can be lowered in the bill.
const mrpOf = b => b.mrp || D.P[b.product_id].mrp || 0;
const priceOf = (batch_id, scheme) => { const b = D.B[batch_id], p = D.P[b.product_id]; return scheme ? p.sale_price : mrpOf(b) || p.sale_price; };
// Items remembered from last time take the new scheme price if it was changed since.
const freshPrices = items => (items || []).filter(x => D.B[x.batch_id]).map(x => { const s = priceOf(x.batch_id, true); return s && s !== x.scheme ? { ...x, rate: s, scheme: s } : x; });

// ---------- dialogs ----------
const CATS = ['Insecticide', 'Fungicide', 'Herbicide', 'Growth regulator', 'Trap', 'Fertilizer', 'Seed', 'Equipment', 'Other'];
function productDlg(p, done) {
  dialog(p.id ? 'Edit product' : 'Add product', h`<div class="grid">${F('Product name', 'name', p.name, { w: 'w2', req: 1 })}${Sel('Category', 'category', CATS.map(c => [c, c]), p.category || 'Insecticide')}${F('Manufacturer', 'manufacturer', p.manufacturer, { w: 'w2' })}${F('HSN code', 'hsn', p.hsn, { a: 'inputmode="numeric" maxlength="8"' })}
    ${Sel('GST rate', 'gst', [['', 'Choose'], ...[0, 5, 12, 18, 28, 40].map(g => [g, g + '%'])], p.gst ?? '')}${Sel('Unit', 'unit', ['pcs', 'btl', 'pkt', 'ltr', 'ml', 'kg', 'gm', 'bag', 'set', 'box'].map(u => [u, u]), p.unit || 'pcs')}${F('MRP (₹)', 'mrp', rs(p.mrp), { t: 'number' })}${F('Scheme price with GST (₹)', 'sale_price', rs(p.sale_price), { t: 'number' })}${F('Buying rate without GST (₹)', 'purchase_price', rs(p.purchase_price), { t: 'number' })}${F('Warn when stock is below', 'low_stock', p.low_stock || '', { t: 'number' })}${p.id ? Sel('Show in lists', 'active', [[1, 'Yes'], [0, 'Hide']], p.active) : ''}</div><p><small>Copy the HSN and GST rate from your supplier's bill.</small></p>`,
    async v => { const r = await api('product', { ...v, id: p.id, active: Number(v.active ?? 1), mrp: paise(v.mrp), sale_price: paise(v.sale_price), purchase_price: paise(v.purchase_price) }); await load(); toast('Product saved'); done?.(r.id); });
}
function partyDlg(p, done) {
  const d = dialog(p.id ? 'Edit details' : 'Add ' + (p.type || 'person'), h`<div class="grid">${Sel('Type', 'type', [['farmer', 'Farmer'], ['customer', 'Customer'], ['supplier', 'Supplier']], p.type)}${F('Name', 'name', p.name, { req: 1, w: 'w2' })}${F('Mobile', 'mobile', p.mobile)}${F('GSTIN', 'gstin', p.gstin)}${F('Father / husband', 'father', p.father)}${F('DBT registration', 'dbt_reg', p.dbt_reg)}${F('Village', 'village', p.village)}${F('Panchayat', 'panchayat', p.panchayat)}${F('Block', 'block', p.block)}${F('District', 'district', p.district)}${F('State code (Bihar is 10)', 'state', p.state || '10')}${F('Address', 'address', p.address, { w: 'w2' })}</div>`,
    async v => { const r = await api('party', { ...v, id: p.id }); await load(); toast('Saved'); done?.(r.id); });
  // Each type sees only its own boxes. Hidden boxes keep their old value, so nothing is lost on edit.
  const ty = $('[name=type]', d), only = { father: 'farmer', dbt_reg: 'farmer', panchayat: 'farmer', village: 'farmer customer', block: 'farmer customer', district: 'farmer customer', gstin: 'supplier customer', state: 'supplier customer', address: 'supplier customer' };
  const fit = () => { for (const [k, v] of Object.entries(only)) $(`[name=${k}]`, d).closest('label').hidden = !v.includes(ty.value); };
  ty.onchange = fit; fit();
  if (!p.id && p.type === 'supplier') { ty.closest('label').hidden = true; $('[name=name]', d).focus(); }
}
function openingDlg() {
  if (!D.products.length) return toast('Add your products first', true);
  let pid = 0;
  const d = dialog('Add opening stock', h`<p class="muted">Use this once for goods you already have. New goods should come in through Purchases.</p><div class="grid">${Sel('Shop', 'shop_id', shopOpts(), shop || 1)}<label class="f w2">Product<span id="pc"></span></label>${F('Batch number', 'batch_no')}${F('Expiry', 'expiry', '', { t: 'date' })}${F('Quantity', 'qty', '', { t: 'number', req: 1 })}${F('Stock date', 'date', D.today, { t: 'date', req: 1 })}</div>`,
    async v => { await api('adjust', { ...v, product_id: pid, type: 'opening' }); await load(); toast('Stock added'); route(); }, 'Add stock');
  combo($('#pc', d), { items: () => D.products.filter(p => p.active).map(p => ({ label: p.name, sub: p.manufacturer, id: p.id })), placeholder: 'Search product', pick: i => pid = i.id });
}
function correctDlg(b) {
  const p = D.P[b.product_id];
  dialog(`Correct stock: ${p.name}, batch ${b.batch_no}`, h`<div class="grid">${Sel('Shop', 'shop_id', shopOpts(), shop || 1)}${Sel('Reason', 'type', [['correction', 'Counting correction (+ or -)'], ['damage', 'Damaged / expired / returned']], 'correction')}${F(`Change in ${p.unit} (use - to reduce)`, 'qty', '', { t: 'number', req: 1 })}${F('Date', 'date', D.today, { t: 'date' })}${F('Note', 'note', '', { w: 'w2' })}</div>`,
    async v => { await api('adjust', { ...v, product_id: p.id, batch_id: b.id }); await load(); toast('Stock corrected'); route(); });
}
async function historyDlg(id) {
  const l = await api('ledger?' + qs({ shop, product: id })); let bal = 0;
  dialog(`Stock history: ${D.P[id].name}`, h`<div class="scroll">${table(['Date', 'Shop', 'Batch', 'What', 'Bill', 'Party', '-Change', '-Balance'], l.map(x => { bal = r3(bal + x.qty); return h`<tr><td>${dmy(x.date)}</td><td>${x.shop_name}</td><td>${x.batch_no}</td><td>${x.type}${x.note ? h`<br><small>${x.note}</small>` : ''}</td><td>${x.ref_no}</td><td>${x.party}</td><td class="n">${x.qty > 0 ? '+' : ''}${x.qty}</td><td class="n">${bal}</td></tr>`; }))}</div>`);
}
const sendPdf = async (f, o) => { if (hostedSignIn === 'hosted' && f.size > 4 * 1024 * 1024) throw new Error(`${f.name}: Vercel uploads are limited to 4 MB`); const r = await fetch('/api/import?' + qs({ name: f.name, ...o }), { method: 'POST', body: f }), j = await r.json(); if (!r.ok) throw new Error(`${f.name}: ${j.error}`); return j; };
async function importDlg(files) {
  if (!files.length) return; toast('Reading PDF...');
  const L = []; for (const f of files) L.push({ f, r: await sendPdf(f, {}) });
  const bad = L.flatMap(({ f, r }) => r.rows.map((x, i) => ({ ...x, i, f })).filter(x => x.state === 'problem'));
  dialog('Check before importing', h`<div class="scroll">${table(['File', '-Farmers', '-New', '-Changed', '-Already here', 'Shop'], L.map(({ f, r }, n) => h`<tr><td>${r.kind === 'spray' ? `${[...new Set(r.rows.map(x => x.fruit))].join(', ')}, ${r.round === 2 ? 'second' : 'first'} spray` : 'Chemical purchase'} ${r.fy}<br><small>${f.name}<br>${r.company}</small></td><td class="n">${r.rows.length}</td><td class="n">${r.counts.new}</td><td class="n">${r.counts.changed}</td><td class="n">${r.counts.same + r.counts.billed}</td><td><select name="s${n}" required aria-label="Shop for ${f.name}"><option value="">Choose shop</option>${shopOpts().map(([v, t]) => h`<option value="${v}" ${v === r.shop_id ? 'selected' : ''}>${t}</option>`)}</select></td></tr>`))}</div>${bad.length ? h`<div class="note bad"><b>${bad.length} farmers cannot be read fully and will be left out:</b><ul>${bad.slice(0, 20).map(x => h`<li>${x.f.name}, no. ${x.i + 1} ${x.name}: ${x.missing.join(', ')}</li>`)}</ul></div>` : ''}<p><small>The app remembers which shop each company name belongs to.</small></p>`,
    async v => { let n = 0; for (const [i, { f }] of L.entries()) { const r = await sendPdf(f, { save: 1, shop_id: v['s' + i] }); n += r.counts.new + r.counts.changed; } toast(n ? `${n} new farmers added` : 'No new farmer in this list'); route(); }, 'Add farmers');
}
// ---------- all bills from the list in one go ----------
// 'reset' changes when all data is cleared, so remembered items never point at a new product with the same id.
const memKey = a => 'auto:' + [D.settings.reset || '', a.shop_id, a.kind, a.fruit, a.round].join('|');
const printNow = (ids, back, left = 0) => location.href = `print.html?now=1&back=${back}&left=${left}&id=${ids}`;
// Shows what will be made, then saves every job and prints it together with bills that already exist (done).
async function billDlg(jobs, done, back, after = () => { }) {
  const r = { made: [], left: [], total: 0, subsidy: 0, payable: 0 }, W = new Map(), why = new Map(), add = (m, k, l) => m.set(k, [...(m.get(k) || []), ...l]);
  for (const o of jobs) { const x = await api('auto', { ...o, dry: 1 }); r.made.push(...x.made); r.left.push(...x.left); for (const k of ['total', 'subsidy', 'payable']) r[k] += x[k]; Object.entries(x.warnings).forEach(([w, l]) => add(W, w, l)); x.left.forEach(y => add(why, y.why, [y.name])); }
  const names = l => l.length > 6 ? `${l.length} farmers` : l.join(', '), list = m => h`<ul>${[...m].map(([w, l]) => h`<li>${w} (${names(l)})</li>`)}</ul>`;
  dialog(`${r.made.length} new bills are ready`, h`<div class="stats"><div class="stat"><span>Bill total</span><b>₹${inr(r.total)}</b></div><div class="stat"><span>Subsidy</span><b>₹${inr(r.subsidy)}</b></div><div class="stat"><span>Farmers pay</span><b>₹${inr(r.payable)}</b></div></div>${why.size ? h`<div class="note bad"><b>${r.left.length} farmers will be left out:</b>${list(why)}</div>` : ''}${W.size ? h`<div class="note"><b>Please check:</b>${list(W)}</div>` : ''}<p>Bill date ${dmy(jobs[0].date)}. The farmer's share is marked as ${jobs[0].paid ? 'paid in cash' : 'not paid'}.${done.length ? ` ${done.length} bills made earlier will print with these.` : ''} Nothing is saved yet.</p>`,
    !r.made.length ? null : async () => { const ids = [...done]; let left = 0; for (const o of jobs) { const d = await api('auto', o); ids.push(...d.made.map(x => x.id)); left += d.left.length; } after(); if (ids.length) printNow(ids, back, left); else route(); }, `Save ${r.made.length} bills and print`);
}
// Print from the farmer list: existing bills print at once, missing ones are made first with the details used last time.
async function printFarmers(L) {
  const done = L.filter(a => a.invoice_id).map(a => a.invoice_id), todo = L.filter(a => !a.invoice_id && !a.outside), G = new Map(), jobs = [];
  if (!done.length && !todo.length) throw new Error(L.length ? 'These farmers were billed before this app, so there is no bill to print' : 'Tick at least one farmer');
  if (!todo.length) return printNow(done, 'portal');
  todo.forEach(a => { const k = memKey(a) + a.fy; G.set(k, [...(G.get(k) || []), a]); });
  for (const l of G.values()) {
    const a = l[0]; let c = {}; try { c = JSON.parse(localStorage[memKey(a)]); } catch { }
    const items = freshPrices(c.items).filter(x => D.B[x.batch_id]?.q[a.shop_id] > 0);
    if (a.kind !== 'spray' && !items.length) throw new Error('For the chemical / trap list, first open "Bills from portal list" and enter which item each farmer gets. After that you can print from here.');
    jobs.push({ ids: l.map(a => a.id), kind: c.kind, date: D.today, max_acres: c.max, paid: c.paid ?? 1, items });
  }
  await billDlg(jobs, done, 'portal');
}
async function autoPage(m) {
  const list = (await api('applications?shop=' + shop)).filter(a => !a.invoice_id && !a.outside), G = new Map();
  for (const a of list) { const k = [a.shop_id, a.kind, a.fruit, a.round, a.fy].join('|'); G.has(k) ? G.get(k).push(a) : G.set(k, [a]); }
  put(m, h`<div class="card"><div class="row sp"><div><h2>1. Upload the list</h2><p class="muted">Choose the PDF saved from the portal. Farmers whose bill is already made are never billed again, even if the next PDF has them too.</p></div><button class="p" id="im">Upload PDF from portal</button><input type="file" id="pf" accept=".pdf" multiple hidden></div></div>
  ${G.size ? h`<div class="card"><h2>2. Choose the list</h2><div class="tabs" style="margin:0">${[...G].map(([k, l]) => h`<button data-g="${k}">${l[0].kind === 'spray' ? `${l[0].fruit}, ${l[0].round === 2 ? 'second' : 'first'} spray` : 'Chemical / trap'} ${l[0].fy}: ${l.length} bills<br><small>${l[0].shop_name}</small></button>`)}</div></div><div id="g"></div>` : h`<div class="card"><p class="empty">No bill is waiting. Upload a new list to make more.</p></div>`}`);
  $('#im').onclick = () => $('#pf').click(); $('#pf').onchange = guard(e => importDlg([...e.target.files]));
  const past = new Map(); for (const i of (await api('invoices?' + qs({ shop, kind: 'subsidy' }))).filter(i => i.application_id && i.status === 'active')) { const k = [i.date, i.shop_id, i.kind].join('|'); past.has(k) ? past.get(k).unshift(i) : past.set(k, [i]); }
  if (past.size) m.append(Object.assign(document.createElement('div'), { className: 'card', innerHTML: esc(h`<h2>Bills already made</h2>${table(['Date', 'Shop', 'Type', '-Bills', 'Numbers', ''], [...past.values()].slice(0, 12).map(l => h`<tr><td>${dmy(l[0].date)}</td><td>${l[0].shop_name}</td><td>${KIND[l[0].kind]}</td><td class="n">${l.length}</td><td>${l[0].number} to ${l.at(-1).number}</td><td><a class="btn s p" href="print.html?back=auto&id=${l.map(i => i.id)}">Print all</a></td></tr>`))}`) }));
  const open = key => {
    const L = G.get(key), a0 = L[0], spray = a0.kind === 'spray', mem = memKey(a0), off = new Set();
    let c; try { c = JSON.parse(localStorage[mem]); } catch { } c = { kind: 'chemical', items: [], paid: 1, ...c, date: D.today }; c.items = freshPrices(c.items);
    const inStock = () => D.batches.filter(x => x.q[a0.shop_id] > 0 && D.P[x.product_id].active && !(x.expiry && x.expiry < c.date) && (c.kind !== 'trap' || spray ? D.P[x.product_id].category !== 'Trap' : D.P[x.product_id].category === 'Trap'));
    $$('[data-g]').forEach(x => x.className = x.dataset.g === key ? 'on' : '');
    const draw = () => {
      const S = inStock(), trap = !spray && c.kind === 'trap', T = D.schemes.filter(s => s.kind === 'trap' && s.active); c.items = c.items.filter(x => S.some(b => b.id === x.batch_id)); c.max ??= trap ? 5 : Number(D.settings.chem_max);
      put($('#g'), h`<div class="card"><h2>3. Details, same for all these bills</h2>${spray ? '' : h`<div class="tabs">${[['chemical', 'Chemical bill'], ['trap', 'Trap bill']].map(([k, t]) => h`<button data-kd="${k}" class="${c.kind === k ? 'on' : ''}">${t}</button>`)}</div>`}
        <div class="row"><label class="f">Bill date<input type="date" data-c="date" value="${c.date}" max="${D.today}"></label>${spray ? '' : h`<label class="f">Most acres per farmer<input type="number" data-c="max" min="0" step="0.01" value="${c.max}"></label>`}<label class="c"><input type="checkbox" data-c="paid" ${c.paid ? 'checked' : ''}> Farmer has paid their share in cash</label></div>
        ${c.items.length ? table([spray ? 'Chemical used' : 'Item given', ...(trap ? ['Trap type'] : []), '-Quantity', 'For', ...(spray || trap ? [] : ['-Price with GST (₹)']), ''], c.items.map((x, i) => h`<tr><td><select data-i="${i}.batch_id">${S.map(b => h`<option value="${b.id}" ${b.id === x.batch_id ? 'selected' : ''}>${D.P[b.product_id].name}, batch ${b.batch_no}, ${b.q[a0.shop_id]} ${D.P[b.product_id].unit} left</option>`)}</select></td>${trap ? h`<td><select data-i="${i}.scheme_id">${T.map(s => h`<option value="${s.id}" ${s.id === x.scheme_id ? 'selected' : ''}>${s.name}</option>`)}</select></td>` : ''}<td class="n"><input type="number" min="0" step="0.0001" data-i="${i}.qty" value="${x.qty}" aria-label="Quantity"></td><td><select data-i="${i}.by"><option value="unit">each ${spray ? 'tree' : 'acre'}</option><option value="farmer" ${x.by === 'farmer' ? 'selected' : ''}>each farmer</option></select></td>${spray || trap ? '' : h`<td class="n"><input type="number" min="0" step="0.01" data-i="${i}.rate" value="${rs(x.rate)}" aria-label="Price"></td>`}<td><button class="s x" data-rx="${i}">Remove</button></td></tr>`)) : ''}
        <p>${S.length ? h`<button id="ad">${spray ? 'Add chemical used (optional)' : 'Add item'}</button>` : h`<small>${spray ? 'No chemical is in stock in this shop. Bills can still be made, but no chemical will be shown or reduced from stock.' : h`No ${trap ? 'trap' : 'chemical'} is in stock in this shop. Add it in <a href="#products">Products</a> and <a href="#stock">Stock</a> first.`}</small>`}</p>${!spray && !trap && c.items.length ? h`<p><small>Quantity per acre is rounded up to a full pack.</small></p>` : ''}</div>
        <div class="card"><div class="row sp"><h2>4. <span id="ct">${L.length - off.size}</span> farmers</h2><span class="row"><button id="ob">Already billed</button><button class="p" id="mk">Make bills</button></span></div><p class="muted">Remove the tick from anyone who should not get a bill now. If the ticked farmers got their bill before you used this app, press "Already billed": they will never be billed here, even from the next PDF.</p><div class="scroll">${table(['', 'Farmer', 'Father / husband', 'Mobile', 'Village', 'Panchayat', 'Block', spray ? '-Trees' : '-Acres'], L.map(a => h`<tr><td><input type="checkbox" data-a="${a.id}" aria-label="${a.name}" ${off.has(a.id) ? '' : 'checked'}></td><td>${a.name}</td><td>${a.father}</td><td>${a.mobile}</td><td>${a.village}</td><td>${a.panchayat}</td><td>${a.block}</td><td class="n">${a.approved}</td></tr>`))}</div></div>`);
      $$('[data-kd]').forEach(x => x.onclick = () => { c = { ...c, kind: x.dataset.kd, items: [], max: undefined }; draw(); });
      $$('[data-c]').forEach(x => x.onchange = () => { c[x.dataset.c] = x.type === 'checkbox' ? (x.checked ? 1 : 0) : x.type === 'number' ? Number(x.value) : x.value; if (x.type === 'date') draw(); });
      $$('[data-i]').forEach(x => x.onchange = () => { const [i, k] = x.dataset.i.split('.'), it = c.items[i]; it[k] = k === 'by' ? x.value : k === 'rate' ? paise(x.value) : Number(x.value); if (k === 'batch_id') { it.rate = it.scheme = priceOf(it.batch_id, true); draw(); } if (k === 'scheme_id') { it.qty = D.S[it.scheme_id].per_acre; draw(); } });
      $$('[data-rx]').forEach(x => x.onclick = () => { c.items.splice(x.dataset.rx, 1); draw(); });
      $$('[data-a]').forEach(x => x.onchange = () => { const id = Number(x.dataset.a); x.checked ? off.delete(id) : off.add(id); $('#ct').textContent = L.length - off.size; });
      if ($('#ad')) $('#ad').onclick = () => { c.items.push({ batch_id: S[0].id, qty: trap ? T[0].per_acre : spray ? '' : 1, by: 'unit', rate: priceOf(S[0].id, true), scheme: priceOf(S[0].id, true), scheme_id: trap ? T[0].id : null }); draw(); };
      $('#ob').onclick = () => { const ids = L.filter(a => !off.has(a.id)).map(a => a.id); if (!ids.length) return toast('Tick at least one farmer', true);
        dialog(`Mark ${ids.length} farmers as already billed?`, h`<p>${spray ? `${a0.fruit}, ${a0.round === 2 ? 'second' : 'first'} spray` : 'Chemical / trap'} ${a0.fy}, ${a0.shop_name}.</p><p>No bill will be made for them here. You can undo this in Portal farmer list.</p>`, async () => { const r = await api('application/outside', { ids, outside: 1 }); toast(`${r.n} farmers marked`); route(); }, 'Yes, already billed'); };
      $('#mk').onclick = guard(async () => {
        if (!spray && !c.items.length) throw new Error('First add the item given to the farmers'); if (c.items.some(x => !(x.qty > 0))) throw new Error('Enter the quantity');
        const o = { ids: L.filter(a => !off.has(a.id)).map(a => a.id), kind: c.kind, date: c.date, max_acres: c.max, paid: c.paid, items: c.items };
        await billDlg([o], [], 'auto', () => localStorage[mem] = JSON.stringify({ kind: c.kind, items: c.items, paid: c.paid, max: c.max }));
      });
    };
    draw();
  };
  $$('[data-g]').forEach(x => x.onclick = () => open(x.dataset.g)); if (G.size) open([...G.keys()][0]);
}
function portalDlg(i, done) {
  const d = dialog(`Portal status: ${i.number}`, h`<div class="grid">${Sel('Status', 'portal', Object.entries(PORTAL).map(([k, v]) => [k, v[0]]), i.portal)}<span id="rec" class="grid w2" style="grid-column:span 2">${F('Subsidy received (₹)', 'subsidy_received', rs(i.subsidy_received || i.subsidy), { t: 'number' })}${F('Received on', 'subsidy_on', i.subsidy_on || D.today, { t: 'date' })}</span>${F('Note (why sent back, TDS cut, etc.)', 'portal_note', i.portal_note, { w: 'w2' })}</div>`,
    async v => { await api('portal', { ...v, id: i.id, subsidy_received: paise(v.subsidy_received) }); toast('Status saved'); await done(); });
  const s = $('[name=portal]', d), f = () => $('#rec', d).style.display = s.value === 'paid' ? '' : 'none'; s.onchange = f; f();
}

// ---------- new bill ----------
async function billPage(m, a) {
  let b, old, touched = false; const [arg, id, want] = a;
  const blank = kind => ({ kind, shop_id: shop || Number(localStorage.lastShop) || 1, date: D.today, season: nowSeason(D.today), party: { district: D.shops[0].district }, application_no: '', acres: '', tal: 0, items: [], sprays: [], materials: [], pay_mode: 'Cash', note: '' });
  if (arg === 'edit' || arg === 'copy') {
    old = await api('invoice?id=' + id);
    b = { ...blank(old.kind), shop_id: old.shop_id, note: old.note, party: old.party.id || arg === 'edit' ? old.party : {}, acres: old.acres || '', tal: old.tal, application_no: old.application_no, date: old.date, season: old.season,
      items: old.items.filter(x => x.role === 'item').map(x => ({ batch_id: x.batch_id, scheme_id: x.scheme_id, qty: x.qty, rate: x.rate, disc: x.disc })), sprays: old.items.filter(x => x.role === 'service').map(x => ({ scheme_id: x.scheme_id, trees: x.qty })), materials: old.items.filter(x => x.role === 'material').map(x => ({ batch_id: x.batch_id, qty: x.qty })) };
    if (arg === 'edit') b.id = old.id; else { b.date = D.today; b.season = nowSeason(D.today); b.application_no = ''; if (old.subsidy) b.party = { village: old.party.village, panchayat: old.party.panchayat, block: old.party.block, district: old.party.district }; old = null; }
  } else if (arg === 'app') {
    const [x] = await api('applications?id=' + id); if (!x) throw new Error('This farmer is not in the list'); if (x.invoice_id) { location.hash = 'view/' + x.invoice_id; return; }
    const known = D.parties.find(p => p.dbt_reg === x.dbt_reg);
    b = { ...blank(x.kind === 'spray' ? 'spray' : want === 'chemical' ? 'chemical' : 'trap'), shop_id: x.shop_id, application_id: x.id, application_no: x.application_no, app: x, party: { ...known, ...Object.fromEntries(['name', 'father', 'mobile', 'dbt_reg', 'village', 'panchayat', 'block', 'district'].map(k => [k, x[k]])) } };
    if (x.kind === 'spray') { const s = D.schemes.find(s => s.kind === 'spray' && s.name.startsWith(`${x.fruit} - ${x.round === 2 ? 'second' : 'first'}`)); b.sprays = [{ scheme_id: s.id, trees: x.approved }]; } else b.acres = x.approved;
  } else b = blank(['trap', 'chemical', 'spray'].includes(arg) ? arg : 'normal');
  $('#title').textContent = b.id ? `Change bill ${old.number}` : 'New bill';
  const sub = () => b.kind !== 'normal';
  const TABS = { normal: 'Normal bill', trap: 'Trap subsidy bill', chemical: 'Chemical subsidy bill', spray: 'Spray subsidy bill' };
  const batchItems = trapOnly => () => D.batches.filter(x => D.P[x.product_id].active && x.q[b.shop_id] > 0 && !(x.expiry && x.expiry < b.date) && (!trapOnly || D.P[x.product_id].category === 'Trap') && (b.kind !== 'chemical' || D.P[x.product_id].category !== 'Trap')).map(x => ({ id: x.id, label: `${D.P[x.product_id].name}`, sub: `Batch ${x.batch_no}${x.expiry ? ', exp ' + dmy(x.expiry) : ''}, ${x.q[b.shop_id]} ${D.P[x.product_id].unit} left` }));
  const schemes = k => D.schemes.filter(s => s.kind === k && s.active);
  const calc = () => { const inter = !!(b.party.gstin && b.party.gstin.slice(0, 2) !== '10'), L = [];
    if (b.kind === 'normal') b.items.forEach(x => L.push(x._ = calcLine({ ...x, gst: D.P[D.B[x.batch_id]?.product_id]?.gst || 0, inter })));
    if (b.kind === 'trap') b.items.forEach(x => { const s = D.S[x.scheme_id]; L.push(x._ = { ...calcLine({ qty: x.qty, rate: s?.cost, gst: D.P[D.B[x.batch_id]?.product_id]?.gst || 0 }), subsidy: (s?.subsidy || 0) * (x.qty || 0) }); });
    if (b.kind === 'chemical') { b.items.forEach(x => L.push(x._ = calcLine({ ...x, gst: D.P[D.B[x.batch_id]?.product_id]?.gst || 0 }))); chemSubsidy(L, Number(b.acres), D.settings); }
    if (b.kind === 'spray') b.sprays.forEach(x => { const s = D.S[x.scheme_id]; L.push(x._ = { ...calcLine({ qty: x.trees, rate: s?.cost, gst: Number(D.settings.spray_gst) }), subsidy: (s?.subsidy || 0) * (x.trees || 0) }); });
    return sumLines(L); };
  const totals = () => { const t = calc(); [...b.items, ...b.sprays].forEach((x, i) => { const el = $(`[data-t="${i}"]`); if (el) el.textContent = inr(x._?.total); });
    put($('#tot'), h`${b.kind === 'spray' && !(t.cgst + t.igst) ? '' : h`<div><span>Before GST</span><span>${inr(t.taxable)}</span></div>${t.igst ? h`<div><span>IGST</span><span>${inr(t.igst)}</span></div>` : h`<div><span>CGST</span><span>${inr(t.cgst)}</span></div><div><span>SGST</span><span>${inr(t.sgst)}</span></div>`}`}${t.round_off ? h`<div><span>Round off</span><span>${inr(t.round_off)}</span></div>` : ''}${sub() ? h`<div><span>Bill total</span><b>${inr(t.total)}</b></div><div><span>Govt subsidy</span><span>- ${inr(t.subsidy)}</span></div>` : ''}<div class="big"><span>${sub() ? 'Farmer pays' : 'To pay'}</span><span>₹${inr(t.payable)}</span></div>`);
    if (!touched && $('#paid')) $('#paid').value = rs(t.payable) || '0'; };
  const inp = (path, v, o = '') => h`<input data-b="${path}" value="${v ?? ''}" ${new Raw(o)}>`;
  const pf = (l, k, w = '', o = '') => h`<label class="f ${w}">${l}${inp('party.' + k, b.party[k], o)}</label>`;
  const draw = () => {
    put(m, h`${b.id ? h`<div class="note info">You are changing bill ${old.number}. The bill number stays the same and stock is corrected automatically.</div>` : b.app ? h`<div class="note info">From the portal list: ${b.app.name}, ${b.app.approved} ${b.app.kind === 'spray' ? 'trees' : 'acres'} approved (${b.app.fy}). Add the ${b.app.kind === 'spray' ? 'chemical used' : b.kind}, check and save.</div>${b.app.kind === 'spray' ? '' : h`<div class="tabs">${['trap', 'chemical'].map(k => h`<button data-k="${k}" class="${b.kind === k ? 'on' : ''}">${TABS[k]}</button>`)}</div>`}` : h`<div class="tabs">${Object.keys(TABS).map(k => h`<button data-k="${k}" class="${b.kind === k ? 'on' : ''}">${TABS[k]}</button>`)}</div>`}<div id="msg"></div>
    <div class="two"><div><div class="card"><div class="grid"><label class="f">Shop<select data-b="shop_id" ${b.id || b.app ? 'disabled' : ''}>${shopOpts().map(([v, t]) => h`<option value="${v}" ${v === b.shop_id ? 'selected' : ''}>${t}</option>`)}</select></label><label class="f">Bill date${inp('date', b.date, 'type="date"')}</label><label class="f">Season<select data-b="season">${seasonOpts(b, old)}</select></label>${sub() ? h`<label class="f">Application number${inp('application_no', b.application_no)}</label>` : ''}</div></div>
    <div class="card"><h2>${sub() ? 'Farmer' : 'Customer'}</h2><div class="grid"><label class="f w2">Find saved ${sub() ? 'farmer' : 'customer'}<span id="pp"></span></label>${pf(sub() ? 'Farmer name' : 'Name (empty for cash customer)', 'name')}${pf('Mobile', 'mobile', '', 'inputmode="numeric" maxlength="10"')}
      ${sub() ? h`${pf('DBT registration', 'dbt_reg', '', 'inputmode="numeric" maxlength="20"')}${pf('Father / husband', 'father')}${pf('Village', 'village')}${pf('Panchayat', 'panchayat')}${pf('Block', 'block')}${pf('District', 'district')}` : h`${pf('Village / address', 'village')}${pf('GSTIN (only for business)', 'gstin', '', 'maxlength="15"')}`}</div></div>
    ${b.kind === 'chemical' ? h`<div class="card"><h2>Land</h2><label class="f">Acres${inp('acres', b.acres, 'type="number" step="0.01" min="0" data-n="1"')}</label><p><small>Subsidy is ${D.settings.chem_pct}% of the bill, at most ₹${rs(D.settings.chem_acre)} per acre. Limit ${D.settings.chem_max} acres.</small></p></div>` : ''}
    ${b.kind === 'trap' ? h`<div class="card"><h2>Land</h2><div class="row"><label class="f">Acres${inp('acres', b.acres, 'type="number" step="0.01" min="0" data-n="1"')}</label><label class="c"><input type="checkbox" data-b="tal" ${b.tal ? 'checked' : ''}> Tal area (limit 10 acres, otherwise 5)</label></div></div>` : ''}
    ${b.kind === 'spray' ? h`<div class="card"><h2>Spraying</h2>${b.sprays.length ? table(['Fruit and spray', '-Trees', '-Rate', '-Subsidy', '-Total', ''], b.sprays.map((x, i) => { const s = D.S[x.scheme_id]; return h`<tr><td><select data-b="sprays.${i}.scheme_id" data-r="1">${schemes('spray').map(o => h`<option value="${o.id}" ${o.id === x.scheme_id ? 'selected' : ''}>${o.name}</option>`)}</select><small>Limit ${s.max_trees} trees per farmer</small></td><td class="n">${inp(`sprays.${i}.trees`, x.trees, 'type="number" min="1" step="1" data-n="1"')}</td><td class="n">${inr(s.cost)}</td><td class="n">${inr(s.subsidy)}</td><td class="n" data-t="${i}"></td><td><button class="s x" data-del="sprays.${i}">Remove</button></td></tr>`; })) : ''}<p><button id="addspray">Add fruit / spray</button></p></div>
      <div class="card"><h2>Chemicals used (reduces stock, no extra charge)</h2>${b.materials.length ? table(['Chemical', 'Batch', '-Quantity used', ''], b.materials.map((x, i) => { const t = D.B[x.batch_id], p = D.P[t.product_id]; return h`<tr><td>${p.name}</td><td>${t.batch_no}</td><td class="n">${inp(`materials.${i}.qty`, x.qty, 'type="number" step="0.001" min="0" data-n="1"')} ${p.unit}</td><td><button class="s x" data-del="materials.${i}">Remove</button></td></tr>`; })) : ''}<div id="addmat" style="max-width:480px;margin-top:10px"></div></div>` : h`
      <div class="card"><h2>Items</h2>${b.items.length ? b.kind === 'trap' ? table(['Stock item', 'Subsidy trap type', '-Sets', '-Total', ''], b.items.map((x, i) => { const t = D.B[x.batch_id], p = D.P[t.product_id], s = D.S[x.scheme_id]; return h`<tr><td>${p.name}<br><small>Batch ${t.batch_no}, GST ${p.gst}%</small></td><td><select data-b="items.${i}.scheme_id" data-r="1"><option value="">Choose trap type</option>${schemes('trap').map(o => h`<option value="${o.id}" ${o.id === x.scheme_id ? 'selected' : ''}>${o.name}</option>`)}</select>${s ? h`<small>Rate ₹${rs(s.cost)}, subsidy ₹${rs(s.subsidy)}, ${s.per_acre} sets per acre</small>` : ''}</td><td class="n">${inp(`items.${i}.qty`, x.qty, 'type="number" min="1" step="1" data-n="1"')}</td><td class="n" data-t="${i}"></td><td><button class="s x" data-del="items.${i}">Remove</button></td></tr>`; }))
        : table(['Item', '-Qty', '-Price with GST', '-Discount', '-Total', ''], b.items.map((x, i) => { const t = D.B[x.batch_id], p = D.P[t.product_id]; return h`<tr><td>${p.name}<br><small>Batch ${t.batch_no}, GST ${p.gst}%, ${t.q[b.shop_id] || 0} ${p.unit} in stock${mrpOf(t) ? h`<br>MRP ₹${rs(mrpOf(t))}` : ''}${p.sale_price ? h`${mrpOf(t) ? ', ' : h`<br>`}scheme price ₹${rs(p.sale_price)}` : ''}</small></td><td class="n">${inp(`items.${i}.qty`, x.qty, 'type="number" step="0.001" min="0" data-n="1"')}</td><td class="n">${inp(`items.${i}.rate`, rs(x.rate), 'type="number" step="0.01" min="0" data-m="1"')}</td><td class="n">${inp(`items.${i}.disc`, rs(x.disc), 'type="number" step="0.01" min="0" data-m="1"')}</td><td class="n" data-t="${i}"></td><td><button class="s x" data-del="items.${i}">Remove</button></td></tr>`; })) : ''}<div id="additem" style="max-width:480px;margin-top:10px"></div>${b.kind === 'trap' ? h`<p><small>Only products with category "Trap" and stock in this shop are shown.</small></p>` : ''}</div>`}
    <div class="card"><label class="f">Note on bill (optional)${inp('note', b.note)}</label></div></div>
    <div class="card sum"><h2>Total</h2><div id="tot" style="display:block"></div>${b.id ? '' : h`<div style="gap:10px;margin-top:10px"><label class="f">Paid now (₹)<input id="paid" type="number" step="0.01" min="0" value="${touched ? rs(b.paid) || '0' : ''}"></label><label class="f">By<select data-b="pay_mode">${MODES.map(x => h`<option ${x === b.pay_mode ? 'selected' : ''}>${x}</option>`)}</select></label></div>`}<button class="p" id="save">${b.id ? 'Save changes' : 'Save and print'}</button></div></div>`);
    combo($('#pp'), { placeholder: 'Name, mobile or DBT number', value: b.party.id ? b.party.name : '', items: () => D.parties.filter(p => sub() ? p.type === 'farmer' : p.type !== 'supplier').map(p => ({ id: p.id, label: p.name, sub: [p.dbt_reg, p.mobile, p.village].filter(Boolean).join(', ') })), pick: i => { b.party = { ...D.parties.find(p => p.id === i.id) }; draw(); } });
    const add = (el, ph, trap, fn) => { if ($(el)) combo($(el), { placeholder: ph, items: batchItems(trap), pick: i => { fn(i.id); draw(); setTimeout(() => $$(`${el === '#addmat' ? '[data-b^="materials"]' : '[data-b$=".qty"]'}[data-b$=".qty"]`).at(-1)?.focus(), 0); } }); };
    add('#additem', 'Add item: type product name or batch', b.kind === 'trap', id => b.items.push({ batch_id: id, qty: b.kind === 'trap' ? '' : 1, rate: priceOf(id, b.kind === 'chemical'), disc: 0 }));
    add('#addmat', 'Add chemical used', false, id => b.materials.push({ batch_id: id, qty: '' }));
    if ($('#addspray')) $('#addspray').onclick = () => { const s = schemes('spray').find(s => !b.sprays.some(x => x.scheme_id === s.id)); if (s) { b.sprays.push({ scheme_id: s.id, trees: '' }); draw(); } };
    $$('[data-k]').forEach(x => x.onclick = () => { b = { ...b, kind: x.dataset.k, items: [], sprays: [], materials: [] }; draw(); });
    $$('[data-del]').forEach(x => x.onclick = () => { const [k, i] = x.dataset.del.split('.'); b[k].splice(i, 1); draw(); });
    $$('[data-b]').forEach(x => x.addEventListener(x.tagName === 'SELECT' || x.type === 'checkbox' ? 'change' : 'input', () => {
      const ks = x.dataset.b.split('.'), last = ks.pop(), o = ks.reduce((o, k) => o[k], b);
      o[last] = x.type === 'checkbox' ? (x.checked ? 1 : 0) : x.dataset.m ? paise(x.value) : x.dataset.n || /_id$/.test(last) ? (x.value === '' ? '' : Number(x.value)) : x.value;
      if (last === 'date' && x.value) { b.season = nowSeason(x.value); put($('[data-b=season]'), seasonOpts(b, old)); }
      if (last === 'shop_id') { b.items = []; b.materials = []; draw(); } else if (x.dataset.r) draw(); else totals();
    }));
    if ($('#paid')) $('#paid').oninput = e => { touched = true; b.paid = paise(e.target.value); };
    $('#save').onclick = guard(() => save(false)); totals();
  };
  const save = async force => {
    const btn = $('#save'); btn.disabled = true; $('#msg').innerHTML = '';
    try {
      const paid = $('#paid') ? paise($('#paid').value) : 0, strip = l => l.map(({ _, ...x }) => x);
      const r = await api('invoice', { ...b, app: undefined, items: strip(b.items), sprays: strip(b.sprays), paid, force });
      localStorage.lastShop = b.shop_id; toast('Bill saved'); if (b.id) location.hash = 'view/' + r.id; else location.href = `print.html?now=1&back=view/${r.id}&id=${r.id}`;
    } catch (e) {
      put($('#msg'), e.warnings ? h`<div class="note"><b>Check before saving:</b><ul>${e.warnings.map(w => h`<li>${w}</li>`)}</ul><p><button id="go">I have checked, save the bill</button></p></div>` : h`<div class="note bad">${e.message}</div>`);
      if ($('#go')) $('#go').onclick = guard(() => save(true)); $('#msg').scrollIntoView({ block: 'center' });
    } finally { btn.disabled = false; }
  };
  draw();
}

// ---------- one bill ----------
const upload = async (owner_type, owner_id, kind, file) => { if (hostedSignIn === 'hosted' && file.size > 4 * 1024 * 1024) throw new Error('Vercel uploads are limited to 4 MB'); const r = await fetch('/api/file?' + qs({ owner_type, owner_id, kind, name: file.name }), { method: 'POST', body: file }); const j = await r.json(); if (!r.ok) throw new Error(j.error); };
const fileRow = (label, kind, files) => h`<tr><td>${label}</td><td>${files.filter(f => f.kind === kind).map(f => h`<a href="/files/${f.id}" target="_blank">${f.name}</a> <button class="s x" data-fd="${f.id}">Remove</button><br>`)}</td><td><input type="file" data-fu="${kind}" accept=".pdf,.jpg,.jpeg,.png,.webp" aria-label="Add ${label}"></td></tr>`;
const bindFiles = (type, id, again) => { on('[data-fu]', 'change', async e => { if (!e.target.files[0]) return; await upload(type, id, e.target.dataset.fu, e.target.files[0]); toast('File added'); await again(); }); on('[data-fd]', 'click', async e => { if (!confirm('Remove this file?')) return; await api('file/remove', { id: e.currentTarget.dataset.fd }); await again(); }); };
async function viewPage(m, [id]) {
  const i = await api('invoice?id=' + id), again = () => viewPage(m, [id]), live = i.status === 'active', bal = i.payable - i.paid, lock = ['approved', 'paid'].includes(i.portal);
  $('#title').textContent = `Bill ${i.number}`;
  put(m, h`${live ? '' : h`<div class="note bad">Cancelled: ${i.cancel_reason}</div>`}${lock ? h`<div class="note info">Approved on the portal, so this bill cannot be changed.</div>` : ''}
  <div class="card"><div class="row"><a class="btn p" href="print.html?id=${i.id}" target="_blank">Print / save PDF</a>${live && !lock && i.kind !== 'transfer' ? h`<a class="btn" href="#bill/edit/${i.id}">Change</a>` : ''}${i.kind !== 'transfer' ? h`<a class="btn" href="#bill/copy/${i.id}">Copy as new bill</a>` : ''}${live && !lock ? h`<button class="x" id="cancel">Cancel bill</button>` : ''}</div></div>
  <div class="two"><div><div class="card"><div class="row sp"><h2>${i.party.name}</h2><span>${KIND[i.kind]} ${tag(live ? i.portal : '')}</span></div><p class="muted">${[i.party.father && 'S/o, W/o ' + i.party.father, i.party.mobile, i.party.dbt_reg && 'DBT ' + i.party.dbt_reg, i.application_no && 'Application ' + i.application_no, i.party.village, i.party.block, i.party.district, i.party.gstin].filter(Boolean).join(', ')}<br>${i.shop.name}, ${dmy(i.date)}, ${i.season} ${i.fy}${i.acres ? `, ${i.acres} acres` : ''}${i.revised ? `, changed ${i.revised} time(s)` : ''}</p>
    <div class="scroll">${table(['Item', 'Batch', '-Qty', '-Rate', '-GST %', '-Total', ...(i.subsidy ? ['-Subsidy'] : [])], i.items.map(x => h`<tr><td>${x.description}${x.role === 'material' ? h` <span class="tag">Used in spray</span>` : ''}</td><td>${x.batch_no}</td><td class="n">${x.qty} ${x.unit}</td><td class="n">${x.role === 'material' ? '' : inr(x.rate)}</td><td class="n">${x.role === 'material' ? '' : x.gst}</td><td class="n">${x.role === 'material' ? '' : inr(x.total)}</td>${i.subsidy ? h`<td class="n">${x.subsidy ? inr(x.subsidy) : ''}</td>` : ''}</tr>`))}</div></div>
    ${i.portal && live ? h`<div class="card"><div class="row sp"><h2>For the portal</h2><button id="ps">Update status</button></div><ol><li>Print the bill. You and the farmer both sign it.</li><li>Upload the signed bill and geo-tagged photo on the portal within 24 hours.</li><li>Keep a copy of both here.</li></ol>${table(['', 'File', 'Add'], [fileRow('Signed bill', 'signed', i.files), fileRow('Geo-tagged photo', 'photo', i.files)])}</div>` : ''}</div>
  <div class="card sum"><h2>Money</h2><div><span>Bill total</span><span>${inr(i.total)}</span></div>${i.subsidy ? h`<div><span>Govt subsidy</span><span>- ${inr(i.subsidy)}</span></div>` : ''}<div><span>To pay</span><b>${inr(i.payable)}</b></div>${i.payments.map(p => h`<div><span>${dmy(p.date)} ${p.mode}</span><span>${inr(p.amount)} <a href="#" data-pr="${p.id}" aria-label="Remove payment">✕</a></span></div>`)}<div class="big"><span>Balance</span><span>₹${inr(live ? bal : 0)}</span></div>${live && bal > 0 ? h`<button id="pay">Add payment</button>` : ''}</div></div>`);
  bindFiles('invoice', i.id, again); if ($('#ps')) $('#ps').onclick = () => portalDlg(i, again);
  on('[data-pr]', 'click', async e => { e.preventDefault(); if (!confirm('Remove this payment entry?')) return; await api('payment/remove', { id: e.currentTarget.dataset.pr }); await again(); });
  if ($('#pay')) $('#pay').onclick = () => dialog('Add payment', h`<div class="grid">${F('Amount (₹)', 'amount', rs(bal), { t: 'number', req: 1 })}${F('Date', 'date', D.today, { t: 'date' })}${Sel('By', 'mode', MODES.map(x => [x, x]), 'Cash')}</div>`, async v => { await api('payment', { ...v, invoice_id: i.id, amount: paise(v.amount) }); toast('Payment saved'); await again(); });
  if ($('#cancel')) $('#cancel').onclick = () => dialog(`Cancel bill ${i.number}?`, h`<p>The stock goes back${i.kind === 'transfer' ? ' to the first shop' : ''}. The bill number stays in your records as cancelled, as GST needs.</p>${F('Reason', 'reason', '', { req: 1 })}`, async v => { await api('invoice/cancel', { id: i.id, reason: v.reason }); await load(); toast('Bill cancelled'); await again(); }, 'Cancel this bill');
}

// ---------- purchase ----------
async function purchasePage(m, [arg]) {
  const old = Number(arg) ? await api('purchase?id=' + arg) : null, ro = old && (old.status === 'cancelled' || old.transfer_invoice_id);
  const p = old ? { ...old, items: old.items } : { shop_id: shop || 1, date: D.today, status: arg === 'order' ? 'ordered' : 'received', bill_no: '', note: '', supplier: {}, items: [] };
  $('#title').textContent = old ? (old.status === 'ordered' ? 'Purchase order' : `Purchase ${old.bill_no}`) : arg === 'order' ? 'New purchase order' : 'Enter supplier bill';
  const tot = () => { const inter = p.supplier.state && p.supplier.state !== '10', L = p.items.map(x => calcLine({ ...x, inter, mode: 'excl' })); L.forEach((l, i) => { const e = $(`[data-t="${i}"]`); if (e) e.textContent = inr(l.total); }); const t = sumLines(L); put($('#tot'), h`<div><span>Before GST</span><span>${inr(t.taxable)}</span></div><div><span>GST</span><span>${inr(t.cgst + t.sgst + t.igst)}</span></div><div><span>Round off</span><span>${inr(t.round_off)}</span></div><div class="big"><span>Total</span><span>₹${inr(t.total)}</span></div>`); };
  const draw = () => {
    const I = (i, k, v, o) => h`<input data-i="${i}" data-f="${k}" value="${v ?? ''}" ${new Raw(o || '')}>`;
    put(m, h`${old?.transfer_invoice_id ? h`<div class="note info">This came from a shop transfer. <a href="#view/${old.transfer_invoice_id}">Open the transfer bill</a></div>` : ''}<div id="msg"></div><fieldset ${ro ? 'disabled' : ''} style="border:0;padding:0;margin:0;min-width:0"><div class="card"><div class="grid"><label class="f">Goods for shop<select id="sh">${shopOpts().map(([v, t]) => h`<option value="${v}" ${v === p.shop_id ? 'selected' : ''}>${t}</option>`)}</select></label><label class="f w2">Supplier<span id="sup"></span></label><label class="f">Supplier bill no.<input id="bn" value="${p.bill_no}"></label><label class="f">Date<input id="dt" type="date" value="${p.date}"></label></div><p><button class="s" id="ns" type="button">Add new supplier</button></p></div>
    <div class="card"><h2>Products</h2><div class="scroll">${p.items.length ? table(['Product', 'Batch and expiry', '-Qty', '-Free', '-Rate without GST', '-Discount', '-GST %', '-Total', '-MRP', '-Scheme price', ''], p.items.map((x, i) => h`<tr><td>${D.P[x.product_id].name}</td><td>${I(i, 'batch_no', x.batch_no, 'placeholder="Batch no." style="width:100%;margin-bottom:4px"')}${I(i, 'expiry', x.expiry, 'type="date" aria-label="Expiry"')}</td><td>${I(i, 'qty', x.qty, 'type="number" step="0.001" min="0"')}</td><td>${I(i, 'free', x.free, 'type="number" step="0.001" min="0"')}</td><td>${I(i, 'rate', rs(x.rate), 'type="number" step="0.01" min="0"')}</td><td>${I(i, 'disc', rs(x.disc), 'type="number" step="0.01" min="0"')}</td><td>${I(i, 'gst', x.gst, 'type="number" step="0.01" min="0"')}</td><td class="n" data-t="${i}"></td><td>${I(i, 'mrp', rs(x.mrp), 'type="number" step="0.01" min="0"')}</td><td>${D.P[x.product_id].category === 'Trap' ? h`<small>Govt rate</small>` : I(i, 'sale_price', rs(x.sale_price), 'type="number" step="0.01" min="0"')}</td><td>${ro ? '' : h`<button class="s x" type="button" data-del="${i}" aria-label="Remove" title="Remove">✕</button>`}</td></tr>`)) : ''}</div>${p.items.length ? h`<p><small>MRP and scheme price include GST. Scheme bills use the scheme price. A normal bill starts at the MRP and you can lower it there.</small></p>` : ''}${ro ? '' : h`<div class="row" style="margin-top:10px"><div id="ai" style="width:400px"></div><button type="button" id="np">Add new product</button></div>`}</div></fieldset>
    <div class="two"><div class="card"><h2>Files</h2>${old ? table(['', 'File', 'Add'], [fileRow('Supplier bill', 'bill', old.files), fileRow('Purchase order', 'order', old.files)]) : h`<table><tbody><tr><td>${p.status === 'ordered' ? 'Purchase order' : 'Supplier bill'} (PDF or photo)</td><td><input type="file" id="nf" accept=".pdf,.jpg,.jpeg,.png,.webp"></td></tr></tbody></table>`}</div>
    <div class="card sum"><div id="tot" style="display:block"></div>${ro ? '' : p.status === 'ordered' ? h`<button id="so">Save order</button><button class="p" id="sr">Goods received, add to stock</button>` : h`<button class="p" id="sr">${old ? 'Save changes' : 'Save and add to stock'}</button>`}${old && !ro ? h`<button class="x" id="cx">Cancel this ${old.status === 'ordered' ? 'order' : 'purchase'}</button>` : ''}</div></div>`);
    tot(); if (old) bindFiles('purchase', old.id, async () => { old.files = (await api('purchase?id=' + old.id)).files; draw(); }); if (ro) return;
    const setSup = id => { p.supplier_id = id; p.supplier = D.parties.find(x => x.id === id); draw(); };
    combo($('#sup'), { placeholder: 'Search supplier', value: p.supplier?.name || '', items: () => D.parties.filter(x => x.type === 'supplier').map(x => ({ id: x.id, label: x.name, sub: x.gstin || x.mobile })), pick: i => setSup(i.id) });
    const addP = id => { p.items.push({ product_id: id, batch_no: '', expiry: '', qty: '', free: 0, rate: D.P[id].purchase_price, disc: 0, gst: D.P[id].gst, mrp: D.P[id].mrp, sale_price: D.P[id].sale_price }); draw(); };
    combo($('#ai'), { placeholder: 'Add product: type name', items: () => D.products.filter(x => x.active).map(x => ({ id: x.id, label: x.name, sub: x.manufacturer })), pick: i => addP(i.id) });
    $('#np').onclick = () => productDlg({}, addP); $('#ns').onclick = () => partyDlg({ type: 'supplier' }, setSup);
    $('#sh').onchange = e => p.shop_id = Number(e.target.value); $('#bn').oninput = e => p.bill_no = e.target.value; $('#dt').oninput = e => p.date = e.target.value;
    $$('[data-i]').forEach(x => x.oninput = () => { const k = x.dataset.f; p.items[x.dataset.i][k] = ['rate', 'disc', 'mrp', 'sale_price'].includes(k) ? paise(x.value) : ['qty', 'free', 'gst'].includes(k) ? Number(x.value) : x.value; tot(); });
    $$('[data-del]').forEach(x => x.onclick = () => { p.items.splice(x.dataset.del, 1); draw(); });
    const save = status => guard(async () => { try { const f = $('#nf')?.files[0], r = await api('purchase', { id: old?.id, shop_id: p.shop_id, supplier_id: p.supplier_id, status, bill_no: p.bill_no, date: p.date, note: p.note, items: p.items }); if (f) await upload('purchase', r.id, status === 'ordered' ? 'order' : 'bill', f); await load(); toast(status === 'ordered' ? 'Order saved' : 'Saved, stock updated'); location.hash = 'purchases'; } catch (e) { put($('#msg'), h`<div class="note bad">${e.message}</div>`); $('#msg').scrollIntoView({ block: 'center' }); } });
    if ($('#so')) $('#so').onclick = save('ordered'); $('#sr').onclick = save('received');
    if ($('#cx')) $('#cx').onclick = guard(async () => { if (!confirm('Cancel this? Stock from it will be taken out.')) return; await api('purchase/cancel', { id: old.id }); await load(); toast('Cancelled'); location.hash = 'purchases'; });
  };
  draw();
}

// ---------- transfer ----------
function transferPage(m) {
  const t = { from: 1, to: 2, date: D.today, items: [] };
  const draw = () => {
    put(m, h`<div class="note info">Your shops have different GST numbers, so moving goods makes a GST bill from one shop and a purchase in the other. Both are done for you.</div><div id="msg"></div><div class="card"><div class="grid"><label class="f">From<select id="fr">${shopOpts().map(([v, x]) => h`<option value="${v}" ${v === t.from ? 'selected' : ''}>${x}</option>`)}</select></label><label class="f">To<input disabled value="${D.shops.find(s => s.id === t.to).name}"></label><label class="f">Date<input id="dt" type="date" value="${t.date}"></label></div></div>
    <div class="card">${t.items.length ? table(['Item', 'Batch', '-In stock', '-Quantity', '-Rate without GST', ''], t.items.map((x, i) => { const b = D.B[x.batch_id]; return h`<tr><td>${D.P[b.product_id].name}</td><td>${b.batch_no}</td><td class="n">${b.q[t.from]}</td><td><input data-i="${i}" data-f="qty" type="number" step="0.001" min="0" value="${x.qty}"></td><td><input data-i="${i}" data-f="rate" type="number" step="0.01" min="0" value="${rs(x.rate)}"></td><td><button class="s x" data-del="${i}">Remove</button></td></tr>`; })) : ''}<div id="ai" style="max-width:480px;margin:10px 0"></div><button class="p" id="go">Move stock</button></div>`);
    combo($('#ai'), { placeholder: 'Add item to move', items: () => D.batches.filter(b => b.q[t.from] > 0 && !t.items.some(x => x.batch_id === b.id)).map(b => ({ id: b.id, label: D.P[b.product_id].name, sub: `Batch ${b.batch_no}, ${b.q[t.from]} left` })), pick: i => { t.items.push({ batch_id: i.id, qty: '', rate: D.P[D.B[i.id].product_id].purchase_price }); draw(); } });
    $('#fr').onchange = e => { t.from = Number(e.target.value); t.to = D.shops.find(s => s.id !== t.from).id; t.items = []; draw(); }; $('#dt').oninput = e => t.date = e.target.value;
    $$('[data-i]').forEach(x => x.oninput = () => t.items[x.dataset.i][x.dataset.f] = x.dataset.f === 'rate' ? paise(x.value) : Number(x.value)); $$('[data-del]').forEach(x => x.onclick = () => { t.items.splice(x.dataset.del, 1); draw(); });
    $('#go').onclick = guard(async () => { try { const r = await api('transfer', { ...t, season: seasonOf(t.date) }); await load(); toast('Stock moved'); location.hash = 'view/' + r.id; } catch (e) { put($('#msg'), h`<div class="note bad">${e.message}</div>`); } });
  };
  draw();
}

// ---------- reports, settings ----------
function reportsPage(m) {
  const y = D.today.slice(0, 7), prev = new Date(Date.UTC(+y.slice(0, 4), +y.slice(5) - 2, 1)).toISOString().slice(0, 7), end = x => `${x}-${new Date(Date.UTC(+x.slice(0, 4), +x.slice(5), 0)).getUTCDate()}`;
  put(m, h`<div class="card"><h2>Season report</h2><p class="muted">Every bill of the season in one Excel file: summary, all bills, subsidy register and item details.</p><form class="row" id="r1">${Sel('Shop', 'shop', shopOpts(true), shop)}${Sel('Year', 'fy', fys().map(f => [f, f]), fyOf(D.today))}${Sel('Season', 'season', [['', 'All seasons'], ...allSeasons().map(s => [s.name, `${s.name} (${months(s)})`])], seasonOf(D.today, allSeasons()))}<button class="p">Download Excel</button></form></div>
  <div class="card"><h2>GST details</h2><p class="muted">GSTR-1 and GSTR-3B figures for you or your CA to file. One shop at a time, because each has its own GSTIN.</p><form class="row" id="r2">${Sel('Shop', 'shop', shopOpts(), shop || 1)}${F('From month', 'a', prev, { t: 'month', req: 1 })}${F('To month', 'b', prev, { t: 'month', req: 1 })}<button>Show</button><button class="p" value="x">Download Excel</button></form><div id="gst"></div></div>
  <div class="card"><h2>Stock register</h2><p class="muted">Opening, in, out and closing for every batch, plus every movement.</p><form class="row" id="r3">${Sel('Shop', 'shop', shopOpts(true), shop)}${F('From', 'from', fyOf(D.today).slice(0, 4) + '-04-01', { t: 'date', req: 1 })}${F('To', 'to', D.today, { t: 'date', req: 1 })}<button class="p">Download Excel</button></form></div>`);
  const v = e => Object.fromEntries(new FormData(e.target)), go = (k, o) => { location.href = `/export/${k}?` + qs(o); toast('Excel is downloading'); };
  $('#r1').onsubmit = e => { e.preventDefault(); go('season', v(e)); }; $('#r3').onsubmit = e => { e.preventDefault(); go('stock', v(e)); };
  $('#r2').onsubmit = guard(async e => { const f = v(e), o = { shop: f.shop, from: f.a + '-01', to: end(f.b) }; if (o.from > o.to) throw new Error('From month must be before To month'); if (e.submitter?.value === 'x') return go('gst', o); const g = await api('gst?' + qs(o)), R = (n, x) => h`<tr><td>${n}</td><td class="n">${inr(x.taxable)}</td><td class="n">${inr(x.cgst)}</td><td class="n">${inr(x.sgst)}</td><td class="n">${inr(x.igst)}</td></tr>`; put($('#gst'), h`<br>${table([`${g.bills} bills`, '-Taxable', '-CGST', '-SGST', '-IGST'], [R('Sales with GST', g.out), R('Sales without GST (nil / exempt)', { taxable: g.exempt }), R('Input credit on purchases', g.itc)])}`); });
}
function settingsPage(m) {
  put(m, h`${D.shops.map(s => h`<form class="card" data-s="${s.id}"><h2>${s.name}</h2><div class="grid">${F('Shop name on bill', 'name', s.name, { req: 1, w: 'w2' })}${F('GSTIN', 'gstin', s.gstin, { a: 'maxlength="15"' })}${F('Phone', 'phone', s.phone)}${F('Address', 'address', s.address, { w: 'w2' })}${F('Block', 'block', s.block)}${F('District', 'district', s.district)}${F('PIN', 'pin', s.pin)}${F('Email', 'email', s.email)}${F('Pesticide licence no.', 'pest_licence', s.pest_licence)}${F('Other licence no.', 'other_licence', s.other_licence)}${F('Bank name (for subsidy)', 'bank_name', s.bank_name)}${F('Account number', 'bank_ac', s.bank_ac)}${F('IFSC', 'bank_ifsc', s.bank_ifsc)}${F('Bill prefix', 'prefix', s.prefix, { a: 'maxlength="4"' })}${F('Next normal bill starts at', 'start_n', s.start_n, { t: 'number', step: 1 })}${F('Next subsidy bill starts at', 'start_s', s.start_s, { t: 'number', step: 1 })}</div><p><small>If you already made bills this year, set the "starts at" numbers so numbering continues. They only move numbers forward.</small></p><button class="p">Save ${s.name}</button></form>`)}
  ${D.settings.seasons ? h`<div class="card"><h2>Seasons ${fyOf(D.today)}</h2><p class="muted">Close a season when its work is over. No new bill can then be made in it. Old bills and reports stay, and it opens again by itself next April.</p><div class="scroll">${table(['Season', 'Months', 'Status', ''], allSeasons().map(s => { const c = isClosed(s.name, fyOf(D.today)); return h`<tr><td><b>${s.name}</b></td><td>${months(s)}</td><td><span class="tag ${c ? '' : 'ok'}">${c ? 'Closed' : 'Open'}</span>${s.name === nowSeason(D.today) ? h` <span class="tag warn">Used today</span>` : ''}</td><td><button class="s" data-sn="${s.name}" data-ac="${c ? 'open' : 'close'}">${c ? 'Open again' : 'Close season'}</button> ${SEASONS.some(x => x.name === s.name) ? '' : h`<button class="s x" data-sn="${s.name}" data-ac="remove" aria-label="Remove ${s.name}">✕</button>`}</td></tr>`; }))}</div>
  <form class="row" id="sf" style="margin-top:14px">${F('New season name', 'name', '', { req: 1, a: 'maxlength="30"' })}${Sel('From month', 'a', MON.map((x, i) => [i + 1, x]), Number(D.today.split('-')[1]))}${Sel('To month', 'b', MON.map((x, i) => [i + 1, x]), Number(D.today.split('-')[1]))}<button class="p">Add season</button></form><p><small>If two open seasons share a month, new bills use the one added last. You can change it on a single bill.</small></p></div>` : ''}
  <div class="card"><h2>Government subsidy rates 2026-27</h2><p class="muted">From the Bihar Plant Protection guidelines of 14 and 17 August 2026. Change them when new rates come. Old bills keep their old rates.</p><div class="scroll">${table(['Item', '-Full rate', '-Subsidy', '-Farmer pays', '-Limit', ''], D.schemes.map(s => h`<tr><td>${s.name}<br><small>${s.name_hi}</small></td><td class="n">${inr(s.cost)}</td><td class="n">${inr(s.subsidy)}</td><td class="n">${inr(s.cost - s.subsidy)}</td><td class="n">${s.kind === 'trap' ? s.per_acre + ' per acre' : s.max_trees + ' trees'}</td><td><button class="s" data-e="${s.id}">Edit</button></td></tr>`))}</div></div>
  <div class="card"><h2>Chemical subsidy rule</h2><form id="cr"><div class="grid">${F('Subsidy % of bill', 'chem_pct', D.settings.chem_pct, { t: 'number', req: 1 })}${F('At most, per acre (₹)', 'chem_acre', rs(D.settings.chem_acre), { t: 'number', req: 1 })}${F('Acre limit', 'chem_max', D.settings.chem_max, { t: 'number', req: 1 })}</div><p><small>The app gives whichever is less: the % of the bill, or the per-acre amount.</small></p><button>Save</button></form></div>
  <div class="card"><h2>GST on spraying service</h2><form class="row" id="sg"><label class="f">GST %<input name="v" type="number" min="0" max="40" step="0.01" value="${D.settings.spray_gst}"></label><button>Save</button></form><p><small>Set to 0% because plant protection for farm produce is normally exempt. Please confirm with your CA.</small></p></div>
  <div class="card"><h2>Backup</h2><p>${['localhost', '127.0.0.1'].includes(location.hostname) ? h`A backup is made automatically every day in the app's <b>data\\backups</b> folder. Every week, close the app and copy the whole <b>data</b> folder to a pen drive, so your bills and uploaded files are safe even if this PC fails.` : h`Live records are saved to Firestore after each change. You can save an additional database snapshot now.`}</p><button id="bk">Make a backup now</button></div>`);
  $$('[data-s]').forEach(f => f.onsubmit = guard(async e => { await api('shop', { ...Object.fromEntries(new FormData(f)), id: Number(f.dataset.s) }); await load(); shopSel(); toast('Shop saved'); settingsPage(m); }));
  on('[data-e]', 'click', e => { const s = D.S[e.currentTarget.dataset.e], t = s.kind === 'trap'; dialog(s.name, h`<div class="grid">${F('Full rate with GST (₹)', 'cost', rs(s.cost), { t: 'number', req: 1 })}${F('Subsidy (₹)', 'subsidy', rs(s.subsidy), { t: 'number', req: 1 })}${t ? F('Sets per acre', 'per_acre', s.per_acre, { t: 'number', step: 1 }) : F('Most trees per farmer', 'max_trees', s.max_trees, { t: 'number', step: 1 })}${Sel('Show in billing', 'active', [[1, 'Yes'], [0, 'No']], s.active)}</div>`, async v => { await api('scheme', { ...s, ...v, active: Number(v.active), cost: paise(v.cost), subsidy: paise(v.subsidy) }); await load(); toast('Rate saved'); settingsPage(m); }); });
  const season = async (o, msg) => { await api('season', o); await load(); toast(msg); settingsPage(m); };
  if ($('#sf')) $('#sf').onsubmit = guard(async e => { const v = Object.fromEntries(new FormData(e.target)); await season({ ...v, action: 'add' }, `${v.name} added`); });
  on('[data-sn]', 'click', async e => { const { sn: name, ac: action } = e.currentTarget.dataset, fy = fyOf(D.today); if (action === 'close' && !confirm(`Close ${name} ${fy}? No new bill can be made in it until you open it again.`)) return; if (action === 'remove' && !confirm(`Remove ${name}?`)) return; await season({ name, action, fy }, `${name} ${{ close: 'closed', open: 'opened', remove: 'removed' }[action]}`); });
  $('#cr').onsubmit = guard(async e => { const v = Object.fromEntries(new FormData(e.target)); await api('chem-rule', { ...v, chem_acre: paise(v.chem_acre) }); await load(); toast('Rule saved'); });
  $('#sg').onsubmit = guard(async e => { await api('setting', { k: 'spray_gst', v: new FormData(e.target).get('v') }); await load(); toast('Saved'); }); $('#bk').onclick = guard(async () => { const r = await api('backup', {}); toast(r.remote ? 'Firestore snapshot saved' : 'Backup saved: ' + r.file); });
}

// ---------- shell ----------
const shopSel = () => put($('#shop'), shopOpts(true).map(([v, t]) => h`<option value="${v}" ${v === shop ? 'selected' : ''}>${t}</option>`));
async function route() {
  const [k, ...a] = (location.hash.slice(1) || 'home').split('/'), pg = pages[k] || pages.home;
  $('#dlg').open && $('#dlg').close();
  try { await load(); shopSel(); $('#title').textContent = pg[0]; const top = { view: 'bills', purchase: 'purchases', transfer: 'stock' }[k] || k; put($('#nav'), NAV.map(([id, t]) => h`<a href="#${id}" class="${id === top ? 'on' : ''}">${t}</a>`)); const m = $('#main').cloneNode(false); $('#main').replaceWith(m); await pg[1](m, a); scrollTo(0, 0); }
  catch (e) { put($('#main'), h`<div class="note bad">${e.message}</div>`); }
}
$('#shop').onchange = e => { shop = Number(e.target.value); localStorage.shop = shop; route(); };
if (hostedSignIn === 'hosted') {
  $('#logout').hidden = false;
  $('#logout').onclick = async () => { await fetch('/api/auth/logout', { method: 'POST' }); location.href = '/'; };
}
addEventListener('hashchange', route); route();
