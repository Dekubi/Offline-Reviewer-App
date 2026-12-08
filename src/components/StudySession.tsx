import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Eye,
  RotateCcw,
  Shuffle,
  ExternalLink,
  ClipboardPaste,
  XCircle,
  ZoomIn,
} from 'lucide-react';
import { askGeminiWeb, checkAgainstKey, readCopiedSolution } from '../lib/solver';
import type { ChoiceOption, Deck, ReviewCard } from '../types';

interface StudySessionProps {
  deck: Deck;
  cards: ReviewCard[];
  initialMode: 'quiz' | 'flashcard';
  onRecordResult: (cardId: string, isCorrect: boolean) => Promise<void>;
  onToggleBookmark: (card: ReviewCard) => Promise<void>;
  onSaveCard: (card: ReviewCard) => Promise<void>;
  onExit: () => void;
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export const StudySession: React.FC<StudySessionProps> = ({
  deck,
  cards,
  initialMode,
  onRecordResult,
  onToggleBookmark,
  onSaveCard,
  onExit,
}) => {
  const [mode, setMode] = useState<'quiz' | 'flashcard'>(initialMode);
  const [shuffleOrder, setShuffleOrder] = useState<boolean>(true);
  const [queue, setQueue] = useState<ReviewCard[]>(() =>
    initialMode === 'quiz' ? shuffleArray(cards) : [...cards]
  );
  const [index, setIndex] = useState(0);
  const [selectedChoiceId, setSelectedChoiceId] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  // Solutions pasted during this session (the queue holds copies of the cards).
  const [pasted, setPasted] = useState<Record<string, Pick<ReviewCard, 'solution' | 'solutionCheck'>>>({});
  const [askedGemini, setAskedGemini] = useState(false);
  const [correctCount, setCorrectCount] = useState(0);
  const [missedIds, setMissedIds] = useState<string[]>([]);
  const [finished, setFinished] = useState(false);
  const [zoomImage, setZoomImage] = useState<string | null>(null);

  const currentCard = queue[index];

  const displayedChoices: ChoiceOption[] = useMemo(() => {
    if (!currentCard) return [];
    return currentCard.choices;
  }, [currentCard]);

  const hasAnswerKey = useMemo(
    () => displayedChoices.some((c) => c.isCorrect),
    [displayedChoices]
  );

  const handleRestart = (subset?: ReviewCard[]) => {
    const base = subset ?? cards;
    setQueue(shuffleOrder ? shuffleArray(base) : [...base]);
    setIndex(0);
    setSelectedChoiceId(null);
    setRevealed(false);
    setCorrectCount(0);
    setMissedIds([]);
    setFinished(false);
  };

  const handleChooseOption = async (choice: ChoiceOption) => {
    if (selectedChoiceId || !currentCard) return;
    setSelectedChoiceId(choice.id);
    setRevealed(true);
    if (hasAnswerKey) {
      const ok = choice.isCorrect;
      if (ok) {
        setCorrectCount((c) => c + 1);
      } else {
        setMissedIds((prev) => (prev.includes(currentCard.id) ? prev : [...prev, currentCard.id]));
      }
      await onRecordResult(currentCard.id, ok);
    }
  };

  const handleSelfGrade = async (gotIt: boolean) => {
    if (!currentCard) return;
    if (gotIt) {
      setCorrectCount((c) => c + 1);
    } else {
      setMissedIds((prev) => (prev.includes(currentCard.id) ? prev : [...prev, currentCard.id]));
    }
    await onRecordResult(currentCard.id, gotIt);
    goNext();
  };

  const goNext = () => {
    if (index + 1 >= queue.length) {
      setFinished(true);
    } else {
      setIndex((i) => i + 1);
      setSelectedChoiceId(null);
      setRevealed(false);
    }
  };

  // Keyboard shortcuts for fast desktop studying
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (zoomImage) {
        if (e.key === 'Escape') setZoomImage(null);
        return;
      }
      if (finished || !currentCard) return;
      if (e.key === ' ' || e.key === 'Enter') {
        if (mode === 'flashcard' && !revealed) {
          e.preventDefault();
          setRevealed(true);
        } else if (revealed) {
          e.preventDefault();
          goNext();
        }
      } else if (mode === 'quiz' && !selectedChoiceId) {
        const idx = ['1', '2', '3', '4', '5'].indexOf(e.key);
        const letterIdx = ['a', 'b', 'c', 'd', 'e'].indexOf(e.key.toLowerCase());
        const pick = idx >= 0 ? idx : letterIdx;
        if (pick >= 0 && pick < displayedChoices.length) {
          void handleChooseOption(displayedChoices[pick]);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (queue.length === 0) {
    return (
      <div className="study-card" style={{ textAlign: 'center' }}>
        <h2>No cards to study yet</h2>
        <p style={{ color: 'var(--text-muted)' }}>Add or import cards into {deck.name} first.</p>
        <button className="btn btn-primary" onClick={onExit}>
          Back to Deck
        </button>
      </div>
    );
  }

  if (finished) {
    const accuracy = Math.round((correctCount / Math.max(1, queue.length)) * 100);
    const missedCards = queue.filter((c) => missedIds.includes(c.id));
    return (
      <div className="study-card" style={{ textAlign: 'center' }}>
        <h1 className="page-title" style={{ marginBottom: 8 }}>
          Session Complete
        </h1>
        <p className="page-sub" style={{ marginBottom: 20 }}>
          {deck.name} — {queue.length} cards reviewed
        </p>
        <div
          style={{
            fontSize: 44,
            fontWeight: 800,
            color: accuracy >= 75 ? 'var(--accent)' : 'var(--warn)',
            marginBottom: 8,
          }}
        >
          {correctCount} / {queue.length} ({accuracy}%)
        </div>
        <div className="row" style={{ justifyContent: 'center', marginTop: 22 }}>
          {missedCards.length > 0 && (
            <button
              className="btn btn-primary"
              onClick={() => handleRestart(missedCards)}
            >
              <RotateCcw size={15} /> Retry {missedCards.length} Missed Card(s)
            </button>
          )}
          <button className="btn" onClick={() => handleRestart()}>
            <Shuffle size={15} /> Study Again
          </button>
          <button className="btn" onClick={onExit}>
            <ArrowLeft size={15} /> Back to Deck
          </button>
        </div>
      </div>
    );
  }

  const pct = Math.round(((index + 1) / queue.length) * 100);

  return (
    <div>
      <div className="page-header" style={{ maxWidth: 820, margin: '0 auto 14px' }}>
        <div className="row">
          <button className="btn btn-sm" onClick={onExit}>
            <ArrowLeft size={15} /> Back
          </button>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>{deck.name}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Card {index + 1} of {queue.length} • Score: {correctCount}
            </div>
          </div>
        </div>
        <div className="row">
          <button
            className={`btn btn-sm ${mode === 'quiz' ? 'btn-primary' : ''}`}
            onClick={() => {
              setMode('quiz');
              setSelectedChoiceId(null);
              setRevealed(false);
            }}
          >
            Quiz
          </button>
          <button
            className={`btn btn-sm ${mode === 'flashcard' ? 'btn-primary' : ''}`}
            onClick={() => {
              setMode('flashcard');
              setSelectedChoiceId(null);
              setRevealed(false);
            }}
          >
            Flashcard
          </button>
          <button
            className={`btn btn-sm ${shuffleOrder ? 'btn-sky' : ''}`}
            onClick={() => {
              const next = !shuffleOrder;
              setShuffleOrder(next);
              setQueue(next ? shuffleArray(cards) : [...cards]);
              setIndex(0);
              setSelectedChoiceId(null);
              setRevealed(false);
            }}
            title="Toggle shuffle"
          >
            <Shuffle size={14} />
          </button>
        </div>
      </div>

      <div style={{ maxWidth: 820, margin: '0 auto 16px' }}>
        <div className="progress-bar">
          <div className="progress-fill" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div className="study-card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 14 }}>
          <div className="row">
            {currentCard.questionNumber !== undefined && (
              <span className="pill pill-sky">#{currentCard.questionNumber}</span>
            )}
            {currentCard.sourcePage !== undefined && (
              <span className="pill">Page {currentCard.sourcePage}</span>
            )}
          </div>
          <button
            className={`btn btn-sm ${currentCard.bookmarked ? 'btn-primary' : ''}`}
            onClick={() => void onToggleBookmark(currentCard)}
          >
            <Bookmark size={14} /> {currentCard.bookmarked ? 'Bookmarked' : 'Bookmark'}
          </button>
        </div>

        <div style={{ fontSize: 18, fontWeight: 600, lineHeight: 1.5, whiteSpace: 'pre-wrap', marginBottom: 16 }}>
          {currentCard.questionText}
        </div>

        {currentCard.questionImages.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 18 }}>
            {currentCard.questionImages.map((src, i) => (
              <div key={i} style={{ position: 'relative', display: 'inline-block' }}>
                <img
                  src={src}
                  alt={`Question figure ${i + 1}`}
                  className="preview-img"
                  style={{ maxHeight: 360, cursor: 'zoom-in' }}
                  onClick={() => setZoomImage(src)}
                />
                <span
                  className="pill"
                  style={{ position: 'absolute', bottom: 8, right: 8, background: 'rgba(11,17,32,0.85)' }}
                >
                  <ZoomIn size={12} /> Tap to zoom
                </span>
              </div>
            ))}
          </div>
        )}

        {mode === 'quiz' && displayedChoices.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {displayedChoices.map((ch) => {
              let cls = 'choice-btn';
              if (revealed) {
                if (ch.isCorrect) cls += ' correct';
                else if (selectedChoiceId === ch.id && hasAnswerKey) cls += ' wrong';
              }
              return (
                <button
                  key={ch.id}
                  className={cls}
                  disabled={Boolean(selectedChoiceId)}
                  onClick={() => void handleChooseOption(ch)}
                >
                  <span className="choice-badge">{ch.label}</span>
                  <div style={{ flex: 1 }}>
                    {ch.text && <div style={{ fontSize: 15, lineHeight: 1.4 }}>{ch.text}</div>}
                    {ch.imageDataUrl && (
                      <img
                        src={ch.imageDataUrl}
                        alt={`Choice ${ch.label}`}
                        className="preview-img"
                        style={{ maxHeight: 130, marginTop: ch.text ? 6 : 0 }}
                      />
                    )}
                  </div>
                  {revealed && ch.isCorrect && <CheckCircle2 size={20} color="#10b981" />}
                  {revealed && selectedChoiceId === ch.id && hasAnswerKey && !ch.isCorrect && (
                    <XCircle size={20} color="#f43f5e" />
                  )}
                </button>
              );
            })}

            {!hasAnswerKey && revealed && (
              <div className="pill pill-warn" style={{ alignSelf: 'flex-start', marginTop: 6 }}>
                No highlighted answer key on this card — edit card to mark the correct choice.
              </div>
            )}
          </div>
        ) : (
          !revealed && (
            <button
              className="btn btn-primary"
              style={{ width: '100%', padding: 14, fontSize: 15 }}
              onClick={() => setRevealed(true)}
            >
              <Eye size={17} /> Reveal Answer / Solution
            </button>
          )
        )}

        {revealed && (
          <div
            className="card-panel"
            style={{
              marginTop: 18,
              borderColor: 'rgba(16, 185, 129, 0.4)',
              background: 'rgba(16, 185, 129, 0.08)',
            }}
          >
            <div className="field-label" style={{ color: 'var(--accent)' }}>
              Answer / Solution
            </div>
            {currentCard.answerText ? (
              <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5, fontSize: 15 }}>
                {currentCard.answerText}
              </div>
            ) : (
              <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>
                {displayedChoices.find((c) => c.isCorrect)
                  ? `Correct choice: ${displayedChoices.find((c) => c.isCorrect)?.label}`
                  : 'No written solution attached yet.'}
              </div>
            )}

            {currentCard.answerImages.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
                {currentCard.answerImages.map((src, i) => (
                  <img
                    key={i}
                    src={src}
                    alt={`Solution ${i + 1}`}
                    className="preview-img"
                    style={{ maxHeight: 340, cursor: 'zoom-in' }}
                    onClick={() => setZoomImage(src)}
                  />
                ))}
              </div>
            )}

            {(() => {
              const sol = { ...currentCard, ...pasted[currentCard.id] };
              const savePasted = async () => {
                // Clipboard read is blocked in some WebViews: fall back to a paste box.
                const text = (await readCopiedSolution(currentCard)) ?? window.prompt('Paste the solution from Gemini:')?.trim();
                if (!text) return;
                const patch = { solution: text, solutionCheck: checkAgainstKey(currentCard, text) };
                await onSaveCard({ ...currentCard, ...patch, updatedAt: Date.now() });
                setPasted((p) => ({ ...p, [currentCard.id]: patch }));
              };
              return sol.solution ? (
              <div style={{ marginTop: 14 }}>
                <div className="field-label" style={{ color: 'var(--accent)' }}>
                  Step-by-step Solution{' '}
                  {sol.solutionCheck === 'match' && <span className="pill pill-green">✓ matches answer key</span>}
                  {sol.solutionCheck === 'mismatch' && (
                    <span className="pill" style={{ color: '#f59e0b' }}>⚠ disagrees with answer key, double-check</span>
                  )}
                </div>
                <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5, fontSize: 14 }}>{sol.solution}</div>
              </div>
            ) : (
              <div className="row" style={{ marginTop: 12 }}>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    setAskedGemini(true);
                    askGeminiWeb(currentCard).catch(() => {});
                  }}
                >
                  <ExternalLink size={13} /> Ask Gemini for a solution (question copied)
                </button>
                {askedGemini && (
                  <button className="btn btn-primary btn-sm" onClick={() => void savePasted()}>
                    <ClipboardPaste size={13} /> Save copied solution
                  </button>
                )}
              </div>
              );
            })()}
          </div>
        )}

        {revealed && (
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 18 }}>
            {mode === 'flashcard' || !hasAnswerKey ? (
              <>
                <button className="btn btn-danger" onClick={() => void handleSelfGrade(false)}>
                  <XCircle size={15} /> Review Again
                </button>
                <button className="btn btn-primary" onClick={() => void handleSelfGrade(true)}>
                  <CheckCircle2 size={15} /> Got It
                </button>
              </>
            ) : (
              <button className="btn btn-primary" onClick={goNext}>
                {index + 1 >= queue.length ? 'Finish Quiz' : 'Next Question'} <ArrowRight size={15} />
              </button>
            )}
          </div>
        )}
      </div>

      {zoomImage && (
        <div className="modal-backdrop" onClick={() => setZoomImage(null)}>
          <img
            src={zoomImage}
            alt="Zoomed"
            style={{
              maxWidth: '94vw',
              maxHeight: '90vh',
              borderRadius: 12,
              background: '#ffffff',
              objectFit: 'contain',
            }}
          />
        </div>
      )}
    </div>
  );
};
