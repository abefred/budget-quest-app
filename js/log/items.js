"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// items.js — Items & checklist editor (monthly checklist items, categories, income, payment methods).
  // ======================= Items & checklist editor =======================
  // Opened from Progress ("Edit" on Monthly checklist / "Add monthly items") and from Settings.
  // Edits happen on a working copy; nothing reaches the Sheet until Save changes. Saving sends the
  // working copy plus the settings the editor was opened with, so the backend can refuse with
  // SETTINGS_STALE_MSG when another device changed them first.
  const TYPE_OPTIONS = [
    { value: "Fixed", short: "Fixed", label: "Fixed — monthly checklist item", hint: "Usually the same amount each month. Appears in your monthly checklist on Progress." },
    { value: "Variable", short: "Variable", label: "Variable — monthly checklist item", hint: "Amount changes each month (utilities, credit card). Appears in your monthly checklist on Progress." },
    { value: "Periodic", short: "Periodic", label: "Periodic — occasional (not in checklist)", hint: "Paid only now and then (insurance, road tax). Not part of the monthly checklist." },
    { value: "Everyday", short: "Everyday", label: "Everyday — daily spending (not in checklist)", hint: "Daily spending. Counted as Everyday spending on the Dashboard." },
    { value: "Transfer", short: "Transfer", label: "Transfer — moving your own money (not spending)", hint: "Moving your own money (e.g. topping up an e-wallet). Not counted as spending and earns no XP." },
    { value: "Income", short: "Income", label: "Income — money you receive (not spending)", hint: "Salary or other money coming in. Shown in Cash flow on the Dashboard. Not counted as spending and earns no XP." }
  ];
  const typeOptionLabel_ = t => t ? (t.short || t.label) : "";
  const isBillType = t => t === "Fixed" || t === "Variable";
  let itemsEd = null; // { back, orig, usage, cur, loading, error, msg, msgKind, saving, stale, warnKey, discardArmed, leaving, openOther, openMore, addAfterLoad }
  let itemDraftId = null; // _id of the item open in the modal (null while adding)
  let itemDelArmed = false;
  let itemIdSeed = 0;

  function itemsCopy_(st) {
    return {
      income: Number(st.income) || 0,
      startStr: String(st.startStr || ""),
      items: (st.items || []).map(i => ({
        type: String(i.type || ""), category: String(i.category || ""), item: String(i.item || ""),
        budget: Number(i.budget) || 0, dueDay: Number(i.dueDay) || 0
      })),
      methods: (st.methods || []).slice()
    };
  }
  // Server settings -> working copy whose items carry a private _id, so warnings can tell an edit
  // apart from a delete + add and so a row is edited in place.
  function stampSettings_(st) {
    const c = itemsCopy_(st);
    c.items.forEach(i => { i._id = "i" + (++itemIdSeed); });
    return c;
  }
  function cloneWorking_(s) {
    return {
      income: s.income, startStr: s.startStr,
      items: s.items.map(i => Object.assign({}, i)),
      methods: s.methods.slice()
    };
  }
  const _sigNum = x => {
    const s = String(x == null ? "" : x).trim();
    const n = Number(s);
    return s !== "" && isFinite(n) ? String(round2_(n)) : s;
  };
  const _sigDay = x => {
    const n = Number(x);
    return isFinite(n) && n ? String(n) : "";
  };
  function itemsSig_(s) {
    return JSON.stringify({
      income: _sigNum(s.income),
      startStr: String(s.startStr || ""),
      items: (s.items || []).map(i => [
        String(i.type || ""), String(i.category || "").trim(), String(i.item || "").trim(),
        _sigNum(i.budget), _sigDay(i.dueDay)
      ]),
      methods: (s.methods || []).map(m => String(m || "").trim())
    });
  }
  const itemsDirty = () => !!(itemsEd && itemsEd.orig && itemsEd.cur && itemsSig_(itemsEd.orig) !== itemsSig_(itemsEd.cur));

  // Working copy / original -> plain settings objects for the API (no _id).
  function itemsPlain_(s) {
    return {
      income: s.income, startStr: s.startStr,
      items: (s.items || []).map(i => ({ type: i.type, category: i.category, item: i.item, budget: i.budget, dueDay: i.dueDay })),
      methods: (s.methods || []).slice()
    };
  }

  // Human-readable warnings for changes that affect past entries, XP, badges or the Dashboard.
  function settingsWarnings(orig, cur, usage) {
    const out = [];
    const byId = {};
    cur.items.forEach(i => { byId[i._id] = i; });
    orig.items.forEach(o => {
      const n = byId[o._id];
      const used = usage[o.item] || usage[String(o.item || "").trim()] || 0;
      const nUsed = n ? (usage[n.item] || 0) : 0;
      if (!n) {
        out.push(`"${o.item}" was deleted.` + (used
          ? ` ${used} logged ${used === 1 ? "entry still uses" : "entries still use"} that name, so ${used === 1 ? "it" : "they"} will no longer match any item (monthly checklist, XP and badges are recalculated).`
          : ""));
        return;
      }
      const oldBill = isBillType(o.type), newBill = isBillType(n.type);
      if (n.item !== o.item) {
        out.push(`"${o.item}" was renamed to "${n.item}".` + (used
          ? ` ${used} past ${used === 1 ? "entry keeps" : "entries keep"} the old name, so ${used === 1 ? "it" : "they"} won't match the new name.`
          : ""));
      }
      if (oldBill !== newBill) {
        out.push(`"${n.item || o.item}" ${newBill ? "joins" : "leaves"} the monthly checklist on Progress and ${newBill ? "will now earn monthly-item XP and count towards the monthly chest" : "will no longer earn monthly-item XP or count towards the monthly chest"}. Past XP and badges are recalculated.`);
      } else if (o.type !== n.type) {
        out.push(`"${n.item || o.item}" changed Type from ${o.type} to ${n.type}. Past XP, badges and the Dashboard's Everyday spending filter use the new Type.`);
      }
      if (o.dueDay !== n.dueDay && (used || nUsed)) {
        const d = x => (x ? "day " + x : "any day");
        out.push(`"${n.item || o.item}" due day changed from ${d(o.dueDay)} to ${d(n.dueDay)}; on-time / late status for past payments may change.`);
      }
    });
    if (String(orig.startStr) !== String(cur.startStr)) {
      out.push(`The game start date changed from ${orig.startStr} to ${cur.startStr}. Entries before the new date no longer earn XP; level, streak and badges are recalculated.`);
    }
    return out;
  }

  function itemsChanged(redraw) {
    if (!itemsEd) return;
    itemsEd.warnKey = "";
    itemsEd.discardArmed = false;
    itemsEd.msg = "";
    itemsEd.msgKind = "";
    if (redraw) renderItemsEditor(); else renderItemsDock();
  }

  function openItemsEditor(from, addBill) {
    if (!cfg) return;
    itemsEd = {
      back: from || "game", orig: null, usage: {}, cur: null, loading: true, error: "",
      msg: "", msgKind: "", saving: false, stale: false, warnKey: "", discardArmed: false,
      leaving: false, openOther: false, openMore: false, addAfterLoad: !!addBill
    };
    navTab_("items");
    loadItemsEditor();
  }

  async function loadItemsEditor() {
    if (!itemsEd) return;
    itemsEd.loading = true;
    itemsEd.error = "";
    renderItemsEditor();
    let data;
    try {
      data = await api("getSettings");
    } catch (e) {
      if (!itemsEd) return;
      itemsEd.loading = false;
      if (e && e.code === "bad_action") {
        itemsEd.error = "Your Apps Script deployment doesn't have the settings editor yet. In Apps Script, replace Code.gs with the updated copy (budget-quest-app/Code.gs) and deploy a New version, then try again.";
      } else if (handleAuth(e) && !itemsEd) {
        return; // the setup screen took over
      } else {
        itemsEd.error = friendlyError(e);
      }
      if (!itemsEd) return;
      if (tab === "items") renderItemsEditor();
      return;
    }
    if (!itemsEd) return;
    itemsEd.loading = false;
    if (!data || !data.settings) {
      itemsEd.error = "The server sent an unexpected reply. Try again.";
      if (tab === "items") renderItemsEditor();
      return;
    }
    itemsEd.orig = stampSettings_(data.settings);
    itemsEd.cur = cloneWorking_(itemsEd.orig);
    itemsEd.usage = data.usage || {};
    itemsEd.stale = false;
    itemsEd.msg = "";
    itemsEd.msgKind = "";
    itemsEd.warnKey = "";
    itemsEd.discardArmed = false;
    itemsEd.leaving = false;
    if (tab === "items") renderItemsEditor();
    if (itemsEd.addAfterLoad) {
      itemsEd.addAfterLoad = false;
      openItemModal(null, "Fixed");
    }
  }

  function itemsRowHtml(it) {
    const meta = [];
    meta.push(it.type);
    if (it.category) meta.push(it.category);
    meta.push(rm(it.budget) + " / month");
    if (it.dueDay) {
      const s = it.dueDay % 100;
      const suf = s >= 11 && s <= 13 ? "th" : (it.dueDay % 10 === 1 ? "st" : it.dueDay % 10 === 2 ? "nd" : it.dueDay % 10 === 3 ? "rd" : "th");
      meta.push("due " + it.dueDay + suf);
    }
    return `<button type="button" class="item-row" data-edititem="${esc(it._id)}">
      <span class="item-main"><span class="item-name">${esc(it.item || "(no name)")}</span><span class="item-meta">${esc(meta.join(" · "))}</span></span>
      <span class="chev" aria-hidden="true">›</span>
    </button>`;
  }

  function renderItemsEditor() {
    const box = $("itemsEditor");
    const dock = $("itemsDock");
    if (!box || !dock) return;
    if (!itemsEd) { dock.hidden = true; box.innerHTML = ""; return; }
    if (itemsEd.loading) {
      box.innerHTML = `<div class="card">${SKELETON}</div>`;
      dock.hidden = true;
      return;
    }
    if (itemsEd.error) {
      box.innerHTML = `<div class="card"><div class="err-block">
        <div class="err-title">Couldn't load your settings</div>
        <div class="err-sub">${esc(itemsEd.error)}</div>
        <button type="button" class="btn primary" id="itemsRetryBtn">Retry</button>
      </div></div>`;
      dock.hidden = true;
      return;
    }
    dock.hidden = false;
    const c = itemsEd.cur;
    const bills = c.items.filter(i => isBillType(i.type));
    const others = c.items.filter(i => !isBillType(i.type));
    const cats = [];
    c.items.forEach(i => { if (i.category && cats.indexOf(i.category) === -1) cats.push(i.category); });
    cats.sort((a, b) => a.localeCompare(b));
    box.innerHTML = `
      <div class="card">
        <div class="card-title">Monthly checklist <span class="hint">Progress</span></div>
        <div class="muted small items-note">Fixed and Variable items appear in your monthly checklist on Progress and count towards the monthly chest.</div>
        <div class="items-editor-list" id="billList">${bills.length ? bills.map(itemsRowHtml).join("") : '<div class="empty">No monthly items yet.</div>'}</div>
        <button type="button" class="btn outline block" id="addBillBtn">+ Add monthly item</button>
      </div>
      <div class="card">
        <details class="items-details" id="otherDetails"${itemsEd.openOther ? " open" : ""}>
          <summary>Other items <span class="hint">Periodic · Everyday · Transfer · Income</span></summary>
          <div class="items-editor-list" id="otherList">${others.length ? others.map(itemsRowHtml).join("") : '<div class="empty">No other items yet.</div>'}</div>
          <button type="button" class="btn outline block" id="addOtherBtn">+ Add item</button>
        </details>
      </div>
      <div class="card">
        <details class="items-details" id="moreDetails"${itemsEd.openMore ? " open" : ""}>
          <summary>Income, start date &amp; payment methods</summary>
          <div class="ed-field"><label for="ed-income">Monthly net income (RM)</label><input type="text" inputmode="decimal" autocomplete="off" class="money" id="ed-income" value="${esc(c.income)}"></div>
          <div class="ed-field"><label for="ed-start">Game start date</label><input type="date" id="ed-start" value="${esc(c.startStr)}"></div>
          <label>Payment methods</label>
          <div class="method-list">${c.methods.map((m, i) => `<div class="method-row"><span>${esc(m)}</span><button type="button" class="method-rm" data-rmmethod="${i}" aria-label="Remove ${esc(m)}">✕</button></div>`).join("")}</div>
          <div class="method-add">
            <input type="text" id="methodNew" placeholder="Add a method…" autocomplete="off" autocapitalize="words" aria-label="New payment method">
            <button type="button" class="btn soft" id="methodAddBtn">Add</button>
          </div>
        </details>
      </div>`;
    const dl = $("i-catList");
    if (dl) dl.innerHTML = cats.map(x => `<option value="${esc(x)}"></option>`).join("");
    renderItemsDock();
  }

  function renderItemsDock() {
    const dock = $("itemsDock");
    if (!dock || !itemsEd) return;
    const box = $("itemsMsg");
    const dirty = itemsDirty();
    const warnings = dirty && !itemsEd.error && !itemsEd.loading && itemsEd.orig
      ? settingsWarnings(itemsEd.orig, itemsEd.cur, itemsEd.usage) : [];
    const key = warnings.join("|");
    const armed = warnings.length > 0 && itemsEd.warnKey === key && !itemsEd.stale;
    let html = "", kind = "";
    if (itemsEd.stale) {
      html = esc(SETTINGS_STALE_MSG);
      kind = "err";
    } else if (itemsEd.msg) {
      html = esc(itemsEd.msg);
      kind = itemsEd.msgKind || "";
    } else if (armed) {
      html = "<b>Check these changes before saving</b><ul>" + warnings.map(w => "<li>" + esc(w) + "</li>").join("") + "</ul>";
      kind = "warn";
    }
    box.hidden = !html;
    box.className = "msg " + kind;
    box.innerHTML = html;
    const save = $("itemsSaveBtn");
    const reload = $("itemsReloadBtn");
    save.disabled = !dirty || itemsEd.saving || itemsEd.stale;
    save.textContent = itemsEd.saving ? "Saving…" : (armed ? "Save anyway" : "Save changes");
    reload.hidden = !itemsEd.stale;
    reload.disabled = itemsEd.saving;
  }

  async function itemsSave() {
    if (!itemsEd || !itemsEd.orig || itemsEd.loading || itemsEd.error || itemsEd.saving || itemsEd.stale) return;
    if (!itemsDirty()) return;
    itemsEd.discardArmed = false; // a Save tap resets any half-armed "Back to discard"
    const rawIncome = String(itemsEd.cur.income == null ? "" : itemsEd.cur.income).trim();
    if (rawIncome === "") {
      itemsEd.msg = "Monthly net income is required (enter 0 if you'd rather not track it).";
      itemsEd.msgKind = "err";
      itemsEd.warnKey = "";
      renderItemsDock();
      return;
    }
    let payload;
    try {
      payload = normalizeSettings_(itemsPlain_(itemsEd.cur));
    } catch (e) {
      itemsEd.msg = e && e.message ? e.message : String(e);
      itemsEd.msgKind = "err";
      itemsEd.warnKey = "";
      renderItemsDock();
      return;
    }
    const warnings = settingsWarnings(itemsEd.orig, itemsEd.cur, itemsEd.usage);
    const key = warnings.join("|");
    if (warnings.length && itemsEd.warnKey !== key) {
      itemsEd.warnKey = key; // first tap: show the warnings, button becomes "Save anyway"
      itemsEd.msg = "";
      itemsEd.msgKind = "";
      renderItemsDock();
      return;
    }
    itemsEd.saving = true;
    itemsEd.msg = "";
    itemsEd.msgKind = "";
    renderItemsDock();
    let data;
    try {
      data = await api("saveSettings", { settings: payload, expected: itemsPlain_(itemsEd.orig) });
    } catch (e) {
      if (!itemsEd) return;
      itemsEd.saving = false;
      if (e && e.code === "bad_action") {
        itemsEd.msg = "Your Apps Script deployment doesn't have saveSettings yet. In Apps Script, replace Code.gs with the updated copy (budget-quest-app/Code.gs) and deploy a New version, then try again. Nothing was changed.";
        itemsEd.msgKind = "err";
        itemsEd.warnKey = "";
      } else {
        handleAuth(e);
        if (!itemsEd) return;
        itemsEd.msg = friendlyError(e);
        itemsEd.msgKind = "err";
      }
      if (!itemsEd) return;
      if (tab === "items") renderItemsDock();
      return;
    }
    if (!itemsEd) return;
    itemsEd.saving = false;
    if (!data || data.ok === false || !data.settings) {
      if (data && data.stale) {
        itemsEd.stale = true;
        itemsEd.msg = "";
        itemsEd.msgKind = "";
      } else {
        itemsEd.msg = (data && data.message) || "Couldn't save your settings. Try again.";
        itemsEd.msgKind = "err";
        itemsEd.warnKey = "";
      }
      if (tab === "items") renderItemsDock();
      return;
    }
    // Saved: the server sends back the tidied settings, form options and recalculated game state.
    itemsEd.orig = stampSettings_(data.settings);
    itemsEd.cur = cloneWorking_(itemsEd.orig);
    itemsEd.stale = false;
    itemsEd.warnKey = "";
    itemsEd.discardArmed = false;
    itemsEd.msg = "Settings saved.";
    itemsEd.msgKind = "ok";
    if (data.options) { opts = data.options; save(K.opts, opts); }
    if (data.game) { game = data.game; save(K.game, game); renderGame(); }
    refreshLogForm();
    if (dash.loaded) renderDashboard();
    if (tab === "items") renderItemsEditor(); else renderItemsDock();
    toast("✅ Settings saved");
  }

  function itemsReload() {
    if (!itemsEd || itemsEd.saving) return;
    itemsEd.stale = false;
    itemsEd.msg = "";
    itemsEd.msgKind = "";
    itemsEd.warnKey = "";
    itemsEd.discardArmed = false;
    loadItemsEditor();
  }

  // --- item modal ---
  function itemTypeHint() {
    const t = $("i-type").value;
    const def = TYPE_OPTIONS.find(x => x.value === t);
    $("i-typeHint").textContent = def ? def.hint : "";
    $("i-removeBill").hidden = !isBillType(t);
  }

  function openItemModal(id, presetType) {
    if (!itemsEd || !itemsEd.cur || itemsEd.loading || itemsEd.error) return;
    itemDraftId = id || null;
    itemDelArmed = false;
    const existing = id ? itemsEd.cur.items.find(i => i._id === id) : null;
    if (id && !existing) return;
    const it = existing ? Object.assign({}, existing) : {
      type: presetType || "Fixed", category: "", item: "", budget: 0, dueDay: 0
    };
    $("itemModalTitle").textContent = existing ? "Edit item" : (isBillType(it.type) ? "Add monthly item" : "Add item");
    $("i-type").innerHTML = TYPE_OPTIONS.map(t => `<option value="${esc(t.value)}">${esc(typeOptionLabel_(t))}</option>`).join("");
    $("i-type").value = ITEM_TYPES.indexOf(it.type) !== -1 ? it.type : "Fixed";
    $("i-cat").value = it.category || "";
    $("i-item").value = it.item || "";
    $("i-budget").value = it.budget ? String(it.budget) : "";
    $("i-due").value = it.dueDay ? String(it.dueDay) : "";
    const msg = $("itemMsg");
    msg.hidden = true; msg.className = "msg err"; msg.textContent = "";
    const del = $("itemDelBtn");
    del.hidden = !existing;
    del.textContent = "Delete";
    del.classList.remove("armed");
    $("itemOkBtn").textContent = existing ? "Update item" : "Add item";
    itemTypeHint();
    $("itemModal").hidden = false;
    setTimeout(() => { try { $("i-cat").focus(); } catch (e) {} }, 50);
  }

  function closeItemModal() {
    $("itemModal").hidden = true;
    itemDraftId = null;
    itemDelArmed = false;
  }

  function itemModalOk() {
    if (!itemsEd || !itemsEd.cur) return;
    const fail = t => { const m = $("itemMsg"); m.hidden = false; m.className = "msg err"; m.textContent = t; };
    const type = $("i-type").value;
    const category = $("i-cat").value.trim();
    const name = $("i-item").value.trim();
    const bRaw = $("i-budget").value.trim();
    const dRaw = $("i-due").value.trim();
    if (ITEM_TYPES.indexOf(type) === -1) return fail("Pick a Type.");
    if (!category) return fail("Category is required.");
    if (!name) return fail("Expense Item name is required.");
    if (itemsEd.cur.items.some(x => x._id !== itemDraftId && x.item.trim().toLowerCase() === name.toLowerCase())) {
      return fail('Another item is already called "' + name + '". Item names must be unique.');
    }
    const budget = bRaw === "" ? 0 : Number(bRaw);
    if (!isFinite(budget) || budget < 0) return fail("Budget must be 0 or more.");
    let dueDay = 0;
    if (dRaw !== "") {
      dueDay = Number(dRaw);
      if (!isFinite(dueDay) || Math.floor(dueDay) !== dueDay || dueDay < 1 || dueDay > 31) {
        return fail("Due Day must be a whole number from 1 to 31, or blank for any day.");
      }
    }
    const rec = { type: type, category: category, item: name, budget: round2_(budget), dueDay: dueDay };
    if (itemDraftId) {
      const idx = itemsEd.cur.items.findIndex(x => x._id === itemDraftId);
      if (idx === -1) { closeItemModal(); return; }
      rec._id = itemDraftId;
      itemsEd.cur.items[idx] = rec;
    } else {
      rec._id = "i" + (++itemIdSeed);
      itemsEd.cur.items.push(rec);
    }
    closeItemModal();
    itemsChanged(true);
  }

  function itemModalDelete() {
    if (!itemsEd || !itemsEd.cur || !itemDraftId) return;
    const del = $("itemDelBtn");
    if (!itemDelArmed) {
      itemDelArmed = true;
      del.classList.add("armed");
      del.textContent = "Tap again to delete";
      return;
    }
    itemsEd.cur.items = itemsEd.cur.items.filter(x => x._id !== itemDraftId);
    closeItemModal();
    itemsChanged(true);
  }

  function itemsAddMethod() {
    if (!itemsEd || !itemsEd.cur) return;
    const inp = $("methodNew");
    const name = inp.value.trim();
    if (!name) return;
    if (itemsEd.cur.methods.some(m => m.toLowerCase() === name.toLowerCase())) {
      itemsEd.msg = '"' + name + '" is already a payment method.';
      itemsEd.msgKind = "err";
      renderItemsDock();
      return;
    }
    if (itemsEd.cur.methods.length >= 50) {
      itemsEd.msg = "Too many payment methods (50 max).";
      itemsEd.msgKind = "err";
      renderItemsDock();
      return;
    }
    itemsEd.cur.methods.push(name);
    itemsEd.openMore = true;
    itemsChanged(true);
    const again = $("methodNew");
    if (again) again.focus();
  }

  function itemsRemoveMethod(i) {
    if (!itemsEd || !itemsEd.cur) return;
    if (itemsEd.cur.methods.length <= 1) {
      itemsEd.msg = "Keep at least one payment method.";
      itemsEd.msgKind = "err";
      renderItemsDock();
      return;
    }
    itemsEd.cur.methods.splice(i, 1);
    itemsEd.openMore = true;
    itemsChanged(true);
  }

