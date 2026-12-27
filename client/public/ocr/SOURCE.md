# Text recognition

| File | From | License |
|---|---|---|
| `tesseract.js`, `tesseract.wasm` | [tesseract.js-core](https://github.com/naptha/tesseract.js-core) 7.0.0, files `tesseract-core-simd-lstm.*`, not changed. Tesseract 5.1.0 inside | Apache-2.0, `LICENSE-tesseract` |
| `rus`, `kaz`, `eng.traineddata.gz` | [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast), only packed | Apache-2.0 |
| `worker.js` | Maqros | AGPL-3.0-or-later |

The pictures are 1700 points wide and the threshold is local (`thresholding_method` 2). On test pages this gave the fewest wrong
letters: 0–1 % on scans, also on poor ones. With 1300 or 2200 points, or with the usual threshold, poor pages had 2–7 %.
