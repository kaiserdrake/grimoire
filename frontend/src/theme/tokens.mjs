// Single source of truth for Grimoire "Arcane Codex" design tokens.
// Consumed by:
//   - frontend/src/theme/tokens.css (generated/verified by test/tokens.test.mjs)
//   - frontend/src/app/providers.js (Chakra UI semanticTokens, radii, zIndices, fonts)

export const COLOR_TOKENS = {
  light: {
    // Surfaces — Illuminated Parchment
    '--color-bg-page': '#F6F4EF',
    '--color-bg-surface': '#FFFFFF',
    '--color-bg-subtle': '#ECE8DF',
    '--color-bg-hover': '#E2DDD1',

    // Borders
    '--color-border': '#CFC8BA',
    '--color-border-subtle': '#E3DDD2',

    // Typography (all verified >= 4.5:1 on page, surface, and subtle)
    '--color-text-primary': '#1B1E24',
    '--color-text-secondary': '#4A5160',
    '--color-text-muted': '#5B6270',
    '--color-text-inverse': '#FFFFFF',

    // Primary Accent — Cobalt Arcane Blue (matches the app logo)
    '--color-accent': '#0C62C4',
    '--color-accent-hover': '#094FA0',
    '--color-accent-subtle': '#E5F1FD',
    '--color-accent-text': '#FFFFFF',

    // Secondary Accent — Gilded Brass / Gold (ONLY for Favorites, Top 20, Focus)
    '--color-gold': '#875B00',
    '--color-gold-subtle': '#FBF3DC',
    '--color-gold-solid-bg': 'rgba(135, 91, 0, 0.9)',
    '--color-gold-solid-text': '#FFFFFF',

    // Semantic
    '--color-success': '#1F7A4C',
    '--color-success-subtle': '#E6F6EE',
    '--color-warning': '#965C00',
    '--color-warning-subtle': '#FDF2DF',
    '--color-danger': '#C53030',
    '--color-danger-subtle': '#FCEAEA',
    '--color-info': '#0C62C4',

    // Unified status & tag colors
    '--color-status-backlog': '#5B52B8',
    '--color-status-bg-backlog': '#EFEDFC',
    '--color-status-playing': '#0C62C4',
    '--color-status-bg-playing': '#E5F1FD',
    '--color-status-completed': '#1F7A4C',
    '--color-status-bg-completed': '#E6F6EE',
    '--color-status-pend': '#965C00',
    '--color-status-bg-pend': '#FDF2DF',
    '--color-status-dropped': '#C53030',
    '--color-status-bg-dropped': '#FCEAEA',

    '--color-tag-wishlist': '#0E7478',
    '--color-tag-bg-wishlist': '#E3F5F5',
    '--color-tag-favorite': '#875B00',
    '--color-tag-bg-favorite': '#FBF3DC',
    '--color-tag-other': '#4A5160',
    '--color-tag-bg-other': '#ECE8DF',

    // Calendar Gantt bars
    '--color-gantt-playing-bg': '#D6E9FC',
    '--color-gantt-playing-text': '#0A427E',
    '--color-gantt-playing-border': '#6AAAE8',
    '--color-gantt-completed-bg': '#D2F0E2',
    '--color-gantt-completed-text': '#135232',
    '--color-gantt-completed-border': '#4BA87A',
    '--color-gantt-pend-bg': '#FAE5BF',
    '--color-gantt-pend-text': '#663D00',
    '--color-gantt-pend-border': '#D69E2E',
    '--color-gantt-dropped-bg': '#F7D6D6',
    '--color-gantt-dropped-text': '#8C1D1D',
    '--color-gantt-dropped-border': '#D96B6B',

    // Note priority badges
    '--color-prio-critical': '#C53030',
    '--color-prio-bg-critical': '#FCEAEA',
    '--color-prio-high': '#B84A0C',
    '--color-prio-bg-high': '#FCEEE5',
    '--color-prio-medium': '#965C00',
    '--color-prio-bg-medium': '#FDF2DF',
    '--color-prio-low': '#0C62C4',
    '--color-prio-bg-low': '#E5F1FD',

    // Map pin presets
    '--color-pin-blue': '#0C62C4',
    '--color-pin-red': '#C53030',
    '--color-pin-green': '#1F7A4C',
    '--color-pin-yellow': '#B7791F',
    '--color-pin-purple': '#5B52B8',
    '--color-pin-orange': '#C05621',

    // Glass, navbar & scrollbars
    '--color-glass-bg': 'rgba(255, 255, 255, 0.88)',
    '--color-glass-border': 'rgba(207, 200, 186, 0.85)',
    '--color-glass-text': '#1B1E24',
    '--navbar-bg': 'rgba(246, 244, 239, 0.88)',
    '--navbar-border': 'rgba(207, 200, 186, 0.85)',
    '--scrollbar-thumb': '#CFC8BA',
    '--scrollbar-track': '#F6F4EF',
  },

  dark: {
    // Surfaces — Obsidian Codex
    '--color-bg-page': '#0E1117',
    '--color-bg-surface': '#161B24',
    '--color-bg-subtle': '#1E2532',
    '--color-bg-hover': '#273042',

    // Borders
    '--color-border': '#2E394D',
    '--color-border-subtle': '#222B3B',

    // Typography (all verified >= 4.5:1 on page, surface, and subtle)
    '--color-text-primary': '#EDF0F5',
    '--color-text-secondary': '#A3AEBF',
    '--color-text-muted': '#8895AA',
    '--color-text-inverse': '#0B1220',

    // Primary Accent — Cobalt Arcane Blue
    '--color-accent': '#3B9EFF',
    '--color-accent-hover': '#5EB0FF',
    '--color-accent-subtle': '#142942',
    '--color-accent-text': '#0B1220',

    // Secondary Accent — Gilded Brass / Gold (ONLY for Favorites, Top 20, Focus)
    '--color-gold': '#E5B84B',
    '--color-gold-subtle': '#2E2514',
    '--color-gold-solid-bg': 'rgba(229, 184, 75, 0.9)',
    '--color-gold-solid-text': '#0B1220',

    // Semantic
    '--color-success': '#4CC38A',
    '--color-success-subtle': '#132B21',
    '--color-warning': '#E8A838',
    '--color-warning-subtle': '#2D2212',
    '--color-danger': '#F56E6E',
    '--color-danger-subtle': '#31191D',
    '--color-info': '#3B9EFF',

    // Unified status & tag colors
    '--color-status-backlog': '#9E96F5',
    '--color-status-bg-backlog': '#211E3A',
    '--color-status-playing': '#3B9EFF',
    '--color-status-bg-playing': '#142942',
    '--color-status-completed': '#4CC38A',
    '--color-status-bg-completed': '#132B21',
    '--color-status-pend': '#E8A838',
    '--color-status-bg-pend': '#2D2212',
    '--color-status-dropped': '#F56E6E',
    '--color-status-bg-dropped': '#31191D',

    '--color-tag-wishlist': '#4FD1C5',
    '--color-tag-bg-wishlist': '#132D2E',
    '--color-tag-favorite': '#E5B84B',
    '--color-tag-bg-favorite': '#2E2514',
    '--color-tag-other': '#A3AEBF',
    '--color-tag-bg-other': '#1E2532',

    // Calendar Gantt bars
    '--color-gantt-playing-bg': '#173354',
    '--color-gantt-playing-text': '#9ED0FF',
    '--color-gantt-playing-border': '#3B9EFF',
    '--color-gantt-completed-bg': '#14382A',
    '--color-gantt-completed-text': '#7CE0B0',
    '--color-gantt-completed-border': '#4CC38A',
    '--color-gantt-pend-bg': '#3D2D12',
    '--color-gantt-pend-text': '#F5C469',
    '--color-gantt-pend-border': '#E8A838',
    '--color-gantt-dropped-bg': '#421D22',
    '--color-gantt-dropped-text': '#FCA5A5',
    '--color-gantt-dropped-border': '#F56E6E',

    // Note priority badges
    '--color-prio-critical': '#F56E6E',
    '--color-prio-bg-critical': '#31191D',
    '--color-prio-high': '#F59556',
    '--color-prio-bg-high': '#362115',
    '--color-prio-medium': '#E8A838',
    '--color-prio-bg-medium': '#2D2212',
    '--color-prio-low': '#3B9EFF',
    '--color-prio-bg-low': '#142942',

    // Map pin presets
    '--color-pin-blue': '#3B9EFF',
    '--color-pin-red': '#F56E6E',
    '--color-pin-green': '#4CC38A',
    '--color-pin-yellow': '#E5B84B',
    '--color-pin-purple': '#9E96F5',
    '--color-pin-orange': '#F59556',

    // Glass, navbar & scrollbars
    '--color-glass-bg': 'rgba(18, 23, 33, 0.86)',
    '--color-glass-border': 'rgba(58, 72, 96, 0.72)',
    '--color-glass-text': '#EDF0F5',
    '--navbar-bg': 'rgba(14, 17, 23, 0.86)',
    '--navbar-border': 'rgba(46, 57, 77, 0.85)',
    '--scrollbar-thumb': '#2E394D',
    '--scrollbar-track': '#0E1117',
  },
};

export const SHADOW_TOKENS = {
  light: {
    '--shadow-sm': '0 1px 3px rgba(27, 30, 36, 0.07), 0 1px 2px rgba(27, 30, 36, 0.05)',
    '--shadow-md': '0 4px 12px rgba(27, 30, 36, 0.10), 0 2px 4px rgba(27, 30, 36, 0.05)',
    '--shadow-lg': '0 10px 30px rgba(27, 30, 36, 0.13), 0 4px 8px rgba(27, 30, 36, 0.06)',
  },
  dark: {
    '--shadow-sm': '0 1px 3px rgba(0, 0, 0, 0.35), 0 1px 2px rgba(0, 0, 0, 0.25)',
    '--shadow-md': '0 4px 14px rgba(0, 0, 0, 0.45), 0 2px 4px rgba(0, 0, 0, 0.25)',
    '--shadow-lg': '0 12px 32px rgba(0, 0, 0, 0.55), 0 4px 10px rgba(0, 0, 0, 0.30)',
  },
};

export const RADIUS_TOKENS = {
  '--radius-xs': '4px',
  '--radius-sm': '6px',
  '--radius-md': '10px',
  '--radius-lg': '14px',
  '--radius-pill': '9999px',
};

export const Z_INDEX_TOKENS = {
  '--z-base': 1,
  '--z-sticky': 20,
  '--z-overlay': 40,
  '--z-drawer': 60,
  '--z-navbar': 100,
  '--z-popover': 200,
  '--z-modal': 1400,
  '--z-lightbox': 1600,
  '--z-toast': 2000,
};

export const FONT_TOKENS = {
  '--font-display': "var(--font-oxanium), 'Noto Sans JP Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  '--font-sans': "var(--font-jakarta), 'Noto Sans JP Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  '--font-mono': "var(--font-jetbrains-mono), 'Noto Sans JP Variable', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
};

/**
 * Pure WCAG 2.1 contrast calculation helpers.
 */
export function parseHex(hex) {
  if (typeof hex !== 'string') throw new Error(`Expected hex string, got ${typeof hex}`);
  const clean = hex.trim().replace(/^#/, '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

export function relativeLuminance(hex) {
  const [r, g, b] = parseHex(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(hexA, hexB) {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Serialize all design tokens into CSS custom property declarations.
 */
function formatBlock(selector, maps) {
  const lines = [];
  for (const map of maps) {
    for (const [k, v] of Object.entries(map)) {
      lines.push(`  ${k}: ${v};`);
    }
  }
  return `${selector} {\n${lines.join('\n')}\n}`;
}

export function buildTokensCss() {
  const header = '/* Generated from src/theme/tokens.mjs — do not edit by hand. */';
  const rootBlock = formatBlock(':root', [
    COLOR_TOKENS.light,
    SHADOW_TOKENS.light,
    RADIUS_TOKENS,
    Z_INDEX_TOKENS,
    FONT_TOKENS,
  ]);
  const darkBlock = formatBlock('[data-theme="dark"]', [
    COLOR_TOKENS.dark,
    SHADOW_TOKENS.dark,
  ]);
  return `${header}\n\n${rootBlock}\n\n${darkBlock}\n`;
}

/**
 * Build Chakra UI theme semanticTokens, radii, zIndices, and fonts from the single token source.
 */
export function buildChakraTokens() {
  const semanticColors = {};
  for (const cssVar of Object.keys(COLOR_TOKENS.light)) {
    const key = cssVar.replace(/^--/, '');
    semanticColors[key] = {
      default: COLOR_TOKENS.light[cssVar],
      _dark: COLOR_TOKENS.dark[cssVar],
    };
  }
  return {
    semanticTokens: {
      colors: semanticColors,
      shadows: {
        'shadow-sm': { default: SHADOW_TOKENS.light['--shadow-sm'], _dark: SHADOW_TOKENS.dark['--shadow-sm'] },
        'shadow-md': { default: SHADOW_TOKENS.light['--shadow-md'], _dark: SHADOW_TOKENS.dark['--shadow-md'] },
        'shadow-lg': { default: SHADOW_TOKENS.light['--shadow-lg'], _dark: SHADOW_TOKENS.dark['--shadow-lg'] },
      },
    },
    radii: {
      xs: RADIUS_TOKENS['--radius-xs'],
      sm: RADIUS_TOKENS['--radius-sm'],
      md: RADIUS_TOKENS['--radius-md'],
      lg: RADIUS_TOKENS['--radius-lg'],
      full: RADIUS_TOKENS['--radius-pill'],
    },
    zIndices: {
      base: Z_INDEX_TOKENS['--z-base'],
      sticky: Z_INDEX_TOKENS['--z-sticky'],
      overlay: Z_INDEX_TOKENS['--z-overlay'],
      drawer: Z_INDEX_TOKENS['--z-drawer'],
      navbar: Z_INDEX_TOKENS['--z-navbar'],
      popover: Z_INDEX_TOKENS['--z-popover'],
      modal: Z_INDEX_TOKENS['--z-modal'],
      lightbox: Z_INDEX_TOKENS['--z-lightbox'],
      toast: Z_INDEX_TOKENS['--z-toast'],
    },
    fonts: {
      heading: FONT_TOKENS['--font-display'],
      body: FONT_TOKENS['--font-sans'],
      mono: FONT_TOKENS['--font-mono'],
    },
  };
}
