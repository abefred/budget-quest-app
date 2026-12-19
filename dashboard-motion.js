"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// dashboard-motion.js — opt-in motion for Dashboard visuals (hero count-up; bar/chart reveals).
  let dashMotionPending = false;
  const DASH_COUNT_MS = 520;

  // Called by navigation (tab enter, period/scope change) before the matching render; silent
  // refreshes, filters and privacy toggles leave the flag alone so those stay still.
  function requestDashMotion_() { dashMotionPending = true; }

  function dashMotionAllowed_() {
    try {
      if (typeof reducedMotion === "function" && reducedMotion()) return false;
    } catch (e) { /* ignore */ }
    return true;
  }

  // Consumes the pending request. Skeleton renders return before calling this, so the flag
  // survives until there is something real to animate.
  function consumeDashMotion_() {
    if (!dashMotionPending) return false;
    dashMotionPending = false;
    return dashMotionAllowed_();
  }

  function cancelDashHero_(el) {
    if (!el) return;
    if (el._dashRaf) { cancelAnimationFrame(el._dashRaf); el._dashRaf = 0; }
    el._dashVal = null;
  }

  // Tweens the hero total from the value currently on screen to the new one; snaps otherwise.
  function setDashHeroTotal_(el, to, animate) {
    if (!el) return;
    if (el._dashRaf) { cancelAnimationFrame(el._dashRaf); el._dashRaf = 0; }
    const target = Number(to) || 0;
    const hasPrev = typeof el._dashVal === "number" && isFinite(el._dashVal);
    const from = hasPrev ? el._dashVal : 0;
    const fmt = typeof rm === "function" ? rm : (n => String(n));
    if (!animate || (!hasPrev && target === 0) || Math.abs(target - from) < 0.005) {
      el.textContent = fmt(target);
      el._dashVal = target;
      return;
    }
    el.textContent = fmt(from);
    el._dashVal = from;
    const start = performance.now ? performance.now() : Date.now();
    const step = now => {
      const t = Math.min(1, ((now || Date.now()) - start) / DASH_COUNT_MS);
      const e = 1 - Math.pow(1 - t, 3);
      const val = from + (target - from) * e;
      el.textContent = fmt(val);
      el._dashVal = val;
      if (t < 1) el._dashRaf = requestAnimationFrame(step);
      else { el.textContent = fmt(target); el._dashVal = target; el._dashRaf = 0; }
    };
    el._dashRaf = requestAnimationFrame(step);
  }
