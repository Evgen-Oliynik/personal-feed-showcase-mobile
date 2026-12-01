import { describe, expect, it } from '@jest/globals';

import { formatDuration, relativeDate } from './format';

describe('formatDuration', () => {
  it('formats minutes and seconds under an hour', () => {
    expect(formatDuration(0)).toBe('00:00');
    expect(formatDuration(65)).toBe('01:05');
    expect(formatDuration(59 * 60 + 59)).toBe('59:59');
  });

  it('adds hours from an hour on', () => {
    expect(formatDuration(3600)).toBe('1:00:00');
    expect(formatDuration(2 * 3600 + 5 * 60 + 9)).toBe('2:05:09');
  });
});

describe('relativeDate', () => {
  const now = Date.parse('2026-12-01T12:00:00Z');
  const ago = (sec: number) => new Date(now - sec * 1000).toISOString();

  it('says just now under a minute', () => {
    expect(relativeDate(ago(30), now)).toBe('just now');
  });

  it('uses the largest whole unit in the past', () => {
    expect(relativeDate(ago(60), now)).toBe('1 minute ago');
    expect(relativeDate(ago(5 * 60), now)).toBe('5 minutes ago');
    expect(relativeDate(ago(3 * 3600), now)).toBe('3 hours ago');
    expect(relativeDate(ago(24 * 3600), now)).toBe('yesterday');
    expect(relativeDate(ago(3 * 24 * 3600), now)).toBe('3 days ago');
    expect(relativeDate(ago(14 * 24 * 3600), now)).toBe('2 weeks ago');
    expect(relativeDate(ago(400 * 24 * 3600), now)).toBe('1 year ago');
  });

  it('handles a date in the future', () => {
    expect(relativeDate(ago(-2 * 3600), now)).toBe('in 2 hours');
    expect(relativeDate(ago(-24 * 3600), now)).toBe('tomorrow');
  });

  it('counts whole elapsed units, never rounding up to the next one', () => {
    expect(relativeDate(ago(59.5 * 60), now)).toBe('59 minutes ago');
    expect(relativeDate(ago(23.5 * 3600), now)).toBe('23 hours ago');
    expect(relativeDate(ago(6.6 * 24 * 3600), now)).toBe('6 days ago');
    expect(relativeDate(ago(-59.5 * 60), now)).toBe('in 59 minutes');
  });
});
