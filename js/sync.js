"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// sync.js — pending offline queue and data refresh.
  // ======================= pending queue =======================
  function renderPending() {
    const card = $("pendingCard");
    card.hidden = queue.length === 0;
    $("pendingCount").textContent = queue.length ? "(" + queue.length + ")" : "";
    $("pendingList").innerHTML = queue.map(q => `
      <div class="pending-item ${q.error ? "has-error" : ""}${pendingArmed_(q.id) ? " is-armed" : ""}" data-del="${esc(q.id)}">
        <div>
          <div class="p-title">${esc(q.expenseItem)} · ${rm(q.amount)}</div>
          <div class="p-meta">${pendingArmed_(q.id) ? "⚠️ Tap again to remove" : (esc(q.date) + " · " + esc(q.category) + (q.pendingReceipt ? " · 📎 receipt" : "") + (q.error ? " · ⚠️ " + esc(q.error) : ""))}</div>
        </div>
        <button type="button" class="link-btn danger" aria-label="Remove">✕</button>
      </div>`).join("");
    if (typeof renderReviewBanner_ === "function") renderReviewBanner_();
  }

  // Removes a queued entry (from either the pending card or the Entries list): drops it from the
  // queue, trashes any already-uploaded receipt, and clears its stashed offline photo.
  function removePending_(id) {
    const dropped = queue.find(q => q.id === id);
    if (!dropped) return false;
    queue = queue.filter(q => q.id !== id);
    if (dropped.receiptFileId && receiptMode()) driveTrashReceipt_(dropped.receiptFileId);
    if (dropped.pendingReceipt) { try { receiptBlobDelete_(dropped.id); } catch (e) { /* best effort */ } }
    persistQueue();
    if (typeof tutorialOnEntryDeleted_ === "function") tutorialOnEntryDeleted_(id);
    // If this queued entry came from the Planner, un-log its item so it can be logged again.
    if (typeof plannerOnEntryDeleted_ === "function") plannerOnEntryDeleted_(id);
    return true;
  }
  // Two-tap confirmation for removing a queued entry (matching the Edit modal's delete): the first
  // tap arms the row, the second tap deletes; a 2.6s timer disarms if left alone.
  let pendingArmId = null, pendingArmTimer = 0;
  function pendingArmed_(id) { return pendingArmId === id; }
  function tapPendingRemove_(id) {
    if (pendingArmed_(id)) {
      pendingArmId = null;
      if (pendingArmTimer) clearTimeout(pendingArmTimer);
      removePending_(id);
      return true;
    }
    pendingArmId = id;
    if (pendingArmTimer) clearTimeout(pendingArmTimer);
    pendingArmTimer = setTimeout(() => {
      pendingArmId = null;
      renderPending();
      if (typeof renderEntries === "function") renderEntries();
    }, 2600);
    renderPending();
    return false;
  }

  async function flushQueue(manual) {
    if (flushing) return;
    if (!queue.some(q => !q.error)) {
      if (manual) toast("✅ Nothing waiting");
      return;
    }
    flushing = true;
    renderPill();
    let totalXp = 0, savedAny = false, lastGame = null, leveled = false, badges = [], lastState = null;
    const bonus = { chest: 0, early: 0, onTime: 0, receipts: 0 };
    const savedKinds = [];
    let scans = 0;
    try {
      while (true) {
        const batch = queue.filter(q => !q.error).slice(0, 50);
        if (!batch.length) break;
        // Upload any receipt photos that were queued offline before sending the entries. Persist
        // each Drive id immediately so a later network failure can't orphan an uploaded photo.
        for (const q of batch) {
          if (!q.pendingReceipt || q.receiptFileId) continue;
          const blob = await receiptBlobGet_(q.id);
          if (!blob) { delete q.pendingReceipt; save(K.queue, queue); continue; }
          q.receiptFileId = await driveUploadReceipt_(blob, receiptFileName(q.date, q.amount, q.expenseItem, q.id, blob), q.id);
          delete q.pendingReceipt;
          save(K.queue, queue);
          await receiptBlobDelete_(q.id);
        }
        const res = await api("appendExpenses", {
          rows: batch.map(q => ({
            id: q.id, loggedAt: q.loggedAt, date: q.date, category: q.category, expenseItem: q.expenseItem,
            description: descOf(q), method: q.method, amount: q.amount,
            receiptFileId: q.receiptFileId || ""
          }))
        });
        const accepted = new Set(res.accepted || []);
        scans += batch.filter(q => accepted.has(q.id) && q.scanned && q.receiptFileId).length;
        batch.filter(q => accepted.has(q.id)).forEach(q => {
          if (q.listRef && typeof plannerOnSynced_ === "function") plannerOnSynced_(q.listRef, q.id);
          savedKinds.push(q.period === "monthly" ? "monthly" : entryKind_(q.category, ""));
          justSaved.push({ t: Date.now(), r: {
            row: null, pending: false, id: q.id, date: q.date, category: q.category, expenseItem: q.expenseItem,
            description: descOf(q), method: q.method, amount: Number(q.amount), loggedAt: loggedAtWall_(q.loggedAt),
            receipt: q.receiptFileId || "" } });
        });
        queue = queue.filter(q => !accepted.has(q.id));
        (res.rejected || []).forEach(rj => {
          const q = queue.find(x => x.id === rj.id);
          if (q) q.error = rj.reason || "Rejected";
        });
        save(K.queue, queue);
        renderPending();
        if (res.count > 0) savedAny = true;
        if (res.game) {
          totalXp += res.game.xpGained;
          lastGame = res.game;
          if (res.state) lastState = res.state;
          leveled = leveled || res.game.leveledUp;
          badges = badges.concat(res.game.newBadges || []);
          Object.keys(bonus).forEach(k => { bonus[k] += (res.game.bonus && res.game.bonus[k]) || 0; });
        }
        if (!(res.accepted || []).length && !(res.rejected || []).length) break;
      }
      if (savedAny && lastGame) {
        showReward(Object.assign({}, lastGame, {
          xpGained: totalXp, leveledUp: leveled, newBadges: badges, bonus: bonus, scans: scans,
          verbPast: entryVerb_(savedKinds).past
        }));
      } else if (manual) {
        toast("✅ All synced");
      }
      if (savedAny) {
        invalidateDashboard();
        if (lastState) { // the server already sent the fresh game state: no second request
          game = lastState;
          save(K.game, game);
          renderGame();
          markFresh();
        } else {
          refreshGame(); // older server without `state`
        }
        loadDashboard(); // also when you're on another tab, so the Dashboard is already current when you open it
      }
    } catch (e) {
      if (handleAuth(e)) { /* setup screen is showing */ }
      else if (e.code === "network") { if (manual) toast("📴 Still offline. Your entries are safe and will sync later.", { ms: 5000 }); }
      else toast("⚠️ Sync failed: " + esc(friendlyError(e)), { ms: 7000 });
    } finally {
      flushing = false;
      renderPill();
      renderPending();
      if (typeof plannerSync_ === "function" && plannerDirty()) plannerSync_(false);
    }
  }

  // ======================= refresh =======================
  async function refreshGame() {
    try {
      game = await api("getGameState");
      save(K.game, game);
      renderGame();
    } catch (e) { handleAuth(e); }
  }

  function markFresh() {
    lastRefresh = Date.now();
    save(K.boot, lastRefresh);
  }

  async function refreshAll(force) {
    if (!cfg) return;
    if (!force && opts && game && Date.now() - lastRefresh < FRESH_MS) {
      await flushQueue(false); // data is fresh, but anything waiting on the phone should still go out
      return;
    }
    markFresh();
    await flushQueue(false);
    try {
      applyBootstrap(await api("bootstrap"));
    } catch (e) {
      if (!handleAuth(e) && e.code !== "network") toast("⚠️ " + esc(friendlyError(e)), { ms: 6000 });
    }
    loadDashboard();
    if (typeof plannerSync_ === "function") plannerSync_(true);
    if (tab === "search" && $("searchInput").value.trim().length >= 2) runSearch();
  }

