"use strict";
// Paw Derby pure-logic checks: node tests/derby.test.cjs
const assert = require("node:assert/strict");
const derby = require("../js/derby/derby.js");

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
  assert.equal(C.raceDurationMs, 16000);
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

check("race phases: calm opening, hazard window with telegraph, wind-down, final sprint", () => {
  const ph = C.phases;
  assert.ok(ph.quietUntil > 0 && ph.quietUntil < ph.hazardUntil);
  assert.ok(ph.hazardUntil < ph.sprintStart && ph.sprintStart < 1);
  assert.ok(ph.telegraphMs > 0);
  assert.equal(derby.derbyPhaseAt_(0), "quiet");
  assert.equal(derby.derbyPhaseAt_(ph.quietUntil - 0.001), "quiet");
  assert.equal(derby.derbyPhaseAt_(ph.quietUntil), "hazard");
  assert.equal(derby.derbyPhaseAt_(ph.hazardUntil - 0.001), "hazard");
  assert.equal(derby.derbyPhaseAt_(ph.hazardUntil), "winddown");
  assert.equal(derby.derbyPhaseAt_(ph.sprintStart - 0.001), "winddown");
  assert.equal(derby.derbyPhaseAt_(ph.sprintStart), "sprint");
  assert.equal(derby.derbyPhaseAt_(1), "sprint");
});

check("accident config and scenario probabilities are sane (70% clean / 30% one accident)", () => {
  assert.equal(E.cleanChance, 0.70);
  assert.deepEqual(derby.DERBY_ACCIDENT_TYPES, ["jet", "legs", "chase", "superjump", "explosion", "buck", "fight", "rabbitStop", "mouse", "fetch"]);
  for (const k of derby.DERBY_ACCIDENT_TYPES) assert.ok(E.accidentWeights[k] > 0, k);
  assert.ok(E.jetWeight > byId("boba").weight);
  assert.ok(E.legsWeight > byId("midnight").weight);
  assert.ok(E.chaseRabbitWeight > byId("biscuit").weight);
  assert.ok(E.chaseDogWeight < byId("pepper").weight);
  assert.ok(E.superJumpWeight > byId("biscuit").weight);
  const list = derby.derbyScenarios_(H);
  assert.equal(list.length, 16); // clean + 9 single accidents + 6 explosion targets
  const sum = list.reduce((s, x) => s + x.prob, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9, "scenario sum " + sum);
  const clean = list.filter(s => s.type === "clean");
  assert.equal(clean.length, 1);
  assert.ok(Math.abs(clean[0].prob - 0.70) < 1e-9);
  assert.deepEqual(clean[0].weights, H.map(h => h.weight));
  assert.deepEqual(clean[0].dnf, []);
  const accidents = list.filter(s => s.type !== "clean");
  assert.ok(Math.abs(accidents.reduce((s, x) => s + x.prob, 0) - 0.30) < 1e-9);
  assert.equal(list.filter(s => s.type === "explosion").length, 6);
  // Sampling: roll values map to clean or one accident type.
  const quiet = derby.derbyScenario_(H, () => 0.5);
  assert.equal(quiet.type, "clean");
  assert.deepEqual(quiet.dnf, []);
  assert.deepEqual(quiet.weights, H.map(h => h.weight));
  const rollFor = type => {
    const totalW = derby.DERBY_ACCIDENT_TYPES.reduce((s, k) => s + E.accidentWeights[k], 0);
    let cum = E.cleanChance;
    for (const k of derby.DERBY_ACCIDENT_TYPES) {
      const p = (1 - E.cleanChance) * E.accidentWeights[k] / totalW;
      if (k === type) return cum + p / 2;
      cum += p;
    }
    return 0.999;
  };
  const jet = derby.derbyScenario_(H, () => rollFor("jet"));
  assert.equal(jet.type, "jet");
  assert.equal(jet.weights[H.findIndex(h => h.species === "tortoise")], E.jetWeight);
  const legs = derby.derbyScenario_(H, () => rollFor("legs"));
  assert.equal(legs.type, "legs");
  assert.equal(legs.weights[H.findIndex(h => h.species === "snake")], E.legsWeight);
  const chase = derby.derbyScenario_(H, () => rollFor("chase"));
  assert.equal(chase.type, "chase");
  assert.equal(chase.weights[H.findIndex(h => h.species === "rabbit")], E.chaseRabbitWeight);
  assert.equal(chase.weights[H.findIndex(h => h.species === "dog")], E.chaseDogWeight);
  // Rabbit's super jump boosts its weight without disqualifying anyone.
  const superJump = derby.derbyScenario_(H, () => rollFor("superjump"));
  assert.equal(superJump.type, "superjump");
  assert.equal(superJump.weights[H.findIndex(h => h.species === "rabbit")], E.superJumpWeight);
  assert.deepEqual(superJump.dnf, []);
  const boom = derby.derbyScenario_(H, () => rollFor("explosion"));
  assert.equal(boom.type, "explosion");
  assert.equal(boom.explodedNum, 6); // explosion target comes from the next random draw (floor(roll * 6) + 1)
  assert.equal(boom.weights[5], 0);
  const boomTarget = (() => { const vals = [rollFor("explosion"), 0.4]; let k = 0; return derby.derbyScenario_(H, () => vals[k++]); })();
  assert.equal(boomTarget.explodedNum, 3); // floor(0.4 * 6) + 1
  assert.equal(boomTarget.weights[2], 0);
  // Horse throws the rider and is out of the finish order.
  const buck = derby.derbyScenario_(H, () => rollFor("buck"));
  assert.equal(buck.type, "buck");
  assert.deepEqual(buck.dnf, [0]);
  assert.equal(buck.weights[0], 0);
  // Cat and dog stop to fight; both are out of the finish order.
  const fight = derby.derbyScenario_(H, () => rollFor("fight"));
  assert.equal(fight.type, "fight");
  assert.deepEqual(fight.dnf.slice().sort(), [1, 3]);
  assert.equal(fight.weights[1], 0);
  assert.equal(fight.weights[3], 0);
  // Rabbit freezes near the line; everyone else passes it.
  const rbStop = derby.derbyScenario_(H, () => rollFor("rabbitStop"));
  assert.equal(rbStop.type, "rabbitStop");
  assert.deepEqual(rbStop.dnf, [2]);
  assert.equal(rbStop.weights[2], 0);
  // Cat chases a mouse (DNF); dog chases a ball (DNF).
  const mouse = derby.derbyScenario_(H, () => rollFor("mouse"));
  assert.equal(mouse.type, "mouse");
  assert.deepEqual(mouse.dnf, [3]);
  assert.equal(mouse.weights[3], 0);
  const fetch = derby.derbyScenario_(H, () => rollFor("fetch"));
  assert.equal(fetch.type, "fetch");
  assert.deepEqual(fetch.dnf, [1]);
  assert.equal(fetch.weights[1], 0);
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
        // The payout uses the rounded odds shown on the board, so stake × shown odds matches.
        const shown = derby.derbyDisplayOdds_(derby.derbyPairOdds_(H, H[i], H[j]));
        assert.equal(payout, Math.round(stake * shown));
        assert.equal(derby.derbyOddsText_(derby.derbyPairOdds_(H, H[i], H[j])), (shown >= 100 ? String(shown) : shown.toFixed(1)) + "×");
      }
    }
  }
  assert.equal(count, 15);
  assert.ok(Math.abs(sum - 1) < 1e-9, "pair probability sum " + sum);
  assert.equal(derby.derbyPairPayout_(10, H, byId("mochi"), byId("pepper")), 49);
  assert.equal(derby.derbyPairPayout_(25, H, byId("mochi"), byId("pepper")), 123);
  assert.equal(derby.derbyPairPayout_(10, H, byId("midnight"), byId("boba")), 4840);
  assert.equal(derby.derbyPairPayout_(100, H, byId("midnight"), byId("boba")), 48400);
  // The tortoise always loses without its jet accident.
  const cleanOnly = Object.assign({}, E, { cleanChance: 1 });
  assert.equal(derby.derbyPairProb_(H, H[0], byId("boba"), cleanOnly), 0);
  assert.equal(derby.derbyPairProb_(H, byId("midnight"), byId("boba"), cleanOnly), 0);
  const noJet = Object.assign({}, E, { accidentWeights: Object.assign({}, E.accidentWeights, { jet: 0 }) });
  assert.equal(derby.derbyPairProb_(H, H[0], byId("boba"), noJet), 0);
  assert.equal(derby.derbyPairProb_(H, byId("midnight"), byId("boba"), noJet), 0);
  assert.ok(derby.derbyPairProb_(H, H[0], byId("boba")) > 0);
});

check("per-race form changes the odds board while keeping 70% clean and ~94% RTP", () => {
  const sw = C.formSwing;
  assert.ok(sw > 0 && sw < 0.5);
  const low = derby.derbyRollForm_(H, () => 0);
  const high = derby.derbyRollForm_(H, () => 0.999999);
  assert.equal(low.length, H.length);
  for (let i = 0; i < H.length; i++) {
    if (H[i].weight > 0) {
      assert.ok(Math.abs(low[i] - (1 - sw)) < 1e-9);
      assert.ok(high[i] > 1 + sw - 0.001 && high[i] <= 1 + sw + 1e-6);
    } else {
      assert.equal(low[i], 1); // tortoise stays 0 speed; only its jet can move it
      assert.equal(high[i], 1);
    }
  }
  const form = [1.15, 0.85, 1, 0.9, 1.1, 1];
  const clean = derby.derbyBuildScenario_(H, "clean", 0, null, form);
  assert.deepEqual(clean.weights, H.map((h, i) => h.weight * form[i]));
  let sum = 0;
  for (let i = 0; i < H.length; i++) {
    for (let j = i + 1; j < H.length; j++) {
      const p = derby.derbyPairProb_(H, H[i], H[j], null, form);
      assert.ok(p > 0 && p < 1);
      sum += p;
      for (const stake of C.stakes) {
        const payout = derby.derbyPairPayout_(stake, H, H[i], H[j], C.rtp, form);
        const ratio = (p * payout) / stake;
        assert.ok(ratio > 0.925 && ratio < 0.955, "form " + H[i].id + "+" + H[j].id + " RTP=" + ratio);
      }
    }
  }
  assert.ok(Math.abs(sum - 1) < 1e-9, "form pair sum " + sum);
  const baseOdds = derby.derbyPairOdds_(H, byId("mochi"), byId("pepper"));
  const formOdds = derby.derbyPairOdds_(H, byId("mochi"), byId("pepper"), C.rtp, form);
  assert.ok(Math.abs(baseOdds - formOdds) > 0.01, "odds should move with form");
  // Simulated races under this form still match its odds and 70% clean share.
  const rnd = prng(777);
  const counts = {};
  const N = 20000;
  let cleanCount = 0;
  for (let k = 0; k < N; k++) {
    const sc = derby.derbyScenario_(H, rnd, null, form);
    if (sc.type === "clean") cleanCount++;
    const order = derby.derbyFinishOrder_(H, rnd, sc.weights);
    const dnf = new Set(sc.dnf || []);
    const finishers = order.filter(h => !dnf.has(H.indexOf(h)));
    const key = derby.derbyPairKey_(H, finishers[0], finishers[1]);
    counts[key] = (counts[key] || 0) + 1;
  }
  assert.ok(Math.abs(cleanCount / N - 0.70) < 0.02);
  for (let i = 0; i < H.length; i++) {
    for (let j = i + 1; j < H.length; j++) {
      const key = (i + 1) + "-" + (j + 1);
      const freq = (counts[key] || 0) / N;
      const p = derby.derbyPairProb_(H, H[i], H[j], null, form);
      assert.ok(Math.abs(freq - p) < 0.015, "form " + key + " simulated=" + freq.toFixed(4) + " expected=" + p.toFixed(4));
    }
  }
  // Settlement uses the race's form payout, not a later board.
  const s = { coins: 475, races: 0, wins: 0, history: [] }; // 25 stake already held
  const res = derby.derbySettle_(s, "1-2", 25, ["mochi", "pepper", "biscuit", "noodle", "midnight", "boba"], C, form);
  assert.equal(res.payout, derby.derbyPairPayout_(25, H, byId("mochi"), byId("pepper"), C.rtp, form));
  assert.notEqual(res.payout, derby.derbyPairPayout_(25, H, byId("mochi"), byId("pepper")));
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

check("simulated 70% clean / 30% accident races match the event-weighted pair odds", () => {
  const rnd = prng(20261220);
  const counts = {};
  const N = 40000;
  let cleanCount = 0, tortoiseTop2WithoutJet = 0;
  for (let k = 0; k < N; k++) {
    const sc = derby.derbyScenario_(H, rnd);
    if (sc.type === "clean") cleanCount++;
    const order = derby.derbyFinishOrder_(H, rnd, sc.weights);
    const dnf = new Set(sc.dnf || []);
    const finishers = order.filter(h => !dnf.has(H.indexOf(h)));
    assert.ok(finishers.length >= 4);
    const key = derby.derbyPairKey_(H, finishers[0], finishers[1]);
    counts[key] = (counts[key] || 0) + 1;
    if (sc.type !== "jet" && (finishers[0].species === "tortoise" || finishers[1].species === "tortoise")) tortoiseTop2WithoutJet++;
  }
  assert.equal(tortoiseTop2WithoutJet, 0);
  const cleanShare = cleanCount / N;
  assert.ok(Math.abs(cleanShare - 0.70) < 0.015, "clean share " + cleanShare.toFixed(4));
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

check("week key rolls over on Monday", () => {
  const sun = new Date(2026, 11, 20, 12).getTime(); // Sunday 20 Dec 2026
  const mon = new Date(2026, 11, 14, 9).getTime();  // Monday 14 Dec 2026
  const nextMon = new Date(2026, 11, 21, 0, 5).getTime(); // Monday 21 Dec 2026
  const key = derby.derbyWeekKey_(sun);
  assert.match(key, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(derby.derbyWeekKey_(mon), key);
  assert.notEqual(derby.derbyWeekKey_(nextMon), key);
});

check("settling pair win/loss (stake held up front) updates coins and history", () => {
  const s = { coins: 500, races: 0, wins: 0, history: [] };
  const payout = derby.derbyPairPayout_(25, H, byId("mochi"), byId("pepper"));
  // Finishing order: Pepper then Mochi -> top two are 1-2 in either order. Stake held at start.
  s.coins -= 25;
  assert.equal(s.coins, 475);
  const win = derby.derbySettle_(s, "1-2", 25, ["pepper", "mochi", "biscuit", "noodle", "midnight", "boba"], C);
  assert.equal(win.won, true);
  assert.equal(win.top2, "1-2");
  assert.equal(win.payout, payout);
  assert.equal(win.net, payout - 25);
  assert.equal(s.coins, 475 + payout);
  assert.equal(s.races, 1);
  assert.equal(s.wins, 1);
  assert.deepEqual(s.history, ["1-2"]);

  // Wrong pair loses the held stake (no payout); an exploded runner is absent from orderIds.
  s.coins -= 25;
  const lose = derby.derbySettle_(s, "1-3", 25, ["mochi", "pepper", "biscuit", "noodle", "boba"], C);
  assert.equal(lose.won, false);
  assert.equal(lose.top2, "1-2");
  assert.equal(lose.payout, 0);
  assert.equal(lose.net, -25);
  assert.equal(s.coins, 500 - 25 + payout - 25);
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
  const broke = { coins: 0, races: 0, wins: 0, history: [] }; // 100 stake already held
  derby.derbySettle_(broke, "5-6", 100, ["mochi", "pepper", "biscuit", "noodle", "midnight", "boba"], C);
  assert.equal(broke.coins, 0);
});

check("progress bar keeps the real finishing order after runners cross the line", () => {
  // Actual order 2 -> 4 -> 3 -> 1 -> 5 -> 6 (the case from the phone recording). Previously the
  // first finishers clamped at 100% and fell back to race-number order, putting 1 in front.
  const orderIds = ["pepper", "noodle", "biscuit", "mochi", "midnight", "boba"];
  const finish = { pepper: 20000, noodle: 20120, biscuit: 20440, mochi: 20960, midnight: 21640, boba: 22500 };
  const runners = ALL_IDS.map(id => ({
    horse: byId(id), finish: finish[id], time: finish[id],
    exploded: false, fight: false, buck: false, eventAt: 0
  }));
  for (const t of [19000, 20000, 20050, 20121, 20440, 20441, 20960, 22500, 30000]) {
    assert.deepEqual(derby.derbyProgressState_(runners, t).active, orderIds, "order at t=" + t);
  }
  const mid = derby.derbyProgressState_(runners, 20600);
  const done = mid.items.filter(it => it.done).map(it => it.id).sort();
  assert.deepEqual(done, ["biscuit", "noodle", "pepper"]); // top three have crossed by 20.6s
  const late = derby.derbyProgressState_(runners, 23000);
  assert.ok(late.items.every(it => it.done));
  // A DNF runner drops out of the running order rather than clogging the bar.
  const hurt = runners.map(r => r.horse.id === "boba"
    ? { horse: r.horse, finish: 0, time: 17000, exploded: true, fight: false, buck: false, eventAt: 12000 }
    : r);
  const after = derby.derbyProgressState_(hurt, 13000);
  assert.ok(after.items.find(it => it.id === "boba").out);
  assert.ok(after.active.indexOf("boba") === -1);
  assert.deepEqual(after.active, ["pepper", "noodle", "biscuit", "mochi", "midnight"]);
});

check("race plan cuts to the result after the top three and gives photo finishes slow-mo", () => {
  const ids = ["pepper", "noodle", "biscuit", "mochi", "midnight", "boba"];
  const base = { pepper: 20000, noodle: 20200, biscuit: 20440, mochi: 20960, midnight: 21640, boba: 22500 };
  const normal = derby.derbyRacePlan_(base, ids, 20000, 1400);
  assert.equal(normal.photoFinish, false);
  assert.equal(normal.cutT, 20440 + 350); // result arrives just after 3rd crosses (~0.8s after winner)
  const exitTail = Math.round(600 * (1 - 0.15)); // coast near the line, then sprint off
  assert.equal(normal.endT, 22500 + 1400 + exitTail + 250); // stragglers still play out behind the result
  assert.ok(normal.endT - normal.cutT > 3000);
  assert.equal(normal.slowStart, null);
  assert.equal(normal.slowEnd, null);

  const close = Object.assign({}, base, { noodle: 20120 });
  const photo = derby.derbyRacePlan_(close, ids, 20000, 1400);
  assert.equal(photo.photoFinish, true);
  // Only the tightest quarter of finishes qualify: threshold is 0.7% of the race (gaps span 0.6–1.0%).
  assert.equal(derby.derbyRacePlan_(Object.assign({}, base, { noodle: 20139 }), ids, 20000, 1400).photoFinish, true);
  assert.equal(derby.derbyRacePlan_(Object.assign({}, base, { noodle: 20142 }), ids, 20000, 1400).photoFinish, false);
  assert.equal(derby.derbyRacePlan_({ p: 16000, n: 16096, b: 16352 }, ["p", "n", "b"], 16000, 1120).photoFinish, true);
  assert.equal(derby.derbyRacePlan_({ p: 16000, n: 16114, b: 16352 }, ["p", "n", "b"], 16000, 1120).photoFinish, false);
  assert.equal(photo.slowStart, 20000 - 800);
  assert.equal(photo.slowEnd, 20440 + 170);
  assert.equal(photo.cutT, 20440 + 350);
  assert.equal(photo.cutT - photo.slowEnd, 180); // short normal-speed beat before the cut
  assert.equal(photo.slowRate, 0.4);
  const wallAfterSlowStart = (photo.slowEnd - photo.slowStart) / photo.slowRate + (photo.cutT - photo.slowEnd);
  assert.ok(wallAfterSlowStart < 4000, "photo finish adds under 4s of slow-motion wall time");
  assert.ok(photo.endT > photo.cutT);

  // Fight scenario leaves four finishers; still cut on the third of them plus the beat.
  const four = derby.derbyRacePlan_({ a: 20000, b: 20120, c: 20440, d: 20960 }, ["a", "b", "c", "d"], 20000, 1400);
  assert.equal(four.cutT, 20440 + 350);
  assert.equal(four.photoFinish, true);
  assert.ok(four.endT >= four.cutT);
});

check("odds tiers run cool-to-warm and finishers coast before exiting", () => {
  assert.equal(derby.derbyOddsTier_(3.2), 0);
  assert.equal(derby.derbyOddsTier_(6), 0);
  assert.equal(derby.derbyOddsTier_(6.1), 1);
  assert.equal(derby.derbyOddsTier_(12), 1);
  assert.equal(derby.derbyOddsTier_(12.1), 2);
  assert.equal(derby.derbyOddsTier_(25), 2);
  assert.equal(derby.derbyOddsTier_(25.1), 3);
  assert.equal(derby.derbyOddsTier_(60), 3);
  assert.equal(derby.derbyOddsTier_(60.1), 4);
  assert.equal(derby.derbyOddsTier_(350), 4);

  // Near the line finishers only coast (~15% speed) for 600ms, keeping the winner on screen
  // when the result lands, then resume full speed.
  assert.equal(derby.derbyExitTravelMs_(0), 0);
  assert.equal(derby.derbyExitTravelMs_(300), 45);
  assert.equal(derby.derbyExitTravelMs_(600), 90);
  assert.equal(derby.derbyExitTravelMs_(1600), 1090);
  // By the cut (~700ms after the winner crosses) the winner has moved only ~31px at exitSpeed 165.
  const pxAtCut = (derby.derbyExitTravelMs_(700) / 1000) * 165;
  assert.ok(pxAtCut < 40, "winner travel at cut was " + pxAtCut);
});

if (failed) {
  console.error("\n" + failed + " Paw Derby check(s) failed.");
  process.exit(1);
}
console.log("\nAll Paw Derby checks passed.");
