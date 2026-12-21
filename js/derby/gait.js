"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// derby/gait.js — Paw Derby gait animation: distance-locked sprite frame playback.
// Each runner's .derby-sprite is an 8-frame run strip; the frame index follows the ground
// distance the runner has covered (not wall-clock time), so footfalls stay in step with
// track speed and never run backwards when the camera or runner speed changes.
// Loaded after art.js and before derby.js.
  // ======================= gait (distance-locked sprite frames) =======================
  const DERBY_SPRITE_FRAMES = 8;
  // Ground distance (CSS px) covered per full 8-frame run cycle, tuned per species so the
  // cadence matches each animal's natural rhythm at race speed (roughly 180 px/s on a phone:
  // tortoise ~5 fps, snake ~9, rabbit ~10, cat/dog/horse ~12 — an 8-frame cycle at F fps
  // covers speed * 8 / F px). Distance-locked, so cadence follows pace instead of wall-clock.
  const DERBY_SPRITE_STRIDE_PX = { horse: 120, dog: 120, cat: 120, rabbit: 144, tortoise: 288, snake: 160 };
  function derbyAnimalRig_(el) {
    if (!el) return null;
    if (el._derbyRig !== undefined) return el._derbyRig;
    const sprite = el.querySelector(".derby-sprite");
    const species = el.getAttribute("data-species") || "horse";
    // A constant per-runner offset spreads the pack across the stride cycle so they don't
    // start as a chorus line; because it's constant, frames stay distance-locked.
    const rig = sprite ? {
      sprite: sprite,
      stridePx: DERBY_SPRITE_STRIDE_PX[species] || 120,
      off: Math.random(),
      applied: -1
    } : null;
    el._derbyRig = rig;
    return rig;
  }
  function derbyGaitRest_(el) {
    const rig = derbyAnimalRig_(el);
    if (!rig) return;
    rig.sprite.style.removeProperty("--frame");
    rig.applied = -1;
  }
  // Ground distance (px) a runner has covered, ignoring pack wobble/lane shifts so gaits never
  // run backwards when the camera or runner speed changes. Keeps advancing after the wire.
  function derbyGroundDist_(r, t, camP, G) {
    const scroll = camP * G.D * 3.2 * DERBY_GROUND_SCROLL;
    if (t <= r.finish) {
      const u = Math.max(0, Math.min(1, t / r.finish));
      const warped = r.warp ? Math.pow(u, r.warp) : u;
      return warped * G.D + scroll - camP * G.D;
    }
    const camPfin = Math.min(1, r.finish / DERBY_CONFIG.raceDurationMs);
    const atWire = G.D + camPfin * G.D * 3.2 * DERBY_GROUND_SCROLL - camPfin * G.D;
    return atWire + ((t - r.finish) / 1000) * (DERBY_CONFIG.exitSpeed || 165);
  }
  function derbyDriveGait_(el, groundDist) {
    const rig = derbyAnimalRig_(el);
    if (!rig) return;
    let p = groundDist / rig.stridePx + rig.off;
    p -= Math.floor(p);
    const frame = Math.min(DERBY_SPRITE_FRAMES - 1, Math.floor(p * DERBY_SPRITE_FRAMES));
    if (frame !== rig.applied) {
      rig.applied = frame;
      rig.sprite.style.setProperty("--frame", frame);
    }
  }
