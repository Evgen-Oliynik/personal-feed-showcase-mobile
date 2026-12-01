import { useFocusEffect, useRouter } from 'expo-router';
import { type ReactElement, useCallback, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FeedCard, FeedCardSkeleton } from '@/components/feed-card';
import { OfflineBanner } from '@/components/offline-banner';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, type MediaItem, type MediaType, NetworkError, type TodayFeed } from '@/lib/api';
import { type CachedFeed, loadFeed, saveFeed } from '@/lib/feed-cache';
import { loadTopics } from '@/lib/topics-store';

const ACCENT = '#3c87f7';
const SKELETON_CARDS = [0, 1, 2, 3];

const TABS = [
  { key: 'all', label: 'All' },
  { key: 'read', label: 'Read' },
  { key: 'watch', label: 'Watch' },
  { key: 'listen', label: 'Listen' },
] as const satisfies readonly { key: 'all' | MediaType; label: string }[];

type TabKey = (typeof TABS)[number]['key'];

type FeedState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'offline' }
  // `topics` are the ones the feed was loaded for; `stale` marks a cached feed shown because
  // the update failed: `offline` (no network) or `failed` (an error answer), with the cache's
  // `savedAt`.
  | { status: 'ready'; feed: TodayFeed; topics: string[]; stale?: Stale };

type Stale = { reason: 'offline' | 'failed'; savedAt: string };

const fromCache = (cached: CachedFeed, reason?: Stale['reason']): FeedState => ({
  status: 'ready',
  feed: cached.feed,
  topics: cached.topics,
  stale: reason ? { reason, savedAt: cached.savedAt } : undefined,
});

export default function FeedScreen() {
  const router = useRouter();
  const theme = useTheme();
  const [topics, setTopics] = useState<string[] | null>(null);
  const [state, setState] = useState<FeedState>({ status: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<TabKey>('all');
  // The topics the shown feed belongs to, and the latest request: a stale answer is dropped.
  const topicsKey = useRef<string | null>(null);
  const requestId = useRef(0);

  // `start` (the app's first load) shows `cached` while the request runs, `initial` the skeleton.
  const fetchFeed = useCallback(
    async (
      forTopics: string[],
      mode: 'start' | 'initial' | 'refresh',
      cached?: CachedFeed | null,
    ) => {
      const id = ++requestId.current;
      if (mode === 'refresh') setRefreshing(true);
      else setState(mode === 'start' && cached ? fromCache(cached) : { status: 'loading' });
      try {
        const feed = await api.getTodayFeed(forTopics);
        if (id !== requestId.current) return;
        setState({ status: 'ready', feed, topics: forTopics });
        await saveFeed(feed, forTopics).catch(() => undefined);
      } catch (error) {
        if (id !== requestId.current) return;
        if (error instanceof NetworkError) {
          // Offline: the last saved feed, whatever topics it was loaded for, under the banner.
          const last = await loadFeed();
          if (id !== requestId.current) return;
          setState((prev) =>
            last
              ? fromCache(last, 'offline')
              : prev.status === 'ready'
                ? prev
                : { status: 'offline' },
          );
        } else {
          // The cache shown at start stays, marked as not updated; a failed refresh keeps the
          // feed on screen; with nothing to show, the error does.
          setState((prev) =>
            mode === 'start' && cached
              ? fromCache(cached, 'failed')
              : prev.status === 'ready'
                ? prev
                : { status: 'error' },
          );
        }
      } finally {
        if (id === requestId.current) setRefreshing(false);
      }
    },
    [],
  );

  // Feed is a tab that stays mounted: re-read the topics on every focus, so a Save on the
  // Topics tab loads the feed for the new topics.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      // On app start the cached feed is read alongside the topics, to show it at once.
      const starting = topicsKey.current === null;
      Promise.all([loadTopics(), starting ? loadFeed() : null]).then(([stored, cached]) => {
        if (cancelled) return;
        const key = stored.join(',');
        if (key === topicsKey.current) return;
        topicsKey.current = key;
        setTopics(stored);
        if (stored.length > 0) fetchFeed(stored, starting ? 'start' : 'initial', cached);
        else requestId.current++;
      });
      return () => {
        cancelled = true;
      };
    }, [fetchFeed]),
  );

  if (topics !== null && topics.length === 0) {
    return (
      <ThemedView style={styles.container}>
        <SafeAreaView style={[styles.container, styles.centered]} edges={['top']}>
          <ThemedText type="subtitle" style={styles.centerText}>
            Pick a few topics to start your feed
          </ThemedText>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.navigate('/topics')}
            style={[styles.button, styles.primary]}>
            <ThemedText type="smallBold" style={styles.onAccent}>
              Choose topics
            </ThemedText>
          </Pressable>
        </SafeAreaView>
      </ThemedView>
    );
  }

  const feed = state.status === 'ready' ? state.feed : null;
  const shownTopics = state.status === 'ready' ? state.topics : (topics ?? []);
  const items: MediaItem[] = feed
    ? tab === 'all'
      ? feed.items
      : feed.items.filter((item) => item.type === tab)
    : [];

  const header = (
    <View style={styles.header}>
      {state.status === 'ready' && state.stale && (
        <OfflineBanner savedAt={state.stale.savedAt} reason={state.stale.reason} />
      )}
      <ThemedText type="subtitle">Today&apos;s feed</ThemedText>
      {feed && (
        <ThemedText type="small" themeColor="textSecondary">
          {feed.date}
        </ThemedText>
      )}
      <View style={styles.topics} accessibilityLabel="Active topics">
        {shownTopics.map((name) => (
          <View key={name} style={[styles.topic, { backgroundColor: theme.backgroundElement }]}>
            <ThemedText type="small">{name}</ThemedText>
          </View>
        ))}
      </View>
      <View style={[styles.tabs, { borderColor: theme.backgroundSelected }]}>
        {TABS.map(({ key, label }) => {
          const active = key === tab;
          const text =
            key === 'all' || !feed ? label : `${label} ${feed.counts[key]}/${feed.limits[key]}`;
          return (
            <Pressable
              key={key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setTab(key)}
              style={[styles.tab, active && styles.activeTab]}>
              <ThemedText
                type={active ? 'smallBold' : 'small'}
                themeColor={active ? 'text' : 'textSecondary'}>
                {text}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );

  let body: ReactElement | null = null;
  if (topics === null) {
    // Topics and cache still being read: blank for a moment, so a cache never follows a skeleton.
    body = <View />;
  } else if (state.status === 'loading') {
    body = (
      <View style={styles.list} testID="feed-loading">
        {SKELETON_CARDS.map((i) => (
          <FeedCardSkeleton key={i} />
        ))}
      </View>
    );
  } else if (state.status === 'error' || state.status === 'offline') {
    body = (
      <View style={styles.message} accessibilityRole="alert">
        <ThemedText>
          {state.status === 'offline' ? "You're offline" : "Couldn't load the feed"}
        </ThemedText>
        <Pressable
          accessibilityRole="button"
          onPress={() => fetchFeed(topics, 'initial')}
          style={[styles.button, { borderColor: theme.backgroundSelected }]}>
          <ThemedText type="small">Retry</ThemedText>
        </Pressable>
      </View>
    );
  }

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.container} edges={['top']}>
        <FlatList
          testID="feed-list"
          data={body ? [] : items}
          keyExtractor={(item) => String(item.id)}
          renderItem={({ item }) => <FeedCard item={item} />}
          contentContainerStyle={styles.content}
          ListHeaderComponent={header}
          ListEmptyComponent={
            body ?? (
              <ThemedText themeColor="textSecondary" style={[styles.centerText, styles.emptyText]}>
                Nothing to show here today
              </ThemedText>
            )
          }
          ListFooterComponent={
            body ? undefined : (
              <View style={styles.end} testID="end-of-feed">
                <ThemedText type="smallBold">That&apos;s all for today</ThemedText>
              </View>
            )
          }
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                if (topics && topics.length > 0) fetchFeed(topics, 'refresh');
              }}
            />
          }
        />
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centered: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
  centerText: {
    textAlign: 'center',
  },
  content: {
    gap: Spacing.three,
    padding: Spacing.four,
  },
  header: {
    gap: Spacing.two,
  },
  topics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  topic: {
    borderRadius: 14,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
  tabs: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    marginTop: Spacing.two,
  },
  tab: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: Spacing.two,
    borderBottomWidth: 2,
    borderColor: 'transparent',
  },
  activeTab: {
    borderColor: ACCENT,
  },
  list: {
    gap: Spacing.three,
  },
  message: {
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  emptyText: {
    paddingVertical: Spacing.four,
  },
  end: {
    alignItems: 'center',
    paddingVertical: Spacing.four,
  },
  button: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: Spacing.three,
  },
  primary: {
    backgroundColor: ACCENT,
    borderColor: ACCENT,
  },
  onAccent: {
    color: '#ffffff',
  },
});
