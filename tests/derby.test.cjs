"use strict";
// Paw Derby pure-logic checks: node tests/derby.test.cjs
const assert = require("node:assert/strict");
const derby = require("../js/derby.js");

const C = derby.DERBY_CONFIG;
const E = derby.DERBY_EVENTS;
const H = C.horses;
const byId = id => H.find(h => h.id === id);
const ALL_IDS = H.map(h => h.id);
let failed = 0;
function check(label, fn) {
  try { fn(); console.log("  ✓ " + label); }
  catch (e) { failed++; console.error("  ✗ " + label + "\n    " + (e && e.message ? e.message : e)); }
}
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

check("config defaults match the mixed-species accident plan", () => {
  assert.equal(C.welcomeCoins, 500);
  assert.equal(C.grantCoins, 100);
  assert.equal(C.grantIntervalMs, 10 * 60 * 1000);
  assert.equal(C.maxCoins, 2000);
  assert.deepEqual(C.stakes, [10, 25, 50, 100]);
  assert.equal(C.raceDurationMs, 20000);
  assert.equal(C.historySize, 5);
  assert.equal(C.horses.length, 6);
  assert.equal(C.horses.reduce((s, h) => s + h.weight, 0), 100);
  assert.ok(C.rtp >= 0.92 && C.rtp <= 0.95);
  const species = H.map(h => h.species).sort();
  assert.deepEqual(species, ["cat", "dog", "horse", "rabbit", "snake", "tortoise"]);
  for (const h of H) {
    assert.ok(h.id && h.name && h.speciesName && h.icon);
    assert.ok(/^#[0-9a-f]{6}$/i.test(h.color) && /^#[0-9a-f]{6}$/i.test(h.accent) && /^#[0-9a-f]{6}$/i.test(h.detail));
    assert.ok(h.weight >= 0);
  }
  // Natural coats: pale rabbits/cats get dark header ink, darker coats get white ink.
  assert.equal(derby.derbyInkFor_(byId("biscuit").color), "#172033");
  assert.equal(derby.derbyInkFor_(byId("noodle").color), "#172033");
  for (const id of ["mochi", "pepper", "midnight", "boba"]) assert.equal(derby.derbyInkFor_(byId(id).color), "#ffffff");
  // Heavier (faster) animals are listed first, and the tortoise can never win on speed alone.
  for (let i = 1; i < H.length; i++) assert.ok(H[i - 1].weight >= H[i].weight);
  assert.equal(byId("boba").weight, 0);
  for (const id of ["mochi", "pepper", "biscuit", "noodle", "midnight"]) assert.ok(byId(id).weight > 0);
});

check("accident config and scenario probabilities are sane", () => {
  for (const k of ["jet", "legs", "chase", "explosion"]) assert.ok(E[k] > 0 && E[k] < 1, k);
  assert.ok(E.jetWeight > byId("boba").weight);
  assert.ok(E.legsWeight > byId("midnight").weight);
  assert.ok(E.chaseRabbitWeight > byId("biscuit").weight);
  assert.ok(E.chaseDogWeight < byId("pepper").weight);
  const list = derby.derbyScenarios_(H);
  assert.equal(list.length, 56); // 2^3 flags x (no explosion + 6 targets)
  const sum = list.reduce((s, x) => s + x.prob, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9, "scenario sum " + sum);
  // Sampling: high random -> nothing happens.
  const quiet = derby.derbyScenario_(H, () => 0.99);
  assert.equal(quiet.jet, false);
  assert.equal(quiet.legs, false);
  assert.equal(quiet.chase, false);
  assert.equal(quiet.explodedNum, 0);
  assert.deepEqual(quiet.weights, H.map(h => h.weight));
  // Sampling: low random -> everything fires; target #1 explodes.
  const crazy = derby.derbyScenario_(H, () => 0);
  assert.equal(crazy.jet, true);
  assert.equal(crazy.legs, true);
  assert.equal(crazy.chase, true);
  assert.equal(crazy.explodedNum, 1);
  assert.equal(crazy.weights[0], 0);
  assert.equal(crazy.weights[H.findIndex(h => h.species === "tortoise")], E.jetWeight);
  assert.equal(crazy.weights[H.findIndex(h => h.species === "snake")], E.legsWeight);
  assert.equal(crazy.weights[H.findIndex(h => h.species === "rabbit")], E.chaseRabbitWeight);
  assert.equal(crazy.weights[H.findIndex(h => h.species === "dog")], E.chaseDogWeight);
  // Explosion target is uniform from the next random draw.
  const vals = [0.99, 0.99, 0.99, 0.1, 0.4];
  let k = 0;
  const boom = derby.derbyScenario_(H, () => vals[k++]);
  assert.equal(boom.explodedNum, 3); // floor(0.4 * 6) + 1
  assert.equal(boom.weights[2], 0);
});

check("fifteen event-weighted pair probabilities sum to 1 and pay ~94% RTP", () => {
  let sum = 0, count = 0;
  for (let i = 0; i < H.length; i++) {
    for (let j = i + 1; j < H.length; j++) {
      const p = derby.derbyPairProb_(H, H[i], H[j]);
      assert.ok(p > 0 && p < 1);
      sum += p; count++;
      for (const stake of C.stakes) {
        const payout = derby.derbyPairPayout_(stake, H, H[i], H[j]);
        const ratio = (p * payout) / stake;
        assert.ok(ratio > 0.925 && ratio < 0.955, H[i].id + "+" + H[j].id + " stake " + stake + " RTP=" + ratio);
      }
    }
  }
  assert.equal(count, 15);
  assert.ok(Math.abs(sum - 1) < 1e-9, "pair probability sum " + sum);
  assert.equal(derby.derbyPairPayout_(10, H, byId("mochi"), byId("pepper")), 56);
  assert.equal(derby.derbyPairPayout_(25, H, byId("mochi"), byId("pepper")), 141);
  assert.equal(derby.derbyPairPayout_(10, H, byId("midnight"), byId("boba")), 1073);
  assert.equal(derby.derbyPairPayout_(100, H, byId("midnight"), byId("boba")), 10726);
  // The tortoise always loses without its jet accident.
  const noJet = Object.assign({}, E, { jet: 0 });
  assert.equal(derby.derbyPairProb_(H, H[0], byId("boba"), noJet), 0);
  assert.equal(derby.derbyPairProb_(H, byId("midnight"), byId("boba"), noJet), 0);
  assert.ok(derby.derbyPairProb_(H, H[0], byId("boba")) > 0);
});

check("pair keys sort by runner number and resolve back to runners", () => {
  assert.equal(derby.derbyPairKey_(H, byId("pepper"), byId("mochi")), "1-2");
  assert.equal(derby.derbyPairKey_(H, byId("boba"), byId("biscuit")), "3-6");
  const p = derby.derbyPairByKey_(H, "3-1");
  assert.equal(p.key, "1-3");
  assert.equal(p.a.id, "mochi");
  assert.equal(p.b.id, "biscuit");
  assert.equal(derby.derbyPairByKey_(H, "1-1"), null);
  assert.equal(derby.derbyPairByKey_(H, "1-7"), null);
  assert.equal(derby.derbyPairByKey_(H, ""), null);
});

check("finish order samples weighted without replacement; tortoise is always last on base speed", () => {
  assert.deepEqual(derby.derbyFinishOrder_(H, () => 0).map(h => h.id), ALL_IDS);
  const slowest = derby.derbyFinishOrder_(H, () => 0.9999).map(h => h.id);
  assert.deepEqual(slowest, ["midnight", "noodle", "biscuit", "pepper", "mochi", "boba"]);
  const equal = derby.derbyFinishOrder_(H, () => 0.9999, [1, 1, 1, 1, 1, 1]).map(h => h.id);
  assert.deepEqual(equal, ALL_IDS.slice().reverse());
  const rnd = prng(12345);
  for (let k = 0; k < 200; k++) {
    const ord = derby.derbyFinishOrder_(H, rnd);
    assert.equal(ord.length, H.length);
    assert.equal(new Set(ord.map(h => h.id)).size, H.length);
    assert.equal(ord[ord.length - 1].id, "boba");
  }
});

check("simulated accidents + finishes match the event-weighted pair odds", () => {
  const rnd = prng(20261220);
  const counts = {};
  const N = 40000;
  let tortoiseTop2WithoutJet = 0;
  for (let k = 0; k < N; k++) {
    const sc = derby.derbyScenario_(H, rnd);
    const order = derby.derbyFinishOrder_(H, rnd, sc.weights);
    const exploded = sc.explodedNum ? H[sc.explodedNum - 1] : null;
    const finishers = exploded ? order.filter(h => h !== exploded) : order;
    assert.ok(finishers.length >= 5);
    const key = derby.derbyPairKey_(H, finishers[0], finishers[1]);
    counts[key] = (counts[key] || 0) + 1;
    if (!sc.jet && (finishers[0].species === "tortoise" || finishers[1].species === "tortoise")) tortoiseTop2WithoutJet++;
  }
  assert.equal(tortoiseTop2WithoutJet, 0);
  for (let i = 0; i < H.length; i++) {
    for (let j = i + 1; j < H.length; j++) {
      const key = (i + 1) + "-" + (j + 1);
      const freq = (counts[key] || 0) / N;
      const p = derby.derbyPairProb_(H, H[i], H[j]);
      assert.ok(Math.abs(freq - p) < 0.01, key + " simulated=" + freq.toFixed(4) + " expected=" + p.toFixed(4));
    }
  }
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

check("settling pair win/loss (with or without an exploded runner) updates coins and history", () => {
  const s = { coins: 500, races: 0, wins: 0, history: [] };
  const payout = derby.derbyPairPayout_(25, H, byId("mochi"), byId("pepper"));
  // Finish order: Pepper then Mochi -> top two are 1-2 in either order.
  const win = derby.derbySettle_(s, "1-2", 25, ["pepper", "mochi", "biscuit", "noodle", "midnight", "boba"], C);
  assert.equal(win.won, true);
  assert.equal(win.top2, "1-2");
  assert.equal(win.payout, payout);
  assert.equal(win.net, payout - 25);
  assert.equal(s.coins, 500 + payout - 25);
  assert.equal(s.races, 1);
  assert.equal(s.wins, 1);
  assert.deepEqual(s.history, ["1-2"]);

  // Wrong pair loses the stake; an exploded runner is simply absent from orderIds.
  const lose = derby.derbySettle_(s, "1-3", 25, ["mochi", "pepper", "biscuit", "noodle", "boba"], C);
  assert.equal(lose.won, false);
  assert.equal(lose.top2, "1-2");
  assert.equal(lose.payout, 0);
  assert.equal(lose.net, -25);
  assert.equal(s.coins, 500 + payout - 25 - 25);
  assert.equal(s.races, 2);
  assert.equal(s.wins, 1);
  assert.deepEqual(s.history, ["1-2", "1-2"]);

  // History keeps only the latest five results (newest first).
  for (let k = 0; k < 5; k++) {
    derby.derbySettle_(s, "1-2", 10, ["biscuit", "noodle", "mochi", "pepper", "midnight", "boba"], C);
  }
  assert.equal(s.history.length, 5);
  assert.equal(s.history[0], "3-4");
  assert.equal(s.history[4], "3-4");

  // Coins never go negative even if the state was somehow short.
  const broke = { coins: 5, races: 0, wins: 0, history: [] };
  derby.derbySettle_(broke, "5-6", 100, ["mochi", "pepper", "biscuit", "noodle", "midnight", "boba"], C);
  assert.equal(broke.coins, 0);
});

if (failed) {
  console.error("\n" + failed + " Paw Derby check(s) failed.");
  process.exit(1);
}
console.log("\nAll Paw Derby checks passed.");
