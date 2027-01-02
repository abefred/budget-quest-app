"use strict";
/*! Badjet · © 2026 Abe Luther · MIT License */
// dashboard.js — period maths, Dashboard totals, categories, entries list, cash flow and monthly trends.
  // ======================= dashboard =======================
  const dash = { start: "", end: "", rows: [], ts: 0, stale: false, loaded: false, error: "", errorDetail: "" };
  let currentRows = [];
  let activeCat = ""; // category name, "__bills__", "__other__", or "__billcat__:<category>"
  let otherCats = []; // categories currently folded into the Other row
  let billsExpanded = false; // Bills chart group expanded to show its bill categories
  let entryScope = "period"; // "today" or "period" in the Entries card — recent entries by default
  let entryReceiptOnly = false; // only entries with a receipt photo
  let reviewDismissed = false; // "entries need review" banner dismissed for this session

  // Home banner: only shown when queued entries are stuck with an error and need attention.
  function renderReviewBanner_() {
    const bar = $("reviewBanner"), txt = $("reviewText");
    if (!bar || !txt) return;
    const bad = (typeof queue !== "undefined" && Array.isArray(queue)) ? queue.filter(q => q.error) : [];
    if (!bad.length || reviewDismissed) { bar.hidden = true; return; }
    txt.textContent = bad.length + (bad.length === 1 ? " entry needs review" : " entries need review");
    bar.hidden = false;
  }
  const dayState = {}; // user expand/collapse overrides per date for the Entries list
  let customInputsFor = ""; // "cs|ce" currently written into the From/To inputs, so a late re-render can't overwrite a date being typed
  let dashSeq = 0;
  const rowIndex = {};

  // ---------- period maths: plain YYYY-MM-DD strings, so a time zone can never shift a day ----------
  const D = {
    parse: x => new Date(Date.UTC(+x.slice(0, 4), +x.slice(5, 7) - 1, +x.slice(8, 10))),
    iso: d => d.toISOString().slice(0, 10),
    add(x, n) { const d = D.parse(x); d.setUTCDate(d.getUTCDate() + n); return D.iso(d); },
    diff: (x, y) => Math.round((D.parse(y) - D.parse(x)) / 86400000),
    monthStart: x => x.slice(0, 8) + "01",
    monthEnd(x) { const d = D.parse(x); return D.iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))); },
    addMonths(x, n) { const d = D.parse(x.slice(0, 8) + "01"); d.setUTCMonth(d.getUTCMonth() + n); return D.iso(d); },
    weekStart(x) { return D.add(x, -((D.parse(x).getUTCDay() + 6) % 7)); }, // weeks run Monday to Sunday
    min: (x, y) => (x < y ? x : y)
  };
  const fmtD = (x, o) => D.parse(x).toLocaleDateString("en-MY", Object.assign({ timeZone: "UTC" }, o));
  const monthName = x => fmtD(x, { month: "long", year: "numeric" });
  const monthShort = x => fmtD(x, { month: "short" });
  function rangeText(x, y) {
    const dm = z => fmtDMY(z);
    if (x === y) return dm(x);
    return x.slice(0, 7) === y.slice(0, 7) ? (+x.slice(8, 10)) + "–" + dm(y) : dm(x) + " – " + dm(y);
  }
  const fmtDelta = n => (n < 0 ? "−" : "+") + rm(Math.abs(n));
  const fmtPct = p => (p < 0 ? "−" : "+") + Math.abs(p).toFixed(1) + "%";

  // ---------- what the Dashboard is showing ----------
  let view = Object.assign({ mode: "month", basis: "full", cs: "", ce: "" }, load(K.view, {}));
  view.anchor = todayISO();
  const saveView = () => save(K.view, { mode: view.mode, basis: view.basis, cs: view.cs, ce: view.ce });

  // The period being shown, the one before it, and the single date window we fetch to cover both.
  function computePeriods() {
    const today = todayISO();
    const customOk = view.mode === "custom" && view.cs && view.ce && view.cs <= view.ce;
    const mode = view.mode === "custom" && !customOk ? "month" : view.mode;
    let cur, prev;
    if (mode === "week") {
      const ws = D.weekStart(view.anchor);
      cur = { start: ws, end: D.add(ws, 6) };
      prev = { start: D.add(ws, -7), end: D.add(ws, -1) };
    } else if (mode === "custom") {
      const len = D.diff(view.cs, view.ce) + 1;
      cur = { start: view.cs, end: view.ce };
      prev = { start: D.add(view.cs, -len), end: D.add(view.cs, -1) };
    } else {
      const ms = D.monthStart(view.anchor), pms = D.addMonths(ms, -1);
      cur = { start: ms, end: D.monthEnd(ms) };
      prev = { start: pms, end: D.monthEnd(pms) };
    }
    const inProgress = mode !== "custom" && today >= cur.start && today <= cur.end;
    const toDate = inProgress && view.basis === "todate";
    let curEff = cur, prevEff = prev;
    if (toDate) { // like for like: 1–15 Dec against 1–15 Nov, not against all of November
      const n = D.diff(cur.start, today);
      curEff = { start: cur.start, end: today };
      prevEff = { start: prev.start, end: D.min(prev.end, D.add(prev.start, n)) };
    }
    // Cash flow (income vs expenses) is always a monthly picture, even when the Dashboard is on Week
    // or Custom: the month containing the period being looked at. Month mode keeps To date behaviour.
    let cfRef = view.anchor || today;
    if (mode === "custom") cfRef = (today >= view.cs && today <= view.ce) ? today : view.ce;
    const cfMonth = D.monthStart(cfRef);
    const cfToDate = mode === "month" && toDate;
    const cf = cfToDate ? { start: curEff.start, end: curEff.end } : { start: cfMonth, end: D.monthEnd(cfMonth) };
    // Widen the fetch window so the cash-flow month is loaded even in week/custom views.
    const fetchStart = D.min(prev.start, cf.start);
    const fetchEnd = cur.end > cf.end ? cur.end : cf.end;
    const P = { mode: mode, cur: cur, prev: prev, curEff: curEff, prevEff: prevEff, inProgress: inProgress, toDate: toDate,
      cf: cf, cfLabel: monthName(cfMonth) + (cfToDate ? " · so far" : ""),
      fetch: { start: fetchStart, end: fetchEnd } };
    if (mode === "month") {
      P.title = monthName(cur.start);
      P.vsShort = monthShort(prev.start);
      P.prevName = monthName(prev.start);
      P.fullLabel = "Full month";
      P.curLegend = toDate ? rangeText(curEff.start, curEff.end) : fmtD(cur.start, { month: "short", year: "numeric" });
      P.prevLegend = toDate ? rangeText(prevEff.start, prevEff.end) : fmtD(prev.start, { month: "short", year: "numeric" });
      P.sub = toDate ? P.curLegend + " vs " + P.prevLegend : "vs " + rangeText(prev.start, prev.end);
    } else {
            P.title = rangeText(cur.start, cur.end);
      P.vsShort = mode === "week" ? "last week" : "prev. period";
      P.prevName = mode === "week" ? "the previous week" : "the previous period";
      P.fullLabel = "Full week";
      P.curLegend = rangeText(curEff.start, curEff.end);
      P.prevLegend = rangeText(prevEff.start, prevEff.end);
      P.sub = "vs " + P.prevLegend;
    }
    return P;
  }

  function canGoNext(P) {
    const next = P.mode === "month" ? D.addMonths(P.cur.start, 1) : P.mode === "week" ? D.add(P.cur.start, 7) : D.add(P.cur.end, 1);
    return next <= todayISO();
  }

  function shiftPeriod(dir) {
    const P = computePeriods();
    if (dir > 0 && !canGoNext(P)) return;
    if (P.mode === "month") view.anchor = D.addMonths(P.cur.start, dir);
    else if (P.mode === "week") view.anchor = D.add(P.cur.start, 7 * dir);
    else { const n = (D.diff(P.cur.start, P.cur.end) + 1) * dir; view.cs = D.add(view.cs, n); view.ce = D.add(view.ce, n); saveView(); }
    snapToToday();
    requestDashMotion_();
    loadDashboard();
  }

  // If the period we landed on contains today, anchor on today (so switching Month/Week lands on this week, not the 1st).
  function snapToToday() {
    if (view.mode === "custom") return;
    const P2 = computePeriods(), t = todayISO();
    if (t >= P2.cur.start && t <= P2.cur.end) view.anchor = t;
  }

  function setMode(mode) {
    const P = computePeriods();
    const changed = mode !== view.mode;
    if (mode === "custom" && !(view.cs && view.ce && view.cs <= view.ce)) { view.cs = P.cur.start; view.ce = P.cur.end; }
    if (mode !== "custom" && view.mode === "custom") view.anchor = view.cs || todayISO();
    view.mode = mode;
    snapToToday();
    saveView();
    if (changed) requestDashMotion_();
    loadDashboard();
  }

  function applyCustom() {
    const x = $("startDate").value, y = $("endDate").value;
    if (!x || !y || x > y) { toast("Pick a start date on or before the end date", { ms: 2500 }); return; }
    view.cs = x; view.ce = y;
    saveView();
    requestDashMotion_();
    loadDashboard();
  }

  // Mark cached ranges as out of date but keep showing them: no empty flash while the fresh copy loads.
  function invalidateDashboard() {
    const c = load(K.dash, {});
    Object.keys(c).forEach(k => { c[k].dirty = true; });
    save(K.dash, c);
    trend.ts = 0; // the trend cache is stale too
  }
  // Entries the Sheet has accepted but the dashboard hasn't re-read yet, so they never blink out of the list.
  let justSaved = [];

  async function loadDashboard() {
    if (trend.open && Date.now() - trend.ts > 60000) loadTrend();
    const win = computePeriods().fetch, start = win.start, end = win.end;
    if (!start || !end || start > end) return;
    dash.start = start;
    dash.end = end;
    const cache = load(K.dash, {});
    const key = start + "|" + end;
    dash.error = "";
    dash.errorDetail = "";
    if (cache[key]) {
      dash.rows = cache[key].rows;
      dash.ts = cache[key].ts;
      dash.stale = true;
      dash.loaded = true;
    } else {
      dash.rows = [];
      dash.ts = 0;
      dash.stale = false;
      dash.loaded = false;
    }
    renderDashboard();
    const seq = ++dashSeq;
    const startedAt = Date.now();
    try {
      const res = await api("getExpensesInRange", { start: start, end: end });
      if (seq !== dashSeq) return;
      justSaved = justSaved.filter(j => j.t >= startedAt); // the fresh read already includes anything saved earlier
      const freshRows = res.rows || [];
      // If the cached rows painted a moment ago are identical, keep that DOM (and any motion running
      // on it) intact and only clear the stale note.
      const sameRows = dash.loaded && JSON.stringify(freshRows) === JSON.stringify(dash.rows);
      dash.rows = freshRows;
      dash.ts = Date.now();
      dash.stale = false;
      dash.loaded = true;
      cache[key] = { rows: dash.rows, ts: dash.ts };
      const keep = Object.keys(cache).sort((a, b) => cache[b].ts - cache[a].ts).slice(0, 8);
      const pruned = {};
      keep.forEach(k => { pruned[k] = cache[k]; });
      save(K.dash, pruned);
      if (sameRows) renderDashStale_(); else renderDashboard();
    } catch (e) {
      if (seq !== dashSeq || handleAuth(e)) return;
      dash.error = e.code === "network" && !navigator.onLine ? "You're offline." : "Couldn't reach your Sheet.";
      dash.errorDetail = e.code === "network" ? "" : friendlyError(e);
      renderDashboard();
    }
  }

  let P = null; // the periods currently on screen (set by rebuildRows)
  let prevRows = [];
  let cfRows = []; // rows in the cash-flow month (P.cf)
  function rebuildRows() {
    P = computePeriods();
    const lo = dash.start || P.fetch.start, hi = dash.end || P.fetch.end;
    const inWin = d => d >= lo && d <= hi;
    const pending = queue
      .filter(q => !q.error && inWin(q.date))
      .map(q => ({
        row: null, pending: true, id: q.id, date: q.date, category: q.category, expenseItem: q.expenseItem,
        description: descOf(q), method: q.method, amount: Number(q.amount), loggedAt: loggedAtWall_(q.loggedAt),
        receipt: q.receiptFileId || ""
      }));
    const saved = justSaved.filter(j => inWin(j.r.date)).map(j => j.r);
    const all = dash.rows.concat(saved, pending);
    currentRows = all.filter(r => r.date >= P.curEff.start && r.date <= P.curEff.end);
    prevRows = all.filter(r => r.date >= P.prevEff.start && r.date <= P.prevEff.end);
    cfRows = all.filter(r => r.date >= P.cf.start && r.date <= P.cf.end);
    dash.rows.forEach(r => { rowIndex[r.row] = r; });
  }

  // Description for new rows; falls back to legacy queue/cache fields (remark, then payee).
  function descOf(r) {
    if (!r) return "";
    if (r.description != null) return r.description;
    return r.remark || r.payee || "";
  }

  function timeShort_(wall) {
    const m = /^\d{4}-\d{2}-\d{2} (\d{2}):(\d{2})/.exec(wall || "");
    if (!m) return "";
    let h = +m[1];
    const ap = h >= 12 ? "PM" : "AM";
    h = h % 12 || 12;
    return h + ":" + m[2] + " " + ap;
  }

  function loggedWhenShort_(wall, entryDate) {
    const t = timeShort_(wall);
    if (!t) return "";
    const s = String(wall || "");
    if (s.slice(0, 10) === entryDate) return t;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (!m) return t;
    const sameYear = m[1] === String(entryDate || "").slice(0, 4);
    return (+m[3]) + " " + MON_[+m[2] - 1] + (sameYear ? "" : " " + m[1]) + " " + t;
  }

  // Swipe-tray icons for entry rows (same stroke grammar as the Planner row actions).
  const TX_SW_ICO = {
    edit: '<svg class="tx-swipe-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 20h4L18.5 9.5a2.12 2.12 0 0 0-3-3L5 17v3z"/><path d="M13.5 6.5l4 4"/></svg>',
    trash: '<svg class="tx-swipe-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l.9 12.2A1.6 1.6 0 0 0 9 20.8h6a1.6 1.6 0 0 0 1.6-1.6L17.5 7M10 11v6M14 11v6"/></svg>'
  };
  function txRowHtml(r, noDate) {
    const desc = descOf(r);
    const editable = !r.pending && r.row != null;
    const removable = !!r.pending;
    const armed = r.pending && typeof pendingArmed_ === "function" && pendingArmed_(r.id);
    const income = isIncome(r);
    // Day-grouped entries read like a diary: save time before the item name (backdated entries show their logged date too).
    const loggedTime = noDate && r.loggedAt ? loggedWhenShort_(r.loggedAt, r.date) : "";
    const meta = [noDate ? "" : esc(fmtDMY(r.date)),
      isTransfer(r) ? "↔ Transfer (not counted)" : income ? "💵 Income" : esc(r.category), r.method ? esc(r.method) : ""].filter(Boolean).join(" · ");
    const hasReceipt = !!(receiptMode() && r.receipt);
    const receiptBtn = hasReceipt ? ` <button type="button" class="receipt-pill" data-receipt="${esc(r.receipt)}" aria-label="View receipt" title="View receipt">🧾</button>` : "";
    const repeatBtn = typeof repeatRowBtnHtml_ === "function" ? repeatRowBtnHtml_(r) : "";
    const catEmoji = income ? "💵" : (isTransfer(r) ? "↔" : (typeof catIcon === "function" ? catIcon(r.category) : "🏷️"));
    const amtSign = income ? "+ " : "";
    // Privacy mode masks income amounts in the entries list / search results too.
    const amtText = income ? amtSign + rmv(r.amount) : rm(r.amount);
    const rowHtml = `
      <div class="tx-item ${r.pending ? "is-pending" : ""} ${armed ? "is-armed" : ""} ${isTransfer(r) ? "is-transfer" : ""}${income ? " is-income" : ""}${hasReceipt ? " has-receipt" : ""}"${editable ? ` data-edit="${Number(r.row)}" role="button" tabindex="0"` : (removable ? ` data-del="${esc(r.id)}" role="button" tabindex="0" title="Remove this pending entry"` : "")}>
        <span class="tx-check" aria-hidden="true"></span>
        <div class="tx-ico" aria-hidden="true">${catEmoji}</div>
        <div class="tx-main">
          <div class="tx-title${loggedTime ? " has-time" : ""}">${loggedTime ? `<span class="tx-time">${esc(loggedTime)}</span> ` : ""}${esc(maskNo(r.expenseItem))}${receiptBtn}${repeatBtn}</div>
          <div class="tx-meta">${meta}</div>
          ${desc ? `<div class="tx-remark" title="${esc(maskNo(desc))}">${esc(maskNo(desc))}</div>` : ""}
        </div>
        <div class="tx-right">
          <div class="tx-amt">${amtText}</div>
          ${r.pending ? (armed ? '<span class="tag-pending">⚠️ Tap again to remove</span>' : '<span class="tag-pending">⏳ waiting to sync</span>')
            : (editable ? '' : '<span class="tag-saved">✓ saved</span>')}
        </div>
        ${removable ? '<div class="chev" aria-hidden="true">✕</div>' : ""}
      </div>`;
    if (!editable) return rowHtml; // pending rows keep their tap-again remove behaviour
    // Swipe-left reveal tray (Edit + danger Delete), same gesture language as Planner item rows.
    const rid = Number(r.row);
    return `<div class="tx-swipe${income ? " is-income" : ""}" data-swipe-row="${rid}">` +
      `<div class="tx-swipe-track">${rowHtml}` +
      `<div class="tx-swipe-actions" aria-hidden="true">` +
        `<button type="button" tabindex="-1" class="tx-swipe-btn tx-swipe-edit" data-swipe-edit="${rid}" aria-label="Edit ${esc(r.expenseItem)}">${TX_SW_ICO.edit}<span>Edit</span></button>` +
        `<button type="button" tabindex="-1" class="tx-swipe-btn tx-swipe-del" data-swipe-del="${rid}" aria-label="Delete ${esc(r.expenseItem)}">${TX_SW_ICO.trash}<span>Delete</span></button>` +
      `</div>` +
      `</div></div>`;
  }

  // Transfers (moving your own money, e.g. a TnG top-up) are listed but never counted as spending.
  const isTransfer = r => ((opts && opts.transfers) || []).indexOf(r.expenseItem) !== -1;
  // Income (salary etc.) is listed and feeds Cash flow, but is never spending.
  const isIncome = r => ((opts && opts.incomes) || []).indexOf(r.expenseItem) !== -1;
  // Spending that counts: every expense — bills, periodic, and everyday alike. Only transfers
  // (moving your own money) and income are left out, matching the Cash flow expense side.
  const counts = r => !isTransfer(r) && !isIncome(r);
  // Monthly bills (Settings types Fixed & Variable) are grouped into their own chart bar.
  const billRow = r => {
    const t = (opts && opts.types) ? opts.types[r.expenseItem] : "";
    return t === "Fixed" || t === "Variable";
  };
  const sumOf = rows => rows.reduce((t, r) => t + r.amount, 0);

  const SKELETON = '<div class="skel"><div class="sk sk-line w80"></div><div class="sk sk-line w55"></div>' +
    '<div class="sk sk-block"></div><div class="sk sk-block"></div><div class="sk sk-block"></div></div>';

  function renderChrome() {
    document.querySelectorAll("#periodSeg button").forEach(b => b.classList.toggle("on", b.dataset.mode === P.mode));
    $("periodTitle").textContent = P.title;
    $("periodSub").textContent = P.sub;
    $("customRange").hidden = P.mode !== "custom";
    if (P.mode === "custom") {
      const k = view.cs + "|" + view.ce;
      if (k !== customInputsFor) { // only when the applied range changes; never mid-edit
        customInputsFor = k;
        setDateInput($("startDate"), view.cs);
        setDateInput($("endDate"), view.ce);
      }
    } else {
      customInputsFor = ""; // re-entering Custom refills the inputs from the applied range
    }
    $("basisRow").hidden = !P.inProgress;
    $("basisFull").textContent = P.fullLabel;
    document.querySelectorAll("#basisRow .chip").forEach(c => c.classList.toggle("on", c.dataset.basis === view.basis));
    $("dashNext").disabled = !canGoNext(P);
    const totalLbl = $("totalLabel");
    if (totalLbl) totalLbl.textContent = "Total spending";
  }

  function renderDashStale_() {
    const stale = $("staleNote");
    if (!stale) return;
    if (dash.stale && dash.ts && (dash.error || offline() || Date.now() - dash.ts > 10 * 60 * 1000)) {
      stale.hidden = false;
      const lead = dash.error ? dash.error + " " : (offline() ? "📴 Offline · " : "Refreshing · ");
      stale.innerHTML = esc(lead) + "Showing data saved " + esc(timeLabel(dash.ts)) +
        (dash.error ? ' <button type="button" class="link-btn" data-retry="1">Retry</button>' : "");
    } else {
      stale.hidden = true;
    }
  }

  // Secondary dashboard cards (Cash flow, Spending by category) can be collapsed; collapsed is
  // the default so the overview (companion, totals, entries) comes first and the rest is one tap away.
  const DASHUI_KEY = "bq.dashui";
  let dashUi = Object.assign({ cash: true, cat: true }, load(DASHUI_KEY, {}));
  function dashCollapsed_(name) { return !!(dashUi && dashUi[name]); }
  function applyDashCollapse_() {
    [["cash", "cashCard", "cash flow"], ["cat", "catCard", "spending by category"]].forEach(x => {
      const key = x[0], card = $(x[1]);
      if (!card) return;
      const collapsed = dashCollapsed_(key);
      card.classList.toggle("collapsed", collapsed);
      card.querySelectorAll('[data-collapse="' + key + '"]').forEach(btn => {
        btn.setAttribute("aria-expanded", collapsed ? "false" : "true");
        const label = (collapsed ? "Expand " : "Collapse ") + x[2];
        btn.setAttribute("aria-label", label);
        btn.title = label;
      });
    });
  }
  function toggleDashCard_(name) {
    if (name !== "cash" && name !== "cat") return;
    dashUi = Object.assign({}, dashUi);
    dashUi[name] = !dashUi[name];
    save(DASHUI_KEY, dashUi);
    applyDashCollapse_();
  }

  // One-line period overview under the hero total: income and net (the hero already is "spent").
  // Income and net respect the privacy toggle the same way Cash flow does.
  function renderDashSummary_(curTotal) {
    const box = $("dashSummary");
    if (!box) return;
    // Tutorial profiles hide income/net until the optional Cash Flow quest is done.
    if (typeof tutorialHideIncomeUi_ === "function" && tutorialHideIncomeUi_()) { box.hidden = true; return; }
    box.hidden = false;
    const inc = sumOf(currentRows.filter(isIncome));
    const net = inc - curTotal;
    const incEl = $("dashSumIncome"), netEl = $("dashSumNet");
    if (incEl) incEl.textContent = rmv(inc);
    if (netEl) netEl.textContent = privacy ? "RM ••••" : (net >= 0 ? "+" : "−") + rm(Math.abs(net));
    if (incEl && incEl.parentElement) incEl.parentElement.classList.toggle("inc", inc > 0);
    if (netEl && netEl.parentElement) {
      netEl.parentElement.classList.toggle("pos", net >= 0);
      netEl.parentElement.classList.toggle("neg", net < 0);
    }
    box.title = privacy ? "Income and net are hidden — use the eye in Cash flow to show them." : "Selected period: income received and net (income − spent). Transfers are not counted.";
  }

  // Friendly companion line: reacts to the month's spending vs the monthly plan in a calm,
  // non-judgmental tone. Lives on the Win tab (the neon cat gets a voice).
  function renderCompanion_() {
    const bar = $("dashCompanion"), txt = $("dashCompanionText"), ico = $("dashCompanionIco");
    if (!bar || !txt) return;
    if (ico) ico.textContent = document.documentElement.dataset.theme === "classic" ? "🐾" : "🐱";
    let msg = "";
    if (!dash.loaded) {
      msg = "Hi! I'm your Badjet companion. Log an expense and I'll help you keep an eye on the month.";
    } else {
      const parts = todayISO().split("-");
      const y = +parts[0], m = +parts[1], day = +parts[2];
      const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const monthRows = cfRows || [];
      const monthExp = sumOf(monthRows.filter(counts));
      const monthInc = sumOf(monthRows.filter(r => !isTransfer(r) && isIncome(r)));
      const plan = game && game.plan ? Number(game.plan.plannedOutflow) || 0 : 0;
      if (!(monthExp > 0) && !(monthInc > 0)) {
        msg = "Hi! I'm here to help. Log your first expense this month and I'll keep watch over your budget with you.";
      } else if (plan > 0) {
        const ratio = monthExp / plan;
        if (ratio >= 1) msg = "This month's plan is fully used — no stress. A quick look at the top categories can help before the next spend.";
        else if (ratio >= 0.85) msg = "About 85%+ of this month's plan is used. A small glance at the categories might help stretch the rest.";
        else if (ratio >= 0.7) msg = "About 70%+ of this month's plan is used — still comfortable, just keep an eye on the next few spends.";
        else if (monthExp <= plan * (day / daysInMonth) * 1.05) msg = "You're doing well — spending is on track with this month's plan so far.";
        else msg = "Spending is a little ahead of the month's pace, but there's still room to steer. You've got this.";
      } else if (monthInc > 0) {
        msg = monthExp <= monthInc ? "You're spending less than the income logged this month — nice work." : "Spending is a little above the income logged this month — worth a peek at the top categories.";
      } else {
        const n = monthRows.filter(counts).length;
        msg = "You've logged " + n + " " + (n === 1 ? "expense" : "expenses") + " this month — keeping track is half the battle.";
      }
      if (day === daysInMonth && monthExp > 0) msg = "Last day of the month — open Monthly trends for a quick month-end review.";
    }
    txt.textContent = msg;
    bar.hidden = !msg;
  }

  function renderDashboard() {
    rebuildRows();
    if (typeof tutorialSyncWithData_ === "function") tutorialSyncWithData_();
    renderChrome();
    applyDashCollapse_();
    renderHints_();
    renderCompanion_();
    renderReviewBanner_();
    const pill = $("deltaPill");

    if (!dash.loaded) { // nothing real to show yet: dashes and one skeleton, never a fake RM 0.00
      cancelDashHero_($("totalAmount"));
      $("totalAmount").textContent = "---";
      $("txCount").textContent = " ";
      pill.hidden = true;
      renderDashStale_();
      $("catCard").hidden = true;
      $("cashCard").hidden = true;
      if ($("cashInvite")) $("cashInvite").hidden = true;
      $("dashSummary").hidden = true;
      $("entryInfo").hidden = true;
      $("txList").innerHTML = dash.error
        ? `<div class="err-block"><div class="err-title">${esc(dash.error)}</div>` +
          `${dash.errorDetail ? `<div class="err-sub">${esc(dash.errorDetail)}</div>` : '<div class="err-sub"></div>'}` +
          '<button type="button" class="btn primary" data-retry="1">Retry</button></div>'
        : SKELETON;
      return;
    }

    const animate = consumeDashMotion_();
    $("catCard").hidden = false;
    const cur = currentRows.filter(counts), prv = prevRows.filter(counts);
    const curTotal = sumOf(cur), prevTotal = sumOf(prv);
    const nTransfer = currentRows.filter(isTransfer).length;
    setDashHeroTotal_($("totalAmount"), curTotal, animate);
    $("txCount").textContent = cur.length + " " + (cur.length === 1 ? "transaction" : "transactions") +
      (nTransfer ? " · " + nTransfer + " " + (nTransfer === 1 ? "transfer" : "transfers") + " not counted" : "");

    if (prevTotal > 0) {
      const d = curTotal - prevTotal;
      pill.hidden = false;
      pill.className = "delta-pill" + (d < -0.005 ? " down" : d > 0.005 ? " up" : "");
      pill.textContent = (d < -0.005 ? "↓ " : d > 0.005 ? "↑ " : "= ") + fmtDelta(d) + " (" + fmtPct(d / prevTotal * 100) + ") vs " + P.vsShort;
    } else {
      pill.hidden = true;
    }

    renderDashStale_();
    renderDashSummary_(curTotal);
    renderCashFlow(animate);
    renderCategories(animate);
    renderEntries();
    renderCompanion_();
  }


  // ======================= Cash flow card + monthly trends =======================
  const cashOf = rows => {
    const real = rows.filter(r => !isTransfer(r));
    return { inc: sumOf(real.filter(isIncome)), exp: sumOf(real.filter(r => !isIncome(r))) };
  };
  const signedRm = n => (n < 0 ? "−" : "+") + rmv(Math.abs(n));

  function renderCashFlow(animate) {
    const card = $("cashCard"), body = $("cashBody"), sumEl = $("cashSum");
    const setSum = text => { if (sumEl) sumEl.textContent = text; };
    const invite = $("cashInvite");
    if (typeof tutorialHideIncomeUi_ === "function" && tutorialHideIncomeUi_()) {
      card.hidden = true;
      if (invite) invite.hidden = !(typeof tutorialShowIncomeInvite_ === "function" && tutorialShowIncomeInvite_());
      return;
    }
    if (invite) invite.hidden = true;
    if (!(opts && (opts.incomes || []).length)) { card.hidden = true; return; } // Settings has no Income item yet
    card.hidden = false;
    $("cashPeriod").textContent = P.cfLabel;
    const { inc, exp } = cashOf(cfRows);
    if (!inc && !exp) {
      setSum("Nothing logged this month yet");
      body.innerHTML = '<div class="empty">Nothing logged this month yet.</div>' +
        '<div class="cf-bar cf-bar-empty" aria-hidden="true"><i class="e" style="flex:1;opacity:0.18"></i></div>';
      return;
    }
    if (!inc) {
      setSum(privacy ? "Tap to view" : rm(exp) + " spent");
      body.innerHTML = `<div class="cf-head">${esc(rmv(exp))} spent</div>` +
        '<div class="cf-sub">No income logged this month yet.</div>' +
        '<div class="cf-bar" aria-hidden="true"><i class="e" style="flex:1"></i></div>' +
        '<button type="button" class="btn soft block cf-cta" data-act="log-income">Collect income</button>';
      return;
    }
    const net = inc - exp;
    setSum(privacy ? "Tap to view" : "Net " + signedRm(net));
    // Three-part composition: what's kept (savings) + fixed/variable bills + everyday spending.
    const expRows = cfRows.filter(r => !isTransfer(r) && !isIncome(r));
    const billsExp = sumOf(expRows.filter(billRow));
    const dailyExp = Math.max(0, exp - billsExp);
    const savings = Math.max(0, net);
    const kept = net > 0 ? `Kept ${Math.round(net / inc * 100)}% of income` : "Spending is more than the income logged so far";
    const byLine = net === 0 ? "" : ` by <span class="cf-net">${esc(rmv(Math.abs(net)))}</span>`;
    const segTotal = savings + billsExp + dailyExp;
    const segs = [];
    if (savings > 0) segs.push('<i class="i" style="flex:' + savings + '"></i>');
    if (billsExp > 0) segs.push('<i class="b" style="flex:' + billsExp + '"></i>');
    if (dailyExp > 0) segs.push('<i class="e" style="flex:' + dailyExp + '"></i>');
    const pc = n => segTotal > 0 ? Math.round(n / segTotal * 100) : 0;
    const aria = "Savings " + pc(savings) + "%, bills " + pc(billsExp) + "%, daily spend " + pc(dailyExp) + "%";
    body.innerHTML =
      `<div class="cf-head ${net >= 0 ? "pos" : "neg"}">${net > 0 ? "You're ahead" : net < 0 ? "You're behind" : "You're breaking even"}${byLine}</div>` +
      `<div class="cf-sub">${esc(kept)}</div>` +
      `<div class="cf-stats"><div class="cf-stat inc"><div class="cf-k">Income received</div><div class="cf-v">${esc(rmv(inc))}</div></div>` +
      `<div class="cf-stat exp"><div class="cf-k">Expenses paid</div><div class="cf-v">${esc(rmv(exp))}</div></div></div>` +
      `<div class="cf-bar${animate ? " cf-anim" : ""}" role="img" aria-label="${esc(aria)}">${segs.join("")}</div>` +
      `<div class="cf-legend" aria-hidden="true"><span><i class="s"></i>Savings</span><span><i class="b"></i>Bills</span><span><i class="e"></i>Daily spend</span></div>` +
      '<details class="cf-info"><summary>What\'s counted?</summary><div>Expenses include bills and periodic payments. Transfers are not counted.</div></details>';
  }

  // Last four calendar months, loaded on demand when the card is opened.
  let trend = { rows: [], ts: 0, loading: false, error: "", open: false, sel: -1, animate: false };
  async function loadTrend() {
    const today = todayISO();
    trend.loading = true;
    trend.error = "";
    renderTrend();
    try {
      const res = await api("getExpensesInRange", { start: D.addMonths(D.monthStart(today), -3), end: today });
      trend.rows = res.rows || [];
      trend.ts = Date.now();
      trend.sel = -1;
    } catch (e) {
      if (handleAuth(e)) return;
      trend.error = e.code === "network" && !navigator.onLine ? "You're offline." : "Couldn't load your trends.";
    }
    trend.loading = false;
    renderTrend();
  }

  function niceMax(v) {
    if (v <= 0) return 100;
    const p = Math.pow(10, Math.floor(Math.log10(v))), f = v / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
  }
  const kfmt = n => (n >= 1000 ? (n / 1000).toFixed(n % 1000 ? 1 : 0).replace(/\.0$/, "") + "k" : String(Math.round(n)));

  function trendMonths() {
    const today = todayISO(), cur = D.monthStart(today);
    return [-3, -2, -1, 0].map(k => {
      const start = D.addMonths(cur, k), end = D.monthEnd(start);
      const rows = trend.rows.filter(r => r.date >= start && r.date <= end);
      const c = cashOf(rows);
      return { start: start, short: monthShort(start), name: fmtD(start, { month: "long" }), inc: c.inc, exp: c.exp, net: c.inc - c.exp, n: rows.length, partial: k === 0 };
    });
  }

  function renderTrend() {
    const box = $("trendBody");
    if (!box) return;
    if (trend.loading && !trend.ts) { box.innerHTML = SKELETON; return; }
    if (trend.error) { trend.animate = false; box.innerHTML = `<div class="empty">${esc(trend.error)}</div>`; return; }
    const ms = trendMonths();
    if (ms.filter(m => m.n > 0).length < 2) {
      trend.animate = false;
      box.innerHTML = '<div class="empty">Your trends appear after your second month of entries.</div>';
      return;
    }
    const animate = trend.animate && dashMotionAllowed_();
    trend.animate = false;
    const sel = trend.sel >= 0 ? trend.sel : ms.length - 1;
    const W = 320, H = 170, L = 34, T = 8, PH = 118, gw = (W - L) / ms.length, bw = Math.min(26, gw * 0.34);
    const max = niceMax(Math.max(...ms.map(m => Math.max(m.inc, m.exp))));
    const y = v => T + PH - (v / max) * PH;
    let g = [0, 0.5, 1].map(f => `<line class="tr-grid" x1="${L}" x2="${W}" y1="${y(max * f)}" y2="${y(max * f)}"/><text x="${L - 4}" y="${y(max * f) + 3}" text-anchor="end">${privacy ? "" : esc(kfmt(max * f))}</text>`).join("");
    ms.forEach((m, i) => {
      const cx = L + gw * i + gw / 2, p = m.partial ? " partial" : "";
      const di = animate ? ` style="--d:${i * 70}ms"` : "";
      const de = animate ? ` style="--d:${i * 70 + 45}ms"` : "";
      g += `<g data-i="${i}">${i === sel ? `<rect class="tr-sel" x="${cx - gw / 2 + 2}" y="${T - 4}" width="${gw - 4}" height="${PH + 40}" rx="8"/>` : ""}` +
        `<rect class="tr-inc${p}"${di} x="${cx - bw - 1}" y="${y(m.inc)}" width="${bw}" height="${Math.max(0, T + PH - y(m.inc))}" rx="4"/>` +
        `<rect class="tr-exp${p}"${de} x="${cx + 1}" y="${y(m.exp)}" width="${bw}" height="${Math.max(0, T + PH - y(m.exp))}" rx="4"/>` +
        `<text class="tr-mon" x="${cx}" y="${T + PH + 15}" text-anchor="middle">${esc(m.short)}${m.partial ? "*" : ""}</text>` +
        `<text x="${cx}" y="${T + PH + 28}" text-anchor="middle">${m.n ? (privacy ? "•••" : esc(kfmt(Math.abs(m.net))) + (m.net < 0 ? " over" : " kept")) : "–"}</text></g>`;
    });
    const m = ms[sel];
    const read = `${esc(m.name)}${m.partial ? " (so far)" : ""} · Income ${esc(rmv(m.inc))} · Spent ${esc(rmv(m.exp))} · ${m.net >= 0 ? "Kept " + esc(rmv(m.net)) : "Over by " + esc(rmv(-m.net))}`;

    const done = ms.filter(x => !x.partial && x.n > 0), ins = [];
    if (done.length >= 2) {
      const a = done[done.length - 1], b = done[done.length - 2];
      const di = a.inc - b.inc, de = a.exp - b.exp;
      if (Math.abs(di) >= 0.5) ins.push(`Income ${di > 0 ? "up" : "down"} ${rmv(Math.abs(di))} in ${a.name} vs ${b.name}.`);
      if (Math.abs(de) >= 0.5) ins.push(`Spending ${de > 0 ? "up" : "down"} ${rmv(Math.abs(de))} in ${a.name} vs ${b.name}.`);
      ins.push(a.net >= 0 ? `You kept ${rmv(a.net)} in ${a.name} (${rmv(b.net)} in ${b.name}).` : `You spent ${rmv(-a.net)} more than you earned in ${a.name}.`);
    }
    box.innerHTML =
      `<svg class="tr-svg${animate ? " tr-anim" : ""}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Income and expenses for the last four months">${g}</svg>` +
      '<div class="tr-legend"><span><i style="background:var(--inc)"></i>Income</span><span><i style="background:var(--exp)"></i>Expenses</span></div>' +
      `<div class="tr-read">${read}</div>` +
      (ins.length ? "<ul class=\"tr-ins\">" + ins.slice(0, 3).map(t => `<li>${esc(t)}</li>`).join("") + "</ul>" : "") +
      (ms[ms.length - 1].n ? '<div class="cf-note">* This month so far. Complete months are used for the comparison above. Tap a month for its figures.</div>' : "");
  }

  function toggleTrend() {
    if (dashCollapsed_("cash")) { // trends live inside the cash flow card: reveal it first
      dashUi = Object.assign({}, dashUi, { cash: false });
      save(DASHUI_KEY, dashUi);
      applyDashCollapse_();
    }
    trend.open = !trend.open;
    $("trendCard").hidden = !trend.open;
    const b = $("trendToggle");
    b.textContent = trend.open ? "Hide trends ‹" : "Monthly trends ›";
    b.setAttribute("aria-expanded", trend.open);
    if (trend.open) {
      trend.animate = true;
      if (!trend.ts || Date.now() - trend.ts > 60000) loadTrend(); else renderTrend();
    }
  }

  // Color palette for the compact category-share bar shown while the card is collapsed.
  const CAT_DIST_COLORS = ["#22d3ee", "#8b5cf6", "#f472b6", "#f59e0b", "#34d399", "#60a5fa", "#fb7185", "#a78bfa", "#2dd4bf", "#fbbf24"];

  // Current vs previous period: monthly bills (Fixed & Variable) get their own expandable group bar
  // showing each bill category inside; remaining categories show top 5 plus a tappable Other row.
  function renderCategories(animate) {
    const box = $("categoryBreakdown"), legend = $("cmpLegend"), insight = $("insight");
    const cur = currentRows.filter(counts), prv = prevRows.filter(counts);
    if (!cur.length && !prv.length) {
      box.innerHTML = '<div class="empty">No spending logged in this period.</div>';
      legend.innerHTML = "";
      insight.hidden = true;
      otherCats = [];
      const sumEmpty = $("catSum");
      if (sumEmpty) sumEmpty.textContent = "";
      const distEmpty = $("catDist");
      if (distEmpty) { distEmpty.innerHTML = ""; distEmpty.hidden = true; }
      return;
    }
    const curBills = cur.filter(billRow), prvBills = prv.filter(billRow);
    const curRest = cur.filter(r => !billRow(r)), prvRest = prv.filter(r => !billRow(r));
    const by = rows => rows.reduce((m, r) => { m[r.category] = (m[r.category] || 0) + r.amount; return m; }, {});
    const cm = by(curRest), pm = by(prvRest), hasPrev = prv.length > 0;
    const bcm = by(curBills), bpm = by(prvBills);
    const billItems = Object.keys(Object.assign({}, bcm, bpm)).map(c => ({ c: c, cur: bcm[c] || 0, prev: bpm[c] || 0 }))
      .sort((a, b) => b.cur - a.cur || b.prev - a.prev);
    const items = Object.keys(Object.assign({}, cm, pm)).map(c => ({ c: c, cur: cm[c] || 0, prev: pm[c] || 0 }))
      .sort((a, b) => b.cur - a.cur || b.prev - a.prev);
    const billCur = sumOf(curBills), billPrev = sumOf(prvBills);
    const hasBills = billItems.length > 0;
    const billCatFilter = activeCat.indexOf("__billcat__:") === 0 ? activeCat.slice("__billcat__:".length) : "";
    if (activeCat === "__bills__" && !hasBills) activeCat = "";
    if (billCatFilter && !billItems.some(i => i.c === billCatFilter)) activeCat = "";
    if (activeCat && activeCat !== "__bills__" && activeCat !== "__other__" && activeCat.indexOf("__billcat__:") !== 0 && !items.some(i => i.c === activeCat)) activeCat = "";
    let catRows = items.slice(0, 5), rest = items.slice(5);
    if (activeCat && activeCat !== "__bills__" && activeCat !== "__other__" && activeCat.indexOf("__billcat__:") !== 0 && !catRows.some(i => i.c === activeCat)) { // keep a filtered category visible
      const x = rest.find(i => i.c === activeCat);
      if (x) { catRows.push(x); rest = rest.filter(i => i !== x); }
    }
    otherCats = rest.map(i => i.c);
    if (activeCat === "__other__" && !otherCats.length) activeCat = "";
    const rows = [];
    if (hasBills) {
      rows.push({ key: "__bills__", label: "Bills", kind: "bills", cur: billCur, prev: billPrev, count: curBills.length, toggle: true });
      if (billsExpanded) {
        billItems.forEach(it => rows.push({ key: "__billcat__:" + it.c, label: it.c, kind: "billsub", cur: it.cur, prev: it.prev }));
      }
    }
    catRows.forEach(i => rows.push({ key: i.c, label: i.c, cur: i.cur, prev: i.prev }));
    if (rest.length) rows.push({ key: "__other__", label: "Other (" + rest.length + ")", kind: "other", cur: sumOf(rest.map(i => ({ amount: i.cur }))), prev: sumOf(rest.map(i => ({ amount: i.prev }))) });
    const max = Math.max(1, ...rows.map(i => Math.max(i.cur, hasPrev ? i.prev : 0)));

    // Collapsed card: labelled one-line summary + the colour share strip underneath.
    const distParts = rows.filter(i => i.cur > 0 && i.kind !== "billsub");
    const sumEl = $("catSum");
    if (sumEl) {
      const parts = distParts.slice().sort((a, b) => b.cur - a.cur);
      const top = parts.slice(0, 2).map(i => i.label + " " + rm(i.cur));
      if (!top.length) sumEl.textContent = "";
      else sumEl.textContent = top.join(" · ") + (parts.length > 2 ? " · +" + (parts.length - 2) + " more" : "");
    }
    const distEl = $("catDist");
    if (distEl) {
      const tot = distParts.reduce((s, i) => s + i.cur, 0);
      if (!tot) { distEl.innerHTML = ""; distEl.hidden = true; }
      else {
        distEl.innerHTML = distParts.map((i, idx) => {
          const pct = i.cur / tot * 100;
          return '<i style="width:' + pct.toFixed(2) + '%;background:' + CAT_DIST_COLORS[idx % CAT_DIST_COLORS.length] + '" title="' + esc(i.label + " · " + Math.round(pct) + "% · " + rm(i.cur)) + '"></i>';
        }).join("");
        distEl.hidden = false;
        distEl.setAttribute("aria-label", "Spending share: " + distParts.map(i => i.label + " " + Math.round(i.cur / tot * 100) + "%").join(", "));
      }
    }

    legend.innerHTML = hasPrev ? `<span><i class="l-cur"></i>${esc(P.curLegend)}</span><span><i class="l-prev"></i>${esc(P.prevLegend)}</span>` : ""; // a legend only helps when there are two series
    box.innerHTML = rows.map((i, idx) => {
      const d = i.cur - i.prev;
      let delta = "";
      if (hasPrev) {
        if (!i.prev && i.cur) delta = '<span class="cat-delta new">new</span>';
        else if (Math.abs(d) < 0.005) delta = '<span class="cat-delta flat">no change</span>';
        else delta = `<span class="cat-delta ${d < 0 ? "down" : "up"}">${fmtDelta(d)} (${fmtPct(d / i.prev * 100)})</span>`;
      }
      const isBills = i.kind === "bills", isSub = i.kind === "billsub";
      const nameHtml = esc(i.label);
      const pillHtml = isBills ? '<span class="cat-expand-pill" aria-hidden="true"><span class="cat-chev">▸</span>' + (billsExpanded ? "Hide breakdown" : "Show breakdown") + '</span>' : "";
      const cls = "cat-row" + (i.kind ? " cat-" + i.kind : "") + (isBills && billsExpanded ? " expanded" : "") + (i.key === activeCat ? " active" : "") + (animate ? " cmp-anim" : "");
      const title = isBills ? (billsExpanded ? "Collapse bill categories" : "Expand to see each bill category")
        : isSub ? "Tap to show this bill category's entries"
        : i.kind === "other" ? "Tap to show the remaining categories' entries" : "Tap to filter entries";
      return `
        <div class="${cls}" data-cat="${esc(i.key)}"${isBills ? ' data-bills-toggle="1" aria-expanded="' + (billsExpanded ? "true" : "false") + '"' : ""}${animate ? ` style="--d:${idx * 45}ms"` : ""} title="${esc(title)}">
          <div class="cat-top"><span class="cat-name">${nameHtml}</span>${pillHtml}${delta}</div>
          <div class="cmp-line cur"><div class="bar-bg cmp-track"><div class="cmp-bar cur" style="width:${(i.cur / max) * 100}%"></div></div><span class="cmp-amt">${rm(i.cur)}</span></div>
          ${hasPrev ? `<div class="cmp-line prev"><div class="bar-bg cmp-track"><div class="cmp-bar prev" style="width:${(i.prev / max) * 100}%"></div></div><span class="cmp-amt">${rm(i.prev)}</span></div>` : ""}
        </div>`;
    }).join("");

    // one-line takeaway
    const curTotal = sumOf(cur), prevTotal = sumOf(prv), d = curTotal - prevTotal;
    let text;
    if (!hasPrev) { insight.hidden = true; return; } // nothing to compare with: no takeaway line
    else if (Math.abs(d) / prevTotal < 0.005) text = "Spending is about the same as " + P.prevName + ".";
    else {
      const driver = items.filter(i => (d < 0 ? i.cur - i.prev < 0 : i.cur - i.prev > 0))
        .sort((a, b) => Math.abs(b.cur - b.prev) - Math.abs(a.cur - a.prev))[0];
      text = "Spend is " + (d < 0 ? "down " : "up ") + rm(Math.abs(d)) + (P.toDate ? " so far" : "") +
        (driver ? ", driven by " + (d < 0 ? "lower " : "higher ") + driver.c + " (" + fmtDelta(driver.cur - driver.prev) + ")." : ".");
    }
    insight.hidden = false;
    insight.textContent = "💡 " + text;
  }
  function dashCatClick_(row) {
    if (!row) return;
    if (row.dataset.billsToggle) {
      if (billsExpanded) {
        billsExpanded = false;
        if (activeCat === "__bills__" || activeCat.indexOf("__billcat__:") === 0) activeCat = "";
      } else {
        billsExpanded = true;
        activeCat = "__bills__";
      }
    } else {
      const key = row.dataset.cat;
      if (!key) return;
      activeCat = activeCat === key ? "" : key;
      if (activeCat.indexOf("__billcat__:") === 0) billsExpanded = true;
    }
    renderCategories();
    renderEntries();
  }

  function renderEntries() {
    if (typeof entrySwipeReset_ === "function") entrySwipeReset_();
    const listBox = $("txList"), info = $("entryInfo"), seg = $("entryScopeSeg"), receiptChip = $("entryReceiptFilter");
    // Entries is the full diary for the selected period (bills and periodic items included too).
    const base = currentRows.slice();
    // Quick category filter chips: the period's top spending categories (+ All).
    const chipBox = $("entryCatChips");
    if (chipBox) {
      const byCat = {};
      let billsTot = 0;
      currentRows.filter(counts).forEach(r => {
        if (billRow(r)) billsTot += r.amount;
        else byCat[r.category] = (byCat[r.category] || 0) + r.amount;
      });
      let chips = Object.keys(byCat).map(c => ({ key: c, label: c, amt: byCat[c] }));
      if (billsTot > 0) chips.push({ key: "__bills__", label: "Bills", amt: billsTot });
      if (activeCat && activeCat.indexOf("__billcat__:") !== 0 && activeCat !== "__other__" && !chips.some(x => x.key === activeCat)) {
        chips.push({ key: activeCat, label: activeCat === "__bills__" ? "Bills" : activeCat, amt: 0 });
      }
      chips.sort((a, b) => b.amt - a.amt);
      chips = chips.slice(0, 5);
      if (chips.length && base.length) {
        chipBox.innerHTML = '<button type="button" class="chip' + (!activeCat ? " on" : "") + '" data-entry-cat="" aria-pressed="' + (!activeCat ? "true" : "false") + '">All</button>' +
          chips.map(x => '<button type="button" class="chip' + (activeCat === x.key ? " on" : "") + '" data-entry-cat="' + esc(x.key) + '" aria-pressed="' + (activeCat === x.key ? "true" : "false") + '">' + esc(x.label) + '</button>').join("");
        chipBox.hidden = false;
      } else {
        chipBox.innerHTML = "";
        chipBox.hidden = true;
      }
    }
    const today = todayISO();
    const includesToday = !!P && today >= P.curEff.start && today <= P.curEff.end;
    const receiptOnly = entryReceiptOnly && receiptMode();
    const filtered = !!(activeCat || receiptOnly);
    if (receiptChip) {
      receiptChip.hidden = !receiptMode();
      receiptChip.classList.toggle("on", receiptOnly);
      receiptChip.setAttribute("aria-pressed", receiptOnly ? "true" : "false");
      const receiptWrap = receiptChip.closest(".entry-search");
      if (receiptWrap) receiptWrap.hidden = receiptChip.hidden;
    }
    // Picking a category or the receipt chip always looks across the whole selected period.
    const scope = (filtered || !includesToday) ? "period" : entryScope;
    if (!base.length) {
      seg.hidden = true;
      info.hidden = true;
      listBox.innerHTML = '<div class="empty">No entries found in this period.</div>';
      return;
    }
    const billCatFilter = activeCat.indexOf("__billcat__:") === 0 ? activeCat.slice("__billcat__:".length) : "";
    const matching = base
      .filter(r => {
        if (!activeCat) return true;
        if (activeCat === "__bills__") return billRow(r);
        if (billCatFilter) return billRow(r) && r.category === billCatFilter;
        if (activeCat === "__other__") return otherCats.indexOf(r.category) !== -1;
        return r.category === activeCat;
      })
      .filter(r => !receiptOnly || !!r.receipt);
    // Newest day first; within a day the newest logged entry first (Logged At desc, then Sheet row desc).
    const entrySort_ = (a, b) => {
      const dc = b.date.localeCompare(a.date);
      if (dc) return dc;
      const ta = a.loggedAt || "", tb = b.loggedAt || "";
      if (ta && tb && ta !== tb) return tb.localeCompare(ta);
      const ra = a.row == null ? Infinity : a.row;
      const rb = b.row == null ? Infinity : b.row;
      if (ra !== rb) return rb - ra;
      if (ta !== tb) return ta ? -1 : 1;
      return 0;
    };
    const list = (scope === "today" ? matching.filter(r => r.date === today) : matching).sort(entrySort_);
    const sum = list.filter(r => !isTransfer(r) && !isIncome(r)).reduce((s, r) => s + r.amount, 0);

    seg.hidden = !includesToday;
    seg.querySelectorAll("button").forEach(b => {
      b.classList.toggle("on", b.dataset.entryScope === scope);
      b.disabled = filtered && b.dataset.entryScope === "today";
    });

    // Day headers already show each day's count and total, so this line only appears while filtering.
    info.hidden = !filtered;
    info.innerHTML = filtered ? `<span class="fi-text">${list.length} of ${base.length} · <span class="nowrap">${esc(rm(sum))}</span></span><a href="#" data-clear="1">Clear</a>` : "";

    if (!list.length) {
      if (scope === "today") {
        listBox.innerHTML = `<div class="empty">No entries today yet.<div><button type="button" class="link-btn" data-show-period="1">Show all entries in ${esc(P.title)}</button></div></div>`;
      } else {
        listBox.innerHTML = '<div class="empty">No entries match this filter.</div>';
      }
      return;
    }

    // Group by date; newest day open, older days collapsed unless the user expands them or a filter is active.
    const groups = [];
    list.forEach(r => {
      const g = groups[groups.length - 1];
      if (g && g.date === r.date) g.rows.push(r);
      else groups.push({ date: r.date, rows: [r] });
    });
    const yesterday = D.add(today, -1);
    const dayLabel = d => d === today ? "Today" : d === yesterday ? "Yesterday"
      : fmtD(d, { weekday: "short" }) + ", " + fmtDMY(d);
    listBox.innerHTML = groups.map((g, idx) => {
      const open = Object.prototype.hasOwnProperty.call(dayState, g.date) ? dayState[g.date] : (filtered || idx === 0);
      const gSum = g.rows.filter(r => !isTransfer(r) && !isIncome(r)).reduce((s, r) => s + r.amount, 0);
      return `
        <section class="tx-day">
          <button type="button" class="tx-day-head" data-day-toggle="${esc(g.date)}" aria-expanded="${open}">
            <span class="tx-day-name">${esc(dayLabel(g.date))}</span>
            <span class="tx-day-meta">${g.rows.length} ${g.rows.length === 1 ? "entry" : "entries"} · ${rm(gSum)}</span>
            <span class="tx-day-chev" aria-hidden="true">▾</span>
          </button>
          <div class="tx-day-body"${open ? "" : " hidden"}>${g.rows.map(r => txRowHtml(r, true)).join("")}</div>
        </section>`;
    }).join("");
  }

  function clearEntryFilters() {
    activeCat = "";
    entryReceiptOnly = false;
    renderCategories();
    renderEntries();
  }
