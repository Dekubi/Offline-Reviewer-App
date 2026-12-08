import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import JSZip from 'jszip';
import {
  DECK_COLORS,
  createEmptyCard,
  makeId,
  type Deck,
  type PixelRect,
  type ReviewCard,
} from '../types';
import {
  clampRect,
  computeAutoCropRect,
  cropCanvasToDataUrl,
  detectBackgroundColor,
  detectContentBlocks,
  isForegroundPixel,
  loadFileOrUrlToCanvas,
} from './autoCrop';
import {
  parseExtractedPagesToCards,
  type ExtractedLine,
  type ExtractedPage,
} from './quizParser';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ImportProgress {
  stage: string;
  current: number;
  total: number;
  fileName?: string;
}

export interface ImportedDeckResult {
  deck: Deck;
  cards: ReviewCard[];
  highlightedAnswersDetected: number;
  autoCroppedImages: number;
  mode: 'mcq' | 'study-sheet' | 'images';
}

interface TextItemLike {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

/**
 * Inspects rendered page canvas pixels inside a line's bounding box for highlight fills
 * (yellow, green, cyan, orange/pink) used by professors/students to mark correct answers.
 */
function detectHighlightOnCanvas(
  ctx: CanvasRenderingContext2D,
  rect: PixelRect,
  pageW: number,
  pageH: number
): { isHighlighted: boolean; color?: string } {
  const safe = clampRect(
    {
      x: rect.x - 2,
      y: rect.y - 2,
      width: rect.width + 4,
      height: rect.height + 4,
    },
    pageW,
    pageH
  );
  if (safe.width < 4 || safe.height < 4) return { isHighlighted: false };

  const data = ctx.getImageData(safe.x, safe.y, safe.width, safe.height).data;
  const totalPixels = safe.width * safe.height;
  let yellow = 0;
  let green = 0;
  let cyan = 0;
  let orange = 0;
  // Same counts for the middle band only: a neighbouring line's highlight spills into the top/bottom
  // edge of this box (line pitch < box height) but never reaches the middle of the text.
  const mid = { yellow: 0, green: 0, cyan: 0, orange: 0, n: 0 };
  const midLo = safe.height * 0.35;
  const midHi = safe.height * 0.65;

  // Step by 2 pixels for fast sampling
  let sampled = 0;
  for (let y = 0; y < safe.height; y += 2) {
    for (let x = 0; x < safe.width; x += 2) {
      const idx = (y * safe.width + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      sampled++;
      const inMid = y >= midLo && y <= midHi;
      if (inMid) mid.n++;

      // Classic yellow highlighter (#FFFF00 / #FFF59D / #FFEB3B)
      if (r > 205 && g > 195 && b < 145 && r - b > 75) {
        yellow++;
        if (inMid) mid.yellow++;
      } else if (g > 185 && r < 185 && b < 185 && g - r > 35 && g - b > 25) {
        green++;
        if (inMid) mid.green++;
      } else if (g > 195 && b > 205 && r < 175 && b - r > 50) {
        cyan++;
        if (inMid) mid.cyan++;
      } else if (r > 215 && g > 130 && g < 210 && b < 120 && r - b > 100) {
        orange++;
        if (inMid) mid.orange++;
      }
    }
  }

  const denom = Math.max(1, sampled || totalPixels);
  const ratioY = yellow / denom;
  const ratioG = green / denom;
  const ratioC = cyan / denom;
  const ratioO = orange / denom;

  // A real highlight is as dense in the middle band as overall; edge spill is not.
  const midOk = (n: number, total: number) => n / Math.max(1, mid.n) >= 0.5 * (total / denom);
  if (ratioY >= 0.14 && midOk(mid.yellow, yellow)) return { isHighlighted: true, color: 'yellow' };
  if (ratioG >= 0.16 && midOk(mid.green, green)) return { isHighlighted: true, color: 'green' };
  if (ratioC >= 0.16 && midOk(mid.cyan, cyan)) return { isHighlighted: true, color: 'cyan' };
  if (ratioO >= 0.16 && midOk(mid.orange, orange)) return { isHighlighted: true, color: 'orange' };
  return { isHighlighted: false };
}

/**
 * Checks whether a cropped region of a rendered PDF page contains real non-background ink/graphics
 * (matrices, diagrams, plots) and returns a tightly auto-cropped WebP data URL if so.
 */
function captureNonEmptyGraphicRegion(
  canvas: HTMLCanvasElement,
  rect: PixelRect
): string | null {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const safe = clampRect(rect, canvas.width, canvas.height);
  if (safe.width < 20 || safe.height < 18) return null;

  const imgData = ctx.getImageData(safe.x, safe.y, safe.width, safe.height);
  const bg = detectBackgroundColor(imgData.data, safe.width, safe.height);

  let fgPixels = 0;
  for (let i = 0; i < imgData.data.length; i += 8) {
    if (isForegroundPixel(imgData.data, i, bg, 26)) {
      fgPixels++;
    }
  }
  const density = (fgPixels * 2) / (safe.width * safe.height);
  // Ignore blank whitespace or tiny stray artifacts (< 0.4% ink)
  if (fgPixels < 45 || density < 0.004) return null;

  const tight = computeAutoCropRect(imgData.data, safe.width, safe.height, {
    tolerance: 24,
    padding: 8,
    backgroundColor: bg,
  });

  if (tight.width < 18 || tight.height < 16) return null;

  return cropCanvasToDataUrl(
    canvas,
    {
      x: safe.x + tight.x,
      y: safe.y + tight.y,
      width: tight.width,
      height: tight.height,
    },
    { maxWidth: 1200, quality: 0.85 }
  );
}

/**
 * Groups raw pdf.js text items into visual lines with pixel coordinates on the rendered viewport.
 */
function groupTextItemsIntoLines(
  items: TextItemLike[],
  viewport: pdfjsLib.PageViewport
): Array<{ text: string; x0: number; y0: number; x1: number; y1: number }> {
  interface Box {
    str: string;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  }

  const boxes: Box[] = [];
  for (const item of items) {
    if (!item.str || !item.str.trim()) continue;
    const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
    const fontHeight = Math.hypot(tx[2], tx[3]) || Math.max(10, (item.height || 10) * viewport.scale);
    const x0 = tx[4];
    const y1 = tx[5];
    const y0 = y1 - fontHeight;
    const widthPx = Math.max(4, (item.width || item.str.length * 5) * viewport.scale);
    boxes.push({
      str: item.str,
      x0,
      y0,
      x1: x0 + widthPx,
      y1,
    });
  }

  boxes.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);

  const lines: Array<{ items: Box[]; yMid: number; y0: number; y1: number }> = [];
  for (const box of boxes) {
    const mid = (box.y0 + box.y1) / 2;
    const h = Math.max(8, box.y1 - box.y0);
    const match = lines.find((l) => Math.abs(l.yMid - mid) <= Math.max(6, h * 0.55));
    if (match) {
      match.items.push(box);
      match.y0 = Math.min(match.y0, box.y0);
      match.y1 = Math.max(match.y1, box.y1);
      match.yMid = (match.y0 + match.y1) / 2;
    } else {
      lines.push({ items: [box], yMid: mid, y0: box.y0, y1: box.y1 });
    }
  }

  return lines
    .sort((a, b) => a.y0 - b.y0)
    .map((line) => {
      line.items.sort((a, b) => a.x0 - b.x0);
      let combined = '';
      let prevX1: number | null = null;
      for (const b of line.items) {
        if (prevX1 !== null && b.x0 - prevX1 > 3) {
          combined += ' ';
        }
        combined += b.str;
        prevX1 = b.x1;
      }
      const x0 = Math.min(...line.items.map((b) => b.x0));
      const x1 = Math.max(...line.items.map((b) => b.x1));
      return {
        text: combined.trim(),
        x0,
        y0: line.y0,
        x1,
        y1: line.y1,
      };
    });
}

function cleanDeckName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  return base
    .replace(/\.pdf$/i, '')
    .replace(/\s*\(\d+\)\s*$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function guessSubject(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes('econ')) return 'Engineering Economics';
  if (lower.includes('admath') || lower.includes('advanced')) return 'Advanced Math';
  if (lower.includes('diff') && lower.includes('eq')) return 'Differential Equations';
  if (lower.includes('diff') && lower.includes('cal')) return 'Differential Calculus';
  if (lower.includes('integral')) return 'Integral Calculus';
  if (lower.includes('signal')) return 'Signals & Systems';
  if (lower.includes('fback') || lower.includes('feedback') || lower.includes('control')) return 'Feedback & Control';
  if (lower.includes('mat sci') || lower.includes('material')) return 'Material Science';
  if (lower.includes('env')) return 'Environmental Engineering';
  return 'General Reviewer';
}

export async function renderPdfPageToCanvas(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  scale = 1.75
): Promise<{ canvas: HTMLCanvasElement; viewport: pdfjsLib.PageViewport }> {
  const page = await pdfDoc.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  return { canvas, viewport };
}

export async function loadPdfDocument(data: ArrayBuffer | Uint8Array): Promise<pdfjsLib.PDFDocumentProxy> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const loadingTask = pdfjsLib.getDocument({
    data: bytes,
    useSystemFonts: true,
    isEvalSupported: false,
  });
  return loadingTask.promise;
}

export async function importPdfBytesToDeck(
  bytes: Uint8Array,
  fileName: string,
  colorIndex = 0,
  onPageProgress?: (page: number, totalPages: number) => void
): Promise<ImportedDeckResult> {
  const pdfDoc = await loadPdfDocument(bytes);
  const numPages = pdfDoc.numPages;
  const deckId = makeId('deck');
  const deckName = cleanDeckName(fileName);
  const now = Date.now();

  const extractedPages: ExtractedPage[] = [];
  const pageCanvases: HTMLCanvasElement[] = [];

  for (let p = 1; p <= numPages; p++) {
    onPageProgress?.(p, numPages);
    const page = await pdfDoc.getPage(p);
    const scale = 1.65;
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) continue;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    pageCanvases.push(canvas);

    const textContent = await page.getTextContent();
    const rawItems = textContent.items.filter(
      (it) => 'str' in it && typeof it.str === 'string'
    );
    const grouped = groupTextItemsIntoLines(rawItems as TextItemLike[], viewport);

    const lines: ExtractedLine[] = grouped.map((g) => {
      const hl = detectHighlightOnCanvas(
        ctx,
        {
          x: g.x0,
          y: g.y0,
          width: Math.max(8, g.x1 - g.x0),
          height: Math.max(8, g.y1 - g.y0),
        },
        canvas.width,
        canvas.height
      );
      return {
        ...g,
        isHighlighted: hl.isHighlighted,
        highlightColor: hl.color,
      };
    });

    extractedPages.push({
      pageNumber: p,
      width: canvas.width,
      height: canvas.height,
      lines,
      captureRegion: (rect) => captureNonEmptyGraphicRegion(canvas, rect),
      detectVisualBlocks: () => {
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const rects = detectContentBlocks(imgData.data, canvas.width, canvas.height, {
          minGapPx: Math.max(22, Math.round(canvas.height * 0.022)),
          minBlockHeight: 40,
          minBlockWidth: 60,
          padding: 10,
        });
        return rects.map((r) => ({
          rect: r,
          dataUrl: cropCanvasToDataUrl(canvas, r, { maxWidth: 1300, quality: 0.85 }),
        }));
      },
    });
  }

  const parsed = parseExtractedPagesToCards(extractedPages, deckId, fileName);

  // Release canvas memory promptly
  for (const c of pageCanvases) {
    c.width = 0;
    c.height = 0;
  }
  await pdfDoc.destroy();

  const deck: Deck = {
    id: deckId,
    name: deckName,
    subject: guessSubject(deckName),
    color: DECK_COLORS[colorIndex % DECK_COLORS.length],
    sourceFile: fileName,
    createdAt: now,
    updatedAt: now,
  };

  return {
    deck,
    cards: parsed.cards,
    highlightedAnswersDetected: parsed.highlightedAnswersDetected,
    autoCroppedImages: parsed.autoCroppedImages,
    mode: parsed.mode,
  };
}

/**
 * Imports one or more user-selected files (.pdf, .zip of PDFs/images, or standalone images)
 * completely offline and returns ready-to-save Decks + ReviewCards.
 */
export async function importFilesOffline(
  files: File[],
  onProgress?: (progress: ImportProgress) => void
): Promise<ImportedDeckResult[]> {
  const pdfJobs: Array<{ name: string; bytes: Uint8Array }> = [];
  const imageJobs: Array<{ name: string; blob: Blob }> = [];

  for (const file of files) {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.zip')) {
      onProgress?.({ stage: `Extracting ${file.name}...`, current: 0, total: 1, fileName: file.name });
      const zip = await JSZip.loadAsync(await file.arrayBuffer());
      const entries = Object.values(zip.files).filter((e) => !e.dir && !e.name.startsWith('__MACOSX'));
      for (const entry of entries) {
        const entryLower = entry.name.toLowerCase();
        if (entryLower.endsWith('.pdf')) {
          const bytes = await entry.async('uint8array');
          pdfJobs.push({ name: entry.name.split('/').pop() ?? entry.name, bytes });
        } else if (/\.(png|jpe?g|webp|bmp)$/i.test(entryLower)) {
          const blob = await entry.async('blob');
          imageJobs.push({ name: entry.name.split('/').pop() ?? entry.name, blob });
        }
      }
    } else if (lower.endsWith('.pdf')) {
      pdfJobs.push({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
    } else if (/\.(png|jpe?g|webp|bmp)$/i.test(lower)) {
      imageJobs.push({ name: file.name, blob: file });
    }
  }

  const results: ImportedDeckResult[] = [];
  const totalJobs = pdfJobs.length + (imageJobs.length > 0 ? 1 : 0);
  let completed = 0;

  for (let i = 0; i < pdfJobs.length; i++) {
    const job = pdfJobs[i];
    onProgress?.({
      stage: `Parsing ${job.name}`,
      current: completed,
      total: totalJobs,
      fileName: job.name,
    });
    const res = await importPdfBytesToDeck(job.bytes, job.name, i, (p, totalP) => {
      onProgress?.({
        stage: `Parsing ${job.name} (page ${p}/${totalP})`,
        current: completed,
        total: totalJobs,
        fileName: job.name,
      });
    });
    results.push(res);
    completed++;
  }

  if (imageJobs.length > 0) {
    onProgress?.({
      stage: `Auto-cropping ${imageJobs.length} image(s)...`,
      current: completed,
      total: totalJobs,
    });
    const deckId = makeId('deck');
    const now = Date.now();
    const cards: ReviewCard[] = [];
    let croppedCount = 0;

    for (let i = 0; i < imageJobs.length; i++) {
      const imgJob = imageJobs[i];
      const canvas = await loadFileOrUrlToCanvas(imgJob.blob);
      const ctx = canvas.getContext('2d');
      let dataUrl = '';
      if (ctx) {
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const autoRect = computeAutoCropRect(imgData.data, canvas.width, canvas.height, {
          tolerance: 24,
          padding: 10,
        });
        dataUrl = cropCanvasToDataUrl(canvas, autoRect, { filter: 'original', maxWidth: 1400 });
        croppedCount++;
      }
      const card = createEmptyCard(deckId, i + 1);
      card.questionText = imgJob.name.replace(/\.[^.]+$/, '');
      if (dataUrl) card.questionImages = [dataUrl];
      card.sourceFile = imgJob.name;
      cards.push(card);
    }

    results.push({
      deck: {
        id: deckId,
        name: `Photo Reviewer (${new Date().toLocaleDateString()})`,
        subject: 'Image Notes',
        color: DECK_COLORS[results.length % DECK_COLORS.length],
        createdAt: now,
        updatedAt: now,
      },
      cards,
      highlightedAnswersDetected: 0,
      autoCroppedImages: croppedCount,
      mode: 'images',
    });
    completed++;
  }

  onProgress?.({ stage: 'Import complete', current: totalJobs, total: totalJobs });
  return results;
}
