<script lang="ts">
  import { tick, createEventDispatcher } from 'svelte';
  import * as pdfjsLib from 'pdfjs-dist';
  import 'pdfjs-dist/web/pdf_viewer.css';
  import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

  pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

  export let pdfData: Uint8Array | undefined = undefined;
  const dispatch = createEventDispatcher<{ sourcejump: { page: number; x: number; y: number } }>();

  let container: HTMLDivElement;
  let pageCount = 1;
  let pendingFraction = -1;
  let pendingSourceText = '';
  let scale = 1;
  let pdfDoc: any = null;
  let rendering = false;
  let userZoomed = false;

  let pageTextCache: Array<{
    text: string;
    items: Array<{ str: string; transform: number[] }>;
    viewportHeight: number;
  } | undefined> = [];

  // lazy rendering state: pages are rasterized only when they come near the
  // viewport, a bumped token invalidates everything in flight
  let renderToken = 0;
  let renderedPages = new Set<number>();
  let observer: IntersectionObserver | null = null;

  function makeLinkService(doc: any) {
    return {
      externalLinkEnabled: true,
      get pagesCount() { return doc.numPages; },
      get page() { return 1; },
      set page(_: number) {},
      get rotation() { return 0; },
      set rotation(_: number) {},
      get isInPresentationMode() { return false; },
      async goToDestination(dest: any) {
        const resolved = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
        if (!resolved) return;
        const ref = resolved[0];
        const idx = await doc.getPageIndex(ref);
        scrollToPage(idx + 1);
      },
      goToPage(val: number) { scrollToPage(val); },
      addLinkAttributes(link: HTMLAnchorElement, url: string, newWindow?: boolean) {
        link.href = url;
        link.rel = 'noopener noreferrer';
        link.target = newWindow ? '_blank' : '_blank';
      },
      getDestinationHash(dest: any) { return '#'; },
      getAnchorUrl(hash: string) { return '#'; },
      setHash(_: string) {},
      executeNamedAction(_: string) {},
      executeSetOCGState(_: any) {}
    };
  }

  $: if (pdfData) {
    handleNewPdf(pdfData);
  }

  async function handleNewPdf(data: Uint8Array) {
    if (rendering) return;
    rendering = true;

    try {
      const targetFraction = pendingFraction >= 0 ? pendingFraction : -1;
      const targetSourceText = pendingSourceText;
      pendingFraction = -1;
      pendingSourceText = '';

      const doc = await pdfjsLib.getDocument({ data: data.slice() }).promise;
      const oldDoc = pdfDoc;
      pdfDoc = doc;
      pageCount = doc.numPages;

      await tick();
      if (!container) { rendering = false; return; }

      await buildPages(doc);
      if (oldDoc) oldDoc.destroy().catch(() => {});

      if (targetSourceText) {
        // the search needs the text of every page
        await fillTextCache(doc, renderToken);
        scrollToSourceText(targetSourceText, targetFraction >= 0 ? targetFraction : 0);
      } else if (targetFraction >= 0) {
        scrollToFractionImpl(targetFraction);
        void fillTextCache(doc, renderToken);
      } else {
        void fillTextCache(doc, renderToken);
      }
    } catch (err) {
      console.error('[PDF] error:', err);
    } finally {
      rendering = false;
    }
  }

  // create placeholders for all pages, rasterize only what scrolls into view
  async function buildPages(doc: any) {
    const token = ++renderToken;
    observer?.disconnect();
    container.innerHTML = '';
    renderedPages = new Set();
    pageTextCache = new Array(doc.numPages);

    const page1 = await doc.getPage(1);
    const baseVp = page1.getViewport({ scale: 1 });
    const fitScale = (container.clientWidth - 32) / baseVp.width;
    if (!userZoomed) scale = Math.max(0.3, fitScale);
    const vp = page1.getViewport({ scale });

    observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const num = Number((entry.target as HTMLElement).dataset.page);
        observer?.unobserve(entry.target);
        void renderPage(doc, num, token);
      }
    }, { root: container, rootMargin: '1000px 0px' });

    for (let i = 1; i <= doc.numPages; i++) {
      const pageDiv = document.createElement('div');
      pageDiv.dataset.page = String(i);
      pageDiv.style.cssText = `width:${vp.width}px;height:${vp.height}px;position:relative;background:white;margin-bottom:8px;box-shadow:0 2px 8px rgba(0,0,0,0.3);flex-shrink:0;--scale-factor:${scale};`;
      container.appendChild(pageDiv);
      observer.observe(pageDiv);
    }

    // first page right away so the preview never shows a blank sheet
    await renderPage(doc, 1, token);
  }

  async function renderPage(doc: any, num: number, token: number) {
    if (token !== renderToken || renderedPages.has(num)) return;
    renderedPages.add(num);

    const pageDiv = container?.querySelector(`[data-page="${num}"]`) as HTMLElement | null;
    if (!pageDiv) return;

    try {
      const dpr = window.devicePixelRatio || 1;
      const page = await doc.getPage(num);
      if (token !== renderToken) return;
      const viewport = page.getViewport({ scale });

      // placeholders assume the size of page 1, fix up if this page differs
      pageDiv.style.width = `${viewport.width}px`;
      pageDiv.style.height = `${viewport.height}px`;

      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.cssText = `width:${viewport.width}px;height:${viewport.height}px;display:block;`;
      pageDiv.appendChild(canvas);

      const textDiv = document.createElement('div');
      textDiv.className = 'textLayer';
      pageDiv.appendChild(textDiv);

      const ctx = canvas.getContext('2d')!;
      ctx.scale(dpr, dpr);
      await page.render({ canvasContext: ctx, viewport }).promise;

      const textContent = await page.getTextContent();
      if (token !== renderToken) return;
      const tl = new pdfjsLib.TextLayer({
        textContentSource: textContent,
        container: textDiv,
        viewport
      });
      await tl.render();

      const annotations = await page.getAnnotations();
      if (annotations.length > 0 && token === renderToken) {
        const annotDiv = document.createElement('div');
        annotDiv.className = 'annotationLayer';
        pageDiv.appendChild(annotDiv);
        // pdf.js wants the editor and accessibility hooks named even when
        // they are not used, the links are all this layer is here for
        const al = new pdfjsLib.AnnotationLayer({
          div: annotDiv,
          page,
          viewport,
          accessibilityManager: null,
          annotationCanvasMap: null,
          annotationEditorUIManager: null,
          structTreeLayer: null
        });
        await al.render({ annotations, linkService: makeLinkService(doc), viewport, div: annotDiv, page, renderForms: false });
      }

      cacheTextEntry(num, textContent, viewport.height);
    } catch { /* document was replaced mid-render */ }
  }

  function cacheTextEntry(num: number, textContent: any, viewportHeight: number) {
    pageTextCache[num - 1] = {
      text: textContent.items.map((it: any) => it.str || '').join(' '),
      items: textContent.items.filter((it: any) => it.str && it.transform),
      viewportHeight
    };
  }

  // text extraction is cheap compared to rasterizing, fill it for all pages
  // so scroll-to-source can search the whole document
  async function fillTextCache(doc: any, token: number) {
    for (let i = 1; i <= doc.numPages; i++) {
      if (token !== renderToken) return;
      if (pageTextCache[i - 1]) continue;
      try {
        const page = await doc.getPage(i);
        const textContent = await page.getTextContent();
        if (token !== renderToken) return;
        cacheTextEntry(i, textContent, page.getViewport({ scale }).height);
      } catch { return; /* document was replaced mid-fill */ }
    }
  }

  // scroll to a fraction (0-1) of the document with sub-page precision
  function scrollToFractionImpl(fraction: number) {
    if (!container || pageCount === 0) return;
    const exactPage = 1 + fraction * (pageCount - 1);
    const pageNum = Math.max(1, Math.min(Math.floor(exactPage), pageCount));
    const withinPage = exactPage - pageNum;

    const pageEl = container.querySelector(`[data-page="${pageNum}"]`) as HTMLElement;
    if (!pageEl) return;
    container.scrollTop = Math.max(0, pageEl.offsetTop + withinPage * pageEl.offsetHeight - 40);
  }

  // search for source text in the pdf and scroll to match position
  export function scrollToSourceText(sourceText: string, hintFraction: number) {
    if (!container || pageTextCache.length === 0) {
      scrollToFractionImpl(hintFraction);
      return;
    }

    // strip latex commands and extract plain words
    const plain = sourceText
      .replace(/\\[a-zA-Z]+\*?(\[[^\]]*\])*(\{[^}]*\})?/g, (m) => {
        const inner = m.match(/\{([^}]*)\}$/);
        return inner ? inner[1] : '';
      })
      .replace(/[{}\\$%&~^_#]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    const words = plain.split(' ').filter(w => w.length >= 2);
    if (words.length < 2) {
      scrollToFractionImpl(hintFraction);
      return;
    }

    // try progressively shorter phrases until we find a match
    const hintPage = Math.max(1, Math.round(hintFraction * pageCount));

    for (let len = Math.min(words.length, 6); len >= 2; len--) {
      for (let start = 0; start <= words.length - len; start++) {
        const phrase = words.slice(start, start + len).join(' ').toLowerCase();
        if (phrase.length < 5) continue;

        const result = findPhraseInPages(phrase, hintPage);
        if (result) {
          scrollToPagePosition(result.page, result.yFromTop);
          return;
        }
      }
    }

    scrollToFractionImpl(hintFraction);
  }

  // find a phrase in the cached page texts, returns page (1-based) and y position
  function findPhraseInPages(phrase: string, hintPage: number): { page: number; yFromTop: number } | null {
    const order = Array.from({ length: pageCount }, (_, i) => i + 1)
      .sort((a, b) => Math.abs(a - hintPage) - Math.abs(b - hintPage));

    for (const pageNum of order) {
      const cached = pageTextCache[pageNum - 1];
      if (!cached) continue;

      const pageTextLower = cached.text.toLowerCase();
      const idx = pageTextLower.indexOf(phrase);
      if (idx < 0) continue;

      let cumLen = 0;
      for (const item of cached.items) {
        const itemLen = (item.str || '').length;
        if (cumLen + itemLen >= idx && item.transform) {
          const pdfY = item.transform[5];
          const yFromTop = cached.viewportHeight - pdfY * scale;
          return { page: pageNum, yFromTop: Math.max(0, yFromTop) };
        }
        cumLen += itemLen + 1;
      }

      return { page: pageNum, yFromTop: 0 };
    }
    return null;
  }

  function scrollToPagePosition(pageNum: number, yFromTop: number) {
    if (!container) return;
    const pageEl = container.querySelector(`[data-page="${pageNum}"]`) as HTMLElement;
    if (!pageEl) return;
    container.scrollTop = Math.max(0, pageEl.offsetTop + yFromTop - 50);
  }

  function handleWheel(e: WheelEvent) {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY > 0 ? -0.15 : 0.15;
      const newScale = Math.max(0.5, Math.min(4, scale + delta));
      if (newScale !== scale) {
        scale = newScale;
        userZoomed = true;
        if (pdfDoc && !rendering) rerender();
      }
    }
  }

  async function rerender() {
    if (!pdfDoc || rendering) return;
    rendering = true;
    try {
      const savedScroll = container ? container.scrollTop / container.scrollHeight : 0;
      await buildPages(pdfDoc);
      if (container) container.scrollTop = savedScroll * container.scrollHeight;
      void fillTextCache(pdfDoc, renderToken);
    } finally {
      rendering = false;
    }
  }

  export function setPageCount(n: number) { if (n > 0) pageCount = n; }
  export function setScrollTarget(fraction: number, sourceText?: string) {
    pendingFraction = Math.max(0, Math.min(1, fraction));
    pendingSourceText = sourceText || '';
  }
  export function scrollToPage(pageNum: number) {
    const p = Math.max(1, Math.min(pageNum, pageCount));
    scrollToPagePosition(p, 0);
  }
  export function scrollToFraction(fraction: number) {
    scrollToFractionImpl(Math.max(0, Math.min(1, fraction)));
  }
  export function getPageCount(): number { return pageCount; }

  // ---- jumping between source and pdf: word level marks ----
  // the cached text items cut into words, with where each word sits on the
  // page (pdf points, y measured down from the top, baseline of the word)
  interface Tok { norm: string; raw: string; x0: number; x1: number; base: number; size: number }
  const tokCache = new Map<number, Tok[]>();
  let tokCacheDoc: any = null;

  const normWord = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

  async function tokensFor(page: number): Promise<Tok[]> {
    if (!pdfDoc) return [];
    if (tokCacheDoc !== pdfDoc) { tokCache.clear(); tokCacheDoc = pdfDoc; }
    const hit = tokCache.get(page);
    if (hit) return hit;
    const p = await pdfDoc.getPage(page);
    const pageH = p.getViewport({ scale: 1 }).height;
    const content = await p.getTextContent();
    const out: Tok[] = [];
    for (const it of content.items as any[]) {
      if (!it.str || !it.transform) continue;
      const len = it.str.length;
      const size = it.height || Math.hypot(it.transform[2], it.transform[3]) || 10;
      const base = pageH - it.transform[5];
      for (const m of it.str.matchAll(/\S+/g)) {
        const i0 = m.index ?? 0;
        out.push({
          norm: normWord(m[0]),
          raw: m[0],
          x0: it.transform[4] + (i0 / len) * it.width,
          x1: it.transform[4] + ((i0 + m[0].length) / len) * it.width,
          base,
          size
        });
      }
    }
    tokCache.set(page, out);
    return out;
  }

  // the first word at or below a synctex box, where a source line starts on the page
  function startIndex(toks: Tok[], box: Box): number {
    const v = box.y + box.height;
    const tol = Math.max(3, box.height * 0.6);
    for (let i = 0; i < toks.length; i++) {
      if (toks[i].base >= v - tol) return i;
    }
    return toks.length;
  }

  interface Box { page: number; x: number; y: number; width: number; height: number }
  interface Rect { x: number; y: number; width: number; height: number }

  // the word at a point on a page, and how many equal words come before it
  // since the start of its source line, so the editor can pick the right one
  export async function wordAt(page: number, x: number, y: number, lineStart?: Box | null): Promise<{ word: string; nth: number } | null> {
    const toks = await tokensFor(page);
    let best = -1;
    let bestD = Infinity;
    toks.forEach((t, i) => {
      const dy = y - t.base;
      if (dy < -t.size * 1.05 || dy > t.size * 0.35) return;
      const dx = x < t.x0 ? t.x0 - x : x > t.x1 ? x - t.x1 : 0;
      const d = dx + Math.abs(dy + t.size * 0.35);
      if (dx <= 3 && d < bestD) { best = i; bestD = d; }
    });
    if (best < 0 || !toks[best].norm) return null;
    let nth = 0;
    if (lineStart && lineStart.page === page) {
      for (let i = startIndex(toks, lineStart); i < best; i++) if (toks[i].norm === toks[best].norm) nth++;
    }
    return { word: toks[best].raw, nth };
  }

  let highlightEls: HTMLElement[] = [];
  let highlightTimers: ReturnType<typeof setTimeout>[] = [];

  function clearHighlight() {
    highlightTimers.forEach(clearTimeout);
    highlightTimers = [];
    highlightEls.forEach(el => el.remove());
    highlightEls = [];
  }

  // green marks without a border, multiplied into the page so the text stays black
  function showRects(page: number, rects: Rect[]) {
    clearHighlight();
    const pageEl = container?.querySelector(`[data-page="${page}"]`) as HTMLElement | null;
    if (!pageEl || rects.length === 0) return;
    for (const r of rects) {
      const el = document.createElement('div');
      el.style.cssText = `position:absolute;z-index:5;pointer-events:none;border-radius:2px;mix-blend-mode:multiply;`
        + `background:rgba(70,215,120,0.55);transition:opacity 0.7s ease;`
        + `left:${r.x * scale - 1}px;top:${r.y * scale}px;width:${r.width * scale + 2}px;height:${r.height * scale}px;`;
      pageEl.appendChild(el);
      highlightEls.push(el);
    }
    container.scrollTop = Math.max(0, pageEl.offsetTop + rects[0].y * scale - container.clientHeight / 3);
    highlightTimers.push(setTimeout(() => highlightEls.forEach(el => { el.style.opacity = '0'; }), 2000));
    highlightTimers.push(setTimeout(clearHighlight, 2800));
  }

  // the text of one pdf line, from its first to its last word, inside a synctex box
  function lineRect(toks: Tok[], box: Box): Rect {
    const v = box.y + box.height;
    const tol = Math.max(2, box.height * 0.5);
    const inLine = toks.filter(t => Math.abs(t.base - v) <= tol && t.x1 >= box.x - 1 && t.x0 <= box.x + box.width + 1);
    if (inLine.length === 0) return { x: box.x, y: box.y, width: box.width, height: box.height };
    const x0 = Math.min(...inLine.map(t => t.x0));
    const x1 = Math.max(...inLine.map(t => t.x1));
    const size = Math.max(...inLine.map(t => t.size));
    return { x: x0, y: v - size * 0.85, width: x1 - x0, height: size * 1.1 };
  }

  // marks the words of a selection, or the whole line(s) of the source line
  // when words is empty. nth picks which of several equal matches it means
  export async function highlightSelection(boxes: Box[], words: string[], nth = 0) {
    if (boxes.length === 0) return;
    const page = boxes[0].page;
    const toks = await tokensFor(page);
    const want = words.map(normWord).filter(Boolean);

    if (want.length > 0) {
      const from = startIndex(toks, boxes[0]);
      const limit = boxes[0].y + boxes[0].height + 700;
      const hits: number[] = [];
      for (let i = from; i < toks.length && toks[i].base <= limit; i++) {
        if (want.every((w, j) => toks[i + j]?.norm === w)) { hits.push(i); i += want.length - 1; }
      }
      if (hits.length > 0) {
        const at = hits[Math.min(nth, hits.length - 1)];
        const group = toks.slice(at, at + want.length);
        const byLine = new Map<number, Tok[]>();
        for (const t of group) {
          const key = Math.round(t.base);
          byLine.set(key, [...(byLine.get(key) || []), t]);
        }
        const rects = [...byLine.values()].map(ts => {
          const x0 = Math.min(...ts.map(t => t.x0));
          const x1 = Math.max(...ts.map(t => t.x1));
          const size = Math.max(...ts.map(t => t.size));
          return { x: x0, y: ts[0].base - size * 0.85, width: x1 - x0, height: size * 1.1 };
        });
        showRects(page, rects);
        return;
      }
    }
    showRects(page, boxes.filter(b => b.page === page).map(b => lineRect(toks, b)));
  }

  // double click on the pdf: tell the editor which spot of which page
  function handleDblClick(e: MouseEvent) {
    const pageEl = (e.target as HTMLElement | null)?.closest('[data-page]') as HTMLElement | null;
    if (!pageEl) return;
    const rect = pageEl.getBoundingClientRect();
    dispatch('sourcejump', {
      page: Number(pageEl.dataset.page),
      x: (e.clientX - rect.left) / scale,
      y: (e.clientY - rect.top) / scale
    });
  }
</script>

<div class="pdf-wrap">
  {#if pdfData}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div bind:this={container} class="pdf-container" on:wheel={handleWheel} on:dblclick={handleDblClick}></div>
  {:else}
    <div class="pdf-empty">
      <p>Press <kbd>Ctrl+Enter</kbd> or click <strong>Compile</strong> to build your document</p>
    </div>
  {/if}
</div>

<style>
  .pdf-wrap {
    flex: 1;
    display: flex;
    overflow: hidden;
  }

  .pdf-container {
    flex: 1;
    overflow-y: auto;
    overflow-x: auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 12px;
    background: #3a3a3e;
    position: relative;
  }

  .pdf-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 40px;
    color: var(--text-muted);
    font-size: 12px;
    text-align: center;
    height: 100%;
    width: 100%;
  }

  .pdf-empty kbd {
    background: var(--bg-surface);
    padding: 1px 5px;
    border: 1px solid var(--border);
    font-family: var(--font-editor);
    font-size: 10px;
  }
</style>
