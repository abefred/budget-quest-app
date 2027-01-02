"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// app.js — event wiring, service worker registration and boot.
  // Start at the top on every load/refresh: browser scroll restoration would otherwise leave the
  // page parked part-way down, tucking the Log card (and greeting) under the sticky top bar.
  try { if ("scrollRestoration" in history) history.scrollRestoration = "manual"; } catch (e) {}
  // ======================= wiring =======================
  function disconnect() {
    const b = $("disconnectBtn");
    if (!b.dataset.armed) {
      b.dataset.armed = "1";
      b.classList.add("armed");
      b.textContent = queue.length ? `${queue.length} not synced yet · tap again` : "Tap again to sign out";
      setTimeout(() => { delete b.dataset.armed; b.classList.remove("armed"); b.textContent = "Sign out"; }, 4000);
      return;
    }
    clearAccountCache_();
    hideReauth();
    delete b.dataset.armed;
    b.classList.remove("armed");
    b.textContent = "Sign out";
    $("setupUrl").value = "";
    $("rowsContainer").innerHTML = "";
    showSetup(queue.length ? "Disconnected. Entries still waiting to sync are kept and will sync when you reconnect." : "");
  }

  function wire() {
    initReorder_();
    if (typeof initEntrySwipe_ === "function") initEntrySwipe_();
    if (typeof initDerby_ === "function") initDerby_();
    if (typeof initPlanner_ === "function") initPlanner_();
    $("setupBtn").addEventListener("click", connect);
    $("setupKey").addEventListener("keydown", e => { if (e.key === "Enter") connect(); });
    $("googleSignInBtn").addEventListener("click", connectGoogle);
    $("authOverlayCancel").addEventListener("click", cancelGoogleAuth);
    $("appsChoiceBtn").addEventListener("click", () => {
      $("appsForm").hidden = false;
      $("appsAlt").hidden = true;
      $("setupUrl").focus();
    });
    $("setupBackBtn").addEventListener("click", () => {
      if (!cfg) { showSetup(""); return; }
      startApp();
    });
    $("reauthBtn").addEventListener("click", reauthGoogle);
    // Any first tap/key when the Google token is missing or expired tries a quiet refresh inside the gesture.
    const trySilentReconnect = e => {
      if (e && e.target && e.target.closest && e.target.closest("#reauthBtn")) return;
      try { if (currentMode() === "google" && !gAuth.valid()) reconnectFromGesture(); } catch (err) { /* ignore */ }
    };
    document.addEventListener("pointerdown", trySilentReconnect, { capture: true, passive: true });
    document.addEventListener("click", trySilentReconnect, { capture: true, passive: true });
    document.addEventListener("keydown", trySilentReconnect, { capture: true, passive: true });
    window.addEventListener("resize", syncTopBanner_);
    window.addEventListener("scroll", () => { if (typeof syncHeaderScroll_ === "function") syncHeaderScroll_(); }, { passive: true });
    $("testConnBtn").addEventListener("click", testConnection);
    $("signOutBtn").addEventListener("click", signOutGoogle);
    $("switchModeBtn").addEventListener("click", switchMode);
    $("migrateBtn").addEventListener("click", migrateFromApps);
    const tourStartBtn = $("tourStartBtn");
    if (tourStartBtn) tourStartBtn.addEventListener("click", () => { tourStart_(); });
    const tourStartupBtn = $("tourStartupBtn");
    if (tourStartupBtn) tourStartupBtn.addEventListener("click", () => {
      const st = tourReadState_();
      st.startup = !st.startup;
      tourWriteState_(st);
      renderTourSettings_();
    });

    document.querySelectorAll(".tabbar button").forEach(b => b.addEventListener("click", () => {
      tabSelect_(b.dataset.tab);
    }));
    document.querySelectorAll("[data-privacy-toggle]").forEach(b => b.addEventListener("click", togglePrivacy));
    applyPrivacy();
    $("topSearchBtn").addEventListener("click", () => { if (tab === "search") navBack_(prevTab || "dashboard"); else navTab_("search"); });
    $("searchBackBtn").addEventListener("click", () => { if (typeof bulkExitSelect_ === "function") bulkExitSelect_(); navBack_(prevTab || "dashboard"); });
    $("settingsBtn").addEventListener("click", () => { if (tab === "settings") navBack_(prevTab || "dashboard"); else navTab_("settings"); });
    $("settingsBackBtn").addEventListener("click", () => navBack_(prevTab || "dashboard"));
    $("refreshBtn").addEventListener("click", () => { toast("Refreshing…", { ms: 1200 }); refreshAll(true); });
    $("toast").addEventListener("click", () => $("toast").classList.remove("show"));
    document.addEventListener("click", e => {
      const hx = e.target.closest && e.target.closest(".hint-x");
      if (hx) { e.preventDefault(); dismissHint_(hx.dataset.hint, Number(hx.dataset.days) || 60); }
      if (!(e.target && e.target.closest && e.target.closest(".log-tools-wrap")) && typeof closeLogToolsMenus_ === "function") closeLogToolsMenus_();
    });

    $("addRowBtn").addEventListener("click", addPage);
    $("saveBtn").addEventListener("click", () => submitRows());
    if (typeof initQuickBatch_ === "function") initQuickBatch_();
    if (typeof initRecurringLog_ === "function") initRecurringLog_();
    if (typeof initRepeatsUi_ === "function") initRepeatsUi_();
    if (typeof initBulkEdit_ === "function") initBulkEdit_();
    if (typeof tutorialWire_ === "function") tutorialWire_();

    $("batchBar").addEventListener("click", e => {
      const b = e.target.closest("[data-bb]");
      if (b) showPage(Number(b.dataset.bb));
    });
    // keep red markers/banner in step with edits (setTimeout: let the click/input handlers finish first)
    $("rowsContainer").addEventListener("click", () => setTimeout(syncValidation, 0));
    $("rowsContainer").addEventListener("input", () => setTimeout(syncValidation, 0));
    // money inputs (text + decimal keypad): see cleanMoney. Tidy "12.5" -> "12.50" when you leave the field.
    document.addEventListener("input", e => {
      const el = e.target;
      if (el.classList && el.classList.contains("f-amt")) { onAmtInput(el, e.inputType); return; }
      if (!el.classList || !el.classList.contains("money")) return;
      const before = el.value, caret = el.selectionStart;
      const out = cleanMoney(before, e.inputType === "insertFromPaste");
      if (out === before) return;
      el.value = out;
      const pos = Math.max(0, Math.min(out.length, (caret == null ? out.length : caret) - (before.length - out.length)));
      try { el.setSelectionRange(pos, pos); } catch (err) { /* not supported: caret stays at the end */ }
    }, true); // capture: runs before the handlers below read the value
    $("rowsContainer").addEventListener("focusout", e => {
      if (!e.target.classList.contains("f-amt")) return;
      const v = parseFloat(e.target.value);
      if (v > 0) e.target.value = v.toFixed(2);
      e.target._amt = e.target.value ? { mode: "lit", s: e.target.value } : { mode: "cents", s: "" };
      e.target.dataset.prev = e.target.value;
      updateSaveLabel();
    });
    // keep the caret at the end of the amount so digits always shift in from the right
    const amtCaretEnd = e => {
      const el = e.target;
      if (!el.classList || !el.classList.contains("f-amt")) return;
      setTimeout(() => { try { el.setSelectionRange(el.value.length, el.value.length); } catch (err) { /* ignore */ } }, 0);
    };
    $("rowsContainer").addEventListener("focusin", amtCaretEnd);
    $("rowsContainer").addEventListener("click", amtCaretEnd);
    $("rowsContainer").addEventListener("input", e => {
      const card = e.target.closest(".row-card");
      if (card) {
        if (e.target.classList.contains("f-amt")) card.querySelector(".amt-box").classList.remove("field-missing");
        if (e.target.classList.contains("f-date")) card.querySelector(".date-chip").classList.remove("field-missing");
        if (e.target.classList.contains("f-desc")) {
          card.classList.remove("invalid");
          if (typeof renderDescSuggest_ === "function") renderDescSuggest_(card);
        }
      }
      updateSaveLabel();
    });

    $("rowsContainer").addEventListener("click", e => {
      const card = e.target.closest(".row-card");
      if (!card) return;

      const toolsBtn = e.target.closest("[data-tools-toggle]");
      if (toolsBtn) {
        const wrap = toolsBtn.closest(".log-tools-wrap"), menu = wrap ? wrap.querySelector(".log-tools-menu") : null;
        const willOpen = !!(menu && menu.hidden);
        if (typeof closeLogToolsMenus_ === "function") closeLogToolsMenus_(wrap);
        if (menu) menu.hidden = !willOpen;
        toolsBtn.setAttribute("aria-expanded", willOpen ? "true" : "false");
        return;
      }
      if (e.target.closest("[data-open-batch]")) {
        if (typeof closeLogToolsMenus_ === "function") closeLogToolsMenus_();
        if (typeof openQuickBatch === "function") openQuickBatch();
        return;
      }
      if (e.target.closest("[data-open-repeats]")) {
        if (typeof closeLogToolsMenus_ === "function") closeLogToolsMenus_();
        if (typeof openRepeatsSheet_ === "function") openRepeatsSheet_();
        return;
      }
      const repToggle = e.target.closest(".repeat-toggle");
      if (repToggle) {
        const on = repToggle.getAttribute("aria-pressed") !== "true";
        if (typeof setRepeatToggle_ === "function") setRepeatToggle_(card, on);
        if (typeof fxClass_ === "function") fxClass_(repToggle, "fx-pop", 220);
        return;
      }

      if (e.target.closest("[data-pay-open]")) {
        if (typeof openMethodSheet === "function") openMethodSheet(card);
        return;
      }

      if (e.target.closest("[data-mchk-toggle]")) {
        card._showLogged = !card._showLogged;
        if (typeof renderMonthlyPicker_ === "function") renderMonthlyPicker_(card);
        return;
      }

      const periodBtn = e.target.closest(".period-seg button");
      if (periodBtn) {
        if (typeof setPeriod_ === "function") setPeriod_(card, periodBtn.dataset.period, true);
        const on = card.querySelector(".period-seg button.on") || periodBtn;
        fxClass_(on, "fx-pop", 240);
        return;
      }

      const kindBtn = e.target.closest(".kind-seg:not(.period-seg) button");
      if (kindBtn) { setKind(card, kindBtn.dataset.kind); fxClass_(kindBtn, "fx-pop", 240); return; }

      // Monthly mode: checklist picker, add monthly item, due-day display/edit, quick-fill amount.
      const mchkRem = e.target.closest("[data-mchk-remove]");
      if (mchkRem) {
        e.preventDefault();
        if (typeof tutorialRemoveSeededBill_ === "function") tutorialRemoveSeededBill_(mchkRem.dataset.mchkRemove);
        return;
      }
      const mrow = e.target.closest(".mchk-item[data-mitem]");
      if (mrow) {
        if (mrow.dataset.mchkStatus === "unset" && typeof tutorialOpenTrackBill_ === "function") {
          tutorialOpenTrackBill_(mrow.dataset.mitem, mrow.dataset.mcat);
          return;
        }
        if (typeof pickMonthlyItem_ === "function") pickMonthlyItem_(card, mrow.dataset.mitem, mrow.dataset.mcat);
        const onRow = card.querySelector(".mchk-item.on") || mrow;
        fxClass_(onRow, "fx-pop", 240);
        return;
      }
      if (e.target.closest("[data-addmonthly]")) {
        if (typeof tutorialOpenTrackBill_ === "function") tutorialOpenTrackBill_("", "");
        else openQuickItemModal(card);
        return;
      }
      const dueBtn = e.target.closest("[data-dueedit]");
      if (dueBtn) {
        card._dueEditing = !card._dueEditing;
        if (typeof refreshMonthlyUI_ === "function") refreshMonthlyUI_(card);
        if (card._dueEditing) {
          const sel = card.querySelector(".f-dueDay");
          if (sel) { try { sel.focus({ preventScroll: true }); } catch (err) { /* ignore */ } }
        }
        return;
      }
      const amtChip = e.target.closest("[data-useamt]");
      if (amtChip) {
        if (typeof useMonthlyAmount_ === "function") useMonthlyAmount_(card, amtChip.dataset.useamt);
        fxClass_(amtChip, "fx-pop", 220);
        return;
      }

      if (e.target.closest("[data-calc-open]")) { openCalc(card); return; }

      const tile = e.target.closest(".cat-tile");
      if (tile) {
        if (tile.dataset.more) openMoreSheet(card);
        else if (tile.dataset.cat) {
          card._catTouched = true; card._itemTouched = true;
          const curCat = card.querySelector(".f-cat").value;
          if (curCat === tile.dataset.cat) {
            // tapping the selected category again clears it (and its item)
            chooseCategory(card, "", false);
            card.querySelector(".cat-tile.on") && fxClass_(card.querySelector(".cat-tile.on"), "fx-pop", 250);
          } else {
            chooseCategory(card, tile.dataset.cat, false);
            card.querySelector(".cat-tile.on") && fxClass_(card.querySelector(".cat-tile.on"), "fx-pop", 250);
          }
        }
        return;
      }

      if (e.target.closest("[data-additem]")) { openQuickItemModal(card); return; }

      const ichip = e.target.closest(".chip[data-item]");
      if (ichip) {
        const wasOn = ichip.classList.contains("on");
        card.dataset.picked = "1";
        card._catTouched = true;
        card._itemTouched = true;
        card.querySelector(".f-item").value = wasOn ? "" : ichip.dataset.item;
        card.querySelectorAll(".items-chips .chip[data-item]").forEach(x => {
          const on = !wasOn && x === ichip;
          x.classList.toggle("on", on);
          x.setAttribute("aria-pressed", on);
        });
        card.querySelector(".items-chips").classList.remove("field-missing");
        card.classList.remove("invalid");
        if (!wasOn) prefillFromLast(card);
        if (typeof syncMonthlyForCard_ === "function") syncMonthlyForCard_(card, true);
        updateSaveLabel();
        if (!wasOn) fxClass_(ichip, "fx-pop", 240);
        return;
      }

      const mchip = e.target.closest(".chip[data-m]");
      if (mchip) {
        card._methodTouched = true;
        const curM = card.querySelector(".f-method").value;
        setMethod(card, curM === mchip.dataset.m ? "" : mchip.dataset.m);
        card.querySelector(".f-chips").classList.remove("field-missing");
        card.classList.remove("invalid");
        const onM = card.querySelector(".f-chips .chip.on");
        if (onM) fxClass_(onM, "fx-pop", 240);
        updateSaveLabel();
        return;
      }

      if (e.target.closest(".note-toggle")) {
        setCardDescVisible_(card, true);
        const d = card.querySelector(".f-desc");
        d.focus({ preventScroll: true });
        return;
      }

      const dchip = e.target.closest(".desc-chip");
      if (dchip) {
        const d = card.querySelector(".f-desc");
        if (d) {
          d.value = dchip.dataset.descPick || dchip.textContent || "";
          d.dispatchEvent(new Event("input", { bubbles: true }));
          syncDescClear_(card);
          if (typeof renderDescSuggest_ === "function") renderDescSuggest_(card);
        }
        card.classList.remove("invalid");
        return;
      }

      if (e.target.closest(".pg-prev")) { showPage(pageIdx - 1); return; }
      if (e.target.closest(".pg-next")) { showPage(pageIdx + 1); return; }

      if (e.target.closest(".del-btn")) {
        const ps = pageCards();
        if (ps.length <= 1) { if (typeof resetForm === "function") resetForm(true); return; } // single card → Clear every field
        const idx = ps.indexOf(card);
        card.remove();
        showPage(Math.min(idx, pageCards().length - 1));
        return;
      }
    });

    $("receiptBtn").addEventListener("click", onReceiptBtn);
    $("receiptStopBtn").addEventListener("click", () => { const c = pageCards()[pageIdx]; if (c) stopCardReceiptScan(c); });
    $("receiptSheetClose").addEventListener("click", closeReceiptSheet);
    $("receiptSheet").addEventListener("click", e => { if (e.target.id === "receiptSheet") closeReceiptSheet(); });
    $("receiptViewBtn").addEventListener("click", receiptView);
    $("receiptReplaceBtn").addEventListener("click", receiptReplace);
    $("receiptRemoveBtn").addEventListener("click", receiptRemove);

    $("calcKeys").addEventListener("click", e => { const b = e.target.closest("[data-calc]"); if (b) calcPress(b.dataset.calc); });
    $("calcCancelBtn").addEventListener("click", closeCalc);
    $("calcUseBtn").addEventListener("click", calcUse);
    $("calcModal").addEventListener("click", e => { if (e.target.id === "calcModal") closeCalc(); });
    $("calcModal").addEventListener("keydown", e => {
      if (e.key === "Escape") closeCalc();
      else if (e.key === "Enter" && !e.target.closest("button")) { e.preventDefault(); calcUse(); }
    });

    $("catSheetClose").addEventListener("click", closeCatSheet);
    $("catSheet").addEventListener("click", e => { if (e.target.id === "catSheet") closeCatSheet(); });
    $("catSheetReset").addEventListener("click", () => {
      if (!hasCatOrder_()) return;
      orderData.cats = [];
      save(K.order, orderData);
      pageCards().forEach(c => { renderTiles(c); renderItems(c); });
      if (sheetCard) openMoreSheet(sheetCard);
      toast("↺ Category order reset", { ms: 2000 });
    });
    $("methodSheetClose").addEventListener("click", closeMethodSheet);
    $("methodSheet").addEventListener("click", e => { if (e.target.id === "methodSheet") closeMethodSheet(); });
    $("methodSheetList").addEventListener("click", e => {
      const b = e.target.closest("[data-pay-method]");
      if (!b || !methodSheetCard) return;
      const card = methodSheetCard;
      card._methodTouched = true;
      setMethod(card, b.dataset.payMethod);
      card.querySelector(".f-chips").classList.remove("field-missing");
      card.classList.remove("invalid");
      closeMethodSheet();
      updateSaveLabel();
    });
    $("renameClose").addEventListener("click", closeRenameModal);
    $("renameCancel").addEventListener("click", closeRenameModal);
    $("renameSave").addEventListener("click", renameSave);
    $("renameInput").addEventListener("input", renameResetWarn);
    $("renameModal").addEventListener("click", e => { if (e.target.id === "renameModal") closeRenameModal(); });
    $("renameModal").addEventListener("keydown", e => {
      if (e.key === "Escape") closeRenameModal();
      else if (e.key === "Enter" && e.target.id === "renameInput") { e.preventDefault(); renameSave(); }
    });
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", syncRenameViewport_);
      window.visualViewport.addEventListener("scroll", syncRenameViewport_);
    }
    if (window.matchMedia) {
      try {
        const darkMq = window.matchMedia("(prefers-color-scheme: dark)");
        if (darkMq.addEventListener) darkMq.addEventListener("change", e => { try { setScheme_(!!e.matches); } catch (err) { syncThemeColor_(); } });
      } catch (e) { /* ignore */ }
    }
    $("catSheetList").addEventListener("click", e => {
      const b = e.target.closest(".sheet-cat");
      if (!b || !sheetCard) return;
      const card = sheetCard;
      card._catTouched = true;
      card._itemTouched = true;
      closeCatSheet();
      chooseCategory(card, b.dataset.cat, true);
      fxClass_(card.querySelector(".cat-tile.on"), "fx-pop", 250);
      fxClass_(card.querySelector(".cat-tile.more.on"), "fx-pop", 250);
    });

    $("pendingList").addEventListener("click", e => {
      const item = e.target.closest(".pending-item");
      if (!item) return;
      const id = item.dataset && item.dataset.del;
      if (!id) return;
      const done = tapPendingRemove_(id);
      if (done && tab === "dashboard") renderDashboard();
    });
    $("syncBtn").addEventListener("click", () => flushQueue(true));

    ["startDate", "endDate", "e-date"].forEach(id => bindDateChip($(id)));
    // Custom range applies itself as soon as both dates are valid (no Apply button to forget).
    ["startDate", "endDate"].forEach(id => $(id).addEventListener("change", () => {
      const x = $("startDate").value, y = $("endDate").value;
      if (x && y && x <= y && (x !== view.cs || y !== view.ce)) applyCustom();
    }));
    $("periodSeg").addEventListener("click", e => { const b = e.target.closest("[data-mode]"); if (b) { setMode(b.dataset.mode); fxClass_(b, "fx-pop", 240); } });
    $("dashPrev").addEventListener("click", () => shiftPeriod(-1));
    $("dashNext").addEventListener("click", () => shiftPeriod(1));
    $("applyBtn").addEventListener("click", applyCustom);
    $("basisRow").addEventListener("click", e => { const b = e.target.closest("[data-basis]"); if (b) { view.basis = b.dataset.basis; saveView(); renderDashboard(); } });
    $("categoryBreakdown").addEventListener("click", e => {
      const row = e.target.closest(".cat-row");
      if (!row) return;
      dashCatClick_(row);
    });
    $("entryCatChips").addEventListener("click", e => {
      const b = e.target.closest("[data-entry-cat]");
      if (!b) return;
      activeCat = b.dataset.entryCat || "";
      renderCategories();
      renderEntries();
    });
    $("reviewBanner").addEventListener("click", e => {
      if (e.target.closest("[data-review-dismiss]")) {
        reviewDismissed = true;
        renderReviewBanner_();
        return;
      }
      if (!e.target.closest("[data-review-queue]")) return;
      showTab("log");
      setTimeout(() => {
        const card = document.getElementById("pendingCard");
        if (card && !card.hidden) card.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 120);
    });
    $("entryReceiptFilter").addEventListener("click", () => {
      entryReceiptOnly = !entryReceiptOnly;
      renderEntries();
    });
    $("entryInfo").addEventListener("click", e => {
      if (e.target.dataset && e.target.dataset.clear) { e.preventDefault(); clearEntryFilters(); }
    });
    $("entryScopeSeg").addEventListener("click", e => {
      const b = e.target.closest("[data-entry-scope]");
      if (!b || b.disabled) return;
      entryScope = b.dataset.entryScope;
      renderEntries();
    });

    const openFromList = e => {
      // Swipe-left tray on entry rows (Entries list + Search results): swallow synthetic clicks,
      // handle Edit / danger Delete, and let a tap dismiss an open tray first.
      if (typeof entrySwipeSuppressed_ === "function" && entrySwipeSuppressed_()) return;
      const swEdit = e.target.closest("[data-swipe-edit]");
      if (swEdit) {
        e.preventDefault(); e.stopPropagation();
        closeEntrySwipe_();
        openEdit(Number(swEdit.dataset.swipeEdit));
        return;
      }
      const swDel = e.target.closest("[data-swipe-del]");
      if (swDel) {
        e.preventDefault(); e.stopPropagation();
        const row = Number(swDel.dataset.swipeDel);
        closeEntrySwipe_();
        deleteEntryRow_(row);
        return;
      }
      if (typeof entrySwipeOpen_ === "function" && entrySwipeOpen_()) {
        if (e.target.closest && e.target.closest(".tx-swipe")) { e.preventDefault(); closeEntrySwipe_(); return; }
      }
      const rc = e.target.closest("[data-recent]");
      if (rc) { $("searchInput").value = rc.dataset.recent; if (typeof runSearch === "function") runSearch(); return; }
      if (typeof bulkIsSelecting_ === "function" && bulkIsSelecting_()) {
        const b = e.target.closest("[data-edit]");
        if (b) { e.preventDefault(); if (typeof bulkToggleRow_ === "function") bulkToggleRow_(Number(b.dataset.edit)); return; }
      }
      const rp = e.target.closest("[data-rep-add]");
      if (rp) { e.preventDefault(); e.stopPropagation(); if (typeof addRepeatFromRowBtn_ === "function") addRepeatFromRowBtn_(rp); return; }
      const rb = e.target.closest("[data-receipt]");
      if (rb) { e.preventDefault(); e.stopPropagation(); openReceiptViewer(rb.dataset.receipt); return; }
      const dl = e.target.closest("[data-del]");
      if (dl) {
        e.preventDefault();
        const done = tapPendingRemove_(dl.dataset.del);
        if (done && typeof rebuildRows === "function") rebuildRows();
        if (typeof renderEntries === "function") renderEntries();
        return;
      }
      const b = e.target.closest("[data-edit]");
      if (b) openEdit(Number(b.dataset.edit));
    };
    $("txList").addEventListener("click", e => {
      const rb = e.target.closest("[data-receipt]");
      if (rb) { e.preventDefault(); e.stopPropagation(); openReceiptViewer(rb.dataset.receipt); return; }
      const dayBtn = e.target.closest("[data-day-toggle]");
      if (dayBtn) {
        const d = dayBtn.dataset.dayToggle;
        dayState[d] = dayBtn.getAttribute("aria-expanded") !== "true";
        renderEntries();
        return;
      }
      if (e.target.closest("[data-show-period]")) { entryScope = "period"; renderEntries(); return; }
      openFromList(e);
    });
    $("searchResults").addEventListener("click", openFromList);
    const openOnKey = e => {
      if (e.key !== "Enter" && e.key !== " ") return;
      if (typeof bulkIsSelecting_ === "function" && bulkIsSelecting_()) {
        const b = e.target.closest("[data-edit]");
        if (b) { e.preventDefault(); if (typeof bulkToggleRow_ === "function") bulkToggleRow_(Number(b.dataset.edit)); return; }
      }
      if (e.target.closest("[data-rep-add]")) return; // the repeat pill handles its own button activation
      const rb = e.target.closest("[data-receipt]");
      if (rb) { e.preventDefault(); openReceiptViewer(rb.dataset.receipt); return; }
      const dl = e.target.closest("[data-del]");
      if (dl) {
        e.preventDefault();
        const done = tapPendingRemove_(dl.dataset.del);
        if (done && typeof rebuildRows === "function") rebuildRows();
        if (typeof renderEntries === "function") renderEntries();
        return;
      }
      const b = e.target.closest("[data-edit]");
      if (b) { e.preventDefault(); openEdit(Number(b.dataset.edit)); }
    };
    $("txList").addEventListener("keydown", openOnKey);
    $("searchResults").addEventListener("keydown", openOnKey);
    $("view-dashboard").addEventListener("click", e => {
      const cl = e.target.closest("[data-collapse]");
      if (cl) { if (typeof toggleDashCard_ === "function") toggleDashCard_(cl.dataset.collapse); return; }
      if (e.target.closest("[data-retry]")) loadDashboard();
    });
    let kbTimer = 0;
    const kbSoon = ms => { clearTimeout(kbTimer); kbTimer = setTimeout(keepFieldVisible, ms); };
    document.addEventListener("focusin", () => kbSoon(320)); // after the keyboard has slid up
    if (window.visualViewport) window.visualViewport.addEventListener("resize", () => kbSoon(120));
    $("seasonRow").addEventListener("click", e => {
      const b = e.target.closest(".chip[data-season]");
      if (!b) return;
      save(K.season, b.dataset.season);
      applySeason();
      seasonBurst(); // preview the choice
    });
    $("seasonMsgX").addEventListener("click", () => {
      const s = activeSeason();
      if (s) save(K.seasonX, todayISO() + s.id);
      stopSeasonMsgAnim_(true);
      $("seasonMsgText").textContent = "";
      const sr = $("seasonMsgSr");
      if (sr) sr.textContent = "";
    });
    // Counts as activity for the idle-gated Log reminders.
    ["pointerdown", "keydown", "input", "scroll"].forEach(ev => document.addEventListener(ev, noteLogIdleActivity, { capture: true, passive: true }));
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        if (logNudgeTimer) { clearTimeout(logNudgeTimer); logNudgeTimer = 0; }
        return;
      }
      applySeason(); // app left open over midnight
      if (tab === "log" && logNudgePending && !logNudgeReady) {
        if (Date.now() - logNudgeSince >= LOG_NUDGE_IDLE_MS) { logNudgeReady = true; renderHints_(); }
        else armLogNudge_();
      }
    });
    applySeason();
    $("trendToggle").addEventListener("click", toggleTrend);
    $("trendBody").addEventListener("click", e => {
      const g = e.target.closest("g[data-i]");
      if (g) { trend.sel = +g.dataset.i; renderTrend(); }
    });
    $("cashBody").addEventListener("click", e => {
      if (!e.target.closest('[data-act="log-income"]')) return;
      showTab("log");
      const card = pageCards()[pageIdx];
      if (card) setKind(card, "income");
    });

    $("searchInput").addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 400); });
    $("searchInput").addEventListener("keydown", e => { if (e.key === "Enter") runSearch(); });

    $("e-cat").addEventListener("change", e => { if (typeof editCategoryChanged_ === "function") editCategoryChanged_(e.target.value); });
    $("saveEditBtn").addEventListener("click", saveEdit);
    $("delBtn").addEventListener("click", deleteEntry);
    $("cancelEditBtn").addEventListener("click", requestCloseEdit);
    $("editModal").addEventListener("input", refreshEditSave);
    $("editModal").addEventListener("change", refreshEditSave);
    $("editModal").addEventListener("click", e => {
      if (e.target.closest("#e-repeatBtn")) { if (typeof toggleEditRepeat_ === "function") toggleEditRepeat_(); return; }
      if (e.target.closest("#e-calcBtn")) { if (typeof openCalc === "function") openCalc($("editModal")); return; }
      const etile = e.target.closest("#e-catGrid [data-ecat]");
      if (etile) { pickEditCategory_(etile.dataset.ecat); return; }
      const eichip = e.target.closest("#e-itemsChips [data-eitem]");
      if (eichip) { pickEditItem_(eichip.dataset.eitem); fxClass_(eichip, "fx-pop", 240); return; }
      const emchip = e.target.closest("#e-methodChips [data-emethod]");
      if (emchip) { pickEditMethod_(emchip.dataset.emethod); fxClass_(emchip, "fx-pop", 240); return; }
      if (e.target.id === "editModal") requestCloseEdit();
    });
    $("editModal").addEventListener("focusout", e => {
      if (e.target.id !== "e-amt") return;
      const v = parseFloat(e.target.value);
      if (v > 0) e.target.value = v.toFixed(2);
      e.target._amt = e.target.value ? { mode: "lit", s: e.target.value } : { mode: "cents", s: "" };
      e.target.dataset.prev = e.target.value;
      refreshEditSave();
    });
    const edesc = $("e-desc"), edescClear = $("e-descClear");
    if (edesc && edescClear) {
      edesc.addEventListener("input", () => { edescClear.hidden = !edesc.value; });
      const keepFocus = e => e.preventDefault();
      edescClear.addEventListener("pointerdown", keepFocus);
      edescClear.addEventListener("mousedown", keepFocus);
      edescClear.addEventListener("click", e => {
        e.preventDefault();
        edesc.value = "";
        edesc.dispatchEvent(new Event("input", { bubbles: true }));
        edescClear.hidden = true;
        try { edesc.focus(); } catch (err) { /* ignore */ }
      });
    }

    // Receipt picker inside the Edit modal + full-screen viewer.
    const pickEditReceipt = which => {
      if (!editReceipt) return;
      if (offline()) { editReceipt.error = "Receipts need a connection."; renderEditReceipt(); return; }
      const inp = $("e-receiptInput"); // no capture attribute: the phone offers camera, photo library and PDF files in one sheet
      inp.value = "";
      inp.click();
    };
    $("e-receiptGalleryBtn").addEventListener("click", () => pickEditReceipt("gallery"));
    $("e-receiptGalleryBtn2").addEventListener("click", () => pickEditReceipt("gallery"));
    ["e-receiptInput"].forEach(id => $(id).addEventListener("change", e => {
      const file = e.target.files && e.target.files[0];
      e.target.value = "";
      if (file) setEditReceiptFile(file);
    }));
    $("e-receiptRemove").addEventListener("click", () => {
      if (!editReceipt) return;
      if (editReceipt.blob && editReceipt.url) URL.revokeObjectURL(editReceipt.url);
      if (editReceipt.previewUrl) URL.revokeObjectURL(editReceipt.previewUrl);
      editReceipt.blob = null; editReceipt.url = ""; editReceipt.previewUrl = ""; editReceipt.previewBlob = null; editReceipt.previewImg = "";
      editReceipt.removed = true; editReceipt.loading = false; editReceipt.preparing = false; editReceipt.error = "";
      editReceipt.seq++;
      renderEditReceipt();
    });
    $("e-receiptView").addEventListener("click", () => {
      if (!editReceipt) return;
      if (editReceipt.blob) openReceiptViewer(null, editReceipt.url, editReceipt.blob);
      else if (editReceipt.previewBlob) openReceiptViewer(null, editReceipt.previewUrl, editReceipt.previewBlob);
      else if (editReceipt.currentId) openReceiptViewer(editReceipt.currentId);
    });
    $("receiptViewerClose").addEventListener("click", closeReceiptViewer);
    $("receiptViewer").addEventListener("click", e => { if (e.target.id === "receiptViewer") closeReceiptViewer(); });
    const pickedOcrFile = (ctx, file, action) => {
      if (!file || !ctx || !ctx.card) return;
      if (action === "attach") setCardReceiptFile(ctx.card, file);
      else scanCardReceipt(ctx.card, file);
    };
    const pickOcrInput = (ctx, selector, action) => {
      const card = ctx && ctx.card;
      closeOcrPrompt();
      if (!card) return;
      const pickViaInput = () => {
        card._nextReceiptAction = action;
        const inp = card.querySelector(selector);
        if (inp) { inp.value = ""; inp.click(); }
      };
      // Prefer the File System Access picker for photo/PDF where supported: it opens the document
      // picker directly instead of Android's OEM chooser (which adds Camera/Camcorder shortcuts).
      const fsp = window.showOpenFilePicker;
      if ((selector === ".f-receipt-photo" || selector === ".f-receipt-pdf") && typeof fsp === "function") {
        const types = selector === ".f-receipt-pdf"
          ? [{ description: "PDF", accept: { "application/pdf": [".pdf"] } }]
          : [{ description: "Images", accept: { "image/jpeg": [".jpg", ".jpeg"], "image/png": [".png"], "image/webp": [".webp"], "image/gif": [".gif"], "image/heic": [".heic"], "image/heif": [".heif"] } }];
        try {
          fsp.call(window, { multiple: false, types: types, excludeAcceptAllOption: true })
            .then(handles => handles && handles[0] ? handles[0].getFile() : null)
            .then(file => pickedOcrFile(ctx, file, action))
            .catch(err => { if (!err || err.name !== "AbortError") pickViaInput(); });
          return;
        } catch (e) { /* fall through to the file input */ }
      }
      pickViaInput();
    };
    $("ocrPromptScan").addEventListener("click", () => pickOcrInput(ocrPromptCtx, ".f-receipt-scan", "scan")); // direct camera, no chooser
    $("ocrPromptPhoto").addEventListener("click", () => pickOcrInput(ocrPromptCtx, ".f-receipt-photo", "scan")); // photo-only picker
    $("ocrPromptPdf").addEventListener("click", () => pickOcrInput(ocrPromptCtx, ".f-receipt-pdf", "scan")); // PDF-only file picker
    $("ocrPromptAttach").addEventListener("click", () => pickOcrInput(ocrPromptCtx, ".f-receipt-pdf", "attach"));
    $("ocrPromptCancel").addEventListener("click", closeOcrPrompt);
    $("ocrPrompt").addEventListener("click", e => { if (e.target.id === "ocrPrompt") closeOcrPrompt(); });
    document.addEventListener("keydown", e => {
      if (e.key !== "Escape") return;
      if (!$("receiptViewer").hidden) closeReceiptViewer();
      else if (!$("ocrPrompt").hidden) closeOcrPrompt();
      else if (!$("receiptSheet").hidden) closeReceiptSheet();
      else if (!$("calcModal").hidden) closeCalc();
    });

    // Bills & items editor (opened from Progress and from Settings)
    $("billsList").addEventListener("click", e => {
      if (e.target.closest("[data-togglecleared]")) { toggleCleared(); return; }
      if (e.target.closest("[data-setbill]")) { openItemsEditor("game", false); return; }
      const logBill = e.target.closest("[data-logbill]");
      if (logBill && typeof logBillToLog_ === "function") logBillToLog_(logBill.dataset.logbill, logBill.dataset.logcat);
    });
    $("editBillsBtn").addEventListener("click", () => openItemsEditor("game", false));
    $("addBillsBtn").addEventListener("click", () => openItemsEditor("game", true));
    $("settingsItemsBtn").addEventListener("click", () => openItemsEditor("settings", false));
    $("itemsBackBtn").addEventListener("click", () => navBack_(itemsEd ? (itemsEd.back || "game") : "game"));
    $("itemsSaveBtn").addEventListener("click", itemsSave);
    $("itemsReloadBtn").addEventListener("click", itemsReload);
    $("itemsEditor").addEventListener("click", e => {
      if (!itemsEd) return;
      if (e.target.closest("#itemsRetryBtn")) { loadItemsEditor(); return; }
      const row = e.target.closest("[data-edititem]");
      if (row) { openItemModal(row.dataset.edititem, ""); return; }
      if (e.target.closest("#addBillBtn")) { openItemModal(null, "Fixed"); return; }
      if (e.target.closest("#addOtherBtn")) { openItemModal(null, "Periodic"); return; }
      const rm = e.target.closest("[data-rmmethod]");
      if (rm) { itemsRemoveMethod(Number(rm.dataset.rmmethod)); return; }
      if (e.target.closest("#methodAddBtn")) { itemsAddMethod(); return; }
    });
    $("itemsEditor").addEventListener("input", e => {
      if (!itemsEd || !itemsEd.cur) return;
      if (e.target.id === "ed-income") { itemsEd.cur.income = e.target.value; itemsChanged(false); }
      else if (e.target.id === "ed-start") { itemsEd.cur.startStr = e.target.value; itemsChanged(false); }
    });
    $("itemsEditor").addEventListener("keydown", e => {
      if (e.target.id === "methodNew" && e.key === "Enter") { e.preventDefault(); itemsAddMethod(); }
    });
    $("itemsEditor").addEventListener("toggle", e => {
      if (!itemsEd) return;
      if (e.target.id === "otherDetails") itemsEd.openOther = e.target.open;
      if (e.target.id === "moreDetails") itemsEd.openMore = e.target.open;
    }, true);

    $("i-type").addEventListener("change", itemTypeHint);
    $("i-removeBill").addEventListener("click", () => {
      $("i-type").value = "Periodic";
      itemTypeHint();
      $("i-typeHint").textContent = "Moved to Periodic — it will no longer appear in the Progress checklist. You can still change it above.";
    });
    $("itemOkBtn").addEventListener("click", itemModalOk);
    $("itemCancelBtn").addEventListener("click", closeItemModal);
    $("itemDelBtn").addEventListener("click", itemModalDelete);
    $("itemModal").addEventListener("click", e => { if (e.target.id === "itemModal") closeItemModal(); });
    $("itemModal").addEventListener("keydown", e => { if (e.key === "Escape") closeItemModal(); });
    $("itemModal").addEventListener("input", () => {
      if (itemDelArmed) {
        itemDelArmed = false;
        const d = $("itemDelBtn");
        d.classList.remove("armed");
        d.textContent = "Delete";
      }
    });

    // Quick-add item from the Log form.
    $("qi-type").addEventListener("change", quickItemTypeHint_);
    $("qi-catSel").addEventListener("change", () => {
      const chosen = $("qi-catSel").value || "";
      $("qi-name").placeholder = quickItemExamples_(chosen);
      if (quickItemCard && cardPeriod_(quickItemCard) === "monthly" && cardEntryKind_(quickItemCard) === "expense") {
        $("qi-type").value = "Fixed";
      } else {
        const isInc = quickItemCard && quickItemCard.dataset.kind === "income";
        $("qi-type").value = quickItemInferType_(chosen, isInc);
      }
      quickItemTypeHint_();
    });
    $("qiSave").addEventListener("click", quickItemSave);
    $("qiCancel").addEventListener("click", closeQuickItemModal);
    $("qiManage").addEventListener("click", () => { closeQuickItemModal(); openItemsEditor("log", false); });
    $("quickItemModal").addEventListener("click", e => { if (e.target.id === "quickItemModal") closeQuickItemModal(); });
    $("quickItemModal").addEventListener("keydown", e => {
      if (e.key === "Escape") closeQuickItemModal();
      else if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); quickItemSave(); }
    });

    const themeRow = $("themeRow");
    if (themeRow) themeRow.addEventListener("click", e => {
      const b = e.target.closest("[data-theme-choice]");
      if (b) setTheme_(b.dataset.themeChoice);
    });
    $("disconnectBtn").addEventListener("click", disconnect);
    $("installBtn").addEventListener("click", async () => {
      if (!installEvent) return;
      installEvent.prompt();
      try { await installEvent.userChoice; } catch (e) {}
      installEvent = null;
      renderConnection();
    });
    $("updateReloadBtn").addEventListener("click", applyUpdate_);
    $("updateBtn").addEventListener("click", async () => {
      if (!("serviceWorker" in navigator)) { toast("Updates are automatic in this browser."); return; }
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (!reg) { toast("Updates are automatic in this browser."); return; }
        await reg.update();
        if (reg.waiting || reg.installing) {
          toast("✨ A new version is ready — tap Refresh at the top of the screen.", { ms: 3500 });
        } else {
          toast("✅ You're on the latest version (v" + APP_VERSION + ")", { ms: 3000 });
        }
      } catch (e) { toast("Couldn't check for updates right now."); }
    });

    // Live horizontal swipe between the main tabs (Log ↔ Dashboard ↔ Progress). The current and
    // adjacent views follow the finger, then snap to the next tab or back. Ignores edge swipes reserved
    // by the OS/browser, overlays/modals, text inputs (except the Log amount field) and horizontal scrollers.
    let swipe = null;
    let swipeAnimating = false;
    const swipeBlocked = target => {
      if (!target || !target.closest) return true;
      // An open Planner list editor owns horizontal swipes (row swipe-to-reveal + drag reorder), and
      // entry rows (Entries list + Search results) own them for their own swipe-left tray — so the
      // tab swipe only runs on the remaining surfaces.
      if (target.closest("textarea, select, [contenteditable], .modal, .sheet-back, .batch-bar, .tr-svg, .seg, .opt-row, .chips, .date-controls, .log-dock, .tabbar, .pl-inline-editor, .tx-swipe")) return true;
      // Text inputs keep their normal caret/selection drag, but the Log amount field is a swipe surface too.
      if (target.closest("input") && !target.closest("input.f-amt")) return true;
      let el = target;
      while (el && el.nodeType === 1) {
        const cs = getComputedStyle(el);
        if ((cs.overflowX === "auto" || cs.overflowX === "scroll") && el.scrollWidth > el.clientWidth + 4) return true;
        el = el.parentElement;
      }
      return false;
    };
    // Tapping a bottom tab button slides the views the same way a committed swipe does.
    function tabSelect_(name) {
      if (isOverlayTab_(tab)) { navBack_(name); return; } // leaving Settings/Search/Items for a main tab
      const fi = MAIN_TABS.indexOf(tab), ti = MAIN_TABS.indexOf(name);
      if (fi === -1 || ti === -1 || fi === ti) { showTab(name); return; }
      if (swipeAnimating) return;
      if (reducedMotion()) { showTab(name); return; }
      const oldV = $("view-" + tab), newV = $("view-" + name), views = $("views"), dock = $("logDock");
      if (!oldV || !newV || !views) { showTab(name); return; }
      const dir = ti > fi ? 1 : -1;
      const width = views.clientWidth || window.innerWidth;
      const dur = 230;
      const oldIsLog = tab === "log", newIsLog = name === "log";
      const startX = dir * width;
      newV.hidden = false;
      newV.classList.add("swipe-drag");
      [oldV, newV, dock].forEach(el => { if (el) { el.style.transition = "none"; el.style.willChange = "transform"; } });
      oldV.style.transform = "translate3d(0,0,0)";
      newV.style.transform = `translate3d(${startX}px,0,0)`;
      if (dock) {
        if (newIsLog) { dock.hidden = false; dock.style.transform = `translate3d(${startX}px,0,0)`; }
        else if (oldIsLog) dock.style.transform = "translate3d(0,0,0)";
      }
      void views.offsetWidth; // commit the start positions so the transition runs from them
      swipeAnimating = true;
      const ease = `transform ${dur}ms cubic-bezier(0.22, 0.61, 0.36, 1)`;
      const set = (el, x) => {
        if (!el) return;
        el.style.transition = ease;
        el.style.transform = `translate3d(${x}px,0,0)`;
      };
      set(oldV, -dir * width);
      set(newV, 0);
      if (dock) {
        if (oldIsLog) set(dock, -dir * width);
        else if (newIsLog) set(dock, 0);
      }
      setTimeout(() => {
        const reset = el => { if (!el) return; el.style.transition = ""; el.style.transform = ""; el.style.willChange = ""; };
        reset(oldV); reset(newV); reset(dock);
        newV.classList.remove("swipe-drag");
        swipeAnimating = false;
        const ae = document.activeElement;
        if (ae && ae.blur) ae.blur();
        showTab(name);
      }, dur + 20);
    }
    const beginSwipeDrag = s => {
      const i = MAIN_TABS.indexOf(tab), ni = i + s.dir;
      if (i === -1 || ni < 0 || ni >= MAIN_TABS.length) return false;
      const oldV = $("view-" + tab), newV = $("view-" + MAIN_TABS[ni]), views = $("views"), dock = $("logDock");
      if (!oldV || !newV || !views) return false;
      s.oldV = oldV; s.newV = newV; s.dock = dock; s.views = views;
      s.oldIsLog = tab === "log"; s.newIsLog = MAIN_TABS[ni] === "log";
      s.nextTab = MAIN_TABS[ni];
      s.width = views.clientWidth || window.innerWidth;
      newV.hidden = false;
      newV.classList.add("swipe-drag");
      [oldV, newV, dock].forEach(el => { if (el) { el.style.transition = "none"; el.style.willChange = "transform"; } });
      if (s.newIsLog && dock) dock.hidden = false;
      return true;
    };
    const placeSwipe = (s, dx) => {
      // Only drag in the locked direction; reversing the finger parks the views at the edge and snaps back.
      const move = s.dir > 0 ? Math.min(0, dx) : Math.max(0, dx);
      const base = s.dir > 0 ? s.width : -s.width;
      const oldX = move, newX = base + move;
      s.oldV.style.transform = `translate3d(${oldX}px,0,0)`;
      s.newV.style.transform = `translate3d(${newX}px,0,0)`;
      if (s.dock) {
        if (s.oldIsLog) s.dock.style.transform = `translate3d(${oldX}px,0,0)`;
        else if (s.newIsLog) s.dock.style.transform = `translate3d(${newX}px,0,0)`;
      }
    };
    const finishSwipe = (s, dx, dt, cancelled) => {
      const dist = s.dir > 0 ? -dx : dx;
      const commit = !cancelled && (dist > Math.min(110, s.width * 0.28) || (dist / Math.max(dt, 1) > 0.45 && dist > 24));
      const blurActive = () => { const ae = document.activeElement; if (ae && ae.blur) ae.blur(); };
      if (s.reduced) {
        if (commit) { blurActive(); showTab(s.nextTab); }
        return;
      }
      const dur = reducedMotion() ? 0 : (commit || cancelled ? 200 : 180);
      const oldX = commit ? -s.dir * s.width : 0;
      const newX = commit ? 0 : s.dir * s.width;
      swipeAnimating = true;
      const set = (el, x) => {
        if (!el) return;
        el.style.transition = dur ? `transform ${dur}ms cubic-bezier(0.22, 0.61, 0.36, 1)` : "none";
        el.style.transform = `translate3d(${x}px,0,0)`;
      };
      set(s.oldV, oldX);
      set(s.newV, newX);
      if (s.dock) {
        if (s.oldIsLog) set(s.dock, oldX);
        else if (s.newIsLog) set(s.dock, newX);
      }
      setTimeout(() => {
        const reset = el => { if (!el) return; el.style.transition = ""; el.style.transform = ""; el.style.willChange = ""; };
        reset(s.oldV); reset(s.newV); reset(s.dock);
        s.newV.classList.remove("swipe-drag");
        if (commit) {
          blurActive();
          showTab(s.nextTab);
        } else {
          s.newV.hidden = true;
          if (s.dock) {
            if (s.newIsLog) s.dock.hidden = true;
            else s.dock.hidden = tab !== "log";
          }
        }
        swipeAnimating = false;
      }, dur ? dur + 20 : 0);
    };
    document.addEventListener("touchstart", e => {
      swipe = null;
      if (reorderState || swipeAnimating || $("app").hidden || e.touches.length !== 1 || MAIN_TABS.indexOf(tab) === -1) return;
      if (document.querySelector(".modal:not([hidden]), .sheet-back:not([hidden])")) return;
      const t = e.touches[0];
      if (t.clientX < 24 || t.clientX > window.innerWidth - 24) return;
      if (swipeBlocked(e.target)) return;
      swipe = { x: t.clientX, y: t.clientY, t: Date.now(), locked: false, reduced: reducedMotion(), dir: 0, nextTab: "", width: 0 };
    }, { passive: true });
    document.addEventListener("touchmove", e => {
      if (!swipe) return;
      const s = swipe;
      if (e.touches.length !== 1) {
        swipe = null;
        if (s.locked && !s.reduced) finishSwipe(s, 0, 1000, true);
        return;
      }
      const t = e.touches[0];
      const dx = t.clientX - s.x, dy = t.clientY - s.y;
      if (!s.locked) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (Math.abs(dy) >= Math.abs(dx) * 1.2) { swipe = null; return; } // vertical scroll wins
        if (Math.abs(dx) < Math.abs(dy) * 1.2) return; // wait for a clearer horizontal direction
        s.dir = dx < 0 ? 1 : -1;
        const i = MAIN_TABS.indexOf(tab);
        if (i === -1 || i + s.dir < 0 || i + s.dir >= MAIN_TABS.length) { swipe = null; return; }
        s.width = $("views") ? $("views").clientWidth : window.innerWidth;
        s.nextTab = MAIN_TABS[i + s.dir];
        if (s.reduced) { s.locked = true; return; }
        if (!beginSwipeDrag(s)) { swipe = null; return; }
        s.locked = true;
      }
      if (s.locked) {
        if (e.cancelable) e.preventDefault();
        if (!s.reduced) placeSwipe(s, dx);
      }
    }, { passive: false });
    document.addEventListener("touchend", e => {
      if (!swipe) return;
      const s = swipe;
      swipe = null;
      const t = e.changedTouches && e.changedTouches[0];
      if (!t) return;
      const dx = t.clientX - s.x, dy = t.clientY - s.y, dt = Date.now() - s.t;
      if (!s.locked) {
        // Very quick swipe that never crossed the touchmove lock: keep the old flick fallback.
        if (dt > 700 || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        const i = MAIN_TABS.indexOf(tab), dir = dx < 0 ? 1 : -1;
        if (i === -1 || i + dir < 0 || i + dir >= MAIN_TABS.length) return;
        if (reducedMotion()) { const ae = document.activeElement; if (ae && ae.blur) ae.blur(); showTab(MAIN_TABS[i + dir]); return; }
        s.dir = dir; s.width = $("views") ? $("views").clientWidth : window.innerWidth;
        s.reduced = false;
        if (!beginSwipeDrag(s)) return;
        s.locked = true;
        placeSwipe(s, dx);
      }
      finishSwipe(s, dx, dt, false);
    }, { passive: true });
    document.addEventListener("touchcancel", () => {
      const s = swipe;
      swipe = null;
      if (s && s.locked && !s.reduced) finishSwipe(s, 0, 1000, true);
    }, { passive: true });

    window.addEventListener("online", () => { netFail = false; renderPill(); syncReceiptControls_(); if (editing) renderEditReceipt(); refreshAll(true); });
    window.addEventListener("offline", () => { renderPill(); syncReceiptControls_(); if (editing) renderEditReceipt(); });
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refreshAll(false); });
    window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvent = e; renderConnection(); });
    window.addEventListener("appinstalled", () => { installEvent = null; renderConnection(); });
  }

  // ======================= service worker =======================
  // A new service worker installs but waits instead of taking over silently, so the user gets a
  // "new version is ready" bar and nothing they were typing is lost. Tapping Refresh tells the waiting
  // worker to take over; the controllerchange handler then reloads the page once.
  let swReg = null;
  let swWaiting = null;
  // Safe to swap in a waiting update while the app is in the background: nothing open or typed would be lost.
  function canAutoUpdate_() {
    if (document.querySelector(".modal:not([hidden]), .tour-root")) return false;
    try {
      return typeof pageCards === "function" && pageCards().every(c => readCard(c).blank);
    } catch (e) { return false; }
  }
  function showUpdateBar_(worker) {
    swWaiting = worker;
    const bar = $("updateBar");
    if (bar) bar.hidden = false;
    syncTopBanner_();
    // Already hidden (user switched away while the download finished): apply it now so they come back to the new version.
    if (document.visibilityState === "hidden" && swWaiting && canAutoUpdate_()) applyUpdate_();
  }
  function applyUpdate_() {
    if (!swWaiting) { location.reload(); return; }
    const btn = $("updateReloadBtn");
    if (btn) { btn.disabled = true; btn.textContent = "Refreshing…"; }
    // Fallback in case controllerchange never fires for this waiting worker.
    setTimeout(() => location.reload(), 3000);
    swWaiting.postMessage({ type: "SKIP_WAITING" });
  }
  function checkForUpdate_() {
    if (!swReg || document.visibilityState !== "visible") return;
    swReg.update().catch(() => {});
  }
  function registerSW() {
    if (!("serviceWorker" in navigator)) return;
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || reloaded) return; // first install: nothing to reload
      reloaded = true;
      location.reload();
    });
    navigator.serviceWorker.register("sw.js").then(reg => {
      swReg = reg;
      const watch = w => {
        if (!w) return;
        const check = () => {
          // "installed" while an older worker is still in control means the update is ready and waiting.
          if (w.state === "installed" && navigator.serviceWorker.controller) showUpdateBar_(w);
        };
        w.addEventListener("statechange", check);
        check();
      };
      if (reg.waiting) showUpdateBar_(reg.waiting);
      watch(reg.installing);
      reg.addEventListener("updatefound", () => watch(reg.installing));
      // Check for a new sw.js whenever the app is reopened or brought back to the foreground, plus a
      // slow timer, so an installed app left open for days still learns about updates. When the user
      // leaves the app with an update waiting and no entry in progress, apply it in the background so
      // they come back to the new version without having to tap Refresh.
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") checkForUpdate_();
        else if (swWaiting && canAutoUpdate_()) applyUpdate_();
      });
      window.addEventListener("online", checkForUpdate_);
      setInterval(checkForUpdate_, 30 * 60 * 1000);
    }).catch(() => {});
  }

  // ======================= boot =======================
  // A pairing link like  https://your-site/#url=<API URL>&key=<KEY>  pre-fills the setup screen.
  // The part after # never goes to the web host, and it's removed from the address bar right away.
  function readPairingLink() {
    const h = new URLSearchParams(location.hash.replace(/^#/, ""));
    const url = h.get("url"), key = h.get("key");
    if (url || key) history.replaceState(null, "", location.pathname + location.search);
    return { url: url, key: key };
  }

  // Derived game/hints cached by a previous app version can carry old hint wording or rules. Drop the
  // cached game on the first launch after an update so it is recomputed straight away (the boot refresh
  // then fetches a fresh copy because `game` is empty).
  function migrateAppVersion_() {
    const KEY = "bq.appver";
    let prev = "";
    try { prev = localStorage.getItem(KEY) || ""; } catch (e) {}
    if (prev === APP_VERSION || !navigator.onLine) return; // offline: keep the cached game and retry on the next launch
    try { localStorage.removeItem(K.game); } catch (e) {}
    game = null;
    try { localStorage.setItem(KEY, APP_VERSION); } catch (e) {}
  }

  function boot() {
    applyScheme_();
    applyTheme_();
    migrateAppVersion_();
    wire();
    registerSW();
    const pair = readPairingLink();
    if (cfg && opts && !pair.key) {
      startApp();
    } else {
      showSetup("");
      if (pair.url || pair.key) {
        $("appsForm").hidden = false;
        $("appsAlt").hidden = true;
        if (pair.url) $("setupUrl").value = pair.url;
        if (pair.key) $("setupKey").value = pair.key;
      }
    }
  }

  boot();
