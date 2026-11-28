Copy text from a photo or scan (public/ocr.js) runs on the device with these files:

- tesseract.min.js, worker.min.js: tesseract.js 7.0.0 (npm "tesseract.js"), Apache-2.0
- tesseract-core-*.wasm.js: tesseract.js-core 7.0.0 (npm "tesseract.js-core"), Apache-2.0
- lang/*.traineddata.gz: tessdata_best (integer) models from the tesseract.js language data, Apache-2.0

See LICENSE.txt. This folder is not minified (tools/minify.js skips it) and is only
downloaded the first time someone taps Copy text.
