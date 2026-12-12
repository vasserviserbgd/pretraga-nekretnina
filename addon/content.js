/* Pretraga nekretnina - panel na stranici oglasa */
(function () {
  'use strict';
  const X = window.AtmosExtract;
  let lastUrl = null, host = null, shadow = null, collapsed = false;

  const fmtP = (n) => n == null ? '?' : Math.round(n).toLocaleString('sr-RS') + ' €';
  const fmtD = (t) => t ? new Date(t).toLocaleDateString('sr-RS') : '–';
  const ago = (t) => {
    if (!t) return '';
    const d = Math.floor((Date.now() - t) / 86400000);
    return d <= 0 ? 'danas' : d === 1 ? 'juče' : 'pre ' + d + ' dana';
  };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const CSS = `
  :host{all:initial}
  .box{position:fixed;right:16px;bottom:16px;width:340px;max-height:70vh;overflow:auto;z-index:2147483647;
    background:#fff;color:#1d2430;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.25);font:13px/1.45 system-ui,Segoe UI,Arial,sans-serif;border:1px solid #e3e7ee}
  .hd{display:flex;align-items:center;gap:8px;padding:10px 12px;background:#1f3b5c;color:#fff;border-radius:12px 12px 0 0;position:sticky;top:0;cursor:pointer}
  .hd b{flex:1;font-size:13px}
  .hd button{background:transparent;border:0;color:#fff;font-size:16px;cursor:pointer;padding:0 4px}
  .bd{padding:10px 12px}
  .big{font-size:18px;font-weight:700}
  .muted{color:#6b7685;font-size:12px}
  .row{display:flex;justify-content:space-between;gap:8px;margin:3px 0}
  h4{margin:12px 0 6px;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#1f3b5c}
  .m{border:1px solid #e3e7ee;border-radius:8px;padding:7px 8px;margin:6px 0;display:block;text-decoration:none;color:inherit}
  .m:hover{background:#f5f8fc}
  .cheap{border-color:#2b8a3e;background:#ebfbee}
  .exp{border-color:#e8590c33}
  .tag{display:inline-block;font-size:11px;padding:1px 6px;border-radius:10px;background:#eef2f7;color:#334;margin-right:4px}
  .g{color:#2b8a3e;font-weight:600}.r{color:#c92a2a;font-weight:600}
  .star{margin-top:10px;width:100%;padding:8px;border-radius:8px;border:1px solid #1f3b5c;background:#fff;color:#1f3b5c;font-weight:600;cursor:pointer}
  .star.on{background:#1f3b5c;color:#fff}
  .warn{background:#fff4e6;border:1px solid #ffd8a8;border-radius:8px;padding:7px 8px;margin:8px 0}
  .min .bd{display:none}.min{width:auto}
  `;

  function ensureHost() {
    if (host && document.documentElement.contains(host)) return;
    host = document.createElement('div');
    host.id = 'atmos-nekretnine-panel';
    shadow = host.attachShadow({ mode: 'open' });
    document.documentElement.appendChild(host);
  }

  function render(html) {
    ensureHost();
    shadow.innerHTML = `<style>${CSS}</style><div class="box ${collapsed ? 'min' : ''}">
      <div class="hd" id="hd"><b>🏠 Pretraga nekretnina</b><button id="x" title="Zatvori">×</button></div>
      <div class="bd">${html}</div></div>`;
    shadow.getElementById('hd').onclick = (e) => {
      if (e.target.id === 'x') { host.remove(); host = null; return; }
      collapsed = !collapsed; shadow.querySelector('.box').classList.toggle('min', collapsed);
    };
  }

  function view(res) {
    if (!res || res.error) return render(`<div class="muted">${esc(res && res.error || 'Greška pri analizi.')}</div>`);
    const L = res.listing, ms = res.matches || [];
    const ppm = L.priceEur && L.m2 ? Math.round(L.priceEur / L.m2).toLocaleString('sr-RS') + ' €/m²' : '';
    let h = `<div class="big">${fmtP(L.priceEur)}</div>
      <div class="muted">${[L.m2 ? L.m2 + ' m²' : null, ppm, L.rooms, L.floor ? 'sprat ' + L.floor : null].filter(Boolean).map(esc).join(' · ')}</div>
      ${L.loc ? `<div class="muted">${esc(L.loc)}</div>` : ''}
      <h4>Vreme</h4>
      <div class="row"><span>Postavljen/obnovljen (po sajtu)</span><b>${fmtD(L.posted)}</b></div>
      <div class="row"><span>Prvi put viđen</span><b>${fmtD(L.firstSeen)} <span class="muted">${ago(L.firstSeen)}</span></b></div>`;

    const hist = L.history || [];
    if (hist.length > 1) {
      const max = Math.max(...hist.map((x) => x.p));
      h += `<h4>Istorija cene</h4>` + hist.slice().reverse().map((x) => `<div class="row"><span>${fmtD(x.t)}</span><b>${fmtP(x.p)}</b></div>`).join('');
      if (L.priceEur < max) h += `<div class="g">Pojeftinio ${fmtP(max - L.priceEur)} od najviše cene</div>`;
    }

    const reposts = ms.filter((m) => m.site === L.site && m.reason === 'iste slike' && m.firstSeen < L.firstSeen);
    if (reposts.length) {
      const o = reposts[0];
      h += `<div class="warn">⚠️ Ponovo postavljen oglas: isti stan je viđen ${fmtD(o.firstSeen)} za ${fmtP(o.priceEur)}${o.removed ? ' (taj oglas je uklonjen)' : ''}.</div>`;
    }

    const others = ms.filter((m) => !(m.site === L.site && m.firstSeen < L.firstSeen && m.reason === 'iste slike'));
    h += `<h4>Isti stan na drugim mestima</h4>`;
    if (!others.length) h += `<div class="muted">Nije pronađen u bazi (${res.dbSize} oglasa). Baza se puni sama u pozadini, pa poređenje postaje sve bolje. Probaj i Google Lens ispod.</div>`;
    others.forEach((m) => {
      const diff = (m.priceEur != null && L.priceEur != null) ? m.priceEur - L.priceEur : null;
      const cls = diff != null && diff < 0 ? 'cheap' : (diff > 0 ? 'exp' : '');
      const dTxt = diff == null ? '' : diff < 0 ? `<span class="g">${fmtP(-diff)} jeftinije</span>` : diff > 0 ? `<span class="r">${fmtP(diff)} skuplje</span>` : 'ista cena';
      h += `<a class="m ${cls}" href="${esc(m.url)}" target="_blank" rel="noopener">
        <div class="row"><b>${esc(m.siteName)} · ${fmtP(m.priceEur)}</b><span>${dTxt}</span></div>
        <div class="muted"><span class="tag">${esc(m.reason)}</span>${m.removed ? '<span class="tag">uklonjen</span>' : ''}viđen ${fmtD(m.firstSeen)}</div></a>`;
    });

    const G = window.AtmosSites && window.AtmosSites.googleAd({ title: L.title, m2: L.m2, image: L.image });
    if (G) h += `<h4>Traži dalje</h4><a class="m" href="${esc(G.text)}" target="_blank" rel="noopener">🔎 Isti naslov na Google-u</a>` +
      (G.image ? `<a class="m" href="${esc(G.image)}" target="_blank" rel="noopener">🖼️ Iste slike na drugim sajtovima (Google Lens)</a>` : '');
    h += `<button class="star ${L.starred ? 'on' : ''}" id="star">${L.starred ? '★ Pratim ovaj oglas' : '☆ Prati ovaj oglas (javi kad pojeftini)'}</button>`;
    render(h);
    shadow.getElementById('star').onclick = async () => {
      const r = await chrome.runtime.sendMessage({ type: 'toggleStar', key: L.key });
      L.starred = r.starred; view(res);
    };
  }

  async function run() {
    const url = location.href;
    if (url === lastUrl) return;
    lastUrl = url;
    const key = X.adKey(url);
    if (!key) { if (host) { host.remove(); host = null; } return; }
    render('<div class="muted">Analiziram oglas…</div>');
    await new Promise((r) => setTimeout(r, 1200)); // sačekaj da se stranica iscrta
    if (location.href !== url) return;
    try {
      const res = await chrome.runtime.sendMessage({ type: 'analyze', url, html: document.documentElement.outerHTML });
      if (location.href === url) view(res);
    } catch (e) { render('<div class="muted">Greška: ' + esc(e.message) + '</div>'); }
  }

  run();
  setInterval(run, 1000); // KP i 4zida menjaju stranicu bez ponovnog učitavanja
})();
