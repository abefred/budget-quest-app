"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// derby.js — local-only "Paw Derby" mini-game page: pick a pair of mixed-species runners on the
// arcade odds board (1st & 2nd, or last & 2nd last), stake Paw Coins, then watch a close-up
// side-scrolling race. Each round rolls a track biome (Meadow, Desert, Rocky dirt, Snow, Wetland)
// that boosts or hampers species. Accidents
// (tortoise jet, snake legs, rabbit super jump, dog chase, explosion, buck, brawl, rabbit's late
// stop, cat chasing a mouse, dog chasing a ball) and disasters (earthquake, hurricane, tornado,
// flash flood, thunderstorm, bee swarm) really change the result and are priced into the odds so
// every pair still returns ~94% over time. Paw Coins are free on a timer and never
// touch XP, streaks or the Sheet.
// Racer art (inline SVG) lives in js/derby/art.js and the gait animation in js/derby/gait.js.
  // Constants, pure odds/settlement math and commentary content live in derby/constants.js,
  // derby/odds.js and derby/commentary.js — loaded first in the browser, and required here under
  // Node so the remaining code reads them as globals.
  if (typeof module !== "undefined" && module.exports && typeof require === "function") {
    require("./constants.js");
    require("./odds.js");
    require("./commentary.js");
  }

  // ======================= state =======================
  let derbyState = null;
  let derbyForm = null; // per-race form multipliers; the board shows odds for the upcoming race
  let derbyBiome = "meadow"; // this round's track biome id (see DERBY_BIOMES); rolled each new round
  let derbyMarket = "pair"; // active market: "pair" (1st & 2nd) or "bottom" (last & 2nd last)
  let derbyCastOrder = null; // shuffled roster for this round (slot 0 = number 1); ids, art and weights move with it
  let derbyPickIds = []; // 1st & 2nd pick, in tap order (0–2 racer ids)
  let derbyPickBottomIds = []; // last & 2nd last pick, in tap order (0–2 racer ids)
  let derbyDefaultBet = DERBY_CONFIG.stakes[0]; // default stake for newly added slip rows
  let derbyBets = []; // bet slip rows: { id, market, key, aId, bId, stake, oddsRaw }
  let derbySlipOpen = false; // bottom bet-slip sheet expanded (peek bar by default)
  let derbyNotice = ""; // transient helper/error line shown in the status message
  let derbyRacing = false;
  // Broadcast-camera prototype: the same race, projected as a pseudo-3D view from the finish line
  // (runners start small at the horizon and grow as they approach the checkered line at the bottom).
  // Purely presentational: it reads the existing race state and never changes the result.
  let derbyCamMode = "side"; // "side" (default) or "broadcast"
  let derbyCamAutoDone = false; // auto-switched to broadcast this race (only once)
  let derbyCamManual = false; // player toggled the camera; auto-switch stops fighting them
  let derbyCamLastT = 0; // last rendered race time, for an immediate redraw on toggle
  let derbyCamSprites = null; // cached runner sprite strips for the broadcast canvas
  let derbyCamBg = null; // painted broadcast backdrop for the current biome (reloaded when the biome changes)
  let derbyCamBgKey = ""; // biome id the broadcast backdrop was last pointed at ("" = stadium fallback art)
  const derbyCamBgFailed = {}; // biome ids whose broadcast painting failed to load -> use the stadium fallback
  let derbyCamWings = null; // cached blurred wing fill for wide strips where the painting is pillarboxed
  let derbyCamPuff = null; // existing dust-puff strip, tinted warm for the broadcast canvas
  let derbyCamGate = null; // side view's starting-stall post, reused as the broadcast starting gate
  let derbyZoom = 1; // logical->screen scale applied to the scene while the race arena fills the screen
  let derbyResultStage = false; // keep the fullscreen arena behind the result popup until it is dismissed
  let derbyStageOn = false; // whether the fullscreen race arena layout is currently applied
  let derbyCountingDown = false; // 3-2-1-GO pre-race countdown is playing
  let derbyCountdownTimer = 0; // chained timeout id for the countdown steps
  let derbyLiveHoldH = 0; // view height held while the card is collapsed mid-race, so the page never scroll-clamps
  let derbyResult = null; // { won, top2, order: [numbers], exploded: number, message }
  let derbyRace = null;   // { runners, maxFinish, scenario, explodedHorse }
  let derbyInited = false;
  let derbyTimer = 0;
  let derbyWinTimer = 0;
  let derbyWinCloseTimer = 0; // animated close timer for the win dialog
  let derbyArenaOutTimer = 0; // cleans up the post-race arena exit animation class
  let derbyWinCountTimer = 0; // payout count-up timer in the result dialog
  let derbyResultSeqTimers = []; // scheduled steps of the automated result recap
  let derbyResultSeqRaf = 0; // auto-scroll animation frame for the bet rows
  let derbyResultSeqRunning = false; // recap sequence still playing (tap skips it)
  let derbyResultSeqDone = false; // recap finished; New Odds is available
  let derbyResultSeqRes = null; // result object the recap belongs to
  let derbyRoomSeq = null; // active room result recap: { res, order, idx, phase: "anim"|"held"|"standings", token }
  let derbyRoomSeqToken = 0; // bumps on every room recap step so stale timers/rAF self-cancel
  let derbyWinTypeTimer = 0; // typewriter interval for the result amount
  let derbyWinWalletFinal = 0; // final wallet shown while the payout rolls up
  let derbyCommentaryState = null; // live race commentator state (lines, flags, timers)
  let derbyCommentatorIdx = -1; // round-robin index into DERBY_COMMENTATORS
  let derbyActiveCommentator = null; // commentator picked for this race
  let derbyCommFaceOn = false; // A/B portrait image currently visible
  let derbyCommExprNow = ""; // expression currently shown
  let derbyCommExprHoldUntil = 0; // high-energy expression stays until this wall time before ambient relaxes it
  const DERBY_COMM_RECENT_MAX = 16; // recently used commentary lines kept across races so lines don't repeat back-to-back
  let derbyCommentaryRecent = []; // most recent commentary lines, oldest first (persisted with the derby state)
  let derbyLastQuip = ""; // avoid repeating the same playful result line twice in a row
  let derbyWinCountRes = null; // result whose payout is currently counting up, or null
  let derbyAfterRaf = 0; // post-result play-out loop so stragglers still finish behind the result
  let derbyRaceRaf = 0; // active race-loop requestAnimationFrame id (cancelled on forfeit)
  let derbyForfeitTimer = 0; // two-tap confirm timer for the mid-race Forfeit button
  let derbyHoldDelay = 0; // press-and-hold delay timer for slip steppers
  let derbyHoldRepeat = 0; // press-and-hold repeat interval for slip steppers
  let derbyHoldFired = false; // suppress the click that follows a held stepper
  let derbyWhyOpen = false; // "Why these odds?" note is open (not persisted)
  let derbyWinnersOpen = false; // expanded "Last 5 winners" list (not persisted)
  // Pass & play room state (persisted locally in bq.players / bq.room).
  let derbyProfiles = []; // saved local player profiles: { id, name, avatar, color }
  let derbyRoom = null; // { active, round, currentIdx, pending: [{pid, stake}], players: [...] }
  let derbyRoomSel = null; // selected profile ids in the lobby (session only)
  let derbyRoomEdit = null; // profile id being edited in the lobby, or "new"
  let derbyRoomDraft = null; // { name, avatar } while editing a profile
  let derbyRoomChipsDraft = DERBY_ROOM_START_COINS; // starting chips picked in the lobby (new room)
  let derbyRoomSavedSig = ""; // last persisted room JSON, so periodic UI ticks skip redundant writes
  let derbyRoomStats = {}; // per-profile all-time room history keyed by profile id (bq.roomstats)
  let derbyRoomModalNotice = ""; // inline feedback line inside the room modal (loans/leave/kick)
  let derbyRoomArmKey = ""; // two-tap confirm key for leave/kick inside the room modal
  let derbyRoomArmTimer = 0; // expiry timer for the two-tap confirm
  let derbyDeadEndArm = false; // two-tap confirm armed on the all-broke End room prompt
  let derbyDeadEndTimer = 0; // expiry timer for the dead-end End room confirm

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
    const hist = derbyMigrateHistory_(Array.isArray(s.history) ? s.history : []);
    const wk = derbyWeekKey_(Date.now());
    let weekKey = typeof s.weekKey === "string" ? s.weekKey : wk;
    let weekNet = Number(s.weekNet);
    if (!isFinite(weekNet)) weekNet = 0;
    if (weekKey !== wk) { weekKey = wk; weekNet = 0; }
    const races = Math.max(0, Math.floor(Number(s.races) || 0));
    const howOpen = typeof s.howOpen === "boolean" ? s.howOpen : false;
    return {
      coins: Math.floor(coins),
      lastGrantAt: last,
      races: races,
      wins: Math.max(0, Math.floor(Number(s.wins) || 0)),
      history: hist,
      pendingStake: 0,
      weekKey: weekKey,
      weekNet: Math.round(weekNet),
      howOpen: howOpen,
      commRecent: Array.isArray(s.commRecent) ? s.commRecent.filter(x => typeof x === "string").slice(-DERBY_COMM_RECENT_MAX) : []
    };
  }
  function derbySave_() {
    // In room mode derbyState.coins belongs to the active room player, not the solo wallet.
    if (derbyRoomOn_()) return;
    save(DERBY_KEY, {
      coins: derbyState.coins, lastGrantAt: derbyState.lastGrantAt,
      races: derbyState.races, wins: derbyState.wins, history: derbyState.history,
      pendingStake: derbyState.pendingStake || 0, weekKey: derbyState.weekKey, weekNet: derbyState.weekNet || 0,
      howOpen: !!derbyState.howOpen,
      commRecent: derbyCommentaryRecent.slice(-DERBY_COMM_RECENT_MAX)
    });
  }

  // ======================= pass & play room =======================
  // Pure helpers (exported for tests): create a room, rank stacks and settle every player's slip
  // against one finishing order. Room chips are separate from solo Paw Coins.
  function derbyRoomClampChips_(value, fallback) {
    const fb = Math.max(DERBY_ROOM_CHIPS_MIN, Math.min(DERBY_ROOM_CHIPS_MAX, Math.floor(Number(fallback) || DERBY_ROOM_START_COINS)));
    if (value === "" || value == null) return fb;
    const n = Math.floor(Number(value));
    if (!isFinite(n) || n <= 0) return fb;
    return Math.max(DERBY_ROOM_CHIPS_MIN, Math.min(DERBY_ROOM_CHIPS_MAX, n));
  }
  function derbyRoomMake_(profiles, startCoins) {
    const list = (Array.isArray(profiles) ? profiles : []).slice(0, DERBY_ROOM_MAX);
    if (!list.length) return null;
    const coins = derbyRoomClampChips_(startCoins, DERBY_ROOM_START_COINS);
    return {
      active: true, round: 0, currentIdx: 0, pending: [], startCoins: coins, loans: [],
      players: list.map((p, i) => ({
        pid: String(p && p.id != null ? p.id : (p && p.pid != null ? p.pid : "p" + i)),
        name: String((p && p.name) || ("Player " + (i + 1))).trim().slice(0, 16) || ("Player " + (i + 1)),
        avatar: (p && p.avatar) || DERBY_AVATARS[i % DERBY_AVATARS.length],
        color: (p && p.color) || DERBY_PLAYER_COLORS[i % DERBY_PLAYER_COLORS.length],
        coins: coins, bets: [], pickIds: [], pickBottomIds: [], skipped: false
      }))
    };
  }
  function derbyRoomStandings_(players) {
    const list = Array.isArray(players) ? players : [];
    const top = list.reduce((m, p) => Math.max(m, Number(p && p.coins) || 0), -Infinity);
    return list
      .map((p, i) => ({ p: p, i: i }))
      .sort((a, b) => ((Number(b.p && b.p.coins) || 0) - (Number(a.p && a.p.coins) || 0)) || (a.i - b.i))
      .map((x, rank) => ({
        pid: String(x.p && x.p.pid != null ? x.p.pid : ""),
        coins: Number(x.p && x.p.coins) || 0,
        rank: rank + 1,
        // Nobody "leads" with an empty stack; tied positive stacks share the crown.
        leader: list.length > 0 && top > 0 && (Number(x.p && x.p.coins) || 0) === top
      }));
  }
  // Hold every non-skipped bettor's stake from their own stack and snapshot the slips for the
  // race. Each snapshot carries `coins` = the remaining stack AFTER the stake is held, which is
  // what derbyRoomSettle_ settles from (losses keep the remainder; wins add payout on top).
  function derbyRoomHoldStakes_(players) {
    const snap = [], bad = [];
    (Array.isArray(players) ? players : []).forEach((p, idx) => {
      if (!p || p.skipped) return;
      const bets = Array.isArray(p.bets) ? p.bets : [];
      if (!bets.length) return;
      const stake = bets.reduce((s, b) => s + Math.max(0, Number(b && b.stake) || 0), 0);
      const coins = Math.max(0, Math.floor(Number(p.coins) || 0));
      if (stake > coins) { bad.push(p); return; }
      snap.push({
        idx: idx, pid: String(p.pid || ""), name: p.name || "Player", avatar: p.avatar || "", color: p.color || "",
        stake: stake, coins: coins - stake,
        bets: bets.map(b => ({
          id: String(b.id || ""), market: b.market === "bottom" ? "bottom" : "pair", key: String(b.key || ""),
          aId: String(b.aId || ""), bId: String(b.bId || ""),
          stake: Math.max(0, Math.floor(Number(b.stake) || 0)), oddsRaw: Number(b.oddsRaw) || 0
        }))
      });
    });
    return { snap: snap, bad: bad.length ? bad[bad.length - 1] : null };
  }
  // Per-profile room history: rounds/rounds won, cumulative net chips, best stack and the last
  // five round nets. Only players who actually placed a bet are recorded.
  function derbyRoomStatsNorm_(raw) {
    const s = raw && typeof raw === "object" ? raw : {};
    const num = (v, d) => { const n = Math.floor(Number(v)); return isFinite(n) ? n : d; };
    return {
      rounds: Math.max(0, num(s.rounds, 0)),
      wins: Math.max(0, num(s.wins, 0)),
      netChips: num(s.netChips, 0),
      bestStack: Math.max(0, num(s.bestStack, 0)),
      recent: Array.isArray(s.recent) ? s.recent.map(n => num(n, 0)).slice(0, 5) : [],
      lastAt: Math.max(0, num(s.lastAt, 0))
    };
  }
  function derbyRoomRecordResults_(stats, results, ts) {
    const out = Object.assign({}, stats && typeof stats === "object" ? stats : {});
    const now = Number(ts) > 0 ? Number(ts) : Date.now();
    (Array.isArray(results) ? results : []).forEach(r => {
      if (!r || !r.pid) return;
      const hasBet = (Number(r.stake) || 0) > 0 || (Array.isArray(r.bets) && r.bets.length > 0);
      if (!hasBet) return;
      const prev = derbyRoomStatsNorm_(out[r.pid]);
      const net = Math.round(Number(r.net) || 0);
      const coins = Math.max(0, Math.floor(Number(r.coins) || 0));
      out[r.pid] = {
        rounds: prev.rounds + 1,
        wins: prev.wins + (net > 0 ? 1 : 0),
        netChips: prev.netChips + net,
        bestStack: Math.max(prev.bestStack, coins),
        recent: [net].concat(prev.recent).slice(0, 5),
        lastAt: now
      };
    });
    return out;
  }
  // Leaderboard for saved profiles, ranked by net chips (big wins matter more than many tiny
  // ones), then wins, then rounds; only players with at least one recorded round appear.
  function derbyRoomLeaderboard_(stats, profiles) {
    const map = stats && typeof stats === "object" ? stats : {};
    const rows = [];
    (Array.isArray(profiles) ? profiles : []).forEach((p, i) => {
      if (!p) return;
      const e = derbyRoomStatsNorm_(map[p.id]);
      if (e.rounds <= 0) return;
      rows.push({
        id: String(p.id || ""), name: p.name || ("Player " + (i + 1)),
        avatar: p.avatar || DERBY_AVATARS[i % DERBY_AVATARS.length],
        color: p.color || DERBY_PLAYER_COLORS[i % DERBY_PLAYER_COLORS.length],
        rounds: e.rounds, wins: e.wins, netChips: e.netChips, bestStack: e.bestStack,
        recent: e.recent.slice(), lastAt: e.lastAt
      });
    });
    rows.sort((a, b) => (b.netChips - a.netChips) || (b.wins - a.wins) || (b.rounds - a.rounds) ||
      a.name.localeCompare(b.name));
    rows.forEach((r, i) => { r.rank = i + 1; });
    return rows;
  }
  // players: [{ pid, coins (stack AFTER the held stake was deducted), bets:[...] }]. Each slip is
  // settled with the same rules as solo (derbySettleSlip_); payouts are added back to the stack.
  function derbyRoomSettle_(players, orderIds, cfg, form, horses, biome) {
    const c = cfg || DERBY_CONFIG;
    const list = Array.isArray(players) ? players : [];
    const results = list.map(p => {
      const state = { coins: Math.max(0, Math.floor(Number(p && p.coins) || 0)) };
      const bets = Array.isArray(p && p.bets) ? p.bets : [];
      const r = derbySettleSlip_(state, bets, orderIds, c, form, horses, biome);
      return {
        pid: String(p && p.pid != null ? p.pid : ""),
        coins: state.coins,
        stake: r.totalStake, payout: r.totalPayout, net: r.net,
        won: r.won, wonCount: r.wonCount, pushCount: r.pushCount,
        bets: r.bets
      };
    });
    return { players: results, standings: derbyRoomStandings_(results) };
  }
  function derbyRoomRematch_(room) {
    if (!room || !Array.isArray(room.players)) return room;
    room.players.forEach(p => {
      p.bets = [];
      p.pickIds = [];
      p.pickBottomIds = [];
      p.skipped = false;
    });
    room.currentIdx = 0;
    room.pending = [];
    room.round = (Number(room.round) || 0) + 1;
    if (!Array.isArray(room.loans)) room.loans = [];
    return room;
  }
  // Loans: [{ lenderPid, borrowerPid, amount }], at most one active loan per borrower. Normalise
  // persisted data defensively (drop invalid rows, unknown players, duplicate borrower loans).
  function derbyRoomLoansNorm_(rawLoans, players) {
    const list = Array.isArray(players) ? players : [];
    const known = {};
    list.forEach(p => { if (p && p.pid != null) known[String(p.pid)] = true; });
    const seen = {};
    const out = [];
    (Array.isArray(rawLoans) ? rawLoans : []).forEach(l => {
      if (!l || typeof l !== "object") return;
      const lender = String(l.lenderPid || "");
      const borrower = String(l.borrowerPid || "");
      const amount = Math.floor(Number(l.amount) || 0);
      if (!lender || !borrower || lender === borrower || amount <= 0) return;
      if (!known[lender] || !known[borrower] || seen[borrower]) return;
      seen[borrower] = true;
      out.push({ lenderPid: lender, borrowerPid: borrower, amount: amount });
    });
    return out;
  }
  // Chips a player can freely lend/repay: stack minus whatever is already staked in their live slip.
  function derbyRoomReserved_(p) {
    return p ? derbyBetsStake_(p.bets) : 0;
  }
  function derbyRoomAvailable_(p) {
    if (!p) return 0;
    return Math.max(0, Math.floor(Number(p.coins) || 0) - derbyRoomReserved_(p));
  }
  // Auto-repay loans after a settled round: every borrower who placed a bet this round repays as
  // much of their debt as their post-settlement stack allows (lenders receive it immediately).
  // Non-bettors' loans are untouched; cleared loans drop out; mutates player stacks + loan amounts.
  function derbyRoomAutoRepay_(loans, players, bettorPids) {
    const placed = {};
    (Array.isArray(bettorPids) ? bettorPids : []).forEach(pid => { placed[String(pid)] = true; });
    const out = [];
    (Array.isArray(loans) ? loans : []).forEach(l => {
      if (!l || !l.borrowerPid) return;
      if (!placed[l.borrowerPid]) { out.push(l); return; }
      const bor = (players || []).find(p => p && p.pid === l.borrowerPid);
      const lender = (players || []).find(p => p && p.pid === l.lenderPid);
      if (!bor || !lender) return;
      const pay = Math.min(l.amount, Math.max(0, Math.floor(Number(bor.coins) || 0)));
      if (pay > 0) {
        bor.coins -= pay;
        lender.coins += pay;
        l.amount -= pay;
      }
      if (l.amount > 0) out.push(l);
    });
    return out;
  }
  // Loan overview for one player: total owed (as borrower) / owed to them (as lender), with names.
  function derbyRoomLoanInfo_(loans, players, pid) {
    const list = Array.isArray(loans) ? loans : [];
    const find = q => (Array.isArray(players) ? players : []).find(x => x && x.pid === q) || null;
    let borrowing = null, lending = [];
    list.forEach(l => {
      if (l.borrowerPid === pid) {
        const lp = find(l.lenderPid);
        borrowing = { amount: l.amount, lenderPid: l.lenderPid, lenderName: lp ? lp.name : "?" };
      }
      if (l.lenderPid === pid) {
        const bp = find(l.borrowerPid);
        lending.push({ amount: l.amount, borrowerPid: l.borrowerPid, borrowerName: bp ? bp.name : "?" });
      }
    });
    return { borrowing: borrowing, lending: lending };
  }
  function derbyRoomPlayerNorm_(raw, i) {
    const p = raw && typeof raw === "object" ? raw : {};
    const coins = Number(p.coins);
    return {
      pid: String(p.pid != null ? p.pid : ("p" + i)),
      name: String(p.name || ("Player " + (i + 1))).trim().slice(0, 16) || ("Player " + (i + 1)),
      avatar: typeof p.avatar === "string" && p.avatar ? p.avatar : DERBY_AVATARS[i % DERBY_AVATARS.length],
      color: typeof p.color === "string" && p.color ? p.color : DERBY_PLAYER_COLORS[i % DERBY_PLAYER_COLORS.length],
      coins: isFinite(coins) && coins >= 0 ? Math.floor(coins) : DERBY_ROOM_START_COINS,
      bets: Array.isArray(p.bets) ? p.bets.filter(b => b && typeof b === "object").map(b => ({
        id: String(b.id || ""), market: b.market === "bottom" ? "bottom" : "pair",
        key: String(b.key || ""), aId: String(b.aId || ""), bId: String(b.bId || ""),
        stake: Math.max(0, Math.floor(Number(b.stake) || 0)), oddsRaw: Number(b.oddsRaw) || 0
      })) : [],
      pickIds: Array.isArray(p.pickIds) ? p.pickIds.map(String).slice(0, 2) : [],
      pickBottomIds: Array.isArray(p.pickBottomIds) ? p.pickBottomIds.map(String).slice(0, 2) : [],
      skipped: !!p.skipped
    };
  }
  function derbyProfileNorm_(raw, i) {
    const p = raw && typeof raw === "object" ? raw : {};
    return {
      id: String(p.id != null ? p.id : ("u" + i)),
      name: String(p.name || "").trim().slice(0, 16) || ("Player " + (i + 1)),
      avatar: typeof p.avatar === "string" && p.avatar ? p.avatar : DERBY_AVATARS[i % DERBY_AVATARS.length],
      color: typeof p.color === "string" && p.color ? p.color : DERBY_PLAYER_COLORS[i % DERBY_PLAYER_COLORS.length]
    };
  }
  function derbyRoomOn_() {
    return !!(derbyRoom && derbyRoom.active && Array.isArray(derbyRoom.players) && derbyRoom.players.length);
  }
  function derbyRoomActiveP_() {
    if (!derbyRoomOn_()) return null;
    const i = Math.max(0, Math.min(derbyRoom.players.length - 1, Math.floor(Number(derbyRoom.currentIdx) || 0)));
    return derbyRoom.players[i] || null;
  }
  function derbyFindRoomPlayer_(pid) {
    if (!derbyRoomOn_()) return null;
    return derbyRoom.players.find(p => p.pid === pid) || null;
  }
  function derbyRoomStatsSave_() {
    save(DERBY_ROOM_STATS_KEY, derbyRoomStats);
  }
  function derbyRoomSave_() {
    let payload;
    if (!derbyRoom || !derbyRoom.active) {
      payload = { active: false };
    } else {
      payload = {
        active: true,
        round: Math.max(0, Math.floor(Number(derbyRoom.round) || 0)),
        currentIdx: Math.max(0, Math.floor(Number(derbyRoom.currentIdx) || 0)),
        startCoins: derbyRoomClampChips_(derbyRoom.startCoins, DERBY_ROOM_START_COINS),
        pending: Array.isArray(derbyRoom.pending) ? derbyRoom.pending.map(x => ({ pid: String(x.pid || ""), stake: Math.max(0, Math.floor(Number(x.stake) || 0)) })) : [],
        loans: derbyRoomLoansNorm_(derbyRoom.loans, derbyRoom.players),
        players: derbyRoom.players.map((p, i) => derbyRoomPlayerNorm_(p, i)),
        // Persist the round's cast/biome/form too: pair keys are cast positions, so slips saved
        // before a reload must resolve against the same line-up and odds.
        cast: derbyCastOrder ? derbyCastOrder.map(h => h.id) : null,
        biome: derbyBiome || null,
        form: Array.isArray(derbyForm) ? derbyForm.slice() : null
      };
    }
    const sig = JSON.stringify(payload);
    if (sig === derbyRoomSavedSig) return;
    derbyRoomSavedSig = sig;
    save(DERBY_ROOM_KEY, payload);
  }
  function derbyProfilesSave_() {
    save(DERBY_PLAYERS_KEY, derbyProfiles.map((p, i) => derbyProfileNorm_(p, i)));
  }
  // Load saved profiles + any active room. A race interrupted by a reload never settled, so any
  // held stakes recorded in room.pending are refunded to each player's stack.
  function derbyRoomLoad_() {
    const rawP = load(DERBY_PLAYERS_KEY, null);
    derbyProfiles = Array.isArray(rawP) ? rawP.slice(0, DERBY_ROOM_MAX).map(derbyProfileNorm_) : [];
    const rawS = load(DERBY_ROOM_STATS_KEY, null);
    derbyRoomStats = {};
    if (rawS && typeof rawS === "object") {
      Object.keys(rawS).forEach(pid => { derbyRoomStats[pid] = derbyRoomStatsNorm_(rawS[pid]); });
    }
    derbyRoom = null;
    const raw = load(DERBY_ROOM_KEY, null);
    if (raw && raw.active && Array.isArray(raw.players) && raw.players.length) {
      const room = {
        active: true,
        round: Math.max(0, Math.floor(Number(raw.round) || 0)),
        currentIdx: Math.max(0, Math.min(raw.players.length - 1, Math.floor(Number(raw.currentIdx) || 0))),
        startCoins: derbyRoomClampChips_(raw.startCoins, DERBY_ROOM_START_COINS),
        pending: [],
        players: raw.players.slice(0, DERBY_ROOM_MAX).map(derbyRoomPlayerNorm_)
      };
      room.loans = derbyRoomLoansNorm_(raw.loans, room.players);
      (Array.isArray(raw.pending) ? raw.pending : []).forEach(x => {
        const p = room.players.find(pl => pl.pid === String(x && x.pid || ""));
        const stake = Math.max(0, Math.floor(Number(x && x.stake) || 0));
        if (p && stake > 0) p.coins += stake;
      });
      derbyRoom = room;
      // Point the editable slip globals at the active player before anything persists or renders
      // the room, so saved slips are never overwritten by the empty solo slip.
      derbyRoomBind_();
      // Restore the round's exact cast / biome / form so saved slips keep their pair keys.
      const castIds = Array.isArray(raw.cast) ? raw.cast : null;
      if (castIds && castIds.length === DERBY_CONFIG.horses.length) {
        const restored = castIds.map(id => DERBY_CONFIG.horses.find(h => h.id === id) || null);
        const uniq = {};
        let ok = true;
        restored.forEach(h => { if (!h || uniq[h.id]) ok = false; uniq[h ? h.id : ""] = true; });
        if (ok) derbyCastOrder = restored;
      }
      if (typeof raw.biome === "string" && DERBY_BIOMES[raw.biome]) derbyBiome = raw.biome;
      if (Array.isArray(raw.form) && raw.form.length === derbyCast_().length &&
          raw.form.every(n => isFinite(Number(n)) && Number(n) > 0)) {
        derbyForm = raw.form.map(Number);
      }
      derbySyncBiome_();
      derbySyncTrackCast_();
      derbyBuildRoster_();
      derbyBuildBoard_();
      derbyRoomSave_();
    }
  }
  // Point the editable slip globals at the active room player's slip + stack.
  function derbyRoomBind_() {
    if (!derbyRoomOn_()) return;
    const i = Math.max(0, Math.min(derbyRoom.players.length - 1, Math.floor(Number(derbyRoom.currentIdx) || 0)));
    derbyRoom.currentIdx = i;
    const p = derbyRoom.players[i];
    if (!Array.isArray(p.bets)) p.bets = [];
    if (!Array.isArray(p.pickIds)) p.pickIds = [];
    if (!Array.isArray(p.pickBottomIds)) p.pickBottomIds = [];
    derbyBets = p.bets;
    derbyPickIds = p.pickIds;
    derbyPickBottomIds = p.pickBottomIds;
    if (derbyState) derbyState.coins = Math.max(0, Math.floor(Number(p.coins) || 0));
  }
  // Copy the live slip globals + coins back to the active room player and persist the room.
  function derbyRoomStore_() {
    if (!derbyRoomOn_() || !derbyState) return;
    const p = derbyRoomActiveP_();
    if (!p) return;
    p.coins = Math.max(0, Math.floor(Number(derbyState.coins) || 0));
    p.bets = derbyBets;
    p.pickIds = derbyPickIds;
    p.pickBottomIds = derbyPickBottomIds;
    derbyRoomSave_();
  }
  // Settle a finished room race: every pooled slip is settled against the same finishing order,
  // payouts land on each owner's stack and the live room is updated + persisted. Returns the
  // active player's result shaped like a solo slip result, with room standings attached.
  function derbyRoomFinishRace_(race, orderIds, cfg, form, cast, biome) {
    const snap = race && race.room;
    if (!snap || !derbyRoomOn_()) return null;
    const settled = derbyRoomSettle_(snap.players, orderIds, cfg || DERBY_CONFIG, form, cast, biome);
    const byPid = {};
    settled.players.forEach(r => { byPid[r.pid] = r; });
    let activePid = "";
    snap.players.forEach(s => { if (s.idx === snap.activeIdx) activePid = s.pid; });
    // Apply settlement payouts to live stacks first, then auto-repay any borrower who bet this
    // round from what remains in their stack (before standings/history capture the final stack).
    settled.players.forEach(r => {
      const p = derbyRoom.players.find(x => x.pid === r.pid);
      if (p) p.coins = r.coins;
    });
    derbyRoom.loans = derbyRoomAutoRepay_(derbyRoom.loans, derbyRoom.players, Object.keys(byPid));
    const roomResults = derbyRoom.players.map(p => {
      const r = byPid[p.pid];
      return {
        pid: p.pid, name: p.name, avatar: p.avatar, color: p.color,
        coins: p.coins,
        stake: r ? r.stake : 0, payout: r ? r.payout : 0, net: r ? r.net : 0,
        won: r ? r.won : false, wonCount: r ? r.wonCount : 0, pushCount: r ? r.pushCount : 0,
        bets: r ? r.bets : []
      };
    });
    derbyRoom.pending = [];
    derbyRoomSave_();
    derbyRoomBind_();
    // Record per-player room history / leaderboard stats once the race settles.
    derbyRoomStats = derbyRoomRecordResults_(derbyRoomStats, roomResults);
    derbyRoomStatsSave_();
    const activeLive = derbyRoom.players.find(p => p.pid === activePid) || null;
    let activeR = byPid[activePid];
    if (!activeR) {
      // Active player sat this round out: an empty slip is a clean no-bet result.
      const state = { coins: activeLive ? activeLive.coins : 0 };
      const r = derbySettleSlip_(state, [], orderIds, cfg || DERBY_CONFIG, form, cast, biome);
      activeR = {
        pid: activePid, coins: state.coins, stake: r.totalStake, payout: r.totalPayout, net: r.net,
        won: r.won, wonCount: r.wonCount, pushCount: r.pushCount, bets: r.bets
      };
    }
    return {
      bets: activeR.bets, totalStake: activeR.stake, totalPayout: activeR.payout, net: activeR.net,
      won: activeR.won, wonCount: activeR.wonCount, pushCount: activeR.pushCount,
      top2: "", top2Names: "", bottom2: "", lastId: "", secondLastId: "", order: orderIds.slice(),
      room: {
        players: roomResults,
        standings: derbyRoomStandings_(roomResults),
        activePid: activePid,
        round: snap.round
      }
    };
  }
  function derbyRoomNextIdx_(from, skipSkipped) {
    if (!derbyRoomOn_()) return 0;
    const n = derbyRoom.players.length;
    for (let k = 1; k <= n; k++) {
      const i = ((from + k) % n + n) % n;
      if (!skipSkipped || !derbyRoom.players[i].skipped) return i;
    }
    return from;
  }
  function derbyRoomSwitch_(idx) {
    if (!derbyRoomOn_() || derbyRacing || derbyResult) return;
    const n = derbyRoom.players.length;
    const i = Math.max(0, Math.min(n - 1, Math.floor(Number(idx) || 0)));
    derbyRoomStore_();
    derbyRoom.currentIdx = i;
    const p = derbyRoom.players[i];
    if (p.skipped) p.skipped = false;
    derbyNotice = "";
    derbyRoomBind_();
    derbyRoomSave_();
    derbyUpdateUI_();
  }
  function derbyRoomPass_() {
    if (!derbyRoomOn_() || derbyRacing || derbyResult) return;
    derbyRoomStore_();
    const next = derbyRoomNextIdx_(derbyRoom.currentIdx, true);
    const anyOther = derbyRoom.players.some((p, i) => i !== derbyRoom.currentIdx && !p.skipped);
    if (!anyOther || next === derbyRoom.currentIdx) {
      derbyNotice = "No other active player to pass to — add a bet, tap a skipped player's chip, or Skip to roll new odds.";
      derbyUpdateUI_();
      return;
    }
    derbyRoom.currentIdx = next;
    derbyNotice = "";
    derbyRoomBind_();
    derbyRoomSave_();
    derbyUpdateUI_();
  }
  function derbyRoomToggleSkip_() {
    if (!derbyRoomOn_() || derbyRacing || derbyResult) return;
    derbyRoomStore_();
    const idx = derbyRoom.currentIdx;
    const p = derbyRoom.players[idx];
    if (p.skipped) { p.skipped = false; derbyNotice = ""; derbyRoomBind_(); derbyRoomSave_(); derbyUpdateUI_(); return; }
    // If everyone is already out of chips, skipping everyone would just roll a pointless new
    // round forever — stop and point at loans / Reset stacks instead.
    const minStake = DERBY_CONFIG.stakes[0] || 10;
    const anyOtherActive = derbyRoom.players.some((q, i) => i !== idx && !q.skipped);
    if (!anyOtherActive && derbyRoom.players.every(q => (Number(q.coins) || 0) < minStake && !(q.bets && q.bets.length))) {
      derbyNotice = "Everyone has fewer than " + minStake + " 🐾 — reset stacks or end the room.";
      derbyUpdateUI_();
      return;
    }
    // Skipping is symmetric: anyone can skip (it clears their slip for this round and passes the
    // device on). If that was the last active player, everyone has skipped → no bets to run, so
    // roll a fresh round with new odds (players, stacks and loans are kept).
    p.bets.length = 0;
    p.pickIds.length = 0;
    p.pickBottomIds.length = 0;
    p.skipped = true;
    const anyOther = derbyRoom.players.some((q, i) => i !== idx && !q.skipped);
    if (!anyOther) {
      derbyNewRound_(); // room branch clears skipped/slips, round++, fresh cast/biome/odds
      if (typeof toast === "function") toast("Everyone skipped — new odds rolled!", { ms: 2200 });
      return;
    }
    const next = derbyRoomNextIdx_(idx, true);
    derbyRoom.currentIdx = next;
    derbyNotice = p.name + " skipped this round.";
    derbyRoomBind_();
    derbyRoomSave_();
    derbyUpdateUI_();
  }
  // Auto-skip a broke player's turn: if the active player has no bets and fewer chips than the
  // smallest stake, they can't act, so mark them skipped and move to the next active player.
  // Never skips the last player who can still bet; if nobody can bet, just show a notice so the
  // room doesn't loop into "everyone skipped → new odds" forever.
  function derbyRoomAutoSkipBroke_() {
    if (!derbyRoomOn_() || derbyRacing || derbyResult) return false;
    const minStake = DERBY_CONFIG.stakes[0] || 10;
    const skippedNames = [];
    let changed = false, allBroke = false;
    for (let guard = 0; guard <= derbyRoom.players.length; guard++) {
      const active = derbyRoomActiveP_();
      if (!active || active.skipped) break;
      if (active.bets.length > 0 || (Number(active.coins) || 0) >= minStake) break;
      const otherCapable = derbyRoom.players.some(q =>
        q !== active && !q.skipped && ((Number(q.coins) || 0) >= minStake || (q.bets && q.bets.length > 0)));
      if (!otherCapable) {
        allBroke = true;
        const skippedTxt = skippedNames.length
          ? skippedNames.join(", ") + (skippedNames.length === 1 ? " is" : " are") + " out of chips — skipped. "
          : "";
        derbyNotice = skippedTxt + "Everyone has fewer than " + minStake + " 🐾 — reset stacks or end the room.";
        break;
      }
      active.pickIds.length = 0;
      active.pickBottomIds.length = 0;
      active.skipped = true;
      skippedNames.push(active.name);
      changed = true;
      const next = derbyRoomNextIdx_(derbyRoom.currentIdx, true);
      if (next === derbyRoom.currentIdx) break;
      derbyRoom.currentIdx = next;
    }
    if (skippedNames.length && !allBroke) {
      derbyNotice = skippedNames.join(", ") + (skippedNames.length === 1 ? " is" : " are") +
        " out of chips — skipped. Loan them chips or Reset stacks.";
    }
    if (changed) {
      derbyRoomBind_();
      derbyRoomSave_();
    }
    return changed;
  }
  function derbyRoomArm_(key) {
    if (derbyRoomArmKey === key) {
      derbyRoomArmKey = "";
      if (derbyRoomArmTimer) { clearTimeout(derbyRoomArmTimer); derbyRoomArmTimer = 0; }
      return true;
    }
    derbyRoomArmKey = key;
    if (derbyRoomArmTimer) clearTimeout(derbyRoomArmTimer);
    derbyRoomArmTimer = setTimeout(() => {
      derbyRoomArmTimer = 0;
      derbyRoomArmKey = "";
      derbyRenderRoomModal_();
    }, 2600);
    return false;
  }
  function derbyRoomRemovePlayer_(pid) {
    if (!derbyRoomOn_() || derbyRacing || derbyResult) return false;
    derbyRoomStore_();
    const idx = derbyRoom.players.findIndex(p => p.pid === pid);
    if (idx < 0) return false;
    if (derbyRoom.players.length <= 1) { derbyRoomEnd_(true); return true; }
    const p = derbyRoom.players[idx];
    // Settle what they owe as a borrower from their full stack (slip is cleared); forgive any
    // loans they made as a lender (the borrower keeps those chips).
    const keepLoans = [];
    (Array.isArray(derbyRoom.loans) ? derbyRoom.loans : []).forEach(l => {
      if (l.borrowerPid === pid) {
        const lender = derbyRoom.players.find(q => q.pid === l.lenderPid);
        if (lender) {
          const pay = Math.min(l.amount, Math.max(0, Math.floor(Number(p.coins) || 0)));
          if (pay > 0) { p.coins -= pay; lender.coins += pay; }
        }
        return;
      }
      if (l.lenderPid === pid) return;
      keepLoans.push(l);
    });
    derbyRoom.loans = keepLoans;
    p.bets = [];
    p.pickIds = [];
    p.pickBottomIds = [];
    p.skipped = false;
    derbyRoom.players.splice(idx, 1);
    if (derbyRoom.currentIdx > idx) derbyRoom.currentIdx--;
    else if (derbyRoom.currentIdx >= derbyRoom.players.length) derbyRoom.currentIdx = derbyRoom.players.length - 1;
    if (derbyRoom.currentIdx < 0) derbyRoom.currentIdx = 0;
    derbyRoom.pending = (Array.isArray(derbyRoom.pending) ? derbyRoom.pending : []).filter(x => x && x.pid !== pid);
    derbyNotice = "";
    if (derbyRoom.players.length && derbyRoom.players.every(q => q.skipped)) {
      derbyRoom.currentIdx = 0;
      derbyRoomBind_();
      derbyRoomSave_();
      derbyNewRound_(); // everyone left is skipped → fresh round / odds
    } else {
      derbyRoomBind_();
      derbyRoomSave_();
      derbyUpdateUI_();
    }
    return true;
  }
  function derbyRoomLoanAction_(act, pid) {
    if (!derbyRoomOn_() || derbyRacing || derbyResult) return;
    derbyRoomStore_();
    const players = derbyRoom.players;
    if (!Array.isArray(derbyRoom.loans)) derbyRoom.loans = [];
    if (act === "create") {
      const lenderEl = $("roomLoanLender"), borrowerEl = $("roomLoanBorrower"), amtEl = $("roomLoanAmt");
      const lender = players.find(p => p.pid === (lenderEl ? lenderEl.value : ""));
      const borrower = players.find(p => p.pid === (borrowerEl ? borrowerEl.value : ""));
      const amount = Math.floor(Number(amtEl ? amtEl.value : 0) || 0);
      if (!lender || !borrower) { derbyRoomModalNotice = "Pick a lender and a borrower."; derbyRenderRoomModal_(); return; }
      if (lender.pid === borrower.pid) { derbyRoomModalNotice = "Pick two different players."; derbyRenderRoomModal_(); return; }
      if (derbyRoom.loans.some(l => l.borrowerPid === borrower.pid)) {
        derbyRoomModalNotice = borrower.name + " already has an active loan — settle it first.";
        derbyRenderRoomModal_(); return;
      }
      if (!(amount >= 10)) { derbyRoomModalNotice = "Loan amount must be at least 10 🐾."; derbyRenderRoomModal_(); return; }
      const avail = derbyRoomAvailable_(lender);
      if (amount > avail) {
        derbyRoomModalNotice = lender.name + " only has " + avail + " 🐾 free to lend" +
          (derbyRoomReserved_(lender) > 0 ? " (chips staked on their slip are reserved)." : ".");
        derbyRenderRoomModal_(); return;
      }
      lender.coins -= amount;
      borrower.coins += amount;
      if (borrower.skipped) borrower.skipped = false; // receiving a loan brings them back in
      derbyRoom.loans.push({ lenderPid: lender.pid, borrowerPid: borrower.pid, amount: amount });
      derbyNotice = "";
      derbyRoomModalNotice = lender.name + " lent " + borrower.name + " " + amount + " 🐾.";
    } else if (act === "repay" || act === "call" || act === "kick") {
      const loan = derbyRoom.loans.find(l => l.borrowerPid === pid);
      if (!loan) { derbyRenderRoomModal_(); return; }
      const borrower = players.find(p => p.pid === loan.borrowerPid);
      const lender = players.find(p => p.pid === loan.lenderPid);
      if (!borrower || !lender) { derbyRoom.loans = derbyRoom.loans.filter(l => l !== loan); derbyRoomBind_(); derbyRoomSave_(); derbyRenderRoomModal_(); return; }
      if (act === "kick") {
        if (!derbyRoomArm_("kick:" + pid)) {
          derbyRoomModalNotice = "Tap Kick again to remove " + borrower.name + " — their remaining chips go to " + lender.name + ", unpaid debt is written off.";
          derbyRenderRoomModal_(); return;
        }
        const reclaimed = Math.min(loan.amount, Math.max(0, Math.floor(Number(borrower.coins) || 0)));
        const written = loan.amount - reclaimed;
        derbyRoomRemovePlayer_(pid);
        derbyRoomModalNotice = borrower.name + " was kicked — " + lender.name + " reclaimed " + reclaimed + " 🐾" +
          (written > 0 ? " (shortfall " + written + " 🐾 written off)." : ".");
        derbyRenderRoomModal_();
        derbyRoomModalToTop_();
        return;
      }
      const avail = derbyRoomAvailable_(borrower);
      const pay = Math.min(loan.amount, avail);
      if (pay <= 0) {
        derbyRoomModalNotice = borrower.name + " has no free chips to " + (act === "repay" ? "repay" : "collect") +
          " — chips staked on this round's slip are reserved.";
        derbyRenderRoomModal_(); return;
      }
      borrower.coins -= pay;
      lender.coins += pay;
      loan.amount -= pay;
      derbyNotice = "";
      if (loan.amount <= 0) derbyRoom.loans = derbyRoom.loans.filter(l => l !== loan);
      if (act === "repay") {
        derbyRoomModalNotice = borrower.name + " repaid " + pay + " 🐾 to " + lender.name +
          (loan.amount > 0 ? " — " + loan.amount + " 🐾 still owed." : " — loan cleared.");
      } else {
        derbyRoomModalNotice = lender.name + " called the loan — " + pay + " 🐾 collected from " + borrower.name +
          (loan.amount > 0 ? " — " + loan.amount + " 🐾 short; lender can Kick." : " — loan cleared.");
      }
    } else {
      return;
    }
    derbyRoomBind_();
    derbyRoomSave_();
    derbyUpdateUI_();
    derbyRenderRoomModal_();
    derbyRoomModalToTop_();
  }
  function derbyRoomBarHtml_() {
    const activeIdx = derbyRoom.currentIdx;
    const activeP = derbyRoomActiveP_();
    const chips = derbyRoom.players.map((p, i) => {
      const isActive = i === activeIdx;
      const betTxt = p.bets.length ? " · " + p.bets.length + " bet" + (p.bets.length === 1 ? "" : "s") : "";
      const info = derbyRoomLoanInfo_(derbyRoom.loans, derbyRoom.players, p.pid);
      let loanTxt = "";
      if (info.borrowing) loanTxt += " · owes " + info.borrowing.amount;
      if (info.lending.length) loanTxt += " · owed " + info.lending.reduce((s, x) => s + x.amount, 0);
      return `<button type="button" class="derby-rp${isActive ? " is-active" : ""}${p.skipped ? " is-skipped" : ""}" data-room-player="${i}" aria-pressed="${isActive ? "true" : "false"}" style="--pc:${esc(p.color)}" title="Switch to ${esc(p.name)}${p.skipped ? " (skipped)" : ""}">` +
        `<span class="derby-rp-av" aria-hidden="true">${esc(p.avatar)}</span>` +
        `<span class="derby-rp-txt"><b>${esc(p.name)}</b><small>${Number(p.coins) || 0} 🐾${esc(betTxt)}${esc(loanTxt)}${p.skipped ? " · skipped" : ""}</small></span>` +
      `</button>`;
    }).join("");
    return `<div class="derby-room-strip" role="group" aria-label="Room players">${chips}</div>` +
      `<div class="derby-room-ctrls">` +
        `<span class="derby-room-turn">🎮 <b>${esc(activeP ? activeP.name : "Player")}</b>'s turn — pass the device</span>` +
        `<button type="button" class="derby-room-btn" data-room-pass>Pass ➜</button>` +
        `<button type="button" class="derby-room-btn" data-room-skip>${activeP && activeP.skipped ? "↩ Back in" : "⏭ Skip"}</button>` +
        `<button type="button" class="derby-room-btn" data-room-lb title="Party leaderboard">🏆 Leaderboard</button>` +
        `<button type="button" class="derby-room-btn" data-room-open>⚙ Room</button>` +
      `</div>`;
  }
  function derbyRenderRoomBar_() {
    const bar = $("derbyRoomBar");
    if (!bar) return;
    if (!derbyRoomOn_() || derbyRacing || derbyResult) {
      bar.hidden = true;
      bar.innerHTML = "";
      bar.dataset.sig = "";
      return;
    }
    bar.hidden = false;
    const sig = JSON.stringify([
      derbyRoom.currentIdx,
      derbyRoom.players.map(p => [p.pid, p.name, p.avatar, p.color, p.coins, p.skipped, p.bets.length]),
      (derbyRoom.loans || []).map(l => [l.lenderPid, l.borrowerPid, l.amount])
    ]);
    if (bar.dataset.sig === sig) return;
    bar.dataset.sig = sig;
    bar.innerHTML = derbyRoomBarHtml_();
  }
  // Start a fresh pass & play room from the selected saved profiles. Solo Paw Coins/state are
  // persisted first and left untouched while the room is active.
  function derbyRoomStart_(profileIds) {
    if (derbyRacing) return;
    const wanted = Array.isArray(profileIds) ? profileIds : [];
    const sel = derbyProfiles.filter(p => wanted.indexOf(p.id) >= 0).slice(0, DERBY_ROOM_MAX);
    if (!sel.length) return;
    if (!derbyRoomOn_()) derbySave_(); // save solo state before switching the live coins over
    derbyCloseRoomModal_();
    derbyResultStage = false;
    derbyHideWin_();
    derbyResult = null;
    derbyRace = null;
    const startCoins = derbyRoomClampChips_(derbyRoomChipsDraft, DERBY_ROOM_START_COINS);
    derbyRoom = derbyRoomMake_(sel, startCoins);
    // Give every room player a distinct colour within the room.
    if (derbyRoom) derbyRoom.players.forEach((p, i) => { p.color = (sel[i] && sel[i].color) || DERBY_PLAYER_COLORS[i % DERBY_PLAYER_COLORS.length]; });
    derbyRoomSave_();
    derbyRoomBind_();
    derbyNotice = "";
    derbyNewRound_(); // room branch: clears slips, round 1, rolls cast/biome, binds + updates UI
    if (typeof toast === "function") toast("👥 Room started — " + (derbyRoom ? derbyRoom.players.length : 0) + " players · " + startCoins.toLocaleString("en-MY") + " 🐾 each", { ms: 2400 });
  }
  function derbyRoomResetStacks_() {
    if (!derbyRoomOn_() || derbyRacing || derbyResult) return;
    const start = derbyRoomClampChips_(derbyRoom.startCoins, DERBY_ROOM_START_COINS);
    derbyRoom.startCoins = start;
    derbyRoomStore_();
    derbyRoom.players.forEach(p => { p.coins = start; });
    // Collect outstanding loans from the reset stacks before clearing them: borrower pays from
    // their fresh stack (down to 0), lender receives it, shortfall is written off.
    let collected = 0;
    (Array.isArray(derbyRoom.loans) ? derbyRoom.loans : []).forEach(l => {
      const bor = derbyRoom.players.find(p => p.pid === l.borrowerPid);
      const lender = derbyRoom.players.find(p => p.pid === l.lenderPid);
      if (!bor || !lender) return;
      const take = Math.min(l.amount, bor.coins);
      if (take > 0) { bor.coins -= take; lender.coins += take; collected += take; }
    });
    derbyRoom.loans = [];
    derbyRoom.pending = [];
    derbyRoomBind_();
    derbyRoomSave_();
    derbyNotice = "Stacks reset to " + start.toLocaleString("en-MY") + " 🐾 each." + (collected > 0 ? " Loans collected first." : "");
    derbyRenderRoomModal_();
    derbyUpdateUI_();
  }
  function derbyRoomEnd_(freshSolo) {
    if (!derbyRoomOn_() || derbyRacing) return;
    derbyCloseRoomModal_();
    derbyResultStage = false;
    derbyHideWin_();
    derbyResult = null;
    derbyRace = null;
    derbyRoom.active = false;
    derbyRoomSave_();
    derbyRoom = null;
    derbyRoomChipsDraft = DERBY_ROOM_START_COINS;
    // Restore the solo wallet/stats and start a fresh solo round.
    derbyState = derbyLoad_();
    derbyCommentaryRecent = Array.isArray(derbyState.commRecent) ? derbyState.commRecent.slice(-DERBY_COMM_RECENT_MAX) : [];
    derbyApplyGrant_(derbyState, Date.now());
    derbySave_();
    derbyBets = [];
    derbyPickIds = [];
    derbyPickBottomIds = [];
    derbyNotice = "";
    if (freshSolo !== false) derbyNewRound_();
    derbyPopWallet_();
    if (typeof toast === "function") toast("🚪 Room closed — back to solo Paw Coins", { ms: 2200 });
  }
  // ---- room lobby (saved player profiles + room controls) ----
  function derbyProfileColorForNew_() {
    const used = {};
    derbyProfiles.forEach(p => { used[p.color] = true; });
    for (let i = 0; i < DERBY_PLAYER_COLORS.length; i++) {
      if (!used[DERBY_PLAYER_COLORS[i]]) return DERBY_PLAYER_COLORS[i];
    }
    return DERBY_PLAYER_COLORS[derbyProfiles.length % DERBY_PLAYER_COLORS.length];
  }
  function derbyProfileAvatarForNew_() {
    const used = {};
    derbyProfiles.forEach(p => { used[p.avatar] = true; });
    for (let i = 0; i < DERBY_AVATARS.length; i++) {
      if (!used[DERBY_AVATARS[i]]) return DERBY_AVATARS[i];
    }
    return DERBY_AVATARS[derbyProfiles.length % DERBY_AVATARS.length];
  }
  function derbyRoomSelectedIds_() {
    const ids = Array.isArray(derbyRoomSel) ? derbyRoomSel : [];
    const valid = derbyProfiles.filter(p => ids.indexOf(p.id) >= 0).map(p => p.id);
    derbyRoomSel = valid.slice(0, DERBY_ROOM_MAX);
    return derbyRoomSel;
  }
  function derbyRoomProfileEditorHtml_() {
    if (!derbyRoomEdit) return "";
    const d = derbyRoomDraft || { name: "", avatar: DERBY_AVATARS[0] };
    const isNew = derbyRoomEdit === "new";
    return `<div class="derby-room-editor">` +
      `<div class="derby-room-editor-title">${isNew ? "New player" : "Edit player"}</div>` +
      `<label class="derby-room-field"><span>Name</span><input type="text" id="roomNameInput" maxlength="16" autocomplete="off" placeholder="e.g. Aisyah" value="${esc(d.name || "")}"></label>` +
      `<div class="derby-room-avlabel">Avatar</div>` +
      `<div class="derby-avatar-grid" role="group" aria-label="Pick an avatar">` +
        DERBY_AVATARS.map(a => `<button type="button" class="derby-avatar-btn${d.avatar === a ? " on" : ""}" data-room-avatar="${esc(a)}" aria-pressed="${d.avatar === a ? "true" : "false"}" aria-label="Avatar ${esc(a)}">${esc(a)}</button>`).join("") +
      `</div>` +
      `<div class="modal-actions derby-room-editor-actions">` +
        `<button type="button" class="btn outline" id="roomProfileCancel">Cancel</button>` +
        `<button type="button" class="btn primary" id="roomProfileSave">${isNew ? "Add player" : "Save player"}</button>` +
      `</div>` +
    `</div>`;
  }
  function derbyRoomChipsPickerHtml_(active) {
    const amount = derbyRoomClampChips_(active ? (derbyRoom && derbyRoom.startCoins) : derbyRoomChipsDraft, DERBY_ROOM_START_COINS);
    const isPreset = DERBY_ROOM_CHIP_PRESETS.indexOf(amount) >= 0;
    const label = active ? "Starting chips (for Reset stacks)" : "Starting chips per player";
    const hint = active ? "applies on the next reset" : "100–10,000 · presets or custom";
    return `<div class="derby-room-chips">` +
      `<div class="derby-room-chips-head"><span>${esc(label)}</span><small>${esc(hint)}</small></div>` +
      `<div class="derby-room-chip-row" role="group" aria-label="${esc(label)}">` +
        DERBY_ROOM_CHIP_PRESETS.map(n =>
          `<button type="button" class="derby-room-chip${amount === n ? " on" : ""}" data-room-chips="${n}" aria-pressed="${amount === n ? "true" : "false"}">${n.toLocaleString("en-MY")}</button>`
        ).join("") +
        `<label class="derby-room-chip-custom${isPreset ? "" : " on"}"><span>Custom</span>` +
          `<input type="number" id="roomChipsInput" inputmode="numeric" min="${DERBY_ROOM_CHIPS_MIN}" max="${DERBY_ROOM_CHIPS_MAX}" step="50" value="${amount}" aria-label="Custom starting chips (${DERBY_ROOM_CHIPS_MIN} to ${DERBY_ROOM_CHIPS_MAX})">` +
        `</label>` +
      `</div>` +
    `</div>`;
  }
  function derbyRoomLeaderboardRows_(rows) {
    if (!rows || !rows.length) return `<p class="derby-room-empty">No room races yet — play a round to appear here.</p>`;
    return `<div class="derby-lb-list">` + rows.map(r => {
      const netTxt = (r.netChips > 0 ? "+" : r.netChips < 0 ? "−" : "") + Math.abs(r.netChips);
      const recent = r.recent.map(n => (n > 0 ? "+" : "") + n).join(" · ");
      return `<div class="derby-lb-row" style="--pc:${esc(r.color)}">` +
        `<span class="derby-lb-rank">${r.rank}</span>` +
        `<span class="derby-room-pav" aria-hidden="true">${esc(r.avatar)}</span>` +
        `<span class="derby-room-pname"><b>${esc(r.name)}</b>` +
          `<small>${r.wins}/${r.rounds} round${r.rounds === 1 ? "" : "s"} won · best ${r.bestStack} 🐾</small>` +
          (recent ? `<small class="derby-lb-recent">Last: ${esc(recent)}</small>` : "") +
        `</span>` +
        `<span class="derby-lb-net ${r.netChips > 0 ? "up" : r.netChips < 0 ? "down" : ""}">${esc(netTxt)} 🐾</span>` +
      `</div>`;
    }).join("") + `</div>`;
  }
  function derbyRoomLeaderboardHtml_() {
    const rows = derbyRoomLeaderboard_(derbyRoomStats, derbyProfiles);
    const top = rows[0];
    const summary = top
      ? "🏆 Leaderboard · by net chips · " + top.avatar + " " + top.name + " " + (top.netChips > 0 ? "+" : "") + top.netChips + " 🐾"
      : "🏆 Leaderboard · by net chips";
    return `<details class="derby-room-lb"><summary>${esc(summary)}</summary>${derbyRoomLeaderboardRows_(rows)}</details>`;
  }
  function derbyLeaderboardSheetHtml_() {
    const rows = derbyRoomLeaderboard_(derbyRoomStats, derbyProfiles);
    const top = rows[0];
    const head = top
      ? "🏆 Leaderboard · by net chips · " + top.avatar + " " + top.name + " " + (top.netChips > 0 ? "+" : "") + top.netChips + " 🐾"
      : "🏆 Leaderboard · by net chips";
    return `<p class="derby-lb-sheet-head">${esc(head)}</p>` + derbyRoomLeaderboardRows_(rows);
  }
  function derbyOpenLeaderboardSheet_() {
    const modal = $("derbyLbModal");
    if (!modal || derbyRacing) return;
    const body = $("derbyLbBody");
    if (body) body.innerHTML = derbyLeaderboardSheetHtml_();
    modal.hidden = false;
    modal.scrollTop = 0;
  }
  function derbyCloseLeaderboardSheet_() {
    const modal = $("derbyLbModal");
    if (modal) modal.hidden = true;
  }
  function derbyRoomLoansHtml_() {
    const players = derbyRoom.players;
    const loans = Array.isArray(derbyRoom.loans) ? derbyRoom.loans : [];
    const byPid = {};
    players.forEach(p => { byPid[p.pid] = p; });
    const rows = loans.map(l => {
      const bor = byPid[l.borrowerPid], lender = byPid[l.lenderPid];
      if (!bor || !lender) return "";
      const avail = derbyRoomAvailable_(bor);
      const repay = Math.min(l.amount, avail);
      const canKick = avail < l.amount;
      const kickArmed = derbyRoomArmKey === ("kick:" + bor.pid);
      return `<div class="derby-loan-row" style="--pc:${esc(bor.color)}">` +
        `<span class="derby-room-pav" aria-hidden="true">${esc(bor.avatar)}</span>` +
        `<span class="derby-room-pname"><b>${esc(bor.name)} owes ${esc(lender.name)}</b><small>${l.amount} 🐾 · ${repay > 0 ? repay + " 🐾 free to repay now" : "no free chips (staked slip reserved)"}</small></span>` +
        `<span class="derby-loan-btns">` +
          `<button type="button" class="derby-loan-btn" data-loan-repay="${esc(bor.pid)}"${repay > 0 ? "" : " disabled"} title="Borrower repays as much as free chips allow">Repay${repay > 0 ? " " + repay : ""}</button>` +
          `<button type="button" class="derby-loan-btn" data-loan-call="${esc(bor.pid)}"${repay > 0 ? "" : " disabled"} title="Lender collects as much as the borrower's free chips allow">Call loan</button>` +
          (canKick ? `<button type="button" class="derby-loan-btn danger${kickArmed ? " is-armed" : ""}" data-loan-kick="${esc(bor.pid)}">${kickArmed ? "Confirm kick" : "Kick " + esc(bor.name)}</button>` : "") +
        `</span>` +
      `</div>`;
    }).join("");
    const eligibleBorrowers = players.filter(p => !loans.some(l => l.borrowerPid === p.pid));
    const eligibleLenders = players.filter(p =>
      derbyRoomAvailable_(p) >= 10 && eligibleBorrowers.some(q => q.pid !== p.pid));
    let form = "";
    if (players.length < 2) {
      form = `<p class="derby-room-empty">Loans need at least 2 players.</p>`;
    } else if (eligibleLenders.length && eligibleBorrowers.length) {
      const defLender = eligibleLenders[0];
      const borrowerOrder = eligibleBorrowers.slice().sort((a, b) => (a.pid === defLender.pid ? 1 : 0) - (b.pid === defLender.pid ? 1 : 0));
      const lenderOpts = eligibleLenders.map(p =>
        `<option value="${esc(p.pid)}">${esc(p.avatar + " " + p.name + " · " + derbyRoomAvailable_(p) + " 🐾")}</option>`
      ).join("");
      const borrowerOpts = borrowerOrder.map(p =>
        `<option value="${esc(p.pid)}">${esc(p.avatar + " " + p.name)}</option>`
      ).join("");
      form = `<div class="derby-loan-form">` +
        `<label><span>Lender</span><select id="roomLoanLender">${lenderOpts}</select></label>` +
        `<label><span>Borrower</span><select id="roomLoanBorrower">${borrowerOpts}</select></label>` +
        `<label class="derby-loan-amt-field"><span>Amount</span><input id="roomLoanAmt" type="number" inputmode="numeric" min="10" step="10" placeholder="100"></label>` +
        `<button type="button" class="btn outline" id="roomLoanCreate">🤝 Make loan</button>` +
      `</div>`;
    }
    return `<div class="derby-room-loans">` +
      `<div class="derby-room-sec">🤝 Loans <span>one loan per borrower</span></div>` +
      (rows ? `<div class="derby-loan-list">${rows}</div>` : `<p class="derby-room-empty">No active loans.</p>`) +
      form +
      `<p class="derby-room-note">Auto-repay: a borrower who bets a round repays as much as their stack allows after settlement. A lender can Call loan or, if the borrower can't cover it, Kick them — remaining chips go to the lender and any shortfall is written off.</p>` +
    `</div>`;
  }
  function derbyRoomModalHtml_() {
    if (derbyRoomOn_()) {
      const activeIdx = derbyRoom.currentIdx;
      const start = derbyRoomClampChips_(derbyRoom.startCoins, DERBY_ROOM_START_COINS);
      const rows = derbyRoom.players.map((p, i) => {
        const info = derbyRoomLoanInfo_(derbyRoom.loans, derbyRoom.players, p.pid);
        let loanTxt = "";
        if (info.borrowing) loanTxt += " · owes " + info.borrowing.amount + " to " + info.borrowing.lenderName;
        if (info.lending.length) {
          loanTxt += " · owed " + info.lending.reduce((s, x) => s + x.amount, 0) + " by " +
            info.lending.map(x => x.borrowerName).join(", ");
        }
        const leaveArmed = derbyRoomArmKey === ("leave:" + p.pid);
        return `<div class="derby-room-prow${i === activeIdx ? " is-active" : ""}${p.skipped ? " is-skipped" : ""}" style="--pc:${esc(p.color)}">` +
          `<span class="derby-room-pav" aria-hidden="true">${esc(p.avatar)}</span>` +
          `<span class="derby-room-pname"><b>${esc(p.name)}</b><small>${i === activeIdx ? "Active turn · " : ""}${Number(p.coins) || 0} 🐾${p.bets.length ? " · " + p.bets.length + " bet" + (p.bets.length === 1 ? "" : "s") : ""}${esc(loanTxt)}${p.skipped ? " · skipped" : ""}</small></span>` +
          `<button type="button" class="derby-room-icon derby-room-leave${leaveArmed ? " is-armed" : ""}" data-room-leave="${esc(p.pid)}" aria-label="Leave room: ${esc(p.name)}">${leaveArmed ? "Sure?" : "Leave"}</button>` +
        `</div>`;
      }).join("");
      return `<button type="button" class="derby-profile-close" id="derbyRoomClose" aria-label="Close room">✕</button>` +
        `<div class="derby-room-head"><h3 id="derbyRoomTitle">👥 Pass &amp; play room</h3><p class="derby-room-sub">Round ${Number(derbyRoom.round) || 1} · separate room stacks — your solo Paw Coins are untouched.</p></div>` +
        (derbyRoomModalNotice ? `<p class="derby-room-lmsg" role="status">${esc(derbyRoomModalNotice)}</p>` : "") +
        `<div class="derby-room-plist">${rows}</div>` +
        derbyRoomChipsPickerHtml_(true) +
        derbyRoomLoansHtml_() +
        derbyRoomLeaderboardHtml_() +
        `<div class="derby-room-actions">` +
          `<button type="button" class="btn outline" id="roomResetStacks">♻ Reset stacks to ${start.toLocaleString("en-MY")}</button>` +
          `<button type="button" class="btn outline danger" id="roomEndRoom">🚪 End room</button>` +
          `<button type="button" class="btn outline" id="roomCloseBtn">✕ Close</button>` +
        `</div>` +
        `<p class="derby-room-note">Resetting stacks puts every player back to ${start.toLocaleString("en-MY")} chips (outstanding loans are collected from the reset first). Ending the room closes the session and returns you to solo Paw Coins.</p>`;
    }
    const sel = derbyRoomSelectedIds_();
    const rows = derbyProfiles.map(p => {
      const on = sel.indexOf(p.id) >= 0;
      return `<div class="derby-room-prow${on ? " is-picked" : ""}" style="--pc:${esc(p.color)}">` +
        `<button type="button" class="derby-room-check${on ? " on" : ""}" data-room-sel="${esc(p.id)}" role="checkbox" aria-checked="${on ? "true" : "false"}" aria-label="${on ? "Remove" : "Include"} ${esc(p.name)}">${on ? "✓" : ""}</button>` +
        `<span class="derby-room-pav" aria-hidden="true">${esc(p.avatar)}</span>` +
        `<span class="derby-room-pname"><b>${esc(p.name)}</b><small>Saved player</small></span>` +
        `<button type="button" class="derby-room-icon" data-room-edit="${esc(p.id)}" aria-label="Edit ${esc(p.name)}">✎</button>` +
        `<button type="button" class="derby-room-icon" data-room-del="${esc(p.id)}" aria-label="Delete ${esc(p.name)}">🗑</button>` +
      `</div>`;
    }).join("");
    const editor = derbyRoomProfileEditorHtml_();
    const addBtn = !derbyRoomEdit && derbyProfiles.length < DERBY_ROOM_MAX
      ? `<button type="button" class="btn outline derby-room-add" data-room-add>＋ Add player</button>` : "";
    const startBtn = `<button type="button" class="btn primary derby-room-start" id="roomStartBtn"${sel.length ? "" : " disabled"}>🎲 Start room${sel.length ? " (" + sel.length + ")" : ""}</button>`;
    return `<button type="button" class="derby-profile-close" id="derbyRoomClose" aria-label="Close">✕</button>` +
      `<div class="derby-room-head"><h3 id="derbyRoomTitle">👥 Play with friends</h3><p class="derby-room-sub">Pass the device around. Each player gets their own slip and their own stack of room chips — separate from solo Paw Coins. Up to ${DERBY_ROOM_MAX} players, no internet needed.</p></div>` +
      `<div class="derby-room-sec">Players for this room <span>${sel.length}/${DERBY_ROOM_MAX}</span></div>` +
      (rows ? `<div class="derby-room-plist">${rows}</div>` : `<p class="derby-room-empty">No players saved yet — add your first player below.</p>`) +
      addBtn +
      editor +
      derbyRoomChipsPickerHtml_(false) +
      derbyRoomLeaderboardHtml_() +
      `<div class="derby-room-start-row">${startBtn}</div>` +
      `<div class="derby-room-close-row"><button type="button" class="btn outline" id="roomCloseBtn">✕ Close</button></div>` +
      `<p class="derby-room-note">Tap a player to include or leave them out. Each player bets on their own slip and passes the device; the race runs once for everyone.</p>`;
  }
  function derbyRenderRoomModal_() {
    const body = $("derbyRoomBody");
    if (!body) return;
    body.innerHTML = derbyRoomModalHtml_();
  }
  function derbyRoomModalToTop_() {
    const modal = $("derbyRoomModal");
    if (modal) modal.scrollTop = 0;
  }
  function derbyOpenRoomModal_() {
    const modal = $("derbyRoomModal");
    if (!modal) return;
    if (derbyRacing) return;
    derbyRoomModalNotice = "";
    derbyRoomArmKey = "";
    if (derbyRoomArmTimer) { clearTimeout(derbyRoomArmTimer); derbyRoomArmTimer = 0; }
    if (derbyProfiles.length && !derbyRoomSel) derbyRoomSel = derbyProfiles.map(p => p.id).slice(0, DERBY_ROOM_MAX);
    if (!derbyRoomOn_() && !derbyProfiles.length) {
      derbyRoomEdit = "new";
      derbyRoomDraft = { name: "", avatar: derbyProfileAvatarForNew_() };
    }
    derbyRenderRoomModal_();
    modal.hidden = false;
    modal.scrollTop = 0;
    if (typeof document !== "undefined" && document.documentElement) document.documentElement.classList.add("derby-profile-open");
    const closeBtn = $("derbyRoomClose");
    if (closeBtn) { try { closeBtn.focus({ preventScroll: true }); } catch (e) {} }
  }
  function derbyCloseRoomModal_() {
    const modal = $("derbyRoomModal");
    if (modal) modal.hidden = true;
    if (typeof document !== "undefined" && document.documentElement) document.documentElement.classList.remove("derby-profile-open");
    derbyRoomEdit = null;
    derbyRoomDraft = null;
    derbyRoomModalNotice = "";
    derbyRoomArmKey = "";
    if (derbyRoomArmTimer) { clearTimeout(derbyRoomArmTimer); derbyRoomArmTimer = 0; }
  }
  function derbyRoomReadDraft_() {
    if (!derbyRoomDraft) derbyRoomDraft = { name: "", avatar: derbyProfileAvatarForNew_() };
    const inp = $("roomNameInput");
    if (inp) derbyRoomDraft.name = String(inp.value || "").slice(0, 16);
  }
  function derbyRoomApplyChips_(value) {
    derbyRoomReadDraft_();
    if (derbyRoomOn_()) {
      if (derbyRacing || derbyResult) return;
      const n = derbyRoomClampChips_(value, derbyRoom.startCoins);
      derbyRoom.startCoins = n;
      derbyRoomSave_();
      derbyUpdateUI_();
    } else {
      derbyRoomChipsDraft = derbyRoomClampChips_(value, derbyRoomChipsDraft);
    }
    derbyRenderRoomModal_();
  }
  function derbyRoomLobbyAction_(act, id) {
    if (act === "chips") {
      derbyRoomApplyChips_(id);
    } else if (act === "chips-custom") {
      const inp = $("roomChipsInput");
      derbyRoomApplyChips_(inp ? inp.value : "");
    } else if (act === "sel") {
      const sel = derbyRoomSelectedIds_();
      const at = sel.indexOf(id);
      if (at >= 0) sel.splice(at, 1);
      else if (sel.length < DERBY_ROOM_MAX) sel.push(id);
      derbyRoomSel = sel;
      derbyRenderRoomModal_();
    } else if (act === "edit") {
      const p = derbyProfiles.find(x => x.id === id);
      if (!p) return;
      derbyRoomEdit = id;
      derbyRoomDraft = { name: p.name, avatar: p.avatar };
      derbyRenderRoomModal_();
      const inp = $("roomNameInput"); if (inp) { try { inp.focus(); } catch (e) {} }
    } else if (act === "del") {
      derbyProfiles = derbyProfiles.filter(x => x.id !== id);
      derbyRoomSel = (Array.isArray(derbyRoomSel) ? derbyRoomSel : []).filter(x => x !== id);
      if (derbyRoomEdit === id) { derbyRoomEdit = null; derbyRoomDraft = null; }
      derbyProfilesSave_();
      if (derbyRoomStats && derbyRoomStats[id]) { delete derbyRoomStats[id]; derbyRoomStatsSave_(); }
      derbyRenderRoomModal_();
    } else if (act === "add") {
      derbyRoomEdit = "new";
      derbyRoomDraft = { name: "", avatar: derbyProfileAvatarForNew_() };
      derbyRenderRoomModal_();
      const inp = $("roomNameInput"); if (inp) { try { inp.focus(); } catch (e) {} }
    } else if (act === "avatar") {
      derbyRoomReadDraft_();
      derbyRoomDraft.avatar = id;
      derbyRenderRoomModal_();
    } else if (act === "save") {
      derbyRoomReadDraft_();
      const name = String((derbyRoomDraft && derbyRoomDraft.name) || "").trim().slice(0, 16);
      if (!name) {
        const inp = $("roomNameInput");
        if (inp) { if (typeof fxClass_ === "function") fxClass_(inp, "derby-board-nudge", 520); try { inp.focus(); } catch (e) {} }
        return;
      }
      const avatar = (derbyRoomDraft && derbyRoomDraft.avatar) || derbyProfileAvatarForNew_();
      if (derbyRoomEdit === "new") {
        if (derbyProfiles.length >= DERBY_ROOM_MAX) return;
        let nid = "u" + Date.now().toString(36);
        while (derbyProfiles.some(p => p.id === nid)) nid += "x";
        derbyProfiles.push({ id: nid, name: name, avatar: avatar, color: derbyProfileColorForNew_() });
        derbyRoomSel = derbyRoomSelectedIds_();
        if (derbyRoomSel.length < DERBY_ROOM_MAX) derbyRoomSel.push(nid);
      } else {
        const p = derbyProfiles.find(x => x.id === derbyRoomEdit);
        if (p) { p.name = name; p.avatar = avatar; }
      }
      derbyProfilesSave_();
      derbyRoomEdit = null;
      derbyRoomDraft = null;
      derbyRenderRoomModal_();
    } else if (act === "cancel") {
      derbyRoomEdit = null;
      derbyRoomDraft = null;
      derbyRenderRoomModal_();
    } else if (act === "start") {
      derbyRoomStart_(derbyRoomSelectedIds_());
    } else if (act === "reset") {
      derbyRoomResetStacks_();
    } else if (act === "end") {
      if (derbyRoomOn_() && !derbyRacing) derbyRoomEnd_(true);
    }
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
  // Scrolling ticker for the Last 5 winners bar: two identical copies loop seamlessly; duration
  // scales with the text length so longer histories scroll at a readable pace.
  function derbyHistoryTickerHtml_() {
    const h = derbyState && derbyState.history ? derbyState.history : [];
    if (!h.length) return esc("Last 5 winners: —");
    const txt = "Last 5 winners: " + h.join("  •  ");
    const dur = Math.max(14, Math.min(34, txt.length * 0.22)).toFixed(1);
    return `<span class="derby-ticker" style="--ticker-dur:${dur}s"><span class="derby-ticker-track">` +
      `<span class="derby-ticker-copy">${esc(txt)}</span>` +
      `<span class="derby-ticker-copy" aria-hidden="true">${esc(txt)}</span>` +
      `</span></span>`;
  }
  // Hand-painted racer portraits (assets/derby/<id>.jpg). Every <img> falls back to the inline
  // species silhouette behind it if the file is missing or fails to load.
  function derbyPortraitSrc_(h) {
    return h && h.id ? "assets/derby/" + encodeURIComponent(h.id) + ".jpg" : "";
  }
  function derbyPortraitImg_(h, cls) {
    return `<img class="${cls}" src="${esc(derbyPortraitSrc_(h))}" alt="" decoding="async" onerror="this.remove()">`;
  }
  function derbyCast_() {
    return derbyCastOrder && derbyCastOrder.length ? derbyCastOrder : DERBY_CONFIG.horses;
  }
  function derbyCastHorse_(id, cast) {
    const list = cast || derbyCast_();
    return list.find(h => h.id === id) || null;
  }
  // Resolve a tap-order pick list against the current cast (two distinct valid ids), or null.
  function derbyPairFromIds_(cast, rawIds) {
    const list = cast || derbyCast_();
    const ids = [];
    (rawIds || []).forEach(id => { if (ids.indexOf(id) < 0 && derbyCastHorse_(id, list)) ids.push(id); });
    if (ids.length < 2) return null;
    const a = derbyCastHorse_(ids[0], list), b = derbyCastHorse_(ids[1], list);
    const p = derbyPairByKey_(list, derbyPairKey_(list, a, b));
    if (!p) return null;
    return { key: p.key, a: p.a, b: p.b, ids: [p.a.id, p.b.id], pickIds: ids };
  }
  function derbyCurrentPair_(cast) {
    return derbyPairFromIds_(cast, derbyPickIds);
  }
  function derbyCurrentBottomPair_(cast) {
    return derbyPairFromIds_(cast, derbyPickBottomIds);
  }
  // The active market's complete pick resolved against the current cast, or null.
  function derbyActivePair_(cast) {
    return derbyMarket === "bottom" ? derbyCurrentBottomPair_(cast) : derbyCurrentPair_(cast);
  }
  // The active market's raw tap-order pick list (live array).
  function derbyPickList_() {
    return derbyMarket === "bottom" ? derbyPickBottomIds : derbyPickIds;
  }
  function derbyCalloutWinnerHtml_(h, prefix, cast) {
    const list = cast || derbyCast_();
    const num = derbyHorseNum_(list, h);
    const label = (prefix || "") + num + " " + (h.icon || "") + " " + h.name + " wins";
    return `<img class="derby-callout-pic" src="${esc(derbyPortraitSrc_(h))}" alt="" onerror="this.remove()"><span>${esc(label)}</span>`;
  }

  // Track-biome modifier badge for a runner on the current biome: ▲ boosted / ▼ hampered / null.
  function derbyModBadge_(h, biome) {
    const m = derbyBiomeMod_(h, biome == null ? derbyBiome : biome);
    if (m > 1.0001) return { dir: "up", arrow: "▲", pct: "+" + Math.round((m - 1) * 100) + "%" };
    if (m < 0.9999) return { dir: "down", arrow: "▼", pct: "−" + Math.round((1 - m) * 100) + "%" };
    return null;
  }
  function derbyBiomeModHtml_(h, cls) {
    const b = derbyModBadge_(h);
    if (!b) return "";
    return `<span class="${cls} ${cls}-${b.dir}" title="${esc(h.name)} is ${b.dir === "up" ? "boosted" : "hampered"} ${esc(b.pct)} on this track" aria-hidden="true">${b.arrow}</span>`;
  }
  function derbyBiomeChipHtml_() {
    const B = derbyBiome_(derbyBiome);
    const cast = derbyCast_();
    const boosted = [], hampered = [];
    cast.forEach(h => {
      const b = derbyModBadge_(h);
      if (!b) return;
      const label = `${esc(h.icon || "")} ${esc(h.name)} ${esc(b.pct)}`;
      if (b.dir === "up") boosted.push(label); else hampered.push(label);
    });
    const prof = derbyBiomeEventProfile_(derbyBiome);
    const cleanPct = Math.round(prof.cleanChance * 100);
    const risk = B.hazard
      ? `<span class="derby-biome-hazard">⚠ ${esc(B.hazard)} likely</span>`
      : `<span class="derby-biome-safe">☀ Safest track</span>`;
    return `<span class="derby-biome-tag"><span class="derby-biome-ico" aria-hidden="true">${B.icon}</span>` +
      `<span class="derby-biome-name">${esc(B.name)} track</span></span>` +
      `<span class="derby-biome-mods">` +
        (boosted.length ? `<span class="derby-biome-up">▲ ${boosted.join(" · ")}</span>` : "") +
        (hampered.length ? `<span class="derby-biome-down">▼ ${hampered.join(" · ")}</span>` : "") +
        (!boosted.length && !hampered.length ? `<span class="derby-biome-flat">No biome modifiers</span>` : "") +
      `</span>` +
      `<span class="derby-biome-risk">${risk}<span class="derby-biome-clean">${cleanPct}% clean</span></span>`;
  }
  // The character roster is the primary picker: every racer as a photo + name + current number.
  function derbyBuildRoster_() {
    const box = $("derbyRoster");
    if (!box) return;
    const cast = derbyCast_();
    box.innerHTML = cast.map((h, i) => {
      const num = i + 1;
      const vars = `--c:${esc(h.color)};--c2:${esc(h.accent || "#ffffff")};--c3:${esc(h.detail || "#333333")};--ink:${esc(derbyInkFor_(h.color))}`;
      const badge = derbyModBadge_(h);
      const modTxt = badge ? (badge.dir === "up" ? " · boosted " : " · hampered ") + badge.pct + " on this track" : "";
      return `<div class="derby-roster-col">` +
        `<button type="button" class="derby-profile-btn" data-profile="${esc(h.id)}" aria-label="View ${esc(h.name)}'s profile" title="View ${esc(h.name)}'s profile">Profile</button>` +
        `<button type="button" class="derby-roster-card" data-roster-pick="${esc(h.id)}" aria-pressed="false"` +
        ` aria-label="${esc(h.name)} the ${esc(h.speciesName)}, number ${num}${esc(modTxt)}" title="${esc(h.name)} · ${esc(h.speciesName)}${esc(modTxt)}" style="${vars}">` +
        `<span class="derby-roster-pic"><span class="derby-roster-face">${derbyPortraitImg_(h, "derby-roster-img")}${derbyMiniSvg_(h, true)}</span>` +
        `<span class="derby-roster-num">${num}</span></span>` +
        `${derbyBiomeModHtml_(h, "derby-mod")}` +
        `<span class="derby-roster-mark" aria-hidden="true">✓</span></button></div>`;
    }).join("");
  }
  // Move each runner (and its progress dot) to the lane / number its racer got in the new cast.
  function derbySyncTrackCast_() {
    const cast = derbyCast_();
    cast.forEach((h, i) => {
      const el = document.querySelector('.derby-runner[data-runner="' + h.id + '"]');
      if (el) {
        el.style.top = derbyLaneTop_(i) + "px";
        el.style.setProperty("--depth", derbyLaneDepth_(i));
        el.style.zIndex = String(10 + i);
        el.style.setProperty("--d", (i * -0.06).toFixed(2) + "s");
        el.style.setProperty("--fid", (i * 0.37).toFixed(2) + "s");
        const num = el.querySelector(".derby-num");
        if (num) num.textContent = String(i + 1);
      }
      const dot = document.querySelector('.derby-prog-dot[data-prog-dot="' + h.id + '"]');
      if (dot) {
        const pn = dot.querySelector(".derby-prog-num");
        if (pn) pn.textContent = String(i + 1);
      }
    });
  }

  // ---- bet slip helpers ----
  function derbyBetId_(market, key) {
    return (market === "bottom" ? "bottom" : "pair") + ":" + key;
  }
  function derbyTotalStake_() {
    return derbyBets.reduce((s, b) => s + Math.max(0, Number(b.stake) || 0), 0);
  }
  function derbyBetsStake_(bets) {
    return (Array.isArray(bets) ? bets : []).reduce((s, b) => s + Math.max(0, Number(b.stake) || 0), 0);
  }
  // What the race CTA needs to know: solo uses the single slip, a room pools every non-skipped
  // player's slip (each player's own stake is still validated against their own stack).
  function derbySlipSummary_() {
    if (derbyRoomOn_()) {
      let count = 0, stake = 0, ok = true;
      const pending = [];
      derbyRoom.players.forEach(p => {
        if (p.skipped) return;
        const st = derbyBetsStake_(p.bets);
        count += p.bets.length;
        stake += st;
        if (st > p.coins) ok = false;
        if (!p.bets.length) pending.push(p.name);
      });
      // Every player must resolve their turn: place at least one bet, or Skip. Start unlocks only
      // once nobody is pending and at least one bet exists.
      return {
        room: true, hasBets: count > 0, count: count, stake: stake, pending: pending,
        canRace: count > 0 && stake > 0 && ok && pending.length === 0
      };
    }
    const count = derbyBets.length;
    const stake = derbyTotalStake_();
    return { room: false, hasBets: count > 0, count: count, stake: stake, pending: [], canRace: count > 0 && stake > 0 && stake <= derbyState.coins };
  }
  function derbyBetReturn_(bet) {
    const shown = derbyDisplayOdds_(Number(bet && bet.oddsRaw) || 0);
    const stake = Math.max(0, Number(bet && bet.stake) || 0);
    return Math.max(0, Math.round(stake * shown));
  }
  function derbyFindBet_(id) {
    for (let i = 0; i < derbyBets.length; i++) if (derbyBets[i].id === id) return derbyBets[i];
    return null;
  }
  function derbyAddBet_(market, pair) {
    if (!pair || !derbyState) return false;
    const mk = market === "bottom" ? "bottom" : "pair";
    const id = derbyBetId_(mk, pair.key);
    if (derbyFindBet_(id)) {
      derbyNotice = "That pair is already in the bet slip.";
      return false;
    }
    const stake = Math.max(10, Math.floor(Number(derbyDefaultBet) || 10));
    if (derbyTotalStake_() + stake > derbyState.coins) {
      derbyNotice = "Not enough Paw Coins for that bet — lower the default bet or remove a row.";
      return false;
    }
    const cast = derbyCast_();
    const a = pair.a, b = pair.b;
    const oddsRaw = mk === "bottom"
      ? derbyBottom2Odds_(cast, a, b, DERBY_CONFIG.rtp, derbyForm, derbyBiome)
      : derbyPairOdds_(cast, a, b, DERBY_CONFIG.rtp, derbyForm, derbyBiome);
    if (!(oddsRaw > 0)) {
      derbyNotice = "That selection isn't available on this track.";
      return false;
    }
    derbyBets.push({ id: id, market: mk, key: pair.key, aId: a.id, bId: b.id, stake: stake, oddsRaw: oddsRaw });
    // Placing a bet resolves the player's turn in a room (and brings a skipped player back in).
    if (derbyRoomOn_()) {
      const ap = derbyRoomActiveP_();
      if (ap && ap.skipped) ap.skipped = false;
    }
    derbyNotice = "";
    return true;
  }
  function derbyDeleteBet_(id) {
    const at = derbyBets.findIndex(b => b.id === id);
    if (at < 0) return false;
    derbyBets.splice(at, 1);
    derbyNotice = "";
    return true;
  }
  function derbyAdjustBet_(id, delta) {
    if (derbyRacing || derbyResult) return false;
    const bet = derbyFindBet_(id);
    const d = Math.round(Number(delta) || 0);
    if (!bet || !d) return false;
    const next = Math.max(10, Math.round(Number(bet.stake) || 0) + d);
    if (next === bet.stake) return false;
    if (next > bet.stake && derbyTotalStake_() + (next - bet.stake) > derbyState.coins) {
      derbyNotice = "Not enough Paw Coins for a bigger stake.";
      return false;
    }
    bet.stake = next;
    derbyNotice = "";
    return true;
  }
  // Two racers picked on the roster complete a pair: add it to the slip and clear the selection.
  function derbyToggleRacer_(id) {
    if (derbyRacing || derbyResult) return;
    const cast = derbyCast_();
    if (!derbyCastHorse_(id, cast)) return;
    const arr = derbyPickList_();
    const at = arr.indexOf(id);
    if (at >= 0) { arr.splice(at, 1); derbyNotice = ""; derbyUpdateUI_(); return; }
    arr.push(id);
    if (arr.length >= 2) {
      const pair = derbyActivePair_(cast);
      if (pair) {
        const idKey = derbyBetId_(derbyMarket, pair.key);
        if (derbyFindBet_(idKey)) {
          // Already in the slip: don't add, keep the first racer selected so another partner
          // can be chosen, and buzz the phone as feedback.
          arr.pop();
          derbyNotice = "That pair is already in the bet slip — pick another racer.";
          if (typeof navigator !== "undefined" && navigator.vibrate) {
            try { navigator.vibrate([20]); } catch (e) {}
          }
        } else if (!derbyAddBet_(derbyMarket, pair)) {
          arr.pop(); // couldn't afford / unavailable: keep the first racer selected
        } else {
          arr.length = 0;
        }
      }
    } else {
      derbyNotice = "";
    }
    derbyUpdateUI_();
  }
  function derbyHasPick_() {
    return !!derbyActivePair_(derbyCast_());
  }
  // Active market's bet resolved against the current cast, or null when it has no complete pick.
  function derbyActiveBet_(cast) {
    const list = cast || derbyCast_();
    const cur = derbyActivePair_(list);
    if (!cur) return null;
    return { market: derbyMarket, key: cur.key, a: cur.a, b: cur.b, ids: cur.ids, pickIds: cur.pickIds };
  }

  // ---- bet slip rendering ----
  function derbySlipRowHtml_(bet, cast, busy, outcomeById) {
    const a = derbyCastHorse_(bet.aId, cast), b = derbyCastHorse_(bet.bId, cast);
    const an = a ? derbyHorseNum_(cast, a) : "?";
    const bn = b ? derbyHorseNum_(cast, b) : "?";
    const pairTxt = an + "-" + bn;
    const names = (a ? a.name : "?") + " & " + (b ? b.name : "?");
    const emojis = ((a && a.icon) || "") + ((b && b.icon) || "");
    const oddsTxt = derbyOddsText_(Number(bet.oddsRaw) || 0);
    const out = outcomeById ? outcomeById[bet.id] : null;
    const coins = derbyState ? derbyState.coins : 0;
    const decDisabled = busy || bet.stake <= 10;
    const incDisabled = busy || derbyTotalStake_() + 10 > coins;
    let statusHtml = "";
    if (out) {
      const label = out.won ? "✓ Won +" + out.net : out.push ? "↩ Push — stake back" : "✗ Lost";
      statusHtml = `<span class="derby-slip-status ${out.won ? "won" : out.push ? "push" : "lost"}">${esc(label)}</span>`;
    } else if (busy) {
      statusHtml = `<span class="derby-slip-status running">Running…</span>`;
    }
    const controls = busy ? "" :
      `<span class="derby-slip-step">` +
        `<button type="button" class="derby-step-btn" data-bet-dec="${esc(bet.id)}" aria-label="Decrease stake on ${esc(pairTxt)}"${decDisabled ? " disabled" : ""}>−</button>` +
        `<span class="derby-slip-stake">${bet.stake}</span>` +
        `<button type="button" class="derby-step-btn" data-bet-inc="${esc(bet.id)}" aria-label="Increase stake on ${esc(pairTxt)}"${incDisabled ? " disabled" : ""}>+</button>` +
      `</span>` +
      `<button type="button" class="derby-slip-del" data-bet-del="${esc(bet.id)}" aria-label="Remove bet ${esc(pairTxt)}">×</button>`;
    const payoutTxt = out ? (out.payout > 0 ? out.payout : 0) : derbyBetReturn_(bet);
    const rowState = out ? (out.won ? " is-won" : out.push ? " is-push" : " is-lost") : (busy ? " is-running" : "");
    return `<div class="derby-slip-row${rowState}" data-bet-id="${esc(bet.id)}" title="${esc(names)}">` +
      `<div class="derby-slip-main">` +
        `<span class="derby-slip-tag">${bet.market === "bottom" ? "🐢 Last 2" : "⭐ Top 2"}</span>` +
        `<span class="derby-slip-pair">${esc(pairTxt)}</span>` +
        `<span class="derby-slip-names" aria-hidden="true">${esc(emojis)}</span>` +
        `<span class="derby-slip-odds">${esc(oddsTxt)}</span>` +
        controls +
      `</div>` +
      `<div class="derby-slip-sub">` +
        `<span class="derby-slip-ret">Return ${payoutTxt} 🐾</span>` +
        statusHtml +
      `</div>` +
    `</div>`;
  }
  function derbySlipSig_(cast, busy, displayBets) {
    const coinsNow = derbyState ? derbyState.coins : 0;
    return [
      busy ? "b" : "i", coinsNow,
      cast.map(h => h.id).join(","),
      displayBets.map(b => b.id + ":" + b.stake + ":" + (Number(b.oddsRaw) || 0) + ":" + b.aId + ":" + b.bId).join("|"),
      derbyResult && Array.isArray(derbyResult.bets)
        ? derbyResult.bets.map(r => r.id + ":" + (r.won ? "w" : r.push ? "p" : "l") + ":" + r.payout).join("|") : ""
    ].join("~");
  }
  function derbySlipLiveBets_() {
    // Mid-race and in the result the slip shows the snapshot of bets that were placed.
    if ((derbyRacing || derbyResult) && derbyRace && Array.isArray(derbyRace.bets) && derbyRace.bets.length) return derbyRace.bets;
    return derbyBets;
  }
  function derbyRenderSlip_() {
    const slipEl = $("derbySlip");
    if (!slipEl) return;
    const cast = derbyCast_();
    const busy = derbyRacing || !!derbyResult;
    const displayBets = derbySlipLiveBets_();
    const n = displayBets.length;
    const outcomeById = {};
    if (derbyResult && Array.isArray(derbyResult.bets)) {
      derbyResult.bets.forEach(r => { outcomeById[r.id] = r; });
    }
    const countEl = $("derbySlipCount");
    if (countEl) countEl.textContent = String(n);
    const totalsEl = $("derbySlipTotals");
    if (totalsEl) {
      if (derbyResult) {
        const st = Number(derbyResult.totalStake != null ? derbyResult.totalStake : derbyResult.stake) || 0;
        const pay = Number(derbyResult.totalPayout != null ? derbyResult.totalPayout : derbyResult.payout) || 0;
        const net = Number(derbyResult.net) || 0;
        const netTxt = net > 0 ? "Profit +" + net + " 🐾" : net < 0 ? "Lost " + Math.abs(net) + " 🐾" : "Stake back";
        totalsEl.textContent = "Stake " + st + " · Returned " + pay + " 🐾 · " + netTxt;
      } else if (!n) {
        totalsEl.textContent = "Tap a pair to add a bet";
      } else {
        const totStake = displayBets.reduce((s, b) => s + (Number(b.stake) || 0), 0);
        const totRet = displayBets.reduce((s, b) => s + derbyBetReturn_(b), 0);
        totalsEl.textContent = "Stake " + totStake + " 🐾 · Return up to " + totRet + " 🐾";
      }
    }
    const emptyEl = $("derbySlipEmpty");
    if (emptyEl) emptyEl.hidden = n > 0;
    const rowsEl = $("derbySlipRows");
    if (rowsEl) {
      // Only rebuild rows when something actually changed, so the 1s tick never interrupts a
      // press-and-hold stepper or a tap in progress.
      const sig = derbySlipSig_(cast, busy, displayBets);
      if (rowsEl.dataset.sig !== sig) {
        rowsEl.dataset.sig = sig;
        rowsEl.innerHTML = displayBets.map(b => derbySlipRowHtml_(b, cast, busy, outcomeById)).join("");
      }
    }
    slipEl.classList.toggle("open", derbySlipOpen);
    slipEl.classList.toggle("has-bets", n > 0);
    slipEl.classList.toggle("is-busy", busy);
    const toggleEl = $("derbySlipToggle");
    if (toggleEl) toggleEl.setAttribute("aria-expanded", derbySlipOpen ? "true" : "false");
    const chevTxt = $("derbySlipChevTxt");
    if (chevTxt) chevTxt.textContent = derbySlipOpen ? "Collapse" : "Expand";
    const bodyEl = $("derbySlipBody");
    if (bodyEl) bodyEl.hidden = !derbySlipOpen;
  }
  function derbySyncSlipTotalsDom_() {
    if (!derbyState || derbyRacing || derbyResult) return;
    const totalsEl = $("derbySlipTotals");
    if (!totalsEl) return;
    const n = derbyBets.length;
    const countEl = $("derbySlipCount");
    if (countEl) countEl.textContent = String(n);
    if (!n) { totalsEl.textContent = "Tap a pair to add a bet"; return; }
    const totStake = derbyTotalStake_();
    const totRet = derbyBets.reduce((s, b) => s + derbyBetReturn_(b), 0);
    totalsEl.textContent = "Stake " + totStake + " 🐾 · Return up to " + totRet + " 🐾";
  }
  // Update one row's stake/return/stepper states in place (so press-and-hold steppers survive).
  function derbyRefreshSlipRow_(bet) {
    if (!bet) return;
    const rows = document.querySelectorAll("#derbySlipRows .derby-slip-row");
    let row = null;
    for (let i = 0; i < rows.length; i++) if (rows[i].dataset.betId === bet.id) { row = rows[i]; break; }
    if (row) {
      const stakeEl = row.querySelector(".derby-slip-stake");
      if (stakeEl) stakeEl.textContent = String(bet.stake);
      const retEl = row.querySelector(".derby-slip-ret");
      if (retEl) retEl.textContent = "Return " + derbyBetReturn_(bet) + " 🐾";
      const dec = row.querySelector("[data-bet-dec]");
      if (dec) dec.disabled = bet.stake <= 10;
      const inc = row.querySelector("[data-bet-inc]");
      if (inc) inc.disabled = derbyTotalStake_() + 10 > (derbyState ? derbyState.coins : 0);
    }
    const rowsElNow = $("derbySlipRows");
    if (rowsElNow) rowsElNow.dataset.sig = derbySlipSig_(derbyCast_(), derbyRacing || !!derbyResult, derbySlipLiveBets_());
    derbySyncSlipTotalsDom_();
    derbyUpdateSlipCta_();
    const msgEl = $("derbyMsg");
    const sumNow = derbySlipSummary_();
    if (msgEl && !derbyNotice && sumNow.hasBets && derbyBetsStake_(derbyBets) <= (derbyState ? derbyState.coins : 0)) {
      msgEl.textContent = sumNow.room
        ? ((sumNow.pending || []).length
            ? "Waiting for " + sumNow.pending.join(", ") + " to bet or skip before the race can start."
            : "Ready — " + sumNow.count + " bet" + (sumNow.count === 1 ? "" : "s") + " in the room · total stake " + sumNow.stake + " 🐾. Tap Start Race to run.")
        : "Ready — " + derbyBets.length + " bet" + (derbyBets.length === 1 ? "" : "s") + " · stake " + sumNow.stake + " 🐾. Tap Start Race to run.";
    }
  }
  // Keep the Start Race CTA and message in sync after a stepper change, without a full re-render.
  function derbyUpdateSlipCta_() {
    if (!derbyState) return;
    const sum = derbySlipSummary_();
    const hasBets = sum.hasBets;
    const totalStake = sum.stake;
    const canRace = sum.canRace;
    const activeP = derbyRoomOn_() ? derbyRoomActiveP_() : null;
    const pendingNames = sum.pending || [];
    const btn = $("derbyRaceBtn");
    if (btn && !derbyRacing && !derbyResult) {
      btn.disabled = hasBets ? !canRace : (sum.room ? true : derbyState.coins < DERBY_CONFIG.stakes[0]);
      btn.classList.toggle("invite", canRace);
      btn.classList.toggle("place", !hasBets);
      const label = $("derbyCtaLabel");
      if (label) label.textContent = hasBets ? "🏁 Start Race" : "🎯 Pick a Bet";
      const sub = $("derbyCtaSub");
      if (sub) {
        sub.textContent = hasBets
          ? (pendingNames.length
              ? "Waiting for " + pendingNames.join(", ") + " to bet or skip"
              : sum.count + " bet" + (sum.count === 1 ? "" : "s") + " · " + totalStake + " 🐾")
          : "Tap a pair to add";
        sub.hidden = false;
      }
    }
    const gateEl = $("derbyStart");
    if (gateEl) {
      gateEl.classList.toggle("invite", canRace);
      gateEl.classList.toggle("place", !hasBets);
      const art = gateEl.querySelector(".gate-art");
      if (art) art.classList.toggle("is-armed", canRace);
    }
  }

  function derbyBuildBoard_() {
    const board = $("derbyBoard");
    if (!board) return;
    const horses = derbyCast_();
    const n = horses.length;
    const isBottom = derbyMarket === "bottom";
    board.className = "derby-board";
    board.setAttribute("aria-label", isBottom ? "Odds board — pick the last two" : "Odds board — pick a pair");
    const hdr = num => {
      const h = horses[num - 1];
      const badge = derbyModBadge_(h);
      const modTxt = badge ? " · " + (badge.dir === "up" ? "boosted " : "hampered ") + badge.pct + " on this track" : "";
      return `<span class="derby-hdr" data-hdr="${num}" data-hdr-id="${esc(h.id)}" style="--c:${esc(h.color)};--ink:${esc(derbyInkFor_(h.color))}" title="${esc(h.name)} · ${esc(h.speciesName)}${esc(modTxt)}">` +
        `<span class="derby-hdr-ico" aria-hidden="true"><span class="derby-pic-wrap">${derbyPortraitImg_(h, "derby-pic")}${derbyMiniSvg_(h, true)}</span></span><span class="derby-hdr-num">${num}</span>${derbyBiomeModHtml_(h, "derby-hdr-mod")}</span>`;
    };
    let html = '<span class="derby-corner" aria-hidden="true"></span>';
    for (let j = n; j >= 2; j--) html += hdr(j);
    for (let i = 1; i <= n - 1; i++) {
      html += hdr(i);
      for (let j = n; j >= 2; j--) {
        if (j > i) {
          const a = horses[i - 1], b = horses[j - 1];
          const key = i + "-" + j;
          const odds = isBottom
            ? derbyBottom2Odds_(horses, a, b, DERBY_CONFIG.rtp, derbyForm, derbyBiome)
            : derbyPairOdds_(horses, a, b, DERBY_CONFIG.rtp, derbyForm, derbyBiome);
          const txt = derbyOddsText_(odds);
          const tier = derbyOddsTier_(derbyDisplayOdds_(odds));
          const finishTxt = isBottom ? "to finish last & 2nd last" : "";
          html += `<button type="button" class="derby-cell tier-${tier}" data-pick="${key}" aria-pressed="false"` +
            ` aria-label="${esc(a.name)} the ${esc(a.speciesName)} and ${esc(b.name)} the ${esc(b.speciesName)}${finishTxt ? " " + finishTxt : ""}, returns ${txt.replace("×", " times")}"` +
            ` title="${esc(a.name)} ${esc(a.icon || "")} + ${esc(b.name)} ${esc(b.icon || "")}${finishTxt ? " " + finishTxt : ""} — returns ${txt}">` +
            `<span class="derby-cell-odds">${txt}</span><span class="derby-cell-pair">${i}-${j}</span></button>`;
        } else {
          html += '<span class="derby-blank" aria-hidden="true"></span>';
        }
      }
    }
    board.innerHTML = html;
    board.classList.remove("has-pick");
  }

  // ======================= straight close-up scene =======================
  // Subtle camera pass for the side-scroller: mid-race the whole world leans gently into a
  // left-then-right bend over a small crest, then settles straight again before the photo finish.
  // Returns lean (deg), lift (px) and the overscan zoom that keeps the rotated corners covered.
  function derbyCamPose_(camP) {
    const u = (Math.max(0, Math.min(1, camP)) - 0.45) / 0.40;
    if (!(u > 0 && u < 1)) return { r: 0, y: 0, s: 1 };
    const env = Math.sin(u * Math.PI);
    return {
      r: env * Math.sin(u * Math.PI * 2) * 1.2,
      y: -env * 2,
      s: 1 + env * 0.07
    };
  }
  function derbyGeometry_() {
    const track = $("derbyTrack");
    const rawW = track && track.clientWidth ? track.clientWidth : 340;
    const W = Math.max(120, rawW / (derbyZoom || 1));
    // Track distance scales with the race duration so the on-screen running speed (and the
    // distance-locked sprite cadence) stays the same as when a race was 16s.
    const scale = (DERBY_CONFIG.raceDurationMs || 16000) / 16000;
    return {
      W: W, startX: Math.max(48, Math.round(W * 0.56)),
      D: Math.max(Math.round(460 * scale), Math.round(W * 2.4 * scale))
    };
  }
  // Parallax scroll. The ground plane moves at DERBY_GROUND_SCROLL × the camera D — the same
  // coordinate factor hazards, the event stripe and the finish post use — so dirt, lane guides,
  // resting cones and hooves all share one speed. Far backdrop drifts slower (0.37×) and the near
  // foreground fence faster (1.58×) for depth.
  function derbySetScroll_(camP, G) {
    const scroll = camP * G.D * DERBY_GROUND_SCROLL;
    const set = (id, f) => {
      const el = $(id);
      if (el) el.style.backgroundPositionX = (-(scroll * f)).toFixed(1) + "px";
    };
    set("derbyFar", 0.37);
    set("derbyDirt", 1.0);
    set("derbyLaneGuides", 1.0);
    set("derbyStreaks", 1.35); // air streaks drift faster than the ground
    set("derbyDecor", 0.6); // horizon scenery drifts slower than the lanes
    set("derbyRailTop", 1.0);
    set("derbyRailBot", 1.05);
    set("derbyNear", 1.58);
  }
  // Kicked-cone physics: the cone is simulated once in its own track-local coordinates (x along
  // the track, y = centre height where 0 is the ground and negative is up) and baked into a short
  // table of pose samples. It is a tiny rigid-body approximation: the silhouette is a triangle
  // (apex + two base corners at 20×24 logical px), so the lowest point of the rotated shape sets
  // the floor contact; gravity pulls the centre along a parabola while the angle spins about the
  // centre (the "fan" tumble), each hard hit loses vertical/horizontal/spin energy, and the cone
  // settles onto its nearest side. Elapsed RACE time indexes the table, so rendering stays
  // deterministic when the frame is redrawn/seeking and the camera never affects the motion.
  const DERBY_CONE_POSE = (() => {
    const W = 20, H = 24, TOP = 9; // base full width, height, top-rim width (px)
    const G = 900;
    // Resting on its side: the slanted side edge (top rim → base corner) lies flat on the ground.
    const REST = Math.PI / 2 + Math.atan(((W - TOP) / 2) / H);
    const PTS = [[-W / 2, H / 2], [W / 2, H / 2], [-TOP / 2, -H / 2], [TOP / 2, -H / 2]];
    const lowest = a => {
      const s = Math.sin(a), c = Math.cos(a);
      let m = -Infinity;
      for (let i = 0; i < PTS.length; i++) {
        const y = PTS[i][0] * s + PTS[i][1] * c;
        if (y > m) m = y;
      }
      return m;
    };
    const dt = 1 / 120;
    const racerSpeed = 38; // logical track px/s, used to scale the punt
    const c = {
      x: 0, y: -H / 2, angle: 0,
      vx: 60 + racerSpeed * 0.6,
      vy: -170,
      spin: 8 + racerSpeed * 0.02,
      state: "air"
    };
    const frames = [{ x: 0, y: -H / 2, a: 0 }];
    for (let i = 0; i < 360; i++) {
      c.x += c.vx * dt;
      if (c.state === "air") {
        c.vy += G * dt;
        c.y += c.vy * dt;
        c.angle += c.spin * dt;
        const floor = -lowest(c.angle);
        if (c.y >= floor) {
          c.y = floor;
          if (c.vy > 60) {
            c.vy *= -0.45; // bounce with energy loss
            c.vx *= 0.7;   // ground friction
            c.spin *= 0.6; // impact damps the tumble
          } else {
            c.vy = 0;
            c.state = "settle";
          }
        }
      } else {
        // Settle: ease onto the nearest side angle while sliding to a stop.
        const targets = [REST, -REST].map(r => r + 2 * Math.PI * Math.round((c.angle - r) / (2 * Math.PI)));
        targets.sort((a, b) => Math.abs(a - c.angle) - Math.abs(b - c.angle));
        const target = targets[0];
        c.angle += (target - c.angle) * (1 - Math.exp(-12 * dt));
        c.vx *= Math.exp(-5 * dt);
        c.y = -lowest(c.angle);
        if (Math.abs(target - c.angle) < 0.005 && Math.abs(c.vx) < 2) {
          c.angle = target;
          c.y = -lowest(target);
          c.vx = 0;
          c.state = "rest";
        }
      }
      frames.push({ x: c.x, y: c.y, a: c.angle });
      if (c.state === "rest") break;
    }
    return { frames: frames, dt: dt, H: H };
  })();
  function derbyConePose_(sec) {
    const fr = DERBY_CONE_POSE.frames;
    const u = Math.max(0, sec / DERBY_CONE_POSE.dt);
    const i = Math.min(fr.length - 1, Math.floor(u));
    const j = Math.min(fr.length - 1, i + 1);
    const k = Math.min(1, u - i);
    const a = fr[i], b = fr[j];
    return {
      x: a.x + (b.x - a.x) * k,
      y: a.y + (b.y - a.y) * k,
      a: a.a + (b.a - a.a) * k
    };
  }
  // Cone trip hazard: one traffic cone sits world-anchored in the tripped runner's lane, just
  // ahead of its nose. It waits for the runner, then reuses the baked DERBY_CONE_POSE tumble from
  // the impact point while the runner's progress curve stalls and then surges to catch up.
  function derbyUpdateTripCone_(t, camP, G) {
    const cone = $("derbyTripCone");
    if (!cone) return;
    const race = derbyRace;
    const r = race && race.coneRunner;
    if (!r || !(r.eventAt > 0) || !derbyRacing) { cone.style.visibility = "hidden"; return; }
    const depth = derbyLaneDepth_(r.laneIdx);
    const laneTop = derbyLaneTop_(r.laneIdx);
    const cw = 20 * depth, ch = 24 * depth;
    const feetY = laneTop + DERBY_LANE_H - 2 * depth;
    if (r.coneC == null) {
      const pTrip = Math.max(0, Math.min(1, derbyRunnerProgress_(r, r.eventAt)));
      // The sprite scales about the box centre-bottom, so its nose (local x≈48 of 58) sits at
      // 29 + 19·depth from the runner anchor; add a few px so the cone is just ahead of it.
      r.coneC = pTrip + (29 + 23 * depth) / G.D;
    }
    const hit = t >= r.eventAt;
    const pose = hit ? derbyConePose_(Math.max(0, (t - r.eventAt) / 1000)) : { x: 0, y: -12, a: 0 };
    const x = G.startX + (r.coneC - camP) * G.D + pose.x * depth;
    if (x < -60 || x > G.W + 80) { cone.style.visibility = "hidden"; return; }
    cone.style.visibility = "visible";
    cone.style.width = cw.toFixed(1) + "px";
    cone.style.height = ch.toFixed(1) + "px";
    cone.style.top = (feetY + 1 - ch).toFixed(1) + "px";
    cone.style.zIndex = String(10 + r.laneIdx);
    cone.style.transform = "translate(" + x.toFixed(1) + "px," + ((pose.y + 12) * depth).toFixed(1) + "px) rotate(" + pose.a.toFixed(3) + "rad)";
    cone.classList.toggle("hit", hit);
  }
  function derbyUpdateHazards_(camP, G, t) {
    const track = $("derbyTrack");
    if (!track) return;
    const duration = DERBY_CONFIG.raceDurationMs || 16000;
    track.querySelectorAll(".derby-hazard").forEach(el => {
      const hp = Number(el.dataset.hp) || 0;
      const x = G.startX + (hp - camP) * G.D * DERBY_GROUND_SCROLL;
      if (x < -50 || x > G.W + 50) {
        el.style.visibility = "hidden";
        el.classList.remove("hit");
        el._hitT = null;
        return;
      }
      el.style.visibility = "visible";
      // The pack passes each prop around camP = hp; kick up dust / ripples for that moment.
      // A knocked cone is simulated forward from the moment of contact and rests on its side
      // until it scrolls off; puddles ripple only while the pack is passing through.
      if (el.classList.contains("hz-cone")) {
        if (derbyRacing && camP >= hp - 0.005) {
          if (el._hitT == null) {
            el._hitT = typeof t === "number"
              ? t
              : Math.max(0, (camP - (hp - 0.005)) * duration);
          }
          el.classList.add("hit");
          const nowT = typeof t === "number" ? t : el._hitT;
          const pose = derbyConePose_(Math.max(0, (nowT - el._hitT) / 1000));
          el.style.transform = "translate(" + (x + pose.x).toFixed(1) + "px," + (pose.y + DERBY_CONE_POSE.H / 2).toFixed(1) + "px) rotate(" + pose.a.toFixed(3) + "rad)";
          return;
        }
        el.classList.remove("hit");
        el._hitT = null;
      } else {
        el.classList.toggle("hit", !!derbyRacing && camP >= hp - 0.005 && camP <= hp + 0.045);
      }
      el.style.transform = "translate(" + x.toFixed(1) + "px,0px)";
    });
  }
  // Race standings strip: one chip per racer (portrait, ordinal, number and name) laid out in a
  // flex row whose CSS `order` follows the live running order, so the leader sits leftmost with
  // the gold ordinal and crown. Rank changes give the chip a quick pop so overtakes read at a glance.
  function derbyRenderProgress_(t) {
    if (!derbyRace) return;
    const state = derbyProgressState_(derbyRace.runners, t);
    const byId = {};
    state.items.forEach(it => { if (it.id) byId[it.id] = it; });
    const pickIds = derbyRace.pickIds || [];
    state.active.forEach((id, rank) => {
      const it = byId[id];
      const dot = document.querySelector('.derby-prog-dot[data-prog-dot="' + id + '"]');
      if (!dot || !it) return;
      dot.classList.remove("out");
      dot.classList.toggle("picked", pickIds.indexOf(id) >= 0);
      dot.classList.toggle("done", it.done);
      dot.classList.toggle("lead", rank === 0 && !it.done);
      const ord = rank < 3 ? ["1st", "2nd", "3rd"][rank] : (rank + 1) + "th";
      dot.style.order = String(rank);
      const ordEl = dot.querySelector(".derby-prog-ord");
      if (ordEl && ordEl.textContent !== ord) ordEl.textContent = ord;
      if (dot.dataset.rank !== String(rank)) {
        if (dot.dataset.rank != null) {
          dot.classList.remove("moved");
          void dot.offsetWidth;
          dot.classList.add("moved");
        }
        dot.dataset.rank = String(rank);
      }
    });
    state.items.forEach(it => {
      if (!it.out) return;
      const dot = document.querySelector('.derby-prog-dot[data-prog-dot="' + it.id + '"]');
      if (!dot) return;
      dot.classList.add("out");
      dot.classList.remove("picked", "done", "lead", "moved");
      dot.style.order = "99";
      const ordEl = dot.querySelector(".derby-prog-ord");
      if (ordEl) ordEl.textContent = "out";
      dot.dataset.rank = "";
    });
  }
  // Progress (0..1) of the leading active racer on track. Finished racers clamp at 1; runners
  // knocked out by an accident are ignored so the readout tracks whoever is actually leading.
  function derbyLeaderProgress_(runners, t) {
    const items = derbyProgressState_(runners, t).items || [];
    let best = 0;
    items.forEach(it => {
      if (it.out) return;
      best = Math.max(best, Math.min(1, Number(it.score) || 0));
    });
    return best;
  }
  // Distance (metres, rounded to 10 m) from the leading racer to the finish line. Reaches 0 when
  // the leader crosses the line — a distance readout instead of a misleading countdown clock.
  function derbyLeaderDistanceM_(runners, t, meters) {
    const total = Number(meters) > 0 ? Number(meters) : DERBY_RACE_METERS;
    const p = derbyLeaderProgress_(runners, t);
    return Math.round((1 - p) * total / 10) * 10;
  }
  // Stylized distance-to-go dial beside the track: the gold ring drains as the leader advances
  // and the readout shows metres remaining, turning warm orange in the final 200 m.
  function derbyUpdateDistance_(t) {
    const box = $("derbyClock");
    if (!box || box.hidden || !derbyRace) return;
    const remaining = derbyLeaderDistanceM_(derbyRace.runners, t, DERBY_RACE_METERS);
    const frac = Math.max(0, Math.min(1, remaining / DERBY_RACE_METERS));
    box.style.setProperty("--p", (frac * 360).toFixed(1) + "deg");
    box.classList.toggle("final", remaining <= 200);
    const txt = remaining > 0 ? remaining.toLocaleString("en-MY") + " m" : "Finish!";
    const timeEl = $("derbyClockTime");
    if (timeEl && timeEl.textContent !== txt) timeEl.textContent = txt;
    // Top-right broadcast pill mirrors the leader's distance in the mockup's "X m to finish" style.
    const pillTxt = $("derbyFinishPillTxt");
    const pillT = remaining > 0 ? remaining.toLocaleString("en-MY") + " m to finish" : "Finish!";
    if (pillTxt && pillTxt.textContent !== pillT) pillTxt.textContent = pillT;
    const pill = $("derbyFinishPill");
    if (pill) pill.classList.toggle("final", remaining <= 200);
  }
  // Camera follow: blend linear race time with the leading racer's progress so the camera lags
  // behind a surge and catches up when the leader fades — overtakes move the field on screen
  // instead of leaving everyone pinned in place. Still a pure function of t, so seek/restore
  // frames match, and it reaches 1 exactly when the winner crosses the line.
  function derbyCameraProgress_(t) {
    const duration = DERBY_CONFIG.raceDurationMs || 16000;
    const lin = Math.max(0, Math.min(1, t / duration));
    if (!derbyRace || !Array.isArray(derbyRace.runners)) return lin;
    const raw = DERBY_CONFIG.camera && Number(DERBY_CONFIG.camera.leadFollow);
    const mix = raw > 0 && raw <= 1 ? raw : 0;
    if (!mix) return lin;
    const lead = derbyLeaderProgress_(derbyRace.runners, t);
    return Math.max(0, Math.min(1, lin * (1 - mix) + lead * mix));
  }
  // ======================= broadcast camera (front-view, painted stadium) =======================
  // Canvas overlay projecting the same race as a front view: the camera floats just ahead of the
  // leader looking back at the pack, so race distance becomes depth — runners are small near the
  // bend and grow / drop toward the bottom as they close on the camera. The backdrop is a painted
  // biome stadium (assets/derby/track/broadcast-<biome>.webp, 832 x 1248, same layout as the
  // original night stadium stadium-broadcast.webp); the seven painted lane lines were measured
  // in image space (x = a*y + b) and the runners are placed on those lanes by
  // depth scale s = CAM_GAP / (leaderDist + CAM_GAP - dist), s = 1 at the leader's depth. Faint
  // ground stripes flow up toward the bend as the camera backs away; dust puffs reuse the side
  // view's dust-puff strip; anime-style speed streaks trail along each lane. The checkered finish
  // line rises from the bottom over the last 100 m. Front three-quarter sprites load from
  // assets/derby/sprites/<id>-front.png when present (8 equal cells, feet baseline at 106/112 of
  // the cell height, centred, transparent), falling back to the existing side strips until the
  // art exists. Purely presentational: positions and gait frames come from the race data / DOM
  // at time t, so the simulation and finish order are untouched.
  function derbyCamBtn_() {
    const btn = $("derbyCamBtn");
    const live = derbyCamMode === "broadcast";
    const lab = $("derbyCamLab");
    if (lab) lab.textContent = live ? "Broadcast" : "Side";
    const liveBadge = $("derbyCamLive");
    if (liveBadge) liveBadge.hidden = !live;
    const pill = $("derbyFinishPill");
    if (pill) pill.hidden = !live;
    const track = $("derbyTrack");
    if (track) track.classList.toggle("cam-broadcast", live);
    const view = $("view-derby");
    if (view) view.classList.toggle("cam-broadcast", live);
    derbySyncLiveBetsVis_();
    if (!btn) return;
    btn.setAttribute("aria-pressed", live ? "true" : "false");
    btn.title = live ? "Switch to side camera" : "Switch to broadcast camera";
  }
  function derbyCamSetMode_(mode, manual) {
    derbyCamMode = mode === "broadcast" ? "broadcast" : "side";
    if (manual) {
      derbyCamManual = true;
      derbyCamAutoDone = true;
    }
    const cv = $("derbyCamCanvas");
    if (cv) cv.classList.toggle("on", derbyCamMode === "broadcast");
    derbyCamBtn_();
  }
  function derbyCamReset_() {
    derbyCamManual = false;
    derbyCamAutoDone = false;
    derbyCamMode = "side";
    derbyCamLastT = 0;
    const cv = $("derbyCamCanvas");
    if (cv) cv.classList.remove("on");
    derbyCamBtn_();
  }
  // The broadcast backdrop matches the round's biome: assets/derby/track/broadcast-<biome>.webp.
  // All six paintings share the same 832 x 1248 layout and painted lane lines as the original
  // night stadium (stadium-broadcast.webp), which is used when an unknown/missing biome art needs
  // a fallback.
  function derbyCamBgImg_() {
    const biome = DERBY_BIOMES[derbyBiome] ? derbyBiome : "";
    const key = biome && !derbyCamBgFailed[biome] ? biome : "";
    if (!derbyCamBg) {
      derbyCamBg = new Image();
      derbyCamBg.onerror = () => {
        const failed = derbyCamBgKey;
        if (!failed) return; // the fallback painting itself failed: the renderer draws its gradient
        derbyCamBgFailed[failed] = true;
        derbyCamBgKey = "";
        derbyCamBg.src = "assets/derby/track/stadium-broadcast.webp";
      };
    }
    if (derbyCamBgKey !== key || !derbyCamBg.getAttribute("src")) {
      derbyCamBgKey = key;
      derbyCamBg.src = key ? "assets/derby/track/broadcast-" + key + ".webp" : "assets/derby/track/stadium-broadcast.webp";
    }
    return derbyCamBg;
  }
  function derbyCamBgReady_() {
    const im = derbyCamBgImg_();
    return !!(im && im.complete && im.naturalWidth > 0);
  }
  // On wide screens the portrait backdrop is pillarboxed (see V_SPAN in derbyBroadcastFrame_) so
  // the whole track from the bend to the foreground stays on screen. The wings either side get a
  // darkened, blurred copy of the backdrop stretched to cover the strip: it uses the same vertical
  // framing as the sharp scene, so the fill colour matches the painting at every height.
  function derbyCamWings_(bg, W, H, BG_W, BG_H, anchorY, V_SPAN) {
    const key = (derbyCamBgKey || "fallback") + "|" + W + "x" + H;
    if (derbyCamWings && derbyCamWings.key === key) return derbyCamWings.cv;
    try {
      const res = 0.5; // half resolution: it is blurred anyway, and keeps the fill cheap
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(W * res));
      c.height = Math.max(1, Math.round(H * res));
      const g = c.getContext("2d");
      if (!g) return null;
      const k = Math.min(Math.max(W / BG_W, H / BG_H), H / V_SPAN);
      const cropTop = Math.max(0, Math.min(BG_H * k - H, anchorY * k - H * 0.8));
      const blur = typeof g.filter === "string";
      if (blur) g.filter = "blur(7px) brightness(0.56) saturate(0.9)";
      // Slight horizontal overscan hides the blur fading out at the strip edges.
      g.drawImage(bg, 0, 0, BG_W, BG_H, -c.width * 0.04, -cropTop * res, c.width * 1.08, BG_H * k * res);
      if (blur) g.filter = "none";
      else { g.fillStyle = "rgba(8, 12, 24, 0.5)"; g.fillRect(0, 0, c.width, c.height); }
      derbyCamWings = { key: key, cv: c };
      return c;
    } catch (e) {
      return null;
    }
  }
  // Reuse the side view's dust-puff strip (4 cloud frames) as the broadcast dust: tinted warm
  // cream once on an offscreen canvas so it reads as terracotta kick-up instead of white mask.
  function derbyCamGateImg_() {
    if (!derbyCamGate) {
      derbyCamGate = new Image();
      derbyCamGate.src = "assets/derby/props/gate-stall.webp";
    }
    return derbyCamGate;
  }
  function derbyCamPuff_() {
    if (derbyCamPuff) return derbyCamPuff;
    const src = new Image();
    src.src = "assets/derby/props/dust-puff.webp";
    derbyCamPuff = { src: src, tinted: null };
    return derbyCamPuff;
  }
  function derbyCamPuffTinted_() {
    const p = derbyCamPuff_();
    if (p.tinted) return p.tinted;
    const src = p.src;
    if (!(src.complete && src.naturalWidth)) return null;
    try {
      const c = document.createElement("canvas");
      c.width = src.naturalWidth; c.height = src.naturalHeight;
      const g = c.getContext("2d");
      g.drawImage(src, 0, 0);
      g.globalCompositeOperation = "source-atop";
      g.fillStyle = "rgba(255, 232, 196, 0.5)";
      g.fillRect(0, 0, c.width, c.height);
      p.tinted = c;
      return c;
    } catch (e) {
      return null;
    }
  }
  function derbyCamSprites_() {
    derbyCamBgImg_();
    derbyCamPuff_();
    if (derbyCamSprites) return derbyCamSprites;
    derbyCamSprites = {};
    (DERBY_CONFIG.horses || []).forEach(h => {
      const front = new Image();
      front.src = "assets/derby/sprites/" + h.id + "-front.png";
      const side = new Image();
      side.src = "assets/derby/sprites/" + h.id + "-run.png";
      derbyCamSprites[h.id] = { front: front, side: side };
    });
    return derbyCamSprites;
  }
  // Front-view art is optional: auto-switch only once every racer has a <id>-front.png loaded;
  // until then the player can still preview the camera manually with the side strips.
  function derbyCamFrontReady_() {
    const sp = derbyCamSprites_();
    return (DERBY_CONFIG.horses || []).every(h => {
      const f = sp[h.id] && sp[h.id].front;
      return !!(f && f.complete && f.naturalWidth > 0);
    });
  }
  function derbyCamRR_(ctx, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }
  // ---- broadcast accident / disaster helpers (screen-space, CSS px; "u" ~ sprite height) ----
  function derbyCamHash_(a, b) {
    const h = Math.sin(a * 127.1 + b * 311.7 + 17.3) * 43758.5453;
    return h - Math.floor(h);
  }
  function derbyCamStarPath_(ctx, x, y, rad, inner, points, rot) {
    ctx.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const a = (rot || 0) + (i / (points * 2)) * Math.PI * 2;
      const rr = i % 2 ? inner : rad;
      const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
      if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    }
    ctx.closePath();
  }
  function derbyCamBoom_(ctx, x, y, rad, alpha, rot) {
    if (!(alpha > 0.01) || !(rad > 0)) return;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    derbyCamStarPath_(ctx, x, y, rad, rad * 0.55, 8, rot || 0);
    ctx.fillStyle = "#dc2626";
    ctx.fill();
    derbyCamStarPath_(ctx, x, y, rad * 0.78, rad * 0.42, 8, (rot || 0) + 0.39);
    ctx.fillStyle = "#f97316";
    ctx.fill();
    derbyCamStarPath_(ctx, x, y, rad * 0.55, rad * 0.3, 8, rot || 0);
    ctx.fillStyle = "#fde047";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, Math.max(1, rad * 0.2), 0, Math.PI * 2);
    ctx.fillStyle = "#fff7cc";
    ctx.fill();
    ctx.restore();
  }
  function derbyCamBolt_(ctx, x, y, hgt, alpha) {
    if (!(alpha > 0.01) || !(hgt > 0)) return;
    const s = hgt / 90, w = hgt * 0.3;
    const pts = [[14, 0], [6, 38], [13, 38], [5, 88], [20, 34], [12, 34], [19, 0]];
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(x - w / 2, y);
    ctx.beginPath();
    pts.forEach((p, i) => { const px = (p[0] / 24) * w; const py = p[1] * s; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
    ctx.closePath();
    ctx.fillStyle = "#fde047";
    ctx.fill();
    ctx.lineWidth = Math.max(1, hgt * 0.018);
    ctx.strokeStyle = "#fffbeb";
    ctx.stroke();
    ctx.restore();
  }
  function derbyCamFunnel_(ctx, x, y, hgt, t, alpha) {
    if (!(alpha > 0.01) || !(hgt > 0)) return;
    const w = hgt * 0.72;
    const sway = Math.sin(t * 0.02) * w * 0.1;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.moveTo(-w * 0.14 + sway, -hgt);
    ctx.quadraticCurveTo(sway, -hgt * 1.05, w * 0.14 + sway, -hgt);
    ctx.quadraticCurveTo(w * 0.2, -hgt * 0.6, w * 0.1, -hgt * 0.36);
    ctx.quadraticCurveTo(w * 0.07, -hgt * 0.12, w * 0.06, 0);
    ctx.quadraticCurveTo(0, hgt * 0.06, -w * 0.06, 0);
    ctx.quadraticCurveTo(-w * 0.07, -hgt * 0.12, -w * 0.1, -hgt * 0.36);
    ctx.quadraticCurveTo(-w * 0.2, -hgt * 0.6, -w * 0.14 + sway, -hgt);
    ctx.closePath();
    ctx.fillStyle = "rgba(203, 213, 225, 0.86)";
    ctx.fill();
    ctx.strokeStyle = "rgba(100, 116, 139, 0.8)";
    ctx.lineWidth = Math.max(1, hgt * 0.015);
    ctx.stroke();
    ctx.strokeStyle = "rgba(71, 85, 105, 0.55)";
    ctx.lineWidth = Math.max(0.8, hgt * 0.02);
    for (let i = 1; i <= 5; i++) {
      const yy = -hgt * (0.12 + i * 0.15);
      const ww = w * (0.12 + (1 - i / 6) * 0.24);
      const sh = Math.sin(t * 0.05 + i) * ww * 0.12;
      ctx.beginPath();
      ctx.moveTo(-ww + sh, yy);
      ctx.quadraticCurveTo(0, yy + hgt * 0.045, ww + sh, yy);
      ctx.stroke();
    }
    ctx.restore();
  }
  function derbyCamRock_(ctx, x, y, rad, alpha, rot) {
    if (!(alpha > 0.01) || !(rad > 0)) return;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(x, y);
    ctx.rotate(rot || 0);
    ctx.beginPath();
    [[-0.82, 0.5], [-0.96, -0.3], [-0.46, -0.92], [0.28, -0.97], [0.93, -0.32], [0.96, 0.52], [0.6, 0.94], [-0.3, 0.92]].forEach((p, i) => {
      if (i) ctx.lineTo(p[0] * rad, p[1] * rad); else ctx.moveTo(p[0] * rad, p[1] * rad);
    });
    ctx.closePath();
    const g = ctx.createRadialGradient(-rad * 0.3, -rad * 0.35, rad * 0.1, 0, 0, rad * 1.1);
    g.addColorStop(0, "#c4beb4");
    g.addColorStop(0.45, "#8a8378");
    g.addColorStop(1, "#5c554c");
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = "rgba(40, 34, 28, 0.55)";
    ctx.lineWidth = Math.max(1, rad * 0.08);
    ctx.stroke();
    ctx.restore();
  }
  function derbyCamCactus_(ctx, x, y, hgt, alpha) {
    if (!(alpha > 0.01) || !(hgt > 0)) return;
    const w = hgt * 0.34;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(x, y);
    const round = (px, py, pw, ph, r) => derbyCamRR_(ctx, px, py, pw, ph, r);
    ctx.fillStyle = "#2f8f4e";
    round(-w * 0.3, -hgt, w * 0.6, hgt, w * 0.3); ctx.fill();
    round(-w * 0.95, -hgt * 0.72, w * 0.42, hgt * 0.34, w * 0.2); ctx.fill();
    round(-w * 0.95, -hgt * 0.72, w * 0.95, w * 0.28, w * 0.14); ctx.fill();
    round(w * 0.53, -hgt * 0.86, w * 0.42, hgt * 0.34, w * 0.2); ctx.fill();
    round(w * 0.18, -hgt * 0.86, w * 0.78, w * 0.28, w * 0.14); ctx.fill();
    ctx.strokeStyle = "rgba(20, 83, 45, 0.55)";
    ctx.lineWidth = Math.max(0.8, hgt * 0.025);
    ctx.beginPath();
    ctx.moveTo(0, -hgt * 0.92); ctx.lineTo(0, -hgt * 0.08);
    ctx.moveTo(-w * 0.7, -hgt * 0.62); ctx.lineTo(-w * 0.7, -hgt * 0.48);
    ctx.moveTo(w * 0.72, -hgt * 0.76); ctx.lineTo(w * 0.72, -hgt * 0.6);
    ctx.stroke();
    ctx.restore();
  }
  function derbyCamMouse_(ctx, x, y, rad, alpha, flip) {
    if (!(alpha > 0.01) || !(rad > 0)) return;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(x, y);
    if (flip) ctx.scale(-1, 1);
    ctx.strokeStyle = "#9ca3af";
    ctx.lineWidth = Math.max(1, rad * 0.2);
    ctx.beginPath();
    ctx.moveTo(-rad * 0.8, 0);
    ctx.quadraticCurveTo(-rad * 1.7, -rad * 0.5, -rad * 1.9, rad * 0.35);
    ctx.stroke();
    ctx.fillStyle = "#94a3b8";
    ctx.beginPath(); ctx.arc(-rad * 0.42, -rad * 0.55, rad * 0.42, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(rad * 0.18, -rad * 0.55, rad * 0.42, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, 0, rad, rad * 0.72, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#f1f5f9";
    ctx.beginPath(); ctx.ellipse(rad * 0.18, -rad * 0.56, rad * 0.22, rad * 0.22, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#111827";
    ctx.beginPath(); ctx.arc(rad * 0.4, -rad * 0.12, rad * 0.14, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  function derbyCamBall_(ctx, x, y, rad, alpha, rot) {
    if (!(alpha > 0.01) || !(rad > 0)) return;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(x, y);
    ctx.rotate(rot || 0);
    ctx.beginPath(); ctx.arc(0, 0, rad, 0, Math.PI * 2);
    ctx.fillStyle = "#bef264";
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = Math.max(1, rad * 0.16);
    ctx.beginPath();
    ctx.arc(-rad * 0.95, 0, rad * 1.05, -0.75, 0.75);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(rad * 0.95, 0, rad * 1.05, Math.PI - 0.75, Math.PI + 0.75);
    ctx.stroke();
    ctx.restore();
  }
  function derbyCamRider_(ctx, x, y, s, rot, alpha) {
    if (!(alpha > 0.01) || !(s > 0)) return;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(x, y);
    ctx.rotate(rot || 0);
    ctx.scale(s, s);
    ctx.fillStyle = "#f8fafc";
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-7, 10); ctx.quadraticCurveTo(-4, -4, 8, -4); ctx.quadraticCurveTo(9, 4, 7, 10);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#f6d7b0";
    ctx.strokeStyle = "#5b4636";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(0, -9, 4.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#1e293b";
    ctx.beginPath(); ctx.ellipse(0, -11.5, 6.6, 3.4, 0, Math.PI, 0); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  function derbyCamBrawl_(ctx, x, y, rad, t, alpha) {
    if (!(alpha > 0.01) || !(rad > 0)) return;
    const pulse = 1 + 0.12 * Math.sin(t * 0.05);
    const rot = Math.sin(t * 0.04) * 0.25;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    derbyCamStarPath_(ctx, x, y, rad * pulse, rad * 0.45 * pulse, 7, rot);
    ctx.fillStyle = "#fde047";
    ctx.fill();
    ctx.strokeStyle = "#b91c1c";
    ctx.lineWidth = Math.max(1, rad * 0.1);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, rad * 0.2 * pulse, 0, Math.PI * 2);
    ctx.fillStyle = "#ef4444";
    ctx.fill();
    ctx.restore();
  }
  function derbyCamCone_(ctx, x, y, hgt, rot, alpha) {
    if (!(alpha > 0.01) || !(hgt > 0)) return;
    const w = hgt * 0.72;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(x, y);
    ctx.rotate(rot || 0);
    ctx.fillStyle = "#ea580c";
    ctx.beginPath();
    ctx.moveTo(0, -hgt);
    ctx.lineTo(w * 0.36, -hgt * 0.14);
    ctx.lineTo(-w * 0.36, -hgt * 0.14);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#fff7ed";
    ctx.beginPath();
    ctx.moveTo(w * 0.13, -hgt * 0.68);
    ctx.lineTo(w * 0.24, -hgt * 0.4);
    ctx.lineTo(-w * 0.24, -hgt * 0.4);
    ctx.lineTo(-w * 0.13, -hgt * 0.68);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#9a3412";
    derbyCamRR_(ctx, -w * 0.5, -hgt * 0.14, w, hgt * 0.16, hgt * 0.05);
    ctx.fill();
    ctx.restore();
  }
  function derbyCamBees_(ctx, x, y, rad, t, alpha) {
    if (!(alpha > 0.01) || !(rad > 0)) return;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    for (let i = 0; i < 3; i++) {
      const a = t * 0.012 + i * (Math.PI * 2 / 3);
      const bx = x + Math.cos(a) * rad;
      const by = y + Math.sin(a * 1.7) * rad * 0.45;
      ctx.beginPath(); ctx.arc(bx, by, Math.max(1.4, rad * 0.11), 0, Math.PI * 2);
      ctx.fillStyle = "#facc15";
      ctx.fill();
      ctx.beginPath(); ctx.arc(bx, by, Math.max(0.7, rad * 0.055), 0, Math.PI * 2);
      ctx.fillStyle = "#1f2937";
      ctx.fill();
    }
    ctx.restore();
  }
  function derbyCamWarn_(ctx, x, y, rad, t, alpha) {
    if (!(alpha > 0.01) || !(rad > 0)) return;
    const pulse = 0.92 + 0.14 * (0.5 + 0.5 * Math.sin(t * 0.032));
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(x, y - Math.abs(Math.sin(t * 0.016)) * rad * 0.16);
    ctx.scale(pulse, pulse);
    ctx.beginPath(); ctx.arc(0, 0, rad, 0, Math.PI * 2);
    ctx.fillStyle = "#fde047";
    ctx.fill();
    ctx.lineWidth = Math.max(1, rad * 0.12);
    ctx.strokeStyle = "#b45309";
    ctx.stroke();
    ctx.fillStyle = "#451a03";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "900 " + (rad * 1.45).toFixed(1) + "px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText("!", 0, rad * 0.06);
    ctx.restore();
  }
  function derbyCamStopSign_(ctx, x, y, rad, alpha) {
    if (!(alpha > 0.01) || !(rad > 0)) return;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fillStyle = "#dc2626";
    ctx.fill();
    ctx.lineWidth = Math.max(1, rad * 0.15);
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    derbyCamRR_(ctx, x - rad * 0.55, y - rad * 0.16, rad * 1.1, rad * 0.32, rad * 0.1);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.restore();
  }
  function derbyCamCrack_(ctx, x, y, rad, alpha) {
    if (!(alpha > 0.01) || !(rad > 0)) return;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(x, y);
    ctx.beginPath();
    [[-1, 0.05], [-0.55, -0.28], [-0.22, 0.08], [0.05, -0.36], [0.36, 0.02], [0.72, -0.2], [1, 0.12], [0.55, 0.34], [0.18, 0.1], [-0.2, 0.38], [-0.62, 0.14]].forEach((p, i) => {
      if (i) ctx.lineTo(p[0] * rad, p[1] * rad * 0.6); else ctx.moveTo(p[0] * rad, p[1] * rad * 0.6);
    });
    ctx.closePath();
    ctx.fillStyle = "#2b1a0d";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
    ctx.lineWidth = Math.max(0.8, rad * 0.05);
    ctx.stroke();
    ctx.restore();
  }
  function derbyCamIcePatch_(ctx, x, y, rad, alpha) {
    if (!(alpha > 0.01) || !(rad > 0)) return;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    const g = ctx.createRadialGradient(x, y, rad * 0.1, x, y, rad);
    g.addColorStop(0, "rgba(240, 249, 255, 0.95)");
    g.addColorStop(0.55, "rgba(147, 197, 253, 0.8)");
    g.addColorStop(1, "rgba(147, 197, 253, 0)");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(x, y, rad, rad * 0.42, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  function derbyCamMudPit_(ctx, x, y, rad, alpha) {
    if (!(alpha > 0.01) || !(rad > 0)) return;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.beginPath(); ctx.ellipse(x, y, rad, rad * 0.4, 0, 0, Math.PI * 2);
    ctx.fillStyle = "#4a3219";
    ctx.fill();
    ctx.beginPath(); ctx.ellipse(x - rad * 0.18, y - rad * 0.08, rad * 0.5, rad * 0.16, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(120, 86, 44, 0.7)";
    ctx.fill();
    ctx.restore();
  }
  // Disaster overlay in screen space: sits over the painted backdrop but under the runners, the
  // same layer order as the side view's .derby-fx element.
  function derbyCamDisasterFx_(ctx, W, H, type, t, u, dt, env) {
    if (!(env > 0.01) && type !== "flood") return;
    ctx.save();
    if (type === "hurricane") {
      ctx.strokeStyle = "rgba(255, 255, 255, " + (0.42 * env).toFixed(3) + ")";
      ctx.lineCap = "round";
      for (let i = 0; i < 26; i++) {
        const sp = 0.5 + derbyCamHash_(i, 4) * 0.6;
        const yy = (derbyCamHash_(i, 2) * H + i * 13) % H;
        const xx = ((derbyCamHash_(i, 1) * (W + 140) + t * 0.55 * sp) % (W + 140)) - 70;
        const len = 16 + derbyCamHash_(i, 3) * 34;
        ctx.lineWidth = 1 + derbyCamHash_(i, 5) * 1.4;
        ctx.beginPath();
        ctx.moveTo(xx, yy);
        ctx.lineTo(xx - len, yy + len * 0.34);
        ctx.stroke();
      }
    } else if (type === "tornado") {
      ctx.strokeStyle = "rgba(203, 213, 225, " + (0.36 * env).toFixed(3) + ")";
      ctx.lineCap = "round";
      for (let i = 0; i < 18; i++) {
        const sp = 0.6 + derbyCamHash_(i, 4) * 0.7;
        const yy = (derbyCamHash_(i, 2) * H + i * 19) % H;
        const xx = ((derbyCamHash_(i, 1) * (W + 160) + t * 0.7 * sp) % (W + 160)) - 80;
        const len = 24 + derbyCamHash_(i, 3) * 52;
        ctx.lineWidth = 1.2 + derbyCamHash_(i, 5) * 1.6;
        ctx.beginPath();
        ctx.moveTo(xx, yy);
        ctx.quadraticCurveTo(xx - len * 0.5, yy - 6, xx - len, yy + 2);
        ctx.stroke();
      }
    } else if (type === "flood") {
      const rise = Math.min(1, u * 1.35);
      const yTop = H * (0.92 - 0.44 * rise);
      const fade = Math.min(1, (1 - u) / 0.2);
      const g = ctx.createLinearGradient(0, yTop, 0, H);
      g.addColorStop(0, "rgba(186, 230, 253, " + (0.62 * fade).toFixed(3) + ")");
      g.addColorStop(0.35, "rgba(56, 189, 248, " + (0.62 * fade).toFixed(3) + ")");
      g.addColorStop(1, "rgba(14, 116, 144, " + (0.78 * fade).toFixed(3) + ")");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= W + 12; x += 12) {
        const yy = yTop + Math.sin(x * 0.06 + t * 0.012) * 6 + Math.sin(x * 0.13 - t * 0.017) * 3;
        ctx.lineTo(x, yy);
      }
      ctx.lineTo(W, H);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(240, 249, 255, " + (0.9 * fade).toFixed(3) + ")";
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let x = 0; x <= W + 12; x += 12) {
        const yy = yTop + Math.sin(x * 0.06 + t * 0.012) * 6 + Math.sin(x * 0.13 - t * 0.017) * 3;
        if (x) ctx.lineTo(x, yy); else ctx.moveTo(x, yy);
      }
      ctx.stroke();
      for (let i = 0; i < 10; i++) {
        const ph = (t * 0.0016 + derbyCamHash_(i, 1)) % 1;
        const fx = derbyCamHash_(i, 2) * W;
        const fy = yTop + 14 + derbyCamHash_(i, 3) * (H - yTop) * 0.8;
        ctx.beginPath();
        ctx.ellipse(fx, fy - ph * 8, 10 + ph * 8, 2.5, 0, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(240, 249, 255, " + (0.5 * (1 - ph) * fade).toFixed(3) + ")";
        ctx.fill();
      }
    } else if (type === "storm") {
      ctx.fillStyle = "rgba(15, 23, 42, " + (0.42 * env).toFixed(3) + ")";
      ctx.fillRect(0, 0, W, H);
      const f1 = Math.max(0, 1 - Math.abs(dt - 0.03) / 0.11);
      const f2 = Math.max(0, 1 - Math.abs(dt - 0.22) / 0.1) * 0.7;
      const f3 = Math.max(0, 1 - Math.abs(dt - 0.42) / 0.09) * 0.55;
      const fl = Math.max(f1, f2, f3);
      if (fl > 0.01) {
        ctx.fillStyle = "rgba(255, 255, 255, " + (0.82 * fl).toFixed(3) + ")";
        ctx.fillRect(0, 0, W, H);
      }
    } else if (type === "bees") {
      const g = ctx.createRadialGradient(W * 0.45, H * 0.5, 0, W * 0.45, H * 0.5, Math.max(W, H) * 0.6);
      g.addColorStop(0, "rgba(253, 224, 71, " + (0.22 * env).toFixed(3) + ")");
      g.addColorStop(1, "rgba(253, 224, 71, 0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    } else if (type === "quake") {
      const g = ctx.createRadialGradient(W * 0.5, H * 1.02, 0, W * 0.5, H * 1.02, Math.max(W, H) * 0.85);
      g.addColorStop(0, "rgba(120, 72, 30, " + (0.5 * env).toFixed(3) + ")");
      g.addColorStop(1, "rgba(120, 72, 30, 0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    } else if (type === "rockfall") {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, "rgba(120, 100, 80, " + (0.36 * env).toFixed(3) + ")");
      g.addColorStop(1, "rgba(90, 74, 58, " + (0.18 * env).toFixed(3) + ")");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "rgba(160, 140, 118, " + (0.55 * env).toFixed(3) + ")";
      for (let i = 0; i < 14; i++) {
        const yy = ((derbyCamHash_(i, 1) * H + t * 0.22 * (0.6 + derbyCamHash_(i, 2))) % H);
        const xx = derbyCamHash_(i, 3) * W + Math.sin(t * 0.004 + i) * 8;
        ctx.beginPath();
        ctx.arc(xx, yy, 1.2 + derbyCamHash_(i, 4) * 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (type === "ice") {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, "rgba(224, 244, 255, " + (0.42 * env).toFixed(3) + ")");
      g.addColorStop(1, "rgba(125, 211, 252, " + (0.26 * env).toFixed(3) + ")");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "rgba(255, 255, 255, " + (0.7 * env).toFixed(3) + ")";
      for (let i = 0; i < 12; i++) {
        const tw = 0.5 + 0.5 * Math.sin(t * 0.02 + i * 1.9);
        const xx = derbyCamHash_(i, 1) * W, yy = derbyCamHash_(i, 2) * H;
        const r = 1.2 + tw * 1.4;
        ctx.beginPath();
        ctx.moveTo(xx, yy - r); ctx.lineTo(xx + r, yy); ctx.lineTo(xx, yy + r); ctx.lineTo(xx - r, yy);
        ctx.closePath();
        ctx.fill();
      }
    } else if (type === "cactus") {
      const g = ctx.createRadialGradient(W * 0.5, H * 1.02, 0, W * 0.5, H * 1.02, Math.max(W, H) * 0.8);
      g.addColorStop(0, "rgba(190, 120, 40, " + (0.3 * env).toFixed(3) + ")");
      g.addColorStop(1, "rgba(190, 120, 40, 0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    } else if (type === "mud") {
      const g = ctx.createRadialGradient(W * 0.5, H * 1.08, 0, W * 0.5, H * 1.08, Math.max(W, H) * 0.85);
      g.addColorStop(0, "rgba(96, 66, 32, " + (0.56 * env).toFixed(3) + ")");
      g.addColorStop(1, "rgba(96, 66, 32, 0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
  }
  function derbyBroadcastFrame_(t, G, camP) {
    const track = $("derbyTrack");
    const cv = $("derbyCamCanvas");
    if (!track || !cv || !derbyRace) return;
    // Focusing the camera button can focus-scroll the overflow-hidden track by a few px, which
    // would slide this overlay out of alignment with the viewport; keep the track pinned.
    if (track.scrollLeft || track.scrollTop) { track.scrollLeft = 0; track.scrollTop = 0; }
    const sprintAt = (DERBY_CONFIG.phases && Number(DERBY_CONFIG.phases.sprintStart)) || 0.82;
    if (derbyRacing && !derbyCamManual && !derbyCamAutoDone && camP >= sprintAt && derbyCamFrontReady_() && derbyCamBgReady_()) {
      derbyCamAutoDone = true;
      derbyCamSetMode_("broadcast", false);
    }
    if (derbyCamMode !== "broadcast") return;
    const W = track.clientWidth, H = track.clientHeight;
    if (!(W > 0 && H > 0)) return;
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    if (cv._w !== W || cv._h !== H || cv._dpr !== dpr) {
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
      cv._w = W; cv._h = H; cv._dpr = dpr;
    }
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Painted night-stadium backdrop (832 x 1248 artwork). The seven lane lines were measured
    // on the painting in image space: line i (0 = leftmost, lane 0's outer edge) is x = a*y + b.
    // A runner's depth scale s is 1 at the leader's depth and shrinks toward the bend; its lane
    // position is the midpoint between its two painted lines at that depth. The artwork is
    // scaled to cover the strip, cropped horizontally if needed, and framed vertically so the
    // lane-0 leader's feet sit about two thirds down the strip.
    const BG_W = 832, BG_H = 1248;
    const LINES = [
      [0.466, -218], [0.698, -243], [0.906, -260], [1.206, -346],
      [1.644, -499], [1.925, -589], [2.350, -729]
    ];
    const VP_Y = 284; // image y where the lane fan converges (behind the bend)
    const LEADER_Y = 690; // image y of the track centre at the leader's depth (s = 1)
    const TILT = 12; // image px the track rises per lane to the right at s = 1
    const CAM_GAP = 8; // metres from the camera to the leader (dust drift + stripe spacing)
    const S_MIN = 0.45; // smallest runner depth scale: keeps lane 0 inside the left edge
    const GAP_HALF = 40; // metres behind the leader at which depth is about halfway down
    const STEP = 0.07; // minimum separation between two runners' depth scales
    const roadM = Math.max(1, Number(DERBY_RACE_METERS) || 1000);
    const lanes = 6;
    // Cover-fit the painting to the strip, but on wide screens never zoom in so far that the
    // track's bend and the back of the pack fall off the top: cap the scale so at least V_SPAN
    // artwork rows stay visible, centring the painted scene and pillarboxing the wings with a
    // blurred copy of the backdrop. On narrow, tall strips (phones) the width fit would leave the
    // pack small and bunched mid-screen above lots of empty foreground, so zoom in a little more
    // (cropping the grass margins, not the lanes) to seat the pack at ANCHOR_R of the strip.
    const V_SPAN = 460; // artwork rows kept on screen at the capped zoom
    const ANCHOR_R = 0.8; // lane-0 leader's feet sit at 80% of the strip height (less empty track below)
    const TRACK_CX = 461; // image x centre of the painted lanes
    const anchorY = LEADER_Y + 2.5 * TILT; // lane-0 leader's feet in image space
    const kBase = Math.min(Math.max(W / BG_W, H / BG_H), H / V_SPAN);
    const kAnchor = (ANCHOR_R * H) / anchorY; // zoom needed for the anchor row to reach ANCHOR_R
    let k = kBase;
    let offX = (W - BG_W * k) / 2; // > 0: pillarboxed scene centred in the strip; < 0: centre crop
    if (kBase < kAnchor && BG_W * kBase >= W - 0.5) {
      // Narrow strip: zoom in to seat the pack low, centre the crop on the lanes, and keep the
      // painting wide enough to cover the strip edge to edge.
      k = Math.max(kAnchor, W / (2 * (BG_W - TRACK_CX)));
      offX = W / 2 - TRACK_CX * k;
    }
    const cropTop = Math.max(0, Math.min(BG_H * k - H, anchorY * k - H * ANCHOR_R));
    const sx = x => x * k + offX;
    const sy = y => y * k - cropTop;
    // Screen-space bounds of the sharp painted scene; track-attached drawing is clipped to it so
    // nothing leaks onto the blurred wings.
    const sceneL = Math.max(0, offX), sceneR = Math.min(W, offX + BG_W * k);
    // x of the track at lane-unit offset `off` (-3 = outer edge of lane 0, +3 = lane 5 outer edge)
    // on image row y; fractional offsets interpolate between the two neighbouring painted lines.
    const laneX = (off, y) => {
      const f = Math.max(0, Math.min(lanes, off + 3));
      const i0 = Math.min(lanes - 1, Math.floor(f));
      const t = f - i0;
      const a = LINES[i0][0] * y + LINES[i0][1];
      if (t <= 0) return a;
      const b = LINES[i0 + 1][0] * y + LINES[i0 + 1][1];
      return a + (b - a) * t;
    };
    // Point `off` lane units from the track centre (-3 = outer edge of lane 0, +3 = lane 5 outer
    // edge) at depth scale s.
    const lanePt = (off, s) => {
      const y = VP_Y + (LEADER_Y - off * TILT - VP_Y) * s;
      return { x: laneX(off, y), y: y };
    };
    // Average painted lane width in screen px at the leader's depth. Runner sprites are capped to
    // fit inside a lane, so on phones (where the lanes are ~half as wide but sprites were kept
    // large) a side-by-side line-up at the gate doesn't pile the six animals on top of each other.
    const lanePx = ((laneX(3, LEADER_Y) - laneX(-3, LEADER_Y)) / 6) * k;
    const runnerBaseW = Math.min(W * 0.18, 76, lanePx * 0.74);
    const buf = derbyRace.runners || [];
    const leaderP = Math.max(0, Math.min(1, derbyLeaderProgress_(buf, t)));
    const leaderDist = leaderP * roadM;
    const camPos = leaderDist + CAM_GAP;
    const yBot = (H + cropTop) / k; // image y at the bottom edge of the strip
    const sBottom = (yBot - VP_Y) / (LEADER_Y - VP_Y);
    const sprinting = derbyPhaseAt_(camP) === "sprint";
    const slowMo = !!(derbyRace.photoFinish && derbyRace.slowStart != null && t >= derbyRace.slowStart && t < derbyRace.slowEnd);
    const calm = slowMo ? 0.4 : 1;
    // Near-instant pace of the leader (1 = nominal race speed, 0 when stalled/finished/idle): drives
    // the scrolling ground brightness, dust and the handheld camera so the track visibly speeds up
    // into the sprint and slows through photo-finish slow motion.
    const leaderPrevP = Math.max(0, Math.min(1, derbyLeaderProgress_(buf, Math.max(0, t - 40))));
    const paceNow = Math.max(0, Math.min(1.3, (leaderP - leaderPrevP) / 0.0032)) || 0;
    // Handheld broadcast camera: a light cadence bob/sway plus a slow zoom breathing that swells
    // with pace, so the painted stands and track feel filmed rather than pasted. Wraps the whole
    // canvas scene so runners, labels and effects all move with the frame.
    const camPace = Math.min(1.2, paceNow) * calm;
    const camAmp = 0.7 + 2.6 * camPace + (sprinting ? 0.8 * calm : 0);
    const bobX = Math.sin(t * 0.011 + 0.6) * camAmp * 0.55;
    const bobY = Math.sin(t * 0.021) * camAmp + Math.sin(t * 0.043 + 1.3) * camAmp * 0.3;
    const zoomAmp = 0.006 + 0.009 * camPace + (sprinting ? 0.008 * calm : 0);
    const camZoom = 1 + zoomAmp * (0.5 + 0.5 * Math.sin(t * 0.006 + 0.4));
    ctx.save();
    ctx.translate(W / 2 + bobX, H / 2 + bobY);
    ctx.scale(camZoom, camZoom);
    ctx.translate(-W / 2, -H / 2);
    // Oversized base fill: the bob/zoom never exposes transparent canvas edges.
    ctx.fillStyle = "#0a101e";
    ctx.fillRect(-24, -24, W + 48, H + 48);
    // Image-space drawing: everything inside this save/restore works in artwork pixels (832 x
    // 1248) so decals sit on the painted lanes at any strip size.
    const bg = derbyCamBgImg_();
    const bgOk = !!(bg && bg.complete && bg.naturalWidth > 0);
    if (bgOk) {
      // Pillarboxed scene: fill the wings with a blurred copy of the painting first.
      if (BG_W * k < W - 0.5) {
        const wings = derbyCamWings_(bg, W, H, BG_W, BG_H, anchorY, V_SPAN);
        if (wings) ctx.drawImage(wings, -24, -24, W + 48, H + 48);
      }
    } else {
      // Fallback while the backdrop loads (or if it is missing): fill the whole strip so the
      // pillarbox wings aren't transparent.
      const strip = ctx.createLinearGradient(0, 0, 0, H);
      strip.addColorStop(0, "#0b1530");
      strip.addColorStop(0.24, "#16233f");
      strip.addColorStop(0.3, "#3b2318");
      strip.addColorStop(1, "#b05c36");
      ctx.fillStyle = strip;
      ctx.fillRect(-24, -24, W + 48, H + 48);
    }
    ctx.save();
    ctx.translate(offX, -cropTop);
    ctx.scale(k, k);
    // Keep image-space drawing (backdrop, stripes, checker) inside the artwork rectangle so it
    // never paints over the blurred wings on wide screens.
    ctx.beginPath();
    ctx.rect(0, 0, BG_W, BG_H);
    ctx.clip();
    if (bgOk) {
      ctx.drawImage(bg, 0, 0, BG_W, BG_H);
    } else {
      // Fallback track wedge while the backdrop loads (or if it is missing).
      const sFar = Math.max(0.3, sBottom + 0.4);
      const p0 = lanePt(-3, 0), p1 = lanePt(3, 0), p2 = lanePt(3, sFar), p3 = lanePt(-3, sFar);
      ctx.fillStyle = "#b8603a";
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y);
      ctx.closePath();
      ctx.fill();
    }
    // Scrolling ground pass: only dirt artifacts (scuff patches + pebble clods) anchored to fixed
    // track distances, so they move on their own toward the camera as the leader advances. The
    // full-width bands are gone — they read as noisy rectangles over the painting; the small
    // artifacts brighten with pace so the track still visibly speeds up into the sprint.
    const hash = (a, b) => {
      const h = Math.sin(a * 127.1 + b * 311.7 + 17.3) * 43758.5453;
      return h - Math.floor(h);
    };
    const sHiDecal = sBottom + 0.14;
    const depFar = CAM_GAP / S_MIN, depNear = CAM_GAP / sHiDecal;
    const sprintK = sprinting ? 1.25 : 1;
    const groundBoost = (0.7 + 0.6 * Math.min(1.2, paceNow)) * sprintK * calm;
    const gLo = camPos - depFar, gHi = camPos - depNear;
    // Dirt artifact tones come from the biome's own track colour (sampled from its broadcast
    // painting): clods and scuffs are pushed darker than the surface for contrast, with a pale
    // worn-patch / grit tone mixed toward warm white. Alphas are stronger than before so the
    // moving debris reads clearly against the dirt.
    const DIRT_RGB = {
      meadow: [186, 132, 92], usa: [213, 142, 88], australia: [200, 119, 74],
      japan: [212, 220, 228], india: [149, 98, 68], brazil: [192, 125, 84]
    };
    const dirtBase = DIRT_RGB[derbyBiome] || [165, 115, 78];
    const dirtTone = (mul, mixW) => "rgb(" + dirtBase.map(c =>
      Math.round(Math.max(0, Math.min(255, c * mul + 255 * (mixW || 0))))).join(",") + ")";
    const dirtDark = dirtTone(0.42);
    const dirtMid = dirtTone(0.62);
    const dirtEdge = dirtTone(0.45, 0.45);
    const dirtPale = dirtTone(0.3, 0.62);
    // Moving dirt artifacts: scuff patches and pebble clods anchored to the track rush toward the
    // camera, so the dirt surface itself visibly shifts. Deterministic per track position (same
    // world spot always looks the same).
    const SCUFF_GAP = 7.5;
    for (let i = Math.floor(gLo / SCUFF_GAP) - 1; i <= Math.ceil(gHi / SCUFF_GAP) + 1; i++) {
      const g = i * SCUFF_GAP;
      const h1 = hash(g * 0.53, 2.1), h2 = hash(g * 0.79, 5.7), h3 = hash(g * 1.31, 9.2);
      const d = camPos - (g + h2 * 3.4);
      if (d <= depNear || d >= depFar) continue;
      const s = CAM_GAP / d;
      const p = lanePt(-2.55 + h1 * 5.1, s);
      const fade = Math.max(0, 1 - d / depFar);
      const a = (0.24 + 0.14 * h3) * groundBoost * Math.pow(fade, 0.5);
      if (!(a > 0.008) || p.x < 0 || p.x > BG_W) continue;
      const rx = (14 + 18 * h3) * (0.55 + 0.45 * s);
      const ry = rx * 0.34;
      ctx.globalAlpha = Math.min(0.75, a);
      ctx.fillStyle = h3 > 0.46 ? dirtDark : dirtPale; // dark churned dirt or a pale worn patch
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      // A smaller offset blotch makes the patch read as an irregular scuff instead of an oval.
      ctx.beginPath();
      ctx.ellipse(p.x + rx * (h2 - 0.5) * 0.7, p.y + ry * 0.25, rx * 0.55, ry * 0.6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    const CLOD_GAP = 1.05;
    for (let i = Math.floor(gLo / CLOD_GAP) - 1; i <= Math.ceil(gHi / CLOD_GAP) + 1; i++) {
      const g = i * CLOD_GAP;
      const h1 = hash(g * 0.37, 1.7), h2 = hash(g * 0.91, 4.3), h3 = hash(g * 1.13, 7.9), h4 = hash(g * 1.49, 3.1);
      const d = camPos - (g + h2 * 0.8);
      if (d <= depNear || d >= depFar) continue;
      const s = CAM_GAP / d;
      const p = lanePt(-2.7 + h1 * 5.4, s);
      if (p.x < 4 || p.x > BG_W - 4 || p.y < 4 || p.y > BG_H - 4) continue;
      const fade = Math.max(0, 1 - d / depFar);
      const a = (0.42 + 0.3 * h3) * groundBoost * Math.pow(fade, 0.6);
      if (!(a > 0.008)) continue;
      const r = (2.2 + 2.7 * h3) * (0.6 + 0.5 * s);
      const dark = h4 > 0.28;
      // Contact shadow under the clod lifts it off the dirt (helps the pale clods read too).
      ctx.globalAlpha = Math.min(0.75, a * 0.55);
      ctx.fillStyle = dirtDark;
      ctx.beginPath();
      ctx.ellipse(p.x + r * 0.16, p.y + r * 0.34, r * 1.45, r * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = Math.min(0.92, a);
      ctx.fillStyle = dark ? (h4 > 0.58 ? dirtDark : dirtMid) : dirtPale;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r * 1.55, r * 0.68, 0, 0, Math.PI * 2);
      ctx.fill();
      if (dark) {
        // Lit top edge gives the clod some volume as it tumbles past.
        ctx.globalAlpha = Math.min(0.75, a * 0.75);
        ctx.fillStyle = dirtEdge;
        ctx.beginPath();
        ctx.ellipse(p.x - r * 0.25, p.y - r * 0.22, r * 0.7, r * 0.24, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    // Checkered band between two depth scales spanning the full track width (off -3..3); every
    // corner goes through lanePt so the band tilts and narrows with the painted lanes.
    const drawChecker = (sA, dS, rows, cols, alpha) => {
      if (!(alpha > 0) || !(dS > 0)) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      for (let r = 0; r < rows; r++) {
        const r0 = sA + (dS * r) / rows;
        const r1 = sA + (dS * (r + 1)) / rows;
        for (let c = 0; c < cols; c++) {
          const fa = -3 + (lanes * c) / cols;
          const fb = -3 + (lanes * (c + 1)) / cols;
          const a = lanePt(fa, r0), b = lanePt(fb, r0), d = lanePt(fb, r1), e = lanePt(fa, r1);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.lineTo(d.x, d.y);
          ctx.lineTo(e.x, e.y);
          ctx.closePath();
          ctx.fillStyle = (r + c) % 2 ? "#f8fafc" : "#111827";
          ctx.fill();
        }
      }
      ctx.restore();
    };
    // Starting gate: the same timber stall posts with brass lamps as the side view stand across
    // the lanes at the start line (one post at the left edge of each lane). Drawn in its own
    // image-space pass AFTER the runner sprites (see below) so the posts sit in front of the
    // line-up and a runner's hindquarters never show in front of the gate.
    // Lamps breathe amber at the gate, pulse red through 3·2·1 and flash green at GO, mirroring
    // the #view-derby cd-* classes; the gate recedes toward the bend and fades as the pack leaves.
    const START_SHOW_M = 28; // fades out over this distance from the start
    const drawStartGate = () => {
    if (leaderDist < START_SHOW_M + 4) {
      const s0 = CAM_GAP / camPos; // depth of the start line (1 while the pack is still at the gate)
      const aGate = Math.max(0, Math.min(1, 1 - Math.max(0, leaderDist - 4) / START_SHOW_M));
      const gateImg = derbyCamGateImg_();
      if (aGate > 0.02 && gateImg && gateImg.complete && gateImg.naturalWidth) {
        const viewEl = $("view-derby");
        let lamp = "idle";
        if (viewEl) {
          if (viewEl.classList.contains("cd-go")) lamp = "go";
          else if (viewEl.classList.contains("cd-3") || viewEl.classList.contains("cd-2") || viewEl.classList.contains("cd-1")) lamp = "cd";
        }
        let lampCore = "#fff6c2", lampGlow = "255, 205, 80", glowA = 0.78 * (0.74 + 0.26 * Math.sin(t * 0.007 + 0.5)), edge = "rgba(255,205,80,0.95)";
        if (lamp === "cd") {
          lampCore = "#ffd4d4"; lampGlow = "239, 68, 68"; edge = "rgba(239,68,68,0.95)";
          glowA = 0.95 * (0.64 + 0.36 * Math.abs(Math.sin(t * 0.009)));
        } else if (lamp === "go") {
          lampCore = "#d9fbe4"; lampGlow = "34, 197, 94"; edge = "rgba(34,197,94,0.95)"; glowA = 0.96;
        }
        // Size the stalls against the runner sprites (not just the backdrop scale) so they stand
        // about as tall as a runner on phones and desktops alike, shrinking as the gate recedes.
        const runnerH = runnerBaseW * (252 / 224);
        const gw = Math.max(5, (runnerH * 0.92 / k) * (95 / 360) * s0);
        const gh = gw * (360 / 95);
        // Back lanes first (higher lane offset sits higher on screen), front lanes last.
        for (let ii = 5; ii >= 0; ii--) {
          const off = ii - 3; // left boundary of lane ii
          const pt = lanePt(off, s0);
          const topY = pt.y - gh + gw * 0.12;
          ctx.globalAlpha = aGate * 0.34;
          ctx.fillStyle = "#1a0f08";
          ctx.beginPath();
          ctx.ellipse(pt.x + gw * 0.14, pt.y - gw * 0.05, gw * 0.8, gw * 0.22, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = aGate;
          ctx.drawImage(gateImg, pt.x - gw / 2, topY, gw, gh);
          // Brass-socket bulb + glow.
          const lx = pt.x + gw * 0.01, ly = topY + gh * 0.055;
          const r = gw * 0.2;
          const gr = r * 2.7;
          const rg = ctx.createRadialGradient(lx, ly, 0, lx, ly, gr);
          rg.addColorStop(0, "rgba(" + lampGlow + "," + (glowA * 0.9 * aGate).toFixed(3) + ")");
          rg.addColorStop(0.45, "rgba(" + lampGlow + "," + (glowA * 0.36 * aGate).toFixed(3) + ")");
          rg.addColorStop(1, "rgba(" + lampGlow + ",0)");
          ctx.fillStyle = rg;
          ctx.beginPath();
          ctx.arc(lx, ly, gr, 0, Math.PI * 2);
          ctx.fill();
          const bg = ctx.createRadialGradient(lx - r * 0.32, ly - r * 0.32, r * 0.08, lx, ly, r);
          bg.addColorStop(0, "#ffffff");
          bg.addColorStop(0.42, lampCore);
          bg.addColorStop(1, edge);
          ctx.fillStyle = bg;
          ctx.beginPath();
          ctx.arc(lx, ly, r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    }
    };
    // Finish line: rises from the bottom of the strip over the last 100 m and meets the leader's
    // feet as it crosses the stripe. The band extends toward the camera (rows at larger s).
    const remM = Math.max(0, roadM - leaderDist);
    const FINISH_SHOW_M = 100;
    if (remM <= FINISH_SHOW_M && leaderDist > 0) {
      const q = 1 - remM / FINISH_SHOW_M;
      const sLine = sBottom + (1 - sBottom) * q;
      const dS = 0.06 * sLine + 0.015;
      drawChecker(sLine, dS, 2, 12, 1);
      const ea = lanePt(-3, sLine), eb = lanePt(3, sLine);
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ea.x, ea.y);
      ctx.lineTo(eb.x, eb.y);
      ctx.stroke();
    }
    ctx.restore();
    // Disaster on-track overlay (wind, flood water, storm flash, dust/ice/mud tints): screen-space
    // over the painted backdrop but under the runners, matching the side view's .derby-fx layer.
    const fxOn = !!(derbyRace.fxType && derbyRace.fxStart != null && t >= derbyRace.fxStart && t < derbyRace.fxEnd);
    const fxType = fxOn ? derbyRace.fxType : "";
    const fxU = fxOn ? Math.max(0, Math.min(1, (t - derbyRace.fxStart) / Math.max(1, derbyRace.fxEnd - derbyRace.fxStart))) : 0;
    const fxDt = fxOn ? Math.max(0, t - derbyRace.fxStart) / 1000 : 0;
    if (fxOn) {
      const fxEnv = Math.min(1, fxU / 0.1) * Math.min(1, (1 - fxU) / 0.18);
      derbyCamDisasterFx_(ctx, W, H, fxType, t, fxU, fxDt, fxEnv);
    }
    // Collect visible runners, projected by depth (far first so nearer runners overlap them).
    const cast = derbyCast_ ? derbyCast_() : [];
    const numFor = h => { const i = cast.indexOf(h); return i >= 0 ? i + 1 : 1; };
    const picks = derbyRace.pickIds || [];
    const entries = [];
    const leadMs = (DERBY_CONFIG.phases && DERBY_CONFIG.phases.telegraphMs) || 600;
    // Longest each knock-out accident animation stays on the broadcast canvas (seconds since the
    // event fired). Quake/ice keep their entry longer than the sprite so the ground decal lingers.
    const ACC_LIFE = {
      explosion: 1.25, buck: 3.2, fight: 5.6, mouse: 2.0, fetch: 2.0,
      quakeFall: 4.0, floodSwept: 1.45, struck: 1.45, tornado: 1.1,
      rockfall: 1.2, ice: 3.5, cactus: 1.3, mud: 3.8
    };
    const accKindFor = r => {
      if (r.exploded) return "explosion";
      if (r.buck) return "buck";
      if (r.fight) return "fight";
      if (r.mouse) return "mouse";
      if (r.fetch) return "fetch";
      if (r.quakeFall) return "quakeFall";
      if (r.floodSwept) return "floodSwept";
      if (r.struck) return "struck";
      if (r.tornado) return "tornado";
      if (r.rockfall) return "rockfall";
      if (r.ice) return "ice";
      if (r.cactus) return "cactus";
      if (r.mud) return "mud";
      if (r.rabbitStop) return "rabbitStop";
      return "";
    };
    derbyRace.runners.forEach(r => {
      const el = r.el;
      if (!el || !r.horse) return;
      const kind = accKindFor(r);
      const hit = !!(kind && r.eventAt > 0 && t >= r.eventAt);
      const dtEv = hit ? Math.max(0, t - r.eventAt) / 1000 : 0;
      if (hit && ACC_LIFE[kind] && dtEv > ACC_LIFE[kind]) return;
      if (!hit) {
        if (el.style.visibility === "hidden") return;
        if (el.style.opacity !== "" && parseFloat(el.style.opacity) < 0.08) return;
      }
      const dnf = !(r.finish > 0);
      let p = 0, alpha = 1, exiting = 0;
      if (dnf) {
        if (kind === "rabbitStop") {
          p = derbyRunnerProgress_(r, Math.min(t, Math.max(0, r.eventAt - 1)));
        } else if (hit) {
          // Knock-out accident: anchor the runner where the event fired; the accident pose below
          // then animates it (flung, swept, sunk, spun, ...) in screen space from that spot.
          p = derbyRunnerProgress_(r, Math.max(0, r.eventAt));
        } else {
          p = derbyRunnerProgress_(r, t);
        }
        p = Math.max(0, Math.min(1, Number(p) || 0));
      } else if (t > r.finish) {
        // Run past the camera after the wire: a slower, decelerating exit that stays solid for
        // most of the way and only fades near the end (instead of vanishing right after crossing).
        const q = Math.min(1, (t - r.finish) / 1500);
        if (q >= 1) return;
        exiting = q;
        p = 1;
        alpha = Math.min(1, (1 - q) / 0.35);
      } else {
        p = Math.max(0, Math.min(1, Number(derbyRunnerProgress_(r, t)) || 0));
      }
      const off = r.laneIdx - 2.5;
      // Near-instant pace (1 = nominal race speed) so dust and speed streaks stop when a runner stalls.
      let v = 1;
      if (!exiting && p > 0.004) {
        const pPrev = Math.max(0, Math.min(1, Number(derbyRunnerProgress_(r, Math.max(0, t - 80))) || 0));
        v = Math.max(0, Math.min(1.3, (p - pPrev) / 0.0032));
        if (dnf && r.rabbitStop) v = 0;
      }
      if (hit) v = 0;
      const evOn = !!(r.eventAt > 0 && t >= r.eventAt);
      entries.push({
        r: r, p: p, s: 1, x: 0, y: 0, alpha: alpha, exiting: exiting, off: off, v: v,
        num: numFor(r.horse), picked: picks.indexOf(r.horse.id) >= 0,
        winner: !dnf && r.horse.id === derbyRace.winnerId && t >= r.finish,
        kind: hit ? kind : "", dtEv: dtEv, out: !!(hit && dnf),
        telegraph: !!(r.eventAt > 0 && t >= r.eventAt - leadMs && t < r.eventAt),
        jetOn: !!(r.jet && evOn),
        legsOn: !!(r.legs && evOn),
        superJumpOn: !!(r.superJump && evOn),
        beesOn: !!(r.bees && evOn),
        coneTrip: !!(r.cone && evOn && t < r.eventAt + (Number(r.tripMs) || 0))
      });
    });
    // Runner depths: instead of clamping far runners at the same depth, big gaps behind the focus
    // (the leader, or the finish once someone has crossed) are compressed gently, and each runner
    // keeps at least STEP of depth behind the one ahead so the pack never merges into a blob.
    // That minimum separation ramps in with how far the field has spread out: while everyone is
    // still tied at the gate the whole line-up shares s = 1, so they stand side by side right on
    // the painted starting line instead of stair-stepping back from it.
    // The smoothed value lags its target slightly, which lets runners glide through each other
    // during an overtake; the running order still follows distance.
    let minD = Infinity, maxD = -Infinity;
    entries.forEach(en => {
      if (en.exiting || en.out) return;
      const dM = en.p * roadM;
      if (dM < minD) minD = dM;
      if (dM > maxD) maxD = dM;
    });
    const sepK = maxD > minD ? Math.min(1, (maxD - minD) / 3) : 0;
    const focus = Math.min(roadM, entries.reduce((m, en) => Math.max(m, en.out ? 0 : en.p * roadM), 0));
    let prevS = 1 + STEP;
    entries.slice().sort((a, b) => b.p - a.p).forEach(en => {
      if (en.exiting) return; // crossed the line: exits on its own track below
      const gap = Math.max(focus - en.p * roadM, 0);
      const target = Math.min(S_MIN + (1 - S_MIN) / (1 + gap / GAP_HALF), prevS - STEP * sepK);
      prevS = target;
      const cur = en.r.bcS;
      en.r.bcS = cur == null ? target : cur + (target - cur) * 0.15;
    });
    entries.forEach(en => {
      // Crossed the line: runs past the camera, growing and fading toward the bottom edge.
      // Exiting runners ease out (fast off the line, then slowing) as they run past the camera.
      en.s = en.exiting ? 1 + (1 - Math.pow(1 - en.exiting, 2)) * 0.5 : Math.max(S_MIN, en.r.bcS);
      const pt = lanePt(en.off, en.s);
      en.x = sx(pt.x);
      en.y = sy(pt.y);
    });
    entries.sort((a, b) => a.s - b.s);
    // Overtake detection: compare each runner's running order now with ~0.45 s ago. A runner that
    // moved up gets an aggressive dust trail (smoothed per runner so it swells and fades), while
    // everyone else keeps only a light everyday kick-up.
    const OT_WIN = 450;
    const pNow = entries.map(en => en.p);
    const pPast = entries.map(en => {
      if (en.exiting || en.out || en.p <= 0.004) return en.p;
      const v = Number(derbyRunnerProgress_(en.r, Math.max(0, t - OT_WIN)));
      return Math.max(0, Math.min(1, Number.isFinite(v) ? v : en.p));
    });
    const rankIn = (arr, i) => {
      let r = 0;
      for (let j = 0; j < arr.length; j++) if (arr[j] > arr[i] || (arr[j] === arr[i] && j < i)) r++;
      return r;
    };
    entries.forEach((en, i) => {
      const target = Math.max(0, Math.min(1, rankIn(pPast, i) - rankIn(pNow, i)));
      const cur = en.r.bcDust;
      en.r.bcDust = cur == null ? target : cur + (target - cur) * 0.18;
      en.dust = en.r.bcDust;
    });
    // ---- image-space effects behind the runners: dust puffs + anime speed streaks ----
    ctx.save();
    ctx.translate(offX, -cropTop);
    ctx.scale(k, k);
    ctx.beginPath();
    ctx.rect(0, 0, BG_W, BG_H);
    ctx.clip();
    // Dust: trailing dust is shown only by a runner that is overtaking (its smoothed overtake surge
    // drives size and opacity); everyone else runs clean. The puffs stay right around the runner's
    // feet — they swell and thin out in place rather than streaming back up the lane — and reuse
    // the side view's dust-puff strip (tinted warm cream).
    const PUFF_LIFE = 380; // ms a puff takes to swell and fade at the feet
    const TRAIL_M = 0.9; // metres the cloud creeps back from the feet over its life (kept tight)
    const puffG = derbyCamPuffTinted_();
    if (puffG) {
      entries.forEach(en => {
        if (en.p <= 0.004 || en.v <= 0.02) return;
        const dust = en.dust || 0; // 0..1 overtake surge: trailing dust only shows while overtaking
        if (dust <= 0.04) return;
        const seed = hash(en.num, en.r.laneIdx);
        const trail = TRAIL_M * (1 + 0.4 * dust);
        const sizeK = 0.7 + 0.65 * dust;
        const strength = 0.92 * dust;
        for (let j = 0; j < 4; j++) {
          let age = (t / PUFF_LIFE + j / 4 + seed) % 1;
          if (age < 0) age += 1;
          const sP = en.s / (1 + (en.s * age * trail) / CAM_GAP);
          const y = VP_Y + (LEADER_Y - en.off * TILT - VP_Y) * sP;
          const lat = (hash(seed * 7.3, j + 1) - 0.5) * 0.34; // -0.17..0.17 lanes: hugs the feet
          const x = laneX(en.off + lat, y);
          const frame = Math.min(3, Math.floor(age * 4.4));
          const w = (20 + 46 * age) * (0.5 + 0.5 * en.s) * sizeK;
          const h = w * (80 / 128);
          const aIn = Math.min(1, age / 0.14);
          const aOut = Math.max(0, Math.min(1, (1 - age) / 0.45));
          const a = Math.min(1, strength * en.v) * calm * aIn * aOut * en.alpha;
          if (!(a > 0.01)) continue;
          ctx.globalAlpha = a;
          // Anchor the puff at the feet baseline so the cloud wraps the hooves/paws.
          ctx.drawImage(puffG, frame * 128, 0, 128, 80, x - w / 2, y - h * 0.82, w, h);
        }
      });
      ctx.globalAlpha = 1;
    }
    // Anime wind streaks: slim curved "whoosh" ribbons that stream from ahead of each runner (the
    // camera side, larger s) back past it toward the bend, following the painted lanes. Each streak
    // bends along its length in a gentle S/C swoosh (per-streak amplitude, wave count and phase, so
    // they are never straight lines), tapers to points at both ends, and carries a soft glow halo
    // plus a bright gradient core (fading tail, bright soft-tipped head). They travel instead of
    // just pulsing, flare in the sprint, and picks get a warm golden tint.
    const spK = sprinting ? 1.35 : 1;
    const STREAK_MS = 520; // ms a streak takes to travel from ahead of its runner to behind it
    const STREAK_LAT = [-0.38, -0.06, 0.26, 0.48];
    const STREAK_SEGS = 9;
    // Streak tint follows the track's own dirt: each biome's broadcast-painting dirt colour sampled
    // near the lanes and lightened toward warm white, so the gusts feel like the surface itself.
    // Picks keep the golden accent.
    const STREAK_TINT = {
      meadow: "221,193,173", usa: "234,199,172", australia: "228,187,165",
      japan: "234,238,242", india: "202,177,162", brazil: "224,190,170"
    };
    const trackTint = STREAK_TINT[derbyBiome] || "255,250,236";
    entries.forEach(en => {
      if (en.p <= 0.004 || en.v <= 0.02) return;
      const boost = (en.picked ? 1.12 : 1) * (en.winner ? 1.15 : 1);
      const col = en.picked ? "255,226,130" : trackTint;
      const seed = hash(en.num, en.r.laneIdx + 5);
      const speedK = Math.min(1.2, en.v);
      const lenBase = (0.2 + 0.16 * (sprinting ? 1 : 0)) * (0.45 + 0.55 * en.s) * en.s * (0.8 + 0.3 * speedK) * boost;
      const n = sprinting ? 4 : 3;
      const sFront = en.s + 0.1 * en.s;
      const sBack = Math.max(0.3, en.s - 0.42 * en.s);
      for (let j = 0; j < n; j++) {
        let q = (t / STREAK_MS + j / n + seed * 0.7 + en.r.laneIdx * 0.13) % 1;
        if (q < 0) q += 1;
        const len = lenBase * (0.72 + 0.55 * hash(seed * 3.7 + j * 1.3, en.num));
        const sHead = sFront + (sBack - sFront) * q;
        const sTail = sHead - len;
        if (!(sHead - sTail > 0.03)) continue;
        const env = Math.min(1, q / 0.12) * Math.min(1, (1 - q) / 0.28);
        // Per-streak thickness: most are wispy and thin, a few are fuller ribbons. Thicker ribbons
        // are drawn fainter so the thin lines stay the brightest, sharpest gusts.
        const widthK = 0.3 + 1.05 * Math.pow(hash(seed * 9.3 + j * 2.7, en.num + 6.1), 1.5);
        const thickFade = 0.95 / (0.55 + 0.9 * widthK);
        const a = Math.min(0.9, 0.72 * spK * boost * calm * speedK * thickFade) * env;
        if (!(a > 0.015)) continue;
        const lat0 = STREAK_LAT[j % STREAK_LAT.length] + (hash(seed, j + 9) - 0.5) * 0.08;
        // Swoosh shaping: each streak gets its own bend direction, amplitude, wave count and phase.
        const bendSign = hash(seed * 2.3 + j * 0.7, 4.1) < 0.5 ? -1 : 1;
        const bendAmp = (0.09 + 0.17 * hash(seed * 3.1 + j * 1.9, 4.4)) * bendSign;
        const bendWaves = 1.05 + 0.75 * hash(seed * 5.1, j + 2.2);
        const bendPh = hash(seed * 7.7, j + 3.3) * Math.PI * 2;
        const bendAt = u => bendAmp * (0.7 * Math.sin(Math.PI * u * bendWaves + bendPh) + 0.3 * Math.sin(Math.PI * u * bendWaves * 2.1 + bendPh * 1.7)) * (0.35 + 0.65 * u);
        const halfW = (0.032 + 0.024 * en.s) * (1 + 0.25 * (sprinting ? 1 : 0)) * widthK;
        const pass = wk => {
          const L = [], R = [];
          let c0 = null, c1 = null;
          for (let i = 0; i <= STREAK_SEGS; i++) {
            const u = i / STREAK_SEGS;
            const s = sTail + (sHead - sTail) * u;
            const prof = Math.pow(Math.sin(Math.PI * u), 0.75) * (0.55 + 0.45 * u); // pointed both ends, fuller toward head
            const off = lat0 + bendAt(u);
            const w = halfW * wk * prof;
            L.push(lanePt(en.off + off - w, s));
            R.push(lanePt(en.off + off + w, s));
            if (i === 0) c0 = lanePt(en.off + off, s);
            if (i === STREAK_SEGS) c1 = lanePt(en.off + off, s);
          }
          const g = ctx.createLinearGradient(c0.x, c0.y, c1.x, c1.y);
          g.addColorStop(0, "rgba(" + col + ",0)");
          g.addColorStop(0.5, "rgba(" + col + ",0.35)");
          g.addColorStop(0.88, "rgba(" + col + ",1)");
          g.addColorStop(1, "rgba(" + col + ",0.1)");
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.moveTo(L[0].x, L[0].y);
          for (let i = 1; i <= STREAK_SEGS; i++) ctx.lineTo(L[i].x, L[i].y);
          for (let i = STREAK_SEGS; i >= 0; i--) ctx.lineTo(R[i].x, R[i].y);
          ctx.closePath();
          ctx.fill();
        };
        ctx.globalAlpha = a * 0.3; // soft glow halo
        pass(2.3);
        ctx.globalAlpha = a; // bright core
        pass(1);
      }
    });
    ctx.globalAlpha = 1;
    ctx.restore();
    const sprites = derbyCamSprites_();
    const baseW = runnerBaseW;
    // Resolve each runner's sprite (front art when loaded, else the side strip) once so the label
    // layout and the draw pass agree on its size: front cells are taller than side-profile cells.
    // Back-markers keep their true depth scale for their screen position, but the drawn sprite has
    // a minimum size so the tail of the pack stays readable instead of shrinking to a speck.
    const MIN_SPRITE_SCALE = 0.4;
    entries.forEach(en => {
      const pair = sprites[en.r.horse.id] || {};
      const front = pair.front;
      const hasFront = !!(front && front.complete && front.naturalWidth > 0);
      const img = hasFront ? front : pair.side;
      en.img = img;
      en.cellW = img && img.naturalWidth ? img.naturalWidth / 8 : 192;
      en.cellH = img && img.naturalHeight ? img.naturalHeight : 112;
      en.w = baseW * Math.max(en.s, MIN_SPRITE_SCALE);
      en.h = en.w * (en.cellH / en.cellW);
    });
    // ---- accident / event poses (broadcast): screen-space offsets anchored to each runner's lane ----
    const fightEntries = entries.filter(en => en.kind === "fight");
    const fightMid = fightEntries.length ? {
      x: fightEntries.reduce((s, en) => s + en.x, 0) / fightEntries.length,
      y: fightEntries.reduce((s, en) => s + en.y, 0) / fightEntries.length
    } : null;
    entries.forEach(en => {
      const sc = en.h / 44;
      const pose = { dx: 0, dy: 0, rot: 0, wx: 0, wy: 0, wrot: 0, scale: 1, flip: false, alpha: 1, spriteHidden: false, noShadow: false, filter: "" };
      const r = en.r, dt = en.dtEv, kind = en.kind;
      // Earthquake jitter for everyone still on their feet during the quake window.
      if (fxType === "quake" && !en.out) {
        pose.dx += Math.sin(t * 0.09 + en.num * 1.7) * 1.4 * sc;
        pose.dy += Math.cos(t * 0.11 + en.num * 2.3) * 1.1 * sc;
      }
      if (en.telegraph) {
        pose.dx += Math.sin(t * 0.05 + en.num) * 1.6 * sc;
        pose.rot += Math.sin(t * 0.06 + en.num) * 0.04;
      }
      // Snake runners: with no legs the front-view sprite reads as gliding, so weave side to side
      // with the stride and rise/bob in occasional bursts (the shadow stays planted on the lane).
      // These are draw-only offsets (wx/wy/wrot): the label layout and collision boxes keep using
      // the snake's stable lane centre, otherwise its weaving wall would shove every other
      // runner's pill around every frame.
      if (r.horse.species === "snake" && !en.out && !kind && en.v > 0.02) {
        const sp = Math.min(1.3, en.v);
        const ph = (Number(r.phase) || 0) + r.laneIdx * 1.3;
        const weave = Math.sin(t * 0.017 + ph) * 0.72 + Math.sin(t * 0.031 + ph * 1.9) * 0.28;
        pose.wx += weave * en.w * 0.17 * sp;
        pose.wrot += weave * 0.075 * sp;
        // Slow gate opens and closes so the bob comes in bursts rather than every stride.
        const gate = Math.max(0, Math.sin(t * 0.0034 + ph * 2.1));
        const bob = Math.abs(Math.sin(t * 0.015 + ph)) * gate;
        pose.wy -= bob * en.h * 0.15 * sp;
      }
      if (kind === "explosion") {
        pose.dx = r.boostX * dt * sc;
        pose.dy = (-(160 + r.boostY) * dt + 260 * dt * dt) * sc;
        pose.rot = (r.spin * Math.PI / 180) * dt;
        pose.alpha = Math.max(0, Math.min(1, 1 - dt / 1.15));
        pose.noShadow = dt > 0.15;
      } else if (kind === "buck") {
        pose.dx = -215 * dt * sc;
        pose.flip = true;
        pose.alpha = dt > 2.4 ? Math.max(0, 1 - (dt - 2.4) / 0.6) : 1;
        pose.noShadow = dt > 0.2;
      } else if (kind === "fight") {
        const isDog = r.horse.species === "dog";
        const k = Math.min(1, dt / 0.32);
        const jig = Math.sin(dt * 16 + (isDog ? 0 : 1.7)) * 2.2 * sc;
        pose.dx = (fightMid.x - en.x) * k + (isDog ? 5 : -5) * sc + jig;
        pose.dy = (fightMid.y - en.y) * k + (isDog ? 14 : -14) * sc * k;
        pose.rot = Math.sin(dt * 18 + (isDog ? 0 : 2)) * 0.1 * k;
        pose.flip = isDog;
        pose.alpha = dt > 4.5 ? Math.max(0, 1 - (dt - 4.5) / 0.9) : 1;
        pose.noShadow = k > 0.5;
      } else if (kind === "mouse") {
        pose.flip = true;
        const chase = Math.max(0, dt - 0.16);
        pose.dx = -(30 * dt + 165 * chase) * sc;
        pose.dy = 42 * chase * sc + Math.abs(Math.sin(chase * 10)) * 4 * sc;
        pose.rot = Math.abs(Math.sin(chase * 10)) * -0.08;
        pose.scale = 1 + 0.22 * chase;
        pose.alpha = dt > 1.35 ? Math.max(0, 1 - (dt - 1.35) / 0.55) : 1;
        pose.noShadow = dt > 0.1;
      } else if (kind === "fetch") {
        pose.flip = true;
        const chase = Math.max(0, dt - 0.14);
        pose.dx = -(30 * dt + 185 * chase) * sc;
        pose.dy = 46 * chase * sc + Math.abs(Math.sin(chase * 8.5)) * 5 * sc;
        pose.scale = 1 + 0.22 * chase;
        pose.alpha = dt > 1.35 ? Math.max(0, 1 - (dt - 1.35) / 0.55) : 1;
        pose.noShadow = dt > 0.1;
      } else if (kind === "quakeFall") {
        const k = Math.min(1, dt / 0.55);
        pose.dy = k * k * 20 * sc;
        pose.rot = (k * 26) * Math.PI / 180;
        pose.alpha = Math.max(0, 1 - Math.max(0, dt - 0.25) / 0.6);
        pose.spriteHidden = dt > 0.9;
        pose.noShadow = dt > 0.2;
      } else if (kind === "floodSwept") {
        pose.dx = -110 * dt * sc + Math.sin(dt * 6 + r.phase) * 14 * sc;
        pose.dy = -55 * dt * sc + Math.sin(dt * 7 + r.phase) * 3.5 * sc;
        pose.rot = (Math.sin(dt * 5 + r.phase) * 12) * Math.PI / 180;
        pose.alpha = Math.max(0, 1 - Math.max(0, dt - 0.75) / 0.7);
        pose.noShadow = dt > 0.15;
      } else if (kind === "struck") {
        pose.dy = -7 * Math.sin(Math.min(1, dt / 0.3) * Math.PI) * sc;
        pose.rot = (Math.min(1, dt / 0.22) * 84) * Math.PI / 180;
        pose.alpha = Math.max(0, 1 - Math.max(0, dt - 0.9) / 0.55);
        pose.filter = "brightness(0.55) saturate(0.4)";
        pose.noShadow = dt > 0.2;
      } else if (kind === "tornado") {
        pose.dx = Math.sin(dt * 10 + r.phase) * 14 * sc + 26 * dt * sc;
        pose.dy = (-(140 + r.boostY) * dt + 90 * dt * dt) * sc;
        pose.rot = -(Math.abs(r.spin) || 420) * Math.PI / 180 * dt;
        pose.alpha = Math.max(0, Math.min(1, 1 - dt / 1.0));
        pose.noShadow = dt > 0.1;
      } else if (kind === "rockfall") {
        const hitK = Math.min(1, dt / 0.26);
        pose.dy = hitK * 4 * sc;
        pose.rot = (hitK * 8) * Math.PI / 180;
        pose.alpha = Math.max(0, 1 - Math.max(0, dt - 0.6) / 0.5);
        pose.noShadow = dt > 0.26;
      } else if (kind === "ice") {
        const dir = (Number(r.spin) || 1) >= 0 ? 1 : -1;
        pose.dx = dir * 92 * dt * sc;
        pose.dy = Math.sin(dt * 10 + r.phase) * 3 * sc;
        pose.rot = (dir * 540 * Math.PI / 180) * dt;
        pose.alpha = Math.max(0, 1 - Math.max(0, dt - 0.75) / 0.6);
        pose.spriteHidden = dt > 1.4;
        pose.noShadow = dt > 0.15;
      } else if (kind === "cactus") {
        pose.dx = 38 * dt * sc + Math.sin(dt * 28) * 2 * sc;
        pose.dy = -22 * Math.abs(Math.sin(Math.min(1, dt / 0.45) * Math.PI)) * sc;
        pose.rot = (Math.sin(dt * 24) * 14) * Math.PI / 180;
        pose.alpha = Math.max(0, 1 - Math.max(0, dt - 0.6) / 0.5);
        pose.noShadow = dt > 0.35;
      } else if (kind === "mud") {
        const k = Math.min(1, dt / 0.85);
        pose.dy = k * 15 * sc;
        pose.rot = (Math.sin(dt * 9 + r.phase) * 9) * Math.PI / 180;
        pose.alpha = Math.max(0, 1 - Math.max(0, dt - 0.8) / 0.55);
        pose.spriteHidden = dt > 1.45;
        pose.noShadow = true;
      } else if (kind === "rabbitStop") {
        pose.dx = Math.sin(t * 0.03 + r.phase) * 0.8 * sc;
      } else if (en.superJumpOn) {
        const sdt = Math.max(0, t - r.eventAt) / 1000;
        pose.dy = -Math.abs(Math.sin(sdt * Math.PI * 1.7 + r.phase)) * en.h * 0.55;
        pose.scale = 1.04;
        pose.noShadow = pose.dy < -en.h * 0.08;
      } else if (en.coneTrip) {
        const j = Math.max(0, t - r.eventAt) / 1000;
        pose.rot = (Math.sin(j * 26) * 14) * Math.PI / 180;
        pose.dx = Math.sin(j * 30) * 1.5 * sc;
        pose.dy = -Math.abs(Math.sin(Math.min(1, j / 0.35) * Math.PI)) * 3 * sc;
      }
      en.pose = pose;
    });
    // Everything track-attached from here on (ground decals, runners, event props, name pills) is
    // clipped to the sharp painted scene so nothing spills onto the blurred pillarbox wings.
    ctx.save();
    if (sceneR > sceneL) {
      ctx.beginPath();
      ctx.rect(sceneL, 0, sceneR - sceneL, H);
      ctx.clip();
    }
    // Ground decals (quake cracks, ice patches, mud pits, cacti) sit under the runners.
    entries.forEach(en => {
      const pose = en.pose, dt = en.dtEv, kind = en.kind, sc = en.h / 44;
      if (kind === "quakeFall") {
        const a = Math.min(1, dt / 0.25) * Math.max(0, 1 - Math.max(0, dt - 2.9) / 1.0);
        derbyCamCrack_(ctx, en.x, en.y + 2 * sc, en.w * 0.62, a);
      } else if (kind === "ice") {
        const a = Math.min(1, dt / 0.12) * Math.max(0, 1 - Math.max(0, dt - 2.6) / 0.9);
        derbyCamIcePatch_(ctx, en.x, en.y + 2 * sc, en.w * 0.5, a);
      } else if (kind === "mud") {
        const a = Math.min(1, dt / 0.15) * Math.max(0, 1 - Math.max(0, dt - 2.9) / 0.9);
        derbyCamMudPit_(ctx, en.x, en.y + 3 * sc, en.w * 0.52, a);
      } else if (kind === "cactus") {
        const a = Math.max(0, 1 - Math.max(0, dt - 1.0) / 0.45);
        derbyCamCactus_(ctx, en.x - en.w * 0.18, en.y + 2 * sc, en.h * 0.85, a);
      }
    });
    // Full name pills belong to the leading two racers right now; everyone else (picks included)
    // gets the small number badge. No carry-over: an overtaken leader drops to its small badge
    // immediately instead of keeping a stale name pill down the order.
    const ranked = entries.filter(en => !en.exiting && !en.out).sort((a, b) => b.p - a.p);
    const rankNow = new Map();
    ranked.forEach((en, i) => rankNow.set(en, i));
    entries.forEach(en => {
      en.fullLabel = rankNow.has(en) && rankNow.get(en) <= 1;
    });
    const labelFont = fs => "800 " + fs.toFixed(1) + "px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
    // Every runner sprite is an obstacle for the labels, so a name pill is nudged away from any
    // animal (not just other labels) and never hides a racer behind it.
    const placed = [];
    entries.forEach(en => {
      if (en.pose.spriteHidden || en.exiting) return;
      placed.push({ x: en.x + en.pose.dx - en.w / 2, y: en.y + en.pose.dy - en.h * (106 / 112), w: en.w, h: en.h, own: en });
    });
    const overlaps = (x, y, w, h, own) => placed.some(b => b.own !== own && x < b.x + b.w + 2 && x + w + 2 > b.x && y < b.y + b.h + 2 && y + h + 2 > b.y);
    // Label layout: name pills for the current top two are placed first (leader, then runner-up),
    // then the small number badges in fixed racer-number order, so the placement order never
    // reshuffles as runners move. Each label remembers its slot role relative to its own runner
    // (below, above, left/right variations, side) and keeps it for as long as it clears every
    // sprite and already-placed label. When a badge turns into a name pill, it keeps its role if
    // possible; a neighbour whose slot got covered moves once to the nearest free role instead of
    // the whole set hopping around.
    const labelAt = new Map();
    const items = [];
    entries.forEach(en => {
      // Finishers keep no pill/badge after crossing — their label disappears with their exit.
      if (en.exiting) return;
      // Knocked-out runners keep their event animation clear of name pills (the stopped rabbit and
      // the brief telegraph still get their label/badge).
      if (en.pose.spriteHidden || en.pose.alpha < 0.3) return;
      if (en.out && en.kind !== "rabbitStop") return;
      const fs = Math.max(8, Math.min(13, 8.2 + 4.2 * en.s));
      const pxx = en.x + en.pose.dx, pyy = en.y + en.pose.dy;
      if (!en.fullLabel) {
        const d = Math.max(16, Math.min(22, fs * 1.75));
        items.push({ en, compact: true, fs, pxx, pyy, lw: d, lh: d, d });
        return;
      }
      ctx.font = labelFont(fs);
      const name = en.r.horse.name || "";
      const tw = ctx.measureText(name).width;
      const badge = fs * 1.32;
      const padR = fs * 0.62, padL = fs * 0.16;
      const starW = en.picked ? fs * 1.05 : 0;
      const lw = badge + padL + tw + fs * 0.28 + starW + padR;
      const lh = fs * 1.72;
      items.push({ en, compact: false, fs, pxx, pyy, lw, lh, tw, badge, padL, star: en.picked });
    });
    items.sort((a, b) => {
      if (a.compact !== b.compact) return a.compact ? 1 : -1;
      if (!a.compact) return (rankNow.get(a.en) || 0) - (rankNow.get(b.en) || 0);
      return a.en.num - b.en.num;
    });
    const ROLE_COUNT = 8;
    items.forEach(it => {
      const en = it.en, fs = it.fs, lw = it.lw, lh = it.lh;
      const cx = it.pxx - lw / 2;
      const wantY = it.pyy + (it.compact ? fs * 0.3 : fs * 0.55);
      const aboveY = it.pyy - en.h * (106 / 112) - lh - (it.compact ? fs * 0.2 : fs * 0.3);
      const shiftX = lw + 4;
      const sideY = it.pyy - en.h * 0.62 - lh / 2;
      const posFor = role => {
        switch (role) {
          case 0: return [cx, wantY];
          case 1: return [cx, aboveY];
          case 2: return [cx - shiftX, wantY];
          case 3: return [cx + shiftX, wantY];
          case 4: return [cx - shiftX, aboveY];
          case 5: return [cx + shiftX, aboveY];
          case 6: return [it.pxx + en.w * 0.5 + 3, sideY];
          default: return [it.pxx - en.w * 0.5 - 3 - lw, sideY];
        }
      };
      const clampX = x => Math.max(sceneL + 3, Math.min(sceneR - lw - 3, x));
      const clampY = y => Math.max(3, Math.min(H - lh - 3, y));
      const tryRole = role => {
        const p = posFor(role);
        const x = clampX(p[0]), y = clampY(p[1]);
        return overlaps(x, y, lw, lh, en) ? null : { x: x, y: y, role: role };
      };
      const prev = en.r.bcRole;
      let hit = null;
      if (prev != null && prev >= 0 && prev < ROLE_COUNT) hit = tryRole(prev);
      if (!hit) {
        for (let role = 0; role < ROLE_COUNT && !hit; role++) {
          if (role === prev) continue;
          hit = tryRole(role);
        }
      }
      if (!hit) {
        // Emergency grid search around the runner if every local role is blocked.
        const stepX = lw + 2, stepY = lh + 2;
        const slots = [];
        for (let b = -7; b <= 7; b++) {
          for (let a = -6; a <= 6; a++) {
            if (!a && !b) continue;
            const px = clampX(cx + a * stepX), py = clampY(aboveY + b * stepY);
            if (!overlaps(px, py, lw, lh, en)) slots.push({ x: px, y: py, cost: Math.hypot(a * stepX, b * stepY) });
          }
        }
        slots.sort((p, q) => p.cost - q.cost);
        hit = slots[0] ? { x: slots[0].x, y: slots[0].y } : { x: clampX(cx), y: clampY(aboveY) };
        hit.role = -1;
      }
      en.r.bcRole = hit.role;
      placed.push({ x: hit.x, y: hit.y, w: lw, h: lh, own: en });
      if (it.compact) labelAt.set(en, { compact: true, d: it.d, lx: hit.x, ly: hit.y, fs: fs, picked: en.picked });
      else labelAt.set(en, { lx: hit.x, ly: hit.y, lw: lw, lh: lh, fs: fs, badge: it.badge, padL: it.padL, tw: it.tw, star: en.picked });
    });
    // Jet-pack flames belong BEHIND the runner (the pack is on its back), so they are drawn in
    // the under-sprite pass, before the runners; every other event prop stays over the sprites.
    // The exhaust is a layered painterly plume (soft halo, orange outer flame, golden middle and
    // white-blue core with swaying tip + drifting embers) matching the side view's new flame.
    entries.forEach(en => {
      if (!en.jetOn) return;
      const pose = en.pose;
      if (pose.spriteHidden || pose.alpha < 0.3) return;
      const r = en.r, w = en.w, h = en.h;
      const px = en.x + pose.dx + pose.wx, py = en.y + pose.dy + pose.wy;
      const pa = pose.alpha == null ? 1 : pose.alpha;
      const ph = (Number(r.phase) || 0) + r.laneIdx;
      const fl = 0.92 + 0.06 * Math.sin(t * 0.071 + ph) + 0.04 * Math.sin(t * 0.23 + ph * 1.7);
      const fh = h * 0.68 * fl;
      const sway = Math.sin(t * 0.045 + ph) * h * 0.02;
      ctx.save();
      // The tortoise faces the camera, so the exhaust streams back behind it: nozzle tucked behind
      // the shell's left shoulder with the plume angled up-left (~60° above horizontal), instead
      // of shooting down across the body.
      ctx.translate(px - w * 0.22, py - h * 0.4);
      ctx.rotate(2.618); // local +y points 60° above left-horizontal (up-left, behind the runner)
      const plume = (len, halfW, fill, ox, alpha) => {
        const sx = ox || 0;
        ctx.globalAlpha = pa * alpha;
        ctx.beginPath();
        ctx.moveTo(sx, -len * 0.06);
        ctx.bezierCurveTo(sx + halfW * 1.15, len * 0.1, sx + halfW * 0.95 + sway * 0.6, len * 0.42, sx + sway, len * 0.72);
        ctx.quadraticCurveTo(sx + sway * 1.2 + halfW * 0.1, len * 0.92, sx + sway * 1.4, len);
        ctx.quadraticCurveTo(sx + sway * 1.2 - halfW * 0.1, len * 0.92, sx + sway * 0.7, len * 0.72);
        ctx.bezierCurveTo(sx - halfW * 0.95 + sway * 0.6, len * 0.42, sx - halfW * 1.15, len * 0.1, sx, -len * 0.06);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      };
      let g = ctx.createLinearGradient(0, 0, 0, fh * 1.22);
      g.addColorStop(0, "rgba(255, 190, 90, 0.55)");
      g.addColorStop(0.5, "rgba(251, 120, 50, 0.26)");
      g.addColorStop(1, "rgba(239, 68, 68, 0)");
      plume(fh * 1.22, h * 0.215, g, 0, 0.55);
      g = ctx.createLinearGradient(0, -h * 0.02, 0, fh);
      g.addColorStop(0, "#ffe08a");
      g.addColorStop(0.18, "#fdba4d");
      g.addColorStop(0.5, "#fb7a2c");
      g.addColorStop(0.8, "rgba(239, 68, 68, 0.78)");
      g.addColorStop(1, "rgba(153, 27, 27, 0)");
      plume(fh, h * 0.165, g, 0, 0.94);
      g = ctx.createLinearGradient(0, 0, 0, fh * 0.78);
      g.addColorStop(0, "#fffdf0");
      g.addColorStop(0.3, "#fff0a6");
      g.addColorStop(0.68, "#ffc93c");
      g.addColorStop(1, "rgba(251, 146, 60, 0)");
      plume(fh * 0.74, h * 0.1, g, sway * 0.4, 0.95);
      g = ctx.createLinearGradient(0, 0, 0, fh * 0.46);
      g.addColorStop(0, "rgba(224, 242, 254, 0.98)");
      g.addColorStop(0.45, "rgba(255, 255, 255, 0.95)");
      g.addColorStop(1, "rgba(186, 230, 253, 0)");
      plume(fh * 0.44, h * 0.055, g, sway * 0.15, 0.92);
      // Embers drifting off the tail.
      for (let i = 0; i < 6; i++) {
        const life = 0.42 + 0.12 * (i % 3);
        const q = ((t / 1000) / life + i * 0.173 + ph * 0.11) % 1;
        const ex = Math.sin(i * 2.3 + ph) * h * 0.075 + sway * q * 1.5;
        const ey = fh * (0.3 + q * 1.1);
        const rad = Math.max(0.6, h * (0.016 + 0.01 * (1 - q)));
        ctx.globalAlpha = pa * (1 - q) * 0.85;
        ctx.fillStyle = i % 2 ? "#fde68a" : "#fdba74";
        ctx.beginPath();
        ctx.arc(ex, ey, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });
    entries.forEach(en => {
      const r = en.r, el = r.el;
      const img = en.img, cellW = en.cellW, cellH = en.cellH;
      const w = en.w, h = en.h;
      const x = en.x, y = en.y;
      const pose = en.pose;
      const pa = pose.alpha == null ? 1 : pose.alpha;
      if (pose.spriteHidden || en.alpha * pa <= 0.01) return;
      const cx = x + pose.dx + pose.wx, cy = y + pose.dy + pose.wy;
      const sc = pose.scale || 1;
      if (!pose.noShadow) {
        ctx.save();
        ctx.globalAlpha = en.alpha * pa;
        ctx.beginPath();
        ctx.ellipse(cx, y + Math.max(0, pose.dy * 0.85) + h * 0.03, w * 0.34 * sc, Math.max(1.6, h * 0.10 * sc), 0, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(10,8,4,0.32)";
        ctx.fill();
        ctx.restore();
      }
      let frame = 0, nextFrame = -1, blend = 0;
      const spr = el.querySelector ? el.querySelector(".derby-sprite") : null;
      if (spr) {
        const f = parseInt(spr.style.getPropertyValue("--frame"), 10);
        if (f >= 0 && f <= 7) frame = f;
      }
      // Frame-to-frame smoothing: the gait keeps a continuous cycle phase, so mid-step cross-fade
      // the current pose into the next one. Holds crisp at both ends of each frame and reaches a
      // full swap exactly at the step, so the 8-frame strip advances without a hard snap.
      const rig = el._derbyRig;
      if (rig && typeof rig.phase === "number" && !en.out && !en.kind) {
        const fr = rig.phase * 8;
        const fi = Math.floor(fr);
        const f0 = ((fi % 8) + 8) % 8;
        const t0 = fr - fi;
        const bt = Math.max(0, Math.min(1, (t0 - 0.12) / 0.76));
        blend = bt * bt * (3 - 2 * bt);
        if (blend > 0.02) {
          frame = f0;
          nextFrame = (f0 + 1) % 8;
        }
      }
      ctx.save();
      ctx.globalAlpha = en.alpha * pa;
      ctx.translate(cx, cy);
      if (pose.rot || pose.wrot) ctx.rotate(pose.rot + pose.wrot);
      if (pose.flip) ctx.scale(-1, 1);
      if (sc !== 1) ctx.scale(sc, sc);
      if (pose.filter) { try { ctx.filter = pose.filter; } catch (e) {} }
      if (img && img.complete && img.naturalWidth) {
        const top = -h * (106 / 112);
        ctx.drawImage(img, frame * cellW, 0, cellW, cellH, -w / 2, top, w, h);
        if (nextFrame >= 0 && blend > 0.02) {
          ctx.globalAlpha = en.alpha * pa * blend;
          ctx.drawImage(img, nextFrame * cellW, 0, cellW, cellH, -w / 2, top, w, h);
        }
      } else {
        ctx.fillStyle = r.horse.color || "#94a3b8";
        ctx.beginPath();
        ctx.ellipse(0, -h * 0.45, w * 0.32, h * 0.32, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      if (en.winner) {
        ctx.save();
        ctx.globalAlpha = en.alpha * pa * 0.7;
        ctx.strokeStyle = "#fde047";
        ctx.lineWidth = Math.max(1.5, 2.4 * en.s);
        ctx.beginPath();
        ctx.ellipse(cx, cy - h * 0.05, w * 0.46, h * 0.16, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    });
    // Starting gate posts sit in front of the lined-up runners (labels still draw on top).
    ctx.save();
    ctx.translate(offX, -cropTop);
    ctx.scale(k, k);
    ctx.beginPath();
    ctx.rect(0, 0, BG_W, BG_H);
    ctx.clip();
    drawStartGate();
    ctx.restore();
    // ---- broadcast accident / event props drawn over the runners ----
    const fightProps = entries.filter(en => en.kind === "fight");
    let fightNow = null;
    if (fightProps.length) {
      fightNow = {
        x: fightProps.reduce((s, en) => s + en.x + en.pose.dx, 0) / fightProps.length,
        y: fightProps.reduce((s, en) => s + en.y + en.pose.dy, 0) / fightProps.length,
        h: Math.max.apply(null, fightProps.map(en => en.h))
      };
    }
    entries.forEach(en => {
      const r = en.r, sc = en.h / 44, dt = en.dtEv, kind = en.kind, pose = en.pose;
      const x = en.x, y = en.y, w = en.w, h = en.h, pa = pose.alpha == null ? 1 : pose.alpha;
      const px = x + pose.dx, py = y + pose.dy;
      if (kind === "explosion" && dt <= 0.75) {
        const k = dt / 0.75;
        derbyCamBoom_(ctx, x + r.boostX * dt * sc * 0.35, y - h * 0.45, (0.55 + 1.55 * k) * h * 0.85, 1 - k, k * 80 * Math.PI / 180);
      } else if (kind === "buck" && dt <= 1.3) {
        const rx = x + 24 * sc + r.flyVx * dt * sc;
        const ry = y - h * 0.5 + (r.flyVy * dt + 0.5 * 430 * dt * dt) * sc;
        const ra = Math.max(0, 1 - Math.max(0, dt - 0.55) / 0.7);
        derbyCamRider_(ctx, rx, ry, sc * 1.1, r.flySpin * dt * Math.PI / 180, ra);
      } else if (kind === "fight") {
        // Brawl spark sits between the two fighters (drawn once, on the first fighter).
        if (fightNow && fightProps[0] === en) {
          const fa = dt > 4.5 ? Math.max(0, 1 - (dt - 4.5) / 0.9) : 1;
          derbyCamBrawl_(ctx, (fightProps[0].x + fightProps[0].pose.dx + (fightProps[1] ? fightProps[1].x + fightProps[1].pose.dx : fightProps[0].x)) / 2,
            (fightProps[0].y + fightProps[0].pose.dy + (fightProps[1] ? fightProps[1].y + fightProps[1].pose.dy : fightProps[0].y)) / 2 - fightNow.h * 0.42,
            fightNow.h * 0.52, t, fa);
        }
      } else if (kind === "mouse" && dt <= 2.0) {
        const ma = dt > 1.35 ? Math.max(0, 1 - (dt - 1.35) / 0.55) : 1;
        const mx = x + (31 - 245 * dt) * sc;
        const my = y - h * 0.3 - Math.abs(Math.sin(dt * 22)) * 6 * sc;
        derbyCamMouse_(ctx, mx, my, Math.max(2.2, h * 0.13), ma, false);
      } else if (kind === "fetch" && dt <= 2.0) {
        const ba = dt > 1.35 ? Math.max(0, 1 - (dt - 1.35) / 0.55) : 1;
        const bx = x + (34 - 255 * dt) * sc;
        const by = y - h * 0.35 - Math.abs(Math.sin(dt * 7.5)) * 21 * sc;
        derbyCamBall_(ctx, bx, by, Math.max(2.6, h * 0.15), ba, dt * 520 * Math.PI / 180);
      } else if (kind === "struck" && dt <= 0.35) {
        derbyCamBolt_(ctx, x, y - h * 2.1, h * 2.0, 1 - dt / 0.35);
      } else if (kind === "tornado" && !r.tornadoSecond && dt <= 1.05) {
        const fa = Math.max(0, 1 - Math.max(0, dt - 0.55) / 0.5);
        derbyCamFunnel_(ctx, x + 19 * sc + Math.sin(dt * 6) * 8 * sc, y + 4 * sc, h * 2.1, t, fa);
      } else if (kind === "rockfall" && dt <= 0.95) {
        const hitK = Math.min(1, dt / 0.26);
        const ra = Math.max(0, 1 - Math.max(0, dt - 0.55) / 0.4);
        derbyCamRock_(ctx, x + 10 * sc, y - h * 0.1 + (-94 + 97 * hitK * hitK) * sc, Math.max(5, h * 0.32), ra, hitK * 40 * Math.PI / 180);
      } else if (kind === "rabbitStop") {
        derbyCamStopSign_(ctx, px, py - h * (106 / 112) - h * 0.16, Math.max(5, h * 0.18), 1);
      } else if (kind === "cactus") {
        // cactus drawn in the ground-decal pass; nothing else to add here
      } else if (r.cone && r.eventAt > 0) {
        // Traffic cone: world-anchored just ahead of the tripped runner's trip spot, then kicked
        // tumbling down the lane after the runner hits it.
        const pTrip = Math.max(0, Math.min(1, Number(derbyRunnerProgress_(r, r.eventAt)) || 0));
        const dP = pTrip - en.p;
        const hitC = t >= r.eventAt;
        const j = Math.max(0, t - r.eventAt) / 1000;
        if (Math.abs(dP) <= 0.04 && (!hitC || j <= 1.4)) {
          const coneX = x + w * 0.42 + dP * 1900 * sc;
          const coneY = y + 4 * sc;
          let ox = 0, oy = 0, crot = 0, ca = 1;
          if (hitC) {
            ox = 60 * j * sc;
            oy = (-150 * j + 0.5 * 430 * j * j) * sc;
            crot = j * 9;
            ca = Math.max(0, 1 - Math.max(0, j - 1.0) / 0.4);
          }
          if (ca > 0.01) derbyCamCone_(ctx, coneX + ox, coneY + oy, h * 0.52, crot, ca);
        }
      }
      if (en.beesOn) derbyCamBees_(ctx, px, py - h * 0.55, h * 0.55, t, 1);
      if (en.legsOn) {
        ctx.save();
        ctx.strokeStyle = r.horse.color || "#1e8050";
        ctx.lineWidth = Math.max(1.4, h * 0.065);
        ctx.lineCap = "round";
        for (let i = 0; i < 3; i++) {
          const lx = px - w * 0.22 + i * w * 0.2;
          const swing = Math.sin(t * 0.045 + i * 2.1) * h * 0.09;
          ctx.beginPath();
          ctx.moveTo(lx, py - h * 0.1);
          ctx.lineTo(lx + swing, py + h * 0.02);
          ctx.stroke();
        }
        ctx.restore();
      }
      if (en.superJumpOn) {
        const g = ctx.createRadialGradient(px, py - h * 0.45, 0, px, py - h * 0.45, h * 0.75);
        g.addColorStop(0, "rgba(253, 224, 71, 0.32)");
        g.addColorStop(1, "rgba(253, 224, 71, 0)");
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(px, py - h * 0.45, h * 0.75, 0, Math.PI * 2); ctx.fill();
      }
      if (en.telegraph) derbyCamWarn_(ctx, px, py - h * (106 / 112) - h * 0.16, Math.max(5, h * 0.17), t, 1);
    });
    // Name pills (with a gold pick star) and compact number badges all on top of every sprite.
    entries.forEach(en => {
      const r = en.r;
      const lay = labelAt.get(en);
      if (!lay) return;
      ctx.save();
      ctx.globalAlpha = en.alpha;
      ctx.textBaseline = "middle";
      if (lay.compact) {
        const d = lay.d, bx = lay.lx + d / 2, by = lay.ly + d / 2;
        ctx.beginPath();
        ctx.arc(bx, by, d / 2, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(8,12,24,0.86)";
        ctx.fill();
        // Your picks keep a gold ring on the small badge so they're still easy to spot.
        ctx.lineWidth = lay.picked ? 2 : 1;
        ctx.strokeStyle = lay.picked ? "#fde047" : "rgba(255,255,255,0.38)";
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(bx, by, d / 2 - 1.7, 0, Math.PI * 2);
        ctx.fillStyle = r.horse.color || "#64748b";
        ctx.fill();
        ctx.fillStyle = typeof derbyInkFor_ === "function" ? derbyInkFor_(r.horse.color) : "#ffffff";
        ctx.textAlign = "center";
        ctx.font = "900 " + (lay.fs * 0.95).toFixed(1) + "px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
        ctx.fillText(String(en.num), bx, by + 0.5);
        ctx.restore();
        return;
      }
      const fs = lay.fs, badge = lay.badge, padL = lay.padL, tw = lay.tw;
      const lx = lay.lx, ly = lay.ly, lw = lay.lw, lh = lay.lh;
      ctx.font = labelFont(fs);
      const name = r.horse.name || "";
      derbyCamRR_(ctx, lx, ly, lw, lh, lh / 2);
      ctx.fillStyle = "rgba(8,12,24,0.84)";
      ctx.fill();
      ctx.lineWidth = lay.star ? 2 : 1;
      ctx.strokeStyle = lay.star ? "#fde047" : "rgba(255,255,255,0.34)";
      ctx.stroke();
      const bx = lx + padL + badge / 2, by = ly + lh / 2;
      ctx.beginPath();
      ctx.arc(bx, by, badge / 2, 0, Math.PI * 2);
      ctx.fillStyle = r.horse.color || "#64748b";
      ctx.fill();
      ctx.fillStyle = typeof derbyInkFor_ === "function" ? derbyInkFor_(r.horse.color) : "#ffffff";
      ctx.textAlign = "center";
      ctx.font = "900 " + (fs * 0.84).toFixed(1) + "px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
      ctx.fillText(String(en.num), bx, by + 0.5);
      ctx.textAlign = "left";
      ctx.font = "800 " + fs.toFixed(1) + "px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
      ctx.fillStyle = "#f8fafc";
      ctx.fillText(name, lx + padL + badge + fs * 0.28, by + 0.5);
      if (lay.star) {
        // Gold pick star sits inside the pill just after the name.
        ctx.fillStyle = "#fde047";
        ctx.textAlign = "center";
        ctx.font = "900 " + (fs * 0.95).toFixed(1) + "px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
        ctx.fillText("★", lx + padL + badge + fs * 0.28 + tw + fs * 0.25 + fs * 0.52, by + 0.6);
        ctx.textAlign = "left";
      }
      ctx.restore();
    });
    ctx.restore();
    ctx.restore();
  }
  function derbyRenderFrame_(t, G) {
    if (!derbyRace) return;
    G = G || derbyGeometry_();
    const duration = DERBY_CONFIG.raceDurationMs;
    const camP = derbyCameraProgress_(t);
    const lead = (DERBY_CONFIG.phases && DERBY_CONFIG.phases.telegraphMs) || 600;
    const trackEl = $("derbyTrack");
    const slow = !!(derbyRace.photoFinish && derbyRace.slowStart != null &&
      t >= derbyRace.slowStart && t < derbyRace.slowEnd);
    const sprinting = derbyPhaseAt_(camP) === "sprint" && !derbyResult;
    const fxType = derbyRace.fxType && derbyRace.fxStart != null && t >= derbyRace.fxStart && t < derbyRace.fxEnd ? derbyRace.fxType : "";
    if (trackEl) {
      trackEl.classList.toggle("sprint", sprinting);
      trackEl.classList.toggle("slowmo", slow);
      trackEl.classList.toggle("disaster", !!fxType);
      trackEl.classList.toggle("disaster-quake", fxType === "quake");
      trackEl.classList.toggle("disaster-hurricane", fxType === "hurricane");
      trackEl.classList.toggle("disaster-tornado", fxType === "tornado");
      trackEl.classList.toggle("disaster-flood", fxType === "flood");
      trackEl.classList.toggle("disaster-storm", fxType === "storm");
      trackEl.classList.toggle("disaster-bees", fxType === "bees");
      trackEl.classList.toggle("disaster-cactus", fxType === "cactus");
      trackEl.classList.toggle("disaster-rockfall", fxType === "rockfall");
      trackEl.classList.toggle("disaster-ice", fxType === "ice");
      trackEl.classList.toggle("disaster-mud", fxType === "mud");
      if (slow && !derbyResult) {
        const photoEl = $("derbyPhoto");
        if (photoEl) {
          let wh = null;
          if (derbyRace.winnerId && t >= derbyRace.winnerFinish) {
            wh = derbyCast_().find(h => h.id === derbyRace.winnerId);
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
    const worldEl = $("derbyWorld");
    if (worldEl) {
      const fast = typeof reducedMotion === "function" && reducedMotion();
      const pose = derbyRacing && !derbyResult && !fast ? derbyCamPose_(camP) : { r: 0, y: 0, s: 1 };
      worldEl.style.setProperty("--cam-r", pose.r.toFixed(2) + "deg");
      worldEl.style.setProperty("--cam-y", pose.y.toFixed(2) + "px");
      worldEl.style.setProperty("--cam-s", (pose.s * (sprinting ? 1.035 : 1)).toFixed(3));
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
    derbyUpdateHazards_(camP, G, t);
    // Ground decals (quake cracks, ice patches) stay in the ground (world-anchored by progress)
    // once the disaster hits. Elements with data-dyn are driven by the runner branches instead.
    const cracksNow = $("derbyCracks");
    if (cracksNow) {
      const showDecals = !!(derbyRace.fxStart != null && t >= derbyRace.fxStart);
      Array.prototype.forEach.call(cracksNow.children, el => {
        if (el.dataset.dyn) return;
        const fu = Number(el.dataset.fu) || 0;
        const x = G.startX + (fu - camP) * G.D * DERBY_GROUND_SCROLL;
        if (!showDecals || x < -50 || x > G.W + 50) { el.style.visibility = "hidden"; return; }
        el.style.visibility = "visible";
        el.style.transform = "translate(" + x.toFixed(1) + "px," + (Number(el.dataset.y) || 0) + "px)";
      });
    }
    const trig = $("derbyTrigger");
    if (trig) {
      const lineP = (DERBY_CONFIG.reveal && DERBY_CONFIG.reveal.line) || 0.32;
      const tx = G.startX + (lineP - camP) * G.D * DERBY_GROUND_SCROLL;
      if (tx < -40 || tx > G.W + 40) {
        trig.style.visibility = "hidden";
      } else {
        trig.style.visibility = "visible";
        trig.style.transform = "translate(" + tx.toFixed(1) + "px,0px)";
      }
    }
    const post = $("derbyPost");
    // Same 1.0 parallax as the runners, with the line shifted to the runner's nose/front so the
    // checkered line meets the animal exactly when its finish registers.
    if (post) post.style.setProperty("--post-x", (G.startX + DERBY_RUNNER_FRONT - 8 + (1 - camP) * G.D * DERBY_GROUND_SCROLL).toFixed(1) + "px");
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
    const funnelEl = $("derbyFunnel");
    if (funnelEl) funnelEl.style.display = "none";
    const boltEl = $("derbyBolt");
    if (boltEl) boltEl.style.display = "none";

    derbyRace.runners.forEach(r => {
      const el = r.el;
      if (!el) return;
      const art = r.art || (r.art = el.querySelector(".derby-animal"));
      if (r.eventAt > 0) el.classList.toggle("telegraph", t >= r.eventAt - lead && t < r.eventAt);
      if (r.cone) el.classList.toggle("trip-on", t >= r.eventAt && t < r.eventAt + r.tripMs);
      if (r.jet && t >= r.eventAt) el.classList.add("jet-on");
      if (r.legs && t >= r.eventAt) el.classList.add("legs-on");
      if (r.chase && t >= r.eventAt) el.classList.add("chase-on");
      if (r.superJump && t >= r.eventAt) el.classList.add("superjump-on");
      if (r.bees && t >= r.eventAt) el.classList.add("bees-on");

      // Rabbit freezes just short of the line: runs normally until the late event, then stops dead.
      if (r.rabbitStop) {
        if (t < r.eventAt) {
          const rawU = Math.max(0, Math.min(1, t / r.time));
          const x = Math.max(16, G.startX + (rawU - camP) * G.D);
          r.lastX = x;
          el.style.transform = "translate(" + x.toFixed(1) + "px,0px)";
          derbyDriveGait_(el, rawU * G.D + camP * G.D * (DERBY_GROUND_SCROLL - 1));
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
          derbyDriveGait_(el, rawU * G.D + camP * G.D * (DERBY_GROUND_SCROLL - 1));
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
          const laneTop = derbyLaneTop_(r.laneIdx);
          const mouseX = r.bx + 31 - 245 * dt;
          const mouseY = laneTop + 23 - Math.abs(Math.sin(dt * 22)) * 6;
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
          derbyDriveGait_(el, rawU * G.D + camP * G.D * (DERBY_GROUND_SCROLL - 1));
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
          const laneTop = derbyLaneTop_(r.laneIdx);
          const toyX = r.bx + 34 - 255 * dt;
          const toyY = laneTop + 12 - Math.abs(Math.sin(dt * 7.5)) * 21;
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

      // Earthquake: runs normally until the quake, then trips and sinks into a crack (world-anchored).
      if (r.quakeFall) {
        if (t < r.eventAt) {
          const rawU = Math.max(0, Math.min(1, t / r.time));
          const wob = 12 * Math.sin(rawU * Math.PI * 2 * r.freq + r.phase) * Math.sin(rawU * Math.PI);
          const x = Math.max(16, G.startX + (rawU - camP) * G.D);
          r.lastX = x;
          el.style.transform = "translate(" + x.toFixed(1) + "px," + (wob * 0.16).toFixed(1) + "px)";
          derbyDriveGait_(el, rawU * G.D + camP * G.D * (DERBY_GROUND_SCROLL - 1));
          return;
        }
        if (r.bx == null) {
          r.bx = r.lastX != null ? r.lastX : G.startX;
          r.fallU = Math.max(0, Math.min(1, r.eventAt / r.time));
          el.classList.add("fallen");
          el.classList.remove("telegraph");
          derbyGaitRest_(el);
        }
        const dt = Math.max(0, t - r.eventAt) / 1000;
        const k = Math.min(1, dt / 0.55);
        const x = G.startX + (r.fallU - camP) * G.D;
        el.style.transform = "translate(" + x.toFixed(1) + "px," + (k * k * 20).toFixed(1) + "px) rotate(" + (k * 26).toFixed(1) + "deg)";
        el.style.opacity = Math.max(0, 1 - Math.max(0, dt - 0.25) / 0.6).toFixed(2);
        if (dt > 0.9) el.style.visibility = "hidden";
        return;
      }

      // Flash flood: swept off their feet and carried back by the water (world-anchored).
      if (r.floodSwept) {
        if (t < r.eventAt) {
          const rawU = Math.max(0, Math.min(1, t / r.time));
          const wob = 12 * Math.sin(rawU * Math.PI * 2 * r.freq + r.phase) * Math.sin(rawU * Math.PI);
          const x = Math.max(16, G.startX + (rawU - camP) * G.D);
          r.lastX = x;
          el.style.transform = "translate(" + x.toFixed(1) + "px," + (wob * 0.16).toFixed(1) + "px)";
          derbyDriveGait_(el, rawU * G.D + camP * G.D * (DERBY_GROUND_SCROLL - 1));
          return;
        }
        if (r.bx == null) {
          r.bx = r.lastX != null ? r.lastX : G.startX;
          r.fallU = Math.max(0, Math.min(1, r.eventAt / r.time));
          el.classList.add("swept");
          el.classList.remove("telegraph");
          derbyGaitRest_(el);
        }
        const dt = Math.max(0, t - r.eventAt) / 1000;
        const x = G.startX + (r.fallU - camP) * G.D - 120 * dt;
        const y = Math.sin(dt * 7 + r.phase) * 3.5 - Math.min(6, dt * 8);
        el.style.transform = "translate(" + x.toFixed(1) + "px," + y.toFixed(1) + "px) rotate(" + (Math.sin(dt * 5 + r.phase) * 12).toFixed(1) + "deg)";
        el.style.opacity = Math.max(0, 1 - Math.max(0, dt - 0.75) / 0.7).toFixed(2);
        if (dt > 1.45 || x < -70) el.style.visibility = "hidden";
        return;
      }

      // Thunderstorm: a lightning bolt strikes the runner, who topples and smokes (world-anchored).
      if (r.struck) {
        if (t < r.eventAt) {
          const rawU = Math.max(0, Math.min(1, t / r.time));
          const wob = 12 * Math.sin(rawU * Math.PI * 2 * r.freq + r.phase) * Math.sin(rawU * Math.PI);
          const x = Math.max(16, G.startX + (rawU - camP) * G.D);
          r.lastX = x;
          el.style.transform = "translate(" + x.toFixed(1) + "px," + (wob * 0.16).toFixed(1) + "px)";
          derbyDriveGait_(el, rawU * G.D + camP * G.D * (DERBY_GROUND_SCROLL - 1));
          return;
        }
        if (r.bx == null) {
          r.bx = r.lastX != null ? r.lastX : G.startX;
          r.fallU = Math.max(0, Math.min(1, r.eventAt / r.time));
          el.classList.add("struck");
          el.classList.remove("telegraph");
          derbyGaitRest_(el);
        }
        const dt = Math.max(0, t - r.eventAt) / 1000;
        const x = G.startX + (r.fallU - camP) * G.D;
        const hop = -7 * Math.sin(Math.min(1, dt / 0.3) * Math.PI);
        const spin = Math.min(1, dt / 0.22) * 84;
        el.style.transform = "translate(" + x.toFixed(1) + "px," + hop.toFixed(1) + "px) rotate(" + spin.toFixed(1) + "deg)";
        el.style.opacity = Math.max(0, 1 - Math.max(0, dt - 0.9) / 0.55).toFixed(2);
        if (dt > 1.45) el.style.visibility = "hidden";
        if (boltEl && dt <= 0.35) {
          const laneTop = derbyLaneTop_(r.laneIdx);
          boltEl.style.display = "block";
          boltEl.style.transform = "translate(" + (x + 14).toFixed(1) + "px," + (laneTop - 88).toFixed(1) + "px)";
          boltEl.style.opacity = (1 - dt / 0.35).toFixed(2);
        }
        return;
      }

      // Tornado: the funnel scoops the runner up, spinning them skyward and off-screen.
      if (r.tornado) {
        if (t < r.eventAt) {
          const rawU = Math.max(0, Math.min(1, t / r.time));
          const wob = 12 * Math.sin(rawU * Math.PI * 2 * r.freq + r.phase) * Math.sin(rawU * Math.PI);
          const x = Math.max(16, G.startX + (rawU - camP) * G.D);
          r.lastX = x;
          el.style.transform = "translate(" + x.toFixed(1) + "px," + (wob * 0.16).toFixed(1) + "px)";
          derbyDriveGait_(el, rawU * G.D + camP * G.D * (DERBY_GROUND_SCROLL - 1));
          return;
        }
        if (r.bx == null) {
          r.bx = r.lastX != null ? r.lastX : G.startX;
          r.fallU = Math.max(0, Math.min(1, r.eventAt / r.time));
          el.classList.add("tornado-on");
          el.classList.remove("telegraph");
          derbyGaitRest_(el);
        }
        const dt = Math.max(0, t - r.eventAt) / 1000;
        const x0 = G.startX + (r.fallU - camP) * G.D;
        const x = x0 + Math.sin(dt * 10 + r.phase) * 14 + 26 * dt;
        const y = -(140 + r.boostY) * dt + 90 * dt * dt;
        const rot = -(Math.abs(r.spin) || 420) * dt;
        el.style.transform = "translate(" + x.toFixed(1) + "px," + y.toFixed(1) + "px) rotate(" + rot.toFixed(1) + "deg)";
        el.style.opacity = Math.max(0, 1 - dt / 1.0).toFixed(2);
        if (dt > 1.1) el.style.visibility = "hidden";
        if (funnelEl && !r.tornadoSecond) {
          const laneTop = derbyLaneTop_(r.laneIdx);
          funnelEl.style.display = "block";
          funnelEl.style.transform = "translate(" + (x0 + 19 + Math.sin(dt * 6) * 8).toFixed(1) + "px," + (laneTop + 41).toFixed(1) + "px)";
          funnelEl.style.opacity = Math.max(0, 1 - Math.max(0, dt - 0.55) / 0.5).toFixed(2);
        }
        return;
      }

      // Rockfall: a boulder drops onto the runner, who gets flattened (world-anchored).
      if (r.rockfall) {
        if (t < r.eventAt) {
          const rawU = Math.max(0, Math.min(1, t / r.time));
          const wob = 12 * Math.sin(rawU * Math.PI * 2 * r.freq + r.phase) * Math.sin(rawU * Math.PI);
          const x = Math.max(16, G.startX + (rawU - camP) * G.D);
          r.lastX = x;
          el.style.transform = "translate(" + x.toFixed(1) + "px," + (wob * 0.16).toFixed(1) + "px)";
          derbyDriveGait_(el, rawU * G.D + camP * G.D * (DERBY_GROUND_SCROLL - 1));
          return;
        }
        if (r.bx == null) {
          r.bx = r.lastX != null ? r.lastX : G.startX;
          r.fallU = Math.max(0, Math.min(1, r.eventAt / r.time));
          el.classList.add("rock-on");
          el.classList.remove("telegraph");
          derbyGaitRest_(el);
          if (!r.rockEl && cracksNow && typeof document !== "undefined") {
            const sp = document.createElement("span");
            sp.className = "derby-rock";
            sp.dataset.dyn = "1";
            cracksNow.appendChild(sp);
            r.rockEl = sp;
          }
        }
        const dt = Math.max(0, t - r.eventAt) / 1000;
        const x = G.startX + (r.fallU - camP) * G.D;
        const laneTop = derbyLaneTop_(r.laneIdx);
        const hit = Math.min(1, dt / 0.26);
        if (r.rockEl) {
          r.rockEl.style.visibility = "visible";
          r.rockEl.style.transform = "translate(" + (x + 10).toFixed(1) + "px," + (laneTop - 94 + 97 * hit * hit).toFixed(1) + "px) rotate(" + (hit * 40).toFixed(0) + "deg)";
          r.rockEl.style.opacity = Math.max(0, 1 - Math.max(0, dt - 0.55) / 0.4).toFixed(2);
        }
        el.style.transform = "translate(" + x.toFixed(1) + "px," + (hit * 4).toFixed(1) + "px) rotate(" + (hit * 8).toFixed(1) + "deg)";
        el.style.opacity = Math.max(0, 1 - Math.max(0, dt - 0.6) / 0.5).toFixed(2);
        if (dt > 1.2) el.style.visibility = "hidden";
        return;
      }

      // Ice slide: hits an ice patch, spins and slides out of control off the lane (world-anchored).
      if (r.ice) {
        if (t < r.eventAt) {
          const rawU = Math.max(0, Math.min(1, t / r.time));
          const wob = 12 * Math.sin(rawU * Math.PI * 2 * r.freq + r.phase) * Math.sin(rawU * Math.PI);
          const x = Math.max(16, G.startX + (rawU - camP) * G.D);
          r.lastX = x;
          el.style.transform = "translate(" + x.toFixed(1) + "px," + (wob * 0.16).toFixed(1) + "px)";
          derbyDriveGait_(el, rawU * G.D + camP * G.D * (DERBY_GROUND_SCROLL - 1));
          return;
        }
        if (r.bx == null) {
          r.bx = r.lastX != null ? r.lastX : G.startX;
          r.fallU = Math.max(0, Math.min(1, r.eventAt / r.time));
          r.slideDir = (Number(r.spin) || 1) >= 0 ? 1 : -1;
          el.classList.add("ice-on");
          el.classList.remove("telegraph");
          derbyGaitRest_(el);
        }
        const dt = Math.max(0, t - r.eventAt) / 1000;
        const x0 = G.startX + (r.fallU - camP) * G.D;
        const x = x0 + r.slideDir * 92 * dt;
        const y = Math.sin(dt * 10 + r.phase) * 3;
        el.style.transform = "translate(" + x.toFixed(1) + "px," + y.toFixed(1) + "px) rotate(" + (r.slideDir * 540 * dt).toFixed(1) + "deg)";
        el.style.opacity = Math.max(0, 1 - Math.max(0, dt - 0.75) / 0.6).toFixed(2);
        if (dt > 1.4) el.style.visibility = "hidden";
        return;
      }

      // Cactus: backs into a cactus, bounces in pain and hops away off the track (world-anchored).
      if (r.cactus) {
        if (t < r.eventAt) {
          const rawU = Math.max(0, Math.min(1, t / r.time));
          const wob = 12 * Math.sin(rawU * Math.PI * 2 * r.freq + r.phase) * Math.sin(rawU * Math.PI);
          const x = Math.max(16, G.startX + (rawU - camP) * G.D);
          r.lastX = x;
          el.style.transform = "translate(" + x.toFixed(1) + "px," + (wob * 0.16).toFixed(1) + "px)";
          derbyDriveGait_(el, rawU * G.D + camP * G.D * (DERBY_GROUND_SCROLL - 1));
          return;
        }
        if (r.bx == null) {
          r.bx = r.lastX != null ? r.lastX : G.startX;
          r.fallU = Math.max(0, Math.min(1, r.eventAt / r.time));
          el.classList.add("cactus-on");
          el.classList.remove("telegraph");
          derbyGaitRest_(el);
        }
        const dt = Math.max(0, t - r.eventAt) / 1000;
        const x = G.startX + (r.fallU - camP) * G.D + Math.sin(dt * 28) * 2;
        const y = -22 * Math.abs(Math.sin(Math.min(1, dt / 0.45) * Math.PI));
        el.style.transform = "translate(" + x.toFixed(1) + "px," + y.toFixed(1) + "px) rotate(" + (Math.sin(dt * 24) * 14).toFixed(1) + "deg)";
        el.style.opacity = Math.max(0, 1 - Math.max(0, dt - 0.6) / 0.5).toFixed(2);
        if (dt > 1.3) el.style.visibility = "hidden";
        return;
      }

      // Mud pit: sinks into the bog, wobbling and slowly disappearing (world-anchored).
      if (r.mud) {
        if (t < r.eventAt) {
          const rawU = Math.max(0, Math.min(1, t / r.time));
          const wob = 12 * Math.sin(rawU * Math.PI * 2 * r.freq + r.phase) * Math.sin(rawU * Math.PI);
          const x = Math.max(16, G.startX + (rawU - camP) * G.D);
          r.lastX = x;
          el.style.transform = "translate(" + x.toFixed(1) + "px," + (wob * 0.16).toFixed(1) + "px)";
          derbyDriveGait_(el, rawU * G.D + camP * G.D * (DERBY_GROUND_SCROLL - 1));
          return;
        }
        if (r.bx == null) {
          r.bx = r.lastX != null ? r.lastX : G.startX;
          r.fallU = Math.max(0, Math.min(1, r.eventAt / r.time));
          el.classList.add("mud-on");
          el.classList.remove("telegraph");
          derbyGaitRest_(el);
        }
        const dt = Math.max(0, t - r.eventAt) / 1000;
        const x = G.startX + (r.fallU - camP) * G.D;
        const k = Math.min(1, dt / 0.85);
        el.style.transform = "translate(" + x.toFixed(1) + "px," + (k * 15).toFixed(1) + "px) rotate(" + (Math.sin(dt * 9 + r.phase) * 9).toFixed(1) + "deg)";
        el.style.opacity = Math.max(0, 1 - Math.max(0, dt - 0.8) / 0.55).toFixed(2);
        if (dt > 1.45) el.style.visibility = "hidden";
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
          derbyDriveGait_(el, rawU * 0.9 * G.D + camP * G.D * (DERBY_GROUND_SCROLL - 1));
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
          const laneTop = derbyLaneTop_(r.laneIdx);
          boom.style.display = "block";
          boom.style.transform = "translate(" + (r.bx + 29).toFixed(1) + "px," + (laneTop + 17).toFixed(1) + "px) scale(" + (0.55 + 1.55 * k).toFixed(2) + ") rotate(" + (k * 80).toFixed(0) + "deg)";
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
          derbyDriveGait_(el, rawU * G.D + camP * G.D * (DERBY_GROUND_SCROLL - 1));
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
          derbyDriveGait_(el, rawU * G.D + camP * G.D * (DERBY_GROUND_SCROLL - 1));
          return;
        }
        if (r.bx == null) {
          r.bx = r.lastX != null ? r.lastX : G.startX;
          el.classList.add("buck-on");
          if (art && art.style.transform !== "scaleX(-1)") art.style.transform = "scaleX(-1)";
          derbyRace.rider = {
            at: r.eventAt, x: r.bx + 24, y: derbyLaneTop_(r.laneIdx) + 12,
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
      const warped = Math.max(0, Math.min(1, derbyRunnerProgress_(r, t)));
      const wobAmp = r.horse.species === "tortoise" ? 6 : (r.horse.species === "snake" ? 11 : 18);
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
    if (derbyRacing && !derbyRace.winnerBeat && derbyRace.winnerFinish > 0 && t >= derbyRace.winnerFinish) {
      derbyRace.winnerBeat = true;
      derbyFinishBeat_();
    }
    derbyUpdateTripCone_(t, camP, G);
    derbyRenderProgress_(t);
    if (derbyResult && derbyResult.orderTimes) derbyRenderOrder_(t);
    derbyCamLastT = t;
    derbyBroadcastFrame_(t, G, camP);
  }
  // Push the current biome onto the track/stage so CSS can theme the scene.
  function derbySyncBiome_() {
    const track = $("derbyTrack");
    if (track) track.dataset.biome = derbyBiome;
    const stage = document.querySelector(".derby-stage");
    if (stage) stage.dataset.biome = derbyBiome;
    derbyCamBgImg_(); // start loading the biome's broadcast painting before the race begins
  }
  // Reset to a fresh race: clear the result, put everyone back at the gate and roll new odds.
  // Triggered manually (the "New odds" button after a result, or dismissing the win screen).
  function derbyNewRound_() {
    if (derbyRacing) return;
    derbyCloseProfile_();
    const fromResult = !!derbyResult;
    derbyHideWin_();
    derbyResultStage = false;
    derbyResult = null;
    derbyRace = null;
    derbyCamReset_();
    // A fresh round has a new cast, biome and odds: clear the slip, selections and notices.
    if (derbyRoomOn_()) {
      // Room round (start / rematch): every player keeps their stack, slips are wiped and the
      // turn returns to the first player.
      derbyRoomStore_();
      derbyRoom.players.forEach(p => {
        p.bets = [];
        p.pickIds = [];
        p.pickBottomIds = [];
        p.skipped = false;
      });
      derbyRoom.currentIdx = 0;
      derbyRoom.pending = [];
      derbyRoom.round = (Number(derbyRoom.round) || 0) + 1;
      derbyRoomBind_();
      derbyRoomSave_();
    } else {
      derbyBets = [];
      derbyPickIds = [];
      derbyPickBottomIds = [];
    }
    derbyNotice = "";
    derbyStopBetHold_();
    // Fresh round: shuffle the roster into new numbers, roll a new track biome (never the one
    // just raced on, so New Odds always brings a fresh track) and new form.
    derbyCastOrder = derbyShuffleCast_(derbyCastOrder);
    derbyBiome = derbyRollBiome_(Math.random, derbyBiome);
    derbyForm = derbyRollForm_(derbyCast_());
    derbySyncBiome_();
    derbySyncTrackCast_();
    derbyBuildRoster_();
    derbyBuildBoard_();
    derbyResetScene_();
    derbyUpdateUI_();
    if (fromResult) derbyScrollBoardIntoView_();
    else derbyScrollViewTopIfClipped_();
  }
  // After a result, New odds brings the track + start button + odds board into view in one move,
  // so there is no hunting/scrolling around the Place Bet / Start Race button.
  function derbyScrollBoardIntoView_() {
    const view = $("view-derby"), card = $("derbyCard"), board = $("derbyBoard");
    const stage = document.querySelector(".derby-stage");
    if (!view || view.hidden || !card) return;
    const tb = document.querySelector(".topbar");
    const topH = tb ? tb.getBoundingClientRect().height : 0;
    const target = stage && stage.getBoundingClientRect().height
      ? stage.getBoundingClientRect().top
      : (board && board.getBoundingClientRect().height ? board.getBoundingClientRect().top : card.getBoundingClientRect().top);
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
  // Payout ticker: the displayed profit climbs +10 per tick at 75ms until it passes 1,000, then
  // +100 per tick at 25ms; the final remainder always lands exactly on the locked payout.
  function derbyWinCountStep_(shown, target) {
    const s = Math.max(0, Number(shown) || 0);
    const t = Math.max(0, Number(target) || 0);
    if (s >= t) return t;
    const inc = s >= 1000 ? 100 : 10;
    return Math.min(t, s + inc);
  }
  function derbyWinTickMs_(shown) {
    return (Number(shown) || 0) >= 1000 ? 25 : 75;
  }
  function derbyWinCountStop_() {
    if (derbyWinCountTimer) { clearTimeout(derbyWinCountTimer); derbyWinCountTimer = 0; }
    derbyWinCountRes = null;
  }
  function derbyWinRenderCount_(shown, res) {
    const amtEl = $("derbyWinAmt");
    if (amtEl) amtEl.textContent = "Profit +" + shown + " 🐾";
    const subEl = $("derbyWinSub");
    if (subEl) {
      const stake = Number(res.stake) || 0;
      const net = Number(res.net) || 0;
      const betCount = Array.isArray(res.bets) && res.bets.length ? res.bets.length : 1;
      const returned = Math.max(0, stake + shown);
      if (res.roomStack != null) {
        // Room player recap: roll their own stack up from post-stake to final.
        const stack = (Number(res.roomStack) || 0) - net + shown;
        subEl.textContent = (betCount > 1 ? "Stake " : "Bet ") + stake + " · Returned " + returned + " 🐾 · " +
          (res.roomName || "Player") + "'s stack: " + stack.toLocaleString("en-MY") + " 🐾";
      } else {
        const walletFinal = Number(derbyWinWalletFinal) || 0;
        const wallet = walletFinal - net + shown;
        subEl.textContent = (betCount > 1 ? "Stake " : "Bet ") + stake + " · Returned " + returned + " 🐾 · Wallet " + wallet.toLocaleString("en-MY") + " 🐾";
      }
    }
  }
  function derbyWinCountStart_(res, durationMs) {
    derbyWinCountStop_();
    const target = Math.max(0, Number(res.net) || 0);
    const reduce = typeof reducedMotion === "function" && reducedMotion();
    if (!(target > 0) || reduce) { derbyWinRenderCount_(target, res); return; }
    const dur = Math.max(260, Math.min(900, Number(durationMs) > 0 ? Number(durationMs) : 650));
    derbyWinCountRes = res;
    const start = performance.now();
    derbyWinRenderCount_(0, res);
    const step = () => {
      derbyWinCountTimer = 0;
      if (derbyWinCountRes !== res) return;
      const p = Math.min(1, (performance.now() - start) / dur);
      if (p >= 1) {
        derbyWinCountRes = null;
        derbyWinRenderCount_(target, res);
        return;
      }
      const eased = 1 - Math.pow(1 - p, 3);
      derbyWinRenderCount_(Math.round(target * eased), res);
      derbyWinCountTimer = setTimeout(step, 32);
    };
    derbyWinCountTimer = setTimeout(step, 32);
  }
  function derbyWinCountFinish_() {
    const res = derbyWinCountRes;
    derbyWinCountStop_();
    if (res) derbyWinRenderCount_(Number(res.net) || 0, res);
  }
  // ---- automated result recap helpers ----
  function derbySeqClearTimers_() {
    (derbyResultSeqTimers || []).forEach(id => clearTimeout(id));
    derbyResultSeqTimers = [];
    if (derbyResultSeqRaf) { cancelAnimationFrame(derbyResultSeqRaf); derbyResultSeqRaf = 0; }
    if (derbyWinTypeTimer) { clearInterval(derbyWinTypeTimer); derbyWinTypeTimer = 0; }
  }
  function derbySeqAfter_(fn, ms) {
    const id = setTimeout(() => { fn(); }, Math.max(0, ms));
    derbyResultSeqTimers.push(id);
    return id;
  }
  function derbyTypeText_(el, text, ms) {
    if (!el) return;
    if (derbyWinTypeTimer) { clearInterval(derbyWinTypeTimer); derbyWinTypeTimer = 0; }
    const reduce = typeof reducedMotion === "function" && reducedMotion();
    const chars = Array.from(String(text || ""));
    if (reduce || chars.length < 2) { el.textContent = text; return; }
    el.textContent = "";
    let i = 0;
    const stepMs = Math.max(12, Math.round((ms || 320) / chars.length));
    derbyWinTypeTimer = setInterval(() => {
      i++;
      el.textContent = chars.slice(0, i).join("");
      if (i >= chars.length) { clearInterval(derbyWinTypeTimer); derbyWinTypeTimer = 0; }
    }, stepMs);
  }
  function derbyResultKind_(res) {
    // A hit leg only counts as a win when the whole slip finishes ahead; one winner outweighed by
    // missed legs is a split result (net <= 0) and must not show "You win!" or "+-N".
    if (res.won && (Number(res.net) || 0) > 0) return "win";
    const allPush = res.wonCount === 0 && res.pushCount > 0 && res.totalPayout === res.totalStake;
    if (res.push || allPush) return "push";
    if (res.won) return "split";
    return "lose";
  }
  function derbyResultLostAmt_(res) {
    // Use res.net even when it is exactly 0 (the old || fallback wrongly slipped to totalStake).
    const net = res && res.net;
    if (typeof net === "number" && isFinite(net)) return Math.abs(net);
    const stake = Number(res && res.totalStake);
    return isFinite(stake) ? Math.abs(stake) : 0;
  }
  function derbyResultFinalAmt_(res) {
    const kind = derbyResultKind_(res);
    if (kind === "win") return "Profit +" + (Number(res.net) || 0) + " 🐾";
    if (kind === "push") return "Stake returned";
    if (kind === "split") {
      const net = Number(res.net) || 0;
      return net < 0 ? "Net -" + Math.abs(net) + " 🐾" : "Break even 🐾";
    }
    return "Lost " + derbyResultLostAmt_(res) + " 🐾";
  }
  function derbyResultFinalSub_(res) {
    const betCount = Array.isArray(res.bets) && res.bets.length ? res.bets.length : 1;
    return (betCount > 1 ? "Stake " : "Bet ") + res.stake + " · Returned " + res.payout + " 🐾 · Wallet " + derbyState.coins.toLocaleString("en-MY") + " 🐾";
  }
  function derbyApplyResultHighlights_(res) {
    const resultsEl = $("derbyWinResults");
    if (!resultsEl) return;
    const settled = Array.isArray(res.bets) ? res.bets : [];
    const hitTop = settled.some(b => (b.won || b.push) && b.market !== "bottom");
    const hitBottom = settled.some(b => (b.won || b.push) && b.market === "bottom");
    const cards = resultsEl.querySelectorAll(".derby-win-result");
    if (cards[0]) cards[0].classList.toggle("hit", hitTop);
    if (cards[1]) cards[1].classList.toggle("hit", hitBottom);
  }
  function derbyResultSeqFinalize_(res) {
    derbySeqClearTimers_();
    derbyWinCountStop_();
    derbyApplyResultHighlights_(res);
    const betsEl = $("derbyWinBets");
    let kept = 0, missed = 0, missedStake = 0;
    if (betsEl) {
      const rows = Array.prototype.slice.call(betsEl.querySelectorAll(".derby-win-bet"));
      rows.forEach(row => {
        const outcome = row.dataset.outcome || "lost";
        row.classList.add("is-" + outcome);
        if (outcome === "lost") {
          row.classList.add("is-dropping");
          row.hidden = true;
          missed++;
          missedStake += Number(row.dataset.stake) || 0;
        } else {
          kept++;
        }
      });
      betsEl.classList.remove("is-closing");
      betsEl.style.maxHeight = "";
      betsEl.scrollTop = 0;
      betsEl.hidden = !kept;
      betsEl.classList.toggle("is-final", kept > 0);
    }
    // Mixed slips keep the compact final rows readable by noting the legs that missed underneath.
    const missedEl = $("derbyWinMissed");
    if (missedEl) {
      if (kept > 0 && missed > 0) {
        missedEl.textContent = missed + " other leg" + (missed === 1 ? "" : "s") + " missed · −" + missedStake + " 🐾";
        missedEl.hidden = false;
      } else {
        missedEl.hidden = true;
        missedEl.textContent = "";
      }
    }
    const amtEl = $("derbyWinAmt");
    if (amtEl) amtEl.textContent = derbyResultFinalAmt_(res);
    const subEl = $("derbyWinSub");
    if (subEl) subEl.textContent = derbyResultFinalSub_(res);
    const actions = $("derbyWinActions"), btn = $("derbyWinCollect");
    if (btn) { btn.textContent = "🎲 New Odds"; btn.hidden = false; btn.disabled = false; }
    if (actions) actions.hidden = false;
    const box = $("derbyWin");
    if (box) {
      box.classList.remove("is-sequencing");
      box.classList.add("is-done");
    }
    derbyResultSeqRunning = false;
    derbyResultSeqDone = true;
    derbyResultSeqTimers = [];
    if (btn) { try { btn.focus({ preventScroll: true }); } catch (e) {} }
  }
  function derbyResultSeqSkip_() {
    if (derbyRoomSeq) { derbyRoomSeqSkip_(); return; }
    const res = derbyResultSeqRes;
    if (!res || !derbyResultSeqRunning) return;
    derbyResultSeqFinalize_(res);
  }
  function derbyResultSeqStart_(res) {
    const box = $("derbyWin");
    if (box) box.classList.add("is-sequencing");
    derbyResultSeqRunning = true;
    derbyResultSeqDone = false;
    derbyResultSeqRes = res;
    const betsEl = $("derbyWinBets");
    const rows = betsEl ? Array.prototype.slice.call(betsEl.querySelectorAll(".derby-win-bet")) : [];
    const n = rows.length;
    const kind = derbyResultKind_(res);
    let scrollDur = 0;
    if (betsEl && n > 0) {
      const maxScroll = Math.max(0, betsEl.scrollHeight - betsEl.clientHeight);
      if (maxScroll > 0) {
        scrollDur = Math.min(900, Math.max(320, n * 95));
        derbySeqAfter_(() => {
          if (!derbyResultSeqRunning || derbyResultSeqRes !== res) return;
          const maxS = Math.max(0, betsEl.scrollHeight - betsEl.clientHeight);
          if (!maxS) return;
          const t0 = performance.now();
          const tick = now => {
            if (!derbyResultSeqRunning || derbyResultSeqRes !== res) { derbyResultSeqRaf = 0; return; }
            const p = Math.min(1, (now - t0) / scrollDur);
            const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
            betsEl.scrollTop = maxS * e;
            if (p < 1) derbyResultSeqRaf = requestAnimationFrame(tick);
            else derbyResultSeqRaf = 0;
          };
          derbyResultSeqRaf = requestAnimationFrame(tick);
        }, 200);
      }
    }
    const inTime = Math.min(n, 6) * 70 + 220;
    const tOutcomes = Math.max(inTime, 260 + scrollDur + (scrollDur ? 80 : 0));
    rows.forEach((row, i) => {
      const outcome = row.dataset.outcome || "lost";
      const at = tOutcomes + i * 85;
      derbySeqAfter_(() => {
        if (!derbyResultSeqRunning || derbyResultSeqRes !== res) return;
        row.classList.add("is-" + outcome);
        if (outcome === "lost") {
          derbySeqAfter_(() => {
            if (derbyResultSeqRunning && derbyResultSeqRes === res) row.classList.add("is-dropping");
          }, 270);
        }
      }, at);
    });
    const tReveal = tOutcomes + Math.max(0, n - 1) * 85 + 430;
    const countDur = kind === "win" ? Math.max(420, Math.min(850, 360 + (Number(res.net) || 0) * 5)) : 340;
    derbySeqAfter_(() => {
      if (!derbyResultSeqRunning || derbyResultSeqRes !== res) return;
      derbyApplyResultHighlights_(res);
      const amtEl = $("derbyWinAmt");
      const subEl = $("derbyWinSub");
      if (kind === "win") {
        derbyWinCountStart_(res, countDur);
      } else {
        if (amtEl) { amtEl.textContent = ""; derbyTypeText_(amtEl, derbyResultFinalAmt_(res), countDur); }
        if (subEl) subEl.textContent = derbyResultFinalSub_(res);
      }
    }, tReveal);
    // Winners/pushes stay as highlighted slip rows; once the payout finishes rolling up,
    // New Odds appears underneath (no closing/summary step).
    derbySeqAfter_(() => {
      if (!derbyResultSeqRunning || derbyResultSeqRes !== res) return;
      derbyResultSeqFinalize_(res);
    }, tReveal + countDur + 260);
  }
  function derbyHideWin_() {
    if (derbyWinTimer) { clearTimeout(derbyWinTimer); derbyWinTimer = 0; }
    if (derbyWinCloseTimer) { clearTimeout(derbyWinCloseTimer); derbyWinCloseTimer = 0; }
    derbySeqClearTimers_();
    derbyResultSeqRunning = false;
    derbyResultSeqDone = false;
    derbyResultSeqRes = null;
    derbyRoomSeq = null;
    derbyRoomSeqToken++;
    derbyWinCountStop_();
    const box = $("derbyWin");
    if (box) {
      box.hidden = true;
      box.classList.remove("show", "closing", "is-sequencing", "is-done");
    }
    const actions = $("derbyWinActions");
    if (actions) actions.hidden = true;
    if (derbyResultStage) derbyExitResultStage_();
  }
  // The New Odds button on the result popup dismisses it and rolls the next round (fresh cast,
  // biome and odds) in one step instead of leaving an intermediate result page.
  function derbyWinDismiss_() {
    const box = $("derbyWin");
    if (!box || box.hidden || box.classList.contains("closing")) return;
    if (derbyResultSeqRunning) { derbyResultSeqSkip_(); return; }
    if (!derbyResultSeqDone) return;
    const go = () => {
      derbyResultStage = false;
      derbyHideWin_();
      derbyNewRound_();
    };
    const reduce = typeof reducedMotion === "function" && reducedMotion();
    if (reduce) { go(); return; }
    box.classList.add("closing");
    if (derbyWinCloseTimer) clearTimeout(derbyWinCloseTimer);
    derbyWinCloseTimer = setTimeout(() => {
      derbyWinCloseTimer = 0;
      const b = $("derbyWin");
      if (b && b.classList.contains("closing")) go();
    }, 300);
  }
  // ---- room result recap: podium → each player's betslip recap → standings ----
  function derbyRoomPlayerRes_(p) {
    const bets = Array.isArray(p && p.bets) ? p.bets : [];
    const stake = Number(p && p.stake) || 0;
    const payout = Number(p && p.payout) || 0;
    const wonCount = Number(p && p.wonCount) || 0;
    const pushCount = Number(p && p.pushCount) || 0;
    return {
      bets: bets, won: !!(p && p.won), wonCount: wonCount, pushCount: pushCount,
      stake: stake, payout: payout, totalStake: stake, totalPayout: payout,
      net: Number(p && p.net) || 0,
      push: wonCount === 0 && pushCount > 0 && payout === stake,
      roomStack: Number(p && p.coins) || 0,
      roomName: (p && p.name) || "Player"
    };
  }
  function derbyRoomPlayerSub_(p) {
    const stack = Number(p && p.coins) || 0;
    const bets = Array.isArray(p && p.bets) ? p.bets : [];
    const tail = (p ? p.name : "Player") + "'s stack: " + stack + " 🐾";
    if (!bets.length) return "No bet this round · " + tail;
    return (bets.length > 1 ? "Stake " : "Bet ") + (Number(p.stake) || 0) + " · Returned " + (Number(p.payout) || 0) + " 🐾 · " + tail;
  }
  function derbyRoomPodiumHtml_(res) {
    const cast = derbyCast_();
    const first = res.first || null, second = res.second || null;
    const lastH = res.last || null, secondLastH = res.secondLast || null;
    const numTag = (place, h) => h ? place + " · #" + derbyHorseNum_(cast, h) : place;
    const faceHtml = (h, tag) => h
      ? `<span class="derby-win-face"><span class="derby-win-face-pic" style="--c:${esc(h.color)};--c2:${esc(h.accent || "#ffffff")};--c3:${esc(h.detail || "#333333")}">` +
        `<img src="${esc(derbyPortraitSrc_(h))}" alt="${esc(h.name + " — " + tag)}" onerror="this.remove()">${derbyMiniSvg_(h, false)}</span>` +
        `<span class="derby-win-face-name">${esc(h.name)}</span><span class="derby-win-face-tag">${esc(tag)}</span></span>`
      : "";
    return `<div class="derby-win-result" data-market="top">` +
        `<span class="derby-win-result-tag">⭐ Top 2</span>` +
        `<span class="derby-win-result-faces">${faceHtml(first, numTag("1st", first))}${faceHtml(second, numTag("2nd", second))}</span>` +
      `</div>` +
      `<div class="derby-win-result" data-market="bottom">` +
        `<span class="derby-win-result-tag">🐢 Last 2</span>` +
        `<span class="derby-win-result-faces">${faceHtml(secondLastH, numTag("2nd last", secondLastH))}${faceHtml(lastH, numTag("last", lastH))}</span>` +
      `</div>`;
  }
  function derbyRoomBetsHtml_(settled) {
    const cast = derbyCast_();
    let html = "";
    (Array.isArray(settled) ? settled : []).forEach((b, i) => {
      const ha = derbyCastHorse_(b.aId, cast), hb = derbyCastHorse_(b.bId, cast);
      const n1 = ha ? derbyHorseNum_(cast, ha) : "?";
      const n2 = hb ? derbyHorseNum_(cast, hb) : "?";
      const names = (ha ? ha.name : "?") + " & " + (hb ? hb.name : "?");
      const icons = ((ha && ha.icon) || "") + ((hb && hb.icon) || "");
      const outcome = b.won ? "won" : b.push ? "push" : "lost";
      const status = b.won ? "✓ +" + (Number(b.net) || 0) : b.push ? "↩ Push" : "✗ Lost";
      html += `<div class="derby-win-bet" data-outcome="${outcome}" data-stake="${Number(b.stake) || 0}" style="--i:${i}" title="${esc(names)}">` +
        `<span class="derby-win-bet-tag">${b.market === "bottom" ? "🐢 Last 2" : "⭐ Top 2"}</span>` +
        `<span class="derby-win-bet-pair">${esc(n1 + "-" + n2)}</span>` +
        `<span class="derby-win-bet-names" aria-hidden="true">${esc(icons || names)}</span>` +
        `<span class="derby-win-bet-stake">${esc(String(b.stake))} 🐾</span>` +
        `<span class="derby-win-bet-status">${esc(status)}</span>` +
      `</div>`;
    });
    return html;
  }
  function derbyRoomStandingsHtml_(res) {
    const room = (res && res.room) || {};
    const players = Array.isArray(room.players) ? room.players : [];
    const byPid = {};
    players.forEach(p => { byPid[p.pid] = p; });
    const standings = Array.isArray(room.standings) && room.standings.length ? room.standings : derbyRoomStandings_(players);
    return standings.map((s, i) => {
      const p = byPid[s.pid];
      if (!p) return "";
      const isActive = p.pid === room.activePid;
      const netTxt = p.net > 0 ? "+" + p.net : p.net < 0 ? "−" + Math.abs(p.net) : "0";
      const betTxt = p.bets && p.bets.length
        ? p.bets.length + " bet" + (p.bets.length === 1 ? "" : "s") + " · stake " + p.stake + " · return " + p.payout
        : "No bet this round";
      return `<div class="derby-room-row${s.leader ? " is-leader" : ""}${isActive ? " is-active" : ""}" style="--pc:${esc(p.color)};--i:${i}">` +
        `<span class="derby-room-rank">${s.leader ? "👑" : s.rank}</span>` +
        `<span class="derby-room-av" aria-hidden="true">${esc(p.avatar)}</span>` +
        `<span class="derby-room-who"><b>${esc(p.name)}${isActive ? ' <em>active</em>' : ""}</b><small>${esc(betTxt)}</small></span>` +
        `<span class="derby-room-res ${p.net > 0 ? "up" : p.net < 0 ? "down" : ""}">${esc(netTxt)}</span>` +
        `<span class="derby-room-stack">${Number(p.coins) || 0} 🐾</span>` +
      `</div>`;
    }).join("");
  }
  function derbyRoomSlipHeader_(p, n, total) {
    const icoEl = $("derbyWinIco");
    if (icoEl) icoEl.innerHTML = `<span class="derby-room-ico" style="--pc:${esc(p.color)}" aria-hidden="true">${esc(p.avatar)}</span>`;
    const titleEl = $("derbyWinTitle");
    if (titleEl) titleEl.textContent = p.name + "'s slip";
    const quipEl = $("derbyWinQuip");
    if (quipEl) { quipEl.textContent = "Betslip " + n + " of " + total + " · pass & play"; quipEl.hidden = false; }
  }
  function derbyRoomSeqStart_(res) {
    const box = $("derbyWin");
    if (!box || !res || !res.room) return;
    const order = (Array.isArray(res.room.players) ? res.room.players : [])
      .filter(p => p && Array.isArray(p.bets) && p.bets.length);
    if (!order.length) { derbyRoomSeqShowFinal_(res); return; }
    derbySeqClearTimers_();
    derbyWinCountStop_();
    derbyRoomSeqToken++;
    derbyRoomSeq = { res: res, order: order, idx: -1, phase: "anim", token: derbyRoomSeqToken };
    derbyResultSeqRunning = true;
    derbyResultSeqDone = false;
    derbyResultSeqRes = res;
    box.classList.add("is-sequencing");
    box.classList.remove("is-done");
    const actions = $("derbyWinActions");
    if (actions) actions.hidden = true;
    const resultsEl = $("derbyWinResults");
    if (resultsEl) {
      resultsEl.classList.remove("room-board");
      resultsEl.innerHTML = derbyRoomPodiumHtml_(res);
    }
    derbyRoomSeqNextSlip_();
  }
  function derbyRoomSeqNextSlip_() {
    const seq = derbyRoomSeq;
    if (!seq) return;
    derbySeqClearTimers_();
    derbyWinCountStop_();
    derbyRoomSeqToken++;
    seq.token = derbyRoomSeqToken;
    seq.idx++;
    if (seq.idx >= seq.order.length) { derbyRoomSeqShowFinal_(seq.res); return; }
    const token = seq.token;
    const p = seq.order[seq.idx];
    const pseudo = derbyRoomPlayerRes_(p);
    const box = $("derbyWin");
    seq.phase = "anim";
    if (box) {
      box.classList.remove("is-done");
      box.classList.add("is-sequencing");
      const kind = derbyResultKind_(pseudo);
      box.classList.remove("is-win", "is-push", "is-lose", "is-split");
      box.classList.add("is-" + kind);
    }
    derbyRoomSlipHeader_(p, seq.idx + 1, seq.order.length);
    const amtEl = $("derbyWinAmt");
    if (amtEl) amtEl.textContent = "";
    const subEl = $("derbyWinSub");
    if (subEl) subEl.textContent = "";
    const missedEl = $("derbyWinMissed");
    if (missedEl) { missedEl.hidden = true; missedEl.textContent = ""; }
    const actions = $("derbyWinActions");
    if (actions) actions.hidden = true;
    const betsEl = $("derbyWinBets");
    const settled = pseudo.bets;
    if (betsEl) {
      betsEl.innerHTML = derbyRoomBetsHtml_(settled);
      betsEl.hidden = !settled.length;
      betsEl.classList.remove("is-closing", "is-final");
      betsEl.style.maxHeight = "";
      betsEl.scrollTop = 0;
    }
    const rows = betsEl ? Array.prototype.slice.call(betsEl.querySelectorAll(".derby-win-bet")) : [];
    const n = rows.length;
    const kind = derbyResultKind_(pseudo);
    const live = () => derbyRoomSeq === seq && seq.token === token && derbyResultSeqRunning;
    let scrollDur = 0;
    if (betsEl && n > 0) {
      const maxScroll = Math.max(0, betsEl.scrollHeight - betsEl.clientHeight);
      if (maxScroll > 0) {
        scrollDur = Math.min(900, Math.max(320, n * 95));
        derbySeqAfter_(() => {
          if (!live()) return;
          const maxS = Math.max(0, betsEl.scrollHeight - betsEl.clientHeight);
          if (!maxS) return;
          const t0 = performance.now();
          const tick = now => {
            if (!live()) { derbyResultSeqRaf = 0; return; }
            const prog = Math.min(1, (now - t0) / scrollDur);
            const e = prog < 0.5 ? 2 * prog * prog : 1 - Math.pow(-2 * prog + 2, 2) / 2;
            betsEl.scrollTop = maxS * e;
            if (prog < 1) derbyResultSeqRaf = requestAnimationFrame(tick);
            else derbyResultSeqRaf = 0;
          };
          derbyResultSeqRaf = requestAnimationFrame(tick);
        }, 200);
      }
    }
    const inTime = Math.min(n, 6) * 70 + 220;
    const tOutcomes = Math.max(inTime, 260 + scrollDur + (scrollDur ? 80 : 0));
    rows.forEach((row, i) => {
      const outcome = row.dataset.outcome || "lost";
      const at = tOutcomes + i * 85;
      derbySeqAfter_(() => {
        if (!live()) return;
        row.classList.add("is-" + outcome);
        if (outcome === "lost") {
          derbySeqAfter_(() => { if (live()) row.classList.add("is-dropping"); }, 270);
        }
      }, at);
    });
    const tReveal = tOutcomes + Math.max(0, n - 1) * 85 + 430;
    const countDur = kind === "win" ? Math.max(420, Math.min(850, 360 + (Number(pseudo.net) || 0) * 5)) : 340;
    derbySeqAfter_(() => {
      if (!live()) return;
      derbyApplyResultHighlights_(pseudo);
      if (kind === "win") {
        derbyWinCountStart_(pseudo, countDur);
      } else {
        if (amtEl) { amtEl.textContent = ""; derbyTypeText_(amtEl, derbyResultFinalAmt_(pseudo), countDur); }
        if (subEl) subEl.textContent = derbyRoomPlayerSub_(p);
      }
    }, tReveal);
    derbySeqAfter_(() => {
      if (!live()) return;
      derbyRoomSeqFinalizeSlip_(seq, p, pseudo);
    }, tReveal + countDur + 260);
  }
  function derbyRoomSeqFinalizeSlip_(seq, p, pseudo) {
    if (!seq || derbyRoomSeq !== seq) return;
    derbySeqClearTimers_();
    derbyWinCountStop_();
    const pr = pseudo || derbyRoomPlayerRes_(p);
    derbyApplyResultHighlights_(pr);
    const betsEl = $("derbyWinBets");
    let kept = 0, missed = 0, missedStake = 0;
    if (betsEl) {
      const rows = Array.prototype.slice.call(betsEl.querySelectorAll(".derby-win-bet"));
      rows.forEach(row => {
        const outcome = row.dataset.outcome || "lost";
        row.classList.add("is-" + outcome);
        if (outcome === "lost") {
          row.classList.add("is-dropping");
          row.hidden = true;
          missed++;
          missedStake += Number(row.dataset.stake) || 0;
        } else {
          kept++;
        }
      });
      betsEl.classList.remove("is-closing");
      betsEl.style.maxHeight = "";
      betsEl.scrollTop = 0;
      betsEl.hidden = !kept;
      betsEl.classList.toggle("is-final", kept > 0);
    }
    const missedEl = $("derbyWinMissed");
    if (missedEl) {
      if (kept > 0 && missed > 0) {
        missedEl.textContent = missed + " other leg" + (missed === 1 ? "" : "s") + " missed · −" + missedStake + " 🐾";
        missedEl.hidden = false;
      } else {
        missedEl.hidden = true;
        missedEl.textContent = "";
      }
    }
    const amtEl = $("derbyWinAmt");
    if (amtEl) amtEl.textContent = derbyResultFinalAmt_(pr);
    const subEl = $("derbyWinSub");
    if (subEl) subEl.textContent = derbyRoomPlayerSub_(p);
    seq.phase = "held";
    const hasNext = seq.idx + 1 < seq.order.length;
    const nextP = hasNext ? seq.order[seq.idx + 1] : null;
    const actions = $("derbyWinActions");
    if (actions) actions.hidden = false;
    const btn = $("derbyWinCollect");
    if (btn) {
      btn.hidden = false;
      btn.disabled = false;
      btn.textContent = hasNext ? "Next: " + nextP.avatar + " " + nextP.name + " ➜" : "🏁 See results";
    }
    const token = seq.token;
    derbySeqAfter_(() => {
      if (derbyRoomSeq === seq && seq.token === token && seq.phase === "held" && derbyResultSeqRunning) {
        derbyRoomSeqNextSlip_();
      }
    }, 1700);
  }
  function derbyRoomSeqSkip_() {
    const seq = derbyRoomSeq;
    if (!seq || !derbyResultSeqRunning) return;
    if (seq.phase === "anim") {
      const p = seq.order[seq.idx];
      if (!p) { derbyRoomSeqNextSlip_(); return; }
      derbyRoomSeqFinalizeSlip_(seq, p, derbyRoomPlayerRes_(p));
    } else if (seq.phase === "held") {
      derbySeqClearTimers_();
      derbyRoomSeqNextSlip_();
    }
  }
  // Final room screen: standings, active player's result, Next round.
  function derbyRoomSeqShowFinal_(res) {
    derbySeqClearTimers_();
    derbyWinCountStop_();
    derbyRoomSeqToken++;
    derbyRoomSeq = null;
    derbyResultSeqRunning = false;
    derbyResultSeqDone = true;
    derbyResultSeqRes = res;
    const box = $("derbyWin");
    const room = (res && res.room) || {};
    const players = Array.isArray(room.players) ? room.players : [];
    const byPid = {};
    players.forEach(p => { byPid[p.pid] = p; });
    const standings = Array.isArray(room.standings) && room.standings.length ? room.standings : derbyRoomStandings_(players);
    const activeR = players.find(p => p.pid === room.activePid) || null;
    const top = standings.length ? byPid[standings[0].pid] : null;
    const anyWin = players.some(p => p.won && (Number(p.net) || 0) > 0);
    const activePseudo = activeR ? derbyRoomPlayerRes_(activeR) : null;
    const kind = activePseudo ? derbyResultKind_(activePseudo) : "lose";
    if (box) {
      box.classList.remove("is-win", "is-push", "is-lose", "is-split", "is-sequencing");
      box.classList.add("is-room", "is-" + kind, "is-done");
    }
    const resultsEl = $("derbyWinResults");
    if (resultsEl) {
      resultsEl.classList.add("room-board");
      resultsEl.innerHTML = derbyRoomStandingsHtml_(res);
    }
    const betsEl = $("derbyWinBets");
    if (betsEl) {
      betsEl.innerHTML = "";
      betsEl.hidden = true;
      betsEl.style.maxHeight = "";
      betsEl.classList.remove("is-final", "is-closing");
    }
    const missedEl = $("derbyWinMissed");
    if (missedEl) { missedEl.hidden = true; missedEl.textContent = ""; }
    const icoEl = $("derbyWinIco");
    if (icoEl) icoEl.innerHTML = kind === "win" ? "🏆" : anyWin ? "👑" : derbyFlagSvg_();
    const titleEl = $("derbyWinTitle");
    if (titleEl) titleEl.textContent = kind === "win" && activeR ? activeR.name + " wins the round!" : kind === "push" ? "Push" : "Race finished";
    const quipEl = $("derbyWinQuip");
    if (quipEl) {
      const quip = top
        ? (top.coins > 0 ? "👑 " + top.name + " leads the room with " + top.coins + " 🐾" : "Everyone's out of chips — open ⚙ Room to reset stacks.")
        : "";
      quipEl.textContent = quip;
      quipEl.hidden = !quip;
    }
    const amtEl = $("derbyWinAmt");
    if (amtEl) amtEl.textContent = activePseudo ? derbyResultFinalAmt_(activePseudo) : "";
    const subEl = $("derbyWinSub");
    if (subEl) {
      subEl.textContent = activeR
        ? activeR.name + "'s stack: " + activeR.coins + " 🐾 · Room round " + (Number(room.round) || 0)
        : "";
    }
    const actions = $("derbyWinActions");
    if (actions) actions.hidden = false;
    const btn = $("derbyWinCollect");
    if (btn) { btn.textContent = "Next round"; btn.hidden = false; btn.disabled = false; }
    if (btn) { try { btn.focus({ preventScroll: true }); } catch (e) {} }
  }
  // Room result popup: plays each bettor's slip recap (rows in, scroll, outcomes, keep winners /
  // drop losers) in turn, then reveals the room standings with a Next round button.
  function derbyShowRoomWin_(res) {
    const box = $("derbyWin");
    if (!box || !res || !res.room) return;
    const players = Array.isArray(res.room.players) ? res.room.players : [];
    const anyWin = players.some(p => p.won && (Number(p.net) || 0) > 0);
    derbySeqClearTimers_();
    derbyWinCountStop_();
    derbyRoomSeq = null;
    derbyRoomSeqToken++;
    derbyResultSeqRunning = false;
    derbyResultSeqDone = false;
    derbyResultSeqRes = res;
    derbyWinWalletFinal = Number(derbyState.coins) || 0;
    box.classList.remove("is-win", "is-push", "is-lose", "is-split", "is-done", "is-sequencing", "show", "closing", "is-room");
    box.classList.add("is-room");
    const conf = $("derbyWinConfetti");
    if (conf) {
      if (anyWin) {
        const colors = ["#22d3ee", "#ff4fd8", "#fbbf24", "#a78bfa", "#34d399", "#f97316", "#fde047", "#f8fafc"];
        let html = "";
        for (let i = 0; i < 26; i++) {
          const left = Math.round(Math.random() * 100);
          const dur = (1.8 + Math.random() * 1.8).toFixed(2);
          const delay = (Math.random() * 1.6).toFixed(2);
          const drift = Math.round(Math.random() * 140 - 70);
          const spin = Math.round(360 + Math.random() * 720);
          html += `<span class="derby-confetti-piece" style="left:${left}%;width:${6 + Math.round(Math.random() * 6)}px;height:${8 + Math.round(Math.random() * 8)}px;background:${colors[Math.floor(Math.random() * colors.length)]};--dur:${dur}s;--delay:${delay}s;--drift:${drift}px;--spin:${spin}deg"></span>`;
        }
        conf.innerHTML = html;
      } else {
        conf.innerHTML = "";
      }
    }
    const resultsEl = $("derbyWinResults");
    if (resultsEl) { resultsEl.classList.remove("room-board"); resultsEl.innerHTML = ""; }
    const betsEl = $("derbyWinBets");
    if (betsEl) { betsEl.innerHTML = ""; betsEl.hidden = true; betsEl.style.maxHeight = ""; }
    const missedEl = $("derbyWinMissed");
    if (missedEl) { missedEl.hidden = true; missedEl.textContent = ""; }
    const actions = $("derbyWinActions");
    if (actions) actions.hidden = true;
    if (derbyWinCloseTimer) { clearTimeout(derbyWinCloseTimer); derbyWinCloseTimer = 0; }
    box.hidden = false;
    void box.offsetWidth;
    box.classList.add("show");
    const reduce = typeof reducedMotion === "function" && reducedMotion();
    if (reduce) { derbyRoomSeqShowFinal_(res); return; }
    derbyRoomSeqStart_(res);
  }
  function derbyShowWin_(res) {
    if (!res || !derbyState) return;
    const box = $("derbyWin");
    if (!box) return;
    if (res.room) { res.celebrated = true; derbyShowRoomWin_(res); return; }
    const resElTop = $("derbyWinResults");
    if (resElTop) resElTop.classList.remove("room-board");
    box.classList.remove("is-room");
    res.celebrated = true;
    derbySeqClearTimers_();
    derbyWinCountStop_();
    derbyResultSeqRunning = false;
    derbyResultSeqDone = false;
    derbyResultSeqRes = res;
    derbyWinWalletFinal = Number(derbyState.coins) || 0;
    const winCast = derbyCast_();
    const settled = Array.isArray(res.bets) ? res.bets : [];
    const kind = derbyResultKind_(res);
    box.classList.remove("is-win", "is-push", "is-lose", "is-split", "is-done", "is-sequencing", "show", "closing");
    box.classList.add("is-" + kind);
    const conf = $("derbyWinConfetti");
    if (conf) {
      if (kind === "win") {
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
      } else {
        conf.innerHTML = "";
      }
    }
    const first = res.first || null, second = res.second || null;
    const lastH = res.last || null, secondLastH = res.secondLast || null;
    const numTag = (place, h) => h ? place + " · #" + derbyHorseNum_(winCast, h) : place;
    const faceHtml = (h, tag) => h
      ? `<span class="derby-win-face"><span class="derby-win-face-pic" style="--c:${esc(h.color)};--c2:${esc(h.accent || "#ffffff")};--c3:${esc(h.detail || "#333333")}">` +
        `<img src="${esc(derbyPortraitSrc_(h))}" alt="${esc(h.name + " — " + tag)}" onerror="this.remove()">${derbyMiniSvg_(h, false)}</span>` +
        `<span class="derby-win-face-name">${esc(h.name)}</span><span class="derby-win-face-tag">${esc(tag)}</span></span>`
      : "";
    const resultsEl = $("derbyWinResults");
    if (resultsEl) {
      resultsEl.innerHTML =
        `<div class="derby-win-result" data-market="top">` +
          `<span class="derby-win-result-tag">⭐ Top 2</span>` +
          `<span class="derby-win-result-faces">${faceHtml(first, numTag("1st", first))}${faceHtml(second, numTag("2nd", second))}</span>` +
        `</div>` +
        `<div class="derby-win-result" data-market="bottom">` +
          `<span class="derby-win-result-tag">🐢 Last 2</span>` +
          `<span class="derby-win-result-faces">${faceHtml(secondLastH, numTag("2nd last", secondLastH))}${faceHtml(lastH, numTag("last", lastH))}</span>` +
        `</div>`;
    }
    let betsHtml = "";
    settled.forEach((b, i) => {
      const ha = derbyCastHorse_(b.aId, winCast), hb = derbyCastHorse_(b.bId, winCast);
      const n1 = ha ? derbyHorseNum_(winCast, ha) : "?";
      const n2 = hb ? derbyHorseNum_(winCast, hb) : "?";
      const names = (ha ? ha.name : "?") + " & " + (hb ? hb.name : "?");
      const icons = ((ha && ha.icon) || "") + ((hb && hb.icon) || "");
      const outcome = b.won ? "won" : b.push ? "push" : "lost";
      const status = b.won ? "✓ +" + (Number(b.net) || 0) : b.push ? "↩ Push" : "✗ Lost";
      betsHtml += `<div class="derby-win-bet" data-outcome="${outcome}" data-stake="${Number(b.stake) || 0}" style="--i:${i}" title="${esc(names)}">` +
        `<span class="derby-win-bet-tag">${b.market === "bottom" ? "🐢 Last 2" : "⭐ Top 2"}</span>` +
        `<span class="derby-win-bet-pair">${esc(n1 + "-" + n2)}</span>` +
        `<span class="derby-win-bet-names" aria-hidden="true">${esc(icons || names)}</span>` +
        `<span class="derby-win-bet-stake">${esc(String(b.stake))} 🐾</span>` +
        `<span class="derby-win-bet-status">${esc(status)}</span>` +
      `</div>`;
    });
    const betsEl = $("derbyWinBets");
    if (betsEl) {
      betsEl.innerHTML = betsHtml;
      betsEl.hidden = !settled.length;
      betsEl.classList.remove("is-closing", "is-final");
      betsEl.style.maxHeight = "";
      betsEl.scrollTop = 0;
    }
    const missedEl = $("derbyWinMissed");
    if (missedEl) { missedEl.hidden = true; missedEl.textContent = ""; }
    const icoEl = $("derbyWinIco");
    if (icoEl) icoEl.innerHTML = kind === "win" ? "🏆" : kind === "push" ? "↩️" : derbyFlagSvg_();
    const titleEl = $("derbyWinTitle");
    if (titleEl) titleEl.textContent = kind === "win" ? "You win!" : kind === "push" ? "Push" : kind === "split" ? "Split result" : "Race finished";
    const quipEl = $("derbyWinQuip");
    if (quipEl) {
      const quip = derbyResultQuip_(res, kind);
      quipEl.textContent = quip;
      quipEl.hidden = !quip;
    }
    const amtEl = $("derbyWinAmt");
    if (amtEl) amtEl.textContent = "";
    const subEl = $("derbyWinSub");
    if (subEl) subEl.textContent = "";
    const actions = $("derbyWinActions");
    if (actions) actions.hidden = true;
    const btn = $("derbyWinCollect");
    if (btn) btn.textContent = "🎲 New Odds";
    if (derbyWinCloseTimer) { clearTimeout(derbyWinCloseTimer); derbyWinCloseTimer = 0; }
    box.hidden = false;
    void box.offsetWidth;
    box.classList.add("show");
    const reduce = typeof reducedMotion === "function" && reducedMotion();
    if (reduce) { derbyResultSeqFinalize_(res); return; }
    derbyResultSeqStart_(res);
  }
  function derbyScheduleWin_(res, delay) {
    if (!res || res.celebrated) return;
    if (derbyWinTimer) clearTimeout(derbyWinTimer);
    derbyWinTimer = setTimeout(() => {
      derbyWinTimer = 0;
      if (derbyResult === res && !res.celebrated) derbyShowWin_(res);
    }, delay || 0);
  }

  function derbyStopAfter_() {
    if (derbyAfterRaf) { cancelAnimationFrame(derbyAfterRaf); derbyAfterRaf = 0; }
  }
  function derbyStopRaceLoop_() {
    if (derbyRaceRaf) { cancelAnimationFrame(derbyRaceRaf); derbyRaceRaf = 0; }
  }
  function derbyStopBetHold_() {
    if (derbyHoldDelay) { clearTimeout(derbyHoldDelay); derbyHoldDelay = 0; }
    if (derbyHoldRepeat) { clearInterval(derbyHoldRepeat); derbyHoldRepeat = 0; }
  }
  function derbyResetForfeit_() {
    if (derbyForfeitTimer) { clearTimeout(derbyForfeitTimer); derbyForfeitTimer = 0; }
    const btn = $("derbyForfeitBtn");
    if (btn) {
      btn.classList.remove("armed");
      btn.textContent = "🏳️ Forfeit";
      btn.setAttribute("aria-label", "Forfeit this race");
    }
  }
  // Mid-race Forfeit: first tap arms the button, a second tap within ~2.6s abandons the race,
  // forfeits the held stake and starts a fresh round (new cast/biome/odds).
  function derbyForfeitClick_() {
    if (!derbyRacing) return;
    if (derbyForfeitTimer) { derbyForfeitRace_(); return; }
    const btn = $("derbyForfeitBtn");
    if (btn) {
      btn.classList.add("armed");
      btn.textContent = "Tap again to forfeit";
      btn.setAttribute("aria-label", "Tap again to forfeit this race");
    }
    derbyForfeitTimer = setTimeout(() => {
      derbyForfeitTimer = 0;
      if (!derbyRacing) return;
      if (btn) {
        btn.classList.remove("armed");
        btn.textContent = "🏳️ Forfeit";
        btn.setAttribute("aria-label", "Forfeit this race");
      }
    }, 2600);
  }
  function derbyForfeitRace_() {
    if (!derbyRacing || !derbyState) return;
    const stake = derbyRace && Number(derbyRace.totalStake) > 0
      ? Number(derbyRace.totalStake) : derbyTotalStake_();
    derbyStopCountdown_();
    derbyStopRaceLoop_();
    derbyStopAfter_();
    derbyRacing = false;
    derbyResultStage = false;
    derbyResetForfeit_();
    derbyHideReveal_();
    // The held stake is forfeited: no payout, recorded as a lost race in the weekly net.
    if (derbyRoomOn_()) {
      // Room races: every held stake (already deducted at the start) is lost; solo stats untouched.
      derbyRoom.pending = [];
      derbyRoomSave_();
    } else {
      derbyState.pendingStake = 0;
      const wk = derbyWeekKey_(Date.now());
      if (derbyState.weekKey !== wk) { derbyState.weekKey = wk; derbyState.weekNet = 0; }
      derbyState.weekNet = (derbyState.weekNet || 0) - stake;
      derbyState.races = (derbyState.races || 0) + 1;
      if (derbyState.races === 1) derbyState.howOpen = false;
      derbySave_();
    }
    derbyResult = null;
    derbyRace = null;
    derbyPickIds.length = 0;
    derbyPickBottomIds.length = 0;
    derbyNewRound_(); // rolls a fresh cast, biome (not the forfeited one) and odds
    if (typeof toast === "function") toast("🏳️ Race forfeited — stake lost. New track rolled!", { ms: 2600 });
  }
  function derbyClearTrackConfetti_() {
    const box = $("derbyTrackConfetti");
    if (box) box.innerHTML = "";
    const flash = $("derbyFinishFlash");
    if (flash) flash.classList.remove("on");
    const burst = $("derbyFinishBurst");
    if (burst) burst.innerHTML = "";
  }
  // One-shot beat as the winner crosses the wire (independent of bet outcome): a quick gold flash
  // over the track plus a small confetti burst at the winner's lane on the finish stripe. The
  // burst lives inside the scrolled .derby-post wrapper so its coordinates follow the post.
  function derbyFinishBeat_() {
    if (!derbyRace || (typeof reducedMotion === "function" && reducedMotion())) return;
    const flash = $("derbyFinishFlash");
    if (flash) {
      flash.classList.remove("on");
      void flash.offsetWidth;
      flash.classList.add("on");
    }
    const burst = $("derbyFinishBurst");
    if (!burst) return;
    const w = derbyRace.runners.find(r => r.horse && r.horse.id === derbyRace.winnerId) || derbyRace.runners[0];
    const idx = w ? w.laneIdx : 0;
    const d = derbyLaneDepth_(idx);
    const feetY = derbyLaneStart_(idx) + DERBY_LANE_SIZES[idx] / 2 + 2 * d;
    burst.style.left = (-11 + 19 * d).toFixed(1) + "px";
    burst.style.top = feetY.toFixed(1) + "px";
    const colors = ["#22d3ee", "#ff4fd8", "#fbbf24", "#a78bfa", "#34d399", "#f97316", "#fde047", "#f8fafc"];
    let html = "";
    for (let i = 0; i < 18; i++) {
      const ang = -Math.PI / 2 + (Math.random() - 0.5) * 2.4;
      const dist = 24 + Math.random() * 44;
      const bx = Math.cos(ang) * dist;
      const by = Math.sin(ang) * dist * 0.8 - 6;
      const streamer = Math.random() < 0.3;
      const wPx = streamer ? 2 : 2 + Math.random() * 3;
      const hPx = 4 + Math.random() * 4;
      const col = colors[Math.floor(Math.random() * colors.length)];
      html += `<i style="width:${wPx.toFixed(1)}px;height:${hPx.toFixed(1)}px;background:${col};border-radius:${streamer ? "999px" : "1.5px"};--bx:${bx.toFixed(1)}px;--by:${by.toFixed(1)}px;--br:${Math.round(200 + Math.random() * 520)}deg;animation-delay:${(Math.random() * 0.06).toFixed(2)}s"></i>`;
    }
    burst.innerHTML = html;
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

  // Event-line roulette: driven by wall-clock elapsed time in the race loop. Shows a card
  // flickering through every accident type and clear, then pops the pre-rolled outcome and
  // holds it while race time crawls underneath.
  function derbyRevealFrame_(elapsed) {
    const race = derbyRace;
    const track = $("derbyTrack");
    const box = $("derbyReveal");
    const rv = race && race.reveal;
    if (!rv || !box) return;
    const wall = rv.spinMs + rv.holdMs;
    const dt = elapsed - rv.at;
    if (dt < 0 || dt >= wall) {
      if (!box.hidden) box.hidden = true;
      if (track) track.classList.remove("reveal");
      return;
    }
    if (track) track.classList.add("reveal");
    const spinning = dt < rv.spinMs;
    let type, landed;
    if (spinning && rv.spinMs > 0) {
      const idx = derbyRevealCardIndex_(dt / rv.spinMs, rv.steps);
      type = rv.seq[Math.min(idx, rv.steps - 1)];
      landed = false;
    } else {
      type = rv.outcome.type;
      landed = true;
    }
    const key = type + (landed ? "|land" : "|spin");
    if (box.dataset.card !== key) {
      box.dataset.card = key;
      const icoEl = $("derbyRevealIco"), titleEl = $("derbyRevealTitle"), subEl = $("derbyRevealSub");
      if (spinning && rv.spinMs > 0) {
        const face = DERBY_CARD_FACES[type] || DERBY_CARD_FACES.clean;
        if (icoEl) icoEl.textContent = face.icon;
        if (titleEl) titleEl.textContent = face.title;
        if (subEl) subEl.textContent = "Spinning…";
      } else {
        if (icoEl) icoEl.textContent = rv.outcome.icon;
        if (titleEl) titleEl.textContent = rv.outcome.title;
        if (subEl) subEl.textContent = rv.outcome.sub;
      }
    }
    box.hidden = false;
    box.classList.toggle("spinning", !landed);
    box.classList.toggle("landed", landed);
    box.classList.toggle("clean", landed && !rv.outcome.accident);
    box.classList.toggle("accident", landed && rv.outcome.accident);
    if (landed && !rv.landed) {
      rv.landed = true;
      if (rv.outcome.accident && typeof navigator !== "undefined" && navigator.vibrate) {
        try { navigator.vibrate(30); } catch (e) {}
      }
    }
  }
  function derbyHideReveal_() {
    if (derbyRace && derbyRace.reveal) derbyRace.reveal.landed = false;
    const box = $("derbyReveal");
    if (box) {
      box.hidden = true;
      box.classList.remove("spinning", "landed", "clean", "accident");
      delete box.dataset.card;
    }
    const track = $("derbyTrack");
    if (track) track.classList.remove("reveal");
  }

  function derbyResetScene_() {
    if (!derbyInited) return;
    derbyStopCountdown_();
    derbyStopCommentary_();
    derbyResultStage = false;
    derbyApplyStageMode_();
    derbyStopAfter_();
    derbyStopRaceLoop_();
    derbyResetForfeit_();
    derbyHideWin_();
    derbyHideReveal_();
    const track = $("derbyTrack");
    if (track) track.classList.remove("racing", "sprint", "slowmo", "disaster", "disaster-quake", "disaster-hurricane", "disaster-tornado", "disaster-flood", "disaster-storm", "disaster-bees", "disaster-cactus", "disaster-rockfall", "disaster-ice", "disaster-mud");
    const G = derbyGeometry_();
    if (track) {
      track.querySelectorAll(".derby-runner").forEach(el => {
        el.classList.remove("jet-on", "legs-on", "chase-on", "fighting", "buck-on", "telegraph", "airborne", "picked", "winner", "superjump-on", "freeze-on", "mouse-on", "fetch-on", "fallen", "swept", "struck", "tornado-on", "bees-on", "trip-on", "cactus-on", "mud-on", "rock-on", "ice-on");
        el.style.opacity = "";
        el.style.visibility = "";
        el.style.transform = "translate(" + G.startX + "px,0px)";
        const art = el.querySelector(".derby-animal");
        if (art) art.style.transform = "";
        derbyGaitRest_(el);
      });
    }
    const cracksBox = $("derbyCracks");
    if (cracksBox) cracksBox.innerHTML = "";
    const tripCone = $("derbyTripCone");
    if (tripCone) { tripCone.style.visibility = "hidden"; tripCone.classList.remove("hit"); }
    const funnel = $("derbyFunnel");
    if (funnel) { funnel.style.display = "none"; funnel.style.opacity = ""; }
    const bolt = $("derbyBolt");
    if (bolt) { bolt.style.display = "none"; bolt.style.opacity = ""; }
    derbyUpdateHazards_(0, G);
    const finishFlash = $("derbyFinishFlash");
    if (finishFlash) finishFlash.classList.remove("on");
    const finishBurst = $("derbyFinishBurst");
    if (finishBurst) finishBurst.innerHTML = "";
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
    if (post) post.style.setProperty("--post-x", (G.startX + DERBY_RUNNER_FRONT - 8 + G.D * DERBY_GROUND_SCROLL).toFixed(1) + "px");
    const trig = $("derbyTrigger");
    if (trig) {
      const lineP = (DERBY_CONFIG.reveal && DERBY_CONFIG.reveal.line) || 0.32;
      trig.style.visibility = "hidden";
      trig.style.transform = "translate(" + (G.startX + lineP * G.D).toFixed(1) + "px,0px)";
    }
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
    const cast = derbyCast_();
    const hasResult = !!(derbyResult && derbyResult.order && derbyResult.order.length);
    const wc = $("derbyWinnerCard");
    if (wc) {
      if (!hasResult) {
        wc.hidden = true;
        if (wc.dataset.who) { delete wc.dataset.who; wc.innerHTML = ""; }
      } else {
        const isBottom = derbyResult.market === "bottom";
        const ord = derbyResult.order;
        const wn = isBottom ? ord[ord.length - 1] : ord[0];
        const wn2 = ord.length > 1 ? (isBottom ? ord[ord.length - 2] : ord[1]) : null;
        const wh = cast[wn - 1];
        const wh2 = wn2 != null ? cast[wn2 - 1] : null;
        const pairMode = !!(wh && wh2);
        const wkey = (isBottom ? "bottom:" : "top:") + wn + ":" + (wn2 != null ? wn2 + ":" : "") + (wh ? wh.id : "") + (wh2 ? ":" + wh2.id : "");
        if (wc.dataset.who !== wkey) {
          wc.dataset.who = wkey;
          wc.classList.toggle("winner-bottom", isBottom);
          wc.classList.toggle("winner-two", pairMode);
          const pic = h =>
            `<span class="derby-winner-pic" style="--c:${esc(h.color)};--c2:${esc(h.accent || "#ffffff")};--c3:${esc(h.detail || "#333333")}">${derbyPortraitImg_(h, "derby-winner-img")}${derbyMiniSvg_(h, false)}</span>`;
          if (pairMode) {
            // Both markets show their two finishers: 2nd-last + last, or 1st + 2nd.
            const a = isBottom ? wh2 : wh, b = isBottom ? wh : wh2;
            const an = isBottom ? wn2 : wn, bn = isBottom ? wn : wn2;
            wc.innerHTML =
              `<span class="derby-winner-crown" aria-hidden="true">${isBottom ? "🏁" : "👑"}</span>` +
              `<span class="derby-winner-tag">${isBottom ? "Last 2" : "Top 2"}</span>` +
              `<span class="derby-winner-pair">${pic(a)}${pic(b)}</span>` +
              `<span class="derby-winner-name">${an} · ${esc(a.name)} &amp; ${bn} · ${esc(b.name)}</span>`;
          } else if (!isBottom && wh) {
            wc.innerHTML =
              `<span class="derby-winner-crown" aria-hidden="true">👑</span>` +
              `<span class="derby-winner-tag">Winner</span>` +
              `<span class="derby-winner-pic" style="--c:${esc(wh.color)};--c2:${esc(wh.accent || "#ffffff")};--c3:${esc(wh.detail || "#333333")}">${derbyPortraitImg_(wh, "derby-winner-img")}${derbyMiniSvg_(wh, false)}</span>` +
              `<span class="derby-winner-name">${wn} · ${esc(wh.name)}</span>`;
          } else {
            wc.innerHTML = "";
          }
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
        const wh = cast[wn - 1];
        const pkey = "res:" + (derbyResult.photo ? "p" : "n") + wn + ":" + (wh ? wh.id : "");
        if (photo.dataset.callout !== pkey) {
          photo.dataset.callout = pkey;
          photo.innerHTML = wh ? derbyCalloutWinnerHtml_(wh, derbyResult.photo ? "📸 Photo finish! " : "🏁 ", cast) : "";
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
      const h = cast[n - 1];
      if (!h) return "";
      const crossed = flags.charAt(i) === "1";
      const ink = crossed ? derbyInkFor_(h.color) : h.color;
      return `<span class="derby-ord${i === 0 ? " first" : ""}${crossed ? "" : " pending"}" title="${esc(h.name)} · ${esc(h.speciesName)}" style="--c:${esc(h.color)};--ink:${esc(ink)}">` +
        `<span class="derby-ord-ico" aria-hidden="true"><span class="derby-ord-pic">${derbyPortraitImg_(h, "derby-ord-img")}${derbyMiniSvg_(h, true)}</span></span>` +
        `<span class="derby-ord-num">${n}</span></span>`;
    }).join("");
    (derbyResult.dnf || []).forEach(d => {
      const h = cast[d.num - 1];
      if (!h) return;
      const ico = d.reason === "explosion" ? "💥" : d.reason === "buck" ? "🤠"
        : d.reason === "rabbitStop" ? "🛑" : d.reason === "mouse" ? "🐭" : d.reason === "fetch" ? "🎾"
        : d.reason === "quake" ? "🕳️" : d.reason === "flood" ? "🌊" : d.reason === "storm" ? "⚡"
        : d.reason === "tornado" ? "🌪️" : d.reason === "cactus" ? "🌵" : d.reason === "rockfall" ? "🪨"
        : d.reason === "ice" ? "🧊" : d.reason === "mud" ? "🕳️" : "💢";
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
      `<span class="derby-stall" style="top:${derbyLaneStart_(i) + DERBY_LANE_SIZES[i] - DERBY_LANE_H - 1}px;left:${i * 5}px;--sl:${i};--depth:${derbyLaneDepth_(i)}"></span>`
    ).join("");
    const runners = cfg.horses.map((h, i) =>
      `<span class="derby-runner" data-runner="${esc(h.id)}" data-species="${esc(h.species)}" style="--c:${esc(h.color)};--c2:${esc(h.accent || "#ffffff")};--c3:${esc(h.detail || "#333333")};--ink:${esc(derbyInkFor_(h.color))};--d:${(i * -0.06).toFixed(2)}s;--fid:${(i * 0.37).toFixed(2)}s;--p1:${i % 4};--p2:${(i + 2) % 4};top:${derbyLaneTop_(i)}px;--depth:${derbyLaneDepth_(i)};z-index:${10 + i}">` +
      `<span class="derby-dust" aria-hidden="true"></span>` +
      `<span class="derby-bees" aria-hidden="true"><i></i><i></i><i></i></span>` +
      `<span class="derby-animal">${derbyRunnerArtHtml_(h)}</span>` +
      `<span class="derby-num">${i + 1}</span><span class="derby-warn" aria-hidden="true">!</span></span>`
    ).join("");
    const hazards = `<span class="derby-hazard hz-cone" data-hp="0.46"></span>` +
      `<span class="derby-hazard hz-puddle" data-hp="0.58"></span>` +
      `<span class="derby-hazard hz-cone" data-hp="0.70"></span>`;
    track.innerHTML = `
      <div class="derby-zoom" id="derbyZoom">
      <div class="derby-world" id="derbyWorld">
        <div class="derby-layer derby-far" id="derbyFar"></div>
        <div class="derby-layer derby-dirt" id="derbyDirt"></div>
        <div class="derby-layer derby-lanes" id="derbyLanes"></div>
        <div class="derby-layer derby-lane-guides" id="derbyLaneGuides"></div>
        <div class="derby-layer derby-streaks" id="derbyStreaks"></div>
        <div class="derby-layer derby-decor" id="derbyDecor"></div>
        <div class="derby-layer derby-rail derby-rail-top" id="derbyRailTop"></div>
        <div class="derby-layer derby-rail derby-rail-bot" id="derbyRailBot"></div>
        <div class="derby-layer derby-near" id="derbyNear"></div>
        <span class="derby-fx" id="derbyFx" aria-hidden="true"></span>
        <div class="derby-gate" id="derbyGate">${gateStalls}</div>
        <div class="derby-post" id="derbyPost"><span class="derby-post-stripe"></span><span class="derby-post-pole far"></span><span class="derby-post-pole near"></span><span class="derby-finish-burst" id="derbyFinishBurst" aria-hidden="true"></span></div>
        <div class="derby-trigger" id="derbyTrigger" aria-hidden="true"><span class="derby-trigger-lab">⚡ EVENT</span></div>
        <div class="derby-cracks" id="derbyCracks" aria-hidden="true"></div>
        ${hazards}
        ${runners}
        <span class="derby-trip-cone hz-cone" id="derbyTripCone" aria-hidden="true"></span>
        <span class="derby-flyer" id="derbyRider" aria-hidden="true"><svg viewBox="0 0 16 18" aria-hidden="true"><circle cx="8" cy="5" r="3.4" fill="#f6d7b0" stroke="#5b4636" stroke-width=".6"/><path d="M4.6 4.2 C5.2 1 10.8 1 11.4 4.2 Z" fill="#1e293b"/><path d="M3.4 15.4 C4 10.4 12 10.4 12.6 15.4 Z" fill="#f8fafc" stroke="#334155" stroke-width=".7"/></svg></span>
        <span class="derby-brawl" id="derbyBrawl" aria-hidden="true">💢</span>
        <span class="derby-mouse" id="derbyMouse" aria-hidden="true">🐭</span>
        <span class="derby-toy" id="derbyToy" aria-hidden="true">🎾</span>
        <span class="derby-boom" id="derbyBoom" aria-hidden="true"></span>
        <span class="derby-funnel" id="derbyFunnel" aria-hidden="true"><svg viewBox="0 0 64 96" aria-hidden="true"><path d="M4 6 Q32 -2 60 6 Q48 22 42 34 Q40 62 36 92 Q32 98 28 92 Q24 62 22 34 Q16 22 4 6 Z" fill="#cbd5e1" fill-opacity=".82" stroke="#64748b" stroke-width="1.5"/><path d="M10 14 Q32 22 54 14 M16 26 Q32 32 48 26 M22 46 Q32 50 42 46 M25 64 Q32 67 39 64 M28 78 Q32 80 36 78" fill="none" stroke="#475569" stroke-opacity=".55" stroke-width="2" stroke-linecap="round"/></svg></span>
        <span class="derby-bolt" id="derbyBolt" aria-hidden="true"><svg viewBox="0 0 24 90" aria-hidden="true"><path d="M14 0 L6 38 L13 38 L5 88 L20 34 L12 34 L19 0 Z" fill="#fde047" stroke="#fffbeb" stroke-width="1.6" stroke-linejoin="round"/></svg></span>
        <div class="derby-order" id="derbyOrder"></div>
      </div>
      </div>
      <canvas class="derby-cam-canvas" id="derbyCamCanvas" aria-hidden="true"></canvas>
      <button type="button" class="derby-cam-btn" id="derbyCamBtn" aria-label="Switch camera" title="Switch camera" aria-pressed="false"><span class="derby-cam-ico" aria-hidden="true">📷</span><span class="derby-cam-lab" id="derbyCamLab">Side</span><span class="derby-cam-live" id="derbyCamLive" hidden><i></i>LIVE</span></button>
      <span class="derby-finish-pill" id="derbyFinishPill" hidden><span class="derby-finish-pill-ico" aria-hidden="true">🏁</span><b id="derbyFinishPillTxt">1,000 m to finish</b></span>
      <span class="derby-finish-flash" id="derbyFinishFlash" aria-hidden="true"></span>
      <div class="derby-speed" aria-hidden="true"></div>
      <div class="derby-winner-card" id="derbyWinnerCard" hidden aria-hidden="true"></div>
      <div class="derby-track-confetti" id="derbyTrackConfetti" aria-hidden="true"></div>
      <div class="derby-photo" id="derbyPhoto" hidden>📸 Photo finish!</div>
      <div class="derby-event" id="derbyEvent" hidden></div>
      <div class="derby-reveal" id="derbyReveal" hidden aria-hidden="true">
        <span class="derby-reveal-tag">⚡ Event roulette</span>
        <div class="derby-reveal-card">
          <span class="derby-reveal-ico" id="derbyRevealIco">✅</span>
          <span class="derby-reveal-title" id="derbyRevealTitle">Clear track!</span>
          <span class="derby-reveal-sub" id="derbyRevealSub"></span>
        </div>
      </div>`;
    const camBtn = $("derbyCamBtn");
    if (camBtn) {
      camBtn.addEventListener("click", e => {
        e.preventDefault();
        e.stopPropagation();
        const next = derbyCamMode === "broadcast" ? "side" : "broadcast";
        derbyCamSetMode_(next, true);
        if (derbyRace && next === "broadcast") {
          derbyBroadcastFrame_(derbyCamLastT, derbyGeometry_(), derbyCameraProgress_(derbyCamLastT));
        }
      });
    }
    derbyCamSprites_();
    const progEl = $("derbyProgress");
    if (progEl) {
      progEl.innerHTML = `<span class="derby-prog-lab" aria-hidden="true">Race standings</span><span class="derby-prog-row">` +
        cfg.horses.map((h, i) =>
          `<span class="derby-prog-dot" data-prog-dot="${esc(h.id)}" title="${esc(h.name)} · ${esc(h.speciesName)}" style="--c:${esc(h.color)};--ink:${esc(derbyInkFor_(h.color))};order:${i}">` +
          `<span class="derby-prog-ord">${["1st", "2nd", "3rd"][i] || (i + 1) + "th"}</span>` +
          `<span class="derby-prog-ava">${derbyPortraitImg_(h, "derby-prog-pic")}<span class="derby-prog-num">${i + 1}</span></span>` +
          `<span class="derby-prog-name"><span class="derby-prog-nname">${esc(h.name)}</span></span></span>`
        ).join("") + `</span>`;
    }
    const entryIco = $("derbyEntryIco");
    if (entryIco) {
      entryIco.innerHTML = cfg.horses.filter(h => h.species === "horse" || h.species === "rabbit" || h.species === "tortoise")
        .map(h => `<span class="derby-entry-pic" title="${esc(h.name)}" style="--c:${esc(h.color)};--c2:${esc(h.accent || "#ffffff")};--c3:${esc(h.detail || "#333333")}">` +
          `${derbyPortraitImg_(h, "derby-entry-img")}${derbyMiniSvg_(h, false)}</span>`).join("");
    }
    derbyCastOrder = derbyShuffleCast_(null);
    derbyBiome = derbyRollBiome_();
    derbySyncBiome_();
    derbySyncTrackCast_();
    derbyForm = derbyRollForm_(derbyCast_());
    derbyBuildRoster_();
    derbyBuildBoard_();
    $("derbyStakes").innerHTML = cfg.stakes.map(s =>
      `<button type="button" class="chip derby-stake" data-stake="${s}">${s}</button>`
    ).join("");
    derbyState = derbyLoad_();
    derbyCommentaryRecent = Array.isArray(derbyState.commRecent) ? derbyState.commRecent.slice(-DERBY_COMM_RECENT_MAX) : [];
    derbyRoomLoad_(); // saved profiles + any active pass & play room (binds the active player)
    if (!derbyRoomOn_()) {
      derbyApplyGrant_(derbyState, Date.now());
      derbySave_(); // also clears any interrupted-race pending stake
    }

    const viewRoot = $("view-derby");
    if (viewRoot) viewRoot.addEventListener("click", e => {
      const t = e.target;
      if (derbyRacing) return;
      const deadResetBtn = t && t.closest ? t.closest("#derbyDeadEndReset") : null;
      if (deadResetBtn) {
        derbyDeadEndArm = false;
        if (derbyDeadEndTimer) { clearTimeout(derbyDeadEndTimer); derbyDeadEndTimer = 0; }
        derbyRoomResetStacks_();
        return;
      }
      const deadEndBtn = t && t.closest ? t.closest("#derbyDeadEndEnd") : null;
      if (deadEndBtn) {
        if (!derbyDeadEndArm) {
          derbyDeadEndArm = true;
          if (derbyDeadEndTimer) clearTimeout(derbyDeadEndTimer);
          derbyDeadEndTimer = setTimeout(() => {
            derbyDeadEndTimer = 0;
            derbyDeadEndArm = false;
            derbyUpdateUI_();
          }, 2600);
          derbyUpdateUI_();
          return;
        }
        derbyDeadEndArm = false;
        if (derbyDeadEndTimer) { clearTimeout(derbyDeadEndTimer); derbyDeadEndTimer = 0; }
        derbyRoomEnd_(true);
        return;
      }
      const roomOpenBtn = t && t.closest ? t.closest("#derbyRoomBtn, [data-room-open]") : null;
      if (roomOpenBtn) { derbyOpenRoomModal_(); return; }
      const roomPlayerBtn = t && t.closest ? t.closest("[data-room-player]") : null;
      if (roomPlayerBtn) { derbyRoomSwitch_(Number(roomPlayerBtn.dataset.roomPlayer)); return; }
      const roomPassBtn = t && t.closest ? t.closest("[data-room-pass]") : null;
      if (roomPassBtn) { derbyRoomPass_(); return; }
      const roomSkipBtn = t && t.closest ? t.closest("[data-room-skip]") : null;
      if (roomSkipBtn) { derbyRoomToggleSkip_(); return; }
      const roomLbBtn = t && t.closest ? t.closest("[data-room-lb]") : null;
      if (roomLbBtn) { derbyOpenLeaderboardSheet_(); return; }
      const profBtn = t && t.closest ? t.closest("[data-profile]") : null;
      if (profBtn) {
        if (!derbyResult) derbyOpenProfile_(profBtn.dataset.profile);
        return;
      }
      const howBtn = t && t.closest ? t.closest("#derbyHowBtn, #derbyHowInfo") : null;
      if (howBtn && derbyState) {
        // The "?" beside New Odds jumps to the help at the bottom, so it always opens it.
        const viaInfo = howBtn.id === "derbyHowInfo";
        derbyState.howOpen = viaInfo ? true : !derbyState.howOpen;
        derbySave_();
        derbyUpdateUI_();
        if (viaInfo) {
          const howEl = $("derbyHow");
          if (howEl && typeof howEl.scrollIntoView === "function") {
            const reduce = typeof reducedMotion === "function" && reducedMotion();
            try { howEl.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" }); }
            catch (err) { howEl.scrollIntoView(); }
          }
        }
        return;
      }
      const winnersBtn = t && t.closest ? t.closest("#derbyWinnersBtn") : null;
      if (winnersBtn && derbyState) {
        derbyWinnersOpen = !derbyWinnersOpen;
        derbyUpdateUI_();
        return;
      }
      const whyBtn = t && t.closest ? t.closest("#derbyWhyBtn") : null;
      if (whyBtn && derbyState) {
        derbyWhyOpen = !derbyWhyOpen;
        derbyUpdateUI_();
        return;
      }
      const marketBtn = t && t.closest ? t.closest("[data-market]") : null;
      if (marketBtn) {
        if (derbyResult) return;
        const m = marketBtn.dataset.market === "bottom" ? "bottom" : "pair";
        if (m !== derbyMarket) {
          derbyMarket = m;
          derbyNotice = "";
          derbyBuildBoard_();
          derbyUpdateUI_();
        }
        return;
      }
      const rosterBtn = t && t.closest ? t.closest("[data-roster-pick]") : null;
      if (rosterBtn) {
        if (derbyResult) return;
        derbyToggleRacer_(rosterBtn.dataset.rosterPick);
        return;
      }
      const pickBtn = t && t.closest ? t.closest("[data-pick]") : null;
      if (pickBtn) {
        if (derbyResult) return;
        const betId = derbyBetId_(derbyMarket, pickBtn.dataset.pick);
        if (derbyFindBet_(betId)) {
          // Tapping an added odds cell again removes that bet from the slip.
          if (derbyDeleteBet_(betId)) {
            derbyNotice = "Removed from bet slip.";
            if (typeof navigator !== "undefined" && navigator.vibrate) {
              try { navigator.vibrate(12); } catch (e) {}
            }
          }
          derbyUpdateUI_();
          return;
        }
        const cast = derbyCast_();
        const p = derbyPairByKey_(cast, pickBtn.dataset.pick);
        if (p) {
          if (derbyAddBet_(derbyMarket, p)) {
            if (derbyMarket === "bottom") derbyPickBottomIds.length = 0;
            else derbyPickIds.length = 0;
          }
          derbyUpdateUI_();
        }
        return;
      }
      const stakeBtn = t && t.closest ? t.closest("[data-stake]") : null;
      if (stakeBtn && !stakeBtn.disabled) {
        if (derbyResult) return;
        derbyDefaultBet = Number(stakeBtn.dataset.stake) || cfg.stakes[0];
        derbyNotice = "";
        derbyUpdateUI_();
        return;
      }
    });
    // Bottom bet sheet: its own handlers since it lives outside the scrolling card.
    const slipEl = $("derbySlip");
    if (slipEl) {
      slipEl.addEventListener("click", e => {
        const t = e.target;
        const toggle = t && t.closest ? t.closest("#derbySlipToggle") : null;
        if (toggle) { derbySlipOpen = !derbySlipOpen; derbyRenderSlip_(); return; }
        if (derbyRacing) return;
        const betDel = t && t.closest ? t.closest("[data-bet-del]") : null;
        if (betDel) {
          if (derbyResult) return;
          if (derbyDeleteBet_(betDel.dataset.betDel)) derbyUpdateUI_();
          return;
        }
        const betStep = t && t.closest ? t.closest("[data-bet-inc], [data-bet-dec]") : null;
        if (betStep) {
          if (derbyResult) return;
          if (derbyHoldFired) { derbyHoldFired = false; return; }
          const id = betStep.dataset.betInc || betStep.dataset.betDec;
          const dir = betStep.dataset.betInc ? 10 : -10;
          const bet = derbyFindBet_(id);
          if (bet && derbyAdjustBet_(id, dir)) derbyRefreshSlipRow_(bet);
          derbyUpdateUI_();
          return;
        }
      });
      // Press-and-hold repeats the slip stake steppers quickly.
      slipEl.addEventListener("pointerdown", e => {
        const btn = e.target && e.target.closest ? e.target.closest("[data-bet-inc], [data-bet-dec]") : null;
        if (!btn || btn.disabled || derbyRacing || derbyResult) return;
        derbyHoldFired = false;
        const id = btn.dataset.betInc || btn.dataset.betDec;
        const dir = btn.dataset.betInc ? 10 : -10;
        const fire = () => {
          const bet = derbyFindBet_(id);
          if (bet && derbyAdjustBet_(id, dir)) derbyRefreshSlipRow_(bet);
        };
        derbyStopBetHold_();
        derbyHoldDelay = setTimeout(() => {
          derbyHoldDelay = 0;
          derbyHoldFired = true;
          fire();
          derbyHoldRepeat = setInterval(() => {
            const bet = derbyFindBet_(id);
            if (!bet || derbyRacing || derbyResult) { derbyStopBetHold_(); return; }
            if (derbyAdjustBet_(id, dir)) derbyRefreshSlipRow_(bet);
          }, 85);
        }, 380);
      });
      ["pointerup", "pointercancel", "pointerleave"].forEach(ev => slipEl.addEventListener(ev, () => {
        derbyStopBetHold_();
        if (derbyHoldFired) setTimeout(() => { derbyHoldFired = false; }, 60);
      }));
    }
    // The main call-to-action lives on the empty left side of the track (outside the card).
    const raceBtn = $("derbyRaceBtn");
    if (raceBtn) raceBtn.addEventListener("click", () => {
      if (derbyRacing || !derbyState) return;
      if (derbyResult) { derbyNewRound_(); return; }
      if (!derbyRoomOn_()) {
        const added = derbyApplyGrant_(derbyState, Date.now());
        if (added > 0) derbySave_();
      }
      if (!derbySlipSummary_().hasBets) {
        // Empty slip (or no bets anywhere in the room): point the player at the roster and board.
        derbyNotice = derbyRoomOn_()
          ? "Add at least one bet to a slip first — or pass the device to the next player."
          : "Add at least one bet to the slip first.";
        derbyUpdateUI_();
        if (typeof fxClass_ === "function") {
          ["derbyRoster", "derbyBoard"].forEach(id => { const el = $(id); if (el) fxClass_(el, "derby-board-nudge", 620); });
        }
        return;
      }
      derbyStartRace_();
    });
    const playBtn = $("derbyPlayBtn");
    if (playBtn) playBtn.addEventListener("click", () => { if (typeof navTab_ === "function") navTab_("derby"); });
    const backBtn = $("derbyBackBtn");
    if (backBtn) backBtn.addEventListener("click", () => { derbyHideWin_(); if (typeof navBack_ === "function") navBack_("game"); });
    const collectBtn = $("derbyWinCollect");
    if (collectBtn) collectBtn.addEventListener("click", derbyWinDismiss_);
    const forfeitBtn = $("derbyForfeitBtn");
    if (forfeitBtn) forfeitBtn.addEventListener("click", derbyForfeitClick_);
    const winBox = $("derbyWin");
    if (winBox) winBox.addEventListener("click", e => {
      // While the recap animates, any tap on it (or its backdrop) skips the current step. Taps on
      // the action buttons are handled by the buttons themselves (never double-skip).
      if (derbyResultSeqRunning) {
        const t = e.target;
        if (t && t.closest && t.closest("#derbyWinActions")) return;
        derbyResultSeqSkip_();
      }
    });
    const profClose = $("derbyProfileClose");
    if (profClose) profClose.addEventListener("click", derbyCloseProfile_);
    const profModal = $("derbyProfile");
    if (profModal) profModal.addEventListener("click", e => { if (e.target === profModal) derbyCloseProfile_(); });
    const roomModal = $("derbyRoomModal");
    if (roomModal) {
      roomModal.addEventListener("click", e => {
        if (e.target === roomModal) { derbyCloseRoomModal_(); return; }
        const t = e.target;
        if (!t || !t.closest) return;
        if (t.closest("#derbyRoomClose")) { derbyCloseRoomModal_(); return; }
        if (t.closest("#roomStartBtn")) { derbyRoomLobbyAction_("start"); return; }
        if (t.closest("#roomResetStacks")) { derbyRoomLobbyAction_("reset"); return; }
        if (t.closest("#roomEndRoom")) { derbyRoomLobbyAction_("end"); return; }
        if (t.closest("#roomCloseBtn")) { derbyCloseRoomModal_(); return; }
        if (t.closest("#roomProfileSave")) { derbyRoomLobbyAction_("save"); return; }
        if (t.closest("#roomProfileCancel")) { derbyRoomLobbyAction_("cancel"); return; }
        if (t.closest("#roomLoanCreate")) { derbyRoomLoanAction_("create"); return; }
        const repayEl = t.closest("[data-loan-repay]");
        if (repayEl) { derbyRoomLoanAction_("repay", repayEl.dataset.loanRepay); return; }
        const callEl = t.closest("[data-loan-call]");
        if (callEl) { derbyRoomLoanAction_("call", callEl.dataset.loanCall); return; }
        const kickEl = t.closest("[data-loan-kick]");
        if (kickEl) { derbyRoomLoanAction_("kick", kickEl.dataset.loanKick); return; }
        const leaveEl = t.closest("[data-room-leave]");
        if (leaveEl && derbyRoomOn_()) {
          const pid = leaveEl.dataset.roomLeave;
          const p = derbyRoom.players.find(x => x.pid === pid);
          if (!p) return;
          if (!derbyRoomArm_("leave:" + pid)) {
            derbyRoomModalNotice = "Tap Sure? again to remove " + p.name + " from the room" +
              (derbyRoom.players.length <= 1 ? " (this closes the room)." : " (what they owe is taken from their stack; loans they made are forgiven).");
            derbyRenderRoomModal_();
            return;
          }
          const lastOne = derbyRoom.players.length <= 1;
          derbyRoomModalNotice = p.name + " left the room.";
          derbyRoomRemovePlayer_(pid);
          if (!lastOne) { derbyRenderRoomModal_(); derbyRoomModalToTop_(); }
          return;
        }
        const selEl = t.closest("[data-room-sel]");
        if (selEl) { derbyRoomLobbyAction_("sel", selEl.dataset.roomSel); return; }
        const editEl = t.closest("[data-room-edit]");
        if (editEl) { derbyRoomLobbyAction_("edit", editEl.dataset.roomEdit); return; }
        const delEl = t.closest("[data-room-del]");
        if (delEl) { derbyRoomLobbyAction_("del", delEl.dataset.roomDel); return; }
        if (t.closest("[data-room-add]")) { derbyRoomLobbyAction_("add"); return; }
        const avEl = t.closest("[data-room-avatar]");
        if (avEl) { derbyRoomLobbyAction_("avatar", avEl.dataset.roomAvatar); return; }
        const chipsEl = t.closest("[data-room-chips]");
        if (chipsEl) { derbyRoomLobbyAction_("chips", chipsEl.dataset.roomChips); return; }
      });
      roomModal.addEventListener("change", e => {
        if (e.target && e.target.id === "roomChipsInput") derbyRoomLobbyAction_("chips-custom");
      });
      roomModal.addEventListener("keydown", e => {
        if (e.key === "Enter" && e.target && e.target.id === "roomNameInput") {
          e.preventDefault();
          derbyRoomLobbyAction_("save");
        } else if (e.key === "Enter" && e.target && e.target.id === "roomChipsInput") {
          e.preventDefault();
          derbyRoomLobbyAction_("chips-custom");
        }
      });
    }
    const lbModal = $("derbyLbModal");
    if (lbModal) {
      lbModal.addEventListener("click", e => {
        if (e.target === lbModal) { derbyCloseLeaderboardSheet_(); return; }
        if (e.target && e.target.closest && e.target.closest("#derbyLbClose")) derbyCloseLeaderboardSheet_();
      });
    }
    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && roomModal && !roomModal.hidden) derbyCloseRoomModal_();
      else if (e.key === "Escape" && profModal && !profModal.hidden) derbyCloseProfile_();
      else if (e.key === "Escape" && lbModal && !lbModal.hidden) derbyCloseLeaderboardSheet_();
      else if (e.key === "Escape" && winBox && !winBox.hidden && derbyResultSeqRunning) derbyResultSeqSkip_();
    });
    window.addEventListener("resize", derbyResize_);

    derbyResetScene_();
    derbyTimer = setInterval(derbyTick_, 1000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) derbyTick_(); });
    derbyTick_();
  }

  function derbyClearResult_() {
    if (derbyRacing) return;
    derbyResultStage = false;
    derbyResult = null;
    derbyRace = null;
    derbyResetScene_();
  }

  // Called when leaving the Paw Derby page (nav away): close any win screen and finish any
  // post-result play-out so no animation keeps running off-screen.
  function derbyLeave_() {
    derbyCloseProfile_();
    derbyCloseRoomModal_();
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
    if (derbyResult && !derbyResult.celebrated && derbyRace) {
      const track = $("derbyTrack");
      if (track) track.classList.remove("racing");
      derbyRenderFrame_(derbyRace.endT || (derbyRace.maxFinish + 450), derbyGeometry_());
      derbyRenderOrder_();
      derbyScheduleWin_(derbyResult, 0);
      derbyTick_();
      return;
    }
    if (derbyRoomOn_()) {
      // Room in progress: keep every player's slip and the current round as they were. If the
      // race already finished while away, bring its result popup back.
      derbyRoomBind_();
      if (derbyResult && derbyResult.room && derbyRace) derbyShowRoomWin_(derbyResult);
      else if (derbyResult && derbyRace) derbyScheduleWin_(derbyResult, 0);
      derbyUpdateUI_();
      derbyTick_();
      return;
    }
    derbyNewRound_();
    derbyTick_();
  }

  function derbyResize_() {
    if (!derbyInited) return;
    if (derbyRacing) { derbyLayoutRaceHud_(); return; }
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
    // Room chips are a closed stack (no timed refills); solo Paw Coins keep refilling.
    if (!derbyRoomOn_()) {
      const added = derbyApplyGrant_(derbyState, Date.now());
      if (added > 0) {
        derbySave_();
        derbyPopWallet_();
      }
    }
    derbyUpdateUI_();
  }

  function derbyUpdateUI_() {
    if (!derbyState) return;
    const cfg = DERBY_CONFIG;
    const roomOn = derbyRoomOn_();
    // Keep the active player's slip/stack synced to the room (and persist any slip edits), then
    // auto-skip a broke active player's turn when someone else can still bet.
    if (roomOn) {
      derbyRoomStore_();
      derbyRoomAutoSkipBroke_();
    }
    const activeP = roomOn ? derbyRoomActiveP_() : null;
    const capTxt = cfg.maxCoins.toLocaleString("en-MY");
    derbyWalletNodes_().forEach(el => {
      el.textContent = "🐾 " + derbyState.coins.toLocaleString("en-MY");
      el.title = roomOn
        ? (activeP ? activeP.name + "'s chips" : "Room chips") + " · pass & play room"
        : "Paw Coins · refill cap " + capTxt;
    });
    derbyRenderRoomBar_();
    derbyApplyStageMode_();
    const cardEl = $("derbyCard");
    if (cardEl) {
      cardEl.classList.toggle("derby-live", derbyRacing || !!derbyResult);
      cardEl.classList.toggle("derby-racing", derbyRacing);
    }
    // After the result the winner card fills the left side of the track, so the New Odds button
    // moves just below the track instead of overlapping it.
    const stageEl = document.querySelector(".derby-stage");
    if (stageEl) stageEl.classList.toggle("derby-result", !!derbyResult);
    // The live/result card hides the odds board, which makes the page much shorter; if the player
    // had scrolled down before tapping Start Race, the browser would clamp the scroll back to the
    // top and the whole page would appear to jump. Hold the view height until the new round returns.
    const viewEl = $("view-derby");
    if (viewEl) {
      viewEl.classList.toggle("derby-result-clean", !!derbyResult);
      const live = derbyRacing || !!derbyResult;
      if (live && derbyLiveHoldH > 0) viewEl.style.minHeight = derbyLiveHoldH + "px";
      else {
        viewEl.style.minHeight = "";
        if (!live) derbyLiveHoldH = 0;
      }
    }
    // Keep the race overlay (progress strip, leader HUD, distance dial and forfeit row) on screen
    // through the fullscreen result stage too, so it doesn't vanish abruptly the instant the last
    // runner crosses; it only clears when the arena returns to the normal page layout.
    const stageHud = derbyRacing || (!!derbyResult && derbyResultStage);
    const progEl = $("derbyProgress");
    if (progEl) progEl.hidden = !stageHud;
    const commEl = $("derbyCommentary");
    if (commEl) commEl.hidden = !stageHud;
    const hudEl = $("derbyRaceHud");
    if (hudEl) {
      hudEl.hidden = !stageHud;
      if (!hudEl.hidden) derbyLayoutRaceHud_();
    }
    const weekEl = $("derbyWeek");
    if (weekEl) {
      if (roomOn) {
        const st = derbyRoomStandings_(derbyRoom.players);
        const lead = st.length ? derbyFindRoomPlayer_(st[0].pid) : null;
        weekEl.textContent = "Room round " + (Number(derbyRoom.round) || 1) +
          (lead && lead.coins > 0 ? " · Leader: " + lead.avatar + " " + lead.name + " · " + lead.coins + " 🐾" : " · no chips left — reset stacks in ⚙ Room");
      } else {
        const wn = derbyState.weekNet || 0;
        weekEl.textContent = "Net this week: " + (wn > 0 ? "+" : "") + wn + " 🐾";
      }
    }
    const refill = roomOn
      ? "Pass & play · " + derbyRoom.players.length + " player" + (derbyRoom.players.length === 1 ? "" : "s") + " · separate stacks (" + derbyRoomClampChips_(derbyRoom.startCoins, DERBY_ROOM_START_COINS).toLocaleString("en-MY") + " start)"
      : derbyRefillText_();
    ["derbyRefill", "derbyRefillPage"].forEach(id => { const el = $(id); if (el) el.textContent = refill; });
    const rec = roomOn
      ? "Room · " + derbyRoom.players.length + " player" + (derbyRoom.players.length === 1 ? "" : "s") + " · round " + (Number(derbyRoom.round) || 1)
      : derbyRecordText_();
    ["derbyRecord", "derbyRecordPage"].forEach(id => { const el = $(id); if (el) el.textContent = rec; });
    const roomBtn = $("derbyRoomBtn");
    if (roomBtn) {
      roomBtn.textContent = roomOn ? "👥 Room · " + derbyRoom.players.length : "👥 Play with friends";
      roomBtn.classList.toggle("in-room", roomOn);
      roomBtn.setAttribute("aria-label", roomOn ? "Open pass and play room" : "Start a pass and play game with friends");
    }
    const histEl = $("derbyHistory");
    if (histEl) {
      const hkey = (derbyState.history || []).join("|");
      if (histEl.dataset.hkey !== hkey) {
        histEl.dataset.hkey = hkey;
        histEl.innerHTML = derbyHistoryTickerHtml_();
        histEl.setAttribute("aria-label", derbyHistoryText_());
      }
    }
    const winnersEl = $("derbyWinners"), winnersBtn = $("derbyWinnersBtn"), winnersList = $("derbyWinnersList");
    if (winnersEl) winnersEl.classList.toggle("open", derbyWinnersOpen);
    if (winnersBtn) winnersBtn.setAttribute("aria-expanded", derbyWinnersOpen ? "true" : "false");
    if (winnersList) {
      winnersList.hidden = !derbyWinnersOpen;
      const hist = derbyState.history || [];
      winnersList.innerHTML = hist.length
        ? hist.map(h => `<li>${esc(h)}</li>`).join("")
        : `<li class="derby-winners-none">No races yet — winners show up here.</li>`;
    }
    const whyBtn = $("derbyWhyBtn"), whyBody = $("derbyWhyBody");
    if (whyBtn) whyBtn.setAttribute("aria-expanded", derbyWhyOpen ? "true" : "false");
    if (whyBody) whyBody.hidden = !derbyWhyOpen;
    const howEl = $("derbyHow");
    if (howEl) {
      const open = !!derbyState.howOpen;
      howEl.classList.toggle("open", open);
      const hb = $("derbyHowBtn"), hbody = $("derbyHowBody"), hi = $("derbyHowInfo");
      if (hb) hb.setAttribute("aria-expanded", open ? "true" : "false");
      if (hi) hi.setAttribute("aria-expanded", open ? "true" : "false");
      if (hbody) hbody.hidden = !open;
    }

    // Keep the default bet among affordable chips while idle (race/result stakes are locked).
    if (!derbyRacing && !derbyResult) {
      const affordable = cfg.stakes.filter(s => s <= derbyState.coins);
      if (affordable.length && affordable.indexOf(derbyDefaultBet) === -1 && derbyDefaultBet > derbyState.coins) {
        derbyDefaultBet = affordable[affordable.length - 1];
      }
    }

    const cast = derbyCast_();
    const isBottom = derbyMarket === "bottom";
    const selIds = [];
    derbyPickList_().forEach(id => {
      if (selIds.length < 2 && selIds.indexOf(id) < 0 && derbyCastHorse_(id, cast)) selIds.push(id);
    });
    const slipSum = derbySlipSummary_();
    const hasBets = slipSum.hasBets;
    const totalStake = slipSum.stake;
    const busy = derbyRacing || !!derbyResult;
    // Dead end: nobody in the room can afford the smallest bet (and no bets are placed).
    const deadEnd = roomOn && !busy && derbyRoom.players.every(p =>
      (Number(p.coins) || 0) < cfg.stakes[0] && !(p.bets && p.bets.length));
    const biomeEl = $("derbyBiome");
    if (biomeEl) {
      const sig = derbyBiome + "|" + cast.map(h => h.id).join(",");
      if (biomeEl.dataset.sig !== sig) {
        biomeEl.dataset.sig = sig;
        biomeEl.innerHTML = derbyBiomeChipHtml_();
      }
    }
    const biomeBadge = $("derbyBiomeBadge");
    if (biomeBadge) {
      const B = derbyBiome_(derbyBiome);
      const prof = derbyBiomeEventProfile_(derbyBiome);
      const cleanPct = Math.round(prof.cleanChance * 100);
      const txt = B.icon + " " + B.name + " · " + (B.hazard ? "⚠ " + B.hazard : "No modifiers") + " · " + cleanPct + "% clean";
      if (biomeBadge.textContent !== txt) biomeBadge.textContent = txt;
      biomeBadge.title = B.name + " track — " + (B.note || "") + " · " + cleanPct + "% clean races";
    }
    const goalEl = $("derbyGoal");
    if (goalEl) goalEl.textContent = isBottom
      ? "🐢 Pick 2 — win if they finish last & 2nd last, either order"
      : "⭐ Pick 2 — win if they finish 1st & 2nd, either order";
    const card = $("derbyCard");
    if (card) card.querySelectorAll("[data-market]").forEach(b => {
      const on = b.dataset.market === derbyMarket;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.disabled = busy;
    });
    const rosterEl = $("derbyRoster");
    if (rosterEl) {
      rosterEl.setAttribute("aria-label", isBottom ? "Racers — pick two to finish last & 2nd last" : "Racers — pick two to finish 1st & 2nd");
      rosterEl.classList.toggle("has-pick", selIds.length > 0);
      rosterEl.querySelectorAll("[data-roster-pick]").forEach(b => {
        const on = selIds.indexOf(b.dataset.rosterPick) >= 0;
        b.classList.toggle("on", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
        b.disabled = busy;
      });
      rosterEl.querySelectorAll("[data-profile]").forEach(b => { b.disabled = busy; });
    }
    const board = $("derbyBoard");
    if (board) {
      const firstSelHorse = selIds.length === 1 ? derbyCastHorse_(selIds[0], cast) : null;
      const firstSelNum = firstSelHorse ? cast.indexOf(firstSelHorse) + 1 : 0;
      board.querySelectorAll("[data-pick]").forEach(b => {
        const added = !!derbyFindBet_(derbyBetId_(derbyMarket, b.dataset.pick));
        const parts = String(b.dataset.pick || "").split("-");
        const hasFirst = firstSelNum > 0 && (Number(parts[0]) === firstSelNum || Number(parts[1]) === firstSelNum);
        b.classList.remove("on");
        b.classList.toggle("added", added);
        b.classList.toggle("cand", !busy && !added && firstSelNum > 0 && hasFirst);
        b.classList.toggle("dim", !busy && firstSelNum > 0 && !hasFirst);
        if (!b.dataset.baseLabel) b.dataset.baseLabel = b.getAttribute("aria-label") || "";
        b.setAttribute("aria-pressed", added ? "true" : "false");
        b.setAttribute("aria-label", b.dataset.baseLabel + (added ? " — in bet slip, tap to remove" : ""));
        b.disabled = busy;
      });
      board.querySelectorAll("[data-hdr]").forEach(h => {
        h.classList.toggle("on", selIds.indexOf(h.dataset.hdrId) >= 0);
      });
      board.classList.remove("has-pick");
    }
    // At the gate, light up every animal that appears in the slip (plus the racer being picked).
    const trackEl = $("derbyTrack");
    if (trackEl && !derbyRacing && !derbyResult) {
      const lit = {};
      derbyBets.forEach(b => { lit[b.aId] = true; lit[b.bId] = true; });
      selIds.forEach(id => { lit[id] = true; });
      trackEl.querySelectorAll(".derby-runner").forEach(el => {
        el.classList.toggle("picked", !!lit[el.dataset.runner]);
      });
    }
    const stakesEl = $("derbyStakes");
    if (stakesEl) stakesEl.querySelectorAll("[data-stake]").forEach(b => {
      const s = Number(b.dataset.stake);
      const on = s === derbyDefaultBet;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.disabled = busy || s > derbyState.coins;
    });
    derbyRenderSlip_();

    const btn = $("derbyRaceBtn");
    const canRace = slipSum.canRace;
    const sub = $("derbyCtaSub");
    const setSub = txt => { if (sub) { sub.textContent = txt || ""; sub.hidden = !txt; } };
    let gateMode = "idle";
    if (btn) {
      btn.classList.remove("invite", "playing", "result", "place");
      const label = $("derbyCtaLabel");
      const setLabel = txt => { if (label) label.textContent = txt; else btn.textContent = txt; };
      if (derbyResult) {
        btn.disabled = false;
        setLabel("🔄 New Odds");
        setSub("");
        btn.setAttribute("aria-label", "Reset the race with new odds");
        btn.classList.add("result");
        gateMode = "result";
      } else if (derbyRacing) {
        // During the countdown the gate stays shut with its lights filling; it opens at GO.
        btn.disabled = true;
        setLabel(derbyCountingDown ? "🏁 Get Ready" : "🏁 Start Race");
        setSub(derbyCountingDown ? "3 · 2 · 1 · GO!" : "And they're off!");
        btn.removeAttribute("aria-label");
        btn.classList.add("playing");
        gateMode = derbyCountingDown ? "counting" : "racing";
      } else {
        const pendingNames = slipSum.pending || [];
        btn.disabled = hasBets ? !canRace : (roomOn ? true : derbyState.coins < cfg.stakes[0]);
        setLabel(hasBets ? "🏁 Start Race" : "🎯 Pick a Bet");
        setSub(hasBets
          ? (pendingNames.length
              ? "Waiting for " + pendingNames.join(", ") + " to bet or skip"
              : slipSum.count + " bet" + (slipSum.count === 1 ? "" : "s") + " · " + totalStake + " 🐾")
          : "Tap a pair to add");
        btn.classList.toggle("invite", canRace);
        btn.classList.toggle("place", !hasBets);
        btn.removeAttribute("aria-label");
      }
    }
    const gateEl = $("derbyStart");
    if (gateEl) {
      // The starting-gate sign slides away for the countdown too, so only the countdown number
      // shows and the lined-up runners stay visible.
      gateEl.classList.toggle("out", gateMode === "racing" || gateMode === "counting");
      gateEl.classList.toggle("counting", gateMode === "counting");
      gateEl.classList.toggle("invite", gateMode === "idle" && canRace);
      gateEl.classList.toggle("place", gateMode === "idle" && !hasBets);
      gateEl.classList.toggle("result", gateMode === "result");
      const art = gateEl.querySelector(".gate-art");
      if (art) art.classList.toggle("is-armed", gateMode === "idle" && canRace);
    }
    const clockEl = $("derbyClock");
    if (clockEl) clockEl.hidden = !stageHud;
    derbySyncLiveBetsVis_();
    const clockRowEl = $("derbyClockRow");
    if (clockRowEl) clockRowEl.hidden = !stageHud;
    const forfeitEl = $("derbyForfeitBtn");
    if (forfeitEl) {
      forfeitEl.hidden = !stageHud;
      forfeitEl.disabled = !derbyRacing;
      if (!derbyRacing && (derbyForfeitTimer || forfeitEl.classList.contains("armed"))) derbyResetForfeit_();
    }

    const msg = $("derbyMsg");
    if (msg) {
      msg.className = "derby-msg";
      if (derbyRacing) {
        msg.textContent = "And they're off! 🏇💨";
      } else if (derbyResult) {
        msg.textContent = derbyResult.message;
        msg.classList.add(derbyResult.won ? "win" : derbyResult.push ? "push" : "lose");
      } else if (derbyNotice) {
        msg.textContent = derbyNotice;
      } else if (!hasBets) {
        if (deadEnd) {
          msg.textContent = "Everyone has fewer than " + cfg.stakes[0] + " 🐾 — no one can place the minimum bet.";
        } else if (derbyState.coins < cfg.stakes[0]) {
          msg.textContent = roomOn
            ? (activeP ? activeP.name : "This player") + " has no chips left — open the room to reset stacks."
            : "Out of Paw Coins — a free +" + cfg.grantCoins + " refill is on its way.";
        } else if (selIds.length === 1) {
          const h = derbyCastHorse_(selIds[0], cast);
          msg.textContent = (h ? h.name + " picked" : "One runner picked") + " — tap one more racer to add this pair.";
        } else {
          msg.textContent = roomOn
            ? "Tap a pair on the odds board, or tap two racers, to add a bet to " + (activeP ? activeP.name + "'s" : "the") + " slip — then pass the device."
            : "Tap a pair on the odds board, or tap two racers, to add a bet to the slip.";
        }
      } else if (roomOn && (slipSum.pending || []).length) {
        msg.textContent = "Waiting for " + slipSum.pending.join(", ") + " to bet or skip before the race can start.";
      } else if (derbyBetsStake_(derbyBets) > derbyState.coins) {
        msg.textContent = roomOn && activeP
          ? "Total stake is more than " + activeP.name + "'s chips — lower a stake or remove a bet."
          : "Total stake is more than your Paw Coins — lower a stake or remove a bet.";
      } else if (roomOn && !derbyBets.length) {
        msg.textContent = "Ready — " + slipSum.count + " bet" + (slipSum.count === 1 ? "" : "s") + " in the room · total stake " + totalStake + " 🐾. " +
          (activeP ? activeP.name + " has no bet — pass or Start Race." : "Pass or Start Race.");
      } else {
        msg.textContent = roomOn
          ? "Ready — " + slipSum.count + " bet" + (slipSum.count === 1 ? "" : "s") + " in the room · total stake " + totalStake + " 🐾. Tap Start Race to run."
          : "Ready — " + derbyBets.length + " bet" + (derbyBets.length === 1 ? "" : "s") + " · stake " + totalStake + " 🐾. Tap Start Race to run.";
      }
    }
    // All-broke dead end: give direct Reset stacks / End room buttons instead of only a notice.
    const deadEl = $("derbyDeadEnd");
    if (deadEl) {
      if (!deadEnd && derbyDeadEndArm) {
        derbyDeadEndArm = false;
        if (derbyDeadEndTimer) { clearTimeout(derbyDeadEndTimer); derbyDeadEndTimer = 0; }
      }
      deadEl.hidden = !deadEnd;
      if (deadEnd) {
        const startCoins = derbyRoomClampChips_(derbyRoom.startCoins, DERBY_ROOM_START_COINS);
        const resetBtn = $("derbyDeadEndReset");
        if (resetBtn) resetBtn.textContent = "♻ Reset stacks to " + startCoins.toLocaleString("en-MY");
        const endBtn = $("derbyDeadEndEnd");
        if (endBtn) endBtn.textContent = derbyDeadEndArm ? "Tap again to end room" : "🚪 End room";
        deadEl.classList.toggle("is-armed", derbyDeadEndArm);
      }
    }
  }

  // ======================= race arena & countdown =======================
  // Fullscreen race arena: scale the logical scene inside #derbyZoom so it fills the viewport
  // height. derbyGeometry_ divides the track width by the same zoom so the visible logical width
  // (and the runners' on-screen trajectory) stays exactly the same as on the normal stage.
  function derbyApplyStageMode_() {
    const view = $("view-derby"), track = $("derbyTrack"), zoom = $("derbyZoom");
    const on = !!derbyRacing || (derbyResultStage && !!derbyResult);
    if (view) view.classList.toggle("derby-race-mode", on);
    if (typeof document !== "undefined" && document.documentElement) {
      document.documentElement.classList.toggle("derby-race-lock", on);
    }
    if (on && view) {
      if (derbyArenaOutTimer) { clearTimeout(derbyArenaOutTimer); derbyArenaOutTimer = 0; }
      view.classList.remove("derby-arena-out");
    }
    if (on === derbyStageOn) return;
    derbyStageOn = on;
    if (!on) {
      derbyZoom = 1;
      if (track) {
        track.style.removeProperty("--race-h");
        track.style.removeProperty("--bg-sky");
        track.style.removeProperty("--bg-gnd");
      }
      const st = document.querySelector(".derby-stage");
      if (st) st.style.removeProperty("--race-h");
      if (zoom) {
        zoom.style.width = "";
        zoom.style.height = "";
        zoom.style.transform = "";
      }
      // Let the page settle back from the fullscreen arena instead of snapping (skipped under
      // reduced motion, where the animations are disabled too).
      if (view) {
        const reduce = typeof reducedMotion === "function" && reducedMotion();
        if (derbyArenaOutTimer) { clearTimeout(derbyArenaOutTimer); derbyArenaOutTimer = 0; }
        view.classList.remove("derby-arena-out");
        if (!reduce) {
          void view.offsetWidth;
          view.classList.add("derby-arena-out");
          derbyArenaOutTimer = setTimeout(() => {
            derbyArenaOutTimer = 0;
            const v = $("view-derby");
            if (v) v.classList.remove("derby-arena-out");
          }, 460);
        }
      }
      return;
    }
    const vh = window.innerHeight || document.documentElement.clientHeight || 640;
    const H = Math.min(DERBY_RACE_MAX_H, Math.max(DERBY_TRACK_H, Math.round(vh * 0.56)));
    if (track) track.style.setProperty("--race-h", H + "px");
    // The countdown overlay is a child of the stage: expose the track height there too so the
    // number can sit inside the bottom of the track, below the runners.
    const stageCd = document.querySelector(".derby-stage");
    if (stageCd) stageCd.style.setProperty("--race-h", H + "px");
    const Z = H / DERBY_TRACK_H;
    derbyZoom = Z;
    if (track) {
      track.style.setProperty("--bg-sky", (40 * Z).toFixed(1) + "px");
      track.style.setProperty("--bg-gnd", ((DERBY_TRACK_H - 32) * Z).toFixed(1) + "px");
    }
    const W = track && track.clientWidth ? track.clientWidth : 360;
    if (zoom) {
      zoom.style.width = (W / Z).toFixed(2) + "px";
      zoom.style.height = DERBY_TRACK_H + "px";
      zoom.style.transform = "scale(" + Z.toFixed(4) + ")";
    }
    derbyLayoutRaceHud_();
  }
  function derbyCountdownStep_(step) {
    const view = $("view-derby");
    const num = $("derbyCountdownNum"), box = $("derbyCountdown");
    if (view) view.classList.remove("cd-3", "cd-2", "cd-1", "cd-go");
    if (!step) {
      if (box) box.hidden = true;
      return;
    }
    const go = step === "go";
    if (num) {
      num.textContent = "";
      num.dataset.step = go ? "go" : String(step);
      num.classList.toggle("go", go);
      num.classList.remove("pop");
      void num.offsetWidth; // restart the pop animation on every beat
      num.classList.add("pop");
    }
    if (box) box.hidden = false;
    if (view) view.classList.add(go ? "cd-go" : "cd-" + step);
  }
  function derbyStopCountdown_() {
    if (derbyCountdownTimer) { clearTimeout(derbyCountdownTimer); derbyCountdownTimer = 0; }
    derbyCountingDown = false;
    derbyCountdownStep_(0);
  }
  // Called once the result popup has closed: drop the fullscreen result arena back to the normal
  // stage, re-render the final frame in unzoomed coordinates and show the clean post-race page.
  function derbyExitResultStage_() {
    if (!derbyResultStage) return;
    derbyResultStage = false;
    derbyCamReset_();
    derbyStopCommentary_();
    derbyApplyStageMode_();
    derbyStopAfter_();
    const track = $("derbyTrack");
    if (track) track.classList.remove("racing", "slowmo");
    if (derbyRace) {
      // Settle on the finish-line frame so the track keeps the runners/winner visible behind the page.
      const tEnd = derbyRace.cutT != null ? derbyRace.cutT : (derbyRace.endT || (derbyRace.maxFinish + 450));
      derbyRenderFrame_(tEnd, derbyGeometry_());
      derbyRenderOrder_();
    }
    derbyUpdateUI_();
  }

  // ======================= live race commentary =======================
  // Purely presentational lines derived from the existing race state: a commentator strip in the
  // empty band above the race clock reacts to leads, events, disasters, the final sprint and
  // photo finishes, with species-specific banter between beats.
  function derbyNewCommState_() {
    return {
      flags: {}, line: "", lastSay: 0, lastTier: null, nextAmbientWall: 0, nextJabAt: 0, lastCheck: 0,
      leaderId: "", order: null, overtakes: 0, recent: derbyCommentaryRecent.slice()
    };
  }
  function derbyEscapeRe_(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  function derbyCommAsset_(c, expr) {
    return "assets/derby/commentators/" + c.id + "-" + expr + ".png";
  }
  function derbyCommSetExpr_(expr) {
    const c = derbyActiveCommentator;
    if (!c) return;
    if (DERBY_COMMENTATOR_EXPRESSIONS.indexOf(expr) < 0) expr = "neutral";
    if (expr === derbyCommExprNow) return;
    const a = $("derbyCommFaceA"), b = $("derbyCommFaceB");
    if (!a || !b) return;
    derbyCommFaceOn = !derbyCommFaceOn;
    const show = derbyCommFaceOn ? a : b, hide = derbyCommFaceOn ? b : a;
    const av = $("derbyCommAvatar");
    show.onload = function() { if (av) av.classList.add("has-art"); };
    show.onerror = function() {
      this.onerror = null;
      const neutral = derbyCommAsset_(c, "neutral");
      if (this.getAttribute("src") !== neutral) this.src = neutral;
      else if (av) av.classList.remove("has-art");
    };
    derbyCommExprNow = expr;
    if (av) {
      av.classList.remove("expr-neutral", "expr-excited", "expr-anxious", "expr-surprised", "expr-happy");
      av.classList.add("expr-" + expr);
    }
    show.src = derbyCommAsset_(c, expr);
    show.classList.add("is-active");
    hide.classList.remove("is-active");
  }
  function derbyPrepCommentator_(c) {
    if (!c) return;
    derbyActiveCommentator = c;
    derbyCommFaceOn = false;
    derbyCommExprNow = "";
    derbyCommExprHoldUntil = 0;
    const nameEl = $("derbyCommName");
    if (nameEl) { nameEl.textContent = c.name; nameEl.title = c.name + " — " + c.role; }
    const av = $("derbyCommAvatar");
    if (av) av.classList.remove("has-art", "expr-neutral", "expr-excited", "expr-anxious", "expr-surprised", "expr-happy");
    const a = $("derbyCommFaceA"), b = $("derbyCommFaceB");
    if (a) { a.classList.remove("is-active"); a.removeAttribute("src"); }
    if (b) { b.classList.remove("is-active"); b.removeAttribute("src"); }
    DERBY_COMMENTATOR_EXPRESSIONS.forEach(expr => { const im = new Image(); im.src = derbyCommAsset_(c, expr); });
    derbyCommSetExpr_("neutral");
  }
  function derbyCommentaryHtml_(text) {
    const str = String(text || "");
    const cast = derbyCast_();
    const names = cast.map(h => h && h.name).filter(Boolean).sort((a, b) => b.length - a.length);
    if (!names.length) return esc(str);
    const re = new RegExp("(" + names.map(derbyEscapeRe_).join("|") + ")", "g");
    let out = "", last = 0, m;
    while ((m = re.exec(str))) {
      const name = m[0];
      const h = cast.find(x => x && x.name === name);
      if (!h) continue;
      out += esc(str.slice(last, m.index));
      const num = derbyHorseNum_(cast, h);
      out += '<span class="derby-comm-chip" style="--c:' + esc(h.color) + ';--ink:' + esc(derbyInkFor_(h.color)) + '" title="' + esc(h.name + " · " + h.speciesName + " · #" + num) + '">' +
        '<span class="derby-comm-chip-pic">' + derbyPortraitImg_(h, "derby-comm-chip-img") + derbyMiniSvg_(h, false) + '</span>' +
        '<span class="derby-comm-chip-num">' + num + '</span>' +
        '<span class="derby-comm-chip-name">' + esc(h.name) + '</span>' +
      '</span>';
      last = m.index + name.length;
    }
    out += esc(str.slice(last));
    return out;
  }
  // opts: { tier: "ambient" | "event" | "major", mood, expr, tag, featuredId }
  function derbyCommentarySay_(text, opts) {
    if (!text) return;
    if (!derbyCommentaryState) derbyCommentaryState = derbyNewCommState_();
    const st = derbyCommentaryState;
    if (st.line === text) return;
    const o = typeof opts === "string" ? { mood: opts } : (opts || {});
    const tier = DERBY_COMM_TIERS[o.tier] != null ? o.tier : "ambient";
    const mood = o.mood || "";
    const wantedExpr = o.expr || derbyExprForTier_(tier, mood);
    const now = performance.now();
    st.line = text;
    st.lastSay = now;
    st.lastTier = DERBY_COMM_TIERS[tier];
    st.nextAmbientWall = Math.max(st.nextAmbientWall || 0, now + DERBY_COMM_TIER_GAP.ambient);
    // Remember this line across the race and across races so the next race reaches for fresh material.
    const ri = derbyCommentaryRecent.indexOf(text);
    if (ri >= 0) derbyCommentaryRecent.splice(ri, 1);
    derbyCommentaryRecent.push(text);
    if (derbyCommentaryRecent.length > DERBY_COMM_RECENT_MAX) derbyCommentaryRecent.splice(0, derbyCommentaryRecent.length - DERBY_COMM_RECENT_MAX);
    st.recent = derbyCommentaryRecent.slice();
    const ex = derbyCommExprNext_(now, derbyCommExprNow, derbyCommExprHoldUntil, wantedExpr);
    derbyCommExprHoldUntil = ex.holdUntil;
    derbyCommSetExpr_(ex.expr);
    const box = $("derbyCommentary"), txtEl = $("derbyCommentaryText");
    if (!box || !txtEl) return;
    txtEl.innerHTML = derbyCommentaryHtml_(text);
    box.classList.remove("is-hot", "is-lead", "is-idle", "tier-ambient", "tier-event", "tier-major", "swap");
    if (mood) box.classList.add("is-" + mood);
    box.classList.add("tier-" + tier);
    box.dataset.tier = tier;
    // Kicker tab (event label) sits on the top-left edge of the panel. Racers are already shown
    // as colour-coded chips inside the line, so there is no separate racer nameplate.
    const kick = $("derbyCommKicker");
    if (kick) {
      const tag = String(o.tag || "");
      kick.textContent = tag;
      kick.hidden = !tag;
    }
    box.hidden = false;
    void box.offsetWidth;
    box.classList.add("swap");
  }
  function derbyStopCommentary_() {
    derbyCommentaryState = null;
    derbyCommExprHoldUntil = 0;
    const box = $("derbyCommentary"), txtEl = $("derbyCommentaryText");
    if (box) { box.hidden = true; box.classList.remove("is-hot", "is-lead", "is-idle", "tier-ambient", "tier-event", "tier-major", "swap"); }
    if (txtEl) txtEl.textContent = "";
    const kick = $("derbyCommKicker"); if (kick) kick.hidden = true;
  }
  function derbyScenarioCommentary_(cast, scenario) {
    if (!scenario || scenario.type === "clean") return "";
    const speciesHorse = sp => cast[derbySpeciesIdx_(cast, sp)];
    const nm = h => (h && h.name) || "Someone";
    const victims = (scenario.dnf || []).map(i => cast[i]).filter(Boolean);
    const vNames = victims.map(h => h.name).join(" & ");
    switch (scenario.type) {
      case "jet": { const h = speciesHorse("tortoise"); return "🚀 " + nm(h) + " found a jet pack! Somebody call air traffic control!"; }
      case "legs": { const h = speciesHorse("snake"); return "🦵 Wait — " + nm(h) + " has LEGS now! This is not a drill!"; }
      case "chase": { const r = speciesHorse("rabbit"), d = speciesHorse("dog"); return "🐇 " + nm(r) + " bolted and " + nm(d) + " has decided this is a chase, not a race!"; }
      case "superjump": { const h = speciesHorse("rabbit"); return "🦘 " + nm(h) + " just activated super jump! Is that even legal?!"; }
      case "rabbitStop": { const h = speciesHorse("rabbit"); return "🛑 " + nm(h) + " stopped dead near the line! The rest of the field sends its thanks!"; }
      case "explosion": { const h = cast[(scenario.explodedNum || 1) - 1]; return "💥 KABOOM! " + nm(h) + " has left the chat!"; }
      case "buck": { const h = speciesHorse("horse"); return "🤠 " + nm(h) + " has had enough — rider ejected, horse heading for the exit!"; }
      case "fight": { const d = speciesHorse("dog"), c = speciesHorse("cat"); return "💢 " + nm(d) + " and " + nm(c) + " stopped to settle an old score! The race goes on without them!"; }
      case "mouse": { const h = speciesHorse("cat"); return "🐭 " + nm(h) + " spotted a mouse and abandoned the race for a snack!"; }
      case "fetch": { const h = speciesHorse("dog"); return "🎾 " + nm(h) + " saw a ball. Priorities, people!"; }
      case "quake": return "🏚️ EARTHQUAKE! " + (vNames ? vNames + " fell into the cracks!" : "Everyone kept their feet — barely!");
      case "hurricane": return "🌀 Hurricane headwinds! It's every runner for themselves out there!";
      case "tornado": return "🌪️ TORNADO! " + (vNames ? vNames + " just got a free flight upgrade!" : "It touched down and left again!");
      case "flood": return "🌊 FLASH FLOOD! " + (vNames ? vNames + " are going for a swim!" : "The track is now a water feature!");
      case "storm": return "⚡ THUNDERSTORM! " + (vNames ? "Lightning zapped " + vNames + "!" : "Thunder claps over the track!");
      case "bees": { const h = cast[(scenario.beeNum || 1) - 1]; return "🐝 Bee swarm! " + nm(h) + " got stung — and immediately found another gear!"; }
      case "cactus": { const h = cast[(scenario.targetNum || 1) - 1]; return "🌵 Cactus! " + nm(h) + " backed into a prickle — ouch!"; }
      case "rockfall": return "🪨 ROCKFALL! " + (vNames ? vNames + " are now flat-pack runners!" : "Boulders are bouncing down the track!");
      case "ice": return "🧊 ICE PATCH! " + (vNames ? vNames + " slid straight into the snowbank!" : "Everybody watch your footing!");
      case "mud": { const h = cast[(scenario.targetNum || 1) - 1]; return "🕳️ Mud pit! " + nm(h) + " is stuck — lovely day for a mud bath!"; }
      case "cone": { const h = cast[(scenario.targetNum || 1) - 1]; return "🚧 Cone trip! " + nm(h) + " just ate a traffic cone — up and running again though!"; }
      default: return "";
    }
  }
  function derbyScenarioExpr_(scenario) {
    const t = scenario && scenario.type;
    if (t === "jet" || t === "legs" || t === "superjump" || t === "bees") return "excited";
    return "surprised";
  }
  // Event-driven commentary scheduler. Each tick it looks for a meaningful race event (winner,
  // photo finish, final stretch, track event, roulette, lead change, first overtake) and falls
  // back to ambient banter when nothing important is happening. Tier-aware cooldowns and the
  // seen-flags on `st` prevent repetitive lines; a blocked event simply retries on the next tick.
  function derbyCommentaryNext_(st, ctx) {
    if (!st) return null;
    const race = ctx.race || {}, voice = ctx.voice || {};
    const t = ctx.t || 0, now = ctx.now || 0, dur = ctx.dur || 25000;
    const horseById = ctx.horseById || (() => null);
    const active = (ctx.state && ctx.state.active) || [];
    const rv = race.reveal;
    const rouletteOn = !!(rv && t >= rv.at && t <= rv.at + (rv.spinMs + rv.holdMs) * rv.slowRate);
    const rand = typeof ctx.rng === "function" ? ctx.rng : Math.random;
    const gapOk = tier => {
      if (!st.lastSay) return true;
      const since = now - st.lastSay;
      const ti = DERBY_COMM_TIERS[tier];
      if (since < 420) return false;
      const prev = st.lastTier == null ? DERBY_COMM_TIERS.ambient : st.lastTier;
      if (ti > prev && since < 650) return false;
      return since >= DERBY_COMM_TIER_GAP[tier];
    };
    // 1. Winner takes the flag.
    if (!st.flags.winner && race.winnerFinish > 0 && t >= race.winnerFinish) {
      const w = horseById(race.winnerId);
      if (w && gapOk("major")) {
        st.flags.winner = true;
        const pickedWin = Array.isArray(race.pickIds) && race.pickIds.indexOf(race.winnerId) >= 0;
        const usePickWin = pickedWin && voice.pickWin && rand() < 0.55;
        return { type: "winner", text: derbyPickVoice_(voice, usePickWin ? "pickWin" : "win", [w], st, rand), tier: "major", mood: "lead", expr: "happy", tag: "Winner", featuredId: w.id };
      }
      return null;
    }
    // 2. Photo finish slow-motion window.
    if (!st.flags.photo && race.photoFinish && race.slowStart != null && t >= race.slowStart && t < race.slowEnd) {
      if (!gapOk("major")) return null;
      st.flags.photo = true;
      return { type: "photo", text: derbyPickVoice_(voice, "photo", [], st, rand), tier: "major", mood: "hot", expr: "surprised", tag: "Photo finish", featuredId: active[0] || "" };
    }
    // 3. Final stretch.
    if (!st.flags.sprint && t >= ctx.sprintAt) {
      if (!gapOk("major")) return null;
      st.flags.sprint = true;
      const leadId = active[0] || "";
      return { type: "sprint", text: derbyPickVoice_(voice, "sprint", [horseById(leadId), horseById(active[1])], st, rand), tier: "major", mood: "lead", expr: "excited", tag: "Final stretch", featuredId: leadId };
    }
    // 4. On-track scenario event (disaster / boost).
    if (!st.flags.event && race.commentaryEvent && race.commentaryEvent.at > 0 && t >= race.commentaryEvent.at) {
      if (!gapOk("major")) return null;
      st.flags.event = true;
      const text = race.commentaryEvent.text;
      return { type: "event", text: text, tier: "major", mood: "hot", expr: race.commentaryEvent.expr || "surprised", tag: "Track event", featuredId: derbyFirstMentionedId_(ctx.cast, text) };
    }
    // 5. Event roulette begins.
    if (!st.flags.reveal && rv && rv.at > 0 && t >= rv.at) {
      if (!gapOk("event")) return null;
      st.flags.reveal = true;
      return { type: "reveal", text: derbyPickVoice_(voice, "roulette", [], st, rand), tier: "event", mood: "hot", expr: "surprised", tag: "Event roulette" };
    }
    // Order-dependent checks are throttled so one snapshot drives lead/overtake/ambient detection.
    if (now - (st.lastCheck || 0) < 220) return null;
    st.lastCheck = now;
    const leadId = active[0] || "";
    if (leadId) {
      if (!st.leaderId) st.leaderId = leadId;
      else if (leadId !== st.leaderId) {
        // The roulette/accident reshuffled the lead, or the race is already decided: no extra line.
        if (rouletteOn || st.flags.winner) st.leaderId = leadId;
        else {
          if (!gapOk("major")) return null;
          const lh = horseById(leadId), ph = horseById(st.leaderId);
          // Name the runner who is actually second right now, not the previous leader: after a
          // disaster (e.g. lightning zapping the old leader down to 6th) the stale previous leader
          // would otherwise be announced as "ahead of" the new leader. Normal overtakes are
          // unchanged because the old leader is still the runner-up.
          const chaser = horseById(active[1] || "") || ph;
          st.leaderId = leadId;
          st.overtakes = (st.overtakes || 0) + 1;
          // The lead change itself is already an overtake (announced as "New leader" and counted in
          // the HUD), so the one-time "First overtake" line must not later fire as if the race had
          // had none — it is only used when the first overtake happens behind the leader.
          st.flags.firstOvertake = true;
          const pickedLead = Array.isArray(race.pickIds) && race.pickIds.indexOf(leadId) >= 0;
          const usePickLead = pickedLead && voice.pickLead && rand() < 0.55;
          return { type: "lead", text: derbyPickVoice_(voice, usePickLead ? "pickLead" : "lead", [lh, chaser], st, rand), tier: "major", mood: "lead", expr: "excited", tag: "New leader", featuredId: leadId };
        }
      }
      const order = active.slice(0, 4);
      if (!st.flags.firstOvertake && st.order && t > dur * 0.05) {
        for (let i = 1; i < order.length; i++) {
          const prevIdx = st.order.indexOf(order[i]);
          if (prevIdx > i || prevIdx < 0) {
            const passedId = prevIdx > i ? st.order[prevIdx - 1] : st.order[i];
            const mover = horseById(order[i]), passed = horseById(passedId);
            if (mover && passed && gapOk("event")) {
              st.flags.firstOvertake = true;
              st.order = order;
              const txt = derbyPickVoice_(voice, "overtake", [mover, passed], st, rand);
              if (txt) return { type: "overtake", text: txt, tier: "event", mood: "hot", expr: "excited", tag: "First overtake", featuredId: order[i] };
            }
            break;
          }
        }
      }
      st.order = order;
    }
    if (now >= (st.nextAmbientWall || 0) && gapOk("ambient") && !rouletteOn && !st.flags.winner) {
      // Occasional banter jab: the host pokes fun at one of the other bears. It has a long cooldown
      // (about one or two per race), only kicks in after the opening, and never during the sprint.
      const canJab = !!voice.jab && !st.flags.sprint && t >= dur * 0.2 && now >= (st.nextJabAt || 0);
      if (canJab && rand() < 0.3) {
        const jabTxt = derbyPickVoice_(voice, "jab", [], st, rand);
        if (jabTxt) {
          st.nextJabAt = now + 9000 + rand() * 4500;
          st.nextAmbientWall = now + 2400 + rand() * 700;
          return { type: "jab", text: jabTxt, tier: "ambient", mood: "", expr: "happy", tag: "Hot mic", featuredId: "" };
        }
      }
      const poolIds = active.slice(0, 5);
      const pickId = poolIds.length ? poolIds[Math.floor(rand() * poolIds.length)] : "";
      const h = horseById(pickId) || horseById(leadId);
      if (h) {
        const speciesPool = DERBY_COMMENTARY_SPECIES[h.species];
        const pool = rand() < 0.4 && speciesPool ? speciesPool : (voice.ambient && voice.ambient.length ? voice.ambient : DERBY_COMMENTARY_AMBIENT);
        const txt = derbyPickCommentary_(pool, st, h, rand);
        if (txt) {
          st.nextAmbientWall = now + 2400 + rand() * 700;
          return { type: "ambient", text: txt, tier: "ambient", mood: "", expr: "neutral", featuredId: h.id };
        }
      }
    }
    return null;
  }
  // Compact race status display in the empty band between the progress bar and the track:
  // current leader (with racer portrait), lead overtakes this race, and progress to the finish.
  // Center the HUD in the band between the progress bar and the top of the track so the space
  // above and below it is balanced instead of cramming it against the progress bar.
  function derbyLayoutRaceHud_() {
    const hud = $("derbyRaceHud"), prog = $("derbyProgress"), track = $("derbyTrack");
    if (!hud || hud.hidden) return;
    const t = track ? track.getBoundingClientRect() : null;
    if (!t || !t.height) return;
    const p = prog && !prog.hidden ? prog.getBoundingClientRect() : null;
    const hs = hud.offsetHeight || 46;
    const minTop = p && p.height ? p.bottom + 10 : 10;
    const maxBottom = t.top - 10;
    const avail = maxBottom - minTop;
    const top = avail > hs ? minTop + (avail - hs) / 2 : Math.max(minTop, maxBottom - hs);
    hud.style.top = Math.round(top) + "px";
  }
  function derbyResetRaceHud_() {
    const leadEl = $("derbyHudLeader");
    if (leadEl) { leadEl.dataset.id = ""; leadEl.style.removeProperty("--hc"); leadEl.style.removeProperty("--hink"); leadEl.classList.remove("pop"); }
    const pic = $("derbyHudLeaderPic"); if (pic) pic.innerHTML = "";
    const nm = $("derbyHudLeaderName"); if (nm) nm.textContent = "—";
    const ov = $("derbyHudOvertakes"); if (ov) { ov.dataset.n = "0"; ov.textContent = "0"; ov.classList.remove("pop"); }
    const pct = $("derbyHudPct"); if (pct) pct.textContent = "0%";
    const bar = $("derbyHudBar"); if (bar) bar.style.width = "0%";
    const picksRow = $("derbyHudPicks"); if (picksRow) { picksRow.innerHTML = ""; picksRow.dataset.key = ""; }
  }
  function derbyUpdateRaceHud_(t, state) {
    const hud = $("derbyRaceHud");
    if (!hud || hud.hidden) return;
    // Leader progress toward the line — matches the distance-to-go dial beside the track.
    const prog = derbyLeaderProgress_(derbyRace ? derbyRace.runners : null, t);
    const pctTxt = Math.round(prog * 100) + "%";
    const pctEl = $("derbyHudPct");
    if (pctEl && pctEl.textContent !== pctTxt) pctEl.textContent = pctTxt;
    const barEl = $("derbyHudBar");
    if (barEl) barEl.style.width = (prog * 100).toFixed(1) + "%";
    const leadId = state && state.active && state.active[0];
    const leadEl = $("derbyHudLeader");
    if (leadEl && leadId && leadEl.dataset.id !== leadId) {
      leadEl.dataset.id = leadId;
      const cast = derbyCast_();
      const h = derbyCastHorse_(leadId, cast);
      if (h) {
        const pic = $("derbyHudLeaderPic");
        if (pic) pic.innerHTML = derbyPortraitImg_(h, "derby-hud-pic-img") + derbyMiniSvg_(h, false);
        const nm = $("derbyHudLeaderName");
        if (nm) nm.innerHTML = '<span class="derby-hud-num">' + derbyHorseNum_(cast, h) + '</span>' + esc(h.name);
        leadEl.style.setProperty("--hc", h.color);
        leadEl.style.setProperty("--hink", derbyInkFor_(h.color));
        leadEl.classList.remove("pop");
        void leadEl.offsetWidth;
        leadEl.classList.add("pop");
      }
    }
    const st = derbyCommentaryState;
    const ov = (st && st.overtakes) || 0;
    const ovEl = $("derbyHudOvertakes");
    if (ovEl && ovEl.dataset.n !== String(ov)) {
      ovEl.dataset.n = String(ov);
      ovEl.textContent = String(ov);
      if (ov > 0) { ovEl.classList.remove("pop"); void ovEl.offsetWidth; ovEl.classList.add("pop"); }
    }
    // Your picks: gold numbered chips for the racers on the player's slip (up to four, then +n).
    const picksRow = $("derbyHudPicks");
    if (picksRow) {
      const ids = (derbyRace && Array.isArray(derbyRace.pickIds)) ? derbyRace.pickIds : [];
      const pkey = ids.join("|");
      if (picksRow.dataset.key !== pkey) {
        picksRow.dataset.key = pkey;
        if (!ids.length) {
          picksRow.innerHTML = '<span class="derby-hud-pick-none">—</span>';
        } else {
          const cast = derbyCast_();
          const shown = ids.slice(0, 4);
          picksRow.innerHTML = shown.map(id => {
            const h = derbyCastHorse_(id, cast);
            if (!h) return "";
            return '<span class="derby-hud-pick" title="' + esc(h.name) + '" style="--c:' + esc(h.color) + '">' + derbyHorseNum_(cast, h) + '</span>';
          }).join("") + (ids.length > 4 ? '<span class="derby-hud-pick-more">+' + (ids.length - 4) + '</span>' : "");
        }
      }
    }
    derbyUpdateLiveBets_(state);
  }
  // Live bet status shown in the bottom row in broadcast mode (where the top-right pill already
  // carries the distance): one compact chip per slip selection, green ✓ while that pair matches
  // the live standings (top two / bottom two) and muted ✗ when it is off those places right now.
  function derbySyncLiveBetsVis_() {
    const liveEl = $("derbyLiveBets");
    if (!liveEl) return;
    liveEl.hidden = !(derbyRacing && !derbyCountingDown && derbyCamMode === "broadcast" && derbyRace &&
      Array.isArray(derbyRace.bets) && derbyRace.bets.length > 0);
  }
  function derbyUpdateLiveBets_(state) {
    const box = $("derbyLiveBets");
    if (!box || box.hidden) return;
    const bets = derbyRace && Array.isArray(derbyRace.bets) ? derbyRace.bets : [];
    const active = state && Array.isArray(state.active) ? state.active : [];
    const n = active.length;
    const top2 = n >= 2 ? [active[0], active[1]] : [];
    const bottom2 = n >= 2 ? [active[n - 2], active[n - 1]] : [];
    const cast = derbyCast_();
    const horseOf = id => derbyCastHorse_(id, cast);
    const html = bets.map(b => {
      const isBottom = b.market === "bottom";
      let pair = [b.aId, b.bId].filter(Boolean);
      if (pair.length < 2) {
        const p = derbyPairByKey_(cast, b.key);
        if (p) pair = [p.a.id, p.b.id];
      }
      const target = isBottom ? bottom2 : top2;
      const live = pair.length === 2 && target.length === 2 && pair.every(id => target.indexOf(id) >= 0);
      const names = pair.map(id => { const h = horseOf(id); return h ? h.name : id; }).join(" & ");
      const nums = pair.map(id => { const h = horseOf(id); return h ? derbyHorseNum_(cast, h) : "?"; });
      const status = live ? "winning now" : "not in the " + (isBottom ? "bottom two" : "top two") + " right now";
      return '<span class="derby-livebet ' + (live ? "win" : "out") + '" title="' + esc((isBottom ? "Last 2: " : "Top 2: ") + names + " — " + status) + '">' +
        '<span class="derby-livebet-tag">' + (isBottom ? "🐢" : "⭐") + '</span>' +
        '<span class="derby-livebet-pair">' + esc(nums[0]) + '<i>·</i>' + esc(nums[1]) + '</span>' +
        '<span class="derby-livebet-state" aria-hidden="true">' + (live ? "✓" : "✗") + '</span>' +
      '</span>';
    }).join("");
    const out = html ? '<span class="derby-livebets-lab">Your bets</span>' + html : "";
    if (box.dataset.html !== out) {
      box.dataset.html = out;
      box.innerHTML = out;
    }
  }
  function derbyUpdateCommentary_(t) {
    const st = derbyCommentaryState, race = derbyRace;
    if (!st || !race || !derbyRacing || derbyResult) return;
    const voice = derbyActiveCommentator || DERBY_COMMENTATORS[0];
    const now = performance.now();
    const dur = DERBY_CONFIG.raceDurationMs || 25000;
    const cast = derbyCast_();
    const horseById = id => derbyCastHorse_(id, cast);
    const state = derbyProgressState_(race.runners, t);
    const next = derbyCommentaryNext_(st, {
      t: t, now: now, dur: dur, race: race, state: state, cast: cast, horseById: horseById,
      voice: voice, sprintAt: dur * ((DERBY_CONFIG.phases && DERBY_CONFIG.phases.sprintStart) || 0.85)
    });
    if (next) derbyCommentarySay_(next.text, next);
    derbyUpdateRaceHud_(t, state);
  }
  function derbyFlagSvg_() {
    return '<svg class="derby-flag-svg" viewBox="0 0 64 56" aria-hidden="true">' +
      '<defs>' +
        '<pattern id="derbyFlagCheck" width="12" height="12" patternUnits="userSpaceOnUse">' +
          '<rect width="12" height="12" fill="#f8fafc"/><rect width="6" height="6" fill="#111827"/><rect x="6" y="6" width="6" height="6" fill="#111827"/>' +
        '</pattern>' +
        '<clipPath id="derbyFlagClip"><path d="M15 9 C25 3 34 14 46 8 L46 34 C34 40 25 29 15 35 Z"/></clipPath>' +
      '</defs>' +
      '<rect x="11" y="5" width="3.5" height="47" rx="1.75" fill="#e5e7eb" stroke="#94a3b8" stroke-width="0.7"/>' +
      '<circle cx="12.75" cy="5" r="2.6" fill="#fde047"/>' +
      '<g class="derby-flag-cloth">' +
        '<g clip-path="url(#derbyFlagClip)"><rect x="15" y="6" width="32" height="32" fill="url(#derbyFlagCheck)"/></g>' +
        '<path d="M15 9 C25 3 34 14 46 8 L46 34 C34 40 25 29 15 35 Z" fill="none" stroke="#0f172a" stroke-width="1.2" opacity="0.65"/>' +
      '</g>' +
    '</svg>';
  }
  function derbyResultQuip_(res, kind) {
    const cast = derbyCast_();
    const firstH = res.first || cast[0] || null;
    const firstName = firstH ? firstH.name : "The winner";
    const pools = {
      win: [
        "The pack delivered!",
        "Called it!",
        "Paw-fect run!",
        firstName + " carried the slip home!",
        "That's how you pick a winner!",
        "Somebody frame this bet slip!"
      ],
      split: [
        "One leg landed — the rest got lost in the dust.",
        "A hit! Just not quite enough of one.",
        "So close — one leg short.",
        "Some of it came home; the rest went sightseeing.",
        "We'll take that nibble and run again.",
        firstName + " delivered, but the maths said no."
      ],
      push: [
        "Right back where we started.",
        "A push — nobody loses, nobody wins.",
        "The stake came home for dinner."
      ],
      lose: [
        "Ouch — the pack had your number.",
        firstName + " took that one personally.",
        "Character building, they say.",
        "The odds board owes you one.",
        "Your picks took the scenic route.",
        "Rough race — rematch time!",
        "No joy this time; the next gate is fresh."
      ]
    };
    const list = pools[kind] || pools.lose;
    let pick = list[0];
    for (let k = 0; k < 6; k++) {
      pick = list[Math.floor(Math.random() * list.length)];
      if (pick !== derbyLastQuip) break;
    }
    derbyLastQuip = pick;
    return pick;
  }

  // ======================= racer profile cards =======================
  const DERBY_SPECIES_TRAITS = {
    horse: "Fast, dramatic, hates losing.",
    dog: "Chases balls, never the plan.",
    rabbit: "Hops first, thinks later.",
    cat: "Easily distracted. Still quick.",
    snake: "No legs, no problem.",
    tortoise: "Slow and sponsored."
  };
  // Athlete-profile radar stats (0–100, character flavour only — race maths still uses weight/biome/form).
  const DERBY_STAT_ORDER = ["speed", "strength", "agility", "stamina", "luck"];
  const DERBY_STAT_LABELS = { speed: "Speed", strength: "Strength", agility: "Agility", stamina: "Stamina", luck: "Luck" };
  const DERBY_SPECIES_TAGS = {
    horse: ["🏁 Front-runner", "😤 Hates losing"],
    dog: ["🎾 Ball chaser", "💨 Zoomies"],
    rabbit: ["🦘 Super jumper", "⚡ Hops first"],
    cat: ["🐭 Easily distracted", "✨ Quick paws"],
    snake: ["🦵 Secret legs", "🌀 Smooth slider"],
    tortoise: ["🚀 Jet pack", "🛡️ Biome specialist"]
  };
  function derbyProfileStats_(h) {
    const src = (h && h.stats) || {};
    const out = {};
    DERBY_STAT_ORDER.forEach(k => {
      const v = Number(src[k]);
      out[k] = Math.max(0, Math.min(100, isFinite(v) ? Math.round(v) : 0));
    });
    return out;
  }
  function derbyStatEsc_(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  }
  function derbyStatChartSvg_(h) {
    const st = derbyProfileStats_(h);
    const n = DERBY_STAT_ORDER.length;
    const cx = 130, cy = 104, R = 64;
    const pt = (i, r) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    };
    let rings = "";
    [0.25, 0.5, 0.75, 1].forEach(f => {
      const pts = DERBY_STAT_ORDER.map((_, i) => pt(i, R * f).map(v => v.toFixed(1)).join(",")).join(" ");
      rings += '<polygon class="dstat-ring' + (f === 1 ? " outer" : "") + '" points="' + pts + '"/>';
    });
    let axes = "", dots = "", labels = "";
    const poly = [];
    DERBY_STAT_ORDER.forEach((k, i) => {
      const a = pt(i, R);
      axes += '<line class="dstat-axis" x1="' + cx + '" y1="' + cy + '" x2="' + a[0].toFixed(1) + '" y2="' + a[1].toFixed(1) + '"/>';
      const p = pt(i, R * (st[k] / 100));
      poly.push(p[0].toFixed(1) + "," + p[1].toFixed(1));
      dots += '<circle class="dstat-dot" cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="3.1"/>';
      const lp = pt(i, R + 21);
      const anchor = Math.abs(lp[0] - cx) < 5 ? "middle" : (lp[0] > cx ? "start" : "end");
      const ly = lp[1] + (lp[1] < cy - 10 ? -3 : 9);
      labels += '<text class="dstat-lab" x="' + lp[0].toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="' + anchor + '">' +
        '<tspan x="' + lp[0].toFixed(1) + '">' + DERBY_STAT_LABELS[k] + "</tspan>" +
        '<tspan class="dstat-val" x="' + lp[0].toFixed(1) + '" dy="12">' + st[k] + "</tspan></text>";
    });
    const aria = (h.name || "Racer") + " athlete ratings: " + DERBY_STAT_ORDER.map(k => DERBY_STAT_LABELS[k] + " " + st[k]).join(", ");
    return '<svg class="derby-stats-svg" viewBox="0 0 260 224" role="img" aria-label="' + derbyStatEsc_(aria) + '" style="--stat-col:' + derbyStatEsc_((h && h.color) || "#38bdf8") + '">' +
      '<g class="dstat-grid">' + rings + axes + "</g>" +
      '<polygon class="dstat-shape" points="' + poly.join(" ") + '"/>' +
      '<g class="dstat-dots">' + dots + "</g>" +
      '<g class="dstat-labels">' + labels + "</g>" +
    "</svg>";
  }
  function derbyProfileHtml_(h) {
    const cast = derbyCast_();
    const num = derbyHorseNum_(cast, h);
    const B = derbyBiome_(derbyBiome);
    const mod = derbyBiomeMod_(h, derbyBiome);
    let modTxt = "● No track modifier", modCls = "flat";
    if (mod > 1.0001) { modTxt = "▲ Track boost +" + Math.round((mod - 1) * 100) + "%"; modCls = ""; }
    else if (mod < 0.9999) { modTxt = "▼ Track penalty −" + Math.round((1 - mod) * 100) + "%"; modCls = "down"; }
    const trait = DERBY_SPECIES_TRAITS[h.species] || "";
    const tags = DERBY_SPECIES_TAGS[h.species] || [];
    const inSlip = derbyBets.some(b => b.aId === h.id || b.bId === h.id);
    const prof = derbyBiomeEventProfile_(derbyBiome);
    const cleanPct = Math.round(prof.cleanChance * 100);
    return '<div class="derby-profile-head">' +
        '<span class="derby-profile-pic" style="--c:' + esc(h.color) + ';--ink:' + esc(derbyInkFor_(h.color)) + '">' +
          derbyPortraitImg_(h, "derby-profile-img") + derbyMiniSvg_(h, false) + '<span class="derby-profile-num">' + num + '</span>' +
        '</span>' +
        '<span class="derby-profile-info">' +
          '<span class="derby-profile-name" id="derbyProfileName">' + esc(h.name) + '</span>' +
          '<div class="derby-profile-sub">' + esc((h.icon || "") + " " + h.speciesName + " · Lane " + num) + '</div>' +
          '<span class="derby-profile-mod ' + modCls + '">' + esc(modTxt) + '</span>' +
        '</span>' +
      '</div>' +
      '<div class="derby-stats-card">' +
        '<div class="derby-stats-head"><span class="derby-profile-label">Athlete profile</span><span class="derby-stats-scale">0–100 ratings</span></div>' +
        derbyStatChartSvg_(h) +
        (tags.length ? '<div class="derby-stats-tags">' + tags.map(t => '<span class="derby-stat-tag">' + esc(t) + "</span>").join("") + "</div>" : "") +
      '</div>' +
      '<div class="derby-profile-trait"><span class="derby-profile-label">Personality</span>' + esc(trait || "Ready for anything.") + '</div>' +
      '<div class="derby-profile-track"><span class="derby-profile-label">' + esc(B.icon + " " + B.name + " track") + '</span>' +
        esc(B.note || "") + (B.hazard ? " · Hazard: " + esc(B.hazard) : "") + " · " + cleanPct + "% clean races." +
      '</div>' +
      (inSlip ? '<span class="derby-profile-in">✓ In your bet slip</span>' : "");
  }
  function derbyOpenProfile_(id) {
    const h = derbyCastHorse_(id);
    const body = $("derbyProfileBody"), modal = $("derbyProfile");
    if (!h || !body || !modal) return;
    body.innerHTML = derbyProfileHtml_(h);
    modal.hidden = false;
    if (typeof document !== "undefined" && document.documentElement) document.documentElement.classList.add("derby-profile-open");
    const closeBtn = $("derbyProfileClose");
    if (closeBtn) { try { closeBtn.focus({ preventScroll: true }); } catch (e) {} }
  }
  function derbyCloseProfile_() {
    const modal = $("derbyProfile");
    if (modal) modal.hidden = true;
    if (typeof document !== "undefined" && document.documentElement) document.documentElement.classList.remove("derby-profile-open");
  }

  // ======================= race =======================
  function derbyStartRace_() {
    if (derbyRacing || derbyResult || !derbyState) return;
    derbyCloseProfile_();
    // The biome picks its house commentator (e.g. Polar Bear on snow); the rotation index is
    // only a fallback if a new biome has no assigned bear yet.
    derbyCommentatorIdx = (derbyCommentatorIdx + 1) % DERBY_COMMENTATORS.length;
    derbyPrepCommentator_(derbyCommentatorForBiome_(derbyBiome, derbyCommentatorIdx));
    const cfg = DERBY_CONFIG;
    const roomOn = derbyRoomOn_();
    if (!roomOn) {
      const added = derbyApplyGrant_(derbyState, Date.now());
      if (added > 0) derbySave_();
    }
    const cast = derbyCast_();
    const copyBets = bets => bets.map(b => ({
      id: b.id, market: b.market, key: b.key, aId: b.aId, bId: b.bId,
      stake: Number(b.stake) || 0, oddsRaw: Number(b.oddsRaw) || 0
    }));
    let raceBets = [];
    let totalStake = 0;
    let roomSnap = null;
    if (roomOn) {
      // Room race: pool every non-skipped player's slip, hold each stake from their own stack
      // and snapshot all slips for settlement. Solo coins / weekly net are left untouched.
      derbyRoomStore_();
      const waiting = derbyRoom.players.filter(p => !p.skipped && !p.bets.length).map(p => p.name);
      if (waiting.length) {
        derbyNotice = "Waiting for " + waiting.join(", ") + " to bet or skip before the race can start.";
        derbyUpdateUI_();
        return;
      }
      const hold = derbyRoomHoldStakes_(derbyRoom.players);
      const snap = hold.snap;
      if (hold.bad) {
        derbyNotice = hold.bad.name + "'s stake is more than their chips — lower a stake or remove a bet.";
        derbyUpdateUI_();
        return;
      }
      if (!snap.length) {
        derbyNotice = "Add at least one bet to the slip first.";
        derbyUpdateUI_();
        return;
      }
      // Hold each player's stake; snapshot.coins is the remaining stack that settlement builds on.
      snap.forEach(s => { derbyRoom.players[s.idx].coins = s.coins; });
      derbyRoom.pending = snap.map(s => ({ pid: s.pid, stake: s.stake }));
      const activeSnap = snap.find(s => s.idx === derbyRoom.currentIdx) || null;
      raceBets = activeSnap ? activeSnap.bets : [];
      totalStake = activeSnap ? activeSnap.stake : 0;
      roomSnap = { players: snap, activeIdx: derbyRoom.currentIdx, round: Number(derbyRoom.round) || 0 };
      derbyRoomSave_();
      derbyRoomBind_(); // active player's post-hold stack + slip snapshot
    } else {
      if (!derbyBets.length) {
        derbyNotice = "Add at least one bet to the slip first.";
        derbyUpdateUI_();
        return;
      }
      totalStake = derbyTotalStake_();
      if (!(totalStake > 0) || totalStake > derbyState.coins) {
        derbyNotice = totalStake > derbyState.coins
          ? "Total stake is more than your Paw Coins — lower a stake or remove a bet."
          : "Add at least one bet to the slip first.";
        derbyUpdateUI_();
        return;
      }
      // Snapshot the slip: these exact bets are locked for the race and settled at the finish.
      raceBets = copyBets(derbyBets);
    }

    derbyHideWin_();
    derbyResult = null;
    derbyNotice = "";
    // Keep the bottom sheet's open/closed state exactly as the player left it across the race.
    derbyStopBetHold_();
    // Capture the full view height before the live card collapses it (only needed when scrolled).
    const viewEl = $("view-derby");
    derbyLiveHoldH = viewEl && window.pageYOffset > 0 ? viewEl.offsetHeight : 0;
    derbyStopCountdown_();
    derbyResultStage = false;
    derbyRacing = true;
    derbyCamReset_();
    derbyApplyStageMode_();
    const duration = cfg.raceDurationMs;
    if (!derbyForm || derbyForm.length !== cast.length) derbyForm = derbyRollForm_(cast);
    const raceForm = derbyForm.slice();
    const raceBiome = derbyBiome;
    // Hold the full slip stake when the race starts; settlement returns payouts from here.
    // (Room stakes were already held from each player's stack above.)
    if (!roomOn) {
      derbyState.coins = Math.max(0, derbyState.coins - totalStake);
      derbyState.pendingStake = totalStake;
      derbySave_();
    }
    const scenario = derbyScenario_(cast, Math.random, null, raceForm, raceBiome);
    const fullOrder = derbyFinishOrder_(cast, Math.random, scenario.weights);
    const dnfSet = new Set(scenario.dnf || []);
    const finishers = fullOrder.filter(h => !dnfSet.has(cast.indexOf(h)));
    const track = $("derbyTrack");
    let G = derbyGeometry_();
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
    const horseIdx = derbySpeciesIdx_(cast, "horse");
    const dogIdx = derbySpeciesIdx_(cast, "dog");
    const catIdx = derbySpeciesIdx_(cast, "cat");
    const rabbitIdx = derbySpeciesIdx_(cast, "rabbit");
    const explodedHorse = scenario.type === "explosion" ? cast[scenario.explodedNum - 1] : null;
    const buckHorse = scenario.buck && horseIdx >= 0 ? cast[horseIdx] : null;
    const rabbitHorse = rabbitIdx >= 0 && (scenario.superJump || scenario.rabbitStop) ? cast[rabbitIdx] : null;
    const mouseCat = scenario.mouse && catIdx >= 0 ? cast[catIdx] : null;
    const fetchDog = scenario.fetch && dogIdx >= 0 ? cast[dogIdx] : null;
    const dnfIdx = Array.isArray(scenario.dnf) ? scenario.dnf : [];
    const dnfHorses = dnfIdx.map(i => cast[i]).filter(Boolean);
    const quakeVictims = scenario.quake ? dnfHorses : [];
    const floodVictims = scenario.flood ? dnfHorses : [];
    const stormVictims = scenario.storm ? dnfHorses : [];
    const tornadoVictims = scenario.tornado ? dnfHorses : [];
    const tornadoLead = tornadoVictims[0] || null;
    const beeTarget = scenario.bees && scenario.beeNum ? cast[scenario.beeNum - 1] : null;
    const rockfallVictims = scenario.rockfall ? dnfHorses : [];
    const iceVictims = scenario.ice ? dnfHorses : [];
    const cactusVictim = scenario.cactus && scenario.targetNum ? cast[scenario.targetNum - 1] : null;
    const mudVictim = scenario.mud && scenario.targetNum ? cast[scenario.targetNum - 1] : null;
    const coneVictim = scenario.cone && scenario.targetNum ? cast[scenario.targetNum - 1] : null;
    // Short on-track callout so an accident is never missed during the hazard window.
    let eventText = "";
    if (scenario.type === "jet") {
      const h = cast[derbySpeciesIdx_(cast, "tortoise")];
      if (h) eventText = "🚀 " + h.name + " hit the jet pack!";
    } else if (scenario.type === "legs") {
      const h = cast[derbySpeciesIdx_(cast, "snake")];
      if (h) eventText = "🦵 " + h.name + " sprouted legs!";
    } else if (scenario.type === "chase") {
      const r = cast[derbySpeciesIdx_(cast, "rabbit")];
      const d = cast[derbySpeciesIdx_(cast, "dog")];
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
      eventText = "💢 " + cast[dogIdx].name + " & " + cast[catIdx].name + " stopped to fight!";
    } else if (scenario.quake) {
      eventText = quakeVictims.length
        ? "🏚️ Earthquake! " + quakeVictims.map(h => h.name).join(" & ") + " fell into the cracks!"
        : "🏚️ Earthquake! The track splits open!";
    } else if (scenario.hurricane) {
      eventText = "🌀 Hurricane headwinds hit the pack!";
    } else if (scenario.tornado && tornadoLead) {
      eventText = "🌪️ Tornado snatches " + tornadoLead.name + "!" + (tornadoVictims[1] ? " " + tornadoVictims[1].name + " too!" : "");
    } else if (scenario.flood) {
      eventText = floodVictims.length
        ? "🌊 Flash flood sweeps " + floodVictims.map(h => h.name).join(" & ") + " away!"
        : "🌊 Flash flood sweeps across the track!";
    } else if (scenario.storm) {
      eventText = stormVictims.length
        ? "⚡ Lightning strikes " + stormVictims.map(h => h.name).join(" & ") + "!"
        : "⚡ Thunderstorm rolls over the track!";
    } else if (scenario.bees && beeTarget) {
      eventText = "🐝 " + beeTarget.name + " got stung and bolts ahead!";
    } else if (scenario.cactus && cactusVictim) {
      eventText = "🌵 Cactus! " + cactusVictim.name + " backed into a cactus!";
    } else if (scenario.rockfall) {
      eventText = rockfallVictims.length
        ? "🪨 Rockfall! " + rockfallVictims.map(h => h.name).join(" & ") + " flattened!"
        : "🪨 Rockfall! Boulders tumble down the track!";
    } else if (scenario.ice) {
      eventText = iceVictims.length
        ? "🧊 Ice patch! " + iceVictims.map(h => h.name).join(" & ") + " slid out!"
        : "🧊 Ice patch! Watch your footing!";
    } else if (scenario.mud && mudVictim) {
      eventText = "🕳️ Mud pit! " + mudVictim.name + " got bogged down!";
    } else if (scenario.cone && coneVictim) {
      eventText = "🚧 Cone trip! " + coneVictim.name + " tripped over a cone!";
    }
    const pickIds = [];
    raceBets.forEach(b => {
      if (pickIds.indexOf(b.aId) < 0) pickIds.push(b.aId);
      if (pickIds.indexOf(b.bId) < 0) pickIds.push(b.bId);
    });
    const runners = cast.map(h => {
      const el = track ? track.querySelector('.derby-runner[data-runner="' + h.id + '"]') : null;
      const art = el ? el.querySelector(".derby-animal") : null;
      const idx = cast.indexOf(h);
      const isExp = h === explodedHorse;
      const isBuck = h === buckHorse;
      const isFight = !!scenario.fight && (h.species === "dog" || h.species === "cat");
      const isRabbitStop = h === rabbitHorse && !!scenario.rabbitStop;
      const isMouse = h === mouseCat;
      const isFetch = h === fetchDog;
      const isQuakeFall = !!scenario.quake && dnfIdx.indexOf(idx) >= 0;
      const isFloodSwept = !!scenario.flood && dnfIdx.indexOf(idx) >= 0;
      const isStruck = !!scenario.storm && dnfIdx.indexOf(idx) >= 0;
      const isTornado = !!scenario.tornado && dnfIdx.indexOf(idx) >= 0;
      const isTornadoSecond = isTornado && dnfIdx.indexOf(idx) === 1;
      const isRockfall = !!scenario.rockfall && dnfIdx.indexOf(idx) >= 0;
      const isIce = !!scenario.ice && dnfIdx.indexOf(idx) >= 0;
      const isCactus = !!cactusVictim && h === cactusVictim;
      const isMud = !!mudVictim && h === mudVictim;
      const isCone = !!coneVictim && h === coneVictim;
      const isBee = !!beeTarget && h === beeTarget;
      const isDNF = isExp || isBuck || isFight || isRabbitStop || isMouse || isFetch ||
        isQuakeFall || isFloodSwept || isStruck || isTornado || isRockfall || isIce || isCactus || isMud;
      const isTortoise = h.species === "tortoise";
      const isSnake = h.species === "snake";
      const isDog = h.species === "dog";
      const isRabbit = h.species === "rabbit";
      const jet = scenario.jet && isTortoise && !isDNF;
      const legs = scenario.legs && isSnake && !isDNF;
      const chaseDog = scenario.chase && isDog && !isDNF;
      const chaseRabbit = scenario.chase && isRabbit && !isDNF;
      const superJump = scenario.superJump && isRabbit && !isDNF;
      const bees = isBee && !isDNF;
      const involved = isExp || isBuck || isFight || isRabbitStop || isMouse || isFetch ||
        isQuakeFall || isFloodSwept || isStruck || isTornado || isRockfall || isIce || isCactus || isMud || isCone || bees ||
        superJump || jet || legs || chaseDog || chaseRabbit;
      if (el) el.classList.remove("jet-on", "legs-on", "chase-on", "fighting", "buck-on", "telegraph", "airborne", "picked", "winner", "superjump-on", "freeze-on", "mouse-on", "fetch-on", "fallen", "swept", "struck", "tornado-on", "bees-on", "trip-on", "cactus-on", "mud-on", "rock-on", "ice-on");
      if (el && pickIds.indexOf(h.id) >= 0) el.classList.add("picked");
      if (art) art.style.transform = "";
      const isLateDnf = isQuakeFall || isFloodSwept || isStruck || isTornado || isRockfall || isIce || isCactus || isMud;
      // Clean finishers (and the non-warped chase pair) get a random pacing profile so the pack
      // can close gaps and change order mid-race; warped runners keep their lag-then-surge curve.
      const paced = !isDNF && !(superJump || jet || legs || bees);
      const pace = paced ? derbyRollPace_() : null;
      return {
        horse: h, laneIdx: idx, laneShift: DERBY_LANE_SHIFT[idx] || 0, el: el, art: art,
        finish: isDNF ? 0 : finishTimes[h.id],
        exploded: isExp,
        involved: involved,
        eventAt: 0, // filled in once the event-line trigger time is known (below)
        time: (isExp || isLateDnf) ? duration * (0.85 + Math.random() * 0.15)
          : isRabbitStop ? duration * 0.97
          : isMouse ? duration * 1.06
          : isFetch ? duration * 1.01
          : (isBuck || isFight ? duration : 0),
        fight: isFight,
        buck: isBuck,
        rabbitStop: isRabbitStop,
        mouse: isMouse,
        fetch: isFetch,
        quakeFall: isQuakeFall,
        floodSwept: isFloodSwept,
        struck: isStruck,
        tornado: isTornado,
        tornadoSecond: isTornadoSecond,
        rockfall: isRockfall,
        ice: isIce,
        cactus: isCactus,
        mud: isMud,
        cone: isCone,
        tripAt: 0, tripMs: 0,
        bees: bees,
        superJump: superJump,
        flyVx: -30 - Math.random() * 40,
        flyVy: -(170 + Math.random() * 60),
        flySpin: (Math.random() < 0.5 ? -1 : 1) * (420 + Math.random() * 280),
        warp: superJump ? 2.0 : (jet ? 2.2 : (legs ? 1.8 : (bees ? 2.0 : 0))),
        paceA1: pace ? pace.a1 : 0, paceA2: pace ? pace.a2 : 0,
        jet: jet, legs: legs, chase: chaseDog || chaseRabbit, chaseDog: chaseDog, chaseRabbit: chaseRabbit,
        phase: Math.random() * Math.PI * 2,
        freq: 3.2 + Math.random() * 2.6,
        boostX: 20 + Math.random() * 80,
        boostY: 40 + Math.random() * 70,
        spin: (Math.random() < 0.5 ? -1 : 1) * (420 + Math.random() * 320),
        bx: null, lastX: null
      };
    });
    // Event-line pause: race time crawls while the card roulette plays once the last runner
    // has crossed the trigger line. Accidents are scheduled after the roulette releases the
    // race (and after their telegraph), so the reveal always comes first.
    const rvCfg = cfg.reveal || {};
    const rvLine = rvCfg.line > 0 ? rvCfg.line : 0;
    const triggerAt = rvLine ? derbyTriggerAt_(runners, rvLine) : 0;
    const rvSpin = rvCfg.spinMs > 0 ? rvCfg.spinMs : 0;
    const rvHold = rvCfg.holdMs > 0 ? rvCfg.holdMs : 0;
    const rvSlow = rvCfg.slowRate > 0 && rvCfg.slowRate < 1 ? rvCfg.slowRate : 0.12;
    const rvSteps = Math.max(1, Math.floor(rvCfg.steps) || 12);
    const revealWall = rvSpin + rvHold;
    const releaseAt = triggerAt + revealWall * rvSlow;
    const ph = cfg.phases;
    const lead = ph.telegraphMs || 600;
    const minAt = Math.max(duration * ph.quietUntil + lead, rvLine ? releaseAt + lead + 180 : 0);
    const maxAt = Math.max(minAt, duration * ph.hazardUntil - 600);
    // The rabbit's sudden stop is a late-race heartbreak: it happens after the hazard window,
    // just short of the line, so the rest of the pack visibly sweeps past it.
    let accidentAt = scenario.type === "clean" ? 0 : minAt + Math.random() * (maxAt - minAt);
    if (scenario.rabbitStop) accidentAt = duration * (0.86 + Math.random() * 0.05);
    const coneCfg = DERBY_EVENTS.coneTrip || {};
    const coneStopMin = Number(coneCfg.stopMinMs) > 0 ? Number(coneCfg.stopMinMs) : 600;
    const coneStopMax = Math.max(coneStopMin, Number(coneCfg.stopMaxMs) > 0 ? Number(coneCfg.stopMaxMs) : 850);
    runners.forEach(r => {
      r.eventAt = r.involved ? accidentAt : 0;
      if (r.cone) {
        r.tripAt = accidentAt;
        r.tripMs = coneStopMin + Math.random() * (coneStopMax - coneStopMin);
      }
    });
    const coneRunner = runners.find(r => r.cone) || null;
    const tripConeEl = $("derbyTripCone");
    if (tripConeEl) { tripConeEl.style.visibility = "hidden"; tripConeEl.classList.remove("hit"); }
    // Disaster slow-motion window: the world crawls while the quake shakes / twister passes /
    // water sweeps in / lightning flashes / bees swarm, then resumes.
    const D = DERBY_EVENTS.disasters || {};
    const fxDef = scenario.type && D[scenario.type] ? D[scenario.type] : null;
    const hasFx = !!(fxDef && fxDef.raceMs > 0 && fxDef.rate > 0 && fxDef.rate < 1);
    const fxStart = hasFx ? accidentAt : null;
    const fxEnd = hasFx ? accidentAt + fxDef.raceMs : null;
    const fxRate = hasFx ? fxDef.rate : 1;
    const fxType = hasFx ? scenario.type : "";
    // Ground decals (world-anchored): quake cracks at each fallen runner and ice patches at each
    // slid runner's spot.
    const cracksBox = $("derbyCracks");
    if (cracksBox) {
      cracksBox.innerHTML = "";
      if (typeof document !== "undefined") {
        const addDecal = (cls, h) => {
          const r = runners[cast.indexOf(h)];
          if (!r || !(r.time > 0)) return;
          const fu = Math.max(0, Math.min(1, accidentAt / r.time));
          const sp = document.createElement("span");
          sp.className = cls;
          sp.dataset.fu = fu.toFixed(4);
          sp.dataset.y = String(derbyLaneTop_(r.laneIdx) + DERBY_LANE_H - 8);
          cracksBox.appendChild(sp);
        };
        quakeVictims.forEach(h => { if (runners[cast.indexOf(h)] && runners[cast.indexOf(h)].quakeFall) addDecal("derby-crack", h); });
        iceVictims.forEach(h => { if (runners[cast.indexOf(h)] && runners[cast.indexOf(h)].ice) addDecal("derby-ice", h); });
      }
    }
    const outcome = derbyRevealOutcome_(cast, scenario);
    const deck = derbyRevealDeck_(raceBiome);
    const reveal = rvLine ? {
      line: rvLine, at: triggerAt, slowRate: rvSlow, spinMs: rvSpin, holdMs: rvHold, steps: rvSteps,
      outcome: outcome,
      seq: derbyRevealSequence_(outcome.type, rvSteps, Math.floor(Math.random() * deck.length), deck),
      landed: false
    } : null;
    derbyRace = {
      runners: runners, maxFinish: plan.maxFinish, cutT: cutT, endT: endT, scenario: scenario,
      explodedHorse: explodedHorse, fightMeetX: null, fightCamP0: 0, rider: null, photoFinish: photoFinish,
      slowStart: plan.slowStart, slowEnd: plan.slowEnd, slowRate: plan.slowRate,
      fxType: fxType, fxStart: fxStart, fxEnd: fxEnd, fxRate: fxRate, quake: !!scenario.quake,
      winnerId: finishers[0].id, winnerFinish: finishTimes[finishers[0].id], coneRunner: coneRunner,
      eventText: eventText, eventAt: accidentAt,
      commentaryEvent: (accidentAt > 0 && eventText) ? { at: accidentAt, text: derbyScenarioCommentary_(cast, scenario), expr: derbyScenarioExpr_(scenario) } : null,
      reveal: reveal,
      bets: raceBets, totalStake: totalStake,
      room: roomSnap,
      pickIds: pickIds
    };
    if (track) {
      track.querySelectorAll(".derby-runner").forEach(el => {
        el.style.opacity = "";
        el.style.visibility = "";
      });
      track.classList.remove("racing", "sprint", "slowmo", "reveal", "disaster", "disaster-quake", "disaster-hurricane", "disaster-tornado", "disaster-flood", "disaster-storm", "disaster-bees", "disaster-cactus", "disaster-rockfall", "disaster-ice", "disaster-mud");
      void track.offsetWidth;
    }
    derbyHideReveal_();
    const evStart = $("derbyEvent");
    if (evStart) evStart.hidden = true;
    derbyClearTrackConfetti_();
    const fastMotion = typeof reducedMotion === "function" && reducedMotion();
    derbyCountingDown = !fastMotion;
    derbyRenderOrder_();
    derbyRenderFrame_(0, G);
    derbyRenderProgress_(0);
    derbyUpdateUI_();
    derbyCommentaryState = null;
    derbyStopCommentary_();

    const finish = () => {
      derbyStopAfter_();
      derbyStopRaceLoop_();
      derbyResetForfeit_();
      derbyHideReveal_();
      derbyStopCountdown_();
      derbyRacing = false;
      const view = $("view-derby");
      const visible = !view || !view.hidden;
      const fast = typeof reducedMotion === "function" && reducedMotion();
      // Animated path: hold the fullscreen arena behind the result popup, then return to the page
      // when the popup closes. Reduced motion / off-screen finishes exit the arena right away.
      derbyResultStage = !fast && visible;
      // Keep the commentator on air behind the result popup so the winner call doesn't cut out
      // abruptly; it stops when the arena closes (popup dismissed / leaving the page).
      if (!derbyResultStage) derbyStopCommentary_();
      if (!derbyResultStage) {
        derbyCamReset_();
        derbyApplyStageMode_(); // leave the fullscreen arena; the result returns to the page layout
        G = derbyGeometry_(); // logical geometry for the normal (unzoomed) stage
      }
      const roomRace = !!(derbyRace && derbyRace.room);
      const res = roomRace
        ? derbyRoomFinishRace_(derbyRace, finishers.map(h => h.id), cfg, raceForm, cast, raceBiome)
        : derbySettleSlip_(derbyState, derbyRace.bets, finishers.map(h => h.id), cfg, raceForm, cast, raceBiome);
      if (!roomRace) {
        derbyState.pendingStake = 0;
        const wk = derbyWeekKey_(Date.now());
        if (derbyState.weekKey !== wk) { derbyState.weekKey = wk; derbyState.weekNet = 0; }
        derbyState.weekNet = (derbyState.weekNet || 0) + res.net;
        // First completed race is the cue to fold the how-it-works panel to its compact bar.
        if (derbyState.races === 1) derbyState.howOpen = false;
        derbySave_();
      }
      const netWin = !!res.won && (Number(res.net) || 0) > 0;
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        try { navigator.vibrate(netWin ? [40, 30, 80] : res.totalPayout > 0 ? [25] : [55]); } catch (e) {}
      }
      const first = finishers[0], second = finishers[1];
      const lastFin = finishers[finishers.length - 1];
      const secondLastFin = finishers.length > 1 ? finishers[finishers.length - 2] : first;
      const firstNum = derbyHorseNum_(cast, first);
      const secondNum = derbyHorseNum_(cast, second);
      const lastNum = derbyHorseNum_(cast, lastFin);
      const secondLastNum = derbyHorseNum_(cast, secondLastFin);
      const pairLabel = first.name + " " + (first.icon || "") + " & " + second.name + " " + (second.icon || "");
      const bottomLabel = secondLastFin.name + " " + (secondLastFin.icon || "") + " & " + lastFin.name + " " + (lastFin.icon || "");
      const dnfList = [];
      if (explodedHorse) dnfList.push({ num: derbyHorseNum_(cast, explodedHorse), reason: "explosion" });
      if (buckHorse) dnfList.push({ num: derbyHorseNum_(cast, buckHorse), reason: "buck" });
      if (scenario.fight) {
        [dogIdx, catIdx].forEach(i => { if (i >= 0) dnfList.push({ num: i + 1, reason: "fight" }); });
      }
      if (rabbitHorse && scenario.rabbitStop) dnfList.push({ num: derbyHorseNum_(cast, rabbitHorse), reason: "rabbitStop" });
      if (mouseCat) dnfList.push({ num: derbyHorseNum_(cast, mouseCat), reason: "mouse" });
      if (fetchDog) dnfList.push({ num: derbyHorseNum_(cast, fetchDog), reason: "fetch" });
      const lateReason = scenario.quake ? "quake" : scenario.flood ? "flood" : scenario.storm ? "storm"
        : scenario.tornado ? "tornado" : scenario.rockfall ? "rockfall" : scenario.ice ? "ice"
        : scenario.cactus ? "cactus" : scenario.mud ? "mud" : "";
      if (lateReason) {
        dnfHorses.forEach(h => {
          if (h && !dnfList.some(d => d.num === derbyHorseNum_(cast, h))) {
            dnfList.push({ num: derbyHorseNum_(cast, h), reason: lateReason });
          }
        });
      }
      dnfList.sort((a, b) => a.num - b.num);
      const nameIcons = arr => arr.map(h => h.name + " " + (h.icon || "")).join(" & ");
      let prefix = "";
      if (explodedHorse) {
        prefix = "💥 " + explodedHorse.name + " " + (explodedHorse.icon || "") + " was thrown out! ";
      } else if (buckHorse) {
        prefix = "🤠 " + buckHorse.name + " " + (buckHorse.icon || "") + " threw its rider! ";
      } else if (scenario.fight && dogIdx >= 0 && catIdx >= 0) {
        const dh = cast[dogIdx], ch = cast[catIdx];
        prefix = "💢 " + dh.name + " " + (dh.icon || "") + " & " + ch.name + " " + (ch.icon || "") + " stopped to fight! ";
      } else if (scenario.rabbitStop && rabbitHorse) {
        prefix = "🛑 " + rabbitHorse.name + " " + (rabbitHorse.icon || "") + " stopped dead near the line! ";
      } else if (scenario.mouse && mouseCat) {
        prefix = "🐭 " + mouseCat.name + " " + (mouseCat.icon || "") + " chased a mouse! ";
      } else if (scenario.fetch && fetchDog) {
        prefix = "🎾 " + fetchDog.name + " " + (fetchDog.icon || "") + " chased the ball! ";
      } else if (scenario.quake) {
        prefix = quakeVictims.length
          ? "🏚️ Earthquake! " + nameIcons(quakeVictims) + " fell into the cracks! "
          : "🏚️ Earthquake! Everyone kept their feet! ";
      } else if (scenario.hurricane) {
        prefix = "🌀 Hurricane headwinds staggered the pack! ";
      } else if (scenario.tornado) {
        prefix = tornadoVictims.length
          ? "🌪️ Tornado snatched " + nameIcons(tornadoVictims) + "! "
          : "🌪️ Tornado touched down! ";
      } else if (scenario.flood) {
        prefix = floodVictims.length
          ? "🌊 Flash flood swept " + nameIcons(floodVictims) + " away! "
          : "🌊 Flash flood swept across the track! ";
      } else if (scenario.storm) {
        prefix = stormVictims.length
          ? "⚡ Lightning struck " + nameIcons(stormVictims) + "! "
          : "⚡ Thunderstorm rumbled over the track! ";
      } else if (scenario.bees && beeTarget) {
        prefix = "🐝 Bee swarm! " + beeTarget.name + " " + (beeTarget.icon || "") + " got stung and bolted ahead! ";
      } else if (scenario.cactus) {
        prefix = cactusVictim
          ? "🌵 Cactus! " + cactusVictim.name + " " + (cactusVictim.icon || "") + " backed into a cactus! "
          : "🌵 Cactus! Someone backed into a cactus! ";
      } else if (scenario.rockfall) {
        prefix = rockfallVictims.length
          ? "🪨 Rockfall! " + nameIcons(rockfallVictims) + " flattened by boulders! "
          : "🪨 Rockfall! Boulders tumbled down the track! ";
      } else if (scenario.ice) {
        prefix = iceVictims.length
          ? "🧊 Ice slide! " + nameIcons(iceVictims) + " slid out of control! "
          : "🧊 Ice patch! Everyone kept their footing! ";
      } else if (scenario.mud) {
        prefix = mudVictim
          ? "🕳️ Mud pit! " + mudVictim.name + " " + (mudVictim.icon || "") + " got bogged down! "
          : "🕳️ Mud pit! Someone sank into the bog! ";
      } else if (scenario.cone) {
        prefix = coneVictim
          ? "🚧 Cone trip! " + coneVictim.name + " " + (coneVictim.icon || "") + " tripped over a cone! "
          : "🚧 Cone trip! Someone tripped over a cone! ";
      }
      const nBets = res.bets.length;
      const allPush = res.wonCount === 0 && res.pushCount > 0 && res.totalPayout === res.totalStake;
      let outcomeTxt;
      if (res.wonCount > 0) {
        outcomeTxt = "🏆 " + res.wonCount + " of " + nBets + " bet" + (nBets === 1 ? "" : "s") + " won — returned " + res.totalPayout + " 🐾 · profit +" + res.net + " 🐾";
      } else if (allPush) {
        outcomeTxt = "↩ Push" + (nBets === 1 ? "" : " ×" + res.pushCount) + " — stake " + res.totalStake + " 🐾 returned.";
      } else if (res.totalPayout > 0) {
        outcomeTxt = "↩ " + res.pushCount + " push · " + (nBets - res.pushCount) + " lost — returned " + res.totalPayout + " 🐾 · lost " + Math.abs(res.net) + " 🐾.";
      } else {
        outcomeTxt = "🏁 No winning bet — lost " + res.totalStake + " 🐾.";
      }
      const actualTxt = "⭐ Top 2: " + firstNum + " → " + secondNum + " (" + pairLabel + ") · 🐢 Last 2: " + secondLastNum + " → " + lastNum + " (" + bottomLabel + "). ";
      const resultMsg = prefix + "🏁 " + actualTxt + outcomeTxt;
      const allBottom = raceBets.length > 0 && raceBets.every(b => b.market === "bottom");
      derbyResult = {
        market: allBottom ? "bottom" : "pair",
        bets: res.bets, wonCount: res.wonCount, pushCount: res.pushCount,
        matched: res.wonCount > 0 || res.pushCount > 0, push: allPush,
        won: res.won,
        top2: res.top2,
        order: finishers.map(h => derbyHorseNum_(cast, h)),
        orderTimes: finishers.map(h => finishTimes[h.id]),
        dnf: dnfList,
        photo: photoFinish,
        first: first, second: second, last: lastFin, lastNum: lastNum,
        secondLast: secondLastFin, secondLastNum: secondLastNum,
        stake: res.totalStake, payout: res.totalPayout, net: res.net,
        totalStake: res.totalStake, totalPayout: res.totalPayout,
        room: res.room || null,
        celebrated: false,
        message: resultMsg
      };
      derbyRenderOrder_();
      if (res.won) derbyPopWallet_();
      if (visible && !fast && res.won && (Number(res.net) || 0) > 0) derbyTrackConfetti_(); else derbyClearTrackConfetti_();
      derbyRenderFrame_(fast ? endT : cutT, G);
      if (track && fast) track.classList.remove("racing", "slowmo");
      derbyUpdateUI_();
      // One unified result popup for every race — win, push or no winning bet.
      if (visible) derbyScheduleWin_(derbyResult, fast ? 0 : 650);
      // Keep the arena on screen behind the popup while the remaining runners finish.
      if (visible && !fast) derbyPlayOutAfter_(cutT, G);
      else if (track) track.classList.remove("racing");
    };

    if (fastMotion) { finish(); return; }
    // Event roulette slow-mo at the trigger line, the disaster's slow-motion window after the
    // accident fires, and photo-finish slow motion near the line. All three are race-time windows
    // played at a slower rate; everything between them runs at normal speed.
    const rvWall = reveal ? reveal.spinMs + reveal.holdMs : 0;
    const rvAt = reveal ? reveal.at : 0;
    const rvRate = reveal ? reveal.slowRate : 1;
    const rvRace = rvWall * rvRate;
    const winList = [];
    if (reveal && rvWall > 0) winList.push({ start: rvAt, end: rvAt + rvRace, rate: rvRate });
    if (hasFx && fxStart != null) winList.push({ start: fxStart, end: fxEnd, rate: fxRate });
    if (photoFinish && plan.slowStart != null) winList.push({ start: plan.slowStart, end: plan.slowEnd, rate: plan.slowRate });
    // Brief slow motion as the winner crosses the wire in every race (photo finishes already
    // carry their longer plan window, which wins the overlap). Pairs with the finish flash/burst.
    const fsCfg = DERBY_CONFIG.finishSlow || {};
    const fsRate = Number(fsCfg.rate) > 0 && Number(fsCfg.rate) < 1 ? Number(fsCfg.rate) : 0.55;
    const fsBefore = Math.max(0, Number(fsCfg.beforeMs) || 0);
    const fsAfter = Math.max(0, Number(fsCfg.afterMs) || 0);
    const winFin = finishTimes[finishers[0].id] || duration;
    if (fsBefore + fsAfter > 0) winList.push({ start: Math.max(0, winFin - fsBefore), end: winFin + fsAfter, rate: fsRate });
    winList.sort((a, b) => a.start - b.start);
    let prevWinEnd = 0;
    winList.forEach(w => {
      if (w.start < prevWinEnd) w.start = prevWinEnd;
      if (w.end < w.start) w.end = w.start;
      prevWinEnd = w.end;
    });
    const raceTime = elapsed => {
      let wall = Math.max(0, Number(elapsed) || 0);
      let race = 0;
      for (let i = 0; i < winList.length; i++) {
        const w = winList[i];
        const gap = w.start - race;
        if (wall <= gap) return Math.min(cutT, race + wall);
        wall -= gap;
        race = w.start;
        const wallSpan = (w.end - w.start) / w.rate;
        if (wall <= wallSpan) return Math.min(cutT, race + wall * w.rate);
        wall -= wallSpan;
        race = w.end;
      }
      return Math.min(cutT, race + wall);
    };
    derbyUpdateDistance_(0);
    const startLoop = () => {
      const start = performance.now();
      const frame = nowTs => {
        derbyRaceRaf = 0;
        if (!derbyRacing) return;
        const elapsed = Math.max(0, nowTs - start);
        const t = raceTime(elapsed);
        derbyUpdateDistance_(t);
        derbyRevealFrame_(elapsed);
        derbyRenderFrame_(t, G);
        derbyUpdateCommentary_(t);
        if (t < cutT) derbyRaceRaf = requestAnimationFrame(frame);
        else finish();
      };
      derbyRaceRaf = requestAnimationFrame(frame);
    };
    // Starting countdown: pause after the arena opens, then 3 · 2 · 1 · GO! with the gate lamps
    // and stall lights; the race loop starts right as GO lands.
    const cdCfg = DERBY_CONFIG.countdown || {};
    const cdDelay = Math.max(0, Number(cdCfg.startDelayMs) || 0);
    const cdStep = Math.max(100, Number(cdCfg.stepMs) || 850);
    const cdGoHold = Math.max(200, Number(cdCfg.goHoldMs) || 950);
    const beginCountdown = () => {
      derbyCommentaryState = derbyNewCommState_();
      derbyResetRaceHud_();
      const voice = derbyActiveCommentator || DERBY_COMMENTATORS[0];
      derbyCommentarySay_(derbyPickVoice_(voice, "gate", [], derbyCommentaryState, Math.random), { tier: "ambient", mood: "idle", expr: "neutral", tag: "Starting grid" });
      const showGo = () => {
        derbyCountdownStep_("go");
        derbyCountingDown = false;
        derbyUpdateUI_();
        if (track) track.classList.add("racing");
        if (!derbyCommentaryState) derbyCommentaryState = derbyNewCommState_();
        derbyCommentaryState.leaderId = "";
        derbyCommentaryState.nextAmbientWall = 0;
        const goVoice = derbyActiveCommentator || DERBY_COMMENTATORS[0];
        derbyCommentarySay_(derbyPickCommentary_(goVoice.start, derbyCommentaryState), { tier: "major", mood: "hot", expr: "excited", tag: "Race start", featuredId: "" });
        startLoop();
        derbyCountdownTimer = setTimeout(() => {
          derbyCountdownTimer = 0;
          derbyCountdownStep_(0);
        }, cdGoHold);
      };
      // Each beat (3, 2, 1, GO!) is held for its own delay before the next one appears: startDelay
      // before "3", then stepMs before 2, before 1, and before GO!.
      const showBeat = (n, delay) => {
        derbyCountdownTimer = setTimeout(() => {
          derbyCountdownTimer = 0;
          if (!derbyRacing) return;
          if (n === "go") { showGo(); return; }
          derbyCountdownStep_(n);
          showBeat(n > 1 ? n - 1 : "go", cdStep);
        }, delay);
      };
      showBeat(3, cdDelay);
    };
    beginCountdown();
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      DERBY_CONFIG, DERBY_EVENTS, DERBY_ACCIDENT_TYPES, derbyPhaseAt_, derbyInkFor_, derbyRelLum_,
      derbyPairProb_, derbyPairOdds_, derbyPairPayout_, derbyPairKey_, derbyPairByKey_,
      derbyDisplayOdds_, derbyOddsText_, derbyOddsTier_, derbyExitTravelMs_,
      derbyRollForm_, derbyFormBaseWeights_, derbyBuildScenario_, derbyScenarios_, derbyScenario_, derbyTop2Prob_,
      derbyFinishOrder_, derbyApplyGrant_, derbySettle_, derbySettleBet_, derbyWeekKey_, derbyRacePlan_, derbyProgressState_,
      derbyRunnerProgress_, derbyLineCrossMs_, derbyTriggerAt_, DERBY_CARD_FACES, DERBY_REVEAL_DECK,
      derbyRevealOutcome_, derbyRevealSequence_, derbyRevealCardIndex_,
      derbyBottom2ProbWeights_, derbyBottom2Prob_, derbyBottom2Odds_, derbyBottom2Payout_,
      derbyShuffleCast_, derbyMigrateHistory_, derbyCamPose_,
      DERBY_BIOMES, DERBY_BIOME_ORDER, derbyBiome_, derbyRollBiome_, derbyBiomeMod_,
      DERBY_SIGNATURE_TYPES, derbyBiomeEventProfile_, derbyRevealDeck_,
      derbyQuakeFallProbs_, derbyQuakeSubsets_, derbyFloodSweepProbs_, derbyFloodSubsets_,
      derbyStormSubsets_, derbyTornadoLeadIdx_, derbyTornadoSubsets_,
      derbyRockfallFallProbs_, derbyRockfallSubsets_, derbyIceSlipProbs_, derbyIceSubsets_,
      derbyWinCountStep_, derbyWinTickMs_, derbyRollPace_, derbyPacedProgress_, derbySettleSlip_,
      derbyResultKind_, derbyResultLostAmt_, derbyResultFinalAmt_,
      DERBY_STAT_ORDER, DERBY_STAT_LABELS, DERBY_SPECIES_TAGS, derbyProfileStats_, derbyStatChartSvg_,
      DERBY_COMM_TIERS, DERBY_COMM_TIER_GAP, DERBY_COMM_EXPR_HOLD_MS, derbyCommentaryNext_,
      derbyCommExprNext_, derbyExprForTier_, derbyFirstMentionedId_, derbyNewCommState_, DERBY_COMMENTATORS,
      DERBY_COMMENTATOR_BY_BIOME, derbyCommentatorForBiome_,
      DERBY_ROOM_MAX, DERBY_ROOM_START_COINS, DERBY_ROOM_CHIP_PRESETS, DERBY_ROOM_CHIPS_MIN, DERBY_ROOM_CHIPS_MAX,
      DERBY_AVATARS, DERBY_PLAYER_COLORS, derbyRoomClampChips_,
      derbyRoomMake_, derbyRoomStandings_, derbyRoomSettle_, derbyRoomRematch_,
      derbyRoomHoldStakes_, derbyRoomRecordResults_, derbyRoomLeaderboard_,
      derbyRoomLoansNorm_, derbyRoomReserved_, derbyRoomAvailable_, derbyRoomAutoRepay_, derbyRoomLoanInfo_,
      DERBY_RACE_METERS, derbyLeaderDistanceM_
    };
  }
