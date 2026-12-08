import type { ReviewCard } from '../types';
import { isTauri, openExternal } from './openExternal';

export type SolverProvider = 'none' | 'ollama' | 'gemini';

export interface SolverSettings {
  provider: SolverProvider;
  ollamaModel: string;
  geminiKey: string;
  geminiModel: string;
}

const SETTINGS_KEY = 'offline-reviewer.solver';
const GEMINI_WEB_URL = 'https://gemini.google.com/app';

export function loadSolverSettings(): SolverSettings {
  const defaults: SolverSettings = {
    provider: 'none',
    ollamaModel: 'qwen3.5:9b',
    geminiKey: '',
    geminiModel: 'gemini-flash-latest',
  };
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') };
  } catch {
    return defaults;
  }
}

export function saveSolverSettings(s: SolverSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

/** The model only gets text, so image-only questions or choices can't be solved reliably. */
export function canSolve(card: ReviewCard): boolean {
  return Boolean(card.questionText.trim()) && card.choices.every((c) => c.text.trim());
}

export function buildSolvePrompt(card: ReviewCard): string {
  const choices = card.choices
    .map((c) => `${c.label}. ${c.text || '(image choice)'}`)
    .join('\n');
  return [
    'Solve this school exam question step by step. Show the formulas and computations briefly.',
    choices ? 'End with one line exactly like: FINAL ANSWER: <letter>' : 'End with one line: FINAL ANSWER: <answer>',
    '',
    card.questionText || '(question is an image)',
    choices,
  ].join('\n');
}

/** Letter after "FINAL ANSWER:" (last occurrence), uppercased, or null. */
export function finalLetter(solution: string): string | null {
  const all = [...solution.matchAll(/FINAL ANSWER:\s*\**\s*\(?([A-H])\b/gi)];
  return all.length ? all[all.length - 1][1].toUpperCase() : null;
}

/** Compares the solution's final letter with the highlighted answer key. */
export function checkAgainstKey(card: ReviewCard, solution: string): ReviewCard['solutionCheck'] {
  const keys = card.choices.filter((c) => c.isCorrect).map((c) => c.label.toUpperCase());
  const got = finalLetter(solution);
  if (!keys.length || !got) return undefined;
  return keys.includes(got) ? 'match' : 'mismatch';
}

export async function solveCard(card: ReviewCard, s: SolverSettings): Promise<string> {
  if (!canSolve(card)) throw new Error('This question or its choices are images only; use Ask Gemini and attach the picture.');
  const prompt = buildSolvePrompt(card);
  if (s.provider === 'ollama') {
    const body = JSON.stringify({
      model: s.ollamaModel,
      stream: false,
      think: false,
      // Small context keeps a 9B model fully on an 8 GB GPU (default can be 256K and spill to CPU).
      options: { num_ctx: 8192 },
      messages: [{ role: 'user', content: prompt }],
    });
    // Desktop goes through Rust: Ollama rejects the webview's http://tauri.localhost origin.
    const raw = isTauri()
      ? await (await import('@tauri-apps/api/core')).invoke<string>('ollama_chat', { body })
      : await (await fetch('http://127.0.0.1:11434/api/chat', { method: 'POST', body })).text();
    const json = JSON.parse(raw);
    if (json.error) throw new Error(json.error);
    return String(json.message?.content ?? '').trim();
  }
  if (s.provider === 'gemini') {
    if (!s.geminiKey) throw new Error('Add your Gemini API key in Settings.');
    const send = () => fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(s.geminiModel)}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': s.geminiKey },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        signal: AbortSignal.timeout(120_000),
      }
    );
    let res = await send();
    // Free tier is rate-limited per minute: wait and retry a couple of times.
    for (let i = 0; i < 2 && res.status === 429; i++) {
      await new Promise((r) => setTimeout(r, 15_000));
      res = await send();
    }
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message ?? `Gemini error ${res.status}`);
    return String(json.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('') ?? '').trim();
  }
  throw new Error('Pick an AI solver in Settings first.');
}

/** Copies the question as a prompt, then opens Gemini on the web (no login needed). */
export async function askGeminiWeb(card: ReviewCard): Promise<void> {
  const prompt = buildSolvePrompt(card);
  try {
    await navigator.clipboard.writeText(prompt);
  } catch {
    // Some WebViews block the async clipboard API; fall back to the legacy copy command.
    const ta = document.createElement('textarea');
    ta.value = prompt;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  await openExternal(GEMINI_WEB_URL);
}

/** Reads a solution the user copied from Gemini; null if the clipboard is blocked or holds our own prompt. */
export async function readCopiedSolution(card: ReviewCard): Promise<string | null> {
  try {
    const text = (await navigator.clipboard.readText()).trim();
    return text && text !== buildSolvePrompt(card).trim() ? text : null;
  } catch {
    return null;
  }
}
