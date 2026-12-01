import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen, within } from 'expo-router/testing-library';
import * as WebBrowser from 'expo-web-browser';

import FeedScreen from '@/app/index';
import TopicsScreen from '@/app/topics';
import { formatLastUpdate, OfflineBanner } from '@/components/offline-banner';
import { api, ApiError, type MediaItem, NetworkError, type TodayFeed } from '@/lib/api';
import { loadFeed, saveFeed } from '@/lib/feed-cache';
import { saveTopics } from '@/lib/topics-store';

jest.mock('expo-web-browser', () => ({
  openBrowserAsync: jest.fn(() => Promise.resolve({ type: 'opened' })),
}));

const HOUR = 3600 * 1000;

function item(id: number, type: MediaItem['type'], overrides: Partial<MediaItem> = {}): MediaItem {
  return {
    id,
    url: `https://example.com/${id}`,
    type,
    source: type === 'read' ? 'devto' : type === 'watch' ? 'youtube' : 'itunes',
    topic: 'rust',
    title: `${type} item ${id}`,
    summary: `Summary of ${id}`,
    author: null,
    imageUrl: `https://example.com/${id}.png`,
    publishedAt: new Date(Date.now() - 3 * HOUR).toISOString(),
    durationSec: type === 'read' ? null : 754,
    ...overrides,
  };
}

function feed(items: MediaItem[], overrides: Partial<TodayFeed> = {}): TodayFeed {
  const count = (type: MediaItem['type']) => items.filter((i) => i.type === type).length;
  return {
    date: '2026-12-01',
    builtAt: '2026-12-01T06:00:00Z',
    limits: { read: 10, watch: 10, listen: 10 },
    counts: { read: count('read'), watch: count('watch'), listen: count('listen') },
    items,
    ...overrides,
  };
}

const ITEMS = [item(1, 'watch'), item(2, 'read'), item(3, 'listen'), item(4, 'read')];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function getTodayFeed() {
  return jest.spyOn(api, 'getTodayFeed');
}

async function renderFeed() {
  return renderRouter({ index: FeedScreen, topics: TopicsScreen }, { initialUrl: '/' });
}

function cardTitles() {
  return screen.queryAllByTestId(/^feed-card-\d+$/).map((card) => card.props.accessibilityLabel);
}

function tab(name: string | RegExp) {
  return screen.getByRole('tab', { name });
}

describe('Feed screen', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    await saveTopics(['rust', 'go']);
    jest.spyOn(api, 'getSuggestions').mockResolvedValue([]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('shows the date, the active topics and the tab counts from the response', async () => {
    getTodayFeed().mockResolvedValue(
      feed(ITEMS, {
        counts: { read: 2, watch: 1, listen: 1 },
        limits: { read: 10, watch: 8, listen: 5 },
      }),
    );
    await renderFeed();
    await screen.findByText('2026-12-01');

    expect(api.getTodayFeed).toHaveBeenCalledWith(['rust', 'go']);
    const topics = screen.getByLabelText('Active topics');
    expect(within(topics).getByText('rust')).toBeTruthy();
    expect(within(topics).getByText('go')).toBeTruthy();
    expect(tab('All')).toBeTruthy();
    expect(tab('Read 2/10')).toBeTruthy();
    expect(tab('Watch 1/8')).toBeTruthy();
    expect(tab('Listen 1/5')).toBeTruthy();
  });

  it('lists every item in API order on All and filters the other tabs by type', async () => {
    getTodayFeed().mockResolvedValue(feed(ITEMS));
    await renderFeed();
    await screen.findByText('2026-12-01');

    expect(tab('All').props.accessibilityState?.selected).toBe(true);
    expect(cardTitles()).toEqual(['watch item 1', 'read item 2', 'listen item 3', 'read item 4']);

    await fireEvent.press(tab(/^Read/));
    expect(tab(/^Read/).props.accessibilityState?.selected).toBe(true);
    expect(cardTitles()).toEqual(['read item 2', 'read item 4']);

    await fireEvent.press(tab(/^Watch/));
    expect(cardTitles()).toEqual(['watch item 1']);

    await fireEvent.press(tab(/^Listen/));
    expect(cardTitles()).toEqual(['listen item 3']);

    await fireEvent.press(tab('All'));
    expect(cardTitles()).toHaveLength(4);
  });

  it("shows a card's fields and opens its URL on tap", async () => {
    getTodayFeed().mockResolvedValue(
      feed([item(1, 'watch', { title: 'Rust in 2026', summary: 'A long summary' })]),
    );
    await renderFeed();
    const card = await screen.findByTestId('feed-card-1');

    const inCard = within(card);
    expect(inCard.getByTestId('type-badge')).toHaveTextContent('Watch');
    expect(inCard.getByText('Rust in 2026')).toBeTruthy();
    expect(inCard.getByText('YouTube')).toBeTruthy();
    expect(inCard.getByText('rust')).toBeTruthy();
    expect(inCard.getByText('3 hours ago')).toBeTruthy();
    expect(inCard.getByTestId('duration')).toHaveTextContent('12:34');
    const summary = inCard.getByTestId('summary');
    expect(summary).toHaveTextContent('A long summary');
    expect(summary.props.numberOfLines).toBe(2);
    const thumbnail = inCard.getByTestId('thumbnail');
    expect(thumbnail).toHaveStyle({ width: 72, height: 72 });

    await fireEvent.press(card);
    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith('https://example.com/1');
  });

  it('shows no duration on a read card and no thumbnail without an image', async () => {
    getTodayFeed().mockResolvedValue(
      feed([item(1, 'read', { durationSec: 300 }), item(2, 'listen', { imageUrl: null })]),
    );
    await renderFeed();
    const read = within(await screen.findByTestId('feed-card-1'));
    const listen = within(screen.getByTestId('feed-card-2'));

    expect(read.getByTestId('type-badge')).toHaveTextContent('Read');
    expect(read.queryByTestId('duration')).toBeNull();
    expect(read.getByTestId('thumbnail')).toBeTruthy();
    expect(listen.getByTestId('type-badge')).toHaveTextContent('Listen');
    expect(listen.getByTestId('duration')).toHaveTextContent('12:34');
    expect(listen.queryByTestId('thumbnail')).toBeNull();
  });

  it('ends every tab with "That\'s all for today" and says when a tab is empty', async () => {
    getTodayFeed().mockResolvedValue(feed([item(1, 'read')]));
    await renderFeed();
    await screen.findByTestId('feed-card-1');

    expect(screen.getByText("That's all for today")).toBeTruthy();
    expect(screen.queryByText('Nothing to show here today')).toBeNull();

    await fireEvent.press(tab(/^Watch/));
    expect(cardTitles()).toEqual([]);
    expect(screen.getByText('Nothing to show here today')).toBeTruthy();
    expect(screen.getByText("That's all for today")).toBeTruthy();
  });

  it('asks for topics when none are stored and links to the Topics tab', async () => {
    await AsyncStorage.clear();
    const spy = getTodayFeed();
    const router = await renderFeed();

    expect(await screen.findByText('Pick a few topics to start your feed')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Choose topics' }));
    expect(router).toHavePathname('/topics');
    expect(spy).not.toHaveBeenCalled();
  });

  it('loads the feed for the new topics when it is focused again', async () => {
    await AsyncStorage.clear();
    getTodayFeed().mockResolvedValue(feed([item(1, 'read')]));
    await renderFeed();
    await screen.findByText('Pick a few topics to start your feed');

    await fireEvent.press(screen.getByRole('button', { name: 'Choose topics' }));
    await saveTopics(['kotlin']);
    await act(async () => router.navigate('/'));

    expect(await screen.findByTestId('feed-card-1')).toBeTruthy();
    expect(api.getTodayFeed).toHaveBeenCalledWith(['kotlin']);
  });

  it('shows 4 skeleton cards while the feed loads for the first time', async () => {
    const pending = deferred<TodayFeed>();
    getTodayFeed().mockReturnValue(pending.promise);
    await renderFeed();
    await act(async () => {
      await jest.mocked(AsyncStorage.getItem).mock.results.at(-1)?.value;
    });

    expect(screen.getAllByTestId('feed-card-skeleton')).toHaveLength(4);
    expect(screen.queryByText("That's all for today")).toBeNull();

    await act(async () => pending.resolve(feed(ITEMS)));
    expect(screen.queryAllByTestId('feed-card-skeleton')).toHaveLength(0);
    expect(cardTitles()).toHaveLength(4);
  });

  it('keeps the current items on screen while a pull-to-refresh runs, then replaces them', async () => {
    getTodayFeed().mockResolvedValueOnce(feed([item(1, 'read')]));
    await renderFeed();
    await screen.findByTestId('feed-card-1');

    const next = deferred<TodayFeed>();
    getTodayFeed().mockReturnValueOnce(next.promise);
    const list = screen.getByTestId('feed-list');
    await act(async () => {
      list.props.refreshControl.props.onRefresh();
    });

    expect(api.getTodayFeed).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('feed-list').props.refreshControl.props.refreshing).toBe(true);
    expect(cardTitles()).toEqual(['read item 1']);
    expect(screen.queryAllByTestId('feed-card-skeleton')).toHaveLength(0);

    await act(async () => next.resolve(feed([item(5, 'watch'), item(6, 'read')])));
    expect(cardTitles()).toEqual(['watch item 5', 'read item 6']);
    expect(screen.getByTestId('feed-list').props.refreshControl.props.refreshing).toBe(false);
  });

  it('keeps the items when a refresh fails', async () => {
    getTodayFeed().mockResolvedValueOnce(feed([item(1, 'read')]));
    await renderFeed();
    await screen.findByTestId('feed-card-1');

    getTodayFeed().mockRejectedValueOnce(new ApiError(500, 'boom'));
    await act(async () => {
      await screen.getByTestId('feed-list').props.refreshControl.props.onRefresh();
    });

    expect(cardTitles()).toEqual(['read item 1']);
    expect(screen.queryByText("Couldn't load the feed")).toBeNull();
    expect(screen.queryByText(/Last update/)).toBeNull();
  });

  it('shows an error with Retry when the feed fails to load, and Retry loads it', async () => {
    getTodayFeed().mockRejectedValueOnce(new ApiError(500, 'Internal server error'));
    await renderFeed();
    expect(await screen.findByText("Couldn't load the feed")).toBeTruthy();

    getTodayFeed().mockResolvedValueOnce(feed([item(1, 'read')]));
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByTestId('feed-card-1')).toBeTruthy();
    expect(screen.queryByText("Couldn't load the feed")).toBeNull();
  });

  describe('offline', () => {
    async function cacheFeed(cached: TodayFeed, topics: string[]) {
      await saveFeed(cached, topics);
      return (await loadFeed())!.savedAt;
    }

    it('saves every successful load with its topics', async () => {
      getTodayFeed().mockResolvedValueOnce(feed([item(1, 'read')]));
      await renderFeed();
      await screen.findByTestId('feed-card-1');

      getTodayFeed().mockResolvedValueOnce(feed([item(2, 'watch')]));
      await act(async () => {
        await screen.getByTestId('feed-list').props.refreshControl.props.onRefresh();
      });

      const cached = await loadFeed();
      expect(cached?.topics).toEqual(['rust', 'go']);
      expect(cached?.feed.items.map((i) => i.id)).toEqual([2]);
    });

    it('shows the cached feed, its topics and the banner on NetworkError', async () => {
      const savedAt = await cacheFeed(feed([item(7, 'listen')], { date: '2026-11-30' }), [
        'kotlin',
      ]);
      getTodayFeed().mockRejectedValue(new NetworkError());
      await renderFeed();

      expect(
        await screen.findByText(`Offline. Last update ${formatLastUpdate(new Date(savedAt))}`),
      ).toBeTruthy();
      expect(cardTitles()).toEqual(['listen item 7']);
      expect(screen.getByText('2026-11-30')).toBeTruthy();
      expect(within(screen.getByLabelText('Active topics')).getByText('kotlin')).toBeTruthy();
      expect(screen.queryByText("You're offline")).toBeNull();
    });

    it('puts the banner text at the top of the list', async () => {
      const savedAt = new Date(2026, 10, 28, 9, 5).toISOString();
      await AsyncStorage.setItem(
        'pfs.feed',
        JSON.stringify({ feed: feed([item(1, 'read')]), topics: ['rust'], savedAt }),
      );
      getTodayFeed().mockRejectedValue(new NetworkError());
      await renderFeed();

      const banner = await screen.findByText(/^Offline\. Last update/);
      expect(banner).toHaveTextContent('Offline. Last update Nov 28, 09:05');
      const header = screen.getByTestId('feed-list').props.ListHeaderComponent;
      expect(header.props.children[0].type).toBe(OfflineBanner);
      expect(header.props.children[0].props.savedAt).toBe(savedAt);
    });

    it('shows the cache at once on start, without the skeleton, while the request runs', async () => {
      await cacheFeed(feed([item(3, 'read')]), ['rust', 'go']);
      const pending = deferred<TodayFeed>();
      getTodayFeed().mockReturnValue(pending.promise);
      await renderFeed();

      expect(await screen.findByTestId('feed-card-3')).toBeTruthy();
      expect(screen.queryAllByTestId('feed-card-skeleton')).toHaveLength(0);
      expect(screen.queryByText(/^Offline/)).toBeNull();

      await act(async () => pending.resolve(feed([item(4, 'watch')])));
      expect(cardTitles()).toEqual(['watch item 4']);
    });

    it('removes the banner and replaces the feed after a successful refresh', async () => {
      await cacheFeed(feed([item(1, 'read')]), ['rust', 'go']);
      getTodayFeed().mockRejectedValueOnce(new NetworkError());
      await renderFeed();
      await screen.findByText(/^Offline\. Last update/);

      getTodayFeed().mockResolvedValueOnce(feed([item(8, 'watch')]));
      await act(async () => {
        await screen.getByTestId('feed-list').props.refreshControl.props.onRefresh();
      });

      expect(screen.queryByText(/^Offline/)).toBeNull();
      expect(cardTitles()).toEqual(['watch item 8']);
    });

    it('keeps the cache shown at start with "Couldn\'t update" when the request fails', async () => {
      const savedAt = await cacheFeed(feed([item(3, 'read')], { date: '2026-11-30' }), ['rust']);
      getTodayFeed().mockRejectedValueOnce(new ApiError(500, 'Internal server error'));
      await renderFeed();

      expect(
        await screen.findByText(
          `Couldn't update. Last update ${formatLastUpdate(new Date(savedAt))}`,
        ),
      ).toBeTruthy();
      expect(cardTitles()).toEqual(['read item 3']);
      expect(screen.getByText('2026-11-30')).toBeTruthy();
      expect(screen.queryByText(/^Offline/)).toBeNull();
      expect(screen.queryByText("Couldn't load the feed")).toBeNull();
      const header = screen.getByTestId('feed-list').props.ListHeaderComponent;
      expect(header.props.children[0].type).toBe(OfflineBanner);
      expect(header.props.children[0].props.savedAt).toBe(savedAt);

      getTodayFeed().mockResolvedValueOnce(feed([item(8, 'watch')]));
      await act(async () => {
        await screen.getByTestId('feed-list').props.refreshControl.props.onRefresh();
      });

      expect(screen.queryByText(/^Couldn't update/)).toBeNull();
      expect(cardTitles()).toEqual(['watch item 8']);
    });

    it('switches to the offline banner when a refresh after "Couldn\'t update" hits NetworkError', async () => {
      await cacheFeed(feed([item(3, 'read')]), ['rust']);
      getTodayFeed().mockRejectedValueOnce(new ApiError(400, 'Bad request'));
      await renderFeed();
      await screen.findByText(/^Couldn't update\. Last update/);

      getTodayFeed().mockRejectedValueOnce(new NetworkError());
      await act(async () => {
        await screen.getByTestId('feed-list').props.refreshControl.props.onRefresh();
      });

      expect(screen.getByText(/^Offline\. Last update/)).toBeTruthy();
      expect(screen.queryByText(/^Couldn't update/)).toBeNull();
    });

    it('says "You\'re offline" with Retry when there is no cache', async () => {
      getTodayFeed().mockRejectedValueOnce(new NetworkError());
      await renderFeed();

      expect(await screen.findByText("You're offline")).toBeTruthy();
      expect(screen.queryByText("Couldn't load the feed")).toBeNull();

      getTodayFeed().mockResolvedValueOnce(feed([item(1, 'read')]));
      await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
      expect(await screen.findByTestId('feed-card-1')).toBeTruthy();
      expect(screen.queryByText("You're offline")).toBeNull();
    });
  });
});
