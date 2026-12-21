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
  assert.equal(C.raceDurationMs, 22000);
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
  assert.deepEqual(s.history, ["Mochi & Pepper"]);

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
  assert.deepEqual(s.history, ["Mochi & Pepper", "Mochi & Pepper"]);

  // History keeps only the latest five results (newest first).
  for (let k = 0; k < 5; k++) {
    derby.derbySettle_(s, "1-2", 10, ["biscuit", "noodle", "mochi", "pepper", "midnight", "boba"], C);
  }
  assert.equal(s.history.length, 5);
  assert.equal(s.history[0], "Biscuit & Noodle");
  assert.equal(s.history[4], "Biscuit & Noodle");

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

check("event-line roulette config is sane for the 22s race", () => {
  const rv = C.reveal;
  assert.equal(rv.line, 0.32);
  assert.equal(rv.slowRate, 0.12);
  assert.equal(rv.spinMs, 1500);
  assert.equal(rv.holdMs, 1800);
  assert.equal(rv.steps, 12);
  assert.equal(rv.preEventSpeed, 0.8);
  assert.ok(rv.line > 0 && rv.line < C.phases.hazardUntil);
  assert.ok(rv.slowRate > 0 && rv.slowRate < 1);
  assert.ok(rv.spinMs + rv.holdMs < 4000, "roulette slow-mo stays snappy in wall time");
  // The reveal's race-time release lands well inside the hazard window, leaving room for an accident.
  const releaseAt = C.raceDurationMs * rv.line + (rv.spinMs + rv.holdMs) * rv.slowRate;
  const minAt = Math.max(C.raceDurationMs * C.phases.quietUntil + C.phases.telegraphMs, releaseAt + C.phases.telegraphMs + 180);
  assert.ok(minAt < C.raceDurationMs * C.phases.hazardUntil);
  assert.equal(derby.DERBY_CARD_FACES.clean.icon, "✅");
  assert.deepEqual(derby.DERBY_REVEAL_DECK, ["clean"].concat(derby.DERBY_ACCIDENT_TYPES));
  for (const k of derby.DERBY_REVEAL_DECK) {
    assert.ok(derby.DERBY_CARD_FACES[k], k);
    assert.ok(derby.DERBY_CARD_FACES[k].icon && derby.DERBY_CARD_FACES[k].title, k);
  }
});

check("warped runners lag gently then surge to their pre-rolled finish time", () => {
  const pre = C.reveal.preEventSpeed;
  const plain = { finish: 20000, time: 20000, warp: false, eventAt: 0 };
  assert.equal(derby.derbyRunnerProgress_(plain, 0), 0);
  assert.equal(derby.derbyRunnerProgress_(plain, 10000), 0.5);
  assert.equal(derby.derbyRunnerProgress_(plain, 20000), 1);
  assert.equal(derby.derbyRunnerProgress_(plain, 30000), 1.5); // keeps climbing after the wire
  assert.equal(derby.derbyRunnerProgress_(null, 1000), 0);
  const warp = { finish: 20000, time: 20000, warp: true, eventAt: 12000 };
  // Before the event: fraction of finishing pace.
  assert.ok(Math.abs(derby.derbyRunnerProgress_(warp, 6000) - (6000 / 20000) * pre) < 1e-9);
  // Continuous at the event time (no jump when the accident fires).
  const before = derby.derbyRunnerProgress_(warp, 12000 - 1e-6);
  const at = derby.derbyRunnerProgress_(warp, 12000);
  assert.ok(Math.abs(before - at) < 1e-6);
  assert.ok(Math.abs(at - (12000 / 20000) * pre) < 1e-9);
  // Surges after the event at a faster pace and still hits exactly 1 at its finish time.
  const p1 = derby.derbyRunnerProgress_(warp, 14000);
  const p2 = derby.derbyRunnerProgress_(warp, 16000);
  assert.ok(p1 > at && p2 > p1);
  const p0 = (12000 / 20000) * pre;
  assert.ok(Math.abs(p2 - (p0 + (1 - p0) * ((16000 - 12000) / (20000 - 12000)))) < 1e-9);
  const preStep = derby.derbyRunnerProgress_(warp, 12000) - derby.derbyRunnerProgress_(warp, 10000);
  assert.ok(p1 - at > preStep, "surge is faster than the pre-event pace");
  assert.ok(Math.abs((p2 - p1) - (p1 - at)) < 1e-9, "post-event pace is constant");
  assert.equal(derby.derbyRunnerProgress_(warp, 20000), 1);
  // Without an event time, a warped runner just runs at its finishing pace.
  const noEv = { finish: 20000, time: 20000, warp: true, eventAt: 0 };
  assert.equal(derby.derbyRunnerProgress_(noEv, 10000), 0.5);
  // DNF runners (time only, no finish) still progress off their timeout.
  const dnf = { finish: 0, time: 17000, warp: false, eventAt: 9000 };
  assert.equal(derby.derbyRunnerProgress_(dnf, 8500), 0.5);
});

check("event trigger line is where the last runner's progress reaches the line fraction", () => {
  const L = C.reveal.line;
  const pre = C.reveal.preEventSpeed;
  const plain = { finish: 20000, time: 20000, warp: false, eventAt: 0 };
  assert.equal(derby.derbyLineCrossMs_(plain, L), L * 20000);
  assert.ok(Math.abs(derby.derbyRunnerProgress_(plain, derby.derbyLineCrossMs_(plain, L)) - L) < 1e-9);
  const warp = { finish: 20000, time: 20000, warp: true, eventAt: 16000 };
  // Event at 16000 -> progress at the event is 0.8*pre = 0.64, so the 0.32 line is crossed before it.
  const crossEarly = derby.derbyLineCrossMs_(warp, L);
  assert.ok(Math.abs(crossEarly - (L * 20000) / pre) < 1e-9);
  assert.ok(crossEarly < 16000);
  assert.ok(Math.abs(derby.derbyRunnerProgress_(warp, crossEarly) - L) < 1e-9);
  // A line past the event point crosses on the surge segment.
  const crossLate = derby.derbyLineCrossMs_(warp, 0.8);
  assert.ok(crossLate > 16000 && crossLate < 20000);
  assert.ok(Math.abs(derby.derbyRunnerProgress_(warp, crossLate) - 0.8) < 1e-6);
  // Line fraction is clamped to [0, 1].
  assert.equal(derby.derbyLineCrossMs_(plain, 5), 20000);
  assert.equal(derby.derbyLineCrossMs_(plain, -1), 0);
  // DNF runner (time only) crosses at its own pace.
  assert.equal(derby.derbyLineCrossMs_({ finish: 0, time: 17000, warp: false, eventAt: 0 }, L), L * 17000);
  assert.equal(derby.derbyLineCrossMs_(null, L), 0);
  // The trigger fires when the WHOLE pack has crossed, i.e. the slowest crossing.
  const runners = [
    { finish: 18000, time: 18000, warp: false, eventAt: 0 },
    { finish: 22500, time: 22500, warp: false, eventAt: 0 },
    { finish: 21000, time: 21000, warp: true, eventAt: 18000 }
  ];
  const expect = Math.max.apply(null, runners.map(r => derby.derbyLineCrossMs_(r, L)));
  assert.equal(derby.derbyTriggerAt_(runners, L), expect);
  assert.equal(derby.derbyTriggerAt_(runners), expect); // defaults to config line
  assert.equal(derby.derbyTriggerAt_([], 0.5), 0);
});

check("reveal outcome cards name the right twist and runners", () => {
  const clean = derby.derbyRevealOutcome_(H, { type: "clean" });
  assert.equal(clean.type, "clean");
  assert.equal(clean.accident, false);
  assert.equal(clean.icon, "✅");
  assert.equal(clean.title, "Clear track!");
  assert.ok(/No accident/.test(clean.sub));
  const expectSub = [
    ["jet", { type: "jet" }, "Boba blasts off!"],
    ["legs", { type: "legs" }, "Midnight sprouts legs!"],
    ["chase", { type: "chase" }, "Biscuit bolts, Pepper chases!"],
    ["superjump", { type: "superjump" }, "Biscuit bounds ahead!"],
    ["explosion", { type: "explosion", explodedNum: 3 }, "Biscuit is blown out!"],
    ["buck", { type: "buck" }, "Mochi throws the rider!"],
    ["fight", { type: "fight" }, "Pepper & Noodle brawl!"],
    ["rabbitStop", { type: "rabbitStop" }, "Biscuit freezes near the line!"],
    ["mouse", { type: "mouse" }, "Noodle chases a mouse!"],
    ["fetch", { type: "fetch" }, "Pepper chases the ball!"]
  ];
  for (const [type, sc, sub] of expectSub) {
    const o = derby.derbyRevealOutcome_(H, sc);
    assert.equal(o.type, type);
    assert.equal(o.accident, true);
    assert.equal(o.icon, derby.DERBY_CARD_FACES[type].icon);
    assert.equal(o.title, derby.DERBY_CARD_FACES[type].title);
    assert.equal(o.sub, sub);
  }
  // Unknown or missing scenarios fall back to the clean card; empty rosters fall back to generic copy.
  assert.equal(derby.derbyRevealOutcome_(H, { type: "nope" }).type, "clean");
  assert.equal(derby.derbyRevealOutcome_(H, null).type, "clean");
  const empty = derby.derbyRevealOutcome_([], { type: "jet" });
  assert.equal(empty.type, "jet");
  assert.ok(empty.sub.indexOf("tortoise") !== -1);
  const noNum = derby.derbyRevealOutcome_(H, { type: "explosion" });
  assert.equal(noNum.sub, "Mochi is blown out!"); // defaults to runner 1
});

check("card roulette sequence always lands on the outcome after a different card", () => {
  const steps = C.reveal.steps;
  const deck = derby.DERBY_REVEAL_DECK;
  for (const out of deck) {
    for (let start = 0; start < deck.length; start++) {
      const seq = derby.derbyRevealSequence_(out, steps, start);
      assert.equal(seq.length, steps + 1);
      assert.equal(seq[steps], out);
      assert.notEqual(seq[steps - 1], out, "landing card must differ from previous (" + out + ", start " + start + ")");
      for (let k = 0; k < seq.length; k++) {
        assert.ok(deck.indexOf(seq[k]) !== -1, "card " + seq[k] + " not on deck");
        if (k) assert.notEqual(seq[k], seq[k - 1], "consecutive cards repeat");
      }
    }
  }
  // Small step counts and unknown outcomes stay well-formed.
  const tiny = derby.derbyRevealSequence_("clean", 1, 0);
  assert.deepEqual(tiny, ["jet", "clean"]);
  assert.deepEqual(derby.derbyRevealSequence_("clean", 1, 0), derby.derbyRevealSequence_("clean", 1, 0));
  assert.equal(derby.derbyRevealSequence_("bogus", 4, 0)[4], "clean");
  // Negative start index wraps around instead of breaking.
  const wrapped = derby.derbyRevealSequence_("jet", 4, -1);
  assert.equal(wrapped.length, 5);
  assert.equal(wrapped[4], "jet");
});

check("roulette card index decelerates across the spin and ends on the outcome", () => {
  const steps = C.reveal.steps;
  assert.equal(derby.derbyRevealCardIndex_(0, steps), 0);
  assert.equal(derby.derbyRevealCardIndex_(1, steps), steps);
  assert.equal(derby.derbyRevealCardIndex_(1.5, steps), steps);
  assert.equal(derby.derbyRevealCardIndex_(-0.2, steps), 0);
  let prev = -1;
  let firstHalf = 0, secondHalf = 0;
  for (let k = 0; k < 100; k++) {
    const u = k / 100;
    const idx = derby.derbyRevealCardIndex_(u, steps);
    assert.ok(idx >= 0 && idx < steps);
    assert.ok(idx >= prev, "index must not go backwards");
    if (prev >= 0 && idx !== prev) {
      if (u < 0.5) firstHalf += idx - prev; else secondHalf += idx - prev;
    }
    prev = idx;
  }
  assert.ok(firstHalf > secondHalf, "spin should slow down (first " + firstHalf + " vs second " + secondHalf + ")");
  assert.ok(secondHalf > 0, "still changes in the second half");
});

check("progress dots rank warped runners by the same curve as the track", () => {
  const runners = [
    { horse: byId("mochi"), finish: 20000, time: 20000, warp: false, eventAt: 0 },
    { horse: byId("boba"), finish: 21600, time: 21600, warp: true, eventAt: 14000 }
  ];
  // Before its event, the tortoise shows behind its finishing pace (as it does on track).
  const early = derby.derbyProgressState_(runners, 6000);
  const mochi = early.items.find(it => it.id === "mochi");
  const boba = early.items.find(it => it.id === "boba");
  assert.ok(Math.abs(mochi.score - 0.3) < 1e-9);
  assert.ok(Math.abs(boba.score - (6000 / 21600) * C.reveal.preEventSpeed) < 1e-9);
  // After crossing, every runner is done and still ordered by true finishing order.
  const late = derby.derbyProgressState_(runners, 22000);
  assert.deepEqual(late.active, ["mochi", "boba"]);
  assert.ok(late.items.every(it => it.done));
});

check("bottom-two pair probabilities sum to 1, price ~94% RTP and Boba pairs are the short ones", () => {
  let sum = 0;
  let bobaSum = 0;
  for (let i = 0; i < H.length; i++) {
    for (let j = i + 1; j < H.length; j++) {
      const a = H[i], b = H[j];
      const p = derby.derbyBottom2Prob_(H, a, b);
      assert.ok(p > 0 && p <= 1, a.id + "-" + b.id + " p=" + p);
      sum += p;
      if (a.id === "boba" || b.id === "boba") bobaSum += p;
      const odds = derby.derbyBottom2Odds_(H, a, b);
      const shown = derby.derbyDisplayOdds_(odds);
      for (const stake of C.stakes) {
        const payout = derby.derbyBottom2Payout_(stake, H, a, b);
        assert.equal(payout, Math.round(stake * shown));
        const ratio = (p * payout) / stake;
        assert.ok(ratio > 0.9 && ratio < 0.96, a.id + "-" + b.id + " stake " + stake + " RTP=" + ratio);
      }
    }
  }
  assert.ok(Math.abs(sum - 1) < 1e-9, "bottom-two probability sum " + sum);
  // The tortoise is in the bottom two ~96% of the time, so its pairs are the favourites.
  assert.ok(bobaSum > 0.9 && bobaSum <= 1, "Boba bottom-two chance " + bobaSum);
  const shortOdds = derby.derbyBottom2Odds_(H, byId("midnight"), byId("boba"));
  assert.ok(shortOdds > 1.8 && shortOdds < 2.5, "Midnight & Boba odds " + shortOdds);
  assert.equal(derby.derbyOddsText_(shortOdds), "2.0×");
  const longOdds = derby.derbyBottom2Odds_(H, byId("mochi"), byId("pepper"));
  assert.ok(longOdds > 800, "Mochi & Pepper odds " + longOdds);
  const pm = derby.derbyBottom2Prob_(H, byId("midnight"), byId("boba"));
  assert.ok(Math.abs(pm - 0.4604) < 0.005, "midnight & boba bottom-two p=" + pm);
  // Form still keeps the distribution valid.
  const form = [1.15, 0.85, 1, 0.9, 1.1, 1];
  let sumF = 0;
  for (let i = 0; i < H.length; i++) for (let j = i + 1; j < H.length; j++) sumF += derby.derbyBottom2Prob_(H, H[i], H[j], null, form);
  assert.ok(Math.abs(sumF - 1) < 1e-9, "form bottom-two sum " + sumF);
  // DNF runners can never be in the bottom two; on base weights the zero-weight tortoise is
  // always one of the bottom two and two positive runners can never be.
  const weights = [32, 25, 21, 14, 8, 0];
  assert.equal(derby.derbyBottom2ProbWeights_(weights, [1, 2, 3, 4, 5], 0, 5), 0);
  assert.equal(derby.derbyBottom2ProbWeights_(weights, [0, 1, 2, 3, 4, 5], 0, 1), 0);
  let withBoba = 0;
  for (let i = 0; i < 5; i++) withBoba += derby.derbyBottom2ProbWeights_(weights, [0, 1, 2, 3, 4, 5], i, 5);
  assert.ok(Math.abs(withBoba - 1) < 1e-9, "bottom two always includes the tortoise: " + withBoba);
  // The clean race always leaves the tortoise plus one other runner as the bottom two.
  const cleanOnly = Object.assign({}, E, { cleanChance: 1 });
  let cleanSum = 0;
  for (let i = 0; i < 5; i++) cleanSum += derby.derbyBottom2Prob_(H, H[i], byId("boba"), cleanOnly);
  assert.ok(Math.abs(cleanSum - 1) < 1e-9, "clean bottom-two sum " + cleanSum);
  assert.equal(derby.derbyBottom2Prob_(H, byId("mochi"), byId("pepper"), cleanOnly), 0);
});

check("analytic bottom-two probabilities match simulated races", () => {
  const rnd = prng(424242);
  const N = 40000;
  const counts = {};
  for (let k = 0; k < N; k++) {
    const sc = derby.derbyScenario_(H, rnd);
    const order = derby.derbyFinishOrder_(H, rnd, sc.weights);
    const dnf = new Set(sc.dnf || []);
    const finishers = order.filter(h => !dnf.has(H.indexOf(h)));
    const pair = [finishers[finishers.length - 2], finishers[finishers.length - 1]];
    assert.ok(pair.every(h => !dnf.has(H.indexOf(h))));
    const key = pair.map(h => h.id).sort().join("|");
    counts[key] = (counts[key] || 0) + 1;
  }
  for (let i = 0; i < H.length; i++) {
    for (let j = i + 1; j < H.length; j++) {
      const a = H[i], b = H[j];
      const key = [a.id, b.id].sort().join("|");
      const freq = (counts[key] || 0) / N;
      const p = derby.derbyBottom2Prob_(H, a, b);
      assert.ok(Math.abs(freq - p) < 0.005, a.id + "-" + b.id + " simulated=" + freq.toFixed(4) + " expected=" + p.toFixed(4));
    }
  }
});

check("settling the bottom-two market: win, loss and push keep coins and wins right", () => {
  const order = ["mochi", "pepper", "biscuit", "noodle", "midnight", "boba"];
  // Win: Midnight & Boba are the last two (either order) at 2.0x.
  const w = { coins: 450, races: 0, wins: 0, history: [] };
  const payout = derby.derbyBottom2Payout_(50, H, byId("midnight"), byId("boba"));
  assert.equal(payout, 50 * 2.0);
  const win = derby.derbySettleBet_(w, { market: "bottom", key: "5-6" }, 50, order, C);
  assert.equal(win.matched, true);
  assert.equal(win.push, false);
  assert.equal(win.won, true);
  assert.equal(win.payout, payout);
  assert.equal(win.net, payout - 50);
  assert.equal(w.coins, 450 + payout);
  assert.equal(w.wins, 1);
  assert.equal(win.bottom2, "5-6");
  assert.equal(win.secondLastId, "midnight");
  assert.equal(win.lastId, "boba");
  assert.deepEqual(w.history, ["Mochi & Pepper"]);

  // Win: the same pair in the opposite finishing order (Boba 2nd last, Midnight last) still matches.
  const w2 = { coins: 450, races: 0, wins: 0, history: [] };
  const win2 = derby.derbySettleBet_(w2, { market: "bottom", key: "5-6" }, 50,
    ["mochi", "pepper", "biscuit", "noodle", "boba", "midnight"], C);
  assert.equal(win2.won, true);
  assert.equal(win2.payout, payout);

  // Loss: picked Mochi & Pepper, but Midnight & Boba are the bottom two.
  const l = { coins: 450, races: 0, wins: 0, history: [] };
  const lose = derby.derbySettleBet_(l, { market: "bottom", key: "1-2" }, 50, order, C);
  assert.equal(lose.matched, false);
  assert.equal(lose.push, false);
  assert.equal(lose.won, false);
  assert.equal(lose.payout, 0);
  assert.equal(lose.net, -50);
  assert.equal(l.coins, 450);
  assert.equal(l.wins, 0);

  // Push: a matched bottom-two bet whose rounded return is no better than the stake just
  // returns the stake (low-RTP config so the favourite prices at or under even money).
  const lowCfg = Object.assign({}, C, { rtp: 0.4 });
  const p = { coins: 475, races: 0, wins: 0, history: [] };
  const push = derby.derbySettleBet_(p, { market: "bottom", key: "5-6" }, 25, order, lowCfg);
  assert.equal(push.matched, true);
  assert.equal(push.push, true);
  assert.equal(push.won, false);
  assert.equal(push.payout, 25);
  assert.equal(push.net, 0);
  assert.equal(p.coins, 500);
  assert.equal(p.races, 1);
  assert.equal(p.wins, 0);

  // Settling against a shuffled cast uses that cast's numbers for both markets and history names.
  const cast = derby.derbyShuffleCast_(null, prng(99));
  const castOrder = [cast[0].id, cast[1].id, cast[2].id, cast[3].id, cast[4].id, cast[5].id];
  const s = { coins: 475, races: 0, wins: 0, history: [] };
  const res = derby.derbySettleBet_(s, { market: "pair", key: "1-2" }, 25, castOrder, C, null, cast);
  assert.equal(res.won, true);
  assert.equal(s.history[0], cast[0].name + " & " + cast[1].name);
  const sb = { coins: 475, races: 0, wins: 0, history: [] };
  const bottomKey = derby.derbyPairKey_(cast, cast[4], cast[5]);
  const resB = derby.derbySettleBet_(sb, { market: "bottom", key: bottomKey }, 25, castOrder, C, null, cast);
  assert.equal(resB.won, true);
  assert.equal(resB.bottom2, bottomKey);
  assert.equal(sb.history[0], cast[0].name + " & " + cast[1].name);
});

check("history migrates old number pairs once to racer names", () => {
  const migrated = derby.derbyMigrateHistory_(["1-2", "3-4", "5-6", "Mochi & Pepper", "9-9", "", 42]);
  assert.deepEqual(migrated, ["Mochi & Pepper", "Biscuit & Noodle", "Midnight & Boba", "Mochi & Pepper"]);
  assert.deepEqual(derby.derbyMigrateHistory_(["6-1"]), ["Mochi & Boba"]);
  const long = derby.derbyMigrateHistory_(["1-2", "1-2", "1-2", "1-2", "1-2", "1-2", "1-2"]);
  assert.equal(long.length, C.historySize);
  assert.deepEqual(derby.derbyMigrateHistory_(null), []);
});

check("fresh rounds shuffle the roster into new numbers without changing odds", () => {
  const rnd = prng(5150);
  for (let k = 0; k < 50; k++) {
    const cast = derby.derbyShuffleCast_(null, rnd);
    assert.deepEqual(cast.map(h => h.id).sort(), ALL_IDS.slice().sort());
  }
  // With the same random stream, a shuffle that matches the previous cast still changes order.
  const fixed = () => 0.5;
  const a = derby.derbyShuffleCast_(null, fixed);
  const b = derby.derbyShuffleCast_(a, fixed);
  assert.notDeepEqual(b.map(h => h.id), a.map(h => h.id));
  // Top-two and bottom-two odds follow the racer, not the slot.
  const cast = derby.derbyShuffleCast_(null, prng(7));
  for (let i = 0; i < H.length; i++) {
    for (let j = i + 1; j < H.length; j++) {
      assert.ok(Math.abs(derby.derbyBottom2Odds_(cast, H[i], H[j]) - derby.derbyBottom2Odds_(H, H[i], H[j])) < 1e-12);
    }
  }
  const mochi = byId("mochi"), pepper = byId("pepper");
  assert.ok(Math.abs(derby.derbyPairOdds_(cast, mochi, pepper) - derby.derbyPairOdds_(H, mochi, pepper)) < 1e-12);
  assert.equal(derby.derbyPairKey_(cast, cast[0], cast[1]), "1-2");
});

check("camera pass stays straight outside mid-race, stays subtle, and its zoom hides the tilted corners", () => {
  for (const p of [0, 0.1, 0.3, 0.4, 0.449, 0.851, 0.9, 1]) {
    const pose = derby.derbyCamPose_(p);
    assert.deepEqual(pose, { r: 0, y: 0, s: 1 }, "straight at camP " + p);
  }
  let maxR = 0, maxY = 0, maxS = 1;
  for (let i = 0; i <= 400; i++) {
    const p = i / 400;
    const { r, y, s } = derby.derbyCamPose_(p);
    maxR = Math.max(maxR, Math.abs(r));
    maxY = Math.max(maxY, Math.abs(y));
    maxS = Math.max(maxS, s);
    assert.ok(s >= 1, "zoom never shrinks the world");
    // Widest track card is 560px x 252px; rotating about the centre lifts the corner by sin(r) * 280.
    const lift = Math.abs(Math.sin(r * Math.PI / 180)) * 280 + Math.abs(y);
    assert.ok(lift <= (s - 1) * (252 / 2) + 0.01, "corners stay covered at camP " + p.toFixed(3) + " (lift " + lift.toFixed(2) + ", overscan " + ((s - 1) * 126).toFixed(2) + ")");
  }
  assert.ok(maxR > 0.4 && maxR <= 1.2, "lean peaks gently at " + maxR.toFixed(2) + " deg");
  assert.ok(maxY > 0.5 && maxY <= 2, "lift peaks gently at " + maxY.toFixed(2) + " px");
  assert.ok(maxS > 1.02 && maxS <= 1.07, "overscan peaks at " + maxS.toFixed(3));
});

if (failed) {
  console.error("\n" + failed + " Paw Derby check(s) failed.");
  process.exit(1);
}
console.log("\nAll Paw Derby checks passed.");
