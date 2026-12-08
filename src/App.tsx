import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Crop,
  FolderUp,
  Library,
  Play,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  DECK_COLORS,
  makeId,
  type Deck,
  type ReviewCard,
} from './types';
import {
  deleteCard,
  deleteDeck,
  listAllCards,
  listDecks,
  recordCardAttempt,
  saveCard,
  saveCardsBulk,
  saveDeck,
} from './db/storage';
import type { ImportedDeckResult } from './lib/pdfImporter';
import { ImageCropStudio } from './components/ImageCropStudio';
import { ImportView } from './components/ImportView';
import { DeckDetailView } from './components/DeckDetailView';
import { StudySession } from './components/StudySession';
import { CardEditorModal } from './components/CardEditorModal';
import { checkForUpdate, type UpdateInfo } from './lib/update';
import { openExternal } from './lib/openExternal';
import { loadSolverSettings } from './lib/solver';

type TabId = 'decks' | 'crop' | 'import';

interface ActiveStudy {
  deck: Deck;
  cards: ReviewCard[];
  mode: 'quiz' | 'flashcard';
}

export const App: React.FC = () => {
  const [tab, setTab] = useState<TabId>('decks');
  const [decks, setDecks] = useState<Deck[]>([]);
  const [cards, setCards] = useState<ReviewCard[]>([]);
  const [selectedDeckId, setSelectedDeckId] = useState<string | null>(null);
  const [activeStudy, setActiveStudy] = useState<ActiveStudy | null>(null);
  const [editingCard, setEditingCard] = useState<ReviewCard | null>(null);
  const [globalSearch, setGlobalSearch] = useState('');
  const [showNewDeckModal, setShowNewDeckModal] = useState(false);
  const [newDeckName, setNewDeckName] = useState('');
  const [newDeckSubject, setNewDeckSubject] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [showSolverTip, setShowSolverTip] = useState(
    () => loadSolverSettings().provider === 'none' && !localStorage.getItem('offline-reviewer.solverTipDismissed')
  );
  const dismissSolverTip = () => {
    localStorage.setItem('offline-reviewer.solverTipDismissed', '1');
    setShowSolverTip(false);
  };
  useEffect(() => {
    checkForUpdate().then(setUpdate).catch(() => {}); // offline or rate-limited: just skip
  }, []);

  const notify = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const reloadData = useCallback(async () => {
    const [d, c] = await Promise.all([listDecks(), listAllCards()]);
    setDecks(d);
    setCards(c);
  }, []);

  useEffect(() => {
    void reloadData();
  }, [reloadData]);

  const cardsByDeck = useMemo(() => {
    const map = new Map<string, ReviewCard[]>();
    for (const c of cards) {
      const list = map.get(c.deckId) ?? [];
      list.push(c);
      map.set(c.deckId, list);
    }
    return map;
  }, [cards]);

  const selectedDeck = useMemo(
    () => decks.find((d) => d.id === selectedDeckId) ?? null,
    [decks, selectedDeckId]
  );

  const filteredDecks = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return decks;
    return decks.filter((d) => {
      if (d.name.toLowerCase().includes(q) || d.subject.toLowerCase().includes(q)) return true;
      const dCards = cardsByDeck.get(d.id) ?? [];
      return dCards.some(
        (c) =>
          c.questionText.toLowerCase().includes(q) ||
          c.answerText.toLowerCase().includes(q)
      );
    });
  }, [decks, cardsByDeck, globalSearch]);

  const subjectGroups = useMemo(() => {
    const groups = new Map<string, Deck[]>();
    for (const d of filteredDecks) groups.set(d.subject, [...(groups.get(d.subject) ?? []), d]);
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [filteredDecks]);

  const handleCreateDeck = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newDeckName.trim();
    if (!name) return;
    const now = Date.now();
    const deck: Deck = {
      id: makeId('deck'),
      name,
      subject: newDeckSubject.trim() || 'General Reviewer',
      color: DECK_COLORS[decks.length % DECK_COLORS.length],
      createdAt: now,
      updatedAt: now,
    };
    await saveDeck(deck);
    await reloadData();
    setNewDeckName('');
    setNewDeckSubject('');
    setShowNewDeckModal(false);
    setSelectedDeckId(deck.id);
    notify(`Created deck "${deck.name}"`);
  };

  const handleDeleteDeck = async (deck: Deck) => {
    await deleteDeck(deck.id);
    if (selectedDeckId === deck.id) setSelectedDeckId(null);
    await reloadData();
    notify(`Deleted deck "${deck.name}"`);
  };

  const handleSaveCard = async (card: ReviewCard) => {
    await saveCard(card);
    await reloadData();
  };

  const handleSaveCropCards = async (deckId: string, newCards: ReviewCard[]) => {
    const deck = decks.find((d) => d.id === deckId);
    if (!deck) return;
    await saveCardsBulk(deck, newCards);
    await reloadData();
  };

  const handleImportComplete = async (results: ImportedDeckResult[]) => {
    for (const r of results) {
      await saveCardsBulk(r.deck, r.cards);
    }
    await reloadData();
  };

  const handleToggleBookmark = async (card: ReviewCard) => {
    await saveCard({ ...card, bookmarked: !card.bookmarked });
    await reloadData();
  };

  const handleDeleteCard = async (cardId: string) => {
    await deleteCard(cardId);
    await reloadData();
    notify('Card deleted');
  };

  const handleRecordAttempt = async (cardId: string, isCorrect: boolean) => {
    await recordCardAttempt(cardId, isCorrect);
    await reloadData();
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-badge">OR</div>
          <div>
            <div className="brand-title">Offline Reviewer</div>
            <div className="brand-sub">Auto-Crop &amp; Quiz Studio</div>
          </div>
        </div>

        <button
          className={`nav-btn ${tab === 'decks' && !activeStudy ? 'active' : ''}`}
          onClick={() => {
            setActiveStudy(null);
            setSelectedDeckId(null);
            setTab('decks');
          }}
        >
          <Library size={17} /> Decks ({decks.length})
        </button>

        <button
          className={`nav-btn ${tab === 'crop' && !activeStudy ? 'active' : ''}`}
          onClick={() => {
            setActiveStudy(null);
            setTab('crop');
          }}
        >
          <Crop size={17} /> Auto-Crop Studio
        </button>

        <button
          className={`nav-btn ${tab === 'import' && !activeStudy ? 'active' : ''}`}
          onClick={() => {
            setActiveStudy(null);
            setTab('import');
          }}
        >
          <FolderUp size={17} /> Import PDF / ZIP
        </button>

        <div className="sidebar-footer">
          <div>
            <strong>{cards.length}</strong> total cards offline
          </div>
          <div>Stored locally on this device. No internet needed.</div>
        </div>
      </aside>

      <main className="main-area">
        {update && (
          <div className="card-panel row update-banner">
            <span>Offline Reviewer {update.version} is available (you have {__APP_VERSION__}).</span>
            <button className="btn btn-primary btn-sm" onClick={() => void openExternal(update.downloadUrl)}>
              Download update
            </button>
            <button className="btn btn-sm" onClick={() => setUpdate(null)}>Later</button>
          </div>
        )}
        {activeStudy ? (
          <StudySession
            deck={activeStudy.deck}
            cards={activeStudy.cards}
            initialMode={activeStudy.mode}
            onRecordResult={handleRecordAttempt}
            onToggleBookmark={handleToggleBookmark}
            onSaveCard={handleSaveCard}
            onExit={() => setActiveStudy(null)}
          />
        ) : tab === 'crop' ? (
          <ImageCropStudio
            decks={decks}
            defaultDeckId={selectedDeckId ?? decks[0]?.id}
            onSaveSingleCard={async (deckId, card) => {
              await handleSaveCard({ ...card, deckId });
            }}
            onSaveMultipleCards={handleSaveCropCards}
            onNotify={notify}
          />
        ) : tab === 'import' ? (
          <ImportView
            onImportComplete={handleImportComplete}
            onBackupRestored={reloadData}
            onNotify={notify}
          />
        ) : selectedDeck ? (
          <DeckDetailView
            deck={selectedDeck}
            cards={cardsByDeck.get(selectedDeck.id) ?? []}
            onBack={() => setSelectedDeckId(null)}
            onSaveCard={handleSaveCard}
            onNotify={notify}
            onChangeSubject={async (subject) => {
              await saveDeck({ ...selectedDeck, subject, updatedAt: Date.now() });
              await reloadData();
            }}
            onStartStudy={(mode, subset) =>
              setActiveStudy({ deck: selectedDeck, cards: subset, mode })
            }
            onOpenCropForDeck={() => setTab('crop')}
            onEditCard={(c) => setEditingCard(c)}
            onDeleteCard={handleDeleteCard}
            onToggleBookmark={handleToggleBookmark}
          />
        ) : (
          <div>
            <div className="page-header">
              <div>
                <h1 className="page-title">Your Reviewer Decks</h1>
                <p className="page-sub">
                  Import professor quizzes/exams (.zip or .pdf) or snap &amp; auto-crop images into offline flashcards.
                </p>
              </div>
              <div className="row">
                <button className="btn btn-primary" onClick={() => setTab('import')}>
                  <FolderUp size={15} /> Import PDF / ZIP
                </button>
                <button className="btn btn-sky" onClick={() => setTab('crop')}>
                  <Crop size={15} /> Auto-Crop Image
                </button>
                <button className="btn" onClick={() => setShowNewDeckModal(true)}>
                  <Plus size={15} /> New Deck
                </button>
              </div>
            </div>

            {showSolverTip && (
              <div className="card-panel row update-banner">
                <span>Want step-by-step solutions automatically? Add your own free Gemini key in Import → AI Solver.</span>
                <button className="btn btn-primary btn-sm" onClick={() => { dismissSolverTip(); setTab('import'); }}>
                  Set up
                </button>
                <button className="btn btn-sm" onClick={dismissSolverTip}>Not now</button>
              </div>
            )}
            {decks.length > 0 && (
              <div style={{ position: 'relative', maxWidth: 420, marginBottom: 18 }}>
                <Search
                  size={15}
                  style={{
                    position: 'absolute',
                    left: 11,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-muted)',
                  }}
                />
                <input
                  className="input"
                  style={{ paddingLeft: 34 }}
                  placeholder="Search decks or questions across all subjects..."
                  value={globalSearch}
                  onChange={(e) => setGlobalSearch(e.target.value)}
                />
              </div>
            )}

            {filteredDecks.length === 0 ? (
              <div className="card-panel" style={{ textAlign: 'center', padding: 44 }}>
                <Library size={42} style={{ opacity: 0.55, marginBottom: 12 }} />
                <h2 style={{ margin: '0 0 8px' }}>
                  {decks.length === 0 ? 'No reviewer decks yet' : 'No matching decks'}
                </h2>
                <p style={{ color: 'var(--text-muted)', maxWidth: 460, margin: '0 auto 20px', fontSize: 14 }}>
                  Import your professor&apos;s ZIP or PDFs to automatically extract questions, highlighted answers, and cropped equations — or crop screenshots in the Auto-Crop Studio.
                </p>
                <div className="row" style={{ justifyContent: 'center' }}>
                  <button className="btn btn-primary" onClick={() => setTab('import')}>
                    <FolderUp size={15} /> Import Professor ZIP / PDFs
                  </button>
                  <button className="btn btn-sky" onClick={() => setTab('crop')}>
                    <Crop size={15} /> Open Auto-Crop Studio
                  </button>
                </div>
              </div>
            ) : (
              subjectGroups.map(([subject, subjectDecks]) => {
                const subjectCards = subjectDecks.flatMap((d) => cardsByDeck.get(d.id) ?? []);
                // Subject-wide study reuses the session UI, which only reads deck.name.
                const subjectDeck: Deck = { ...subjectDecks[0], name: subject };
                return (
              <section key={subject} className="subject-group">
                <div className="row subject-head">
                  <h2>{subject}</h2>
                  <span className="pill">{subjectDecks.length} deck{subjectDecks.length === 1 ? "" : "s"} • {subjectCards.length} cards</span>
                  <button
                    className="btn btn-primary btn-sm"
                    disabled={subjectCards.length === 0}
                    onClick={() => setActiveStudy({ deck: subjectDeck, cards: subjectCards, mode: 'quiz' })}
                  >
                    <Play size={13} /> Quiz all
                  </button>
                </div>
              <div className="grid-decks">
                {subjectDecks.map((deck) => {
                  const deckCards = cardsByDeck.get(deck.id) ?? [];
                  const answeredKeys = deckCards.filter(
                    (c) => c.choices.some((ch) => ch.isCorrect) || Boolean(c.answerText)
                  ).length;
                  const withImages = deckCards.filter(
                    (c) =>
                      c.questionImages.length > 0 ||
                      c.answerImages.length > 0 ||
                      c.choices.some((ch) => Boolean(ch.imageDataUrl))
                  ).length;
                  return (
                    <div key={deck.id} className="deck-card">
                      <div className="row" style={{ justifyContent: 'space-between' }}>
                        <div className="deck-stripe" style={{ background: deck.color }} />
                        <button
                          className="btn btn-danger btn-sm"
                          style={{ padding: '4px 7px', minHeight: 28 }}
                          title="Delete deck"
                          onClick={() => void handleDeleteDeck(deck)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                      <h3
                        className="deck-name"
                        style={{ cursor: 'pointer' }}
                        onClick={() => setSelectedDeckId(deck.id)}
                      >
                        {deck.name}
                      </h3>
                      <div className="deck-meta">
                        <span className="pill pill-green">{deckCards.length} cards</span>
                        {answeredKeys > 0 && <span className="pill">{answeredKeys} keys</span>}
                        {withImages > 0 && <span className="pill pill-sky">{withImages} imgs</span>}
                      </div>
                      <div className="row" style={{ marginTop: 'auto', paddingTop: 6 }}>
                        <button
                          className="btn btn-primary btn-sm"
                          style={{ flex: 1 }}
                          disabled={deckCards.length === 0}
                          onClick={() =>
                            setActiveStudy({ deck, cards: deckCards, mode: 'quiz' })
                          }
                        >
                          <Play size={13} /> Quiz
                        </button>
                        <button
                          className="btn btn-sky btn-sm"
                          style={{ flex: 1 }}
                          disabled={deckCards.length === 0}
                          onClick={() =>
                            setActiveStudy({ deck, cards: deckCards, mode: 'flashcard' })
                          }
                        >
                          <BookOpen size={13} /> Cards
                        </button>
                        <button
                          className="btn btn-sm"
                          onClick={() => setSelectedDeckId(deck.id)}
                        >
                          Open
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
              </section>
                );
              })
            )}
          </div>
        )}
      </main>

      <nav className="mobile-nav">
        <button
          className={tab === 'decks' && !activeStudy ? 'active' : ''}
          onClick={() => {
            setActiveStudy(null);
            setTab('decks');
          }}
        >
          <Library size={19} />
          <span>Decks</span>
        </button>
        <button
          className={tab === 'crop' && !activeStudy ? 'active' : ''}
          onClick={() => {
            setActiveStudy(null);
            setTab('crop');
          }}
        >
          <Crop size={19} />
          <span>Auto-Crop</span>
        </button>
        <button
          className={tab === 'import' && !activeStudy ? 'active' : ''}
          onClick={() => {
            setActiveStudy(null);
            setTab('import');
          }}
        >
          <FolderUp size={19} />
          <span>Import</span>
        </button>
      </nav>

      {showNewDeckModal && (
        <div className="modal-backdrop" onClick={() => setShowNewDeckModal(false)}>
          <form
            className="modal-card"
            style={{ width: 'min(440px, 100%)' }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void handleCreateDeck(e)}
          >
            <h2 style={{ margin: '0 0 14px', fontSize: 18 }}>Create New Deck</h2>
            <div style={{ marginBottom: 12 }}>
              <label className="field-label">Deck Name</label>
              <input
                className="input"
                autoFocus
                required
                placeholder="e.g. Signals & Systems Quiz 2"
                value={newDeckName}
                onChange={(e) => setNewDeckName(e.target.value)}
              />
            </div>
            <div style={{ marginBottom: 18 }}>
              <label className="field-label">Subject</label>
              <input
                className="input"
                placeholder="e.g. Signals & Systems"
                value={newDeckSubject}
                onChange={(e) => setNewDeckSubject(e.target.value)}
              />
            </div>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setShowNewDeckModal(false)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                Create Deck
              </button>
            </div>
          </form>
        </div>
      )}

      {editingCard && (
        <CardEditorModal
          card={editingCard}
          onSave={handleSaveCard}
          onClose={() => setEditingCard(null)}
          onNotify={notify}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
};
