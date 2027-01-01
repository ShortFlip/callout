export type ThemeId = 'slate' | 'charcoal' | 'cool-light' | 'warm-light';

export interface Theme {
  id: ThemeId;
  label: string;
  /** Preview swatch colours: the room, then mine and theirs. */
  bg: string;
  mine: string;
  theirs: string;
  dark: boolean;
}

/** The palettes themselves live in globals.css; these are only the swatches. */
export const THEMES: Theme[] = [
  { id: 'slate',      label: 'Slate',         bg: '#1d2127', mine: '#f2b27a', theirs: '#8fc1d9', dark: true  },
  { id: 'charcoal',   label: 'Warm Charcoal', bg: '#231f1d', mine: '#e39d80', theirs: '#a8c49e', dark: true  },
  { id: 'cool-light', label: 'Cool Light',    bg: '#e8eaed', mine: '#a94a2c', theirs: '#2b716a', dark: false },
  { id: 'warm-light', label: 'Warm Light',    bg: '#f0edea', mine: '#86476a', theirs: '#4c6a46', dark: false },
];

const STORAGE_KEY = 'callout:theme';
const DEFAULT: ThemeId = 'slate';

/**
 * The saved theme. The six palettes before the 2027 look are gone; someone on
 * the old light one (Latte) stays light, everyone else gets the default.
 */
export function getSavedTheme(): ThemeId {
  if (typeof window === 'undefined') return DEFAULT;
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === 'latte') return 'warm-light';
  return THEMES.find((theme) => theme.id === saved)?.id ?? DEFAULT;
}

export function applyTheme(id: ThemeId) {
  const theme = THEMES.find((t) => t.id === id) ?? THEMES[0];
  const html = document.documentElement;

  html.classList.toggle('dark', theme.dark);
  html.dataset.theme = theme.id;

  localStorage.setItem(STORAGE_KEY, theme.id);
}
