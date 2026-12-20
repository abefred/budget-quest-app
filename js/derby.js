"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// derby.js — local-only "Paw Derby" mini-game page: pick a pair of horses on the arcade odds
// board, stake Paw Coins, watch a short side-scrolling race. Paw Coins are free on a timer and
// never touch XP, streaks or the Sheet.
  const DERBY_CONFIG = {
    welcomeCoins: 500,
    grantCoins: 100,
    grantIntervalMs: 10 * 60 * 1000,
    maxCoins: 2000,
    stakes: [10, 25, 50, 100],
    rtp: 0.94, // expected return: 94% of staked coins paid back over time
    raceDurationMs: 30000,
    historySize: 5,
    horses: [
      { id: "mochi", name: "Mochi", weight: 32, color: "#22d3ee" },
      { id: "pepper", name: "Pepper", weight: 24, color: "#ff4fd8" },
      { id: "biscuit", name: "Biscuit", weight: 19, color: "#fbbf24" },
      { id: "noodle", name: "Noodle", weight: 15, color: "#a78bfa" },
      { id: "midnight", name: "Midnight", weight: 10, color: "#34d399" }
    ]
  };
  const DERBY_KEY = "bq.derby";

  // ======================= pure helpers (also used by tests) =======================
  function derbyTotalWeight_(horses) {
    return horses.reduce((s, h) => s + h.weight, 0);
  }
  // Probability that horses a and b finish 1st & 2nd in either order (weighted without replacement).
  function derbyPairProb_(horses, a, b) {
    const total = derbyTotalWeight_(horses);
    return (a.weight / total) * (b.weight / (total - a.weight)) +
           (b.weight / total) * (a.weight / (total - b.weight));
  }
  function derbyPairOdds_(horses, a, b, rtp) {
    const r = typeof rtp === "number" ? rtp : DERBY_CONFIG.rtp;
    return r / derbyPairProb_(horses, a, b);
  }
  function derbyPairPayout_(stake, horses, a, b, rtp) {
    return Math.max(0, Math.round(stake * derbyPairOdds_(horses, a, b, rtp)));
  }
  function derbyHorseNum_(horses, horse) {
    return horses.indexOf(horse) + 1;
  }
  // Unordered pair key by horse numbers, lower number first ("1-3").
  function derbyPairKey_(horses, a, b) {
    const na = derbyHorseNum_(horses, a), nb = derbyHorseNum_(horses, b);
    return na < nb ? na + "-" + nb : nb + "-" + na;
  }
  // Resolve a pair key ("3-1" or "1-3") back to its two horses.
  function derbyPairByKey_(horses, key) {
    const m = /^(\d+)-(\d+)$/.exec(String(key || ""));
    if (!m) return null;
    let na = Number(m[1]), nb = Number(m[2]);
    if (na > nb) { const t = na; na = nb; nb = t; }
    if (na < 1 || nb > horses.length || na === nb) return null;
    return { a: horses[na - 1], b: horses[nb - 1], key: na + "-" + nb };
  }
  // Full finishing order by weighted sampling without replacement (first pick = winner).
  function derbyFinishOrder_(horses, rand) {
    const pool = horses.slice();
    const order = [];
    while (pool.length) {
      const total = pool.reduce((s, h) => s + h.weight, 0);
      let roll = (typeof rand === "function" ? rand() : Math.random()) * total;
      let idx = pool.length - 1;
      for (let k = 0; k < pool.length; k++) {
        roll -= pool[k].weight;
        if (roll < 0) { idx = k; break; }
      }
      order.push(pool.splice(idx, 1)[0]);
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
  // Settles one race in place. pickKey is the unordered pair the player chose; orderIds is the
  // finishing order (first id = winner, second = runner-up). Payout includes the returned stake.
  function derbySettle_(state, pickKey, stake, orderIds, cfg) {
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
      if (p) payout = derbyPairPayout_(stake, horses, p.a, p.b, c.rtp);
    }
    const net = payout - stake;
    state.coins = Math.max(0, state.coins + net);
    state.races = (state.races || 0) + 1;
    if (won) state.wins = (state.wins || 0) + 1;
    const hist = Array.isArray(state.history) ? state.history.slice() : [];
    hist.unshift(top2);
    state.history = hist.slice(0, c.historySize || 5);
    return { won: won, payout: payout, net: net, top2: top2, order: ids.slice() };
  }

  // ======================= state =======================
  let derbyState = null;
  let derbyPick = "";
  let derbyStake = DERBY_CONFIG.stakes[0];
  let derbyRacing = false;
  let derbyResult = null; // { won, top2, order: [numbers], message }
  let derbyRace = null;   // { runners: [{ horse, el, finish, phase, freq }], maxFinish }
  let derbyInited = false;
  let derbyTimer = 0;

  function derbyLoad_() {
    const raw = load(DERBY_KEY, null);
    const s = raw && typeof raw === "object" ? raw : {};
    let coins = Number(s.coins);
    if (!isFinite(coins) || coins < 0) coins = DERBY_CONFIG.welcomeCoins;
    let last = Number(s.lastGrantAt);
    if (!isFinite(last) || last <= 0) last = Date.now();
    const hist = Array.isArray(s.history)
      ? s.history.filter(k => typeof k === "string" && /^\d-\d$/.test(k)).slice(0, DERBY_CONFIG.historySize || 5)
      : [];
    return {
      coins: Math.floor(coins),
      lastGrantAt: last,
      races: Math.max(0, Math.floor(Number(s.races) || 0)),
      wins: Math.max(0, Math.floor(Number(s.wins) || 0)),
      history: hist
    };
  }
  function derbySave_() {
    save(DERBY_KEY, {
      coins: derbyState.coins, lastGrantAt: derbyState.lastGrantAt,
      races: derbyState.races, wins: derbyState.wins, history: derbyState.history
    });
  }

  // ======================= UI helpers =======================
  function derbyFormatMs_(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(total / 60) + ":" + String(total % 60).padStart(2, "0");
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
    if (derbyState.coins >= cfg.maxCoins) return "Wallet full · free coins paused";
    const left = derbyState.lastGrantAt + cfg.grantIntervalMs - Date.now();
    return "Next free +" + cfg.grantCoins + " in " + derbyFormatMs_(left);
  }
  function derbyRecordText_() {
    if (!derbyState || !derbyState.races) return "No races yet";
    return derbyState.races + " race" + (derbyState.races === 1 ? "" : "s") + " · " +
      derbyState.wins + " win" + (derbyState.wins === 1 ? "" : "s");
  }
  function derbyHistoryText_() {
    const h = derbyState && derbyState.history ? derbyState.history : [];
    return "Last 5: " + (h.length ? h.join(" · ") : "—");
  }
  function derbyHorseSvg_() {
    return '<svg class="derby-horse-svg" viewBox="0 0 40 24" aria-hidden="true">' +
      '<g class="derby-tail"><path d="M8 10 C4 8 2 11 1 17 C4 15 7 14 10 13 Z"/></g>' +
      '<g class="derby-legs derby-legs-back"><path d="M12 14 L8 22"/><path d="M16 15 L17 23"/></g>' +
      '<g class="derby-legs derby-legs-front"><path d="M22 14 L27 22"/><path d="M25 13 L32 20"/></g>' +
      '<ellipse class="derby-body" cx="16" cy="12" rx="9" ry="5"/>' +
      '<path class="derby-neck" d="M21 11 L26 6 L30 4 L34 6 L33 8.5 L29 8 L25 15 Z"/>' +
      '<path class="derby-ear" d="M27.5 5 L28 1.6 L30.2 4.6 Z"/>' +
      '<circle class="derby-eye" cx="31.2" cy="6.2" r="0.75"/>' +
      '<circle class="derby-jockey-head" cx="21.6" cy="4" r="2.1"/>' +
      '<path class="derby-jockey-cap" d="M19.4 3.4 C19.8 1.4 23.2 1.2 24 3.2 Z"/>' +
      '<path class="derby-jockey" d="M18.4 9 C19 6.4 22.8 6 24.2 8.4 L23 10.6 L18.6 10.4 Z"/>' +
      '</svg>';
  }

  function derbyBuildBoard_() {
    const board = $("derbyBoard");
    if (!board) return;
    const horses = DERBY_CONFIG.horses;
    const n = horses.length;
    const hdr = num => {
      const h = horses[num - 1];
      return `<span class="derby-hdr" data-hdr="${num}" style="--c:${esc(h.color)}">${num}</span>`;
    };
    let html = '<span class="derby-corner" aria-hidden="true"></span>';
    for (let j = n; j >= 2; j--) html += hdr(j);
    for (let i = 1; i <= n - 1; i++) {
      html += hdr(i);
      for (let j = n; j >= 2; j--) {
        if (j > i) {
          const a = horses[i - 1], b = horses[j - 1];
          const key = i + "-" + j;
          const odds = derbyPairOdds_(horses, a, b).toFixed(1);
          html += `<button type="button" class="derby-cell" data-pick="${key}" style="--c:${esc(a.color)}" aria-pressed="false"` +
            ` aria-label="${esc(a.name)} and ${esc(b.name)}, returns ${odds} times"` +
            ` title="${esc(a.name)} + ${esc(b.name)} — returns ${odds}×">${odds}×</button>`;
        } else {
          html += '<span class="derby-blank" aria-hidden="true"></span>';
        }
      }
    }
    board.innerHTML = html;
  }

  // ======================= scene =======================
  function derbyGeometry_() {
    const track = $("derbyTrack");
    const W = track && track.clientWidth ? track.clientWidth : 320;
    return { W: W, startX: Math.max(40, Math.round(W * 0.56)), D: Math.max(460, Math.round(W * 2.4)) };
  }
  function derbySetScroll_(camP, G) {
    const scroll = camP * G.D * 3;
    const set = (id, f) => {
      const el = $(id);
      if (el) el.style.backgroundPositionX = (-(scroll * f)).toFixed(1) + "px";
    };
    set("derbyFar", 0.35);
    set("derbyDirt", 0.9);
    set("derbyRailTop", 1.0);
    set("derbyRailBot", 1.05);
    set("derbyNear", 1.5);
  }
  function derbyPlacePostGate_(camP, G) {
    const post = $("derbyPost");
    if (post) post.style.transform = "translateX(" + (G.startX + 26.5 + (1 - camP) * G.D).toFixed(1) + "px)";
    const gate = $("derbyGate");
    if (gate) gate.style.transform = "translateX(" + (G.startX + 42 - camP * G.D * 6).toFixed(1) + "px)";
  }
  function derbyRenderFrame_(t, G) {
    if (!derbyRace) return;
    G = G || derbyGeometry_();
    const duration = DERBY_CONFIG.raceDurationMs;
    const camP = Math.max(0, Math.min(1, t / duration));
    derbyPlacePostGate_(camP, G);
    derbySetScroll_(camP, G);
    derbyRace.runners.forEach(r => {
      const rawU = Math.max(0, Math.min(1, t / r.finish));
      const gapPx = (r.finish - duration) * 0.09;
      const u = rawU * (1 - gapPx / G.D);
      const wob = 15 * Math.sin(rawU * Math.PI * 2 * r.freq + r.phase) * Math.sin(rawU * Math.PI);
      const x = G.startX + (u - camP) * G.D + wob;
      if (r.el) r.el.style.transform = "translateX(" + x.toFixed(1) + "px)";
    });
  }
  function derbyResetScene_() {
    if (!derbyInited) return;
    const track = $("derbyTrack");
    if (track) track.classList.remove("racing");
    const G = derbyGeometry_();
    derbyPlacePostGate_(0, G);
    derbySetScroll_(0, G);
    if (track) track.querySelectorAll(".derby-runner").forEach(el => { el.style.transform = "translateX(" + G.startX + "px)"; });
    const ord = $("derbyOrder");
    if (ord) ord.innerHTML = "";
  }
  function derbyRenderOrder_() {
    const el = $("derbyOrder");
    if (!el) return;
    if (!derbyResult || !derbyResult.order) { el.innerHTML = ""; return; }
    el.innerHTML = derbyResult.order.map((n, i) => {
      const h = DERBY_CONFIG.horses[n - 1];
      return `<span class="derby-ord${i === 0 ? " first" : ""}" style="--c:${esc(h.color)}">${n}</span>`;
    }).join("");
  }

  // ======================= init & update =======================
  function initDerby_() {
    if (derbyInited) return;
    const track = $("derbyTrack"), board = $("derbyBoard");
    if (!track || !board) return;
    derbyInited = true;
    const cfg = DERBY_CONFIG;
    const gateStalls = cfg.horses.map((h, i) =>
      `<span class="derby-stall" style="top:${39 + i * 18}px;left:${i * 4}px"></span>`
    ).join("");
    const runners = cfg.horses.map((h, i) =>
      `<span class="derby-runner" data-runner="${esc(h.id)}" style="--c:${esc(h.color)};--d:${(i * -0.06).toFixed(2)}s;top:${39 + i * 18}px;z-index:${10 + i}">${derbyHorseSvg_()}<span class="derby-num">${i + 1}</span></span>`
    ).join("");
    track.innerHTML = `
      <div class="derby-layer derby-far" id="derbyFar"></div>
      <div class="derby-layer derby-dirt" id="derbyDirt"></div>
      <div class="derby-layer derby-rail derby-rail-top" id="derbyRailTop"></div>
      <div class="derby-layer derby-rail derby-rail-bot" id="derbyRailBot"></div>
      <div class="derby-layer derby-near" id="derbyNear"></div>
      <div class="derby-gate" id="derbyGate">${gateStalls}</div>
      <div class="derby-post" id="derbyPost"></div>
      ${runners}
      <div class="derby-order" id="derbyOrder"></div>`;
    derbyBuildBoard_();
    $("derbyStakes").innerHTML = cfg.stakes.map(s =>
      `<button type="button" class="chip derby-stake" data-stake="${s}">${s}</button>`
    ).join("");
    derbyState = derbyLoad_();
    const added = derbyApplyGrant_(derbyState, Date.now());
    if (added > 0) derbySave_();

    const card = $("derbyCard");
    if (card) card.addEventListener("click", e => {
      if (derbyRacing) return;
      const t = e.target;
      const pickBtn = t && t.closest ? t.closest("[data-pick]") : null;
      if (pickBtn) {
        derbyPick = derbyPick === pickBtn.dataset.pick ? "" : pickBtn.dataset.pick;
        derbyClearResult_();
        derbyUpdateUI_();
        return;
      }
      const stakeBtn = t && t.closest ? t.closest("[data-stake]") : null;
      if (stakeBtn && !stakeBtn.disabled) {
        derbyStake = Number(stakeBtn.dataset.stake) || cfg.stakes[0];
        derbyClearResult_();
        derbyUpdateUI_();
        return;
      }
      if (t && t.closest && t.closest("#derbyRaceBtn")) derbyStartRace_();
    });
    const playBtn = $("derbyPlayBtn");
    if (playBtn) playBtn.addEventListener("click", () => { if (typeof navTab_ === "function") navTab_("derby"); });
    const backBtn = $("derbyBackBtn");
    if (backBtn) backBtn.addEventListener("click", () => { if (typeof navBack_ === "function") navBack_("game"); });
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

  // Called when the Paw Derby page becomes visible.
  function derbyEnter_() {
    if (!derbyInited) initDerby_();
    if (!derbyInited) return;
    derbyTick_();
    if (derbyRacing) return;
    if (derbyResult && derbyRace) {
      const track = $("derbyTrack");
      if (track) track.classList.remove("racing");
      derbyRenderFrame_(derbyRace.maxFinish + 120, derbyGeometry_());
      derbyRenderOrder_();
    } else {
      derbyResetScene_();
    }
  }

  function derbyResize_() {
    if (!derbyInited || derbyRacing) return;
    const view = $("view-derby");
    if (!view || view.hidden) return;
    if (derbyResult && derbyRace) {
      derbyRenderFrame_(derbyRace.maxFinish + 120, derbyGeometry_());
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
    derbyWalletNodes_().forEach(el => { el.textContent = "🐾 " + derbyState.coins.toLocaleString("en-MY"); });
    const refill = derbyRefillText_();
    ["derbyRefill", "derbyRefillPage"].forEach(id => { const el = $(id); if (el) el.textContent = refill; });
    const rec = derbyRecordText_();
    ["derbyRecord", "derbyRecordPage"].forEach(id => { const el = $(id); if (el) el.textContent = rec; });
    const histEl = $("derbyHistory");
    if (histEl) histEl.textContent = derbyHistoryText_();

    // If the balance dropped below the selected stake, pick the highest affordable stake.
    const affordable = cfg.stakes.filter(s => s <= derbyState.coins);
    if (!affordable.length) derbyStake = 0;
    else if (affordable.indexOf(derbyStake) === -1) derbyStake = affordable[affordable.length - 1];

    const pickPair = derbyPairByKey_(cfg.horses, derbyPick);
    const pickNums = pickPair ? pickPair.key.split("-") : [];
    const board = $("derbyBoard");
    if (board) {
      board.querySelectorAll("[data-pick]").forEach(b => {
        const on = b.dataset.pick === derbyPick;
        b.classList.toggle("on", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
        b.disabled = derbyRacing;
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
      b.disabled = derbyRacing || s > derbyState.coins;
    });

    const btn = $("derbyRaceBtn");
    if (btn) {
      const canRace = !derbyRacing && !!pickPair && derbyStake > 0 && derbyStake <= derbyState.coins;
      btn.disabled = !canRace;
      btn.textContent = derbyRacing ? "🏇 Racing…" : (derbyResult ? "🏁 Race again" : "🏁 Start race");
    }

    const msg = $("derbyMsg");
    if (msg) {
      msg.className = "derby-msg";
      if (derbyRacing) {
        msg.textContent = "And they're off! 🏇💨";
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
        msg.textContent = "Bet " + derbyStake + " 🐾 on " + pickPair.a.name + " & " + pickPair.b.name + " — returns " + derbyPairPayout_(derbyStake, cfg.horses, pickPair.a, pickPair.b, cfg.rtp) + " 🐾";
      }
    }
  }

  // ======================= race =======================
  function derbyStartRace_() {
    if (derbyRacing || !derbyState) return;
    const cfg = DERBY_CONFIG;
    const added = derbyApplyGrant_(derbyState, Date.now());
    if (added > 0) derbySave_();
    const pickPair = derbyPairByKey_(cfg.horses, derbyPick);
    const stake = derbyStake;
    if (!pickPair) { derbyUpdateUI_(); return; }
    if (!stake || stake > derbyState.coins) { derbyUpdateUI_(); return; }

    derbyResult = null;
    derbyRacing = true;
    const order = derbyFinishOrder_(cfg.horses, Math.random);
    const duration = cfg.raceDurationMs;
    const track = $("derbyTrack");
    const G = derbyGeometry_();
    const runners = order.map((h, place) => {
      const delta = place === 0 ? 0 : 140 + (place - 1) * 110 + Math.random() * 90;
      const el = track ? track.querySelector('.derby-runner[data-runner="' + h.id + '"]') : null;
      return { horse: h, el: el, finish: duration + delta, phase: Math.random() * Math.PI * 2, freq: 3.2 + Math.random() * 2.6 };
    });
    const maxFinish = runners.reduce((m, r) => Math.max(m, r.finish), duration);
    derbyRace = { runners: runners, maxFinish: maxFinish };
    if (track) {
      track.classList.remove("racing");
      void track.offsetWidth;
      track.classList.add("racing");
    }
    derbyRenderOrder_();
    derbyRenderFrame_(0, G);
    derbyUpdateUI_();

    const finish = () => {
      derbyRacing = false;
      if (track) track.classList.remove("racing");
      derbyRenderFrame_(maxFinish + 120, derbyGeometry_());
      const res = derbySettle_(derbyState, pickPair.key, stake, order.map(h => h.id), cfg);
      derbySave_();
      const first = order[0], second = order[1];
      derbyResult = {
        won: res.won,
        top2: res.top2,
        order: order.map(h => derbyHorseNum_(cfg.horses, h)),
        message: res.won
          ? "🏆 " + first.name + " & " + second.name + " finished 1st & 2nd — you collected +" + res.net + " 🐾"
          : "🏁 " + first.name + " & " + second.name + " took 1st & 2nd (" + res.top2 + "). " + pickPair.key + " missed — lost " + stake + " 🐾."
      };
      derbyRenderOrder_();
      if (res.won) derbyPopWallet_();
      derbyUpdateUI_();
    };

    if (typeof reducedMotion === "function" && reducedMotion()) { finish(); return; }
    const start = performance.now();
    const frame = nowTs => {
      const t = Math.min(maxFinish + 120, nowTs - start);
      derbyRenderFrame_(t, G);
      if (nowTs - start < maxFinish + 120) requestAnimationFrame(frame);
      else finish();
    };
    requestAnimationFrame(frame);
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      DERBY_CONFIG, derbyPairProb_, derbyPairOdds_, derbyPairPayout_, derbyPairKey_, derbyPairByKey_,
      derbyFinishOrder_, derbyApplyGrant_, derbySettle_
    };
  }
