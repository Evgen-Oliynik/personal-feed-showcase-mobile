// Expo's WinterCG fetch: its response `body` is a ReadableStream on iOS and Android
// (React Native's own `fetch` has none), which is what lets the answer stream in.
import { fetch } from 'expo/fetch';

import { NetworkError } from './api';
import { apiUrl } from './config';

export const NOT_COVERED = 'This is not in the collected materials';
export const UNAVAILABLE = 'The assistant is unavailable right now';
export const RATE_LIMITED = "You've reached request limit, try later";
/** Seconds to wait when a `429` carries no usable `Retry-After`. */
export const DEFAULT_RETRY_AFTER_SEC = 60;
/** How many finished question/answer pairs a request carries as history. */
export const HISTORY_PAIRS = 6;

// Own copy of the backend's chat types (from the web's `lib/chat.ts`); the repos share no code.
export interface ChatSource {
  n: number;
  id: number;
  title: string;
  url: string;
  type: 'read' | 'watch' | 'listen';
  source: string;
}

export type ChatEvent =
  | { type: 'sources'; sources: ChatSource[] }
  | { type: 'delta'; text: string }
  | { type: 'done' }
  | { type: 'error' };

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type TurnStatus = 'streaming' | 'done' | 'error' | 'rateLimited' | 'offline';

export interface PastTurn {
  question: string;
  answer: string;
  status: TurnStatus;
}

/** How a question ended. */
export type ChatOutcome =
  | { type: 'done' }
  | { type: 'failed' }
  | { type: 'rateLimited'; retryAfterSec: number }
  | { type: 'offline'; error: NetworkError };

export interface ChatRequest {
  question: string;
  topics: string[];
  history: ChatMessage[];
}

export interface ChatHandlers {
  onSources?: (sources: ChatSource[]) => void;
  onDelta?: (text: string) => void;
}

/**
 * The last 6 finished question/answer pairs, oldest first, each answer as it was shown.
 * Streaming, rate-limited and offline turns never got an answer, so they are left out.
 */
export function buildHistory(turns: PastTurn[]): ChatMessage[] {
  return turns
    .filter((t) => t.status === 'done' || t.status === 'error')
    .filter((t) => t.status === 'error' || t.answer.trim() !== '')
    .slice(-HISTORY_PAIRS)
    .flatMap((t): ChatMessage[] => [
      { role: 'user', content: t.question },
      { role: 'assistant', content: t.status === 'error' ? UNAVAILABLE : t.answer.trim() },
    ]);
}

/** Incremental SSE parser: feed it chunks, get the complete events so far. */
export function createSseParser() {
  let buffer = '';
  return {
    push(chunk: string): ChatEvent[] {
      buffer += chunk;
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? '';
      return blocks.map(parseBlock).filter((e): e is ChatEvent => e !== null);
    },
  };
}

function parseBlock(block: string): ChatEvent | null {
  let name = '';
  const data: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith('event:')) name = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
  }
  let payload: unknown;
  try {
    payload = data.length ? JSON.parse(data.join('\n')) : {};
  } catch {
    return null;
  }
  const obj = (payload ?? {}) as { text?: unknown };
  switch (name) {
    case 'sources':
      return Array.isArray(payload) ? { type: 'sources', sources: payload as ChatSource[] } : null;
    case 'delta':
      return typeof obj.text === 'string' ? { type: 'delta', text: obj.text } : null;
    case 'done':
      return { type: 'done' };
    case 'error':
      return { type: 'error' };
    default:
      return null;
  }
}

/** `Retry-After` in seconds; `DEFAULT_RETRY_AFTER_SEC` when missing or not a number. */
export function parseRetryAfter(header: string | null): number {
  const value = header?.trim() ?? '';
  return /^\d+$/.test(value) ? Number(value) : DEFAULT_RETRY_AFTER_SEC;
}

/**
 * POST /chat and stream its answer through `handlers`. Resolves with how it ended:
 * `done` on a `done` event; `failed` on an `error` event, a non-2xx other than 429, or a
 * stream that breaks or ends before `done`; `rateLimited` on a 429; `offline` when the
 * request got no answer at all.
 */
export async function askChat(
  { question, topics, history }: ChatRequest,
  handlers: ChatHandlers = {},
): Promise<ChatOutcome> {
  const url = apiUrl('/chat');
  let res: Awaited<ReturnType<typeof fetch>>;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({ question, topics, history }),
    });
  } catch (error) {
    return {
      type: 'offline',
      error: new NetworkError(error instanceof Error ? error.message : undefined),
    };
  }
  if (res.status === 429) {
    return { type: 'rateLimited', retryAfterSec: parseRetryAfter(res.headers.get('Retry-After')) };
  }
  if (!res.ok || !res.body) return { type: 'failed' };

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const parser = createSseParser();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      const text = done ? decoder.decode() + '\n\n' : decoder.decode(value, { stream: true });
      for (const event of parser.push(text)) {
        if (event.type === 'sources') handlers.onSources?.(event.sources);
        else if (event.type === 'delta') handlers.onDelta?.(event.text);
        else {
          reader.cancel().catch(() => {});
          return { type: event.type === 'done' ? 'done' : 'failed' };
        }
      }
      if (done) return { type: 'failed' };
    }
  } catch {
    return { type: 'failed' };
  }
}
