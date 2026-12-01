import AsyncStorage from '@react-native-async-storage/async-storage';

export const TOPICS_KEY = 'pfs.topics';
export const MAX_TOPICS = 10;

const NAME = /^[a-z0-9][a-z0-9 .+#-]*$/;

/** Mirrors the backend's rule: expects an already trimmed, collapsed, lowercased name. */
export function isValidTopicName(name: string): boolean {
  return name.length >= 1 && name.length <= 40 && NAME.test(name);
}

/** Normalises names, drops invalid ones and duplicates, and keeps at most `MAX_TOPICS`. */
function clean(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const names: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string') continue;
    const name = entry.trim().replace(/\s+/g, ' ').toLowerCase();
    if (isValidTopicName(name) && !names.includes(name)) names.push(name);
    if (names.length === MAX_TOPICS) break;
  }
  return names;
}

/** The saved topics; `[]` when nothing is saved or the stored value is unreadable. */
export async function loadTopics(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(TOPICS_KEY);
    return raw === null ? [] : clean(JSON.parse(raw));
  } catch {
    return [];
  }
}

export async function saveTopics(topics: string[]): Promise<void> {
  await AsyncStorage.setItem(TOPICS_KEY, JSON.stringify(clean(topics)));
}
