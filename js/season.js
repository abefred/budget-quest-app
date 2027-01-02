"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// season.js — seasonal themes and the seasonal greeting banner intro animation.
  // ======================= Seasonal theme =======================
  // Dates come from the phone's own clock, so there is no network call and it works offline.
  //  - Christmas, New Year, Merdeka / Malaysia Day: fixed dates.
  //  - Chinese New Year and Hari Raya Aidilfitri: worked out with the browser's built-in Chinese and Islamic
  //    calendars. The Islamic civil calendar tracks Malaysia's announced dates to within a day, and the
  //    windows (a week or more either side) absorb that. If a browser lacks the calendar, that theme just never switches on.
  //  - Deepavali: the browser has no Hindu calendar, so it is worked out from the new moon (Meeus, Astronomical
  //    Algorithms ch. 49). The Deepavali new moon is the first one on or after 18 October (Malaysian date); the festival
  //    is the day before it. This matched every Malaysian date from 2019 to 2027.
  const MYT = 8 * 3600e3; // Malaysia is UTC+8
  const isoMs = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
  const isoDiff = (a, b) => Math.round((isoMs(b) - isoMs(a)) / 86400000); // days from a to b

  function calParts(ca, noon) {
    try {
      const p = new Intl.DateTimeFormat("en-u-ca-" + ca, { day: "numeric", month: "numeric" }).formatToParts(noon);
      const g = t => { const v = (p.find(x => x.type === t) || {}).value; return /^\d+$/.test(v || "") ? +v : NaN; }; // leap months ("6bis") -> NaN
      return { m: g("month"), d: g("day") };
    } catch (e) { return { m: NaN, d: NaN }; }
  }

  function newMoonMs(k) { // k-th new moon since 2000, UTC ms (accurate to a few minutes)
    const T = k / 1236.85, r = Math.PI / 180, T2 = T * T, T3 = T2 * T, T4 = T3 * T, s = Math.sin;
    let jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T2 - 0.00000015 * T3 + 0.00000000073 * T4;
    const E = 1 - 0.002516 * T - 0.0000074 * T2;
    const M = (2.5534 + 29.1053567 * k - 0.0000014 * T2 - 0.00000011 * T3) * r;
    const P = (201.5643 + 385.81693528 * k + 0.0107582 * T2 + 0.00001238 * T3 - 0.000000058 * T4) * r;
    const F = (160.7108 + 390.67050284 * k - 0.0016118 * T2 - 0.00000227 * T3 + 0.000000011 * T4) * r;
    const O = (124.7746 - 1.56375588 * k + 0.0020672 * T2 + 0.00000215 * T3) * r;
    jde += -0.4072 * s(P) + 0.17241 * E * s(M) + 0.01608 * s(2 * P) + 0.01039 * s(2 * F) + 0.00739 * E * s(P - M) - 0.00514 * E * s(P + M) +
      0.00208 * E * E * s(2 * M) - 0.00111 * s(P - 2 * F) - 0.00057 * s(P + 2 * F) + 0.00056 * E * s(2 * P + M) - 0.00042 * s(3 * P) +
      0.00042 * E * s(M + 2 * F) + 0.00038 * E * s(M - 2 * F) - 0.00024 * E * s(2 * P - M) - 0.00017 * s(O);
    return (jde - 2440587.5) * 86400000 - 69000; // dynamical time -> UTC (about 69 s)
  }
  const deepavaliCache = {};
  function deepavaliISO(y) { // the festival day, "YYYY-MM-DD"
    if (deepavaliCache[y]) return deepavaliCache[y];
    let k = Math.floor((y + 290 / 365.25 - 2000) * 12.3685) - 2, out = "";
    for (let n = 0; n < 6; n++, k++) {
      const d = new Date(newMoonMs(k) + MYT); // read with getUTC*: this is the Malaysian wall clock
      if (d.getUTCMonth() > 9 || (d.getUTCMonth() === 9 && d.getUTCDate() >= 18)) { out = new Date(d.getTime() - 86400000).toISOString().slice(0, 10); break; }
    }
    return (deepavaliCache[y] = out);
  }

  function easterISO(y) { // Western Easter (Anonymous Gregorian algorithm). Good Friday is a holiday in Sabah and Sarawak.
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
    return y + "-" + String(mo).padStart(2, "0") + "-" + String(da).padStart(2, "0");
  }

  let ctxCache = { iso: "", v: null };
  function seasonCtx(iso) {
    if (ctxCache.iso === iso) return ctxCache.v;
    const y = +iso.slice(0, 4), mo = +iso.slice(5, 7), d = +iso.slice(8, 10), noon = new Date(y, mo - 1, d, 12); // noon: no time zone edge
    const df = deepavaliISO(y);
    const v = { iso: iso, md: iso.slice(5), g: { m: mo, d: d }, isl: calParts("islamic-civil", noon), chi: calParts("chinese", noon), deepa: df ? isoDiff(iso, df) : NaN, easter: isoDiff(iso, easterISO(y)) };
    ctxCache = { iso: iso, v: v };
    return v;
  }

  // Order matters: the first theme whose window contains today wins. Short "core" windows come before the
  // longer ones they overlap (for example Valentine's before Chinese New Year, Hari Raya Haji before Kaamatan,
  // Mid-Autumn week before Merdeka, Deepavali before Halloween).
  // NaN (calendar unavailable) makes every comparison false, so that theme simply stays off.
  const inCny = c => (c.chi.m === 12 && c.chi.d >= 20) || (c.chi.m === 1 && c.chi.d <= 15);
  const cnyCore = c => (c.chi.m === 12 && c.chi.d >= 28) || (c.chi.m === 1 && c.chi.d <= 5); // eve to day 5: never overridden
  const SEASONS = [
    { id: "raya", name: "Hari Raya", icon: "🌙", meta: "#14532d", fx: ["✨", "🌙", "✨", "⭐"],
      test: c => (c.isl.m === 9 && c.isl.d >= 20) || (c.isl.m === 10 && c.isl.d <= 7), // last 10 days of Ramadan to 7 Syawal
      msgs: c => c.isl.m === 9 && c.isl.d < 29 // from the eve, greet with Selamat Hari Raya
        ? ["Last ten days of Ramadan: bazaar food and Raya prep still count — log them as you go. 🌙",
           "Raya is creeping closer. Park the duit raya aside and log those balik kampung costs."]
        : ["Selamat Hari Raya Aidilfitri! Maaf zahir dan batin. 🌙",
           "Between duit raya and open houses, the wallet takes a hit — log it as it happens."] },
    { id: "valentines", name: "Valentine's Day", icon: "💝", meta: "#9d174d", fx: ["💗", "🌹", "💝", "💗"],
      // 10-14 Feb, but inside the Chinese New Year window only the 14th itself, and never during its core days
      test: c => !cnyCore(c) && (c.md === "02-14" || (c.md >= "02-10" && c.md < "02-14" && !inCny(c))),
      msgs: () => ["Happy Valentine's Day! Flowers, dinner and gifts — romance has a price tag, so log it. 💝",
                   "Treating someone (or yourself)? Log it as you go so the month stays on track."] },
    { id: "cny", name: "Chinese New Year", icon: "🧧", meta: "#7f1d1d", fx: ["🧧", "🏮", "✨", "🧧"],
      test: c => (c.chi.m === 12 && c.chi.d >= 20) || (c.chi.m === 1 && c.chi.d <= 15), // 20th of the last lunar month to Chap Goh Mei
      msgs: c => c.chi.m === 12 && c.chi.d < 29 // from the eve, greet with Gong Xi Fa Cai
        ? ["Reunion dinner and ang pow season: log as you go so CNY stays on budget. 🧧",
           "CNY is closing in. Log your shopping and gifts while you still remember them."]
        : ["Gong Xi Fa Cai! Log your ang pow and festive spending. 🧧",
           "Happy Chinese New Year! A quick log between visits keeps your streak going. 🏮"] },
    { id: "rayahaji", name: "Hari Raya Haji", icon: "🌙", meta: "#0f6b66", fx: ["✨", "🌙", "⭐", "✨"],
      test: c => c.isl.m === 12 && c.isl.d >= 5 && c.isl.d <= 11, // 5 days before to 1 day after Aidiladha (10 Dhul Hijjah)
      msgs: c => c.isl.d < 9
        ? ["Aidiladha is near. Log your qurban contribution and balik kampung costs as you go. 🌙"]
        : ["Selamat Hari Raya Aidiladha! 🌙",
           "Qurban and open-house spending: log it while the weekend is still fresh. 🌙"] },
    { id: "harvest", name: "Kaamatan and Gawai", icon: "🌾", meta: "#8a5a00", fx: ["🌾", "🍃", "🌾", "✨"],
      test: c => c.md >= "05-25" && c.md <= "06-03", // Kaamatan 30-31 May, Gawai Dayak 1-2 June
      msgs: c => c.md < "05-30"
        ? ["Kaamatan and Gawai are coming. Log your balik kampung trip and festive costs as you go. 🌾"]
        : c.md <= "05-31"
          ? ["Kotobian Tadau Tagazo Do Kaamatan! Keep the streak going — log your festive spending. 🌾"]
          : ["Gayu Guru Gerai Nyamai! Selamat Hari Gawai. Log your festive spending to keep your streak going. 🌾"] },
    { id: "mooncake", name: "Mid-Autumn", icon: "🥮", meta: "#7c3a14", fx: ["🏮", "🥮", "🌕", "✨"],
      test: c => c.chi.m === 8 && c.chi.d >= 10 && c.chi.d <= 15, // the week up to the 15th of the 8th lunar month
      msgs: c => c.chi.d < 14
        ? ["Mid-Autumn is on its way. Mooncakes and lanterns add up — log them as you go. 🥮"]
        : ["Happy Mid-Autumn Festival! Zhong Qiu Jie Kuai Le. 🏮",
           "Family dinner and mooncake boxes: log both so the month stays on track."] },
    { id: "merdeka", name: "Merdeka", icon: "🌺", meta: "#0f3a8a", fx: ["🌺", "⭐", "✨", "🌺"],
      test: c => (c.g.m === 8 && c.g.d >= 20) || (c.g.m === 9 && c.g.d <= 16), // Merdeka (31 Aug) to Malaysia Day (16 Sep)
      msgs: c => c.g.m === 9
        ? ["Selamat Hari Malaysia! Log your long-weekend spending so the month stays on track. 🌺"]
        : ["Selamat Hari Merdeka! Log your holiday and trip spending, and keep your streak going. 🌺",
           "Long weekend ahead? Log your trip costs as you go. 🌺"] },
    { id: "deepavali", name: "Deepavali", icon: "🪔", meta: "#3b1670", fx: ["✨", "🪔", "✨", "🎇"],
      test: c => c.deepa <= 10 && c.deepa >= -2, // ten days before to two days after
      msgs: c => c.deepa > 0 && c.deepa <= 10
        ? ["Deepavali is approaching. Log your festive shopping and gifts as you go. 🪔",
           "Sweets, clothes and gifts stack up fast — log them while you remember."]
        : ["Happy Deepavali! May your year be bright. 🪔",
           "Log today's festive spending to keep your streak going."] },
    { id: "halloween", name: "Halloween", icon: "🎃", meta: "#2a1b3d", fx: ["🎃", "👻", "🦇", "🎃"],
      test: c => c.md >= "10-24" && c.md <= "10-31",
      msgs: () => ["Happy Halloween! Costumes, treats and parties add up — log them while you remember. 🎃",
                   "Trick or treat? Log your costume and party spending so the month stays on track. 🎃"] },
    { id: "easter", name: "Easter", icon: "🕊️", meta: "#527a14", fx: ["🌷", "🕊️", "✨", "🌷"],
      test: c => c.easter <= 7 && c.easter >= -1, // Palm Sunday to Easter Monday
      // Holy Week (Palm Sunday to Holy Saturday) is solemn: cross icon, purple, no emoji burst.
      look: c => c.easter >= 1 && c.easter <= 7 ? { icon: "✝️", fx: [], phase: "solemn", meta: "#4a2d73" } : null,
      msgs: c => {
        const d = c.easter;
        if (d === 7) return ["Palm Sunday: Hosanna to the Son of David! Blessed is he who comes in the name of the Lord. ✝️"];
        if (d >= 4 && d <= 6) return ["Holy Week: walk with Christ to the Cross. Remember the poor with your almsgiving this week. ✝️",
                                      "Holy Week blessings. Keep your heart on the Lord, and log your spending as you go."];
        if (d === 3) return ["Holy Thursday: Christ washed his disciples' feet and gave us the Eucharist. Love one another as he loved us. ✝️"];
        if (d === 2) return ["Good Friday: we venerate the Cross, by which Christ redeemed the world. A day of prayer and fasting. ✝️"];
        if (d === 1) return ["Holy Saturday: we wait in silence and prayer for the Easter Vigil. ✝️"];
        if (d === -1) return ["Easter blessings! The Lord is risen indeed. May his peace be with you. 🕊️"];
        return ["Alleluia! Christ is risen! He is risen indeed. Alleluia! Selamat Hari Paskah. 🕊️",
                "Happy Easter! Death has been conquered and the Lord has risen. Rejoice and be glad. 🕊️",
                "Selamat Hari Paskah! He is risen as he said. Peace be with you. 🕊️"];
      } },
    { id: "christmas", name: "Christmas", icon: "🎄", meta: "#1b4332", fx: ["❄️", "❄️", "❄️", "⭐"],
      test: c => c.md >= "12-18" && c.md <= "12-27",
      msgs: c => {
        if (c.md < "12-24") return ["Advent blessings. May these days of waiting prepare your heart for the birth of Christ. ⭐",
                                    "Come, Lord Jesus! Make room in your heart this Advent, and remember the needy when you give. 🕯️"];
        if (c.md === "12-24") return ["Christmas Eve: tonight we keep watch for the birth of our Saviour. May Midnight Mass fill you with joy. ⭐"];
        if (c.md === "12-25") return ["Merry Christmas! Unto us a Saviour is born, Christ the Lord. Selamat Hari Krismas! 🎄",
                                      "Glory to God in the highest, and on earth peace to people of good will. 🎄",
                                      "Christ is born! May the Child of Bethlehem bless you and your family. ⭐"];
        return ["Christmas blessings! The Word became flesh and dwelt among us. May the joy of Christ stay with you. ⭐",
                "The Christmas season continues. Glory to God, and peace to his people. 🎄"];
      } },
    { id: "newyear", name: "New Year", icon: "🎆", meta: "#1e2a5a", fx: ["✨", "🎉", "🎊", "✨"],
      test: c => c.md >= "12-28" || c.md <= "01-03",
      msgs: c => c.md >= "12-01"
        ? ["Final days of the year. Log what's left so December closes clean. 🥂",
           "Year-end check: are all your monthly items logged in Progress?"]
        : ["Selamat Tahun Baru! Set your monthly items in Progress for a fresh start. ✨",
           "New year, new quest: add your income and monthly items to see your cash flow."] }
  ];
  const seasonPref = () => { const p = load(K.season, "auto"); return p === "off" || p === "auto" || SEASONS.some(x => x.id === p) ? p : "auto"; };
  function activeSeason() {
    const p = seasonPref();
    if (p === "off") return null;
    if (p !== "auto") return SEASONS.find(x => x.id === p) || null;
    const c = seasonCtx(todayISO());
    return SEASONS.find(x => x.test(c)) || null;
  }
  const reducedMotion = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  // Per-day look of a season (icon, burst, phase), with the season's own values as the default.
  function seasonLook(s) {
    const o = s.look ? s.look(seasonCtx(todayISO())) : null;
    return Object.assign({ icon: s.icon, fx: s.fx, meta: s.meta, phase: "" }, o || {});
  }

  // The seasonal greeting plays a short typing-test intro: the box grows to its final height while
  // empty, types the message out, holds it for a few seconds, then collapses away again so the
  // Log form gets the space back. Plays once per page load (and again if the theme/day changes).
  const SEASON_TYPE_HOLD_MS = 4000;
  let seasonMsgPlayed = "";
  let seasonAnim = null; // { timers: [] } while the intro is running

  function stopSeasonMsgAnim_(hide) {
    if (seasonAnim) { seasonAnim.timers.forEach(t => clearTimeout(t)); seasonAnim = null; }
    const box = $("seasonMsg");
    if (!box) return;
    box.classList.remove("season-anim", "typing");
    box.style.height = ""; box.style.paddingTop = ""; box.style.paddingBottom = "";
    box.style.marginBottom = ""; box.style.opacity = "";
    if (hide) box.hidden = true;
  }

  // Leaving or re-entering the app (sign out / sign in, setup screen) starts the greeting again.
  function resetSeasonMsg_() {
    seasonMsgPlayed = "";
    stopSeasonMsgAnim_(true);
    const typed = $("seasonMsgText"), sr = $("seasonMsgSr");
    if (typed) typed.textContent = "";
    if (sr) sr.textContent = "";
  }

  function startSeasonMsgAnim_(box, text) {
    stopSeasonMsgAnim_(false);
    box.hidden = false;
    const typed = $("seasonMsgText"), sr = $("seasonMsgSr");
    if (sr) sr.textContent = text; // full message for screen readers; the typed copy is aria-hidden
    const timers = [];
    seasonAnim = { timers: timers };
    const later = (fn, ms) => { const id = setTimeout(fn, ms); timers.push(id); return id; };
    const units = ("Segmenter" in Intl)
      ? Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), x => x.segment)
      : Array.from(text);

    if (reducedMotion()) { // no grow/type animation: show the whole message, then tuck it away
      typed.textContent = text;
      later(() => { stopSeasonMsgAnim_(true); typed.textContent = ""; }, 6000);
      return;
    }

    // Measure the complete message at its final width so the empty box can grow straight to that size.
    typed.textContent = text;
    box.classList.remove("season-anim", "typing");
    box.style.height = ""; box.style.paddingTop = ""; box.style.paddingBottom = "";
    box.style.marginBottom = ""; box.style.opacity = "";
    const cs = getComputedStyle(box);
    const padT = cs.paddingTop, padB = cs.paddingBottom, mb = cs.marginBottom;
    const fullH = box.offsetHeight;
    typed.textContent = "";
    box.classList.add("season-anim", "typing");
    box.style.height = "0px";
    box.style.paddingTop = "0px"; box.style.paddingBottom = "0px";
    box.style.marginBottom = "0px"; box.style.opacity = "0";
    void box.offsetHeight; // commit the collapsed state so the transition runs from it
    box.style.height = fullH + "px";
    box.style.paddingTop = padT; box.style.paddingBottom = padB;
    box.style.marginBottom = mb; box.style.opacity = "1";

    const perChar = Math.max(14, Math.min(28, 2600 / Math.max(1, units.length)));
    function typeNext(n) {
      if (!seasonAnim) return;
      if (n >= units.length) {
        box.classList.remove("typing");
        later(() => {
          if (!seasonAnim) return;
          box.style.height = box.offsetHeight + "px";
          void box.offsetHeight; // commit the open height before collapsing
          box.style.height = "0px";
          box.style.paddingTop = "0px"; box.style.paddingBottom = "0px";
          box.style.marginBottom = "0px"; box.style.opacity = "0";
          later(() => { stopSeasonMsgAnim_(true); typed.textContent = ""; }, 300);
        }, SEASON_TYPE_HOLD_MS);
        return;
      }
      typed.textContent = units.slice(0, n + 1).join("");
      later(() => typeNext(n + 1), perChar);
    }
    later(() => typeNext(0), 300); // start once the box has finished growing
  }

  function applySeason() {
    const s = activeSeason(), root = document.documentElement;
    const lk = s ? seasonLook(s) : null;
    if (s) root.dataset.season = s.id; else root.removeAttribute("data-season");
    if (lk && lk.phase) root.dataset.phase = lk.phase; else root.removeAttribute("data-phase");
    syncThemeColor_();
    const ico = $("seasonIco");
    if (ico) { ico.hidden = !s; ico.textContent = s ? lk.icon : ""; }
    const box = $("seasonMsg");
    if (box) {
      let show = false, text = "";
      if (s) {
        const list = s.msgs(seasonCtx(todayISO()));
        text = list[dayNum_(todayISO()) % list.length];
        show = load(K.seasonX, "") !== todayISO() + s.id;
      }
      const key = s ? s.id + "|" + todayISO() + "|" + text : "";
      // Check the view, not the box: the box starts hidden, so its own offsetParent is null.
      const view = box.closest(".view");
      const app = $("app");
      const onLog = !!app && !app.hidden && document.body.dataset.tab === "game" && !!view && !view.hidden && !document.hidden;
      if (!show) {
        resetSeasonMsg_();
      } else if (onLog && seasonMsgPlayed !== key) {
        seasonMsgPlayed = key;
        startSeasonMsgAnim_(box, text);
      }
      // If Log isn't on screen yet, showTab("log") calls applySeason() again to play it then.
    }
    renderSeasonRow();
  }

  function renderSeasonRow() {
    const row = $("seasonRow");
    if (!row) return;
    const p = seasonPref();
    const val = $("seasonVal"), cur = row.querySelector('.chip[data-season="' + p + '"]');
    if (val && cur) val.textContent = p === "auto" ? "Auto" + (activeSeason() ? " · " + activeSeason().name : "") : cur.textContent.trim();
    row.querySelectorAll(".chip").forEach(b => {
      const on = b.dataset.season === p;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on);
    });
  }

  // A short burst of snow / sparkles; skipped when the phone asks for reduced motion.
  function seasonBurst() {
    const s = activeSeason(), host = $("fx");
    if (!s || !host || reducedMotion()) return;
    const fx = seasonLook(s).fx;
    if (!fx.length) { host.innerHTML = ""; return; }
    host.innerHTML = "";
    for (let i = 0; i < 12; i++) {
      const p = document.createElement("span");
      p.className = "fx-p";
      p.textContent = fx[i % fx.length];
      p.style.setProperty("--l", (Math.random() * 96).toFixed(1) + "%");
      p.style.setProperty("--d", (Math.random() * 0.9).toFixed(2) + "s");
      p.style.setProperty("--t", (2.4 + Math.random() * 1.2).toFixed(2) + "s");
      p.style.setProperty("--s", (14 + Math.random() * 12).toFixed(0) + "px");
      p.style.setProperty("--x", (Math.random() * 60 - 30).toFixed(0) + "px");
      host.appendChild(p);
    }
    clearTimeout(seasonBurst.t);
    seasonBurst.t = setTimeout(() => { host.innerHTML = ""; }, 4800);
  }

  function showReward(g) {
    if (!g) return;
    if (typeof tutorialAbsorbReward_ === "function" && tutorialAbsorbReward_(g)) return;
    const lines = [];
    lines.push(g.xpGained > 0 ? `<div class="t-xp">+${g.xpGained} XP</div>` : `<div class="t-line">✅ ${esc(g.verbPast || "Saved")}</div>`);
    if (g.leveledUp) lines.push(`<div class="t-line">🎉 LEVEL UP! Lv ${g.level} · ${esc(g.title)}</div>`);
    (g.newBadges || []).forEach(b => lines.push(`<div class="t-line">${esc(b.icon)} Badge unlocked: ${esc(b.name)}</div>`));
    const bn = g.bonus || {};
    if (bn.chest > 0) lines.push(`<div class="t-line">🎁 Last item logged. The month's chest is open (+${bn.chest})</div>`);
    if (bn.onTime > 0) lines.push(`<div class="t-line">📆 Clean sweep: every item beat its due date (+${bn.onTime})</div>`);
    if (bn.early > 0) lines.push(`<div class="t-line">⏰ Ahead of the calendar (+${bn.early})</div>`);
    if (bn.receipts > 0) lines.push(`<div class="t-line">🧾 Paper trail secured (+${bn.receipts})</div>`);
    if (g.scans > 0) lines.push(`<div class="t-line">🔍 The scanner did the typing. You just pointed.</div>`);
    lines.push(`<div class="t-sub">🔥 ${g.streak}-day streak · Monthly ${g.billsCleared}/${g.billsTotal} · ${g.xp} XP total</div>`);
    // Top-anchored so the reward banner never covers the Log form / inputs underneath.
    toast(lines.join(""), { big: !!(g.leveledUp || (g.newBadges || []).length), ms: 6000, top: true });
    seasonBurst();
    if (navigator.vibrate) navigator.vibrate(g.leveledUp ? [40, 60, 40, 60, 120] : 25);
  }

  function logMsg(text, kind) {
    const el = $("logStatus");
    el.hidden = !text;
    el.textContent = text || "";
    el.className = "msg " + (kind || "");
  }

