"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// receipt-parse.js — pure receipt OCR text parsing (payment hints, categories/items, totals, dates, merchant).
// Kept free of DOM/network access so the app and Node tests can use the same code.
  // ======================= parser rule tables =======================
  // Wallets are single-sourced: `detect` matches receipt text, `match` maps the hint onto the user's
  // configured payment method names (matching happens in receipt.js because names are free text).
  // "TnGo" is how KFC and other POS systems print Touch 'n Go, so allow the trailing O.
  const RECEIPT_WALLETS = [
    { brand: "tng", detect: /TOUCH\s*'?\s*N\s*GO|\bTNGO?\b|\bTNG\s*E-?\s*WALLET\b/, match: /tng|touch\s*'?\s*n\s*go/ },
    { brand: "grabpay", detect: /GRAB\s*PAY/, match: /grab/ },
    { brand: "boost", detect: /\bBOOST\b/, match: /boost/ },
    { brand: "shopeepay", detect: /SHOPEE\s*PAY/, match: /shopee/ },
    { brand: "apple pay", detect: /APPLE\s*PAY/, match: /apple/ },
    { brand: "google pay", detect: /GOOGLE\s*PAY/, match: /google/ },
    { brand: "samsung pay", detect: /SAMSUNG\s*PAY/, match: /samsung/ },
    { brand: "alipay", detect: /ALIPAY/, match: /alipay/ },
    { brand: "wechat pay", detect: /WECHAT\s*PAY/, match: /wechat|weixin/ },
    { brand: "bigpay", detect: /\bBIGPAY\b/, match: /bigpay/ },
    { brand: "lazada wallet", detect: /\bLAZADA\s*WALLET\b/, match: /lazada/ }
  ];
  const RECEIPT_WALLET_FALLBACK = /wallet|tng|grab|boost|shopee|apple\s*pay|google\s*pay|alipay|wechat/i;
  const RECEIPT_CARD_METHOD = /card|credit|debit|visa|master\s*card|mastercard|amex|american\s*express|unionpay|jcb|diners/;
  const RECEIPT_ONLINE = /\b(?:FPX|DUITNOW|ONLINE\s*BANKING|BANK\s*TRANSFER|IBG|INSTANT\s*TRANSFER|MAYBANK2U|CIMB\s*CLICKS|RHB\s*NOW)\b/;
  const RECEIPT_ONLINE_METHOD = /online|bank|fpx|duitnow|transfer|giro/i;
  const RECEIPT_CASH_METHOD = /cash|tunai/i;
  const RECEIPT_CARD_EVIDENCE = /\bCARD\s*\(|\(\s*(?:VISA|MASTER\s*CARD|MASTERCARD|AMEX|AMERICAN\s*EXPRESS|UNIONPAY|JCB|DINERS|DEBIT|CREDIT)\s*\)|\b(?:CREDIT|DEBIT)\s*CARD\b|\bCARD\s*(?:TYPE|NO|NUM|NUMBER|PAN|#)\b|\b(?:APP(?:LICATION)?\s*CODE|TRACE\s*(?:NO|NUM|NUMBER)|TERMINAL\s*ID|AUTH(?:ORISATION|ORIZATION)?\s*(?:CODE|NO)|POS\s*REF(?:ERENCE)?\s*ID)\b/;
  const RECEIPT_CARD_BRAND = /\b(VISA|MASTER\s*CARD|MASTERCARD|AMEX|AMERICAN\s*EXPRESS|UNIONPAY|JCB|DINERS)\b/;
  const RECEIPT_CARD_NO = /\bCARD\s*(?:(?:NO|NUM|NUMBER|PAN)\b|#)\s*[:#-]?\s*([0-9X*•][0-9X*•\s-]{3,})/;
  const RECEIPT_APP_CODE = /\bAPP(?:\s*CODE|CODE)?\s*[:#-]?\s*(\d{2,6})\b/;

  // Category / food-fallback signals. Kept narrow so generic receipt words don't false-match.
  const RECEIPT_TAX_LINE = /\b(?:service|svc)\s*(?:tax|charge)\b|\b(?:sst|gst|vat)\b|\btax\s*(?:id|no|reg|invoice)\b|\bsales\s*tax\b|\bregistration\b|\breg\.?\s*no\b/i;
  const RECEIPT_FOOD_SIGNAL = /\b(?:kfc|mcdonald'?s?|mcd|domino'?s?|pizza\s*hut|starbucks|subway|burger\s*king|texas\s*chicken|marrybrown|secret\s*recipe|old\s*town|tealive|zus\s*coffee|kopitiam|mamak|restoran|restaurant|cafe|bakery|dine[\s-]*in|eat[\s-]*in|take[\s-]*away|takeaway|drive[\s-]*thru|nasi|mee|roti|teh|kopi)\b/i;
  const RECEIPT_FOOD_CATEGORY = /\b(?:food|dining|meals?|eat(?:ing)?)\b/i;
  const RECEIPT_EAT_OUT_ITEM = /dining|eat(?:ing)?\s*out|restaurant|meal|takeaway|fast\s*food/i;

  // Totals / dates / merchant heuristics.
  const RECEIPT_EXCLUDED_AMOUNT = /(change|cash|tender|paid|rounding|tax|gst|sst|service\s*charge|discount|refund|saving|deposit|member|point)/i;
  // "Suo/Sob/S0b Total" are garbled "Sub Total" (O/B swaps on thermal prints) — always excluded so
  // a subtotal never wins over the NET/JUMLAH total. Runs against the space-normalised line.
  const RECEIPT_EXCLUDED_TOTAL = /\b(?:s(?:ub|u[o0]|[o0]b)\s*-?\s*total|total\s+(?:tax|gst|sst|qty|quantity|item|items|discount)|(?:tax|gst|sst)\s+total)\b/i;
  // TCT[AI1]L: "TOTAL" with the O misread as C on thermal print ("Tctaloeo … RM 53.00").
  const RECEIPT_TOTAL_STRONG = /(?:GRANDT[O0]TAL|NETT?T?[O0]TAL|AMOUNTDUE|AMOUNTPAYABLE|BALANCEDUE|TOTALDUE|TOTALBAYAR|JUMLAH(?:BAYAR|PERLU)?|TCT[AI1]L)/;
  const RECEIPT_TOTAL_WEAK = /(?:^|\s)TOTAL(?:\s|$)/;
  const RECEIPT_DATE_SKIP = /expir|valid|return|warranty|guarantee|promo|offer|until/i;
  // "please proceed to the pick-up counter" style lines print before the store name on fast-food slips.
  const RECEIPT_INSTRUCTION_LINE = /please|proceed|pick-?\s*up|counter|displayed|your\s*order|enjoy|collect/i;
  const RECEIPT_SKIP_MERCHANT = /(tax\s*invoice|invoice|inv\s*(?:no|num|number|#)|receipt|resit|nota|bill|thank\s*you|welcome|cashier|server|table|order|date|time|tel|phone|fax|address|location|e-?mail|contact|mobile|serial|operator|session|http|www\.|@|gst|sst|reg\.?\s*no|^\W*no\.?\s*\d|rm\s*\d|\d+[.,]\d{2}\b|\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}|total|jumlah|subtotal|cash|change)/i;
  const RECEIPT_BUSINESS = /(?:sdn|bhd|berhad|ltd|inc|llc|mart|store|shop|restaurant|cafe|enterprise|trading|station|charging)/i;
  const RECEIPT_LEGAL_SUFFIX = /\b(?:Sdn\.?\s*Bhd\.?|Bhd\.?|Berhad|Pte\.?\s*Ltd\.?|Ltd\.?|Limited|LLP|LLC|Inc\.?|Corp\.?)\b/i;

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
  // matchReceiptPaymentMethod.
  function detectReceiptPayment(lines) {
    const up = (lines || []).map(l => String(l || "").toUpperCase());
    const all = up.join("\n");
    const cardEvidence = RECEIPT_CARD_EVIDENCE.test(all);
    const brandMatch = all.match(RECEIPT_CARD_BRAND);
    if (cardEvidence || brandMatch) {
      let brand = "";
      if (brandMatch) {
        const b = brandMatch[1].replace(/\s+/g, "");
        brand = b === "MASTERCARD" ? "mastercard" : (b === "AMEX" || b === "AMERICANEXPRESS") ? "amex" : b.toLowerCase();
      }
      let last4 = "", prefix = "";
      for (const line of up) {
        const m = line.match(RECEIPT_CARD_NO);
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
      const appCodeMatch = all.match(RECEIPT_APP_CODE);
      const credit = /\bCREDIT\b/.test(all);
      const debit = /\bDEBIT\b/.test(all);
      return {
        kind: "card", brand: brand, last4: last4, prefix: prefix,
        appCode: appCodeMatch ? appCodeMatch[1] : "",
        credit: credit, debit: debit
      };
    }
    for (const w of RECEIPT_WALLETS) {
      if (w.detect.test(all)) return { kind: "wallet", brand: w.brand };
    }
    if (RECEIPT_ONLINE.test(all)) return { kind: "online" };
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
      const cards = list.filter(m => RECEIPT_CARD_METHOD.test(low(m)));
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
      const w = RECEIPT_WALLETS.find(x => x.brand === hint.brand);
      if (w) { const m = list.find(x => w.match.test(low(x))); if (m) return m; }
      return list.find(x => RECEIPT_WALLET_FALLBACK.test(x)) || "";
    }
    if (hint.kind === "online") return list.find(x => RECEIPT_ONLINE_METHOD.test(x)) || "";
    if (hint.kind === "cash") return list.find(x => RECEIPT_CASH_METHOD.test(x)) || "";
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
    // Tax / registration lines describe the tax, not what was bought — "Service Tax @6%" used to
    // stem-match an item called "Servicing" and file a KFC meal under Vehicle > Servicing.
    const cleanText = String(text || "").split(/\r?\n/).filter(l => !RECEIPT_TAX_LINE.test(l)).join("\n");
    const hayWords = norm(cleanText).replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
    const hayStems = hayWords.map(stem);
    const haySet = {};
    hayStems.forEach(w => { haySet[w] = true; });
    const hayPhrase = " " + hayWords.join(" ") + " ";
    const wordsOf = name => norm(name).replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(w => w && !stop[w]);
    const hasWord = w => {
      const sw = stem(w);
      if (haySet[sw]) return true;
      // Prefix matching is only safe for reasonably long words ("electric" / "electricity").
      // Shorter ones caused false hits like "Main" (from Operator EVC_Main) matching "Maintenance".
      if (sw.length < 5) return false;
      return hayStems.some(h => h.length >= 5 && (h.indexOf(sw) === 0 || sw.indexOf(h) === 0));
    };
    const scoreName = name => {
      const ws = wordsOf(name);
      if (!ws.length) return 0;
      let score = 0;
      for (const w of ws) {
        if (w.length < 2 || !hasWord(w)) return 0;
        score += w.length >= 4 ? 2 : 1;
        if (haySet[stem(w)]) score += 1; // exact/stem match ranks above a prefix-only match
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
    // Standard MCOICOP keywords (airline, cinema, petrol…) -> code -> the user's mapped category/item.
    // Loaded from mcoicop-map.js; absent in isolated parser tests unless the test installs it.
    const mcoicopMatcher = typeof globalThis !== "undefined" ? globalThis.matchReceiptByMcoicop_ : null;
    if (typeof mcoicopMatcher === "function") {
      const mapped = mcoicopMatcher(cleanText, options);
      if (mapped && mapped.category) return mapped;
    }
    // Nothing in the receipt names one of the user's categories, which is normal for food (a KFC receipt
    // never says "Food"). Fall back to well-known eating-out signals and pick the user's food category.
    if (RECEIPT_FOOD_SIGNAL.test(cleanText)) {
      const food = cats.find(c => !transferCat(c) && !incomeCat(c) && RECEIPT_FOOD_CATEGORY.test(c.name));
      if (food) {
        const eatOut = (food.items || []).find(i => RECEIPT_EAT_OUT_ITEM.test(i));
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

    const allEntries = [];
    lines.forEach((line, i) => amountsIn(line).forEach(v => allEntries.push({ val: v, idx: i, line: line })));

    // Never infer a payable amount by choosing the largest number on the receipt. Receipts contain
    // item prices, subtotals, cash tendered and change; a wrong guess is worse than asking the user.
    // Match explicit payable-total labels first, including common Malaysian and thermal-OCR variants.
    const totalCands = [];
    lines.forEach((line, i) => {
      const norm = line.toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
      const compact = norm.replace(/\s/g, "");
      if (RECEIPT_EXCLUDED_TOTAL.test(norm) || RECEIPT_EXCLUDED_AMOUNT.test(norm)) return;

      const strong = RECEIPT_TOTAL_STRONG.test(compact);
      const weak = !strong && RECEIPT_TOTAL_WEAK.test(norm);
      if (!strong && !weak) return;

      // OCR sometimes places the label and right-aligned amount on adjacent text lines.
      // Check the label line and at most the next two lines; do not scan the whole receipt.
      let vals = amountsIn(line);
      let distance = 0;
      while (!vals.length && distance < 2 && i + distance + 1 < lines.length) {
        distance++;
        const next = lines[i + distance];
        if (RECEIPT_EXCLUDED_AMOUNT.test(next) || RECEIPT_EXCLUDED_TOTAL.test(next)) break;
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
    const today = todayStr || (typeof todayISO === "function" ? todayISO() : new Date().toISOString().slice(0, 10));
    const todayMs = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
    const dateCands = [];
    const mon = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    const addDate = (y, mo, d, idx, line) => {
      if (y < 2015 || y > 2100) return;
      const dt = new Date(Date.UTC(y, mo - 1, d));
      if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== mo || dt.getUTCDate() !== d) return;
      if (dt.getTime() > todayMs + 86400000) return; // ignore expiry/future dates
      const iso = y + "-" + String(mo).padStart(2, "0") + "-" + String(d).padStart(2, "0");
      dateCands.push({ iso: iso, idx: idx, skipLine: RECEIPT_DATE_SKIP.test(line) });
    };
    lines.forEach((line, idx) => {
      let m;
      const reIso = /\b(20\d{2})[-\/.](\d{1,2})[-\/.](\d{1,2})\b/g;
      while ((m = reIso.exec(line))) addDate(+m[1], +m[2], +m[3], idx, line);
      // OCR sometimes leaves a space after a separator: "25-12- 26".
      const reDmy = /\b(\d{1,2})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{2,4})\b/g;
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
    const headerWords = ["item", "items", "qty", "quantity", "price", "unit", "description", "desc", "amount", "total", "rm"];
    const isColumnHeader = line => {
      const words = line.toLowerCase().split(/[^a-z]+/).filter(Boolean);
      return words.length >= 2 && words.every(w => headerWords.indexOf(w) !== -1);
    };
    // OCR often glues a brand to the next word ("KFCCyberjaya"); split an all-caps run from a Capitalised word.
    const cleanMerchant = s => String(s || "").replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9).&'-]+$/g, "").replace(/([A-Z]{2,})([A-Z][a-z]{2,})/g, "$1 $2").replace(/\s+/g, " ").trim();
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
    let merchant = "", firstMerchant = "";
    for (let li = 0; li < lines.slice(0, 10).length; li++) {
      const line = lines[li];
      if (confs && typeof confs[li] === "number" && confs[li] < 0.8) continue;
      if (line.length < 2 || line.length > 70) continue;
      if (RECEIPT_SKIP_MERCHANT.test(line) || RECEIPT_INSTRUCTION_LINE.test(line) || isColumnHeader(line)) continue;
      // Customer name blocks: a line right under "Invoice ..." or one immediately followed by Email/Contact.
      const prevLine = li > 0 ? lines[li - 1] : "";
      const nextLine = li + 1 < lines.length ? lines[li + 1] : "";
      const businessish = RECEIPT_BUSINESS.test(line);
      if (!businessish && /(?:invoice|receipt|customer|bill\s*to|name|account|member|reference)\b/i.test(prevLine)) continue;
      if (!businessish && /^(?:e-?mail|contact|whatsapp)\s*:/i.test(nextLine)) continue;
      // A company registration number often trails the merchant name ("ECO-SHOP MARKETING 200601014304").
      let cand = line;
      if (/\s+\d{6,}\s*$/.test(cand) && (cand.match(/[A-Za-z]/g) || []).length >= 4) cand = cand.replace(/\s+\d{6,}\s*$/, "").trim();
      if (!cand) continue;
      const letters = (cand.match(/[A-Za-z]/g) || []).length;
      if (letters < 2) continue;
      // Business/legal lines may carry initials and punctuation ("MR. D.I.Y. (M) SDN. BHD."), so they get
      // a slightly lower letter-ratio bar; a line like a member name ("ABELUTHER") is only a fallback.
      if (letters / cand.replace(/\s/g, "").length < (businessish ? 0.45 : 0.55)) continue;
      // Keep numeric brand names such as "99 SPEED MART"; digits at the end still suggest a price/code,
      // but a short trailing branch number ("KFC Cyberjaya 2") is part of the name.
      const candNoBranch = cand.replace(/([A-Za-z]{3,})\s+\d{1,2}$/, "$1");
      if (/[A-Za-z][^A-Za-z]*\d/.test(candNoBranch) && !/^\s*\d{1,3}\s+[A-Za-z]/.test(candNoBranch)) continue;
      const clean = cleanMerchant(cand);
      if (clean.length >= 2) {
        if (!firstMerchant) firstMerchant = clean.slice(0, 60);
        if (businessish) { merchant = clean.slice(0, 60); break; }
      }
    }
    if (!merchant) merchant = firstMerchant;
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
    if (powered && (RECEIPT_LEGAL_SUFFIX.test(powered) || !merchant)) merchant = powered;
    if (!merchant) {
      // Fallback for e-receipts whose company name appears at the footer near the end of the page.
      for (let li = 0; li < lines.length && !merchant; li++) {
        if (!RECEIPT_LEGAL_SUFFIX.test(lines[li]) || /\d/.test(lines[li])) continue;
        const c = plausibleMerchant(lines[li], 70);
        if (c && c.length >= 4) merchant = c;
      }
    }

    return { amount: amount, date: date, merchant: merchant, description: merchant, payment: detectReceiptPayment(lines) };
  }

  // Node test hook: browser classic scripts see these as globals; `require()` gets the same functions.
  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      tidyOcrLine, detectReceiptPayment, matchReceiptPaymentMethod, matchReceiptCategory_, parseMoneyToken, parseReceiptText
    };
  }
