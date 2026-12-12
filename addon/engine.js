/* Pretraga nekretnina – motor pretrage: pretraga po profilima, baza oglasa, istorija cene,
   isti oglas na više sajtova. Isti kod koristi dodatak za pregledač (background.js)
   i Android / Windows aplikacija (motor.js). Sve što zavisi od okruženja dolazi kroz P:
   P.get(keys) / P.set(obj) – skladište, P.fetchText(url) / P.fetchBlob(url) – preuzimanje,
   P.notify(n), P.badge(n), P.tellApp(msg), P.schedule(min), P.version, P.appUrl. */
(function (root) {
  'use strict';

  function create(P) {
  const X = root.AtmosExtract;
  const S = root.AtmosSites;
  const APP_URL = P.appUrl || 'https://vasserviserbgd.github.io/pretraga-nekretnina/';
  const VERSION = P.version || '0';
  const DEFAULT_SETTINGS = { intervalMin: 30, notify: true, notifyEvery: 0, quiet: false, sitesOff: [] };
  const DETAIL_PER_RUN = P.detailPerRun || 12;
  const REFRESH_PER_RUN = P.refreshPerRun || 5;
  const HASH_DIST = 10;
  const DAY = 86400000;

  /* ---------- pomoćne ---------- */
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  /* nasumične pauze između zahteva (4–10 s) i povremeno duža pauza, da sajtovi ne budu opterećeni */
  const basePause = P.pause || (() => sleep(4000 + Math.random() * 6000));
  let reqN = 0, nextBreak = 8 + Math.floor(Math.random() * 7);
  const pause = async () => {
    await basePause();
    if (++reqN >= nextBreak) { reqN = 0; nextBreak = 8 + Math.floor(Math.random() * 7); await sleep(15000 + Math.random() * 30000); }
  };
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  /* sajt koji odbija zahteve (403/429/503 ili prazna stranica) se odmara 2, 4, 8, pa 12 sati */
  const isBlock = (e) => !!e && (e.status === 403 || e.status === 429 || e.status === 503 || e.empty === true);
  const cooling = (db, site) => { const c = (db.meta.cool || {})[site]; return !!(c && c.until > Date.now()); };
  function coolDown(db, site) {
    db.meta.cool = db.meta.cool || {};
    const c = db.meta.cool[site] || { n: 0 };
    c.n = Math.min((c.n || 0) + 1, 4); c.until = Date.now() + [2, 4, 8, 12][c.n - 1] * 3600000; c.at = Date.now();
    db.meta.cool[site] = c;
  }
  const siteOk = (db, site) => { if (db.meta.cool && db.meta.cool[site]) delete db.meta.cool[site]; };
  let chain = Promise.resolve();
  const serial = (fn) => (chain = chain.then(fn, fn));
  const nt = X.normText;

  async function getCfg() {
    const { settings, profiles, marks } = await P.get(['settings', 'profiles', 'marks']);
    return {
      settings: Object.assign({}, DEFAULT_SETTINGS, settings || {}),
      profiles: Array.isArray(profiles) ? profiles : [],
      marks: marks || {}
    };
  }
  async function getDb() {
    const { listings, searchState, meta } = await P.get(['listings', 'searchState', 'meta']);
    return { listings: listings || {}, searchState: searchState || {}, meta: meta || {} };
  }
  async function saveDb(db) {
    await P.set({ listings: db.listings, searchState: db.searchState, meta: db.meta });
  }

  const fetchText = (url) => P.fetchText(url);

  function fmtPrice(n) { return n == null ? '?' : Math.round(n).toLocaleString('sr-RS') + ' €'; }
  function shortInfo(L) {
    return [fmtPrice(L.priceEur), L.m2 ? L.m2 + ' m²' : null, L.loc].filter(Boolean).join(' · ');
  }
  const siteNameOf = (L) => (X.SITES[L.site] || {}).name || X.siteName(L.url);

  /* ---------- filteri profila ---------- */
  const ROOM_WORDS = [['garsonjer', 0.5], ['jednoiposob', 1.5], ['jednosob', 1], ['dvoiposob', 2.5], ['dvosob', 2], ['troiposob', 3.5], ['trosob', 3],
    ['cetvoroiposob', 4.5], ['cetvorosob', 4], ['petosob', 5], ['visesob', 5]];
  function roomsNum(t) {
    if (t == null) return null;
    const s = nt(t);
    for (const [w, n] of ROOM_WORDS) if (s.includes(w)) return n;
    const m = s.match(/(\d+(?:[.,]5|[.,]0)?)\s*\+?/);
    if (m) { const n = parseFloat(m[1].replace(',', '.')); if (n >= 0.5 && n <= 20) return n; }
    return null;
  }
  const ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12 };
  function floorInfo(f) {
    if (f == null) return null;
    const s = nt(f).replace(/sprat/g, '').trim();
    const parts = s.split(/\s*\/\s*|\s+od\s+/);
    const one = (x) => {
      if (!x) return null;
      if (/^(pr|vpr|npr|sut|psut|sutr|suteren|prizemlje|podrum)/.test(x)) return 0;
      if (ROMAN[x] != null) return ROMAN[x];
      const n = parseInt(x, 10); return isNaN(n) ? null : n;
    };
    return { n: one(parts[0]), max: one(parts[1]) };
  }
  const words = (s) => String(s || '').split(/[,;\n]+/).map((x) => nt(x)).filter(Boolean);
  /* izabrani krajevi; opština obuhvata i svoja naselja (mesta.js) */
  const areaWords = (P) => words((root.AtmosMesta ? root.AtmosMesta.expand(P.city, P.areas) : (P.areas || [])).join(','));
  /* ime kraja kao cela reč, sa padežnim nastavkom (Borča/Borči/Borču), a ne deo druge reči (Ovča ≠ „novca“) */
  const wordRe = new Map();
  function hasPlace(t, k) {
    if (!t || !k) return false;
    let re = wordRe.get(k);
    if (!re) {
      const stem = k.length > 4 ? k.replace(/[aeiou]$/, '') : k;
      re = new RegExp('(?:^|[^a-z0-9])' + stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[a-z]{0,3}(?![a-z0-9])');
      wordRe.set(k, re);
    }
    return re.test(t);
  }
  /* kraj oglasa: ako naslov/lokacija imenuju neko naselje grada, odlučuju samo oni (opis često pominje okolne krajeve);
     inače se gleda i opis */
  function inAreas(L, P, areas) {
    const head = nt([L.loc, L.title].filter(Boolean).join(' | '));
    if (areas.some((k) => hasPlace(head, k))) return true;
    const all = root.AtmosMesta && root.AtmosMesta.naselja ? root.AtmosMesta.naselja(P.city).map(nt) : [];
    if (all.some((k) => hasPlace(head, k))) return false;
    return areas.some((k) => hasPlace(L.locText || '', k));
  }
  /* KP grad filtrira u adresi samo za Beograd i Novi Sad; za ostala mesta proveri tekst oglasa */
  const cityMiss = (L, P) => L.site === 'kp' && P.city && S.kpCity && !S.kpCity(P.city) && L.locText && !L.locText.includes(nt(P.city));

  /* oglas bez naslova, cene i kvadrature (stranica se nije učitala) se ne prikazuje */
  const hasData = (L) => !!(L.title || L.priceEur != null || L.m2 != null);
  function kindFits(L, P) {
    const kinds = P.kinds && P.kinds.length ? P.kinds : null;
    if (kinds && L.kind && !kinds.includes(L.kind)) return false;
    if (P.deal && L.deal && L.deal !== P.deal) return false;
    return true;
  }
  function matchProfile(L, P, now) {
    if (!P || P.enabled === false || !kindFits(L, P) || cityMiss(L, P)) return false;
    if (!hasData(L)) return false;
    const p = L.priceEur, a = L.m2;
    const n = (v) => (v === '' || v == null || isNaN(+v)) ? null : +v;
    if (p != null) { if (n(P.priceMin) != null && p < n(P.priceMin)) return false; if (n(P.priceMax) != null && p > n(P.priceMax)) return false; }
    if (a != null) { if (n(P.m2Min) != null && a < n(P.m2Min)) return false; if (n(P.m2Max) != null && a > n(P.m2Max)) return false; }
    if (p != null && a) {
      const ppm = p / a;
      if (n(P.ppmMin) != null && ppm < n(P.ppmMin)) return false;
      if (n(P.ppmMax) != null && ppm > n(P.ppmMax)) return false;
    }
    const r = roomsNum(L.rooms);
    if (r != null) { if (n(P.roomsMin) != null && r < n(P.roomsMin)) return false; if (n(P.roomsMax) != null && r > n(P.roomsMax) && !(n(P.roomsMax) >= 5 && r >= 5)) return false; }
    if (P.floorNotGround || P.floorNotTop) {
      const f = floorInfo(L.floor);
      if (f && f.n != null) {
        if (P.floorNotGround && f.n === 0) return false;
        if (P.floorNotTop && f.max != null && f.n >= f.max) return false;
      }
    }
    const t = L.locText || '';
    const areas = areaWords(P);
    if (areas.length && t && !inAreas(L, P, areas)) return false;
    const inc = words(P.wordsIn), exc = words(P.wordsOut);
    if (inc.length && t && !inc.every((k) => t.includes(k))) return false;
    if (exc.length && exc.some((k) => t.includes(k))) return false;
    if (P.uknjizeno && t && !/uknjiz|uknjizen|ukn\b|upisan u katastar/.test(t)) return false;
    const d = n(P.periodDays);
    if (d) { const ts = L.posted || L.firstSeen; if (ts && (now || Date.now()) - ts > d * DAY) return false; }
    return true;
  }
  function matchedProfiles(L, cfg, now) {
    return cfg.profiles.filter((P) => matchProfile(L, P, now)).map((P) => P.id);
  }

  /* ---------- heš slika (dHash) ---------- */
  async function dhash(url) {
    const bmp = await createImageBitmap(await P.fetchBlob(url));
    const c = new OffscreenCanvas(9, 8);
    const g = c.getContext('2d');
    g.drawImage(bmp, 0, 0, 9, 8);
    const d = g.getImageData(0, 0, 9, 8).data;
    const lum = (i) => d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
    let v = 0n, ones = 0;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const p = (y * 9 + x) * 4;
      const bit = lum(p) > lum(p + 4) ? 1n : 0n;
      v = (v << 1n) | bit; if (bit) ones++;
    }
    if (ones < 5 || ones > 59) return null;
    return v.toString(16).padStart(16, '0');
  }
  function hamming(a, b) {
    let x = BigInt('0x' + a) ^ BigInt('0x' + b), n = 0;
    while (x) { n += Number(x & 1n); x >>= 1n; }
    return n;
  }
  function minDist(h1, h2) {
    if (!h1 || !h2 || !h1.length || !h2.length) return null;
    let best = 99;
    for (const a of h1) for (const b of h2) { const d = hamming(a, b); if (d < best) best = d; }
    return best;
  }
  async function hashImages(L) {
    if (L.hashes && L.hashes.length) return;
    const out = [];
    for (const u of (L.images || []).slice(0, 4)) {
      try { const h = await dhash(u); if (h) out.push(h); } catch (e) { }
    }
    L.hashes = out;
  }

  /* ---------- isti oglas na drugim mestima ---------- */
  function floorNorm(f) { return f == null ? null : nt(f).replace(/sprat|\.|\s/g, ''); }
  function sameArea(a, b, keys) {
    const ka = keys.filter((k) => hasPlace(a.locText || '', k));
    return ka.some((k) => hasPlace(b.locText || '', k));
  }
  function allAreaKeys(cfg) {
    const s = new Set();
    cfg.profiles.forEach((P) => areaWords(P).forEach((k) => s.add(k)));
    return [...s];
  }
  function findMatches(L, all, keys) {
    const res = [];
    for (const o of all) {
      if (o.key === L.key || o.skip || (!o.priceEur && !o.m2)) continue;
      let reason = null, strength = 0;
      const d = minDist(L.hashes, o.hashes);
      if (d != null && d <= HASH_DIST) { reason = 'iste slike'; strength = 2; }
      else if (o.site !== L.site && L.m2 && o.m2 && Math.abs(L.m2 - o.m2) <= 1 &&
        floorNorm(L.floor) && floorNorm(L.floor) === floorNorm(o.floor) && keys.length && sameArea(L, o, keys)) {
        reason = 'ista kvadratura, sprat i kraj'; strength = 1;
      }
      if (reason) res.push({
        key: o.key, site: o.site, siteName: siteNameOf(o), url: o.url, title: o.title,
        priceEur: o.priceEur, m2: o.m2, firstSeen: o.firstSeen, posted: o.posted, removed: !!o.removed, reason, strength
      });
    }
    res.sort((a, b) => b.strength - a.strength || (a.priceEur || 1e9) - (b.priceEur || 1e9));
    return res.slice(0, 12);
  }

  /* ---------- obrada jednog oglasa ---------- */
  function applyDetail(L, d, now) {
    const oldPrice = L.priceEur;
    for (const f of ['title', 'price', 'priceEur', 'currency', 'm2', 'rooms', 'floor', 'loc', 'locText', 'posted']) if (d[f] != null && d[f] !== '') L[f] = d[f];
    if (d.images && d.images.length && (!L.images || !L.images.length)) L.images = d.images;
    if (!L.kind || !L.deal) { const k = X.kindOf(L.url); L.kind = L.kind || k.kind; L.deal = L.deal || k.deal; }
    L.history = L.history || [];
    let change = null;
    if (L.priceEur != null) {
      if (!L.history.length || L.history[L.history.length - 1].p !== L.priceEur) {
        L.history.push({ t: now, p: L.priceEur });
        if (oldPrice != null && oldPrice !== L.priceEur) change = { from: oldPrice, to: L.priceEur };
      }
    }
    L.lastChecked = now; L.fails = 0; L.needsDetail = false;
    if (L.removed) { L.removed = false; L.removedAt = null; }
    return change;
  }

  function newListing(key, url, now, s) {
    const k = X.kindOf(url);
    return { key, site: key.split(':')[0], url, firstSeen: now, lastSeen: now, history: [], needsDetail: true,
      kind: k.kind || s.kind || null, deal: k.deal || s.deal || null };
  }

  /* obaveštenja: odmah ili skupljena (na sat, 6 h, dan, nedelju), uz tišinu noću (22–07 h) */
  const isQuiet = (t) => { const h = new Date(t).getHours(); return h >= 22 || h < 7; };
  async function notifyList(items, cfg) {
    const s = cfg.settings;
    const { notifQ } = await P.get(['notifQ']);
    const q = notifQ && Array.isArray(notifQ.items) ? notifQ : { items: [], n: 0, last: 0 };
    if (!s.notify) { if (q.items.length) await P.set({ notifQ: { items: [], n: 0, last: q.last } }); return; }
    for (const i of items || []) { q.items.push(i); q.n = (q.n || 0) + 1; }
    if (q.items.length > 40) q.items = q.items.slice(-40);
    const now = Date.now(), every = Math.max(0, +s.notifyEvery || 0) * 60000;
    const hold = !q.items.length || (s.quiet && isQuiet(now)) || (every && q.last && now - q.last < every);
    if (hold) { if (items && items.length) await P.set({ notifQ: q }); return; }
    const out = q.items, n = Math.max(q.n || 0, out.length);
    await P.set({ notifQ: { items: [], n: 0, last: now } });
    if (out.length > 4 || (every && out.length > 1)) {
      await P.notify({ id: 'sum|' + now, title: 'Pretraga nekretnina: ' + n + (n === 1 ? ' nov oglas ili promena' : ' novih oglasa i promena'),
        message: out.slice(-3).reverse().map((i) => i.msg.split('\n')[0]).join('\n') });
      return;
    }
    for (const i of out) await P.notify({ id: 'ad|' + i.key + '|' + now, key: i.key, title: i.title, message: i.msg, context: i.ctx || '' });
  }

  async function updateBadge(db) {
    let n = 0;
    for (const k in db.listings) if (db.listings[k].unseen && !db.listings[k].hidden) n++;
    if (P.badge) await P.badge(n);
  }

  /* pretrage za skeniranje: iz svih uključenih profila, bez isključenih sajtova */
  function allSearches(cfg, only) {
    const off = new Set(cfg.settings.sitesOff || []);
    const map = new Map();
    cfg.profiles.filter((P) => (only ? P.id === only : P.enabled !== false)).forEach((P) => {
      S.buildSearches(P).forEach((s) => {
        if (off.has(s.site) || !X.siteOf(s.url)) return;
        const prev = map.get(s.url);
        if (prev) { prev.profiles.push(P.id); prev.names.push(P.name); } else map.set(s.url, Object.assign({}, s, { profiles: [P.id], names: [P.name || 'Pretraga'] }));
      });
    });
    return [...map.values()];
  }

  /* oglas iz drugog kraja se preskače odmah sa spiska (bez otvaranja), ako se to jasno vidi iz teksta */
  function clearlyOutside(snippet, s, cfg) {
    if (!snippet || snippet.length < 200) return false;
    const profs = cfg.profiles.filter((P) => s.profiles.includes(P.id));
    if (!profs.length) return false;
    return profs.every((P) => {
      const areas = areaWords(P);
      if (!areas.length) return false;
      const city = nt(P.city || '');
      if (city && !snippet.includes(city)) return false;
      return !areas.some((k) => hasPlace(snippet, k));
    });
  }

  /* ---------- glavno skeniranje ---------- */
  let lastChanged = 0;
  /* opts.profile: pretraži samo tu sačuvanu pretragu */
  async function scan(opts) {
    const only = (opts && opts.profile) || null;
    const cfg = await getCfg();
    const db = await getDb();
    const now = Date.now();
    db.meta.scanning = true; db.meta.scanStart = now; db.meta.scanProfile = only; db.meta.lastError = null;
    await P.set({ meta: db.meta });
    const toNotify = [];
    let changed = false;

    try {
      // 1) pretrage
      const searches = allSearches(cfg, only);
      if (!only) db.meta.searchCount = searches.length;
      for (const s of shuffle(searches.slice())) {
        if (cooling(db, s.site)) continue;
        const st = db.searchState[s.url] || {};
        const pages = st.baselined ? (s.site === 'halo' ? 2 : 1) : 3;
        let found = 0;
        for (let p = 1; p <= pages; p++) {
          try {
            const html = await fetchText(X.withPage(s.url, p));
            const links = X.extractAdLinks(html, s.url);
            for (const { key, url, snippet } of links) {
              let L = db.listings[key];
              if (!L) {
                L = db.listings[key] = newListing(key, url, now, s);
                L.baseline = !st.baselined;
                if (clearlyOutside(snippet, s, cfg)) { L.skip = true; L.needsDetail = false; }
                else changed = true;
              }
              L.lastSeen = now;
              if (L.removed) { L.removed = false; L.needsDetail = !L.skip; }
            }
            found += links.length;
            st.error = null;
            if (links.length) siteOk(db, s.site);
            if (!links.length) break;
          } catch (e) { st.error = String(e.message || e); if (isBlock(e)) coolDown(db, s.site); break; }
          await pause();
        }
        st.lastCount = found; st.lastRun = now; st.site = s.site; st.label = s.names.join(', ') + ' · ' + s.label;
        st.baselined = true;
        db.searchState[s.url] = st;
        await saveDb(db);
      }
      // stanje samo za pretrage koje još postoje
      const live = new Set(searches.map((s) => s.url));
      if (only) allSearches(cfg).forEach((s) => live.add(s.url));
      for (const u in db.searchState) if (!live.has(u)) delete db.searchState[u];

      // 2) detalji za nove oglase (prvo pravi novi, pa početna baza)
      // prazni oglasi iz ranijih verzija: pokušaj ponovo da ih učitaš
      for (const L of Object.values(db.listings)) if (!L.skip && !L.removed && !L.needsDetail && !hasData(L) && !L.retried) { L.needsDetail = true; L.fails = 0; L.retried = true; }
      const queue = Object.values(db.listings).filter((L) => L.needsDetail && !L.skip && !(L.nextTry > now) && !cooling(db, L.site))
        .sort((a, b) => (a.baseline === b.baseline ? b.firstSeen - a.firstSeen : (a.baseline ? 1 : -1)))
        .slice(0, DETAIL_PER_RUN);
      const keys = allAreaKeys(cfg);
      let shown = 0;
      if (P.progressive && changed) tellApp({ type: 'changed', at: Date.now() });
      for (const L of queue) {
        if (cooling(db, L.site)) continue;
        try {
          const d = X.extractAd(await fetchText(L.url), L.url);
          if (!hasData(d) && !hasData(L)) throw Object.assign(new Error('prazna stranica oglasa'), { empty: true });
          siteOk(db, L.site);
          applyDetail(L, d, Date.now());
          await hashImages(L);
          changed = true;
          const prof = matchedProfiles(L, cfg);
          L.prof = prof;
          const notifyProf = cfg.profiles.filter((P) => prof.includes(P.id) && P.notify !== false);
          if (!L.baseline && !L.notifiedAt && prof.length && !cfg.marks[L.key + '|h']) {
            L.notifiedAt = Date.now(); L.unseen = true; L.event = 'new';
            if (notifyProf.length) {
              const m = findMatches(L, Object.values(db.listings), keys);
              const older = m.find((x) => x.site === L.site && x.firstSeen < L.firstSeen);
              const cheaper = m.filter((x) => x.site !== L.site && x.priceEur && L.priceEur && x.priceEur < L.priceEur);
              let ctx = notifyProf[0].name || '';
              if (older) { L.repostOf = older.key; ctx = 'Ponovo postavljen – ranije viđen ' + new Date(older.firstSeen).toLocaleDateString('sr-RS') + ' za ' + fmtPrice(older.priceEur); }
              else if (cheaper.length) ctx = 'Jeftinije na ' + cheaper[0].siteName + ': ' + fmtPrice(cheaper[0].priceEur);
              toNotify.push({ key: L.key, title: 'Novi oglas – ' + siteNameOf(L), msg: shortInfo(L) + '\n' + (L.title || ''), ctx });
            }
          }
        } catch (e) {
          if (isBlock(e)) coolDown(db, L.site);
          L.fails = (L.fails || 0) + 1;
          const gone = e.status === 404 || e.status === 410;
          if (gone) { L.needsDetail = false; L.removed = true; L.removedAt = Date.now(); }
          /* sajt nije dao podatke (blokada, preopterećenje): pokušaj kasnije, a prazan oglas se ne prikazuje */
          else if (!hasData(L)) { if (L.fails >= 8) { L.needsDetail = false; L.skip = true; } else L.nextTry = Date.now() + Math.min(L.fails, 6) * 3600000; }
          else if (L.fails >= 3) L.needsDetail = false;
        }
        await saveDb(db);
        if (P.progressive && changed && ++shown % 4 === 0) tellApp({ type: 'changed', at: Date.now() });
        await pause();
      }

      // 3) osvežavanje cena (praćeni na 6h, ostali koji odgovaraju pretragama na 24h)
      const starred = (L) => L.starred || cfg.marks[L.key + '|s'];
      const due = Object.values(db.listings).filter((L) => !L.removed && !L.needsDetail && !L.skip && !cfg.marks[L.key + '|h'] &&
        (starred(L) ? now - (L.lastChecked || 0) > 6 * 3600000 : (L.prof || []).length && now - (L.lastChecked || 0) > DAY))
        .sort((a, b) => (starred(b) ? 1 : 0) - (starred(a) ? 1 : 0) || (a.lastChecked || 0) - (b.lastChecked || 0))
        .filter((L) => !cooling(db, L.site))
        .slice(0, REFRESH_PER_RUN);
      for (const L of due) {
        if (cooling(db, L.site)) continue;
        try {
          const d = X.extractAd(await fetchText(L.url), L.url);
          if (d.priceEur == null && d.m2 == null) throw Object.assign(new Error('nema podataka'), { status: 0, empty: true });
          siteOk(db, L.site);
          const ch = applyDetail(L, d, Date.now());
          L.prof = matchedProfiles(L, cfg);
          if (ch && ch.to < ch.from) {
            L.dropAt = Date.now(); L.unseen = true; L.event = 'drop'; changed = true;
            if (starred(L) || L.prof.length)
              toNotify.push({ key: L.key, title: 'Pojeftinio – ' + siteNameOf(L), msg: fmtPrice(ch.from) + ' → ' + fmtPrice(ch.to) + '\n' + (L.title || ''), ctx: shortInfo(L) });
          }
        } catch (e) {
          L.lastChecked = Date.now();
          /* blokada sajta nije znak da je oglas uklonjen */
          if (isBlock(e)) coolDown(db, L.site);
          else {
            L.fails = (L.fails || 0) + 1;
            if (e.status === 404 || e.status === 410 || L.fails >= 2) { L.removed = true; L.removedAt = Date.now(); changed = true; }
          }
        }
        await saveDb(db);
        await pause();
      }

      // 4) čišćenje: stari oglasi koje niko ne prati
      for (const k in db.listings) {
        const L = db.listings[k];
        const age = now - (L.lastSeen || L.firstSeen || now);
        if (starred(L)) continue;
        if ((L.skip && age > 30 * DAY) || age > 150 * DAY) delete db.listings[k];
      }
    } catch (e) {
      db.meta.lastError = String(e.message || e);
    }

    db.meta.scanning = false; db.meta.scanProfile = null;
    const end = Date.now();
    if (!only) db.meta.lastScan = end;
    db.meta.profScan = db.meta.profScan || {};
    cfg.profiles.forEach((p) => { if (only ? p.id === only : p.enabled !== false) db.meta.profScan[p.id] = end; });
    await saveDb(db);
    await updateBadge(db);
    await notifyList(toNotify, cfg);
    if (changed) { lastChanged = Date.now(); tellApp({ type: 'changed', at: lastChanged }); }
  }

  /* posle promene pretraga: ponovo proveri da li stari oglasi odgovaraju */
  async function rematch() {
    const cfg = await getCfg();
    const db = await getDb();
    const now = Date.now();
    for (const k in db.listings) {
      const L = db.listings[k];
      if (L.skip) { L.skip = false; L.needsDetail = !L.priceEur && !L.m2; L.baseline = true; continue; }
      L.prof = matchedProfiles(L, cfg, now);
    }
    await saveDb(db);
  }

  /* ---------- rezultati za aplikaciju ---------- */
  async function results() {
    const cfg = await getCfg();
    const db = await getDb();
    const now = Date.now();
    const all = Object.values(db.listings).filter((L) => !L.skip);
    const keys = allAreaKeys(cfg);
    const out = [];
    for (const L of all) {
      if (L.needsDetail) continue;
      const prof = matchedProfiles(L, cfg, now);
      const st = !!(L.starred || cfg.marks[L.key + '|s']);
      if (!prof.length && !st) continue;
      out.push({ L, prof, st });
    }
    out.sort((a, b) => (b.L.notifiedAt || b.L.firstSeen) - (a.L.notifiedAt || a.L.firstSeen));
    return {
      version: VERSION,
      at: now,
      items: out.slice(0, 600).map(({ L, prof, st }) => ({
        key: L.key, site: L.site, siteName: siteNameOf(L), url: L.url, title: L.title, priceEur: L.priceEur, m2: L.m2,
        rooms: L.rooms, floor: L.floor, loc: L.loc, posted: L.posted, firstSeen: L.firstSeen, history: L.history,
        image: (L.images || [])[0] || null, removed: !!L.removed, baseline: !!L.baseline, event: L.event || null,
        dropAt: L.dropAt || null, notifiedAt: L.notifiedAt || null, unseen: !!L.unseen, starred: st, kind: L.kind, deal: L.deal,
        prof, matches: findMatches(L, all, keys).map((m) => ({ key: m.key, siteName: m.siteName, url: m.url, priceEur: m.priceEur, reason: m.reason, removed: m.removed, firstSeen: m.firstSeen }))
      })),
      dbSize: Object.keys(db.listings).length
    };
  }

  async function status() {
    const db = await getDb();
    const cfg = await getCfg();
    let queue = 0;
    for (const k in db.listings) if (db.listings[k].needsDetail && !db.listings[k].skip) queue++;
    return { version: VERSION, meta: db.meta, searchState: db.searchState, count: Object.keys(db.listings).length, queue, settings: cfg.settings, profiles: cfg.profiles.length };
  }

  /* ---------- analiza oglasa (otvoren na sajtu ili nalepljen u aplikaciji) ---------- */
  async function analyze(url, domHtml) {
    const cfg = await getCfg();
    const key = X.adKey(url);
    if (!key) return { error: 'Ovo nije adresa oglasa.' };
    let fresh = {}, dom = {};
    try { fresh = X.extractAd(await fetchText(url), url); } catch (e) { if (!domHtml) return { error: 'Oglas nije mogao da se otvori (' + (e.message || e) + ').' }; }
    if (domHtml) { try { dom = X.extractAd(domHtml, url); } catch (e) { } }
    const d = Object.assign({}, dom);
    for (const f in fresh) if (fresh[f] != null && fresh[f] !== '' && !(Array.isArray(fresh[f]) && !fresh[f].length)) d[f] = fresh[f];

    const db = await getDb();
    const now = Date.now();
    let L = db.listings[key];
    if (!L) { L = db.listings[key] = newListing(key, url, now, {}); L.baseline = true; }
    L.skip = false;
    L.url = L.url || url; L.lastSeen = now; L.visited = now;
    applyDetail(L, d, now);
    await hashImages(L);
    L.prof = matchedProfiles(L, cfg);
    await saveDb(db);
    const matches = findMatches(L, Object.values(db.listings), allAreaKeys(cfg));
    const out = Object.assign({}, L, { starred: !!(L.starred || cfg.marks[L.key + '|s']), image: (L.images || [])[0] || null, siteName: siteNameOf(L) });
    delete out.hashes;
    return { listing: out, matches, dbSize: Object.keys(db.listings).length, siteName: siteNameOf(L), appUrl: APP_URL };
  }

  /* ---------- veza sa aplikacijom ---------- */
  async function tellApp(msg) { try { await P.tellApp(msg); } catch (e) { } }

  async function setConfig(data) {
    const cur = await getCfg();
    const upd = {};
    if (Array.isArray(data.profiles)) upd.profiles = data.profiles;
    if (data.settings) upd.settings = Object.assign({}, cur.settings, data.settings);
    if (data.marks) upd.marks = data.marks;
    await P.set(upd);
    if (data.marks) {
      const db = await getDb();
      for (const k in db.listings) { const L = db.listings[k]; L.starred = !!data.marks[k + '|s']; L.hidden = !!data.marks[k + '|h']; if (L.hidden) L.unseen = false; }
      await saveDb(db); await updateBadge(db);
    }
    const profChanged = upd.profiles && JSON.stringify(upd.profiles.map(stripT)) !== JSON.stringify(cur.profiles.map(stripT));
    if (profChanged) await rematch();
    if (P.schedule) await P.schedule(Math.max(10, +(upd.settings || cur.settings).intervalMin || 30));
    if (profChanged && data.scan !== false) serial(scan);
    return { ok: true, rescan: !!profChanged };
  }
  const stripT = (p) => { const o = Object.assign({}, p); delete o.t; delete o.notify; return o; };
  async function toggleStar(key) {
    const db = await getDb(); const cfg = await getCfg(); const L = db.listings[key];
    if (!L) return { starred: false };
    L.starred = !(L.starred || cfg.marks[key + '|s']);
    if (L.starred) cfg.marks[key + '|s'] = Date.now(); else delete cfg.marks[key + '|s'];
    await P.set({ marks: cfg.marks }); await saveDb(db);
    tellApp({ type: 'marks', marks: cfg.marks });
    return { starred: L.starred };
  }
  async function markSeen(keys) {
    const db = await getDb();
    const only = keys ? new Set(keys) : null;
    for (const k in db.listings) if (db.listings[k].unseen && (!only || only.has(k))) db.listings[k].unseen = false;
    await saveDb(db); await updateBadge(db); return { ok: true };
  }
  async function resetDb() {
    await P.set({ listings: {}, searchState: {}, meta: {} });
    if (P.badge) await P.badge(0);
    return { ok: true };
  }
  async function openListing(key) {
    const db = await getDb();
    const L = db.listings[key];
    if (!L) return null;
    L.unseen = false; await saveDb(db); await updateBadge(db);
    return L.url;
  }

  /* poruke iz aplikacije (isti oblik kao kod dodatka) */
  async function handle(msg) {
    switch (msg.type) {
      case 'hello': return { version: VERSION, appUrl: APP_URL, lastChanged };
      case 'analyze': return serial(() => analyze(msg.url, msg.html));
      case 'scanNow': { const pr = msg.profile || null; serial(() => scan({ profile: pr })); return { ok: true }; }
      case 'flushNotif': return serial(async () => { await notifyList([], await getCfg()); return { ok: true }; });
      case 'status': return status();
      case 'results': return results();
      case 'setConfig': return serial(() => setConfig(msg.data || {}));
      case 'getConfig': return getCfg();
      case 'toggleStar': return serial(() => toggleStar(msg.key));
      case 'markSeen': return serial(() => markSeen(msg.keys));
      case 'resetDb': return serial(resetDb);
      case 'openApp': if (P.openApp) P.openApp(msg.hash || ''); return { ok: true };
    }
    return { error: 'nepoznata poruka' };
  }

  return {
    handle, getCfg, getDb, saveDb, updateBadge, openListing,
    scan: (o) => serial(() => scan(o)),
    flushNotif: () => serial(async () => notifyList([], await getCfg())),
    lastChanged: () => lastChanged
  };
  }

  root.AtmosEngine = { create };
})(typeof self !== 'undefined' ? self : this);
