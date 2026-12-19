"use strict";
/*! Budget Quest · © 2026 Abe Luther · MIT License */
// pdf-receipt.js — PDF receipts: pick/validate, extract PDF text (or render page 1 and OCR it), previews.
  const PDF_MAX_BYTES = 15 * 1024 * 1024;
  let pdfJsPromise = null, pdfJsLib = null;

  function isPdfFile_(file) {
    return !!file && (/^application\/pdf$/i.test(file.type || "") || /\.pdf$/i.test(file.name || ""));
  }
  function isPdfBlob_(blob) {
    return !!blob && /pdf/i.test(blob.type || "");
  }
  // Drive sometimes serves a stored PDF with a generic content type, so also peek at the %PDF- header.
  async function isPdfBlobAsync_(blob) {
    if (isPdfBlob_(blob)) return true;
    if (!blob || typeof blob.slice !== "function") return false;
    try {
      const head = await blob.slice(0, 5).text();
      return head === "%PDF-";
    } catch (e) { return false; }
  }

  // Images go through the existing compressor; PDFs stay as-is (with a size cap and a %PDF- header check).
  function prepareReceiptBlob_(file) {
    if (!isPdfFile_(file)) return compressReceiptImage(file);
    if (file.size > PDF_MAX_BYTES) return Promise.reject(new Error("That PDF is too large (max 15 MB)."));
    return file.slice(0, 5).text().then(head => {
      if (head !== "%PDF-") throw new Error("That file isn't a valid PDF.");
      return /^application\/pdf$/i.test(file.type || "") ? file : new Blob([file], { type: "application/pdf" });
    }).catch(err => {
      if (err && /too large|valid PDF/.test(err.message || "")) throw err;
      throw new Error("Couldn't read that PDF.");
    });
  }

  function loadPdfJs_() {
    if (pdfJsLib) return Promise.resolve(pdfJsLib);
    if (pdfJsPromise) return pdfJsPromise;
    const base = new URL("pdf/", location.href).href;
    pdfJsPromise = import(base + "pdf.min.mjs").then(mod => {
      if (mod.GlobalWorkerOptions) mod.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.mjs";
      pdfJsLib = mod;
      return mod;
    }).catch(() => {
      pdfJsPromise = null;
      throw new Error("Couldn't load the PDF engine. Check your connection and try again.");
    });
    return pdfJsPromise;
  }

  async function openPdf_(blob) {
    const lib = await loadPdfJs_();
    const base = new URL("pdf/", location.href).href;
    const data = new Uint8Array(await blob.arrayBuffer());
    try {
      return await lib.getDocument({
        data: data,
        isEvalSupported: false,
        useSystemFonts: true,
        standardFontDataUrl: base + "standard_fonts/",
        wasmUrl: base + "wasm/",
        iccUrl: base + "iccs/"
      }).promise;
    } catch (err) {
      const name = err && err.name ? String(err.name) : "";
      if (name === "PasswordException") throw new Error("That PDF is password protected.");
      if (name === "InvalidPDFException") throw new Error("That PDF couldn't be opened (it may be damaged).");
      throw new Error("Couldn't read that PDF.");
    }
  }

  // Rebuilds reading-order lines from PDF text items using their coordinates, so "Total" and "10.40"
  // stay on one line even when the PDF stores each cell as a separate text item.
  function pdfTextLines_(page) {
    return page.getTextContent().then(content => {
      const items = [];
      (content.items || []).forEach(it => {
        const raw = String(it.str == null ? "" : it.str).replace(/[\u00a0\s]+/g, " ");
        if (!raw.trim()) return;
        const tr = Array.isArray(it.transform) ? it.transform : [1, 0, 0, 1, 0, 0];
        const h = Math.hypot(tr[2], tr[3]) || Number(it.height) || 10;
        items.push({ str: raw.trim(), x: Number(tr[4]) || 0, y: Number(tr[5]) || 0, w: Number(it.width) || 0, h: h });
      });
      if (!items.length) return [];
      items.sort((a, b) => (b.y - a.y) || (a.x - b.x));
      const groups = [];
      let cur = null;
      items.forEach(it => {
        const tol = Math.max(2, it.h * 0.6);
        if (!cur || Math.abs(cur.y - it.y) > tol) { cur = { y: it.y, h: it.h, items: [it] }; groups.push(cur); }
        else { cur.items.push(it); if (it.h > cur.h) cur.h = it.h; }
      });
      return groups.map(g => {
        g.items.sort((a, b) => a.x - b.x);
        let s = "", end = null;
        g.items.forEach(it => {
          if (end != null) {
            const gap = it.x - end;
            if (gap > Math.max(1, g.h * 0.22) && !/\s$/.test(s)) s += " ";
          }
          s += it.str;
          end = it.x + it.w;
        });
        return s.replace(/\s+/g, " ").trim();
      }).filter(Boolean);
    });
  }

  async function pdfPageCanvas_(page, maxEdge) {
    const base = page.getViewport({ scale: 1 });
    const long = Math.max(base.width, base.height) || 1;
    const scale = Math.min(3, Math.max(1, (maxEdge || 1600) / long));
    const viewport = page.getViewport({ scale: scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.ceil(viewport.height));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas: canvas, viewport: viewport, background: "#ffffff" }).promise;
    return canvas;
  }

  async function pdfFirstPageCanvas_(pdf, maxEdge) {
    const page = await pdf.getPage(1);
    return pdfPageCanvas_(page, maxEdge);
  }

  // Renders page 1 of a PDF to a JPEG data URL for previews and the receipt viewer.
  async function pdfFirstPageDataUrl_(blob, maxEdge, quality) {
    const pdf = await openPdf_(blob);
    try {
      const canvas = await pdfFirstPageCanvas_(pdf, maxEdge || 1600);
      return canvas.toDataURL("image/jpeg", quality || 0.82);
    } catch (err) {
      throw new Error("Couldn't preview that PDF.");
    } finally {
      try { await pdf.destroy(); } catch (e) { /* best effort */ }
    }
  }

  async function pdfFirstPageBlob_(pdf) {
    const maxEdge = typeof RECEIPT_MAX_EDGE === "number" ? RECEIPT_MAX_EDGE : 1600;
    const canvas = await pdfFirstPageCanvas_(pdf, maxEdge);
    return await new Promise((resolve, reject) => {
      canvas.toBlob(b => b ? resolve(b) : reject(new Error("Couldn't render that PDF.")), "image/jpeg", 0.85);
    });
  }

  // Text-layer PDFs are parsed directly; image-only PDFs fall back to rendering page 1 and running OCR.
  async function scanPdfReceipt_(blob, onProgress) {
    if (onProgress) onProgress(null, "Reading PDF…");
    const pdf = await openPdf_(blob);
    try {
      let lines = [];
      if (pdf.numPages > 0) {
        const first = await pdf.getPage(1);
        lines = await pdfTextLines_(first);
      }
      if (lines.length >= 2 && lines.join("").replace(/\s/g, "").length >= 12) {
        return { text: lines.join("\n"), confs: null };
      }
      if (onProgress) onProgress(null, "Rendering PDF page…");
      const imgBlob = await pdfFirstPageBlob_(pdf);
      return await runReceiptOcr(imgBlob, onProgress);
    } finally {
      try { await pdf.destroy(); } catch (e) { /* best effort */ }
    }
  }

  function scanReceiptBlob_(blob, onProgress) {
    if (isPdfBlob_(blob)) return scanPdfReceipt_(blob, onProgress);
    return runReceiptOcr(blob, onProgress);
  }
