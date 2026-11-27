export type ThemeId = 'aurora' | 'analog' | 'midnight' | 'vinyl' | 'terminal' | 'daylight';

export interface StudioTheme {
  id: ThemeId;
  name: string;
  tagline: string;
  isLight: boolean;
  swatches: [string, string, string];
  titleGradients: string[];
}

export const THEME_STORAGE_KEY = 'hai_radioshow_theme_v1';

export const STUDIO_THEMES: StudioTheme[] = [
  {
    id: 'aurora',
    name: 'Aurora Prism',
    tagline: 'Obsidian studio with luminous spectrum glow',
    isLight: false,
    swatches: ['#06070a', '#4285f4', '#34a853'],
    titleGradients: [
      'text-[var(--text-primary)]',
      'bg-gradient-to-r from-blue-400 to-cyan-400 bg-clip-text text-transparent',
      'bg-gradient-to-r from-cyan-400 to-teal-400 bg-clip-text text-transparent',
      'bg-gradient-to-r from-teal-400 to-emerald-400 bg-clip-text text-transparent',
      'bg-gradient-to-r from-emerald-400 to-lime-400 bg-clip-text text-transparent',
      'bg-gradient-to-r from-amber-400 to-orange-400 bg-clip-text text-transparent',
    ],
  },
  {
    id: 'analog',
    name: 'Analog Tape',
    tagline: 'Warm tungsten console & amber VU meters',
    isLight: false,
    swatches: ['#14100c', '#e89a3c', '#d9534f'],
    titleGradients: [
      'text-[var(--text-primary)]',
      'bg-gradient-to-r from-amber-300 to-orange-400 bg-clip-text text-transparent',
      'bg-gradient-to-r from-orange-400 to-amber-500 bg-clip-text text-transparent',
      'bg-gradient-to-r from-yellow-300 to-amber-400 bg-clip-text text-transparent',
      'bg-gradient-to-r from-orange-300 to-rose-400 bg-clip-text text-transparent',
    ],
  },
  {
    id: 'midnight',
    name: 'Midnight FM',
    tagline: 'Deep ocean slate & cyan broadcast wave',
    isLight: false,
    swatches: ['#07111a', '#22d3ee', '#3b82f6'],
    titleGradients: [
      'text-[var(--text-primary)]',
      'bg-gradient-to-r from-cyan-300 to-sky-400 bg-clip-text text-transparent',
      'bg-gradient-to-r from-sky-400 to-blue-400 bg-clip-text text-transparent',
      'bg-gradient-to-r from-teal-300 to-cyan-400 bg-clip-text text-transparent',
      'bg-gradient-to-r from-indigo-300 to-sky-400 bg-clip-text text-transparent',
    ],
  },
  {
    id: 'vinyl',
    name: 'Velvet Lounge',
    tagline: 'Late-night rosewood, plum & warm gold',
    isLight: false,
    swatches: ['#120b15', '#f472b6', '#fbbf24'],
    titleGradients: [
      'text-[var(--text-primary)]',
      'bg-gradient-to-r from-pink-300 to-rose-400 bg-clip-text text-transparent',
      'bg-gradient-to-r from-rose-300 to-amber-300 bg-clip-text text-transparent',
      'bg-gradient-to-r from-fuchsia-300 to-pink-400 bg-clip-text text-transparent',
      'bg-gradient-to-r from-amber-300 to-orange-300 bg-clip-text text-transparent',
    ],
  },
  {
    id: 'terminal',
    name: 'Signal Rack',
    tagline: 'Carbon engineering rack & oscilloscope green',
    isLight: false,
    swatches: ['#070d0a', '#10b981', '#84cc16'],
    titleGradients: [
      'text-[var(--text-primary)]',
      'bg-gradient-to-r from-emerald-300 to-green-400 bg-clip-text text-transparent',
      'bg-gradient-to-r from-green-300 to-lime-400 bg-clip-text text-transparent',
      'bg-gradient-to-r from-teal-300 to-emerald-400 bg-clip-text text-transparent',
      'bg-gradient-to-r from-lime-300 to-emerald-400 bg-clip-text text-transparent',
    ],
  },
  {
    id: 'daylight',
    name: 'Studio Paper',
    tagline: 'Crisp sunlit editorial light mode',
    isLight: true,
    swatches: ['#f6f5f1', '#2563eb', '#0f766e'],
    titleGradients: [
      'text-[var(--text-primary)]',
      'bg-gradient-to-r from-blue-700 to-indigo-600 bg-clip-text text-transparent',
      'bg-gradient-to-r from-teal-700 to-emerald-600 bg-clip-text text-transparent',
      'bg-gradient-to-r from-sky-700 to-blue-600 bg-clip-text text-transparent',
      'bg-gradient-to-r from-amber-700 to-orange-600 bg-clip-text text-transparent',
    ],
  },
];

export function isValidThemeId(val: unknown): val is ThemeId {
  return typeof val === 'string' && STUDIO_THEMES.some((t) => t.id === val);
}

export function getInitialThemeId(): ThemeId {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (isValidThemeId(saved)) return saved;
    }
  } catch {
    // Ignore storage access errors in sandboxed iframes
  }
  return 'aurora';
}

export function persistThemeId(themeId: ThemeId): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(THEME_STORAGE_KEY, themeId);
    }
  } catch {
    // Ignore storage access errors
  }
}

export function getThemeById(themeId: ThemeId): StudioTheme {
  return STUDIO_THEMES.find((t) => t.id === themeId) || STUDIO_THEMES[0];
}
