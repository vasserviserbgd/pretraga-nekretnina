/* Pretraga nekretnina – dodatak: pokreće motor pretrage (engine.js) u pregledaču */
importScripts('extract.js', 'sites.js', 'mesta.js', 'engine.js');
const APP_URL = 'https://vasserviserbgd.github.io/pretraga-nekretnina/';
const VERSION = chrome.runtime.getManifest().version;

const E = self.AtmosEngine.create({
  version: VERSION,
  appUrl: APP_URL,
  get: (keys) => chrome.storage.local.get(keys),
  set: (obj) => chrome.storage.local.set(obj),
  async fetchText(url) {
    const r = await fetch(url, { credentials: 'include', cache: 'no-store', headers: { 'Accept': 'text/html,application/xhtml+xml' } });
    if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
    return await r.text();
  },
  async fetchBlob(url) {
    const r = await fetch(url, { credentials: 'omit' });
    if (!r.ok) throw new Error('img');
    return await r.blob();
  },
  async notify(n) {
    chrome.notifications.create(n.id, {
      type: 'basic', iconUrl: 'icons/icon128.png', title: n.title, message: n.message, contextMessage: n.context || '', priority: 1
    });
  },
  async badge(n) {
    await chrome.action.setBadgeBackgroundColor({ color: '#d9480f' });
    await chrome.action.setBadgeText({ text: n ? String(n > 99 ? '99+' : n) : '' });
  },
  async tellApp(msg) {
    const tabs = await chrome.tabs.query({ url: [APP_URL + '*', 'http://localhost/*', 'http://127.0.0.1/*'] });
    for (const t of tabs) chrome.tabs.sendMessage(t.id, Object.assign({ toApp: true }, msg)).catch(() => { });
  },
  schedule: setupAlarm,
  openApp: (hash) => chrome.tabs.create({ url: APP_URL + (hash || '') })
});

async function setupAlarm() {
  const { settings } = await E.getCfg();
  const per = Math.max(10, +settings.intervalMin || 30);
  const a = await chrome.alarms.get('scan');
  if (a && a.periodInMinutes === per) return;
  await chrome.alarms.clear('scan');
  chrome.alarms.create('scan', { delayInMinutes: 1, periodInMinutes: per });
}

chrome.runtime.onInstalled.addListener(async (d) => {
  await setupAlarm();
  if (d.reason === 'install') chrome.tabs.create({ url: APP_URL + '#dodatak' });
});
chrome.runtime.onStartup.addListener(setupAlarm);
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'scan') E.scan(); });

chrome.notifications.onClicked.addListener(async (id) => {
  const parts = id.split('|');
  if (parts[0] === 'ad') {
    const url = await E.openListing(parts[1]);
    if (url) chrome.tabs.create({ url });
  } else chrome.tabs.create({ url: APP_URL + '#oglasi' });
  chrome.notifications.clear(id);
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  E.handle(msg).then(reply, (e) => reply({ error: String(e && e.message || e) }));
  return true;
});
