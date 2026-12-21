"use strict";
// MCOICOP taxonomy + mapping checks: node tests/mcoicop.test.cjs
const assert = require("node:assert/strict");
const MCOICOP = require("../js/receipts/mcoicop-data.js");
const map = require("../js/receipts/mcoicop-map.js");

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

check("generated taxonomy has 343 entries, 13 divisions and 181 leaves", () => {
  assert.equal(MCOICOP.rows.length, 343);
  assert.equal(MCOICOP.rows.filter(r => r[1] === 2).length, 13);
  assert.equal(MCOICOP.rows.filter(r => r[1] === 5).length, 181);
  assert.equal(MCOICOP.rows.filter(r => r[1] === 1).length, 1);
});
check("source metadata is present", () => {
  assert.match(MCOICOP.source, /dosm\.gov\.my/);
  assert.equal(MCOICOP.license, "CC BY 4.0");
  assert.match(MCOICOP.fetched, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(MCOICOP.sha256, /^[0-9a-f]{16}$/);
});
check("verified leaf codes and hierarchy lookups", () => {
  assert.equal(MCOICOP.info("07331").name, "Passenger transport by air, domestic");
  assert.equal(MCOICOP.info("07332").name, "Passenger transport by air, international");
  assert.equal(MCOICOP.info("09610").name, "Services provided by cinemas");
  assert.equal(MCOICOP.info("07222").name, "Petrol");
  assert.equal(MCOICOP.info("11111").name, "Restaurants, cafés & the like");
  assert.equal(MCOICOP.info("08392").name, "Subscription to audio-visual content, streaming services & rentals of audio-visual content");
  assert.equal(MCOICOP.isA("07222", "072"), true);
  assert.equal(MCOICOP.isA("07222", "07"), true);
  assert.equal(MCOICOP.isA("07222", "08"), false);
  assert.equal(MCOICOP.info("nope"), null);
});
check("every mapping rule points at an existing MCOICOP code", () => {
  for (const [name, rules] of [["category", map.MCOICOP_CATEGORY_RULES], ["item", map.MCOICOP_ITEM_RULES], ["merchant", map.MCOICOP_MERCHANT_RULES]]) {
    for (const rule of rules) {
      assert.ok(rule.codes.length > 0, name + " rule with no codes: " + rule.re);
      for (const code of rule.codes) assert.ok(MCOICOP.info(code), name + " rule uses unknown code " + code);
    }
  }
});
check("friendly category/item names map to expected codes", () => {
  assert.deepEqual(map.mcoicopCodesForCategory_("Food & Dining"), ["01", "111"]);
  assert.ok(map.mcoicopCodesForCategory_("Travels").includes("073"));
  assert.ok(map.mcoicopCodesForCategory_("Insurance").includes("121"));
  assert.ok(map.mcoicopCodesForItem_("Dining Out & Takeaways").includes("111"));
  assert.ok(map.mcoicopCodesForItem_("Groceries & Provisions").includes("011"));
  assert.ok(map.mcoicopCodesForItem_("Fuel, Tolls & Parking").includes("072"));
  assert.ok(map.mcoicopCodesForItem_("Netflix / Streaming").includes("0839"));
  assert.ok(map.mcoicopCodesForCategory_("Streaming Subscriptions").includes("0839"));
});
check("non-consumption categories have no MCOICOP mapping", () => {
  for (const name of ["Loans", "Credit Cards", "Transfers", "Income"]) {
    assert.deepEqual(map.mcoicopCodesForCategory_(name), []);
    assert.deepEqual(map.mcoicopCodesForItem_(name), []);
  }
});
check("receipt keywords resolve to the hinted category when categories overlap", () => {
  const options = {
    incomes: ["Salary"],
    categories: [
      { name: "Transport", items: ["Fuel, Tolls & Parking"] },
      { name: "Travels", items: ["Flights", "Hotels"] },
      { name: "Food & Dining", items: ["Dining Out & Takeaways"] },
      { name: "Lifestyle", items: ["Cinema", "Streaming & Memberships"] },
      { name: "Subscriptions", items: ["Streaming & Memberships"] },
      { name: "Utilities", items: ["Internet", "Electricity", "Water"] },
      { name: "Health", items: ["Medical & Dental"] },
      { name: "Insurance", items: ["Insurance Premiums"] }
    ]
  };
  assert.deepEqual(map.matchReceiptByMcoicop_("AIRASIA BERHAD 250.00", options), { category: "Travels", item: "Flights", coicop: "0733" });
  assert.deepEqual(map.matchReceiptByMcoicop_("GSC MID VALLEY 24.00", options), { category: "Lifestyle", item: "Cinema", coicop: "09610" });
  assert.deepEqual(map.matchReceiptByMcoicop_("PETRONAS MENTARI 100.00", options), { category: "Transport", item: "Fuel, Tolls & Parking", coicop: "07222" });
  assert.deepEqual(map.matchReceiptByMcoicop_("NETFLIX.COM 35.00", options), { category: "Subscriptions", item: "Streaming & Memberships", coicop: "08392" });
  assert.deepEqual(map.matchReceiptByMcoicop_("UNIFI FIBRE 129.00", options), { category: "Utilities", item: "Internet", coicop: "08330" });
  assert.deepEqual(map.matchReceiptByMcoicop_("TNB ELECTRICITY 88.00", options), { category: "Utilities", item: "Electricity", coicop: "04510" });
  assert.deepEqual(map.matchReceiptByMcoicop_("Charge Station Operator: EVC_Main Charging Fee", { categories: [{ name: "Transport", items: ["EV Charging"] }] }), { category: "Transport", item: "EV Charging", coicop: "0722" });
  assert.equal(map.matchReceiptByMcoicop_("RANDOM SHOP 5.00", options), null);
});

if (failed) {
  console.error("\n" + failed + " MCOICOP check(s) failed.");
  process.exit(1);
}
console.log("\nAll MCOICOP checks passed.");
