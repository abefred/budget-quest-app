# On-device OCR assets

Vendored so receipt scanning works without third-party requests and can run on the device.

| File | Source | Version | License |
|---|---|---|---|
| `tesseract.min.js`, `worker.min.js` | `tesseract.js` npm package | 7.0.0 | Apache-2.0 (see `*.LICENSE.txt`) |
| `tesseract-core-*-lstm.wasm.js` | `tesseract.js-core` npm package | 7.0.0 | Apache-2.0 (see `LICENSE-tesseract-core.txt`) |
| `eng.traineddata.gz` | `@tesseract.js-data/eng` npm package (`4.0.0_best_int`) | 1.0.0 | Apache-2.0 |

These files are loaded lazily the first time **Scan receipt** is used. Receipt images are processed
entirely on the device; only the final image the user chose to attach is uploaded to their Google Drive.
