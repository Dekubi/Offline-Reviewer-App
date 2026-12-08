import { describe, expect, it } from 'vitest';
import { computeAutoCropRect, detectBackgroundColor, detectContentBlocks } from './autoCrop';

function makeImage(width: number, height: number, bg: [number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = bg[0];
    data[i * 4 + 1] = bg[1];
    data[i * 4 + 2] = bg[2];
    data[i * 4 + 3] = 255;
  }
  return data;
}

function fillRect(
  data: Uint8ClampedArray,
  width: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
  color: [number, number, number]
) {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const idx = (y * width + x) * 4;
      data[idx] = color[0];
      data[idx + 1] = color[1];
      data[idx + 2] = color[2];
      data[idx + 3] = 255;
    }
  }
}

describe('autoCrop engine', () => {
  it('trims white margins around a centered formula box', () => {
    const data = makeImage(200, 150, [255, 255, 255]);
    fillRect(data, 200, 50, 40, 80, 35, [20, 20, 20]);

    const bg = detectBackgroundColor(data, 200, 150);
    expect(bg).toEqual({ r: 255, g: 255, b: 255 });

    const crop = computeAutoCropRect(data, 200, 150, { padding: 5, tolerance: 20 });
    expect(crop).toEqual({ x: 45, y: 35, width: 90, height: 45 });
  });

  it('handles dark-mode screenshots automatically', () => {
    const data = makeImage(200, 120, [18, 22, 30]);
    fillRect(data, 200, 30, 25, 110, 50, [240, 240, 240]);

    const bg = detectBackgroundColor(data, 200, 120);
    expect(bg).toEqual({ r: 18, g: 22, b: 30 });

    const crop = computeAutoCropRect(data, 200, 120, { padding: 4, tolerance: 20 });
    expect(crop).toEqual({ x: 26, y: 21, width: 118, height: 58 });
  });

  it('detects multiple distinct question blocks separated by whitespace gutters', () => {
    const data = makeImage(300, 300, [255, 255, 255]);
    fillRect(data, 300, 20, 20, 220, 50, [0, 0, 0]);
    fillRect(data, 300, 25, 120, 200, 60, [0, 0, 0]);
    fillRect(data, 300, 30, 230, 180, 40, [0, 0, 0]);

    const blocks = detectContentBlocks(data, 300, 300, {
      minGapPx: 20,
      minBlockHeight: 20,
      minBlockWidth: 20,
      padding: 4,
    });
    expect(blocks).toHaveLength(3);
    expect(blocks[0].y).toBe(16);
    expect(blocks[1].y).toBe(116);
    expect(blocks[2].y).toBe(226);
  });
});
