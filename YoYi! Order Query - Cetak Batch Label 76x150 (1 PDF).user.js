// ==UserScript==
// @name         YoYi! Order Query - Cetak Batch Label 76x150 (1 PDF)
// @namespace    local.yoyi.orderquery.label
// @version      1.11.0
// @updateURL    https://raw.githubusercontent.com/kembangankerep/jet-tampermonkey-scripts/main/yoyi-order-query-batch-label-76x150.user.js
// @downloadURL  https://raw.githubusercontent.com/kembangankerep/jet-tampermonkey-scripts/main/yoyi-order-query-batch-label-76x150.user.js
// @description  Cetak batch label resi 76x150mm ke 1 PDF dari halaman Order Query. Barcode Code128 + QR berupa SVG lokal (tanpa CDN).
// @match        https://yoyi-site.jntexpress.id/orderQuery*
// @exclude      https://yoyi-site.jntexpress.id/storeManagement*
// @run-at       document-start
// @grant        unsafeWindow
// ==/UserScript==

/*
 * CARA PAKAI
 *  1. Buka halaman Order Query, klik "Cari" seperti biasa. Skrip menangkap respons JSON yang dimuat
 *     halaman itu sendiri (pasif), jadi tidak perlu memanggil API sendiri.
 *  2. Centang baris resi di tabel (atau tempel daftar resi di kotak teks panel).
 *  3. Klik "Pratinjau" untuk melihat semua label, lalu "Cetak / Simpan PDF".
 *     Di dialog cetak pilih "Save as PDF" -> 1 file PDF berisi semua label (76x150mm, 1 label per halaman).
 *
 * BATASAN YANG JUJUR
 *  - Skrip ini TIDAK membuat atau memalsukan tmpSign/authToken. Header auth hanya ditangkap dari request
 *    yang dikirim frontend situs. Kalau server membalas 40001, skrip menjelaskan sebabnya dan tidak mencoba
 *    "menembus" signing.
 *  - Nama field JSON asli YOYI tidak diketahui saat skrip ini dibuat. Pemetaan ada di CONFIG.FIELD_MAP
 *    (beberapa kandidat per field). Tombol "Diagnostik" menampilkan nama field yang tertangkap dan field
 *    mana yang belum terpetakan.
 */

(() => {
  'use strict';

  const VERSION = '1.11.0';
  const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

  // ==== BEGIN CONFIG ====
  const CONFIG = {
    DEBUG: false,

    // Skrip hanya aktif di rute ini dan sengaja mengabaikan /storeManagement (SPA tidak memuat ulang halaman).
    ROUTE_RE: /orderquery/i,
    BLOCK_RE: /storemanagement/i,

    // Format nomor resi: 2 huruf + 10-13 angka (JD0616212998). Order No (ID + 14 angka) sengaja tidak cocok.
    WAYBILL_RE: /^[A-Z]{2}\d{10,13}$/,
    WAYBILL_SCAN_RE: /\b[A-Z]{2}\d{10,13}\b/g,

    EXP_DAYS: 10,          // Exp = tanggal cetak + 10 hari (22-12-2026 -> 01-01-2027 di desain.pdf)
    DEFAULT_TAG: 'NP',     // dipakai bila data tidak punya field tag; di desain.pdf tertulis "NP"
    PRINT_DPI: 203,        // 0 = lebar modul barcode bebas; 203 = dibulatkan ke kelipatan titik printer thermal
    QR: true,
    QR_PAYLOAD: o => o.waybill,
    PAY_LABELS: {},        // contoh: { PP_PM: 'BULANAN' }. Default: berisi "cash/tunai" -> TUNAI, selain itu dicetak apa adanya.
    MAX_CACHE: 5000,

    // Header yang dianggap tanda "ini request ber-auth". Nilainya TIDAK pernah dicetak ke log/UI.
    AUTH_HINTS: ['authtoken', 'tmpsign', 'ts', 'token', 'sign'],
    SKIP_HEADERS: ['content-type', 'content-length', 'accept', 'accept-language', 'accept-encoding', 'cache-control',
      'pragma', 'user-agent', 'referer', 'origin', 'cookie', 'x-requested-with'],

    // Opsional: panggil API detail sendiri untuk resi yang belum tertangkap. Default MATI.
    // Perlu diingat: bila server menandatangani tiap request (tmpSign), panggilan ini akan dibalas 40001.
    // Contoh:
    // DETAIL_API: { url: '/api/xxx/detail', method: 'POST', body: wb => ({ waybillNo: wb }) },
    DETAIL_API: null,

    COMPANY: {
      // Teks diambil dari desain.pdf. Di stub, alamat web terpotong di "www.jet.co" -> diasumsikan www.jet.co.id (CEK!).
      url: 'www.jet.co.id',
      line1: 'PT GLOBAL JET EXPRESS, 0735697740041000',
      line2: 'LANDMARK PLUIT TOWER BLOK B1, LANTAI 8, 9A,',
      line3: '10A, JL. PLUIT SELATAN RAYA, PENJARINGAN,',
    },

    // Kandidat nama field JSON (huruf kecil; objek bersarang ditulis "receiver.name"). Urutan = prioritas.
    FIELD_MAP: {
      waybill:  ['waybillcode', 'waybillno', 'waybillnumber', 'waybill', 'billcode', 'billno', 'mailno', 'expressno', 'trackingno', 'awb', 'awbno', 'shipmentno'],
      orderNo:  ['orderno', 'ordernumber', 'orderid', 'customerorderno', 'platformorderno', 'txlogisticid', 'ordercode'],
      tag:      ['np', 'labeltag', 'tag', 'producttag', 'ordertag', 'sendtype', 'sendtypename'],
      service:  ['expresstypename', 'expresstype', 'servicetypename', 'servicetype', 'servicename', 'productname', 'producttype', 'servicecode', 'expresstypecode', 'servicetypecode', 'ez'],
      sortCode: ['sortingcode', 'sortcode', 'threesegmentcode', 'threecode', 'routecode', 'sortingno', 'destsortingcode', 'linecode', 'targetsortingcode'],
      destName: ['fourcode', 'destareaname', 'receiverareaname', 'destsitename', 'endsitename', 'targetnetworkname', 'dispatchsitename', 'arrivesitename', 'destname'],
      rName:    ['recipient', 'receiver.name', 'receivername', 'recname', 'receiverinfo.name', 'consigneename', 'toname', 'receiver'],
      rPhone:   ['recipientphone', 'recipientphonev2', 'receiver.mobile', 'receiver.phone', 'receivermobile', 'receiverphone', 'recmobile', 'recphone', 'receiverinfo.mobile', 'receiverinfo.phone', 'consigneephone'],
      rCompany: ['receiver.company', 'receivercompany', 'receivercompanyname', 'reccompany', 'receiverinfo.company'],
      rAddr:    ['recipientdetailaddr', 'receiver.address', 'receiveraddress', 'receiverdetailaddress', 'receiveraddr', 'recaddress', 'receiverinfo.address', 'receiver.detailaddress', 'receiverdetailedaddress'],
      rCity:    ['recipientcity', 'receiver.city', 'receivercity', 'receivercityname', 'receiver.cityname', 'reccity'],
      rArea:    ['recipientarea', 'receiver.area', 'receiverarea', 'receiver.district', 'receiverdistrict', 'receiverdistrictname', 'recarea'],
      sName:    ['sender', 'sender.name', 'sendername', 'sendname', 'senderinfo.name', 'shippername'],
      sPhone:   ['senderphone', 'senderphonev2', 'sender.mobile', 'sender.phone', 'sendermobile', 'senderphone', 'sendmobile', 'senderinfo.mobile', 'senderinfo.phone'],
      sCompany: ['sender.company', 'sendercompany', 'sendercompanyname', 'sendcompany', 'senderinfo.company'],
      sAddr:    ['senderdetailaddr', 'sender.address', 'senderaddress'],
      sCity:    ['sender.city', 'sendercity', 'sendercityname', 'sendcity'],
      sArea:    ['sender.area', 'senderarea', 'senderareaname', 'sender.district', 'senderdistrict', 'senderdistrictname', 'sendarea'],
      weight:   ['chargeableweight', 'weight', 'packageweight', 'totalweight', 'goodsweight', 'calcweight'],
      fee:      ['totalcharge', 'totalfee', 'totalamount', 'freight', 'shippingfee', 'deliveryfee', 'price', 'fee', 'payamount', 'charge', 'totalprice'],
      payType:  ['paytypestr', 'paytype.name', 'paytype', 'paymenttype', 'paymentmethod', 'paymethod', 'settlementtype', 'paytypename'],
      qty:      ['numberpieces', 'quantity', 'qty', 'piece', 'pieces', 'packagecount', 'goodsnum', 'itemnum', 'packagenum'],
      goods:    ['goodstype', 'goodstypename', 'goodsname', 'itemname', 'itemtype', 'itemtypename'],
      notes:    ['remark', 'remarks', 'notes', 'note', 'memo', 'buyerremark'],
    },
  };
  // ==== END CONFIG ====

  const dbg = (...a) => { if (CONFIG.DEBUG) console.log('[YOYI-LBL]', ...a); };

  const state = {
    auth: { headers: {}, at: 0, url: '' },   // hanya di memori, tidak pernah disimpan/di-log
    lastError: null,                         // { code, msg, url, at }
    store: new Map(),                        // resi -> field datar (huruf kecil)
    lastHarvestAt: 0,
  };

  const onTarget = () => {
    const r = location.pathname + location.hash;
    return CONFIG.ROUTE_RE.test(r) && !CONFIG.BLOCK_RE.test(r);
  };

  // ==== BEGIN LIB ====
  // ---------- Code128 (set B + C otomatis) ----------
  const C128 = [
    '212222','222122','222221','121223','121322','131222','122213','122312','132212','221213',
    '221312','231212','112232','122132','122231','113222','123122','123221','223211','221132',
    '221231','213212','223112','312131','311222','321122','321221','312212','322112','322211',
    '212123','212321','232121','111323','131123','131321','112313','132113','132311','211313',
    '231113','231311','112133','112331','132131','113123','113321','133121','313121','211331',
    '231131','213113','213311','213131','311123','311321','331121','312113','312311','332111',
    '314111','221411','431111','111224','111422','121124','121421','141122','141221','112214',
    '112412','122114','122411','142112','142211','241211','221114','413111','241112','134111',
    '111242','121142','121241','114212','124112','124211','411212','421112','421211','212141',
    '214121','412121','111143','111341','131141','114113','114311','411113','411311','113141',
    '114131','311141','411131','211412','211214','211232','2331112',
  ];

  function c128Values(text) {
    const s = String(text).replace(/[^\x20-\x7e]/g, '?');
    const isD = k => k < s.length && s.charCodeAt(k) >= 48 && s.charCodeAt(k) <= 57;
    const run = k => { let n = 0; while (isD(k + n)) n++; return n; };
    const r0 = run(0);
    let mode = 'B';
    const vals = [104];
    if ((r0 >= 4 && r0 % 2 === 0) || (r0 === 2 && s.length === 2)) { mode = 'C'; vals[0] = 105; }
    let i = 0;
    while (i < s.length) {
      const r = run(i);
      if (mode === 'B') {
        if (r >= 6 || (r >= 4 && i + r === s.length)) {
          if (r % 2 === 1) { vals.push(s.charCodeAt(i) - 32); i++; continue; }
          vals.push(99); mode = 'C'; continue;
        }
        vals.push(s.charCodeAt(i) - 32); i++;
      } else if (r >= 2) {
        vals.push(parseInt(s.substr(i, 2), 10)); i += 2;
      } else {
        vals.push(100); mode = 'B';
      }
    }
    let sum = vals[0];
    for (let k = 1; k < vals.length; k++) sum += vals[k] * k;
    vals.push(sum % 103, 106);
    return vals;
  }

  function c128Bits(text) {
    let bits = '';
    for (const v of c128Values(text)) {
      const pat = C128[v];
      for (let k = 0; k < pat.length; k++) bits += (k % 2 === 0 ? '1' : '0').repeat(+pat[k]);
    }
    return bits;
  }

  function bitsToSvg(bits, quiet, wMm, hMm) {
    const n = bits.length + quiet * 2;
    let d = '';
    for (let i = 0; i < bits.length;) {
      if (bits[i] !== '1') { i++; continue; }
      let j = i;
      while (j < bits.length && bits[j] === '1') j++;
      d += `M${i + quiet} 0h${j - i}v1h-${j - i}z`;
      i = j;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} 1" preserveAspectRatio="none" shape-rendering="crispEdges" width="${wMm.toFixed(3)}mm" height="${hMm}mm"><path d="${d}" fill="#000"/></svg>`;
  }

  // Lebar modul dibulatkan ke kelipatan titik printer (dpi) supaya garis tajam; dpi=0 => bebas.
  function pickModuleMm(maxMm, units, dpi, cap = 0.5) {
    const raw = maxMm / units;
    if (!dpi) return Math.min(raw, cap);
    const dot = 25.4 / dpi;
    const dots = Math.max(1, Math.floor(Math.min(raw, cap) / dot + 1e-9));
    return dots * dot;
  }

  function code128Svg(text, { maxW, h, quiet = 10, dpi = 0 }) {
    const bits = c128Bits(text);
    const units = bits.length + quiet * 2;
    const m = pickModuleMm(maxW, units, dpi);
    const w = units * m;
    return { svg: bitsToSvg(bits, quiet, w, h), w, h };
  }

  // ---------- QR Code (byte mode, ECC M, versi 1-10) ----------
  const QR_ECC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
  const QR_BLK = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
  const QR_ALN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

  function qrRaw(v) {
    let r = (16 * v + 128) * v + 64;
    if (v >= 2) {
      const a = Math.floor(v / 7) + 2;
      r -= (25 * a - 10) * a - 55;
      if (v >= 7) r -= 36;
    }
    return Math.floor(r / 8);
  }

  function gfMul(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  }

  function rsDivisor(deg) {
    const r = new Array(deg).fill(0);
    r[deg - 1] = 1;
    let root = 1;
    for (let i = 0; i < deg; i++) {
      for (let j = 0; j < deg; j++) {
        r[j] = gfMul(r[j], root);
        if (j + 1 < deg) r[j] ^= r[j + 1];
      }
      root = gfMul(root, 2);
    }
    return r;
  }

  function rsRemainder(data, div) {
    const r = div.map(() => 0);
    for (const b of data) {
      const f = b ^ r.shift();
      r.push(0);
      div.forEach((c, i) => { r[i] ^= gfMul(c, f); });
    }
    return r;
  }

  function qrMatrix(text) {
    const bytes = Array.from(new TextEncoder().encode(String(text)));
    let ver = 1;
    for (; ver <= 10; ver++) {
      const cap = qrRaw(ver) - QR_ECC[ver] * QR_BLK[ver];
      if (4 + (ver < 10 ? 8 : 16) + bytes.length * 8 <= cap * 8) break;
    }
    if (ver > 10) return null;

    // data codewords
    const capBits = (qrRaw(ver) - QR_ECC[ver] * QR_BLK[ver]) * 8;
    const bits = [];
    const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
    put(4, 4);
    put(bytes.length, ver < 10 ? 8 : 16);
    bytes.forEach(b => put(b, 8));
    put(0, Math.min(4, capBits - bits.length));
    while (bits.length % 8) bits.push(0);
    for (let pad = 0xec; bits.length < capBits; pad ^= 0xec ^ 0x11) put(pad, 8);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));

    // ECC + interleave
    const nb = QR_BLK[ver], eccLen = QR_ECC[ver], raw = qrRaw(ver);
    const nShort = nb - (raw % nb), shortLen = Math.floor(raw / nb);
    const div = rsDivisor(eccLen);
    const blocks = [];
    for (let i = 0, k = 0; i < nb; i++) {
      const dl = shortLen - eccLen + (i < nShort ? 0 : 1);
      const d = data.slice(k, k + dl);
      k += dl;
      const e = rsRemainder(d, div);
      if (i < nShort) d.push(0);
      blocks.push(d.concat(e));
    }
    const cw = [];
    for (let i = 0; i < blocks[0].length; i++) {
      blocks.forEach((b, j) => { if (i !== shortLen - eccLen || j >= nShort) cw.push(b[i]); });
    }

    // matrix
    const size = ver * 4 + 17;
    const mk = () => Array.from({ length: size }, () => new Array(size).fill(false));
    const mods = mk(), fn = mk();
    const setFn = (x, y, d) => { mods[y][x] = d; fn[y][x] = true; };
    for (let i = 0; i < size; i++) { setFn(6, i, i % 2 === 0); setFn(i, 6, i % 2 === 0); }
    const finder = (cx, cy) => {
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const x = cx + dx, y = cy + dy;
          if (x >= 0 && x < size && y >= 0 && y < size) {
            const dist = Math.max(Math.abs(dx), Math.abs(dy));
            setFn(x, y, dist !== 2 && dist !== 4);
          }
        }
      }
    };
    finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
    const ap = QR_ALN[ver], na = ap.length;
    for (let i = 0; i < na; i++) {
      for (let j = 0; j < na; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === na - 1) || (i === na - 1 && j === 0)) continue;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) setFn(ap[i] + dx, ap[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }
    const drawFormat = (t, mask, mark) => {
      const d0 = (0 << 3) | mask; // ECC M = 00
      let rem = d0;
      for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      const fb = ((d0 << 10) | rem) ^ 0x5412;
      const bit = i => ((fb >>> i) & 1) !== 0;
      const set = (x, y, d) => { t[y][x] = d; if (mark) fn[y][x] = true; };
      for (let i = 0; i <= 5; i++) set(8, i, bit(i));
      set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
      for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
      for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
      for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
      set(8, size - 8, true);
    };
    drawFormat(mods, 0, true);
    if (ver >= 7) {
      let rem = ver;
      for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
      const vb = (ver << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const c = ((vb >>> i) & 1) !== 0, a = size - 11 + (i % 3), b = Math.floor(i / 3);
        setFn(a, b, c); setFn(b, a, c);
      }
    }
    // data placement
    let bi = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        for (let j = 0; j < 2; j++) {
          const x = right - j;
          const y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
          if (!fn[y][x] && bi < cw.length * 8) {
            mods[y][x] = ((cw[bi >>> 3] >>> (7 - (bi & 7))) & 1) !== 0;
            bi++;
          }
        }
      }
    }
    // pilih mask terbaik
    const maskHit = (m, x, y) => {
      switch (m) {
        case 0: return (x + y) % 2 === 0;
        case 1: return y % 2 === 0;
        case 2: return x % 3 === 0;
        case 3: return (x + y) % 3 === 0;
        case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
        case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
        case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
        default: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
      }
    };
    const penalty = t => {
      let p = 0, dark = 0;
      const pat = [1, 0, 1, 1, 1, 0, 1];
      const scan = a => {
        let run = 1;
        for (let i = 1; i <= a.length; i++) {
          if (i < a.length && a[i] === a[i - 1]) run++;
          else { if (run >= 5) p += 3 + (run - 5); run = 1; }
        }
        for (let i = 0; i + 7 <= a.length; i++) {
          if (pat.every((v, k) => (a[i + k] ? 1 : 0) === v)) {
            const lw = [1, 2, 3, 4].every(k => i - k < 0 || !a[i - k]);
            const rw = [0, 1, 2, 3].every(k => i + 7 + k >= a.length || !a[i + 7 + k]);
            if (lw || rw) p += 40;
          }
        }
      };
      for (let y = 0; y < size; y++) {
        scan(t[y]);
        scan(t.map(r => r[y]));
        for (let x = 0; x < size; x++) {
          if (t[y][x]) dark++;
          if (x + 1 < size && y + 1 < size && t[y][x] === t[y][x + 1] && t[y][x] === t[y + 1][x] && t[y][x] === t[y + 1][x + 1]) p += 3;
        }
      }
      const total = size * size;
      p += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
      return p;
    };
    let best = null, bestP = Infinity;
    for (let m = 0; m < 8; m++) {
      const t = mods.map(r => r.slice());
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && maskHit(m, x, y)) t[y][x] = !t[y][x];
      drawFormat(t, m, false);
      const pn = penalty(t);
      if (pn < bestP) { bestP = pn; best = t; }
    }
    return { size, mods: best };
  }

  function qrSvg(text, { maxW, dpi = 0 }) {
    const q = qrMatrix(text);
    if (!q) return null;
    const m = pickModuleMm(maxW, q.size, dpi, 1);
    let d = '';
    for (let y = 0; y < q.size; y++) {
      for (let x = 0; x < q.size;) {
        if (!q.mods[y][x]) { x++; continue; }
        let j = x;
        while (j < q.size && q.mods[y][j]) j++;
        d += `M${x} ${y}h${j - x}v1h-${j - x}z`;
        x = j;
      }
    }
    const w = q.size * m;
    return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${q.size} ${q.size}" shape-rendering="crispEdges" width="${w.toFixed(3)}mm" height="${w.toFixed(3)}mm"><path d="${d}" fill="#000"/></svg>`, w, h: w };
  }
  // ==== END LIB ====

  // ==== BEGIN DATA ====
  const isEmpty = v => v === undefined || v === null || String(v).trim() === '';
  const uniq = a => Array.from(new Set(a));

  function flatten(obj, prefix = '', out = {}, depth = 0) {
    for (const k of Object.keys(obj)) {
      const v = obj[k];
      if (v === null || v === undefined) continue;
      const key = (prefix + k).toLowerCase();
      if (typeof v === 'object') {
        if (!Array.isArray(v) && depth < 3) flatten(v, key + '.', out, depth + 1);
        continue;
      }
      out[key] = v;
    }
    return out;
  }

  function pickKey(flat, keys) {
    for (const k of keys) if (!isEmpty(flat[k])) return k;
    return null;
  }
  function pick(flat, keys) {
    const k = pickKey(flat, keys);
    return k ? flat[k] : '';
  }

  function pickWaybillFrom(flat) {
    for (const k of CONFIG.FIELD_MAP.waybill) {
      const v = flat[k];
      if (isEmpty(v)) continue;
      const s = String(v).trim().toUpperCase();
      if (CONFIG.WAYBILL_RE.test(s)) return s;
    }
    return '';
  }

  function putRecord(wb, flat) {
    const old = state.store.get(wb);
    if (old) {
      for (const k of Object.keys(flat)) {
        if (isEmpty(flat[k])) continue;
        const seen = v => String(v).replace(/\*/g, '').length;
        if (!isEmpty(old[k]) && String(flat[k]).includes('*') && seen(flat[k]) <= seen(old[k])) continue;
        old[k] = flat[k];
      }
      return;
    }
    state.store.set(wb, flat);
    if (state.store.size > CONFIG.MAX_CACHE) state.store.delete(state.store.keys().next().value);
  }

  // Telusuri JSON; setiap objek yang punya nomor resi dianggap satu record order.
  function harvest(node, depth = 0) {
    if (!node || typeof node !== 'object' || depth > 8) return 0;
    let n = 0;
    if (Array.isArray(node)) {
      for (const it of node) n += harvest(it, depth + 1);
      return n;
    }
    const flat = flatten(node);
    const wb = pickWaybillFrom(flat);
    if (wb) { putRecord(wb, flat); n++; }
    for (const k of Object.keys(node)) {
      const v = node[k];
      if (v && typeof v === 'object') n += harvest(v, depth + 1);
    }
    return n;
  }

  const toNum = v => {
    if (isEmpty(v)) return null;
    const n = Number(String(v).replace(/,/g, ''));
    return Number.isFinite(n) ? n : null;
  };
  const maskPhone = p => {
    const s = String(p || '').trim();
    if (!s) return '';
    if (s.includes('*')) return s;
    const d = s.replace(/\D/g, '');
    return d.length > 4 ? '********' + d.slice(-4) : s;
  };
  const pad2 = n => String(n).padStart(2, '0');
  const fmtDate = d => `${pad2(d.getDate())}-${pad2(d.getMonth() + 1)}-${d.getFullYear()}`;
  const addDays = (d, n) => { const x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; };

  function payLabel(raw) {
    const r = String(raw || '').trim();
    if (!r) return '';
    if (CONFIG.PAY_LABELS[r]) return CONFIG.PAY_LABELS[r];
    if (/cash|tunai/i.test(r)) return 'TUNAI';
    return r.toUpperCase();
  }

  function toLabel(flat, now = new Date()) {
    const F = CONFIG.FIELD_MAP;
    const g = k => String(pick(flat, F[k]) ?? '').trim();
    const has = (hay, needle) => hay.toUpperCase().includes(needle.toUpperCase());

    const waybill = (pickWaybillFrom(flat) || g('waybill')).toUpperCase();

    let addr = g('rAddr');
    const rArea = g('rArea'), rCity = g('rCity');
    if (rArea && !has(addr, rArea)) addr = addr ? rArea + ', ' + addr : rArea;
    if (rCity && !has(addr, rCity)) addr = addr ? rCity + ', ' + addr : rCity;

    // Bar gelap di bawah barcode: pakai field tujuan bila ada, kalau tidak turunkan dari alamat (bagian ke-3).
    let dest = g('destName');
    if (!dest && addr) {
      const p = addr.split(',').map(s => s.trim()).filter(Boolean);
      dest = p.length >= 3 ? p[2] : p[p.length - 1];
    }

    const person = (n, c, p) => `${n}${c ? ` (${c})` : ''}${p ? ' ' + maskPhone(p) : ''}`;
    const sRegion = uniq([g('sAddr'), g('sArea'), g('sCity')].filter(Boolean)).join(', ');
    const feeN = toNum(g('fee'));
    const wN = toNum(g('weight'));

    return {
      waybill,
      orderNo: g('orderNo'),
      tag: (g('tag') || CONFIG.DEFAULT_TAG).toUpperCase(),
      service: g('service').toUpperCase(),
      sortCode: g('sortCode').toUpperCase(),
      dest: dest.toUpperCase(),
      rLine: person(g('rName'), g('rCompany'), g('rPhone')),
      addr: addr.toUpperCase(),
      sLine: person(g('sName'), g('sCompany'), g('sPhone')),
      sRegion: sRegion.toUpperCase(),
      weight: wN === null ? '' : wN.toFixed(2) + ' KG',
      fee: feeN === null ? '' : 'IDR ' + feeN.toLocaleString('en-US'),
      pay: payLabel(g('payType')),
      qty: g('qty') || '1',
      goods: g('goods').toUpperCase(),
      notes: g('notes'),
      cetak: fmtDate(now),
      exp: fmtDate(addDays(now, CONFIG.EXP_DAYS)),
    };
  }
  // ==== END DATA ====

  // ==== BEGIN RENDER ====
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const mm = n => `${+Number(n).toFixed(3)}mm`;

  const LABEL_CSS = `
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
@page{size:76mm 150mm;margin:0}
html,body{margin:0;padding:0;background:#fff}
body{font-family:Arial,Helvetica,"Liberation Sans",sans-serif;color:#000}
.page{position:relative;width:76mm;height:149.6mm;overflow:hidden;background:#fff;break-after:page;page-break-after:always;break-inside:avoid;page-break-inside:avoid}
.page:last-child{break-after:auto;page-break-after:auto}
.a{position:absolute;overflow:hidden;white-space:nowrap;margin:0;padding:0}
.ln{position:absolute;background:#000}
.bx{position:absolute;border:.3mm solid #000}
.dk{background:#333;color:#fff;font-weight:700}
.c{text-align:center}
.b{font-weight:700}
.ser{font-family:"Times New Roman",Times,"Liberation Serif",serif}
.wrap{white-space:normal;word-break:break-word;overflow-wrap:anywhere}
.tear{position:absolute;left:0;width:76mm;height:0;border-top:.3mm dashed #000}
.vt{transform-origin:0 0;overflow:visible}
.vt i{position:absolute;top:0;width:20mm;height:100%;font-style:normal;text-align:center;white-space:nowrap}
@media screen{body{background:#6b7280;padding:10px 0}.page{margin:0 auto 12px;box-shadow:0 2px 8px rgba(0,0,0,.55)}}
@media print{body{padding:0;background:#fff}.page{margin:0;box-shadow:none}}
`;

  // kotak teks absolut (mm). fit: 'w' = kecilkan agar muat 1 baris; 'h' = kecilkan agar muat tinggi kotak.
  function T(cls, l, t, w, h, text, o = {}) {
    const st = [`left:${mm(l)}`, `top:${mm(t)}`, `width:${mm(w)}`, `height:${mm(h)}`];
    if (o.fs) st.push(`font-size:${o.fs}mm`);
    st.push(`line-height:${o.lh || mm(h)}`);
    if (o.ls) st.push(`letter-spacing:${o.ls}mm`);
    if (o.style) st.push(o.style);
    const fit = o.fit ? ` data-fit="${o.fit}"${o.min ? ` data-min="${o.min}"` : ''}` : '';
    return `<div class="a ${cls}"${fit} style="${st.join(';')}">${esc(text)}</div>`;
  }
  // beberapa baris kecil, tiap baris 1 elemen nowrap yang dikecilkan bila kepanjangan
  const LINES = (arr, l, t, w, pitch, fs) => arr.map((tx, i) => T('ser', l, t + i * pitch, w, pitch, tx, { fs, fit: 'w', min: 0.75 })).join('');
  const HL = (l, t, w, th = 0.3) => `<div class="ln" style="left:${mm(l)};top:${mm(t)};width:${mm(w)};height:${mm(th)}"></div>`;
  const VL = (l, t, h, tw = 0.3) => `<div class="ln" style="left:${mm(l)};top:${mm(t)};width:${mm(tw)};height:${mm(h)}"></div>`;
  const IMG = (l, t, r) => `<div class="a" style="left:${mm(l)};top:${mm(t)};width:${mm(r.w)};height:${mm(r.h)}">${r.svg}</div>`;

  function renderLabel(o) {
    const dpi = CONFIG.PRINT_DPI;
    const wb = o.waybill;
    const P = [];

    // 1) header: NP / layanan
    P.push(T('dk c b', 35.4, 1.4, 13.8, 5.4, o.tag, { fs: 3.4, fit: 'w' }));
    P.push(T('dk c b', 52.6, 1.4, 17.5, 5.4, o.service, { fs: 3.4, fit: 'w' }));

    // 2) bingkai utama + kode rute
    P.push(`<div class="bx" style="left:6.1mm;top:8.2mm;width:64mm;height:70.7mm"></div>`);
    P.push(HL(6.1, 16.8, 64), HL(6.1, 58.6, 64), HL(6.1, 69.9, 64));
    P.push(T('c b', 6.4, 8.5, 63.4, 8.1, o.sortCode, { fs: 6.6, fit: 'w', min: 0.5 }));

    // 3) barcode utama + nomor resi + bar tujuan
    const bc = code128Svg(wb, { maxW: 62, h: 9.4, quiet: 10, dpi });
    P.push(IMG(6.1 + (64 - bc.w) / 2, 18.4, bc));
    P.push(T('c b', 6.4, 28.0, 63.4, 3.6, wb, { fs: 3.0, ls: 0.15, fit: 'w' }));
    P.push(T('dk', 6.1, 33.2, 64, 5.4, o.dest, { fs: 3.4, fit: 'w', min: 0.9, style: 'padding-left:1.2mm' }));

    // 4) penerima + alamat (tinggi tetap -> alamat panjang diperkecil, tidak mendorong blok lain)
    P.push(T('b', 6.6, 39.1, 63, 3.0, 'Penerima: ' + o.rLine, { fs: 2.2, fit: 'w', min: 0.6 }));
    P.push(T('ser b wrap', 6.6, 42.4, 63, 16.0, o.addr, { fs: 2.5, lh: '1.3', fit: 'h', min: 0.65 }));

    // 5) pengirim
    P.push(T('', 6.6, 59.0, 63, 3.0, 'Pengirim: ' + o.sLine, { fs: 2.2, fit: 'w', min: 0.6 }));
    P.push(T('ser b wrap', 6.6, 62.4, 63, 6.8, o.sRegion, { fs: 2.65, lh: '1.3', fit: 'h', min: 0.6 }));

    // 6) tabel biaya / berat / tanggal
    P.push(VL(22.7, 69.9, 9.0), VL(37.9, 69.9, 4.5), VL(53.3, 69.9, 9.0), HL(22.7, 74.4, 47.4));
    P.push(T('dk c', 6.4, 70.2, 16.2, 2.0, 'BIAYA PENGIRIMAN', { fs: 1.15, fit: 'w', style: 'font-weight:400' }));
    P.push(T('c ser', 6.4, 72.4, 16.2, 3.6, o.fee, { fs: 2.7, fit: 'w' }));
    P.push(T('c ser', 6.4, 76.0, 16.2, 2.6, 'Sudah Termasuk PPN', { fs: 1.2, fit: 'w' }));
    P.push(T('c ser', 22.9, 70.1, 14.8, 4.2, o.pay, { fs: 2.4, fit: 'w' }));
    P.push(T('c ser', 38.1, 70.1, 15.0, 4.2, o.weight, { fs: 2.4, fit: 'w' }));
    P.push(T('c ser', 53.5, 70.1, 16.4, 4.2, 'Cetak:' + o.cetak, { fs: 2.1, fit: 'w' }));
    P.push(T('ser', 23.2, 74.6, 30.0, 4.1, 'Order No. ' + o.orderNo, { fs: 2.2, fit: 'w' }));
    P.push(T('c ser', 53.5, 74.6, 16.4, 4.1, 'Exp :' + o.exp, { fs: 2.1, fit: 'w' }));

    // 7) notes + QR + syarat & ketentuan
    P.push(T('wrap', 6.4, 79.8, 44.5, 9.2, 'Notes: ' + o.notes, { fs: 2.2, lh: '1.25', fit: 'h', min: 0.6 }));
    if (CONFIG.QR) {
      const q = qrSvg(String(CONFIG.QR_PAYLOAD(o)), { maxW: 16.2, dpi });
      if (q) P.push(IMG(52.6 + (16.2 - q.w) / 2, 81.2, q));
    }
    const C = CONFIG.COMPANY;
    P.push(LINES(['Syarat dan ketentuan pengiriman dilihat pada website...', C.line1, C.line2, C.line3], 6.4, 90.2, 44.5, 2.3, 1.7));

    // 8) garis sobek + stub "Lembar Pengirim"
    P.push(`<div class="tear" style="top:101.6mm"></div>`);
    const b2 = code128Svg(wb, { maxW: 52, h: 4.4, quiet: 6, dpi });
    P.push(IMG(49.3 - b2.w / 2, 104.5, b2));
    P.push(T('c b', 24.0, 109.0, 50.6, 3.4, wb, { fs: 2.8, ls: 0.12, fit: 'w' }));
    P.push(T('', 0.8, 113.1, 74.4, 3.1, 'Pengirim: ' + o.sLine, { fs: 2.5, fit: 'w', min: 0.6 }));
    P.push(T('', 0.8, 116.4, 74.4, 3.1, 'Penerima: ' + o.rLine, { fs: 2.5, fit: 'w', min: 0.6 }));
    P.push(T('ser b wrap', 0.8, 119.9, 74.4, 6.0, o.addr, { fs: 2.0, lh: '1.25', fit: 'h', min: 0.8 }));
    P.push(HL(0, 126.3, 76));

    P.push(VL(27.5, 126.3, 23.3));
    P.push(T('c b', 0.2, 128.6, 27.1, 3.8, 'TOTAL BIAYA', { fs: 3.8, fit: 'w' }));
    P.push(T('c b', 0.2, 133.2, 27.1, 4.2, o.fee, { fs: 3.5, fit: 'w' }));
    P.push(T('c', 0.2, 137.6, 27.1, 3.0, 'Sudah Termasuk PPN', { fs: 2.6, fit: 'w' }));
    P.push(T('dk c', 0, 143.5, 27.5, 6.1, 'Lembar Pengirim', { fs: 2.6, fit: 'w' }));

    P.push(T('', 28.4, 126.7, 18.0, 3.0, `Qty: ${o.qty} PCS`, { fs: 2.3, fit: 'w' }));
    P.push(T('', 47.8, 126.7, 27.6, 3.0, o.goods, { fs: 2.3, fit: 'w' }));
    P.push(HL(27.5, 129.7, 48.5));
    P.push(T('wrap', 28.4, 130.1, 47.0, 9.0, 'Notes: ' + o.notes, { fs: 2.2, lh: '1.25', fit: 'h', min: 0.6 }));
    P.push(HL(27.5, 139.3, 48.5));
    P.push(T('', 28.4, 139.6, 23.8, 2.9, 'Cetak: ' + o.cetak, { fs: 2.0, fit: 'w' }));
    P.push(VL(52.6, 139.3, 3.3));
    P.push(T('', 53.4, 139.6, 22.4, 2.9, 'Exp :' + o.exp, { fs: 2.0, fit: 'w' }));
    P.push(HL(27.5, 142.6, 48.5));
    P.push(LINES([`Syarat dan ketentuan pengiriman dilihat pada website ${C.url}`, C.line1, C.line2], 28.4, 143.1, 47.0, 2.3, 1.7));

    // 9) nomor resi vertikal di tepi kiri/kanan (dibaca atas -> bawah di kedua sisi, seperti desain.pdf)
    const segs = [0, 1, 2, 3].map(i => `<i style="left:${i * 20}mm">${esc(wb)}</i>`).join('');
    P.push(`<div class="a vt" style="left:6mm;top:8.2mm;width:80mm;height:2.5mm;font-size:2mm;line-height:2.5mm;transform:rotate(90deg)">${segs}</div>`);
    P.push(`<div class="a vt" style="left:73mm;top:8.2mm;width:80mm;height:2.5mm;font-size:2mm;line-height:2.5mm;transform:rotate(90deg)">${segs}</div>`);

    return `<div class="page">${P.join('')}</div>`;
  }

  function buildDocument(labels) {
    return `<!doctype html><html><head><meta charset="utf-8"><title>Label ${labels.length} resi</title><style>${LABEL_CSS}</style></head><body>${labels.map(renderLabel).join('')}</body></html>`;
  }
  // ==== END RENDER ====

  // ---------- hook XHR / fetch (di window halaman) ----------
  function headersToObj(h) {
    const o = {};
    if (!h) return o;
    try {
      if (Array.isArray(h)) h.forEach(([k, v]) => { o[String(k).toLowerCase()] = String(v); });
      else if (typeof h.forEach === 'function') h.forEach((v, k) => { o[String(k).toLowerCase()] = String(v); });
      else Object.keys(h).forEach(k => { o[k.toLowerCase()] = String(h[k]); });
    } catch (_) { /* abaikan */ }
    return o;
  }

  function captureAuth(url, headers) {
    if (!onTarget() || CONFIG.BLOCK_RE.test(String(url))) return;
    const keys = Object.keys(headers);
    if (!keys.some(k => CONFIG.AUTH_HINTS.includes(k))) return;
    const keep = {};
    keys.forEach(k => { if (!CONFIG.SKIP_HEADERS.includes(k) && !k.startsWith('sec-')) keep[k] = headers[k]; });
    state.auth = { headers: keep, at: Date.now(), url: String(url).split('?')[0] };
  }

  function checkAuthError(url, status, json) {
    if (!json || typeof json !== 'object' || Array.isArray(json)) return false;
    const code = json.code ?? json.errCode ?? json.errorCode ?? json.err_code ?? json.status ?? json.ret;
    if (String(code) === '40001' || status === 401) {
      state.lastError = {
        code: String(code ?? status),
        msg: String(json.msg ?? json.message ?? json.errMsg ?? ''),
        url: String(url).split('?')[0],
        at: Date.now(),
      };
      return true;
    }
    return false;
  }

  // Cetak massal mengirim resi satu per satu atau sekaligus: tunggu sampai 2,5 dtk tidak ada data baru.
  const batch = new Set();
  let batchTimer = 0;

  function queuePrinted(node, depth = 0) {
    if (!node || typeof node !== 'object' || depth > 6) return;
    if (!Array.isArray(node)) {
      const flat = flatten(node);
      const wb = pickWaybillFrom(flat);
      if (wb && pickKey(flat, CONFIG.FIELD_MAP.rAddr)) {
        batch.add(wb);
        clearTimeout(batchTimer);
        batchTimer = setTimeout(showBatch, 2500);
      }
    }
    Object.values(node).forEach(v => queuePrinted(v, depth + 1));
  }

  function showBatch() {
    if (!ui.ta) return;
    if (busy) { batchTimer = setTimeout(showBatch, 500); return; }
    const before = ui.ta.value;
    ui.ta.value = Array.from(batch).join('\n');
    batch.clear();
    run('preview');
    ui.ta.value = before;
  }

  function processResponse(url, status, body) {
    if (!onTarget() || CONFIG.BLOCK_RE.test(String(url))) return;
    let json = body;
    if (typeof body === 'string') {
      const t = body.trim();
      if (!t || (t[0] !== '{' && t[0] !== '[')) return;
      try { json = JSON.parse(t); } catch (_) { return; }
    }
    if (!json || typeof json !== 'object') return;
    if (checkAuthError(url, status, json)) return;
    const n = harvest(json);
    if (n > 0 && pdfOnly && /print/i.test(String(url))) queuePrinted(json);
    if (n > 0) {
      state.lastHarvestAt = Date.now();
      state.lastError = null;
      dbg('harvest', n, 'record dari', String(url).split('?')[0]);
    }
  }

  // ---------- mode "PDF saja": tahan perintah ke layanan cetak lokal (C-Lodop) ----------
  const PDF_KEY = 'yoyiLblPdfOnly';
  let pdfOnly = false;
  try { pdfOnly = W.localStorage.getItem(PDF_KEY) === '1'; } catch (_) { /* abaikan */ }
  const LOCAL_PRINT_RE = /\/\/(127\.0\.0\.1|localhost)(:\d+)?\/(c_webskt|c_dopost)/i;
  const blockPrint = url => pdfOnly && onTarget() && LOCAL_PRINT_RE.test(String(url));

  function installHooks() {
    const ws = W.WebSocket && W.WebSocket.prototype;
    if (ws && !ws.__yoyiLbl) {
      const wsSend = ws.send;
      ws.send = function () {
        if (blockPrint(this.url)) return undefined;
        return wsSend.apply(this, arguments);
      };
      ws.__yoyiLbl = true;
    }

    const proto = W.XMLHttpRequest && W.XMLHttpRequest.prototype;
    if (proto && !proto.__yoyiLbl) {
      const open = proto.open, setH = proto.setRequestHeader, send = proto.send;
      proto.open = function (method, url) {
        try { this.__yl = { method: String(method || 'GET'), url: String(url), headers: {} }; } catch (_) { /* abaikan */ }
        return open.apply(this, arguments);
      };
      proto.setRequestHeader = function (k, v) {
        try { if (this.__yl) this.__yl.headers[String(k).toLowerCase()] = String(v); } catch (_) { /* abaikan */ }
        return setH.apply(this, arguments);
      };
      proto.send = function () {
        const meta = this.__yl;
        if (meta && blockPrint(meta.url)) return undefined;
        if (meta) {
          try {
            captureAuth(meta.url, meta.headers);
            this.addEventListener('load', () => {
              try {
                const body = (this.responseType === '' || this.responseType === 'text') ? this.responseText
                  : (this.responseType === 'json' ? this.response : null);
                if (this.responseType === 'arraybuffer') processResponse(meta.url, this.status, new TextDecoder().decode(this.response));
                else if (this.responseType === 'blob') this.response.text().then(t => processResponse(meta.url, this.status, t)).catch(() => {});
                else processResponse(meta.url, this.status, body);
              } catch (e) { dbg('xhr load', e); }
            });
          } catch (_) { /* abaikan */ }
        }
        return send.apply(this, arguments);
      };
      proto.__yoyiLbl = true;
    }

    if (typeof W.fetch === 'function' && !W.fetch.__yoyiLbl) {
      const orig = W.fetch;
      const hooked = function (input, init) {
        let url = '';
        try {
          url = typeof input === 'string' ? input : ((input && input.url) || '');
          captureAuth(url, headersToObj((init && init.headers) || (input && input.headers)));
        } catch (_) { /* abaikan */ }
        const p = orig.apply(this, arguments);
        try {
          p.then(res => {
            try { res.clone().text().then(t => processResponse(url, res.status, t)).catch(() => {}); } catch (_) { /* abaikan */ }
          }).catch(() => {});
        } catch (_) { /* abaikan */ }
        return p;
      };
      hooked.__yoyiLbl = true;
      W.fetch = hooked;
    }
  }

  function explainAuthError(e) {
    const err = e || state.lastError || {};
    return [
      `Server menolak request dengan kode ${err.code || '40001'}${err.msg ? ` ("${err.msg}")` : ''}.`,
      'Artinya tanda tangan/token (tmpSign, authToken, ts) yang dikirim tidak valid atau sudah kedaluwarsa.',
      'Skrip ini tidak membuat tmpSign sendiri: tanda tangan itu dihitung frontend situs untuk tiap request, dan skrip tidak mencoba menembusnya.',
      'Yang bisa dilakukan:',
      '1) Klik "Cari" lagi di halaman agar frontend mengirim request bertanda tangan baru (datanya otomatis tertangkap).',
      '2) Bila sesi habis, muat ulang halaman / login ulang.',
      '3) Matikan CONFIG.DETAIL_API bila signing server terikat per request.',
    ].join('\n');
  }

  // Panggilan API opsional (default mati). Memakai header yang tertangkap apa adanya.
  async function callDetailApi(spec, wb) {
    const a = state.auth;
    if (!a.at) throw new Error('Belum ada header auth tertangkap. Klik "Cari" di halaman dulu agar frontend mengirim request bertanda tangan.');
    const headers = Object.assign({ 'content-type': 'application/json' }, a.headers);
    const res = await W.fetch(spec.url, {
      method: spec.method || 'POST',
      headers,
      body: spec.body ? JSON.stringify(spec.body(wb)) : undefined,
      credentials: 'include',
    });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch (_) { throw new Error(`Respons bukan JSON (HTTP ${res.status}).`); }
    if (checkAuthError(spec.url, res.status, json)) { const e = new Error(explainAuthError()); e.auth = true; throw e; }
    harvest(json);
  }

  async function fetchMissing(missing) {
    const left = [];
    for (let i = 0; i < missing.length; i++) {
      try {
        await callDetailApi(CONFIG.DETAIL_API, missing[i]);
      } catch (e) {
        if (e.auth) { setMsg(e.message, 'err'); return missing.slice(i).filter(w => !state.store.has(w)); }
        dbg('detail gagal', missing[i], e.message);
        left.push(missing[i]);
      }
      if (!state.store.has(missing[i]) && !left.includes(missing[i])) left.push(missing[i]);
      await new Promise(r => setTimeout(r, 200));
    }
    return left;
  }

  // ---------- fit teks + iframe cetak ----------
  function fitAll(doc) {
    const win = doc.defaultView;
    for (const e of doc.querySelectorAll('[data-fit]')) {
      const mode = e.getAttribute('data-fit');
      const base = parseFloat(win.getComputedStyle(e).fontSize);
      const min = base * (parseFloat(e.getAttribute('data-min')) || 0.55);
      const over = () => (mode === 'w' ? e.scrollWidth > e.clientWidth + 0.5 : e.scrollHeight > e.clientHeight + 0.5);
      let fs = base, guard = 80;
      while (over() && fs > min && guard-- > 0) { fs *= 0.96; e.style.fontSize = fs + 'px'; }
    }
  }

  function makeFrame(html, visible, host) {
    const f = document.createElement('iframe');
    f.setAttribute('data-yoyi-lbl', '1');
    f.style.cssText = visible
      ? 'flex:1;width:100%;border:0;background:#6b7280'
      : 'position:fixed;left:-10000px;top:0;width:76mm;height:150mm;border:0;opacity:0;pointer-events:none';
    return new Promise((resolve, reject) => {
      f.addEventListener('load', async () => {
        try {
          const doc = f.contentDocument;
          if (doc.fonts && doc.fonts.ready) await doc.fonts.ready;
          fitAll(doc);
          resolve(f);
        } catch (e) { reject(e); }
      }, { once: true });
      f.srcdoc = html;
      (host || document.body).appendChild(f);
    });
  }

  function printFrame(f, temp) {
    const w = f.contentWindow;
    w.focus();
    if (temp) {
      w.addEventListener('afterprint', () => setTimeout(() => f.remove(), 500), { once: true });
      setTimeout(() => f.remove(), 300000);
    }
    setTimeout(() => w.print(), 60);
  }

  // ---------- UI ----------
  const ui = {};
  let busy = false;

  function el(tag, props = {}, kids = []) {
    const e = document.createElement(tag);
    for (const k of Object.keys(props)) {
      const v = props[k];
      if (k === 'style') e.style.cssText = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v);
    }
    kids.forEach(c => e.appendChild(c));
    return e;
  }

  function setMsg(text, kind = 'info') {
    if (!ui.msg) return;
    const colors = { ok: '#047857', err: '#b91c1c', warn: '#b45309', info: '#374151' };
    ui.msg.style.color = colors[kind] || colors.info;
    ui.msg.textContent = text;
    if (kind === 'err' || kind === 'warn') alert(text);
  }

  function authSummary() {
    const a = state.auth;
    if (!a.at) return 'Auth: belum tertangkap (klik "Cari" di halaman)';
    const age = Math.round((Date.now() - a.at) / 1000);
    const names = Object.keys(a.headers).filter(k => CONFIG.AUTH_HINTS.includes(k));
    return `Auth: tertangkap ${age} dtk lalu (${names.join(', ') || '-'})`;
  }

  function coverageLines(flat) {
    const out = [];
    for (const k of Object.keys(CONFIG.FIELD_MAP)) {
      const key = pickKey(flat, CONFIG.FIELD_MAP[k]);
      out.push(`${key ? 'OK ' : '-- '} ${k}${key ? '  <- ' + key : ''}`);
    }
    return out;
  }

  function diagnosticsText() {
    const L = [];
    L.push(`== Diagnostik YOYI Label v${VERSION} ==`);
    L.push(`Rute: ${location.pathname}${location.hash}`);
    L.push(authSummary());
    L.push(`Nama header auth (tanpa nilai): ${Object.keys(state.auth.headers).join(', ') || '-'}`);
    if (state.lastError) L.push(`Error terakhir: ${state.lastError.code} ${state.lastError.msg} @ ${state.lastError.url}`);
    L.push(`Resi di cache: ${state.store.size}`);
    const first = state.store.values().next().value;
    if (first) {
      L.push('', 'Nama field sampel (tanpa nilai):', Object.keys(first).join(', '), '', 'Cakupan pemetaan FIELD_MAP:');
      L.push(...coverageLines(first));
    } else {
      L.push('', 'Belum ada data order tertangkap. Klik "Cari" di halaman, lalu buka Diagnostik lagi.');
    }
    return L.join('\n');
  }

  function showText(title, text) {
    const ov = el('div', { style: 'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center' });
    const box = el('div', { style: 'background:#fff;border-radius:8px;padding:12px;width:min(640px,92vw);max-height:84vh;display:flex;flex-direction:column;gap:8px;font:13px Arial' });
    const ta = el('textarea', { readonly: 'readonly', style: 'width:100%;height:50vh;font:12px/1.35 Consolas,monospace;box-sizing:border-box' });
    ta.value = text;
    const row = el('div', { style: 'display:flex;gap:8px;justify-content:flex-end' }, [
      el('button', { type: 'button', text: 'Salin', style: 'padding:4px 12px', onclick: () => { ta.select(); try { navigator.clipboard.writeText(text); } catch (_) { document.execCommand('copy'); } } }),
      el('button', { type: 'button', text: 'Tutup', style: 'padding:4px 12px', onclick: () => ov.remove() }),
    ]);
    box.appendChild(el('b', { text: title }));
    box.appendChild(ta);
    box.appendChild(row);
    ov.appendChild(box);
    document.body.appendChild(ov);
  }

  function closePreview() {
    const ov = document.getElementById('yoyi-lbl-ov');
    if (ov) ov.remove();
  }

  async function openPreview(html, count) {
    closePreview();
    const ov = el('div', { id: 'yoyi-lbl-ov', style: 'position:fixed;inset:0;z-index:2147483646;display:flex;flex-direction:column;background:#111' });
    const bar = el('div', { style: 'display:flex;gap:8px;align-items:center;padding:8px 12px;background:#1f2937;color:#fff;font:13px Arial' });
    bar.appendChild(el('span', { text: `Pratinjau: ${count} label (76 x 150 mm)`, style: 'flex:1' }));
    // tombol dibuat SEBELUM iframe dimuat, supaya selalu ada walau pemuatan pratinjau macet/gagal
    let frame = null;
    const printBtn = el('button', { type: 'button', text: 'Cetak / Simpan PDF', style: 'padding:5px 12px;background:#dc2626;color:#fff;border:0;border-radius:4px;cursor:pointer',
      onclick: () => {
        const f = frame || ov.querySelector('iframe');
        if (f) printFrame(f, false);
      } });
    bar.appendChild(printBtn);
    bar.appendChild(el('button', { type: 'button', text: 'Tutup', style: 'padding:5px 12px;background:#e5e7eb;color:#111;border:0;border-radius:4px;cursor:pointer', onclick: closePreview }));
    ov.appendChild(bar);
    document.body.appendChild(ov);
    frame = await makeFrame(html, true, ov);
  }

  function parseManual(text) {
    return uniq(String(text || '').toUpperCase().match(CONFIG.WAYBILL_SCAN_RE) || []);
  }

  // textContent menyambung teks antar-sel tanpa pemisah ("...2998ID2612..."), sehingga \b gagal -> gabungkan per node teks.
  function rowText(r) {
    const walker = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
    const parts = [];
    while (walker.nextNode()) parts.push(walker.currentNode.nodeValue);
    return parts.join(' ');
  }

  function checkedRowWaybills() {
    const out = [];
    document.querySelectorAll('tr, [role="row"], .el-table__row, .ant-table-row').forEach(r => {
      if (r.closest('thead, .el-table__header-wrapper, .ant-table-thead') || r.querySelector('th')) return;
      const on = r.querySelector('input[type="checkbox"]:checked, .el-checkbox.is-checked, .ant-checkbox-checked, .ant-checkbox-wrapper-checked, [aria-checked="true"]');
      if (!on) return;
      const m = rowText(r).toUpperCase().match(CONFIG.WAYBILL_SCAN_RE);
      if (m) out.push(...m);
    });
    return uniq(out);
  }

  async function run(mode) {
    if (busy) return;
    busy = true;
    try {
      if (!onTarget()) { setMsg('Halaman ini bukan Order Query.', 'warn'); return; }
      const manual = parseManual(ui.ta.value);
      const wbs = manual.length ? manual : checkedRowWaybills();
      if (!wbs.length) {
        setMsg('Tidak ada resi. Centang baris di tabel (yang memuat nomor resi) atau tempel resi di kotak teks.', 'warn');
        return;
      }
      const noDetail = w => !state.store.has(w) || !pickKey(state.store.get(w), CONFIG.FIELD_MAP.rAddr);
      let missing = wbs.filter(noDetail);
      if (missing.length && CONFIG.DETAIL_API) missing = await fetchMissing(missing);
      missing = wbs.filter(noDetail);
      const ready = wbs.filter(w => !noDetail(w));
      if (!ready.length) {
        const why = state.lastError ? explainAuthError() : 'Detail resi belum tertangkap.\n\nJeda dulu antrean printer di Windows, klik Lainnya > Cetak Ulang pada resi itu, batalkan job di antrean, lalu klik "Cetak PDF" lagi.';
        setMsg(why, 'err');
        return;
      }
      if (missing.length && !confirm(`${missing.length} dari ${wbs.length} resi belum ada detailnya (alamat) dan akan dilewati:\n${missing.slice(0, 8).join(', ')}${missing.length > 8 ? ' ...' : ''}\n\nLanjut cetak ${ready.length} resi?`)) return;

      const now = new Date();
      const labels = ready.map(w => toLabel(state.store.get(w), now));
      const html = buildDocument(labels);

      const emptyCols = [];
      const sample = state.store.get(ready[0]);
      for (const k of ['sortCode', 'rName', 'rAddr', 'sName', 'weight', 'fee', 'orderNo', 'service']) {
        if (!pickKey(sample, CONFIG.FIELD_MAP[k])) emptyCols.push(k);
      }
      const warn = emptyCols.length ? `\nField belum terpetakan: ${emptyCols.join(', ')} (lihat Diagnostik).` : '';
      if (mode === 'preview') {
        await openPreview(html, labels.length);
        setMsg(`Pratinjau ${labels.length} label.${warn}`, emptyCols.length ? 'warn' : 'ok');
      } else {
        const f = await makeFrame(html, false);
        printFrame(f, true);
        setMsg(`Dialog cetak dibuka untuk ${labels.length} label. Pilih "Save as PDF" untuk 1 file PDF.${warn}`, emptyCols.length ? 'warn' : 'ok');
      }
    } catch (e) {
      setMsg('Gagal: ' + (e && e.message ? e.message : e), 'err');
      dbg(e);
    } finally {
      busy = false;
    }
  }

  function buildUI() {
    if (!document.body || document.getElementById('yoyi-lbl-panel')) return;
    const btn = (t, fn, bg) => el('button', {
      type: 'button', text: t, onclick: fn,
      style: `flex:1;padding:5px 6px;border:0;border-radius:4px;color:#fff;background:${bg};font:12px Arial;cursor:pointer`,
    });
    ui.auth = el('div', { style: 'font-size:11px;color:#374151;margin-bottom:4px' });
    ui.cache = el('div', { style: 'font-size:11px;color:#374151;margin-bottom:6px' });
    ui.ta = el('textarea', {
      rows: '3',
      placeholder: 'Resi manual (opsional): satu per baris / dipisah koma. Kosong = pakai baris yang dicentang di tabel.',
      style: 'width:100%;box-sizing:border-box;font:12px Arial;resize:vertical',
    });
    ui.msg = el('div', { style: 'font-size:11px;line-height:1.35;white-space:pre-wrap;max-height:140px;overflow:auto;margin-top:6px' });
    ui.body = el('div', { style: 'padding:8px' }, [
      ui.auth, ui.cache, ui.ta,
      el('div', { style: 'display:flex;gap:6px;margin-top:6px' }, [
        btn('Pratinjau', () => run('preview'), '#2563eb'),
        btn('Cetak PDF', () => run('print'), '#dc2626'),
        btn('Diagnostik', () => showText('Diagnostik', diagnosticsText()), '#6b7280'),
      ]),
      ui.msg,
    ]);
    const head = el('div', {
      text: 'Label 76x150 (YOYI)',
      style: 'padding:6px 8px;background:#111827;color:#fff;font:bold 12px Arial;cursor:pointer;border-radius:8px 8px 0 0',
      onclick: () => { ui.body.style.display = ui.body.style.display === 'none' ? '' : 'none'; },
    });
    ui.panel = el('div', {
      id: 'yoyi-lbl-panel',
      style: 'position:fixed;right:12px;bottom:12px;z-index:2147483645;width:290px;background:#fff;border:1px solid #9ca3af;border-radius:8px;box-shadow:0 4px 14px rgba(0,0,0,.3);font:12px Arial',
    }, [head, ui.body]);
  }

  // tombol "PDF saja" di toolbar, di sebelah "Print AWB" / "Cetak massal"
  function mountToolbarButton() {
    const old = document.getElementById('yoyi-pdf-only-btn');
    if (!onTarget()) { if (old) old.remove(); return; }
    if (old) return;
    const anchor = Array.from(document.querySelectorAll('button, [role="button"]'))
      .find(b => /cetak\s*massal|print\s*awb/i.test((b.textContent || '').trim()));
    if (!anchor || !anchor.parentElement) return;
    // sakelar geser tanpa tulisan: hijau = PDF saja aktif, abu-abu = cetak normal
    const knob = el('span', {});
    const track = el('span', {}, [knob]);
    const label = el('span', { text: 'Cetak PDF saja' });
    const mode = el('button', { id: 'yoyi-pdf-only-btn', type: 'button', role: 'switch' }, [track, label]);
    const paint = () => {
      mode.title = pdfOnly ? 'PDF saja: AKTIF (printer ditahan)' : 'PDF saja: mati (cetak normal)';
      mode.setAttribute('aria-label', mode.title);
      mode.setAttribute('aria-checked', String(pdfOnly));
      // kotak mengikuti ukuran dan warna tombol di sebelahnya
      const c = getComputedStyle(anchor);
      mode.style.cssText = `display:inline-flex;align-items:center;gap:8px;margin-left:8px;padding:0 14px;height:${c.height};border:0;border-radius:${c.borderRadius};background-color:${c.backgroundColor};color:${c.color};font-family:${c.fontFamily};font-size:${c.fontSize};font-weight:${c.fontWeight};cursor:pointer;vertical-align:middle`;
      track.style.cssText = `position:relative;display:inline-block;width:32px;height:16px;border-radius:8px;background:${pdfOnly ? '#fff' : 'rgba(0,0,0,.3)'};transition:background .2s`;
      knob.style.cssText = `position:absolute;top:2px;left:${pdfOnly ? 18 : 2}px;width:12px;height:12px;border-radius:50%;background:${pdfOnly ? '#16a34a' : '#fff'};transition:left .2s`;
    };
    mode.addEventListener('click', () => {
      pdfOnly = !pdfOnly;
      batch.clear();
      clearTimeout(batchTimer);
      try { W.localStorage.setItem(PDF_KEY, pdfOnly ? '1' : '0'); } catch (_) { /* abaikan */ }
      paint();
    });
    paint();
    anchor.insertAdjacentElement('afterend', mode);
  }

  function syncUI() {
    if (!document.body) return;
    mountToolbarButton();
    if (!ui.panel) buildUI();
    if (!ui.panel) return;
    const show = onTarget();
    ui.panel.style.display = show && !document.getElementById('yoyi-pdf-only-btn') ? '' : 'none';
    if (!show) return;
    ui.auth.textContent = authSummary();
    ui.cache.textContent = `Resi tertangkap: ${state.store.size}` + (state.lastError ? '  | ⚠ 40001 (lihat pesan)' : '');
    if (state.lastError && !busy && ui.msg && !ui.msg.textContent) setMsg(explainAuthError(), 'err');
  }

  // ---------- init ----------
  installHooks();
  const boot = () => { buildUI(); syncUI(); setInterval(syncUI, 800); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  if (CONFIG.DEBUG) W.__yoyiLabelDebug = { toLabel, renderLabel, buildDocument, store: state.store };
})();