"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// derby/gait.js — Paw Derby gait animation: builds a rig from the art.js SVG markup and poses
// legs, torso, tail, ears and rider each frame from ground distance (distance-locked 2-bone IK).
// Loaded after art.js and before derby.js.
  // ======================= gait physics (distance-locked 2-bone IK) =======================
  function derbyAnimalRig_(el) {
    if (!el) return null;
    if (el._derbyRig !== undefined) return el._derbyRig;
    const species = el.getAttribute("data-species") || "horse";
    const g = DERBY_GAIT[species];
    const svg = el.querySelector(".derby-animal-svg");
    const torso = svg ? svg.querySelector(".derby-torso") : null;
    let rig = null;
    if (g && svg && torso && g.kind === "ik") {
      rig = {
        kind: "ik", g: g, torso: torso, legs: [],
        // Spreads runners across the stride cycle so the pack doesn't start as a chorus line.
        // Constant offset, so feet stay distance-locked.
        off: Math.random(),
        tail: svg.querySelector(".derby-tail-line, .derby-tail"),
        ear: svg.querySelector(".derby-dog-ear"),
        ears: svg.querySelector(".derby-ears"),
        rider: svg.querySelector(".derby-rider")
      };
      svg.querySelectorAll(".derby-leg").forEach(dom => {
        const key = dom.getAttribute("data-leg");
        const cfg = g.legs[key];
        const shin = dom.querySelector(".derby-shin");
        if (!cfg || !shin) return;
        rig.legs.push({ cfg: cfg, g: dom, shin: shin });
      });
    } else if (g && svg && torso && g.kind === "snake") {
      rig = {
        kind: "snake", g: g, torso: torso,
        body: svg.querySelector(".derby-snake-body"),
        bands: svg.querySelector(".derby-snake-bands")
      };
    }
    el._derbyRig = rig;
    return rig;
  }
  function derbyGaitRest_(el) {
    const rig = derbyAnimalRig_(el);
    if (!rig) return;
    rig.torso.style.transform = "";
    if (rig.kind === "snake") {
      const d = derbySnakeBodyPath_(0);
      if (rig.body) rig.body.setAttribute("d", d);
      if (rig.bands) rig.bands.setAttribute("d", d);
      return;
    }
    rig.legs.forEach(leg => { leg.g.style.transform = ""; leg.shin.style.transform = ""; });
    ["tail", "ear", "ears", "rider"].forEach(k => { if (rig[k]) rig[k].style.transform = ""; });
  }
  // Cyclic keyframe curve with cosine easing between keys: [[phase, value], ...] starting at 0.
  function derbyCurveVal_(keys, p) {
    const n = keys.length;
    for (let i = 0; i < n; i++) {
      const a = keys[i], b = keys[(i + 1) % n];
      let p0 = a[0], p1 = b[0], pp = p;
      if (p1 <= p0) p1 += 1;
      if (pp < p0) pp += 1;
      if (pp >= p0 && pp <= p1) {
        const t = (pp - p0) / ((p1 - p0) || 1);
        const s = 0.5 - 0.5 * Math.cos(Math.PI * t);
        return a[1] + (b[1] - a[1]) * s;
      }
    }
    return keys[0][1];
  }
  function derbyGaitPose_(rig, phase) {
    const g = rig.g;
    const TAU = Math.PI * 2;
    const bounceAt = ph => g.bounce.keys ? derbyCurveVal_(g.bounce.keys, ph)
      : g.bounce.mean + g.bounce.amp * Math.cos(TAU * (ph - g.bounce.phase));
    const pitchAt = ph => g.pitch.keys ? derbyCurveVal_(g.pitch.keys, ph)
      : -g.pitch.amp * Math.cos(TAU * (ph - g.pitch.phase));
    // Super jump (rabbit accident): every airborne arc soars far higher; ground crouches unchanged.
    let dy = bounceAt(phase);
    if (rig.superJump && dy < 0) dy *= 2.35;
    const pitch = pitchAt(phase);
    const dyTxt = dy.toFixed(2);
    // Squash on the low point of the bound and (for bounding rigs) stretch out in flight:
    // legs live outside the torso group, so planted feet stay put.
    const sq = Math.max(0, dy) * 0.03;
    const stretch = g.airStretch ? Math.min(0.16, Math.max(0, -dy) * g.airStretch) : 0;
    rig.torso.style.transform = "translateY(" + dyTxt + "px) rotate(" + pitch.toFixed(2) + "deg) scale(" +
      (1 + sq * 0.6 + stretch).toFixed(3) + "," + (1 - sq - stretch * 0.5).toFixed(3) + ")";
    // Secondary motion: tail, ears and rider follow the torso a beat late (~0.12 of a stride).
    let lag = phase - 0.12; lag -= Math.floor(lag);
    const lagPitch = pitchAt(lag);
    let lagDy = bounceAt(lag);
    if (rig.superJump && lagDy < 0) lagDy *= 2.35;
    if (rig.tail) rig.tail.style.transform = "rotate(" + (-1.6 * lagPitch + 4 * Math.sin(TAU * (phase - 0.25))).toFixed(1) + "deg)";
    if (rig.ear) rig.ear.style.transform = "rotate(" + (10 + 6 * lagDy).toFixed(1) + "deg)";
    if (rig.ears) {
      // Rabbit ears stream back at speed, laid flat through the hop and upright again in the crouch.
      const air = Math.max(0, Math.min(1, -(lagDy * 0.7 + dy * 0.3) / 4.4));
      rig.ears.style.transform = "rotate(" + (-(6 + 58 * air)).toFixed(1) + "deg)";
    }
    // Rider counter-rotates the pitch and damps the bounce so the head rides steadier than the mount.
    if (rig.rider) rig.rider.style.transform = "translateY(" + (-0.3 * dy).toFixed(2) + "px) rotate(" + (3 - 0.55 * lagPitch).toFixed(1) + "deg)";
    for (let i = 0; i < rig.legs.length; i++) {
      const leg = rig.legs[i], cfg = leg.cfg;
      const travel = cfg.dxTouch - cfg.dxLift;
      const duty = travel / g.strideUnits;
      let q = phase - cfg.offset;
      q -= Math.floor(q);
      let dx, lift = 0, swinging = false, env = 0;
      if (q < duty) {
        // Stance: the foot slides back under the body at ground speed, so it stays planted.
        dx = cfg.dxTouch - travel * (q / duty);
      } else {
        // Swing: front legs snap forward then drop; hind legs sweep under the belly.
        // hold delays the forward sweep so a leg can trail behind after push-off; liftSkew < 1
        // peaks the lift early (fold briefly, then reach straight out), > 1 peaks it late.
        swinging = true;
        const v = (q - duty) / (1 - duty);
        if (cfg.dxReach != null) {
          // Reaching swing (forelegs): extend out to dxReach, then pull back to the landing spot.
          // hold keeps the leg tucked under the chest first (rabbit push-off and ascent).
          const vp = cfg.reachAt || 0.7;
          const rv = cfg.hold ? Math.max(0, (v - cfg.hold) / (1 - cfg.hold)) : v;
          if (rv <= vp) {
            const t = rv / vp;
            dx = cfg.dxLift + (cfg.dxReach - cfg.dxLift) * (1 - Math.pow(1 - t, 2.2));
          } else {
            const t = (rv - vp) / (1 - vp);
            dx = cfg.dxReach + (cfg.dxTouch - cfg.dxReach) * (t * t * (3 - 2 * t));
          }
        } else {
          const hv = cfg.hold ? Math.max(0, (v - cfg.hold) / (1 - cfg.hold)) : v;
          const e = cfg.easeOut ? 1 - Math.pow(1 - hv, 2.2)
            : (cfg.fold < 0 ? 1 - Math.pow(1 - hv, 2.4) : hv * hv * (3 - 2 * hv));
          // dxKick lets a hind leg follow through farther back right after push-off before it sweeps forward.
          let startX = cfg.dxLift;
          if (cfg.dxKick != null) {
            const kv = Math.min(1, v / 0.18);
            startX += (cfg.dxKick - cfg.dxLift) * kv * kv * (3 - 2 * kv);
          }
          dx = startX + (cfg.dxTouch - startX) * e;
        }
        lift = cfg.lift * Math.pow(Math.sin(Math.PI * Math.pow(v, cfg.liftSkew || 1)), 0.75);
        env = Math.sin(Math.PI * v);
      }
      // Foot target relative to its hip, then two-bone IK (hip + knee) to reach it. Hopping rigs
      // tuck relative to the airborne body instead of reaching for the ground, blending back to
      // the ground target at lift-off and touch-down so the feet never pop.
      let down = g.groundY - cfg.hy - dy - lift;
      if (swinging && g.swingRelative) down = g.groundY - cfg.hy - lift - dy * (1 - Math.pow(env, 0.5));
      let r = Math.hypot(dx, down);
      const rMax = cfg.lu + cfg.ll - 0.03;
      const rMin = Math.abs(cfg.lu - cfg.ll) + 0.4;
      if (r > rMax) { const k = rMax / r; dx *= k; down *= k; r = rMax; }
      else if (r < rMin) { const k = rMin / Math.max(r, 0.001); dx *= k; down *= k; r = rMin; }
      const phi = Math.atan2(-dx, down);
      const cosA = (cfg.lu * cfg.lu + r * r - cfg.ll * cfg.ll) / (2 * cfg.lu * r);
      const alpha = Math.acos(Math.max(-1, Math.min(1, cosA)));
      const thetaU = phi + cfg.fold * alpha;
      const kx = -cfg.lu * Math.sin(thetaU), ky = cfg.lu * Math.cos(thetaU);
      let thetaK = Math.atan2(-(dx - kx), down - ky) - thetaU;
      thetaK = Math.atan2(Math.sin(thetaK), Math.cos(thetaK));
      leg.g.style.transform = "translateY(" + dyTxt + "px) rotate(" + (thetaU * 57.29578).toFixed(1) + "deg)";
      leg.shin.style.transform = "rotate(" + (thetaK * 57.29578).toFixed(1) + "deg)";
    }
  }
  function derbySnakePose_(rig, distUnits) {
    const g = rig.g;
    const d = derbySnakeBodyPath_(distUnits);
    if (rig.body) rig.body.setAttribute("d", d);
    if (rig.bands) rig.bands.setAttribute("d", d);
    const wob = Math.sin((Math.PI * 2 / g.waveLen) * distUnits);
    rig.torso.style.transform = "translateY(" + (g.torsoAmp * wob).toFixed(2) + "px) rotate(" + (-g.pitchAmp * wob).toFixed(2) + "deg)";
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
    rig.superJump = !!(el.classList && el.classList.contains("superjump-on"));
    if (rig.kind === "snake") { derbySnakePose_(rig, groundDist / DERBY_PX_PER_UNIT); return; }
    const stridePx = rig.g.strideUnits * DERBY_PX_PER_UNIT;
    let p = groundDist / stridePx + (rig.off || 0);
    p -= Math.floor(p);
    derbyGaitPose_(rig, p);
  }
