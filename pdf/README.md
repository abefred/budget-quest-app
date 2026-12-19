# On-device PDF receipt assets

Vendored so PDF receipts are read on the device without third-party requests and can work offline (after the
first PDF scan, cached by the browser like the OCR engine).

## PDF.js

| File | Source | Version | License |
|---|---|---|---|
| `pdf.min.mjs`, `pdf.worker.min.mjs` | `pdfjs-dist` 6.5.438 (generic build) | 6.5.438 | Apache-2.0 (see `LICENSE-pdfjs.txt`) |
| `wasm/*` | `pdfjs-dist` 6.5.438 image/codec helpers (JBIG2, JPEG 2000, color management) | 6.5.438 | Apache-2.0 and component licenses in `wasm/LICENSE_*` |
| `standard_fonts/*` | `pdfjs-dist` 6.5.438 standard PDF fonts | 6.5.438 | See `standard_fonts/LICENSE_FOXIT` and `LICENSE_LIBERATION` |
| `iccs/*` | `pdfjs-dist` 6.5.438 ICC profile | 6.5.438 | See `iccs/LICENSE` |

`pdf-receipt.js` loads `pdf.min.mjs` lazily the first time a PDF is scanned, previewed or viewed (~1.8 MB
build plus on-demand runtime assets). PDF text is extracted on the device when the PDF has a text layer;
image-only PDFs are rendered to a canvas and passed to the existing on-device OCR engine. A PDF receipt is
only uploaded to the user's own Google Drive when the entry is saved.
