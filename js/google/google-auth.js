"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// google-auth.js — Google mode: OAuth (Google Identity Services) and the authenticated REST transport.
  // ======================= Google mode: OAuth + REST transport =======================
  // OAuth uses Google Identity Services with the token model and the drive.file scope ONLY
  // (https://www.googleapis.com/auth/drive.file). That scope lets the app read and write only the
  // spreadsheet this app created; it cannot see any other file in the user's Drive. The access
  // token is kept in memory and localStorage until its ~1 hour expiry (never logged) so a reload
  // or closing and reopening the app keeps you signed in while the token is valid; it is cleared
  // when it expires, on a 401 or on sign-out. The browser token model has no refresh token, so:
  //   - while the token is valid, requests just use it (including after reopening the app)
  //   - once it has expired or is missing, API calls fail with code "reauth" and the UI shows a
  //     "Sign in again" banner. The first tap anywhere tries a quiet prompt: "none" refresh inside
  //     that gesture; a tap on the banner opens the interactive popup. Quiet refreshes are never
  //     attempted on page load or background sync — unattended token requests make mobile browsers
  //     show a "Pop-up blocked" prompt. Offline-queue entries stay in bq.queue and flush automatically
  //     after re-auth.
  const GTOKEN_KEY = "bq.gtoken";
  const gAuth = {
    token: null,        // { accessToken, expiresAt }
    client: null,
    pending: null,
    resolvePending: null,
    init() {
      try { sessionStorage.removeItem(GTOKEN_KEY); } catch (e) { /* clear legacy per-tab token */ }
      try {
        const t = JSON.parse(localStorage.getItem(GTOKEN_KEY) || "null");
        if (t && t.accessToken && Date.now() < t.expiresAt - 30000) this.token = t;
        else localStorage.removeItem(GTOKEN_KEY);
      } catch (e) { this.token = null; }
    },
    persist() {
      try {
        if (this.token) localStorage.setItem(GTOKEN_KEY, JSON.stringify(this.token));
        else localStorage.removeItem(GTOKEN_KEY);
      } catch (e) { /* storage full or blocked */ }
    },
    clear() { this.token = null; this.persist(); },
    cancelPending() {
      const r = this.resolvePending;
      this.resolvePending = null;
      this.pending = null;
      if (r) r({ error: "cancelled" });
    },
    valid() { return !!(this.token && Date.now() < this.token.expiresAt - 30000); },
    loadScript() {
      if (document.getElementById("gisScript") || (window.google && window.google.accounts)) return;
      const sc = document.createElement("script");
      sc.id = "gisScript"; sc.src = "https://accounts.google.com/gsi/client"; sc.async = true; sc.defer = true;
      document.head.appendChild(sc);
    },
    ensureClient() {
      this.loadScript(); // loaded only when Google mode needs it, never for Apps Script users
      return new Promise((resolve, reject) => {
        const start = Date.now();
        const check = () => {
          const oauth2 = window.google && window.google.accounts && window.google.accounts.oauth2;
          if (oauth2 && oauth2.initTokenClient) {
            if (!this.client) {
              this.client = oauth2.initTokenClient({
                client_id: GOOGLE_CLIENT_ID,
                scope: GOOGLE_SCOPE,
                callback: resp => this._onResponse(resp),
                error_callback: err => this._onResponse({ error: (err && (err.type || err.message)) || "auth_error" })
              });
            }
            resolve(this.client);
          } else if (Date.now() - start > 12000) {
            reject(new ApiError("Google sign-in couldn't load. Check your connection and reload the page.", "network"));
          } else {
            setTimeout(check, 100);
          }
        };
        check();
      });
    },
    _onResponse(resp) {
      const r = this.resolvePending;
      this.resolvePending = null;
      if (r) r(resp || { error: "auth_error" });
    },
    // Interactive sign-in only (select_account), called from a click handler so the popup is allowed.
    request(prompt) {
      if (this.pending) return this.pending;
      if (this.resolvePending) this.cancelPending(); // a quiet refresh in flight must not steal this callback
      const ask = client => new Promise(resolve => {
        // An unanswered popup must not hang the app: give up after 3 minutes.
        const done = r => { clearTimeout(timer); resolve(r); };
        const timer = setTimeout(() => { if (this.resolvePending === done) { this.resolvePending = null; resolve({ error: "timeout" }); } }, 180000);
        this.resolvePending = done;
        try { client.requestAccessToken({ prompt: prompt == null ? "select_account" : prompt }); }
        catch (e) { clearTimeout(timer); this.resolvePending = null; resolve({ error: "auth_error" }); }
      });
      // If the client was preloaded, call requestAccessToken synchronously inside the tap's user gesture.
      const respP = this.client ? ask(this.client) : this.ensureClient().then(ask);
      const p = respP.then(resp => {
        if (resp && resp.access_token) {
          const secs = Number(resp.expires_in) || 3600;
          this.token = { accessToken: resp.access_token, expiresAt: Date.now() + secs * 1000 };
          this.persist();
          return this.token;
        }
        this.clear();
        const err = (resp && resp.error) || "auth_error";
        throw new ApiError("Google sign-in was cancelled or failed.", "reauth", err);
      });
      this.pending = p;
      const clear = () => { if (this.pending === p) this.pending = null; };
      p.then(clear, clear);
      return p;
    },
    // Returns a usable token from memory/localStorage. Throws code "reauth" when it has expired
    // so the UI asks for a tap on "Sign in again" (never opens a popup outside a user gesture).
    async getToken() {
      if (this.valid()) {
        // Opportunistically renew close to expiry while the user is tapping, so active sessions rarely
        // hit the banner. Fire-and-forget: keep using the current valid token if the quiet refresh fails.
        if (this.token.expiresAt - Date.now() < 10 * 60 * 1000) this.silentRefresh();
        return this.token.accessToken;
      }
      // Try one quiet refresh only from inside a tap; never prompt outside a user gesture.
      if (await this.silentRefresh()) return this.token.accessToken;
      this.clear();
      throw new ApiError("Google sign-in expired.", "reauth");
    },
    silentRefresh() {
      const ua = navigator.userActivation;
      if (!ua || !ua.isActive || !this.client) return Promise.resolve(false); // tap-only; the client is preloaded in Google mode
      if (this.silentTried && Date.now() - this.silentTried < 60000) return Promise.resolve(false); // at most once a minute
      this.silentTried = Date.now();
      return new Promise(resolve => {
        let settled = false;
        const finish = ok => {
          if (settled) return;
          settled = true; clearTimeout(timer);
          if (this.resolvePending === onResp) this.resolvePending = null;
          resolve(ok);
        };
        const onResp = resp => {
          if (resp && resp.access_token) {
            this.token = { accessToken: resp.access_token, expiresAt: Date.now() + (Number(resp.expires_in) || 3600) * 1000 };
            this.persist();
            finish(true);
          } else finish(false);
        };
        const timer = setTimeout(() => finish(false), 5000);
        this.resolvePending = onResp;
        try { this.client.requestAccessToken({ prompt: "none" }); } catch (e) { finish(false); }
      });
    },
    // Interactive sign-in: only called from click handlers. Undefined prompt = choose an account;
    // reconnect passes "" so a single Google session can re-authorise without the account chooser.
    async signIn(prompt) {
      this.clear();
      const t = await this.request(prompt);
      return t.accessToken;
    }
  };
  gAuth.init();

  const SHEETS_API = "https://sheets.googleapis.com/v4";
  const DRIVE_API = "https://www.googleapis.com/drive/v3";
  let gTimeoutMs = 25000;
  let gRetry5xx = true; // set per action in googleBackend.call: false for writes
  const sleep_ = ms => new Promise(r => setTimeout(r, ms));

  // Every Google REST call goes through here.
  //  401       -> forget the token and retry once (only helps if a fresh token was saved); still 401 -> "reauth"
  //  403       -> "quota" (rate limit) or "permission"
  //  404       -> "not_found" (sheet deleted / inaccessible)
  //  429       -> always retried with exponential backoff (the request was rejected, not applied)
  //  5xx       -> retried with backoff for reads only. A 5xx on a write (append/update/delete) is
  //               ambiguous: Google may have applied it before the connection dropped, so the
  //               request is NOT resent automatically. The entry stays in the offline queue (`bq.queue`)
  //               until the API confirms it; the next flush re-reads the Sheet and the entry id check
  //               in appendExpensesImpl_ / the row check in update/delete settle it safely.
  //  network   -> "network" (offline queue keeps entries until the API confirms them)
  async function googleRequest(url, options, o) {
    o = o || {};
    const maxRetries = o.retries == null ? 2 : o.retries;
    const retry5xx = o.retry5xx == null ? gRetry5xx : o.retry5xx;
    let authRetried = false, attempt = 0;
    while (true) {
      if (!navigator.onLine) throw new ApiError("You're offline.", "network");
      const token = await gAuth.getToken();
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), o.timeoutMs || gTimeoutMs);
      let res;
      try {
        const opts = Object.assign({}, options || {});
        opts.headers = Object.assign(
          { Authorization: "Bearer " + token },
          opts.body ? { "Content-Type": "application/json" } : {},
          (options && options.headers) || {}
        );
        opts.signal = ctrl.signal;
        res = await fetch(url, opts);
      } catch (e) {
        clearTimeout(timer);
        netFail = true;
        renderPill();
        throw new ApiError(e && e.name === "AbortError" ? "Timed out" : "Network error", "network");
      }
      clearTimeout(timer);
      if (res.status === 401) {
        gAuth.clear();
        if (!authRetried) { authRetried = true; continue; }
        throw new ApiError("Google sign-in expired.", "reauth", 401);
      }
      if ((res.status === 429 || (res.status >= 500 && retry5xx)) && attempt < maxRetries) {
        attempt++;
        await sleep_(400 * Math.pow(2, attempt - 1));
        continue;
      }
      const text = await res.text().catch(() => "");
      let body = null;
      if (text) { try { body = JSON.parse(text); } catch (e) { body = null; } }
      if (!res.ok) {
        const err = (body && body.error) || {};
        const msg = err.message || "";
        const reason = (err.errors && err.errors[0] && err.errors[0].reason) || "";
        if (res.status === 403) {
          if (/rateLimitExceeded|userRateLimitExceeded|quotaExceeded|dailyLimitExceeded/i.test(reason) || /quota/i.test(msg)) {
            throw new ApiError("Google's quota limit was reached.", "quota", 403);
          }
          throw new ApiError("Google refused access.", "permission", 403);
        }
        if (res.status === 404) throw new ApiError("Sheet not found.", "not_found", 404);
        throw new ApiError(msg || ("Google API error (" + res.status + ")"), "server", res.status);
      }
      netFail = false;
      renderPill();
      return body;
    }
  }

  // --- Sheets / Drive helpers ---
  let metaCache = null;      // { id, tz, sheets: { title: { sheetId, columnCount } } }
  let openingSheetId = "";   // spreadsheet id while connecting (before cfg is saved)
  let pendingSheetTz = "";   // sheet time zone while connecting
  const currentSheetId = () => openingSheetId || (cfg && cfg.mode === "google" ? cfg.spreadsheetId : "");
  function sheetTz_() {
    if (openingSheetId && pendingSheetTz) return pendingSheetTz; // connecting to a different sheet than cfg
    if (cfg && cfg.mode === "google" && cfg.tz) return cfg.tz;
    return pendingSheetTz || "Asia/Kuala_Lumpur";
  }

  async function sheetMeta_(fresh) {
    const id = currentSheetId();
    if (!id) throw new ApiError("Not connected to a Sheet.", "no_cfg");
    if (!fresh && metaCache && metaCache.id === id) return metaCache;
    let data;
    try {
      data = await googleRequest(`${SHEETS_API}/spreadsheets/${encodeURIComponent(id)}?fields=properties.timeZone,sheets.properties`);
    } catch (e) {
      if (e.code === "not_found") metaCache = null;
      throw e;
    }
    const meta = { id: id, tz: (data && data.properties && data.properties.timeZone) || "Asia/Kuala_Lumpur", sheets: {} };
    ((data && data.sheets) || []).forEach(s => {
      const p = (s && s.properties) || {};
      if (!p.title) return;
      const gp = p.gridProperties || {};
      meta.sheets[p.title] = { sheetId: p.sheetId, columnCount: gp.columnCount || 26, rowCount: gp.rowCount || 1000 };
    });
    metaCache = meta;
    pendingSheetTz = meta.tz;
    if (cfg && cfg.mode === "google" && cfg.spreadsheetId === id && cfg.tz !== meta.tz) { cfg.tz = meta.tz; save(K.cfg, cfg); }
    return meta;
  }

  // All reads ask for UNFORMATTED_VALUE + SERIAL_NUMBER dates, the closest match to what Apps
  // Script's getValues() returns (numbers for numbers, serial numbers for date cells).
  async function readRange_(range) {
    const id = currentSheetId();
    const data = await googleRequest(`${SHEETS_API}/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent(range)}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`);
    return (data && data.values) || [];
  }

  // Reads a tab from row 1, padded to `cols` columns (empty cells as ""), like getValues().
  async function readGrid_(title, cols) {
    const meta = await sheetMeta_();
    const sh = meta.sheets[title];
    if (!sh) return [];
    const useCols = Math.min(cols, sh.columnCount || 26);
    const data = await readRange_(`'${title}'!A1:${colLetter_(useCols)}`);
    return padGrid_(data, cols);
  }

  async function sheetUpdate_(range, values, input) {
    const id = currentSheetId();
    return googleRequest(`${SHEETS_API}/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent(range)}?valueInputOption=${input || "USER_ENTERED"}`, {
      method: "PUT", body: JSON.stringify({ values: values })
    });
  }

  // Several ranges written in ONE Sheets API request (used by the Settings save).
  async function valuesBatchUpdate_(data, input) {
    const id = currentSheetId();
    return googleRequest(`${SHEETS_API}/spreadsheets/${encodeURIComponent(id)}/values:batchUpdate`, {
      method: "POST", body: JSON.stringify({ valueInputOption: input || "USER_ENTERED", data: data })
    });
  }

  // Appends with USER_ENTERED (the same types Code.gs writes: ISO date strings the Sheet parses as
  // dates, amounts as numbers, text as text) and INSERT_ROWS so the grid grows automatically.
  async function sheetsAppend_(range, values) {
    const id = currentSheetId();
    return googleRequest(`${SHEETS_API}/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, {
      method: "POST", body: JSON.stringify({ values: values })
    });
  }

  async function sheetsBatchUpdate_(requests) {
    const id = currentSheetId();
    return googleRequest(`${SHEETS_API}/spreadsheets/${encodeURIComponent(id)}:batchUpdate`, {
      method: "POST", body: JSON.stringify({ requests: requests })
    });
  }

  // Port of the lazy Expense Log creation inside Code.gs appendExpensesImpl_.
  async function ensureLogSheet_() {
    const meta = await sheetMeta_();
    if (meta.sheets[SHEET_NAME]) return meta.sheets[SHEET_NAME];
    const res = await sheetsBatchUpdate_([{ addSheet: { properties: { title: SHEET_NAME, gridProperties: { columnCount: 10 } } } }]);
    const p = res && res.replies && res.replies[0] && res.replies[0].addSheet && res.replies[0].addSheet.properties;
    const info = { sheetId: p ? p.sheetId : 0, columnCount: 10 };
    meta.sheets[SHEET_NAME] = info;
    await sheetUpdate_(`'${SHEET_NAME}'!A1:J1`, [LOG_HEADERS], "RAW");
    return info;
  }

  // --- Connect: find the existing spreadsheet or create it ---
  function detectTz_() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kuala_Lumpur"; } catch (e) { return "Asia/Kuala_Lumpur"; }
  }

  // Fallback lookup if the saved spreadsheet id is missing or no longer valid. With drive.file the
  // Drive list only shows files this app created/opened, so name + app property identifies our sheet.
  async function driveFindSheet_() {
    const queries = [
      "name = 'Badjet' and trashed = false and appProperties has { key='app' and value='budget-quest' }",
      "name = 'Budget Quest' and trashed = false and appProperties has { key='app' and value='budget-quest' }",
      "name = 'Badjet' and trashed = false",
      "name = 'Budget Quest' and trashed = false"
    ];
    for (let i = 0; i < queries.length; i++) {
      try {
        const res = await googleRequest(`${DRIVE_API}/files?q=${encodeURIComponent(queries[i])}&fields=files(id,name,appProperties)&pageSize=10&spaces=drive`);
        const f = ((res && res.files) || []).find(x => x.name === "Badjet" || x.name === "Budget Quest");
        if (f) return f.id;
      } catch (e) {
        if (e.code === "permission") continue;
        throw e;
      }
    }
    return "";
  }

  // --- Receipts: images in a visible "Badjet Receipts" folder in the user's Drive (Google mode) ---
  const RECEIPT_FOLDER_NAME = "Badjet Receipts";
  const RECEIPT_MAX_EDGE = 1600;
  let receiptsFolderId = "";

  // Creates/finds the visible receipts folder, tagged so it can be found again with drive.file.
  async function driveEnsureReceiptFolder_() {
    if (receiptsFolderId) {
      try { await googleRequest(`${DRIVE_API}/files/${encodeURIComponent(receiptsFolderId)}?fields=id,trashed`); return receiptsFolderId; }
      catch (e) { receiptsFolderId = ""; if (e.code !== "not_found" && e.code !== "permission") throw e; }
    }
    const q = "name = '" + RECEIPT_FOLDER_NAME + "' and mimeType = 'application/vnd.google-apps.folder' and trashed = false and appProperties has { key='app' and value='budget-quest' }";
    const res = await googleRequest(`${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=10&spaces=drive`);
    let f = ((res && res.files) || []).find(x => x.name === RECEIPT_FOLDER_NAME);
    if (!f) {
      f = await googleRequest(`${DRIVE_API}/files?fields=id,name`, {
        method: "POST", body: JSON.stringify({ name: RECEIPT_FOLDER_NAME, mimeType: "application/vnd.google-apps.folder", appProperties: { app: "budget-quest", kind: "receipts-folder" } })
      });
    }
    receiptsFolderId = f.id;
    return receiptsFolderId;
  }

  // Uploads a receipt file (compressed JPEG or original PDF) to the receipts folder and returns its Drive file id.
  async function driveUploadReceipt_(blob, filename, entryId) {
    const folderId = await driveEnsureReceiptFolder_();
    const meta = await googleRequest(`${DRIVE_API}/files?fields=id,name`, {
      method: "POST", body: JSON.stringify({
        name: filename || "receipt.jpg", parents: [folderId],
        appProperties: { app: "budget-quest", entryId: String(entryId || "") }
      })
    });
    await googleRequest(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(meta.id)}?uploadType=media&fields=id`, {
      method: "PATCH", body: blob, headers: { "Content-Type": blob.type || "image/jpeg" }
    });
    return meta.id;
  }

  // Fetches a receipt file (image or PDF) with the user's OAuth token (used for previews/viewer).
  async function driveGetReceiptBlob_(fileId) {
    if (!fileId) throw new ApiError("No receipt attached.", "not_found");
    let token;
    try { token = await gAuth.getToken(); } catch (e) { throw new ApiError("Google sign-in expired.", "reauth", 401); }
    let res;
    try {
      res = await fetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`, { headers: { Authorization: "Bearer " + token } });
    } catch (e) { throw new ApiError("Network error", "network"); }
    if (res.status === 401) { gAuth.clear(); throw new ApiError("Google sign-in expired.", "reauth", 401); }
    if (res.status === 404) throw new ApiError("Receipt not found in Drive.", "not_found", 404);
    if (!res.ok) throw new ApiError("Couldn't load the receipt.", "server", res.status);
    return await res.blob();
  }

  // Best-effort move to the Drive trash (used when an entry is deleted or a receipt replaced).
  async function driveTrashReceipt_(fileId) {
    if (!fileId) return;
    try {
      await googleRequest(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id`, { method: "PATCH", body: JSON.stringify({ trashed: true }) });
    } catch (e) { /* best effort: the entry itself was already changed/deleted */ }
  }

  // Creates the spreadsheet with the exact layout Code.gs produces: the two tabs, LOG_HEADERS in
  // Expense Log, and the seed Settings rows.
  async function createSpreadsheet_() {
    const tz = detectTz_();
    pendingSheetTz = tz;
    const body = {
      properties: { title: "Badjet", timeZone: tz },
      sheets: [
        { properties: { title: SHEET_NAME, gridProperties: { columnCount: 10 } } },
        { properties: { title: SETTINGS_SHEET, gridProperties: { frozenRowCount: 4, columnCount: 7 } } }
      ]
    };
    const res = await googleRequest(`${SHEETS_API}/spreadsheets`, { method: "POST", body: JSON.stringify(body) });
    const id = res.spreadsheetId;
    openingSheetId = id;
    metaCache = null;
    pendingSheetTz = (res.properties && res.properties.timeZone) || tz;
    await sheetUpdate_(`'${SHEET_NAME}'!A1:J1`, [LOG_HEADERS], "RAW");
    await writeSettingsSeed_();
    // Tag the file so a later sign-in can find it even if this browser's storage is cleared.
    try {
      await googleRequest(`${DRIVE_API}/files/${encodeURIComponent(id)}?fields=id,appProperties`, {
        method: "PATCH", body: JSON.stringify({ appProperties: { app: "budget-quest" } })
      });
    } catch (e) { /* saved id still works; the Drive name query is a fallback */ }
    return await sheetMeta_(true);
  }

  const googleBackend = {
    // Find by saved id -> Drive query -> create. Never creates a second sheet when one exists.
    async openOrCreate_() {
      let id = cfg && cfg.mode === "google" && cfg.spreadsheetId ? cfg.spreadsheetId : "";
      let meta = null;
      const gone = e => e.code === "not_found" || e.code === "permission"; // deleted, or belongs to another account
      if (id) {
        openingSheetId = id;
        try { meta = await sheetMeta_(true); }
        catch (e) {
          openingSheetId = "";
          if (!gone(e)) throw e;
        }
      }
      if (!meta) {
        id = await driveFindSheet_();
        if (id) {
          openingSheetId = id;
          try { meta = await sheetMeta_(true); }
          catch (e) {
            openingSheetId = "";
            if (!gone(e)) throw e;
          }
        }
      }
      let created = false;
      if (!meta) {
        meta = await createSpreadsheet_();
        id = meta.id;
        created = true;
      }
      const tz = meta.tz;
      openingSheetId = "";
      pendingSheetTz = tz;
      return { spreadsheetId: id, created: created, tz: tz };
    },

    // Same action names and response shapes as Code.gs API_ACTIONS.
    async call(action, args, timeoutMs) {
      const a = args || {};
      gTimeoutMs = timeoutMs || 25000;
      gRetry5xx = !(action === "appendExpenses" || action === "updateExpense" || action === "deleteExpense" || action === "deleteExpenseByEntryId" || action === "updateExpenses" || action === "deleteExpenses" || action === "saveSettings" || action === "saveList" || action === "deleteList");
      await googleEnsureUpgrades_();
      switch (action) {
        case "ping": await sheetMeta_(true); return { pong: true, time: new Date().toISOString() };
        case "bootstrap": return bootstrap_();
        case "getFormOptions": return getFormOptions_();
        case "getGameState": return getGameState_();
        case "getExpensesInRange": return getExpensesInRange_(a.start, a.end);
        case "searchExpenses": return searchExpenses_(a.query);
        case "appendExpenses": return appendExpensesImpl_(a);
        case "updateExpense": return updateExpense_(a);
        case "deleteExpense": return deleteExpense_(a);
        case "deleteExpenseByEntryId": return deleteExpenseByEntryId_(a);
        case "updateExpenses": return updateExpenses_(a);
        case "deleteExpenses": return deleteExpenses_(a);
        case "getSettings": return getSettings_();
        case "saveSettings": return saveSettings_(a);
        case "getLists": return getLists_();
        case "saveList": return saveList_(a);
        case "deleteList": return deleteList_(a);
        default: throw new ApiError("Unknown action", "bad_action");
      }
    }
  };

