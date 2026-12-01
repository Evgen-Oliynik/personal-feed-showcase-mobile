import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';

import FeedScreen from '@/app/index';
import TopicsScreen from '@/app/topics';
import { api } from '@/lib/api';
import { loadTopics, MAX_TOPICS, saveTopics } from '@/lib/topics-store';

const SUGGESTIONS = ['React', 'rust', 'go', 'python', 'ai'];

function getSuggestions() {
  return jest.spyOn(api, 'getSuggestions');
}

async function renderTopics() {
  const router = await renderRouter(
    { index: FeedScreen, topics: TopicsScreen },
    {
      initialUrl: '/topics',
    },
  );
  return router;
}

async function renderLoaded() {
  const router = await renderTopics();
  await screen.findByRole('button', { name: 'rust' });
  return router;
}

function chip(name: string) {
  return screen.getByRole('button', { name });
}

function isSelected(name: string) {
  return chip(name).props.accessibilityState?.selected === true;
}

function isDisabled(name: string) {
  return chip(name).props.accessibilityState?.disabled === true;
}

describe('Topics screen', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    getSuggestions().mockResolvedValue(SUGGESTIONS);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('shows the stored topics pre-selected, the suggestions and the counter', async () => {
    await saveTopics(['rust', 'kotlin']);
    await renderLoaded();

    expect(screen.getByRole('button', { name: 'Remove rust' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove kotlin' })).toBeTruthy();
    expect(screen.getByText('2/10 selected')).toBeTruthy();
    // Suggestions are normalised to lowercase; the stored one is selected.
    expect(isSelected('react')).toBe(false);
    expect(isSelected('rust')).toBe(true);
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
  });

  it('toggles a suggestion on and off', async () => {
    await renderLoaded();
    expect(screen.getByText('0/10 selected')).toBeTruthy();

    await fireEvent.press(chip('go'));
    expect(isSelected('go')).toBe(true);
    expect(screen.getByRole('button', { name: 'Remove go' })).toBeTruthy();
    expect(screen.getByText('1/10 selected')).toBeTruthy();

    await fireEvent.press(chip('go'));
    expect(isSelected('go')).toBe(false);
    expect(screen.queryByRole('button', { name: 'Remove go' })).toBeNull();
    expect(screen.getByText('0/10 selected')).toBeTruthy();
  });

  it('removes a selected topic from Your topics', async () => {
    await saveTopics(['rust']);
    await renderLoaded();
    await fireEvent.press(screen.getByRole('button', { name: 'Remove rust' }));
    expect(isSelected('rust')).toBe(false);
    expect(screen.getByText('0/10 selected')).toBeTruthy();
  });

  it('adds a topic of my own, normalised', async () => {
    await renderLoaded();
    await fireEvent.changeText(screen.getByLabelText('Custom topic'), '  Machine   Learning ');
    await fireEvent.press(chip('Add'));
    expect(screen.getByRole('button', { name: 'Remove machine learning' })).toBeTruthy();
    expect(screen.getByLabelText('Custom topic').props.value).toBe('');
    expect(screen.getByText('1/10 selected')).toBeTruthy();
  });

  it('shows an inline error for an invalid name and does not add it', async () => {
    await renderLoaded();
    await fireEvent.changeText(screen.getByLabelText('Custom topic'), 'c$harp!');
    await fireEvent.press(chip('Add'));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Use 1–40 letters, digits, spaces or . + # -',
    );
    expect(screen.getByText('0/10 selected')).toBeTruthy();
    expect(screen.getByLabelText('Custom topic').props.value).toBe('c$harp!');

    await fireEvent.changeText(screen.getByLabelText('Custom topic'), 'c#');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('disables unselected chips and Add at 10 topics', async () => {
    const stored = Array.from({ length: MAX_TOPICS }, (_, i) => `topic ${i}`);
    stored[0] = 'rust';
    await saveTopics(stored);
    await renderLoaded();

    expect(screen.getByText('10/10 selected')).toBeTruthy();
    expect(isDisabled('react')).toBe(true);
    expect(isDisabled('rust')).toBe(false);
    expect(isDisabled('Add')).toBe(true);

    await fireEvent.press(chip('react'));
    expect(isSelected('react')).toBe(false);

    // Freeing a slot enables them again.
    await fireEvent.press(chip('rust'));
    expect(isDisabled('react')).toBe(false);
    expect(isDisabled('Add')).toBe(false);
  });

  it('keeps the typed topic and says why on return at 10 topics', async () => {
    const stored = Array.from({ length: MAX_TOPICS }, (_, i) => `topic ${i}`);
    stored[0] = 'rust';
    await saveTopics(stored);
    await renderLoaded();
    const field = screen.getByLabelText('Custom topic');

    // A name already selected is a no-op, with no error.
    await fireEvent.changeText(field, 'Rust');
    await fireEvent(field, 'submitEditing');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('10/10 selected')).toBeTruthy();

    // An invalid name still shows the invalid-name error first.
    await fireEvent.changeText(field, 'c$harp!');
    await fireEvent(field, 'submitEditing');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Use 1–40 letters, digits, spaces or . + # -',
    );

    await fireEvent.changeText(field, 'kotlin');
    expect(screen.queryByRole('alert')).toBeNull();
    await fireEvent(field, 'submitEditing');
    expect(screen.getByRole('alert')).toHaveTextContent('You can pick up to 10 topics');
    expect(screen.getByLabelText('Custom topic').props.value).toBe('kotlin');
    expect(screen.queryByRole('button', { name: 'Remove kotlin' })).toBeNull();
    expect(screen.getByText('10/10 selected')).toBeTruthy();

    // Changing the draft clears the error.
    await fireEvent.changeText(field, 'kotlin ');
    expect(screen.queryByRole('alert')).toBeNull();

    // So does a deselect, which frees a slot for the kept draft.
    await fireEvent(field, 'submitEditing');
    expect(screen.getByRole('alert')).toHaveTextContent('You can pick up to 10 topics');
    await fireEvent.press(screen.getByRole('button', { name: 'Remove rust' }));
    expect(screen.queryByRole('alert')).toBeNull();
    await fireEvent(field, 'submitEditing');
    expect(screen.getByRole('button', { name: 'Remove kotlin' })).toBeTruthy();
    expect(screen.getByLabelText('Custom topic').props.value).toBe('');
  });

  it('saves the topics and switches to the Feed tab', async () => {
    await saveTopics(['rust']);
    const router = await renderLoaded();
    await fireEvent.press(chip('go'));
    await fireEvent.press(chip('Save'));

    await waitFor(() => expect(router.getPathname()).toBe('/'));
    await expect(loadTopics()).resolves.toEqual(['rust', 'go']);
  });

  it('disables Save with no topics selected', async () => {
    await renderLoaded();
    expect(isDisabled('Save')).toBe(true);
  });

  it('shows skeleton chips while suggestions load', async () => {
    let resolve!: (names: string[]) => void;
    getSuggestions().mockReturnValue(new Promise((r) => (resolve = r)));
    await renderTopics();

    const loading = screen.getByTestId('suggestions-loading');
    expect(
      within(loading).getAllByTestId('skeleton', { includeHiddenElements: true }).length,
    ).toBeGreaterThan(0);

    await act(async () => resolve(SUGGESTIONS));
    expect(screen.queryByTestId('suggestions-loading')).toBeNull();
    expect(screen.queryAllByTestId('skeleton', { includeHiddenElements: true })).toHaveLength(0);
    expect(chip('rust')).toBeTruthy();
  });

  it('shows "Couldn\'t load suggestions" on a failed load, with the own-topic field usable', async () => {
    getSuggestions().mockRejectedValue(new Error('offline'));
    await renderTopics();

    expect(await screen.findByText("Couldn't load suggestions")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Custom topic'), 'rust');
    await fireEvent.press(chip('Add'));
    expect(screen.getByRole('button', { name: 'Remove rust' })).toBeTruthy();
  });

  it('reloads the suggestions on pull-to-refresh', async () => {
    getSuggestions().mockRejectedValueOnce(new Error('offline'));
    await renderTopics();
    await screen.findByText("Couldn't load suggestions");
    expect(api.getSuggestions).toHaveBeenCalledTimes(1);

    const scroll = screen.getByTestId('topics-scroll');
    await act(async () => {
      await scroll.props.refreshControl.props.onRefresh();
    });

    expect(api.getSuggestions).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Couldn't load suggestions")).toBeNull();
    expect(chip('rust')).toBeTruthy();
  });
});
