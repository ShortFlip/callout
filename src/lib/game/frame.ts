/**
 * The game screen's rows and columns, shared with its loading skeleton so the
 * board lands exactly where its outline was. A win shortens the board to make
 * room for the banner; a friend's win also puts their card beside mine.
 */
const FRAME =
  'grid h-screen gap-3 overflow-hidden px-10 py-6 text-[1.0625rem] leading-tight text-muted-foreground';

export const GAME_FRAME = {
  live: `${FRAME} grid-rows-[3rem_minmax(0,1fr)_3rem]`,
  won: `${FRAME} grid-rows-[3rem_7.5rem_minmax(0,1fr)_3.25rem]`,
};

const COLUMNS = 'grid min-h-0 gap-6';

export const GAME_COLUMNS = {
  live: `${COLUMNS} grid-cols-[minmax(15rem,1fr)_minmax(0,39.5rem)_minmax(3rem,1fr)]`,
  iWon: `${COLUMNS} grid-cols-[minmax(15rem,1fr)_minmax(0,31rem)_minmax(3rem,1fr)]`,
  friendWon: `${COLUMNS} grid-cols-[minmax(0,28.5rem)_minmax(0,28.5rem)_minmax(8.5rem,1fr)]`,
};
