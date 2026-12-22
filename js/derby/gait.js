"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// derby/gait.js — Paw Derby gait animation: distance-locked sprite frame playback.
// Each runner's .derby-sprite is an 8-frame run strip; the frame index follows the ground
// distance the runner has covered (not wall-clock time), so footfalls stay in step with
// track speed and never run backwards when the camera or runner speed changes.
// The same cycle phase also drives a per-species body lift (the rabbit bounds, the gallopers
// rise into their flight frame, the tortoise rocks) and the scaling ground shadow.
// Loaded after art.js and before derby.js.
  // ======================= gait (distance-locked sprite frames) =======================
  const DERBY_SPRITE_FRAMES = 8;
  // Ground distance (CSS px) covered per full 8-frame run cycle, tuned per species so the
  // cadence matches each animal's natural rhythm at race speed (roughly 180 px/s on a phone:
  // tortoise ~5 fps, snake ~9, rabbit ~10, cat/dog/horse ~12 — an 8-frame cycle at F fps
  // covers speed * 8 / F px). Distance-locked, so cadence follows pace instead of wall-clock.
  // Strides scale with the 58px runner box (up from 48px) so the cadence per body length stays
  // the same and hooves/feet stay locked to the ground while the animals are larger.
  const DERBY_SPRITE_STRIDE_PX = { horse: 145, dog: 145, cat: 145, rabbit: 174, tortoise: 348, snake: 193 };
  // Body lift (CSS px) locked to the same cycle phase as the frames: peak is the cycle
  // fraction where the sprite is airborne (frame 3 is the flight pose for the leapers),
  // width is how much of the cycle the lift spans, humps is how many lifts per cycle.
  const DERBY_SPRITE_LIFT = {
    horse: { amp: 2.2, peak: 0.44, width: 0.5 },
    dog: { amp: 2.4, peak: 0.44, width: 0.5 },
    cat: { amp: 2.4, peak: 0.44, width: 0.5 },
    rabbit: { amp: 5.6, peak: 0.44, width: 0.6 }, // clear bounding hop
    tortoise: { amp: 0.85, peak: 0.3, width: 0.3, humps: 2 }, // small rock on each alternating step
    snake: { amp: 0, peak: 0, width: 0 } // stays low to the ground
  };
  function derbySpriteLift_(species, p) {
    const cfg = DERBY_SPRITE_LIFT[species];
    if (!cfg || !cfg.amp) return 0;
    const humps = cfg.humps || 1;
    // Distance from the nearest peak in loop space (-0.5..0.5], then a raised-cosine hump.
    let d = ((p - cfg.peak) * humps) % 1;
    if (d < 0) d += 1;
    if (d > 0.5) d -= 1;
    const half = (cfg.width * humps) / 2;
    if (Math.abs(d) >= half) return 0;
    return cfg.amp * (0.5 + 0.5 * Math.cos((Math.PI * d) / half));
  }
  let derbyRigSeq_ = 0;
  function derbyAnimalRig_(el) {
    if (!el) return null;
    if (el._derbyRig !== undefined) return el._derbyRig;
    const sprite = el.querySelector(".derby-sprite");
    const species = el.getAttribute("data-species") || "horse";
    // A constant per-runner offset spreads the pack across the stride cycle so they don't
    // start as a chorus line: one-sixth of a cycle apart, so the six runners never march
    // in unison. Because it's constant, frames stay distance-locked.
    const rig = sprite ? {
      el: el,
      sprite: sprite,
      species: species,
      stridePx: DERBY_SPRITE_STRIDE_PX[species] || 120,
      off: (derbyRigSeq_++ / 6) % 1,
      applied: -1,
      appliedLift: -1
    } : null;
    el._derbyRig = rig;
    return rig;
  }
  function derbyGaitRest_(el) {
    const rig = derbyAnimalRig_(el);
    if (!rig) return;
    rig.sprite.style.removeProperty("--frame");
    rig.el.style.removeProperty("--bounce");
    rig.el.style.removeProperty("--shadow-x");
    rig.el.style.removeProperty("--shadow-o");
    rig.applied = -1;
    rig.appliedLift = -1;
  }
  // Ground distance (px) a runner has covered, ignoring pack wobble/lane shifts so gaits never
  // run backwards when the camera or runner speed changes. Keeps advancing after the wire.
  function derbyGroundDist_(r, t, camP, G) {
    const scroll = camP * G.D * 3.2 * DERBY_GROUND_SCROLL;
    if (t <= r.finish) {
      // Same progress curve the renderer and progress dots use (warped runners lag gently,
      // then surge after their event), so footfalls stay locked to actual on-track speed.
      const warped = typeof derbyRunnerProgress_ === "function"
        ? Math.max(0, Math.min(1, derbyRunnerProgress_(r, t)))
        : Math.max(0, Math.min(1, t / r.finish));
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
    const lift = Math.round(derbySpriteLift_(rig.species, p) * 10) / 10;
    if (lift !== rig.appliedLift) {
      rig.appliedLift = lift;
      rig.el.style.setProperty("--bounce", lift ? "-" + lift.toFixed(1) + "px" : "0px");
      const shade = Math.min(1, lift / 6);
      rig.el.style.setProperty("--shadow-x", (1 - shade * 0.22).toFixed(2));
      rig.el.style.setProperty("--shadow-o", (1 - shade * 0.25).toFixed(2));
    }
  }
