Private AI on this device (ai.js, 2026-12-13): ask a file, make subtitles, find a photo by describing it

transformers.min.js
  Transformers.js 4.3.2 (npm @huggingface/transformers, dist/transformers.min.js), Apache License 2.0,
  Copyright Hugging Face. https://github.com/huggingface/transformers.js
ort-wasm-simd-threaded.asyncify.mjs, ort-wasm-simd-threaded.asyncify.wasm
  ONNX Runtime Web 1.31.0-dev.20260914-8d85527a0 (the version Transformers.js 4.3.2 asks for), MIT License,
  Copyright (c) Microsoft Corporation. https://github.com/microsoft/onnxruntime
load.mjs
  OmniBeam's own loader (GPL-3.0-or-later like the rest of OmniBeam).

The models themselves (free and open, from huggingface.co, loaded only when a feature is first used, then kept by
the browser): Xenova/whisper-tiny / whisper-base / whisper-small (MIT, OpenAI Whisper), Xenova/clip-vit-base-patch32
(MIT, OpenAI CLIP), onnx-community/Qwen2.5-0.5B-Instruct (Apache-2.0, Qwen) on computers with WebGPU,
Xenova/distilbert-base-cased-distilled-squad (Apache-2.0) elsewhere. Chrome's own on-device AI (Prompt API,
Summarizer API) is used first where the browser has it. Nothing about the files is sent anywhere.

Translation on phones and in browsers with no translator of their own (every iPhone browser), 2026-12-15:
Opus-MT models by Helsinki-NLP (Language Technology Research Group at the University of Helsinki, CC-BY 4.0,
https://github.com/Helsinki-NLP/Opus-MT), ONNX copies Xenova/opus-mt-* on huggingface.co, about 110 MB each,
downloaded once. Computers use Xenova/m2m100_418M (MIT, Meta M2M-100).
