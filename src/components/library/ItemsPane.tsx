'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, CheckCheck, ClipboardList, Flame, Gamepad2, ListChecks, ListFilter, Pencil, Plus, Search, Tag as TagIcon, Trash2, X } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { IconButton } from '@/components/ui/icon-button';
import { addItemDefaults, matchesFilter, revealFor } from '@/lib/library/add-item';
import { laneKeysFor, mixForBuild, textKey } from '@/lib/library/card-draft';
import { cardHeat, hitRate } from '@/lib/library/heat';
import { notify } from '@/lib/library/notify';
import { cn } from '@/lib/utils';
import { poolFor, useLibraryStore } from '@/stores/libraryStore';
import { GameGlyph } from './GameGlyph';
import { GameLogoDialog } from './GameLogoDialog';
import { GamePicker } from './GameMenu';
import { HostButton } from './HostButton';
import { ImportDialog } from './ImportDialog';
import { ItemRow } from './ItemRow';
import { ConfirmDialog, NewGameDialog, NewTagDialog } from './TagDialogs';
import type { LibraryItem, Tag } from '@/types/library';

/** How long a row stays lit after it was added; matches .item-flash in globals.css. */
const FLASH_MS = 1200;

const count = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`;

/**
 * Every item he has written. Click one to put it on the card or take it off;
 * type to search, and what is not there yet can be added from the same field.
 * Changing the library itself (rename, game, tags, delete) sits behind Select
 * Items, so a stray click while building a card can never edit an item.
 */
export function ItemsPane() {
  const items = useLibraryStore((s) => s.items);
  const tags = useLibraryStore((s) => s.tags);
  const filter = useLibraryStore((s) => s.filter);
  const search = useLibraryStore((s) => s.search);
  const selectedIds = useLibraryStore((s) => s.selectedIds);
  const addPick = useLibraryStore((s) => s.addPick);
  const addLastGame = useLibraryStore((s) => s.addLastGame);
  const draft = useLibraryStore((s) => s.draft);
  const heat = useLibraryStore((s) => s.heat);
  const store = useLibraryStore.getState;
  const { setFilter, setSearch, toggleSelected, renameItem, addItem, removeItem } = store();

  // View preferences: nothing the card or the database cares about.
  const [hottestFirst, setHottestFirst] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [dialog, setDialog] = useState<'import' | 'game' | 'tag' | 'delete' | null>(null);
  const [logoGame, setLogoGame] = useState<string | null>(null);
  const [logoOpen, setLogoOpen] = useState(false);
  const [flash, setFlash] = useState<{ id: string; n: number } | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const games = useMemo(() => tags.filter((t) => t.kind === 'game'), [tags]);
  const extraTags = useMemo(() => tags.filter((t) => t.kind === 'tag'), [tags]);
  const gameIds = useMemo(() => new Set(games.map((g) => g.id)), [games]);
  const gameById = useMemo(() => new Map(games.map((g) => [g.id, g])), [games]);
  const filterTag = tags.find((t) => t.id === filter);
  const filterName = filter === 'none' ? 'No Game' : filterTag?.name;
  const hasHeat = Object.keys(heat).length > 0;
  const byHeat = hottestFirst && hasHeat;

  // Tonight's games come first. Read from the mix, not from what is on the
  // card, so the list never reorders under the pointer as he picks.
  const tonight = useMemo(() => {
    const pool = poolFor(items, draft);
    return new Set(mixForBuild(draft.mix, laneKeysFor(pool, tags)).lanes.filter((l) => l.count > 0).map((l) => l.gameTagId));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only these parts of the draft matter; the rest changes with every pick
  }, [items, tags, draft.mix, draft.poolIds]);

  const needle = textKey(search);
  const visible = useMemo(() => {
    // A search looks everywhere: an item hidden by the filter would otherwise read as missing.
    const shown = items.filter((item) => (needle ? textKey(item.text).includes(needle) : matchesFilter(item, filter, gameIds)));
    const order = new Map<string | null, number>(games.map((g, i) => [g.id, i]));
    const rank = (item: LibraryItem) =>
      (tonight.has(item.gameTagId) ? 0 : games.length + 1) + (order.get(item.gameTagId) ?? games.length);
    // Array.sort is stable, so within a game the library's own order holds.
    if (!byHeat) return [...shown].sort((a, b) => rank(a) - rank(b));
    // Hot first; items with no history sink to the bottom (unknown is not cold).
    // More appearances breaks a tie, since that rate is the better-founded one.
    return [...shown].sort((a, b) => {
      const ra = hitRate(heat[a.id]);
      const rb = hitRate(heat[b.id]);
      if (ra === null || rb === null) return ra === rb ? 0 : ra === null ? 1 : -1;
      return rb - ra || (heat[b.id]?.appearances ?? 0) - (heat[a.id]?.appearances ?? 0);
    });
  }, [items, filter, needle, gameIds, games, tonight, byHeat, heat]);

  const onCard = useMemo(
    () => new Set(draft.set.map((s) => s.libraryItemId).filter((id): id is string => !!id)),
    [draft.set],
  );
  const heatNow = useMemo(() => (byHeat ? cardHeat(draft.set, items, heat) : null), [byHeat, draft.set, items, heat]);

  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedItems = useMemo(() => items.filter((i) => selected.has(i.id)), [items, selected]);
  const allSelected = visible.length > 0 && visible.every((i) => selected.has(i.id));

  // Stable callbacks so memoised rows only re-render when their own item changes.
  const onToggleCard = useCallback((id: string, on: boolean) => { if (on) removeItem(id); else addItem(id); }, [addItem, removeItem]);
  const stopEditing = useCallback(() => setEditingId(null), []);

  // After the list has rendered the lit row: bring it into view, and let it go after FLASH_MS.
  useEffect(() => {
    if (!flash) return;
    listRef.current?.querySelector(`[data-item-id="${flash.id}"]`)?.scrollIntoView({ block: 'nearest' });
    const timer = window.setTimeout(() => setFlash(null), FLASH_MS);
    return () => window.clearTimeout(timer);
  }, [flash]);

  // ── Adding what was typed ──
  const defaults = addItemDefaults(filter, tags, addLastGame);
  const newGameId = addPick ? addPick.gameTagId : defaults.gameTagId;
  // The library never holds the same words twice, so an exact match is the item itself.
  const isNew = needle.length > 0 && !items.some((item) => textKey(item.text) === needle);

  async function addTyped() {
    const text = search.trim();
    if (!isNew || adding) return;
    setAdding(true);
    const result = await store().importList([text], newGameId, defaults.tagIds, 'Could not add that item. Nothing was added.');
    setAdding(false);
    searchRef.current?.focus();
    // Failed: the store has already said so. The text stays for a retry.
    if (!result) return;
    // Clear only what was saved: if he has typed the next one meanwhile, that text is his.
    if (store().search.trim() === text) setSearch('');
    const item = store().items.find((i) => textKey(i.text) === textKey(text));
    if (!item) return;
    if (revealFor(item, store().filter, '', gameIds).showAll) setFilter('all');
    setFlash((current) => ({ id: item.id, n: (current?.n ?? 0) + 1 }));
  }

  // ── Changing what is selected ──
  function stopSelecting() {
    setSelecting(false);
    setEditingId(null);
    store().clearSelection();
  }

  async function moveTo(game: Tag | null) {
    const ids = [...selectedIds];
    if (await store().setGameFor(ids, game?.id ?? null)) notify.success(`${count(ids.length)} moved to ${game?.name ?? 'No Game'}`);
  }

  const none = selectedIds.length === 0;
  const shownLogoGame = games.find((g) => g.id === logoGame);

  return (
    <>
      <div className="flex items-center gap-3">
        <Search aria-hidden className="size-5 shrink-0" />
        <input
          ref={searchRef}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setSearch('');
            // Enter adds only when nothing matches, so a search for "goal" never becomes an item.
            if (e.key === 'Enter' && visible.length === 0) void addTyped();
          }}
          placeholder={filterName ? `Search Or Add To ${filterName}` : 'Search Or Add An Item'}
          aria-label="Search Or Add An Item"
          autoComplete="off"
          className="h-9 min-w-0 flex-1 border-b-2 border-input bg-transparent text-foreground outline-none transition-colors duration-150 placeholder:text-muted-foreground hover:border-muted-foreground focus:border-primary"
        />
        <div className="flex">
          <DropdownMenu>
            <DropdownMenuTrigger className={cn('icon-btn', filter !== 'all' && 'is-on')} aria-label={filterName ? `Showing ${filterName}` : 'Filter Items'}>
              <ListFilter />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-96 w-64">
              <DropdownMenuRadioGroup value={filter} onValueChange={(id: string) => setFilter(id)}>
                <FilterOption value="all" name="All Items" n={items.length} />
                {games.map((g) => (
                  <FilterOption key={g.id} value={g.id} name={g.name} n={items.filter((i) => i.gameTagId === g.id).length} glyph={<GameGlyph game={g} />} />
                ))}
                <FilterOption value="none" name="No Game" n={items.filter((i) => i.gameTagId === null).length} />
                {extraTags.length > 0 && <DropdownMenuSeparator />}
                {extraTags.map((t) => (
                  <FilterOption key={t.id} value={t.id} name={t.name} n={items.filter((i) => i.tagIds.includes(t.id)).length} glyph={<TagIcon />} />
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          {/* Only once there is history to sort by; before that it would do nothing. */}
          {hasHeat && (
            <IconButton icon={Flame} label="Most Marked First" on={byHeat} aria-pressed={byHeat} onClick={() => setHottestFirst((on) => !on)} className="tip-left" />
          )}
        </div>
      </div>

      <div className="@container flex min-h-0 flex-col">
        {isNew && (
          <div className="mb-2 flex h-10 shrink-0 items-center gap-2 text-foreground" data-testid="add-item">
            <button
              type="button"
              disabled={adding}
              onClick={() => void addTyped()}
              className="flex h-8 min-w-0 cursor-pointer items-center gap-2 rounded-lg bg-card px-3 outline-none transition-colors duration-150 hover:bg-muted active:opacity-80 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              <Plus className="size-4 shrink-0 text-primary" />
              <span className="truncate">Add “{search.trim()}”</span>
            </button>
            <span className="shrink-0 text-muted-foreground">to</span>
            <GamePicker games={games} value={newGameId} onChange={store().pickAddGame} finalFocus={searchRef} />
          </div>
        )}
        {items.length === 0 && !needle ? (
          <div className="grid flex-1 content-center justify-items-center gap-2 text-center" data-testid="empty-library">
            <p className="text-[1.75rem] font-semibold text-foreground">Your Library Is Empty</p>
            <p>Type an item above, or paste a whole list with Import List.</p>
          </div>
        ) : visible.length === 0 ? (
          !isNew && <p className="py-4">Nothing in {filterName ?? 'your library'} yet.</p>
        ) : (
          // Keyed by filter so a new filter starts at the top, not mid-scroll.
          <ul
            key={filter}
            ref={listRef}
            aria-label="Library Items"
            className="grid min-h-0 flex-1 content-start gap-x-6 overflow-x-hidden overflow-y-auto pr-2 [scrollbar-width:thin] @min-[28rem]:grid-cols-2"
          >
            {visible.map((item) => (
              <ItemRow
                key={item.id}
                item={item}
                game={item.gameTagId ? gameById.get(item.gameTagId) ?? null : null}
                onCard={onCard.has(item.id)}
                onToggleCard={onToggleCard}
                selecting={selecting}
                selected={selected.has(item.id)}
                onToggleSelected={toggleSelected}
                showHeat={byHeat}
                heat={heat[item.id]}
                editing={editingId === item.id}
                onRename={renameItem}
                onStopEditing={stopEditing}
                flash={flash?.id === item.id ? flash.n : 0}
              />
            ))}
          </ul>
        )}
      </div>

      {selecting ? (
        <div className="tip-up flex h-[3.25rem] items-center" data-testid="bulk-bar">
          <p className="mr-auto whitespace-nowrap text-foreground tabular-nums">{none ? 'Click Items To Select' : `${selectedIds.length} Selected`}</p>
          <IconButton
            icon={CheckCheck}
            label={allSelected ? 'Select None' : 'Select All Shown'}
            on={allSelected}
            disabled={visible.length === 0}
            onClick={() => store().setSelected(allSelected ? [] : visible.map((i) => i.id))}
          />
          <IconButton icon={Pencil} label="Rename" disabled={selectedIds.length !== 1} onClick={() => setEditingId(selectedIds[0])} />
          <DropdownMenu>
            <DropdownMenuTrigger className="icon-btn" aria-label="Set Game" disabled={none}><Gamepad2 /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" side="top" className="max-h-96 w-60">
              {games.map((g) => (
                <DropdownMenuItem key={g.id} onClick={() => void moveTo(g)}><GameGlyph game={g} />{g.name}</DropdownMenuItem>
              ))}
              {games.length > 0 && <DropdownMenuSeparator />}
              <DropdownMenuItem onClick={() => void moveTo(null)}><GameGlyph game={null} />No Game</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger className="icon-btn" aria-label="Tags" disabled={none}><TagIcon /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" side="top" className="max-h-96 w-60">
              {/* Ticked when every selected item has the tag; a click then takes it off them all. */}
              {extraTags.map((t) => {
                const all = selectedItems.every((i) => i.tagIds.includes(t.id));
                return (
                  <DropdownMenuItem
                    key={t.id}
                    closeOnClick={false}
                    onClick={() => void (all ? store().removeTagFrom([...selectedIds], t.id) : store().addTagTo([...selectedIds], t.id))}
                    className="justify-between"
                  >
                    {t.name}
                    {all && <Check aria-label="On" />}
                  </DropdownMenuItem>
                );
              })}
              {extraTags.length > 0 && <DropdownMenuSeparator />}
              <DropdownMenuItem onClick={() => setDialog('tag')}><Plus />New Tag</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <IconButton icon={Trash2} label="Delete" disabled={none} onClick={() => setDialog('delete')} />
          <IconButton icon={X} label="Done Selecting" onClick={stopSelecting} className="tip-left" />
        </div>
      ) : (
        <div className="tip-up flex items-center">
          <IconButton icon={ClipboardList} label="Import List" onClick={() => setDialog('import')} className="tip-right" />
          <DropdownMenu>
            <DropdownMenuTrigger className="icon-btn" aria-label="Games"><Gamepad2 /></DropdownMenuTrigger>
            <DropdownMenuContent side="top" className="max-h-96 w-64">
              <DropdownMenuItem onClick={() => setDialog('game')}><Plus />New Game</DropdownMenuItem>
              {games.length > 0 && <DropdownMenuSeparator />}
              {games.map((g) => (
                <DropdownMenuItem key={g.id} onClick={() => { setLogoGame(g.id); setLogoOpen(true); }}>
                  <GameGlyph game={g} />
                  <span className="truncate">{g.name} Logo</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <IconButton icon={TagIcon} label="New Tag" onClick={() => setDialog('tag')} />
          <IconButton icon={ListChecks} label="Select Items" disabled={items.length === 0} onClick={() => setSelecting(true)} />
          {heatNow && heatNow.rate !== null && (
            <p
              className="ml-3 whitespace-nowrap tabular-nums"
              title={`How often this card's squares got marked before, from the ${heatNow.withData} of ${heatNow.total} with a past`}
              data-testid="card-heat"
            >
              Card {Math.round(heatNow.rate * 100)}%
            </p>
          )}
          <div className="ml-auto"><HostButton /></div>
        </div>
      )}

      <ImportDialog open={dialog === 'import'} onOpenChange={(open) => setDialog(open ? 'import' : null)} />
      <NewGameDialog open={dialog === 'game'} onOpenChange={(open) => setDialog(open ? 'game' : null)} />
      <NewTagDialog open={dialog === 'tag'} onOpenChange={(open) => setDialog(open ? 'tag' : null)} />
      {shownLogoGame && <GameLogoDialog game={shownLogoGame} open={logoOpen} onOpenChange={setLogoOpen} />}
      <ConfirmDialog
        open={dialog === 'delete'}
        onOpenChange={(open) => setDialog(open ? 'delete' : null)}
        title={`Delete ${selectedIds.length} ${selectedIds.length === 1 ? 'Item' : 'Items'}?`}
        body="Saved cards keep their own copies."
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          const n = selectedIds.length;
          if (await store().deleteItems([...selectedIds])) notify.success(`Deleted ${count(n)}`);
        }}
      />
    </>
  );
}

function FilterOption({ value, name, n, glyph }: { value: string; name: string; n: number; glyph?: React.ReactNode }) {
  return (
    <DropdownMenuRadioItem value={value} closeOnClick>
      {glyph ?? <GameGlyph game={null} />}
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <span className="tabular-nums">{n}</span>
    </DropdownMenuRadioItem>
  );
}
