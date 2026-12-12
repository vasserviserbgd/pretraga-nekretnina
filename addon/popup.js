'use strict';
const fmtP = (n) => n == null ? '?' : Math.round(n).toLocaleString('sr-RS') + ' €';
const fmtD = (t) => t ? new Date(t).toLocaleDateString('sr-RS') : '–';
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const send = (m) => chrome.runtime.sendMessage(m);

let items = [];
let tab = 'fresh';

function item(L) {
  const hist = L.history || [];
  const max = hist.length ? Math.max(...hist.map((h) => h.p)) : null;
  const drop = max && L.priceEur < max ? `<span class="g">↓ ${fmtP(max - L.priceEur)}</span>` : '';
  const ppm = L.priceEur && L.m2 ? Math.round(L.priceEur / L.m2).toLocaleString('sr-RS') + ' €/m²' : '';
  const more = (L.matches || []).filter((m) => m.siteName !== L.siteName).length;
  return `<a class="it ${L.unseen ? 'new' : ''}" href="${esc(L.url)}" target="_blank">
    ${L.image ? `<img src="${esc(L.image)}" loading="lazy" referrerpolicy="no-referrer">` : '<div class="noimg">🏠</div>'}
    <div class="tx">
      <div class="t">${esc(L.title || 'Oglas')}</div>
      <div class="p"><b>${fmtP(L.priceEur)}</b> ${drop} <span class="mut">${[L.m2 ? L.m2 + ' m²' : '', ppm].filter(Boolean).join(' · ')}</span></div>
      <div class="mut">${esc([L.siteName, L.loc].filter(Boolean).join(' · '))}</div>
      <div class="mut">viđen ${fmtD(L.firstSeen)}${more ? ' · <span class="o">na još ' + more + ' mesta</span>' : ''}${L.removed ? ' · uklonjen' : ''}${L.starred ? ' · ★' : ''}</div>
    </div></a>`;
}

function show() {
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  const arr = tab === 'fresh' ? items.filter((L) => !L.baseline && L.event !== 'drop')
    : tab === 'drops' ? items.filter((L) => L.event === 'drop' || (L.history || []).length > 1 && L.priceEur < Math.max(...L.history.map((h) => h.p)))
      : items.filter((L) => L.starred);
  const empty = {
    fresh: 'Još nema novih oglasa. Prvo skeniranje upisuje postojeće oglase, a ovde se pojavljuju oni koji izađu posle toga. Sve oglase vidiš u aplikaciji.',
    drops: 'Nijedan oglas iz tvojih pretraga još nije pojeftinio.',
    starred: 'Nemaš praćenih oglasa. Otvori oglas i klikni „Prati ovaj oglas“.'
  };
  document.getElementById('list').innerHTML = arr.length ? arr.slice(0, 60).map(item).join('') : `<p class="empty">${empty[tab]}</p>`;
}

async function status() {
  const s = await send({ type: 'status' });
  const el = document.getElementById('status');
  if (!s) return;
  const errs = Object.values(s.searchState || {}).filter((x) => x.error).length;
  el.innerHTML = (s.meta && s.meta.scanning ? '⏳ Proveravam oglase… ' : '') +
    `U bazi: <b>${s.count}</b> oglasa` + (s.queue ? ` · na čekanju ${s.queue}` : '') +
    (s.meta && s.meta.lastScan ? ` · provera ${new Date(s.meta.lastScan).toLocaleTimeString('sr-RS', { hour: '2-digit', minute: '2-digit' })}` : '') +
    (errs ? ` · <span class="o">${errs} pretraga sa greškom (vidi aplikaciju)</span>` : '');
  return s;
}

async function load() {
  const r = await send({ type: 'results' });
  items = (r && r.items) || [];
  show();
  await send({ type: 'markSeen' });
}

document.querySelectorAll('nav button').forEach((b) => b.onclick = () => { tab = b.dataset.tab; show(); });
document.getElementById('scan').onclick = async () => { await send({ type: 'scanNow' }); status(); };
document.getElementById('app').onclick = () => send({ type: 'openApp', hash: '#oglasi' });

load();
status();
let was = false;
setInterval(async () => { const s = await status(); const sc = !!(s && s.meta && s.meta.scanning); if (was && !sc) load(); was = sc; }, 4000);
