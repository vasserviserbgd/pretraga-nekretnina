/* Pretraga nekretnina – gradovi, opštine i naselja za izbor u pretrazi.
   Veći gradovi imaju opštine i naselja, ostali se biraju sa spiska.
   Isti fajl koriste aplikacija i motor pretrage (izbor opštine obuhvata i njena naselja). */
(function (root) {
  'use strict';

  /* veći gradovi: grupa = opština (ili deo grada), stavke = naselja */
  const VELIKI = {
    'Beograd': [
      ['Stari grad', ['Dorćol', 'Centar', 'Kosančićev venac', 'Skadarlija', 'Studentski trg', 'Terazije', 'Knez Mihailova']],
      ['Vračar', ['Crveni krst', 'Neimar', 'Čubura', 'Kalenić', 'Hram', 'Slavija', 'Južni bulevar', 'Gradić Pejton']],
      ['Savski venac', ['Dedinje', 'Senjak', 'Topčider', 'Savamala', 'Beograd na vodi', 'Sajam', 'Prokop', 'Lisičji potok', 'Bulevar oslobođenja']],
      ['Novi Beograd', ['Blokovi', 'Bežanija', 'Bežanijska kosa', 'Fontana', 'Ledine', 'Paviljoni', 'Tošin bunar', 'Studentski grad', 'Savski nasip', 'Arena']],
      ['Zemun', ['Gornji grad', 'Donji grad', 'Kalvarija', 'Novi grad', 'Altina', 'Galenika', 'Nova Galenika', 'Plavi horizonti', 'Zemun polje', 'Batajnica', 'Meandri', 'Ugrinovci']],
      ['Zvezdara', ['Đeram', 'Lion', 'Bulbulder', 'Cvetkova pijaca', 'Učiteljsko naselje', 'Zeleno brdo', 'Mirijevo', 'Mali Mokri Lug', 'Veliki Mokri Lug', 'Olimp', 'Severni bulevar', 'Rudo']],
      ['Voždovac', ['Autokomanda', 'Banjica', 'Braće Jerković', 'Medaković', 'Dušanovac', 'Konjarnik', 'Šumice', 'Kumodraž', 'Jajinci', 'Trošarina', 'Stepa Stepanović', 'Beli potok', 'Ripanj', 'Pinosava', 'Zuce']],
      ['Palilula', ['Tašmajdan', 'Hadžipopovac', 'Bogoslovija', 'Profesorska kolonija', 'Karaburma', 'Višnjica', 'Višnjička banja', 'Rospi ćuprija', 'Slanci', 'Veliko Selo', 'Krnjača', 'Borča', 'Ovča', 'Kotež', 'Padinska Skela']],
      ['Čukarica', ['Banovo brdo', 'Žarkovo', 'Julino brdo', 'Cerak', 'Cerak vinogradi', 'Vidikovac', 'Filmski grad', 'Golf naselje', 'Bele vode', 'Makiš', 'Železnik', 'Sremčica', 'Umka', 'Ostružnica', 'Rušanj']],
      ['Rakovica', ['Kanarevo brdo', 'Miljakovac', 'Labudovo brdo', 'Petlovo brdo', 'Skojevsko naselje', 'Straževica', 'Sunčani breg', 'Resnik', 'Kijevo', 'Jelezovac']],
      ['Surčin', ['Surčin', 'Jakovo', 'Bečmen', 'Boljevci', 'Dobanovci', 'Petrovčić', 'Progar']],
      ['Grocka', ['Grocka', 'Vinča', 'Leštane', 'Boleč', 'Ritopek', 'Kaluđerica', 'Vrčin', 'Umčari', 'Zaklopača']],
      ['Obrenovac', ['Obrenovac', 'Zabrežje', 'Barič', 'Mislođin']],
      ['Lazarevac', ['Lazarevac', 'Šopić', 'Vreoci']],
      ['Mladenovac', ['Mladenovac', 'Kovačevac', 'Međulužje']],
      ['Barajevo', ['Barajevo', 'Lisović', 'Guncati']],
      ['Sopot', ['Sopot', 'Ralja', 'Mali Požarevac']]
    ],
    'Novi Sad': [
      ['Novi Sad', ['Centar', 'Stari grad', 'Liman', 'Grbavica', 'Adamovićevo naselje', 'Detelinara', 'Novo naselje', 'Bistrica', 'Telep', 'Adice', 'Podbara', 'Salajka', 'Rotkvarija', 'Banatić', 'Avijatičarsko naselje', 'Klisa', 'Sajlovo', 'Satelit', 'Socijalno', 'Šangaj', 'Sajam', 'Veternik', 'Futog', 'Kać', 'Kovilj', 'Rumenka', 'Čenej', 'Begeč']],
      ['Petrovaradin', ['Petrovaradin', 'Sremska Kamenica', 'Tatarsko brdo', 'Ledinci', 'Bukovac']]
    ],
    'Niš': [
      ['Medijana', ['Centar', 'Bulevar Nemanjića', 'Ledena stena', 'Duvanište', 'Bubanj', 'Ćele kula']],
      ['Palilula', ['Palilula', 'Kovanluk', 'Delijski vis', 'Apelovac', 'Krivi vir']],
      ['Pantelej', ['Pantelej', 'Durlan', 'Kalač brdo', 'Komren']],
      ['Crveni Krst', ['Crveni krst', 'Medoševac', 'Branko Bjegović', 'Beverli hils']],
      ['Niška Banja', ['Niška Banja']]
    ],
    'Kragujevac': [
      ['Kragujevac', ['Centar', 'Aerodrom', 'Stari Aerodrom', 'Bubanj', 'Pivara', 'Stanovo', 'Erdoglija', 'Vašarište', 'Sušica', 'Bresnica', 'Palilula', 'Ilićevo', 'Denino brdo', 'Šumarice', 'Korićani']]
    ]
  };

  /* ostali gradovi i mesta */
  const OSTALI = ['Aleksinac', 'Apatin', 'Aranđelovac', 'Arilje', 'Bačka Palanka', 'Bačka Topola', 'Bajina Bašta', 'Bečej', 'Bor',
    'Čačak', 'Ćuprija', 'Divčibare', 'Gornji Milanovac', 'Inđija', 'Ivanjica', 'Jagodina', 'Kikinda', 'Kladovo', 'Knjaževac', 'Kopaonik',
    'Kraljevo', 'Kruševac', 'Kula', 'Leskovac', 'Loznica', 'Negotin', 'Novi Pazar', 'Pančevo', 'Paraćin', 'Pirot', 'Požarevac', 'Požega',
    'Prijepolje', 'Prokuplje', 'Ruma', 'Šabac', 'Senta', 'Smederevo', 'Smederevska Palanka', 'Sokobanja', 'Sombor', 'Sremska Mitrovica',
    'Sremski Karlovci', 'Stara Pazova', 'Subotica', 'Temerin', 'Užice', 'Valjevo', 'Vranje', 'Vrbas', 'Vrnjačka Banja', 'Vršac',
    'Zaječar', 'Zlatibor', 'Zrenjanin'];

  const norm = (s) => String(s || '').toLowerCase().replace(/đ/g, 'dj').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
  const findCity = (city) => { const n = norm(city); return Object.keys(VELIKI).find((c) => norm(c) === n) || null; };

  /* opštine i naselja grada (prazno za manja mesta) */
  function groups(city) { const c = findCity(city); return c ? VELIKI[c] : []; }

  /* izabrani krajevi → reči za proveru oglasa: opština obuhvata i sva svoja naselja */
  function expand(city, areas) {
    const g = groups(city), out = [];
    (areas || []).forEach((a) => {
      out.push(a);
      const grp = g.find(([name]) => norm(name) === norm(a));
      if (grp) grp[1].forEach((x) => { if (norm(x) !== norm(a)) out.push(x); });
    });
    return out;
  }

  /* sva naselja grada (bez opština i opštih reči), da se iz naslova vidi kom kraju oglas pripada */
  const OPSTE = new Set(['centar', 'stari grad', 'sajam', 'hram', 'blokovi', 'arena', 'palilula', 'crveni krst']);
  function naselja(city) {
    const out = [];
    groups(city).forEach(([, list]) => list.forEach((x) => { if (!OPSTE.has(norm(x))) out.push(x); }));
    return out;
  }

  root.AtmosMesta = { VELIKI, OSTALI, groups, expand, naselja, isBig: (c) => !!findCity(c) };
})(typeof self !== 'undefined' ? self : this);
