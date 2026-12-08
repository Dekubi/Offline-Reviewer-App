import { describe, expect, it } from 'vitest';
import { parseExtractedPagesToCards, type ExtractedPage } from './quizParser';

describe('quizParser', () => {
  it('parses numbered MCQs and detects yellow-highlighted answers', () => {
    const page: ExtractedPage = {
      pageNumber: 1,
      width: 1000,
      height: 1400,
      lines: [
        { text: 'ENG ECON QUIZ', x0: 40, y0: 30, x1: 250, y1: 50, isHighlighted: false },
        { text: '1. What is the present worth of Php 40,000?', x0: 40, y0: 90, x1: 600, y1: 112, isHighlighted: false },
        { text: 'A. Php 27,857.34', x0: 60, y0: 120, x1: 260, y1: 140, isHighlighted: false },
        { text: 'B. Php 24,751.34', x0: 60, y0: 148, x1: 260, y1: 168, isHighlighted: true, highlightColor: 'yellow' },
        { text: 'C. Php 24,000.05', x0: 60, y0: 176, x1: 260, y1: 196, isHighlighted: false },
        { text: '2. Simple interest formula is:', x0: 40, y0: 230, x1: 420, y1: 252, isHighlighted: false },
        { text: 'A. I = Prt', x0: 60, y0: 260, x1: 200, y1: 280, isHighlighted: true, highlightColor: 'yellow' },
        { text: 'B. I = P/rt', x0: 60, y0: 288, x1: 200, y1: 308, isHighlighted: false },
      ],
    };

    const result = parseExtractedPagesToCards([page], 'deck_1', 'ENG ECON QUIZ.pdf');
    expect(result.mode).toBe('mcq');
    expect(result.cards).toHaveLength(2);
    expect(result.highlightedAnswersDetected).toBe(2);
    expect(result.cards[0].choices.find((c) => c.isCorrect)?.label).toBe('B');
    expect(result.cards[1].choices.find((c) => c.isCorrect)?.label).toBe('A');
  });

  it('auto-crops matrix/diagram regions between stem and image choices', () => {
    const capturedRects: Array<{ y: number; height: number }> = [];
    const page: ExtractedPage = {
      pageNumber: 1,
      width: 1000,
      height: 1400,
      lines: [
        { text: '1. Given the matrix below find A+2B', x0: 40, y0: 80, x1: 500, y1: 102, isHighlighted: false },
        // Gap y=102..220 holds the matrix image!
        { text: 'a.', x0: 60, y0: 220, x1: 80, y1: 240, isHighlighted: false },
        // Gap y=220..300 holds choice a matrix image!
        { text: 'b.', x0: 60, y0: 300, x1: 80, y1: 320, isHighlighted: true },
        { text: '2. Next question text', x0: 40, y0: 390, x1: 320, y1: 412, isHighlighted: false },
        { text: 'a. 1', x0: 60, y0: 420, x1: 120, y1: 440, isHighlighted: false },
        { text: 'b. 2', x0: 60, y0: 448, x1: 120, y1: 468, isHighlighted: true },
      ],
      captureRegion: (rect) => {
        capturedRects.push({ y: rect.y, height: rect.height });
        return `data:image/webp;base64,MOCK_${rect.y}`;
      },
    };

    const result = parseExtractedPagesToCards([page], 'deck_admath', 'ADMATH REVIEWER.pdf');
    expect(result.cards).toHaveLength(2);
    expect(result.cards[0].questionImages).toHaveLength(1);
    expect(result.cards[0].choices[0].imageDataUrl).toContain('MOCK_');
    expect(result.cards[0].choices[1].imageDataUrl).toContain('MOCK_');
    expect(result.cards[0].choices[1].isCorrect).toBe(true);
    expect(capturedRects.length).toBeGreaterThanOrEqual(3);
  });

  it('falls back to auto-cropped visual blocks for worked-solution sheets', () => {
    const page: ExtractedPage = {
      pageNumber: 1,
      width: 1000,
      height: 1400,
      lines: [
        { text: 'Integral Calculus Worked Solution', x0: 40, y0: 40, x1: 420, y1: 65, isHighlighted: false },
        { text: 'Since we are integrating dy, x serves as a constant.', x0: 40, y0: 110, x1: 520, y1: 132, isHighlighted: false },
      ],
      detectVisualBlocks: () => [
        { rect: { x: 30, y: 30, width: 520, height: 140 }, dataUrl: 'data:image/webp;base64,BLOCK1' },
      ],
    };

    const result = parseExtractedPagesToCards([page], 'deck_ic', 'Integral-Calculus-Answers.pdf');
    expect(result.mode).toBe('study-sheet');
    expect(result.cards).toHaveLength(1);
    expect(result.cards[0].questionImages[0]).toBe('data:image/webp;base64,BLOCK1');
  });

  it('marks no choice correct when more than one choice is highlighted', () => {
    const page: ExtractedPage = {
      pageNumber: 1,
      width: 1000,
      height: 1400,
      lines: [
        { text: '1. Synthetic question?', x0: 40, y0: 40, x1: 320, y1: 62, isHighlighted: false },
        { text: 'a. one', x0: 60, y0: 70, x1: 120, y1: 90, isHighlighted: true },
        { text: 'b. two', x0: 60, y0: 98, x1: 120, y1: 118, isHighlighted: true },
        { text: 'c. three', x0: 60, y0: 126, x1: 120, y1: 146, isHighlighted: false },
      ],
    };
    const result = parseExtractedPagesToCards([page], 'deck_multi', 'synthetic.pdf');
    expect(result.cards[0].choices.some((c) => c.isCorrect)).toBe(false);
  });

  it('splits a next-question number glued to the last choice line', () => {
    const line = (text: string, y0: number, isHighlighted = false) => ({ text, x0: 60, y0, x1: 300, y1: y0 + 20, isHighlighted });
    const page: ExtractedPage = {
      pageNumber: 1,
      width: 1000,
      height: 1400,
      lines: [
        line('1. First synthetic question?', 40),
        line('a. alpha', 70),
        line('b. beta 2.', 98, true),
        line('Second synthetic question?', 126),
        line('a. gamma', 154, true),
        line('b. delta', 182),
      ],
    };
    const { cards } = parseExtractedPagesToCards([page], 'deck_glued', 'synthetic.pdf');
    expect(cards).toHaveLength(2);
    expect(cards[0].choices.map((c) => c.text)).toEqual(['alpha', 'beta']);
    expect(cards[0].choices.find((c) => c.isCorrect)?.label).toBe('B');
    expect(cards[1].questionText).toContain('Second synthetic question');
    expect(cards[1].choices.find((c) => c.isCorrect)?.label).toBe('A');
  });
});
