"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// google-sheet.js — Google mode: port of the Code.gs backend logic (Sheets/Drive REST data shapes).
  // ======================= Google mode: Code.gs logic ported to the browser =======================
  // Google mode creates a spreadsheet in the user's own Drive and reads/writes it directly through
  // the Google Sheets API (v4) and Drive API (v3). Everything in this section is a faithful
  // JavaScript port of the Apps Script server in Code.gs: each function names the Code.gs function
  // it comes from, and the response shapes are identical, so the UI cannot tell the backends apart.

  // --- Layout + game constants (same values as Code.gs) ---
  const SHEET_NAME = "Expense Log";
  const SETTINGS_SHEET = "Settings";
  const LISTS_SHEET = "Lists";
  const LIST_ITEMS_SHEET = "List Items";
  const LIST_HEADERS = ["List ID", "Title", "Kind", "Date Start", "Date End", "Icon", "Is Template", "Archived", "Notes", "Created At", "Updated At", "Revision", "Color", "Budget (RM)"];
  const LIST_ITEM_HEADERS = ["List ID", "Item ID", "Position", "Name", "Checked", "Amount (RM)", "Category", "Payment Method", "Paid Date", "Section", "Note", "Logged", "Linked Entry ID", "Logged At", "Updated At", "Priority", "Tracked", "Time"];
  const LOG_HEADERS = [
    "Date", "Category", "Expense Item", "Description",
    "Payment Method", "Amount (RM)", "Old Payee", "Logged At", "Entry ID", "Receipt File ID"
  ];
  const SCHEMA_VERSION = "v4"; // Code.gs SCHEMA_VERSION

  // Port of Code.gs XP rules
  const XP = {
    LOG: 5,            // every expense you log
    SAME_DAY: 5,       // bonus when you log it on the day it happened
    BILL_ON_TIME: 50,  // monthly bill logged on/before its due day
    BILL_LATE: 25,     // monthly bill logged after its due day
    PERIODIC: 40,      // periodic bill (tax, insurance, road tax...) logged
    MONTH_CHEST: 200,  // every monthly bill logged in a month
    STREAK_WEEK: 50,   // each full 7 days of logging in a row
    EARLY_BIRD: 15,    // monthly bill logged 3+ days before its due day
    ON_TIME_MONTH: 100, // every monthly bill logged on/before its due day in one month
    RECEIPT: 3         // entry saved with a receipt photo (uploaded or scanned)
  };
  const EARLY_DAYS = 3;

  // Port of Code.gs LEVEL_TITLES
  const LEVEL_TITLES = [
    "Rookie Logger", "Penny Pincher", "Budget Apprentice", "Bill Slayer",
    "Balanced Spender", "Cashflow Ninja", "Zen Master"
  ];

  // Port of Code.gs BADGES
  const BADGES = [
    { id: "first_log",   icon: "🌱", name: "First Log",         desc: "Log your first expense" },
    { id: "streak7",     icon: "🔥", name: "7-Day Streak",      desc: "Log 7 days in a row" },
    { id: "streak30",    icon: "🏆", name: "30-Day Streak",     desc: "Log 30 days in a row" },
    { id: "same_day_10", icon: "⚡", name: "Same-Day Logger",   desc: "Log 10 expenses on the day they happen" },
    { id: "responsible", icon: "🗓️", name: "Responsible Adult", desc: "Log every monthly item in one month" }
  ];

  // Starter Settings for a NEW Google sheet. Generic on purpose: no personal data lives in this public file.
  // [Type, Category, Expense Item, Budget (RM/month), Due Day]
  const SEED_ITEMS = [
    ["Fixed", "Housing", "Rent / Mortgage", 0, ""],
    ["Fixed", "Loans", "Loan Repayment", 0, ""],
    ["Fixed", "Utilities", "Internet", 0, ""],
    ["Variable", "Utilities", "Electricity", 0, ""],
    ["Variable", "Utilities", "Water", 0, ""],
    ["Variable", "Credit Cards", "Credit Card Payment", 0, ""],
    ["Periodic", "Insurance", "Insurance Premiums", 0, ""],
    ["Periodic", "Vehicle", "Road Tax", 0, ""],
    ["Periodic", "Vehicle", "Servicing & Repairs", 0, ""],
    ["Everyday", "Food & Dining", "Groceries", 0, ""],
    ["Everyday", "Food & Dining", "Dining Out", 0, ""],
    ["Everyday", "Transport", "Fuel, Tolls & Parking", 0, ""],
    ["Everyday", "Health", "Medical & Dental", 0, ""],
    ["Everyday", "Subscriptions", "Streaming & Memberships", 0, ""],
    ["Everyday", "Shopping", "Shopping & Personal Care", 0, ""],
    ["Everyday", "Other", "Family & Misc", 0, ""],
    ["Transfer", "Transfers", "Top-up / Move Money", 0, ""],
    ["Income", "Income", "Salary", 0, ""],
    ["Income", "Income", "Other Income", 0, ""]
  ];

  // Default payment methods for a new Google sheet (generic).
  const DEFAULT_METHODS = ["Cash", "Debit Card", "Credit Card", "Online Banking", "E-Wallet", "Other"];

  // Port of Code.gs ITEM_TYPES
  const ITEM_TYPES = ["Fixed", "Variable", "Periodic", "Everyday", "Transfer", "Income"];

  // Port of Code.gs seedExtras_ help text (Settings!A3)
  const SETTINGS_NOTE = "This tab drives the whole app: the form dropdowns, the dashboard and the game all read from it. " +
    "Add a row to add an item (Category groups it in the form). Only entries on/after the start date earn XP. " +
    "Types: Fixed + Variable = monthly checklist items, Periodic = paid now and then, Everyday = daily spending, Transfer = moving your own money (not counted as spending), Income = money you receive (not spending, shown in Cash flow).";

  // Port of Code.gs STALE_MSG
  const STALE_MSG = "This entry changed or moved in the Sheet. Refresh the page and try again.";

  // Port of Code.gs SETTINGS_STALE_MSG
  const SETTINGS_STALE_MSG = "Settings were changed on another device. Reload them and try again.";

  // --- Value helpers (Sheets API values <-> Apps Script getValues() values) ---

  // One display format for dates everywhere: 18 Dec 2026 (storage stays yyyy-MM-dd).
  const MON_ = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function fmtDMY(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
    return m ? (+m[3]) + " " + MON_[+m[2] - 1] + " " + m[1] : (iso || "");
  }

  // Loan / account / reference numbers: show only the last 4 digits (e.g. "Car loan 1234567890" -> "Car loan •••• 7890").
  const maskNo = t => String(t == null ? "" : t).replace(/\d[\d -]{5,}\d/g, m => {
    const d = m.replace(/\D/g, "");
    return d.length >= 8 && !/^\d{4}-\d{2}-\d{2}$/.test(m) ? "•••• " + d.slice(-4) : m; // 8+ digits; leave dates alone
  });

  // Native date inputs show the phone's locale format; keep the real input (for the picker) but show our format.
  function setDateInput(inp, iso) { inp.value = iso || ""; const t = inp.parentNode.querySelector(".dc-text"); if (t) t.textContent = iso ? fmtDMY(iso) : "Pick date"; }
  function bindDateChip(inp) { const sync = () => setDateInput(inp, inp.value); inp.addEventListener("input", sync); inp.addEventListener("change", sync); sync(); }

  // Port of Code.gs fmt_ (yyyy-MM-dd in the spreadsheet's time zone; only that pattern is used).
  function fmt_(d, f) {
    const tz = sheetTz_();
    try {
      const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
      const o = {};
      parts.forEach(p => { o[p.type] = p.value; });
      return o.year + "-" + o.month + "-" + o.day;
    } catch (e) { return toISO(d); }
  }

  // Sheets date cells come back as serial numbers (days since 1899-12-30, wall-clock in the sheet's
  // time zone). Format the wall-clock date directly (as pseudo-UTC) so the day can never shift.
  function serialToDateStr_(n) {
    const d = new Date(Math.round((n - 25569) * 86400000));
    const p2 = x => (x < 10 ? "0" : "") + x;
    return d.getUTCFullYear() + "-" + p2(d.getUTCMonth() + 1) + "-" + p2(d.getUTCDate());
  }

  // Port of Code.gs cellDate_ (Date or text; Google mode also sees date cells as serial numbers).
  function cellDate_(v) {
    if (v instanceof Date) return fmt_(v, "yyyy-MM-dd");
    if (typeof v === "number" && isFinite(v)) return serialToDateStr_(v);
    return String(v || "").slice(0, 10);
  }

  // Port of Code.gs loggedDate value: Apps Script checks `r[7] instanceof Date`, which is only true
  // for real date cells. In Google mode those are Date objects (in-memory writes) or serials (reads).
  function loggedDateOf_(v) {
    if (v instanceof Date) return isNaN(v.getTime()) ? "" : fmt_(v, "yyyy-MM-dd");
    if (typeof v === "number" && isFinite(v)) return serialToDateStr_(v);
    // Text fallback (Sheets may keep a Logged At value as text): "yyyy-MM-dd HH:mm:ss" is already
    // sheet wall-clock time; an ISO string with a zone is converted to the sheet's time zone.
    if (typeof v === "string") {
      const t = v.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(t) || /^\d{4}-\d{2}-\d{2}[ ]\d{2}:\d{2}/.test(t)) return t.slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(t)) {
        const d = new Date(t);
        if (!isNaN(d.getTime())) return fmt_(d, "yyyy-MM-dd");
      }
    }
    return "";
  }

  // Sheet wall-clock "yyyy-MM-dd HH:mm:ss" in the spreadsheet's time zone. Sheets reliably parses
  // this as a date-time (USER_ENTERED), and it stays correct even if it is kept as text.
  function wallString_(d) {
    const tz = sheetTz_();
    try {
      const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(d);
      const o = {};
      parts.forEach(p => { o[p.type] = p.value; });
      return o.year + "-" + o.month + "-" + o.day + " " + o.hour + ":" + o.minute + ":" + o.second;
    } catch (e) { return d.toISOString().slice(0, 19).replace("T", " "); }
  }

  // Logged At as a sortable sheet-wall-clock string ("yyyy-MM-dd HH:mm:ss"), whatever the cell stored:
  // Date (in-memory), serial number (Sheets API read), ISO string (queue) or text.
  function loggedAtWall_(v) {
    if (v instanceof Date) return isNaN(v.getTime()) ? "" : wallString_(v);
    if (typeof v === "number" && isFinite(v)) {
      const d = new Date(Math.round((v - 25569) * 86400000));
      const p2 = x => (x < 10 ? "0" : "") + x;
      return d.getUTCFullYear() + "-" + p2(d.getUTCMonth() + 1) + "-" + p2(d.getUTCDate()) + " " +
        p2(d.getUTCHours()) + ":" + p2(d.getUTCMinutes()) + ":" + p2(d.getUTCSeconds());
    }
    if (typeof v === "string") {
      const s = v.trim();
      if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(s) && !/(Z|[+-]\d{2}:?\d{2})$/i.test(s)) return s.replace("T", " ").slice(0, 19);
      const d = new Date(s);
      if (!isNaN(d.getTime())) return wallString_(d);
    }
    return "";
  }

  // Port of Code.gs round2_
  function round2_(n) { return Math.round(n * 100) / 100; }

  function padRow_(row, cols) {
    const out = [];
    for (let i = 0; i < cols; i++) out.push(row && row[i] != null ? row[i] : "");
    return out;
  }
  function padGrid_(rows, cols) { return (rows || []).map(r => padRow_(r, cols)); }
  function colLetter_(n) {
    let s = "";
    while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }
  // USER_ENTERED parses text that starts with = + - @ as a formula; a leading apostrophe forces
  // plain text (the apostrophe itself is not stored), matching how Apps Script setValues writes strings.
  function txt_(v) { return typeof v === "string" && v !== "" && /^[=+\-@]/.test(v) ? "'" + v : v; }
  function toSheetRow_(row) {
    return row.map(v => {
      if (v instanceof Date) return wallString_(v); // sheet-time-zone wall string; Sheets parses it as a date-time
      return txt_(v);
    });
  }

  // --- Game engine (pure functions, ported from Code.gs) ---

  // Port of Code.gs xpForLevel_
  function xpForLevel_(n) {
    return 100 * n * (n - 1); // XP needed to reach level n: L2=200, L3=600, L4=1200 ...
  }

  // Port of Code.gs levelFor_
  function levelFor_(xp) {
    let n = 1;
    while (xp >= xpForLevel_(n + 1)) n++;
    return n;
  }

  // Port of Code.gs dayNum_
  function dayNum_(s) {
    return Math.floor(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 86400000);
  }

  // Port of Code.gs monthsBetween_
  function monthsBetween_(startMonth, endMonth) {
    const out = [];
    let y = +startMonth.slice(0, 4), m = +startMonth.slice(5, 7);
    const ey = +endMonth.slice(0, 4), em = +endMonth.slice(5, 7);
    while (y < ey || (y === ey && m <= em)) {
      out.push(y + "-" + (m < 10 ? "0" + m : m));
      m++;
      if (m > 12) { m = 1; y++; }
    }
    return out;
  }

  // Port of Code.gs streakInfo_
  function streakInfo_(days, todayStr) {
    const nums = days.map(dayNum_);
    const today = dayNum_(todayStr);
    let longest = 0, run = 0, prev = null, weeks = 0, current = 0;
    for (let i = 0; i < nums.length; i++) {
      if (prev !== null && nums[i] === prev + 1) {
        run++;
      } else {
        weeks += Math.floor(run / 7);
        run = 1;
      }
      prev = nums[i];
      if (run > longest) longest = run;
    }
    weeks += Math.floor(run / 7);
    if (nums.length && (prev === today || prev === today - 1)) current = run;
    return { current: current, longest: longest, weekBonuses: weeks };
  }

  // Shift a yyyy-MM-dd date string by n days (UTC, no time zone drift).
  function shiftDayStr_(dateStr, n) {
    const y = +dateStr.slice(0, 4), m = +dateStr.slice(5, 7), d = +dateStr.slice(8, 10);
    const dt = new Date(Date.UTC(y, m - 1, d + n));
    const mm = dt.getUTCMonth() + 1, dd = dt.getUTCDate();
    return dt.getUTCFullYear() + "-" + (mm < 10 ? "0" : "") + mm + "-" + (dd < 10 ? "0" : "") + dd;
  }

  // Deterministic hints computed with the game state (same rules as Code.gs computeHints_).
  // The app filters them by cooldown/severity and shows at most two on the Log tab.
  function computeHints_(allRows, st, todayStr, ctx) {
    const itemMap = {};
    st.items.forEach(i => { itemMap[i.item] = i; });
    const hints = [];
    const rows = ctx.rows;
    const bills = ctx.bills;
    const billItems = ctx.billItems;
    const lastLogged = ctx.lastLogged;
    const streakCurrent = ctx.streakCurrent;
    const thisMonth = ctx.thisMonth;
    const todayDay = ctx.todayDay;
    const y = +todayStr.slice(0, 4), m = +todayStr.slice(5, 7);
    const pad2 = n => (n < 10 ? "0" : "") + n;

    // Setup blocker: no monthly bill checklist yet.
    if (bills.length === 0) {
      hints.push({
        id: "setup_bills", severity: 1, state: "empty",
        text: "Checklist isn't set up yet—add your recurring items so you know what's still pending."
      });
    }

    // Pace & anomaly: flexible spend = Variable + Everyday (and unknown items, like the Dashboard).
    const flexRow = r => { const it = itemMap[r.item]; return !it || it.type === "Variable" || it.type === "Everyday"; };
    const sumAmt = list => list.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const curStart = y + "-" + pad2(m) + "-01";
    const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
    const daysInPrev = new Date(Date.UTC(py, pm, 0)).getUTCDate();
    const prevStart = py + "-" + pad2(pm) + "-01";
    const prevEnd = py + "-" + pad2(pm) + "-" + pad2(Math.min(todayDay, daysInPrev));
    const mtdFlex = rows.filter(r => r.date >= curStart && r.date <= todayStr && flexRow(r));
    const prevFlex = rows.filter(r => r.date >= prevStart && r.date <= prevEnd && flexRow(r));
    const curFlex = sumAmt(mtdFlex), prevFlexAmt = sumAmt(prevFlex);

    if (todayDay >= 7 && curFlex >= 50 && prevFlexAmt > 0) {
      const diff = Math.round(((curFlex - prevFlexAmt) / prevFlexAmt) * 100);
      if (diff >= 20) {
        hints.push({
          id: "pace_drift", severity: 3, state: thisMonth,
          text: "At current pace, variable spend is tracking " + diff + "% above the same point last month."
        });
      }
    }

    if (curFlex >= 50 && prevFlexAmt > 0) {
      const byCat = list => {
        const o = {};
        list.forEach(r => {
          const c = String(r.category || "Uncategorized").trim() || "Uncategorized";
          o[c] = (o[c] || 0) + (Number(r.amount) || 0);
        });
        return o;
      };
      const curCat = byCat(mtdFlex), prevCat = byCat(prevFlex);
      let best = null;
      Object.keys(curCat).forEach(c => {
        const share = curCat[c] / curFlex;
        const prevShare = (prevCat[c] || 0) / prevFlexAmt;
        const jump = share - prevShare;
        if (curCat[c] > 0 && share >= 0.4 && jump >= 0.2) {
          if (!best || jump > best.jump) best = { c: c, share: Math.round(share * 100), prevShare: Math.round(prevShare * 100), jump: jump };
        }
      });
      if (best) {
        hints.push({
          id: "category_spike", severity: 3, state: thisMonth + "|" + best.c,
          text: best.c + " is " + best.share + "% of MTD spending—up from " + best.prevShare + "%. Check if a one-off top-up skewed it."
        });
      }
    }

    // Logging cadence: first log, keep streak, quiet day / gap.
    if (lastLogged === "") {
      hints.push({ id: "first_log", severity: 4, state: "none", text: "Log your first expense to start your streak." });
    } else {
      const gap = dayNum_(todayStr) - dayNum_(lastLogged);
      if (gap === 1 && streakCurrent >= 1) {
        hints.push({ id: "keep_streak", severity: 4, state: lastLogged, text: "Log something today to keep your " + streakCurrent + "-day streak." });
      } else if (gap === 2) {
        hints.push({ id: "quiet_day", severity: 4, state: lastLogged, text: "No entries logged yesterday—quiet day, or did a payment slip through?" });
      } else if (gap > 2) {
        hints.push({ id: "quiet_day", severity: 4, state: lastLogged, text: "It's been " + gap + " days since your last log—quiet stretch, or did a payment slip through?" });
      }
    }

    // Soft due-window reminder for recurring items with a Due Day.
    const dueSoon = billItems.filter(i => i.status === "overdue" || i.status === "due-soon");
    if (dueSoon.length) {
      const names = dueSoon.slice(0, 2).map(i => i.item).join(", ") + (dueSoon.length > 2 ? " +" + (dueSoon.length - 2) + " more" : "");
      const overdue = dueSoon.filter(i => i.status === "overdue").length;
      const one = dueSoon.length === 1;
      const text = overdue === dueSoon.length
        ? dueSoon.length + " item" + (one ? "" : "s") + " past due (" + names + "). Paid already? Log " + (one ? "it" : "them") + " so the nagging stops."
        : dueSoon.length + " item" + (one ? "" : "s") + " due soon (" + names + "). Paid? Log " + (one ? "it" : "them") + " before it turns into a nag.";
      hints.push({
        id: "due_window", severity: 4, state: thisMonth + "|" + dueSoon.map(i => i.item).sort().join("|"), text: text
      });
    }

    // Celebration hints (low priority; they only appear when nothing needs fixing).
    if (billItems.length && billItems.every(i => i.status === "paid" || i.status === "late")) {
      const clean = billItems.every(i => i.status === "paid");
      hints.push({
        id: clean ? "bills_clean_sweep" : "bills_done", severity: 5, state: thisMonth,
        text: clean ? "Every item beat its due date this month. The only thing running late now is the kettle."
                    : "All " + billItems.length + " items are filed for the month. The drawer of final notices stays shut."
      });
    }
    const early = billItems.filter(i => i.status === "paid" && i.dueDay && i.date && i.dueDay - (+i.date.slice(8, 10)) >= EARLY_DAYS);
    if (early.length) {
      const e = early[0], d = e.dueDay - (+e.date.slice(8, 10));
      hints.push({
        id: "early_bird", severity: 5, state: thisMonth + "|" + early.map(i => i.item).sort().join("|"),
        text: e.item + " went out " + d + " days before its due date" + (early.length > 1 ? " (and " + (early.length - 1) + " more did too)" : "") + ". Early money sleeps better."
      });
    }
    const withReceipt = rows.filter(r => r.receipt).length;
    if (withReceipt) {
      hints.push({
        id: "receipt_trail", severity: 5, state: withReceipt === 1 ? "first" : String(Math.floor(withReceipt / 5)),
        text: withReceipt === 1 ? "First receipt is safely in your Drive. The crumpled one in your wallet can retire."
                               : withReceipt + " receipts are filed in your Drive. Your wallet gets to be a wallet again."
      });
    }

    // Data quality: blank descriptions on larger entries (RM 100+) this week (Monday to Sunday, like the
    // Dashboard's Week view), and items no longer in Settings this month. Small entries are fine without a note.
    const todayDow = (new Date(Date.UTC(y, m - 1, +todayStr.slice(8, 10))).getUTCDay() + 6) % 7; // Mon = 0
    const weekStart = shiftDayStr_(todayStr, -todayDow);
    const noDesc = rows.filter(r => r.date >= weekStart && r.date <= todayStr && (Number(r.amount) || 0) >= 100 && !String(r.description || "").trim());
    if (noDesc.length) {
      const n = noDesc.length;
      hints.push({
        id: "desc_blank", severity: 4, state: String(n),
        text: n + (n === 1 ? " entry over RM 100 this week has" : " entries over RM 100 this week have") + " no description—worth tagging before month-end."
      });
    }
    const unmapped = rows.filter(r => r.date >= curStart && r.date <= todayStr && r.item && !itemMap[r.item]);
    if (unmapped.length) {
      const n = unmapped.length;
      hints.push({
        id: "unmapped_items", severity: 4, state: String(n),
        text: n + (n === 1 ? " entry this month uses" : " entries this month use") + " items that aren't in Settings anymore—review their categories."
      });
    }

    // One-time tip: the Log pickers can be rearranged by holding and dragging.
    hints.push({
      id: "reorder_tip", severity: 5, cooldown: 3650, state: "v2",
      text: "Tip: on Log, hold and drag categories, items or payment methods to reorder them — or hold and release to rename."
    });

    return hints;
  }

  // Port of Code.gs computeGame_ (identical XP, bills, chest, badges and plan maths)
  function computeGame_(allRows, st, todayStr) {
    const itemMap = {};
    st.items.forEach(i => { itemMap[i.item] = i; });
    const isTransferRow = r => !!(itemMap[r.item] && (itemMap[r.item].type === "Transfer" || itemMap[r.item].type === "Income"));
    // ignore future-dated entries, transfers and income (neither is spending, no XP)
    const rows = allRows.filter(r => r.date <= todayStr && !isTransferRow(r));
    // A bill only counts once it has an amount; Fixed/Variable items still at RM 0.00 are listed as "Set amount".
    const allBills = st.items.filter(i => i.type === "Fixed" || i.type === "Variable");
    const bills = allBills.filter(i => i.budget > 0);
    const unsetBills = allBills.filter(i => !(i.budget > 0)).map(i => ({ item: i.item, category: i.category }));

    const startStr = st.startStr;
    const eligible = rows.filter(r => r.date >= startStr);
    const parts = { logging: 0, sameDay: 0, bills: 0, periodic: 0, chests: 0, streak: 0, early: 0, onTimeMonths: 0, receipts: 0 };

    // 1) logging + same-day bonus
    let sameDayCount = 0;
    eligible.forEach(r => {
      parts.logging += XP.LOG;
      if (r.receipt) parts.receipts += XP.RECEIPT;
      if (r.loggedDate && r.loggedDate === r.date) {
        parts.sameDay += XP.SAME_DAY;
        sameDayCount++;
      }
    });

    // 2) first entry per (month, item) earns bill XP
    const seen = {};
    eligible.slice().sort((a, b) => a.date.localeCompare(b.date)).forEach(r => {
      const it = itemMap[r.item];
      if (!it) return;
      const key = r.date.slice(0, 7) + "|" + r.item;
      if (seen[key]) return;
      seen[key] = true;
      if (it.type === "Periodic") {
        parts.periodic += XP.PERIODIC;
      } else if (it.type === "Fixed" || it.type === "Variable") {
        const day = +r.date.slice(8, 10);
        const onTime = !it.dueDay || day <= it.dueDay;
        parts.bills += onTime ? XP.BILL_ON_TIME : XP.BILL_LATE;
        if (onTime && it.dueDay && day <= it.dueDay - EARLY_DAYS) parts.early += XP.EARLY_BIRD;
      }
    });

    // 3) month chest: every monthly bill has an entry in that month (months from game start onward)
    const thisMonth = todayStr.slice(0, 7);
    let chestMonths = 0;
    if (bills.length > 0) {
      monthsBetween_(startStr.slice(0, 7), thisMonth).forEach(month => {
        const done = bills.every(b => rows.some(r => r.item === b.item && r.date.slice(0, 7) === month));
        if (done) {
          chestMonths++;
          const clean = bills.every(b => {
            const first = rows.filter(r => r.item === b.item && r.date.slice(0, 7) === month).map(r => r.date).sort()[0];
            return !b.dueDay || +first.slice(8, 10) <= b.dueDay;
          });
          if (clean) parts.onTimeMonths += XP.ON_TIME_MONTH;
        }
      });
    }
    parts.chests = chestMonths * XP.MONTH_CHEST;

    // 4) logging streak (by entry date)
    const days = Array.from(new Set(eligible.map(r => r.date))).sort();
    const sk = streakInfo_(days, todayStr);
    parts.streak = sk.weekBonuses * XP.STREAK_WEEK;

    const xp = parts.logging + parts.sameDay + parts.bills + parts.periodic + parts.chests + parts.streak + parts.early + parts.onTimeMonths + parts.receipts;
    const level = levelFor_(xp);
    const curFloor = xpForLevel_(level);
    const nextFloor = xpForLevel_(level + 1);

    // This month's bill tracker (status view, ignores game start date)
    const todayDay = +todayStr.slice(8, 10);
    const billItems = bills.map(b => {
      const hits = rows.filter(r => r.item === b.item && r.date.slice(0, 7) === thisMonth);
      const paid = hits.reduce((s, r) => s + r.amount, 0);
      const first = hits.length ? hits.map(h => h.date).sort()[0] : "";
      let status = "pending";
      if (hits.length) {
        status = (!b.dueDay || +first.slice(8, 10) <= b.dueDay) ? "paid" : "late";
      } else if (b.dueDay && todayDay > b.dueDay) {
        status = "overdue";
      } else if (b.dueDay && b.dueDay - todayDay <= 3) {
        status = "due-soon";
      }
      return {
        item: b.item, category: b.category, budget: b.budget, dueDay: b.dueDay,
        paid: round2_(paid), date: first, status: status
      };
    });
    const cleared = billItems.filter(i => i.status === "paid" || i.status === "late").length;
    const chestEarnedThisMonth = bills.length > 0 && cleared === bills.length;

    // Badges
    const earnedIds = {
      first_log: eligible.length >= 1,
      streak7: sk.longest >= 7,
      streak30: sk.longest >= 30,
      same_day_10: sameDayCount >= 10,
      responsible: chestMonths >= 1
    };
    // Progress toward each badge (shown on locked cards in the Progress tab).
    const badgeProgress = {
      first_log: { cur: eligible.length >= 1 ? 1 : 0, target: 1 },
      streak7: { cur: Math.min(sk.longest, 7), target: 7 },
      streak30: { cur: Math.min(sk.longest, 30), target: 30 },
      same_day_10: { cur: Math.min(sameDayCount, 10), target: 10 },
      responsible: chestMonths >= 1 ? { cur: 1, target: 1 } : { cur: bills.length ? cleared : 0, target: bills.length || 1 }
    };
    const badges = BADGES.map(b => Object.assign({
      id: b.id, icon: b.icon, name: b.name, desc: b.desc, earned: !!earnedIds[b.id]
    }, badgeProgress[b.id] || {}));

    // Monthly plan summary from Settings
    let plannedOutflow = 0, everydayBudget = 0;
    st.items.forEach(i => {
      if (i.type === "Transfer" || i.type === "Income") return;
      plannedOutflow += i.budget;
      if (i.type === "Everyday") everydayBudget += i.budget;
    });
    const y = +todayStr.slice(0, 4), m = +todayStr.slice(5, 7);
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const lastLogged = days.length ? days[days.length - 1] : "";
    const hints = computeHints_(allRows, st, todayStr, {
      rows: rows, bills: bills, billItems: billItems, lastLogged: lastLogged,
      streakCurrent: sk.current, thisMonth: thisMonth, todayDay: todayDay
    });

    return {
      xp: xp,
      level: level,
      title: LEVEL_TITLES[Math.min(level - 1, LEVEL_TITLES.length - 1)],
      levelStartXp: curFloor,
      nextLevelXp: nextFloor,
      streak: { current: sk.current, longest: sk.longest },
      lastLogged: lastLogged,
      hints: hints,
      breakdown: parts,
      badges: badges,
      bills: {
        month: thisMonth,
        cleared: cleared,
        total: bills.length,
        chestEarned: chestEarnedThisMonth,
        chestXp: XP.MONTH_CHEST,
        items: billItems,
        unset: unsetBills
      },
      plan: {
        income: st.income,
        plannedOutflow: round2_(plannedOutflow),
        plannedSurplus: round2_(st.income - plannedOutflow),
        everydayBudget: round2_(everydayBudget),
        everydayPerDay: round2_(everydayBudget / daysInMonth)
      },
      startStr: startStr
    };
  }

  // --- Settings + log reads (async, ported from Code.gs) ---

  // Port of Code.gs ensureSettings_ (and seedExtras_): creates the Settings tab with the seed rows.
  async function ensureSettings_() {
    const meta = await sheetMeta_();
    if (meta.sheets[SETTINGS_SHEET]) return meta.sheets[SETTINGS_SHEET];
    const res = await sheetsBatchUpdate_([{ addSheet: { properties: { title: SETTINGS_SHEET, gridProperties: { frozenRowCount: 4, columnCount: 7 } } } }]);
    const p = res && res.replies && res.replies[0] && res.replies[0].addSheet && res.replies[0].addSheet.properties;
    const info = { sheetId: p ? p.sheetId : 0, columnCount: 7 };
    meta.sheets[SETTINGS_SHEET] = info;
    await writeSettingsSeed_();
    return info;
  }

  // Port of Code.gs seedExtras_: help note + Payment Methods list (formatting/validation is Sheets-only).
  async function seedExtras_() {
    await sheetUpdate_(`'${SETTINGS_SHEET}'!A3`, [[SETTINGS_NOTE]], "RAW");
    await sheetUpdate_(`'${SETTINGS_SHEET}'!G4`, [["Payment Methods"]], "RAW");
    await sheetUpdate_(`'${SETTINGS_SHEET}'!G5:G${4 + DEFAULT_METHODS.length}`, DEFAULT_METHODS.map(m => [m]), "RAW");
  }

  // Seed rows for a new Settings tab: byte-for-byte the same cells Code.gs ensureSettings_/seedExtras_ write.
  async function writeSettingsSeed_() {
    const grid = [];
    grid.push(["Monthly Net Income (RM)", 0]);
    grid.push(["Game Start Date", fmt_(new Date(), "yyyy-MM-dd")]);
    grid.push([SETTINGS_NOTE]);
    grid.push(["Type", "Category", "Expense Item", "Budget (RM / month)", "Due Day (1-31, blank = any day)", "", "Payment Methods"]);
    SEED_ITEMS.forEach(r => grid.push(r.slice()));
    DEFAULT_METHODS.forEach((m, i) => {
      const ri = 4 + i;
      while (grid.length <= ri) grid.push([]);
      grid[ri] = padRow_(grid[ri], 7);
      grid[ri][6] = m;
    });
    const n = Math.max(grid.length, 4 + DEFAULT_METHODS.length);
    const values = [];
    for (let i = 0; i < n; i++) values.push(padRow_(grid[i], 7));
    await sheetUpdate_(`'${SETTINGS_SHEET}'!A1:G${n}`, values, "USER_ENTERED");
  }

  // Port of Code.gs readSettings_: one read of the Settings tab (income, start date, items, methods).
  async function readSettings_() {
    await ensureSettings_();
    let vals = padGrid_(await readGrid_(SETTINGS_SHEET, 7), 7);
    while (vals.length < 5) vals.push(padRow_([], 7));
    if (!vals[3][6]) { // older Settings tab without the Payment Methods column: upgrade once
      await seedExtras_();
      vals = padGrid_(await readGrid_(SETTINGS_SHEET, 7), 7);
      while (vals.length < 5) vals.push(padRow_([], 7));
    }

    const income = Number(vals[0][1]) || 0;
    let startStr = cellDate_(vals[1][1]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startStr)) startStr = fmt_(new Date(), "yyyy-MM-dd");

    const items = [];
    const methods = [];
    for (let i = 4; i < vals.length; i++) {
      const r = vals[i];
      if (r[2]) {
        items.push({
          type: String(r[0]).trim(),
          category: String(r[1]).trim(),
          item: String(r[2]).trim(),
          budget: Number(r[3]) || 0,
          dueDay: Number(r[4]) || 0
        });
      }
      const m = String(r[6]).trim();
      if (m) methods.push(m);
    }
    return { income, startStr, items, methods: methods.length ? methods : DEFAULT_METHODS.slice() };
  }

  // Port of Code.gs formOptionsFrom_ (including the item -> type map `types`)
  function formOptionsFrom_(st) {
    const order = [];
    const byCat = {};
    st.items.forEach(i => {
      if (!i.category) return;
      if (!byCat[i.category]) { byCat[i.category] = []; order.push(i.category); }
      if (byCat[i.category].indexOf(i.item) === -1) byCat[i.category].push(i.item);
    });
    const types = {};
    st.items.forEach(i => { if (i.item && i.type) types[i.item] = i.type; });
    return {
      categories: order.map(name => ({ name: name, items: byCat[name] })),
      methods: st.methods,
      transfers: st.items.filter(i => i.type === "Transfer").map(i => i.item),
      incomes: st.items.filter(i => i.type === "Income").map(i => i.item),
      types: types
    };
  }

  // Port of Code.gs getFormOptions
  async function getFormOptions_() {
    return formOptionsFrom_(await readSettings_());
  }

  // --- Settings editor (port of Code.gs itemUsage_ / settingsKey_ / normalizeSettings_ /
  //     getSettings_ / saveSettings_) ---

  // Port of Code.gs itemUsage_: counts logged entries per Expense Item name.
  function itemUsage_(rows) {
    const usage = {};
    rows.forEach(r => {
      const name = String(r.item || "").trim();
      if (name) usage[name] = (usage[name] || 0) + 1;
    });
    return usage;
  }

  // Port of Code.gs settingsKey_: canonical text for a Settings value (stale check).
  function settingsKey_(st) {
    st = st || {};
    return JSON.stringify({
      income: round2_(Number(st.income) || 0),
      startStr: String(st.startStr || ""),
      items: (st.items || []).map(i => [
        String(i.type || "").trim(),
        String(i.category || "").trim(),
        String(i.item || "").trim(),
        round2_(Number(i.budget) || 0),
        Number(i.dueDay) || 0
      ]),
      methods: (st.methods || []).map(m => String(m || "").trim()).filter(Boolean)
    });
  }

  // Port of Code.gs normalizeSettings_: validates and tidies the editor's working copy.
  // Throws an Error with a user-facing message when something is wrong.
  function normalizeSettings_(s) {
    if (!s || typeof s !== "object") throw new Error("Settings are missing.");
    const incomeRaw = s.income == null ? "" : String(s.income).trim();
    if (incomeRaw === "") throw new Error("Monthly net income is required (enter 0 to skip it).");
    const income = Number(incomeRaw);
    if (!isFinite(income) || income < 0) throw new Error("Monthly net income must be 0 or more.");
    const startStr = String(s.startStr || "").trim();
    const sm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startStr);
    const sd = sm ? new Date(Date.UTC(+sm[1], +sm[2] - 1, +sm[3])) : null;
    const startOk = !!sd && sd.getUTCFullYear() === +sm[1] && sd.getUTCMonth() + 1 === +sm[2] && sd.getUTCDate() === +sm[3];
    if (!startOk) throw new Error("Enter a valid game start date (YYYY-MM-DD).");
    const rawItems = Array.isArray(s.items) ? s.items : [];
    if (!rawItems.length) throw new Error("Add at least one item.");
    if (rawItems.length > 500) throw new Error("Too many items (500 max).");
    const items = [];
    const seen = {};
    rawItems.forEach((it, idx) => {
      const n = idx + 1;
      const type = String((it && it.type) || "").trim();
      if (ITEM_TYPES.indexOf(type) === -1) throw new Error("Item " + n + ": pick a Type (" + ITEM_TYPES.join(", ") + ").");
      const category = String((it && it.category) || "").trim();
      if (!category) throw new Error("Item " + n + ": Category is required.");
      const item = String((it && it.item) || "").trim();
      if (!item) throw new Error("Item " + n + ": Expense Item name is required.");
      const key = item.toLowerCase();
      if (seen[key]) throw new Error('There are two items called "' + item + '". Item names must be unique.');
      seen[key] = true;
      const budget = it && it.budget !== "" && it.budget != null ? Number(it.budget) : 0;
      if (!isFinite(budget) || budget < 0) throw new Error('"' + item + '": Budget must be 0 or more.');
      const ddRaw = it && it.dueDay !== "" && it.dueDay != null ? it.dueDay : 0;
      const dueDay = Number(ddRaw);
      if (!isFinite(dueDay) || Math.floor(dueDay) !== dueDay || dueDay < 0 || dueDay > 31) {
        throw new Error('"' + item + '": Due day must be a whole number from 1 to 31, or blank.');
      }
      items.push({ type: type, category: category, item: item, budget: round2_(budget), dueDay: dueDay });
    });
    const rawMethods = Array.isArray(s.methods) ? s.methods : [];
    const methods = [];
    const mseen = {};
    rawMethods.forEach(m => {
      const name = String(m == null ? "" : m).trim();
      if (!name) return;
      const mk = name.toLowerCase();
      if (mseen[mk]) return; // duplicate names collapse to one
      mseen[mk] = true;
      methods.push(name);
    });
    if (!methods.length) throw new Error("Add at least one payment method.");
    if (methods.length > 50) throw new Error("Too many payment methods (50 max).");
    return { income: round2_(income), startStr: startStr, items: items, methods: methods };
  }

  // Port of Code.gs getSettings_.
  async function getSettings_() {
    const st = await readSettings_();
    const rows = await readLog_();
    return { settings: st, usage: itemUsage_(rows) };
  }

  // Port of Code.gs saveSettings_. Read-before-write: Settings are re-read and compared with what
  // this device opened; if another device changed them first nothing is written (STALE_MSG).
  // No server lock in Google mode, but all writes go in ONE values:batchUpdate request so the
  // Sheet sees them together. Two devices saving in the exact same instant can still race (later wins).
  async function saveSettings_(a) {
    let next;
    try {
      next = normalizeSettings_(a && a.settings);
    } catch (err) {
      return { ok: false, message: err && err.message ? err.message : String(err) };
    }
    await ensureSettings_();
    const cur = await readSettings_();
    if (settingsKey_(cur) !== settingsKey_(a && a.expected)) {
      return { ok: false, stale: true, message: SETTINGS_STALE_MSG };
    }
    // Rewrite the editable cells: B1 income, B2 start date and the item/payment block A5:G..
    // Row 3 (help note) and row 4 (headers) stay. The block is written in full so old rows are cleared.
    const oldGrid = padGrid_(await readGrid_(SETTINGS_SHEET, 7), 7);
    const oldBlock = Math.max(oldGrid.length - 4, cur.items.length, cur.methods.length, 1);
    const blockRows = Math.max(oldBlock, next.items.length, next.methods.length, 1);
    const grid = [];
    for (let i = 0; i < blockRows; i++) {
      const it = next.items[i];
      const m = next.methods[i];
      grid.push([
        it ? it.type : "",
        it ? it.category : "",
        it ? it.item : "",
        it ? it.budget : "",
        it && it.dueDay ? it.dueDay : "",
        "",
        m || ""
      ]);
    }
    await valuesBatchUpdate_([
      { range: `'${SETTINGS_SHEET}'!B1`, values: [[next.income]] },
      { range: `'${SETTINGS_SHEET}'!B2`, values: [[next.startStr]] },
      { range: `'${SETTINGS_SHEET}'!A5:G${4 + blockRows}`, values: grid.map(toSheetRow_) }
    ], "USER_ENTERED");
    const st = await readSettings_();
    return {
      ok: true,
      settings: st,
      options: formOptionsFrom_(st),
      game: computeGame_(await readLog_(), st, fmt_(new Date(), "yyyy-MM-dd"))
    };
  }

  // Port of Code.gs logRowsFrom_: raw sheet rows (A..H+) -> compact rows for the game engine.
  function logRowsFrom_(data) {
    const rows = [];
    data.forEach(r => {
      const date = cellDate_(r[0]);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
      rows.push({
        date: date,
        item: String(r[2] || "").trim(),
        amount: Number(r[5]) || 0,
        loggedDate: loggedDateOf_(r[7]),
        description: String(r[3] || "").trim(),
        category: String(r[1] || "Uncategorized").trim() || "Uncategorized",
        receipt: String(r[9] || "").trim()
      });
    });
    return rows;
  }

  // Port of Code.gs readLog_
  async function readLog_() {
    const meta = await sheetMeta_();
    const sh = meta.sheets[SHEET_NAME];
    if (!sh) return [];
    const cols = Math.min(10, sh.columnCount || 26);
    const data = await readGrid_(SHEET_NAME, cols);
    if (data.length < 2) return [];
    return logRowsFrom_(data.slice(1));
  }

  // Port of Code.gs bootstrap_: one round trip on app start (form options + game state).
  async function bootstrap_() {
    const st = await readSettings_();
    const rows = await readLog_();
    return { options: formOptionsFrom_(st), game: computeGame_(rows, st, fmt_(new Date(), "yyyy-MM-dd")), serverTime: new Date().toISOString() };
  }

  // Port of Code.gs getGameState / buildState_
  async function getGameState_() {
    return computeGame_(await readLog_(), await readSettings_(), fmt_(new Date(), "yyyy-MM-dd"));
  }

  // --- Dashboard data (port of Code.gs getExpensesInRange) ---
  async function getExpensesInRange_(startDateStr, endDateStr) {
    const meta = await sheetMeta_();
    if (!meta.sheets[SHEET_NAME]) return { ok: true, rows: [] };
    const cols = Math.min(10, meta.sheets[SHEET_NAME].columnCount || 26);
    const data = await readGrid_(SHEET_NAME, cols);
    if (data.length < 2) return { ok: true, rows: [] };

    const rows = [];
    for (let i = 1; i < data.length; i++) {
      const rawDate = data[i][0];
      if (!rawDate) continue;
      const dateStr = cellDate_(rawDate);
      if (dateStr >= startDateStr && dateStr <= endDateStr) {
        rows.push({
          row: i + 1,
          date: dateStr,
          id: String(data[i][8] || "").trim(),
          category: String(data[i][1] || "Uncategorized"),
          expenseItem: String(data[i][2] || ""),
          description: String(data[i][3] || ""),
          method: String(data[i][4] || ""),
          amount: Number(data[i][5]) || 0,
          loggedAt: loggedAtWall_(data[i][7]),
          receipt: String(data[i][9] || "").trim()
        });
      }
    }
    return { ok: true, rows };
  }

  // --- Search (port of Code.gs searchRows_ / searchExpenses) ---
  const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const SEARCH_LIMIT = 100;

  // Port of Code.gs searchRows_: every word must match somewhere in the row (AND); 100 result cap.
  function searchRows_(rows, query) {
    const q = String(query || "").trim().toLowerCase();
    if (q.length < 2) return { ok: true, rows: [], total: 0, sum: 0, truncated: false, tooShort: true };

    const terms = q.split(/\s+/);
    const hits = rows.filter(r => {
      const month = MONTH_NAMES[+r.date.slice(5, 7) - 1] || "";
      const hay = [
        r.date, month + " " + r.date.slice(0, 4), r.category, r.expenseItem,
        r.description, r.method, r.amount.toFixed(2)
      ].join(" | ").toLowerCase();
      return terms.every(t => hay.indexOf(t) !== -1);
    });

    hits.sort((a, b) => b.date.localeCompare(a.date));
    const sum = hits.reduce((s, r) => s + r.amount, 0);
    return {
      ok: true,
      rows: hits.slice(0, SEARCH_LIMIT),
      total: hits.length,
      sum: round2_(sum),
      truncated: hits.length > SEARCH_LIMIT
    };
  }

  // Port of Code.gs searchExpenses
  async function searchExpenses_(query) {
    const meta = await sheetMeta_();
    const sh = meta.sheets[SHEET_NAME];
    if (!sh) return searchRows_([], query);
    const cols = Math.min(10, sh.columnCount || 26);
    const data = await readGrid_(SHEET_NAME, cols);
    if (data.length < 2) return searchRows_([], query);
    const rows = [];
    for (let i = 1; i < data.length; i++) {
      const r = data[i];
      const date = cellDate_(r[0]);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      rows.push({
        row: i + 1,
        date: date,
        id: String(r[8] || "").trim(),
        category: String(r[1] || ""),
        expenseItem: String(r[2] || ""),
        description: String(r[3] || ""),
        method: String(r[4] || ""),
        amount: Number(r[5]) || 0,
        receipt: String(r[9] || "").trim()
      });
    }
    return searchRows_(rows, query);
  }

  // --- Saving (port of Code.gs rowMatches_ / validEntry_ / parseLoggedAt_ / appendExpensesImpl_) ---

  // Port of Code.gs rowMatches_: confirms the sheet row is still the entry the page opened
  // (rows shift if others are deleted).
  function rowMatches_(cur, original) {
    if (!cur || !original) return false;
    return cellDate_(cur[0]) === String(original.date) &&
      String(cur[2]).trim() === String(original.expenseItem).trim() &&
      round2_(Number(cur[5]) || 0) === round2_(Number(original.amount) || 0);
  }

  // Port of Code.gs validEntry_
  function validEntry_(r) {
    return !!(r && /^\d{4}-\d{2}-\d{2}$/.test(String(r.date || "")) && String(r.category || "").trim() &&
      String(r.expenseItem || "").trim() && parseFloat(r.amount) > 0);
  }

  // Port of Code.gs parseLoggedAt_: the phone stamps when Save was pressed; reject nonsense
  // (in the future, or more than 45 days old).
  function parseLoggedAt_(v, now) {
    const d = v ? new Date(v) : null;
    if (!d || isNaN(d.getTime())) return now;
    if (d.getTime() > now.getTime() + 5 * 60 * 1000) return now;
    if (d.getTime() < now.getTime() - 45 * 24 * 3600 * 1000) return now;
    return d;
  }

  // Port of Code.gs appendExpensesImpl_.
  //
  // Concurrency without a server lock (Apps Script used LockService):
  //  - Appends use the Sheets API "values.append", a single atomic request on Google's side, so two
  //    devices saving at the same moment both get rows added after the end of the log; neither
  //    overwrites the other.
  //  - Duplicate protection reads column I first: a client entry id that is already present is
  //    reported as accepted and nothing is written (retries after a lost response never duplicate).
  //    Two devices sending the SAME id in the exact same few milliseconds could both pass that
  //    check because there is no conditional write; the window is tiny and every later retry sees it.
  //  - update/delete do a fresh read-before-write (rowMatches_): if another device changed or moved
  //    the row first, the write is refused with STALE_MSG and the app rolls back the optimistic
  //    change and shows that message.
  async function appendExpensesImpl_(payload) {
    let meta = await sheetMeta_();
    let sh = meta.sheets[SHEET_NAME];
    if (!sh) {
      sh = await ensureLogSheet_();
      meta = await sheetMeta_(true);
    } else if ((sh.columnCount || 26) < 10) {
      // Port of Code.gs "if (sheet.getMaxColumns() < 10) insertColumnsAfter"
      const add = 10 - (sh.columnCount || 26);
      await sheetsBatchUpdate_([{ appendDimension: { sheetId: sh.sheetId, dimension: "COLUMNS", length: add } }]);
      sh.columnCount = 10;
    }

    const rows = payload && Array.isArray(payload.rows) ? payload.rows : [];
    if (rows.length === 0) return { ok: false, message: "Nothing to save.", accepted: [], rejected: [], count: 0 };
    if (rows.length > 200) return { ok: false, message: "Too many rows in one request.", accepted: [], rejected: [], count: 0 };

    // ONE read of the whole log (A..J, header included). Used for duplicate checks AND game maths.
    const all = await readGrid_(SHEET_NAME, 10);
    const header = all.length ? all[0] : padRow_([], 10);
    if (String(header[0]).trim() === "Date") {
      if (!header[7]) await sheetUpdate_(`'${SHEET_NAME}'!H1`, [["Logged At"]], "RAW");
      if (!header[8]) await sheetUpdate_(`'${SHEET_NAME}'!I1`, [["Entry ID"]], "RAW");
      if (!header[9]) await sheetUpdate_(`'${SHEET_NAME}'!J1`, [["Receipt File ID"]], "RAW");
    }
    const existing = all.slice(1);
    const known = {};
    existing.forEach(r => { if (r[8]) known[String(r[8])] = true; });

    const now = new Date();
    const accepted = [];
    const rejected = [];
    const toWrite = [];

    rows.forEach(r => {
      const id = r && r.id ? String(r.id).slice(0, 64) : "";
      if (id && known[id]) { accepted.push(id); return; } // a retry of something already saved
      if (!validEntry_(r)) {
        rejected.push({ id: id, reason: "Needs a date, category, item and an amount above 0." });
        return;
      }
      if (id) { known[id] = true; accepted.push(id); }
      const description = r.description != null ? r.description : (r.remark || r.payee || "");
      toWrite.push([
        r.date,
        String(r.category).trim(),
        String(r.expenseItem).trim(),
        String(description).trim(),
        String(r.method || "").trim(),
        Number(parseFloat(r.amount).toFixed(2)),
        "",
        parseLoggedAt_(r.loggedAt, now),
        id,
        String(r.receiptFileId || r.receipt || "").trim()
      ]);
    });

    if (toWrite.length === 0) {
      return {
        ok: rejected.length === 0,
        message: rejected.length ? "No valid rows to save." : "Already saved.",
        accepted: accepted, rejected: rejected, count: 0
      };
    }

    // Write first so the save never depends on the game maths.
    await sheetsAppend_(`'${SHEET_NAME}'!A1:J1`, toWrite.map(toSheetRow_));

    const result = {
      ok: rejected.length === 0,
      count: toWrite.length,
      accepted: accepted,
      rejected: rejected,
      message: `Saved ${toWrite.length} item(s) to "${SHEET_NAME}".`
    };

    // Game state before/after, computed in memory from data we already hold (no extra log reads;
    // Settings once). Never let game logic fail a save.
    try {
      const st = await readSettings_();
      const todayStr = fmt_(new Date(), "yyyy-MM-dd");
      const before = computeGame_(logRowsFrom_(existing), st, todayStr);
      const after = computeGame_(logRowsFrom_(existing.concat(toWrite)), st, todayStr);
      const beforeEarned = {};
      before.badges.forEach(b => { beforeEarned[b.id] = b.earned; });
      result.game = {
        xpGained: after.xp - before.xp,
        xp: after.xp,
        level: after.level,
        title: after.title,
        leveledUp: after.level > before.level,
        streak: after.streak.current,
        billsCleared: after.bills.cleared,
        billsTotal: after.bills.total,
        newBadges: after.badges.filter(b => b.earned && !beforeEarned[b.id])
          .map(b => ({ icon: b.icon, name: b.name })),
        bonus: {
          chest: after.breakdown.chests - before.breakdown.chests,
          early: after.breakdown.early - before.breakdown.early,
          onTime: after.breakdown.onTimeMonths - before.breakdown.onTimeMonths,
          receipts: after.breakdown.receipts - before.breakdown.receipts
        }
      };
      result.state = after; // full game state, so the app doesn't need a second request
    } catch (err) {}

    return result;
  }

  // Reads one log row (columns A..J) fresh from the Sheet. Returns null if the row is empty/out of range.
  async function readLogRow_(row) {
    if (!row || row < 2) return null;
    try {
      const data = await readRange_(`'${SHEET_NAME}'!A${row}:J${row}`);
      if (!data || !data.length) return null;
      return padRow_(data[0], 10);
    } catch (e) {
      if (e && e.status === 400) return null; // row beyond the sheet's grid
      throw e;
    }
  }

  // Port of Code.gs updateExpense. Read-before-write: the current row is fetched fresh and compared
  // with `original` (rowMatches_) before anything changes. If another device edited or deleted that
  // row first, nothing is written and the same STALE_MSG is returned (the app rolls back the
  // optimistic edit and shows that message). No server lock: two devices writing the same row in
  // the same instant can still race and the later write wins.
  async function updateExpense_(payload) {
    const meta = await sheetMeta_();
    if (!meta.sheets[SHEET_NAME]) return { ok: false, message: "Expense Log not found." };

    const u = payload && payload.updated;
    const amount = u ? parseFloat(u.amount) : NaN;
    if (!u || !/^\d{4}-\d{2}-\d{2}$/.test(String(u.date || "")) || !u.category || !u.expenseItem || !(amount > 0)) {
      return { ok: false, message: "Please fill in the date, category, item and a positive amount." };
    }
    const row = Number(payload.row);
    const cur = await readLogRow_(row);
    if (!rowMatches_(cur, payload.original)) return { ok: false, message: STALE_MSG };

    // Columns A-F only; column G ("Old Payee") keeps any archived legacy payee untouched.
    const vals = [[
      u.date,
      String(u.category).trim(),
      String(u.expenseItem).trim(),
      String(u.description != null ? u.description : (u.remark || "")).trim(),
      String(u.method || "").trim(),
      Number(amount.toFixed(2))
    ]].map(toSheetRow_);
    await sheetUpdate_(`'${SHEET_NAME}'!A${row}:F${row}`, vals, "USER_ENTERED");
    if (u.receipt !== undefined) {
      await sheetUpdate_(`'${SHEET_NAME}'!J${row}`, [[String(u.receipt || "").trim()]], "RAW");
    }
    return { ok: true, message: "Entry updated." };
  }

  // Port of Code.gs deleteExpense (same fresh read-before-write stale guard as updateExpense_).
  async function deleteExpense_(payload) {
    const meta = await sheetMeta_();
    const sh = meta.sheets[SHEET_NAME];
    if (!sh) return { ok: false, message: "Expense Log not found." };
    const row = Number(payload && payload.row);
    const cur = await readLogRow_(row);
    if (!rowMatches_(cur, payload && payload.original)) return { ok: false, message: STALE_MSG };
    const receipt = String(cur[9] || "").trim();
    await sheetsBatchUpdate_([{ deleteDimension: { range: { sheetId: sh.sheetId, dimension: "ROWS", startIndex: row - 1, endIndex: row } } }]);
    if (receipt) await driveTrashReceipt_(receipt);
    return { ok: true, message: "Entry deleted." };
  }

  // Port of Code.gs deleteExpenseByEntryId: finds the row whose Entry ID (column I) matches and
  // deletes it. Idempotent: an entry that's already gone returns ok with deleted:false.
  async function deleteExpenseByEntryId_(payload) {
    const meta = await sheetMeta_();
    const sh = meta.sheets[SHEET_NAME];
    if (!sh) return { ok: false, message: "Expense Log not found." };
    const entryId = String((payload && payload.entryId) || "").trim();
    if (!entryId) return { ok: false, message: "Missing entry ID." };
    const data = await readGrid_(SHEET_NAME, Math.min(10, sh.columnCount || 26));
    let row = 0, receipt = "";
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][8] == null ? "" : data[i][8]).trim() === entryId) {
        row = i + 1;
        receipt = String(data[i][9] || "").trim();
        break;
      }
    }
    if (!row) return { ok: true, deleted: false, message: "Entry was already gone." };
    await sheetsBatchUpdate_([{ deleteDimension: { range: { sheetId: sh.sheetId, dimension: "ROWS", startIndex: row - 1, endIndex: row } } }]);
    if (receipt) await driveTrashReceipt_(receipt);
    return { ok: true, deleted: true, message: "Entry deleted." };
  }

  // Port of Code.gs updateExpenses. Same read-before-write stale guard per row; updates don't
  // shift rows so they apply in any order. Receipts (column J) are intentionally left alone —
  // bulk actions never change them. No server lock: two devices can still race, the later write wins.
  async function updateExpenses_(payload) {
    const meta = await sheetMeta_();
    if (!meta.sheets[SHEET_NAME]) return { ok: false, message: "Expense Log not found." };

    const items = payload && Array.isArray(payload.items) ? payload.items : [];
    if (!items.length) return { ok: true, results: [], count: 0 };
    if (items.length > 100) return { ok: false, message: "Too many entries in one edit.", results: [], count: 0 };

    const results = [];
    const writes = [];
    for (const it of items) {
      const u = it && it.updated;
      const amount = u ? parseFloat(u.amount) : NaN;
      if (!u || !/^\d{4}-\d{2}-\d{2}$/.test(String(u.date || "")) || !u.category || !u.expenseItem || !(amount > 0)) {
        results.push({ row: it && it.row, ok: false, message: "Please fill in the date, category, item and a positive amount." });
        continue;
      }
      const row = Number(it.row);
      const cur = await readLogRow_(row);
      if (!rowMatches_(cur, it.original)) {
        results.push({ row: row, ok: false, message: STALE_MSG });
        continue;
      }
      writes.push({ row: row, vals: [[
        u.date,
        String(u.category).trim(),
        String(u.expenseItem).trim(),
        String(u.description != null ? u.description : (u.remark || "")).trim(),
        String(u.method || "").trim(),
        Number(amount.toFixed(2))
      ]].map(toSheetRow_) });
      results.push({ row: row, ok: true, message: "Entry updated." });
    }
    for (const w of writes) {
      await sheetUpdate_(`'${SHEET_NAME}'!A${w.row}:F${w.row}`, w.vals, "USER_ENTERED");
    }
    return { ok: true, results: results, count: writes.length };
  }

  // Port of Code.gs deleteExpenses. Validates every row first (so a stale row is refused before
  // anything is deleted), then removes bottom-up in one batch so earlier row numbers don't shift
  // the rows still to be removed. Receipts for deleted rows are trashed after the deletes land.
  async function deleteExpenses_(payload) {
    const meta = await sheetMeta_();
    const sh = meta.sheets[SHEET_NAME];
    if (!sh) return { ok: false, message: "Expense Log not found." };

    const items = payload && Array.isArray(payload.items) ? payload.items : [];
    if (!items.length) return { ok: true, results: [], count: 0 };
    if (items.length > 100) return { ok: false, message: "Too many entries in one delete.", results: [], count: 0 };

    const results = [];
    const toDelete = []; // { row, receipt }
    for (const it of items) {
      const row = Number(it && it.row);
      const cur = await readLogRow_(row);
      if (!rowMatches_(cur, it && it.original)) {
        results.push({ row: row, ok: false, message: STALE_MSG });
        continue;
      }
      toDelete.push({ row: row, receipt: String(cur[9] || "").trim() });
      results.push({ row: row, ok: true, message: "Entry deleted." });
    }
    toDelete.sort((a, b) => b.row - a.row);
    if (toDelete.length) {
      await sheetsBatchUpdate_(toDelete.map(d => ({
        deleteDimension: { range: { sheetId: sh.sheetId, dimension: "ROWS", startIndex: d.row - 1, endIndex: d.row } }
      })));
    }
    for (const d of toDelete) if (d.receipt) await driveTrashReceipt_(d.receipt);
    return { ok: true, results: results, count: toDelete.length };
  }

  // --- One-time upgrades (port of Code.gs runUpgrades_, migrateDescription_, upgradeSettingsTransfer_) ---

  // Port of Code.gs migrateDescription_: old layout (D = Payee / Merchant, G = Remark) -> new layout
  // (D = Description, G = Old Payee). Idempotent: skips once D1 says "Description".
  async function migrateDescription_() {
    const meta = await sheetMeta_();
    const sh = meta.sheets[SHEET_NAME];
    if (!sh) return;
    if ((sh.columnCount || 26) < 9) {
      const add = 9 - (sh.columnCount || 26);
      await sheetsBatchUpdate_([{ appendDimension: { sheetId: sh.sheetId, dimension: "COLUMNS", length: add } }]);
      sh.columnCount = 9;
    }
    const all = await readGrid_(SHEET_NAME, 9);
    if (!all.length) return;
    if (String(all[0][3] || "").trim() === "Description") return;
    if (all.length >= 2) {
      const dVals = [], gVals = [];
      for (let i = 1; i < all.length; i++) {
        dVals.push([txt_(all[i][3] != null ? all[i][3] : "")]);
        gVals.push([txt_(all[i][6] != null ? all[i][6] : "")]);
      }
      await sheetUpdate_(`'${SHEET_NAME}'!D2:D${all.length}`, gVals, "RAW"); // old Remark -> Description
      await sheetUpdate_(`'${SHEET_NAME}'!G2:G${all.length}`, dVals, "RAW"); // old Payee  -> kept in G
    }
    await sheetUpdate_(`'${SHEET_NAME}'!D1`, [["Description"]], "RAW");
    await sheetUpdate_(`'${SHEET_NAME}'!G1`, [["Old Payee"]], "RAW");
  }

  // Port of Code.gs upgradeSettingsTransfer_: adds a starter Transfer item if none exists.
  async function upgradeSettingsTransfer_() {
    await ensureSettings_();
    const vals = padGrid_(await readGrid_(SETTINGS_SHEET, 3), 3);
    while (vals.length < 5) vals.push(padRow_([], 3));
    let lastItemRow = 4, hasTransfer = false;
    for (let i = 4; i < vals.length; i++) {
      const r = vals[i];
      if (r[2]) lastItemRow = i + 1;
      if (String(r[0]).trim() === "Transfer") hasTransfer = true;
    }
    if (!hasTransfer) {
      await sheetUpdate_(`'${SETTINGS_SHEET}'!A${lastItemRow + 1}:E${lastItemRow + 1}`,
        [["Transfer", "Transfers", "Top-up / Move Money", 0, ""]], "USER_ENTERED");
    }
  }

  // Port of Code.gs upgradeSettingsIncome_: adds starter Income items if there is no Income-type item.
  async function upgradeSettingsIncome_() {
    await ensureSettings_();
    const vals = padGrid_(await readGrid_(SETTINGS_SHEET, 3), 3);
    while (vals.length < 5) vals.push(padRow_([], 3));
    let lastItemRow = 4, hasIncome = false;
    for (let i = 4; i < vals.length; i++) {
      const r = vals[i];
      if (r[2]) lastItemRow = i + 1;
      if (String(r[0]).trim() === "Income") hasIncome = true;
    }
    if (!hasIncome) {
      await sheetUpdate_(`'${SETTINGS_SHEET}'!A${lastItemRow + 1}:E${lastItemRow + 2}`,
        [["Income", "Income", "Salary", 0, ""], ["Income", "Income", "Other Income", 0, ""]], "USER_ENTERED");
    }
  }

  // Schema v4: makes sure Expense Log has the Receipt File ID header in column J.
  async function ensureReceiptColumn_() {
    const meta = await sheetMeta_();
    const sh = meta.sheets[SHEET_NAME];
    if (!sh) return;
    if ((sh.columnCount || 26) < 10) {
      const add = 10 - (sh.columnCount || 26);
      await sheetsBatchUpdate_([{ appendDimension: { sheetId: sh.sheetId, dimension: "COLUMNS", length: add } }]);
      sh.columnCount = 10;
    }
    const all = await readGrid_(SHEET_NAME, 10);
    if (!all.length) return;
    if (!String(all[0][9] || "").trim()) await sheetUpdate_(`'${SHEET_NAME}'!J1`, [["Receipt File ID"]], "RAW");
  }


  // ======================= Planner: Lists & List Items (port of Code.gs) =======================
  function plannerBool_(v) {
    return v === true || /^(y|yes|true|1)$/i.test(String(v == null ? "" : v).trim());
  }
  function plannerDate_(v) {
    if (v == null || v === "") return "";
    const d = cellDate_(v);
    return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : String(v).slice(0, 10);
  }
  async function ensurePlannerTabs_() {
    const meta = await sheetMeta_();
    const ensure = async (title, headers, cols, endCol) => {
      const existing = meta.sheets[title];
      if (existing) {
        // Older tabs predate appended columns (Color / Priority): widen the grid and label any
        // blank header cells so reads/writes of the full header width keep working.
        if ((existing.columnCount || 0) < cols) {
          const add = cols - (existing.columnCount || 0);
          await sheetsBatchUpdate_([{ appendDimension: { sheetId: existing.sheetId, dimension: "COLUMNS", length: add } }]);
          existing.columnCount = cols;
        }
        const hdr = (await readGrid_(title, cols))[0] || [];
        for (let c = 0; c < cols; c++) {
          if (!String(hdr[c] == null ? "" : hdr[c]).trim()) {
            await sheetUpdate_(`'${title}'!${colLetter_(c + 1)}1`, [[headers[c]]], "RAW");
          }
        }
        return;
      }
      const res = await sheetsBatchUpdate_([{ addSheet: { properties: { title: title, gridProperties: { columnCount: cols, frozenRowCount: 1 } } } }]);
      const p = res && res.replies && res.replies[0] && res.replies[0].addSheet && res.replies[0].addSheet.properties;
      meta.sheets[title] = { sheetId: p ? p.sheetId : 0, columnCount: cols, rowCount: 1000 };
      await sheetUpdate_(`'${title}'!A1:${endCol}1`, [headers], "RAW");
    };
    await ensure(LISTS_SHEET, LIST_HEADERS, 14, "N");
    await ensure(LIST_ITEMS_SHEET, LIST_ITEM_HEADERS, 18, "R");
    return meta;
  }
  async function readPlannerRows_() {
    await ensurePlannerTabs_();
    const lv = await readGrid_(LISTS_SHEET, 14);
    const iv = await readGrid_(LIST_ITEMS_SHEET, 18);
    const lists = [];
    const byId = {};
    for (let i = 1; i < lv.length; i++) {
      const r = lv[i];
      const id = String(r[0] || "").trim();
      if (!id) continue;
      const list = {
        id: id, title: String(r[1] || "").trim(), kind: String(r[2] || "shopping").trim() || "shopping",
        start: plannerDate_(r[3]), end: plannerDate_(r[4]), icon: String(r[5] || ""),
        isTemplate: plannerBool_(r[6]), archived: plannerBool_(r[7]), notes: String(r[8] || ""),
        createdAt: String(r[9] || ""), updatedAt: String(r[10] || ""), revision: Number(r[11]) || 0,
        color: String(r[12] || ""),
        budget: (r[13] === "" || r[13] == null) ? null : (Number(r[13]) || 0),
        items: []
      };
      lists.push(list);
      byId[id] = list;
    }
    for (let i = 1; i < iv.length; i++) {
      const r = iv[i];
      const listId = String(r[0] || "").trim();
      const id = String(r[1] || "").trim();
      if (!listId || !id || !byId[listId]) continue;
      const amount = r[5] === "" || r[5] == null ? null : (Number(r[5]) || 0);
      const logged = plannerBool_(r[11]);
      const rawTrack = r[16];
      byId[listId].items.push({
        id: id, listId: listId, pos: Number(r[2]) || 0, name: String(r[3] || ""), checked: plannerBool_(r[4]),
        amount: amount,
        category: String(r[6] || ""), method: String(r[7] || ""), paidDate: plannerDate_(r[8]),
        section: String(r[9] || ""), note: String(r[10] || ""), logged: logged,
        linkedEntryId: String(r[12] || ""), loggedAt: String(r[13] || ""), updatedAt: String(r[14] || ""),
        priority: String(r[15] || ""),
        time: String(r[17] || ""),
        // Legacy rows (blank Tracked cell) infer tracking from the old rules: priced or logged = tracked.
        tracked: (rawTrack === "" || rawTrack == null) ? (logged || Number(amount) > 0) : plannerBool_(rawTrack)
      });
    }
    lists.forEach(l => l.items.sort((a, b) => a.pos - b.pos || a.id.localeCompare(b.id)));
    return { lists: lists };
  }
  async function writePlannerTabs_(listsJson) {
    const meta = await ensurePlannerTabs_();
    const lRows = [];
    const iRows = [];
    listsJson.forEach(l => {
      lRows.push([l.id || "", l.title || "", l.kind || "shopping", l.start || "", l.end || "", l.icon || "",
        l.isTemplate ? "Y" : "N", l.archived ? "Y" : "N", l.notes || "", l.createdAt || "", l.updatedAt || "", Number(l.revision) || 0,
        l.color || "", l.budget === null || l.budget === undefined || l.budget === "" ? "" : Number(l.budget) || 0]);
      (l.items || []).forEach((it, idx) => {
        iRows.push([l.id || "", it.id || "", Number(it.pos != null ? it.pos : idx) || 0, it.name || "",
          it.checked ? "Y" : "N", it.amount === null || it.amount === undefined || it.amount === "" ? "" : Number(it.amount) || 0,
          it.category || "", it.method || "", it.paidDate || "", it.section || "", it.note || "",
          it.logged ? "Y" : "N", it.linkedEntryId || "", it.loggedAt || "", it.updatedAt || "", it.priority || "",
          it.tracked === undefined ? ((it.logged || Number(it.amount) > 0) ? "Y" : "N") : (it.tracked ? "Y" : "N"), it.time || ""]);
      });
    });
    const id = currentSheetId();
    const writeTab = async (title, headers, rows, endCol) => {
      await googleRequest(`${SHEETS_API}/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent("'" + title + "'!A:" + endCol)}:clear`, { method: "POST", body: "{}" });
      const values = [headers].concat(rows);
      await sheetUpdate_(`'${title}'!A1:${endCol}${values.length}`, values, "RAW");
    };
    await writeTab(LISTS_SHEET, LIST_HEADERS, lRows, "N");
    await writeTab(LIST_ITEMS_SHEET, LIST_ITEM_HEADERS, iRows, "R");
  }
  async function getLists_() {
    return { ok: true, lists: (await readPlannerRows_()).lists };
  }
  async function saveList_(a) {
    const incoming = a && a.list;
    if (!incoming || !incoming.id) return { ok: false, message: "Missing list." };
    if (!String(incoming.title || "").trim()) return { ok: false, message: "Give the list a title." };
    const all = (await readPlannerRows_()).lists;
    const idx = all.findIndex(l => l.id === incoming.id);
    const now = new Date().toISOString();
    const keep = idx >= 0 ? all[idx] : null;
    const items = (Array.isArray(incoming.items) ? incoming.items : []).map((it, i) => ({
      id: it.id || ("i_" + i + "_" + Date.now()), listId: incoming.id, pos: i, name: String(it.name || "").trim() || "Item",
      checked: !!it.checked, amount: it.amount === "" || it.amount == null ? null : (Number(it.amount) || 0),
      category: String(it.category || ""), method: String(it.method || ""), paidDate: String(it.paidDate || ""),
      section: String(it.section || ""), note: String(it.note || ""), logged: !!it.logged,
      linkedEntryId: String(it.linkedEntryId || ""), loggedAt: String(it.loggedAt || ""), updatedAt: String(it.updatedAt || now),
      priority: String(it.priority || ""), time: String(it.time || "").slice(0, 24),
      tracked: (it.tracked === undefined || it.tracked === null) ? (!!it.logged || Number(it.amount) > 0) : !!it.tracked
    }));
    const saved = {
      id: incoming.id, title: String(incoming.title).trim(), kind: String(incoming.kind || "shopping"),
      start: String(incoming.start || ""), end: String(incoming.end || ""), icon: String(incoming.icon || ""),
      isTemplate: !!incoming.isTemplate, archived: !!incoming.archived, notes: String(incoming.notes || ""),
      createdAt: keep ? keep.createdAt : (incoming.createdAt || now),
      updatedAt: now, revision: (keep ? keep.revision : 0) + 1, color: String(incoming.color || ""),
      budget: incoming.budget === "" || incoming.budget == null ? null : (Number(incoming.budget) || 0), items: items
    };
    if (idx >= 0) all[idx] = saved; else all.push(saved);
    await writePlannerTabs_(all);
    return { ok: true, list: saved };
  }
  async function deleteList_(a) {
    const id = a && a.listId;
    if (!id) return { ok: false, message: "Missing list." };
    const all = (await readPlannerRows_()).lists.filter(l => l.id !== id);
    await writePlannerTabs_(all);
    return { ok: true };
  }

  // Port of Code.gs runUpgrades_
  async function runUpgrades_() {
    await migrateDescription_();
    await ensureReceiptColumn_();
    await upgradeSettingsTransfer_();
    await upgradeSettingsIncome_();
    const done = load(K.gschema, {});
    const id = currentSheetId();
    if (id) { done[id] = SCHEMA_VERSION; save(K.gschema, done); }
  }

  // Port of the schema check in Code.gs doPost. Code.gs kept the flag in Script Properties; here it
  // is localStorage (per device), and every upgrade is idempotent so a cleared flag is harmless.
  async function googleEnsureUpgrades_() {
    const id = currentSheetId();
    if (!id) return;
    const done = load(K.gschema, {});
    if (done[id] === SCHEMA_VERSION) return;
    await runUpgrades_();
  }

