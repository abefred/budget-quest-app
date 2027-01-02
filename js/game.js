"use strict";
/*! Badjet · © 2026 Abe Luther · MIT License */
// game.js — Progress tab: level, XP, streak, monthly checklist and badges.
  // ======================= game =======================
  let showCleared = false; // Progress: whether the already-logged bills are expanded
  function toggleCleared() { showCleared = !showCleared; renderGame(); }

  function renderGame() {
    renderConnection();
    renderHints_();
    const g = game;
    if (!g) return;
    $("lvlTitle").textContent = `Lv ${g.level} · ${g.title}`;
    $("lvlSub").textContent = `${g.xp} XP earned`;
    $("lvlSub").title = `Counting from ${g.startStr}`;
    $("streakBox").textContent = `🔥 ${g.streak.current} day${g.streak.current === 1 ? "" : "s"}`;
    const span = Math.max(1, g.nextLevelXp - g.levelStartXp);
    $("xpFill").style.width = Math.min(100, Math.max(0, ((g.xp - g.levelStartXp) / span) * 100)) + "%";
    $("xpToNext").textContent = `${g.nextLevelXp - g.xp} XP to Level ${g.level + 1} · best streak ${g.streak.longest} day(s)`;

    const b = g.bills;
    $("billsMonth").textContent = monthName(b.month + "-01");
    const billsBar = $("billsBar"), billsEmpty = $("billsEmpty"), chest = $("chestNote");
    const unsetHtml = (b.unset || []).map(i => `
          <div class="bill-row">
            <div><div class="bill-name">${billEmoji(i.item, i.category)} ${esc(maskNo(i.item))}</div><div class="bill-meta">${esc(i.category)} · not tracked yet</div></div>
            <button type="button" class="btn small" data-setbill="1">Set amount</button>
          </div>`).join("");
    if (!b.total) {
      // With no bills at all the setup_bills hint above already carries the reminder, so the card
      // keeps only the Add button instead of repeating the message.
      const hasUnset = !!(b.unset || []).length;
      $("billsCount").textContent = hasUnset ? "Set an amount to start tracking an item." : "";
      $("billsCount").hidden = !hasUnset;
      billsBar.hidden = true;
      billsEmpty.hidden = false;
      $("billsList").innerHTML = unsetHtml;
      billsBar.hidden = !unsetHtml;
      $("billsFill").style.width = "0%";
      chest.hidden = true;
    } else {
      billsBar.hidden = false;
      billsEmpty.hidden = true;
      $("billsCount").hidden = false;
      $("billsCount").textContent = `${b.cleared} of ${b.total} monthly items logged`;
      const fill = $("billsFill");
      fill.style.width = (b.cleared / b.total) * 100 + "%";
      fill.className = "bar-fill bill-fill" + (b.cleared === b.total ? " done" : "");

      // Status sits on the right with a distinct shape (not just a colour); the bill's own emoji leads the row.
      const mark = {
        paid: ["✅", "Logged"], late: ["✅", "Logged late"], overdue: ["⚠️", "Overdue"],
        "due-soon": ["⏳", "Due soon"], pending: ["▫️", "Not logged yet"]
      };
      const isDone = i => i.status === "paid" || i.status === "late";
      const billRow = i => {
        const dueOrd = d => {
          d = Number(d) || 0;
          const suf = (d % 100 >= 11 && d % 100 <= 13) ? "th" : (d % 10 === 1 ? "st" : d % 10 === 2 ? "nd" : d % 10 === 3 ? "rd" : "th");
          return d + suf;
        };
        let meta = i.category + (i.dueDay ? " · due " + dueOrd(i.dueDay) : "");
        if (i.status === "late") meta += " · logged late";
        if (i.status === "overdue") meta += " · overdue";
        if (i.status === "due-soon") meta += " · due soon";
        const done = isDone(i);
        return `
          <div class="bill-row bill-${i.status}">
            <div class="bill-info"><div class="bill-name">${esc(maskNo(i.item))}</div><div class="bill-meta">${esc(meta)}</div></div>
            <div class="bill-right">
              <div class="bill-amt">${i.paid > 0 ? rmv(i.paid) : "~" + rmv(i.budget)} <span class="bill-mark" role="img" aria-label="${mark[i.status][1]}" title="${mark[i.status][1]}">${mark[i.status][0]}</span></div>
              ${done ? "" : `<button type="button" class="btn small primary bill-log" data-logbill="${esc(i.item)}" data-logcat="${esc(i.category)}">Log</button>`}
            </div>
          </div>`;
      };
      const open = b.items.filter(i => !isDone(i)), done = b.items.filter(isDone);
      $("billsList").innerHTML = open.map(billRow).join("") + unsetHtml +
        (done.length ? `<button type="button" class="link-btn cleared-toggle" data-togglecleared="1" aria-expanded="${showCleared}">${showCleared ? "Hide" : "Show"} ${done.length} logged ${showCleared ? "▴" : "▾"}</button>` +
          (showCleared ? done.map(billRow).join("") : "") : "");

      chest.hidden = false;
      chest.className = "chest" + (b.chestEarned ? " got" : "");
      chest.textContent = b.chestEarned
        ? `🎁 All items logged this month. +${b.chestXp} XP chest earned!`
        : `🎁 Log all ${b.total} monthly items to open the +${b.chestXp} XP chest.`;
    }

    if (g.plan && g.plan.income > 0) {
      $("planCard").hidden = false;
      $("planGrid").innerHTML = `
        <div class="p-col p-col-net"><div class="p-val">${rmv(g.plan.income)}</div><div class="p-lab">Net income</div></div>
        <div class="p-col p-col-out"><div class="p-val">${rm(g.plan.plannedOutflow)}</div><div class="p-lab">Planned outflow</div></div>
        <div class="p-col p-col-sur"><div class="p-val">${rmv(g.plan.plannedSurplus)}</div><div class="p-lab">Planned surplus</div></div>`;
    } else {
      $("planCard").hidden = true;
    }

    // Unlocked badges get a coloured ring (one colour per badge); locked ones stay neutral slate.
    $("badges").innerHTML = g.badges.map((x, idx) => {
      const p = badgeProgress_(g, x);
      const bc = x.earned ? (BADGE_COLORS[x.id] || BADGE_COLORS_CYCLE[idx % BADGE_COLORS_CYCLE.length]) : "";
      const extra = x.earned
        ? '<div class="b-status">✓ Unlocked</div>'
        : (p ? '<div class="b-prog" role="progressbar" aria-label="' + esc(x.name + " progress") + '" aria-valuemin="0" aria-valuemax="' + p.target + '" aria-valuenow="' + p.cur + '"><div class="b-prog-bg"><span class="b-prog-fill" style="width:' + p.pct + '%"></span></div></div><div class="b-prog-txt">' + esc(p.label) + '</div>' : "");
      return `
      <div class="badge ${x.earned ? "" : "locked"}"${bc ? ' style="--bc:' + bc + '"' : ''}>
        <div class="b-icon">${esc(x.icon)}</div><div class="b-name">${esc(x.name)}</div><div class="b-desc">${esc(x.desc)}</div>${extra}
      </div>`;
    }).join("");
    if (typeof renderRecurringLog_ === "function") renderRecurringLog_();
    if (typeof renderDerby_ === "function") renderDerby_();
    if (typeof tutorialSyncWithData_ === "function") tutorialSyncWithData_();
    if (typeof renderMovesCard_ === "function") renderMovesCard_();
  }

  const BADGE_COLORS = { first_log: "#58dfa3", streak7: "#fb923c", streak30: "#38bdf8", same_day_10: "#facc15", responsible: "#a78bfa" };
  const BADGE_COLORS_CYCLE = ["#58dfa3", "#fb923c", "#facc15", "#a78bfa", "#38bdf8"];

  // Progress toward a locked badge, e.g. "2 / 30 days". Prefers the cur/target the game state
  // computes; falls back to streak/bills values when an older cached state lacks them.
  function badgeProgress_(g, x) {
    if (!x || x.earned || x.id === "first_log") return null;
    let cur = typeof x.cur === "number" ? x.cur : null;
    let target = Number(x.target) > 0 ? Number(x.target) : null;
    if (cur == null || !target) {
      if (x.id === "streak7") { cur = Math.min((g.streak && g.streak.longest) || 0, 7); target = 7; }
      else if (x.id === "streak30") { cur = Math.min((g.streak && g.streak.longest) || 0, 30); target = 30; }
      else if (x.id === "responsible" && g.bills && g.bills.total > 0) { cur = g.bills.cleared; target = g.bills.total; }
    }
    if (cur == null || !target) return null;
    const pct = Math.max(0, Math.min(100, Math.round((cur / target) * 100)));
    const unit = x.id === "same_day_10" ? "entries" : x.id === "responsible" ? "bills this month" : "days";
    return { cur: cur, target: target, pct: pct, label: cur + " / " + target + " " + unit };
  }

  let connKey = null; // mode|target last drawn, so a plain re-render doesn't wipe Test/Sign-in results

  function renderConnection() {
    const g = !!(cfg && cfg.mode === "google");
    let host = "";
    try { host = cfg && cfg.url ? new URL(cfg.url).host : ""; } catch (e) { host = ""; }
    $("connInfo").textContent = (g ? "Connected to Google Drive · " : (cfg && host ? "Connected to " + host + " · " : "")) + "app v" + APP_VERSION;

    // Settings rows: connected account / open the Sheet in Google / sign out / switch mode / disconnect.
    // (The drive.file scope doesn't reveal the user's email address, so the account row names the
    // storage rather than an email — asking for the email would need a broader sign-in scope.)
    $("connAccount").textContent = g ? "Google Drive (signed in on this device)" : (host || "Apps Script web app");
    $("connMode").textContent = g ? "Google Drive: saved to your own spreadsheet" : "Apps Script: your own web app link";
    if ($("connVersion")) $("connVersion").textContent = "web v" + APP_VERSION;
    $("openSheetRow").hidden = !g;
    if (g) $("openSheetBtn").href = "https://docs.google.com/spreadsheets/d/" + encodeURIComponent(cfg.spreadsheetId) + "/edit";
    $("signOutBtn").hidden = !g;
    $("disconnectBtn").hidden = g;
    $("migrateBtn").hidden = g;
    $("installBtn").hidden = !installEvent;
    // Only clear the result messages when the connection itself changes (sign out / switch mode),
    // not when this runs again for a background refresh or the install prompt on the same Settings page.
    const key = (g ? "google|" + cfg.spreadsheetId : "apps|" + (cfg && cfg.url || "")) + "|" + !!cfg;
    if (key !== connKey) {
      connKey = key;
      const box = $("testConnMsg");
      if (box) box.hidden = true;
      const mbox = $("migrateMsg");
      if (mbox) mbox.hidden = true;
    }
    if (typeof renderTourSettings_ === "function") renderTourSettings_();
  }

  // Plain-language connection check (offline / not signed in / token expired / sheet missing / quota).
  async function testConnection() {
    const box = $("testConnMsg");
    const btn = $("testConnBtn");
    if (btn.disabled) return;
    const say = (text, kind) => {
      box.hidden = !text;
      box.className = "msg " + (kind || "");
      box.textContent = text || "";
    };
    btn.disabled = true;
    say("Checking…", "");
    try {
      if (!navigator.onLine) throw new ApiError("You're offline.", "network");
      if (!cfg) throw new ApiError("Not connected.", "no_cfg");
      if (cfg.mode === "google" && !gAuth.valid()) {
        try { await gAuth.getToken(); }
        catch (e) {
          showReauth();
          say("You're not signed in to Google, or your session expired. Tap \"Sign in again\" above and try again.", "err");
          return;
        }
      }
      await api("ping");
      say(cfg.mode === "google"
        ? "✅ Connected to Google Drive. Your Badjet spreadsheet is reachable."
        : "✅ Connected. The Apps Script web app answered.", "ok");
    } catch (e) {
      if (e.code === "reauth") {
        showReauth();
        say("Your Google sign-in expired. Tap \"Sign in again\" above and try again.", "err");
      } else if (e.code === "not_found") {
        say("Your Badjet spreadsheet was deleted or can't be accessed. Sign out and sign in again to find or recreate it.", "err");
      } else if (e.code === "permission") {
        say("Google refused access. Check the spreadsheet still exists in your Drive, then sign out and sign in again.", "err");
      } else if (e.code === "quota") {
        say("Google's quota limit was reached. Wait a minute and try again.", "err");
      } else if (e.code === "network") {
        say(cfg && cfg.mode === "google"
          ? "Couldn't reach Google. Check you're online and try again."
          : "Couldn't reach the API. Check you're online, the URL ends in /exec, and deployment access is set to Anyone.", "err");
      } else {
        say("⚠️ " + friendlyError(e), "err");
      }
    } finally {
      btn.disabled = false;
    }
  }

  function switchMode() {
    showSetup("Choose how to store your expenses. Your current connection stays saved until a new one succeeds.", true);
  }

  // Sign out of Google mode: forgets the in-memory token and the saved connection (keys stay in
  // the Sheet, and queued entries stay on this device). Next sign-in finds the same spreadsheet.
  function signOutGoogle() {
    const b = $("signOutBtn");
    if (!b.dataset.armed) {
      b.dataset.armed = "1";
      b.classList.add("armed");
      b.textContent = queue.length ? `${queue.length} not synced yet · tap again` : "Tap again to sign out";
      setTimeout(() => { delete b.dataset.armed; b.classList.remove("armed"); b.textContent = "Sign out"; }, 4000);
      return;
    }
    const token = gAuth.token && gAuth.token.accessToken;
    gAuth.clear();
    try { // best effort: revoke the token so the next sign-in shows the account chooser
      const oauth2 = window.google && window.google.accounts && window.google.accounts.oauth2;
      if (oauth2 && oauth2.revoke && token) oauth2.revoke(token, () => {});
    } catch (e) {}
    clearAccountCache_();
    delete b.dataset.armed;
    b.classList.remove("armed");
    b.textContent = "Sign out";
    hideReauth();
    $("rowsContainer").innerHTML = "";
    showSetup(queue.length ? "Signed out. Entries still waiting to sync are kept on this device and will sync when you sign in again." : "");
  }

