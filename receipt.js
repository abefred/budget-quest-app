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
    btn.disabled = busy || (off && !has);
    btn.classList.toggle("has-receipt", has);
    btn.classList.toggle("busy", busy);
    btn.classList.toggle("has-error", isErr);
    const badge = $("receiptBadge");
    if (badge) { badge.hidden = !(has || busy); badge.textContent = busy ? "…" : "✓"; }
    const label = busy ? (card._scanStatus || "Preparing receipt…")
      : has ? "Receipt attached — view, replace or remove"
      : off ? "Receipts need a connection" : "Add receipt";
    btn.setAttribute("aria-label", label);
    btn.title = label;
    if (st && txt) {
      let msg = "";
      if (busy) msg = card._scanStatus || "Preparing receipt…";
      else if (card._receiptError) msg = card._receiptError;
      else if (off && !has) msg = "Receipts need a connection.";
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
    if (offline()) { card._receiptError = "Receipts need a connection."; refreshCardReceipt_(card); return; }
    card._receiptError = "";
    refreshCardReceipt_(card);
    openOcrPrompt(card, "gallery");
  }
  function openReceiptSheet(card) {
    receiptSheetCard = card;
    $("receiptReplaceBtn").disabled = offline();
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
    if (offline()) { c._receiptError = "Receipts need a connection."; refreshCardReceipt_(c); return; }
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
    if (offline()) { card._receiptError = "Receipts need a connection."; refreshCardReceipt_(card); return; }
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
        ort.env.wasm.numThreads = 1;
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

  // Runs PP-OCR detection + recognition on the compressed receipt image (on-device, in WASM).
  // Returns the recognized lines joined with newlines; progress has coarse stages only.
  function runReceiptOcr(blob, onProgress) {
    const job = async () => {
      const usedBefore = !!load(K.ocrUsed, false);
      if (onProgress) onProgress(null, usedBefore ? "Preparing OCR engine…" : "Preparing OCR engine… first scan may take up to 30 seconds");
      const ocr = await getPpOcr();
      if (onProgress) onProgress(null, "Reading receipt… this can take up to 30 seconds");
      await new Promise(r => setTimeout(r, 40)); // let the status note paint before the OCR work starts
      const url = URL.createObjectURL(blob);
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

  // PP-OCR's Chinese dictionary has no space token, so words and numbers often come back glued:
  // "RM30.70", "Date19/12/202615:01:56", "CardNo". Restore the boundaries the parser relies on.
  function tidyOcrLine(line) {
    return String(line || "")
      .replace(/[|]/g, " ")
      .replace(/([A-Za-z])(\d)/g, "$1 $2")
      .replace(/(\d)([A-Za-z])/g, "$1 $2")
      .replace(/(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4})(\d{1,2}:\d{2})/g, "$1 $2")
      .replace(/\s+/g, " ")
      .trim();
  }

  // Recognises the payment clue printed on a receipt (card terminal lines, e-wallet names, cash tendered).
  // Returns a small hint; matching it to the user's configured payment method names happens in
  // matchReceiptPaymentMethod, because those names are free text set in Bills & items.
  function detectReceiptPayment(lines) {
    const up = (lines || []).map(l => String(l || "").toUpperCase());
    const all = up.join("\n");
    const cardEvidence = all.search(/\bCARD\s*\(|\(\s*(?:VISA|MASTER\s*CARD|MASTERCARD|AMEX|AMERICAN\s*EXPRESS|UNIONPAY|JCB|DINERS|DEBIT|CREDIT)\s*\)|\b(?:CREDIT|DEBIT)\s*CARD\b|\bCARD\s*(?:TYPE|NO|NUM|NUMBER|PAN|#)\b|\b(?:APP(?:LICATION)?\s*CODE|TRACE\s*(?:NO|NUM|NUMBER)|TERMINAL\s*ID|AUTH(?:ORISATION|ORIZATION)?\s*(?:CODE|NO)|POS\s*REF(?:ERENCE)?\s*ID)\b/) !== -1;
    const brandMatch = all.match(/\b(VISA|MASTER\s*CARD|MASTERCARD|AMEX|AMERICAN\s*EXPRESS|UNIONPAY|JCB|DINERS)\b/);
    if (cardEvidence || brandMatch) {
      let brand = "";
      if (brandMatch) {
        const b = brandMatch[1].replace(/\s+/g, "");
        brand = b === "MASTERCARD" ? "mastercard" : (b === "AMEX" || b === "AMERICANEXPRESS") ? "amex" : b.toLowerCase();
      }
      let last4 = "", prefix = "";
      const cardNoRe = /\bCARD\s*(?:(?:NO|NUM|NUMBER|PAN)\b|#)\s*[:#-]?\s*([0-9X*•][0-9X*•\s-]{3,})/;
      for (const line of up) {
        const m = line.match(cardNoRe);
        if (m) {
          const raw = m[1].trim();
          const digits = raw.replace(/\D/g, "");
          const maskedChars = /[X*•]/.test(raw);
          const tailZeros = (digits.match(/0+$/) || [""])[0].length;
          if (digits.length >= 4) {
            if (!maskedChars && tailZeros >= 4) {
              // Masked/truncated card number ("4599140000000"): keep the visible BIN, not the zero padding.
              prefix = digits.replace(/0+$/, "").slice(0, 6);
            } else {
              last4 = digits.slice(-4);
            }
          }
          break;
        }
      }
      // Some Malaysian terminals print the card's trailing digits in a separate "App Code" line
      // (e.g. Card No 4599140000000 + App Code 727 for a card ending 0727).
      const appCodeMatch = all.match(/\bAPP(?:\s*CODE|CODE)?\s*[:#-]?\s*(\d{2,6})\b/);
      const credit = /\bCREDIT\b/.test(all);
      const debit = /\bDEBIT\b/.test(all);
      return {
        kind: "card", brand: brand, last4: last4, prefix: prefix,
        appCode: appCodeMatch ? appCodeMatch[1] : "",
        credit: credit, debit: debit
      };
    }
    const wallets = [
      // "TnGo" is how KFC and other POS systems print Touch 'n Go, so allow the trailing O.
      [/TOUCH\s*'?\s*N\s*GO|\bTNGO?\b|\bTNG\s*E-?\s*WALLET\b/, "tng"],
      [/GRAB\s*PAY/, "grabpay"],
      [/\bBOOST\b/, "boost"],
      [/SHOPEE\s*PAY/, "shopeepay"],
      [/APPLE\s*PAY/, "apple pay"],
      [/GOOGLE\s*PAY/, "google pay"],
      [/SAMSUNG\s*PAY/, "samsung pay"],
      [/ALIPAY/, "alipay"],
      [/WECHAT\s*PAY/, "wechat pay"],
      [/\bBIGPAY\b/, "bigpay"],
      [/\bLAZADA\s*WALLET\b/, "lazada wallet"]
    ];
    for (const w of wallets) {
      if (w[0].test(all)) return { kind: "wallet", brand: w[1] };
    }
    if (/\b(?:FPX|DUITNOW|ONLINE\s*BANKING|BANK\s*TRANSFER|IBG|INSTANT\s*TRANSFER|MAYBANK2U|CIMB\s*CLICKS|RHB\s*NOW)\b/.test(all)) {
      return { kind: "online" };
    }
    const cash = up.some(line => {
      if (!/\bCASH\b/.test(line) || /\bCASH\s*(?:RECEIPT|BILL|INVOICE|SALE|IER)\b/.test(line)) return false;
      return /\d/.test(line) || /\b(?:PAID|PAYMENT|TENDER|TENDERED|CHANGE)\b/.test(line) || /^\s*CASH\s*$/.test(line);
    });
    if (cash) return { kind: "cash" };
    return null;
  }

  // Maps a receipt payment hint onto the user's configured payment method names.
  function matchReceiptPaymentMethod(hint, methods) {
    const list = (methods || []).map(m => String(m || "").trim()).filter(Boolean);
    if (!hint || !list.length) return "";
    const low = m => m.toLowerCase();
    if (hint.kind === "card") {
      const cards = list.filter(m => /card|credit|debit|visa|master\s*card|mastercard|amex|american\s*express|unionpay|jcb|diners/.test(low(m)));
      if (!cards.length) return "";
      if (hint.last4) {
        const byLast4 = cards.find(m => low(m).indexOf(hint.last4) !== -1);
        if (byLast4) return byLast4;
      }
      if (hint.appCode) {
        const ac = String(hint.appCode);
        const byAppCode = cards.find(m => (low(m).match(/\d+/g) || []).some(g => g === ac || g.endsWith(ac) || (g.length >= 3 && ac.endsWith(g))));
        if (byAppCode) return byAppCode;
      }
      if (hint.prefix) {
        const byPrefix = cards.find(m => low(m).indexOf(hint.prefix) !== -1);
        if (byPrefix) return byPrefix;
      }
      if (hint.brand) {
        const b = hint.brand.replace(/\s+/g, "");
        const byBrand = cards.find(m => low(m).replace(/\s+/g, "").indexOf(b) !== -1);
        if (byBrand) return byBrand;
      }
      if (hint.debit && !hint.credit) {
        const d = cards.find(m => /debit/.test(low(m)));
        if (d) return d;
      }
      if (hint.credit) {
        const c = cards.find(m => /credit/.test(low(m)));
        if (c) return c;
      }
      return cards.find(m => /credit/.test(low(m))) || cards.find(m => /debit/.test(low(m))) || cards[0];
    }
    if (hint.kind === "wallet") {
      const alias = {
        tng: /tng|touch\s*'?\s*n\s*go/,
        grabpay: /grab/,
        boost: /boost/,
        shopeepay: /shopee/,
        "apple pay": /apple/,
        "google pay": /google/,
        "samsung pay": /samsung/,
        alipay: /alipay/,
        "wechat pay": /wechat|weixin/,
        bigpay: /bigpay/,
        "lazada wallet": /lazada/
      };
      const re = alias[hint.brand];
      if (re) { const m = list.find(x => re.test(low(x))); if (m) return m; }
      return list.find(x => /wallet|tng|grab|boost|shopee|apple\s*pay|google\s*pay|alipay|wechat/i.test(low(x))) || "";
    }
    if (hint.kind === "online") return list.find(x => /online|bank|fpx|duitnow|transfer|giro/i.test(low(x))) || "";
    if (hint.kind === "cash") return list.find(x => /cash|tunai/i.test(low(x))) || "";
    return "";
  }

  // Infers a category/item from the receipt text by matching the user's configured names.
  // Every significant word in a configured name must appear somewhere in the receipt (with simple
  // stemming so "Charging" matches "Charge"), so "EV Charging" matches "Charge Station / Charging
  // Fee / EV Connection". Items are tried first; the matched item's category wins.
  function matchReceiptCategory_(text, options) {
    const cats = (options && options.categories) || [];
    if (!cats.length) return { category: "", item: "" };
    const norm = s => String(s || "").toLowerCase();
    const stop = { and: 1, or: 1, the: 1, of: 1, for: 1, to: 1, in: 1, on: 1, a: 1, an: 1, other: 1, others: 1, misc: 1, miscellaneous: 1, general: 1, bills: 1, bill: 1, payments: 1, payment: 1 };
    const stem = w => String(w || "").replace(/(ing|ed|es|s)$/, "").replace(/e$/, "");
    // Tax / registration lines describe the tax, not what was bought. "Service Tax @6%" (or "SVC TAX ID")
    // used to stem-match an item called "Servicing", so a KFC meal was filed under Vehicle > Servicing.
    const taxLine = /\b(?:service|svc)\s*(?:tax|charge)\b|\b(?:sst|gst|vat)\b|\btax\s*(?:id|no|reg|invoice)\b|\bsales\s*tax\b|\bregistration\b|\breg\.?\s*no\b/i;
    const cleanText = String(text || "").split(/\r?\n/).filter(l => !taxLine.test(l)).join("\n");
    const hayWords = norm(cleanText).replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
    const hayStems = hayWords.map(stem);
    const haySet = {};
    hayStems.forEach(w => { haySet[w] = true; });
    const hayPhrase = " " + hayWords.join(" ") + " ";
    const wordsOf = name => norm(name).replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(w => w && !stop[w]);
    const hasWord = w => {
      const sw = stem(w);
      if (haySet[sw]) return true;
      if (sw.length < 4) return false;
      return hayStems.some(h => h.length >= 4 && (h.indexOf(sw) === 0 || sw.indexOf(h) === 0));
    };
    const scoreName = name => {
      const ws = wordsOf(name);
      if (!ws.length) return 0;
      let score = 0;
      for (const w of ws) {
        if (w.length < 2 || !hasWord(w)) return 0;
        score += w.length >= 4 ? 2 : 1;
      }
      const phrase = wordsOf(name).join(" ");
      if (phrase && hayPhrase.indexOf(" " + phrase + " ") !== -1) score += 4;
      return score;
    };
    const incomes = (options.incomes || []);
    const transferCat = c => /^transfers?$/i.test(String(c.name || "").trim());
    const incomeCat = c => !!(c.items && c.items.length && c.items.every(i => incomes.indexOf(i) !== -1));
    let best = null;
    cats.forEach(c => {
      if (transferCat(c) || incomeCat(c)) return;
      (c.items || []).forEach(item => {
        const sc = scoreName(item);
        if (sc > 0 && (!best || sc > best.score)) best = { score: sc, category: c.name, item: item };
      });
    });
    if (best) return { category: best.category, item: best.item };
    cats.forEach(c => {
      if (transferCat(c) || incomeCat(c)) return;
      const sc = scoreName(c.name);
      if (sc > 0 && (!best || sc > best.score)) best = { score: sc, category: c.name, item: "" };
    });
    if (best) return { category: best.category, item: best.item };
    // Nothing in the receipt names one of the user's categories, which is normal for food (a KFC receipt
    // never says "Food"). Fall back to well-known eating-out signals and pick the user's food category.
    const foodSignal = /\b(?:kfc|mcdonald'?s?|mcd|domino'?s?|pizza\s*hut|starbucks|subway|burger\s*king|texas\s*chicken|marrybrown|secret\s*recipe|old\s*town|tealive|zus\s*coffee|kopitiam|mamak|restoran|restaurant|cafe|bakery|dine[\s-]*in|eat[\s-]*in|take[\s-]*away|takeaway|drive[\s-]*thru|nasi|mee|roti|teh|kopi)\b/i;
    if (foodSignal.test(cleanText)) {
      const food = cats.find(c => !transferCat(c) && !incomeCat(c) && /\b(?:food|dining|meals?|eat(?:ing)?)\b/i.test(c.name));
      if (food) {
        const eatOut = (food.items || []).find(i => /dining|eat(?:ing)?\s*out|restaurant|meal|takeaway|fast\s*food/i.test(i));
        return { category: food.name, item: eatOut || "" };
      }
    }
    return { category: "", item: "" };
  }

  // Parses OCR text into the Log fields. Pure + deterministic so it can be unit tested.
  function parseMoneyToken(tok) {
    let s = String(tok || "").replace(/\s/g, "").replace(/^(RM|MYR|RH|RN)/i, "");
    s = s.toUpperCase().replace(/O/g, "0").replace(/[IL]/g, "1").replace(/S/g, "5").replace(/B/g, "8");
    s = s.replace(/,(?=\d{3}(?:\D|$))/g, ""); // thousands separators
    s = s.replace(/,/g, ".");
    const parts = s.split(".");
    if (parts.length > 2) s = parts.slice(0, -1).join("") + "." + parts[parts.length - 1];
    const n = parseFloat(s);
    return isFinite(n) ? Math.round(n * 100) / 100 : null;
  }

  function parseReceiptText(text, todayStr, confs) {
    const raw = String(text || "");
    const lines = raw.split(/\r?\n/).map(tidyOcrLine).filter(Boolean);
    // Tolerant of OCR noise: RH/RN for RM, O for 0, spaced decimals ("30. 70"), commas as decimals.
    // "(?:^|[^A-Za-z0-9])" instead of a lookbehind, which Safari before 16.4 cannot parse (it would stop the whole app loading).
    const moneyRe = /(?:^|[^A-Za-z0-9])(?:RM|MYR|RH|RN)?\s*(?=[0-9OolISB.,]*\d)((?:[0-9OolISB]{1,3}(?:,[0-9OolISB]{3})+|[0-9OolISB]{1,6})\s*[.,]\s*[0-9OolISB]{2})(?![\w/]|\.\d)/gi;
    const amountsIn = line => {
      const out = [];
      let m;
      moneyRe.lastIndex = 0;
      while ((m = moneyRe.exec(line))) {
        const v = parseMoneyToken(m[1]);
        if (v != null && v > 0 && v < 1000000) out.push(v);
      }
      return out;
    };
    const excludedAmountLine = /(change|cash|tender|paid|rounding|tax|gst|sst|service\s*charge|discount|refund|saving|deposit|member|point)/i;
    const excludedTotalLabel = /\b(?:sub\s*-?\s*total|total\s+(?:tax|gst|sst|qty|quantity|item|items|discount)|(?:tax|gst|sst)\s+total)\b/i;

    const allEntries = [];
    lines.forEach((line, i) => amountsIn(line).forEach(v => allEntries.push({ val: v, idx: i, line: line })));

    // Never infer a payable amount by choosing the largest number on the receipt. Receipts contain
    // item prices, subtotals, cash tendered and change; a wrong guess is worse than asking the user.
    // Match explicit payable-total labels first, including common Malaysian and thermal-OCR variants.
    const totalCands = [];
    lines.forEach((line, i) => {
      const norm = line.toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
      const compact = norm.replace(/\s/g, "");
      if (excludedTotalLabel.test(norm) || excludedAmountLine.test(norm)) return;

      const strong = /(?:GRANDT[O0]TAL|NETT?T?[O0]TAL|AMOUNTDUE|AMOUNTPAYABLE|BALANCEDUE|TOTALDUE|TOTALBAYAR|JUMLAH(?:BAYAR|PERLU)?)/.test(compact);
      const weak = !strong && /(?:^|\s)TOTAL(?:\s|$)/.test(norm);
      if (!strong && !weak) return;

      // OCR sometimes places the label and right-aligned amount on adjacent text lines.
      // Check the label line and at most the next two lines; do not scan the whole receipt.
      let vals = amountsIn(line);
      let distance = 0;
      while (!vals.length && distance < 2 && i + distance + 1 < lines.length) {
        distance++;
        const next = lines[i + distance];
        if (excludedAmountLine.test(next) || excludedTotalLabel.test(next)) break;
        vals = amountsIn(next);
      }
      vals.forEach(v => totalCands.push({
        val: v,
        score: (strong ? 100 : 50) - distance * 5,
        idx: i
      }));
    });

    totalCands.sort((a, b) => b.score - a.score || b.idx - a.idx);
    const amount = totalCands.length ? totalCands[0].val : null;

    // Date: prefer dates not marked expiry/valid; accept ISO, D/M/Y (Malaysian default), and month names.
    const today = todayStr || todayISO();
    const todayMs = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
    const dateCands = [];
    const mon = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    const addDate = (y, mo, d, idx, line) => {
      if (y < 2015 || y > 2100) return;
      const dt = new Date(Date.UTC(y, mo - 1, d));
      if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== mo || dt.getUTCDate() !== d) return;
      if (dt.getTime() > todayMs + 86400000) return; // ignore expiry/future dates
      const iso = y + "-" + String(mo).padStart(2, "0") + "-" + String(d).padStart(2, "0");
      dateCands.push({ iso: iso, idx: idx, skipLine: /expir|valid|return|warranty|guarantee|promo|offer|until/i.test(line) });
    };
    lines.forEach((line, idx) => {
      let m;
      const reIso = /\b(20\d{2})[-\/.](\d{1,2})[-\/.](\d{1,2})\b/g;
      while ((m = reIso.exec(line))) addDate(+m[1], +m[2], +m[3], idx, line);
      const reDmy = /\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})\b/g;
      while ((m = reDmy.exec(line))) {
        let a = +m[1], b = +m[2], y = +m[3];
        if (y < 100) y += 2000;
        let d, mo;
        if (a > 12 && b <= 12) { d = a; mo = b; }
        else if (b > 12 && a <= 12) { mo = a; d = b; }
        else { d = a; mo = b; } // Malaysian receipts are D/M/Y
        addDate(y, mo, d, idx, line);
      }
      const reTxt = /\b(\d{1,2})\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s*(20\d{2}|\d{2})\b/gi;
      while ((m = reTxt.exec(line))) { let y = +m[3]; if (y < 100) y += 2000; addDate(y, mon[m[2].toLowerCase().slice(0, 3)], +m[1], idx, line); }
      const reTxt2 = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*(\d{1,2}),?\s*(20\d{2}|\d{2})\b/gi;
      while ((m = reTxt2.exec(line))) { let y = +m[3]; if (y < 100) y += 2000; addDate(y, mon[m[1].toLowerCase().slice(0, 3)], +m[2], idx, line); }
    });
    const goodDates = dateCands.filter(c => !c.skipLine);
    const date = (goodDates.length ? goodDates[0] : dateCands[0]) ? (goodDates[0] || dateCands[0]).iso : "";

    // Merchant: skip customer/contact blocks in invoices and e-receipts, then prefer an explicit
    // "Powered by / Operated by" legal company name, otherwise the first plausible line near the top.
    // The "please proceed to the pick-up counter" style instruction lines print before the store name on
    // fast-food slips. Matched without word boundaries because OCR often drops the spaces between words.
    const instructionLine = /please|proceed|pick-?\s*up|counter|displayed|your\s*order|enjoy|collect/i;
    const skipMerchant = /(tax\s*invoice|invoice|inv\s*(?:no|num|number|#)|receipt|resit|nota|bill|thank\s*you|welcome|cashier|server|table|order|date|time|tel|phone|fax|address|location|e-?mail|contact|mobile|serial|operator|session|http|www\.|@|gst|sst|reg\.?\s*no|^\W*no\.?\s*\d|rm\s*\d|\d+[.,]\d{2}\b|\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}|total|jumlah|subtotal|cash|change)/i;
    const headerWords = ["item", "items", "qty", "quantity", "price", "unit", "description", "desc", "amount", "total", "rm"];
    const isColumnHeader = line => {
      const words = line.toLowerCase().split(/[^a-z]+/).filter(Boolean);
      return words.length >= 2 && words.every(w => headerWords.indexOf(w) !== -1);
    };
    const legalSuffix = /\b(?:Sdn\.?\s*Bhd\.?|Bhd\.?|Berhad|Pte\.?\s*Ltd\.?|Ltd\.?|Limited|LLP|LLC|Inc\.?|Corp\.?)\b/i;
    const cleanMerchant = s => String(s || "").replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9).&'-]+$/g, "").replace(/\s+/g, " ").trim();
    const plausibleMerchant = (s, maxLen) => {
      const raw = String(s || "").trim();
      if (!raw || raw.length < 2 || raw.length > (maxLen || 70)) return "";
      const letters = (raw.match(/[A-Za-z]/g) || []).length;
      if (letters < 2) return "";
      if (letters / raw.replace(/\s/g, "").length < 0.55) return "";
      if (/[A-Za-z][^A-Za-z]*\d/.test(raw) && !/^\s*\d{1,3}\s+[A-Za-z]/.test(raw)) return "";
      const clean = cleanMerchant(raw);
      return clean.length >= 2 ? clean.slice(0, 60) : "";
    };
    let merchant = "";
    for (let li = 0; li < lines.slice(0, 10).length; li++) {
      const line = lines[li];
      if (confs && typeof confs[li] === "number" && confs[li] < 0.8) continue;
      if (line.length < 2 || line.length > 70) continue;
      if (skipMerchant.test(line) || instructionLine.test(line) || isColumnHeader(line)) continue;
      // Customer name blocks: a line right under "Invoice ..." or one immediately followed by Email/Contact.
      const prevLine = li > 0 ? lines[li - 1] : "";
      const nextLine = li + 1 < lines.length ? lines[li + 1] : "";
      const businessish = /(?:sdn|bhd|berhad|ltd|inc|llc|mart|store|shop|restaurant|cafe|enterprise|trading|station|charging)/i.test(line);
      if (!businessish && /(?:invoice|receipt|customer|bill\s*to|name|account|member|reference)\b/i.test(prevLine)) continue;
      if (!businessish && /^(?:e-?mail|contact|whatsapp)\s*:/i.test(nextLine)) continue;
      // A company registration number often trails the merchant name ("ECO-SHOP MARKETING 200601014304").
      let cand = line;
      if (/\s+\d{6,}\s*$/.test(cand) && (cand.match(/[A-Za-z]/g) || []).length >= 4) cand = cand.replace(/\s+\d{6,}\s*$/, "").trim();
      if (!cand) continue;
      const letters = (cand.match(/[A-Za-z]/g) || []).length;
      if (letters < 2) continue;
      if (letters / cand.replace(/\s/g, "").length < 0.55) continue;
      // Keep numeric brand names such as "99 SPEED MART"; digits at the end still suggest a price/code.
      // A short trailing branch number ("KFC Cyberjaya 2") is part of the name, so ignore it for this test.
      const candNoBranch = cand.replace(/([A-Za-z]{3,})\s+\d{1,2}$/, "$1");
      if (/[A-Za-z][^A-Za-z]*\d/.test(candNoBranch) && !/^\s*\d{1,3}\s+[A-Za-z]/.test(candNoBranch)) continue;
      const clean = cleanMerchant(cand);
      if (clean.length >= 2) { merchant = clean.slice(0, 60); break; }
    }
    // "Powered by EV Connection Sdn Bhd" / "Operated by ...": use it when it names a real company.
    let powered = "";
    for (let li = 0; li < lines.length && !powered; li++) {
      const m = lines[li].match(/^(?:powered|operated|issued|billed|serviced|sold|provided)\s+by\s*:?\s*(.*)$/i);
      if (!m) continue;
      const same = m[1] && m[1].trim() ? plausibleMerchant(m[1], 70) : "";
      const next = !same && li + 1 < lines.length ? plausibleMerchant(lines[li + 1], 70) : "";
      const cand = same || next;
      if (cand) powered = cand;
    }
    if (powered && (legalSuffix.test(powered) || !merchant)) merchant = powered;
    if (!merchant) {
      // Fallback for e-receipts whose company name appears at the footer near the end of the page.
      for (let li = 0; li < lines.length && !merchant; li++) {
        if (!legalSuffix.test(lines[li]) || /\d/.test(lines[li])) continue;
        const c = plausibleMerchant(lines[li], 70);
        if (c && c.length >= 4) merchant = c;
      }
    }

    return { amount: amount, date: date, merchant: merchant, description: merchant, payment: detectReceiptPayment(lines) };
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
    if (offline()) { card._receiptError = "Receipts need a connection."; refreshCardReceipt_(card); return; }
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
      if (filled.length) card._receiptError = "Read from receipt: " + filled.join(", ") + " filled — check before saving.";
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

  function addRow(defaultDate) {
    if (!opts) return null;
    const card = document.createElement("div");
    card.className = "row-card";
    card.innerHTML = `
      <div class="row-head">
        <div class="pager">
          <button type="button" class="pg-btn pg-prev" aria-label="Previous entry">‹</button>
          <span class="pg-count">1 / 1</span>
          <button type="button" class="pg-btn pg-next" aria-label="Next entry">›</button>
        </div>
        <div class="row-tools">
          <label class="date-chip"><span class="dc-text"></span><input type="date" class="f-date" aria-label="Date"></label>
          <button type="button" class="del-btn" aria-label="Remove this entry" title="Remove this entry">🗑</button>
        </div>
      </div>
      <div class="kind-seg" role="group" aria-label="Entry type"><button type="button" data-kind="expense" class="on" aria-pressed="true"><span class="ki" aria-hidden="true">💸</span>Expense</button><button type="button" data-kind="income" aria-pressed="false"><span class="ki" aria-hidden="true">💵</span>Income</button></div>
      <div class="amt-box"><span class="amt-rm">RM</span><input type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" placeholder="0.00" class="f-amt" aria-label="Amount (RM)"><button type="button" class="amt-calc" data-calc-open="1" aria-label="Open calculator" title="Calculator"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="4" y="2.5" width="16" height="19" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="7.5" y="5.5" width="9" height="3.5" rx="1" fill="currentColor"/><circle cx="8.6" cy="13" r="1.15" fill="currentColor"/><circle cx="12" cy="13" r="1.15" fill="currentColor"/><circle cx="15.4" cy="13" r="1.15" fill="currentColor"/><circle cx="8.6" cy="17" r="1.15" fill="currentColor"/><circle cx="12" cy="17" r="1.15" fill="currentColor"/><circle cx="15.4" cy="17" r="1.15" fill="currentColor"/></svg></button></div>
      <div class="cat-grid"></div>
      <input type="hidden" class="f-cat" value="">
      <div class="items-field" hidden>
        <div class="chips items-chips"></div>
        <input type="hidden" class="f-item" value="">
      </div>
      <button type="button" class="note-toggle">＋ Add note (optional)</button>
      <div class="desc-field" hidden>
        <input type="text" placeholder="e.g. Nasi lemak &amp; kopi, DC fast charge" class="f-desc">
        <button type="button" class="desc-clear" aria-label="Clear description" title="Clear description" hidden>×</button>
      </div>
      <div class="pay-field">
        <div class="chips f-chips"></div>
        <input type="hidden" class="f-method" value="">
      </div>
      <input type="file" accept="image/*" capture="environment" class="f-receipt-scan" hidden>
      <input type="file" accept="image/*,application/pdf" class="f-receipt-gallery" hidden>`;

    const dateInp = card.querySelector(".f-date");
    const dateTxt = card.querySelector(".dc-text");
    dateInp.value = defaultDate || todayISO();
    dateTxt.textContent = dateLabel(dateInp.value);
    const onDate = () => { dateTxt.textContent = dateLabel(dateInp.value); };
    dateInp.addEventListener("input", onDate);
    dateInp.addEventListener("change", onDate);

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
      if (!desc.value.trim()) { desc.value = ""; setCardDescVisible_(card, false); }
    });

    // Hidden receipt pickers (the visible trigger is the camera button in the dock; Google mode only).
    const receiptScan = card.querySelector(".f-receipt-scan");
    const receiptGallery = card.querySelector(".f-receipt-gallery");
    [receiptScan, receiptGallery].forEach(inp => inp.addEventListener("change", () => {
      const file = inp.files && inp.files[0];
      inp.value = "";
      if (!file) return;
      const action = card._nextReceiptAction || "scan";
      card._nextReceiptAction = "";
      if (action === "attach") setCardReceiptFile(card, file);
      else scanCardReceipt(card, file);
    }));

    // Start blank except for the remembered defaults (category, payment method, today's date).
    if (lastUsed.__cat && opts.categories.some(c => c.name === lastUsed.__cat) && !isIncomeCat(lastUsed.__cat)) {
      card.querySelector(".f-cat").value = lastUsed.__cat;
    }
    setMethod(card, lastUsed.__method && opts.methods.indexOf(lastUsed.__method) !== -1 ? lastUsed.__method : (orderedMethods_()[0] || ""));
    renderTiles(card);
    renderItems(card);
    card.querySelector(".kind-seg").hidden = !incomeCatName(); // nothing to switch to until Settings has an Income item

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
    ps.forEach((c, i) => {
      c.querySelector(".pg-count").textContent = (i + 1) + " / " + ps.length;
      c.querySelector(".pg-prev").disabled = i === 0;
      c.querySelector(".pg-next").disabled = i === ps.length - 1;
      c.querySelector(".del-btn").hidden = ps.length <= 1;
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

  function resetForm() {
    pageCards().forEach(c => {
      c._scanSeq = (c._scanSeq || 0) + 1; // ignore any OCR result that arrives after the form resets
      if (c._receipt && c._receipt.url) URL.revokeObjectURL(c._receipt.url);
    });
    $("rowsContainer").innerHTML = "";
    pageIdx = 0;
    addRow(todayISO());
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
    return {
      date: card.querySelector(".f-date").value,
      category: card.querySelector(".f-cat").value,
      expenseItem: card.querySelector(".f-item").value,
      description: description,
      method: card.querySelector(".f-method").value,
      amt: amt > 0 ? amt : 0,
      amount: amt > 0 ? amt.toFixed(2) : "",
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

  function updateSaveLabel() {
    renderBatchBar();
    updateReceiptButton_();
    if (saveLock) return;
    const b = $("saveBtn");
    if (!b) return;
    const rows = pageCards().map(readCard).filter(d => !d.blank);
    const sum = rows.reduce((s, d) => s + d.amt, 0);
    // Save stays clickable even with no amount yet: tapping it runs validation and the error motion
    // shakes the card and marks what's missing, instead of the button sitting disabled with no feedback.
    b.disabled = false;
    if (!(sum > 0)) {
      b.classList.remove("save-long");
      b.textContent = "Save";
      return;
    }
    const label = (rows.length === 1 ? "Save · " : "Save " + rows.length + " · ") + rm(sum);
    b.textContent = "💾 " + label;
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
      renderTiles(card);
      renderItems(card);
    });
    updateSaveLabel();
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
    if (miss.category) card.querySelector(".cat-grid").classList.add("field-missing");
    if (miss.item && !card.querySelector(".items-field").hidden) card.querySelector(".items-chips").classList.add("field-missing");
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

    const entries = targets.map(x => ({
      id: uuid(),
      loggedAt: new Date().toISOString(),
      date: x.d.date,
      category: x.d.category,
      expenseItem: x.d.expenseItem,
      description: x.d.description,
      method: x.d.method,
      amount: x.d.amount,
      receiptFileId: "",
      scanned: !!x.d.scanned
    }));

    // Receipts are online-only: upload the compressed photo or PDF first, then queue the entry with its Drive id.
    const withPhotos = targets.map((x, i) => ({ x: x, e: entries[i] })).filter(o => o.x.d.receipt);
    if (withPhotos.length) {
      if (offline()) {
        showPage(rows.indexOf(withPhotos[0].x));
        window.scrollTo(0, 0);
        fxClass_(withPhotos[0].x.card, "fx-err", 420);
        fxClass_($("saveBtn"), "fx-err-btn", 430);
        logMsg("Receipt upload needs a connection. Reconnect, or remove the receipt to save offline.", "err");
        return;
      }
      if (saveLock) return;
      const b = $("saveBtn");
      saveLock = true;
      b.disabled = true;
      b.textContent = withPhotos.length > 1 ? "Uploading receipts…" : "Uploading receipt…";
      logMsg("Uploading receipt" + (withPhotos.length > 1 ? "s" : "") + " to your Google Drive…", "");
      const uploaded = [];
      try {
        for (let k = 0; k < withPhotos.length; k++) {
          const o = withPhotos[k];
          const fname = receiptFileName(o.e.date, o.e.amount, o.e.expenseItem, o.e.id, o.x.d.receipt.blob);
          const fileId = await driveUploadReceipt_(o.x.d.receipt.blob, fname, o.e.id);
          uploaded.push(fileId);
          o.e.receiptFileId = fileId;
        }
        logMsg("");
        saveLock = false;
      } catch (err) {
        saveLock = false;
        b.disabled = false;
        updateSaveLabel();
        for (const id of uploaded) await driveTrashReceipt_(id);
        if (handleAuth(err)) {
          fxClass_($("saveBtn"), "fx-err-btn", 430);
          logMsg("Google sign-in expired. Tap \"Sign in again\" above, then save again. Nothing was saved yet.", "err");
          return;
        }
        const failed = withPhotos[Math.min(uploaded.length, withPhotos.length - 1)].x;
        showPage(rows.indexOf(failed));
        window.scrollTo(0, 0);
        fxClass_(failed.card, "fx-err", 420);
        fxClass_($("saveBtn"), "fx-err-btn", 430);
        logMsg("Couldn't upload the receipt: " + (err && err.message ? err.message : friendlyError(err)) + " Nothing was saved. Try again or remove the receipt.", "err");
        return;
      }
    }

    lockSave();
    entries.forEach(e => {
      lastUsed[e.expenseItem] = { method: e.method };
      catCount[e.category] = (catCount[e.category] || 0) + 1;
    });
    const lastEntry = entries[entries.length - 1];
    const lastExp = entries.filter(e => !isIncomeCat(e.category)).pop();
    if (lastExp) lastUsed.__cat = lastExp.category;
    lastUsed.__method = lastEntry.method;
    save(K.last, lastUsed);
    save(K.catCount, catCount);

    // Everything goes through the queue: saved on the phone first, then synced.
    queue = queue.concat(entries);
    persistQueue();
    resetForm();
    fxClass_($("saveBtn"), "fx-ok", 540);
    fxClass_(pageCards()[0], "fx-enter", 420);
    try { if (typeof catCelebrate_ === "function") catCelebrate_(); } catch (e) { /* ignore */ }
    if (tab === "dashboard") renderDashboard();

    if (offline()) {
      toast(`📴 Saved on your phone · ${queue.filter(q => !q.error).length} waiting to sync`, { ms: 4000 });
    } else {
      toast(`<div class="t-line">✅ Saved</div><div class="t-sub">Syncing to your Sheet…</div>`, { ms: 3000 }); // instant; XP replaces it when the server answers
      if (navigator.vibrate) navigator.vibrate(15);
    }
    await flushQueue(false);
  }

  // Entries are already safe in the local queue once Save is pressed, so the lock only has to
  // outlast a double tap; the sync pill shows the server round trip.
  function lockSave() {
    const b = $("saveBtn");
    saveLock = true;
    b.disabled = true;
    b.classList.remove("save-long");
    b.textContent = "Saved ✓"; // matches the "Saved / Syncing…" toast; the pill shows the real sync state
    setTimeout(() => { saveLock = false; b.disabled = false; updateSaveLabel(); }, 900);
  }

