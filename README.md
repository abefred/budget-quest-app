# Badjet (installable app)

By **Abe Luther** · MIT License (see `LICENSE`). Contributions are welcome under the
[Code of Conduct](CODE_OF_CONDUCT.md).

A static app. Host these files anywhere with HTTPS; the data stays in your own Google Drive.

There are two storage modes behind the same screens:

| | **Google mode** (new in v1.7.0) | **Apps Script mode** (original) |
|---|---|---|
| Setup | Tap **Sign in with Google (easiest)** | Paste an Apps Script web app URL + secret key |
| Server | None. The browser talks straight to Google Sheets/Drive with your own sign-in | Your Apps Script deployment (runs as you) |
| Data | A spreadsheet called **Budget Quest** that the app creates in your Drive, plus optional receipt photos in a **Budget Quest Receipts** folder | Your existing spreadsheet |
| Scope | `drive.file` only — the app can only see files it created (the spreadsheet and its receipts) | N/A |
| Token | 1-hour access token, kept in memory + `localStorage` until expiry (cleared on expiry/401/sign-out), never logged | Secret key stored in `localStorage` |

Nothing else changes: same Sheet layout, same game, same dashboard, same offline queue.

---

## 1. Google mode — one-time setup (get a `GOOGLE_CLIENT_ID`)

The OAuth client id lives in a local **`config.js`** file (not committed to Git). Copy `config.example.js`
to `config.js` and fill it in:

```js
window.BQ_CONFIG = { googleClientId: "YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com" };
```

`config.js` is listed in `.gitignore`, so your real client id stays out of the repository; it does still
ship when you upload the `budget-quest-app` folder to a static host. Each deployer uses their own client id.
If `config.js` is missing the app falls back to the placeholder and Google mode stays disabled with a
friendly message. There is **no client secret** anywhere — a browser app using Google Identity Services
only needs the client id.

1. Go to <https://console.cloud.google.com/> and create (or pick) a project, e.g. "Budget Quest".
2. **APIs & Services → Library**: enable **Google Sheets API** and **Google Drive API**.
3. **APIs & Services → OAuth consent screen**:
   - User type: **External** (if it is only for you, leave the app in **Testing** and add your own Google
     account under *Test users*; otherwise publish it).
   - App name: Budget Quest, your e-mail, developer contact e-mail. No scopes need to be added here —
     the only scope the app requests is `https://www.googleapis.com/auth/drive.file` (a non-sensitive scope).
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**.
   - **Authorised JavaScript origins**: add every origin you will open the app from, e.g.
     `https://your-site.example` and `http://127.0.0.1:8080` if you test locally.
     (Origin = scheme + host + port, no trailing slash and no path. `file://` is not supported.)
   - Authorised redirect URIs: not needed.
   - Create, then copy the **Client ID** (ends in `.apps.googleusercontent.com`).
5. Copy `config.example.js` to `config.js` and paste the client id into `googleClientId` there. Bump
   `APP_VERSION` in `js/core.js` and `VERSION` in `sw.js` if you changed anything else, and deploy the folder
   to a static host (upload the `budget-quest-app` folder directly, or connect the repo with that folder as
   the output directory — for a Git-based deploy, generate `config.js` in a build step or inject the id
   with a host setting, since it is gitignored).

If you later host the app on another domain (or your host gives you a new subdomain), add that origin to the
OAuth client's **Authorised JavaScript origins** too, otherwise Google refuses the sign-in popup with
`origin_mismatch`.

## 2. First run in Google mode

1. Open the app. The setup screen has one big **"Sign in with Google (easiest)"** button; a small
   *"I already use an Apps Script URL + key"* link underneath opens the Apps Script form if you need it.
2. Tap **Sign in with Google**. Google asks you to pick an account and consent to
   "See, edit, create and delete only the specific Google Drive files you use with this app" (`drive.file`).
3. On the first run the app creates a spreadsheet named **Budget Quest** in your Drive, with:
   - tab **Expense Log** — headers `Date`, `Category`, `Expense Item`, `Description`, `Payment Method`,
     `Amount (RM)`, `Old Payee`, `Logged At`, `Entry ID`, `Receipt File ID`;
   - tab **Settings** — income `0`, game start date = today, 19 generic starter items (rent, utilities, groceries…, all
     budgets 0) and 6 generic payment methods. Edit them in **Items & checklist**.
   The app opens on the Log tab; the top-bar status pill shows **✓ Synced** when the connection is live.
4. The spreadsheet id is saved in this browser (`localStorage` `bq.cfg`). On the next visit the app opens
   that id. If the saved id is missing (new phone, cleared storage) or the file is gone, it looks the file up
   in Drive by the name **Budget Quest** plus the app-created property `app=budget-quest` instead of creating
   a second spreadsheet; it only creates a new one if nothing is found.

### Settings page (⚙️ in the top bar)
Settings is its own page, opened with the **⚙️** button in the top bar (the back arrow returns to where you
were). It holds:
- **Connected account / mode** (Google mode shows "Google Drive (signed in on this device)" — with only the
  `drive.file` scope Google does not reveal your e-mail address to the app).
- **Open the Sheet in Google** — opens the spreadsheet in a new tab.
- **Test connection** — checks the token and the Sheet and explains problems in plain words
  (not signed in / session expired, sheet deleted or inaccessible, Google refused access, quota reached,
  offline, wrong URL/key in Apps Script mode).
- **Sign out** (Google mode, tap twice) — forgets the connection on this device and revokes the token.
  Entries still waiting to sync are kept on the device and flushed after signing in again.
- **Switch mode** — choose the other backend without losing the current connection until the new one succeeds.
- **Copy my Apps Script Sheet to Google Drive** (Apps Script mode only) — copies your Apps Script data into a
  Google-mode spreadsheet in your Drive and switches the app over. See section 5.
- **Disconnect** (Apps Script mode) — same idea for URL + key.
- **Items & checklist** — **Edit items & checklist** opens the same editor that Progress uses (below).

### Items & checklist editor (Progress → Edit)
The monthly checklist on the Progress tab is no longer set up by hand in the Sheet. Tap **Edit** on the
*Monthly checklist* card (or **+ Add monthly items** when the list is empty) to open the **Items & checklist** page;
**⚙️ → Edit items & checklist** opens it from Settings too. The Log form, Dashboard and Progress all read from the
same Settings data.

- **Monthly checklist** — items whose Type is **Fixed** or **Variable**. Tap one to edit its Type, Category, Expense
  Item name, monthly Budget or Due Day; **+ Add monthly item** adds another (Type Fixed by default). **Remove from
  checklist** (or picking Periodic / Everyday / Transfer) moves an item out of the checklist without deleting it.
- **Other items** — Periodic / Everyday / Transfer items, the same way (add, edit, delete).
- **Income, start date & payment methods** — edit monthly net income, the game start date, and add or remove
  payment methods.
- **Delete** asks for a second tap; changes stay on the device until you tap **Save changes**.
- **Warnings for risky changes** — deleting or renaming an item that has logged entries, moving an item into or
  out of the monthly checklist, changing the Type of an item with entries, changing a Due Day, or changing the game
  start date shows a short warning list; the button turns into **Save anyway** and a second tap saves. Past
  entries are never rewritten — a rename or delete leaves old entries with the old name (so they stop matching
  the item), and XP, badges, the monthly checklist and the Dashboard are recalculated from the new Settings.
- **Another device changed Settings first** — the save is refused with *"Settings were changed on another
  device. Reload them and try again."*, a **Reload** button appears, and your edits are not written.
- **Leaving with unsaved changes** — Back (or another tab) asks for a second tap to discard.
- Works in both Google mode and Apps Script mode. In Apps Script mode it needs the updated
  `budget-quest-app/Code.gs` (`getSettings` / `saveSettings` actions) pasted and deployed as a **New version**;
  until then the editor shows instructions instead of failing.

### How sign-in and tokens work
- Google Identity Services token model (`google.accounts.oauth2.initTokenClient`), scope
  `drive.file` only — **not** `spreadsheets` or `drive`.
- Access tokens last about **1 hour**. The token lives in memory and in `localStorage` until expiry (never
  logged) and is cleared when it expires, on a 401 or on sign-out, so a reload, pull-to-refresh, or closing
  and reopening the app keeps you signed in while the token is valid. When it has expired or is missing, a
  banner appears — *Google sign-in expired* with a **Sign in again** button. The first tap or key press
  anywhere after launch tries a quiet `prompt: "none"` refresh inside that gesture (reusing Google's active
  session without an account chooser when possible); tapping the banner opens the interactive popup with an
  empty prompt so a single signed-in account can re-authorise without the chooser. The app never requests a
  token automatically on page load or background sync (browsers block popups without a user gesture and show
  a "Pop-up blocked" bar).
- Entries saved while offline, or while the token is expired, stay in the offline queue (`bq.queue`) and are
  flushed as soon as a valid token is available. They are only removed from the queue after the API confirms
  them.
- API errors are handled explicitly: **401** → clear token, retry once, else re-auth banner;
  **403** → "Google refused access" or "quota limit was reached" depending on the reason; **404** → sheet
  deleted/missing; **429** → retried with exponential backoff (400 ms, 800 ms); **5xx** → retried with backoff
  for reads only (a write that failed with 5xx may already have been applied — it is left in the queue and the
  duplicate check below settles it on the next sync); network errors keep the entry queued.

## 3. Apps Script mode (unchanged)

### Apps Script (once)
1. Replace `Code.gs` with the new version — use **`budget-quest-app/Code.gs`** from this folder. It is the
   original `Code.gs` plus the read-only `exportAll` action used by the *Copy my Apps Script Sheet to Google
   Drive* button (section 5) and the `getSettings` / `saveSettings` actions used by the *Items & checklist* editor
   (section 2). **Delete `Index.html` and `Dashboard.html`** from the project. (The web app never
   loads this file — it is only there so you can copy it into the Apps Script editor. It holds no secrets, so
   hosting it with the site is harmless, but you can leave it out of the static host deploy if you prefer.)
   After pasting, deploy a **New version** (step 3) — the editor and the copy button both need the deployed
   code, not just the editor window.
2. Select `setupApiKey` in the editor, click Run, then open the execution log and copy the key.
3. Deploy > Manage deployments > edit (pencil) > **Execute as: Me**, **Who has access: Anyone**, Version: **New version** > Deploy.
4. Copy the Web app URL (ends in `/exec`).

Anyone can reach that URL, but every request needs the secret key, and there is no web page behind it.
To change the key later, run `rotateApiKey` and enter the new key in the app.

On your phone: open your site, tap the small **"I already use an Apps Script URL + key"** link under the
Google button, paste the URL and key. To skip typing, open a pairing link once:

    https://YOUR-SITE/#url=<API URL>&key=<KEY>

## 4. Hosting and updating
Upload the `budget-quest-app` folder to any static host with HTTPS (upload directly, or connect the repo with
that folder as the output directory).

After you change any file, bump `APP_VERSION` in `js/core.js` and `VERSION` in `sw.js` (e.g. `bq-v1.9.3`) so
phones pick up the new files. The service worker never caches or intercepts requests to `googleapis.com` or
`accounts.google.com` (or anything else off-origin); those always go straight to the network.

## 5. Sheet compatibility and "Copy my Apps Script Sheet to Google Drive"
Google mode creates the **same Sheet layout, byte-compatible** with the one Apps Script mode uses: same tab
names (`Expense Log`, `Settings`), same `LOG_HEADERS` in A1:J1, same Settings rows (B1 income, B2 game start
date, A3 note, row 4 headers incl. G4 "Payment Methods", items in rows 5–26, methods in G5:G10), same
column meanings, same data types (dates as dates, amounts as numbers, `Logged At` as a date-time stamped by
the phone, `Entry ID` in column I, `Receipt File ID` in column J). Opening an existing Apps Script spreadsheet in Google mode is also
recognised: the one-time upgrade routines from `Code.gs` (`migrateDescription_`, `ensureReceiptColumn_`,
`upgradeSettingsTransfer_`, `runUpgrades_`) are ported and run once, tracked in `localStorage` (`bq.gschema`) keyed by spreadsheet id.

### Copying your existing Apps Script data into Google mode

If you have been using Apps Script mode and want to move to Google mode, use the **"Copy my Apps Script Sheet
to Google Drive"** button on the Settings page (⚙️ in the top bar) while you are in Apps Script mode. It replaces the manual
copy that was out of scope before.

**One-time prerequisite:** in the Apps Script editor, replace `Code.gs` with the updated copy shipped in
this folder (`budget-quest-app/Code.gs` — the original file plus the read-only `exportAll` action and the
`getSettings` / `saveSettings` actions for the Items & checklist editor), then
**Deploy → Manage deployments → Edit → Version: New version → Deploy**. If the deployment does not have the
new action yet, the button stops and tells you to do this; nothing is changed. (The same deployment is what
lets the Items & checklist editor work in Apps Script mode.)

What happens when you tap the button (one tap; the Google popup is the confirmation):

1. Google sign-in opens for the `drive.file` scope (the same sign-in as Google mode); the token stays in
   memory only. Anything still waiting in the offline queue is synced to the old Sheet first.
2. The app reads the old Sheet through your Apps Script URL with the read-only `exportAll` action — it
   never writes to the old Sheet.
3. It finds the existing **Budget Quest** spreadsheet in your Drive (by its saved id or the
   `app=budget-quest` Drive tag) or creates a new one, exactly as the first Google-mode sign-in does.
4. Your **Settings** are written over the target's Settings tab: income, game start date, every item
   (type, category, item, budget, due day) and the payment methods list. Any extra rows that were in the
   target Settings tab are cleared.
5. Every `Expense Log` row is appended with its original values, including **Entry ID**, **Logged At** and
   **Old Payee** (descriptions that look like formulas such as `=SUM(A1)` are stored as plain text). Rows the
   target already has (same Entry ID) are skipped, so you can run the copy again at any time and an
   interrupted copy resumes where it stopped. Rows saved before Entry IDs existed get a stable `imp-…` id
   derived from their row position and contents. Rows missing a valid date, category, item or amount are
   skipped and counted in the summary.
6. The app reloads its data from the new Sheet through Google mode, and only if that succeeds saves the
   Google connection and switches this browser to Google mode. You stay in Apps Script mode if anything
   fails.

The old Sheet is **not deleted or modified** — it remains your backup. The two Sheets are not linked
afterwards: new entries go only to the Google Drive Sheet. If you already have data in the Google-mode
spreadsheet, the copy keeps those rows (it appends) and replaces its Settings with the old Sheet's values;
rows that were already copied are not duplicated.

## 6. Known limits
- **Hourly re-auth.** The token model has no refresh token. The access token lasts about **1 hour** and
  survives reloads and closing/reopening the app until it expires; after that the first tap/key press tries
  a quiet refresh, and if Google needs interaction you tap *Sign in again* (a user gesture is required for
  the popup). Truly indefinite sign-in would need the OAuth authorization-code flow with a refresh token
  and a small token-broker endpoint. Saving entries never blocks on this: they go to the offline queue and
  sync after you sign in again.
- **No cross-device lock.** There is no server and no `LockService` in Google mode. Appends are atomic on
  Google's side and duplicate-protected by `Entry ID`, so two devices adding entries at the same moment is
  safe. Edits and deletes (single and bulk) use a fresh read-before-write check (`rowMatches_`): if another
  device changed or moved the row in between, the second device's edit/delete is **refused** with *"This entry
  changed or moved in the Sheet. Refresh the page and try again."* and its optimistic change is rolled back
  (a bulk edit skips and reports the stale rows and applies the rest). Two devices
  writing the same row in the exact same instant can still race and the later write wins. The duplicate-id
  check has the same tiny race window for the *same* entry id sent twice within milliseconds. The Items &
  checklist editor uses the same read-before-write check: if another device changed Settings since the editor was
  opened, the save is refused with *"Settings were changed on another device. Reload them and try again."*
  (one `values:batchUpdate` writes the whole Settings block; two devices saving in the exact same instant can
  still race and the later write wins). In Apps Script mode the deployment's `LockService` lock serialises
  Settings saves.
- **Account e-mail is not shown.** With only `drive.file` Google does not tell the app which account is signed
  in; Settings shows "Google Drive (signed in on this device)".
- **Origin-bound client id.** The OAuth client id only works on the origins you registered (your static host URL).
- **Drive lookup needs a permission grant.** After clearing site data, the app can only find an existing
  spreadsheet again after you sign in and grant `drive.file` (Google's Drive list with `drive.file` only shows
  files this app created/opened; the app tags its file `app=budget-quest` to find it).
- **Schema-upgrade flag is per-browser.** `bq.gschema` (spreadsheet id → schema version) lives in
  `localStorage`; the upgrade routines themselves are idempotent, so a new browser re-checking them is harmless.
- **Sheet time zone** is detected from the browser when the Sheet is created and read back from the Sheet on
  every connection; date strings are formatted in the Sheet's time zone.
- Apps Script mode still works exactly as before; you can switch between modes at any time.

## 7. Privacy
Shown in the app on the setup screen and in Settings:

> Your data stays in your own Google Drive. This app has no server and cannot see your data. It can only access the file it created.

The full privacy policy is a standalone page at `privacy.html` (linked from the setup screen and Settings).
Use `https://<your-site>/privacy.html` as the privacy policy URL for Google OAuth verification.

No server, no database, no analytics. No broader Google scopes. The service worker does not cache Google API
or sign-in traffic.

## 8. Tests
The browser test suite lives in the sibling folder `../budget-quest-tests` (not deployed). It runs the real
`budget-quest-app` files over `http://127.0.0.1` in Playwright Chromium with a fake Google backend
(Sheets + Drive REST + OAuth token endpoint + GIS shim, including token expiry 401s and failed writes), a fake
Apps Script endpoint, the untouched `../Code.gs` loaded in a Node `vm` as the parity reference, and the
shipped `budget-quest-app/Code.gs` settings functions run in a Node `vm` against an in-memory Sheet.

```
cd ../budget-quest-tests
npm install          # installs playwright (uses your installed Chrome/Edge, or run: npx playwright install chromium)
npm test             # node run-tests.js
```

Receipt OCR parser fixtures and Paw Derby odds/settlement helpers live in this repo and run directly in
Node (no browser needed):

```
node tests/receipt-parse.test.cjs
node tests/mcoicop.test.cjs
node tests/derby.test.cjs
node tests/backend-bulk.test.cjs
```

Each fixture is raw OCR text in `tests/receipts/*.txt` with expected fields in `tests/receipt-parse.test.cjs`;
to add a new receipt edge case, save its OCR text as a fixture and add an entry to the `CASES` list.
The MCOICOP taxonomy (`js/receipts/mcoicop-data.js`) is generated from the DOSM dictionary (CC BY 4.0) with
`node tools/build-mcoicop.mjs` (or pass a local CSV path); `js/receipts/mcoicop-map.js` holds the hand-curated
category/item/merchant keyword rules used by the receipt scanner.
`tests/backend-bulk.test.cjs` loads the shipped `Code.gs` in a Node `vm` with an in-memory Sheet and exercises
the bulk `updateExpenses` / `deleteExpenses` actions (per-row stale refusal, bottom-up deletes, Old Payee preserved).

What it covers: first-run creation of the Sheet (exact tabs/headers/seed rows), reconnect without duplicates
(saved id and Drive lookup), add/edit/delete, duplicate id not inserted twice after a lost append response,
stale update/delete refused with `STALE_MSG` and rolled back, token expiry with offline queue flushing after
re-auth, transparent silent refresh, search parity with `searchRows_` (month names, AND terms, 100 cap),
game state parity with `computeGame_` on a fixed dataset, dashboard parity between Google mode and Apps Script
mode, "Test connection" error messages + 429/5xx retry, mode switching, legacy-sheet upgrades, copying an
Apps Script Sheet to Google Drive (Settings, rows, Entry IDs, Logged At, Old Payee, old Sheet untouched,
rerun skips, missing `exportAll` explained), the Items & checklist editor in both modes (edit, add, rename,
two-tap delete, warning lists + Save anyway, Remove from checklist, income / start date / payment methods,
Settings Sheet writes, game recalculation, Log draft kept with removed items/methods cleared, stale Settings +
Reload, second-tap Back to discard, Apps Script old-deployment instructions, Progress empty state + Add monthly
items), the real `getSettings` / `saveSettings` code from the shipped `Code.gs` (validation, usage
counts, stale refusal without writing, B1/B2 and A5:G rewrite with removed rows cleared, Expense Log
untouched), token-never-persisted/logged checks, 360 px layout overflow,
and static checks (single client id, `drive.file` only, no client secret, service worker bypass, updated
`budget-quest-app/Code.gs` ships the read-only `exportAll` action and the `getSettings` / `saveSettings`
actions while the reference `../Code.gs` is untouched).

Not verifiable without a real Google account: the real Google consent screen and popup, real GIS
`requestAccessToken` / silent-refresh behaviour (including popup blockers and third-party storage rules),
real Sheets/Drive CORS and quota responses, real Sheets date/time-zone parsing, real static-host origin matching
in the OAuth client, and real `drive.file` visibility rules in a user's Drive. The first run with real Google
credentials should be done by you once after deploying.

## Version notes
### v2.8.15 – Planner: un-logging also unticks "already bought"
- Un-log now returns the item to the open list as an unticked row (checked/paidDate cleared, amount/category/method/note kept, tracked stays on). It lands in its usual section (To buy / To pack / Outstanding / Open) showing "Est. budget", where tap-to-edit and swipe Edit/Delete work like any other item; ticking it again moves it to Ready to log with the amount filled in.
- The Edit item form opens with **Already bought / Already repaid OFF**, so fixing the name/category/note and saving never logs anything by itself — logging stays an explicit tick + Save to Badjet.
- The same applies when an expense is deleted from Badjet (Entries/Search/pending): the linked Planner item un-logs back to its open, unticked state. Modal and toast wording updated to the list's open section name.

### v2.8.14 – Planner: Un-log a logged item
- Swipe-left tray on a **Logged** item now shows **Un-log** (amber, undo icon) beside Delete. Un-logging puts the item back in **Ready to log** (checked, amount/category/method kept) so it can be edited, re-logged or removed deliberately.
- A logged item linked to a Badjet entry confirms first: **Un-log & delete expense** deletes the linked entry (same `deleteExpenseByEntryId` action; an unsent queued entry is dropped from the queue), then un-logs the item and refreshes the Dashboard/game/search. Cancel leaves everything as it was.
- Logged items with no linked entry ("Just mark repaid" / legacy rows) un-log immediately with a toast — there is no expense to delete.
- Un-log uses the same confirm dialog as logged Delete (title/body/buttons swap; "Remove from list only" hides in un-log mode).

### v2.8.13 – Planner: quieter, calmer sync
- Planner autosave no longer flashes the global "Syncing…" pill/load bar: `api()` takes a `quiet` option that skips the in-flight counter, and `saveList` / `deleteList` / `getLists` calls from the Planner use it (background list autosave, not a user-submitted expense).
- List saves now wait for a ~1.2 s pause in editing (was 250 ms) before going out, so a burst of ticks/edits collapses into one request. Pending edits are still persisted locally, and a hidden/closed page flushes them immediately (`pagehide` / `visibilitychange`).
- Fixed two sync-queue races: a save in flight is now removed by identity (`pending.filter(p => p !== op)`) so an edit made while the request was running is not dropped by `shift()`, and a sync requested while one is busy is queued and re-run afterwards instead of being ignored. A pull already in flight also counts for an explicit refresh instead of pulling twice.
- Opening the Planner tab no longer calls `getLists` every time: the tab-open pull is now `"auto"` and reuses a pull younger than 60 s (boot and manual refresh still force one), and an unchanged pull result skips the re-render.
- Typing in a Ready-to-log tray amount no longer re-renders the whole editor on every keystroke (which could drop the caret); the total and Save button label update live while the amount is silently saved through the normal debounce, and an empty/invalid value is restored on blur/change.

### v2.8.12 – Planner ↔ Expense delete stays in sync
- Deleting an expense entry (Entries list swipe Delete, Edit → Delete, bulk Delete, or removing a pending/unsynced entry) now un-logs any Planner item that was logged from it: the item leaves the Logged section and returns to the Ready-to-log tray (checked, amount kept) so it no longer claims "Logged" for a deleted entry, and can be re-logged or deleted on purpose. A toast names the item and list when that happens; the expense Undo window still means a true undo (un-logging happens only when the delete commits).
- Swipe Delete on a **logged** Planner item that is linked to a Badjet entry now asks first: **Remove from list only** (the expense stays in Badjet) or **Remove & delete expense** (removes the item and deletes its linked entry; unsent queued entries are dropped from the offline queue instead). Cancel closes without changing anything. Logged items with no linked entry and plain/unlogged items keep their existing one-tap delete.
- Dashboard/search rows now include the Entry ID (column I) in Apps Script mode too, and both backends gained a `deleteExpenseByEntryId` action (idempotent: an entry that's already gone returns `deleted: false`) for deleting by the Planner's linked Entry ID rather than a sheet row number.
- `tests/backend-bulk.test.cjs` covers `deleteExpenseByEntryId` and the Entry ID returned by `getExpensesInRange`.

### v2.8.11 – Planner: calmer item checkbox, slightly larger section folder icon
- Checklist item checkboxes shrink to 16px (new `--checkbox-size-item` token) with a softer neon glow and smaller tick, so they don't fill most of the slimmer row height. Tap area stays enlarged via the existing `::after` hit zone.
- The section header's monochrome folder icon grows from 16px to 18px to sit better against the rows.

### v2.8.10 – Planner: lighter item rows under section headers
- Checklist item rows are dialled down so they no longer outweigh the slim monochrome section folder icon: name 14px semibold (was 15px bold), row vertical padding 8px (was 12px), and the round item icon tile 30px (was 34px). Row height is now ~47px with the same tap/swipe area.

### v2.8.9 – Planner fix: section rows rebuilt after collapse/expand animation
- After the section collapse or expand animation finishes, the open list re-renders its rows from scratch instead of keeping the temporarily moved nodes, so item rows always come back at their normal size/spacing (also while a section contained the Edit item form).

### v2.8.8 – Planner polish: SVG section icon, filled High star, header breathing room
- Manual section headers (Flight, Clothing, Essential…) use a monochrome inline SVG folder in the accent cyan instead of the yellow 🗂️ emoji, matching the style guide's chrome-icon rule.
- The High priority toggle's star fills solid amber when selected, matching the ★ shown on high-priority item rows.
- Top bar gets a few extra pixels of top padding and a slightly wider gap between the status pill and refresh/gear buttons on narrow phones.
- Add item's helper text already updates dynamically when Log to Badjet is toggled on (shows the amount guidance and reveals the RM/Category fields).

### v2.8.7 – Planner fix: Edit list ✕ saves back to the expanded list
- In Edit list mode, the header ✕ (Save list) saves changes and returns to the open expanded list view again, instead of collapsing the whole list panel back to the main Planner page. The view-mode up-chevron still collapses the panel as before.

### v2.8.6 – Planner: smooth section collapse/expand
- Tapping a section header inside an open list now slides its item rows closed (~190ms) or open (~220ms) as one clipped block instead of snapping, with the header chevron rotating at the same time. Long sections fold smoothly; the state is saved the same way and reduced-motion users still get the instant toggle.

### v2.8.5 – Planner: collapse arrow + expand/collapse animation
- The list panel's view-mode close ✕ is now an up chevron (collapse), matching what the button does. Edit list mode keeps ✕ as save & close back to the expanded list view.
- Opening a list card animates the panel growing from the card's height to its full height (~220ms); collapsing shrinks the panel back to the card height (~190ms) before the card fades back in. Inner content clips rather than squashes during the motion, and reduced-motion users get the instant version. Animations only run on open/close transitions, not on re-renders while a list is open.

### v2.8.4 – Planner: Edit item scrolls into view
- Opening Edit item now scrolls the panel into the visible area below the top bar, so items near the bottom of a long list no longer open half-cut-off at the bottom edge. Short panels are centred; panels taller than the screen align their header just under the top bar.
- Saving, closing or deleting the edit brings the edited row back into view (if it still exists).

### v2.8.3 – Planner: compact Edit item panel
- Edit item now reads header → Name → Note → one meta row (Section chip, High priority, Log to Badjet) → hint, matching the mockup. Section keeps typing/suggestions with a chevron hint that swaps to the ✕ clear when filled.
- When Log to Badjet is on, the Category tiles, RM amount (+ Pay with when bought) and Already bought toggle appear directly under the meta row, above the hint. The off-state hint is the compact "Tick to complete • Tap Log to Badjet" line; lists that never log show "Tick to complete".
- Log to Badjet's pressed state now tints its tag icon with the accent colour so on/off is obvious.

### v2.8.2 – Planner: no strikeout on done rows; quick-clear ✕ on Edit item fields
- Done Planner item rows keep their quiet success tint but the item name is no longer struck through.
- Edit item's keyboard fields (Name, Note, Section) show a small ✕ clear button while they have text; tapping it empties the field and keeps focus/keyboard in place.

### v2.8.1 – Planner: "Log to Badjet" toggle moved to the bottom of the form
- Add item: the toggle now sits in the bottom row beside **Add item**; the log fields (RM amount, Category, Pay with), hint and Already bought row appear just above it when switched on. Plain checklist fields (name, note, section, priority) come first.
- Edit item: the toggle is now the last control at the bottom of the form, below the hint (with the expense fields, Already bought and hint above it when on).

### v2.8.0 – Planner: explicit per-item "Log to Badjet" toggle (plain checklist by default)
- Items now carry an explicit **Tracked** flag. In Shopping/Wishlist/Packing/Hutang/List forms, the Add item and Edit item composers start as a **plain checklist item** (Name, Note, Section, Priority only — no amount, category or Already-bought fields). Tapping **Log to Badjet** reveals the RM amount (+ Category for expense lists, Pay with / Already bought when relevant) and turns the item into a tracked purchase/income; toggling it off clears the expense fields while keeping the item's done/open state.
- Behaviour: untracked items tick straight into the inline Done part of their section and never touch the tray/Badjet. Tracked items tick into **Ready-to-log** and are saved to Badjet from the tray; tracked items added without an estimate show a "Log to Badjet" status and, once ticked, stay in the tray with a blank amount — Save to Badjet asks for the missing amount before posting. To-do / Grudge lists have no toggle at all: no amount fields in Add or Edit; they are pure checklists.
- **Schema:** `List Items` gains a **Tracked** column (`Y`/`N`) in `Code.gs` and `js/google/google-sheet.js`; existing tabs auto-widen, and legacy rows with a blank cell infer tracked = priced (`amount > 0`) or already logged, matching the previous behaviour. Google mode updates with the deploy; Apps Script mode needs the updated `Code.gs` pasted and redeployed.

### v2.7.6 – Planner Edit item: done checklist tasks are no longer treated as "Already bought"
- Editing a checked item with **no amount** (a done checklist task on Shopping/Packing/Wishlist/Hutang) now opens with **Already bought / Already repaid OFF**, hides the Pay with select, and shows "Done task — stays a checklist item and won't be logged to Badjet." instead of the "saved to Badjet as an expense" hint.
- Saving it unchanged keeps it checked/done in its section — nothing is queued or logged to Badjet. Entering an amount with the toggle off turns it into an open estimated-budget item; toggling **Already bought** on (with an amount) still logs it immediately as before. Checked items with an amount (Ready to log) keep the toggle ON as before.

### v2.7.5 – Planner: done tasks stay inside their section; Group by category hidden for now
- **Inline done tasks:** the separate global **Done** block is gone. Done tasks now stay inside their section (manual Section or category grouping), rendered right after that section's open items with a quiet success tint (green-tinted row/icon, green struck-through name, green **Done** / **Packed** / **Repaid** status). Lists without sections show open tasks then done tasks below them the same way.
- Section headers show an open/total count while a section has done items (e.g. `1/3`); a section with only done items stays in place and shows `0/n`. Unticking returns the item to the open part of the same section (priority order applies); ticking moves it into the done part. Done rows are not draggable (they never break the open-then-done split), tap-to-edit / swipe actions / section collapse still work, and row drag, section drag and cross-section drops now persist the full task order so done rows travel with their section. Ready-to-log tray and Logged blocks are unchanged.
- **Group by category hidden from the UI for now:** the chip is no longer shown and any saved `groupByCat` preference is ignored, so Planner groups by manual Section only. The category-grouping logic (and collapse key handling) stays in `planner.js` behind `SHOW_GROUP_BY_CATEGORY = false` for re-enabling later.

### v2.7.4 – Planner New list: pick a color when creating
- The **New list** panel now shows the same 7 pastel color swatches (None, Mint, Sky, Lilac, Peach, Butter, Rose) under the date chip. Selecting one keeps it on the draft (survives icon/date edits) and previews the accent bar + tinted icon right in the composer; **Create list** saves `color` on the new list so it syncs through the existing Color column. Reopening New list starts with no color.

### v2.7.3 – Planner list Edit: two-tap Delete list
- The **Delete list** trash button beside Save & close in list Edit mode now uses the same two-tap confirm as Edit item / Expense edit instead of an immediate delete or blocking prompt: first tap arms it (solid red **Tap again** pill, aria-label/title updated) and nothing is deleted; second tap deletes the list. Deleting a list still never touches its logged Badjet entries.

### v2.7.2 – Planner Edit item: two-tap delete confirmation
- The trash button in the Edit item header (next to the Save ✕) now uses the same two-tap confirm as the Expense edit Delete button: the first tap arms it (solid red button expands to show **Tap again**, aria-label/title update) without deleting; the second tap removes the item. In neon it gets a red glow so the armed state is obvious.
- Swipe-tray **Delete** and the Ready-to-log tray remove button remain one-tap (the swipe itself is the first deliberate action).

### v2.7.1 – Badjet Planner: collapsible sections, drag sections, move items between sections
- **In-list section headers are buttons now:** tap a section header (manual sections like Breakfast/Party, or category groups) to collapse/expand the rows under it. A chevron shows the state (▾ open / ▸ collapsed), and collapse state is remembered per device in `bq.plannerUi` keyed by list + mode + section (`sectionCollapsed`), separately for manual sections and Group-by-category mode. Collapsing a section that holds the inline item editor closes that editor; rows stay in the DOM hidden so drag targets/order remain intact.
- **Drag a whole section:** long-press (~0.42 s) a section header (grip ⠿ shown when there are 2+ sections) and drag up/down to reorder sections as a unit — the header and all its rows travel together (shown as a floating header ghost, source dimmed). Works over another section's header or its rows and for collapsed sections; dropping inside your own section is a no-op. The new section order is saved by writing the open items' array order, so no schema change.
- **Drag items between sections:** dragging an item row onto another section (a row, or a header — including collapsed/empty ones) moves it there — manual mode reassigns the item's **Section** field, Group-by-category mode reassigns its **Category** (dropping into Uncategorized clears it). Hovering a collapsed section header hides the dragged row until dropped. Within a section, rows still reorder only inside their priority tier (★ High vs normal).
- Header long-presses suppress text selection/highlighting; quick taps still toggle collapse.

### v2.7.0 – Badjet Planner: grouping, pastel list colors and high-priority flag
- **Main Planner page groups lists by kind** (Shopping, Wishlist, Packing, To-do, Hutang, Grudge, List) under cheqmark-style collapsible headers (small icon + uppercase label + count + chevron). Collapse state is remembered per device (`bq.plannerUi`); collapsing a group containing the open list closes that editor first.
- **In-list grouping:** items gain an optional **Section** field in the Add item and Edit item forms (with suggestions from the list's existing sections). The Open section renders named groups (ungrouped items first, then sections in order of first appearance) with icon + uppercase label + count + rule headers. Priced lists (Shopping, Wishlist, Packing, List) also get a one-tap **Group by category** chip that sections the Open list by each item's Category instead (with a persisted per-list toggle).
- **Pastel list colors:** Edit list now shows 7 swatches (None, Mint, Sky, Lilac, Peach, Butter, Rose). The token is stored on the list (`color`) and drawn as a soft accent bar on the list row / open list panel plus a tinted icon chip — no full background wash, works in dark/light and neon themes.
- **High priority:** Add/Edit item has a star **High** toggle; flagged items show a gold ★ before their name and sort to the top of their section (stable, so manual order is kept within the same tier). Long-press drag reorder is restricted to the same section and priority tier so items never snap back.
- **Schema:** `Lists` gains a **Color** column and `List Items` gains a **Priority** column in `Code.gs` and the Google-mode port (`js/google/google-sheet.js`). Existing tabs are auto-widened/relabelled on first read. Google mode updates automatically with this deploy; **Apps Script deployments must paste the updated `Code.gs` and redeploy** for colors/priority to persist.

### v2.6.4 – Entries rows: remove the › chevron
- Editable entry rows in the Dashboard Entries list and Search results no longer render the trailing `›` chevron (the Pending-row remove `✕` is unchanged). Tapping or swiping the row still opens Edit.

### v2.6.3 – Swipe Edit/Delete tray is now universal: Entries list + Search results too
- Every editable entry row (`txRowHtml`: Dashboard **Entries** list and **Search results**) now uses the same swipe-left reveal tray as Planner items — **Edit** (neutral chip) and danger-red **Delete** — with tap-to-edit still working as before. The row and tray slide side by side on a track, so income tints and card backgrounds stay untouched.
- Tray **Delete** runs the existing optimistic delete (entry disappears at once, Sheet write after 5 s, **Undo** toast restores it) — no extra confirmation prompt. Pending "waiting to sync" rows keep their tap-again remove, and Search multi-select (bulk) mode disables swipe so row taps still pick rows.
- Entry-row touches are added to the global tab-swipe block list (`swipeBlocked`, `.tx-swipe`) so swiping an entry on the Dashboard no longer flips the bottom tabs; the tray also closes when the list re-renders, when scrolling, or when tapping elsewhere.

### v2.6.2 – Badjet Planner: list edit-mode header tidy + no redundant row icons
- List Edit mode header now has the icon picker on the left and the danger **Delete list** trash button to the left of the **Save & close** ✕ on the right. The title input moved down to the second row and shares one line with the date chip beside it (title flexes, date stays compact; no overflow at 360 px).
- Edit mode no longer draws per-row pencil/trash icons on item rows — tap-to-edit and the swipe-left Edit/Delete tray cover those actions. The Ready-to-log tray keeps its Edit-mode remove button since tray rows aren't swipeable.

### v2.6.1 – Reward popup no longer covers the Log form
- The XP / streak reward banner (`showReward` toast) now docks just under the sticky top bar (top-anchored) instead of floating above the Log dock, so it no longer overlaps the amount field, category suggestions or other inputs while you're logging entries. It stays click-through (`pointer-events: none`) and slides in from the top under the top bar.
- Other toasts keep their bottom placement (including the tappable Undo toasts).

### v2.6.0 – Badjet Planner: swipe actions, tap-to-edit and drag reorder
- Planner item rows are now wrapped in a swipe surface: swipe left reveals an **Edit** button and a solid danger-red **Delete** button in a tray under the row (logged history rows show Delete only). One row open at a time; tapping elsewhere or scrolling closes it. Swiping right slides the tray back. The open list editor now owns horizontal swipes, so the app's tab swipe only runs on the main Planner list page.
- Tapping the row body (checkbox and other controls excluded) opens the item's inline editor directly. **Item Delete no longer asks for a confirmation** — the swipe + deliberate red button is the confirmation; deleting a whole list still prompts.
- Hold-and-drag an **Open** section row (420 ms long-press, haptic tick) to reorder it vertically within the section, with a floating ghost and edge auto-scroll; the new order is saved through the existing item position column. Drag works with mouse too, and desktop can mouse-drag a row left to reveal the tray.
- Edit-mode row pencils/trash and all existing behaviours are unchanged.

### v2.5.9 – Badjet Planner: tidy edit-mode item rows
- In Edit mode the per-row pencil/trash actions now stack in the right-hand column under the amount/status instead of sitting beside it, so item names and notes keep their width and no longer wrap or truncate on phones.
- Rows with no amount keep the actions alone at the right edge; non-edit rows are unchanged.

### v2.5.8 – Badjet Planner: item rows match the Dashboard Entries style
- Planner item rows are now flat Entries-style rows with dividers inside each section, a 34px round category icon (falls back to the list icon), a bold 15px title, a muted category · payment meta line, the note as its own one-line remark, and a right-aligned bold amount with a compact status label (Ready to log / Logged / Est. budget).
- Open items with an estimated amount show the amount muted with Est. budget / Est. amount underneath, matching pending entries; checkbox, edit pencil/trash, inline item editor and logging logic are unchanged.
- In neon, item rows stay flat like Dashboard entries inside the chamfered Planner HUD panel instead of drawing a cut-corner card per item.

### v2.5.7 – Badjet Planner: Add item no longer auto-focuses the name input
- Opening the Add item composer and submitting a new item no longer focus the name field, so the phone keyboard stays down until you tap a field.

### v2.5.6 – Badjet Planner: close ✕ buttons get their border back
- Planner close/save ✕ buttons in list, add-item and edit-item headers use the bordered ghost chip again so they stand out; edit pencils stay borderless, and the clear-title ✕ inside the title input stays borderless.

### v2.5.5 – Badjet Planner: clear-title ✕ stays borderless
- The ✕ inside the list title input no longer shows a hover/tap background or border in classic or neon themes; only its color changes.

### v2.5.4 – Badjet Planner: edit item uses swipable category tiles, compact amount and save-on-close
- Edit item layout is now name → swipeable category icon tiles (same `cat-icon` tiles used in Edit expense) → note → compact amount input without the calculator button.
- “Already bought / Already repaid” is a pill toggle button in Edit item; toggling it reveals the **Pay with** select beside the amount, and the amount switches between estimated budget and actual paid.
- Removed the Edit item Save changes button: the header **✕ button now saves** (validating the item name with the red outline + “Item name is required.” toast), with a trash button beside it to delete the item from the edit view.

### v2.5.3 – Badjet Planner: lighter edit controls and save-on-close
- Entering list Edit mode or editing an item no longer auto-focuses the text input, so the phone keyboard stays down until you tap a field.
- Planner list Edit is now an icon-only pencil matching the item pencil; edit pencils and close ✕ controls in list headers, add-item and edit-item forms are borderless ghost icons, with edit/delete actions grouped to keep header spacing tight.
- Item removal buttons in rows and the Ready-to-log tray now use the trash icon instead of ✕.
- Removed the separate Done button from list edit mode: the header ✕ now saves and closes the edit header, and empty list/item names show the same red field outline + error toast as the expense form instead of closing or silently refocusing.

### v2.5.2 – Badjet Planner: edit existing items, Pay with only when bought, estimated budgets
- Existing open/done Planner items can now be edited from Edit mode (pencil button): name, amount, category, note, Payment ("Pay with") and an **Already bought / Already repaid** toggle that reveals Pay with and saves + logs the item to Badjet in one step.
- Add item and Edit item forms hide **Pay with** until the item is toggled bought/repaid, since a payment method only applies to an actual purchase or repayment. Amounts on unbought items are labelled **Est. budget** (Est. amount for Hutang) in the form hint and item badge.
- Ready-to-log tray rows now show a per-item **Pay with** selector alongside the editable amount, and the tray rows wrap into name + controls so the method and amount fit on phone widths.

### v2.5.1 – Badjet Planner: primary buttons match the app-wide neon style
- Planner’s full-size primary buttons (New list, Create list, Add item, Save to Badjet) now use the same `.btn.primary` neon recipe as Spend on Badjet and Play Paw Derby on Win: navy→indigo→teal gradient, translucent cyan border, 12px radius, 16px/700 text, 13×16 padding and the layered dark shadow.
- Compact Done keeps the same primary colors at 36px/12px with Planner’s 10px control radius; hover no longer washes out primary buttons.

### v2.5.0 – Badjet Planner: neon HUD styling consistent with the rest of the app
- Planner now uses the app's neon cyberpunk language end to end: “Your lists” sits above chamfered HUD cards with the cyan→violet→pink rim and glow; collapsed lists, the inline editor, Add item composer, item rows and Ready-to-log tray are matching cut-corner panels with dark navy fills.
- Header controls follow the neon theme: gradient-rimmed emoji/icon tiles, neon chip icon buttons, pink-outlined delete, and blue-gradient glowing primary buttons (New list, Done, Add item, Save to Badjet).
- Inputs, selects, amount box and date chip use 44px rounded dark controls with cyan borders/glow; checkboxes are larger rounded squares with bright cyan outlines; tags are outlined dark badges with cyan text; progress bars use the cyan→pink gradient.
- Neon sizing overrides use Planner radius/control tokens; classic theme keeps the flat styleguide look. Verified in dark and light neon themes at phone width.

### v2.4.1 – Badjet Planner: restore neon chamfered HUD card
- Restored the neon theme's signature chamfered Planner card with the cyan→violet→pink rim (matching Badjet / Home / Win) while keeping the clean flat inner editor/rows so there is no double-outline clutter.
- Classic theme keeps the flat rounded Planner card.

### v2.4.0 – Badjet Planner: UI styleguide pass (tokens, primitives, SVG chrome)
- Added `css/variables.css` (Planner design tokens, light + dark) and `UI_STYLEGUIDE.md` (the five UI rules: token lock, shared primitives, single SVG icon grammar, layout rhythm, pre-done audit).
- Planner UI rebuilt on the shared primitives: `.btn`/`.btn--primary`/`.btn--ghost`/`.btn--danger`/`.btn--sm`/`.btn--icon`, `.field`, `.badge`, `.checkbox`; locked radii (card 10, control 6, badge 6, checkbox 4) and 40/32px control heights.
- Chrome icons (add, edit, close, clear, calendar, delete, check, calculator, empty state) are inline monochrome SVGs; the user-picked list emoji stays as content in a neutral token tile.
- Cleaner hierarchy: flat rounded cards in place of chamfered/neon double outlines, neutral list rows/tags (no mixed pink/purple accents), solid teal primary buttons instead of gradient pills, accessible placeholder contrast, teal focus rings, and a styled 18px checkbox.
- Add item composer: breathing room under NEW ITEM, matching 40px amount/category/payment controls in a 3-column grid with custom SVG select chevrons, clean footer with the paid checkbox and Add item button.
- View header groups the title with its date (SVG calendar) directly under it; Edit mode uses two aligned rows (title row, date/delete/Done row); item rows are compact with consistent padding; progress uses native `<progress>` (no inline styles).
- Add item composer and list rows verified at phone width in dark and light themes.

### v2.3.9 – Badjet Planner: consistent spacing scale in the list editor
- Pass over the inline editor layout (guided by the bundled design skill, no external sites): one spacing scale — 14px editor padding, 12px between blocks, 6px between rows inside a section group, 10–12px composer padding, uniform 40–42px control heights. Sections (To pack / Done / Ready to log / Logged) are now grouped so labels and rows keep consistent rhythm, and the Add item composer is a borderless subtle well inside the editor instead of a third nested bordered box.

### v2.3.8 – Badjet Planner: roomier Add item composer
- Redesigned the composer with proper hierarchy and spacing: a "NEW ITEM" header row with the close ✕ at the top-right (no more tiny ✕ tucked beside the checkbox), a full-width item-name field, one row for the amount box + Category + Payment, a full-width note field, and a footer with the "Already bought" chip on the left and a prominent **＋ Add item** button on the right. Consistent 40px control heights, 8–10px gaps and 12–14px padding.

### v2.3.7 – Badjet Planner: cleaner Add item composer
- Reworked the Add item form into a tidy 3-row composer instead of a stacked "Hide add item" banner + boxed form: row 1 is the item name with a compact **Add** button; row 2 holds the RM amount box (with calculator), category and payment selects; row 3 holds the note field, "Already bought" checkbox and a small **✕** to close the form. Opening the form replaces the dashed "+ Add item" button; closing brings it back.
- Replaced the native datalist (which drew a mismatched dropdown arrow inside the name field) with custom neon suggestion chips from the Category master, still auto-mapping the category when an item is picked.
- Category/payment placeholder text shortened to fit, and the composer wraps gracefully on narrow phones.

### v2.3.6 – Badjet Planner: editor style matches list card, closeable Add item, date chip fix
- The expanded inline editor now keeps the collapsed list card's look: same 40px icon tile with kind-coloured border/background, same 14px white bold title, and an editor border/background matching the list type (gold for Shopping/Wishlist, pink for Packing, violet for To-do, green for Hutang, rose for Grudge).
- **＋ Add item** is now a toggle: opening the form changes it to **− Hide add item**, and tapping it again closes the form.
- The whole date chip now opens the native calendar: clicks on any part of the pill (including the transparent date input area) are routed through `showPicker()` with focus fallback.

### v2.3.5 – Badjet Planner: clean view mode, Edit and Add item buttons
- Opening an existing list now shows a clean read-only header (icon, title, date pill) with an **✎ Edit** and collapse **✕** button. Title, icon/type, date and the delete-list button only become editable after tapping Edit (Done returns to view mode).
- The **Add item** form is hidden by default for existing lists; a dashed **＋ Add item** button reveals it (new lists created in this session still open ready to add items).
- Items can be ticked off directly in view mode; delete buttons (✕) on items and tray rows only appear in Edit mode.

### v2.3.4 – Badjet Planner: inline list editor in Your Lists
- The list editor is no longer a bottom-sheet modal: tapping a list — or **＋ New list** — opens the editor inline inside the **Your Lists** card. Creating a list keeps the editor open with the add-item form ready; closing (✕) collapses it back to the compact list card showing its current progress.
- Removed the duplicate **End date** field from packing lists — the editor now shows a single compact date chip.

### v2.3.3 – Badjet Planner: stable list editor height
- The list editor sheet now keeps a fixed height while editing a list, so adding items grows the list inside its scroll area instead of resizing the bottom sheet upward under your finger. The add form and header stay put, the add-name field keeps focus for quick multi-item entry, and the new-list sheet still sizes to its content.

### v2.3.2 – Badjet Planner: consistent amounts, date chip, category mapping
- Planner amount fields (add-item and Ready-to-log tray) now use the same compact expense-style amount box as Badjet: RM prefix, decimal keyboard, 2-decimal formatting on blur and the calculator button.
- The date chip now opens the native calendar from anywhere on the pill, and new lists default to today.
- Picking/typing a Category-master item auto-selects its category (and updates the item suggestions); if the currently chosen category doesn't hold that item, it follows the item to its master category.
- Add-item placeholder is now the same "Add item…" for every list icon. Icon-driven wording (To buy / To pack / Outstanding, Already repaid) is cosmetic — any list can mix plain tasks and priced items; only 💸 Hutang saves priced ticked items as income and ✅/😤 treat them as plain tasks.

### v2.3.1 – Badjet Planner refinements
- Planner has a single **＋ New list** button (the big empty-state button is gone). List titles get a quick-clear ✕ button and the placeholder "Give this list a name".
- List type is now chosen by an **emoji icon picker** (default 📝 List): tap the icon to open a palette — 📝 List, 🛒 Shopping, 🎁 Wishlist, 🧳 Packing, ✅ To-do, 💸 Hutang, 😤 Grudge plus extra emojis (Checklist, Event, Food, Home, School, Trip, Projects, Work). The chosen emoji drives the list behaviour.
- The date uses the app's compact date chip, defaults to today for new lists, and stays compact inside the sheet.
- Added an optional **Note / remark** field when adding an item (shown as a tag and included in the logged expense description).
- Category matching: the category dropdown comes from Settings categories; typing an item that already exists in the selected category links to that exact master item (case-insensitive) and uses its casing as the Expense Item; with no category chosen, a matching item auto-fills its category from the master list. New names are logged as free-text items under the chosen category without altering Settings.

### v2.3.0 – Badjet: rebrand, 4-tab revamp (Home · Badjet · Planner · Win) and the checklist Planner
- **Brand → Badjet ✈️** (playfully a "bad jet"): new title, topbar wordmark, setup screen, manifest and a private "Badjet" spreadsheet for new Google-mode setups; existing Budget Quest spreadsheets are still found.
- **4-tab shell:** Dashboard → **Home** (owns the neon hero, search bar, totals, categories, recent entries), Log → **Badjet** (same entry card + dock, compact header), new **Planner** tab, Progress → **Win** (achievements, level, monthly checklist, Paw Derby). Non-Home tabs drop the hero and use compact page headers.
- **Planner:** create lists with a title, optional date and a type — 🛒 Shopping, 🎁 Wishlist, 🧳 Packing, ✅ To-do, 💸 Hutang (who owes me), 😤 Grudge, 📝 List. Items are simple name rows with optional amount, category and payment method; ticking a priced item collects it in a **Ready-to-log** tray where amounts stay editable, and Save writes it through the normal Badjet offline queue (expense for shopping/packing, income for Hutang, or "Just mark repaid"). "Already bought" logs a purchase right away; logged items stay in the list as history linked to their Badjet Entry ID. Pure task lists never touch the Log.
- **Storage:** two new Google Sheets tabs — `Lists` and `List Items` (flat readable rows, created lazily) with `getLists` / `saveList` / `deleteList` actions in both Google mode and `Code.gs` (Apps Script). Lists are cached in localStorage with an offline write queue (bq.lists / bq.listsQ) and sync like entries. Note: Apps Script users need to paste the updated `Code.gs` and redeploy.

### v2.2.118 – Paw Derby: broadcast jet fires up-left behind the tortoise
- In the broadcast view the jet-pack exhaust now fires up-left at about 60° above horizontal from behind the shell's left shoulder, so the plume streams backward behind the camera-facing tortoise instead of across its belly. Side view flame is unchanged.

### v2.2.117 – Paw Derby: nicer jet-pack flame (side + broadcast)
- Replaced the flat capsule jet flame with a layered painterly exhaust plume in both views: a soft halo, orange outer flame, golden middle and white-blue core with a flickering tapered tip, plus drifting embers. Side view draws it as an inline SVG with animated layers (respecting reduced motion); broadcast draws the same plume procedurally on canvas, angled up-left at ~60° above horizontal behind the tortoise's shell (the tortoise faces the camera, so the jet fires backward behind it).

### v2.2.116 – Paw Derby: broadcast starting gate drawn in front of the line-up
- The starting-gate stall posts are now drawn after the runner sprites (in their own image-space pass, before labels), so the gate sits in front of the lined-up runners and the rabbit's hind leg no longer appears in front of its gate post. Lamps still pulse red/green/amber; name pills and badges still draw on top of everything.

### v2.2.115 – Paw Derby: refreshed broadcast snake run sprite
- The broadcast view's snake run cycle now uses the new 8-frame snake-and-rider art: the 4×2 sheet was chroma-keyed (transparent background, edge despill), scaled to the same 224×252 cell size and foot baseline as the other front runners, and laid out as the 8-cell `midnight-front.png` strip the broadcast renderer expects.

### v2.2.114 – Paw Derby: stable broadcast label slots
- Rewrote the broadcast pill/badge layout so labels stop jumping around when a small number badge becomes a full name pill. Name pills for the current top two are placed first (leader, then runner-up), then small badges in fixed racer-number order — the processing order no longer changes as runners move. Each label remembers its slot role relative to its own runner (below, above, left/right, side) and keeps it while it clears every sprite and already-placed label; when a badge grows into a name pill it keeps its spot if it fits, and any neighbour whose slot got covered shifts once to the nearest free local slot instead of the whole set hopping between grid positions. Position easing was removed so pills sit exactly on their slot and never lag into another badge.

### v2.2.113 – Paw Derby: overtaken leaders shrink to badges, tidier pick chips, photo-finish callout
- Broadcast name pills now belong strictly to the current top two with no carry-over: an overtaken leader drops to its small number badge immediately instead of keeping a full name pill further down the order. Label position easing is a little snappier too, so pills don't trail behind their runner during a pass.
- The YOUR PICKS HUD card was widened and its number chips made smaller/cleaner (17px, thinner ring, no heavy glow) so four picks fit without clipping into the next card.
- In broadcast mode the Photo finish / track-event callout now sits just below the top chips row (46px) instead of crowding the Broadcast LIVE and distance pills.

### v2.2.112 – Paw Derby: broadcast framing, calmer finish, live bet status, HUD polish
- **Mobile framing:** on tall narrow strips the broadcast view now zooms in a bit more (cropping the painted grass margins, keeping every lane in frame) and seats the pack at 80% of the strip height instead of mid-screen, so runners are larger with far less empty foreground below. The countdown glyph is slightly smaller to stay clear of the lower pack.
- **Finish:** runners now decelerate past the camera after crossing (1.5 s eased exit, staying solid and fading only near the end), and a finisher's badge disappears with them instead of lingering/clamping at the track edge.
- **First overtake:** a lead change already counts as an overtake in the HUD and is announced as "New leader", so it now consumes the one-time "First overtake" line; that line only plays when the race's first overtake happens behind the leader.
- **Your picks:** the HUD now shows up to four numbered pick chips before collapsing to "+n".
- **Bottom row:** in broadcast mode the duplicate "Leader to finish" dial is replaced by **live bet status** — compact chips for each slip pair (⭐ Top 2 / 🐢 Last 2) that show ✓ when the pair currently matches the live top/bottom two and ✗ otherwise. The distance stays in the top-right pill; the side view keeps its dial (with no text wrapping).

### v2.2.111 – Paw Derby: roulette banner out of the pack's way, accurate new-leader line
- The Event Roulette card is now a smaller, translucent banner near the top of the track (below the Broadcast LIVE / distance chips on phones) instead of a centered popup, so the spinning card no longer covers the runner in the middle of the pack.
- New-leader commentary now names the runner who is actually second at that moment instead of the previous leader. So after a lightning strike zaps the old leader down the order, a line like "Your pick Mochi is in front, ahead of ..." points at the current runner-up instead of the stale former leader. Normal overtakes (where the old leader is still second) read exactly as before.

### v2.2.110 – Paw Derby: broadcast runners fit their lanes on phones
- On narrow screens the broadcast runner sprites are now capped to fit inside a painted lane (~74% of the average lane width at the leader's depth). At the gate line-up on a phone the six animals no longer pile on top of each other, and the starting-stall posts sit cleanly between them; desktop sizes are unchanged (the old 76px cap still applies). The gate stalls are sized from the same runner width, so they stay proportional.

### v2.2.109 – Paw Derby: broadcast starting gate with lamps
- The broadcast starting line is now the same painted starting stalls as the side view: six timber posts (the side view's stall art) stand across the lanes at the gate, behind the lined-up runners, each with a brass-socket lamp. The lamps match the side view — breathing amber at the gate, pulsing red through 3·2·1 and flashing green at GO — and the gate recedes toward the bend and fades as the pack leaves. The checkered start band is gone. Stall size follows the runner sprites so they look right on phones and desktops.

### v2.2.108 – Paw Derby: broadcast line-up starts on the starting line
- At the gate the whole field now stands side by side on the painted checkered starting line: the minimum depth separation between runners ramps in as the field spreads out (over ~3 m), so while everyone is tied at the start they share the leader's depth instead of being stair-stepped back from the line. Once racing, the spacing behaves as before.

### v2.2.107 – Paw Derby: snake weave no longer shoves other broadcast pills
- Found the real cause of the jittery broadcast pills: the snake's side-to-side weave moved its sprite collision box and label anchor, so every frame its moving "wall" pushed other runners' pills into new grid slots. The weave and bob are now draw-only offsets — the snake still visibly weaves and bobs, and a jet-pack flame still sticks to it, but label layout and collision boxes use its stable lane centre.

### v2.2.106 – Paw Derby: clearer countdown, start line, steadier broadcast pills
- The starting-gate sign now slides away as soon as the countdown begins — only the countdown number shows. The number/GO! glyph moved down into the bottom of the track strip, below the lined-up runners, and is smaller so it never blocks the pack; the dimming vignette is lighter too.
- The broadcast track now shows a checkered **starting line** in front of the gate during the countdown; it recedes toward the bend as the pack leaves the start.
- Broadcast pills/badges are much steadier when runners bunch up at the start: the top-two leaders now need hysteresis before swapping (challenger must reach the top two, a leader only loses its pill at 4th), and each pill's position eases toward its slot while preferring to stay near last frame's spot instead of hopping between grid slots.

### v2.2.105 – Paw Derby: broadcast labels only for the leading two
- In the broadcast view only the top two racers keep the full name pill; every other runner (including your picks) now shows just the small number badge, which keeps the track calm. Picked runners keep a gold ring on their small badge so you can still spot them; a picked runner who moves into the top two regains the full starred pill.

### v2.2.104 – Paw Derby: refreshed icon-style broadcast track paintings
- All six broadcast stadium paintings (meadow, Japan, USA, India, Australia, Brazil) were replaced with the smoothed icon-style versions — same 832×1248 size and lane layout (verified the measured lane lines still sit on the painted lanes), with a cleaner track surface that suits running animation and bright character sprites.
- The broadcast wind-streak tints and moving-dirt artifact tones were re-sampled from the new paintings so they still match each biome's track colour.

### v2.2.103 – Paw Derby: broadcast label spacing, jet flame layer, biome-matched dirt artifacts
- Broadcast name pills and number badges no longer fight each other when runners bunch up: if both the below-feet and above-head spots are blocked, they now fan outward through nearby free grid slots (nearest first) until clear of every sprite and every already-placed label.
- The jet-pack flame in the broadcast view is now drawn behind the runner (the pack sits on its back) instead of over its face and body.
- Moving dirt artifacts now match each biome's track colour but are darker for contrast — dark/mid clods, pale worn scuffs and grit, a lit top edge and a contact shadow, with stronger opacities so the debris reads clearly on every biome.

### v2.2.102 – Paw Derby: track-tinted wind streaks, fainter when thicker
- Broadcast wind streaks now take their colour from the track's own dirt (each biome's broadcast painting dirt colour, lightened toward warm white), so the gusts blend with the surface — meadow clay beige, USA terracotta, Australian red, icy Japan blue-white, Indian mud and Brazilian earth. Picks keep their golden accent.
- Thicker streak ribbons are drawn fainter, so the thin wispy lines stay the brightest and sharpest gusts.

### v2.2.101 – Paw Derby: overtaker dust stays around the feet
- The overtaker's trailing dust in the broadcast view now stays right around its feet: the puffs are anchored at the feet baseline, are smaller and tighter laterally, swell and fade quicker (~0.38 s), and creep back only slightly up the lane instead of streaming far behind.

### v2.2.100 – Paw Derby: thinner wind streaks, dust only on overtakes
- Broadcast wind streaks now vary a lot in thickness: most are wispy thin lines and a few are fuller ribbons, so the gusts look layered.
- Trailing dust in the broadcast view is now shown **only by a runner that is overtaking** — everyone else runs clean, and the overtaker's dust scales smoothly with its overtake surge (size, opacity and trail length) as the pass swells and fades.

### v2.2.99 – Paw Derby: broadcast wind streaks curve like whooshes
- The broadcast speed lines now bend into gentle swooshes instead of straight darts: each ribbon follows a curved path (its own bend direction, amplitude, wave count and phase) with tapered points at both ends and a fuller belly toward the head, keeping the travel, glow halo, gradient core, sprint flare and golden pick tint from v2.2.98.

### v2.2.98 – Paw Derby: better broadcast speed lines
- The broadcast speed lines are no longer static pulsing wedges. They are now slim comet-like wind streaks that **travel** from ahead of each runner back past it toward the bend (following the painted lanes), with a bright kite-tapered core and a soft glow halo, a gradient fade along the tail, a bright soft-tipped head, per-streak length variation and an eased fade-in/out. A fourth streak joins in the sprint; picks stay golden.

### v2.2.97 – Paw Derby: broadcast frame smoothing
- In the broadcast camera the 8-frame run cycles now **blend from one frame to the next**: the gait exposes its continuous stride phase, and mid-step the canvas cross-fades the current pose into the next one (crisp hold at each end, full swap exactly at the step). The stepping is much smoother, especially at sprint speed; knocked-out runners and accident poses are unchanged, and the side view keeps its CSS frames.

### v2.2.96 – Paw Derby: broadcast snake slithers instead of gliding
- In the broadcast camera the snake now weaves side to side with a slight roll as it runs, and rises into occasional upward bobs (in slow bursts, so it doesn't bounce every stride). Its shadow stays on the lane, and the motion follows the pace (faster during the sprint, still during photo-finish slow motion).

### v2.2.95 – Paw Derby: calmer broadcast ground
- Removed the pale/dark full-width scrolling bands (and the wide marker band) from the broadcast track — they read as noisy moving rectangles over the painting. Ground motion now comes only from the dirt artifacts (scuff patches and pebble clods), which brighten a little with pace, plus the handheld camera bob and trailing dust.

### v2.2.94 – Paw Derby: dirt artifacts and calmer trailing dust
- The broadcast track now has **moving dirt artifacts**: deterministic scuff patches and pebble clods anchored to the track rush toward the camera between the shutter bands, so the dirt surface itself visibly shifts.
- Trailing dust is now a **light everyday kick-up** for every runner. Only a runner that **overtakes** (moves up the running order within the last ~0.45 s) gets a heavier, longer, more opaque dust trail, which swells during the pass and fades after.

### v2.2.93 – Paw Derby: broadcast track no longer looks static
- The broadcast ground now visibly rushes past: world-anchored pale speed dashes alternate with dark shutter bands (every ~5 m, with a wide marker band every 26 m) and debris specks stream toward the camera. The bands brighten with pace and peak in the final sprint, and dust clouds and speed lines are stronger too.
- The broadcast camera has a gentle handheld feel: a light cadence bob/sway plus a slow zoom breathing that swells with pace and drops to a whisper in photo-finish slow motion, so the painted stands and track feel filmed rather than pasted.

### v2.2.92 – Paw Derby: broadcast view fixed on wide screens
- On wide screens (desktop or landscape tablets) the broadcast camera no longer zooms into a thin slice of dirt that pushes the pack off the top edge. The painted scene is now capped in zoom so the whole track — from the bend down to the foreground — stays visible, with the runners spread across the lanes as on phones.
- The portrait painting is centred in the strip, and the space either side is filled with a darkened, blurred copy of the same backdrop (pillarbox wings) so nothing is clipped or left empty. Track-attached effects, runners, accidents and name pills stay inside the painted scene.

### v2.2.91 – Paw Derby: accidents and disasters in the painted broadcast view
- Race accidents and disasters now play out in the **broadcast camera** too, on the painted biome stadium, instead of a knocked-out racer simply vanishing. Each one has its own on-track moment: the explosion burst and blast-off, the horse bucking its rider off, the dog and cat brawling, the cat chasing a mouse, the dog chasing a bouncing ball, tripping into a quake crack, being swept back by the flood, a lightning strike, the tornado funnel snatching runners skyward, a boulder dropping on them, sliding out on ice, bouncing off a cactus, sinking into a mud pit, the rabbit freezing near the line, and a tumbling traffic cone.
- Disaster effects now hit the broadcast track as well: swirling hurricane wind, rising flood water with waves, thunderstorm flashes, the quake shake and ground cracks, rockfall dust, icy sparkle, cactus warmth, mud darkening and the bee swarm glow — along with the bee particles, jet-pack flame, snake legs, super-jump hops, the running telegraph warning and name labels that keep pace with the action.
- The event callout pill, slow-motion windows and the pre-rolled result are unchanged; this is purely how the race looks in the broadcast/side-view canvas.

### v2.2.90 – Paw Derby: side-view track colours match the broadcast stadiums
- In the Neon theme at night, the side-view track now keeps each biome's own colours instead of turning blue, so it matches the broadcast stadium for the same track: warm Meadow clay, orange USA desert dirt, red Australian outback, dark wet Indian mud, brown Brazil earth and icy blue-white Japanese snow, with white lane lines (navy lines on the snow).
- The dusk sky behind the side-view scenery follows each biome's painting too (purple sunset for USA, orange outback for Australia, lavender snow dusk for Japan, stormy grey for India, teal jungle for Brazil).
- The six broadcast stadium paintings were refreshed with matching track colours and lighting.

### v2.2.89 – Paw Derby: biome broadcast stadiums
- The broadcast camera now has its own **painted stadium for every track biome** — a sunny Meadow country racecourse, snowy Japan at dusk, a Route 66 desert rodeo, a monsoon Indian temple festival, a red Australian outback track and a jungle carnival in Brazil — all in the same rich painted style and with the same lane layout, so runners stay on their lanes.
- The painting loads as soon as a new track is rolled, so it is ready before the sprint auto-switch to the broadcast camera. If a biome painting is ever missing, the original night stadium is used instead.

### v2.2.88 – Paw Derby: race-day HUD polish
- The top strip is now a **RACE STANDINGS** card: racers reorder automatically as they swap places, with a crown on the current leader, a tick on finished racers, and a gold ring on your picks.
- The race stat row shows a **YOUR PICKS** card (the numbers of the racers you backed) and a **PROGRESS** bar, alongside Leader and Overtakes.
- The camera button now shows **Broadcast** with a blinking **LIVE** tag while the broadcast camera is on (it hides in side view), and a **"X m to finish"** pill sits top-right over the broadcast track, turning gold to say **Finish!** on the run-in.

### v2.2.87 – Paw Derby: broadcast pack spacing, stars on pick pills
- In the broadcast camera, big gaps behind the leader now **compress gently** instead of piling far-back racers at the bend, and every racer keeps a **minimum spacing** from the one ahead (smoothly blended so overtakes still glide). The snake, tortoise and the rest of the pack stay separate characters instead of merging into one blob, and the running order still matches the real race.
- Your picks are marked with a **gold star inside their name pill** (with a gold border) instead of a separate PICK tag floating above the pack.
- The leader sits a little lower on the track, showing more of the lane below.

### v2.2.86 – Paw Derby: painted stadium broadcast track with dust and speed lines
- The broadcast camera now runs on a **painted night-stadium backdrop** with the lanes measured from the painting, so the runners sit on the real lane lines all the way from the bend to the finish. The finish line, flowing ground stripes and shadows still track the painted lanes.
- Every runner kicks up a **trailing dust cloud** that drifts back toward the bend and fades.
- **Anime-style speed lines** stream up-track beside each runner, pulsing as they run and flaring brighter during the final sprint; your picks get golden lines. The dust reuses the existing dust-puff art and the speed lines are drawn in code, so there is no extra download beyond the backdrop.

### v2.2.85 – Paw Derby: clearer broadcast labels
- In the broadcast camera, far-back racers keep a **minimum on-screen size** so the tail of the pack stays visible instead of shrinking to specks, while their position still follows the true depth.
- Only the **leaders and your picks** show a full name pill in the broadcast view; the rest of the pack gets a small **number badge**.
- All labels and PICK tags now avoid the animals: they draw on top of every sprite and move above or beside a runner when the spot below would cover another racer.

### v2.2.84 – Paw Derby: angled broadcast track
- The broadcast camera's track is now angled to match the front-facing runners: the track recedes to a vanishing point toward the upper left, lanes fan out down and to the right, and the checkered start and finish lines tilt with the plane.
- The far end of the track is cut off at the stands instead of coming to a point, and the ground stripes and finish line follow the same tilted projection.

### v2.2.83 – Paw Derby: front-facing runners for the broadcast camera
- All six racers now have **front-view running art** (facing the camera, 8-frame stride) in the broadcast camera, so the pack looks right when the camera rides ahead of the leader.
- The race automatically cuts to the broadcast camera in the final stretch again, with the front-facing runners and the checkered finish line rising from the bottom.

### v2.2.82 – Paw Derby: broadcast camera tracks the leader
- The **broadcast camera** has been reworked into a front view that rides just ahead of the race leader and looks back at the pack: runners are small near the horizon and grow larger and lower on the screen as they close in, lane lines fan out from the horizon, and the ground stripes slide up toward the horizon to show the pace.
- Over the last 100 m the checkered **finish line** rises from the bottom of the screen and meets the leader's feet as it crosses the line; finishers then run past the camera and fade out.
- The automatic cut to the broadcast view in the final stretch now waits until front-facing runner art is installed, and stays on the classic side view until then. You can still tap the **📷 camera button** to preview the broadcast view at any time.

### v2.2.81 – Paw Derby: try the broadcast camera
- While a race is running you can tap the **📷 camera button** in the top-left corner of the track to switch between the usual side view and a new **broadcast view** that looks down the track from the finish line, with runners growing as they come toward you.
- In the final stretch the race automatically cuts to the broadcast view once. Tap the button any time to switch back and forth.
- It's an early preview: race events, the photo-finish flash and the finish order strip are still shown in the side-view style on top.

### v2.2.80 – Log Clear resets every field
- The **Clear** button on a single Log card now empties the whole form: category, item, payment method, amount, note, date and Monthly/Daily mode all go back to blank/default instead of keeping the remembered category and payment method selected.

### v2.2.79 – Pay from your monthly checklist on the Log page
- In **Monthly** mode the Log card now shows your monthly checklist instead of the category tiles: each item
  shows its category, budget, due day and status (Overdue, Due soon, Logged ✓, Not logged yet, Set amount).
  Tap an item to fill it in, and use **＋ Add monthly item** to create a new one right there.
- Tapping an item keeps its saved due day and last-used payment method. The due day is shown as a row and
  changed with **Change** only when you want to edit it.
- Quick-fill chips fill the amount in one tap: the item's checklist budget and/or the **Last paid** amount.
- Daily mode still uses the usual category tiles and item chips.

### v2.2.78 – Fix Daily/Monthly switch not responding
- Tapping **Monthly** (or **Daily**) on a Log card now switches the mode. The Expense/Income handler was catching the tap first because the Daily/Monthly control shares the `kind-seg` styling class; event handling and button-state updates are now scoped to the right control.

### v2.2.77 – Log Daily/Monthly mode and "Monthly checklist" wording
- Each expense card on the Log form now has a **Daily | Monthly** switch under Expense/Income. In Monthly mode the
  card shows a **Due on day N every month** picker (defaulting to the item's saved due day) and hides Repeat, and
  the save button reads **Save Monthly**.
- Picking a Fixed or Variable item (on the card, from the Progress *Log* button or from the recurring Log bar)
  switches the card to Monthly automatically; Daily stays selected if you choose it yourself.
- Saving a Monthly entry keeps Settings in step: an existing monthly item just marks it logged for the month, a
  new name is added to the monthly checklist as a Fixed item, a tracked item with budget 0 gets this amount as its
  budget, and a changed due day is saved. If the item or a settings change needs saving, the app updates Settings
  first (needs a connection) and then queues the entry.
- Progress and Settings wording no longer assumes the list is only "bills": the card is **Monthly checklist**
  (count shows "N of M monthly items logged", empty button **+ Add monthly items**), the editor is
  **Items & checklist** (**+ Add monthly item**), and hint/badge/tour text says monthly items/checklist.

### v2.2.71 – Two-tap confirm for removing pending entries
- Removing a pending entry (pending card or Entries list) now needs two taps: first tap arms the row ("⚠️ Tap again to remove"), second tap deletes, matching the Edit modal's delete; a 2.6s timeout disarms.

### v2.2.70 – Delete pending entries from the Entries list
- Pending ("waiting to sync") rows in the Dashboard Entries list are now tappable to remove the queued entry (with a ✕ affordance), matching the pending card; shared removal logic cleans up any stashed receipt photo.

### v2.2.69 – Pending entries delete on tap
- The whole "Waiting to sync" row is now tappable to remove the queued entry (previously only the small ✕ worked), with a pointer cursor to signal it.

### v2.2.68 – Receipt button stays enabled offline
- The dock receipt/camera button was still disabled (and labeled "Receipts need a connection") when offline; it now stays enabled so scan/attach works offline after the OCR reader is cached.

### v2.2.67 – Receipts work offline (scan + queued upload)
- Receipt scan/attach no longer requires a connection (the on-device OCR reader is loaded from cache after the first online scan).
- Saving an entry with a receipt while offline now queues the photo in IndexedDB (new `bq.receipts` store) and uploads it to Drive on the next sync, instead of blocking; a mid-upload network drop keeps what uploaded and queues the rest.
- Pending list shows a "📎 receipt" marker for entries whose photo is still waiting to upload; removing a pending entry cleans up its stashed photo.

### v2.2.66 – Receipt OCR: 99 Speedmart grocery keyword
- MCOICOP merchant keyword now matches "99 SPEED MART" (spaced, as thermal OCR prints it) in addition to "99 SPEEDMART", so those receipts map to Food & Dining / Groceries.

### v2.2.65 – Receipt OCR: net-total hardening + regression test
- Removed the temporary raw-OCR debug.
- Added a regression fixture for a garbled 99 Speedmart thermal receipt asserting the NET TOTAL (28.40) wins over cash/change/subtotal.
- Subtotal exclusion now tolerates thermal OCR O/B swaps ("Suo/Sob/S0b Total" are treated as "Sub Total").

### v2.2.63 – Receipt OCR: temporary raw-text debug
- TEMP: scan status now shows the raw OCR lines (and logs them) to diagnose receipt misreads. Remove after the total/cash parsing is fixed.

### v2.2.62 – Receipt OCR: revert contrast/size experiment
- Reverted the contrast-stretch preprocessing and 1000px working-copy change (back to 1200px, no preprocessing) after it misread amounts on real receipts. Kept the persistent OCR/PDF cache.

### v2.2.61 – Receipt scan: faster OCR, better faded-receipt accuracy
- OCR working copy reduced from 1200px to 1000px long edge (~30% less detection work).
- Added a greyscale + 2–98th percentile contrast-stretch pass to the OCR copy so faded/shadowed thermal receipts detect more reliably.
- On-device OCR (~26 MB) and PDF.js (~4 MB) engines now cache in a persistent cache (`bq-assets-v1`) that survives app version bumps, so a release no longer forces a re-download on the next scan.

### v2.2.60 – Paw Derby: countdown shows the "1" beat
- Fixed the countdown scheduler so "1" is held for its full step before GO! appears (previously 1 was drawn and immediately replaced by GO!, showing 3 · 2 · GO!).

### v2.2.59 – Paw Derby: glossy arcade countdown art
- Replaced the CSS-text 3 · 2 · 1 · GO! countdown with the supplied glossy arcade glyph sheet, sliced into four transparent WebP sprites (`count-3/2/1/go.webp`) and driven via `data-step` on the countdown element; pop/GO animations and timing unchanged.
- New countdown sprites added to the service-worker shell cache.

### v2.2.58 – Paw Derby: anime speed streaks, lane-guide dashes removed
- Removed the uniform per-lane guide dashes from the track surface (retired `.derby-lane-guides`).
- Replaced the old uniform sprint speed-bar overlay with a randomized tapered streak tile (`assets/derby/props/speed-streaks.webp`, seamless 600×300 logical tile): irregular lengths, thickness, gaps and opacity, drawn on a world layer behind the runners (z 8) scrolling at 1.35× ground speed — faint while racing (0.46), strong in the sprint (0.95), eased back for slow-mo (0.26), hidden under reduced motion.

### v2.2.57 – Paw Derby: keep race HUD through the finish
- Top progress strip, leader/overtakes/distance HUD, bottom leader-distance dial and the Forfeit button no longer vanish the instant the last runner crosses; they stay on screen through the fullscreen result stage and clear only when the arena returns to the page layout (Forfeit disabled once the race is over).

### v2.2.56 – Paw Derby: bottom lane line behind gate posts
- Lowered the new bottom lane boundary line to z-index 5 (below the starting-gate posts at z 6) so the front-lane gate post overlaps the line naturally instead of the line drawing across the post.

### v2.2.55 – Paw Derby: bottom lane boundary line
- Added a matching boundary line along the bottom edge of lane 6 (above the near foreground strip) so dark biomes like wetland no longer read as an extra-wide track bleeding into the dark fence/ground.

### v2.2.54 – Paw Derby: near fence blends into the track
- Removed the flat biome-coloured backing behind the near fence strip (it looked like a sticker band over the track in meadow/desert). The dirt surface now fills the whole track below the far verge, so the transparent gaps between rails/reeds show the continuing ground texture; dirt tile now scales proportionally (`auto 100%`).

### v2.2.53 – Paw Derby: fast ground scroll, coherent world
- Restored the quick race feel by reintroducing a shared world scroll factor (`DERBY_GROUND_SCROLL = 3.04`): dirt, lane guides, hazards/cones, cracks, event stripe and finish post all move together at 3.04× camera — so the ground is fast again without sliding independently. Far backdrop stays slower (0.37×) and near foreground faster (1.58×).
- Restored original gait stride distances (145/174/348/193) to match the faster ground scroll and keep hooves locked to the dirt; runner pack spread/overtakes still use the compact camera D.

### v2.2.52 – Paw Derby: ground speed matched to the world
- Removed the 3.2× background scroll multiplier: the dirt texture and lane guides now scroll in the same camera/world coordinate system as runners, hazards (including the resting cone), the event stripe and the finish post, so the ground no longer appears to slide on its own. Far backdrop stays slower (0.35×) and the near foreground faster (1.6×) as depth parallax.
- Scaled gait stride distances by 1/3.04 so runner leg cadence stays the same and hooves remain locked to the slower ground scroll.

### v2.2.51 – Paw Derby: real cone kick physics
- Replaced the hand-keyed CSS cone keyframes with a small track-local rigid-body simulation (precomputed once into a pose table keyed by race time so seeks/restarts stay deterministic): parabolic punt (vx≈83, vy≈-170 px/s, g=900), fan-style spin about its centre, shape-aware ground contact using a 4-point truncated-cone silhouette, bounces with energy loss (restitution 0.45, friction 0.7, spin damping 0.6), then settles onto its side (rest angle ~103°) while sliding to a stop (~1.27s total, ~54px travel).
- Cone hit time is stored per hazard and physics elapses in race time; the knocked cone stays resting until it scrolls off-screen.

### v2.2.50 – Paw Derby: slower countdown, cone tumble physics, lighter rendering
- Pre-race countdown pacing: 900ms pause after the gate opens, then 3 · 2 · 1 at 850ms per beat and GO held 950ms (`DERBY_CONFIG.countdown`).
- Knocked traffic cones now punt forward/up, spin 1¼ turns, hit the ground, bounce twice and come to rest lying on their side; the knocked state persists until the cone scrolls off (no more springing up and down).
- Performance pass: far/near background strips downscaled to max 1800px wide (track art totals ~800KB WebP), the runtime blur filter removed from the near layer, `will-change: background-position` dropped from scrolling layers, and stall-bulb breathing animates opacity only instead of box-shadow.

### v2.2.49 – Paw Derby: brighter gate lamps and stall bulbs
- Gate sign lamps glow brighter with a larger warm halo (idle opacity 0.95; armed pulse 0.68–1.0 instead of dimming to 0.3).
- Stall post bulbs are brighter with a stronger amber glow, and the neon theme no longer darkens the stall posts with a filter that dimmed the bulbs.

### v2.2.48 – Paw Derby: painted starting gate, stalls, cone and puddle
- Starting-gate board replaced with the painted `gate-sign.webp` sign (checkered trim, brass lamp sockets) with DOM lamp-glow overlays preserving the armed pulse and 3·2·1·GO red/green countdown lights; CTA button re-fitted to its cream panel.
- Starting stalls use the painted wooden `gate-stall.webp` posts (lamp bulb sits on the brass socket peak; night-tinted in neon theme).
- Traffic cones and puddles use painted `cone.webp` / `puddle.webp` decals (bottom-aligned, sized to match the track, hit dust/ripple animations kept); hazards raised above the near foreground layer so they stay fully visible.
- Near foreground backing colour is now a muted biome ground-coloured gradient (instead of a flat light fill), so transparent gaps between fence rails no longer show a bright band.
- New prop WebPs added to the service-worker shell cache.
- Neon theme now keeps the per-biome far/dirt art (night-tinted with CSS filters) instead of overriding it with the old grandstand and speckle gradients.
- Near foreground strips get a per-biome backing colour sampled from their own ground, so the transparent gaps between fence rails no longer show the bright track background band.
- Near finish pole extended down to the foreground ground line (top 228 → bottom 296) and centred on the stripe's bottom end so it reads as planted in the scene.

### v2.2.46 – Paw Derby: per-biome track art + finish pole alignment
- Added illustrated track art for all five biomes (`assets/derby/track/<biome>-{far,near,dirt}.webp`) generated from the supplied sheets: far/near strips chroma-keyed off magenta with edge colour-bleed cleanup, horizontally mirrored for a seamless repeat, and dirt textures wrap-blended into 384×228 seamless tiles.
- Near/far/dirt layers swap per biome; old tint filters and small decor props are retired; meadow/wetland sky palettes updated to match the transparent far strips; new WebPs added to the service-worker shell cache.
- Fixed the near and far finish poles double-counting their horizontal offset, so the near pink/yellow pole now sits exactly at the checkered stripe's bottom end.

### v2.2.45 – Paw Derby: event stripe, eased lanes, live camera, finish slow-mo
- EVENT trigger line is now a slanted glowing ground stripe matching the finish stripe's perspective skew (runs under the near fence; label pinned above its far end).
- Eased lane foreshortening: `DERBY_LANE_FOCAL` 4.5 → 6.5 gives back/front lane scale ~0.565 (sizes 27.13 / 29.72 / 32.84 / 36.71 / 41.6 / 48); lane stops, guides and finish/event stripe angles updated to match; back-lane haze eased slightly (15% → 12%).
- Race pacing swing widened (`pace.maxLead` 0.06, `maxRipple` 0.015) and the camera now blends linear time with leader progress (`camera.leadFollow` 0.5) so the field spreads/bunches and overtakes move runners on screen.
- Every race gets a brief winner-cross slow-motion window (`finishSlow`: 150ms before / 250ms after at 0.55×) alongside the existing flash and confetti burst; photo finishes keep their longer plan slow-mo.
- Idle strips now ping-pong (forward through the frames, then back through them in reverse) so every other pass is a reversed loop, and each runner starts at a phase offset from its lane (`--fid`).
- Species loop durations are incommensurate (dog 2.7s, rabbit 2.72s, horse 3.8s, snake 4.1s, cat 4.3s, tortoise 6.2s) so rabbit, dog and cat drift out of sync instead of resetting together.

### v2.2.43 – Paw Derby: animated idle strips for all runners
- Horse, dog, cat, snake and tortoise idle strips generated from the supplied webp sheets (6 × 192×112 cells each, matched to the old idle cell size/baseline) and wired into the pre-race gate loop alongside the rabbit strip.
- Species cadences: dog 1.8s, rabbit 1.8s, horse/cat/snake 2.4s, tortoise 3.6s (all disabled under reduced motion).

### v2.2.42 – Paw Derby: animated rabbit idle
- Rabbit (Biscuit) gets a 5-frame animated pre-race idle strip (`biscuit-idle.png`, 5 × 192×112 cells, twitch/ear-flick loop at 1.8s) replacing the CSS fidget for that species; still disabled under reduced motion.
- Fixed per-species CSS fidget specificity so dog/cat/snake/tortoise use their own cadences instead of all inheriting the horse loop.

### v2.2.41 – Paw Derby: bib numbers, finish beat, depth cues
- Number badges are now race bibs worn on the runner's own rear flank/shell (per-species anchors), depth-scaled and riding the gait bob, so they can never cover a racer in another lane.
- Snow track darkened slightly, with darker rims on the rabbit and dog and stronger contact shadows / sprite outlines for contrast.
- Finish stripe now runs from the far edge down under the near fence; a bigger matching near-end pole stands at the front fence (far pole keeps the checkered flag).
- Winner-cross beat: a one-shot gold flash over the track and a small confetti burst at the winner's lane when the leader crosses (skipped under reduced motion).
- Lane guide dashes taper with depth: shorter, thinner and fainter toward the back lane.

### v2.2.40 – Paw Derby: perspective polish
- Finish line is now a checkered ground stripe skewed to match the lane perspective (back lanes left, front lanes right, tapering thinner with depth); the plane pole and flag stand only at the far/back end, scaled to the back-lane depth.
- Lane number badges are pinned above each runner's head, follow the depth projection, and bob with the gait (--bounce) instead of floating off to the left.
- Cooler blue haze over the back lanes; removed the repeating vertical stripe layer from the dirt texture (both themes); the near verge fence/bushes are larger and softly blurred as the closest layer.

### v2.2.39 – Paw Derby: perspective track lanes
- Lane depth is now a true perspective projection (`f / (f + z)`, `DERBY_LANE_FOCAL = 4.5`) instead of a linear size ramp: back lanes are shorter and packed tighter, front lanes taller and spread wider, and runners scale with the same projection.
- Lane bands, boundary lines (thinner toward the back) and guide lines updated to the new cumulative boundaries; back lanes get a subtle darkening for depth.

### v2.2.38 – Paw Derby: party leaderboard + result-screen cleanup
- Added a 🏆 Leaderboard button to the pass-&-play room bar, opening a read-only leaderboard sheet (all-time net chips per profile).
- Removed the "Exit room" button from the room result screen (End room stays in the ⚙ Room modal); the primary button now reads "Next round".

### v2.2.37 – derby refactor fix: constants filename
- Renamed `js/derby/config.js` → `js/derby/constants.js`. The bare `config.js` name collided with the gitignored root `config.js` (`.gitignore`), so the derby constants file was never committed/deployed and the app crashed on load (`DERBY_CONFIG is not defined`).

### v2.2.36 – derby refactor: extract commentary content
- Moved Paw Derby commentary content (line pools, commentator personas, expression helpers) out of `derby.js` into `js/derby/commentary.js` (internal, no behaviour change).

### v2.2.35 – derby refactor: extract odds
- Moved Paw Derby pure game logic (pacing, accident scenarios, odds, settlement, race timing) out of `derby.js` into `js/derby/odds.js` (internal, no behaviour change).

### v2.2.34 – derby refactor: extract config
- Moved Paw Derby constants + lane geometry out of `derby.js` into `js/derby/config.js` (internal, no behaviour change). First step of a split of the large derby module.

### v2.2.33 – Quick Batch declutter
- The One day / Date range toggle is compact (no longer stretches the full sheet width).
- Field labels (Date / From / To / Category / Paid with) are removed — the values are self-evident.

### v2.2.32 – Quick Batch polish
- Date controls (single **Date**, or **From / To** + cadence in range mode) now sit directly under the
  **One day / Date range** toggle instead of below Paid with.
- The batch total sits on its own line above the Cancel/Save buttons in both modes.
- Quick Batch opens with one row; **Add row** (or Enter on the amount) adds more.

### v2.2.31 – Bulk edit, Quick Batch date range and a real search bar
- **Bulk edit in Search.** Tap **Select** in Search and tick rows, then act on the whole selection:
  **🏷️ Category** (recategorize), **📅 Date** (set a date or shift ±days), **💳 Method**, **📝 Note**
  (find-and-replace, or set a common note), **💰 Amount** (add / subtract RM, or scale by %), or **🗑 Delete**
  (tap twice). A row another device changed or moved is refused and skipped with a count, never silently
  overwritten. Backed by new `updateExpenses` / `deleteExpenses` actions in both backends (per-row
  `rowMatches_`; deletes validate first then run bottom-up so earlier rows don't shift).
- **Quick Batch date range.** The ⚡ Batch sheet gains a **One day / Date range** toggle; in range mode pick
  **From / To** plus **Every day** or **Weekdays**, and every filled row is created once per qualifying day
  (e.g. RM12 parking, weekdays 1–31 Dec). The total shows the day × row math and saves cap at 200 entries.
- **Search is now a labeled bar.** The bare 🔍 icon is replaced by a full-width **Search entries** bar on the
  Log / Dashboard / Game screens, the redundant Search button inside Search is gone, and queries that match
  are remembered as tappable recent-search chips.
- New `tests/backend-bulk.test.cjs` runs the real `Code.gs` bulk actions against an in-memory Sheet.
  Service worker cache bumped to `bq-v2.2.31`.

### v2.2.30 – Paw Derby all-broke dead-end prompt
- When every room player is below the 10-chip minimum, show a clear notice with direct Reset stacks and two-tap End room actions instead of text alone.

### v2.2.29 – Paw Derby room modal scroll fix
- Opening the room modal resets scroll to top; kick/leave/loan return to top; a Close button always exits long settings.

### v2.2.28 – Paw Derby room rules, loans, history & leaderboard
- Post-stake stack preserved (losing 40 from 500 leaves 460); everyone must bet or skip before Start; broke players auto-skip; per-player Leave; tracked loans with auto-repay, manual repay, call loan and lender kick; per-profile room history and net-chips leaderboard.

### v2.2.27 – Paw Derby finish accuracy
- Finish line offset to the runner's nose; a leader-to-finish distance readout replaces the race clock; the result waits until every finisher has cleared the post.

### v2.2.26 – Paw Derby finish post parallax fix
- Finish post scrolls at the same world factor as the runners so each crosses at its registered finish.

### v2.2.25 – Paw Derby lane perspective
- Lanes widen and runners scale toward the viewer; scenery moves to a far horizon strip.

### v2.2.24 – Paw Derby room bet-slip recap + configurable stacks
- Per-player recap in turn after a room race; Starting chips picker (250/500/1,000/2,000 + custom 100–10,000).

### v2.2.23 – Paw Derby same-device pass & play room
- Up to 6 local players with saved profiles and separate chip stacks; lobby, player switching, per-player slips, pooled race, standings with Rematch/Exit.

### v2.2.22 – Paw Derby racer profile athlete chart
- Inline 5-axis radar (Speed, Strength, Agility, Stamina, Luck) in each racer's colour.

### v2.2.18 – Log-style Edit modal (through v2.2.21)
- Edit modal rebuilt with the Log form's controls (category tiles, item chips, payment chips, cents-first amount, calculator, clearable description); receipt thumbnail becomes a tappable zoom; Frequent List and Batch tucked under one Tools menu.

### v2.2.10 – Dashboard & Log polish (through v2.2.17)
- Friendly companion line; compact Spent/Income/Net strip; collapsible Cash flow and Spending cards; recent-description chips; Frequent List intro; note-field clear-× and validation fixes.

### v2.2.7 – Repeat & recurring spending helpers (through v2.2.9)
- Repeat chips prefill frequent spends; Monthly bills card with due-bill Log buttons; Frequent List library (save/tap/remove) with add-to-repeats pills on entries and search.

### v2.2.6 – Paw Derby commentary variation + Log Quick batch
- More per-bear commentary variants plus hot-mic jabs; the Log gets a Quick batch sheet (shared date/category/method, per-row item/amount/note, one save through the queue).

### v2.2.0 – Paw Derby broadcast commentators (through v2.2.5)
- Commentator bears (Brown, Polar, Panda) with expression sprites, a live broadcast strip, tiered event commentary, a race HUD, and biome-tied commentators.

### v2.1.18 – Bills chart group + racer profiles (through v2.1.20)
- Expandable Bills breakdown by category; tappable Other filters entries; racer profiles before betting.

### v2.1.14 – Entries full-period diary + total spending (through v2.1.17)
- Entries lists the full period; total spending counts every expense (excluding only income and transfers).

### v2.1.8 – Paw Derby unified result popup (through v2.1.13)
- One fullscreen result for every race; tap-to-skip recap; live commentary and playful result lines; payout accounting tests.

### v2.1.4 – Paw Derby fullscreen race arena (through v2.1.7)
- Larger racers, lane bands, starting lamps, a 3-2-1-GO! countdown, and a fullscreen race mode that hides the betting UI.

### v2.1.0 – Paw Derby bottom-sheet bet slip
- The slip becomes a fixed bottom sheet with a peek bar that auto-folds during races and unfolds on results.

### v2.0.0 – Paw Derby multi-bet slip
- Tap odds/racers to build a multi-bet slip; per-row stakes with steppers, combined settlement and a win dialog.

### v1.39.0 – Guided app tour
- Skip, replay and a startup toggle.

### v1.38.0 – Clearable description
- Enter focuses the amount field; persistent clear button on description fields.

### v1.37.0 – Receipt category/item inference
- Infer category/item and skip customer names as merchant.

### v1.36.0 – Dashboard motion
- Animate the hero total, category bars and trend chart.

### v1.35.0 – PDF receipts
- On-device text extraction and previews.

### v1.34.0 – Log form redesign
- Icons, calculator amount display, selection checkmarks, and a receipt camera button in the Log dock.

### v1.33.0 – Tidier entries & search
- Entries list, search row and cash-flow notes.

### v1.32.0 – Dashboard declutter
- Bills checklist and privacy toggles.

### v1.31.0 – app.js split into feature files
- One file per feature area.

### v1.30.0 – Seasonal typing intro & idle reminders
- Seasonal greeting animation, idle-gated Log reminders, clearer card chips.

### v1.29.0 – Per-bill emoji & clearer bill status
- Per-bill emoji and clearer status marks; Safari-safe receipt parsing.

### v1.28.0 – Rewards for early bills, clean months and receipts
- **Early Bird (+15 XP):** a monthly bill logged 3 or more days before its due day.
- **Clean sweep (+100 XP):** every monthly bill logged on or before its due day in one month (on top of
  the month chest).
- **Receipt bonus (+3 XP):** any entry saved with a receipt photo, whether uploaded or scanned with OCR.
- The reward toast now also calls out the month chest opening, clean sweeps, early bills and receipts,
  plus a nod when the scanner filled in the form.
- New Progress-tab celebration hints (all bills done, clean sweep, early bird, receipt trail), shown only
  when nothing needs fixing. Both the app engine (`app.js`) and the Apps Script backend (`Code.gs`) carry
  the same rules. Service worker cache bumped to `bq-v1.28.0`.

### v1.27.5 – Diary-style time on every day group
- All day groups in Dashboard → Entries (not just Today) now show the save time in bold before the item name,
  so past days read like a diary/vacation log. Entries logged on a different date than the entry date show
  their logged date too (e.g. `19 Dec 9:41 PM`). Legacy rows without Logged At keep the plain bold title.
  Service worker cache bumped to `bq-v1.27.5`.

### v1.27.4 – Tidy entry rows
- Entry descriptions are clamped to two lines with an ellipsis (full text remains in the edit modal / hover
  title) so long notes no longer push row heights around.
- Entries with a receipt photo get a subtle accent left border, tying them to the **With receipt** filter.
  Service worker cache bumped to `bq-v1.27.4`.

### v1.27.3 – Diary-style weight tweak
- Today's title line now puts the time in bold (primary text, 14px) with the item name in regular weight, so
  the timestamp reads first like a diary entry; category/meta line stays regular muted. Service worker cache
  bumped to `bq-v1.27.3`.

### v1.27.2 – Diary-style time placement
- Moved Today's save time from the meta line onto the title line, before the item name (e.g. `9:41 PM Groceries`),
  styled muted so it reads like a diary entry. Service worker cache bumped to `bq-v1.27.2`.

### v1.27.1 – Save time on Today's entries
- Entries in Dashboard → Entries **Today** group now show their save time (e.g. `9:41 PM • Food (Cash)`)
  before the category, taken from Logged At. Shown only when the entry was logged on its own date; older
  days and legacy rows without Logged At stay unchanged. Service worker cache bumped to `bq-v1.27.1`.

### v1.27.0 – Newest entries first within a day
- Dashboard → Entries still sorts newest day first, and within the same date now shows the newest logged
  entry at the top: `getExpensesInRange` (Google and Apps Script) returns `loggedAt` from column H, the
  client normalizes it to sheet wall-clock time (serial numbers, Date objects, ISO strings or text), and the
  list sorts by date desc, then Logged At desc, then Sheet row desc (pending/just-synced local entries rank
  newest when timestamps match). Older cached rows without `loggedAt` fall back to row order, so the newest
  appended row is still first. Service worker cache bumped to `bq-v1.27.0`.

### v1.26.2 – Add another needs an amount first
- **Add another** on the Log form no longer stacks a new page when the current entry has no amount yet (e.g.
  after only picking a category); it stays put and shows "Enter an amount before adding another" (or "This
  entry is still empty" for an untouched page). Service worker cache bumped to `bq-v1.26.2`.

### v1.26.1 – Save button label fix
- The Log Save button's short double-tap lock now shows **Saved ✓** instead of **Saving…**, matching the
  "Saved / Syncing to your Sheet…" toast; real sync progress stays on the top-bar pill and XP toast. Service
  worker cache bumped to `bq-v1.26.1`.

### v1.26.0 – Hold-and-release rename on Log
- Holding a category tile, More-sheet category, item chip or payment method and releasing without moving opens
  an action sheet with **Rename**. Dragging still reorders as before; right-click opens the same sheet on desktop.
  Transfers and Income categories can't be renamed here.
- **Rename item / payment method** validates unique names and warns when past entries keep the old name.
  **Rename category** bulk-renames every item in that category; if it touches multiple items, merges into an
  existing category, or affects past entries, a warning shows the counts and requires a second **Rename anyway**
  tap (Cancel to abort). Warnings reset if the name is edited.
- Renames save through `getSettings` / `saveSettings`, keep custom `bq.order` positions, `lastUsed`, and Log
  card selections in sync. Service worker cache bumped to `bq-v1.26.0`.

### v1.25.0 – Drag to reorder Log pickers
- Hold and drag (long-press on touch; drag with the mouse on desktop) to reorder the Log category tiles,
  categories in the More sheet, item chips within a category, and payment methods. Order is saved locally per
  device in `bq.order`; new categories/items/methods append at the end and removed ones are ignored. Once
  categories are reordered manually, the top 3 tiles follow that saved order (More shows the same order);
  **Reset category order** in the More sheet returns to the automatic most-used ordering.
- The same order is mirrored in the Edit-entry dropdowns. Item and method order is stored per list; Add item
  and Settings changes are reconciled automatically.
- New one-time hint (`reorder_tip`) tells Log users they can hold and drag to reorder. Service worker cache
  bumped to `bq-v1.25.0`.

### v1.24.1 – Quick-add item polish
- Quick-add item modal shows the current category as a read-only label (items always belong to the category
  picked on the Log card) and adds a **Manage items…** link that opens Bills & items with Back returning to
  Log, keeping the Log draft. Service worker cache bumped to `bq-v1.24.1`.

### v1.24.0 – Quick-add item from the Log form
- Each category's Item chips now end with **＋ New item**. Tapping it opens a small modal pre-filled with the
  current category and its usual type (e.g. Everyday for Food, Variable for Utilities); enter a name, pick or
  type a category, confirm the Type, and it is saved to Settings and selected on the current Log card without
  losing the draft. Budget and Due Day default to 0/blank and can be set later in Bills & items.
- Duplicate item names are detected (case-insensitive) and the existing item is selected instead; stale
  Settings from another device are refused with a retry message. Works in Google mode and Apps Script mode via
  the existing `getSettings` / `saveSettings` actions. Service worker cache bumped to `bq-v1.24.0`.

### v1.23.3 – Cleaner starter categories and items
- Starter Settings list tidied (in both `app.js` and `Code.gs`): "Credit Card" → "Credit Card Payment";
  "Insurance" → "Insurance Premiums"; "Health & Fitness" category → "Health" with item "Medical & Dental";
  "Road Tax & Servicing" split into "Road Tax" and "Servicing & Repairs" under Vehicle; Lifestyle split into
  "Subscriptions" (Streaming & Memberships) and "Shopping" (Shopping & Personal Care); "Misc" → "Other".
  Category icon map picks up "Health" and "Other"; old names stay mapped for existing custom sheets.
  Existing sheets are not rewritten — edit them in Bills & items if you want the same names.

### v1.23.2 – Gesture-only silent token refresh
- Google mode no longer requests a token in the background on page load or refresh (that made mobile
  browsers show a "Pop-up blocked" prompt). The `prompt: "none"` refresh now only runs during a user tap
  and only when the token is within 10 minutes of expiry; page load falls straight through to the
  "Sign in again" banner. The GIS client is preloaded in Google mode so the interactive popup and the quiet
  refresh are called synchronously inside the tap. Service worker cache bumped to `bq-v1.23.2`.

### v1.23.1 – Privacy masking fix
- Fixed a regression from the v1.22.0 P1 patch that switched regular spending amounts back to the privacy-masked
  formatter. Privacy mode again only masks cash-flow summaries (Cash flow card, Monthly trends, and Net income /
  Planned surplus in Progress → Monthly plan), while Dashboard spending totals, category breakdowns, entries,
  search results, Progress bill amounts and Planned outflow stay visible. Toggles remain in the Cash flow and
  Monthly plan card headers. Service worker cache bumped to `bq-v1.23.1`.

### v1.23.0 – One-tap receipt picker
- The Log card and Edit modal now offer a single **🧾 Add receipt** button (and **🔁 Replace** when a photo is
  attached) instead of separate Take photo / From gallery buttons. The file input has no `capture` attribute,
  so the phone's own sheet offers camera, photo library and files. Service worker cache bumped to `bq-v1.23.0`.

### v1.22.2 – Seasonal wording pass
- Seasonal top-bar messages refreshed with drier, more creative phrasing (Easter and Christmas keep their
  devotional wording unchanged).
- The Progress bill reminder (`due_window`) gets a short seasonal one-liner while a seasonal theme is active,
  applied at display time in `renderHints_` so it works in both Google and Apps Script modes. Service worker
  cache bumped to `bq-v1.22.2`.

### v1.22.1 – Casual bill reminders
- The due-date hint on Progress now speaks plainly: *"N bill(s) past due (names). Paid already? Log it so the
  nagging stops."* or *"N bill(s) due soon (names). Paid? Log it before it turns into a nag."* Same wording in
  `app.js` and `Code.gs`. `APP_VERSION` and service worker cache bumped to `1.22.1` / `bq-v1.22.1`.

### v1.21.3 – Cleaner Log screen
- Removed the redundant “Connected to 'Budget Quest' in your Drive” / “Created 'Budget Quest' in your
  Drive” toast after Google sign-in — the top-bar **✓ Synced** pill already shows connection status.
- Removed the “Log expense” heading from the Log tab so the form starts higher and matches the
  card-first layout of Dashboard/Progress. Service worker cache bumped to `bq-v1.21.3`.

### v1.21.2 – Smooth Google sign-in handoff
- Google sign-in now shows a full-bleed, theme-matched overlay (logo, status, spinner) from the tap until
  the first Log frame has painted, covering the setup card while the Google popup/return and Drive/Sheets
  bootstrap run. Status updates through "Opening your Budget Quest spreadsheet…" and "Loading your Budget
  Quest data…"; a **Cancel** control (during the Google step) aborts cleanly and ignores late callbacks.
- Setup/auth view uses `min-height: 100dvh` (with `100vh` fallback), horizontal clipping and
  `env(safe-area-inset-*)` padding; `html/body` also clip horizontal overflow to avoid edge gaps during
  Android browser dismissal. Service worker cache bumped to `bq-v1.21.2`.

### v1.21.1 – OCR scan prompt and stop control
- Tapping **🧾 Scan receipt** / **🖼️ Scan from gallery** now opens a confirmation dialog explaining that
  OCR runs on-device, the photo stays private, and that the first scan downloads ~36 MB and can take up to
  30 seconds. Options: **Scan now**, **Add photo (no scan)** (attaches the photo without OCR and lets the
  user fill fields manually), or **Cancel**. After the first completed scan (`bq.ocrUsed`) the prompt
  shortens the timing note.
- While scanning, the status explains the wait and offers **Stop scanning** (keeps the photo, cancels the
  status/result, manual entry continues). Service worker cache bumped to `bq-v1.21.1`.

### v1.21.0 – PP-OCRv4 on-device receipt scanning
- Replaced Tesseract.js with **PP-OCRv4 (PaddleOCR)** running on-device via ONNX Runtime Web + OpenCV.js
  (bundled in `ocr/ppocr/`, models `ch_PP-OCRv4_det/rec` and dictionary vendored). Much more accurate on
  receipt photos: tested on the faded 99 Speed Mart receipt, it reads `NET TOTAL RH 30.70`, item lines and
  the `08-12-26` date. Loaded lazily (~36 MB total on first scan, cached by the browser afterwards).
- PP-OCR line confidences are passed to the parser; low-confidence noise lines are ignored for merchant
  extraction. Existing amount/date/parser heuristics retained.
- Removed the previous Tesseract assets and updated `ocr/README.md` + privacy policy attribution. Service
  worker cache bumped to `bq-v1.21.0`.

### v1.20.0 – Filter entries with receipts
- Dashboard **Entries** now has a **📷 With receipt** filter chip (Google mode). It shows only entries
  that have a receipt photo attached, searches across the selected period, works together with the text
  and category filters, and clears with the existing **Clear** link. Service worker cache bumped to
  `bq-v1.20.0`.

### v1.19.1 – Better receipt OCR and gallery scanning
- Receipt area now offers **🧾 Scan receipt** (camera) and **🖼️ Scan from gallery**; both compress, attach
  and run OCR automatically (replacing the separate photo-only buttons). Rescan / Gallery / Remove stay
  available on the preview.
- OCR preprocessing switched from contrast-stretch to a **bright-paper threshold** (90% of the 90th
  percentile luminance) and Tesseract runs in single-block mode (`PSM 6`), which reads faded thermal receipts
  much better (tested against a real 99 Speed Mart receipt: NET TOTAL RM 30.70 now reads cleanly).
- Total parser is more tolerant of OCR noise (RH/RN for RM, O/0/I/1/S/5/B/8 confusions, spaced decimals
  like `30. 70`) and sanity-checks a misread total against item amounts; merchant extraction rejects noisy
  item/price lines.
- Service worker cache bumped to `bq-v1.19.1`.

### v1.19.0 – On-device receipt scan (OCR)
- Log card **🧾 Scan receipt** button (Google mode, online): opens the camera, compresses the photo,
  attaches it as the receipt, then runs **Tesseract.js 7** locally in the browser (vendored under `ocr/`,
  English LSTM model) to read the receipt. Progress is shown in the card; no image or OCR text leaves the
  device except the receipt upload to the user's Drive.
- Parsed fields pre-fill only empty/untouched inputs: **amount** (prefers GRAND TOTAL / TOTAL / JUANLAH /
  AMOUNT DUE lines, ignoring subtotal/tax/cash lines; falls back to the largest amount), **date** (ISO,
  D/M/Y, month names; ignores expiry/future dates) and **description** (first plausible merchant line).
  Shows a "check before saving" note; the user can edit anything or remove the photo.
- OCR assets load lazily on first scan (≈15 MB total, cached by the browser), keeping normal app startup
  small. Includes Tesseract.js/core/eng-model license files and `ocr/README.md` attribution.
- Service worker cache bumped to `bq-v1.19.0`.

### v1.18.1 – Receipt camera or gallery picker
- Receipt attachment now offers two explicit choices on the Log card and Edit modal: **📷 Take photo** (opens
  the camera) and **🖼️ From gallery** (opens the photo library/file picker), instead of camera-only capture.
- Service worker cache bumped to `bq-v1.18.1`.

### v1.18.0 – Receipt photos in Google Drive
- Google mode can attach one receipt photo per entry: a **📷 Add receipt** control on the Log card opens
  the camera/file picker, compresses the image in the browser (1600px long edge, JPEG), uploads it directly
  to a visible **Budget Quest Receipts** folder in the user's Drive, and stores only the Drive file ID in
  the new Expense Log column J (`Receipt File ID`, schema v4). Apps Script mode and offline saves do not
  attach photos (online-only, Google mode only).
- Receipts upload before the entry is saved; a failed upload keeps the form and reports the error. Entries
  show a 📷 badge that opens a full-screen viewer, and Edit entry lets you view, add, replace or remove the
  receipt (old images move to Drive trash). Deleting an entry trashes its receipt; `Code.gs` schema v4 adds
  the J header and keeps the sheet layout compatible.
- Service worker cache bumped to `bq-v1.18.0`.

### v1.17.2 – Tidier Settings, payment grid, Sign out

- Settings now opens with Bills & items, then Connection, then a collapsed Seasonal theme row (it shows the current choice, for example "Auto · Christmas").
- Switch mode and the Drive copy button moved under "Advanced" and have plainer names.
- "Sign out" sits alone at the bottom, for both storage modes. The two-tap confirm now says how many entries haven't synced yet.
- "Paid with" shows every payment method in a grid instead of a sideways scroll.
- Service worker cache bumped to `bq-v1.17.2`.

### v1.17.1 – More devotional Christmas and Easter messages

- Christmas messages follow the season: Advent (18-23 Dec), Christmas Eve, Christmas Day and the days after.
- Easter messages follow Holy Week: Palm Sunday, Holy Thursday, Good Friday, Holy Saturday, then Easter Sunday and Monday.
- Holy Week is solemn: a cross icon, liturgical purple and no emoji burst. Easter Sunday brings back the dove and spring colours.
- Service worker cache bumped to `bq-v1.17.1`.

### v1.17.0 – Ten more festival themes (Malaysian festivals and popular days)
- New automatic themes, each with its own colours (light and dark), header emoji animation, an emoji burst
  and greetings: **Hari Raya Aidilfitri**, **Chinese New Year**, **Deepavali**, **Merdeka / Malaysia Day**,
  **Easter**, **Hari Raya Haji**, **Kaamatan and Gawai** (30 May to 2 Jun), **Mid-Autumn**, **Halloween** and
  **Valentine's Day**. Christmas and New Year are unchanged. Settings -> Seasonal theme has a chip for each,
  plus Auto and Off.
- Moving dates are worked out on the device (no network, no yearly table): the browser's Islamic civil
  calendar for Raya and Raya Haji, its Chinese calendar for Chinese New Year and Mid-Autumn, the Gregorian
  computus for Easter, and a new-moon calculation (Meeus ch. 49) for Deepavali (first new moon on or after
  18 Oct, festival the day before; matches Malaysian dates 2019-2027). Dates can differ by about a day from
  the announced ones; the multi-day windows absorb that. If a browser lacks a calendar, that theme stays off.
- Windows overlap in a few places, so the first match wins in this order: Raya, Valentine's, Chinese New
  Year, Raya Haji, Kaamatan and Gawai, Mid-Autumn, Merdeka, Deepavali, Halloween, Easter, Christmas, New
  Year. Valentine's takes 10-14 Feb, but only the 14th inside the Chinese New Year window and never over its
  core days; Mid-Autumn week sits inside Merdeka with Malaysia Day (16 Sep) still shown; Halloween only
  applies once Deepavali has finished.
- Service worker cache bumped to `bq-v1.17.0`.

### v1.16.1 – Log tab no longer adds a row; new Log icon
- Tapping the **Log** tab while already on Log now just stays on Log (and scrolls to top) instead of
  adding a blank entry page; use **+ Add another** in the dock to add pages.
- Swapped the Log tab icon from ➕ to 📝 so it reads as the logging screen rather than an add action.
- Service worker cache bumped to `bq-v1.16.1`.

### v1.16.0 – Visual payment method chips
- Payment method chips now show a small keyword-based icon (💵 cash, 💳 cards, 🏦 bank/online transfer,
  👛 e-wallets, 🏷️ fallback) on the Log form and in the Edit entry payment-method dropdown. Methods stay
  free text in Settings; no schema change.
- The Log payment-method row is now a compact single horizontal scroller (selected method auto-scrolled
  into view), saving vertical space on small phones.
- Service worker cache bumped to `bq-v1.16.0`.

### v1.15.1 – Align swipe preview vertically
- Fixed the small vertical jump when a swipe finished (visible Log → Dashboard): the incoming view was
  positioned slightly lower during the drag because the Log heading's top margin collapsed out of the
  view, then moved up once it became the static view. Views now establish their own formatting context
  (`.view { display: flow-root; }`) so the drag preview and committed view line up exactly.
- Service worker cache bumped to `bq-v1.15.1`.

### v1.15.0 – Smooth finger-following tab swipes
- Swiping between Log, Dashboard and Progress now drags the current and adjacent views live with your
  finger, then snaps forward on a clear swipe/flick or springs back otherwise (no abrupt swap). The Log
  action dock slides with the Log view; views are clipped inside a `#views` track.
- Swipes starting on the Log amount field work as a swipe surface, while other text inputs still keep
  native caret/selection drag. Vertical scrolling cancels the gesture, edge swipes stay with the OS/browser,
  and reduced-motion users get a direct switch without slide animation.
- Service worker cache bumped to `bq-v1.15.0`.

### v1.14.1 – Swipe from the Log amount area
- Swipes starting on the Log amount field now switch tabs too (previously all `input` elements were ignored,
  which made swiping on the large RM amount area appear broken). Text inputs elsewhere still keep their
  normal caret/selection behaviour, and switching by swipe blurs the active field so the keyboard closes.
- Service worker cache bumped to `bq-v1.14.1`.

### v1.14.0 – Swipe between tabs
- Swipe left/right on the main content to move between **Log → Dashboard → Progress** (and back), clamped at
  the ends. Ignores edge swipes reserved by the OS/browser, inputs, modals/sheets and horizontally
  scrollable controls; vertical scrolling and taps are unaffected. Includes a subtle slide transition that
  respects reduced-motion settings.
- Service worker cache bumped to `bq-v1.14.0`.

### v1.13.1 – Privacy mode defaults on and targets income summaries
- Privacy mode is now **on by default** (`bq.private`, remembered when toggled) and only masks the
  income/cash-flow summaries: Cash flow amounts, Monthly trends figures/labels, and Net income / Planned
  surplus in Progress → Monthly plan. Entries, Spending by category, Dashboard spending totals, Progress
  bill amounts and search results stay visible.
- Replaced the ambiguous top-bar eye icon with labelled **🙈 Show amounts / 👁️ Hide amounts** buttons in the
  Cash flow and Monthly plan card headers (both toggle the same global state).
- Service worker cache bumped to `bq-v1.13.1`.

### v1.13.0 – Privacy mode and calmer Cash flow
- Added a top-bar **Privacy mode** eye toggle (`bq.private`, remembered across refreshes) that masks displayed
  money amounts as `RM ••••` across Dashboard, Progress, Entries, category breakdowns, trends, Search, pending
  queue and the Bills & items list in one tap, while keeping percentages, bars, counts and relative labels.
  The active Log form amounts stay visible so logging still works.
- Softened the Cash flow hierarchy: the headline now leads with the relative status ("You're ahead/behind")
  and the kept percentage, with the net, income and expenses figures moved to smaller secondary text.
- Service worker cache bumped to `bq-v1.13.0`.

### v1.12.0 – Today-first Entries list
- Dashboard Entries now has a **Today / Period** toggle (defaulting to Today when the selected period includes
  today). Today shows only today's entries with a one-tap link to show the whole period when empty.
- Entries are grouped by date with collapsible day headers showing the entry count and daily total
  (Today/Yesterday/short date labels). The newest day is open by default and older days collapse; active
  search or category filters expand results across the period.
- Removed the redundant Edit button on entry rows (the row and chevron remain tappable) and showed the entry
  count and total for the active Entries scope. Service worker cache bumped to `bq-v1.12.0`.

### v1.11.2 – Contextual hints and Dashboard polish
- Added contextual hints on Dashboard (pace drift, category spike, descriptions, unmapped items) and
  Progress (due-window, streak/quiet-day, first log), sharing the same ranking and cooldown state as Log.
  The empty-checklist hint is skipped on Progress because it already has an empty state with an Add button.
- Fixed the Cash flow header wrapping (period moved below the title, trends button kept on one line),
  unified the Dashboard segmented control's selected style with the filter chips, and formatted Progress
  month headings like "December 2026" to match Dashboard.
- Service worker cache bumped to `bq-v1.11.2`.

### v1.11.1 – Hint and banner polish
- Softened the Log hint style to a compact neutral info card with a lightbulb marker instead of the amber
  warning look, and tightened the seasonal greeting banner. Improved disabled Save button contrast in dark
  and seasonal themes. Service worker cache bumped to `bq-v1.11.1`.

### v1.11.0 – Smarter Log hints
- Hints are now computed deterministically with the game state in both `app.js` and `Code.gs` and returned
  as a small `hints[]` array: setup blocker (empty bill checklist), pace drift (variable spend ≥20% above
  the same point last month, after day 7 and at least RM 50), category spike (≥40% of month-to-date
  spending and ≥20 points above last month's share), quiet-day/streak nudges, soft due-window reminders,
  blank descriptions in the last 7 days, and items no longer in Settings. A device-side hint flags entries
  stuck in the offline queue for over 48h or with sync errors.
- The Log tab shows at most two ranked hints (setup > sync > pace/anomaly > gentle nudge). Non-critical
  hints have a cooldown (5 days for gentle, 7 for pace/anomaly) stored in `bq.hints`, reset when the
  underlying state changes; setup/sync blockers stay visible until resolved. `bq.hints` is cleared on sign
  out. Apps Script mode needs the updated `Code.gs` deployed for the new hints.
- Service worker cache bumped to `bq-v1.11.0`.

### v1.10.1 – Generic hosting references
- Removed the hosting-provider attribution links from the setup screen, app footer and privacy page, and
  dropped the unused `.powered` styles.
- Updated hosting notes and comments (README, `privacy.html`, `config.example.js`, `app.js`) to refer to a
  generic static host, and kept the privacy policy host description generic. Service worker cache bumped
  to `bq-v1.10.1`.

### v1.10.0 – Seasonal themes
- Automatic **Christmas** (Dec 18–27) and **New Year** (Dec 28–Jan 3) themes: festive colours in light and
  dark mode, a thin accent under the top bar, a small greeting banner on the Log tab (dismissible for the
  day), and a short burst of snow or sparkles when you save a log, preview a theme or unlock a reward.
- Settings → **Seasonal theme** switches between **Auto** (follows the phone's date), **Off**, **Christmas**
  and **New Year**. Preferences are stored locally (`bq.season`, `bq.seasonX`); animations are skipped when
  the device asks for reduced motion.
- Service worker cache bumped to `bq-v1.10.0`.

### v1.9.10 – Cents-first amount entry
- The Log form amount field now shifts digits in from the right like a payment terminal: typing 1, 0, 5, 0
  shows 0.01, 0.10, 1.05, 10.50; Backspace removes the last digit. Typing `.` or `,` switches that field to
  normal decimal typing so `17.5` works as expected; pasted amounts are read as normal values.
- Edit / budget / income fields keep the v1.9.9 text input with decimal keypad.
- Service worker cache bumped to `bq-v1.9.10`.

### v1.9.9 – Mobile money inputs and keyboard fixes
- Money fields switched from `type="number"` to text inputs with `inputmode="decimal"`, because some phone
  keyboards offer `,` as the decimal key and reject it in number inputs. `cleanMoney()` reads `.` or `,`
  decimals, pasted amounts such as `1,050.00` or `RM 1.050,50`, and limits amounts to 2 decimals / 7 whole
  digits with no leading zeros.
- Focused fields scroll into view above the software keyboard and the sticky Save dock; tapping responds
  immediately (`touch-action: manipulation`), overlays contain overscroll, and money fields use tabular digits.
- Service worker cache bumped to `bq-v1.9.9`.

### v1.9.8 – Income tracking and cash flow
- New **Income** item type (starter items *Salary* and *Other Income*) added to `Code.gs` and `app.js`; the
  v3 schema upgrade adds them to existing Settings tabs if none are present. Income is listed but never
  counted as spending, XP or bills.
- Log cards get an **Expense / Income** switch. Income pins the category to the Income category and shows
  Income items.
- Dashboard **Cash flow** card shows income received, expenses and net for the selected period; **Monthly
  trends** charts the last four months of income vs expenses with month selection and short insights.
- Setup and connection copy tightened; Progress XP line now reads "XP earned" with the start date as a tooltip.

### v1.9.7 – Log nudges and Save guard
- **Save** stays disabled until at least one entry has an amount above 0, showing *Enter an amount* rather
  than *Save · RM 0.00*.
- A single nudge above the Log cards covers the first log, keeping a streak, days since the last log, and
  bills still to log after the 15th (`lastLogged` returned by `Code.gs`).
- Setup and Settings wording simplified (Google sign-in as the main path, Apps Script as *Advanced*);
  service worker cache bumped to `bq-v1.9.7`.

### v1.9.6 – Sign-out clears account caches
- Sign out / Disconnect now also clears the remembered form defaults (`bq.last`, which can hold custom
  item and payment-method names such as card digits) and category counts (`bq.catCount`), in addition to
  `bq.cfg`, `bq.opts`, `bq.game` and the dashboard cache. A different account signing in on the same
  browser starts from a clean slate. The offline queue is still kept on purpose for unsigned entries.

### v1.9.5 – Open source plan readiness
- Added `CODE_OF_CONDUCT.md` (Contributor Covenant 2.1) at the repo top level and linked it from the README.
- Added a hosting-provider attribution link to the setup screen, the app footer and the privacy page
  (required by the host's open-source hosting plan at the time).

### v1.9.4 – Login polish and refresh fixes
- Setup / sign-in screen now uses the same green top bar and card style as the rest of the app.
- After signing in (Google or Apps Script) the app always opens on the Log tab. Settings / Search overlays
  are no longer saved as the restore tab, so a reload can't land you on Settings.
- The Google access token is kept in `sessionStorage` for the current tab, so pull-to-refresh / reload no
  longer looks like an expired sign-in. The app no longer opens the GIS popup automatically on load (which
  Chrome blocks and reports as "Pop-up blocked"); sign-in only opens from the **Sign in again** button.

### v1.9.3 – Privacy policy page
- New standalone **`privacy.html`** covering what the app accesses (`drive.file` scope only), on-device
  storage, the Google API Services User Data Policy / Limited Use disclosure, deletion and revocation.
  Linked from the setup screen and Settings. Use its URL (`https://<your-site>/privacy.html`) as the
  privacy policy link for Google OAuth verification.
- Service worker caches `privacy.html` and serves it directly for `/privacy.html` navigations.

### v1.9.2 – Public credit without email
- Public author credit now shows **Abe Luther** only — the email address was removed from `README.md`,
  `LICENSE`, `app.js`, `Code.gs`, the Settings page and version notes.

### v1.9.1 – Client id kept out of Git
- The Google OAuth client id now lives in a local, **gitignored `config.js`** (`window.BQ_CONFIG.googleClientId`),
  loaded before `app.js`. Copy `config.example.js` to `config.js` to set it.
- `config.js` still ships when the folder is uploaded to a static host; a missing `config.js` falls back to
  the placeholder and Google mode stays disabled with the friendly message. No `SHELL` change in the service worker.

### v1.9.0 – Shareable and safer Google mode
- **Generic starter data.** New Google sheets (and `Code.gs` for new Apps Script setups) now start with generic
  bills, 0 budgets, 0 income and generic payment methods. No personal data is bundled in the app.
- **Logged At is written in the sheet's own time zone** (`yyyy-MM-dd HH:mm:ss`) and read back even if Sheets
  keeps it as text, so the same-day XP bonus and *Same-Day Logger* badge survive a refresh and never shift day.
- **Google script loads only when needed** (Google mode), not for Apps Script users.
- **Quiet sign-in renewal** uses `prompt: "none"` with a 10 second limit, then shows the *Sign in again* banner
  instead of hanging.
- Author credit and MIT `LICENSE` added: Abe Luther.

### v1.8.0 – Bills & items editor
- New in-app **Bills & items** editor, opened from **Edit** on the Progress *Bills cleared* card (or
  **+ Add your monthly bills** when there are no monthly bills yet) and from **⚙️ → Edit bills & items**.
  Add, edit or delete bills and other items, move an item in/out of the monthly checklist (changing its Type),
  and edit income, game start date and payment methods — no manual Sheet editing needed.
- **Risky changes are explained before saving**: deleting/renaming an item with logged entries, joining or
  leaving the checklist, Type or Due Day changes on used items, and start-date changes show a warning list; the
  button becomes **Save anyway** and a second tap saves. Past entries are not rewritten; XP, badges, bills and
  Dashboard are recalculated.
- **Stale check** in both modes (read-before-write): if another device changed Settings first the save is
  refused with a **Reload** button. Leaving with unsaved changes needs a second Back tap.
- Progress shows an **empty-state card** with *Add your monthly bills* when no item is Fixed/Variable.
- **New actions** `getSettings` / `saveSettings` in Google mode and in the shipped
  `budget-quest-app/Code.gs`. Apps Script mode needs that `Code.gs` pasted and deployed as a **New version**
  for the editor; an older deployment shows plain update instructions.

### v1.7.4 – Small-screen and Settings polish
- Narrow phones (≤ 400 px): slightly smaller top-bar icon buttons, tighter spacing and a smaller sync pill so
  the title stays readable and the ⚙️ button never gets squeezed, even with a long "Offline · N waiting" pill.
- The *Test connection* result and the *Copy my Apps Script Sheet* summary in Settings are no longer cleared
  by a background refresh or the install prompt — only when the connection itself changes (sign out / switch mode).
- Bigger tap area on the *"I already use an Apps Script URL + key"* link on the setup screen.
- Dashboard → Custom: picking a From/To date while the previous range is still loading is no longer overwritten
  by the late response.

### v1.7.3 – Settings page and clearer tab name
- Settings (connection details, Test connection, Switch mode, Copy my Apps Script Sheet to Google Drive,
  Sign out / Disconnect) now lives on its own page opened with the **⚙️** button in the top bar, with a back
  arrow like Search — it is no longer buried at the bottom of the Game tab. The migration success message
  stays visible on that page after the copy finishes.
- The **Game** tab is renamed **Progress** (🏆) — same content: level, XP, streak, bills cleared, monthly
  plan and badges.

### v1.7.2 – Simpler setup screen
- The setup screen now leads with the single **"Sign in with Google (easiest)"** button. The Apps Script
  URL + key option is a small underlined link underneath that expands the form when tapped (the pairing
  link and reconnect-after-key-change behaviour are unchanged). Apps Script mode is still fully available.

### v1.7.1 – Copy your Apps Script Sheet to Google Drive
- New **"Copy my Apps Script Sheet to Google Drive"** button in Settings (Apps Script mode). It reads the old
  Sheet through a new read-only `exportAll` Apps Script action, copies Settings + every entry (with Entry ID,
  Logged At and Old Payee) into the Google-mode spreadsheet, checks the result and switches the app over.
  The old Sheet is never changed, and running it again skips rows already copied.
- **Requires the updated `budget-quest-app/Code.gs`** pasted into Apps Script and deployed as a **New
  version** once. Without it the button shows instructions and changes nothing.
- `budget-quest-app/Code.gs` is the original `Code.gs` plus the new `exportAll` action; nothing else changed.

### v1.7.0 – Google mode
- New optional **Google mode**: sign in with Google, the app creates/uses its own "Budget Quest" spreadsheet
  in your Drive (`drive.file` scope only). `config.js` (from `config.example.js`) must be set first.
- Both backends sit behind the same `api(action, args)` interface and return identical response shapes;
  the Apps Script server logic was ported to the browser (`Code.gs` function names are noted in comments).
- Setup screen with two choices, Settings with open-Sheet / Test connection / Sign out / Switch mode,
  privacy statement, re-auth banner, service worker never caches Google requests.
- Offline queue, optimistic edit/delete with rollback, dashboard cache and all dashboard/game features
  are unchanged.

### v1.6.0 – Dashboard redesign
- Month / Week / Custom views with ‹ › navigation and a comparison against the previous period.
- "Everyday spending" (default) vs "All spending". Needs the updated **Code.gs**: replace it in Apps Script, then Deploy → Manage deployments → Edit → **New version**. Without it the app still works and just shows all spending.
- While a month/week is in progress it compares like for like (1–15 Dec vs 1–15 Nov); switch to "Full month" to compare whole periods.
