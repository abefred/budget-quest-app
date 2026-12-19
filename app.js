"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
(function () {
  const APP_VERSION = "1.28.0";
  // Public OAuth Client ID for Google mode (safe to ship in client-side code — there is NO client secret).
  // Read from config.js (gitignored, see config.example.js) so the real client id is not in the repo;
  // falls back to the placeholder, which keeps Google mode disabled with a friendly message.
  // Steps are in README.md ("Google mode — Sign in with Google"). Authorise your static host URL as a
  // JavaScript origin. Required APIs: Google Sheets API and Google Drive API.
  const GOOGLE_CLIENT_ID = String((window.BQ_CONFIG && window.BQ_CONFIG.googleClientId) || "YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com").trim();
  const GOOGLE_SCOPE = "https://www.googleapis.com/auth/drive.file"; // only files this app created — never the broad drive/spreadsheets scopes
  const K = { cfg: "bq.cfg", queue: "bq.queue", opts: "bq.opts", game: "bq.game", dash: "bq.dash", last: "bq.last", boot: "bq.boot", catCount: "bq.catCount", tab: "bq.tab", view: "bq.view", gschema: "bq.gschema", season: "bq.season", seasonX: "bq.seasonX", hints: "bq.hints", privacy: "bq.private", ocrUsed: "bq.ocrUsed", order: "bq.order" };
  const FRESH_MS = 3 * 60 * 1000; // skip background refresh if data is newer than this
  const TABS = ["log", "dashboard", "game", "search", "settings", "items"]; // "search"/"settings" are overlays from the top bar; "items" is the Bills & items editor
  const MAIN_TABS = ["log", "dashboard", "game"]; // only these are remembered across a reload; overlays always leave you on the tab underneath

  // ======================= helpers =======================
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const rm = n => "RM " + Number(n || 0).toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // Payment methods are free text, so pick a generic icon from keywords in the method name.
  function methodIcon(name) {
    const s = String(name || "").toLowerCase();
    if (/cash|tunai/.test(s)) return "💵";
    if (/card|credit|debit|visa|mastercard|amex/.test(s)) return "💳";
    if (/bank|online|fpx|transfer|duitnow|giro/.test(s)) return "🏦";
    if (/wallet|e-?wallet|tng|touch\s*'?n\s*go|grab|shopeepay|boost|paypal|alipay|wechat|apple\s*pay|google\s*pay/.test(s)) return "👛";
    return "🏷️";
  }
  // Display-only shortening for card methods: "Credit Card 0727" -> "•• 0727", and
  // "Credit Card 6644 / 2815" -> "•• 6644 / 2815", so two cards don't both read as "Credit Card".
  // Anything else (including a plain "Credit Card" or a card with a bank name) is shown as typed.
  function methodLabel(name) {
    const s = String(name || "").trim();
    const m = s.match(/^(?:credit|debit)\s*card[\s\-–—:]*([\d*•xX/ .–—-]+)$/i);
    if (!m) return s;
    const tail = m[1].replace(/^[\s\-–—:*•xX]+/, "").trim();
    if (!/\d/.test(tail)) return s;
    return "•• " + tail.replace(/\s*\/\s*/g, " / ");
  }

  function load(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }
  function save(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* storage full or blocked */ }
  }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }
  function toISO(d) {
    const z = d.getTimezoneOffset() * 60000;
    return new Date(d - z).toISOString().slice(0, 10);
  }
  const todayISO = () => toISO(new Date());
  const timeLabel = ts => new Date(ts).toLocaleString("en-MY", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

  // ======================= state =======================
  let cfg = load(K.cfg, null);
  let opts = load(K.opts, null);
  let game = load(K.game, null);
  let queue = load(K.queue, []);
  let lastUsed = load(K.last, {});
  let catCount = load(K.catCount, {}); // logged entries per category, for the 3-tile grid
  // Custom drag order for the Log pickers (per device): { cats: [...], items: { category: [...] }, methods: [...] }.
  let orderData = normalizeOrder_(load(K.order, {}));
  let reorderState = null;       // in-progress long-press / drag reorder
  let suppressClickUntil = 0;    // swallows the click that follows a drag drop
  let privacy = load(K.privacy, true) !== false; // hide income/cash-flow summaries by default; remembered when toggled
  const rmv = n => (privacy ? "RM ••••" : rm(n));
  let pageIdx = 0;        // which entry card is showing in the Log pager
  let sheetCard = null;   // the card that opened the "More" category sheet
  let netFail = false;
  let tab = "log";
  let flushing = false;
  let lastRefresh = Number(load(K.boot, 0)) || 0;
  let installEvent = null;
  let inflight = 0;      // API requests currently running (drives the Syncing pill + load bar)
  let prevTab = "log";   // where the search back arrow returns to
  let saveLock = false;  // brief lock after Save so a double tap can't save twice

  const offline = () => !navigator.onLine || netFail;

  // ======================= API =======================
  class ApiError extends Error {
    constructor(msg, code, status) { super(msg); this.code = code; this.status = status; }
  }

  // Two interchangeable backends behind one interface:
  //   - Apps Script mode (cfg.mode is "apps" or missing, which covers existing saved configs)
  //   - Google mode (cfg.mode === "google": OAuth token + Sheets/Drive REST from the browser)
  // Both implement the same action names and return the same response shapes as Code.gs API_ACTIONS.
  const currentMode = () => (cfg && cfg.mode === "google" ? "google" : "apps");

  async function api(action, args, timeoutMs) {
    if (!cfg) throw new ApiError("Not connected", "no_cfg");
    inflight++;
    renderPill();
    try {
      if (currentMode() === "google") return await googleBackend.call(action, args, timeoutMs);
      return await appsScriptCall(action, args, timeoutMs);
    } finally {
      inflight--;
      renderPill();
    }
  }

  // The original Apps Script transport, moved behind the backend interface (unchanged behaviour).
  async function appsScriptCall(action, args, timeoutMs) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs || 25000);
    let res;
    try {
      // text/plain keeps this a "simple" request, so the browser doesn't send a CORS preflight
      // (Apps Script can't answer one).
      res = await fetch(cfg.url, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ key: cfg.key, action: action, args: args || {} }),
        signal: ctrl.signal,
        redirect: "follow"
      });
    } catch (e) {
      netFail = true;
      renderPill();
      throw new ApiError(e.name === "AbortError" ? "Timed out" : "Network error", "network");
    } finally {
      clearTimeout(timer);
    }
    let json;
    try { json = await res.json(); } catch (e) {
      throw new ApiError("The server sent something unexpected. Is the URL the Web app URL ending in /exec?", "bad_response");
    }
    netFail = false;
    renderPill();
    if (!json.ok) throw new ApiError(json.error || "Request failed", json.code || "server");
    return json.data;
  }

  function friendlyError(e) {
    if (e.code === "unauthorized") return "That API key doesn't match. Copy it again from the Apps Script log (run setupApiKey).";
    if (e.code === "network") return currentMode() === "google"
      ? "Couldn't reach Google. Check you're online and try again."
      : "Couldn't reach the API. Check the URL ends in /exec, the deployment access is set to Anyone, and you're online.";
    if (e.code === "reauth") return "Your Google sign-in expired. Tap \"Sign in again\" to continue. Anything waiting to sync is kept.";
    if (e.code === "permission") return "Google refused access. Check the Sheet still exists in your Drive and try signing in again.";
    if (e.code === "quota") return "Google's quota limit was reached. Wait a minute and try again.";
    if (e.code === "not_found") return "Your Budget Quest spreadsheet was deleted or can't be accessed. Sign out and sign in again to find or create it.";
    return e.message || "Something went wrong.";
  }

  // Returns true if the error was an auth problem and the UI is now asking for a reconnect.
  function handleAuth(e) {
    if (e && e.code === "reauth") {
      showReauth();
      return true;
    }
    if (e && (e.code === "unauthorized" || e.code === "no_key")) {
      showSetup("Your API key was rejected. Enter the current key to continue. Anything waiting to sync is kept.");
      return true;
    }
    return false;
  }

  // Google mode banner: shown when the saved token expired (or is missing after the browser closed).
  // The sign-in popup is only opened from the "Sign in again" button (a real user gesture).
  function showReauth() {
    if (currentMode() !== "google") return;
    const bar = $("reauthBar");
    if (bar) bar.hidden = false;
    try { renderHints_(); } catch (e) {}
  }
  function hideReauth() {
    const bar = $("reauthBar");
    if (bar) bar.hidden = true;
    try { renderHints_(); } catch (e) {}
  }
  function clearDashCache() {
    try { localStorage.removeItem(K.dash); } catch (e) {}
    justSaved = [];
    dash.rows = [];
    dash.ts = 0;
    dash.loaded = false;
    dash.stale = false;
  }
  // Sign out / disconnect: forget everything cached from this account on this device so it can never
  // show (or prefill) for a different account signed in on the same browser. The offline queue is
  // kept on purpose (see signOutGoogle) because those entries have not reached any Sheet yet.
  function clearAccountCache_() {
    cfg = null; opts = null; game = null; metaCache = null;
    lastUsed = {}; catCount = {}; orderData = normalizeOrder_({});
    [K.cfg, K.opts, K.game, K.last, K.catCount, K.gschema, K.hints, K.order].forEach(k => { try { localStorage.removeItem(k); } catch (e) {} });
    clearDashCache();
  }

  // ---- Log picker custom order (drag to rearrange; saved per device in bq.order) ----
  function normalizeOrder_(o) {
    const src = o && typeof o === "object" ? o : {};
    const clean = a => {
      const out = [];
      (Array.isArray(a) ? a : []).forEach(x => { if (typeof x === "string" && x && out.indexOf(x) === -1) out.push(x); });
      return out;
    };
    const items = {};
    if (src.items && typeof src.items === "object") {
      Object.keys(src.items).forEach(k => { const list = clean(src.items[k]); if (list.length) items[k] = list; });
    }
    return { cats: clean(src.cats), items: items, methods: clean(src.methods) };
  }
  // Stable sort: names present in the saved order come first in that order, new ones keep their Settings order after.
  function sortByOrder_(list, ord) {
    const order = Array.isArray(ord) ? ord : [];
    if (!order.length) return list.slice();
    const pos = {};
    order.forEach((x, i) => { if (pos[x] == null) pos[x] = i; });
    return list.map((x, i) => ({ x: x, i: i })).sort((a, b) => {
      const pa = pos[a.x], pb = pos[b.x];
      if (pa != null && pb != null) return pa - pb;
      if (pa != null) return -1;
      if (pb != null) return 1;
      return a.i - b.i;
    }).map(o => o.x);
  }
  function hasCatOrder_() {
    if (!opts || !Array.isArray(opts.categories) || !orderData.cats.length) return false;
    const names = opts.categories.map(c => c.name);
    return orderData.cats.some(n => names.indexOf(n) !== -1);
  }
  function orderedCategories_() {
    if (!opts || !opts.categories) return [];
    const byName = {};
    opts.categories.forEach(c => { byName[c.name] = c; });
    return sortByOrder_(opts.categories.map(c => c.name), orderData.cats).map(n => byName[n]).filter(Boolean);
  }
  function orderedItems_(cat) {
    if (!cat) return [];
    return sortByOrder_((cat.items || []).slice(), orderData.items[cat.name] || []);
  }
  function orderedMethods_() {
    if (!opts || !Array.isArray(opts.methods)) return [];
    return sortByOrder_(opts.methods.slice(), orderData.methods);
  }

  // ======================= Google mode: Code.gs logic ported to the browser =======================
  // Google mode creates a spreadsheet in the user's own Drive and reads/writes it directly through
  // the Google Sheets API (v4) and Drive API (v3). Everything in this section is a faithful
  // JavaScript port of the Apps Script server in Code.gs: each function names the Code.gs function
  // it comes from, and the response shapes are identical, so the UI cannot tell the backends apart.

  // --- Layout + game constants (same values as Code.gs) ---
  const SHEET_NAME = "Expense Log";
  const SETTINGS_SHEET = "Settings";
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
    { id: "responsible", icon: "🗓️", name: "Responsible Adult", desc: "Log every monthly bill in one month" }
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
    "Types: Fixed + Variable = monthly bills (Bills Cleared), Periodic = paid now and then, Everyday = daily spending, Transfer = moving your own money (not counted as spending), Income = money you receive (not spending, shown in Cash flow).";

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
        text: "Checklist isn't set up yet—add your recurring bills so you know what's still pending."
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
        ? dueSoon.length + " bill" + (one ? "" : "s") + " past due (" + names + "). Paid already? Log " + (one ? "it" : "them") + " so the nagging stops."
        : dueSoon.length + " bill" + (one ? "" : "s") + " due soon (" + names + "). Paid? Log " + (one ? "it" : "them") + " before it turns into a nag.";
      hints.push({
        id: "due_window", severity: 4, state: thisMonth + "|" + dueSoon.map(i => i.item).sort().join("|"), text: text
      });
    }

    // Celebration hints (low priority; they only appear when nothing needs fixing).
    if (billItems.length && billItems.every(i => i.status === "paid" || i.status === "late")) {
      const clean = billItems.every(i => i.status === "paid");
      hints.push({
        id: clean ? "bills_clean_sweep" : "bills_done", severity: 5, state: thisMonth,
        text: clean ? "Every bill beat its due date this month. The only thing running late now is the kettle."
                    : "All " + billItems.length + " bills are filed for the month. The drawer of final notices stays shut."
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

    // Data quality: blank descriptions in the last 7 days, and items no longer in Settings this month.
    const weekStart = shiftDayStr_(todayStr, -6);
    const noDesc = rows.filter(r => r.date >= weekStart && r.date <= todayStr && !String(r.description || "").trim());
    if (noDesc.length) {
      const n = noDesc.length;
      hints.push({
        id: "desc_blank", severity: 4, state: String(n),
        text: n + (n === 1 ? " entry this week has" : " entries this week have") + " no description—worth tagging before month-end."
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
    const badges = BADGES.map(b => ({
      id: b.id, icon: b.icon, name: b.name, desc: b.desc, earned: !!earnedIds[b.id]
    }));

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

  // ======================= Google mode: OAuth + REST transport =======================
  // OAuth uses Google Identity Services with the token model and the drive.file scope ONLY
  // (https://www.googleapis.com/auth/drive.file). That scope lets the app read and write only the
  // spreadsheet this app created; it cannot see any other file in the user's Drive. The access
  // token is kept in memory and in sessionStorage for this tab ONLY (never localStorage, never
  // logged) so a reload / pull-to-refresh keeps you signed in; it is cleared when the tab closes
  // or you sign out. It expires after ~1 hour and the browser token model has no refresh token, so:
  //   - while the token is valid, requests just use it (including right after a page refresh)
  //   - once it has expired, API calls fail with code "reauth" and the UI shows a "Sign in again"
  //     button; a tap (user gesture) opens the interactive popup. A quiet prompt: "none" refresh is
  //     only attempted while the user is actively tapping (and the token is close to expiry), never
  //     on page load or background sync — unattended token requests make mobile browsers show a
  //     "Pop-up blocked" prompt. Offline-queue entries stay in bq.queue and flush automatically
  //     after re-auth.
  const GTOKEN_KEY = "bq.gtoken";
  const gAuth = {
    token: null,        // { accessToken, expiresAt }
    client: null,
    pending: null,
    resolvePending: null,
    init() {
      try {
        const t = JSON.parse(sessionStorage.getItem(GTOKEN_KEY) || "null");
        if (t && t.accessToken && Date.now() < t.expiresAt - 30000) this.token = t;
        else sessionStorage.removeItem(GTOKEN_KEY);
      } catch (e) { this.token = null; }
    },
    persist() {
      try {
        if (this.token) sessionStorage.setItem(GTOKEN_KEY, JSON.stringify(this.token));
        else sessionStorage.removeItem(GTOKEN_KEY);
      } catch (e) { /* storage full or blocked */ }
    },
    clear() { this.token = null; this.persist(); },
    cancelPending() {
      const r = this.resolvePending;
      this.resolvePending = null;
      this.pending = null;
      if (r) r({ error: "cancelled" });
    },
    valid() { return !!(this.token && Date.now() < this.token.expiresAt - 30000); },
    loadScript() {
      if (document.getElementById("gisScript") || (window.google && window.google.accounts)) return;
      const sc = document.createElement("script");
      sc.id = "gisScript"; sc.src = "https://accounts.google.com/gsi/client"; sc.async = true; sc.defer = true;
      document.head.appendChild(sc);
    },
    ensureClient() {
      this.loadScript(); // loaded only when Google mode needs it, never for Apps Script users
      return new Promise((resolve, reject) => {
        const start = Date.now();
        const check = () => {
          const oauth2 = window.google && window.google.accounts && window.google.accounts.oauth2;
          if (oauth2 && oauth2.initTokenClient) {
            if (!this.client) {
              this.client = oauth2.initTokenClient({
                client_id: GOOGLE_CLIENT_ID,
                scope: GOOGLE_SCOPE,
                callback: resp => this._onResponse(resp),
                error_callback: err => this._onResponse({ error: (err && (err.type || err.message)) || "auth_error" })
              });
            }
            resolve(this.client);
          } else if (Date.now() - start > 12000) {
            reject(new ApiError("Google sign-in couldn't load. Check your connection and reload the page.", "network"));
          } else {
            setTimeout(check, 100);
          }
        };
        check();
      });
    },
    _onResponse(resp) {
      const r = this.resolvePending;
      this.resolvePending = null;
      if (r) r(resp || { error: "auth_error" });
    },
    // Interactive sign-in only (select_account), called from a click handler so the popup is allowed.
    request(prompt) {
      if (this.pending) return this.pending;
      if (this.resolvePending) this.cancelPending(); // a quiet refresh in flight must not steal this callback
      const ask = client => new Promise(resolve => {
        // An unanswered popup must not hang the app: give up after 3 minutes.
        const done = r => { clearTimeout(timer); resolve(r); };
        const timer = setTimeout(() => { if (this.resolvePending === done) { this.resolvePending = null; resolve({ error: "timeout" }); } }, 180000);
        this.resolvePending = done;
        try { client.requestAccessToken({ prompt: prompt || "select_account" }); }
        catch (e) { clearTimeout(timer); this.resolvePending = null; resolve({ error: "auth_error" }); }
      });
      // If the client was preloaded, call requestAccessToken synchronously inside the tap's user gesture.
      const respP = this.client ? ask(this.client) : this.ensureClient().then(ask);
      const p = respP.then(resp => {
        if (resp && resp.access_token) {
          const secs = Number(resp.expires_in) || 3600;
          this.token = { accessToken: resp.access_token, expiresAt: Date.now() + secs * 1000 };
          this.persist();
          return this.token;
        }
        this.clear();
        const err = (resp && resp.error) || "auth_error";
        throw new ApiError("Google sign-in was cancelled or failed.", "reauth", err);
      });
      this.pending = p;
      const clear = () => { if (this.pending === p) this.pending = null; };
      p.then(clear, clear);
      return p;
    },
    // Returns a usable token from memory/sessionStorage. Throws code "reauth" when it has expired
    // so the UI asks for a tap on "Sign in again" (never opens a popup outside a user gesture).
    async getToken() {
      if (this.valid()) {
        // Opportunistically renew close to expiry while the user is tapping, so active sessions rarely
        // hit the banner. Fire-and-forget: keep using the current valid token if the quiet refresh fails.
        if (this.token.expiresAt - Date.now() < 10 * 60 * 1000) this.silentRefresh();
        return this.token.accessToken;
      }
      // Try one quiet refresh only from inside a tap; never prompt outside a user gesture.
      if (await this.silentRefresh()) return this.token.accessToken;
      this.clear();
      throw new ApiError("Google sign-in expired.", "reauth");
    },
    silentRefresh() {
      const ua = navigator.userActivation;
      if (!ua || !ua.isActive || !this.client) return Promise.resolve(false); // tap-only; the client is preloaded in Google mode
      if (this.silentTried && Date.now() - this.silentTried < 60000) return Promise.resolve(false); // at most once a minute
      this.silentTried = Date.now();
      return new Promise(resolve => {
        let settled = false;
        const finish = ok => {
          if (settled) return;
          settled = true; clearTimeout(timer);
          if (this.resolvePending === onResp) this.resolvePending = null;
          resolve(ok);
        };
        const onResp = resp => {
          if (resp && resp.access_token) {
            this.token = { accessToken: resp.access_token, expiresAt: Date.now() + (Number(resp.expires_in) || 3600) * 1000 };
            this.persist();
            finish(true);
          } else finish(false);
        };
        const timer = setTimeout(() => finish(false), 5000);
        this.resolvePending = onResp;
        try { this.client.requestAccessToken({ prompt: "none" }); } catch (e) { finish(false); }
      });
    },
    // Interactive sign-in: only called from click handlers.
    async signIn() {
      this.clear();
      const t = await this.request("select_account");
      return t.accessToken;
    }
  };
  gAuth.init();

  const SHEETS_API = "https://sheets.googleapis.com/v4";
  const DRIVE_API = "https://www.googleapis.com/drive/v3";
  let gTimeoutMs = 25000;
  let gRetry5xx = true; // set per action in googleBackend.call: false for writes
  const sleep_ = ms => new Promise(r => setTimeout(r, ms));

  // Every Google REST call goes through here.
  //  401       -> forget the token and retry once (only helps if a fresh token was saved); still 401 -> "reauth"
  //  403       -> "quota" (rate limit) or "permission"
  //  404       -> "not_found" (sheet deleted / inaccessible)
  //  429       -> always retried with exponential backoff (the request was rejected, not applied)
  //  5xx       -> retried with backoff for reads only. A 5xx on a write (append/update/delete) is
  //               ambiguous: Google may have applied it before the connection dropped, so the
  //               request is NOT resent automatically. The entry stays in the offline queue (`bq.queue`)
  //               until the API confirms it; the next flush re-reads the Sheet and the entry id check
  //               in appendExpensesImpl_ / the row check in update/delete settle it safely.
  //  network   -> "network" (offline queue keeps entries until the API confirms them)
  async function googleRequest(url, options, o) {
    o = o || {};
    const maxRetries = o.retries == null ? 2 : o.retries;
    const retry5xx = o.retry5xx == null ? gRetry5xx : o.retry5xx;
    let authRetried = false, attempt = 0;
    while (true) {
      if (!navigator.onLine) throw new ApiError("You're offline.", "network");
      const token = await gAuth.getToken();
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), o.timeoutMs || gTimeoutMs);
      let res;
      try {
        const opts = Object.assign({}, options || {});
        opts.headers = Object.assign(
          { Authorization: "Bearer " + token },
          opts.body ? { "Content-Type": "application/json" } : {},
          (options && options.headers) || {}
        );
        opts.signal = ctrl.signal;
        res = await fetch(url, opts);
      } catch (e) {
        clearTimeout(timer);
        netFail = true;
        renderPill();
        throw new ApiError(e && e.name === "AbortError" ? "Timed out" : "Network error", "network");
      }
      clearTimeout(timer);
      if (res.status === 401) {
        gAuth.clear();
        if (!authRetried) { authRetried = true; continue; }
        throw new ApiError("Google sign-in expired.", "reauth", 401);
      }
      if ((res.status === 429 || (res.status >= 500 && retry5xx)) && attempt < maxRetries) {
        attempt++;
        await sleep_(400 * Math.pow(2, attempt - 1));
        continue;
      }
      const text = await res.text().catch(() => "");
      let body = null;
      if (text) { try { body = JSON.parse(text); } catch (e) { body = null; } }
      if (!res.ok) {
        const err = (body && body.error) || {};
        const msg = err.message || "";
        const reason = (err.errors && err.errors[0] && err.errors[0].reason) || "";
        if (res.status === 403) {
          if (/rateLimitExceeded|userRateLimitExceeded|quotaExceeded|dailyLimitExceeded/i.test(reason) || /quota/i.test(msg)) {
            throw new ApiError("Google's quota limit was reached.", "quota", 403);
          }
          throw new ApiError("Google refused access.", "permission", 403);
        }
        if (res.status === 404) throw new ApiError("Sheet not found.", "not_found", 404);
        throw new ApiError(msg || ("Google API error (" + res.status + ")"), "server", res.status);
      }
      netFail = false;
      renderPill();
      return body;
    }
  }

  // --- Sheets / Drive helpers ---
  let metaCache = null;      // { id, tz, sheets: { title: { sheetId, columnCount } } }
  let openingSheetId = "";   // spreadsheet id while connecting (before cfg is saved)
  let pendingSheetTz = "";   // sheet time zone while connecting
  const currentSheetId = () => openingSheetId || (cfg && cfg.mode === "google" ? cfg.spreadsheetId : "");
  function sheetTz_() {
    if (openingSheetId && pendingSheetTz) return pendingSheetTz; // connecting to a different sheet than cfg
    if (cfg && cfg.mode === "google" && cfg.tz) return cfg.tz;
    return pendingSheetTz || "Asia/Kuala_Lumpur";
  }

  async function sheetMeta_(fresh) {
    const id = currentSheetId();
    if (!id) throw new ApiError("Not connected to a Sheet.", "no_cfg");
    if (!fresh && metaCache && metaCache.id === id) return metaCache;
    let data;
    try {
      data = await googleRequest(`${SHEETS_API}/spreadsheets/${encodeURIComponent(id)}?fields=properties.timeZone,sheets.properties`);
    } catch (e) {
      if (e.code === "not_found") metaCache = null;
      throw e;
    }
    const meta = { id: id, tz: (data && data.properties && data.properties.timeZone) || "Asia/Kuala_Lumpur", sheets: {} };
    ((data && data.sheets) || []).forEach(s => {
      const p = (s && s.properties) || {};
      if (!p.title) return;
      const gp = p.gridProperties || {};
      meta.sheets[p.title] = { sheetId: p.sheetId, columnCount: gp.columnCount || 26, rowCount: gp.rowCount || 1000 };
    });
    metaCache = meta;
    pendingSheetTz = meta.tz;
    if (cfg && cfg.mode === "google" && cfg.spreadsheetId === id && cfg.tz !== meta.tz) { cfg.tz = meta.tz; save(K.cfg, cfg); }
    return meta;
  }

  // All reads ask for UNFORMATTED_VALUE + SERIAL_NUMBER dates, the closest match to what Apps
  // Script's getValues() returns (numbers for numbers, serial numbers for date cells).
  async function readRange_(range) {
    const id = currentSheetId();
    const data = await googleRequest(`${SHEETS_API}/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent(range)}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`);
    return (data && data.values) || [];
  }

  // Reads a tab from row 1, padded to `cols` columns (empty cells as ""), like getValues().
  async function readGrid_(title, cols) {
    const meta = await sheetMeta_();
    const sh = meta.sheets[title];
    if (!sh) return [];
    const useCols = Math.min(cols, sh.columnCount || 26);
    const data = await readRange_(`'${title}'!A1:${colLetter_(useCols)}`);
    return padGrid_(data, cols);
  }

  async function sheetUpdate_(range, values, input) {
    const id = currentSheetId();
    return googleRequest(`${SHEETS_API}/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent(range)}?valueInputOption=${input || "USER_ENTERED"}`, {
      method: "PUT", body: JSON.stringify({ values: values })
    });
  }

  // Several ranges written in ONE Sheets API request (used by the Settings save).
  async function valuesBatchUpdate_(data, input) {
    const id = currentSheetId();
    return googleRequest(`${SHEETS_API}/spreadsheets/${encodeURIComponent(id)}/values:batchUpdate`, {
      method: "POST", body: JSON.stringify({ valueInputOption: input || "USER_ENTERED", data: data })
    });
  }

  // Appends with USER_ENTERED (the same types Code.gs writes: ISO date strings the Sheet parses as
  // dates, amounts as numbers, text as text) and INSERT_ROWS so the grid grows automatically.
  async function sheetsAppend_(range, values) {
    const id = currentSheetId();
    return googleRequest(`${SHEETS_API}/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, {
      method: "POST", body: JSON.stringify({ values: values })
    });
  }

  async function sheetsBatchUpdate_(requests) {
    const id = currentSheetId();
    return googleRequest(`${SHEETS_API}/spreadsheets/${encodeURIComponent(id)}:batchUpdate`, {
      method: "POST", body: JSON.stringify({ requests: requests })
    });
  }

  // Port of the lazy Expense Log creation inside Code.gs appendExpensesImpl_.
  async function ensureLogSheet_() {
    const meta = await sheetMeta_();
    if (meta.sheets[SHEET_NAME]) return meta.sheets[SHEET_NAME];
    const res = await sheetsBatchUpdate_([{ addSheet: { properties: { title: SHEET_NAME, gridProperties: { columnCount: 10 } } } }]);
    const p = res && res.replies && res.replies[0] && res.replies[0].addSheet && res.replies[0].addSheet.properties;
    const info = { sheetId: p ? p.sheetId : 0, columnCount: 10 };
    meta.sheets[SHEET_NAME] = info;
    await sheetUpdate_(`'${SHEET_NAME}'!A1:J1`, [LOG_HEADERS], "RAW");
    return info;
  }

  // --- Connect: find the existing spreadsheet or create it ---
  function detectTz_() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kuala_Lumpur"; } catch (e) { return "Asia/Kuala_Lumpur"; }
  }

  // Fallback lookup if the saved spreadsheet id is missing or no longer valid. With drive.file the
  // Drive list only shows files this app created/opened, so name + app property identifies our sheet.
  async function driveFindSheet_() {
    const queries = [
      "name = 'Budget Quest' and trashed = false and appProperties has { key='app' and value='budget-quest' }",
      "name = 'Budget Quest' and trashed = false"
    ];
    for (let i = 0; i < queries.length; i++) {
      try {
        const res = await googleRequest(`${DRIVE_API}/files?q=${encodeURIComponent(queries[i])}&fields=files(id,name,appProperties)&pageSize=10&spaces=drive`);
        const f = ((res && res.files) || []).find(x => x.name === "Budget Quest");
        if (f) return f.id;
      } catch (e) {
        if (e.code === "permission") continue;
        throw e;
      }
    }
    return "";
  }

  // --- Receipts: images in a visible "Budget Quest Receipts" folder in the user's Drive (Google mode) ---
  const RECEIPT_FOLDER_NAME = "Budget Quest Receipts";
  const RECEIPT_MAX_EDGE = 1600;
  let receiptsFolderId = "";

  // Creates/finds the visible receipts folder, tagged so it can be found again with drive.file.
  async function driveEnsureReceiptFolder_() {
    if (receiptsFolderId) {
      try { await googleRequest(`${DRIVE_API}/files/${encodeURIComponent(receiptsFolderId)}?fields=id,trashed`); return receiptsFolderId; }
      catch (e) { receiptsFolderId = ""; if (e.code !== "not_found" && e.code !== "permission") throw e; }
    }
    const q = "name = '" + RECEIPT_FOLDER_NAME + "' and mimeType = 'application/vnd.google-apps.folder' and trashed = false and appProperties has { key='app' and value='budget-quest' }";
    const res = await googleRequest(`${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=10&spaces=drive`);
    let f = ((res && res.files) || []).find(x => x.name === RECEIPT_FOLDER_NAME);
    if (!f) {
      f = await googleRequest(`${DRIVE_API}/files?fields=id,name`, {
        method: "POST", body: JSON.stringify({ name: RECEIPT_FOLDER_NAME, mimeType: "application/vnd.google-apps.folder", appProperties: { app: "budget-quest", kind: "receipts-folder" } })
      });
    }
    receiptsFolderId = f.id;
    return receiptsFolderId;
  }

  // Uploads a compressed receipt JPEG to the receipts folder and returns its Drive file id.
  async function driveUploadReceipt_(blob, filename, entryId) {
    const folderId = await driveEnsureReceiptFolder_();
    const meta = await googleRequest(`${DRIVE_API}/files?fields=id,name`, {
      method: "POST", body: JSON.stringify({
        name: filename || "receipt.jpg", parents: [folderId],
        appProperties: { app: "budget-quest", entryId: String(entryId || "") }
      })
    });
    await googleRequest(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(meta.id)}?uploadType=media&fields=id`, {
      method: "PATCH", body: blob, headers: { "Content-Type": blob.type || "image/jpeg" }
    });
    return meta.id;
  }

  // Fetches a receipt image with the user's OAuth token (used for previews/viewer).
  async function driveGetReceiptBlob_(fileId) {
    if (!fileId) throw new ApiError("No receipt attached.", "not_found");
    let token;
    try { token = await gAuth.getToken(); } catch (e) { throw new ApiError("Google sign-in expired.", "reauth", 401); }
    let res;
    try {
      res = await fetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`, { headers: { Authorization: "Bearer " + token } });
    } catch (e) { throw new ApiError("Network error", "network"); }
    if (res.status === 401) { gAuth.clear(); throw new ApiError("Google sign-in expired.", "reauth", 401); }
    if (res.status === 404) throw new ApiError("Receipt image not found in Drive.", "not_found", 404);
    if (!res.ok) throw new ApiError("Couldn't load the receipt image.", "server", res.status);
    return await res.blob();
  }

  // Best-effort move to the Drive trash (used when an entry is deleted or a receipt replaced).
  async function driveTrashReceipt_(fileId) {
    if (!fileId) return;
    try {
      await googleRequest(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id`, { method: "PATCH", body: JSON.stringify({ trashed: true }) });
    } catch (e) { /* best effort: the entry itself was already changed/deleted */ }
  }

  // Creates the spreadsheet with the exact layout Code.gs produces: the two tabs, LOG_HEADERS in
  // Expense Log, and the seed Settings rows.
  async function createSpreadsheet_() {
    const tz = detectTz_();
    pendingSheetTz = tz;
    const body = {
      properties: { title: "Budget Quest", timeZone: tz },
      sheets: [
        { properties: { title: SHEET_NAME, gridProperties: { columnCount: 10 } } },
        { properties: { title: SETTINGS_SHEET, gridProperties: { frozenRowCount: 4, columnCount: 7 } } }
      ]
    };
    const res = await googleRequest(`${SHEETS_API}/spreadsheets`, { method: "POST", body: JSON.stringify(body) });
    const id = res.spreadsheetId;
    openingSheetId = id;
    metaCache = null;
    pendingSheetTz = (res.properties && res.properties.timeZone) || tz;
    await sheetUpdate_(`'${SHEET_NAME}'!A1:J1`, [LOG_HEADERS], "RAW");
    await writeSettingsSeed_();
    // Tag the file so a later sign-in can find it even if this browser's storage is cleared.
    try {
      await googleRequest(`${DRIVE_API}/files/${encodeURIComponent(id)}?fields=id,appProperties`, {
        method: "PATCH", body: JSON.stringify({ appProperties: { app: "budget-quest" } })
      });
    } catch (e) { /* saved id still works; the Drive name query is a fallback */ }
    return await sheetMeta_(true);
  }

  const googleBackend = {
    // Find by saved id -> Drive query -> create. Never creates a second sheet when one exists.
    async openOrCreate_() {
      let id = cfg && cfg.mode === "google" && cfg.spreadsheetId ? cfg.spreadsheetId : "";
      let meta = null;
      const gone = e => e.code === "not_found" || e.code === "permission"; // deleted, or belongs to another account
      if (id) {
        openingSheetId = id;
        try { meta = await sheetMeta_(true); }
        catch (e) {
          openingSheetId = "";
          if (!gone(e)) throw e;
        }
      }
      if (!meta) {
        id = await driveFindSheet_();
        if (id) {
          openingSheetId = id;
          try { meta = await sheetMeta_(true); }
          catch (e) {
            openingSheetId = "";
            if (!gone(e)) throw e;
          }
        }
      }
      let created = false;
      if (!meta) {
        meta = await createSpreadsheet_();
        id = meta.id;
        created = true;
      }
      const tz = meta.tz;
      openingSheetId = "";
      pendingSheetTz = tz;
      return { spreadsheetId: id, created: created, tz: tz };
    },

    // Same action names and response shapes as Code.gs API_ACTIONS.
    async call(action, args, timeoutMs) {
      const a = args || {};
      gTimeoutMs = timeoutMs || 25000;
      gRetry5xx = !(action === "appendExpenses" || action === "updateExpense" || action === "deleteExpense" || action === "saveSettings");
      await googleEnsureUpgrades_();
      switch (action) {
        case "ping": await sheetMeta_(true); return { pong: true, time: new Date().toISOString() };
        case "bootstrap": return bootstrap_();
        case "getFormOptions": return getFormOptions_();
        case "getGameState": return getGameState_();
        case "getExpensesInRange": return getExpensesInRange_(a.start, a.end);
        case "searchExpenses": return searchExpenses_(a.query);
        case "appendExpenses": return appendExpensesImpl_(a);
        case "updateExpense": return updateExpense_(a);
        case "deleteExpense": return deleteExpense_(a);
        case "getSettings": return getSettings_();
        case "saveSettings": return saveSettings_(a);
        default: throw new ApiError("Unknown action", "bad_action");
      }
    }
  };

  // ======================= toast / status =======================
  let toastTimer = null;
  function toast(html, o) {
    o = o || {};
    const t = $("toast");
    t.innerHTML = html;
    t.className = "toast show" + (o.big ? " big" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), o.ms || 4500);
  }


  // ======================= Seasonal theme =======================
  // Dates come from the phone's own clock, so there is no network call and it works offline.
  //  - Christmas, New Year, Merdeka / Malaysia Day: fixed dates.
  //  - Chinese New Year and Hari Raya Aidilfitri: worked out with the browser's built-in Chinese and Islamic
  //    calendars. The Islamic civil calendar tracks Malaysia's announced dates to within a day, and the
  //    windows (a week or more either side) absorb that. If a browser lacks the calendar, that theme just never switches on.
  //  - Deepavali: the browser has no Hindu calendar, so it is worked out from the new moon (Meeus, Astronomical
  //    Algorithms ch. 49). The Deepavali new moon is the first one on or after 18 October (Malaysian date); the festival
  //    is the day before it. This matched every Malaysian date from 2019 to 2027.
  const MYT = 8 * 3600e3; // Malaysia is UTC+8
  const isoMs = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
  const isoDiff = (a, b) => Math.round((isoMs(b) - isoMs(a)) / 86400000); // days from a to b

  function calParts(ca, noon) {
    try {
      const p = new Intl.DateTimeFormat("en-u-ca-" + ca, { day: "numeric", month: "numeric" }).formatToParts(noon);
      const g = t => { const v = (p.find(x => x.type === t) || {}).value; return /^\d+$/.test(v || "") ? +v : NaN; }; // leap months ("6bis") -> NaN
      return { m: g("month"), d: g("day") };
    } catch (e) { return { m: NaN, d: NaN }; }
  }

  function newMoonMs(k) { // k-th new moon since 2000, UTC ms (accurate to a few minutes)
    const T = k / 1236.85, r = Math.PI / 180, T2 = T * T, T3 = T2 * T, T4 = T3 * T, s = Math.sin;
    let jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T2 - 0.00000015 * T3 + 0.00000000073 * T4;
    const E = 1 - 0.002516 * T - 0.0000074 * T2;
    const M = (2.5534 + 29.1053567 * k - 0.0000014 * T2 - 0.00000011 * T3) * r;
    const P = (201.5643 + 385.81693528 * k + 0.0107582 * T2 + 0.00001238 * T3 - 0.000000058 * T4) * r;
    const F = (160.7108 + 390.67050284 * k - 0.0016118 * T2 - 0.00000227 * T3 + 0.000000011 * T4) * r;
    const O = (124.7746 - 1.56375588 * k + 0.0020672 * T2 + 0.00000215 * T3) * r;
    jde += -0.4072 * s(P) + 0.17241 * E * s(M) + 0.01608 * s(2 * P) + 0.01039 * s(2 * F) + 0.00739 * E * s(P - M) - 0.00514 * E * s(P + M) +
      0.00208 * E * E * s(2 * M) - 0.00111 * s(P - 2 * F) - 0.00057 * s(P + 2 * F) + 0.00056 * E * s(2 * P + M) - 0.00042 * s(3 * P) +
      0.00042 * E * s(M + 2 * F) + 0.00038 * E * s(M - 2 * F) - 0.00024 * E * s(2 * P - M) - 0.00017 * s(O);
    return (jde - 2440587.5) * 86400000 - 69000; // dynamical time -> UTC (about 69 s)
  }
  const deepavaliCache = {};
  function deepavaliISO(y) { // the festival day, "YYYY-MM-DD"
    if (deepavaliCache[y]) return deepavaliCache[y];
    let k = Math.floor((y + 290 / 365.25 - 2000) * 12.3685) - 2, out = "";
    for (let n = 0; n < 6; n++, k++) {
      const d = new Date(newMoonMs(k) + MYT); // read with getUTC*: this is the Malaysian wall clock
      if (d.getUTCMonth() > 9 || (d.getUTCMonth() === 9 && d.getUTCDate() >= 18)) { out = new Date(d.getTime() - 86400000).toISOString().slice(0, 10); break; }
    }
    return (deepavaliCache[y] = out);
  }

  function easterISO(y) { // Western Easter (Anonymous Gregorian algorithm). Good Friday is a holiday in Sabah and Sarawak.
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
    return y + "-" + String(mo).padStart(2, "0") + "-" + String(da).padStart(2, "0");
  }

  let ctxCache = { iso: "", v: null };
  function seasonCtx(iso) {
    if (ctxCache.iso === iso) return ctxCache.v;
    const y = +iso.slice(0, 4), mo = +iso.slice(5, 7), d = +iso.slice(8, 10), noon = new Date(y, mo - 1, d, 12); // noon: no time zone edge
    const df = deepavaliISO(y);
    const v = { iso: iso, md: iso.slice(5), g: { m: mo, d: d }, isl: calParts("islamic-civil", noon), chi: calParts("chinese", noon), deepa: df ? isoDiff(iso, df) : NaN, easter: isoDiff(iso, easterISO(y)) };
    ctxCache = { iso: iso, v: v };
    return v;
  }

  // Order matters: the first theme whose window contains today wins. Short "core" windows come before the
  // longer ones they overlap (for example Valentine's before Chinese New Year, Hari Raya Haji before Kaamatan,
  // Mid-Autumn week before Merdeka, Deepavali before Halloween).
  // NaN (calendar unavailable) makes every comparison false, so that theme simply stays off.
  const inCny = c => (c.chi.m === 12 && c.chi.d >= 20) || (c.chi.m === 1 && c.chi.d <= 15);
  const cnyCore = c => (c.chi.m === 12 && c.chi.d >= 28) || (c.chi.m === 1 && c.chi.d <= 5); // eve to day 5: never overridden
  const SEASONS = [
    { id: "raya", name: "Hari Raya", icon: "🌙", meta: "#14532d", fx: ["✨", "🌙", "✨", "⭐"],
      test: c => (c.isl.m === 9 && c.isl.d >= 20) || (c.isl.m === 10 && c.isl.d <= 7), // last 10 days of Ramadan to 7 Syawal
      msgs: c => c.isl.m === 9 && c.isl.d < 29 // from the eve, greet with Selamat Hari Raya
        ? ["Last ten days of Ramadan: bazaar food and Raya prep still count — log them as you go. 🌙",
           "Raya is creeping closer. Park the duit raya aside and log those balik kampung costs."]
        : ["Selamat Hari Raya Aidilfitri! Maaf zahir dan batin. 🌙",
           "Between duit raya and open houses, the wallet takes a hit — log it as it happens."] },
    { id: "valentines", name: "Valentine's Day", icon: "💝", meta: "#9d174d", fx: ["💗", "🌹", "💝", "💗"],
      // 10-14 Feb, but inside the Chinese New Year window only the 14th itself, and never during its core days
      test: c => !cnyCore(c) && (c.md === "02-14" || (c.md >= "02-10" && c.md < "02-14" && !inCny(c))),
      msgs: () => ["Happy Valentine's Day! Flowers, dinner and gifts — romance has a price tag, so log it. 💝",
                   "Treating someone (or yourself)? Log it as you go so the month stays on track."] },
    { id: "cny", name: "Chinese New Year", icon: "🧧", meta: "#7f1d1d", fx: ["🧧", "🏮", "✨", "🧧"],
      test: c => (c.chi.m === 12 && c.chi.d >= 20) || (c.chi.m === 1 && c.chi.d <= 15), // 20th of the last lunar month to Chap Goh Mei
      msgs: c => c.chi.m === 12 && c.chi.d < 29 // from the eve, greet with Gong Xi Fa Cai
        ? ["Reunion dinner and ang pow season: log as you go so CNY stays on budget. 🧧",
           "CNY is closing in. Log your shopping and gifts while you still remember them."]
        : ["Gong Xi Fa Cai! Log your ang pow and festive spending. 🧧",
           "Happy Chinese New Year! A quick log between visits keeps your streak going. 🏮"] },
    { id: "rayahaji", name: "Hari Raya Haji", icon: "🌙", meta: "#0f6b66", fx: ["✨", "🌙", "⭐", "✨"],
      test: c => c.isl.m === 12 && c.isl.d >= 5 && c.isl.d <= 11, // 5 days before to 1 day after Aidiladha (10 Dhul Hijjah)
      msgs: c => c.isl.d < 9
        ? ["Aidiladha is near. Log your qurban contribution and balik kampung costs as you go. 🌙"]
        : ["Selamat Hari Raya Aidiladha! 🌙",
           "Qurban and open-house spending: log it while the weekend is still fresh. 🌙"] },
    { id: "harvest", name: "Kaamatan and Gawai", icon: "🌾", meta: "#8a5a00", fx: ["🌾", "🍃", "🌾", "✨"],
      test: c => c.md >= "05-25" && c.md <= "06-03", // Kaamatan 30-31 May, Gawai Dayak 1-2 June
      msgs: c => c.md < "05-30"
        ? ["Kaamatan and Gawai are coming. Log your balik kampung trip and festive costs as you go. 🌾"]
        : c.md <= "05-31"
          ? ["Kotobian Tadau Tagazo Do Kaamatan! Keep the streak going — log your festive spending. 🌾"]
          : ["Gayu Guru Gerai Nyamai! Selamat Hari Gawai. Log your festive spending to keep your streak going. 🌾"] },
    { id: "mooncake", name: "Mid-Autumn", icon: "🥮", meta: "#7c3a14", fx: ["🏮", "🥮", "🌕", "✨"],
      test: c => c.chi.m === 8 && c.chi.d >= 10 && c.chi.d <= 15, // the week up to the 15th of the 8th lunar month
      msgs: c => c.chi.d < 14
        ? ["Mid-Autumn is on its way. Mooncakes and lanterns add up — log them as you go. 🥮"]
        : ["Happy Mid-Autumn Festival! Zhong Qiu Jie Kuai Le. 🏮",
           "Family dinner and mooncake boxes: log both so the month stays on track."] },
    { id: "merdeka", name: "Merdeka", icon: "🌺", meta: "#0f3a8a", fx: ["🌺", "⭐", "✨", "🌺"],
      test: c => (c.g.m === 8 && c.g.d >= 20) || (c.g.m === 9 && c.g.d <= 16), // Merdeka (31 Aug) to Malaysia Day (16 Sep)
      msgs: c => c.g.m === 9
        ? ["Selamat Hari Malaysia! Log your long-weekend spending so the month stays on track. 🌺"]
        : ["Selamat Hari Merdeka! Log your holiday and trip spending, and keep your streak going. 🌺",
           "Long weekend ahead? Log your trip costs as you go. 🌺"] },
    { id: "deepavali", name: "Deepavali", icon: "🪔", meta: "#3b1670", fx: ["✨", "🪔", "✨", "🎇"],
      test: c => c.deepa <= 10 && c.deepa >= -2, // ten days before to two days after
      msgs: c => c.deepa > 0 && c.deepa <= 10
        ? ["Deepavali is approaching. Log your festive shopping and gifts as you go. 🪔",
           "Sweets, clothes and gifts stack up fast — log them while you remember."]
        : ["Happy Deepavali! May your year be bright. 🪔",
           "Log today's festive spending to keep your streak going."] },
    { id: "halloween", name: "Halloween", icon: "🎃", meta: "#2a1b3d", fx: ["🎃", "👻", "🦇", "🎃"],
      test: c => c.md >= "10-24" && c.md <= "10-31",
      msgs: () => ["Happy Halloween! Costumes, treats and parties add up — log them while you remember. 🎃",
                   "Trick or treat? Log your costume and party spending so the month stays on track. 🎃"] },
    { id: "easter", name: "Easter", icon: "🕊️", meta: "#527a14", fx: ["🌷", "🕊️", "✨", "🌷"],
      test: c => c.easter <= 7 && c.easter >= -1, // Palm Sunday to Easter Monday
      // Holy Week (Palm Sunday to Holy Saturday) is solemn: cross icon, purple, no emoji burst.
      look: c => c.easter >= 1 && c.easter <= 7 ? { icon: "✝️", fx: [], phase: "solemn", meta: "#4a2d73" } : null,
      msgs: c => {
        const d = c.easter;
        if (d === 7) return ["Palm Sunday: Hosanna to the Son of David! Blessed is he who comes in the name of the Lord. ✝️"];
        if (d >= 4 && d <= 6) return ["Holy Week: walk with Christ to the Cross. Remember the poor with your almsgiving this week. ✝️",
                                      "Holy Week blessings. Keep your heart on the Lord, and log your spending as you go."];
        if (d === 3) return ["Holy Thursday: Christ washed his disciples' feet and gave us the Eucharist. Love one another as he loved us. ✝️"];
        if (d === 2) return ["Good Friday: we venerate the Cross, by which Christ redeemed the world. A day of prayer and fasting. ✝️"];
        if (d === 1) return ["Holy Saturday: we wait in silence and prayer for the Easter Vigil. ✝️"];
        if (d === -1) return ["Easter blessings! The Lord is risen indeed. May his peace be with you. 🕊️"];
        return ["Alleluia! Christ is risen! He is risen indeed. Alleluia! Selamat Hari Paskah. 🕊️",
                "Happy Easter! Death has been conquered and the Lord has risen. Rejoice and be glad. 🕊️",
                "Selamat Hari Paskah! He is risen as he said. Peace be with you. 🕊️"];
      } },
    { id: "christmas", name: "Christmas", icon: "🎄", meta: "#1b4332", fx: ["❄️", "❄️", "❄️", "⭐"],
      test: c => c.md >= "12-18" && c.md <= "12-27",
      msgs: c => {
        if (c.md < "12-24") return ["Advent blessings. May these days of waiting prepare your heart for the birth of Christ. ⭐",
                                    "Come, Lord Jesus! Make room in your heart this Advent, and remember the needy when you give. 🕯️"];
        if (c.md === "12-24") return ["Christmas Eve: tonight we keep watch for the birth of our Saviour. May Midnight Mass fill you with joy. ⭐"];
        if (c.md === "12-25") return ["Merry Christmas! Unto us a Saviour is born, Christ the Lord. Selamat Hari Krismas! 🎄",
                                      "Glory to God in the highest, and on earth peace to people of good will. 🎄",
                                      "Christ is born! May the Child of Bethlehem bless you and your family. ⭐"];
        return ["Christmas blessings! The Word became flesh and dwelt among us. May the joy of Christ stay with you. ⭐",
                "The Christmas season continues. Glory to God, and peace to his people. 🎄"];
      } },
    { id: "newyear", name: "New Year", icon: "🎆", meta: "#1e2a5a", fx: ["✨", "🎉", "🎊", "✨"],
      test: c => c.md >= "12-28" || c.md <= "01-03",
      msgs: c => c.md >= "12-01"
        ? ["Final days of the year. Log what's left so December closes clean. 🥂",
           "Year-end check: are all your monthly bills logged in Progress?"]
        : ["Selamat Tahun Baru! Set your monthly bills in Progress for a fresh start. ✨",
           "New year, new quest: add your income and bills to see your cash flow."] }
  ];
  const seasonPref = () => { const p = load(K.season, "auto"); return p === "off" || p === "auto" || SEASONS.some(x => x.id === p) ? p : "auto"; };
  function activeSeason() {
    const p = seasonPref();
    if (p === "off") return null;
    if (p !== "auto") return SEASONS.find(x => x.id === p) || null;
    const c = seasonCtx(todayISO());
    return SEASONS.find(x => x.test(c)) || null;
  }
  const reducedMotion = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  // Per-day look of a season (icon, burst, phase), with the season's own values as the default.
  function seasonLook(s) {
    const o = s.look ? s.look(seasonCtx(todayISO())) : null;
    return Object.assign({ icon: s.icon, fx: s.fx, meta: s.meta, phase: "" }, o || {});
  }

  // The seasonal greeting plays a short typing-test intro: the box grows to its final height while
  // empty, types the message out, holds it for a few seconds, then collapses away again so the
  // Log form gets the space back. Plays once per page load (and again if the theme/day changes).
  const SEASON_TYPE_HOLD_MS = 4000;
  let seasonMsgPlayed = "";
  let seasonAnim = null; // { timers: [] } while the intro is running

  function stopSeasonMsgAnim_(hide) {
    if (seasonAnim) { seasonAnim.timers.forEach(t => clearTimeout(t)); seasonAnim = null; }
    const box = $("seasonMsg");
    if (!box) return;
    box.classList.remove("season-anim", "typing");
    box.style.height = ""; box.style.paddingTop = ""; box.style.paddingBottom = "";
    box.style.marginBottom = ""; box.style.opacity = "";
    if (hide) box.hidden = true;
  }

  function startSeasonMsgAnim_(box, text) {
    stopSeasonMsgAnim_(false);
    box.hidden = false;
    const typed = $("seasonMsgText"), sr = $("seasonMsgSr");
    if (sr) sr.textContent = text; // full message for screen readers; the typed copy is aria-hidden
    const timers = [];
    seasonAnim = { timers: timers };
    const later = (fn, ms) => { const id = setTimeout(fn, ms); timers.push(id); return id; };
    const units = ("Segmenter" in Intl)
      ? Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), x => x.segment)
      : Array.from(text);

    if (reducedMotion()) { // no grow/type animation: show the whole message, then tuck it away
      typed.textContent = text;
      later(() => { stopSeasonMsgAnim_(true); typed.textContent = ""; }, 6000);
      return;
    }

    // Measure the complete message at its final width so the empty box can grow straight to that size.
    typed.textContent = text;
    box.classList.remove("season-anim", "typing");
    box.style.height = ""; box.style.paddingTop = ""; box.style.paddingBottom = "";
    box.style.marginBottom = ""; box.style.opacity = "";
    const cs = getComputedStyle(box);
    const padT = cs.paddingTop, padB = cs.paddingBottom, mb = cs.marginBottom;
    const fullH = box.offsetHeight;
    typed.textContent = "";
    box.classList.add("season-anim", "typing");
    box.style.height = "0px";
    box.style.paddingTop = "0px"; box.style.paddingBottom = "0px";
    box.style.marginBottom = "0px"; box.style.opacity = "0";
    void box.offsetHeight; // commit the collapsed state so the transition runs from it
    box.style.height = fullH + "px";
    box.style.paddingTop = padT; box.style.paddingBottom = padB;
    box.style.marginBottom = mb; box.style.opacity = "1";

    const perChar = Math.max(14, Math.min(28, 2600 / Math.max(1, units.length)));
    function typeNext(n) {
      if (!seasonAnim) return;
      if (n >= units.length) {
        box.classList.remove("typing");
        later(() => {
          if (!seasonAnim) return;
          box.style.height = box.offsetHeight + "px";
          void box.offsetHeight; // commit the open height before collapsing
          box.style.height = "0px";
          box.style.paddingTop = "0px"; box.style.paddingBottom = "0px";
          box.style.marginBottom = "0px"; box.style.opacity = "0";
          later(() => { stopSeasonMsgAnim_(true); typed.textContent = ""; }, 300);
        }, SEASON_TYPE_HOLD_MS);
        return;
      }
      typed.textContent = units.slice(0, n + 1).join("");
      later(() => typeNext(n + 1), perChar);
    }
    later(() => typeNext(0), 300); // start once the box has finished growing
  }

  function applySeason() {
    const s = activeSeason(), root = document.documentElement;
    const lk = s ? seasonLook(s) : null;
    if (s) root.dataset.season = s.id; else root.removeAttribute("data-season");
    if (lk && lk.phase) root.dataset.phase = lk.phase; else root.removeAttribute("data-phase");
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", s ? lk.meta : "#1b4332");
    const ico = $("seasonIco");
    if (ico) { ico.hidden = !s; ico.textContent = s ? lk.icon : ""; }
    const box = $("seasonMsg");
    if (box) {
      let show = false, text = "";
      if (s) {
        const list = s.msgs(seasonCtx(todayISO()));
        text = list[dayNum_(todayISO()) % list.length];
        show = load(K.seasonX, "") !== todayISO() + s.id;
      }
      const key = s ? s.id + "|" + todayISO() + "|" + text : "";
      // Check the view, not the box: the box starts hidden, so its own offsetParent is null.
      const view = box.closest(".view");
      const onLog = document.body.dataset.tab === "log" && !!view && !view.hidden && !document.hidden;
      if (!show) {
        seasonMsgPlayed = "";
        stopSeasonMsgAnim_(true);
        $("seasonMsgText").textContent = "";
        const sr = $("seasonMsgSr");
        if (sr) sr.textContent = "";
      } else if (onLog && seasonMsgPlayed !== key) {
        seasonMsgPlayed = key;
        startSeasonMsgAnim_(box, text);
      }
      // If Log isn't on screen yet, showTab("log") calls applySeason() again to play it then.
    }
    renderSeasonRow();
  }

  function renderSeasonRow() {
    const row = $("seasonRow");
    if (!row) return;
    const p = seasonPref();
    const val = $("seasonVal"), cur = row.querySelector('.chip[data-season="' + p + '"]');
    if (val && cur) val.textContent = p === "auto" ? "Auto" + (activeSeason() ? " · " + activeSeason().name : "") : cur.textContent.trim();
    row.querySelectorAll(".chip").forEach(b => {
      const on = b.dataset.season === p;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on);
    });
  }

  // A short burst of snow / sparkles; skipped when the phone asks for reduced motion.
  function seasonBurst() {
    const s = activeSeason(), host = $("fx");
    if (!s || !host || reducedMotion()) return;
    const fx = seasonLook(s).fx;
    if (!fx.length) { host.innerHTML = ""; return; }
    host.innerHTML = "";
    for (let i = 0; i < 12; i++) {
      const p = document.createElement("span");
      p.className = "fx-p";
      p.textContent = fx[i % fx.length];
      p.style.setProperty("--l", (Math.random() * 96).toFixed(1) + "%");
      p.style.setProperty("--d", (Math.random() * 0.9).toFixed(2) + "s");
      p.style.setProperty("--t", (2.4 + Math.random() * 1.2).toFixed(2) + "s");
      p.style.setProperty("--s", (14 + Math.random() * 12).toFixed(0) + "px");
      p.style.setProperty("--x", (Math.random() * 60 - 30).toFixed(0) + "px");
      host.appendChild(p);
    }
    clearTimeout(seasonBurst.t);
    seasonBurst.t = setTimeout(() => { host.innerHTML = ""; }, 4800);
  }

  function showReward(g) {
    if (!g) return;
    const lines = [];
    lines.push(g.xpGained > 0 ? `<div class="t-xp">+${g.xpGained} XP</div>` : `<div class="t-line">✅ Saved</div>`);
    if (g.leveledUp) lines.push(`<div class="t-line">🎉 LEVEL UP! Lv ${g.level} · ${esc(g.title)}</div>`);
    (g.newBadges || []).forEach(b => lines.push(`<div class="t-line">${esc(b.icon)} Badge unlocked: ${esc(b.name)}</div>`));
    const bn = g.bonus || {};
    if (bn.chest > 0) lines.push(`<div class="t-line">🎁 Last bill filed. The month's chest is open (+${bn.chest})</div>`);
    if (bn.onTime > 0) lines.push(`<div class="t-line">📆 Clean sweep: every bill beat its due date (+${bn.onTime})</div>`);
    if (bn.early > 0) lines.push(`<div class="t-line">⏰ Ahead of the calendar (+${bn.early})</div>`);
    if (bn.receipts > 0) lines.push(`<div class="t-line">🧾 Paper trail secured (+${bn.receipts})</div>`);
    if (g.scans > 0) lines.push(`<div class="t-line">🔍 The scanner did the typing. You just pointed.</div>`);
    lines.push(`<div class="t-sub">🔥 ${g.streak}-day streak · Bills ${g.billsCleared}/${g.billsTotal} · ${g.xp} XP total</div>`);
    toast(lines.join(""), { big: !!(g.leveledUp || (g.newBadges || []).length), ms: 6000 });
    seasonBurst();
    if (navigator.vibrate) navigator.vibrate(g.leveledUp ? [40, 60, 40, 60, 120] : 25);
  }

  function logMsg(text, kind) {
    const el = $("logStatus");
    el.hidden = !text;
    el.textContent = text || "";
    el.className = "msg " + (kind || "");
  }

  // ======================= status pill =======================
  function renderPill() {
    const pill = $("syncPill");
    if (!pill) return;
    const bar = $("loadBar");
    if (bar) bar.hidden = inflight <= 0 || !navigator.onLine;
    const n = queue.filter(q => !q.error).length;
    const bad = queue.filter(q => q.error).length;
    let text, cls = "pill";
    const offText = () => { text = "📴 Offline" + (n ? " · " + n + " waiting" : ""); cls += " warn"; };
    if (!navigator.onLine) offText();
    else if (flushing || inflight > 0) { text = "⏳ Syncing…"; }
    else if (netFail) offText();
    else if (n) { text = "⏳ " + n + " waiting"; cls += " warn"; }
    else if (bad) { text = "⚠️ " + bad + " need attention"; cls += " bad"; }
    else { text = "✓ Synced"; cls += " ok"; }
    pill.textContent = text;
    pill.className = cls;
  }

  // ======================= setup / connect =======================
  let authAttempt = 0; // incremented when a pending Google sign-in is cancelled/superseded

  function showAuthOverlay(text) {
    $("authOverlayText").textContent = text || "Signing in with Google…";
    $("authOverlayCancel").hidden = false;
    $("authOverlay").hidden = false;
  }
  function setAuthOverlayPhase(text, canCancel) {
    $("authOverlayText").textContent = text || "";
    $("authOverlayCancel").hidden = !canCancel;
  }
  function hideAuthOverlay() { $("authOverlay").hidden = true; }

  function cancelGoogleAuth() {
    if ($("authOverlay").hidden) return;
    authAttempt++;
    gAuth.cancelPending();
    gAuth.clear();
    hideAuthOverlay();
    const btn = $("googleSignInBtn");
    btn.disabled = false;
    btn.textContent = "Sign in with Google (easiest)";
    const msg = $("setupMsg");
    msg.hidden = false;
    msg.className = "msg";
    msg.textContent = "Sign-in cancelled.";
  }

  function showSetup(message, canGoBack) {
    itemsEd = null; // leaving the app closes the Bills & items editor
    $("app").hidden = true;
    $("setup").hidden = false;
    const appsCfg = cfg && cfg.mode !== "google" ? cfg : null;
    $("setupUrl").value = appsCfg ? appsCfg.url : ($("setupUrl").value || "");
    $("setupKey").value = "";
    $("appsForm").hidden = !(appsCfg && !canGoBack);
    $("appsAlt").hidden = !$("appsForm").hidden;
    $("setupBackBtn").hidden = !canGoBack;
    $("googleSignInBtn").disabled = false;
    $("googleSignInBtn").textContent = "Sign in with Google (easiest)";
    const m = $("setupMsg");
    m.hidden = !message;
    m.className = "msg" + (canGoBack ? "" : " err");
    m.textContent = message || "";
  }

  // Apps Script mode: unchanged flow, now saved with mode: "apps".
  async function connect() {
    const url = $("setupUrl").value.trim();
    const key = $("setupKey").value.trim();
    const msg = $("setupMsg");
    const say = t => { msg.hidden = !t; msg.className = "msg err"; msg.textContent = t || ""; };
    if (!/^https?:\/\//i.test(url)) { say("The API URL should start with https:// and end with /exec"); return; }
    if (!key) { say("Paste your API key."); return; }

    const btn = $("setupBtn");
    btn.disabled = true;
    btn.textContent = "Connecting…";
    say("");
    const prev = cfg;
    const prevMode = prev && prev.mode;
    cfg = { mode: "apps", url: url, key: key };
    try {
      const data = await api("bootstrap", {}, 40000);
      if (prevMode === "google") clearDashCache();
      save(K.cfg, cfg);
      applyBootstrap(data);
      hideReauth();
      startApp("log");
    } catch (e) {
      cfg = prev;
      say(friendlyError(e));
    } finally {
      btn.disabled = false;
      btn.textContent = "Connect";
    }
  }

  // Google mode: one tap. Opens the existing "Budget Quest" spreadsheet in the user's Drive
  // (by saved id, then Drive lookup) or creates it, then bootstraps and goes straight to Log.
  async function connectGoogle() {
    const btn = $("googleSignInBtn");
    if (btn.disabled) return;
    const msg = $("setupMsg");
    const say = t => { msg.hidden = !t; msg.className = "msg err"; msg.textContent = t || ""; };
    if (!GOOGLE_CLIENT_ID || /YOUR_GOOGLE_CLIENT_ID/.test(GOOGLE_CLIENT_ID)) {
      say("Google mode isn't configured yet: add your OAuth Client ID to GOOGLE_CLIENT_ID in app.js (see README).");
      return;
    }
    btn.disabled = true;
    btn.textContent = "Signing in…";
    say("");
    const attempt = ++authAttempt;
    const prev = cfg, prevMode = prev && prev.mode;
    showAuthOverlay("Signing in with Google…");
    try {
      await gAuth.signIn();
      if (attempt !== authAttempt) return;
      setAuthOverlayPhase("Opening your Budget Quest spreadsheet…", false);
      const info = await googleBackend.openOrCreate_();
      if (attempt !== authAttempt) return;
      cfg = { mode: "google", spreadsheetId: info.spreadsheetId, tz: info.tz, createdAt: Date.now() };
      if (prevMode !== "google") clearDashCache();
      save(K.cfg, cfg);
      setAuthOverlayPhase("Loading your Budget Quest data…", false);
      const data = await api("bootstrap", {}, 40000);
      if (attempt !== authAttempt) return;
      applyBootstrap(data);
      hideReauth();
      startApp("log");
      // Keep the full-screen surface until the first Log frame has painted.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (attempt === authAttempt) hideAuthOverlay();
      }));
    } catch (e) {
      cfg = prev;
      if (attempt !== authAttempt) return;
      hideAuthOverlay();
      say(friendlyError(e));
    } finally {
      if (attempt === authAttempt) {
        btn.disabled = false;
        btn.textContent = "Sign in with Google (easiest)";
      }
    }
  }

  // "Sign in again" button: user gesture -> interactive token popup -> flush the offline queue.
  async function reauthGoogle() {
    const b = $("reauthBtn");
    if (b.disabled) return;
    b.disabled = true;
    b.textContent = "Signing in…";
    try {
      await gAuth.signIn();
      hideReauth();
      await flushQueue(false);
      await refreshAll(true);
      toast("✅ Signed in again", { ms: 2000 });
    } catch (e) {
      toast("⚠️ " + esc(friendlyError(e)), { ms: 6000 });
    } finally {
      b.disabled = false;
      b.textContent = "Sign in again";
    }
  }

  // ======================= Copy Apps Script Sheet -> Google Drive =======================
  // Settings button, Apps Script mode only. Reads the old Sheet through the read-only `exportAll`
  // action (added to Code.gs in v1.7.1), signs in with Google, finds or creates the Google-mode
  // spreadsheet, writes the same Settings values and appends the entries (original Entry IDs,
  // Logged At and Old Payee kept), checks the copy through the new backend, and only then switches
  // this browser to Google mode. The old Sheet is never written to. Running it again is safe:
  // entries whose Entry ID is already in the target are skipped, so an interrupted copy resumes.

  function migrateMsgSet(text, kind) {
    const box = $("migrateMsg");
    if (!box) return;
    box.hidden = !text;
    box.className = "msg " + (kind || "");
    box.textContent = text || "";
  }

  // Same Settings sheet layout Code.gs readSettings_ reads: B1 income, B2 start date, A3 note,
  // row 4 headers incl. G4 "Payment Methods", items in rows 5.., methods in G5..
  function settingsGridFrom_(st) {
    const grid = [];
    grid.push(["Monthly Net Income (RM)", Number(st.income) || 0]);
    grid.push(["Game Start Date", String(st.startStr || "")]);
    grid.push([SETTINGS_NOTE]);
    grid.push(["Type", "Category", "Expense Item", "Budget (RM / month)", "Due Day (1-31, blank = any day)", "", "Payment Methods"]);
    (st.items || []).forEach(i => grid.push([
      String(i.type || "").trim(),
      String(i.category || "").trim(),
      String(i.item || "").trim(),
      Number(i.budget) || 0,
      Number(i.dueDay) ? Number(i.dueDay) : ""
    ]));
    (st.methods || []).forEach((m, i) => {
      const ri = 4 + i;
      while (grid.length <= ri) grid.push([]);
      grid[ri] = padRow_(grid[ri], 7);
      grid[ri][6] = String(m);
    });
    return grid.map(r => padRow_(r, 7));
  }

  // Entry ID for a copied row: the original one when the old Sheet has it; otherwise a stable id
  // derived from its row position and contents, so a second run skips it instead of duplicating.
  function migrateIdFor_(r, idx) {
    const id = r && r.id != null ? String(r.id).trim().slice(0, 64) : "";
    if (id) return id;
    const date = String(r && r.date || "").slice(0, 10).replace(/-/g, "");
    const cents = Math.round((Number(r && r.amount) || 0) * 100);
    return "imp-" + (Number(r && r.row) || idx + 2) + "-" + date + "-" + cents;
  }

  function migrateSig_(date, category, item, description, method, amount) {
    return [date, String(category || "").trim(), String(item || "").trim(), String(description || "").trim(),
      String(method || "").trim(), round2_(Number(amount) || 0)].join("|");
  }

  let migrating = false;

  async function migrateFromApps() {
    const btn = $("migrateBtn");
    if (migrating || !btn) return;
    const prev = cfg;
    if (!prev || prev.mode === "google") return;
    if (!GOOGLE_CLIENT_ID || /YOUR_GOOGLE_CLIENT_ID/.test(GOOGLE_CLIENT_ID)) {
      migrateMsgSet("Google mode isn't configured yet: add your OAuth Client ID to GOOGLE_CLIENT_ID in app.js (see README).", "err");
      return;
    }
    if (!navigator.onLine) {
      migrateMsgSet("📴 You're offline. Connect to the internet and try again.", "err");
      return;
    }
    migrating = true;
    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = "Copying…";
    let signedIn = false;
    try {
      // 1) Sign in to Google first, while the tap still counts as a user gesture for the popup.
      migrateMsgSet("Signing in to Google…", "");
      await gAuth.signIn();
      signedIn = true;

      // 2) Push anything still queued on this device to the old Sheet, then read the old Sheet.
      await flushQueue(false);
      migrateMsgSet("Reading your Apps Script Sheet…", "");
      let exp;
      try {
        exp = await api("exportAll", {}, 60000);
      } catch (e) {
        if (e && e.code === "bad_action") {
          throw new ApiError("Your Apps Script deployment doesn't have the exportAll action yet. In Apps Script, replace Code.gs with the updated copy (budget-quest-app/Code.gs) and deploy a New version, then try again. Nothing was changed.", "old_code");
        }
        throw e;
      }
      if (!exp || typeof exp !== "object" || !exp.settings) {
        throw new ApiError("Your Apps Script deployment sent an unexpected reply. Make sure it runs the updated Code.gs (budget-quest-app/Code.gs) and try again. Nothing was changed.", "old_code");
      }

      // 3) Find or create the Google-mode spreadsheet. cfg points at Google in memory only; the
      //    saved Apps Script connection is restored untouched if anything fails below.
      migrateMsgSet("Opening 'Budget Quest' in your Google Drive…", "");
      cfg = { mode: "google", spreadsheetId: "", tz: "" };
      const info = await googleBackend.openOrCreate_();
      cfg.spreadsheetId = info.spreadsheetId;
      cfg.tz = info.tz;
      cfg.createdAt = Date.now();
      await googleEnsureUpgrades_();

      // 4) Settings: write the old Sheet's exact values over the target Settings grid (clearing any
      //    rows below them, e.g. the seed items of a freshly created Sheet).
      migrateMsgSet("Copying Settings…", "");
      const grid = settingsGridFrom_(exp.settings);
      const settingsNow = await readGrid_(SETTINGS_SHEET, 7);
      const n = Math.max(grid.length, settingsNow.length, 5);
      const vals = [];
      for (let i = 0; i < n; i++) vals.push(toSheetRow_(padRow_(grid[i] || [], 7)));
      await sheetUpdate_(`'${SETTINGS_SHEET}'!A1:G${n}`, vals, "USER_ENTERED");

      // 5) Entries: append rows with their original Entry ID / Logged At / Old Payee. Rows whose
      //    Entry ID is already in the target are skipped (safe to run again or resume).
      migrateMsgSet("Copying entries…", "");
      const meta = await sheetMeta_();
      let sh = meta.sheets[SHEET_NAME];
      if (!sh) sh = await ensureLogSheet_();
      if ((sh.columnCount || 26) < 10) {
        const add = 10 - (sh.columnCount || 26);
        await sheetsBatchUpdate_([{ appendDimension: { sheetId: sh.sheetId, dimension: "COLUMNS", length: add } }]);
        sh.columnCount = 10;
      }
      const allRows = await readGrid_(SHEET_NAME, 10);
      const known = {};
      const sigs = {}; // earlier copied rows that had no Entry ID of their own
      if (!allRows.length || !String(allRows[0][0] || "").trim()) {
        await sheetUpdate_(`'${SHEET_NAME}'!A1:J1`, [LOG_HEADERS], "RAW");
      } else {
        for (let i = 1; i < allRows.length; i++) {
          const r = allRows[i];
          if (!r || (!r[0] && !r[2] && !r[8])) continue;
          const id = String(r[8] != null ? r[8] : "").trim();
          if (id) known[id] = true;
          if (id.indexOf("imp-") === 0) sigs[migrateSig_(cellDate_(r[0]), r[1], r[2], r[3], r[4], r[5])] = true;
        }
      }

      const rows = Array.isArray(exp.rows) ? exp.rows : [];
      const toWrite = [];
      let already = 0, invalid = 0;
      rows.forEach((r, idx) => {
        if (!r) { invalid++; return; }
        const date = String(r.date || "").slice(0, 10);
        const category = String(r.category || "").trim();
        const item = String(r.expenseItem || "").trim();
        const amount = round2_(Number(r.amount) || 0);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !category || !item || !(amount > 0)) { invalid++; return; }
        const description = String(r.description != null ? r.description : "").trim();
        const method = String(r.method || "").trim();
        const id = migrateIdFor_(r, idx);
        const sig = migrateSig_(date, category, item, description, method, amount);
        if (known[id] || (id.indexOf("imp-") === 0 && sigs[sig])) { already++; return; }
        known[id] = true;
        const logged = String(r.loggedAt || "").trim();
        toWrite.push([
          date, category, item, description, method, amount,
          String(r.oldPayee || "").trim(),
          /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/.test(logged) ? logged : "",
          id,
          String(r.receiptFileId || "").trim()
        ]);
      });

      const BATCH = 100;
      for (let i = 0; i < toWrite.length; i += BATCH) {
        const chunk = toWrite.slice(i, i + BATCH);
        await sheetsAppend_(`'${SHEET_NAME}'!A1:J1`, chunk.map(toSheetRow_));
        migrateMsgSet("Copying entries… " + Math.min(i + BATCH, toWrite.length) + " / " + toWrite.length, "");
      }

      // 6) Check the copy through the new backend, then save the Google connection and switch.
      migrateMsgSet("Checking the copied Sheet…", "");
      const data = await api("bootstrap", {}, 40000);
      clearDashCache();
      save(K.cfg, cfg);
      applyBootstrap(data);
      hideReauth();
      startApp();
      showTab("settings"); // stay on Settings so the copy summary is visible
      const wrote = toWrite.length;
      const entryWord = wrote === 1 ? "entry" : "entries";
      const msg = (wrote
        ? "Copied " + wrote + " " + entryWord + " and your Settings to Google Drive"
        : "Everything from your Apps Script Sheet was already in Google Drive") +
        (already ? " · " + already + " already there" : "") +
        (invalid ? " · " + invalid + " skipped" : "") +
        ". Your old Sheet was not changed.";
      migrateMsgSet(msg, "ok");
      toast("✅ " + (wrote
        ? "Copied " + wrote + " " + entryWord + " to Google Drive"
        : "Your Sheet was already copied to Google Drive") +
        (already ? " · " + already + " already there" : ""), { ms: 8000 });
    } catch (e) {
      cfg = prev;
      openingSheetId = "";
      pendingSheetTz = "";
      metaCache = null;
      if (signedIn && !(prev && prev.mode === "google")) gAuth.clear();
      let text = friendlyError(e);
      if (e && e.code === "reauth" && /cancelled/i.test(e.message || "")) text = e.message;
      migrateMsgSet("⚠️ " + text, "err");
    } finally {
      migrating = false;
      btn.disabled = false;
      btn.textContent = label;
    }
  }

  function applyBootstrap(data) {
    opts = data.options;
    game = data.game;
    save(K.opts, opts);
    save(K.game, game);
    renderGame();
  }

  function startApp(initialTab) {
    $("setup").hidden = true;
    $("app").hidden = false;
    if (cfg && cfg.mode === "google") gAuth.ensureClient().catch(() => {}); // preload GIS so tap-driven sign-in/refresh stays inside the user gesture
    if (!$("rowsContainer").children.length) resetForm();
    renderPill();
    renderPending();
    renderGame();
    applySeason();
    if (!startApp.burst) { startApp.burst = true; setTimeout(seasonBurst, 500); } // once per page load
    view.anchor = todayISO(); // open on the current month/week
    const want = new URLSearchParams(location.search).get("tab");
    const saved = tabMemory.get();
    const initial = MAIN_TABS.indexOf(initialTab) >= 0 ? initialTab
      : (TABS.indexOf(want) >= 0 ? want
        : (MAIN_TABS.indexOf(saved) >= 0 ? saved : "log"));
    showTab(initial);
    refreshAll(false); // uses the cached form/game instantly; refreshes only if older than a few minutes
    if (tab !== "dashboard") loadDashboard(); // prefetch, so the Dashboard tab is ready when you tap it
  }

  // ======================= tabs =======================
  // sessionStorage survives a refresh/reload but not closing the app, so launching from the icon
  // always lands on Log (the quick-logging screen).
  const tabMemory = {
    get() { try { return sessionStorage.getItem(K.tab); } catch (e) { return null; } },
    set(v) { try { sessionStorage.setItem(K.tab, v); } catch (e) { /* ignore */ } }
  };
  function showTab(name) {
    if (name === "items" && !itemsEd) name = "game"; // the editor only opens through openItemsEditor()
    // Leaving Bills & items with unsaved changes takes a second tap (discard).
    if (tab === "items" && name !== "items" && itemsEd && itemsDirty() && !itemsEd.leaving) {
      if (!itemsEd.discardArmed) {
        itemsEd.discardArmed = true;
        itemsEd.msg = "You have unsaved changes. Tap again to discard them, or go back and Save first.";
        itemsEd.msgKind = "warn";
        renderItemsDock();
        return;
      }
      itemsEd.leaving = true;
    }
    // Search, Settings and Bills & items are overlays on top of a main tab; remember where the back arrow goes.
    const overlay = name === "search" || name === "settings" || name === "items";
    const wasOverlay = tab === "search" || tab === "settings" || tab === "items";
    if (overlay && tab !== name && !wasOverlay) prevTab = tab;
    if (tab === "items" && name !== "items") itemsEd = null;
    tab = name;
    if (MAIN_TABS.indexOf(name) >= 0) tabMemory.set(name); // only main tabs: Settings/Search never become the restore target

    document.body.dataset.tab = name;
    document.querySelectorAll(".view").forEach(v => { v.hidden = v.id !== "view-" + name; });
    if ($("logDock")) $("logDock").hidden = name !== "log";
    document.querySelectorAll(".tabbar button").forEach(b => b.classList.toggle("active", b.dataset.tab === name));
    $("searchBtn").classList.toggle("active", name === "search");
    $("settingsBtn").classList.toggle("active", name === "settings");
    window.scrollTo(0, 0);
    if (name === "log") {
      logNudgeReady = false;
      logNudgeSince = Date.now();
    }
    if (MAIN_TABS.indexOf(name) >= 0) renderHints_();
    if (name === "search") setTimeout(() => $("searchInput").focus(), 50);
    if (name === "dashboard") loadDashboard();
    if (name === "log") {
      applySeason(); // plays the seasonal greeting if it was waiting for the Log tab
      syncReceiptControls_();
    }
    if (name === "game") renderGame();
    if (name === "settings") renderConnection();
    if (name === "items") renderItemsEditor();
  }

  // ======================= Bills & items editor =======================
  // Opened from Progress ("Edit" on Bills cleared / "Add your monthly bills") and from Settings.
  // Edits happen on a working copy; nothing reaches the Sheet until Save changes. Saving sends the
  // working copy plus the settings the editor was opened with, so the backend can refuse with
  // SETTINGS_STALE_MSG when another device changed them first.
  const TYPE_OPTIONS = [
    { value: "Fixed", label: "Fixed — monthly bill (in checklist)", hint: "Monthly bill that is usually the same amount. Appears in Progress → Bills cleared." },
    { value: "Variable", label: "Variable — monthly bill (in checklist)", hint: "Monthly bill whose amount changes (utilities, credit card). Appears in Progress → Bills cleared." },
    { value: "Periodic", label: "Periodic — occasional (not in checklist)", hint: "Paid only now and then (insurance, road tax). Not part of the monthly checklist." },
    { value: "Everyday", label: "Everyday — daily spending (not in checklist)", hint: "Daily spending. Counted as Everyday spending on the Dashboard." },
    { value: "Transfer", label: "Transfer — moving your own money (not spending)", hint: "Moving your own money (e.g. topping up an e-wallet). Not counted as spending and earns no XP." },
    { value: "Income", label: "Income — money you receive (not spending)", hint: "Salary or other money coming in. Shown in Cash flow on the Dashboard. Not counted as spending and earns no XP." }
  ];
  const isBillType = t => t === "Fixed" || t === "Variable";
  let itemsEd = null; // { back, orig, usage, cur, loading, error, msg, msgKind, saving, stale, warnKey, discardArmed, leaving, openOther, openMore, addAfterLoad }
  let itemDraftId = null; // _id of the item open in the modal (null while adding)
  let itemDelArmed = false;
  let itemIdSeed = 0;

  function itemsCopy_(st) {
    return {
      income: Number(st.income) || 0,
      startStr: String(st.startStr || ""),
      items: (st.items || []).map(i => ({
        type: String(i.type || ""), category: String(i.category || ""), item: String(i.item || ""),
        budget: Number(i.budget) || 0, dueDay: Number(i.dueDay) || 0
      })),
      methods: (st.methods || []).slice()
    };
  }
  // Server settings -> working copy whose items carry a private _id, so warnings can tell an edit
  // apart from a delete + add and so a row is edited in place.
  function stampSettings_(st) {
    const c = itemsCopy_(st);
    c.items.forEach(i => { i._id = "i" + (++itemIdSeed); });
    return c;
  }
  function cloneWorking_(s) {
    return {
      income: s.income, startStr: s.startStr,
      items: s.items.map(i => Object.assign({}, i)),
      methods: s.methods.slice()
    };
  }
  const _sigNum = x => {
    const s = String(x == null ? "" : x).trim();
    const n = Number(s);
    return s !== "" && isFinite(n) ? String(round2_(n)) : s;
  };
  const _sigDay = x => {
    const n = Number(x);
    return isFinite(n) && n ? String(n) : "";
  };
  function itemsSig_(s) {
    return JSON.stringify({
      income: _sigNum(s.income),
      startStr: String(s.startStr || ""),
      items: (s.items || []).map(i => [
        String(i.type || ""), String(i.category || "").trim(), String(i.item || "").trim(),
        _sigNum(i.budget), _sigDay(i.dueDay)
      ]),
      methods: (s.methods || []).map(m => String(m || "").trim())
    });
  }
  const itemsDirty = () => !!(itemsEd && itemsEd.orig && itemsEd.cur && itemsSig_(itemsEd.orig) !== itemsSig_(itemsEd.cur));

  // Working copy / original -> plain settings objects for the API (no _id).
  function itemsPlain_(s) {
    return {
      income: s.income, startStr: s.startStr,
      items: (s.items || []).map(i => ({ type: i.type, category: i.category, item: i.item, budget: i.budget, dueDay: i.dueDay })),
      methods: (s.methods || []).slice()
    };
  }

  // Human-readable warnings for changes that affect past entries, XP, badges or the Dashboard.
  function settingsWarnings(orig, cur, usage) {
    const out = [];
    const byId = {};
    cur.items.forEach(i => { byId[i._id] = i; });
    orig.items.forEach(o => {
      const n = byId[o._id];
      const used = usage[o.item] || usage[String(o.item || "").trim()] || 0;
      const nUsed = n ? (usage[n.item] || 0) : 0;
      if (!n) {
        out.push(`"${o.item}" was deleted.` + (used
          ? ` ${used} logged ${used === 1 ? "entry still uses" : "entries still use"} that name, so ${used === 1 ? "it" : "they"} will no longer match any item (bill checklist, XP and badges are recalculated).`
          : ""));
        return;
      }
      const oldBill = isBillType(o.type), newBill = isBillType(n.type);
      if (n.item !== o.item) {
        out.push(`"${o.item}" was renamed to "${n.item}".` + (used
          ? ` ${used} past ${used === 1 ? "entry keeps" : "entries keep"} the old name, so ${used === 1 ? "it" : "they"} won't match the new name.`
          : ""));
      }
      if (oldBill !== newBill) {
        out.push(`"${n.item || o.item}" ${newBill ? "joins" : "leaves"} the monthly bills checklist (Progress → Bills cleared) and ${newBill ? "will now earn bill XP and count towards the monthly chest" : "will no longer earn bill XP or count towards the monthly chest"}. Past XP and badges are recalculated.`);
      } else if (o.type !== n.type) {
        out.push(`"${n.item || o.item}" changed Type from ${o.type} to ${n.type}. Past XP, badges and the Dashboard's Everyday spending filter use the new Type.`);
      }
      if (o.dueDay !== n.dueDay && (used || nUsed)) {
        const d = x => (x ? "day " + x : "any day");
        out.push(`"${n.item || o.item}" due day changed from ${d(o.dueDay)} to ${d(n.dueDay)}; on-time / late status for past payments may change.`);
      }
    });
    if (String(orig.startStr) !== String(cur.startStr)) {
      out.push(`The game start date changed from ${orig.startStr} to ${cur.startStr}. Entries before the new date no longer earn XP; level, streak and badges are recalculated.`);
    }
    return out;
  }

  function itemsChanged(redraw) {
    if (!itemsEd) return;
    itemsEd.warnKey = "";
    itemsEd.discardArmed = false;
    itemsEd.msg = "";
    itemsEd.msgKind = "";
    if (redraw) renderItemsEditor(); else renderItemsDock();
  }

  function openItemsEditor(from, addBill) {
    if (!cfg) return;
    itemsEd = {
      back: from || "game", orig: null, usage: {}, cur: null, loading: true, error: "",
      msg: "", msgKind: "", saving: false, stale: false, warnKey: "", discardArmed: false,
      leaving: false, openOther: false, openMore: false, addAfterLoad: !!addBill
    };
    showTab("items");
    loadItemsEditor();
  }

  async function loadItemsEditor() {
    if (!itemsEd) return;
    itemsEd.loading = true;
    itemsEd.error = "";
    renderItemsEditor();
    let data;
    try {
      data = await api("getSettings");
    } catch (e) {
      if (!itemsEd) return;
      itemsEd.loading = false;
      if (e && e.code === "bad_action") {
        itemsEd.error = "Your Apps Script deployment doesn't have the settings editor yet. In Apps Script, replace Code.gs with the updated copy (budget-quest-app/Code.gs) and deploy a New version, then try again.";
      } else if (handleAuth(e) && !itemsEd) {
        return; // the setup screen took over
      } else {
        itemsEd.error = friendlyError(e);
      }
      if (!itemsEd) return;
      if (tab === "items") renderItemsEditor();
      return;
    }
    if (!itemsEd) return;
    itemsEd.loading = false;
    if (!data || !data.settings) {
      itemsEd.error = "The server sent an unexpected reply. Try again.";
      if (tab === "items") renderItemsEditor();
      return;
    }
    itemsEd.orig = stampSettings_(data.settings);
    itemsEd.cur = cloneWorking_(itemsEd.orig);
    itemsEd.usage = data.usage || {};
    itemsEd.stale = false;
    itemsEd.msg = "";
    itemsEd.msgKind = "";
    itemsEd.warnKey = "";
    itemsEd.discardArmed = false;
    itemsEd.leaving = false;
    if (tab === "items") renderItemsEditor();
    if (itemsEd.addAfterLoad) {
      itemsEd.addAfterLoad = false;
      openItemModal(null, "Fixed");
    }
  }

  function itemsRowHtml(it) {
    const meta = [];
    meta.push(it.type);
    if (it.category) meta.push(it.category);
    meta.push(rm(it.budget) + " / month");
    if (it.dueDay) {
      const s = it.dueDay % 100;
      const suf = s >= 11 && s <= 13 ? "th" : (it.dueDay % 10 === 1 ? "st" : it.dueDay % 10 === 2 ? "nd" : it.dueDay % 10 === 3 ? "rd" : "th");
      meta.push("due " + it.dueDay + suf);
    }
    return `<button type="button" class="item-row" data-edititem="${esc(it._id)}">
      <span class="item-main"><span class="item-name">${esc(it.item || "(no name)")}</span><span class="item-meta">${esc(meta.join(" · "))}</span></span>
      <span class="chev" aria-hidden="true">›</span>
    </button>`;
  }

  function renderItemsEditor() {
    const box = $("itemsEditor");
    const dock = $("itemsDock");
    if (!box || !dock) return;
    if (!itemsEd) { dock.hidden = true; box.innerHTML = ""; return; }
    if (itemsEd.loading) {
      box.innerHTML = `<div class="card">${SKELETON}</div>`;
      dock.hidden = true;
      return;
    }
    if (itemsEd.error) {
      box.innerHTML = `<div class="card"><div class="err-block">
        <div class="err-title">Couldn't load your settings</div>
        <div class="err-sub">${esc(itemsEd.error)}</div>
        <button type="button" class="btn primary" id="itemsRetryBtn">Retry</button>
      </div></div>`;
      dock.hidden = true;
      return;
    }
    dock.hidden = false;
    const c = itemsEd.cur;
    const bills = c.items.filter(i => isBillType(i.type));
    const others = c.items.filter(i => !isBillType(i.type));
    const cats = [];
    c.items.forEach(i => { if (i.category && cats.indexOf(i.category) === -1) cats.push(i.category); });
    cats.sort((a, b) => a.localeCompare(b));
    box.innerHTML = `
      <div class="card">
        <div class="card-title">Monthly bills <span class="hint">Progress checklist</span></div>
        <div class="muted small items-note">Fixed and Variable items appear in Progress → Bills cleared and count towards the monthly chest.</div>
        <div class="items-editor-list" id="billList">${bills.length ? bills.map(itemsRowHtml).join("") : '<div class="empty">No monthly bills yet.</div>'}</div>
        <button type="button" class="btn outline block" id="addBillBtn">+ Add bill</button>
      </div>
      <div class="card">
        <details class="items-details" id="otherDetails"${itemsEd.openOther ? " open" : ""}>
          <summary>Other items <span class="hint">Periodic · Everyday · Transfer · Income</span></summary>
          <div class="items-editor-list" id="otherList">${others.length ? others.map(itemsRowHtml).join("") : '<div class="empty">No other items yet.</div>'}</div>
          <button type="button" class="btn outline block" id="addOtherBtn">+ Add item</button>
        </details>
      </div>
      <div class="card">
        <details class="items-details" id="moreDetails"${itemsEd.openMore ? " open" : ""}>
          <summary>Income, start date &amp; payment methods</summary>
          <div class="ed-field"><label for="ed-income">Monthly net income (RM)</label><input type="text" inputmode="decimal" autocomplete="off" class="money" id="ed-income" value="${esc(c.income)}"></div>
          <div class="ed-field"><label for="ed-start">Game start date</label><input type="date" id="ed-start" value="${esc(c.startStr)}"></div>
          <label>Payment methods</label>
          <div class="method-list">${c.methods.map((m, i) => `<div class="method-row"><span>${esc(m)}</span><button type="button" class="method-rm" data-rmmethod="${i}" aria-label="Remove ${esc(m)}">✕</button></div>`).join("")}</div>
          <div class="method-add">
            <input type="text" id="methodNew" placeholder="Add a method…" autocomplete="off" autocapitalize="words" aria-label="New payment method">
            <button type="button" class="btn soft" id="methodAddBtn">Add</button>
          </div>
        </details>
      </div>`;
    const dl = $("i-catList");
    if (dl) dl.innerHTML = cats.map(x => `<option value="${esc(x)}"></option>`).join("");
    renderItemsDock();
  }

  function renderItemsDock() {
    const dock = $("itemsDock");
    if (!dock || !itemsEd) return;
    const box = $("itemsMsg");
    const dirty = itemsDirty();
    const warnings = dirty && !itemsEd.error && !itemsEd.loading && itemsEd.orig
      ? settingsWarnings(itemsEd.orig, itemsEd.cur, itemsEd.usage) : [];
    const key = warnings.join("|");
    const armed = warnings.length > 0 && itemsEd.warnKey === key && !itemsEd.stale;
    let html = "", kind = "";
    if (itemsEd.stale) {
      html = esc(SETTINGS_STALE_MSG);
      kind = "err";
    } else if (itemsEd.msg) {
      html = esc(itemsEd.msg);
      kind = itemsEd.msgKind || "";
    } else if (armed) {
      html = "<b>Check these changes before saving</b><ul>" + warnings.map(w => "<li>" + esc(w) + "</li>").join("") + "</ul>";
      kind = "warn";
    }
    box.hidden = !html;
    box.className = "msg " + kind;
    box.innerHTML = html;
    const save = $("itemsSaveBtn");
    const reload = $("itemsReloadBtn");
    save.disabled = !dirty || itemsEd.saving || itemsEd.stale;
    save.textContent = itemsEd.saving ? "Saving…" : (armed ? "Save anyway" : "Save changes");
    reload.hidden = !itemsEd.stale;
    reload.disabled = itemsEd.saving;
  }

  async function itemsSave() {
    if (!itemsEd || !itemsEd.orig || itemsEd.loading || itemsEd.error || itemsEd.saving || itemsEd.stale) return;
    if (!itemsDirty()) return;
    itemsEd.discardArmed = false; // a Save tap resets any half-armed "Back to discard"
    const rawIncome = String(itemsEd.cur.income == null ? "" : itemsEd.cur.income).trim();
    if (rawIncome === "") {
      itemsEd.msg = "Monthly net income is required (enter 0 if you'd rather not track it).";
      itemsEd.msgKind = "err";
      itemsEd.warnKey = "";
      renderItemsDock();
      return;
    }
    let payload;
    try {
      payload = normalizeSettings_(itemsPlain_(itemsEd.cur));
    } catch (e) {
      itemsEd.msg = e && e.message ? e.message : String(e);
      itemsEd.msgKind = "err";
      itemsEd.warnKey = "";
      renderItemsDock();
      return;
    }
    const warnings = settingsWarnings(itemsEd.orig, itemsEd.cur, itemsEd.usage);
    const key = warnings.join("|");
    if (warnings.length && itemsEd.warnKey !== key) {
      itemsEd.warnKey = key; // first tap: show the warnings, button becomes "Save anyway"
      itemsEd.msg = "";
      itemsEd.msgKind = "";
      renderItemsDock();
      return;
    }
    itemsEd.saving = true;
    itemsEd.msg = "";
    itemsEd.msgKind = "";
    renderItemsDock();
    let data;
    try {
      data = await api("saveSettings", { settings: payload, expected: itemsPlain_(itemsEd.orig) });
    } catch (e) {
      if (!itemsEd) return;
      itemsEd.saving = false;
      if (e && e.code === "bad_action") {
        itemsEd.msg = "Your Apps Script deployment doesn't have saveSettings yet. In Apps Script, replace Code.gs with the updated copy (budget-quest-app/Code.gs) and deploy a New version, then try again. Nothing was changed.";
        itemsEd.msgKind = "err";
        itemsEd.warnKey = "";
      } else {
        handleAuth(e);
        if (!itemsEd) return;
        itemsEd.msg = friendlyError(e);
        itemsEd.msgKind = "err";
      }
      if (!itemsEd) return;
      if (tab === "items") renderItemsDock();
      return;
    }
    if (!itemsEd) return;
    itemsEd.saving = false;
    if (!data || data.ok === false || !data.settings) {
      if (data && data.stale) {
        itemsEd.stale = true;
        itemsEd.msg = "";
        itemsEd.msgKind = "";
      } else {
        itemsEd.msg = (data && data.message) || "Couldn't save your settings. Try again.";
        itemsEd.msgKind = "err";
        itemsEd.warnKey = "";
      }
      if (tab === "items") renderItemsDock();
      return;
    }
    // Saved: the server sends back the tidied settings, form options and recalculated game state.
    itemsEd.orig = stampSettings_(data.settings);
    itemsEd.cur = cloneWorking_(itemsEd.orig);
    itemsEd.stale = false;
    itemsEd.warnKey = "";
    itemsEd.discardArmed = false;
    itemsEd.msg = "Settings saved.";
    itemsEd.msgKind = "ok";
    if (data.options) { opts = data.options; save(K.opts, opts); }
    if (data.game) { game = data.game; save(K.game, game); renderGame(); }
    refreshLogForm();
    if (dash.loaded) renderDashboard();
    if (tab === "items") renderItemsEditor(); else renderItemsDock();
    toast("✅ Settings saved");
  }

  function itemsReload() {
    if (!itemsEd || itemsEd.saving) return;
    itemsEd.stale = false;
    itemsEd.msg = "";
    itemsEd.msgKind = "";
    itemsEd.warnKey = "";
    itemsEd.discardArmed = false;
    loadItemsEditor();
  }

  // --- item modal ---
  function itemTypeHint() {
    const t = $("i-type").value;
    const def = TYPE_OPTIONS.find(x => x.value === t);
    $("i-typeHint").textContent = def ? def.hint : "";
    $("i-removeBill").hidden = !isBillType(t);
  }

  function openItemModal(id, presetType) {
    if (!itemsEd || !itemsEd.cur || itemsEd.loading || itemsEd.error) return;
    itemDraftId = id || null;
    itemDelArmed = false;
    const existing = id ? itemsEd.cur.items.find(i => i._id === id) : null;
    if (id && !existing) return;
    const it = existing ? Object.assign({}, existing) : {
      type: presetType || "Fixed", category: "", item: "", budget: 0, dueDay: 0
    };
    $("itemModalTitle").textContent = existing ? "Edit item" : (isBillType(it.type) ? "Add bill" : "Add item");
    $("i-type").innerHTML = TYPE_OPTIONS.map(t => `<option value="${esc(t.value)}">${esc(t.label)}</option>`).join("");
    $("i-type").value = ITEM_TYPES.indexOf(it.type) !== -1 ? it.type : "Fixed";
    $("i-cat").value = it.category || "";
    $("i-item").value = it.item || "";
    $("i-budget").value = it.budget ? String(it.budget) : "";
    $("i-due").value = it.dueDay ? String(it.dueDay) : "";
    const msg = $("itemMsg");
    msg.hidden = true; msg.className = "msg err"; msg.textContent = "";
    const del = $("itemDelBtn");
    del.hidden = !existing;
    del.textContent = "Delete";
    del.classList.remove("armed");
    $("itemOkBtn").textContent = existing ? "Save item" : "Add item";
    itemTypeHint();
    $("itemModal").hidden = false;
    setTimeout(() => { try { $("i-cat").focus(); } catch (e) {} }, 50);
  }

  function closeItemModal() {
    $("itemModal").hidden = true;
    itemDraftId = null;
    itemDelArmed = false;
  }

  function itemModalOk() {
    if (!itemsEd || !itemsEd.cur) return;
    const fail = t => { const m = $("itemMsg"); m.hidden = false; m.className = "msg err"; m.textContent = t; };
    const type = $("i-type").value;
    const category = $("i-cat").value.trim();
    const name = $("i-item").value.trim();
    const bRaw = $("i-budget").value.trim();
    const dRaw = $("i-due").value.trim();
    if (ITEM_TYPES.indexOf(type) === -1) return fail("Pick a Type.");
    if (!category) return fail("Category is required.");
    if (!name) return fail("Expense Item name is required.");
    if (itemsEd.cur.items.some(x => x._id !== itemDraftId && x.item.trim().toLowerCase() === name.toLowerCase())) {
      return fail('Another item is already called "' + name + '". Item names must be unique.');
    }
    const budget = bRaw === "" ? 0 : Number(bRaw);
    if (!isFinite(budget) || budget < 0) return fail("Budget must be 0 or more.");
    let dueDay = 0;
    if (dRaw !== "") {
      dueDay = Number(dRaw);
      if (!isFinite(dueDay) || Math.floor(dueDay) !== dueDay || dueDay < 1 || dueDay > 31) {
        return fail("Due Day must be a whole number from 1 to 31, or blank for any day.");
      }
    }
    const rec = { type: type, category: category, item: name, budget: round2_(budget), dueDay: dueDay };
    if (itemDraftId) {
      const idx = itemsEd.cur.items.findIndex(x => x._id === itemDraftId);
      if (idx === -1) { closeItemModal(); return; }
      rec._id = itemDraftId;
      itemsEd.cur.items[idx] = rec;
    } else {
      rec._id = "i" + (++itemIdSeed);
      itemsEd.cur.items.push(rec);
    }
    closeItemModal();
    itemsChanged(true);
  }

  function itemModalDelete() {
    if (!itemsEd || !itemsEd.cur || !itemDraftId) return;
    const del = $("itemDelBtn");
    if (!itemDelArmed) {
      itemDelArmed = true;
      del.classList.add("armed");
      del.textContent = "Tap again to delete";
      return;
    }
    itemsEd.cur.items = itemsEd.cur.items.filter(x => x._id !== itemDraftId);
    closeItemModal();
    itemsChanged(true);
  }

  function itemsAddMethod() {
    if (!itemsEd || !itemsEd.cur) return;
    const inp = $("methodNew");
    const name = inp.value.trim();
    if (!name) return;
    if (itemsEd.cur.methods.some(m => m.toLowerCase() === name.toLowerCase())) {
      itemsEd.msg = '"' + name + '" is already a payment method.';
      itemsEd.msgKind = "err";
      renderItemsDock();
      return;
    }
    if (itemsEd.cur.methods.length >= 50) {
      itemsEd.msg = "Too many payment methods (50 max).";
      itemsEd.msgKind = "err";
      renderItemsDock();
      return;
    }
    itemsEd.cur.methods.push(name);
    itemsEd.openMore = true;
    itemsChanged(true);
    const again = $("methodNew");
    if (again) again.focus();
  }

  function itemsRemoveMethod(i) {
    if (!itemsEd || !itemsEd.cur) return;
    if (itemsEd.cur.methods.length <= 1) {
      itemsEd.msg = "Keep at least one payment method.";
      itemsEd.msgKind = "err";
      renderItemsDock();
      return;
    }
    itemsEd.cur.methods.splice(i, 1);
    itemsEd.openMore = true;
    itemsChanged(true);
  }

  // ======================= log form =======================
  // Emoji shown on the category tiles. Add new category names here; unknown ones get 🏷️.
  const CAT_ICONS = {
    "Food & Dining": "🍜",
    "Transport": "🚗",
    "Health & Fitness": "💪",
    "Loans": "🏦",
    "Housing": "🏠",
    "Utilities": "💡",
    "Credit Cards": "💳",
    "Property Tax": "🏛️",
    "Vehicle": "🛞",
    "Lifestyle": "✨",
    "Bills & Utilities": "🔌",
    "Groceries": "🛒",
    "Shopping": "🛍️",
    "Entertainment": "🎬",
    "Travel": "✈️",
    "Education": "🎓",
    "Insurance": "🛡️",
    "Subscriptions": "📱",
    "Personal Care": "💇",
    "Gifts & Donations": "🎀",
    "Savings & Investments": "💰",
    "Misc": "📦",
    "Miscellaneous": "📦",
    "Other": "📦",
    "Health": "🩺",
    "Transfers": "🔁",
    "Income": "💵"
  };

  // Each bill gets its own emoji from its name (falls back to its category icon); status is shown separately.
  const BILL_EMOJI = [
    [/road.?tax|roadtax/i, "🚗"],
    [/assessment|quit.?rent|cukai|property tax|\btax\b/i, "🏛️"], // before rent/car so "Quit Rent" and "Road Tax" resolve as intended
    [/\brent\b|mortgage|housing|sewa/i, "🏠"], [/loan|financing|pinjaman|ptptn|hire.?purchase/i, "🏦"],
    [/credit.?card|visa|mastercard|amex/i, "💳"], [/phone|mobile|postpaid|prepaid|internet|wifi|broadband|unifi|maxis|celcom|\bdigi\b|umobile/i, "📱"],
    [/electric|tnb|sesb|power/i, "💡"], [/water|air selangor|syabas/i, "💧"], [/insurance|takaful|prudential|\baia\b|allianz/i, "🛡️"],
    [/road.?tax|roadtax|\bcar\b|vehicle|toll|touch.?n.?go|parking|petrol/i, "🚗"],
    [/netflix|astro|disney|spotify|youtube|stream|subscription/i, "📺"], [/gym|fitness|yoga/i, "💪"],
    [/school|tuition|fees|education|college|\buni\b/i, "🎓"], [/maid|helper|nanny|childcare/i, "🧹"]
  ];
  function billEmoji(item, category) {
    const hit = BILL_EMOJI.find(x => x[0].test(String(item || "")));
    return hit ? hit[1] : catIcon(category);
  }

  function catIcon(name) {
    const n = String(name || "").trim();
    if (CAT_ICONS[n]) return CAT_ICONS[n];
    const hit = Object.keys(CAT_ICONS).find(k => k.toLowerCase() === n.toLowerCase());
    return hit ? CAT_ICONS[hit] : "🏷️";
  }

  function catShort(name) {
    const s = String(name || "").split("&")[0].trim();
    return s || String(name || "");
  }

  function isTransferCat(name) { return /^transfers?$/i.test(String(name || "").trim()); }
  // A category whose items are all Income-type items (the starter "Income" category, or one the user made).
  function isIncomeCat(name) {
    const inc = (opts && opts.incomes) || [];
    const c = opts && (opts.categories || []).find(x => x.name === name);
    return !!(c && c.items && c.items.length && c.items.every(i => inc.indexOf(i) !== -1));
  }
  function incomeCatName() {
    const c = opts && (opts.categories || []).find(x => isIncomeCat(x.name));
    return c ? c.name : "";
  }

  // The three tiles: the two most-logged categories, plus either the last pick from "More"
  // or the third most-logged. Fresh installs fall back to Settings order.
  // Everyday categories (Food, Transport...) before bills (Housing, Loans...) until real usage reorders them.
  function catsEverydayFirst_() {
    if (hasCatOrder_()) return orderedCategories_(); // manual drag order wins
    const types = (opts && opts.types) || {};
    const rank = c => ((c.items || []).some(i => types[i] === "Everyday") ? 0 : 1);
    return (opts.categories || []).map((c, i) => ({ c: c, i: i })).sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i).map(x => x.c);
  }

  function gridCats() {
    if (!opts || !opts.categories) return [];
    const prime = catsEverydayFirst_().map(c => c.name).filter(n => !isTransferCat(n) && !isIncomeCat(n));
    if (hasCatOrder_()) return prime.slice(0, 3); // first three in the saved order
    const order = {};
    prime.forEach((n, i) => { order[n] = i; });
    const sorted = prime.slice().sort((a, b) => (catCount[b] || 0) - (catCount[a] || 0) || order[a] - order[b]);
    const top2 = sorted.slice(0, 2);
    let pick = lastUsed.__pick;
    if (!pick || prime.indexOf(pick) === -1) {
      // keep the remembered default category visible even on old data
      pick = lastUsed.__cat && prime.indexOf(lastUsed.__cat) !== -1 ? lastUsed.__cat : "";
    }
    let third = sorted.slice(2).find(n => top2.indexOf(n) === -1) || "";
    if (pick && top2.indexOf(pick) === -1) third = pick;
    return top2.concat(third ? [third] : []).slice(0, 3);
  }

  function pageCards() { return Array.from(document.querySelectorAll("#rowsContainer .row-card")); }

  function renderTiles(card) {
    const grid = card.querySelector(".cat-grid");
    const cur = card.querySelector(".f-cat").value;
    const cats = gridCats();
    const moreOn = !!cur && cats.indexOf(cur) === -1;
    const shorts = cats.map(catShort);
    const label = (n, i) => (shorts.indexOf(shorts[i]) === shorts.lastIndexOf(shorts[i]) ? shorts[i] : n); // "Food & Dining" vs "Food & Groceries" must not both read "Food"
    grid.innerHTML = cats.map((n, i) =>
      `<button type="button" class="cat-tile${n === cur ? " on" : ""}" data-cat="${esc(n)}" aria-pressed="${n === cur}">` +
      `<span class="ci">${catIcon(n)}</span><span class="cl">${esc(label(n, i))}</span></button>`
    ).join("") +
      `<button type="button" class="cat-tile more${moreOn ? " on" : ""}" data-more="1" aria-label="More categories">` +
      `<span class="ci">⋯</span><span class="cl">More</span></button>`;
  }

  function prefillFromLast(card) {
    const item = card.querySelector(".f-item").value;
    const last = lastUsed[item];
    if (last && last.method && opts.methods.indexOf(last.method) !== -1) setMethod(card, last.method);
  }


  function setMethod(card, method) {
    card.querySelector(".f-method").value = method;
    const box = card.querySelector(".f-chips");
    box.innerHTML = orderedMethods_().map(m => {
      const label = methodLabel(m);
      const short = label !== m;
      return `<button type="button" class="chip${m === method ? " on" : ""}" data-m="${esc(m)}" aria-pressed="${m === method}" title="${esc(m)}"${short ? ` aria-label="${esc(m)}"` : ""}><span class="chip-ico" aria-hidden="true">${methodIcon(m)}</span>${esc(label)}</button>`;
    }).join("");
    // Keep the selected method visible when the single-row chip list scrolls horizontally.
    const on = box.querySelector(".chip.on");
    if (on && box.clientWidth && box.scrollWidth > box.clientWidth + 4) {
      box.scrollLeft = Math.max(0, on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2);
    }
  }

  function renderItems(card) {
    const field = card.querySelector(".items-field");
    const chips = card.querySelector(".items-chips");
    const itemInp = card.querySelector(".f-item");
    const catName = card.querySelector(".f-cat").value;
    const cat = catName && opts ? opts.categories.find(c => c.name === catName) : null;
    if (!cat) {
      field.hidden = true;
      chips.innerHTML = "";
      itemInp.value = "";
      return;
    }
    const items = orderedItems_(cat);
    field.hidden = false;
    let auto = false;
    if (items.length === 1) {
      auto = itemInp.value !== items[0];
      itemInp.value = items[0];
    } else if (items.indexOf(itemInp.value) === -1) {
      itemInp.value = "";
    }
    chips.innerHTML = items.map(i =>
      `<button type="button" class="chip${itemInp.value === i ? " on" : ""}" data-item="${esc(i)}" aria-pressed="${itemInp.value === i}">${esc(i)}</button>`
    ).join("") + `<button type="button" class="chip add-item" data-additem="1" aria-label="Add a new item">＋ New item</button>`;
    if (auto) prefillFromLast(card);
  }

  function chooseCategory(card, name, fromMore) {
    const prev = card.querySelector(".f-cat").value;
    card.querySelector(".f-cat").value = name;
    card.dataset.picked = "1";
    if (prev !== name) card.querySelector(".f-item").value = "";
    if (fromMore) { lastUsed.__pick = name; save(K.last, lastUsed); }
    pageCards().forEach(renderTiles); // the tiles are shared by every page
    renderItems(card);
    card.classList.remove("invalid");
    card.querySelector(".cat-grid").classList.remove("field-missing");
    card.querySelector(".items-chips").classList.remove("field-missing");
    updateSaveLabel();
  }

  // ---- quick-add item from the Log form ----
  let quickItemCard = null, quickItemBusy = false;

  function quickItemInferType_(category, isIncome) {
    if (isIncome) return "Income";
    const types = (opts && opts.types) || {};
    const cat = opts && (opts.categories || []).find(c => c.name === category);
    if (cat && cat.items && cat.items.length) {
      const count = {};
      cat.items.forEach(n => { const t = types[n]; if (t) count[t] = (count[t] || 0) + 1; });
      const best = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
      if (best && ITEM_TYPES.indexOf(best) !== -1) return best;
    }
    return "Everyday";
  }

  function quickItemTypeHint_() {
    const def = TYPE_OPTIONS.find(x => x.value === $("qi-type").value);
    $("qi-typeHint").textContent = def ? def.hint : "";
  }

  function openQuickItemModal(card) {
    if (!cfg || !opts) return;
    if (offline()) { toast("📴 Adding an item needs a connection", { ms: 3000 }); return; }
    quickItemCard = card;
    quickItemBusy = false;
    const cur = card.querySelector(".f-cat").value || "";
    const isInc = card.dataset.kind === "income" || isIncomeCat(cur);
    $("qi-cat").textContent = cur ? catIcon(cur) + "  " + cur : "";
    $("qi-type").innerHTML = TYPE_OPTIONS.map(t => `<option value="${esc(t.value)}">${esc(t.label)}</option>`).join("");
    $("qi-type").value = quickItemInferType_(cur, isInc);
    quickItemTypeHint_();
    $("qi-name").value = "";
    const msg = $("qiMsg"); msg.hidden = true; msg.textContent = "";
    $("qiSave").disabled = false; $("qiSave").textContent = "Add item";
    $("quickItemModal").hidden = false;
    setTimeout(() => { try { $("qi-name").focus(); } catch (e) {} }, 50);
  }

  function closeQuickItemModal() {
    $("quickItemModal").hidden = true;
    quickItemCard = null;
    quickItemBusy = false;
  }

  function applyQuickItem_(card, category, item, data) {
    if (data && data.options) opts = data.options;
    if (data && data.game) { game = data.game; renderGame(); }
    if (opts) save(K.opts, opts);
    refreshLogForm();
    if (!card || !card.isConnected) card = pageCards()[pageIdx] || pageCards()[0] || null;
    if (!card) return;
    const wantKind = isIncomeCat(category) ? "income" : "expense";
    if (card.dataset.kind !== wantKind) {
      if (wantKind === "expense" || incomeCatName()) setKind(card, wantKind);
    }
    const catInp = card.querySelector(".f-cat");
    const itemInp = card.querySelector(".f-item");
    card.dataset.picked = "1";
    catInp.value = category;
    itemInp.value = item;
    renderTiles(card);
    renderItems(card);
    itemInp.value = item;
    card.querySelectorAll(".items-chips .chip[data-item]").forEach(x => {
      const on = x.dataset.item === item;
      x.classList.toggle("on", on);
      x.setAttribute("aria-pressed", on);
    });
    card.classList.remove("invalid");
    card.querySelector(".items-chips").classList.remove("field-missing");
    card.querySelector(".cat-grid").classList.remove("field-missing");
    prefillFromLast(card);
    updateSaveLabel();
  }

  async function quickItemSave() {
    if (quickItemBusy || !quickItemCard) return;
    const fail = t => { const m = $("qiMsg"); m.hidden = false; m.className = "msg err"; m.textContent = t; };
    const name = $("qi-name").value.trim();
    const category = (quickItemCard.querySelector(".f-cat").value || "").trim();
    const type = $("qi-type").value;
    if (!name) return fail("Item name is required.");
    if (!category) return fail("Category is required.");
    if (ITEM_TYPES.indexOf(type) === -1) return fail("Pick a Type.");
    const card = quickItemCard;
    quickItemBusy = true;
    const btn = $("qiSave"); btn.disabled = true; btn.textContent = "Adding…";
    $("qiMsg").hidden = true;
    try {
      const cur = await api("getSettings");
      if (!cur || !cur.settings) throw new ApiError("The server sent an unexpected reply. Try again.", "server");
      const dup = (cur.settings.items || []).find(i => String(i.item || "").trim().toLowerCase() === name.toLowerCase());
      if (dup) {
        opts = formOptionsFrom_(cur.settings);
        save(K.opts, opts);
        closeQuickItemModal();
        applyQuickItem_(card, dup.category, dup.item, null);
        toast('"' + name + '" already exists — selected it', { ms: 3000 });
        return;
      }
      const next = itemsCopy_(cur.settings);
      next.items.push({ type: type, category: category, item: name, budget: 0, dueDay: 0 });
      const data = await api("saveSettings", { settings: itemsPlain_(next), expected: cur.settings });
      if (!data || data.ok === false || !data.settings) {
        if (data && data.stale) return fail("Settings were changed on another device. Close this dialog and try again.");
        return fail((data && data.message) || "Couldn't add the item. Try again.");
      }
      closeQuickItemModal();
      applyQuickItem_(card, category, name, data);
      if (dash.loaded) renderDashboard();
      toast("✅ Added item: " + name, { ms: 2500 });
    } catch (e) {
      if (e && e.code === "bad_action") {
        fail("Your Apps Script deployment doesn't have saveSettings yet. In Apps Script, replace Code.gs with the updated copy (budget-quest-app/Code.gs) and deploy a New version, then try again.");
      } else if (handleAuth(e)) {
        closeQuickItemModal();
      } else {
        fail(friendlyError(e));
      }
    } finally {
      if (!$("quickItemModal").hidden) {
        quickItemBusy = false;
        btn.disabled = false; btn.textContent = "Add item";
      }
    }
  }

  // ---- long-press / drag to reorder Log pickers (categories, items, payment methods) ----
  function reorderHit_(target) {
    if (!target || !target.closest) return null;
    const tile = target.closest(".cat-grid .cat-tile[data-cat]");
    if (tile) return { kind: "catGrid", el: tile, container: tile.parentElement, selector: ".cat-tile[data-cat]" };
    const sheetCat = target.closest("#catSheetList .sheet-cat");
    if (sheetCat) return { kind: "sheetCats", el: sheetCat, container: sheetCat.parentElement, selector: ".sheet-cat" };
    const itemChip = target.closest(".items-chips .chip[data-item]");
    if (itemChip) return { kind: "items", el: itemChip, container: itemChip.parentElement, selector: ".chip[data-item]" };
    const methodChip = target.closest(".f-chips .chip[data-m]");
    if (methodChip) return { kind: "methods", el: methodChip, container: methodChip.parentElement, selector: ".chip[data-m]" };
    return null;
  }

  function reorderKeys_(st, els) {
    return els.map(el => st.kind === "items" ? el.dataset.item : st.kind === "methods" ? el.dataset.m : el.dataset.cat);
  }

  function reorderGhostMove_(st, x, y) {
    if (!st.ghost) return;
    st.ghost.style.transform = "translate3d(" + (x - st.grabX) + "px," + (y - st.grabY) + "px,0) scale(1.04)";
  }

  function reorderAutoScroll_(st, x) {
    const c = st.container;
    if (!c || c.scrollWidth <= c.clientWidth + 4) return;
    const r = c.getBoundingClientRect();
    if (x < r.left + 28) c.scrollLeft -= 12;
    else if (x > r.right - 28) c.scrollLeft += 12;
  }

  function reorderDragOver_(st, x, y) {
    reorderAutoScroll_(st, x);
    const under = document.elementFromPoint(x, y);
    const target = under && under.closest ? under.closest(st.selector) : null;
    if (!target || target === st.el || !st.container.contains(target)) return;
    const kids = Array.from(st.container.querySelectorAll(st.selector));
    const from = kids.indexOf(st.el), to = kids.indexOf(target);
    if (from === -1 || to === -1) return;
    st.moved = true;
    if (to > from) st.container.insertBefore(st.el, target.nextSibling);
    else st.container.insertBefore(st.el, target);
  }

  function reorderActivate_(st) {
    if (!st || reorderState !== st || st.active) return;
    if (!st.el.isConnected) { reorderEnd_(st, false); return; }
    clearTimeout(st.timer);
    st.pending = false;
    st.active = true;
    const rect = st.el.getBoundingClientRect();
    st.grabX = st.startX - rect.left;
    st.grabY = st.startY - rect.top;
    st.initialOrder = reorderKeys_(st, Array.from(st.container.querySelectorAll(st.selector)));
    const ghost = st.el.cloneNode(true);
    ghost.classList.add("drag-ghost");
    ghost.removeAttribute("data-item");
    ghost.removeAttribute("data-m");
    ghost.removeAttribute("data-cat");
    ghost.style.width = rect.width + "px";
    ghost.style.height = rect.height + "px";
    ghost.style.left = "0px";
    ghost.style.top = "0px";
    document.body.appendChild(ghost);
    st.ghost = ghost;
    st.el.classList.add("drag-source");
    document.documentElement.classList.add("reorder-drag");
    reorderGhostMove_(st, st.lastX, st.lastY);
    try { if (navigator.vibrate) navigator.vibrate(10); } catch (e) {}
  }

  function commitReorder_(st) {
    const els = Array.from(st.container.querySelectorAll(st.selector));
    const keys = reorderKeys_(st, els);
    if (keys.join("\u0001") === st.initialOrder.join("\u0001")) return;
    if (st.kind === "items") {
      const card = st.container.closest(".row-card");
      const catName = card ? card.querySelector(".f-cat").value : "";
      if (!catName) return;
      orderData.items[catName] = keys.slice();
      save(K.order, orderData);
      pageCards().forEach(c => renderItems(c));
      return;
    }
    if (st.kind === "methods") {
      orderData.methods = keys.slice();
      save(K.order, orderData);
      pageCards().forEach(c => {
        const m = c.querySelector(".f-method").value;
        setMethod(c, opts.methods.indexOf(m) !== -1 ? m : (orderedMethods_()[0] || ""));
      });
      return;
    }
    let full;
    if (st.kind === "catGrid") {
      full = hasCatOrder_() ? orderedCategories_().map(c => c.name) : st.initialOrder.concat(
        catsEverydayFirst_().map(c => c.name).filter(n => st.initialOrder.indexOf(n) === -1)
      );
      const slots = st.initialOrder.map(n => full.indexOf(n));
      st.initialOrder.forEach((n, i) => { if (slots[i] !== -1) full[slots[i]] = keys[i]; });
    } else {
      const rest = catsEverydayFirst_().map(c => c.name).filter(n => keys.indexOf(n) === -1);
      full = keys.concat(rest);
    }
    orderData.cats = full;
    save(K.order, orderData);
    pageCards().forEach(c => { renderTiles(c); renderItems(c); });
    if (sheetCard && !$("catSheet").hidden) openMoreSheet(sheetCard);
  }

  function reorderEnd_(st, commit) {
    if (!st) return;
    if (reorderState === st) reorderState = null;
    clearTimeout(st.timer);
    if (st.ghost && st.ghost.parentNode) st.ghost.parentNode.removeChild(st.ghost);
    if (st.el) st.el.classList.remove("drag-source");
    document.documentElement.classList.remove("reorder-drag");
    if (st.active) {
      suppressClickUntil = Date.now() + 400;
      if (commit) {
        if (st.moved) commitReorder_(st);
        else openPickActionsFromHit_(st); // held still and released -> rename menu
      }
    }
  }

  function reorderStart_(hit, x, y, touch, id) {
    if (reorderState || !hit) return;
    if (hit.container.querySelectorAll(hit.selector).length < 2) return;
    reorderState = {
      kind: hit.kind, el: hit.el, container: hit.container, selector: hit.selector,
      touch: !!touch, touchId: id, startX: x, startY: y, lastX: x, lastY: y,
      pending: true, active: false, moved: false, timer: 0, ghost: null, initialOrder: []
    };
    const st = reorderState;
    st.timer = setTimeout(() => { if (reorderState === st && st.pending) reorderActivate_(st); }, 380);
  }

  function reorderCancelPending_(st) {
    if (!st) return;
    clearTimeout(st.timer);
    if (reorderState === st) reorderState = null;
  }

  function initReorder_() {
    document.addEventListener("touchstart", e => {
      if (reorderState || e.touches.length !== 1) return;
      const t = e.touches[0];
      const hit = reorderHit_(e.target);
      if (!hit) return;
      reorderStart_(hit, t.clientX, t.clientY, true, t.identifier);
    }, { passive: true });
    document.addEventListener("touchmove", e => {
      const st = reorderState;
      if (!st || !st.touch) return;
      const list = e.touches && e.touches.length ? Array.from(e.touches) : [];
      const t = list.find(x => x.identifier === st.touchId) || list[0];
      if (!t) return;
      if (!st.active) {
        if (Math.abs(t.clientX - st.startX) > 8 || Math.abs(t.clientY - st.startY) > 8) { reorderCancelPending_(st); return; }
        st.lastX = t.clientX; st.lastY = t.clientY;
        return;
      }
      if (e.cancelable) e.preventDefault();
      st.lastX = t.clientX; st.lastY = t.clientY;
      reorderGhostMove_(st, t.clientX, t.clientY);
      reorderDragOver_(st, t.clientX, t.clientY);
    }, { passive: false });
    document.addEventListener("touchend", e => {
      const st = reorderState;
      if (!st || !st.touch) return;
      const changed = e.changedTouches && Array.from(e.changedTouches);
      if (changed && !changed.some(x => x.identifier === st.touchId)) return;
      if (st.active) reorderEnd_(st, true); else reorderCancelPending_(st);
    }, { passive: true });
    document.addEventListener("touchcancel", () => {
      const st = reorderState;
      if (!st || !st.touch) return;
      if (st.active) reorderEnd_(st, true); else reorderCancelPending_(st);
    }, { passive: true });
    document.addEventListener("mousedown", e => {
      if (e.button !== 0 || reorderState) return;
      const hit = reorderHit_(e.target);
      if (!hit) return;
      reorderStart_(hit, e.clientX, e.clientY, false, 0);
    });
    document.addEventListener("mousemove", e => {
      const st = reorderState;
      if (!st || st.touch) return;
      if (!st.active) {
        if (Math.abs(e.clientX - st.startX) < 5 && Math.abs(e.clientY - st.startY) < 5) return;
        st.lastX = e.clientX; st.lastY = e.clientY;
        reorderActivate_(st);
        return;
      }
      e.preventDefault();
      st.lastX = e.clientX; st.lastY = e.clientY;
      reorderGhostMove_(st, e.clientX, e.clientY);
      reorderDragOver_(st, e.clientX, e.clientY);
    });
    document.addEventListener("mouseup", () => {
      const st = reorderState;
      if (!st || st.touch) return;
      if (st.active) reorderEnd_(st, true); else reorderCancelPending_(st);
    });
    document.addEventListener("contextmenu", e => {
      if (reorderState) { e.preventDefault(); return; }
      const hit = reorderHit_(e.target);
      if (hit) { e.preventDefault(); openPickActionsFromHit_(hit); }
    }, false);
    document.addEventListener("click", e => {
      if (Date.now() < suppressClickUntil) { e.preventDefault(); e.stopPropagation(); }
    }, true);
    window.addEventListener("blur", () => {
      const st = reorderState;
      if (!st) return;
      if (st.active) reorderEnd_(st, true); else reorderCancelPending_(st);
    });
  }

  // ---- hold-and-release action sheet + rename (items, categories, payment methods) ----
  let pickActionTarget = null, renameState = null;

  function openPickActionsFromHit_(hit) {
    if (!hit || !hit.el) return;
    const kind = hit.kind === "items" ? "item" : hit.kind === "methods" ? "method" : "category";
    const name = hit.kind === "items" ? hit.el.dataset.item : hit.kind === "methods" ? hit.el.dataset.m : hit.el.dataset.cat;
    if (!name) return;
    if (kind === "category" && (isTransferCat(name) || isIncomeCat(name))) {
      toast("Transfers and Income categories can't be renamed here.", { ms: 2500 });
      return;
    }
    let category = "";
    if (kind === "item") {
      const card = hit.el.closest(".row-card");
      category = card ? card.querySelector(".f-cat").value : "";
    }
    pickActionTarget = { kind: kind, name: name, category: category };
    $("pickSheetTitle").textContent = name;
    $("pickRenameBtn").innerHTML = `<span class="ci">✏️</span><span>Rename ${kind}…</span>`;
    $("pickSheet").hidden = false;
  }

  function closePickSheet() {
    $("pickSheet").hidden = true;
    pickActionTarget = null;
  }

  function closeRenameModal() {
    $("renameModal").hidden = true;
    renameState = null;
  }

  function openRenameModal(target) {
    if (!target) return;
    if (offline()) { toast("📴 Renaming needs a connection", { ms: 3000 }); return; }
    renameState = { target: target, snapshot: null, usage: {}, warned: false, busy: false };
    $("renameTitle").textContent = target.kind === "category" ? "Rename category" : target.kind === "item" ? "Rename item" : "Rename payment method";
    $("renameInput").value = target.name;
    $("renameNote").hidden = false;
    $("renameNote").textContent = target.kind === "category"
      ? "Updates the category on every item in it. Past entries keep the old category name."
      : target.kind === "item"
        ? "Past entries keep the old item name, so they won't match the new one."
        : "Past entries keep the old payment method name.";
    $("renameWarn").hidden = true; $("renameWarn").textContent = "";
    $("renameMsg").hidden = true; $("renameMsg").textContent = "";
    $("renameSave").disabled = false; $("renameSave").textContent = "Rename";
    $("renameModal").hidden = false;
    setTimeout(() => { try { $("renameInput").focus(); $("renameInput").select(); } catch (e) {} }, 50);
  }

  function renameResetWarn() {
    if (!renameState || !renameState.warned) return;
    renameState.warned = false;
    renameState.snapshot = null;
    $("renameWarn").hidden = true; $("renameWarn").textContent = "";
    $("renameSave").textContent = "Rename";
  }

  function validateRename_(kind, oldName, newName, settings) {
    const items = settings.items || [];
    if (kind === "item") {
      if (!items.some(i => String(i.item || "").trim() === oldName)) return "That item no longer exists in Settings.";
      if (items.some(i => String(i.item || "").trim() !== oldName && String(i.item || "").trim().toLowerCase() === newName.toLowerCase())) {
        return 'Another item is already called "' + newName + '".';
      }
    } else if (kind === "category") {
      if (!items.some(i => String(i.category || "").trim() === oldName)) return "That category no longer exists in Settings.";
    } else if (kind === "method") {
      const methods = settings.methods || [];
      if (!methods.some(m => String(m || "").trim() === oldName)) return "That payment method no longer exists in Settings.";
      if (methods.some(m => String(m || "").trim() !== oldName && String(m || "").trim().toLowerCase() === newName.toLowerCase())) {
        return 'Another payment method is already called "' + newName + '".';
      }
    }
    return "";
  }

  function renameImpact_(kind, oldName, settings, usage) {
    const items = settings.items || [];
    if (kind === "item") {
      const used = Number((usage && (usage[oldName] || usage[String(oldName).trim()])) || 0);
      return { affectedItems: 1, affectedEntries: used };
    }
    if (kind === "category") {
      const names = items.filter(i => String(i.category || "").trim() === oldName).map(i => String(i.item || "").trim());
      let entries = 0;
      names.forEach(n => { entries += Number((usage && usage[n]) || 0); });
      return { affectedItems: names.length, affectedEntries: entries };
    }
    return { affectedItems: 0, affectedEntries: 0 };
  }

  function applyRenameResult_(target, newName, data) {
    const old = target.name;
    if (target.kind === "item") {
      pageCards().forEach(c => { const ii = c.querySelector(".f-item"); if (ii && ii.value === old) ii.value = newName; });
      if (lastUsed[old]) { lastUsed[newName] = lastUsed[old]; delete lastUsed[old]; }
      save(K.last, lastUsed);
      Object.keys(orderData.items || {}).forEach(k => {
        const list = orderData.items[k];
        if (list && list.indexOf(old) !== -1) orderData.items[k] = list.map(x => x === old ? newName : x);
      });
    } else if (target.kind === "category") {
      pageCards().forEach(c => { const ci = c.querySelector(".f-cat"); if (ci && ci.value === old) ci.value = newName; });
      if (lastUsed.__cat === old) lastUsed.__cat = newName;
      if (lastUsed.__pick === old) lastUsed.__pick = newName;
      save(K.last, lastUsed);
      if (orderData.cats && orderData.cats.length) {
        orderData.cats = orderData.cats.map(x => x === old ? newName : x).filter((x, i, a) => a.indexOf(x) === i);
      }
      if (orderData.items && orderData.items[old]) {
        const merged = (orderData.items[newName] || []).slice();
        orderData.items[old].forEach(n => { if (merged.indexOf(n) === -1) merged.push(n); });
        orderData.items[newName] = merged;
        delete orderData.items[old];
      }
    } else if (target.kind === "method") {
      pageCards().forEach(c => { const mi = c.querySelector(".f-method"); if (mi && mi.value === old) mi.value = newName; });
      if (lastUsed.__method === old) { lastUsed.__method = newName; save(K.last, lastUsed); }
      if (orderData.methods && orderData.methods.length) {
        orderData.methods = orderData.methods.map(x => x === old ? newName : x).filter((x, i, a) => a.indexOf(x) === i);
      }
    }
    save(K.order, orderData);
    if (data && data.options) opts = data.options;
    if (data && data.game) { game = data.game; save(K.game, game); renderGame(); }
    if (opts) save(K.opts, opts);
    refreshLogForm();
  }

  async function renameSave() {
    if (!renameState || renameState.busy) return;
    const st = renameState;
    const target = st.target;
    const newName = $("renameInput").value.trim();
    const fail = t => { const m = $("renameMsg"); m.hidden = false; m.className = "msg err"; m.textContent = t; };
    $("renameMsg").hidden = true;
    if (!newName) return fail("Enter a name.");
    if (newName === target.name) return fail("That's the same name.");
    st.busy = true;
    const btn = $("renameSave");
    btn.disabled = true;
    btn.textContent = "Checking…";
    try {
      let settings = st.snapshot;
      let usage = st.usage || {};
      if (!settings) {
        const cur = await api("getSettings");
        if (!cur || !cur.settings) throw new ApiError("The server sent an unexpected reply. Try again.", "server");
        const invalid = validateRename_(target.kind, target.name, newName, cur.settings);
        if (invalid) { st.busy = false; btn.disabled = false; btn.textContent = st.warned ? "Rename anyway" : "Rename"; return fail(invalid); }
        const impact = renameImpact_(target.kind, target.name, cur.settings, cur.usage || {});
        const mergeCat = target.kind === "category" && (cur.settings.items || []).some(i => String(i.category || "").trim() === newName);
        let warning = "";
        if (target.kind === "item" && impact.affectedEntries > 0) {
          warning = impact.affectedEntries + " past " + (impact.affectedEntries === 1 ? "entry keeps" : "entries keep") + " the old item name and won't match the new one.";
        } else if (target.kind === "category") {
          const partsWarn = [];
          if (impact.affectedItems > 1) partsWarn.push("This renames the category on " + impact.affectedItems + " items.");
          if (mergeCat) partsWarn.push('"' + newName + '" already exists, so those items will merge into it.');
          if (impact.affectedEntries > 0) {
            partsWarn.push(impact.affectedEntries + " past " + (impact.affectedEntries === 1 ? "entry keeps" : "entries keep") + " the old category name and won't match the new one.");
          }
          if (partsWarn.length) warning = partsWarn.join(" ");
        }
        if (warning && !st.warned) {
          st.warned = true;
          st.snapshot = cur.settings;
          st.usage = cur.usage || {};
          const box = $("renameWarn");
          box.hidden = false;
          box.textContent = warning + " Rename anyway?";
          st.busy = false; btn.disabled = false; btn.textContent = "Rename anyway";
          return;
        }
        st.snapshot = cur.settings;
        st.usage = cur.usage || {};
        settings = cur.settings;
        usage = cur.usage || {};
      } else {
        const invalid = validateRename_(target.kind, target.name, newName, settings);
        if (invalid) { st.busy = false; btn.disabled = false; btn.textContent = st.warned ? "Rename anyway" : "Rename"; return fail(invalid); }
      }
      const next = itemsCopy_(settings);
      if (target.kind === "item") {
        const idx = next.items.findIndex(i => i.item === target.name);
        if (idx === -1) throw new Error("That item no longer exists in Settings.");
        next.items[idx].item = newName;
      } else if (target.kind === "category") {
        let changed = 0;
        next.items.forEach(i => { if (i.category === target.name) { i.category = newName; changed++; } });
        if (!changed) throw new Error("That category no longer exists in Settings.");
      } else if (target.kind === "method") {
        const idx = next.methods.indexOf(target.name);
        if (idx === -1) throw new Error("That payment method no longer exists in Settings.");
        next.methods[idx] = newName;
      }
      const data = await api("saveSettings", { settings: itemsPlain_(next), expected: settings });
      if (!data || data.ok === false || !data.settings) {
        st.busy = false; btn.disabled = false; btn.textContent = "Rename";
        st.snapshot = null; st.warned = false;
        $("renameWarn").hidden = true;
        if (data && data.stale) return fail("Settings were changed on another device. Try again.");
        return fail((data && data.message) || "Couldn't rename. Try again.");
      }
      applyRenameResult_(target, newName, data);
      closeRenameModal();
      if (sheetCard && !$("catSheet").hidden) openMoreSheet(sheetCard);
      if (dash.loaded) renderDashboard();
      toast("✅ Renamed to " + newName, { ms: 2500 });
    } catch (e) {
      st.busy = false; btn.disabled = false; btn.textContent = st.warned ? "Rename anyway" : "Rename";
      if (e && e.code === "bad_action") {
        fail("Your Apps Script deployment doesn't have saveSettings yet. In Apps Script, replace Code.gs with the updated copy (budget-quest-app/Code.gs) and deploy a New version, then try again.");
      } else if (handleAuth(e)) {
        closeRenameModal();
      } else {
        fail(friendlyError(e));
      }
    } finally {
      if (renameState === st && !$("renameModal").hidden) {
        st.busy = false;
        btn.disabled = false;
        if (btn.textContent === "Checking…") btn.textContent = st.warned ? "Rename anyway" : "Rename";
      }
    }
  }


  // Money typed on any phone keyboard. Samsung and some Gboard layouts offer "," as the decimal key, which a
  // type="number" input rejects (value comes back empty), so these are text inputs with a decimal keypad.
  // Typing: the first "." or "," is the decimal point, anything else is dropped. Pasting "1,050.00" or
  // "RM 1.050,50" is read as a whole. Max 2 decimals, max 7 whole digits, no leading zeros ("007" -> "7").
  function cleanMoney(raw, pasted) {
    let s = String(raw == null ? "" : raw).replace(/[^\d.,]/g, "");
    if (!s) return "";
    let intPart, frac = "", hasSep = false;
    const dots = (s.match(/\./g) || []).length, commas = (s.match(/,/g) || []).length;
    if (pasted && (dots + commas) > 1) {
      // several separators: the last one is the decimal point only when it is the only one of its kind
      const last = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
      const ch = s[last], same = ch === "." ? dots : commas;
      if (same === 1 && s.length - last - 1 <= 2) { hasSep = true; intPart = s.slice(0, last).replace(/[.,]/g, ""); frac = s.slice(last + 1); }
      else intPart = s.replace(/[.,]/g, ""); // all thousands separators
    } else if (pasted && commas === 1 && dots === 0 && /^\d{1,3},\d{3}$/.test(s)) {
      intPart = s.replace(",", ""); // "1,050" pasted = one thousand and fifty
    } else {
      const i = s.search(/[.,]/);
      if (i === -1) intPart = s;
      else { hasSep = true; intPart = s.slice(0, i); frac = s.slice(i + 1).replace(/[.,]/g, ""); }
    }
    intPart = intPart.replace(/^0+(?=\d)/, "").slice(0, 7);
    if (hasSep) return (intPart || "0") + "." + frac.slice(0, 2);
    return intPart;
  }


  // ---- Cents-first amount (Log form) ----
  // Digits shift in from the right like a payment terminal: 1, 0, 5, 0 shows 0.01, 0.10, 1.05, 10.50.
  // Backspace removes the last digit. Typing "." or "," switches that field to normal decimal typing, so
  // "17" then "." then "5" gives 17.5 (the digits typed so far become the whole ringgit part).
  // A pasted amount is read as a normal amount ("1,050.00" -> 1050.00).
  const amtCents = d => { if (!d) return ""; const n = d.padStart(3, "0"); return n.slice(0, -2) + "." + n.slice(-2); };
  const amtShow = st => (st.mode === "cents" ? amtCents(st.s) : st.s);
  function amtKey(st, ch) {
    if (/\d/.test(ch)) {
      if (st.mode === "cents") { const d = (st.s + ch).replace(/^0+/, ""); return d.length > 9 ? st : { mode: "cents", s: d }; }
      const dot = st.s.indexOf(".");
      if (dot === -1) return st.s.length >= 7 ? st : { mode: "lit", s: (st.s + ch).replace(/^0+(?=\d)/, "") };
      return st.s.length - dot - 1 >= 2 ? st : { mode: "lit", s: st.s + ch };
    }
    if (ch === "." || ch === ",") {
      if (st.mode === "cents") return { mode: "lit", s: (st.s ? String(parseInt(st.s, 10)) : "0") + "." };
      return st.s.indexOf(".") === -1 ? { mode: "lit", s: (st.s || "0") + "." } : st;
    }
    return st;
  }
  function amtBack(st) {
    if (st.mode === "cents") return { mode: "cents", s: st.s.slice(0, -1) };
    const s = st.s.slice(0, -1);
    return s ? { mode: "lit", s: s } : { mode: "cents", s: "" };
  }
  function onAmtInput(el, inputType) {
    const old = el.dataset.prev || "", nv = el.value;
    let st = el._amt || (old ? { mode: "lit", s: cleanMoney(old) } : { mode: "cents", s: "" });
    if (!nv) st = { mode: "cents", s: "" };
    else if (nv.length === old.length + 1 && nv.startsWith(old)) st = amtKey(st, nv.slice(-1));        // one key typed
    else if (nv.length === old.length - 1 && old.startsWith(nv)) st = amtBack(st);                       // backspace
    else if (inputType !== "insertFromPaste" && /^[\d.,]$/.test(nv)) st = amtKey({ mode: "cents", s: "" }, nv); // typed over a selection
    else { const c = cleanMoney(nv, true); st = c ? { mode: "lit", s: c } : { mode: "cents", s: "" }; }      // paste, cut, drag
    el._amt = st;
    const out = amtShow(st);
    el.value = out;
    el.dataset.prev = out;
    try { el.setSelectionRange(out.length, out.length); } catch (err) { /* caret stays where the browser put it */ }
  }

  // Keep the field being typed in visible above the software keyboard and the sticky Save dock.
  function keepFieldVisible() {
    const el = document.activeElement;
    if (!el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || /^(date|checkbox|radio|button)$/.test(el.type)) return;
    const vv = window.visualViewport;
    let bottom = vv ? vv.height : window.innerHeight;
    const dock = document.querySelector(".log-dock:not([hidden])");
    if (dock && dock.getClientRects().length) bottom = Math.min(bottom, dock.getBoundingClientRect().top);
    const bar = document.querySelector(".topbar");
    const top = (bar ? bar.getBoundingClientRect().bottom : 0) + 8;
    const r = el.getBoundingClientRect();
    if (r.bottom > bottom - 12) window.scrollBy({ top: r.bottom - bottom + 24, behavior: "smooth" });
    else if (r.top < top) window.scrollBy({ top: r.top - top - 16, behavior: "smooth" });
  }

  // Expense / Income switch on a Log card. Income pins the category to the Income category and shows its items.
  function setKind(card, kind) {
    const inc = kind === "income" ? incomeCatName() : "";
    if (kind === "income" && !inc) return;
    card.dataset.kind = kind;
    card.dataset.picked = "1";
    card.querySelectorAll(".kind-seg button").forEach(b => {
      const on = b.dataset.kind === kind;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on);
    });
    const catInp = card.querySelector(".f-cat");
    card.querySelector(".f-item").value = "";
    if (kind === "income") catInp.value = inc;
    else catInp.value = lastUsed.__cat && opts.categories.some(c => c.name === lastUsed.__cat) && !isIncomeCat(lastUsed.__cat) ? lastUsed.__cat : "";
    card.querySelector(".cat-grid").hidden = kind === "income";
    card.querySelector(".cat-label").hidden = kind === "income";
    card.querySelector(".pay-field label").firstChild.textContent = kind === "income" ? "Received via " : "Paid with ";
    renderTiles(card);
    renderItems(card);
    updateSaveLabel();
  }

  function openMoreSheet(card) {
    sheetCard = card;
    const cur = card.querySelector(".f-cat").value;
    $("catSheetList").innerHTML = catsEverydayFirst_().filter(c => !isIncomeCat(c.name)).map(c =>
      `<button type="button" class="sheet-cat${c.name === cur ? " on" : ""}" data-cat="${esc(c.name)}">` +
      `<span class="ci">${catIcon(c.name)}</span><span>${esc(c.name)}</span></button>`
    ).join("");
    $("catSheetReset").hidden = !hasCatOrder_();
    $("catSheet").hidden = false;
  }

  function closeCatSheet() {
    $("catSheet").hidden = true;
    sheetCard = null;
  }

  function dateLabel(iso) {
    if (!iso) return "Pick date ▾";
    if (iso === todayISO()) return "Today ▾";
    const y = new Date(); y.setDate(y.getDate() - 1);
    if (iso === toISO(y)) return "Yesterday ▾";
    return fmtDMY(iso) + " ▾";
  }

  // ======================= receipt images (Google mode, online-only) =======================
  const receiptMode = () => currentMode() === "google";

  function receiptFileName(date, amount, item, id) {
    const safe = String(item || "receipt").replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "receipt";
    const tail = String(id || "").replace(/[^a-z0-9]/gi, "").slice(-8) || Date.now().toString(36);
    return (date || todayISO()) + "_" + Number(amount || 0).toFixed(2) + "_" + safe + "_" + tail + ".jpg";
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

  function refreshCardReceipt_(card) {
    const field = card && card.querySelector(".receipt-field");
    if (!field) return;
    const on = receiptMode();
    field.hidden = !on;
    if (!on) return;
    const off = offline();
    const busy = !!(card._receiptBusy || card._scanStatus);
    const pickers = card.querySelectorAll("[data-receipt-pick]");
    pickers.forEach(b => { b.disabled = off || busy; });
    const note = card.querySelector(".receipt-note");
    let msg = "";
    if (off) msg = "Receipts need a connection.";
    else if (card._receiptBusy) msg = "Preparing photo…";
    else if (card._scanStatus) msg = card._scanStatus;
    else if (card._receiptError) msg = card._receiptError;
    note.hidden = !msg;
    const txt = note.querySelector(".receipt-note-text");
    if (txt) txt.textContent = msg; else note.textContent = msg;
    const stop = note.querySelector(".receipt-stop-scan");
    if (stop) stop.hidden = !(card._scanStatus && !off);
  }

  function syncReceiptControls_() {
    pageCards().forEach(refreshCardReceipt_);
  }

  function clearCardReceipt(card) {
    if (card._receipt && card._receipt.url) URL.revokeObjectURL(card._receipt.url);
    delete card._receipt;
    delete card._scanned;
    card._receiptError = "";
    card._receiptBusy = false;
    card._scanStatus = "";
    card._scanSeq = (card._scanSeq || 0) + 1;
    const empty = card.querySelector(".receipt-empty"), prev = card.querySelector(".receipt-preview");
    if (prev) { prev.hidden = true; const img = prev.querySelector(".receipt-thumb"); if (img) img.removeAttribute("src"); }
    if (empty) empty.hidden = false;
    refreshCardReceipt_(card);
    if (typeof updateSaveLabel === "function") updateSaveLabel();
  }

  function attachCardReceiptBlob(card, blob) {
    if (card._receipt && card._receipt.url) URL.revokeObjectURL(card._receipt.url);
    const url = URL.createObjectURL(blob);
    card._receipt = { blob: blob, url: url };
    card.dataset.picked = "1";
    const prev = card.querySelector(".receipt-preview"), empty = card.querySelector(".receipt-empty");
    prev.querySelector(".receipt-thumb").src = url;
    prev.hidden = false;
    empty.hidden = true;
  }

  function setCardReceiptFile(card, file) {
    if (!file) return;
    if (!receiptMode()) return;
    if (offline()) { card._receiptError = "Receipts need a connection."; refreshCardReceipt_(card); return; }
    card._receiptBusy = true;
    card._receiptError = "";
    refreshCardReceipt_(card);
    compressReceiptImage(file).then(blob => {
      card._receiptBusy = false;
      attachCardReceiptBlob(card, blob);
      refreshCardReceipt_(card);
    }).catch(err => {
      card._receiptBusy = false;
      card._receiptError = err && err.message ? err.message : "Couldn't read that image.";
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
      : "First scan downloads the OCR engine (~36 MB) and can take up to 30 seconds. Later scans are faster.";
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
    const lines = raw.split(/\r?\n/).map(l => l.replace(/[|]/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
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

    // Merchant: first plausible text line near the top.
    const skipMerchant = /(tax\s*invoice|invoice|receipt|resit|nota|bill|thank\s*you|welcome|cashier|server|table|order|date|time|tel|phone|fax|address|http|www\.|@|gst|sst|reg\.?\s*no|^\W*no\.?\s*\d|rm\s*\d|\d+[.,]\d{2}\b|\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}|total|jumlah|subtotal|cash|change)/i;
    let merchant = "";
    for (let li = 0; li < lines.slice(0, 10).length; li++) {
      const line = lines[li];
      if (confs && typeof confs[li] === "number" && confs[li] < 0.8) continue;
      if (line.length < 2 || line.length > 70) continue;
      if (skipMerchant.test(line)) continue;
      const letters = (line.match(/[A-Za-z]/g) || []).length;
      if (letters < 2) continue;
      if (letters / line.replace(/\s/g, "").length < 0.55) continue;
      // Keep numeric brand names such as "99 SPEED MART"; digits at the end still suggest a price/code.
      if (/[A-Za-z][^A-Za-z]*\d/.test(line) && !/^\s*\d{1,3}\s+[A-Za-z]/.test(line)) continue;
      const clean = line.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9).&'-]+$/g, "").trim();
      if (clean.length >= 2) { merchant = clean.slice(0, 60); break; }
    }

    return { amount: amount, date: date, merchant: merchant, description: merchant };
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
    const descEl = card.querySelector(".f-desc"), noteBtn = card.querySelector(".note-toggle");
    if (parsed.merchant && !descEl.value.trim()) {
      descEl.value = parsed.merchant;
      if (descEl.hidden) { descEl.hidden = false; noteBtn.hidden = true; }
      card.dataset.picked = "1";
      filled.push("description");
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
    compressReceiptImage(file).then(blob => {
      if (card._scanSeq !== seq) return null;
      attachCardReceiptBlob(card, blob);
      card._receiptBusy = false;
      card._scanStatus = "Preparing OCR engine…";
      refreshCardReceipt_(card);
      return runReceiptOcr(blob, (pct, status) => {
        if (card._scanSeq !== seq) return;
        if (status) { card._scanStatus = status; refreshCardReceipt_(card); }
      });
    }).then(res => {
      if (!res || card._scanSeq !== seq) return;
      card._scanStatus = "";
      save(K.ocrUsed, true);
      const parsed = parseReceiptText(res.text, null, res.confs);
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
      <div class="kind-seg" role="group" aria-label="Entry type"><button type="button" data-kind="expense" class="on" aria-pressed="true">Expense</button><button type="button" data-kind="income" aria-pressed="false">Income</button></div>
      <div class="amt-box"><span class="amt-rm">RM</span><input type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" placeholder="0.00" class="f-amt" aria-label="Amount (RM)"></div>
      <label class="cat-label">Category</label>
      <div class="cat-grid"></div>
      <input type="hidden" class="f-cat" value="">
      <div class="items-field" hidden>
        <label>Item</label>
        <div class="chips items-chips"></div>
        <input type="hidden" class="f-item" value="">
      </div>
      <div class="pay-field">
        <label>Paid with <span class="hint">(remembers last used)</span></label>
        <div class="chips f-chips"></div>
        <input type="hidden" class="f-method" value="">
      </div>
      <div class="receipt-field" hidden>
        <label>Receipt <span class="hint">(saved to your Google Drive)</span></label>
        <input type="file" accept="image/*" capture="environment" class="f-receipt-scan" hidden>
        <input type="file" accept="image/*" class="f-receipt-gallery" hidden>
        <div class="receipt-empty">
          <button type="button" class="btn soft block" data-receipt-pick="gallery">🧾 Add receipt</button>
        </div>
        <div class="receipt-preview" hidden>
          <img class="receipt-thumb" alt="Receipt preview">
          <div class="receipt-actions">
            <button type="button" class="link-btn" data-receipt-pick="gallery">🔁 Replace</button>
            <button type="button" class="link-btn danger receipt-remove">Remove</button>
          </div>
        </div>
        <div class="receipt-note muted small" hidden><span class="receipt-note-text"></span><button type="button" class="link-btn receipt-stop-scan" hidden>Stop scanning</button></div>
      </div>
      <button type="button" class="note-toggle">＋ Add note (optional)</button>
      <input type="text" placeholder="e.g. Nasi lemak &amp; kopi, DC fast charge" class="f-desc" hidden>`;

    const dateInp = card.querySelector(".f-date");
    const dateTxt = card.querySelector(".dc-text");
    dateInp.value = defaultDate || todayISO();
    dateTxt.textContent = dateLabel(dateInp.value);
    const onDate = () => { dateTxt.textContent = dateLabel(dateInp.value); };
    dateInp.addEventListener("input", onDate);
    dateInp.addEventListener("change", onDate);

    const desc = card.querySelector(".f-desc");
    const noteBtn = card.querySelector(".note-toggle");
    desc.addEventListener("blur", () => {
      if (!desc.value.trim()) { desc.hidden = true; noteBtn.hidden = false; }
    });

    // Receipt picker (Google mode only; the field stays hidden in Apps Script mode).
    const receiptScan = card.querySelector(".f-receipt-scan");
    const receiptGallery = card.querySelector(".f-receipt-gallery");
    const pickReceipt = which => {
      if (offline()) { card._receiptError = "Receipts need a connection."; refreshCardReceipt_(card); return; }
      if (card._receiptBusy || card._scanStatus) return;
      openOcrPrompt(card, which);
    };
    card.querySelectorAll("[data-receipt-pick]").forEach(b => b.addEventListener("click", () => pickReceipt(b.dataset.receiptPick)));
    card.querySelector(".receipt-remove").addEventListener("click", () => clearCardReceipt(card));
    card.querySelector(".receipt-stop-scan").addEventListener("click", () => {
      card._scanSeq = (card._scanSeq || 0) + 1;
      card._receiptBusy = false;
      card._scanStatus = "";
      card._receiptError = "Scan stopped — enter the details manually.";
      refreshCardReceipt_(card);
    });
    [receiptScan, receiptGallery].forEach(inp => inp.addEventListener("change", () => {
      const file = inp.files && inp.files[0];
      inp.value = "";
      if (!file) return;
      const action = card._nextReceiptAction || "scan";
      card._nextReceiptAction = "";
      if (action === "attach") setCardReceiptFile(card, file);
      else scanCardReceipt(card, file);
    }));
    refreshCardReceipt_(card);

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
    if (saveLock) return;
    const b = $("saveBtn");
    if (!b) return;
    const rows = pageCards().map(readCard).filter(d => !d.blank);
    const sum = rows.reduce((s, d) => s + d.amt, 0);
    // Save stays disabled until at least one entry has an amount above 0, so "Save · RM 0.00" never shows.
    if (!(sum > 0)) {
      b.disabled = true;
      b.textContent = rows.length ? "Enter an amount" : "Save";
      return;
    }
    b.disabled = false;
    b.textContent = (rows.length === 1 ? "Save · " : "Save " + rows.length + " · ") + rm(sum);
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

    // Receipts are online-only: upload the compressed photo first, then queue the entry with its Drive id.
    const withPhotos = targets.map((x, i) => ({ x: x, e: entries[i] })).filter(o => o.x.d.receipt);
    if (withPhotos.length) {
      if (offline()) {
        showPage(rows.indexOf(withPhotos[0].x));
        window.scrollTo(0, 0);
        logMsg("Receipt upload needs a connection. Reconnect, or remove the photo to save offline.", "err");
        return;
      }
      if (saveLock) return;
      const b = $("saveBtn");
      saveLock = true;
      b.disabled = true;
      b.textContent = withPhotos.length > 1 ? "Uploading receipts…" : "Uploading receipt…";
      logMsg("Uploading receipt photo" + (withPhotos.length > 1 ? "s" : "") + " to your Google Drive…", "");
      const uploaded = [];
      try {
        for (let k = 0; k < withPhotos.length; k++) {
          const o = withPhotos[k];
          const fname = receiptFileName(o.e.date, o.e.amount, o.e.expenseItem, o.e.id);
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
          logMsg("Google sign-in expired. Tap \"Sign in again\" above, then save again. Nothing was saved yet.", "err");
          return;
        }
        const failed = withPhotos[Math.min(uploaded.length, withPhotos.length - 1)].x;
        showPage(rows.indexOf(failed));
        window.scrollTo(0, 0);
        logMsg("Couldn't upload the receipt: " + (err && err.message ? err.message : friendlyError(err)) + " Nothing was saved. Try again or remove the photo.", "err");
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
    b.textContent = "Saved ✓"; // matches the "Saved / Syncing…" toast; the pill shows the real sync state
    setTimeout(() => { saveLock = false; b.disabled = false; updateSaveLabel(); }, 900);
  }

  // ======================= pending queue =======================
  function renderPending() {
    const card = $("pendingCard");
    card.hidden = queue.length === 0;
    $("pendingCount").textContent = queue.length ? "(" + queue.length + ")" : "";
    $("pendingList").innerHTML = queue.map(q => `
      <div class="pending-item ${q.error ? "has-error" : ""}">
        <div>
          <div class="p-title">${esc(q.expenseItem)} · ${rm(q.amount)}</div>
          <div class="p-meta">${esc(q.date)} · ${esc(q.category)}${q.error ? " · ⚠️ " + esc(q.error) : ""}</div>
        </div>
        <button type="button" class="link-btn danger" data-del="${esc(q.id)}" aria-label="Remove">✕</button>
      </div>`).join("");
  }

  async function flushQueue(manual) {
    if (flushing) return;
    if (!queue.some(q => !q.error)) {
      if (manual) toast("✅ Nothing waiting");
      return;
    }
    flushing = true;
    renderPill();
    let totalXp = 0, savedAny = false, lastGame = null, leveled = false, badges = [], lastState = null;
    const bonus = { chest: 0, early: 0, onTime: 0, receipts: 0 };
    let scans = 0;
    try {
      while (true) {
        const batch = queue.filter(q => !q.error).slice(0, 50);
        if (!batch.length) break;
        const res = await api("appendExpenses", {
          rows: batch.map(q => ({
            id: q.id, loggedAt: q.loggedAt, date: q.date, category: q.category, expenseItem: q.expenseItem,
            description: descOf(q), method: q.method, amount: q.amount,
            receiptFileId: q.receiptFileId || ""
          }))
        });
        const accepted = new Set(res.accepted || []);
        scans += batch.filter(q => accepted.has(q.id) && q.scanned && q.receiptFileId).length;
        batch.filter(q => accepted.has(q.id)).forEach(q => justSaved.push({ t: Date.now(), r: {
          row: null, pending: false, id: q.id, date: q.date, category: q.category, expenseItem: q.expenseItem,
          description: descOf(q), method: q.method, amount: Number(q.amount), loggedAt: loggedAtWall_(q.loggedAt),
          receipt: q.receiptFileId || "" } }));
        queue = queue.filter(q => !accepted.has(q.id));
        (res.rejected || []).forEach(rj => {
          const q = queue.find(x => x.id === rj.id);
          if (q) q.error = rj.reason || "Rejected";
        });
        save(K.queue, queue);
        renderPending();
        if (res.count > 0) savedAny = true;
        if (res.game) {
          totalXp += res.game.xpGained;
          lastGame = res.game;
          if (res.state) lastState = res.state;
          leveled = leveled || res.game.leveledUp;
          badges = badges.concat(res.game.newBadges || []);
          Object.keys(bonus).forEach(k => { bonus[k] += (res.game.bonus && res.game.bonus[k]) || 0; });
        }
        if (!(res.accepted || []).length && !(res.rejected || []).length) break;
      }
      if (savedAny && lastGame) {
        showReward(Object.assign({}, lastGame, { xpGained: totalXp, leveledUp: leveled, newBadges: badges, bonus: bonus, scans: scans }));
      } else if (manual) {
        toast("✅ All synced");
      }
      if (savedAny) {
        invalidateDashboard();
        if (lastState) { // the server already sent the fresh game state: no second request
          game = lastState;
          save(K.game, game);
          renderGame();
          markFresh();
        } else {
          refreshGame(); // older server without `state`
        }
        loadDashboard(); // also when you're on another tab, so the Dashboard is already current when you open it
      }
    } catch (e) {
      if (handleAuth(e)) { /* setup screen is showing */ }
      else if (e.code === "network") { if (manual) toast("📴 Still offline. Your entries are safe and will sync later.", { ms: 5000 }); }
      else toast("⚠️ Sync failed: " + esc(friendlyError(e)), { ms: 7000 });
    } finally {
      flushing = false;
      renderPill();
      renderPending();
    }
  }

  // ======================= refresh =======================
  async function refreshGame() {
    try {
      game = await api("getGameState");
      save(K.game, game);
      renderGame();
    } catch (e) { handleAuth(e); }
  }

  function markFresh() {
    lastRefresh = Date.now();
    save(K.boot, lastRefresh);
  }

  async function refreshAll(force) {
    if (!cfg) return;
    if (!force && opts && game && Date.now() - lastRefresh < FRESH_MS) {
      await flushQueue(false); // data is fresh, but anything waiting on the phone should still go out
      return;
    }
    markFresh();
    await flushQueue(false);
    try {
      applyBootstrap(await api("bootstrap"));
    } catch (e) {
      if (!handleAuth(e) && e.code !== "network") toast("⚠️ " + esc(friendlyError(e)), { ms: 6000 });
    }
    loadDashboard();
    if (tab === "search" && $("searchInput").value.trim().length >= 2) runSearch();
  }

  // ======================= dashboard =======================
  const dash = { start: "", end: "", rows: [], ts: 0, stale: false, loaded: false, error: "", errorDetail: "" };
  let currentRows = [];
  let activeCat = "";
  let entryScope = "today"; // "today" or "period" in the Entries card
  let entryReceiptOnly = false; // only entries with a receipt photo
  const dayState = {}; // user expand/collapse overrides per date for the Entries list
  let customInputsFor = ""; // "cs|ce" currently written into the From/To inputs, so a late re-render can't overwrite a date being typed
  let dashSeq = 0;
  const rowIndex = {};

  // ---------- period maths: plain YYYY-MM-DD strings, so a time zone can never shift a day ----------
  const D = {
    parse: x => new Date(Date.UTC(+x.slice(0, 4), +x.slice(5, 7) - 1, +x.slice(8, 10))),
    iso: d => d.toISOString().slice(0, 10),
    add(x, n) { const d = D.parse(x); d.setUTCDate(d.getUTCDate() + n); return D.iso(d); },
    diff: (x, y) => Math.round((D.parse(y) - D.parse(x)) / 86400000),
    monthStart: x => x.slice(0, 8) + "01",
    monthEnd(x) { const d = D.parse(x); return D.iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))); },
    addMonths(x, n) { const d = D.parse(x.slice(0, 8) + "01"); d.setUTCMonth(d.getUTCMonth() + n); return D.iso(d); },
    weekStart(x) { return D.add(x, -((D.parse(x).getUTCDay() + 6) % 7)); }, // weeks run Monday to Sunday
    min: (x, y) => (x < y ? x : y)
  };
  const fmtD = (x, o) => D.parse(x).toLocaleDateString("en-MY", Object.assign({ timeZone: "UTC" }, o));
  const monthName = x => fmtD(x, { month: "long", year: "numeric" });
  const monthShort = x => fmtD(x, { month: "short" });
  function rangeText(x, y) {
    const dm = z => fmtDMY(z);
    if (x === y) return dm(x);
    return x.slice(0, 7) === y.slice(0, 7) ? (+x.slice(8, 10)) + "–" + dm(y) : dm(x) + " – " + dm(y);
  }
  const fmtDelta = n => (n < 0 ? "−" : "+") + rm(Math.abs(n));
  const fmtPct = p => (p < 0 ? "−" : "+") + Math.abs(p).toFixed(1) + "%";

  // ---------- what the Dashboard is showing ----------
  let view = Object.assign({ mode: "month", scope: "everyday", basis: "full", cs: "", ce: "" }, load(K.view, {}));
  view.anchor = todayISO();
  const saveView = () => save(K.view, { mode: view.mode, scope: view.scope, basis: view.basis, cs: view.cs, ce: view.ce });
  const hasTypes = () => !!(opts && opts.types && Object.keys(opts.types).length);
  const effScope = () => (hasTypes() ? view.scope : "all");
  // Everyday spending = items whose Settings Type is Everyday (or that Settings doesn't know about).
  const inScope = r => effScope() === "all" || [undefined, "Everyday"].indexOf((opts.types || {})[r.expenseItem]) !== -1;

  // The period being shown, the one before it, and the single date window we fetch to cover both.
  function computePeriods() {
    const today = todayISO();
    const customOk = view.mode === "custom" && view.cs && view.ce && view.cs <= view.ce;
    const mode = view.mode === "custom" && !customOk ? "month" : view.mode;
    let cur, prev;
    if (mode === "week") {
      const ws = D.weekStart(view.anchor);
      cur = { start: ws, end: D.add(ws, 6) };
      prev = { start: D.add(ws, -7), end: D.add(ws, -1) };
    } else if (mode === "custom") {
      const len = D.diff(view.cs, view.ce) + 1;
      cur = { start: view.cs, end: view.ce };
      prev = { start: D.add(view.cs, -len), end: D.add(view.cs, -1) };
    } else {
      const ms = D.monthStart(view.anchor), pms = D.addMonths(ms, -1);
      cur = { start: ms, end: D.monthEnd(ms) };
      prev = { start: pms, end: D.monthEnd(pms) };
    }
    const inProgress = mode !== "custom" && today >= cur.start && today <= cur.end;
    const toDate = inProgress && view.basis === "todate";
    let curEff = cur, prevEff = prev;
    if (toDate) { // like for like: 1–15 Dec against 1–15 Nov, not against all of November
      const n = D.diff(cur.start, today);
      curEff = { start: cur.start, end: today };
      prevEff = { start: prev.start, end: D.min(prev.end, D.add(prev.start, n)) };
    }
    const P = { mode: mode, cur: cur, prev: prev, curEff: curEff, prevEff: prevEff, inProgress: inProgress, toDate: toDate,
      fetch: { start: prev.start, end: cur.end } };
    if (mode === "month") {
      P.title = monthName(cur.start);
      P.vsShort = monthShort(prev.start);
      P.prevName = monthName(prev.start);
      P.fullLabel = "Full month";
      P.curLegend = toDate ? rangeText(curEff.start, curEff.end) : fmtD(cur.start, { month: "short", year: "numeric" });
      P.prevLegend = toDate ? rangeText(prevEff.start, prevEff.end) : fmtD(prev.start, { month: "short", year: "numeric" });
      P.sub = toDate ? P.curLegend + " vs " + P.prevLegend : "vs " + rangeText(prev.start, prev.end);
    } else {
            P.title = rangeText(cur.start, cur.end);
      P.vsShort = mode === "week" ? "last week" : "prev. period";
      P.prevName = mode === "week" ? "the previous week" : "the previous period";
      P.fullLabel = "Full week";
      P.curLegend = rangeText(curEff.start, curEff.end);
      P.prevLegend = rangeText(prevEff.start, prevEff.end);
      P.sub = "vs " + P.prevLegend;
    }
    return P;
  }

  function canGoNext(P) {
    const next = P.mode === "month" ? D.addMonths(P.cur.start, 1) : P.mode === "week" ? D.add(P.cur.start, 7) : D.add(P.cur.end, 1);
    return next <= todayISO();
  }

  function shiftPeriod(dir) {
    const P = computePeriods();
    if (dir > 0 && !canGoNext(P)) return;
    if (P.mode === "month") view.anchor = D.addMonths(P.cur.start, dir);
    else if (P.mode === "week") view.anchor = D.add(P.cur.start, 7 * dir);
    else { const n = (D.diff(P.cur.start, P.cur.end) + 1) * dir; view.cs = D.add(view.cs, n); view.ce = D.add(view.ce, n); saveView(); }
    snapToToday();
    loadDashboard();
  }

  // If the period we landed on contains today, anchor on today (so switching Month/Week lands on this week, not the 1st).
  function snapToToday() {
    if (view.mode === "custom") return;
    const P2 = computePeriods(), t = todayISO();
    if (t >= P2.cur.start && t <= P2.cur.end) view.anchor = t;
  }

  function setMode(mode) {
    const P = computePeriods();
    if (mode === "custom" && !(view.cs && view.ce && view.cs <= view.ce)) { view.cs = P.cur.start; view.ce = P.cur.end; }
    if (mode !== "custom" && view.mode === "custom") view.anchor = view.cs || todayISO();
    view.mode = mode;
    snapToToday();
    saveView();
    loadDashboard();
  }

  function applyCustom() {
    const x = $("startDate").value, y = $("endDate").value;
    if (!x || !y || x > y) { toast("Pick a start date on or before the end date", { ms: 2500 }); return; }
    view.cs = x; view.ce = y;
    saveView();
    loadDashboard();
  }

  // Mark cached ranges as out of date but keep showing them: no empty flash while the fresh copy loads.
  function invalidateDashboard() {
    const c = load(K.dash, {});
    Object.keys(c).forEach(k => { c[k].dirty = true; });
    save(K.dash, c);
    trend.ts = 0; // the trend cache is stale too
  }
  // Entries the Sheet has accepted but the dashboard hasn't re-read yet, so they never blink out of the list.
  let justSaved = [];

  async function loadDashboard() {
    if (trend.open && Date.now() - trend.ts > 60000) loadTrend();
    const win = computePeriods().fetch, start = win.start, end = win.end;
    if (!start || !end || start > end) return;
    dash.start = start;
    dash.end = end;
    const cache = load(K.dash, {});
    const key = start + "|" + end;
    dash.error = "";
    dash.errorDetail = "";
    if (cache[key]) {
      dash.rows = cache[key].rows;
      dash.ts = cache[key].ts;
      dash.stale = true;
      dash.loaded = true;
    } else {
      dash.rows = [];
      dash.ts = 0;
      dash.stale = false;
      dash.loaded = false;
    }
    renderDashboard();
    const seq = ++dashSeq;
    const startedAt = Date.now();
    try {
      const res = await api("getExpensesInRange", { start: start, end: end });
      if (seq !== dashSeq) return;
      justSaved = justSaved.filter(j => j.t >= startedAt); // the fresh read already includes anything saved earlier
      dash.rows = res.rows || [];
      dash.ts = Date.now();
      dash.stale = false;
      dash.loaded = true;
      cache[key] = { rows: dash.rows, ts: dash.ts };
      const keep = Object.keys(cache).sort((a, b) => cache[b].ts - cache[a].ts).slice(0, 8);
      const pruned = {};
      keep.forEach(k => { pruned[k] = cache[k]; });
      save(K.dash, pruned);
      renderDashboard();
    } catch (e) {
      if (seq !== dashSeq || handleAuth(e)) return;
      dash.error = e.code === "network" && !navigator.onLine ? "You're offline." : "Couldn't reach your Sheet.";
      dash.errorDetail = e.code === "network" ? "" : friendlyError(e);
      renderDashboard();
    }
  }

  let P = null; // the periods currently on screen (set by rebuildRows)
  let prevRows = [];
  function rebuildRows() {
    P = computePeriods();
    const lo = dash.start || P.fetch.start, hi = dash.end || P.fetch.end;
    const inWin = d => d >= lo && d <= hi;
    const pending = queue
      .filter(q => !q.error && inWin(q.date))
      .map(q => ({
        row: null, pending: true, id: q.id, date: q.date, category: q.category, expenseItem: q.expenseItem,
        description: descOf(q), method: q.method, amount: Number(q.amount), loggedAt: loggedAtWall_(q.loggedAt),
        receipt: q.receiptFileId || ""
      }));
    const saved = justSaved.filter(j => inWin(j.r.date)).map(j => j.r);
    const all = dash.rows.concat(saved, pending);
    currentRows = all.filter(r => r.date >= P.curEff.start && r.date <= P.curEff.end);
    prevRows = all.filter(r => r.date >= P.prevEff.start && r.date <= P.prevEff.end);
    dash.rows.forEach(r => { rowIndex[r.row] = r; });
  }

  // Description for new rows; falls back to legacy queue/cache fields (remark, then payee).
  function descOf(r) {
    if (!r) return "";
    if (r.description != null) return r.description;
    return r.remark || r.payee || "";
  }

  function timeShort_(wall) {
    const m = /^\d{4}-\d{2}-\d{2} (\d{2}):(\d{2})/.exec(wall || "");
    if (!m) return "";
    let h = +m[1];
    const ap = h >= 12 ? "PM" : "AM";
    h = h % 12 || 12;
    return h + ":" + m[2] + " " + ap;
  }

  function loggedWhenShort_(wall, entryDate) {
    const t = timeShort_(wall);
    if (!t) return "";
    const s = String(wall || "");
    if (s.slice(0, 10) === entryDate) return t;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (!m) return t;
    const sameYear = m[1] === String(entryDate || "").slice(0, 4);
    return (+m[3]) + " " + MON_[+m[2] - 1] + (sameYear ? "" : " " + m[1]) + " " + t;
  }

  function txRowHtml(r, noDate) {
    const desc = descOf(r);
    const editable = !r.pending && r.row != null;
    // Day-grouped entries read like a diary: save time before the item name (backdated entries show their logged date too).
    const loggedTime = noDate && r.loggedAt ? loggedWhenShort_(r.loggedAt, r.date) : "";
    const meta = (noDate ? "" : esc(fmtDMY(r.date)) + " • ") + (isTransfer(r) ? "↔ Transfer (not counted)" : isIncome(r) ? "💵 Income" : esc(r.category)) + (r.method ? " (" + esc(r.method) + ")" : "");
    const hasReceipt = !!(receiptMode() && r.receipt);
    const receiptBtn = hasReceipt ? ` <button type="button" class="receipt-pill" data-receipt="${esc(r.receipt)}" aria-label="View receipt" title="View receipt">📷</button>` : "";
    return `
      <div class="tx-item ${r.pending ? "is-pending" : ""} ${isTransfer(r) ? "is-transfer" : ""}${hasReceipt ? " has-receipt" : ""}"${editable ? ` data-edit="${Number(r.row)}" role="button" tabindex="0"` : ""}>
        <div class="tx-main">
          <div class="tx-title${loggedTime ? " has-time" : ""}">${loggedTime ? `<span class="tx-time">${esc(loggedTime)}</span> ` : ""}${esc(maskNo(r.expenseItem))}${receiptBtn}</div>
          <div class="tx-meta">${meta}</div>
          ${desc ? `<div class="tx-remark" title="${esc(maskNo(desc))}">"${esc(maskNo(desc))}"</div>` : ""}
        </div>
        <div class="tx-right">
          <div class="tx-amt">${rm(r.amount)}</div>
          ${r.pending ? '<span class="tag-pending">⏳ waiting to sync</span>'
            : (editable ? '' : '<span class="tag-saved">✓ saved</span>')}
        </div>
        ${editable ? '<div class="chev" aria-hidden="true">›</div>' : ""}
      </div>`;
  }

  // Transfers (moving your own money, e.g. a TnG top-up) are listed but never counted as spending.
  const isTransfer = r => ((opts && opts.transfers) || []).indexOf(r.expenseItem) !== -1;
  // Income (salary etc.) is listed and feeds Cash flow, but is never spending.
  const isIncome = r => ((opts && opts.incomes) || []).indexOf(r.expenseItem) !== -1;
  // Spending that counts: not a transfer, not income, and inside the chosen scope.
  const counts = r => !isTransfer(r) && !isIncome(r) && inScope(r);
  const sumOf = rows => rows.reduce((t, r) => t + r.amount, 0);

  const SKELETON = '<div class="skel"><div class="sk sk-line w80"></div><div class="sk sk-line w55"></div>' +
    '<div class="sk sk-block"></div><div class="sk sk-block"></div><div class="sk sk-block"></div></div>';

  function renderChrome() {
    document.querySelectorAll("#periodSeg button").forEach(b => b.classList.toggle("on", b.dataset.mode === P.mode));
    $("periodTitle").textContent = P.title;
    $("periodSub").textContent = P.sub;
    $("customRange").hidden = P.mode !== "custom";
    if (P.mode === "custom") {
      const k = view.cs + "|" + view.ce;
      if (k !== customInputsFor) { // only when the applied range changes; never mid-edit
        customInputsFor = k;
        setDateInput($("startDate"), view.cs);
        setDateInput($("endDate"), view.ce);
      }
    } else {
      customInputsFor = ""; // re-entering Custom refills the inputs from the applied range
    }
    $("scopeRow").hidden = !hasTypes();
    document.querySelectorAll("#scopeRow .chip").forEach(c => c.classList.toggle("on", c.dataset.scope === view.scope));
    $("basisRow").hidden = !P.inProgress;
    $("basisFull").textContent = P.fullLabel;
    document.querySelectorAll("#basisRow .chip").forEach(c => c.classList.toggle("on", c.dataset.basis === view.basis));
    $("dashNext").disabled = !canGoNext(P);
  }

  function renderDashboard() {
    rebuildRows();
    renderChrome();
    renderHints_();
    const stale = $("staleNote"), pill = $("deltaPill"), excl = $("exclNote");

    if (!dash.loaded) { // nothing real to show yet: dashes and one skeleton, never a fake RM 0.00
      $("totalAmount").textContent = "---";
      $("txCount").textContent = " ";
      pill.hidden = true;
      excl.hidden = true;
      stale.hidden = true;
      $("catCard").hidden = true;
      $("cashCard").hidden = true;
      $("entryInfo").textContent = "";
      $("txList").innerHTML = dash.error
        ? `<div class="err-block"><div class="err-title">${esc(dash.error)}</div>` +
          `${dash.errorDetail ? `<div class="err-sub">${esc(dash.errorDetail)}</div>` : '<div class="err-sub"></div>'}` +
          '<button type="button" class="btn primary" data-retry="1">Retry</button></div>'
        : SKELETON;
      return;
    }

    $("catCard").hidden = false;
    const cur = currentRows.filter(counts), prv = prevRows.filter(counts);
    const curTotal = sumOf(cur), prevTotal = sumOf(prv);
    const nTransfer = currentRows.filter(isTransfer).length;
    $("totalAmount").textContent = rm(curTotal);
    $("txCount").textContent = cur.length + " transaction(s)" + (nTransfer ? " · " + nTransfer + " transfer(s) not counted" : "");

    if (prevTotal > 0) {
      const d = curTotal - prevTotal;
      pill.hidden = false;
      pill.className = "delta-pill" + (d < -0.005 ? " down" : d > 0.005 ? " up" : "");
      pill.textContent = (d < -0.005 ? "↓ " : d > 0.005 ? "↑ " : "= ") + fmtDelta(d) + " (" + fmtPct(d / prevTotal * 100) + ") vs " + P.vsShort;
    } else {
      pill.hidden = true;
    }

    const skipped = currentRows.filter(r => !isTransfer(r) && !isIncome(r) && !inScope(r));
    if (skipped.length) {
      excl.hidden = false;
      excl.innerHTML = "Excluded: bills &amp; periodic payments · " + esc(rm(sumOf(skipped))) + " (" + skipped.length + ")" +
        ' <button type="button" class="link-btn" data-showall="1">Show all</button>';
    } else if (!hasTypes() && opts) {
      excl.hidden = false;
      excl.textContent = "Tip: re-deploy the updated Code.gs to separate everyday spending from bills.";
    } else {
      excl.hidden = true;
      excl.textContent = "";
    }

    if (dash.stale && dash.ts && (dash.error || offline() || Date.now() - dash.ts > 10 * 60 * 1000)) {
      stale.hidden = false;
      const lead = dash.error ? dash.error + " " : (offline() ? "📴 Offline · " : "Refreshing · ");
      stale.innerHTML = esc(lead) + "Showing data saved " + esc(timeLabel(dash.ts)) +
        (dash.error ? ' <button type="button" class="link-btn" data-retry="1">Retry</button>' : "");
    } else {
      stale.hidden = true;
    }
    renderCashFlow();
    renderCategories();
    renderEntries();
  }


  // ======================= Cash flow card + monthly trends =======================
  const cashOf = rows => {
    const real = rows.filter(r => !isTransfer(r));
    return { inc: sumOf(real.filter(isIncome)), exp: sumOf(real.filter(r => !isIncome(r))) };
  };
  const signedRm = n => (n < 0 ? "−" : "+") + rmv(Math.abs(n));

  function renderCashFlow() {
    const card = $("cashCard"), body = $("cashBody");
    if (!(opts && (opts.incomes || []).length)) { card.hidden = true; return; } // Settings has no Income item yet
    card.hidden = false;
    $("cashPeriod").textContent = P.title + (P.toDate ? " · so far" : "");
    const { inc, exp } = cashOf(currentRows);
    if (!inc && !exp) { body.innerHTML = '<div class="empty">Nothing logged in this period.</div>'; return; }
    if (!inc) {
      body.innerHTML = `<div class="cf-head">${esc(rmv(exp))} spent</div>` +
        '<div class="cf-sub">No income logged in this period yet.</div>' +
        '<button type="button" class="btn soft block cf-cta" data-act="log-income">Log your income</button>';
      return;
    }
    const net = inc - exp, tot = inc + exp;
    const ip = Math.round(inc / tot * 100), ep = 100 - ip;
    const kept = net > 0 ? `Kept ${Math.round(net / inc * 100)}% of income` : "Spending is more than the income logged so far";
    const netLine = net === 0 ? "" : ` · ${net > 0 ? "ahead" : "behind"} by <span class="cf-net">${esc(rmv(Math.abs(net)))}</span>`;
    body.innerHTML =
      `<div class="cf-head ${net >= 0 ? "pos" : "neg"}">${net > 0 ? "You're ahead" : net < 0 ? "You're behind" : "You're breaking even"}</div>` +
      `<div class="cf-sub">${esc(kept)}${netLine}</div>` +
      `<div class="cf-stats"><div class="cf-stat inc"><div class="cf-k">Income received</div><div class="cf-v">${esc(rmv(inc))}</div></div>` +
      `<div class="cf-stat exp"><div class="cf-k">Expenses paid</div><div class="cf-v">${esc(rmv(exp))}</div></div></div>` +
      `<div class="cf-bar" role="img" aria-label="Income ${ip}%, expenses ${ep}%"><i class="i" style="flex:${inc}"></i><i class="e" style="flex:${exp}"></i></div>` +
      `<div class="cf-legend"><span>${ip}% income</span><span>${ep}% expenses</span></div>` +
      '<div class="cf-note">Expenses include bills and periodic payments. Transfers are not counted.</div>';
  }

  // Last four calendar months, loaded on demand when the card is opened.
  let trend = { rows: [], ts: 0, loading: false, error: "", open: false, sel: -1 };
  async function loadTrend() {
    const today = todayISO();
    trend.loading = true;
    trend.error = "";
    renderTrend();
    try {
      const res = await api("getExpensesInRange", { start: D.addMonths(D.monthStart(today), -3), end: today });
      trend.rows = res.rows || [];
      trend.ts = Date.now();
      trend.sel = -1;
    } catch (e) {
      if (handleAuth(e)) return;
      trend.error = e.code === "network" && !navigator.onLine ? "You're offline." : "Couldn't load your trends.";
    }
    trend.loading = false;
    renderTrend();
  }

  function niceMax(v) {
    if (v <= 0) return 100;
    const p = Math.pow(10, Math.floor(Math.log10(v))), f = v / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
  }
  const kfmt = n => (n >= 1000 ? (n / 1000).toFixed(n % 1000 ? 1 : 0).replace(/\.0$/, "") + "k" : String(Math.round(n)));

  function trendMonths() {
    const today = todayISO(), cur = D.monthStart(today);
    return [-3, -2, -1, 0].map(k => {
      const start = D.addMonths(cur, k), end = D.monthEnd(start);
      const rows = trend.rows.filter(r => r.date >= start && r.date <= end);
      const c = cashOf(rows);
      return { start: start, short: monthShort(start), name: fmtD(start, { month: "long" }), inc: c.inc, exp: c.exp, net: c.inc - c.exp, n: rows.length, partial: k === 0 };
    });
  }

  function renderTrend() {
    const box = $("trendBody");
    if (!box) return;
    if (trend.loading && !trend.ts) { box.innerHTML = SKELETON; return; }
    if (trend.error) { box.innerHTML = `<div class="empty">${esc(trend.error)}</div>`; return; }
    const ms = trendMonths();
    if (ms.filter(m => m.n > 0).length < 2) {
      box.innerHTML = '<div class="empty">Your trends appear after your second month of entries.</div>';
      return;
    }
    const sel = trend.sel >= 0 ? trend.sel : ms.length - 1;
    const W = 320, H = 170, L = 34, T = 8, PH = 118, gw = (W - L) / ms.length, bw = Math.min(26, gw * 0.34);
    const max = niceMax(Math.max(...ms.map(m => Math.max(m.inc, m.exp))));
    const y = v => T + PH - (v / max) * PH;
    let g = [0, 0.5, 1].map(f => `<line class="tr-grid" x1="${L}" x2="${W}" y1="${y(max * f)}" y2="${y(max * f)}"/><text x="${L - 4}" y="${y(max * f) + 3}" text-anchor="end">${privacy ? "" : esc(kfmt(max * f))}</text>`).join("");
    ms.forEach((m, i) => {
      const cx = L + gw * i + gw / 2, p = m.partial ? " partial" : "";
      g += `<g data-i="${i}">${i === sel ? `<rect class="tr-sel" x="${cx - gw / 2 + 2}" y="${T - 4}" width="${gw - 4}" height="${PH + 40}" rx="8"/>` : ""}` +
        `<rect class="tr-inc${p}" x="${cx - bw - 1}" y="${y(m.inc)}" width="${bw}" height="${Math.max(0, T + PH - y(m.inc))}" rx="4"/>` +
        `<rect class="tr-exp${p}" x="${cx + 1}" y="${y(m.exp)}" width="${bw}" height="${Math.max(0, T + PH - y(m.exp))}" rx="4"/>` +
        `<text class="tr-mon" x="${cx}" y="${T + PH + 15}" text-anchor="middle">${esc(m.short)}${m.partial ? "*" : ""}</text>` +
        `<text x="${cx}" y="${T + PH + 28}" text-anchor="middle">${m.n ? (privacy ? "•••" : esc(kfmt(Math.abs(m.net))) + (m.net < 0 ? " over" : " kept")) : "–"}</text></g>`;
    });
    const m = ms[sel];
    const read = `${esc(m.name)}${m.partial ? " (so far)" : ""} · Income ${esc(rmv(m.inc))} · Spent ${esc(rmv(m.exp))} · ${m.net >= 0 ? "Kept " + esc(rmv(m.net)) : "Over by " + esc(rmv(-m.net))}`;

    const done = ms.filter(x => !x.partial && x.n > 0), ins = [];
    if (done.length >= 2) {
      const a = done[done.length - 1], b = done[done.length - 2];
      const di = a.inc - b.inc, de = a.exp - b.exp;
      if (Math.abs(di) >= 0.5) ins.push(`Income ${di > 0 ? "up" : "down"} ${rmv(Math.abs(di))} in ${a.name} vs ${b.name}.`);
      if (Math.abs(de) >= 0.5) ins.push(`Spending ${de > 0 ? "up" : "down"} ${rmv(Math.abs(de))} in ${a.name} vs ${b.name}.`);
      ins.push(a.net >= 0 ? `You kept ${rmv(a.net)} in ${a.name} (${rmv(b.net)} in ${b.name}).` : `You spent ${rmv(-a.net)} more than you earned in ${a.name}.`);
    }
    box.innerHTML =
      `<svg class="tr-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Income and expenses for the last four months">${g}</svg>` +
      '<div class="tr-legend"><span><i style="background:var(--inc)"></i>Income</span><span><i style="background:var(--exp)"></i>Expenses</span></div>' +
      `<div class="tr-read">${read}</div>` +
      (ins.length ? "<ul class=\"tr-ins\">" + ins.slice(0, 3).map(t => `<li>${esc(t)}</li>`).join("") + "</ul>" : "") +
      (ms[ms.length - 1].n ? '<div class="cf-note">* This month so far. Complete months are used for the comparison above. Tap a month for its figures.</div>' : "");
  }

  function toggleTrend() {
    trend.open = !trend.open;
    $("trendCard").hidden = !trend.open;
    const b = $("trendToggle");
    b.textContent = trend.open ? "Hide trends ‹" : "Monthly trends ›";
    b.setAttribute("aria-expanded", trend.open);
    if (trend.open && (!trend.ts || Date.now() - trend.ts > 60000)) loadTrend(); else if (trend.open) renderTrend();
  }

  // Current vs previous period, per category. Top 5 + an "Other" row so the rows always add up to the total.
  function renderCategories() {
    const box = $("categoryBreakdown"), legend = $("cmpLegend"), insight = $("insight");
    const cur = currentRows.filter(counts), prv = prevRows.filter(counts);
    if (!cur.length && !prv.length) {
      box.innerHTML = '<div class="empty">No spending logged in this period.</div>';
      legend.innerHTML = "";
      insight.hidden = true;
      return;
    }
    const by = rows => rows.reduce((m, r) => { m[r.category] = (m[r.category] || 0) + r.amount; return m; }, {});
    const cm = by(cur), pm = by(prv), hasPrev = prv.length > 0;
    const items = Object.keys(Object.assign({}, cm, pm)).map(c => ({ c: c, cur: cm[c] || 0, prev: pm[c] || 0 }))
      .sort((a, b) => b.cur - a.cur || b.prev - a.prev);
    if (activeCat && !items.some(i => i.c === activeCat)) activeCat = "";
    let rows = items.slice(0, 5), rest = items.slice(5);
    if (activeCat && !rows.some(i => i.c === activeCat)) { // keep a filtered category visible
      const x = rest.find(i => i.c === activeCat);
      rows.push(x);
      rest = rest.filter(i => i !== x);
    }
    if (rest.length) rows.push({ c: "Other", other: true, n: rest.length, cur: sumOf(rest.map(i => ({ amount: i.cur }))), prev: sumOf(rest.map(i => ({ amount: i.prev }))) });
    const max = Math.max(1, ...rows.map(i => Math.max(i.cur, hasPrev ? i.prev : 0)));

    legend.innerHTML = `<span><i class="l-cur"></i>${esc(P.curLegend)}</span>` + (hasPrev ? `<span><i class="l-prev"></i>${esc(P.prevLegend)}</span>` : "");
    box.innerHTML = rows.map(i => {
      const d = i.cur - i.prev;
      let delta = "";
      if (hasPrev) {
        if (!i.prev && i.cur) delta = '<span class="cat-delta new">new</span>';
        else if (Math.abs(d) < 0.005) delta = '<span class="cat-delta flat">no change</span>';
        else delta = `<span class="cat-delta ${d < 0 ? "down" : "up"}">${fmtDelta(d)} (${fmtPct(d / i.prev * 100)})</span>`;
      }
      return `
        <div class="cat-row${i.other ? " static" : ""}${i.c === activeCat ? " active" : ""}"${i.other ? "" : ` data-cat="${esc(i.c)}"`}>
          <div class="cat-top"><span class="cat-name">${esc(i.other ? "Other (" + i.n + ")" : i.c)}</span>${delta}</div>
          <div class="cmp-line cur"><div class="bar-bg cmp-track"><div class="cmp-bar cur" style="width:${(i.cur / max) * 100}%"></div></div><span class="cmp-amt">${rm(i.cur)}</span></div>
          ${hasPrev ? `<div class="cmp-line prev"><div class="bar-bg cmp-track"><div class="cmp-bar prev" style="width:${(i.prev / max) * 100}%"></div></div><span class="cmp-amt">${rm(i.prev)}</span></div>` : ""}
        </div>`;
    }).join("");

    // one-line takeaway
    const curTotal = sumOf(cur), prevTotal = sumOf(prv), d = curTotal - prevTotal;
    let text;
    if (!hasPrev) text = "Nothing logged in " + P.prevName + " to compare with yet.";
    else if (Math.abs(d) / prevTotal < 0.005) text = "Spending is about the same as " + P.prevName + ".";
    else {
      const driver = items.filter(i => (d < 0 ? i.cur - i.prev < 0 : i.cur - i.prev > 0))
        .sort((a, b) => Math.abs(b.cur - b.prev) - Math.abs(a.cur - a.prev))[0];
      text = "Spend is " + (d < 0 ? "down " : "up ") + rm(Math.abs(d)) + (P.toDate ? " so far" : "") +
        (driver ? ", driven by " + (d < 0 ? "lower " : "higher ") + driver.c + " (" + fmtDelta(driver.cur - driver.prev) + ")." : ".");
    }
    insight.hidden = false;
    insight.textContent = "💡 " + text;
  }

  function renderEntries() {
    const listBox = $("txList"), info = $("entryInfo"), seg = $("entryScopeSeg"), receiptChip = $("entryReceiptFilter");
    const base = currentRows.filter(r => isTransfer(r) || isIncome(r) || inScope(r)); // the list follows the chosen scope, like the total
    const today = todayISO();
    const includesToday = !!P && today >= P.curEff.start && today <= P.curEff.end;
    const terms = $("entryFilter").value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const receiptOnly = entryReceiptOnly && receiptMode();
    const filtered = !!(activeCat || terms.length || receiptOnly);
    if (receiptChip) {
      receiptChip.hidden = !receiptMode();
      receiptChip.classList.toggle("on", receiptOnly);
      receiptChip.setAttribute("aria-pressed", receiptOnly ? "true" : "false");
    }
    // Searching or picking a category always looks across the whole selected period.
    const scope = (filtered || !includesToday) ? "period" : entryScope;
    if (!base.length) {
      seg.hidden = true;
      info.textContent = "";
      listBox.innerHTML = '<div class="empty">No entries found in this period.</div>';
      return;
    }
    const matching = base
      .filter(r => !activeCat || r.category === activeCat)
      .filter(r => !receiptOnly || !!r.receipt)
      .filter(r => {
        const hay = [r.date, r.category, r.expenseItem, descOf(r), r.method, r.amount.toFixed(2)].join(" | ").toLowerCase();
        return terms.every(t => hay.indexOf(t) !== -1);
      });
    // Newest day first; within a day the newest logged entry first (Logged At desc, then Sheet row desc).
    const entrySort_ = (a, b) => {
      const dc = b.date.localeCompare(a.date);
      if (dc) return dc;
      const ta = a.loggedAt || "", tb = b.loggedAt || "";
      if (ta && tb && ta !== tb) return tb.localeCompare(ta);
      const ra = a.row == null ? Infinity : a.row;
      const rb = b.row == null ? Infinity : b.row;
      if (ra !== rb) return rb - ra;
      if (ta !== tb) return ta ? -1 : 1;
      return 0;
    };
    const list = (scope === "today" ? matching.filter(r => r.date === today) : matching).sort(entrySort_);
    const sum = list.filter(r => !isTransfer(r) && !isIncome(r)).reduce((s, r) => s + r.amount, 0);

    seg.hidden = !includesToday;
    seg.querySelectorAll("button").forEach(b => {
      b.classList.toggle("on", b.dataset.entryScope === scope);
      b.disabled = filtered && b.dataset.entryScope === "today";
    });

    if (filtered) {
      info.innerHTML = `Showing ${list.length} of ${base.length} in ${esc(P.title)} · ${rm(sum)}<a href="#" data-clear="1">Clear</a>`;
    } else if (scope === "today") {
      info.textContent = `${list.length} ${list.length === 1 ? "entry" : "entries"} today · ${rm(sum)}`;
    } else {
      info.textContent = `All ${list.length} ${list.length === 1 ? "entry" : "entries"} in ${P.title} · ${rm(sum)}`;
    }

    if (!list.length) {
      if (scope === "today") {
        listBox.innerHTML = `<div class="empty">No entries today yet.<div><button type="button" class="link-btn" data-show-period="1">Show all entries in ${esc(P.title)}</button></div></div>`;
      } else {
        listBox.innerHTML = '<div class="empty">No entries match this filter.</div>';
      }
      return;
    }

    // Group by date; newest day open, older days collapsed unless the user expands them or a filter is active.
    const groups = [];
    list.forEach(r => {
      const g = groups[groups.length - 1];
      if (g && g.date === r.date) g.rows.push(r);
      else groups.push({ date: r.date, rows: [r] });
    });
    const yesterday = D.add(today, -1);
    const dayLabel = d => d === today ? "Today" : d === yesterday ? "Yesterday"
      : fmtD(d, { weekday: "short" }) + ", " + fmtDMY(d);
    listBox.innerHTML = groups.map((g, idx) => {
      const open = Object.prototype.hasOwnProperty.call(dayState, g.date) ? dayState[g.date] : (filtered || idx === 0);
      const gSum = g.rows.filter(r => !isTransfer(r) && !isIncome(r)).reduce((s, r) => s + r.amount, 0);
      return `
        <section class="tx-day">
          <button type="button" class="tx-day-head" data-day-toggle="${esc(g.date)}" aria-expanded="${open}">
            <span class="tx-day-name">${esc(dayLabel(g.date))}</span>
            <span class="tx-day-meta">${g.rows.length} ${g.rows.length === 1 ? "entry" : "entries"} · ${rm(gSum)}</span>
            <span class="tx-day-chev" aria-hidden="true">▾</span>
          </button>
          <div class="tx-day-body"${open ? "" : " hidden"}>${g.rows.map(r => txRowHtml(r, true)).join("")}</div>
        </section>`;
    }).join("");
  }

  function clearEntryFilters() {
    activeCat = "";
    entryReceiptOnly = false;
    $("entryFilter").value = "";
    renderCategories();
    renderEntries();
  }

  // Device-side sync health hint: only flags entries that are actually stuck, so a quiet week
  // with nothing to sync never triggers it.
  function syncHint_() {
    if (!queue || !queue.length) return null;
    const bad = queue.filter(q => q.error);
    if (bad.length) {
      return {
        id: "sync_error", severity: 2, cooldown: 0, state: "err" + bad.length,
        text: bad.length + (bad.length === 1 ? " entry couldn't" : " entries couldn't") + " sync—check your connection or sign in again."
      };
    }
    const now = Date.now();
    const stale = queue.filter(q => {
      const t = Date.parse(q.loggedAt || "");
      return isFinite(t) && now - t > 48 * 3600 * 1000;
    });
    if (stale.length) {
      return {
        id: "sync_stale", severity: 2, cooldown: 0, state: "stale" + stale.length,
        text: stale.length + (stale.length === 1 ? " entry has" : " entries have") + " been waiting to sync for over 48h—check your connection or sign in again."
      };
    }
    return null;
  }

  // Festive flavor for the bill reminder, shown only while a seasonal theme is active.
  const DUE_SEASON_FLAVOR = {
    raya: "Even the balik kampung budget can spare five seconds. 🌙",
    valentines: "Flowers are expensive; logging is free. 💝",
    cny: "The ang pow budget is watching. 🧧",
    rayahaji: "Qurban budget aside, this bill still counts. 🌙",
    harvest: "Balik kampung isn't free — log this one too. 🌾",
    mooncake: "Mooncake calories don't count, but this bill does. 🥮",
    merdeka: "Merdeka from surprise bills. 🌺",
    deepavali: "Festival lights don't pay the bills — logging does. 🪔",
    halloween: "The scariest thing tonight is an untracked bill. 🎃",
    easter: "A quiet log keeps the season peaceful. 🕊️",
    christmas: "Santa has a list; so does your budget. 🎄",
    newyear: "Old year's bill, new year's resolution. 🎆"
  };
  function hintText_(h) {
    const text = (h && h.text) || "";
    if (!h || h.id !== "due_window") return text;
    const s = activeSeason();
    const flavor = s && DUE_SEASON_FLAVOR[s.id];
    return flavor ? text + " " + flavor : text;
  }

  // Hints shown per main tab: Log gets everything (including sync), Dashboard gets the
  // numbers-related hints, and Progress gets the bills/game nudges. The empty-checklist blocker
  // is skipped on Progress because that view already has its own empty state and Add button.
  const HINT_VIEWS = [
    { tab: "log", el: "logHint", ids: null },
    { tab: "dashboard", el: "dashHint", ids: ["pace_drift", "category_spike", "desc_blank", "unmapped_items"] },
    { tab: "game", el: "progressHint", ids: ["due_window", "keep_streak", "quiet_day", "first_log", "bills_done", "bills_clean_sweep", "early_bird", "receipt_trail"] }
  ];

  // Soft reminders ("Log something today to keep your streak") wait on Log until the user has been
  // idle for a while, so they don't push the form down while someone is actively logging.
  // Setup/sync/auth blockers still show straight away.
  const NUDGES = ["first_log", "keep_streak", "quiet_day", "desc_blank"];
  const LOG_NUDGE_IDLE_MS = 25000, LOG_NUDGE_SHOW_MS = 8000;
  let logNudgeTimer = 0, logNudgeSince = 0, logNudgeReady = false, logNudgePending = false;
  let logNudgeHideTimer = 0, logNudgeHiddenKey = "";

  function armLogNudge_() {
    if (logNudgeTimer) { clearTimeout(logNudgeTimer); logNudgeTimer = 0; }
    if (!logNudgePending || logNudgeReady || tab !== "log" || document.hidden) return;
    const wait = Math.max(0, logNudgeSince + LOG_NUDGE_IDLE_MS - Date.now());
    logNudgeTimer = setTimeout(() => {
      logNudgeTimer = 0;
      if (!logNudgePending || logNudgeReady || tab !== "log" || document.hidden) return;
      logNudgeReady = true;
      renderHints_();
    }, wait);
  }
  function noteLogIdleActivity() {
    if (tab !== "log") return;
    logNudgeSince = Date.now();
    logNudgeReady = false; // activity ends the idle window; a reminder on screen keeps its own hide timer
    if (logNudgePending) armLogNudge_();
  }
  // Once a Log reminder has had its few seconds, fade it out and leave it tucked away for this
  // session (until its state or the day changes).
  function scheduleLogNudgeHide_(el, key) {
    if (logNudgeHideTimer) return;
    logNudgeHideTimer = setTimeout(() => {
      logNudgeHideTimer = 0;
      if (el.hidden || el.dataset.hintKey !== key) return;
      logNudgeHiddenKey = key;
      logNudgeReady = false;
      logNudgeSince = Date.now();
      el.classList.remove("hint-in");
      el.classList.add("hint-out");
      setTimeout(() => {
        if (!el.classList.contains("hint-out")) return;
        el.hidden = true;
        el.innerHTML = "";
        el.classList.remove("hint-out");
        delete el.dataset.hintKey;
      }, 260);
    }, LOG_NUDGE_SHOW_MS);
  }

  // Show the single top-ranked hint per view, with a shared per-hint cooldown that resets when the
  // underlying state changes. Setup/sync blockers (severity 1-2) stay visible until resolved.
  function renderHints_() {
    const g = game;
    const base = (g && Array.isArray(g.hints)) ? g.hints.slice() : [];
    const sh = syncHint_();
    if (sh) base.push(sh);
    const today = todayISO();
    const seen = load(K.hints, {});
    let dirty = false, pendingLog = false;
    HINT_VIEWS.forEach(v => {
      const el = $(v.el);
      if (!el) return;
      const view = el.closest(".view");
      const visible = tab === v.tab && !(view && view.hidden);
      const reauthUp = !!($("reauthBar") && !$("reauthBar").hidden);
      const settingUp = base.some(h => h && h.id === "setup_bills"); // still setting up: no streak/tagging nudges
      const list = reauthUp ? [] : base.filter(h => h && h.id && h.text && (!v.ids || v.ids.indexOf(h.id) !== -1) && !(settingUp && NUDGES.indexOf(h.id) !== -1));
      list.sort((a, b) => (a.severity || 9) - (b.severity || 9));
      const active = [];
      list.forEach(h => {
        const st = seen[h.id];
        const cd = h.cooldown != null ? h.cooldown : (h.severity <= 2 ? 0 : (h.severity === 3 ? 7 : 5));
        const state = h.state || "";
        if (st && st.state === state && today < st.until && st.shownOn !== today) return;
        active.push({ h: h, cd: cd });
      });
      const show = active.slice(0, 1); // one banner at a time
      const top = show.length ? show[0].h : null;
      const topKey = top ? top.id + "|" + (top.state || "") + "|" + today : "";
      const topIsNudge = !!top && NUDGES.indexOf(top.id) !== -1 && (top.severity || 9) >= 3;
      if (v.tab === "log" && topIsNudge) {
        const currentlyShown = !el.hidden && el.dataset.hintKey === topKey;
        if (logNudgeHiddenKey === topKey) {
          el.hidden = true;
          el.innerHTML = "";
          el.classList.remove("hint-in", "hint-out");
          delete el.dataset.hintKey;
          return;
        }
        if (!currentlyShown && !logNudgeReady) {
          pendingLog = true;
          if (!logNudgeSince) logNudgeSince = Date.now();
          el.hidden = true;
          el.innerHTML = "";
          delete el.dataset.hintKey;
          return;
        }
      }
      if (visible) {
        show.forEach(item => {
          const h = item.h;
          const state = h.state || "";
          const until = shiftDayStr_(today, item.cd);
          const prev = seen[h.id];
          if (!prev || prev.shownOn !== today || prev.state !== state || prev.until !== until) {
            seen[h.id] = { state: state, shownOn: today, until: until };
            dirty = true;
          }
        });
      }
      const wasHidden = el.hidden;
      el.hidden = !show.length;
      el.innerHTML = show.map(item => '<div class="log-hint-line">' + esc(hintText_(item.h)) + '</div>').join("");
      if (v.tab === "log") {
        if (show.length) el.dataset.hintKey = topKey;
        else delete el.dataset.hintKey;
      }
      if (visible && show.length && wasHidden && v.tab === "log") {
        el.classList.remove("hint-in");
        void el.offsetWidth;
        el.classList.add("hint-in");
      }
      if (visible && topIsNudge && v.tab === "log") scheduleLogNudgeHide_(el, topKey);
    });
    logNudgePending = pendingLog;
    if (pendingLog && !logNudgeReady && tab === "log" && !document.hidden) {
      if (!logNudgeTimer) armLogNudge_();
    } else if (logNudgeTimer) {
      clearTimeout(logNudgeTimer); logNudgeTimer = 0;
    }
    if (dirty) save(K.hints, seen);
  }

  function applyPrivacy() {
    const label = privacy ? "Show money amounts" : "Hide money amounts";
    document.querySelectorAll("[data-privacy-toggle]").forEach(b => {
      b.textContent = privacy ? "🙈 Show amounts" : "👁️ Hide amounts";
      b.setAttribute("aria-pressed", privacy ? "true" : "false");
      b.setAttribute("aria-label", label);
      b.title = label;
    });
  }

  function togglePrivacy() {
    privacy = !privacy;
    save(K.privacy, privacy);
    applyPrivacy();
    renderGame();
    if (dash.loaded) renderDashboard();
    if (trend.open) renderTrend();
  }

  // ======================= game =======================
  function renderGame() {
    renderConnection();
    renderHints_();
    const g = game;
    if (!g) return;
    $("lvlTitle").textContent = `Lv ${g.level} · ${g.title}`;
    $("lvlSub").textContent = `${g.xp} XP earned`;
    $("lvlSub").title = `Counting from ${g.startStr}`;
    $("streakBox").textContent = `🔥 ${g.streak.current} day${g.streak.current === 1 ? "" : "s"}`;
    const span = Math.max(1, g.nextLevelXp - g.levelStartXp);
    $("xpFill").style.width = Math.min(100, Math.max(0, ((g.xp - g.levelStartXp) / span) * 100)) + "%";
    $("xpToNext").textContent = `${g.nextLevelXp - g.xp} XP to Level ${g.level + 1} · best streak ${g.streak.longest} day(s)`;

    const b = g.bills;
    $("billsMonth").textContent = monthName(b.month + "-01");
    const billsBar = $("billsBar"), billsEmpty = $("billsEmpty"), chest = $("chestNote");
    const unsetHtml = (b.unset || []).map(i => `
          <div class="bill-row">
            <div><div class="bill-name">${billEmoji(i.item, i.category)} ${esc(maskNo(i.item))}</div><div class="bill-meta">${esc(i.category)} · not tracked yet</div></div>
            <button type="button" class="btn small" data-setbill="1">Set amount</button>
          </div>`).join("");
    if (!b.total) {
      $("billsCount").textContent = (b.unset || []).length ? "Set an amount to start tracking a bill." : "No monthly bills yet.";
      billsBar.hidden = true;
      billsEmpty.hidden = false;
      $("billsList").innerHTML = unsetHtml;
      billsBar.hidden = !unsetHtml;
      $("billsFill").style.width = "0%";
      chest.hidden = true;
    } else {
      billsBar.hidden = false;
      billsEmpty.hidden = true;
      $("billsCount").textContent = `${b.cleared} of ${b.total} monthly bills logged`;
      const fill = $("billsFill");
      fill.style.width = (b.cleared / b.total) * 100 + "%";
      fill.className = "bar-fill bill-fill" + (b.cleared === b.total ? " done" : "");

      // Status sits on the right with a distinct shape (not just a colour); the bill's own emoji leads the row.
      const mark = {
        paid: ["✅", "Logged"], late: ["✅", "Logged late"], overdue: ["⚠️", "Overdue"],
        "due-soon": ["⏳", "Due soon"], pending: ["▫️", "Not logged yet"]
      };
      $("billsList").innerHTML = b.items.map(i => {
        let meta = i.category + (i.dueDay ? " · due " + i.dueDay + "th" : "");
        if (i.status === "late") meta += " · logged late";
        if (i.status === "overdue") meta += " · overdue";
        if (i.status === "due-soon") meta += " · due soon";
        return `
          <div class="bill-row bill-${i.status}">
            <div><div class="bill-name">${billEmoji(i.item, i.category)} ${esc(maskNo(i.item))}</div><div class="bill-meta">${esc(meta)}</div></div>
            <div class="bill-amt">${i.paid > 0 ? rmv(i.paid) : "~" + rmv(i.budget)} <span class="bill-mark" role="img" aria-label="${mark[i.status][1]}" title="${mark[i.status][1]}">${mark[i.status][0]}</span></div>
          </div>`;
      }).join("") + unsetHtml;

      chest.hidden = false;
      chest.className = "chest" + (b.chestEarned ? " got" : "");
      chest.textContent = b.chestEarned
        ? `🎁 All bills logged this month. +${b.chestXp} XP chest earned!`
        : `🎁 Log all ${b.total} monthly bills to open the +${b.chestXp} XP chest.`;
    }

    if (g.plan && g.plan.income > 0) {
      $("planCard").hidden = false;
      $("planGrid").innerHTML = `
        <div><div class="p-val">${rmv(g.plan.income)}</div><div class="p-lab">Net income</div></div>
        <div><div class="p-val">${rm(g.plan.plannedOutflow)}</div><div class="p-lab">Planned outflow</div></div>
        <div><div class="p-val">${rmv(g.plan.plannedSurplus)}</div><div class="p-lab">Planned surplus</div></div>`;
    } else {
      $("planCard").hidden = true;
    }

    $("badges").innerHTML = g.badges.map(x => `
      <div class="badge ${x.earned ? "" : "locked"}">
        <div class="b-icon">${esc(x.icon)}</div><div class="b-name">${esc(x.name)}</div><div class="b-desc">${esc(x.desc)}</div>
      </div>`).join("");
  }

  let connKey = null; // mode|target last drawn, so a plain re-render doesn't wipe Test/Sign-in results

  function renderConnection() {
    const g = !!(cfg && cfg.mode === "google");
    let host = "";
    try { host = cfg && cfg.url ? new URL(cfg.url).host : ""; } catch (e) { host = ""; }
    $("connInfo").textContent = (g ? "Connected to Google Drive · " : (cfg && host ? "Connected to " + host + " · " : "")) + "app v" + APP_VERSION;

    // Settings rows: connected account / open the Sheet in Google / sign out / switch mode / disconnect.
    // (The drive.file scope doesn't reveal the user's email address, so the account row names the
    // storage rather than an email — asking for the email would need a broader sign-in scope.)
    $("connAccount").textContent = g ? "Google Drive (signed in on this device)" : (host || "Apps Script web app");
    $("connMode").textContent = g ? "Google Drive: saved to your own spreadsheet" : "Apps Script: your own web app link";
    $("openSheetRow").hidden = !g;
    if (g) $("openSheetBtn").href = "https://docs.google.com/spreadsheets/d/" + encodeURIComponent(cfg.spreadsheetId) + "/edit";
    $("signOutBtn").hidden = !g;
    $("disconnectBtn").hidden = g;
    $("migrateBtn").hidden = g;
    $("installBtn").hidden = !installEvent;
    // Only clear the result messages when the connection itself changes (sign out / switch mode),
    // not when this runs again for a background refresh or the install prompt on the same Settings page.
    const key = (g ? "google|" + cfg.spreadsheetId : "apps|" + (cfg && cfg.url || "")) + "|" + !!cfg;
    if (key !== connKey) {
      connKey = key;
      const box = $("testConnMsg");
      if (box) box.hidden = true;
      const mbox = $("migrateMsg");
      if (mbox) mbox.hidden = true;
    }
  }

  // Plain-language connection check (offline / not signed in / token expired / sheet missing / quota).
  async function testConnection() {
    const box = $("testConnMsg");
    const btn = $("testConnBtn");
    if (btn.disabled) return;
    const say = (text, kind) => {
      box.hidden = !text;
      box.className = "msg " + (kind || "");
      box.textContent = text || "";
    };
    btn.disabled = true;
    say("Checking…", "");
    try {
      if (!navigator.onLine) throw new ApiError("You're offline.", "network");
      if (!cfg) throw new ApiError("Not connected.", "no_cfg");
      if (cfg.mode === "google" && !gAuth.valid()) {
        try { await gAuth.getToken(); }
        catch (e) {
          showReauth();
          say("You're not signed in to Google, or your session expired. Tap \"Sign in again\" above and try again.", "err");
          return;
        }
      }
      await api("ping");
      say(cfg.mode === "google"
        ? "✅ Connected to Google Drive. Your Budget Quest spreadsheet is reachable."
        : "✅ Connected. The Apps Script web app answered.", "ok");
    } catch (e) {
      if (e.code === "reauth") {
        showReauth();
        say("Your Google sign-in expired. Tap \"Sign in again\" above and try again.", "err");
      } else if (e.code === "not_found") {
        say("Your Budget Quest spreadsheet was deleted or can't be accessed. Sign out and sign in again to find or recreate it.", "err");
      } else if (e.code === "permission") {
        say("Google refused access. Check the spreadsheet still exists in your Drive, then sign out and sign in again.", "err");
      } else if (e.code === "quota") {
        say("Google's quota limit was reached. Wait a minute and try again.", "err");
      } else if (e.code === "network") {
        say(cfg && cfg.mode === "google"
          ? "Couldn't reach Google. Check you're online and try again."
          : "Couldn't reach the API. Check you're online, the URL ends in /exec, and deployment access is set to Anyone.", "err");
      } else {
        say("⚠️ " + friendlyError(e), "err");
      }
    } finally {
      btn.disabled = false;
    }
  }

  function switchMode() {
    showSetup("Choose how to store your expenses. Your current connection stays saved until a new one succeeds.", true);
  }

  // Sign out of Google mode: forgets the in-memory token and the saved connection (keys stay in
  // the Sheet, and queued entries stay on this device). Next sign-in finds the same spreadsheet.
  function signOutGoogle() {
    const b = $("signOutBtn");
    if (!b.dataset.armed) {
      b.dataset.armed = "1";
      b.classList.add("armed");
      b.textContent = queue.length ? `${queue.length} not synced yet · tap again` : "Tap again to sign out";
      setTimeout(() => { delete b.dataset.armed; b.classList.remove("armed"); b.textContent = "Sign out"; }, 4000);
      return;
    }
    const token = gAuth.token && gAuth.token.accessToken;
    gAuth.clear();
    try { // best effort: revoke the token so the next sign-in shows the account chooser
      const oauth2 = window.google && window.google.accounts && window.google.accounts.oauth2;
      if (oauth2 && oauth2.revoke && token) oauth2.revoke(token, () => {});
    } catch (e) {}
    clearAccountCache_();
    delete b.dataset.armed;
    b.classList.remove("armed");
    b.textContent = "Sign out";
    hideReauth();
    $("rowsContainer").innerHTML = "";
    showSetup(queue.length ? "Signed out. Entries still waiting to sync are kept on this device and will sync when you sign in again." : "");
  }

  // ======================= search =======================
  let searchSeq = 0, searchTimer = null;

  async function runSearch() {
    clearTimeout(searchTimer);
    const q = $("searchInput").value.trim();
    const box = $("searchResults");
    if (q.length < 2) { box.innerHTML = ""; return; }
    if (offline()) { box.innerHTML = '<div class="empty">📴 Search needs a connection.</div>'; return; }
    const seq = ++searchSeq;
    if (!box.querySelector(".tx-item")) box.innerHTML = '<div class="empty">Searching...</div>'; // keep old results visible on a re-run
    try {
      const res = await api("searchExpenses", { query: q });
      if (seq !== searchSeq) return;
      renderSearch(res, q);
    } catch (e) {
      if (seq !== searchSeq || handleAuth(e)) return;
      box.innerHTML = `<div class="empty">${esc(friendlyError(e))}</div>`;
    }
  }

  function renderSearch(res, q) {
    const box = $("searchResults");
    if (!res.rows.length) {
      box.innerHTML = `<div class="empty">No entries match "${esc(q)}".</div>
        <div class="search-hint">Tip: search by description, item, category, amount or month (e.g. "dec 2026").</div>`;
      return;
    }
    res.rows.forEach(r => { rowIndex[r.row] = r; });
    const more = res.truncated ? ` · showing the latest ${res.rows.length}` : "";
    box.innerHTML = `<div class="search-sum">${res.total} match${res.total === 1 ? "" : "es"} · ${rm(res.sum)}${more}</div>` +
      res.rows.map(r => txRowHtml(r)).join("");
  }

  // ======================= edit / delete =======================
  let editing = null, delArmed = false;
  let editReceipt = null; // { currentId, blob, url, previewUrl, removed, loading, preparing, error, seq }
  const viewerReceipt = { url: "", seq: 0 };

  function renderEditReceipt() {
    try { refreshEditSave(); } catch (e) {}
    const field = $("e-receiptField");
    if (!field) return;
    if (!receiptMode() || !editReceipt) { field.hidden = true; return; }
    field.hidden = false;
    const er = editReceipt;
    const has = !!(er.blob || (er.currentId && !er.removed));
    const src = er.blob ? er.url : (!er.removed && er.currentId ? er.previewUrl : "");
    $("e-receiptEmpty").hidden = has;
    $("e-receiptPreview").hidden = !has;
    const img = $("e-receiptImg");
    if (has && src) { img.src = src; img.hidden = false; } else { img.removeAttribute("src"); img.hidden = true; }
    $("e-receiptView").hidden = !src;
    $("e-receiptGalleryBtn2").hidden = !has;
    $("e-receiptRemove").hidden = !has;
    $("e-receiptGalleryBtn").disabled = offline();
    $("e-receiptGalleryBtn2").disabled = offline();
    let note = "";
    if (offline()) note = "Receipts need a connection.";
    else if (er.preparing) note = "Preparing photo…";
    else if (er.loading) note = "Loading receipt…";
    else if (er.error) note = er.error;
    const n = $("e-receiptNote");
    if (n) { n.hidden = !note; n.textContent = note; }
  }

  function loadEditReceiptPreview(id) {
    if (!editReceipt || !id || editReceipt.currentId !== id) { renderEditReceipt(); return; }
    const seq = ++editReceipt.seq;
    if (offline()) { editReceipt.loading = false; renderEditReceipt(); return; }
    editReceipt.loading = true;
    editReceipt.error = "";
    renderEditReceipt();
    driveGetReceiptBlob_(id).then(blob => {
      if (!editReceipt || editReceipt.seq !== seq) return;
      if (editReceipt.previewUrl) URL.revokeObjectURL(editReceipt.previewUrl);
      editReceipt.previewUrl = URL.createObjectURL(blob);
      editReceipt.loading = false;
      renderEditReceipt();
    }).catch(err => {
      if (!editReceipt || editReceipt.seq !== seq) return;
      editReceipt.loading = false;
      if (handleAuth(err)) showReauth();
      editReceipt.error = (err && err.message) || "Couldn't load receipt preview.";
      renderEditReceipt();
    });
  }

  function setEditReceiptFile(file) {
    if (!file || !editReceipt || !receiptMode()) return;
    if (offline()) { editReceipt.error = "Receipts need a connection."; renderEditReceipt(); return; }
    editReceipt.preparing = true;
    editReceipt.error = "";
    renderEditReceipt();
    compressReceiptImage(file).then(blob => {
      if (!editReceipt) return;
      if (editReceipt.blob && editReceipt.url) URL.revokeObjectURL(editReceipt.url);
      if (editReceipt.previewUrl) { URL.revokeObjectURL(editReceipt.previewUrl); editReceipt.previewUrl = ""; }
      editReceipt.blob = blob;
      editReceipt.url = URL.createObjectURL(blob);
      editReceipt.removed = false;
      editReceipt.preparing = false;
      editReceipt.loading = false;
      editReceipt.error = "";
      editReceipt.seq++;
      renderEditReceipt();
    }).catch(err => {
      if (!editReceipt) return;
      editReceipt.preparing = false;
      editReceipt.error = (err && err.message) || "Couldn't read that image.";
      renderEditReceipt();
    });
  }

  function openReceiptViewer(fileId, localUrl) {
    const modal = $("receiptViewer"), body = $("receiptViewerBody");
    modal.hidden = false;
    const seq = ++viewerReceipt.seq;
    if (viewerReceipt.url) { URL.revokeObjectURL(viewerReceipt.url); viewerReceipt.url = ""; }
    body.innerHTML = "";
    const showImg = src => { const img = document.createElement("img"); img.src = src; img.alt = "Receipt"; body.appendChild(img); };
    if (localUrl) { showImg(localUrl); return; }
    if (!receiptMode()) { body.innerHTML = '<div class="empty">Receipts are available in Google mode.</div>'; return; }
    if (offline()) { body.innerHTML = '<div class="empty">📴 Viewing a receipt needs a connection.</div>'; return; }
    body.innerHTML = '<div class="empty">Loading receipt…</div>';
    driveGetReceiptBlob_(fileId).then(blob => {
      if (seq !== viewerReceipt.seq || modal.hidden) return;
      const url = URL.createObjectURL(blob);
      viewerReceipt.url = url;
      body.innerHTML = "";
      showImg(url);
    }).catch(err => {
      if (seq !== viewerReceipt.seq) return;
      if (handleAuth(err)) showReauth();
      body.innerHTML = '<div class="empty">' + esc((err && err.message) || "Couldn't load receipt.") + "</div>";
    });
  }

  function closeReceiptViewer() {
    const modal = $("receiptViewer");
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    viewerReceipt.seq++;
    if (viewerReceipt.url) { URL.revokeObjectURL(viewerReceipt.url); viewerReceipt.url = ""; }
    $("receiptViewerBody").innerHTML = "";
  }

  function fillSelect(sel, values, current, allowBlank, iconFn) {
    const list = values.slice();
    if (current && list.indexOf(current) === -1) list.push(current); // keep legacy values editable
    if (allowBlank && !current) list.unshift("");
    sel.innerHTML = list.map(v => `<option value="${esc(v)}">${v === "" ? "(none)" : esc(iconFn ? iconFn(v) + " " + v : v)}</option>`).join("");
    sel.value = current || (list.length ? list[0] : "");
  }

  function fillItems(cat, current) {
    const c = opts.categories.find(x => x.name === cat);
    fillSelect($("e-item"), c ? orderedItems_(c) : [], current);
  }

  function editMsg(text) {
    const el = $("editMsg");
    el.hidden = !text;
    el.textContent = text || "";
  }

  // Save stays disabled until something changed; leaving with unsaved changes asks first.
  let editBase = "", editIsBusy = false, discardArmed = false;
  const editSig = () => [$("e-date").value, $("e-cat").value, $("e-item").value, $("e-amt").value, $("e-desc").value, $("e-method").value].join("\u0001");
  const editDirty = () => !!editing && (editSig() !== editBase || !!(editReceipt && (editReceipt.blob || editReceipt.removed)));
  function refreshEditSave() { $("saveEditBtn").disabled = editIsBusy || !editDirty(); }
  function requestCloseEdit() {
    if (editDirty() && !discardArmed) {
      discardArmed = true;
      $("cancelEditBtn").textContent = "Discard changes";
      editMsg("You have unsaved changes. Tap Discard changes to leave without saving.");
      return;
    }
    closeEdit();
  }

  function editBusy(busy) {
    editIsBusy = busy;
    $("delBtn").disabled = busy;
    refreshEditSave();
  }

  function resetDelete() {
    delArmed = false;
    const b = $("delBtn");
    b.textContent = "Delete";
    b.classList.remove("armed");
  }

  function openEdit(row) {
    const r = rowIndex[row];
    if (!r || !opts) return;
    if (offline()) { toast("📴 Editing needs a connection", { ms: 3000 }); return; }
    editing = r;
    setDateInput($("e-date"), r.date);
    $("e-amt").value = Number(r.amount).toFixed(2);
    $("e-desc").value = descOf(r);
    fillSelect($("e-cat"), orderedCategories_().map(c => c.name), r.category);
    fillItems(r.category, r.expenseItem);
    fillSelect($("e-method"), orderedMethods_(), r.method, true, v => methodIcon(v) + " " + methodLabel(v));
    if (editReceipt) {
      if (editReceipt.url) URL.revokeObjectURL(editReceipt.url);
      if (editReceipt.previewUrl) URL.revokeObjectURL(editReceipt.previewUrl);
    }
    editReceipt = receiptMode() ? { currentId: r.receipt || "", blob: null, url: "", previewUrl: "", removed: false, loading: false, preparing: false, error: "", seq: 0 } : null;
    renderEditReceipt();
    if (editReceipt && r.receipt) loadEditReceiptPreview(r.receipt);
    editMsg("");
    resetDelete();
    editBase = editSig();
    discardArmed = false;
    $("cancelEditBtn").textContent = "Cancel";
    editBusy(false);
    $("editModal").hidden = false;
  }

  function closeEdit() {
    editing = null;
    discardArmed = false;
    $("cancelEditBtn").textContent = "Cancel";
    if (editReceipt) {
      if (editReceipt.url) URL.revokeObjectURL(editReceipt.url);
      if (editReceipt.previewUrl) URL.revokeObjectURL(editReceipt.previewUrl);
    }
    editReceipt = null;
    resetDelete();
    $("editModal").hidden = true;
  }

  function afterEdit() {
    invalidateDashboard();
    loadDashboard();
    refreshGame();
    if ($("searchInput").value.trim().length >= 2) runSearch();
  }

  const originalOf = r => ({ date: r.date, expenseItem: r.expenseItem, amount: r.amount });

  // ----- optimistic edit/delete: the list updates at once, the Sheet catches up in the background,
  // and the change is rolled back with a message if the Sheet says no. -----
  const inRange = (date, key) => { const p = key.split("|"); return date >= p[0] && date <= p[1]; };

  function snapshotDash() { return { rows: dash.rows.slice(), cache: load(K.dash, {}) }; }
  function restoreDash(s) { dash.rows = s.rows; save(K.dash, s.cache); renderDashboard(); }

  function patchRowsLocal(row, fn) { // fn(rowObj) -> new rowObj | null (remove); later rows shift up when one is removed
    const apply = rows => {
      const out = [];
      rows.forEach(r => {
        if (r.row === row) { const n = fn(r); if (n) out.push(n); }
        else out.push(!fn.removes || r.row < row ? r : Object.assign({}, r, { row: r.row - 1 }));
      });
      return out;
    };
    dash.rows = apply(dash.rows);
    const cache = load(K.dash, {});
    Object.keys(cache).forEach(k => { cache[k].rows = apply(cache[k].rows); });
    save(K.dash, cache);
  }

  function failEdit(snap, what, e) {
    restoreDash(snap);
    if (!handleAuth(e)) toast("⚠️ Couldn't " + what + ": " + esc(e.code === "network" ? "no connection. Nothing was changed." : (e.message || friendlyError(e))), { ms: 7000 });
  }

  async function saveEdit() {
    if (!editing) return;
    const target = editing, er = editReceipt;
    const updated = {
      date: $("e-date").value, category: $("e-cat").value, expenseItem: $("e-item").value,
      amount: $("e-amt").value, description: $("e-desc").value, method: $("e-method").value
    };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(updated.date) || !updated.category || !updated.expenseItem || !(parseFloat(updated.amount) > 0)) {
      editMsg("Please fill in the date, category, item and a positive amount.");
      return;
    }
    if (er && er.preparing) { editMsg("Please wait for the photo to finish preparing."); return; }
    let newReceiptId = undefined;
    if (er && er.blob) {
      if (offline()) { editMsg("Receipt upload needs a connection."); return; }
      if ($("saveEditBtn").disabled) return;
      editBusy(true);
      editMsg("Uploading receipt…");
      const fname = receiptFileName(updated.date, updated.amount, updated.expenseItem, target.id || ("row" + target.row));
      try {
        newReceiptId = await driveUploadReceipt_(er.blob, fname, target.id || ("row" + target.row));
      } catch (e) {
        editBusy(false);
        if (handleAuth(e)) editMsg("Google sign-in expired. Tap \"Sign in again\" above, then try again. Nothing was changed.");
        else editMsg("Receipt upload failed: " + ((e && e.message) || "unknown error") + " Nothing was changed.");
        return;
      }
      editMsg("");
    }
    if (er) {
      if (newReceiptId !== undefined) updated.receipt = newReceiptId;
      else if (er.removed) updated.receipt = "";
      else if (er.currentId) updated.receipt = er.currentId;
      else if (target.receipt !== undefined) updated.receipt = target.receipt;
    }
    const oldReceipt = target.receipt || (er ? er.currentId : "");
    const snap = snapshotDash();
    closeEdit();
    patchRowsLocal(target.row, r => {
      const n = Object.assign({}, r, { date: updated.date, category: updated.category, expenseItem: updated.expenseItem,
        description: updated.description.trim(), method: updated.method, amount: Number(parseFloat(updated.amount).toFixed(2)),
        receipt: updated.receipt !== undefined ? updated.receipt : r.receipt });
      return inRange(n.date, dash.start + "|" + dash.end) ? n : null; // moved out of this range
    });
    renderDashboard();
    toast("✅ Updated", { ms: 1800 });
    try {
      const res = await api("updateExpense", { row: target.row, original: originalOf(target), updated: updated });
      if (!res.ok) throw new ApiError(res.message || "Update refused", "server");
      if (oldReceipt && updated.receipt !== undefined && updated.receipt !== oldReceipt) driveTrashReceipt_(oldReceipt);
      afterEdit();
    } catch (e) {
      if (newReceiptId) driveTrashReceipt_(newReceiptId);
      failEdit(snap, "save that change", e);
    }
  }

  async function deleteEntry() {
    if (!editing) return;
    const b = $("delBtn");
    if (!delArmed) {
      delArmed = true;
      b.textContent = "Tap again to delete";
      b.classList.add("armed");
      return;
    }
    if (pendingDelete) await pendingDelete.flush(); // sheet rows shift, so settle the previous delete first
    const target = editing, snap = snapshotDash();
    closeEdit();
    const removeFn = () => null; removeFn.removes = true;
    patchRowsLocal(target.row, removeFn);
    document.querySelectorAll('#searchResults [data-edit="' + Number(target.row) + '"]').forEach(el => el.remove());
    renderDashboard();
    // The entry disappears now, but the sheet is only touched after 5 s so "Undo" is a true undo.
    const job = { done: false, timer: 0 };
    job.flush = async () => {
      if (job.done) return;
      job.done = true; clearTimeout(job.timer);
      if (pendingDelete === job) pendingDelete = null;
      try {
        const res = await api("deleteExpense", { row: target.row, original: originalOf(target) });
        if (!res.ok) throw new ApiError(res.message || "Delete refused", "server");
        afterEdit();
      } catch (e) { failEdit(snap, "delete that entry", e); if ($("searchInput").value.trim().length >= 2) runSearch(); }
    };
    pendingDelete = job;
    job.timer = setTimeout(job.flush, 5000);
    toast('🗑 Deleted <button type="button" class="toast-undo" id="undoDelBtn">Undo</button>', { ms: 5000 });
    $("undoDelBtn").addEventListener("click", () => {
      if (job.done) return;
      job.done = true; clearTimeout(job.timer);
      if (pendingDelete === job) pendingDelete = null;
      restoreDash(snap);
      toast("↩️ Entry restored", { ms: 2000 });
      if ($("searchInput").value.trim().length >= 2) runSearch();
    });
  }
  let pendingDelete = null;
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && pendingDelete) pendingDelete.flush(); });

  // ======================= wiring =======================
  function disconnect() {
    const b = $("disconnectBtn");
    if (!b.dataset.armed) {
      b.dataset.armed = "1";
      b.classList.add("armed");
      b.textContent = queue.length ? `${queue.length} not synced yet · tap again` : "Tap again to sign out";
      setTimeout(() => { delete b.dataset.armed; b.classList.remove("armed"); b.textContent = "Sign out"; }, 4000);
      return;
    }
    clearAccountCache_();
    hideReauth();
    delete b.dataset.armed;
    b.classList.remove("armed");
    b.textContent = "Sign out";
    $("setupUrl").value = "";
    $("rowsContainer").innerHTML = "";
    showSetup(queue.length ? "Disconnected. Entries still waiting to sync are kept and will sync when you reconnect." : "");
  }

  function wire() {
    initReorder_();
    $("setupBtn").addEventListener("click", connect);
    $("setupKey").addEventListener("keydown", e => { if (e.key === "Enter") connect(); });
    $("googleSignInBtn").addEventListener("click", connectGoogle);
    $("authOverlayCancel").addEventListener("click", cancelGoogleAuth);
    $("appsChoiceBtn").addEventListener("click", () => {
      $("appsForm").hidden = false;
      $("appsAlt").hidden = true;
      $("setupUrl").focus();
    });
    $("setupBackBtn").addEventListener("click", () => {
      if (!cfg) { showSetup(""); return; }
      startApp();
    });
    $("reauthBtn").addEventListener("click", reauthGoogle);
    $("testConnBtn").addEventListener("click", testConnection);
    $("signOutBtn").addEventListener("click", signOutGoogle);
    $("switchModeBtn").addEventListener("click", switchMode);
    $("migrateBtn").addEventListener("click", migrateFromApps);

    document.querySelectorAll(".tabbar button").forEach(b => b.addEventListener("click", () => {
      showTab(b.dataset.tab);
    }));
    document.querySelectorAll("[data-privacy-toggle]").forEach(b => b.addEventListener("click", togglePrivacy));
    applyPrivacy();
    $("searchBtn").addEventListener("click", () => showTab(tab === "search" ? (prevTab || "log") : "search"));
    $("searchBackBtn").addEventListener("click", () => showTab(prevTab || "log"));
    $("settingsBtn").addEventListener("click", () => showTab(tab === "settings" ? (prevTab || "log") : "settings"));
    $("settingsBackBtn").addEventListener("click", () => showTab(prevTab || "log"));
    $("refreshBtn").addEventListener("click", () => { toast("Refreshing…", { ms: 1200 }); refreshAll(true); });
    $("toast").addEventListener("click", () => $("toast").classList.remove("show"));

    $("addRowBtn").addEventListener("click", addPage);
    $("saveBtn").addEventListener("click", submitRows);

    $("batchBar").addEventListener("click", e => {
      const b = e.target.closest("[data-bb]");
      if (b) showPage(Number(b.dataset.bb));
    });
    // keep red markers/banner in step with edits (setTimeout: let the click/input handlers finish first)
    $("rowsContainer").addEventListener("click", () => setTimeout(syncValidation, 0));
    $("rowsContainer").addEventListener("input", () => setTimeout(syncValidation, 0));
    // money inputs (text + decimal keypad): see cleanMoney. Tidy "12.5" -> "12.50" when you leave the field.
    document.addEventListener("input", e => {
      const el = e.target;
      if (el.classList && el.classList.contains("f-amt")) { onAmtInput(el, e.inputType); return; }
      if (!el.classList || !el.classList.contains("money")) return;
      const before = el.value, caret = el.selectionStart;
      const out = cleanMoney(before, e.inputType === "insertFromPaste");
      if (out === before) return;
      el.value = out;
      const pos = Math.max(0, Math.min(out.length, (caret == null ? out.length : caret) - (before.length - out.length)));
      try { el.setSelectionRange(pos, pos); } catch (err) { /* not supported: caret stays at the end */ }
    }, true); // capture: runs before the handlers below read the value
    $("rowsContainer").addEventListener("focusout", e => {
      if (!e.target.classList.contains("f-amt")) return;
      const v = parseFloat(e.target.value);
      if (v > 0) e.target.value = v.toFixed(2);
      e.target._amt = e.target.value ? { mode: "lit", s: e.target.value } : { mode: "cents", s: "" };
      e.target.dataset.prev = e.target.value;
      updateSaveLabel();
    });
    // keep the caret at the end of the amount so digits always shift in from the right
    const amtCaretEnd = e => {
      const el = e.target;
      if (!el.classList || !el.classList.contains("f-amt")) return;
      setTimeout(() => { try { el.setSelectionRange(el.value.length, el.value.length); } catch (err) { /* ignore */ } }, 0);
    };
    $("rowsContainer").addEventListener("focusin", amtCaretEnd);
    $("rowsContainer").addEventListener("click", amtCaretEnd);
    $("rowsContainer").addEventListener("input", e => {
      const card = e.target.closest(".row-card");
      if (card) {
        if (e.target.classList.contains("f-amt")) card.querySelector(".amt-box").classList.remove("field-missing");
        if (e.target.classList.contains("f-date")) card.querySelector(".date-chip").classList.remove("field-missing");
        if (e.target.classList.contains("f-desc")) card.classList.remove("invalid");
      }
      updateSaveLabel();
    });

    $("rowsContainer").addEventListener("click", e => {
      const card = e.target.closest(".row-card");
      if (!card) return;

      const kindBtn = e.target.closest(".kind-seg button");
      if (kindBtn) { setKind(card, kindBtn.dataset.kind); return; }

      const tile = e.target.closest(".cat-tile");
      if (tile) {
        if (tile.dataset.more) openMoreSheet(card);
        else if (tile.dataset.cat) chooseCategory(card, tile.dataset.cat, false);
        return;
      }

      if (e.target.closest("[data-additem]")) { openQuickItemModal(card); return; }

      const ichip = e.target.closest(".chip[data-item]");
      if (ichip) {
        card.dataset.picked = "1";
        card.querySelector(".f-item").value = ichip.dataset.item;
        card.querySelectorAll(".items-chips .chip").forEach(x => {
          const on = x === ichip;
          x.classList.toggle("on", on);
          x.setAttribute("aria-pressed", on);
        });
        card.querySelector(".items-chips").classList.remove("field-missing");
        card.classList.remove("invalid");
        prefillFromLast(card);
        updateSaveLabel();
        return;
      }

      const mchip = e.target.closest(".chip[data-m]");
      if (mchip) {
        setMethod(card, mchip.dataset.m);
        card.querySelector(".f-chips").classList.remove("field-missing");
        card.classList.remove("invalid");
        return;
      }

      if (e.target.closest(".note-toggle")) {
        card.querySelector(".note-toggle").hidden = true;
        const d = card.querySelector(".f-desc");
        d.hidden = false;
        d.focus({ preventScroll: true });
        return;
      }

      if (e.target.closest(".pg-prev")) { showPage(pageIdx - 1); return; }
      if (e.target.closest(".pg-next")) { showPage(pageIdx + 1); return; }

      if (e.target.closest(".del-btn")) {
        const ps = pageCards();
        if (ps.length <= 1) return;
        const idx = ps.indexOf(card);
        card.remove();
        showPage(Math.min(idx, pageCards().length - 1));
        return;
      }
    });

    $("catSheetClose").addEventListener("click", closeCatSheet);
    $("catSheet").addEventListener("click", e => { if (e.target.id === "catSheet") closeCatSheet(); });
    $("catSheetReset").addEventListener("click", () => {
      if (!hasCatOrder_()) return;
      orderData.cats = [];
      save(K.order, orderData);
      pageCards().forEach(c => { renderTiles(c); renderItems(c); });
      if (sheetCard) openMoreSheet(sheetCard);
      toast("↺ Category order reset", { ms: 2000 });
    });
    $("pickSheetClose").addEventListener("click", closePickSheet);
    $("pickSheet").addEventListener("click", e => { if (e.target.id === "pickSheet") closePickSheet(); });
    $("pickRenameBtn").addEventListener("click", () => {
      const target = pickActionTarget;
      closePickSheet();
      if (target) openRenameModal(target);
    });
    $("renameCancel").addEventListener("click", closeRenameModal);
    $("renameSave").addEventListener("click", renameSave);
    $("renameInput").addEventListener("input", renameResetWarn);
    $("renameModal").addEventListener("click", e => { if (e.target.id === "renameModal") closeRenameModal(); });
    $("renameModal").addEventListener("keydown", e => {
      if (e.key === "Escape") closeRenameModal();
      else if (e.key === "Enter" && e.target.id === "renameInput") { e.preventDefault(); renameSave(); }
    });
    $("catSheetList").addEventListener("click", e => {
      const b = e.target.closest(".sheet-cat");
      if (!b || !sheetCard) return;
      const card = sheetCard;
      closeCatSheet();
      chooseCategory(card, b.dataset.cat, true);
    });

    $("pendingList").addEventListener("click", e => {
      const id = e.target.dataset && e.target.dataset.del;
      if (!id) return;
      const dropped = queue.find(q => q.id === id);
      queue = queue.filter(q => q.id !== id);
      if (dropped && dropped.receiptFileId && receiptMode()) driveTrashReceipt_(dropped.receiptFileId);
      persistQueue();
      if (tab === "dashboard") renderDashboard();
    });
    $("syncBtn").addEventListener("click", () => flushQueue(true));

    ["startDate", "endDate", "e-date"].forEach(id => bindDateChip($(id)));
    // Custom range applies itself as soon as both dates are valid (no Apply button to forget).
    ["startDate", "endDate"].forEach(id => $(id).addEventListener("change", () => {
      const x = $("startDate").value, y = $("endDate").value;
      if (x && y && x <= y && (x !== view.cs || y !== view.ce)) applyCustom();
    }));
    $("periodSeg").addEventListener("click", e => { const b = e.target.closest("[data-mode]"); if (b) setMode(b.dataset.mode); });
    $("dashPrev").addEventListener("click", () => shiftPeriod(-1));
    $("dashNext").addEventListener("click", () => shiftPeriod(1));
    $("applyBtn").addEventListener("click", applyCustom);
    $("scopeRow").addEventListener("click", e => { const b = e.target.closest("[data-scope]"); if (b) { view.scope = b.dataset.scope; saveView(); renderDashboard(); } });
    $("basisRow").addEventListener("click", e => { const b = e.target.closest("[data-basis]"); if (b) { view.basis = b.dataset.basis; saveView(); renderDashboard(); } });
    $("exclNote").addEventListener("click", e => { if (e.target.closest("[data-showall]")) { view.scope = "all"; saveView(); renderDashboard(); } });
    $("categoryBreakdown").addEventListener("click", e => {
      const row = e.target.closest(".cat-row");
      if (!row) return;
      activeCat = activeCat === row.dataset.cat ? "" : row.dataset.cat;
      renderCategories();
      renderEntries();
    });
    $("entryFilter").addEventListener("input", renderEntries);
    $("entryReceiptFilter").addEventListener("click", () => {
      entryReceiptOnly = !entryReceiptOnly;
      renderEntries();
    });
    $("entryInfo").addEventListener("click", e => {
      if (e.target.dataset && e.target.dataset.clear) { e.preventDefault(); clearEntryFilters(); }
    });
    $("entryScopeSeg").addEventListener("click", e => {
      const b = e.target.closest("[data-entry-scope]");
      if (!b || b.disabled) return;
      entryScope = b.dataset.entryScope;
      renderEntries();
    });

    const openFromList = e => {
      const rb = e.target.closest("[data-receipt]");
      if (rb) { e.preventDefault(); e.stopPropagation(); openReceiptViewer(rb.dataset.receipt); return; }
      const b = e.target.closest("[data-edit]");
      if (b) openEdit(Number(b.dataset.edit));
    };
    $("txList").addEventListener("click", e => {
      const rb = e.target.closest("[data-receipt]");
      if (rb) { e.preventDefault(); e.stopPropagation(); openReceiptViewer(rb.dataset.receipt); return; }
      const dayBtn = e.target.closest("[data-day-toggle]");
      if (dayBtn) {
        const d = dayBtn.dataset.dayToggle;
        dayState[d] = dayBtn.getAttribute("aria-expanded") !== "true";
        renderEntries();
        return;
      }
      if (e.target.closest("[data-show-period]")) { entryScope = "period"; renderEntries(); return; }
      openFromList(e);
    });
    $("searchResults").addEventListener("click", openFromList);
    const openOnKey = e => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const rb = e.target.closest("[data-receipt]");
      if (rb) { e.preventDefault(); openReceiptViewer(rb.dataset.receipt); return; }
      const b = e.target.closest("[data-edit]");
      if (b) { e.preventDefault(); openEdit(Number(b.dataset.edit)); }
    };
    $("txList").addEventListener("keydown", openOnKey);
    $("searchResults").addEventListener("keydown", openOnKey);
    $("view-dashboard").addEventListener("click", e => { if (e.target.closest("[data-retry]")) loadDashboard(); });
    let kbTimer = 0;
    const kbSoon = ms => { clearTimeout(kbTimer); kbTimer = setTimeout(keepFieldVisible, ms); };
    document.addEventListener("focusin", () => kbSoon(320)); // after the keyboard has slid up
    if (window.visualViewport) window.visualViewport.addEventListener("resize", () => kbSoon(120));
    $("seasonRow").addEventListener("click", e => {
      const b = e.target.closest(".chip[data-season]");
      if (!b) return;
      save(K.season, b.dataset.season);
      applySeason();
      seasonBurst(); // preview the choice
    });
    $("seasonMsgX").addEventListener("click", () => {
      const s = activeSeason();
      if (s) save(K.seasonX, todayISO() + s.id);
      stopSeasonMsgAnim_(true);
      $("seasonMsgText").textContent = "";
      const sr = $("seasonMsgSr");
      if (sr) sr.textContent = "";
    });
    // Counts as activity for the idle-gated Log reminders.
    ["pointerdown", "keydown", "input", "scroll"].forEach(ev => document.addEventListener(ev, noteLogIdleActivity, { capture: true, passive: true }));
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        if (logNudgeTimer) { clearTimeout(logNudgeTimer); logNudgeTimer = 0; }
        return;
      }
      applySeason(); // app left open over midnight
      if (tab === "log" && logNudgePending && !logNudgeReady) {
        if (Date.now() - logNudgeSince >= LOG_NUDGE_IDLE_MS) { logNudgeReady = true; renderHints_(); }
        else armLogNudge_();
      }
    });
    applySeason();
    $("trendToggle").addEventListener("click", toggleTrend);
    $("trendBody").addEventListener("click", e => {
      const g = e.target.closest("g[data-i]");
      if (g) { trend.sel = +g.dataset.i; renderTrend(); }
    });
    $("cashBody").addEventListener("click", e => {
      if (!e.target.closest('[data-act="log-income"]')) return;
      showTab("log");
      const card = pageCards()[pageIdx];
      if (card) setKind(card, "income");
    });

    $("searchGoBtn").addEventListener("click", runSearch);
    $("searchInput").addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 400); });
    $("searchInput").addEventListener("keydown", e => { if (e.key === "Enter") runSearch(); });

    $("e-cat").addEventListener("change", e => fillItems(e.target.value, ""));
    $("saveEditBtn").addEventListener("click", saveEdit);
    $("delBtn").addEventListener("click", deleteEntry);
    $("cancelEditBtn").addEventListener("click", requestCloseEdit);
    $("editModal").addEventListener("input", refreshEditSave);
    $("editModal").addEventListener("change", refreshEditSave);
    $("editModal").addEventListener("click", e => { if (e.target.id === "editModal") requestCloseEdit(); });

    // Receipt picker inside the Edit modal + full-screen viewer.
    const pickEditReceipt = which => {
      if (!editReceipt) return;
      if (offline()) { editReceipt.error = "Receipts need a connection."; renderEditReceipt(); return; }
      const inp = $("e-receiptInput"); // no capture attribute: the phone offers camera, photo library and files in one sheet
      inp.value = "";
      inp.click();
    };
    $("e-receiptGalleryBtn").addEventListener("click", () => pickEditReceipt("gallery"));
    $("e-receiptGalleryBtn2").addEventListener("click", () => pickEditReceipt("gallery"));
    ["e-receiptInput"].forEach(id => $(id).addEventListener("change", e => {
      const file = e.target.files && e.target.files[0];
      e.target.value = "";
      if (file) setEditReceiptFile(file);
    }));
    $("e-receiptRemove").addEventListener("click", () => {
      if (!editReceipt) return;
      if (editReceipt.blob && editReceipt.url) URL.revokeObjectURL(editReceipt.url);
      if (editReceipt.previewUrl) URL.revokeObjectURL(editReceipt.previewUrl);
      editReceipt.blob = null; editReceipt.url = ""; editReceipt.previewUrl = "";
      editReceipt.removed = true; editReceipt.loading = false; editReceipt.preparing = false; editReceipt.error = "";
      editReceipt.seq++;
      renderEditReceipt();
    });
    $("e-receiptView").addEventListener("click", () => {
      if (!editReceipt) return;
      if (editReceipt.blob) openReceiptViewer(null, editReceipt.url);
      else if (editReceipt.previewUrl) openReceiptViewer(null, editReceipt.previewUrl);
      else if (editReceipt.currentId) openReceiptViewer(editReceipt.currentId);
    });
    $("receiptViewerClose").addEventListener("click", closeReceiptViewer);
    $("receiptViewer").addEventListener("click", e => { if (e.target.id === "receiptViewer") closeReceiptViewer(); });
    $("ocrPromptScan").addEventListener("click", () => {
      const ctx = ocrPromptCtx;
      closeOcrPrompt();
      if (!ctx || !ctx.card) return;
      ctx.card._nextReceiptAction = "scan";
      const inp = ctx.card.querySelector(ctx.which === "scan" ? ".f-receipt-scan" : ".f-receipt-gallery");
      if (inp) { inp.value = ""; inp.click(); }
    });
    $("ocrPromptAttach").addEventListener("click", () => {
      const ctx = ocrPromptCtx;
      closeOcrPrompt();
      if (!ctx || !ctx.card) return;
      ctx.card._nextReceiptAction = "attach";
      const inp = ctx.card.querySelector(ctx.which === "scan" ? ".f-receipt-scan" : ".f-receipt-gallery");
      if (inp) { inp.value = ""; inp.click(); }
    });
    $("ocrPromptCancel").addEventListener("click", closeOcrPrompt);
    $("ocrPrompt").addEventListener("click", e => { if (e.target.id === "ocrPrompt") closeOcrPrompt(); });
    document.addEventListener("keydown", e => {
      if (e.key !== "Escape") return;
      if (!$("receiptViewer").hidden) closeReceiptViewer();
      else if (!$("ocrPrompt").hidden) closeOcrPrompt();
    });

    // Bills & items editor (opened from Progress and from Settings)
    $("billsList").addEventListener("click", e => { if (e.target.closest("[data-setbill]")) openItemsEditor("game", false); });
    $("editBillsBtn").addEventListener("click", () => openItemsEditor("game", false));
    $("addBillsBtn").addEventListener("click", () => openItemsEditor("game", true));
    $("settingsItemsBtn").addEventListener("click", () => openItemsEditor("settings", false));
    $("itemsBackBtn").addEventListener("click", () => { if (itemsEd) showTab(itemsEd.back || "game"); else showTab("game"); });
    $("itemsSaveBtn").addEventListener("click", itemsSave);
    $("itemsReloadBtn").addEventListener("click", itemsReload);
    $("itemsEditor").addEventListener("click", e => {
      if (!itemsEd) return;
      if (e.target.closest("#itemsRetryBtn")) { loadItemsEditor(); return; }
      const row = e.target.closest("[data-edititem]");
      if (row) { openItemModal(row.dataset.edititem, ""); return; }
      if (e.target.closest("#addBillBtn")) { openItemModal(null, "Fixed"); return; }
      if (e.target.closest("#addOtherBtn")) { openItemModal(null, "Periodic"); return; }
      const rm = e.target.closest("[data-rmmethod]");
      if (rm) { itemsRemoveMethod(Number(rm.dataset.rmmethod)); return; }
      if (e.target.closest("#methodAddBtn")) { itemsAddMethod(); return; }
    });
    $("itemsEditor").addEventListener("input", e => {
      if (!itemsEd || !itemsEd.cur) return;
      if (e.target.id === "ed-income") { itemsEd.cur.income = e.target.value; itemsChanged(false); }
      else if (e.target.id === "ed-start") { itemsEd.cur.startStr = e.target.value; itemsChanged(false); }
    });
    $("itemsEditor").addEventListener("keydown", e => {
      if (e.target.id === "methodNew" && e.key === "Enter") { e.preventDefault(); itemsAddMethod(); }
    });
    $("itemsEditor").addEventListener("toggle", e => {
      if (!itemsEd) return;
      if (e.target.id === "otherDetails") itemsEd.openOther = e.target.open;
      if (e.target.id === "moreDetails") itemsEd.openMore = e.target.open;
    }, true);

    $("i-type").addEventListener("change", itemTypeHint);
    $("i-removeBill").addEventListener("click", () => {
      $("i-type").value = "Periodic";
      itemTypeHint();
      $("i-typeHint").textContent = "Moved to Periodic — it will no longer appear in the Progress checklist. You can still change it above.";
    });
    $("itemOkBtn").addEventListener("click", itemModalOk);
    $("itemCancelBtn").addEventListener("click", closeItemModal);
    $("itemDelBtn").addEventListener("click", itemModalDelete);
    $("itemModal").addEventListener("click", e => { if (e.target.id === "itemModal") closeItemModal(); });
    $("itemModal").addEventListener("keydown", e => { if (e.key === "Escape") closeItemModal(); });
    $("itemModal").addEventListener("input", () => {
      if (itemDelArmed) {
        itemDelArmed = false;
        const d = $("itemDelBtn");
        d.classList.remove("armed");
        d.textContent = "Delete";
      }
    });

    // Quick-add item from the Log form.
    $("qi-type").addEventListener("change", quickItemTypeHint_);
    $("qiSave").addEventListener("click", quickItemSave);
    $("qiCancel").addEventListener("click", closeQuickItemModal);
    $("qiManage").addEventListener("click", () => { closeQuickItemModal(); openItemsEditor("log", false); });
    $("quickItemModal").addEventListener("click", e => { if (e.target.id === "quickItemModal") closeQuickItemModal(); });
    $("quickItemModal").addEventListener("keydown", e => {
      if (e.key === "Escape") closeQuickItemModal();
      else if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); quickItemSave(); }
    });

    $("disconnectBtn").addEventListener("click", disconnect);
    $("installBtn").addEventListener("click", async () => {
      if (!installEvent) return;
      installEvent.prompt();
      try { await installEvent.userChoice; } catch (e) {}
      installEvent = null;
      renderConnection();
    });
    $("updateBtn").addEventListener("click", async () => {
      if (!("serviceWorker" in navigator)) { toast("Updates are automatic in this browser."); return; }
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) await reg.update();
        toast("✅ You're on the latest version (v" + APP_VERSION + ")", { ms: 3000 });
      } catch (e) { toast("Couldn't check for updates right now."); }
    });

    // Live horizontal swipe between the main tabs (Log ↔ Dashboard ↔ Progress). The current and
    // adjacent views follow the finger, then snap to the next tab or back. Ignores edge swipes reserved
    // by the OS/browser, overlays/modals, text inputs (except the Log amount field) and horizontal scrollers.
    let swipe = null;
    let swipeAnimating = false;
    const swipeBlocked = target => {
      if (!target || !target.closest) return true;
      if (target.closest("textarea, select, [contenteditable], .modal, .sheet-back, .batch-bar, .tr-svg, .seg, .opt-row, .chips, .date-controls, .log-dock, .tabbar")) return true;
      // Text inputs keep their normal caret/selection drag, but the Log amount field is a swipe surface too.
      if (target.closest("input") && !target.closest("input.f-amt")) return true;
      let el = target;
      while (el && el.nodeType === 1) {
        const cs = getComputedStyle(el);
        if ((cs.overflowX === "auto" || cs.overflowX === "scroll") && el.scrollWidth > el.clientWidth + 4) return true;
        el = el.parentElement;
      }
      return false;
    };
    const beginSwipeDrag = s => {
      const i = MAIN_TABS.indexOf(tab), ni = i + s.dir;
      if (i === -1 || ni < 0 || ni >= MAIN_TABS.length) return false;
      const oldV = $("view-" + tab), newV = $("view-" + MAIN_TABS[ni]), views = $("views"), dock = $("logDock");
      if (!oldV || !newV || !views) return false;
      s.oldV = oldV; s.newV = newV; s.dock = dock; s.views = views;
      s.oldIsLog = tab === "log"; s.newIsLog = MAIN_TABS[ni] === "log";
      s.nextTab = MAIN_TABS[ni];
      s.width = views.clientWidth || window.innerWidth;
      newV.hidden = false;
      newV.classList.add("swipe-drag");
      [oldV, newV, dock].forEach(el => { if (el) { el.style.transition = "none"; el.style.willChange = "transform"; } });
      if (s.newIsLog && dock) dock.hidden = false;
      return true;
    };
    const placeSwipe = (s, dx) => {
      // Only drag in the locked direction; reversing the finger parks the views at the edge and snaps back.
      const move = s.dir > 0 ? Math.min(0, dx) : Math.max(0, dx);
      const base = s.dir > 0 ? s.width : -s.width;
      const oldX = move, newX = base + move;
      s.oldV.style.transform = `translate3d(${oldX}px,0,0)`;
      s.newV.style.transform = `translate3d(${newX}px,0,0)`;
      if (s.dock) {
        if (s.oldIsLog) s.dock.style.transform = `translate3d(${oldX}px,0,0)`;
        else if (s.newIsLog) s.dock.style.transform = `translate3d(${newX}px,0,0)`;
      }
    };
    const finishSwipe = (s, dx, dt, cancelled) => {
      const dist = s.dir > 0 ? -dx : dx;
      const commit = !cancelled && (dist > Math.min(110, s.width * 0.28) || (dist / Math.max(dt, 1) > 0.45 && dist > 24));
      const blurActive = () => { const ae = document.activeElement; if (ae && ae.blur) ae.blur(); };
      if (s.reduced) {
        if (commit) { blurActive(); showTab(s.nextTab); }
        return;
      }
      const dur = reducedMotion() ? 0 : (commit || cancelled ? 200 : 180);
      const oldX = commit ? -s.dir * s.width : 0;
      const newX = commit ? 0 : s.dir * s.width;
      swipeAnimating = true;
      const set = (el, x) => {
        if (!el) return;
        el.style.transition = dur ? `transform ${dur}ms cubic-bezier(0.22, 0.61, 0.36, 1)` : "none";
        el.style.transform = `translate3d(${x}px,0,0)`;
      };
      set(s.oldV, oldX);
      set(s.newV, newX);
      if (s.dock) {
        if (s.oldIsLog) set(s.dock, oldX);
        else if (s.newIsLog) set(s.dock, newX);
      }
      setTimeout(() => {
        const reset = el => { if (!el) return; el.style.transition = ""; el.style.transform = ""; el.style.willChange = ""; };
        reset(s.oldV); reset(s.newV); reset(s.dock);
        s.newV.classList.remove("swipe-drag");
        if (commit) {
          blurActive();
          showTab(s.nextTab);
        } else {
          s.newV.hidden = true;
          if (s.dock) {
            if (s.newIsLog) s.dock.hidden = true;
            else s.dock.hidden = tab !== "log";
          }
        }
        swipeAnimating = false;
      }, dur ? dur + 20 : 0);
    };
    document.addEventListener("touchstart", e => {
      swipe = null;
      if (reorderState || swipeAnimating || $("app").hidden || e.touches.length !== 1 || MAIN_TABS.indexOf(tab) === -1) return;
      if (document.querySelector(".modal:not([hidden]), .sheet-back:not([hidden])")) return;
      const t = e.touches[0];
      if (t.clientX < 24 || t.clientX > window.innerWidth - 24) return;
      if (swipeBlocked(e.target)) return;
      swipe = { x: t.clientX, y: t.clientY, t: Date.now(), locked: false, reduced: reducedMotion(), dir: 0, nextTab: "", width: 0 };
    }, { passive: true });
    document.addEventListener("touchmove", e => {
      if (!swipe) return;
      const s = swipe;
      if (e.touches.length !== 1) {
        swipe = null;
        if (s.locked && !s.reduced) finishSwipe(s, 0, 1000, true);
        return;
      }
      const t = e.touches[0];
      const dx = t.clientX - s.x, dy = t.clientY - s.y;
      if (!s.locked) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (Math.abs(dy) >= Math.abs(dx) * 1.2) { swipe = null; return; } // vertical scroll wins
        if (Math.abs(dx) < Math.abs(dy) * 1.2) return; // wait for a clearer horizontal direction
        s.dir = dx < 0 ? 1 : -1;
        const i = MAIN_TABS.indexOf(tab);
        if (i === -1 || i + s.dir < 0 || i + s.dir >= MAIN_TABS.length) { swipe = null; return; }
        s.width = $("views") ? $("views").clientWidth : window.innerWidth;
        s.nextTab = MAIN_TABS[i + s.dir];
        if (s.reduced) { s.locked = true; return; }
        if (!beginSwipeDrag(s)) { swipe = null; return; }
        s.locked = true;
      }
      if (s.locked) {
        if (e.cancelable) e.preventDefault();
        if (!s.reduced) placeSwipe(s, dx);
      }
    }, { passive: false });
    document.addEventListener("touchend", e => {
      if (!swipe) return;
      const s = swipe;
      swipe = null;
      const t = e.changedTouches && e.changedTouches[0];
      if (!t) return;
      const dx = t.clientX - s.x, dy = t.clientY - s.y, dt = Date.now() - s.t;
      if (!s.locked) {
        // Very quick swipe that never crossed the touchmove lock: keep the old flick fallback.
        if (dt > 700 || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        const i = MAIN_TABS.indexOf(tab), dir = dx < 0 ? 1 : -1;
        if (i === -1 || i + dir < 0 || i + dir >= MAIN_TABS.length) return;
        if (reducedMotion()) { const ae = document.activeElement; if (ae && ae.blur) ae.blur(); showTab(MAIN_TABS[i + dir]); return; }
        s.dir = dir; s.width = $("views") ? $("views").clientWidth : window.innerWidth;
        s.reduced = false;
        if (!beginSwipeDrag(s)) return;
        s.locked = true;
        placeSwipe(s, dx);
      }
      finishSwipe(s, dx, dt, false);
    }, { passive: true });
    document.addEventListener("touchcancel", () => {
      const s = swipe;
      swipe = null;
      if (s && s.locked && !s.reduced) finishSwipe(s, 0, 1000, true);
    }, { passive: true });

    window.addEventListener("online", () => { netFail = false; renderPill(); syncReceiptControls_(); if (editing) renderEditReceipt(); refreshAll(true); });
    window.addEventListener("offline", () => { renderPill(); syncReceiptControls_(); if (editing) renderEditReceipt(); });
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refreshAll(false); });
    window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvent = e; renderConnection(); });
    window.addEventListener("appinstalled", () => { installEvent = null; renderConnection(); });
  }

  // ======================= service worker =======================
  function registerSW() {
    if (!("serviceWorker" in navigator)) return;
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || reloaded) return; // first install: nothing to reload
      reloaded = true;
      location.reload();
    });
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  // ======================= boot =======================
  // A pairing link like  https://your-site/#url=<API URL>&key=<KEY>  pre-fills the setup screen.
  // The part after # never goes to the web host, and it's removed from the address bar right away.
  function readPairingLink() {
    const h = new URLSearchParams(location.hash.replace(/^#/, ""));
    const url = h.get("url"), key = h.get("key");
    if (url || key) history.replaceState(null, "", location.pathname + location.search);
    return { url: url, key: key };
  }

  function boot() {
    wire();
    registerSW();
    const pair = readPairingLink();
    if (cfg && opts && !pair.key) {
      startApp();
    } else {
      showSetup("");
      if (pair.url || pair.key) {
        $("appsForm").hidden = false;
        $("appsAlt").hidden = true;
        if (pair.url) $("setupUrl").value = pair.url;
        if (pair.key) $("setupKey").value = pair.key;
      }
    }
  }

  boot();
})();
