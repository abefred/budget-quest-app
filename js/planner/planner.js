"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// planner.js — Badjet Planner: checklist lists (shopping, packing, to-do, Hutang, Grudge, custom).
// Lists live in two Google Sheets tabs (Lists / List Items) via getLists / saveList / deleteList;
// localStorage caches them for instant/offline use and queues pending writes. Priced ticked items
// collect in a Ready-to-log tray and are written through the app's normal expense offline queue
// (editable amounts, linked Entry ID back on the item for history).
(function () {
  const KIND = {
    shopping:  { label: "Shopping",  ico: "🛒", pill: "gold", row: "gold", save: "expense" },
    wishlist:  { label: "Wishlist",  ico: "🎁", pill: "gold", row: "gold", save: "expense" },
    packing:   { label: "Packing",   ico: "🧳", pill: "cyan", row: "trip", save: "expense" },
    itinerary: { label: "Itinerary", ico: "🎒", pill: "cyan", row: "trip", save: "expense" },
    todo:      { label: "To-do",     ico: "✅", pill: "violet", row: "todo", save: "none" },
    hutang:    { label: "Hutang",    ico: "💸", pill: "green", row: "green", save: "income" },
    grudge:    { label: "Grudge",    ico: "😤", pill: "rose", row: "rose", save: "none" },
    custom:    { label: "List",      ico: "📝", pill: "cyan", row: "", save: "expense" }
  };
  const KIND_ORDER = ["shopping", "wishlist", "packing", "itinerary", "todo", "hutang", "grudge", "custom"];
  // Group-by-category is hidden from the UI for now (manual sections only); flip to true to bring the chip back.
  const SHOW_GROUP_BY_CATEGORY = false;
  // Icon picker: each emoji carries the list behaviour (Shopping/Packing → expense, Hutang → income,
  // To-do/Grudge → no logging; extra emojis behave like a plain List).
  const ICON_CHOICES = [
    { e: "📝", kind: "custom", name: "List" },
    { e: "🛒", kind: "shopping", name: "Shopping" },
    { e: "🎁", kind: "wishlist", name: "Wishlist" },
    { e: "🧳", kind: "packing", name: "Packing" },
    { e: "✅", kind: "todo", name: "To-do" },
    { e: "💸", kind: "hutang", name: "Hutang" },
    { e: "😤", kind: "grudge", name: "Grudge" },
    { e: "📋", kind: "custom", name: "Checklist" },
    { e: "🎉", kind: "custom", name: "Event" },
    { e: "🍽️", kind: "custom", name: "Food" },
    { e: "🏠", kind: "custom", name: "Home" },
    { e: "🎓", kind: "custom", name: "School" },
    { e: "🎒", kind: "itinerary", name: "Itinerary" },
    { e: "🛠️", kind: "custom", name: "Projects" },
    { e: "💼", kind: "custom", name: "Work" }
  ];
  const choiceFor = e => ICON_CHOICES.find(c => c.e === e) || ICON_CHOICES[0];
  // Legacy "Trip" lists were saved as kind=packing with the 🎒 icon; treat them as itineraries.
  const isLegacyTrip_ = l => !!(l && l.kind === "packing" && l.icon === "🎒");
  const kindKeyOf_ = l => isLegacyTrip_(l) ? "itinerary" : (l && KIND[l.kind] ? l.kind : "shopping");
  const kindOf = l => (isLegacyTrip_(l) ? KIND.itinerary : (KIND[l && l.kind] || KIND.shopping));
  const saveDir = l => kindOf(l).save;
  // Heading for the list's open (not yet bought/done) items, e.g. "To buy" / "Outstanding".
  function openLabelOf_(l) {
    const k = kindKeyOf_(l);
    return k === "shopping" || k === "wishlist" ? "To buy" : k === "packing" ? "To pack" : k === "itinerary" ? "Itinerary" : k === "hutang" ? "Outstanding" : k === "grudge" ? "People" : "Open";
  }
  // Pastel list color tokens (stored on the list as a token, styled per theme in CSS).
  const LIST_COLORS = [
    { id: "", name: "No color" },
    { id: "mint", name: "Mint" },
    { id: "sky", name: "Sky" },
    { id: "lilac", name: "Lilac" },
    { id: "peach", name: "Peach" },
    { id: "butter", name: "Butter" },
    { id: "rose", name: "Rose" }
  ];
  const VALID_COLORS = LIST_COLORS.map(c => c.id).filter(Boolean);
  const colorId_ = l => (l && VALID_COLORS.indexOf(l.color) !== -1) ? l.color : "";

  // Single monochrome inline SVG icon grammar (UI_STYLEGUIDE.md · icon-guard).
  const ICON_PATHS = {
    plus: '<path d="M12 5v14M5 12h14"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    edit: '<path d="M4 20h4L18.5 9.5a2.12 2.12 0 0 0-3-3L5 17v3z"/><path d="M13.5 6.5l4 4"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/>',
    trash: '<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l.9 12.2A1.6 1.6 0 0 0 9 20.8h6a1.6 1.6 0 0 0 1.6-1.6L17.5 7M10 11v6M14 11v6"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    calc: '<rect x="4.5" y="3" width="15" height="18" rx="2.5"/><path d="M8 7.5h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01"/>',
    chevron: '<path d="M6 9l6 6 6-6"/>',
    chevronUp: '<path d="M6 15l6-6 6 6"/>',
    star: '<path d="M12 3.6l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 17l-5.2 2.8 1-5.9L3.5 9.8l5.9-.8z"/>',
    folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h4.2l2 2.2h6.8a2 2 0 0 1 2 2v8.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
    tag: '<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.2"/>',
    unlog: '<path d="M9 14l-4-4 4-4"/><path d="M5 10h9a5 5 0 0 1 0 10h-2"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'
  };
  function ico_(name) {
    return '<svg class="pl-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (ICON_PATHS[name] || "") + '</svg>';
  }

  let lists = [];
  let pending = [];
  let activeId = null;
  let editingNew = false;
  let busy = false;
  let inited = false;
  let emojiOpen = false;
  let editMode = false;   // existing list: header (icon/title/date) + delete controls editable only after Edit
  let addOpen = false;    // existing list: Add item form revealed by its button
  let editItemId = null;  // existing list: id of the open item currently being edited inline
  let renderedEditItemId = null; // editItemId from the previous render, so open/close can scroll the right element into view
  let renderedActiveId = null;   // activeId from the previous render (drives the list expand animation)
  let pendingOpenAnim = null;    // { id, fromH } captured when a list card was clicked, consumed by the next render
  let activeRowH = 0;            // height of the list card the open editor replaced (collapse animation target)
  let plCollapsing = false;      // a collapse animation is in flight
  let secAnim = null;            // active in-list section collapse/expand animation token
  let newDraft = null;
  let swipedId = null;      // existing list: item row currently swiped open (tray revealed)
  let suppressClickUntil = 0; // swallow the synthetic click that follows a swipe or drag gesture
  let rowGesture = null;    // in-progress row swipe / long-press / vertical drag reorder
  let secGesture = null;    // in-progress section-header long-press drag (reorders whole sections)
  let catalogOpen = false;  // Add item: "Common items" offline catalogue panel is showing
  let onlineState = null;   // Add item: { q, loading, results, error } for the online product lookup
  let onlineReqSeq = 0;     // guards against stale online responses overwriting a newer search
  let plannerUi = null;     // device-local view prefs (collapsed kind groups, per-list "Group by category")
  function ui_() {
    if (plannerUi && typeof plannerUi === "object") return plannerUi;
    plannerUi = load("bq.plannerUi", {}) || {};
    if (!plannerUi.collapsedKinds || typeof plannerUi.collapsedKinds !== "object") plannerUi.collapsedKinds = {};
    if (!plannerUi.groupByCat || typeof plannerUi.groupByCat !== "object") plannerUi.groupByCat = {};
    if (!plannerUi.sectionCollapsed || typeof plannerUi.sectionCollapsed !== "object") plannerUi.sectionCollapsed = {};
    if (!plannerUi.activeSection || typeof plannerUi.activeSection !== "object") plannerUi.activeSection = {};
    return plannerUi;
  }
  function persistUi_() { save("bq.plannerUi", plannerUi || {}); }

  const byId = id => lists.find(l => l.id === id) || null;
  const isIso = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
  function fmtListDate(l) {
    const f = s => {
      if (!isIso(s)) return "";
      const p = s.split("-").map(Number);
      return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString("en-MY", { day: "numeric", month: "short" });
    };
    if (l.start && l.end && l.end !== l.start) return f(l.start) + " – " + f(l.end);
    return l.start ? f(l.start) : "";
  }
  function persist() { save(K.lists, lists); }
  function persistQ() { save(K.listsQ, pending); }
  function plannerDirty() { return pending.length > 0; }

  function localSave(list, opts) {
    const o = opts || {};
    const idx = lists.findIndex(l => l.id === list.id);
    if (isLegacyTrip_(list)) list.kind = "itinerary"; // migrate old 🎒 Trip packing lists on first save
    list.updatedAt = new Date().toISOString();
    if (idx >= 0) lists[idx] = list; else lists.push(list);
    pending = pending.filter(p => p.listId !== list.id);
    pending.push({ op: "save", listId: list.id, list: JSON.parse(JSON.stringify(list)) });
    persist(); persistQ();
    if (!o.silent && !o.noSheet) renderPlanner_();
    scheduleSync_();
  }
  function localDelete(id) {
    lists = lists.filter(l => l.id !== id);
    pending = pending.filter(p => p.listId !== id);
    pending.push({ op: "delete", listId: id });
    persist(); persistQ();
    if (activeId === id) { activeId = null; editingNew = false; }
    renderPlanner_();
    scheduleSync_();
  }
  const SYNC_IDLE_MS = 1200;   // wait for a pause in editing before sending the list save
  const PULL_MIN_MS = 60 * 1000; // opening the Planner tab reuses a recent pull instead of calling getLists
  let syncTimer = 0;
  let lastPullAt = 0;
  let syncAgain = false, syncPullAgain = false, activePull = false;
  function scheduleSync_() {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => { plannerSync_(false); }, SYNC_IDLE_MS);
  }
  // Pending edits are persisted in localStorage; flushing when the page is hidden/closed just
  // sends them sooner (a request cut short by the OS stays queued and retries next launch).
  function initPlannerSyncFlush_() {
    const flush = () => {
      if (!pending.length) return;
      clearTimeout(syncTimer);
      plannerSync_(false);
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
  }
  // pull: true = pull now, false = push pending only, "auto" = pull only if the last pull is stale.
  async function plannerSync_(pull) {
    if (!cfg) return;
    if (busy) {
      syncAgain = true;
      // A pull already in flight covers this request; "auto" never queues an extra pull.
      if (pull === true && !activePull) syncPullAgain = true;
      return;
    }
    busy = true;
    try {
      while (pending.length) {
        const op = pending[0];
        let res;
        if (op.op === "delete") res = await api("deleteList", { listId: op.listId }, undefined, { quiet: true });
        else res = await api("saveList", { list: op.list }, undefined, { quiet: true });
        // Remove exactly the op that was sent: an edit made while the request was in flight replaced
        // it in `pending` with a newer snapshot, and that newer snapshot must stay queued.
        pending = pending.filter(p => p !== op);
        persistQ();
        if (res && res.ok === false) {
          if (res.message) toast("⚠️ " + esc(res.message), { ms: 4000 });
          continue;
        }
        if (op.op === "save" && res && res.list) {
          const cur = byId(op.listId);
          // Only take the server's revision/timestamps when no newer edit is waiting.
          if (cur && !pending.some(p => p.listId === op.listId)) {
            cur.revision = res.list.revision;
            persist();
          }
        }
      }
      const doPull = pull === true || (pull === "auto" && Date.now() - lastPullAt > PULL_MIN_MS);
      if (doPull) {
        activePull = true;
        let res;
        try { res = await api("getLists", undefined, undefined, { quiet: true }); }
        finally { activePull = false; }
        lastPullAt = Date.now();
        if (res && Array.isArray(res.lists) && !pending.length) {
          const fresh = JSON.stringify(res.lists);
          if (fresh !== JSON.stringify(lists)) {
            lists = res.lists;
            persist();
            renderPlanner_();
          }
        }
      }
    } catch (e) {
      if (typeof handleAuth === "function") handleAuth(e);
      // network/offline: keep the local cache + pending queue; it retries on the next refresh/tap
    } finally {
      busy = false;
      if (syncAgain) {
        const p = syncPullAgain;
        syncAgain = false; syncPullAgain = false;
        plannerSync_(p ? true : false);
      }
    }
  }
  function plannerInit_() {
    if (inited) return;
    inited = true;
    lists = load(K.lists, []) || [];
    pending = load(K.listsQ, []) || [];
    if (!Array.isArray(lists)) lists = [];
    if (!Array.isArray(pending)) pending = [];
    initPlannerSyncFlush_();
    initDelLoggedModal_();
    const newBtn = $("plannerNewBtn");
    if (newBtn) newBtn.addEventListener("click", openNewList_);
    const card = $("plannerCard");
    if (card) card.addEventListener("click", e => {
      const kt = e.target.closest("[data-pl-kind-toggle]");
      if (kt) {
        const k = kt.dataset.plKindToggle;
        const ui = ui_();
        const collapsing = !ui.collapsedKinds[k];
        if (collapsing && activeId) {
          const al = byId(activeId);
          if (al && (KIND[al.kind] ? al.kind : "shopping") === k) {
            activeId = null; editMode = false; addOpen = false; editItemId = null;
          }
        }
        ui.collapsedKinds[k] = collapsing;
        persistUi_();
        renderPlanner_();
        return;
      }
      const row = e.target.closest("[data-plist-open]");
      if (row) openListSheet_(row.dataset.plistOpen);
    });
    const listBox = $("plannerLists");
    if (listBox) {
      // Quick-clear ✕ keeps focus (and the phone keyboard) in its input.
      const keepClearFocus = e => {
        const c = e.target && e.target.closest ? e.target.closest("[data-pl-clear-field]") : null;
        if (c) e.preventDefault();
      };
      listBox.addEventListener("pointerdown", keepClearFocus);
      listBox.addEventListener("mousedown", keepClearFocus);
      listBox.addEventListener("click", onSheetClick_);
      listBox.addEventListener("submit", onSheetSubmit_);
      listBox.addEventListener("change", onSheetChange_);
      listBox.addEventListener("input", onSheetInput_);
      listBox.addEventListener("focusin", onSheetFocusIn_);
      listBox.addEventListener("focusout", onSheetFocusOut_);
      initRowGestures_(listBox);
      initSectionGestures_(listBox);
      // Keep the focused field above the phone keyboard: re-check once the keyboard has finished
      // sliding up (focusin timer) and whenever the visible viewport resizes/scrolls for the IME.
      let plKbTimer = 0;
      const plKbSoon = ms => { clearTimeout(plKbTimer); plKbTimer = setTimeout(keepPlannerFieldVisible_, ms); };
      listBox.addEventListener("focusin", e => {
        const t = e.target;
        if (!t || !/^(INPUT|TEXTAREA)$/.test(t.tagName)) return;
        if (/^(date|checkbox|radio|button|file)$/.test(t.type || "")) return;
        plKbSoon(320);
        setTimeout(keepPlannerFieldVisible_, 680); // second pass for taller layouts (suggestions, results)
      });
      if (window.visualViewport) {
        window.visualViewport.addEventListener("resize", () => plKbSoon(120));
        window.visualViewport.addEventListener("scroll", () => plKbSoon(140));
      }
    }
    renderPlanner_();
  }

  // ---------- Planner tab ----------
  function renderPlanner_() {
    const box = $("plannerLists"), card = $("plannerCard"), empty = $("plannerEmpty");
    if (!box) return;
    secAnim = null; // full re-render replaces any section wrapper mid-animation
    resetRowGestures_();
    if (activeId && !byId(activeId)) activeId = null;
    const visible = lists.filter(l => !l.isTemplate && !l.archived)
      .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
    const hasEditor = editingNew || !!activeId;
    if (card) card.hidden = !hasEditor && visible.length === 0;
    if (empty) empty.hidden = hasEditor || visible.length !== 0;
    const ui = ui_();
    const editorHtml_ = l => '<div class="pl-inline-editor" data-pl-editor="' + esc(l.id) + '" data-color="' + esc(colorId_(l)) + '">' + editorListHtml_(l) + '</div>';
    let html = "";
    if (editingNew) html += '<div class="pl-inline-editor" data-pl-editor="new" data-color="' + esc(colorId_(newDraft || {})) + '">' + editorNewHtml_() + '</div>';
    // Main page: group lists by kind (Shopping, Wishlist, Packing, ...) under collapsible headers.
    const effKind = l => kindKeyOf_(l);
    KIND_ORDER.forEach(k => {
      const items = visible.filter(l => effKind(l) === k);
      if (!items.length) return;
      const kd = KIND[k];
      const hasActive = !editingNew && items.some(l => l.id === activeId);
      const collapsed = !!ui.collapsedKinds[k] && !hasActive;
      html += '<section class="pl-kind-group" data-pl-kind-group="' + esc(k) + '">' +
        '<button type="button" class="pl-kind-head" data-pl-kind-toggle="' + esc(k) + '" aria-expanded="' + (collapsed ? "false" : "true") + '">' +
          '<span class="pl-kind-ico" aria-hidden="true">' + esc(kd.ico) + '</span>' +
          '<span class="pl-kind-label">' + esc(kd.label) + '</span>' +
          '<span class="pl-kind-count">' + items.length + (items.length === 1 ? " list" : " lists") + '</span>' +
          '<span class="pl-kind-chev" aria-hidden="true">▾</span>' +
        '</button>' +
        '<div class="pl-kind-body"' + (collapsed ? " hidden" : "") + '>' +
          items.map(l => (!editingNew && activeId === l.id) ? editorHtml_(l) : listRowHtml_(l)).join("") +
        '</div>' +
      '</section>';
    });
    box.innerHTML = html;
    renderCatalogPanel_();
    renderOnlinePanel_();
    syncEditCatOverflow_();
    const prevActive = renderedActiveId;
    renderedActiveId = activeId;
    if (pendingOpenAnim) {
      if (activeId && pendingOpenAnim.id === activeId && activeId !== prevActive) expandEditorFrom_(pendingOpenAnim.id, pendingOpenAnim.fromH);
      pendingOpenAnim = null;
    }
    // Scroll to the item that was just opened for editing (or back to its row once the form closes).
    const prevEditId = renderedEditItemId;
    renderedEditItemId = editItemId;
    if (editItemId && editItemId !== prevEditId) scrollEditItemIntoView_();
    else if (!editItemId && prevEditId) revealPlannerRow_(prevEditId);
  }
  // List totals: every item counts (open, ready, logged) and every priced item adds to the total.
  function listTotals_(l, liveId, liveAmt) {
    const items = Array.isArray(l.items) ? l.items : [];
    let sum = 0;
    items.forEach(it => {
      const amt = it.id === liveId ? (Number(liveAmt) || 0) : (Number(it.amount) || 0);
      if (amt > 0) sum += amt;
    });
    return { count: items.length, checked: items.filter(i => i.checked).length, sum: sum };
  }
  function listBudget_(l) { const b = Number(l && l.budget); return b > 0 ? b : 0; }
  function listOverBudget_(l, sum) {
    const budget = listBudget_(l);
    if (!budget) return false;
    const spent = sum != null ? Number(sum) : listTotals_(l).sum;
    return spent > budget;
  }
  function listSummaryText_(l, liveId, liveAmt) {
    const t = listTotals_(l, liveId, liveAmt);
    const budget = listBudget_(l);
    if (!t.count) return budget > 0 ? "0 items · " + rm(budget) + " budget" : "";
    let s = t.count + (t.count === 1 ? " item" : " items") + (t.sum > 0 ? " · " + rm(t.sum) + " total" : "");
    if (budget > 0) {
      const left = budget - t.sum;
      s += left >= 0 ? " · " + rm(left) + " left of " + rm(budget) : " · " + rm(-left) + " over budget";
    }
    return s;
  }
  function listRowHtml_(l) {
    const k = kindOf(l);
    const kk = kindKeyOf_(l);
    const items = Array.isArray(l.items) ? l.items : [];
    const total = items.length;
    const checked = items.filter(i => i.checked).length;
    const dir = k.save;
    const ready = readyItems_(l);
    const readySum = ready.reduce((s, i) => s + (Number(i.amount) || 0), 0);
    const loggedSum = items.filter(i => i.logged && Number(i.amount) > 0).reduce((s, i) => s + (Number(i.amount) || 0), 0);
    const dated = fmtListDate(l);
    const doneWord = kk === "packing" ? "packed" : (kk === "hutang" ? "repaid" : ((kk === "shopping" || kk === "wishlist") ? "bought" : "done"));
    const progress = checked + " / " + total + " " + doneWord;
    // Collapsed budget lists show the total item count and what is left of the budget.
    const budget = listBudget_(l);
    const totalSum = listTotals_(l).sum;
    const overBudget = listOverBudget_(l, totalSum);
    let sub = "";
    if (budget > 0) {
      // Budget lists: checked/total in the sub-line, RM remaining in the pill on the right.
      sub = checked + " / " + total + " " + doneWord;
    } else if (ready.length) sub = (dated ? dated + " · " : "") + progress + " · " + (dir === "income" ? "ready to log" : rm(readySum) + " ready");
    else if (loggedSum > 0) sub = (dated ? dated + " · " : "") + progress + " · " + rm(loggedSum) + " logged";
    else sub = (dated ? dated + " · " : "") + progress + (kk === "todo" || kk === "grudge" ? " · no costs" : "");
    const pct = total ? Math.max(4, Math.round((checked / total) * 100)) : 0;
    // No kind badge on the row: the group header above already names the kind. Only show a pill
    // when it carries real status (budget left/over, items ready).
    let pill = "", pillCls = k.pill;
    if (budget > 0) {
      const left = budget - totalSum;
      pill = left >= 0 ? rm(left) + " left" : rm(-left) + " over";
      pillCls = left >= 0 ? "budget" : "over";
    } else if (ready.length && (kk === "shopping" || kk === "wishlist" || kk === "custom")) {
      pill = ready.length + " ready"; pillCls = "gold";
    } else if (ready.length && dir === "income") {
      pill = rm(readySum) + " in"; pillCls = "green";
    }
    return '<button type="button" class="plist-row" data-plist-open="' + esc(l.id) + '" data-color="' + esc(colorId_(l)) + '">' +
      '<span class="plist-ico" aria-hidden="true">' + (l.icon ? esc(l.icon) : k.ico) + '</span>' +
      '<span class="plist-main">' +
        '<span class="plist-name">' + esc(l.title || "Untitled plan") + '</span>' +
        '<span class="plist-sub' + (overBudget ? " is-over" : "") + '">' + esc(sub) + '</span>' +
        '<progress class="plist-progress" max="100" value="' + pct + '" aria-hidden="true"></progress>' +
      '</span>' +
      (pill ? '<span class="badge plist-pill ' + pillCls + '">' + esc(pill) + '</span>' : '') +
    '</button>';
  }

  // ---------- Inline editor ----------
  function closeSheet_() {
    activeId = null; editingNew = false; emojiOpen = false; editMode = false; addOpen = false; editItemId = null;
    activeRowH = 0; pendingOpenAnim = null; catalogOpen = false; onlineState = null;
    renderPlanner_();
  }
  function openNewList_() {
    activeId = null; editingNew = true; emojiOpen = false; editMode = false; addOpen = false; editItemId = null;
    catalogOpen = false; onlineState = null;
    newDraft = { title: "", start: todayISO(), icon: "📝", kind: "custom", color: "", budget: null };
    renderPlanner_();
    const inp = $("plTitleInput");
    if (inp) setTimeout(() => { try { inp.focus({ preventScroll: true }); } catch (e) {} }, 60);
  }
  function openListSheet_(id) {
    if (!byId(id) || plCollapsing) return;
    // Remember the tapped card's height so the editor can grow out of it smoothly.
    activeRowH = 0;
    const cards = document.querySelectorAll("#view-planner .plist-row[data-plist-open]");
    for (let k = 0; k < cards.length; k++) {
      if (cards[k].dataset.plistOpen === id) { activeRowH = Math.round(cards[k].getBoundingClientRect().height); break; }
    }
    pendingOpenAnim = activeRowH > 0 ? { id: id, fromH: activeRowH } : null;
    activeId = id; editingNew = false; emojiOpen = false; editMode = false; addOpen = false; editItemId = null;
    catalogOpen = false; onlineState = null;
    renderPlanner_();
  }
  const reduceMotion_ = () => (typeof reducedMotion === "function" ? reducedMotion() : !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches));
  function findEditorEl_(id) {
    const els = document.querySelectorAll("#plannerLists .pl-inline-editor");
    for (let k = 0; k < els.length; k++) if (els[k].dataset.plEditor === id) return els[k];
    return null;
  }
  function findListRowEl_(id) {
    const els = document.querySelectorAll("#view-planner .plist-row[data-plist-open]");
    for (let k = 0; k < els.length; k++) if (els[k].dataset.plistOpen === id) return els[k];
    return null;
  }
  // List card → editor: grow the panel from the card's height up to its natural height.
  function expandEditorFrom_(id, fromH) {
    if (reduceMotion_()) return;
    const editor = findEditorEl_(id);
    if (!editor || typeof editor.animate !== "function") return;
    const toH = editor.getBoundingClientRect().height;
    if (!(fromH > 0) || !(toH > fromH + 2)) return;
    editor.classList.add("pl-sizing");
    editor.style.height = fromH + "px";
    editor.style.overflow = "hidden";
    const anim = editor.animate(
      [{ height: fromH + "px", opacity: 0.65 }, { height: toH + "px", opacity: 1 }],
      { duration: 220, easing: "cubic-bezier(0.22, 0.8, 0.28, 1)" }
    );
    const cleanup = () => { editor.classList.remove("pl-sizing"); editor.style.height = ""; editor.style.overflow = ""; };
    anim.onfinish = cleanup;
    anim.oncancel = cleanup;
  }
  // Editor → list card: shrink the open panel back down to the card height, then render the card.
  function collapseActiveEditor_() {
    if (plCollapsing) return;
    if (!activeId) { closeSheet_(); return; }
    const id = activeId;
    const editor = findEditorEl_(id);
    const fromH = editor ? editor.getBoundingClientRect().height : 0;
    const toH = activeRowH;
    if (reduceMotion_() || !editor || typeof editor.animate !== "function" || !(toH > 0) || !(fromH > toH + 4)) { closeSheet_(); return; }
    plCollapsing = true;
    editor.classList.add("pl-sizing");
    editor.style.overflow = "hidden";
    editor.style.pointerEvents = "none";
    let done = false;
    let timer = 0;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      editor.classList.remove("pl-sizing");
      editor.style.overflow = "";
      editor.style.pointerEvents = "";
      plCollapsing = false;
      closeSheet_();
      const row = findListRowEl_(id);
      if (row && !reduceMotion_() && typeof row.animate === "function") row.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 160, easing: "ease-out" });
    };
    const anim = editor.animate(
      [{ height: fromH + "px", opacity: 1 }, { height: toH + "px", opacity: 0.2 }],
      { duration: 190, easing: "cubic-bezier(0.45, 0, 0.75, 0.55)" }
    );
    anim.onfinish = finish;
    timer = setTimeout(finish, 280); // safety net
  }
  function unwrapSecAnim_(wrap) {
    const parent = wrap.parentNode;
    if (!parent) return;
    while (wrap.firstChild) parent.insertBefore(wrap.firstChild, wrap);
    parent.removeChild(wrap);
  }
  // In-list section header toggle: slide the section's rows closed/open as one clipped block.
  // Returns true when it handles the toggle (either animated or instant fallback); false lets the caller re-render.
  function toggleSectionAnimated_(head, l, ui, ck, mode, key, willCollapse) {
    if (secAnim) return true; // let the current motion finish
    if (reduceMotion_()) return false;
    const group = head.closest(".pl-group-open");
    if (!group) return false;
    const nodes = secBlockNodes_(head);
    if (nodes.length < 2) return false;
    const body = nodes.slice(1);
    if (typeof body[0].animate !== "function") return false;
    const editInSec = (() => {
      if (!editItemId) return false;
      const it = l.items.find(x => x.id === editItemId);
      return !!(it && secKeyOf_(it, mode === "cat") === key);
    })();
    if (!willCollapse && editInSec) return false; // shouldn't happen; fall back to a render
    // Move the rows/forms into one temporary wrapper so their combined height animates smoothly.
    const wrap = document.createElement("div");
    wrap.className = "pl-sec-anim";
    group.insertBefore(wrap, body[0]);
    body.forEach(n => wrap.appendChild(n));
    const token = { wrap: wrap };
    secAnim = token;
    const finishToken = () => { if (secAnim === token) secAnim = null; };
    if (willCollapse) {
      const fullH = wrap.getBoundingClientRect().height;
      if (!(fullH > 4)) { unwrapSecAnim_(wrap); finishToken(); return false; }
      head.classList.add("is-collapsed");
      head.setAttribute("aria-expanded", "false");
      wrap.style.pointerEvents = "none";
      let done = false, timer = 0;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        finishToken();
        if (!wrap.isConnected) return; // a re-render replaced the list mid-animation
        ui.sectionCollapsed[ck] = true;
        if (editInSec) editItemId = null;
        persistUi_();
        // Fresh render so rows get the exact same DOM/styles as a normal collapsed list.
        renderPlanner_();
      };
      const anim = wrap.animate(
        [{ height: fullH + "px", opacity: 1 }, { height: "0px", opacity: 0.2 }],
        { duration: 190, easing: "cubic-bezier(0.45, 0, 0.75, 0.55)" }
      );
      anim.onfinish = finish;
      timer = setTimeout(finish, 280);
      return true;
    }
    // Expand: reveal the hidden rows inside the wrapper, then grow it from 0 to its natural height.
    body.forEach(n => { if (n.hidden) n.removeAttribute("hidden"); });
    const fullH = wrap.getBoundingClientRect().height;
    if (!(fullH > 4)) { unwrapSecAnim_(wrap); finishToken(); return false; }
    delete ui.sectionCollapsed[ck];
    persistUi_();
    head.classList.remove("is-collapsed");
    head.setAttribute("aria-expanded", "true");
    wrap.style.height = "0px";
    wrap.style.opacity = "0.25";
    wrap.style.pointerEvents = "none";
    let done = false, timer = 0;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      finishToken();
      if (!wrap.isConnected) return;
      // Fresh render instead of unwrapping the moved rows, so rows are rebuilt exactly as normal.
      renderPlanner_();
    };
    const anim = wrap.animate(
      [{ height: "0px", opacity: 0.25 }, { height: fullH + "px", opacity: 1 }],
      { duration: 220, easing: "cubic-bezier(0.22, 0.8, 0.28, 1)" }
    );
    anim.onfinish = finish;
    timer = setTimeout(finish, 300);
    return true;
  }
  function kindOptionsHtml_(sel) {
    return KIND_ORDER.map(k => '<option value="' + k + '"' + (k === sel ? " selected" : "") + '>' + KIND[k].ico + " " + KIND[k].label + '</option>').join("");
  }
  function catOptionsHtml_(sel) {
    const cats = ((opts && opts.categories) || []).map(c => c.name);
    return '<option value="">Category</option>' + cats.map(n => '<option value="' + esc(n) + '"' + (n === sel ? " selected" : "") + '>' + esc(n) + '</option>').join("");
  }
  function methodOptionsHtml_(sel) {
    const ms = (opts && opts.methods) || [];
    return '<option value="">Pay with</option>' + ms.map(n => '<option value="' + esc(n) + '"' + (n === sel ? " selected" : "") + '>' + esc(n) + '</option>').join("");
  }
  function defaultMethod_() {
    return ((opts && opts.methods) || [])[0] || "";
  }
  // Payment method only means something once an item is bought/repaid (it's the account it was paid from).
  // Amount is an estimated budget while the item is still open, and the actual amount paid once bought.
  function amountHint_(dir, bought) {
    if (dir === "none") return "Amount is optional on this list.";
    const isInc = dir === "income";
    if (bought) return isInc ? "Already repaid — this will be saved to Badjet as income." : "Already bought — this will be saved to Badjet as an expense.";
    return isInc ? "Estimated amount — confirm it with Pay with when repaid." : "Estimated budget — you'll enter the actual amount and Pay with when bought.";
  }
  // Explicit per-item "Log to Badjet" toggle: plain checklist by default; amount/category/Pay with only
  // appear (and the item only logs) when it's switched on.
  function logOn_(form) {
    const b = form && form.querySelector("[data-pl-log-toggle]");
    return !!(b && b.getAttribute("aria-pressed") === "true");
  }
  function logHintText_(dir, showBought, on, pay) {
    if (!showBought) return "Plain checklist item — tick it when done.";
    if (!on) return "Plain checklist item — tick it when done; nothing is logged to Badjet.";
    return amountHint_(dir, pay);
  }
  // Compact copy for the Edit item panel: one line under the meta row.
  function editHintText_(dir, showBought, on, pay) {
    if (!showBought) return "Tick to complete";
    if (!on) return "Tick to complete • Tap Log to Badjet";
    return amountHint_(dir, pay);
  }
  function syncLogUi_(form) {
    if (!form) return;
    const dir = form.dataset.plDir || "expense";
    const showBought = dir !== "none";
    const on = showBought && logOn_(form);
    form.querySelectorAll("[data-pl-log-fields]").forEach(el => { el.hidden = !on; });
    form.querySelectorAll("[data-pl-log-only]").forEach(el => { el.hidden = !on; });
    if (on) { syncBoughtUi_(form); return; }
    const hint = form.querySelector(".pl-add-hint");
    if (hint) hint.textContent = form.id === "plEditItemForm"
      ? editHintText_(dir, showBought, false, false)
      : logHintText_(dir, showBought, false, false);
  }
  function canPayDir_(dir, bought) { return dir !== "none" && !!bought; }
  function isBoughtOn_(form) {
    if (!form) return false;
    const cb = form.querySelector(".pl-bought-input");
    if (cb) return !!cb.checked;
    const tg = form.querySelector(".pl-bought-toggle");
    return !!(tg && tg.getAttribute("aria-pressed") === "true");
  }
  function syncBoughtUi_(form) {
    if (!form) return;
    const dir = form.dataset.plDir || "expense";
    const pay = canPayDir_(dir, isBoughtOn_(form));
    const wrap = form.querySelector(".pl-pay-wrap");
    if (wrap) wrap.hidden = !pay;
    const fields = form.querySelector(".pl-add-fields");
    if (fields) fields.classList.toggle("no-pay", !pay);
    const amtRow = form.querySelector(".pl-amt-row");
    if (amtRow) amtRow.classList.toggle("has-pay", pay);
    const hint = form.querySelector(".pl-add-hint");
    if (hint) hint.textContent = amountHint_(dir, pay);
    const amt = form.querySelector(".f-amt");
    if (amt) {
      const isInc = dir === "income";
      amt.setAttribute("aria-label", pay ? (isInc ? "Repayment amount" : "Amount paid") : (isInc ? "Estimated amount" : "Estimated budget"));
    }
  }
  function editCategoryTilesHtml_(sel) {
    const cats = ((opts && opts.categories) || []).map(c => c.name).filter(Boolean);
    if (sel && cats.indexOf(sel) === -1) cats.push(sel);
    if (!cats.length) return "";
    const shortOf = n => (typeof catShort === "function" ? catShort(n) : n);
    const shorts = cats.map(shortOf);
    return '<div class="cat-grid edit-cat-grid pl-edit-cat-grid" id="plEditItemCatGrid" role="group" aria-label="Category">' +
      cats.map((n, idx) => {
        const lbl = shorts.indexOf(shorts[idx]) === shorts.lastIndexOf(shorts[idx]) ? shorts[idx] : n;
        const ico = typeof catIcon === "function" ? catIcon(n) : "🏷️";
        const on = n === sel;
        return '<button type="button" class="cat-tile' + (on ? " on" : "") + '" data-pl-edit-cat="' + esc(n) + '" aria-pressed="' + (on ? "true" : "false") + '" title="' + esc(n) + '">' +
          '<span class="ci" aria-hidden="true">' + esc(ico) + '</span><span class="cl">' + esc(lbl) + '</span></button>';
      }).join("") + '</div>';
  }
  function syncEditCatOverflow_() {
    const grid = $("plEditItemCatGrid");
    if (!grid) return;
    const over = grid.scrollWidth > grid.clientWidth + 2;
    grid.classList.toggle("overflowing", over);
    if (!over) return;
    const on = grid.querySelector(".cat-tile.on");
    if (on) grid.scrollLeft = Math.max(0, on.offsetLeft - (grid.clientWidth - on.offsetWidth) / 2);
  }
  function setEditCat_(form, cat) {
    if (!form) return;
    const inp = form.querySelector("#plEditItemCat");
    if (!inp) return;
    inp.value = cat || "";
    form.querySelectorAll("[data-pl-edit-cat]").forEach(t => {
      const on = t.dataset.plEditCat === inp.value;
      t.classList.toggle("on", on);
      t.setAttribute("aria-pressed", on ? "true" : "false");
    });
    syncEditCatOverflow_();
  }
  function fmtChipDate_(iso) {
    if (!isIso(iso)) return "Pick date";
    const p = iso.split("-").map(Number);
    return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString("en-MY", { day: "numeric", month: "short", year: "numeric" });
  }
  function dateChipHtml_(id, iso, label) {
    return '<label class="date-chip pl-date-chip">' + ico_("calendar") + '<span class="dc-text">' + esc(fmtChipDate_(iso)) + '</span>' +
      '<input type="date" id="' + id + '" value="' + esc(isIso(iso) ? iso : "") + '" aria-label="' + esc(label) + '"></label>';
  }
  // Optional list budget field (Edit list / New list). Amounts are compared against the list total.
  function budgetFieldHtml_(id, val) {
    const has = Number(val) > 0;
    return '<div class="amt-box pl-amt-box pl-budget-box"><span class="amt-rm">RM</span>' +
      '<input type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" class="f-amt" id="' + id + '" placeholder="Budget (optional)" aria-label="List budget" value="' + (has ? Number(val).toFixed(2) : "") + '"></div>';
  }
  function emojiPopHtml_(cur) {
    return '<div class="pl-emoji-pop" role="listbox" aria-label="Choose list icon">' +
      ICON_CHOICES.map(c => '<button type="button" class="pl-emoji-opt' + (c.e === cur ? " on" : "") + '" data-pl-emoji="' + esc(c.e) + '" data-pl-emoji-kind="' + c.kind + '" title="' + esc(c.name) + '" aria-label="' + esc(c.name) + '" aria-pressed="' + (c.e === cur ? "true" : "false") + '"><span aria-hidden="true">' + c.e + '</span><small>' + esc(c.name) + '</small></button>').join("") +
    '</div>';
  }
  function itemOptionsHtml_(cat) {
    const cats = (opts && opts.categories) || [];
    const names = [];
    cats.forEach(c => {
      if (cat && c.name !== cat) return;
      (c.items || []).forEach(n => { if (names.indexOf(n) < 0) names.push(n); });
    });
    return names.map(n => '<option value="' + esc(n) + '"></option>').join("");
  }
  function resolveCategoryItem_(name, cat) {
    const cats = (opts && opts.categories) || [];
    const norm = x => String(x || "").trim().toLowerCase();
    if (!norm(name)) return { cat: cat || "", item: name };
    if (cat) {
      const c = cats.find(x => x.name === cat);
      const hit = c && (c.items || []).find(n => norm(n) === norm(name));
      if (hit) return { cat: cat, item: hit };
      // The chosen category doesn't have it, but another master category does: follow the item.
      for (const c2 of cats) {
        const h2 = (c2.items || []).find(n => norm(n) === norm(name));
        if (h2) return { cat: c2.name, item: h2 };
      }
      return { cat: cat, item: name };
    }
    for (const c of cats) {
      const hit = (c.items || []).find(n => norm(n) === norm(name));
      if (hit) return { cat: c.name, item: hit };
    }
    return { cat: "", item: name };
  }
  function syncSheetDraft_() {
    if (!activeId) {
      if (newDraft) {
        const t = $("plTitleInput"); if (t) newDraft.title = t.value;
        const d = $("plNewDate"); if (d) newDraft.start = d.value;
        const b = $("plNewBudget"); if (b) newDraft.budget = parseAmount_(b.value);
      }
    } else {
      const l = byId(activeId);
      const t = $("plEditTitle");
      if (l && t && t.value.trim()) l.title = t.value.trim();
      const b = $("plEditBudget");
      if (l && b) l.budget = parseAmount_(b.value);
    }
  }
  function markFieldMissing_(el) { if (el) el.classList.add("field-missing"); }
  function clearFieldMissing_(el) { if (el) el.classList.remove("field-missing"); }
  // Close/Save in the list edit header: validate the title, persist edits, then leave edit mode.
  function commitListEdit_() {
    const l = byId(activeId);
    if (!l) return false;
    let changed = false;
    const t = $("plEditTitle");
    if (t) {
      const v = t.value.trim();
      if (!v) {
        markFieldMissing_(t);
        toast("List name is required.", { ms: 2200 });
        return false;
      }
      clearFieldMissing_(t);
      if (v !== l.title) { l.title = v; changed = true; }
    }
    const d = $("plEditDate");
    if (d && isIso(d.value) && d.value !== l.start) { l.start = d.value; changed = true; }
    const b = $("plEditBudget");
    if (b) {
      const raw = b.value.trim();
      const amt = parseAmount_(raw);
      if (raw && amt == null) {
        markFieldMissing_(b.closest(".amt-box"));
        toast("Enter a valid budget or leave it blank", { ms: 2200 });
        return false;
      }
      clearFieldMissing_(b.closest(".amt-box"));
      const prev = listBudget_(l) || null;
      if (prev !== amt) { l.budget = amt; changed = true; }
    }
    if (changed) localSave(l, { noSheet: true });
    return true;
  }
  function colorSwatchesHtml_(cur) {
    const sel = VALID_COLORS.indexOf(cur) !== -1 ? cur : "";
    return '<div class="pl-color-row" role="radiogroup" aria-label="List color">' +
      LIST_COLORS.map(c => {
        const on = sel === c.id;
        return '<button type="button" class="pl-color-swatch' + (on ? " on" : "") + '" data-pl-set-color="' + esc(c.id) + '"' +
          (c.id ? ' data-color="' + esc(c.id) + '"' : ' data-none="1"') +
          ' role="radio" aria-checked="' + (on ? "true" : "false") + '" aria-label="' + esc(c.name) + '" title="' + esc(c.name) + '">' +
          '<span class="pl-color-dot" aria-hidden="true"></span></button>';
      }).join("") +
    '</div>';
  }
  function sectionOptionsHtml_(l) {
    const names = [];
    ((l && l.items) || []).forEach(it => { const s = String(it.section || "").trim(); if (s && names.indexOf(s) < 0) names.push(s); });
    return '<datalist id="plSectionList">' + names.map(n => '<option value="' + esc(n) + '"></option>').join("") + '</datalist>';
  }
  function clearFieldBtnHtml_(id, label, hasVal) {
    return '<button type="button" class="btn btn--ghost btn--icon pl-field-clear" data-pl-clear-field="' + esc(id) + '" aria-label="Clear ' + esc(label) + '" title="Clear ' + esc(label) + '"' + (hasVal ? "" : " hidden") + '>' + ico_("x") + '</button>';
  }
  function itemExtrasHtml_(prefix, section, pri, clearable, extraHtml) {
    const secInput = '<input id="' + prefix + 'Section" class="field pl-section-input" type="text" placeholder="' + (clearable ? "Section" : "Section (optional)") + '" maxlength="40" list="plSectionList" aria-label="Section" value="' + esc(section || "") + '">';
    const secField = clearable
      ? '<div class="pl-input-wrap pl-section-wrap' + (section ? " has-val" : "") + '">' + secInput +
          '<span class="pl-sec-chev" aria-hidden="true">' + ico_("chevron") + '</span>' +
          clearFieldBtnHtml_(prefix + "Section", "section", !!section) + '</div>'
      : secInput;
    return '<div class="pl-extra-row' + (clearable ? " pl-item-meta" : "") + '">' +
      secField +
      '<button type="button" class="pl-pri-toggle" data-pl-pri-toggle="1" aria-pressed="' + (pri ? "true" : "false") + '" aria-label="High priority" title="High priority">' + ico_("star") + '<span>High</span></button>' +
      (extraHtml || "") +
    '</div>';
  }
  const priOn_ = form => {
    const b = form && form.querySelector("[data-pl-pri-toggle]");
    return !!(b && b.getAttribute("aria-pressed") === "true");
  };
  // Open + Done task groups: manual item.section groups, or categories when "Group by category" is on.
  // Within each section, open items come first (high-priority on top, stable), then done items inline.
  const secKeyOf_ = (it, autoCat) => autoCat ? String(it.category || "").trim() : String(it.section || "").trim();
  // Explicit per-item "Log to Badjet" flag. Lists that never log (To-do, Grudge) can't track anything;
  // legacy items saved before the flag existed infer tracking from the old rule (priced or logged).
  function isTracked_(l, it) {
    if (!l || !it || kindOf(l).save === "none") return false;
    if (typeof it.tracked === "boolean") return it.tracked;
    return !!it.logged || Number(it.amount) > 0;
  }
  function readyItems_(l) {
    if (!l || kindOf(l).save === "none") return [];
    return (l.items || []).filter(it => it.checked && !it.logged && isTracked_(l, it));
  }
  function isDoneTask_(l, it) {
    if (!it || !it.checked || it.logged) return false;
    return !isTracked_(l, it);
  }
  // Every item rendered inside the sectioned task list (open tasks + untracked done tasks; Ready-to-log / Logged excluded).
  function taskItems_(l) {
    return (l.items || []).filter(it => !it.logged && (!it.checked || isDoneTask_(l, it)));
  }
  function buildTaskGroups_(taskItems, autoCat) {
    const keyOf = it => secKeyOf_(it, autoCat);
    const map = {}, order = [];
    taskItems.forEach(it => {
      const k = keyOf(it);
      let g = map[k];
      if (!g) { g = { key: k, label: "", icon: "", items: [], openItems: [], doneItems: [] }; map[k] = g; order.push(g); }
      g.items.push(it);
    });
    if (!autoCat) {
      const emptyIdx = order.findIndex(g => !g.key);
      if (emptyIdx > 0) order.unshift(order.splice(emptyIdx, 1)[0]);
    }
    order.forEach(g => {
      g.openItems = g.items.filter(it => !it.checked);
      g.doneItems = g.items.filter(it => it.checked);
      g.openItems.sort((a, b) => (b.priority === "high" ? 1 : 0) - (a.priority === "high" ? 1 : 0));
      if (autoCat) {
        g.label = g.key || "Uncategorized";
        g.icon = g.key ? (typeof catIcon === "function" ? (catIcon(g.key) || "🏷️") : "🏷️") : "🏷️";
      } else {
        g.label = g.key;
        g.icon = "folder"; // monochrome inline SVG folder (chrome icon, not emoji)
      }
    });
    return order;
  }
  function subsecHeadHtml_(label, icon, count, key, collapsed, draggable) {
    const icoHtml = ICON_PATHS[icon] ? ico_(icon) : esc(icon || "🏷️");
    return '<button type="button" class="pl-subsec pl-subsec-btn' + (collapsed ? " is-collapsed" : "") + '" data-pl-sec-head="' + esc(key) + '" data-pl-sec-toggle="' + esc(key) + '" aria-expanded="' + (collapsed ? "false" : "true") + '" title="Tap to collapse · hold and drag to reorder section">' +
      (draggable ? '<span class="pl-subsec-grip" aria-hidden="true">⠿</span>' : '') +
      '<span class="pl-subsec-ico" aria-hidden="true">' + icoHtml + '</span>' +
      '<span class="pl-subsec-label">' + esc(label) + '</span>' +
      '<span class="pl-subsec-count">' + count + '</span>' +
      '<span class="pl-subsec-chev" aria-hidden="true">▾</span>' +
    '</button>';
  }
  function editorNewHtml_() {
    const d = newDraft || (newDraft = { title: "", start: todayISO(), icon: "📝", kind: "custom", color: "" });
    if (d.color == null) d.color = "";
    return '<div class="pl-sheet-head pl-edit-head">' +
        '<button type="button" class="btn btn--ghost pl-emoji-btn" data-pl-toggle-emoji="1" aria-label="Choose list icon" title="Choose list icon" aria-expanded="' + (emojiOpen ? "true" : "false") + '"><span aria-hidden="true">' + esc(d.icon) + '</span></button>' +
        '<div class="pl-title-wrap"><input id="plTitleInput" class="field pl-title-input" type="text" placeholder="Give this plan a name" aria-label="List title" maxlength="80" value="' + esc(d.title) + '">' +
          '<button type="button" class="btn btn--ghost btn--icon pl-title-clear" data-pl-clear-title="1" aria-label="Clear title" title="Clear title">' + ico_("x") + '</button></div>' +
        '<button type="button" class="btn btn--ghost btn--icon pl-close-btn" data-pl-close="1" aria-label="Close" title="Close">' + ico_("x") + '</button>' +
      '</div>' +
      (emojiOpen ? emojiPopHtml_(d.icon) : '') +
      '<div class="pl-meta-row">' + dateChipHtml_("plNewDate", d.start, "Date") + budgetFieldHtml_("plNewBudget", d.budget) + '</div>' +
      colorSwatchesHtml_(colorId_(d)) +
      '<p class="pl-sheet-note">Pick an icon for this plan. Items can be plain tasks or priced purchases — priced ticked items can be saved to Badjet.</p>' +
      '<button type="button" class="btn btn--primary btn--block" data-pl-create="1">Create list</button>';
  }
  function timeFieldHtml_(id, value) {
    return '<div class="pl-input-wrap pl-time-wrap' + (value ? " has-val" : "") + '">' +
      '<input id="' + id + '" class="field pl-time-input" type="text" placeholder="Time (optional) — e.g. 7:00 am" maxlength="24" aria-label="Time" value="' + esc(value || "") + '"></div>';
  }
  // Itinerary day tabs: one tab per section, showing the section's name and open/total count.
  function tabsHtml_(groups, activeKey, editable) {
    return '<div class="pl-tabs" role="tablist" aria-label="Sections">' + groups.map(g => {
      const label = g.key || "Other";
      const count = g.doneItems.length ? (g.openItems.length + "/" + g.items.length) : String(g.items.length);
      const on = g.key === activeKey;
      return '<button type="button" class="pl-tab' + (on ? " on" : "") + '" role="tab" aria-selected="' + (on ? "true" : "false") + '" data-pl-sec-tab="' + esc(g.key) + '">' +
        '<span class="pl-tab-label">' + esc(label) + '</span><span class="pl-tab-count">' + esc(count) + '</span></button>';
    }).join("") + '</div>';
  }
  function editorListHtml_(l) {
    const k = kindOf(l);
    const itin = k === KIND.itinerary;
    if (!Array.isArray(l.items)) l.items = [];
    const dir = k.save;
    const items = l.items;
    if (editItemId && !items.some(i => i.id === editItemId && !i.logged)) editItemId = null;
    const open = items.filter(i => !i.checked);
    const ready = readyItems_(l);
    const taskItems = taskItems_(l);
    const logged = items.filter(i => i.logged);
    const readySum = ready.reduce((s, i) => s + (Number(i.amount) || 0), 0);
    const openLabel = openLabelOf_(l);
    const boughtLabel = dir === "income" ? "Already repaid — log as income" : "Already bought — log now";
    const showBought = dir !== "none";
    // Lists with a budget track prices by default: opening Add item shows the price field (and the
    // Log to Badjet toggle is already on) so every priced item deducts from the remaining budget.
    const defaultLog = showBought && listBudget_(l) > 0;
    let html = '';
    const curIcon = l.icon || k.ico;
    if (editMode) {
      // Header row: icon picker + [delete list][save & close]; second row: title + date side by side.
      html += '<div class="pl-sheet-head pl-edit-head">' +
        '<button type="button" class="btn btn--ghost pl-emoji-btn" data-pl-toggle-emoji="1" aria-label="Choose list icon" title="Choose list icon" aria-expanded="' + (emojiOpen ? "true" : "false") + '"><span aria-hidden="true">' + esc(curIcon) + '</span></button>' +
        '<span class="pl-head-actions pl-edit-actions">' +
          '<button type="button" class="btn btn--danger btn--icon pl-del pl-del-list pl-del-arm" data-pl-del-list="' + esc(l.id) + '" aria-label="Delete list" title="Delete list">' + ico_("trash") + '<span class="pl-del-arm-lbl" aria-hidden="true">Tap again</span></button>' +
          '<button type="button" class="btn btn--ghost btn--icon pl-close-btn" data-pl-close="1" aria-label="Save list" title="Save and close">' + ico_("x") + '</button>' +
        '</span></div>';
      html += emojiOpen ? emojiPopHtml_(curIcon) : '';
      html += '<div class="pl-meta-row pl-edit-meta">' +
        '<div class="pl-title-wrap"><input id="plEditTitle" class="field pl-title-input" type="text" value="' + esc(l.title || "") + '" placeholder="Give this plan a name" aria-label="List title" maxlength="80">' +
          '<button type="button" class="btn btn--ghost btn--icon pl-title-clear" data-pl-clear-title="1" aria-label="Clear title" title="Clear title">' + ico_("x") + '</button></div>' +
        dateChipHtml_("plEditDate", l.start, "Date") + '</div>';
      html += '<div class="pl-budget-row">' + budgetFieldHtml_("plEditBudget", l.budget) + '</div>';
      html += colorSwatchesHtml_(colorId_(l));
    } else {
      const dt = fmtListDate(l);
      const summary = listSummaryText_(l);
      const over = listOverBudget_(l);
      html += '<div class="pl-sheet-head pl-view-head">' +
        '<span class="pl-view-ico" aria-hidden="true">' + esc(curIcon) + '</span>' +
        '<div class="pl-view-main"><div class="pl-view-title">' + esc(l.title || "Untitled plan") + '</div>' +
          ((dt || summary) ? '<span class="pl-view-meta">' +
            (dt ? '<span class="pl-view-date">' + ico_("calendar") + esc(dt) + '</span>' : '') +
            (summary ? '<span class="pl-view-summary' + (over ? " is-over" : "") + '" data-pl-summary>' + esc(summary) + '</span>' : '') +
          '</span>' : '') + '</div>' +
        '<span class="pl-head-actions">' +
          '<button type="button" class="btn btn--ghost btn--icon pl-edit-btn pl-icon-plain" data-pl-edit="1" aria-label="Edit list" title="Edit list">' + ico_("edit") + '</button>' +
          '<button type="button" class="btn btn--ghost btn--icon pl-close-btn" data-pl-close="1" aria-label="Collapse" title="Collapse">' + ico_("chevronUp") + '</button>' +
        '</span></div>';
    }
    const canAutoCat = SHOW_GROUP_BY_CATEGORY && dir === "expense";
    const gbc = canAutoCat && !editMode && !!ui_().groupByCat[l.id];
    const taskGroups = buildTaskGroups_(taskItems, gbc);
    const uiState = ui_();
    const secMode = gbc ? "cat" : "sec";
    // Itinerary lists with sections show them as day tabs instead of collapsible accordions.
    const tabMode = itin && !gbc && taskGroups.some(g => g.key);
    let activeSec = "";
    if (tabMode) {
      const savedSec = uiState.activeSection ? uiState.activeSection[l.id] : undefined;
      activeSec = (savedSec !== undefined && taskGroups.some(g => g.key === savedSec))
        ? savedSec : (taskGroups.find(g => g.key) || taskGroups[0] || { key: "" }).key;
    }
    if (!addOpen) {
      html += '<button type="button" class="btn btn--ghost pl-add-toggle" data-pl-toggle-add="1" aria-expanded="false">' + ico_("plus") + '<span>Add item</span></button>';
    } else {
      html += '<form id="plAddForm" class="pl-add-form" data-pl-dir="' + esc(dir) + '" autocomplete="off">' +
        '<div class="pl-add-head">' +
          '<span class="pl-add-title">New item</span>' +
          '<button type="button" class="btn btn--ghost btn--icon pl-add-close pl-close-btn" data-pl-toggle-add="1" aria-label="Close add item" title="Close add item">' + ico_("x") + '</button>' +
        '</div>' +
        '<input id="plAddName" class="field pl-name-input" type="text" placeholder="What are you adding?" maxlength="80" aria-label="Item name">' +
        (itin ? timeFieldHtml_("plAddTime", "") : '') +
        '<div class="pl-lookup-row">' +
          '<button type="button" class="pl-lookup-btn" data-pl-catalog-toggle="1" aria-expanded="' + (catalogOpen ? "true" : "false") + '">' + ico_("list") + '<span>Common items</span></button>' +
          (lookupCfg_().enabled ? '<button type="button" class="pl-lookup-btn" data-pl-online-lookup="1">' + ico_("search") + '<span>Look up online</span></button>' : '') +
        '</div>' +
        '<div id="plSuggest" class="pl-suggest" hidden></div>' +
        '<div id="plCatalog" class="pl-catalog" hidden></div>' +
        '<div id="plOnline" class="pl-online" hidden></div>' +
        '<input id="plAddNote" class="field pl-note-input" type="text" placeholder="Note / remark (optional)" maxlength="120" aria-label="Note or remark">' +
        itemExtrasHtml_("plAdd", tabMode ? activeSec : "", false) + sectionOptionsHtml_(l) +
        (showBought
          ? '<div class="pl-add-fields no-pay" data-pl-log-fields' + (defaultLog ? '' : ' hidden') + '>' +
              '<div class="amt-box pl-amt-box"><span class="amt-rm">RM</span><input type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" placeholder="0.00" class="f-amt" id="plAddAmt" aria-label="Estimated budget"><button type="button" class="amt-calc" data-pl-calc="1" aria-label="Open calculator" title="Calculator">' + ico_("calc") + '</button></div>' +
              (dir === "income" ? '<span class="badge pl-income-tag">Income</span>' : '<span class="pl-select-wrap"><select id="plAddCat" class="field pl-select pl-cat-select" aria-label="Category">' + catOptionsHtml_("") + '</select>' + ico_("chevron") + '</span>') +
              '<span class="pl-select-wrap pl-pay-wrap" id="plAddMethodWrap" hidden><select id="plAddMethod" class="field pl-select pl-method-select" aria-label="Pay with">' + methodOptionsHtml_("") + '</select>' + ico_("chevron") + '</span>' +
            '</div>'
          : '<div class="pl-add-fields single">' +
              '<span class="pl-select-wrap"><select id="plAddCat" class="field pl-select pl-cat-select" aria-label="Category">' + catOptionsHtml_("") + '</select>' + ico_("chevron") + '</span>' +
            '</div>') +
        '<p class="pl-tray-note pl-add-hint" id="plAddHint">' + esc(logHintText_(dir, showBought, defaultLog, false)) + '</p>' +
        (showBought ? '<label class="pl-bought pl-add-bought-row" data-pl-log-only' + (defaultLog ? '' : ' hidden') + ' title="' + (dir === "income" ? "Log this repayment to Badjet now" : "Log this purchase to Badjet right away") + '"><input type="checkbox" id="plAddBought" class="checkbox pl-bought-input"><span>' + (dir === "income" ? "Already repaid" : "Already bought") + '</span></label>' : '') +
        '<div class="pl-add-foot">' +
          (showBought ? '<button type="button" class="pl-log-toggle" data-pl-log-toggle="1" aria-pressed="' + (defaultLog ? "true" : "false") + '" title="' + (dir === "income" ? "Track this item and log it to Badjet as income" : "Track this item and log it to Badjet as an expense") + '">' + ico_("tag") + '<span>Log to Badjet</span></button>' : '') +
          '<button type="submit" class="btn btn--primary pl-add-submit" aria-label="Add item">' + ico_("plus") + '<span class="pl-add-submit-lbl">Add item</span></button>' +
        '</div>' +
      '</form>';
    }
    if (canAutoCat && !editMode) {
      html += '<div class="pl-group-opts"><button type="button" class="pl-gbc-chip' + (gbc ? " on" : "") + '" data-pl-toggle-gbc="' + esc(l.id) + '" aria-pressed="' + (gbc ? "true" : "false") + '" title="Group open items by their category">' +
        '<span aria-hidden="true">' + esc(kindOf(l).ico) + '</span><span>Group by category</span></button></div>';
    }
    const headed = taskGroups.filter(g => gbc || g.key);
    const canDragSec = headed.length > 1 && editItemId == null && !tabMode;
    html += '<div class="pl-group pl-group-open">' +
      '<div class="pl-sec"><span>' + esc(openLabel) + '</span><span>' + open.length + (open.length === 1 ? " item" : " items") + '</span></div>' +
      (taskItems.length ? (tabMode ? tabsHtml_(taskGroups, activeSec, canDragSec) : "") + taskGroups.map(g => {
        const hasHead = gbc || !!g.key;
        const ck = l.id + "|" + secMode + "|" + g.key;
        const collapsed = hasHead && !!uiState.sectionCollapsed[ck];
        // Header count is open/total while a section has done items (e.g. 1/3), total otherwise.
        const countTxt = g.doneItems.length ? (g.openItems.length + "/" + g.items.length) : String(g.items.length);
        const head = (hasHead && !tabMode) ? subsecHeadHtml_(g.label, g.icon, countTxt, g.key, collapsed, canDragSec) : "";
        // Rows stay in the DOM (hidden) while collapsed / on another day tab, so drag targets keep working.
        // Done tasks stay inside their section, rendered after open items and styled as settled.
        const hidden = tabMode ? g.key !== activeSec : collapsed;
        const sortable = editItemId == null && !tabMode;
        const openHtml = g.openItems.map(i => i.id === editItemId ? itemEditFormHtml_(l, i) : itemRowHtml_(l, i, false, sortable, { sec: g.key, hidden })).join("");
        const doneHtml = g.doneItems.map(i => i.id === editItemId ? itemEditFormHtml_(l, i) : itemRowHtml_(l, i, false, false, { sec: g.key, hidden, done: true })).join("");
        return head + openHtml + doneHtml;
      }).join("") : '<div class="pl-empty-note">Nothing here yet — tap Add item above.</div>') +
    '</div>';
    if (ready.length) {
      html += '<div class="pl-tray"><div class="pl-tray-head"><b>' + (dir === "income" ? "Ready to save as income" : "Ready to log") + '</b><span>' + ready.length + (ready.length === 1 ? " item" : " items") + ' · <b>' + rm(readySum) + '</b></span></div>';
      html += ready.map(i => '<div class="pl-tray-row"><span class="pl-tray-check" aria-hidden="true">' + ico_("check") + '</span><span class="pl-tray-name">' + esc(i.name) + '</span>' +
        '<span class="pl-select-wrap pl-tray-method-wrap"><select class="field pl-select pl-tray-method" data-pl-tray-method="' + esc(i.id) + '" aria-label="Pay with for ' + esc(i.name) + '">' + methodOptionsHtml_(i.method || defaultMethod_()) + '</select>' + ico_("chevron") + '</span>' +
        '<div class="amt-box pl-amt-box pl-tray-amt-box"><span class="amt-rm">RM</span><input type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" class="f-amt" data-pl-tray-amt="' + esc(i.id) + '" value="' + (Number(i.amount) > 0 ? Number(i.amount).toFixed(2) : "") + '" aria-label="Amount paid for ' + esc(i.name) + '"><button type="button" class="amt-calc" data-pl-calc="1" aria-label="Open calculator" title="Calculator">' + ico_("calc") + '</button></div>' + (editMode ? '<button type="button" class="btn btn--danger btn--icon pl-del" data-pl-del-item="' + esc(i.id) + '" aria-label="Remove ' + esc(i.name) + '" title="Remove item">' + ico_("trash") + '</button>' : '') + '</div>').join("");
      html += '<div class="pl-tray-note">' + (dir === "income" ? "Ticked items marked Log to Badjet are saved as income. Enter the amount and Pay with if needed." : "Ticked items marked Log to Badjet are saved to Badjet. Enter the actual amount and Pay with if needed.") + '</div>';
      html += '<div class="pl-tray-actions">' +
        '<button type="button" class="btn btn--primary" data-pl-save-tray="' + esc(l.id) + '">' + (dir === "income" ? "Save as income · " + rm(readySum) : "Save " + ready.length + (ready.length === 1 ? " item" : " items") + " to Badjet · " + rm(readySum)) + '</button>' +
        (dir === "income" ? '<button type="button" class="btn btn--ghost" data-pl-mark-repaid="' + esc(l.id) + '">Just mark repaid</button>' : '') +
      '</div></div>';
    }
    if (logged.length) {
      html += '<div class="pl-group">' +
        '<div class="pl-sec"><span>' + (dir === "income" ? "Repaid" : "Logged") + '</span><span>' + logged.length + '</span></div>' +
        logged.map(i => itemRowHtml_(l, i, true)).join("") +
      '</div>';
    }
    return html;
  }
  function itemRowHtml_(l, i, logged, sortable, sortMeta) {
    const dir = kindOf(l).save;
    const hasAmt = Number(i.amount) > 0;
    const checked = !!i.checked;
    const isHigh = String(i.priority || "") === "high";
    const sm = sortMeta || {};
    const sortAttrs = (sortable ? ' data-pl-sort="1" data-pl-sec="' + esc(sm.sec != null ? sm.sec : "") + '"' + (isHigh ? ' data-pl-pri="1"' : "") : "");
    const rowCls = "pl-item" + (checked ? " done" : "") + (logged ? " logged" : "");
    const itin = kindOf(l) === KIND.itinerary;
    const ico = i.category
      ? (typeof catIcon === "function" ? catIcon(i.category) : "🏷️")
      : (kindOf(l).ico || "🏷️");
    const metaParts = [];
    if (i.category) metaParts.push(i.category);
    if (i.method) metaParts.push(i.method);
    let status = "", statusCls = "";
    if (logged) {
      status = i.linkedEntryId ? (dir === "income" ? "Logged as income" : "Logged") : (dir === "income" ? "Repaid" : "Done");
      statusCls = "ok";
    } else if (checked && hasAmt && dir !== "none") {
      status = dir === "income" ? "Ready to save" : "Ready to log"; statusCls = "ok";
    } else if (checked) {
      const kk = kindKeyOf_(l);
      status = kk === "packing" ? "Packed" : kk === "hutang" ? "Repaid" : "Done";
      statusCls = "ok";
    } else if (hasAmt) {
      if (dir === "income") status = "Est. amount";
      else if (dir === "none") status = KIND[l.kind] ? kindOf(l).label : "List";
      else status = "Est. budget";
      statusCls = "est";
    } else if (isTracked_(l, i) && dir !== "none") {
      status = "Log to Badjet";
      statusCls = "est";
    }
    const est = !logged && !checked && hasAmt && dir !== "none";
    // Row edit/delete actions now live in the swipe-left tray, so edit mode no longer adds row icons.
    const right = (hasAmt || status)
      ? '<div class="pl-right">' +
          (hasAmt ? '<div class="pl-amount' + (est ? " is-est" : "") + '">' + rm(i.amount) + '</div>' : '') +
          (status ? '<span class="pl-status ' + statusCls + '">' + esc(status) + '</span>' : '') +
        '</div>'
      : '';
    const end = right ? '<div class="pl-end">' + right + '</div>' : '';
    // Swipe-left tray revealed beneath the row: Edit (or Un-log for logged history) + danger Delete.
    const tray = '<span class="pl-swipe-actions" aria-hidden="true">' +
      (!logged
        ? '<button type="button" tabindex="-1" class="pl-swipe-btn pl-swipe-edit" data-pl-edit-item="' + esc(i.id) + '" aria-label="Edit ' + esc(i.name) + '">' + ico_("edit") + '<span>Edit</span></button>'
        : '<button type="button" tabindex="-1" class="pl-swipe-btn pl-swipe-unlog" data-pl-unlog-item="' + esc(i.id) + '" aria-label="Un-log ' + esc(i.name) + '">' + ico_("unlog") + '<span>Un-log</span></button>') +
      '<button type="button" tabindex="-1" class="pl-swipe-btn pl-swipe-del" data-pl-del-item="' + esc(i.id) + '" aria-label="Delete ' + esc(i.name) + '">' + ico_("trash") + '<span>Delete</span></button>' +
    '</span>';
    return '<div class="pl-swipe' + (sm.done ? " is-done" : "") + '" data-pl-swipe="' + esc(i.id) + '"' + sortAttrs + (sm.hidden ? " hidden" : "") + '>' +
      tray +
      '<div class="' + rowCls + '" data-pl-row="' + esc(i.id) + '">' +
        '<button type="button" class="pl-cb' + (checked ? " on" : "") + '" data-pl-check="' + esc(i.id) + '"' + (logged ? " disabled" : "") + ' aria-label="' + (checked ? "Uncheck" : "Check") + ' ' + esc(i.name) + '" aria-pressed="' + (checked ? "true" : "false") + '">' + (checked ? ico_("check") : "") + '</button>' +
        (itin
          ? (i.time ? '<span class="pl-time">' + esc(i.time) + '</span>' : '')
          : '<span class="pl-item-ico" aria-hidden="true">' + esc(ico) + '</span>') +
        '<div class="pl-main">' +
          '<div class="pl-name">' + (isHigh ? '<span class="pl-pri-star" aria-label="High priority" title="High priority">★</span>' : '') + esc(i.name) + '</div>' +
          (metaParts.length ? '<div class="pl-meta">' + esc(metaParts.join(" · ")) + '</div>' : '') +
          (i.note ? '<div class="pl-note">' + esc(i.note) + '</div>' : '') +
        '</div>' +
        end +
      '</div>' +
    '</div>';
  }
  function itemEditFormHtml_(l, i) {
    const dir = kindOf(l).save;
    const isInc = dir === "income";
    const showBought = dir !== "none";
    // Budget lists always show the price field when editing an item.
    const tracked = showBought && (isTracked_(l, i) || listBudget_(l) > 0);
    const hasAmt = Number(i.amount) > 0;
    const bought = tracked && !!i.checked;
    const canPay = canPayDir_(dir, bought);
    const amtVal = hasAmt ? Number(i.amount).toFixed(2) : "";
    const label = isInc ? "Already repaid" : "Already bought";
    const title = isInc ? "Save this repayment to Badjet as income" : "Save this purchase to Badjet as an expense";
    const hintTxt = editHintText_(dir, showBought, tracked, canPay);
    const hideLog = tracked ? "" : " hidden";
    const logToggle = showBought
      ? '<button type="button" class="pl-log-toggle" data-pl-log-toggle="1" aria-pressed="' + (tracked ? "true" : "false") + '" title="' + (isInc ? "Track this item and log it to Badjet as income" : "Track this item and log it to Badjet as an expense") + '">' + ico_("tag") + '<span>Log to Badjet</span></button>'
      : '';
    return '<form id="plEditItemForm" class="pl-add-form pl-item-edit" data-pl-dir="' + esc(dir) + '" data-pl-edit-item-form="' + esc(i.id) + '" data-pl-item-checked="' + (i.checked ? "1" : "0") + '" autocomplete="off">' +
      '<div class="pl-add-head">' +
        '<span class="pl-add-title">Edit item</span>' +
        '<span class="pl-head-actions">' +
          '<button type="button" class="btn btn--danger btn--icon pl-del pl-del-arm" data-pl-del-item="' + esc(i.id) + '" data-pl-del-confirm="1" aria-label="Delete ' + esc(i.name) + '" title="Delete item">' + ico_("trash") + '<span class="pl-del-arm-lbl" aria-hidden="true">Tap again</span></button>' +
          '<button type="button" class="btn btn--ghost btn--icon pl-add-close pl-close-btn" data-pl-save-edit-item="1" aria-label="Save item" title="Save">' + ico_("x") + '</button>' +
        '</span>' +
      '</div>' +
      '<div class="pl-input-wrap"><input id="plEditItemName" class="field pl-name-input" type="text" placeholder="Item name" maxlength="80" aria-label="Item name" value="' + esc(i.name || "") + '">' +
        clearFieldBtnHtml_("plEditItemName", "item name", !!i.name) + '</div>' +
      (kindOf(l) === KIND.itinerary ? timeFieldHtml_("plEditItemTime", i.time || "") : '') +
      '<div class="pl-input-wrap"><input id="plEditItemNote" class="field pl-note-input" type="text" placeholder="Note / remark (optional)" maxlength="120" aria-label="Note or remark" value="' + esc(i.note || "") + '">' +
        clearFieldBtnHtml_("plEditItemNote", "note", !!i.note) + '</div>' +
      itemExtrasHtml_("plEditItem", i.section || "", i.priority === "high", true, logToggle) + sectionOptionsHtml_(l) +
      (isInc ? '' : '<div' + (showBought ? ' data-pl-log-fields' + hideLog : '') + '>' + editCategoryTilesHtml_(i.category || "") + '</div>') +
      '<input type="hidden" id="plEditItemCat" value="' + esc(i.category || "") + '">' +
      (showBought
        ? '<div class="pl-amt-row' + (canPay ? ' has-pay' : '') + '" data-pl-log-fields' + hideLog + '>' +
            '<div class="amt-box pl-amt-box pl-amt-compact"><span class="amt-rm">RM</span><input type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" placeholder="0.00" class="f-amt" id="plEditItemAmt" value="' + esc(amtVal) + '" aria-label="' + (canPay ? (isInc ? "Repayment amount" : "Amount paid") : (isInc ? "Estimated amount" : "Estimated budget")) + '"></div>' +
            '<span class="pl-select-wrap pl-pay-wrap"' + (canPay ? '' : ' hidden') + '><select id="plEditItemMethod" class="field pl-select pl-method-select" aria-label="Pay with">' + methodOptionsHtml_(i.method || "") + '</select>' + ico_("chevron") + '</span>' +
          '</div>'
        : '') +
      '<div class="pl-item-edit-foot">' +
        (showBought ? '<button type="button" class="pl-bought-toggle" id="plEditItemBought" data-pl-bought-toggle="1" data-pl-log-only aria-pressed="' + (bought ? "true" : "false") + '"' + hideLog + ' title="' + title + '">' + label + '</button>' : '') +
        '<p class="pl-tray-note pl-add-hint">' + esc(hintTxt) + '</p>' +
      '</div>' +
    '</form>';
  }

  // ---------- Row gestures: swipe-to-reveal, tap-to-edit, long-press-drag reorder ----------
  function swipeWrap_(id) {
    if (!id) return null;
    const list = document.querySelectorAll("#view-planner .pl-swipe");
    for (let k = 0; k < list.length; k++) if (list[k].dataset.plSwipe === id) return list[k];
    return null;
  }
  function swipeWidth_(wrap) {
    const acts = wrap ? wrap.querySelector(".pl-swipe-actions") : null;
    return acts ? acts.offsetWidth : 0;
  }
  function setSwipeTray_(wrap, on) {
    if (!wrap) return;
    wrap.classList.toggle("is-open", !!on);
    const acts = wrap.querySelector(".pl-swipe-actions");
    if (!acts) return;
    acts.setAttribute("aria-hidden", on ? "false" : "true");
    Array.prototype.forEach.call(acts.querySelectorAll("button"), b => { b.tabIndex = on ? 0 : -1; });
  }
  function settleSwipe_(wrap) {
    if (!wrap) return;
    wrap.classList.remove("is-swiping");
    wrap.classList.add("is-settling");
    clearTimeout(wrap._plSettle);
    wrap._plSettle = setTimeout(() => wrap.classList.remove("is-settling"), 240);
  }
  function closeSwipe_(instant) {
    if (!swipedId) return;
    const wrap = swipeWrap_(swipedId);
    swipedId = null;
    if (!wrap) return;
    const row = wrap.querySelector(".pl-item");
    setSwipeTray_(wrap, false);
    if (row) {
      if (instant) {
        row.style.transition = "none";
        row.style.transform = "";
        requestAnimationFrame(() => { row.style.transition = ""; });
      } else {
        row.style.transform = "";
      }
    }
    settleSwipe_(wrap);
  }
  function resetRowGestures_() {
    swipedId = null;
    if (rowGesture) {
      const g = rowGesture;
      clearTimeout(g.timer);
      if (g.ghost && g.ghost.parentNode) g.ghost.parentNode.removeChild(g.ghost);
      if (g.wrap) g.wrap.classList.remove("drag-source", "is-swiping");
      document.documentElement.classList.remove("reorder-drag");
      rowGesture = null;
    }
    if (secGesture) {
      const s = secGesture;
      clearTimeout(s.timer);
      if (s.ghost && s.ghost.parentNode) s.ghost.parentNode.removeChild(s.ghost);
      if (s.head) s.head.classList.remove("drag-source");
      document.documentElement.classList.remove("reorder-drag");
      secGesture = null;
    }
  }
  // Which `.pl-swipe` wrapper hosts this touch/click target? Controls (checkbox, inputs, links) are excluded.
  function swipeWrapFor_(target) {
    if (!target || !target.closest) return null;
    if (target.closest(".pl-swipe-actions")) return null;
    if (target.closest("button, input, select, textarea, a, label, form")) return null;
    return target.closest(".pl-swipe");
  }
  function openItemEdit_(id) {
    const l = byId(activeId);
    if (!l) return;
    const it = l.items.find(x => x.id === id);
    if (!it || it.logged) return;
    swipedId = null;
    editItemId = it.id; addOpen = false;
    renderPlanner_();
  }
  // Visible scroll area below the sticky top bar and above the tab bar / software keyboard.
  function viewBounds_() {
    let bar = null;
    document.querySelectorAll(".topbar").forEach(b => { if (!bar && b.getClientRects().length) bar = b; });
    const top = (bar ? bar.getBoundingClientRect().bottom : 0) + 8;
    const vv = window.visualViewport;
    let bottom = vv ? (vv.offsetTop + vv.height) : window.innerHeight;
    const tabs = document.querySelector(".tabbar");
    if (tabs && tabs.getClientRects().length) {
      const tr = tabs.getBoundingClientRect().top;
      if (tr > top && tr < bottom) bottom = tr;
    }
    return { top, bottom };
  }
  // Keep the focused Planner text/amount input comfortably above the keyboard (with room below it
  // for suggestions/results). Runs after the keyboard has slid up, not on every keystroke.
  function keepPlannerFieldVisible_() {
    const el = document.activeElement;
    if (!el || !el.closest || !el.closest("#plannerLists")) return;
    if (!/^(INPUT|TEXTAREA)$/.test(el.tagName)) return;
    if (/^(date|checkbox|radio|button|file)$/.test(el.type || "")) return;
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) return;
    const { top, bottom } = viewBounds_();
    const avail = Math.max(120, bottom - top);
    const roomBelow = Math.min(avail * 0.3, 140);
    if (r.top >= top + 8 && r.bottom <= bottom - 12 - roomBelow) return;
    const wantTop = top + Math.min(avail * 0.25, 90);
    window.scrollBy({ top: Math.round(r.top - wantTop), behavior: "smooth" });
  }
  function scrollEditItemIntoView_() {
    requestAnimationFrame(() => {
      const form = document.getElementById("plEditItemForm");
      if (!form) return;
      const { top, bottom } = viewBounds_();
      const r = form.getBoundingClientRect();
      if (r.top >= top && r.bottom <= bottom - 12) return; // already fully on screen
      const avail = Math.max(0, bottom - top);
      // Fits on screen: centre it. Taller than the screen: put the header just under the top bar.
      const targetTop = top + (r.height < avail ? Math.max(0, (avail - r.height) / 2) : 0);
      window.scrollBy({ top: r.top - targetTop, behavior: "smooth" });
    });
  }
  function revealPlannerRow_(id) {
    if (!id) return;
    requestAnimationFrame(() => {
      const rows = document.querySelectorAll("#view-planner .pl-item[data-pl-row]");
      let row = null;
      for (let k = 0; k < rows.length; k++) if (rows[k].dataset.plRow === id) { row = rows[k]; break; }
      if (!row) return;
      const { top, bottom } = viewBounds_();
      const r = row.getBoundingClientRect();
      if (r.top >= top && r.bottom <= bottom - 12) return;
      const delta = r.top < top ? r.top - top - 16 : r.bottom - bottom + 24;
      window.scrollBy({ top: delta, behavior: "smooth" });
    });
  }

  // Row drag reorder: inside a section, rows swap only within the same priority tier (so pins never
  // snap back); across sections, dropping onto another section (row or header) moves the item there.
  function sameTier_(a, b) {
    return !!a && !!b && String(a.dataset.plPri || "") === String(b.dataset.plPri || "");
  }
  function canDragSort_(wrap) {
    if (!wrap || wrap.dataset.plSort !== "1" || !wrap.parentElement) return false;
    const box = wrap.parentElement;
    const peers = box.querySelectorAll('.pl-swipe[data-pl-sort="1"]');
    const heads = box.querySelectorAll('.pl-subsec[data-pl-sec-head]');
    return peers.length > 1 || heads.length > 1;
  }
  function secHeadOf_(target) {
    if (!target || !target.closest) return null;
    const h = target.closest(".pl-subsec[data-pl-sec-head]");
    return h && h.closest(".pl-group-open") ? h : null;
  }
  // A section block is its header plus every following sibling up to the next section header.
  function secBlockNodes_(head) {
    const out = [head];
    let n = head.nextElementSibling;
    while (n && !(n.classList && n.classList.contains("pl-subsec"))) { out.push(n); n = n.nextElementSibling; }
    return out;
  }
  function secBlockCollapsed_(head) {
    let n = head.nextElementSibling;
    while (n && !(n.classList && n.classList.contains("pl-subsec"))) {
      if (n.classList && n.classList.contains("pl-swipe")) return !!n.hidden;
      n = n.nextElementSibling;
    }
    return false;
  }
  function gestureStart_(wrap, x, y, touch, touchId) {
    if (rowGesture || secGesture || !wrap) return;
    const row = wrap.querySelector(".pl-item");
    if (!row) return;
    const openNow = swipedId === wrap.dataset.plSwipe;
    const baseX = openNow ? -swipeWidth_(wrap) : 0;
    const sortable = canDragSort_(wrap);
    const l0 = activeId ? byId(activeId) : null;
    const autoCat = !!(SHOW_GROUP_BY_CATEGORY && l0 && saveDir(l0) === "expense" && ui_().groupByCat[l0.id]);
    const g = {
      wrap: wrap, row: row, id: wrap.dataset.plSwipe, touch: !!touch, touchId: touchId,
      startX: x, startY: y, lastX: x, lastY: y, baseX: baseX, width: swipeWidth_(wrap),
      mode: "", moved: false, dx: 0, tx: baseX, timer: 0, ghost: null, grabX: 0, grabY: 0, startOrder: "",
      autoCat: autoCat, startSec: String(wrap.dataset.plSec || ""), dropSec: null, dropSet: false
    };
    rowGesture = g;
    // Long-press on an Open-section row starts drag reorder (mirrors the Log page hold-to-drag).
    if (sortable && !openNow) {
      g.timer = setTimeout(() => { if (rowGesture === g && !g.mode) startRowDrag_(g); }, 420);
    }
  }
  function gestureMove_(x, y, ev) {
    const g = rowGesture;
    if (!g) return;
    g.lastX = x; g.lastY = y;
    if (g.mode === "drag") {
      if (ev && ev.cancelable) ev.preventDefault();
      dragRowMove_(g, x, y);
      return;
    }
    const dx = x - g.startX, dy = y - g.startY;
    g.dx = dx;
    if (!g.mode) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      clearTimeout(g.timer);
      // Direction lock: horizontal = swipe reveal (leftward, or rightward when a row is already open).
      if (Math.abs(dx) > Math.abs(dy) && (dx < 0 || g.baseX < 0)) {
        g.mode = "swipe";
        if (swipedId && swipedId !== g.id) closeSwipe_(true);
        g.wrap.classList.add("is-swiping");
      } else {
        g.mode = "scroll";
        rowGesture = null;
        return;
      }
    }
    if (g.mode === "swipe") {
      if (ev && ev.cancelable) ev.preventDefault();
      g.moved = true;
      const tx = Math.max(-g.width, Math.min(0, g.baseX + dx));
      g.tx = tx;
      g.row.style.transform = "translate3d(" + tx + "px,0,0)";
    }
  }
  function gestureEnd_(cancelled) {
    const g = rowGesture;
    if (!g) return;
    clearTimeout(g.timer);
    if (g.mode === "drag") { finishRowDrag_(g, !cancelled); return; }
    rowGesture = null;
    if (g.mode !== "swipe") return;
    const wrap = g.wrap;
    const keepOpen = cancelled ? g.baseX < 0
      : (g.baseX < 0 ? g.dx < g.width * 0.4 : g.tx <= -g.width * 0.45);
    if (keepOpen) {
      swipedId = g.id;
      setSwipeTray_(wrap, true);
      g.row.style.transform = "translate3d(" + (-g.width) + "px,0,0)";
    } else {
      if (swipedId === g.id) swipedId = null;
      setSwipeTray_(wrap, false);
      g.row.style.transform = "";
    }
    settleSwipe_(wrap);
    suppressClickUntil = Date.now() + 350;
  }

  function startRowDrag_(g) {
    if (rowGesture !== g || g.mode) return;
    g.mode = "drag";
    g.moved = false;
    const rect = g.row.getBoundingClientRect();
    const ed = g.wrap.closest(".pl-inline-editor");
    let bg = ed ? String(getComputedStyle(ed).getPropertyValue("--pl-row-bg") || "").trim() : "";
    if (!bg) bg = "var(--bg-elevated)";
    const ghost = g.row.cloneNode(true);
    ghost.classList.add("drag-ghost", "pl-drag-ghost");
    ghost.removeAttribute("data-pl-row");
    ghost.style.width = rect.width + "px";
    ghost.style.height = rect.height + "px";
    ghost.style.left = "0px";
    ghost.style.top = "0px";
    ghost.style.background = bg;
    // Keep the ghost inside #view-planner so the planner-scoped row styles apply to it.
    (document.getElementById("view-planner") || document.body).appendChild(ghost);
    g.ghost = ghost;
    g.grabX = g.lastX - rect.left;
    g.grabY = g.lastY - rect.top;
    g.startOrder = Array.from(g.wrap.parentElement.querySelectorAll('.pl-swipe[data-pl-sort="1"]'))
      .map(w => w.dataset.plSwipe).join("|");
    g.wrap.classList.add("drag-source");
    document.documentElement.classList.add("reorder-drag");
    dragRowMove_(g, g.lastX, g.lastY);
    try { if (navigator.vibrate) navigator.vibrate(10); } catch (e) {}
  }
  function dragRowMove_(g, x, y) {
    if (!g.ghost) return;
    g.ghost.style.transform = "translate3d(" + (x - g.grabX) + "px," + (y - g.grabY) + "px,0) scale(1.03)";
    const vh = window.innerHeight || 0;
    if (y < 90) window.scrollBy(0, -12);
    else if (vh && y > vh - 120) window.scrollBy(0, 12);
    const under = document.elementFromPoint(x, y);
    const container = g.wrap.parentElement;
    if (!under || !container) return;
    // Dropping onto a section header moves the item to the end of that section (works when it's
    // empty or collapsed too).
    const head = secHeadOf_(under);
    if (head && container.contains(head)) {
      if (String(head.dataset.plSecHead) === String(g.wrap.dataset.plSec || "")) return;
      const nodes = secBlockNodes_(head);
      // Append to the open part of the section (before its first done row, if any).
      let ref = nodes[nodes.length - 1].nextSibling;
      for (let k = 1; k < nodes.length; k++) {
        if (nodes[k].classList && nodes[k].classList.contains("is-done")) { ref = nodes[k]; break; }
      }
      if (ref === g.wrap) return;
      g.moved = true;
      g.dropSec = String(head.dataset.plSecHead);
      g.dropSet = true;
      g.wrap.hidden = secBlockCollapsed_(head);
      container.insertBefore(g.wrap, ref);
      return;
    }
    const target = under.closest ? under.closest('.pl-swipe[data-pl-sort="1"]') : null;
    if (!target || target === g.wrap || !container.contains(target)) return;
    const sameSec = String(target.dataset.plSec || "") === String(g.wrap.dataset.plSec || "");
    if (sameSec && !sameTier_(target, g.wrap)) return; // stay inside your priority tier within a section
    const r = target.getBoundingClientRect();
    g.moved = true;
    g.dropSec = String(target.dataset.plSec || "");
    g.dropSet = true;
    g.wrap.hidden = false;
    if (y > r.top + r.height / 2) container.insertBefore(g.wrap, target.nextSibling);
    else container.insertBefore(g.wrap, target);
  }
  // Persist the DOM order of all task rows in the open group (open + done tasks). Ready-to-log and
  // Logged items stay in their existing relative order after them.
  function commitTaskOrder_(l, container) {
    if (!l || !container) return false;
    const rows = Array.from(container.querySelectorAll(".pl-swipe[data-pl-swipe]"));
    const map = {};
    l.items.forEach(it => { map[it.id] = it; });
    const ordered = rows.map(w => map[w.dataset.plSwipe]).filter(Boolean);
    if (ordered.length !== taskItems_(l).length) return false;
    const inDom = {};
    ordered.forEach(it => { inDom[it.id] = true; });
    l.items = ordered.concat(l.items.filter(it => !inDom[it.id]));
    return true;
  }
  function finishRowDrag_(g, commit) {
    rowGesture = null;
    if (g.ghost && g.ghost.parentNode) g.ghost.parentNode.removeChild(g.ghost);
    if (g.wrap) { g.wrap.classList.remove("drag-source"); g.wrap.hidden = false; }
    document.documentElement.classList.remove("reorder-drag");
    suppressClickUntil = Date.now() + 400;
    const container = g.wrap && g.wrap.parentElement;
    const order = container
      ? Array.from(container.querySelectorAll('.pl-swipe[data-pl-sort="1"]')).map(w => w.dataset.plSwipe).join("|")
      : "";
    const l = activeId ? byId(activeId) : null;
    const secChanged = !!(g.dropSet && String(g.dropSec || "") !== String(g.startSec || ""));
    if (!l || !commit || !g.moved || (order === g.startOrder && !secChanged)) { if (l) renderPlanner_(); else resetRowGestures_(); return; }
    if (!commitTaskOrder_(l, container)) { renderPlanner_(); return; }
    if (secChanged) {
      const moved = l.items.find(it => it.id === g.id);
      if (moved) {
        const key = String(g.dropSec || "");
        if (g.autoCat) moved.category = key;            // category mode: section == category
        else moved.section = key.slice(0, 40);          // manual sections: assign the Section field
        moved.updatedAt = new Date().toISOString();
      }
    }
    localSave(l);
  }
  // Section-header drag: long-press a section header (~0.42 s) then drag up/down to reorder whole
  // sections (header + its rows travel together). A quick tap toggles collapse instead.
  function secStart_(head, x, y, touch, touchId) {
    if (secGesture || rowGesture || editItemId != null) return;
    const box = head.closest(".pl-group-open");
    if (!box) return;
    const heads = box.querySelectorAll(".pl-subsec[data-pl-sec-head]");
    if (heads.length < 2) return;
    const g = {
      head: head, box: box, touch: !!touch, touchId: touchId,
      startX: x, startY: y, lastX: x, lastY: y, active: false, timer: 0, ghost: null, grabX: 0, grabY: 0, startOrder: ""
    };
    secGesture = g;
    g.timer = setTimeout(() => { if (secGesture === g && !g.active) secActivate_(g); }, 420);
  }
  function secActivate_(g) {
    if (secGesture !== g || g.active || !g.head.isConnected) return;
    g.active = true;
    const rect = g.head.getBoundingClientRect();
    const ed = g.head.closest(".pl-inline-editor");
    let bg = ed ? String(getComputedStyle(ed).getPropertyValue("--pl-row-bg") || "").trim() : "";
    if (!bg) bg = "var(--bg-elevated)";
    const ghost = g.head.cloneNode(true);
    ghost.classList.add("pl-sec-ghost");
    ghost.removeAttribute("data-pl-sec-head");
    ghost.removeAttribute("data-pl-sec-toggle");
    ghost.style.width = rect.width + "px";
    ghost.style.height = rect.height + "px";
    ghost.style.left = "0px";
    ghost.style.top = "0px";
    ghost.style.background = bg;
    (document.getElementById("view-planner") || document.body).appendChild(ghost);
    g.ghost = ghost;
    g.grabX = g.lastX - rect.left;
    g.grabY = g.lastY - rect.top;
    g.startOrder = Array.from(g.box.querySelectorAll(".pl-subsec[data-pl-sec-head]")).map(h => h.dataset.plSecHead).join("|");
    g.head.classList.add("drag-source");
    document.documentElement.classList.add("reorder-drag");
    secMove_(g, g.lastX, g.lastY);
    try { if (navigator.vibrate) navigator.vibrate(10); } catch (e) {}
  }
  function secMove_(g, x, y) {
    g.lastX = x; g.lastY = y;
    if (!g.active) return;
    if (g.ghost) g.ghost.style.transform = "translate3d(" + (x - g.grabX) + "px," + (y - g.grabY) + "px,0) scale(1.02)";
    const vh = window.innerHeight || 0;
    if (y < 90) window.scrollBy(0, -12);
    else if (vh && y > vh - 120) window.scrollBy(0, 12);
    const under = document.elementFromPoint(x, y);
    if (!under || !g.box.contains(under)) return;
    // Target section = the header under the pointer, or the section that owns the row under it.
    let target = secHeadOf_(under);
    if (!target) {
      const row = under.closest ? under.closest(".pl-swipe") : null;
      if (row) {
        let h = row.previousElementSibling;
        while (h && !(h.classList && h.classList.contains("pl-subsec"))) h = h.previousElementSibling;
        if (h && h.dataset && h.dataset.plSecHead != null) target = h;
      }
    }
    if (!target || target === g.head || !g.box.contains(target)) return;
    const tNodes = secBlockNodes_(target);
    const top = tNodes[0].getBoundingClientRect().top;
    const bottom = tNodes[tNodes.length - 1].getBoundingClientRect().bottom;
    const ref = y > (top + bottom) / 2 ? tNodes[tNodes.length - 1].nextElementSibling : target;
    const nodes = secBlockNodes_(g.head);
    if (ref && nodes.indexOf(ref) !== -1) return; // already in place
    const frag = document.createDocumentFragment();
    nodes.forEach(n => frag.appendChild(n));
    g.box.insertBefore(frag, ref);
  }
  function secEnd_(commit) {
    const g = secGesture;
    if (!g) return;
    secGesture = null;
    clearTimeout(g.timer);
    if (g.ghost && g.ghost.parentNode) g.ghost.parentNode.removeChild(g.ghost);
    if (g.head) g.head.classList.remove("drag-source");
    document.documentElement.classList.remove("reorder-drag");
    if (!g.active) return;
    suppressClickUntil = Date.now() + 400;
    const box = g.box;
    const l = activeId ? byId(activeId) : null;
    if (!commit || !l || !g.head.isConnected) { if (l) renderPlanner_(); return; }
    const order = Array.from(box.querySelectorAll(".pl-subsec[data-pl-sec-head]")).map(h => h.dataset.plSecHead).join("|");
    if (order === g.startOrder) { renderPlanner_(); return; }
    // Open + done rows now sit in the dragged section order; saving that array order persists the sections.
    if (!commitTaskOrder_(l, box)) { renderPlanner_(); return; }
    localSave(l);
  }
  function initSectionGestures_(listBox) {
    listBox.addEventListener("touchstart", e => {
      if (e.touches.length !== 1 || rowGesture || secGesture || Date.now() < suppressClickUntil) return;
      const head = secHeadOf_(e.target);
      if (!head) return;
      const t = e.touches[0];
      secStart_(head, t.clientX, t.clientY, true, t.identifier);
    }, { passive: true });
    listBox.addEventListener("touchmove", e => {
      const g = secGesture;
      if (!g || !g.touch) return;
      const list = e.touches && e.touches.length ? Array.from(e.touches) : [];
      const t = list.find(x => x.identifier === g.touchId) || list[0];
      if (!t) return;
      if (!g.active) {
        if (Math.abs(t.clientX - g.startX) > 8 || Math.abs(t.clientY - g.startY) > 8) { clearTimeout(g.timer); secGesture = null; }
        return;
      }
      if (e.cancelable) e.preventDefault();
      secMove_(g, t.clientX, t.clientY);
    }, { passive: false });
    listBox.addEventListener("touchend", e => {
      const g = secGesture;
      if (!g || !g.touch) return;
      const changed = e.changedTouches && Array.from(e.changedTouches);
      if (changed && !changed.some(x => x.identifier === g.touchId)) return;
      secEnd_(true);
    }, { passive: true });
    listBox.addEventListener("touchcancel", () => {
      const g = secGesture;
      if (!g || !g.touch) return;
      secEnd_(false);
    }, { passive: true });
    listBox.addEventListener("mousedown", e => {
      if (e.button !== 0 || rowGesture || secGesture || Date.now() < suppressClickUntil) return;
      const head = secHeadOf_(e.target);
      if (!head) return;
      secStart_(head, e.clientX, e.clientY, false, 0);
    });
    document.addEventListener("mousemove", e => {
      const g = secGesture;
      if (!g || g.touch) return;
      if (!g.active) {
        if (Math.abs(e.clientX - g.startX) < 5 && Math.abs(e.clientY - g.startY) < 5) return;
        clearTimeout(g.timer); secGesture = null;
        return;
      }
      e.preventDefault();
      secMove_(g, e.clientX, e.clientY);
    });
    document.addEventListener("mouseup", () => {
      const g = secGesture;
      if (!g || g.touch) return;
      secEnd_(true);
    });
    window.addEventListener("blur", () => {
      const g = secGesture;
      if (!g || g.touch) return;
      secEnd_(false);
    });
  }

  function initRowGestures_(listBox) {
    listBox.addEventListener("touchstart", e => {
      if (e.touches.length !== 1 || rowGesture || secGesture) return;
      const t = e.touches[0];
      if (swipedId) {
        if (e.target.closest && e.target.closest(".pl-swipe-actions")) return; // tray buttons stay tappable
        const openWrap = swipeWrapFor_(e.target);
        if (openWrap && openWrap.dataset.plSwipe === swipedId) {
          // Touching the open row itself: a tap closes it, a rightward drag slides it closed.
          gestureStart_(openWrap, t.clientX, t.clientY, true, t.identifier);
          return;
        }
        closeSwipe_();
        suppressClickUntil = Date.now() + 350;
        return;
      }
      const wrap = swipeWrapFor_(e.target);
      if (wrap) gestureStart_(wrap, t.clientX, t.clientY, true, t.identifier);
    }, { passive: true });
    listBox.addEventListener("touchmove", e => {
      const g = rowGesture;
      if (!g || !g.touch) return;
      const list = e.touches && e.touches.length ? Array.from(e.touches) : [];
      const t = list.find(x => x.identifier === g.touchId) || list[0];
      if (t) gestureMove_(t.clientX, t.clientY, e);
    }, { passive: false });
    listBox.addEventListener("touchend", e => {
      const g = rowGesture;
      if (!g || !g.touch) return;
      const changed = e.changedTouches && Array.from(e.changedTouches);
      if (changed && !changed.some(x => x.identifier === g.touchId)) return;
      gestureEnd_(false);
    }, { passive: true });
    listBox.addEventListener("touchcancel", () => {
      const g = rowGesture;
      if (!g || !g.touch) return;
      gestureEnd_(true);
    }, { passive: true });
    // Mouse equivalents so desktop can reveal the tray by dragging and can hold-to-reorder too.
    listBox.addEventListener("mousedown", e => {
      if (e.button !== 0 || rowGesture || secGesture) return;
      if (swipedId) {
        if (e.target.closest && e.target.closest(".pl-swipe-actions")) return;
        const openWrap = swipeWrapFor_(e.target);
        if (openWrap && openWrap.dataset.plSwipe === swipedId) {
          gestureStart_(openWrap, e.clientX, e.clientY, false, 0);
          return;
        }
        closeSwipe_();
        suppressClickUntil = Date.now() + 300;
        return;
      }
      const wrap = swipeWrapFor_(e.target);
      if (wrap) gestureStart_(wrap, e.clientX, e.clientY, false, 0);
    });
    document.addEventListener("mousemove", e => {
      const g = rowGesture;
      if (!g || g.touch) return;
      gestureMove_(e.clientX, e.clientY, e);
    });
    document.addEventListener("mouseup", () => {
      const g = rowGesture;
      if (!g || g.touch) return;
      gestureEnd_(false);
    });
    window.addEventListener("blur", () => {
      if (rowGesture && !rowGesture.touch) gestureEnd_(true);
    });
    window.addEventListener("scroll", () => {
      if (!rowGesture && swipedId) closeSwipe_();
    }, true);
  }

  // ---------- Sheet events ----------
  function parseAmount_(v) {
    const s = String(v == null ? "" : v).replace(/[^0-9.]/g, "");
    if (!s) return null;
    const n = Number(s);
    return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
  }
  function onSheetClick_(e) {
    // Synthetic click tail of a swipe/drag/long-press gesture — swallow it.
    if (Date.now() < suppressClickUntil) return;
    // Tap the row body (not the checkbox or any control) to edit the item inline.
    const rowEl = e.target.closest ? e.target.closest(".pl-item[data-pl-row]") : null;
    if (rowEl && !e.target.closest("button, input, select, textarea, a, label, form")) {
      if (swipedId) { closeSwipe_(); return; }
      openItemEdit_(rowEl.dataset.plRow);
      return;
    }
    // Whole date chip opens the native picker (not just the input overlay area).
    const chip = e.target.closest ? e.target.closest(".pl-date-chip") : null;
    if (chip) {
      const inp = chip.querySelector("input");
      if (inp) {
        e.preventDefault();
        try { if (typeof inp.showPicker === "function") inp.showPicker(); else inp.focus(); } catch (err) { try { inp.focus(); } catch (e2) {} }
      }
      return;
    }
    const b = e.target.closest("button");
    if (!b) return;
    if (swipedId) closeSwipe_();
    if (b.dataset.plClearField != null) {
      const inp = $(b.dataset.plClearField);
      if (inp) {
        inp.value = "";
        clearFieldMissing_(inp);
        const wrap = b.closest(".pl-input-wrap");
        if (wrap) wrap.classList.remove("has-val");
        b.hidden = true;
        try { inp.focus({ preventScroll: true }); } catch (err) {}
      }
      return;
    }
    if (b.dataset.plSetColor != null) {
      if (!activeId) {
        // New list panel: keep the picked color on the draft so it survives icon/date edits.
        if (!newDraft) newDraft = { title: "", start: todayISO(), icon: "📝", kind: "custom", color: "" };
        syncSheetDraft_();
        newDraft.color = b.dataset.plSetColor;
        renderPlanner_();
        return;
      }
      const l = byId(activeId);
      if (!l) return;
      syncSheetDraft_();
      const dEl = $("plEditDate");
      if (dEl && isIso(dEl.value)) l.start = dEl.value;
      l.color = b.dataset.plSetColor;
      localSave(l);
      return;
    }
    if (b.dataset.plPriToggle != null) {
      const on = b.getAttribute("aria-pressed") === "true";
      b.setAttribute("aria-pressed", on ? "false" : "true");
      return;
    }
    if (b.dataset.plSecTab != null) {
      const l = byId(activeId);
      if (!l) return;
      const ui = ui_();
      ui.activeSection[l.id] = b.dataset.plSecTab;
      editItemId = null;
      persistUi_();
      renderPlanner_();
      return;
    }
    if (b.dataset.plSecToggle != null) {
      const l = byId(activeId);
      if (!l) return;
      const ui = ui_();
      const mode = (SHOW_GROUP_BY_CATEGORY && saveDir(l) === "expense" && ui.groupByCat[l.id]) ? "cat" : "sec";
      const key = b.dataset.plSecToggle;
      const ck = l.id + "|" + mode + "|" + key;
      const willCollapse = !ui.sectionCollapsed[ck];
      if (toggleSectionAnimated_(b, l, ui, ck, mode, key, willCollapse)) return;
      if (willCollapse && editItemId) {
        const it = l.items.find(x => x.id === editItemId);
        if (it && secKeyOf_(it, mode === "cat") === key) editItemId = null;
      }
      if (willCollapse) ui.sectionCollapsed[ck] = true; else delete ui.sectionCollapsed[ck];
      persistUi_();
      renderPlanner_();
      return;
    }
    if (b.dataset.plToggleGbc != null) {
      const id = b.dataset.plToggleGbc;
      const ui = ui_();
      if (ui.groupByCat[id]) delete ui.groupByCat[id]; else ui.groupByCat[id] = true;
      persistUi_();
      renderPlanner_();
      return;
    }
    if (b.dataset.plLogToggle != null) {
      const form = b.closest("form");
      if (!form) return;
      const on = b.getAttribute("aria-pressed") !== "true";
      b.setAttribute("aria-pressed", on ? "true" : "false");
      // Turning logging on for an item that's already ticked/done starts it as "Already bought".
      const tg = form.querySelector(".pl-bought-toggle");
      if (on && tg && form.dataset.plItemChecked === "1") tg.setAttribute("aria-pressed", "true");
      syncLogUi_(form);
      return;
    }
    if (b.dataset.plCalc != null) {
      const box = b.closest(".pl-tray-row") || b.closest("form") || b.closest(".pl-add-form");
      if (box && typeof openCalc === "function") openCalc(box);
      return;
    }
    if (b.dataset.plBoughtToggle != null) {
      const on = b.getAttribute("aria-pressed") === "true";
      b.setAttribute("aria-pressed", on ? "false" : "true");
      syncBoughtUi_(b.closest("form"));
      return;
    }
    if (b.dataset.plEditCat != null) {
      const form = b.closest("form");
      if (!form) return;
      const cur = form.querySelector("#plEditItemCat");
      const val = b.dataset.plEditCat;
      setEditCat_(form, cur && cur.value === val ? "" : val);
      return;
    }
    if (b.dataset.plSaveEditItem != null) {
      const form = b.closest("form");
      if (form) submitItemEdit_(form);
      return;
    }
    if (b.dataset.plSugg != null) {
      const inp = $("plAddName"), catSel = $("plAddCat"), box = $("plSuggest");
      if (inp) inp.value = b.dataset.plSugg;
      if (catSel && b.dataset.plSuggCat) catSel.value = b.dataset.plSuggCat;
      if (box) { box.hidden = true; box.innerHTML = ""; }
      catalogOpen = false; onlineState = null;
      renderCatalogPanel_(); renderOnlinePanel_();
      const ct = document.querySelector("#plAddForm .pl-lookup-btn[data-pl-catalog-toggle]");
      if (ct) ct.setAttribute("aria-expanded", "false");
      const amt = $("plAddAmt");
      if (amt) setTimeout(() => { try { amt.focus({ preventScroll: true }); } catch (e) {} }, 20);
      return;
    }
    if (b.dataset.plCatalogToggle != null) {
      catalogOpen = !catalogOpen;
      renderCatalogPanel_();
      const ct = document.querySelector("#plAddForm .pl-lookup-btn[data-pl-catalog-toggle]");
      if (ct) ct.setAttribute("aria-expanded", catalogOpen ? "true" : "false");
      return;
    }
    if (b.dataset.plOnlineLookup != null) {
      const inp = $("plAddName");
      const q = inp ? inp.value.trim() : "";
      if (!q) { if (inp) inp.focus(); toast("Type a product name first, e.g. Milo", { ms: 2400 }); return; }
      onlineLookup_(q);
      return;
    }
    if (b.dataset.plOnlineClose != null) {
      onlineState = null;
      renderOnlinePanel_();
      return;
    }
    if (b.dataset.plOnlinePick != null) {
      const r = onlineState && onlineState.results[Number(b.dataset.plOnlinePick)];
      if (!r) return;
      const form = b.closest("form");
      const inp = $("plAddName"), catSel = $("plAddCat");
      let nm = r.name + (r.qty && r.name.toLowerCase().indexOf(r.qty.toLowerCase()) < 0 ? " " + r.qty : "");
      nm = nm.trim().slice(0, 80);
      if (inp) inp.value = nm;
      if (catSel) {
        const res = resolveCategoryItem_(nm, "");
        const guessed = res.cat || guessCatalogCategory_(nm);
        if (guessed) catSel.value = guessed;
      }
      // A store price fills the price field and opens it (Log to Badjet on) so it counts against the budget.
      if (r.price > 0 && form) {
        const amt = $("plAddAmt");
        if (amt) amt.value = Number(r.price).toFixed(2);
        const tg = form.querySelector("[data-pl-log-toggle]");
        if (tg && tg.getAttribute("aria-pressed") !== "true") {
          tg.setAttribute("aria-pressed", "true");
          syncLogUi_(form);
        }
      }
      onlineState = null; catalogOpen = false;
      renderOnlinePanel_(); renderCatalogPanel_();
      const box = $("plSuggest"); if (box) { box.hidden = true; box.innerHTML = ""; }
      const amt = $("plAddAmt");
      if (amt) setTimeout(() => { try { amt.focus({ preventScroll: true }); } catch (e) {} }, 20);
      return;
    }
    if (b.dataset.plClose != null) {
      if (activeId && editMode) {
        // Edit mode ✕ saves list changes and returns to the expanded list view (not back to main page).
        if (!commitListEdit_()) return;
        editMode = false; editItemId = null;
        renderPlanner_();
      } else if (activeId) collapseActiveEditor_();
      else closeSheet_();
      return;
    }
    if (b.dataset.plClearTitle != null) {
      const inp = $("plTitleInput") || $("plEditTitle");
      if (inp) {
        inp.value = "";
        clearFieldMissing_(inp);
        if (!activeId && newDraft) newDraft.title = "";
        try { inp.focus({ preventScroll: true }); } catch (e) {}
      }
      return;
    }
    if (b.dataset.plEdit != null) {
      syncSheetDraft_();
      editMode = !editMode;
      emojiOpen = false;
      if (!editMode) editItemId = null;
      renderPlanner_();
      return;
    }
    if (b.dataset.plToggleAdd != null) {
      addOpen = !addOpen;
      if (addOpen) editItemId = null;
      catalogOpen = false; onlineState = null;
      renderPlanner_();
      return;
    }
    if (b.dataset.plToggleEmoji != null) {
      syncSheetDraft_();
      emojiOpen = !emojiOpen;
      renderPlanner_();
      return;
    }
    if (b.dataset.plEmoji != null) {
      syncSheetDraft_();
      const e = b.dataset.plEmoji, kind = b.dataset.plEmojiKind || "custom";
      emojiOpen = false;
      if (!activeId) {
        if (!newDraft) newDraft = { title: "", start: todayISO(), icon: "📝", kind: "custom", color: "" };
        if (newDraft.color == null) newDraft.color = "";
        newDraft.icon = e; newDraft.kind = kind;
        renderPlanner_();
      } else {
        const l = byId(activeId);
        if (l) { l.icon = e; l.kind = kind; localSave(l); }
      }
      return;
    }
    if (b.dataset.plCreate != null) {
      const titleInp = $("plTitleInput");
      const title = titleInp ? titleInp.value.trim() : "";
      if (!title) { markFieldMissing_(titleInp); toast("List name is required.", { ms: 2200 }); return; }
      const d = newDraft || { start: todayISO(), icon: "📝", kind: "custom", color: "" };
      const dateInp = $("plNewDate");
      const budgetInp = $("plNewBudget");
      const budgetVal = budgetInp ? parseAmount_(budgetInp.value) : (Number(d.budget) > 0 ? Number(d.budget) : null);
      const now = new Date().toISOString();
      const choice = choiceFor(d.icon);
      const l = {
        id: uuid(), title: title, kind: d.kind || choice.kind || "custom", start: dateInp ? dateInp.value : (d.start || ""), end: "",
        icon: d.icon || "📝", isTemplate: false, archived: false, notes: "", createdAt: now, updatedAt: now, revision: 0, color: colorId_(d), budget: budgetVal, items: []
      };
      lists.push(l); persist();
      activeId = l.id; editingNew = false; emojiOpen = false; editMode = false; addOpen = true;
      catalogOpen = false; onlineState = null;
      localSave(l);
      const addInp = $("plAddName");
      if (addInp) setTimeout(() => { try { addInp.focus({ preventScroll: true }); } catch (e) {} }, 60);
      return;
    }
    if (b.dataset.plDelList != null) {
      const l = byId(b.dataset.plDelList);
      if (!l) return;
      // Delete list (Edit mode header, beside Save & close): two-tap confirm instead of an immediate
      // delete or blocking prompt. Logged Badjet entries are never touched by deleting a list.
      if (b.getAttribute("data-armed") !== "1") {
        b.setAttribute("data-armed", "1");
        b.classList.add("armed");
        b.setAttribute("aria-label", "Tap again to delete " + (l.title || "list"));
        b.title = "Tap again to delete list · logged Badjet entries stay";
        return;
      }
      localDelete(l.id);
      return;
    }
    if (b.dataset.plCheck != null) {
      const l = byId(activeId);
      if (!l) return;
      const it = l.items.find(x => x.id === b.dataset.plCheck);
      if (!it || it.logged) return;
      it.checked = !it.checked;
      it.paidDate = it.checked ? (isIso(it.paidDate) ? it.paidDate : todayISO()) : "";
      localSave(l);
      return;
    }
    if (b.dataset.plEditItem != null) {
      swipedId = null;
      openItemEdit_(b.dataset.plEditItem);
      return;
    }
    if (b.dataset.plDelItem != null) {
      const l = byId(activeId);
      if (!l) return;
      const it = l.items.find(x => x.id === b.dataset.plDelItem);
      if (!it) return;
      // A logged item linked to a Badjet entry asks whether the expense goes too (swipe Delete);
      // unlinked logged items and plain items keep the existing behaviour below.
      if (it.logged && it.linkedEntryId && !b.dataset.plDelConfirm) {
        swipedId = null;
        openDelLoggedModal_(l, it, "delete");
        return;
      }
      // Trash inside the Edit item header: two-tap confirm (mirrors the expense edit Delete button).
      // Swipe-tray Delete and the Ready-to-log tray remove button stay one-tap.
      if (b.dataset.plDelConfirm != null && b.getAttribute("data-armed") !== "1") {
        b.setAttribute("data-armed", "1");
        b.classList.add("armed");
        const nm = (l.items.find(x => x.id === b.dataset.plDelItem) || {}).name || "";
        b.setAttribute("aria-label", "Tap again to delete " + nm);
        b.title = "Tap again to delete";
        return;
      }
      if (editItemId === b.dataset.plDelItem) editItemId = null;
      swipedId = null;
      l.items = l.items.filter(x => x.id !== b.dataset.plDelItem);
      localSave(l);
      return;
    }
    if (b.dataset.plUnlogItem != null) {
      const l = byId(activeId);
      if (!l) return;
      const it = l.items.find(x => x.id === b.dataset.plUnlogItem);
      if (!it || !it.logged) return;
      swipedId = null;
      // Linked to a Badjet entry: deleting that entry is part of un-logging, so confirm first.
      // Unlinked logged items ("Just mark repaid" / legacy) simply move back to Ready to log.
      if (it.linkedEntryId) {
        openDelLoggedModal_(l, it, "unlog");
        return;
      }
      unlogItem_(it);
      localSave(l);
      toast("↩️ Un-logged “" + esc(it.name || "item") + "” · back in " + openLabelOf_(l), { ms: 2600 });
      return;
    }
    if (b.dataset.plSaveTray != null) {
      const l = byId(b.dataset.plSaveTray);
      if (l) saveTray_(l, false);
      return;
    }
    if (b.dataset.plMarkRepaid != null) {
      const l = byId(b.dataset.plMarkRepaid);
      if (l) saveTray_(l, true);
      return;
    }
  }
  // ---------- Removing a logged item: keep the Badjet entry, or delete it with the item ----------
  let delLoggedCtx = null;
  let delLoggedBusy = false;
  function initDelLoggedModal_() {
    const modal = $("plDelLoggedModal");
    if (!modal) return;
    const close = () => { modal.hidden = true; delLoggedCtx = null; };
    const closeBtn = $("plDelLoggedClose"), cancelBtn = $("plDelLoggedCancel");
    if (closeBtn) closeBtn.addEventListener("click", close);
    if (cancelBtn) cancelBtn.addEventListener("click", close);
    modal.addEventListener("click", e => { if (e.target === modal) close(); });
    const only = $("plDelLoggedOnly"), both = $("plDelLoggedBoth");
    if (only) only.addEventListener("click", () => {
      const ctx = delLoggedCtx;
      close();
      if (ctx && removeLoggedItem_(ctx)) toast("Removed “" + esc(ctx.itemName) + "” from the list · Badjet entry kept", { ms: 2600 });
    });
    if (both) both.addEventListener("click", () => {
      const ctx = delLoggedCtx;
      close();
      if (!ctx) return;
      if (ctx.mode === "unlog") unlogItemWithEntry_(ctx);
      else deleteLoggedItemWithEntry_(ctx);
    });
  }
  // mode "delete": remove the list item (keep or delete its Badjet entry).
  // mode "unlog": keep the list item and move it back to Ready to log (deleting its Badjet entry).
  function openDelLoggedModal_(l, it, mode) {
    const modal = $("plDelLoggedModal");
    if (!modal) return;
    const isInc = kindOf(l).save === "income";
    const unlog = mode === "unlog";
    const what = isInc ? "income" : "an expense";
    const entryWhat = isInc ? "income entry" : "expense";
    const amt = Number(it.amount) > 0 ? " (" + rm(it.amount) + ")" : "";
    const name = it.name || "This item";
    delLoggedCtx = {
      mode: unlog ? "unlog" : "delete",
      listId: l.id, itemId: it.id, entryId: it.linkedEntryId, itemName: it.name || "item", isIncome: isInc
    };
    const title = $("plDelLoggedTitle");
    if (title) title.textContent = unlog ? "Un-log item?" : "Remove logged item?";
    const text = $("plDelLoggedText");
    if (text) {
      text.textContent = unlog
        ? "“" + name + "” was logged to Badjet as " + what + amt + ". Un-logging deletes that " + entryWhat + " from Badjet and puts the item back in " + openLabelOf_(l) + " as not bought, so you can edit it and tick it again to log."
        : "“" + name + "” was logged to Badjet as " + what + amt + ". Keep that entry and remove only the list item, or delete both.";
    }
    const both = $("plDelLoggedBoth");
    if (both) {
      both.textContent = unlog
        ? (isInc ? "Un-log & delete income" : "Un-log & delete expense")
        : (isInc ? "Remove & delete income" : "Remove & delete expense");
      both.disabled = false;
    }
    const only = $("plDelLoggedOnly");
    if (only) { only.hidden = unlog; only.disabled = unlog; }
    modal.hidden = false;
  }
  // Un-logs an item back to a normal, editable open row: unticks "already bought" (and clears the
  // paid date) so it sits in the open list where tap/swipe Edit work, and ticking it again moves
  // it to Ready to log. Amount/category/method/note are kept.
  function unlogItem_(it) {
    it.logged = false;
    it.linkedEntryId = "";
    it.loggedAt = "";
    it.checked = false;
    it.paidDate = "";
    it.tracked = true;
    it.updatedAt = new Date().toISOString();
  }
  // Dashboard/game/search follow an entry deleted from the Planner side.
  function refreshAfterEntryDelete_() {
    if (typeof invalidateDashboard === "function") invalidateDashboard();
    if (typeof loadDashboard === "function") loadDashboard();
    if (typeof refreshGame === "function") refreshGame();
    const si = $("searchInput");
    if (si && si.value.trim().length >= 2 && typeof runSearch === "function") runSearch();
  }
  // Drops the item from its list and saves (queues the list sync). Returns true if it was found.
  function removeLoggedItem_(ctx) {
    const l = byId(ctx.listId);
    if (!l) return false;
    if (editItemId === ctx.itemId) editItemId = null;
    swipedId = null;
    l.items = (l.items || []).filter(x => x.id !== ctx.itemId);
    localSave(l);
    return true;
  }
  async function deleteLoggedItemWithEntry_(ctx) {
    if (delLoggedBusy) return;
    const entryId = String(ctx.entryId || "").trim();
    const what = ctx.isIncome ? "income entry" : "expense";
    // Entries still waiting in the offline queue have no Sheet row yet: drop them from the queue.
    const isPending = typeof queue !== "undefined" && Array.isArray(queue) && queue.some(q => q.id === entryId);
    if (isPending) {
      if (typeof removePending_ === "function") removePending_(entryId);
      if (!removeLoggedItem_(ctx)) return;
      if (typeof renderPending === "function") renderPending();
      if (typeof renderDashboard === "function") renderDashboard();
      if (typeof renderEntries === "function") renderEntries();
      toast("🗑 Removed “" + esc(ctx.itemName) + "” and its unsent " + what, { ms: 2800 });
      return;
    }
    if (typeof offline === "function" && offline()) { toast("📴 Deleting the expense needs a connection", { ms: 3000 }); return; }
    delLoggedBusy = true;
    let deleted = true;
    try {
      const res = await api("deleteExpenseByEntryId", { entryId: entryId });
      if (!res || res.ok === false) throw new ApiError((res && res.message) || "Delete refused", "server");
      deleted = res.deleted !== false;
    } catch (e) {
      if (!handleAuth(e)) toast("⚠️ Couldn't delete the " + what + ": " + esc(e.code === "network" ? "no connection. Nothing was changed." : (e.message || friendlyError(e))), { ms: 6500 });
      return;
    } finally { delLoggedBusy = false; }
    if (!removeLoggedItem_(ctx)) return;
    refreshAfterEntryDelete_();
    toast(deleted
      ? "🗑 Removed “" + esc(ctx.itemName) + "” and deleted its " + what
      : "Removed “" + esc(ctx.itemName) + "” from the list · " + what + " was already gone", { ms: 2800 });
  }
  // Un-log keeps the item: it goes back to the open list unticked (amount kept) where it can be
  // edited like any other item, and ticking it again moves it to Ready to log — same
  // delete-its-expense step as "Remove & delete expense" though.
  async function unlogItemWithEntry_(ctx) {
    if (delLoggedBusy) return;
    const l0 = byId(ctx.listId);
    if (!l0) return;
    const openLabel = openLabelOf_(l0);
    const entryId = String(ctx.entryId || "").trim();
    const what = ctx.isIncome ? "income entry" : "expense";
    // Entries still waiting in the offline queue have no Sheet row yet: drop them from the queue.
    const isPending = typeof queue !== "undefined" && Array.isArray(queue) && queue.some(q => q.id === entryId);
    if (isPending) {
      if (typeof removePending_ === "function") removePending_(entryId);
      // removePending_ already un-logs the linked item via plannerOnEntryDeleted_ (which renders).
      const it = (byId(ctx.listId) || { items: [] }).items.find(x => x.id === ctx.itemId);
      if (it && it.logged) { unlogItem_(it); localSave(byId(ctx.listId)); }
      if (typeof renderPending === "function") renderPending();
      if (typeof renderDashboard === "function") renderDashboard();
      if (typeof renderEntries === "function") renderEntries();
      toast("↩️ Un-logged “" + esc(ctx.itemName) + "” · back in " + openLabel, { ms: 2800 });
      return;
    }
    if (typeof offline === "function" && offline()) { toast("📴 Un-logging this item needs a connection to delete its expense", { ms: 3200 }); return; }
    delLoggedBusy = true;
    let deleted = true;
    try {
      const res = await api("deleteExpenseByEntryId", { entryId: entryId });
      if (!res || res.ok === false) throw new ApiError((res && res.message) || "Delete refused", "server");
      deleted = res.deleted !== false;
    } catch (e) {
      if (!handleAuth(e)) toast("⚠️ Couldn't un-log the item: " + esc(e.code === "network" ? "no connection. Nothing was changed." : (e.message || friendlyError(e))), { ms: 6500 });
      return;
    } finally { delLoggedBusy = false; }
    // Re-read after the await: the list might have been closed or edited meanwhile.
    const l = byId(ctx.listId);
    const it = l && (l.items || []).find(x => x.id === ctx.itemId);
    if (!l || !it) return;
    unlogItem_(it);
    localSave(l);
    refreshAfterEntryDelete_();
    toast(deleted
      ? "↩️ Un-logged “" + esc(ctx.itemName) + "” · deleted its " + what + " · back in " + openLabel
      : "↩️ Un-logged “" + esc(ctx.itemName) + "” · " + what + " was already gone", { ms: 3200 });
  }
  function queueItemLog_(l, it, dir) {
    const row = buildQueueRow_(l, it, dir);
    queue.push(row);
    persistQueue();
    it.logged = true; it.linkedEntryId = row.id; it.loggedAt = row.loggedAt; it.updatedAt = row.loggedAt;
    localSave(l);
    if (typeof flushQueue === "function") flushQueue(false);
    toast("Saving to Badjet…", { ms: 1500 });
  }
  function onSheetSubmit_(e) {
    const form = e.target;
    if (!form) return;
    if (form.id === "plEditItemForm") { e.preventDefault(); submitItemEdit_(form); return; }
    if (form.id !== "plAddForm") return;
    e.preventDefault();
    const l = byId(activeId);
    if (!l) return;
    const dir = saveDir(l);
    const showBought = dir !== "none";
    const nameInp = $("plAddName"), amtInp = $("plAddAmt"), catSel = $("plAddCat"), methodSel = $("plAddMethod"), bought = $("plAddBought"), noteInp = $("plAddNote"), secInp = $("plAddSection"), timeInp = $("plAddTime");
    const rawName = nameInp ? nameInp.value.trim() : "";
    if (!rawName) { markFieldMissing_(nameInp); if (nameInp) nameInp.focus(); toast("Item name is required.", { ms: 2200 }); return; }
    const secOut = secInp ? secInp.value.trim().slice(0, 40) : "";
    const noteOut = noteInp ? noteInp.value.trim() : "";
    const timeOut = timeInp ? timeInp.value.trim().slice(0, 24) : "";
    const priOut = priOn_(form) ? "high" : "";
    catalogOpen = false; onlineState = null;
    const tracked = showBought && logOn_(form);
    if (!tracked) {
      // Plain checklist item: no amount, no category/payment, never logged to Badjet.
      const res = resolveCategoryItem_(rawName, catSel ? catSel.value : "");
      const name = res.item || rawName;
      const cat = dir === "none" ? (res.cat || (catSel ? catSel.value : "")) : "";
      const it = {
        id: uuid(), listId: l.id, name: name, checked: false, amount: null,
        category: cat, method: "", paidDate: "", section: secOut, note: noteOut, time: timeOut, logged: false,
        linkedEntryId: "", loggedAt: "", updatedAt: new Date().toISOString(), settingsItem: name,
        priority: priOut, tracked: false
      };
      l.items.push(it);
      localSave(l);
      return;
    }
    const res = resolveCategoryItem_(rawName, catSel ? catSel.value : "");
    const name = res.item || rawName;
    const amount = parseAmount_(amtInp ? amtInp.value : "");
    if (amtInp && amtInp.value.trim() && amount == null) { amtInp.focus(); toast("Enter a valid amount or leave it blank", { ms: 2000 }); return; }
    const boughtChecked = !!(bought && bought.checked);
    if (boughtChecked && amount == null) {
      if (amtInp) amtInp.focus();
      toast(dir === "income" ? "Enter the amount repaid to log it now" : "Enter the amount paid to log it now", { ms: 2200 });
      return;
    }
    const wantBuy = boughtChecked && amount != null;
    const it = {
      id: uuid(), listId: l.id, name: name, checked: wantBuy, amount: amount,
      category: res.cat || (catSel ? catSel.value : ""), method: wantBuy && methodSel ? methodSel.value : "",
      paidDate: wantBuy ? todayISO() : "", section: secOut, note: noteOut, time: timeOut, logged: false,
      linkedEntryId: "", loggedAt: "", updatedAt: new Date().toISOString(), settingsItem: res.item || name,
      priority: priOut, tracked: true
    };
    l.items.push(it);
    if (wantBuy) queueItemLog_(l, it, dir);
    else localSave(l);
  }
  function submitItemEdit_(form) {
    const l = byId(activeId);
    if (!l) return;
    const it = l.items.find(x => x.id === form.dataset.plEditItemForm);
    if (!it || it.logged) return;
    const dir = saveDir(l);
    const isInc = dir === "income";
    const showBought = dir !== "none";
    const tracked = showBought && logOn_(form);
    const nameInp = $("plEditItemName"), amtInp = $("plEditItemAmt"), catSel = $("plEditItemCat"), methodSel = $("plEditItemMethod"), noteInp = $("plEditItemNote"), secInp = $("plEditItemSection"), timeInp = $("plEditItemTime");
    const rawName = nameInp ? nameInp.value.trim() : "";
    if (!rawName) { markFieldMissing_(nameInp); toast("Item name is required.", { ms: 2200 }); return; }
    const amount = tracked ? parseAmount_(amtInp ? amtInp.value : "") : null;
    if (tracked && amtInp && amtInp.value.trim() && amount == null) { markFieldMissing_(amtInp.closest(".amt-box")); toast("Enter a valid amount or leave it blank", { ms: 2000 }); return; }
    const boughtChecked = !!(tracked && isBoughtOn_(form));
    if (boughtChecked && amount == null) {
      if (amtInp) markFieldMissing_(amtInp.closest(".amt-box"));
      toast(isInc ? "Enter the amount repaid to log it now" : "Enter the amount paid to log it now", { ms: 2200 });
      return;
    }
    const chosenCat = catSel ? catSel.value : "";
    let name = rawName, catOut = chosenCat;
    if (tracked || !showBought) {
      if (isInc) {
        const res = resolveCategoryItem_(rawName, "");
        name = res.item || rawName;
      } else if (chosenCat) {
        const c0 = ((opts && opts.categories) || []).find(x => x.name === chosenCat);
        const hit = c0 && (c0.items || []).find(n => String(n).trim().toLowerCase() === rawName.toLowerCase());
        if (hit) name = hit;
      } else {
        const res = resolveCategoryItem_(rawName, "");
        name = res.item || rawName; catOut = res.cat || "";
      }
    }
    const now = new Date().toISOString();
    it.name = name;
    it.note = noteInp ? noteInp.value.trim() : "";
    it.section = secInp ? secInp.value.trim().slice(0, 40) : "";
    if (timeInp) it.time = timeInp.value.trim().slice(0, 24);
    it.priority = priOn_(form) ? "high" : "";
    it.updatedAt = now;
    if (!tracked) {
      // Plain checklist item: clears any expense metadata but keeps checked/done state as-is.
      it.tracked = false;
      it.amount = null;
      it.method = "";
      if (showBought) { it.category = ""; it.settingsItem = name; }
      else if (!isInc) { it.category = catOut; it.settingsItem = name; }
      editItemId = null;
      localSave(l);
      return;
    }
    const canPay = canPayDir_(dir, boughtChecked);
    it.tracked = true;
    it.settingsItem = name;
    if (!isInc) it.category = catOut;
    it.amount = amount;
    it.method = canPay && methodSel ? methodSel.value : "";
    it.checked = boughtChecked;
    it.paidDate = boughtChecked ? (isIso(it.paidDate) ? it.paidDate : todayISO()) : "";
    editItemId = null;
    if (boughtChecked && amount != null) queueItemLog_(l, it, dir);
    else localSave(l);
  }
  // ---------- Add item helpers: bundled Malaysian catalogue + online product lookup ----------
  function catalogItems_() {
    const list = Array.isArray(window.BQ_GROCERIES_MY) ? window.BQ_GROCERIES_MY : [];
    return list.filter(x => x && x.n);
  }
  function catalogMatches_(q) {
    const all = catalogItems_();
    const s = String(q || "").trim().toLowerCase();
    if (!s) return all;
    return all.filter(x => (String(x.n) + " " + String(x.a || "") + " " + String(x.k || "")).toLowerCase().indexOf(s) >= 0);
  }
  function catalogChipHtml_(x) {
    return '<button type="button" class="pl-sugg" data-pl-sugg="' + esc(x.n) + '" data-pl-sugg-cat="' + esc(x.c || "") + '">' + esc(x.n) + '</button>';
  }
  function guessCatalogCategory_(text) {
    const t = String(text || "").toLowerCase();
    if (!t) return "";
    const hit = catalogItems_().find(x => {
      const keys = String(x.k || "").split(/\s+/).concat([String(x.n || "")]);
      return keys.some(k => k && k.length >= 3 && t.indexOf(String(k).toLowerCase()) >= 0);
    });
    return hit ? (hit.c || "") : "";
  }
  function renderCatalogPanel_() {
    const box = $("plCatalog");
    if (!box) return;
    if (!catalogOpen) { box.hidden = true; box.innerHTML = ""; return; }
    const inp = $("plAddName");
    const q = inp ? inp.value.trim().toLowerCase() : "";
    const items = catalogMatches_(q);
    if (!items.length) {
      box.innerHTML = '<div class="pl-online-note">No common items match “' + esc(q) + '”. Try “Look up online”.</div>';
      box.hidden = false;
      return;
    }
    let html = '<div class="pl-catalog-head"><span class="pl-lookup-title">Common items</span>' +
      '<button type="button" class="btn btn--ghost btn--icon pl-panel-close" data-pl-catalog-toggle="1" aria-label="Close common items" title="Close">' + ico_("x") + '</button></div>';
    if (q) {
      html += '<div class="pl-suggest">' + items.slice(0, 40).map(catalogChipHtml_).join("") + '</div>';
    } else {
      const groups = [], idx = {};
      items.forEach(x => {
        const a = String(x.a || "Other");
        if (idx[a] == null) { idx[a] = groups.length; groups.push({ a: a, items: [] }); }
        groups[idx[a]].items.push(x);
      });
      html += '<div class="pl-catalog-list">' + groups.map(g =>
        '<div class="pl-catalog-group"><div class="pl-catalog-aisle">' + esc(g.a) + '</div>' +
        '<div class="pl-suggest">' + g.items.map(catalogChipHtml_).join("") + '</div></div>'
      ).join("") + '</div>';
    }
    box.innerHTML = html;
    box.hidden = false;
  }
  function lookupCfg_() {
    const c = (window.BQ_CONFIG && window.BQ_CONFIG.productLookup) || {};
    return {
      enabled: c.enabled !== false,
      priceUrl: String(c.priceUrl != null ? c.priceUrl : "https://www.jayagrocer.com/search/suggest.json"),
      store: String(c.store || "Jaya Grocer"),
      url: String(c.url || "https://search.openfoodfacts.org/search"),
      timeoutMs: Number(c.timeoutMs) > 0 ? Number(c.timeoutMs) : 8000
    };
  }
  // GET JSON. On Android use CapacitorHttp (native request, no CORS limit on storefronts that don't
  // send Access-Control-Allow-Origin); on the web/PWA fall back to fetch (Open Food Facts is CORS-open).
  async function httpGetJson_(url, timeoutMs) {
    const cap = window.Capacitor;
    const native = cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform() &&
      cap.Plugins && cap.Plugins.CapacitorHttp && typeof cap.Plugins.CapacitorHttp.get === "function";
    if (native) {
      const res = await cap.Plugins.CapacitorHttp.get({
        url: url,
        headers: { Accept: "application/json" },
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs
      });
      const status = Number(res && res.status) || 0;
      if (status && (status < 200 || status >= 300)) throw new Error("HTTP " + status);
      const data = res && res.data;
      const out = typeof data === "string" ? JSON.parse(data) : data;
      if (!out) throw new Error("Empty response");
      return out;
    }
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = setTimeout(() => { try { if (ctrl) ctrl.abort(); } catch (e) {} }, timeoutMs);
    try {
      const res = await fetch(url, { method: "GET", headers: { Accept: "application/json" }, signal: ctrl ? ctrl.signal : undefined });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.json();
    } finally { clearTimeout(timer); }
  }
  // Malaysian storefront lookup: Shopify search-suggest JSON returns title, vendor and price (RM).
  async function priceLookup_(q, c) {
    if (!c.priceUrl) return [];
    const url = c.priceUrl + (c.priceUrl.indexOf("?") >= 0 ? "&" : "?") +
      "q=" + encodeURIComponent(q) + "&resources%5Btype%5D=product&resources%5Blimit%5D=8";
    const data = await httpGetJson_(url, c.timeoutMs);
    const prods = (data && data.resources && data.resources.results && data.resources.results.products) || [];
    const seen = {}, results = [];
    prods.forEach(p => {
      const name = String((p && p.title) || "").trim();
      if (!name) return;
      const key = name.toLowerCase();
      if (seen[key]) return;
      seen[key] = 1;
      const priceNum = Number(p.price != null && p.price !== "" ? p.price : p.price_min);
      const compare = Number(p.compare_at_price_max || p.compare_at_price_min);
      results.push({
        name: name, brand: String((p && p.vendor) || "").trim(), qty: "",
        price: isFinite(priceNum) && priceNum > 0 ? priceNum : null,
        was: isFinite(compare) && compare > priceNum ? compare : null,
        my: true, store: c.store
      });
    });
    return results.slice(0, 8);
  }
  // Name-only fallback (Open Food Facts): no prices, global crowd-sourced product catalogue.
  async function nameLookup_(q, c) {
    if (!c.url) return [];
    const url = c.url + (c.url.indexOf("?") >= 0 ? "&" : "?") +
      "q=" + encodeURIComponent(q) + "&page_size=8&fields=" + encodeURIComponent("code,product_name,brands,quantity,countries");
    const data = await httpGetJson_(url, c.timeoutMs);
    const hits = (data && data.hits) || [];
    const seen = {}, results = [];
    hits.forEach(h => {
      const name = String((h && h.product_name) || "").trim();
      if (!name) return;
      const brands = (Array.isArray(h.brands) ? h.brands : []).map(b => String(b).replace(/^[a-z]{2}:/i, "").trim()).filter(Boolean)
        .map(b => b.charAt(0).toUpperCase() + b.slice(1));
      const qty = String((h && h.quantity) || "").trim();
      const countries = (Array.isArray(h.countries) ? h.countries : []).map(x => String(x).replace(/^[a-z]{2}:/i, "").trim().toLowerCase());
      const key = (name + "|" + (brands[0] || "") + "|" + qty).toLowerCase();
      if (seen[key]) return;
      seen[key] = 1;
      results.push({ name: name, brand: brands[0] || "", qty: qty, price: null, was: null, my: countries.indexOf("malaysia") !== -1, store: "" });
    });
    results.sort((a, b) => (b.my ? 1 : 0) - (a.my ? 1 : 0));
    return results.slice(0, 8);
  }
  async function onlineLookup_(q) {
    const c = lookupCfg_();
    const seq = ++onlineReqSeq;
    if (!c.enabled) {
      onlineState = { q: q, loading: false, results: [], error: "Online lookup is turned off.", store: "" };
      renderOnlinePanel_();
      return;
    }
    onlineState = { q: q, loading: true, results: [], error: "", store: "" };
    renderOnlinePanel_();
    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) throw new Error("offline");
      let results = [];
      try { results = await priceLookup_(q, c); } catch (e) { results = []; }
      if (seq !== onlineReqSeq) return;
      let store = results.length && results.some(r => r.price != null) ? c.store : "";
      if (!results.length) {
        try { results = await nameLookup_(q, c); } catch (e) { results = []; }
        if (seq !== onlineReqSeq) return;
      }
      onlineState = { q: q, loading: false, results: results, error: "", store: store };
    } catch (e) {
      if (seq !== onlineReqSeq) return;
      const msg = e && e.name === "AbortError" ? "Online lookup timed out — try again." : "Couldn’t reach online lookup. Check your connection.";
      onlineState = { q: q, loading: false, results: [], error: msg, store: "" };
    }
    renderOnlinePanel_();
  }
  function renderOnlinePanel_() {
    const box = $("plOnline");
    if (!box) return;
    if (!onlineState) { box.hidden = true; box.innerHTML = ""; return; }
    let inner = '<div class="pl-online-head"><span class="pl-lookup-title">Online · “' + esc(onlineState.q) + '”</span>' +
      '<button type="button" class="btn btn--ghost btn--icon pl-panel-close" data-pl-online-close="1" aria-label="Close online results" title="Close">' + ico_("x") + '</button></div>';
    if (onlineState.loading) inner += '<div class="pl-online-note">Searching online…</div>';
    else if (onlineState.error) inner += '<div class="pl-online-note">' + esc(onlineState.error) + '</div>';
    else if (!onlineState.results.length) inner += '<div class="pl-online-note">No products found for “' + esc(onlineState.q) + '”.</div>';
    else {
      const priced = !!onlineState.store;
      inner += '<div class="pl-online-list">' + onlineState.results.map((r, idx) =>
        '<button type="button" class="pl-online-row" data-pl-online-pick="' + idx + '">' +
          '<span class="pl-online-info">' +
            '<span class="pl-online-name">' + esc(r.name) + '</span>' +
            ((r.brand || r.qty || r.my) ? '<span class="pl-online-meta">' + esc([r.brand, r.qty, r.my ? "Malaysia" : ""].filter(Boolean).join(" · ")) + '</span>' : '') +
          '</span>' +
          (r.price != null ? '<span class="pl-online-price">' + esc(rm(r.price)) + (r.was ? '<small>' + esc(rm(r.was)) + '</small>' : '') + '</span>' : '') +
        '</button>').join("") + '</div>' +
        '<div class="pl-online-note">' + (priced
          ? 'Prices: ' + esc(onlineState.store) + ' online store · tap a product to fill its name and price'
          : 'No prices found at ' + esc(lookupCfg_().store) + ' — names from Open Food Facts · tap to fill the name') + '</div>';
    }
    box.innerHTML = inner;
    box.hidden = false;
  }
  function renderAddSuggest_() {
    const box = $("plSuggest");
    if (!box) return;
    const inp = $("plAddName");
    if (!inp) return;
    const q = inp.value.trim().toLowerCase();
    const catSel = $("plAddCat");
    const cat = catSel ? catSel.value : "";
    // Online results belong to the query they were fetched for; drop them when the text changes.
    if (onlineState && !onlineState.loading && String(onlineState.q).toLowerCase() !== q) { onlineState = null; renderOnlinePanel_(); }
    renderCatalogPanel_();
    if (!q && !cat) { box.hidden = true; box.innerHTML = ""; return; }
    const out = [], seen = {};
    catalogMatches_(q).forEach(x => {
      const k = String(x.n).toLowerCase();
      if (seen[k] || (cat && x.c && x.c !== cat)) return;
      seen[k] = 1;
      out.push({ n: x.n, c: x.c || "" });
    });
    const cats = (opts && opts.categories) || [];
    cats.forEach(c => {
      if (cat && c.name !== cat) return;
      (c.items || []).forEach(n => {
        const k = String(n).toLowerCase();
        if (seen[k] || (q && k.indexOf(q) < 0)) return;
        seen[k] = 1;
        out.push({ n: n, c: c.name });
      });
    });
    box.innerHTML = out.slice(0, 8).map(x => '<button type="button" class="pl-sugg" data-pl-sugg="' + esc(x.n) + '" data-pl-sugg-cat="' + esc(x.c) + '">' + esc(x.n) + '</button>').join("");
    box.hidden = !out.length;
  }
  function onSheetFocusIn_(e) {
    if (e.target && e.target.id === "plAddName") renderAddSuggest_();
  }
  function onSheetFocusOut_(e) {
    if (e.target && e.target.id === "plAddName") {
      setTimeout(() => {
        const box = $("plSuggest");
        const inp = $("plAddName");
        if (box && inp && $("plannerLists") && document.activeElement !== inp && !box.contains(document.activeElement)) box.hidden = true;
      }, 180);
    }
  }
  function onSheetInput_(e) {
    const t = e.target;
    if (!t) return;
    const clearWrap = t.closest && t.closest(".pl-input-wrap");
    if (clearWrap) {
      const clr = clearWrap.querySelector("[data-pl-clear-field]");
      if (clr) clr.hidden = !t.value;
      if (clearWrap.classList.contains("pl-section-wrap")) clearWrap.classList.toggle("has-val", !!t.value);
    }
    if (t.id === "plTitleInput" || t.id === "plEditTitle" || t.id === "plAddName" || t.id === "plEditItemName") clearFieldMissing_(t);
    if (t.id === "plAddAmt" || t.id === "plEditItemAmt") { const ab = t.closest(".amt-box"); if (ab) clearFieldMissing_(ab); }
    if (t.id === "plTitleInput" && newDraft) newDraft.title = t.value;
    if (t.id === "plAddName") {
      // Typing/picking a Category-master item maps its category automatically.
      const catSel = $("plAddCat");
      if (catSel) {
        const res = resolveCategoryItem_(t.value.trim(), "");
        if (res.cat && res.cat !== catSel.value) catSel.value = res.cat;
      }
      renderAddSuggest_();
    }
    if (t.id === "plEditItemName") {
      const form = t.closest("form");
      const catInp = form && form.querySelector("#plEditItemCat");
      if (form && catInp && !catInp.value) {
        // Auto-pick a category only when none is chosen; an explicit tile pick is kept.
        const res = resolveCategoryItem_(t.value.trim(), "");
        if (res.cat) setEditCat_(form, res.cat);
      }
    }
    if (t.dataset && t.dataset.plTrayAmt != null) {
      // Typing (or the calculator's input event): keep the remembered amount and tray totals live,
      // without re-rendering mid-edit so the caret stays in the input; the debounced save picks it up.
      const l = activeId ? byId(activeId) : null;
      if (!l) return;
      const it = l.items.find(x => x.id === t.dataset.plTrayAmt);
      if (!it) return;
      const amt = parseAmount_(t.value);
      if (amt != null && Number(it.amount) !== amt) {
        it.amount = amt;
        localSave(l, { silent: true });
      }
      refreshTrayTotals_(l, it.id, amt != null ? amt : 0);
    }
  }
  // Live tray total + Save button label while an amount is being typed. liveId/liveAmt preview the
  // value currently in that input (an empty/unparseable field previews as 0).
  function refreshTrayTotals_(l, liveId, liveAmt) {
    const box = $("plannerLists");
    if (!box) return;
    const sumEl = box.querySelector("[data-pl-summary]");
    if (sumEl) {
      sumEl.textContent = listSummaryText_(l, liveId, liveAmt);
      sumEl.classList.toggle("is-over", listOverBudget_(l, listTotals_(l, liveId, liveAmt).sum));
    }
    const ready = readyItems_(l);
    if (!ready.length) return;
    let sum = 0;
    ready.forEach(it => {
      sum += it.id === liveId ? (Number(liveAmt) || 0) : (Number(it.amount) || 0);
    });
    const head = box.querySelector(".pl-tray-head span b");
    if (head) head.textContent = rm(sum);
    const btn = box.querySelector('[data-pl-save-tray="' + l.id + '"]');
    if (btn) {
      btn.textContent = kindOf(l).save === "income"
        ? "Save as income · " + rm(sum)
        : "Save " + ready.length + (ready.length === 1 ? " item" : " items") + " to Badjet · " + rm(sum);
    }
  }
  function onSheetChange_(e) {
    const t = e.target;
    if (!activeId) {
      if (!newDraft) newDraft = { title: "", start: todayISO(), icon: "📝", kind: "custom", color: "" };
      if (t.id === "plNewDate") {
        newDraft.start = t.value;
        const chip = t.closest(".date-chip"), dc = chip && chip.querySelector(".dc-text");
        if (dc) dc.textContent = fmtChipDate_(t.value);
      }
      if (t.id === "plNewBudget") {
        const amt = parseAmount_(t.value);
        if (amt != null) t.value = amt.toFixed(2);
        if (t.value.trim() !== "" && amt == null) t.value = Number(newDraft.budget) > 0 ? Number(newDraft.budget).toFixed(2) : "";
        else newDraft.budget = amt;
      }
      return;
    }
    const l = byId(activeId);
    if (!l) return;
    if (t.id === "plEditBudget") {
      const amt = parseAmount_(t.value);
      if (t.value.trim() !== "" && amt == null) {
        t.value = listBudget_(l) > 0 ? listBudget_(l).toFixed(2) : "";
        return;
      }
      if (amt != null) t.value = amt.toFixed(2);
      clearFieldMissing_(t.closest(".amt-box"));
      const prev = listBudget_(l) || null;
      if (prev !== amt) { l.budget = amt; localSave(l, { noSheet: true }); }
      return;
    }
    if (t.classList && t.classList.contains("pl-bought-input")) {
      syncBoughtUi_(t.closest("form"));
      return;
    }
    if (t.id === "plAddCat") {
      renderAddSuggest_();
      return;
    }
    if (t.id === "plAddAmt" || t.id === "plEditItemAmt") {
      const amt = parseAmount_(t.value);
      if (amt != null) t.value = amt.toFixed(2);
      return;
    }
    if (t.dataset && t.dataset.plTrayMethod != null) {
      const it = l.items.find(x => x.id === t.dataset.plTrayMethod);
      if (!it) return;
      it.method = t.value;
      localSave(l, { noSheet: true });
      return;
    }
    if (t.id === "plEditTitle") {
      const v = t.value.trim();
      if (!v) return; // stay empty so Close/Save can show the required-name prompt
      clearFieldMissing_(t);
      if (v !== l.title) { l.title = v; localSave(l, { noSheet: true }); }
      return;
    }
    if (t.id === "plEditKind") {
      l.kind = t.value;
      const ico = $("plHeadIco"); if (ico) ico.textContent = kindOf(l).ico;
      localSave(l, { noSheet: true });
      return;
    }
    if (t.id === "plEditDate" || t.id === "plEditEnd") {
      const chip = t.closest(".date-chip"), dc = chip && chip.querySelector(".dc-text");
      if (dc) dc.textContent = fmtChipDate_(t.value);
      if (t.id === "plEditDate") l.start = t.value; else l.end = t.value;
      localSave(l, { noSheet: true });
      return;
    }
    if (t.dataset && t.dataset.plTrayAmt != null) {
      // Blur/commit: restore the previous amount if the field was left empty/invalid, otherwise
      // keep the live-edited value (already stored on input) and refresh the totals.
      const it = l.items.find(x => x.id === t.dataset.plTrayAmt);
      if (!it) return;
      const amt = parseAmount_(t.value);
      if (amt == null) {
        t.value = Number(it.amount) > 0 ? Number(it.amount).toFixed(2) : "";
        refreshTrayTotals_(l);
        return;
      }
      if (Number(it.amount) !== amt) {
        it.amount = amt;
        localSave(l, { silent: true });
      }
      refreshTrayTotals_(l);
    }
  }

  // ---------- Save tray → Badjet ----------
  function buildQueueRow_(l, it, dir) {
    const today = todayISO();
    const date = isIso(it.paidDate) ? it.paidDate : (isIso(l.start) ? l.start : today);
    const isInc = dir === "income";
    const cat = isInc ? "Income" : (it.category || defaultCategory_());
    const expenseItem = isInc ? (((opts && opts.incomes && opts.incomes[0]) || "Other Income")) : (it.settingsItem || it.name || "List item");
    const desc = isInc
      ? (it.name + (it.note ? " — " + it.note : "") + " (repaid)")
      : ("From list: " + (l.title || "list") + (it.note ? " — " + it.note : ""));
    const method = it.method || ((opts && opts.methods && opts.methods[0]) || "");
    const id = uuid();
    return {
      id: id, loggedAt: new Date().toISOString(), date: date, category: cat, expenseItem: expenseItem,
      description: desc, method: method, amount: Number(it.amount), period: "daily",
      receiptFileId: "", scanned: false, listRef: { listId: l.id, itemId: it.id }
    };
  }
  function defaultCategory_() {
    const cats = ((opts && opts.categories) || []).map(c => c.name);
    return cats.find(c => /other|misc/i.test(c)) || cats[cats.length - 1] || "Other";
  }
  function saveTray_(l, markOnly) {
    const dir = saveDir(l);
    if (dir === "none") return;
    const ready = readyItems_(l);
    if (!ready.length) return;
    if (markOnly) {
      if (dir !== "income") return;
      const now = new Date().toISOString();
      ready.forEach(i => { i.logged = true; i.linkedEntryId = ""; i.loggedAt = now; i.updatedAt = now; });
      localSave(l);
      return;
    }
    // Tracked items ticked without an estimated amount still need an actual amount before posting.
    const missing = ready.find(i => !(Number(i.amount) > 0));
    if (missing) {
      const inp = document.querySelector('[data-pl-tray-amt="' + missing.id + '"]');
      if (inp) {
        const box = inp.closest(".amt-box");
        if (box) markFieldMissing_(box);
        inp.focus();
      }
      toast("Enter the amount for " + esc(missing.name) + " before saving.", { ms: 2600 });
      return;
    }
    if (typeof queue === "undefined" || typeof persistQueue !== "function") return;
    const rows = [];
    ready.forEach(it => {
      const row = buildQueueRow_(l, it, dir);
      rows.push(row);
      it.logged = true; it.linkedEntryId = row.id; it.loggedAt = row.loggedAt; it.updatedAt = row.loggedAt;
    });
    rows.forEach(r => queue.push(r));
    persistQueue();
    localSave(l); // saves + queues list save + renders sheet
    if (typeof flushQueue === "function") flushQueue(false);
    toast(rows.length + (rows.length === 1 ? " item" : " items") + " sent to Badjet" + (dir === "income" ? " as income" : ""), { ms: 1800 });
  }
  // Called from sync.js when a queued entry is accepted by the server (safety net: items are
  // normally already marked logged when queued; this keeps the link in step if sync ran later).
  function plannerOnSynced_(ref, entryId) {
    if (!ref) return;
    const l = byId(ref.listId);
    if (!l) return;
    const it = l.items.find(x => x.id === ref.itemId);
    if (!it) return;
    if (!it.logged || (entryId && !it.linkedEntryId)) {
      it.logged = true;
      if (entryId) it.linkedEntryId = entryId;
      it.loggedAt = it.loggedAt || new Date().toISOString();
      localSave(l);
    }
  }

  // Called when a Badjet entry is deleted (Entries list, Search, pending tray): any planner item
  // linked to it (linkedEntryId === Entry ID) is un-logged back to an open, unticked row so it
  // stops claiming "Logged" and can be edited, re-ticked or deleted deliberately.
  // Returns { listTitle, itemName } for the caller's toast, or null when no planner item was linked.
  function plannerOnEntryDeleted_(entryId) {
    const id = String(entryId || "").trim();
    if (!id) return null;
    let hit = null;
    lists.forEach(l => {
      const it = (l.items || []).find(x => x.logged && String(x.linkedEntryId || "") === id);
      if (!it) return;
      unlogItem_(it);
      localSave(l, { silent: true });
      hit = { listTitle: l.title || "list", itemName: it.name || "item" };
    });
    if (hit) renderPlanner_();
    return hit;
  }

  window.plannerInit_ = plannerInit_;
  window.plannerSync_ = plannerSync_;
  window.plannerDirty = plannerDirty;
  window.plannerOnSynced_ = plannerOnSynced_;
  window.plannerOnEntryDeleted_ = plannerOnEntryDeleted_;
  window.renderPlanner_ = renderPlanner_;
})();
