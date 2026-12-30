// Copy this file to config.js and paste your own Google OAuth Client ID below.
// config.js is listed in .gitignore, so your real client id is not committed to Git.
// It still ships with the folder when you upload budget-quest-app to your static host.
// No client secret goes here — a browser app using Google Identity Services only needs the client id.
window.BQ_CONFIG = {
  googleClientId: "YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com",
  // Planner → Add item → “Look up online”: free, keyless product lookup (Open Food Facts).
  // Set enabled: false to hide the online button; url/timeoutMs override the built-in defaults.
  // Never put a private API key in this file — it ships to every client.
  productLookup: {
    enabled: true,
    // Malaysian storefront prices (Shopify search-suggest JSON, prices in RM). Android calls it
    // natively (CapacitorHttp); on the web/PWA it falls back to the name-only catalogue below.
    priceUrl: "https://www.jayagrocer.com/search/suggest.json",
    store: "Jaya Grocer",
    // Name-only fallback when no store results (free, keyless, CORS-enabled).
    url: "https://search.openfoodfacts.org/search",
    timeoutMs: 8000
  }
};
