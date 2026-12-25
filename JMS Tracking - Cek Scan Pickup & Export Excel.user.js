// ==UserScript==
// @name         JMS Tracking - Cek Scan Pickup & Export Excel
// @namespace    local.jms.tracking.pickup.checker
// @version      1.24
// @updateURL    https://raw.githubusercontent.com/kembangankerep/jet-tampermonkey-scripts/main/jms-tracking-cek-scan-pickup.user.js
// @downloadURL  https://raw.githubusercontent.com/kembangankerep/jet-tampermonkey-scripts/main/jms-tracking-cek-scan-pickup.user.js
// @description  Klik item .yl-input-multiple__box satu per satu, tunggu detail Alur Scan benar-benar ter-update sebelum baca Scan Pickup, lalu export ke .xlsx dengan AutoFilter aktif.
// @match        https://jms.jntexpress.id/app/operatingPlatformIndex/trackingExpress*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const norm = s => (s || '').replace(/\s+/g, ' ').trim();
  const normLow = s => norm(s).toLowerCase();

  const AWB_REGEX = /\b(JX|JY|JD|JT)[A-Z0-9]{8,16}\b/i;

  let isRunning = false;
  let shouldStop = false;
  let results = [];

  function isLoginPage() {
    return (
      window.location.pathname.includes('/login') ||
      Boolean(document.querySelector('input[placeholder*="Personil"], input[placeholder*="Password"]'))
    );
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function isIgnoredOverlay(el) {
    if (!el) return true;
    if (el.closest('#jms-pickup-checker-panel')) return true;
    const cs = getComputedStyle(el);
    if (cs.pointerEvents === 'none') return true;
    return false;
  }

  function getElementFullText(el) {
    if (!el) return '';
    const titleAttr = el.getAttribute && el.getAttribute('title');
    const titledChild = el.querySelector && el.querySelector('[title]');
    const childTitle = titledChild ? titledChild.getAttribute('title') : '';
    return norm([el.innerText || el.textContent || '', titleAttr || '', childTitle || ''].join(' '));
  }

  function getRightHeaderAwb() {
    const nodes = [...document.querySelectorAll('div, span, p, td, li, label')].filter(el => {
      if (!isVisible(el) || el.closest('#jms-pickup-checker-panel')) return false;
      const r = el.getBoundingClientRect();
      if (r.left < window.innerWidth * 0.30 || r.top > window.innerHeight * 0.45) return false;
      const t = norm(el.textContent);
      return t.includes('No AWB') && AWB_REGEX.test(t) && t.length <= 80;
    });
    if (!nodes.length) return '';
    const best = nodes.sort((a, b) => a.textContent.length - b.textContent.length)[0];
    const m = norm(best.textContent).match(AWB_REGEX);
    return m ? m[0].toUpperCase() : '';
  }

  function getRightDetailSnapshot() {
    const rows = [...document.querySelectorAll('tbody tr, table tr')].filter(tr => {
      if (!isVisible(tr) || isIgnoredOverlay(tr)) return false;
      const r = tr.getBoundingClientRect();
      return r.left >= window.innerWidth * 0.35 && r.height >= 16;
    });
    if (rows.length > 0) {
      return rows.map(tr => getElementFullText(tr)).join(' || ');
    }

    const rightHints = [...document.querySelectorAll('div, span, td, li')].filter(el => {
      if (!isVisible(el) || isIgnoredOverlay(el)) return false;
      const r = el.getBoundingClientRect();
      if (r.left < window.innerWidth * 0.35 || r.height > 180) return false;
      const t = normLow(getElementFullText(el));
      return (
        t.includes('scan pickup') ||
        t.includes('pick up') ||
        t.includes('discan oleh') ||
        t.includes('informasi retur') ||
        t.includes('belum ada riwayat')
      );
    });
    return rightHints.map(el => getElementFullText(el)).join(' || ');
  }

  function triggerClickAt(el, clientX, clientY) {
    if (isLoginPage() || !el || !isVisible(el) || el.closest('#jms-pickup-checker-panel')) return;
    const base = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX,
      clientY,
      button: 0,
      buttons: 1,
    };

    try {
      el.dispatchEvent(new PointerEvent('pointerdown', { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
      el.dispatchEvent(new MouseEvent('mousedown', base));
      el.dispatchEvent(new PointerEvent('pointerup', { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
      el.dispatchEvent(new MouseEvent('mouseup', base));
      el.dispatchEvent(new MouseEvent('click', base));
      if (typeof el.click === 'function') el.click();
    } catch (_) {}
  }

  function clickLeftAwb(item) {
    if (isLoginPage()) return;
    const box = item.boxEl || item.textEl;
    if (!box || !isVisible(box)) return;
    const r = box.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const x = Math.max(2, Math.min(window.innerWidth - 2, r.left + Math.min(45, r.width * 0.3)));
    const y = Math.max(2, Math.min(window.innerHeight - 2, r.top + r.height / 2));

    triggerClickAt(box, x, y);
    if (item.textEl && item.textEl !== box) {
      triggerClickAt(item.textEl, x, y);
    }
  }

  function getLeftScrollContainer(el) {
    let cur = el ? el.parentElement : null;
    while (cur && cur !== document.body) {
      const cs = getComputedStyle(cur);
      const canScrollY =
        (cs.overflowY === 'auto' || cs.overflowY === 'scroll') &&
        cur.scrollHeight > cur.clientHeight + 10;
      if (canScrollY) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  function findAwbItems() {
    if (isLoginPage()) return [];
    const boxes = [...document.querySelectorAll('.yl-input-multiple__box')].filter(el => {
      if (!isVisible(el) || el.closest('#jms-pickup-checker-panel')) return false;
      const r = el.getBoundingClientRect();
      return r.left >= window.innerWidth * 0.12 && r.left < window.innerWidth * 0.42 && r.top > 120;
    });

    const items = [];
    const seen = new Set();

    for (const box of boxes) {
      const spanText = box.querySelector('span[id^="inputRef"] span') || box.querySelector('span[id^="inputRef"]') || box;
      const rawAwb = norm(spanText.textContent).toUpperCase();
      const m = rawAwb.match(AWB_REGEX);
      if (!m) continue;
      const awb = m[0].toUpperCase();
      if (seen.has(awb)) continue;
      seen.add(awb);
      items.push({ awb, boxEl: box, textEl: spanText });
    }

    return items;
  }

  async function scrollItemIntoView(item) {
    if (isLoginPage()) return;
    const targetEl = item.boxEl || item.textEl;
    const scrollBox = getLeftScrollContainer(targetEl);
    if (scrollBox) {
      const itemRect = targetEl.getBoundingClientRect();
      const boxRect = scrollBox.getBoundingClientRect();
      scrollBox.scrollTop += itemRect.top - boxRect.top - 50;
      await sleep(180);
    } else {
      try {
        targetEl.scrollIntoView({ behavior: 'instant', block: 'nearest' });
      } catch (_) {
        targetEl.scrollIntoView(false);
      }
      await sleep(160);
    }
  }

  async function waitForRightReady(item, prevSnapshot, maxWaitMs = 5000) {
    const expectedAwb = item.awb;
    const t0 = Date.now();
    let retried = false;
    let lastSnap = '';
    let lastChangeAt = t0;

    while (Date.now() - t0 < maxWaitMs) {
      if (isLoginPage() || shouldStop) {
        return { ready: false, reason: 'Halaman login / dihentikan' };
      }

      const headerMatch = getRightHeaderAwb() === expectedAwb;
      const curSnap = getRightDetailSnapshot();

      if (curSnap !== lastSnap) {
        lastSnap = curSnap;
        lastChangeAt = Date.now();
      }

      if (headerMatch && curSnap) {
        const snapLow = normLow(curSnap);
        const hasPickupNow =
          snapLow.includes('scan pickup') ||
          snapLow.includes('pick up') ||
          /\bpickup\b/i.test(snapLow);

        if (hasPickupNow) {
          await sleep(450);
          return { ready: true, reason: 'ok' };
        }

        const changedFromPrev = curSnap !== prevSnapshot;
        const settledFor500ms = Date.now() - lastChangeAt >= 500 && Date.now() - t0 >= 900;
        if (changedFromPrev && settledFor500ms) {
          await sleep(250);
          return { ready: true, reason: 'ok' };
        }
      }

      if (!retried && Date.now() - t0 >= 1400) {
        retried = true;
        clickLeftAwb(item);
      }

      await sleep(120);
    }

    if (getRightHeaderAwb() === expectedAwb) {
      await sleep(400);
      return { ready: true, reason: 'header_only' };
    }

    return {
      ready: false,
      reason: `Header kanan masih ${getRightHeaderAwb() || '-'}`,
    };
  }

  function cleanPersonName(raw) {
    let val = norm(raw);
    val = val
      .replace(/ID User\s*:\s*\S+/gi, '')
      .replace(/Nomor kontak karyawan\s*:\s*\S+/gi, '')
      .replace(/\bLS\d+\b/gi, '')
      .replace(/\b202\d-\d{2}-\d{2}\b/g, '')
      .replace(/[【\[]+/g, '')
      .replace(/[】\]]+/g, '')
      .replace(/[，,。]+$/g, '');
    return norm(val);
  }

  function extractBracketValue(text, prefixPattern) {
    const bracketMatch = text.match(new RegExp(`${prefixPattern}\\s*[【\\[]\\s*([^】\\]]+?)\\s*(?:[】\\]]|$)`, 'i'));
    if (bracketMatch && bracketMatch[1]) {
      const cleaned = cleanPersonName(bracketMatch[1]);
      if (cleaned) return cleaned;
    }

    const mdpMatch = text.match(
      new RegExp(
        `${prefixPattern}\\s*(?:oleh\\s*)?[^A-Za-z0-9]*(MDP\\s*-\\s*[A-Za-z0-9 ._-]+?)(?:\\s*[】\\]]|\\s*(?:GOT|No\\.|Paket|Discan|dari)|$)`,
        'i'
      )
    );
    if (mdpMatch && mdpMatch[1]) {
      const cleaned = cleanPersonName(mdpMatch[1]);
      if (cleaned) return cleaned;
    }

    return '';
  }

  function extractPickupFrom(rawText) {
    const text = norm(rawText);
    return (
      extractBracketValue(text, 'dari') ||
      extractBracketValue(text, 'discan\\s*oleh') ||
      '-'
    );
  }

  function extractPickupBy(rawText) {
    const text = norm(rawText);
    return (
      extractBracketValue(text, 'discan\\s*oleh') ||
      extractBracketValue(text, 'dari') ||
      '-'
    );
  }

  function checkCurrentDetailHasPickup() {
    const tableRows = [...document.querySelectorAll('tbody tr, table tr')].filter(tr => {
      if (!isVisible(tr) || isIgnoredOverlay(tr)) return false;
      const r = tr.getBoundingClientRect();
      return r.left >= window.innerWidth * 0.35;
    });

    for (const tr of tableRows) {
      const fullRowText = getElementFullText(tr);
      const t = normLow(fullRowText);
      if (t.includes('scan pickup') || t.includes('pick up') || /\bpickup\b/i.test(t) || /\bpu\b/i.test(t)) {
        const cleanDetail = fullRowText.slice(0, 240);
        return {
          hasPickup: true,
          pickupFrom: extractPickupFrom(cleanDetail),
          pickupBy: extractPickupBy(cleanDetail),
          detail: cleanDetail,
        };
      }
    }

    const rightNodes = [...document.querySelectorAll('tr, li, td, div, span')].filter(el => {
      if (!isVisible(el) || isIgnoredOverlay(el)) return false;
      const r = el.getBoundingClientRect();
      if (r.left < window.innerWidth * 0.35 || r.height > 160) return false;
      const txt = normLow(getElementFullText(el));
      return txt.length > 0 && txt.length <= 260;
    });

    for (const node of rightNodes) {
      const fullNodeText = getElementFullText(node);
      const t = normLow(fullNodeText);
      const hasPickWord =
        t.includes('scan pickup') ||
        t.includes('pick up') ||
        /\bpickup\b/i.test(t) ||
        /\bpu\b/i.test(t);

      if (hasPickWord && !t.includes('alur scan') && !t.includes('scan aktual')) {
        const cleanDetail = fullNodeText.slice(0, 240);
        return {
          hasPickup: true,
          pickupFrom: extractPickupFrom(cleanDetail),
          pickupBy: extractPickupBy(cleanDetail),
          detail: cleanDetail,
        };
      }
    }

    return {
      hasPickup: false,
      pickupFrom: '-',
      pickupBy: '-',
      detail: 'Belum ada riwayat Pickup',
    };
  }

  function escapeHtml(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function escapeXml(val) {
    return String(val ?? '')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  const CRC_TABLE = (() => {
    const tbl = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      tbl[i] = c >>> 0;
    }
    return tbl;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function buildZipBlob(files) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const file of files) {
      const nameBytes = encoder.encode(file.name);
      const dataBytes = encoder.encode(file.content);
      const checksum = crc32(dataBytes);

      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0x0021, true);
      lv.setUint32(14, checksum, true);
      lv.setUint32(18, dataBytes.length, true);
      lv.setUint32(22, dataBytes.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      localHeader.set(nameBytes, 30);

      localParts.push(localHeader, dataBytes);

      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(centralHeader.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0x0021, true);
      cv.setUint32(16, checksum, true);
      cv.setUint32(20, dataBytes.length, true);
      cv.setUint32(24, dataBytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      centralHeader.set(nameBytes, 46);

      centralParts.push(centralHeader);
      offset += localHeader.length + dataBytes.length;
    }

    const centralSize = centralParts.reduce((sum, arr) => sum + arr.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, eocd], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
  }

  function colName(indexZeroBased) {
    let n = indexZeroBased + 1;
    let s = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function buildXlsxBlob(headers, rows) {
    const allRows = [headers, ...rows];
    const sheetRowsXml = allRows
      .map((row, rIdx) => {
        const rowNum = rIdx + 1;
        const isHeader = rIdx === 0;
        const cellsXml = row
          .map((val, cIdx) => {
            const ref = `${colName(cIdx)}${rowNum}`;
            const numVal = !isHeader && cIdx === 0 && typeof val === 'number' ? val : null;
            if (numVal !== null) {
              return `<c r="${ref}" s="0"><v>${numVal}</v></c>`;
            }
            const styleId = isHeader ? 1 : cIdx === 2 ? 2 : 0;
            return `<c r="${ref}" s="${styleId}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(val)}</t></is></c>`;
          })
          .join('');
        return `<row r="${rowNum}" ht="${isHeader ? 24 : 20}" customHeight="1">${cellsXml}</row>`;
      })
      .join('');

    const sheetName = 'Hasil Scan Pickup';
    const safeSheetName = sheetName.replace(/'/g, "''");
    const lastCol = colName(headers.length - 1);
    const lastRow = Math.max(2, allRows.length);
    const filterRange = `A1:${lastCol}${lastRow}`;

    const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <dimension ref="${filterRange}"/>
  <sheetViews>
    <sheetView workbookViewId="0"/>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="20"/>
  <cols>
    <col min="1" max="1" width="7" customWidth="1"/>
    <col min="2" max="2" width="20" customWidth="1"/>
    <col min="3" max="3" width="20" customWidth="1"/>
    <col min="4" max="4" width="26" customWidth="1"/>
    <col min="5" max="5" width="26" customWidth="1"/>
    <col min="6" max="6" width="55" customWidth="1"/>
    <col min="7" max="7" width="15" customWidth="1"/>
  </cols>
  <sheetData>${sheetRowsXml}</sheetData>
  <autoFilter ref="${filterRange}"/>
</worksheet>`;

    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1F2937"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellXfs count="3">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyBorder="1"/>
  </cellXfs>
</styleSheet>`;

    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${escapeXml(sheetName)}" sheetId="1" r:id="rId1"/>
  </sheets>
  <definedNames>
    <definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${escapeXml(safeSheetName)}'!$A$1:$${lastCol}$${lastRow}</definedName>
  </definedNames>
</workbook>`.replace('$${lastCol}$${lastRow}', `$${lastCol}$${lastRow}`);

    const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

    const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

    const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.styles+xml"/>
</Types>`.replace('http://schemas.openxmlformats.org/package/2006/relationships', 'http://schemas.openxmlformats.org/package/2006/content-types');

    return buildZipBlob([
      { name: '[Content_Types].xml', content: contentTypesXml },
      { name: '_rels/.rels', content: rootRelsXml },
      { name: 'xl/workbook.xml', content: workbookXml },
      { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
      { name: 'xl/styles.xml', content: stylesXml },
      { name: 'xl/worksheets/sheet1.xml', content: sheetXml },
    ]);
  }

  function downloadExcel() {
    if (!results.length) return;

    const headers = [
      'No',
      'No AWB',
      'Status Scan Pickup',
      'Pickup Dari',
      'Dipickup Oleh',
      'Keterangan Scan',
      'Waktu Cek',
    ];

    const rows = results.map((r, idx) => [
      idx + 1,
      r.awb,
      r.statusLabel || (r.hasPickup ? 'Sudah Pickup' : 'Belum Pickup'),
      r.pickupFrom,
      r.pickupBy,
      r.detail,
      r.checkedAt,
    ]);

    const blob = buildXlsxBlob(headers, rows);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    a.href = url;
    a.download = `cek-scan-pickup-${stamp}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function resetResults() {
    if (isRunning) return;
    results = [];
    const statusEl = document.getElementById('jms-pickup-status');
    if (statusEl) {
      statusEl.textContent = 'Data direset. Siap mengecek daftar resi di panel kiri.';
    }
    renderSummary();
  }

  function renderSummary() {
    const box = document.getElementById('jms-pickup-summary');
    if (!box) return;

    const total = results.length;
    const okList = results.filter(r => r.hasPickup);
    const notMovedList = results.filter(r => !r.isMoved);
    const missingList = results.filter(r => r.isMoved && !r.hasPickup);
    const needCheckList = [...notMovedList, ...missingList];

    const lastOk = okList.length ? okList[okList.length - 1] : null;
    const lastOkHtml = lastOk
      ? `<div style="font-size:11px;color:#166534;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:4px;padding:5px;margin-bottom:6px;">
           <div><strong>Pickup Terakhir:</strong> ${escapeHtml(lastOk.awb)}</div>
           <div style="margin-top:2px;"><strong>Yang Pickup:</strong> ${escapeHtml(lastOk.pickupBy)}</div>
         </div>`
      : '';

    const missingHtml = needCheckList.length
      ? needCheckList
          .map(r => `<div style="color:#b91c1c;font-weight:600;">• ${escapeHtml(r.awb)} — ${escapeHtml(r.statusLabel)}: ${escapeHtml(r.detail)}</div>`)
          .join('')
      : `<div style="color:#15803d;font-weight:600;">${
          total ? 'Semua resi yang dicek sudah Pickup.' : 'Belum ada data resi yang dicek.'
        }</div>`;

    box.innerHTML = `
      <div style="margin-bottom:6px;">
        <strong>Total Dicek:</strong> ${total} |
        <span style="color:#15803d;"><strong>Sudah Pickup:</strong> ${okList.length}</span> |
        <span style="color:#b91c1c;"><strong>Belum / Gagal Pindah:</strong> ${needCheckList.length}</span>
      </div>
      ${lastOkHtml}
      <div style="font-size:11px;color:#374151;margin-bottom:4px;"><strong>Resi Belum Pickup / Gagal Pindah:</strong></div>
      <div style="max-height:95px;overflow:auto;background:#fff;border:1px solid #e5e7eb;border-radius:4px;padding:6px;font-size:11px;">
        ${missingHtml}
      </div>
    `;
  }

  async function runCheck() {
    if (isRunning || isLoginPage()) return;
    isRunning = true;
    shouldStop = false;
    results = [];
    renderSummary();

    const statusEl = document.getElementById('jms-pickup-status');
    const startBtn = document.getElementById('jms-pickup-start');
    const stopBtn = document.getElementById('jms-pickup-stop');
    const resetBtn = document.getElementById('jms-pickup-reset');
    if (startBtn) startBtn.disabled = true;
    if (stopBtn) stopBtn.disabled = false;
    if (resetBtn) resetBtn.disabled = true;

    try {
      const items = findAwbItems();
      if (!items.length) {
        if (statusEl) statusEl.textContent = 'Tidak menemukan daftar AWB di panel kiri.';
        return;
      }

      for (let i = 0; i < items.length; i++) {
        if (shouldStop || isLoginPage()) {
          if (statusEl) statusEl.textContent = `Dihentikan di resi ke-${i}/${items.length}.`;
          break;
        }

        const item = items[i];
        const { awb } = item;
        if (statusEl) statusEl.textContent = `Mengecek (${i + 1}/${items.length}): ${awb}...`;

        const prevSnapshot = getRightDetailSnapshot();
        await scrollItemIntoView(item);
        clickLeftAwb(item);

        const waitRes = await waitForRightReady(item, prevSnapshot, 5000);
        const checkedAt = new Date().toLocaleTimeString('id-ID', { hour12: false });

        if (!waitRes.ready) {
          results.push({
            awb,
            isMoved: false,
            hasPickup: false,
            statusLabel: 'Gagal Pindah',
            pickupFrom: '-',
            pickupBy: '-',
            detail: waitRes.reason,
            checkedAt,
          });
        } else {
          const check = checkCurrentDetailHasPickup();
          results.push({
            awb,
            isMoved: true,
            hasPickup: check.hasPickup,
            statusLabel: check.hasPickup ? 'Sudah Pickup' : 'Belum Pickup',
            pickupFrom: check.pickupFrom,
            pickupBy: check.pickupBy,
            detail: check.detail,
            checkedAt,
          });
        }
        renderSummary();
      }

      if (!shouldStop && !isLoginPage() && statusEl) {
        statusEl.textContent = `Selesai mengecek ${results.length} resi.`;
      }
    } finally {
      isRunning = false;
      shouldStop = false;
      if (startBtn) startBtn.disabled = false;
      if (stopBtn) stopBtn.disabled = true;
      if (resetBtn) resetBtn.disabled = false;
    }
  }

  function createPanel() {
    if (isLoginPage()) {
      const existing = document.getElementById('jms-pickup-checker-panel');
      if (existing) existing.remove();
      return;
    }
    if (document.getElementById('jms-pickup-checker-panel') || !document.body) return;

    const panel = document.createElement('div');
    panel.id = 'jms-pickup-checker-panel';
    panel.style.cssText =
      'position:fixed;bottom:14px;right:14px;z-index:2147483647;width:310px;' +
      'background:#f9fafb;border:1px solid #cbd5e1;border-radius:8px;padding:10px;' +
      'box-shadow:0 6px 20px rgba(0,0,0,0.16);font-family:sans-serif;font-size:12px;color:#111827;';

    panel.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
        <strong style="font-size:12.5px;">Cek Scan Pickup Resi</strong>
        <button id="jms-pickup-min" type="button" style="border:none;background:transparent;cursor:pointer;font-size:13px;">—</button>
      </div>
      <div id="jms-pickup-body">
        <div id="jms-pickup-status" style="font-size:11px;color:#4b5563;margin-bottom:8px;">Siap mengecek daftar resi di panel kiri.</div>
        <div style="display:flex;gap:5px;margin-bottom:8px;flex-wrap:wrap;">
          <button id="jms-pickup-start" type="button" style="flex:1;padding:5px 8px;background:#dc2626;color:#fff;border:none;border-radius:4px;cursor:pointer;font-weight:600;">Mulai Cek</button>
          <button id="jms-pickup-stop" type="button" disabled style="padding:5px 8px;background:#e5e7eb;color:#111827;border:none;border-radius:4px;cursor:pointer;">Stop</button>
          <button id="jms-pickup-reset" type="button" style="padding:5px 8px;background:#f59e0b;color:#111827;border:none;border-radius:4px;cursor:pointer;font-weight:600;">Reset</button>
          <button id="jms-pickup-excel" type="button" style="padding:5px 8px;background:#16a34a;color:#fff;border:none;border-radius:4px;cursor:pointer;font-weight:600;">Excel</button>
        </div>
        <div id="jms-pickup-summary"></div>
      </div>
    `;

    document.body.appendChild(panel);

    document.getElementById('jms-pickup-start').addEventListener('click', runCheck);
    document.getElementById('jms-pickup-stop').addEventListener('click', () => {
      shouldStop = true;
    });
    document.getElementById('jms-pickup-reset').addEventListener('click', resetResults);
    document.getElementById('jms-pickup-excel').addEventListener('click', downloadExcel);

    let minimized = false;
    document.getElementById('jms-pickup-min').addEventListener('click', () => {
      minimized = !minimized;
      const body = document.getElementById('jms-pickup-body');
      if (body) body.style.display = minimized ? 'none' : 'block';
    });

    renderSummary();
  }

  setTimeout(createPanel, 1000);
  setInterval(createPanel, 2500);
})();