import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, within } from 'expo-router/testing-library';
import * as WebBrowser from 'expo-web-browser';

import ChatScreen from '@/app/chat';
import {
  askChat,
  type ChatHandlers,
  type ChatOutcome,
  type ChatRequest,
  type ChatSource,
  NOT_COVERED,
  UNAVAILABLE,
} from '@/lib/chat';
import { saveTopics } from '@/lib/topics-store';

jest.mock('expo-web-browser', () => ({
  openBrowserAsync: jest.fn(() => Promise.resolve({ type: 'opened' })),
}));

jest.mock('@/lib/chat', () => {
  const actual = jest.requireActual<typeof import('@/lib/chat')>('@/lib/chat');
  return { ...actual, askChat: jest.fn() };
});

const SOURCES: ChatSource[] = [
  {
    n: 1,
    id: 11,
    title: 'Rust ownership',
    url: 'https://example.com/1',
    type: 'read',
    source: 'devto',
  },
  {
    n: 2,
    id: 12,
    title: 'Go talk',
    url: 'https://example.com/2',
    type: 'watch',
    source: 'youtube',
  },
  {
    n: 3,
    id: 13,
    title: 'Rust pod',
    url: 'https://example.com/3',
    type: 'listen',
    source: 'itunes',
  },
];

/** One controllable `askChat` call: push events through `handlers`, end it with `finish`. */
interface Call {
  request: ChatRequest;
  handlers: ChatHandlers;
  finish: (outcome: ChatOutcome) => Promise<void>;
}

let calls: Call[] = [];

function mockAskChat() {
  calls = [];
  jest.mocked(askChat).mockReset();
  jest.mocked(askChat).mockImplementation((request, handlers = {}) => {
    return new Promise<ChatOutcome>((resolve) => {
      calls.push({
        request,
        handlers,
        finish: async (outcome) => {
          await act(async () => resolve(outcome));
        },
      });
    });
  });
}

async function renderChat() {
  const result = await renderRouter({ chat: ChatScreen }, { initialUrl: '/chat' });
  // Let the focus effect's `loadTopics()` settle.
  await act(async () => {
    await jest.mocked(AsyncStorage.getItem).mock.results[0]?.value;
  });
  return result;
}

const input = () => screen.getByLabelText('Question');
const sendButton = () => screen.getByRole('button', { name: 'Send' });
const isDisabled = () => sendButton().props.accessibilityState?.disabled === true;

async function ask(question: string) {
  await fireEvent.changeText(input(), question);
  await fireEvent.press(sendButton());
  return calls[calls.length - 1];
}

async function stream(call: Call, events: { sources?: ChatSource[]; deltas?: string[] }) {
  await act(async () => {
    if (events.sources) call.handlers.onSources?.(events.sources);
    for (const text of events.deltas ?? []) call.handlers.onDelta?.(text);
  });
}

describe('Chat screen', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    await saveTopics(['rust', 'go']);
    jest.mocked(AsyncStorage.getItem).mockClear();
    jest.mocked(WebBrowser.openBrowserAsync).mockClear();
    mockAskChat();
  });

  it('sends the question with the stored topics and shows it on the right', async () => {
    await renderChat();
    const call = await ask('  What is new in Rust?  ');

    expect(call.request).toEqual({
      question: 'What is new in Rust?',
      topics: ['rust', 'go'],
      history: [],
    });
    const bubble = screen.getByTestId('question');
    expect(within(bubble).getByText('What is new in Rust?')).toBeTruthy();
    expect(bubble.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ alignSelf: 'flex-end' })]),
    );
    expect(input().props.value).toBe('');
    expect(input().props.multiline).toBe(true);
  });

  it('shows skeleton lines until the first delta, then the streamed text as it grows', async () => {
    await renderChat();
    const call = await ask('Rust?');

    expect(screen.getByTestId('answer-loading')).toBeTruthy();
    expect(
      screen.queryAllByTestId('skeleton', { includeHiddenElements: true }).length,
    ).toBeGreaterThan(0);

    await stream(call, { sources: SOURCES });
    expect(screen.getByTestId('answer-loading')).toBeTruthy();

    await stream(call, { deltas: ['Rust 2.0 '] });
    expect(screen.queryByTestId('answer-loading')).toBeNull();
    expect(screen.getByTestId('answer')).toHaveTextContent('Rust 2.0');

    await stream(call, { deltas: ['shipped.'] });
    expect(screen.getByTestId('answer')).toHaveTextContent('Rust 2.0 shipped.');
    // Send stays off while the answer streams, even with a new question typed.
    await fireEvent.changeText(input(), 'Next?');
    expect(isDisabled()).toBe(true);

    await call.finish({ type: 'done' });
    expect(isDisabled()).toBe(false);
  });

  it('makes [n] markers tappable and lists only the cited sources, in citation order', async () => {
    await renderChat();
    const call = await ask('Rust?');
    await stream(call, {
      sources: SOURCES,
      deltas: ['Podcast [3] and ', 'article [1]. Again [3]. Bogus [9].'],
    });
    // No Sources while the answer is still streaming.
    expect(screen.queryByTestId('sources')).toBeNull();
    await call.finish({ type: 'done' });

    const sources = screen.getByTestId('sources');
    expect(within(sources).getByText('Sources')).toBeTruthy();
    const listed = within(sources)
      .getAllByRole('link')
      .map((link) => link.props.accessibilityLabel);
    expect(listed).toEqual(['Rust pod', 'Rust ownership']);
    expect(within(sources).getByText('Listen')).toBeTruthy();
    expect(within(sources).getByText('Read')).toBeTruthy();
    expect(within(sources).queryByText('Go talk')).toBeNull();

    await fireEvent.press(screen.getAllByLabelText('Source 3: Rust pod')[0]);
    expect(WebBrowser.openBrowserAsync).toHaveBeenLastCalledWith('https://example.com/3');
    await fireEvent.press(screen.getByLabelText('Source 1: Rust ownership'));
    expect(WebBrowser.openBrowserAsync).toHaveBeenLastCalledWith('https://example.com/1');
    // A marker without a source is plain text.
    expect(screen.queryByLabelText(/^Source 9/)).toBeNull();

    await fireEvent.press(screen.getByTestId('source-1'));
    expect(WebBrowser.openBrowserAsync).toHaveBeenLastCalledWith('https://example.com/1');
  });

  it('shows no Sources for an answer that cites nothing', async () => {
    await renderChat();
    const call = await ask('Rust?');
    await stream(call, { sources: SOURCES, deltas: ['Plain answer.'] });
    await call.finish({ type: 'done' });
    expect(screen.queryByTestId('sources')).toBeNull();
  });

  it('shows the not-covered reply muted', async () => {
    await renderChat();
    const call = await ask('Cooking?');
    await stream(call, { sources: [], deltas: [NOT_COVERED] });
    await call.finish({ type: 'done' });

    const reply = screen.getByTestId('not-covered');
    expect(reply).toHaveTextContent(NOT_COVERED);
    expect(reply).toHaveStyle({ color: '#60646C' });
    expect(screen.queryByTestId('answer')).toBeNull();
  });

  it('shows the failure message when the answer fails', async () => {
    await renderChat();
    const call = await ask('Rust?');
    await stream(call, { deltas: ['Partial'] });
    await call.finish({ type: 'failed' });

    expect(screen.getByRole('alert')).toHaveTextContent(UNAVAILABLE);
    expect(screen.queryByTestId('answer')).toBeNull();
    // The next question carries the failed turn as history, like the web.
    const next = await ask('Again?');
    expect(next.request.history).toEqual([
      { role: 'user', content: 'Rust?' },
      { role: 'assistant', content: UNAVAILABLE },
    ]);
  });

  it('sends finished turns as history', async () => {
    await renderChat();
    const first = await ask('One?');
    await stream(first, { deltas: ['First answer'] });
    await first.finish({ type: 'done' });
    const second = await ask('Two?');
    expect(second.request.history).toEqual([
      { role: 'user', content: 'One?' },
      { role: 'assistant', content: 'First answer' },
    ]);
  });

  describe('disabled send', () => {
    it('is disabled for an empty or blank question', async () => {
      await renderChat();
      expect(isDisabled()).toBe(true);
      await fireEvent.changeText(input(), '   ');
      expect(isDisabled()).toBe(true);
      await fireEvent.press(sendButton());
      expect(askChat).not.toHaveBeenCalled();
      await fireEvent.changeText(input(), 'Rust?');
      expect(isDisabled()).toBe(false);
    });

    it('is disabled for a question over 500 characters', async () => {
      await renderChat();
      await fireEvent.changeText(input(), 'a'.repeat(500));
      expect(isDisabled()).toBe(false);
      await fireEvent.changeText(input(), 'a'.repeat(501));
      expect(isDisabled()).toBe(true);
      expect(screen.getByTestId('too-long-hint')).toHaveTextContent('501/500 characters');
      await fireEvent.press(sendButton());
      expect(askChat).not.toHaveBeenCalled();
    });

    it('is disabled while an answer streams', async () => {
      await renderChat();
      const call = await ask('Rust?');
      await fireEvent.changeText(input(), 'Next?');
      expect(isDisabled()).toBe(true);
      await fireEvent.press(sendButton());
      expect(askChat).toHaveBeenCalledTimes(1);
      await call.finish({ type: 'done' });
      expect(isDisabled()).toBe(false);
    });

    it('is disabled with the hint "Pick topics first" when no topics are stored', async () => {
      await AsyncStorage.clear();
      jest.mocked(AsyncStorage.getItem).mockClear();
      await renderChat();
      expect(screen.getByText('Pick topics first')).toBeTruthy();
      await fireEvent.changeText(input(), 'Rust?');
      expect(isDisabled()).toBe(true);
      await fireEvent.press(sendButton());
      expect(askChat).not.toHaveBeenCalled();
    });
  });
});
