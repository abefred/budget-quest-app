"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// log-form.js — Log form: entry cards, category tiles, quick-add item, drag reorder, rename sheet and amount entry.
  // ======================= log form =======================
  // Emoji shown on the category tiles. Add new category names here; unknown ones get 🏷️.
  const CAT_ICONS = {
    "Food & Dining": "🍜",
    "Transport": "🚗",
    "Health & Fitness": "💪",
    "Loans": "🏦",
    "Housing": "🏠",
    "Utilities": "💡",
    "Credit Cards": "💳",
    "Property Tax": "🏛️",
    "Vehicle": "🛞",
    "Lifestyle": "✨",
    "Bills & Utilities": "🔌",
    "Groceries": "🛒",
    "Shopping": "🛍️",
    "Entertainment": "🎬",
    "Travel": "✈️",
    "Travels": "✈️",
    "Transportation": "🚗",
    "Education": "🎓",
    "Insurance": "🛡️",
    "Subscriptions": "📱",
    "Personal Care": "💇",
    "Gifts & Donations": "🎀",
    "Savings & Investments": "💰",
    "Misc": "📦",
    "Miscellaneous": "📦",
    "Other": "📦",
    "Health": "🩺",
    "Transfers": "🔁",
    "Income": "💵"
  };

  // Each bill gets its own emoji from its name (falls back to its category icon); status is shown separately.
  const BILL_EMOJI = [
    [/road.?tax|roadtax/i, "🚗"],
    [/assessment|quit.?rent|cukai|property tax|\btax\b/i, "🏛️"], // before rent/car so "Quit Rent" and "Road Tax" resolve as intended
    [/\brent\b|mortgage|housing|sewa/i, "🏠"], [/loan|financing|pinjaman|ptptn|hire.?purchase/i, "🏦"],
    [/credit.?card|visa|mastercard|amex/i, "💳"], [/phone|mobile|postpaid|prepaid|internet|wifi|broadband|unifi|maxis|celcom|\bdigi\b|umobile/i, "📱"],
    [/electric|tnb|sesb|power/i, "💡"], [/water|air selangor|syabas/i, "💧"], [/insurance|takaful|prudential|\baia\b|allianz/i, "🛡️"],
    [/road.?tax|roadtax|\bcar\b|vehicle|toll|touch.?n.?go|parking|petrol/i, "🚗"],
    [/netflix|astro|disney|spotify|youtube|stream|subscription/i, "📺"], [/gym|fitness|yoga/i, "💪"],
    [/school|tuition|fees|education|college|\buni\b/i, "🎓"], [/maid|helper|nanny|childcare/i, "🧹"]
  ];
  function billEmoji(item, category) {
    const hit = BILL_EMOJI.find(x => x[0].test(String(item || "")));
    return hit ? hit[1] : catIcon(category);
  }

  function catIcon(name) {
    const n = String(name || "").trim();
    if (CAT_ICONS[n]) return CAT_ICONS[n];
    const low = n.toLowerCase();
    if (!low) return "🏷️";
    const keys = Object.keys(CAT_ICONS);
    const hit = keys.find(k => k.toLowerCase() === low) ||
      (low.length >= 3 ? keys.find(k => k.toLowerCase().startsWith(low) || low.startsWith(k.toLowerCase())) : "");
    return hit ? CAT_ICONS[hit] : "🏷️";
  }

  function catShort(name) {
    const s = String(name || "").split("&")[0].trim();
    return s || String(name || "");
  }

  function isTransferCat(name) { return /^transfers?$/i.test(String(name || "").trim()); }
  // A category whose items are all Income-type items (the starter "Income" category, or one the user made).
  function isIncomeCat(name) {
    const inc = (opts && opts.incomes) || [];
    const c = opts && (opts.categories || []).find(x => x.name === name);
    return !!(c && c.items && c.items.length && c.items.every(i => inc.indexOf(i) !== -1));
  }
  function incomeCatName() {
    const c = opts && (opts.categories || []).find(x => isIncomeCat(x.name));
    return c ? c.name : "";
  }

  // Action verbs for the Log form: an expense is spent, income is collected, a transfer moves money.
  // A mixed batch falls back to the neutral "Log".
  function entryKind_(category, kind) {
    if (kind === "income" || isIncomeCat(category)) return "income";
    if (isTransferCat(category)) return "transfer";
    return "expense";
  }
  function entryVerb_(kinds) {
    const set = (kinds || []).filter((k, i, a) => k && a.indexOf(k) === i);
    if (set.length === 1) {
      if (set[0] === "income") return { verb: "Collect", past: "Collected", icon: "💵" };
      if (set[0] === "transfer") return { verb: "Transfer", past: "Transferred", icon: "🔁" };
      if (set[0] === "monthly") return { verb: "Save Monthly", past: "Saved", icon: "📅" };
      return { verb: "Spend", past: "Spent", icon: "💸" };
    }
    return { verb: "Log", past: "Logged", icon: "📒" };
  }

  // The three tiles: the two most-logged categories, plus either the last pick from "More"
  // or the third most-logged. Fresh installs fall back to Settings order.
  // Everyday categories (Food, Transport...) before bills (Housing, Loans...) until real usage reorders them.
  function catsEverydayFirst_() {
    if (hasCatOrder_()) return orderedCategories_(); // manual drag order wins
    const types = (opts && opts.types) || {};
    const rank = c => ((c.items || []).some(i => types[i] === "Everyday") ? 0 : 1);
    return (opts.categories || []).map((c, i) => ({ c: c, i: i })).sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i).map(x => x.c);
  }

  function gridCats() {
    if (!opts || !opts.categories) return [];
    const prime = catsEverydayFirst_().map(c => c.name).filter(n => !isTransferCat(n) && !isIncomeCat(n));
    if (hasCatOrder_()) return prime.slice(0, 3); // first three in the saved order
    const order = {};
    prime.forEach((n, i) => { order[n] = i; });
    const sorted = prime.slice().sort((a, b) => (catCount[b] || 0) - (catCount[a] || 0) || order[a] - order[b]);
    const top2 = sorted.slice(0, 2);
    let pick = lastUsed.__pick;
    if (!pick || prime.indexOf(pick) === -1) {
      // keep the remembered default category visible even on old data
      pick = lastUsed.__cat && prime.indexOf(lastUsed.__cat) !== -1 ? lastUsed.__cat : "";
    }
    let third = sorted.slice(2).find(n => top2.indexOf(n) === -1) || "";
    if (pick && top2.indexOf(pick) === -1) third = pick;
    return top2.concat(third ? [third] : []).slice(0, 3);
  }

  function pageCards() { return Array.from(document.querySelectorAll("#rowsContainer .row-card")); }

  function renderTiles(card) {
    const grid = card.querySelector(".cat-grid");
    const cur = card.querySelector(".f-cat").value;
    const cats = gridCats();
    const moreOn = !!cur && cats.indexOf(cur) === -1;
    const shorts = cats.map(catShort);
    const label = (n, i) => (shorts.indexOf(shorts[i]) === shorts.lastIndexOf(shorts[i]) ? shorts[i] : n); // "Food & Dining" vs "Food & Groceries" must not both read "Food"
    grid.innerHTML = cats.map((n, i) =>
      `<button type="button" class="cat-tile${n === cur ? " on" : ""}" data-cat="${esc(n)}" aria-pressed="${n === cur}">` +
      `<span class="ci">${catIcon(n)}</span><span class="cl">${esc(label(n, i))}</span></button>`
    ).join("") +
      `<button type="button" class="cat-tile more${moreOn ? " on" : ""}" data-more="1" aria-label="More categories">` +
      `<span class="ci">⋯</span><span class="cl">More</span></button>`;
  }

  function prefillFromLast(card) {
    const item = card.querySelector(".f-item").value;
    const last = lastUsed[item];
    if (last && last.method && opts.methods.indexOf(last.method) !== -1) setMethod(card, last.method);
  }


  function setMethod(card, method) {
    card.querySelector(".f-method").value = method;
    const box = card.querySelector(".f-chips");
    box.innerHTML = orderedMethods_().map(m => {
      const label = methodLabel(m);
      const short = label !== m;
      return `<button type="button" class="chip${m === method ? " on" : ""}" data-m="${esc(m)}" aria-pressed="${m === method}" title="${esc(m)}"${short ? ` aria-label="${esc(m)}"` : ""}><span class="chip-ico" aria-hidden="true">${methodIcon(m)}</span>${esc(label)}</button>`;
    }).join("");
    // Keep the selected method visible when the single-row chip list scrolls horizontally.
    const on = box.querySelector(".chip.on");
    if (on && box.clientWidth && box.scrollWidth > box.clientWidth + 4) {
      box.scrollLeft = Math.max(0, on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2);
    }
    // One "Paid with" row shows the chosen method; tapping it opens the method sheet.
    const row = card.querySelector(".pay-row");
    if (row) {
      const nameEl = row.querySelector(".pay-name"), icoEl = row.querySelector(".pay-ico");
      if (nameEl) nameEl.textContent = method ? methodLabel(method) : "Choose method";
      if (icoEl) icoEl.textContent = method ? methodIcon(method) : "💳";
      row.classList.toggle("is-empty", !method);
      syncPayLabel_(card);
      row.setAttribute("aria-label", method ? (payLabel_(card) + " " + method) : "Payment method — choose a method");
      row.title = method || "";
    }
  }
  // Income entries show "Received via"; expenses keep "Paid with".
  function payLabel_(card) {
    const kind = typeof cardEntryKind_ === "function" ? cardEntryKind_(card) : ((card && card.dataset && card.dataset.kind === "income") ? "income" : "expense");
    return kind === "income" ? "Received via" : "Paid with";
  }
  function syncPayLabel_(card) {
    const k = card && card.querySelector ? card.querySelector(".pay-k") : null;
    if (!k) return;
    const lbl = payLabel_(card);
    if (k.textContent !== lbl) k.textContent = lbl;
    const row = card.querySelector(".pay-row");
    if (row) {
      const m = card.querySelector(".f-method") ? card.querySelector(".f-method").value : "";
      row.setAttribute("aria-label", m ? (lbl + " " + m) : "Payment method — choose a method");
    }
  }

  // "Paid with" sheet: all payment methods in drag order, current one ticked.
  let methodSheetCard = null;
  function openMethodSheet(card) {
    if (!card) return;
    methodSheetCard = card;
    const cur = card.querySelector(".f-method").value;
    $("methodSheetList").innerHTML = orderedMethods_().map(m => {
      const label = methodLabel(m);
      return `<button type="button" class="sheet-cat${m === cur ? " on" : ""}" data-pay-method="${esc(m)}">` +
        `<span class="ci">${methodIcon(m)}</span><span>${esc(label)}</span></button>`;
    }).join("");
    const sheet = $("methodSheet");
    const title = sheet ? sheet.querySelector("h3") : null;
    if (title) title.textContent = payLabel_(card);
    if (sheet) sheet.setAttribute("aria-label", payLabel_(card));
    sheet.hidden = false;
  }

  function closeMethodSheet() {
    $("methodSheet").hidden = true;
    methodSheetCard = null;
  }

  function renderItems(card) {
    const field = card.querySelector(".items-field");
    const chips = card.querySelector(".items-chips");
    const itemInp = card.querySelector(".f-item");
    const catName = card.querySelector(".f-cat").value;
    const cat = catName && opts ? opts.categories.find(c => c.name === catName) : null;
    if (!cat) {
      field.hidden = true;
      chips.innerHTML = "";
      itemInp.value = "";
      return;
    }
    const items = orderedItems_(cat);
    field.hidden = false;
    let auto = false;
    if (items.length === 1) {
      auto = itemInp.value !== items[0];
      itemInp.value = items[0];
    } else if (items.indexOf(itemInp.value) === -1) {
      itemInp.value = "";
    }
    chips.innerHTML = items.map(i =>
      `<button type="button" class="chip${itemInp.value === i ? " on" : ""}" data-item="${esc(i)}" aria-pressed="${itemInp.value === i}">${esc(i)}</button>`
    ).join("") + `<button type="button" class="chip add-item" data-additem="1" aria-label="Add a new item">＋ New item</button>`;
    if (auto) prefillFromLast(card);
  }

  function chooseCategory(card, name, fromMore) {
    const prev = card.querySelector(".f-cat").value;
    card.querySelector(".f-cat").value = name;
    card.dataset.picked = "1";
    if (prev !== name) card.querySelector(".f-item").value = "";
    if (fromMore) { lastUsed.__pick = name; save(K.last, lastUsed); }
    pageCards().forEach(renderTiles); // the tiles are shared by every page
    renderItems(card);
    card.classList.remove("invalid");
    card.querySelector(".cat-grid").classList.remove("field-missing");
    card.querySelector(".items-chips").classList.remove("field-missing");
    if (typeof syncMonthlyForCard_ === "function") syncMonthlyForCard_(card, true);
    updateSaveLabel();
  }

  // ---- quick-add item from the Log form ----
  let quickItemCard = null, quickItemBusy = false;

  function quickItemInferType_(category, isIncome) {
    if (isIncome) return "Income";
    const types = (opts && opts.types) || {};
    const cat = opts && (opts.categories || []).find(c => c.name === category);
    if (cat && cat.items && cat.items.length) {
      const count = {};
      cat.items.forEach(n => { const t = types[n]; if (t) count[t] = (count[t] || 0) + 1; });
      const best = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
      if (best && ITEM_TYPES.indexOf(best) !== -1) return best;
    }
    return "Everyday";
  }

  function quickItemTypeHint_() {
    const def = TYPE_OPTIONS.find(x => x.value === $("qi-type").value);
    $("qi-typeHint").textContent = def ? def.hint : "";
  }

  function quickItemExamples_(category) {
    const c = String(category || "").toLowerCase();
    const list = [
      [/food|dining|grocer/, "e.g. Lunch, Coffee, Snacks"],
      [/transport|vehicle|car|petrol|toll/, "e.g. Petrol, Toll, Parking"],
      [/health|fitness|gym|medical|clinic/, "e.g. Gym, Medicine, Check-up"],
      [/hous|home|rent/, "e.g. Rent, Maintenance, Furniture"],
      [/util|bill/, "e.g. Electricity, Water, Internet"],
      [/shop/, "e.g. Clothes, Electronics, Shoes"],
      [/entertain|movie|game/, "e.g. Movie, Concert, Games"],
      [/travel|trip/, "e.g. Flight, Hotel, Passport"],
      [/education|school|study|course/, "e.g. Books, Course, Tuition"],
      [/personal|care|beauty/, "e.g. Haircut, Skincare"],
      [/subscription|phone|mobile|internet/, "e.g. Streaming, Phone plan"]
    ];
    const hit = list.find(x => x[0].test(c));
    return hit ? hit[1] : "e.g. Type the item name";
  }

  function openQuickItemModal(card) {
    if (!cfg || !opts) return;
    if (typeof tutorialDemoActive_ === "function" && tutorialDemoActive_()) {
      toast("🧪 Demo mode — adding new items is off so your real Settings stay untouched.", { ms: 2800 });
      return;
    }
    if (offline()) { toast("📴 Adding an item needs a connection", { ms: 3000 }); return; }
    quickItemCard = card;
    quickItemBusy = false;
    const cur = card.querySelector(".f-cat").value || "";
    const isInc = card.dataset.kind === "income" || isIncomeCat(cur);
    const monthlyMode = !isInc && cardEntryKind_(card) === "expense" && cardPeriod_(card) === "monthly";
    const catSel = $("qi-catSel"), catBox = $("qi-cat");
    let catForForm = cur;
    if (monthlyMode) {
      const cats = catsEverydayFirst_().filter(c => !isIncomeCat(c.name) && !isTransferCat(c.name));
      catSel.innerHTML = '<option value="">Pick a category…</option>' + cats.map(c =>
        `<option value="${esc(c.name)}">${catIcon(c.name)} ${esc(c.name)}</option>`).join("");
      catSel.value = cats.some(c => c.name === cur) ? cur : "";
      catForForm = catSel.value || "";
      catBox.hidden = true;
      catSel.hidden = false;
    } else {
      catSel.hidden = true;
      catSel.innerHTML = "";
      catBox.hidden = false;
    }
    catBox.textContent = catForForm ? catIcon(catForForm) + "  " + catForForm : "";
    $("qi-name").placeholder = quickItemExamples_(catForForm);
    $("qiTitle").textContent = monthlyMode ? "New monthly item" : "New item";
    const typeOpts = monthlyMode ? TYPE_OPTIONS.filter(t => isBillType(t.value)) : TYPE_OPTIONS;
    $("qi-type").innerHTML = typeOpts.map(t => `<option value="${esc(t.value)}">${esc(typeOptionLabel_(t))}</option>`).join("");
    $("qi-type").value = monthlyMode ? "Fixed" : quickItemInferType_(cur, isInc);
    quickItemTypeHint_();
    $("qi-name").value = "";
    const msg = $("qiMsg"); msg.hidden = true; msg.textContent = "";
    $("qiSave").disabled = false; $("qiSave").textContent = "Add item";
    $("quickItemModal").hidden = false;
    setTimeout(() => { try { $("qi-name").focus(); } catch (e) {} }, 50);
  }

  function closeQuickItemModal() {
    $("quickItemModal").hidden = true;
    quickItemCard = null;
    quickItemBusy = false;
  }

  function applyQuickItem_(card, category, item, data) {
    if (data && data.options) opts = data.options;
    if (data && data.game) { game = data.game; renderGame(); }
    if (opts) save(K.opts, opts);
    refreshLogForm();
    if (!card || !card.isConnected) card = pageCards()[pageIdx] || pageCards()[0] || null;
    if (!card) return;
    const wantKind = isIncomeCat(category) ? "income" : "expense";
    if (card.dataset.kind !== wantKind) {
      if (wantKind === "expense" || incomeCatName()) setKind(card, wantKind);
    }
    const catInp = card.querySelector(".f-cat");
    const itemInp = card.querySelector(".f-item");
    card.dataset.picked = "1";
    catInp.value = category;
    itemInp.value = item;
    renderTiles(card);
    renderItems(card);
    itemInp.value = item;
    card.querySelectorAll(".items-chips .chip[data-item]").forEach(x => {
      const on = x.dataset.item === item;
      x.classList.toggle("on", on);
      x.setAttribute("aria-pressed", on);
    });
    card.classList.remove("invalid");
    card.querySelector(".items-chips").classList.remove("field-missing");
    card.querySelector(".cat-grid").classList.remove("field-missing");
    prefillFromLast(card);
    card._periodPicked = false;
    if (typeof syncMonthlyForCard_ === "function") syncMonthlyForCard_(card, true);
    updateSaveLabel();
  }

  async function quickItemSave() {
    if (quickItemBusy || !quickItemCard) return;
    const fail = t => { const m = $("qiMsg"); m.hidden = false; m.className = "msg err"; m.textContent = t; };
    const card = quickItemCard;
    const name = $("qi-name").value.trim();
    const monthlyAdd = cardEntryKind_(card) === "expense" && cardPeriod_(card) === "monthly";
    const catSel = $("qi-catSel");
    const category = (monthlyAdd && catSel && !catSel.hidden ? catSel.value : (card.querySelector(".f-cat").value || "")).trim();
    let type = $("qi-type").value;
    if (monthlyAdd && !isBillType(type)) type = "Fixed";
    if (!name) return fail("Item name is required.");
    if (!category) return fail("Category is required.");
    if (ITEM_TYPES.indexOf(type) === -1) return fail("Pick a Type.");
    quickItemBusy = true;
    const btn = $("qiSave"); btn.disabled = true; btn.textContent = "Adding…";
    $("qiMsg").hidden = true;
    try {
      const cur = await api("getSettings");
      if (!cur || !cur.settings) throw new ApiError("The server sent an unexpected reply. Try again.", "server");
      const dup = (cur.settings.items || []).find(i => String(i.item || "").trim().toLowerCase() === name.toLowerCase());
      if (dup) {
        opts = formOptionsFrom_(cur.settings);
        save(K.opts, opts);
        closeQuickItemModal();
        applyQuickItem_(card, dup.category, dup.item, null);
        toast('"' + name + '" already exists — selected it', { ms: 3000 });
        return;
      }
      const next = itemsCopy_(cur.settings);
      next.items.push({ type: type, category: category, item: name, budget: 0, dueDay: 0 });
      const data = await api("saveSettings", { settings: itemsPlain_(next), expected: cur.settings });
      if (!data || data.ok === false || !data.settings) {
        if (data && data.stale) return fail("Settings were changed on another device. Close this dialog and try again.");
        return fail((data && data.message) || "Couldn't add the item. Try again.");
      }
      closeQuickItemModal();
      applyQuickItem_(card, category, name, data);
      if (dash.loaded) renderDashboard();
      toast("✅ Added item: " + name, { ms: 2500 });
    } catch (e) {
      if (e && e.code === "bad_action") {
        fail("Your Apps Script deployment doesn't have saveSettings yet. In Apps Script, replace Code.gs with the updated copy (budget-quest-app/Code.gs) and deploy a New version, then try again.");
      } else if (handleAuth(e)) {
        closeQuickItemModal();
      } else {
        fail(friendlyError(e));
      }
    } finally {
      if (!$("quickItemModal").hidden) {
        quickItemBusy = false;
        btn.disabled = false; btn.textContent = "Add item";
      }
    }
  }

  // ---- long-press / drag to reorder Log pickers (categories, items, payment methods) ----
  function reorderHit_(target) {
    if (!target || !target.closest) return null;
    const tile = target.closest(".cat-grid .cat-tile[data-cat]");
    if (tile) return { kind: "catGrid", el: tile, container: tile.parentElement, selector: ".cat-tile[data-cat]" };
    const sheetCat = target.closest("#catSheetList .sheet-cat");
    if (sheetCat) return { kind: "sheetCats", el: sheetCat, container: sheetCat.parentElement, selector: ".sheet-cat" };
    const itemChip = target.closest(".items-chips .chip[data-item]");
    if (itemChip) return { kind: "items", el: itemChip, container: itemChip.parentElement, selector: ".chip[data-item]" };
    const methodSheetChip = target.closest("#methodSheetList [data-pay-method]");
    if (methodSheetChip) return { kind: "methods", el: methodSheetChip, container: methodSheetChip.parentElement, selector: "[data-pay-method]" };
    const methodChip = target.closest(".f-chips .chip[data-m]");
    if (methodChip) return { kind: "methods", el: methodChip, container: methodChip.parentElement, selector: ".chip[data-m]" };
    return null;
  }

  function reorderKeys_(st, els) {
    return els.map(el => st.kind === "items" ? el.dataset.item : st.kind === "methods" ? (el.dataset.m != null ? el.dataset.m : el.dataset.payMethod) : el.dataset.cat);
  }

  function reorderGhostMove_(st, x, y) {
    if (!st.ghost) return;
    st.ghost.style.transform = "translate3d(" + (x - st.grabX) + "px," + (y - st.grabY) + "px,0) scale(1.04)";
  }

  function reorderAutoScroll_(st, x) {
    const c = st.container;
    if (!c || c.scrollWidth <= c.clientWidth + 4) return;
    const r = c.getBoundingClientRect();
    if (x < r.left + 28) c.scrollLeft -= 12;
    else if (x > r.right - 28) c.scrollLeft += 12;
  }

  function reorderDragOver_(st, x, y) {
    reorderAutoScroll_(st, x);
    const under = document.elementFromPoint(x, y);
    const target = under && under.closest ? under.closest(st.selector) : null;
    if (!target || target === st.el || !st.container.contains(target)) return;
    const kids = Array.from(st.container.querySelectorAll(st.selector));
    const from = kids.indexOf(st.el), to = kids.indexOf(target);
    if (from === -1 || to === -1) return;
    st.moved = true;
    if (to > from) st.container.insertBefore(st.el, target.nextSibling);
    else st.container.insertBefore(st.el, target);
  }

  function reorderActivate_(st) {
    if (!st || reorderState !== st || st.active) return;
    if (!st.el.isConnected) { reorderEnd_(st, false); return; }
    clearTimeout(st.timer);
    st.pending = false;
    st.active = true;
    const rect = st.el.getBoundingClientRect();
    st.grabX = st.startX - rect.left;
    st.grabY = st.startY - rect.top;
    st.initialOrder = reorderKeys_(st, Array.from(st.container.querySelectorAll(st.selector)));
    const ghost = st.el.cloneNode(true);
    ghost.classList.add("drag-ghost");
    ghost.removeAttribute("data-item");
    ghost.removeAttribute("data-m");
    ghost.removeAttribute("data-cat");
    ghost.style.width = rect.width + "px";
    ghost.style.height = rect.height + "px";
    ghost.style.left = "0px";
    ghost.style.top = "0px";
    document.body.appendChild(ghost);
    st.ghost = ghost;
    st.el.classList.add("drag-source");
    document.documentElement.classList.add("reorder-drag");
    reorderGhostMove_(st, st.lastX, st.lastY);
    try { if (navigator.vibrate) navigator.vibrate(10); } catch (e) {}
  }

  function commitReorder_(st) {
    const els = Array.from(st.container.querySelectorAll(st.selector));
    const keys = reorderKeys_(st, els);
    if (keys.join("\u0001") === st.initialOrder.join("\u0001")) return;
    if (st.kind === "items") {
      const card = st.container.closest(".row-card");
      const catName = card ? card.querySelector(".f-cat").value : "";
      if (!catName) return;
      orderData.items[catName] = keys.slice();
      save(K.order, orderData);
      pageCards().forEach(c => renderItems(c));
      return;
    }
    if (st.kind === "methods") {
      orderData.methods = keys.slice();
      save(K.order, orderData);
      pageCards().forEach(c => {
        const m = c.querySelector(".f-method").value;
        setMethod(c, opts.methods.indexOf(m) !== -1 ? m : (orderedMethods_()[0] || ""));
      });
      if (methodSheetCard && !$("methodSheet").hidden) openMethodSheet(methodSheetCard);
      return;
    }
    let full;
    if (st.kind === "catGrid") {
      full = hasCatOrder_() ? orderedCategories_().map(c => c.name) : st.initialOrder.concat(
        catsEverydayFirst_().map(c => c.name).filter(n => st.initialOrder.indexOf(n) === -1)
      );
      const slots = st.initialOrder.map(n => full.indexOf(n));
      st.initialOrder.forEach((n, i) => { if (slots[i] !== -1) full[slots[i]] = keys[i]; });
    } else {
      const rest = catsEverydayFirst_().map(c => c.name).filter(n => keys.indexOf(n) === -1);
      full = keys.concat(rest);
    }
    orderData.cats = full;
    save(K.order, orderData);
    pageCards().forEach(c => { renderTiles(c); renderItems(c); });
    if (sheetCard && !$("catSheet").hidden) openMoreSheet(sheetCard);
  }

  function reorderEnd_(st, commit) {
    if (!st) return;
    if (reorderState === st) reorderState = null;
    clearTimeout(st.timer);
    if (st.ghost && st.ghost.parentNode) st.ghost.parentNode.removeChild(st.ghost);
    if (st.el) st.el.classList.remove("drag-source");
    document.documentElement.classList.remove("reorder-drag");
    if (st.active) {
      suppressClickUntil = Date.now() + 400;
      if (commit) {
        if (st.moved) commitReorder_(st);
        else openRenameFromHit_(st); // held still and released -> rename sheet
      }
    }
  }

  function reorderStart_(hit, x, y, touch, id) {
    if (reorderState || !hit) return;
    if (hit.container.querySelectorAll(hit.selector).length < 2) return;
    reorderState = {
      kind: hit.kind, el: hit.el, container: hit.container, selector: hit.selector,
      touch: !!touch, touchId: id, startX: x, startY: y, lastX: x, lastY: y,
      pending: true, active: false, moved: false, timer: 0, ghost: null, initialOrder: []
    };
    const st = reorderState;
    st.timer = setTimeout(() => { if (reorderState === st && st.pending) reorderActivate_(st); }, 380);
  }

  function reorderCancelPending_(st) {
    if (!st) return;
    clearTimeout(st.timer);
    if (reorderState === st) reorderState = null;
  }

  function initReorder_() {
    document.addEventListener("touchstart", e => {
      if (reorderState || e.touches.length !== 1) return;
      const t = e.touches[0];
      const hit = reorderHit_(e.target);
      if (!hit) return;
      reorderStart_(hit, t.clientX, t.clientY, true, t.identifier);
    }, { passive: true });
    document.addEventListener("touchmove", e => {
      const st = reorderState;
      if (!st || !st.touch) return;
      const list = e.touches && e.touches.length ? Array.from(e.touches) : [];
      const t = list.find(x => x.identifier === st.touchId) || list[0];
      if (!t) return;
      if (!st.active) {
        if (Math.abs(t.clientX - st.startX) > 8 || Math.abs(t.clientY - st.startY) > 8) { reorderCancelPending_(st); return; }
        st.lastX = t.clientX; st.lastY = t.clientY;
        return;
      }
      if (e.cancelable) e.preventDefault();
      st.lastX = t.clientX; st.lastY = t.clientY;
      reorderGhostMove_(st, t.clientX, t.clientY);
      reorderDragOver_(st, t.clientX, t.clientY);
    }, { passive: false });
    document.addEventListener("touchend", e => {
      const st = reorderState;
      if (!st || !st.touch) return;
      const changed = e.changedTouches && Array.from(e.changedTouches);
      if (changed && !changed.some(x => x.identifier === st.touchId)) return;
      if (st.active) reorderEnd_(st, true); else reorderCancelPending_(st);
    }, { passive: true });
    document.addEventListener("touchcancel", () => {
      const st = reorderState;
      if (!st || !st.touch) return;
      if (st.active) reorderEnd_(st, true); else reorderCancelPending_(st);
    }, { passive: true });
    document.addEventListener("mousedown", e => {
      if (e.button !== 0 || reorderState) return;
      const hit = reorderHit_(e.target);
      if (!hit) return;
      reorderStart_(hit, e.clientX, e.clientY, false, 0);
    });
    document.addEventListener("mousemove", e => {
      const st = reorderState;
      if (!st || st.touch) return;
      if (!st.active) {
        if (Math.abs(e.clientX - st.startX) < 5 && Math.abs(e.clientY - st.startY) < 5) return;
        st.lastX = e.clientX; st.lastY = e.clientY;
        reorderActivate_(st);
        return;
      }
      e.preventDefault();
      st.lastX = e.clientX; st.lastY = e.clientY;
      reorderGhostMove_(st, e.clientX, e.clientY);
      reorderDragOver_(st, e.clientX, e.clientY);
    });
    document.addEventListener("mouseup", () => {
      const st = reorderState;
      if (!st || st.touch) return;
      if (st.active) reorderEnd_(st, true); else reorderCancelPending_(st);
    });
    document.addEventListener("contextmenu", e => {
      if (reorderState) { e.preventDefault(); return; }
      const hit = reorderHit_(e.target);
      if (hit) { e.preventDefault(); openRenameFromHit_(hit); }
    }, false);
    document.addEventListener("click", e => {
      if (Date.now() < suppressClickUntil) { e.preventDefault(); e.stopPropagation(); }
    }, true);
    window.addEventListener("blur", () => {
      const st = reorderState;
      if (!st) return;
      if (st.active) reorderEnd_(st, true); else reorderCancelPending_(st);
    });
  }

  // ---- hold-and-release rename sheet (items, categories, payment methods) ----
  let renameState = null;

  function openRenameFromHit_(hit) {
    if (!hit || !hit.el) return;
    const kind = hit.kind === "items" ? "item" : hit.kind === "methods" ? "method" : "category";
    const name = hit.kind === "items" ? hit.el.dataset.item : hit.kind === "methods" ? hit.el.dataset.m : hit.el.dataset.cat;
    if (!name) return;
    if (kind === "category" && (isTransferCat(name) || isIncomeCat(name))) {
      toast("Transfers and Income categories can't be renamed here.", { ms: 2500 });
      return;
    }
    let category = "";
    if (kind === "item") {
      const card = hit.el.closest(".row-card");
      category = card ? card.querySelector(".f-cat").value : "";
    }
    openRenameModal({ kind: kind, name: name, category: category });
  }

  // The bottom sheet has a text input, so lift it above the software keyboard (iOS keeps fixed elements
  // under the keyboard unless offset by hand).
  function syncRenameViewport_() {
    const modal = $("renameModal");
    if (!modal) return;
    if (modal.hidden) { modal.style.paddingBottom = ""; return; }
    const vv = window.visualViewport;
    if (!vv) return;
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    modal.style.paddingBottom = kb > 0 ? Math.round(kb) + "px" : "";
  }

  function closeRenameModal() {
    $("renameModal").hidden = true;
    $("renameModal").style.paddingBottom = "";
    renameState = null;
  }

  function openRenameModal(target) {
    if (!target) return;
    if (offline()) { toast("📴 Renaming needs a connection", { ms: 3000 }); return; }
    renameState = { target: target, snapshot: null, usage: {}, warned: false, busy: false };
    $("renameTitle").textContent = target.kind === "category" ? "Rename category" : target.kind === "item" ? "Rename item" : "Rename payment method";
    let ctx = "";
    if (target.kind === "item") {
      const type = (opts && opts.types && opts.types[target.name]) || "";
      ctx = [target.category, type].filter(Boolean).join(" · ");
    } else if (target.kind === "category") {
      const c = ((opts && opts.categories) || []).find(x => x.name === target.name);
      const n = c && c.items ? c.items.length : 0;
      ctx = "Category" + (n ? " · " + n + (n === 1 ? " item uses this category" : " items use this category") : "");
    } else {
      ctx = "Payment method";
    }
    $("renameContext").textContent = ctx;
    $("renameInput").value = target.name;
    $("renameNote").hidden = false;
    $("renameNote").textContent = target.kind === "category"
      ? "Updates the category on every item in it. Past entries keep the old category name."
      : target.kind === "item"
        ? "Past entries keep the old item name, so they won't match the new one."
        : "Past entries keep the old payment method name.";
    $("renameWarn").hidden = true; $("renameWarn").textContent = "";
    $("renameMsg").hidden = true; $("renameMsg").textContent = "";
    $("renameSave").disabled = false; $("renameSave").textContent = "Rename";
    $("renameModal").hidden = false;
    syncRenameViewport_();
    setTimeout(() => { try { $("renameInput").focus(); $("renameInput").select(); } catch (e) {} }, 50);
  }

  function renameResetWarn() {
    if (!renameState || !renameState.warned) return;
    renameState.warned = false;
    renameState.snapshot = null;
    $("renameWarn").hidden = true; $("renameWarn").textContent = "";
    $("renameSave").textContent = "Rename";
  }

  function validateRename_(kind, oldName, newName, settings) {
    const items = settings.items || [];
    if (kind === "item") {
      if (!items.some(i => String(i.item || "").trim() === oldName)) return "That item no longer exists in Settings.";
      if (items.some(i => String(i.item || "").trim() !== oldName && String(i.item || "").trim().toLowerCase() === newName.toLowerCase())) {
        return 'Another item is already called "' + newName + '".';
      }
    } else if (kind === "category") {
      if (!items.some(i => String(i.category || "").trim() === oldName)) return "That category no longer exists in Settings.";
    } else if (kind === "method") {
      const methods = settings.methods || [];
      if (!methods.some(m => String(m || "").trim() === oldName)) return "That payment method no longer exists in Settings.";
      if (methods.some(m => String(m || "").trim() !== oldName && String(m || "").trim().toLowerCase() === newName.toLowerCase())) {
        return 'Another payment method is already called "' + newName + '".';
      }
    }
    return "";
  }

  function renameImpact_(kind, oldName, settings, usage) {
    const items = settings.items || [];
    if (kind === "item") {
      const used = Number((usage && (usage[oldName] || usage[String(oldName).trim()])) || 0);
      return { affectedItems: 1, affectedEntries: used };
    }
    if (kind === "category") {
      const names = items.filter(i => String(i.category || "").trim() === oldName).map(i => String(i.item || "").trim());
      let entries = 0;
      names.forEach(n => { entries += Number((usage && usage[n]) || 0); });
      return { affectedItems: names.length, affectedEntries: entries };
    }
    return { affectedItems: 0, affectedEntries: 0 };
  }

  function applyRenameResult_(target, newName, data) {
    const old = target.name;
    if (target.kind === "item") {
      pageCards().forEach(c => { const ii = c.querySelector(".f-item"); if (ii && ii.value === old) ii.value = newName; });
      if (lastUsed[old]) { lastUsed[newName] = lastUsed[old]; delete lastUsed[old]; }
      save(K.last, lastUsed);
      Object.keys(orderData.items || {}).forEach(k => {
        const list = orderData.items[k];
        if (list && list.indexOf(old) !== -1) orderData.items[k] = list.map(x => x === old ? newName : x);
      });
    } else if (target.kind === "category") {
      pageCards().forEach(c => { const ci = c.querySelector(".f-cat"); if (ci && ci.value === old) ci.value = newName; });
      if (lastUsed.__cat === old) lastUsed.__cat = newName;
      if (lastUsed.__pick === old) lastUsed.__pick = newName;
      save(K.last, lastUsed);
      if (orderData.cats && orderData.cats.length) {
        orderData.cats = orderData.cats.map(x => x === old ? newName : x).filter((x, i, a) => a.indexOf(x) === i);
      }
      if (orderData.items && orderData.items[old]) {
        const merged = (orderData.items[newName] || []).slice();
        orderData.items[old].forEach(n => { if (merged.indexOf(n) === -1) merged.push(n); });
        orderData.items[newName] = merged;
        delete orderData.items[old];
      }
    } else if (target.kind === "method") {
      pageCards().forEach(c => { const mi = c.querySelector(".f-method"); if (mi && mi.value === old) mi.value = newName; });
      if (lastUsed.__method === old) { lastUsed.__method = newName; save(K.last, lastUsed); }
      if (orderData.methods && orderData.methods.length) {
        orderData.methods = orderData.methods.map(x => x === old ? newName : x).filter((x, i, a) => a.indexOf(x) === i);
      }
    }
    save(K.order, orderData);
    if (data && data.options) opts = data.options;
    if (data && data.game) { game = data.game; save(K.game, game); renderGame(); }
    if (opts) save(K.opts, opts);
    refreshLogForm();
  }

  async function renameSave() {
    if (!renameState || renameState.busy) return;
    const st = renameState;
    const target = st.target;
    const newName = $("renameInput").value.trim();
    const fail = t => { const m = $("renameMsg"); m.hidden = false; m.className = "msg err"; m.textContent = t; };
    $("renameMsg").hidden = true;
    if (!newName) return fail("Enter a name.");
    if (newName === target.name) return fail("That's the same name.");
    st.busy = true;
    const btn = $("renameSave");
    btn.disabled = true;
    btn.textContent = "Checking…";
    try {
      let settings = st.snapshot;
      let usage = st.usage || {};
      if (!settings) {
        const cur = await api("getSettings");
        if (!cur || !cur.settings) throw new ApiError("The server sent an unexpected reply. Try again.", "server");
        const invalid = validateRename_(target.kind, target.name, newName, cur.settings);
        if (invalid) { st.busy = false; btn.disabled = false; btn.textContent = st.warned ? "Rename anyway" : "Rename"; return fail(invalid); }
        const impact = renameImpact_(target.kind, target.name, cur.settings, cur.usage || {});
        const mergeCat = target.kind === "category" && (cur.settings.items || []).some(i => String(i.category || "").trim() === newName);
        let warning = "";
        if (target.kind === "item" && impact.affectedEntries > 0) {
          warning = impact.affectedEntries + " past " + (impact.affectedEntries === 1 ? "entry keeps" : "entries keep") + " the old item name and won't match the new one.";
        } else if (target.kind === "category") {
          const partsWarn = [];
          if (impact.affectedItems > 1) partsWarn.push("This renames the category on " + impact.affectedItems + " items.");
          if (mergeCat) partsWarn.push('"' + newName + '" already exists, so those items will merge into it.');
          if (impact.affectedEntries > 0) {
            partsWarn.push(impact.affectedEntries + " past " + (impact.affectedEntries === 1 ? "entry keeps" : "entries keep") + " the old category name and won't match the new one.");
          }
          if (partsWarn.length) warning = partsWarn.join(" ");
        }
        if (warning && !st.warned) {
          st.warned = true;
          st.snapshot = cur.settings;
          st.usage = cur.usage || {};
          const box = $("renameWarn");
          box.hidden = false;
          box.textContent = warning + " Rename anyway?";
          st.busy = false; btn.disabled = false; btn.textContent = "Rename anyway";
          return;
        }
        st.snapshot = cur.settings;
        st.usage = cur.usage || {};
        settings = cur.settings;
        usage = cur.usage || {};
      } else {
        const invalid = validateRename_(target.kind, target.name, newName, settings);
        if (invalid) { st.busy = false; btn.disabled = false; btn.textContent = st.warned ? "Rename anyway" : "Rename"; return fail(invalid); }
      }
      const next = itemsCopy_(settings);
      if (target.kind === "item") {
        const idx = next.items.findIndex(i => i.item === target.name);
        if (idx === -1) throw new Error("That item no longer exists in Settings.");
        next.items[idx].item = newName;
      } else if (target.kind === "category") {
        let changed = 0;
        next.items.forEach(i => { if (i.category === target.name) { i.category = newName; changed++; } });
        if (!changed) throw new Error("That category no longer exists in Settings.");
      } else if (target.kind === "method") {
        const idx = next.methods.indexOf(target.name);
        if (idx === -1) throw new Error("That payment method no longer exists in Settings.");
        next.methods[idx] = newName;
      }
      const data = await api("saveSettings", { settings: itemsPlain_(next), expected: settings });
      if (!data || data.ok === false || !data.settings) {
        st.busy = false; btn.disabled = false; btn.textContent = "Rename";
        st.snapshot = null; st.warned = false;
        $("renameWarn").hidden = true;
        if (data && data.stale) return fail("Settings were changed on another device. Try again.");
        return fail((data && data.message) || "Couldn't rename. Try again.");
      }
      applyRenameResult_(target, newName, data);
      closeRenameModal();
      if (sheetCard && !$("catSheet").hidden) openMoreSheet(sheetCard);
      if (dash.loaded) renderDashboard();
      toast("✅ Renamed to " + newName, { ms: 2500 });
    } catch (e) {
      st.busy = false; btn.disabled = false; btn.textContent = st.warned ? "Rename anyway" : "Rename";
      if (e && e.code === "bad_action") {
        fail("Your Apps Script deployment doesn't have saveSettings yet. In Apps Script, replace Code.gs with the updated copy (budget-quest-app/Code.gs) and deploy a New version, then try again.");
      } else if (handleAuth(e)) {
        closeRenameModal();
      } else {
        fail(friendlyError(e));
      }
    } finally {
      if (renameState === st && !$("renameModal").hidden) {
        st.busy = false;
        btn.disabled = false;
        if (btn.textContent === "Checking…") btn.textContent = st.warned ? "Rename anyway" : "Rename";
      }
    }
  }


  // Money typed on any phone keyboard. Samsung and some Gboard layouts offer "," as the decimal key, which a
  // type="number" input rejects (value comes back empty), so these are text inputs with a decimal keypad.
  // Typing: the first "." or "," is the decimal point, anything else is dropped. Pasting "1,050.00" or
  // "RM 1.050,50" is read as a whole. Max 2 decimals, max 7 whole digits, no leading zeros ("007" -> "7").
  function cleanMoney(raw, pasted) {
    let s = String(raw == null ? "" : raw).replace(/[^\d.,]/g, "");
    if (!s) return "";
    let intPart, frac = "", hasSep = false;
    const dots = (s.match(/\./g) || []).length, commas = (s.match(/,/g) || []).length;
    if (pasted && (dots + commas) > 1) {
      // several separators: the last one is the decimal point only when it is the only one of its kind
      const last = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
      const ch = s[last], same = ch === "." ? dots : commas;
      if (same === 1 && s.length - last - 1 <= 2) { hasSep = true; intPart = s.slice(0, last).replace(/[.,]/g, ""); frac = s.slice(last + 1); }
      else intPart = s.replace(/[.,]/g, ""); // all thousands separators
    } else if (pasted && commas === 1 && dots === 0 && /^\d{1,3},\d{3}$/.test(s)) {
      intPart = s.replace(",", ""); // "1,050" pasted = one thousand and fifty
    } else {
      const i = s.search(/[.,]/);
      if (i === -1) intPart = s;
      else { hasSep = true; intPart = s.slice(0, i); frac = s.slice(i + 1).replace(/[.,]/g, ""); }
    }
    intPart = intPart.replace(/^0+(?=\d)/, "").slice(0, 7);
    if (hasSep) return (intPart || "0") + "." + frac.slice(0, 2);
    return intPart;
  }


  // ---- Cents-first amount (Log form) ----
  // Digits shift in from the right like a payment terminal: 1, 0, 5, 0 shows 0.01, 0.10, 1.05, 10.50.
  // Backspace removes the last digit. Typing "." or "," switches that field to normal decimal typing, so
  // "17" then "." then "5" gives 17.5 (the digits typed so far become the whole ringgit part).
  // A pasted amount is read as a normal amount ("1,050.00" -> 1050.00).
  const amtCents = d => { if (!d) return ""; const n = d.padStart(3, "0"); return n.slice(0, -2) + "." + n.slice(-2); };
  const amtShow = st => (st.mode === "cents" ? amtCents(st.s) : st.s);
  function amtKey(st, ch) {
    if (/\d/.test(ch)) {
      if (st.mode === "cents") { const d = (st.s + ch).replace(/^0+/, ""); return d.length > 9 ? st : { mode: "cents", s: d }; }
      const dot = st.s.indexOf(".");
      if (dot === -1) return st.s.length >= 7 ? st : { mode: "lit", s: (st.s + ch).replace(/^0+(?=\d)/, "") };
      return st.s.length - dot - 1 >= 2 ? st : { mode: "lit", s: st.s + ch };
    }
    if (ch === "." || ch === ",") {
      if (st.mode === "cents") return { mode: "lit", s: (st.s ? String(parseInt(st.s, 10)) : "0") + "." };
      return st.s.indexOf(".") === -1 ? { mode: "lit", s: (st.s || "0") + "." } : st;
    }
    return st;
  }
  function amtBack(st) {
    if (st.mode === "cents") return { mode: "cents", s: st.s.slice(0, -1) };
    const s = st.s.slice(0, -1);
    return s ? { mode: "lit", s: s } : { mode: "cents", s: "" };
  }
  function onAmtInput(el, inputType) {
    const old = el.dataset.prev || "", nv = el.value;
    let st = el._amt || (old ? { mode: "lit", s: cleanMoney(old) } : { mode: "cents", s: "" });
    if (!nv) st = { mode: "cents", s: "" };
    else if (nv.length === old.length + 1 && nv.startsWith(old)) st = amtKey(st, nv.slice(-1));        // one key typed
    else if (nv.length === old.length - 1 && old.startsWith(nv)) st = amtBack(st);                       // backspace
    else if (inputType !== "insertFromPaste" && /^[\d.,]$/.test(nv)) st = amtKey({ mode: "cents", s: "" }, nv); // typed over a selection
    else { const c = cleanMoney(nv, true); st = c ? { mode: "lit", s: c } : { mode: "cents", s: "" }; }      // paste, cut, drag
    el._amt = st;
    const out = amtShow(st);
    el.value = out;
    el.dataset.prev = out;
    try { el.setSelectionRange(out.length, out.length); } catch (err) { /* caret stays where the browser put it */ }
  }

  // ---- calculator sheet (Log amount) ----
  // A small four-function calculator opened from the amount screen. "Use amount" writes the
  // rounded result straight into that entry's amount field.
  let calcCard = null, calcState = { cur: "0", acc: null, op: null, fresh: true, err: false };
  const CALC_OP = { add: "+", sub: "−", mul: "×", div: "÷" };
  function calcReset() { calcState = { cur: "0", acc: null, op: null, fresh: true, err: false }; }
  function calcFmt(n) { return String(Math.round(n * 100) / 100); }
  function calcDo(a, b, op) {
    if (op === "add") return a + b;
    if (op === "sub") return a - b;
    if (op === "mul") return a * b;
    return b === 0 ? NaN : a / b;
  }
  function calcShow() {
    const st = calcState;
    $("calcDisplay").textContent = st.err ? "Error" : st.cur;
    $("calcExpr").textContent = st.acc != null && st.op ? calcFmt(st.acc) + " " + CALC_OP[st.op] : "\u00a0";
    const v = parseFloat(st.cur);
    $("calcUseBtn").disabled = st.err || !(v > 0 && isFinite(v));
  }
  function openCalc(card) {
    calcCard = card;
    const v = parseFloat(card.querySelector(".f-amt").value);
    calcReset();
    if (v > 0 && isFinite(v)) { calcState.cur = String(v); calcState.fresh = true; }
    $("calcModal").hidden = false;
    calcShow();
    try { $("calcModal").querySelector(".modal-box").focus(); } catch (e) {}
  }
  function closeCalc() { $("calcModal").hidden = true; calcCard = null; }
  function calcPress(key) {
    const st = calcState;
    if (key === "clear") { calcReset(); calcShow(); return; }
    if (key === "back") {
      if (st.err) { calcReset(); calcShow(); return; }
      if (st.fresh) return;
      st.cur = st.cur.length > 1 ? st.cur.slice(0, -1) : "0";
      calcShow();
      return;
    }
    if (key === "eq") {
      if (st.op == null || st.err) return;
      const r = calcDo(st.acc, parseFloat(st.cur) || 0, st.op);
      if (!isFinite(r)) { st.err = true; st.acc = null; st.op = null; st.fresh = true; calcShow(); return; }
      st.cur = calcFmt(r); st.acc = null; st.op = null; st.fresh = true;
      calcShow();
      return;
    }
    if (CALC_OP[key]) {
      if (st.err) return;
      if (st.op != null && !st.fresh) {
        const r = calcDo(st.acc, parseFloat(st.cur) || 0, st.op);
        if (!isFinite(r)) { st.err = true; st.acc = null; st.op = null; st.fresh = true; calcShow(); return; }
        st.cur = calcFmt(r);
        st.acc = r;
      } else {
        st.acc = parseFloat(st.cur) || 0;
      }
      st.op = key;
      st.fresh = true;
      calcShow();
      return;
    }
    // digit or "."
    if (st.err) calcReset();
    const s2 = calcState;
    if (s2.fresh) { s2.cur = key === "." ? "0." : key; s2.fresh = false; }
    else if (key === ".") { if (s2.cur.indexOf(".") === -1) s2.cur += "."; }
    else if (s2.cur === "0") s2.cur = key;
    else if (s2.cur.replace(/[^\d]/g, "").length < 10) s2.cur += key;
    calcShow();
  }
  function calcUse() {
    if (!calcCard) return;
    const v = parseFloat(calcState.cur);
    if (calcState.err || !(v > 0 && isFinite(v))) return;
    const card = calcCard, inp = card.querySelector(".f-amt"), out = v.toFixed(2);
    inp.value = out;
    inp._amt = { mode: "lit", s: out };
    inp.dataset.prev = out;
    card.querySelector(".amt-box").classList.remove("field-missing");
    card.classList.remove("invalid");
    closeCalc();
    try { inp.dispatchEvent(new Event("input", { bubbles: true })); } catch (err) { /* ignore */ }
    updateSaveLabel();
  }

  // Keep the field being typed in visible above the software keyboard and the sticky Save dock.
  function keepFieldVisible() {
    const el = document.activeElement;
    if (!el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || /^(date|checkbox|radio|button)$/.test(el.type)) return;
    const vv = window.visualViewport;
    let bottom = vv ? vv.height : window.innerHeight;
    const dock = document.querySelector(".log-dock:not([hidden])");
    if (dock && dock.getClientRects().length) bottom = Math.min(bottom, dock.getBoundingClientRect().top);
    const bar = document.querySelector(".topbar");
    const top = (bar ? bar.getBoundingClientRect().bottom : 0) + 8;
    const r = el.getBoundingClientRect();
    if (r.bottom > bottom - 12) window.scrollBy({ top: r.bottom - bottom + 24, behavior: "smooth" });
    else if (r.top < top) window.scrollBy({ top: r.top - top - 16, behavior: "smooth" });
  }

  // Expense / Income switch on a Log card. Income pins the category to the Income category and shows its items.
  function setKind(card, kind) {
    const inc = kind === "income" ? incomeCatName() : "";
    if (kind === "income" && !inc) return;
    card.dataset.kind = kind;
    card.dataset.picked = "1";
    card.querySelectorAll(".kind-seg:not(.period-seg) button").forEach(b => {
      const on = b.dataset.kind === kind;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on);
    });
    const catInp = card.querySelector(".f-cat");
    card.querySelector(".f-item").value = "";
    if (kind === "income") catInp.value = inc;
    else catInp.value = lastUsed.__cat && opts.categories.some(c => c.name === lastUsed.__cat) && !isIncomeCat(lastUsed.__cat) ? lastUsed.__cat : "";
    card.querySelector(".cat-grid").hidden = kind === "income";
    renderTiles(card);
    renderItems(card);
    card._periodPicked = false;
    card._dueEditing = false;
    if (typeof syncMonthlyForCard_ === "function") syncMonthlyForCard_(card, true);
    syncPayLabel_(card);
    updateSaveLabel();
    if (kind === "income" && card.isConnected && typeof tutorialOnIncomeModeOpened_ === "function") tutorialOnIncomeModeOpened_();
  }

  function openMoreSheet(card) {
    sheetCard = card;
    const cur = card.querySelector(".f-cat").value;
    const tutCore = typeof tutorialCoreActive_ === "function" && tutorialCoreActive_();
    $("catSheetList").innerHTML = catsEverydayFirst_().filter(c => !isIncomeCat(c.name) && !(tutCore && isTransferCat(c.name))).map(c =>
      `<button type="button" class="sheet-cat${c.name === cur ? " on" : ""}" data-cat="${esc(c.name)}">` +
      `<span class="ci">${catIcon(c.name)}</span><span>${esc(c.name)}</span></button>`
    ).join("");
    $("catSheetReset").hidden = !hasCatOrder_();
    $("catSheet").hidden = false;
  }

  function closeCatSheet() {
    $("catSheet").hidden = true;
    sheetCard = null;
  }

  function dateLabel(iso) {
    if (!iso) return "Pick date ▾";
    if (iso === todayISO()) return "Today ▾";
    const y = new Date(); y.setDate(y.getDate() - 1);
    if (iso === toISO(y)) return "Yesterday ▾";
    return fmtDMY(iso) + " ▾";
  }

