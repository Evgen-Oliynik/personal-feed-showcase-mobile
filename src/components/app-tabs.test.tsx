import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import ChatScreen from '@/app/chat';
import FeedScreen from '@/app/index';
import TabLayout from '@/app/_layout';
import TopicsScreen from '@/app/topics';
import { saveTopics } from '@/lib/topics-store';

type Node = {
  type: string;
  props: Record<string, unknown>;
  children: (Node | string)[] | null;
};

/** The native tab screens (`RNSTabsScreen*`), in tab bar order. */
function nativeTabs(tree: unknown): Node[] {
  const found: Node[] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(walk);
    const n = node as Node;
    if (n.type.startsWith('RNSTabsScreen')) found.push(n);
    n.children?.forEach(walk);
  };
  walk(tree);
  return found;
}

const routes = {
  _layout: TabLayout,
  index: FeedScreen,
  chat: ChatScreen,
  topics: TopicsScreen,
};

describe('tab layout', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.mocked(AsyncStorage.getItem).mockClear();
  });

  it('shows the Feed, Chat and Topics tabs in that order, each with a label and an icon', async () => {
    await saveTopics(['react']);
    await renderRouter(routes);
    const tabs = nativeTabs(screen.toJSON());
    expect(tabs.map((tab) => [tab.props.screenKey, tab.props.title])).toEqual([
      ['index', 'Feed'],
      ['chat', 'Chat'],
      ['topics', 'Topics'],
    ]);
    for (const tab of tabs) expect(tab.props.icon).toEqual({ sf: expect.any(String) });
  });

  it('opens Feed on launch when topics are stored', async () => {
    await saveTopics(['react']);
    const router = await renderRouter(routes);
    await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalledWith('pfs.topics'));
    // Let the topics load settle (renderRouter runs fake timers, so await the read itself).
    await act(async () => {
      await jest.mocked(AsyncStorage.getItem).mock.results[0].value;
    });
    expect(router.getPathname()).toBe('/');
  });

  it('opens Topics on first launch with no stored topics', async () => {
    const router = await renderRouter(routes);
    await waitFor(() => expect(router.getPathname()).toBe('/topics'));
  });
});
