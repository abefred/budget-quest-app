"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// entries.js — search, edit/delete modals, receipt viewer and optimistic delete.
  // ======================= search =======================
  let searchSeq = 0, searchTimer = null;
  let lastSearchRes = null, lastSearchQ = "";

  const SEARCH_HELP_HTML = '<div class="search-empty">Search by <strong>item, category, description, amount</strong> or <strong>month</strong>.' +
    '<div class="search-hint">Try “dec 2026”, “TnG” or “Food”.</div></div>';

  function recentSearches_() { return load(K.recentSearch, []) || []; }
  function rememberRecentSearch_(q) {
    if (!q) return;
    const list = recentSearches_().filter(x => x !== q);
    list.unshift(q);
    save(K.recentSearch, list.slice(0, 5));
  }
  function searchEmptyHtml_() {
    const recent = recentSearches_();
    const chips = recent.length
      ? '<div class="recent-searches">' + recent.map(s =>
          `<button type="button" class="recent-chip" data-recent="${esc(s)}">${esc(s)}</button>`).join("") + "</div>"
      : "";
    return chips + SEARCH_HELP_HTML;
  }

  async function runSearch() {
    clearTimeout(searchTimer);
    const q = $("searchInput").value.trim();
    const box = $("searchResults");
    if (q.length < 2) { box.innerHTML = searchEmptyHtml_(); return; }
    if (offline()) { box.innerHTML = '<div class="empty">📴 Search needs a connection.</div>'; return; }
    const seq = ++searchSeq;
    if (!box.querySelector(".tx-item")) box.innerHTML = '<div class="empty">Searching...</div>'; // keep old results visible on a re-run
    try {
      const res = await api("searchExpenses", { query: q });
      if (seq !== searchSeq) return;
      renderSearch(res, q);
      if (res.rows.length) rememberRecentSearch_(q); // only remember queries that actually matched
    } catch (e) {
      if (seq !== searchSeq || handleAuth(e)) return;
      box.innerHTML = `<div class="empty">${esc(friendlyError(e))}</div>`;
    }
  }

  function renderSearch(res, q) {
    if (typeof entrySwipeReset_ === "function") entrySwipeReset_();
    lastSearchRes = res; lastSearchQ = q;
    const box = $("searchResults");
    if (!res.rows.length) {
      box.innerHTML = `<div class="empty">No entries match "${esc(q)}".</div>
        <div class="search-hint">Tip: search by description, item, category, amount or month (e.g. "dec 2026").</div>`;
      return;
    }
    res.rows.forEach(r => { rowIndex[r.row] = r; });
    const more = res.truncated ? ` · showing the latest ${res.rows.length}` : "";
    box.innerHTML = `<div class="search-sum">${res.total} match${res.total === 1 ? "" : "es"} · ${rm(res.sum)}${more}</div>` +
      res.rows.map(r => txRowHtml(r)).join("");
  }

  // Re-render the current search result without a network round-trip (used after a bulk update).
  function renderSearchLast_() {
    if (lastSearchRes) renderSearch(lastSearchRes, lastSearchQ);
  }

  // ======================= edit / delete =======================
  let editing = null, delArmed = false;
  let editReceipt = null; // { currentId, blob, url, previewUrl, previewBlob, previewImg, removed, loading, preparing, error, seq }
  const viewerReceipt = { url: "", seq: 0 };

  function renderEditReceipt() {
    try { refreshEditSave(); } catch (e) {}
    const field = $("e-receiptField");
    if (!field) return;
    if (!receiptMode() || !editReceipt) { field.hidden = true; return; }
    field.hidden = false;
    const er = editReceipt;
    const has = !!(er.blob || (er.currentId && !er.removed));
    const src = er.previewImg || "";
    $("e-receiptEmpty").hidden = has;
    $("e-receiptPreview").hidden = !has;
    const img = $("e-receiptImg"), ph = $("e-receiptThumbPh");
    if (has && src) { img.src = src; img.hidden = false; if (ph) ph.hidden = true; }
    else { img.removeAttribute("src"); img.hidden = true; if (ph) ph.hidden = false; }
    const canView = has && (!!er.blob || !!er.previewBlob || !!(er.currentId && !er.removed));
    const thumbBtn = $("e-receiptView");
    if (thumbBtn) {
      thumbBtn.hidden = !has;
      thumbBtn.disabled = !canView;
      thumbBtn.title = canView ? "View receipt" : "Preparing receipt preview…";
    }
    $("e-receiptGalleryBtn2").hidden = !has;
    $("e-receiptRemove").hidden = !has;
    $("e-receiptGalleryBtn").disabled = offline();
    $("e-receiptGalleryBtn2").disabled = offline();
    let note = "";
    if (offline()) note = "Receipts need a connection.";
    else if (er.preparing) note = "Preparing receipt…";
    else if (er.loading) note = "Loading receipt…";
    else if (er.error) note = er.error;
    const n = $("e-receiptNote");
    if (n) { n.hidden = !note; n.textContent = note; }
  }

  function loadEditReceiptPreview(id) {
    if (!editReceipt || !id || editReceipt.currentId !== id) { renderEditReceipt(); return; }
    const er = editReceipt;
    const seq = ++er.seq;
    if (offline()) { er.loading = false; renderEditReceipt(); return; }
    er.loading = true;
    er.error = "";
    renderEditReceipt();
    driveGetReceiptBlob_(id).then(blob => {
      if (editReceipt !== er || er.seq !== seq) return;
      if (er.previewUrl) { URL.revokeObjectURL(er.previewUrl); er.previewUrl = ""; }
      er.previewBlob = blob;
      return isPdfBlobAsync_(blob).then(isPdf => {
        if (editReceipt !== er || er.seq !== seq) return;
        if (!isPdf) {
          er.previewUrl = URL.createObjectURL(blob);
          er.previewImg = er.previewUrl;
          er.loading = false;
          renderEditReceipt();
          return;
        }
        return pdfFirstPageDataUrl_(blob, 900, 0.8).then(src => {
          if (editReceipt !== er || er.seq !== seq) return;
          er.previewImg = src;
          er.loading = false;
          renderEditReceipt();
        });
      });
    }).catch(err => {
      if (editReceipt !== er || er.seq !== seq) return;
      er.loading = false;
      if (handleAuth(err)) showReauth();
      er.error = (err && err.message) || "Couldn't load receipt preview.";
      renderEditReceipt();
    });
  }

  function setEditReceiptFile(file) {
    if (!file || !editReceipt || !receiptMode()) return;
    if (offline()) { editReceipt.error = "Receipts need a connection."; renderEditReceipt(); return; }
    const er = editReceipt;
    er.preparing = true;
    er.error = "";
    const seq = ++er.seq;
    renderEditReceipt();
    prepareReceiptBlob_(file).then(blob => {
      if (editReceipt !== er || er.seq !== seq) return;
      return isPdfBlobAsync_(blob).then(isPdf => {
        if (editReceipt !== er || er.seq !== seq) return;
        if (er.blob && er.url) URL.revokeObjectURL(er.url);
        if (er.previewUrl) { URL.revokeObjectURL(er.previewUrl); er.previewUrl = ""; }
        er.blob = blob;
        er.url = URL.createObjectURL(blob);
        er.previewBlob = null;
        er.removed = false;
        er.error = "";
        if (!isPdf) {
          er.previewImg = er.url;
          er.preparing = false;
          er.loading = false;
          renderEditReceipt();
          return;
        }
        er.previewImg = "";
        er.loading = true;
        return pdfFirstPageDataUrl_(blob, 900, 0.8).then(src => {
          if (editReceipt !== er || er.seq !== seq) return;
          er.previewImg = src;
          er.preparing = false;
          er.loading = false;
          renderEditReceipt();
        });
      });
    }).catch(err => {
      if (editReceipt !== er || er.seq !== seq) return;
      er.preparing = false;
      er.loading = false;
      er.error = (err && err.message) || "Couldn't read that file.";
      renderEditReceipt();
    });
  }

  function openReceiptViewer(fileId, localUrl, localBlob) {
    const modal = $("receiptViewer"), body = $("receiptViewerBody");
    modal.hidden = false;
    const seq = ++viewerReceipt.seq;
    if (viewerReceipt.url) { URL.revokeObjectURL(viewerReceipt.url); viewerReceipt.url = ""; }
    body.innerHTML = "";
    const showImg = src => { const img = document.createElement("img"); img.src = src; img.alt = "Receipt"; body.appendChild(img); };
    const showBlob = blob => {
      isPdfBlobAsync_(blob).then(isPdf => {
        if (seq !== viewerReceipt.seq || modal.hidden) return;
        if (!isPdf) {
          const url = URL.createObjectURL(blob);
          viewerReceipt.url = url;
          body.innerHTML = "";
          showImg(url);
          return;
        }
        body.innerHTML = '<div class="empty">Loading receipt…</div>';
        return pdfFirstPageDataUrl_(blob, 1600, 0.85).then(src => {
          if (seq !== viewerReceipt.seq || modal.hidden) return;
          body.innerHTML = "";
          showImg(src);
        });
      }).catch(err => {
        if (seq !== viewerReceipt.seq || modal.hidden) return;
        body.innerHTML = '<div class="empty">' + esc((err && err.message) || "Couldn't preview that PDF.") + "</div>";
      });
    };
    if (localBlob) { showBlob(localBlob); return; }
    if (localUrl) { showImg(localUrl); return; }
    if (!receiptMode()) { body.innerHTML = '<div class="empty">Receipts are available in Google mode.</div>'; return; }
    if (offline()) { body.innerHTML = '<div class="empty">📴 Viewing a receipt needs a connection.</div>'; return; }
    body.innerHTML = '<div class="empty">Loading receipt…</div>';
    driveGetReceiptBlob_(fileId).then(blob => {
      if (seq !== viewerReceipt.seq || modal.hidden) return;
      showBlob(blob);
    }).catch(err => {
      if (seq !== viewerReceipt.seq) return;
      if (handleAuth(err)) showReauth();
      body.innerHTML = '<div class="empty">' + esc((err && err.message) || "Couldn't load receipt.") + "</div>";
    });
  }

  function closeReceiptViewer() {
    const modal = $("receiptViewer");
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    viewerReceipt.seq++;
    if (viewerReceipt.url) { URL.revokeObjectURL(viewerReceipt.url); viewerReceipt.url = ""; }
    $("receiptViewerBody").innerHTML = "";
  }

  function fillSelect(sel, values, current, allowBlank, iconFn) {
    const list = values.slice();
    if (current && list.indexOf(current) === -1) list.push(current); // keep legacy values editable
    if (allowBlank && !current) list.unshift("");
    sel.innerHTML = list.map(v => `<option value="${esc(v)}">${v === "" ? "(none)" : esc(iconFn ? iconFn(v) : v)}</option>`).join("");
    sel.value = current || (list.length ? list[0] : "");
  }

  // ---- Log-style controls for the Edit modal (category tiles, item chips, payment chips) ----
  // Hidden <select> elements (#e-cat, #e-item, #e-method) stay the source of truth so the existing
  // dirty-check, Frequent List sync and save code keep working; these render/toggle the visible chips.
  function renderEditCategoryTiles_() {
    const sel = $("e-cat"), grid = $("e-catGrid");
    if (!sel || !grid) return;
    const names = Array.from(sel.options).map(o => o.value).filter(Boolean);
    const shorts = names.map(catShort);
    const label = (n, i) => (shorts.indexOf(shorts[i]) === shorts.lastIndexOf(shorts[i]) ? shorts[i] : n); // disambiguate duplicate short names
    const cur = sel.value;
    grid.innerHTML = names.map((n, i) =>
      `<button type="button" class="cat-tile${n === cur ? " on" : ""}" data-ecat="${esc(n)}" aria-pressed="${n === cur}" title="${esc(n)}">` +
      `<span class="ci">${catIcon(n)}</span><span class="cl">${esc(label(n, i))}</span></button>`
    ).join("");
  }
  function renderEditItemChips_() {
    const sel = $("e-item"), box = $("e-itemsChips"), field = $("e-itemsField");
    if (!sel || !box) return;
    const items = Array.from(sel.options).map(o => o.value).filter(Boolean);
    const cur = sel.value;
    if (field) field.hidden = !items.length;
    box.innerHTML = items.map(i =>
      `<button type="button" class="chip${i === cur ? " on" : ""}" data-eitem="${esc(i)}" aria-pressed="${i === cur}">${esc(i)}</button>`
    ).join("");
  }
  function fillEditItems_(cat, current) {
    const sel = $("e-item");
    if (!sel) return;
    const c = opts && opts.categories ? opts.categories.find(x => x.name === cat) : null;
    const items = c ? orderedItems_(c).slice() : [];
    if (current && items.indexOf(current) === -1) items.push(current); // keep legacy/unknown items selectable
    sel.innerHTML = items.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join("");
    if (current && items.indexOf(current) !== -1) sel.value = current;
    else if (items.length === 1) sel.value = items[0];
    else sel.value = "";
    renderEditItemChips_();
  }
  function renderEditMethodChips_() {
    const sel = $("e-method"), box = $("e-methodChips");
    if (!sel || !box) return;
    const methods = Array.from(sel.options).map(o => o.value).filter(v => v !== "");
    const cur = sel.value;
    box.innerHTML = methods.map(m => {
      const label = methodLabel(m);
      return `<button type="button" class="chip${m === cur ? " on" : ""}" data-emethod="${esc(m)}" aria-pressed="${m === cur}" title="${esc(m)}">` +
        `<span class="chip-ico" aria-hidden="true">${methodIcon(m)}</span>${esc(label)}</button>`;
    }).join("");
  }
  function scrollEditCategoryIntoView_() {
    const grid = $("e-catGrid");
    if (!grid) return;
    grid.classList.toggle("overflowing", grid.scrollWidth > grid.clientWidth + 2);
    const on = grid.querySelector(".cat-tile.on");
    if (!on) return;
    grid.scrollLeft = Math.max(0, on.offsetLeft - (grid.clientWidth - on.offsetWidth) / 2);
  }
  function editCategoryChanged_(name) {
    const sel = $("e-cat");
    if (sel && sel.value !== name) sel.value = name;
    updateEditKind_();
    fillEditItems_(name, "");
    renderEditCategoryTiles_();
    scrollEditCategoryIntoView_();
    refreshEditSave();
  }
  function pickEditCategory_(name) {
    const sel = $("e-cat");
    if (!sel) return;
    if (sel.value === name) {
      // Tapping the selected category again clears it (and its items).
      sel.value = "";
      if (sel.selectedIndex !== -1) sel.selectedIndex = -1;
      updateEditKind_();
      fillEditItems_("", "");
      renderEditCategoryTiles_();
      refreshEditSave();
      return;
    }
    editCategoryChanged_(name);
  }
  function pickEditItem_(item) {
    const sel = $("e-item");
    if (!sel) return;
    if (sel.value === item) {
      sel.value = "";
      if (sel.selectedIndex !== -1) sel.selectedIndex = -1;
    } else sel.value = item;
    renderEditItemChips_();
    refreshEditSave();
  }
  function pickEditMethod_(m) {
    const sel = $("e-method");
    if (!sel) return;
    if (sel.value === m) {
      sel.value = "";
      if (sel.selectedIndex !== -1) sel.selectedIndex = -1;
    } else sel.value = m;
    renderEditMethodChips_();
    refreshEditSave();
  }

  function editMsg(text) {
    const el = $("editMsg");
    el.hidden = !text;
    el.textContent = text || "";
  }

  // Save stays disabled until something changed; leaving with unsaved changes asks first.
  let editBase = "", editIsBusy = false, discardArmed = false;
  const editSig = () => [$("e-date").value, $("e-cat").value, $("e-item").value, $("e-amt").value, $("e-desc").value, $("e-method").value].join("\u0001");
  const editDirty = () => !!editing && (editSig() !== editBase || !!(editReceipt && (editReceipt.blob || editReceipt.removed)));
  function refreshEditSave() {
    $("saveEditBtn").disabled = editIsBusy || !editDirty();
    if (typeof syncEditRepeatBtn_ === "function") syncEditRepeatBtn_();
  }
  function requestCloseEdit() {
    if (editDirty() && !discardArmed) {
      discardArmed = true;
      $("cancelEditBtn").textContent = "Discard changes";
      editMsg("You have unsaved changes. Tap Discard changes to leave without saving.");
      return;
    }
    closeEdit();
  }

  function editBusy(busy) {
    editIsBusy = busy;
    $("delBtn").disabled = busy;
    refreshEditSave();
  }

  function resetDelete() {
    delArmed = false;
    const b = $("delBtn");
    b.textContent = "Delete";
    b.classList.remove("armed");
  }

  // The Edit modal wording follows the entry: a spend edits as an expense, income keeps its own label.
  function updateEditKind_() {
    const kind = entryKind_($("e-cat").value, "");
    const title = $("editTitle"), lbl = $("e-itemLabel");
    if (title) title.textContent = kind === "income" ? "Edit income" : kind === "transfer" ? "Edit transfer" : "Edit expense";
    if (lbl) lbl.textContent = kind === "income" ? "Income Item" : "Expense Item";
  }

  function openEdit(row) {
    const r = rowIndex[row];
    if (!r || !opts) return;
    if (offline()) { toast("📴 Editing needs a connection", { ms: 3000 }); return; }
    editing = r;
    setDateInput($("e-date"), r.date);
    const amtEl = $("e-amt"), amtVal = Number(r.amount).toFixed(2);
    amtEl.value = amtVal;
    amtEl._amt = { mode: "lit", s: amtVal }; // Log-style cents-first amount editing starts from the saved value
    amtEl.dataset.prev = amtVal;
    $("e-desc").value = descOf(r);
    const edescClear = $("e-descClear");
    if (edescClear) edescClear.hidden = !$("e-desc").value;
    fillSelect($("e-cat"), orderedCategories_().map(c => c.name), r.category);
    updateEditKind_();
    renderEditCategoryTiles_();
    fillEditItems_(r.category, r.expenseItem);
    fillSelect($("e-method"), orderedMethods_(), r.method, true);
    renderEditMethodChips_();
    if (editReceipt) {
      if (editReceipt.url) URL.revokeObjectURL(editReceipt.url);
      if (editReceipt.previewUrl) URL.revokeObjectURL(editReceipt.previewUrl);
    }
    editReceipt = receiptMode() ? { currentId: r.receipt || "", blob: null, url: "", previewUrl: "", previewBlob: null, previewImg: "", removed: false, loading: false, preparing: false, error: "", seq: 0 } : null;
    renderEditReceipt();
    if (editReceipt && r.receipt) loadEditReceiptPreview(r.receipt);
    editMsg("");
    resetDelete();
    editBase = editSig();
    discardArmed = false;
    $("cancelEditBtn").textContent = "Cancel";
    editBusy(false);
    if (typeof syncEditRepeatBtn_ === "function") syncEditRepeatBtn_();
    $("editModal").hidden = false;
    scrollEditCategoryIntoView_(); // layout exists once the modal is visible
  }

  function closeEdit() {
    editing = null;
    discardArmed = false;
    $("cancelEditBtn").textContent = "Cancel";
    if (editReceipt) {
      if (editReceipt.url) URL.revokeObjectURL(editReceipt.url);
      if (editReceipt.previewUrl) URL.revokeObjectURL(editReceipt.previewUrl);
    }
    editReceipt = null;
    resetDelete();
    $("editModal").hidden = true;
  }

  function afterEdit() {
    invalidateDashboard();
    loadDashboard();
    refreshGame();
    if ($("searchInput").value.trim().length >= 2) runSearch();
  }

  const originalOf = r => ({ date: r.date, expenseItem: r.expenseItem, amount: r.amount });

  // ----- optimistic edit/delete: the list updates at once, the Sheet catches up in the background,
  // and the change is rolled back with a message if the Sheet says no. -----
  const inRange = (date, key) => { const p = key.split("|"); return date >= p[0] && date <= p[1]; };

  function snapshotDash() { return { rows: dash.rows.slice(), cache: load(K.dash, {}) }; }
  function restoreDash(s) { dash.rows = s.rows; save(K.dash, s.cache); renderDashboard(); }

  function patchRowsLocal(row, fn) { // fn(rowObj) -> new rowObj | null (remove); later rows shift up when one is removed
    const apply = rows => {
      const out = [];
      rows.forEach(r => {
        if (r.row === row) { const n = fn(r); if (n) out.push(n); }
        else out.push(!fn.removes || r.row < row ? r : Object.assign({}, r, { row: r.row - 1 }));
      });
      return out;
    };
    dash.rows = apply(dash.rows);
    const cache = load(K.dash, {});
    Object.keys(cache).forEach(k => { cache[k].rows = apply(cache[k].rows); });
    save(K.dash, cache);
  }

  function failEdit(snap, what, e) {
    restoreDash(snap);
    if (!handleAuth(e)) toast("⚠️ Couldn't " + what + ": " + esc(e.code === "network" ? "no connection. Nothing was changed." : (e.message || friendlyError(e))), { ms: 7000 });
  }

  async function saveEdit() {
    if (!editing) return;
    const target = editing, er = editReceipt;
    const updated = {
      date: $("e-date").value, category: $("e-cat").value, expenseItem: $("e-item").value,
      amount: $("e-amt").value, description: $("e-desc").value, method: $("e-method").value
    };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(updated.date) || !updated.category || !updated.expenseItem || !(parseFloat(updated.amount) > 0)) {
      editMsg("Please fill in the date, category, item and a positive amount.");
      return;
    }
    if (er && er.preparing) { editMsg("Please wait for the receipt to finish preparing."); return; }
    let newReceiptId = undefined;
    if (er && er.blob) {
      if (offline()) { editMsg("Receipt upload needs a connection."); return; }
      if ($("saveEditBtn").disabled) return;
      editBusy(true);
      editMsg("Uploading receipt…");
      const fname = receiptFileName(updated.date, updated.amount, updated.expenseItem, target.id || ("row" + target.row), er.blob);
      try {
        newReceiptId = await driveUploadReceipt_(er.blob, fname, target.id || ("row" + target.row));
      } catch (e) {
        editBusy(false);
        if (handleAuth(e)) editMsg("Google sign-in expired. Tap \"Sign in again\" above, then try again. Nothing was changed.");
        else editMsg("Receipt upload failed: " + ((e && e.message) || "unknown error") + " Nothing was changed.");
        return;
      }
      editMsg("");
    }
    if (er) {
      if (newReceiptId !== undefined) updated.receipt = newReceiptId;
      else if (er.removed) updated.receipt = "";
      else if (er.currentId) updated.receipt = er.currentId;
      else if (target.receipt !== undefined) updated.receipt = target.receipt;
    }
    const oldReceipt = target.receipt || (er ? er.currentId : "");
    const snap = snapshotDash();
    closeEdit();
    patchRowsLocal(target.row, r => {
      const n = Object.assign({}, r, { date: updated.date, category: updated.category, expenseItem: updated.expenseItem,
        description: updated.description.trim(), method: updated.method, amount: Number(parseFloat(updated.amount).toFixed(2)),
        receipt: updated.receipt !== undefined ? updated.receipt : r.receipt });
      return inRange(n.date, dash.start + "|" + dash.end) ? n : null; // moved out of this range
    });
    renderDashboard();
    toast("✅ Updated", { ms: 1800 });
    try {
      const res = await api("updateExpense", { row: target.row, original: originalOf(target), updated: updated });
      if (!res.ok) throw new ApiError(res.message || "Update refused", "server");
      if (oldReceipt && updated.receipt !== undefined && updated.receipt !== oldReceipt) driveTrashReceipt_(oldReceipt);
      afterEdit();
    } catch (e) {
      if (newReceiptId) driveTrashReceipt_(newReceiptId);
      failEdit(snap, "update that entry", e);
    }
  }

  // Optimistic delete for one row (shared by the Edit modal's Delete button and the swipe-left tray):
  // the entry disappears now, the Sheet is touched after 5 s so "Undo" is a true undo.
  async function deleteRowNow_(target) {
    if (!target) return;
    if (pendingDelete) await pendingDelete.flush(); // sheet rows shift, so settle the previous delete first
    const snap = snapshotDash();
    const removeFn = () => null; removeFn.removes = true;
    patchRowsLocal(target.row, removeFn);
    if (typeof tutorialOnEntryDeleted_ === "function") tutorialOnEntryDeleted_(target.id);
    const sw = document.querySelector('#searchResults .tx-swipe[data-swipe-row="' + Number(target.row) + '"]');
    if (sw) sw.remove();
    else document.querySelectorAll('#searchResults [data-edit="' + Number(target.row) + '"]').forEach(el => el.remove());
    renderDashboard();
    const job = { done: false, timer: 0 };
    job.flush = async () => {
      if (job.done) return;
      job.done = true; clearTimeout(job.timer);
      if (pendingDelete === job) pendingDelete = null;
      try {
        const res = await api("deleteExpense", { row: target.row, original: originalOf(target) });
        if (!res.ok) throw new ApiError(res.message || "Delete refused", "server");
        afterEdit();
        // A planner item logged from this entry goes back to Ready-to-log instead of claiming "Logged".
        const hit = typeof plannerOnEntryDeleted_ === "function" ? plannerOnEntryDeleted_(target.id) : null;
        if (hit) toast("📝 Also un-logged “" + esc(hit.itemName) + "” in " + esc(hit.listTitle), { ms: 3200 });
      } catch (e) { failEdit(snap, "delete that entry", e); if (typeof tutorialOnEntryRestored_ === "function") tutorialOnEntryRestored_(target.id); if ($("searchInput").value.trim().length >= 2) runSearch(); }
    };
    pendingDelete = job;
    job.timer = setTimeout(job.flush, 5000);
    toast('🗑 Deleted <button type="button" class="toast-undo" id="undoDelBtn">Undo</button>', { ms: 5000 });
    $("undoDelBtn").addEventListener("click", () => {
      if (job.done) return;
      job.done = true; clearTimeout(job.timer);
      if (pendingDelete === job) pendingDelete = null;
      restoreDash(snap);
      if (typeof tutorialOnEntryRestored_ === "function") tutorialOnEntryRestored_(target.id);
      toast("↩️ Entry restored", { ms: 2000 });
      if ($("searchInput").value.trim().length >= 2) runSearch();
    });
  }

  async function deleteEntry() {
    if (!editing) return;
    const b = $("delBtn");
    if (!delArmed) {
      delArmed = true;
      b.textContent = "Tap again to delete";
      b.classList.add("armed");
      return;
    }
    const target = editing;
    closeEdit();
    await deleteRowNow_(target);
  }

  // Swipe-left tray Delete for an entry row (Entries list or Search results) — optimistic + Undo toast.
  async function deleteEntryRow_(row) {
    const target = rowIndex[row];
    if (!target) return;
    if (offline()) { toast("📴 Deleting needs a connection", { ms: 3000 }); return; }
    await deleteRowNow_(target);
  }
  let pendingDelete = null;
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && pendingDelete) pendingDelete.flush(); });

  // ======================= swipe-left Edit/Delete for entry rows =======================
  // Same gesture language as Planner item rows, applied to every editable entry row in the Dashboard
  // Entries list (#txList) and Search results (#searchResults). The row and its action tray sit side
  // by side on a sliding track, so no opaque row background is needed over cards/income tints.
  let eswOpen = null;      // currently revealed row wrapper
  let esw = null;          // gesture in progress
  let eswSuppress = 0;     // swallow the synthetic click after a swipe/dismiss

  function eswWrapFor_(target) {
    if (!target || !target.closest) return null;
    if (target.closest(".tx-swipe-actions")) return null;
    if (target.closest("button, a, input, select, textarea, [data-rep-add]")) return null;
    const wrap = target.closest(".tx-swipe");
    return wrap && wrap.querySelector(".tx-item[data-edit]") ? wrap : null;
  }
  function eswWidth_(wrap) {
    const acts = wrap.querySelector(".tx-swipe-actions");
    return acts ? acts.offsetWidth : 136;
  }
  function eswSetOpen_(wrap, on) {
    if (!wrap) return;
    const track = wrap.querySelector(".tx-swipe-track");
    const acts = wrap.querySelector(".tx-swipe-actions");
    wrap.classList.toggle("is-open", !!on);
    if (track) track.style.transform = on ? "translate3d(" + (-eswWidth_(wrap)) + "px,0,0)" : "";
    if (acts) {
      acts.setAttribute("aria-hidden", on ? "false" : "true");
      Array.prototype.forEach.call(acts.querySelectorAll("button"), b => { b.tabIndex = on ? 0 : -1; });
    }
  }
  function closeEntrySwipe_() {
    const o = eswOpen;
    eswOpen = null;
    if (o) eswSetOpen_(o.wrap, false);
  }
  function entrySwipeReset_() { // the list is about to re-render: drop state without touching old DOM
    eswOpen = null;
    esw = null;
  }
  function entrySwipeOpen_() { return !!eswOpen; }
  function entrySwipeSuppressed_() { return Date.now() < eswSuppress; }

  function eswStart_(wrap, x, y, touch, touchId) {
    if (esw) return;
    const track = wrap.querySelector(".tx-swipe-track");
    if (!track) return;
    const openNow = !!(eswOpen && eswOpen.wrap === wrap);
    const base = openNow ? -eswWidth_(wrap) : 0;
    esw = { wrap: wrap, track: track, touch: !!touch, touchId: touchId, startX: x, startY: y, base: base, width: eswWidth_(wrap), mode: "", dx: 0, tx: base };
  }
  function eswMove_(x, y, ev) {
    const g = esw;
    if (!g) return;
    const dx = x - g.startX, dy = y - g.startY;
    g.dx = dx;
    if (!g.mode) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      // Direction lock: horizontal = swipe reveal (leftward, or rightward when this row is already open).
      if (Math.abs(dx) > Math.abs(dy) && (dx < 0 || g.base < 0)) {
        g.mode = "swipe";
        if (eswOpen && eswOpen.wrap !== g.wrap) closeEntrySwipe_();
        g.wrap.classList.add("is-swiping");
      } else {
        g.mode = "scroll";
        esw = null;
        return;
      }
    }
    if (g.mode === "swipe") {
      if (ev && ev.cancelable) ev.preventDefault();
      const tx = Math.max(-g.width, Math.min(0, g.base + dx));
      g.tx = tx;
      g.track.style.transform = "translate3d(" + tx + "px,0,0)";
    }
  }
  function eswEnd_(cancelled) {
    const g = esw;
    if (!g) return;
    esw = null;
    if (g.mode !== "swipe") return;
    g.wrap.classList.remove("is-swiping");
    const keep = cancelled ? g.base < 0
      : (g.base < 0 ? g.dx < g.width * 0.4 : g.tx <= -g.width * 0.45);
    if (keep) {
      eswOpen = { wrap: g.wrap };
      eswSetOpen_(g.wrap, true);
    } else {
      if (eswOpen && eswOpen.wrap === g.wrap) eswOpen = null;
      eswSetOpen_(g.wrap, false);
    }
    eswSuppress = Date.now() + 350;
  }

  function initEntrySwipe_() {
    ["txList", "searchResults"].forEach(id => {
      const box = $(id);
      if (!box || box._eswBound) return;
      box._eswBound = true;
      box.addEventListener("touchstart", e => {
        if (e.touches.length !== 1 || esw) return;
        if (bulkIsSelecting_()) { if (eswOpen) closeEntrySwipe_(); return; }
        const t = e.touches[0];
        if (eswOpen) {
          if (e.target.closest && e.target.closest(".tx-swipe-actions")) return; // tray buttons stay tappable
          const wrap = eswWrapFor_(e.target);
          if (wrap && wrap === eswOpen.wrap) { eswStart_(wrap, t.clientX, t.clientY, true, t.identifier); return; }
          closeEntrySwipe_();
          eswSuppress = Date.now() + 350;
          return;
        }
        const wrap = eswWrapFor_(e.target);
        if (wrap) eswStart_(wrap, t.clientX, t.clientY, true, t.identifier);
      }, { passive: true });
      box.addEventListener("touchmove", e => {
        const g = esw;
        if (!g || !g.touch) return;
        const list = e.touches && e.touches.length ? Array.from(e.touches) : [];
        const t = list.find(x => x.identifier === g.touchId) || list[0];
        if (t) eswMove_(t.clientX, t.clientY, e);
      }, { passive: false });
      box.addEventListener("touchend", e => {
        const g = esw;
        if (!g || !g.touch) return;
        const changed = e.changedTouches && Array.from(e.changedTouches);
        if (changed && !changed.some(x => x.identifier === g.touchId)) return;
        eswEnd_(false);
      }, { passive: true });
      box.addEventListener("touchcancel", () => {
        const g = esw;
        if (!g || !g.touch) return;
        eswEnd_(true);
      }, { passive: true });
      // Mouse equivalents so desktop can drag a row left to reveal the tray.
      box.addEventListener("mousedown", e => {
        if (e.button !== 0 || esw) return;
        if (bulkIsSelecting_()) { if (eswOpen) closeEntrySwipe_(); return; }
        if (eswOpen) {
          if (e.target.closest && e.target.closest(".tx-swipe-actions")) return;
          const wrap = eswWrapFor_(e.target);
          if (wrap && wrap === eswOpen.wrap) { eswStart_(wrap, e.clientX, e.clientY, false, 0); return; }
          closeEntrySwipe_();
          eswSuppress = Date.now() + 300;
          return;
        }
        const wrap = eswWrapFor_(e.target);
        if (wrap) eswStart_(wrap, e.clientX, e.clientY, false, 0);
      });
    });
    document.addEventListener("mousemove", e => {
      const g = esw;
      if (!g || g.touch) return;
      eswMove_(e.clientX, e.clientY, e);
    });
    document.addEventListener("mouseup", () => {
      const g = esw;
      if (!g || g.touch) return;
      eswEnd_(false);
    });
    window.addEventListener("scroll", () => { if (!esw && eswOpen) closeEntrySwipe_(); }, true);
    window.addEventListener("blur", () => { if (esw && !esw.touch) eswEnd_(true); });
  }

  // ======================= bulk edit (multi-select) =======================
  // Search → Select toggles a selection mode over the results; each row then toggles a check
  // instead of opening Edit. The bottom bar offers Recategorize and Delete, applied to every
  // selected row through the bulk backend actions (updateExpenses / deleteExpenses). Bulk edits
  // are non-optimistic: the Sheet is changed first, then the local list, and a row the server
  // refuses (changed/moved elsewhere) is reported and skipped rather than silently overwritten.
  let selectMode = false;
  let bulkDeleteArmed = false;
  const selectedRows = new Map(); // row -> row object (search result / dashboard row)

  function bulkSelected_() { return Array.from(selectedRows.values()); }

  function bulkApplySelectedClasses_() {
    selectedRows.forEach((r, row) => {
      const el = document.querySelector(`#searchResults [data-edit="${row}"]`);
      if (el) el.classList.add("is-selected");
    });
  }

  function renderBulkBar_() {
    const bar = $("bulkBar");
    if (!bar) return;
    bar.hidden = !selectMode;
    if (!selectMode) return;
    const n = selectedRows.size;
    const sum = bulkSelected_().reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const cnt = $("bulkCount");
    if (cnt) cnt.textContent = n ? `${n} selected · ${rm(sum)}` : "0 selected";
    const recat = $("bulkRecatBtn"), del = $("bulkDeleteBtn");
    if (recat) recat.disabled = !n;
    if (del) del.disabled = !n;
  }

  function bulkClear_() {
    selectedRows.clear();
    bulkDeleteArmed = false;
    const del = $("bulkDeleteBtn");
    if (del) { del.textContent = "🗑 Delete"; del.classList.remove("armed"); }
    document.querySelectorAll("#searchResults .tx-item.is-selected").forEach(el => el.classList.remove("is-selected"));
    renderBulkBar_();
  }

  function bulkSetMode_(on) {
    if (on) closeEntrySwipe_(); // no swipe tray while picking rows for bulk actions
    selectMode = on;
    const view = $("view-search"), btn = $("searchSelectBtn");
    if (view) view.classList.toggle("is-selecting", on);
    if (btn) btn.textContent = on ? "Done" : "Select";
    if (!on) bulkClear_();
    renderBulkBar_();
  }

  function bulkExitSelect_() { if (selectMode) bulkSetMode_(false); }
  function bulkIsSelecting_() { return selectMode; }

  function bulkToggleRow_(row) {
    const r = rowIndex[row];
    if (!r) return;
    if (selectedRows.has(row)) selectedRows.delete(row);
    else selectedRows.set(row, r);
    const el = document.querySelector(`#searchResults [data-edit="${row}"]`);
    if (el) el.classList.toggle("is-selected", selectedRows.has(row));
    bulkDeleteArmed = false;
    const del = $("bulkDeleteBtn");
    if (del) { del.textContent = "🗑 Delete"; del.classList.remove("armed"); }
    renderBulkBar_();
  }

  // ----- Recategorize: move every selected row to a new category + item -----
  function bulkFillItems_(catName) {
    const cat = opts && opts.categories ? opts.categories.find(c => c.name === catName) : null;
    const items = cat ? orderedItems_(cat) : [];
    const sel = $("bulkRecatItem");
    if (!sel) return;
    sel.innerHTML = items.length
      ? items.map(i => `<option value="${esc(i)}">${esc(i)}</option>`).join("")
      : '<option value="">No items</option>';
    sel.value = items.length ? items[0] : "";
  }

  function bulkRecatMsg_(text) {
    const m = $("bulkRecatMsg");
    if (!m) return;
    m.textContent = text || "";
    m.hidden = !text;
    m.className = "msg err";
  }

  function openBulkRecat_() {
    const n = selectedRows.size;
    if (!n) return;
    const count = $("bulkRecatCount");
    if (count) count.textContent = `${n} ${n === 1 ? "entry" : "entries"} will move to a new category & item.`;
    const catSel = $("bulkRecatCat");
    const cats = orderedCategories_();
    if (!catSel) return;
    catSel.innerHTML = cats.map(c => `<option value="${esc(c.name)}">${esc(catIcon(c.name))} ${esc(c.name)}</option>`).join("");
    // Default to the most common category among the selection, else the first one.
    const tally = {};
    bulkSelected_().forEach(r => { tally[r.category] = (tally[r.category] || 0) + 1; });
    const best = Object.keys(tally).sort((a, b) => tally[b] - tally[a])[0];
    catSel.value = best || (cats[0] ? cats[0].name : "");
    bulkFillItems_(catSel.value);
    bulkRecatMsg_("");
    const save = $("bulkRecatSave");
    if (save) { save.disabled = false; save.textContent = "Apply"; }
    $("bulkRecatModal").hidden = false;
  }

  async function bulkRecatSave_() {
    const catName = $("bulkRecatCat").value;
    const item = $("bulkRecatItem").value;
    if (!catName) { bulkRecatMsg_("Pick a category."); return; }
    if (!item) { bulkRecatMsg_("Pick an item."); return; }
    if (offline()) { bulkRecatMsg_("Editing needs a connection."); return; }
    const save = $("bulkRecatSave");
    save.disabled = true; save.textContent = "Applying…";
    const items = bulkSelected_().map(r => ({
      row: r.row,
      original: originalOf(r),
      updated: { date: r.date, category: catName, expenseItem: item, description: descOf(r), method: r.method, amount: Number(r.amount).toFixed(2) }
    }));
    try {
      const res = await api("updateExpenses", { items });
      if (!res.ok) { bulkRecatMsg_(res.message || "Update refused."); save.disabled = false; save.textContent = "Apply"; return; }
      const accepted = new Set(res.results.filter(x => x.ok).map(x => x.row));
      const failed = res.results.filter(x => !x.ok).length;
      // Apply the change locally to the rows the server accepted, then drop them from the selection
      // (failed rows stay selected so the user can retry or review them).
      bulkSelected_().forEach(r => { if (accepted.has(r.row)) { r.category = catName; r.expenseItem = item; } });
      accepted.forEach(row => selectedRows.delete(row));
      renderSearchLast_();
      bulkApplySelectedClasses_();
      renderBulkBar_();
      $("bulkRecatModal").hidden = true;
      invalidateDashboard(); loadDashboard(); refreshGame();
      const n = accepted.size;
      if (failed) toast(`⚠️ ${n} updated, ${failed} skipped (changed elsewhere)`, { ms: 5000 });
      else toast(`✅ ${n} ${n === 1 ? "entry" : "entries"} recategorized`, { ms: 2200 });
      if (!selectedRows.size) bulkSetMode_(false);
    } catch (e) {
      if (handleAuth(e)) { save.disabled = false; save.textContent = "Apply"; return; }
      bulkRecatMsg_(friendlyError(e));
      save.disabled = false; save.textContent = "Apply";
    }
  }

  // ----- Delete: two-tap arm, then remove every selected row -----
  async function bulkDelete_() {
    const n = selectedRows.size;
    if (!n) return;
    const del = $("bulkDeleteBtn");
    if (!bulkDeleteArmed) {
      bulkDeleteArmed = true;
      del.textContent = "Tap again";
      del.classList.add("armed");
      return;
    }
    if (offline()) { toast("📴 Deleting needs a connection", { ms: 3000 }); return; }
    del.disabled = true; del.textContent = "Deleting…";
    const sel = bulkSelected_();
    const items = sel.map(r => ({ row: r.row, original: originalOf(r) }));
    try {
      const res = await api("deleteExpenses", { items });
      if (!res.ok) {
        toast("⚠️ " + (res.message || "Delete refused"), { ms: 5000 });
        bulkDeleteArmed = false;
        del.classList.remove("armed");
        del.textContent = "🗑 Delete";
        del.disabled = false;
        return;
      }
      const okRows = new Set(res.results.filter(x => x.ok).map(x => x.row));
      const ok = okRows.size;
      const failed = res.results.filter(x => !x.ok).length;
      // Planner items logged from the deleted entries go back to Ready-to-log.
      const unlogged = [];
      sel.forEach(r => {
        if (!okRows.has(r.row)) return;
        if (typeof tutorialOnEntryDeleted_ === "function") tutorialOnEntryDeleted_(r.id);
        const hit = typeof plannerOnEntryDeleted_ === "function" ? plannerOnEntryDeleted_(r.id) : null;
        if (hit) unlogged.push(hit);
      });
      const unTxt = unlogged.length === 1
        ? ` · also un-logged “${esc(unlogged[0].itemName)}” in ${esc(unlogged[0].listTitle)}`
        : (unlogged.length ? ` · also un-logged ${unlogged.length} Planner items` : "");
      // Deletes shift sheet rows below the removed ones, so the row numbers are stale now — leave
      // select mode and re-query so the list shows fresh, correctly-numbered rows.
      bulkSetMode_(false);
      if ($("searchInput").value.trim().length >= 2) runSearch();
      invalidateDashboard(); loadDashboard(); refreshGame();
      if (failed) toast(`⚠️ ${ok} deleted, ${failed} skipped (changed elsewhere)` + unTxt, { ms: 5000 });
      else toast(`🗑 Deleted ${ok} ${ok === 1 ? "entry" : "entries"}` + unTxt, { ms: unTxt ? 3000 : 2200 });
    } catch (e) {
      if (handleAuth(e)) {
        bulkDeleteArmed = false;
        del.classList.remove("armed");
        del.textContent = "🗑 Delete";
        del.disabled = false;
        return;
      }
      toast("⚠️ " + friendlyError(e), { ms: 6000 });
      bulkDeleteArmed = false;
      del.classList.remove("armed");
      del.textContent = "🗑 Delete";
      del.disabled = false;
    }
  }

  // ----- Shared update commit + per-row full updated object -----
  function bulkBaseUpdated_(r) {
    return {
      date: r.date,
      category: r.category,
      expenseItem: r.expenseItem,
      description: descOf(r),
      method: r.method,
      amount: Number(r.amount).toFixed(2)
    };
  }

  async function bulkCommitUpdate_(items, verb) {
    if (offline()) { toast("📴 Editing needs a connection", { ms: 3000 }); return false; }
    let res;
    try {
      res = await api("updateExpenses", { items });
    } catch (e) {
      if (handleAuth(e)) return false;
      toast("⚠️ " + friendlyError(e), { ms: 6000 });
      return false;
    }
    if (!res.ok) { toast("⚠️ " + (res.message || "Update refused"), { ms: 5000 }); return false; }
    const accepted = new Set(res.results.filter(x => x.ok).map(x => x.row));
    const failed = res.results.filter(x => !x.ok).length;
    items.forEach(it => {
      const r = rowIndex[it.row];
      if (!r || !accepted.has(it.row)) return;
      const u = it.updated;
      r.date = u.date; r.category = u.category; r.expenseItem = u.expenseItem;
      r.description = u.description; r.method = u.method; r.amount = Number(u.amount);
    });
    accepted.forEach(row => selectedRows.delete(row));
    renderSearchLast_();
    bulkApplySelectedClasses_();
    renderBulkBar_();
    invalidateDashboard(); loadDashboard(); refreshGame();
    const n = accepted.size;
    if (failed) toast(`⚠️ ${n} updated, ${failed} skipped (changed elsewhere)`, { ms: 5000 });
    else toast(`✅ ${n} ${n === 1 ? "entry" : "entries"} ${verb}`, { ms: 2200 });
    if (!selectedRows.size) bulkSetMode_(false);
    return true;
  }

  function shiftDate_(iso, n) {
    const d = new Date(iso + "T00:00:00");
    d.setDate(d.getDate() + n);
    return toISO(d);
  }

  // ----- Re-date: set a specific date, or shift every row by ±N days -----
  let bulkDateMode = "set"; // "set" | "shift"
  function bulkDateSetMode_(mode) {
    bulkDateMode = mode;
    document.querySelectorAll("#bulkDateModal [data-bdate]").forEach(b => {
      const on = b.dataset.bdate === mode;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on);
    });
    const setF = $("bulkDateSetField"), shiftF = $("bulkDateShiftField");
    if (setF) setF.hidden = mode !== "set";
    if (shiftF) shiftF.hidden = mode !== "shift";
    bulkDateMsg_("");
  }
  function bulkDateMsg_(text) { const m = $("bulkDateMsg"); if (m) { m.textContent = text || ""; m.hidden = !text; m.className = "msg err"; } }

  function openBulkDate_() {
    const n = selectedRows.size;
    if (!n) return;
    $("bulkDateCount").textContent = n + (n === 1 ? " entry" : " entries") + " will be re-dated.";
    if ($("bulkDateInput")) $("bulkDateInput").value = "";
    if ($("bulkDateShift")) $("bulkDateShift").value = "1";
    bulkDateSetMode_("set");
    $("bulkDateModal").hidden = false;
  }

  async function bulkDateSave_() {
    if (offline()) { bulkDateMsg_("Editing needs a connection."); return; }
    let transform;
    if (bulkDateMode === "set") {
      const date = ($("bulkDateInput") && $("bulkDateInput").value) || "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { bulkDateMsg_("Pick a date."); return; }
      transform = r => { const u = bulkBaseUpdated_(r); u.date = date; return u; };
    } else {
      const shift = parseInt(($("bulkDateShift") && $("bulkDateShift").value) || "", 10);
      if (!shift) { bulkDateMsg_("Enter a number of days to shift (e.g. 3 or -3)."); return; }
      transform = r => { const u = bulkBaseUpdated_(r); u.date = shiftDate_(r.date, shift); return u; };
    }
    const items = bulkSelected_().map(r => ({ row: r.row, original: originalOf(r), updated: transform(r) }));
    if (await bulkCommitUpdate_(items, "re-dated")) $("bulkDateModal").hidden = true;
  }

  // ----- Change payment method -----
  function openBulkMethod_() {
    const n = selectedRows.size;
    if (!n) return;
    $("bulkMethodCount").textContent = n + (n === 1 ? " entry" : " entries") + " will change method.";
    const sel = $("bulkMethodSel");
    const methods = orderedMethods_();
    sel.innerHTML = methods.map(m => `<option value="${esc(m)}">${esc(methodLabel(m))}</option>`).join("");
    const tally = {};
    bulkSelected_().forEach(r => { tally[r.method] = (tally[r.method] || 0) + 1; });
    const best = Object.keys(tally).sort((a, b) => tally[b] - tally[a])[0];
    sel.value = best || (methods[0] || "");
    $("bulkMethodModal").hidden = false;
  }

  async function bulkMethodSave_() {
    const method = $("bulkMethodSel").value;
    if (!method) return;
    if (offline()) { toast("📴 Editing needs a connection", { ms: 3000 }); return; }
    const items = bulkSelected_().map(r => {
      const u = bulkBaseUpdated_(r); u.method = method;
      return { row: r.row, original: originalOf(r), updated: u };
    });
    if (await bulkCommitUpdate_(items, "updated")) $("bulkMethodModal").hidden = true;
  }

  // ----- Note: find & replace, or set a whole note -----
  function bulkNoteMsg_(text) { const m = $("bulkNoteMsg"); if (m) { m.textContent = text || ""; m.hidden = !text; m.className = "msg err"; } }

  function openBulkNote_() {
    const n = selectedRows.size;
    if (!n) return;
    $("bulkNoteCount").textContent = n + (n === 1 ? " entry" : " entries") + " will be updated.";
    if ($("bulkNoteFind")) $("bulkNoteFind").value = "";
    if ($("bulkNoteReplace")) $("bulkNoteReplace").value = "";
    bulkNoteMsg_("");
    $("bulkNoteModal").hidden = false;
  }

  async function bulkNoteSave_() {
    const find = ($("bulkNoteFind") && $("bulkNoteFind").value) || "";
    const replace = ($("bulkNoteReplace") && $("bulkNoteReplace").value) || "";
    if (!find && !replace) { bulkNoteMsg_("Enter text to find or to replace with."); return; }
    if (offline()) { bulkNoteMsg_("Editing needs a connection."); return; }
    const items = bulkSelected_().map(r => {
      const cur = descOf(r) || "";
      const u = bulkBaseUpdated_(r);
      u.description = find ? cur.split(find).join(replace) : replace;
      return { row: r.row, original: originalOf(r), updated: u };
    });
    if (await bulkCommitUpdate_(items, "updated")) $("bulkNoteModal").hidden = true;
  }

  // ----- Amount: add / subtract a fixed amount, or scale by a percentage -----
  let bulkAmtOp = "add"; // "add" | "subtract" | "scale"
  function bulkAmtSetOp_(op) {
    bulkAmtOp = op;
    document.querySelectorAll("#bulkAmtModal [data-bamt]").forEach(b => {
      const on = b.dataset.bamt === op;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on);
    });
    const label = $("bulkAmtLabel");
    if (label) label.textContent = op === "scale" ? "Percent (100 = unchanged)" : (op === "add" ? "Amount to add (RM)" : "Amount to subtract (RM)");
    bulkAmtMsg_("");
  }
  function bulkAmtMsg_(text) { const m = $("bulkAmtMsg"); if (m) { m.textContent = text || ""; m.hidden = !text; m.className = "msg err"; } }

  function openBulkAmt_() {
    const n = selectedRows.size;
    if (!n) return;
    $("bulkAmtCount").textContent = n + (n === 1 ? " entry" : " entries") + " will be adjusted.";
    if ($("bulkAmtValue")) $("bulkAmtValue").value = "";
    bulkAmtSetOp_("add");
    $("bulkAmtModal").hidden = false;
  }

  async function bulkAmtSave_() {
    const val = parseFloat(($("bulkAmtValue") && $("bulkAmtValue").value) || "");
    if (!(val > 0)) { bulkAmtMsg_("Enter a positive number."); return; }
    if (bulkAmtOp === "scale" && val > 1000) { bulkAmtMsg_("Percent looks too large (max 1000)."); return; }
    if (offline()) { bulkAmtMsg_("Editing needs a connection."); return; }
    const planned = bulkSelected_().map(r => {
      const old = Number(r.amount) || 0;
      let next = bulkAmtOp === "add" ? old + val : bulkAmtOp === "subtract" ? old - val : old * val / 100;
      return { r, next: Math.round(next * 100) / 100 };
    });
    const bad = planned.filter(p => !(p.next > 0));
    if (bad.length) {
      bulkAmtMsg_(bad.length + (bad.length === 1 ? " entry would" : " entries would") + " drop to RM0 or less — use a smaller amount.");
      return;
    }
    const items = planned.map(p => {
      const u = bulkBaseUpdated_(p.r); u.amount = p.next.toFixed(2);
      return { row: p.r.row, original: originalOf(p.r), updated: u };
    });
    if (await bulkCommitUpdate_(items, "adjusted")) $("bulkAmtModal").hidden = true;
  }

  function initBulkEdit_() {
    const view = $("view-search");
    if (!view || view.dataset.bulkWired) return;
    view.dataset.bulkWired = "1";
    $("searchSelectBtn").addEventListener("click", () => bulkSetMode_(!selectMode));
    $("bulkCancel").addEventListener("click", () => bulkSetMode_(false));
    $("bulkRecatBtn").addEventListener("click", openBulkRecat_);
    $("bulkDateBtn").addEventListener("click", openBulkDate_);
    $("bulkMethodBtn").addEventListener("click", openBulkMethod_);
    $("bulkNoteBtn").addEventListener("click", openBulkNote_);
    $("bulkAmtBtn").addEventListener("click", openBulkAmt_);
    $("bulkDeleteBtn").addEventListener("click", bulkDelete_);

    $("bulkRecatClose").addEventListener("click", () => { $("bulkRecatModal").hidden = true; });
    $("bulkRecatCancel").addEventListener("click", () => { $("bulkRecatModal").hidden = true; });
    $("bulkRecatModal").addEventListener("click", e => { if (e.target.id === "bulkRecatModal") $("bulkRecatModal").hidden = true; });
    $("bulkRecatCat").addEventListener("change", e => bulkFillItems_(e.target.value));
    $("bulkRecatSave").addEventListener("click", bulkRecatSave_);

    // Generic close/cancel/backdrop + save wiring for the four new sheets.
    [["bulkDateModal", "bulkDateClose", "bulkDateCancel", "bulkDateSave", bulkDateSave_],
     ["bulkMethodModal", "bulkMethodClose", "bulkMethodCancel", "bulkMethodSave", bulkMethodSave_],
     ["bulkNoteModal", "bulkNoteClose", "bulkNoteCancel", "bulkNoteSave", bulkNoteSave_],
     ["bulkAmtModal", "bulkAmtClose", "bulkAmtCancel", "bulkAmtSave", bulkAmtSave_]].forEach(([modalId, closeId, cancelId, saveId, fn]) => {
      const modal = $(modalId);
      $(closeId).addEventListener("click", () => { modal.hidden = true; });
      $(cancelId).addEventListener("click", () => { modal.hidden = true; });
      modal.addEventListener("click", e => { if (e.target.id === modalId) modal.hidden = true; });
      $(saveId).addEventListener("click", fn);
    });

    // Mode/op toggles inside the new sheets.
    document.querySelectorAll("#bulkDateModal [data-bdate]").forEach(b => b.addEventListener("click", () => bulkDateSetMode_(b.dataset.bdate)));
    document.querySelectorAll("#bulkAmtModal [data-bamt]").forEach(b => b.addEventListener("click", () => bulkAmtSetOp_(b.dataset.bamt)));
  }

