import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fetch } from 'expo/fetch';

import { NetworkError } from './api';
import {
  askChat,
  buildHistory,
  createSseParser,
  parseRetryAfter,
  UNAVAILABLE,
  type ChatSource,
  type PastTurn,
} from './chat';

jest.mock('expo/fetch', () => ({ fetch: jest.fn() }));

const fetchMock = fetch as unknown as jest.Mock<
  (
    url: string,
    init?: { method?: string; headers?: Record<string, string>; body?: string },
  ) => Promise<unknown>
>;

const source: ChatSource = {
  n: 1,
  id: 7,
  title: 'T',
  url: 'https://e.test/1',
  type: 'read',
  source: 'devto',
};

const stream = `event: sources
data: [${JSON.stringify(source)}]

event: delta
data: {"text":"Hi "}

event: delta
data: {"text":"[1]"}

event: done
data: {}

`;

describe('createSseParser', () => {
  it('parses sources, delta and done events', () => {
    expect(createSseParser().push(stream)).toEqual([
      { type: 'sources', sources: [source] },
      { type: 'delta', text: 'Hi ' },
      { type: 'delta', text: '[1]' },
      { type: 'done' },
    ]);
  });

  it('parses the error event, CRLF line endings, and ignores unknown events', () => {
    const events = createSseParser().push(
      'event: ping\r\ndata: {}\r\n\r\nevent: error\r\ndata: {"message":"x"}\r\n\r\n',
    );
    expect(events).toEqual([{ type: 'error' }]);
  });

  it('parses events split across chunks at every position', () => {
    for (let i = 1; i < stream.length; i++) {
      const parser = createSseParser();
      const events = [...parser.push(stream.slice(0, i)), ...parser.push(stream.slice(i))];
      expect(events.map((e) => e.type)).toEqual(['sources', 'delta', 'delta', 'done']);
    }
  });

  it('keeps an incomplete event until its blank line arrives', () => {
    const parser = createSseParser();
    expect(parser.push('event: delta\ndata: {"text":"a"}\n')).toEqual([]);
    expect(parser.push('\n')).toEqual([{ type: 'delta', text: 'a' }]);
  });

  it('drops events with malformed data', () => {
    expect(
      createSseParser().push('event: delta\ndata: {nope\n\nevent: sources\ndata: {}\n\n'),
    ).toEqual([]);
  });
});

describe('parseRetryAfter', () => {
  it('reads whole seconds, else 60', () => {
    expect(parseRetryAfter('12')).toBe(12);
    expect(parseRetryAfter(' 3 ')).toBe(3);
    expect(parseRetryAfter(null)).toBe(60);
    expect(parseRetryAfter('soon')).toBe(60);
    expect(parseRetryAfter('1.5')).toBe(60);
    expect(parseRetryAfter('Wed, 21 Oct 2026 07:28:00 GMT')).toBe(60);
  });
});

/** A response whose body yields `chunks`, then ends (or throws `failWith`). */
function streamResponse(chunks: (string | Uint8Array)[], failWith?: Error) {
  const encoder = new TextEncoder();
  let i = 0;
  const cancel = jest.fn(async () => {});
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    body: {
      getReader: () => ({
        read: async () => {
          if (i < chunks.length) {
            const chunk = chunks[i++];
            return {
              done: false,
              value: typeof chunk === 'string' ? encoder.encode(chunk) : chunk,
            };
          }
          if (failWith) throw failWith;
          return { done: true, value: undefined };
        },
        cancel,
      }),
    },
    cancel,
  };
}

function statusResponse(status: number, headers: Record<string, string> = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => headers[name] ?? null },
    body: null,
  };
}

describe('askChat', () => {
  const original = process.env.EXPO_PUBLIC_API_URL;
  const request = {
    question: 'What is new?',
    topics: ['react', 'rust'],
    history: [
      { role: 'user' as const, content: 'q0' },
      { role: 'assistant' as const, content: 'a0' },
    ],
  };

  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_URL = 'http://localhost:4000';
    fetchMock.mockReset();
  });

  afterEach(() => {
    if (original === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = original;
  });

  it('POSTs the question, topics and history to /chat', async () => {
    fetchMock.mockResolvedValue(streamResponse([stream]));
    await askChat(request);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://localhost:4000/chat');
    expect(init?.method).toBe('POST');
    expect(init?.headers?.['Content-Type']).toBe('application/json');
    expect(JSON.parse(init?.body ?? '')).toEqual(request);
  });

  it('streams sources and deltas as they arrive and completes on done', async () => {
    const response = streamResponse([stream.slice(0, 30), stream.slice(30, 95), stream.slice(95)]);
    fetchMock.mockResolvedValue(response);
    const onSources = jest.fn();
    const deltas: string[] = [];
    const outcome = await askChat(request, { onSources, onDelta: (t) => deltas.push(t) });
    expect(outcome).toEqual({ type: 'done' });
    expect(onSources).toHaveBeenCalledWith([source]);
    expect(deltas).toEqual(['Hi ', '[1]']);
    expect(response.cancel).toHaveBeenCalled();
  });

  it('decodes a multi-byte character split across chunks', async () => {
    const bytes = new TextEncoder().encode('event: delta\ndata: {"text":"café"}\n\n');
    const cut = bytes.indexOf(0xc3) + 1; // between the two bytes of "é"
    fetchMock.mockResolvedValue(streamResponse([bytes.slice(0, cut), bytes.slice(cut)]));
    const deltas: string[] = [];
    await askChat(request, { onDelta: (t) => deltas.push(t) });
    expect(deltas).toEqual(['café']);
  });

  it('fails on an error event', async () => {
    fetchMock.mockResolvedValue(
      streamResponse([
        'event: delta\ndata: {"text":"a"}\n\nevent: error\ndata: {"message":"x"}\n\n',
      ]),
    );
    await expect(askChat(request)).resolves.toEqual({ type: 'failed' });
  });

  it('fails on a non-2xx other than 429', async () => {
    fetchMock.mockResolvedValue(statusResponse(500));
    await expect(askChat(request)).resolves.toEqual({ type: 'failed' });
    fetchMock.mockResolvedValue(statusResponse(400));
    await expect(askChat(request)).resolves.toEqual({ type: 'failed' });
  });

  it('fails when the stream breaks', async () => {
    fetchMock.mockResolvedValue(
      streamResponse(['event: delta\ndata: {"text":"a"}\n\n'], new Error('connection reset')),
    );
    await expect(askChat(request)).resolves.toEqual({ type: 'failed' });
  });

  it('fails when the stream ends before done', async () => {
    fetchMock.mockResolvedValue(streamResponse(['event: delta\ndata: {"text":"a"}\n\n']));
    await expect(askChat(request)).resolves.toEqual({ type: 'failed' });
  });

  it('completes on a done event that arrives without a trailing blank line', async () => {
    fetchMock.mockResolvedValue(streamResponse(['event: done\ndata: {}']));
    await expect(askChat(request)).resolves.toEqual({ type: 'done' });
  });

  it('reports a 429 as rate-limited with Retry-After seconds', async () => {
    fetchMock.mockResolvedValue(statusResponse(429, { 'Retry-After': '42' }));
    await expect(askChat(request)).resolves.toEqual({ type: 'rateLimited', retryAfterSec: 42 });
  });

  it('defaults Retry-After to 60 when missing or not a number', async () => {
    fetchMock.mockResolvedValue(statusResponse(429));
    await expect(askChat(request)).resolves.toEqual({ type: 'rateLimited', retryAfterSec: 60 });
    fetchMock.mockResolvedValue(statusResponse(429, { 'Retry-After': 'later' }));
    await expect(askChat(request)).resolves.toEqual({ type: 'rateLimited', retryAfterSec: 60 });
  });

  it('reports offline with a NetworkError when the request gets no answer', async () => {
    fetchMock.mockRejectedValue(
      new Error('fetch failed: The Internet connection appears to be offline.'),
    );
    const outcome = await askChat(request);
    expect(outcome.type).toBe('offline');
    expect(outcome.type === 'offline' && outcome.error).toBeInstanceOf(NetworkError);
  });
});

describe('buildHistory', () => {
  const turn = (i: number, status: PastTurn['status'] = 'done'): PastTurn => ({
    question: `q${i}`,
    answer: `a${i}`,
    status,
  });

  it('returns question/answer pairs as role/content messages, oldest first', () => {
    expect(buildHistory([turn(1), turn(2)])).toEqual([
      { role: 'user', content: 'q1' },
      { role: 'assistant', content: 'a1' },
      { role: 'user', content: 'q2' },
      { role: 'assistant', content: 'a2' },
    ]);
  });

  it('keeps at most the last 6 pairs', () => {
    const history = buildHistory(Array.from({ length: 9 }, (_, i) => turn(i)));
    expect(history).toHaveLength(12);
    expect(history[0]).toEqual({ role: 'user', content: 'q3' });
    expect(history[11]).toEqual({ role: 'assistant', content: 'a8' });
  });

  it('skips streaming, rate-limited and offline turns before counting', () => {
    const turns = [
      ...Array.from({ length: 6 }, (_, i) => turn(i)),
      turn(6, 'rateLimited'),
      turn(7, 'offline'),
      turn(8, 'streaming'),
    ];
    const history = buildHistory(turns);
    expect(history.filter((m) => m.role === 'user').map((m) => m.content)).toEqual([
      'q0',
      'q1',
      'q2',
      'q3',
      'q4',
      'q5',
    ]);
  });

  it('sends a failed answer as the unavailable message and drops empty answers', () => {
    expect(
      buildHistory([
        { question: 'q', answer: '', status: 'error' },
        { ...turn(2), answer: '  ' },
      ]),
    ).toEqual([
      { role: 'user', content: 'q' },
      { role: 'assistant', content: UNAVAILABLE },
    ]);
  });

  it('trims answers', () => {
    expect(buildHistory([{ ...turn(1), answer: ' a1 \n' }])[1]).toEqual({
      role: 'assistant',
      content: 'a1',
    });
  });
});
