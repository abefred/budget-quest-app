"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// derby/constants.js — Paw Derby constants and lane geometry (pure data/math, no mutable state).
// Biomes, events, roster, room and lane metrics. Loaded before derby.js in the browser (classic
// <script>); under Node it also publishes the same names onto globalThis so the split pure-logic
// files (and the tests) can read them as bare globals.
  const DERBY_CONFIG = {
    welcomeCoins: 500,
    grantCoins: 100,
    grantIntervalMs: 10 * 60 * 1000,
    maxCoins: 2000,
    stakes: [10, 25, 50, 100],
    rtp: 0.94, // expected return: 94% of staked coins paid back over time
    raceDurationMs: 25000,
    historySize: 5,
    // Event line + card roulette: once the whole pack has crossed the trigger line, race time
    // crawls in slow motion while a Mario-Kart-style card roulette flickers through every
    // accident type and clear, landing on the outcome already rolled for this race.
    reveal: {
      line: 0.32,          // lap fraction where the event trigger line sits
      slowRate: 0.12,      // race-time speed during the roulette (heavy slow-mo, never full stop)
      spinMs: 1500,        // wall time the card roulette flickers before landing
      holdMs: 1200,        // wall time the landed card stays before normal speed resumes
      steps: 12,           // number of card switches during the spin
      preEventSpeed: 0.8   // warped runners run at this fraction of pace until their event fires
    },
    // Per-race form: each runner's base speed weight is multiplied by 1 ± formSwing, so the
    // odds board genuinely changes every race.
    formSwing: 0.18,
    // Pacing profiles: clean finishers get a smooth surge/dip curve (zero at the start and at the
    // finish) so runners can lead early, get caught and overtake mid-race — the pre-rolled finish
    // time and final order never change. Slopes stay positive while 2π·maxLead + 4π·maxRipple < 1.
    // Wide enough swings that the field visibly spreads and bunches on screen.
    pace: { maxLead: 0.06, maxRipple: 0.015 },
    // Camera follow: the camera blends linear race time with the leader's progress (0 = pure
    // time, 1 = locked to the leader), so surges pull the leader ahead on screen and the camera
    // catches up — overtakes read on the track, not just in the HUD.
    camera: { leadFollow: 0.5 },
    // Brief slow motion as the winner crosses the wire (every race); photo finishes keep their
    // longer plan window instead.
    finishSlow: { beforeMs: 150, afterMs: 250, rate: 0.55 },
    // Pre-race countdown pacing: pause after the arena opens before "3" appears, hold each beat
    // (3 · 2 · 1) and keep "GO!" on screen a touch longer before the race HUD settles in.
    countdown: { startDelayMs: 900, stepMs: 850, goHoldMs: 950 },
    // After crossing the finish line, runners keep galloping off the right side of the screen.
    exitSpeed: 165, // px per second
    // Pacing windows as a fraction of the race: calm opening, hazard window (with a telegraph
    // before any accident), wind-down, then a clean final sprint.
    phases: { quietUntil: 0.28, hazardUntil: 0.72, sprintStart: 0.82, telegraphMs: 600 },
    // Mixed-species lineup, fastest to slowest by base weight. Numbers on the board are the
    // 1-based positions in this list. The tortoise has a small base weight (4): it is still a
    // heavy longshot but its track-biome boosts and penalties now visibly move the odds.
    // color = main natural coat/shell color, accent = light markings, detail = dark markings.
    // stats = athlete-profile ratings (0–100) for the character card only; they don't affect race
    // maths (the `weight` and biome modifiers above do). Speed mirrors the weight ranking.
    horses: [
      { id: "mochi", name: "Mochi", species: "horse", speciesName: "Horse", icon: "🐎", weight: 32, color: "#9b5228", accent: "#f5efe6", detail: "#3d2414", stats: { speed: 100, strength: 88, stamina: 92, agility: 76, luck: 58 } },
      { id: "pepper", name: "Pepper", species: "dog", speciesName: "Dog", icon: "🐕", weight: 25, color: "#5b738c", accent: "#f1f5f9", detail: "#3f4c5c", stats: { speed: 78, strength: 70, stamina: 74, agility: 86, luck: 62 } },
      { id: "biscuit", name: "Biscuit", species: "rabbit", speciesName: "Rabbit", icon: "🐇", weight: 21, color: "#f1eadf", accent: "#f0a3b4", detail: "#d8cbb8", stats: { speed: 66, strength: 45, stamina: 55, agility: 96, luck: 60 } },
      { id: "noodle", name: "Noodle", species: "cat", speciesName: "Cat", icon: "🐈", weight: 14, color: "#e18a2e", accent: "#fbe7c6", detail: "#b9651a", stats: { speed: 44, strength: 52, stamina: 58, agility: 90, luck: 58 } },
      { id: "midnight", name: "Midnight", species: "snake", speciesName: "Snake", icon: "🐍", weight: 8, color: "#1e8050", accent: "#d9e88a", detail: "#145c38", stats: { speed: 25, strength: 48, stamina: 68, agility: 94, luck: 66 } },
      { id: "boba", name: "Boba", species: "tortoise", speciesName: "Tortoise", icon: "🐢", weight: 4, color: "#68742c", accent: "#9aa651", detail: "#3b4418", stats: { speed: 13, strength: 92, stamina: 100, agility: 22, luck: 96 } }
    ]
  };
  // Track biomes: one rolls each round alongside the cast shuffle and form. Each biome scales
  // species weights (built into every odds computation): +25% for a favoured species, -20% for
  // a hampered one, 1 = unaffected. The tortoise is a biome specialist: its favoured biomes
  // (Desert, Wetland) give it x2.5 instead, so the boost visibly moves the board.
  const DERBY_BIOME_ORDER = ["meadow", "japan", "usa", "india", "australia", "brazil"];
  const DERBY_BIOMES = {
    meadow: {
      id: "meadow", name: "Meadow", icon: "🌿", hazard: "", note: "Home track — neutral ground, everyone at base speed",
      mods: { horse: 1, dog: 1, rabbit: 1, cat: 1, snake: 1, tortoise: 1 }
    },
    japan: {
      id: "japan", name: "Japan", icon: "⛩️", hazard: "Ice slide", note: "Snowy Fuji track — cats and rabbits thrive; horse, dog, snake, tortoise struggle",
      mods: { horse: 0.8, dog: 0.8, rabbit: 1.25, cat: 2, snake: 0.8, tortoise: 0.8 }
    },
    usa: {
      id: "usa", name: "USA", icon: "🌵", hazard: "Cactus", note: "Route 66 desert — mustangs, rattlers and desert tortoises shine; dog struggles",
      mods: { horse: 1.25, dog: 0.8, rabbit: 1, cat: 1, snake: 1.5, tortoise: 2.5 }
    },
    india: {
      id: "india", name: "India", icon: "🛕", hazard: "Mud pit & floods", note: "Monsoon trail — cobras rule, tortoise and dog hold up; horse, rabbit, cat sink",
      mods: { horse: 0.8, dog: 1, rabbit: 0.8, cat: 0.8, snake: 2.5, tortoise: 1.25 }
    },
    australia: {
      id: "australia", name: "Australia", icon: "🦘", hazard: "Rockfall", note: "Red outback quarry — dogs and rabbits bound ahead; horse, cat, snake, tortoise struggle",
      mods: { horse: 0.8, dog: 1.5, rabbit: 1.25, cat: 0.8, snake: 0.8, tortoise: 0.8 }
    },
    brazil: {
      id: "brazil", name: "Brazil", icon: "🌴", hazard: "Flash floods", note: "Amazon rainforest — jaguars, anacondas and river turtles thrive; horse, dog, rabbit lag",
      mods: { horse: 0.8, dog: 0.8, rabbit: 0.8, cat: 1.75, snake: 1.5, tortoise: 2.5 }
    }
  };
  // Base 70% of races are clean and follow base speed; each biome overrides the clean chance and
  // scales individual accident weights (see biomeEvents below). Accident chances (and the disaster
  // sub-outcomes) are baked into the pair odds.
  const DERBY_EVENTS = {
    cleanChance: 0.70,
    accidentWeights: {
      jet: 18,       // tortoise pops a jet pack
      legs: 16,      // snake sprouts legs when it is trailing
      chase: 14,     // dog lunges after the rabbit (rabbit bolts, dog gets distracted)
      explosion: 18, // a random runner is blown off the track (DNF)
      buck: 16,      // horse throws the rider and bolts the other way (DNF)
      fight: 18,     // cat and dog stop to brawl instead of racing (both DNF)
      superjump: 14, // rabbit springs into huge super jumps and bounds ahead
      rabbitStop: 10,// rabbit freezes just short of the line and everyone passes it (DNF)
      mouse: 12,     // cat spots a mouse and chases it instead of racing (DNF)
      fetch: 12,     // dog spots a ball and bolts after it instead of racing (DNF)
      quake: 12,     // earthquake: track cracks, slow runners fall in (DNF, speed-based)
      hurricane: 10, // hurricane headwinds: light runners pushed back, heavy ones plough on (no DNF)
      tornado: 10,   // tornado snatches the front-runner (highest weight) + optional second (DNF)
      flood: 12,     // flash flood: stragglers and water-haters swept away (DNF, speed + swimmer)
      storm: 12,     // thunderstorm: lightning strikes up to 2 random runners (DNF, pure luck)
      bees: 10,      // bee swarm: one random runner gets stung and bolts ahead (panic speed surge)
      cone: 12,      // cone trip: a traffic cone appears ahead of one random runner, trips them, they stop briefly then chase the pack (no DNF)
      cactus: 12,    // desert signature: a runner backs into a cactus (DNF, random target)
      rockfall: 14,  // rocky signature: boulders tumble down; slow runners get flattened (DNF)
      ice: 14,       // snow signature: ice patch; poor grip slides a runner out of control (DNF)
      mud: 12        // wetland signature: a runner sinks into a mud pit (DNF, random target)
    },
    // Per-biome event profile: clean chance and accident-weight multipliers (omitted types = 1,
    // 0 = impossible on that track). Signature hazards only appear on their home biome.
    biomeEvents: {
      meadow: {
        cleanChance: 0.74,
        accidentMods: {
          bees: 1.6, fetch: 1.5, mouse: 1.5, fight: 1.2, cone: 1,
          quake: 0.5, hurricane: 0.5, tornado: 0.6, flood: 0.5,
          cactus: 0, rockfall: 0, ice: 0, mud: 0
        }
      },
      japan: {
        cleanChance: 0.61,
        accidentMods: {
          storm: 1.4, hurricane: 1.4, rabbitStop: 1.3, cone: 0.8,
          flood: 0.3, tornado: 0.5, bees: 0.2,
          cactus: 0, rockfall: 0, ice: 1, mud: 0
        }
      },
      usa: {
        cleanChance: 0.70,
        accidentMods: {
          tornado: 1.5, buck: 1.3, fetch: 1.2, cone: 1.1,
          flood: 0.2, storm: 0.4, bees: 0.5,
          cactus: 1, rockfall: 0, ice: 0, mud: 0
        }
      },
      india: {
        cleanChance: 0.64,
        accidentMods: {
          flood: 2.75, hurricane: 1.4, storm: 1.2, cone: 0.7,
          quake: 0.35, tornado: 0.5, bees: 0.7,
          cactus: 0, rockfall: 0, ice: 0, mud: 1
        }
      },
      australia: {
        cleanChance: 0.66,
        accidentMods: {
          quake: 2.0, buck: 1.2, superjump: 1.1, cone: 1.4,
          flood: 0.25, hurricane: 0.5, bees: 0.5,
          cactus: 0, rockfall: 1, ice: 0, mud: 0
        }
      },
      brazil: {
        cleanChance: 0.66,
        accidentMods: {
          flood: 1.8, chase: 1.5, superjump: 1.2, bees: 1.5,
          storm: 1.2, hurricane: 0.8, quake: 0.5, tornado: 0.5, cone: 0.8,
          cactus: 0, rockfall: 0, ice: 0, mud: 0
        }
      }
    },
    jetWeight: 70,
    legsWeight: 40,
    chaseRabbitWeight: 38,
    chaseDogWeight: 8,
    superJumpWeight: 52,
    // Hurricane: species weight multipliers while the headwind blows (no DNFs).
    hurricaneMods: { rabbit: 0.55, cat: 0.55, dog: 0.8, snake: 0.8, horse: 1.05, tortoise: 1.05 },
    // Tornado: chance a second runner gets clipped alongside the snatched front-runner.
    tornadoExtraChance: 0.15,
    // Bee swarm: the stung runner's weight is set to this (panic sprint).
    beeBoostWeight: 45,
    // Cone trip: the tripped runner's finish weight is scaled by weightMod (a brief stall costs
    // them ground, so they're less likely to win) and they stop for stopMinMs..stopMaxMs race time.
    coneTrip: { weightMod: 0.55, stopMinMs: 600, stopMaxMs: 850 },
    // Earthquake / rockfall: fall chance = clamp((threshold - share) * slope + floor, floor, cap).
    quake: { threshold: 0.28, slope: 2.5, floor: 0.08, cap: 0.65 },
    rockfall: { threshold: 0.26, slope: 3.0, floor: 0.05, cap: 0.75, maxDnf: 3 },
    // Flash flood: sweep chance = clamp((threshold - share) * slope, floor, cap) * species factor.
    flood: {
      threshold: 0.30, slope: 2.2, floor: 0.05, cap: 0.8,
      speciesFactor: { dog: 0.5, snake: 0.4, tortoise: 0.6, cat: 1.3, rabbit: 1.2, horse: 1.1 }
    },
    // Ice slide: each runner slips independently with baseChance * species grip factor.
    ice: {
      baseChance: 0.22,
      speciesFactor: { rabbit: 0.45, dog: 0.55, cat: 0.8, horse: 1.15, snake: 1.3, tortoise: 1.35 }
    },
    // Thunderstorm: each runner is struck independently with hitChance; at most maxStruck in total.
    storm: { hitChance: 0.18, maxStruck: 2 },
    // On-track slow-motion window for each disaster: race-time span (ms) at the given rate.
    disasters: {
      quake: { raceMs: 550, rate: 0.22 },
      hurricane: { raceMs: 900, rate: 0.45 },
      tornado: { raceMs: 650, rate: 0.4 },
      flood: { raceMs: 800, rate: 0.5 },
      storm: { raceMs: 350, rate: 0.35 },
      bees: { raceMs: 650, rate: 0.55 },
      cactus: { raceMs: 450, rate: 0.45 },
      rockfall: { raceMs: 550, rate: 0.3 },
      ice: { raceMs: 650, rate: 0.4 },
      mud: { raceMs: 600, rate: 0.4 }
    }
  };
  const DERBY_ACCIDENT_TYPES = ["jet", "legs", "chase", "superjump", "explosion", "buck", "fight", "rabbitStop", "mouse", "fetch", "quake", "hurricane", "tornado", "flood", "storm", "bees", "cone", "cactus", "rockfall", "ice", "mud"];
  const DERBY_SIGNATURE_TYPES = ["cactus", "rockfall", "ice", "mud"];
  // Card faces flickered by the event-line roulette. The landed card uses the same icon/title
  // plus a one-line detail naming the runner(s) involved.
  const DERBY_CARD_FACES = {
    clean: { icon: "✅", title: "Clear track!" },
    jet: { icon: "🚀", title: "Jet pack!" },
    legs: { icon: "🦵", title: "Legs!" },
    chase: { icon: "🐇", title: "Rabbit chase!" },
    superjump: { icon: "🦘", title: "Super jump!" },
    explosion: { icon: "💥", title: "Explosion!" },
    buck: { icon: "🤠", title: "Rider bucked!" },
    fight: { icon: "💢", title: "Brawl!" },
    rabbitStop: { icon: "🛑", title: "Sudden stop!" },
    mouse: { icon: "🐭", title: "Mouse chase!" },
    fetch: { icon: "🎾", title: "Ball chase!" },
    quake: { icon: "🏚️", title: "Earthquake!" },
    hurricane: { icon: "🌀", title: "Hurricane!" },
    tornado: { icon: "🌪️", title: "Tornado!" },
    flood: { icon: "🌊", title: "Flash flood!" },
    storm: { icon: "⚡", title: "Thunderstorm!" },
    bees: { icon: "🐝", title: "Bee swarm!" },
    cone: { icon: "🚧", title: "Cone trip!" },
    cactus: { icon: "🌵", title: "Cactus!" },
    rockfall: { icon: "🪨", title: "Rockfall!" },
    ice: { icon: "🧊", title: "Ice slide!" },
    mud: { icon: "🕳️", title: "Mud pit!" }
  };
  const DERBY_REVEAL_DECK = ["clean"].concat(DERBY_ACCIDENT_TYPES);
  const DERBY_KEY = "bq.derby";
  // Same-device pass & play room: local player profiles, a local room session with its own chip
  // stacks (separate from solo Paw Coins), up to 6 players.
  const DERBY_ROOM_KEY = "bq.room";
  const DERBY_PLAYERS_KEY = "bq.players";
  const DERBY_ROOM_STATS_KEY = "bq.roomstats"; // per-profile room history / leaderboard stats
  const DERBY_ROOM_MAX = 6;
  const DERBY_ROOM_START_COINS = 500; // default room stack per player
  const DERBY_ROOM_CHIP_PRESETS = [250, 500, 1000, 2000]; // quick picks beside the custom amount
  const DERBY_ROOM_CHIPS_MIN = 100;
  const DERBY_ROOM_CHIPS_MAX = 10000;
  const DERBY_AVATARS = ["🐱", "🐶", "🦊", "🐼", "🐸", "🦉", "🐯", "🐰", "🦄", "🐻", "🐵", "🐨"];
  const DERBY_PLAYER_COLORS = ["#e11d48", "#2563eb", "#16a34a", "#d97706", "#7c3aed", "#0891b2"];
  const DERBY_LANE_TOP = 44;
  const DERBY_LANE_GAP = 36;
  const DERBY_LANE_H = 34; // runner box height in logical px (matches CSS --lane-h)
  // The runner's x anchor is the left edge of its 58px box; the animal's nose/front sits ~48px
  // to the right, so the finish post's line is offset by this much to meet the nose at finish.
  const DERBY_RUNNER_FRONT = 48;
  const DERBY_RACE_METERS = 1000; // nominal race distance shown on the leader distance-to-go dial
  // Side-view perspective: lanes recede towards the back instead of scaling linearly. Each lane
  // has a depth z in lane units (front lane z = 0, back lane z = count − 1); its projected size
  // is f / (f + z) for the focal length f. Lane heights AND vertical spacing are both proportional
  // to that projected value (so back lanes pack tight and front lanes spread out), then normalised
  // so the lane area still fills 6 × DERBY_LANE_GAP. CSS .derby-lanes / .derby-lane-guides use the
  // same cumulative boundaries — keep them in step when tuning DERBY_LANE_FOCAL.
  const DERBY_LANE_COUNT = 6;
  const DERBY_LANE_FOCAL = 6.5; // focal length in lane-depths; lower = stronger foreshortening (back/front scale 0.565)
  const DERBY_LANE_DEPTHS = (() => {
    const raw = [];
    for (let i = 0; i < DERBY_LANE_COUNT; i++) {
      const z = DERBY_LANE_COUNT - 1 - i; // back lane farthest (z = count − 1), front lane nearest (z = 0)
      raw.push(DERBY_LANE_FOCAL / (DERBY_LANE_FOCAL + z));
    }
    const mean = raw.reduce((s, v) => s + v, 0) / raw.length;
    return raw.map(v => v / mean); // normalised so the mean lane depth is 1
  })();
  // Heights derived from the projection: 27.13, 29.72, 32.84, 36.71, 41.6, 48 (sum = 216).
  const DERBY_LANE_SIZES = DERBY_LANE_DEPTHS.map(d => +(d * DERBY_LANE_GAP).toFixed(2));
  function derbyLaneStart_(i) {
    let y = DERBY_LANE_TOP;
    for (let k = 0; k < i; k++) y += DERBY_LANE_SIZES[k];
    return y;
  }
  // Top of a runner's box, placed so its feet and shadow sit on the middle of its lane (the sprite's
  // ground line is about 2px above the bottom of the box, scaled with depth).
  function derbyLaneTop_(i) {
    const feet = derbyLaneStart_(i) + DERBY_LANE_SIZES[i] / 2;
    return Math.round(feet + 2 * derbyLaneDepth_(i) - DERBY_LANE_H);
  }
  function derbyLaneDepth_(i) {
    return +(DERBY_LANE_SIZES[i] / DERBY_LANE_GAP).toFixed(3);
  }
  const DERBY_TRACK_H = 300; // logical scene height (matches CSS .derby-track height)
  const DERBY_RACE_MAX_H = 460; // tallest the fullscreen race arena grows on large screens
  // Small horizontal stagger per lane (px) so the pack doesn't look like one vertical stack;
  // it fades to 0 as each runner reaches the line so everyone crosses at the post.
  const DERBY_LANE_SHIFT = [-10, 7, -4, 10, -7, 5];
  // Finishers coast near the post for a moment before sprinting off, so the winner and their
  // crown/glow are still on track when the result appears.
  const DERBY_EXIT_HOLD_MS = 600;
  const DERBY_EXIT_HOLD_FACTOR = 0.15;
  // Beat after the last finisher's nose crosses until its whole body has cleared the post (slow
  // coast hold + exit sprint): the result only cuts once every racer has completely crossed.
  const DERBY_FINISH_SETTLE_MS = 800;
  // Distance travelled (in "full-speed ms") dt ms after crossing the finish line.
  function derbyExitTravelMs_(dt) {
    const d = Math.max(0, Number(dt) || 0);
    return d <= DERBY_EXIT_HOLD_MS
      ? d * DERBY_EXIT_HOLD_FACTOR
      : DERBY_EXIT_HOLD_MS * DERBY_EXIT_HOLD_FACTOR + (d - DERBY_EXIT_HOLD_MS);
  }
  if (typeof module !== "undefined" && module.exports) {
    const api = { DERBY_CONFIG, DERBY_BIOME_ORDER, DERBY_BIOMES, DERBY_EVENTS, DERBY_ACCIDENT_TYPES, DERBY_SIGNATURE_TYPES, DERBY_CARD_FACES, DERBY_REVEAL_DECK, DERBY_KEY, DERBY_ROOM_KEY, DERBY_PLAYERS_KEY, DERBY_ROOM_STATS_KEY, DERBY_ROOM_MAX, DERBY_ROOM_START_COINS, DERBY_ROOM_CHIP_PRESETS, DERBY_ROOM_CHIPS_MIN, DERBY_ROOM_CHIPS_MAX, DERBY_AVATARS, DERBY_PLAYER_COLORS, DERBY_LANE_TOP, DERBY_LANE_GAP, DERBY_LANE_H, DERBY_RUNNER_FRONT, DERBY_RACE_METERS, DERBY_LANE_SIZES, DERBY_TRACK_H, DERBY_RACE_MAX_H, DERBY_LANE_SHIFT, DERBY_EXIT_HOLD_MS, DERBY_EXIT_HOLD_FACTOR, DERBY_FINISH_SETTLE_MS, derbyLaneStart_, derbyLaneTop_, derbyLaneDepth_, derbyExitTravelMs_ };
    Object.assign(globalThis, api);
    module.exports = api;
  }
