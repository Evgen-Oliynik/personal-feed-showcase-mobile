import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { api, ApiError, NetworkError, type TodayFeed } from './api';

const fetchMock = jest.fn<(url: string) => Promise<Response>>();

function jsonResponse(status: number, body: unknown, statusText = ''): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    json: async () => body,
  } as Response;
}

const feed: TodayFeed = {
  date: '2026-12-01',
  builtAt: '2026-12-01T06:00:00.000Z',
  limits: { read: 5, watch: 3, listen: 2 },
  counts: { read: 1, watch: 0, listen: 0 },
  items: [
    {
      id: 1,
      url: 'https://dev.to/a',
      type: 'read',
      source: 'devto',
      topic: 'react',
      title: 'A',
      summary: 'S',
      author: null,
      imageUrl: null,
      publishedAt: '2026-11-30T10:00:00.000Z',
      durationSec: null,
    },
  ],
};

describe('api', () => {
  const original = process.env.EXPO_PUBLIC_API_URL;

  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_URL = 'http://localhost:4000';
    fetchMock.mockReset();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    if (original === undefined) {
      delete process.env.EXPO_PUBLIC_API_URL;
    } else {
      process.env.EXPO_PUBLIC_API_URL = original;
    }
  });

  it('getSuggestions fetches /topics/suggestions', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, ['react', 'rust']));
    await expect(api.getSuggestions()).resolves.toEqual(['react', 'rust']);
    expect(fetchMock).toHaveBeenCalledWith('http://localhost:4000/topics/suggestions');
  });

  it('getTodayFeed sends the topics comma-joined and encoded', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, feed));
    await expect(api.getTodayFeed(['react', 'c#'])).resolves.toEqual(feed);
    expect(fetchMock).toHaveBeenCalledWith('http://localhost:4000/feed/today?topics=react%2Cc%23');
  });

  it('throws ApiError with the body message on a non-2xx response', async () => {
    fetchMock.mockResolvedValue(jsonResponse(400, { message: 'Invalid topic' }, 'Bad Request'));
    const error = await api.getTodayFeed(['bad!']).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 400, message: 'Invalid topic' });
  });

  it('falls back to the status text when the error body is not JSON', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 503,
      statusText: 'Service Unavailable',
      json: async () => {
        throw new SyntaxError('Unexpected token');
      },
    } as unknown as Response);
    const error = await api.getSuggestions().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 503, message: 'Service Unavailable' });
  });

  it('names the status when there is no status text either', async () => {
    fetchMock.mockResolvedValue(jsonResponse(500, {}));
    await expect(api.getSuggestions()).rejects.toMatchObject({
      status: 500,
      message: 'Request failed (500)',
    });
  });

  it('throws NetworkError when fetch itself fails', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    const error = await api.getSuggestions().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NetworkError);
    expect(error).not.toBeInstanceOf(ApiError);
  });
});
