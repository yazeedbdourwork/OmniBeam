// OmniBeam: private AI on this device (2026-12-13). Loaded by app.js when first used. Three things, all done in this
// browser with free, open models (nothing about the files is sent anywhere, no paid service):
//  - Ask a file (⋯ menu, File tools): a summary of a PDF, Word file, text or photo, and answers to questions about it.
//    Chrome's own on-device AI (Prompt API "LanguageModel", "Summarizer") when the browser has it; otherwise a small
//    model with Transformers.js (public/ai/): Qwen2.5 0.5B on computers with WebGPU, or, without WebGPU, the passage
//    of the file that answers best (DistilBERT, question answering) and a summary of its main sentences.
//  - Make subtitles (File tools, video and sound): Whisper turns the speech of a video or recording into text and an
//    .srt with times, in its own language or translated to English. The .srt plays with the video in OmniBeam.
//  - Find a photo by describing it (History, Received and Gallery): CLIP compares the words ("dog on the beach") with
//    the received photos; what it learns about each photo is kept on this device (IndexedDB) for the next search.
// The models are downloaded from huggingface.co the first time (the size is said before) and kept by the browser.
// It uses app.js's helpers ($, t, toast, escapeHtml, formatSize, loadScript, wsSend, History, Gallery…) directly.
'use strict';
(function () {
  const MODELS = {
    qa: 'Xenova/distilbert-base-cased-distilled-squad',
    llm: 'onnx-community/Qwen2.5-0.5B-Instruct',
    clip: 'Xenova/clip-vit-base-patch32',
    whisper: { tiny: 'Xenova/whisper-tiny', base: 'Xenova/whisper-base', small: 'Xenova/whisper-small' },
  };
  // About how much is downloaded the first time (shown before it starts)
  const SIZES = { qa: 65, llm: 480, clip: 150, tiny: 45, base: 80, small: 250 };
  const STYLE = `
.ai-dialog { width: min(640px, 100vw); max-width: 100vw; max-height: 100dvh; }
@media (max-width: 600px) { .ai-dialog { width: 100vw; margin: 0; border-radius: 0; height: 100dvh; } }
.ai-dialog .row { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; }
.ai-dialog .row .btn { width: 100%; margin: 0; justify-content: center; text-align: center; }
.ai-dialog .row .btn[hidden], .ai-dialog .row[hidden] { display: none; }
.ai-dialog .row > label { display: flex; flex-direction: column; gap: 4px; }
.ai-dialog .row > label select { width: 100%; }
.ai-file { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin: 8px 0; }
.ai-file b { overflow-wrap: anywhere; }
.ai-q { display: flex; gap: 8px; margin: 8px 0; }
.ai-q input, .ai-q select, .ai-opts select { flex: 1 1 auto; min-width: 0; padding: 10px 12px; border-radius: 12px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; }
.ai-opts { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 8px 0; }
.ai-opts label { display: flex; gap: 6px; align-items: center; }
.ai-out { white-space: pre-wrap; unicode-bidi: plaintext; overflow-wrap: anywhere; max-height: 42vh; overflow: auto; padding: 10px 12px; border-radius: 12px; background: rgba(127,127,127,.1); margin: 8px 0; line-height: 1.5; }
.ai-out:empty, .ai-out[hidden] { display: none; }
.ai-src { font-size: 13px; opacity: .8; margin-top: 6px; }
.ai-state { min-height: 1.3em; }
.ai-bar { height: 6px; border-radius: 3px; background: rgba(127,127,127,.25); overflow: hidden; margin: 6px 0; }
.ai-bar[hidden] { display: none; }
.ai-bar span { display: block; height: 100%; width: 0; background: var(--accent, #5248e8); transition: width .2s; }
.ai-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 6px; margin: 8px 0; }
.ai-grid button { padding: 0; border: 0; border-radius: 10px; overflow: hidden; aspect-ratio: 1; background: rgba(127,127,127,.15); cursor: pointer; }
.ai-grid img { width: 100%; height: 100%; object-fit: cover; display: block; }
`;
  let styled = false;
  const style = () => {
    if (styled) return;
    styled = true;
    const st = document.createElement('style');
    st.textContent = STYLE;
    document.head.appendChild(st);
  };
  const esc = (s) => escapeHtml(String(s));
  const able = () => typeof WebAssembly === 'object' && !!window.fetch && !IS_TV;
  const gpu = () => !!navigator.gpu && !/Android|iPhone|iPad/.test(navigator.userAgent);

  // ---- Transformers.js, loaded as a module (public/ai/load.mjs) on first use ----
  let tfx = null;
  function lib() {
    if (window.OmniAI) return Promise.resolve(window.OmniAI);
    if (!tfx) {
      tfx = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.type = 'module';
        s.src = '/ai/load.mjs?v=1';
        const done = () => (window.OmniAI ? resolve(window.OmniAI) : reject(new Error(t('Could not load this part of OmniBeam. Check the internet connection and try again.'))));
        window.addEventListener('omnibeam-ai', done, { once: true });
        s.onerror = () => { tfx = null; reject(new Error(t('Could not load this part of OmniBeam. Check the internet connection and try again.'))); };
        document.head.appendChild(s);
      });
    }
    return tfx;
  }
  // A model's files, with how far the download is (onLoad(0..1)); kept for the rest of the visit
  const loaded = new Map();
  function progressOf(onLoad) {
    const files = new Map();
    return (p) => {
      if (!p || !p.file) return;
      if (p.status === 'progress' || p.status === 'done') files.set(p.file, [p.loaded || p.total || 0, p.total || p.loaded || 0]);
      let a = 0, b = 0;
      for (const [x, y] of files.values()) { a += x; b += y; }
      if (b) onLoad(Math.min(1, a / b), b);
    };
  }
  async function pipe(task, model, opts, onLoad) {
    const key = task + ' ' + model + ' ' + JSON.stringify(opts || {});
    if (!loaded.has(key)) {
      const T = await lib();
      const p = T.pipeline(task, model, { ...opts, progress_callback: progressOf(onLoad) });
      loaded.set(key, p);
      p.catch(() => loaded.delete(key));
    }
    return loaded.get(key);
  }

  // ---- Small window helpers ----
  function makeDialog(id, title) {
    style();
    let dlg = document.getElementById(id);
    if (dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.id = id;
    dlg.className = 'ai-dialog';
    dlg.setAttribute('aria-labelledby', id + '-title');
    dlg.innerHTML = `<h3 id="${id}-title">${esc(title)}</h3>`;
    document.body.appendChild(dlg);
    return dlg;
  }
  const bar = (dlg, frac) => {
    const b = $('.ai-bar', dlg);
    if (!b) return;
    b.hidden = frac == null;
    if (frac != null) $('span', b).style.width = `${Math.round(frac * 100)}%`;
  };
  const say = (dlg, text) => { $('.ai-state', dlg).textContent = text; };
  const loadingSay = (dlg) => (frac, total) => {
    bar(dlg, frac);
    say(dlg, total ? t('Getting the AI model ready (only the first time)… {n}% of {size}', { n: Math.floor(frac * 100), size: formatSize(total) })
      : t('Getting the AI model ready (only the first time)… {n}%', { n: Math.floor(frac * 100) }));
  };
  const pickFile = (accept) => new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept });
    input.onchange = () => resolve(input.files[0] || null);
    input.click();
  });
  const saveText = (text, name, type = 'text/plain') => downloadBlob({ blob: new Blob([text], { type: type + ';charset=utf-8' }), name });

  // ======================= Ask a file =======================
  const ASK_ACCEPT = '.pdf,.txt,.md,.csv,.json,.html,.htm,.docx,.rtf,.log,.xml,image/*,application/pdf,text/*';
  let doc = null; // { name, text, passages: [{ text, page }] }
  let session = null; // Chrome LanguageModel session for this file
  // The text of a file: PDF (its text; scanned pages read with OCR), Word (office.js), a photo (OCR), plain text
  async function textOf(f, onStep) {
    const name = f.name || '';
    if (f.type === 'application/pdf' || /\.pdf$/i.test(name)) {
      await loadScript('/pdfjs/pdf.min.js?v=3.11.174');
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.js?v=3.11.174';
      const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(await f.arrayBuffer()), isEvalSupported: false }).promise;
      const pages = [];
      const n = Math.min(pdf.numPages, 400);
      for (let i = 1; i <= n; i++) {
        onStep(t('Reading page {n} of {total}…', { n: i, total: n }));
        const page = await pdf.getPage(i);
        const tc = await page.getTextContent();
        pages.push(tc.items.map((it) => it.str + (it.hasEOL ? '\n' : ' ')).join('').replace(/[ \t]+/g, ' ').trim());
      }
      // A scan with no text: read the words in the pages (the first 30)
      if (pages.join('').trim().length < 20 * n) {
        await loadOcr();
        onStep(t('This PDF is a scan: reading the words in its pages…'));
        const text = await window.Ocr.read(f);
        if (text && text.trim()) return [{ text, page: 0 }];
      }
      return pages.map((text, i) => ({ text, page: i + 1 }));
    }
    if (/^image\//.test(f.type) || /\.(jpe?g|png|webp|bmp|gif)$/i.test(name)) {
      await loadOcr();
      onStep(t('Reading the words in the picture…'));
      return [{ text: (await window.Ocr.read(f)) || '', page: 0 }];
    }
    if (/\.docx$/i.test(name)) {
      await loadScript('/office.js?v=1');
      window.OfficePreview.t = t;
      const el = await window.OfficePreview.render(f, name, f.type);
      return [{ text: el.innerText || el.textContent || '', page: 0 }];
    }
    let text = await f.slice(0, 8 * 1048576).text();
    if (/\.html?$/i.test(name)) text = new DOMParser().parseFromString(text, 'text/html').body?.innerText || text;
    return [{ text, page: 0 }];
  }
  // Passages of about 120 words (with the page they come from)
  function passages(pages) {
    const out = [];
    for (const p of pages) {
      const words = p.text.split(/\s+/).filter(Boolean);
      for (let i = 0; i < words.length; i += 100) out.push({ text: words.slice(i, i + 120).join(' '), page: p.page });
    }
    return out;
  }
  const fold = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const STOP = new Set('a an the of to in on at for and or is are was were be been it this that what which who whom whose when where why how do does did can could will would should i you he she we they my your his her our their me him us them with from by as about into than then there here not no yes if so'.split(' '));
  const terms = (s) => fold(s).match(/[\p{L}\p{N}]{2,}/gu)?.filter((w) => !STOP.has(w)) || [];
  // The passages that share the most (rare) words with the question, best first (BM25)
  function rank(list, question, k) {
    const q = [...new Set(terms(question))];
    const docs = list.map((p) => terms(p.text));
    const avg = docs.reduce((s, d) => s + d.length, 0) / Math.max(1, docs.length);
    const df = new Map(q.map((w) => [w, docs.filter((d) => d.includes(w)).length]));
    const scored = list.map((p, i) => {
      let s = 0;
      for (const w of q) {
        const tf = docs[i].filter((x) => x === w || x.startsWith(w) || w.startsWith(x) && x.length > 3).length;
        if (!tf) continue;
        const idf = Math.log(1 + (list.length - df.get(w) + 0.5) / (df.get(w) + 0.5));
        s += idf * (tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * docs[i].length / (avg || 1)));
      }
      return { p, s, i };
    }).sort((a, b) => b.s - a.s || a.i - b.i);
    return scored.slice(0, k).map((x) => x.p);
  }
  const clip = (s, words) => s.split(/\s+/).slice(0, words).join(' ');
  // Chrome's on-device AI, where there is one: 'prompt', 'summary' or ''
  async function builtIn(kind) {
    try {
      if (kind === 'prompt' && window.LanguageModel?.availability) return (await window.LanguageModel.availability()) !== 'unavailable';
      if (kind === 'summary' && window.Summarizer?.availability) return (await window.Summarizer.availability()) !== 'unavailable';
    } catch {}
    return false;
  }
  // A summary without a model (phones and computers without WebGPU or Chrome's own AI): the file's main words, then
  // its most telling sentences, taken from different parts of the file and in their order. Left out: code, tables,
  // page numbers and other lines that aren't real sentences, and sentences that say the same as one already picked
  // (2026-12-13: a Python book gave the same line twice and bits of code).
  const PLAIN = new Set('like make makes made sure use uses used using one two three also get gets got just will can may might must need needs want see way ways first last new time times know thing things good well very much many more most some any all each every other only even still really going want'.split(' '));
  function plainSummary(text, n = 6) {
    const flat = text.replace(/\s+/g, ' ');
    const proseOk = (s) => {
      const words = s.split(' ').filter(Boolean);
      if (words.length < 6 || words.length > 60) return false;
      const letters = (s.match(/\p{L}/gu) || []).length;
      if (letters / s.length < 0.72) return false; // digits, symbols, code
      if (/[{}<>=$%#|\\_]|\(\)|\b(def|print|return|import|var|const|function)\b\s*[("'\w]/.test(s)) return false;
      if ((s.match(/"/g) || []).length % 2) return false; // a quote cut in half
      const real = words.filter((w) => /^[\p{L}][\p{L}'’-]*[,;:]?$/u.test(w)).length;
      return real / words.length >= 0.75;
    };
    const sents = (flat.match(/[^.!?。！？]{20,400}[.!?。！？]/g) || []).map((x) => x.trim()).filter(proseOk);
    const freq = new Map();
    for (const w of terms(text)) if (!/^\d+$/.test(w)) freq.set(w, (freq.get(w) || 0) + 1);
    const top = [...freq.entries()].filter(([w]) => w.length > 2 && !PLAIN.has(w)).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([w]) => w);
    const head = top.length ? t('Main topics: {list}', { list: top.join(', ') }) : '';
    if (!sents.length) return head || clip(flat, 80);
    const score = (s) => { const ws = terms(s); return ws.reduce((a, w) => a + Math.log(1 + (freq.get(w) || 0)), 0) / Math.max(8, ws.length); };
    const sets = sents.map((x) => new Set(terms(x)));
    const same = (a, b) => { let k = 0; for (const w of a) if (b.has(w)) k++; return k / Math.max(1, Math.min(a.size, b.size)); };
    // One part of the file per sentence: the best in each part that isn't like one already picked
    const parts = Math.min(n, sents.length);
    const picked = [];
    for (let p = 0; p < parts; p++) {
      const from = Math.floor(p * sents.length / parts), to = Math.floor((p + 1) * sents.length / parts);
      let best = -1, bestV = -1;
      for (let i = from; i < to; i++) {
        if (picked.some((j) => same(sets[i], sets[j]) > 0.6)) continue;
        const v = score(sents[i]);
        if (v > bestV) { bestV = v; best = i; }
      }
      if (best >= 0) picked.push(best);
    }
    return [head, ...picked.map((i) => '• ' + sents[i])].filter(Boolean).join('\n');
  }
  const SYSTEM = 'You answer questions about a document. Use only the document text given. If the answer is not in it, say so. Answer in the language of the question, briefly.';
  async function llmAnswer(dlg, prompt, out) {
    // 1. Chrome's own model
    if (await builtIn('prompt')) {
      session ||= await window.LanguageModel.create({ initialPrompts: [{ role: 'system', content: SYSTEM }], monitor: (m) => m.addEventListener('downloadprogress', (e) => loadingSay(dlg)(e.loaded, 0)) });
      out.textContent = '';
      const stream = session.promptStreaming(prompt);
      for await (const part of stream) out.textContent += part;
      return true;
    }
    // 2. Qwen on WebGPU
    if (!gpu()) return false;
    const gen = await pipe('text-generation', MODELS.llm, { dtype: 'q4f16', device: 'webgpu' }, loadingSay(dlg));
    bar(dlg, null);
    say(dlg, t('Thinking…'));
    const T = await lib();
    out.textContent = '';
    const streamer = new T.TextStreamer(gen.tokenizer, { skip_prompt: true, skip_special_tokens: true, callback_function: (x) => { out.textContent += x; } });
    await gen([{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt }], { max_new_tokens: 320, do_sample: false, streamer });
    return true;
  }
  async function summarize(dlg) {
    const out = $('.ai-out', dlg);
    const all = doc.text; // the pages' own text (passages overlap, which repeated sentences)
    out.hidden = false;
    $('.ai-src', dlg).textContent = '';
    if (await builtIn('summary')) {
      const s = await window.Summarizer.create({ type: 'key-points', format: 'plain-text', length: 'medium' });
      out.textContent = '';
      for await (const part of s.summarizeStreaming(clip(all, 3000))) out.textContent += part;
      return;
    }
    const prompt = `Document "${doc.name}":\n${clip(all, gpu() ? 1400 : 3000)}\n\nSummarize this document in 5 short bullet points, in ${(window.I18N?.name) || 'English'}.`;
    if (await llmAnswer(dlg, prompt, out)) return;
    out.textContent = plainSummary(all);
  }
  async function answer(dlg, question) {
    const out = $('.ai-out', dlg);
    const src = $('.ai-src', dlg);
    out.hidden = false;
    out.textContent = '';
    src.textContent = '';
    // "What is this PDF about?", "summarize it": a summary answers that, a search for words in the file doesn't
    if (/\b(about|summar\w*|overview|main (idea|point)s?|tl;?dr)\b/i.test(question) && terms(question).filter((w) => !/^(pdf|file|document|doc|book|text|about|summar\w*|overview|main|idea|ideas|point|points|tldr|tl|dr|it)$/.test(w)).length === 0) return summarize(dlg);
    const best = rank(doc.passages, question, gpu() ? 4 : 5);
    const pagesOf = (list) => [...new Set(list.map((p) => p.page).filter(Boolean))].sort((a, b) => a - b);
    const prompt = `Document "${doc.name}" (parts):\n${best.map((p) => (p.page ? `[page ${p.page}] ` : '') + p.text).join('\n---\n')}\n\nQuestion: ${question}`;
    if (await llmAnswer(dlg, prompt, out)) {
      const pg = pagesOf(best);
      if (pg.length) src.textContent = t('From pages {pages}', { pages: pg.join(', ') });
      return;
    }
    // 3. The words of the file that answer best (DistilBERT), with the passage they are in
    const qa = await pipe('question-answering', MODELS.qa, {}, loadingSay(dlg));
    bar(dlg, null);
    say(dlg, t('Thinking…'));
    let top = null;
    for (const p of best) {
      const r = await qa(question, p.text);
      const one = Array.isArray(r) ? r[0] : r;
      if (one && (!top || one.score > top.score)) top = { ...one, p };
    }
    if (!top || top.score < 0.05) { out.textContent = t('I could not find the answer in this file.'); return; }
    out.textContent = top.answer;
    src.textContent = (top.p.page ? t('Page {n}', { n: top.p.page }) + ': ' : '') + '“' + clip(top.p.text, 60) + '…”';
  }
  async function setAskFile(dlg, f) {
    if (!f) return;
    if (f.size > 100 * 1048576) return toast(t('This file is too large (up to {size}).', { size: formatSize(100 * 1048576) }));
    doc = null;
    session?.destroy?.();
    session = null;
    $('.ai-file b', dlg).textContent = f.name;
    $('.ai-out', dlg).textContent = '';
    $('.ai-src', dlg).textContent = '';
    $('.ai-ask', dlg).hidden = true;
    try {
      const pages = await textOf(f, (s) => say(dlg, s));
      const list = passages(pages);
      if (!list.length) throw new Error(t('No text found in {name}.', { name: f.name }));
      doc = { name: f.name, passages: list, text: pages.map((p) => p.text).join('\n') };
      $('.ai-ask', dlg).hidden = false;
      const words = list.reduce((s, p) => s + p.text.split(' ').length, 0);
      say(dlg, t('Ready: {n} words read. Ask a question or get a summary.', { n: words.toLocaleString() }));
      $('.ai-q input', dlg).focus();
    } catch (err) {
      say(dlg, err.message || t('Something went wrong. Try again.'));
    }
  }
  function openAsk(file = null) {
    if (!able()) return toast(t('This browser can\'t run the AI here. Try Chrome, Edge or Firefox.'));
    const dlg = makeDialog('dlg-aiask', t('Ask a file (AI on this device)'));
    if (!$('.ai-file', dlg)) {
      dlg.insertAdjacentHTML('beforeend', `
        <p class="muted small">${esc(t('Summaries and answers about a PDF, Word file, text or photo, made by AI on this device. The file is never uploaded. The first time, the AI model is downloaded once (about {size}).', { size: formatSize((gpu() ? SIZES.llm : SIZES.qa) * 1048576) }))}</p>
        <div class="ai-file"><button type="button" class="btn ghost" data-act="pick">${esc(t('Choose a file'))}</button><b></b></div>
        <div class="ai-ask" hidden>
          <div class="ai-q"><input type="text" maxlength="300" enterkeyhint="send" placeholder="${esc(t('Ask something about it…'))}" aria-label="${esc(t('Your question'))}"><button type="button" class="btn" data-act="ask">${esc(t('Ask'))}</button></div>
          <div class="row"><button type="button" class="btn ghost" data-act="sum">${esc(t('Summarize it'))}</button><button type="button" class="btn ghost" data-act="copy">${esc(t('Copy'))}</button></div>
        </div>
        <div class="ai-bar" hidden><span></span></div>
        <p class="small ai-state" role="status"></p>
        <div class="ai-out" aria-live="polite" hidden></div>
        <p class="ai-src"></p>
        <p class="muted small">${esc(t('AI can be wrong: check what matters in the file itself.'))}</p>
        <div class="row"><button type="button" class="btn ghost" data-act="close">${esc(t('Close'))}</button></div>`);
      let busy = false;
      const run = async (fn) => {
        if (busy || !doc) return;
        busy = true;
        dlg.querySelectorAll('[data-act=ask], [data-act=sum]').forEach((b) => { b.disabled = true; });
        say(dlg, t('Thinking…'));
        try {
          await fn();
          say(dlg, '');
          wsSend({ type: 'stat', kind: 'aiask' });
        } catch (err) {
          say(dlg, /webgpu|gpu/i.test(err?.message || '') ? t('This computer\'s graphics can\'t run the AI model. Try Chrome or Edge, or another computer.') : t('Something went wrong. Try again.'));
          if (!/abort/i.test(err?.name || '')) window.omniReport?.('ai', 'Ask failed: ' + (err?.message || err?.name || 'unknown'));
        } finally {
          busy = false;
          bar(dlg, null);
          dlg.querySelectorAll('[data-act=ask], [data-act=sum]').forEach((b) => { b.disabled = false; });
        }
      };
      dlg.addEventListener('click', async (e) => {
        const act = e.target.closest('button[data-act]')?.dataset.act;
        if (act === 'close') dlg.close();
        else if (act === 'pick') setAskFile(dlg, await pickFile(ASK_ACCEPT));
        else if (act === 'sum') run(() => summarize(dlg));
        else if (act === 'ask') {
          const q = $('.ai-q input', dlg).value.trim();
          if (!q) return $('.ai-q input', dlg).focus();
          run(() => answer(dlg, q));
        } else if (act === 'copy') {
          const text = $('.ai-out', dlg).textContent;
          if (text) navigator.clipboard?.writeText(text).then(() => toast(t('Copied to clipboard')), () => toast(t('Could not copy')));
        }
      });
      $('.ai-q input', dlg).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('[data-act=ask]', dlg).click(); } });
    }
    if (!dlg.open) dlg.showModal();
    if (file) setAskFile(dlg, file);
    else if (!doc) say(dlg, '');
  }

  // ======================= Translate a file (2026-12-13, second list) =======================
  // A PDF, Word file, text or photo in another language, page by page, on this device: Chrome's own translator
  // (Translator API, with its LanguageDetector) where there is one, otherwise M2M-100 (Meta, 418M, MIT licence) in
  // Transformers.js on computers. The result: a page to save, print as a PDF or copy.
  const TR_LANGS = { en: 'eng_Latn', ar: 'arb_Arab', de: 'deu_Latn', es: 'spa_Latn', fr: 'fra_Latn', it: 'ita_Latn', pt: 'por_Latn', ru: 'rus_Cyrl',
    tr: 'tur_Latn', zh: 'zho_Hans', ja: 'jpn_Jpan', ko: 'kor_Hang', hi: 'hin_Deva', ur: 'urd_Arab', id: 'ind_Latn', fa: 'pes_Arab', bn: 'ben_Beng',
    vi: 'vie_Latn', th: 'tha_Thai', pl: 'pol_Latn' };
  const LANG_NAMES = { en: 'English', ar: 'العربية', de: 'Deutsch', es: 'Español', fr: 'Français', it: 'Italiano', pt: 'Português', ru: 'Русский',
    tr: 'Türkçe', zh: '中文', ja: '日本語', ko: '한국어', hi: 'हिन्दी', ur: 'اردو', id: 'Bahasa Indonesia', fa: 'فارسی', bn: 'বাংলা', vi: 'Tiếng Việt', th: 'ไทย', pl: 'Polski' };
  MODELS.m2m = 'Xenova/m2m100_418M';
  SIZES.m2m = 500;
  // The language a text is in, from its letters (when the browser has no language detector)
  function scriptLang(text) {
    const s = text.slice(0, 4000);
    const n = (re) => (s.match(re) || []).length;
    const counts = [['ar', n(/[\u0600-\u06ff]/g)], ['ru', n(/[\u0400-\u04ff]/g)], ['ja', n(/[\u3040-\u30ff]/g) * 3], ['zh', n(/[\u4e00-\u9fff]/g)],
      ['ko', n(/[\uac00-\ud7af]/g)], ['hi', n(/[\u0900-\u097f]/g)], ['bn', n(/[\u0980-\u09ff]/g)], ['th', n(/[\u0e00-\u0e7f]/g)]].sort((a, b) => b[1] - a[1]);
    return counts[0][1] > 20 ? counts[0][0] : 'en';
  }
  async function detectLang(text) {
    try {
      if (window.LanguageDetector?.create) {
        const d = await window.LanguageDetector.create();
        const r = await d.detect(text.slice(0, 2000));
        const code = (r?.[0]?.detectedLanguage || '').slice(0, 2);
        if (TR_LANGS[code]) return code;
      }
    } catch {}
    return scriptLang(text);
  }
  // Short pieces (a model takes about 400 characters well): split at lines, then at sentence ends
  function chunks(text) {
    const out = [];
    for (const para of text.split(/\n\s*\n|\n/)) {
      const p = para.trim();
      if (!p) { out.push(''); continue; }
      if (p.length <= 400) { out.push(p); continue; }
      let cur = '';
      for (const sent of p.match(/[^.!?。！？]+[.!?。！？]*\s*/g) || [p]) {
        if ((cur + sent).length > 400 && cur) { out.push(cur.trim()); cur = ''; }
        cur += sent;
      }
      if (cur.trim()) out.push(cur.trim());
    }
    return out;
  }
  async function translator(dlg, from, to) {
    try {
      if (window.Translator?.availability && (await window.Translator.availability({ sourceLanguage: from, targetLanguage: to })) !== 'unavailable') {
        const tr = await window.Translator.create({ sourceLanguage: from, targetLanguage: to, monitor: (m) => m.addEventListener('downloadprogress', (e) => loadingSay(dlg)(e.loaded, 0)) });
        return (text) => tr.translate(text);
      }
    } catch {}
    if (isPhone || !able()) return null; // the model is too big for a phone
    const T = await pipe('translation', MODELS.m2m, { dtype: 'q8' }, loadingSay(dlg));
    return async (text) => {
      const r = await T(text, { src_lang: from, tgt_lang: to, max_length: 512 });
      return (Array.isArray(r) ? r[0] : r)?.translation_text || '';
    };
  }
  // Small translation models (Opus-MT, Helsinki-NLP, CC-BY 4.0, about 110 MB each) for phones and for browsers with no
  // translator of their own, such as every iPhone browser (Chrome on iPhone is Safari inside). A direct pair where there
  // is one, otherwise through English (two models). en-mul and en-ROMANCE need the target language at the start (>>id<<).
  const OPUS = new Set(['en-zh', 'zh-en', 'fr-en', 'en-fr', 'es-en', 'en-es', 'de-en', 'en-de', 'ru-en', 'en-ru', 'ar-en', 'en-ar',
    'ko-en', 'nl-en', 'en-nl', 'it-en', 'en-it', 'pl-en', 'tr-en', 'id-en', 'en-id', 'ja-en', 'hi-en', 'en-hi', 'th-en', 'vi-en', 'en-vi',
    'it-fr', 'fr-de', 'de-fr', 'de-es', 'es-de', 'es-fr', 'fr-es', 'es-it', 'it-es', 'es-ru', 'ru-es', 'fr-ru', 'ru-fr']);
  const OPUS_ROMANCE = ['fr', 'es', 'it', 'pt'];
  const OPUS_MUL = { ar: 'ara', tr: 'tur', pl: 'pol', fa: 'pes', ur: 'urd', bn: 'ben', th: 'tha', ja: 'jpn', zh: 'zho', hi: 'hin', id: 'ind', vi: 'vie', pt: 'por' };
  SIZES.opus = 110;
  // One step from a to b: { model, tag } or null
  function opusStep(a, b) {
    if (OPUS.has(a + '-' + b)) return { model: 'Xenova/opus-mt-' + a + '-' + b, tag: '' };
    if (b === 'en') return { model: OPUS_ROMANCE.includes(a) ? 'Xenova/opus-mt-ROMANCE-en' : 'Xenova/opus-mt-mul-en', tag: '' };
    if (a !== 'en') return null;
    if (b === 'pt') return { model: 'Xenova/opus-mt-en-ROMANCE', tag: '>>pt<< ' };
    if (OPUS_MUL[b]) return { model: 'Xenova/opus-mt-en-mul', tag: '>>' + OPUS_MUL[b] + '<< ' };
    return null; // no small model into this language (Korean)
  }
  // The steps from one language to another, or null where no small model goes there
  function opusPlan(from, to) {
    const one = opusStep(from, to);
    if (one) return [one];
    if (from === 'en' || to === 'en') return null;
    const a = opusStep(from, 'en'), b = opusStep('en', to);
    return a && b ? [a, b] : null;
  }
  async function opusTranslator(from, to, onLoad) {
    const plan = opusPlan(from, to);
    if (!plan) return null;
    const steps = [];
    for (let i = 0; i < plan.length; i++) {
      // Two downloads: the first is the first half of the bar
      const part = (frac, total) => onLoad((i + frac) / plan.length, total * plan.length);
      steps.push({ T: await pipe('translation', plan[i].model, { dtype: 'q8' }, part), tag: plan[i].tag });
    }
    return async (text) => {
      let out = text;
      for (const { T, tag } of steps) {
        const r = await T(tag + out, { max_length: 512 });
        out = (Array.isArray(r) ? r[0] : r)?.translation_text || '';
        if (!out) break;
      }
      return out;
    };
  }
  // Camera translate (super4.js, 2026-12-15): text -> text from one language to another, or null where this device
  // has no translator. onLoad(frac, total) while the model downloads.
  async function textTranslator(from, to, onLoad = () => {}) {
    if (from === to) return async (text) => text;
    try {
      if (window.Translator?.availability && (await window.Translator.availability({ sourceLanguage: from, targetLanguage: to })) !== 'unavailable') {
        const tr = await window.Translator.create({ sourceLanguage: from, targetLanguage: to, monitor: (m) => m.addEventListener('downloadprogress', (e) => onLoad(e.loaded, 0)) });
        return (text) => tr.translate(text);
      }
    } catch {}
    if (!able()) return null;
    if (isPhone) return opusTranslator(from, to, onLoad);
    const T = await pipe('translation', MODELS.m2m, { dtype: 'q8' }, onLoad);
    return async (text) => {
      const r = await T(text, { src_lang: from, tgt_lang: to, max_length: 512 });
      return (Array.isArray(r) ? r[0] : r)?.translation_text || '';
    };
  }
  let trResult = null; // { name, lang, pages: [{ page, text }] }
  function trHtml(r) {
    const dir = ['ar', 'ur', 'fa'].includes(r.lang) ? 'rtl' : 'ltr';
    const body = r.pages.map((p) => `<section>${p.page ? `<h2>${esc(t('Page {n}', { n: p.page }))}</h2>` : ''}${p.text.split('\n').map((l) => `<p>${esc(l)}</p>`).join('')}</section>`).join('');
    return `<!doctype html><html lang="${r.lang}" dir="${dir}"><meta charset="utf-8"><title>${esc(r.name)}</title>`
      + '<style>body{font:16px/1.6 system-ui,sans-serif;max-width:760px;margin:24px auto;padding:0 20px;color:#222}h1{font-size:20px}h2{font-size:14px;color:#777;border-top:1px solid #ddd;padding-top:12px;margin-top:28px}p{margin:0 0 .6em;min-height:.6em}@media print{section{break-before:page}section:first-of-type{break-before:auto}}</style>'
      + `<h1>${esc(r.name)}</h1>${body}</html>`;
  }
  function openTranslate(file = null) {
    if (!able() && !window.Translator) return toast(t('This browser can\'t run the AI here. Try Chrome, Edge or Firefox.'));
    const dlg = makeDialog('dlg-aitrans', t('Translate a file (AI on this device)'));
    const here = (window.I18N?.lang || document.documentElement.lang || 'en').slice(0, 2);
    if (!$('.ai-file', dlg)) {
      const opts = (sel) => Object.entries(LANG_NAMES).map(([k, v]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${esc(v)}</option>`).join('');
      dlg.insertAdjacentHTML('beforeend', `
        <p class="muted small">${esc(t('A PDF, Word file, text or photo in your language, page by page, made by AI on this device. The file is never uploaded. Where the browser has no translator of its own, a translation model is downloaded once (about {size}, computers only).', { size: formatSize(SIZES.m2m * 1048576) }))}</p>
        <div class="ai-file"><button type="button" class="btn ghost" data-act="pick">${esc(t('Choose a file'))}</button><b></b></div>
        <div class="row"><label class="small">${esc(t('From'))} <select class="tr-from"><option value="">${esc(t('Find out by itself'))}</option>${opts('')}</select></label>
          <label class="small">${esc(t('To'))} <select class="tr-to">${opts(TR_LANGS[here] ? here : 'en')}</select></label></div>
        <div class="row"><button type="button" class="btn" data-act="go" disabled>${esc(t('Translate'))}</button></div>
        <div class="ai-bar" hidden><span></span></div>
        <p class="small ai-state" role="status"></p>
        <div class="ai-out" aria-live="polite" hidden></div>
        <div class="row tr-done" hidden><button type="button" class="btn" data-act="save">${esc(t('Save'))}</button><button type="button" class="btn ghost" data-act="print">${esc(t('Save as PDF'))}</button><button type="button" class="btn ghost" data-act="copy">${esc(t('Copy'))}</button></div>
        <p class="muted small">${esc(t('AI can be wrong: check what matters in the file itself.'))}</p>
        <div class="row"><button type="button" class="btn ghost" data-act="close">${esc(t('Close'))}</button></div>`);
      let src = null;
      let busy = false;
      const setFile = (f) => {
        if (!f) return;
        if (f.size > 100 * 1048576) return toast(t('This file is too large (up to {size}).', { size: formatSize(100 * 1048576) }));
        src = f;
        $('.ai-file b', dlg).textContent = f.name;
        $('[data-act=go]', dlg).disabled = false;
        $('.tr-done', dlg).hidden = true;
        $('.ai-out', dlg).hidden = true;
        say(dlg, '');
      };
      dlg._setFile = setFile;
      dlg.addEventListener('click', async (e) => {
        const act = e.target.closest('button[data-act]')?.dataset.act;
        if (act === 'close') dlg.close();
        else if (act === 'pick') setFile(await pickFile(ASK_ACCEPT));
        else if (act === 'go' && src && !busy) {
          busy = true;
          e.target.disabled = true;
          const out = $('.ai-out', dlg);
          try {
            const pages = (await textOf(src, (x) => say(dlg, x))).filter((p) => p.text.trim());
            if (!pages.length) throw Object.assign(new Error(t('No text found in {name}.', { name: src.name })), { mine: true });
            const to = $('.tr-to', dlg).value;
            const from = $('.tr-from', dlg).value || await detectLang(pages.map((p) => p.text).join(' '));
            if (from === to) throw Object.assign(new Error(t('This file is already in that language.')), { mine: true });
            say(dlg, t('Getting the translator ready…'));
            const tr = await translator(dlg, from, to);
            if (!tr) throw Object.assign(new Error(t('This phone has no translator of its own. Try it on a computer, or in Chrome.')), { mine: true });
            bar(dlg, null);
            out.hidden = false;
            out.textContent = '';
            const done = [];
            const all = pages.reduce((n, p) => n + chunks(p.text).length, 0);
            let k = 0;
            for (const p of pages) {
              const lines = [];
              for (const c of chunks(p.text)) {
                k++;
                say(dlg, t('Translating… {pct}%', { pct: Math.round((k / all) * 100) }));
                lines.push(c ? await tr(c) : '');
              }
              done.push({ page: p.page, text: lines.join('\n') });
              out.textContent += (p.page ? `— ${t('Page {n}', { n: p.page })} —\n` : '') + lines.join('\n') + '\n\n';
            }
            trResult = { name: src.name.replace(/\.[^.]+$/, '') + ` (${LANG_NAMES[to]})`, lang: to, pages: done };
            out.dir = ['ar', 'ur', 'fa'].includes(to) ? 'rtl' : 'ltr';
            say(dlg, t('Done.'));
            $('.tr-done', dlg).hidden = false;
            wsSend({ type: 'stat', kind: 'aitrans' });
          } catch (err) {
            say(dlg, err.mine ? err.message : t('Something went wrong. Try again.'));
            if (!err.mine) window.omniReport?.('ai', 'Translate failed: ' + (err?.message || err?.name || 'unknown'));
          } finally {
            busy = false;
            bar(dlg, null);
            e.target.disabled = false;
          }
        } else if (act === 'save' && trResult) saveText(trHtml(trResult), trResult.name + '.html', 'text/html');
        else if (act === 'print' && trResult) {
          const f = document.createElement('iframe');
          f.style.cssText = 'position:fixed;width:0;height:0;border:0';
          document.body.appendChild(f);
          f.contentDocument.open();
          f.contentDocument.write(trHtml(trResult));
          f.contentDocument.close();
          toast(t('Choose “Save as PDF” in the print window'), 6000);
          setTimeout(() => { f.contentWindow.print(); setTimeout(() => f.remove(), 60000); }, 300);
        } else if (act === 'copy' && trResult) {
          navigator.clipboard?.writeText(trResult.pages.map((p) => p.text).join('\n\n')).then(() => toast(t('Copied to clipboard')), () => toast(t('Could not copy')));
        }
      });
    }
    if (!dlg.open) dlg.showModal();
    if (file) dlg._setFile(file);
  }

  // ======================= Subtitles =======================
  const AV_ACCEPT = 'video/*,audio/*,.mp4,.m4v,.mov,.webm,.mkv,.mp3,.m4a,.wav,.ogg,.opus,.flac';
  let subFile = null;
  let subResult = null; // { srt, text, name }
  // The sound of a video or recording, as 16 kHz mono (what Whisper listens to)
  async function audioOf(f) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx({ sampleRate: 16000 });
    try {
      const buf = await ctx.decodeAudioData(await f.arrayBuffer());
      const n = buf.length;
      const out = new Float32Array(n);
      for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) out[i] += d[i] / buf.numberOfChannels; }
      return out;
    } catch {
      throw new Error(t('No sound could be read from {name}.', { name: f.name }));
    } finally { ctx.close?.(); }
  }
  // Cut the sound in pieces of up to 30 s, at the quietest moment of their last 6 s (so words aren't cut)
  function pieces(audio, rate = 16000) {
    const out = [];
    let at = 0;
    const max = 30 * rate, look = 6 * rate, frame = rate / 10;
    while (at < audio.length) {
      let end = Math.min(audio.length, at + max);
      if (end < audio.length) {
        let best = end, low = Infinity;
        for (let s = end - look; s + frame <= end; s += frame / 2) {
          let e = 0;
          for (let i = s; i < s + frame; i += 4) e += audio[i] * audio[i];
          if (e < low) { low = e; best = s + frame / 2; }
        }
        end = Math.floor(best);
      }
      out.push([at, end]);
      at = end;
    }
    return out;
  }
  const stamp = (sec) => {
    const ms = Math.max(0, Math.round(sec * 1000));
    const h = Math.floor(ms / 3600000), m = Math.floor(ms % 3600000 / 60000), s = Math.floor(ms % 60000 / 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
  };
  function toSrt(cues) {
    return cues.map((c, i) => `${i + 1}\n${stamp(c.from)} --> ${stamp(c.to)}\n${c.text}\n`).join('\n');
  }
  // Long lines are split so a cue is at most about 84 letters (two lines)
  function cuesOf(chunks) {
    const out = [];
    for (const c of chunks) {
      const text = String(c.text || '').trim();
      if (!text || /^\[.*\]$/.test(text)) continue;
      const [a, b] = c.timestamp;
      const parts = text.length > 84 ? text.match(/.{1,84}(\s|$)/g).map((x) => x.trim()).filter(Boolean) : [text];
      const len = Math.max(0.5, (b ?? a + 3) - a);
      parts.forEach((p, i) => out.push({ from: a + len * i / parts.length, to: a + len * (i + 1) / parts.length, text: p.length > 42 ? p.replace(/^(.{20,42})\s/, '$1\n') : p }));
    }
    return out;
  }
  async function subtitles(f, opts = {}, onStep = () => {}, onLoad = () => {}) {
    const size = opts.size || 'base';
    const asr = await pipe('automatic-speech-recognition', MODELS.whisper[size] || MODELS.whisper.base, {}, onLoad);
    onStep(t('Reading the sound…'), 0);
    const audio = await audioOf(f);
    const list = pieces(audio);
    const chunks = [];
    for (const [n, [a, b]] of list.entries()) {
      onStep(t('Listening… {n}%', { n: Math.floor(n / list.length * 100) }), n / list.length);
      const r = await asr(audio.subarray(a, b), { return_timestamps: true, task: opts.translate ? 'translate' : 'transcribe', ...(opts.lang ? { language: opts.lang } : {}) });
      const off = a / 16000;
      for (const c of r.chunks || [{ text: r.text, timestamp: [0, (b - a) / 16000] }]) {
        const [x, y] = c.timestamp || [0, null];
        chunks.push({ text: c.text, timestamp: [off + (x || 0), y == null ? off + (b - a) / 16000 : off + y] });
      }
    }
    const cues = cuesOf(chunks);
    return { srt: toSrt(cues), text: cues.map((c) => c.text.replace(/\n/g, ' ')).join(' ').replace(/\s+/g, ' ').trim(), cues };
  }
  function openSubs(file = null) {
    if (!able() || !window.AudioContext && !window.webkitAudioContext) return toast(t('This browser can\'t run the AI here. Try Chrome, Edge or Firefox.'));
    const dlg = makeDialog('dlg-aisubs', t('Make subtitles (AI on this device)'));
    if (!$('.ai-file', dlg)) {
      const LANGS = { '': t('Find the language by itself'), en: 'English', ar: 'العربية', fr: 'Français', es: 'Español', de: 'Deutsch', tr: 'Türkçe', pt: 'Português', it: 'Italiano', ru: 'Русский',
        hi: 'हिन्दी', ur: 'اردو', fa: 'فارسی', bn: 'বাংলা', id: 'Bahasa Indonesia', vi: 'Tiếng Việt', th: 'ไทย', pl: 'Polski', ja: '日本語', ko: '한국어', zh: '中文' };
      dlg.insertAdjacentHTML('beforeend', `
        <p class="muted small">${esc(t('Turns what is said in a video or recording into subtitles (.srt) and text, with AI on this device. Nothing is uploaded. The first time, the AI model is downloaded once.'))}</p>
        <div class="ai-file"><button type="button" class="btn ghost" data-act="pick">${esc(t('Choose a video or sound'))}</button><b></b></div>
        <div class="ai-opts">
          <select class="ai-lang" aria-label="${esc(t('Language spoken'))}">${Object.entries(LANGS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select>
          <select class="ai-size" aria-label="${esc(t('Quality'))}">
            <option value="tiny">${esc(t('Fast (about {size})', { size: formatSize(SIZES.tiny * 1048576) }))}</option>
            <option value="base" selected>${esc(t('Good (about {size})', { size: formatSize(SIZES.base * 1048576) }))}</option>
            <option value="small">${esc(t('Best, slower (about {size})', { size: formatSize(SIZES.small * 1048576) }))}</option>
          </select>
          <label><input type="checkbox" class="ai-tr"> <span>${esc(t('Translate to English'))}</span></label>
        </div>
        <div class="row"><button type="button" class="btn" data-act="go" disabled>${esc(t('Make subtitles'))}</button></div>
        <div class="ai-bar" hidden><span></span></div>
        <p class="small ai-state" role="status"></p>
        <div class="ai-out" hidden></div>
        <div class="row ai-done" hidden><button type="button" class="btn" data-act="srt">${esc(t('Save the subtitles (.srt)'))}</button><button type="button" class="btn ghost" data-act="txt">${esc(t('Save the text'))}</button><button type="button" class="btn ghost" data-act="copy">${esc(t('Copy'))}</button></div>
        <div class="row"><button type="button" class="btn ghost" data-act="close">${esc(t('Close'))}</button></div>`);
      const lang = (window.I18N?.lang || document.documentElement.lang || '').slice(0, 2);
      if (LANGS[lang] && lang !== 'en') $('.ai-lang', dlg).value = '';
      let busy = false;
      dlg.addEventListener('click', async (e) => {
        const act = e.target.closest('button[data-act]')?.dataset.act;
        if (act === 'close') dlg.close();
        else if (act === 'pick') setSubFile(dlg, await pickFile(AV_ACCEPT));
        else if (act === 'go' && subFile && !busy) {
          busy = true;
          $('[data-act=go]', dlg).disabled = true;
          $('.ai-done', dlg).hidden = true;
          $('.ai-out', dlg).hidden = true;
          try {
            const r = await subtitles(subFile, { lang: $('.ai-lang', dlg).value, size: $('.ai-size', dlg).value, translate: $('.ai-tr', dlg).checked },
              (text, frac) => { say(dlg, text); bar(dlg, frac); }, loadingSay(dlg));
            if (!r.cues.length) throw new Error(t('No speech found in {name}.', { name: subFile.name }));
            subResult = { ...r, name: subFile.name.replace(/\.[^.]+$/, '') || 'subtitles' };
            $('.ai-out', dlg).textContent = r.text;
            $('.ai-out', dlg).hidden = false;
            $('.ai-done', dlg).hidden = false;
            say(dlg, '✓ ' + t('Done: {n} subtitles. Save the .srt next to the video with the same name, and it plays with it.', { n: r.cues.length }));
            wsSend({ type: 'stat', kind: 'aisubs' });
          } catch (err) {
            say(dlg, err.message || t('Something went wrong. Try again.'));
            window.omniReport?.('ai', 'Subtitles failed: ' + (err?.message || err?.name || 'unknown'));
          } finally {
            busy = false;
            bar(dlg, null);
            $('[data-act=go]', dlg).disabled = !subFile;
          }
        } else if (act === 'srt' && subResult) saveText('﻿' + subResult.srt, subResult.name + '.srt', 'application/x-subrip');
        else if (act === 'txt' && subResult) saveText(subResult.text, subResult.name + '.txt');
        else if (act === 'copy' && subResult) navigator.clipboard?.writeText(subResult.text).then(() => toast(t('Copied to clipboard')), () => toast(t('Could not copy')));
      });
    }
    if (!dlg.open) dlg.showModal();
    if (file) setSubFile(dlg, file);
  }
  function setSubFile(dlg, f) {
    if (!f) return;
    if (f.size > 1024 * 1048576) return toast(t('This file is too large (up to {size}).', { size: formatSize(1024 * 1048576) }));
    subFile = f;
    subResult = null;
    $('.ai-file b', dlg).textContent = `${f.name} · ${formatSize(f.size)}`;
    $('[data-act=go]', dlg).disabled = false;
    $('.ai-done', dlg).hidden = true;
    $('.ai-out', dlg).hidden = true;
    say(dlg, '');
  }

  // ======================= Find a photo by describing it =======================
  // What CLIP sees in each received photo: a list of 512 numbers, kept in IndexedDB ("omnibeam-ai", store "clip")
  const DB = { db: null };
  function idb() {
    if (DB.db) return DB.db;
    DB.db = new Promise((resolve, reject) => {
      const r = indexedDB.open('omnibeam-ai', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('clip');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    DB.db.catch(() => { DB.db = null; });
    return DB.db;
  }
  async function idbGet(keys) {
    const db = await idb();
    return new Promise((resolve) => {
      const out = new Map();
      const tx = db.transaction('clip');
      const st = tx.objectStore('clip');
      for (const k of keys) { const r = st.get(k); r.onsuccess = () => { if (r.result) out.set(k, r.result); }; }
      tx.oncomplete = () => resolve(out);
      tx.onerror = () => resolve(out);
    });
  }
  async function idbPut(key, value) {
    const db = await idb();
    return new Promise((resolve) => {
      const tx = db.transaction('clip', 'readwrite');
      tx.objectStore('clip').put(value, key);
      tx.oncomplete = resolve;
      tx.onerror = resolve;
    });
  }
  let clipParts = null;
  async function clipModel(onLoad) {
    if (!clipParts) {
      clipParts = (async () => {
        const T = await lib();
        const track = progressOf(onLoad);
        const o = { progress_callback: track };
        const [tok, proc, text, vision] = await Promise.all([
          T.AutoTokenizer.from_pretrained(MODELS.clip, o), T.AutoProcessor.from_pretrained(MODELS.clip, o),
          T.CLIPTextModelWithProjection.from_pretrained(MODELS.clip, o), T.CLIPVisionModelWithProjection.from_pretrained(MODELS.clip, o),
        ]);
        return { T, tok, proc, text, vision };
      })();
      clipParts.catch(() => { clipParts = null; });
    }
    return clipParts;
  }
  const norm = (v) => { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; return Float32Array.from(v, (x) => x / s); };
  const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
  const photoOk = (f) => !!f.id && (f.size || 0) <= 30 * 1048576 && (/^image\/(jpeg|png|webp|bmp|gif|avif)$/.test(f.mime || '') || /\.(jpe?g|png|webp|bmp|gif|avif)$/i.test(f.name || ''));
  // Learn what is in the photos not seen yet (onStep(done, all)); returns Map id -> vector
  async function indexPhotos(items, onStep, onLoad) {
    const photos = items.filter(photoOk);
    const have = await idbGet(photos.map((f) => f.id));
    const todo = photos.filter((f) => !have.has(f.id));
    if (todo.length) {
      const m = await clipModel(onLoad);
      for (const [n, f] of todo.entries()) {
        onStep(n, todo.length);
        try {
          const blob = f.blob || await History.blobOf(f);
          if (!blob) continue;
          const img = await m.T.RawImage.fromBlob(blob);
          const inputs = await m.proc(img);
          const { image_embeds: e } = await m.vision(inputs);
          const v = norm(e.data);
          have.set(f.id, v);
          await idbPut(f.id, v);
        } catch {}
      }
      onStep(todo.length, todo.length);
    }
    return { photos, vecs: have };
  }
  async function findPhotos(query, items, onStep = () => {}, onLoad = () => {}) {
    const { photos, vecs } = await indexPhotos(items, onStep, onLoad);
    const m = await clipModel(onLoad);
    const tokens = m.tok([`a photo of ${query}`], { padding: true, truncation: true });
    const { text_embeds: e } = await m.text(tokens);
    const q = norm(e.data);
    const scored = photos.filter((f) => vecs.has(f.id)).map((f) => ({ f, s: dot(q, vecs.get(f.id)) })).sort((a, b) => b.s - a.s);
    const best = scored.length ? scored[0].s : 0;
    return scored.filter((x, i) => i < 4 || (x.s > 0.18 && x.s > best - 0.06)).slice(0, 24);
  }
  function openPhotoFind() {
    if (!able() || !window.indexedDB) return toast(t('This browser can\'t run the AI here. Try Chrome, Edge or Firefox.'));
    const dlg = makeDialog('dlg-aiphoto', t('Find a photo by describing it'));
    if (!$('.ai-q', dlg)) {
      dlg.insertAdjacentHTML('beforeend', `
        <p class="muted small">${esc(t('Describe the photo you want, like “dog on the beach” or “receipt from a restaurant”. AI on this device looks at your received photos; nothing is uploaded. The first time, the AI model (about {size}) is downloaded once.', { size: formatSize(SIZES.clip * 1048576) }))}</p>
        <p class="muted small ai-en" hidden>${esc(t('Describe it in English for the best results.'))}</p>
        <div class="ai-q"><input type="search" maxlength="120" enterkeyhint="search" placeholder="${esc(t('dog on the beach'))}" aria-label="${esc(t('Describe the photo'))}"><button type="button" class="btn" data-act="find">${esc(t('Find'))}</button></div>
        <div class="ai-bar" hidden><span></span></div>
        <p class="small ai-state" role="status"></p>
        <div class="ai-grid"></div>
        <div class="row"><button type="button" class="btn ghost" data-act="close">${esc(t('Close'))}</button></div>`);
      $('.ai-en', dlg).hidden = (window.I18N?.lang || 'en') === 'en';
      let busy = false;
      const urls = [];
      const find = async () => {
        const q = $('.ai-q input', dlg).value.trim();
        if (!q) return $('.ai-q input', dlg).focus();
        if (busy) return;
        busy = true;
        $('[data-act=find]', dlg).disabled = true;
        const grid = $('.ai-grid', dlg);
        try {
          const found = await findPhotos(q, History.items, (n, all) => { if (n < all) { bar(dlg, n / all); say(dlg, t('Looking at your photos… {n} of {all}', { n: n + 1, all })); } }, loadingSay(dlg));
          bar(dlg, null);
          for (const u of urls.splice(0)) URL.revokeObjectURL(u);
          grid.textContent = '';
          if (!found.length) { say(dlg, t('No received photos to look at yet.')); return; }
          say(dlg, t('Best matches first:'));
          const media = found.map(({ f }) => ({ name: f.name, mime: f.mime, size: f.size, blob: f.blob, load: () => History.blobOf(f) }));
          for (const [i, { f }] of found.entries()) {
            const b = document.createElement('button');
            b.type = 'button';
            b.title = f.name;
            b.setAttribute('aria-label', f.name);
            const img = document.createElement('img');
            img.alt = '';
            img.loading = 'lazy';
            b.appendChild(img);
            grid.appendChild(b);
            (f.blob ? Promise.resolve(f.blob) : History.blobOf(f)).then((blob) => { if (blob) { const u = URL.createObjectURL(blob); urls.push(u); img.src = u; } }).catch(() => {});
            b.onclick = () => Gallery.view(media, i);
          }
          wsSend({ type: 'stat', kind: 'aiphoto' });
        } catch (err) {
          say(dlg, t('Something went wrong. Try again.'));
          window.omniReport?.('ai', 'Photo search failed: ' + (err?.message || err?.name || 'unknown'));
        } finally {
          busy = false;
          bar(dlg, null);
          $('[data-act=find]', dlg).disabled = false;
        }
      };
      dlg.addEventListener('click', (e) => {
        const act = e.target.closest('button[data-act]')?.dataset.act;
        if (act === 'close') dlg.close();
        else if (act === 'find') find();
      });
      $('.ai-q input', dlg).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); find(); } });
    }
    if (!dlg.open) dlg.showModal();
    $('.ai-q input', dlg).focus();
  }

  window.Ai = { textTranslator, opusPlan, able, gpu, openAsk, openSubs, openPhotoFind, openTranslate, chunks, scriptLang, subtitles, findPhotos, rank, passages, plainSummary, toSrt, cuesOf, pieces, textOf, lib };
})();
