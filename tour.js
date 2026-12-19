"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// tour.js — guided spotlight tour of Log, Dashboard, Progress and Settings.
  const TOUR_VERSION = 1; // bump when the tour content changes in a meaningful way
  const tourState = {
    active: false, steps: [], index: 0, target: null, returnTab: "log",
    seq: 0, els: null, raf: 0, prevFocus: null
  };

  function tourReadState_() {
    const s = load(K.tour, {});
    return { seen: (s && Number(s.seen)) || 0, startup: !!(s && s.startup) };
  }
  function tourWriteState_(s) {
    save(K.tour, { seen: Number(s.seen) || 0, startup: !!s.startup });
  }

  function renderTourSettings_() {
    const st = tourReadState_();
    const btn = $("tourStartupBtn");
    if (!btn) return;
    btn.classList.toggle("on", st.startup);
    btn.setAttribute("aria-pressed", st.startup ? "true" : "false");
  }

  function tourSleep_(ms) { return new Promise(r => setTimeout(r, ms)); }

  function tourVisible_(el) {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    try {
      const cs = getComputedStyle(el);
      return cs.display !== "none" && cs.visibility !== "hidden" && parseFloat(cs.opacity || "1") > 0;
    } catch (e) { return true; }
  }

  function tourResolve_(spec) {
    const list = Array.isArray(spec) ? spec : [spec];
    for (const s of list) {
      let el = null;
      try { el = typeof s === "function" ? s() : document.querySelector(s); } catch (e) { el = null; }
      if (tourVisible_(el)) return el;
    }
    return null;
  }

  function tourSteps_() {
    const cardOf = sel => () => {
      const el = document.querySelector(sel);
      return el ? el.closest(".card") || el : null;
    };
    return [
      {
        title: "Welcome to Budget Quest 👋",
        text: "A quick tour of the app. Use Next / Back to move through it, or Skip anytime — you can replay it later in Settings → App tour."
      },
      {
        tab: "log", target: "#app .topbar", title: "Top bar",
        text: "The pill shows sync status (✓ Synced / offline). 🔍 searches all entries, ↻ refreshes, and ⚙️ opens Settings."
      },
      {
        tab: "log", target: ".row-card .amt-box", title: "Amount",
        text: "Enter the amount here, or tap the calculator for quick maths. While the amount is 0, Save becomes “Enter an amount” and jumps back to this field."
      },
      {
        tab: "log", target: ".row-card .cat-grid", title: "Category & item",
        text: "Pick a category tile, then choose the item underneath (for example EV Charging under Transport). Scanned receipts can select both for you."
      },
      {
        tab: "log", target: [".row-card .desc-field:not([hidden])", ".row-card .note-toggle:not([hidden])"],
        title: "Note & paid with",
        text: "Add an optional note like “Nasi lemak”. Below it, Paid with remembers your last payment method; scanned receipts can pick it automatically too."
      },
      {
        tab: "log", optional: true, target: ["#receiptBtn:not([hidden])"],
        title: "Scan a receipt",
        text: "Tap the camera button to choose a photo or PDF. Budget Quest reads it on this device and fills the amount, date, shop, payment method and category. The × in the note field clears it quickly."
      },
      {
        tab: "log", target: "#logDock .toolbar", title: "Save & more entries",
        text: "+ New entry adds another page so you can log several things in one save. Save syncs to your Sheet; offline, entries wait safely on this device."
      },
      {
        tab: "dashboard", target: "#periodSeg", title: "Dashboard periods",
        text: "Switch between Week, Month and Custom, and step with ‹ ›. The chips below compare like-for-like (To date) or the Full month, and Everyday vs All spending."
      },
      {
        tab: "dashboard", target: ".total-row", title: "Your total & comparison",
        text: "Your spending total for the selected period, plus how it compares with the previous one."
      },
      {
        tab: "dashboard", optional: true, target: ["#cashCard:not([hidden])"],
        title: "Cash flow & trends",
        text: "See income vs expenses at a glance. Tap Monthly trends to open a four-month chart, and the 🙈 button hides money amounts on this card."
      },
      {
        tab: "dashboard", optional: true, target: ["#catCard .cat-row", "#catCard:not([hidden])"],
        title: "Spending by category",
        text: "Compare categories with the previous period. Tap a category to filter the entries list below."
      },
      {
        tab: "dashboard", optional: true, target: ["#entryFilter"],
        title: "Entries",
        text: "Search or filter this period's entries, or tap 🧾 to show only entries with receipts. Tap an entry to edit it."
      },
      {
        tab: "game", target: ".game-card", title: "Progress & levels",
        text: "Logging earns XP, levels and streaks. Keep your streak alive by logging regularly."
      },
      {
        tab: "game", target: cardOf("#billsMonth"), title: "Monthly bills",
        text: "Track this month's bills here — log them on time for extra XP and a clean-sweep reward. Edit or add bills in Bills & items."
      },
      {
        tab: "game", target: "#badges", title: "Badges",
        text: "Unlock badges for good habits like logging early, keeping streaks and saving receipts."
      },
      {
        tab: "settings", target: cardOf("#settingsItemsBtn"), title: "Settings → Bills & items",
        text: "Edit categories, items, budgets, income, payment methods and the game start date. The Log form, Dashboard and Progress all follow these."
      },
      {
        tab: "settings", target: cardOf("#connAccount"), title: "Connection & backup",
        text: "See where your data lives, test the connection, check for updates or install the app. Your spreadsheet stays in your own Google Drive."
      },
      {
        tab: "settings", target: ["#seasonCard"], title: "Seasonal theme",
        text: "Pick a festive theme, let Auto follow the date, or turn them Off."
      },
      {
        tab: "settings", target: cardOf("#tourStartBtn"), title: "Replay anytime",
        text: "Start this tour again from here, or turn on “Show on startup” if you want it to open automatically each time."
      },
      {
        title: "You're all set 🎉",
        text: "Start logging — tap Done to jump back in. You can replay this tour from Settings → App tour whenever you like."
      }
    ];
  }

  function ensureTourDom_() {
    if (tourState.els) return;
    const root = document.createElement("div");
    root.id = "tourRoot";
    root.className = "tour-root";
    root.hidden = true;
    root.innerHTML =
      '<div class="tour-spot" id="tourSpot" aria-hidden="true"></div>' +
      '<div class="tour-tip" id="tourTip" role="dialog" aria-modal="true" aria-labelledby="tourTitle" aria-describedby="tourText" tabindex="-1">' +
        '<div class="tour-top"><span class="tour-step">App tour</span><button type="button" class="link-btn tour-skip" id="tourSkip">Skip</button></div>' +
        '<h3 id="tourTitle"></h3>' +
        '<p id="tourText"></p>' +
        '<div class="tour-actions"><button type="button" class="btn soft" id="tourBack">Back</button><button type="button" class="btn primary" id="tourNext">Next</button></div>' +
      '</div>';
    document.body.appendChild(root);
    const els = {
      root: root,
      spot: root.querySelector("#tourSpot"),
      tip: root.querySelector("#tourTip"),
      title: root.querySelector("#tourTitle"),
      text: root.querySelector("#tourText"),
      back: root.querySelector("#tourBack"),
      next: root.querySelector("#tourNext"),
      skip: root.querySelector("#tourSkip")
    };
    root.addEventListener("click", e => { if (e.target === root) tourFinish_(); });
    root.addEventListener("touchmove", e => e.preventDefault(), { passive: false });
    root.addEventListener("wheel", e => e.preventDefault(), { passive: false });
    els.skip.addEventListener("click", () => tourFinish_());
    els.back.addEventListener("click", () => tourNext_(-1));
    els.next.addEventListener("click", () => tourNext_(1));
    tourState.els = els;
  }

  function tourPosition_(target) {
    if (!tourState.active || !tourState.els) return;
    const { spot, tip, root } = tourState.els;
    const vw = window.innerWidth, vh = window.innerHeight;
    const centered = !target || !tourVisible_(target);
    root.classList.toggle("center", centered);
    if (centered) {
      spot.style.display = "none";
      tip.classList.add("center");
      tip.style.left = ""; tip.style.top = "";
      return;
    }
    tip.classList.remove("center");
    const r = target.getBoundingClientRect(), pad = 6;
    const sTop = Math.max(0, r.top - pad), sLeft = Math.max(0, r.left - pad);
    const sW = Math.min(vw - sLeft, r.width + pad * 2), sH = Math.min(vh - sTop, r.height + pad * 2);
    spot.style.display = "block";
    spot.style.top = Math.round(sTop) + "px";
    spot.style.left = Math.round(sLeft) + "px";
    spot.style.width = Math.max(0, Math.round(sW)) + "px";
    spot.style.height = Math.max(0, Math.round(sH)) + "px";
    const tw = tip.offsetWidth || 300, th = tip.offsetHeight || 150, gap = 14, margin = 10;
    const maxLeft = Math.max(margin, vw - tw - margin);
    const left = Math.min(Math.max(margin, r.left + r.width / 2 - tw / 2), maxLeft);
    const below = vh - r.bottom - gap - margin, above = r.top - gap - margin;
    let top;
    if (below >= th || below >= above) {
      top = r.bottom + gap;
      if (top + th > vh - margin) top = Math.max(margin, vh - th - margin);
    } else {
      top = r.top - th - gap;
      if (top < margin) top = margin;
    }
    tip.style.left = Math.round(left) + "px";
    tip.style.top = Math.round(top) + "px";
  }

  function tourOnReposition_() {
    if (!tourState.active || tourState.raf) return;
    tourState.raf = requestAnimationFrame(() => {
      tourState.raf = 0;
      tourPosition_(tourState.target);
    });
  }

  function tourOnKey_(e) {
    if (!tourState.active) return;
    if (e.key === "Escape") { e.preventDefault(); tourFinish_(); return; }
    if (e.key === "ArrowRight") { e.preventDefault(); tourNext_(1); return; }
    if (e.key === "ArrowLeft") { e.preventDefault(); tourNext_(-1); }
  }

  async function tourWaitTarget_(step, seq, ms) {
    if (!step.target) return null;
    const end = Date.now() + ms;
    for (;;) {
      if (!tourState.active || seq !== tourState.seq) return null;
      const t = tourResolve_(step.target);
      if (t) return t;
      if (Date.now() >= end) return null;
      await tourSleep_(60);
    }
  }

  async function tourShow_(index, dir) {
    if (!tourState.active) return;
    const seq = ++tourState.seq;
    const steps = tourState.steps;
    let i = index, step = null, target = null;
    while (i >= 0 && i < steps.length) {
      const s = steps[i];
      if (s.tab && tab !== s.tab) {
        showTab(s.tab);
        await tourSleep_(60);
        if (!tourState.active || seq !== tourState.seq) return;
      }
      let t = await tourWaitTarget_(s, seq, s.optional ? 1200 : 800);
      if (!tourState.active || seq !== tourState.seq) return;
      if (!t && !s.optional && s.tab) {
        const view = $("view-" + s.tab);
        if (tourVisible_(view)) t = view;
      }
      if (t || !s.optional) { step = s; target = t; break; }
      i += dir >= 0 ? 1 : -1;
    }
    if (!step) {
      if (dir >= 0) { tourFinish_(); return; }
      step = steps[tourState.index];
      target = tourState.target;
      i = tourState.index;
    }
    tourState.index = i;
    tourState.target = target;
    tourRenderStep_(step, target);
  }

  function tourRenderStep_(step, target) {
    const els = tourState.els;
    els.title.textContent = step.title || "";
    els.text.textContent = step.text || "";
    els.back.hidden = tourState.index <= 0;
    els.next.textContent = tourState.index >= tourState.steps.length - 1 ? "Done" : "Next";
    els.tip.style.visibility = "hidden";
    if (target && target.scrollIntoView) {
      try { target.scrollIntoView({ block: "center", inline: "nearest", behavior: dashMotionAllowed_() ? "smooth" : "auto" }); } catch (e) { /* ignore */ }
    }
    tourPosition_(target);
    requestAnimationFrame(() => {
      if (!tourState.active || tourState.target !== target) return;
      tourPosition_(target);
      els.tip.style.visibility = "";
      try { els.tip.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    });
  }

  function tourNext_(dir) {
    if (!tourState.active) return;
    if (dir > 0 && tourState.index >= tourState.steps.length - 1) { tourFinish_(); return; }
    if (dir < 0 && tourState.index <= 0) return;
    tourShow_(tourState.index + dir, dir);
  }

  function tourStart_() {
    if (tourState.active) return;
    if (!cfg || !opts || !$("app") || $("app").hidden) return;
    ensureTourDom_();
    tourState.steps = tourSteps_();
    tourState.active = true;
    tourState.index = 0;
    tourState.target = null;
    tourState.seq++;
    tourState.prevFocus = document.activeElement;
    tourState.returnTab = tab === "settings" ? "settings" : (MAIN_TABS.indexOf(tab) >= 0 ? tab : "log");
    tourState.els.root.hidden = false;
    tourState.els.tip.style.visibility = "hidden";
    tourState.els.spot.style.display = "none";
    window.addEventListener("resize", tourOnReposition_);
    window.addEventListener("scroll", tourOnReposition_, true);
    document.addEventListener("keydown", tourOnKey_, true);
    tourShow_(0, 1);
  }

  function tourFinish_() {
    if (!tourState.active) return;
    tourState.active = false;
    tourState.seq++;
    const st = tourReadState_();
    st.seen = TOUR_VERSION;
    tourWriteState_(st);
    const els = tourState.els;
    if (els) {
      els.root.hidden = true;
      els.root.classList.remove("center");
      els.tip.style.visibility = "";
    }
    window.removeEventListener("resize", tourOnReposition_);
    window.removeEventListener("scroll", tourOnReposition_, true);
    document.removeEventListener("keydown", tourOnKey_, true);
    if (tourState.raf) { cancelAnimationFrame(tourState.raf); tourState.raf = 0; }
    renderTourSettings_();
    const back = tourState.returnTab;
    if (back && back !== tab && back !== "items" && back !== "search") {
      try { showTab(back); } catch (e) { /* ignore */ }
    }
    const pf = tourState.prevFocus;
    tourState.prevFocus = null;
    if (pf && pf.isConnected && typeof pf.focus === "function") {
      try { pf.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
  }

  function tourMaybeAutoStart_() {
    if (tourState.active || !cfg || !opts || !$("app") || $("app").hidden) return;
    const st = tourReadState_();
    if (st.startup || st.seen !== TOUR_VERSION) tourStart_();
  }
