import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';

import { formatLastUpdate, OfflineBanner } from '@/components/offline-banner';

describe('formatLastUpdate', () => {
  const now = new Date(2026, 10, 30, 18, 5);

  it('shows HH:mm for a time today', () => {
    expect(formatLastUpdate(new Date(2026, 10, 30, 9, 7), now)).toBe('09:07');
  });

  it('shows MMM d, HH:mm for an earlier day', () => {
    expect(formatLastUpdate(new Date(2026, 10, 29, 14, 32), now)).toBe('Nov 29, 14:32');
  });

  it('treats the same time of day on another date as an earlier day', () => {
    expect(formatLastUpdate(new Date(2025, 10, 30, 9, 7), now)).toBe('Nov 30, 09:07');
  });
});

describe('OfflineBanner', () => {
  it('renders the time alone for a save made today', async () => {
    const savedAt = new Date();
    savedAt.setHours(0, 4, 0, 0);
    await render(<OfflineBanner savedAt={savedAt.toISOString()} />);
    expect(screen.getByText('Offline. Last update 00:04')).toBeTruthy();
  });

  it('renders the date and time for a save made on an earlier day', async () => {
    await render(<OfflineBanner savedAt={new Date(2026, 10, 29, 14, 32)} />);
    expect(screen.getByText('Offline. Last update Nov 29, 14:32')).toBeTruthy();
  });

  it("says the update failed for reason 'failed', with the same time format", async () => {
    await render(<OfflineBanner savedAt={new Date(2026, 10, 29, 14, 32)} reason="failed" />);
    expect(screen.getByText("Couldn't update. Last update Nov 29, 14:32")).toBeTruthy();
    expect(screen.queryByText(/^Offline/)).toBeNull();
  });
});
