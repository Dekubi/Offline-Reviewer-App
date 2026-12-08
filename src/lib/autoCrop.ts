import type { ImageFilterMode, PixelRect } from '../types';

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface AutoCropOptions {
  /** Maximum channel delta from background color still treated as background (default 24). */
  tolerance?: number;
  /** Margin padding in pixels kept around the detected content (default 10). */
  padding?: number;
  /** Minimum foreground pixels on a row/column to count as non-empty (default 2). */
  minForegroundPixels?: number;
  /** Optional explicit background color; otherwise auto-detected from borders. */
  backgroundColor?: RgbColor;
}

export interface BlockDetectOptions {
  tolerance?: number;
  /** Minimum vertical empty gap in pixels to split two blocks (default 18). */
  minGapPx?: number;
  /** Minimum block height in pixels to keep (default 24). */
  minBlockHeight?: number;
  /** Minimum block width in pixels to keep (default 24). */
  minBlockWidth?: number;
  /** Padding around each detected block (default 8). */
  padding?: number;
  backgroundColor?: RgbColor;
}

function median(values: number[]): number {
  if (values.length === 0) return 255;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Estimates the dominant background color by sampling the 4 outer edges of the image.
 * Works on white paper scans, off-white PDFs, cream notes, and dark-mode screenshots.
 */
export function detectBackgroundColor(data: Uint8ClampedArray, width: number, height: number): RgbColor {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];

  const stepX = Math.max(1, Math.floor(width / 64));
  const stepY = Math.max(1, Math.floor(height / 64));
  const inset = Math.min(3, Math.floor(Math.min(width, height) / 10));

  const pushPixel = (x: number, y: number) => {
    const idx = (y * width + x) * 4;
    const alpha = data[idx + 3];
    if (alpha < 16) return;
    rs.push(data[idx]);
    gs.push(data[idx + 1]);
    bs.push(data[idx + 2]);
  };

  for (let x = 0; x < width; x += stepX) {
    pushPixel(x, inset);
    pushPixel(x, Math.max(0, height - 1 - inset));
  }
  for (let y = 0; y < height; y += stepY) {
    pushPixel(inset, y);
    pushPixel(Math.max(0, width - 1 - inset), y);
  }

  if (rs.length === 0) {
    return { r: 255, g: 255, b: 255 };
  }
  return {
    r: median(rs),
    g: median(gs),
    b: median(bs),
  };
}

export function isForegroundPixel(
  data: Uint8ClampedArray,
  idx: number,
  bg: RgbColor,
  tolerance: number
): boolean {
  const alpha = data[idx + 3];
  if (alpha < 20) return false;
  const dr = Math.abs(data[idx] - bg.r);
  const dg = Math.abs(data[idx + 1] - bg.g);
  const db = Math.abs(data[idx + 2] - bg.b);
  return dr > tolerance || dg > tolerance || db > tolerance;
}

export function clampRect(rect: PixelRect, width: number, height: number): PixelRect {
  const x = Math.max(0, Math.min(width - 1, Math.round(rect.x)));
  const y = Math.max(0, Math.min(height - 1, Math.round(rect.y)));
  const right = Math.max(x + 1, Math.min(width, Math.round(rect.x + rect.width)));
  const bottom = Math.max(y + 1, Math.min(height, Math.round(rect.y + rect.height)));
  return {
    x,
    y,
    width: Math.max(1, right - x),
    height: Math.max(1, bottom - y),
  };
}

/**
 * Computes a tight content bounding box by trimming uniform borders/margins.
 */
export function computeAutoCropRect(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options: AutoCropOptions = {}
): PixelRect {
  if (width <= 1 || height <= 1) {
    return { x: 0, y: 0, width: Math.max(1, width), height: Math.max(1, height) };
  }

  const tolerance = options.tolerance ?? 24;
  const padding = options.padding ?? 10;
  const bg = options.backgroundColor ?? detectBackgroundColor(data, width, height);
  const minRowFg = options.minForegroundPixels ?? Math.max(1, Math.min(3, Math.floor(width * 0.002)));
  const minColFg = options.minForegroundPixels ?? Math.max(1, Math.min(3, Math.floor(height * 0.002)));

  let top = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    let fgCount = 0;
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      if (isForegroundPixel(data, (rowOffset + x) * 4, bg, tolerance)) {
        fgCount++;
        if (fgCount >= minRowFg) {
          if (top === -1) top = y;
          bottom = y;
          break;
        }
      }
    }
  }

  if (top === -1 || bottom === -1) {
    return { x: 0, y: 0, width, height };
  }

  let left = -1;
  let right = -1;
  for (let x = 0; x < width; x++) {
    let fgCount = 0;
    for (let y = top; y <= bottom; y++) {
      if (isForegroundPixel(data, (y * width + x) * 4, bg, tolerance)) {
        fgCount++;
        if (fgCount >= minColFg) {
          if (left === -1) left = x;
          right = x;
          break;
        }
      }
    }
  }

  if (left === -1 || right === -1) {
    return { x: 0, y: 0, width, height };
  }

  return clampRect(
    {
      x: left - padding,
      y: top - padding,
      width: right - left + 1 + padding * 2,
      height: bottom - top + 1 + padding * 2,
    },
    width,
    height
  );
}

/**
 * Automatically detects multiple visual question/diagram blocks separated by horizontal whitespace gutters.
 * Each detected block is tightly auto-cropped on all 4 sides.
 */
export function detectContentBlocks(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options: BlockDetectOptions = {}
): PixelRect[] {
  if (width <= 1 || height <= 1) return [];

  const tolerance = options.tolerance ?? 24;
  const minGapPx = options.minGapPx ?? Math.max(14, Math.round(height * 0.018));
  const minBlockHeight = options.minBlockHeight ?? Math.max(22, Math.round(height * 0.025));
  const minBlockWidth = options.minBlockWidth ?? Math.max(24, Math.round(width * 0.04));
  const padding = options.padding ?? 8;
  const bg = options.backgroundColor ?? detectBackgroundColor(data, width, height);

  const rowHasInk = new Uint8Array(height);
  const minRowInk = Math.max(2, Math.floor(width * 0.0025));
  for (let y = 0; y < height; y++) {
    let count = 0;
    const base = y * width;
    for (let x = 0; x < width; x++) {
      if (isForegroundPixel(data, (base + x) * 4, bg, tolerance)) {
        count++;
        if (count >= minRowInk) {
          rowHasInk[y] = 1;
          break;
        }
      }
    }
  }

  // Group non-empty rows separated by gaps >= minGapPx
  const bands: Array<{ y0: number; y1: number }> = [];
  let inBand = false;
  let bandStart = 0;
  let lastInkY = 0;
  let gapCount = 0;

  for (let y = 0; y < height; y++) {
    if (rowHasInk[y]) {
      if (!inBand) {
        inBand = true;
        bandStart = y;
      }
      lastInkY = y;
      gapCount = 0;
    } else if (inBand) {
      gapCount++;
      if (gapCount >= minGapPx) {
        bands.push({ y0: bandStart, y1: lastInkY });
        inBand = false;
        gapCount = 0;
      }
    }
  }
  if (inBand) {
    bands.push({ y0: bandStart, y1: lastInkY });
  }

  const blocks: PixelRect[] = [];
  for (const band of bands) {
    const bandHeight = band.y1 - band.y0 + 1;
    if (bandHeight < minBlockHeight) continue;

    // Tighten left & right inside this vertical band
    let left = width;
    let right = -1;
    for (let x = 0; x < width; x++) {
      let fg = 0;
      for (let y = band.y0; y <= band.y1; y++) {
        if (isForegroundPixel(data, (y * width + x) * 4, bg, tolerance)) {
          fg++;
          if (fg >= 2) {
            if (x < left) left = x;
            if (x > right) right = x;
            break;
          }
        }
      }
    }

    if (right < left) continue;
    const bw = right - left + 1;
    if (bw < minBlockWidth) continue;

    blocks.push(
      clampRect(
        {
          x: left - padding,
          y: band.y0 - padding,
          width: bw + padding * 2,
          height: bandHeight + padding * 2,
        },
        width,
        height
      )
    );
  }

  return blocks;
}

/**
 * Applies optional document-scan enhancement to improve legibility on phone photos of quizzes/exams.
 */
export function applyImageEnhancement(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  mode: ImageFilterMode
): void {
  if (mode === 'original') return;
  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;

  if (mode === 'document') {
    // Whiten light paper background while deepening dark ink and preserving color highlights
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      if (lum > 205 && sat < 35) {
        d[i] = 255;
        d[i + 1] = 255;
        d[i + 2] = 255;
      } else if (lum < 150 && sat < 40) {
        const factor = 0.72;
        d[i] = Math.max(0, Math.round(r * factor));
        d[i + 1] = Math.max(0, Math.round(g * factor));
        d[i + 2] = Math.max(0, Math.round(b * factor));
      } else {
        // Gentle S-curve contrast lift
        d[i] = Math.min(255, Math.max(0, Math.round((r - 128) * 1.18 + 128)));
        d[i + 1] = Math.min(255, Math.max(0, Math.round((g - 128) * 1.18 + 128)));
        d[i + 2] = Math.min(255, Math.max(0, Math.round((b - 128) * 1.18 + 128)));
      }
    }
  } else if (mode === 'high-contrast') {
    // Crisp high-contrast grayscale scan mode
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const boosted = lum > 185 ? 255 : Math.max(0, Math.min(255, Math.round((lum - 110) * 1.9 + 110)));
      d[i] = boosted;
      d[i + 1] = boosted;
      d[i + 2] = boosted;
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

export function rotateCanvas(source: HTMLCanvasElement, degrees: 0 | 90 | 180 | 270): HTMLCanvasElement {
  if (degrees === 0) return source;
  const out = document.createElement('canvas');
  const swap = degrees === 90 || degrees === 270;
  out.width = swap ? source.height : source.width;
  out.height = swap ? source.width : source.height;
  const ctx = out.getContext('2d');
  if (!ctx) return source;
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((degrees * Math.PI) / 180);
  ctx.drawImage(source, -source.width / 2, -source.height / 2);
  return out;
}

export function cropCanvasToDataUrl(
  source: HTMLCanvasElement,
  rect: PixelRect,
  options: {
    filter?: ImageFilterMode;
    maxWidth?: number;
    quality?: number;
  } = {}
): string {
  const safe = clampRect(rect, source.width, source.height);
  const maxWidth = options.maxWidth ?? 1400;
  const scale = safe.width > maxWidth ? maxWidth / safe.width : 1;
  const outW = Math.max(1, Math.round(safe.width * scale));
  const outH = Math.max(1, Math.round(safe.height * scale));

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const ctx = out.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);
  ctx.drawImage(source, safe.x, safe.y, safe.width, safe.height, 0, 0, outW, outH);

  if (options.filter && options.filter !== 'original') {
    applyImageEnhancement(ctx, outW, outH, options.filter);
  }

  const quality = options.quality ?? 0.86;
  const webp = out.toDataURL('image/webp', quality);
  if (webp.startsWith('data:image/webp')) {
    return webp;
  }
  return out.toDataURL('image/png');
}

export function loadFileOrUrlToCanvas(source: File | Blob | string): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    let objectUrl: string | null = null;

    img.onload = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Could not acquire 2D canvas context'));
        return;
      }
      ctx.drawImage(img, 0, 0);
      resolve(canvas);
    };
    img.onerror = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      reject(new Error('Failed to decode image'));
    };

    if (typeof source === 'string') {
      img.src = source;
    } else {
      objectUrl = URL.createObjectURL(source);
      img.src = objectUrl;
    }
  });
}

export function autoCropCanvasRegion(
  canvas: HTMLCanvasElement,
  region?: PixelRect,
  options?: AutoCropOptions
): PixelRect {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return region ?? { x: 0, y: 0, width: canvas.width, height: canvas.height };
  }
  const target = region
    ? clampRect(region, canvas.width, canvas.height)
    : { x: 0, y: 0, width: canvas.width, height: canvas.height };
  const imgData = ctx.getImageData(target.x, target.y, target.width, target.height);
  const localCrop = computeAutoCropRect(imgData.data, target.width, target.height, options);
  return {
    x: target.x + localCrop.x,
    y: target.y + localCrop.y,
    width: localCrop.width,
    height: localCrop.height,
  };
}
