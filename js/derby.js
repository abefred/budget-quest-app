"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// derby.js — local-only "Paw Derby" mini-game page: pick a pair of mixed-species runners on the
// arcade odds board, stake Paw Coins, then watch a close-up side-scrolling race. Accidents
// (tortoise jet, snake legs, rabbit super jump, dog chase, explosion, buck, brawl, rabbit's late
// stop, cat chasing a mouse, dog chasing a ball) really change the result and are priced into
// the odds so every pair still returns ~94% over time. Paw Coins are free on a timer and never
// touch XP, streaks or the Sheet.
  const DERBY_CONFIG = {
    welcomeCoins: 500,
    grantCoins: 100,
    grantIntervalMs: 10 * 60 * 1000,
    maxCoins: 2000,
    stakes: [10, 25, 50, 100],
    rtp: 0.94, // expected return: 94% of staked coins paid back over time
    raceDurationMs: 16000,
    historySize: 5,
    // Per-race form: each runner's base speed weight is multiplied by 1 ± formSwing, so the
    // odds board genuinely changes every race.
    formSwing: 0.18,
    // After crossing the finish line, runners keep galloping off the right side of the screen.
    exitSpeed: 165, // px per second
    // Pacing windows as a fraction of the race: calm opening, hazard window (with a telegraph
    // before any accident), wind-down, then a clean final sprint.
    phases: { quietUntil: 0.28, hazardUntil: 0.72, sprintStart: 0.85, telegraphMs: 600 },
    // Mixed-species lineup, fastest to slowest by base weight. Numbers on the board are the
    // 1-based positions in this list. The tortoise has weight 0: it always loses unless an
    // accident happens (its jet event, etc.).
    // color = main natural coat/shell color, accent = light markings, detail = dark markings.
    horses: [
      { id: "mochi", name: "Mochi", species: "horse", speciesName: "Horse", icon: "🐎", weight: 32, color: "#9b5228", accent: "#f5efe6", detail: "#3d2414" },
      { id: "pepper", name: "Pepper", species: "dog", speciesName: "Dog", icon: "🐕", weight: 25, color: "#5b738c", accent: "#f1f5f9", detail: "#3f4c5c" },
      { id: "biscuit", name: "Biscuit", species: "rabbit", speciesName: "Rabbit", icon: "🐇", weight: 21, color: "#f1eadf", accent: "#f0a3b4", detail: "#d8cbb8" },
      { id: "noodle", name: "Noodle", species: "cat", speciesName: "Cat", icon: "🐈", weight: 14, color: "#e18a2e", accent: "#fbe7c6", detail: "#b9651a" },
      { id: "midnight", name: "Midnight", species: "snake", speciesName: "Snake", icon: "🐍", weight: 8, color: "#1e8050", accent: "#d9e88a", detail: "#145c38" },
      { id: "boba", name: "Boba", species: "tortoise", speciesName: "Tortoise", icon: "🐢", weight: 0, color: "#68742c", accent: "#9aa651", detail: "#3b4418" }
    ]
  };
  // 70% of races are clean and follow base speed; 30% get exactly one accident, picked by
  // the weights below. Accident chances are baked into the pair odds.
  const DERBY_EVENTS = {
    cleanChance: 0.70,
    accidentWeights: {
      jet: 18,       // tortoise pops a jet pack
      legs: 16,      // snake sprouts legs when it is trailing
      chase: 14,     // dog lunges after the rabbit (rabbit bolts, dog gets distracted)
      explosion: 18, // a random runner is blown off the track (DNF)
      buck: 16,      // horse throws the rider and bolts the other way (DNF)
      fight: 18,     // cat and dog stop to brawl instead of racing (both DNF)
      superjump: 14, // rabbit springs into huge super jumps and bounds ahead
      rabbitStop: 10,// rabbit freezes just short of the line and everyone passes it (DNF)
      mouse: 12,     // cat spots a mouse and chases it instead of racing (DNF)
      fetch: 12      // dog spots a ball and bolts after it instead of racing (DNF)
    },
    jetWeight: 70,
    legsWeight: 40,
    chaseRabbitWeight: 38,
    chaseDogWeight: 8,
    superJumpWeight: 52
  };
  const DERBY_ACCIDENT_TYPES = ["jet", "legs", "chase", "superjump", "explosion", "buck", "fight", "rabbitStop", "mouse", "fetch"];
  const DERBY_KEY = "bq.derby";
  const DERBY_LANE_TOP = 50;
  const DERBY_LANE_GAP = 28;
  // Small horizontal stagger per lane (px) so the pack doesn't look like one vertical stack;
  // it fades to 0 as each runner reaches the line so everyone crosses at the post.
  const DERBY_LANE_SHIFT = [-8, 6, -3, 8, -6, 4];
  // Finishers coast near the post for a moment before sprinting off, so the winner and their
  // crown/glow are still on track when the result appears.
  const DERBY_EXIT_HOLD_MS = 600;
  const DERBY_EXIT_HOLD_FACTOR = 0.15;
  // Distance travelled (in "full-speed ms") dt ms after crossing the finish line.
  function derbyExitTravelMs_(dt) {
    const d = Math.max(0, Number(dt) || 0);
    return d <= DERBY_EXIT_HOLD_MS
      ? d * DERBY_EXIT_HOLD_FACTOR
      : DERBY_EXIT_HOLD_MS * DERBY_EXIT_HOLD_FACTOR + (d - DERBY_EXIT_HOLD_MS);
  }

  // ======================= pure helpers (also used by tests) =======================
  function derbyPhaseAt_(p) {
    const ph = DERBY_CONFIG.phases;
    if (p < ph.quietUntil) return "quiet";
    if (p < ph.hazardUntil) return "hazard";
    if (p < ph.sprintStart) return "winddown";
    return "sprint";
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
  // Roll this race's form multipliers: 1 ± formSwing for runners with base speed, 1 for the tortoise.
  function derbyRollForm_(horses, rand) {
    const r = typeof rand === "function" ? rand : Math.random;
    const sw = Number(DERBY_CONFIG.formSwing) > 0 ? Number(DERBY_CONFIG.formSwing) : 0;
    return horses.map(h => h.weight > 0 ? (1 - sw) + r() * sw * 2 : 1);
  }
  function derbyFormBaseWeights_(horses, form) {
    return horses.map((h, i) => {
      const mult = form && Number(form[i]) > 0 ? Number(form[i]) : 1;
      return h.weight * mult;
    });
  }
  // Build one scenario: type is "clean" or an accident key; explodedNum is 1-based for "explosion".
  // DNF runners have weight 0 and are listed in dnf (0-based indices). `form` optionally scales base weights.
  function derbyBuildScenario_(horses, type, explodedNum, ev, form) {
    const E = ev || DERBY_EVENTS;
    const t = type || "clean";
    const w = derbyFormBaseWeights_(horses, form);
    const dnf = [];
    let ex = 0;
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
    }
    return {
      type: t, jet: t === "jet", legs: t === "legs", chase: t === "chase",
      buck: t === "buck", fight: t === "fight",
      superJump: t === "superjump", rabbitStop: t === "rabbitStop",
      mouse: t === "mouse", fetch: t === "fetch",
      explodedNum: t === "explosion" ? ex : 0,
      dnf: dnf, weights: w
    };
  }
  function derbyTotalAccidentWeight_(ev) {
    const aw = (ev || DERBY_EVENTS).accidentWeights || {};
    return DERBY_ACCIDENT_TYPES.reduce((s, k) => s + Math.max(0, Number(aw[k]) || 0), 0);
  }
  // All accident scenarios with their exact probabilities (for the given per-race form, if any).
  function derbyScenarios_(horses, ev, form) {
    const E = ev || DERBY_EVENTS;
    const list = [];
    const clean = derbyBuildScenario_(horses, "clean", 0, E, form);
    clean.prob = E.cleanChance;
    list.push(clean);
    const aw = E.accidentWeights || {};
    const totalW = derbyTotalAccidentWeight_(E);
    const acc = 1 - E.cleanChance;
    if (totalW > 0 && acc > 0) {
      DERBY_ACCIDENT_TYPES.forEach(k => {
        const kw = Math.max(0, Number(aw[k]) || 0);
        if (!kw) return;
        const base = acc * kw / totalW;
        if (k === "explosion") {
          for (let ex = 1; ex <= horses.length; ex++) {
            const sc = derbyBuildScenario_(horses, "explosion", ex, E, form);
            sc.prob = base / horses.length;
            list.push(sc);
          }
        } else {
          const sc = derbyBuildScenario_(horses, k, 0, E, form);
          sc.prob = base;
          list.push(sc);
        }
      });
    }
    return list;
  }
  // Sample one race's accident scenario: clean, or exactly one accident.
  function derbyScenario_(horses, rand, ev, form) {
    const E = ev || DERBY_EVENTS;
    const r = typeof rand === "function" ? rand : Math.random;
    const roll = r();
    const aw = E.accidentWeights || {};
    const totalW = derbyTotalAccidentWeight_(E);
    if (roll < E.cleanChance || totalW <= 0) return derbyBuildScenario_(horses, "clean", 0, E, form);
    let pick = ((roll - E.cleanChance) / Math.max(1e-9, 1 - E.cleanChance)) * totalW;
    let type = "clean";
    for (let k = 0; k < DERBY_ACCIDENT_TYPES.length; k++) {
      const key = DERBY_ACCIDENT_TYPES[k];
      pick -= Math.max(0, Number(aw[key]) || 0);
      if (pick < 0 && (Number(aw[key]) || 0) > 0) { type = key; break; }
    }
    if (type === "clean") return derbyBuildScenario_(horses, "clean", 0, E, form);
    if (type === "explosion") {
      const ex = Math.min(horses.length, Math.floor(r() * horses.length) + 1);
      return derbyBuildScenario_(horses, "explosion", ex, E, form);
    }
    return derbyBuildScenario_(horses, type, 0, E, form);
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
  function derbyPairProb_(horses, a, b, ev, form) {
    const i = horses.indexOf(a), j = horses.indexOf(b);
    if (i < 0 || j < 0 || i === j) return 0;
    const list = derbyScenarios_(horses, ev, form);
    let p = 0;
    for (let k = 0; k < list.length; k++) p += list[k].prob * derbyTop2Prob_(list[k].weights, i, j);
    return p;
  }
  function derbyPairOdds_(horses, a, b, rtp, form) {
    const r = typeof rtp === "number" ? rtp : DERBY_CONFIG.rtp;
    return r / derbyPairProb_(horses, a, b, null, form);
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
  function derbyPairPayout_(stake, horses, a, b, rtp, form) {
    const odds = derbyPairOdds_(horses, a, b, rtp, form);
    return Math.max(0, Math.round(stake * derbyDisplayOdds_(odds)));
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
  function derbySettle_(state, pickKey, stake, orderIds, cfg, form) {
    const c = cfg || DERBY_CONFIG;
    const horses = c.horses;
    const ids = Array.isArray(orderIds) ? orderIds : [];
    const first = horses.find(h => h.id === ids[0]) || horses[0];
    const second = horses.find(h => h.id === ids[1]) || horses.find(h => h !== first);
    const top2 = derbyPairKey_(horses, first, second);
    const won = pickKey === top2;
    let payout = 0;
    if (won) {
      const p = derbyPairByKey_(horses, pickKey);
      if (p) payout = derbyPairPayout_(stake, horses, p.a, p.b, c.rtp, form);
    }
    const net = payout - stake;
    state.coins = Math.max(0, state.coins + payout);
    state.races = (state.races || 0) + 1;
    if (won) state.wins = (state.wins || 0) + 1;
    const hist = Array.isArray(state.history) ? state.history.slice() : [];
    hist.unshift(top2);
    state.history = hist.slice(0, c.historySize || 5);
    return { won: won, payout: payout, net: net, top2: top2, order: ids.slice() };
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
  // The result is shown as soon as the top three have crossed (podiumFinish + 350ms), and the
  // stragglers keep running out behind the result until endT. Photo finishes get a slow-motion
  // window around the line; slowEnd leaves a short normal-speed beat before the result cut.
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
    const cutT = podiumFinish + 350;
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
      if ((r.exploded || r.fight || r.buck || r.rabbitStop || r.mouse || r.fetch) && t >= r.eventAt) out = true;
      if (r.exploded) score = Math.min(1, t / r.time) * 0.9;
      else if (r.fight || r.buck || r.rabbitStop || r.mouse || r.fetch) score = Math.min(1, t / r.time);
      else {
        // Score uses the same warped progress as the on-track position (jet/legs runners lag then
        // surge), so the progress dots always rank runners in the same order they appear on track.
        const u = t / r.finish;
        score = r.warp ? Math.pow(u, r.warp) : u;
        done = t >= r.finish;
      }
      return { id: r.horse ? r.horse.id : "", out: out, score: score, done: done, finish: r.finish || r.time || 0 };
    });
    const active = items.filter(it => !it.out)
      .sort((a, b) => b.score - a.score || (a.finish - b.finish))
      .map(it => it.id);
    return { items: items, active: active };
  }

  // ======================= state =======================
  let derbyState = null;
  let derbyForm = null; // per-race form multipliers; the board shows odds for the upcoming race
  let derbyPick = "";
  let derbyStake = DERBY_CONFIG.stakes[0];
  let derbyRacing = false;
  let derbyResult = null; // { won, top2, order: [numbers], exploded: number, message }
  let derbyRace = null;   // { runners, maxFinish, scenario, explodedHorse }
  let derbyInited = false;
  let derbyTimer = 0;
  let derbyWinTimer = 0;
  let derbyAfterRaf = 0; // post-result play-out loop so stragglers still finish behind the result

  function derbyLoad_() {
    const raw = load(DERBY_KEY, null);
    const s = raw && typeof raw === "object" ? raw : {};
    let coins = Number(s.coins);
    if (!isFinite(coins) || coins < 0) coins = DERBY_CONFIG.welcomeCoins;
    // A race interrupted by a reload never settled: refund the held stake.
    let refund = Number(s.pendingStake);
    if (!isFinite(refund) || refund < 0) refund = 0;
    refund = Math.floor(refund);
    coins += refund;
    let last = Number(s.lastGrantAt);
    if (!isFinite(last) || last <= 0) last = Date.now();
    const hist = Array.isArray(s.history)
      ? s.history.filter(k => typeof k === "string" && /^\d-\d$/.test(k)).slice(0, DERBY_CONFIG.historySize || 5)
      : [];
    const wk = derbyWeekKey_(Date.now());
    let weekKey = typeof s.weekKey === "string" ? s.weekKey : wk;
    let weekNet = Number(s.weekNet);
    if (!isFinite(weekNet)) weekNet = 0;
    if (weekKey !== wk) { weekKey = wk; weekNet = 0; }
    const races = Math.max(0, Math.floor(Number(s.races) || 0));
    const howOpen = typeof s.howOpen === "boolean" ? s.howOpen : races === 0;
    return {
      coins: Math.floor(coins),
      lastGrantAt: last,
      races: races,
      wins: Math.max(0, Math.floor(Number(s.wins) || 0)),
      history: hist,
      pendingStake: 0,
      weekKey: weekKey,
      weekNet: Math.round(weekNet),
      howOpen: howOpen
    };
  }
  function derbySave_() {
    save(DERBY_KEY, {
      coins: derbyState.coins, lastGrantAt: derbyState.lastGrantAt,
      races: derbyState.races, wins: derbyState.wins, history: derbyState.history,
      pendingStake: derbyState.pendingStake || 0, weekKey: derbyState.weekKey, weekNet: derbyState.weekNet || 0,
      howOpen: !!derbyState.howOpen
    });
  }

  // ======================= UI helpers =======================
  function derbyFormatMs_(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(total / 60) + ":" + String(total % 60).padStart(2, "0");
  }
  function derbyOddsText_(odds) {
    const d = derbyDisplayOdds_(odds);
    return (d >= 100 ? String(d) : d.toFixed(1)) + "×";
  }
  function derbyWalletNodes_() {
    return [$("derbyWallet"), $("derbyWalletPage")].filter(Boolean);
  }
  function derbyPopWallet_() {
    derbyWalletNodes_().forEach(el => fxClass_(el, "derby-pop", 460));
  }
  function derbyRefillText_() {
    if (!derbyState) return "";
    const cfg = DERBY_CONFIG;
    const cap = cfg.maxCoins.toLocaleString("en-MY");
    if (derbyState.coins >= cfg.maxCoins) {
      return "Paw Coins: " + (derbyState.coins > cfg.maxCoins ? "over cap " : "at cap ") + cap + " · refill paused";
    }
    const left = derbyState.lastGrantAt + cfg.grantIntervalMs - Date.now();
    return "Paw Coins: next +" + cfg.grantCoins + " in " + derbyFormatMs_(left);
  }
  function derbyRecordText_() {
    if (!derbyState || !derbyState.races) return "No races yet";
    return derbyState.races + " race" + (derbyState.races === 1 ? "" : "s") + " · " +
      derbyState.wins + " win" + (derbyState.wins === 1 ? "" : "s");
  }
  function derbyHistoryText_() {
    const h = derbyState && derbyState.history ? derbyState.history : [];
    return "Last 5 winners: " + (h.length ? h.join(" · ") : "—");
  }
  // Hand-painted racer portraits (assets/derby/<id>.jpg). Every <img> falls back to the inline
  // species silhouette behind it if the file is missing or fails to load.
  function derbyPortraitSrc_(h) {
    return h && h.id ? "assets/derby/" + encodeURIComponent(h.id) + ".jpg" : "";
  }
  function derbyPortraitImg_(h, cls) {
    return `<img class="${cls}" src="${esc(derbyPortraitSrc_(h))}" alt="" decoding="async" onerror="this.remove()">`;
  }
  function derbyCalloutWinnerHtml_(h, prefix) {
    const num = derbyHorseNum_(DERBY_CONFIG.horses, h);
    const label = (prefix || "") + num + " " + (h.icon || "") + " " + h.name + " wins";
    return `<img class="derby-callout-pic" src="${esc(derbyPortraitSrc_(h))}" alt="" onerror="this.remove()"><span>${esc(label)}</span>`;
  }

  // ======================= animal art (inline SVG, side view facing right) =======================
  // Gait rigs for every racer. Quadrupeds use four two-segment legs posed each frame by
  // derbyGaitPose_: stance feet move backward at ground speed (planted), swing feet fold and
  // reach for the next contact, and the torso bounces/pitches with the stride. The snake uses a
  // traveling body wave (derbySnakePose_) instead. All of it is driven by ground distance (see
  // derbyDriveGait_), so stride cadence always matches how fast the runner is really moving.
  const DERBY_GROUND_SCROLL = 0.95; // matches the lane-guide ground layer factor in derbySetScroll_
  const DERBY_PX_PER_UNIT = 7 / 6; // runner is 48x28px for a 40x24 viewBox -> 7/6 px per unit
  const DERBY_GAIT = {
    // Leg fields: hx/hy hip, lu/ll thigh+shin length, offset = stride fraction where stance starts,
    // dxTouch/dxLift = foot x relative to the hip at touch-down and lift-off, lift = peak swing
    // height, fold = +1 joint bends backward (hock / dog-cat elbow) / -1 knee forward (horse, rabbit,
    // tortoise forelegs), rest = standing angle, sock.
    horse: {
      kind: "ik", strideUnits: 50, groundY: 22.8,
      bounce: { mean: 0.5, amp: 0.5, phase: 0.38 },
      pitch: { amp: 4.5, phase: 0.15 },
      legs: {
        hf: { hx: 11.6, hy: 11.5, lu: 5.6, ll: 5.7, offset: 0.07, dxTouch: 1.2, dxLift: -3.2, lift: 2.3, fold: 1, rest: -7, sock: true },
        hn: { hx: 14.8, hy: 11.5, lu: 5.6, ll: 5.7, offset: 0.00, dxTouch: 1.2, dxLift: -3.0, lift: 2.8, fold: 1, rest: 0, sock: true },
        ff: { hx: 21.4, hy: 11.5, lu: 5.6, ll: 5.7, offset: 0.50, dxTouch: 4.4, dxLift: -2.8, lift: 3.6, fold: -1, rest: 6, sock: true },
        fn: { hx: 24.2, hy: 11.5, lu: 5.6, ll: 5.7, offset: 0.56, dxTouch: 4.2, dxLift: -2.8, lift: 4.0, fold: -1, rest: 0, sock: true }
      }
    },
    // Dog gallop, matched to a golden-retriever reference: hind pair land under the body and push,
    // a long stretched flight with hind legs trailing straight back and forelegs reaching straight
    // forward, forelegs land and take the weight while the hind legs fold up high behind and swing
    // forward under the belly; the gathered phase stays low (no second big hop).
    dog: {
      kind: "ik", strideUnits: 38, groundY: 22.8,
      bounce: { keys: [[0, 0.35], [0.06, 0.55], [0.13, 0.80], [0.24, 0.10], [0.34, -1.00], [0.45, 0.20], [0.50, 0.90], [0.54, 1.00], [0.62, 0.98], [0.70, 0.88], [0.80, 0.50], [0.90, 0.26], [0.95, 0.28]] },
      pitch: { keys: [[0, -4], [0.13, -7], [0.30, 0], [0.45, 3], [0.55, 6], [0.64, 4], [0.80, 4], [0.90, 0], [0.96, -3]] },
      legs: {
        // Hind: kicks out behind after push-off, trails straight back in the stretch flight, then
        // folds up high behind and sweeps forward under the belly while the forelegs take the weight.
        hf: { hx: 11.2, hy: 10.6, lu: 6.3, ll: 6.4, offset: 0.05, dxTouch: 1.4, dxLift: -4.4, dxKick: -8.4, lift: 4.7, liftSkew: 0.8, hold: 0.42, easeOut: true, fold: 1, rest: -8, sock: true },
        hn: { hx: 13.4, hy: 10.6, lu: 6.3, ll: 6.4, offset: 0.00, dxTouch: 1.4, dxLift: -4.4, dxKick: -8.6, lift: 5.0, liftSkew: 0.8, hold: 0.42, easeOut: true, fold: 1, rest: 0, sock: true },
        // Front: shoulders sit under the chest (not up at the neck) and the elbow bends BACKWARD
        // (fold: +1) like a dog's, so the bend stays low at the chest instead of swinging up into
        // the head; a modest reach keeps the forearm angled down as it extends.
        ff: { hx: 19.6, hy: 10.6, lu: 6.3, ll: 6.4, offset: 0.50, dxTouch: 5.5, dxLift: -3.4, dxReach: 6.8, reachAt: 0.7, lift: 2.6, liftSkew: 1.1, fold: 1, rest: 8, sock: true },
        fn: { hx: 21.4, hy: 10.6, lu: 6.3, ll: 6.4, offset: 0.56, dxTouch: 5.3, dxLift: -3.2, dxReach: 6.4, reachAt: 0.7, lift: 2.9, liftSkew: 1.1, fold: 1, rest: 0, sock: true }
      }
    },
    // Cat gallop, matched to a bounding-cat reference: compact arched gather with the hind feet under
    // the body, then a full-stretch flight (forelegs straight forward, hind legs straight back),
    // forelegs land and the body rounds over them while the hind legs tuck forward under the belly.
    cat: {
      kind: "ik", strideUnits: 38, groundY: 22.8,
      bounce: { keys: [[0, 0.40], [0.08, 0.55], [0.16, 0.75], [0.25, 0.10], [0.33, -0.90], [0.43, 0.20], [0.47, 0.85], [0.50, 1.00], [0.58, 0.98], [0.66, 0.88], [0.76, 0.60], [0.85, 0.42], [0.94, 0.32]] },
      pitch: { keys: [[0, 1], [0.08, -2], [0.16, -4], [0.28, 0], [0.36, 3], [0.47, 6], [0.58, 5], [0.70, 1], [0.82, 4], [0.92, 3]] },
      legs: {
        hf: { hx: 11.6, hy: 10.6, lu: 6.3, ll: 6.4, offset: 0.05, dxTouch: 1.4, dxLift: -4.4, dxKick: -8.4, lift: 4.6, liftSkew: 0.8, hold: 0.42, easeOut: true, fold: 1, rest: -8, sock: true },
        hn: { hx: 14.0, hy: 10.6, lu: 6.3, ll: 6.4, offset: 0.00, dxTouch: 1.4, dxLift: -4.4, dxKick: -8.6, lift: 5.0, liftSkew: 0.8, hold: 0.42, easeOut: true, fold: 1, rest: 0, sock: true },
        // Front: shoulders under the chest, elbow folding backward (fold: +1) so the bend stays low
        // at the chest rather than jutting into the neck.
        ff: { hx: 19.4, hy: 10.6, lu: 6.3, ll: 6.4, offset: 0.50, dxTouch: 5.6, dxLift: -3.4, dxReach: 6.8, reachAt: 0.7, lift: 2.6, liftSkew: 1.1, fold: 1, rest: 8, sock: true },
        fn: { hx: 21.2, hy: 10.6, lu: 6.3, ll: 6.4, offset: 0.56, dxTouch: 5.5, dxLift: -3.2, dxReach: 6.4, reachAt: 0.7, lift: 2.9, liftSkew: 1.1, fold: 1, rest: 0, sock: true }
      }
    },
    // Bounding hop, matched to a rabbit reference: hind pair push, a long airborne arc with hind legs
    // trailing back and forelegs reaching forward-down, forefeet land, then a low crouched gather
    // with the hind feet tucked under the belly for the next push.
    rabbit: {
      kind: "ik", strideUnits: 46, groundY: 22.8, swingRelative: true, airStretch: 0.022,
      bounce: { keys: [[0, 0.25], [0.05, 0.38], [0.09, 0.00], [0.12, -0.80], [0.20, -3.00], [0.29, -4.40], [0.38, -3.40], [0.44, -1.30], [0.48, 0.80], [0.50, 1.00], [0.56, 1.05], [0.63, 0.70], [0.70, 0.42], [0.80, 0.30], [0.90, 0.22], [0.97, 0.20]] },
      pitch: { keys: [[0, -1], [0.06, -3], [0.16, -7], [0.30, -4], [0.42, 0], [0.50, 5], [0.58, 6], [0.70, 2], [0.85, -2], [0.95, -1]] },
      legs: {
        // Hind: push, then kick straight out behind through the flight, hold that stretch, and
        // only fold forward under the belly once the body is descending into the crouch.
        hf: { hx: 11.8, hy: 16.5, lu: 3.3, ll: 3.4, offset: 0.02, dxTouch: 1.1, dxLift: -2.1, dxKick: -5.8, lift: 4.0, liftSkew: 0.8, hold: 0.25, easeOut: true, fold: 1, rest: -8, sock: false },
        hn: { hx: 14.2, hy: 16.5, lu: 3.3, ll: 3.4, offset: 0.00, dxTouch: 1.2, dxLift: -2.3, dxKick: -6.2, lift: 4.4, liftSkew: 0.8, hold: 0.25, easeOut: true, fold: 1, rest: 0, sock: false },
        // Front: stay folded under the chest through the push-off and ascent (hold), then reach
        // forward-down in flight and pull back to land.
        ff: { hx: 20.8, hy: 15.5, lu: 3.8, ll: 3.9, offset: 0.49, dxTouch: 4.2, dxLift: -2.6, dxReach: 5.8, reachAt: 0.65, hold: 0.5, lift: 2.8, fold: -1, rest: 8, sock: false },
        fn: { hx: 23.2, hy: 15.5, lu: 3.8, ll: 3.9, offset: 0.55, dxTouch: 4.2, dxLift: -2.6, dxReach: 5.8, reachAt: 0.65, hold: 0.5, lift: 3.1, fold: -1, rest: 0, sock: false }
      }
    },
    // Scuttling walk: diagonal pairs (front-near + hind-far, then front-far + hind-near) alternate
    // on tiny legs with quick steps, shell bobbing and rocking on each contact.
    tortoise: {
      kind: "ik", strideUnits: 24, groundY: 22.8,
      bounce: { keys: [[0, 0.10], [0.10, 0.35], [0.25, 0.10], [0.38, 0.08], [0.50, 0.10], [0.60, 0.35], [0.75, 0.10], [0.88, 0.08]] },
      pitch: { keys: [[0, -1], [0.125, 2], [0.30, 0], [0.50, -1], [0.625, 2], [0.80, 0]] },
      legs: {
        hf: { hx: 11.2, hy: 19.2, lu: 1.9, ll: 2.0, offset: 0.00, dxTouch: 1.5, dxLift: -1.5, lift: 1.3, fold: 1, rest: -5, sock: false },
        hn: { hx: 15.8, hy: 19.2, lu: 1.9, ll: 2.0, offset: 0.50, dxTouch: 1.5, dxLift: -1.5, lift: 1.3, fold: 1, rest: 0, sock: false },
        ff: { hx: 27.2, hy: 19.2, lu: 1.9, ll: 2.0, offset: 0.50, dxTouch: 1.5, dxLift: -1.5, lift: 1.3, fold: -1, rest: 5, sock: false },
        fn: { hx: 31.6, hy: 19.2, lu: 1.9, ll: 2.0, offset: 0.00, dxTouch: 1.5, dxLift: -1.5, lift: 1.3, fold: -1, rest: 0, sock: false }
      }
    },
    // Slithering wave: the body wave travels backward at ground speed so the coils grip instead of sliding.
    snake: {
      kind: "snake", waveLen: 22, waveAmp: 4.0, torsoAmp: 0.25, pitchAmp: 1.2
    }
  };
  function derbyLegSvg_(key, leg) {
    const hy = leg.hy, ky = +(hy + leg.lu).toFixed(2), ey = +(hy + leg.lu + leg.ll).toFixed(2);
    const near = key.charAt(1) === "n";
    const rest = leg.rest ? ` transform="rotate(${leg.rest} ${leg.hx} ${hy})"` : "";
    return `<g class="derby-leg${near ? " derby-leg-near" : " derby-leg-far"}" data-leg="${key}" style="transform-origin:${leg.hx}px ${hy}px"${rest}>` +
      `<path class="derby-limb" d="M${leg.hx} ${hy} L${leg.hx} ${ky}"/>` +
      `<g class="derby-shin" style="transform-origin:${leg.hx}px ${ky}px">` +
        `<path class="derby-limb" d="M${leg.hx} ${ky} L${leg.hx} ${ey}"/>` +
        (leg.sock ? `<path class="derby-sock" d="M${leg.hx} ${+(ky + leg.ll * 0.55).toFixed(2)} L${leg.hx} ${ey}"/>` : "") +
        `<path class="derby-hoof" d="M${leg.hx} ${+(ey - 0.35).toFixed(2)} L${leg.hx} ${+(ey + 0.05).toFixed(2)}"/>` +
      `</g></g>`;
  }
  function derbyLegsSvg_(species, keys) {
    const legs = DERBY_GAIT[species].legs;
    return keys.map(k => derbyLegSvg_(k, legs[k])).join("");
  }
  function derbySnakeBodyPath_(distUnits) {
    const g = DERBY_GAIT.snake;
    const k = (Math.PI * 2) / g.waveLen;
    const x0 = 2.5, x1 = 34, n = 12;
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = x0 + (x1 - x0) * t;
      const baseY = 19 - 6 * t; // tail low, neck rising into the head
      // Taper the wave to nothing at the head so the neck stays attached; tail whip stays lively.
      const env = Math.pow(1 - t, 0.35) * (0.5 + 0.5 * Math.sin(Math.PI * Math.min(1, t * 1.15)));
      const y = baseY + g.waveAmp * env * Math.sin(k * (x + distUnits));
      pts.push([x, y]);
    }
    let d = "M" + pts[0][0].toFixed(1) + " " + pts[0][1].toFixed(1);
    for (let i = 1; i < n; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
      d += " Q" + pts[i][0].toFixed(1) + " " + pts[i][1].toFixed(1) + " " + mx.toFixed(1) + " " + my.toFixed(1);
    }
    d += " L" + pts[n][0].toFixed(1) + " " + pts[n][1].toFixed(1);
    return d;
  }
  function derbyJockeySvg_(dx, dy) {
    const t = (dx || dy) ? ` transform="translate(${dx || 0},${dy || 0})"` : "";
    return '<g class="derby-rider" style="transform-origin:21px 10px">' + `<g class="derby-jockey-g"${t}>` +
      '<circle class="derby-jockey-head" cx="21.6" cy="4" r="2.1"/>' +
      '<path class="derby-jockey-cap" d="M19.4 3.4 C19.8 1.4 23.2 1.2 24 3.2 Z"/>' +
      '<path class="derby-jockey" d="M18.4 9 C19 6.4 22.8 6 24.2 8.4 L23 10.6 L18.6 10.4 Z"/>' +
      '</g></g>';
  }
  function derbyAnimalSvg_(species) {
    let art = "";
    if (species === "dog") {
      art =
        derbyLegsSvg_("dog", ["hf", "ff"]) +
        '<g class="derby-torso" style="transform-origin:18px 11px">' +
          '<path class="derby-tail-line" style="transform-origin:8.5px 10.5px" d="M8.5 10.5 C5.5 8 4 5.5 3.2 3.5"/>' +
          '<ellipse class="derby-body" cx="16.5" cy="10.6" rx="9.5" ry="4.2"/>' +
          '<ellipse class="derby-accent" cx="22.8" cy="12.4" rx="2.4" ry="2.8"/>' +
          '<circle class="derby-body" cx="28.5" cy="9" r="4.2"/>' +
          '<ellipse class="derby-accent" cx="29" cy="11.3" rx="3.2" ry="2.2"/>' +
          '<ellipse class="derby-accent" cx="32.5" cy="10.6" rx="3.2" ry="2.1"/>' +
          '<path class="derby-body derby-dog-ear" style="transform-origin:26px 6.6px" d="M25.6 6.4 C24 7.6 23.8 10.4 24.8 12 C26.5 11 27 8.6 26.8 6.4 Z"/>' +
          '<circle class="derby-eye" cx="30" cy="8.4" r="0.8"/>' +
          '<circle class="derby-nose" cx="35.2" cy="10.4" r="1.1"/>' +
          derbyJockeySvg_(0, 0.3) +
        '</g>' +
        derbyLegsSvg_("dog", ["hn", "fn"]);
    } else if (species === "rabbit") {
      art =
        derbyLegsSvg_("rabbit", ["hf", "ff"]) +
        '<g class="derby-torso" style="transform-origin:18px 13px">' +
          '<circle class="derby-body" cx="7.5" cy="12.5" r="2.4"/>' +
          '<circle class="derby-body" cx="13.5" cy="13.8" r="6"/>' +
          '<ellipse class="derby-body" cx="19.5" cy="13" rx="5.2" ry="4.4"/>' +
          '<circle class="derby-body" cx="26.5" cy="9" r="4"/>' +
          '<g class="derby-ears" style="transform-origin:27px 6.8px">' +
          '<path class="derby-body" d="M24.2 6.6 C23.2 3 23.6 0.4 25.2 0.2 C26.8 1.2 26.8 4.2 26.6 6.8 Z"/>' +
          '<path class="derby-body" d="M27.6 6.2 C28 3 29.2 0.9 30.7 1 C31.5 2.4 30.4 5 29.4 7 Z"/>' +
          '<path class="derby-accent" d="M24.9 6.2 C24.3 3.4 24.6 1.4 25.3 1.2 C26.1 2 26.1 4.2 26 6.4 Z"/>' +
          '<path class="derby-accent" d="M28.3 6 C28.6 3.6 29.4 1.8 30.2 1.9 C30.7 2.8 30 4.7 29.2 6.4 Z"/>' +
          '</g>' +
          '<circle class="derby-accent" cx="30.2" cy="9.8" r="0.9"/>' +
          '<circle class="derby-eye" cx="28.1" cy="8.4" r="0.8"/>' +
          derbyJockeySvg_(0, 0) +
        '</g>' +
        derbyLegsSvg_("rabbit", ["hn", "fn"]);
    } else if (species === "cat") {
      art =
        derbyLegsSvg_("cat", ["hf", "ff"]) +
        '<g class="derby-torso" style="transform-origin:18px 11px">' +
          '<path class="derby-tail-line" style="transform-origin:8px 11px" d="M8 11 C3.5 10.5 2 6 4 3.2"/>' +
          '<path class="derby-stripe" d="M3.4 7.2 L5.3 6.6 M3.2 4.8 L5 5.4"/>' +
          '<ellipse class="derby-body" cx="16.5" cy="10.6" rx="9" ry="4"/>' +
          '<ellipse class="derby-accent" cx="22.4" cy="12.4" rx="2" ry="2.4"/>' +
          '<path class="derby-stripe" d="M11.5 8.6 C11 10 11 11.4 11.6 12.8 M15.2 7.8 C14.7 9.6 14.7 11.4 15.3 13.2 M19 8.2 C18.6 9.8 18.6 11.2 19.1 12.8"/>' +
          '<circle class="derby-body" cx="27.5" cy="8.8" r="4"/>' +
          '<path class="derby-body" d="M24.2 6.4 L23.8 2 L27 4.6 Z"/>' +
          '<path class="derby-body" d="M28.6 4.6 L31.4 2.4 L31.2 6.6 Z"/>' +
          '<path class="derby-accent" d="M25 5.8 L24.7 3.4 L26.4 5 Z"/>' +
          '<path class="derby-accent" d="M29 5 L30.8 3.6 L30.7 6.2 Z"/>' +
          '<ellipse class="derby-accent" cx="29.8" cy="10.6" rx="2.2" ry="1.6"/>' +
          '<path class="derby-stripe" d="M26.8 5.4 L27 6.8 M28.6 5 L28.9 6.4"/>' +
          '<circle class="derby-nose" cx="30.8" cy="10.2" r="0.6"/>' +
          '<circle class="derby-eye" cx="29.1" cy="8.3" r="0.8"/>' +
          '<path class="derby-whisker" d="M31.5 10 L36 9 M31.5 10.8 L36 11.8"/>' +
          derbyJockeySvg_(0, 0.3) +
        '</g>' +
        derbyLegsSvg_("cat", ["hn", "fn"]);
    } else if (species === "snake") {
      const bodyD = derbySnakeBodyPath_(0);
      art =
        '<g class="derby-snake-legs derby-legs derby-legs-back"><path d="M12 16 L9 22"/><path d="M16 16.5 L16.5 22.5"/></g>' +
        '<g class="derby-snake-legs derby-legs derby-legs-front"><path d="M23 15.5 L27 22"/><path d="M27 14.5 L32 20.5"/></g>' +
        '<g class="derby-torso" style="transform-origin:20px 14px">' +
          `<path class="derby-snake-body" d="${bodyD}"/>` +
          `<path class="derby-snake-bands" d="${bodyD}"/>` +
          '<ellipse class="derby-body" cx="33.8" cy="11" rx="3.4" ry="2.5"/>' +
          '<ellipse class="derby-accent" cx="33.8" cy="12.1" rx="2.4" ry="1.1"/>' +
          '<path class="derby-tongue" d="M36.8 10.6 L38.8 10 M36.8 10.6 L38.8 11.5"/>' +
          '<circle class="derby-eye" cx="34.2" cy="10" r="0.7"/>' +
          derbyJockeySvg_(0.5, 3.5) +
        '</g>';
    } else if (species === "tortoise") {
      art =
        derbyLegsSvg_("tortoise", ["hf", "ff"]) +
        '<g class="derby-torso" style="transform-origin:20px 16px">' +
          '<path class="derby-accent" d="M5 15.5 L1.8 17 L6 17.2 Z"/>' +
          '<path class="derby-body" d="M6 16.5 C6 10.5 12 7 20 7 C28 7 34 10.5 34 16.5 Z"/>' +
          '<rect class="derby-accent derby-shell-rim" x="4.5" y="16" width="31" height="3.2" rx="1.6" opacity=".95"/>' +
          '<path class="derby-shell-lines" d="M12 10 C14 12 14.5 14 13.5 16.4 M20 7.4 C20 11 20 13.5 20 16.4 M28 10 C26 12 25.5 14 26.5 16.4 M8 13 C12 11.5 16 12.5 20 12.5 C24 12.5 28 11.5 32 13.5"/>' +
          '<path class="derby-accent" d="M33.5 13.4 C34.8 11.6 37.8 11.6 38.6 13.6 C39.2 15.6 37.4 17.4 35.2 17.2 L33.2 16.8 Z"/>' +
          '<circle class="derby-eye" cx="36.2" cy="13.4" r="0.7"/>' +
          derbyJockeySvg_(0, -0.5) +
        '</g>' +
        derbyLegsSvg_("tortoise", ["hn", "fn"]);
    } else {
      // horse (default)
      art =
        derbyLegsSvg_("horse", ["hf", "ff"]) +
        '<g class="derby-torso" style="transform-origin:19px 11.5px">' +
          '<g class="derby-tail" style="transform-origin:9px 11px"><path d="M8 10 C4 8 2 11 1 17 C3.5 14.8 6 13.8 9 13 Z"/></g>' +
          '<ellipse class="derby-body" cx="16" cy="10.8" rx="9" ry="4.2"/>' +
          '<path class="derby-body" d="M21 11 L26 6 L30 4 L34 6 L33 8.5 L29 8 L25 15 Z"/>' +
          '<path class="derby-detail" d="M25.2 5 C23.5 6 22 8.2 21 11.2 L23.4 11 C24.2 8.8 25.4 7 27.2 6 Z"/>' +
          '<path class="derby-body" d="M27.5 5 L28 1.6 L30.2 4.6 Z"/>' +
          '<path class="derby-accent" d="M30.4 4.7 L33.2 6 L32.6 8.1 L30.5 7.2 Z"/>' +
          '<circle class="derby-eye" cx="31.2" cy="6.2" r="0.75"/>' +
          derbyJockeySvg_(0, 0) +
        '</g>' +
        derbyLegsSvg_("horse", ["hn", "fn"]);
    }
    return '<svg class="derby-animal-svg" viewBox="0 0 40 24" aria-hidden="true">' + art + '</svg>';
  }

  function derbyMiniSvg_(h, inkColor) {
    const c = esc(inkColor ? "var(--ink, #ffffff)" : h.color);
    return `<span class="derby-mini" data-species="${esc(h.species)}" style="--c:${c};--c2:${inkColor ? c : esc(h.accent || "#ffffff")};--c3:${inkColor ? c : esc(h.detail || "#333333")}">${derbyAnimalSvg_(h.species)}</span>`;
  }
  // ======================= gait physics (distance-locked 2-bone IK) =======================
  function derbyAnimalRig_(el) {
    if (!el) return null;
    if (el._derbyRig !== undefined) return el._derbyRig;
    const species = el.getAttribute("data-species") || "horse";
    const g = DERBY_GAIT[species];
    const svg = el.querySelector(".derby-animal-svg");
    const torso = svg ? svg.querySelector(".derby-torso") : null;
    let rig = null;
    if (g && svg && torso && g.kind === "ik") {
      rig = {
        kind: "ik", g: g, torso: torso, legs: [],
        // Spreads runners across the stride cycle so the pack doesn't start as a chorus line.
        // Constant offset, so feet stay distance-locked.
        off: Math.random(),
        tail: svg.querySelector(".derby-tail-line, .derby-tail"),
        ear: svg.querySelector(".derby-dog-ear"),
        ears: svg.querySelector(".derby-ears"),
        rider: svg.querySelector(".derby-rider")
      };
      svg.querySelectorAll(".derby-leg").forEach(dom => {
        const key = dom.getAttribute("data-leg");
        const cfg = g.legs[key];
        const shin = dom.querySelector(".derby-shin");
        if (!cfg || !shin) return;
        rig.legs.push({ cfg: cfg, g: dom, shin: shin });
      });
    } else if (g && svg && torso && g.kind === "snake") {
      rig = {
        kind: "snake", g: g, torso: torso,
        body: svg.querySelector(".derby-snake-body"),
        bands: svg.querySelector(".derby-snake-bands")
      };
    }
    el._derbyRig = rig;
    return rig;
  }
  function derbyGaitRest_(el) {
    const rig = derbyAnimalRig_(el);
    if (!rig) return;
    rig.torso.style.transform = "";
    if (rig.kind === "snake") {
      const d = derbySnakeBodyPath_(0);
      if (rig.body) rig.body.setAttribute("d", d);
      if (rig.bands) rig.bands.setAttribute("d", d);
      return;
    }
    rig.legs.forEach(leg => { leg.g.style.transform = ""; leg.shin.style.transform = ""; });
    ["tail", "ear", "ears", "rider"].forEach(k => { if (rig[k]) rig[k].style.transform = ""; });
  }
  // Cyclic keyframe curve with cosine easing between keys: [[phase, value], ...] starting at 0.
  function derbyCurveVal_(keys, p) {
    const n = keys.length;
    for (let i = 0; i < n; i++) {
      const a = keys[i], b = keys[(i + 1) % n];
      let p0 = a[0], p1 = b[0], pp = p;
      if (p1 <= p0) p1 += 1;
      if (pp < p0) pp += 1;
      if (pp >= p0 && pp <= p1) {
        const t = (pp - p0) / ((p1 - p0) || 1);
        const s = 0.5 - 0.5 * Math.cos(Math.PI * t);
        return a[1] + (b[1] - a[1]) * s;
      }
    }
    return keys[0][1];
  }
  function derbyGaitPose_(rig, phase) {
    const g = rig.g;
    const TAU = Math.PI * 2;
    const bounceAt = ph => g.bounce.keys ? derbyCurveVal_(g.bounce.keys, ph)
      : g.bounce.mean + g.bounce.amp * Math.cos(TAU * (ph - g.bounce.phase));
    const pitchAt = ph => g.pitch.keys ? derbyCurveVal_(g.pitch.keys, ph)
      : -g.pitch.amp * Math.cos(TAU * (ph - g.pitch.phase));
    // Super jump (rabbit accident): every airborne arc soars far higher; ground crouches unchanged.
    let dy = bounceAt(phase);
    if (rig.superJump && dy < 0) dy *= 2.35;
    const pitch = pitchAt(phase);
    const dyTxt = dy.toFixed(2);
    // Squash on the low point of the bound and (for bounding rigs) stretch out in flight:
    // legs live outside the torso group, so planted feet stay put.
    const sq = Math.max(0, dy) * 0.03;
    const stretch = g.airStretch ? Math.min(0.16, Math.max(0, -dy) * g.airStretch) : 0;
    rig.torso.style.transform = "translateY(" + dyTxt + "px) rotate(" + pitch.toFixed(2) + "deg) scale(" +
      (1 + sq * 0.6 + stretch).toFixed(3) + "," + (1 - sq - stretch * 0.5).toFixed(3) + ")";
    // Secondary motion: tail, ears and rider follow the torso a beat late (~0.12 of a stride).
    let lag = phase - 0.12; lag -= Math.floor(lag);
    const lagPitch = pitchAt(lag);
    let lagDy = bounceAt(lag);
    if (rig.superJump && lagDy < 0) lagDy *= 2.35;
    if (rig.tail) rig.tail.style.transform = "rotate(" + (-1.6 * lagPitch + 4 * Math.sin(TAU * (phase - 0.25))).toFixed(1) + "deg)";
    if (rig.ear) rig.ear.style.transform = "rotate(" + (10 + 6 * lagDy).toFixed(1) + "deg)";
    if (rig.ears) {
      // Rabbit ears stream back at speed, laid flat through the hop and upright again in the crouch.
      const air = Math.max(0, Math.min(1, -(lagDy * 0.7 + dy * 0.3) / 4.4));
      rig.ears.style.transform = "rotate(" + (-(6 + 58 * air)).toFixed(1) + "deg)";
    }
    // Rider counter-rotates the pitch and damps the bounce so the head rides steadier than the mount.
    if (rig.rider) rig.rider.style.transform = "translateY(" + (-0.3 * dy).toFixed(2) + "px) rotate(" + (3 - 0.55 * lagPitch).toFixed(1) + "deg)";
    for (let i = 0; i < rig.legs.length; i++) {
      const leg = rig.legs[i], cfg = leg.cfg;
      const travel = cfg.dxTouch - cfg.dxLift;
      const duty = travel / g.strideUnits;
      let q = phase - cfg.offset;
      q -= Math.floor(q);
      let dx, lift = 0, swinging = false, env = 0;
      if (q < duty) {
        // Stance: the foot slides back under the body at ground speed, so it stays planted.
        dx = cfg.dxTouch - travel * (q / duty);
      } else {
        // Swing: front legs snap forward then drop; hind legs sweep under the belly.
        // hold delays the forward sweep so a leg can trail behind after push-off; liftSkew < 1
        // peaks the lift early (fold briefly, then reach straight out), > 1 peaks it late.
        swinging = true;
        const v = (q - duty) / (1 - duty);
        if (cfg.dxReach != null) {
          // Reaching swing (forelegs): extend out to dxReach, then pull back to the landing spot.
          // hold keeps the leg tucked under the chest first (rabbit push-off and ascent).
          const vp = cfg.reachAt || 0.7;
          const rv = cfg.hold ? Math.max(0, (v - cfg.hold) / (1 - cfg.hold)) : v;
          if (rv <= vp) {
            const t = rv / vp;
            dx = cfg.dxLift + (cfg.dxReach - cfg.dxLift) * (1 - Math.pow(1 - t, 2.2));
          } else {
            const t = (rv - vp) / (1 - vp);
            dx = cfg.dxReach + (cfg.dxTouch - cfg.dxReach) * (t * t * (3 - 2 * t));
          }
        } else {
          const hv = cfg.hold ? Math.max(0, (v - cfg.hold) / (1 - cfg.hold)) : v;
          const e = cfg.easeOut ? 1 - Math.pow(1 - hv, 2.2)
            : (cfg.fold < 0 ? 1 - Math.pow(1 - hv, 2.4) : hv * hv * (3 - 2 * hv));
          // dxKick lets a hind leg follow through farther back right after push-off before it sweeps forward.
          let startX = cfg.dxLift;
          if (cfg.dxKick != null) {
            const kv = Math.min(1, v / 0.18);
            startX += (cfg.dxKick - cfg.dxLift) * kv * kv * (3 - 2 * kv);
          }
          dx = startX + (cfg.dxTouch - startX) * e;
        }
        lift = cfg.lift * Math.pow(Math.sin(Math.PI * Math.pow(v, cfg.liftSkew || 1)), 0.75);
        env = Math.sin(Math.PI * v);
      }
      // Foot target relative to its hip, then two-bone IK (hip + knee) to reach it. Hopping rigs
      // tuck relative to the airborne body instead of reaching for the ground, blending back to
      // the ground target at lift-off and touch-down so the feet never pop.
      let down = g.groundY - cfg.hy - dy - lift;
      if (swinging && g.swingRelative) down = g.groundY - cfg.hy - lift - dy * (1 - Math.pow(env, 0.5));
      let r = Math.hypot(dx, down);
      const rMax = cfg.lu + cfg.ll - 0.03;
      const rMin = Math.abs(cfg.lu - cfg.ll) + 0.4;
      if (r > rMax) { const k = rMax / r; dx *= k; down *= k; r = rMax; }
      else if (r < rMin) { const k = rMin / Math.max(r, 0.001); dx *= k; down *= k; r = rMin; }
      const phi = Math.atan2(-dx, down);
      const cosA = (cfg.lu * cfg.lu + r * r - cfg.ll * cfg.ll) / (2 * cfg.lu * r);
      const alpha = Math.acos(Math.max(-1, Math.min(1, cosA)));
      const thetaU = phi + cfg.fold * alpha;
      const kx = -cfg.lu * Math.sin(thetaU), ky = cfg.lu * Math.cos(thetaU);
      let thetaK = Math.atan2(-(dx - kx), down - ky) - thetaU;
      thetaK = Math.atan2(Math.sin(thetaK), Math.cos(thetaK));
      leg.g.style.transform = "translateY(" + dyTxt + "px) rotate(" + (thetaU * 57.29578).toFixed(1) + "deg)";
      leg.shin.style.transform = "rotate(" + (thetaK * 57.29578).toFixed(1) + "deg)";
    }
  }
  function derbySnakePose_(rig, distUnits) {
    const g = rig.g;
    const d = derbySnakeBodyPath_(distUnits);
    if (rig.body) rig.body.setAttribute("d", d);
    if (rig.bands) rig.bands.setAttribute("d", d);
    const wob = Math.sin((Math.PI * 2 / g.waveLen) * distUnits);
    rig.torso.style.transform = "translateY(" + (g.torsoAmp * wob).toFixed(2) + "px) rotate(" + (-g.pitchAmp * wob).toFixed(2) + "deg)";
  }
  // Ground distance (px) a runner has covered, ignoring pack wobble/lane shifts so gaits never
  // run backwards when the camera or runner speed changes. Keeps advancing after the wire.
  function derbyGroundDist_(r, t, camP, G) {
    const scroll = camP * G.D * 3.2 * DERBY_GROUND_SCROLL;
    if (t <= r.finish) {
      const u = Math.max(0, Math.min(1, t / r.finish));
      const warped = r.warp ? Math.pow(u, r.warp) : u;
      return warped * G.D + scroll - camP * G.D;
    }
    const camPfin = Math.min(1, r.finish / DERBY_CONFIG.raceDurationMs);
    const atWire = G.D + camPfin * G.D * 3.2 * DERBY_GROUND_SCROLL - camPfin * G.D;
    return atWire + ((t - r.finish) / 1000) * (DERBY_CONFIG.exitSpeed || 165);
  }
  function derbyDriveGait_(el, groundDist) {
    const rig = derbyAnimalRig_(el);
    if (!rig) return;
    rig.superJump = !!(el.classList && el.classList.contains("superjump-on"));
    if (rig.kind === "snake") { derbySnakePose_(rig, groundDist / DERBY_PX_PER_UNIT); return; }
    const stridePx = rig.g.strideUnits * DERBY_PX_PER_UNIT;
    let p = groundDist / stridePx + (rig.off || 0);
    p -= Math.floor(p);
    derbyGaitPose_(rig, p);
  }
  function derbyBuildBoard_() {
    const board = $("derbyBoard");
    if (!board) return;
    const horses = DERBY_CONFIG.horses;
    const n = horses.length;
    const hdr = num => {
      const h = horses[num - 1];
      return `<span class="derby-hdr" data-hdr="${num}" style="--c:${esc(h.color)};--ink:${esc(derbyInkFor_(h.color))}" title="${esc(h.name)} · ${esc(h.speciesName)}">` +
        `<span class="derby-hdr-ico" aria-hidden="true"><span class="derby-pic-wrap">${derbyPortraitImg_(h, "derby-pic")}${derbyMiniSvg_(h, true)}</span></span><span class="derby-hdr-num">${num}</span></span>`;
    };
    let html = '<span class="derby-corner" aria-hidden="true"></span>';
    for (let j = n; j >= 2; j--) html += hdr(j);
    for (let i = 1; i <= n - 1; i++) {
      html += hdr(i);
      for (let j = n; j >= 2; j--) {
        if (j > i) {
          const a = horses[i - 1], b = horses[j - 1];
          const key = i + "-" + j;
          const odds = derbyPairOdds_(horses, a, b, DERBY_CONFIG.rtp, derbyForm);
          const txt = derbyOddsText_(odds);
          const tier = derbyOddsTier_(derbyDisplayOdds_(odds));
          html += `<button type="button" class="derby-cell tier-${tier}" data-pick="${key}" aria-pressed="false"` +
            ` aria-label="${esc(a.name)} the ${esc(a.speciesName)} and ${esc(b.name)} the ${esc(b.speciesName)}, returns ${txt.replace("×", " times")}"` +
            ` title="${esc(a.name)} ${esc(a.icon || "")} + ${esc(b.name)} ${esc(b.icon || "")} — returns ${txt}">` +
            `<span class="derby-cell-odds">${txt}</span><span class="derby-cell-pair">${i}-${j}</span></button>`;
        } else {
          html += '<span class="derby-blank" aria-hidden="true"></span>';
        }
      }
    }
    board.innerHTML = html;
  }

  // ======================= straight close-up scene =======================
  function derbyGeometry_() {
    const track = $("derbyTrack");
    const W = track && track.clientWidth ? track.clientWidth : 340;
    return { W: W, startX: Math.max(48, Math.round(W * 0.56)), D: Math.max(460, Math.round(W * 2.4)) };
  }
  function derbySetScroll_(camP, G) {
    const scroll = camP * G.D * 3.2;
    const set = (id, f) => {
      const el = $(id);
      if (el) el.style.backgroundPositionX = (-(scroll * f)).toFixed(1) + "px";
    };
    set("derbyFar", 0.35);
    set("derbyDirt", 0.9);
    set("derbyLaneGuides", 0.95);
    set("derbyRailTop", 1.0);
    set("derbyRailBot", 1.05);
    set("derbyNear", 1.5);
  }
  function derbyUpdateHazards_(camP, G) {
    const track = $("derbyTrack");
    if (!track) return;
    track.querySelectorAll(".derby-hazard").forEach(el => {
      const hp = Number(el.dataset.hp) || 0;
      const x = G.startX + (hp - camP) * G.D;
      if (x < -50 || x > G.W + 50) { el.style.visibility = "hidden"; el.classList.remove("hit"); return; }
      el.style.visibility = "visible";
      // The pack passes each prop around camP = hp; kick up dust / ripples for that moment.
      el.classList.toggle("hit", !!derbyRacing && camP >= hp - 0.005 && camP <= hp + 0.045);
      el.style.transform = "translate(" + x.toFixed(1) + "px,0px)";
    });
  }
  function derbyRenderProgress_(t) {
    if (!derbyRace) return;
    const duration = DERBY_CONFIG.raceDurationMs;
    const camP = Math.max(0, Math.min(1, t / duration));
    const state = derbyProgressState_(derbyRace.runners, t);
    const byId = {};
    state.items.forEach(it => { if (it.id) byId[it.id] = it; });
    // Keep the 22px portrait medallions spaced from the start (compressing evenly only if a very
    // narrow bar can't fit them) and slide the pack rightward as the camera advances.
    const front = 56 + 36 * camP;
    const nActive = state.active.length;
    const baseSpacing = 9.6;
    const spacing = nActive > 1 ? Math.min(baseSpacing, (front - 4) / (nActive - 1)) : baseSpacing;
    const pickIds = derbyRace.pickIds || [];
    state.active.forEach((id, rank) => {
      const it = byId[id];
      const dot = document.querySelector('.derby-prog-dot[data-prog-dot="' + id + '"]');
      if (!dot || !it) return;
      dot.classList.remove("out");
      dot.classList.toggle("picked", pickIds.indexOf(id) >= 0);
      dot.classList.toggle("done", it.done);
      dot.style.left = Math.max(4, front - rank * spacing).toFixed(1) + "%";
    });
    state.items.forEach(it => {
      if (!it.out) return;
      const dot = document.querySelector('.derby-prog-dot[data-prog-dot="' + it.id + '"]');
      if (!dot) return;
      dot.classList.add("out");
      dot.classList.remove("picked", "done");
      dot.style.left = "4%";
    });
  }
  function derbyRenderFrame_(t, G) {
    if (!derbyRace) return;
    G = G || derbyGeometry_();
    const duration = DERBY_CONFIG.raceDurationMs;
    const camP = Math.max(0, Math.min(1, t / duration));
    const lead = (DERBY_CONFIG.phases && DERBY_CONFIG.phases.telegraphMs) || 600;
    const trackEl = $("derbyTrack");
    const slow = !!(derbyRace.photoFinish && derbyRace.slowStart != null &&
      t >= derbyRace.slowStart && t < derbyRace.slowEnd);
    if (trackEl) {
      trackEl.classList.toggle("sprint", derbyPhaseAt_(camP) === "sprint" && !derbyResult);
      trackEl.classList.toggle("slowmo", slow);
      if (slow && !derbyResult) {
        const photoEl = $("derbyPhoto");
        if (photoEl) {
          let wh = null;
          if (derbyRace.winnerId && t >= derbyRace.winnerFinish) {
            wh = DERBY_CONFIG.horses.find(h => h.id === derbyRace.winnerId);
          }
          const ckey = wh ? "slow:" + wh.id : "slow";
          if (photoEl.dataset.callout !== ckey) {
            photoEl.dataset.callout = ckey;
            if (wh) photoEl.innerHTML = derbyCalloutWinnerHtml_(wh, "📸 Photo finish! ");
            else photoEl.textContent = "📸 Photo finish!";
          }
          photoEl.hidden = false;
        }
      }
    }
    const evEl = $("derbyEvent");
    if (evEl) {
      const showEv = !derbyResult && !slow && !!derbyRace.eventText && derbyRace.eventAt > 0 &&
        t >= derbyRace.eventAt && t < derbyRace.eventAt + 2200;
      if (showEv) {
        if (evEl.textContent !== derbyRace.eventText) evEl.textContent = derbyRace.eventText;
        evEl.hidden = false;
      } else if (!evEl.hidden) evEl.hidden = true;
    }
    derbyUpdateHazards_(camP, G);
    const post = $("derbyPost");
    if (post) post.style.transform = "translateX(" + (G.startX - 8 + (1 - camP) * G.D * 0.55).toFixed(1) + "px)";
    const gate = $("derbyGate");
    if (gate) gate.style.transform = "translateX(" + (G.startX + 50 - camP * G.D * 6).toFixed(1) + "px)";
    derbySetScroll_(camP, G);
    const boom = $("derbyBoom");
    if (boom) boom.style.display = "none";
    const riderEl = $("derbyRider");
    if (riderEl) riderEl.style.display = "none";
    const brawl = $("derbyBrawl");
    if (brawl) brawl.style.display = "none";
    const mouseEl = $("derbyMouse");
    if (mouseEl) mouseEl.style.display = "none";
    const toyEl = $("derbyToy");
    if (toyEl) toyEl.style.display = "none";

    derbyRace.runners.forEach(r => {
      const el = r.el;
      if (!el) return;
      const art = r.art || (r.art = el.querySelector(".derby-animal"));
      if (r.eventAt > 0) el.classList.toggle("telegraph", t >= r.eventAt - lead && t < r.eventAt);
      if (r.jet && t >= r.eventAt) el.classList.add("jet-on");
      if (r.legs && t >= r.eventAt) el.classList.add("legs-on");
      if (r.chase && t >= r.eventAt) el.classList.add("chase-on");
      if (r.superJump && t >= r.eventAt) el.classList.add("superjump-on");

      // Rabbit freezes just short of the line: runs normally until the late event, then stops dead.
      if (r.rabbitStop) {
        if (t < r.eventAt) {
          const rawU = Math.max(0, Math.min(1, t / r.time));
          const x = Math.max(16, G.startX + (rawU - camP) * G.D);
          r.lastX = x;
          el.style.transform = "translate(" + x.toFixed(1) + "px,0px)";
          derbyDriveGait_(el, rawU * G.D + camP * G.D * (3.2 * DERBY_GROUND_SCROLL - 1));
          return;
        }
        if (r.bx == null) {
          r.bx = r.lastX != null ? r.lastX : G.startX;
          el.classList.add("freeze-on");
          el.classList.remove("telegraph");
          derbyGaitRest_(el);
        }
        el.style.transform = "translate(" + r.bx.toFixed(1) + "px,0px)";
        return;
      }

      // Cat spots a mouse: it skids, turns and chases the mouse off the track to the left.
      if (r.mouse) {
        if (t < r.eventAt) {
          const rawU = Math.max(0, Math.min(1, t / r.time));
          const x = Math.max(16, G.startX + (rawU - camP) * G.D);
          r.lastX = x;
          el.style.transform = "translate(" + x.toFixed(1) + "px,0px)";
          derbyDriveGait_(el, rawU * G.D + camP * G.D * (3.2 * DERBY_GROUND_SCROLL - 1));
          return;
        }
        if (r.bx == null) {
          r.bx = r.lastX != null ? r.lastX : G.startX;
          el.classList.add("mouse-on");
          el.classList.remove("telegraph");
          if (art && art.style.transform !== "scaleX(-1)") art.style.transform = "scaleX(-1)";
        }
        const dt = Math.max(0, t - r.eventAt) / 1000;
        const chase = Math.max(0, dt - 0.16);
        if (mouseEl) {
          const laneTop = DERBY_LANE_TOP + r.laneIdx * DERBY_LANE_GAP;
          const mouseX = r.bx + 26 - 245 * dt;
          const mouseY = laneTop + 19 - Math.abs(Math.sin(dt * 22)) * 5;
          mouseEl.style.display = "block";
          mouseEl.style.transform = "translate(" + mouseX.toFixed(1) + "px," + mouseY.toFixed(1) + "px)";
        }
        const catX = r.bx - 2 - 195 * chase;
        const catY = Math.abs(Math.sin(chase * 10)) * 4;
        el.style.transform = "translate(" + catX.toFixed(1) + "px," + catY.toFixed(1) + "px)";
        el.style.visibility = catX < -60 ? "hidden" : "";
        derbyDriveGait_(el, 60 + chase * 195);
        return;
      }

      // Dog spots a bouncing ball: it turns and bolts after the ball off the track to the left.
      if (r.fetch) {
        if (t < r.eventAt) {
          const rawU = Math.max(0, Math.min(1, t / r.time));
          const x = Math.max(16, G.startX + (rawU - camP) * G.D);
          r.lastX = x;
          el.style.transform = "translate(" + x.toFixed(1) + "px,0px)";
          derbyDriveGait_(el, rawU * G.D + camP * G.D * (3.2 * DERBY_GROUND_SCROLL - 1));
          return;
        }
        if (r.bx == null) {
          r.bx = r.lastX != null ? r.lastX : G.startX;
          el.classList.add("fetch-on");
          el.classList.remove("telegraph");
          if (art && art.style.transform !== "scaleX(-1)") art.style.transform = "scaleX(-1)";
        }
        const dt = Math.max(0, t - r.eventAt) / 1000;
        const chase = Math.max(0, dt - 0.14);
        if (toyEl) {
          const laneTop = DERBY_LANE_TOP + r.laneIdx * DERBY_LANE_GAP;
          const toyX = r.bx + 28 - 255 * dt;
          const toyY = laneTop + 10 - Math.abs(Math.sin(dt * 7.5)) * 18;
          toyEl.style.display = "block";
          toyEl.style.transform = "translate(" + toyX.toFixed(1) + "px," + toyY.toFixed(1) + "px) rotate(" + (dt * 520).toFixed(0) + "deg)";
        }
        const dogX = r.bx - 2 - 215 * chase;
        const dogY = Math.abs(Math.sin(chase * 8.5)) * 5;
        el.style.transform = "translate(" + dogX.toFixed(1) + "px," + dogY.toFixed(1) + "px)";
        el.style.visibility = dogX < -60 ? "hidden" : "";
        derbyDriveGait_(el, 60 + chase * 215);
        return;
      }

      if (r.exploded) {
        if (t < r.eventAt) {
          const rawU = Math.max(0, Math.min(1, t / r.time));
          const wob = 12 * Math.sin(rawU * Math.PI * 2 * r.freq + r.phase) * Math.sin(rawU * Math.PI);
          // Track x follows progress only (no sideways wobble/lane shift) so the running order
          // always matches the progress dots; the wobble is kept as a small vertical jostle.
          const x = Math.max(16, G.startX + (rawU * 0.9 - camP) * G.D);
          r.lastX = x;
          el.style.transform = "translate(" + x.toFixed(1) + "px," + (wob * 0.16).toFixed(1) + "px)";
          derbyDriveGait_(el, rawU * 0.9 * G.D + camP * G.D * (3.2 * DERBY_GROUND_SCROLL - 1));
          return;
        }
        if (r.bx == null) {
          r.bx = r.lastX != null ? r.lastX : G.startX;
          el.classList.add("airborne");
        }
        const dt = (t - r.eventAt) / 1000;
        const bx = r.bx + r.boostX * dt;
        const by = -(160 + r.boostY) * dt + 260 * dt * dt;
        const rot = r.spin * dt;
        el.style.transform = "translate(" + bx.toFixed(1) + "px," + by.toFixed(1) + "px) rotate(" + rot.toFixed(1) + "deg)";
        el.style.opacity = Math.max(0, 1 - dt / 1.15).toFixed(2);
        if (dt > 1.25) el.style.visibility = "hidden";
        if (boom && dt >= 0 && dt <= 0.75) {
          const k = dt / 0.75;
          const laneTop = DERBY_LANE_TOP + r.laneIdx * DERBY_LANE_GAP;
          boom.style.display = "block";
          boom.style.transform = "translate(" + (r.bx + 24).toFixed(1) + "px," + (laneTop + 14).toFixed(1) + "px) scale(" + (0.55 + 1.55 * k).toFixed(2) + ") rotate(" + (k * 80).toFixed(0) + "deg)";
          boom.style.opacity = (1 - k).toFixed(2);
        }
        return;
      }

      if (r.fight) {
        if (t < r.eventAt) {
          const rawU = Math.max(0, Math.min(1, t / r.time));
          const wob = 14 * Math.sin(rawU * Math.PI * 2 * r.freq + r.phase) * Math.sin(rawU * Math.PI);
          const x = Math.max(16, G.startX + (rawU - camP) * G.D);
          r.lastX = x;
          el.style.transform = "translate(" + x.toFixed(1) + "px," + (wob * 0.16).toFixed(1) + "px)";
          derbyDriveGait_(el, rawU * G.D + camP * G.D * (3.2 * DERBY_GROUND_SCROLL - 1));
          return;
        }
        if (derbyRace.fightMeetX == null) {
          const xs = derbyRace.runners.filter(q => q.fight).map(q => q.lastX != null ? q.lastX : G.startX);
          derbyRace.fightMeetX = xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : G.startX;
          derbyRace.fightCamP0 = Math.min(1, r.eventAt / duration);
        }
        el.classList.add("fighting");
        const isDog = r.horse.species === "dog";
        if (isDog && art && art.style.transform !== "scaleX(-1)") art.style.transform = "scaleX(-1)";
        const dt = Math.max(0, t - r.eventAt);
        const k = Math.min(1, dt / 320);
        const camDrift = (camP - derbyRace.fightCamP0) * G.D;
        const fromX = r.lastX != null ? r.lastX : G.startX;
        const targetX = derbyRace.fightMeetX + (isDog ? 5 : -5);
        const jig = Math.sin(t / 60 + (isDog ? 0 : 1.7)) * 1.6;
        const x = fromX + (targetX - fromX) * k - camDrift + jig;
        const yOff = (isDog ? 19 : -19) * k;
        el.style.transform = "translate(" + x.toFixed(1) + "px," + yOff.toFixed(1) + "px)";
        if (x < -70) el.style.visibility = "hidden";
        if (brawl) {
          const bx = derbyRace.fightMeetX - camDrift;
          if (bx > -30 && bx < G.W + 30) {
            brawl.style.display = "block";
            const pulse = 1 + 0.1 * Math.sin(t / 80);
            brawl.style.transform = "translate(" + bx.toFixed(1) + "px,126px) scale(" + pulse.toFixed(2) + ") rotate(" + (Math.sin(t / 70) * 10).toFixed(1) + "deg)";
            brawl.style.opacity = "1";
          }
        }
        return;
      }

      if (r.buck) {
        if (t < r.eventAt) {
          const rawU = Math.max(0, Math.min(1, t / r.time));
          const wob = 14 * Math.sin(rawU * Math.PI * 2 * r.freq + r.phase) * Math.sin(rawU * Math.PI);
          const x = Math.max(16, G.startX + (rawU - camP) * G.D);
          r.lastX = x;
          el.style.transform = "translate(" + x.toFixed(1) + "px," + (wob * 0.16).toFixed(1) + "px)";
          derbyDriveGait_(el, rawU * G.D + camP * G.D * (3.2 * DERBY_GROUND_SCROLL - 1));
          return;
        }
        if (r.bx == null) {
          r.bx = r.lastX != null ? r.lastX : G.startX;
          el.classList.add("buck-on");
          if (art && art.style.transform !== "scaleX(-1)") art.style.transform = "scaleX(-1)";
          derbyRace.rider = {
            at: r.eventAt, x: r.bx + 20, y: DERBY_LANE_TOP + r.laneIdx * DERBY_LANE_GAP + 10,
            vx: r.flyVx, vy: r.flyVy, spin: r.flySpin
          };
        }
        const dt = Math.max(0, t - r.eventAt) / 1000;
        const x = r.bx - 215 * dt;
        el.style.transform = "translate(" + x.toFixed(1) + "px,0px)";
        if (x < -60) el.style.visibility = "hidden";
        if (riderEl && derbyRace.rider) {
          const rd = derbyRace.rider;
          const fdt = Math.max(0, t - rd.at) / 1000;
          if (fdt <= 1.3) {
            const fx = rd.x + rd.vx * fdt;
            const fy = rd.y + rd.vy * fdt + 0.5 * 430 * fdt * fdt;
            riderEl.style.display = "block";
            riderEl.style.transform = "translate(" + fx.toFixed(1) + "px," + fy.toFixed(1) + "px) rotate(" + (rd.spin * fdt).toFixed(1) + "deg)";
            riderEl.style.opacity = Math.max(0, 1 - Math.max(0, fdt - 0.55) / 0.7).toFixed(2);
          }
        }
        return;
      }

      const rawU = Math.max(0, Math.min(1, t / r.finish));
      const warped = r.warp ? Math.pow(rawU, r.warp) : rawU;
      const wobAmp = r.horse.species === "tortoise" ? 5 : (r.horse.species === "snake" ? 9 : 15);
      const wob = wobAmp * Math.sin(rawU * Math.PI * 2 * r.freq + r.phase) * Math.sin(rawU * Math.PI);
      // Every finisher reaches the finish line (startX) at its own finish time; the camera stops
      // once the winner crosses, the rest cross after, then everyone keeps galloping off-screen right.
      // Horizontal position is purely a function of the same progress used by the progress dots,
      // so the race on track always ranks the runners in the order shown below it; the wobble is
      // applied vertically as a jostle instead of sideways.
      let x = Math.max(16, G.startX + (warped - camP) * G.D);
      if (t > r.finish) {
        const exitSpeed = DERBY_CONFIG.exitSpeed || 165;
        x = G.startX + (derbyExitTravelMs_(t - r.finish) / 1000) * exitSpeed;
        if (x > G.W + 60) el.style.visibility = "hidden";
      }
      const yOff = ((r.chaseDog && t <= r.finish) ? 9 + 3 * Math.sin(t / 100 + r.phase) : 0) + wob * 0.16;
      el.style.transform = "translate(" + x.toFixed(1) + "px," + yOff.toFixed(1) + "px)";
      el.classList.toggle("winner", r.horse.id === derbyRace.winnerId && t >= r.finish);
      derbyDriveGait_(el, derbyGroundDist_(r, t, camP, G));
    });
    derbyRenderProgress_(t);
    if (derbyResult && derbyResult.orderTimes) derbyRenderOrder_(t);
  }
  // Reset to a fresh race: clear the result, put everyone back at the gate and roll new odds.
  // Triggered manually (the "New odds" button after a result, or dismissing the win screen).
  function derbyNewRound_() {
    if (derbyRacing) return;
    const fromResult = !!derbyResult;
    if (derbyWinTimer) { clearTimeout(derbyWinTimer); derbyWinTimer = 0; }
    const box = $("derbyWin");
    if (box) { box.hidden = true; box.classList.remove("show"); }
    derbyResult = null;
    derbyRace = null;
    derbyForm = derbyRollForm_(DERBY_CONFIG.horses);
    derbyBuildBoard_();
    derbyResetScene_();
    derbyUpdateUI_();
    if (fromResult) derbyScrollBoardIntoView_();
    else derbyScrollViewTopIfClipped_();
  }
  // After a result, New odds brings the whole board + explainer + stake + Start block into view
  // in one move, so there is no hunting/scrolling around the Start button.
  function derbyScrollBoardIntoView_() {
    const view = $("view-derby"), card = $("derbyCard"), board = $("derbyBoard");
    if (!view || view.hidden || !card) return;
    const tb = document.querySelector(".topbar");
    const topH = tb ? tb.getBoundingClientRect().height : 0;
    const target = board && board.getBoundingClientRect().height
      ? board.getBoundingClientRect().top
      : card.getBoundingClientRect().top;
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - vh);
    const y = Math.min(maxScroll, target + window.pageYOffset - topH - 6);
    if (Math.abs(y - window.pageYOffset) > 6) derbyPageScrollTo_(y);
  }
  function derbyPageScrollTo_(y) {
    const reduce = typeof reducedMotion === "function" && reducedMotion();
    const top = Math.max(0, Math.round(y));
    try { window.scrollTo({ top: top, behavior: reduce ? "auto" : "smooth" }); }
    catch (e) { window.scrollTo(0, top); }
  }
  function derbyScrollViewTopIfClipped_() {
    const view = $("view-derby");
    if (!view || view.hidden) return;
    const tb = document.querySelector(".topbar");
    const topH = tb ? tb.getBoundingClientRect().height : 0;
    const vr = view.getBoundingClientRect();
    if (vr.top < topH - 1) derbyPageScrollTo_(vr.top + window.pageYOffset - topH - 4);
  }
  // Starting a race collapses the odds board; frame the live race + result card between the
  // top bar and the tab bar in one smooth move instead of letting the scroll clamp jump.
  function derbyScrollLiveIntoView_() {
    const view = $("view-derby"), card = $("derbyCard");
    if (!view || view.hidden || !card) return;
    const tb = document.querySelector(".topbar"), tab = document.querySelector(".tabbar");
    const topH = tb ? tb.getBoundingClientRect().height : 0;
    const tabH = tab ? tab.getBoundingClientRect().height : 0;
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    const vr = view.getBoundingClientRect(), cr = card.getBoundingClientRect();
    if (vr.top >= topH - 1 && cr.bottom <= vh - tabH + 1) return; // already framed
    const docTop = vr.top + window.pageYOffset;
    const contentH = cr.bottom - vr.top;
    const track = $("derbyTrack");
    const trackOffset = track ? track.getBoundingClientRect().top - vr.top : 0;
    // Keep the header visible unless the screen is so short that the live card would lose more
    // than a line or two; then slide up just enough to keep the track + card + controls in view.
    const avail = vh - topH - tabH;
    const fitTop = contentH > avail + 20 ? Math.min(topH + 4, (vh - tabH - 4) - contentH) : topH + 4;
    const trackTop = topH + 6 - trackOffset; // never let the track slide under the top bar
    const desiredViewTop = Math.max(fitTop, trackTop);
    derbyPageScrollTo_(docTop - desiredViewTop);
  }
  function derbyHideWin_() {
    if (derbyWinTimer) { clearTimeout(derbyWinTimer); derbyWinTimer = 0; }
    const box = $("derbyWin");
    if (box) { box.hidden = true; box.classList.remove("show"); }
  }
  // Closing the win screen resets the race with fresh odds for a new round.
  function derbyWinDismiss_() {
    derbyHideWin_();
    if (derbyResult && !derbyRacing) derbyNewRound_();
  }
  function derbyShowWin_(res) {
    if (!res || !res.won) return;
    const box = $("derbyWin");
    if (!box) return;
    res.celebrated = true;
    const conf = $("derbyWinConfetti");
    if (conf) {
      const colors = ["#22d3ee", "#ff4fd8", "#fbbf24", "#a78bfa", "#34d399", "#f97316", "#fde047", "#f8fafc"];
      let html = "";
      for (let i = 0; i < 30; i++) {
        const left = Math.round(Math.random() * 100);
        const dur = (1.8 + Math.random() * 1.8).toFixed(2);
        const delay = (Math.random() * 1.6).toFixed(2);
        const drift = Math.round(Math.random() * 140 - 70);
        const spin = Math.round(360 + Math.random() * 720);
        const w = 6 + Math.round(Math.random() * 6);
        const h = 8 + Math.round(Math.random() * 8);
        const col = colors[Math.floor(Math.random() * colors.length)];
        html += `<span class="derby-confetti-piece" style="left:${left}%;width:${w}px;height:${h}px;background:${col};--dur:${dur}s;--delay:${delay}s;--drift:${drift}px;--spin:${spin}deg"></span>`;
      }
      conf.innerHTML = html;
    }
    const first = res.first, second = res.second;
    const facesEl = $("derbyWinFaces");
    let facesShown = false;
    if (facesEl) {
      const list = [{ h: first, tag: "1st" }, { h: second, tag: "2nd" }].filter(x => x.h);
      if (list.length) {
        facesEl.innerHTML = list.map(x =>
          `<span class="derby-win-face"><span class="derby-win-face-pic" style="--c:${esc(x.h.color)};--c2:${esc(x.h.accent || "#ffffff")};--c3:${esc(x.h.detail || "#333333")}">` +
          `<img src="${esc(derbyPortraitSrc_(x.h))}" alt="${esc(x.h.name + " — " + x.tag)}" onerror="this.remove()">${derbyMiniSvg_(x.h, false)}</span>` +
          `<span class="derby-win-face-name">${esc(x.h.name)}</span><span class="derby-win-face-tag">${x.tag}</span></span>`
        ).join("");
        facesEl.hidden = false;
        facesShown = true;
      } else {
        facesEl.innerHTML = "";
        facesEl.hidden = true;
      }
    }
    const pairEl = $("derbyWinPair");
    if (pairEl) {
      if (facesShown) {
        pairEl.textContent = "";
        pairEl.hidden = true;
      } else {
        pairEl.hidden = false;
        pairEl.textContent = (first ? first.name + " " + (first.icon || "") : "") + " & " +
          (second ? second.name + " " + (second.icon || "") : "") + " — 1st & 2nd";
      }
    }
    const amtEl = $("derbyWinAmt");
    if (amtEl) amtEl.textContent = "Profit +" + res.net + " 🐾";
    const subEl = $("derbyWinSub");
    if (subEl) subEl.textContent = "Bet " + res.stake + " · Returned " + res.payout + " 🐾 · Wallet " + derbyState.coins.toLocaleString("en-MY") + " 🐾";
    box.hidden = false;
    box.classList.remove("show");
    void box.offsetWidth;
    box.classList.add("show");
    const btn = $("derbyWinCollect");
    if (btn) { try { btn.focus({ preventScroll: true }); } catch (e) {} }
  }
  function derbyScheduleWin_(res, delay) {
    if (!res || !res.won || res.celebrated) return;
    if (derbyWinTimer) clearTimeout(derbyWinTimer);
    derbyWinTimer = setTimeout(() => {
      derbyWinTimer = 0;
      if (derbyResult === res && res.won && !res.celebrated) derbyShowWin_(res);
    }, delay || 0);
  }

  function derbyStopAfter_() {
    if (derbyAfterRaf) { cancelAnimationFrame(derbyAfterRaf); derbyAfterRaf = 0; }
  }
  function derbyClearTrackConfetti_() {
    const box = $("derbyTrackConfetti");
    if (box) box.innerHTML = "";
  }
  // Two-wave confetti and streamers falling across the track for ~3.5s after the result lands.
  function derbyTrackConfetti_() {
    const box = $("derbyTrackConfetti");
    if (!box) return;
    const colors = ["#22d3ee", "#ff4fd8", "#fbbf24", "#a78bfa", "#34d399", "#f97316", "#fde047", "#f8fafc"];
    let html = "";
    for (let i = 0; i < 56; i++) {
      const secondWave = i >= 34;
      const left = 5 + Math.round(Math.random() * 90);
      const dur = (secondWave ? 1.7 + Math.random() * 0.8 : 1.5 + Math.random() * 0.8).toFixed(2);
      const delay = (secondWave ? 0.55 + Math.random() * 0.55 : Math.random() * 0.18).toFixed(2);
      const drift = Math.round(Math.random() * 90 - 45);
      const spin = Math.round(240 + Math.random() * 720);
      const streamer = Math.random() < 0.35;
      const w = streamer ? 3 + Math.round(Math.random() * 2) : 6 + Math.round(Math.random() * 4);
      const h = streamer ? 12 + Math.round(Math.random() * 7) : 7 + Math.round(Math.random() * 5);
      const col = colors[Math.floor(Math.random() * colors.length)];
      html += `<span class="derby-confetti-piece${streamer ? " streamer" : ""}" style="left:${left}%;width:${w}px;height:${h}px;background:${col};--dur:${dur}s;--delay:${delay}s;--drift:${drift}px;--spin:${spin}deg"></span>`;
    }
    box.innerHTML = html;
  }
  // After the result is shown, keep rendering the remaining runners at normal speed so the
  // stragglers still cross the line and exit behind the result panel.
  function derbyPlayOutAfter_(fromT, G) {
    derbyStopAfter_();
    if (!derbyRace) return;
    const endT = derbyRace.endT || fromT;
    if (!(fromT < endT)) return;
    const start = performance.now();
    const step = now => {
      derbyAfterRaf = 0;
      if (!derbyRace || derbyRacing || !derbyResult) return;
      const t = Math.min(endT, fromT + (now - start));
      derbyRenderFrame_(t, G || derbyGeometry_());
      if (t < endT) {
        derbyAfterRaf = requestAnimationFrame(step);
      } else {
        const track = $("derbyTrack");
        if (track) track.classList.remove("racing");
      }
    };
    derbyAfterRaf = requestAnimationFrame(step);
  }

  function derbyResetScene_() {
    if (!derbyInited) return;
    derbyStopAfter_();
    derbyHideWin_();
    const track = $("derbyTrack");
    if (track) track.classList.remove("racing", "sprint", "slowmo");
    const G = derbyGeometry_();
    if (track) {
      track.querySelectorAll(".derby-runner").forEach(el => {
        el.classList.remove("jet-on", "legs-on", "chase-on", "fighting", "buck-on", "telegraph", "airborne", "picked", "winner", "superjump-on", "freeze-on", "mouse-on", "fetch-on");
        el.style.opacity = "";
        el.style.visibility = "";
        el.style.transform = "translate(" + G.startX + "px,0px)";
        const art = el.querySelector(".derby-animal");
        if (art) art.style.transform = "";
        derbyGaitRest_(el);
      });
    }
    derbyUpdateHazards_(0, G);
    const photo = $("derbyPhoto");
    if (photo) {
      photo.hidden = true;
      delete photo.dataset.callout;
      photo.textContent = "📸 Photo finish!";
    }
    const evEl = $("derbyEvent");
    if (evEl) evEl.hidden = true;
    const wcEl = $("derbyWinnerCard");
    if (wcEl) { wcEl.hidden = true; wcEl.innerHTML = ""; delete wcEl.dataset.who; }
    const tcEl = $("derbyTrackConfetti");
    if (tcEl) tcEl.innerHTML = "";
    const boom = $("derbyBoom");
    if (boom) { boom.style.display = "none"; boom.style.opacity = "0"; }
    const rider = $("derbyRider");
    if (rider) { rider.style.display = "none"; rider.style.opacity = ""; }
    const brawl = $("derbyBrawl");
    if (brawl) { brawl.style.display = "none"; brawl.style.opacity = ""; }
    const mouseEl = $("derbyMouse");
    if (mouseEl) mouseEl.style.display = "none";
    const toyEl = $("derbyToy");
    if (toyEl) toyEl.style.display = "none";
    const post = $("derbyPost");
    if (post) post.style.transform = "translateX(" + (G.startX - 8 + G.D * 0.55).toFixed(1) + "px)";
    const gate = $("derbyGate");
    if (gate) gate.style.transform = "translateX(" + (G.startX + 50).toFixed(1) + "px)";
    derbySetScroll_(0, G);
    const ord = $("derbyOrder");
    if (ord) { ord.innerHTML = ""; delete ord.dataset.key; }
  }
  function derbyRenderOrder_(t) {
    const el = $("derbyOrder");
    if (!el) return;
    const photo = $("derbyPhoto");
    const hasResult = !!(derbyResult && derbyResult.order && derbyResult.order.length);
    const wc = $("derbyWinnerCard");
    if (wc) {
      if (!hasResult) {
        wc.hidden = true;
        if (wc.dataset.who) { delete wc.dataset.who; wc.innerHTML = ""; }
      } else {
        const wn = derbyResult.order[0];
        const wh = DERBY_CONFIG.horses[wn - 1];
        const wkey = "who:" + wn + ":" + wh.id;
        if (wc.dataset.who !== wkey) {
          wc.dataset.who = wkey;
          wc.innerHTML =
            `<span class="derby-winner-crown" aria-hidden="true">👑</span>` +
            `<span class="derby-winner-tag">Winner</span>` +
            `<span class="derby-winner-pic" style="--c:${esc(wh.color)};--c2:${esc(wh.accent || "#ffffff")};--c3:${esc(wh.detail || "#333333")}">${derbyPortraitImg_(wh, "derby-winner-img")}${derbyMiniSvg_(wh, false)}</span>` +
            `<span class="derby-winner-name">${wn} · ${esc(wh.name)}</span>`;
        }
        wc.hidden = false;
      }
    }
    if (photo) {
      if (!hasResult) {
        photo.hidden = true;
        if (photo.dataset.callout) { delete photo.dataset.callout; photo.textContent = "📸 Photo finish!"; }
      } else {
        const wn = derbyResult.order[0];
        const wh = DERBY_CONFIG.horses[wn - 1];
        const pkey = "res:" + (derbyResult.photo ? "p" : "n") + wn;
        if (photo.dataset.callout !== pkey) {
          photo.dataset.callout = pkey;
          photo.innerHTML = derbyCalloutWinnerHtml_(wh, derbyResult.photo ? "📸 Photo finish! " : "🏁 ");
        }
        photo.hidden = false;
      }
    }
    if (!derbyResult || !derbyResult.order) {
      if (el.innerHTML) el.innerHTML = "";
      delete el.dataset.key;
      return;
    }
    const showAll = typeof t !== "number";
    const times = derbyResult.orderTimes || [];
    const flags = derbyResult.order.map((n, i) => (showAll || !times.length || t >= times[i]) ? "1" : "0").join("");
    const dnfSig = (derbyResult.dnf || []).map(d => d.num + d.reason).join(",");
    const key = flags + "|" + derbyResult.order.join(",") + "|" + dnfSig;
    if (el.dataset.key === key && el.innerHTML) return;
    el.dataset.key = key;
    let html = '<span class="derby-order-lab">FINISH</span>' + derbyResult.order.map((n, i) => {
      const h = DERBY_CONFIG.horses[n - 1];
      const crossed = flags.charAt(i) === "1";
      const ink = crossed ? derbyInkFor_(h.color) : h.color;
      return `<span class="derby-ord${i === 0 ? " first" : ""}${crossed ? "" : " pending"}" title="${esc(h.name)} · ${esc(h.speciesName)}" style="--c:${esc(h.color)};--ink:${esc(ink)}">` +
        `<span class="derby-ord-ico" aria-hidden="true"><span class="derby-ord-pic">${derbyPortraitImg_(h, "derby-ord-img")}${derbyMiniSvg_(h, true)}</span></span>` +
        `<span class="derby-ord-num">${n}</span></span>`;
    }).join("");
    (derbyResult.dnf || []).forEach(d => {
      const h = DERBY_CONFIG.horses[d.num - 1];
      if (!h) return;
      const ico = d.reason === "explosion" ? "💥" : d.reason === "buck" ? "🤠"
        : d.reason === "rabbitStop" ? "🛑" : d.reason === "mouse" ? "🐭" : d.reason === "fetch" ? "🎾" : "💢";
      html += `<span class="derby-ord-boom" aria-hidden="true">${ico}</span><span class="derby-ord gone" title="${esc(h.name)} · out" style="--c:${esc(h.color)};--ink:${esc(derbyInkFor_(h.color))}">${d.num}</span>`;
    });
    el.innerHTML = html;
  }

  // ======================= init & update =======================
  function initDerby_() {
    if (derbyInited) return;
    const track = $("derbyTrack"), board = $("derbyBoard");
    if (!track || !board) return;
    derbyInited = true;
    const cfg = DERBY_CONFIG;
    const gateStalls = cfg.horses.map((h, i) =>
      `<span class="derby-stall" style="top:${DERBY_LANE_TOP + i * DERBY_LANE_GAP}px;left:${i * 5}px"></span>`
    ).join("");
    const runners = cfg.horses.map((h, i) =>
      `<span class="derby-runner" data-runner="${esc(h.id)}" data-species="${esc(h.species)}" style="--c:${esc(h.color)};--c2:${esc(h.accent || "#ffffff")};--c3:${esc(h.detail || "#333333")};--ink:${esc(derbyInkFor_(h.color))};--d:${(i * -0.06).toFixed(2)}s;top:${DERBY_LANE_TOP + i * DERBY_LANE_GAP}px;z-index:${10 + i}">` +
      `<span class="derby-dust" aria-hidden="true"></span>` +
      `<span class="derby-animal">${h.species === "tortoise" ? '<span class="derby-jet" aria-hidden="true"></span>' : ''}${derbyAnimalSvg_(h.species)}</span>` +
      `<span class="derby-num">${i + 1}</span><span class="derby-warn" aria-hidden="true">!</span><span class="derby-crown" aria-hidden="true">👑</span></span>`
    ).join("");
    const hazards = `<span class="derby-hazard hz-cone" data-hp="0.36"></span>` +
      `<span class="derby-hazard hz-puddle" data-hp="0.50"></span>` +
      `<span class="derby-hazard hz-cone" data-hp="0.64"></span>`;
    track.innerHTML = `
      <div class="derby-world" id="derbyWorld">
        <div class="derby-layer derby-far" id="derbyFar"></div>
        <div class="derby-layer derby-dirt" id="derbyDirt"></div>
        <div class="derby-layer derby-lane-guides" id="derbyLaneGuides"></div>
        <div class="derby-layer derby-rail derby-rail-top" id="derbyRailTop"></div>
        <div class="derby-layer derby-rail derby-rail-bot" id="derbyRailBot"></div>
        <div class="derby-layer derby-near" id="derbyNear"></div>
        <div class="derby-gate" id="derbyGate">${gateStalls}</div>
        <div class="derby-post" id="derbyPost"></div>
        ${hazards}
        ${runners}
        <span class="derby-flyer" id="derbyRider" aria-hidden="true"><svg viewBox="0 0 16 18" aria-hidden="true"><circle cx="8" cy="5" r="3.4" fill="#f6d7b0" stroke="#5b4636" stroke-width=".6"/><path d="M4.6 4.2 C5.2 1 10.8 1 11.4 4.2 Z" fill="#1e293b"/><path d="M3.4 15.4 C4 10.4 12 10.4 12.6 15.4 Z" fill="#f8fafc" stroke="#334155" stroke-width=".7"/></svg></span>
        <span class="derby-brawl" id="derbyBrawl" aria-hidden="true">💢</span>
        <span class="derby-mouse" id="derbyMouse" aria-hidden="true">🐭</span>
        <span class="derby-toy" id="derbyToy" aria-hidden="true">🎾</span>
        <span class="derby-boom" id="derbyBoom" aria-hidden="true"></span>
        <div class="derby-order" id="derbyOrder"></div>
      </div>
      <div class="derby-speed" aria-hidden="true"></div>
      <div class="derby-winner-card" id="derbyWinnerCard" hidden aria-hidden="true"></div>
      <div class="derby-track-confetti" id="derbyTrackConfetti" aria-hidden="true"></div>
      <div class="derby-photo" id="derbyPhoto" hidden>📸 Photo finish!</div>
      <div class="derby-event" id="derbyEvent" hidden></div>`;
    const progEl = $("derbyProgress");
    if (progEl) {
      progEl.innerHTML = cfg.horses.map((h, i) =>
        `<span class="derby-prog-dot" data-prog-dot="${esc(h.id)}" title="${esc(h.name)} · ${esc(h.speciesName)}" style="--c:${esc(h.color)};--ink:${esc(derbyInkFor_(h.color))}">` +
        `${derbyPortraitImg_(h, "derby-prog-pic")}<span class="derby-prog-num">${i + 1}</span></span>`
      ).join("");
    }
    const entryIco = $("derbyEntryIco");
    if (entryIco) {
      entryIco.innerHTML = cfg.horses.filter(h => h.species === "horse" || h.species === "rabbit" || h.species === "tortoise")
        .map(h => `<span class="derby-entry-pic" title="${esc(h.name)}" style="--c:${esc(h.color)};--c2:${esc(h.accent || "#ffffff")};--c3:${esc(h.detail || "#333333")}">` +
          `${derbyPortraitImg_(h, "derby-entry-img")}${derbyMiniSvg_(h, false)}</span>`).join("");
    }
    derbyForm = derbyRollForm_(cfg.horses);
    derbyBuildBoard_();
    $("derbyStakes").innerHTML = cfg.stakes.map(s =>
      `<button type="button" class="chip derby-stake" data-stake="${s}">${s}</button>`
    ).join("");
    derbyState = derbyLoad_();
    derbyApplyGrant_(derbyState, Date.now());
    derbySave_(); // also clears any interrupted-race pending stake

    const card = $("derbyCard");
    if (card) card.addEventListener("click", e => {
      if (derbyRacing) return;
      const t = e.target;
      const howBtn = t && t.closest ? t.closest("#derbyHowBtn") : null;
      if (howBtn && derbyState) {
        derbyState.howOpen = !derbyState.howOpen;
        derbySave_();
        derbyUpdateUI_();
        return;
      }
      const pickBtn = t && t.closest ? t.closest("[data-pick]") : null;
      if (pickBtn) {
        if (derbyResult) return;
        derbyPick = derbyPick === pickBtn.dataset.pick ? "" : pickBtn.dataset.pick;
        derbyClearResult_();
        derbyUpdateUI_();
        return;
      }
      const stakeBtn = t && t.closest ? t.closest("[data-stake]") : null;
      if (stakeBtn && !stakeBtn.disabled) {
        if (derbyResult) return;
        derbyStake = Number(stakeBtn.dataset.stake) || cfg.stakes[0];
        derbyClearResult_();
        derbyUpdateUI_();
        return;
      }
      if (t && t.closest && t.closest("#derbyRaceBtn")) {
        if (derbyResult) derbyNewRound_();
        else derbyStartRace_();
      }
    });
    const playBtn = $("derbyPlayBtn");
    if (playBtn) playBtn.addEventListener("click", () => { if (typeof navTab_ === "function") navTab_("derby"); });
    const backBtn = $("derbyBackBtn");
    if (backBtn) backBtn.addEventListener("click", () => { derbyHideWin_(); if (typeof navBack_ === "function") navBack_("game"); });
    const collectBtn = $("derbyWinCollect");
    if (collectBtn) collectBtn.addEventListener("click", derbyWinDismiss_);
    const winBox = $("derbyWin");
    if (winBox) winBox.addEventListener("click", e => { if (e.target === winBox) derbyWinDismiss_(); });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && winBox && !winBox.hidden) derbyWinDismiss_();
    });
    window.addEventListener("resize", derbyResize_);

    derbyResetScene_();
    derbyTimer = setInterval(derbyTick_, 1000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) derbyTick_(); });
    derbyTick_();
  }

  function derbyClearResult_() {
    if (derbyRacing) return;
    derbyResult = null;
    derbyRace = null;
    derbyResetScene_();
  }

  // Called when leaving the Paw Derby page (nav away): close any win screen and finish any
  // post-result play-out so no animation keeps running off-screen.
  function derbyLeave_() {
    derbyHideWin_();
    if (!derbyRacing && derbyResult && derbyRace) {
      derbyStopAfter_();
      const track = $("derbyTrack");
      if (track) track.classList.remove("racing", "slowmo");
      derbyRenderFrame_(derbyRace.endT || derbyRace.maxFinish, derbyGeometry_());
      derbyRenderOrder_();
    }
  }

  // Called when the Paw Derby page becomes visible. Coming back to the page starts a fresh
  // round with fresh odds (unless a race is still running, or an unseen win screen is pending).
  function derbyEnter_() {
    if (!derbyInited) initDerby_();
    if (!derbyInited) return;
    if (derbyRacing) { derbyTick_(); return; }
    if (derbyResult && derbyResult.won && !derbyResult.celebrated && derbyRace) {
      const track = $("derbyTrack");
      if (track) track.classList.remove("racing");
      derbyRenderFrame_(derbyRace.endT || (derbyRace.maxFinish + 450), derbyGeometry_());
      derbyRenderOrder_();
      derbyScheduleWin_(derbyResult, 0);
      derbyTick_();
      return;
    }
    derbyNewRound_();
    derbyTick_();
  }

  function derbyResize_() {
    if (!derbyInited || derbyRacing) return;
    const view = $("view-derby");
    if (!view || view.hidden) return;
    if (derbyResult && derbyRace) {
      derbyStopAfter_();
      const track = $("derbyTrack");
      if (track) track.classList.remove("racing", "slowmo");
      derbyRenderFrame_(derbyRace.endT || (derbyRace.maxFinish + 450), derbyGeometry_());
      derbyRenderOrder_();
    } else if (!derbyResult) {
      derbyResetScene_();
    }
  }

  // Called by renderGame() whenever Progress renders; safe while a race is running.
  function renderDerby_() {
    if (!derbyInited) initDerby_();
    if (!derbyInited) return;
    derbyTick_();
  }

  function derbyTick_() {
    if (!derbyState) return;
    const added = derbyApplyGrant_(derbyState, Date.now());
    if (added > 0) {
      derbySave_();
      derbyPopWallet_();
    }
    derbyUpdateUI_();
  }

  function derbyUpdateUI_() {
    if (!derbyState) return;
    const cfg = DERBY_CONFIG;
    const capTxt = cfg.maxCoins.toLocaleString("en-MY");
    derbyWalletNodes_().forEach(el => {
      el.textContent = "🐾 " + derbyState.coins.toLocaleString("en-MY");
      el.title = "Paw Coins · refill cap " + capTxt;
    });
    const cardEl = $("derbyCard");
    if (cardEl) cardEl.classList.toggle("derby-live", derbyRacing || !!derbyResult);
    const progEl = $("derbyProgress");
    if (progEl) progEl.hidden = !derbyRacing;
    const weekEl = $("derbyWeek");
    if (weekEl) {
      const wn = derbyState.weekNet || 0;
      weekEl.textContent = "Net this week: " + (wn > 0 ? "+" : "") + wn + " 🐾";
    }
    const refill = derbyRefillText_();
    ["derbyRefill", "derbyRefillPage"].forEach(id => { const el = $(id); if (el) el.textContent = refill; });
    const rec = derbyRecordText_();
    ["derbyRecord", "derbyRecordPage"].forEach(id => { const el = $(id); if (el) el.textContent = rec; });
    const histEl = $("derbyHistory");
    if (histEl) histEl.textContent = derbyHistoryText_();
    const howEl = $("derbyHow");
    if (howEl) {
      const open = !!derbyState.howOpen;
      howEl.classList.toggle("open", open);
      const hb = $("derbyHowBtn"), hbody = $("derbyHowBody");
      if (hb) hb.setAttribute("aria-expanded", open ? "true" : "false");
      if (hbody) hbody.hidden = !open;
    }

    // If the balance dropped below the selected stake, pick the highest affordable stake.
    // While a race is running the current stake is locked, so leave it untouched.
    if (!derbyRacing) {
      const affordable = cfg.stakes.filter(s => s <= derbyState.coins);
      if (!affordable.length) derbyStake = 0;
      else if (affordable.indexOf(derbyStake) === -1) derbyStake = affordable[affordable.length - 1];
    }

    const pickPair = derbyPairByKey_(cfg.horses, derbyPick);
    const pickNums = pickPair ? pickPair.key.split("-") : [];
    const board = $("derbyBoard");
    if (board) {
      board.querySelectorAll("[data-pick]").forEach(b => {
        const on = b.dataset.pick === derbyPick;
        b.classList.toggle("on", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
        b.disabled = derbyRacing || !!derbyResult;
      });
      board.querySelectorAll("[data-hdr]").forEach(h => {
        h.classList.toggle("on", pickNums.indexOf(h.dataset.hdr) >= 0);
      });
    }
    const stakesEl = $("derbyStakes");
    if (stakesEl) stakesEl.querySelectorAll("[data-stake]").forEach(b => {
      const s = Number(b.dataset.stake);
      const on = s === derbyStake;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.disabled = derbyRacing || !!derbyResult || s > derbyState.coins;
    });

    const btn = $("derbyRaceBtn");
    if (btn) {
      if (derbyResult) {
        btn.disabled = false;
        btn.textContent = "🔄 New odds";
        btn.setAttribute("aria-label", "Reset the race with new odds");
      } else {
        const canRace = !derbyRacing && !!pickPair && derbyStake > 0 && derbyStake <= derbyState.coins;
        btn.disabled = !canRace;
        btn.textContent = derbyRacing ? "🏇 Racing…" : "🏁 Start race";
        btn.removeAttribute("aria-label");
      }
    }

    const msg = $("derbyMsg");
    if (msg) {
      msg.className = "derby-msg";
      if (derbyRacing) {
        const bet = derbyRace && derbyRace.bet;
        msg.textContent = bet
          ? "🏇 " + bet.stake + " 🐾 on " + bet.key + " (" + bet.aName + " & " + bet.bName + ") → returns " + bet.payout + " 🐾"
          : "And they're off! 🏇💨";
      } else if (derbyResult) {
        msg.textContent = derbyResult.message;
        msg.classList.add(derbyResult.won ? "win" : "lose");
      } else if (!pickPair) {
        msg.textContent = derbyState.coins < cfg.stakes[0]
          ? "Out of Paw Coins — a free +" + cfg.grantCoins + " refill is on its way."
          : "Pick two numbers on the odds board, then start the race.";
      } else if (!derbyStake || derbyStake > derbyState.coins) {
        msg.textContent = "Not enough Paw Coins yet — free +" + cfg.grantCoins + " refill in " + derbyFormatMs_(derbyState.lastGrantAt + cfg.grantIntervalMs - Date.now()) + ".";
      } else {
        const ret = derbyPairPayout_(derbyStake, cfg.horses, pickPair.a, pickPair.b, cfg.rtp, derbyForm);
        msg.textContent = "Bet " + derbyStake + " 🐾 on " + pickPair.a.name + " " + (pickPair.a.icon || "") +
          " & " + pickPair.b.name + " " + (pickPair.b.icon || "") + " — returns " + ret + " 🐾 (profit +" +
          (ret - derbyStake) + " 🐾)";
      }
    }
  }

  // ======================= race =======================
  function derbyStartRace_() {
    if (derbyRacing || derbyResult || !derbyState) return;
    const cfg = DERBY_CONFIG;
    const added = derbyApplyGrant_(derbyState, Date.now());
    if (added > 0) derbySave_();
    const pickPair = derbyPairByKey_(cfg.horses, derbyPick);
    const stake = derbyStake;
    if (!pickPair) { derbyUpdateUI_(); return; }
    if (!stake || stake > derbyState.coins) { derbyUpdateUI_(); return; }

    derbyHideWin_();
    derbyResult = null;
    derbyRacing = true;
    const duration = cfg.raceDurationMs;
    if (!derbyForm) derbyForm = derbyRollForm_(cfg.horses);
    const raceForm = derbyForm.slice();
    const lockedPayout = derbyPairPayout_(stake, cfg.horses, pickPair.a, pickPair.b, cfg.rtp, raceForm);
    // Hold the stake when the race starts; settlement returns the payout from here.
    derbyState.coins = Math.max(0, derbyState.coins - stake);
    derbyState.pendingStake = stake;
    derbySave_();
    const scenario = derbyScenario_(cfg.horses, Math.random, null, raceForm);
    const fullOrder = derbyFinishOrder_(cfg.horses, Math.random, scenario.weights);
    const dnfSet = new Set(scenario.dnf || []);
    const finishers = fullOrder.filter(h => !dnfSet.has(cfg.horses.indexOf(h)));
    const track = $("derbyTrack");
    const G = derbyGeometry_();
    const exitPx = Math.max(80, G.W + 64 - G.startX);
    const exitMs = (exitPx / (cfg.exitSpeed || 165)) * 1000;
    // Finishing gaps scale with the race length so slower runners visibly trail:
    // 1st -> 2nd is ~0.6–1.0% of the race, down to the last runner ~12.5–12.8% later.
    const gapBases = [0, 0.006, 0.022, 0.048, 0.082, 0.125];
    const finishTimes = {};
    finishers.forEach((h, place) => {
      const base = gapBases[Math.min(place, gapBases.length - 1)] * duration;
      const jitter = place === 0 ? 0 : Math.random() * duration * (place === 1 ? 0.004 : 0.003);
      finishTimes[h.id] = duration + base + jitter;
    });
    const plan = derbyRacePlan_(finishTimes, finishers.map(h => h.id), duration, exitMs);
    const photoFinish = plan.photoFinish;
    const cutT = plan.cutT;
    const endT = plan.endT;
    const horseIdx = derbySpeciesIdx_(cfg.horses, "horse");
    const dogIdx = derbySpeciesIdx_(cfg.horses, "dog");
    const catIdx = derbySpeciesIdx_(cfg.horses, "cat");
    const rabbitIdx = derbySpeciesIdx_(cfg.horses, "rabbit");
    const explodedHorse = scenario.type === "explosion" ? cfg.horses[scenario.explodedNum - 1] : null;
    const buckHorse = scenario.buck && horseIdx >= 0 ? cfg.horses[horseIdx] : null;
    const rabbitHorse = rabbitIdx >= 0 && (scenario.superJump || scenario.rabbitStop) ? cfg.horses[rabbitIdx] : null;
    const mouseCat = scenario.mouse && catIdx >= 0 ? cfg.horses[catIdx] : null;
    const fetchDog = scenario.fetch && dogIdx >= 0 ? cfg.horses[dogIdx] : null;
    // Short on-track callout so an accident is never missed during the hazard window.
    let eventText = "";
    if (scenario.type === "jet") {
      const h = cfg.horses[derbySpeciesIdx_(cfg.horses, "tortoise")];
      if (h) eventText = "🚀 " + h.name + " hit the jet pack!";
    } else if (scenario.type === "legs") {
      const h = cfg.horses[derbySpeciesIdx_(cfg.horses, "snake")];
      if (h) eventText = "🦵 " + h.name + " sprouted legs!";
    } else if (scenario.type === "chase") {
      const r = cfg.horses[derbySpeciesIdx_(cfg.horses, "rabbit")];
      const d = cfg.horses[derbySpeciesIdx_(cfg.horses, "dog")];
      if (r && d) eventText = "🐇 " + r.name + " bolted — " + d.name + " gave chase!";
    } else if (scenario.superJump && rabbitHorse) {
      eventText = "🦘 " + rabbitHorse.name + " used Super Jump!";
    } else if (scenario.rabbitStop && rabbitHorse) {
      eventText = "🛑 " + rabbitHorse.name + " stopped dead near the line!";
    } else if (scenario.mouse && mouseCat) {
      eventText = "🐭 " + mouseCat.name + " spotted a mouse and chased it!";
    } else if (scenario.fetch && fetchDog) {
      eventText = "🎾 " + fetchDog.name + " spotted a ball and chased it!";
    } else if (explodedHorse) {
      eventText = "💥 " + explodedHorse.name + " was thrown out!";
    } else if (buckHorse) {
      eventText = "🤠 " + buckHorse.name + " threw its rider!";
    } else if (scenario.fight && dogIdx >= 0 && catIdx >= 0) {
      eventText = "💢 " + cfg.horses[dogIdx].name + " & " + cfg.horses[catIdx].name + " stopped to fight!";
    }
    const ph = cfg.phases;
    const lead = ph.telegraphMs || 600;
    const minAt = duration * ph.quietUntil + lead;
    const maxAt = Math.max(minAt, duration * ph.hazardUntil - 600);
    // The rabbit's sudden stop is a late-race heartbreak: it happens after the hazard window,
    // just short of the line, so the rest of the pack visibly sweeps past it.
    let accidentAt = scenario.type === "clean" ? 0 : minAt + Math.random() * (maxAt - minAt);
    if (scenario.rabbitStop) accidentAt = duration * (0.86 + Math.random() * 0.05);
    const runners = cfg.horses.map(h => {
      const el = track ? track.querySelector('.derby-runner[data-runner="' + h.id + '"]') : null;
      const art = el ? el.querySelector(".derby-animal") : null;
      const idx = cfg.horses.indexOf(h);
      const isExp = h === explodedHorse;
      const isBuck = h === buckHorse;
      const isFight = !!scenario.fight && (h.species === "dog" || h.species === "cat");
      const isRabbitStop = h === rabbitHorse && !!scenario.rabbitStop;
      const isMouse = h === mouseCat;
      const isFetch = h === fetchDog;
      const isDNF = isExp || isBuck || isFight || isRabbitStop || isMouse || isFetch;
      const isTortoise = h.species === "tortoise";
      const isSnake = h.species === "snake";
      const isDog = h.species === "dog";
      const isRabbit = h.species === "rabbit";
      const jet = scenario.jet && isTortoise && !isDNF;
      const legs = scenario.legs && isSnake && !isDNF;
      const chaseDog = scenario.chase && isDog && !isDNF;
      const chaseRabbit = scenario.chase && isRabbit && !isDNF;
      const superJump = scenario.superJump && isRabbit && !isDNF;
      const involved = isExp || isBuck || isFight || isRabbitStop || isMouse || isFetch || superJump || jet || legs || chaseDog || chaseRabbit;
      if (el) el.classList.remove("jet-on", "legs-on", "chase-on", "fighting", "buck-on", "telegraph", "airborne", "picked", "winner", "superjump-on", "freeze-on", "mouse-on", "fetch-on");
      if (el && (h.id === pickPair.a.id || h.id === pickPair.b.id)) el.classList.add("picked");
      if (art) art.style.transform = "";
      return {
        horse: h, laneIdx: idx, laneShift: DERBY_LANE_SHIFT[idx] || 0, el: el, art: art,
        finish: isDNF ? 0 : finishTimes[h.id],
        exploded: isExp,
        eventAt: involved ? accidentAt : 0,
        time: isExp ? duration * (0.85 + Math.random() * 0.15)
          : isRabbitStop ? duration * 0.97
          : isMouse ? duration * 1.06
          : isFetch ? duration * 1.01
          : (isBuck || isFight ? duration : 0),
        fight: isFight,
        buck: isBuck,
        rabbitStop: isRabbitStop,
        mouse: isMouse,
        fetch: isFetch,
        superJump: superJump,
        flyVx: -30 - Math.random() * 40,
        flyVy: -(170 + Math.random() * 60),
        flySpin: (Math.random() < 0.5 ? -1 : 1) * (420 + Math.random() * 280),
        warp: superJump ? 2.0 : (jet ? 2.2 : (legs ? 1.8 : 0)),
        jet: jet, legs: legs, chase: chaseDog || chaseRabbit, chaseDog: chaseDog, chaseRabbit: chaseRabbit,
        phase: Math.random() * Math.PI * 2,
        freq: 3.2 + Math.random() * 2.6,
        boostX: 20 + Math.random() * 80,
        boostY: 40 + Math.random() * 70,
        spin: (Math.random() < 0.5 ? -1 : 1) * (420 + Math.random() * 320),
        bx: null, lastX: null
      };
    });
    derbyRace = {
      runners: runners, maxFinish: plan.maxFinish, cutT: cutT, endT: endT, scenario: scenario,
      explodedHorse: explodedHorse, fightMeetX: null, fightCamP0: 0, rider: null, photoFinish: photoFinish,
      slowStart: plan.slowStart, slowEnd: plan.slowEnd, slowRate: plan.slowRate,
      winnerId: finishers[0].id, winnerFinish: finishTimes[finishers[0].id],
      eventText: eventText, eventAt: accidentAt,
      bet: { key: pickPair.key, stake: stake, payout: lockedPayout, aName: pickPair.a.name, bName: pickPair.b.name },
      pickIds: [pickPair.a.id, pickPair.b.id]
    };
    if (track) {
      track.querySelectorAll(".derby-runner").forEach(el => {
        el.style.opacity = "";
        el.style.visibility = "";
      });
      track.classList.remove("racing", "sprint", "slowmo");
      void track.offsetWidth;
      track.classList.add("racing");
    }
    const evStart = $("derbyEvent");
    if (evStart) evStart.hidden = true;
    derbyClearTrackConfetti_();
    derbyRenderOrder_();
    derbyRenderFrame_(0, G);
    derbyRenderProgress_(0);
    derbyUpdateUI_();
    derbyScrollLiveIntoView_();

    const finish = () => {
      derbyStopAfter_();
      derbyRacing = false;
      const res = derbySettle_(derbyState, pickPair.key, stake, finishers.map(h => h.id), cfg, raceForm);
      derbyState.pendingStake = 0;
      const wk = derbyWeekKey_(Date.now());
      if (derbyState.weekKey !== wk) { derbyState.weekKey = wk; derbyState.weekNet = 0; }
      derbyState.weekNet = (derbyState.weekNet || 0) + res.net;
      // First completed race is the cue to fold the how-it-works panel to its compact bar.
      if (derbyState.races === 1) derbyState.howOpen = false;
      derbySave_();
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        try { navigator.vibrate(res.won ? [40, 30, 80] : [55]); } catch (e) {}
      }
      const first = finishers[0], second = finishers[1];
      const firstNum = derbyHorseNum_(cfg.horses, first);
      const secondNum = derbyHorseNum_(cfg.horses, second);
      const pairLabel = first.name + " " + (first.icon || "") + " & " + second.name + " " + (second.icon || "");
      const dnfList = [];
      if (explodedHorse) dnfList.push({ num: derbyHorseNum_(cfg.horses, explodedHorse), reason: "explosion" });
      if (buckHorse) dnfList.push({ num: derbyHorseNum_(cfg.horses, buckHorse), reason: "buck" });
      if (scenario.fight) {
        [dogIdx, catIdx].forEach(i => { if (i >= 0) dnfList.push({ num: i + 1, reason: "fight" }); });
      }
      if (rabbitHorse && scenario.rabbitStop) dnfList.push({ num: derbyHorseNum_(cfg.horses, rabbitHorse), reason: "rabbitStop" });
      if (mouseCat) dnfList.push({ num: derbyHorseNum_(cfg.horses, mouseCat), reason: "mouse" });
      if (fetchDog) dnfList.push({ num: derbyHorseNum_(cfg.horses, fetchDog), reason: "fetch" });
      dnfList.sort((a, b) => a.num - b.num);
      let prefix = "";
      if (explodedHorse) {
        prefix = "💥 " + explodedHorse.name + " " + (explodedHorse.icon || "") + " was thrown out! ";
      } else if (buckHorse) {
        prefix = "🤠 " + buckHorse.name + " " + (buckHorse.icon || "") + " threw its rider! ";
      } else if (scenario.fight && dogIdx >= 0 && catIdx >= 0) {
        const dh = cfg.horses[dogIdx], ch = cfg.horses[catIdx];
        prefix = "💢 " + dh.name + " " + (dh.icon || "") + " & " + ch.name + " " + (ch.icon || "") + " stopped to fight! ";
      } else if (scenario.rabbitStop && rabbitHorse) {
        prefix = "🛑 " + rabbitHorse.name + " " + (rabbitHorse.icon || "") + " stopped dead near the line! ";
      } else if (scenario.mouse && mouseCat) {
        prefix = "🐭 " + mouseCat.name + " " + (mouseCat.icon || "") + " chased a mouse! ";
      } else if (scenario.fetch && fetchDog) {
        prefix = "🎾 " + fetchDog.name + " " + (fetchDog.icon || "") + " chased the ball! ";
      }
      derbyResult = {
        won: res.won,
        top2: res.top2,
        order: finishers.map(h => derbyHorseNum_(cfg.horses, h)),
        orderTimes: finishers.map(h => finishTimes[h.id]),
        dnf: dnfList,
        photo: photoFinish,
        first: first, second: second, stake: stake, payout: res.payout, net: res.net,
        celebrated: false,
        message: prefix +
          (res.won
            ? "🏆 Actual " + firstNum + " → " + secondNum + " (" + pairLabel + "). Pick " + pickPair.key + " matched — profit +" + res.net + " 🐾"
            : "🏁 Actual " + firstNum + " → " + secondNum + " (" + pairLabel + "). Pick " + pickPair.key + " missed — lost " + stake + " 🐾.")
      };
      derbyRenderOrder_();
      if (res.won) derbyPopWallet_();
      const view = $("view-derby");
      const visible = !view || !view.hidden;
      const fast = typeof reducedMotion === "function" && reducedMotion();
      if (visible && !fast) derbyTrackConfetti_(); else derbyClearTrackConfetti_();
      derbyRenderFrame_(fast ? endT : cutT, G);
      if (track && fast) track.classList.remove("racing", "slowmo");
      derbyUpdateUI_();
      if (res.won) {
        if (visible) derbyScheduleWin_(derbyResult, fast ? 0 : 650);
      }
      // The result is already on screen; let the remaining runners finish and leave behind it.
      if (visible && !fast) derbyPlayOutAfter_(cutT, G);
      else if (track) track.classList.remove("racing");
    };

    if (typeof reducedMotion === "function" && reducedMotion()) { finish(); return; }
    // Photo finishes get a slow-motion approach and crossing, then a short beat before the cut.
    const slowRate = plan.slowRate;
    const slowStart = plan.slowStart;
    const slowEnd = plan.slowEnd;
    const slowedWall = photoFinish ? (slowEnd - slowStart) / slowRate : 0;
    const raceTime = elapsed => {
      if (!photoFinish || elapsed <= slowStart) return Math.min(elapsed, cutT);
      if (elapsed <= slowStart + slowedWall) return Math.min(cutT, slowStart + (elapsed - slowStart) * slowRate);
      return Math.min(cutT, slowEnd + (elapsed - slowStart - slowedWall));
    };
    const start = performance.now();
    const frame = nowTs => {
      const t = raceTime(nowTs - start);
      derbyRenderFrame_(t, G);
      if (t < cutT) requestAnimationFrame(frame);
      else finish();
    };
    requestAnimationFrame(frame);
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      DERBY_CONFIG, DERBY_EVENTS, DERBY_ACCIDENT_TYPES, derbyPhaseAt_, derbyInkFor_, derbyRelLum_,
      derbyPairProb_, derbyPairOdds_, derbyPairPayout_, derbyPairKey_, derbyPairByKey_,
      derbyDisplayOdds_, derbyOddsText_, derbyOddsTier_, derbyExitTravelMs_,
      derbyRollForm_, derbyFormBaseWeights_, derbyBuildScenario_, derbyScenarios_, derbyScenario_, derbyTop2Prob_,
      derbyFinishOrder_, derbyApplyGrant_, derbySettle_, derbyWeekKey_, derbyRacePlan_, derbyProgressState_
    };
  }
