"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// receipt.js — receipt photos/PDFs (Drive upload) and on-device OCR receipt scanning.
  // ======================= receipt images (Google mode, online-only) =======================
  const receiptMode = () => currentMode() === "google";

  function receiptFileName(date, amount, item, id, blob) {
    const safe = String(item || "receipt").replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "receipt";
    const tail = String(id || "").replace(/[^a-z0-9]/gi, "").slice(-8) || Date.now().toString(36);
    const ext = blob && /pdf/i.test(blob.type || "") ? ".pdf" : ".jpg";
    return (date || todayISO()) + "_" + Number(amount || 0).toFixed(2) + "_" + safe + "_" + tail + ext;
  }

  // Shrinks a chosen photo to at most 1600px on the long edge and re-encodes it as JPEG (~150-400KB).
  function compressReceiptImage(file) {
    return new Promise((resolve, reject) => {
      if (!file || (!/^image\//i.test(file.type || "") && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name || ""))) {
        reject(new Error("Please choose an image file."));
        return;
      }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          if (!w || !h) throw new Error("That image is empty.");
          const scale = Math.min(1, RECEIPT_MAX_EDGE / Math.max(w, h));
          const cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
          const cv = document.createElement("canvas");
          cv.width = cw; cv.height = ch;
          const ctx = cv.getContext("2d");
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, cw, ch);
          ctx.drawImage(img, 0, 0, cw, ch);
          cv.toBlob(blob => {
            URL.revokeObjectURL(url);
            if (blob) resolve(blob);
            else reject(new Error("Could not process that image."));
          }, "image/jpeg", 0.75);
        } catch (err) {
          URL.revokeObjectURL(url);
          reject(err);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Couldn't read that image. Try a JPEG or PNG photo."));
      };
      img.src = url;
    });
  }

  // Receipt status lives in the dock (camera button + status line) for the entry currently on screen.
  function updateReceiptButton_() {
    const btn = $("receiptBtn"), st = $("receiptStatus"), txt = $("receiptStatusText"), stop = $("receiptStopBtn");
    if (!btn) return;
    const on = receiptMode();
    const card = on ? (pageCards()[pageIdx] || null) : null;
    if (!on || !card) { btn.hidden = true; if (st) st.hidden = true; return; }
    btn.hidden = false;
    const has = !!(card._receipt && card._receipt.blob);
    const busy = !!(card._receiptBusy || card._scanStatus);
    const off = offline();
    const isErr = !busy && !!card._receiptError && !/^Read/.test(card._receiptError); // OCR success notes stay neutral
    btn.disabled = busy; // attach/scan now work offline (the photo queues for later upload)
    btn.classList.toggle("has-receipt", has);
    btn.classList.toggle("busy", busy);
    btn.classList.toggle("has-error", isErr);
    const badge = $("receiptBadge");
    if (badge) { badge.hidden = !(has || busy); badge.textContent = busy ? "…" : "✓"; }
    const label = busy ? (card._scanStatus || "Preparing receipt…")
      : has ? "Receipt attached — view, replace or remove"
      : "Attach receipt";
    btn.setAttribute("aria-label", label);
    btn.title = label;
    if (st && txt) {
      let msg = "";
      if (busy) msg = card._scanStatus || "Preparing receipt…";
      else if (card._receiptError) msg = card._receiptError;
      st.hidden = !msg;
      st.className = "receipt-status" + (isErr ? " err" : "");
      txt.textContent = msg;
      if (stop) stop.hidden = !(card._scanStatus && !off);
    }
  }

  function refreshCardReceipt_(card) {
    if (card) card.dataset.receipt = (card._receipt && card._receipt.blob) ? "1" : "";
    updateReceiptButton_();
  }

  function syncReceiptControls_() {
    pageCards().forEach(refreshCardReceipt_);
    updateReceiptButton_();
  }

  function stopCardReceiptScan(card) {
    if (!card) return;
    card._scanSeq = (card._scanSeq || 0) + 1;
    card._receiptBusy = false;
    card._scanStatus = "";
    card._receiptError = "Scan stopped — enter the details manually.";
    refreshCardReceipt_(card);
  }

  function clearCardReceipt(card) {
    if (!card) return;
    if (card._receipt && card._receipt.url) URL.revokeObjectURL(card._receipt.url);
    delete card._receipt;
    delete card._scanned;
    card._receiptError = "";
    card._receiptBusy = false;
    card._scanStatus = "";
    card._scanSeq = (card._scanSeq || 0) + 1;
    refreshCardReceipt_(card);
    if (typeof updateSaveLabel === "function") updateSaveLabel();
  }

  function attachCardReceiptBlob(card, blob) {
    if (card._receipt && card._receipt.url) URL.revokeObjectURL(card._receipt.url);
    const url = URL.createObjectURL(blob);
    card._receipt = { blob: blob, url: url };
    card.dataset.picked = "1";
    card._receiptError = "";
    refreshCardReceipt_(card);
  }

  // Dock camera button: no receipt yet -> OCR/attach prompt; attached -> view / replace / remove sheet.
  let receiptSheetCard = null;
  function onReceiptBtn() {
    const card = pageCards()[pageIdx] || null;
    if (!card || !receiptMode()) return;
    if (card._receiptBusy || card._scanStatus) return;
    if (card._receipt && card._receipt.blob) { openReceiptSheet(card); return; }
    card._receiptError = "";
    refreshCardReceipt_(card);
    openOcrPrompt(card, "gallery");
  }
  function openReceiptSheet(card) {
    receiptSheetCard = card;
    $("receiptSheet").hidden = false;
  }
  function closeReceiptSheet() { $("receiptSheet").hidden = true; receiptSheetCard = null; }
  function receiptView() {
    const c = receiptSheetCard; closeReceiptSheet();
    if (c && c._receipt && c._receipt.url) openReceiptViewer(null, c._receipt.url, c._receipt.blob);
  }
  function receiptReplace() {
    const c = receiptSheetCard; closeReceiptSheet();
    if (!c) return;
    c._receiptError = "";
    refreshCardReceipt_(c);
    openOcrPrompt(c, "gallery");
  }
  function receiptRemove() {
    const c = receiptSheetCard; closeReceiptSheet();
    if (c) clearCardReceipt(c);
  }

  function setCardReceiptFile(card, file) {
    if (!file) return;
    if (!receiptMode()) return;
    card._receiptBusy = true;
    card._receiptError = "";
    refreshCardReceipt_(card);
    prepareReceiptBlob_(file).then(blob => {
      card._receiptBusy = false;
      attachCardReceiptBlob(card, blob);
      refreshCardReceipt_(card);
    }).catch(err => {
      card._receiptBusy = false;
      card._receiptError = err && err.message ? err.message : "Couldn't read that file.";
      refreshCardReceipt_(card);
    });
  }

  // ======================= on-device receipt OCR (PP-OCRv4 via ONNX Runtime Web, in ocr/ppocr/) =======================
  // Detection cost grows with the square of the image dimensions and PP-OCR's detector works
  // well around 1000–1200px. The attached receipt stays at RECEIPT_MAX_EDGE (1600) for
  // readability; OCR gets a smaller working copy so scanning finishes faster.
  const RECEIPT_OCR_MAX_EDGE = 1200;
  let ocrScriptPromise = null, ppOcrPromise = null, ppOcr = null;
  let ocrChain = Promise.resolve();
  let ocrPromptCtx = null; // { card, which } while the scan confirmation is open

  function openOcrPrompt(card, which) {
    if (!receiptMode() || !$("ocrPrompt")) return;
    ocrPromptCtx = { card: card, which: which };
    const used = !!load(K.ocrUsed, false);
    $("ocrPromptTime").textContent = used
      ? "Scanning can take up to 30 seconds on some phones. You can stop it and enter the details manually."
      : "First scan downloads the on-device reader (up to ~40 MB) and can take up to 30 seconds. Later scans are faster.";
    $("ocrPrompt").hidden = false;
    setTimeout(() => { try { $("ocrPromptScan").focus(); } catch (e) {} }, 40);
  }

  function closeOcrPrompt() {
    ocrPromptCtx = null;
    const m = $("ocrPrompt");
    if (m) m.hidden = true;
  }

  function loadPpOcrScript() {
    if (window.PPOCR) return Promise.resolve(window.PPOCR);
    if (ocrScriptPromise) return ocrScriptPromise;
    ocrScriptPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = new URL("ocr/ppocr/ppocr.bundle.js", location.href).href;
      s.async = true;
      s.onload = () => window.PPOCR ? resolve(window.PPOCR) : reject(new Error("OCR library unavailable."));
      s.onerror = () => { ocrScriptPromise = null; reject(new Error("Couldn't load the OCR engine. Check your connection and try again.")); };
      document.head.appendChild(s);
    });
    return ocrScriptPromise;
  }

  function getPpOcr() {
    if (ppOcr) return Promise.resolve(ppOcr);
    if (ppOcrPromise) return ppOcrPromise;
    ppOcrPromise = (async () => {
      const PP = await loadPpOcrScript();
      const base = new URL("ocr/ppocr/", location.href).href;
      const ort = PP.ort;
      if (ort && ort.env && ort.env.wasm) {
        ort.env.wasm.wasmPaths = base + "ort/";
        // SharedArrayBuffer needs cross-origin isolation (COOP/COEP); otherwise stay single-threaded.
        const isolated = typeof crossOriginIsolated !== "undefined" && crossOriginIsolated;
        const cores = (typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 1;
        ort.env.wasm.numThreads = isolated ? Math.min(4, Math.max(1, cores)) : 1;
        ort.env.wasm.proxy = false;
      }
      const ocr = await PP.Ocr.create({
        models: {
          detectionPath: base + "models/ch_PP-OCRv4_det_infer.onnx",
          recognitionPath: base + "models/ch_PP-OCRv4_rec_infer.onnx",
          dictionaryPath: base + "ppocr_keys_v1.txt"
        }
      });
      ppOcr = ocr;
      return ocr;
    })().catch(err => { ppOcrPromise = null; throw err; });
    return ppOcrPromise;
  }

  // Downscales the OCR working copy (never the attached receipt) when it exceeds RECEIPT_OCR_MAX_EDGE.
  // Resolves to the original blob if decoding/resizing fails, so scanning always has a fallback.
  function shrinkImageForOcr_(blob) {
    return new Promise(resolve => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        try {
          const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          const max = Math.max(w, h);
          if (!w || !h || max <= RECEIPT_OCR_MAX_EDGE) { URL.revokeObjectURL(url); resolve(blob); return; }
          const scale = RECEIPT_OCR_MAX_EDGE / max;
          const cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
          const cv = document.createElement("canvas");
          cv.width = cw; cv.height = ch;
          const ctx = cv.getContext("2d");
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, cw, ch);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(img, 0, 0, cw, ch);
          cv.toBlob(b => { URL.revokeObjectURL(url); resolve(b || blob); }, "image/jpeg", 0.88);
        } catch (e) {
          URL.revokeObjectURL(url);
          resolve(blob);
        }
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(blob); };
      img.src = url;
    });
  }

  // Runs PP-OCR detection + recognition on the compressed receipt image (on-device, in WASM).
  // Returns the recognized lines joined with newlines; progress has coarse stages only.
  function runReceiptOcr(blob, onProgress) {
    const job = async () => {
      const usedBefore = !!load(K.ocrUsed, false);
      if (onProgress) onProgress(null, usedBefore ? "Preparing OCR engine…" : "Preparing OCR engine… first scan may take up to 30 seconds");
      const ocrBlobP = shrinkImageForOcr_(blob); // overlap the resize with engine start-up
      const ocr = await getPpOcr();
      const ocrBlob = await ocrBlobP;
      if (onProgress) onProgress(null, "Reading receipt… this can take up to 30 seconds");
      await new Promise(r => setTimeout(r, 40)); // let the status note paint before the OCR work starts
      const url = URL.createObjectURL(ocrBlob);
      try {
        const res = await ocr.detect(url);
        const texts = ((res && res.texts) || []).map(t => ({
          text: String((t && t.text) || "").replace(/\s+/g, " ").trim(),
          conf: typeof (t && t.mean) === "number" ? t.mean : (typeof (t && t.score) === "number" ? t.score : 1)
        })).filter(x => x.text);
        return { text: texts.map(x => x.text).join("\n"), confs: texts.map(x => x.conf) };
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    const p = ocrChain.then(job, job);
    ocrChain = p.catch(() => {});
    return p;
  }

  function applyParsedReceipt(card, parsed) {
    const filled = [];
    const amtEl = card.querySelector(".f-amt");
    if (parsed.amount != null && parsed.amount > 0 && !(parseFloat(amtEl.value) > 0)) {
      const val = Number(parsed.amount).toFixed(2);
      amtEl._amt = { mode: "lit", s: val };
      amtEl.value = val;
      amtEl.dataset.prev = val;
      card.dataset.picked = "1";
      filled.push("amount");
    }
    const dateEl = card.querySelector(".f-date");
    if (parsed.date && (!dateEl.value || dateEl.value === todayISO())) {
      dateEl.value = parsed.date;
      dateEl.dispatchEvent(new Event("input", { bubbles: true }));
      dateEl.dispatchEvent(new Event("change", { bubbles: true }));
      card.dataset.picked = "1";
      filled.push("date");
    }
    const descEl = card.querySelector(".f-desc");
    if (parsed.merchant && !descEl.value.trim()) {
      descEl.value = parsed.merchant;
      setCardDescVisible_(card, true);
      card.dataset.picked = "1";
      filled.push("description");
    }
    // Category/item inferred from the receipt text (e.g. EV charging -> "EV Charging"), unless the
    // user already picked a category/item themselves on this card.
    const cats = (opts && opts.categories) || [];
    if (parsed.category && !card._catTouched) {
      const catObj = cats.find(c => c.name === parsed.category);
      if (catObj) {
        const catEl = card.querySelector(".f-cat");
        const changedCat = catEl.value !== parsed.category;
        if (changedCat) {
          if (typeof chooseCategory === "function") chooseCategory(card, parsed.category, false);
          else catEl.value = parsed.category;
          card.dataset.picked = "1";
          filled.push("category");
        }
        const matchedItem = parsed.item && (catObj.items || []).indexOf(parsed.item) !== -1 ? parsed.item : "";
        if (matchedItem && !card._itemTouched) {
          const itemEl = card.querySelector(".f-item");
          if (itemEl && itemEl.value !== matchedItem) {
            itemEl.value = matchedItem;
            card.querySelectorAll(".items-chips .chip[data-item]").forEach(x => {
              const on = x.dataset.item === matchedItem;
              x.classList.toggle("on", on);
              x.setAttribute("aria-pressed", on);
            });
            if (typeof prefillFromLast === "function") prefillFromLast(card);
            if (typeof syncMonthlyForCard_ === "function") syncMonthlyForCard_(card, true);
            card.dataset.picked = "1";
            filled.push("item");
          }
        }
      }
    }
    // "Paid with" is prefilled with the last-used/default method, so a receipt card line replaces it
    // unless the user picked a method themselves on this card.
    const methodEl = card.querySelector(".f-method");
    if (parsed.payment && methodEl && !card._methodTouched) {
      const matched = matchReceiptPaymentMethod(parsed.payment, (opts && opts.methods) || []);
      if (matched && methodEl.value !== matched) {
        setMethod(card, matched);
        card.dataset.picked = "1";
        filled.push("payment method");
      }
    }
    return filled;
  }

  function scanCardReceipt(card, file) {
    if (!file || !receiptMode()) return;
    const seq = card._scanSeq = (card._scanSeq || 0) + 1;
    card._receiptBusy = true;
    card._receiptError = "";
    card._scanStatus = "";
    refreshCardReceipt_(card);
    prepareReceiptBlob_(file).then(blob => {
      if (card._scanSeq !== seq) return null;
      attachCardReceiptBlob(card, blob);
      card._receiptBusy = false;
      card._scanStatus = isPdfBlob_(blob) ? "Reading PDF…" : "Preparing OCR engine…";
      refreshCardReceipt_(card);
      return scanReceiptBlob_(blob, (pct, status) => {
        if (card._scanSeq !== seq) return;
        if (status) { card._scanStatus = status; refreshCardReceipt_(card); }
      });
    }).then(res => {
      if (!res || card._scanSeq !== seq) return;
      card._scanStatus = "";
      save(K.ocrUsed, true);
      const parsed = Object.assign(parseReceiptText(res.text, null, res.confs), matchReceiptCategory_(res.text, opts));
      const filled = applyParsedReceipt(card, parsed);
      if (filled.length) card._scanned = true;
      if (filled.length) card._receiptError = "Read from receipt: " + filled.join(", ") + " filled — check before logging it.";
      else if (parsed.amount == null && !parsed.date && !parsed.merchant) card._receiptError = "Couldn't read the receipt — enter the details manually.";
      else card._receiptError = "Read the receipt, but those fields already have values.";
      refreshCardReceipt_(card);
      updateSaveLabel();
    }).catch(err => {
      if (card._scanSeq !== seq) return;
      card._receiptBusy = false;
      card._scanStatus = "";
      card._receiptError = "Couldn't scan the receipt" + (err && err.message ? ": " + err.message : ". Enter the details manually.");
      refreshCardReceipt_(card);
    });
  }

  function addRow(defaultDate, clearAll) {
    if (!opts) return null;
    const dueOpts = ['<option value="0">No fixed due day</option>'];
    for (let d = 1; d <= 31; d++) dueOpts.push('<option value="' + d + '">Due on day ' + d + ' every month</option>');
    const card = document.createElement("div");
    card.className = "row-card";
    card.innerHTML = `
      <div class="row-head">
        <div class="row-head-left">
          <div class="pager">
            <button type="button" class="pg-btn pg-prev" aria-label="Previous entry">‹</button>
            <span class="pg-count">1 / 1</span>
            <button type="button" class="pg-btn pg-next" aria-label="Next entry">›</button>
          </div>
          <div class="log-tools-wrap">
            <button type="button" class="row-act-btn log-tools-btn" data-tools-toggle="1" aria-expanded="false" aria-haspopup="true" aria-label="Tools" title="Tools — Frequent List and Batch">Tools <span class="tools-chev" aria-hidden="true">▾</span></button>
            <div class="log-tools-menu" hidden>
              <button type="button" class="log-tools-item" data-open-repeats="1">Frequent List</button>
              <button type="button" class="log-tools-item" data-open-batch="1">Batch</button>
            </div>
          </div>
        </div>
        <div class="row-tools">
          <label class="date-chip"><span class="dc-text"></span><input type="date" class="f-date" aria-label="Date"></label>
          <button type="button" class="del-btn" aria-label="Remove this entry" title="Remove this entry">🗑</button>
        </div>
      </div>
      <div class="kind-seg" role="group" aria-label="Entry type"><button type="button" data-kind="expense" class="on" aria-pressed="true"><span class="ki" aria-hidden="true">💸</span>Expense</button><button type="button" data-kind="income" aria-pressed="false"><span class="ki" aria-hidden="true">💵</span>Income</button></div>
      <div class="amt-box"><span class="amt-rm">RM</span><span class="paw-steps" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span><input type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" placeholder="0.00" class="f-amt" aria-label="Amount (RM)"><button type="button" class="amt-calc" data-calc-open="1" aria-label="Open calculator" title="Calculator"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="4" y="2.5" width="16" height="19" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="7.5" y="5.5" width="9" height="3.5" rx="1" fill="currentColor"/><circle cx="8.6" cy="13" r="1.15" fill="currentColor"/><circle cx="12" cy="13" r="1.15" fill="currentColor"/><circle cx="15.4" cy="13" r="1.15" fill="currentColor"/><circle cx="8.6" cy="17" r="1.15" fill="currentColor"/><circle cx="12" cy="17" r="1.15" fill="currentColor"/><circle cx="15.4" cy="17" r="1.15" fill="currentColor"/></svg></button></div>
      <div class="cat-grid"></div>
      <input type="hidden" class="f-cat" value="">
      <div class="items-field" hidden>
        <div class="chips items-chips"></div>
        <input type="hidden" class="f-item" value="">
      </div>
      <div class="monthly-picker" hidden>
        <div class="mchk-head"><span class="mchk-title">Monthly checklist</span><span class="mchk-sub">Tap an item to log</span></div>
        <div class="mchk-list" role="group" aria-label="Monthly checklist"></div>
        <button type="button" class="mchk-add" data-addmonthly="1">＋ Add monthly item</button>
      </div>
      <div class="monthly-row" hidden>
        <div class="monthly-picked" hidden>
          <button type="button" class="monthly-due" data-dueedit="1" aria-expanded="false">
            <span class="monthly-due-ico" aria-hidden="true">📅</span>
            <span class="monthly-due-text"></span>
            <span class="monthly-due-change">Change</span>
          </button>
          <label class="monthly-due-edit" hidden>
            <span class="monthly-due-ico" aria-hidden="true">📅</span>
            <select class="f-dueDay" aria-label="Due day every month">${dueOpts.join("")}</select>
          </label>
          <div class="monthly-quickfill" role="group" aria-label="Quick fill amount" hidden></div>
        </div>
        <div class="monthly-hint" hidden></div>
      </div>
      <div class="monthly-toggle period-seg" role="group" aria-label="Daily or monthly">
        <button type="button" class="mchk-trigger" data-period="monthly" aria-pressed="false">
          <span class="mchk-trigger-k">Monthly checklist</span>
          <span class="mchk-trigger-v"></span>
        </button>
        <button type="button" class="mchk-back" data-period="daily" aria-pressed="false">
          <span class="mchk-trigger-k">Monthly checklist</span>
          <span class="mchk-trigger-v">Back to daily ›</span>
        </button>
      </div>
      <div class="pay-field">
        <button type="button" class="pay-row" data-pay-open="1" aria-haspopup="dialog" aria-label="Payment method">
          <span class="pay-k">Paid with</span>
          <span class="pay-v"><span class="pay-ico" aria-hidden="true"></span><span class="pay-name"></span><span class="pay-chev" aria-hidden="true">›</span></span>
        </button>
        <div class="chips f-chips" hidden></div>
        <input type="hidden" class="f-method" value="">
      </div>
      <div class="row-extras">
        <button type="button" class="note-toggle">＋ Add note (optional)</button>
        <button type="button" class="repeat-toggle" aria-pressed="false" title="Add this entry to your Frequent List when you save it">⭐ Frequent</button>
      </div>
      <div class="repeat-hint" role="status" hidden>This entry will also be saved to your Frequent List — pick it there next time to fill the form in one tap.</div>
      <div class="desc-field" hidden>
        <div class="desc-input-wrap">
          <input type="text" placeholder="e.g. Nasi lemak &amp; kopi, DC fast charge" class="f-desc">
          <span class="paw-steps" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
          <button type="button" class="desc-clear" aria-label="Clear description" title="Clear description" hidden>×</button>
        </div>
        <div class="desc-suggest" hidden></div>
      </div>
      <!-- accept must be image/* (not a MIME list): Capacitor only opens the camera when capture is paired with image/* -->
      <input type="file" accept="image/*" capture="environment" class="f-receipt-scan" hidden>
      <input type="file" accept="image/*" class="f-receipt-photo" hidden>
      <input type="file" accept="application/pdf" class="f-receipt-pdf" hidden>`;

    card._saveRepeat = false;
    card._dueTouched = false;
    card._dueEditing = false;
    card._periodPicked = false;
    card._showLogged = false; // Monthly checklist: logged items start collapsed
    card.dataset.period = "daily";
    const dateInp = card.querySelector(".f-date");
    const dateTxt = card.querySelector(".dc-text");
    dateInp.value = defaultDate || todayISO();
    dateTxt.textContent = dateLabel(dateInp.value);
    const onDate = () => {
      dateTxt.textContent = dateLabel(dateInp.value);
      if (cardPeriod_(card) === "monthly" && !card._dueTouched) {
        setDueDefault_(card);
        refreshMonthlyUI_(card);
      }
    };
    dateInp.addEventListener("input", onDate);
    dateInp.addEventListener("change", onDate);
    const dueSel = card.querySelector(".f-dueDay");
    if (dueSel) dueSel.addEventListener("change", () => {
      card._dueTouched = true;
      card._dueEditing = false;
      refreshMonthlyUI_(card);
      updateSaveLabel();
    });

    const desc = card.querySelector(".f-desc");
    const noteBtn = card.querySelector(".note-toggle");
    const descClear = card.querySelector(".desc-clear");
    if (descClear) {
      const keepFocus = e => e.preventDefault();
      descClear.addEventListener("pointerdown", keepFocus);
      descClear.addEventListener("mousedown", keepFocus);
      descClear.addEventListener("click", e => {
        e.preventDefault();
        desc.value = "";
        desc.dispatchEvent(new Event("input", { bubbles: true }));
        syncDescClear_(card);
        try { desc.focus(); } catch (err) { /* ignore */ }
      });
    }
    desc.addEventListener("input", () => syncDescClear_(card));
    desc.addEventListener("blur", () => {
      // Wait a beat before closing an empty note field: tapping a recent-description chip blurs
      // the input first and fills the text on the chip's click — hiding right away removed the
      // chips before that click could land.
      setTimeout(() => {
        if (document.activeElement === desc) return;
        if (!desc.value.trim()) { desc.value = ""; setCardDescVisible_(card, false); }
      }, 250);
    });

    // Hidden receipt pickers (the visible trigger is the camera button in the dock; Google mode only).
    const receiptScan = card.querySelector(".f-receipt-scan");
    const receiptPhoto = card.querySelector(".f-receipt-photo");
    const receiptPdf = card.querySelector(".f-receipt-pdf");
    [receiptScan, receiptPhoto, receiptPdf].forEach(inp => inp.addEventListener("change", () => {
      const file = inp.files && inp.files[0];
      inp.value = "";
      if (!file) return;
      const action = card._nextReceiptAction || "scan";
      card._nextReceiptAction = "";
      if (action === "attach") setCardReceiptFile(card, file);
      else scanCardReceipt(card, file);
    }));

    // Start blank except for the remembered defaults (category, payment method, today's date).
    // Clearing the form (clearAll) skips those defaults so every field really is empty.
    if (!clearAll && lastUsed.__cat && opts.categories.some(c => c.name === lastUsed.__cat) && !isIncomeCat(lastUsed.__cat)) {
      card.querySelector(".f-cat").value = lastUsed.__cat;
    }
    setMethod(card, clearAll ? "" : (lastUsed.__method && opts.methods.indexOf(lastUsed.__method) !== -1 ? lastUsed.__method : (orderedMethods_()[0] || "")));
    renderTiles(card);
    renderItems(card);
    refreshMonthlyUI_(card);
    card.querySelector(".kind-seg:not(.period-seg)").hidden = !incomeCatName(); // nothing to switch to until Settings has an Income item
    if (typeof tutorialApplyCard_ === "function") tutorialApplyCard_(card);

    $("rowsContainer").appendChild(card);
    return card;
  }

  function showPage(i) {
    const ps = pageCards();
    if (!ps.length) return;
    pageIdx = Math.max(0, Math.min(ps.length - 1, i));
    ps.forEach((c, n) => { c.hidden = n !== pageIdx; });
    if (!$("logStatus").hidden) logMsg(""); // the banner was about another entry
    refreshPager();
    updateSaveLabel();
    window.scrollTo(0, 0);
  }

  function refreshPager() {
    const ps = pageCards();
    const single = ps.length <= 1;
    ps.forEach((c, i) => {
      c.querySelector(".pg-count").textContent = (i + 1) + " / " + ps.length;
      c.querySelector(".pg-prev").disabled = i === 0;
      c.querySelector(".pg-next").disabled = i === ps.length - 1;
      const del = c.querySelector(".del-btn");
      if (del) {
        del.hidden = false;
        del.textContent = single ? "Clear" : "🗑";
        del.classList.toggle("clear-btn", single);
        const label = single ? "Clear this entry" : "Remove this entry";
        del.setAttribute("aria-label", label);
        del.title = label;
      }
    });
  }

  function addPage() {
    const ps = pageCards();
    const cur = ps[pageIdx];
    const curD = cur ? readCard(cur) : null;
    // A page without an amount isn't a saveable entry yet: don't stack another page on top of it.
    if (curD && !(curD.amt > 0)) {
      if (curD.blank) toast("This entry is still empty", { ms: 1500 });
      else toast("Enter an amount before adding another", { ms: 1800 });
      return;
    }
    // Never stack empty pages: if one is still untouched, go to it instead of adding another.
    const blank = ps.findIndex(c => readCard(c).blank);
    if (blank !== -1) {
      showPage(blank);
      return;
    }
    addRow(todayISO());
    showPage(pageCards().length - 1);
  }

  function resetForm(clearAll) {
    pageCards().forEach(c => {
      c._scanSeq = (c._scanSeq || 0) + 1; // ignore any OCR result that arrives after the form resets
      if (c._receipt && c._receipt.url) URL.revokeObjectURL(c._receipt.url);
    });
    $("rowsContainer").innerHTML = "";
    pageIdx = 0;
    addRow(todayISO(), !!clearAll);
    showPage(0);
    logMsg("");
  }

  function readCard(card) {
    const amtRaw = card.querySelector(".f-amt").value.trim();
    const amt = parseFloat(amtRaw);
    const description = card.querySelector(".f-desc").value.trim();
    // A page counts as blank only when the user hasn't touched anything (remembered
    // defaults and auto-picked single items don't make it non-blank).
    const hasReceipt = !!(card._receipt && card._receipt.blob);
    const blank = !amtRaw && !card.dataset.picked && !description && !hasReceipt;
    const dueEl = card.querySelector(".f-dueDay");
    const dueN = parseInt(dueEl ? dueEl.value : "", 10);
    return {
      date: card.querySelector(".f-date").value,
      category: card.querySelector(".f-cat").value,
      expenseItem: card.querySelector(".f-item").value,
      description: description,
      method: card.querySelector(".f-method").value,
      amt: amt > 0 ? amt : 0,
      amount: amt > 0 ? amt.toFixed(2) : "",
      period: cardPeriod_(card),
      dueDay: dueN >= 1 && dueN <= 31 ? dueN : 0,
      receipt: hasReceipt ? card._receipt : null,
      scanned: !!card._scanned,
      blank: blank
    };
  }

  function renderBatchBar() {
    const bar = $("batchBar"), ps = pageCards();
    if (ps.length < 2) { bar.hidden = true; bar.innerHTML = ""; return; }
    let n = 0, sum = 0;
    const pills = ps.map((c, i) => {
      const d = readCard(c);
      if (!d.blank) { n++; sum += d.amt; }
      const cls = "bb-pill" + (i === pageIdx ? " on" : "") + (d.blank ? " empty" : "") + (c.classList.contains("invalid") ? " bad" : "");
      return `<button type="button" class="${cls}" data-bb="${i}" aria-label="Entry ${i + 1}">` +
        `<span class="bb-i">${i + 1} · ${d.blank ? "Empty" : esc(d.expenseItem || "No item yet")}</span>` +
        `<span class="bb-a">${d.blank ? "—" : (d.amt > 0 ? rm(d.amt) : "RM —")}</span></button>`;
    });
    bar.hidden = false;
    bar.innerHTML = pills.join("") + `<span class="bb-total">${n} ${n === 1 ? "entry" : "entries"} · ${rm(sum)}</span>`;
  }

  function cardEntryKind_(card) {
    const catEl = card.querySelector(".f-cat");
    return entryKind_((catEl && catEl.value) || "", card.dataset.kind);
  }

  function cardPeriod_(card) {
    return card && card.dataset.period === "monthly" ? "monthly" : "daily";
  }

  function cardKind_(card) {
    if (!card) return "expense";
    const k = cardEntryKind_(card);
    if (k === "expense" && cardPeriod_(card) === "monthly") return "monthly";
    return k;
  }

  // Monthly checklist info for an item, from the cached game state (tracked = has a budget > 0).
  function billInfo_(item) {
    if (typeof tutorialDemoActive_ === "function" && tutorialDemoActive_() && typeof tutorialDemoBillInfo_ === "function") {
      return tutorialDemoBillInfo_(item);
    }
    const bills = game && game.bills ? game.bills : null;
    if (!bills) return null;
    const name = String(item || "").trim().toLowerCase();
    const hit = (bills.items || []).find(b => String(b.item || "").trim().toLowerCase() === name);
    if (hit) return { known: true, tracked: true, budget: Number(hit.budget) || 0, dueDay: Number(hit.dueDay) || 0 };
    if ((bills.unset || []).some(b => String(b.item || "").trim().toLowerCase() === name)) {
      return { known: true, tracked: false, budget: 0, dueDay: 0 };
    }
    return null;
  }

  function dueOrd_(d) {
    d = Number(d) || 0;
    const suf = (d % 100 >= 11 && d % 100 <= 13) ? "th" : (d % 10 === 1 ? "st" : d % 10 === 2 ? "nd" : d % 10 === 3 ? "rd" : "th");
    return d + suf;
  }

  function monthlyStatus_(st) {
    if (st === "paid" || st === "late") return { key: "done", label: "Logged ✓", done: true };
    if (st === "overdue") return { key: "overdue", label: "Overdue", done: false };
    if (st === "due-soon") return { key: "soon", label: "Due soon", done: false };
    if (st === "unset") return { key: "unset", label: "Set amount", done: false };
    if (st === "new") return { key: "new", label: "Will be added", done: false };
    return { key: "pending", label: "Not logged yet", done: false };
  }

  // Every monthly checklist entry (tracked bills first from the cached game, then items still at
  // budget 0). Falls back to Settings when the game state hasn't loaded yet.
  function monthlyChecklist_() {
    if (typeof tutorialDemoActive_ === "function" && tutorialDemoActive_() && typeof tutorialDemoChecklist_ === "function") {
      return tutorialDemoChecklist_();
    }
    const bills = game && game.bills ? game.bills : null;
    const out = [], seen = {};
    const add = b => {
      const key = String(b.item || "").trim().toLowerCase();
      if (!key || seen[key]) return;
      seen[key] = true;
      out.push(b);
    };
    if (bills) {
      (bills.unset || []).forEach(b => add({
        item: b.item, category: b.category || "", budget: 0, dueDay: 0, paid: 0, status: "unset", tracked: false
      }));
      (bills.items || []).forEach(b => add({
        item: b.item, category: b.category || "", budget: Number(b.budget) || 0,
        dueDay: Number(b.dueDay) || 0, paid: Number(b.paid) || 0,
        status: b.status || "pending", tracked: true
      }));
    } else if (opts && opts.categories) {
      opts.categories.forEach(c => {
        (c.items || []).forEach(name => {
          const type = opts.types ? opts.types[name] : "";
          if (!isBillType(type)) return;
          add({ item: name, category: c.name, budget: 0, dueDay: 0, paid: 0, status: "unset", tracked: false });
        });
      });
    }
    return out;
  }

  // Monthly mode picker: lists the monthly checklist with each item's status so a payment can be
  // logged in one tap. Logged items are collapsed behind an "N of M logged" row; when everything is
  // logged the picker is just that one row. Also shows the currently picked item as a "Will be added"
  // row when it isn't on the checklist yet (e.g. an Everyday item switched to Monthly).
  function renderMonthlyPicker_(card) {
    renderMonthlyTrigger_(card);
    const list = card ? card.querySelector(".mchk-list") : null;
    if (!list) return;
    const itemVal = card.querySelector(".f-item").value;
    const curItem = String(itemVal || "").trim().toLowerCase();
    let entries = monthlyChecklist_();
    if (curItem && !entries.some(e => String(e.item || "").trim().toLowerCase() === curItem)) {
      entries.unshift({
        item: itemVal, category: card.querySelector(".f-cat").value || "",
        budget: 0, dueDay: 0, paid: 0, status: "new", tracked: false
      });
    }
    const prio = { overdue: 0, "due-soon": 1, pending: 2, unset: 3, new: 3, paid: 4, late: 4 };
    entries = entries.slice().sort((a, b) => {
      const pa = prio[a.status] == null ? 3 : prio[a.status];
      const pb = prio[b.status] == null ? 3 : prio[b.status];
      if (pa !== pb) return pa - pb;
      const da = Number(a.dueDay) || 0, db = Number(b.dueDay) || 0;
      if (da !== db) { if (!da) return 1; if (!db) return -1; return da - db; }
      return (String(a.category || "") + "\u0000" + String(a.item || ""))
        .localeCompare(String(b.category || "") + "\u0000" + String(b.item || ""));
    });
    const stTop = list.scrollTop;
    if (!entries.length) {
      list.innerHTML = '<div class="mchk-empty">No monthly items yet. Add one below to track it every month.</div>';
      return;
    }
    const keyOf = e => String(e.item || "").trim().toLowerCase();
    const isDone = e => monthlyStatus_(e.status).done;
    // Optional tutorial quest: spotlight the seeded Rent row first, else the first unset bill.
    const tutSpot = (typeof tutorialSpotBillItem_ === "function" && tutorialSpotBillItem_())
      ? (entries.find(e => e.status === "unset" && /rent|mortgage/i.test(String(e.item || ""))) || entries.find(e => e.status === "unset") || null)
      : null;
    const rowHtml = e => {
      const on = !!curItem && keyOf(e) === curItem;
      const st = monthlyStatus_(e.status);
      const meta = [];
      if (e.category) meta.push(e.category);
      if (e.budget > 0) meta.push(rm(e.budget));
      if (e.dueDay > 0) meta.push("due " + dueOrd_(e.dueDay));
      if (e.status === "new") meta.push("not on checklist yet");
      const btn = `<button type="button" class="mchk-item${on ? " on" : ""}${st.done ? " is-done" : ""}${tutSpot && e === tutSpot ? " tut-spot" : ""}" data-mitem="${esc(e.item)}" data-mcat="${esc(e.category || "")}" data-mchk-status="${st.key}" aria-pressed="${on}">` +
        `<span class="mchk-ico" aria-hidden="true">${billEmoji(e.item, e.category)}</span>` +
        `<span class="mchk-main"><span class="mchk-name">${esc(maskNo(e.item))}</span><span class="mchk-meta">${esc(meta.join(" · "))}</span></span>` +
        `<span class="mchk-status mchk-st-${st.key}">${esc(st.label)}</span></button>`;
      if (e.status !== "unset") return btn;
      return `<div class="mchk-row">${btn}<button type="button" class="mchk-x" data-mchk-remove="${esc(e.item)}" data-mchk-cat="${esc(e.category || "")}" aria-label="Remove ${esc(e.item)} from the checklist" title="Remove this seeded bill">✕</button></div>`;
    };
    const openEntries = entries.filter(e => !isDone(e));
    const loggedEntries = entries.filter(isDone);
    // Keep the logged group open while the picked item is one of the logged ones.
    const pickedLogged = !!curItem && loggedEntries.some(e => keyOf(e) === curItem);
    const expanded = !!card._showLogged || pickedLogged;
    let html = openEntries.map(rowHtml).join("");
    if (loggedEntries.length) {
      html += `<button type="button" class="mchk-more" data-mchk-toggle="1" aria-expanded="${expanded ? "true" : "false"}">` +
        `<span class="mchk-more-t">${loggedEntries.length} of ${entries.length} logged ✓</span>` +
        `<span class="mchk-more-chev" aria-hidden="true">${expanded ? "▴" : "▾"}</span></button>`;
      if (expanded) html += `<div class="mchk-logged">${loggedEntries.map(rowHtml).join("")}</div>`;
    }
    list.innerHTML = html;
    list.scrollTop = stTop;
  }

  // Counts on the "Monthly checklist" row shown on an Expense card in Daily mode.
  function renderMonthlyTrigger_(card) {
    const el = card ? card.querySelector(".monthly-toggle .mchk-trigger-v") : null;
    if (!el) return;
    const list = monthlyChecklist_();
    const total = list.length;
    if (!total) { el.textContent = "None yet ›"; return; }
    const done = list.filter(e => monthlyStatus_(e.status).done).length;
    el.textContent = done + " of " + total + " logged ›";
  }

  // Due-day display + edit control, quick-fill amount chips and the hint line for a Monthly card.
  function renderMonthlyControls_(card) {
    const item = card.querySelector(".f-item").value;
    const picked = card.querySelector(".monthly-picked");
    const hintEl = card.querySelector(".monthly-hint");
    const btn = card.querySelector(".monthly-due");
    const edit = card.querySelector(".monthly-due-edit");
    const sel = card.querySelector(".f-dueDay");
    const qf = card.querySelector(".monthly-quickfill");
    if (!item) {
      card._dueEditing = false;
      if (picked) picked.hidden = true;
      if (hintEl) {
        hintEl.hidden = false;
        hintEl.textContent = "Pick an item from your monthly checklist, or add one.";
      }
      return;
    }
    const editing = !!card._dueEditing;
    if (picked) picked.hidden = false;
    const day = parseInt(sel ? sel.value : "0", 10) || 0;
    if (btn) {
      btn.hidden = editing;
      btn.setAttribute("aria-expanded", editing ? "true" : "false");
      const txt = btn.querySelector(".monthly-due-text");
      if (txt) txt.textContent = day > 0 ? "Due on day " + day + " every month" : "No fixed due day";
    }
    if (edit) edit.hidden = !editing;
    // Quick-fill amount chips from the item's checklist budget and what was last paid for it.
    const type = opts && opts.types ? opts.types[item] : "";
    const info = isBillType(type) ? billInfo_(item) : null;
    const budget = info && info.tracked ? Number(info.budget) || 0 : 0;
    const last = lastUsed && lastUsed[item];
    const lastAmt = last ? Number(last.amt) || 0 : 0;
    if (qf) {
      const chips = [];
      if (budget > 0) {
        if (lastAmt > 0 && Math.abs(lastAmt - budget) >= 0.005) {
          chips.push('<button type="button" class="mq-chip" data-useamt="budget">Use budget · ' + esc(rm(budget)) + "</button>");
          chips.push('<button type="button" class="mq-chip" data-useamt="last">Last paid · ' + esc(rm(lastAmt)) + "</button>");
        } else {
          chips.push('<button type="button" class="mq-chip" data-useamt="budget">Use ' + esc(rm(budget)) + "</button>");
        }
      } else if (lastAmt > 0) {
        chips.push('<button type="button" class="mq-chip" data-useamt="last">Last paid · ' + esc(rm(lastAmt)) + "</button>");
      }
      qf.innerHTML = chips.join("");
      qf.hidden = !chips.length;
    }
    if (hintEl) {
      hintEl.hidden = false;
      if (isBillType(type) && info && info.known && !info.tracked) {
        hintEl.textContent = '"' + item + '" is on your monthly checklist, but its amount is still 0 — saving will set its monthly budget to this amount.';
      } else if (isBillType(type)) {
        hintEl.textContent = "On your monthly checklist · saving marks it logged for this month.";
      } else {
        hintEl.textContent = '"' + item + '" will be added to your monthly checklist on Progress as a Fixed monthly item.';
      }
    }
  }

  // Tap on a Monthly checklist row: fills category + item and keeps the item's saved due day and
  // last-used payment method. Tapping the selected row again clears the pick.
  function pickMonthlyItem_(card, item, category) {
    if (!card || !item || !category) return;
    const catInp = card.querySelector(".f-cat"), itemInp = card.querySelector(".f-item");
    const curItem = String(itemInp.value || "").trim().toLowerCase();
    const same = !!curItem && curItem === String(item).trim().toLowerCase();
    card._catTouched = true;
    card._itemTouched = true;
    card.dataset.picked = "1";
    catInp.value = same ? "" : category;
    itemInp.value = same ? "" : item;
    renderTiles(card);
    renderItems(card);
    if (!same) prefillFromLast(card);
    card._dueTouched = false;
    card._dueEditing = false;
    setRepeatToggle_(card, false);
    setDueDefault_(card);
    card.classList.remove("invalid");
    card.querySelector(".cat-grid").classList.remove("field-missing");
    card.querySelector(".items-chips").classList.remove("field-missing");
    const picker = card.querySelector(".monthly-picker");
    if (picker) picker.classList.remove("field-missing");
    if (typeof syncValidation === "function") syncValidation();
    refreshMonthlyUI_(card);
    updateSaveLabel();
  }

  // Quick-fill chip on a Monthly card: writes the item's budget or last-paid amount into the amount field.
  function useMonthlyAmount_(card, which) {
    if (!card) return;
    const item = card.querySelector(".f-item").value;
    let v = 0;
    if (which === "budget") {
      const info = billInfo_(item);
      v = info && info.tracked ? Number(info.budget) || 0 : 0;
    } else if (which === "last") {
      const last = lastUsed && lastUsed[item];
      v = last ? Number(last.amt) || 0 : 0;
    }
    if (!(v > 0)) return;
    const inp = card.querySelector(".f-amt"), out = v.toFixed(2);
    inp.value = out;
    inp._amt = { mode: "lit", s: out };
    inp.dataset.prev = out;
    card.querySelector(".amt-box").classList.remove("field-missing");
    card.classList.remove("invalid");
    try { inp.dispatchEvent(new Event("input", { bubbles: true })); } catch (err) { /* ignore */ }
    updateSaveLabel();
  }

  // Default due day for a card in Monthly mode: an existing monthly item keeps its saved due day,
  // anything else uses the entry's day of month.
  function setDueDefault_(card) {
    const sel = card.querySelector(".f-dueDay");
    if (!sel) return;
    const item = card.querySelector(".f-item").value;
    const type = item && opts && opts.types ? opts.types[item] : "";
    let day = 0;
    if (isBillType(type)) {
      const info = billInfo_(item);
      day = info && info.tracked ? info.dueDay : 0;
    } else {
      const dateStr = card.querySelector(".f-date").value;
      day = parseInt(String(dateStr).slice(8, 10), 10) || new Date().getDate();
    }
    sel.value = String(day >= 1 && day <= 31 ? day : 0);
  }

  // Shows/hides the monthly checklist row (Daily) or the checklist picker + "Back to daily" row
  // (Monthly), the category grid / items (Daily), the due-day row and the Repeat button.
  function refreshMonthlyUI_(card) {
    if (!card) return;
    const raw = cardEntryKind_(card);
    const monthly = raw === "expense" && cardPeriod_(card) === "monthly";
    const toggle = card.querySelector(".monthly-toggle");
    if (toggle) toggle.hidden = raw !== "expense";
    const trig = card.querySelector(".monthly-toggle .mchk-trigger");
    const back = card.querySelector(".monthly-toggle .mchk-back");
    if (trig) { trig.hidden = monthly; trig.setAttribute("aria-pressed", monthly ? "true" : "false"); }
    if (back) { back.hidden = !monthly; back.setAttribute("aria-pressed", monthly ? "true" : "false"); }
    const row = card.querySelector(".monthly-row");
    if (row) row.hidden = !monthly;
    const grid = card.querySelector(".cat-grid");
    if (grid) grid.hidden = monthly ? true : raw === "income";
    const itemsField = card.querySelector(".items-field");
    if (itemsField) itemsField.hidden = monthly ? true : !card.querySelector(".f-cat").value;
    const picker = card.querySelector(".monthly-picker");
    if (picker) picker.hidden = !monthly;
    const repBlocked = monthly || raw === "transfer";
    const rep = card.querySelector(".repeat-toggle");
    if (rep) rep.hidden = repBlocked;
    if (repBlocked) {
      const rh = card.querySelector(".repeat-hint");
      if (rh) rh.hidden = true;
      card._saveRepeat = false;
    }
    const hintEl = card.querySelector(".monthly-hint");
    if (monthly) {
      renderMonthlyControls_(card);
      renderMonthlyPicker_(card);
    } else {
      card._dueEditing = false;
      const picked = card.querySelector(".monthly-picked");
      if (picked) picked.hidden = true;
      if (hintEl) { hintEl.hidden = true; hintEl.textContent = ""; }
      renderMonthlyTrigger_(card);
    }
    if (typeof tutorialApplyCard_ === "function") tutorialApplyCard_(card);
  }

  // Re-evaluates a card's Daily/Monthly mode after the category, item or settings change.
  // Choosing an item that is already a monthly (Fixed/Variable) item switches the card to Monthly
  // unless the user picked Daily themselves on this card.
  function syncMonthlyForCard_(card, itemChanged) {
    if (!card) return;
    const raw = cardEntryKind_(card);
    if (raw !== "expense") {
      card.dataset.period = "daily";
      card._dueTouched = false;
      card._dueEditing = false;
      refreshMonthlyUI_(card);
      return;
    }
    const item = card.querySelector(".f-item").value;
    const type = item && opts && opts.types ? opts.types[item] : "";
    if (itemChanged) { card._dueTouched = false; card._dueEditing = false; }
    if (!card._periodPicked && isBillType(type) && cardPeriod_(card) !== "monthly" && !(typeof tutorialCoreActive_ === "function" && tutorialCoreActive_())) {
      card.dataset.period = "monthly";
      card._dueTouched = false;
    }
    if (cardPeriod_(card) === "monthly") {
      setRepeatToggle_(card, false);
      if (!card._dueTouched) setDueDefault_(card);
    } else {
      card._dueTouched = false;
    }
    refreshMonthlyUI_(card);
  }

  function setPeriod_(card, period, byUser) {
    if (!card) return;
    const want = cardEntryKind_(card) === "expense" && period === "monthly" ? "monthly" : "daily";
    card.dataset.period = want;
    if (byUser) card._periodPicked = true;
    card._dueTouched = false;
    card._dueEditing = false;
    if (want === "monthly") {
      card._showLogged = false;
      setRepeatToggle_(card, false);
      setDueDefault_(card);
    }
    refreshMonthlyUI_(card);
    updateSaveLabel();
  }

  // Prefill from a monthly checklist item (Log bar or Progress "Log"): Monthly mode with that due day.
  function setMonthlyPrefill_(card, dueDay) {
    if (!card) return;
    if (cardEntryKind_(card) !== "expense") return;
    card.dataset.period = "monthly";
    card._dueTouched = false;
    card._dueEditing = false;
    setRepeatToggle_(card, false);
    setDueDefault_(card);
    const sel = card.querySelector(".f-dueDay");
    const day = Number(dueDay) || 0;
    if (sel) sel.value = String(day >= 1 && day <= 31 ? day : 0);
    refreshMonthlyUI_(card);
  }

  // True when logging a Monthly-mode card needs Settings updated first: a new/non-monthly item
  // (converted to Fixed + checklist budget), a checklist item still at RM 0.00, or a changed due day.
  function monthlyNeedsSettings_(targets) {
    return targets.some(x => {
      if (!x || x.d.period !== "monthly" || cardKind_(x.card) !== "monthly") return false;
      const name = x.d.expenseItem;
      if (!name) return false;
      const type = opts && opts.types ? opts.types[name] : "";
      if (!isBillType(type)) return true;
      const info = billInfo_(name);
      if (info && info.known && !info.tracked) return true;
      if (x.card._dueTouched) {
        if (!info || !info.known) return true;
        if (Number(info.dueDay) !== Number(x.d.dueDay)) return true;
      }
      return false;
    });
  }

  // Saves the monthly checklist setup (type/budget/dueDay) before the entry is queued. An existing
  // monthly item with a budget keeps its budget; only its due day changes, and only when the user
  // changed it. Returns { ok:true } (changed or not) or { ok:false, message, auth? }.
  async function applyMonthlySetup_(targets) {
    const monthly = targets.filter(x => x && x.d.period === "monthly" && cardKind_(x.card) === "monthly");
    if (!monthly.length || !monthlyNeedsSettings_(monthly)) return { ok: true, changed: false };
    if (offline()) {
      return { ok: false, message: "Setting up a monthly item needs a connection. Your entry hasn't been saved yet." };
    }
    const oldDeploy = "Your Apps Script deployment doesn't have saveSettings yet. In Apps Script, replace Code.gs with the updated copy (budget-quest-app/Code.gs) and deploy a New version, then try again.";
    let cur;
    try {
      cur = await api("getSettings");
    } catch (e) {
      if (handleAuth(e)) return { ok: false, auth: true };
      if (e && e.code === "bad_action") return { ok: false, message: oldDeploy };
      return { ok: false, message: friendlyError(e) };
    }
    if (!cur || !cur.settings) return { ok: false, message: "The server sent an unexpected reply. Try again." };
    const next = itemsCopy_(cur.settings);
    const norm = s => String(s == null ? "" : s).trim().toLowerCase();
    let changed = false;
    monthly.forEach(x => {
      const d = x.d;
      const name = String(d.expenseItem || "").trim();
      if (!name) return;
      let it = next.items.find(i => norm(i.item) === norm(name));
      const amount = round2_(Number(d.amt) || 0);
      if (!it) {
        it = { type: "Fixed", category: d.category, item: name, budget: amount, dueDay: Number(d.dueDay) || 0 };
        next.items.push(it);
        changed = true;
        return;
      }
      if (!isBillType(it.type)) {
        it.type = "Fixed";
        if (!(Number(it.budget) > 0) && amount > 0) it.budget = amount;
        it.dueDay = Number(d.dueDay) || 0;
        changed = true;
        return;
      }
      if (!(Number(it.budget) > 0) && amount > 0) { it.budget = amount; changed = true; }
      if (x.card._dueTouched && Number(it.dueDay || 0) !== (Number(d.dueDay) || 0)) {
        it.dueDay = Number(d.dueDay) || 0;
        changed = true;
      }
    });
    if (!changed) return { ok: true, changed: false };
    let data;
    try {
      data = await api("saveSettings", { settings: itemsPlain_(next), expected: cur.settings });
    } catch (e) {
      if (handleAuth(e)) return { ok: false, auth: true };
      if (e && e.code === "bad_action") return { ok: false, message: oldDeploy };
      return { ok: false, message: friendlyError(e) };
    }
    if (!data || data.ok === false) {
      if (data && data.stale) return { ok: false, message: "Settings were changed on another device. Tap Save again to reload them." };
      return { ok: false, message: (data && data.message) || "Couldn't set up the monthly item. Try again." };
    }
    if (data.options) { opts = data.options; save(K.opts, opts); }
    if (data.game) { game = data.game; save(K.game, game); if (typeof renderGame === "function") renderGame(); }
    if (typeof refreshLogForm === "function") refreshLogForm();
    if (dash.loaded) renderDashboard();
    return { ok: true, changed: true };
  }

  function updateSaveLabel() {
    renderBatchBar();
    updateReceiptButton_();
    // Any edit that refreshes the save button also re-checks a failed save's missing-field
    // markers/banner — including changes made through sheets/modals that don't bubble through rowsContainer.
    if (typeof syncValidation === "function") syncValidation();
    if (saveLock) return;
    const b = $("saveBtn");
    if (!b) return;
    const cards = pageCards().map(card => ({ card: card, d: readCard(card) }));
    const filled = cards.filter(x => !x.d.blank);
    const sum = filled.reduce((s, x) => s + x.d.amt, 0);
    const cur = cards[Math.min(pageIdx, cards.length - 1)] || cards[0];
    const kinds = filled.length ? filled.map(x => cardKind_(x.card)) : (cur ? [cardKind_(cur.card)] : []);
    const v = entryVerb_(kinds);
    // Save stays clickable even with no amount yet: tapping it runs validation and the error motion
    // shakes the card and marks what's missing, instead of the button sitting disabled with no feedback.
    b.disabled = false;
    if (!(sum > 0)) {
      b.classList.remove("save-long");
      b.textContent = v.verb;
      return;
    }
    const label = (filled.length === 1 ? v.verb + " · " : v.verb + " " + filled.length + " · ") + rm(sum);
    b.textContent = v.icon + " " + label;
    b.classList.toggle("save-long", label.length > 14); // shrink long totals so the centred camera button leaves room
  }

  function syncDescClear_(card) {
    const inp = card.querySelector(".f-desc"), btn = card.querySelector(".desc-clear");
    if (inp && btn) btn.hidden = !inp.value;
  }

  function setCardDescVisible_(card, show) {
    const wrap = card.querySelector(".desc-field"), noteBtn = card.querySelector(".note-toggle");
    if (wrap) wrap.hidden = !show;
    if (noteBtn) noteBtn.hidden = !!show;
    syncDescClear_(card);
    if (show) renderDescSuggest_(card);
  }

  // After the Bills & items editor saves: bring the Log form in line with the new options without
  // clearing drafts (every page keeps what was typed) so removed items/methods don't stay selected.
  function refreshLogForm() {
    if (!opts) return;
    const cats = opts.categories || [];
    const catNames = cats.map(c => c.name);
    const methods = opts.methods || [];
    let lastChanged = false;
    if (lastUsed.__cat && catNames.indexOf(lastUsed.__cat) === -1) { delete lastUsed.__cat; lastChanged = true; }
    if (lastUsed.__pick && catNames.indexOf(lastUsed.__pick) === -1) { delete lastUsed.__pick; lastChanged = true; }
    if (lastUsed.__method && methods.indexOf(lastUsed.__method) === -1) { delete lastUsed.__method; lastChanged = true; }
    if (lastChanged) save(K.last, lastUsed);
    pageCards().forEach(card => {
      const catInp = card.querySelector(".f-cat");
      const itemInp = card.querySelector(".f-item");
      if (catInp.value && catNames.indexOf(catInp.value) === -1) {
        catInp.value = "";
        itemInp.value = "";
      }
      const cat = catInp.value ? cats.find(c => c.name === catInp.value) : null;
      if (!cat) itemInp.value = "";
      const m = card.querySelector(".f-method").value;
      setMethod(card, methods.indexOf(m) !== -1 ? m : (methods[0] || ""));
      const beforeItem = itemInp.value;
      renderTiles(card);
      renderItems(card);
      if (typeof syncMonthlyForCard_ === "function") syncMonthlyForCard_(card, beforeItem !== itemInp.value);
    });
    updateSaveLabel();
    if (typeof refreshLogAssist_ === "function") refreshLogAssist_();
  }

  function missingPhrase(miss) {
    const parts = [];
    if (miss.date) parts.push("a date");
    if (miss.category) parts.push("a category");
    if (miss.item) parts.push("an item");
    if (miss.amount) parts.push("an amount");
    if (miss.method) parts.push("a payment method");
    return parts.join(", ").replace(/, ([^,]*)$/, " and $1");
  }

  function missOf(d) {
    const miss = {};
    if (!d.date) miss.date = true;
    if (!d.category) miss.category = true;
    if (!d.expenseItem) miss.item = true;
    if (!(d.amt > 0)) miss.amount = true;
    if (!d.method) miss.method = true;
    return miss;
  }

  // After a failed Save, keep the red markers honest while the user fixes things: they clear as each
  // field is filled, and the banner shrinks and disappears on its own. Nothing is validated before Save.
  function syncValidation() {
    const flagged = pageCards().filter(c => c.dataset.flagged); // set by a failed Save (the chip handlers clear "invalid" themselves)
    if (!flagged.length) return;
    flagged.forEach(c => {
      c.querySelectorAll(".field-missing").forEach(el => el.classList.remove("field-missing"));
      const miss = missOf(readCard(c));
      if (Object.keys(miss).length) markMissing(c, miss); else { c.classList.remove("invalid"); delete c.dataset.flagged; }
    });
    const still = pageCards().filter(c => c.dataset.flagged);
    if (!still.length) { logMsg(""); return; }
    if (!$("logStatus").hidden) {
      const c = still[0];
      logMsg(`Entry ${pageCards().indexOf(c) + 1} needs ${missingPhrase(missOf(readCard(c)))}.`, "err");
    }
  }

  function markMissing(card, miss) {
    card.classList.add("invalid");
    card.dataset.flagged = "1";
    if (miss.date) card.querySelector(".date-chip").classList.add("field-missing");
    const monthly = cardEntryKind_(card) === "expense" && cardPeriod_(card) === "monthly";
    if (miss.category && !monthly) card.querySelector(".cat-grid").classList.add("field-missing");
    if (miss.item && !card.querySelector(".items-field").hidden) card.querySelector(".items-chips").classList.add("field-missing");
    if ((miss.category || miss.item) && monthly) card.querySelector(".monthly-picker").classList.add("field-missing");
    if (miss.amount) card.querySelector(".amt-box").classList.add("field-missing");
    if (miss.method) card.querySelector(".f-chips").classList.add("field-missing");
  }

  function clearInvalid() {
    pageCards().forEach(c => {
      c.classList.remove("invalid");
      delete c.dataset.flagged;
      c.querySelectorAll(".field-missing").forEach(el => el.classList.remove("field-missing"));
    });
  }

  function persistQueue() {
    save(K.queue, queue);
    renderPending();
    renderPill();
  }

  async function submitRows() {
    if (saveLock) return;
    clearInvalid();
    const rows = pageCards().map(card => ({ card: card, d: readCard(card) }));
    // Blank extra pages are skipped; if every page is blank, point at the current one.
    let targets = rows.filter(x => !x.d.blank);
    if (!targets.length) {
      const cur = rows[Math.min(pageIdx, rows.length - 1)];
      targets = cur ? [cur] : [];
    }
    let firstBad = null;
    targets.forEach(x => {
      const miss = missOf(x.d);
      if (Object.keys(miss).length) {
        x.miss = miss;
        markMissing(x.card, miss);
        if (!firstBad) firstBad = x;
      }
    });
    if (firstBad) {
      const idx = rows.indexOf(firstBad);
      showPage(idx);
      window.scrollTo(0, 0);
      targets.forEach(x => { if (x.miss) fxClass_(x.card, "fx-err", 420); });
      fxClass_($("saveBtn"), "fx-err-btn", 430);
      logMsg(`Entry ${idx + 1} needs ${missingPhrase(firstBad.miss)}.`, "err");
      return;
    }
    logMsg("");

    // Tutorial demo: never queue or sync anything — hand the entries to the sandbox and reset.
    if (typeof tutorialDemoActive_ === "function" && tutorialDemoActive_()) {
      const demoEntries = targets.map((x, i) => ({
        id: "demo-" + Date.now() + "-" + i, loggedAt: new Date().toISOString(),
        date: x.d.date, category: x.d.category, expenseItem: x.d.expenseItem,
        description: x.d.description, method: x.d.method, amount: x.d.amount,
        period: x.d.period, receiptFileId: "", scanned: false
      }));
      resetForm();
      if (typeof refreshLogAssist_ === "function") refreshLogAssist_();
      if (typeof tutorialOnDemoEntriesSaved_ === "function") tutorialOnDemoEntriesSaved_(demoEntries);
      if (typeof toast === "function") toast("🧪 Demo only — nothing was logged", { ms: 2200 });
      return;
    }

    // Monthly mode: make sure the item is on the monthly checklist (type, budget, due day) before
    // the entry is queued. No network is needed when the item is already tracked and unchanged.
    const monthly = targets.filter(x => x.d.period === "monthly" && cardKind_(x.card) === "monthly");
    if (monthly.length && monthlyNeedsSettings_(monthly)) {
      if (saveLock) return;
      const b = $("saveBtn");
      saveLock = true;
      b.disabled = true;
      b.textContent = "Setting up monthly…";
      logMsg("Adding to your monthly checklist…", "");
      const res = await applyMonthlySetup_(monthly);
      saveLock = false;
      b.disabled = false;
      updateSaveLabel();
      if (!res.ok) {
        fxClass_($("saveBtn"), "fx-err-btn", 430);
        if (res.auth) {
          logMsg("Google sign-in expired. Tap \"Sign in again\" above, then try again. Nothing was logged yet.", "err");
        } else {
          logMsg(res.message, "err");
          window.scrollTo(0, 0);
        }
        return;
      }
      logMsg("");
    }

    const entries = targets.map(x => ({
      id: uuid(),
      loggedAt: new Date().toISOString(),
      date: x.d.date,
      category: x.d.category,
      expenseItem: x.d.expenseItem,
      description: x.d.description,
      method: x.d.method,
      amount: x.d.amount,
      period: x.d.period,
      receiptFileId: "",
      scanned: !!x.d.scanned
    }));

    // Receipts upload to Drive when online; when offline (or if the upload drops mid-way) the photo
    // is stashed in IndexedDB and uploaded with the queued entry on the next sync.
    const withPhotos = targets.map((x, i) => ({ x: x, e: entries[i] })).filter(o => o.x.d.receipt);
    if (withPhotos.length && !offline()) {
      if (saveLock) return;
      const b = $("saveBtn");
      saveLock = true;
      b.disabled = true;
      b.textContent = withPhotos.length > 1 ? "Uploading receipts…" : "Uploading receipt…";
      logMsg("Uploading receipt" + (withPhotos.length > 1 ? "s" : "") + " to your Google Drive…", "");
      try {
        for (let k = 0; k < withPhotos.length; k++) {
          const o = withPhotos[k];
          const fname = receiptFileName(o.e.date, o.e.amount, o.e.expenseItem, o.e.id, o.x.d.receipt.blob);
          o.e.receiptFileId = await driveUploadReceipt_(o.x.d.receipt.blob, fname, o.e.id);
        }
        logMsg("");
        saveLock = false;
        b.disabled = false;
      } catch (err) {
        saveLock = false;
        b.disabled = false;
        updateSaveLabel();
        const isNet = err && err.code === "network";
        if (!isNet) {
          // Auth or non-network error: nothing was logged, so clean up any partial uploads and abort.
          for (const o of withPhotos) if (o.e.receiptFileId) { await driveTrashReceipt_(o.e.receiptFileId); o.e.receiptFileId = ""; }
          if (handleAuth(err)) {
            fxClass_($("saveBtn"), "fx-err-btn", 430);
            logMsg("Google sign-in expired. Tap \"Sign in again\" above, then try again. Nothing was logged yet.", "err");
            return;
          }
          showPage(rows.indexOf(withPhotos[0].x));
          window.scrollTo(0, 0);
          fxClass_(withPhotos[0].x.card, "fx-err", 420);
          fxClass_($("saveBtn"), "fx-err-btn", 430);
          logMsg("Couldn't upload the receipt: " + (err && err.message ? err.message : friendlyError(err)) + " Nothing was logged. Try again or remove the receipt.", "err");
          return;
        }
        // Network dropped mid-upload: keep any photos already in Drive, queue the rest below.
        logMsg("");
      }
    }
    // Stash any receipt photos that still lack a Drive id (offline, or the upload dropped) for later.
    for (const o of withPhotos) {
      if (!o.e.receiptFileId) {
        try { await receiptBlobPut_(o.e.id, o.x.d.receipt.blob); o.e.pendingReceipt = true; }
        catch (e) { o.e.pendingReceipt = false; } // IndexedDB unavailable: log the entry without its photo
      }
    }

    const saveVerb = entryVerb_(targets.map(x => cardKind_(x.card)));
    lockSave(saveVerb);
    entries.forEach(e => {
      lastUsed[e.expenseItem] = { method: e.method, amt: round2_(Number(e.amount) || 0) };
      catCount[e.category] = (catCount[e.category] || 0) + 1;
    });
    const lastEntry = entries[entries.length - 1];
    const lastExp = entries.filter(e => !isIncomeCat(e.category)).pop();
    if (lastExp) lastUsed.__cat = lastExp.category;
    lastUsed.__method = lastEntry.method;
    save(K.last, lastUsed);
    save(K.catCount, catCount);

    // Everything goes through the queue: saved on the phone first, then synced.
    rememberRecentEntries_(entries);
    targets.forEach((x, i) => { if (x.card && x.card._saveRepeat) upsertRepeatFromEntry_(entries[i]); });
    syncRepeatPills_();
    queue = queue.concat(entries);
    persistQueue();
    if (typeof tutorialOnEntriesSaved_ === "function") tutorialOnEntriesSaved_(entries);
    resetForm();
    if (typeof refreshLogAssist_ === "function") refreshLogAssist_();
    fxClass_($("saveBtn"), "fx-ok", 540);
    fxClass_(pageCards()[0], "fx-enter", 420);
    try { if (typeof catCelebrate_ === "function") catCelebrate_(); } catch (e) { /* ignore */ }
    if (tab === "dashboard") renderDashboard();

    if (offline()) {
      toast(`📴 ${saveVerb.past} · ${queue.filter(q => !q.error).length} waiting to sync`, { ms: 4000 });
    } else {
      toast(`<div class="t-line">✅ ${saveVerb.past}</div><div class="t-sub">Syncing to your Sheet…</div>`, { ms: 3000 }); // instant; XP replaces it when the server answers
      if (navigator.vibrate) navigator.vibrate(15);
    }
    await flushQueue(false);
  }

  // ======================= quick batch =======================
  // Compact multi-row entry for several expenses that share a date, category and payment method
  // (e.g. a day of small purchases or several items from one receipt). Each row becomes a normal
  // queued entry, so offline handling, syncing and dashboard updates work exactly as usual.
  // "Date range" spreads every filled row across every day (or every weekday) in the range.
  let quickBatchMode = "single";   // "single" | "range"
  let quickBatchCadence = "every"; // "every" | "weekdays"

  function quickBatchDates_() {
    if (quickBatchMode !== "range") {
      return [($("qbDate") && $("qbDate").value) || todayISO()];
    }
    const from = ($("qbFrom") && $("qbFrom").value) || "";
    const to = ($("qbTo") && $("qbTo").value) || "";
    if (!from || !to || from > to) return [];
    const out = [];
    const d = new Date(from + "T00:00:00");
    const end = new Date(to + "T00:00:00");
    while (d <= end) {
      const dow = d.getDay();
      if (quickBatchCadence === "every" || (dow >= 1 && dow <= 5)) out.push(toISO(d));
      d.setDate(d.getDate() + 1);
    }
    return out;
  }

  function quickBatchSetMode_(mode) {
    quickBatchMode = mode;
    document.querySelectorAll("#quickBatchModal [data-qbmode]").forEach(b => {
      const on = b.dataset.qbmode === mode;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on);
    });
    const modal = $("quickBatchModal");
    if (modal) modal.classList.toggle("is-range", mode === "range");
    const dateField = $("qbDateField"), range = $("qbRange");
    if (dateField) dateField.hidden = mode === "range";
    if (range) range.hidden = mode !== "range";
    quickBatchUpdate_();
  }

  function quickBatchSetCadence_(cad) {
    quickBatchCadence = cad;
    document.querySelectorAll("#quickBatchModal [data-qbcad]").forEach(b => {
      const on = b.dataset.qbcad === cad;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on);
    });
    quickBatchUpdate_();
  }

  function quickBatchCats_() {
    if (!opts || !opts.categories) return [];
    return catsEverydayFirst_().filter(c => !isIncomeCat(c.name) && !isTransferCat(c.name));
  }
  function quickBatchItemOptions_(catName, chosen) {
    const cat = opts && opts.categories ? opts.categories.find(c => c.name === catName) : null;
    const items = orderedItems_(cat);
    if (!items.length) return '<option value="">No items</option>';
    if (items.length === 1) return '<option value="' + esc(items[0]) + '">' + esc(items[0]) + "</option>";
    return '<option value="">Pick item…</option>' + items.map(i =>
      '<option value="' + esc(i) + '"' + (i === chosen ? " selected" : "") + ">" + esc(i) + "</option>"
    ).join("");
  }
  function quickBatchSyncItems_(reset) {
    const catName = $("qbCat") ? $("qbCat").value : "";
    quickBatchRows_().forEach(row => {
      const sel = row.querySelector(".qb-item");
      if (!sel) return;
      const keep = reset ? "" : (sel.value || "");
      sel.innerHTML = quickBatchItemOptions_(catName, keep);
      if (!reset && keep && sel.value !== keep) sel.value = "";
    });
  }
  function quickBatchRows_() {
    return Array.from(document.querySelectorAll("#qbRows .qb-row"));
  }
  function quickBatchAddRow_(focus) {
    const box = $("qbRows");
    if (!box) return null;
    const catName = $("qbCat") ? $("qbCat").value : "";
    const row = document.createElement("div");
    row.className = "qb-row";
    row.innerHTML =
      '<div class="qb-row-line">' +
        '<select class="qb-item" aria-label="Item">' + quickBatchItemOptions_(catName, "") + "</select>" +
        '<div class="qb-amt-wrap"><span>RM</span><input type="text" inputmode="decimal" class="qb-amt money" placeholder="0.00" autocomplete="off" aria-label="Amount"></div>' +
        '<button type="button" class="qb-del" aria-label="Remove row" title="Remove row">✕</button>' +
      "</div>" +
      '<input type="text" class="qb-note" maxlength="120" placeholder="Note (optional) — e.g. Nasi lemak, kopi" autocomplete="off" aria-label="Note">';
    box.appendChild(row);
    if (focus) {
      const a = row.querySelector(".qb-amt");
      if (a) { try { a.focus({ preventScroll: true }); } catch (e) { a.focus(); } }
    }
    return row;
  }
  function quickBatchReadRow_(row) {
    const itemEl = row.querySelector(".qb-item");
    const amtEl = row.querySelector(".qb-amt");
    const noteEl = row.querySelector(".qb-note");
    const raw = ((amtEl && amtEl.value) || "").trim();
    const amt = parseFloat(raw);
    const note = ((noteEl && noteEl.value) || "").trim();
    return { el: row, item: itemEl ? itemEl.value : "", raw: raw, amount: amt > 0 ? amt : 0, desc: note, blank: !raw && !note };
  }
  function quickBatchUpdate_() {
    const rows = quickBatchRows_().map(quickBatchReadRow_);
    const valid = rows.filter(r => !r.blank && r.amount > 0);
    const days = quickBatchDates_().length;
    const total = valid.length * days;
    const sum = valid.reduce((s, r) => s + r.amount, 0) * days;
    const el = $("qbTotal");
    if (el) {
      if (quickBatchMode === "range") {
        el.textContent = days
          ? (days === 1 ? "1 day × " : days + " days × ") + valid.length + (valid.length === 1 ? " row = " : " rows = ") + total + (total === 1 ? " entry · " : " entries · ") + rm(sum)
          : "Pick From & To dates";
      } else {
        el.textContent = valid.length + (valid.length === 1 ? " entry · " : " entries · ") + rm(sum);
      }
    }
    const btn = $("qbSave");
    if (btn) btn.textContent = total ? "💸 Save " + total + " · " + rm(sum) : "💸 Save";
  }
  function quickBatchMsg_(text) {
    const msg = $("qbMsg");
    if (!msg) return;
    msg.textContent = text || "";
    msg.hidden = !text;
    msg.className = "msg err";
  }
  function quickBatchClearInvalid_() {
    quickBatchRows_().forEach(r => {
      r.classList.remove("invalid");
      r.querySelectorAll(".field-missing").forEach(x => x.classList.remove("field-missing"));
    });
  }
  function openQuickBatch() {
    const modal = $("quickBatchModal");
    if (!modal || !opts) return;
    const cats = quickBatchCats_();
    const card = pageCards()[pageIdx] || null;
    const d = card ? readCard(card) : null;
    const dateEl = $("qbDate"), catEl = $("qbCat"), methodEl = $("qbMethod");
    if (dateEl) dateEl.value = (d && d.date) || todayISO();
    // Reset to a single day each open; pre-fill the range's From/To with the same date.
    quickBatchSetMode_("single");
    quickBatchSetCadence_("every");
    const fromEl = $("qbFrom"), toEl = $("qbTo");
    if (fromEl) fromEl.value = (d && d.date) || todayISO();
    if (toEl) toEl.value = (d && d.date) || todayISO();
    if (catEl) {
      catEl.innerHTML = cats.map(c => '<option value="' + esc(c.name) + '">' + catIcon(c.name) + " " + esc(c.name) + "</option>").join("");
      const want = d && d.category && cats.some(c => c.name === d.category) ? d.category
        : lastUsed.__cat && cats.some(c => c.name === lastUsed.__cat) ? lastUsed.__cat
        : (cats[0] ? cats[0].name : "");
      catEl.value = want;
    }
    if (methodEl) {
      const methods = orderedMethods_();
      methodEl.innerHTML = methods.map(m => '<option value="' + esc(m) + '">' + esc(methodLabel(m)) + "</option>").join("");
      const wantM = d && d.method && methods.indexOf(d.method) >= 0 ? d.method
        : lastUsed.__method && methods.indexOf(lastUsed.__method) >= 0 ? lastUsed.__method
        : (methods[0] || "");
      methodEl.value = wantM;
    }
    const rows = $("qbRows");
    if (rows) rows.innerHTML = "";
    quickBatchAddRow_(false);
    quickBatchUpdate_();
    quickBatchMsg_("");
    modal.hidden = false;
  }
  function closeQuickBatch() {
    const modal = $("quickBatchModal");
    if (modal) modal.hidden = true;
    quickBatchMsg_("");
    quickBatchClearInvalid_();
  }
  function quickBatchSave() {
    if (!opts) return;
    const dates = quickBatchDates_();
    const catEl = $("qbCat"), methodEl = $("qbMethod");
    const catName = catEl ? catEl.value : "";
    const method = methodEl ? methodEl.value : "";
    const allRows = quickBatchRows_().map(quickBatchReadRow_);
    const active = allRows.filter(r => !r.blank);
    quickBatchClearInvalid_();
    const fail = (text, rowEl, fieldSel) => {
      quickBatchMsg_(text);
      if (rowEl) {
        rowEl.classList.add("invalid");
        const f = fieldSel ? rowEl.querySelector(fieldSel) : null;
        if (f) { f.classList.add("field-missing"); try { f.focus({ preventScroll: true }); } catch (e) { f.focus(); } }
      }
      const save = $("qbSave");
      if (save && typeof fxClass_ === "function") fxClass_(save, "fx-err-btn", 430);
    };
    if (!catName) { fail("Pick a category for the batch."); return; }
    if (!method) { fail("Pick a payment method for the batch."); return; }
    if (!active.length) { fail("Add at least one amount before saving."); return; }
    for (let i = 0; i < active.length; i++) {
      const r = active[i];
      const rowNo = allRows.indexOf(r) + 1;
      if (!r.item) { fail("Row " + rowNo + " needs an item.", r.el, ".qb-item"); return; }
      if (!(r.amount > 0)) { fail("Row " + rowNo + " needs an amount.", r.el, ".qb-amt"); return; }
    }
    if (!dates.length) { fail("Pick a start and end date for the range."); return; }
    const planned = dates.length * active.length;
    if (planned > 200) {
      quickBatchMsg_("That's " + planned + " entries — the limit is 200. Narrow the date range or remove rows.");
      const saveBtn = $("qbSave");
      if (saveBtn && typeof fxClass_ === "function") fxClass_(saveBtn, "fx-err-btn", 430);
      return;
    }
    const entries = [];
    dates.forEach(date => active.forEach(r => {
      entries.push({
        id: uuid(),
        loggedAt: new Date().toISOString(),
        date: date,
        category: catName,
        expenseItem: r.item,
        description: r.desc,
        method: method,
        amount: r.amount.toFixed(2),
        receiptFileId: "",
        scanned: false
      });
    }));
    const verb = entryVerb_([entryKind_(catName)]);
    if (typeof tutorialDemoActive_ === "function" && tutorialDemoActive_()) {
      closeQuickBatch();
      if (typeof tutorialOnDemoEntriesSaved_ === "function") tutorialOnDemoEntriesSaved_(entries);
      if (typeof toast === "function") toast("🧪 Demo only — nothing was logged", { ms: 2200 });
      return;
    }
    entries.forEach(e => {
      lastUsed[e.expenseItem] = { method: e.method, amt: round2_(Number(e.amount) || 0) };
      catCount[e.category] = (catCount[e.category] || 0) + 1;
    });
    lastUsed.__cat = catName;
    lastUsed.__method = method;
    save(K.last, lastUsed);
    save(K.catCount, catCount);
    // Everything goes through the queue, exactly like a normal Log save: saved first, then synced.
    rememberRecentEntries_(entries);
    queue = queue.concat(entries);
    persistQueue();
    closeQuickBatch();
    if (typeof refreshLogAssist_ === "function") refreshLogAssist_();
    const mainSave = $("saveBtn");
    if (mainSave && typeof fxClass_ === "function") fxClass_(mainSave, "fx-ok", 540);
    try { if (typeof catCelebrate_ === "function") catCelebrate_(); } catch (e) { /* ignore */ }
    if (tab === "dashboard" && typeof renderDashboard === "function") renderDashboard();
    const n = entries.length;
    if (offline()) {
      toast("📴 " + verb.past + " " + n + " · " + queue.filter(q => !q.error).length + " waiting to sync", { ms: 4000 });
    } else {
      toast('<div class="t-line">✅ ' + esc(verb.past) + " " + n + " " + (n === 1 ? "entry" : "entries") + '</div><div class="t-sub">Syncing to your Sheet…</div>', { ms: 3000 });
      if (typeof navigator !== "undefined" && navigator.vibrate) navigator.vibrate(15);
    }
    flushQueue(false);
  }
  function initQuickBatch_() {
    const modal = $("quickBatchModal");
    if (!modal || modal.dataset.wired) return;
    modal.dataset.wired = "1";
    // The launch button (⚡ Batch) lives in each entry header and is handled by the rowsContainer delegation.
    $("qbClose").addEventListener("click", closeQuickBatch);
    $("qbCancel").addEventListener("click", closeQuickBatch);
    modal.addEventListener("click", e => { if (e.target === modal) closeQuickBatch(); });
    $("qbCat").addEventListener("change", () => { quickBatchSyncItems_(true); quickBatchUpdate_(); });
    modal.querySelectorAll("[data-qbmode]").forEach(b => b.addEventListener("click", () => quickBatchSetMode_(b.dataset.qbmode)));
    modal.querySelectorAll("[data-qbcad]").forEach(b => b.addEventListener("click", () => quickBatchSetCadence_(b.dataset.qbcad)));
    ["qbFrom", "qbTo"].forEach(id => { const el = $(id); if (el) el.addEventListener("change", quickBatchUpdate_); });
    $("qbAddRow").addEventListener("click", () => {
      const row = quickBatchAddRow_(true);
      if (row) {
        quickBatchMsg_("");
        if (row.scrollIntoView) { try { row.scrollIntoView({ block: "nearest" }); } catch (e) { /* ignore */ } }
      }
    });
    $("qbSave").addEventListener("click", quickBatchSave);
    const rowsBox = $("qbRows");
    rowsBox.addEventListener("input", e => {
      const row = e.target.closest(".qb-row");
      if (row) { row.classList.remove("invalid"); e.target.classList.remove("field-missing"); }
      quickBatchUpdate_();
    });
    rowsBox.addEventListener("change", e => {
      if (!e.target.classList.contains("qb-item")) return;
      e.target.classList.remove("field-missing");
      const row = e.target.closest(".qb-row");
      if (row) row.classList.remove("invalid");
    });
    rowsBox.addEventListener("focusout", e => {
      if (!e.target.classList.contains("qb-amt")) return;
      const v = parseFloat(e.target.value);
      if (v > 0) e.target.value = v.toFixed(2);
      quickBatchUpdate_();
    });
    rowsBox.addEventListener("click", e => {
      const del = e.target.closest(".qb-del");
      if (!del) return;
      const row = del.closest(".qb-row"), all = quickBatchRows_();
      if (all.length <= 1) {
        const amt = row.querySelector(".qb-amt"), note = row.querySelector(".qb-note");
        if (amt) amt.value = "";
        if (note) note.value = "";
        quickBatchSyncItems_(true);
      } else {
        row.remove();
      }
      quickBatchUpdate_();
    });
    rowsBox.addEventListener("keydown", e => {
      if (e.key !== "Enter") return;
      const amt = e.target.closest(".qb-amt"), note = e.target.closest(".qb-note");
      if (!amt && !note) return;
      e.preventDefault();
      const all = quickBatchRows_(), row = e.target.closest(".qb-row"), idx = all.indexOf(row);
      if (idx < all.length - 1) {
        const next = all[idx + 1].querySelector(".qb-amt");
        if (next) next.focus();
        return;
      }
      const r = quickBatchReadRow_(row);
      if (!(r.amount > 0)) {
        row.classList.add("invalid");
        const a = row.querySelector(".qb-amt");
        if (a) { a.classList.add("field-missing"); try { a.focus({ preventScroll: true }); } catch (err) { /* ignore */ } }
        return;
      }
      const fresh = quickBatchAddRow_(true);
      if (fresh && fresh.scrollIntoView) { try { fresh.scrollIntoView({ block: "nearest" }); } catch (err) { /* ignore */ } }
      quickBatchUpdate_();
    });
  }

  // ======================= repeat & recurring helpers =======================
  // Remember recently saved entries locally so repeat chips and bill prefills work straight away,
  // even before the next dashboard fetch brings the synced rows back.
  function rememberRecentEntries_(entries) {
    try {
      const list = load(K.recent, []) || [];
      (entries || []).forEach(e => {
        if (!e || !e.id) return;
        list.push({ id: e.id, date: e.date, category: e.category, expenseItem: e.expenseItem, description: e.description, method: e.method, amount: Number(e.amount) || 0 });
      });
      save(K.recent, list.slice(-160));
    } catch (e) { /* storage full or blocked */ }
  }
  // All known entries (cached dashboard periods, offline queue, locally remembered saves), deduped by id.
  function knownLogEntries_() {
    const map = {};
    const add = r => {
      if (!r) return;
      const id = String(r.id || ("row:" + (r.row != null ? r.row : "") + ":" + (r.date || "") + ":" + (r.expenseItem || r.item || "") + ":" + (r.amount || "")));
      if (map[id]) return;
      const item = String(r.expenseItem || r.item || "").trim();
      const cat = String(r.category || "").trim();
      const amt = Number(r.amount) || 0;
      if (!item || !cat || !(amt > 0)) return;
      const desc = String(r.description != null ? r.description : (r.remark || r.payee || "")).trim();
      map[id] = { id: id, date: String(r.date || ""), category: cat, expenseItem: item, description: desc, method: String(r.method || "").trim(), amount: amt };
    };
    try {
      const cache = load(K.dash, {}) || {};
      Object.keys(cache).forEach(k => { ((cache[k] && cache[k].rows) || []).forEach(add); });
    } catch (e) { /* ignore */ }
    (queue || []).forEach(add);
    try { (load(K.recent, []) || []).forEach(add); } catch (e) { /* ignore */ }
    return Object.keys(map).map(k => map[k]);
  }
  // ======================= repeat templates (saved by the user) =======================
  // A repeat is explicitly saved: via the 🔁 Repeat toggle when logging, or the 🔁 button on a
  // past entry in Entries / Search. Identity = category + item + description (normalised), so the
  // same regular expense never creates duplicates.
  function repeatKeyOf_(category, item, description) {
    const clean = s => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
    return clean(category) + "|" + clean(item) + "|" + clean(description);
  }
  function loadRepeats_() {
    try {
      const raw = (typeof tutorialDemoActive_ === "function" && tutorialDemoActive_() && typeof tutorialDemoRepeats_ === "function")
        ? tutorialDemoRepeats_()
        : load(K.repeats, []);
      if (!Array.isArray(raw)) return [];
      return raw.filter(t => t && t.category && t.item && Number(t.amount) > 0).map(t => {
        const description = String(t.description || "").trim();
        return {
          key: repeatKeyOf_(t.category, t.item, description),
          category: String(t.category), item: String(t.item), description: description,
          method: String(t.method || ""), amount: Number(t.amount) || 0, ts: Number(t.ts) || 0
        };
      });
    } catch (e) { return []; }
  }
  function saveRepeats_(list) {
    if (typeof tutorialDemoActive_ === "function" && tutorialDemoActive_()) {
      if (typeof tutorialDemoSaveRepeats_ === "function") tutorialDemoSaveRepeats_(list);
      return;
    }
    try { save(K.repeats, (list || []).slice(0, 40)); } catch (e) { /* ignore */ }
  }
  function repeatFromEntry_(r) {
    const cat = String(r.category || "").trim();
    const item = String(r.expenseItem || r.item || "").trim();
    const desc = String(r.description != null ? r.description : (r.remark || r.payee || "")).trim();
    const amount = Number(r.amount) || 0;
    if (!cat || !item || !(amount > 0)) return null;
    return {
      key: repeatKeyOf_(cat, item, desc), category: cat, item: item, description: desc,
      method: String(r.method || "").trim(), amount: amount, ts: Number(r.ts) || Date.now()
    };
  }
  // Income (Salary etc.) can be saved too; transfers and monthly-checklist items (Fixed/Variable)
  // have their own flows and stay out of the Frequent List.
  function repeatEligibleEntry_(r) {
    if (!r || r.pending) return false;
    const cat = String(r.category || "").trim();
    const item = String(r.expenseItem || r.item || "").trim();
    if (!cat || !item || !(Number(r.amount) > 0)) return false;
    if (isTransferCat(cat)) return false;
    const t = opts && opts.types ? opts.types[item] : "";
    if (t === "Fixed" || t === "Variable" || t === "Transfer") return false;
    return true;
  }
  // True when a repeat template is income — privacy mode masks its amount in the Frequent List.
  function repeatIsIncome_(t) {
    if (!t) return false;
    if (isIncomeCat(t.category)) return true;
    const item = String(t.item || t.expenseItem || "").trim();
    if (!item) return false;
    if (opts && opts.types && opts.types[item] === "Income") return true;
    const low = item.toLowerCase();
    return !!((opts && opts.incomes) || []).some(n => String(n).trim().toLowerCase() === low);
  }
  function upsertRepeatFromEntry_(entry) {
    if (!repeatEligibleEntry_(entry)) return null;
    const tpl = repeatFromEntry_(entry);
    if (!tpl) return null;
    const list = loadRepeats_();
    const i = list.findIndex(t => t.key === tpl.key);
    const added = i < 0;
    if (i >= 0) {
      tpl.ts = list[i].ts || Date.now();
      list.splice(i, 1);
    }
    list.unshift(tpl);
    saveRepeats_(list);
    if (typeof tutorialOnRepeatSaved_ === "function") tutorialOnRepeatSaved_(tpl);
    return { added: added, template: tpl };
  }
  function addRepeatFromValues_(vals) {
    const tpl = repeatFromEntry_(vals);
    if (!tpl) return { ok: false, reason: "invalid" };
    const list = loadRepeats_();
    if (list.some(t => t.key === tpl.key)) return { ok: false, reason: "dupe", template: tpl };
    list.unshift(tpl);
    saveRepeats_(list);
    if (typeof tutorialOnRepeatSaved_ === "function") tutorialOnRepeatSaved_(tpl);
    return { ok: true, added: true, template: tpl };
  }
  // Add a shortcut without logging: the Frequent List "＋ Add item" form.
  let repeatAddBusy = false;
  function repeatAddEligibleItem_(catName, item) {
    const cat = opts && opts.categories ? opts.categories.find(c => c.name === catName) : null;
    if (!cat || cat.items.indexOf(item) === -1) return false;
    if (isTransferCat(catName) || isIncomeCat(catName)) return !isTransferCat(catName) && !/^transfers?$/i.test(item);
    const t = opts && opts.types ? opts.types[item] : "";
    return t !== "Fixed" && t !== "Variable" && t !== "Transfer";
  }
  function renderRepeatAddItems_() {
    const catSel = $("ra-cat"), itemSel = $("ra-item");
    if (!catSel || !itemSel) return;
    const cats = orderedCategories_().filter(c => !isTransferCat(c.name));
    const want = catSel.value && cats.some(c => c.name === catSel.value) ? catSel.value : "";
    catSel.innerHTML = cats.map(c => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join("");
    catSel.value = want || (cats[0] ? cats[0].name : "");
    const cat = cats.find(c => c.name === catSel.value);
    const items = cat ? orderedItems_(cat).filter(i => repeatAddEligibleItem_(cat.name, i)) : [];
    itemSel.innerHTML = items.length
      ? items.map(i => `<option value="${esc(i)}">${esc(i)}</option>`).join("")
      : '<option value="">No suitable items</option>';
    if (items.length) itemSel.value = items[0];
  }
  function openRepeatAddModal_() {
    if (!opts || !cfg) return;
    const modal = $("repeatAddModal");
    if (!modal) return;
    const catSel = $("ra-cat"), methodSel = $("ra-method"), msg = $("raMsg");
    if (msg) { msg.hidden = true; msg.textContent = ""; }
    if ($("ra-desc")) $("ra-desc").value = "";
    if ($("ra-amt")) $("ra-amt").value = "";
    if (catSel) catSel.value = "";
    renderRepeatAddItems_();
    if (methodSel) {
      const methods = orderedMethods_();
      methodSel.innerHTML = methods.map(m => `<option value="${esc(m)}">${esc(methodLabel(m))}</option>`).join("");
      const pref = lastUsed && lastUsed.__method && methods.indexOf(lastUsed.__method) !== -1 ? lastUsed.__method : (methods[0] || "");
      methodSel.value = pref;
    }
    repeatAddBusy = false;
    modal.hidden = false;
    if ($("ra-amt")) { try { $("ra-amt").focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  }
  function closeRepeatAddModal_() {
    const modal = $("repeatAddModal");
    if (modal) modal.hidden = true;
    repeatAddBusy = false;
  }
  function saveRepeatAdd_() {
    if (repeatAddBusy) return;
    const msg = $("raMsg");
    const say = t => { if (!msg) return; msg.hidden = !t; msg.textContent = t || ""; };
    if (offline() && typeof offline === "function" && !window.BQ_NATIVE) { /* local list still works offline */ }
    const category = $("ra-cat") ? $("ra-cat").value : "";
    const item = $("ra-item") ? $("ra-item").value : "";
    const desc = $("ra-desc") ? $("ra-desc").value.trim() : "";
    const method = $("ra-method") ? $("ra-method").value : "";
    const amount = parseFloat(($("ra-amt") && $("ra-amt").value) || "");
    if (!category || !item) { say("Pick a category and an item."); return; }
    if (!(amount > 0)) { say("Enter an amount greater than 0."); return; }
    const vals = { category: category, expenseItem: item, item: item, description: desc, method: method, amount: amount };
    if (!repeatEligibleEntry_(vals)) { say("That item can't be a shortcut. Transfers and monthly-checklist items stay out of the Frequent List."); return; }
    const res = addRepeatFromValues_(vals);
    if (res.ok) {
      closeRepeatAddModal_();
      syncRepeatPills_();
      if (!$("repeatsModal").hidden) renderRepeatsSheet_();
      if (typeof toast === "function") toast("Added to Frequent List — " + esc(desc || item), { ms: 2200 });
    } else if (res.reason === "dupe") {
      say("That shortcut is already in your Frequent List.");
    } else {
      say("Couldn't add that shortcut — check the fields and try again.");
    }
  }
  // Small 🔁 pill on entry rows (Entries list + Search results): 🔁 = add, ✓🔁 = already saved.
  function repeatRowBtnHtml_(r) {
    if (!repeatEligibleEntry_(r)) return "";
    const tpl = repeatFromEntry_(r);
    if (!tpl) return "";
    const saved = !!loadRepeats_().find(t => t.key === tpl.key);
    const label = saved ? "In Frequent List — tap to remove" : "Add to Frequent List";
    return '<button type="button" class="rep-pill' + (saved ? " is-saved" : "") + '" data-rep-add="1"' +
      ' data-rep-key="' + esc(tpl.key) + '" data-rep-cat="' + esc(tpl.category) + '" data-rep-item="' + esc(tpl.item) + '"' +
      ' data-rep-desc="' + esc(tpl.description) + '" data-rep-method="' + esc(tpl.method) + '" data-rep-amt="' + esc(String(tpl.amount)) + '"' +
      ' aria-label="' + esc(label) + '" title="' + esc(label) + '">' + (saved ? "✓ Frequent" : "＋ Frequent") + "</button>";
  }
  function syncRepeatPills_() {
    const saved = {};
    loadRepeats_().forEach(t => { saved[t.key] = true; });
    document.querySelectorAll("[data-rep-add]").forEach(btn => {
      const on = !!saved[btn.dataset.repKey || ""];
      const label = on ? "In Frequent List — tap to remove" : "Add to Frequent List";
      btn.classList.toggle("is-saved", on);
      btn.textContent = on ? "✓ Frequent" : "＋ Frequent";
      btn.setAttribute("aria-label", on ? "In Frequent List. Tap to remove" : "Add to Frequent List");
      btn.title = label;
    });
  }
  // Removing a saved repeat asks first (used by the entry pill, the edit modal, and the list trash).
  let repeatRemovePending = null;
  function askRemoveRepeat_(tpl, onDone) {
    if (!tpl) return;
    const modal = $("repeatRemoveModal");
    if (!modal) { removeRepeatByKey_(tpl.key); syncRepeatPills_(); if (onDone) onDone(); return; }
    repeatRemovePending = { key: tpl.key, onDone: typeof onDone === "function" ? onDone : null };
    const txt = $("repeatRemoveText");
    if (txt) txt.textContent = "“" + (tpl.description || tpl.item) + "” will be removed from your Frequent List. Past entries are not changed.";
    modal.hidden = false;
  }
  function closeRemoveRepeat_() {
    const modal = $("repeatRemoveModal");
    if (modal) modal.hidden = true;
    repeatRemovePending = null;
  }
  function removeRepeatByKey_(key) {
    const cur = loadRepeats_();
    const gone = cur.find(t => t.key === key);
    if (gone) saveRepeats_(cur.filter(t => t.key !== key));
    return gone;
  }
  function confirmRemoveRepeat_() {
    const pending = repeatRemovePending;
    if (!pending) { closeRemoveRepeat_(); return; }
    const key = pending.key, onDone = pending.onDone;
    closeRemoveRepeat_();
    const gone = removeRepeatByKey_(key);
    syncRepeatPills_();
    if (!$("repeatsModal").hidden) renderRepeatsSheet_();
    if (typeof syncEditRepeatBtn_ === "function") syncEditRepeatBtn_();
    if (gone && typeof toast === "function") toast("Removed " + esc(gone.description || gone.item) + " from Frequent List", { ms: 2000 });
    if (onDone) onDone();
  }
  function addRepeatFromRowBtn_(btn) {
    if (!btn) return;
    const vals = repeatFromEntry_({
      category: btn.dataset.repCat, expenseItem: btn.dataset.repItem,
      description: btn.dataset.repDesc, method: btn.dataset.repMethod, amount: Number(btn.dataset.repAmt) || 0
    });
    if (!vals) return;
    const existing = loadRepeats_().find(t => t.key === vals.key);
    if (existing) {
      // Already saved: never add a duplicate — offer to remove it instead.
      askRemoveRepeat_(existing, () => { syncRepeatPills_(); });
      return;
    }
    const res = addRepeatFromValues_(vals);
    syncRepeatPills_();
    if (typeof toast === "function" && res.ok) toast("Added to Frequent List — " + esc(vals.description || vals.item), { ms: 2200 });
    const modal = $("repeatsModal");
    if (modal && !modal.hidden) renderRepeatsSheet_();
    if (typeof syncEditRepeatBtn_ === "function") syncEditRepeatBtn_();
  }
  function setRepeatToggle_(card, on) {
    if (!card) return;
    const btn = card.querySelector(".repeat-toggle");
    card._saveRepeat = !!on;
    if (btn) {
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.textContent = on ? "⭐ Frequent ✓" : "⭐ Frequent";
    }
    const hint = card.querySelector(".repeat-hint");
    if (hint) hint.hidden = !on;
  }
  // Repeats library sheet (view saved repeats, tap one to fill the form, remove).
  function renderRepeatsSheet_() {
    const box = $("repeatsList");
    if (!box) return;
    const list = loadRepeats_();
    if (!list.length) {
      box.innerHTML = '<div class="repeats-empty">Nothing here yet — tap “How it works” for how to add your regular expenses or income.</div>';
      return;
    }
    box.innerHTML = list.map(t => {
      const name = t.description || t.item;
      const meta = [t.category, t.item, t.method].filter(Boolean).join(" · ");
      return '<div class="repeat-item">' +
        '<button type="button" class="repeat-row" data-repeat-use="' + esc(t.key) + '">' +
          '<span class="repeat-row-ico" aria-hidden="true">' + catIcon(t.category) + "</span>" +
          '<span class="repeat-row-main"><span class="repeat-row-name">' + esc(name) + '</span><span class="repeat-row-meta">' + esc(meta) + "</span></span>" +
          '<span class="repeat-row-amt">' + esc(repeatIsIncome_(t) ? rmv(t.amount) : rm(t.amount)) + "</span>" +
        "</button>" +
        '<button type="button" class="repeat-row-del" data-repeat-del="' + esc(t.key) + '" aria-label="Remove ' + esc(name) + ' from Frequent List" title="Remove from Frequent List">🗑</button>' +
      "</div>";
    }).join("");
  }
  function openRepeatsSheet_() {
    const modal = $("repeatsModal");
    if (!modal) return;
    renderRepeatsSheet_();
    modal.hidden = false;
  }
  function closeRepeatsSheet_() {
    const modal = $("repeatsModal");
    if (modal) modal.hidden = true;
  }
  // Repeat control inside the Edit entry modal (covers entries opened from Dashboard or Search).
  function editRepeatValues_() {
    const num = parseFloat($("e-amt") ? $("e-amt").value : "");
    return {
      category: $("e-cat") ? $("e-cat").value : "",
      expenseItem: $("e-item") ? $("e-item").value : "",
      description: $("e-desc") ? $("e-desc").value.trim() : "",
      method: $("e-method") ? $("e-method").value : "",
      amount: isFinite(num) && num > 0 ? num : 0
    };
  }
  function syncEditRepeatBtn_() {
    const btn = $("e-repeatBtn");
    if (!btn) return;
    const vals = editRepeatValues_();
    if (!repeatEligibleEntry_(vals)) { btn.hidden = true; return; }
    const tpl = repeatFromEntry_(vals);
    const saved = !!(tpl && loadRepeats_().some(t => t.key === tpl.key));
    btn.hidden = false;
    btn.classList.toggle("is-saved", saved);
    btn.setAttribute("aria-pressed", saved ? "true" : "false");
    btn.textContent = saved ? "⭐ Frequent ✓" : "⭐ Frequent";
    btn.title = saved ? "In Frequent List — tap to remove" : "Add this entry to your Frequent List";
  }
  function toggleEditRepeat_() {
    const vals = editRepeatValues_();
    if (!repeatEligibleEntry_(vals)) return;
    const tpl = repeatFromEntry_(vals);
    if (!tpl) { if (typeof toast === "function") toast("Enter an amount before adding to Frequent List", { ms: 2000 }); return; }
    const existing = loadRepeats_().find(t => t.key === tpl.key);
    if (existing) { askRemoveRepeat_(existing, () => syncEditRepeatBtn_()); return; }
    const res = addRepeatFromValues_(vals);
    if (res.ok) {
      syncRepeatPills_();
      syncEditRepeatBtn_();
      if (!$("repeatsModal").hidden) renderRepeatsSheet_();
      if (typeof toast === "function") toast("Added to Frequent List — " + esc(tpl.description || tpl.item), { ms: 2200 });
    } else if (res.reason === "dupe") {
      syncRepeatPills_();
      syncEditRepeatBtn_();
    }
  }
  function useRepeatByKey_(key) {
    const t = loadRepeats_().find(x => x.key === key);
    if (!t) return;
    closeRepeatsSheet_();
    prefillLogEntry_({
      date: todayISO(), category: t.category, item: t.item, description: t.description, method: t.method, amount: t.amount
    });
    const verb = repeatIsIncome_(t) ? "Collect" : "Spend";
    if (typeof toast === "function") toast("📝 Filled — check it and tap " + verb, { ms: 2000 });
  }
  function initRepeatsUi_() {
    const modal = $("repeatsModal");
    if (modal && !modal.dataset.wired) {
      modal.dataset.wired = "1";
      const closeBtn = $("repeatsClose");
      if (closeBtn) closeBtn.addEventListener("click", closeRepeatsSheet_);
      modal.addEventListener("click", e => { if (e.target === modal) closeRepeatsSheet_(); });
      const list = $("repeatsList");
      if (list) list.addEventListener("click", e => {
        const del = e.target.closest("[data-repeat-del]");
        if (del) {
          const t = loadRepeats_().find(x => x.key === del.dataset.repeatDel);
          if (t) askRemoveRepeat_(t, () => { if (!$("repeatsModal").hidden) renderRepeatsSheet_(); });
          return;
        }
        const use = e.target.closest("[data-repeat-use]");
        if (use) useRepeatByKey_(use.dataset.repeatUse);
      });
    }
    const rm = $("repeatRemoveModal");
    if (rm && !rm.dataset.wired) {
      rm.dataset.wired = "1";
      const cancel = $("repeatRemoveCancel"), ok = $("repeatRemoveOk");
      if (cancel) cancel.addEventListener("click", closeRemoveRepeat_);
      if (ok) ok.addEventListener("click", confirmRemoveRepeat_);
      rm.addEventListener("click", e => { if (e.target === rm) closeRemoveRepeat_(); });
    }
    const addBtn = $("repeatAddBtn");
    if (addBtn && !addBtn.dataset.wired) {
      addBtn.dataset.wired = "1";
      addBtn.addEventListener("click", openRepeatAddModal_);
    }
    const ra = $("repeatAddModal");
    if (ra && !ra.dataset.wired) {
      ra.dataset.wired = "1";
      const raCancel = $("raCancel"), raSave = $("raSave"), raCat = $("ra-cat");
      if (raCancel) raCancel.addEventListener("click", closeRepeatAddModal_);
      if (raSave) raSave.addEventListener("click", saveRepeatAdd_);
      if (raCat) raCat.addEventListener("change", renderRepeatAddItems_);
      ra.addEventListener("click", e => { if (e.target === ra) closeRepeatAddModal_(); });
      ra.addEventListener("keydown", e => {
        if (e.key === "Escape") closeRepeatAddModal_();
        else if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); saveRepeatAdd_(); }
      });
    }
    syncRepeatPills_();
  }
  // Recent descriptions (merchant-like notes) offered as quick chips under the Log note field.
  function recentDescriptions_(limit) {
    const map = {};
    knownLogEntries_().forEach(e => {
      const d = String(e.description || "").trim();
      if (!d) return;
      const k = d.toLowerCase();
      const it = map[k] || (map[k] = { text: d, count: 0, last: "" });
      it.count++;
      if (e.date >= it.last) { it.last = e.date; it.text = d; }
    });
    return Object.keys(map).map(k => map[k])
      .sort((a, b) => b.count - a.count || (a.last < b.last ? 1 : a.last > b.last ? -1 : 0))
      .slice(0, limit || 5).map(x => x.text);
  }
  function renderDescSuggest_(card) {
    const wrap = card && card.querySelector(".desc-suggest");
    if (!wrap) return;
    const desc = card.querySelector(".f-desc");
    const cur = desc ? desc.value.trim().toLowerCase() : "";
    const list = recentDescriptions_(5).filter(d => d.toLowerCase() !== cur);
    if (!list.length) { wrap.hidden = true; wrap.innerHTML = ""; return; }
    wrap.innerHTML = list.map(d => '<button type="button" class="desc-chip" data-desc-pick="' + esc(d) + '">' + esc(d) + "</button>").join("");
    wrap.hidden = false;
  }
  // Monthly bills (Fixed / Variable items) not yet logged this month. Server game state supplies
  // budget/dueDay/status; entries waiting in the local queue count as logged straight away.
  function recurringBills_() {
    const bills = game && game.bills && Array.isArray(game.bills.items) ? game.bills.items : [];
    const thisMonth = todayISO().slice(0, 7);
    const queuedItems = {};
    (queue || []).forEach(q => { if (q && !q.error && String(q.date || "").slice(0, 7) === thisMonth) queuedItems[String(q.expenseItem || "")] = true; });
    const all = bills.map(b => {
      const serverDone = b.status === "paid" || b.status === "late";
      return Object.assign({}, b, { done: serverDone || !!queuedItems[String(b.item || "")] });
    });
    const rank = b => (b.status === "overdue" ? 0 : b.status === "due-soon" ? 1 : 2);
    const due = all.filter(b => !b.done).sort((a, b) => rank(a) - rank(b) || (Number(a.dueDay) || 99) - (Number(b.dueDay) || 99));
    return { all: all, due: due };
  }
  // Template for a bill's Log action: reuses the last matching entry's description/method/amount
  // (or the bill's own name and budget when there's no history yet).
  function billTemplate_(bill) {
    let last = null;
    knownLogEntries_().forEach(e => {
      if (e.expenseItem !== bill.item || e.category !== bill.category) return;
      if (!last || e.date >= last.date) last = e;
    });
    return {
      date: todayISO(),
      category: bill.category,
      item: bill.item,
      description: last && last.description ? last.description : String(bill.item || ""),
      method: last && last.method ? last.method : (lastUsed.__method || ""),
      amount: last && last.amount > 0 ? last.amount : (Number(bill.budget) || 0),
      dueDay: Number(bill.dueDay) || 0
    };
  }
  function billFromButton_(item, category) {
    return ((game && game.bills && game.bills.items) || []).find(b => String(b.item) === String(item) && String(b.category || "") === String(category || ""))
      || { item: item, category: category, budget: 0, dueDay: 0 };
  }
  function dueLabel_(b) {
    const day = Number(b.dueDay);
    if (!(day > 0)) return b.category;
    const suffix = (day % 10 === 1 && day !== 11) ? "st" : (day % 10 === 2 && day !== 12) ? "nd" : (day % 10 === 3 && day !== 13) ? "rd" : "th";
    return b.category + " · due " + day + suffix;
  }
  let recurringBillsOpen = false; // Log: compact monthly-bills bar expanded to list every due bill
  function closeLogToolsMenus_(except) {
    document.querySelectorAll(".log-tools-wrap").forEach(w => {
      if (except && w === except) return;
      const menu = w.querySelector(".log-tools-menu"), btn = w.querySelector("[data-tools-toggle]");
      if (menu) menu.hidden = true;
      if (btn) btn.setAttribute("aria-expanded", "false");
    });
  }
  function renderRecurringLog_() {
    const card = $("recurringCard");
    if (!card) return;
    if (typeof tutorialDemoActive_ === "function" && tutorialDemoActive_()) {
      card.hidden = true;
      card.innerHTML = "";
      card.classList.remove("is-open");
      return;
    }
    const data = recurringBills_();
    const due = data.due;
    // Only surfaces when something is due; the full checklist lives in Progress → Monthly checklist.
    if (!data.all.length || !due.length) {
      card.hidden = true;
      card.innerHTML = "";
      card.classList.remove("is-open");
      return;
    }
    card.hidden = false;
    const first = due[0];
    const st = first.status === "overdue" ? "overdue" : first.status === "due-soon" ? "due-soon" : "pending";
    const statusTxt = first.status === "overdue" ? " · overdue" : first.status === "due-soon" ? " · due soon" : "";
    const canExpand = due.length > 1;
    const open = canExpand && recurringBillsOpen;
    card.classList.toggle("is-open", open);
    card.classList.toggle("is-overdue", st === "overdue");
    let html = '<div class="recurring-bar">' +
      '<span class="recurring-bar-ico" aria-hidden="true">📅</span>' +
      '<span class="recurring-bar-main" title="' + esc(dueLabel_(first) + statusTxt) + '">' +
        '<span class="rb-count">' + due.length + " " + (due.length === 1 ? "item" : "items") + " due</span>" +
        '<span class="rb-sep" aria-hidden="true">·</span>' +
        '<span class="rb-name">' + esc(first.item) + "</span>" +
        (canExpand ? '<span class="rb-more">+' + (due.length - 1) + " more</span>" : "") +
        '<span class="rb-amt">' + rm(first.budget || 0) + "</span>" +
      "</span>" +
      '<button type="button" class="btn small primary recurring-log" data-recur-log="' + esc(first.item) + '" data-recur-cat="' + esc(first.category) + '">Log</button>' +
      (canExpand ? '<button type="button" class="recurring-expand" data-recur-toggle="1" aria-expanded="' + (open ? "true" : "false") + '" aria-label="' + (open ? "Hide due items" : "Show all due items") + '" title="' + (open ? "Hide due items" : "Show all due items") + '">▾</button>' : "") +
    "</div>";
    if (open) {
      html += '<div class="recurring-list">' + due.map(b => {
        const bst = b.status === "overdue" ? "overdue" : b.status === "due-soon" ? "due-soon" : "pending";
        const bStatusTxt = b.status === "overdue" ? " · overdue" : b.status === "due-soon" ? " · due soon" : "";
        const ico = typeof billEmoji === "function" ? billEmoji(b.item, b.category) : catIcon(b.category);
        return '<div class="recurring-row ' + bst + '">' +
          '<span class="recurring-ico" aria-hidden="true">' + ico + "</span>" +
          '<span class="recurring-main"><div class="recurring-name">' + esc(b.item) + '</div><div class="recurring-meta">' + esc(dueLabel_(b) + bStatusTxt) + "</div></span>" +
          '<span class="recurring-amt">' + rm(b.budget || 0) + "</span>" +
          '<button type="button" class="btn small primary recurring-log" data-recur-log="' + esc(b.item) + '" data-recur-cat="' + esc(b.category) + '">Log</button>' +
        "</div>";
      }).join("") + "</div>";
    }
    card.innerHTML = html;
  }
  function refreshLogAssist_() {
    renderRecurringLog_();
    syncRepeatPills_();
  }
  // Fills the Log card (safe path: review and press Spend/Collect yourself). Reuses a blank card if
  // there is one, otherwise adds a new page so an in-progress entry is never overwritten.
  function prefillLogEntry_(tpl) {
    if (!opts || !tpl) return null;
    const cards = pageCards();
    let idx = cards.findIndex(c => readCard(c).blank);
    let card = idx >= 0 ? cards[idx] : null;
    if (!card) {
      card = addRow(todayISO());
      idx = pageCards().length - 1;
    }
    setRepeatToggle_(card, false); // using a template doesn't re-save it
    const dateVal = /^\d{4}-\d{2}-\d{2}$/.test(String(tpl.date || "")) ? tpl.date : todayISO();
    const dateEl = card.querySelector(".f-date");
    if (dateEl) {
      dateEl.value = dateVal;
      dateEl.dispatchEvent(new Event("input", { bubbles: true }));
      dateEl.dispatchEvent(new Event("change", { bubbles: true }));
    }
    card.dataset.picked = "1";
    card._catTouched = true; card._itemTouched = true; card._methodTouched = true;
    // Income templates (Salary etc.) switch the card to Income mode first so the kind toggle,
    // hidden category grid and Collect button all match.
    if (repeatIsIncome_(tpl) && incomeCatName() && typeof setKind === "function") setKind(card, "income");
    const catName = tpl.category && opts.categories && opts.categories.some(c => c.name === tpl.category) ? tpl.category : "";
    if (catName) {
      chooseCategory(card, catName, false);
      const cat = opts.categories.find(c => c.name === catName);
      const items = orderedItems_(cat);
      const item = tpl.item && items.indexOf(tpl.item) !== -1 ? tpl.item : (items.length === 1 ? items[0] : "");
      if (item) {
        card.querySelector(".f-item").value = item;
        card.querySelectorAll(".items-chips .chip[data-item]").forEach(x => {
          const on = x.dataset.item === item;
          x.classList.toggle("on", on);
          x.setAttribute("aria-pressed", on);
        });
        card.querySelector(".items-chips").classList.remove("field-missing");
      }
    }
    // Fill from a monthly checklist item: Monthly mode with that item's due day.
    if (typeof syncMonthlyForCard_ === "function") syncMonthlyForCard_(card, true);
    if (tpl.dueDay != null && typeof setMonthlyPrefill_ === "function") setMonthlyPrefill_(card, Number(tpl.dueDay) || 0);
    const descVal = String(tpl.description || "").trim();
    if (descVal) {
      const desc = card.querySelector(".f-desc");
      if (desc) { desc.value = descVal; setCardDescVisible_(card, true); syncDescClear_(card); }
    }
    const method = tpl.method && opts.methods && opts.methods.indexOf(tpl.method) !== -1
      ? tpl.method
      : (lastUsed.__method && opts.methods && opts.methods.indexOf(lastUsed.__method) !== -1 ? lastUsed.__method : (orderedMethods_()[0] || ""));
    if (method) { card._methodTouched = true; setMethod(card, method); card.querySelector(".f-chips").classList.remove("field-missing"); }
    const amount = Number(tpl.amount);
    if (amount > 0) {
      const amtEl = card.querySelector(".f-amt");
      const val = amount.toFixed(2);
      amtEl._amt = { mode: "lit", s: val };
      amtEl.value = val;
      amtEl.dataset.prev = val;
      card.querySelector(".amt-box").classList.remove("field-missing");
    }
    card.classList.remove("invalid");
    delete card.dataset.flagged;
    if (typeof tab !== "undefined" && tab !== "log" && typeof navTab_ === "function") navTab_("log");
    showPage(idx);
    if (typeof updateSaveLabel === "function") updateSaveLabel();
    return card;
  }
  function logBillToLog_(item, category) {
    const bill = billFromButton_(item, category);
    prefillLogEntry_(billTemplate_(bill));
    if (typeof toast === "function") {
      const verb = typeof entryVerb_ === "function" ? entryVerb_(["monthly"]).verb : "Save Monthly";
      toast("📝 Filled — check it and tap " + verb, { ms: 2200 });
    }
  }
  function initRecurringLog_() {
    const card = $("recurringCard");
    if (card && !card.dataset.wired) {
      card.dataset.wired = "1";
      card.addEventListener("click", e => {
        if (e.target.closest("[data-recur-toggle]")) {
          recurringBillsOpen = !recurringBillsOpen;
          renderRecurringLog_();
          return;
        }
        const log = e.target.closest("[data-recur-log]");
        if (log) {
          const bill = billFromButton_(log.dataset.recurLog, log.dataset.recurCat);
          prefillLogEntry_(billTemplate_(bill));
          if (typeof toast === "function") toast("📝 Filled — check it and tap Save Monthly", { ms: 2200 });
          return;
        }
        if (e.target.closest("[data-recur-progress]") && typeof navTab_ === "function") navTab_("game");
      });
    }
  }

  // Entries are already safe in the local queue once the button is pressed, so the lock only has to
  // outlast a double tap; the sync pill shows the server round trip.
  function lockSave(v) {
    const b = $("saveBtn");
    saveLock = true;
    b.disabled = true;
    b.classList.remove("save-long");
    b.textContent = ((v && v.past) || "Saved") + " ✓"; // matches the verb toast; the pill shows the real sync state
    setTimeout(() => { saveLock = false; b.disabled = false; updateSaveLabel(); }, 900);
  }

