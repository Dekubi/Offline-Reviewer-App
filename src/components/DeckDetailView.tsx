import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  Crop,
  Edit3,
  Image as ImageIcon,
  Play,
  Plus,
  Search,
  Share2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { createEmptyCard, type Deck, type ReviewCard } from '../types';
import { exportBackupBundle } from '../db/storage';
import { shareJson } from '../lib/download';
import { canSolve, checkAgainstKey, loadSolverSettings, solveCard } from '../lib/solver';

interface DeckDetailViewProps {
  deck: Deck;
  cards: ReviewCard[];
  onBack: () => void;
  onStartStudy: (mode: 'quiz' | 'flashcard', filteredCards: ReviewCard[]) => void;
  onOpenCropForDeck: () => void;
  onEditCard: (card: ReviewCard) => void;
  onDeleteCard: (cardId: string) => Promise<void>;
  onToggleBookmark: (card: ReviewCard) => Promise<void>;
  onChangeSubject: (subject: string) => Promise<void>;
  onSaveCard: (card: ReviewCard) => Promise<void>;
  onNotify: (msg: string) => void;
}

type CardFilter = 'all' | 'images' | 'bookmarked' | 'missed' | 'mcq';

export const DeckDetailView: React.FC<DeckDetailViewProps> = ({
  deck,
  cards,
  onBack,
  onStartStudy,
  onOpenCropForDeck,
  onEditCard,
  onDeleteCard,
  onToggleBookmark,
  onChangeSubject,
  onSaveCard,
  onNotify,
}) => {
  const [solveProgress, setSolveProgress] = useState<string | null>(null);
  const solverReady = loadSolverSettings().provider !== 'none';
  const unsolved = cards.filter((c) => !c.solution && canSolve(c));
  // Solve all runs for minutes; read the latest copy of each card so edits made meanwhile aren't overwritten.
  const latestCards = useRef(cards);
  latestCards.current = cards;

  const handleSolveAll = async () => {
    const settings = loadSolverSettings();
    let done = 0;
    try {
      for (const card of unsolved) {
        setSolveProgress(`Solving ${done + 1}/${unsolved.length}…`);
        const solution = await solveCard(card, settings);
        const latest = latestCards.current.find((c) => c.id === card.id);
        if (!latest || latest.solution) continue;
        await onSaveCard({ ...latest, solution, solutionCheck: checkAgainstKey(latest, solution), updatedAt: Date.now() });
        done++;
      }
      onNotify(`Solved ${done} cards.`);
    } catch (err) {
      onNotify(`Stopped after ${done} cards: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSolveProgress(null);
    }
  };

  const handleExportDeck = async () => {
    try {
      const bundle = await exportBackupBundle([deck.id]);
      await shareJson(bundle, `${deck.name.replace(/[^\w -]+/g, '').trim() || 'deck'}.reviewer.json`, deck.name);
      onNotify('Deck shared with its solutions. Classmates import it from the Import tab.');
    } catch (err) {
      onNotify(`Share failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<CardFilter>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cards.filter((c) => {
      if (filter === 'images') {
        const hasImg =
          c.questionImages.length > 0 ||
          c.answerImages.length > 0 ||
          c.choices.some((ch) => Boolean(ch.imageDataUrl));
        if (!hasImg) return false;
      } else if (filter === 'bookmarked' && !c.bookmarked) {
        return false;
      } else if (filter === 'missed' && c.stats.missedStreak === 0) {
        return false;
      } else if (filter === 'mcq' && c.choices.length < 2) {
        return false;
      }

      if (!q) return true;
      return (
        c.questionText.toLowerCase().includes(q) ||
        c.answerText.toLowerCase().includes(q) ||
        c.choices.some((ch) => ch.text.toLowerCase().includes(q))
      );
    });
  }, [cards, query, filter]);

  const mcqCount = cards.filter((c) => c.choices.length >= 2).length;
  const imgCount = cards.filter(
    (c) =>
      c.questionImages.length > 0 ||
      c.answerImages.length > 0 ||
      c.choices.some((ch) => Boolean(ch.imageDataUrl))
  ).length;

  return (
    <div>
      <div className="page-header">
        <div className="row">
          <button className="btn btn-sm" onClick={onBack}>
            <ArrowLeft size={15} /> Decks
          </button>
          <div>
            <h1 className="page-title">{deck.name}</h1>
            <p className="page-sub">
              <button
                className="btn btn-sm"
                title="Change course/subject"
                onClick={() => {
                  const next = window.prompt('Course / subject for this deck:', deck.subject)?.trim();
                  if (next && next !== deck.subject) void onChangeSubject(next);
                }}
              >
                <Edit3 size={12} /> {deck.subject}
              </button>{' '}
              • {cards.length} cards • {mcqCount} MCQs • {imgCount} with cropped images
            </p>
          </div>
        </div>
        <div className="row">
          <button
            className="btn btn-primary"
            disabled={filtered.length === 0}
            onClick={() => onStartStudy('quiz', filtered)}
          >
            <Play size={15} /> Quiz ({filtered.length})
          </button>
          <button
            className="btn btn-sky"
            disabled={filtered.length === 0}
            onClick={() => onStartStudy('flashcard', filtered)}
          >
            <BookOpen size={15} /> Flashcards
          </button>
          <button className="btn" onClick={onOpenCropForDeck}>
            <Crop size={15} /> Add &amp; Auto-Crop
          </button>
          <button
            className="btn"
            onClick={() => onEditCard(createEmptyCard(deck.id, cards.length + 1))}
          >
            <Plus size={15} /> New Card
          </button>
          {solverReady && (
            <button className="btn btn-sky" disabled={Boolean(solveProgress) || unsolved.length === 0} onClick={() => void handleSolveAll()}>
              <Sparkles size={15} /> {solveProgress ?? `Solve all (${unsolved.length})`}
            </button>
          )}
          <button className="btn" onClick={() => void handleExportDeck()}>
            <Share2 size={15} /> Share deck
          </button>
        </div>
      </div>

      <div className="row" style={{ marginBottom: 16 }}>
        <div style={{ position: 'relative', flex: '1 1 240px' }}>
          <Search
            size={15}
            style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }}
          />
          <input
            className="input"
            style={{ paddingLeft: 34 }}
            placeholder="Search questions, choices, or formulas..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {(['all', 'mcq', 'images', 'bookmarked', 'missed'] as CardFilter[]).map((f) => (
          <button
            key={f}
            className={`btn btn-sm ${filter === f ? 'btn-primary' : ''}`}
            onClick={() => setFilter(f)}
          >
            {f === 'all'
              ? 'All'
              : f === 'mcq'
                ? 'MCQs'
                : f === 'images'
                  ? 'With Images'
                  : f === 'bookmarked'
                    ? 'Bookmarked'
                    : 'Missed'}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="card-panel" style={{ textAlign: 'center', padding: 36, color: 'var(--text-muted)' }}>
          No cards match your filter. Add a card or use Auto-Crop Studio!
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {filtered.map((card) => {
            const correctChoice = card.choices.find((c) => c.isCorrect);
            const totalImgs =
              card.questionImages.length +
              card.answerImages.length +
              card.choices.filter((ch) => Boolean(ch.imageDataUrl)).length;
            return (
              <div key={card.id} className="card-panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div style={{ flex: 1 }}>
                    <div className="row" style={{ marginBottom: 6 }}>
                      {card.questionNumber !== undefined && (
                        <span className="pill pill-sky">#{card.questionNumber}</span>
                      )}
                      {card.choices.length > 0 && (
                        <span className="pill">{card.choices.length} choices</span>
                      )}
                      {correctChoice && (
                        <span className="pill pill-green">Ans: {correctChoice.label}</span>
                      )}
                      {totalImgs > 0 && (
                        <span className="pill pill-sky">
                          <ImageIcon size={11} /> {totalImgs} img
                        </span>
                      )}
                      {card.sourcePage !== undefined && (
                        <span className="pill">p.{card.sourcePage}</span>
                      )}
                    </div>
                    <div style={{ fontSize: 15, fontWeight: 600, lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>
                      {card.questionText}
                    </div>
                  </div>
                  <div className="row" style={{ flexShrink: 0 }}>
                    <button
                      className={`btn btn-sm ${card.bookmarked ? 'btn-primary' : ''}`}
                      title="Bookmark"
                      onClick={() => void onToggleBookmark(card)}
                    >
                      <Bookmark size={14} />
                    </button>
                    <button className="btn btn-sm" title="Edit card" onClick={() => onEditCard(card)}>
                      <Edit3 size={14} />
                    </button>
                    <button
                      className="btn btn-danger btn-sm"
                      title="Delete card"
                      onClick={() => void onDeleteCard(card.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {card.questionImages.length > 0 && (
                  <div className="row">
                    {card.questionImages.map((src, i) => (
                      <img key={i} src={src} alt="Question" className="preview-img" style={{ maxHeight: 110 }} />
                    ))}
                  </div>
                )}

                {card.choices.length > 0 && (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                      gap: 6,
                    }}
                  >
                    {card.choices.map((ch) => (
                      <div
                        key={ch.id}
                        style={{
                          padding: '7px 10px',
                          borderRadius: 8,
                          fontSize: 13,
                          background: ch.isCorrect ? 'rgba(16, 185, 129, 0.14)' : '#0d1526',
                          border: `1px solid ${ch.isCorrect ? 'rgba(16, 185, 129, 0.5)' : 'var(--border)'}`,
                        }}
                      >
                        <strong>{ch.label}.</strong> {ch.text}
                        {ch.imageDataUrl && (
                          <img
                            src={ch.imageDataUrl}
                            alt={`Choice ${ch.label}`}
                            className="preview-img"
                            style={{ display: 'block', maxHeight: 75, marginTop: 4 }}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
