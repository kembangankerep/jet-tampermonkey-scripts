// ==UserScript==
// @name         JMS ke Sheets Auto AWB
// @namespace    https://jms.jntexpress.id/
// @version      1.3
// @updateURL    https://raw.githubusercontent.com/kembangankerep/jet-tampermonkey-scripts/main/jms-ke-sheets-auto-awb.user.js
// @downloadURL  https://raw.githubusercontent.com/kembangankerep/jet-tampermonkey-scripts/main/jms-ke-sheets-auto-awb.user.js
// @description  Otomatis membaca Bagging, Total AWB, dan Gateway dari JMS lalu mengirim ke Google Sheets.
// @match        https://jms.jntexpress.id/*
// @grant        GM_xmlhttpRequest
// @grant        GM_setClipboard
// @connect      script.google.com
// @connect      script.googleusercontent.com
// ==/UserScript==

(function () {
  "use strict";

  const WEB_APP_URL = "https://script.google.com/macros/s/AKfycbyjoHYO4nWR0M_M-Uh5yHhWMsS7JxwhXL7oBqNu-OZA05PoUVSSHNhazktkc8nRmlhF/exec";

  let lastCommittedSignature = "";
  let debounceTimer = null;

  function showJmsBadge(text, bg = "#1e8e3e") {
    let toast = document.getElementById("jms-reader-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "jms-reader-toast";
      Object.assign(toast.style, {
        position: "fixed",
        top: "70px",
        right: "20px",
        bottom: "auto",
        background: bg,
        color: "#fff",
        padding: "10px 16px",
        borderRadius: "6px",
        fontSize: "13px",
        fontWeight: "bold",
        zIndex: "2147483647",
        boxShadow: "0 2px 6px rgba(0,0,0,0.2)",
        pointerEvents: "none"
      });
      document.body.appendChild(toast);
    }

    toast.style.background = bg;
    toast.textContent = text;
    toast.style.display = "block";
    clearTimeout(window.jmsReaderToastTimer);
    window.jmsReaderToastTimer = setTimeout(() => {
      toast.style.display = "none";
    }, 3000);
  }

  function extractCurrentBaggingData() {
    const bodyText = document.body ? document.body.innerText || "" : "";
    if (!bodyText) return null;

    const bagMatch = bodyText.match(/Nomor Bagging\s*[：:]\s*([A-Z]{1,3}\d+)/i);
    if (!bagMatch) return null;
    const bagging = bagMatch[1].trim().toUpperCase();

    const gatewayMatch = bodyText.match(/Dikirim ke\s*[【\[]\s*([A-Z0-9_]+)\s*[】\]]/i);
    const gateway = gatewayMatch ? gatewayMatch[1].trim().toUpperCase() : "";

    const sectionMatch = bodyText.match(
      /Informasi Bagian Internal\s*[（(](\d+)[）)]\s*([\s\S]*?)(?=Alur Scan|Informasi Penerbangan|$)/i
    );
    if (!sectionMatch) return null;

    const headerCount = Number(sectionMatch[1]);
    const rawListText = sectionMatch[2] || "";
    const awbTokens = rawListText.match(/\b[A-Z]{2}\d{8,}\b/g) || [];
    const uniqueAwbs = [...new Set(awbTokens)];

    if (uniqueAwbs.length > 0 && uniqueAwbs.length !== headerCount) {
      return null;
    }

    return {
      bagging,
      count: String(headerCount),
      gateway,
      firstAwb: uniqueAwbs[0] || ""
    };
  }

  function sendToSheets(payload) {
    GM_xmlhttpRequest({
      method: "POST",
      url: WEB_APP_URL,
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      data: JSON.stringify(payload),
      onload: function (response) {
        try {
          const res = JSON.parse(response.responseText || "{}");
          if (res.ok && res.updated > 0) {
            showJmsBadge(
              `Tersimpan ke Sheets: ${payload.bagging} → ${payload.count}${payload.gateway ? " (" + payload.gateway + ")" : ""}`,
              "#1e8e3e"
            );
          } else {
            showJmsBadge(
              `Terbaca ${payload.bagging} (${payload.count}) — belum ada di kolom C Sheets`,
              "#e37400"
            );
          }
        } catch (e) {
          showJmsBadge(`Gagal baca respons Sheets (${payload.bagging})`, "#d93025");
        }
      },
      onerror: function () {
        showJmsBadge(`Gagal kirim ke Sheets (${payload.bagging}: ${payload.count})`, "#d93025");
      }
    });
  }

  function syncIfReady(force = false) {
    const data = extractCurrentBaggingData();
    if (!data) return;

    const signature = `${data.bagging}|${data.count}|${data.gateway}|${data.firstAwb}`;
    if (!force && signature === lastCommittedSignature) return;

    lastCommittedSignature = signature;

    if (typeof GM_setClipboard === "function") {
      try {
        GM_setClipboard(data.count);
      } catch (e) {}
    }

    showJmsBadge(`Mengirim ${data.bagging} → ${data.count}...`, "#1a73e8");
    sendToSheets({
      bagging: data.bagging,
      count: data.count,
      gateway: data.gateway
    });
  }

  const observer = new MutationObserver(() => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => syncIfReady(false), 450);
  });

  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }
})();