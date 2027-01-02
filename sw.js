// Budget Quest service worker: opens instantly and works offline.
// Bump VERSION whenever you change any file in SHELL so phones pick up the update.
const VERSION = "bq-v2.8.24";
// Large, rarely-changing runtime engines (on-device OCR ~26 MB + PDF.js ~4 MB) live in their own
// cache so an app version bump does NOT force a re-download on the next receipt scan. Bump this
// only if those files actually change.
const ASSET_CACHE = "bq-assets-v1";
const SHELL = [
  "./",
  "index.html",
  "privacy.html",
  "css/variables.css",
  "css/style.css",
  "css/neon.css",
  "js/core.js",
  "js/google/google-sheet.js",
  "js/google/google-auth.js",
  "js/season.js",
  "js/shell.js",
  "js/log/items.js",
  "js/log/log-form.js",
  "js/receipts/mcoicop-data.js",
  "js/receipts/mcoicop-map.js",
  "js/receipts/receipt-parse.js",
  "js/receipts/receipt.js",
  "js/receipts/pdf-receipt.js",
  "js/sync.js",
  "js/dashboard/dashboard.js",
  "js/dashboard/dashboard-motion.js",
  "js/hints.js",
  "js/game.js",
  "js/derby/constants.js",
  "js/derby/odds.js",
  "js/derby/commentary.js",
  "js/derby/art.js",
  "js/derby/gait.js",
  "js/derby/derby.js",
  "js/log/entries.js",
  "js/planner/groceries-my.js",
  "js/planner/planner.js",
  "js/tour.js",
  "js/tutorial.js",
  "js/app.js",
  "manifest.webmanifest",
  "assets/derby/verge-top.svg",
  "assets/derby/verge-bottom.svg",
  "assets/derby/track-dirt-paws.png",
  "assets/derby/commentators/brown-neutral.png",
  "assets/derby/commentators/brown-excited.png",
  "assets/derby/commentators/brown-anxious.png",
  "assets/derby/commentators/brown-surprised.png",
  "assets/derby/commentators/brown-happy.png",
  "assets/derby/commentators/polar-neutral.png",
  "assets/derby/commentators/polar-excited.png",
  "assets/derby/commentators/polar-anxious.png",
  "assets/derby/commentators/polar-surprised.png",
  "assets/derby/commentators/polar-happy.png",
  "assets/derby/commentators/panda-neutral.png",
  "assets/derby/commentators/panda-excited.png",
  "assets/derby/commentators/panda-anxious.png",
  "assets/derby/commentators/panda-surprised.png",
  "assets/derby/commentators/panda-happy.png",
  "assets/derby/mochi.jpg",
  "assets/derby/pepper.jpg",
  "assets/derby/biscuit.jpg",
  "assets/derby/noodle.jpg",
  "assets/derby/midnight.jpg",
  "assets/derby/boba.jpg",
  "assets/derby/sprites/mochi-run.png",
  "assets/derby/sprites/mochi-idle.png",
  "assets/derby/sprites/mochi-buck.png",
  "assets/derby/sprites/pepper-run.png",
  "assets/derby/sprites/pepper-idle.png",
  "assets/derby/sprites/noodle-run.png",
  "assets/derby/sprites/noodle-idle.png",
  "assets/derby/sprites/biscuit-run.png",
  "assets/derby/sprites/biscuit-idle.png",
  "assets/derby/sprites/midnight-run.png",
  "assets/derby/sprites/midnight-idle.png",
  "assets/derby/sprites/boba-run.png",
  "assets/derby/sprites/boba-idle.png",
  "assets/derby/sprites/mochi-front.png",
  "assets/derby/sprites/pepper-front.png",
  "assets/derby/sprites/biscuit-front.png",
  "assets/derby/sprites/noodle-front.png",
  "assets/derby/sprites/midnight-front.png",
  "assets/derby/sprites/boba-front.png",
  "assets/derby/track/meadow-far.webp",
  "assets/derby/track/meadow-near.webp",
  "assets/derby/track/meadow-dirt.webp",
  "assets/derby/track/japan-far.webp",
  "assets/derby/track/japan-near.webp",
  "assets/derby/track/japan-dirt.webp",
  "assets/derby/track/usa-far.webp",
  "assets/derby/track/usa-near.webp",
  "assets/derby/track/usa-dirt.webp",
  "assets/derby/track/india-far.webp",
  "assets/derby/track/india-near.webp",
  "assets/derby/track/india-dirt.webp",
  "assets/derby/track/australia-far.webp",
  "assets/derby/track/australia-near.webp",
  "assets/derby/track/australia-dirt.webp",
  "assets/derby/track/brazil-far.webp",
  "assets/derby/track/brazil-near.webp",
  "assets/derby/track/brazil-dirt.webp",
  "assets/derby/track/stadium-broadcast.webp",
  "assets/derby/track/broadcast-meadow.webp",
  "assets/derby/track/broadcast-japan.webp",
  "assets/derby/track/broadcast-usa.webp",
  "assets/derby/track/broadcast-india.webp",
  "assets/derby/track/broadcast-australia.webp",
  "assets/derby/track/broadcast-brazil.webp",
  "assets/derby/props/gate-sign.webp",
  "assets/derby/props/gate-stall.webp",
  "assets/derby/props/cone.webp",
  "assets/derby/props/puddle.webp",
  "assets/derby/props/dust-puff.webp",
  "assets/derby/props/speed-streaks.webp",
  "assets/derby/props/count-3.webp",
  "assets/derby/props/count-2.webp",
  "assets/derby/props/count-1.webp",
  "assets/derby/props/count-go.webp",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "icons/apple-touch-icon.png",
  "icons/badjet-logo.webp"
];

// An update installs but waits here instead of taking over silently: the page shows a
// "new version is ready" bar and posts SKIP_WAITING only when the user taps Refresh.
self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(VERSION)
      .then(cache => Promise.all(SHELL.map(u => cache.add(new Request(u, { cache: "reload" })))))
  );
});

self.addEventListener("message", event => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== ASSET_CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  // Never cache or intercept anything off-origin: the Apps Script API, Google sign-in
  // (accounts.google.com) and the Sheets/Drive APIs (googleapis.com) always go straight to the network.
  if (url.origin !== self.location.origin) return;
  if (/(^|\.)googleapis\.com$/.test(url.hostname) || url.hostname === "accounts.google.com") return;

  // Opening the app: serve the cached shell instantly, refresh it in the background.
  // The standalone privacy page is navigated directly; every other navigation maps to index.html.
  if (req.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(VERSION);
      const key = /\/privacy(?:\.html)?\/?$/.test(url.pathname) ? "privacy.html" : "index.html";
      const cached = await cache.match(key);
      const update = fetch(req)
        .then(res => { if (res.ok) cache.put(key, res.clone()); return res; })
        .catch(() => null);
      event.waitUntil(update);
      return cached || (await update) || new Response("Offline", { status: 503 });
    })());
    return;
  }

  // Everything else: cached copy first, refresh in the background.
  event.respondWith((async () => {
    // Route the large engine assets to the persistent cache; everything else stays version-keyed.
    const isAsset = /\/ocr\/ppocr\/|\/pdf\//.test(url.pathname);
    const cache = await caches.open(isAsset ? ASSET_CACHE : VERSION);
    const hit = await cache.match(req);
    const update = fetch(req)
      .then(res => { if (res.ok) cache.put(req, res.clone()); return res; })
      .catch(() => null);
    event.waitUntil(update);
    return hit || (await update) || new Response("", { status: 504 });
  })());
});
