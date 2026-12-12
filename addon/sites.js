/* Pretraga nekretnina – pravljenje adresa pretrage za KP, Halo oglase i 4zida iz izabranih filtera.
   Isti fajl koriste i aplikacija i dodatak za pregledač.
   Sajtovi ne podržavaju sve filtere u adresi – ono što sajt ne ume da filtrira, dodatak proverava sam
   na svakom oglasu (cena, kvadratura, €/m², sobe, sprat, krajevi, datum, ključne reči). */
(function (root) {
  'use strict';

  const KINDS = {
    stan: { label: 'Stanovi', icon: '🏢' },
    kuca: { label: 'Kuće', icon: '🏡' },
    plac: { label: 'Placevi', icon: '🌳' },
    poslovni: { label: 'Poslovni prostor', icon: '🏪' },
    garaza: { label: 'Garaže', icon: '🚗' }
  };
  const DEALS = { prodaja: 'Prodaja', izdavanje: 'Izdavanje' };
  const SITE_NAMES = { halo: 'Halo oglasi', '4zida': '4zida', kp: 'KupujemProdajem', nekretnine: 'Nekretnine.rs', cityexpert: 'City Expert', nadjidom: 'NadjiDom' };
  /* sajtovi koje dodatak sam pretražuje (NadjiDom: samo sopstvena pretraga – nalepi adresu) */
  const AUTO_SITES = ['halo', '4zida', 'kp', 'nekretnine', 'cityexpert'];

  const slug = (s) => String(s || '').toLowerCase().replace(/đ/g, 'dj').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const num = (v) => (v === '' || v == null || isNaN(+v)) ? null : +v;

  /* KP: grupe kategorija (proverene na sajtu) */
  const KP = {
    prodaja: { cat: 2821, path: 'nekretnine-prodaja', groups: { stan: [2822, 'stanovi'], kuca: [2823, 'kuce'], plac: [2828, 'placevi-i-zemljiste'], poslovni: [2826, 'poslovni-prostor'], garaza: [2996, 'garaze-i-parking-mesta'] } },
    izdavanje: { cat: 2850, path: 'nekretnine-izdavanje', groups: { stan: [2851, 'stanovi'] } }
  };
  const KP_CITY = { beograd: 548, 'novi-sad': 4605 };
  /* KP broj soba: 71 = garsonjera … 80 = petosoban i veći */
  const KP_ROOMS = [[0.5, 71], [1, 72], [1.5, 73], [2, 74], [2.5, 75], [3, 76], [3.5, 77], [4, 78], [4.5, 79], [5, 80]];

  function kp(p, kind) {
    const d = KP[p.deal] || KP.prodaja;
    const g = d.groups[kind];
    const u = new URL('https://www.kupujemprodajem.com/' + d.path + (g ? '/' + g[1] : '') + '/pretraga');
    u.searchParams.set('categoryId', d.cat);
    if (g) u.searchParams.set('groupId', g[0]);
    if (num(p.priceMin) != null) u.searchParams.set('priceFrom', num(p.priceMin));
    if (num(p.priceMax) != null) u.searchParams.set('priceTo', num(p.priceMax));
    if (num(p.priceMin) != null || num(p.priceMax) != null) u.searchParams.set('currency', 'eur');
    const city = KP_CITY[slug(p.city)];
    if (city) u.searchParams.append('realEstateLocation', city);
    if (kind === 'stan' && p.deal !== 'izdavanje' && (num(p.roomsMin) != null || num(p.roomsMax) != null)) {
      const lo = num(p.roomsMin) == null ? 0 : num(p.roomsMin), hi = num(p.roomsMax) == null ? 99 : num(p.roomsMax);
      KP_ROOMS.forEach(([r, id]) => { if (r >= lo && (r <= hi || (r === 5 && hi >= 5))) u.searchParams.append('realEstateApartmentNumberOfRooms', id); });
    }
    u.searchParams.set('order', 'posted desc');
    return { url: u.href, exact: !!g };
  }

  const HALO_KIND = { stan: 'stanova', kuca: 'kuca', plac: 'zemljista', poslovni: 'poslovnih-prostora' };
  function halo(p, kind) {
    if (!HALO_KIND[kind]) return null;
    const u = new URL('https://www.halooglasi.com/nekretnine/' + (p.deal === 'izdavanje' ? 'izdavanje' : 'prodaja') + '-' + HALO_KIND[kind] + (p.city ? '/' + slug(p.city) : ''));
    if (num(p.priceMin) != null) u.searchParams.set('cena_d_from', num(p.priceMin));
    if (num(p.priceMax) != null) u.searchParams.set('cena_d_to', num(p.priceMax));
    if (num(p.priceMin) != null || num(p.priceMax) != null) u.searchParams.set('cena_d_unit', 4);
    if (kind !== 'plac') {
      if (num(p.m2Min) != null) u.searchParams.set('kvadratura_d_from', num(p.m2Min));
      if (num(p.m2Max) != null) u.searchParams.set('kvadratura_d_to', num(p.m2Max));
      if (num(p.m2Min) != null || num(p.m2Max) != null) u.searchParams.set('kvadratura_d_unit', 1);
    }
    return { url: u.href, exact: true };
  }

  const Z4_KIND = { stan: 'stanova', kuca: 'kuca', plac: 'placeva', poslovni: 'poslovnih-prostora', garaza: 'garaza-i-parkinga' };
  function zida(p, kind) {
    let path = '/' + (p.deal === 'izdavanje' ? 'izdavanje' : 'prodaja') + '-' + Z4_KIND[kind] + '/' + (p.city ? slug(p.city) : 'beograd');
    if (num(p.priceMax) != null) path += '/do-' + num(p.priceMax) + '-evra';
    const u = new URL('https://www.4zida.rs' + path);
    if (num(p.priceMin) != null) u.searchParams.set('skuplje_od', num(p.priceMin) + 'eur');
    if (num(p.ppmMin) != null) u.searchParams.set('m2_skuplji_od', num(p.ppmMin));
    if (num(p.ppmMax) != null) u.searchParams.set('m2_jeftiniji_od', num(p.ppmMax));
    if (p.uknjizeno && p.deal !== 'izdavanje') u.searchParams.set('uknjizeno', 'da');
    u.searchParams.set('sortiranje', 'najnoviji');
    return { url: u.href, exact: true };
  }

  /* Nekretnine.rs: /prodaja-stanova/beograd/ – filtere cene i kvadrature proverava dodatak */
  const NR_KIND = { stan: 'stanova', kuca: 'samostalnih-kuca', plac: 'zemljista', poslovni: 'lokala', garaza: 'garaza' };
  function nekretnine(p, kind) {
    return { url: 'https://www.nekretnine.rs/' + (p.deal === 'izdavanje' ? 'izdavanje' : 'prodaja') + '-' + NR_KIND[kind] + '/' + (p.city ? slug(p.city) : 'beograd') + '/', exact: true };
  }
  /* City Expert: samo Beograd i Novi Sad, sve vrste na jednom spisku */
  function cityexpert(p, kind) {
    const c = slug(p.city || 'beograd');
    if (c !== 'beograd' && c !== 'novi-sad') return null;
    if (kind !== 'stan' && kind !== 'kuca' && kind !== 'poslovni') return null;
    return { url: 'https://cityexpert.rs/' + (p.deal === 'izdavanje' ? 'izdavanje-nekretnina' : 'prodaja-nekretnina') + '/' + c, exact: true, all: true };
  }

  const BUILDERS = { kp, halo, '4zida': zida, nekretnine, cityexpert };

  /* sve pretrage za jedan profil: [{url, site, kind, deal, label, custom}] */
  function buildSearches(p) {
    const out = [];
    const kinds = (p.kinds && p.kinds.length) ? p.kinds : ['stan'];
    (p.sites || []).forEach((site) => {
      const b = BUILDERS[site];
      if (!b) return;
      kinds.forEach((kind) => {
        const r = b(p, kind);
        if (r && r.all && out.some((o) => o.url === r.url)) return;
        if (r) out.push({ url: r.url, site, kind: r.all ? null : kind, deal: p.deal || 'prodaja', label: SITE_NAMES[site] + ' – ' + KINDS[kind].label + (r.exact ? '' : ' (sve nekretnine, filtrira dodatak)'), custom: false });
      });
    });
    (p.custom || []).forEach((c) => {
      const url = typeof c === 'string' ? c : c.url;
      if (!url) return;
      let site = 'web', host = '';
      try {
        host = new URL(url).hostname.replace(/^www\./, '');
        site = /halooglasi/.test(host) ? 'halo' : /kupujemprodajem/.test(host) ? 'kp' : /4zida/.test(host) ? '4zida' : /nekretnine\.rs/.test(host) ? 'nekretnine' : /cityexpert/.test(host) ? 'cityexpert' : /nadjidom/.test(host) ? 'nadjidom' : 'web';
      } catch (e) { return; }
      out.push({ url, site, kind: null, deal: p.deal || 'prodaja', label: (c && c.name) || ((SITE_NAMES[site] || host) + ' – sopstvena pretraga'), custom: true });
    });
    const seen = new Set();
    return out.filter((s) => !seen.has(s.url) && seen.add(s.url));
  }

  /* jednostavne adrese za sajtove koje dodatak ne prati (samo za otvaranje) */
  const KIND_WORD = { stan: 'stan', kuca: 'kuća', plac: 'plac', poslovni: 'poslovni prostor', garaza: 'garaža' };
  /* Google pretraga: oglasi sa svih sajtova odjednom, sa filterom datuma (relevantni rezultati, bez vesti i blogova) */
  function googleUrl(p, kind, area) {
    const words = [(p.deal === 'izdavanje' ? 'izdavanje' : 'prodaja'), KIND_WORD[kind || (p.kinds || [])[0] || 'stan'], area ? '"' + area + '"' : '', p.city || ''];
    if (num(p.priceMax) != null) words.push('cena');
    const q = words.filter(Boolean).join(' ') + ' -vesti -blog -forum';
    const u = new URL('https://www.google.com/search');
    u.searchParams.set('q', q);
    const d = num(p.periodDays);
    if (d) u.searchParams.set('tbs', d <= 1 ? 'qdr:d' : d <= 7 ? 'qdr:w' : d <= 31 ? 'qdr:m' : d <= 186 ? 'qdr:m6' : 'qdr:y');
    u.searchParams.set('hl', 'sr');
    return u.href;
  }
  /* isti oglas na Google-u: naslov + traži po slici (Google Lens nalazi iste fotografije na drugim sajtovima) */
  function googleAd(ad) {
    const t = String(ad.title || '').replace(/["']/g, '').slice(0, 90);
    return {
      text: 'https://www.google.com/search?hl=sr&q=' + encodeURIComponent('"' + t + '"' + (ad.m2 ? ' ' + Math.round(ad.m2) + 'm2' : '')),
      image: ad.image ? 'https://lens.google.com/uploadbyurl?url=' + encodeURIComponent(ad.image) : null
    };
  }

  function otherLinks(p) {
    return [
      { name: 'NadjiDom', url: 'https://www.nadjidom.com/' },
      { name: 'Sasomange', url: 'https://sasomange.rs/' },
      { name: 'RGZ – Registar cena (stvarne prodajne cene)', url: 'https://katastar.rgz.gov.rs/RegistarCenaNepokretnosti/' },
      { name: 'RGZ – eKatastar (vlasnik, tereti)', url: 'https://katastar.rgz.gov.rs/eKatastarPublic/' }
    ];
  }

  function defaultProfile() {
    return {
      id: 'p1', name: 'Stanovi – Borča i okolina', enabled: true, notify: true,
      deal: 'prodaja', kinds: ['stan'], city: 'Beograd',
      areas: ['Borča', 'Ovča', 'Padinska Skela', 'Krnjača', 'Kotež'],
      priceMin: 20000, priceMax: 100000, ppmMin: '', ppmMax: '', m2Min: '', m2Max: '', roomsMin: '', roomsMax: '',
      periodDays: 30, floorNotGround: false, floorNotTop: false, uknjizeno: false,
      wordsIn: '', wordsOut: '',
      sites: ['halo', '4zida', 'kp', 'nekretnine', 'cityexpert'],
      custom: [
        { name: 'KP – Stanovi Borča i okolina (iz Atmos Stan)', url: 'https://www.kupujemprodajem.com/nekretnine-prodaja/stanovi/pretraga?categoryId=2821&groupId=2822&priceFrom=20000&priceTo=85000&currency=eur&realEstateLocation=1030&realEstateLocation=4848&realEstateLocation=4847&realEstateLocation=794&realEstateLocation=1078&order=posted%20desc' },
        { name: '4zida – Borča, Ovča, Krnjača, Kotež (iz Atmos Stan)', url: 'https://www.4zida.rs/prodaja-stanova/ovca-palilula-opstina-beograd/do-100000-evra?mesto=borca-palilula-opstina-beograd&mesto=borca-greda-palilula-opstina-beograd&mesto=krnjaca-palilula-opstina-beograd&mesto=pancevacki-put-palilula-opstina-beograd&mesto=kotez-palilula-opstina-beograd&skuplje_od=20000eur' }
      ],
      t: 0
    };
  }

  const kpCity = (c) => !!KP_CITY[slug(c)];
  root.AtmosSites = { KINDS, DEALS, SITE_NAMES, AUTO_SITES, buildSearches, otherLinks, googleUrl, googleAd, defaultProfile, slug, kpCity };
})(typeof self !== 'undefined' ? self : this);
