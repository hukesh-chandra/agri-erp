import { inr, dmy, words } from './calc.js';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), $ = s => document.querySelector(s);
const Q = new URLSearchParams(location.search), ids = Q.get('id').split(','), bills = [];
for (const id of ids) { const r = await fetch('/api/invoice?id=' + encodeURIComponent(id)), i = await r.json(); if (!r.ok) { $('#out').textContent = i.error; throw new Error(i.error); } bills.push(i); }
const L = (a, b) => b ? `<p><span>${a}</span><b>${esc(b)}</b></p>` : '';
const R = (a, b, c = '') => `<tr class="${c}"><td>${a}</td><td class="n">${b}</td></tr>`;

const page = i => {
  const s = i.shop, p = i.party, spray = i.kind === 'spray', sub = spray || i.kind === 'trap' || i.kind === 'chemical';
  const main = i.items.filter(x => x.role !== 'material'), mat = i.items.filter(x => x.role === 'material');
  const hsn = !!p.gstin; // only business-to-business bills must show it
  const plain = spray && !(i.cgst + i.sgst + i.igst); // spray bill: no GST amounts on it at all
  const cols = 5 + (hsn ? 1 : 0);
  // One GST rate is shown beside CGST/SGST; with several rates each item shows its own.
  const rates = [...new Set(main.map(x => x.gst))], pc = k => rates.length === 1 ? ` ${rates[0] / k}%` : '';
  const small = x => [x.product_name !== x.description && x.product_name, x.manufacturer, x.batch_no && 'Batch ' + x.batch_no, x.expiry && 'Exp ' + dmy(x.expiry), x.disc && 'Discount ' + inr(x.disc), !plain && rates.length > 1 && (x.gst ? `GST ${x.gst}%` : 'GST exempt')].filter(Boolean).map(esc).join(', ');
  return `<section class="pg"><div class="fr">
<div class="hd">${s.phone ? `<div class="mob"><span>Mob:</span><b>${s.phone.split(/[,/]+/).map(x => esc(x.trim())).filter(Boolean).join('<br>')}</b></div>` : ''}
<h1>${esc(s.name)}</h1><div>${esc([s.address, s.block, s.district, s.pin && 'PIN ' + s.pin, 'Bihar (10)'].filter(Boolean).join(', '))}</div>
<div class="ids">${[s.gstin && `GSTIN: <b>${esc(s.gstin)}</b>`, s.pest_licence && `Pesticide Lic. No: <b>${esc(s.pest_licence)}</b>`].filter(Boolean).map(x => `<span>${x}</span>`).join('')}</div>
<div>${[s.email && esc(s.email), s.other_licence && 'Lic. No: ' + esc(s.other_licence)].filter(Boolean).join(' &nbsp;|&nbsp; ')}</div></div>
<div class="ti">${spray ? 'INVOICE' : 'TAX INVOICE'}</div>${i.status !== 'active' ? '<div class="can">CANCELLED / रद्द</div>' : ''}
<div class="info"><div><h2>${sub ? 'किसान का विवरण' : 'Customer / ग्राहक'}</h2>${sub ? L('किसान का नाम', p.name) + L('पिता / पति का नाम', p.father) + L('मोबाइल नं०', p.mobile) + L('ग्राम', p.village) + L('पंचायत', p.panchayat) + L('प्रखंड', p.block) : L('Name / नाम', p.name) + L('Address / पता', [p.village || p.address, p.block, p.district].filter(Boolean).join(', ')) + L('Mobile', p.mobile) + L('GSTIN', p.gstin)}</div>
<div><h2>Bill / विपत्र</h2>${L('Bill No. / विपत्र सं०', i.number)}${L('Date / दिनांक', dmy(i.date))}${L('Season / मौसम', i.season + ' ' + i.fy)}${sub ? '' : L('Place of supply', p.state && p.state !== '10' ? 'State code ' + p.state : 'Bihar (10)')}</div></div>
<table class="it"><thead><tr><th class="c">#</th><th>${spray ? 'सेवा का विवरण' : 'Description / विवरण'}</th>${hsn ? '<th>HSN</th>' : ''}<th class="n">${spray ? 'वृक्ष संख्या' : 'Qty / मात्रा'}</th><th class="n">Rate / दर</th><th class="n">Total / कुल</th></tr></thead><tbody>
${main.map((x, n) => `<tr><td class="c">${n + 1}</td><td><b>${esc(x.description)}</b>${small(x) ? `<br><small>${small(x)}</small>` : ''}</td>${hsn ? `<td>${esc(x.hsn)}</td>` : ''}<td class="n">${x.qty} ${spray ? '' : esc(x.unit)}</td><td class="n">${inr(x.rate)}</td><td class="n">${inr(x.total)}</td></tr>`).join('')}
<tr class="fill">${'<td></td>'.repeat(cols)}</tr></tbody></table>
${mat.length ? `<div class="mat"><b>प्रयुक्त कीटनाशी:</b> ${mat.map(x => `${esc(x.description)} (Batch ${esc(x.batch_no)}) ${x.qty} ${esc(x.unit)}`).join('; ')}</div>` : ''}
<div class="sumr"><div><p><span>Total in words</span><b>${words(i.total)}</b></p>${sub ? `<p><span>Farmer share in words</span><b>${words(i.payable)}</b></p>` : ''}${sub && !spray && i.acres ? `<p class="land">&bull; Approved Land Scaled Subsidy: <b>${i.acres} ${i.acres === 1 ? 'Acre' : 'Acres'}</b></p>` : ''}${i.note ? `<p><span>Note</span>${esc(i.note)}</p>` : ''}</div>
<table>${plain ? '' : R('Taxable value', inr(i.taxable)) + (i.igst ? R('IGST' + pc(1), inr(i.igst)) : R('CGST' + pc(2), inr(i.cgst)) + R('SGST' + pc(2), inr(i.sgst)))}${i.round_off ? R('Round off', inr(i.round_off)) : ''}${R('Total / कुल राशि', '₹' + inr(i.total), 'b')}${sub ? R('अनुदान राशि (सरकार द्वारा)', inr(i.subsidy)) + R('किसान द्वारा देय', '₹' + inr(i.payable), 'b g') : ''}${R('Paid / प्राप्त', inr(i.paid))}${i.payable - i.paid ? R('Balance / शेष', inr(i.payable - i.paid)) : ''}</table></div>
<div class="sg"><div>${sub ? 'किसान का हस्ताक्षर / अंगूठे का निशान' : 'Customer signature'}</div><div>${sub ? (spray ? 'सेवा प्रदाता' : 'विक्रेता') + ' का हस्ताक्षर एवं मुहर' : 'Authorised signatory'}<br><b>${esc(s.name)}</b></div></div></div></section>`;
};
$('#out').innerHTML = bills.map(page).join('');
// Stretch the item table into the free space, but never past one A4 page.
const mm = 96 / 25.4;
for (const p of document.querySelectorAll('.pg')) { p.style.minHeight = 0; const free = 295 * mm - p.offsetHeight; p.style.minHeight = ''; p.querySelector('.fill').style.height = Math.max(0, Math.min(free, 60 * mm)) + 'px'; }
document.title = bills.length > 1 ? `${bills.length} bills` : `${bills[0].number.replaceAll('/', '-')} ${bills[0].party.name}`;
$('#p').onclick = () => print();
$('#b').href = '/#' + (Q.get('back') || 'view/' + ids[0]);
const say = [+Q.get('left') ? `${+Q.get('left')} farmers were left out and stay in the list` : '', bills.some(i => !i.shop.gstin || !i.shop.pest_licence) ? 'GSTIN or pesticide licence is empty. Fill it in Settings to print it.' : ''].filter(Boolean).join('. ');
if (say) $('#b').insertAdjacentHTML('afterend', `<span>${esc(say)}</span>`);
// A browser cannot tell a real print from a cancelled one, so ask once and then remember it.
const wait = () => bills.filter(i => i.status === 'active' && i.printed_at === null), d = $('#d');
addEventListener('afterprint', () => { const n = wait().length; if (!n || d.open) return; d.querySelector('h2').textContent = n > 1 ? `Did all ${n} bills print?` : 'Did the bill print?'; d.showModal(); });
$('#dn').onclick = () => d.close();
$('#dy').onclick = async () => {
  const l = wait(), r = await fetch('/api/invoice/printed', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids: l.map(i => i.id), printed: 1 }) }).catch(() => null);
  if (!r?.ok) { d.querySelector('p').textContent = 'This could not be saved. Check that the app is running, then try again.'; return; }
  l.forEach(i => i.printed_at = 'now'); d.close(); $('#p').insertAdjacentHTML('beforebegin', `<span>${l.length} marked as printed</span>`);
};
if (Q.get('now')) { history.replaceState(null, '', location.search.replace('now=1&', '')); await document.fonts.ready; setTimeout(() => print(), 300); } // only the first time, not on reload
