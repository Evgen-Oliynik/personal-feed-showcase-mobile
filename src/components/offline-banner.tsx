import { StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const pad = (n: number) => String(n).padStart(2, '0');

/** `HH:mm` for a time today, `MMM d, HH:mm` for an earlier day, in local time. */
export function formatLastUpdate(savedAt: Date, now: Date = new Date()): string {
  const time = `${pad(savedAt.getHours())}:${pad(savedAt.getMinutes())}`;
  const sameDay =
    savedAt.getFullYear() === now.getFullYear() &&
    savedAt.getMonth() === now.getMonth() &&
    savedAt.getDate() === now.getDate();
  return sameDay ? time : `${MONTHS[savedAt.getMonth()]} ${savedAt.getDate()}, ${time}`;
}

export type OfflineBannerProps = {
  /** When the shown content was saved: a `Date` or an ISO string such as a cache's `savedAt`. */
  savedAt: Date | string;
  /** Why the shown content is old: no connection (default), or the update request failed. */
  reason?: 'offline' | 'failed';
};

export function OfflineBanner({ savedAt, reason = 'offline' }: OfflineBannerProps) {
  return (
    <ThemedView type="backgroundElement" style={styles.banner} accessibilityRole="alert">
      <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
        {reason === 'failed' ? "Couldn't update" : 'Offline'}. Last update{' '}
        {formatLastUpdate(new Date(savedAt))}
      </ThemedText>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  banner: {
    paddingVertical: Spacing.one,
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
  },
});
