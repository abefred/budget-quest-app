"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// derby.js — local-only "Paw Derby" mini-game page: pick a pair of mixed-species runners on the
// arcade odds board, stake Paw Coins, then watch them go two laps around the oval. Paw Coins are
// free on a timer and never touch XP, streaks or the Sheet.
  const DERBY_CONFIG = {
    welcomeCoins: 500,
    grantCoins: 100,
    grantIntervalMs: 10 * 60 * 1000,
    maxCoins: 2000,
    stakes: [10, 25, 50, 100],
    rtp: 0.94, // expected return: 94% of staked coins paid back over time
    raceDurationMs: 20000,
    laps: 2,
    historySize: 5,
    // Mixed-species lineup, fastest to slowest by base weight. Numbers on the board are the
    // 1-based positions in this list.
    horses: [
      { id: "mochi", name: "Mochi", species: "horse", speciesName: "Horse", icon: "🐎", weight: 30, color: "#22d3ee" },
      { id: "pepper", name: "Pepper", species: "dog", speciesName: "Dog", icon: "🐕", weight: 24, color: "#ff4fd8" },
      { id: "biscuit", name: "Biscuit", species: "rabbit", speciesName: "Rabbit", icon: "🐇", weight: 20, color: "#fbbf24" },
      { id: "noodle", name: "Noodle", species: "cat", speciesName: "Cat", icon: "🐈", weight: 14, color: "#a78bfa" },
      { id: "midnight", name: "Midnight", species: "snake", speciesName: "Snake", icon: "🐍", weight: 8, color: "#34d399" },
      { id: "boba", name: "Boba", species: "tortoise", speciesName: "Tortoise", icon: "🐢", weight: 4, color: "#f97316" }
    ]
  };
  const DERBY_KEY = "bq.derby";

  // ======================= pure helpers (also used by tests) =======================
  function derbyTotalWeight_(horses) {
    return horses.reduce((s, h) => s + h.weight, 0);
  }
  // Probability that runners a and b finish 1st & 2nd in either order (weighted without replacement).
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
  let derbyRace = null;   // { runners: [{ horse, laneIdx, el, art, flip, finish, phase, freq }], maxFinish }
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
  function derbyOddsText_(odds) {
    return (odds >= 100 ? String(Math.round(odds)) : odds.toFixed(1)) + "×";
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

  // ======================= animal art (inline SVG, side view facing right) =======================
  function derbyJockeySvg_(dx, dy) {
    const t = (dx || dy) ? ` transform="translate(${dx || 0},${dy || 0})"` : "";
    return `<g class="derby-jockey-g"${t}>` +
      '<circle class="derby-jockey-head" cx="21.6" cy="4" r="2.1"/>' +
      '<path class="derby-jockey-cap" d="M19.4 3.4 C19.8 1.4 23.2 1.2 24 3.2 Z"/>' +
      '<path class="derby-jockey" d="M18.4 9 C19 6.4 22.8 6 24.2 8.4 L23 10.6 L18.6 10.4 Z"/>' +
      '</g>';
  }
  function derbyAnimalSvg_(species) {
    let art = "";
    if (species === "dog") {
      art =
        '<path class="derby-tail-line" d="M8.5 10.5 C5.5 8 4 5.5 3.2 3.5"/>' +
        '<g class="derby-legs derby-legs-back"><path d="M12 14.5 L9 22"/><path d="M16 15.5 L16.5 23"/></g>' +
        '<g class="derby-legs derby-legs-front"><path d="M22 14.5 L25 22"/><path d="M25 13.5 L30 20"/></g>' +
        '<ellipse class="derby-body" cx="16.5" cy="12.5" rx="9.5" ry="5"/>' +
        '<circle class="derby-body" cx="28.5" cy="9" r="4.2"/>' +
        '<ellipse class="derby-body" cx="32.5" cy="10.6" rx="3.2" ry="2.1"/>' +
        '<path class="derby-body derby-dog-ear" d="M25.6 6.4 C24 7.6 23.8 10.4 24.8 12 C26.5 11 27 8.6 26.8 6.4 Z" opacity=".72"/>' +
        '<circle class="derby-eye" cx="30" cy="8.4" r="0.8"/>' +
        '<circle class="derby-nose" cx="35.2" cy="10.4" r="1.1"/>' +
        derbyJockeySvg_(0, 0);
    } else if (species === "rabbit") {
      art =
        '<circle class="derby-body" cx="7.5" cy="12.5" r="2.4"/>' +
        '<g class="derby-legs derby-legs-back"><path d="M12.5 16 L9 21.5"/><path d="M15.5 17 L15.5 23"/></g>' +
        '<g class="derby-legs derby-legs-front"><path d="M20.5 15 L23.5 22"/><path d="M23.5 14 L27.5 20.5"/></g>' +
        '<circle class="derby-body" cx="13.5" cy="13.8" r="6"/>' +
        '<ellipse class="derby-body" cx="19.5" cy="13" rx="5.2" ry="4.4"/>' +
        '<circle class="derby-body" cx="26.5" cy="9" r="4"/>' +
        '<path class="derby-body" d="M24.2 6.6 C23.2 3 23.6 0.4 25.2 0.2 C26.8 1.2 26.8 4.2 26.6 6.8 Z"/>' +
        '<path class="derby-body" d="M27.6 6.2 C28 3 29.2 0.9 30.7 1 C31.5 2.4 30.4 5 29.4 7 Z"/>' +
        '<circle class="derby-eye" cx="28.1" cy="8.4" r="0.8"/>' +
        '<circle class="derby-nose" cx="30.3" cy="9.8" r="0.7"/>' +
        derbyJockeySvg_(0, 0);
    } else if (species === "cat") {
      art =
        '<path class="derby-tail-line" d="M8 11 C3.5 10.5 2 6 4 3.2"/>' +
        '<g class="derby-legs derby-legs-back"><path d="M12 14.5 L9 22"/><path d="M16 15.5 L16.5 23"/></g>' +
        '<g class="derby-legs derby-legs-front"><path d="M22 14.5 L26 22"/><path d="M25 13.5 L31 20"/></g>' +
        '<ellipse class="derby-body" cx="16.5" cy="12.5" rx="9" ry="4.8"/>' +
        '<circle class="derby-body" cx="27.5" cy="8.8" r="4"/>' +
        '<path class="derby-body" d="M24.2 6.4 L23.8 2 L27 4.6 Z"/>' +
        '<path class="derby-body" d="M28.6 4.6 L31.4 2.4 L31.2 6.6 Z"/>' +
        '<circle class="derby-eye" cx="29.2" cy="8.4" r="0.8"/>' +
        '<path class="derby-whisker" d="M31.5 10 L36 9 M31.5 10.8 L36 11.8"/>' +
        derbyJockeySvg_(0, 0);
    } else if (species === "snake") {
      art =
        '<path class="derby-snake-body" d="M2.5 19 C5 12 9 22 13 16.5 C17 11 21 21 25 15.5 C28 11.5 31 15 34 12.5"/>' +
        '<ellipse class="derby-body" cx="33.8" cy="11" rx="3.4" ry="2.5"/>' +
        '<path class="derby-tongue" d="M36.8 10.6 L38.8 10 M36.8 10.6 L38.8 11.5"/>' +
        '<circle class="derby-eye" cx="34.2" cy="10" r="0.7"/>' +
        derbyJockeySvg_(0.5, 3.5);
    } else if (species === "tortoise") {
      art =
        '<g class="derby-legs derby-legs-back"><path d="M11 18.6 L10 22.4"/><path d="M16 18.8 L16.8 22.6"/></g>' +
        '<g class="derby-legs derby-legs-front"><path d="M27 18.4 L27.8 22.4"/><path d="M31.5 17.8 L33 21.6"/></g>' +
        '<path class="derby-body" d="M5 15.5 L1.8 17 L6 17.2 Z"/>' +
        '<path class="derby-body" d="M6 16.5 C6 10.5 12 7 20 7 C28 7 34 10.5 34 16.5 Z"/>' +
        '<rect class="derby-body derby-shell-rim" x="4.5" y="16" width="31" height="3.2" rx="1.6" opacity=".85"/>' +
        '<path class="derby-shell-lines" d="M12 10 C14 12 14.5 14 13.5 16.4 M20 7.4 C20 11 20 13.5 20 16.4 M28 10 C26 12 25.5 14 26.5 16.4 M8 13 C12 11.5 16 12.5 20 12.5 C24 12.5 28 11.5 32 13.5"/>' +
        '<path class="derby-body" d="M33.5 13.4 C34.8 11.6 37.8 11.6 38.6 13.6 C39.2 15.6 37.4 17.4 35.2 17.2 L33.2 16.8 Z"/>' +
        '<circle class="derby-eye" cx="36.2" cy="13.4" r="0.7"/>' +
        derbyJockeySvg_(0, -0.5);
    } else {
      // horse (default)
      art =
        '<g class="derby-tail"><path d="M8 10 C4 8 2 11 1 17 C4 15 7 14 10 13 Z"/></g>' +
        '<g class="derby-legs derby-legs-back"><path d="M12 14 L8 22"/><path d="M16 15 L17 23"/></g>' +
        '<g class="derby-legs derby-legs-front"><path d="M22 14 L27 22"/><path d="M25 13 L32 20"/></g>' +
        '<ellipse class="derby-body" cx="16" cy="12" rx="9" ry="5"/>' +
        '<path class="derby-body" d="M21 11 L26 6 L30 4 L34 6 L33 8.5 L29 8 L25 15 Z"/>' +
        '<path class="derby-body" d="M27.5 5 L28 1.6 L30.2 4.6 Z"/>' +
        '<circle class="derby-eye" cx="31.2" cy="6.2" r="0.75"/>' +
        derbyJockeySvg_(0, 0);
    }
    return '<svg class="derby-animal-svg" viewBox="0 0 40 24" aria-hidden="true">' + art + '</svg>';
  }

  function derbyBuildBoard_() {
    const board = $("derbyBoard");
    if (!board) return;
    const horses = DERBY_CONFIG.horses;
    const n = horses.length;
    const hdr = num => {
      const h = horses[num - 1];
      return `<span class="derby-hdr" data-hdr="${num}" style="--c:${esc(h.color)}" title="${esc(h.name)} · ${esc(h.speciesName)}">` +
        `<span class="derby-hdr-ico" aria-hidden="true">${esc(h.icon || "")}</span><span class="derby-hdr-num">${num}</span></span>`;
    };
    let html = '<span class="derby-corner" aria-hidden="true"></span>';
    for (let j = n; j >= 2; j--) html += hdr(j);
    for (let i = 1; i <= n - 1; i++) {
      html += hdr(i);
      for (let j = n; j >= 2; j--) {
        if (j > i) {
          const a = horses[i - 1], b = horses[j - 1];
          const key = i + "-" + j;
          const odds = derbyPairOdds_(horses, a, b);
          const txt = derbyOddsText_(odds);
          html += `<button type="button" class="derby-cell" data-pick="${key}" style="--c:${esc(a.color)}" aria-pressed="false"` +
            ` aria-label="${esc(a.name)} the ${esc(a.speciesName)} and ${esc(b.name)} the ${esc(b.speciesName)}, returns ${txt.replace("×", " times")}"` +
            ` title="${esc(a.name)} ${esc(a.icon || "")} + ${esc(b.name)} ${esc(b.icon || "")} — returns ${txt}">${txt}</button>`;
        } else {
          html += '<span class="derby-blank" aria-hidden="true"></span>';
        }
      }
    }
    board.innerHTML = html;
  }

  // ======================= oval scene =======================
  function derbyEllipsePerimeter_(rx, ry) {
    return Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
  }
  function derbyGeometry_() {
    const track = $("derbyTrack");
    const W = track && track.clientWidth ? track.clientWidth : 340;
    const H = track && track.clientHeight ? track.clientHeight : 234;
    const n = DERBY_CONFIG.horses.length;
    const margin = 12, band = 72, laneW = band / n;
    const outerRx = Math.max(110, W / 2 - margin);
    const outerRy = Math.max(70, H / 2 - margin);
    const lanes = DERBY_CONFIG.horses.map((h, i) => {
      // Lane 0 is innermost; the last lane is the outermost.
      const off = band - laneW * (i + 0.5);
      return { rx: outerRx - off, ry: outerRy - off };
    });
    return { W: W, H: H, cx: W / 2, cy: H / 2, outerRx: outerRx, outerRy: outerRy, band: band, lanes: lanes };
  }
  function derbyRenderFrame_(t, G) {
    if (!derbyRace) return;
    G = G || derbyGeometry_();
    const cfg = DERBY_CONFIG;
    const duration = cfg.raceDurationMs;
    const laps = cfg.laps || 2;
    const totalRad = laps * Math.PI * 2;
    derbyRace.runners.forEach(r => {
      const lane = G.lanes[r.laneIdx] || G.lanes[0];
      const totalPx = laps * derbyEllipsePerimeter_(lane.rx, lane.ry);
      const rawU = Math.max(0, Math.min(1, t / r.finish));
      const gapPx = (r.finish - duration) * 0.09;
      const F = 1 - gapPx / totalPx;
      const wobFrac = (14 / totalPx) * Math.sin(rawU * Math.PI * 2 * r.freq + r.phase) * Math.sin(rawU * Math.PI);
      const p = Math.max(0, Math.min(1, rawU * F + wobFrac));
      const a = Math.PI / 2 - p * totalRad;
      const x = G.cx + lane.rx * Math.cos(a);
      const y = G.cy + lane.ry * Math.sin(a);
      const flip = Math.sin(a) >= 0 ? 1 : -1;
      const tilt = -10 * Math.cos(a) * flip;
      if (r.el) {
        r.el.style.transform = "translate(" + (x - 18).toFixed(1) + "px," + (y - 11).toFixed(1) + "px) rotate(" + tilt.toFixed(1) + "deg)";
        r.el.style.zIndex = String(10 + Math.round(y / 4));
      }
      if (r.art && r.flip !== flip) {
        r.flip = flip;
        r.art.style.transform = flip < 0 ? "scaleX(-1)" : "";
      }
    });
  }
  function derbyResetScene_() {
    if (!derbyInited) return;
    const track = $("derbyTrack");
    if (track) track.classList.remove("racing");
    const G = derbyGeometry_();
    const runners = track ? track.querySelectorAll(".derby-runner") : [];
    runners.forEach((el, i) => {
      const lane = G.lanes[i] || G.lanes[0];
      const y = G.cy + lane.ry;
      el.style.transform = "translate(" + (G.cx - 18).toFixed(1) + "px," + (y - 11).toFixed(1) + "px)";
      el.style.zIndex = String(10 + Math.round(y / 4));
      const art = el.querySelector(".derby-animal");
      if (art) art.style.transform = "";
    });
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
    const runners = cfg.horses.map((h, i) =>
      `<span class="derby-runner" data-runner="${esc(h.id)}" data-species="${esc(h.species)}" style="--c:${esc(h.color)};--d:${(i * -0.06).toFixed(2)}s">` +
      `<span class="derby-animal">${derbyAnimalSvg_(h.species)}</span><span class="derby-num">${i + 1}</span></span>`
    ).join("");
    const n = cfg.horses.length;
    const band = 72, laneW = band / n;
    const laneLines = Array.from({ length: n - 1 }, (_, k) =>
      `<span class="derby-lane-line" style="inset:${12 + laneW * (k + 1)}px"></span>`
    ).join("");
    track.innerHTML = `
      <div class="derby-oval" aria-hidden="true">
        <div class="derby-infield"><span class="derby-infield-txt">🏁 ${cfg.laps || 2} LAPS</span></div>
      </div>
      ${laneLines}
      <span class="derby-finish-line" aria-hidden="true"></span>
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
        msg.textContent = "Bet " + derbyStake + " 🐾 on " + pickPair.a.name + " " + (pickPair.a.icon || "") +
          " & " + pickPair.b.name + " " + (pickPair.b.icon || "") + " — returns " +
          derbyPairPayout_(derbyStake, cfg.horses, pickPair.a, pickPair.b, cfg.rtp) + " 🐾";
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
      const art = el ? el.querySelector(".derby-animal") : null;
      return {
        horse: h, laneIdx: cfg.horses.indexOf(h), el: el, art: art, flip: 0,
        finish: duration + delta, phase: Math.random() * Math.PI * 2, freq: 3.2 + Math.random() * 2.6
      };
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
          ? "🏆 " + first.name + " " + (first.icon || "") + " & " + second.name + " " + (second.icon || "") +
            " finished 1st & 2nd — you collected +" + res.net + " 🐾"
          : "🏁 " + first.name + " " + (first.icon || "") + " & " + second.name + " " + (second.icon || "") +
            " took 1st & 2nd (" + res.top2 + "). " + pickPair.key + " missed — lost " + stake + " 🐾."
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
