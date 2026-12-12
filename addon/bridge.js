/* Pretraga nekretnina – veza između aplikacije (stranice) i dodatka */
(function () {
  'use strict';
  const V = chrome.runtime.getManifest().version;
  document.documentElement.setAttribute('data-atmos-ext', V);
  const post = (m) => window.postMessage(Object.assign({ atmosExt: true }, m), location.origin);

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.atmosApp !== true) return;
    const { id, type, data } = e.data;
    try {
      chrome.runtime.sendMessage(Object.assign({ type }, data || {}, type === 'setConfig' ? { data } : {}), (reply) => {
        const err = chrome.runtime.lastError;
        post({ id, reply: err ? { error: err.message } : reply });
      });
    } catch (err) {
      post({ id, reply: { error: 'Dodatak je ažuriran – osveži stranicu (F5).' } });
    }
  });

  chrome.runtime.onMessage.addListener((msg) => { if (msg && msg.toApp) post({ push: msg }); });
  post({ ready: true, version: V });
})();
