import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COLOR_TOKENS,
  RADIUS_TOKENS,
  Z_INDEX_TOKENS,
  FONT_TOKENS,
  contrastRatio,
  buildTokensCss,
  buildChakraTokens,
} from '../src/theme/tokens.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const tokensCssPath = path.resolve(__dirname, '../src/theme/tokens.css');

test('light and dark palettes define the exact same token keys', () => {
  const lightKeys = Object.keys(COLOR_TOKENS.light).sort();
  const darkKeys = Object.keys(COLOR_TOKENS.dark).sort();
  assert.deepEqual(lightKeys, darkKeys);
});

test('tokens.css matches buildTokensCss() verbatim (single source of truth)', () => {
  const actual = fs.readFileSync(tokensCssPath, 'utf8');
  assert.equal(actual, buildTokensCss());
});

test('radius and z-index ladders are strictly ordered', () => {
  const zOrder = [
    '--z-base', '--z-sticky', '--z-overlay', '--z-drawer',
    '--z-navbar', '--z-popover', '--z-modal', '--z-lightbox', '--z-toast',
  ];
  for (let i = 1; i < zOrder.length; i++) {
    assert.ok(
      Z_INDEX_TOKENS[zOrder[i]] > Z_INDEX_TOKENS[zOrder[i - 1]],
      `${zOrder[i]} must be greater than ${zOrder[i - 1]}`,
    );
  }
  assert.equal(RADIUS_TOKENS['--radius-xs'], '4px');
  assert.equal(RADIUS_TOKENS['--radius-sm'], '6px');
  assert.equal(RADIUS_TOKENS['--radius-md'], '10px');
  assert.equal(RADIUS_TOKENS['--radius-lg'], '14px');
  assert.equal(RADIUS_TOKENS['--radius-pill'], '9999px');
  assert.ok(FONT_TOKENS['--font-display'].includes('--font-fraunces'));
  assert.ok(FONT_TOKENS['--font-sans'].includes('--font-jakarta'));
  assert.ok(FONT_TOKENS['--font-mono'].includes('--font-jetbrains-mono'));
});

test('WCAG AA contrast (>= 4.5:1) for all text and badge pairs in light and dark themes', () => {
  const MIN_AA = 4.5;
  const pairs = [
    // Primary, secondary, muted text on all canvas/surface/subtle layers
    ['--color-text-primary', '--color-bg-page'],
    ['--color-text-primary', '--color-bg-surface'],
    ['--color-text-primary', '--color-bg-subtle'],
    ['--color-text-secondary', '--color-bg-page'],
    ['--color-text-secondary', '--color-bg-surface'],
    ['--color-text-secondary', '--color-bg-subtle'],
    ['--color-text-muted', '--color-bg-page'],
    ['--color-text-muted', '--color-bg-surface'],
    ['--color-text-muted', '--color-bg-subtle'],

    // Accent & CTA text
    ['--color-accent', '--color-bg-page'],
    ['--color-accent', '--color-bg-surface'],
    ['--color-accent', '--color-accent-subtle'],
    ['--color-accent-text', '--color-accent'],
    ['--color-accent-text', '--color-accent-hover'],

    // Gold (Favorites, Top 20, Focus)
    ['--color-gold', '--color-bg-page'],
    ['--color-gold', '--color-bg-surface'],
    ['--color-gold', '--color-gold-subtle'],

    // Semantic statuses
    ['--color-success', '--color-bg-page'],
    ['--color-success', '--color-bg-surface'],
    ['--color-success', '--color-success-subtle'],
    ['--color-warning', '--color-bg-page'],
    ['--color-warning', '--color-bg-surface'],
    ['--color-warning', '--color-warning-subtle'],
    ['--color-danger', '--color-bg-page'],
    ['--color-danger', '--color-bg-surface'],
    ['--color-danger', '--color-danger-subtle'],

    // Unified status & tag pills
    ['--color-status-backlog', '--color-bg-page'],
    ['--color-status-backlog', '--color-bg-surface'],
    ['--color-status-backlog', '--color-status-bg-backlog'],
    ['--color-status-playing', '--color-status-bg-playing'],
    ['--color-status-completed', '--color-status-bg-completed'],
    ['--color-status-pend', '--color-status-bg-pend'],
    ['--color-status-dropped', '--color-status-bg-dropped'],
    ['--color-tag-wishlist', '--color-bg-page'],
    ['--color-tag-wishlist', '--color-bg-surface'],
    ['--color-tag-wishlist', '--color-tag-bg-wishlist'],
    ['--color-tag-favorite', '--color-tag-bg-favorite'],
    ['--color-tag-other', '--color-tag-bg-other'],

    // Calendar Gantt bars
    ['--color-gantt-playing-text', '--color-gantt-playing-bg'],
    ['--color-gantt-completed-text', '--color-gantt-completed-bg'],
    ['--color-gantt-pend-text', '--color-gantt-pend-bg'],
    ['--color-gantt-dropped-text', '--color-gantt-dropped-bg'],

    // Note priority badges
    ['--color-prio-critical', '--color-prio-bg-critical'],
    ['--color-prio-high', '--color-prio-bg-high'],
    ['--color-prio-medium', '--color-prio-bg-medium'],
    ['--color-prio-low', '--color-prio-bg-low'],
  ];

  for (const mode of ['light', 'dark']) {
    const palette = COLOR_TOKENS[mode];
    for (const [fg, bg] of pairs) {
      const ratio = contrastRatio(palette[fg], palette[bg]);
      assert.ok(
        ratio >= MIN_AA,
        `[${mode}] ${fg} (${palette[fg]}) on ${bg} (${palette[bg]}) has contrast ${ratio.toFixed(2)} < ${MIN_AA}`,
      );
    }
  }
});

test('buildChakraTokens exposes semantic colors, radii, zIndices, and fonts', () => {
  const chakra = buildChakraTokens();
  assert.equal(chakra.semanticTokens.colors['color-accent'].default, COLOR_TOKENS.light['--color-accent']);
  assert.equal(chakra.semanticTokens.colors['color-accent']._dark, COLOR_TOKENS.dark['--color-accent']);
  assert.equal(chakra.radii.md, '10px');
  assert.equal(chakra.zIndices.navbar, 100);
  assert.equal(chakra.fonts.heading, FONT_TOKENS['--font-display']);
  assert.equal(chakra.fonts.body, FONT_TOKENS['--font-sans']);
  assert.equal(chakra.fonts.mono, FONT_TOKENS['--font-mono']);
});
