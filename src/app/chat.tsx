import NetInfo from '@react-native-community/netinfo';
import { useFocusEffect } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BADGE } from '@/components/feed-card';
import { OfflineBanner } from '@/components/offline-banner';
import { Skeleton } from '@/components/skeleton';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  askChat,
  buildHistory,
  type ChatSource,
  NOT_COVERED,
  RATE_LIMITED,
  type TurnStatus,
  UNAVAILABLE,
} from '@/lib/chat';
import { clearChat, loadChat, saveChat, type SavedTurn } from '@/lib/chat-store';
import { loadTopics } from '@/lib/topics-store';

const ACCENT = '#3c87f7';
/** The backend rejects longer questions. */
const MAX_QUESTION_LENGTH = 500;
const SKELETON_LINES = ['90%', '75%', '50%'] as const;
/** Placeholder bubbles while the saved conversation loads: side and width of each. */
const SKELETON_BUBBLES = [
  { key: 'q1', side: 'flex-end', width: 160 },
  { key: 'a1', side: 'flex-start', width: 240 },
  { key: 'q2', side: 'flex-end', width: 120 },
  { key: 'a2', side: 'flex-start', width: 200 },
] as const;

interface Turn {
  question: string;
  answer: string;
  sources: ChatSource[];
  status: TurnStatus;
}

/** The turns worth keeping: every one that got an answer from the server, sources cut to the cited. */
function toSaved(turns: Turn[]): SavedTurn[] {
  return turns.flatMap((t) =>
    t.status === 'streaming' || t.status === 'offline'
      ? []
      : [{ ...t, status: t.status, sources: citedSources(t.answer, t.sources) }],
  );
}

/** Whether NetInfo reports no connection; `false` when it is connected, unknown or fails. */
async function isDisconnected(): Promise<boolean> {
  try {
    return (await NetInfo.fetch()).isConnected === false;
  } catch {
    return false;
  }
}

function openSource(source: ChatSource) {
  WebBrowser.openBrowserAsync(source.url).catch(() => {
    // Nothing to recover: the browser failed to open and the chat stays as it was.
  });
}

/** Sources the answer cites, in order of first citation. */
function citedSources(text: string, sources: ChatSource[]): ChatSource[] {
  const cited: ChatSource[] = [];
  for (const m of text.matchAll(/\[(\d+)\]/g)) {
    const source = sources.find((s) => s.n === Number(m[1]));
    if (source && !cited.includes(source)) cited.push(source);
  }
  return cited;
}

/** The answer text with every `[n]` that names a known source as a tappable link. */
function AnswerText({ text, sources }: { text: string; sources: ChatSource[] }) {
  return (
    <ThemedText testID="answer">
      {text.split(/(\[\d+\])/).map((part, i) => {
        const m = /^\[(\d+)\]$/.exec(part);
        const source = m && sources.find((s) => s.n === Number(m[1]));
        if (!source) return part;
        return (
          <ThemedText
            key={i}
            type="linkPrimary"
            accessibilityRole="link"
            accessibilityLabel={`Source ${source.n}: ${source.title}`}
            onPress={() => openSource(source)}>
            {part}
          </ThemedText>
        );
      })}
    </ThemedText>
  );
}

function Answer({ turn }: { turn: Turn }) {
  const theme = useTheme();
  if (turn.status === 'streaming' && turn.answer === '') {
    return (
      <View testID="answer-loading" style={styles.skeletonLines}>
        {SKELETON_LINES.map((width) => (
          <Skeleton key={width} width={width} height={14} />
        ))}
      </View>
    );
  }
  if (turn.status === 'error') {
    return (
      <ThemedText accessibilityRole="alert" testID="answer-failed">
        {UNAVAILABLE}
      </ThemedText>
    );
  }
  if (turn.status === 'rateLimited') {
    return (
      <ThemedText themeColor="textSecondary" testID="rate-limited">
        {RATE_LIMITED}
      </ThemedText>
    );
  }
  if (turn.status === 'offline') {
    return (
      <ThemedText themeColor="textSecondary" testID="answer-offline">
        You&apos;re offline
      </ThemedText>
    );
  }
  if (turn.answer.trim() === NOT_COVERED) {
    return (
      <ThemedText themeColor="textSecondary" testID="not-covered">
        {NOT_COVERED}
      </ThemedText>
    );
  }
  const cited = turn.status === 'done' ? citedSources(turn.answer, turn.sources) : [];
  return (
    <>
      <AnswerText text={turn.answer} sources={turn.sources} />
      {cited.length > 0 && (
        <View accessibilityLabel="Sources" testID="sources" style={styles.sources}>
          <ThemedText type="smallBold">Sources</ThemedText>
          {cited.map((s) => (
            <Pressable
              key={s.n}
              accessibilityRole="link"
              accessibilityLabel={s.title}
              testID={`source-${s.n}`}
              onPress={() => openSource(s)}
              style={styles.source}>
              <View style={[styles.badge, { backgroundColor: theme.backgroundSelected }]}>
                <ThemedText type="smallBold" style={styles.badgeText}>
                  {BADGE[s.type]}
                </ThemedText>
              </View>
              <ThemedText type="small" style={styles.sourceTitle}>
                {s.title}
              </ThemedText>
            </Pressable>
          ))}
        </View>
      )}
    </>
  );
}

export default function ChatScreen() {
  const theme = useTheme();
  /** `null` until the saved conversation is loaded. */
  const [turns, setTurns] = useState<Turn[] | null>(null);
  /** When the conversation was last saved. */
  const [savedAt, setSavedAt] = useState<string | null>(null);
  /** Set when a question failed for want of a connection, until NetInfo reports one again. */
  const [offlineAt, setOfflineAt] = useState<string | null>(null);
  /** Set by a rate-limited answer: sending stays blocked for this long, then works again. */
  const [rateLimit, setRateLimit] = useState<{ retryAfterSec: number } | null>(null);
  const [question, setQuestion] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [topics, setTopics] = useState<string[] | null>(null);
  const list = useRef<FlatList<Turn>>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Restore the last conversation once: the tab stays mounted, so this runs on app start.
  useEffect(() => {
    loadChat().then((saved) => {
      if (!mounted.current) return;
      setTurns(saved.turns);
      setSavedAt(saved.savedAt);
    });
  }, []);

  // After an offline failure, wait for a connection to come back before sending again.
  useEffect(() => {
    if (offlineAt === null) return;
    return NetInfo.addEventListener((state) => {
      if (state.isConnected) setOfflineAt(null);
    });
  }, [offlineAt]);

  // After a rate-limited answer, unblock sending once the server's `Retry-After` has passed.
  useEffect(() => {
    if (rateLimit === null) return;
    const timer = setTimeout(() => setRateLimit(null), rateLimit.retryAfterSec * 1000);
    return () => clearTimeout(timer);
  }, [rateLimit]);

  // Chat is a tab that stays mounted: re-read the topics on every focus, so a Save on the
  // Topics tab applies to the next question, and open on the newest message every time.
  useFocusEffect(
    useCallback(() => {
      list.current?.scrollToEnd({ animated: false });
      let cancelled = false;
      loadTopics().then((stored) => {
        if (!cancelled) setTopics(stored);
      });
      return () => {
        cancelled = true;
      };
    }, []),
  );

  const noTopics = topics !== null && topics.length === 0;
  const trimmed = question.trim();
  const tooLong = question.length > MAX_QUESTION_LENGTH;
  const offline = offlineAt !== null;
  const canSend =
    trimmed !== '' &&
    !tooLong &&
    !streaming &&
    !offline &&
    rateLimit === null &&
    turns !== null &&
    topics !== null &&
    !noTopics;
  const canStartOver = turns !== null && !streaming;

  const patchLast = (patch: (t: Turn) => Turn) =>
    setTurns((all) => all && all.map((t, i) => (i === all.length - 1 ? patch(t) : t)));

  function confirmNewChat() {
    Alert.alert('Start a new chat?', 'This clears the current conversation.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'New chat',
        style: 'destructive',
        onPress: () => {
          setTurns([]);
          setSavedAt(null);
          clearChat().catch(() => {
            // The screen is already clear; the next finished turn overwrites the stored one.
          });
        },
      },
    ]);
  }

  async function send() {
    if (!canSend || !topics || !turns) return;
    const prior = turns;
    const history = buildHistory(prior);
    let answer = '';
    let sources: ChatSource[] = [];
    setQuestion('');
    setStreaming(true);
    setTurns([...prior, { question: trimmed, answer: '', sources: [], status: 'streaming' }]);
    const outcome = await askChat(
      { question: trimmed, topics, history },
      {
        onSources: (received) => {
          sources = received;
          if (mounted.current) patchLast((t) => ({ ...t, sources: received }));
        },
        onDelta: (text) => {
          answer += text;
          if (mounted.current) patchLast((t) => ({ ...t, answer: t.answer + text }));
        },
      },
    );
    let status: TurnStatus =
      outcome.type === 'done' ? 'done' : outcome.type === 'failed' ? 'error' : outcome.type;
    // `fetch` threw: only a device NetInfo reports as disconnected is offline. Connected (or
    // unknown) means the backend is unreachable, which is an ordinary failed answer.
    if (status === 'offline' && !(await isDisconnected())) status = 'error';
    const finished = [...prior, { question: trimmed, answer, sources, status }];
    // An offline turn never reached the server: the saved conversation and its time stay as
    // they were. Saved even if the screen is gone, so the answer survives.
    const saving = status === 'offline' ? null : saveChat(toSaved(finished));
    // The screen may be gone by the time the answer ends; there is nothing left to update.
    if (!mounted.current) return;
    patchLast((t) => ({ ...t, status }));
    setStreaming(false);
    if (status === 'offline') setOfflineAt(new Date().toISOString());
    if (outcome.type === 'rateLimited') setRateLimit({ retryAfterSec: outcome.retryAfterSec });
    saving
      ?.then((at) => {
        if (mounted.current) setSavedAt(at);
      })
      .catch(() => {
        // Not saved: the conversation stays on screen and the next finished turn tries again.
      });
  }

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.container} edges={['top']}>
        <KeyboardAvoidingView
          style={styles.container}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={styles.header}>
            <ThemedText type="subtitle">Ask about today&apos;s feed</ThemedText>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New chat"
            accessibilityState={{ disabled: !canStartOver }}
            disabled={!canStartOver}
            onPress={confirmNewChat}
            style={[
              styles.newChat,
              !canStartOver && styles.disabled,
            ]}>
            <ThemedText type="smallBold" style={styles.onAccent}>
              New chat
            </ThemedText>
          </Pressable>
          {offline && <OfflineBanner savedAt={savedAt ?? offlineAt} />}
          {turns === null ? (
            <View testID="chat-loading" style={styles.log}>
              {SKELETON_BUBBLES.map((b) => (
                <View key={b.key} style={{ alignSelf: b.side }}>
                  <Skeleton width={b.width} height={44} radius={12} />
                </View>
              ))}
            </View>
          ) : (
            <FlatList
              ref={list}
              testID="chat-log"
              data={turns}
              keyExtractor={(_, i) => String(i)}
              contentContainerStyle={styles.log}
              keyboardShouldPersistTaps="handled"
              onContentSizeChange={() => list.current?.scrollToEnd({ animated: streaming })}
              renderItem={({ item }) => (
                <View style={styles.turn}>
                  <View
                    testID="question"
                    style={[
                      styles.bubble,
                      styles.questionBubble,
                      { backgroundColor: theme.backgroundSelected },
                    ]}>
                    <ThemedText>{item.question}</ThemedText>
                  </View>
                  <View
                    style={[
                      styles.bubble,
                      styles.answerBubble,
                      { backgroundColor: theme.backgroundElement },
                    ]}>
                    <Answer turn={item} />
                  </View>
                </View>
              )}
            />
          )}
          <View style={[styles.composer, { borderColor: theme.backgroundSelected }]}>
            {noTopics && (
              <ThemedText type="small" themeColor="textSecondary" testID="pick-topics-hint">
                Pick topics first
              </ThemedText>
            )}
            {tooLong && (
              <ThemedText type="small" themeColor="textSecondary" testID="too-long-hint">
                {question.length}/{MAX_QUESTION_LENGTH} characters
              </ThemedText>
            )}
            <View style={styles.inputRow}>
              <TextInput
                accessibilityLabel="Question"
                value={question}
                onChangeText={setQuestion}
                placeholder="Ask about today's feed"
                placeholderTextColor={theme.textSecondary}
                multiline
                style={[styles.input, { color: theme.text, borderColor: theme.backgroundSelected }]}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Send"
                accessibilityState={{ disabled: !canSend }}
                disabled={!canSend}
                onPress={() => void send()}
                style={[styles.send, !canSend && styles.disabled]}>
                <ThemedText type="smallBold" style={styles.onAccent}>
                  Send
                </ThemedText>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
  },
  newChat: {
    zIndex: 1,
    position: 'absolute',
    right: Spacing.three,
    top: 60,
    minHeight: 44,
    minWidth: 100,
    justifyContent: 'center',
    backgroundColor: ACCENT,
    borderWidth: 1.5,
    borderColor: ACCENT,
    borderRadius: 22,
    paddingHorizontal: Spacing.three,
  },
  log: {
    gap: Spacing.three,
    padding: Spacing.three,
    paddingTop: 60,
  },
  turn: {
    gap: Spacing.two,
  },
  bubble: {
    maxWidth: '85%',
    borderRadius: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  questionBubble: {
    alignSelf: 'flex-end',
  },
  answerBubble: {
    alignSelf: 'flex-start',
  },
  skeletonLines: {
    width: 220,
    gap: Spacing.two,
    paddingVertical: Spacing.one,
  },
  sources: {
    gap: Spacing.one,
    marginTop: Spacing.two,
  },
  source: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
    paddingVertical: Spacing.one,
  },
  badge: {
    borderRadius: 4,
    paddingHorizontal: Spacing.two,
  },
  badgeText: {
    fontSize: 12,
  },
  sourceTitle: {
    flexShrink: 1,
    textDecorationLine: 'underline',
  },
  composer: {
    gap: Spacing.one,
    borderTopWidth: StyleSheet.hairlineWidth,
    padding: Spacing.two,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.two,
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 16,
  },
  send: {
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 8,
    paddingHorizontal: Spacing.three,
    backgroundColor: ACCENT,
  },
  disabled: {
    opacity: 0.5,
  },
  onAccent: {
    color: '#ffffff',
  },
});
