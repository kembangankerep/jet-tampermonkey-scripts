// ==UserScript==
// @name         JMS - Spoof Chrome & Auto Dismiss Alert
// @namespace    local.jms.chrome.spoof
// @version      1.0
// @updateURL    https://raw.githubusercontent.com/kembangankerep/jet-tampermonkey-scripts/main/jms-spoof-chrome-auto-dismiss.user.js
// @downloadURL  https://raw.githubusercontent.com/kembangankerep/jet-tampermonkey-scripts/main/jms-spoof-chrome-auto-dismiss.user.js
// @match        https://jms.jntexpress.id/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  const CHROME_UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

  const PRINT_WARN_PATTERNS = [
    '谷歌浏览器',
    'google chrome',
    '进行打印',
    'mencetak',
  ];

  function isPrintWarning(msg) {
    const s = String(msg || '').toLowerCase();
    return PRINT_WARN_PATTERNS.some(p => s.includes(p));
  }

  // 1. Spoof User-Agent ke Chrome
  try {
    Object.defineProperty(navigator, 'userAgent', {
      get: () => CHROME_UA,
      configurable: true,
    });
  } catch (_) {}

  try {
    Object.defineProperty(navigator, 'vendor', {
      get: () => 'Google Inc.',
      configurable: true,
    });
  } catch (_) {}

  // 2. Spoof userAgentData (Client Hints di Edge/Chromium)
  try {
    if (navigator.userAgentData) {
      const fakeBrands = [
        { brand: 'Google Chrome', version: '131' },
        { brand: 'Chromium', version: '131' },
        { brand: 'Not_A Brand', version: '24' },
      ];
      Object.defineProperty(navigator, 'userAgentData', {
        get: () => ({
          brands: fakeBrands,
          mobile: false,
          platform: 'Windows',
          getHighEntropyValues: async hints => {
            const out = {
              brands: fakeBrands,
              mobile: false,
              platform: 'Windows',
              platformVersion: '15.0.0',
              architecture: 'x86',
              bitness: '64',
              model: '',
            };
            if (Array.isArray(hints)) {
              for (const h of hints) {
                if (!(h in out)) out[h] = '';
              }
            }
            return out;
          },
          toJSON: () => ({
            brands: fakeBrands,
            mobile: false,
            platform: 'Windows',
          }),
        }),
        configurable: true,
      });
    }
  } catch (_) {}

  // 3. Auto-dismiss alert/confirm khusus peringatan browser cetak
  const origAlert = window.alert.bind(window);
  const origConfirm = window.confirm.bind(window);

  window.alert = function (message) {
    if (isPrintWarning(message)) {
      console.info('[JMS-SPOOF] Auto-dismissed print alert:', message);
      return;
    }
    return origAlert(message);
  };

  window.confirm = function (message) {
    if (isPrintWarning(message)) {
      console.info('[JMS-SPOOF] Auto-confirmed print dialog:', message);
      return true;
    }
    return origConfirm(message);
  };
})();