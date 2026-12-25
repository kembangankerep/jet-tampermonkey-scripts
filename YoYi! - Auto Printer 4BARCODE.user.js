// ==UserScript==
// @name         YoYi! - Auto Printer 4BARCODE
// @namespace    local.yoyi.printer4barcode
// @version      1.1.0
// @updateURL    https://raw.githubusercontent.com/kembangankerep/jet-tampermonkey-scripts/main/yoyi-auto-printer-4barcode.user.js
// @downloadURL  https://raw.githubusercontent.com/kembangankerep/jet-tampermonkey-scripts/main/yoyi-auto-printer-4barcode.user.js
// @match        https://yoyi-site.jntexpress.id/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  const TARGET_PRINTER_KEYWORD = '4barcode';
  const STEALTH_STYLE_ID = 'yoyi-printer-stealth-style';
  const TOAST_CONTAINER_ID = 'yoyi-printer-4b-toast-wrap';
  const STORAGE_LAST_PRINTER = 'yoyi_4b_last_printer_state';

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const norm = s => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();

  let inFlight = false;
  let lastCheckedKey = '';
  let lastStatusBannerKey = '';
  let lastPrintWarningTime = 0;

  function setStealthDropdown(active) {
    if (!document.head) return;
    const existing = document.getElementById(STEALTH_STYLE_ID);
    if (active) {
      if (!existing) {
        const s = document.createElement('style');
        s.id = STEALTH_STYLE_ID;
        s.textContent = `
          .ant-select-dropdown,
          .ant-select-dropdown * {
            opacity: 0 !important;
            pointer-events: none !important;
            transition: none !important;
            animation: none !important;
          }
        `;
        document.head.appendChild(s);
      }
    } else if (existing) {
      existing.remove();
    }
  }

  function showYoyiNotice(message, variant = 'success', durationMs = 3600) {
    if (!document.body) return;

    let wrap = document.getElementById(TOAST_CONTAINER_ID);
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = TOAST_CONTAINER_ID;
      wrap.style.cssText =
        'position:fixed;top:18px;left:50%;transform:translateX(-50%);z-index:999999;' +
        'display:flex;flex-direction:column;gap:8px;align-items:center;pointer-events:none;';
      document.body.appendChild(wrap);
    }

    const palette =
      variant === 'warning'
        ? {
            bg: '#fff2f0',
            border: '#ffccc7',
            color: '#cf1322',
            icon: '⚠',
          }
        : {
            bg: '#f6ffed',
            border: '#b7eb8f',
            color: '#237804',
            icon: '✓',
          };

    const toast = document.createElement('div');
    toast.style.cssText =
      'pointer-events:auto;display:flex;align-items:center;gap:8px;' +
      'padding:10px 16px;border-radius:6px;font-size:13px;font-weight:600;' +
      `background:${palette.bg};border:1px solid ${palette.border};color:${palette.color};` +
      'box-shadow:0 4px 14px rgba(0,0,0,0.12);max-width:92vw;';

    const iconEl = document.createElement('span');
    iconEl.textContent = palette.icon;
    iconEl.style.cssText = 'font-size:15px;line-height:1;';

    const textEl = document.createElement('span');
    textEl.textContent = message;

    toast.appendChild(iconEl);
    toast.appendChild(textEl);
    wrap.appendChild(toast);

    setTimeout(() => {
      toast.style.transition = 'opacity 0.25s ease';
      toast.style.opacity = '0';
      setTimeout(() => toast.remove(), 260);
    }, durationMs);
  }

  function savePrinterState(printerLabel) {
    const clean = (printerLabel || '').trim();
    const is4B = norm(clean).includes(TARGET_PRINTER_KEYWORD);
    try {
      localStorage.setItem(
        STORAGE_LAST_PRINTER,
        JSON.stringify({
          label: clean,
          is4Barcode: is4B,
          updatedAt: Date.now(),
        })
      );
    } catch (_) {}
  }

  function getSavedPrinterState() {
    try {
      const raw = localStorage.getItem(STORAGE_LAST_PRINTER);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (_) {
      return null;
    }
  }

  function getAntSelectText(inputEl) {
    if (!inputEl) return '';
    const selectRoot = inputEl.closest('.ant-select');
    if (selectRoot) {
      const item = selectRoot.querySelector('.ant-select-selection-item');
      if (item && item.textContent.trim()) return item.textContent.trim();
    }
    return (inputEl.value || '').trim();
  }

  function isOptionInteractable(el) {
    if (!el || !el.isConnected) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function realClick(el) {
    if (!el) return;
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    }
    if (typeof el.click === 'function') el.click();
  }

  function getReactFiberFromEl(el) {
    if (!el) return null;
    for (const k of Object.keys(el)) {
      if (k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')) {
        return el[k];
      }
    }
    return null;
  }

  function getReactPropsFromEl(el) {
    if (!el) return null;
    for (const k of Object.keys(el)) {
      if (k.startsWith('__reactProps$')) {
        return el[k];
      }
    }
    return null;
  }

  function extractOptionText(opt) {
    if (opt == null) return '';
    if (typeof opt === 'string' || typeof opt === 'number') return String(opt);
    const parts = [
      opt.label,
      opt.name,
      opt.text,
      opt.title,
      opt.value,
      opt.key,
      opt.data?.label,
      opt.data?.name,
      opt.data?.value,
    ].filter(v => v != null && typeof v !== 'object');
    return parts.join(' ');
  }

  function extractOptionValue(opt) {
    if (opt == null) return opt;
    if (typeof opt === 'string' || typeof opt === 'number') return opt;
    if (opt.value !== undefined) return opt.value;
    if (opt.key !== undefined) return opt.key;
    return opt;
  }

  function findOptionByKeyword(collection, keyword) {
    const want = norm(keyword);
    if (!want || !collection) return null;
    const arr = Array.isArray(collection)
      ? collection
      : typeof collection === 'object'
        ? Object.values(collection)
        : [];
    return arr.find(o => o && !o.disabled && norm(extractOptionText(o)).includes(want)) || null;
  }

  function selectAntDirectInternal(inputEl, keyword) {
    if (!inputEl || !keyword) return false;
    const selectRoot = inputEl.closest('.ant-select') || inputEl.parentElement;
    if (!selectRoot) return false;

    const candidates = [
      inputEl,
      selectRoot,
      selectRoot.querySelector('.ant-select-selector'),
      selectRoot.parentElement,
    ].filter(Boolean);

    for (const el of candidates) {
      const p = getReactPropsFromEl(el);
      if (p) {
        const matched = findOptionByKeyword(p.options || p.optionList || p.items || p.dataSource, keyword);
        if (matched) {
          const val = extractOptionValue(matched);
          if (typeof p.onSelect === 'function') {
            try { p.onSelect(val, matched); return true; } catch (_) {}
          }
          if (typeof p.onChange === 'function') {
            try { p.onChange(val, matched); return true; } catch (_) {}
          }
        }
      }

      let fiber = getReactFiberFromEl(el);
      let steps = 0;
      while (fiber && steps < 18) {
        const mp = fiber.memoizedProps;
        if (mp) {
          const matched = findOptionByKeyword(mp.options || mp.optionList || mp.items || mp.dataSource, keyword);
          if (matched) {
            const val = extractOptionValue(matched);
            if (typeof mp.onSelect === 'function') {
              try { mp.onSelect(val, matched); return true; } catch (_) {}
            }
            if (typeof mp.onChange === 'function') {
              try { mp.onChange(val, matched); return true; } catch (_) {}
            }
          }
        }
        fiber = fiber.return;
        steps++;
      }
    }

    return false;
  }

  function getPrinterSelectInput() {
    const labels = [...document.querySelectorAll('label, div, span')].filter(el => {
      const txt = norm(el.textContent).replace(/^\*\s*/, '').replace(/:$/, '').trim();
      return txt === 'pilih printer' && el.children.length === 0;
    });

    for (const lbl of labels) {
      const box = lbl.closest('.ant-form-item, [class*="form-item"]') || lbl.parentElement;
      if (box) {
        const inp = box.querySelector('.ant-select input, input');
        if (inp) return inp;
      }
    }
    return null;
  }

  function findSaveButtonNearPrinter(printerInput) {
    if (!printerInput) return null;
    let cur = printerInput.parentElement;
    for (let i = 0; i < 7 && cur && cur !== document.body; i++) {
      const btns = [...cur.querySelectorAll('button')].filter(b => {
        const txt = norm(b.textContent);
        return txt === 'simpan' || txt.includes('simpan');
      });
      if (btns.length) return btns[0];
      cur = cur.parentElement;
    }
    return null;
  }

  async function pickFourBarcodeOption(printerInput) {
    if (norm(getAntSelectText(printerInput)).includes(TARGET_PRINTER_KEYWORD)) {
      return true;
    }

    if (selectAntDirectInternal(printerInput, TARGET_PRINTER_KEYWORD)) {
      await sleep(90);
      if (norm(getAntSelectText(printerInput)).includes(TARGET_PRINTER_KEYWORD)) {
        return true;
      }
    }

    const selectRoot = printerInput.closest('.ant-select');
    const trigger = selectRoot?.querySelector('.ant-select-selector') || selectRoot || printerInput;

    setStealthDropdown(true);
    try {
      realClick(trigger);
      await sleep(160);

      for (let i = 0; i < 14; i++) {
        const opts = [...document.querySelectorAll('.ant-select-item-option, .ant-select-dropdown li, [role="option"]')].filter(isOptionInteractable);
        const matched = opts.find(el => norm(el.textContent).includes(TARGET_PRINTER_KEYWORD));
        if (matched) {
          realClick(matched);
          await sleep(110);
          return true;
        }
        await sleep(50);
      }

      realClick(trigger);
      await sleep(50);
      return false;
    } finally {
      setStealthDropdown(false);
    }
  }

  function notifyInstalledOnce(label) {
    const key = `${location.pathname}|installed|${norm(label)}`;
    if (lastStatusBannerKey === key) return;
    lastStatusBannerKey = key;
    showYoyiNotice(`Printer ${label || '4BARCODE'} sudah terpasang`, 'success', 3500);
  }

  async function checkAndSavePrinter() {
    if (inFlight) return;
    const printerInput = getPrinterSelectInput();
    if (!printerInput) return;

    const currentText = getAntSelectText(printerInput);
    if (norm(currentText).includes(TARGET_PRINTER_KEYWORD)) {
      savePrinterState(currentText);
      lastCheckedKey = `${location.pathname}|${TARGET_PRINTER_KEYWORD}`;
      notifyInstalledOnce(currentText);
      return;
    }

    const checkKey = `${location.pathname}|${norm(currentText)}`;
    if (checkKey === lastCheckedKey && currentText === '') {
      return;
    }

    inFlight = true;
    try {
      const picked = await pickFourBarcodeOption(printerInput);
      if (!picked) {
        if (currentText) {
          savePrinterState(currentText);
          showYoyiNotice(
            `Peringatan: Printer aktif "${currentText}" (bukan 4BARCODE)`,
            'warning',
            4500
          );
        }
        return;
      }

      await sleep(100);
      const saveBtn = findSaveButtonNearPrinter(printerInput);
      if (saveBtn && !saveBtn.disabled) {
        realClick(saveBtn);
        await sleep(220);
      }

      const finalLabel = getAntSelectText(printerInput) || '4BARCODE';
      savePrinterState(finalLabel);
      lastCheckedKey = `${location.pathname}|${norm(finalLabel)}`;
      notifyInstalledOnce(finalLabel);
    } finally {
      inFlight = false;
    }
  }

  function isPrintActionTarget(el) {
    if (!el) return false;
    const btn = el.closest('button, [role="button"], a');
    if (!btn) return false;
    const txt = norm(btn.textContent || '');
    return (
      txt.includes('cetak') ||
      txt.includes('print') ||
      txt.includes('awb')
    );
  }

  function getActivePrinterStatusForPrint() {
    const printerInput = getPrinterSelectInput();
    if (printerInput) {
      const liveText = getAntSelectText(printerInput);
      savePrinterState(liveText);
      return {
        label: liveText,
        is4Barcode: norm(liveText).includes(TARGET_PRINTER_KEYWORD),
      };
    }

    const saved = getSavedPrinterState();
    if (saved && saved.label) {
      return {
        label: saved.label,
        is4Barcode: Boolean(saved.is4Barcode),
      };
    }

    return null;
  }

  document.addEventListener(
    'click',
    e => {
      if (!isPrintActionTarget(e.target)) return;
      const status = getActivePrinterStatusForPrint();
      if (!status || status.is4Barcode) return;

      const now = Date.now();
      if (now - lastPrintWarningTime < 1200) return;
      lastPrintWarningTime = now;

      e.preventDefault();
      e.stopPropagation();

      const currentPrinterName = status.label || 'bukan 4BARCODE';
      showYoyiNotice(
        `Peringatan cetak: printer saat ini "${currentPrinterName}" bukan 4BARCODE!`,
        'warning',
        5000
      );

      const proceed = window.confirm(
        `Peringatan!\n\nPrinter 4BARCODE belum terpasang/aktif.\nPrinter saat ini: ${currentPrinterName}\n\nYakin tetap cetak ke printer ini?`
      );
      if (!proceed) return;

      const btn = e.target.closest('button, [role="button"], a');
      if (btn) {
        lastPrintWarningTime = now + 2500;
        setTimeout(() => realClick(btn), 60);
      }
    },
    true
  );

  let debounceTimer;
  new MutationObserver(() => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(checkAndSavePrinter, 250);
  }).observe(document.body, { childList: true, subtree: true });

  setTimeout(checkAndSavePrinter, 450);
})();