"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// mcoicop-map.js — hand-curated mappings between Budget Quest categories/items, receipt keywords and MCOICOP codes.
// MCOICOP covers household consumption only; Loans, Credit Cards, Transfers, Income and tax payments
// intentionally have no mapping here.
  const MCOICOP_API = (typeof MCOICOP !== "undefined") ? MCOICOP : (typeof require === "function" ? require("./mcoicop-data.js") : null);

  // Friendly category name -> MCOICOP code(s). Codes may be broad (division/group) or leaf level;
  // matching treats a code as compatible when either code is an ancestor of the other.
  const MCOICOP_CATEGORY_RULES = [
    { re: /\b(?:food|dining|makan|meals?|eatery)\b/i, codes: ["01", "111"] },
    { re: /\b(?:transport|transportation|vehicle|vehicles|car|commute)\b/i, codes: ["07"] },
    { re: /\b(?:travels?|trips?|holiday|vacation|flights?|air)\b/i, codes: ["073", "112", "098"] },
    { re: /\b(?:health|fitness|medical|dental|wellness)\b/i, codes: ["06"] },
    { re: /\b(?:housing|home|house|rent|mortgage)\b/i, codes: ["04"] },
    { re: /\b(?:utilities|utility|bills?|internet|electric|water)\b/i, codes: ["044", "045", "083"] },
    { re: /\b(?:subscriptions?|streaming|memberships?|digital)\b/i, codes: ["0839", "096", "094"] },
    { re: /\b(?:lifestyle|entertainment|leisure|recreation|fun|hobbies?)\b/i, codes: ["09"] },
    { re: /\b(?:shopping|clothes|clothing|fashion|apparel|footwear|shoes)\b/i, codes: ["03", "05", "13"] },
    { re: /\bpersonal\s*care\b|\b(?:grooming|beauty)\b/i, codes: ["131"] },
    { re: /\b(?:education|school|study|tuition|course|college|university)\b/i, codes: ["10"] },
    { re: /\b(?:insurance|takaful|protection)\b/i, codes: ["121"] },
    { re: /\b(?:gifts?|donations?|charity)\b/i, codes: ["13"] },
    { re: /\b(?:pets?|veterinary)\b/i, codes: ["093", "0945"] }
  ];

  // Friendly item name -> MCOICOP code(s). Regexes cover both starter names and common custom names.
  const MCOICOP_ITEM_RULES = [
    { re: /\b(?:dining\s*out|takeaways?|restaurants?|eateries?|meals?\s*out)\b/i, codes: ["111"] },
    { re: /\b(?:groceries|grocery|provisions?|supermarket|market)\b/i, codes: ["011"] },
    { re: /\b(?:ev\s*charg\w*|charge\s*station|charging\s*fee|ev\s*connection|charg(?:e)?v)\b/i, codes: ["0722"] },
    { re: /\b(?:fuel|petrol|tolls?|parking)\b/i, codes: ["072"] },
    { re: /\b(?:servicing|repairs?|maintenance)\b/i, codes: ["0723"] },
    { re: /\b(?:medical|dental|clinic|hospital|medicines?|health)\b/i, codes: ["06"] },
    { re: /\b(?:rent|mortgage)\b/i, codes: ["041"] },
    { re: /\b(?:electricity|electric)\b/i, codes: ["0451"] },
    { re: /\bwater\b/i, codes: ["0441"] },
    { re: /\b(?:internet|broadband|wifi|fibre|fiber)\b/i, codes: ["0833"] },
    { re: /\b(?:mobile|phone|postpaid|prepaid|telco)\b/i, codes: ["0832"] },
    { re: /\b(?:streaming|memberships?|subscriptions?)\b/i, codes: ["0839"] },
    { re: /\b(?:flights?|airfares?|airlines?|air\s*travel)\b/i, codes: ["0733"] },
    { re: /\b(?:hotels?|accommodation|stays?|homestays?)\b/i, codes: ["112"] },
    { re: /\b(?:trains?|bus|coach|ferry|transport)\b/i, codes: ["073"] },
    { re: /\b(?:cinema|movies?|concerts?|theatres?|theaters?|tickets?)\b/i, codes: ["096"] },
    { re: /\b(?:sports?|gym|fitness|clubs?)\b/i, codes: ["0946"] },
    { re: /\b(?:games?|toys?|hobbies?)\b/i, codes: ["092"] },
    { re: /\b(?:books?|stationery|textbooks?)\b/i, codes: ["097"] },
    { re: /\b(?:clothes|clothing|apparel|shoes?|footwear|fashion)\b/i, codes: ["03"] },
    { re: /\b(?:personal\s*care|haircut|hair|skincare|grooming|toiletries)\b/i, codes: ["131"] },
    { re: /\b(?:insurance|premiums?|takaful)\b/i, codes: ["121"] },
    { re: /\b(?:tuition|school|college|university|education|course)\b/i, codes: ["10"] },
    { re: /\b(?:pets?|pet\s*food|veterinary)\b/i, codes: ["093", "0945"] }
  ];

  // Receipt text keywords -> MCOICOP codes. Checked only after the user's configured item/category
  // names, so custom names still win. `category`/`item` are preferred-name hints for picking the
  // best matching friendly category/item when a user has overlapping categories (Transport vs Travels).
  const MCOICOP_MERCHANT_RULES = [
    { re: /\b(?:air\s*asia|airasia|malaysia\s*airlines?|firefly|batik\s*air|maswings|myairlines|scoot|jetstar|emirates|qatar\s*airways|singapore\s*airlines?|cathay\s*pacific)\b/i, codes: ["0733"], category: /\b(?:travels?|trips?|holiday|vacation|air)\b/i, item: /\b(?:flights?|airfares?|airlines?|air\s*travel|travels?)\b/i },
    { re: /\b(?:hotel|homestay|airbnb|agoda|booking\.com|trip\.com|traveloka|shangri[- ]?la|marriott|hilton|tune\s*hotel|eastern\s*hotel)\b/i, codes: ["112"], category: /\b(?:travels?|trips?|holiday|vacation)\b/i, item: /\b(?:hotels?|stays?|accommodation|homestays?)\b/i },
    { re: /\b(?:gsc|golden\s*screen|tgv|mbo\s*cinemas?|cinema|wayang)\b/i, codes: ["09610"], category: /\b(?:lifestyle|entertainment|leisure|recreation)\b/i, item: /\b(?:cinema|movie|ticket|entertainment|leisure)\b/i },
    { re: /\b(?:petronas|petron|shell|caltex|bhp|esso|mobil|buddy|petrol|fuel)\b/i, codes: ["07222"], category: /\b(?:transport|vehicle|car)\b/i, item: /\b(?:fuel|petrol|tolls?|parking)\b/i },
    { re: /\b(?:ev\s*charg\w*|charge\s*station|charging\s*fee|ev\s*connection|charg(?:e)?v)\b/i, codes: ["0722"], category: /\b(?:transport|vehicle|car|travels?)\b/i, item: /\b(?:ev|charg\w*)\b/i },
    { re: /\b(?:parking|toll\b|plus\s*maju|smart\s*tag)\b/i, codes: ["07241", "07242"], category: /\b(?:transport|vehicle|car)\b/i, item: /\b(?:fuel|petrol|tolls?|parking)\b/i },
    { re: /\b(?:unifi|streamyx|time\s*fibre|broadband|internet)\b/i, codes: ["08330"], category: /\b(?:utilities|utility|bills?)\b/i, item: /\b(?:internet|broadband|wifi|fibre|fiber)\b/i },
    { re: /\b(?:maxis|celcom|celcomdigi|\bdigi\b|u\s*mobile|redone|yes\s*5g)\b/i, codes: ["08320", "08340"], category: /\b(?:utilities|utility|bills?|subscriptions?)\b/i, item: /\b(?:mobile|phone|postpaid|prepaid|telco|internet|plan)\b/i },
    { re: /\b(?:netflix|spotify|disney\+?|astro|youtube\s*premium|prime\s*video|apple\s*tv|hbo\s*go|viu|iqiyi|wetv)\b/i, codes: ["08392"], category: /\b(?:subscriptions?|digital|streaming)\b/i, item: /\b(?:streaming|memberships?|subscriptions?)\b/i },
    { re: /\b(?:tesco|lotus'?s?|aeon|giant|mydin|99\s*speed\s*mart|jaya\s*grocer|cold\s*storage|village\s*grocer|pasaraya|supermarket)\b/i, codes: ["011"], category: /\b(?:food|dining|grocer)\b/i, item: /\b(?:groceries|grocery|provisions?)\b/i },
    { re: /\b(?:pharmacy|klinik|clinic|hospital|dental|medical)\b/i, codes: ["06"], category: /\b(?:health|fitness|medical)\b/i, item: /\b(?:medical|dental|clinic|health)\b/i },
    { re: /\b(?:tenaga\s*nasional|\btnb\b|electricity|electric\s*bill)\b/i, codes: ["04510"], category: /\b(?:utilities|utility|bills?)\b/i, item: /\b(?:electricity|electric)\b/i },
    { re: /\b(?:syabas|air\s*selangor|indah\s*water|water\s*bill)\b/i, codes: ["04411"], category: /\b(?:utilities|utility|bills?)\b/i, item: /\bwater\b/i },
    { re: /\b(?:insurance|takaful|prudential|\baia\b|allianz|great\s*eastern|etiqa)\b/i, codes: ["121"], category: /\b(?:insurance|takaful)\b/i, item: /\b(?:insurance|premiums?)\b/i },
    { re: /\b(?:tuition|sekolah|school|college|university|universiti|kursus)\b/i, codes: ["10"], category: /\b(?:education|school|study)\b/i, item: /\b(?:tuition|school|education|course)\b/i },
    { re: /\b(?:restoran|restaurant|cafe|kopitiam|mamak|bakery|kfc|mcdonald'?s?|mcd\b|domino'?s?|pizza\s*hut|starbucks|subway|burger\s*king|marrybrown|old\s*town|tealive|zus\s*coffee)\b/i, codes: ["111"], category: /\b(?:food|dining)\b/i, item: /\b(?:dining\s*out|takeaways?|restaurants?|meals?)\b/i }
  ];

  function mcoicopCompatible_(code, mapped) {
    return !!(MCOICOP_API && (MCOICOP_API.isA(code, mapped) || MCOICOP_API.isA(mapped, code)));
  }
  function mcoicopCodesForRules_(name, rules) {
    const n = String(name || "");
    const out = [];
    rules.forEach(rule => {
      if (!rule.re.test(n)) return;
      rule.codes.forEach(code => {
        if (MCOICOP_API && MCOICOP_API.info(code) && out.indexOf(code) === -1) out.push(code);
      });
    });
    return out;
  }
  function mcoicopCodesForCategory_(name) { return mcoicopCodesForRules_(name, MCOICOP_CATEGORY_RULES); }
  function mcoicopCodesForItem_(name) { return mcoicopCodesForRules_(name, MCOICOP_ITEM_RULES); }

  function mcoicopIsIncomeOrTransfer_(c, options) {
    const name = String(c && c.name || "").trim();
    if (/^transfers?$/i.test(name)) return true;
    const incomes = (options && options.incomes) || [];
    return !!(c && c.items && c.items.length && c.items.every(i => incomes.indexOf(i) !== -1));
  }
  function mcoicopFindCategory_(code, options, hint) {
    const cats = ((options && options.categories) || []).filter(c => !mcoicopIsIncomeOrTransfer_(c, options));
    const matches = cats.filter(c => mcoicopCodesForCategory_(c.name).some(mapped => mcoicopCompatible_(code, mapped)));
    if (hint) { const hinted = matches.find(c => hint.test(String(c.name || ""))); if (hinted) return hinted; }
    return matches[0] || null;
  }
  function mcoicopFindItem_(cat, code, hint) {
    const items = (cat && cat.items) || [];
    const matches = items.filter(item => mcoicopCodesForItem_(item).some(mapped => mcoicopCompatible_(code, mapped)));
    if (hint) { const hinted = matches.find(item => hint.test(String(item || ""))); if (hinted) return hinted; }
    return matches[0] || "";
  }

  // Receipt text -> MCOICOP code(s) -> the user's matching friendly category/item.
  // Returns null when nothing matches so receipt-parse can fall through to its food fallback.
  function matchReceiptByMcoicop_(text, options) {
    if (!MCOICOP_API || !text) return null;
    const src = String(text || "");
    for (const rule of MCOICOP_MERCHANT_RULES) {
      if (!rule.re.test(src)) continue;
      for (const code of rule.codes) {
        if (!MCOICOP_API.info(code)) continue;
        const cat = mcoicopFindCategory_(code, options, rule.category);
        if (!cat) continue;
        const item = mcoicopFindItem_(cat, code, rule.item);
        return { category: cat.name, item: item || "", coicop: code };
      }
    }
    return null;
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      MCOICOP_CATEGORY_RULES, MCOICOP_ITEM_RULES, MCOICOP_MERCHANT_RULES,
      mcoicopCodesForCategory_, mcoicopCodesForItem_, matchReceiptByMcoicop_
    };
  }
