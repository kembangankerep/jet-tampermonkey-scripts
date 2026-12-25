// ==UserScript==
// @name         JMS Waybill Outgoing - Quick Filter Buttons
// @namespace    local.jms.quickfilter
// @version      3.47
// @updateURL    https://raw.githubusercontent.com/kembangankerep/jet-tampermonkey-scripts/main/jms-waybill-outgoing-quick-filter.user.js
// @downloadURL  https://raw.githubusercontent.com/kembangankerep/jet-tampermonkey-scripts/main/jms-waybill-outgoing-quick-filter.user.js
// @match        https://jms.jntexpress.id/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  const DEBUG = true;
  const log = (...a) => DEBUG && console.log('[QF]', ...a);
  const warn = (...a) => DEBUG && console.warn('[QF]', ...a);

  const STORAGE_KEY = 'jms_qf_sprinters_v1';

  const DEFAULT_SPRINTERS = [
    { text: 'FIQI',   code: 'LS0000464910', name: 'MUHAMMAD FIQI' },
    { text: 'ABRARI', code: 'LS0000464909', name: 'ABRARI LAVIARSY' },
    { text: 'SHELSI', code: 'LS0000464911', name: 'SHELSI OLIVIA' },
  ];

  const ID_MONTHS = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
  ];

  function buildExportFileName(now = new Date()) {
    const day = now.getDate();
    const month = ID_MONTHS[now.getMonth()] || '';
    const year = now.getFullYear();
    const raw = `Waybill_${day}_${month}_${year}_MDP_Kembangan_Kerep`;
    return raw
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48);
  }

  function loadSprinters() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [...DEFAULT_SPRINTERS];
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length) return parsed;
    } catch (e) {
      log('gagal baca daftar sprinter tersimpan:', e);
    }
    return [...DEFAULT_SPRINTERS];
  }

  function saveSprinters(list) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch (e) {
      log('gagal simpan daftar sprinter:', e);
    }
  }

  function buildConfig() {
    return [
      {
        label: 'Sprinter Pickup',
        buttons: loadSprinters(),
      },
      {
        label: 'Metode Pembayaran',
        buttons: [
          { text: 'PP_CASH', keywords: ['PP_CASH'], match: 'PP_CASH' },
          { text: 'CC_CASH', keywords: ['CC_CASH'], match: 'CC_CASH' },
          { text: 'PP_PM',   keywords: ['PP_PM'],   match: 'PP_PM' },
        ],
      },
      {
        label: 'Void',
        buttons: [
          { text: 'Tidak VOID', keywords: ['Tidak VOID'], match: 'Tidak VOID' },
          { text: 'VOID',       keywords: ['VOID'],       match: 'VOID' },
        ],
      },
    ];
  }

  let CONFIG = buildConfig();

  // Pelacakan pilihan aktif per grup agar tidak hilang saat disingkat jadi +N
  const selectedKeysByGroup = new Map();
  function getGroupSelectionSet(label) {
    if (!selectedKeysByGroup.has(label)) selectedKeysByGroup.set(label, new Set());
    return selectedKeysByGroup.get(label);
  }

  const ACTIVE_BG    = '#d9f2d0';
  const ACTIVE_BR    = '#67c23a';
  const QUEUED_BG    = '#fffbe6';
  const QUEUED_BR    = '#f0c75e';
  const SEARCHING_BG = '#fff3cd';
  const SEARCHING_BR = '#e6a23c';
  const IDLE_BG      = '#fff';
  const IDLE_BR      = '#dcdfe6';
  const ERR_BG       = '#fde2e2';
  const ERR_BR       = '#f56c6c';

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const norm = s => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const visible = el => {
    if (!el || !el.isConnected) return false;
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0 && el.getClientRects().length > 0;
  };

  function elSummary(el) {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return {
      tag: el.tagName.toLowerCase(),
      cls: typeof el.className === 'string' ? el.className.slice(0, 100) : '',
      text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80),
      title: el.getAttribute?.('title') || '',
      rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
    };
  }

  // ====== SLIDER BERSAMA (DEFAULT OFF) ======
  const SHARED_STATE_KEY = 'jms_shared_scripts_on_v1';
  const SHARED_EVENT = 'jms-shared-scripts-toggle';
  let isScriptEnabled = false;
  let observer = null;

  function updateToggleButtonUI() {
    const wrap = document.getElementById('jms-mini-toggle-btn');
    if (!wrap) return;
    const knobEl = wrap.querySelector('[data-role="knob"]');

    if (isScriptEnabled) {
      wrap.style.background = '#c6ecc0';
      wrap.style.borderColor = '#4ea82a';
      if (knobEl) {
        knobEl.style.transform = 'translateX(18px)';
        knobEl.style.background = '#2e7d18';
      }
    } else {
      wrap.style.background = '#e6e8eb';
      wrap.style.borderColor = '#8c939d';
      if (knobEl) {
        knobEl.style.transform = 'translateX(0px)';
        knobEl.style.background = '#ffffff';
      }
    }
  }

  function ensureToggleButton() {
    const id = 'jms-mini-toggle-btn';
    if (!document.body) return;
    let wrap = document.getElementById(id);
    if (!wrap) {
      wrap = document.createElement('button');
      wrap.id = id;
      wrap.type = 'button';
      wrap.style.cssText =
        'position:fixed;bottom:8px;right:10px;z-index:2147483647;' +
        'display:inline-flex;align-items:center;justify-content:flex-start;' +
        'width:40px;height:22px;padding:2px;border-radius:999px;' +
        'cursor:pointer;opacity:0.45;transition:opacity 0.15s,background 0.18s,border-color 0.18s;' +
        'border:1px solid;box-shadow:0 1px 4px rgba(0,0,0,0.18);box-sizing:border-box;';

      const knobEl = document.createElement('span');
      knobEl.dataset.role = 'knob';
      knobEl.style.cssText =
        'width:16px;height:16px;border-radius:50%;flex-shrink:0;' +
        'box-shadow:0 1px 2px rgba(0,0,0,0.25);' +
        'transition:transform 0.18s ease,background 0.18s ease;';

      wrap.appendChild(knobEl);

      wrap.addEventListener('mouseenter', () => { wrap.style.opacity = '0.9'; });
      wrap.addEventListener('mouseleave', () => { wrap.style.opacity = '0.45'; });

      let dragStartX = null;
      let dragged = false;

      wrap.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        dragStartX = e.clientX;
        dragged = false;
      });

      wrap.addEventListener('pointermove', e => {
        if (dragStartX === null) return;
        const dx = e.clientX - dragStartX;
        if (!isScriptEnabled && dx > 6) {
          dragged = true;
          dragStartX = null;
          setScriptEnabled(true, true);
        } else if (isScriptEnabled && dx < -6) {
          dragged = true;
          dragStartX = null;
          setScriptEnabled(false, true);
        }
      });

      wrap.addEventListener('pointerup', () => {
        dragStartX = null;
      });

      wrap.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        if (dragged) {
          dragged = false;
          return;
        }
        setScriptEnabled(!isScriptEnabled, true);
      });

      document.body.appendChild(wrap);
    }
    updateToggleButtonUI();
  }

  function removeAllWaybillInjected() {
    document.querySelectorAll('.qf-row, #qf-search-export-download-btn, #qf-all-search-export-download-btn')
      .forEach(el => el.remove());
  }

  function startObserverIfNeeded() {
    if (!isScriptEnabled || observer || !document.body) return;
    let timer = null;
    observer = new MutationObserver(() => {
      if (!isScriptEnabled) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        inject();
      }, 300);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function stopObserver() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
  }

  function setScriptEnabled(next, broadcast = false) {
    isScriptEnabled = !!next;
    updateToggleButtonUI();
    log('toggle script:', isScriptEnabled);
    if (broadcast) {
      try {
        localStorage.setItem(SHARED_STATE_KEY, isScriptEnabled ? '1' : '0');
      } catch (_) {}
      window.dispatchEvent(new CustomEvent(SHARED_EVENT, { detail: { enabled: isScriptEnabled } }));
    }
    if (isScriptEnabled) {
      startObserverIfNeeded();
      inject();
    } else {
      stopObserver();
      removeAllWaybillInjected();
    }
  }

  function hasBlockingModal() {
    const modals = [...document.querySelectorAll(
      '.el-dialog__wrapper, .el-message-box__wrapper, .ant-modal-root, .ant-modal-wrap, [role="dialog"]'
    )];
    return modals.some(m => {
      if (!m || !m.isConnected || m.id === 'qf-sprinter-modal') return false;
      const cs = getComputedStyle(m);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
      const inner = m.querySelector('.el-dialog, .ant-modal, [role="dialog"]') || m;
      const r = inner.getBoundingClientRect();
      return r.width > 120 && r.height > 100;
    });
  }

  function syncModalVisibility() {
    if (!isScriptEnabled) return;
    const blocked = hasBlockingModal();
    document.querySelectorAll('.qf-row').forEach(row => {
      row.style.display = blocked ? 'none' : 'flex';
    });
  }

  function setBtnQueued(btn, queued) {
    btn.dataset.queued = queued ? '1' : '0';
    if (btn.dataset.searching === '1') return;
    if (queued) {
      btn.style.background = QUEUED_BG;
      btn.style.borderColor = QUEUED_BR;
    } else {
      setBtnState(btn, btn.dataset.active === '1');
    }
  }

  function setBtnSearching(btn, searching) {
    btn.dataset.searching = searching ? '1' : '0';
    if (searching) {
      btn.dataset.queued = '0';
      btn.style.background = SEARCHING_BG;
      btn.style.borderColor = SEARCHING_BR;
    } else {
      setBtnState(btn, btn.dataset.active === '1');
    }
  }

  function setBtnState(btn, active) {
    btn.dataset.searching = '0';
    btn.dataset.queued = '0';
    btn.dataset.active = active ? '1' : '0';
    btn.style.background = active ? ACTIVE_BG : IDLE_BG;
    btn.style.borderColor = active ? ACTIVE_BR : IDLE_BR;
  }

  function flashErr(btn, fallbackActive) {
    btn.dataset.searching = '0';
    btn.dataset.queued = '0';
    btn.style.background = ERR_BG;
    btn.style.borderColor = ERR_BR;
    setTimeout(() => setBtnState(btn, fallbackActive), 1000);
  }

  async function waitFor(fn, timeout = 3500, interval = 60) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const v = fn();
      if (v) return v;
      await sleep(interval);
    }
    return null;
  }

  function setNativeValue(input, value) {
    if (!input) return;
    const proto = Object.getPrototypeOf(input);
    const desc = Object.getOwnPropertyDescriptor(input, 'value') ||
                 Object.getOwnPropertyDescriptor(proto, 'value') ||
                 Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    input.focus();
    if (desc && desc.set) {
      desc.set.call(input, value);
    } else {
      input.value = value;
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function realClick(el) {
    if (!el) return;
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    }
  }

  function findItem(label) {
    const want = norm(label).replace(/\s*:\s*$/, '');
    const elItems = [...document.querySelectorAll('.el-form-item')].filter(
      i => !i.closest('.el-dialog, .ant-modal, [role="dialog"], .el-table')
    );
    const hit = elItems.find(i => norm(i.querySelector('.el-form-item__label')?.textContent).replace(/\s*:\s*$/, '').includes(want));
    if (hit) return hit;

    const candidates = [...document.querySelectorAll('div, span, label')].filter(el => {
      if (el.closest('.qf-row, .el-dialog, .ant-modal, [role="dialog"], .el-table, #qf-sprinter-modal')) return false;
      const t = norm(el.textContent).replace(/\s*:\s*$/, '');
      return el.children.length === 0 && (t === want || t.startsWith(want + ' '));
    });
    for (const lbl of candidates) {
      let cur = lbl.parentElement;
      for (let i = 0; i < 5 && cur; i++) {
        if ((cur.querySelector('input') || cur.querySelector('[class*="select"], [class*="picker"], [class*="dropdown"]')) && cur.offsetHeight < 150) {
          return cur;
        }
        cur = cur.parentElement;
      }
    }
    return null;
  }

  function findVueSelectInstance(root) {
    let cur = root;
    for (let i = 0; i < 6 && cur; i++) {
      const vm = cur.__vue__;
      if (vm) {
        if (Array.isArray(vm.options) && typeof vm.handleOptionSelect === 'function') {
          return vm;
        }
        const childWithOpts = (vm.$children || []).find(
          c => Array.isArray(c.options) && typeof c.handleOptionSelect === 'function'
        );
        if (childWithOpts) return childWithOpts;
      }
      cur = cur.parentElement;
    }
    return null;
  }

  function trySelectViaVueDirect(root, targetText, remove = false) {
    const vm = findVueSelectInstance(root);
    if (!vm || !Array.isArray(vm.options) || typeof vm.handleOptionSelect !== 'function') return false;
    const want = norm(targetText);
    const opt = vm.options.find(o => {
      if (o?.disabled) return false;
      const lbl = norm(o.currentLabel ?? o.label ?? o.value ?? '');
      return lbl === want || isOptionMatched(lbl, want);
    });
    if (!opt) return false;

    try {
      if (remove && Array.isArray(vm.value)) {
        const val = opt.value;
        if (!vm.value.includes(val)) return true;
        vm.handleOptionSelect(opt, true);
        return true;
      }
      vm.handleOptionSelect(opt, true);
      return true;
    } catch (_) {
      return false;
    }
  }

  function getFieldTextBlob(root) {
    if (!root) return '';
    const parts = [];
    root.querySelectorAll('.el-select__tags span, .el-select__selected-item, [class*="tag"], [class*="selected"], .el-input__inner').forEach(el => {
      const t = norm((el.textContent || el.value || '').replace(/×/g, ''));
      if (t) parts.push(t);
    });
    root.querySelectorAll('input').forEach(inp => {
      const v = norm(inp.value);
      if (v) parts.push(v);
    });
    const multiWrap = root.closest('[class*="multi-select"]') || root.querySelector('[class*="multi-select"]');
    if (multiWrap) {
      multiWrap.querySelectorAll('[class*="selected"], [class*="tag"], [title]').forEach(el => {
        const t = norm(el.getAttribute('title') || el.textContent || '');
        if (t) parts.push(t);
      });
    }
    const vm = findVueSelectInstance(root);
    if (vm && vm.value != null) {
      if (Array.isArray(vm.value)) {
        vm.value.forEach(v => parts.push(norm(String(v))));
      } else {
        parts.push(norm(String(vm.value)));
      }
    }
    return [...new Set(parts)].join(' | ');
  }

  function selectedText(root) {
    return getFieldTextBlob(root);
  }

  function tagCount(root) {
    if (!root) return 0;
    const tags = root.querySelectorAll('.el-select__tags .el-tag, .el-select__selected-item');
    let extra = 0;
    tags.forEach(t => {
      const m = t.textContent.trim().match(/^\+\s*(\d+)$/);
      if (m) extra += parseInt(m[1], 10);
    });
    return tags.length + extra;
  }

  function hasOverflowCounter(root) {
    if (!root) return false;
    return [...root.querySelectorAll('*')].some(el => /^\+\s*\d+$/.test((el.textContent || '').trim()));
  }

  function hasMultiTags(root) {
    const vm = findVueSelectInstance(root);
    if (vm && typeof vm.multiple === 'boolean') return vm.multiple;
    return hasOverflowCounter(root) || !!root.querySelector('.el-select__tags .el-tag, .el-select__selected-item, [class*="multi-select"]');
  }

  function findMatchingTag(root, keys) {
    const lowerKeys = keys.map(norm).filter(Boolean);
    const tags = [...root.querySelectorAll('.el-select__tags .el-tag, .el-select__selected-item, [class*="tag"]')];
    return tags.find(t => {
      const txt = norm(t.textContent);
      return lowerKeys.some(k => txt.includes(k));
    }) || null;
  }

  function isOptionMatched(blob, want) {
    if (!blob || !want) return false;
    if (want === 'void') {
      const tokens = blob.split(/\s*\|\s*|[\s,]+/).filter(Boolean);
      const hasStandaloneVoid = tokens.some((tok, idx) => {
        if (tok !== 'void') return false;
        const prev = idx > 0 ? tokens[idx - 1] : '';
        return prev !== 'tidak';
      });
      return hasStandaloneVoid || (blob === 'void');
    }
    if (want === 'tidak void') {
      return blob.includes('tidak void') || blob.includes('tidak_void');
    }
    return blob.includes(want);
  }

  function syncGroupButtonsFromDom(group, item) {
    const row = item.querySelector('.qf-row');
    if (!row) return;
    const btns = [...row.querySelectorAll('button[data-qf-btn="1"]')];
    if (!btns.length) return;

    const root = item.querySelector('.el-select, .el-autocomplete') || item;
    const blob = getFieldTextBlob(root);
    const isMulti = hasMultiTags(root);
    const trackedSet = getGroupSelectionSet(group.label);

    const hasRadio = !!item.querySelector('label.el-radio, label.el-radio-button, .el-radio-button');
    if (hasRadio && !item.querySelector('.el-select, input')) {
      btns.forEach(b => {
        if (b.dataset.searching === '1' || b.dataset.queued === '1') return;
        const cfg = group.buttons.find(c => c.text === b.textContent);
        const want = norm(cfg?.match || cfg?.text);
        const checkedLbl = [...item.querySelectorAll('label.el-radio.is-checked, label.el-radio-button.is-checked, .el-radio-button.is-checked, label.is-checked')]
          .find(l => norm(l.textContent) === want || norm(l.textContent).includes(want));
        setBtnState(b, !!checkedLbl);
      });
      return;
    }

    if (!blob || blob === 'semua' || blob === 'silakan pilih' || blob === 'pilih') {
      trackedSet.clear();
      btns.forEach(b => {
        if (b.dataset.searching !== '1' && b.dataset.queued !== '1') setBtnState(b, false);
      });
      return;
    }

    if (group.label === 'Sprinter Pickup') {
      btns.forEach(b => {
        if (b.dataset.searching === '1' || b.dataset.queued === '1') return;
        const cfg = group.buttons.find(c => c.text === b.textContent);
        if (!cfg) return;
        const keys = [cfg.name, cfg.code, cfg.text].map(norm).filter(Boolean);
        const domHit = keys.some(k => blob.includes(k));
        if (domHit) trackedSet.add(cfg.text);
        const isOn = isMulti ? (domHit || trackedSet.has(cfg.text)) : domHit;
        setBtnState(b, isOn);
      });
      return;
    }

    const matchedButtons = btns.filter(b => {
      const cfg = group.buttons.find(c => c.text === b.textContent);
      if (!cfg) return false;
      const want = norm(cfg.match || cfg.text);
      return isOptionMatched(blob, want);
    });

    matchedButtons.forEach(b => trackedSet.add(b.textContent));

    if (!isMulti && matchedButtons.length > 0) {
      const lastActive = matchedButtons[matchedButtons.length - 1];
      trackedSet.clear();
      trackedSet.add(lastActive.textContent);
      btns.forEach(b => {
        if (b.dataset.searching !== '1' && b.dataset.queued !== '1') setBtnState(b, b === lastActive);
      });
      return;
    }

    const overflow = hasOverflowCounter(root);
    btns.forEach(b => {
      if (b.dataset.searching === '1' || b.dataset.queued === '1') return;
      const cfg = group.buttons.find(c => c.text === b.textContent);
      if (!cfg) return;
      const want = norm(cfg.match || cfg.text);
      const domHit = isOptionMatched(blob, want);
      const isOn = isMulti ? (domHit || (overflow && trackedSet.has(cfg.text)) || trackedSet.has(cfg.text)) : domHit;
      setBtnState(b, isOn);
    });
  }

  function syncAllQuickButtonsState() {
    if (!isScriptEnabled) return;
    for (const group of CONFIG) {
      const item = findItem(group.label);
      if (item) {
        syncGroupButtonsFromDom(group, item);
      }
    }
  }

  function isHeaderOrAccountMenu(el) {
    const t = norm(el.textContent);
    if (t.includes('pengaturan') || t.includes('kembali ke menu utama') || t === 'keluar') return true;
    const r = el.getBoundingClientRect();
    if (r.top < 105 && r.right > window.innerWidth * 0.6) return true;
    return false;
  }

  const POINTER_OPTS = (el) => {
    const r = el.getBoundingClientRect();
    return {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: r.left + r.width / 2,
      clientY: r.top + r.height / 2,
      pointerType: 'mouse',
      isPrimary: true
    };
  };

  function hover(el) {
    const o = POINTER_OPTS(el);
    el.dispatchEvent(new PointerEvent('pointerover', o));
    el.dispatchEvent(new MouseEvent('mouseover', o));
    el.dispatchEvent(new MouseEvent('mouseenter', { ...o, bubbles: false }));
    el.dispatchEvent(new MouseEvent('mousemove', o));
  }

  function fullClick(el) {
    const o = POINTER_OPTS(el);
    el.dispatchEvent(new PointerEvent('pointerdown', o));
    el.dispatchEvent(new MouseEvent('mousedown', o));
    el.dispatchEvent(new PointerEvent('pointerup', o));
    el.dispatchEvent(new MouseEvent('mouseup', o));
    el.dispatchEvent(new MouseEvent('click', o));
  }

  function pressKey(el, key, keyCode) {
    for (const type of ['keydown', 'keyup']) {
      const ev = new KeyboardEvent(type, { key, code: key, keyCode, which: keyCode, bubbles: true, cancelable: true });
      try {
        Object.defineProperty(ev, 'keyCode', { get: () => keyCode });
        Object.defineProperty(ev, 'which',   { get: () => keyCode });
      } catch {}
      el.dispatchEvent(ev);
    }
  }

  function isPopoverTrulyOpen(el) {
    if (!el || !el.isConnected || el.closest('.qf-row, #qf-sprinter-modal')) return false;
    if (el.getAttribute('aria-hidden') === 'true') return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none') return false;
    if (el.dataset.qfStealthHidden === '1') {
      const r = el.getBoundingClientRect();
      return r.width >= 100 && r.height >= 60;
    }
    if (cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 120 && r.height >= 80;
  }

  function findActivePopover() {
    const multiPops = [...document.querySelectorAll('.el-popover.base-multi-select-popper')]
      .filter(isPopoverTrulyOpen);
    if (multiPops.length) {
      return multiPops.reverse().find(p => {
        const t = norm(p.textContent);
        return t.includes('lihat terpilih') || t.includes('pp_cash') || t.includes('cc_cash') || t.includes('pp_pm') || !!p.querySelector('input');
      }) || multiPops[0];
    }

    const nodes = [...document.querySelectorAll('div, section, ul')].filter(el => {
      if (!isPopoverTrulyOpen(el) || isHeaderOrAccountMenu(el)) return false;
      const pos = getComputedStyle(el).position;
      if (pos !== 'fixed' && pos !== 'absolute') return false;
      const r = el.getBoundingClientRect();
      if (r.width > 650) return false;
      const txt = norm(el.textContent);
      return txt.includes('lihat terpilih') || !!el.querySelector('input[placeholder*="silakan masuk" i]');
    });
    return nodes.pop() || null;
  }

  function setPopoverStealthHidden(popover, hidden) {
    if (!popover) return;
    if (hidden) {
      popover.dataset.qfStealthHidden = '1';
      popover.style.setProperty('opacity', '0', 'important');
      popover.style.setProperty('pointer-events', 'none', 'important');
      popover.style.setProperty('transform', 'translateY(-9999px)', 'important');
    } else if (popover.dataset.qfStealthHidden === '1') {
      delete popover.dataset.qfStealthHidden;
      popover.style.removeProperty('opacity');
      popover.style.removeProperty('pointer-events');
      popover.style.removeProperty('transform');
    }
  }

  function setAllPopoversStealthHidden(hidden) {
    const targets = [...document.querySelectorAll('.el-popover.base-multi-select-popper, .el-select-dropdown, .el-autocomplete-suggestion, [class*="popper"], [class*="dropdown"]')]
      .filter(p => !isHeaderOrAccountMenu(p) && !p.closest('.qf-row, #qf-sprinter-modal'));
    targets.forEach(p => setPopoverStealthHidden(p, hidden));
  }

  function findItemElPopoverInstances(root) {
    const scope = root.closest('.el-form-item') || root;
    const seen = new Set();
    const out = [];
    for (const el of scope.querySelectorAll('*')) {
      const vm = el.__vue__;
      const candidates = [
        vm?.$options?.name === 'ElPopover' ? vm : null,
        ...(vm?.$children || []).filter(c => c?.$options?.name === 'ElPopover'),
      ].filter(Boolean);
      for (const pop of candidates) {
        if (seen.has(pop)) continue;
        seen.add(pop);
        out.push(pop);
      }
    }
    return out;
  }

  function tryOpenElPopoverDirectly(root) {
    const pops = findItemElPopoverInstances(root);
    const target = pops.find(p => p.popperElm) || pops[0];
    if (!target) return false;
    try {
      if (target.popperElm) setPopoverStealthHidden(target.popperElm, true);
      if (typeof target.doShow === 'function') {
        target.doShow();
      } else {
        target.showPopper = true;
      }
      if (target.popperElm) setPopoverStealthHidden(target.popperElm, true);
      if (typeof target.updatePopper === 'function') {
        target.updatePopper();
      }
      return true;
    } catch (e) {
      warn('tryOpenElPopoverDirectly error:', e);
      return false;
    }
  }

  async function softClosePopover(root) {
    const pops = root ? findItemElPopoverInstances(root) : [];
    for (const p of pops) {
      try {
        if (typeof p.doClose === 'function') p.doClose();
        else p.showPopper = false;
      } catch {}
    }
    if (findActivePopover()) {
      pressKey(document, 'Escape', 27);
      await sleep(30);
    }
    setAllPopoversStealthHidden(false);
    if (root) {
      const inp = root.querySelector('input');
      if (inp && typeof inp.blur === 'function') inp.blur();
    }
  }

  function getPopoverSearchInput(popover) {
    if (!popover) return null;
    return [...popover.querySelectorAll('.filter-row input, input')].find(inp => inp.offsetParent !== null || popover.dataset.qfStealthHidden === '1') || null;
  }

  function findPopoverOptionEl(popover, wantText) {
    if (!popover) return null;
    const want = norm(wantText);
    const isStealth = popover.dataset.qfStealthHidden === '1';
    const matchVis = el => isStealth ? (el && el.isConnected && getComputedStyle(el).display !== 'none') : visible(el);

    const items = [...popover.querySelectorAll('.options-wrap .option-item, .option-list .option-item')].filter(matchVis);
    if (items.length) {
      const exactTitle = items.find(el => norm(el.getAttribute('title') || el.querySelector('.option-label')?.textContent || el.textContent) === want);
      if (exactTitle) return exactTitle;

      const matched = items.find(el => isOptionMatched(norm(el.getAttribute('title') || el.textContent), want));
      if (matched) return matched;

      const partial = items.find(el => norm(el.getAttribute('title') || el.textContent).includes(want));
      if (partial) return partial;
    }

    const searchInp = getPopoverSearchInput(popover);
    const candidates = [...popover.querySelectorAll('li, [role="option"], tr, .el-checkbox, label, div, span, p')].filter(el => {
      if (!matchVis(el) || el.closest('.qf-row')) return false;
      if (searchInp && (el === searchInp || el.contains(searchInp) || searchInp.contains(el))) return false;
      if (getComputedStyle(el).pointerEvents === 'none' && !isStealth) return false;
      const t = norm(el.textContent);
      if (!t || t.includes('lihat terpilih') || t.includes('silakan masuk')) return false;
      return el.children.length <= 3;
    });

    return candidates.find(el => norm(el.textContent) === want)
        || candidates.find(el => isOptionMatched(norm(el.textContent), want))
        || candidates.find(el => norm(el.textContent).includes(want))
        || null;
  }

  function clickOptionRowOrButton(optEl) {
    if (!optEl) return;
    const row = optEl.closest('.option-item, li, [role="option"], tr, .el-checkbox, label') || optEl;
    hover(row);
    fullClick(row);
  }

  function findPopoverReferenceTrigger(root) {
    const formContent = root.closest('.el-form-item__content') || root;
    const refNodes = [...formContent.querySelectorAll('.select-trigger, .el-popover__reference, .el-input__inner, .el-select__tags, .el-select__wrapper, input')]
      .filter(el => visible(el) && !el.closest('.qf-row'));
    for (const el of refNodes) {
      const vm = el.__vue__ || el.parentElement?.__vue__;
      const refEl = vm?.$refs?.reference || vm?.referenceElm;
      if (refEl && visible(refEl) && !refEl.closest('.qf-row')) return refEl;
    }
    return refNodes[0] || formContent.querySelector('input') || root;
  }

  function openFieldPopoverTrigger(root) {
    const trigger = findPopoverReferenceTrigger(root);
    if (trigger && typeof trigger.focus === 'function') {
      try { trigger.focus({ preventScroll: true }); } catch {}
    }
    hover(trigger);
    fullClick(trigger);
  }

  async function pickFromCustomPopover(root, targetText, keywords = []) {
    const beforeBlob = getFieldTextBlob(root);
    const beforeCount = tagCount(root);
    const want = norm(targetText);
    setAllPopoversStealthHidden(true);

    try {
      let popover = findActivePopover();
      if (popover) setPopoverStealthHidden(popover, true);
      if (!popover) {
        openFieldPopoverTrigger(root);
        await sleep(60);
        setAllPopoversStealthHidden(true);
        popover = await waitFor(() => {
          const p = findActivePopover();
          if (p) setPopoverStealthHidden(p, true);
          return p;
        }, 450, 35);
      }
      if (!popover) {
        tryOpenElPopoverDirectly(root);
        popover = await waitFor(() => {
          const p = findActivePopover();
          if (p) setPopoverStealthHidden(p, true);
          return p;
        }, 700, 40);
      }
      if (!popover) {
        warn('pickFromCustomPopover: popover tidak muncul');
        return false;
      }

      setPopoverStealthHidden(popover, true);
      const searchInp = getPopoverSearchInput(popover);
      const searchTerms = [...keywords, targetText].filter(Boolean);

      for (const term of searchTerms) {
        if (searchInp) {
          setNativeValue(searchInp, term);
          await sleep(60);
        }

        const opt = await waitFor(
          () => findPopoverOptionEl(popover, targetText) || findPopoverOptionEl(popover, term),
          600,
          35
        );

        if (opt) {
          clickOptionRowOrButton(opt);
          const changed = () => {
            const curBlob = getFieldTextBlob(root);
            const hasSelectedClass = opt.classList.contains('is-selected') || opt.classList.contains('selected') || opt.classList.contains('active');
            return hasSelectedClass || isOptionMatched(curBlob, want) || tagCount(root) > beforeCount || curBlob !== beforeBlob;
          };
          await waitFor(changed, 260, 25);
          await softClosePopover(root);
          return true;
        }
      }

      warn('pickFromCustomPopover: opsi tidak ketemu untuk', { targetText, keywords });
      await softClosePopover(root);
      return false;
    } finally {
      setAllPopoversStealthHidden(false);
      setSearchDropdownHidden(false);
    }
  }

  function setSearchDropdownHidden(hidden) {
    const targets = [...document.querySelectorAll('.el-popover.base-multi-select-popper, .el-select-dropdown, .el-autocomplete-suggestion, [class*="popper"], [class*="dropdown"]')]
      .filter(p => !isHeaderOrAccountMenu(p) && !p.closest('.qf-row, #qf-sprinter-modal'));
    targets.forEach(p => setPopoverStealthHidden(p, hidden));
  }

  async function closeDropdown(root) {
    await softClosePopover(root);
    setSearchDropdownHidden(false);
  }

  function isPortal(el) {
    let top = el;
    while (top.parentElement && top.parentElement !== document.body) top = top.parentElement;
    return ['absolute', 'fixed'].includes(getComputedStyle(top).position);
  }

  // ====== ANTREAN INSTAN UNTUK SPRINTER & AUTOMATION ======
  const actionQueue = [];
  let isProcessingQueue = false;
  const sprinterQueue = actionQueue;
  let isProcessingSprinterQueue = false;

  function enqueueActionTask(fn, btn, cfgText, { forceSelectOnly = false } = {}) {
    return new Promise(resolve => {
      const existingIdx = actionQueue.findIndex(t => t.btn === btn && t.btn.dataset.searching !== '1');
      if (existingIdx !== -1 && !forceSelectOnly) {
        const prev = actionQueue.splice(existingIdx, 1)[0];
        setBtnQueued(btn, false);
        log('Dibatalkan dari antrean:', cfgText);
        prev?.resolve?.(false);
        resolve(false);
        return;
      }

      setBtnQueued(btn, true);
      actionQueue.push({ fn, btn, forceSelectOnly, resolve });
      drainActionQueue();
    });
  }

  async function drainActionQueue() {
    if (isProcessingQueue) return;
    isProcessingQueue = true;
    isProcessingSprinterQueue = true;

    try {
      while (actionQueue.length > 0) {
        const task = actionQueue.shift();
        if (!task.btn || !task.btn.isConnected) {
          task.resolve?.(false);
          continue;
        }
        let ok = false;
        try {
          ok = await task.fn();
        } catch (err) {
          warn('task error:', err);
        }
        task.resolve?.(ok);
        await sleep(30);
      }
    } finally {
      isProcessingQueue = false;
      isProcessingSprinterQueue = false;
    }
  }

  function enqueueSprinterTask(cfg, btn, { forceSelectOnly = false } = {}) {
    return enqueueActionTask(async () => {
      const item = findItem('Sprinter Pickup');
      if (!item) {
        if (btn.isConnected) setBtnQueued(btn, false);
        return false;
      }
      return executeSprinterToggle(item, cfg, btn, { forceSelectOnly });
    }, btn, cfg.text, { forceSelectOnly });
  }

  function getActiveSprinterInput(root) {
    const inputs = [...root.querySelectorAll('input')];
    const visTagInput = inputs.find(i => i.closest('.el-select__tags') && visible(i));
    if (visTagInput) return visTagInput;
    const anyTagInput = inputs.find(i => i.closest('.el-select__tags'));
    if (anyTagInput) return anyTagInput;
    return inputs.find(visible) || inputs[inputs.length - 1] || null;
  }

  function findOptionEl(code, excludeRoot) {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: n => n.nodeValue && n.nodeValue.includes(code) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT,
    });
    const hits = [];
    while (w.nextNode()) {
      const leaf = w.currentNode.parentElement;
      if (!leaf || ['SCRIPT', 'STYLE'].includes(leaf.tagName)) continue;
      if (leaf.closest('.qf-row') || excludeRoot.contains(leaf)) continue;
      if (isHeaderOrAccountMenu(leaf)) continue;
      hits.push(leaf);
    }
    const portalHits = hits.filter(isPortal);
    const leaf = (portalHits.length ? portalHits : hits).pop();
    if (!leaf) return null;
    const opt = leaf.closest('li, [role="option"], tr, .el-select-dropdown__item, [class*="option"]') || leaf;
    return { opt, leaf };
  }

  async function clearSprinterInputAndClose(root, input) {
    const curInput = getActiveSprinterInput(root) || input;
    if (curInput) setNativeValue(curInput, '');
    await closeDropdown(root);
  }

  async function removeSprinter(root, cfg) {
    const countBefore = tagCount(root);
    const nameKey = norm(cfg.name);
    const isRemoved = () =>
      tagCount(root) < countBefore ||
      (!findMatchingTag(root, [cfg.name, cfg.code, cfg.text]) && !selectedText(root).includes(nameKey));

    const tag = findMatchingTag(root, [cfg.name, cfg.code, cfg.text]);
    if (tag) {
      const closeBtn = tag.querySelector('.el-tag__close, .el-icon-close, [class*="close"]');
      fullClick(closeBtn || tag);
      if (await waitFor(isRemoved, 500, 30)) {
        await clearSprinterInputAndClose(root, null);
        return true;
      }
    }

    if (await pickFromCustomPopover(root, cfg.code, [cfg.code, cfg.name, cfg.text])) return true;
    return false;
  }

  async function executeSprinterToggle(item, cfg, btn, { forceSelectOnly = false } = {}) {
    if (!isScriptEnabled) return false;
    const root = item.querySelector('.el-select, .el-autocomplete') || item;
    const trackedSet = getGroupSelectionSet('Sprinter Pickup');
    syncGroupButtonsFromDom(CONFIG.find(g => g.label === 'Sprinter Pickup'), item);
    const isActive = btn.dataset.active === '1';

    if (forceSelectOnly && (isActive || selectedText(root).includes(norm(cfg.name)))) {
      trackedSet.add(cfg.text);
      setBtnState(btn, true);
      return true;
    }

    setBtnSearching(btn, true);
    if (isActive) {
      const removed = await removeSprinter(root, cfg);
      if (removed) trackedSet.delete(cfg.text);
      setBtnState(btn, !removed);
      syncGroupButtonsFromDom(CONFIG.find(g => g.label === 'Sprinter Pickup'), item);
      return removed;
    }

    if (await pickFromCustomPopover(root, cfg.code, [cfg.code, cfg.name, cfg.text])) {
      trackedSet.add(cfg.text);
      setBtnState(btn, true);
      syncGroupButtonsFromDom(CONFIG.find(g => g.label === 'Sprinter Pickup'), item);
      return true;
    }

    flashErr(btn, false);
    syncGroupButtonsFromDom(CONFIG.find(g => g.label === 'Sprinter Pickup'), item);
    return false;
  }

  async function selectOptionValueDom(root, targetText, keywords = []) {
    if (trySelectViaVueDirect(root, targetText, false)) return true;
    return pickFromCustomPopover(root, targetText, keywords);
  }

  async function removeSelectOption(group, root, cfg, btn) {
    const trackedSet = getGroupSelectionSet(group.label);
    const want = norm(cfg.match || cfg.text);
    const tag = findMatchingTag(root, [cfg.match, cfg.text]);
    if (tag) {
      fullClick(tag.querySelector('.el-tag__close, .el-icon-close, [class*="close"]') || tag);
      trackedSet.delete(cfg.text);
      if (btn) setBtnState(btn, false);
      return true;
    }
    if (trySelectViaVueDirect(root, cfg.match || cfg.text, true)) {
      trackedSet.delete(cfg.text);
      if (btn) setBtnState(btn, false);
      return true;
    }
    if (await pickFromCustomPopover(root, cfg.match || cfg.text, cfg.keywords || [])) {
      trackedSet.delete(cfg.text);
      if (btn) setBtnState(btn, false);
      return true;
    }
    return !isOptionMatched(getFieldTextBlob(root), want);
  }

  async function toggleSelectField(group, item, cfg, btn, { forceSelectOnly = false } = {}) {
    if (!isScriptEnabled) return false;
    const root = item.querySelector('.el-select') || item;
    const trackedSet = getGroupSelectionSet(group.label);
    syncGroupButtonsFromDom(group, item);
    const isActive = btn.dataset.active === '1';

    if (forceSelectOnly && isActive) {
      trackedSet.add(cfg.text);
      setBtnState(btn, true);
      return true;
    }

    // Jalur instan untuk Metode Pembayaran & select biasa: langsung update UI tanpa antrean
    setBtnSearching(btn, true);
    if (isActive) {
      const removed = await removeSelectOption(group, root, cfg, btn);
      if (removed) trackedSet.delete(cfg.text);
      setBtnState(btn, !removed);
      syncGroupButtonsFromDom(group, item);
      return removed;
    }

    const picked = await selectOptionValueDom(root, cfg.match || cfg.text, cfg.keywords || []);
    if (!picked) { flashErr(btn, false); return false; }
    trackedSet.add(cfg.text);
    setBtnState(btn, true);
    syncGroupButtonsFromDom(group, item);
    return true;
  }

  async function pickRadio(item, cfg) {
    const want = norm(cfg.match);
    const lbl = [...item.querySelectorAll('label.el-radio, label.el-radio-button, .el-radio-button, label')]
      .find(l => norm(l.textContent) === want || norm(l.textContent).includes(want));
    if (!lbl) return false;
    if (!lbl.classList.contains('is-checked')) realClick(lbl);
    return !!(await waitFor(() => lbl.classList.contains('is-checked'), 800));
  }

  function findGroupButtonEl(groupLabel, btnText) {
    const item = findItem(groupLabel);
    const row = item?.querySelector('.qf-row');
    if (!row) return null;
    return [...row.querySelectorAll('button[data-qf-btn="1"]')].find(b => b.textContent === btnText) || null;
  }

  async function selectFilterValue(groupLabel, btnText, { forceSelectOnly = true } = {}) {
    if (!isScriptEnabled) return false;
    const group = CONFIG.find(g => g.label === groupLabel);
    const cfg = group?.buttons.find(c => c.text === btnText);
    const item = group && findItem(group.label);
    if (!group || !cfg || !item) return false;
    const btn = findGroupButtonEl(group.label, cfg.text);
    if (group.label === 'Sprinter Pickup') return btn ? enqueueSprinterTask(cfg, btn, { forceSelectOnly }) : false;
    const hasRadio = !!item.querySelector('label.el-radio, label.el-radio-button, .el-radio-button');
    if (hasRadio && !item.querySelector('.el-select, input')) {
      const ok = await pickRadio(item, cfg);
      syncGroupButtonsFromDom(group, item);
      return ok;
    }
    if (!btn) return selectOptionValueDom(item.querySelector('.el-select') || item, cfg.match || cfg.text, cfg.keywords || []);
    return toggleSelectField(group, item, cfg, btn, { forceSelectOnly });
  }

  function run(group, cfg, btn) {
    if (!isScriptEnabled) return;
    const item = findItem(group.label);
    if (!item) return;

    if (group.label === 'Sprinter Pickup') {
      enqueueSprinterTask(cfg, btn, { forceSelectOnly: false });
      return;
    }

    const hasRadio = !!item.querySelector('label.el-radio, label.el-radio-button, .el-radio-button');
    if (hasRadio && !item.querySelector('.el-select, input')) {
      pickRadio(item, cfg).then(ok => {
        if (!ok) flashErr(btn, false);
        syncGroupButtonsFromDom(group, item);
      });
      return;
    }

    // Eksekusi langsung (tanpa antrean) untuk Metode Pembayaran & Void
    toggleSelectField(group, item, cfg, btn, { forceSelectOnly: false });
  }

  const AUTO_BTN_LABEL = 'Jalankan Otomatis';
  let isExportFlowRunning = false;

  function findActionButtonByLabel(exactOrIncludes) {
    const targets = [...document.querySelectorAll('button, [role="button"], a')].filter(el => {
      if (!visible(el)) return false;
      if (el.closest('.qf-row, #qf-sprinter-modal') || el.id === 'qf-search-export-download-btn' || el.id === 'qf-all-search-export-download-btn') return false;
      const r = el.getBoundingClientRect();
      return r.height >= 20 && r.height <= 65 && r.width >= 35;
    });
    const want = norm(exactOrIncludes);
    return targets.find(el => norm(el.textContent) === want)
        || targets.find(el => norm(el.textContent).includes(want))
        || null;
  }

  function isPageLoading() {
    const masks = [...document.querySelectorAll('.el-loading-mask, .ant-spin-spinning, [class*="loading-mask"]')];
    if (masks.some(visible)) return true;
    const searchBtn = findActionButtonByLabel('Cari');
    return !!(searchBtn && (searchBtn.classList.contains('is-loading') || searchBtn.disabled));
  }

  function findExportConfirmModal() {
    return [...document.querySelectorAll('.el-dialog__wrapper, .el-message-box__wrapper, .ant-modal-root, .ant-modal-wrap, [role="dialog"]')]
      .filter(m => visible(m) && m.id !== 'qf-sprinter-modal')
      .find(m => {
        const txt = norm(m.textContent);
        return txt.includes('ekspor') && (txt.includes('nama file ekspor') || txt.includes('ya'));
      }) || null;
  }

  async function confirmExportModalIfShown() {
    const modal = await waitFor(() => findExportConfirmModal(), 2500, 80);
    if (!modal) return false;
    const inp = modal.querySelector('input[type="text"], input:not([type])');
    if (inp) {
      setNativeValue(inp, buildExportFileName(new Date()));
      await sleep(100);
    }
    const yesBtn = [...modal.querySelectorAll('button')].filter(visible).find(b => {
      const t = norm(b.textContent);
      return ['ya', 'ok', 'konfirmasi', 'confirm'].includes(t);
    });
    if (yesBtn) {
      realClick(yesBtn);
      await waitFor(() => !findExportConfirmModal(), 2500, 80);
      return true;
    }
    return false;
  }

  function isDownloadTriggerEl(el) {
    if (!visible(el) || el.disabled || el.classList?.contains('is-disabled')) return false;
    const txt = norm(el.textContent);
    const title = norm(el.getAttribute('title') || el.getAttribute('aria-label') || '');
    return ['unduh', 'download'].some(k => txt === k || txt.includes(k) || title.includes(k));
  }

  function triggerDownloadInDownloadCenter() {
    const containers = [...document.querySelectorAll('.el-dialog__wrapper, .el-drawer__wrapper, [class*="drawer"], [class*="dialog"], [class*="download-center"], [role="dialog"]')]
      .filter(el => visible(el) && el.id !== 'qf-sprinter-modal');
    const roots = containers.length ? containers : [document.body];
    for (const root of roots) {
      const rows = [...root.querySelectorAll('table tbody tr, .el-table__body-wrapper tbody tr, tr')].filter(visible);
      const rowsWithDl = rows.filter(r => [...r.querySelectorAll('button, a, span[role="button"], .el-link')].some(isDownloadTriggerEl));
      const targetRow = [...rowsWithDl].reverse().find(r => {
        const t = norm(r.textContent);
        return t.includes('waybill_') || t.includes('berhasil');
      }) || rowsWithDl[rowsWithDl.length - 1] || null;
      if (targetRow) {
        const dlBtn = [...targetRow.querySelectorAll('button, a, span[role="button"], .el-link')].find(isDownloadTriggerEl);
        if (dlBtn) { dlBtn.scrollIntoView({ block: 'nearest' }); realClick(dlBtn); return true; }
      }
    }
    return false;
  }

  async function executeExportAndDownloadSteps(statusBtn, origText, progress = null) {
    const hasProgress = progress && typeof progress.current === 'number' && typeof progress.total === 'number';
    const setStatus = (label, bg, br, color = '#606266') => {
      if (hasProgress) {
        progress.current = Math.min(progress.current + 1, progress.total);
        statusBtn.textContent = `${progress.current}/${progress.total} ${label}`.trim();
      } else {
        statusBtn.textContent = label.trim();
      }
      statusBtn.style.background = bg;
      statusBtn.style.borderColor = br;
      statusBtn.style.color = color;
    };

    setStatus('Cari...', SEARCHING_BG, SEARCHING_BR, '#604500');
    const searchBtn = findActionButtonByLabel('Cari');
    if (!searchBtn) { flashErr(statusBtn, false); return; }
    realClick(searchBtn);
    await sleep(350);
    await waitFor(() => !isPageLoading(), 15000, 150);
    await sleep(300);

    setStatus('Ekspor...', SEARCHING_BG, SEARCHING_BR, '#604500');
    const exportBtn = findActionButtonByLabel('Ekspor');
    if (!exportBtn) { flashErr(statusBtn, false); return; }
    realClick(exportBtn);
    await confirmExportModalIfShown();
    await sleep(500);

    setStatus('Unduh...', QUEUED_BG, QUEUED_BR, '#604500');
    const centerBtn = findActionButtonByLabel('Pusat unduhan');
    if (centerBtn) realClick(centerBtn);

    const downloaded = await waitFor(() => triggerDownloadInDownloadCenter(), 10000, 400);
    statusBtn.textContent = downloaded ? 'Selesai ✓' : 'Cek Pusat Unduhan';
    statusBtn.style.background = downloaded ? ACTIVE_BG : QUEUED_BG;
    statusBtn.style.borderColor = downloaded ? ACTIVE_BR : QUEUED_BR;
    statusBtn.style.color = '#1f4e1f';

    setTimeout(() => {
      if (!isExportFlowRunning) {
        setBtnState(statusBtn, false);
        statusBtn.style.color = '#606266';
        statusBtn.textContent = origText;
      }
    }, 2200);
  }

  async function runSearchExportAndDownload(cloneBtn) {
    if (!isScriptEnabled || isExportFlowRunning) return;
    isExportFlowRunning = true;
    const origText = cloneBtn.dataset.origText || 'Cari + Ekspor + Unduh';
    try {
      await executeExportAndDownloadSteps(cloneBtn, origText, { current: 0, total: 3 });
    } finally {
      isExportFlowRunning = false;
    }
  }

  async function runAllFiltersSearchExportAndDownload(allBtn) {
    if (!isScriptEnabled || isExportFlowRunning) return;
    isExportFlowRunning = true;
    const origText = allBtn.dataset.origText || AUTO_BTN_LABEL;

    const payButtons = CONFIG.find(g => g.label === 'Metode Pembayaran')?.buttons || [];
    const sprinters = CONFIG.find(g => g.label === 'Sprinter Pickup')?.buttons || [];
    const progress = {
      current: 0,
      total: payButtons.length + sprinters.length + 1 + 3,
    };

    const setAutoStatus = (label, bg = QUEUED_BG, br = QUEUED_BR, color = '#604500') => {
      progress.current = Math.min(progress.current + 1, progress.total);
      allBtn.textContent = `${progress.current}/${progress.total} ${label}`;
      allBtn.style.background = bg;
      allBtn.style.borderColor = br;
      allBtn.style.color = color;
    };

    try {
      for (const bCfg of payButtons) {
        setAutoStatus(`Metode: ${bCfg.text}`, SEARCHING_BG, SEARCHING_BR);
        await selectFilterValue('Metode Pembayaran', bCfg.text, { forceSelectOnly: true });
        await sleep(50);
      }

      if (sprinters.length) {
        await Promise.all(
          sprinters.map(async sCfg => {
            const ok = await selectFilterValue('Sprinter Pickup', sCfg.text, { forceSelectOnly: true });
            setAutoStatus(`Sprinter: ${sCfg.text}`, SEARCHING_BG, SEARCHING_BR);
            return ok;
          })
        );
      }
      await waitFor(() => !isProcessingQueue && actionQueue.length === 0, 20000, 100);

      setAutoStatus('Void: Tidak VOID', SEARCHING_BG, SEARCHING_BR);
      await selectFilterValue('Void', 'Tidak VOID', { forceSelectOnly: true });

      await executeExportAndDownloadSteps(allBtn, origText, progress);
    } finally {
      isExportFlowRunning = false;
    }
  }

  function applyJmsButtonLikeStyle(btn, anchorBtn) {
    const cs = anchorBtn ? getComputedStyle(anchorBtn) : null;
    btn.style.cssText =
      'display:inline-flex;align-items:center;justify-content:center;gap:4px;' +
      `margin-left:8px;padding:${cs ? cs.padding : '0 12px'};height:${cs ? parseFloat(cs.height) || 32 : 32}px;` +
      `font-size:${cs ? cs.fontSize : '12px'};font-weight:${cs ? cs.fontWeight : '500'};` +
      `font-family:${cs ? cs.fontFamily : 'inherit'};cursor:pointer;border:1px solid ${IDLE_BR};` +
      `border-radius:${cs ? cs.borderRadius : '4px'};background:${IDLE_BG};color:#606266;vertical-align:middle;position:relative;z-index:10;line-height:1;`;
  }

  function bindHoverStyle(btn) {
    btn.addEventListener('mouseenter', () => {
      if (!isExportFlowRunning && btn.dataset.active !== '1') {
        btn.style.borderColor = '#c6e2ff';
        btn.style.background = '#ecf5ff';
        btn.style.color = '#409eff';
      }
    });
    btn.addEventListener('mouseleave', () => {
      if (!isExportFlowRunning && btn.dataset.active !== '1') {
        btn.style.borderColor = IDLE_BR;
        btn.style.background = IDLE_BG;
        btn.style.color = '#606266';
      }
    });
    for (const t of ['mousedown', 'mouseup', 'pointerdown', 'pointerup']) {
      btn.addEventListener(t, e => e.stopPropagation());
    }
  }

  function injectActionCloneButton() {
    if (!isScriptEnabled || hasBlockingModal()) return;
    const anchorBtn = findActionButtonByLabel('Pusat unduhan') || findActionButtonByLabel('Cari');
    if (!anchorBtn || !anchorBtn.parentElement) return;

    let btn = document.getElementById('qf-search-export-download-btn');
    if (!btn) {
      btn = document.createElement('button');
      btn.id = 'qf-search-export-download-btn';
      btn.type = 'button';
      btn.dataset.origText = 'Cari + Ekspor + Unduh';
      btn.textContent = 'Cari + Ekspor + Unduh';
      bindHoverStyle(btn);
      btn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); runSearchExportAndDownload(btn); });
    }

    let allBtn = document.getElementById('qf-all-search-export-download-btn');
    if (!allBtn) {
      allBtn = document.createElement('button');
      allBtn.id = 'qf-all-search-export-download-btn';
      allBtn.type = 'button';
      allBtn.dataset.origText = AUTO_BTN_LABEL;
      allBtn.textContent = AUTO_BTN_LABEL;
      bindHoverStyle(allBtn);
      allBtn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); runAllFiltersSearchExportAndDownload(allBtn); });
    }

    if (!isExportFlowRunning) {
      applyJmsButtonLikeStyle(btn, anchorBtn);
      applyJmsButtonLikeStyle(allBtn, anchorBtn);
    }
    if (btn.previousElementSibling !== anchorBtn) anchorBtn.insertAdjacentElement('afterend', btn);
    if (allBtn.previousElementSibling !== btn) btn.insertAdjacentElement('afterend', allBtn);
  }

  function openSprinterManager(onUpdated) {
    if (!isScriptEnabled) return;
    document.getElementById('qf-sprinter-modal')?.remove();
    let draft = loadSprinters().map(s => ({ ...s }));
    const overlay = document.createElement('div');
    overlay.id = 'qf-sprinter-modal';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;font-family:sans-serif;padding:12px;';
    const box = document.createElement('div');
    box.style.cssText = 'box-sizing:border-box;background:#fff;border-radius:6px;padding:14px 16px;width:420px;max-width:100%;box-shadow:0 8px 24px rgba(0,0,0,0.22);font-size:12px;color:#303133;';

    const render = () => {
      box.innerHTML = '';
      const title = document.createElement('div');
      title.textContent = 'Atur Daftar Sprinter Pickup';
      title.style.cssText = 'font-weight:700;font-size:14px;margin-bottom:8px;';
      box.appendChild(title);

      const listEl = document.createElement('div');
      listEl.style.cssText = 'box-sizing:border-box;max-height:190px;overflow:auto;border:1px solid #ebeef5;border-radius:4px;padding:4px 6px;margin-bottom:10px;';
      draft.forEach((sp, idx) => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 2px;border-bottom:1px solid #f2f6fc;';
        const info = document.createElement('span');
        info.textContent = `${sp.text} — ${sp.code} (${sp.name})`;
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.textContent = 'Hapus';
        delBtn.addEventListener('click', () => { draft.splice(idx, 1); render(); });
        row.append(info, delBtn);
        listEl.appendChild(row);
      });
      box.appendChild(listEl);

      const inpText = Object.assign(document.createElement('input'), { placeholder: 'Nama tombol (cth: BUDI)' });
      const inpCode = Object.assign(document.createElement('input'), { placeholder: 'Kode LS...' });
      const inpName = Object.assign(document.createElement('input'), { placeholder: 'Nama lengkap sprinter' });
      const addBtn = Object.assign(document.createElement('button'), { type: 'button', textContent: '+ Tambah' });
      addBtn.addEventListener('click', () => {
        const t = inpText.value.trim().toUpperCase(), c = inpCode.value.trim().toUpperCase(), n = inpName.value.trim().toUpperCase();
        if (!t || !c || !n) return alert('Isi Nama tombol, Kode LS..., dan Nama lengkap dulu.');
        draft.push({ text: t, code: c, name: n });
        render();
      });
      box.append(inpText, inpCode, inpName, addBtn);

      const saveBtn = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Simpan' });
      saveBtn.addEventListener('click', () => {
        saveSprinters(draft);
        CONFIG = buildConfig();
        overlay.remove();
        onUpdated?.();
      });
      const cancelBtn = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Batal' });
      cancelBtn.addEventListener('click', () => overlay.remove());
      box.append(cancelBtn, saveBtn);
    };

    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    render();
    overlay.appendChild(box);
    document.body.appendChild(overlay);
  }

  function makeBtn(group, cfg) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.qfBtn = '1';
    b.textContent = cfg.text;
    b.dataset.active = '0';
    b.dataset.searching = '0';
    b.dataset.queued = '0';
    b.style.cssText = `position:relative;z-index:10;margin:4px 4px 0 0;padding:2px 8px;font-size:12px;cursor:pointer;border:1px solid ${IDLE_BR};border-radius:3px;background:${IDLE_BG};`;
    for (const t of ['mousedown', 'mouseup', 'pointerdown', 'pointerup']) {
      b.addEventListener(t, e => { e.preventDefault(); e.stopPropagation(); });
    }
    b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); run(group, cfg, b); });
    return b;
  }

  function renderGroupRow(group, content) {
    if (!isScriptEnabled) return;
    content.querySelector('.qf-row')?.remove();
    const row = document.createElement('div');
    row.className = 'qf-row';
    row.style.cssText = 'position:relative;z-index:10;display:flex;flex-wrap:wrap;align-items:center;gap:2px;';
    group.buttons.forEach(c => row.appendChild(makeBtn(group, c)));

    if (group.label === 'Sprinter Pickup') {
      const cfgBtn = document.createElement('button');
      cfgBtn.type = 'button';
      cfgBtn.title = 'Tambah / hapus sprinter';
      cfgBtn.textContent = '+ Atur';
      cfgBtn.style.cssText = 'position:relative;z-index:10;margin:4px 4px 0 0;padding:2px 8px;font-size:12px;cursor:pointer;border:1px dashed #909399;border-radius:3px;background:#f4f6f8;color:#303133;font-weight:600;';
      for (const t of ['mousedown', 'mouseup', 'pointerdown', 'pointerup']) {
        cfgBtn.addEventListener(t, e => { e.preventDefault(); e.stopPropagation(); });
      }
      cfgBtn.addEventListener('click', e => {
        e.preventDefault(); e.stopPropagation();
        openSprinterManager(() => {
          const item = findItem('Sprinter Pickup');
          const targetContent = item?.querySelector('.el-form-item__content') || item;
          if (targetContent) renderGroupRow(CONFIG.find(g => g.label === 'Sprinter Pickup'), targetContent);
        });
      });
      row.appendChild(cfgBtn);
    }

    content.appendChild(row);
    syncGroupButtonsFromDom(group, content.closest('.el-form-item') || content);
    syncModalVisibility();
  }

  function inject() {
    ensureToggleButton();
    if (!isScriptEnabled) { removeAllWaybillInjected(); return; }
    injectActionCloneButton();
    if (hasBlockingModal()) { syncModalVisibility(); return; }
    for (const group of CONFIG) {
      const item = findItem(group.label);
      if (!item) continue;
      const content = item.querySelector('.el-form-item__content') || item;
      if (!content.querySelector('.qf-row')) renderGroupRow(group, content);
      else syncGroupButtonsFromDom(group, item);
    }
    syncModalVisibility();
  }

  const scheduleStateSync = () => {
    if (!isScriptEnabled || isProcessingQueue || actionQueue.length > 0) return;
    setTimeout(syncAllQuickButtonsState, 140);
  };
  document.addEventListener('input', scheduleStateSync, true);
  document.addEventListener('change', scheduleStateSync, true);
  document.addEventListener('click', scheduleStateSync, true);

  window.addEventListener(SHARED_EVENT, e => setScriptEnabled(!!e?.detail?.enabled, false));
  window.addEventListener('storage', e => {
    if (e.key === SHARED_STATE_KEY) setScriptEnabled(e.newValue === '1', false);
  });

  ensureToggleButton();
  removeAllWaybillInjected();
  setInterval(ensureToggleButton, 1500);
})();