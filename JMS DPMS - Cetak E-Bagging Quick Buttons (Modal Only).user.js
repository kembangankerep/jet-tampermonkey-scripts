// ==UserScript==
// @name         JMS DPMS - Cetak E-Bagging Quick Buttons (Modal Only)
// @namespace    local.jms.ebagging.modal
// @version      3.26
// @updateURL    https://raw.githubusercontent.com/kembangankerep/jet-tampermonkey-scripts/main/jms-ebagging-modal.user.js
// @downloadURL  https://raw.githubusercontent.com/kembangankerep/jet-tampermonkey-scripts/main/jms-ebagging-modal.user.js
// @match        https://jms.jntexpress.id/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  const TUJUAN_PRESETS = [
    { label: 'JST', keyword: 'JST777', optionText: 'JST777' },
    { label: 'JAT', keyword: 'JAT777', optionText: 'JAT777' },
    { label: 'JRT', keyword: 'JRT666', optionText: 'JRT666' },
  ];

  const BAG_PRESETS = [
    { label: 'DOC(DP)', optionText: 'DOC(DP)' },
    { label: 'ECO MIX', optionText: 'ECO MIX' },
    { label: 'SLA MIX', optionText: 'SLA MIX' },
    { label: 'DK (DP)', optionText: 'DK (DP)' },
    { label: 'LA',      optionText: 'LA' },
  ];

  const LAYANAN_PRESETS = [
    { label: 'EZ',  optionText: 'EZ | EZ' },
    { label: 'JND', optionText: 'JND | JND' },
    { label: 'DOC', optionText: 'DOC | DOC' },
    { label: 'HBO', optionText: 'HBO | HBO' },
    { label: 'ECO', optionText: 'ECO | ECO' },
  ];

  const DEFAULT_TEMPLATE_CANDIDATES = [
    '76*100模板',
    'Template 76*100',
    'templat 76*100',
    '76*100',
  ];

  const HUMAN_TYPE_DELAY_MS = 10;

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const norm = s => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();

  const setBtnRunningStyle = btn => {
    if (!btn) return;
    btn.dataset.running = '1';
    btn.style.background = '#fff3cd';
    btn.style.borderColor = '#e6a23c';
    btn.style.color = '#604500';
  };

  const resetBtnRunningStyle = btn => {
    if (!btn) return;
    btn.dataset.running = '0';
    btn.style.background = '#ffffff';
    btn.style.borderColor = '#d0d7de';
    btn.style.color = '#1f2328';
  };

  // ====== SLIDER BERSAMA (DEFAULT OFF) ======
  const SHARED_STATE_KEY = 'jms_shared_scripts_on_v1';
  const SHARED_EVENT = 'jms-shared-scripts-toggle';
  let isScriptEnabled = false;
  let isSyncing = false;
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
    if (!document.body || document.hidden) return;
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

  function startObserverIfNeeded() {
    if (!isScriptEnabled || observer || !document.body) return;
    let debounceTimer = null;
    observer = new MutationObserver(() => {
      if (!isScriptEnabled || isBusyPicking || isAutoPickingTemplate || document.hidden) return;
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        syncAll();
      }, 700);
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
    if (broadcast) {
      try {
        localStorage.setItem(SHARED_STATE_KEY, isScriptEnabled ? '1' : '0');
      } catch (_) {}
      window.dispatchEvent(new CustomEvent(SHARED_EVENT, { detail: { enabled: isScriptEnabled } }));
    }
    if (isScriptEnabled) {
      startObserverIfNeeded();
      syncAll();
    } else {
      stopObserver();
      removeAllQuickButtons();
    }
  }

  async function waitUntil(fn, timeout = 1000, step = 15) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      if (fn()) return true;
      await sleep(step);
    }
    return !!fn();
  }

  let isBusyPicking = false;
  let isAutoPickingTemplate = false;
  let wasModalVisible = false;

  function getAccessibleDocuments() {
    const docs = [document];
    const frames = [...document.querySelectorAll('iframe')];
    for (const f of frames) {
      try {
        if (f.contentDocument && f.contentDocument.body) {
          docs.push(f.contentDocument);
        }
      } catch (_) {}
    }
    return docs;
  }

  function removeAllQuickButtons() {
    for (const doc of getAccessibleDocuments()) {
      doc.querySelectorAll(
        '[data-ebagging-tujuan-qbtns="1"], [data-ebagging-bag-qbtns="1"], [data-ebagging-layanan-qbtns="1"]'
      ).forEach(el => el.remove());
    }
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

  function getModalContainer(el) {
    if (!el) return null;
    const dialog = el.closest(
      '[role="dialog"], .el-dialog__wrapper, .el-dialog, .ant-modal-wrap, .ant-modal, [class*="modal-dialog"], [class*="el-drawer"]'
    );
    if (dialog && isVisible(dialog)) return dialog;

    let cur = el.parentElement;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      const win = cur.ownerDocument?.defaultView || window;
      const cs = win.getComputedStyle(cur);
      const z = parseInt(cs.zIndex, 10) || 0;
      if ((cs.position === 'fixed' || cs.position === 'absolute') && z >= 100) {
        const r = cur.getBoundingClientRect();
        if (r.width >= 300 && r.height >= 200) return cur;
      }
      cur = cur.parentElement;
    }
    return null;
  }

  function scrollModalToTop(el) {
    const modal = getModalContainer(el);
    if (!modal) return;
    if (modal.scrollTop > 0) modal.scrollTop = 0;
    const body = modal.querySelector('.el-dialog__body, .ant-modal-body, [class*="modal-body"]');
    if (body && body.scrollTop > 0) body.scrollTop = 0;
  }

  function triggerFullClick(el) {
    if (!el) return;
    const win = el.ownerDocument?.defaultView || window;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const mouseInit = {
      bubbles: true,
      cancelable: true,
      view: win,
      clientX: cx,
      clientY: cy,
      button: 0,
      buttons: 1,
    };

    try {
      el.dispatchEvent(
        new win.PointerEvent('pointerdown', {
          ...mouseInit,
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
        })
      );
    } catch (_) {}

    el.dispatchEvent(new MouseEvent('mousedown', mouseInit));

    try {
      el.dispatchEvent(
        new win.PointerEvent('pointerup', {
          ...mouseInit,
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
        })
      );
    } catch (_) {}

    el.dispatchEvent(new MouseEvent('mouseup', mouseInit));
    el.dispatchEvent(new MouseEvent('click', mouseInit));
    if (typeof el.click === 'function') el.click();
  }

  function singleClick(el) {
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
    for (const type of ['mousedown', 'mouseup', 'click']) {
      el.dispatchEvent(new MouseEvent(type, init));
    }
    if (typeof el.click === 'function') el.click();
  }

  function setInputRaw(input, value) {
    if (!input) return;
    const win = input.ownerDocument?.defaultView || window;
    const proto =
      input.tagName === 'TEXTAREA'
        ? win.HTMLTextAreaElement.prototype
        : win.HTMLInputElement.prototype;
    const desc =
      Object.getOwnPropertyDescriptor(input, 'value') ||
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value') ||
      Object.getOwnPropertyDescriptor(proto, 'value');

    if (desc && desc.set) {
      desc.set.call(input, value);
    } else {
      input.value = value;
    }
  }

  async function typeFastHumanLike(input, text, delayMs = HUMAN_TYPE_DELAY_MS) {
    const win = input.ownerDocument?.defaultView || window;
    input.focus();

    setInputRaw(input, '');
    input.dispatchEvent(new win.Event('input', { bubbles: true }));

    let acc = '';
    for (const ch of text) {
      const code = ch.toUpperCase().charCodeAt(0);
      const isDigit = /[0-9]/.test(ch);
      const keyEvtInit = {
        key: ch,
        code: isDigit ? `Digit${ch}` : /[a-zA-Z]/.test(ch) ? `Key${ch.toUpperCase()}` : ch,
        keyCode: code,
        which: code,
        bubbles: true,
        cancelable: true,
        view: win,
      };

      input.dispatchEvent(new KeyboardEvent('keydown', keyEvtInit));
      acc += ch;
      setInputRaw(input, acc);

      try {
        input.dispatchEvent(
          new win.InputEvent('input', {
            data: ch,
            inputType: 'insertText',
            bubbles: true,
            cancelable: true,
          })
        );
      } catch (_) {
        input.dispatchEvent(new win.Event('input', { bubbles: true }));
      }

      input.dispatchEvent(new KeyboardEvent('keyup', keyEvtInit));
      if (delayMs > 0) await sleep(delayMs);
    }

    input.dispatchEvent(new win.Event('change', { bubbles: true }));
  }

  function findInputByLabelInDoc(doc, targetLabel, qbtnAttr) {
    const wantLabel = norm(targetLabel);

    const modalInputs = [...doc.querySelectorAll('input')].filter(inp => {
      if (!isVisible(inp) || inp.disabled) return false;
      if (qbtnAttr && inp.closest(`[${qbtnAttr}="1"]`)) return false;
      if (!getModalContainer(inp)) return false;

      const formItem = inp.closest('.el-form-item, .ant-form-item, [class*="form-item"]');
      if (formItem) {
        const lbl = formItem.querySelector('label, .el-form-item__label, .ant-form-item-label');
        if (lbl) {
          const cleanLbl = norm(lbl.textContent).replace(/^\*\s*/, '').replace(/:$/, '').trim();
          return cleanLbl === wantLabel;
        }
        return norm(formItem.textContent).includes(wantLabel);
      }

      const container = inp.closest('.el-row, .ant-row, div') || inp.parentElement;
      return norm(container?.textContent || '').includes(wantLabel);
    });

    if (modalInputs[0]) return modalInputs[0];

    const labels = [...doc.querySelectorAll('div, span, label, p')].filter(el => {
      if (!isVisible(el) || el.children.length > 0) return false;
      if (!getModalContainer(el)) return false;
      const t = norm(el.textContent).replace(/^\*\s*/, '').replace(/:$/, '').trim();
      return t === wantLabel;
    });

    for (const lbl of labels) {
      const modal = getModalContainer(lbl);
      const lblRect = lbl.getBoundingClientRect();
      let cur = lbl.parentElement;
      for (let i = 0; i < 6 && cur && cur !== modal?.parentElement; i++) {
        const inp = [...cur.querySelectorAll('input')].find(x => {
          if (!isVisible(x) || x.disabled || (qbtnAttr && x.closest(`[${qbtnAttr}="1"]`))) return false;
          if (!getModalContainer(x)) return false;
          const r = x.getBoundingClientRect();
          return r.top >= lblRect.top - 10 && r.bottom <= lblRect.bottom + 140;
        });
        if (inp) return inp;
        cur = cur.parentElement;
      }
    }

    return null;
  }

  function findTargetsFor(targetLabel, qbtnAttr) {
    const targets = [];
    for (const doc of getAccessibleDocuments()) {
      const inp = findInputByLabelInDoc(doc, targetLabel, qbtnAttr);
      if (inp) targets.push({ doc, input: inp });
    }
    return targets;
  }

  function isTemplateMatch(text, candidate) {
    const t = norm(text);
    const c = norm(candidate);
    if (!t || !c) return false;
    if (t === c) return true;
    if (c === '76*100') {
      return t.includes('76*100') || t.includes('76x100');
    }
    return t.includes(c);
  }

  function findTemplateDropdownItem(candidate) {
    for (const doc of getAccessibleDocuments()) {
      const items = [...doc.querySelectorAll('li.el-select-dropdown__item, li, [role="option"]')].filter(isVisible);
      const hit = items.find(li => isTemplateMatch(li.textContent, candidate));
      if (hit) return hit;
    }
    return null;
  }

  function findElSelectItem(targetOption) {
    const want = norm(targetOption);
    const prefix = norm(targetOption.split('|')[0]);
    for (const doc of getAccessibleDocuments()) {
      const items = [...doc.querySelectorAll('li.el-select-dropdown__item')].filter(isVisible);
      const exact = items.find(li => norm(li.textContent) === want);
      if (exact) return exact;
      const byPrefix = items.find(li => {
        const t = norm(li.textContent);
        return t.startsWith(prefix + ' ') || t === prefix || t.includes(want);
      });
      if (byPrefix) return byPrefix;
    }
    return null;
  }

  function findTujuanOptionElement(input, targetTerms, qbtnAttr) {
    const terms = targetTerms.map(norm).filter(Boolean);
    if (!terms.length) return null;

    const popupSelectors =
      'ul.network-select li:not(.network-select-empty), .network-select li:not(.network-select-empty), ' +
      '.el-select-dropdown__item, .el-tree-node__content, [role="option"], li';

    const scopes = [
      input.closest('.custom-tree-select, .select-content, .el-form-item__content'),
      ...getAccessibleDocuments(),
    ].filter(Boolean);

    const matchItem = (el, exactOnly) => {
      if (!el || !el.isConnected || (qbtnAttr && el.closest(`[${qbtnAttr}="1"]`))) return false;
      const isNetworkItem = el.matches('ul.network-select li, .network-select li');
      if (!isNetworkItem && el.offsetParent === null) return false;

      const title = norm(el.getAttribute('title') || '');
      const txt = norm(el.textContent);
      if (!title && !txt) return false;

      return terms.some(t =>
        exactOnly ? (title === t || txt === t) : (title.includes(t) || txt.includes(t))
      );
    };

    for (const scope of scopes) {
      const items = [...scope.querySelectorAll(popupSelectors)];
      const exact = items.find(el => matchItem(el, true));
      if (exact) return exact;
    }

    for (const scope of scopes) {
      const items = [...scope.querySelectorAll(popupSelectors)];
      const partial = items.find(el => matchItem(el, false));
      if (partial) return partial;
    }

    return null;
  }

  function forceOpenNetworkSelect(input) {
    const root = input.closest('.custom-tree-select, .select-content, .el-form-item__content') || document;
    const ul = root.querySelector('ul.network-select, .network-select');
    if (ul) {
      ul.style.display = 'block';
      ul.style.visibility = 'visible';
      ul.style.opacity = '1';
      ul.style.zIndex = '99999';
    }
    return ul;
  }

  function hideNetworkSelect(ul) {
    if (!ul) return;
    ul.style.display = 'none';
  }

  async function pickTujuanOption(input, preset, qbtnAttr, maxTries = 36, stepMs = 30) {
    const terms = [preset.optionText, preset.keyword, preset.label];
    const win = input.ownerDocument?.defaultView || window;

    for (let i = 0; i < maxTries; i++) {
      const targetEl = findTujuanOptionElement(input, terms, qbtnAttr);
      if (targetEl) {
        const ul = targetEl.closest('ul.network-select, .network-select');
        forceOpenNetworkSelect(input);

        const clickTarget = targetEl.querySelector('.label-wrapper') || targetEl;
        triggerFullClick(clickTarget);

        const vm = ul?.__vue__ || targetEl.__vue__ || targetEl.parentElement?.__vue__;
        if (vm && typeof vm.handleSelect === 'function') {
          try { vm.handleSelect(targetEl); } catch (_) {}
        }

        await sleep(30);
        hideNetworkSelect(ul);

        if (norm(input.value).includes(norm(preset.keyword)) || targetEl.getAttribute('title')) {
          input.dispatchEvent(new win.Event('change', { bubbles: true }));
          input.dispatchEvent(new win.Event('blur', { bubbles: true }));
          return true;
        }

        input.focus();
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true, view: win }));
        await sleep(20);
        return true;
      }
      await sleep(stepMs);
    }
    return false;
  }

  function selectViaVue(selectEl, optionText) {
    const vm = selectEl && selectEl.__vue__;
    if (!vm || !Array.isArray(vm.options) || typeof vm.handleOptionSelect !== 'function') return false;
    const want = norm(optionText);
    const prefix = norm(optionText.split('|')[0]);
    const opt =
      vm.options.find(o => !o.disabled && norm(o.currentLabel ?? o.label) === want) ||
      vm.options.find(o => {
        if (o.disabled) return false;
        const lbl = norm(o.currentLabel ?? o.label);
        return lbl.startsWith(prefix + ' ') || lbl === prefix || lbl.includes(want);
      });
    if (!opt) return false;
    vm.handleOptionSelect(opt, true);
    return true;
  }

  function selectTemplateViaVue(selectEl, candidates) {
    const vm = selectEl && selectEl.__vue__;
    if (!vm || !Array.isArray(vm.options) || typeof vm.handleOptionSelect !== 'function') return false;
    for (const cand of candidates) {
      const opt = vm.options.find(o => !o.disabled && isTemplateMatch(o.currentLabel ?? o.label, cand));
      if (opt) {
        vm.handleOptionSelect(opt, true);
        return true;
      }
    }
    return false;
  }

  async function applyTujuan(preset, input, btn) {
    if (!isScriptEnabled || !input || !input.isConnected || isBusyPicking) return;
    isBusyPicking = true;
    const origText = btn.textContent;
    setBtnRunningStyle(btn);
    try {
      const triggerEl = input.closest('.select-content, .custom-tree-select') || input;
      singleClick(triggerEl);
      await sleep(15);

      await typeFastHumanLike(input, preset.keyword, HUMAN_TYPE_DELAY_MS);
      await sleep(60);
      forceOpenNetworkSelect(input);

      const picked = await pickTujuanOption(input, preset, 'data-ebagging-tujuan-qbtns', 36, 30);
      btn.textContent = picked ? '✓' : '!';
    } finally {
      resetBtnRunningStyle(btn);
      isBusyPicking = false;
      setTimeout(() => {
        if (btn && btn.isConnected) btn.textContent = origText;
      }, 450);
    }
  }

  async function selectViaDom(selectEl, input, optionText) {
    const want = norm(optionText);
    const prefix = norm(optionText.split('|')[0]);
    const done = () => {
      const val = norm(input.value);
      return val === want || val.startsWith(prefix + ' ') || val === prefix || val.includes(want);
    };

    if (!findElSelectItem(optionText)) {
      input.focus();
      await sleep(60);
      if (!findElSelectItem(optionText)) {
        singleClick(selectEl?.querySelector('.el-input') || input);
        await sleep(60);
      }
    }

    for (let i = 0; i < 30 && !done(); i++) {
      const li = findElSelectItem(optionText);
      if (li) {
        li.scrollIntoView({ block: 'nearest' });
        singleClick(li);
        if (await waitUntil(done, 350)) return true;
      }
      await sleep(25);
    }
    return done();
  }

  async function selectTemplateViaDom(selectEl, input, candidates) {
    const isDone = () => candidates.some(c => isTemplateMatch(input.value, c));
    const findAnyCandidate = () => {
      for (const c of candidates) {
        const el = findTemplateDropdownItem(c);
        if (el) return el;
      }
      return null;
    };

    if (!findAnyCandidate()) {
      input.focus();
      await sleep(60);
      if (!findAnyCandidate()) {
        singleClick(selectEl?.querySelector('.el-input') || input);
        await sleep(60);
      }
    }

    for (let i = 0; i < 30 && !isDone(); i++) {
      const li = findAnyCandidate();
      if (li) {
        li.scrollIntoView({ block: 'nearest' });
        singleClick(li);
        if (await waitUntil(isDone, 350)) return true;
      }
      await sleep(25);
    }
    return isDone();
  }

  async function selectViaKeyboard(input, optionText) {
    const win = input.ownerDocument?.defaultView || window;
    const want = norm(optionText);
    const prefix = norm(optionText.split('|')[0]);
    const isMatch = txt => {
      const t = norm(txt);
      return t === want || t.startsWith(prefix + ' ') || t === prefix || t.includes(want);
    };
    const key = (k, c) =>
      input.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: k, code: k, keyCode: c, which: c,
          bubbles: true, cancelable: true, view: win,
        })
      );

    input.focus();
    for (let step = 0; step < 30; step++) {
      key('ArrowDown', 40);
      await sleep(20);
      const hovered = [...document.querySelectorAll('li.el-select-dropdown__item.hover')].find(isVisible);
      if (hovered && isMatch(hovered.textContent)) {
        key('Enter', 13);
        break;
      }
    }
    return waitUntil(() => isMatch(input.value), 500);
  }

  async function applyBagDropdown(preset, input, btn) {
    if (!isScriptEnabled || !input || !input.isConnected || isBusyPicking) return;
    isBusyPicking = true;
    const origText = btn.textContent;
    setBtnRunningStyle(btn);
    let picked = false;
    try {
      const want = norm(preset.optionText);
      const done = () => norm(input.value) === want;
      const selectEl = input.closest('.el-select');

      if (selectViaVue(selectEl, preset.optionText)) {
        picked = await waitUntil(done, 600);
      }
      if (!picked) {
        picked = await selectViaDom(selectEl, input, preset.optionText);
      }
      if (!picked) {
        picked = await selectViaKeyboard(input, preset.optionText);
      }

      btn.textContent = picked ? '✓' : '!';
    } finally {
      resetBtnRunningStyle(btn);
      isBusyPicking = false;
      setTimeout(() => {
        if (btn && btn.isConnected) btn.textContent = origText;
      }, 450);
    }
  }

  async function applyLayanan(preset, input, btn) {
    if (!isScriptEnabled || !input || !input.isConnected || isBusyPicking) return;
    isBusyPicking = true;
    const origText = btn.textContent;
    setBtnRunningStyle(btn);
    let picked = false;
    try {
      const want = norm(preset.optionText);
      const prefix = norm(preset.optionText.split('|')[0]);
      const done = () => {
        const val = norm(input.value);
        return val === want || val.startsWith(prefix + ' ') || val === prefix;
      };
      const selectEl = input.closest('.el-select');

      if (selectViaVue(selectEl, preset.optionText)) {
        picked = await waitUntil(done, 600);
      }
      if (!picked) {
        picked = await selectViaDom(selectEl, input, preset.optionText);
      }
      if (!picked) {
        picked = await selectViaKeyboard(input, preset.optionText);
      }

      btn.textContent = picked ? '✓' : '!';
    } finally {
      resetBtnRunningStyle(btn);
      isBusyPicking = false;
      setTimeout(() => {
        if (btn && btn.isConnected) btn.textContent = origText;
      }, 450);
    }
  }

  async function syncDefaultTemplate() {
    if (!isScriptEnabled || isBusyPicking || isAutoPickingTemplate) return;
    const targets = findTargetsFor('jenis template', null);
    if (!targets.length) {
      wasModalVisible = false;
      return;
    }

    const justReopened = !wasModalVisible;
    wasModalVisible = true;

    const isMatched = input => DEFAULT_TEMPLATE_CANDIDATES.some(c => isTemplateMatch(input.value, c));

    for (const { input } of targets) {
      if (justReopened) {
        scrollModalToTop(input);
      }

      if (!justReopened && isMatched(input)) {
        continue;
      }

      isAutoPickingTemplate = true;
      try {
        const selectEl = input.closest('.el-select');
        let picked = false;
        if (selectTemplateViaVue(selectEl, DEFAULT_TEMPLATE_CANDIDATES)) {
          picked = await waitUntil(() => isMatched(input), 500);
        }
        if (!picked) {
          picked = await selectTemplateViaDom(selectEl, input, DEFAULT_TEMPLATE_CANDIDATES);
        }
        if (!picked) {
          for (const cand of DEFAULT_TEMPLATE_CANDIDATES) {
            picked = await selectViaKeyboard(input, cand);
            if (picked) break;
          }
        }
        await sleep(30);
        scrollModalToTop(input);
      } finally {
        isAutoPickingTemplate = false;
      }
    }
  }

  function injectForTarget(doc, input, presets, qbtnAttr, onClickPreset, belowHost = false, keepNativeLayout = false) {
    if (!isScriptEnabled || !getModalContainer(input)) return;

    const host =
      input.closest('.el-select, .el-autocomplete, .ant-select, .el-input, .ant-input-affix-wrapper, .el-input-group') ||
      input.parentElement;

    if (!host || !host.parentElement) return;
    if (host.parentElement.querySelector(`[${qbtnAttr}="1"]`)) return;

    const wrap = doc.createElement('div');
    wrap.setAttribute(qbtnAttr, '1');
    wrap.style.cssText = belowHost
      ? 'display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin-top:5px;'
      : 'display:inline-flex;flex-wrap:wrap;align-items:center;gap:4px;margin-left:6px;flex-shrink:0;vertical-align:middle;';

    presets.forEach(preset => {
      const boxBtn = doc.createElement('button');
      boxBtn.type = 'button';
      boxBtn.textContent = preset.label;
      boxBtn.title = `Pilih ${preset.optionText}`;
      boxBtn.style.cssText =
        'height:24px;padding:0 7px;font-size:10.5px;font-weight:700;' +
        'line-height:1;white-space:nowrap;cursor:pointer;border:1px solid #d0d7de;border-radius:4px;' +
        'background:#ffffff;color:#1f2328;box-shadow:0 1px 2px rgba(0,0,0,0.06);';

      boxBtn.addEventListener('mouseenter', () => {
        if (boxBtn.dataset.running !== '1') {
          boxBtn.style.background = '#fff5f5';
          boxBtn.style.borderColor = '#e57373';
          boxBtn.style.color = '#b91c1c';
        }
      });
      boxBtn.addEventListener('mouseleave', () => {
        if (boxBtn.dataset.running !== '1') {
          boxBtn.style.background = '#ffffff';
          boxBtn.style.borderColor = '#d0d7de';
          boxBtn.style.color = '#1f2328';
        }
      });

      boxBtn.addEventListener('click', async e => {
        e.preventDefault();
        e.stopPropagation();
        await onClickPreset(preset, input, boxBtn);
      });

      wrap.appendChild(boxBtn);
    });

    if (belowHost) {
      host.style.width = '100%';
      host.insertAdjacentElement('afterend', wrap);
      return;
    }

    if (!keepNativeLayout) {
      const parent = host.parentElement;
      parent.style.display = 'flex';
      parent.style.alignItems = 'center';
      parent.style.flexWrap = 'nowrap';
      parent.style.gap = '4px';

      host.style.flex = '1 1 auto';
      host.style.minWidth = '0';
      host.style.width = 'auto';
    }

    host.insertAdjacentElement('afterend', wrap);
  }

  function syncGroup(targetLabel, presets, qbtnAttr, onClickPreset, belowHost = false, keepNativeLayout = false) {
    if (!isScriptEnabled || isBusyPicking) return;
    const targets = findTargetsFor(targetLabel, qbtnAttr);
    if (!targets.length) {
      for (const doc of getAccessibleDocuments()) {
        doc.querySelectorAll(`[${qbtnAttr}="1"]`).forEach(el => el.remove());
      }
      return;
    }

    for (const { doc, input } of targets) {
      injectForTarget(doc, input, presets, qbtnAttr, onClickPreset, belowHost, keepNativeLayout);
    }
  }

  async function syncAll() {
    ensureToggleButton();
    if (!isScriptEnabled || isSyncing || document.hidden) return;
    isSyncing = true;
    try {
      syncGroup('tujuan', TUJUAN_PRESETS, 'data-ebagging-tujuan-qbtns', applyTujuan, false, true);
      syncGroup('jenis bag', BAG_PRESETS, 'data-ebagging-bag-qbtns', applyBagDropdown, true, false);
      syncGroup('jenis layanan', LAYANAN_PRESETS, 'data-ebagging-layanan-qbtns', applyLayanan, true, false);
      await syncDefaultTemplate();
    } finally {
      isSyncing = false;
    }
  }

  window.addEventListener(SHARED_EVENT, e => {
    setScriptEnabled(!!e?.detail?.enabled, false);
  });

  window.addEventListener('storage', e => {
    if (e.key === SHARED_STATE_KEY) {
      setScriptEnabled(e.newValue === '1', false);
    }
  });

  ensureToggleButton();
  removeAllQuickButtons();
  setInterval(ensureToggleButton, 1500);
})();