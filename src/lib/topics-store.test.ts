import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { isValidTopicName, loadTopics, MAX_TOPICS, saveTopics, TOPICS_KEY } from './topics-store';

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('topics store', () => {
  it('loads [] when nothing is saved', async () => {
    await expect(loadTopics()).resolves.toEqual([]);
  });

  it('saves and loads a JSON array under pfs.topics', async () => {
    await saveTopics(['react', 'rust']);
    await expect(AsyncStorage.getItem(TOPICS_KEY)).resolves.toBe('["react","rust"]');
    await expect(loadTopics()).resolves.toEqual(['react', 'rust']);
  });

  it('loads [] for unreadable JSON or a non-array', async () => {
    await AsyncStorage.setItem(TOPICS_KEY, '{oops');
    await expect(loadTopics()).resolves.toEqual([]);
    await AsyncStorage.setItem(TOPICS_KEY, '{"a":1}');
    await expect(loadTopics()).resolves.toEqual([]);
  });

  it('loads [] when storage throws', async () => {
    jest.mocked(AsyncStorage.getItem).mockRejectedValueOnce(new Error('denied'));
    await expect(loadTopics()).resolves.toEqual([]);
  });

  it('drops invalid and duplicate names and keeps at most 10', async () => {
    const many = Array.from({ length: 14 }, (_, i) => `topic${i}`);
    await AsyncStorage.setItem(
      TOPICS_KEY,
      JSON.stringify(['react', ' React ', 5, 'bad!name', '', ...many]),
    );
    const loaded = await loadTopics();
    expect(loaded).toHaveLength(MAX_TOPICS);
    expect(loaded.slice(0, 2)).toEqual(['react', 'topic0']);
  });

  it('saves only valid, normalised names', async () => {
    await saveTopics(['  Machine   Learning ', 'кава', 'react', 'react']);
    await expect(loadTopics()).resolves.toEqual(['machine learning', 'react']);
  });

  it('validates names like the backend', () => {
    for (const ok of ['c#', 'node.js', 'c++', 'machine learning', 'a', 'a'.repeat(40)]) {
      expect(isValidTopicName(ok)).toBe(true);
    }
    for (const bad of ['кава', 'café', '-x', ' x', 'React', '', 'a'.repeat(41)]) {
      expect(isValidTopicName(bad)).toBe(false);
    }
  });
});
