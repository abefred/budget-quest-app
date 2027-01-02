"use strict";
/*! Badjet · © 2026 Abe Luther · MIT License */
// hints.js — smart hints/reminders, including the idle-gated Log nudges.
  // Device-side sync health hint: only flags entries that are actually stuck, so a quiet week
  // with nothing to sync never triggers it.
  function syncHint_() {
    if (!queue || !queue.length) return null;
    const bad = queue.filter(q => q.error);
    if (bad.length) {
      return {
        id: "sync_error", severity: 2, cooldown: 0, state: "err" + bad.length,
        text: bad.length + (bad.length === 1 ? " entry couldn't" : " entries couldn't") + " sync—check your connection or sign in again."
      };
    }
    const now = Date.now();
    const stale = queue.filter(q => {
      const t = Date.parse(q.loggedAt || "");
      return isFinite(t) && now - t > 48 * 3600 * 1000;
    });
    if (stale.length) {
      return {
        id: "sync_stale", severity: 2, cooldown: 0, state: "stale" + stale.length,
        text: stale.length + (stale.length === 1 ? " entry has" : " entries have") + " been waiting to sync for over 48h—check your connection or sign in again."
      };
    }
    return null;
  }

  // Client-side monthly plan check: compares this month's logged spending with the monthly plan
  // (sum of Settings item budgets) and raises a gentle hint at 70% / 85% / 100%. Each threshold
  // has its own id so crossing the next one shows a fresh, calm nudge. Uses the locally known
  // entries (dashboard cache, queue, recent saves); no amounts are shown, so privacy stays intact.
  function localBudgetHints_() {
    const plan = game && game.plan ? Number(game.plan.plannedOutflow) || 0 : 0;
    if (!(plan > 0) || typeof knownLogEntries_ !== "function") return [];
    const month = todayISO().slice(0, 7);
    let spent = 0;
    knownLogEntries_().forEach(e => {
      if (String(e.date || "").slice(0, 7) !== month) return;
      if (typeof isIncomeCat === "function" && isIncomeCat(e.category)) return;
      if (typeof isTransferCat === "function" && isTransferCat(e.category)) return;
      const type = opts && opts.types ? opts.types[e.expenseItem] : "";
      if (type === "Income" || type === "Transfer") return;
      spent += Number(e.amount) || 0;
    });
    if (!(spent > 0)) return [];
    const ratio = spent / plan;
    if (ratio >= 1) return [{ id: "budget_100", severity: 3, state: month, text: "This month's plan is fully spent — no stress. A quick look at your top categories can help before the next spend." }];
    if (ratio >= 0.85) return [{ id: "budget_85", severity: 3, state: month, text: "About 85% of this month's plan is spent — worth a quick glance at your top categories." }];
    if (ratio >= 0.7) return [{ id: "budget_70", severity: 3, state: month, text: "About 70% of this month's plan is spent — still comfortable, just keep an eye on the next few spends." }];
    return [];
  }

  // Festive flavor for the bill reminder, shown only while a seasonal theme is active.
  const DUE_SEASON_FLAVOR = {
    raya: "Even the balik kampung budget can spare five seconds. 🌙",
    valentines: "Flowers are expensive; logging is free. 💝",
    cny: "The ang pow budget is watching. 🧧",
    rayahaji: "Qurban budget aside, this one still counts. 🌙",
    harvest: "Balik kampung isn't free — log this one too. 🌾",
    mooncake: "Mooncake calories don't count, but this one does. 🥮",
    merdeka: "Merdeka from surprise fees. 🌺",
    deepavali: "Festival lights don't pay the bills — logging does. 🪔",
    halloween: "The scariest thing tonight is an untracked item. 🎃",
    easter: "A quiet log keeps the season peaceful. 🕊️",
    christmas: "Santa has a list; so does your budget. 🎄",
    newyear: "Old year's dues, new year's resolution. 🎆"
  };
  function hintText_(h) {
    const text = (h && h.text) || "";
    if (!h || h.id !== "due_window") return text;
    const s = activeSeason();
    const flavor = s && DUE_SEASON_FLAVOR[s.id];
    return flavor ? text + " " + flavor : text;
  }

  // Hints shown per main tab: Log gets everything (including sync), Dashboard gets only the
  // numbers-related hints, and Progress gets the bills/game hints, streak/log nudges and the
  // empty-checklist blocker (setup_bills). Streak nudges live only on Progress so the Dashboard
  // stays focused on the numbers and the Log form keeps its room; Log keeps actionable hints
  // (sync blockers, due bills, data quality, the one-time rename tip).
  const LOG_HIDE_HINTS = ["receipt_trail", "bills_done", "bills_clean_sweep", "early_bird", "first_log", "keep_streak", "quiet_day", "setup_bills"];
  const QUOTE_HINTS = ["reorder_tip"]; // in the Neon theme these show as a poster-style quote over the skyline
  const QUOTE_TEXT = { reorder_tip: "Hold & release to rename · drag to reorder." };
  const HINT_MAX_SHOWS = 2;      // non-blocker hints show at most twice...
  const HINT_MUTE_DAYS = 60;     // ...then stay quiet for this long, regardless of state changes
  const HINT_DISMISS_DAYS = 60;  // tapping × hides a hint for this long
  const HINT_VIEWS = [
    { tab: "log", el: "logHint", ids: null, exclude: LOG_HIDE_HINTS },
    { tab: "dashboard", el: "dashHint", ids: ["pace_drift", "category_spike", "desc_blank", "unmapped_items"] },
    { tab: "game", el: "progressHint", ids: ["setup_bills", "due_window", "keep_streak", "quiet_day", "first_log", "bills_done", "bills_clean_sweep", "early_bird", "receipt_trail"] }
  ];

  // Sync/auth blockers (severity 1-2) and bill-due reminders are never capped or dismissed long-term.
  const hintNoCap_ = h => !h || (h.severity || 9) <= 2 || h.id === "due_window";
  function hintDismissBtn_(h) {
    if (!h || (h.severity || 9) <= 2) return "";
    const days = h.id === "due_window" ? 1 : HINT_DISMISS_DAYS;
    return '<button type="button" class="hint-x" aria-label="Dismiss tip" data-hint="' + esc(h.id) + '" data-days="' + days + '">×</button>';
  }
  function dismissHint_(id, days) {
    if (!id) return;
    const seen = load(K.hints, {});
    const today = todayISO();
    seen[id] = Object.assign({}, seen[id] || {}, { dismissedUntil: shiftDayStr_(today, days || HINT_DISMISS_DAYS) });
    save(K.hints, seen);
    renderHints_();
  }

  // Soft reminders ("Log something today to keep your streak") wait on Log until the user has been
  // idle for a while, so they don't push the form down while someone is actively logging.
  // Setup/sync/auth blockers still show straight away.
  const NUDGES = ["first_log", "keep_streak", "quiet_day", "desc_blank"];
  const LOG_NUDGE_IDLE_MS = 25000, LOG_NUDGE_SHOW_MS = 8000;
  let logNudgeTimer = 0, logNudgeSince = 0, logNudgeReady = false, logNudgePending = false;
  let logNudgeHideTimer = 0, logNudgeHiddenKey = "";

  function armLogNudge_() {
    if (logNudgeTimer) { clearTimeout(logNudgeTimer); logNudgeTimer = 0; }
    if (!logNudgePending || logNudgeReady || tab !== "log" || document.hidden) return;
    const wait = Math.max(0, logNudgeSince + LOG_NUDGE_IDLE_MS - Date.now());
    logNudgeTimer = setTimeout(() => {
      logNudgeTimer = 0;
      if (!logNudgePending || logNudgeReady || tab !== "log" || document.hidden) return;
      logNudgeReady = true;
      renderHints_();
    }, wait);
  }
  function noteLogIdleActivity() {
    if (tab !== "log") return;
    logNudgeSince = Date.now();
    logNudgeReady = false; // activity ends the idle window; a reminder on screen keeps its own hide timer
    if (logNudgePending) armLogNudge_();
  }
  // Once a Log reminder has had its few seconds, fade it out and leave it tucked away for this
  // session (until its state or the day changes).
  function scheduleLogNudgeHide_(el, key) {
    if (logNudgeHideTimer) return;
    logNudgeHideTimer = setTimeout(() => {
      logNudgeHideTimer = 0;
      if (el.hidden || el.dataset.hintKey !== key) return;
      logNudgeHiddenKey = key;
      logNudgeReady = false;
      logNudgeSince = Date.now();
      el.classList.remove("hint-in");
      el.classList.add("hint-out");
      setTimeout(() => {
        if (!el.classList.contains("hint-out")) return;
        el.hidden = true;
        el.innerHTML = "";
        el.classList.remove("hint-out");
        delete el.dataset.hintKey;
      }, 260);
    }, LOG_NUDGE_SHOW_MS);
  }

  // Show the single top-ranked hint per view, with a shared per-hint cooldown that resets when the
  // underlying state changes. Setup/sync blockers (severity 1-2) stay visible until resolved.
  function renderHints_() {
    if (typeof tutorialHintsPaused_ === "function" && tutorialHintsPaused_()) {
      HINT_VIEWS.forEach(v => {
        const el = $(v.el);
        if (!el) return;
        el.hidden = true;
        el.innerHTML = "";
        el.classList.remove("hint-quote", "hint-in", "hint-out");
        delete el.dataset.hintKey;
      });
      if (logNudgeTimer) { clearTimeout(logNudgeTimer); logNudgeTimer = 0; }
      logNudgePending = false;
      if (typeof renderCompanion_ === "function") { try { renderCompanion_(); } catch (e) { /* ignore */ } }
      return;
    }
    const g = game;
    const base = (g && Array.isArray(g.hints)) ? g.hints.slice() : [];
    const sh = syncHint_();
    if (sh) base.push(sh);
    localBudgetHints_().forEach(h => base.push(h));
    const today = todayISO();
    const seen = load(K.hints, {});
    let dirty = false, pendingLog = false;
    HINT_VIEWS.forEach(v => {
      const el = $(v.el);
      if (!el) return;
      const view = el.closest(".view");
      const visible = tab === v.tab && !(view && view.hidden);
      const reauthUp = !!($("reauthBar") && !$("reauthBar").hidden);
      const settingUp = base.some(h => h && h.id === "setup_bills"); // still setting up: no streak/tagging nudges
      const list = reauthUp ? [] : base.filter(h => h && h.id && h.text && (!v.ids || v.ids.indexOf(h.id) !== -1) && !(v.exclude && v.exclude.indexOf(h.id) !== -1) && !(settingUp && NUDGES.indexOf(h.id) !== -1));
      list.sort((a, b) => (a.severity || 9) - (b.severity || 9));
      const active = [];
      list.forEach(h => {
        const st = seen[h.id];
        const cd = h.cooldown != null ? h.cooldown : (h.severity <= 2 ? 0 : (h.severity === 3 ? 7 : 5));
        const state = h.state || "";
        if (st) {
          if (st.dismissedUntil && today < st.dismissedUntil) return;
          if (st.state === state && today < st.until && st.shownOn !== today) return;
          if (!hintNoCap_(h) && st.count >= HINT_MAX_SHOWS && st.muteUntil && today < st.muteUntil && st.shownOn !== today) return;
        }
        active.push({ h: h, cd: cd });
      });
      const show = active.slice(0, 1); // one banner at a time
      const top = show.length ? show[0].h : null;
      const topKey = top ? top.id + "|" + (top.state || "") + "|" + today : "";
      const quote = !!(top && v.tab === "log" && QUOTE_HINTS.indexOf(top.id) !== -1 && document.documentElement.dataset.theme === "neon");
      if (v.tab === "log") el.classList.toggle("hint-quote", quote);
      const topIsNudge = !!top && NUDGES.indexOf(top.id) !== -1 && (top.severity || 9) >= 3;
      if (v.tab === "log" && topIsNudge) {
        const currentlyShown = !el.hidden && el.dataset.hintKey === topKey;
        if (logNudgeHiddenKey === topKey) {
          el.hidden = true;
          el.innerHTML = "";
          el.classList.remove("hint-in", "hint-out");
          delete el.dataset.hintKey;
          return;
        }
        if (!currentlyShown && !logNudgeReady) {
          pendingLog = true;
          if (!logNudgeSince) logNudgeSince = Date.now();
          el.hidden = true;
          el.innerHTML = "";
          delete el.dataset.hintKey;
          return;
        }
      }
      if (visible) {
        show.forEach(item => {
          const h = item.h;
          const state = h.state || "";
          const until = shiftDayStr_(today, item.cd);
          const prev = seen[h.id];
          if (!prev || prev.shownOn !== today || prev.state !== state || prev.until !== until) {
            const sameDay = !!prev && prev.shownOn === today;
            const cycleOver = !!prev && prev.muteUntil && today >= prev.muteUntil;
            let count = prev ? (prev.count || 0) : 0;
            let muteUntil = (prev && prev.muteUntil) || "";
            if (sameDay) {
              // already counted today
            } else if (cycleOver) {
              count = 1; muteUntil = "";
            } else {
              count = count + 1;
              if (count >= HINT_MAX_SHOWS && !hintNoCap_(h)) muteUntil = shiftDayStr_(today, HINT_MUTE_DAYS);
            }
            seen[h.id] = {
              state: state, shownOn: today, until: until, count: count,
              muteUntil: muteUntil,
              dismissedUntil: (prev && prev.dismissedUntil) || ""
            };
            dirty = true;
          }
        });
      }
      const wasHidden = el.hidden;
      el.hidden = !show.length;
      if (quote) {
        const qText = QUOTE_TEXT[top.id] || hintText_(top).replace(/^Tip:\s*/i, "");
        el.innerHTML = '<span class="quote-mark" aria-hidden="true">“</span>' +
          '<div class="log-hint-line quote-text">' + esc(qText) + '</div>' +
          '<div class="quote-by">— Badjet</div>' + hintDismissBtn_(top);
      } else {
        el.innerHTML = show.map(item => '<div class="log-hint-line">' + esc(hintText_(item.h)) + hintDismissBtn_(item.h) + '</div>').join("");
      }
      if (v.tab === "log") {
        if (show.length) el.dataset.hintKey = topKey;
        else delete el.dataset.hintKey;
      }
      if (visible && show.length && wasHidden && v.tab === "log") {
        el.classList.remove("hint-in");
        void el.offsetWidth;
        el.classList.add("hint-in");
      }
      if (visible && topIsNudge && v.tab === "log") scheduleLogNudgeHide_(el, topKey);
    });
    logNudgePending = pendingLog;
    if (pendingLog && !logNudgeReady && tab === "log" && !document.hidden) {
      if (!logNudgeTimer) armLogNudge_();
    } else if (logNudgeTimer) {
      clearTimeout(logNudgeTimer); logNudgeTimer = 0;
    }
    if (dirty) save(K.hints, seen);
    if (typeof renderCompanion_ === "function") renderCompanion_(); // keep the Home companion in step with hint visibility
  }

