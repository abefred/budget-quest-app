# On-device OCR assets

Vendored so receipt scanning works without third-party requests and can run on the device.

## PP-OCRv4 (PaddleOCR) via ONNX Runtime Web

| File | Source | Version | License |
|---|---|---|---|
| `ppocr/ppocr.bundle.js` | Bundled from `@gutenye/ocr-browser` 1.4.9, `@gutenye/ocr-common` 1.4.9, `onnxruntime-web` 1.22.0 (wasm build), `@techstark/opencv-js` 4.9.0-release.3, `js-clipper`, `tiny-invariant` | — | MIT / MIT / MIT / Apache-2.0 / MIT / MIT |
| `ppocr/models/ch_PP-OCRv4_det_infer.onnx` | PaddleOCR PP-OCRv4 via `@gutenye/ocr-models` 1.4.2 | 4.0 | Apache-2.0 (see `ppocr/LICENSE-PaddleOCR.txt`) |
| `ppocr/models/ch_PP-OCRv4_rec_infer.onnx` | PaddleOCR PP-OCRv4 via `@gutenye/ocr-models` 1.4.2 | 4.0 | Apache-2.0 |
| `ppocr/ppocr_keys_v1.txt` | PaddleOCR via `@gutenye/ocr-models` 1.4.2 | — | Apache-2.0 |
| `ppocr/ort/ort-wasm-simd-threaded.wasm`, `.mjs` | `onnxruntime-web` 1.22.0 | 1.22.0 | MIT |

These files are loaded lazily the first time **Scan receipt** is used (~36 MB total; browser-cached after the
first load). Receipt images are processed entirely on the device; only the final image the user chose to
attach is uploaded to their Google Drive.
