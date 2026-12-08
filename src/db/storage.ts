import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Deck, ExportBundleV1, ReviewCard } from '../types';

interface ReviewerDBSchema extends DBSchema {
  decks: {
    key: string;
    value: Deck;
  };
  cards: {
    key: string;
    value: ReviewCard;
    indexes: {
      'by-deck': string;
    };
  };
}

const DB_NAME = 'offline-reviewer-db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<ReviewerDBSchema>> | null = null;

function getDb(): Promise<IDBPDatabase<ReviewerDBSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<ReviewerDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('decks')) {
          db.createObjectStore('decks', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('cards')) {
          const cardStore = db.createObjectStore('cards', { keyPath: 'id' });
          cardStore.createIndex('by-deck', 'deckId');
        }
      },
    });
  }
  return dbPromise;
}

export async function listDecks(): Promise<Deck[]> {
  const db = await getDb();
  const decks = await db.getAll('decks');
  return decks.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveDeck(deck: Deck): Promise<void> {
  const db = await getDb();
  await db.put('decks', { ...deck, updatedAt: Date.now() });
}

export async function deleteDeck(deckId: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['decks', 'cards'], 'readwrite');
  await tx.objectStore('decks').delete(deckId);
  const cardIndex = tx.objectStore('cards').index('by-deck');
  const keys = await cardIndex.getAllKeys(deckId);
  for (const key of keys) {
    await tx.objectStore('cards').delete(key);
  }
  await tx.done;
}

export async function listAllCards(): Promise<ReviewCard[]> {
  const db = await getDb();
  const cards = await db.getAll('cards');
  return cards.sort((a, b) => {
    if (a.deckId !== b.deckId) return a.deckId.localeCompare(b.deckId);
    const numA = a.questionNumber ?? Number.MAX_SAFE_INTEGER;
    const numB = b.questionNumber ?? Number.MAX_SAFE_INTEGER;
    if (numA !== numB) return numA - numB;
    return a.createdAt - b.createdAt;
  });
}

export async function listCardsByDeck(deckId: string): Promise<ReviewCard[]> {
  const db = await getDb();
  const cards = await db.getAllFromIndex('cards', 'by-deck', deckId);
  return cards.sort((a, b) => {
    const numA = a.questionNumber ?? Number.MAX_SAFE_INTEGER;
    const numB = b.questionNumber ?? Number.MAX_SAFE_INTEGER;
    if (numA !== numB) return numA - numB;
    return a.createdAt - b.createdAt;
  });
}

export async function saveCard(card: ReviewCard): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['cards', 'decks'], 'readwrite');
  const now = Date.now();
  await tx.objectStore('cards').put({ ...card, updatedAt: now });
  const deck = await tx.objectStore('decks').get(card.deckId);
  if (deck) {
    await tx.objectStore('decks').put({ ...deck, updatedAt: now });
  }
  await tx.done;
}

export async function saveCardsBulk(deck: Deck, cards: ReviewCard[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['decks', 'cards'], 'readwrite');
  const now = Date.now();
  await tx.objectStore('decks').put({ ...deck, updatedAt: now });
  const cardStore = tx.objectStore('cards');
  for (const card of cards) {
    await cardStore.put({ ...card, deckId: deck.id, updatedAt: now });
  }
  await tx.done;
}

export async function deleteCard(cardId: string): Promise<void> {
  const db = await getDb();
  await db.delete('cards', cardId);
}

export async function recordCardAttempt(cardId: string, isCorrect: boolean): Promise<ReviewCard | undefined> {
  const db = await getDb();
  const card = await db.get('cards', cardId);
  if (!card) return undefined;
  const updated: ReviewCard = {
    ...card,
    stats: {
      attempts: card.stats.attempts + 1,
      correct: card.stats.correct + (isCorrect ? 1 : 0),
      missedStreak: isCorrect ? 0 : card.stats.missedStreak + 1,
      lastReviewedAt: Date.now(),
    },
    updatedAt: Date.now(),
  };
  await db.put('cards', updated);
  return updated;
}

export async function exportBackupBundle(deckIds?: string[]): Promise<ExportBundleV1> {
  const allDecks = await listDecks();
  const decks = deckIds ? allDecks.filter((d) => deckIds.includes(d.id)) : allDecks;
  const selectedIds = new Set(decks.map((d) => d.id));
  const allCards = await listAllCards();
  const cards = allCards.filter((c) => selectedIds.has(c.deckId));
  return {
    schemaVersion: 1,
    exportedAt: Date.now(),
    app: 'Offline-Reviewer-App',
    decks,
    cards,
  };
}

export async function importBackupBundle(bundle: ExportBundleV1): Promise<{ decksImported: number; cardsImported: number }> {
  if (!bundle || bundle.schemaVersion !== 1 || !Array.isArray(bundle.decks) || !Array.isArray(bundle.cards)) {
    throw new Error('Invalid reviewer backup file format.');
  }
  const db = await getDb();
  const tx = db.transaction(['decks', 'cards'], 'readwrite');
  for (const deck of bundle.decks) {
    await tx.objectStore('decks').put(deck);
  }
  for (const card of bundle.cards) {
    await tx.objectStore('cards').put(card);
  }
  await tx.done;
  return { decksImported: bundle.decks.length, cardsImported: bundle.cards.length };
}
