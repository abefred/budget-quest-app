"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// derby/commentary.js — Paw Derby live-commentary content + stateless expression/voice helpers.
// The authored line pools (three commentator personas + species banter) and the pure line/expression
// pickers. Loaded after config.js/odds.js and before derby.js in the browser; under Node it also
// publishes its names onto globalThis + module.exports for the tests. The stateful scheduler and
// DOM writes (derbyNewCommState_, derbyCommentarySay_, derbyCommentaryNext_) stay in derby.js.
  const DERBY_COMMENTARY_AMBIENT = [
    h => h.name + " is flying down the lane!",
    h => "Look at " + h.name + " go — those paws are a blur!",
    h => h.name + " is making a move on the outside!",
    h => h.name + " looks like a real contender today!",
    h => "Don't count out " + h.name + " just yet!",
    h => h.name + " is giving it everything!",
    h => h.name + " the " + h.speciesName + " is putting on a show!",
    h => "Somebody stop " + h.name + " — actually, don't!",
    h => h.name + " is absolutely refusing to slow down!",
    h => "All eyes on " + h.name + " right now!",
    // Budget-flavoured colour for the everyday moments.
    h => h.name + " is running like the budget is due!",
    h => "Somebody check the receipt — " + h.name + " is flying!",
    h => "That's a whole week of kopi money on the line!",
    h => h.name + " is spending every bit of energy out there!",
    h => "Worth every sen — look at " + h.name + " go!",
    h => "No hidden fees on that stride from " + h.name + "!"
  ];
  const DERBY_COMMENTARY_SPECIES = {
    horse: [
      h => h.name + " is galloping like a legend!",
      h => h.name + " means business today!",
      h => h.name + " is eating up the track!",
      h => h.name + " is galloping straight past the budget!"
    ],
    dog: [
      h => h.name + " is in full zoomies mode!",
      h => h.name + " is chasing something imaginary — and it's working!",
      h => "Who let " + h.name + " off the leash?!",
      h => h.name + " is running like somebody dropped a receipt!"
    ],
    cat: [
      h => h.name + " is running like dinner depends on it!",
      h => h.name + " refuses to be shown up!",
      h => h.name + " is plotting something fast!",
      h => "Who needs nine lives when " + h.name + " has nine receipts?"
    ],
    rabbit: [
      h => h.name + " is hopping like rent is due!",
      h => h.name + " has got some serious bounce today!",
      h => h.name + " is a blur of ears and determination!",
      h => h.name + " is bouncing back like a refund!"
    ],
    snake: [
      h => h.name + " has NO legs and still keeps up — incredible!",
      h => h.name + " is slithering like the wind!",
      h => h.name + " is doing it purely on core strength!",
      h => h.name + " is sliding through this budget like it's nothing!"
    ],
    tortoise: [
      h => h.name + " has a need for speed… eventually!",
      h => h.name + " is pacing themselves. Very poised.",
      h => h.name + " is playing the long game — literally!",
      h => h.name + " is the fixed deposit of this race — slow, steady, saving!"
    ]
  };
  const DERBY_COMMENTATOR_EXPRESSIONS = ["neutral", "excited", "anxious", "surprised", "happy"];
  const DERBY_COMMENTATORS = [
    {
      id: "brown", name: "Brown Bear", role: "Energetic · charismatic · grizzly tank",
      gate: [
        "They're all lined up at the gate… I can smell an upset!",
        "They're all lined up at the gate… and look at all that Paw Coin on the line!",
        "Receipts ready, budgets set — they're at the gate!"
      ],
      start: [
        "AND THEY'RE OFF! Hang onto your picnic baskets!",
        "OH BABY, THEY'RE OFF! What a start!",
        "They're away! Somebody call the fun police!",
        "AND THEY'RE OFF! Time to balance the books!",
        "They're away! Let's spend some energy, folks!"
      ],
      ambient: [
        h => h.name + " is an absolute BEAST out there!",
        h => "LOOK AT " + h.name + " GO!",
        h => h.name + " is bulldozing down the lane!",
        h => "Somebody wake up the competition — " + h.name + " is here!",
        h => h.name + " has got the afterburners on!",
        h => "Grizzly tank mode: " + h.name + " is unstoppable!",
        h => h.name + " is an absolute BEAST out there — worth every sen!",
        h => "RECEIPT CHECK! " + h.name + " is flying!",
        h => h.name + " is buying up track like it's a bulk sale!",
        h => "Somebody budget for " + h.name + " — this is getting expensive!"
      ],
      jab: [
        "Polar Bear calls it 'cool and composed'. I call it a frozen budget!",
        "Panda Bear, that notepad isn't going to balance itself!",
        "Polar Bear's whole savings plan is skipping the sunscreen!",
        "Panda Bear's budget is just sticky notes and hope!",
        "Polar Bear, I've seen receipts with more warmth than you!"
      ],
      lead: [
        (lh, ph) => ph ? lh.name + " BARGES past " + ph.name + " into the lead!" : lh.name + " TAKES THE LEAD!",
        (lh, ph) => ph ? lh.name + " BARGES past " + ph.name + " — and doesn't even check the price tag!" : lh.name + " TAKES THE LEAD! No receipt needed!",
        (lh, ph) => ph ? lh.name + " storms past " + ph.name + " into first place!" : lh.name + " takes first place — receipts pending!"
      ],
      pickLead: [
        (lh, ph) => "That's YOUR pick " + lh.name + " in front" + (ph ? " ahead of " + ph.name : "") + " — this budget's looking healthy!",
        (lh, ph) => lh.name + " is leading" + (ph ? " ahead of " + ph.name : "") + " — your slip is looking like money well spent!"
      ],
      overtake: [
        (a, b) => a.name + " just POWERS past " + b.name + " — what a move!",
        (a, b) => a.name + " just zipped past " + b.name + " — and didn't even ask for a receipt!",
        (a, b) => a.name + " BARGES past " + b.name + "! Somebody check the exchange rate!"
      ],
      sprint: [
        (lh, sh) => lh ? lh.name + " is digging deep, but " + (sh ? sh.name + " is charging hard!" : "nobody's backing down!") : "It's wide open!",
        (lh, sh) => lh ? "Time to balance the books! " + lh.name + " leads, but " + (sh ? sh.name + " is charging hard!" : "nobody's backing down!") : "It's wide open!",
        (lh, sh) => lh ? lh.name + " is counting every step, and " + (sh ? sh.name + " is closing the gap!" : "the finish is in sight!") : "It's wide open!"
      ],
      win: [
        w => "🏁 " + w.name + " TAKES THE CHECKERED FLAG! WHAT A RACE!",
        w => "🏁 " + w.name + " takes the checkered flag — and the receipt! WHAT A RACE!",
        w => "🏁 " + w.name + " takes the checkered flag! Spend those Paw Coins wisely!"
      ],
      pickWin: [
        w => "🏁 " + w.name + " takes the checkered flag AND that's your pick! Budget: balanced!",
        w => "🏁 " + w.name + " takes the checkered flag! Your slip is looking like a bargain!"
      ],
      roulette: [
        "🎰 HOLD ONTO YOUR HATS, FOLKS!",
        "🎰 Spin it! Let's see what the track puts on our tab!",
        "🎰 Oh boy, here comes the fine print!"
      ],
      photo: [
        "📸 SOMEBODY CHECK THE PIXELS! I CAN'T WATCH!",
        "📸 Too close to call — somebody check the receipt!",
        "📸 They're neck and neck! Get the magnifying glass!"
      ]
    },
    {
      id: "polar", name: "Polar Bear", role: "Cool · focused · stylish",
      gate: [
        "They're at the gate. Stay calm, stay focused.",
        "They're at the gate. Budgets checked, minds clear.",
        "At the gate. Let's keep the spending sensible — for once."
      ],
      start: [
        "And they're off. Clean start.",
        "They're away — smooth and composed.",
        "And they're off. Let's see who keeps their cool.",
        "They're away. Smooth accounting.",
        "And they're off. Let's hope everyone spent their energy wisely."
      ],
      ambient: [
        h => h.name + " is holding form beautifully.",
        h => "Cool and collected from " + h.name + ".",
        h => "Textbook stride from " + h.name + ".",
        h => "Eyes on " + h.name + " — effortless.",
        h => h.name + " makes that look easy.",
        h => "Smooth sailing for " + h.name + ".",
        h => "Cost-effective stride from " + h.name + ".",
        h => h.name + " is running well within budget.",
        h => "Low overhead, high output — " + h.name + " is a sound investment.",
        h => h.name + " is making every step count."
      ],
      jab: [
        "Brown Bear, 'bulk buying' is not a financial strategy.",
        "Panda Bear's budget is 40% snacks and 60% worry.",
        "Brown Bear, a receipt is not a souvenir.",
        "Panda Bear, please stop budgeting in sticky notes.",
        "Brown Bear, enthusiasm is not a line item."
      ],
      lead: [
        (lh, ph) => ph ? lh.name + " glides past " + ph.name + " into first." : lh.name + " takes first, calmly.",
        (lh, ph) => ph ? lh.name + " glides past " + ph.name + " into first — a sound investment." : lh.name + " takes first, calmly.",
        (lh, ph) => ph ? "Portfolio update: " + lh.name + " moves past " + ph.name + " into first." : "Portfolio update: " + lh.name + " takes first."
      ],
      pickLead: [
        (lh, ph) => "Your pick " + lh.name + " is in front" + (ph ? ", ahead of " + ph.name : "") + ". A prudent choice.",
        (lh, ph) => lh.name + " leads" + (ph ? " ahead of " + ph.name : "") + " — your slip is currently in the black."
      ],
      overtake: [
        (a, b) => a.name + " slips smoothly past " + b.name + ".",
        (a, b) => a.name + " slips past " + b.name + " — clean, calculated, cost-effective.",
        (a, b) => a.name + " calmly moves past " + b.name + ". No wasted expense."
      ],
      sprint: [
        (lh, sh) => lh ? lh.name + " holds the edge — but " + (sh ? sh.name + " is charging hard on the outside!" : "for now.") : "It's anyone's race.",
        (lh, sh) => lh ? "Time to balance the books: " + lh.name + " leads, but " + (sh ? sh.name + " is charging hard!" : "holds the edge.") : "It's anyone's race.",
        (lh, sh) => lh ? "Final accounts! " + lh.name + " is ahead, but " + (sh ? sh.name + " is closing the gap!" : "the finish is close.") : "It's anyone's race."
      ],
      win: [
        w => "🏁 " + w.name + " takes the checkered flag — cool as ice.",
        w => "🏁 " + w.name + " takes the checkered flag — a sound return on investment.",
        w => "🏁 " + w.name + " takes the checkered flag — and keeps the receipt."
      ],
      pickWin: [
        w => "🏁 " + w.name + " takes the checkered flag. Your pick, and a balanced ledger.",
        w => "🏁 " + w.name + " takes the checkered flag — your slip was a sound investment."
      ],
      roulette: [
        "🎰 Let's see what the track has in store.",
        "🎰 The fine print is about to reveal itself.",
        "🎰 Let's see what the track has budgeted for us."
      ],
      photo: [
        "📸 Breathe, everyone. Breathe.",
        "📸 Too close to call. Somebody check the receipt.",
        "📸 Breathe. The finance team is checking the numbers."
      ]
    },
    {
      id: "panda", name: "Panda Bear", role: "Expressive · quirky · tweed & crimson",
      gate: [
        "Ooh, they're lining up! My paws are sweating!",
        "Ooh, they're lining up! Somebody hold my budget!",
        "They're at the gate! I've got my notepad and my receipts!"
      ],
      start: [
        "And they're off! Oh dear, here we go…",
        "They're away! Somebody hold my notepad!",
        "And they're off! Eek!",
        "They're away! Oh dear, my budget!",
        "And they're off! Somebody hold my receipts!"
      ],
      ambient: [
        h => "Eep! " + h.name + " is zooming!",
        h => "Oh my, " + h.name + " is really going for it!",
        h => "Somebody get " + h.name + " a snack — they've earned it!",
        h => h.name + " looks like they've had three espressos!",
        h => "Ooh, " + h.name + " is wiggling through!",
        h => "Hold my notepad — " + h.name + " is flying!",
        h => "Eep! " + h.name + " is spending energy like it's on sale!",
        h => "Somebody get " + h.name + " a receipt — and a snack!",
        h => h.name + " is zooming! That's going to cost so many Paw Coins!",
        h => "Oh my, " + h.name + " is really getting their money's worth!"
      ],
      jab: [
        "Polar Bear, at least my notepad has feelings!",
        "Brown Bear, your budget is 'buy first, panic later'!",
        "Polar Bear, stop auditing my snacks!",
        "Brown Bear, a bulk discount is not a personality!",
        "Polar Bear, your budget is literally just ice and silence!"
      ],
      lead: [
        (lh, ph) => ph ? "Whoa! " + lh.name + " just nipped past " + ph.name + "!" : "Oh! " + lh.name + " sneaks into the lead!",
        (lh, ph) => ph ? "Whoa! " + lh.name + " just zipped past " + ph.name + " — and didn't even check the price!" : "Oh! " + lh.name + " sneaks into the lead!",
        (lh, ph) => ph ? "Eep! " + lh.name + " just slipped past " + ph.name + "!" : "Eep! " + lh.name + " sneaks into the lead!"
      ],
      pickLead: [
        (lh, ph) => "Ooh! Your pick " + lh.name + " is leading" + (ph ? " ahead of " + ph.name : "") + "! Don't spend it all at once!",
        (lh, ph) => "Eep! Your pick " + lh.name + " is in front" + (ph ? ", past " + ph.name : "") + " — your budget is holding!"
      ],
      overtake: [
        (a, b) => "Ooh! " + a.name + " just squeezed past " + b.name + "!",
        (a, b) => "Eep! " + a.name + " just squeezed past " + b.name + " — what a bargain!",
        (a, b) => "Oh my! " + a.name + " is past " + b.name + " — somebody write that down!"
      ],
      sprint: [
        (lh, sh) => "Squeaky shoes time! " + (lh ? lh.name + (sh ? " is hanging on with " + sh.name + " right behind!" : " is hanging on!") : "Anyone could take it!"),
        (lh, sh) => lh ? "Oh my! " + lh.name + " is counting every Paw Coin, and " + (sh ? sh.name + " is right behind!" : "the finish is so close!") : "Anyone could take it!",
        (lh, sh) => lh ? "Receipts out! " + lh.name + " leads, but " + (sh ? sh.name + " is charging hard!" : "it's nearly over!") : "Anyone could take it!"
      ],
      win: [
        w => "🏁 " + w.name + " takes the checkered flag! Somebody hug a panda!",
        w => "🏁 " + w.name + " takes the checkered flag! Somebody frame that receipt!",
        w => "🏁 " + w.name + " takes the checkered flag! Oh, my budget!"
      ],
      pickWin: [
        w => "🏁 " + w.name + " takes the checkered flag AND it's your pick! Somebody hug a panda!",
        w => "🏁 " + w.name + " takes the checkered flag! Your slip is a bargain!"
      ],
      roulette: [
        "🎰 Ooh, the wheel is spinning! Please be nice!",
        "🎰 Ooh, the suspense! My budget can't take it!",
        "🎰 Spin, spin, spin — please land on something cheap!"
      ],
      photo: [
        "📸 Eek! Somebody check the pixels!",
        "📸 Eek! Too close to call — check the receipt!",
        "📸 Hold my notepad! Somebody check the pixels!"
      ]
    }
  ];
  // House commentator per track. "classic" is the original neutral track with no biome modifiers
  // (internally the meadow biome), hosted by Brown Bear — the original/default announcer. Polar
  // Bear takes the frozen snow track, Panda Bear the lush, watery wetland, and Brown Bear also
  // covers the hot desert and rocky mountain tracks.
  const DERBY_COMMENTATOR_BY_BIOME = {
    classic: "brown",
    meadow: "brown",
    desert: "brown",
    rocky: "brown",
    snow: "polar",
    wetland: "panda"
  };
  function derbyCommentatorForBiome_(biomeId, fallbackIdx) {
    // Missing / "none" / "normal" biome means the classic no-modifier track.
    const key = biomeId == null || biomeId === "" || biomeId === "none" || biomeId === "normal" ? "classic" : String(biomeId);
    const want = DERBY_COMMENTATOR_BY_BIOME[key];
    const found = want ? DERBY_COMMENTATORS.find(c => c.id === want) : null;
    if (found) return found;
    const i = typeof fallbackIdx === "number" && fallbackIdx >= 0 ? fallbackIdx : 0;
    return DERBY_COMMENTATORS[i % DERBY_COMMENTATORS.length];
  }
  // Commentary importance levels: casual observations stay compact, race events get an amber
  // highlight, major moments (new leader, final stretch, accidents, photo finish, winner) take
  // over with a larger, dramatic broadcast treatment.
  const DERBY_COMM_TIERS = { ambient: 0, event: 1, major: 2 };
  const DERBY_COMM_TIER_GAP = { ambient: 2300, event: 1300, major: 1200 };
  const DERBY_COMM_EXPR_HOLD_MS = 2100; // high-energy expressions linger this long before ambient lines relax them
  function derbyExprForTier_(tier, mood) {
    if (tier === "major") {
      if (mood === "lead") return "excited";
      if (mood === "hot") return "surprised";
    }
    if (tier === "event") return "surprised";
    return "neutral";
  }
  // High-energy expressions are held briefly so an ambient line arriving right after a big moment
  // doesn't snap the commentator back to neutral.
  function derbyCommExprNext_(now, current, holdUntil, wanted) {
    const want = DERBY_COMMENTATOR_EXPRESSIONS.indexOf(wanted) >= 0 ? wanted : "neutral";
    if (want === "neutral" && current && current !== "neutral" && now < (holdUntil || 0)) {
      return { expr: current, holdUntil: holdUntil || 0 };
    }
    if (want !== "neutral") return { expr: want, holdUntil: Math.max(holdUntil || 0, now + DERBY_COMM_EXPR_HOLD_MS) };
    return { expr: want, holdUntil: 0 };
  }
  // Picks a line from a pool, preferring one that hasn't been heard recently (across races too),
  // then one that isn't the line currently on screen, and finally falling back to any line.
  function derbyPickCommentary_(list, st, h, rng) {
    if (!list || !list.length) return "";
    const rand = typeof rng === "function" ? rng : Math.random;
    const texts = [];
    list.forEach(item => {
      const txt = typeof item === "function" ? item(h) : item;
      if (txt) texts.push(String(txt));
    });
    if (!texts.length) return "";
    const recent = st && Array.isArray(st.recent) ? st.recent : [];
    const lastLine = st && st.line ? st.line : "";
    const fresh = texts.filter(t => t !== lastLine && recent.indexOf(t) < 0);
    const notLast = texts.filter(t => t !== lastLine);
    const pool = fresh.length ? fresh : (notLast.length ? notLast : texts);
    return pool[Math.floor(rand() * pool.length)] || pool[0];
  }
  // Resolves a commentator voice field that may be a single line/function or a pool of variants.
  function derbyPickVoice_(voice, key, args, st, rng) {
    const raw = voice ? voice[key] : null;
    if (raw == null) return "";
    const list = Array.isArray(raw) ? raw : [raw];
    const texts = [];
    list.forEach(item => {
      const txt = typeof item === "function" ? item.apply(null, args || []) : item;
      if (txt) texts.push(String(txt));
    });
    if (!texts.length) return "";
    return derbyPickCommentary_(texts, st, null, rng);
  }
  function derbyFirstMentionedId_(cast, text) {
    const str = String(text || "");
    let best = "", at = Infinity;
    (cast || []).forEach(h => {
      if (!h || !h.name) return;
      const i = str.indexOf(h.name);
      if (i >= 0 && i < at) { at = i; best = h.id; }
    });
    return best;
  }
  if (typeof module !== "undefined" && module.exports) {
    const api = { DERBY_COMMENTARY_AMBIENT, DERBY_COMMENTARY_SPECIES, DERBY_COMMENTATOR_EXPRESSIONS, DERBY_COMMENTATORS, DERBY_COMMENTATOR_BY_BIOME, derbyCommentatorForBiome_, DERBY_COMM_TIERS, DERBY_COMM_TIER_GAP, DERBY_COMM_EXPR_HOLD_MS, derbyExprForTier_, derbyCommExprNext_, derbyPickCommentary_, derbyPickVoice_, derbyFirstMentionedId_ };
    Object.assign(globalThis, api);
    module.exports = api;
  }
