import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, within } from 'expo-router/testing-library';
import * as WebBrowser from 'expo-web-browser';
import { Alert, type AlertButton } from 'react-native';

import ChatScreen from '@/app/chat';
import { formatLastUpdate } from '@/components/offline-banner';
import { Colors } from '@/constants/theme';
import { NetworkError } from '@/lib/api';
import {
  askChat,
  type ChatHandlers,
  type ChatOutcome,
  type ChatRequest,
  type ChatSource,
  NOT_COVERED,
  RATE_LIMITED,
  UNAVAILABLE,
} from '@/lib/chat';
import { CHAT_KEY, loadChat, type SavedChat } from '@/lib/chat-store';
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
  // Let the focus effect's `loadTopics()` and the saved conversation's load settle.
  await act(async () => {
    await Promise.all(jest.mocked(AsyncStorage.getItem).mock.results.map((r) => r.value));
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

/** Makes the screen's next `NetInfo.fetch()` report the given connection state. */
function netInfoReports(isConnected: boolean | null) {
  jest.mocked(NetInfo.fetch).mockResolvedValueOnce({ isConnected } as NetInfoState);
}

describe('Chat screen', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    await saveTopics(['rust', 'go']);
    jest.mocked(AsyncStorage.getItem).mockClear();
    jest.mocked(WebBrowser.openBrowserAsync).mockClear();
    jest.mocked(NetInfo.addEventListener).mockClear();
    jest.mocked(NetInfo.fetch).mockClear();
    mockAskChat();
  });

  afterEach(() => {
    jest.restoreAllMocks();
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
  describe('saved conversation', () => {
    const SAVED: SavedChat = {
      turns: [
        { question: 'Old one?', answer: 'Old answer [1].', sources: [SOURCES[0]], status: 'done' },
        { question: 'Broken?', answer: '', sources: [], status: 'error' },
      ],
      savedAt: '2026-12-01T08:30:00.000Z',
    };

    async function storeSaved() {
      await AsyncStorage.setItem(CHAT_KEY, JSON.stringify(SAVED));
      jest.mocked(AsyncStorage.getItem).mockClear();
    }

    it('saves finished turns with their cited sources after every answer', async () => {
      await renderChat();
      const call = await ask('Rust?');
      await stream(call, { sources: SOURCES, deltas: ['See [2].'] });
      await call.finish({ type: 'done' });

      const saved = await loadChat();
      expect(saved.turns).toEqual([
        { question: 'Rust?', answer: 'See [2].', sources: [SOURCES[1]], status: 'done' },
      ]);
      expect(saved.savedAt).toEqual(expect.any(String));

      const next = await ask('Again?');
      await next.finish({ type: 'failed' });
      expect((await loadChat()).turns.map((t) => t.status)).toEqual(['done', 'error']);
    });

    it('restores the saved conversation on start', async () => {
      await storeSaved();
      await renderChat();

      expect(screen.queryByTestId('chat-loading')).toBeNull();
      const questions = screen.getAllByTestId('question');
      expect(questions.map((q) => within(q).getByText(/\?$/).props.children)).toEqual([
        'Old one?',
        'Broken?',
      ]);
      expect(screen.getByTestId('answer')).toHaveTextContent('Old answer [1].');
      expect(within(screen.getByTestId('sources')).getByText('Rust ownership')).toBeTruthy();
      expect(screen.getByRole('alert')).toHaveTextContent(UNAVAILABLE);
    });

    it("restores offline, and the banner shows the restored conversation's time", async () => {
      await storeSaved();
      await renderChat();
      const call = await ask('Anything new?');
      netInfoReports(false);
      await call.finish({ type: 'offline', error: new NetworkError() });

      expect(screen.getAllByTestId('question')).toHaveLength(3);
      expect(screen.getByText(/^Offline\. Last update/)).toHaveTextContent(
        `Offline. Last update ${formatLastUpdate(new Date(SAVED.savedAt as string))}`,
      );
      expect(await loadChat()).toEqual(SAVED);
    });

    it('shows skeleton bubbles while the conversation loads', async () => {
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const getItem = jest.mocked(AsyncStorage.getItem);
      const real = getItem.getMockImplementation();
      getItem.mockImplementation(async (key: string) => {
        if (key === CHAT_KEY) await gate;
        return real ? real(key) : null;
      });
      await storeSaved();
      await renderRouter({ chat: ChatScreen }, { initialUrl: '/chat' });

      expect(screen.getByTestId('chat-loading')).toBeTruthy();
      expect(
        screen.queryAllByTestId('skeleton', { includeHiddenElements: true }).length,
      ).toBeGreaterThan(0);
      expect(screen.queryByTestId('chat-log')).toBeNull();

      await act(async () => {
        release();
        await Promise.all(getItem.mock.results.map((r) => r.value));
      });
      expect(screen.queryByTestId('chat-loading')).toBeNull();
      expect(screen.getAllByTestId('question')).toHaveLength(2);
      getItem.mockImplementation(real ?? (async () => null));
    });

    it('sends the restored turns as history', async () => {
      await storeSaved();
      await renderChat();
      const call = await ask('Follow-up?');
      expect(call.request.history).toEqual([
        { role: 'user', content: 'Old one?' },
        { role: 'assistant', content: 'Old answer [1].' },
        { role: 'user', content: 'Broken?' },
        { role: 'assistant', content: UNAVAILABLE },
      ]);
    });

    it('loads unreadable saved JSON as an empty conversation', async () => {
      await AsyncStorage.setItem(CHAT_KEY, '{oops');
      jest.mocked(AsyncStorage.getItem).mockClear();
      await renderChat();
      expect(screen.getByTestId('chat-log')).toBeTruthy();
      expect(screen.queryAllByTestId('question')).toHaveLength(0);
    });
  });

  describe('New chat', () => {
    const newChatButton = () => screen.getByRole('button', { name: 'New chat' });
    const newChatDisabled = () => newChatButton().props.accessibilityState?.disabled === true;

    /** Presses New chat and answers the confirmation dialog with the button named `choice`. */
    async function startOver(choice: 'Cancel' | 'New chat') {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      await fireEvent.press(newChatButton());
      expect(alert).toHaveBeenCalledTimes(1);
      const buttons = alert.mock.calls[0][2] as AlertButton[];
      await act(async () => {
        buttons.find((b) => b.text === choice)?.onPress?.();
      });
    }

    async function finishedTurn() {
      const call = await ask('Rust?');
      await stream(call, { deltas: ['Answer'] });
      await call.finish({ type: 'done' });
    }

    it('clears the screen and the saved conversation after confirming', async () => {
      await renderChat();
      await finishedTurn();
      expect((await loadChat()).turns).toHaveLength(1);

      await startOver('New chat');
      expect(screen.queryAllByTestId('question')).toHaveLength(0);
      expect(await AsyncStorage.getItem(CHAT_KEY)).toBeNull();
      // The next question starts without history.
      const next = await ask('Fresh?');
      expect(next.request.history).toEqual([]);
    });

    it('keeps the conversation when the dialog is cancelled', async () => {
      await renderChat();
      await finishedTurn();

      await startOver('Cancel');
      expect(screen.getAllByTestId('question')).toHaveLength(1);
      expect((await loadChat()).turns).toHaveLength(1);
    });

    it('is disabled while an answer streams', async () => {
      await renderChat();
      expect(newChatDisabled()).toBe(false);
      const call = await ask('Rust?');
      expect(newChatDisabled()).toBe(true);
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      await fireEvent.press(newChatButton());
      expect(alert).not.toHaveBeenCalled();
      await call.finish({ type: 'done' });
      expect(newChatDisabled()).toBe(false);
    });
  });

  describe('offline', () => {
    /** Reports a connection change to the screen's NetInfo listener. */
    async function connectionChanged(isConnected: boolean) {
      const listeners = jest.mocked(NetInfo.addEventListener).mock.calls.map((c) => c[0]);
      expect(listeners.length).toBeGreaterThan(0);
      await act(async () => {
        listeners[listeners.length - 1]({ isConnected } as NetInfoState);
      });
    }

    it('shows "You\'re offline" and the banner with the saved time, and blocks sending', async () => {
      await renderChat();
      const first = await ask('Rust?');
      await stream(first, { deltas: ['Answer'] });
      await first.finish({ type: 'done' });
      const { savedAt } = await loadChat();

      const call = await ask('Go?');
      netInfoReports(false);
      await call.finish({ type: 'offline', error: new NetworkError() });

      expect(screen.getByTestId('answer-offline')).toHaveTextContent("You're offline");
      const banner = screen.getByText(/^Offline\. Last update/);
      expect(banner).toHaveTextContent(
        `Offline. Last update ${formatLastUpdate(new Date(savedAt as string))}`,
      );
      // The banner sits above the conversation.
      const json = JSON.stringify(screen.toJSON());
      expect(json.indexOf('Offline. Last update')).toBeLessThan(json.indexOf('"chat-log"'));
      // The offline turn is not saved: the stored conversation and its time stay as they were.
      expect(await loadChat()).toEqual({ turns: expect.any(Array), savedAt });
      expect((await loadChat()).turns).toHaveLength(1);

      await fireEvent.changeText(input(), 'Again?');
      expect(isDisabled()).toBe(true);
      await fireEvent.press(sendButton());
      expect(askChat).toHaveBeenCalledTimes(2);
    });

    it('re-enables send and drops the banner when the connection returns', async () => {
      await renderChat();
      const call = await ask('Rust?');
      netInfoReports(false);
      await call.finish({ type: 'offline', error: new NetworkError() });
      await fireEvent.changeText(input(), 'Again?');
      expect(isDisabled()).toBe(true);
      expect(screen.getByText(/^Offline\. Last update/)).toBeTruthy();

      await connectionChanged(false);
      expect(isDisabled()).toBe(true);

      await connectionChanged(true);
      expect(isDisabled()).toBe(false);
      expect(screen.queryByText(/^Offline\. Last update/)).toBeNull();
      // The turn keeps its offline note.
      expect(screen.getByTestId('answer-offline')).toBeTruthy();
    });

    it('re-enables send when the listener reports a connection at once after a real disconnect', async () => {
      // Like the real module, the listener is called with the current state on subscribe.
      jest.mocked(NetInfo.addEventListener).mockImplementationOnce((listener) => {
        listener({ isConnected: true } as NetInfoState);
        return jest.fn();
      });
      await renderChat();
      const call = await ask('Rust?');
      netInfoReports(false);
      await call.finish({ type: 'offline', error: new NetworkError() });
      await fireEvent.changeText(input(), 'Again?');

      expect(screen.getByTestId('answer-offline')).toHaveTextContent("You're offline");
      expect(isDisabled()).toBe(false);
      expect(screen.queryByText(/^Offline\. Last update/)).toBeNull();
    });

    it.each([
      ['connected', true],
      ['unknown', null],
    ])(
      'treats a failed fetch while %s as an unavailable backend, not offline',
      async (_, isConnected) => {
        await renderChat();
        const call = await ask('Rust?');
        netInfoReports(isConnected);
        await call.finish({ type: 'offline', error: new NetworkError() });

        expect(NetInfo.fetch).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('alert')).toHaveTextContent(UNAVAILABLE);
        expect(screen.queryByTestId('answer-offline')).toBeNull();
        expect(screen.queryByText(/^Offline\. Last update/)).toBeNull();
        await fireEvent.changeText(input(), 'Again?');
        expect(isDisabled()).toBe(false);
      },
    );

    it('saves an unreachable-backend turn as error and sends it as history', async () => {
      await renderChat();
      const call = await ask('Rust?');
      netInfoReports(true);
      await call.finish({ type: 'offline', error: new NetworkError() });

      expect((await loadChat()).turns).toEqual([
        { question: 'Rust?', answer: '', sources: [], status: 'error' },
      ]);
      await ask('Again?');
      expect(calls[1].request.history).toEqual([
        { role: 'user', content: 'Rust?' },
        { role: 'assistant', content: UNAVAILABLE },
      ]);
    });
  });

  describe('request limit', () => {
    it('shows the limit message muted and blocks sending for retryAfterSec, then sends again', async () => {
      await renderChat();
      const call = await ask('Rust?');
      await call.finish({ type: 'rateLimited', retryAfterSec: 30 });

      const message = screen.getByTestId('rate-limited');
      expect(message).toHaveTextContent(RATE_LIMITED);
      expect(message).toHaveTextContent("You've reached request limit, try later");
      expect(message).toHaveStyle({ color: Colors.light.textSecondary });

      await fireEvent.changeText(input(), 'Again?');
      expect(isDisabled()).toBe(true);
      await fireEvent.press(sendButton());
      expect(askChat).toHaveBeenCalledTimes(1);

      await act(async () => {
        jest.advanceTimersByTime(29_999);
      });
      expect(isDisabled()).toBe(true);

      await act(async () => {
        jest.advanceTimersByTime(1);
      });
      expect(isDisabled()).toBe(false);
      const next = await ask('Again?');
      expect(askChat).toHaveBeenCalledTimes(2);
      // The rate-limited turn is never sent as history.
      expect(next.request.history).toEqual([]);
    });

    it('saves the rate-limited turn with the conversation but never sends it as history', async () => {
      await renderChat();
      const first = await ask('One?');
      await stream(first, { deltas: ['First answer'] });
      await first.finish({ type: 'done' });
      const limited = await ask('Two?');
      await limited.finish({ type: 'rateLimited', retryAfterSec: 5 });

      expect((await loadChat()).turns).toEqual([
        { question: 'One?', answer: 'First answer', sources: [], status: 'done' },
        { question: 'Two?', answer: '', sources: [], status: 'rateLimited' },
      ]);

      await act(async () => {
        jest.advanceTimersByTime(5_000);
      });
      const third = await ask('Three?');
      expect(third.request.history).toEqual([
        { role: 'user', content: 'One?' },
        { role: 'assistant', content: 'First answer' },
      ]);
    });
  });
});
