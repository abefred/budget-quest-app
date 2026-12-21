// Tools: build js/receipts/mcoicop-data.js from the DOSM MCOICOP dictionary (CC BY 4.0).
// Usage:
//   node tools/build-mcoicop.mjs                 # downloads the DOSM CSV
//   node tools/build-mcoicop.mjs path/to.csv     # uses a local CSV copy
// DO NOT edit js/receipts/mcoicop-data.js by hand; re-run this script instead.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const SOURCE = "https://storage.dosm.gov.my/dictionaries/mcoicop.csv";
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(ROOT, "js", "receipts", "mcoicop-data.js");
const csvPath = process.argv[2];

// Minimal CSV parser: handles quoted fields, commas inside quotes, "" escapes and CRLF/LF.
function parseCsv(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  const s = String(text || "").replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; }
        else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some(x => x !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some(x => x !== "")) rows.push(row);
  return rows;
}

const csvText = csvPath
  ? fs.readFileSync(csvPath, "utf8")
  : await (async () => {
      const res = await fetch(SOURCE);
      if (!res.ok) throw new Error("Could not download MCOICOP CSV: HTTP " + res.status);
      return res.text();
    })();

const table = parseCsv(csvText);
const header = table.shift().map(h => h.trim());
const col = {};
header.forEach((h, i) => { col[h] = i; });
for (const need of ["digits", "division", "group", "class", "subclass", "desc_en"]) {
  if (col[need] == null) throw new Error("CSV is missing column: " + need);
}

const clean = v => String(v == null ? "" : v).replace(/\s+/g, " ").trim();
const rows = [];
const seen = new Set();
for (const tr of table) {
  const digits = Number(clean(tr[col.digits]));
  if (![1, 2, 3, 4, 5].includes(digits)) throw new Error("Unexpected digits value: " + tr[col.digits]);
  const division = clean(tr[col.division]);
  const group = clean(tr[col.group]);
  const cls = clean(tr[col["class"]]);
  const subclass = clean(tr[col.subclass]);
  const en = clean(tr[col.desc_en]);
  let code, div, parent;
  if (digits === 1) { code = "0"; div = ""; parent = ""; }
  else if (digits === 2) { code = division; div = division; parent = "0"; }
  else if (digits === 3) { code = group; div = division; parent = division; }
  else if (digits === 4) { code = cls; div = division; parent = group; }
  else { code = subclass; div = division; parent = cls; }
  if (!/^[0-9]+$/.test(code) || code.length !== digits) {
    throw new Error("Code " + JSON.stringify(code) + " does not match digits=" + digits + " (" + en + ")");
  }
  if (!en) throw new Error("Empty description for code " + code);
  if (seen.has(code)) throw new Error("Duplicate MCOICOP code: " + code);
  seen.add(code);
  rows.push([code, digits, div, parent, en]);
}
for (const r of rows) {
  if (r[3] && !seen.has(r[3])) throw new Error("Missing parent " + r[3] + " for " + r[0]);
}
const fetched = new Date().toISOString().slice(0, 10);
const sha = crypto.createHash("sha256").update(csvText).digest("hex").slice(0, 16);
const body = rows.map(r => "    " + JSON.stringify(r)).join(",\n");

const out = `"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// GENERATED FILE — do not edit by hand. Rebuild with: node tools/build-mcoicop.mjs
// Source: ${SOURCE}
// Fetched: ${fetched} · CSV SHA-256 ${sha}… · ${rows.length} entries · Licence: CC BY 4.0 (Department of Statistics Malaysia)
// Row format: [code, level (digits), division, parent code, English description]
const MCOICOP = {
  source: ${JSON.stringify(SOURCE)},
  fetched: ${JSON.stringify(fetched)},
  sha256: ${JSON.stringify(sha)},
  license: "CC BY 4.0",
  rows: [
${body}
  ],
  byCode: Object.create(null),
  info(code) { return this.byCode[String(code == null ? "" : code).trim()] || null; },
  children(code) { return this.rows.filter(r => r[3] === String(code)); },
  // True when code is ancestor itself or one of its descendants (e.g. 07222 is-a 072).
  isA(code, ancestor) {
    let cur = this.info(code);
    const target = String(ancestor);
    while (cur) {
      if (cur.code === target) return true;
      cur = cur.parent ? this.byCode[cur.parent] : null;
    }
    return false;
  }
};
MCOICOP.rows.forEach(r => {
  MCOICOP.byCode[r[0]] = { code: r[0], level: r[1], division: r[2], parent: r[3], name: r[4] };
});
if (typeof module !== "undefined" && module.exports) module.exports = MCOICOP;
`;

fs.writeFileSync(OUT, out, "utf8");
console.log("Wrote " + path.relative(ROOT, OUT) + " (" + rows.length + " entries, " + Buffer.byteLength(out) + " bytes)");
