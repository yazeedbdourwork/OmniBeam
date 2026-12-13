// OmniBeam: loads Transformers.js (ai.js, 2026-12-13) as a module, since the app's own scripts are classic scripts.
// The AI models come from Hugging Face the first time they are used and stay in this browser's cache.
import * as T from './transformers.min.js?v=4.3.2';

T.env.allowLocalModels = false;
// ONNX Runtime's WebAssembly comes from this folder, not from a CDN
T.env.backends.onnx.wasm.wasmPaths = new URL('./', import.meta.url).href;
window.OmniAI = T;
window.dispatchEvent(new Event('omnibeam-ai'));
