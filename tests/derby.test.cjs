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
  assert.equal(C.raceDurationMs, 25000);
  assert.equal(C.historySize, 5);
  assert.equal(C.horses.length, 6);
  assert.equal(C.horses.reduce((s, h) => s + h.weight, 0), 104);
  assert.ok(C.rtp >= 0.92 && C.rtp <= 0.95);
  const species = H.map(h => h.species).sort();
  assert.deepEqual(species, ["cat", "dog", "horse", "rabbit", "snake", "tortoise"]);
  for (const h of H) {
    assert.ok(h.id && h.name && h.speciesName && h.icon);
    assert.ok(/^#[0-9a-f]{6}$/i.test(h.color) && /^#[0-9a-f]{6}$/i.test(h.accent) && /^#[0-9a-f]{6}$/i.test(h.detail));
    assert.ok(h.weight > 0);
  }
  // Natural coats: pale rabbits/cats get dark header ink, darker coats get white ink.
  assert.equal(derby.derbyInkFor_(byId("biscuit").color), "#172033");
  assert.equal(derby.derbyInkFor_(byId("noodle").color), "#172033");
  for (const id of ["mochi", "pepper", "midnight", "boba"]) assert.equal(derby.derbyInkFor_(byId(id).color), "#ffffff");
  // Heavier (faster) animals are listed first; the tortoise has a small non-zero weight (4) so
  // biome boosts and penalties actually move its odds, while it remains the heaviest longshot.
  for (let i = 1; i < H.length; i++) assert.ok(H[i - 1].weight >= H[i].weight);
  assert.equal(byId("boba").weight, 4);
  assert.deepEqual(H.map(h => h.weight), [32, 25, 21, 14, 8, 4]);
});

check("biomes match the agreed modifier table and roll fairly", () => {
  const B = derby.DERBY_BIOMES;
  assert.deepEqual(derby.DERBY_BIOME_ORDER, ["meadow", "japan", "usa", "india", "australia", "brazil"]);
  const expect = {
    meadow: { horse: 1, dog: 1, rabbit: 1, cat: 1, snake: 1, tortoise: 1 },
    japan: { horse: 0.8, dog: 0.8, rabbit: 1.25, cat: 2, snake: 0.8, tortoise: 0.8 },
    usa: { horse: 1.25, dog: 0.8, rabbit: 1, cat: 1, snake: 1.5, tortoise: 2.5 },
    india: { horse: 0.8, dog: 1, rabbit: 0.8, cat: 0.8, snake: 2.5, tortoise: 1.25 },
    australia: { horse: 0.8, dog: 1.5, rabbit: 1.25, cat: 0.8, snake: 0.8, tortoise: 0.8 },
    brazil: { horse: 0.8, dog: 0.8, rabbit: 0.8, cat: 1.75, snake: 1.5, tortoise: 2.5 }
  };
  for (const id of derby.DERBY_BIOME_ORDER) {
    assert.ok(B[id] && B[id].name && B[id].icon, id);
    assert.deepEqual(B[id].mods, expect[id], id);
  }
  // Effective weights per biome: base (32,25,21,14,8,4) x biome multiplier.
  const w = id => derby.derbyFormBaseWeights_(H, null, id);
  const approx = (got, want) => {
    assert.equal(got.length, want.length);
    for (let i = 0; i < want.length; i++) assert.ok(Math.abs(got[i] - want[i]) < 1e-9, "weight " + i + ": " + got[i] + " vs " + want[i]);
  };
  approx(w("meadow"), [32, 25, 21, 14, 8, 4]);
  approx(w("japan"), [25.6, 20, 26.25, 28, 6.4, 3.2]); // cat specialist x2.0 -> 28 (new favourite)
  approx(w("usa"), [40, 20, 21, 14, 12, 10]); // tortoise specialist x2.5 -> 10, rattler x1.5 -> 12
  approx(w("india"), [25.6, 25, 16.8, 11.2, 20, 5]); // cobra specialist x2.5 -> 20
  approx(w("australia"), [25.6, 37.5, 26.25, 11.2, 6.4, 3.2]);
  approx(w("brazil"), [25.6, 20, 16.8, 24.5, 12, 10]);
  // Win shares: USA lifts Boba to 10/117 = 8.5%.
  const usa = w("usa"), total = usa.reduce((s, x) => s + x, 0);
  assert.equal(total, 117);
  assert.ok(Math.abs(usa[5] / total - 10 / 117) < 1e-12);
  // Every biome boosts at least two species and the tortoise bonus is a true specialist x2.5.
  for (const id of derby.DERBY_BIOME_ORDER) {
    const mods = Object.values(B[id].mods);
    assert.ok(mods.filter(m => m > 1).length >= 2 || id === "meadow", id);
    assert.ok(mods.every(m => m > 0), id);
  }
  assert.equal(derby.derbyBiomeMod_(byId("boba"), "usa"), 2.5);
  assert.equal(derby.derbyBiomeMod_(byId("boba"), "japan"), 0.8);
  assert.equal(derby.derbyBiome_("nope").id, "meadow");
  // Roll mapping: uniform over the six biomes, deterministic from the random draw.
  assert.equal(derby.derbyRollBiome_(() => 0), "meadow");
  assert.equal(derby.derbyRollBiome_(() => 0.2), "japan");
  assert.equal(derby.derbyRollBiome_(() => 0.4), "usa");
  assert.equal(derby.derbyRollBiome_(() => 0.5), "india");
  assert.equal(derby.derbyRollBiome_(() => 0.7), "australia");
  assert.equal(derby.derbyRollBiome_(() => 0.9999), "brazil");
  // Passing the previous biome as `avoid` excludes it, so New Odds always changes the track.
  for (const prev of derby.DERBY_BIOME_ORDER) {
    const pool = derby.DERBY_BIOME_ORDER.filter(id => id !== prev);
    assert.equal(pool.length, 5);
    assert.equal(derby.derbyRollBiome_(() => 0, prev), pool[0]);
    assert.equal(derby.derbyRollBiome_(() => 0.9999, prev), pool[4]);
    for (let i = 0; i < 50; i++) assert.notEqual(derby.derbyRollBiome_(prng(prev.length * 97 + i), prev), prev);
  }
  // An unknown/absent avoid value falls back to the full six-biome pool.
  assert.equal(derby.derbyRollBiome_(() => 0.5, "nope"), "india");
  const rnd = prng(31337);
  const counts = {};
  for (let k = 0; k < 20000; k++) { const b = derby.derbyRollBiome_(rnd); counts[b] = (counts[b] || 0) + 1; }
  for (const id of derby.DERBY_BIOME_ORDER) assert.ok(Math.abs(counts[id] / 20000 - 1 / 6) < 0.015, id + " " + counts[id]);
  // Biome multipliers change the odds board (Boba is a much shorter longshot on the USA track).
  const pairMeadow = derby.derbyPairOdds_(H, byId("mochi"), byId("boba"), C.rtp, null, "meadow");
  const pairUsa = derby.derbyPairOdds_(H, byId("mochi"), byId("boba"), C.rtp, null, "usa");
  assert.ok(pairUsa < pairMeadow * 0.6, "USA shortens Boba's odds: " + pairUsa + " vs " + pairMeadow);
  const botMeadow = derby.derbyBottom2Odds_(H, byId("midnight"), byId("boba"), C.rtp, null, "meadow");
  const botUsa = derby.derbyBottom2Odds_(H, byId("midnight"), byId("boba"), C.rtp, null, "usa");
  assert.ok(botUsa > botMeadow * 1.4, "USA makes Boba-last less likely: " + botUsa + " vs " + botMeadow);
  // Settlement prices the win using the round's biome, not the Meadow board.
  const sb = { coins: 450, races: 0, wins: 0, history: [] };
  const orderB = ["mochi", "pepper", "biscuit", "noodle", "midnight", "boba"]; // bottom two 5-6
  const settledUsa = derby.derbySettleBet_(sb, { market: "bottom", key: "5-6" }, 50, orderB, C, null, H, "usa");
  assert.equal(settledUsa.payout, derby.derbyBottom2Payout_(50, H, byId("midnight"), byId("boba"), C.rtp, null, "usa"));
  assert.notEqual(settledUsa.payout, derby.derbyBottom2Payout_(50, H, byId("midnight"), byId("boba"), C.rtp, null, "meadow"));
  // Every biome prices both markets at ~94% RTP and sums to 1.
  for (const biome of derby.DERBY_BIOME_ORDER) {
    let sumTop = 0, sumBot = 0;
    for (let i = 0; i < H.length; i++) {
      for (let j = i + 1; j < H.length; j++) {
        const a = H[i], b = H[j];
        const pt = derby.derbyPairProb_(H, a, b, null, null, biome);
        const pb = derby.derbyBottom2Prob_(H, a, b, null, null, biome);
        assert.ok(pt > 0 && pt < 1 && pb > 0 && pb <= 1, biome + " " + a.id + "-" + b.id);
        sumTop += pt; sumBot += pb;
        for (const stake of C.stakes) {
          const rt = (pt * derby.derbyPairPayout_(stake, H, a, b, C.rtp, null, biome)) / stake;
          const rb = (pb * derby.derbyBottom2Payout_(stake, H, a, b, C.rtp, null, biome)) / stake;
          assert.ok(rt > 0.925 && rt < 0.955, biome + " top " + a.id + "+" + b.id + " RTP=" + rt);
          assert.ok(rb > 0.9 && rb < 0.97, biome + " bottom " + a.id + "+" + b.id + " RTP=" + rb);
        }
      }
    }
    assert.ok(Math.abs(sumTop - 1) < 1e-9, biome + " top sum " + sumTop);
    assert.ok(Math.abs(sumBot - 1) < 1e-9, biome + " bottom sum " + sumBot);
  }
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

check("accident config and scenario probabilities are sane (74% clean on Meadow / 26% one accident)", () => {
  assert.equal(E.cleanChance, 0.70); // base fallback; Meadow overrides to 0.74 via biomeEvents
  assert.deepEqual(derby.DERBY_ACCIDENT_TYPES, ["jet", "legs", "chase", "superjump", "explosion", "buck", "fight", "rabbitStop", "mouse", "fetch", "quake", "hurricane", "tornado", "flood", "storm", "bees", "cone", "cactus", "rockfall", "ice", "mud"]);
  for (const k of derby.DERBY_ACCIDENT_TYPES) assert.ok(E.accidentWeights[k] > 0, k);
  const prof = derby.derbyBiomeEventProfile_("meadow");
  assert.equal(prof.cleanChance, 0.74);
  // Signature hazards never happen on Meadow (their profile weights are zero).
  for (const k of derby.DERBY_SIGNATURE_TYPES) assert.equal(prof.weights[k], 0, k);
  assert.ok(E.jetWeight > byId("boba").weight);
  assert.ok(E.legsWeight > byId("midnight").weight);
  assert.ok(E.chaseRabbitWeight > byId("biscuit").weight);
  assert.ok(E.chaseDogWeight < byId("pepper").weight);
  assert.ok(E.superJumpWeight > byId("biscuit").weight);
  const list = derby.derbyScenarios_(H);
  assert.equal(list.length, 171); // clean + 9 single accidents + 6 explosion + 57 quake + 1 hurricane + 6 tornado + 57 flood + 22 storm + 6 bees + 6 cone
  const sum = list.reduce((s, x) => s + x.prob, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9, "scenario sum " + sum);
  const clean = list.filter(s => s.type === "clean");
  assert.equal(clean.length, 1);
  assert.ok(Math.abs(clean[0].prob - 0.74) < 1e-9);
  assert.deepEqual(clean[0].weights, H.map(h => h.weight));
  assert.deepEqual(clean[0].dnf, []);
  const accidents = list.filter(s => s.type !== "clean");
  assert.ok(Math.abs(accidents.reduce((s, x) => s + x.prob, 0) - 0.26) < 1e-9);
  assert.equal(list.filter(s => s.type === "explosion").length, 6);
  // Every scenario leaves at least two runners able to finish, and each type's total probability
  // matches its Meadow-profile accident weight share.
  for (const sc of list) assert.ok(H.length - (sc.dnf || []).length >= 2, sc.type + " leaves <2 finishers");
  for (const k of derby.DERBY_ACCIDENT_TYPES) {
    const got = accidents.filter(s => s.type === k).reduce((s, x) => s + x.prob, 0);
    const want = 0.26 * prof.weights[k] / prof.totalWeight;
    assert.ok(Math.abs(got - want) < 1e-9, k + " share " + got + " vs " + want);
  }
  assert.equal(list.filter(s => s.type === "quake").length, 57);
  assert.equal(list.filter(s => s.type === "flood").length, 57);
  assert.equal(list.filter(s => s.type === "storm").length, 22);
  assert.equal(list.filter(s => s.type === "tornado").length, 6);
  assert.equal(list.filter(s => s.type === "bees").length, 6);
  assert.equal(list.filter(s => s.type === "cone").length, 6);
  assert.equal(list.filter(s => s.type === "hurricane").length, 1);
  // Sampling: roll values map to clean or one accident type.
  const quiet = derby.derbyScenario_(H, () => 0.5);
  assert.equal(quiet.type, "clean");
  assert.deepEqual(quiet.dnf, []);
  assert.deepEqual(quiet.weights, H.map(h => h.weight));
  const rollFor = type => {
    // Default (no `ev`) sampling uses the Meadow biome profile.
    let cum = prof.cleanChance;
    for (const k of derby.DERBY_ACCIDENT_TYPES) {
      const p = (1 - prof.cleanChance) * prof.weights[k] / prof.totalWeight;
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
  const exNum = Math.floor(rollFor("explosion") * 6) + 1; // target from the next random draw (floor(roll * 6) + 1)
  assert.equal(boom.explodedNum, exNum);
  assert.equal(boom.weights[exNum - 1], 0);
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
  // Disasters sample from their weighted subset distributions (one extra draw after the type roll).
  const seq = type => { const vals = [rollFor(type), 0.5]; let k = 0; return derby.derbyScenario_(H, () => vals[Math.min(k++, vals.length - 1)]); };
  const hurricane = seq("hurricane");
  assert.equal(hurricane.type, "hurricane");
  assert.deepEqual(hurricane.dnf, []);
  assert.deepEqual(hurricane.weights, H.map((h, i) => H.map(x => x.weight)[i] * E.hurricaneMods[h.species]));
  assert.equal(hurricane.weights[2], 21 * 0.55); // rabbit x0.55
  assert.equal(hurricane.weights[3], 14 * 0.55); // cat x0.55
  assert.equal(hurricane.weights[0], 32 * 1.05); // horse hunkers down x1.05
  const bees = seq("bees");
  assert.equal(bees.type, "bees");
  assert.deepEqual(bees.dnf, []);
  assert.equal(bees.beeNum, 4); // floor(0.5 * 6) + 1
  assert.equal(bees.weights[3], E.beeBoostWeight);
  assert.deepEqual(bees.weights.filter((w, i) => i !== 3), [32, 25, 21, 8, 4]);
  // Cone trip: no DNF; the tripped runner's finish weight is scaled by the cone penalty.
  const cone = seq("cone");
  assert.equal(cone.type, "cone");
  assert.deepEqual(cone.dnf, []);
  assert.equal(cone.targetNum, 4);
  assert.equal(cone.weights[3], 14 * E.coneTrip.weightMod); // noodle x0.55
  assert.deepEqual(cone.weights.filter((w, i) => i !== 3), [32, 25, 21, 8, 4]);
  const tornado = seq("tornado");
  assert.equal(tornado.type, "tornado");
  assert.equal(tornado.dnf[0], 0); // Meadow leader is Mochi (highest weight)
  assert.ok(tornado.dnf.length >= 1 && tornado.dnf.length <= 2);
  for (const i of tornado.dnf) assert.equal(tornado.weights[i], 0);
  const quake = seq("quake");
  assert.equal(quake.type, "quake");
  assert.ok(quake.dnf.length <= 4);
  assert.equal(quake.dnf.length, (quake.weights.filter(w => w === 0)).length);
  const storm = seq("storm");
  assert.equal(storm.type, "storm");
  assert.ok(storm.dnf.length <= E.storm.maxStruck);
  for (const i of storm.dnf) assert.equal(storm.weights[i], 0);
  const flood = seq("flood");
  assert.equal(flood.type, "flood");
  assert.ok(H.length - flood.dnf.length >= 2);
});

check("disaster probability helpers are exact and respond to biome weights", () => {
  const wMeadow = derby.derbyFormBaseWeights_(H, null, "meadow");
  // Quake: slow runners have higher fall chances; a fast favourite sits on the floor.
  const qp = derby.derbyQuakeFallProbs_(wMeadow);
  assert.ok(Math.abs(qp[0] - E.quake.floor) < 1e-9, "fastest hits the floor " + qp[0]);
  for (let i = 1; i < qp.length; i++) assert.ok(qp[i] >= qp[i - 1] - 1e-12, "slower runners are more at risk");
  assert.ok(qp[5] > qp[4] && qp[5] <= E.quake.cap);
  // Biome synergy: USA lifts Boba from 4 to 10 weight, lowering its quake fall chance.
  const wUsa = derby.derbyFormBaseWeights_(H, null, "usa");
  const qUsa = derby.derbyQuakeFallProbs_(wUsa);
  assert.ok(qUsa[5] < qp[5] - 0.05, "USA tortoise is safer in a quake: " + qUsa[5] + " vs " + qp[5]);
  assert.ok(qUsa[5] >= qUsa[4] && qUsa[5] - qUsa[4] < 0.06, "USA Boba is close to Midnight's risk (10 vs 12 weight)");
  const qSubs = derby.derbyQuakeSubsets_(wMeadow);
  assert.equal(qSubs.length, 57);
  assert.ok(Math.abs(qSubs.reduce((s, x) => s + x.prob, 0) - 1) < 1e-9);
  for (const s of qSubs) assert.ok(H.length - s.dnf.length >= 2);
  // Flood: swimmers (dog, snake, tortoise) are safer than their raw speed alone would suggest.
  const fp = derby.derbyFloodSweepProbs_(H, wMeadow);
  assert.ok(fp[1] < fp[2], "dog is safer than the rabbit on speed and swimming");
  assert.ok(fp[4] < fp[3], "snake is safer than the cat on speed and swimming");
  assert.ok(fp[5] < fp[3], "tortoise handles water better than the cat");
  // Swimmers are below their speed-only sweep chance; water-haters are above it.
  const rawFlood = (share) => Math.max(E.flood.floor, Math.min(E.flood.cap, (E.flood.threshold - share) * E.flood.slope));
  const shares = wMeadow.map(x => x / wMeadow.reduce((s, y) => s + y, 0));
  for (const [i, sp] of [[1, "dog"], [4, "snake"], [5, "tortoise"]]) assert.ok(fp[i] < rawFlood(shares[i]), sp + " swimmer factor should reduce risk");
  for (const [i, sp] of [[2, "rabbit"], [3, "cat"], [0, "horse"]]) assert.ok(fp[i] > rawFlood(shares[i]), sp + " water-avoider factor should raise risk");
  const fSubs = derby.derbyFloodSubsets_(H, wMeadow);
  assert.equal(fSubs.length, 57);
  assert.ok(Math.abs(fSubs.reduce((s, x) => s + x.prob, 0) - 1) < 1e-9);
  // Storm: pure luck, at most 2 struck, conditioned distribution over subsets of size 0-2.
  const sSubs = derby.derbyStormSubsets_(H.length);
  assert.equal(sSubs.length, 22); // C(6,0)+C(6,1)+C(6,2)
  assert.ok(Math.abs(sSubs.reduce((s, x) => s + x.prob, 0) - 1) < 1e-9);
  assert.ok(sSubs.every(s => s.dnf.length <= E.storm.maxStruck));
  assert.ok(Math.abs(sSubs.filter(s => s.dnf.length === 1)[0].prob - sSubs.filter(s => s.dnf.length === 1)[1].prob) < 1e-12);
  // Tornado: snatches the highest-weight runner; Australia makes the dog the leader, not the horse.
  assert.equal(derby.derbyTornadoLeadIdx_(wMeadow), 0);
  const wAus = derby.derbyFormBaseWeights_(H, null, "australia");
  assert.equal(derby.derbyTornadoLeadIdx_(wAus), 1);
  const tMeadow = derby.derbyTornadoSubsets_(H.length, wMeadow);
  assert.equal(tMeadow.length, 6);
  assert.equal(tMeadow[0].dnf[0], 0);
  assert.ok(Math.abs(tMeadow[0].prob - (1 - E.tornadoExtraChance)) < 1e-12);
  assert.ok(Math.abs(tMeadow.reduce((s, x) => s + x.prob, 0) - 1) < 1e-9);
  assert.ok(tMeadow.slice(1).every(s => s.dnf.length === 2 && s.dnf[0] === 0));
});

check("disaster simulation matches the analytic scenario distribution", () => {
  const rnd = prng(987654);
  const N = 30000;
  const counts = {};
  let cleanCount = 0;
  for (let k = 0; k < N; k++) {
    const sc = derby.derbyScenario_(H, rnd);
    if (sc.type === "clean") cleanCount++;
    counts[sc.type] = (counts[sc.type] || 0) + 1;
    const order = derby.derbyFinishOrder_(H, rnd, sc.weights);
    const dnf = new Set(sc.dnf || []);
    const finishers = order.filter(h => !dnf.has(H.indexOf(h)));
    assert.ok(finishers.length >= 2, sc.type + " left " + finishers.length + " finishers");
  }
  const prof = derby.derbyBiomeEventProfile_("meadow");
  assert.ok(Math.abs(cleanCount / N - prof.cleanChance) < 0.015);
  for (const k of derby.DERBY_ACCIDENT_TYPES) {
    const want = (1 - prof.cleanChance) * prof.weights[k] / prof.totalWeight;
    const got = (counts[k] || 0) / N;
    assert.ok(Math.abs(got - want) < 0.006, k + " simulated=" + got.toFixed(4) + " expected=" + want.toFixed(4));
  }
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
  assert.equal(derby.derbyPairPayout_(10, H, byId("mochi"), byId("pepper")), 51);
  assert.equal(derby.derbyPairPayout_(25, H, byId("mochi"), byId("pepper")), 127);
  assert.equal(derby.derbyPairPayout_(10, H, byId("midnight"), byId("boba")), 1140);
  assert.equal(derby.derbyPairPayout_(100, H, byId("midnight"), byId("boba")), 11400);
  // With its base weight of 4 the tortoise can place top two on speed alone (no jet needed),
  // though it is still the rank outsider; the jet still makes it much likelier.
  const cleanOnly = Object.assign({}, E, { cleanChance: 1 });
  assert.ok(derby.derbyPairProb_(H, H[0], byId("boba"), cleanOnly) > 0.02);
  assert.ok(derby.derbyPairProb_(H, byId("midnight"), byId("boba"), cleanOnly) > 0);
  assert.ok(derby.derbyPairProb_(H, H[0], byId("boba")) > derby.derbyPairProb_(H, H[0], byId("boba"), cleanOnly));
});

check("per-race form changes the odds board while keeping 70% clean and ~94% RTP", () => {
  const sw = C.formSwing;
  assert.ok(sw > 0 && sw < 0.5);
  const low = derby.derbyRollForm_(H, () => 0);
  const high = derby.derbyRollForm_(H, () => 0.999999);
  assert.equal(low.length, H.length);
  for (let i = 0; i < H.length; i++) {
    // Every runner now has a positive base weight (the tortoise is 4), so form applies to all.
    assert.ok(Math.abs(low[i] - (1 - sw)) < 1e-9);
    assert.ok(high[i] > 1 + sw - 0.001 && high[i] <= 1 + sw + 1e-6);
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
  assert.ok(Math.abs(cleanCount / N - 0.74) < 0.02);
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

check("finish order samples weighted without replacement; slowest runner trails on base speed", () => {
  assert.deepEqual(derby.derbyFinishOrder_(H, () => 0).map(h => h.id), ALL_IDS);
  const slowest = derby.derbyFinishOrder_(H, () => 0.9999).map(h => h.id);
  assert.deepEqual(slowest, ["boba", "midnight", "noodle", "biscuit", "pepper", "mochi"]);
  const equal = derby.derbyFinishOrder_(H, () => 0.9999, [1, 1, 1, 1, 1, 1]).map(h => h.id);
  assert.deepEqual(equal, ALL_IDS.slice().reverse());
  const rnd = prng(12345);
  for (let k = 0; k < 200; k++) {
    const ord = derby.derbyFinishOrder_(H, rnd);
    assert.equal(ord.length, H.length);
    assert.equal(new Set(ord.map(h => h.id)).size, H.length);
  }
  // Zero-weight runners are only drawn once every positive-weight runner is gone.
  const mixed = derby.derbyFinishOrder_(H, () => 0.9999, [10, 10, 10, 10, 10, 0]);
  assert.equal(mixed[5].id, "boba");
});

check("simulated 70% clean / 30% accident races match the event-weighted pair odds", () => {
  const rnd = prng(20261220);
  const counts = {};
  const N = 40000;
  let cleanCount = 0, tortoiseTop2 = 0;
  for (let k = 0; k < N; k++) {
    const sc = derby.derbyScenario_(H, rnd);
    if (sc.type === "clean") cleanCount++;
    const order = derby.derbyFinishOrder_(H, rnd, sc.weights);
    const dnf = new Set(sc.dnf || []);
    const finishers = order.filter(h => !dnf.has(H.indexOf(h)));
    assert.ok(finishers.length >= 2);
    const key = derby.derbyPairKey_(H, finishers[0], finishers[1]);
    counts[key] = (counts[key] || 0) + 1;
    if (finishers[0].species === "tortoise" || finishers[1].species === "tortoise") tortoiseTop2++;
  }
  // With weight 4 the tortoise occasionally places top two on speed alone, and the jet/bees
  // events lift its overall top-two share to roughly a tenth of races (still a longshot).
  assert.ok(tortoiseTop2 / N > 0.03 && tortoiseTop2 / N < 0.16, "tortoise top-two share " + (tortoiseTop2 / N));
  const cleanShare = cleanCount / N;
  assert.ok(Math.abs(cleanShare - 0.74) < 0.015, "clean share " + cleanShare.toFixed(4));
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

check("race plan waits for every finisher to cross and gives photo finishes slow-mo", () => {
  const ids = ["pepper", "noodle", "biscuit", "mochi", "midnight", "boba"];
  const base = { pepper: 20000, noodle: 20200, biscuit: 20440, mochi: 20960, midnight: 21640, boba: 22500 };
  const normal = derby.derbyRacePlan_(base, ids, 20000, 1400);
  assert.equal(normal.photoFinish, false);
  assert.equal(normal.cutT, 22500 + 800); // result waits for the last finisher + 800ms full-cross settle
  const exitTail = Math.round(600 * (1 - 0.15)); // coast near the line, then sprint off
  assert.equal(normal.endT, 22500 + 1400 + exitTail + 250); // finishers keep coasting out behind the result
  assert.ok(normal.endT > normal.cutT);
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
  assert.equal(photo.cutT, 22500 + 800);
  assert.ok(photo.cutT > photo.slowEnd);
  assert.equal(photo.slowRate, 0.4);
  const slowWindowWall = (photo.slowEnd - photo.slowStart) / photo.slowRate;
  assert.ok(slowWindowWall < 4000, "photo-finish slow-motion window adds under 4s of wall time");
  assert.ok(photo.endT > photo.cutT);

  // Fight scenario leaves four finishers; the result still waits for the last of them.
  const four = derby.derbyRacePlan_({ a: 20000, b: 20120, c: 20440, d: 20960 }, ["a", "b", "c", "d"], 20000, 1400);
  assert.equal(four.cutT, 20960 + 800);
  assert.equal(four.photoFinish, true);
  assert.ok(four.endT >= four.cutT);
});

check("leader distance-to-go tracks the leading racer to the finish line", () => {
  assert.equal(derby.DERBY_RACE_METERS, 1000);
  const runners = [{ finish: 20000, time: 20000 }, { finish: 25000, time: 25000 }];
  assert.equal(derby.derbyLeaderDistanceM_(runners, 0), 1000);
  assert.equal(derby.derbyLeaderDistanceM_(runners, 5000), 750);
  assert.equal(derby.derbyLeaderDistanceM_(runners, 10000), 500);
  assert.equal(derby.derbyLeaderDistanceM_(runners, 15000), 250);
  assert.equal(derby.derbyLeaderDistanceM_(runners, 19000), 50);
  assert.equal(derby.derbyLeaderDistanceM_(runners, 20000), 0); // leader crosses the line
  assert.equal(derby.derbyLeaderDistanceM_(runners, 24000), 0); // stays at 0 while the field finishes
  // Uses whichever active racer is furthest ahead, ignores an out (crashed) runner.
  const withOut = [{ finish: 25000, time: 25000 }, { finish: 20000, time: 20000, exploded: true, eventAt: 1000 }];
  assert.equal(derby.derbyLeaderDistanceM_(withOut, 5000), 800); // active leader at 20% of 25s race
  assert.equal(derby.derbyLeaderDistanceM_(withOut, 10000), 600);
  // Rounds to the nearest 10 m and clamps to 0..total.
  assert.equal(derby.derbyLeaderDistanceM_([{ finish: 20000 }], 3333), 830);
  assert.equal(derby.derbyLeaderDistanceM_([], 5000), 1000);
  assert.equal(derby.derbyLeaderDistanceM_(runners, 5000, 400), 300);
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

check("event-line roulette config is sane for the 25s race", () => {
  const rv = C.reveal;
  assert.equal(rv.line, 0.32);
  assert.equal(rv.slowRate, 0.12);
  assert.equal(rv.spinMs, 1500);
  assert.equal(rv.holdMs, 1200);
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

check("cone trip stalls progress briefly then surges to the pre-rolled finish time", () => {
  const r = { finish: 20000, time: 20000, warp: false, eventAt: 0, paceA1: 0, paceA2: 0, tripAt: 12000, tripMs: 700 };
  assert.equal(derby.derbyRunnerProgress_(r, 0), 0);
  assert.equal(derby.derbyRunnerProgress_(r, 12000), 0.6); // continuous into the trip
  // During the stall the runner only creeps forward.
  const creep = derby.derbyRunnerProgress_(r, 12700) - derby.derbyRunnerProgress_(r, 12000);
  assert.ok(creep > 0 && creep < (700 / 20000) * 0.2, "creep " + creep);
  // After the stall the pace is faster than baseline so the same finish time is still hit.
  const postStep = derby.derbyRunnerProgress_(r, 16000) - derby.derbyRunnerProgress_(r, 15300);
  assert.ok(postStep > 700 / 20000, "surge faster than base pace");
  assert.equal(derby.derbyRunnerProgress_(r, 20000), 1);
  let prev = -1;
  for (let t = 0; t <= 20000; t += 25) {
    const p = derby.derbyRunnerProgress_(r, t);
    assert.ok(p >= prev, "monotonic at " + t);
    prev = p;
  }
  // Trigger-line inverse matches the drawn curve (the line is crossed before the trip).
  const cross = derby.derbyLineCrossMs_(r, 0.32);
  assert.ok(Math.abs(derby.derbyRunnerProgress_(r, cross) - 0.32) < 1e-6);
});

check("pacing profiles let clean runners catch up and overtake while final order stays fixed", () => {
  const P = C.pace;
  assert.ok(P.maxLead > 0 && P.maxRipple > 0);
  assert.ok(2 * Math.PI * P.maxLead + 4 * Math.PI * P.maxRipple < 1, "pacing slope stays positive");
  assert.deepEqual(derby.derbyRollPace_(() => 0), { a1: -P.maxLead, a2: -P.maxRipple });
  assert.deepEqual(derby.derbyRollPace_(() => 0.5), { a1: 0, a2: 0 });
  const hi = derby.derbyRollPace_(() => 0.999999);
  assert.ok(Math.abs(hi.a1 - P.maxLead) < 1e-4 && Math.abs(hi.a2 - P.maxRipple) < 1e-4);
  assert.equal(derby.derbyPacedProgress_(0, 0.02, 0.006), 0);
  assert.equal(derby.derbyPacedProgress_(1, 0.02, 0.006), 1);
  assert.equal(derby.derbyPacedProgress_(-1, 0.02, 0.006), 0);
  assert.equal(derby.derbyPacedProgress_(2, 0.02, 0.006), 1);
  // Strictly increasing across the whole parameter box (nobody ever runs backwards).
  for (const a1 of [-P.maxLead, 0, P.maxLead]) {
    for (const a2 of [-P.maxRipple, 0, P.maxRipple]) {
      let prev = -1;
      for (let s = 0; s <= 200; s++) {
        const p = derby.derbyPacedProgress_(s / 200, a1, a2);
        assert.ok(p > prev, "monotonic for " + a1 + "," + a2 + " at " + s);
        prev = p;
      }
    }
  }
  // Winner (finish 22000, goes out fast then fades) vs 2nd (finish 22132, hangs back then surges):
  // the 2nd-place runner can lead mid-race but is pipped at the line by the pre-rolled winner.
  const front = { horse: byId("mochi"), finish: 22000, time: 22000, warp: false, paceA1: P.maxLead, paceA2: 0 };
  const closer = { horse: byId("pepper"), finish: 22132, time: 22132, warp: false, paceA1: -P.maxLead, paceA2: 0 };
  const pFrontEarly = derby.derbyRunnerProgress_(front, 2000);
  const pCloserEarly = derby.derbyRunnerProgress_(closer, 2000);
  assert.ok(pFrontEarly > pCloserEarly, "front-runner leads the opening");
  const pFrontMid = derby.derbyRunnerProgress_(front, 20000);
  const pCloserMid = derby.derbyRunnerProgress_(closer, 20000);
  assert.ok(pCloserMid > pFrontMid, "closer catches up and overtakes before the line");
  // Progress dots follow the same curve, so the running order really changes hands.
  const early = derby.derbyProgressState_([front, closer], 2000).active;
  const mid = derby.derbyProgressState_([front, closer], 20000).active;
  assert.deepEqual(early, ["mochi", "pepper"]);
  assert.deepEqual(mid, ["pepper", "mochi"]);
  // At the winner's finish time it is back ahead; every runner still hits 1 exactly at its own finish.
  assert.equal(derby.derbyRunnerProgress_(front, 22000), 1);
  assert.ok(derby.derbyRunnerProgress_(closer, 22000) < 1, "closer has not crossed yet at the winner's finish");
  assert.equal(derby.derbyRunnerProgress_(closer, 22132), 1);
  // Trigger-line crossings stay exact for paced curves (bisection inverse).
  for (const runner of [front, closer]) {
    for (const L of [0.1, 0.32, 0.5, 0.8]) {
      const at = derby.derbyLineCrossMs_(runner, L);
      assert.ok(at > 0 && at < runner.finish);
      assert.ok(Math.abs(derby.derbyRunnerProgress_(runner, at) - L) < 1e-6, "line " + L + " crossing");
    }
  }
  // Randomised check: across many clean six-runner races with random pacing, no later finisher is
  // ever ahead at an earlier finisher's wire time.
  const rnd = prng(2027);
  for (let k = 0; k < 200; k++) {
    const runners = [];
    for (let i = 0; i < H.length; i++) {
      const fin = 22000 * (1 + i * 0.012) + (i ? rnd() * 30 : 0);
      const pace = derby.derbyRollPace_(rnd);
      runners.push({ horse: H[i], finish: fin, time: fin, warp: false, paceA1: pace.a1, paceA2: pace.a2 });
    }
    for (let i = 0; i < runners.length; i++) {
      for (let j = i + 1; j < runners.length; j++) {
        assert.ok(derby.derbyRunnerProgress_(runners[i], runners[i].finish) >
          derby.derbyRunnerProgress_(runners[j], runners[i].finish), "final order preserved");
      }
    }
    const sorted = runners.slice().sort((a, b) => a.finish - b.finish);
    for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i - 1].finish < sorted[i].finish);
  }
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
    ["fetch", { type: "fetch" }, "Pepper chases the ball!"],
    ["quake", { type: "quake" }, "Cracks split the track!"],
    ["hurricane", { type: "hurricane" }, "Headwinds hit the pack!"],
    ["tornado", { type: "tornado", dnf: [2] }, "Biscuit gets swept up!"],
    ["flood", { type: "flood" }, "A wall of water sweeps in!"],
    ["storm", { type: "storm", dnf: [1, 3] }, "Pepper & Noodle are struck!"],
    ["storm", { type: "storm", dnf: [0] }, "Mochi is struck!"],
    ["bees", { type: "bees", beeNum: 4 }, "Bees sting Noodle — off they bolt!"],
    ["cactus", { type: "cactus", targetNum: 2 }, "Pepper backed into a cactus!"],
    ["rockfall", { type: "rockfall", dnf: [2] }, "Biscuit gets flattened!"],
    ["rockfall", { type: "rockfall", dnf: [0, 4] }, "Mochi & Midnight flattened!"],
    ["ice", { type: "ice", dnf: [3] }, "Noodle slides out of control!"],
    ["ice", { type: "ice", dnf: [1, 5] }, "Pepper & Boba slide out!"],
    ["mud", { type: "mud", targetNum: 6 }, "Boba sank into a mud pit!"]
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
  const stormNone = derby.derbyRevealOutcome_(H, { type: "storm", dnf: [] });
  assert.equal(stormNone.sub, "Lightning strikes the track!");
  const tornadoNone = derby.derbyRevealOutcome_(H, { type: "tornado" });
  assert.equal(tornadoNone.sub, "The front-runner gets swept up!");
  assert.equal(derby.derbyRevealOutcome_(H, { type: "rockfall", dnf: [] }).sub, "Boulders tumble down the track!");
  assert.equal(derby.derbyRevealOutcome_(H, { type: "ice", dnf: [] }).sub, "Watch that ice!");
  // Missing targetNum defaults to runner 1 (same convention as explosion).
  assert.equal(derby.derbyRevealOutcome_(H, { type: "cactus" }).sub, "Mochi backed into a cactus!");
  assert.equal(derby.derbyRevealOutcome_(H, { type: "mud" }).sub, "Mochi sank into a mud pit!");
});

check("biome event profiles set clean chances, signature hazards and card decks per track", () => {
  const wantClean = { meadow: 0.74, japan: 0.61, usa: 0.70, india: 0.64, australia: 0.66, brazil: 0.66 };
  const sig = { meadow: "", japan: "ice", usa: "cactus", india: "mud", australia: "rockfall", brazil: "" };
  const counts = { meadow: 171, japan: 228, usa: 177, india: 177, australia: 213, brazil: 171 };
  for (const b of derby.DERBY_BIOME_ORDER) {
    const prof = derby.derbyBiomeEventProfile_(b);
    assert.equal(prof.cleanChance, wantClean[b], b + " clean chance");
    // Exactly one signature hazard, and only on its home biome.
    derby.DERBY_SIGNATURE_TYPES.forEach(k => {
      assert.equal(prof.weights[k] > 0, k === sig[b], b + " signature " + k);
    });
    const list = derby.derbyScenarios_(H, null, null, b);
    assert.equal(list.length, counts[b], b + " scenario count");
    assert.ok(Math.abs(list.reduce((s, x) => s + x.prob, 0) - 1) < 1e-9, b + " scenario sum");
    assert.ok(Math.abs(list.find(s => s.type === "clean").prob - wantClean[b]) < 1e-9, b + " clean prob");
    for (const sc of list) assert.ok(H.length - (sc.dnf || []).length >= 2, b + " " + sc.type + " leaves <2");
    // The roulette deck only holds cards possible on that track.
    const deck = derby.derbyRevealDeck_(b);
    derby.DERBY_SIGNATURE_TYPES.forEach(k => assert.equal(deck.indexOf(k) >= 0, k === sig[b], b + " deck " + k));
    for (const k of deck) assert.ok(derby.DERBY_ACCIDENT_TYPES.indexOf(k) >= 0 || k === "clean", b + " deck card " + k);
  }
  // Suppressed / boosted weights are applied on top of the base accident weights.
  const m = derby.derbyBiomeEventProfile_("meadow").weights;
  assert.equal(m.bees, E.accidentWeights.bees * 1.6);
  assert.equal(m.fetch, E.accidentWeights.fetch * 1.5);
  assert.equal(m.quake, E.accidentWeights.quake * 0.5);
  assert.equal(m.jet, E.accidentWeights.jet); // not listed -> x1
  const w = derby.derbyBiomeEventProfile_("india").weights;
  assert.equal(w.flood, E.accidentWeights.flood * 2.75);
  assert.equal(w.quake, E.accidentWeights.quake * 0.35); // soft mud absorbs quakes
  assert.equal(derby.derbyBiomeEventProfile_("australia").weights.quake, E.accidentWeights.quake * 2.0);
  assert.equal(derby.derbyBiomeEventProfile_("japan").weights.storm, E.accidentWeights.storm * 1.4);
  assert.equal(derby.derbyBiomeEventProfile_("usa").weights.tornado, E.accidentWeights.tornado * 1.5);
  assert.equal(derby.derbyBiomeEventProfile_("brazil").weights.flood, E.accidentWeights.flood * 1.8);
  // Custom event objects keep their exact supplied weights (no biome profile applied).
  const custom = Object.assign({}, E, { cleanChance: 0.5 });
  const cp = derby.derbyBiomeEventProfile_("japan", custom);
  assert.equal(cp.cleanChance, 0.5);
  assert.equal(cp.weights.ice, E.accidentWeights.ice);
  assert.equal(cp.weights.cactus, E.accidentWeights.cactus);
});

check("signature hazard helpers: rockfall cap, ice grip factors and exact subsets", () => {
  assert.deepEqual(derby.DERBY_SIGNATURE_TYPES, ["cactus", "rockfall", "ice", "mud"]);
  const w = derby.derbyFormBaseWeights_(H, null, "australia");
  const rp = derby.derbyRockfallFallProbs_(w);
  assert.ok(Math.abs(Math.min.apply(null, rp) - E.rockfall.floor) < 1e-9, "heaviest runner sits at the rockfall floor");
  // Risk falls with weight: a heavier runner (higher share) is never more at risk than a lighter one.
  for (let i = 0; i < H.length; i++) {
    for (let j = 0; j < H.length; j++) {
      if (w[i] > w[j] + 1e-9) assert.ok(rp[i] <= rp[j] + 1e-12, "speed ordering horse " + i + "/" + j);
    }
  }
  assert.ok(rp[1] < rp[2], "Aussie dog (37.5) is safer than rabbit (26.25)");
  assert.ok(rp[5] > rp[4] && rp[5] <= E.rockfall.cap);
  const rSubs = derby.derbyRockfallSubsets_(w);
  assert.ok(rSubs.length > 0 && rSubs.length < 57, "capped subsets");
  assert.ok(rSubs.every(s => s.dnf.length <= E.rockfall.maxDnf));
  assert.ok(Math.abs(rSubs.reduce((s, x) => s + x.prob, 0) - 1) < 1e-9);
  // Ice slide: grip-based; rabbit & dog are safest, horse/snake/tortoise worst.
  const ip = derby.derbyIceSlipProbs_(H);
  assert.ok(Math.abs(ip[2] - E.ice.baseChance * E.ice.speciesFactor.rabbit) < 1e-9);
  assert.ok(Math.abs(ip[1] - E.ice.baseChance * E.ice.speciesFactor.dog) < 1e-9);
  assert.ok(ip[2] < ip[1] && ip[1] < ip[3] && ip[3] < ip[0] && ip[0] < ip[4] && ip[4] < ip[5]);
  const iSubs = derby.derbyIceSubsets_(H);
  assert.equal(iSubs.length, 57);
  assert.ok(Math.abs(iSubs.reduce((s, x) => s + x.prob, 0) - 1) < 1e-9);
  // Signature target hazards only touch their chosen runner.
  const cactus = derby.derbyBuildScenario_(H, "cactus", 0, null, null, "usa", { targetNum: 4 });
  assert.equal(cactus.cactus, true);
  assert.deepEqual(cactus.dnf, [3]);
  assert.equal(cactus.targetNum, 4);
  assert.equal(cactus.weights[3], 0);
  assert.ok(cactus.weights[0] > 0);
  const mud = derby.derbyBuildScenario_(H, "mud", 0, null, null, "india", { targetNum: 6 });
  assert.equal(mud.mud, true);
  assert.deepEqual(mud.dnf, [5]);
  assert.equal(mud.targetNum, 6);
  // Sampling a signature target consumes one extra draw like bees.
  const prof = derby.derbyBiomeEventProfile_("usa");
  let cum = prof.cleanChance;
  let rollVal = 0.999;
  for (const k of derby.DERBY_ACCIDENT_TYPES) {
    const p = (1 - prof.cleanChance) * prof.weights[k] / prof.totalWeight;
    if (k === "cactus") { rollVal = cum + p / 2; break; }
    cum += p;
  }
  const vals = [rollVal, 0.4];
  let n = 0;
  const sampledCactus = derby.derbyScenario_(H, () => vals[Math.min(n++, vals.length - 1)], null, null, "usa");
  assert.equal(sampledCactus.type, "cactus");
  assert.equal(sampledCactus.targetNum, 3); // floor(0.4 * 6) + 1
  assert.deepEqual(sampledCactus.dnf, [2]);
});

check("bet slip settlement: multiple mixed-market bets settle independently with combined totals", () => {
  const order = ["mochi", "pepper", "biscuit", "noodle", "midnight", "boba"];
  const top2 = "1-2"; // Mochi & Pepper
  const bottom2 = "5-6"; // Midnight & Boba
  const bets = [
    { id: "pair:" + top2, market: "pair", key: top2, stake: 10, aId: "mochi", bId: "pepper" },
    { id: "pair:1-3", market: "pair", key: "1-3", stake: 20, aId: "mochi", bId: "biscuit" }, // loses
    { id: "bottom:" + bottom2, market: "bottom", key: bottom2, stake: 25, aId: "midnight", bId: "boba" }
  ];
  const s = { coins: 900, races: 0, wins: 0, history: [] }; // 55 total stake already held
  const res = derby.derbySettleSlip_(s, bets, order, C);
  const payTop = derby.derbyPairPayout_(10, H, byId("mochi"), byId("pepper"));
  const payBottom = derby.derbyBottom2Payout_(25, H, byId("midnight"), byId("boba"));
  assert.equal(res.bets.length, 3);
  assert.deepEqual(res.bets.map(b => b.won), [true, false, true]);
  assert.equal(res.bets[0].payout, payTop);
  assert.equal(res.bets[1].payout, 0);
  assert.equal(res.bets[2].payout, payBottom);
  assert.equal(res.totalStake, 55);
  assert.equal(res.totalPayout, payTop + payBottom);
  assert.equal(res.net, payTop + payBottom - 55);
  assert.equal(res.won, true);
  assert.equal(res.wonCount, 2);
  assert.equal(res.pushCount, 0);
  assert.equal(s.coins, 900 + payTop + payBottom);
  assert.equal(s.races, 1);
  assert.equal(s.wins, 1); // one race counts once even with two winning bets
  assert.deepEqual(s.history, ["Mochi & Pepper"]);
  assert.equal(res.top2, top2);
  assert.equal(res.bottom2, bottom2);

  // Biome and form are passed through to each row's payout.
  const form = [1.15, 0.85, 1, 0.9, 1.1, 1];
  const sUsa = { coins: 900, races: 0, wins: 0, history: [] };
  const resUsa = derby.derbySettleSlip_(sUsa, bets, order, C, form, H, "usa");
  assert.equal(resUsa.bets[0].payout, derby.derbyPairPayout_(10, H, byId("mochi"), byId("pepper"), C.rtp, form, "usa"));
  assert.equal(resUsa.bets[2].payout, derby.derbyBottom2Payout_(25, H, byId("midnight"), byId("boba"), C.rtp, form, "usa"));

  // All losing slips return nothing, still record one race and top-2 history, wins unchanged.
  const l = { coins: 100, races: 2, wins: 1, history: ["X & Y"] };
  const lose = derby.derbySettleSlip_(l, [
    { id: "pair:3-4", market: "pair", key: "3-4", stake: 10, aId: "biscuit", bId: "noodle" },
    { id: "bottom:1-2", market: "bottom", key: "1-2", stake: 10, aId: "mochi", bId: "pepper" }
  ], order, C);
  assert.equal(lose.won, false);
  assert.equal(lose.totalPayout, 0);
  assert.equal(lose.net, -20);
  assert.equal(l.coins, 100);
  assert.equal(l.races, 3);
  assert.equal(l.wins, 1);
  assert.equal(l.history[0], "Mochi & Pepper");
  assert.equal(l.history.length, 2);

  // Push row: with a low RTP the bottom pair's rounded payout is no better than the stake, so
  // that row returns its stake while the losing row returns nothing.
  const lowCfg = Object.assign({}, C, { rtp: 0.3 });
  const p = { coins: 100, races: 0, wins: 0, history: [] };
  const pushRes = derby.derbySettleSlip_(p, [
    { id: "bottom:" + bottom2, market: "bottom", key: bottom2, stake: 25, aId: "midnight", bId: "boba" },
    { id: "pair:1-3", market: "pair", key: "1-3", stake: 10, aId: "mochi", bId: "biscuit" }
  ], order, lowCfg);
  assert.equal(pushRes.bets[0].push, true);
  assert.equal(pushRes.bets[0].won, false);
  assert.equal(pushRes.bets[0].payout, 25);
  assert.equal(pushRes.bets[1].payout, 0);
  assert.equal(pushRes.won, false);
  assert.equal(pushRes.pushCount, 1);
  assert.equal(pushRes.totalPayout, 25);
  assert.equal(pushRes.net, -10);
  assert.equal(p.coins, 125);
  assert.equal(p.wins, 0);
  assert.equal(p.races, 1);
});

check("win payout ticker climbs in +10 steps, accelerates past 1,000 and lands exactly", () => {
  assert.equal(derby.derbyWinTickMs_(0), 75);
  assert.equal(derby.derbyWinTickMs_(990), 75);
  assert.equal(derby.derbyWinTickMs_(1000), 25);
  assert.equal(derby.derbyWinCountStep_(0, 127), 10);
  assert.equal(derby.derbyWinCountStep_(50, 51), 51); // remainder lands exactly
  assert.equal(derby.derbyWinCountStep_(990, 1270), 1000);
  assert.equal(derby.derbyWinCountStep_(1000, 1270), 1100);
  assert.equal(derby.derbyWinCountStep_(1260, 1270), 1270);
  assert.equal(derby.derbyWinCountStep_(127, 127), 127);
  let shown = 0, ticks = 0;
  while (shown < 127) { shown = derby.derbyWinCountStep_(shown, 127); ticks++; }
  assert.equal(shown, 127);
  assert.equal(ticks, 13); // 10,20,...,120 then +7
  // A jackpot reaches 11,000 in 200 ticks (100 x +10, then 100 x +100) rather than 1,100 ticks.
  shown = 0; ticks = 0;
  while (shown < 11000) { shown = derby.derbyWinCountStep_(shown, 11000); ticks++; }
  assert.equal(shown, 11000);
  assert.equal(ticks, 200);
});

check("disaster DNF runners drop out of the progress bar once their event fires", () => {
  const base = { finish: 20000, time: 20000, warp: false, eventAt: 0, horse: byId("mochi") };
  for (const flag of ["quakeFall", "floodSwept", "struck", "tornado", "rockfall", "ice", "cactus", "mud"]) {
    const runners = [
      Object.assign({}, base, { finish: 0, time: 18000, eventAt: 12000, [flag]: true }),
      Object.assign({}, base, { horse: byId("pepper") }),
      Object.assign({}, base, { horse: byId("biscuit"), finish: 20200, time: 20200 })
    ];
    const before = derby.derbyProgressState_(runners, 11000);
    assert.equal(before.items.find(it => it.id === "mochi").out, false, flag + " still running before eventAt");
    const after = derby.derbyProgressState_(runners, 13000);
    assert.equal(after.items.find(it => it.id === "mochi").out, true, flag + " is out after eventAt");
    assert.ok(after.active.indexOf("mochi") === -1, flag + " dropped from active order");
  }
  // The bee-stung runner stays in the race and surges after its event.
  const bee = { horse: byId("boba"), finish: 20000, time: 20000, warp: true, eventAt: 12000, bees: true };
  const early = derby.derbyRunnerProgress_(bee, 6000);
  const late = derby.derbyRunnerProgress_(bee, 16000);
  assert.ok(Math.abs(early - (6000 / 20000) * C.reveal.preEventSpeed) < 1e-9);
  const p0 = (12000 / 20000) * C.reveal.preEventSpeed;
  const expectLate = p0 + (1 - p0) * ((16000 - 12000) / (20000 - 12000));
  assert.ok(Math.abs(late - expectLate) < 1e-9, "bee surge lands on the pre-rolled finish: " + late);
  assert.ok(late > derby.derbyRunnerProgress_({ finish: 20000, time: 20000, warp: false, eventAt: 0 }, 12000));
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
  // With its real weight of 4, Boba is in the bottom two ~72% of the time (no longer a lock):
  // its pairs are still the shortest, but they pay more than even money now.
  assert.ok(bobaSum > 0.65 && bobaSum < 0.8, "Boba bottom-two chance " + bobaSum);
  const shortOdds = derby.derbyBottom2Odds_(H, byId("midnight"), byId("boba"));
  assert.ok(shortOdds > 2.3 && shortOdds < 3.2, "Midnight & Boba odds " + shortOdds);
  assert.equal(derby.derbyOddsText_(shortOdds), "2.7×");
  const longOdds = derby.derbyBottom2Odds_(H, byId("mochi"), byId("pepper"));
  assert.ok(longOdds > 100, "Mochi & Pepper odds " + longOdds);
  const pm = derby.derbyBottom2Prob_(H, byId("midnight"), byId("boba"));
  assert.ok(Math.abs(pm - 0.3468) < 0.005, "midnight & boba bottom-two p=" + pm);
  // Form still keeps the distribution valid.
  const form = [1.15, 0.85, 1, 0.9, 1.1, 1];
  let sumF = 0;
  for (let i = 0; i < H.length; i++) for (let j = i + 1; j < H.length; j++) sumF += derby.derbyBottom2Prob_(H, H[i], H[j], null, form);
  assert.ok(Math.abs(sumF - 1) < 1e-9, "form bottom-two sum " + sumF);
  // DNF runners can never be in the bottom two; the zero-weight DP edge case still holds for
  // callers that pass a zero-weight runner (the tortoise is no longer zero-weight in the roster).
  const weights = [32, 25, 21, 14, 8, 0];
  assert.equal(derby.derbyBottom2ProbWeights_(weights, [1, 2, 3, 4, 5], 0, 5), 0);
  assert.equal(derby.derbyBottom2ProbWeights_(weights, [0, 1, 2, 3, 4, 5], 0, 1), 0);
  let withBoba = 0;
  for (let i = 0; i < 5; i++) withBoba += derby.derbyBottom2ProbWeights_(weights, [0, 1, 2, 3, 4, 5], i, 5);
  assert.ok(Math.abs(withBoba - 1) < 1e-9, "zero-weight runner always in the bottom two: " + withBoba);
  // Clean races alone still sum to 1 across the 15 bottom-two pairs.
  const cleanOnly = Object.assign({}, E, { cleanChance: 1 });
  let cleanSum = 0;
  for (let i = 0; i < H.length; i++) for (let j = i + 1; j < H.length; j++) cleanSum += derby.derbyBottom2Prob_(H, H[i], H[j], cleanOnly);
  assert.ok(Math.abs(cleanSum - 1) < 1e-9, "clean bottom-two sum " + cleanSum);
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
      assert.ok(Math.abs(freq - p) < 0.008, a.id + "-" + b.id + " simulated=" + freq.toFixed(4) + " expected=" + p.toFixed(4));
    }
  }
});

check("settling the bottom-two market: win, loss and push keep coins and wins right", () => {
  const order = ["mochi", "pepper", "biscuit", "noodle", "midnight", "boba"];
  // Win: Midnight & Boba are the last two (either order) at 2.7x.
  const w = { coins: 450, races: 0, wins: 0, history: [] };
  const payout = derby.derbyBottom2Payout_(50, H, byId("midnight"), byId("boba"));
  assert.equal(payout, 50 * 2.7);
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
  const lowCfg = Object.assign({}, C, { rtp: 0.3 });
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

check("result formatting is strict about net profit, losses, and split tickets", () => {
  // 7-bet ticket from the bug report: one Top 2 4-6 leg hits for +72, six legs miss (-80).
  // Stake 100, returned 92, net -8: must NOT read "+-8" or "You win!".
  const split = { won: true, wonCount: 1, pushCount: 0, totalStake: 100, totalPayout: 92, stake: 100, payout: 92, net: -8, bets: [] };
  assert.equal(derby.derbyResultKind_(split), "split");
  assert.equal(derby.derbyResultFinalAmt_(split), "Net -8 🐾");
  assert.equal(derby.derbyResultLostAmt_(split), 8);
  // A break-even hit (net 0) is split, not a win and not lost by full stake.
  const even = Object.assign({}, split, { net: 0, totalPayout: 100 });
  assert.equal(derby.derbyResultKind_(even), "split");
  assert.equal(derby.derbyResultFinalAmt_(even), "Break even 🐾");
  assert.equal(derby.derbyResultLostAmt_(even), 0);
  // Genuine slip profit, pure loss, all-push and push+loss classification.
  const win = Object.assign({}, split, { net: 12, totalPayout: 112 });
  assert.equal(derby.derbyResultKind_(win), "win");
  assert.equal(derby.derbyResultFinalAmt_(win), "Profit +12 🐾");
  const lose = { won: false, wonCount: 0, pushCount: 0, totalStake: 20, totalPayout: 0, net: -20, bets: [] };
  assert.equal(derby.derbyResultKind_(lose), "lose");
  assert.equal(derby.derbyResultFinalAmt_(lose), "Lost 20 🐾");
  const push = { won: false, wonCount: 0, pushCount: 1, totalStake: 25, totalPayout: 25, net: 0, bets: [] };
  assert.equal(derby.derbyResultKind_(push), "push");
  assert.equal(derby.derbyResultFinalAmt_(push), "Stake returned");
  // Accounting identity on a random multi-bet slip: row nets and payouts must sum exactly.
  const order = ["mochi", "pepper", "biscuit", "noodle", "midnight", "boba"];
  const allBets = [];
  for (let i = 0; i < H.length; i++) for (let j = i + 1; j < H.length; j++) {
    allBets.push({ id: "pair:" + (i + 1) + "-" + (j + 1), market: "pair", key: (i + 1) + "-" + (j + 1), stake: 10, aId: H[i].id, bId: H[j].id });
    allBets.push({ id: "bottom:" + (i + 1) + "-" + (j + 1), market: "bottom", key: (i + 1) + "-" + (j + 1), stake: 10, aId: H[i].id, bId: H[j].id });
  }
  const state = { coins: 5000, races: 0, wins: 0, history: [] };
  const res = derby.derbySettleSlip_(state, allBets, order, C);
  const sumPayout = res.bets.reduce((s, b) => s + b.payout, 0);
  const sumNet = res.bets.reduce((s, b) => s + b.net, 0);
  const sumStake = res.bets.reduce((s, b) => s + b.stake, 0);
  assert.equal(res.totalStake, sumStake);
  assert.equal(res.totalPayout, sumPayout);
  assert.equal(res.net, sumNet);
  assert.equal(res.net, res.totalPayout - res.totalStake);
  assert.equal(state.coins, 5000 + res.totalPayout);
  assert.ok(res.bets.every(b => b.net === b.payout - b.stake));
  // With all 30 legs on the board the single winning top-2 and winning bottom-2 legs carry the losses.
  assert.equal(res.wonCount, 2);
  assert.ok(res.net < 0, "30-leg full board ends at a net loss (" + res.net + ")");
  assert.equal(derby.derbyResultKind_(res), "split");
  assert.ok(/^Net -\d+ 🐾$/.test(derby.derbyResultFinalAmt_(res)), derby.derbyResultFinalAmt_(res));
});

function voiceLines(v, key, args) {
  const arr = Array.isArray(v[key]) ? v[key] : [v[key]];
  return arr.map(x => (typeof x === "function" ? x.apply(null, args || []) : x));
}

check("every commentator has varied lines; overtake, lead, sprint and win name the racers", () => {
  const a = byId("mochi"), b = byId("pepper");
  derby.DERBY_COMMENTATORS.forEach(c => {
    ["gate", "start", "ambient", "jab", "lead", "pickLead", "overtake", "sprint", "win", "pickWin", "roulette", "photo"].forEach(key => {
      assert.ok(Array.isArray(c[key]) && c[key].length >= 2, c.id + " " + key + " should have multiple variants");
    });
    voiceLines(c, "sprint", [a, b]).forEach(sp => assert.ok(sp.includes(a.name) && sp.includes(b.name), c.id + " sprint: " + sp));
    voiceLines(c, "sprint", [a, null]).forEach(sp => assert.ok(sp.includes(a.name), c.id + " solo sprint: " + sp));
    voiceLines(c, "overtake", [a, b]).forEach(ov => assert.ok(ov.includes(a.name) && ov.includes(b.name), c.id + " overtake: " + ov));
    voiceLines(c, "lead", [a, b]).forEach(ld => assert.ok(ld.includes(a.name) && ld.includes(b.name), c.id + " lead: " + ld));
    voiceLines(c, "pickLead", [a, b]).forEach(ld => assert.ok(ld.includes(a.name) && /your (pick|slip)/i.test(ld), c.id + " pickLead: " + ld));
    voiceLines(c, "win", [a]).forEach(wn => assert.ok(wn.includes(a.name), c.id + " win: " + wn));
    voiceLines(c, "pickWin", [a]).forEach(wn => assert.ok(wn.includes(a.name) && /your (pick|slip)/i.test(wn), c.id + " pickWin: " + wn));
  });
});

check("commentary is finance-flavoured and jabs poke fun at the other commentator bears", () => {
  const bears = derby.DERBY_COMMENTATORS.map(c => c.name);
  const moneyWords = /receipt|budget|sen\b|coin|spend|cost|price|bargain|fine print|\btab\b|ledger|investment|audit|refund|rent|account|coin|discount|sale|savings|exchange rate/i;
  derby.DERBY_COMMENTATORS.forEach(c => {
    const others = bears.filter(n => n !== c.name);
    const jabs = voiceLines(c, "jab");
    assert.ok(jabs.length >= 3, c.id + " jabs");
    jabs.forEach(j => assert.ok(others.some(n => j.includes(n)), c.id + " jab should name another bear: " + j));
    const pool = [].concat(voiceLines(c, "ambient", [byId("mochi")]), jabs, voiceLines(c, "roulette"), voiceLines(c, "photo"), voiceLines(c, "win", [byId("mochi")]), voiceLines(c, "sprint", [byId("mochi"), byId("pepper")]), voiceLines(c, "pickLead", [byId("mochi"), byId("pepper")]));
    assert.ok(pool.some(line => moneyWords.test(line)), c.id + " should have finance-flavoured lines");
  });
});

check("each biome (including the classic no-modifier track) has a house commentator", () => {
  const ids = derby.DERBY_COMMENTATORS.map(c => c.id);
  Object.keys(derby.DERBY_BIOMES).forEach(b => {
    const id = derby.DERBY_COMMENTATOR_BY_BIOME[b];
    assert.ok(ids.includes(id), b + " -> " + id);
    assert.equal(derby.derbyCommentatorForBiome_(b).id, id);
  });
  // Every bear still gets a track to call.
  ids.forEach(id => assert.ok(Object.values(derby.DERBY_COMMENTATOR_BY_BIOME).includes(id), "unused host " + id));
  assert.equal(derby.derbyCommentatorForBiome_("japan").id, "polar");
  assert.equal(derby.derbyCommentatorForBiome_("india").id, "panda");
  assert.equal(derby.derbyCommentatorForBiome_("brazil").id, "panda");
  assert.equal(derby.derbyCommentatorForBiome_("usa").id, "brown");
  assert.equal(derby.derbyCommentatorForBiome_("australia").id, "brown");
  // Classic track: the original no-modifier track (internally meadow) is hosted by the classic Brown Bear.
  assert.equal(derby.derbyCommentatorForBiome_("classic").id, "brown");
  assert.equal(derby.derbyCommentatorForBiome_("meadow").id, "brown");
  assert.equal(derby.derbyCommentatorForBiome_("none").id, "brown");
  assert.equal(derby.derbyCommentatorForBiome_("normal").id, "brown");
  assert.equal(derby.derbyCommentatorForBiome_("").id, "brown");
  assert.equal(derby.derbyCommentatorForBiome_(null).id, "brown");
  assert.equal(derby.derbyCommentatorForBiome_(undefined).id, "brown");
  // Unknown biome falls back to the rotation index.
  assert.equal(derby.derbyCommentatorForBiome_("volcano", 0).id, derby.DERBY_COMMENTATORS[0].id);
  assert.equal(derby.derbyCommentatorForBiome_("volcano", 4).id, derby.DERBY_COMMENTATORS[4 % derby.DERBY_COMMENTATORS.length].id);
});

check("commentary kicker labels are not repeated in the line below them", () => {
  const a = byId("mochi"), b = byId("pepper");
  const norm = s => String(s).toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
  const pairs = [
    ["Photo finish", "photo"],
    ["Event roulette", "roulette"],
    ["Final stretch", "sprint"],
    ["First overtake", "overtake"],
    ["Winner", "win"]
  ];
  derby.DERBY_COMMENTATORS.forEach(c => {
    pairs.forEach(([tag, key]) => {
      const args = key === "photo" || key === "roulette" ? [] : (key === "win" ? [a] : [a, b]);
      voiceLines(c, key, args).forEach(raw => {
        assert.ok(!norm(raw).includes(norm(tag)), c.id + " " + key + " repeats kicker '" + tag + "': " + raw);
      });
    });
    voiceLines(c, "gate").forEach(s => assert.ok(!norm(s).includes(norm("Starting grid")), c.id + " gate: " + s));
    voiceLines(c, "start").forEach(s => assert.ok(!norm(s).includes(norm("Race start")), c.id + " start: " + s));
    voiceLines(c, "lead", [a, b]).forEach(s => assert.ok(!norm(s).includes(norm("New leader")), c.id + " lead: " + s));
    voiceLines(c, "pickLead", [a, b]).forEach(s => assert.ok(!norm(s).includes(norm("New leader")), c.id + " pickLead: " + s));
    voiceLines(c, "pickWin", [a]).forEach(s => assert.ok(!norm(s).includes(norm("Winner")), c.id + " pickWin: " + s));
    voiceLines(c, "jab").forEach(s => assert.ok(!norm(s).includes(norm("Hot mic")), c.id + " jab: " + s));
    voiceLines(c, "sprint", [a, null]).forEach(s => assert.ok(!norm(s).includes("final sprint") && !norm(s).includes("final stretch"), c.id + " solo sprint: " + s));
    voiceLines(c, "sprint", [a, b]).forEach(s => assert.ok(!norm(s).includes("final sprint") && !norm(s).includes("final stretch"), c.id + " sprint: " + s));
  });
});

check("commentary expressions hold high-energy moods before ambient relaxes them", () => {
  const t0 = 1000;
  let r = derby.derbyCommExprNext_(t0, "excited", 0, "happy");
  assert.equal(r.expr, "happy");
  assert.equal(r.holdUntil, t0 + derby.DERBY_COMM_EXPR_HOLD_MS);
  // Ambient (neutral) arriving inside the hold keeps the energetic face.
  r = derby.derbyCommExprNext_(t0 + 800, "happy", r.holdUntil, "neutral");
  assert.equal(r.expr, "happy");
  assert.equal(r.holdUntil, t0 + derby.DERBY_COMM_EXPR_HOLD_MS);
  // After the hold expires, ambient returns to neutral.
  r = derby.derbyCommExprNext_(t0 + derby.DERBY_COMM_EXPR_HOLD_MS + 50, "happy", r.holdUntil, "neutral");
  assert.equal(r.expr, "neutral");
  assert.equal(r.holdUntil, 0);
  // Surprise is a high-energy expression too; calm neutral stays immediate when no hold is active.
  assert.equal(derby.derbyCommExprNext_(t0, "neutral", 0, "surprised").expr, "surprised");
  assert.equal(derby.derbyCommExprNext_(t0, "neutral", 0, "neutral").expr, "neutral");
  // Tier defaults: major lead is excited, major hot is surprised, event is surprised, ambient neutral.
  assert.equal(derby.derbyExprForTier_("major", "lead"), "excited");
  assert.equal(derby.derbyExprForTier_("major", "hot"), "surprised");
  assert.equal(derby.derbyExprForTier_("event", ""), "surprised");
  assert.equal(derby.derbyExprForTier_("ambient", ""), "neutral");
});

check("commentary engine: tiers, lead changes, first overtake, milestones and cooldowns", () => {
  const voice = derby.DERBY_COMMENTATORS[1]; // Polar Bear (cool & composed)
  const horseById = id => byId(id);
  const st = derby.derbyNewCommState_();
  const state = ids => ({ active: ids.slice() });
  const base = { dur: 25000, race: {}, cast: H, horseById: horseById, voice: voice, sprintAt: 25000 * 0.82, state: state(["mochi", "pepper", "biscuit", "noodle"]) };

  // Quiet opening: ambient banter is the compact tier and keeps the neutral face.
  let ev = derby.derbyCommentaryNext_(st, Object.assign({}, base, { t: 1000, now: 100000, rng: () => 0.9 }));
  assert.equal(ev.type, "ambient");
  assert.equal(ev.tier, "ambient");
  assert.equal(ev.expr, "neutral");
  st.line = ev.text; st.lastSay = 100000; st.lastTier = derby.DERBY_COMM_TIERS[ev.tier]; st.nextAmbientWall = 103000;

  // Event roulette: highlighted event tier with a surprised face.
  ev = derby.derbyCommentaryNext_(st, Object.assign({}, base, { t: 8000, now: 104000, race: { reveal: { at: 8000, slowRate: 0.12, spinMs: 1500, holdMs: 1200 } } }));
  assert.equal(ev.type, "reveal");
  assert.equal(ev.tier, "event");
  assert.equal(ev.expr, "surprised");
  assert.equal(ev.tag, "Event roulette");
  st.line = ev.text; st.lastSay = 104000; st.lastTier = 1; st.nextAmbientWall = 106400;

  // Lead change during the event line is held back by the tier cooldown, then fires as a major moment.
  ev = derby.derbyCommentaryNext_(st, Object.assign({}, base, { t: 9000, now: 104300, state: state(["pepper", "mochi", "biscuit", "noodle"]) }));
  assert.equal(ev, null);
  assert.equal(st.overtakes, 0);
  ev = derby.derbyCommentaryNext_(st, Object.assign({}, base, { t: 9200, now: 105400, state: state(["pepper", "mochi", "biscuit", "noodle"]) }));
  assert.equal(ev.type, "lead");
  assert.equal(ev.tier, "major");
  assert.equal(ev.expr, "excited");
  assert.equal(ev.tag, "New leader");
  assert.equal(ev.featuredId, "pepper");
  assert.equal(st.overtakes, 1);
  assert.ok(ev.text.includes("Pepper") && ev.text.includes("Mochi"), ev.text);
  // A lead change is itself the race's first overtake, so the one-time "First overtake" line is
  // consumed and won't later appear when the HUD already counts overtakes.
  assert.equal(st.flags.firstOvertake, true);
  st.line = ev.text; st.lastSay = 105400; st.lastTier = 2;

  // A tick at the same order syncs the snapshot before the next position change.
  ev = derby.derbyCommentaryNext_(st, Object.assign({}, base, { t: 9500, now: 106700, state: state(["pepper", "mochi", "biscuit", "noodle"]) }));
  assert.equal(ev, null);
  assert.equal(st.leaderId, "pepper");

  // A later non-lead order change no longer fires the "First overtake" line after a lead change.
  ev = derby.derbyCommentaryNext_(st, Object.assign({}, base, { t: 11000, now: 107000, state: state(["pepper", "biscuit", "mochi", "noodle"]) }));
  assert.notEqual(ev && ev.type, "overtake");
  ev = derby.derbyCommentaryNext_(st, Object.assign({}, base, { t: 11500, now: 108700, state: state(["pepper", "noodle", "mochi", "biscuit"]) }));
  assert.notEqual(ev && ev.type, "overtake");

  // A race whose first overtake happens behind the leader still gets the one-time line.
  const stFirst = derby.derbyNewCommState_();
  ev = derby.derbyCommentaryNext_(stFirst, Object.assign({}, base, { t: 1000, now: 100000, rng: () => 0.9 }));
  assert.equal(ev.type, "ambient");
  stFirst.line = ev.text; stFirst.lastSay = 100000; stFirst.lastTier = 0; stFirst.nextAmbientWall = 103000;
  ev = derby.derbyCommentaryNext_(stFirst, Object.assign({}, base, { t: 11000, now: 106000, state: state(["mochi", "biscuit", "pepper", "noodle"]) }));
  assert.equal(ev.type, "overtake");
  assert.equal(ev.tier, "event");
  assert.equal(ev.featuredId, "biscuit");
  assert.ok(ev.text.includes("Biscuit") && ev.text.includes("Pepper"), ev.text);
  assert.equal(stFirst.flags.firstOvertake, true);
  stFirst.line = ev.text; stFirst.lastSay = 106000; stFirst.lastTier = 1;
  ev = derby.derbyCommentaryNext_(stFirst, Object.assign({}, base, { t: 11500, now: 108000, state: state(["mochi", "noodle", "pepper", "biscuit"]) }));
  assert.notEqual(ev && ev.type, "overtake");

  // Final stretch is a major line naming the leader and the chaser behind.
  ev = derby.derbyCommentaryNext_(st, Object.assign({}, base, { t: 21000, now: 112000, state: state(["mochi", "biscuit", "pepper", "noodle"]) }));
  assert.equal(ev.type, "sprint");
  assert.equal(ev.tier, "major");
  assert.equal(ev.expr, "excited");
  assert.equal(ev.tag, "Final stretch");
  assert.equal(ev.featuredId, "mochi");
  assert.ok(ev.text.includes("Mochi") && ev.text.includes("Biscuit"), ev.text);
  st.line = ev.text; st.lastSay = 112000; st.lastTier = 2;

  // Photo finish: major and surprised.
  ev = derby.derbyCommentaryNext_(st, Object.assign({}, base, { t: 24500, now: 115000, race: { photoFinish: true, slowStart: 24400, slowEnd: 24900 }, state: state(["mochi", "biscuit", "pepper", "noodle"]) }));
  assert.equal(ev.type, "photo");
  assert.equal(ev.tier, "major");
  assert.equal(ev.expr, "surprised");
  st.line = ev.text; st.lastSay = 115000; st.lastTier = 2;

  // Winner: major, happy, featured racer is the winner, and announced only once.
  ev = derby.derbyCommentaryNext_(st, Object.assign({}, base, { t: 25000, now: 118000, race: { winnerFinish: 25000, winnerId: "mochi" }, state: state(["mochi", "biscuit", "pepper", "noodle"]) }));
  assert.equal(ev.type, "winner");
  assert.equal(ev.tier, "major");
  assert.equal(ev.expr, "happy");
  assert.equal(ev.featuredId, "mochi");
  assert.ok(ev.text.includes("Mochi"), ev.text);
  assert.equal(derby.derbyCommentaryNext_(st, Object.assign({}, base, { t: 25200, now: 119000, race: { winnerFinish: 25000, winnerId: "mochi" }, state: state(["mochi", "biscuit", "pepper", "noodle"]) })), null);

  // Track events name the first racer mentioned and carry the scenario expression.
  const st2 = derby.derbyNewCommState_();
  st2.leaderId = "mochi";
  ev = derby.derbyCommentaryNext_(st2, Object.assign({}, base, { t: 12000, now: 150000, state: state(["mochi", "pepper"]), race: { commentaryEvent: { at: 11000, text: "💥 KABOOM! Mochi has left the chat!", expr: "surprised" } } }));
  assert.equal(ev.type, "event");
  assert.equal(ev.tier, "major");
  assert.equal(ev.featuredId, "mochi");
  assert.equal(derby.derbyFirstMentionedId_(H, "Pepper and Mochi crash"), "pepper");
});

check("commentary: jabs are occasional, fire mid-race only and cool down afterwards", () => {
  const voice = derby.DERBY_COMMENTATORS[1]; // Polar Bear
  const base = { dur: 25000, race: {}, cast: H, horseById: id => byId(id), voice: voice, sprintAt: 25000 * 0.82, state: { active: ["mochi", "pepper", "biscuit", "noodle"] } };
  // Too early (opening 20% of the race): no jab even with a low random draw.
  let st = derby.derbyNewCommState_();
  st.leaderId = "mochi"; st.lastCheck = 0;
  let ev = derby.derbyCommentaryNext_(st, Object.assign({}, base, { t: 2000, now: 200000, rng: () => 0.05 }));
  assert.notEqual(ev && ev.type, "jab");
  // Mid-race with a low draw: the host throws a Hot mic jab at another bear.
  st = derby.derbyNewCommState_();
  st.leaderId = "mochi"; st.lastCheck = 0; st.lastSay = 0;
  ev = derby.derbyCommentaryNext_(st, Object.assign({}, base, { t: 12000, now: 200500, rng: () => 0.05 }));
  assert.equal(ev.type, "jab");
  assert.equal(ev.tag, "Hot mic");
  assert.equal(ev.tier, "ambient");
  assert.equal(ev.expr, "happy");
  assert.ok(ev.text.includes("Brown Bear") || ev.text.includes("Panda Bear"), ev.text);
  assert.ok(st.nextJabAt >= 200500 + 8000, "jab cooldown should be ~9s+");
  // The next ambient turn inside the cooldown goes back to a normal call, not another jab.
  st.lastCheck = 0; st.lastSay = 0; st.nextAmbientWall = 200500;
  ev = derby.derbyCommentaryNext_(st, Object.assign({}, base, { t: 13000, now: 202000, rng: () => 0.05 }));
  assert.equal(ev.type, "ambient");
  // During the final stretch the announcer stays on the race: no jabs.
  st = derby.derbyNewCommState_();
  st.leaderId = "mochi"; st.lastCheck = 0; st.lastSay = 0; st.flags.sprint = true;
  ev = derby.derbyCommentaryNext_(st, Object.assign({}, base, { t: 22000, now: 300000, rng: () => 0.05 }));
  assert.notEqual(ev && ev.type, "jab");
});

check("commentary reacts to your picked racer leading or winning, and avoids recent lines", () => {
  const voice = derby.DERBY_COMMENTATORS[0]; // Brown Bear
  const base = { dur: 25000, cast: H, horseById: id => byId(id), voice: voice, sprintAt: 25000 * 0.82, state: { active: ["mochi", "pepper", "biscuit", "noodle"] } };
  // Picked racer takes the lead -> your-pick reaction.
  let st = derby.derbyNewCommState_();
  st.leaderId = "pepper"; st.lastCheck = 0; st.lastSay = 0;
  let ev = derby.derbyCommentaryNext_(st, Object.assign({}, base, { race: { pickIds: ["mochi"] }, t: 8000, now: 300000, rng: () => 0.01 }));
  assert.equal(ev.type, "lead");
  assert.equal(ev.featuredId, "mochi");
  assert.ok(/your (pick|slip)/i.test(ev.text), ev.text);
  // Unpicked racer takes the lead -> normal lead call.
  st = derby.derbyNewCommState_();
  st.leaderId = "pepper"; st.lastCheck = 0; st.lastSay = 0;
  ev = derby.derbyCommentaryNext_(st, Object.assign({}, base, { race: { pickIds: ["boba"] }, t: 8000, now: 310000, rng: () => 0.01 }));
  assert.equal(ev.type, "lead");
  assert.ok(!/your (pick|slip)/i.test(ev.text), ev.text);
  // Picked racer wins -> your-pick winner reaction; otherwise a regular winner call.
  st = derby.derbyNewCommState_();
  ev = derby.derbyCommentaryNext_(st, Object.assign({}, base, { race: { winnerFinish: 25000, winnerId: "mochi", pickIds: ["mochi"] }, t: 25000, now: 400000, rng: () => 0.01 }));
  assert.equal(ev.type, "winner");
  assert.ok(/your (pick|slip)/i.test(ev.text), ev.text);
  st = derby.derbyNewCommState_();
  ev = derby.derbyCommentaryNext_(st, Object.assign({}, base, { race: { winnerFinish: 25000, winnerId: "mochi", pickIds: ["boba"] }, t: 25000, now: 410000, rng: () => 0.01 }));
  assert.equal(ev.type, "winner");
  assert.ok(!/your (pick|slip)/i.test(ev.text), ev.text);
  // Recent-line memory: all lead variants except one are "recent", so the engine picks the fresh one.
  const leadAll = voiceLines(voice, "lead", [byId("mochi"), byId("pepper")]);
  assert.ok(leadAll.length >= 3);
  const fresh = leadAll[leadAll.length - 1];
  st = derby.derbyNewCommState_();
  st.leaderId = "pepper"; st.lastCheck = 0; st.lastSay = 0;
  st.recent = leadAll.slice(0, -1);
  ev = derby.derbyCommentaryNext_(st, Object.assign({}, base, { race: {}, t: 8000, now: 500000, rng: () => 0.99 }));
  assert.equal(ev.type, "lead");
  assert.equal(ev.text, fresh);
});

check("racer athlete profile stats and radar chart are consistent", () => {
  const ranked = H.slice().sort((a, b) => b.weight - a.weight);
  for (const h of H) {
    const st = derby.derbyProfileStats_(h);
    derby.DERBY_STAT_ORDER.forEach(k => {
      assert.ok(Number.isInteger(st[k]) && st[k] >= 0 && st[k] <= 100, h.id + " " + k + "=" + st[k]);
    });
    assert.deepEqual(Object.keys(st), derby.DERBY_STAT_ORDER);
    assert.ok(derby.DERBY_SPECIES_TAGS[h.species] && derby.DERBY_SPECIES_TAGS[h.species].length >= 1, h.species + " tags");
  }
  // Speed mirrors the odds-board weight ranking (fastest racer highest).
  for (let i = 1; i < ranked.length; i++) {
    assert.ok(derby.derbyProfileStats_(ranked[i - 1]).speed > derby.derbyProfileStats_(ranked[i]).speed, ranked[i - 1].id + " vs " + ranked[i].id);
  }
  // Each racer has a distinct radar shape, not copy-paste stats.
  const shapes = new Set(H.map(h => { const st = derby.derbyProfileStats_(h); return derby.DERBY_STAT_ORDER.map(k => st[k]).join(","); }));
  assert.equal(shapes.size, H.length);
  // Missing/invalid stats clamp safely.
  assert.deepEqual(derby.derbyProfileStats_({ stats: { speed: 250, strength: -10, luck: "abc" } }), { speed: 100, strength: 0, agility: 0, stamina: 0, luck: 0 });
  // Radar SVG carries the racer name, all labels and values for accessibility.
  const h = byId("mochi");
  const svg = derby.derbyStatChartSvg_(h);
  assert.ok(svg.startsWith("<svg") && svg.includes("dstat-shape") && svg.includes("dstat-ring outer"));
  Object.keys(derby.DERBY_STAT_LABELS).forEach(k => {
    assert.ok(svg.includes(">" + derby.DERBY_STAT_LABELS[k] + "<"), "label " + k);
    assert.ok(svg.includes(">" + derby.derbyProfileStats_(h)[k] + "<"), "value " + k);
  });
  assert.ok(svg.includes('aria-label="Mochi athlete ratings: Speed 100, Strength 88, Agility 76, Stamina 92, Luck 58"'));
});

check("pass & play room: creation caps at 6 players with separate stacks and slips", () => {
  const profiles = [
    { id: "a", name: "Aisyah", avatar: "🐱", color: "#e11d48" },
    { id: "b", name: "Bala", avatar: "🐶", color: "#2563eb" },
    { id: "c", name: "Chen", avatar: "🦊", color: "#16a34a" }
  ];
  const room = derby.derbyRoomMake_(profiles, derby.DERBY_ROOM_START_COINS);
  assert.equal(room.active, true);
  assert.equal(room.players.length, 3);
  assert.equal(room.currentIdx, 0);
  assert.equal(room.players[0].pid, "a");
  assert.equal(room.players[0].coins, 500);
  assert.notEqual(room.players[0].bets, room.players[1].bets);
  assert.notEqual(room.players[0].pickIds, room.players[1].pickIds);
  assert.equal(room.players[0].skipped, false);
  assert.equal(derby.derbyRoomMake_([]), null);
  // More than 6 profiles are trimmed to the 6-player cap.
  const many = [];
  for (let i = 0; i < 9; i++) many.push({ id: "p" + i, name: "P" + i });
  const big = derby.derbyRoomMake_(many);
  assert.equal(big.players.length, derby.DERBY_ROOM_MAX);
  assert.equal(big.players.length, 6);
  // Missing names/avatars/colours fall back to safe defaults.
  const fallback = derby.derbyRoomMake_([{ id: "x" }]);
  assert.ok(fallback.players[0].name && fallback.players[0].avatar && /^#[0-9a-f]{6}$/i.test(fallback.players[0].color));
});

check("pass & play room: standings rank by chips with ties sharing the leader crown", () => {
  const players = [
    { pid: "a", coins: 420 },
    { pid: "b", coins: 680 },
    { pid: "c", coins: 500 },
    { pid: "d", coins: 680 }
  ];
  const st = derby.derbyRoomStandings_(players);
  assert.deepEqual(st.map(x => x.pid), ["b", "d", "c", "a"]);
  assert.deepEqual(st.map(x => x.rank), [1, 2, 3, 4]);
  assert.equal(st[0].leader, true);
  assert.equal(st[1].leader, true); // tied on top chips
  assert.equal(st[2].leader, false);
  assert.deepEqual(derby.derbyRoomStandings_([]), []);
});

check("pass & play room: each slip settles against one order on its own stack", () => {
  const form = H.map(() => 1);
  const order = ALL_IDS.slice(); // finishing order: mochi, pepper, biscuit, noodle, midnight, boba
  const topKey = derby.derbyPairKey_(H, byId(order[0]), byId(order[1]));
  const bottomKey = derby.derbyPairKey_(H, byId(order[4]), byId(order[5]));
  const wrongTopKey = derby.derbyPairKey_(H, byId(order[2]), byId(order[3]));
  const mkBet = (market, key, aId, bId, stake) => ({ id: market + ":" + key, market: market, key: key, aId: aId, bId: bId, stake: stake, oddsRaw: 2 });
  const p1bets = [mkBet("pair", topKey, order[0], order[1], 100)];
  const p2bets = [mkBet("pair", wrongTopKey, order[2], order[3], 50), mkBet("bottom", bottomKey, order[4], order[5], 25)];
  // Stacks AFTER the held stakes were deducted at the start of the race.
  const snap = [
    { pid: "a", coins: 400, bets: p1bets },
    { pid: "b", coins: 425, bets: p2bets },
    { pid: "c", coins: 500, bets: [] }
  ];
  const out = derby.derbyRoomSettle_(snap, order, C, form, H, "meadow");
  assert.equal(out.players.length, 3);
  // Expected payouts come from the same slip settlement used by solo.
  const exp1 = derby.derbySettleSlip_({ coins: 0 }, p1bets, order, C, form, H, "meadow");
  const exp2 = derby.derbySettleSlip_({ coins: 0 }, p2bets, order, C, form, H, "meadow");
  const r1 = out.players.find(r => r.pid === "a");
  const r2 = out.players.find(r => r.pid === "b");
  const r3 = out.players.find(r => r.pid === "c");
  assert.ok(exp1.won && exp1.totalPayout > 100, "top pair should win");
  assert.ok(exp2.bets[1].matched && exp2.bets[1].won, "bottom pair should settle independently");
  assert.ok(!exp2.bets[0].matched, "the wrong top pair should lose");
  assert.equal(r1.payout, exp1.totalPayout);
  assert.equal(r1.coins, 400 + exp1.totalPayout);
  assert.equal(r1.net, exp1.totalPayout - 100);
  assert.equal(r1.won, true);
  assert.equal(r1.stake, 100);
  assert.equal(r1.bets.length, 1);
  assert.equal(r2.payout, exp2.totalPayout);
  assert.equal(r2.coins, 425 + exp2.totalPayout);
  assert.equal(r2.stake, 75);
  assert.equal(r2.won, exp2.won);
  assert.equal(r2.bets.length, 2);
  // A player who sat out neither wins nor loses chips.
  assert.equal(r3.stake, 0);
  assert.equal(r3.payout, 0);
  assert.equal(r3.coins, 500);
  assert.equal(r3.won, false);
  // Standings reflect the settled stacks.
  const top = out.standings[0];
  const maxCoins = Math.max(r1.coins, r2.coins, r3.coins);
  assert.equal(top.coins, maxCoins);
  assert.equal(top.leader, true);
  // A losing slip pays nothing and keeps only the post-hold stack.
  const lose = derby.derbyRoomSettle_(
    [{ pid: "z", coins: 450, bets: [mkBet("pair", wrongTopKey, order[2], order[3], 50)] }],
    order, C, form, H, "meadow"
  ).players[0];
  assert.equal(lose.payout, 0);
  assert.equal(lose.won, false);
  assert.equal(lose.coins, 450);
  assert.equal(lose.net, -50);
});

check("pass & play room: rematch wipes slips, restores skipped players and keeps stacks", () => {
  const room = derby.derbyRoomMake_([{ id: "a", name: "A" }, { id: "b", name: "B" }]);
  room.round = 1;
  room.currentIdx = 1;
  room.pending = [{ pid: "a", stake: 50 }];
  room.players[0].coins = 720;
  room.players[1].coins = 280;
  room.players[0].bets = [{ id: "pair:x" }];
  room.players[1].pickIds = ["mochi"];
  room.players[1].pickBottomIds = ["boba"];
  room.players[1].skipped = true;
  derby.derbyRoomRematch_(room);
  assert.equal(room.round, 2);
  assert.equal(room.currentIdx, 0);
  assert.deepEqual(room.pending, []);
  assert.deepEqual(room.players[0].bets, []);
  assert.deepEqual(room.players[1].pickIds, []);
  assert.deepEqual(room.players[1].pickBottomIds, []);
  assert.equal(room.players[1].skipped, false);
  assert.equal(room.players[0].coins, 720);
  assert.equal(room.players[1].coins, 280);
  // Avatar/colour lists are big enough for distinct room identities.
  assert.ok(derby.DERBY_AVATARS.length >= derby.DERBY_ROOM_MAX);
  assert.ok(derby.DERBY_PLAYER_COLORS.length >= derby.DERBY_ROOM_MAX);
  assert.equal(room.startCoins, 500); // rematch keeps the room's configured starting chips
});

check("pass & play room: starting chips default to 500 and accept presets or custom amounts", () => {
  assert.equal(derby.DERBY_ROOM_START_COINS, 500);
  assert.deepEqual(derby.DERBY_ROOM_CHIP_PRESETS, [250, 500, 1000, 2000]);
  const profiles = [{ id: "a", name: "A" }, { id: "b", name: "B" }];
  // Default (no amount / invalid amount) falls back to 500.
  assert.equal(derby.derbyRoomMake_(profiles).startCoins, 500);
  assert.equal(derby.derbyRoomMake_(profiles).players[0].coins, 500);
  assert.equal(derby.derbyRoomMake_(profiles, "").startCoins, 500);
  assert.equal(derby.derbyRoomMake_(profiles, "nope").startCoins, 500);
  // Preset and custom amounts apply to the room and every starting stack.
  for (const n of derby.DERBY_ROOM_CHIP_PRESETS) {
    const r = derby.derbyRoomMake_(profiles, n);
    assert.equal(r.startCoins, n);
    assert.ok(r.players.every(p => p.coins === n), "stack " + n);
  }
  const custom = derby.derbyRoomMake_(profiles, 1750);
  assert.equal(custom.startCoins, 1750);
  assert.equal(custom.players[1].coins, 1750);
  // Clamping: whole numbers only, bounded 100–10,000, invalid values fall back.
  assert.equal(derby.derbyRoomMake_(profiles, 25).startCoins, 100);
  assert.equal(derby.derbyRoomMake_(profiles, 99999).startCoins, 10000);
  assert.equal(derby.derbyRoomMake_(profiles, 1234.9).startCoins, 1234);
  assert.equal(derby.derbyRoomClampChips_(1500), 1500);
  assert.equal(derby.derbyRoomClampChips_("", 750), 750);
  assert.equal(derby.derbyRoomClampChips_(0, 750), 750);
  assert.equal(derby.derbyRoomClampChips_(-5, 750), 750);
  assert.equal(derby.derbyRoomClampChips_(50, 750), 100);
  assert.equal(derby.derbyRoomClampChips_(50000, 750), 10000);
  // Rematch keeps the configured starting amount for future resets.
  derby.derbyRoomRematch_(custom);
  assert.equal(custom.startCoins, 1750);
});

check("pass & play room: losing bettors keep their remaining stack (stake hold regression)", () => {
  const form = H.map(() => 1);
  const order = ALL_IDS.slice();
  const mkBet = (market, aId, bId, stake) => {
    const key = derby.derbyPairKey_(H, byId(aId), byId(bId));
    return { id: market + ":" + key, market: market, key: key, aId: aId, bId: bId, stake: stake, oddsRaw: 2 };
  };
  // 4 × 10 losing top-2 bets against the actual order → stake 40 held, should keep 460.
  const losingBets = [
    mkBet("pair", order[0], order[2], 10),
    mkBet("pair", order[0], order[3], 10),
    mkBet("pair", order[0], order[4], 10),
    mkBet("pair", order[0], order[5], 10)
  ];
  const players = [{ pid: "a", name: "A", coins: 500, bets: losingBets }];
  const hold = derby.derbyRoomHoldStakes_(players);
  assert.equal(hold.bad, null);
  assert.equal(hold.snap.length, 1);
  assert.equal(hold.snap[0].stake, 40);
  assert.equal(hold.snap[0].coins, 460); // coins AFTER holding the stake, the field settlement builds on
  assert.equal(players[0].coins, 500); // helper itself doesn't mutate the live player
  const settledLose = derby.derbyRoomSettle_(hold.snap, order, C, form, H, "meadow").players[0];
  assert.equal(settledLose.stake, 40);
  assert.equal(settledLose.payout, 0);
  assert.equal(settledLose.net, -40);
  assert.equal(settledLose.coins, 460); // regression: used to become 0
  // Winning slip: remaining stack + payout.
  const topKeyBet = mkBet("pair", order[0], order[1], 20);
  const winHold = derby.derbyRoomHoldStakes_([{ pid: "b", name: "B", coins: 500, bets: [topKeyBet] }]);
  assert.equal(winHold.snap[0].coins, 480);
  const settledWin = derby.derbyRoomSettle_(winHold.snap, order, C, form, H, "meadow").players[0];
  assert.ok(settledWin.payout > 20);
  assert.equal(settledWin.coins, 480 + settledWin.payout);
  assert.equal(settledWin.net, settledWin.payout - 20);
  // Stakes larger than the stack are rejected; skipped players / no-bet players aren't pooled.
  assert.ok(derby.derbyRoomHoldStakes_([{ pid: "c", coins: 5, bets: [mkBet("pair", order[0], order[1], 10)] }]).bad);
  assert.equal(derby.derbyRoomHoldStakes_([
    { pid: "d", coins: 500, skipped: true, bets: [topKeyBet] },
    { pid: "e", coins: 500, bets: [] }
  ]).snap.length, 0);
});

check("room player history and net-chips leaderboard", () => {
  const profiles = [
    { id: "a", name: "Aisyah", avatar: "🐱", color: "#e11d48" },
    { id: "b", name: "Bala", avatar: "🐶", color: "#2563eb" },
    { id: "c", name: "Chen", avatar: "🦊", color: "#16a34a" }
  ];
  // Round 1: A wins +69, B loses −40, C sits out.
  let stats = derby.derbyRoomRecordResults_({}, [
    { pid: "a", stake: 10, net: 69, coins: 559, bets: [{}] },
    { pid: "b", stake: 40, net: -40, coins: 460, bets: [{}, {}] },
    { pid: "c", stake: 0, net: 0, coins: 500, bets: [] }
  ], 1000);
  assert.equal(stats.c, undefined); // no bet → no history
  assert.deepEqual(stats.a, { rounds: 1, wins: 1, netChips: 69, bestStack: 559, recent: [69], lastAt: 1000 });
  assert.deepEqual(stats.b, { rounds: 1, wins: 0, netChips: -40, bestStack: 460, recent: [-40], lastAt: 1000 });
  // Round 2: A small loss −20; B big win +200. C still no races.
  stats = derby.derbyRoomRecordResults_(stats, [
    { pid: "a", stake: 20, net: -20, coins: 539, bets: [{}] },
    { pid: "b", stake: 100, net: 200, coins: 660, bets: [{}] }
  ], 2000);
  assert.equal(stats.a.rounds, 2);
  assert.equal(stats.a.wins, 1);
  assert.equal(stats.a.netChips, 49);
  assert.deepEqual(stats.a.recent, [-20, 69]); // newest first
  assert.equal(stats.a.bestStack, 559);
  assert.equal(stats.b.rounds, 2);
  assert.equal(stats.b.wins, 1);
  assert.equal(stats.b.netChips, 160);
  assert.deepEqual(stats.b.recent, [200, -40]);
  assert.equal(stats.b.bestStack, 660);
  // Leaderboard ranks by net chips: B (+160) ahead of A (+49), C excluded (no races/not saved).
  let board = derby.derbyRoomLeaderboard_(stats, profiles);
  assert.deepEqual(board.map(r => r.name), ["Bala", "Aisyah"]);
  assert.equal(board[0].rank, 1);
  assert.equal(board[0].netChips, 160);
  assert.equal(board[1].netChips, 49);
  // Many small wins can still rank below one big win (net chips weighting).
  let s2 = {};
  for (let i = 0; i < 4; i++) s2 = derby.derbyRoomRecordResults_(s2, [{ pid: "c", stake: 10, net: 20, coins: 520, bets: [{}] }], 3000 + i);
  s2 = derby.derbyRoomRecordResults_(s2, [{ pid: "a", stake: 10, net: 90, coins: 590, bets: [{}] }], 3100);
  // C: 4 wins / +80 net; A: 1 win / +90 net → A still leads on chips.
  board = derby.derbyRoomLeaderboard_(s2, profiles);
  assert.deepEqual(board.map(r => r.name), ["Aisyah", "Chen"]);
  assert.equal(board[0].wins, 1);
  assert.ok(board[0].netChips > board[1].netChips);
  // Recent history is capped at the last 5 rounds; bestStack never decreases.
  let s3 = {};
  for (let i = 0; i < 7; i++) s3 = derby.derbyRoomRecordResults_(s3, [{ pid: "a", stake: 10, net: i + 1, coins: 600 - i, bets: [{}] }], i + 1);
  assert.equal(s3.a.rounds, 7);
  assert.equal(s3.a.recent.length, 5);
  assert.deepEqual(s3.a.recent, [7, 6, 5, 4, 3]);
  assert.equal(s3.a.bestStack, 600);
  // Empty/deleted profiles aren't shown.
  assert.deepEqual(derby.derbyRoomLeaderboard_(stats, []), []);
  assert.deepEqual(derby.derbyRoomLeaderboard_({}, profiles), []);
});

check("room loans: validation, available chips, auto-repay and overview", () => {
  const players = [
    { pid: "a", name: "Aisyah", coins: 500, bets: [{ stake: 100 }, { stake: 50 }] },
    { pid: "b", name: "Bala", coins: 50, bets: [] },
    { pid: "c", name: "Chen", coins: 0, bets: [] }
  ];
  // Lendable/repaid chips exclude whatever is staked on the player's live slip.
  assert.equal(derby.derbyRoomReserved_(players[0]), 150);
  assert.equal(derby.derbyRoomAvailable_(players[0]), 350);
  assert.equal(derby.derbyRoomAvailable_(players[1]), 50);
  assert.equal(derby.derbyRoomAvailable_(players[2]), 0);
  // Loan normalisation: drop self/unknown/bad/duplicate loans.
  const norm = derby.derbyRoomLoansNorm_([
    { lenderPid: "a", borrowerPid: "b", amount: 100 },
    { lenderPid: "a", borrowerPid: "b", amount: 50 }, // duplicate borrower
    { lenderPid: "b", borrowerPid: "b", amount: 10 }, // self
    { lenderPid: "x", borrowerPid: "c", amount: 10 }, // unknown lender
    { lenderPid: "b", borrowerPid: "c", amount: 0 }, // bad amount
    { lenderPid: "b", borrowerPid: "c", amount: -5 }
  ], players);
  assert.deepEqual(norm, [{ lenderPid: "a", borrowerPid: "b", amount: 100 }]);
  // Overview lists what a player owes / is owed.
  const infoB = derby.derbyRoomLoanInfo_(norm, players, "b");
  assert.equal(infoB.borrowing.amount, 100);
  assert.equal(infoB.borrowing.lenderName, "Aisyah");
  const infoA = derby.derbyRoomLoanInfo_(norm, players, "a");
  assert.equal(infoA.borrowing, null);
  assert.equal(infoA.lending.length, 1);
  assert.equal(infoA.lending[0].borrowerName, "Bala");
  // Auto-repay only for borrowers who placed a bet this round; pays up to the remaining stack.
  const ap = [
    { pid: "a", name: "Aisyah", coins: 400, bets: [] },
    { pid: "b", name: "Bala", coins: 240, bets: [{ stake: 10 }] },
    { pid: "c", name: "Chen", coins: 80, bets: [] }
  ];
  const loans = [
    { lenderPid: "a", borrowerPid: "b", amount: 100 },
    { lenderPid: "a", borrowerPid: "c", amount: 50 }
  ];
  const remaining = derby.derbyRoomAutoRepay_(loans, ap, ["b"]);
  assert.equal(ap[1].coins, 140); // Bala paid 100 from 240
  assert.equal(ap[0].coins, 500);
  assert.equal(remaining.length, 1); // Bala's loan cleared; Chen didn't bet → untouched
  assert.equal(remaining[0].borrowerPid, "c");
  assert.equal(ap[2].coins, 80);
  // Shortfall: borrower pays whatever is left, loan keeps the remainder.
  const ap2 = [
    { pid: "a", name: "Aisyah", coins: 400, bets: [] },
    { pid: "b", name: "Bala", coins: 30, bets: [{ stake: 10 }] }
  ];
  const loans2 = [{ lenderPid: "a", borrowerPid: "b", amount: 100 }];
  const rem2 = derby.derbyRoomAutoRepay_(loans2, ap2, ["b"]);
  assert.equal(ap2[1].coins, 0);
  assert.equal(ap2[0].coins, 430);
  assert.deepEqual(rem2, [{ lenderPid: "a", borrowerPid: "b", amount: 70 }]);
  // Rematch keeps active loans.
  const room = derby.derbyRoomMake_([{ id: "a", name: "A" }, { id: "b", name: "B" }], 500);
  room.loans = [{ lenderPid: "a", borrowerPid: "b", amount: 75 }];
  derby.derbyRoomRematch_(room);
  assert.deepEqual(room.loans, [{ lenderPid: "a", borrowerPid: "b", amount: 75 }]);
  assert.deepEqual(derby.derbyRoomMake_([{ id: "a", name: "A" }], 500).loans, []);
});

if (failed) {
  console.error("\n" + failed + " Paw Derby check(s) failed.");
  process.exit(1);
}
console.log("\nAll Paw Derby checks passed.");
