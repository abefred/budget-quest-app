// Budget Quest · © 2026 Abe Luther · MIT License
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

// ---------- XP rules (tweak the numbers here) ----------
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

const LEVEL_TITLES = [
  "Rookie Logger", "Penny Pincher", "Budget Apprentice", "Bill Slayer",
  "Balanced Spender", "Cashflow Ninja", "Zen Master"
];

const BADGES = [
  { id: "first_log",   icon: "🌱", name: "First Log",         desc: "Log your first expense" },
  { id: "streak7",     icon: "🔥", name: "7-Day Streak",      desc: "Log 7 days in a row" },
  { id: "streak30",    icon: "🏆", name: "30-Day Streak",     desc: "Log 30 days in a row" },
  { id: "same_day_10", icon: "⚡", name: "Same-Day Logger",   desc: "Log 10 expenses on the day they happen" },
  { id: "responsible", icon: "🛡️", name: "Responsible Adult", desc: "Log every monthly item in one month" }
];

// Seeded into the Settings tab the first time the script runs.
// Type: Fixed / Variable = monthly bills, Periodic = paid now and then, Everyday = daily spending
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

// Seeded into column G of the Settings tab; edit them there afterwards.
const DEFAULT_METHODS = ["Cash", "Debit Card", "Credit Card", "Online Banking", "E-Wallet", "Other"];

// Transfer = moving your own money (e.g. topping up an e-wallet). Logged for the record, never counted as spending or XP.
const ITEM_TYPES = ["Fixed", "Variable", "Periodic", "Everyday", "Transfer", "Income"];

// ======================= Web app =======================

// ======================= API (the Budget Quest app talks to this) =======================
// Deploy as: Execute as ME, Who has access: ANYONE.
// Anyone can reach the URL, but every request must carry the secret API key stored in
// Script Properties (create it once by running setupApiKey). There is no web page served here.

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return jsonOut_({ ok: true, app: "budget-quest-api", note: "POST JSON {key, action, args} to use this API." });
}

const API_ACTIONS = {
  ping: () => ({ pong: true, time: new Date().toISOString() }),
  bootstrap: () => bootstrap_(),
  getFormOptions: () => getFormOptions(),
  getGameState: () => getGameState(),
  getExpensesInRange: a => getExpensesInRange(a.start, a.end),
  searchExpenses: a => searchExpenses(a.query),
  appendExpenses: a => appendExpenses(a),
  updateExpense: a => updateExpense(a),
  deleteExpense: a => deleteExpense(a),
  deleteExpenseByEntryId: a => deleteExpenseByEntryId(a),
  updateExpenses: a => updateExpenses(a),
  deleteExpenses: a => deleteExpenses(a),
  exportAll: () => exportAll_(),
  getSettings: () => getSettings_(),
  saveSettings: a => saveSettings_(a),
  getLists: () => getLists_(),
  saveList: a => withLock_(() => saveList_(a)),
  deleteList: a => withLock_(() => deleteList_(a))
};

function doPost(e) {
  let req;
  try {
    req = JSON.parse(e && e.postData && e.postData.contents ? e.postData.contents : "{}");
  } catch (err) {
    return jsonOut_({ ok: false, error: "Bad request", code: "bad_request" });
  }

  const props = PropertiesService.getScriptProperties().getProperties(); // one call for key + flags
  const expected = props.API_KEY;
  if (!expected) {
    return jsonOut_({ ok: false, error: "API key not set. Run setupApiKey() in the Apps Script editor first.", code: "no_key" });
  }
  if (!req || !safeEqual_(req.key, expected)) {
    Utilities.sleep(1500); // slows down key guessing
    return jsonOut_({ ok: false, error: "Wrong API key", code: "unauthorized" });
  }

  const fn = Object.prototype.hasOwnProperty.call(API_ACTIONS, req.action) ? API_ACTIONS[req.action] : null;
  if (!fn) return jsonOut_({ ok: false, error: "Unknown action", code: "bad_action" });

  try {
    // One-time sheet upgrade. Once done it sets a flag, so later requests skip it entirely.
    if (props.SCHEMA !== SCHEMA_VERSION) runUpgrades_();
    return jsonOut_({ ok: true, data: fn(req.args || {}) });
  } catch (err) {
    return jsonOut_({ ok: false, error: err && err.message ? err.message : String(err), code: "server" });
  }
}

function safeEqual_(a, b) {
  a = String(a || "");
  b = String(b || "");
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

// One round trip on app start: form options + game state.
function bootstrap_() {
  const st = readSettings_(); // read Settings once, share it
  return { options: formOptionsFrom_(st), game: computeGame_(readLog_(), st, fmt_(new Date(), "yyyy-MM-dd")), serverTime: new Date().toISOString() };
}

// Run ONCE from the editor (select setupApiKey, click Run, then View > Logs).
function setupApiKey() {
  if (PropertiesService.getScriptProperties().getProperty("API_KEY")) {
    Logger.log("An API key already exists. Run rotateApiKey() if you want a new one (the app will need the new key).");
    return;
  }
  rotateApiKey();
}

function rotateApiKey() {
  const key = Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, "");
  PropertiesService.getScriptProperties().setProperty("API_KEY", key);
  Logger.log("API KEY (paste into the app once): " + key);
  Logger.log("API URL: use the Web app URL (ending in /exec) from Deploy > Manage deployments.");
}

// ======================= Helpers =======================

// Looked up once per request (it used to be a sheet call for every single row).
let TZ_CACHE_ = null;
function tz_() {
  if (!TZ_CACHE_) TZ_CACHE_ = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone() || "Asia/Kuala_Lumpur";
  return TZ_CACHE_;
}

function fmt_(d, f) {
  return Utilities.formatDate(d, tz_(), f);
}

function cellDate_(v) {
  return v instanceof Date ? fmt_(v, "yyyy-MM-dd") : String(v || "").slice(0, 10);
}

function round2_(n) {
  return Math.round(n * 100) / 100;
}

// Adds the Payment Methods list, the Type dropdown and the help note.
// Runs once for a new Settings tab, and once to upgrade a Settings tab created by an older version.
function seedExtras_(sh) {
  sh.getRange("A3").setValue(
    "This tab drives the whole app: the form dropdowns, the dashboard and the game all read from it. " +
    "Add a row to add an item (Category groups it in the form). Only entries on/after the start date earn XP. " +
    "Types: Fixed + Variable = monthly checklist items, Periodic = paid now and then, Everyday = daily spending, Transfer = moving your own money (not counted as spending), Income = money you receive (not spending, shown in Cash flow)."
  );
  sh.getRange("G4").setValue("Payment Methods").setFontWeight("bold");
  sh.getRange(5, 7, DEFAULT_METHODS.length, 1).setValues(DEFAULT_METHODS.map(m => [m]));
  sh.setColumnWidth(7, 200);
  const rule = SpreadsheetApp.newDataValidation()
    .requireValueInList(ITEM_TYPES, true)
    .setAllowInvalid(false)
    .build();
  sh.getRange("A5:A200").setDataValidation(rule);
}

function ensureSettings_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SETTINGS_SHEET);
  if (sh) {
    return sh; // (an older Settings tab is upgraded inside readSettings_, using the data it already read)
  }

  sh = ss.insertSheet(SETTINGS_SHEET);
  sh.getRange("A1:B1").setValues([["Monthly Net Income (RM)", 0]]);
  sh.getRange("A2:B2").setValues([["Game Start Date", new Date()]]);
  sh.getRange("B2").setNumberFormat("yyyy-mm-dd");
  sh.getRange(4, 1, 1, 5)
    .setValues([["Type", "Category", "Expense Item", "Budget (RM / month)", "Due Day (1-31, blank = any day)"]])
    .setFontWeight("bold");
  sh.getRange(5, 1, SEED_ITEMS.length, 5).setValues(SEED_ITEMS);
  sh.setFrozenRows(4);
  sh.setColumnWidth(1, 90);
  sh.setColumnWidth(2, 130);
  sh.setColumnWidth(3, 280);
  sh.setColumnWidth(4, 150);
  sh.setColumnWidth(5, 220);
  seedExtras_(sh);
  return sh;
}

// One-time upgrade from the old layout (D = Payee / Merchant, G = Remark) to the new one
// (D = Description). Swaps columns D and G for all existing rows, so old Remarks become the
// new Description and old Payee values are kept in column G ("Old Payee").
// Runs automatically on the first API call after deploying the new script.
// You can also run migrateDescription() once from the Apps Script editor.
function migrateDescription() {
  const msg = migrateDescription_();
  Logger.log(msg);
  return msg;
}

const SCHEMA_VERSION = "v4"; // bump when a new one-time sheet upgrade is added

// Runs once per deployment (then the SCHEMA flag skips it): every one-time sheet upgrade lives here.
function runUpgrades_() {
  migrateDescription_();
  ensureReceiptColumn_();
  upgradeSettingsTransfer_();
  upgradeSettingsIncome_();
  PropertiesService.getScriptProperties().setProperty("SCHEMA", SCHEMA_VERSION);
}

// Schema v4: makes sure Expense Log has the Receipt File ID header in column J.
function ensureReceiptColumn_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
  if (!sheet || sheet.getLastRow() < 1) return;
  if (sheet.getMaxColumns() < 10) sheet.insertColumnsAfter(sheet.getMaxColumns(), 10 - sheet.getMaxColumns());
  if (!String(sheet.getRange(1, 10).getValue() || "").trim()) sheet.getRange(1, 10).setValue("Receipt File ID");
}

// Lets the Type dropdown accept "Transfer" and adds a starter Transfer item if you have none.
function upgradeSettingsTransfer_() {
  const sh = ensureSettings_();
  sh.getRange("A5:A200").setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(ITEM_TYPES, true).setAllowInvalid(false).build()
  );
  const last = Math.max(sh.getLastRow(), 5);
  const vals = sh.getRange(5, 1, last - 4, 3).getValues();
  let lastItemRow = 4, hasTransfer = false;
  vals.forEach((r, i) => {
    if (r[2]) lastItemRow = 5 + i;
    if (String(r[0]).trim() === "Transfer") hasTransfer = true;
  });
  if (!hasTransfer) {
    sh.getRange(lastItemRow + 1, 1, 1, 5).setValues([["Transfer", "Transfers", "Top-up / Move Money", 0, ""]]);
  }
}

// Adds starter Income items (Salary, Other Income) if the Settings tab has no Income-type item yet.
function upgradeSettingsIncome_() {
  const sh = ensureSettings_();
  sh.getRange("A5:A200").setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(ITEM_TYPES, true).setAllowInvalid(false).build()
  );
  const last = Math.max(sh.getLastRow(), 5);
  const vals = sh.getRange(5, 1, last - 4, 3).getValues();
  let lastItemRow = 4, hasIncome = false;
  vals.forEach((r, i) => {
    if (r[2]) lastItemRow = 5 + i;
    if (String(r[0]).trim() === "Income") hasIncome = true;
  });
  if (!hasIncome) {
    sh.getRange(lastItemRow + 1, 1, 2, 5).setValues([["Income", "Income", "Salary", 0, ""], ["Income", "Income", "Other Income", 0, ""]]);
  }
}

function migrateDescription_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAME);
  // Nothing to migrate yet: a brand-new log is created with the new headers, so mark it done.
  if (!sheet || sheet.getLastRow() < 1) return "Expense Log not found or empty; nothing to migrate.";
  if (sheet.getMaxColumns() < 9) sheet.insertColumnsAfter(sheet.getMaxColumns(), 9 - sheet.getMaxColumns());
  const dHead = String(sheet.getRange(1, 4).getValue()).trim();
  if (dHead === "Description") return "Already migrated.";

  const last = sheet.getLastRow();
  if (last >= 2) {
    const n = last - 1;
    const dVals = sheet.getRange(2, 4, n, 1).getValues();
    const gVals = sheet.getRange(2, 7, n, 1).getValues();
    sheet.getRange(2, 4, n, 1).setValues(gVals); // old Remark -> Description
    sheet.getRange(2, 7, n, 1).setValues(dVals); // old Payee  -> kept in G
  }
  sheet.getRange(1, 4).setValue("Description");
  sheet.getRange(1, 7).setValue("Old Payee");
  return "Migrated " + Math.max(0, last - 1) + " row(s): Remarks moved to Description, old Payees kept in column G.";
}

// Everything on the Settings tab in ONE sheet read: income, start date, items, payment methods.
function readSettings_() {
  const sh = ensureSettings_();
  const last = Math.max(sh.getLastRow(), 5);
  let vals = sh.getRange(1, 1, last, 7).getValues(); // rows 1..last, columns A..G
  if (!vals[3][6]) { // older Settings tab without the Payment Methods column: upgrade once
    seedExtras_(sh);
    vals = sh.getRange(1, 1, Math.max(sh.getLastRow(), 5), 7).getValues();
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

function formOptionsFrom_(st) {
  const order = [];
  const byCat = {};
  st.items.forEach(i => {
    if (!i.category) return;
    if (!byCat[i.category]) { byCat[i.category] = []; order.push(i.category); }
    if (byCat[i.category].indexOf(i.item) === -1) byCat[i.category].push(i.item);
  });
  // item -> Type (Fixed / Variable / Periodic / Everyday / Transfer). The app uses it to separate
  // everyday spending from bills on the Dashboard.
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

// Called by the logging form: categories, their items, and payment methods, all from Settings.
function getFormOptions() {
  return formOptionsFrom_(readSettings_());
}

// ======================= Settings editor (Bills & items) =======================

const SETTINGS_STALE_MSG = "Settings were changed on another device. Reload them and try again.";

// Counts logged entries per Expense Item name, so the app can warn before renaming or deleting one.
function itemUsage_(rows) {
  const usage = {};
  rows.forEach(r => {
    const name = String(r.item || "").trim();
    if (name) usage[name] = (usage[name] || 0) + 1;
  });
  return usage;
}

// Canonical text for a Settings value, used to detect a change made on another device.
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

// Validates and tidies what the app's Bills & items editor sends. Throws an Error with a
// user-facing message when something is wrong. Mirrored in app.js (Google mode).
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

// Settings + how many logged entries use each item name (for the editor's warnings).
function getSettings_() {
  return { settings: readSettings_(), usage: itemUsage_(readLog_()) };
}

// Saves the Bills & items editor: income, game start date, every item and the payment methods.
// Read-before-write: the current Settings are re-read under the lock and compared with what the
// app opened; if another device changed them first, nothing is written and STALE_MSG is returned.
function saveSettings_(a) {
  let next;
  try {
    next = normalizeSettings_(a && a.settings);
  } catch (err) {
    return { ok: false, message: err && err.message ? err.message : String(err) };
  }
  return withLock_(() => {
    const sh = ensureSettings_();
    const cur = readSettings_();
    if (settingsKey_(cur) !== settingsKey_(a && a.expected)) {
      return { ok: false, stale: true, message: SETTINGS_STALE_MSG };
    }
    // B1 income, B2 start date, and the item/payment block A5:G.. (row 3 help note and row 4
    // headers stay put). The block is written in full so rows that no longer exist are cleared.
    const last = sh.getLastRow();
    const oldBlock = Math.max(last - 4, cur.items.length, cur.methods.length, 1);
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
    sh.getRange("B1").setValue(next.income);
    const b2 = sh.getRange("B2");
    b2.setValue(next.startStr);
    b2.setNumberFormat("yyyy-mm-dd");
    sh.getRange(5, 1, blockRows, 7).setValues(grid);
    const st = readSettings_();
    return {
      ok: true,
      settings: st,
      options: formOptionsFrom_(st),
      game: computeGame_(readLog_(), st, fmt_(new Date(), "yyyy-MM-dd"))
    };
  });
}

// Turns raw sheet rows (columns A..H or more) into the compact rows the game engine uses.
function logRowsFrom_(data) {
  const rows = [];
  data.forEach(r => {
    const date = cellDate_(r[0]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    rows.push({
      date: date,
      item: String(r[2] || "").trim(),
      amount: Number(r[5]) || 0,
      loggedDate: r[7] instanceof Date ? fmt_(r[7], "yyyy-MM-dd") : "",
      description: String(r[3] || "").trim(),
      category: String(r[1] || "Uncategorized").trim() || "Uncategorized",
      receipt: String(r[9] || "").trim()
    });
  });
  return rows;
}

function readLog_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
  if (!sh || sh.getLastRow() < 2) return [];
  const cols = Math.min(10, sh.getMaxColumns());
  return logRowsFrom_(sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues());
}

// Read-only export for the app's "Copy my Apps Script Sheet to Google Drive" button. It returns the
// Settings values and every Expense Log row (with Entry ID and Logged At) so the browser can copy
// them into a spreadsheet in the user's Drive (Google mode). It never writes to this Sheet.
function exportAll_() {
  const st = readSettings_();
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
  const rows = [];
  if (sh && sh.getLastRow() >= 2) {
    const data = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getMaxColumns()).getValues();
    data.forEach((r, i) => {
      const date = cellDate_(r[0]);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
      rows.push({
        row: i + 2,
        date: date,
        category: String(r[1] || "").trim(),
        expenseItem: String(r[2] || "").trim(),
        description: String(r[3] || "").trim(),
        method: String(r[4] || "").trim(),
        amount: round2_(Number(r[5]) || 0),
        oldPayee: String(r[6] || "").trim(),
        loggedAt: r[7] instanceof Date ? fmt_(r[7], "yyyy-MM-dd HH:mm:ss") : "",
        id: String(r[8] != null ? r[8] : "").trim(),
        receiptFileId: String(r[9] || "").trim()
      });
    });
  }
  return { settings: st, rows: rows, headers: LOG_HEADERS, exportedAt: new Date().toISOString() };
}

// ======================= Game engine (pure functions) =======================

function xpForLevel_(n) {
  return 100 * n * (n - 1); // XP needed to reach level n: L2=200, L3=600, L4=1200 ...
}

function levelFor_(xp) {
  let n = 1;
  while (xp >= xpForLevel_(n + 1)) n++;
  return n;
}

function dayNum_(s) {
  return Math.floor(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 86400000);
}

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

// Deterministic hints computed with the game state (same rules as app.js computeHints_).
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

function computeGame_(allRows, st, todayStr) {
  const itemMap = {};
  st.items.forEach(i => { itemMap[i.item] = i; });
  const isTransfer = r => !!(itemMap[r.item] && (itemMap[r.item].type === "Transfer" || itemMap[r.item].type === "Income"));
  // ignore future-dated entries, transfers and income (neither is spending, no XP)
  const rows = allRows.filter(r => r.date <= todayStr && !isTransfer(r));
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

function buildState_() {
  return computeGame_(readLog_(), readSettings_(), fmt_(new Date(), "yyyy-MM-dd"));
}

// Called by the dashboard
function getGameState() {
  return buildState_();
}

// ======================= Dashboard data =======================

function loggedAtWall_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? "" : fmt_(v, "yyyy-MM-dd HH:mm:ss");
  if (typeof v === "string") {
    const s = v.trim();
    if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(s) && !/(Z|[+-]\d{2}:?\d{2})$/i.test(s)) return s.replace("T", " ").slice(0, 19);
    const d = new Date(s);
    if (!isNaN(d.getTime())) return fmt_(d, "yyyy-MM-dd HH:mm:ss");
  }
  return "";
}

function getExpensesInRange(startDateStr, endDateStr) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet || sheet.getLastRow() < 2) {
    return { ok: true, rows: [] };
  }

  const cols = Math.min(10, sheet.getMaxColumns());
  const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, cols).getValues(); // A..J (H = Logged At, I = Entry ID)

  const rows = [];
  for (let i = 0; i < data.length; i++) {
    const rawDate = data[i][0];
    if (!rawDate) continue;

    const dateStr = cellDate_(rawDate);

    if (dateStr >= startDateStr && dateStr <= endDateStr) {
      rows.push({
        row: i + 2,
        date: dateStr,
        id: String(data[i][8] != null ? data[i][8] : "").trim(),
        category: String(data[i][1] || "Uncategorized"),
        expenseItem: String(data[i][2] || ""),
        description: String(data[i][3] || ""),
        method: String(data[i][4] || ""),
        amount: Number(data[i][5]) || 0,
        loggedAt: loggedAtWall_(data[i][7])
      });
    }
  }

  return { ok: true, rows };
}

// ======================= Search =======================

const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const SEARCH_LIMIT = 100;

// Pure: filters normalized rows by a query. Every word must match somewhere in the row (AND).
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

// Called by the dashboard search box. Searches the entire Expense Log.
function searchExpenses(query) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
  if (!sheet || sheet.getLastRow() < 2) return searchRows_([], query);

  const cols = Math.min(10, sheet.getMaxColumns());
  const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, cols).getValues();
  const rows = [];
  data.forEach((r, i) => {
    const date = cellDate_(r[0]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    rows.push({
      row: i + 2,
      date: date,
      id: String(r[8] != null ? r[8] : "").trim(),
      category: String(r[1] || ""),
      expenseItem: String(r[2] || ""),
      description: String(r[3] || ""),
      method: String(r[4] || ""),
      amount: Number(r[5]) || 0
    });
  });
  return searchRows_(rows, query);
}

// ======================= Saving =======================

// One writer at a time, so a save can't collide with an edit or delete.
function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function appendExpenses(payload) {
  return withLock_(() => appendExpensesImpl_(payload));
}

// Confirms the sheet row is still the entry the page opened (rows shift if others are deleted).
function rowMatches_(sheet, row, original) {
  if (!row || row < 2 || row > sheet.getLastRow() || !original) return false;
  const cur = sheet.getRange(row, 1, 1, 6).getValues()[0];
  return cellDate_(cur[0]) === String(original.date) &&
    String(cur[2]).trim() === String(original.expenseItem).trim() &&
    round2_(Number(cur[5]) || 0) === round2_(Number(original.amount) || 0);
}

const STALE_MSG = "This entry changed or moved in the Sheet. Refresh the page and try again.";

function updateExpense(payload) {
  return withLock_(() => {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
    if (!sheet) return { ok: false, message: "Expense Log not found." };

    const u = payload && payload.updated;
    const amount = u ? parseFloat(u.amount) : NaN;
    if (!u || !/^\d{4}-\d{2}-\d{2}$/.test(String(u.date || "")) || !u.category || !u.expenseItem || !(amount > 0)) {
      return { ok: false, message: "Please fill in the date, category, item and a positive amount." };
    }
    if (!rowMatches_(sheet, payload.row, payload.original)) return { ok: false, message: STALE_MSG };

    // Columns A-F only; column G ("Old Payee") keeps any archived legacy payee untouched.
    sheet.getRange(payload.row, 1, 1, 6).setValues([[
      u.date,
      String(u.category).trim(),
      String(u.expenseItem).trim(),
      String(u.description != null ? u.description : (u.remark || "")).trim(),
      String(u.method || "").trim(),
      Number(amount.toFixed(2))
    ]]);
    if (u.receipt !== undefined) {
      if (sheet.getMaxColumns() < 10) sheet.insertColumnsAfter(sheet.getMaxColumns(), 10 - sheet.getMaxColumns());
      sheet.getRange(payload.row, 10).setValue(String(u.receipt || "").trim());
    }
    return { ok: true, message: "Entry updated." };
  });
}

function deleteExpense(payload) {
  return withLock_(() => {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
    if (!sheet) return { ok: false, message: "Expense Log not found." };
    if (!rowMatches_(sheet, payload && payload.row, payload && payload.original)) {
      return { ok: false, message: STALE_MSG };
    }
    sheet.deleteRow(payload.row);
    return { ok: true, message: "Entry deleted." };
  });
}

// Deletes the entry whose Entry ID (column I) matches. The Planner stores only the Entry ID on a
// logged item (not the sheet row), so removing a logged item together with its expense looks it up here.
// Idempotent: an entry that's already gone returns ok with deleted:false.
function deleteExpenseByEntryId(payload) {
  return withLock_(() => {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
    if (!sheet) return { ok: false, message: "Expense Log not found." };
    const entryId = String((payload && payload.entryId) || "").trim();
    if (!entryId) return { ok: false, message: "Missing entry ID." };
    const last = sheet.getLastRow();
    if (last < 2 || sheet.getMaxColumns() < 9) return { ok: true, deleted: false, message: "Entry was already gone." };
    const ids = sheet.getRange(2, 9, last - 1, 1).getValues();
    let row = 0;
    for (let i = 0; i < ids.length; i++) {
      if (String(ids[i][0] == null ? "" : ids[i][0]).trim() === entryId) { row = i + 2; break; }
    }
    if (!row) return { ok: true, deleted: false, message: "Entry was already gone." };
    sheet.deleteRow(row);
    return { ok: true, deleted: true, message: "Entry deleted." };
  });
}

// Bulk edit: many existing entries in one request. Each item carries its own `original`
// signature (rowMatches_) so a row another device changed/moved is refused individually and
// the app can roll back only that one. Updates never shift rows, so they apply in any order;
// deletes run bottom-up so earlier row numbers don't shift the ones still to be removed.
function updateExpenses(payload) {
  return withLock_(() => updateExpensesImpl_(payload));
}

function updateExpensesImpl_(payload) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
  if (!sheet) return { ok: false, message: "Expense Log not found." };

  const items = payload && Array.isArray(payload.items) ? payload.items : [];
  if (!items.length) return { ok: true, results: [], count: 0 };
  if (items.length > 100) return { ok: false, message: "Too many entries in one edit.", results: [], count: 0 };

  const results = [];
  const writes = [];
  items.forEach(it => {
    const u = it && it.updated;
    const amount = u ? parseFloat(u.amount) : NaN;
    if (!u || !/^\d{4}-\d{2}-\d{2}$/.test(String(u.date || "")) || !u.category || !u.expenseItem || !(amount > 0)) {
      results.push({ row: it && it.row, ok: false, message: "Please fill in the date, category, item and a positive amount." });
      return;
    }
    if (!rowMatches_(sheet, it.row, it.original)) {
      results.push({ row: it && it.row, ok: false, message: STALE_MSG });
      return;
    }
    // Columns A-F only; column G ("Old Payee") keeps any archived legacy payee untouched.
    // Receipts (column J) are intentionally left alone — bulk actions never change them.
    writes.push({ row: it.row, vals: [
      u.date,
      String(u.category).trim(),
      String(u.expenseItem).trim(),
      String(u.description != null ? u.description : (u.remark || "")).trim(),
      String(u.method || "").trim(),
      Number(amount.toFixed(2))
    ] });
    results.push({ row: it.row, ok: true, message: "Entry updated." });
  });
  writes.forEach(w => sheet.getRange(w.row, 1, 1, 6).setValues([w.vals]));
  return { ok: true, results: results, count: writes.length };
}

function deleteExpenses(payload) {
  return withLock_(() => deleteExpensesImpl_(payload));
}

function deleteExpensesImpl_(payload) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
  if (!sheet) return { ok: false, message: "Expense Log not found." };

  const items = payload && Array.isArray(payload.items) ? payload.items : [];
  if (!items.length) return { ok: true, results: [], count: 0 };
  if (items.length > 100) return { ok: false, message: "Too many entries in one delete.", results: [], count: 0 };

  // Validate every row against its current contents first (so a stale row is refused before
  // anything is deleted), then remove bottom-up so earlier row numbers don't shift the rest.
  const results = [];
  const toDelete = [];
  items.forEach(it => {
    if (!rowMatches_(sheet, it && it.row, it && it.original)) {
      results.push({ row: it && it.row, ok: false, message: STALE_MSG });
      return;
    }
    toDelete.push(it.row);
    results.push({ row: it.row, ok: true, message: "Entry deleted." });
  });
  toDelete.sort((a, b) => b - a).forEach(r => sheet.deleteRow(r));
  return { ok: true, results: results, count: toDelete.length };
}

function validEntry_(r) {
  return !!(r && /^\d{4}-\d{2}-\d{2}$/.test(String(r.date || "")) && String(r.category || "").trim() &&
    String(r.expenseItem || "").trim() && parseFloat(r.amount) > 0);
}

// The phone stamps when you pressed Save (so offline entries keep their same-day bonus).
// Reject nonsense: in the future, or more than 45 days old.
function parseLoggedAt_(v, now) {
  const d = v ? new Date(v) : null;
  if (!d || isNaN(d.getTime())) return now;
  if (d.getTime() > now.getTime() + 5 * 60 * 1000) return now;
  if (d.getTime() < now.getTime() - 45 * 24 * 3600 * 1000) return now;
  return d;
}

function appendExpensesImpl_(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);

  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.appendRow(LOG_HEADERS);
  }
  if (sheet.getMaxColumns() < 10) {
    sheet.insertColumnsAfter(sheet.getMaxColumns(), 10 - sheet.getMaxColumns());
  }

  const rows = payload && Array.isArray(payload.rows) ? payload.rows : [];
  if (rows.length === 0) return { ok: false, message: "Nothing to save.", accepted: [], rejected: [], count: 0 };
  if (rows.length > 200) return { ok: false, message: "Too many rows in one request.", accepted: [], rejected: [], count: 0 };

  // ONE read of the whole log (A..J, header included). Used for duplicate checks AND the game maths.
  const last = sheet.getLastRow();
  const all = sheet.getRange(1, 1, Math.max(last, 1), 10).getValues();
  const header = all[0];
  if (String(header[0]).trim() === "Date") {
    if (!header[7]) sheet.getRange(1, 8).setValue("Logged At");
    if (!header[8]) sheet.getRange(1, 9).setValue("Entry ID");
    if (!header[9]) sheet.getRange(1, 10).setValue("Receipt File ID");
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

  // Write first so the save never depends on the game maths. Rows go right after the last used
  // row; when the log only had a header (or was empty) that is row 2 / row 1.
  const startRow = last + 1;
  sheet.getRange(startRow, 1, toWrite.length, 10).setValues(toWrite);

  const result = {
    ok: rejected.length === 0,
    count: toWrite.length,
    accepted: accepted,
    rejected: rejected,
    message: `Saved ${toWrite.length} item(s) to "${SHEET_NAME}".`
  };

  // Game state before/after, computed in memory from data we already hold (no extra sheet reads
  // except Settings, once). Never let game logic fail a save.
  try {
    const st = readSettings_();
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

// ======================= Planner: Lists & List Items =======================
// Two flat tabs (Lists = one row per list/template, List Items = one row per item) so the
// spreadsheet stays readable and editable by hand. The app caches them locally and syncs whole
// lists through getLists / saveList / deleteList.
function ensurePlannerTabs_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let ls = ss.getSheetByName(LISTS_SHEET);
  if (!ls) {
    ls = ss.insertSheet(LISTS_SHEET);
    ls.getRange(1, 1, 1, LIST_HEADERS.length).setValues([LIST_HEADERS]).setFontWeight("bold");
    ls.setFrozenRows(1);
  } else ensurePlannerCols_(ls, LIST_HEADERS);
  let is = ss.getSheetByName(LIST_ITEMS_SHEET);
  if (!is) {
    is = ss.insertSheet(LIST_ITEMS_SHEET);
    is.getRange(1, 1, 1, LIST_ITEM_HEADERS.length).setValues([LIST_ITEM_HEADERS]).setFontWeight("bold");
    is.setFrozenRows(1);
  } else ensurePlannerCols_(is, LIST_ITEM_HEADERS);
  return { ls: ls, is: is };
}
// Older Planner tabs predate appended columns (Color / Priority): widen the grid and label any
// blank header cells so reads/writes of the full header width keep working.
function ensurePlannerCols_(sh, headers) {
  const have = sh.getMaxColumns();
  if (have < headers.length) sh.insertColumnsAfter(have, headers.length - have);
  const cur = sh.getRange(1, 1, 1, headers.length).getValues()[0];
  let changed = false;
  for (let i = 0; i < headers.length; i++) {
    if (!String(cur[i] == null ? "" : cur[i]).trim()) { cur[i] = headers[i]; changed = true; }
  }
  if (changed) sh.getRange(1, 1, 1, headers.length).setValues([cur]).setFontWeight("bold");
}
function plannerBool_(v) {
  return v === true || /^(y|yes|true|1)$/i.test(String(v == null ? "" : v).trim());
}
function plannerDate_(v) {
  if (v == null || v === "") return "";
  if (v instanceof Date) return Utilities.formatDate(v, SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone() || "Asia/Kuala_Lumpur", "yyyy-MM-dd");
  return String(v).slice(0, 10);
}
function readPlannerRows_() {
  const tabs = ensurePlannerTabs_();
  const lv = tabs.ls.getLastRow() > 1 ? tabs.ls.getRange(2, 1, tabs.ls.getLastRow() - 1, LIST_HEADERS.length).getValues() : [];
  const iv = tabs.is.getLastRow() > 1 ? tabs.is.getRange(2, 1, tabs.is.getLastRow() - 1, LIST_ITEM_HEADERS.length).getValues() : [];
  const lists = [];
  const byId = {};
  lv.forEach(r => {
    const id = String(r[0] || "").trim();
    if (!id) return;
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
  });
  iv.forEach(r => {
    const listId = String(r[0] || "").trim();
    const id = String(r[1] || "").trim();
    if (!listId || !id || !byId[listId]) return;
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
  });
  lists.forEach(l => l.items.sort((a, b) => a.pos - b.pos || a.id.localeCompare(b.id)));
  return { lists: lists, items: iv };
}
function writePlannerTabs_(listsJson) {
  // listsJson: [{ ...list fields, items:[...] }] -> rewrite both tabs from scratch (small data).
  const tabs = ensurePlannerTabs_();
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
  const writeTab_ = function (sh, headers, rows) {
    sh.clearContents();
    const width = headers.length;
    const height = Math.max(rows.length + 1, 1);
    if (sh.getMaxRows() < height) sh.insertRowsAfter(sh.getMaxRows(), height - sh.getMaxRows());
    if (sh.getMaxColumns() < width) sh.insertColumnsAfter(sh.getMaxColumns(), width - sh.getMaxColumns());
    sh.getRange(1, 1, 1, width).setValues([headers]).setFontWeight("bold");
    if (rows.length) sh.getRange(2, 1, rows.length, width).setValues(rows);
  };
  writeTab_(tabs.ls, LIST_HEADERS, lRows);
  writeTab_(tabs.is, LIST_ITEM_HEADERS, iRows);
}
function getLists_() {
  return { ok: true, lists: readPlannerRows_().lists };
}
function saveList_(a) {
  const incoming = a && a.list;
  if (!incoming || !incoming.id) return { ok: false, message: "Missing list." };
  if (!String(incoming.title || "").trim()) return { ok: false, message: "Give the list a title." };
  const all = readPlannerRows_().lists;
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
  writePlannerTabs_(all);
  return { ok: true, list: saved };
}
function deleteList_(a) {
  const id = a && a.listId;
  if (!id) return { ok: false, message: "Missing list." };
  const all = readPlannerRows_().lists.filter(l => l.id !== id);
  writePlannerTabs_(all);
  return { ok: true };
}
