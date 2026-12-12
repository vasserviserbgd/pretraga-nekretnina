/* Pretraga nekretnina - izvlačenje podataka iz oglasa (radi i u pozadini i na stranici) */
(function (root) {
  'use strict';

  const SITES = {
    halo: {
      name: 'Halo oglasi', host: /(^|\.)halooglasi\.com$/, pageParam: 'page',
      adId: (u) => (u.pathname.match(/\/(\d{9,})(?:\/|$)/) || [])[1],
      linkRe: /(?:https?:\/\/(?:www\.)?halooglasi\.com)?(\/nekretnine\/(?:prodaja|izdavanje)-[a-z\-]+\/(?:[a-z0-9\-]+\/)+(\d{9,}))/gi,
      imgBase: 'https://img.halooglasi.com'
    },
    kp: {
      name: 'KupujemProdajem', host: /(^|\.)kupujemprodajem\.com$/, pageParam: 'page',
      adId: (u) => (u.pathname.match(/\/oglas\/(\d{5,})/) || [])[1],
      linkRe: /(?:https?:\/\/(?:www\.)?kupujemprodajem\.com)?(\/(?:[a-z0-9\-]+\/)*oglas\/(\d{5,}))/gi
    },
    '4zida': {
      name: '4zida', host: /(^|\.)4zida\.rs$/, pageParam: 'strana',
      adId: (u) => (u.pathname.match(/\/([a-f0-9]{24})(?:\/|$)/i) || [])[1],
      linkRe: /(?:https?:\/\/(?:www\.)?4zida\.rs)?(\/(?:prodaja|izdavanje)-[a-z\-]+\/(?:[a-z0-9\-]+\/)+([a-f0-9]{24}))/gi
    },
    nekretnine: {
      name: 'Nekretnine.rs', host: /(^|\.)nekretnine\.rs$/, pageParam: 'pag',
      adId: (u) => (u.pathname.match(/\/oglasi\/(\d{4,})(?:\/|$)/) || [])[1],
      linkRe: /(?:https?:\/\/(?:www\.)?nekretnine\.rs)?(\/oglasi\/(\d{4,})\/?)/gi
    },
    cityexpert: {
      name: 'City Expert', host: /(^|\.)cityexpert\.rs$/, pageParam: 'currentPage',
      adId: (u) => (u.pathname.match(/\/(?:prodaja|izdavanje)-nekretnina\/[a-z\-]+\/(\d{3,})(?:\/|$)/) || [])[1],
      linkRe: /(?:https?:\/\/(?:www\.)?cityexpert\.rs)?(\/(?:prodaja|izdavanje)-nekretnina\/[a-z\-]+\/(\d{3,})\/[a-z0-9\-]+)/gi
    },
    nadjidom: {
      name: 'NadjiDom', host: /(^|\.)nadjidom\.com$/, pageParam: 'page',
      adId: (u) => (u.pathname.match(/\/(\d{5,})(?:[\/\-.]|$)/) || [])[1],
      linkRe: /(?:https?:\/\/(?:www\.)?nadjidom\.com)?(\/(?:[a-z0-9\-]+\/)*[a-z0-9\-]*?(\d{5,})[a-z0-9\-\/.]*)/gi
    }
  };

  /* bilo koji drugi sajt: oglas je adresa na istom sajtu koja ima broj oglasa (5+ cifara) */
  const WEB = {
    name: 'Sajt', pageParam: 'page',
    adId: (u) => { const m = u.pathname.match(/(\d{5,})(?!.*\d{5,})/); return m ? u.hostname.replace(/^www\./, '') + '/' + m[1] : null; }
  };
  function siteObj(s) { return SITES[s] || WEB; }

  function siteOf(url) {
    try {
      const h = new URL(url).hostname;
      for (const k in SITES) if (SITES[k].host.test(h)) return k;
      if (/^https?:$/.test(new URL(url).protocol)) return 'web';
    } catch (e) { }
    return null;
  }
  function siteName(url) {
    const s = siteOf(url);
    if (s && s !== 'web') return SITES[s].name;
    try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return 'Sajt'; }
  }

  function adKey(url) {
    const s = siteOf(url);
    if (!s) return null;
    const id = siteObj(s).adId(new URL(url));
    return id ? s + ':' + id : null;
  }

  function normText(s) {
    return String(s || '').toLowerCase()
      .replace(/đ/g, 'dj').normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/\s+/g, ' ').trim();
  }

  function decodeEnt(s) {
    return String(s || '')
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
      .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
  }

  const nk = (k) => String(k).toLowerCase().replace(/[^a-z0-9]/g, '');
  const set = (arr) => new Set(arr.map(nk));
  const KEYS = {
    price: set(['cena_d', 'price', 'cena', 'priceEur', 'price_eur', 'priceValue', 'amount', 'totalPrice', 'priceInEur']),
    m2: set(['kvadratura_d', 'kvadratura', 'surface', 'm2', 'area', 'floorSize', 'squareMeters', 'size', 'povrsina', 'surfaceArea', 'livingArea', 'kvadrata']),
    rooms: set(['broj_soba_s', 'brojSoba', 'rooms', 'numberOfRooms', 'roomCount', 'struktura', 'structure', 'roomsNumber', 'numberOfBedrooms']),
    floor: set(['sprat_s', 'sprat', 'floor', 'floorNumber', 'floorLevel', 'etaza']),
    posted: set(['ValidFrom', 'datePosted', 'posted', 'postedAt', 'publishedAt', 'publishDate', 'datePublished', 'createdAt', 'created', 'dateCreated', 'firstPublished', 'postingDate', 'postedDate']),
    loc: set(['mikrolokacija_s', 'lokacija_s', 'location', 'place', 'addressLocality', 'streetAddress', 'address', 'mesto', 'municipality', 'neighborhood', 'ulica_t', 'street', 'locationName', 'placeName', 'grad_s', 'city', 'opstina']),
    title: set(['Title', 'name', 'naslov', 'adTitle', 'headline']),
    images: set(['ImageURLs', 'images', 'photos', 'image', 'photo', 'imageUrl', 'gallery', 'slike', 'pictures']),
    currency: set(['currency', 'valuta', 'priceCurrency', 'cena_d_unit_s'])
  };
  const SCORED = ['price', 'm2', 'rooms', 'floor', 'posted', 'loc', 'title', 'images'];

  function parseNum(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (typeof v === 'object') {
      for (const k of ['value', 'amount', 'price', 'eur', 'EUR']) if (v[k] != null) { const n = parseNum(v[k]); if (n != null) return n; }
      return null;
    }
    let s = String(v).replace(/[\s  ]/g, '').replace(/[^\d.,\-]/g, '');
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
    else s = s.replace(',', '.');
    const m = s.match(/-?\d+(\.\d+)?/);
    return m ? parseFloat(m[0]) : null;
  }

  function parseDate(v) {
    if (v == null || v === '') return null;
    let t = null;
    if (typeof v === 'number') t = v > 1e12 ? v : (v > 1e9 ? v * 1000 : null);
    else if (typeof v === 'string') {
      const m = v.match(/(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})\.?(?:\s+(\d{1,2}):(\d{2}))?/);
      if (m) t = new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0)).getTime();
      else if (/^\d{10,13}$/.test(v)) t = parseDate(+v);
      else if (/\d{4}-\d{2}-\d{2}/.test(v)) t = Date.parse(v);
    }
    if (!t || isNaN(t)) return null;
    const y = new Date(t).getFullYear();
    return (y >= 2005 && y <= 2100) ? t : null;
  }

  function asText(v) {
    if (v == null) return null;
    if (typeof v === 'string') return v.trim() || null;
    if (typeof v === 'number') return String(v);
    if (Array.isArray(v)) { const p = v.map(asText).filter(Boolean); return p.length ? p.join(', ') : null; }
    if (typeof v === 'object') {
      for (const k of ['name', 'text', 'value', 'title', 'label', 'addressLocality', 'streetAddress']) if (typeof v[k] === 'string' && v[k].trim()) return v[k].trim();
    }
    return null;
  }

  const IMG_RE = /\.(jpe?g|png|webp)(\?|$)|\/(slike|images?|img|photos?|resizer|media)\//i;
  function collectImgs(v, out, depth) {
    if (out.length >= 12 || depth > 4 || v == null) return out;
    if (typeof v === 'string') { if (IMG_RE.test(v) && v.length < 600 && !/logo|avatar|icon|placeholder/i.test(v)) out.push(v); }
    else if (Array.isArray(v)) v.forEach((x) => collectImgs(x, out, depth + 1));
    else if (typeof v === 'object') {
      for (const k of ['url', 'src', 'original', 'large', 'big', 'full', 'medium', 'path', 'href', 'contentUrl', 'imageUrl']) if (v[k]) collectImgs(v[k], out, depth + 1);
    }
    return out;
  }

  function directFields(obj) {
    const r = {};
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return r;
    for (const k in obj) {
      const key = nk(k), v = obj[k];
      if (r.price == null && KEYS.price.has(key)) { const n = parseNum(v); if (n != null && n >= 30 && n <= 5e7) r.price = n; }
      else if (r.m2 == null && KEYS.m2.has(key)) { const n = parseNum(v); if (n != null && n >= 5 && n <= 1e6) r.m2 = n; }
      else if (r.rooms == null && KEYS.rooms.has(key)) { const t = asText(v); if (t && t.length < 40) r.rooms = t; }
      else if (r.floor == null && KEYS.floor.has(key)) { const t = asText(v); if (t && t.length < 30) r.floor = t; }
      else if (r.posted == null && KEYS.posted.has(key)) { const d = parseDate(v); if (d) r.posted = d; }
      else if (r.loc == null && KEYS.loc.has(key)) { const t = asText(v); if (t && t.length < 200) r.loc = t; }
      else if (r.title == null && KEYS.title.has(key)) { const t = asText(v); if (t && t.length > 4 && t.length < 300) r.title = t; }
      else if (r.currency == null && KEYS.currency.has(key)) { const t = asText(v); if (t && t.length < 8) r.currency = t; }
      if (!r.images && KEYS.images.has(key)) { const im = collectImgs(v, [], 0); if (im.length) r.images = im; }
    }
    return r;
  }

  function deepFields(obj, depth) {
    const r = directFields(obj);
    if (depth <= 0 || !obj || typeof obj !== 'object') return r;
    const kids = Array.isArray(obj) ? [] : Object.values(obj).filter((v) => v && typeof v === 'object' && !Array.isArray(v));
    for (const k of kids) {
      const sub = deepFields(k, depth - 1);
      for (const f in sub) if (r[f] == null) r[f] = sub[f];
    }
    return r;
  }

  function score(f) { return SCORED.reduce((n, k) => n + (f[k] != null ? 1 : 0), 0); }

  function bestFromJson(roots) {
    let best = null, bestScore = 0, bestOwn = 0;
    const seen = new Set();
    let count = 0;
    function walk(o, depth) {
      if (!o || typeof o !== 'object' || depth > 30 || seen.has(o) || ++count > 60000) return;
      seen.add(o);
      if (!Array.isArray(o)) {
        const f = deepFields(o, 2), s = score(f), own = score(directFields(o));
        if (f.price != null || f.m2 != null) {
          if (s > bestScore || (s === bestScore && own > bestOwn)) { best = f; bestScore = s; bestOwn = own; }
        }
        for (const k in o) walk(o[k], depth + 1);
      } else o.forEach((x) => walk(x, depth + 1));
    }
    roots.forEach((r) => walk(r, 0));
    return best || {};
  }

  function grabBalanced(str, start) {
    let i = str.indexOf('{', start);
    if (i < 0) return null;
    let depth = 0, inStr = false, q = '', esc = false;
    for (let j = i; j < str.length && j < i + 3e6; j++) {
      const c = str[j];
      if (inStr) {
        if (esc) esc = false; else if (c === '\\') esc = true; else if (c === q) inStr = false;
      } else if (c === '"' || c === "'") { inStr = true; q = c; }
      else if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0) return str.slice(i, j + 1); }
    }
    return null;
  }

  function tryJson(s) {
    if (!s) return null;
    s = s.trim();
    if (s.includes('&q;')) s = s.replace(/&q;/g, '"').replace(/&s;/g, "'").replace(/&l;/g, '<').replace(/&g;/g, '>').replace(/&a;/g, '&');
    try { return JSON.parse(s); } catch (e) { }
    try { return JSON.parse(decodeEnt(s)); } catch (e) { }
    return null;
  }

  function jsonRoots(html) {
    const roots = [];
    const re = /<script\b[^>]*type=["']application\/(?:ld\+)?json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = re.exec(html))) { const j = tryJson(m[1]); if (j) roots.push(j); }
    for (const marker of ['QuidditaEnvironment.CurrentClassified', '__INITIAL_STATE__', '__PRELOADED_STATE__', '__APOLLO_STATE__']) {
      let idx = html.indexOf(marker);
      if (idx >= 0) { const j = tryJson(grabBalanced(html, idx)); if (j) roots.push(j); }
    }
    return roots;
  }

  function metas(html) {
    const out = {};
    const re = /<meta\b[^>]*>/gi;
    let m;
    while ((m = re.exec(html))) {
      const tag = m[0];
      const key = (tag.match(/(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i) || [])[1];
      const val = (tag.match(/content\s*=\s*["']([^"']*)["']/i) || [])[1];
      if (key && val != null) { const k = key.toLowerCase(); (out[k] = out[k] || []).push(decodeEnt(val)); }
    }
    return out;
  }

  function pageText(html) {
    return decodeEnt(html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
  }

  function absImg(u, pageUrl, site) {
    try {
      if (/^\/\//.test(u)) return 'https:' + u;
      if (/^https?:/i.test(u)) return u;
      if (site === 'halo' && /^\/?slike\//i.test(u)) return SITES.halo.imgBase + (u[0] === '/' ? '' : '/') + u;
      return new URL(u, pageUrl).href;
    } catch (e) { return null; }
  }

  function extractAd(html, url) {
    const site = siteOf(url);
    const key = adKey(url);
    const j = bestFromJson(jsonRoots(html));
    const meta = metas(html);
    const r = Object.assign({}, j);

    if (!r.title) r.title = (meta['og:title'] || [])[0] || decodeEnt((html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '').trim() || null;
    if (r.price == null) {
      const mp = (meta['product:price:amount'] || meta['og:price:amount'] || [])[0];
      if (mp) r.price = parseNum(mp);
    }
    const desc = (meta['og:description'] || meta['description'] || [])[0] || '';
    if (!r.images || !r.images.length) r.images = (meta['og:image'] || []).slice(0, 8);

    if (r.price == null || r.m2 == null) {
      const t = pageText(html);
      if (r.price == null) {
        const re = /(\d{1,3}(?:[.\s ]\d{3})+|\d{4,7})\s*(?:€|eur\b)/gi;
        let m;
        while ((m = re.exec(t))) { const n = parseNum(m[1]); if (n >= 100 && n <= 5e7) { r.price = n; break; } }
        if (r.price == null) { const m2 = t.match(/(\d{2,4})\s*(?:€|eur\b)/i); if (m2) { const n = +m2[1]; if (n >= 30) r.price = n; } }
      }
      if (r.m2 == null) {
        const m = t.match(/(\d{1,3}(?:\.\d{3})+|\d{2,6}(?:[.,]\d{1,2})?)\s*(?:m²|m2|m\s2|kvm)/i);
        if (m) { const n = parseNum(m[1]); if (n >= 5 && n <= 1e6) r.m2 = n; }
        else { const a = t.match(/(\d{1,4}(?:[.,]\d{1,2})?)\s*(?:ari|ara|ar)\b/i); if (a) { const n = parseNum(a[1]); if (n > 0 && n < 10000) r.m2 = Math.round(n * 100); } }
      }
    }

    let cur = normText(r.currency || '');
    r.currency = /rsd|din/.test(cur) ? 'RSD' : 'EUR';
    if (r.currency === 'RSD' && r.price) { r.priceEur = Math.round(r.price / 117.2); } else r.priceEur = r.price || null;

    r.images = (r.images || []).map((u) => absImg(u, url, site)).filter(Boolean);
    r.images = [...new Set(r.images)].slice(0, 10);
    r.title = r.title ? decodeEnt(r.title).replace(/\s+/g, ' ').trim() : null;
    r.locText = normText([r.loc, r.title, desc].filter(Boolean).join(' | '));
    r.site = site; r.key = key; r.url = url;
    return r;
  }

  function extractAdLinks(html, searchUrl) {
    const site = siteOf(searchUrl);
    if (!site) return [];
    const origin = new URL(searchUrl).origin;
    const h = html.replace(/\\u002[fF]/g, '/').replace(/\\\//g, '/').replace(/&amp;/g, '&');
    const web = site === 'web';
    const re = web ? /href=["']((?:https?:\/\/[^"'\/\s]+)?\/[^"'#\s]*?\d{5,}[^"'#\s]*)["']/gi : new RegExp(SITES[site].linkRe.source, 'gi');
    const host = new URL(searchUrl).hostname;
    const out = new Map();
    let m;
    while ((m = re.exec(h))) {
      let key;
      if (web) {
        let abs; try { abs = new URL(m[1], origin); } catch (e) { continue; }
        if (abs.hostname !== host || /login|prijav|registr|kontakt|cookie|uslovi|\.(?:jpe?g|png|webp|css|js|pdf)$/i.test(abs.pathname)) continue;
        key = adKey(abs.href); if (!key) continue;
        m[1] = abs.pathname + abs.search;
      } else key = site + ':' + m[2];
      const near = h.slice(Math.max(0, m.index - 700), m.index + 1800);
      const prev = out.get(key);
      if (!prev) out.set(key, { url: origin + m[1], near: [near] });
      else if (prev.near.length < 3) prev.near.push(near);
    }
    /* tekst oko linka (naslov, lokacija, cena sa spiska) – služi da se oglasi iz drugih krajeva odmah preskoče */
    return [...out].map(([key, v]) => ({
      key, url: v.url,
      snippet: normText(decodeEnt(v.near.join(' ').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/\\"/g, '"'))
        + ' ' + normText(v.url.replace(/[\/\-]/g, ' '))).slice(0, 4000)
    }));
  }

  /* vrsta nekretnine i posao iz adrese (oglasa ili pretrage) */
  function kindOf(url) {
    const p = normText(decodeURIComponent(String(url || '')));
    let deal = /izdavanj|iznajm|zakup|rent|categoryid=2850|nekretnine-izdavanje/.test(p) ? 'izdavanje' : (/prodaj|categoryid=2821/.test(p) ? 'prodaja' : null);
    let kind = null;
    if (/stanov|stan\/|\/stan-|groupid=(2822|2851)/.test(p)) kind = 'stan';
    else if (/kuca|kuce|vikendic|seoska|groupid=(2823|2824|2825)/.test(p)) kind = 'kuca';
    else if (/plac|zemlji|parcel|groupid=(2828|2829)/.test(p)) kind = 'plac';
    else if (/poslovn|lokal|kancelar|hale|magacin|groupid=(2826|2827)/.test(p)) kind = 'poslovni';
    else if (/garaz|parking|groupid=2996/.test(p)) kind = 'garaza';
    return { deal, kind };
  }

  function withPage(url, n) {
    const site = siteOf(url);
    const u = new URL(url);
    if (n > 1) u.searchParams.set(siteObj(site).pageParam || 'page', n);
    return u.href;
  }

  root.AtmosExtract = { SITES, siteOf, siteName, adKey, extractAd, extractAdLinks, withPage, normText, parseNum, parseDate, kindOf };
})(typeof self !== 'undefined' ? self : this);
