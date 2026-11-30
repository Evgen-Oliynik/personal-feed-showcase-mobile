import { afterEach, describe, expect, it } from '@jest/globals';

import { apiUrl } from './config';

describe('apiUrl', () => {
  const original = process.env.EXPO_PUBLIC_API_URL;

  afterEach(() => {
    process.env.EXPO_PUBLIC_API_URL = original;
  });

  it('joins a base URL without a trailing slash with the path', () => {
    process.env.EXPO_PUBLIC_API_URL = 'http://localhost:4000';
    expect(apiUrl('/feed/today')).toBe('http://localhost:4000/feed/today');
  });

  it('removes trailing slashes from the base URL', () => {
    process.env.EXPO_PUBLIC_API_URL = 'http://192.168.1.20:4000//';
    expect(apiUrl('/feed/today')).toBe('http://192.168.1.20:4000/feed/today');
  });
});
