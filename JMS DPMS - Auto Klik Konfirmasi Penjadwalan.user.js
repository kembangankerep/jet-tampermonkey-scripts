// ==UserScript==
// @name         JMS DPMS - Auto Klik Konfirmasi Penjadwalan
// @namespace    local.jms.autoconfirm.penjadwalan
// @version      1.0.0
// @updateURL    https://raw.githubusercontent.com/kembangankerep/jet-tampermonkey-scripts/main/jms-auto-confirm-penjadwalan.user.js
// @downloadURL  https://raw.githubusercontent.com/kembangankerep/jet-tampermonkey-scripts/main/jms-auto-confirm-penjadwalan.user.js
// @match        https://jms.jntexpress.id/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  const norm = s => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const clickedBoxes = new WeakSet();

  function getAccessibleDocuments() {
    const docs = [document];
    const frames = document.querySelectorAll('iframe');
    for (let i = 0; i < frames.length; i++) {
      try {
        if (frames[i].contentDocument && frames[i].contentDocument.body) {
          docs.push(frames[i].contentDocument);
        }
      } catch (_) {}
    }
    return docs;
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const win = el.ownerDocument?.defaultView || window;
    const cs = win.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) {
      return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function triggerClick(el) {
    if (!el) return;
    const win = el.ownerDocument?.defaultView || window;
    const r = el.getBoundingClientRect();
    const init = {
      bubbles: true,
      cancelable: true,
      view: win,
      clientX: r.left + r.width / 2,
      clientY: r.top + r.height / 2,
      button: 0,
      buttons: 1,
    };
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      el.dispatchEvent(new MouseEvent(type, init));
    }
    if (typeof el.click === 'function') {
      el.click();
    }
  }

  function findConfirmButton(container) {
    const btns = [...container.querySelectorAll('button, [role="button"]')].filter(isVisible);
    return (
      btns.find(b => {
        const t = norm(b.textContent || '');
        return t === 'konfirmasi' || t === 'ok' || t === '确认' || t.includes('konfirmasi');
      }) || null
    );
  }

  function autoConfirmPenjadwalan() {
    const docs = getAccessibleDocuments();
    for (let d = 0; d < docs.length; d++) {
      const doc = docs[d];
      const containers = [
        ...doc.querySelectorAll(
          '[role="dialog"], .el-dialog, .el-message-box, .ant-modal, [class*="modal"], [class*="dialog"]'
        ),
      ].filter(el => {
        if (!isVisible(el) || clickedBoxes.has(el)) return false;
        const txt = norm(el.textContent || '');
        const hasKeyword =
          txt.includes('belum di-pickup') ||
          txt.includes('belum dipickup') ||
          txt.includes('penjadwalan') ||
          txt.includes('调度');
        if (!hasKeyword) return false;
        const r = el.getBoundingClientRect();
        return r.width >= 200 && r.width <= 760 && r.height >= 120 && r.height <= 560;
      });

      for (let i = 0; i < containers.length; i++) {
        const box = containers[i];
        const btn = findConfirmButton(box);
        if (btn) {
          clickedBoxes.add(box);
          triggerClick(btn);
          setTimeout(() => clickedBoxes.delete(box), 1500);
        }
      }
    }
  }

  let timer = null;
  const observer = new MutationObserver(() => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      autoConfirmPenjadwalan();
    }, 150);
  });

  observer.observe(document.documentElement, { childList: true, subtree: true });
  autoConfirmPenjadwalan();
})();