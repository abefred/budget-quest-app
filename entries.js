"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// entries.js — search, edit/delete modals, receipt viewer and optimistic delete.
  // ======================= search =======================
  let searchSeq = 0, searchTimer = null;

  async function runSearch() {
    clearTimeout(searchTimer);
    const q = $("searchInput").value.trim();
    const box = $("searchResults");
    if (q.length < 2) { box.innerHTML = ""; return; }
    if (offline()) { box.innerHTML = '<div class="empty">📴 Search needs a connection.</div>'; return; }
    const seq = ++searchSeq;
    if (!box.querySelector(".tx-item")) box.innerHTML = '<div class="empty">Searching...</div>'; // keep old results visible on a re-run
    try {
      const res = await api("searchExpenses", { query: q });
      if (seq !== searchSeq) return;
      renderSearch(res, q);
    } catch (e) {
      if (seq !== searchSeq || handleAuth(e)) return;
      box.innerHTML = `<div class="empty">${esc(friendlyError(e))}</div>`;
    }
  }

  function renderSearch(res, q) {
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

  // ======================= edit / delete =======================
  let editing = null, delArmed = false;
  let editReceipt = null; // { currentId, blob, url, previewUrl, removed, loading, preparing, error, seq }
  const viewerReceipt = { url: "", seq: 0 };

  function renderEditReceipt() {
    try { refreshEditSave(); } catch (e) {}
    const field = $("e-receiptField");
    if (!field) return;
    if (!receiptMode() || !editReceipt) { field.hidden = true; return; }
    field.hidden = false;
    const er = editReceipt;
    const has = !!(er.blob || (er.currentId && !er.removed));
    const src = er.blob ? er.url : (!er.removed && er.currentId ? er.previewUrl : "");
    $("e-receiptEmpty").hidden = has;
    $("e-receiptPreview").hidden = !has;
    const img = $("e-receiptImg");
    if (has && src) { img.src = src; img.hidden = false; } else { img.removeAttribute("src"); img.hidden = true; }
    $("e-receiptView").hidden = !src;
    $("e-receiptGalleryBtn2").hidden = !has;
    $("e-receiptRemove").hidden = !has;
    $("e-receiptGalleryBtn").disabled = offline();
    $("e-receiptGalleryBtn2").disabled = offline();
    let note = "";
    if (offline()) note = "Receipts need a connection.";
    else if (er.preparing) note = "Preparing photo…";
    else if (er.loading) note = "Loading receipt…";
    else if (er.error) note = er.error;
    const n = $("e-receiptNote");
    if (n) { n.hidden = !note; n.textContent = note; }
  }

  function loadEditReceiptPreview(id) {
    if (!editReceipt || !id || editReceipt.currentId !== id) { renderEditReceipt(); return; }
    const seq = ++editReceipt.seq;
    if (offline()) { editReceipt.loading = false; renderEditReceipt(); return; }
    editReceipt.loading = true;
    editReceipt.error = "";
    renderEditReceipt();
    driveGetReceiptBlob_(id).then(blob => {
      if (!editReceipt || editReceipt.seq !== seq) return;
      if (editReceipt.previewUrl) URL.revokeObjectURL(editReceipt.previewUrl);
      editReceipt.previewUrl = URL.createObjectURL(blob);
      editReceipt.loading = false;
      renderEditReceipt();
    }).catch(err => {
      if (!editReceipt || editReceipt.seq !== seq) return;
      editReceipt.loading = false;
      if (handleAuth(err)) showReauth();
      editReceipt.error = (err && err.message) || "Couldn't load receipt preview.";
      renderEditReceipt();
    });
  }

  function setEditReceiptFile(file) {
    if (!file || !editReceipt || !receiptMode()) return;
    if (offline()) { editReceipt.error = "Receipts need a connection."; renderEditReceipt(); return; }
    editReceipt.preparing = true;
    editReceipt.error = "";
    renderEditReceipt();
    compressReceiptImage(file).then(blob => {
      if (!editReceipt) return;
      if (editReceipt.blob && editReceipt.url) URL.revokeObjectURL(editReceipt.url);
      if (editReceipt.previewUrl) { URL.revokeObjectURL(editReceipt.previewUrl); editReceipt.previewUrl = ""; }
      editReceipt.blob = blob;
      editReceipt.url = URL.createObjectURL(blob);
      editReceipt.removed = false;
      editReceipt.preparing = false;
      editReceipt.loading = false;
      editReceipt.error = "";
      editReceipt.seq++;
      renderEditReceipt();
    }).catch(err => {
      if (!editReceipt) return;
      editReceipt.preparing = false;
      editReceipt.error = (err && err.message) || "Couldn't read that image.";
      renderEditReceipt();
    });
  }

  function openReceiptViewer(fileId, localUrl) {
    const modal = $("receiptViewer"), body = $("receiptViewerBody");
    modal.hidden = false;
    const seq = ++viewerReceipt.seq;
    if (viewerReceipt.url) { URL.revokeObjectURL(viewerReceipt.url); viewerReceipt.url = ""; }
    body.innerHTML = "";
    const showImg = src => { const img = document.createElement("img"); img.src = src; img.alt = "Receipt"; body.appendChild(img); };
    if (localUrl) { showImg(localUrl); return; }
    if (!receiptMode()) { body.innerHTML = '<div class="empty">Receipts are available in Google mode.</div>'; return; }
    if (offline()) { body.innerHTML = '<div class="empty">📴 Viewing a receipt needs a connection.</div>'; return; }
    body.innerHTML = '<div class="empty">Loading receipt…</div>';
    driveGetReceiptBlob_(fileId).then(blob => {
      if (seq !== viewerReceipt.seq || modal.hidden) return;
      const url = URL.createObjectURL(blob);
      viewerReceipt.url = url;
      body.innerHTML = "";
      showImg(url);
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
    sel.innerHTML = list.map(v => `<option value="${esc(v)}">${v === "" ? "(none)" : esc(iconFn ? iconFn(v) + " " + v : v)}</option>`).join("");
    sel.value = current || (list.length ? list[0] : "");
  }

  function fillItems(cat, current) {
    const c = opts.categories.find(x => x.name === cat);
    fillSelect($("e-item"), c ? orderedItems_(c) : [], current);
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
  function refreshEditSave() { $("saveEditBtn").disabled = editIsBusy || !editDirty(); }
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

  function openEdit(row) {
    const r = rowIndex[row];
    if (!r || !opts) return;
    if (offline()) { toast("📴 Editing needs a connection", { ms: 3000 }); return; }
    editing = r;
    setDateInput($("e-date"), r.date);
    $("e-amt").value = Number(r.amount).toFixed(2);
    $("e-desc").value = descOf(r);
    fillSelect($("e-cat"), orderedCategories_().map(c => c.name), r.category);
    fillItems(r.category, r.expenseItem);
    fillSelect($("e-method"), orderedMethods_(), r.method, true, v => methodIcon(v) + " " + methodLabel(v));
    if (editReceipt) {
      if (editReceipt.url) URL.revokeObjectURL(editReceipt.url);
      if (editReceipt.previewUrl) URL.revokeObjectURL(editReceipt.previewUrl);
    }
    editReceipt = receiptMode() ? { currentId: r.receipt || "", blob: null, url: "", previewUrl: "", removed: false, loading: false, preparing: false, error: "", seq: 0 } : null;
    renderEditReceipt();
    if (editReceipt && r.receipt) loadEditReceiptPreview(r.receipt);
    editMsg("");
    resetDelete();
    editBase = editSig();
    discardArmed = false;
    $("cancelEditBtn").textContent = "Cancel";
    editBusy(false);
    $("editModal").hidden = false;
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
    if (er && er.preparing) { editMsg("Please wait for the photo to finish preparing."); return; }
    let newReceiptId = undefined;
    if (er && er.blob) {
      if (offline()) { editMsg("Receipt upload needs a connection."); return; }
      if ($("saveEditBtn").disabled) return;
      editBusy(true);
      editMsg("Uploading receipt…");
      const fname = receiptFileName(updated.date, updated.amount, updated.expenseItem, target.id || ("row" + target.row));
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
      failEdit(snap, "save that change", e);
    }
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
    if (pendingDelete) await pendingDelete.flush(); // sheet rows shift, so settle the previous delete first
    const target = editing, snap = snapshotDash();
    closeEdit();
    const removeFn = () => null; removeFn.removes = true;
    patchRowsLocal(target.row, removeFn);
    document.querySelectorAll('#searchResults [data-edit="' + Number(target.row) + '"]').forEach(el => el.remove());
    renderDashboard();
    // The entry disappears now, but the sheet is only touched after 5 s so "Undo" is a true undo.
    const job = { done: false, timer: 0 };
    job.flush = async () => {
      if (job.done) return;
      job.done = true; clearTimeout(job.timer);
      if (pendingDelete === job) pendingDelete = null;
      try {
        const res = await api("deleteExpense", { row: target.row, original: originalOf(target) });
        if (!res.ok) throw new ApiError(res.message || "Delete refused", "server");
        afterEdit();
      } catch (e) { failEdit(snap, "delete that entry", e); if ($("searchInput").value.trim().length >= 2) runSearch(); }
    };
    pendingDelete = job;
    job.timer = setTimeout(job.flush, 5000);
    toast('🗑 Deleted <button type="button" class="toast-undo" id="undoDelBtn">Undo</button>', { ms: 5000 });
    $("undoDelBtn").addEventListener("click", () => {
      if (job.done) return;
      job.done = true; clearTimeout(job.timer);
      if (pendingDelete === job) pendingDelete = null;
      restoreDash(snap);
      toast("↩️ Entry restored", { ms: 2000 });
      if ($("searchInput").value.trim().length >= 2) runSearch();
    });
  }
  let pendingDelete = null;
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && pendingDelete) pendingDelete.flush(); });

