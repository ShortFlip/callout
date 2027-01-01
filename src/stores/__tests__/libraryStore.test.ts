import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// The store talks to Supabase only through the library api; stub it so a test
// can make the read fail and then succeed, the way a blip does.
vi.mock('@/lib/library/api', () => {
  class LibraryError extends Error {}
  return {
    LibraryError,
    loadLibrary: vi.fn(),
    loadSavedCards: vi.fn(),
    loadHeatRows: vi.fn(async () => []),
  };
});
vi.mock('@/lib/library/notify', () => ({
  notify: { error: vi.fn(), info: vi.fn(), success: vi.fn(), undo: vi.fn(() => 'undo-toast'), dismiss: vi.fn() },
}));

import * as api from '@/lib/library/api';
import { notify } from '@/lib/library/notify';
import { useLibraryStore } from '../libraryStore';
import type { CardTemplate } from '@/types/card';
import type { LibraryItem } from '@/types/library';

const loadLibrary = vi.mocked(api.loadLibrary);
const loadSavedCards = vi.mocked(api.loadSavedCards);

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  loadLibrary.mockReset();
  loadSavedCards.mockReset();
  useLibraryStore.setState({ loaded: false, loadFailed: false, ownerId: null, items: [], tags: [], savedCards: [] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Run load() through every retry delay without waiting in real time. */
async function loadWithTimers(ownerId: string): Promise<boolean> {
  const pending = useLibraryStore.getState().load(ownerId);
  await vi.runAllTimersAsync();
  return pending;
}

describe('libraryStore.load', () => {
  it('rides out one blip without ever reporting a failure', async () => {
    loadLibrary.mockRejectedValueOnce(new Error('blip')).mockResolvedValue({ items: [], tags: [] });
    loadSavedCards.mockResolvedValue([]);

    expect(await loadWithTimers('me')).toBe(true);
    expect(useLibraryStore.getState()).toMatchObject({ loaded: true, loadFailed: false, ownerId: 'me' });
  });

  it('flags a failed load, not a forever-loading one, and a retry clears it', async () => {
    // Every try of the first load fails: the page must get loadFailed, or it
    // shows its skeleton forever (the 2026-10-07 audit's stuck Library).
    loadLibrary.mockRejectedValue(new Error('offline'));
    loadSavedCards.mockResolvedValue([]);

    expect(await loadWithTimers('me')).toBe(false);
    expect(useLibraryStore.getState()).toMatchObject({ loaded: false, loadFailed: true });

    // Try Again re-runs load(); the server is back.
    loadLibrary.mockResolvedValue({ items: [], tags: [] });
    expect(await loadWithTimers('me')).toBe(true);
    expect(useLibraryStore.getState()).toMatchObject({ loaded: true, loadFailed: false });
  });
});

describe('replacing an unsaved card', () => {
  const store = () => useLibraryStore.getState();
  const undo = vi.mocked(notify.undo);
  const dismiss = vi.mocked(notify.dismiss);
  const saved = { id: 'card-1', name: 'Saved', board_size: 3, free_space: true, items: [], styles: {} } as unknown as CardTemplate;
  const item = (id: string) => ({ id, text: id, gameTagId: null, tagIds: [] }) as unknown as LibraryItem;
  const clickUndo = () => undo.mock.lastCall![1]();

  beforeEach(() => {
    useLibraryStore.setState({ ownerId: 'me', items: [item('a'), item('b')], loaded: true });
    store().newCard();
    store().addItem('a'); // an edit, which also drops any offer left by the last test
    store().clearCard();
    store().newCard();
    undo.mockClear();
    dismiss.mockClear();
  });

  it.each([
    ['opening a saved card', () => store().loadCard(saved)],
    ['New Card', () => store().newCard()],
  ])('%s offers Undo, which brings every square back', (_, replace) => {
    store().addItem('a');
    store().setName('Half built');
    const before = store().draft;
    replace();
    expect(store().draft.set).toEqual([]);
    expect(undo).toHaveBeenCalledTimes(1);
    clickUndo();
    expect(store().draft).toEqual(before);
  });

  it('says nothing when there was nothing to lose', () => {
    store().loadCard(saved); // over an empty card
    store().newCard(); // over an unchanged saved one
    expect(undo).not.toHaveBeenCalled();
  });

  it('keeps the offer while he looks at other cards, and drops it at the first edit', () => {
    store().addItem('a');
    store().newCard();
    store().loadCard(saved);
    expect(dismiss).not.toHaveBeenCalled();
    store().addItem('b');
    expect(dismiss).toHaveBeenCalledWith('undo-toast');
  });

  it('does not bring back an item deleted in the meantime', () => {
    store().addItem('a');
    store().addItem('b');
    store().newCard();
    useLibraryStore.setState({ items: [item('b')] });
    clickUndo();
    expect(store().draft.set.map((s) => s.libraryItemId)).toEqual(['b']);
  });
});
