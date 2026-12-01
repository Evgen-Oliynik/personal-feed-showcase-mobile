import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { CHAT_KEY, clearChat, loadChat, saveChat, type SavedTurn } from './chat-store';

const turns: SavedTurn[] = [
  {
    question: 'Rust?',
    answer: 'Rust 2.0 [1].',
    sources: [
      { n: 1, id: 11, title: 'Rust', url: 'https://example.com/1', type: 'read', source: 'devto' },
    ],
    status: 'done',
  },
  { question: 'Go?', answer: '', sources: [], status: 'error' },
  { question: 'More?', answer: '', sources: [], status: 'rateLimited' },
];

beforeEach(async () => {
  await AsyncStorage.clear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('chat store', () => {
  it('loads an empty conversation when nothing is saved', async () => {
    await expect(loadChat()).resolves.toEqual({ turns: [], savedAt: null });
  });

  it('saves { turns, savedAt } under pfs.chat and loads it back', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-01T08:30:00.000Z') });
    await expect(saveChat(turns)).resolves.toBe('2026-12-01T08:30:00.000Z');
    const expected = { turns, savedAt: '2026-12-01T08:30:00.000Z' };
    expect(JSON.parse((await AsyncStorage.getItem(CHAT_KEY)) as string)).toEqual(expected);
    await expect(loadChat()).resolves.toEqual(expected);
  });

  it('loads an empty conversation for unreadable JSON', async () => {
    await AsyncStorage.setItem(CHAT_KEY, '{oops');
    await expect(loadChat()).resolves.toEqual({ turns: [], savedAt: null });
  });

  it('loads an empty conversation for a value of the wrong shape', async () => {
    for (const value of ['null', '[]', '{"turns":[]}', '{"turns":{},"savedAt":"x"}']) {
      await AsyncStorage.setItem(CHAT_KEY, value);
      await expect(loadChat()).resolves.toEqual({ turns: [], savedAt: null });
    }
  });

  it('drops turns of the wrong shape', async () => {
    await AsyncStorage.setItem(
      CHAT_KEY,
      JSON.stringify({
        turns: [turns[0], { question: 'x' }, { ...turns[1], status: 'streaming' }, null],
        savedAt: '2026-12-01T08:30:00.000Z',
      }),
    );
    await expect(loadChat()).resolves.toEqual({
      turns: [turns[0]],
      savedAt: '2026-12-01T08:30:00.000Z',
    });
  });

  it('loads an empty conversation when storage fails', async () => {
    jest.mocked(AsyncStorage.getItem).mockRejectedValueOnce(new Error('disk'));
    await expect(loadChat()).resolves.toEqual({ turns: [], savedAt: null });
  });

  it('clears the saved conversation', async () => {
    await saveChat(turns);
    await clearChat();
    expect(await AsyncStorage.getItem(CHAT_KEY)).toBeNull();
    await expect(loadChat()).resolves.toEqual({ turns: [], savedAt: null });
  });
});
