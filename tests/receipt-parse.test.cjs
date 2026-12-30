"use strict";
// Receipt parser fixtures: node tests/receipt-parse.test.cjs
// Each receipt is saved as raw OCR text in tests/receipts/; adding an edge case = add a .txt
// fixture and an entry below with the fields the scanner should fill.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const parser = require("../js/receipts/receipt-parse.js");
const mcoicopMap = require("../js/receipts/mcoicop-map.js");
globalThis.matchReceiptByMcoicop_ = mcoicopMap.matchReceiptByMcoicop_;

const OPTIONS = {
  incomes: ["Salary"],
  methods: ["TnG eWallet", "Online Banking", "Cash", "Credit Card", "Card 459914 0727"],
  categories: [
    { name: "Food & Dining", items: ["Groceries", "Dining Out & Takeaways"] },
    { name: "Transport", items: ["Fuel, Tolls & Parking", "EV Charging"] },
    { name: "Vehicle", items: ["Road Tax", "Servicing & Repairs"] },
    { name: "Travels", items: ["Flights", "Hotels"] },
    { name: "Utilities", items: ["Internet", "Electricity", "Water"] },
    { name: "Lifestyle", items: ["Cinema", "Streaming & Memberships", "Shopping & Personal Care"] },
    { name: "Income", items: ["Salary"] },
    { name: "Transfers", items: [] }
  ]
};

const CASES = [
  {
    name: "EV charging invoice stays Transport / EV Charging even when Housing is listed first",
    file: "ev-charging-invoice.txt", today: "2026-12-20",
    options: {
      incomes: ["Salary"],
      methods: OPTIONS.methods,
      categories: [
        { name: "Housing", items: ["Maintenance Fee", "Maintenance Sinking Fund", "Maintenance Interest & Quit Rent"] },
        { name: "Transport", items: ["EV Charging", "Fuel, Tolls & Parking"] },
        { name: "Food & Dining", items: ["Groceries", "Dining Out & Takeaways"] }
      ]
    },
    expect: { amount: 4.02, date: "2026-12-20", merchant: "EV Connection Sdn Bhd", category: "Transport", item: "EV Charging", payment: null }
  },
  {
    name: "AirAsia receipt maps via MCOICOP keyword to Travels / Flights",
    file: "airasia-flights.txt", today: "2026-12-20",
    expect: { amount: 250, date: "2026-12-20", category: "Travels", item: "Flights", coicop: "0733" }
  },
  {
    name: "GSC receipt maps via MCOICOP keyword to Lifestyle / Cinema",
    file: "gsc-cinema.txt", today: "2026-12-20",
    expect: { amount: 24, date: "2026-12-20", category: "Lifestyle", item: "Cinema", coicop: "09610" }
  },
  {
    name: "Petronas receipt maps via MCOICOP keyword to Transport / fuel item",
    file: "petronas-petrol.txt", today: "2026-12-20",
    expect: { amount: 100, date: "2026-12-20", category: "Transport", item: "Fuel, Tolls & Parking", coicop: "07222" }
  },
  {
    name: "Unifi receipt maps via MCOICOP keyword to Utilities / Internet",
    file: "unifi-internet.txt", today: "2026-12-20",
    expect: { amount: 129, date: "2026-12-20", category: "Utilities", item: "Internet", coicop: "08330" }
  },
  {
    name: "OCR-glued brand and branch name is split into words",
    file: "kfc-glued-name.txt", today: "2026-12-20",
    expect: { merchant: "KFC Cyberjaya 2" }
  },
  {
    name: "KFC service-tax line is ignored and food falls back to Food & Dining",
    file: "kfc-service-tax.txt", today: "2026-12-20",
    expect: { amount: 13.49, date: "2026-12-20", merchant: "KFC Cyberjaya 2", category: "Food & Dining", item: "Dining Out & Takeaways", payment: null }
  },
  {
    name: "TnGo eWallet prints match the TnG wallet and user's method",
    file: "tngo-wallet.txt", today: "2026-12-20",
    expect: { amount: 13.49, payment: { kind: "wallet", brand: "tng" }, matchedPayment: "TnG eWallet", category: "Food & Dining", item: "Dining Out & Takeaways" }
  },
  {
    name: "EV charging card receipt picks card last4 and EV Charging item",
    file: "ev-charging-card.txt", today: "2026-12-20",
    expect: { amount: 30, date: "2026-12-19", merchant: "EV CHARGING STATION", category: "Transport", item: "EV Charging", payment: { kind: "card", brand: "visa", last4: "1234", prefix: "", appCode: "", credit: false, debit: false }, matchedPayment: "Credit Card" }
  },
  {
    name: "Restaurant name with no category match falls back to dining out",
    file: "restaurant-no-category.txt", today: "2026-12-20",
    expect: { amount: 12, merchant: "Restoran Sedap", category: "Food & Dining", item: "Dining Out & Takeaways", payment: null }
  },
  {
    name: "Cash tender and change are not chosen over the total",
    file: "cash-tender.txt", today: "2026-12-20",
    expect: { amount: 2.5, merchant: "Kopitiam", payment: { kind: "cash" }, matchedPayment: "Cash", category: "Food & Dining", item: "Dining Out & Takeaways" }
  },
  {
    name: "Total amount on the next OCR line is used; numeric brand name kept",
    file: "split-total-next-line.txt", today: "2026-12-20",
    expect: { amount: 25.4, date: "2026-12-01", merchant: "99 SPEED MART", category: "Food & Dining", item: "Groceries" }
  },
  {
    name: "Masked card number keeps visible BIN and App Code matches card method",
    file: "card-app-code.txt", today: "2026-12-20",
    expect: { amount: 50, merchant: "BIGPAY TOPUP", payment: { kind: "card", brand: "", last4: "", prefix: "459914", appCode: "727", credit: false, debit: false }, matchedPayment: "Card 459914 0727" }
  },
  {
    name: "Garbled 99 Speedmart thermal receipt picks NET TOTAL over cash/change/subtotal",
    file: "99speedmart-garbled.txt", today: "2026-12-23",
    expect: { amount: 28.4, date: "2026-12-23", merchant: "99 SPEED MART SDN. BHD.", payment: null, category: "Food & Dining", item: "Groceries" }
  },
  {
    name: "ML Kit OCR of a thermal MR. D.I.Y. receipt (garbled TCTAL total, spaced date, initials in shop name)",
    file: "mr-diy-mlkit.txt", today: "2026-12-30",
    expect: { amount: 53, date: "2026-12-25", merchant: "MR. D.I.Y. (M) SDN. BH)", payment: { kind: "cash" } }
  },
  {
    name: "ML Kit OCR of a 99 Speedmart receipt after row merge (NET TOTAL on separate column block)",
    file: "99speedmart-mlkit-rows.txt", today: "2026-12-30",
    expect: { amount: 76.15, date: "2026-12-30", merchant: "99 SPEED MART SDN. BHD.", payment: null, category: "Food & Dining", item: "Groceries" }
  }
];

let failed = 0;
function check(label, actual, expected) {
  try {
    assert.deepStrictEqual(actual, expected);
  } catch (e) {
    failed++;
    console.error("  ✗ " + label + "\n    expected: " + JSON.stringify(expected) + "\n    actual:   " + JSON.stringify(actual));
  }
}

for (const c of CASES) {
  const text = fs.readFileSync(path.join(__dirname, "receipts", c.file), "utf8");
  const optsForCase = c.options || OPTIONS;
  const parsed = Object.assign({}, parser.parseReceiptText(text, c.today, null), parser.matchReceiptCategory_(text, optsForCase));
  let ok = true;
  for (const [key, val] of Object.entries(c.expect)) {
    if (key === "matchedPayment") continue;
    try { assert.deepStrictEqual(parsed[key], val); }
    catch (e) { ok = false; failed++; console.error("  ✗ " + c.name + " [" + key + "]\n    expected: " + JSON.stringify(val) + "\n    actual:   " + JSON.stringify(parsed[key])); }
  }
  if (c.expect.matchedPayment !== undefined) {
    const matched = parser.matchReceiptPaymentMethod(parsed.payment, optsForCase.methods);
    try { assert.deepStrictEqual(matched, c.expect.matchedPayment); }
    catch (e) { ok = false; failed++; console.error("  ✗ " + c.name + " [matchedPayment]\n    expected: " + JSON.stringify(c.expect.matchedPayment) + "\n    actual:   " + JSON.stringify(matched)); }
  }
  if (ok) console.log("  ✓ " + c.name);
}

// Small pure-function checks
const extra = [
  ["parseMoneyToken handles OCR letter swaps", parser.parseMoneyToken("RM3O.7O"), 30.7],
  ["parseMoneyToken handles thousands separators", parser.parseMoneyToken("1,234.50"), 1234.5],
  ["tidyOcrLine splits glued words/numbers", parser.tidyOcrLine("RM30.70 Date19/12/202615:01:56"), "RM 30.70 Date 19/12/2026 15:01:56"],
  ["tidyOcrLine replaces pipes", parser.tidyOcrLine("A|B"), "A B"],
  ["detectReceiptPayment handles online banking", parser.detectReceiptPayment(["FPX Payment 10.00"]), { kind: "online" }]
];
for (const [label, actual, expected] of extra) {
  const before = failed;
  check(label, actual, expected);
  if (failed === before) console.log("  ✓ " + label);
}

if (failed) {
  console.error("\n" + failed + " receipt parser check(s) failed.");
  process.exit(1);
}
console.log("\nAll receipt parser checks passed.");
