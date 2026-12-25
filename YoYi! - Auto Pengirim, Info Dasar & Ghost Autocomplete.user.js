// ==UserScript==
// @name         YoYi! - Auto Pengirim, Info Dasar & Ghost Autocomplete
// @namespace    local.yoyi.orderhelper
// @version      1.9.21
// @updateURL    https://raw.githubusercontent.com/kembangankerep/jet-tampermonkey-scripts/main/yoyi-auto-pengirim-ghost-autocomplete.user.js
// @downloadURL  https://raw.githubusercontent.com/kembangankerep/jet-tampermonkey-scripts/main/yoyi-auto-pengirim-ghost-autocomplete.user.js
// @match        https://yoyi-site.jntexpress.id/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  const SENDER_KEY = 'yoyi_ant_sender_v14';
  const BASIC_KEY = 'yoyi_ant_basic_v145';
  const SENDER_BOOK_KEY = 'yoyi_sender_book_v1';
  const RECEIVER_BOOK_KEY = 'yoyi_receiver_book_v1';
  const GHOST_ENABLED_KEY = 'yoyi_ghost_autocomplete_enabled_v1';
  const MAX_BOOK_ITEMS = 500;

  const STYLE_ID = 'yoyi-hide-red-validation-style';
  const STEALTH_STYLE_ID = 'yoyi-stealth-dropdown-style';
  const ANIM_STYLE_ID = 'yoyi-longpress-anim-style';
  const TOOLTIP_ID = 'yoyi-hover-info-box';
  const GHOST_STYLE_ID = 'yoyi-ghost-autocomplete-style';
  const TOGGLE_ID = 'yoyi-ghost-bottom-toggle';
  const WIN10_TOAST_CONTAINER_ID = 'yoyi-win10-toast-container';

  const DEFAULT_SENDER_ADDRESS = 'JAKARTA BARAT';
  const SENDER_ADDR_CYCLE_OPTIONS = ['KEMBANGAN KEREP JAKARTA', 'JAKARTA BARAT'];
  const OTHER_FEE_STEP = 1000;
  const LONG_PRESS_CIRCLE_X = '⊗';

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const norm = s => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();

  let suppressToastCount = 0;
  let allowAutoSave = false;
  let userInteracted = false;
  let isProgrammaticUpdate = false;
  let scrollLockActive = false;
  let lockedSnap = null;
  let postPrintConfirmTimer = null;

  const ghostState = {
    sender: { match: null, input: null, overlay: null, hint: null },
    receiver: { match: null, input: null, overlay: null, hint: null },
  };

  function isGhostEnabled() {
    const raw = localStorage.getItem(GHOST_ENABLED_KEY);
    if (raw === null) return false; // Default OFF agar aman untuk shift lain
    return raw === '1' || raw === 'true';
  }

  function setGhostEnabled(enabled) {
    localStorage.setItem(GHOST_ENABLED_KEY, enabled ? '1' : '0');
    if (!enabled) {
      clearGhost('sender');
      clearGhost('receiver');
    } else {
      updateGhostForRole('sender');
      updateGhostForRole('receiver');
    }
    syncGhostToggleUI();
  }

  const CSS_RULES = `
    .el-form-item.is-error .el-input__inner,
    .el-form-item.is-error .el-textarea__inner,
    .el-form-item.is-error .el-select .el-input__inner,
    .el-input.is-error .el-input__inner,
    .el-textarea.is-error .el-textarea__inner,
    .ant-form-item-has-error .ant-input,
    .ant-form-item-has-error .ant-input-affix-wrapper,
    .ant-form-item-has-error .ant-input-number,
    .ant-form-item-has-error .ant-select-selector,
    .ant-input-affix-wrapper-status-error,
    .ant-input-status-error,
    input[aria-invalid="true"],
    textarea[aria-invalid="true"] {
      border-color: #dcdfe6 !important;
      box-shadow: none !important;
    }

    .el-form-item__error,
    .ant-form-item-explain-error {
      display: none !important;
    }
  `;

  const STEALTH_CSS = `
    .ant-select-dropdown,
    .ant-select-dropdown * {
      opacity: 0 !important;
      pointer-events: none !important;
      transition: none !important;
      animation: none !important;
    }
  `;

  const LONG_PRESS_ANIM_CSS = `
    @keyframes yoyiCircleXPop {
      0% { transform: scale(0.65) rotate(-35deg); opacity: 0.35; }
      65% { transform: scale(1.14) rotate(8deg); opacity: 1; }
      100% { transform: scale(1) rotate(0deg); opacity: 1; }
    }
    .yoyi-helper-btn {
      transition: transform 0.14s ease, background-color 0.16s ease, border-color 0.16s ease, color 0.16s ease !important;
    }
    .yoyi-helper-btn.yoyi-longpress-active {
      background: #fef2f2 !important;
      border-color: #ef4444 !important;
      color: #dc2626 !important;
      animation: yoyiCircleXPop 0.24s cubic-bezier(0.22, 1, 0.36, 1) forwards !important;
    }
  `;

  const GHOST_CSS = `
    .yoyi-ghost-wrap {
      position: relative !important;
    }
    .yoyi-ghost-overlay {
      position: absolute;
      inset: 0;
      pointer-events: none;
      overflow: hidden;
      white-space: pre;
      display: flex;
      align-items: center;
      color: #9ca3af;
      z-index: 2;
    }
    .yoyi-ghost-typed {
      visibility: hidden;
      white-space: pre;
    }
    .yoyi-ghost-rest {
      color: #9ca3af;
      white-space: pre;
    }
    .yoyi-ghost-hint {
      position: absolute;
      right: 8px;
      top: 50%;
      transform: translateY(-50%);
      font-size: 10px;
      font-weight: 600;
      color: #6b7280;
      background: #f3f4f6;
      border: 1px solid #d1d5db;
      border-radius: 3px;
      padding: 0 5px;
      line-height: 16px;
      pointer-events: none;
      z-index: 3;
      display: none;
    }
    #${TOGGLE_ID} {
      position: fixed;
      top: 68px;
      right: 14px;
      z-index: 999990;
      display: inline-flex;
      align-items: center;
      padding: 2px 4px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.75);
      border: 1px solid rgba(148, 163, 184, 0.45);
      box-shadow: none;
      opacity: 0.14;
      transition: opacity 0.16s ease, background-color 0.16s ease;
      cursor: pointer;
      user-select: none;
    }
    #${TOGGLE_ID}:hover,
    #${TOGGLE_ID}:focus-visible {
      opacity: 0.92;
      background: rgba(255, 255, 255, 0.98);
      box-shadow: 0 4px 12px rgba(15, 23, 42, 0.14);
    }
    #${TOGGLE_ID} .yoyi-switch-track {
      position: relative;
      width: 36px;
      height: 20px;
      border-radius: 999px;
      background: #cbd5e1;
      transition: background-color 0.18s ease;
      flex-shrink: 0;
    }
    #${TOGGLE_ID}[data-active="1"] .yoyi-switch-track {
      background: #16a34a;
    }
    #${TOGGLE_ID} .yoyi-switch-thumb {
      position: absolute;
      top: 2px;
      left: 2px;
      width: 16px;
      height: 16px;
      border-radius: 50%;
      background: #ffffff;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
      transition: transform 0.18s ease;
    }
    #${TOGGLE_ID}[data-active="1"] .yoyi-switch-thumb {
      transform: translateX(16px);
    }
  `;

  function showHoverBox(anchorEl, text) {
    if (!anchorEl || !document.body || !text) return;
    let box = document.getElementById(TOOLTIP_ID);
    if (!box) {
      box = document.createElement('div');
      box.id = TOOLTIP_ID;
      box.style.cssText =
        'position:fixed;z-index:999999;pointer-events:none;' +
        'background:#111827;color:#f9fafb;border:1px solid #374151;' +
        'border-radius:6px;padding:6px 11px;font-size:12px;font-weight:500;' +
        'line-height:1.35;box-shadow:0 8px 20px rgba(0,0,0,0.28);white-space:nowrap;';
      document.body.appendChild(box);
    }
    box.textContent = text;
    box.style.display = 'block';

    const rect = anchorEl.getBoundingClientRect();
    const boxRect = box.getBoundingClientRect();
    let top = rect.top - boxRect.height - 8;
    if (top < 8) top = rect.bottom + 8;
    let left = rect.left + rect.width / 2 - boxRect.width / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - boxRect.width - 8));

    box.style.top = `${Math.round(top)}px`;
    box.style.left = `${Math.round(left)}px`;
  }

  function hideHoverBox() {
    const box = document.getElementById(TOOLTIP_ID);
    if (box) box.style.display = 'none';
  }

  function setButtonTooltip(el, text) {
    if (!el) return;
    if (el.hasAttribute('title')) el.removeAttribute('title');
    el.dataset.yoyiTooltip = text || '';
    if (el.dataset.yoyiTooltipBound === '1') return;
    el.dataset.yoyiTooltipBound = '1';

    el.addEventListener('mouseenter', () => {
      const msg = el.dataset.yoyiTooltip;
      if (msg) showHoverBox(el, msg);
    });
    el.addEventListener('mousemove', () => {
      const msg = el.dataset.yoyiTooltip;
      if (msg) showHoverBox(el, msg);
    });
    el.addEventListener('mouseleave', hideHoverBox);
    el.addEventListener('pointerdown', hideHoverBox);
  }

  function setLongPressVisualState(btn, active, baseLabel) {
    if (!btn) return;
    if (!btn.dataset.yoyiBaseLabel && baseLabel) btn.dataset.yoyiBaseLabel = baseLabel;
    const restoreLabel = btn.dataset.yoyiBaseLabel || btn.textContent;
    if (active) {
      btn.classList.add('yoyi-longpress-active');
      btn.textContent = LONG_PRESS_CIRCLE_X;
    } else {
      btn.classList.remove('yoyi-longpress-active');
      btn.textContent = restoreLabel;
    }
  }

  function bindLongPressBehavior(btn, baseLabel, onLongPress, repeatIntervalMs = 0, showCircleX = true) {
    if (!btn) return;
    btn.dataset.yoyiBaseLabel = baseLabel;

    let holdTimer = null;
    let repeatTimer = null;
    let revertTimer = null;
    let isHolding = false;
    let longPressFired = false;

    const clearHoldTimers = () => {
      if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
      if (repeatTimer) { clearInterval(repeatTimer); repeatTimer = null; }
    };

    const restoreNow = () => {
      if (revertTimer) { clearTimeout(revertTimer); revertTimer = null; }
      if (showCircleX) setLongPressVisualState(btn, false, baseLabel);
    };

    const scheduleRestoreVisual = (delayMs = 380) => {
      if (!showCircleX) return;
      if (revertTimer) clearTimeout(revertTimer);
      revertTimer = setTimeout(() => {
        if (!isHolding) setLongPressVisualState(btn, false, baseLabel);
      }, delayMs);
    };

    const startHold = e => {
      if (e.button !== undefined && e.button !== 0) return;
      if (isHolding && repeatTimer) return;
      isHolding = true;
      longPressFired = false;
      clearHoldTimers();
      if (revertTimer) { clearTimeout(revertTimer); revertTimer = null; }
      if (typeof onLongPress === 'function') {
        holdTimer = setTimeout(() => {
          if (!isHolding) return;
          longPressFired = true;
          userInteracted = true;
          allowAutoSave = true;
          if (showCircleX) setLongPressVisualState(btn, true, baseLabel);
          onLongPress(false);
          if (repeatIntervalMs > 0) {
            repeatTimer = setInterval(() => {
              if (!isHolding) {
                clearHoldTimers();
                restoreNow();
                return;
              }
              onLongPress(true);
            }, repeatIntervalMs);
          }
        }, 500);
      }
    };

    const finishHold = () => {
      isHolding = false;
      clearHoldTimers();
      if (showCircleX && btn.classList.contains('yoyi-longpress-active')) {
        scheduleRestoreVisual(380);
      }
    };

    btn.addEventListener('pointerdown', startHold);
    btn.addEventListener('mousedown', startHold);
    btn.addEventListener('pointerup', finishHold);
    btn.addEventListener('mouseup', finishHold);
    btn.addEventListener('pointercancel', finishHold);
    window.addEventListener('pointerup', finishHold);
    window.addEventListener('mouseup', finishHold);
    window.addEventListener('pointercancel', finishHold);
    window.addEventListener('blur', finishHold);

    btn.addEventListener('click', e => {
      isHolding = false;
      clearHoldTimers();
      if (longPressFired) {
        longPressFired = false;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (showCircleX) scheduleRestoreVisual(380);
      } else if (showCircleX) {
        restoreNow();
      }
    }, true);
  }

  function getScrollContainers() {
    const list = [];
    for (const el of document.querySelectorAll('*')) {
      if (el.scrollHeight > el.clientHeight + 20) {
        const cs = getComputedStyle(el);
        if (cs.overflowY === 'auto' || cs.overflowY === 'scroll' || cs.overflow === 'auto' || cs.overflow === 'scroll') {
          list.push(el);
        }
      }
    }
    return list;
  }

  function captureScrollSnapshot() {
    const containers = getScrollContainers().map(el => ({ el, top: el.scrollTop, left: el.scrollLeft }));
    return {
      winX: window.scrollX || 0,
      winY: window.scrollY || 0,
      docTop: document.documentElement ? document.documentElement.scrollTop : 0,
      docLeft: document.documentElement ? document.documentElement.scrollLeft : 0,
      bodyTop: document.body ? document.body.scrollTop : 0,
      bodyLeft: document.body ? document.body.scrollLeft : 0,
      containers,
    };
  }

  function restoreScrollSnapshot(snap) {
    if (!snap) return;
    try { window.scrollTo({ top: snap.winY, left: snap.winX, behavior: 'instant' }); } catch (_) { window.scrollTo(snap.winX, snap.winY); }
    if (document.documentElement) {
      document.documentElement.scrollTop = snap.docTop;
      document.documentElement.scrollLeft = snap.docLeft;
    }
    if (document.body) {
      document.body.scrollTop = snap.bodyTop;
      document.body.scrollLeft = snap.bodyLeft;
    }
    for (const c of snap.containers) {
      if (c.el && c.el.isConnected) {
        c.el.scrollTop = c.top;
        c.el.scrollLeft = c.left;
      }
    }
  }

  document.addEventListener('scroll', e => {
    if (!scrollLockActive || !lockedSnap) return;
    e.preventDefault();
    e.stopPropagation();
    restoreScrollSnapshot(lockedSnap);
  }, true);

  async function withLockedScroll(fn, holdAfterMs = 260) {
    const snap = captureScrollSnapshot();
    lockedSnap = snap;
    scrollLockActive = true;
    restoreScrollSnapshot(snap);

    let rafId = 0;
    const rafLoop = () => {
      if (!scrollLockActive || !lockedSnap) return;
      restoreScrollSnapshot(lockedSnap);
      rafId = requestAnimationFrame(rafLoop);
    };
    rafId = requestAnimationFrame(rafLoop);
    const guard = setInterval(() => restoreScrollSnapshot(snap), 10);

    try {
      return await fn(snap);
    } finally {
      restoreScrollSnapshot(snap);
      if (holdAfterMs > 0) await sleep(holdAfterMs);
      restoreScrollSnapshot(snap);
      clearInterval(guard);
      if (rafId) cancelAnimationFrame(rafId);
      scrollLockActive = false;
      lockedSnap = null;
      restoreScrollSnapshot(snap);
    }
  }

  function scrollToTopNow() {
    try { window.scrollTo({ top: 0, left: 0, behavior: 'instant' }); } catch (_) { window.scrollTo(0, 0); }
    if (document.documentElement) document.documentElement.scrollTop = 0;
    if (document.body) document.body.scrollTop = 0;
    for (const el of getScrollContainers()) {
      if (el.scrollTop > 0) el.scrollTop = 0;
    }
  }

  function setStealthDropdown(active) {
    if (!document.head) return;
    const existing = document.getElementById(STEALTH_STYLE_ID);
    if (active) {
      if (!existing) {
        const s = document.createElement('style');
        s.id = STEALTH_STYLE_ID;
        s.textContent = STEALTH_CSS;
        document.head.appendChild(s);
      }
    } else if (existing) {
      existing.remove();
    }
  }

  function injectHideStyle() {
    if (!document.head) return;
    if (!document.getElementById(STYLE_ID)) {
      const styleEl = document.createElement('style');
      styleEl.id = STYLE_ID;
      styleEl.textContent = CSS_RULES;
      document.head.appendChild(styleEl);
    }
    if (!document.getElementById(ANIM_STYLE_ID)) {
      const animEl = document.createElement('style');
      animEl.id = ANIM_STYLE_ID;
      animEl.textContent = LONG_PRESS_ANIM_CSS;
      document.head.appendChild(animEl);
    }
    if (!document.getElementById(GHOST_STYLE_ID)) {
      const ghostEl = document.createElement('style');
      ghostEl.id = GHOST_STYLE_ID;
      ghostEl.textContent = GHOST_CSS;
      document.head.appendChild(ghostEl);
    }
  }

  function restoreHiddenPriceNodes() {
    document.querySelectorAll('[data-yoyi-orig-price]').forEach(el => {
      const orig = el.getAttribute('data-yoyi-orig-price');
      if (orig !== null) {
        for (const child of el.childNodes) {
          if (child.nodeType === Node.TEXT_NODE && child.nodeValue === '') {
            child.nodeValue = orig;
            break;
          }
        }
      }
      el.removeAttribute('data-yoyi-orig-price');
    });
  }

  function isSpamToast(el) {
    if (!el || el.nodeType !== 1) return false;
    const txt = norm(el.textContent || '');
    if (
      txt.includes('harap lengkapi informasi penerima') ||
      txt.includes('请补充寄件人信息') ||
      txt.includes('补充寄件人') ||
      txt.includes('lengkapi informasi')
    ) {
      return el.closest('.ant-message, .ant-notification, [class*="toast"], [class*="message"]') || el;
    }
    return null;
  }

  function hideCurrentSpamToasts() {
    if (suppressToastCount <= 0) return;
    const nodes = [...document.querySelectorAll('div, span, li')];
    for (const n of nodes) {
      const target = isSpamToast(n);
      if (target && target.style.display !== 'none') {
        target.dataset.yoyiHiddenToast = '1';
        target.style.display = 'none';
      }
    }
  }

  async function withSuppressedToasts(fn, holdAfterMs = 300) {
    suppressToastCount++;
    hideCurrentSpamToasts();
    const interval = setInterval(hideCurrentSpamToasts, 50);
    try {
      return await fn();
    } finally {
      if (holdAfterMs > 0) await sleep(holdAfterMs);
      clearInterval(interval);
      suppressToastCount = Math.max(0, suppressToastCount - 1);
      if (suppressToastCount === 0) {
        document.querySelectorAll('[data-yoyi-hiddenToast="1"]').forEach(el => {
          el.style.display = '';
          delete el.dataset.yoyiHiddenToast;
        });
      }
    }
  }

  // ==================== NOTIF KANAN BAWAH TEMA YOYI! (LIGHT MODE, AUTO-LANJUTKAN CETAK) ====================
  function ensureWin10ToastContainer() {
    if (!document.body) return null;
    let box = document.getElementById(WIN10_TOAST_CONTAINER_ID);
    if (!box) {
      box = document.createElement('div');
      box.id = WIN10_TOAST_CONTAINER_ID;
      box.style.cssText =
        'position:fixed;right:16px;bottom:16px;z-index:2147483647;' +
        'display:flex;flex-direction:column;gap:8px;' +
        'width:348px;max-width:calc(100vw - 32px);' +
        'font-family:"Segoe UI",Tahoma,sans-serif;pointer-events:none;';
      document.body.appendChild(box);
    }
    return box;
  }

  function findModalOkButton(modalEl) {
    const btns = [...modalEl.querySelectorAll('button, .ant-btn, [role="button"]')];
    return btns.find(b => /^(ok|lanjutkan|ya)$/i.test((b.textContent || '').trim())) || null;
  }

  function findModalBackdrop(dialogEl) {
    return [...document.querySelectorAll('.ant-modal-mask, .el-overlay, div')].find(d => {
      if (!d || d === dialogEl || d.contains(dialogEl)) return false;
      if (d.id === WIN10_TOAST_CONTAINER_ID || d.closest(`#${WIN10_TOAST_CONTAINER_ID}`)) return false;
      const cs = getComputedStyle(d);
      const r = d.getBoundingClientRect();
      const isMaskClass = d.classList.contains('ant-modal-mask') || d.classList.contains('el-overlay');
      const isFullOverlay = (cs.position === 'fixed' || cs.position === 'absolute') &&
        r.width >= window.innerWidth * 0.9 &&
        r.height >= window.innerHeight * 0.9 &&
        cs.backgroundColor !== 'rgba(0, 0, 0, 0)';
      return isMaskClass || isFullOverlay;
    }) || null;
  }

  let lastPrintToastAt = 0;

  function showWin10PrintSuccessToast(message = 'Order sudah tercetak — cetak berhasil dilanjutkan.') {
    const now = Date.now();
    if (now - lastPrintToastAt < 1200) return;
    lastPrintToastAt = now;

    const container = ensureWin10ToastContainer();
    if (!container) return;

    const toast = document.createElement('div');
    toast.style.cssText =
      'pointer-events:auto;background:#ffffff;color:#1f2937;' +
      'border:1px solid #d1d5db;border-left:4px solid #0f766e;' +
      'box-shadow:0 8px 24px rgba(15, 23, 42, 0.14);padding:11px 14px;' +
      'font-size:12.5px;line-height:1.4;border-radius:4px;';

    const header = document.createElement('div');
    header.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;';
    const title = document.createElement('strong');
    title.textContent = 'Cetak Berhasil';
    title.style.cssText = 'font-size:12.5px;color:#0f766e;letter-spacing:0.2px;';
    const appTag = document.createElement('span');
    appTag.textContent = 'YoYi!';
    appTag.style.cssText =
      'font-size:10.5px;font-weight:600;color:#0f766e;' +
      'background:#f0fdfa;border:1px solid #99f6e4;border-radius:3px;padding:0 5px;';
    header.append(title, appTag);

    const body = document.createElement('div');
    body.textContent = message;
    body.style.cssText = 'color:#374151;';

    toast.append(header, body);
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.transition = 'opacity 0.25s ease';
      toast.style.opacity = '0';
      setTimeout(() => toast.remove(), 260);
    }, 3600);
  }

  function interceptPrintedOrderReminderModals() {
    const candidates = [...document.querySelectorAll('.ant-modal-wrap, .ant-modal-root, .ant-modal, [role="dialog"], .el-message-box__wrapper')];
    for (const el of candidates) {
      if (!el || !el.isConnected) continue;
      if (el.id === WIN10_TOAST_CONTAINER_ID || el.closest(`#${WIN10_TOAST_CONTAINER_ID}`)) continue;
      const text = norm(el.textContent || '');
      if (!text.includes('order sudah tercetak')) continue;

      const dialog = el.closest('.ant-modal-wrap, .ant-modal-root, [role="dialog"], .el-message-box__wrapper') || el;
      const rect = dialog.getBoundingClientRect();
      if (rect.width < 160 || rect.height < 70) continue;

      const backdrop = findModalBackdrop(dialog);
      dialog.style.setProperty('display', 'none', 'important');
      dialog.style.setProperty('visibility', 'hidden', 'important');
      if (backdrop) {
        backdrop.style.setProperty('display', 'none', 'important');
        backdrop.style.setProperty('visibility', 'hidden', 'important');
      }

      if (dialog.dataset.yoyiAutoConfirmed !== '1') {
        dialog.dataset.yoyiAutoConfirmed = '1';
        const okBtn = findModalOkButton(dialog);
        if (okBtn) {
          realClick(okBtn);
          ensureSenderAddressAfterPrintConfirm();
        }
        setTimeout(() => {
          if (backdrop) backdrop.style.setProperty('display', 'none', 'important');
        }, 80);
        showWin10PrintSuccessToast('Order sudah tercetak — cetak berhasil dilanjutkan.');
      }
    }
  }

  function isOptionInteractable(el) {
    if (!el || !el.isConnected) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function setAntInputValue(input, value, fireBlur = false, preventScroll = false) {
    if (!input || value == null) return;
    const proto =
      input.tagName === 'TEXTAREA'
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');

    if (!preventScroll) {
      try { input.focus(); } catch (_) {}
    }
    if (desc && desc.set) {
      desc.set.call(input, String(value));
    } else {
      input.value = String(value);
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    if (fireBlur) {
      input.dispatchEvent(new Event('blur', { bubbles: true }));
    }
  }

  function realClick(el) {
    if (!el) return;
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    }
    if (typeof el.click === 'function') el.click();
  }

  function getAntSelectText(inputEl) {
    if (!inputEl) return '';
    const selectRoot = inputEl.closest('.ant-select') || inputEl.closest('.ant-cascader');
    if (selectRoot) {
      const item = selectRoot.querySelector('.ant-select-selection-item, .ant-cascader-picker-label');
      if (item && item.textContent.trim()) return item.textContent.trim();
    }
    return (inputEl.value || '').trim();
  }

  // ==================== BUKU CATATAN INTERNAL & GHOST AUTOCOMPLETE ====================
  function loadBook(key) {
    try {
      const arr = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function saveContactToBook(key, entry) {
    if (!entry) return;
    const clean = {
      name: String(entry.name || '').trim(),
      phone: String(entry.phone || '').trim(),
      zip: String(entry.zip || '').trim(),
      address: String(entry.address || '').trim(),
    };
    if (!clean.name) return;

    const book = loadBook(key);
    const k = `${norm(clean.name)}|${norm(clean.phone)}`;
    const existing = book.find(x => `${norm(x.name)}|${norm(x.phone)}` === k);

    const record = existing
      ? {
          name: clean.name || existing.name,
          phone: clean.phone || existing.phone,
          zip: clean.zip || existing.zip,
          address: clean.address || existing.address,
          count: (existing.count || 1) + 1,
          updatedAt: Date.now(),
        }
      : { ...clean, count: 1, updatedAt: Date.now() };

    const rest = book.filter(x => `${norm(x.name)}|${norm(x.phone)}` !== k);
    rest.unshift(record);
    rest.sort((a, b) => (b.count || 1) - (a.count || 1) || (b.updatedAt || 0) - (a.updatedAt || 0));
    localStorage.setItem(key, JSON.stringify(rest.slice(0, MAX_BOOK_ITEMS)));
    syncGhostToggleUI();
  }

  function recordCurrentTransactionToBooks() {
    const s = getSenderInputs();
    saveContactToBook(SENDER_BOOK_KEY, {
      name: s.name?.value,
      phone: s.phone?.value,
      zip: s.zip?.value,
      address: s.address?.value,
    });

    const r = getReceiverFields();
    saveContactToBook(RECEIVER_BOOK_KEY, {
      name: r.name?.value,
      phone: r.phone?.value,
      zip: r.zip?.value,
      address: r.address?.value,
    });
  }

  function findGhostMatch(key, typedRaw) {
    const typed = String(typedRaw || '');
    const typedLow = typed.toLowerCase();
    if (typed.trim().length < 2) return null;

    const book = loadBook(key);
    return (
      book.find(item => {
        const name = String(item.name || '');
        return name.toLowerCase().startsWith(typedLow) && name.length > typed.length;
      }) || null
    );
  }

  function clearGhost(role) {
    const st = ghostState[role];
    if (!st) return;
    st.match = null;
    if (st.overlay) st.overlay.style.display = 'none';
    if (st.hint) st.hint.style.display = 'none';
  }

  function ensureGhostElements(role, inputEl) {
    if (!inputEl) return null;
    const st = ghostState[role];
    if (st.input === inputEl && st.overlay && st.overlay.isConnected) return st;

    const wrap = inputEl.closest('.ant-input-affix-wrapper') || inputEl.parentElement;
    if (!wrap) return null;
    wrap.classList.add('yoyi-ghost-wrap');

    let overlay = wrap.querySelector(`.yoyi-ghost-overlay[data-role="${role}"]`);
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.className = 'yoyi-ghost-overlay';
      overlay.dataset.role = role;
      overlay.style.display = 'none';
      const typedSpan = document.createElement('span');
      typedSpan.className = 'yoyi-ghost-typed';
      const restSpan = document.createElement('span');
      restSpan.className = 'yoyi-ghost-rest';
      overlay.appendChild(typedSpan);
      overlay.appendChild(restSpan);
      wrap.appendChild(overlay);
    }

    let hint = wrap.querySelector(`.yoyi-ghost-hint[data-role="${role}"]`);
    if (!hint) {
      hint = document.createElement('span');
      hint.className = 'yoyi-ghost-hint';
      hint.dataset.role = role;
      hint.textContent = 'Tab ↵';
      wrap.appendChild(hint);
    }

    st.input = inputEl;
    st.overlay = overlay;
    st.hint = hint;

    if (inputEl.dataset.yoyiGhostBound !== '1') {
      inputEl.dataset.yoyiGhostBound = '1';
      inputEl.addEventListener('input', () => updateGhostForRole(role));
      inputEl.addEventListener('focus', () => updateGhostForRole(role));
      inputEl.addEventListener('blur', () => setTimeout(() => clearGhost(role), 120));
    }

    return st;
  }

  function syncOverlayTypography(inputEl, overlay) {
    const cs = getComputedStyle(inputEl);
    overlay.style.fontFamily = cs.fontFamily;
    overlay.style.fontSize = cs.fontSize;
    overlay.style.fontWeight = cs.fontWeight;
    overlay.style.letterSpacing = cs.letterSpacing;
    overlay.style.paddingLeft = `${inputEl.offsetLeft + (parseFloat(cs.paddingLeft) || 0)}px`;
    overlay.style.paddingRight = `${(parseFloat(cs.paddingRight) || 0) + 48}px`;
  }

  function updateGhostForRole(role) {
    if (!isGhostEnabled() || isProgrammaticUpdate) {
      clearGhost(role);
      return;
    }
    const fields = role === 'sender' ? getSenderInputs() : getReceiverFields();
    const inputEl = fields.name;
    if (!inputEl || document.activeElement !== inputEl) {
      clearGhost(role);
      return;
    }

    const st = ensureGhostElements(role, inputEl);
    if (!st) return;

    const bookKey = role === 'sender' ? SENDER_BOOK_KEY : RECEIVER_BOOK_KEY;
    const typed = inputEl.value || '';
    const match = findGhostMatch(bookKey, typed);

    if (!match) {
      clearGhost(role);
      return;
    }

    st.match = match;
    syncOverlayTypography(inputEl, st.overlay);
    const typedSpan = st.overlay.querySelector('.yoyi-ghost-typed');
    const restSpan = st.overlay.querySelector('.yoyi-ghost-rest');
    typedSpan.textContent = typed;
    restSpan.textContent = match.name.slice(typed.length);
    st.overlay.style.display = 'flex';
    st.hint.style.display = 'inline-block';
  }

  function applyGhostMatch(role) {
    if (!isGhostEnabled()) return false;
    const st = ghostState[role];
    if (!st || !st.match) return false;
    const data = st.match;
    const fields = role === 'sender' ? getSenderInputs() : getReceiverFields();

    isProgrammaticUpdate = true;
    try {
      if (data.name && fields.name) setAntInputValue(fields.name, data.name, true, true);
      if (data.phone && fields.phone) setAntInputValue(fields.phone, data.phone, true, true);
      if (data.zip && fields.zip) setAntInputValue(fields.zip, data.zip, true, true);
      if (data.address && fields.address) setAntInputValue(fields.address, data.address, true, true);
    } finally {
      isProgrammaticUpdate = false;
    }
    clearGhost(role);
    return true;
  }

  function attachGhostAutocomplete() {
    const s = getSenderInputs();
    if (s.name) ensureGhostElements('sender', s.name);
    const r = getReceiverFields();
    if (r.name) ensureGhostElements('receiver', r.name);
  }

  function syncGhostToggleUI() {
    const btn = document.getElementById(TOGGLE_ID);
    if (!btn) return;
    const active = isGhostEnabled();
    const sCount = loadBook(SENDER_BOOK_KEY).length;
    const rCount = loadBook(RECEIVER_BOOK_KEY).length;

    btn.dataset.active = active ? '1' : '0';
    setButtonTooltip(
      btn,
      `${active ? 'AKTIF' : 'NONAKTIF'} (tetap rekam wadah) • ${sCount} pengirim, ${rCount} penerima`
    );
  }

  function injectGhostBottomToggle() {
    if (!document.body || document.getElementById(TOGGLE_ID)) {
      syncGhostToggleUI();
      return;
    }

    const btn = document.createElement('button');
    btn.id = TOGGLE_ID;
    btn.type = 'button';
    btn.setAttribute('aria-label', 'Toggle');

    const track = document.createElement('span');
    track.className = 'yoyi-switch-track';
    const thumb = document.createElement('span');
    thumb.className = 'yoyi-switch-thumb';
    track.appendChild(thumb);

    btn.appendChild(track);

    btn.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      setGhostEnabled(!isGhostEnabled());
    });

    document.body.appendChild(btn);
    syncGhostToggleUI();
  }

  // ==================== 1. PENGIRIM (userInfoState_0_) ====================
  function isInsideSenderSection(el) {
    if (!el) return false;
    if ((el.id || '').includes('userInfoState_0_')) return true;
    if ((el.id || '').includes('userInfoState_1_')) return false;

    const senderTitle = findTitleEl('informasi pengirim');
    const recTitle = findTitleEl('informasi penerima');
    if (!senderTitle) return false;

    const r = el.getBoundingClientRect();
    if (r.height === 0 && r.width === 0) return false;
    const midY = r.top + r.height / 2;
    const topBound = senderTitle.getBoundingClientRect().top - 20;
    const bottomBound = recTitle ? recTitle.getBoundingClientRect().top - 10 : topBound + 420;
    return midY >= topBound && midY <= bottomBound;
  }

  function getSenderInputs() {
    const all = [...document.querySelectorAll('input, textarea')].filter(el => {
      const t = (el.type || '').toLowerCase();
      return t !== 'checkbox' && t !== 'hidden' && t !== 'radio' && !el.closest('.yoyi-helper-btn');
    });

    const stateZero = all.filter(el => (el.id || '').includes('userInfoState_0_'));
    const sectionFiltered = all.filter(isInsideSenderSection);
    const pool = stateZero.length ? stateZero : sectionFiltered.length ? sectionFiltered : all.slice(0, 6);

    const name =
      pool.find(el => el.id === 'form_item_userInfoState_0_info_sender') ||
      pool.find(el => norm(el.placeholder).includes('nama')) ||
      null;
    const phone =
      pool.find(el => norm(el.placeholder).includes('telepon') || norm(el.placeholder).includes('hp') || (el.id || '').toLowerCase().includes('phone') || (el.id || '').toLowerCase().includes('mobile')) ||
      null;
    const zip =
      pool.find(el => norm(el.placeholder).includes('kode pos') || (el.id || '').toLowerCase().includes('post') || (el.id || '').toLowerCase().includes('zip')) ||
      null;
    const region =
      pool.find(el => norm(el.placeholder).includes('wilayah') || (el.id || '').toLowerCase().includes('area') || (el.id || '').toLowerCase().includes('region')) ||
      null;
    const address =
      pool.find(el => norm(el.placeholder).includes('alamat') || (el.id || '').toLowerCase().includes('address') || (el.id || '').toLowerCase().includes('detail')) ||
      null;

    return { name, phone, zip, region, address, pool };
  }

  function saveSenderAuto(force = false) {
    if (isProgrammaticUpdate) return;
    if (!force && (!allowAutoSave || !userInteracted)) return;
    const f = getSenderInputs();
    const data = {
      name: (f.name?.value || '').trim(),
      phone: (f.phone?.value || '').trim(),
      zip: (f.zip?.value || '').trim(),
      region: getAntSelectText(f.region),
      address: (f.address?.value || '').trim(),
    };

    if (data.name || data.phone) {
      let prev = {};
      try { prev = JSON.parse(localStorage.getItem(SENDER_KEY) || '{}') || {}; } catch (_) {}
      const merged = {
        name: data.name || prev.name || '',
        phone: data.phone || prev.phone || '',
        zip: data.zip || prev.zip || '',
        region: data.region || prev.region || '',
        address: data.address || prev.address || '',
      };
      localStorage.setItem(SENDER_KEY, JSON.stringify(merged));
    }
  }

  async function pullSenderAuto() {
    return withLockedScroll(async () => {
      return withSuppressedToasts(async () => {
        const raw = localStorage.getItem(SENDER_KEY);
        if (!raw) return false;
        let data;
        try { data = JSON.parse(raw); } catch (_) { return false; }
        if (!data || (!data.name && !data.phone && !data.address && !data.region)) return false;

        isProgrammaticUpdate = true;
        try {
          const f = getSenderInputs();
          let applied = false;
          if (data.name && f.name) { setAntInputValue(f.name, data.name, true, true); applied = true; }
          if (data.phone && f.phone) { setAntInputValue(f.phone, data.phone, true, true); applied = true; }
          if (data.zip && f.zip) { setAntInputValue(f.zip, data.zip, true, true); applied = true; }
          if (data.address && f.address) { setAntInputValue(f.address, data.address, true, true); applied = true; }
          if (data.region && f.region) {
            const ok = await pickAntSelect(f.region, data.region, false);
            if (!ok && !f.region.readOnly) setAntInputValue(f.region, data.region, true, true);
            applied = true;
          }
          return applied;
        } finally {
          isProgrammaticUpdate = false;
        }
      }, 250);
    }, 260);
  }

  function clearAntSelectDirect(inputEl) {
    if (!inputEl) return false;
    const selectRoot = inputEl.closest('.ant-select') || inputEl.parentElement;
    if (!selectRoot) return false;

    const candidates = [inputEl, selectRoot, selectRoot.querySelector('.ant-select-selector'), selectRoot.parentElement].filter(Boolean);
    for (const el of candidates) {
      const p = getReactPropsFromEl(el);
      if (p && typeof p.onChange === 'function') {
        for (const emptyVal of [undefined, null, '']) {
          try { p.onChange(emptyVal); } catch (_) {}
        }
        if (!getAntSelectText(inputEl)) return true;
      }

      let fiber = getReactFiberFromEl(el);
      let steps = 0;
      while (fiber && steps < 18) {
        const mp = fiber.memoizedProps;
        if (mp && typeof mp.onChange === 'function') {
          for (const emptyVal of [undefined, null, '']) {
            try { mp.onChange(emptyVal); } catch (_) {}
          }
          if (!getAntSelectText(inputEl)) return true;
        }
        fiber = fiber.return;
        steps++;
      }
    }
    return !getAntSelectText(inputEl);
  }

  async function clearAntSelect(inputEl) {
    if (!inputEl) return false;
    const selectRoot = inputEl.closest('.ant-select') || inputEl.closest('.ant-cascader');
    if (!selectRoot) {
      if (inputEl.value) setAntInputValue(inputEl, '', true, true);
      return true;
    }

    const allowClear = selectRoot.querySelector('.ant-select-clear, .ant-cascader-picker-clear');
    if (allowClear) {
      realClick(allowClear);
      await sleep(30);
      if (!getAntSelectText(inputEl)) return true;
    }

    if (clearAntSelectDirect(inputEl)) {
      await sleep(30);
      if (!getAntSelectText(inputEl)) return true;
    }

    if (inputEl.value && !inputEl.readOnly) {
      setAntInputValue(inputEl, '', true, true);
      await sleep(30);
      if (!getAntSelectText(inputEl)) return true;
    }

    const trigger = selectRoot.querySelector('.ant-select-selector, .ant-cascader-picker') || selectRoot;
    setStealthDropdown(true);
    try {
      realClick(trigger);
      await sleep(140);
      const opts = [...document.querySelectorAll('.ant-select-item-option, .ant-select-dropdown li, [role="option"]')].filter(isOptionInteractable);
      const emptyOpt = opts.find(el => {
        const t = norm(el.textContent);
        return t === '' || t === '-' || t === 'kosong' || t === 'pilih';
      });
      if (emptyOpt) {
        realClick(emptyOpt);
        await sleep(70);
      } else {
        realClick(trigger);
        await sleep(40);
      }
    } finally {
      setStealthDropdown(false);
    }

    return !getAntSelectText(inputEl);
  }

  async function clearSectionInputs(inputs, scopeEl, preventScroll = false) {
    isProgrammaticUpdate = true;
    try {
      return await withSuppressedToasts(async () => {
        for (const inp of inputs) {
          const isSelect = Boolean(inp.closest('.ant-select, .ant-cascader'));
          if (isSelect) {
            await clearAntSelect(inp);
            await sleep(15);
            continue;
          }
          if (inp.value) {
            setAntInputValue(inp, '', false, true);
            await sleep(15);
          }
        }

        if (scopeEl && !preventScroll) {
          const clearIcons = [...scopeEl.querySelectorAll('.ant-input-clear-icon, .ant-select-clear')].filter(el => {
            if (el.closest('.yoyi-helper-btn')) return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          });
          for (const ic of clearIcons) {
            realClick(ic);
            await sleep(15);
          }
        }

        if (!preventScroll && document.activeElement && typeof document.activeElement.blur === 'function') {
          document.activeElement.blur();
        }
        return true;
      }, 400);
    } finally {
      isProgrammaticUpdate = false;
    }
  }

  async function clearSender(preventScroll = false) {
    clearGhost('sender');
    const senderTitle = findTitleEl('informasi pengirim');
    let scopeEl = null;
    if (senderTitle) {
      let cur = senderTitle.parentElement;
      for (let i = 0; i < 6 && cur && cur !== document.body; i++) {
        if (cur.offsetHeight > 80) { scopeEl = cur; break; }
        cur = cur.parentElement;
      }
    }
    const f = getSenderInputs();
    const list = [f.name, f.phone, f.zip, f.region, f.address].filter(Boolean);
    return clearSectionInputs(list.length ? list : f.pool, scopeEl, preventScroll);
  }

  // ==================== 2. INFORMASI DASAR ====================
  function getBasicSectionRoot() {
    const title = findTitleEl('informasi dasar') || findTitleEl('informasi barang');
    if (!title) return null;
    let cur = title.parentElement;
    for (let i = 0; i < 6 && cur && cur !== document.body; i++) {
      const hasItemName = [...cur.querySelectorAll('input')].some(inp =>
        norm(inp.placeholder).includes('nama barang') ||
        norm(inp.closest('.ant-form-item, [class*="form-item"]')?.textContent || '').includes('nama barang')
      );
      if (hasItemName && cur.offsetHeight > 120) return cur;
      cur = cur.parentElement;
    }
    return title.parentElement;
  }

  function findInputNearLabelText(root, labelPhrase) {
    const want = norm(labelPhrase);
    const labelEls = [...root.querySelectorAll('label, div, span')].filter(el => {
      if (el.closest('.yoyi-helper-btn')) return false;
      const txt = norm(el.textContent).replace(/^\*\s*/, '').replace(/:$/, '').trim();
      return (txt === want || txt.includes(want)) && el.children.length === 0;
    });

    for (const lbl of labelEls) {
      const lblRect = lbl.getBoundingClientRect();
      let cur = lbl.parentElement;
      for (let i = 0; i < 5 && cur && cur !== root.parentElement; i++) {
        const inp = [...cur.querySelectorAll('input')].find(x => {
          if (x.closest('.yoyi-helper-btn')) return false;
          const r = x.getBoundingClientRect();
          return r.top >= lblRect.top - 8 && r.bottom <= lblRect.bottom + 90;
        });
        if (inp) return inp;
        cur = cur.parentElement;
      }
    }
    return null;
  }

  function getBasicFields() {
    const root = getBasicSectionRoot();
    if (!root) {
      return { serviceType: null, itemType: null, itemName: null, weight: null, qty: null, category: null, clientId: null, payment: null, note: null, volume: [] };
    }

    const inputs = [...root.querySelectorAll('input, textarea')].filter(el => {
      if (el.closest('.yoyi-helper-btn')) return false;
      const t = (el.type || '').toLowerCase();
      return t !== 'checkbox' && t !== 'hidden' && t !== 'radio';
    });

    const serviceType = inputs.find(inp => norm(inp.placeholder).includes('jenis layanan')) || findInputNearLabelText(root, 'jenis layanan') || null;
    const itemType = inputs.find(inp => inp !== serviceType && norm(inp.placeholder).includes('jenis barang')) || findInputNearLabelText(root, 'jenis barang') || null;

    let itemName = null, weight = null, qty = null, category = null, clientId = null, payment = null, note = null;
    const volume = [];

    for (const inp of inputs) {
      if (inp === serviceType || inp === itemType) continue;
      const itemBox = inp.closest('.ant-form-item, [class*="form-item"]');
      const lbl = norm(itemBox?.querySelector('label')?.textContent || '');
      const ph = norm(inp.placeholder || '');
      const idLow = (inp.id || '').toLowerCase();

      if (!itemName && (lbl.includes('nama barang') || ph.includes('nama barang') || idLow.includes('goods_name') || idLow.includes('itemname'))) {
        itemName = inp;
      } else if (!weight && (lbl.includes('berat') || ph.includes('berat') || idLow.includes('weight'))) {
        weight = inp;
      } else if (!qty && (lbl.includes('jumlah') || idLow.includes('count') || idLow.includes('qty') || idLow.includes('num'))) {
        qty = inp;
      } else if (!category && (lbl.includes('kategori barang') || idLow.includes('category'))) {
        category = inp;
      } else if (!clientId && (lbl.includes('id klien') || idLow.includes('client') || idLow.includes('customer'))) {
        clientId = inp;
      } else if (
        !payment &&
        (lbl.includes('metode pembayaran') || lbl.includes('pembayaran') || lbl.includes('bayar') ||
         ph.includes('metode pembayaran') || ph.includes('pembayaran') || ph.includes('bayar') ||
         idLow.includes('pay') || idLow.includes('settlement'))
      ) {
        payment = inp;
      } else if (!note && (lbl.includes('catatan') || ph.includes('keterangan') || idLow.includes('remark') || idLow.includes('note'))) {
        note = inp;
      } else if (lbl.includes('total volume') || idLow.includes('length') || idLow.includes('width') || idLow.includes('height') || idLow.includes('volume')) {
        if (!inp.closest('[class*="result"], [class*="total"]')) volume.push(inp);
      }
    }

    if (!payment) {
      payment = findInputNearLabelText(root, 'metode pembayaran') || findInputNearLabelText(root, 'pembayaran') || null;
    }

    return { serviceType, itemType, itemName, weight, qty, category, clientId, payment, note, volume: volume.slice(0, 3) };
  }

  function applyWeightValue(nextVal, blurInput = true) {
    const f = getBasicFields();
    if (!f.weight) return false;
    const clamped = Math.max(0.5, Math.round(nextVal * 100) / 100);
    setAntInputValue(f.weight, String(clamped), blurInput, true);
    if (blurInput && document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    return true;
  }

  function stepWeightBy(delta) {
    const f = getBasicFields();
    if (!f.weight) return false;
    const raw = parseFloat(String(f.weight.value || '1').replace(',', '.'));
    const cur = Number.isFinite(raw) ? raw : 1;
    const next = delta < 0 ? (cur <= 1 ? 0.5 : Math.max(0.5, Math.round((cur - 1) * 100) / 100)) : (cur < 1 ? 1 : Math.round((cur + 1) * 100) / 100);
    return applyWeightValue(next, true);
  }

  function longPressWeightAction(mode, isRepeat = false) {
    const f = getBasicFields();
    if (!f.weight) return false;
    const raw = parseFloat(String(f.weight.value || '1').replace(',', '.'));
    const cur = Number.isFinite(raw) ? raw : 1;
    if (mode === 'reset1') return applyWeightValue(1, true);
    if (mode === 'plus10') {
      if (!isRepeat && cur < 10) return applyWeightValue(10, false);
      return applyWeightValue(Math.round((cur + 10) * 100) / 100, false);
    }
    return false;
  }

  // ==================== BIAYA LAIN-LAIN (+) ====================
  function getOtherFeeInput() {
    const formItems = [...document.querySelectorAll('.ant-form-item, [class*="form-item"]')];
    for (const item of formItems) {
      const txt = norm(item.textContent || '');
      if (txt.includes('biaya lain-lain') || txt.includes('biaya lain lain')) {
        const inp = [...item.querySelectorAll('input, textarea')].find(x => {
          if (x.closest('.yoyi-helper-btn')) return false;
          const t = (x.type || '').toLowerCase();
          return t !== 'checkbox' && t !== 'hidden' && t !== 'radio' && !x.disabled && !x.readOnly;
        });
        if (inp) return inp;
      }
    }
    return null;
  }

  function parseFeeNumber(rawVal) {
    const str = String(rawVal || '').trim();
    if (!str) return 0;
    const parsed = parseFloat(str.replace(/[^\d.-]/g, ''));
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function addOtherFeeStep(delta = OTHER_FEE_STEP) {
    const inp = getOtherFeeInput();
    if (!inp) return false;
    const next = Math.max(0, Math.round((parseFeeNumber(inp.value) + delta) * 100) / 100);
    withLockedScroll(async () => { setAntInputValue(inp, String(next), true, true); return true; }, 120);
    return true;
  }

  function resetOtherFeeToZero() {
    const inp = getOtherFeeInput();
    if (!inp) return false;
    withLockedScroll(async () => { setAntInputValue(inp, '0', true, true); return true; }, 120);
    return true;
  }

  function injectOtherFeePlusButton() {
    const feeInput = getOtherFeeInput();
    if (!feeInput) return;
    const host = feeInput.closest('.ant-input-affix-wrapper') || feeInput.closest('.ant-input-number') || feeInput.parentElement;
    if (!host || !host.parentElement) return;
    const parent = host.parentElement;
    if (parent.querySelector('[data-yoyi-btn="other-fee-plus1000"]')) return;

    const btn = makeStepBtn('+', 'Tambah biaya lain-lain Rp1.000 — tahan (⊗) untuk reset ke 0', () => addOtherFeeStep(OTHER_FEE_STEP), () => resetOtherFeeToZero(), 0, true);
    btn.setAttribute('data-yoyi-btn', 'other-fee-plus1000');

    parent.style.display = 'flex';
    parent.style.alignItems = 'center';
    host.style.flex = '1 1 auto';
    host.style.minWidth = '0';
    host.insertAdjacentElement('afterend', btn);
  }

  function saveBasicAuto(force = false) {
    if (isProgrammaticUpdate) return;
    if (!force && (!allowAutoSave || !userInteracted)) return;
    const f = getBasicFields();
    const current = {
      serviceType: getAntSelectText(f.serviceType),
      itemType: getAntSelectText(f.itemType),
      itemName: (f.itemName?.value || '').trim(),
      weight: (f.weight?.value || '').trim(),
      payment: getAntSelectText(f.payment),
    };

    const hasMeaningfulBasic =
      current.serviceType ||
      current.itemName ||
      current.payment ||
      (current.weight && current.weight !== '1' && current.weight !== '1.00');

    if (!hasMeaningfulBasic) return;

    let prev = {};
    try { prev = JSON.parse(localStorage.getItem(BASIC_KEY) || '{}') || {}; } catch (_) {}

    localStorage.setItem(
      BASIC_KEY,
      JSON.stringify({
        serviceType: current.serviceType || prev.serviceType || '',
        itemType: current.itemType || prev.itemType || '',
        itemName: current.itemName || prev.itemName || '',
        weight: current.weight || prev.weight || '',
        payment: current.payment || prev.payment || '',
      })
    );
  }

  function getReactFiberFromEl(el) {
    if (!el) return null;
    for (const k of Object.keys(el)) {
      if (k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')) return el[k];
    }
    return null;
  }

  function getReactPropsFromEl(el) {
    if (!el) return null;
    for (const k of Object.keys(el)) {
      if (k.startsWith('__reactProps$')) return el[k];
    }
    return null;
  }

  function extractOptionText(opt) {
    if (opt == null) return '';
    if (typeof opt === 'string' || typeof opt === 'number') return String(opt);
    return [opt.label, opt.name, opt.text, opt.title, opt.value, opt.key, opt.data?.label, opt.data?.name, opt.data?.value]
      .filter(v => v != null && typeof v !== 'object')
      .join(' ');
  }

  function extractOptionValue(opt) {
    if (opt == null) return opt;
    if (typeof opt === 'string' || typeof opt === 'number') return opt;
    if (opt.value !== undefined) return opt.value;
    if (opt.key !== undefined) return opt.key;
    return opt;
  }

  function findOptionInCollection(collection, wantText) {
    const want = norm(wantText);
    if (!want || !collection) return null;
    const arr = Array.isArray(collection) ? collection : typeof collection === 'object' ? Object.values(collection) : [];
    return (
      arr.find(o => o && !o.disabled && norm(extractOptionText(o)) === want) ||
      arr.find(o => o && !o.disabled && norm(extractOptionText(o)).includes(want)) ||
      null
    );
  }

  function selectAntDirectInternal(inputEl, val) {
    if (!inputEl || !val) return false;
    const selectRoot = inputEl.closest('.ant-select') || inputEl.parentElement;
    if (!selectRoot) return false;
    const candidates = [inputEl, selectRoot, selectRoot.querySelector('.ant-select-selector'), selectRoot.parentElement].filter(Boolean);

    for (const el of candidates) {
      const p = getReactPropsFromEl(el);
      if (p) {
        const matched = findOptionInCollection(p.options || p.optionList || p.items || p.dataSource || null, val);
        if (matched) {
          const nextVal = extractOptionValue(matched);
          if (typeof p.onSelect === 'function') { try { p.onSelect(nextVal, matched); return true; } catch (_) {} }
          if (typeof p.onChange === 'function') { try { p.onChange(nextVal, matched); return true; } catch (_) {} }
        }
      }
      let fiber = getReactFiberFromEl(el);
      let steps = 0;
      while (fiber && steps < 18) {
        const mp = fiber.memoizedProps;
        if (mp) {
          const matched = findOptionInCollection(mp.options || mp.optionList || mp.items || mp.dataSource || null, val);
          if (matched) {
            const nextVal = extractOptionValue(matched);
            if (typeof mp.onSelect === 'function') { try { mp.onSelect(nextVal, matched); return true; } catch (_) {} }
            if (typeof mp.onChange === 'function') { try { mp.onChange(nextVal, matched); return true; } catch (_) {} }
          }
        }
        fiber = fiber.return;
        steps++;
      }
    }
    return false;
  }

  async function pickAntSelect(inputEl, val, silentNoScroll = false) {
    if (!inputEl || !val) return false;
    if (norm(getAntSelectText(inputEl)).includes(norm(val))) return true;
    if (selectAntDirectInternal(inputEl, val)) {
      await sleep(70);
      if (norm(getAntSelectText(inputEl)).includes(norm(val))) return true;
    }
    if (silentNoScroll) return false;

    const selectRoot = inputEl.closest('.ant-select') || inputEl.closest('.ant-cascader');
    const trigger = selectRoot?.querySelector('.ant-select-selector, .ant-cascader-picker') || selectRoot || inputEl;

    setStealthDropdown(true);
    try {
      realClick(trigger);
      await sleep(160);
      const want = norm(val);
      for (let i = 0; i < 14; i++) {
        const opts = [...document.querySelectorAll('.ant-select-item-option, .ant-select-dropdown li, .ant-cascader-menu-item, [role="option"]')].filter(isOptionInteractable);
        const partial = opts.find(el => norm(el.textContent) === want) || opts.find(el => norm(el.textContent).includes(want));
        if (partial) { realClick(partial); await sleep(100); return true; }
        await sleep(45);
      }
      realClick(trigger);
      await sleep(50);
      return false;
    } finally {
      setStealthDropdown(false);
    }
  }

  async function applyPaymentValue(val, silentNoScroll = false) {
    if (!val) return false;
    const f = getBasicFields();
    if (!f.payment) return false;
    if (norm(getAntSelectText(f.payment)).includes(norm(val))) return true;
    return pickAntSelect(f.payment, val, silentNoScroll);
  }

  function nudgeFreightRecalcOnRefresh() {
    const f = getBasicFields();
    const s = getSenderInputs();
    for (const inp of [f.weight, s.region].filter(Boolean)) {
      if (inp && String(inp.value || '').trim() !== '') {
        inp.dispatchEvent(new Event('change', { bubbles: true }));
        inp.dispatchEvent(new Event('blur', { bubbles: true }));
      }
    }
  }

  async function pullBasicAuto() {
    return withLockedScroll(async () => {
      return withSuppressedToasts(async () => {
        const raw = localStorage.getItem(BASIC_KEY);
        if (!raw) return false;
        let data;
        try { data = JSON.parse(raw); } catch (_) { return false; }
        if (!data) return false;

        isProgrammaticUpdate = true;
        try {
          const f = getBasicFields();
          let applied = false;
          if (data.itemType && f.itemType) {
            const ok = await pickAntSelect(f.itemType, data.itemType, false);
            if (!ok && !f.itemType.readOnly) setAntInputValue(f.itemType, data.itemType, false, true);
            applied = true;
          }
          if (data.itemName && f.itemName) { setAntInputValue(f.itemName, data.itemName, false, true); applied = true; }
          if (data.weight && f.weight) { setAntInputValue(f.weight, data.weight, true, true); applied = true; }
          if (data.serviceType && f.serviceType) {
            const ok = await pickAntSelect(f.serviceType, data.serviceType, false);
            if (ok) applied = true;
          }
          if (data.payment) {
            await sleep(120);
            if (await applyPaymentValue(data.payment, false)) applied = true;
          }
          if (f.note && f.note.value) setAntInputValue(f.note, '', true, true);
          nudgeFreightRecalcOnRefresh();
          return applied;
        } finally {
          isProgrammaticUpdate = false;
        }
      }, 250);
    }, 260);
  }

  async function clearBasic(preventScroll = false) {
    const runClear = async () => {
      const root = getBasicSectionRoot();
      const f = getBasicFields();
      const list = [f.serviceType, f.itemType, f.itemName, f.qty, f.category, f.clientId, f.payment, f.note, ...f.volume].filter(Boolean);
      const ok = await clearSectionInputs(list, root, true);
      isProgrammaticUpdate = true;
      try {
        if (f.weight) setAntInputValue(f.weight, '1', true, true);
        if (f.itemType) {
          const picked = await pickAntSelect(f.itemType, 'BARANG', false);
          if (!picked && !f.itemType.readOnly) setAntInputValue(f.itemType, 'BARANG', false, true);
        }
      } finally {
        isProgrammaticUpdate = false;
      }
      return ok;
    };
    return preventScroll ? runClear() : withLockedScroll(runClear, 260);
  }

  // ==================== 3. PENERIMA (userInfoState_1_) ====================
  function getReceiverSectionBounds() {
    const recTitle = findTitleEl('informasi penerima');
    if (!recTitle) return null;
    const nextTitle = findTitleEl('informasi dasar') || findTitleEl('informasi barang');
    const recRect = recTitle.getBoundingClientRect();
    const nextRect = nextTitle ? nextTitle.getBoundingClientRect() : null;

    let cur = recTitle.parentElement;
    let bestBox = null;
    for (let i = 0; i < 6 && cur && cur !== document.body; i++) {
      if (nextTitle && cur.contains(nextTitle)) break;
      if (cur.offsetHeight > 70) bestBox = cur;
      cur = cur.parentElement;
    }

    return {
      box: bestBox,
      top: recRect.top - 10,
      bottom: nextRect && nextRect.top > recRect.top ? nextRect.top - 8 : recRect.bottom + 420,
    };
  }

  function isInsideReceiverSection(el, bounds) {
    if (!el || !bounds) return false;
    if ((el.id || '').includes('userInfoState_1_')) return true;
    if ((el.id || '').includes('userInfoState_0_')) return false;
    if (bounds.box && bounds.box.contains(el)) return true;
    const r = el.getBoundingClientRect();
    if (r.height === 0 && r.width === 0) return false;
    const midY = r.top + r.height / 2;
    return midY >= bounds.top && midY <= bounds.bottom;
  }

  function getReceiverInputs() {
    const bounds = getReceiverSectionBounds();
    if (!bounds) return [];
    const all = [...document.querySelectorAll('input, textarea')].filter(el => {
      const t = (el.type || '').toLowerCase();
      return t !== 'checkbox' && t !== 'hidden' && t !== 'radio' && !el.closest('.yoyi-helper-btn');
    });
    const stateOne = all.filter(el => (el.id || '').includes('userInfoState_1_'));
    return stateOne.length ? stateOne : all.filter(el => isInsideReceiverSection(el, bounds));
  }

  function getReceiverFields() {
    const pool = getReceiverInputs();
    return {
      name: pool.find(el => (el.id || '').includes('info_receiver') || norm(el.placeholder).includes('nama')) || null,
      phone: pool.find(el => norm(el.placeholder).includes('telepon') || norm(el.placeholder).includes('hp') || (el.id || '').toLowerCase().includes('phone') || (el.id || '').toLowerCase().includes('mobile')) || null,
      zip: pool.find(el => norm(el.placeholder).includes('kode pos') || (el.id || '').toLowerCase().includes('post') || (el.id || '').toLowerCase().includes('zip')) || null,
      region: pool.find(el => norm(el.placeholder).includes('wilayah') || norm(el.placeholder).includes('area') || (el.id || '').toLowerCase().includes('area') || (el.id || '').toLowerCase().includes('region')) || null,
      address: pool.find(el => norm(el.placeholder).includes('alamat') || (el.id || '').toLowerCase().includes('address') || (el.id || '').toLowerCase().includes('detail')) || null,
      pool,
    };
  }

  async function clearReceiver(preventScroll = false) {
    clearGhost('receiver');
    const bounds = getReceiverSectionBounds();
    return clearSectionInputs(getReceiverInputs(), bounds?.box || null, preventScroll);
  }

  async function resetFormOnRefresh() {
    await sleep(450);
    await clearSender(true);
    await clearReceiver(true);
    await clearBasic(true);
    applyDefaultSenderAddress(true);
    scrollToTopNow();
    await sleep(450);
    scrollToTopNow();
    await sleep(350);
    scrollToTopNow();
    allowAutoSave = true;
  }

  // ==================== 4. DETAIL ALAMAT PENGIRIM ====================
  const senderAddrCycleIndex = new WeakMap();

  function getSenderAddressInput() {
    const s = getSenderInputs();
    if (s.address && isInsideSenderSection(s.address)) return s.address;
    return null;
  }

  function applyDefaultSenderAddress(preventScroll = true) {
    const addrInput = getSenderAddressInput();
    if (!addrInput) return false;
    isProgrammaticUpdate = true;
    try { setAntInputValue(addrInput, DEFAULT_SENDER_ADDRESS, true, preventScroll); } finally { isProgrammaticUpdate = false; }
    senderAddrCycleIndex.set(addrInput, 0);
    return true;
  }

  function ensureSenderAddressAfterPrintConfirm() {
    if (postPrintConfirmTimer) clearTimeout(postPrintConfirmTimer);
    let attempts = 0;
    const runCheck = () => {
      attempts++;
      const addrInput = getSenderAddressInput();
      if (addrInput && !String(addrInput.value || '').trim()) {
        withLockedScroll(async () => { applyDefaultSenderAddress(true); return true; }, 120);
      }
      if (attempts < 8) postPrintConfirmTimer = setTimeout(runCheck, 160);
    };
    postPrintConfirmTimer = setTimeout(runCheck, 80);
  }

  function clearSenderAddressValue(addrInput) {
    const targetInput = addrInput || getSenderAddressInput();
    if (!targetInput) return false;
    withLockedScroll(async () => { setAntInputValue(targetInput, '', true, false); return true; }, 120);
    return true;
  }

  function cycleSenderAddressValue(addrInput) {
    if (!addrInput) return;
    const curVal = norm(addrInput.value || '');
    let idx = senderAddrCycleIndex.get(addrInput);
    if (idx === undefined) idx = curVal === norm(SENDER_ADDR_CYCLE_OPTIONS[0]) ? 1 : 0;
    const nextText = SENDER_ADDR_CYCLE_OPTIONS[idx % SENDER_ADDR_CYCLE_OPTIONS.length];
    senderAddrCycleIndex.set(addrInput, (idx + 1) % SENDER_ADDR_CYCLE_OPTIONS.length);
    withLockedScroll(async () => { setAntInputValue(addrInput, nextText, true, true); return true; }, 120);
  }

  function isActiveSenderAddressInput(target) {
    const addrInput = getSenderAddressInput();
    if (!addrInput || !target) return false;
    if (target === addrInput) return true;
    return document.activeElement === addrInput &&
      target.closest('.ant-input-affix-wrapper, .ant-form-item, [class*="form-item"]') ===
      addrInput.closest('.ant-input-affix-wrapper, .ant-form-item, [class*="form-item"]');
  }

  function injectSenderAddressQuickButton() {
    const addrInput = getSenderAddressInput();
    if (!addrInput) return;
    const host = addrInput.closest('.ant-input-affix-wrapper') || addrInput.closest('.ant-input-number') || addrInput.parentElement;
    if (!host || !host.parentElement) return;
    const parent = host.parentElement;
    if (parent.querySelector('[data-yoyi-btn="sender-addr-cycle"]')) return;

    const btn = makeStepBtn('+', 'Klik atau Panah Atas/Bawah: ganti cepat Detail Alamat — tahan (⊗) untuk kosongkan', () => cycleSenderAddressValue(addrInput), () => clearSenderAddressValue(addrInput), 0, true);
    btn.setAttribute('data-yoyi-btn', 'sender-addr-cycle');
    parent.style.display = parent.style.display || 'flex';
    parent.style.alignItems = 'center';
    host.insertAdjacentElement('afterend', btn);
  }

  // ==================== PASANG TOMBOL ====================
  function findTitleEl(text) {
    const target = norm(text);
    return [...document.querySelectorAll('div, span, h1, h2, h3, h4, p, label')].find(el => {
      if (el.closest('.yoyi-helper-btn')) return false;
      return norm(el.textContent) === target && el.children.length === 0;
    }) || null;
  }

  function makeBtn(label, title, bg, border, color, onClick, onLongPress = null, showCircleX = true) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'yoyi-helper-btn';
    btn.textContent = label;
    setButtonTooltip(btn, title);
    btn.style.cssText =
      'margin-left:8px;padding:2px 9px;font-size:11px;font-weight:600;' +
      `cursor:pointer;border:1px solid ${border};border-radius:3px;` +
      `background:${bg};color:${color};vertical-align:middle;user-select:none;`;
    bindLongPressBehavior(btn, label, onLongPress, 0, showCircleX);
    btn.addEventListener('click', async e => {
      e.preventDefault();
      e.stopPropagation();
      if (btn.classList.contains('yoyi-longpress-active')) return;
      userInteracted = true;
      allowAutoSave = true;
      const ok = await onClick();
      const orig = btn.dataset.yoyiBaseLabel || label;
      btn.textContent = ok === false ? 'Belum ada data' : 'Selesai!';
      setTimeout(() => { if (!btn.classList.contains('yoyi-longpress-active')) btn.textContent = orig; }, 900);
    });
    return btn;
  }

  function makeStepBtn(label, title, onClick, onLongPress, repeatIntervalMs = 0, showCircleX = true) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'yoyi-helper-btn';
    btn.textContent = label;
    setButtonTooltip(btn, title);
    btn.style.cssText =
      'margin-left:6px;padding:0 11px;height:30px;line-height:28px;font-size:16px;font-weight:700;' +
      'cursor:pointer;border:1px solid #cbd5e1;border-radius:4px;' +
      'background:#f8fafc;color:#1e293b;vertical-align:middle;flex-shrink:0;user-select:none;';
    bindLongPressBehavior(btn, label, onLongPress, repeatIntervalMs, showCircleX);
    btn.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      if (btn.classList.contains('yoyi-longpress-active')) return;
      onClick();
    });
    return btn;
  }

  function injectWeightStepper() {
    const f = getBasicFields();
    if (!f.weight || !f.weight.parentElement) return;
    const host = f.weight.closest('.ant-input-number') || f.weight.parentElement;
    if (!host || !host.parentElement) return;
    if (host.parentElement.querySelector('[data-yoyi-btn="weight-plus"]')) return;

    const parent = host.parentElement;
    parent.style.display = parent.style.display || 'flex';
    parent.style.alignItems = 'center';

    const minusBtn = makeStepBtn('-', 'Kurangi berat 1 kg (min 0,5 kg) — tahan (⊗) untuk set ke 1 kg', () => stepWeightBy(-1), () => longPressWeightAction('reset1', false), 0, true);
    minusBtn.setAttribute('data-yoyi-btn', 'weight-minus');
    const plusBtn = makeStepBtn('+', 'Tambah berat 1 kg — tahan untuk +10 kg', () => stepWeightBy(1), isRepeat => longPressWeightAction('plus10', isRepeat), 850, false);
    plusBtn.setAttribute('data-yoyi-btn', 'weight-plus');

    host.insertAdjacentElement('afterend', minusBtn);
    minusBtn.insertAdjacentElement('afterend', plusBtn);
  }

  function attachNextToTitle(titleEl, btn, keyAttr) {
    if (!titleEl || !titleEl.parentElement) return;
    const parent = titleEl.parentElement;
    if (parent.querySelector(`[data-yoyi-btn="${keyAttr}"]`)) return;
    btn.setAttribute('data-yoyi-btn', keyAttr);
    parent.style.display = parent.style.display || 'flex';
    parent.style.alignItems = 'center';
    titleEl.insertAdjacentElement('afterend', btn);
  }

  function injectButtons() {
    const senderTitle = findTitleEl('informasi pengirim');
    if (senderTitle) {
      if (!document.querySelector('[data-yoyi-btn="sender-prev"]')) {
        attachNextToTitle(senderTitle, makeBtn('Pengirim Sebelumnya', 'Isi ulang data pengirim tersimpan — tahan (⊗) untuk kosongkan', '#f0fdfa', '#5eead4', '#0f766e', pullSenderAuto, () => clearSender(false), true), 'sender-prev');
      }
      if (!document.querySelector('[data-yoyi-btn="sender-clear"]')) {
        attachNextToTitle(senderTitle, makeBtn('Kosongkan', 'Bersihkan Informasi pengirim', '#fef0f0', '#f56c6c', '#f56c6c', clearSender, () => clearSender(false), true), 'sender-clear');
      }
    }

    const basicTitle = findTitleEl('informasi dasar') || findTitleEl('informasi barang');
    if (basicTitle) {
      if (!document.querySelector('[data-yoyi-btn="basic-prev"]')) {
        attachNextToTitle(basicTitle, makeBtn('Informasi Sebelumnya', 'Isi ulang 5 field Informasi Dasar (tanpa catatan)', '#eff6ff', '#93c5fd', '#1d4ed8', pullBasicAuto, () => clearBasic(false), true), 'basic-prev');
      }
      if (!document.querySelector('[data-yoyi-btn="basic-clear"]')) {
        attachNextToTitle(basicTitle, makeBtn('Kosongkan', 'Reset Informasi Dasar', '#fef0f0', '#f56c6c', '#f56c6c', clearBasic, () => clearBasic(false), true), 'basic-clear');
      }
    }

    const recTitle = findTitleEl('informasi penerima');
    if (recTitle && !document.querySelector('[data-yoyi-btn="rec-clear"]')) {
      attachNextToTitle(recTitle, makeBtn('Kosongkan', 'Bersihkan Informasi penerima', '#fef0f0', '#f56c6c', '#f56c6c', clearReceiver, () => clearReceiver(false), true), 'rec-clear');
    }

    injectWeightStepper();
    injectSenderAddressQuickButton();
    injectOtherFeePlusButton();
    attachGhostAutocomplete();
    injectGhostBottomToggle();
  }

  function isPrintedOrderConfirmClick(target) {
    if (!target) return false;
    const btn = target.closest('button, [role="button"], .ant-btn');
    if (!btn) return false;
    const btnText = norm(btn.textContent || '');
    if (btnText !== 'ok' && !btnText.includes('ok')) return false;
    const modal = btn.closest('.ant-modal-content, .ant-modal, [role="dialog"]') || document.querySelector('.ant-modal-content, [role="dialog"]');
    if (!modal) return false;
    const modalText = norm(modal.textContent || '');
    return modalText.includes('order sudah tercetak') || modalText.includes('apakah ingin melanjutkan') || modalText.includes('pengingat');
  }

  const syncAll = () => {
    if (isProgrammaticUpdate) return;
    userInteracted = true;
    allowAutoSave = true;
    setTimeout(() => {
      injectHideStyle();
      restoreHiddenPriceNodes();
      saveSenderAuto(true);
      saveBasicAuto(true);
    }, 180);
  };

  document.addEventListener('keydown', e => {
    if (e.key === 'Tab' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && isGhostEnabled()) {
      if (document.activeElement === ghostState.sender.input && ghostState.sender.match) {
        e.preventDefault();
        e.stopPropagation();
        applyGhostMatch('sender');
        return;
      }
      if (document.activeElement === ghostState.receiver.input && ghostState.receiver.match) {
        e.preventDefault();
        e.stopPropagation();
        applyGhostMatch('receiver');
        return;
      }
    }

    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (!isActiveSenderAddressInput(e.target)) return;
    const addrInput = getSenderAddressInput();
    if (!addrInput) return;
    e.preventDefault();
    e.stopPropagation();
    userInteracted = true;
    allowAutoSave = true;
    cycleSenderAddressValue(addrInput);
  }, true);

  document.addEventListener('input', syncAll, true);
  document.addEventListener('change', syncAll, true);
  document.addEventListener('click', e => {
    if (isPrintedOrderConfirmClick(e.target)) ensureSenderAddressAfterPrintConfirm();
    if (e.target?.closest(`#${TOGGLE_ID}`) || e.target?.closest(`#${WIN10_TOAST_CONTAINER_ID}`) || e.target?.closest('.yoyi-helper-btn')) return;
    if (e.target?.closest('.ant-select-item-option, .ant-select-dropdown li, .ant-cascader-menu-item, [role="option"]')) {
      syncAll();
      return;
    }
    userInteracted = true;
    allowAutoSave = true;
    const t = norm(e.target?.textContent || '');
    if (t.includes('menyimpan pesanan') || t.includes('cetak resi')) {
      saveSenderAuto(true);
      saveBasicAuto(true);
      recordCurrentTransactionToBooks();
    }
  }, true);

  let timer;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      injectHideStyle();
      restoreHiddenPriceNodes();
      interceptPrintedOrderReminderModals();
      injectButtons();
      saveSenderAuto();
      saveBasicAuto();
      hideCurrentSpamToasts();
    }, 120);
  }).observe(document.body, { childList: true, subtree: true });

  injectHideStyle();
  restoreHiddenPriceNodes();
  interceptPrintedOrderReminderModals();
  injectButtons();
  resetFormOnRefresh();
})();