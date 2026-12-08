export interface ChoiceOption {
  id: string;
  label: string;
  text: string;
  imageDataUrl?: string;
  isCorrect: boolean;
}

export interface CardStats {
  attempts: number;
  correct: number;
  missedStreak: number;
  lastReviewedAt?: number;
}

export interface ReviewCard {
  id: string;
  deckId: string;
  questionNumber?: number;
  questionText: string;
  questionImages: string[];
  choices: ChoiceOption[];
  answerText: string;
  answerImages: string[];
  /** Worked solution (typed, pasted from Gemini, or AI-generated). */
  solution?: string;
  /** Whether the solution's final answer matches the highlighted key. */
  solutionCheck?: 'match' | 'mismatch';
  sourceFile?: string;
  sourcePage?: number;
  bookmarked: boolean;
  stats: CardStats;
  createdAt: number;
  updatedAt: number;
}

export interface Deck {
  id: string;
  name: string;
  subject: string;
  color: string;
  sourceFile?: string;
  createdAt: number;
  updatedAt: number;
}

export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ImageFilterMode = 'original' | 'document' | 'high-contrast';

export type CropTargetSlot =
  | { kind: 'question' }
  | { kind: 'answer' }
  | { kind: 'choice'; choiceId: string };

export interface ExportBundleV1 {
  schemaVersion: 1;
  exportedAt: number;
  app: 'Offline-Reviewer-App';
  decks: Deck[];
  cards: ReviewCard[];
}

export const DECK_COLORS = [
  '#10b981', // emerald
  '#38bdf8', // sky
  '#818cf8', // indigo
  '#f59e0b', // amber
  '#f43f5e', // rose
  '#a855f7', // purple
  '#14b8a6', // teal
  '#fb923c', // orange
] as const;

export function makeId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function createEmptyCard(deckId: string, questionNumber?: number): ReviewCard {
  const now = Date.now();
  return {
    id: makeId('card'),
    deckId,
    questionNumber,
    questionText: '',
    questionImages: [],
    choices: [],
    answerText: '',
    answerImages: [],
    bookmarked: false,
    stats: {
      attempts: 0,
      correct: 0,
      missedStreak: 0,
    },
    createdAt: now,
    updatedAt: now,
  };
}
