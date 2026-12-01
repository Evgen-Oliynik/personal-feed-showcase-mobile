import { apiUrl } from './config';

// Own copy of the backend's response types (from the web's `lib/api.ts`); the repos share no code.
export type MediaType = 'read' | 'watch' | 'listen';
export type MediaSourceId = 'devto' | 'medium' | 'youtube' | 'itunes';

export interface MediaItem {
  id: number;
  url: string;
  type: MediaType;
  source: MediaSourceId;
  topic: string;
  title: string;
  summary: string;
  author: string | null;
  imageUrl: string | null;
  publishedAt: string;
  durationSec: number | null;
}

export interface TodayFeed {
  date: string;
  builtAt: string | null;
  limits: { read: number; watch: number; listen: number };
  counts: { read: number; watch: number; listen: number };
  items: MediaItem[];
  reason?: 'no-topics';
}

/** The backend answered with a non-2xx status. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** The request never got an answer: no network, or the backend is unreachable. */
export class NetworkError extends Error {
  constructor(message = 'Network request failed') {
    super(message);
    this.name = 'NetworkError';
  }
}

async function request<T>(path: string): Promise<T> {
  const url = apiUrl(path);
  let res: Response;
  try {
    res = await fetch(url);
  } catch (error) {
    throw new NetworkError(error instanceof Error ? error.message : undefined);
  }
  if (!res.ok) {
    let message = res.statusText || `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { message?: unknown };
      if (typeof body.message === 'string') message = body.message;
    } catch {
      // non-JSON error body: keep the status text
    }
    throw new ApiError(res.status, message);
  }
  return (await res.json()) as T;
}

export const api = {
  getSuggestions: () => request<string[]>('/topics/suggestions'),
  getTodayFeed: (topics: string[]) =>
    request<TodayFeed>(`/feed/today?topics=${encodeURIComponent(topics.join(','))}`),
};
