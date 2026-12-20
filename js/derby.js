"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// derby.js — local-only "Paw Derby" mini-game on Progress: pick a horse, stake Paw Coins,
// watch a short race. Paw Coins are free on a timer and never touch XP, streaks or the Sheet.
  const DERBY_CONFIG = {
    welcomeCoins: 500,
    grantCoins: 100,
    grantIntervalMs: 10 * 60 * 1000,
    maxCoins: 2000,
    stakes: [10, 25, 50, 100],
    rtp: 0.94, // expected return: 94% of staked coins paid back over time
    raceDurationMs: 4500,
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
  function derbyOdds_(horse) {
    return (DERBY_CONFIG.rtp * 100) / horse.weight;
  }
  function derbyPayout_(stake, horse) {
    return Math.max(0, Math.round(stake * derbyOdds_(horse)));
  }
  function derbyWeightedPick_(horses, rand) {
    const total = horses.reduce((s, h) => s + h.weight, 0);
    let roll = (typeof rand === "function" ? rand() : Math.random()) * total;
    for (const h of horses) {
      roll -= h.weight;
      if (roll < 0) return h;
    }
    return horses[horses.length - 1];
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
  // Settles one race in place; payout includes the returned stake, net is profit/loss.
  function derbySettle_(state, pickId, stake, winnerId, cfg) {
    const c = cfg || DERBY_CONFIG;
    const winner = c.horses.find(h => h.id === winnerId) || c.horses[0];
    const won = pickId === winnerId;
    const payout = won ? derbyPayout_(stake, winner) : 0;
    const net = payout - stake;
    state.coins = Math.max(0, state.coins + net);
    state.races = (state.races || 0) + 1;
    if (won) state.wins = (state.wins || 0) + 1;
    return { won: won, payout: payout, net: net };
  }

  // ======================= state =======================
  let derbyState = null;
  let derbyPick = "";
  let derbyStake = DERBY_CONFIG.stakes[0];
  let derbyRacing = false;
  let derbyResult = null;
  let derbyInited = false;
  let derbyTimer = 0;

  function derbyLoad_() {
    const raw = load(DERBY_KEY, null);
    const s = raw && typeof raw === "object" ? raw : {};
    let coins = Number(s.coins);
    if (!isFinite(coins) || coins < 0) coins = DERBY_CONFIG.welcomeCoins;
    let last = Number(s.lastGrantAt);
    if (!isFinite(last) || last <= 0) last = Date.now();
    return {
      coins: Math.floor(coins),
      lastGrantAt: last,
      races: Math.max(0, Math.floor(Number(s.races) || 0)),
      wins: Math.max(0, Math.floor(Number(s.wins) || 0))
    };
  }
  function derbySave_() {
    save(DERBY_KEY, {
      coins: derbyState.coins, lastGrantAt: derbyState.lastGrantAt,
      races: derbyState.races, wins: derbyState.wins
    });
  }

  // ======================= UI =======================
  function derbyHorse_(id) {
    return DERBY_CONFIG.horses.find(h => h.id === id) || null;
  }
  function derbyOrdinal_(n) {
    const s = n % 100;
    if (s >= 11 && s <= 13) return n + "th";
    return n + (["th", "st", "nd", "rd"][n % 10] || "th");
  }
  function derbyFormatMs_(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(total / 60) + ":" + String(total % 60).padStart(2, "0");
  }
  function derbyRunnerPos_(id, p) {
    const track = $("derbyTrack");
    const runner = track && track.querySelector('.derby-runner[data-runner="' + id + '"]');
    if (!track || !runner) return;
    const max = Math.max(0, track.clientWidth - runner.offsetWidth - 20);
    runner.style.transform = "translate(" + (Math.max(0, Math.min(1, p)) * max) + "px, -50%)";
  }

  function initDerby_() {
    const card = $("derbyCard");
    if (!card || derbyInited) return;
    derbyInited = true;
    const cfg = DERBY_CONFIG;
    $("derbyTrack").innerHTML = cfg.horses.map((h, i) => `
      <div class="derby-lane">
        <span class="derby-runner" data-runner="${esc(h.id)}" style="--c:${esc(h.color)}"><span class="derby-num">${i + 1}</span><span class="derby-emoji" aria-hidden="true">🏇</span></span>
      </div>`).join("");
    $("derbyHorses").innerHTML = cfg.horses.map(h =>
      `<button type="button" class="derby-pick" data-pick="${esc(h.id)}" style="--c:${esc(h.color)}" aria-pressed="false" title="${esc(h.name)} — returns ${derbyOdds_(h).toFixed(2)}×">` +
      `<span class="derby-pick-ico" aria-hidden="true">🏇</span><span class="derby-pick-name">${esc(h.name)}</span><span class="derby-pick-odds">${derbyOdds_(h).toFixed(1)}×</span></button>`
    ).join("");
    $("derbyStakes").innerHTML = cfg.stakes.map(s =>
      `<button type="button" class="chip derby-stake" data-stake="${s}">${s}</button>`
    ).join("");
    derbyState = derbyLoad_();
    const added = derbyApplyGrant_(derbyState, Date.now());
    if (added > 0) derbySave_();

    card.addEventListener("click", e => {
      if (derbyRacing) return;
      const pickBtn = e.target.closest("[data-pick]");
      if (pickBtn) {
        derbyPick = pickBtn.dataset.pick;
        derbyResult = null;
        derbyUpdateUI_();
        return;
      }
      const stakeBtn = e.target.closest("[data-stake]");
      if (stakeBtn && !stakeBtn.disabled) {
        derbyStake = Number(stakeBtn.dataset.stake) || cfg.stakes[0];
        derbyResult = null;
        derbyUpdateUI_();
        return;
      }
      if (e.target.closest("#derbyRaceBtn")) derbyStartRace_();
    });

    derbyTimer = setInterval(derbyTick_, 1000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) derbyTick_(); });
    derbyTick_();
  }

  // Called by renderGame() whenever Progress renders; safe while a race is running.
  function renderDerby_() {
    if (!derbyInited) initDerby_();
    if (!derbyInited) return;
    derbyTick_();
  }

  function derbyTick_() {
    if (!derbyState) return;
    const now = Date.now();
    const added = derbyApplyGrant_(derbyState, now);
    if (added > 0) {
      derbySave_();
      fxClass_($("derbyWallet"), "derby-pop", 460);
    }
    derbyUpdateUI_();
  }

  function derbyUpdateRefill_() {
    const el = $("derbyRefill");
    if (!el || !derbyState) return;
    if (derbyState.coins >= DERBY_CONFIG.maxCoins) {
      el.textContent = "Wallet full · free coins paused";
      return;
    }
    const left = derbyState.lastGrantAt + DERBY_CONFIG.grantIntervalMs - Date.now();
    el.textContent = "Next free +" + DERBY_CONFIG.grantCoins + " in " + derbyFormatMs_(left);
  }

  function derbyUpdateUI_() {
    if (!derbyState) return;
    const cfg = DERBY_CONFIG;
    const wallet = $("derbyWallet");
    if (wallet) wallet.textContent = "🐾 " + derbyState.coins.toLocaleString("en-MY");
    derbyUpdateRefill_();
    const record = $("derbyRecord");
    if (record) record.textContent = derbyState.races ? derbyState.races + " race" + (derbyState.races === 1 ? "" : "s") + " · " + derbyState.wins + " win" + (derbyState.wins === 1 ? "" : "s") : "No races yet";

    // If the balance dropped below the selected stake, pick the highest affordable stake.
    const affordable = cfg.stakes.filter(s => s <= derbyState.coins);
    if (!affordable.length) derbyStake = 0;
    else if (affordable.indexOf(derbyStake) === -1) derbyStake = affordable[affordable.length - 1];

    $("derbyHorses").querySelectorAll("[data-pick]").forEach(b => {
      const on = b.dataset.pick === derbyPick;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.disabled = derbyRacing;
    });
    $("derbyStakes").querySelectorAll("[data-stake]").forEach(b => {
      const s = Number(b.dataset.stake);
      const on = s === derbyStake;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.disabled = derbyRacing || s > derbyState.coins;
    });

    const btn = $("derbyRaceBtn");
    const pick = derbyHorse_(derbyPick);
    const canRace = !derbyRacing && !!pick && derbyStake > 0 && derbyStake <= derbyState.coins;
    btn.disabled = !canRace;
    btn.textContent = derbyRacing ? "🏇 Racing…" : (derbyResult ? "🏁 Race again" : "🏁 Start race");

    const msg = $("derbyMsg");
    msg.className = "derby-msg";
    if (derbyRacing) {
      msg.textContent = "And they're off! 🏇💨";
    } else if (derbyResult) {
      msg.textContent = derbyResult.message;
      msg.classList.add(derbyResult.won ? "win" : "lose");
    } else if (!pick) {
      msg.textContent = derbyState.coins < cfg.stakes[0]
        ? "Out of Paw Coins — a free +" + cfg.grantCoins + " refill is on its way."
        : "Pick a runner, then start the race.";
    } else if (!derbyStake || derbyStake > derbyState.coins) {
      msg.textContent = "Not enough Paw Coins yet — free +" + cfg.grantCoins + " refill in " + derbyFormatMs_(derbyState.lastGrantAt + cfg.grantIntervalMs - Date.now()) + ".";
    } else {
      msg.textContent = "Bet " + derbyStake + " 🐾 on " + pick.name + " — returns " + derbyPayout_(derbyStake, pick) + " 🐾";
    }
  }

  function derbyStartRace_() {
    if (derbyRacing || !derbyState) return;
    const cfg = DERBY_CONFIG;
    derbyApplyGrant_(derbyState, Date.now());
    const pick = derbyHorse_(derbyPick);
    const stake = derbyStake;
    if (!pick) return;
    if (!stake || stake > derbyState.coins) { derbyUpdateUI_(); return; }
    derbyResult = null;
    derbyRacing = true;
    const winner = derbyWeightedPick_(cfg.horses, Math.random);
    // Winner crosses first; the rest finish over the next half second in random order.
    const others = cfg.horses.filter(h => h.id !== winner.id).sort(() => Math.random() - 0.5);
    const runners = cfg.horses.map(h => {
      const placeIdx = h.id === winner.id ? -1 : others.indexOf(h);
      return {
        horse: h,
        finish: h.id === winner.id ? cfg.raceDurationMs : cfg.raceDurationMs + 90 + placeIdx * 65 + Math.random() * 80,
        phase: Math.random() * Math.PI * 2,
        freq: 0.9 + Math.random() * 0.5
      };
    });
    const maxFinish = Math.max.apply(null, runners.map(r => r.finish));
    runners.forEach(r => derbyRunnerPos_(r.horse.id, 0));
    derbyUpdateUI_();

    const settle = () => {
      derbyRacing = false;
      const order = runners.slice().sort((a, b) => a.finish - b.finish);
      const place = order.findIndex(r => r.horse.id === pick.id) + 1;
      const res = derbySettle_(derbyState, pick.id, stake, winner.id, cfg);
      derbySave_();
      derbyResult = {
        won: res.won, message: res.won
          ? "🏆 " + winner.name + " wins! You collected +" + res.net + " 🐾"
          : "🏁 " + winner.name + " wins — " + pick.name + " placed " + derbyOrdinal_(place) + ". Lost " + stake + " 🐾.",
      };
      runners.forEach(r => derbyRunnerPos_(r.horse.id, 1));
      if (res.won || res.net > 0) fxClass_($("derbyWallet"), "derby-pop", 460);
      derbyUpdateUI_();
    };

    if (typeof reducedMotion === "function" && reducedMotion()) { settle(); return; }
    const start = performance.now();
    const frame = now => {
      const t = now - start;
      runners.forEach(r => {
        const u = Math.min(1, t / r.finish);
        const wobble = 0.035 * Math.sin(u * Math.PI * 2 * r.freq + r.phase) * Math.sin(u * Math.PI);
        derbyRunnerPos_(r.horse.id, Math.max(0, Math.min(1, u + wobble)));
      });
      if (t < maxFinish + 120) requestAnimationFrame(frame);
      else settle();
    };
    requestAnimationFrame(frame);
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { DERBY_CONFIG, derbyOdds_, derbyPayout_, derbyWeightedPick_, derbyApplyGrant_, derbySettle_ };
  }
