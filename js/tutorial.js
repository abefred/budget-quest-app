"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// tutorial.js — game-style onboarding: two core chapters (First Spend, Frequent Shortcut),
// two optional quests (Monthly Checklist, Cash Flow), a Win → Moves log, and a display-only replay.
// One saved state (bq.tutorial) → one pure flag function → every screen reads the flags.

  const TUT_VERSION = 1;
  const TUT_META = {
    firstSpend: { icon: "🎯", hud: "Log your first expense" },
    frequent: { icon: "⭐", hud: "Save that expense as a shortcut" },
    monthly: { icon: "📅", hud: "Track a monthly bill" },
    income: { icon: "💵", hud: "Log money coming in" }
  };
  const TUT_DEMO_KEY = "bq.tutDemo";
  const TUT_DEMO_BILLS = [
    { item: "Rent / Mortgage", category: "Housing" },
    { item: "Loan Repayment", category: "Loans" },
    { item: "Internet", category: "Utilities" },
    { item: "Electricity", category: "Utilities" },
    { item: "Water", category: "Utilities" },
    { item: "Credit Card Payment", category: "Credit Cards" }
  ];
  let tutState = null;
  let tutRealState = null; // the real profile's tutorial state, parked while demo mode is on
  let tutDemo = null;      // demo sandbox: { repeats: [], bills: {}, removed: {} } (sessionStorage only)
  let tutCard = "";        // key of the tutorial modal currently open ("" = none)
  let tutWired = false;
  let tutApplying = false;
  let tutBill = null;      // context for the Track-bill form
  let tutBillBusy = false;
  let tutReplayIdx = 0;

  // ======================= saved state =======================
  function tutBlankState_() {
    return {
      v: TUT_VERSION, active: true, coreDone: false, skippedTutorial: false,
      done: { firstSpend: false, frequent: false, monthly: false, income: false },
      skipped: { monthly: false, income: false },
      deferred: { firstSpend: false, frequent: false, monthly: false, income: false },
      unlocks: { core: false },
      current: "", lastExpense: null, lastExpenseDeleted: false, pendingCard: ""
    };
  }
  function tutInactiveState_() {
    return {
      v: TUT_VERSION, active: false, coreDone: true, skippedTutorial: false,
      done: { firstSpend: true, frequent: true, monthly: true, income: true },
      skipped: { monthly: false, income: false },
      deferred: { firstSpend: false, frequent: false, monthly: false, income: false },
      unlocks: { core: true },
      current: "", lastExpense: null, lastExpenseDeleted: false, pendingCard: ""
    };
  }
  function tutNormalize_(s) {
    const src = s && typeof s === "object" ? s : {};
    if (src.active !== true) return tutInactiveState_();
    const out = tutBlankState_();
    out.active = true;
    out.skippedTutorial = !!src.skippedTutorial;
    out.done = {
      firstSpend: !!(src.done && src.done.firstSpend),
      frequent: !!(src.done && src.done.frequent),
      monthly: !!(src.done && src.done.monthly),
      income: !!(src.done && src.done.income)
    };
    if (out.skippedTutorial) { out.done.firstSpend = true; out.done.frequent = true; }
    if (out.done.frequent) out.done.firstSpend = true;
    out.coreDone = !!src.coreDone || out.done.frequent || out.skippedTutorial;
    out.unlocks.core = out.coreDone || !!src.unlocks && !!src.unlocks.core;
    out.skipped = {
      monthly: !!(src.skipped && src.skipped.monthly),
      income: !!(src.skipped && src.skipped.income)
    };
    out.deferred = {
      firstSpend: !!(src.deferred && src.deferred.firstSpend),
      frequent: !!(src.deferred && src.deferred.frequent),
      monthly: !!(src.deferred && src.deferred.monthly),
      income: !!(src.deferred && src.deferred.income)
    };
    out.current = (src.current === "monthly" && !out.done.monthly) || (src.current === "income" && !out.done.income) ? src.current : "";
    if (!out.coreDone) out.current = "";
    const le = src.lastExpense && typeof src.lastExpense === "object" ? src.lastExpense : null;
    out.lastExpense = le && le.id && le.category && le.item && Number(le.amount) > 0 ? {
      id: String(le.id), date: String(le.date || ""), category: String(le.category),
      item: String(le.item), description: String(le.description || ""),
      method: String(le.method || ""), amount: Number(le.amount) || 0
    } : null;
    out.lastExpenseDeleted = !!src.lastExpenseDeleted;
    const pc = String(src.pendingCard || "");
    out.pendingCard = ["frequent", "coreComplete", "monthlyDone", "incomeDone"].indexOf(pc) !== -1 ? pc : "";
    if (out.pendingCard === "frequent" && !(out.done.firstSpend && !out.done.frequent)) out.pendingCard = "";
    if (out.pendingCard === "coreComplete" && !out.coreDone) out.pendingCard = "";
    if (out.pendingCard === "monthlyDone" && !out.done.monthly) out.pendingCard = "";
    if (out.pendingCard === "incomeDone" && !out.done.income) out.pendingCard = "";
    return out;
  }
  function tutSave_() {
    if (!tutState) return;
    if (tutDemo) { tutDemoPersist_(); return; }
    try { save(K.tutorial, tutState); } catch (e) { /* ignore */ }
  }
  function tutDemoPersist_() {
    if (!tutDemo) return;
    try {
      sessionStorage.setItem(TUT_DEMO_KEY, JSON.stringify({
        v: 1, ts: Date.now(), state: tutState,
        repeats: tutDemo.repeats || [], bills: tutDemo.bills || {}, removed: tutDemo.removed || {}
      }));
    } catch (e) { /* storage blocked: demo still works in memory */ }
  }
  function tutorialDemoActive_() { return !!tutDemo; }
  function tutorialDemoRepeats_() { return tutDemo ? (tutDemo.repeats || []).slice() : []; }
  function tutorialDemoSaveRepeats_(list) {
    if (!tutDemo) return;
    tutDemo.repeats = (list || []).slice(0, 40);
    tutDemoPersist_();
  }
  function tutDemoNorm_(s) { return String(s == null ? "" : s).trim().toLowerCase(); }
  function tutorialDemoBillInfo_(item) {
    const key = tutDemoNorm_(item);
    if (!key) return null;
    if (tutDemo && tutDemo.bills && tutDemo.bills[key]) {
      const b = tutDemo.bills[key];
      return { known: true, tracked: true, budget: Number(b.budget) || 0, dueDay: Number(b.dueDay) || 0 };
    }
    const base = TUT_DEMO_BILLS.find(b => tutDemoNorm_(b.item) === key);
    if (base && !(tutDemo && tutDemo.removed && tutDemo.removed[key])) {
      return { known: true, tracked: false, budget: 0, dueDay: 0 };
    }
    return null;
  }
  function tutorialDemoChecklist_() {
    const bills = (tutDemo && tutDemo.bills) || {};
    const removed = (tutDemo && tutDemo.removed) || {};
    const out = [], seen = {};
    TUT_DEMO_BILLS.forEach(b => {
      const k = tutDemoNorm_(b.item);
      if (removed[k]) return;
      seen[k] = 1;
      const tr = bills[k];
      if (tr) out.push({ item: b.item, category: b.category, budget: Number(tr.budget) || 0, dueDay: Number(tr.dueDay) || 0, paid: 0, status: "pending", tracked: true });
      else out.push({ item: b.item, category: b.category, budget: 0, dueDay: 0, paid: 0, status: "unset", tracked: false });
    });
    Object.keys(bills).forEach(k => {
      if (seen[k]) return;
      const b = bills[k];
      out.push({ item: b.item, category: b.category, budget: Number(b.budget) || 0, dueDay: Number(b.dueDay) || 0, paid: 0, status: "pending", tracked: true });
    });
    return out;
  }

  function tutDetectExisting_() {
    try {
      if (typeof knownLogEntries_ === "function" && knownLogEntries_().length) return true;
      if (typeof loadRepeats_ === "function" && loadRepeats_().length) return true;
      if (typeof queue !== "undefined" && queue && queue.length) return true;
      if ((load(K.recent, []) || []).length) return true;
      if (Object.keys(load(K.last, {}) || {}).length) return true;
      if (Object.keys(load(K.catCount, {}) || {}).length) return true;
      if (game && (Number(game.xp) > 0 || (game.bills && (Number(game.bills.total) > 0 || Number(game.bills.cleared) > 0)))) return true;
    } catch (e) { /* ignore */ }
    return false;
  }
  function tutIsPristine_(t) {
    return !!t && t.active && !t.coreDone && !t.skippedTutorial && !t.done.firstSpend && !t.done.frequent &&
      !t.done.monthly && !t.done.income && !t.current && !t.lastExpense;
  }
  // Existing data / restored backups never start the tutorial; once a fresh profile is still
  // pristine and data appears from elsewhere, step out of the tutorial permanently.
  function tutorialSyncWithData_() {
    if (tutDemo) return; // demo uses its own sandbox state
    if (!tutState || !tutState.active || !tutIsPristine_(tutState)) return;
    let has = false;
    try {
      if (typeof dash !== "undefined" && dash && dash.loaded && dash.rows && dash.rows.length) has = true;
      if (typeof knownLogEntries_ === "function" && knownLogEntries_().length) has = true;
      if (game && (Number(game.xp) > 0 || (game.bills && (Number(game.bills.total) > 0 || Number(game.bills.cleared) > 0)))) has = true;
    } catch (e) { /* ignore */ }
    if (!has) return;
    tutState = tutInactiveState_();
    tutSave_();
    tutApply_();
    if (typeof renderHints_ === "function") { try { renderHints_(); } catch (e) { /* ignore */ } }
  }
  function tutorialInit_() {
    if (tutState) return;
    const saved = load(K.tutorial, null);
    if (saved && typeof saved === "object") {
      tutState = tutNormalize_(saved);
    } else {
      tutState = tutDetectExisting_() ? tutInactiveState_() : tutBlankState_();
    }
    tutSave_(); // persist the real profile state first
    // A demo session in sessionStorage resumes on reload; the real state stays parked.
    let demoRaw = null;
    try { demoRaw = JSON.parse(sessionStorage.getItem(TUT_DEMO_KEY) || "null"); } catch (e) { demoRaw = null; }
    if (demoRaw && demoRaw.state && typeof demoRaw.state === "object") {
      if (!demoRaw.ts || Date.now() - Number(demoRaw.ts) < 12 * 3600 * 1000) {
        tutRealState = tutState;
        tutDemo = {
          repeats: Array.isArray(demoRaw.repeats) ? demoRaw.repeats : [],
          bills: demoRaw.bills && typeof demoRaw.bills === "object" ? demoRaw.bills : {},
          removed: demoRaw.removed && typeof demoRaw.removed === "object" ? demoRaw.removed : {}
        };
        let ds = tutNormalize_(demoRaw.state);
        if (!ds.active) ds = tutBlankState_();
        tutState = ds;
      } else {
        try { sessionStorage.removeItem(TUT_DEMO_KEY); } catch (e) { /* ignore */ }
      }
    }
    tutSyncDemoUi_();
    tutApply_();
  }
  function tutorialOnDataRestored_() {
    if (tutDemo) {
      tutDemo = null;
      tutRealState = null;
      try { sessionStorage.removeItem(TUT_DEMO_KEY); } catch (e) { /* ignore */ }
      tutSyncDemoUi_();
    }
    tutState = tutInactiveState_();
    tutSave_();
    tutCloseModal_();
    tutApply_();
  }

  // ======================= pure flags =======================
  function tutCurrentCore_(t) {
    if (!t || t.coreDone) return "";
    return !t.done.firstSpend ? "firstSpend" : "frequent";
  }
  function tutCurrentQuest_() {
    const t = tutState;
    if (!t || !t.active) return "";
    if (!t.coreDone) return tutCurrentCore_(t);
    if (t.current === "monthly" && !t.done.monthly) return "monthly";
    if (t.current === "income" && !t.done.income) return "income";
    return "";
  }
  function tutFallbackFrequent_() {
    const t = tutState;
    return !!(t && t.active && !t.coreDone && t.done.firstSpend && !t.done.frequent && (t.lastExpenseDeleted || !t.lastExpense));
  }
  function tutorialFlags_() {
    const t = tutState;
    const inactive = !t || !t.active;
    const core = !!t && t.active && !t.coreDone;
    const cur = tutCurrentQuest_();
    const fallback = tutFallbackFrequent_();
    return {
      active: !inactive,
      core: core,
      hideTools: core && !(t && t.done.firstSpend),
      hideQuickBatch: !inactive && !!t && !t.coreDone,
      hideFrequentToggle: core && !fallback,
      hideIncomeSwitch: core,
      hideMonthlySwitch: core,
      fallbackFrequent: fallback,
      pulseFrequent: fallback,
      pulseIncome: !!(t && t.active && cur === "income" && !t.deferred.income),
      spotMonthly: !!(t && t.active && cur === "monthly" && !t.deferred.monthly),
      hintsPaused: core,
      quest: cur,
      deferred: cur ? !!(t && t.deferred[cur]) : false,
      tutorialProfile: !inactive,
      incomeDone: !t ? true : !!t.done.income,
      showIncomeInvite: !inactive && !!t.coreDone && !t.done.income && !t.skipped.income,
      hideIncomeUi: !inactive && !t.done.income,
      movesCard: !inactive
    };
  }
  function tutorialProfile_() { return tutorialFlags_().tutorialProfile; }
  function tutorialCoreActive_() { return tutorialFlags_().core; }
  function tutorialHintsPaused_() { return tutorialFlags_().hintsPaused || !!tutDemo; }
  function tutorialHideIncomeUi_() { return tutorialFlags_().hideIncomeUi; }
  function tutorialShowIncomeInvite_() { return tutorialFlags_().showIncomeInvite; }
  function tutorialIncomeDone_() { return tutorialFlags_().incomeDone; }
  function tutorialSpotBillItem_() { return tutorialFlags_().spotMonthly; }

  // ======================= applying flags =======================
  function tutorialApplyCard_(card) {
    if (!card || !tutState) return;
    const f = tutorialFlags_();
    if (f.hideMonthlySwitch && card.dataset.period === "monthly") {
      card.dataset.period = "daily";
      card._dueTouched = false;
      card._dueEditing = false;
    }
    const raw = typeof cardEntryKind_ === "function" ? cardEntryKind_(card) : "expense";
    const tools = card.querySelector(".log-tools-wrap");
    if (tools) tools.hidden = !!f.hideTools;
    const batchBtn = card.querySelector("[data-open-batch]");
    if (batchBtn) batchBtn.hidden = !!f.hideQuickBatch;
    const kindSeg = card.querySelector(".kind-seg:not(.period-seg)");
    if (kindSeg) kindSeg.hidden = !(typeof incomeCatName === "function" && incomeCatName()) || !!f.hideIncomeSwitch;
    const mToggle = card.querySelector(".monthly-toggle");
    if (mToggle) mToggle.hidden = raw !== "expense" || !!f.hideMonthlySwitch;
    const rep = card.querySelector(".repeat-toggle");
    if (rep) {
      const monthly = raw === "expense" && card.dataset.period === "monthly";
      const blocked = monthly || raw === "transfer" || !!f.hideFrequentToggle;
      if (blocked) {
        if (typeof setRepeatToggle_ === "function") setRepeatToggle_(card, false);
        rep.hidden = true;
        const rh = card.querySelector(".repeat-hint");
        if (rh) rh.hidden = true;
      } else {
        rep.hidden = false;
      }
      rep.classList.toggle("tut-pulse", !!f.pulseFrequent && !blocked);
    }
    const incBtn = card.querySelector('.kind-seg:not(.period-seg) [data-kind="income"]');
    if (incBtn) incBtn.classList.toggle("tut-pulse", !!f.pulseIncome);
    if (typeof syncPayLabel_ === "function") syncPayLabel_(card);
  }
  function tutApply_() {
    if (!tutState || tutApplying) return;
    tutApplying = true;
    try {
      document.querySelectorAll("#rowsContainer .row-card").forEach(c => {
        try { tutorialApplyCard_(c); } catch (e) { /* ignore */ }
      });
      tutRenderHud_();
      tutRenderMoves_();
      if (tutDemo) tutRenderDemoDash_();
      if (!tutCard && tutState.pendingCard) tutShowCard_(tutState.pendingCard);
    } finally {
      tutApplying = false;
    }
  }
  function tutorialApplyState_() { tutApply_(); }
  function tutorialOnShowTab_(name) {
    if (!tutState) return;
    if (name === "dashboard") {
      // renderDashboard (loadDashboard) handles the Cash flow invite and summary strip.
      tutRenderMoves_();
      return;
    }
    tutApply_();
  }

  // ======================= quest HUD + Moves =======================
  function tutHudCoach_(q) {
    const t = tutState;
    if (!t) return "";
    if (q === "frequent" && tutFallbackFrequent_()) {
      return '<div class="tut-coach"><b>No saved expense to reopen:</b> turn on ⭐ Frequent when you log your next real expense, or open Tools → Frequent List → ＋ Add item. Nothing extra is logged.</div>';
    }
    if (q === "monthly") {
      return '<div class="tut-coach"><b>Start with a bill you already have:</b> tap Set amount on Rent (or ＋ Add monthly item). Tracking is not a payment — nothing is logged yet.</div>';
    }
    if (q === "income") {
      return '<div class="tut-coach"><b>Money coming in:</b> use Income for salary, allowance or a side gig. Nothing is saved as Frequent unless you tap it.</div>';
    }
    return "";
  }
  function tutRenderHud_() {
    const el = $("tutorialHud");
    if (!el) return;
    const t = tutState;
    const f = tutorialFlags_();
    if (!t || !t.active) { el.hidden = true; el.innerHTML = ""; return; }
    const q = f.quest;
    if (!q || t.done[q]) { el.hidden = true; el.innerHTML = ""; return; }
    el.hidden = false;
    const meta = TUT_META[q] || { icon: "🎯", hud: "Quest" };
    const core = q === "firstSpend" || q === "frequent";
    const kicker = core ? ("Core quest " + (q === "firstSpend" ? "1" : "2") + " of 2") : "Optional quest · no rush";
    const dots = core
      ? '<span class="tut-dots"><i class="' + (q === "frequent" ? "done" : "on") + '"></i><i class="' + (q === "frequent" ? "on" : "") + '"></i></span>'
      : '<span class="tut-dots"><i class="side"></i></span>';
    if (t.deferred[q]) {
      el.innerHTML = '<button type="button" class="tut-resume" data-tut-resume="' + q + '"><span class="tut-ico">' + meta.icon + '</span><span class="tut-resume-t">' + esc(meta.hud) + '</span><span class="tut-resume-go">Resume ›</span></button>';
      return;
    }
    const acts = core
      ? '<div class="tut-acts"><button type="button" class="tut-act" data-tut-later="' + q + '">Later</button><button type="button" class="tut-act skip" data-tut-skip-tutorial="1">Skip tutorial</button></div>'
      : '<div class="tut-acts"><button type="button" class="tut-act" data-tut-later="' + q + '">Later</button><button type="button" class="tut-act" data-tut-skip-quest="' + q + '">Skip quest</button></div>';
    el.innerHTML = '<div class="tut-bar">' +
      '<span class="tut-ico">' + meta.icon + '</span>' +
      '<div class="tut-main"><div class="tut-kicker">' + kicker + '</div><div class="tut-title">' + esc(meta.hud) + '</div>' + dots + '</div>' +
      acts + '</div>' + tutHudCoach_(q);
  }
  function tutRenderMoves_() {
    const card = $("movesCard");
    if (!card) return;
    const t = tutState;
    const f = tutorialFlags_();
    if (!f.movesCard || !t) { card.hidden = true; return; }
    card.hidden = false;
    const qcur = f.quest;
    const rows = [
      { id: "firstSpend", icon: "🎯", name: "First Spend", desc: t.done.firstSpend ? "Logged an expense" : "Log your first expense" },
      { id: "frequent", icon: "⭐", name: "Frequent Shortcut", desc: t.done.frequent ? "Saved to Frequent List" : "Save an expense as a shortcut" },
      { id: "monthly", icon: "📅", name: "Monthly Checklist", desc: t.done.monthly ? "Bill tracked on your checklist" : "Track a monthly bill, whenever" },
      { id: "income", icon: "💵", name: "Cash Flow", desc: t.done.income ? "Money coming in logged" : "Log money coming in, whenever" }
    ];
    const optDone = (t.done.monthly ? 1 : 0) + (t.done.income ? 1 : 0);
    const sumEl = $("movesSummary");
    if (sumEl) sumEl.textContent = (tutDemo ? "🧪 Demo · " : "") + (t.coreDone ? ("Core 2/2 · Optional " + optDone + "/2") : ("Core " + (t.done.firstSpend ? 2 : 1) + " of 2"));
    $("movesList").innerHTML = rows.map(r => {
      const isCore = r.id === "firstSpend" || r.id === "frequent";
      const done = !!t.done[r.id];
      const skipped = !isCore && !!t.skipped[r.id];
      const current = qcur === r.id && !done;
      const paused = current && !!t.deferred[r.id];
      let state = "Optional";
      if (done) state = "Done";
      else if (current) state = paused ? "Paused" : (isCore ? "Current" : "In progress");
      else if (isCore) state = "Next";
      else if (skipped) state = "Skipped";
      const actionable = !done && (current || (!isCore && t.coreDone));
      const cls = done ? "done" : (current ? "current" : (isCore ? "core-next" : (skipped ? "skipped" : "optional")));
      return '<button type="button" class="move-row ' + cls + '"' + (actionable ? ' data-move="' + r.id + '"' : " disabled") + '>' +
        '<span class="mv-ico">' + (done ? "✓" : r.icon) + '</span>' +
        '<span class="mv-main"><span class="mv-name">' + esc(r.name) + '</span><span class="mv-desc">' + esc(r.desc) + '</span></span>' +
        '<span class="mv-state">' + esc(state) + '</span></button>';
    }).join("");
  }
  function renderMovesCard_() { tutRenderMoves_(); }

  // ======================= actions =======================
  function tutOpenQuest_(q) {
    const t = tutState;
    if (!t || !t.active) return;
    if (q === "firstSpend") {
      t.deferred.firstSpend = false;
      tutSave_();
      showTab("log");
      tutApply_();
      return;
    }
    if (q === "frequent") {
      if (t.coreDone || t.done.frequent) return;
      t.deferred.frequent = false;
      tutSave_();
      if (tutFallbackFrequent_()) {
        showTab("log");
        tutApply_();
        return;
      }
      tutApply_();
      tutOpenSavedExpense_();
      return;
    }
    t.deferred[q] = false;
    if (t.skipped[q]) t.skipped[q] = false;
    t.current = q;
    tutSave_();
    showTab("log");
    let card = (typeof pageCards === "function" ? (pageCards()[pageIdx] || pageCards()[0]) : null);
    if (!card && typeof addRow === "function") card = addRow(todayISO());
    if (card) {
      if (q === "monthly") {
        if (typeof cardEntryKind_ === "function" && cardEntryKind_(card) === "income" && typeof setKind === "function") setKind(card, "expense");
        if (typeof setPeriod_ === "function") setPeriod_(card, "monthly", true);
      } else if (q === "income") {
        if (typeof setKind === "function") setKind(card, "income");
      }
    }
    tutApply_();
  }
  function tutorialMoveClick_(id) {
    const t = tutState;
    if (!t || !t.active || !id || t.done[id]) return;
    if (id === "firstSpend" || id === "frequent") {
      if (t.coreDone || tutCurrentCore_(t) !== id) return;
      tutOpenQuest_(id);
      return;
    }
    if (!t.coreDone) return;
    tutOpenQuest_(id);
  }
  function tutorialOnIncomeModeOpened_() {
    const t = tutState;
    if (!t || !t.active || !t.coreDone || t.done.income || t.skipped.income) return;
    if (t.current === "income" && !t.deferred.income) { tutApply_(); return; }
    t.current = "income";
    t.deferred.income = false;
    tutSave_();
    tutApply_();
  }
  function tutorialSkipTutorial_() {
    const t = tutState;
    if (!t) return;
    t.done.firstSpend = true;
    t.done.frequent = true;
    t.coreDone = true;
    t.skippedTutorial = true;
    t.unlocks.core = true;
    t.deferred.firstSpend = false; t.deferred.frequent = false; t.deferred.monthly = false; t.deferred.income = false;
    t.current = "";
    t.pendingCard = "";
    tutSave_();
    tutCloseModal_();
    tutApply_();
    if (typeof renderHints_ === "function") { try { renderHints_(); } catch (e) { /* ignore */ } }
    if (tab === "dashboard" && typeof renderDashboard === "function") { try { renderDashboard(); } catch (e) { /* ignore */ } }
    if (typeof toast === "function") toast("Tutorial skipped — every control is open. Replay any time in Settings.", { ms: 3200 });
  }
  function tutSkipQuest_(q) {
    const t = tutState;
    if (!t || !t.active || (q !== "monthly" && q !== "income")) return;
    t.skipped[q] = true;
    t.deferred[q] = false;
    if (t.current === q) t.current = "";
    tutSave_();
    tutApply_();
    if (q === "income" && typeof renderDashboard === "function") {
      try { if (typeof dash !== "undefined" && dash.loaded) renderDashboard(); } catch (e) { /* ignore */ }
    }
    if (typeof toast === "function") toast("Quest skipped — you can start it again from Win → Moves.", { ms: 2400 });
  }
  function tutLater_(q) {
    const t = tutState;
    if (!t || !t.active) return;
    if (q === "monthly" || q === "income" || q === "firstSpend" || q === "frequent") {
      if (!t.done[q] && tutCurrentQuest_() === q) { t.deferred[q] = true; tutSave_(); }
    }
    tutApply_();
  }
  function tutResume_(q) {
    const t = tutState;
    if (!t || !t.active) return;
    t.deferred[q] = false;
    tutSave_();
    if (q === "firstSpend" || q === "monthly" || q === "income" || q === "frequent") {
      tutOpenQuest_(q);
    }
    tutApply_();
  }

  // ======================= hooks from the rest of the app =======================
  function tutorialOnEntriesSaved_(entries) {
    const t = tutState;
    if (!t || !t.active || !entries || !entries.length) return;
    let changed = false;
    const isInc = e => typeof isIncomeCat === "function" && isIncomeCat(e.category);
    const isTr = e => typeof isTransferCat === "function" && isTransferCat(e.category);
    if (!t.done.firstSpend && !t.coreDone) {
      const e = entries.find(x => x && !isInc(x) && !isTr(x));
      if (e) {
        t.done.firstSpend = true;
        t.lastExpense = {
          id: String(e.id || ""), date: String(e.date || ""), category: String(e.category || ""),
          item: String(e.expenseItem || e.item || ""), description: String(e.description || ""),
          method: String(e.method || ""), amount: Number(e.amount) || 0
        };
        t.lastExpenseDeleted = false;
        t.pendingCard = "frequent";
        changed = true;
      }
    }
    if (t.coreDone && !t.done.income) {
      const inc = entries.find(x => x && isInc(x));
      if (inc) {
        t.done.income = true;
        if (t.current === "income") t.current = "";
        if (!t.skipped.income) t.pendingCard = "incomeDone";
        changed = true;
      }
    }
    if (changed) {
      tutSave_();
      tutApply_();
    }
  }
  function tutorialOnRepeatSaved_(tpl) {
    const t = tutState;
    if (!t || !t.active || t.coreDone || t.done.frequent || !t.done.firstSpend) return;
    t.done.frequent = true;
    t.coreDone = true;
    t.unlocks.core = true;
    t.deferred.frequent = false;
    t.pendingCard = "coreComplete";
    tutSave_();
    tutApply_();
  }
  function tutorialOnBillTracked_(item) {
    const t = tutState;
    if (!t || !t.active || t.done.monthly || !t.coreDone) return;
    t.done.monthly = true;
    if (t.current === "monthly") t.current = "";
    t.deferred.monthly = false;
    if (!t.skipped.monthly) t.pendingCard = "monthlyDone";
    tutSave_();
    tutApply_();
  }
  function tutorialOnEntryDeleted_(id) {
    const t = tutState;
    if (!t || !t.active || !t.lastExpense || !id || String(t.lastExpense.id) !== String(id)) return;
    t.lastExpenseDeleted = true;
    tutSave_();
    tutApply_();
  }
  function tutorialOnEntryRestored_(id) {
    const t = tutState;
    if (!t || !t.active || !t.lastExpense || !id || String(t.lastExpense.id) !== String(id)) return;
    t.lastExpenseDeleted = false;
    tutSave_();
    tutApply_();
  }
  function tutorialAbsorbReward_(g) {
    if (!tutState || !tutCard) return false;
    const xpEl = document.querySelector("#tutModal .tut-xp");
    if (xpEl) {
      const verb = (g && g.verbPast) || "Saved";
      if (g && g.xpGained > 0) xpEl.textContent = "✅ " + verb + " · +" + g.xpGained + " XP" + (g.leveledUp ? " · 🎉 Level up" : "");
      else xpEl.textContent = "✅ " + verb;
    }
    if (g && navigator.vibrate) { try { navigator.vibrate(15); } catch (e) { /* ignore */ } }
    return true;
  }

  function tutorialOnDemoEntriesSaved_(entries) {
    tutorialOnEntriesSaved_(entries);
    if (tutDemo && tutCard === "frequent") {
      const xpEl = document.querySelector("#tutModal .tut-xp");
      if (xpEl) xpEl.textContent = tutDemoXpText_();
    }
  }

  // ======================= demo mode (sandbox, temporary storage) =======================
  // Replay runs the same tutorial engine against a fresh in-memory/sessionStorage state and
  // intercepts every write path (entries, repeats, bills, Settings). The real profile is never
  // touched; the demo state is parked in sessionStorage and discarded on exit.
  function tutSyncDemoUi_() {
    const on = !!tutDemo;
    document.body.classList.toggle("tut-demo-on", on);
    const bar = $("tutDemoBar");
    if (bar) bar.hidden = !on;
    const topRight = document.querySelector("#app .topbar .top-right");
    let chip = $("tutDemoChip");
    if (on && topRight) {
      if (!chip) {
        chip = document.createElement("button");
        chip.type = "button";
        chip.id = "tutDemoChip";
        chip.className = "tut-demo-chip";
        chip.dataset.tutDemoExit = "1";
        chip.title = "Tutorial demo is on — tap to exit";
        chip.textContent = "🧪 Demo ✕";
        topRight.insertBefore(chip, topRight.firstChild);
      }
    } else if (chip && chip.parentNode) {
      chip.parentNode.removeChild(chip);
    }
    const dashCard = $("demoDashCard");
    if (dashCard) dashCard.hidden = !on;
    if (on) tutRenderDemoDash_();
  }
  function tutRenderDemoDash_() {
    const body = $("demoDashBody");
    if (!body) return;
    const t = tutState;
    const incomeDone = !!(t && t.done.income);
    let html = '<div class="dd-intro">Your real spending, entries and cash flow are hidden while the demo is on, so demo steps never mix with your data. Nothing you tap here is saved.</div>';
    if (incomeDone) {
      html += '<div class="dd-cf"><div class="dd-cf-head">Cash flow <span class="dd-tag">demo preview</span></div>' +
        '<div class="dd-cf-kept">You kept RM 4,588.00</div>' +
        '<div class="dd-cf-stats"><div><span>Income received</span><b class="inc">RM 5,000.00</b></div><div><span>Expenses paid</span><b class="exp">RM 412.00</b></div></div>' +
        '<div class="dd-bar" aria-hidden="true"><i style="width:82%;background:#58dfa3"></i><i style="width:12%;background:#a98cf6"></i><i style="width:6%;background:#f87dc4"></i></div>' +
        '<div class="dd-legend">Savings · Bills · Daily spend — example numbers</div></div>';
    } else {
      html += '<div class="dd-next">Optional <b>Cash Flow</b> quest: log money coming in on the <b>Badjet</b> tab to preview the Cash flow card here (with example numbers).</div>';
    }
    html += '<div class="dd-actions"><button type="button" class="btn primary" data-tut-demo-goto="log">Go to Badjet tab</button>' +
      '<button type="button" class="btn soft" data-tut-demo-exit="1">Exit demo</button></div>';
    body.innerHTML = html;
  }
  function tutorialStartDemo_() {
    if (!tutState) return;
    tutCloseModal_();
    if (!tutDemo) tutRealState = tutState;
    tutState = tutBlankState_();
    tutDemo = { repeats: [], bills: {}, removed: {} };
    try { if (typeof resetForm === "function") resetForm(true); } catch (e) { /* ignore */ }
    tutDemoPersist_();
    tutSyncDemoUi_();
    try { if (typeof showTab === "function") showTab("log"); } catch (e) { /* ignore */ }
    tutApply_();
    if (typeof syncRepeatPills_ === "function") { try { syncRepeatPills_(); } catch (e) { /* ignore */ } }
    if (typeof renderHints_ === "function") { try { renderHints_(); } catch (e) { /* ignore */ } }
    if (typeof toast === "function") toast("🧪 Tutorial demo started — nothing you do here is saved", { ms: 3000 });
  }
  function tutExitDemo_() {
    if (!tutDemo) return;
    tutDemo = null;
    try { sessionStorage.removeItem(TUT_DEMO_KEY); } catch (e) { /* ignore */ }
    if (tutRealState) { tutState = tutRealState; tutRealState = null; }
    tutCloseModal_();
    try { if (typeof resetForm === "function") resetForm(true); } catch (e) { /* ignore */ }
    tutSyncDemoUi_();
    if (typeof syncRepeatPills_ === "function") { try { syncRepeatPills_(); } catch (e) { /* ignore */ } }
    document.querySelectorAll("#rowsContainer .row-card").forEach(c => {
      if (typeof renderMonthlyPicker_ === "function") { try { renderMonthlyPicker_(c); } catch (e) { /* ignore */ } }
    });
    tutApply_();
    if (typeof renderGame === "function") { try { renderGame(); } catch (e) { /* ignore */ } }
    if (typeof dash !== "undefined" && dash.loaded && typeof renderDashboard === "function") { try { renderDashboard(); } catch (e) { /* ignore */ } }
    if (typeof renderHints_ === "function") { try { renderHints_(); } catch (e) { /* ignore */ } }
    if (typeof toast === "function") toast("Back to your data — demo closed.", { ms: 2200 });
  }

  // ======================= tutorial modal / cards =======================
  function tutEnsureModal_() {
    let root = $("tutModal");
    if (root) return root;
    root = document.createElement("div");
    root.id = "tutModal";
    root.className = "modal tut-modal";
    root.hidden = true;
    root.innerHTML = '<div class="modal-box tut-box" role="dialog" aria-modal="true"></div>';
    document.body.appendChild(root);
    root.addEventListener("click", e => {
      if (e.target === root && !root.dataset.locked) tutCloseModal_();
    });
    root.addEventListener("click", tutModalClick_);
    return root;
  }
  function tutCloseModal_() {
    const root = $("tutModal");
    if (root) {
      root.hidden = true;
      root.dataset.locked = "";
      const box = root.querySelector(".tut-box");
      if (box) { box.innerHTML = ""; box.className = "modal-box tut-box"; }
    }
    tutCard = "";
    tutBillBusy = false;
  }
  function tutDemoXpText_() {
    const e = tutState && tutState.lastExpense;
    let xp = 5 + (e && e.date === todayISO() ? 5 : 0);
    const t = e && opts && opts.types ? opts.types[e.item] : "";
    if (t === "Periodic") xp += 40;
    else if (t === "Fixed" || t === "Variable") xp += 50;
    return "✅ Spent · +" + xp + " XP (demo)";
  }
  function tutShowCard_(key) {
    if (!tutState) return;
    const root = tutEnsureModal_();
    const box = root.querySelector(".tut-box");
    let html = "";
    let unlock = false;
    const demoPill = tutDemo ? '<span class="tut-demo-pill">Demo — not saved</span>' : "";
    if (key === "frequent") {
      unlock = true;
      html = demoPill + '<span class="tut-kicker">New move unlocked</span>' +
        '<div class="tut-ico">⭐</div>' +
        '<h4 class="tut-h4">Frequent Shortcut</h4>' +
        '<p class="tut-p">Save the things you log often. They sit in your Frequent List and fill the whole form in one tap.</p>' +
        '<span class="tut-xp" id="tutXp">' + (tutDemo ? tutDemoXpText_() : "✅ Spent") + '</span>' +
        '<div class="tut-prog">Core chapter 1 complete <span class="tut-dots"><i class="done"></i><i class="now"></i></span></div>' +
        '<div class="tut-actions"><button type="button" class="btn soft" data-tut-act="card-later" data-tut-quest="frequent">Later</button>' +
        '<button type="button" class="btn primary" data-tut-act="card-try" data-tut-quest="frequent">Try it →</button></div>';
    } else if (key === "coreComplete") {
      unlock = true;
      html = demoPill + '<span class="tut-kicker">Core tutorial complete</span>' +
        '<div class="tut-ico">✨</div>' +
        '<h4 class="tut-h4">Everything is open</h4>' +
        '<p class="tut-p">The rest of Badjet is yours. Two optional quests wait in Win → Moves whenever they fit.</p>' +
        '<div class="tut-tools"><span>💵 Income switch</span><span>📅 Monthly switch</span><span>⚡ Quick batch</span><span>↔ Transfers</span><span>⭐ Frequent toggle on the form</span></div>' +
        '<div class="tut-always">🧾 Receipt scan, 📋 Planner and 🔍 Search were available all along.</div>' +
        '<div class="tut-actions"><button type="button" class="btn soft" data-tut-act="card-moves">See Moves</button>' +
        '<button type="button" class="btn primary" data-tut-act="card-freeplay">Start free play →</button></div>';
    } else if (key === "monthlyDone") {
      unlock = true;
      html = demoPill + '<span class="tut-kicker">Optional quest complete</span>' +
        '<div class="tut-ico">📅</div>' +
        '<h4 class="tut-h4">Monthly Checklist</h4>' +
        '<p class="tut-p">Your checklist is live on Win. Log a bill on time to earn XP and fill the monthly chest.</p>' +
        '<div class="tut-actions"><button type="button" class="btn soft" data-tut-act="card-win">Open Win</button>' +
        '<button type="button" class="btn primary" data-tut-act="card-done">Done</button></div>';
    } else if (key === "incomeDone") {
      unlock = true;
      html = demoPill + '<span class="tut-kicker">Optional quest complete</span>' +
        '<div class="tut-ico">💵</div>' +
        '<h4 class="tut-h4">Cash Flow</h4>' +
        '<p class="tut-p">Cash flow is now on Home. The 🙈 eye hides income amounts by default — tap it to show or hide them.</p>' +
        '<div class="tut-actions"><button type="button" class="btn soft" data-tut-act="card-home">Open Home</button>' +
        '<button type="button" class="btn primary" data-tut-act="card-done">Done</button></div>';
    }
    if (!html) return;
    box.className = "modal-box tut-box tut-unlock" + (key === "coreComplete" ? " tut-core" : "") + (key === "monthlyDone" || key === "incomeDone" ? " tut-side" : "");
    box.innerHTML = html;
    root.dataset.locked = "1";
    root.hidden = false;
    tutCard = key;
  }
  function tutPendingDismiss_(key) {
    const t = tutState;
    if (!t) return;
    if (t.pendingCard === key || !key) t.pendingCard = "";
    tutSave_();
  }
  function tutOpenSavedExpense_() {
    const t = tutState;
    if (!t || !t.active) return;
    const e = t.lastExpense;
    if (!e || t.lastExpenseDeleted) {
      t.deferred.frequent = false;
      tutSave_();
      if (tab !== "log") showTab("log");
      tutApply_();
      return;
    }
    const root = tutEnsureModal_();
    const box = root.querySelector(".tut-box");
    const dateLbl = typeof fmtDMY === "function" ? fmtDMY(e.date) : e.date;
    box.className = "modal-box tut-box tut-form";
    box.innerHTML = '<h3>Saved expense' + (tutDemo ? ' <span class="tut-demo-pill">Demo</span>' : '') + '</h3>' +
      '<div class="muted small">' + esc(dateLbl) + ' · ' + esc(e.category) + (e.method ? ' · ' + esc(e.method) : '') + '</div>' +
      '<div class="tut-saved-entry"><span class="tut-saved-ico" aria-hidden="true">' + esc(typeof catIcon === "function" ? catIcon(e.category) : "🧾") + '</span>' +
      '<div><div class="tut-saved-name">' + esc(e.item) + '</div><div class="muted small">' + rm(e.amount) + (e.description ? ' · ' + esc(e.description) : '') + '</div></div></div>' +
      '<div class="tut-hint">💡 Saving keeps ' + esc(e.item) + ' as a shortcut for next time. Nothing new is logged.</div>' +
      '<div class="msg err" id="tutErr" hidden></div>' +
      '<div class="modal-actions"><button type="button" class="btn soft" data-tut-act="se-later">Later</button>' +
      '<button type="button" class="btn primary tut-pulse" data-tut-act="se-save">⭐ Save as Frequent</button></div>';
    root.dataset.locked = "1";
    root.hidden = false;
    tutCard = "savedExpense";
  }
  function tutSkipConfirm_() {
    const root = tutEnsureModal_();
    const box = root.querySelector(".tut-box");
    box.className = "modal-box tut-box tut-form";
    box.innerHTML = '<h3>Skip the tutorial?</h3>' +
      '<p class="tut-confirm-text">Every control opens now and the quest bar disappears. You can replay this walkthrough from Settings any time.</p>' +
      '<div class="modal-actions"><button type="button" class="btn soft" data-tut-act="skip-cancel">Cancel</button>' +
      '<button type="button" class="btn primary" data-tut-act="skip-confirm">Skip tutorial</button></div>';
    root.dataset.locked = "1";
    root.hidden = false;
    tutCard = "skipConfirm";
  }
  function tutOrdinal_(d) {
    const n = Number(d) || 0;
    const suf = (n % 100 >= 11 && n % 100 <= 13) ? "th" : (n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th");
    return n + suf;
  }
  // Tracking a monthly bill: saves Settings only (amount + due day) and never logs a payment.
  function tutorialOpenTrackBill_(item, cat) {
    if (!opts || !cfg) return;
    if (!tutDemo && typeof offline === "function" && offline()) { toast("📅 Tracking a bill needs a connection", { ms: 3000 }); return; }
    const name = String(item || "").trim();
    const category = String(cat || "").trim();
    const existing = !!name;
    const info = existing && typeof billInfo_ === "function" ? billInfo_(name) : null;
    if (existing && info && info.tracked) {
      const card = typeof pageCards === "function" ? (pageCards()[pageIdx] || pageCards()[0]) : null;
      if (card && typeof pickMonthlyItem_ === "function") pickMonthlyItem_(card, name, category);
      return;
    }
    const t = tutState;
    if (t && t.active && t.coreDone && !t.done.monthly) {
      t.current = "monthly";
      t.deferred.monthly = false;
      t.skipped.monthly = false;
      tutSave_();
    }
    const cats = orderedCategories_().filter(c => !isIncomeCat(c.name) && !isTransferCat(c.name));
    const curCat = existing ? category : (cats[0] ? cats[0].name : "");
    const due = info && info.dueDay ? Number(info.dueDay) : 0;
    const catOptions = cats.map(c => '<option value="' + esc(c.name) + '"' + (c.name === curCat ? " selected" : "") + '>' + esc(c.name) + '</option>').join("");
    let dueOptions = '<option value="0">No fixed due day</option>';
    for (let d = 1; d <= 31; d++) dueOptions += '<option value="' + d + '"' + (d === due ? " selected" : "") + '>' + tutOrdinal_(d) + '</option>';
    const fields = existing
      ? '<div class="f"><label>Item</label><div class="tut-ro">' + esc(name) + '</div></div>' +
        '<div class="f"><label>Category</label><div class="tut-ro">' + esc(category) + '</div></div>'
      : '<div class="f"><label for="tutBillName">Item name</label><input type="text" id="tutBillName" maxlength="80" autocomplete="off" autocapitalize="words" placeholder="e.g. Rent / Mortgage"></div>' +
        '<div class="f"><label for="tutBillCat">Category</label><select id="tutBillCat">' + catOptions + '</select></div>';
    const root = tutEnsureModal_();
    const box = root.querySelector(".tut-box");
    box.className = "modal-box tut-box tut-form";
    box.innerHTML = '<h3>Track a monthly bill' + (tutDemo ? ' <span class="tut-demo-pill">Demo</span>' : '') + '</h3>' +
      '<div class="muted small">' + (existing ? esc(name) + ' · ' + esc(category) + ' — pre-filled from your checklist.' : 'Shows in your monthly checklist every month.') + '</div>' +
      fields +
      '<div class="tut-grid2"><div class="f"><label for="tutBillAmt">Amount (RM)</label><input type="text" inputmode="decimal" class="money" id="tutBillAmt" placeholder="0.00" autocomplete="off" value="' + (info && info.budget > 0 ? esc(Number(info.budget).toFixed(2)) : "") + '"></div>' +
      '<div class="f"><label for="tutBillDue">Due day</label><select id="tutBillDue">' + dueOptions + '</select></div></div>' +
      '<div class="tut-hint">💡 This adds the bill to your checklist. It does not log a payment — tap Log when you pay it.</div>' +
      '<div class="msg err" id="tutBillMsg" hidden></div>' +
      '<div class="modal-actions"><button type="button" class="btn soft" data-tut-act="bill-cancel">Cancel</button>' +
      '<button type="button" class="btn primary" id="tutBillSave" data-tut-act="bill-save">Track bill</button></div>';
    tutBill = { existing: existing ? name : "", category: existing ? category : "" };
    tutBillBusy = false;
    root.dataset.locked = "1";
    root.hidden = false;
    tutCard = "trackBill";
    tutApply_();
    const amt = $("tutBillAmt");
    if (amt) setTimeout(() => { try { amt.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }, 60);
  }
  async function tutSaveTrackedBill_() {
    if (tutBillBusy || !tutBill) return;
    const msg = $("tutBillMsg");
    const say = t => { if (!msg) return; msg.hidden = !t; msg.textContent = t || ""; };
    const name = tutBill.existing || ($("tutBillName") ? $("tutBillName").value.trim() : "");
    const category = tutBill.existing ? tutBill.category : ($("tutBillCat") ? $("tutBillCat").value : "");
    const amount = parseFloat(($("tutBillAmt") && $("tutBillAmt").value) || "");
    const dueDay = parseInt(($("tutBillDue") && $("tutBillDue").value) || "0", 10) || 0;
    if (!name) { say("Enter the bill's name."); return; }
    if (!category) { say("Pick a category."); return; }
    if (!(amount > 0)) { say("Enter an amount greater than 0."); return; }
    if (dueDay < 0 || dueDay > 31) { say("Pick a due day from 1 to 31, or none."); return; }
    if (tutDemo) {
      tutDemoTrackBill_(name, category, Number(amount.toFixed(2)), dueDay);
      return;
    }
    tutBillBusy = true;
    const btn = $("tutBillSave");
    if (btn) { btn.disabled = true; btn.textContent = "Saving…"; }
    try {
      const cur = await api("getSettings");
      if (!cur || !cur.settings) throw new Error("The server sent an unexpected reply. Try again.");
      const next = itemsCopy_(cur.settings);
      const norm = s => String(s == null ? "" : s).trim().toLowerCase();
      let it = next.items.find(i => norm(i.item) === norm(name));
      const amt = round2_(amount);
      if (it) {
        if (!isBillType(it.type)) it.type = "Fixed";
        it.budget = amt;
        it.dueDay = dueDay;
      } else {
        next.items.push({ type: "Fixed", category: category, item: name, budget: amt, dueDay: dueDay });
      }
      const data = await api("saveSettings", { settings: itemsPlain_(next), expected: cur.settings });
      if (!data || data.ok === false) {
        say(data && data.stale ? "Settings changed on another device. Close and try again." : ((data && data.message) || "Couldn't save the bill. Try again."));
        tutBillBusy = false;
        if (btn) { btn.disabled = false; btn.textContent = "Track bill"; }
        return;
      }
      if (data.options) { opts = data.options; save(K.opts, opts); }
      if (data.game) { game = data.game; save(K.game, game); if (typeof renderGame === "function") renderGame(); }
      if (typeof refreshLogForm === "function") refreshLogForm();
      tutCloseModal_();
      document.querySelectorAll("#rowsContainer .row-card").forEach(c => {
        if (typeof renderMonthlyPicker_ === "function") { try { renderMonthlyPicker_(c); } catch (e) { /* ignore */ } }
      });
      if (typeof dash !== "undefined" && dash.loaded && typeof renderDashboard === "function") { try { renderDashboard(); } catch (e) { /* ignore */ } }
      tutorialOnBillTracked_(name);
      tutApply_();
      if (typeof toast === "function") toast("📅 Tracking " + esc(name) + " — it won't count as paid until you tap Log", { ms: 3200 });
    } catch (e) {
      if (typeof handleAuth === "function" && handleAuth(e)) { tutBillBusy = false; return; }
      say("⚠️ " + (typeof friendlyError === "function" ? friendlyError(e) : "Couldn't save the bill. Try again."));
      tutBillBusy = false;
      if (btn) { btn.disabled = false; btn.textContent = "Track bill"; }
    }
  }
  function tutDemoTrackBill_(name, category, amount, dueDay) {
    if (!tutDemo) return;
    const key = tutDemoNorm_(name);
    if (!tutDemo.bills) tutDemo.bills = {};
    if (!tutDemo.removed) tutDemo.removed = {};
    tutDemo.bills[key] = { item: name, category: category, budget: Number(amount) || 0, dueDay: Number(dueDay) || 0 };
    delete tutDemo.removed[key];
    tutDemoPersist_();
    tutCloseModal_();
    document.querySelectorAll("#rowsContainer .row-card").forEach(c => {
      if (typeof renderMonthlyPicker_ === "function") { try { renderMonthlyPicker_(c); } catch (e) { /* ignore */ } }
    });
    tutorialOnBillTracked_(name);
    tutApply_();
    if (typeof toast === "function") toast("📅 Tracking " + esc(name) + " (demo) — nothing was saved", { ms: 2600 });
  }
  async function tutorialRemoveSeededBill_(item) {
    if (!item) return;
    if (tutDemo) {
      const key = tutDemoNorm_(item);
      const tr = tutDemo.bills && tutDemo.bills[key];
      if (tr && Number(tr.budget) > 0) { toast("Tracked bills can be removed in Settings → Items & checklist.", { ms: 3000 }); return; }
      if (!tutDemo.removed) tutDemo.removed = {};
      tutDemo.removed[key] = true;
      tutDemoPersist_();
      document.querySelectorAll("#rowsContainer .row-card").forEach(c => {
        if (typeof renderMonthlyPicker_ === "function") { try { renderMonthlyPicker_(c); } catch (e) { /* ignore */ } }
      });
      tutApply_();
      toast("Removed " + esc(item) + " from your checklist (demo)", { ms: 2200 });
      return;
    }
    if (typeof offline === "function" && offline()) { toast("📴 Removing a bill needs a connection", { ms: 3000 }); return; }
    try {
      const cur = await api("getSettings");
      if (!cur || !cur.settings) throw new Error("unexpected reply");
      const next = itemsCopy_(cur.settings);
      const norm = s => String(s == null ? "" : s).trim().toLowerCase();
      const idx = next.items.findIndex(i => norm(i.item) === norm(item));
      if (idx < 0) return;
      if (Number(next.items[idx].budget) > 0) {
        toast("Tracked bills can be removed in Settings → Items & checklist.", { ms: 3000 });
        return;
      }
      next.items.splice(idx, 1);
      const data = await api("saveSettings", { settings: itemsPlain_(next), expected: cur.settings });
      if (!data || data.ok === false) {
        toast("⚠️ " + esc((data && data.message) || "Couldn't remove that bill. Try again."), { ms: 4000 });
        return;
      }
      if (data.options) { opts = data.options; save(K.opts, opts); }
      if (data.game) { game = data.game; save(K.game, game); if (typeof renderGame === "function") renderGame(); }
      if (typeof refreshLogForm === "function") refreshLogForm();
      document.querySelectorAll("#rowsContainer .row-card").forEach(c => {
        if (typeof renderMonthlyPicker_ === "function") { try { renderMonthlyPicker_(c); } catch (e) { /* ignore */ } }
      });
      if (typeof dash !== "undefined" && dash.loaded && typeof renderDashboard === "function") { try { renderDashboard(); } catch (e) { /* ignore */ } }
      tutApply_();
      toast("Removed " + esc(item) + " from your checklist", { ms: 2200 });
    } catch (e) {
      if (typeof handleAuth === "function" && handleAuth(e)) return;
      toast("⚠️ " + esc(typeof friendlyError === "function" ? friendlyError(e) : "Couldn't remove that bill."), { ms: 4000 });
    }
  }

  // ======================= modal button handling =======================
  function tutModalClick_(e) {
    const btn = e.target.closest("[data-tut-act]");
    if (!btn) return;
    const act = btn.dataset.tutAct;
    const t = tutState;
    if (act === "card-later") {
      const q = btn.dataset.tutQuest || "frequent";
      tutCloseModal_();
      if (t) { tutPendingDismiss_("frequent"); t.deferred[q] = true; tutSave_(); }
      tutApply_();
      return;
    }
    if (act === "card-try") {
      tutCloseModal_();
      if (t) { t.deferred.frequent = false; tutPendingDismiss_("frequent"); tutSave_(); }
      tutOpenQuest_("frequent");
      return;
    }
    if (act === "card-moves") {
      tutCloseModal_();
      tutPendingDismiss_("coreComplete");
      tutApply_();
      showTab("game");
      return;
    }
    if (act === "card-freeplay") {
      tutCloseModal_();
      tutPendingDismiss_("coreComplete");
      tutApply_();
      showTab("log");
      return;
    }
    if (act === "card-done") {
      const key = tutCard;
      tutCloseModal_();
      tutPendingDismiss_(key);
      tutApply_();
      return;
    }
    if (act === "card-win") {
      const key = tutCard;
      tutCloseModal_();
      tutPendingDismiss_(key);
      tutApply_();
      showTab("game");
      return;
    }
    if (act === "card-home") {
      const key = tutCard;
      tutCloseModal_();
      tutPendingDismiss_(key);
      tutApply_();
      showTab("dashboard");
      if (typeof renderDashboard === "function" && typeof dash !== "undefined" && dash.loaded) { try { renderDashboard(); } catch (e2) { /* ignore */ } }
      return;
    }
    if (act === "se-later") {
      tutCloseModal_();
      if (t) { t.deferred.frequent = true; tutSave_(); }
      tutApply_();
      return;
    }
    if (act === "se-save") {
      const errEl = $("tutErr");
      const say = m => { if (!errEl) return; errEl.hidden = !m; errEl.textContent = m || ""; };
      if (!t || !t.lastExpense || t.lastExpenseDeleted) {
        tutCloseModal_();
        tutOpenQuest_("frequent");
        return;
      }
      const e0 = t.lastExpense;
      tutCloseModal_();
      const res = addRepeatFromValues_({
        category: e0.category, expenseItem: e0.item, item: e0.item, description: e0.description, method: e0.method, amount: e0.amount
      });
      if (res && res.ok) {
        syncRepeatPills_();
        if (!$("repeatsModal") || $("repeatsModal").hidden) { /* nothing */ }
        if (typeof toast === "function") toast("⭐ Saved to Frequent List — " + esc(e0.description || e0.item), { ms: 2200 });
      } else if (res && res.reason === "dupe") {
        if (typeof tutorialOnRepeatSaved_ === "function") tutorialOnRepeatSaved_(res.template);
      } else {
        say("Couldn't save that shortcut — try adding it from Tools → Frequent List.");
        if (typeof toast === "function") toast("⚠️ Couldn't save that shortcut. Try Tools → Frequent List → ＋ Add item.", { ms: 3600 });
      }
      return;
    }
    if (act === "bill-cancel") {
      tutCloseModal_();
      tutApply_();
      return;
    }
    if (act === "bill-save") { tutSaveTrackedBill_(); return; }
    if (act === "skip-cancel") { tutCloseModal_(); tutApply_(); return; }
    if (act === "skip-confirm") { tutorialSkipTutorial_(); return; }
    if (act === "replay-back") { tutOpenReplay_(Math.max(0, tutReplayIdx - 1)); return; }
    if (act === "replay-next") { tutOpenReplay_(tutReplayIdx + 1); return; }
    if (act === "replay-close") { tutCloseModal_(); return; }
  }

  // ======================= display-only replay =======================
  const TUT_REPLAY_SLIDES = [
    { kicker: "Tutorial 1 of 4", icon: "🎯", title: "First Spend", body: "Log one expense with the core fields: amount, category, item, Paid with — and receipt scan is already in the dock. +10 XP when you log it same-day." },
    { kicker: "Tutorial 2 of 4", icon: "⭐", title: "Frequent Shortcut", body: "Save that expense as a Frequent shortcut. Nothing new is logged: it just makes next time one tap. That completes the core tutorial and opens everything else." },
    { kicker: "Optional quest", icon: "📅", title: "Monthly Checklist", body: "Track a bill with an amount and due day (tracking is not a payment). Log it on time to earn XP and fill the monthly chest." },
    { kicker: "Optional quest", icon: "💵", title: "Cash Flow", body: "Log money coming in — salary, allowance or a side gig. Cash flow then shows what you keep. The 🙈 eye hides income amounts by default." }
  ];
  function tutOpenReplay_(idx) {
    if (idx < 0) idx = 0;
    if (idx >= TUT_REPLAY_SLIDES.length) { tutCloseModal_(); return; }
    tutReplayIdx = idx;
    const s = TUT_REPLAY_SLIDES[idx];
    const root = tutEnsureModal_();
    const box = root.querySelector(".tut-box");
    box.className = "modal-box tut-box tut-unlock tut-replay";
    box.innerHTML = '<span class="tut-kicker">' + esc(s.kicker) + '</span>' +
      '<div class="tut-ico">' + s.icon + '</div>' +
      '<h4 class="tut-h4">' + esc(s.title) + '</h4>' +
      '<p class="tut-p">' + esc(s.body) + '</p>' +
      '<div class="tut-prog">' + (idx + 1) + ' / ' + TUT_REPLAY_SLIDES.length + ' · display only, your data and controls are unchanged</div>' +
      '<div class="tut-actions">' +
        (idx > 0 ? '<button type="button" class="btn soft" data-tut-act="replay-back">Back</button>' : '<button type="button" class="btn soft" data-tut-act="replay-close">Close</button>') +
        '<button type="button" class="btn primary" data-tut-act="replay-next">' + (idx >= TUT_REPLAY_SLIDES.length - 1 ? "Done" : "Next") + '</button>' +
      '</div>';
    root.dataset.locked = "1";
    root.hidden = false;
    tutCard = "replay";
  }

  // ======================= wiring =======================
  function tutorialWire_() {
    if (tutWired) return;
    tutWired = true;
    const hud = $("tutorialHud");
    if (hud) hud.addEventListener("click", e => {
      const later = e.target.closest("[data-tut-later]");
      if (later) { tutLater_(later.dataset.tutLater); return; }
      const resume = e.target.closest("[data-tut-resume]");
      if (resume) { tutResume_(resume.dataset.tutResume); return; }
      if (e.target.closest("[data-tut-skip-tutorial]")) { tutSkipConfirm_(); return; }
      const sq = e.target.closest("[data-tut-skip-quest]");
      if (sq) { tutSkipQuest_(sq.dataset.tutSkipQuest); return; }
    });
    const moves = $("movesList");
    if (moves) moves.addEventListener("click", e => {
      const b = e.target.closest("[data-move]");
      if (b) tutorialMoveClick_(b.dataset.move);
    });
    const inv = $("cashInviteBtn");
    if (inv) inv.addEventListener("click", () => { tutOpenQuest_("income"); });
    const replay = $("tutReplayBtn");
    if (replay) replay.addEventListener("click", () => tutorialStartDemo_());
    document.addEventListener("click", e => {
      if (!e.target || !e.target.closest) return;
      if (e.target.closest("[data-tut-demo-exit]")) { tutExitDemo_(); return; }
      const go = e.target.closest("[data-tut-demo-goto]");
      if (go) {
        const dest = go.dataset.tutDemoGoto;
        if (dest && typeof showTab === "function") { try { showTab(dest); } catch (err) { /* ignore */ } }
      }
    });
  }
