import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { TodayFeed } from './api';
import { FEED_KEY, loadFeed, saveFeed } from './feed-cache';

const feed: TodayFeed = {
  date: '2026-12-01',
  builtAt: null,
  limits: { read: 5, watch: 3, listen: 2 },
  counts: { read: 0, watch: 0, listen: 0 },
  items: [],
};

beforeEach(async () => {
  await AsyncStorage.clear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('feed cache', () => {
  it('loads null when nothing is cached', async () => {
    await expect(loadFeed()).resolves.toBeNull();
  });

  it('saves { feed, topics, savedAt } under pfs.feed and loads it back', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-01T08:30:00.000Z') });
    await saveFeed(feed, ['react']);
    const expected = { feed, topics: ['react'], savedAt: '2026-12-01T08:30:00.000Z' };
    const raw = await AsyncStorage.getItem(FEED_KEY);
    expect(JSON.parse(raw as string)).toEqual(expected);
    await expect(loadFeed()).resolves.toEqual(expected);
  });

  it('loads null for unreadable JSON', async () => {
    await AsyncStorage.setItem(FEED_KEY, '{oops');
    await expect(loadFeed()).resolves.toBeNull();
  });

  it('loads null for JSON of the wrong shape', async () => {
    for (const value of ['null', '[]', '{"feed":{}}', '{"topics":[],"savedAt":"x"}']) {
      await AsyncStorage.setItem(FEED_KEY, value);
      await expect(loadFeed()).resolves.toBeNull();
    }
  });

  it('loads null when storage throws', async () => {
    jest.mocked(AsyncStorage.getItem).mockRejectedValueOnce(new Error('denied'));
    await expect(loadFeed()).resolves.toBeNull();
  });
});
