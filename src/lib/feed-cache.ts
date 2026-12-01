import AsyncStorage from '@react-native-async-storage/async-storage';

import type { TodayFeed } from './api';

export const FEED_KEY = 'pfs.feed';

/** The last feed fetched, the topics it was fetched for, and when (ISO timestamp). */
export interface CachedFeed {
  feed: TodayFeed;
  topics: string[];
  savedAt: string;
}

export async function saveFeed(feed: TodayFeed, topics: string[]): Promise<void> {
  const entry: CachedFeed = { feed, topics, savedAt: new Date().toISOString() };
  await AsyncStorage.setItem(FEED_KEY, JSON.stringify(entry));
}

/** The cached feed, or `null` when nothing is cached or the stored value is unreadable. */
export async function loadFeed(): Promise<CachedFeed | null> {
  try {
    const raw = await AsyncStorage.getItem(FEED_KEY);
    if (raw === null) return null;
    const entry = JSON.parse(raw) as Partial<CachedFeed> | null;
    if (
      !entry ||
      typeof entry !== 'object' ||
      !entry.feed ||
      !Array.isArray(entry.topics) ||
      typeof entry.savedAt !== 'string'
    ) {
      return null;
    }
    return entry as CachedFeed;
  } catch {
    return null;
  }
}
