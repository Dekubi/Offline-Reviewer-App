import { createEmptyCard, makeId, type ChoiceOption, type PixelRect, type ReviewCard } from '../types';

export interface ExtractedLine {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  isHighlighted: boolean;
  highlightColor?: string;
}

export interface ExtractedPage {
  pageNumber: number;
  width: number;
  height: number;
  lines: ExtractedLine[];
  /**
   * Optional callback to check & auto-crop visual graphic content (matrices, diagrams, equations)
   * inside a bounding box on the rendered page. Returns data URL if real visual content exists.
   */
  captureRegion?: (rect: PixelRect) => string | null;
  /**
   * Optional callback returning auto-detected visual content block data URLs for image-heavy pages.
   */
  detectVisualBlocks?: () => Array<{ rect: PixelRect; dataUrl: string }>;
}

export interface ParsePdfResult {
  cards: ReviewCard[];
  highlightedAnswersDetected: number;
  autoCroppedImages: number;
  mode: 'mcq' | 'study-sheet';
}

const QUESTION_START_RE = /^(?:(?:Question|Q\.?)\s*(\d+)(?:\s*[:.)-]|\s*$)|(\d{1,3})\s*[.)](?:\s+(.*)|\s*$))$/i;
const CHOICE_START_RE = /^([a-eA-E])\s*[.)]\s*(.*)$/;
const ANSWER_LINE_RE = /^(?:Answer|Ans\.?|Correct\s*Answer)\s*[:\-]\s*(.+)$/i;
const POINTS_LINE_RE = /^\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?\s*pts?$/i;

const CANVAS_BOILERPLATE_RE =
  /^(?:Due\s+\w+|Points\s+\d+|Questions\s+\d+|Available\s+\w+|Time Limit\s+\d+|This quiz was locked|Attempt History|Attempt\s*$|Time\s*$|Score\s*$|LATEST|Attempt\s+\d+|\d+\s+minutes?|\d+\s+out of\s+\d+|.*Correct answers are hidden|Score for this quiz|Submitted\s+\w+|This attempt took|Incorrect\s*$|Correct\s*$|Partial\s*$|Unanswered\s*$)/i;

function cleanLineText(raw: string): string {
  return raw
    .replace(/[\uE000-\uF8FF]/g, '') // strip Canvas icon font PUA glyphs
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isBoilerplateLine(text: string): boolean {
  if (!text) return true;
  if (CANVAS_BOILERPLATE_RE.test(text)) return true;
  if (/^Page\s+\d+(?:\s+of\s+\d+)?$/i.test(text)) return true;
  return false;
}

/**
 * Some PDFs put the next question's number at the end of the previous choice line
 * ("D. Causal system 27."), which merges two questions. Split it off, unless that
 * number also starts its own line later on the page.
 */
export function splitGluedQuestionNumbers(lines: ExtractedLine[]): ExtractedLine[] {
  const texts = lines.map((l) => cleanLineText(l.text));
  return lines.flatMap((line, i) => {
    const m = texts[i].match(/^(.*\S)\s+((?:\d{1,3}\.\s*)+)$/);
    if (!m || !CHOICE_START_RE.test(m[1])) return [line];
    const last = m[2].trim().split(/\.\s*/).filter(Boolean).pop()!;
    const startsLater = texts.slice(i + 1).some((t) => new RegExp(`^${last}\s*[.)]\s`).test(t));
    return startsLater ? [{ ...line, text: m[1] }] : [{ ...line, text: m[1] }, { ...line, text: `${last}.`, isHighlighted: false, highlightColor: undefined }];
  });
}

interface ActiveQuestion {
  questionNumber: number;
  pageNumber: number;
  stemLines: ExtractedLine[];
  choices: Array<{
    id: string;
    label: string;
    textParts: string[];
    lines: ExtractedLine[];
    isCorrect: boolean;
    imageDataUrl?: string;
    pageNumber: number;
  }>;
  answerNotes: string[];
  questionImages: string[];
  answerImages: string[];
  lastLine: ExtractedLine;
}

/**
 * Parses extracted PDF pages (text lines with bounding boxes + highlight flags + optional canvas cropper)
 * into structured ReviewCards with auto-detected answers and auto-cropped diagrams/matrices.
 */
export function parseExtractedPagesToCards(
  pages: ExtractedPage[],
  deckId: string,
  sourceFile?: string
): ParsePdfResult {
  const pageMap = new Map<number, ExtractedPage>();
  for (const p of pages) pageMap.set(p.pageNumber, p);

  const rawQuestions: ActiveQuestion[] = [];
  let current: ActiveQuestion | null = null;
  let highlightedAnswersDetected = 0;
  let autoCroppedImages = 0;

  const tryCaptureBand = (
    pageNum: number,
    yTop: number,
    yBottom: number,
    xLeft?: number,
    xRight?: number
  ): string | null => {
    const page = pageMap.get(pageNum);
    if (!page?.captureRegion) return null;
    const height = yBottom - yTop;
    if (height < 24) return null;
    const x0 = Math.max(0, xLeft ?? Math.round(page.width * 0.03));
    const x1 = Math.min(page.width, xRight ?? Math.round(page.width * 0.97));
    if (x1 - x0 < 28) return null;
    const dataUrl = page.captureRegion({
      x: x0,
      y: Math.max(0, yTop),
      width: x1 - x0,
      height,
    });
    if (dataUrl) {
      autoCroppedImages++;
    }
    return dataUrl;
  };

  for (const page of pages) {
    const sortedLines = splitGluedQuestionNumbers([...page.lines].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0));

    for (let i = 0; i < sortedLines.length; i++) {
      const line = sortedLines[i];
      const text = cleanLineText(line.text);
      if (isBoilerplateLine(text)) continue;

      if (POINTS_LINE_RE.test(text)) {
        // Canvas LMS "1 / 1 pts" right after "Question N"
        continue;
      }

      // Check explicit "Answer: X" line
      const ansMatch = text.match(ANSWER_LINE_RE);
      if (ansMatch && current) {
        const ansVal = ansMatch[1].trim();
        current.answerNotes.push(ansVal);
        const letterMatch = ansVal.match(/^([a-eA-E])(?:\b|[.)])/);
        if (letterMatch) {
          const targetLabel = letterMatch[1].toUpperCase();
          for (const ch of current.choices) {
            if (ch.label === targetLabel) {
              ch.isCorrect = true;
            }
          }
        }
        current.lastLine = line;
        continue;
      }

      // Check start of a new numbered question
      const qMatch = text.match(QUESTION_START_RE);
      if (qMatch) {
        const qNum = Number(qMatch[1] ?? qMatch[2]);
        let stemText = (qMatch[3] ?? '').trim();
        // Clean occasional double-numbering like "1. 21. A calorimeter..."
        stemText = stemText.replace(/^\d{1,3}\.\s+/, '');

        // Before switching away from previous question, check if previous choice had an image below it
        if (current && current.lastLine && current.choices.length > 0) {
          const lastChoice: ActiveQuestion['choices'][number] = current.choices[current.choices.length - 1];
          if (lastChoice.pageNumber === page.pageNumber) {
            const gap = line.y0 - lastChoice.lines[lastChoice.lines.length - 1].y1;
            const choiceTextLen = lastChoice.textParts.join(' ').trim().length;
            if (choiceTextLen === 0 && gap >= 22) {
              const img = tryCaptureBand(
                page.pageNumber,
                lastChoice.lines[0].y0 - 4,
                line.y0 - 4,
                lastChoice.lines[0].x1 + 2,
                page.width * 0.96
              );
              if (img) lastChoice.imageDataUrl = img;
            } else if (gap >= 36) {
              // Possible diagram at end of previous question
              const img = tryCaptureBand(
                page.pageNumber,
                lastChoice.lines[lastChoice.lines.length - 1].y1 + 4,
                line.y0 - 4
              );
              if (img && !lastChoice.imageDataUrl && choiceTextLen < 8) {
                lastChoice.imageDataUrl = img;
              }
            }
          }
        } else if (current && current.choices.length === 0 && current.pageNumber === page.pageNumber) {
          // Visual-only / open question gap before next question
          const gap = line.y0 - current.lastLine.y1;
          if (gap >= 32) {
            const img = tryCaptureBand(page.pageNumber, current.lastLine.y1 + 4, line.y0 - 4);
            if (img) current.questionImages.push(img);
          }
        }

        current = {
          questionNumber: Number.isFinite(qNum) ? qNum : rawQuestions.length + 1,
          pageNumber: page.pageNumber,
          stemLines: stemText ? [{ ...line, text: stemText }] : [],
          choices: [],
          answerNotes: [],
          questionImages: [],
          answerImages: [],
          lastLine: line,
        };
        rawQuestions.push(current);
        continue;
      }

      // Check start of a choice option (a. / b. / c. / d.)
      const cMatch = text.match(CHOICE_START_RE);
      if (cMatch && current) {
        const label = cMatch[1].toUpperCase();
        const choiceBody = cMatch[2].trim();

        // Check if there was a diagram/matrix image between stem and FIRST choice
        if (current.choices.length === 0 && current.pageNumber === page.pageNumber) {
          const prevY1 = current.stemLines.length > 0
            ? current.stemLines[current.stemLines.length - 1].y1
            : current.lastLine.y1;
          const gap = line.y0 - prevY1;
          if (gap >= 28) {
            const img = tryCaptureBand(page.pageNumber, prevY1 + 4, line.y0 - 4);
            if (img) current.questionImages.push(img);
          }
        } else if (current.choices.length > 0) {
          // Check if previous choice was an image choice (like "a." with a matrix graphic)
          const prevChoice = current.choices[current.choices.length - 1];
          if (prevChoice.pageNumber === page.pageNumber) {
            const prevFirst = prevChoice.lines[0];
            const prevLast = prevChoice.lines[prevChoice.lines.length - 1];
            const gap = line.y0 - prevFirst.y0;
            if (prevChoice.textParts.join(' ').trim().length === 0 && gap >= 26) {
              const img = tryCaptureBand(
                page.pageNumber,
                prevFirst.y0 - 4,
                line.y0 - 4,
                prevFirst.x1 + 2,
                page.width * 0.96
              );
              if (img) prevChoice.imageDataUrl = img;
            } else if (line.y0 - prevLast.y1 >= 34 && prevChoice.textParts.join(' ').trim().length < 6) {
              const img = tryCaptureBand(page.pageNumber, prevLast.y1 + 2, line.y0 - 4);
              if (img) prevChoice.imageDataUrl = img;
            }
          }
        }

        if (line.isHighlighted) highlightedAnswersDetected++;
        current.choices.push({
          id: makeId('opt'),
          label,
          textParts: choiceBody ? [choiceBody] : [],
          lines: [line],
          isCorrect: line.isHighlighted,
          pageNumber: page.pageNumber,
        });
        current.lastLine = line;
        continue;
      }

      // Otherwise, continuation line of either current choice or current question stem
      if (current) {
        if (current.choices.length > 0) {
          const lastChoice: ActiveQuestion['choices'][number] = current.choices[current.choices.length - 1];
          // Check if this looks like an unlabeled Canvas option (indented short choice when previous choices exist)
          lastChoice.textParts.push(text);
          lastChoice.lines.push(line);
          if (line.isHighlighted && !lastChoice.isCorrect) {
            lastChoice.isCorrect = true;
            highlightedAnswersDetected++;
          }
        } else {
          // If there is a visual gap inside the stem, capture embedded graphic
          if (current.pageNumber === page.pageNumber && line.y0 - current.lastLine.y1 >= 34) {
            const img = tryCaptureBand(page.pageNumber, current.lastLine.y1 + 4, line.y0 - 4);
            if (img) current.questionImages.push(img);
          }
          current.stemLines.push({ ...line, text });
          if (line.isHighlighted) {
            current.answerNotes.push(text);
            highlightedAnswersDetected++;
          }
        }
        current.lastLine = line;
      }
    }

    // End of page: check trailing image below last question/choice on this page
    if (current && current.lastLine && current.pageNumber === page.pageNumber) {
      const bottomGap = page.height - current.lastLine.y1;
      if (bottomGap >= 45) {
        if (current.choices.length > 0) {
          const lastChoice: ActiveQuestion['choices'][number] = current.choices[current.choices.length - 1];
          if (
            lastChoice.pageNumber === page.pageNumber &&
            lastChoice.textParts.join(' ').trim().length === 0 &&
            !lastChoice.imageDataUrl
          ) {
            const img = tryCaptureBand(
              page.pageNumber,
              lastChoice.lines[0].y0 - 4,
              Math.min(page.height - 8, lastChoice.lines[0].y0 + 160),
              lastChoice.lines[0].x1 + 2,
              page.width * 0.96
            );
            if (img) lastChoice.imageDataUrl = img;
          }
        } else {
          const img = tryCaptureBand(page.pageNumber, current.lastLine.y1 + 6, page.height - 16);
          if (img) current.questionImages.push(img);
        }
      }
    }
  }

  // Convert parsed questions into ReviewCards
  const mcqCards: ReviewCard[] = [];
  for (const q of rawQuestions) {
    const stem = q.stemLines.map((l) => l.text).join(' ').replace(/\s+/g, ' ').trim();
    if (!stem && q.questionImages.length === 0 && q.choices.length === 0) continue;

    const card = createEmptyCard(deckId, q.questionNumber);
    card.questionText = stem || `Question ${q.questionNumber}`;
    card.questionImages = q.questionImages;
    card.choices = q.choices.map<ChoiceOption>((c) => ({
      id: c.id,
      label: c.label,
      text: c.textParts.join(' ').replace(/\s+/g, ' ').trim(),
      imageDataUrl: c.imageDataUrl,
      isCorrect: c.isCorrect,
    }));
    // Ambiguous key (more than one choice marked): a missing key is fixable, a wrong one misleads.
    if (card.choices.filter((c) => c.isCorrect).length > 1) card.choices.forEach((c) => (c.isCorrect = false));
    const correctChoice = card.choices.find((c) => c.isCorrect);
    if (q.answerNotes.length > 0) {
      card.answerText = q.answerNotes.join('\n');
    } else if (correctChoice) {
      card.answerText = correctChoice.text
        ? `${correctChoice.label}. ${correctChoice.text}`
        : `Choice ${correctChoice.label}`;
    }
    card.answerImages = q.answerImages;
    card.sourceFile = sourceFile;
    card.sourcePage = q.pageNumber;
    mcqCards.push(card);
  }

  // If this PDF is a worked-solution / cheat-sheet / screenshot document with < 2 MCQ questions,
  // auto-crop its visual blocks into study flashcards!
  const hasRealMcqs = mcqCards.filter((c) => c.choices.length >= 2).length >= 2;
  if (hasRealMcqs || mcqCards.length >= 3) {
    return {
      cards: mcqCards,
      highlightedAnswersDetected,
      autoCroppedImages,
      mode: 'mcq',
    };
  }

  const sheetCards: ReviewCard[] = [];
  let idx = 1;
  for (const page of pages) {
    const pageText = page.lines
      .map((l) => cleanLineText(l.text))
      .filter((t) => t && !isBoilerplateLine(t))
      .join('\n');

    const blocks = page.detectVisualBlocks ? page.detectVisualBlocks() : [];
    if (blocks.length > 0) {
      // Create visual auto-cropped study cards from detected page blocks
      for (const block of blocks) {
        const card = createEmptyCard(deckId, idx++);
        const blockLines = page.lines
          .filter((l) => l.y1 >= block.rect.y && l.y0 <= block.rect.y + block.rect.height)
          .map((l) => cleanLineText(l.text))
          .filter((t) => t && !isBoilerplateLine(t));
        const firstLine = blockLines[0] ?? `Page ${page.pageNumber} — Section ${idx - 1}`;
        card.questionText = firstLine.length > 160 ? `${firstLine.slice(0, 157)}...` : firstLine;
        card.questionImages = [block.dataUrl];
        card.answerText = blockLines.length > 1 ? blockLines.slice(1).join('\n') : '';
        card.sourceFile = sourceFile;
        card.sourcePage = page.pageNumber;
        autoCroppedImages++;
        sheetCards.push(card);
      }
    } else if (pageText) {
      const card = createEmptyCard(deckId, idx++);
      const lines = pageText.split('\n');
      card.questionText = lines[0] || `Page ${page.pageNumber}`;
      card.answerText = lines.slice(1).join('\n');
      card.sourceFile = sourceFile;
      card.sourcePage = page.pageNumber;
      sheetCards.push(card);
    }
  }

  return {
    cards: sheetCards.length > 0 ? sheetCards : mcqCards,
    highlightedAnswersDetected,
    autoCroppedImages,
    mode: 'study-sheet',
  };
}
