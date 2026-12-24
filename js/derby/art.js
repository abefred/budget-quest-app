"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// derby/art.js — Paw Derby racer art: the on-track runners are sprite sheets (see
// derbyRunnerArtHtml_ and assets/derby/sprites/), while the inline SVG shapes here draw the
// small board/order/portrait silhouette icons (derbyMiniSvg_). Loaded before gait.js and derby.js.
  // ======================= animal art (inline SVG icons, side view facing right) =======================
  // Body-part geometry for the SVG silhouette icons; also keeps the runner proportions (leg pivot
  // points, snake wave) in one place. The on-track runners use the PNG sprite strips instead.
  // World scroll speed: the ground plane (dirt, lane guides, hazards, event stripe, finish post)
  // moves this many track-px per camera unit, while runners' pack spread still uses the compact
  // camera D so overtakes stay readable. Every ground-anchored element uses this same factor, so
  // the dirt texture, resting cones and hooves all move together.
  const DERBY_GROUND_SCROLL = 3.04;
  const DERBY_GAIT = {
    // Leg fields: hx/hy hip, lu/ll thigh+shin length, offset = stride fraction where stance starts,
    // dxTouch/dxLift = foot x relative to the hip at touch-down and lift-off, lift = peak swing
    // height, fold = +1 joint bends backward (hock / dog-cat elbow) / -1 knee forward (horse, rabbit,
    // tortoise forelegs), rest = standing angle, sock.
    horse: {
      kind: "ik", strideUnits: 50, groundY: 22.8,
      bounce: { mean: 0.5, amp: 0.5, phase: 0.38 },
      pitch: { amp: 4.5, phase: 0.15 },
      legs: {
        hf: { hx: 11.6, hy: 11.5, lu: 5.6, ll: 5.7, offset: 0.07, dxTouch: 1.2, dxLift: -3.2, lift: 2.3, fold: 1, rest: -7, sock: true },
        hn: { hx: 14.8, hy: 11.5, lu: 5.6, ll: 5.7, offset: 0.00, dxTouch: 1.2, dxLift: -3.0, lift: 2.8, fold: 1, rest: 0, sock: true },
        ff: { hx: 21.4, hy: 11.5, lu: 5.6, ll: 5.7, offset: 0.50, dxTouch: 4.4, dxLift: -2.8, lift: 3.6, fold: -1, rest: 6, sock: true },
        fn: { hx: 24.2, hy: 11.5, lu: 5.6, ll: 5.7, offset: 0.56, dxTouch: 4.2, dxLift: -2.8, lift: 4.0, fold: -1, rest: 0, sock: true }
      }
    },
    // Dog gallop, matched to a golden-retriever reference: hind pair land under the body and push,
    // a long stretched flight with hind legs trailing straight back and forelegs reaching straight
    // forward, forelegs land and take the weight while the hind legs fold up high behind and swing
    // forward under the belly; the gathered phase stays low (no second big hop).
    dog: {
      kind: "ik", strideUnits: 38, groundY: 22.8,
      bounce: { keys: [[0, 0.35], [0.06, 0.55], [0.13, 0.80], [0.24, 0.10], [0.34, -1.00], [0.45, 0.20], [0.50, 0.90], [0.54, 1.00], [0.62, 0.98], [0.70, 0.88], [0.80, 0.50], [0.90, 0.26], [0.95, 0.28]] },
      pitch: { keys: [[0, -4], [0.13, -7], [0.30, 0], [0.45, 3], [0.55, 6], [0.64, 4], [0.80, 4], [0.90, 0], [0.96, -3]] },
      legs: {
        // Hind: kicks out behind after push-off, trails straight back in the stretch flight, then
        // folds up high behind and sweeps forward under the belly while the forelegs take the weight.
        hf: { hx: 11.2, hy: 10.6, lu: 6.3, ll: 6.4, offset: 0.05, dxTouch: 1.4, dxLift: -4.4, dxKick: -8.4, lift: 4.7, liftSkew: 0.8, hold: 0.42, easeOut: true, fold: 1, rest: -8, sock: true },
        hn: { hx: 13.4, hy: 10.6, lu: 6.3, ll: 6.4, offset: 0.00, dxTouch: 1.4, dxLift: -4.4, dxKick: -8.6, lift: 5.0, liftSkew: 0.8, hold: 0.42, easeOut: true, fold: 1, rest: 0, sock: true },
        // Front: shoulders sit under the chest (not up at the neck) and the elbow bends BACKWARD
        // (fold: +1) like a dog's, so the bend stays low at the chest instead of swinging up into
        // the head; a modest reach keeps the forearm angled down as it extends.
        ff: { hx: 19.6, hy: 10.6, lu: 6.3, ll: 6.4, offset: 0.50, dxTouch: 5.5, dxLift: -3.4, dxReach: 6.8, reachAt: 0.7, lift: 2.6, liftSkew: 1.1, fold: 1, rest: 8, sock: true },
        fn: { hx: 21.4, hy: 10.6, lu: 6.3, ll: 6.4, offset: 0.56, dxTouch: 5.3, dxLift: -3.2, dxReach: 6.4, reachAt: 0.7, lift: 2.9, liftSkew: 1.1, fold: 1, rest: 0, sock: true }
      }
    },
    // Cat gallop, matched to a bounding-cat reference: compact arched gather with the hind feet under
    // the body, then a full-stretch flight (forelegs straight forward, hind legs straight back),
    // forelegs land and the body rounds over them while the hind legs tuck forward under the belly.
    cat: {
      kind: "ik", strideUnits: 38, groundY: 22.8,
      bounce: { keys: [[0, 0.40], [0.08, 0.55], [0.16, 0.75], [0.25, 0.10], [0.33, -0.90], [0.43, 0.20], [0.47, 0.85], [0.50, 1.00], [0.58, 0.98], [0.66, 0.88], [0.76, 0.60], [0.85, 0.42], [0.94, 0.32]] },
      pitch: { keys: [[0, 1], [0.08, -2], [0.16, -4], [0.28, 0], [0.36, 3], [0.47, 6], [0.58, 5], [0.70, 1], [0.82, 4], [0.92, 3]] },
      legs: {
        hf: { hx: 11.6, hy: 10.6, lu: 6.3, ll: 6.4, offset: 0.05, dxTouch: 1.4, dxLift: -4.4, dxKick: -8.4, lift: 4.6, liftSkew: 0.8, hold: 0.42, easeOut: true, fold: 1, rest: -8, sock: true },
        hn: { hx: 14.0, hy: 10.6, lu: 6.3, ll: 6.4, offset: 0.00, dxTouch: 1.4, dxLift: -4.4, dxKick: -8.6, lift: 5.0, liftSkew: 0.8, hold: 0.42, easeOut: true, fold: 1, rest: 0, sock: true },
        // Front: shoulders under the chest, elbow folding backward (fold: +1) so the bend stays low
        // at the chest rather than jutting into the neck.
        ff: { hx: 19.4, hy: 10.6, lu: 6.3, ll: 6.4, offset: 0.50, dxTouch: 5.6, dxLift: -3.4, dxReach: 6.8, reachAt: 0.7, lift: 2.6, liftSkew: 1.1, fold: 1, rest: 8, sock: true },
        fn: { hx: 21.2, hy: 10.6, lu: 6.3, ll: 6.4, offset: 0.56, dxTouch: 5.5, dxLift: -3.2, dxReach: 6.4, reachAt: 0.7, lift: 2.9, liftSkew: 1.1, fold: 1, rest: 0, sock: true }
      }
    },
    // Bounding hop, matched to a rabbit reference: hind pair push, a long airborne arc with hind legs
    // trailing back and forelegs reaching forward-down, forefeet land, then a low crouched gather
    // with the hind feet tucked under the belly for the next push.
    rabbit: {
      kind: "ik", strideUnits: 46, groundY: 22.8, swingRelative: true, airStretch: 0.022,
      bounce: { keys: [[0, 0.25], [0.05, 0.38], [0.09, 0.00], [0.12, -0.80], [0.20, -3.00], [0.29, -4.40], [0.38, -3.40], [0.44, -1.30], [0.48, 0.80], [0.50, 1.00], [0.56, 1.05], [0.63, 0.70], [0.70, 0.42], [0.80, 0.30], [0.90, 0.22], [0.97, 0.20]] },
      pitch: { keys: [[0, -1], [0.06, -3], [0.16, -7], [0.30, -4], [0.42, 0], [0.50, 5], [0.58, 6], [0.70, 2], [0.85, -2], [0.95, -1]] },
      legs: {
        // Hind: push, then kick straight out behind through the flight, hold that stretch, and
        // only fold forward under the belly once the body is descending into the crouch.
        hf: { hx: 11.8, hy: 16.5, lu: 3.3, ll: 3.4, offset: 0.02, dxTouch: 1.1, dxLift: -2.1, dxKick: -5.8, lift: 4.0, liftSkew: 0.8, hold: 0.25, easeOut: true, fold: 1, rest: -8, sock: false },
        hn: { hx: 14.2, hy: 16.5, lu: 3.3, ll: 3.4, offset: 0.00, dxTouch: 1.2, dxLift: -2.3, dxKick: -6.2, lift: 4.4, liftSkew: 0.8, hold: 0.25, easeOut: true, fold: 1, rest: 0, sock: false },
        // Front: stay folded under the chest through the push-off and ascent (hold), then reach
        // forward-down in flight and pull back to land.
        ff: { hx: 20.8, hy: 15.5, lu: 3.8, ll: 3.9, offset: 0.49, dxTouch: 4.2, dxLift: -2.6, dxReach: 5.8, reachAt: 0.65, hold: 0.5, lift: 2.8, fold: -1, rest: 8, sock: false },
        fn: { hx: 23.2, hy: 15.5, lu: 3.8, ll: 3.9, offset: 0.55, dxTouch: 4.2, dxLift: -2.6, dxReach: 5.8, reachAt: 0.65, hold: 0.5, lift: 3.1, fold: -1, rest: 0, sock: false }
      }
    },
    // Scuttling walk: diagonal pairs (front-near + hind-far, then front-far + hind-near) alternate
    // on tiny legs with quick steps, shell bobbing and rocking on each contact.
    tortoise: {
      kind: "ik", strideUnits: 24, groundY: 22.8,
      bounce: { keys: [[0, 0.10], [0.10, 0.35], [0.25, 0.10], [0.38, 0.08], [0.50, 0.10], [0.60, 0.35], [0.75, 0.10], [0.88, 0.08]] },
      pitch: { keys: [[0, -1], [0.125, 2], [0.30, 0], [0.50, -1], [0.625, 2], [0.80, 0]] },
      legs: {
        hf: { hx: 11.2, hy: 19.2, lu: 1.9, ll: 2.0, offset: 0.00, dxTouch: 1.5, dxLift: -1.5, lift: 1.3, fold: 1, rest: -5, sock: false },
        hn: { hx: 15.8, hy: 19.2, lu: 1.9, ll: 2.0, offset: 0.50, dxTouch: 1.5, dxLift: -1.5, lift: 1.3, fold: 1, rest: 0, sock: false },
        ff: { hx: 27.2, hy: 19.2, lu: 1.9, ll: 2.0, offset: 0.50, dxTouch: 1.5, dxLift: -1.5, lift: 1.3, fold: -1, rest: 5, sock: false },
        fn: { hx: 31.6, hy: 19.2, lu: 1.9, ll: 2.0, offset: 0.00, dxTouch: 1.5, dxLift: -1.5, lift: 1.3, fold: -1, rest: 0, sock: false }
      }
    },
    // Slithering wave: the body wave travels backward at ground speed so the coils grip instead of sliding.
    snake: {
      kind: "snake", waveLen: 22, waveAmp: 4.0, torsoAmp: 0.25, pitchAmp: 1.2
    }
  };
  function derbyLegSvg_(key, leg) {
    const hy = leg.hy, ky = +(hy + leg.lu).toFixed(2), ey = +(hy + leg.lu + leg.ll).toFixed(2);
    const near = key.charAt(1) === "n";
    const rest = leg.rest ? ` transform="rotate(${leg.rest} ${leg.hx} ${hy})"` : "";
    return `<g class="derby-leg${near ? " derby-leg-near" : " derby-leg-far"}" data-leg="${key}" style="transform-origin:${leg.hx}px ${hy}px"${rest}>` +
      `<path class="derby-limb" d="M${leg.hx} ${hy} L${leg.hx} ${ky}"/>` +
      `<g class="derby-shin" style="transform-origin:${leg.hx}px ${ky}px">` +
        `<path class="derby-limb" d="M${leg.hx} ${ky} L${leg.hx} ${ey}"/>` +
        (leg.sock ? `<path class="derby-sock" d="M${leg.hx} ${+(ky + leg.ll * 0.55).toFixed(2)} L${leg.hx} ${ey}"/>` : "") +
        `<path class="derby-hoof" d="M${leg.hx} ${+(ey - 0.35).toFixed(2)} L${leg.hx} ${+(ey + 0.05).toFixed(2)}"/>` +
      `</g></g>`;
  }
  function derbyLegsSvg_(species, keys) {
    const legs = DERBY_GAIT[species].legs;
    return keys.map(k => derbyLegSvg_(k, legs[k])).join("");
  }
  function derbySnakeBodyPath_(distUnits) {
    const g = DERBY_GAIT.snake;
    const k = (Math.PI * 2) / g.waveLen;
    const x0 = 2.5, x1 = 34, n = 12;
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = x0 + (x1 - x0) * t;
      const baseY = 19 - 6 * t; // tail low, neck rising into the head
      // Taper the wave to nothing at the head so the neck stays attached; tail whip stays lively.
      const env = Math.pow(1 - t, 0.35) * (0.5 + 0.5 * Math.sin(Math.PI * Math.min(1, t * 1.15)));
      const y = baseY + g.waveAmp * env * Math.sin(k * (x + distUnits));
      pts.push([x, y]);
    }
    let d = "M" + pts[0][0].toFixed(1) + " " + pts[0][1].toFixed(1);
    for (let i = 1; i < n; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
      d += " Q" + pts[i][0].toFixed(1) + " " + pts[i][1].toFixed(1) + " " + mx.toFixed(1) + " " + my.toFixed(1);
    }
    d += " L" + pts[n][0].toFixed(1) + " " + pts[n][1].toFixed(1);
    return d;
  }
  function derbyJockeySvg_(dx, dy) {
    const t = (dx || dy) ? ` transform="translate(${dx || 0},${dy || 0})"` : "";
    return '<g class="derby-rider" style="transform-origin:21px 10px">' + `<g class="derby-jockey-g"${t}>` +
      '<circle class="derby-jockey-head" cx="21.6" cy="4" r="2.1"/>' +
      '<path class="derby-jockey-cap" d="M19.4 3.4 C19.8 1.4 23.2 1.2 24 3.2 Z"/>' +
      '<path class="derby-jockey" d="M18.4 9 C19 6.4 22.8 6 24.2 8.4 L23 10.6 L18.6 10.4 Z"/>' +
      '</g></g>';
  }
  function derbyAnimalSvg_(species) {
    let art = "";
    if (species === "dog") {
      art =
        derbyLegsSvg_("dog", ["hf", "ff"]) +
        '<g class="derby-torso" style="transform-origin:18px 11px">' +
          '<path class="derby-tail-line" style="transform-origin:8.5px 10.5px" d="M8.5 10.5 C5.5 8 4 5.5 3.2 3.5"/>' +
          '<ellipse class="derby-body" cx="16.5" cy="10.6" rx="9.5" ry="4.2"/>' +
          '<ellipse class="derby-accent" cx="22.8" cy="12.4" rx="2.4" ry="2.8"/>' +
          '<circle class="derby-body" cx="28.5" cy="9" r="4.2"/>' +
          '<ellipse class="derby-accent" cx="29" cy="11.3" rx="3.2" ry="2.2"/>' +
          '<ellipse class="derby-accent" cx="32.5" cy="10.6" rx="3.2" ry="2.1"/>' +
          '<path class="derby-body derby-dog-ear" style="transform-origin:26px 6.6px" d="M25.6 6.4 C24 7.6 23.8 10.4 24.8 12 C26.5 11 27 8.6 26.8 6.4 Z"/>' +
          '<circle class="derby-eye" cx="30" cy="8.4" r="0.8"/>' +
          '<circle class="derby-nose" cx="35.2" cy="10.4" r="1.1"/>' +
          derbyJockeySvg_(0, 0.3) +
        '</g>' +
        derbyLegsSvg_("dog", ["hn", "fn"]);
    } else if (species === "rabbit") {
      art =
        derbyLegsSvg_("rabbit", ["hf", "ff"]) +
        '<g class="derby-torso" style="transform-origin:18px 13px">' +
          '<circle class="derby-body" cx="7.5" cy="12.5" r="2.4"/>' +
          '<circle class="derby-body" cx="13.5" cy="13.8" r="6"/>' +
          '<ellipse class="derby-body" cx="19.5" cy="13" rx="5.2" ry="4.4"/>' +
          '<circle class="derby-body" cx="26.5" cy="9" r="4"/>' +
          '<g class="derby-ears" style="transform-origin:27px 6.8px">' +
          '<path class="derby-body" d="M24.2 6.6 C23.2 3 23.6 0.4 25.2 0.2 C26.8 1.2 26.8 4.2 26.6 6.8 Z"/>' +
          '<path class="derby-body" d="M27.6 6.2 C28 3 29.2 0.9 30.7 1 C31.5 2.4 30.4 5 29.4 7 Z"/>' +
          '<path class="derby-accent" d="M24.9 6.2 C24.3 3.4 24.6 1.4 25.3 1.2 C26.1 2 26.1 4.2 26 6.4 Z"/>' +
          '<path class="derby-accent" d="M28.3 6 C28.6 3.6 29.4 1.8 30.2 1.9 C30.7 2.8 30 4.7 29.2 6.4 Z"/>' +
          '</g>' +
          '<circle class="derby-accent" cx="30.2" cy="9.8" r="0.9"/>' +
          '<circle class="derby-eye" cx="28.1" cy="8.4" r="0.8"/>' +
          derbyJockeySvg_(0, 0) +
        '</g>' +
        derbyLegsSvg_("rabbit", ["hn", "fn"]);
    } else if (species === "cat") {
      art =
        derbyLegsSvg_("cat", ["hf", "ff"]) +
        '<g class="derby-torso" style="transform-origin:18px 11px">' +
          '<path class="derby-tail-line" style="transform-origin:8px 11px" d="M8 11 C3.5 10.5 2 6 4 3.2"/>' +
          '<path class="derby-stripe" d="M3.4 7.2 L5.3 6.6 M3.2 4.8 L5 5.4"/>' +
          '<ellipse class="derby-body" cx="16.5" cy="10.6" rx="9" ry="4"/>' +
          '<ellipse class="derby-accent" cx="22.4" cy="12.4" rx="2" ry="2.4"/>' +
          '<path class="derby-stripe" d="M11.5 8.6 C11 10 11 11.4 11.6 12.8 M15.2 7.8 C14.7 9.6 14.7 11.4 15.3 13.2 M19 8.2 C18.6 9.8 18.6 11.2 19.1 12.8"/>' +
          '<circle class="derby-body" cx="27.5" cy="8.8" r="4"/>' +
          '<path class="derby-body" d="M24.2 6.4 L23.8 2 L27 4.6 Z"/>' +
          '<path class="derby-body" d="M28.6 4.6 L31.4 2.4 L31.2 6.6 Z"/>' +
          '<path class="derby-accent" d="M25 5.8 L24.7 3.4 L26.4 5 Z"/>' +
          '<path class="derby-accent" d="M29 5 L30.8 3.6 L30.7 6.2 Z"/>' +
          '<ellipse class="derby-accent" cx="29.8" cy="10.6" rx="2.2" ry="1.6"/>' +
          '<path class="derby-stripe" d="M26.8 5.4 L27 6.8 M28.6 5 L28.9 6.4"/>' +
          '<circle class="derby-nose" cx="30.8" cy="10.2" r="0.6"/>' +
          '<circle class="derby-eye" cx="29.1" cy="8.3" r="0.8"/>' +
          '<path class="derby-whisker" d="M31.5 10 L36 9 M31.5 10.8 L36 11.8"/>' +
          derbyJockeySvg_(0, 0.3) +
        '</g>' +
        derbyLegsSvg_("cat", ["hn", "fn"]);
    } else if (species === "snake") {
      const bodyD = derbySnakeBodyPath_(0);
      art =
        '<g class="derby-snake-legs derby-legs derby-legs-back"><path d="M12 16 L9 22"/><path d="M16 16.5 L16.5 22.5"/></g>' +
        '<g class="derby-snake-legs derby-legs derby-legs-front"><path d="M23 15.5 L27 22"/><path d="M27 14.5 L32 20.5"/></g>' +
        '<g class="derby-torso" style="transform-origin:20px 14px">' +
          `<path class="derby-snake-body" d="${bodyD}"/>` +
          `<path class="derby-snake-bands" d="${bodyD}"/>` +
          '<ellipse class="derby-body" cx="33.8" cy="11" rx="3.4" ry="2.5"/>' +
          '<ellipse class="derby-accent" cx="33.8" cy="12.1" rx="2.4" ry="1.1"/>' +
          '<path class="derby-tongue" d="M36.8 10.6 L38.8 10 M36.8 10.6 L38.8 11.5"/>' +
          '<circle class="derby-eye" cx="34.2" cy="10" r="0.7"/>' +
          derbyJockeySvg_(0.5, 3.5) +
        '</g>';
    } else if (species === "tortoise") {
      art =
        derbyLegsSvg_("tortoise", ["hf", "ff"]) +
        '<g class="derby-torso" style="transform-origin:20px 16px">' +
          '<path class="derby-accent" d="M5 15.5 L1.8 17 L6 17.2 Z"/>' +
          '<path class="derby-body" d="M6 16.5 C6 10.5 12 7 20 7 C28 7 34 10.5 34 16.5 Z"/>' +
          '<rect class="derby-accent derby-shell-rim" x="4.5" y="16" width="31" height="3.2" rx="1.6" opacity=".95"/>' +
          '<path class="derby-shell-lines" d="M12 10 C14 12 14.5 14 13.5 16.4 M20 7.4 C20 11 20 13.5 20 16.4 M28 10 C26 12 25.5 14 26.5 16.4 M8 13 C12 11.5 16 12.5 20 12.5 C24 12.5 28 11.5 32 13.5"/>' +
          '<path class="derby-accent" d="M33.5 13.4 C34.8 11.6 37.8 11.6 38.6 13.6 C39.2 15.6 37.4 17.4 35.2 17.2 L33.2 16.8 Z"/>' +
          '<circle class="derby-eye" cx="36.2" cy="13.4" r="0.7"/>' +
          derbyJockeySvg_(0, -0.5) +
        '</g>' +
        derbyLegsSvg_("tortoise", ["hn", "fn"]);
    } else {
      // horse (default)
      art =
        derbyLegsSvg_("horse", ["hf", "ff"]) +
        '<g class="derby-torso" style="transform-origin:19px 11.5px">' +
          '<g class="derby-tail" style="transform-origin:9px 11px"><path d="M8 10 C4 8 2 11 1 17 C3.5 14.8 6 13.8 9 13 Z"/></g>' +
          '<ellipse class="derby-body" cx="16" cy="10.8" rx="9" ry="4.2"/>' +
          '<path class="derby-body" d="M21 11 L26 6 L30 4 L34 6 L33 8.5 L29 8 L25 15 Z"/>' +
          '<path class="derby-detail" d="M25.2 5 C23.5 6 22 8.2 21 11.2 L23.4 11 C24.2 8.8 25.4 7 27.2 6 Z"/>' +
          '<path class="derby-body" d="M27.5 5 L28 1.6 L30.2 4.6 Z"/>' +
          '<path class="derby-accent" d="M30.4 4.7 L33.2 6 L32.6 8.1 L30.5 7.2 Z"/>' +
          '<circle class="derby-eye" cx="31.2" cy="6.2" r="0.75"/>' +
          derbyJockeySvg_(0, 0) +
        '</g>' +
        derbyLegsSvg_("horse", ["hn", "fn"]);
    }
    return '<svg class="derby-animal-svg" viewBox="0 0 40 24" aria-hidden="true">' + art + '</svg>';
  }

  // Runner markup for the track: an 8-frame run strip (192x112 cells = 4x the 48x28 box),
  // a standing idle pose for the gate, and the horse's riderless buck pose. CSS swaps the
  // background image by state and offsets the strip by --frame (set from ground distance).
  function derbyRunnerArtHtml_(h) {
    // The url() lives in a custom property consumed by style.css, so browsers resolve it
    // against the stylesheet (css/) — hence the ../ prefix.
    const base = "../assets/derby/sprites/" + h.id;
    const vars = `--sprite-run:url('${base}-run.png');--sprite-idle:url('${base}-idle.png');` +
      (h.id === "mochi" ? `--sprite-buck:url('${base}-buck.png');` : "");
    // Tortoise jet pack: a layered painterly exhaust plume (soft halo, orange outer flame, golden
    // middle, white-blue core + drifting embers) instead of the old flat capsule.
    const jet = h.species === "tortoise"
      ? '<span class="derby-jet" aria-hidden="true"><svg class="derby-jet-svg" viewBox="0 0 64 32">' +
          '<defs>' +
            '<linearGradient id="bqJetOuter" x1="1" y1="0" x2="0" y2="0">' +
              '<stop offset="0" stop-color="#ffe08a"/><stop offset="0.2" stop-color="#fdba4d"/><stop offset="0.52" stop-color="#fb7a2c"/>' +
              '<stop offset="0.8" stop-color="#ef4444" stop-opacity="0.72"/><stop offset="1" stop-color="#991b1b" stop-opacity="0"/>' +
            '</linearGradient>' +
            '<linearGradient id="bqJetMid" x1="1" y1="0" x2="0" y2="0">' +
              '<stop offset="0" stop-color="#fffdf0"/><stop offset="0.3" stop-color="#fff0a6"/><stop offset="0.68" stop-color="#ffc93c"/><stop offset="1" stop-color="#fb923c" stop-opacity="0"/>' +
            '</linearGradient>' +
            '<linearGradient id="bqJetCore" x1="1" y1="0" x2="0" y2="0">' +
              '<stop offset="0" stop-color="#e0f2fe"/><stop offset="0.45" stop-color="#ffffff"/><stop offset="1" stop-color="#bae6fd" stop-opacity="0"/>' +
            '</linearGradient>' +
          '</defs>' +
          '<path class="jet-halo" d="M60 8 C52 2 41 1 31 4 C23 6 17 2 9 6 C14 10 13 14 4 16 C13 18 14 22 10 26 C18 28 25 25 32 27 C42 30 52 28 60 24 Z" fill="url(#bqJetOuter)" opacity="0.32"/>' +
          '<path class="jet-outer" d="M62 11 C54 6 46 5 38 7 C31 9 26 5 18 7 C15 8 13 8 11 10 C14 12 14 14 8 16 C14 18 15 20 12 23 C17 24 22 23 27 23 C33 24 36 25 41 25 C48 26 55 24 62 21 Z" fill="url(#bqJetOuter)"/>' +
          '<path class="jet-mid" d="M62 13 C56 10 50 9 44 11 C38 13 34 10 28 12 C25 13 22 14 20 16 C23 17 24 18 22 20 C26 21 30 20 34 20 C39 21 42 21 46 21 C52 21 57 20 62 18.5 Z" fill="url(#bqJetMid)"/>' +
          '<path class="jet-core" d="M62 14.2 C58 12.8 54 12.4 50 13.2 C46 14 42 13 38 14.2 C40 15.2 40.5 16.6 38 17.6 C42 18.6 46 18.2 50 18 C54 18.2 58 17.4 62 17.6 Z" fill="url(#bqJetCore)"/>' +
          '<circle class="jet-ember jet-ember-a" cx="17" cy="10" r="1.1" fill="#fde68a"/>' +
          '<circle class="jet-ember jet-ember-b" cx="12" cy="21" r="0.9" fill="#fdba74"/>' +
          '<circle class="jet-ember jet-ember-c" cx="22" cy="24" r="0.8" fill="#fde68a"/>' +
        '</svg></span>'
      : "";
    const legs = h.species === "snake"
      ? '<svg class="derby-snake-legs" viewBox="0 0 40 24" aria-hidden="true">' +
          '<g class="derby-legs derby-legs-back"><path d="M12 16 L9 22"/><path d="M16 16.5 L16.5 22.5"/></g>' +
          '<g class="derby-legs derby-legs-front"><path d="M23 15.5 L27 22"/><path d="M27 14.5 L32 20.5"/></g>' +
        '</svg>'
      : "";
    return jet + `<span class="derby-sprite derby-animal-svg" style="${vars}" aria-hidden="true"></span>` + legs;
  }

  function derbyMiniSvg_(h, inkColor) {
    const c = esc(inkColor ? "var(--ink, #ffffff)" : h.color);
    return `<span class="derby-mini" data-species="${esc(h.species)}" style="--c:${c};--c2:${inkColor ? c : esc(h.accent || "#ffffff")};--c3:${inkColor ? c : esc(h.detail || "#333333")}">${derbyAnimalSvg_(h.species)}</span>`;
  }
