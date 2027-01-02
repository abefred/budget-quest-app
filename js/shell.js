"use strict";
/*! Badjet · © 2026 Abe Luther · MIT License */
// shell.js — sync status pill, setup/connect flow, Apps Script migration and tab switching.
  // ======================= status pill =======================
  function renderPill() {
    const pill = $("syncPill");
    if (!pill) return;
    const bar = $("loadBar");
    if (bar) bar.hidden = inflight <= 0 || !navigator.onLine;
    const n = queue.filter(q => !q.error).length;
    const bad = queue.filter(q => q.error).length;
    let text, cls = "pill";
    const offText = () => { text = "📴 Offline" + (n ? " · " + n + " waiting" : ""); cls += " warn"; };
    if (!navigator.onLine) offText();
    else if (flushing || inflight > 0) { text = "⏳ Syncing…"; }
    else if (netFail) offText();
    else if (n) { text = "⏳ " + n + " waiting"; cls += " warn"; }
    else if (bad) { text = "⚠️ " + bad + " need attention"; cls += " bad"; }
    else { text = "✓ Synced"; cls += " ok"; }
    pill.textContent = text;
    pill.className = cls;
  }

  // ======================= setup / connect =======================
  let authAttempt = 0; // incremented when a pending Google sign-in is cancelled/superseded

  function showAuthOverlay(text) {
    $("authOverlayText").textContent = text || "Signing in with Google…";
    $("authOverlayCancel").hidden = false;
    $("authOverlay").hidden = false;
  }
  function setAuthOverlayPhase(text, canCancel) {
    $("authOverlayText").textContent = text || "";
    $("authOverlayCancel").hidden = !canCancel;
  }
  function hideAuthOverlay() { $("authOverlay").hidden = true; }

  function cancelGoogleAuth() {
    if ($("authOverlay").hidden) return;
    authAttempt++;
    gAuth.cancelPending();
    gAuth.clear();
    hideAuthOverlay();
    const btn = $("googleSignInBtn");
    btn.disabled = false;
    btn.textContent = "Sign in with Google (easiest)";
    const msg = $("setupMsg");
    msg.hidden = false;
    msg.className = "msg";
    msg.textContent = "Sign-in cancelled.";
  }

  function showSetup(message, canGoBack) {
    itemsEd = null; // leaving the app closes the Bills & items editor
    $("app").hidden = true;
    $("setup").hidden = false;
    resetSeasonMsg_(); // stop any greeting still ticking behind setup; the next sign-in plays it again
    const appsCfg = cfg && cfg.mode !== "google" ? cfg : null;
    $("setupUrl").value = appsCfg ? appsCfg.url : ($("setupUrl").value || "");
    $("setupKey").value = "";
    $("appsForm").hidden = !(appsCfg && !canGoBack);
    $("appsAlt").hidden = !$("appsForm").hidden;
    $("setupBackBtn").hidden = !canGoBack;
    $("googleSignInBtn").disabled = false;
    $("googleSignInBtn").textContent = "Sign in with Google (easiest)";
    const m = $("setupMsg");
    m.hidden = !message;
    m.className = "msg" + (canGoBack ? "" : " err");
    m.textContent = message || "";
  }

  // Apps Script mode: unchanged flow, now saved with mode: "apps".
  async function connect() {
    const url = $("setupUrl").value.trim();
    const key = $("setupKey").value.trim();
    const msg = $("setupMsg");
    const say = t => { msg.hidden = !t; msg.className = "msg err"; msg.textContent = t || ""; };
    if (!/^https?:\/\//i.test(url)) { say("The API URL should start with https:// and end with /exec"); return; }
    if (!key) { say("Paste your API key."); return; }

    const btn = $("setupBtn");
    btn.disabled = true;
    btn.textContent = "Connecting…";
    say("");
    const prev = cfg;
    const prevMode = prev && prev.mode;
    cfg = { mode: "apps", url: url, key: key };
    try {
      const data = await api("bootstrap", {}, 40000);
      if (prevMode === "google") clearDashCache();
      save(K.cfg, cfg);
      applyBootstrap(data);
      hideReauth();
      startApp("dashboard");
    } catch (e) {
      cfg = prev;
      say(friendlyError(e));
    } finally {
      btn.disabled = false;
      btn.textContent = "Connect";
    }
  }

  // Google mode: one tap. Opens the existing "Badjet" spreadsheet in the user's Drive
  // (by saved id, then Drive lookup) or creates it, then bootstraps and goes straight to Log.
  async function connectGoogle() {
    const btn = $("googleSignInBtn");
    if (btn.disabled) return;
    const msg = $("setupMsg");
    const say = t => { msg.hidden = !t; msg.className = "msg err"; msg.textContent = t || ""; };
    if (!GOOGLE_CLIENT_ID || /YOUR_GOOGLE_CLIENT_ID/.test(GOOGLE_CLIENT_ID)) {
      say("Google mode isn't configured yet: add your OAuth Client ID to GOOGLE_CLIENT_ID in app.js (see README).");
      return;
    }
    btn.disabled = true;
    btn.textContent = "Signing in…";
    say("");
    const attempt = ++authAttempt;
    const prev = cfg, prevMode = prev && prev.mode;
    showAuthOverlay("Signing in with Google…");
    try {
      await gAuth.signIn();
      if (attempt !== authAttempt) return;
      setAuthOverlayPhase("Opening your Badjet spreadsheet…", false);
      const info = await googleBackend.openOrCreate_();
      if (attempt !== authAttempt) return;
      cfg = { mode: "google", spreadsheetId: info.spreadsheetId, tz: info.tz, createdAt: Date.now() };
      if (prevMode !== "google") clearDashCache();
      save(K.cfg, cfg);
      setAuthOverlayPhase("Loading your Badjet data…", false);
      const data = await api("bootstrap", {}, 40000);
      if (attempt !== authAttempt) return;
      applyBootstrap(data);
      hideReauth();
      startApp("dashboard");
      // Keep the full-screen surface until the first Log frame has painted.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (attempt === authAttempt) hideAuthOverlay();
      }));
    } catch (e) {
      cfg = prev;
      if (attempt !== authAttempt) return;
      hideAuthOverlay();
      say(friendlyError(e));
    } finally {
      if (attempt === authAttempt) {
        btn.disabled = false;
        btn.textContent = "Sign in with Google (easiest)";
      }
    }
  }

  // "Sign in again" button: user gesture -> interactive token popup -> flush the offline queue.
  // An empty prompt lets Google reuse the signed-in session instead of always showing the account chooser.
  async function reauthGoogle() {
    const b = $("reauthBtn");
    if (b.disabled) return;
    b.disabled = true;
    b.textContent = "Signing in…";
    try {
      await gAuth.signIn("");
      hideReauth();
      await flushQueue(false);
      await refreshAll(true);
      toast("✅ Signed in again", { ms: 2000 });
    } catch (e) {
      toast("⚠️ " + esc(friendlyError(e)), { ms: 6000 });
    } finally {
      b.disabled = false;
      b.textContent = "Sign in again";
    }
  }

  // First tap after reopening the app (or after the token expired): try a quiet prompt:"none"
  // refresh inside the gesture so the user skips the banner while Google's session is still active.
  let silentReconnectBusy = false;
  async function reconnectFromGesture() {
    if (silentReconnectBusy || currentMode() !== "google" || gAuth.valid() || !gAuth.client) return;
    silentReconnectBusy = true;
    try {
      const ok = await gAuth.silentRefresh(); // called synchronously inside the tap's user gesture
      if (!ok || !gAuth.valid()) return;
      hideReauth();
      await refreshAll(true); // also flushes the offline queue and reloads Dashboard/search
      toast("✅ Signed back in", { ms: 1800 });
    } catch (e) {
      /* keep the Sign in again banner */
    } finally {
      silentReconnectBusy = false;
    }
  }

  // ======================= Copy Apps Script Sheet -> Google Drive =======================
  // Settings button, Apps Script mode only. Reads the old Sheet through the read-only `exportAll`
  // action (added to Code.gs in v1.7.1), signs in with Google, finds or creates the Google-mode
  // spreadsheet, writes the same Settings values and appends the entries (original Entry IDs,
  // Logged At and Old Payee kept), checks the copy through the new backend, and only then switches
  // this browser to Google mode. The old Sheet is never written to. Running it again is safe:
  // entries whose Entry ID is already in the target are skipped, so an interrupted copy resumes.

  function migrateMsgSet(text, kind) {
    const box = $("migrateMsg");
    if (!box) return;
    box.hidden = !text;
    box.className = "msg " + (kind || "");
    box.textContent = text || "";
  }

  // Same Settings sheet layout Code.gs readSettings_ reads: B1 income, B2 start date, A3 note,
  // row 4 headers incl. G4 "Payment Methods", items in rows 5.., methods in G5..
  function settingsGridFrom_(st) {
    const grid = [];
    grid.push(["Monthly Net Income (RM)", Number(st.income) || 0]);
    grid.push(["Game Start Date", String(st.startStr || "")]);
    grid.push([SETTINGS_NOTE]);
    grid.push(["Type", "Category", "Expense Item", "Budget (RM / month)", "Due Day (1-31, blank = any day)", "", "Payment Methods"]);
    (st.items || []).forEach(i => grid.push([
      String(i.type || "").trim(),
      String(i.category || "").trim(),
      String(i.item || "").trim(),
      Number(i.budget) || 0,
      Number(i.dueDay) ? Number(i.dueDay) : ""
    ]));
    (st.methods || []).forEach((m, i) => {
      const ri = 4 + i;
      while (grid.length <= ri) grid.push([]);
      grid[ri] = padRow_(grid[ri], 7);
      grid[ri][6] = String(m);
    });
    return grid.map(r => padRow_(r, 7));
  }

  // Entry ID for a copied row: the original one when the old Sheet has it; otherwise a stable id
  // derived from its row position and contents, so a second run skips it instead of duplicating.
  function migrateIdFor_(r, idx) {
    const id = r && r.id != null ? String(r.id).trim().slice(0, 64) : "";
    if (id) return id;
    const date = String(r && r.date || "").slice(0, 10).replace(/-/g, "");
    const cents = Math.round((Number(r && r.amount) || 0) * 100);
    return "imp-" + (Number(r && r.row) || idx + 2) + "-" + date + "-" + cents;
  }

  function migrateSig_(date, category, item, description, method, amount) {
    return [date, String(category || "").trim(), String(item || "").trim(), String(description || "").trim(),
      String(method || "").trim(), round2_(Number(amount) || 0)].join("|");
  }

  let migrating = false;

  async function migrateFromApps() {
    const btn = $("migrateBtn");
    if (migrating || !btn) return;
    const prev = cfg;
    if (!prev || prev.mode === "google") return;
    if (!GOOGLE_CLIENT_ID || /YOUR_GOOGLE_CLIENT_ID/.test(GOOGLE_CLIENT_ID)) {
      migrateMsgSet("Google mode isn't configured yet: add your OAuth Client ID to GOOGLE_CLIENT_ID in app.js (see README).", "err");
      return;
    }
    if (!navigator.onLine) {
      migrateMsgSet("📴 You're offline. Connect to the internet and try again.", "err");
      return;
    }
    migrating = true;
    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = "Copying…";
    let signedIn = false;
    try {
      // 1) Sign in to Google first, while the tap still counts as a user gesture for the popup.
      migrateMsgSet("Signing in to Google…", "");
      await gAuth.signIn();
      signedIn = true;

      // 2) Push anything still queued on this device to the old Sheet, then read the old Sheet.
      await flushQueue(false);
      migrateMsgSet("Reading your Apps Script Sheet…", "");
      let exp;
      try {
        exp = await api("exportAll", {}, 60000);
      } catch (e) {
        if (e && e.code === "bad_action") {
          throw new ApiError("Your Apps Script deployment doesn't have the exportAll action yet. In Apps Script, replace Code.gs with the updated copy (budget-quest-app/Code.gs) and deploy a New version, then try again. Nothing was changed.", "old_code");
        }
        throw e;
      }
      if (!exp || typeof exp !== "object" || !exp.settings) {
        throw new ApiError("Your Apps Script deployment sent an unexpected reply. Make sure it runs the updated Code.gs (budget-quest-app/Code.gs) and try again. Nothing was changed.", "old_code");
      }

      // 3) Find or create the Google-mode spreadsheet. cfg points at Google in memory only; the
      //    saved Apps Script connection is restored untouched if anything fails below.
      migrateMsgSet("Opening 'Badjet' in your Google Drive…", "");
      cfg = { mode: "google", spreadsheetId: "", tz: "" };
      const info = await googleBackend.openOrCreate_();
      cfg.spreadsheetId = info.spreadsheetId;
      cfg.tz = info.tz;
      cfg.createdAt = Date.now();
      await googleEnsureUpgrades_();

      // 4) Settings: write the old Sheet's exact values over the target Settings grid (clearing any
      //    rows below them, e.g. the seed items of a freshly created Sheet).
      migrateMsgSet("Copying Settings…", "");
      const grid = settingsGridFrom_(exp.settings);
      const settingsNow = await readGrid_(SETTINGS_SHEET, 7);
      const n = Math.max(grid.length, settingsNow.length, 5);
      const vals = [];
      for (let i = 0; i < n; i++) vals.push(toSheetRow_(padRow_(grid[i] || [], 7)));
      await sheetUpdate_(`'${SETTINGS_SHEET}'!A1:G${n}`, vals, "USER_ENTERED");

      // 5) Entries: append rows with their original Entry ID / Logged At / Old Payee. Rows whose
      //    Entry ID is already in the target are skipped (safe to run again or resume).
      migrateMsgSet("Copying entries…", "");
      const meta = await sheetMeta_();
      let sh = meta.sheets[SHEET_NAME];
      if (!sh) sh = await ensureLogSheet_();
      if ((sh.columnCount || 26) < 10) {
        const add = 10 - (sh.columnCount || 26);
        await sheetsBatchUpdate_([{ appendDimension: { sheetId: sh.sheetId, dimension: "COLUMNS", length: add } }]);
        sh.columnCount = 10;
      }
      const allRows = await readGrid_(SHEET_NAME, 10);
      const known = {};
      const sigs = {}; // earlier copied rows that had no Entry ID of their own
      if (!allRows.length || !String(allRows[0][0] || "").trim()) {
        await sheetUpdate_(`'${SHEET_NAME}'!A1:J1`, [LOG_HEADERS], "RAW");
      } else {
        for (let i = 1; i < allRows.length; i++) {
          const r = allRows[i];
          if (!r || (!r[0] && !r[2] && !r[8])) continue;
          const id = String(r[8] != null ? r[8] : "").trim();
          if (id) known[id] = true;
          if (id.indexOf("imp-") === 0) sigs[migrateSig_(cellDate_(r[0]), r[1], r[2], r[3], r[4], r[5])] = true;
        }
      }

      const rows = Array.isArray(exp.rows) ? exp.rows : [];
      const toWrite = [];
      let already = 0, invalid = 0;
      rows.forEach((r, idx) => {
        if (!r) { invalid++; return; }
        const date = String(r.date || "").slice(0, 10);
        const category = String(r.category || "").trim();
        const item = String(r.expenseItem || "").trim();
        const amount = round2_(Number(r.amount) || 0);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !category || !item || !(amount > 0)) { invalid++; return; }
        const description = String(r.description != null ? r.description : "").trim();
        const method = String(r.method || "").trim();
        const id = migrateIdFor_(r, idx);
        const sig = migrateSig_(date, category, item, description, method, amount);
        if (known[id] || (id.indexOf("imp-") === 0 && sigs[sig])) { already++; return; }
        known[id] = true;
        const logged = String(r.loggedAt || "").trim();
        toWrite.push([
          date, category, item, description, method, amount,
          String(r.oldPayee || "").trim(),
          /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/.test(logged) ? logged : "",
          id,
          String(r.receiptFileId || "").trim()
        ]);
      });

      const BATCH = 100;
      for (let i = 0; i < toWrite.length; i += BATCH) {
        const chunk = toWrite.slice(i, i + BATCH);
        await sheetsAppend_(`'${SHEET_NAME}'!A1:J1`, chunk.map(toSheetRow_));
        migrateMsgSet("Copying entries… " + Math.min(i + BATCH, toWrite.length) + " / " + toWrite.length, "");
      }

      // 6) Check the copy through the new backend, then save the Google connection and switch.
      migrateMsgSet("Checking the copied Sheet…", "");
      const data = await api("bootstrap", {}, 40000);
      clearDashCache();
      save(K.cfg, cfg);
      applyBootstrap(data);
      hideReauth();
      startApp();
      showTab("settings"); // stay on Settings so the copy summary is visible
      const wrote = toWrite.length;
      const entryWord = wrote === 1 ? "entry" : "entries";
      const msg = (wrote
        ? "Copied " + wrote + " " + entryWord + " and your Settings to Google Drive"
        : "Everything from your Apps Script Sheet was already in Google Drive") +
        (already ? " · " + already + " already there" : "") +
        (invalid ? " · " + invalid + " skipped" : "") +
        ". Your old Sheet was not changed.";
      migrateMsgSet(msg, "ok");
      toast("✅ " + (wrote
        ? "Copied " + wrote + " " + entryWord + " to Google Drive"
        : "Your Sheet was already copied to Google Drive") +
        (already ? " · " + already + " already there" : ""), { ms: 8000 });
    } catch (e) {
      cfg = prev;
      openingSheetId = "";
      pendingSheetTz = "";
      metaCache = null;
      if (signedIn && !(prev && prev.mode === "google")) gAuth.clear();
      let text = friendlyError(e);
      if (e && e.code === "reauth" && /cancelled/i.test(e.message || "")) text = e.message;
      migrateMsgSet("⚠️ " + text, "err");
    } finally {
      migrating = false;
      btn.disabled = false;
      btn.textContent = label;
    }
  }

  function applyBootstrap(data) {
    opts = data.options;
    game = data.game;
    save(K.opts, opts);
    save(K.game, game);
    renderGame();
  }

  function startApp(initialTab) {
    $("setup").hidden = true;
    $("app").hidden = false;
    resetSeasonMsg_(); // each entry into the app (launch, sign-in) may play the seasonal greeting again
    if (cfg && cfg.mode === "google") gAuth.ensureClient().catch(() => {}); // preload GIS so tap-driven sign-in/refresh stays inside the user gesture
    if (typeof tutorialInit_ === "function") tutorialInit_();
    if (!$("rowsContainer").children.length) resetForm();
    renderPill();
    renderPending();
    renderGame();
    applySeason();
    view.anchor = todayISO(); // open on the current month/week
    const want = new URLSearchParams(location.search).get("tab");
    const saved = tabMemory.get();
    const initial = MAIN_TABS.indexOf(initialTab) >= 0 ? initialTab
      : (TABS.indexOf(want) >= 0 ? want
        : (MAIN_TABS.indexOf(saved) >= 0 ? saved : "dashboard"));
    showTab(initial);
    if (typeof plannerInit_ === "function") plannerInit_();
    if (typeof plannerSync_ === "function") plannerSync_(true);
    refreshAll(false); // uses the cached form/game instantly; refreshes only if older than a few minutes
    if (tab !== "dashboard") loadDashboard(); // prefetch, so the Dashboard tab is ready when you tap it
    setTimeout(() => { try { if (typeof tourMaybeAutoStart_ === "function") tourMaybeAutoStart_(); } catch (e) { /* ignore */ } }, 700);
  }

  // ======================= tabs =======================
  // sessionStorage survives a refresh/reload but not closing the app, so launching from the icon
  // always lands on Home.
  const tabMemory = {
    get() { try { return sessionStorage.getItem(K.tab); } catch (e) { return null; } },
    set(v) { try { sessionStorage.setItem(K.tab, v); } catch (e) { /* ignore */ } }
  };
  function showTab(name) {
    if (name === "items" && !itemsEd) name = "game"; // the editor only opens through openItemsEditor()
    // Leaving Bills & items with unsaved changes takes a second tap (discard).
    if (tab === "items" && name !== "items" && itemsEd && itemsDirty() && !itemsEd.leaving) {
      if (!itemsEd.discardArmed) {
        itemsEd.discardArmed = true;
        itemsEd.msg = "You have unsaved changes. Tap again to discard them, or go back and Save first.";
        itemsEd.msgKind = "warn";
        renderItemsDock();
        return;
      }
      itemsEd.leaving = true;
    }
    // Leaving Search drops its multi-select mode so a stale selection never leaks into another tab.
    if (name !== "search" && typeof bulkExitSelect_ === "function") bulkExitSelect_();
    const fromTab = tab;
    // Search, Settings, Bills & items and Paw Derby are overlays on top of a main tab; remember where the back arrow goes.
    const overlay = name === "search" || name === "settings" || name === "items" || name === "derby";
    const wasOverlay = tab === "search" || tab === "settings" || tab === "items" || tab === "derby";
    if (overlay && tab !== name && !wasOverlay) prevTab = tab;
    if (tab === "items" && name !== "items") itemsEd = null;
    tab = name;
    if (MAIN_TABS.indexOf(name) >= 0) tabMemory.set(name); // only main tabs: Settings/Search never become the restore target

    document.body.dataset.tab = name;
    document.querySelectorAll(".view").forEach(v => { v.hidden = v.id !== "view-" + name; });
    if ($("logDock")) $("logDock").hidden = name !== "log";
    document.querySelectorAll(".tabbar button").forEach(b => b.classList.toggle("active", b.dataset.tab === name));
    $("settingsBtn").classList.toggle("active", name === "settings");
    window.scrollTo(0, 0);
    if (typeof syncHeaderScroll_ === "function") syncHeaderScroll_();
    if (name === "log") {
      logNudgeReady = false;
      logNudgeSince = Date.now();
    }
    if (MAIN_TABS.indexOf(name) >= 0) renderHints_();
    if (name === "search") setTimeout(() => {
      $("searchInput").focus();
      if (typeof runSearch === "function") runSearch();
    }, 50);
    if (name === "dashboard") {
      if (fromTab !== "dashboard") requestDashMotion_();
      loadDashboard();
    }
    if (name === "log") {
      applySeason(); // plays the seasonal greeting if it was waiting for the Log tab
      syncReceiptControls_();
      if (typeof refreshLogAssist_ === "function") refreshLogAssist_(); // Repeat chips + monthly bills due
    }
    if (name === "game") renderGame();
    if (name === "planner") {
      if (typeof renderPlanner_ === "function") renderPlanner_();
      // "auto": only pulls getLists when the last pull is stale, so re-opening the tab doesn't hit the API.
      if (typeof plannerSync_ === "function") plannerSync_("auto");
    }
    if (name === "settings") renderConnection();
    if (name === "items") renderItemsEditor();
    if (name === "derby" && typeof derbyEnter_ === "function") derbyEnter_();
    if (fromTab === "derby" && name !== "derby" && typeof derbyLeave_ === "function") derbyLeave_();
    if (typeof tutorialOnShowTab_ === "function") tutorialOnShowTab_(name);
  }

  // Overlay screens (Settings, Search, Bills & items, Paw Derby) push in from the right and slide back out
  // to the right when closing, while the screen underneath eases slightly left and dims. Only
  // transform/opacity animate; reduced-motion and plain tab-to-tab moves switch instantly.
  const isOverlayTab_ = n => n === "search" || n === "settings" || n === "items" || n === "derby";
  let overlayNavAnimating = false;
  function navTab_(name, back) {
    if (name === tab) { showTab(name); return; }
    if (overlayNavAnimating) return;
    const from = tab;
    if ((!isOverlayTab_(from) && !isOverlayTab_(name)) || reducedMotion()) { showTab(name); return; }
    // Leaving Bills & items with unsaved changes must still go through showTab's discard guard,
    // and the items view only exists once openItemsEditor() has initialised it.
    if ((name === "items" && !itemsEd) ||
        (from === "items" && name !== "items" && itemsEd && itemsDirty() && !itemsEd.leaving)) {
      showTab(name); return;
    }
    const oldV = $("view-" + from), newV = $("view-" + name), views = $("views"), dock = $("logDock");
    if (!oldV || !newV || !views) { showTab(name); return; }
    const width = views.clientWidth || window.innerWidth;
    const dur = 240;
    const opening = !back;
    const fromIsLog = from === "log", toIsLog = name === "log";
    window.scrollTo(0, 0);
    newV.hidden = false;
    newV.classList.add("swipe-drag");
    if (toIsLog && dock) dock.hidden = false;
    [oldV, newV, dock].forEach(el => { if (el) { el.style.transition = "none"; el.style.willChange = "transform, opacity"; } });
    // Opening: the new overlay starts off to the right and the current screen stays put until
    // the transition runs. Closing: the overlay starts on top (z-index) and slides out right,
    // while the screen underneath starts slightly left and faded in.
    if (!opening) { oldV.style.position = "relative"; oldV.style.zIndex = "2"; }
    oldV.style.opacity = "1";
    oldV.style.transform = "translate3d(0,0,0)";
    newV.style.opacity = opening ? "1" : "0";
    newV.style.transform = opening ? `translate3d(${width}px,0,0)` : "translate3d(-24px,0,0)";
    if (dock && (fromIsLog || toIsLog)) {
      // Log dock fades/slides down as Log leaves; eases back up when returning to Log.
      const away = fromIsLog;
      dock.style.opacity = away ? "1" : "0";
      dock.style.transform = away ? "translate3d(0,0,0)" : "translate3d(0,14px,0)";
    }
    // The gear only spins while its page is sliding: a full clockwise turn as Settings opens,
    // and the same turn in reverse as it closes. It resets to 0deg at the end so it stops with the slide.
    const gear = (from === "settings" || name === "settings") ? document.querySelector("#settingsBtn .gear-ico") : null;
    const gearTurn = from === "settings" ? -360 : 360;
    if (gear) {
      gear.style.transition = "none";
      gear.style.transform = "rotate(0deg)";
      gear.style.willChange = "transform";
    }
    void views.offsetWidth; // commit start positions so the transition runs from them
    overlayNavAnimating = true;
    const ease = "cubic-bezier(0.22, 0.61, 0.36, 1)";
    const tf = `transform ${dur}ms ${ease}, opacity ${dur}ms ${ease}`;
    oldV.style.transition = tf;
    newV.style.transition = tf;
    if (dock && (fromIsLog || toIsLog)) dock.style.transition = tf;
    if (gear) {
      gear.style.transition = `transform ${dur}ms ${ease}`;
      gear.style.transform = `rotate(${gearTurn}deg)`;
    }
    if (opening) {
      oldV.style.transform = "translate3d(-24px,0,0)";
      oldV.style.opacity = "0";
      newV.style.transform = "translate3d(0,0,0)";
    } else {
      oldV.style.transform = `translate3d(${width}px,0,0)`;
      newV.style.transform = "translate3d(0,0,0)";
      newV.style.opacity = "1";
    }
    if (dock && (fromIsLog || toIsLog)) {
      if (fromIsLog) { dock.style.opacity = "0"; dock.style.transform = "translate3d(0,14px,0)"; }
      else { dock.style.opacity = "1"; dock.style.transform = "translate3d(0,0,0)"; }
    }
    setTimeout(() => {
      const reset = el => {
        if (!el) return;
        el.style.transition = ""; el.style.transform = ""; el.style.opacity = "";
        el.style.willChange = ""; el.style.position = ""; el.style.zIndex = "";
      };
      reset(oldV); reset(newV); reset(dock);
      if (gear) {
        gear.style.transition = "none";
        gear.style.transform = "";
        gear.style.willChange = "";
        void gear.offsetWidth; // flush the reset so it doesn't animate back
        gear.style.transition = "";
      }
      newV.classList.remove("swipe-drag");
      overlayNavAnimating = false;
      const ae = document.activeElement;
      if (ae && ae.blur) ae.blur();
      showTab(name);
    }, dur + 20);
  }
  function navBack_(name) { navTab_(name, true); }

