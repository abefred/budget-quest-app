"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// derby/odds.js — Paw Derby pure game logic: pacing, accident scenarios, odds, settlement and
// race timing. Stateless (every function takes its inputs as arguments), so this is the unit-tested
// core. Loaded after config.js and before derby.js in the browser; under Node it also publishes its
// names onto globalThis + module.exports for the tests.
  // ======================= pure helpers (also used by tests) =======================
  function derbyPhaseAt_(p) {
    const ph = DERBY_CONFIG.phases;
    if (p < ph.quietUntil) return "quiet";
    if (p < ph.hazardUntil) return "hazard";
    if (p < ph.sprintStart) return "winddown";
    return "sprint";
  }
  // Warped runners (jet pack, snake legs, super jump) run a little below their finishing pace
  // until their accident fires, then surge to the line at the same pre-rolled finish time. The
  // early lag is gentle enough that they stay on screen and cross the event line with the pack.
  function derbyPreEventSpeed_() {
    const rv = DERBY_CONFIG.reveal || {};
    const p = Number(rv.preEventSpeed);
    return p > 0 && p < 1 ? p : 0.8;
  }
  // Roll a clean finisher's pacing profile: two smooth sine components that make a runner go out
  // fast and fade (positive lead) or hang back and surge late (negative lead), plus a lighter
  // double-frequency ripple. Both vanish at u=0 and u=1, so the rolled finish time and final
  // order are untouched while mid-race positions can change hands.
  function derbyRollPace_(rand) {
    const r = typeof rand === "function" ? rand : Math.random;
    const P = DERBY_CONFIG.pace || {};
    const maxLead = Number(P.maxLead) > 0 ? Number(P.maxLead) : 0;
    const maxRipple = Number(P.maxRipple) > 0 ? Number(P.maxRipple) : 0;
    return {
      a1: maxLead * (r() * 2 - 1),
      a2: maxRipple * (r() * 2 - 1)
    };
  }
  // Normalised paced progress for u = t / finish in [0,1]. Strictly increasing because the
  // configured amplitudes keep P'(u) = 1 + 2π·a1·cos(2πu) + 4π·a2·cos(4πu) > 0.
  function derbyPacedProgress_(u, a1, a2) {
    const uu = Math.max(0, Math.min(1, Number(u) || 0));
    const lead = Number(a1) || 0;
    const ripple = Number(a2) || 0;
    const p = uu + lead * Math.sin(2 * Math.PI * uu) + ripple * Math.sin(4 * Math.PI * uu);
    return Math.max(0, Math.min(1, p));
  }
  // Progress curve with a cone-trip stall: at tripAt the runner stops for tripMs (crawling a tiny
  // bit while tangled with the cone), then runs the remaining distance slightly faster so it still
  // crosses the wire at its pre-rolled finish time. Monotonic, 0 at start, 1 at finish.
  function derbyTripProgress_(r, tt, fin) {
    const a1 = Number(r.paceA1) || 0;
    const a2 = Number(r.paceA2) || 0;
    const at = x => (a1 || a2) ? derbyPacedProgress_(x / fin, a1, a2) : Math.max(0, Math.min(1, x / fin));
    const ev = Math.max(0, Math.min(fin, Number(r.tripAt) || 0));
    const stop = Math.max(0, Math.min(Number(r.tripMs) || 0, Math.max(0, fin - ev - 1)));
    if (!(ev > 0) || !(stop > 0)) return at(tt);
    if (tt <= ev) return at(tt);
    const p0 = at(ev);
    const tA = ev + stop;
    const crawl = 0.12; // still inches forward a touch during the stall
    const pA = p0 + (at(tA) - p0) * crawl;
    if (tt <= tA) return p0 + (at(tA) - p0) * crawl * ((tt - ev) / stop);
    return pA + (1 - pA) * ((tt - tA) / Math.max(1e-9, fin - tA));
  }
  // Lap progress for a runner at race time t (1 at its own finish; past the finish it keeps
  // climbing at the runner's own finishing pace so the progress bar keeps the true order).
  function derbyRunnerProgress_(r, t) {
    if (!r) return 0;
    const fin = r.finish > 0 ? r.finish : (r.time > 0 ? r.time : 0);
    if (!(fin > 0)) return 0;
    const tt = Math.max(0, Number(t) || 0);
    if (tt >= fin) return tt / fin;
    if (r.tripAt > 0 && r.tripMs > 0 && !(r.warp)) return derbyTripProgress_(r, tt, fin);
    if (!r.warp) {
      if (r.tripAt > 0 && r.tripMs > 0) return derbyTripProgress_(r, tt, fin);
      const a1 = Number(r.paceA1) || 0;
      const a2 = Number(r.paceA2) || 0;
      if (!a1 && !a2) return tt / fin;
      return derbyPacedProgress_(tt / fin, a1, a2);
    }
    const pre = derbyPreEventSpeed_();
    const ev = r.eventAt > 0 ? Math.min(fin, r.eventAt) : 0;
    if (ev <= 0 || ev >= fin) return tt / fin;
    if (tt <= ev) return (tt / fin) * pre;
    const p0 = (ev / fin) * pre;
    return p0 + ((1 - p0) * (tt - ev)) / (fin - ev);
  }
  // Race time at which a runner's progress curve reaches `line` (used for the event trigger
  // line: the slow-motion pause begins once every runner has crossed it).
  function derbyLineCrossMs_(r, line) {
    if (!r) return 0;
    const fin = r.finish > 0 ? r.finish : (r.time > 0 ? r.time : 0);
    if (!(fin > 0)) return 0;
    const L = Math.max(0, Math.min(1, Number(line) || 0));
    if (r.tripAt > 0 && r.tripMs > 0 && !r.warp) {
      if (L <= 0) return 0;
      if (L >= 1) return fin;
      // Trip curve is piecewise but monotonic: bisect on the same progress function used to draw it.
      let lo = 0, hi = fin;
      for (let i = 0; i < 32; i++) {
        const mid = (lo + hi) / 2;
        if (derbyRunnerProgress_(r, mid) < L) lo = mid; else hi = mid;
      }
      return (lo + hi) / 2;
    }
    if (!r.warp) {
      const a1 = Number(r.paceA1) || 0;
      const a2 = Number(r.paceA2) || 0;
      if (!(a1 || a2)) return L * fin;
      if (L <= 0) return 0;
      if (L >= 1) return fin;
      // Monotonic curve: bisect for the crossing time.
      let lo = 0, hi = fin;
      for (let i = 0; i < 32; i++) {
        const mid = (lo + hi) / 2;
        if (derbyPacedProgress_(mid / fin, a1, a2) < L) lo = mid; else hi = mid;
      }
      return (lo + hi) / 2;
    }
    const pre = derbyPreEventSpeed_();
    const ev = r.eventAt > 0 ? Math.min(fin, r.eventAt) : 0;
    if (ev > 0 && ev < fin) {
      const p0 = (ev / fin) * pre;
      if (L <= p0) return (L * fin) / pre;
      return ev + ((L - p0) * (fin - ev)) / (1 - p0);
    }
    return (L * fin) / pre;
  }
  function derbyTriggerAt_(runners, line) {
    const rv = DERBY_CONFIG.reveal || {};
    const L = line > 0 ? line : (rv.line > 0 ? rv.line : 0.32);
    let at = 0;
    (runners || []).forEach(r => {
      const c = derbyLineCrossMs_(r, L);
      if (c > at) at = c;
    });
    return at;
  }
  // Landing card for the event-line roulette: which twist the pre-rolled scenario produces.
  function derbyRevealOutcome_(horses, scenario) {
    const sc = scenario || { type: "clean" };
    const list = Array.isArray(horses) ? horses : [];
    const bySpecies = sp => list.find(h => h.species === sp);
    const nm = h => (h && h.name) || "";
    const type = DERBY_CARD_FACES[sc.type] ? sc.type : "clean";
    const face = DERBY_CARD_FACES[type];
    const out = { type: type, accident: type !== "clean", icon: face.icon, title: face.title, sub: "" };
    if (type === "jet") {
      const h = bySpecies("tortoise");
      out.sub = nm(h) ? nm(h) + " blasts off!" : "The tortoise blasts off!";
    } else if (type === "legs") {
      const h = bySpecies("snake");
      out.sub = nm(h) ? nm(h) + " sprouts legs!" : "The snake sprouts legs!";
    } else if (type === "chase") {
      const r = bySpecies("rabbit"), d = bySpecies("dog");
      out.sub = nm(r) && nm(d) ? nm(r) + " bolts, " + nm(d) + " chases!" : "Rabbit bolts, dog chases!";
    } else if (type === "superjump") {
      const h = bySpecies("rabbit");
      out.sub = nm(h) ? nm(h) + " bounds ahead!" : "The rabbit bounds ahead!";
    } else if (type === "explosion") {
      const i = Math.max(0, Math.min(list.length - 1, (Number(sc.explodedNum) || 1) - 1));
      const h = list[i];
      out.sub = nm(h) ? nm(h) + " is blown out!" : "A runner is blown out!";
    } else if (type === "buck") {
      const h = bySpecies("horse");
      out.sub = nm(h) ? nm(h) + " throws the rider!" : "The horse throws its rider!";
    } else if (type === "fight") {
      const d = bySpecies("dog"), c = bySpecies("cat");
      out.sub = nm(d) && nm(c) ? nm(d) + " & " + nm(c) + " brawl!" : "Cat and dog brawl!";
    } else if (type === "rabbitStop") {
      const h = bySpecies("rabbit");
      out.sub = nm(h) ? nm(h) + " freezes near the line!" : "The rabbit freezes near the line!";
    } else if (type === "mouse") {
      const h = bySpecies("cat");
      out.sub = nm(h) ? nm(h) + " chases a mouse!" : "The cat chases a mouse!";
    } else if (type === "fetch") {
      const h = bySpecies("dog");
      out.sub = nm(h) ? nm(h) + " chases the ball!" : "The dog chases the ball!";
    } else if (type === "quake") {
      out.sub = "Cracks split the track!";
    } else if (type === "hurricane") {
      out.sub = "Headwinds hit the pack!";
    } else if (type === "tornado") {
      const i = Array.isArray(sc.dnf) && sc.dnf.length ? sc.dnf[0] : -1;
      const h = i >= 0 && list[i] ? list[i] : null;
      out.sub = nm(h) ? nm(h) + " gets swept up!" : "The front-runner gets swept up!";
    } else if (type === "flood") {
      out.sub = "A wall of water sweeps in!";
    } else if (type === "storm") {
      const names = (Array.isArray(sc.dnf) ? sc.dnf : []).map(i => nm(list[i])).filter(Boolean);
      out.sub = names.length >= 2 ? names[0] + " & " + names[1] + " are struck!"
        : names.length === 1 ? names[0] + " is struck!" : "Lightning strikes the track!";
    } else if (type === "bees") {
      const i = Math.max(0, Math.min(list.length - 1, (Number(sc.beeNum) || 1) - 1));
      const h = list[i];
      out.sub = nm(h) ? "Bees sting " + nm(h) + " — off they bolt!" : "A runner gets stung and bolts!";
    } else if (type === "cactus") {
      const i = Math.max(0, Math.min(list.length - 1, (Number(sc.targetNum) || 1) - 1));
      const h = list[i];
      out.sub = nm(h) ? nm(h) + " backed into a cactus!" : "A runner backed into a cactus!";
    } else if (type === "cone") {
      const i = Math.max(0, Math.min(list.length - 1, (Number(sc.targetNum) || 1) - 1));
      const h = list[i];
      out.sub = nm(h) ? nm(h) + " tripped over a cone!" : "A runner tripped over a cone!";
    } else if (type === "rockfall") {
      const names = (Array.isArray(sc.dnf) ? sc.dnf : []).map(i => nm(list[i])).filter(Boolean);
      out.sub = names.length >= 2 ? names[0] + " & " + names[1] + " flattened!"
        : names.length === 1 ? names[0] + " gets flattened!" : "Boulders tumble down the track!";
    } else if (type === "ice") {
      const names = (Array.isArray(sc.dnf) ? sc.dnf : []).map(i => nm(list[i])).filter(Boolean);
      out.sub = names.length >= 2 ? names[0] + " & " + names[1] + " slide out!"
        : names.length === 1 ? names[0] + " slides out of control!" : "Watch that ice!";
    } else if (type === "mud") {
      const i = Math.max(0, Math.min(list.length - 1, (Number(sc.targetNum) || 1) - 1));
      const h = list[i];
      out.sub = nm(h) ? nm(h) + " sank into a mud pit!" : "A runner sank into the mud!";
    } else {
      out.sub = "No accident — full speed ahead!";
    }
    return out;
  }
  // Card types shown during the spin (length steps + 1; the last entry is always the outcome).
  // `deckOverride` lets a race pass the biome-filtered deck (only cards possible on that track).
  function derbyRevealSequence_(outcomeType, steps, startIdx, deckOverride) {
    const deck = Array.isArray(deckOverride) && deckOverride.length ? deckOverride : DERBY_REVEAL_DECK;
    const n = deck.length;
    const out = DERBY_CARD_FACES[outcomeType] ? outcomeType : "clean";
    const count = Math.max(1, Math.floor(Number(steps) || 12));
    let idx = ((Math.floor(Number(startIdx) || 0) % n) + n) % n;
    const seq = [];
    for (let k = 0; k < count; k++) {
      seq.push(deck[idx]);
      idx = (idx + 1) % n;
    }
    if (seq[seq.length - 1] === out && n > 1) {
      // The landing card must always be a change, so nudge the last spin card off the outcome.
      let j = idx;
      let guard = 0;
      while (deck[j] === out && guard < n) { j = (j + 1) % n; guard++; }
      if (deck[j] !== out) seq[seq.length - 1] = deck[j];
    }
    seq.push(out);
    return seq;
  }
  // Which card index (0..steps) is showing at normalized spin time u (0..1). The swap schedule
  // decelerates: rapid blur early, slow readable flickers right before the outcome lands.
  function derbyRevealCardIndex_(u, steps) {
    const n = Math.max(1, Math.floor(Number(steps) || 12));
    const uu = Math.max(0, Math.min(1, Number(u) || 0));
    if (uu >= 1) return n;
    return Math.min(n - 1, Math.floor(Math.pow(uu, 1 / 1.7) * n));
  }
  function derbyRelLum_(hex) {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ""));
    if (!m) return 0;
    const f = v => {
      const c = parseInt(v, 16) / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(m[1]) + 0.7152 * f(m[2]) + 0.0722 * f(m[3]);
  }
  // Readable text colour on a runner's color chip (dark ink on pale coats, white on dark).
  function derbyInkFor_(hex) {
    return derbyRelLum_(hex) > 0.179 ? "#172033" : "#ffffff";
  }
  function derbyHorseNum_(horses, horse) {
    return horses.indexOf(horse) + 1;
  }
  // Unordered pair key by runner numbers, lower number first ("1-3").
  function derbyPairKey_(horses, a, b) {
    const na = derbyHorseNum_(horses, a), nb = derbyHorseNum_(horses, b);
    return na < nb ? na + "-" + nb : nb + "-" + na;
  }
  // Resolve a pair key ("3-1" or "1-3") back to its two runners.
  function derbyPairByKey_(horses, key) {
    const m = /^(\d+)-(\d+)$/.exec(String(key || ""));
    if (!m) return null;
    let na = Number(m[1]), nb = Number(m[2]);
    if (na > nb) { const t = na; na = nb; nb = t; }
    if (na < 1 || nb > horses.length || na === nb) return null;
    return { a: horses[na - 1], b: horses[nb - 1], key: na + "-" + nb };
  }
  function derbySpeciesIdx_(horses, species) {
    return horses.findIndex(h => h.species === species);
  }
  // Resolve a biome id (or object) to its definition; unknown/missing falls back to Meadow.
  function derbyBiome_(biome) {
    if (biome && typeof biome === "object" && biome.mods) return biome;
    return DERBY_BIOMES[biome] || DERBY_BIOMES.meadow;
  }
  // Roll this round's track biome uniformly from DERBY_BIOME_ORDER. Passing `avoid` (the
  // previous round's biome) excludes it so every new round visibly changes track.
  function derbyRollBiome_(rand, avoid) {
    const r = typeof rand === "function" ? rand : Math.random;
    const pool = avoid && DERBY_BIOME_ORDER.indexOf(avoid) >= 0
      ? DERBY_BIOME_ORDER.filter(id => id !== avoid)
      : DERBY_BIOME_ORDER;
    const n = pool.length;
    const idx = Math.min(n - 1, Math.floor(Math.max(0, Math.min(0.999999999, Number(r()) || 0)) * n));
    return pool[idx];
  }
  // Biome weight multiplier for a runner (by species). Unknown species default to 1.
  function derbyBiomeMod_(horse, biome) {
    const B = derbyBiome_(biome);
    const sp = horse && typeof horse === "object" ? horse.species : horse;
    const m = B.mods ? Number(B.mods[sp]) : 1;
    return m > 0 ? m : 1;
  }
  // Roll this race's form multipliers: 1 ± formSwing for runners with base speed.
  function derbyRollForm_(horses, rand) {
    const r = typeof rand === "function" ? rand : Math.random;
    const sw = Number(DERBY_CONFIG.formSwing) > 0 ? Number(DERBY_CONFIG.formSwing) : 0;
    return horses.map(h => h.weight > 0 ? (1 - sw) + r() * sw * 2 : 1);
  }
  // Effective base weights: runner base weight × form multiplier × biome multiplier.
  // `biome` is optional (defaults to Meadow = all 1) so existing callers keep working.
  function derbyFormBaseWeights_(horses, form, biome) {
    const B = derbyBiome_(biome);
    const mods = B.mods || {};
    return horses.map((h, i) => {
      const mult = form && Number(form[i]) > 0 ? Number(form[i]) : 1;
      const bm = Number(mods[h.species]) > 0 ? Number(mods[h.species]) : 1;
      return h.weight * mult * bm;
    });
  }
  // Per-biome accident profile: clean chance + effective accident weight for every type.
  // Biome profiles apply only to the default event table (custom `ev` objects in tests keep
  // their exact supplied cleanChance/weights).
  function derbyBiomeEventProfile_(biome, ev) {
    const E = ev || DERBY_EVENTS;
    const id = derbyBiome_(biome).id;
    const B = !ev && E.biomeEvents && E.biomeEvents[id] ? E.biomeEvents[id] : null;
    const aw = E.accidentWeights || {};
    const mods = (B && B.accidentMods) || {};
    const cleanChance = B && isFinite(Number(B.cleanChance)) ? Math.max(0, Math.min(1, Number(B.cleanChance))) : E.cleanChance;
    const weights = {};
    let totalWeight = 0;
    DERBY_ACCIDENT_TYPES.forEach(k => {
      const base = Math.max(0, Number(aw[k]) || 0);
      const m = Object.prototype.hasOwnProperty.call(mods, k) ? Math.max(0, Number(mods[k]) || 0) : 1;
      const w = base * m;
      weights[k] = w;
      totalWeight += w;
    });
    return { biome: id, cleanChance: cleanChance, weights: weights, totalWeight: totalWeight };
  }
  // Card-roulette deck for a biome: only cards that can actually happen on that track.
  function derbyRevealDeck_(biome, ev) {
    const prof = derbyBiomeEventProfile_(biome, ev);
    const deck = ["clean"];
    DERBY_ACCIDENT_TYPES.forEach(k => { if (prof.weights[k] > 0) deck.push(k); });
    return deck;
  }
  // ---- disaster probability helpers (all return exact distributions over DNF subsets) ----
  // Enumerate DNF subsets of n runners with a raw probability per subset, dropping subsets that
  // leave fewer than `minSurvivors` finishers, then normalise so the list sums to 1.
  function derbySubsetWeights_(n, probFn, minSurvivors) {
    const minSurv = minSurvivors == null ? 2 : minSurvivors;
    const out = [];
    let total = 0;
    for (let mask = 0; mask < (1 << n); mask++) {
      const dnf = [];
      for (let i = 0; i < n; i++) if (mask & (1 << i)) dnf.push(i);
      if (n - dnf.length < minSurv) continue;
      const p = probFn(mask, dnf);
      if (!(p > 0)) continue;
      out.push({ dnf: dnf, prob: p });
      total += p;
    }
    if (total > 0) out.forEach(s => { s.prob = s.prob / total; });
    return out;
  }
  // Earthquake: fall chance by weight share = clamp((threshold - share) * slope + floor, floor, cap).
  function derbyQuakeFallProbs_(weights, ev) {
    const E = ev || DERBY_EVENTS;
    const Q = E.quake || DERBY_EVENTS.quake;
    const ws = weights || [];
    const total = ws.reduce((s, w) => s + Math.max(0, Number(w) || 0), 0);
    return ws.map(w => {
      const share = total > 0 ? Math.max(0, Number(w) || 0) / total : 0;
      const p = (Q.threshold - share) * Q.slope + Q.floor;
      return Math.max(Q.floor, Math.min(Q.cap, p));
    });
  }
  function derbyQuakeSubsets_(weights, ev) {
    const probs = derbyQuakeFallProbs_(weights, ev);
    const n = probs.length;
    return derbySubsetWeights_(n, mask => {
      let p = 1;
      for (let i = 0; i < n; i++) p *= (mask & (1 << i)) ? probs[i] : (1 - probs[i]);
      return p;
    }, 2);
  }
  // Flash flood: sweep chance by weight share, scaled by how well the species swims/handles water.
  function derbyFloodSweepProbs_(horses, weights, ev) {
    const E = ev || DERBY_EVENTS;
    const F = E.flood || DERBY_EVENTS.flood;
    const sf = F.speciesFactor || {};
    const ws = weights || [];
    const total = ws.reduce((s, w) => s + Math.max(0, Number(w) || 0), 0);
    return (horses || []).map((h, i) => {
      const share = total > 0 ? Math.max(0, Number(ws[i]) || 0) / total : 0;
      const base = Math.max(F.floor, Math.min(F.cap, (F.threshold - share) * F.slope));
      const fac = Number(sf[h.species]) > 0 ? Number(sf[h.species]) : 1;
      return Math.max(0.02, Math.min(0.9, base * fac));
    });
  }
  function derbyFloodSubsets_(horses, weights, ev) {
    const probs = derbyFloodSweepProbs_(horses, weights, ev);
    const n = probs.length;
    return derbySubsetWeights_(n, mask => {
      let p = 1;
      for (let i = 0; i < n; i++) p *= (mask & (1 << i)) ? probs[i] : (1 - probs[i]);
      return p;
    }, 2);
  }
  function derbyStormConfig_(ev) {
    const E = ev || DERBY_EVENTS;
    const S = E.storm || DERBY_EVENTS.storm;
    const p = Number(S.hitChance);
    return {
      p: p > 0 && p < 1 ? p : 0.18,
      maxStruck: Math.max(0, Math.floor(Number(S.maxStruck) || 0))
    };
  }
  // Thunderstorm: each runner struck independently with hitChance, capped at maxStruck in total;
  // subsets of the same size are equally likely after conditioning on the cap.
  function derbyStormSubsets_(n, ev) {
    const count = Math.max(0, Math.floor(Number(n) || 0));
    const S = derbyStormConfig_(ev);
    return derbySubsetWeights_(count, (mask, dnf) => {
      if (dnf.length > S.maxStruck) return 0;
      const k = dnf.length;
      return Math.pow(S.p, k) * Math.pow(1 - S.p, count - k);
    }, 2);
  }
  // Rockfall: slow runners are more likely to be flattened (same speed-by-share curve as quake,
  // different thresholds), capped at maxDnf so the pack is never wiped out.
  function derbyRockfallFallProbs_(weights, ev) {
    const E = ev || DERBY_EVENTS;
    const R = E.rockfall || DERBY_EVENTS.rockfall;
    const ws = weights || [];
    const total = ws.reduce((s, w) => s + Math.max(0, Number(w) || 0), 0);
    return ws.map(w => {
      const share = total > 0 ? Math.max(0, Number(w) || 0) / total : 0;
      const p = (R.threshold - share) * R.slope + R.floor;
      return Math.max(R.floor, Math.min(R.cap, p));
    });
  }
  function derbyRockfallSubsets_(weights, ev) {
    const E = ev || DERBY_EVENTS;
    const R = E.rockfall || DERBY_EVENTS.rockfall;
    const maxDnf = Math.max(0, Math.floor(Number(R.maxDnf) || 0));
    const probs = derbyRockfallFallProbs_(weights, ev);
    const n = probs.length;
    return derbySubsetWeights_(n, (mask, dnf) => {
      if (dnf.length > maxDnf) return 0;
      let p = 1;
      for (let i = 0; i < n; i++) p *= (mask & (1 << i)) ? probs[i] : (1 - probs[i]);
      return p;
    }, 2);
  }
  // Ice slide: grip-based independent slip chance (rabbit & dog sure-footed; horse, snake and
  // tortoise slide worst).
  function derbyIceSlipProbs_(horses, ev) {
    const E = ev || DERBY_EVENTS;
    const I = E.ice || DERBY_EVENTS.ice;
    const sf = I.speciesFactor || {};
    const base = Number(I.baseChance) > 0 ? Number(I.baseChance) : 0.22;
    return (horses || []).map(h => {
      const fac = Number(sf[h.species]) > 0 ? Number(sf[h.species]) : 1;
      return Math.max(0.02, Math.min(0.85, base * fac));
    });
  }
  function derbyIceSubsets_(horses, ev) {
    const probs = derbyIceSlipProbs_(horses, ev);
    const n = probs.length;
    return derbySubsetWeights_(n, mask => {
      let p = 1;
      for (let i = 0; i < n; i++) p *= (mask & (1 << i)) ? probs[i] : (1 - probs[i]);
      return p;
    }, 2);
  }
  // Tornado: always snatches the front-runner (highest weight, lowest index on ties); with
  // tornadoExtraChance a second random runner is clipped too.
  function derbyTornadoLeadIdx_(weights) {
    const ws = weights || [];
    let best = 0;
    for (let i = 1; i < ws.length; i++) {
      if ((Number(ws[i]) || 0) > (Number(ws[best]) || 0)) best = i;
    }
    return best;
  }
  function derbyTornadoSubsets_(n, weights, ev) {
    const E = ev || DERBY_EVENTS;
    const count = Math.max(0, Math.floor(Number(n) || 0));
    if (!count) return [];
    const lead = derbyTornadoLeadIdx_(weights);
    const extra = Math.max(0, Math.min(1, Number(E.tornadoExtraChance) || 0));
    const out = [{ dnf: [lead], prob: count > 1 ? 1 - extra : 1 }];
    if (count > 1 && extra > 0) {
      for (let i = 0; i < count; i++) {
        if (i === lead) continue;
        out.push({ dnf: [lead, i], prob: extra / (count - 1) });
      }
    }
    return out;
  }
  // Pick one subset from a weighted list using a single random draw.
  function derbyPickSubset_(subs, roll) {
    const list = Array.isArray(subs) ? subs : [];
    if (!list.length) return null;
    let pick = Math.max(0, Math.min(0.999999999, Number(roll) || 0));
    let chosen = list[list.length - 1];
    for (let i = 0; i < list.length; i++) {
      pick -= list[i].prob;
      if (pick < 0) { chosen = list[i]; break; }
    }
    return chosen;
  }
  // Build one scenario: type is "clean" or an accident key; explodedNum is 1-based for "explosion".
  // DNF runners have weight 0 and are listed in dnf (0-based indices). `form` scales base weights,
  // `biome` scales species weights, and `opts` supplies { dnf } for the subset types, { beeNum }
  // for the bee-swarm target or { targetNum } for the cactus / mud-pit targets (1-based).
  function derbyBuildScenario_(horses, type, explodedNum, ev, form, biome, opts) {
    const E = ev || DERBY_EVENTS;
    const t = type || "clean";
    const o = opts || {};
    const w = derbyFormBaseWeights_(horses, form, biome);
    const dnf = [];
    let ex = 0;
    let beeNum = 0;
    let targetNum = 0;
    if (t === "jet") {
      const i = derbySpeciesIdx_(horses, "tortoise");
      if (i >= 0) w[i] = E.jetWeight;
    } else if (t === "legs") {
      const i = derbySpeciesIdx_(horses, "snake");
      if (i >= 0) w[i] = E.legsWeight;
    } else if (t === "chase") {
      const r = derbySpeciesIdx_(horses, "rabbit"), d = derbySpeciesIdx_(horses, "dog");
      if (r >= 0) w[r] = E.chaseRabbitWeight;
      if (d >= 0) w[d] = E.chaseDogWeight;
    } else if (t === "explosion") {
      ex = Math.max(1, Math.min(horses.length, Number(explodedNum) || 1));
      w[ex - 1] = 0;
      dnf.push(ex - 1);
    } else if (t === "buck") {
      const i = derbySpeciesIdx_(horses, "horse");
      if (i >= 0) { w[i] = 0; dnf.push(i); }
    } else if (t === "fight") {
      const d = derbySpeciesIdx_(horses, "dog"), c = derbySpeciesIdx_(horses, "cat");
      if (d >= 0) { w[d] = 0; dnf.push(d); }
      if (c >= 0) { w[c] = 0; dnf.push(c); }
    } else if (t === "superjump") {
      const i = derbySpeciesIdx_(horses, "rabbit");
      if (i >= 0) w[i] = E.superJumpWeight;
    } else if (t === "rabbitStop") {
      const i = derbySpeciesIdx_(horses, "rabbit");
      if (i >= 0) { w[i] = 0; dnf.push(i); }
    } else if (t === "mouse") {
      const i = derbySpeciesIdx_(horses, "cat");
      if (i >= 0) { w[i] = 0; dnf.push(i); }
    } else if (t === "fetch") {
      const i = derbySpeciesIdx_(horses, "dog");
      if (i >= 0) { w[i] = 0; dnf.push(i); }
    } else if (t === "quake" || t === "flood" || t === "storm" || t === "tornado" || t === "rockfall" || t === "ice") {
      (o.dnf || []).forEach(i => {
        if (i >= 0 && i < horses.length && dnf.indexOf(i) < 0) { w[i] = 0; dnf.push(i); }
      });
    } else if (t === "cactus" || t === "mud") {
      targetNum = Math.max(1, Math.min(horses.length, Number(o.targetNum) || 1));
      w[targetNum - 1] = 0;
      dnf.push(targetNum - 1);
    } else if (t === "cone") {
      // Cone trip: no DNF — the tripped runner loses time and is less likely to finish well.
      targetNum = Math.max(1, Math.min(horses.length, Number(o.targetNum) || 1));
      const ct = E.coneTrip || DERBY_EVENTS.coneTrip || {};
      const mod = Number(ct.weightMod);
      w[targetNum - 1] *= mod > 0 ? mod : 0.55;
    } else if (t === "hurricane") {
      const hm = E.hurricaneMods || DERBY_EVENTS.hurricaneMods || {};
      horses.forEach((h, i) => {
        const m = Number(hm[h.species]);
        if (m > 0) w[i] *= m;
      });
    } else if (t === "bees") {
      beeNum = Math.max(1, Math.min(horses.length, Number(o.beeNum) || 1));
      w[beeNum - 1] = Number(E.beeBoostWeight) > 0 ? Number(E.beeBoostWeight) : 45;
    }
    return {
      type: t, jet: t === "jet", legs: t === "legs", chase: t === "chase",
      buck: t === "buck", fight: t === "fight",
      superJump: t === "superjump", rabbitStop: t === "rabbitStop",
      mouse: t === "mouse", fetch: t === "fetch",
      quake: t === "quake", hurricane: t === "hurricane", tornado: t === "tornado",
      flood: t === "flood", storm: t === "storm", bees: t === "bees",
      cactus: t === "cactus", rockfall: t === "rockfall", ice: t === "ice", mud: t === "mud",
      cone: t === "cone",
      beeNum: t === "bees" ? beeNum : 0,
      targetNum: (t === "cactus" || t === "mud" || t === "cone") ? targetNum : 0,
      explodedNum: t === "explosion" ? ex : 0,
      dnf: dnf, weights: w
    };
  }
  function derbyTotalAccidentWeight_(ev) {
    const aw = (ev || DERBY_EVENTS).accidentWeights || {};
    return DERBY_ACCIDENT_TYPES.reduce((s, k) => s + Math.max(0, Number(aw[k]) || 0), 0);
  }
  // Subset types (DNF outcome is a distribution over DNF subsets) and target types (one random
  // runner is picked 1..n) must agree between the scenario list and the sampler.
  const DERBY_SUBSET_TYPES = ["quake", "flood", "storm", "tornado", "rockfall", "ice"];
  const DERBY_TARGET_TYPES = ["bees", "cone", "cactus", "mud"];
  function derbyDisasterSubsets_(type, horses, baseWeights, ev) {
    if (type === "quake") return derbyQuakeSubsets_(baseWeights, ev);
    if (type === "flood") return derbyFloodSubsets_(horses, baseWeights, ev);
    if (type === "storm") return derbyStormSubsets_(horses.length, ev);
    if (type === "tornado") return derbyTornadoSubsets_(horses.length, baseWeights, ev);
    if (type === "rockfall") return derbyRockfallSubsets_(baseWeights, ev);
    if (type === "ice") return derbyIceSubsets_(horses, ev);
    return [];
  }
  // All accident scenarios with their exact probabilities (for the given per-race form/biome, if any).
  function derbyScenarios_(horses, ev, form, biome) {
    const E = ev || DERBY_EVENTS;
    const prof = derbyBiomeEventProfile_(biome, ev);
    const list = [];
    const clean = derbyBuildScenario_(horses, "clean", 0, E, form, biome);
    clean.prob = prof.cleanChance;
    list.push(clean);
    const totalW = prof.totalWeight;
    const acc = 1 - prof.cleanChance;
    if (totalW > 0 && acc > 0) {
      const baseWeights = derbyFormBaseWeights_(horses, form, biome);
      DERBY_ACCIDENT_TYPES.forEach(k => {
        const kw = prof.weights[k];
        if (!kw) return;
        const base = acc * kw / totalW;
        if (k === "explosion") {
          for (let ex = 1; ex <= horses.length; ex++) {
            const sc = derbyBuildScenario_(horses, "explosion", ex, E, form, biome);
            sc.prob = base / horses.length;
            list.push(sc);
          }
        } else if (DERBY_SUBSET_TYPES.indexOf(k) >= 0) {
          derbyDisasterSubsets_(k, horses, baseWeights, E).forEach(sub => {
            const sc = derbyBuildScenario_(horses, k, 0, E, form, biome, { dnf: sub.dnf });
            sc.prob = base * sub.prob;
            list.push(sc);
          });
        } else if (DERBY_TARGET_TYPES.indexOf(k) >= 0) {
          for (let b = 1; b <= horses.length; b++) {
            const opts = k === "bees" ? { beeNum: b } : { targetNum: b };
            const sc = derbyBuildScenario_(horses, k, 0, E, form, biome, opts);
            sc.prob = base / horses.length;
            list.push(sc);
          }
        } else {
          const sc = derbyBuildScenario_(horses, k, 0, E, form, biome);
          sc.prob = base;
          list.push(sc);
        }
      });
    }
    return list;
  }
  // Sample one race's accident scenario: clean, or exactly one accident.
  function derbyScenario_(horses, rand, ev, form, biome) {
    const E = ev || DERBY_EVENTS;
    const prof = derbyBiomeEventProfile_(biome, ev);
    const r = typeof rand === "function" ? rand : Math.random;
    const roll = r();
    if (roll < prof.cleanChance || prof.totalWeight <= 0) return derbyBuildScenario_(horses, "clean", 0, E, form, biome);
    let pick = ((roll - prof.cleanChance) / Math.max(1e-9, 1 - prof.cleanChance)) * prof.totalWeight;
    let type = "clean";
    for (let k = 0; k < DERBY_ACCIDENT_TYPES.length; k++) {
      const key = DERBY_ACCIDENT_TYPES[k];
      pick -= prof.weights[key];
      if (pick < 0 && prof.weights[key] > 0) { type = key; break; }
    }
    if (type === "clean") return derbyBuildScenario_(horses, "clean", 0, E, form, biome);
    const baseWeights = derbyFormBaseWeights_(horses, form, biome);
    if (type === "explosion") {
      const ex = Math.min(horses.length, Math.floor(r() * horses.length) + 1);
      return derbyBuildScenario_(horses, "explosion", ex, E, form, biome);
    }
    if (DERBY_SUBSET_TYPES.indexOf(type) >= 0) {
      const sub = derbyPickSubset_(derbyDisasterSubsets_(type, horses, baseWeights, E), r());
      return derbyBuildScenario_(horses, type, 0, E, form, biome, { dnf: sub ? sub.dnf : [] });
    }
    if (DERBY_TARGET_TYPES.indexOf(type) >= 0) {
      const b = Math.min(horses.length, Math.floor(r() * horses.length) + 1);
      const opts = type === "bees" ? { beeNum: b } : { targetNum: b };
      return derbyBuildScenario_(horses, type, 0, E, form, biome, opts);
    }
    return derbyBuildScenario_(horses, type, 0, E, form, biome);
  }
  // Probability that runners i and j finish 1st & 2nd in either order under the given weights.
  function derbyTop2Prob_(weights, i, j) {
    const total = weights.reduce((s, w) => s + w, 0);
    const wi = weights[i], wj = weights[j];
    if (!(wi > 0) || !(wj > 0)) return 0;
    if (total - wi <= 0 || total - wj <= 0) return 0;
    return (wi / total) * (wj / (total - wi)) + (wj / total) * (wi / (total - wj));
  }
  // Event-weighted probability that runners a and b are the winning pair (top two finishers).
  function derbyPairProb_(horses, a, b, ev, form, biome) {
    const i = horses.indexOf(a), j = horses.indexOf(b);
    if (i < 0 || j < 0 || i === j) return 0;
    const list = derbyScenarios_(horses, ev, form, biome);
    let p = 0;
    for (let k = 0; k < list.length; k++) p += list[k].prob * derbyTop2Prob_(list[k].weights, i, j);
    return p;
  }
  function derbyPairOdds_(horses, a, b, rtp, form, biome) {
    const r = typeof rtp === "number" ? rtp : DERBY_CONFIG.rtp;
    return r / derbyPairProb_(horses, a, b, null, form, biome);
  }
  // Displayed odds are rounded to 1 decimal below 100 and whole numbers at 100+, and the payout
  // uses that same displayed number so stake × shown odds always matches the coins you get back.
  function derbyDisplayOdds_(odds) {
    if (!isFinite(odds) || odds <= 0) return 0;
    return odds >= 100 ? Math.round(odds) : Math.round(odds * 10) / 10;
  }
  // Cool-to-warm payout tier for an odds cell: 0 = favourite (cyan) ... 4 = longshot (rose).
  function derbyOddsTier_(odds) {
    const o = Number(odds) || 0;
    if (o <= 6) return 0;
    if (o <= 12) return 1;
    if (o <= 25) return 2;
    if (o <= 60) return 3;
    return 4;
  }
  function derbyPairPayout_(stake, horses, a, b, rtp, form, biome) {
    const odds = derbyPairOdds_(horses, a, b, rtp, form, biome);
    return Math.max(0, Math.round(stake * derbyDisplayOdds_(odds)));
  }
  // Exact probability that runners a and b are the LAST TWO finishers (either order) among the
  // active (non-DNF) runners under weighted sampling without replacement. Subset DP over the
  // other runners: dp[mask] is the chance exactly those runners were drawn before either a or b;
  // reaching "all others drawn" means a and b are the bottom two. Zero-weight runners (the
  // tortoise) follow the same rule the race simulator uses (they are only drawn once every
  // positive weight is gone).
  function derbyBottom2ProbWeights_(weights, active, a, b) {
    const idxs = Array.isArray(active) ? active.filter(i => i >= 0 && i < weights.length) : weights.map((_, i) => i);
    if (a === b || idxs.indexOf(a) < 0 || idxs.indexOf(b) < 0) return 0;
    const others = idxs.filter(i => i !== a && i !== b);
    const m = others.length;
    if (m === 0) return 1;
    const wt = i => Math.max(0, Number(weights[i]) || 0);
    const wa = wt(a), wb = wt(b);
    const states = 1 << m;
    const dp = new Array(states).fill(0);
    dp[0] = 1;
    for (let mask = 0; mask < states; mask++) {
      const p = dp[mask];
      if (!p) continue;
      let remSum = wa + wb;
      let remCount = 2; // a and b are both still in the pool
      for (let k = 0; k < m; k++) {
        if (!(mask & (1 << k))) { remSum += wt(others[k]); remCount++; }
      }
      for (let k = 0; k < m; k++) {
        if (mask & (1 << k)) continue;
        const wk = wt(others[k]);
        if (remSum > 0) {
          if (wk > 0) dp[mask | (1 << k)] += p * (wk / remSum);
        } else {
          // Degenerate all-zero-weight pool: every remaining runner is equally likely.
          dp[mask | (1 << k)] += p / remCount;
        }
      }
    }
    return Math.max(0, Math.min(1, dp[states - 1]));
  }
  // Event-weighted probability that runners a and b are the bottom two (last & 2nd last) —
  // DNF runners are not part of the finishing order.
  function derbyBottom2Prob_(horses, a, b, ev, form, biome) {
    const i = horses.indexOf(a), j = horses.indexOf(b);
    if (i < 0 || j < 0 || i === j) return 0;
    const list = derbyScenarios_(horses, ev, form, biome);
    let p = 0;
    for (let k = 0; k < list.length; k++) {
      const sc = list[k];
      const dnf = sc.dnf || [];
      const active = [];
      for (let t = 0; t < horses.length; t++) if (dnf.indexOf(t) < 0) active.push(t);
      p += sc.prob * derbyBottom2ProbWeights_(sc.weights, active, i, j);
    }
    return p;
  }
  function derbyBottom2Odds_(horses, a, b, rtp, form, biome) {
    const r = typeof rtp === "number" ? rtp : DERBY_CONFIG.rtp;
    const p = derbyBottom2Prob_(horses, a, b, null, form, biome);
    return p > 0 ? r / p : 0;
  }
  function derbyBottom2Payout_(stake, horses, a, b, rtp, form, biome) {
    const odds = derbyBottom2Odds_(horses, a, b, rtp, form, biome);
    return Math.max(0, Math.round(stake * derbyDisplayOdds_(odds)));
  }
  // Fisher-Yates shuffle of the roster for a fresh round. `prev` lets us avoid repeating the
  // exact same order twice in a row (so New Odds always visibly reshuffles the numbers).
  function derbyShuffleCast_(prev, rand) {
    const r = typeof rand === "function" ? rand : Math.random;
    const list = DERBY_CONFIG.horses.slice();
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.min(i, Math.floor(r() * (i + 1)));
      const t = list[i]; list[i] = list[j]; list[j] = t;
    }
    const prevIds = Array.isArray(prev) ? prev.map(h => (h && typeof h === "object" ? h.id : h)) : [];
    const same = prevIds.length === list.length && list.every((h, i) => h.id === prevIds[i]);
    if (same && list.length > 1) {
      const t = list[0]; list[0] = list[1]; list[1] = t;
    }
    return list;
  }
  // Saved history was once stored as number-pair keys ("1-2"). Shuffle makes numbers change
  // every round, so history is stored and shown as racer names ("Mochi & Pepper"); migrate once.
  function derbyMigrateHistory_(hist, horses) {
    const roster = Array.isArray(horses) && horses.length ? horses : DERBY_CONFIG.horses;
    const out = [];
    (Array.isArray(hist) ? hist : []).forEach(k => {
      if (typeof k !== "string") return;
      const s = k.trim();
      if (!s) return;
      const m = /^(\d+)-(\d+)$/.exec(s);
      if (m) {
        let na = Number(m[1]), nb = Number(m[2]);
        if (na > nb) { const t = na; na = nb; nb = t; }
        const a = roster[na - 1], b = roster[nb - 1];
        if (a && b && na !== nb) out.push(a.name + " & " + b.name);
      } else {
        out.push(s);
      }
    });
    return out.slice(0, DERBY_CONFIG.historySize || 5);
  }
  // Full finishing order by weighted sampling without replacement (first pick = winner).
  // Zero-weight runners are only picked once every positive-weight runner is gone.
  function derbyFinishOrder_(horses, rand, weights) {
    const pool = horses.map((h, i) => ({ h: h, w: weights ? Number(weights[i]) || 0 : h.weight }));
    const order = [];
    while (pool.length) {
      const total = pool.reduce((s, x) => s + x.w, 0);
      let roll = (typeof rand === "function" ? rand() : Math.random()) * total;
      let idx = pool.length - 1;
      if (total > 0) {
        for (let k = 0; k < pool.length; k++) {
          roll -= pool[k].w;
          if (roll < 0) { idx = k; break; }
        }
      }
      order.push(pool.splice(idx, 1)[0].h);
    }
    return order;
  }
  // Adds free coins for elapsed whole intervals (capped) and advances lastGrantAt.
  // Returns the number of coins actually added.
  function derbyApplyGrant_(state, now, cfg) {
    const c = cfg || DERBY_CONFIG;
    if (state.coins >= c.maxCoins) { state.lastGrantAt = now; return 0; }
    const periods = Math.floor((now - (state.lastGrantAt || now)) / c.grantIntervalMs);
    if (periods <= 0) return 0;
    const before = state.coins;
    state.coins = Math.min(c.maxCoins, state.coins + periods * c.grantCoins);
    state.lastGrantAt = (state.lastGrantAt || now) + periods * c.grantIntervalMs;
    return state.coins - before;
  }
  // The player's stake is already held (deducted from coins) when the race starts; settlement adds
  // the payout (0 on a loss, stake × odds on a win) and returns the profit/loss as `net`.
  // pickKey is the unordered pair the player chose; orderIds is the finishing order of the
  // survivors (first id = winner, second = runner-up); a DNF runner is absent from orderIds.
  // bet: { market: "pair", key: "1-2" } (1st & 2nd) or { market: "bottom", key: "1-2" }
  // (last & 2nd last, either order). Both markets match on an unordered pair key.
  // `horses` is the round's cast (number order); defaults to the canonical roster.
  // A matched bet whose rounded return is no better than the stake is a push: the stake comes
  // back, net 0, and it does not count as a win.
  function derbySettleBet_(state, bet, stake, orderIds, cfg, form, horses, biome) {
    const c = cfg || DERBY_CONFIG;
    const roster = Array.isArray(horses) && horses.length ? horses : c.horses;
    const ids = Array.isArray(orderIds) ? orderIds : [];
    const first = roster.find(h => h.id === ids[0]) || roster[0];
    const second = roster.find(h => h.id === ids[1]) || roster.find(h => h !== first);
    const lastH = roster.find(h => h.id === ids[ids.length - 1]) || second || first;
    const secondLastH = ids.length > 1 ? roster.find(h => h.id === ids[ids.length - 2]) : null;
    const lastIdx = ids.length ? ids[ids.length - 1] : (lastH ? lastH.id : "");
    const secondLastIdx = ids.length > 1 ? ids[ids.length - 2] : "";
    const top2 = derbyPairKey_(roster, first, second);
    const pTop = derbyPairByKey_(roster, top2);
    const top2Names = pTop && pTop.a && pTop.b ? pTop.a.name + " & " + pTop.b.name : "";
    const bottom2 = secondLastH ? derbyPairKey_(roster, secondLastH, lastH) : "";
    const market = bet && bet.market === "bottom" ? "bottom" : "pair";
    let matched = false;
    let rawPay = 0;
    if (market === "bottom") {
      matched = !!bet && !!bottom2 && bet.key === bottom2;
      if (matched) {
        const p = derbyPairByKey_(roster, bet.key);
        if (p) rawPay = derbyBottom2Payout_(stake, roster, p.a, p.b, c.rtp, form, biome);
      }
    } else {
      matched = !!bet && bet.key === top2;
      if (matched) {
        const p = derbyPairByKey_(roster, bet.key);
        if (p) rawPay = derbyPairPayout_(stake, roster, p.a, p.b, c.rtp, form, biome);
      }
    }
    const push = matched && rawPay <= stake;
    const payout = push ? stake : rawPay;
    const won = matched && !push;
    const net = payout - stake;
    state.coins = Math.max(0, state.coins + payout);
    state.races = (state.races || 0) + 1;
    if (won) state.wins = (state.wins || 0) + 1;
    const hist = Array.isArray(state.history) ? state.history.slice() : [];
    hist.unshift(top2Names);
    state.history = hist.slice(0, c.historySize || 5);
    return {
      market: market, matched: matched, push: push, won: won, payout: payout, net: net,
      top2: top2, top2Names: top2Names, bottom2: bottom2, lastId: lastIdx, secondLastId: secondLastIdx, order: ids.slice()
    };
  }
  // Settle a whole bet slip (multiple independent selections) against one finishing order.
  // Each bet is { id, market: "pair"|"bottom", key, stake, aId, bId }; every row uses the same
  // rounding/push rules as derbySettleBet_. The race counts once and wins increments once if any
  // row won; history records the race's actual top two names.
  function derbySettleSlip_(state, bets, orderIds, cfg, form, horses, biome) {
    const c = cfg || DERBY_CONFIG;
    const roster = Array.isArray(horses) && horses.length ? horses : c.horses;
    const ids = Array.isArray(orderIds) ? orderIds : [];
    const first = roster.find(h => h.id === ids[0]) || roster[0];
    const second = roster.find(h => h.id === ids[1]) || roster.find(h => h !== first);
    const lastH = roster.find(h => h.id === ids[ids.length - 1]) || second || first;
    const secondLastH = ids.length > 1 ? roster.find(h => h.id === ids[ids.length - 2]) : null;
    const lastIdx = ids.length ? ids[ids.length - 1] : (lastH ? lastH.id : "");
    const secondLastIdx = ids.length > 1 ? ids[ids.length - 2] : "";
    const top2 = derbyPairKey_(roster, first, second);
    const pTop = derbyPairByKey_(roster, top2);
    const top2Names = pTop && pTop.a && pTop.b ? pTop.a.name + " & " + pTop.b.name : "";
    const bottom2 = secondLastH ? derbyPairKey_(roster, secondLastH, lastH) : "";
    const list = Array.isArray(bets) ? bets : [];
    const results = [];
    let totalStake = 0, totalPayout = 0, wonCount = 0, pushCount = 0;
    list.forEach(b => {
      const market = b && b.market === "bottom" ? "bottom" : "pair";
      const stake = Math.max(0, Math.floor(Number(b && b.stake) || 0));
      const key = b && b.key ? String(b.key) : "";
      const actualKey = market === "bottom" ? bottom2 : top2;
      const matched = !!key && key === actualKey;
      let rawPay = 0;
      if (matched) {
        const p = derbyPairByKey_(roster, key);
        if (p) rawPay = market === "bottom"
          ? derbyBottom2Payout_(stake, roster, p.a, p.b, c.rtp, form, biome)
          : derbyPairPayout_(stake, roster, p.a, p.b, c.rtp, form, biome);
      }
      const push = matched && rawPay <= stake;
      const payout = push ? stake : rawPay;
      const won = matched && !push;
      const net = payout - stake;
      totalStake += stake;
      totalPayout += payout;
      if (won) wonCount++;
      if (push) pushCount++;
      results.push({
        id: b && b.id ? String(b.id) : (market + ":" + key),
        market: market, key: key, stake: stake, matched: matched, push: push, won: won,
        payout: payout, net: net,
        aId: b && b.aId ? b.aId : "", bId: b && b.bId ? b.bId : "",
        oddsRaw: b && Number(b.oddsRaw) > 0 ? Number(b.oddsRaw) : 0
      });
    });
    const net = totalPayout - totalStake;
    const won = wonCount > 0;
    state.coins = Math.max(0, (Number(state.coins) || 0) + totalPayout);
    state.races = (state.races || 0) + 1;
    if (won) state.wins = (state.wins || 0) + 1;
    const hist = Array.isArray(state.history) ? state.history.slice() : [];
    hist.unshift(top2Names);
    state.history = hist.slice(0, c.historySize || 5);
    return {
      bets: results, totalStake: totalStake, totalPayout: totalPayout, net: net,
      won: won, wonCount: wonCount, pushCount: pushCount,
      top2: top2, top2Names: top2Names, bottom2: bottom2,
      lastId: lastIdx, secondLastId: secondLastIdx, order: ids.slice()
    };
  }
  // Original pair-market entry point kept for callers/tests.
  function derbySettle_(state, pickKey, stake, orderIds, cfg, form, biome) {
    const c = cfg || DERBY_CONFIG;
    return derbySettleBet_(state, { market: "pair", key: pickKey }, stake, orderIds, c, form, c.horses, biome);
  }
  // Local calendar week key (Monday start) for the weekly net line.
  function derbyWeekKey_(ts) {
    const d = new Date(typeof ts === "number" ? ts : Date.now());
    const day = (d.getDay() + 6) % 7; // Monday = 0
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - day);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  // Race timing plan. finishTimes maps horse id -> race-time (ms) it crosses the line.
  // The result waits until every finisher has completely crossed (maxFinish + DERBY_FINISH_SETTLE_MS
  // clears the last runner's whole body past the post), then finishers keep coasting out behind
  // the result until endT. Photo finishes get a slow-motion window around the line.
  function derbyRacePlan_(finishTimes, finisherIds, duration, exitMs) {
    const ids = Array.isArray(finisherIds) ? finisherIds : [];
    const dur = duration > 0 ? duration : DERBY_CONFIG.raceDurationMs;
    const ft = finishTimes || {};
    const topGapMs = ids.length > 1 ? (ft[ids[1]] - dur) : Infinity;
    // Tight window: since the 1st->2nd gap is 0.6%–1.0% of the race, 0.7% means only the tightest
    // quarter of close finishes get the "Photo finish!" label and slow-mo.
    const photoFinish = topGapMs <= dur * 0.007;
    const maxFinish = ids.reduce((m, id) => Math.max(m, ft[id] || dur), dur);
    const podiumId = ids.length ? ids[Math.min(2, ids.length - 1)] : null;
    const podiumFinish = podiumId != null ? (ft[podiumId] || dur) : dur;
    const cutT = maxFinish + DERBY_FINISH_SETTLE_MS;
    const exitTailMs = Math.round(DERBY_EXIT_HOLD_MS * (1 - DERBY_EXIT_HOLD_FACTOR));
    const endT = Math.max(cutT, maxFinish + (exitMs || 0) + exitTailMs + 250);
    const slowRate = 0.4;
    let slowStart = null, slowEnd = null;
    if (photoFinish) {
      slowStart = Math.max(0, dur - 800);
      slowEnd = Math.max(slowStart + 400, Math.min(cutT - 120, podiumFinish + 170));
    }
    return {
      photoFinish: photoFinish, topGapMs: topGapMs, maxFinish: maxFinish,
      cutT: cutT, endT: endT, slowStart: slowStart, slowEnd: slowEnd, slowRate: slowRate
    };
  }
  // Progress-bar state at race-time t. Normal finishers are scored by t / finish (never clamped
  // to 1) so once they cross they keep their real finishing order instead of tying and falling
  // back to race-number order. Returns per-runner state plus the active order, front first.
  function derbyProgressState_(runners, t) {
    const items = (runners || []).map(r => {
      let out = false;
      let done = false;
      let score = 0;
      const lateOut = r.quakeFall || r.floodSwept || r.struck || r.tornado || r.rockfall || r.ice || r.cactus || r.mud;
      if ((r.exploded || r.fight || r.buck || r.rabbitStop || r.mouse || r.fetch || lateOut) && t >= r.eventAt) out = true;
      if (r.exploded) score = Math.min(1, t / r.time) * 0.9;
      else if (r.fight || r.buck || r.rabbitStop || r.mouse || r.fetch || lateOut) score = Math.min(1, t / r.time);
      else {
        // Score uses the same progress curve as the on-track position (jet/legs/super-jump
        // runners lag gently then surge after their event), so the progress dots always rank
        // runners in the same order they appear on track.
        score = derbyRunnerProgress_(r, t);
        done = t >= r.finish;
      }
      return { id: r.horse ? r.horse.id : "", out: out, score: score, done: done, finish: r.finish || r.time || 0 };
    });
    const active = items.filter(it => !it.out)
      .sort((a, b) => b.score - a.score || (a.finish - b.finish))
      .map(it => it.id);
    return { items: items, active: active };
  }

  if (typeof module !== "undefined" && module.exports) {
    const api = { derbyPhaseAt_, derbyPreEventSpeed_, derbyRollPace_, derbyPacedProgress_, derbyRunnerProgress_, derbyLineCrossMs_, derbyTriggerAt_, derbyRevealOutcome_, derbyRevealSequence_, derbyRevealCardIndex_, derbyRelLum_, derbyInkFor_, derbyHorseNum_, derbyPairKey_, derbyPairByKey_, derbySpeciesIdx_, derbyBiome_, derbyRollBiome_, derbyBiomeMod_, derbyRollForm_, derbyFormBaseWeights_, derbyBiomeEventProfile_, derbyRevealDeck_, derbySubsetWeights_, derbyQuakeFallProbs_, derbyQuakeSubsets_, derbyFloodSweepProbs_, derbyFloodSubsets_, derbyStormConfig_, derbyStormSubsets_, derbyRockfallFallProbs_, derbyRockfallSubsets_, derbyIceSlipProbs_, derbyIceSubsets_, derbyTornadoLeadIdx_, derbyTornadoSubsets_, derbyPickSubset_, derbyBuildScenario_, derbyTotalAccidentWeight_, DERBY_SUBSET_TYPES, DERBY_TARGET_TYPES, derbyDisasterSubsets_, derbyScenarios_, derbyScenario_, derbyTop2Prob_, derbyPairProb_, derbyPairOdds_, derbyDisplayOdds_, derbyOddsTier_, derbyPairPayout_, derbyBottom2ProbWeights_, derbyBottom2Prob_, derbyBottom2Odds_, derbyBottom2Payout_, derbyShuffleCast_, derbyMigrateHistory_, derbyFinishOrder_, derbyApplyGrant_, derbySettleBet_, derbySettleSlip_, derbySettle_, derbyWeekKey_, derbyRacePlan_, derbyProgressState_ };
    Object.assign(globalThis, api);
    module.exports = api;
  }
