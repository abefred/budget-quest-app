"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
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

  // Festive flavor for the bill reminder, shown only while a seasonal theme is active.
  const DUE_SEASON_FLAVOR = {
    raya: "Even the balik kampung budget can spare five seconds. 🌙",
    valentines: "Flowers are expensive; logging is free. 💝",
    cny: "The ang pow budget is watching. 🧧",
    rayahaji: "Qurban budget aside, this bill still counts. 🌙",
    harvest: "Balik kampung isn't free — log this one too. 🌾",
    mooncake: "Mooncake calories don't count, but this bill does. 🥮",
    merdeka: "Merdeka from surprise bills. 🌺",
    deepavali: "Festival lights don't pay the bills — logging does. 🪔",
    halloween: "The scariest thing tonight is an untracked bill. 🎃",
    easter: "A quiet log keeps the season peaceful. 🕊️",
    christmas: "Santa has a list; so does your budget. 🎄",
    newyear: "Old year's bill, new year's resolution. 🎆"
  };
  function hintText_(h) {
    const text = (h && h.text) || "";
    if (!h || h.id !== "due_window") return text;
    const s = activeSeason();
    const flavor = s && DUE_SEASON_FLAVOR[s.id];
    return flavor ? text + " " + flavor : text;
  }

  // Hints shown per main tab: Log gets everything (including sync), Dashboard gets the
  // numbers-related hints, and Progress gets the bills/game nudges. The empty-checklist blocker
  // is skipped on Progress because that view already has its own empty state and Add button.
  // Celebration hints stay on Progress so they don't push the Log form down; Log keeps actionable hints.
  const LOG_HIDE_HINTS = ["receipt_trail", "bills_done", "bills_clean_sweep", "early_bird"];
  const QUOTE_HINTS = ["reorder_tip"]; // in the Neon theme these show as a poster-style quote card
  const HINT_VIEWS = [
    { tab: "log", el: "logHint", ids: null, exclude: LOG_HIDE_HINTS },
    { tab: "dashboard", el: "dashHint", ids: ["pace_drift", "category_spike", "desc_blank", "unmapped_items"] },
    { tab: "game", el: "progressHint", ids: ["due_window", "keep_streak", "quiet_day", "first_log", "bills_done", "bills_clean_sweep", "early_bird", "receipt_trail"] }
  ];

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
    const g = game;
    const base = (g && Array.isArray(g.hints)) ? g.hints.slice() : [];
    const sh = syncHint_();
    if (sh) base.push(sh);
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
        if (st && st.state === state && today < st.until && st.shownOn !== today) return;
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
            seen[h.id] = { state: state, shownOn: today, until: until };
            dirty = true;
          }
        });
      }
      const wasHidden = el.hidden;
      el.hidden = !show.length;
      if (quote) {
        el.innerHTML = '<span class="quote-mark" aria-hidden="true">“</span>' +
          '<div class="log-hint-line quote-text">' + esc(hintText_(top).replace(/^Tip:\s*/i, "")) + '</div>' +
          '<div class="quote-by">— Budget Quest</div>';
      } else {
        el.innerHTML = show.map(item => '<div class="log-hint-line">' + esc(hintText_(item.h)) + '</div>').join("");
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
  }

