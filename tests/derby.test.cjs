"use strict";
// Paw Derby pure-logic checks: node tests/derby.test.cjs
const assert = require("node:assert/strict");
const derby = require("../js/derby.js");

const C = derby.DERBY_CONFIG;
let failed = 0;
function check(label, fn) {
  try { fn(); console.log("  ✓ " + label); }
  catch (e) { failed++; console.error("  ✗ " + label + "\n    " + (e && e.message ? e.message : e)); }
}

check("config defaults match the prototype plan", () => {
  assert.equal(C.welcomeCoins, 500);
  assert.equal(C.grantCoins, 100);
  assert.equal(C.grantIntervalMs, 10 * 60 * 1000);
  assert.equal(C.maxCoins, 2000);
  assert.deepEqual(C.stakes, [10, 25, 50, 100]);
  assert.equal(C.horses.length, 5);
  assert.equal(C.horses.reduce((s, h) => s + h.weight, 0), 100);
  assert.ok(C.rtp >= 0.92 && C.rtp <= 0.95);
  for (const h of C.horses) {
    assert.ok(h.id && h.name && /^#[0-9a-f]{6}$/i.test(h.color));
    assert.ok(h.weight > 0);
  }
});

check("each horse's payout gives ~94% expected return on its stake", () => {
  for (const stake of C.stakes) {
    for (const h of C.horses) {
      const ratio = (h.weight / 100) * derby.derbyPayout_(stake, h) / stake;
      assert.ok(ratio > 0.925 && ratio < 0.955, h.id + " stake " + stake + " RTP=" + ratio);
    }
  }
  assert.equal(derby.derbyPayout_(10, C.horses[0]), 29);
  assert.equal(derby.derbyPayout_(100, C.horses[4]), 940);
});

check("weighted pick follows weights and rand bounds", () => {
  const hs = C.horses;
  assert.equal(derby.derbyWeightedPick_(hs, () => 0).id, hs[0].id);
  assert.equal(derby.derbyWeightedPick_(hs, () => 0.3199).id, hs[0].id);
  assert.equal(derby.derbyWeightedPick_(hs, () => 0.32).id, hs[1].id);
  assert.equal(derby.derbyWeightedPick_(hs, () => 0.56).id, hs[2].id);
  assert.equal(derby.derbyWeightedPick_(hs, () => 0.75).id, hs[3].id);
  assert.equal(derby.derbyWeightedPick_(hs, () => 0.90).id, hs[4].id);
  assert.equal(derby.derbyWeightedPick_(hs, () => 0.9999).id, hs[4].id);
});

check("free coin refill works every 10 minutes, accumulates offline and respects cap", () => {
  const s = { coins: 500, lastGrantAt: 1000000 };
  const MIN = 60 * 1000;
  assert.equal(derby.derbyApplyGrant_(s, s.lastGrantAt + 9 * MIN), 0);
  assert.equal(s.coins, 500);
  assert.equal(derby.derbyApplyGrant_(s, s.lastGrantAt + 10 * MIN), 100);
  assert.equal(s.coins, 600);
  assert.equal(derby.derbyApplyGrant_(s, s.lastGrantAt + 25 * MIN), 200);
  assert.equal(s.coins, 800);
  // Offline for hours: caps at maxCoins.
  assert.equal(derby.derbyApplyGrant_(s, s.lastGrantAt + 20 * 60 * MIN), 1200);
  assert.equal(s.coins, C.maxCoins);
  // While full, no overflow accrues and the timer keeps advancing.
  const tFull = s.lastGrantAt + 60 * 60 * MIN;
  assert.equal(derby.derbyApplyGrant_(s, tFull), 0);
  assert.equal(s.coins, C.maxCoins);
  assert.equal(s.lastGrantAt, tFull);
});

check("settling win/loss adjusts coins and records only, never negative", () => {
  const s = { coins: 500, races: 0, wins: 0 };
  const win = derby.derbySettle_(s, "mochi", 10, "mochi");
  assert.deepEqual(win, { won: true, payout: 29, net: 19 });
  assert.equal(s.coins, 519);
  assert.equal(s.races, 1);
  assert.equal(s.wins, 1);
  const lose = derby.derbySettle_(s, "pepper", 25, "mochi");
  assert.deepEqual(lose, { won: false, payout: 0, net: -25 });
  assert.equal(s.coins, 494);
  assert.equal(s.races, 2);
  assert.equal(s.wins, 1);
  const broke = { coins: 5, races: 0, wins: 0 };
  derby.derbySettle_(broke, "pepper", 100, "mochi");
  assert.equal(broke.coins, 0);
});

if (failed) {
  console.error("\n" + failed + " Paw Derby check(s) failed.");
  process.exit(1);
}
console.log("\nAll Paw Derby checks passed.");
