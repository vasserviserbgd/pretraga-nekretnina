/* Pretraga nekretnina – ugrađena pretraga u Android aplikaciji i Windows programu.
   Aplikacija sa interneta ne sme sama da čita sajtove sa oglasima, ali Android aplikacija i Windows
   program to mogu preko svog mosta (window.AtmosAndroid / window.AtmosElectron). Tada isti motor
   pretrage kao u dodatku (addon/engine.js) radi ovde, a aplikacija sa njim razgovara isto kao sa dodatkom.
   U običnom pregledaču ovaj fajl ne radi ništa. */
(function () {
  'use strict';
  const A = window.AtmosAndroid, W = window.AtmosElectron;
  if ((!A && !W) || !window.AtmosEngine || !window.AtmosExtract || !window.AtmosSites) return;
  /* Android: provera u pozadini otvara aplikaciju nevidljivo (…&bg=1), uradi jednu proveru i zatvori se */
  const BG = !!A && /[?&]bg=1/.test(location.search);
  const has = (o, f) => { try { return !!o && typeof o[f] === 'function'; } catch (e) { return false; } };

  /* ---------- nativni most ---------- */
  const cbs = {};
  let cbN = 0;
  window.__atmosCb = function (id, res) { const f = cbs[id]; if (f) { delete cbs[id]; f(res || {}); } };
  const N = A ? {
    kind: 'android',
    version: (() => { try { return A.version(); } catch (e) { return '1.0.0'; } })(),
    fetch: (url, binary) => new Promise((res) => {
      const id = 'c' + (++cbN);
      const t = setTimeout(() => { delete cbs[id]; res({ error: 'isteklo vreme' }); }, 60000);
      cbs[id] = (r) => { clearTimeout(t); res(r); };
      A.fetch(id, url, !!binary);
    }),
    notify: (title, body) => { try { A.notify(title, body || ''); } catch (e) { } },
    saveFile: (name, text) => A.saveFile(name, text),
    /* stanje dozvole: granted / default / denied; '' = stara verzija aplikacije (ne zna da kaže) */
    notifState: () => { try { return has(A, 'notifState') ? String(A.notifState()) : ''; } catch (e) { return ''; } },
    notifAsk: has(A, 'requestNotif') ? () => { try { A.requestNotif(); } catch (e) { } } : null,
    background: has(A, 'setBackground') ? (on, min) => { try { A.setBackground(!!on, Math.round(min)); } catch (e) { } } : null,
    bgDone: () => { try { if (has(A, 'bgDone')) A.bgDone(); } catch (e) { } }
  } : {
    kind: 'windows',
    version: W.version || '1.0.0',
    fetch: (url, binary) => W.fetch(url, !!binary),
    notify: (title, body) => {
      try {
        const n = new Notification(title, { body: body || '', icon: 'icon-192.png' });
        n.onclick = () => { try { if (W.show) W.show(); location.hash = '#oglasi'; } catch (e) { } };
      } catch (e) { }
    },
    saveFile: null,
    notifState: () => ('Notification' in window ? Notification.permission : ''),
    notifAsk: () => { try { Notification.requestPermission(); } catch (e) { } },
    /* Windows: „u pozadini“ = program se pokreće sa Windows-om i radi u traci pored sata */
    background: W.setAutostart ? (on) => { try { W.setAutostart(!!on); } catch (e) { } } : null,
    bgDone: () => { }
  };
  window.AtmosNative = N;
  const root = document.documentElement;
  root.setAttribute('data-atmos-builtin', N.kind);

  /* ---------- skladište (IndexedDB) ---------- */
  const idb = new Promise((res, rej) => {
    const r = indexedDB.open('atmosNekMotor', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  async function get(keys) {
    const d = await idb;
    return new Promise((res) => {
      const o = {}, t = d.transaction('kv'), s = t.objectStore('kv');
      keys.forEach((k) => { const q = s.get(k); q.onsuccess = () => { if (q.result !== undefined) o[k] = q.result; }; });
      t.oncomplete = () => res(o); t.onerror = () => res(o);
    });
  }
  async function set(obj) {
    const d = await idb;
    return new Promise((res, rej) => {
      const t = d.transaction('kv', 'readwrite'), s = t.objectStore('kv');
      Object.keys(obj).forEach((k) => s.put(obj[k], k));
      t.oncomplete = () => res(); t.onerror = () => rej(t.error);
    });
  }

  /* ---------- preuzimanje preko mosta ---------- */
  async function nfetch(url, binary) {
    const r = await N.fetch(url, binary);
    if (r.error) throw new Error(r.error);
    if (!(r.status >= 200 && r.status < 300)) { const e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
    return r;
  }
  function b64ToBlob(b64, type) {
    const s = atob(b64), u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return new Blob([u], { type: type || 'image/jpeg' });
  }

  const post = (m) => window.postMessage(Object.assign({ atmosExt: true }, m), location.origin);
  let intervalMin = 30;

  const E = window.AtmosEngine.create({
    version: N.version,
    get, set,
    fetchText: async (url) => (await nfetch(url, false)).body || '',
    fetchBlob: async (url) => { const r = await nfetch(url, true); return b64ToBlob(r.body, r.type); },
    async notify(n) { N.notify(n.title, [n.message, n.context].filter(Boolean).join('\n')); },
    async tellApp(msg) { post({ push: msg }); },
    async schedule(min) {
      intervalMin = Math.max(10, +min || 30);
      if (N.background && !BG) { try { const { settings } = await E.getCfg(); N.background(settings.background !== false, intervalMin); } catch (e) { } }
    },
    /* nasumične pauze 3–8 s između zahteva, umeren broj oglasa po krugu; rezultati stižu usput */
    pause: () => new Promise((r) => setTimeout(r, 3000 + Math.random() * 5000)),
    detailPerRun: 15,
    progressive: true
  });

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.atmosApp !== true) return;
    const { id, type, data } = e.data;
    const msg = Object.assign({ type }, data || {}, type === 'setConfig' ? { data } : {});
    E.handle(msg).then((reply) => post({ id, reply }), (err) => post({ id, reply: { error: String((err && err.message) || err) } }));
  });

  /* ---------- automatska provera dok je aplikacija otvorena ---------- */
  async function due() {
    try {
      const { settings } = await E.getCfg();
      intervalMin = Math.max(10, +settings.intervalMin || 30);
      const { meta } = await E.getDb();
      if (meta.scanning && Date.now() - (meta.scanStart || 0) < 20 * 60000) return;
      /* nasumično pomeranje razmaka između provera (do +40%), da ne idu u pravilnim razmacima */
      const jitter = 1 + ((meta.lastScan || 0) % 997) / 997 * 0.4;
      if (Date.now() - (meta.lastScan || 0) >= intervalMin * 60000 * jitter) E.scan();
    } catch (e) { }
  }
  /* ako je aplikacija ugašena usred provere, oznaka „proverava“ ostaje – skini je
     (samo ako je stara, da se ne prekine provera koja upravo radi u pozadini) */
  E.getDb().then(async (db) => {
    if (db.meta.scanning && Date.now() - (db.meta.scanStart || 0) > 20 * 60000) { db.meta.scanning = false; db.meta.scanProfile = null; await E.saveDb(db); }
  }).catch(() => { });

  /* Android prekida proveru u pozadini posle ~9 minuta: skini oznaku, sledeći put se nastavlja */
  window.__atmosBgStop = function () {
    E.getDb().then(async (db) => { db.meta.scanning = false; db.meta.scanProfile = null; await E.saveDb(db); }).catch(() => { });
  };
  if (BG) {
    /* jedna provera (ako je vreme), pa skupljena obaveštenja, pa kraj */
    setTimeout(async () => {
      try {
        const { settings } = await E.getCfg();
        const min = Math.max(10, +settings.intervalMin || 30);
        const { meta } = await E.getDb();
        const busy = meta.scanning && Date.now() - (meta.scanStart || 0) < 20 * 60000;
        if (settings.background !== false && !busy && Date.now() - (meta.lastScan || 0) >= min * 60000 * 0.8) await E.scan();
        else await E.flushNotif();
      } catch (e) { }
      N.bgDone();
    }, 2500);
  } else {
    setTimeout(due, 4000);
    setInterval(due, 60000);
    /* skupljena obaveštenja (na sat, 6 h…) izađu i kad nema nove provere */
    setInterval(() => { E.flushNotif().catch(() => { }); }, 10 * 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) due(); });
  }

  root.setAttribute('data-atmos-ext', N.version);
  post({ ready: true, version: N.version });
})();
