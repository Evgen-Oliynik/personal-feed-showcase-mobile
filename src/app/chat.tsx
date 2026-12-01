import { useFocusEffect } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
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
import { loadTopics } from '@/lib/topics-store';

const ACCENT = '#3c87f7';
/** The backend rejects longer questions. */
const MAX_QUESTION_LENGTH = 500;
const SKELETON_LINES = ['90%', '75%', '50%'] as const;

interface Turn {
  question: string;
  answer: string;
  sources: ChatSource[];
  status: TurnStatus;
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
  const [turns, setTurns] = useState<Turn[]>([]);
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

  // Chat is a tab that stays mounted: re-read the topics on every focus, so a Save on the
  // Topics tab applies to the next question.
  useFocusEffect(
    useCallback(() => {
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
  const canSend = trimmed !== '' && !tooLong && !streaming && topics !== null && !noTopics;

  const patchLast = (patch: (t: Turn) => Turn) =>
    setTurns((all) => all.map((t, i) => (i === all.length - 1 ? patch(t) : t)));

  async function send() {
    if (!canSend || !topics) return;
    const history = buildHistory(turns);
    setQuestion('');
    setStreaming(true);
    setTurns((all) => [
      ...all,
      { question: trimmed, answer: '', sources: [], status: 'streaming' },
    ]);
    const outcome = await askChat(
      { question: trimmed, topics, history },
      {
        onSources: (sources) => {
          if (mounted.current) patchLast((t) => ({ ...t, sources }));
        },
        onDelta: (text) => {
          if (mounted.current) patchLast((t) => ({ ...t, answer: t.answer + text }));
        },
      },
    );
    // The screen may be gone by the time the answer ends; there is nothing left to update.
    if (!mounted.current) return;
    const status: TurnStatus =
      outcome.type === 'done' ? 'done' : outcome.type === 'failed' ? 'error' : outcome.type;
    patchLast((t) => ({ ...t, status }));
    setStreaming(false);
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
          <FlatList
            ref={list}
            testID="chat-log"
            data={turns}
            keyExtractor={(_, i) => String(i)}
            contentContainerStyle={styles.log}
            keyboardShouldPersistTaps="handled"
            // Keeps the newest message in view as the answer grows.
            onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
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
    paddingVertical: Spacing.two,
  },
  log: {
    gap: Spacing.three,
    padding: Spacing.three,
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
