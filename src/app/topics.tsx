import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Skeleton } from '@/components/skeleton';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/lib/api';
import { isValidTopicName, loadTopics, MAX_TOPICS, saveTopics } from '@/lib/topics-store';

const INVALID_MESSAGE = 'Use 1–40 letters, digits, spaces or . + # -';
const FULL_MESSAGE = `You can pick up to ${MAX_TOPICS} topics`;
const ACCENT = '#3c87f7';
const ERROR = '#e5484d';
const SKELETON_CHIP_WIDTHS = [72, 96, 64, 110, 84, 70];

function normalize(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

type SuggestionsState = { status: 'loading' | 'error' } | { status: 'ready'; names: string[] };

async function fetchSuggestions(): Promise<SuggestionsState> {
  try {
    const names = (await api.getSuggestions()).map(normalize);
    return { status: 'ready', names: [...new Set(names)] };
  } catch {
    return { status: 'error' };
  }
}

type ChipProps = {
  label: string;
  selected: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  onPress: () => void;
};

function Chip({ label, selected, disabled = false, accessibilityLabel, onPress }: ChipProps) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.chip,
        selected
          ? { backgroundColor: ACCENT, borderColor: ACCENT }
          : { borderColor: theme.backgroundSelected },
        disabled && styles.disabled,
      ]}>
      <ThemedText type="small" style={selected ? styles.selectedText : undefined}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

export default function TopicsScreen() {
  const router = useRouter();
  const theme = useTheme();
  const [selection, setSelection] = useState<string[] | null>(null);
  const [suggestions, setSuggestions] = useState<SuggestionsState>({ status: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [draft, setDraft] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadTopics().then((topics) => {
      if (!cancelled) setSelection(topics);
    });
    fetchSuggestions().then((state) => {
      if (!cancelled) setSuggestions(state);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    const state = await fetchSuggestions();
    // A failed refresh keeps no stale list: the error replaces it.
    setSuggestions(state);
    setRefreshing(false);
  }, []);

  const selected = selection ?? [];
  const full = selected.length >= MAX_TOPICS;

  function toggle(name: string) {
    if (selected.includes(name)) {
      setSelection(selected.filter((n) => n !== name));
      // A freed slot makes the typed topic addable again.
      if (inputError === FULL_MESSAGE) setInputError(null);
    } else if (!full) setSelection([...selected, name]);
  }

  function add() {
    const name = normalize(draft);
    if (!isValidTopicName(name)) {
      setInputError(INVALID_MESSAGE);
      return;
    }
    if (!selected.includes(name)) {
      // Keep the draft so the typed topic is not lost while the list is full.
      if (full) {
        setInputError(FULL_MESSAGE);
        return;
      }
      setSelection([...selected, name]);
    }
    setInputError(null);
    setDraft('');
  }

  async function save() {
    setSaving(true);
    setSaveError(null);
    try {
      await saveTopics(selected);
      router.navigate('/');
    } catch {
      setSaveError("Couldn't save your topics. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScrollView
          testID="topics-scroll"
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
          <ThemedText type="subtitle">Topics</ThemedText>

          <View style={styles.section}>
            <ThemedText type="smallBold">Your topics</ThemedText>
            <View style={styles.chips}>
              {selected.map((name) => (
                <Chip
                  key={name}
                  label={`${name} ×`}
                  accessibilityLabel={`Remove ${name}`}
                  selected
                  onPress={() => toggle(name)}
                />
              ))}
            </View>
            <ThemedText type="small" themeColor="textSecondary">
              {selected.length}/{MAX_TOPICS} selected
            </ThemedText>
          </View>

          <View style={styles.section}>
            <ThemedText type="smallBold">Suggestions</ThemedText>
            {suggestions.status === 'loading' && (
              <View style={styles.chips} testID="suggestions-loading">
                {SKELETON_CHIP_WIDTHS.map((width, i) => (
                  <Skeleton key={i} width={width} height={36} radius={18} />
                ))}
              </View>
            )}
            {suggestions.status === 'error' && (
              <ThemedText type="small" themeColor="textSecondary">
                Couldn&apos;t load suggestions
              </ThemedText>
            )}
            {suggestions.status === 'ready' && (
              <View style={styles.chips}>
                {suggestions.names.map((name) => {
                  const on = selected.includes(name);
                  return (
                    <Chip
                      key={name}
                      label={name}
                      selected={on}
                      disabled={!on && full}
                      onPress={() => toggle(name)}
                    />
                  );
                })}
              </View>
            )}
          </View>

          <View style={styles.section}>
            <View style={styles.addRow}>
              <TextInput
                value={draft}
                onChangeText={(text) => {
                  setDraft(text);
                  setInputError(null);
                }}
                onSubmitEditing={add}
                accessibilityLabel="Custom topic"
                placeholder="Add your own topic"
                placeholderTextColor={theme.textSecondary}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="done"
                style={[
                  styles.input,
                  { color: theme.text, borderColor: inputError ? ERROR : theme.backgroundSelected },
                ]}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: full }}
                disabled={full}
                onPress={add}
                style={[
                  styles.button,
                  { borderColor: theme.backgroundSelected },
                  full && styles.disabled,
                ]}>
                <ThemedText type="small">Add</ThemedText>
              </Pressable>
            </View>
            {inputError && (
              <ThemedText type="small" accessibilityRole="alert" style={styles.error}>
                {inputError}
              </ThemedText>
            )}
          </View>

          {saveError && (
            <ThemedText type="small" accessibilityRole="alert" style={styles.error}>
              {saveError}
            </ThemedText>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: selected.length === 0 || saving }}
            disabled={selected.length === 0 || saving}
            onPress={save}
            style={[
              styles.button,
              styles.save,
              (selected.length === 0 || saving) && styles.disabled,
            ]}>
            <ThemedText type="smallBold" style={styles.selectedText}>
              Save
            </ThemedText>
          </Pressable>
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    gap: Spacing.four,
    padding: Spacing.four,
  },
  section: {
    gap: Spacing.two,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  chip: {
    minHeight: 36,
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: Spacing.three,
  },
  selectedText: {
    color: '#ffffff',
  },
  disabled: {
    opacity: 0.4,
  },
  addRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  input: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: Spacing.three,
    fontSize: 16,
  },
  button: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: Spacing.three,
  },
  save: {
    backgroundColor: ACCENT,
    borderColor: ACCENT,
  },
  error: {
    color: ERROR,
  },
});
