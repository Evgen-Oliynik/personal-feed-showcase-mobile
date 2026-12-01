import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { Pressable, StyleSheet, View } from 'react-native';

import { Skeleton } from '@/components/skeleton';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { MediaItem, MediaSourceId, MediaType } from '@/lib/api';
import { formatDuration, relativeDate } from '@/lib/format';

export const THUMBNAIL_SIZE = 72;

export const BADGE: Record<MediaType, string> = {
  read: 'Read',
  watch: 'Watch',
  listen: 'Listen',
};

const SOURCE: Record<MediaSourceId, string> = {
  devto: 'dev.to',
  medium: 'Medium',
  youtube: 'YouTube',
  itunes: 'Apple Podcasts',
};

/** One feed item; tapping it opens the item's URL in the in-app browser. */
export function FeedCard({ item }: { item: MediaItem }) {
  const theme = useTheme();
  const duration =
    item.type !== 'read' && item.durationSec != null ? formatDuration(item.durationSec) : null;

  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={item.title}
      testID={`feed-card-${item.id}`}
      onPress={() => {
        WebBrowser.openBrowserAsync(item.url).catch(() => {
          // Nothing to recover: the browser failed to open and the card stays where it was.
        });
      }}
      style={({ pressed }) => [
        styles.card,
        { borderColor: theme.backgroundSelected },
        pressed && { backgroundColor: theme.backgroundElement },
      ]}>
      <View style={styles.body}>
        <View style={styles.meta}>
          <View
            testID="type-badge"
            style={[styles.badge, { backgroundColor: theme.backgroundElement }]}>
            <ThemedText type="smallBold" style={styles.metaText}>
              {BADGE[item.type]}
            </ThemedText>
          </View>
          <ThemedText type="small" themeColor="textSecondary" style={styles.metaText}>
            {SOURCE[item.source]}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" style={styles.metaText}>
            {item.topic}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" style={styles.metaText}>
            {relativeDate(item.publishedAt)}
          </ThemedText>
          {duration && (
            <ThemedText
              type="small"
              themeColor="textSecondary"
              style={styles.metaText}
              testID="duration">
              {duration}
            </ThemedText>
          )}
        </View>
        <ThemedText type="smallBold" style={styles.title}>
          {item.title}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={2} testID="summary">
          {item.summary}
        </ThemedText>
      </View>
      {item.imageUrl && (
        <Image
          testID="thumbnail"
          source={{ uri: item.imageUrl }}
          contentFit="cover"
          accessibilityIgnoresInvertColors
          style={styles.thumbnail}
        />
      )}
    </Pressable>
  );
}

/** A placeholder in the card's layout, shown while the feed loads. */
export function FeedCardSkeleton() {
  const theme = useTheme();
  return (
    <View
      testID="feed-card-skeleton"
      style={[styles.card, { borderColor: theme.backgroundSelected }]}>
      <View style={styles.body}>
        <Skeleton width={160} height={16} />
        <Skeleton width="90%" height={18} />
        <Skeleton width="100%" height={14} />
        <Skeleton width="70%" height={14} />
      </View>
      <Skeleton width={THUMBNAIL_SIZE} height={THUMBNAIL_SIZE} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    gap: Spacing.three,
    minHeight: 44,
    padding: Spacing.three,
    borderWidth: 1,
    borderRadius: 12,
  },
  body: {
    flex: 1,
    minWidth: 0,
    gap: Spacing.one,
  },
  meta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: Spacing.two,
  },
  metaText: {
    fontSize: 12,
    lineHeight: 18,
  },
  badge: {
    borderRadius: 4,
    paddingHorizontal: Spacing.two,
  },
  title: {
    fontSize: 16,
    lineHeight: 22,
  },
  thumbnail: {
    width: THUMBNAIL_SIZE,
    height: THUMBNAIL_SIZE,
    borderRadius: 8,
  },
});
