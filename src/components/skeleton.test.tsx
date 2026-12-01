import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, render, screen } from '@testing-library/react-native';
import { StyleSheet, useColorScheme, type ViewStyle } from 'react-native';
import { getAnimatedStyle } from 'react-native-reanimated';

import { Skeleton } from '@/components/skeleton';
import { Colors } from '@/constants/theme';

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: jest.fn(() => 'light'),
}));

const skeleton = () => screen.getByTestId('skeleton', { includeHiddenElements: true });
const style = () => StyleSheet.flatten(skeleton().props.style);
// Reanimated types `getAnimatedStyle` from its web no-op stub; under Jest the native build
// takes the rendered element and returns its current animated style.
const animatedStyle = getAnimatedStyle as unknown as (element: unknown) => ViewStyle;
const opacity = () => animatedStyle(skeleton()).opacity;

describe('Skeleton', () => {
  afterEach(() => {
    jest.mocked(useColorScheme).mockReturnValue('light');
    jest.useRealTimers();
  });

  it('renders a block of the given width, height and radius', async () => {
    await render(<Skeleton width={120} height={16} radius={4} />);
    expect(style()).toMatchObject({ width: 120, height: 16, borderRadius: 4 });
  });

  it('uses the light color in light mode and the dark color in dark mode', async () => {
    await render(<Skeleton width="100%" height={16} />);
    expect(style().backgroundColor).toBe(Colors.light.backgroundSelected);

    jest.mocked(useColorScheme).mockReturnValue('dark');
    await render(<Skeleton width="100%" height={16} />);
    expect(style().backgroundColor).toBe(Colors.dark.backgroundSelected);
  });

  it('pulses its opacity', async () => {
    jest.useFakeTimers();
    await render(<Skeleton width={120} height={16} />);
    expect(opacity()).toBe(1);

    await act(() => jest.advanceTimersByTime(800));
    expect(opacity()).toBeCloseTo(0.4);

    await act(() => jest.advanceTimersByTime(800));
    expect(opacity()).toBeCloseTo(1);
  });
});
