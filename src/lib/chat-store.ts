import AsyncStorage from '@react-native-async-storage/async-storage';

import type { ChatSource, TurnStatus } from './chat';

export const CHAT_KEY = 'pfs.chat';

/**
 * A turn that got an answer from the server: the question, the answer, the sources it cites and
 * how it ended. Offline turns never reached the server and are not saved.
 */
export interface SavedTurn {
  question: string;
  answer: string;
  sources: ChatSource[];
  status: Exclude<TurnStatus, 'streaming' | 'offline'>;
}

/** The last conversation and when it was saved (ISO timestamp, `null` when nothing is saved). */
export interface SavedChat {
  turns: SavedTurn[];
  savedAt: string | null;
}

const STATUSES: readonly string[] = ['done', 'error', 'rateLimited'];

const EMPTY: SavedChat = { turns: [], savedAt: null };

function isSavedTurn(value: unknown): value is SavedTurn {
  if (!value || typeof value !== 'object') return false;
  const t = value as Partial<SavedTurn>;
  return (
    typeof t.question === 'string' &&
    typeof t.answer === 'string' &&
    Array.isArray(t.sources) &&
    typeof t.status === 'string' &&
    STATUSES.includes(t.status)
  );
}

/** Stores the conversation with the current time and returns that time. */
export async function saveChat(turns: SavedTurn[]): Promise<string> {
  const savedAt = new Date().toISOString();
  await AsyncStorage.setItem(CHAT_KEY, JSON.stringify({ turns, savedAt }));
  return savedAt;
}

/** The saved conversation; empty when nothing is saved, the value is unreadable or storage fails. */
export async function loadChat(): Promise<SavedChat> {
  try {
    const raw = await AsyncStorage.getItem(CHAT_KEY);
    if (raw === null) return EMPTY;
    const entry = JSON.parse(raw) as Partial<SavedChat> | null;
    if (
      !entry ||
      typeof entry !== 'object' ||
      !Array.isArray(entry.turns) ||
      typeof entry.savedAt !== 'string'
    ) {
      return EMPTY;
    }
    return { turns: entry.turns.filter(isSavedTurn), savedAt: entry.savedAt };
  } catch {
    return EMPTY;
  }
}

export async function clearChat(): Promise<void> {
  await AsyncStorage.removeItem(CHAT_KEY);
}
