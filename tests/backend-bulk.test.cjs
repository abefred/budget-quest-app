"use strict";
// Bulk edit backend contract — node tests/backend-bulk.test.cjs
// Loads the real Code.gs in a sandbox with a fake in-memory sheet + lock, then exercises
// updateExpenses / deleteExpenses to verify per-row partial success (stale rows refused
// individually), bottom-up deletes that don't shift the wrong rows, and that column G
// ("Old Payee") is preserved by bulk updates.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const src = fs.readFileSync(path.join(__dirname, "..", "Code.gs"), "utf8");

const HEADER = ["Date", "Category", "Expense Item", "Description", "Payment Method", "Amount (RM)", "Old Payee", "Logged At", "Entry ID", "Receipt File ID"];

// In-memory sheet that mirrors Apps Script row semantics: data[0] is the header, so a sheet row
// number maps to data[row - 1], and getLastRow() is header + N data rows.
function makeSheet(rows) {
  const data = [HEADER].concat(rows.map(r => r.slice()));
  return {
    data,
    getLastRow() { return this.data.length; },
    getMaxColumns() { return 10; },
    getRange(r, c, nr, nc) {
      const self = this;
      return {
        getValues() {
          return self.data.slice(r - 1, r - 1 + nr).map(row => row.slice(c - 1, c - 1 + nc));
        },
        setValues(vals) {
          vals.forEach((v, i) => { for (let j = 0; j < v.length; j++) self.data[r - 1 + i][c - 1 + j] = v[j]; });
        },
        setValue(v) { self.data[r - 1][c - 1] = v; }
      };
    },
    deleteRow(r) { this.data.splice(r - 1, 1); }
  };
}

function boot(rows) {
  const sheet = makeSheet(rows);
  const sandbox = {
    console,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getSheetByName: name => (name === "Expense Log" ? sheet : null),
        insertSheet: () => { throw new Error("unused"); }
      })
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperties: () => ({}) }) },
    Utilities: { sleep() {} },
    ContentService: { createTextOutput: () => ({ setMimeType() { return this; } }) }
  };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  // Build the `items` array inside the VM realm so Code.gs's Array.isArray sees it as an array.
  vm.runInContext("globalThis.__items = function(){ return Array.prototype.slice.call(arguments); };", sandbox);
  return {
    sheet,
    dataRows: () => sheet.data.slice(1), // entries only, header stripped
    updateExpenses: sandbox.updateExpenses,
    deleteExpenses: sandbox.deleteExpenses,
    deleteExpenseByEntryId: sandbox.deleteExpenseByEntryId,
    getExpensesInRange: sandbox.getExpensesInRange,
    items: sandbox.__items
  };
}

const entry = (date, category, item, amount, oldPayee, id) =>
  [date, category, item, "desc", "Cash", amount, oldPayee, "", id || "id", ""];

let failed = 0;
function check(label, fn) {
  try {
    fn();
    console.log("  ✓ " + label);
  } catch (e) {
    failed++;
    console.error("  ✗ " + label + "\n    " + (e && e.message ? e.message : e));
  }
}

check("updateExpenses applies every valid row and preserves column G (Old Payee)", () => {
  const ctx = boot([
    entry("2026-12-01", "Food & Dining", "Groceries", 10, "OLD-PAYEE"),
    entry("2026-12-02", "Transport", "Fuel, Tolls & Parking", 20, "")
  ]);
  const res = ctx.updateExpenses({
    items: ctx.items(
      { row: 2, original: { date: "2026-12-01", expenseItem: "Groceries", amount: 10 },
        updated: { date: "2026-12-01", category: "Shopping", expenseItem: "Shopping & Personal Care", description: "new", method: "Card", amount: "10.00" } },
      { row: 3, original: { date: "2026-12-02", expenseItem: "Fuel, Tolls & Parking", amount: 20 },
        updated: { date: "2026-12-02", category: "Transport", expenseItem: "Fuel, Tolls & Parking", description: "", method: "E-Wallet", amount: "20.00" } }
    )
  });
  assert.equal(res.ok, true);
  assert.equal(res.count, 2);
  assert.ok(res.results.every(r => r.ok));
  const rows = ctx.dataRows();
  assert.equal(rows[0][1], "Shopping");
  assert.equal(rows[0][2], "Shopping & Personal Care");
  assert.equal(rows[0][3], "new");
  assert.equal(rows[0][4], "Card");
  assert.equal(rows[0][6], "OLD-PAYEE"); // column G untouched
  assert.equal(rows[1][4], "E-Wallet");
});

check("updateExpenses refuses a stale row individually (partial success)", () => {
  const ctx = boot([
    entry("2026-12-01", "Food & Dining", "Groceries", 10, ""),
    entry("2026-12-02", "Transport", "Fuel, Tolls & Parking", 20, "")
  ]);
  const res = ctx.updateExpenses({
    items: ctx.items(
      { row: 2, original: { date: "2026-12-01", expenseItem: "Groceries", amount: 10 },
        updated: { date: "2026-12-01", category: "Shopping", expenseItem: "Shopping & Personal Care", description: "", method: "Cash", amount: "10.00" } },
      // stale: amount no longer matches what the sheet holds
      { row: 3, original: { date: "2026-12-02", expenseItem: "Fuel, Tolls & Parking", amount: 999 },
        updated: { date: "2026-12-02", category: "Transport", expenseItem: "Fuel, Tolls & Parking", description: "", method: "Cash", amount: "20.00" } }
    )
  });
  assert.equal(res.ok, true);
  assert.equal(res.count, 1);
  assert.equal(res.results.find(r => r.row === 2).ok, true);
  assert.equal(res.results.find(r => r.row === 3).ok, false);
  const rows = ctx.dataRows();
  assert.equal(rows[0][1], "Shopping");   // valid row applied
  assert.equal(rows[1][1], "Transport");  // stale row left unchanged
  assert.equal(rows[1][2], "Fuel, Tolls & Parking");
});

check("deleteExpenses removes the right rows bottom-up regardless of input order", () => {
  const ctx = boot([
    entry("2026-12-01", "Food & Dining", "Item-A", 1, ""),
    entry("2026-12-02", "Food & Dining", "Item-B", 2, ""),
    entry("2026-12-03", "Food & Dining", "Item-C", 3, ""),
    entry("2026-12-04", "Food & Dining", "Item-D", 4, "")
  ]);
  const res = ctx.deleteExpenses({
    items: ctx.items(
      { row: 4, original: { date: "2026-12-03", expenseItem: "Item-C", amount: 3 } },
      { row: 2, original: { date: "2026-12-01", expenseItem: "Item-A", amount: 1 } }
    )
  });
  assert.equal(res.ok, true);
  assert.equal(res.count, 2);
  assert.ok(res.results.every(r => r.ok));
  assert.deepEqual(ctx.dataRows().map(r => r[2]), ["Item-B", "Item-D"]); // C and A gone, B and D survive in order
});

check("deleteExpenses validates all rows first: a stale row is skipped, valid rows still delete", () => {
  const ctx = boot([
    entry("2026-12-01", "Food & Dining", "Item-A", 1, ""),
    entry("2026-12-02", "Food & Dining", "Item-B", 2, ""),
    entry("2026-12-03", "Food & Dining", "Item-C", 3, "")
  ]);
  const res = ctx.deleteExpenses({
    items: ctx.items(
      { row: 3, original: { date: "2026-12-02", expenseItem: "Item-B", amount: 999 } }, // stale
      { row: 2, original: { date: "2026-12-01", expenseItem: "Item-A", amount: 1 } }
    )
  });
  assert.equal(res.ok, true);
  assert.equal(res.count, 1);
  assert.equal(res.results.find(r => r.row === 3).ok, false);
  assert.equal(res.results.find(r => r.row === 2).ok, true);
  assert.deepEqual(ctx.dataRows().map(r => r[2]), ["Item-B", "Item-C"]); // only A removed
});

check("deleteExpenseByEntryId deletes only the row whose Entry ID matches", () => {
  const ctx = boot([
    entry("2026-12-01", "Food & Dining", "Item-A", 1, "", "entry-a"),
    entry("2026-12-02", "Food & Dining", "Item-B", 2, "", "entry-b"),
    entry("2026-12-03", "Food & Dining", "Item-C", 3, "", "entry-c")
  ]);
  const res = ctx.deleteExpenseByEntryId({ entryId: "entry-b" });
  assert.equal(res.ok, true);
  assert.equal(res.deleted, true);
  assert.deepEqual(ctx.dataRows().map(r => r[2]), ["Item-A", "Item-C"]);
  assert.deepEqual(ctx.dataRows().map(r => r[8]), ["entry-a", "entry-c"]);
});

check("deleteExpenseByEntryId is idempotent when the entry is already gone", () => {
  const ctx = boot([
    entry("2026-12-01", "Food & Dining", "Item-A", 1, "", "entry-a")
  ]);
  const res = ctx.deleteExpenseByEntryId({ entryId: "entry-missing" });
  assert.equal(res.ok, true);
  assert.equal(res.deleted, false);
  assert.equal(ctx.dataRows().length, 1);
  const empty = ctx.deleteExpenseByEntryId({});
  assert.equal(empty.ok, false);
});

check("getExpensesInRange includes the Entry ID (column I)", () => {
  const ctx = boot([
    entry("2026-12-01", "Food & Dining", "Item-A", 10, "", "entry-a"),
    entry("2026-12-02", "Transport", "Fuel", 20, "", "entry-b")
  ]);
  const res = ctx.getExpensesInRange("2026-12-01", "2026-12-31");
  assert.equal(res.ok, true);
  assert.deepEqual(Array.from(res.rows, r => r.id), ["entry-a", "entry-b"]);
});

if (failed) {
  console.error("\n" + failed + " backend-bulk check(s) failed.");
  process.exit(1);
}
console.log("\nAll backend-bulk checks passed.");
