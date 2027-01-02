"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// core.js — constants, helpers, shared state, backend interface, toast and privacy toggle.
  const APP_VERSION = "2.8.23"; // shown in Settings and the "Check for update" toast; keep in step with sw.js VERSION
  // Public OAuth Client ID for Google mode (safe to ship in client-side code — there is NO client secret).
  // Read from config.js (gitignored, see config.example.js) so the real client id is not in the repo;
  // falls back to the placeholder, which keeps Google mode disabled with a friendly message.
  // Steps are in README.md ("Google mode — Sign in with Google"). Authorise your static host URL as a
  // JavaScript origin. Required APIs: Google Sheets API and Google Drive API.
  const GOOGLE_CLIENT_ID = String((window.BQ_CONFIG && window.BQ_CONFIG.googleClientId) || "YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com").trim();
  const GOOGLE_SCOPE = "https://www.googleapis.com/auth/drive.file"; // only files this app created — never the broad drive/spreadsheets scopes
  const K = { cfg: "bq.cfg", queue: "bq.queue", opts: "bq.opts", game: "bq.game", dash: "bq.dash", last: "bq.last", boot: "bq.boot", catCount: "bq.catCount", tab: "bq.tab", view: "bq.view", gschema: "bq.gschema", season: "bq.season", seasonX: "bq.seasonX", hints: "bq.hints", privacy: "bq.private", ocrUsed: "bq.ocrUsed", order: "bq.order", tour: "bq.tour", theme: "bq.theme", recent: "bq.recent", repeats: "bq.repeats", recentSearch: "bq.recentSearch", lists: "bq.lists", listsQ: "bq.listsQ", tutorial: "bq.tutorial" };
  const FRESH_MS = 3 * 60 * 1000; // skip background refresh if data is newer than this
  const TABS = ["dashboard", "log", "planner", "game", "search", "settings", "items"]; // "search"/"settings" are overlays from the top bar; "items" is the Bills & items editor
  const MAIN_TABS = ["dashboard", "log", "planner", "game"]; // only these are remembered across a reload; overlays always leave you on the tab underneath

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

  // Re-trigger a one-shot CSS animation class on an element and clean it up afterwards.
  function fxClass_(el, cls, ms) {
    if (!el || !el.classList) return;
    el.classList.remove(cls);
    void el.offsetWidth; // restart the animation
    el.classList.add(cls);
    const key = "_fx_" + cls;
    clearTimeout(el[key]);
    el[key] = setTimeout(() => el.classList.remove(cls), ms || 450);
  }

  // Small Neon celebration on save: cat tail flick, hop, eye flare and a nearby window lights up.
  let catHappyTimer = 0;
  function catCelebrate_() {
    const hero = document.querySelector(".neon-hero");
    if (!hero || document.documentElement.dataset.theme !== "neon") return;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    hero.classList.remove("cat-happy");
    void hero.offsetWidth; // restart if two saves happen close together
    hero.classList.add("cat-happy");
    clearTimeout(catHappyTimer);
    catHappyTimer = setTimeout(() => hero.classList.remove("cat-happy"), 1250);
  }

  function load(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }
  function save(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* storage full or blocked */ }
  }
  // IndexedDB for receipt photos queued offline (localStorage can't hold image blobs). Keyed by
  // entry id; flushed to Drive (and deleted) once the entry syncs.
  let receiptIdbP_ = null;
  function receiptIdb_() {
    if (receiptIdbP_) return receiptIdbP_;
    receiptIdbP_ = new Promise((resolve, reject) => {
      let req;
      try { req = indexedDB.open("bq.receipts", 1); } catch (e) { reject(e); return; }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("photos")) db.createObjectStore("photos");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return receiptIdbP_;
  }
  function receiptBlobPut_(id, blob) {
    return receiptIdb_().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction("photos", "readwrite");
      tx.objectStore("photos").put(blob, String(id));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    }));
  }
  function receiptBlobGet_(id) {
    return receiptIdb_().then(db => new Promise((resolve, reject) => {
      const req = db.transaction("photos", "readonly").objectStore("photos").get(String(id));
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    }));
  }
  function receiptBlobDelete_(id) {
    return receiptIdb_().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction("photos", "readwrite");
      tx.objectStore("photos").delete(String(id));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    }));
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
  let tab = "dashboard";
  let flushing = false;
  let lastRefresh = Number(load(K.boot, 0)) || 0;
  let installEvent = null;
  let inflight = 0;      // API requests currently running (drives the Syncing pill + load bar)
  let prevTab = "dashboard";   // where the search back arrow returns to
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

  // opts.quiet: background autosave (Planner list saves/pulls) — does not drive the Syncing pill/load bar.
  async function api(action, args, timeoutMs, opts) {
    if (!cfg) throw new ApiError("Not connected", "no_cfg");
    const quiet = !!(opts && opts.quiet);
    if (!quiet) { inflight++; renderPill(); }
    try {
      if (currentMode() === "google") return await googleBackend.call(action, args, timeoutMs);
      return await appsScriptCall(action, args, timeoutMs);
    } finally {
      if (!quiet) { inflight--; renderPill(); }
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
    if (e.code === "not_found") return "Your Badjet spreadsheet was deleted or can't be accessed. Sign out and sign in again to find or create it.";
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

  // Tracks whether the page has scrolled so the Neon Home header can be transparent over the
  // skyline banner at the top and solid again once content starts sliding underneath it.
  function syncHeaderScroll_() {
    const b = document.body;
    if (!b) return;
    b.classList.toggle("scrolled", (window.scrollY || window.pageYOffset || 0) > 6);
  }

  // Banners above main (reauth / update) sit in normal flow and push main down. Publish their
  // combined height so the Neon theme can shrink main's skyline clearance by the same amount.
  function syncTopBanner_() {
    const app = $("app");
    if (!app) return;
    let h = 0;
    ["reauthBar", "updateBar"].forEach(id => {
      const el = $(id);
      if (el && !el.hidden) h += el.getBoundingClientRect().height;
    });
    app.style.setProperty("--top-banner-h", h + "px");
  }

  // Google mode banner: shown when the saved token expired (or is missing after the browser closed).
  // The sign-in popup is only opened from the "Sign in again" button (a real user gesture).
  function showReauth() {
    if (currentMode() !== "google") return;
    const bar = $("reauthBar");
    if (bar) bar.hidden = false;
    syncTopBanner_();
    try { renderHints_(); } catch (e) {}
  }
  function hideReauth() {
    const bar = $("reauthBar");
    if (bar) bar.hidden = true;
    syncTopBanner_();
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
    [K.cfg, K.opts, K.game, K.last, K.catCount, K.gschema, K.hints, K.order, K.recent, K.repeats, K.tutorial].forEach(k => { try { localStorage.removeItem(k); } catch (e) {} });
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

  // ======================= toast / status =======================
  let toastTimer = null;
  function toast(html, o) {
    o = o || {};
    const t = $("toast");
    t.innerHTML = html;
    t.className = "toast show" + (o.big ? " big" : "") + (o.top ? " top" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), o.ms || 4500);
  }
  function applyPrivacy() {
    const label = privacy ? "Show income & cash flow" : "Hide income & cash flow";
    document.querySelectorAll("[data-privacy-toggle]").forEach(b => {
      b.textContent = privacy ? "🙈" : "👁️";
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
    if ($("repeatsModal") && !$("repeatsModal").hidden && typeof renderRepeatsSheet_ === "function") renderRepeatsSheet_();
  }

  // ======================= app theme =======================
  // "neon" (default) drives neon.css via <html data-theme="neon">; its light/dark look follows the device.
  function themePref_() {
    return load(K.theme, "neon") === "classic" ? "classic" : "neon";
  }
  function renderThemeRow_() {
    const row = $("themeRow");
    if (!row) return;
    const cur = themePref_();
    row.querySelectorAll("[data-theme-choice]").forEach(b => {
      const on = b.dataset.themeChoice === cur;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }
  // Light/dark scheme lives in <html data-scheme="light|dark"> so the theme switches live even when the
  // WebView's own prefers-color-scheme query lags behind a system dark-mode toggle. Set before first paint
  // by the inline <head> script; updated here (matchMedia change) and by the Android bridge.
  function setScheme_(dark) {
    const next = dark ? "dark" : "light";
    if (document.documentElement.dataset.scheme !== next) document.documentElement.dataset.scheme = next;
    syncThemeColor_();
  }
  function applyScheme_() {
    setScheme_(!!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches));
  }
  // Keep the phone's status bar strip in step with the theme: Neon uses its own light/dark header colour
  // (seasonal colours only recolor the Classic theme), and updates live when the system switches mode.
  function isDarkScheme_() {
    const attr = document.documentElement.dataset.scheme;
    if (attr === "dark") return true;
    if (attr === "light") return false;
    return !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  }
  function syncThemeColor_() {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) return;
    let color;
    if (themePref_() === "neon") {
      color = isDarkScheme_() ? "#050a18" : "#e9edff";
    } else {
      let seasonMeta = "";
      try {
        if (typeof activeSeason === "function") {
          const s = activeSeason();
          if (s) seasonMeta = (typeof seasonLook === "function" ? seasonLook(s).meta : s.meta) || "";
        }
      } catch (e) { /* ignore */ }
      color = seasonMeta || "#1b4332";
    }
    meta.setAttribute("content", color);
  }
  function applyTheme_() {
    const t = themePref_();
    if (t === "neon") document.documentElement.dataset.theme = "neon";
    else document.documentElement.removeAttribute("data-theme");
    syncThemeColor_();
    renderThemeRow_();
  }
  function setTheme_(t) {
    save(K.theme, t === "classic" ? "classic" : "neon");
    applyTheme_();
  }
