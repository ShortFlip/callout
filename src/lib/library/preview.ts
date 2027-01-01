import { fisherYates } from '@/lib/game/shuffle';
import { seededRng } from '@/lib/game/seed-rng';
import type { CardTemplate, SquareItem } from '@/types/card';

/**
 * A saved card laid out as a board, for the screens that show one before the
 * game starts (Home, the Lobby).
 *
 * The squares are dealt, not listed in saved order, because that is how a round
 * will look: saved order puts one game in a block. Seeded by the card's own id,
 * so the same card always looks the same. FREE goes in the middle; an even
 * size has no middle and places it at random when the round starts, so there it
 * takes the last square.
 */
export function previewSquares(card: CardTemplate): SquareItem[] {
  const total = card.board_size * card.board_size;
  const items = (Array.isArray(card.items) ? (card.items as unknown as SquareItem[]) : [])
    .filter((item) => item && !item.isFreeSpace);
  const squares = fisherYates(items, seededRng(card.id)).slice(0, card.free_space ? total - 1 : total);
  // A short card keeps its blanks at the end, so FREE still lands in place.
  while (squares.length < (card.free_space ? total - 1 : total)) squares.push({ text: '' });
  if (card.free_space) {
    squares.splice(card.board_size % 2 === 1 ? Math.floor(total / 2) : total - 1, 0, { text: 'Free', isFreeSpace: true });
  }
  return squares;
}
