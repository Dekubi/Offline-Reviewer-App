import { describe, expect, it } from 'vitest';
import { canSolve, checkAgainstKey, finalLetter } from './solver';
import { createEmptyCard } from '../types';

const card = {
  ...createEmptyCard('d'),
  choices: ['A', 'B', 'C'].map((label) => ({ id: label, label, text: label, isCorrect: label === 'B' })),
};

describe('solver answer check', () => {
  it('reads the last FINAL ANSWER letter', () => {
    expect(finalLetter('step… FINAL ANSWER: a\nwait, FINAL ANSWER: **(B)**')).toBe('B');
    expect(finalLetter('no final line')).toBeNull();
  });
  it('compares with the highlighted key', () => {
    expect(checkAgainstKey(card, 'FINAL ANSWER: B')).toBe('match');
    expect(checkAgainstKey(card, 'FINAL ANSWER: C')).toBe('mismatch');
    expect(checkAgainstKey({ ...card, choices: [] }, 'FINAL ANSWER: B')).toBeUndefined();
  });
});

describe('solver edge cases', () => {
  it('accepts lowercase final line and any of several keys', () => {
    expect(finalLetter('Final Answer: c')).toBe('C');
    const multi = { ...card, choices: card.choices.map((c) => ({ ...c, isCorrect: c.label !== 'A' })) };
    expect(checkAgainstKey(multi, 'FINAL ANSWER: C')).toBe('match');
  });
  it('refuses image-only questions or choices', () => {
    expect(canSolve({ ...card, questionText: 'q' })).toBe(true);
    expect(canSolve({ ...card, questionText: '' })).toBe(false);
    expect(canSolve({ ...card, questionText: 'q', choices: [{ ...card.choices[0], text: '' }] })).toBe(false);
  });
});
