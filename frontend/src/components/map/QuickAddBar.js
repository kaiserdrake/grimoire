'use client';

// ── Quick-add chip strip (pin mode) ───────────────────────────────────────────
// Presentational: the page owns the selection and what a map click does with it.
//
// <QuickAddBar> props:
//   categories   array, the game's map categories (API shape, with `icon_src`). Chips come from
//                categoryChips() in sort_order. (Replaces the old `defaults` prop.)
//   selected     string | null. The selected chip's key (`c:<id>`), or null for
//                "None (ask)" (a map click opens the pin dialog).
//   onSelect     (key: string | null) => void.
//   showHints    bool, default true. Shows the 1–9 keyboard hint on the first nine chips.
//
// Helpers for the page (same chip order as the bar):
//   quickAddChips(categories)          -> [{ key:'c:<id>', id, label, group, color, icon, iconSrc, trackable }]
//   quickAddKeyForDigit(categories, d) -> chip key for digit '1'..'9', or undefined
//                                       (digits pick categories; "None" has no digit)
//   loadQuickAdd(gameId)             -> stored key | null (localStorage grimoire:mapQuickAdd:<gameId>)
//   saveQuickAdd(gameId, key)        -> persists key, or removes it for null

import { Box, Flex, Text, Kbd } from '@chakra-ui/react';
import CategoryIcon from './CategoryIcon';
import { categoryChips } from '@/utils/mapCategories.mjs';

const storageKey = (gameId) => `grimoire:mapQuickAdd:${gameId}`;

export function quickAddChips(categories = []) {
  return categoryChips(categories);
}

export function quickAddKeyForDigit(categories, digit) {
  const n = Number(digit);
  if (!Number.isInteger(n) || n < 1 || n > 9) return undefined;
  return categoryChips(categories)[n - 1]?.key;
}

export function loadQuickAdd(gameId) {
  try { return localStorage.getItem(storageKey(gameId)) || null; } catch { return null; }
}

export function saveQuickAdd(gameId, key) {
  try {
    if (key) localStorage.setItem(storageKey(gameId), key);
    else localStorage.removeItem(storageKey(gameId));
  } catch {}
}

function Chip({ active, onClick, title, children }) {
  return (
    <Box
      as="button"
      type="button"
      title={title}
      aria-pressed={active}
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      display="inline-flex" alignItems="center" gap="5px" flexShrink={0}
      h="26px" px="8px" borderRadius="full"
      fontSize="0.75rem" fontWeight={active ? 600 : 500} whiteSpace="nowrap"
      border="1px solid"
      borderColor={active ? 'var(--color-accent)' : 'var(--color-border)'}
      bg={active ? 'var(--color-accent)' : 'var(--color-bg-surface)'}
      color={active ? 'var(--color-accent-text)' : 'var(--color-text-secondary)'}
      _hover={active ? undefined : { bg: 'var(--color-bg-hover)', color: 'var(--color-text-primary)' }}
      transition="background 0.15s, color 0.15s"
    >
      {children}
    </Box>
  );
}

export default function QuickAddBar({ categories = [], selected = null, onSelect, showHints = true }) {
  const chips = quickAddChips(categories);
  const select = (key) => onSelect?.(key);

  return (
    <Flex
      role="toolbar"
      aria-label="Quick-add category"
      align="center" gap="6px"
      overflowX="auto" maxW="100%" py="2px"
      sx={{ scrollbarWidth: 'thin' }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <Chip active={selected == null} onClick={() => select(null)}
        title="Ask for the pin details on every click">
        None (ask)
      </Chip>
      {chips.map((c, i) => (
        <Chip
          key={c.key}
          active={selected === c.key}
          onClick={() => select(c.key)}
          title={`${c.label}${c.group ? ` (${c.group})` : ''}${showHints && i < 9 ? `, key ${i + 1}` : ''}`}
        >
          <CategoryIcon color={c.color} icon={c.icon} iconSrc={c.iconSrc} size={16} />
          <Text as="span">{c.label}</Text>
          {showHints && i < 9 && (
            <Kbd fontSize="0.6rem" lineHeight="1.2" px="4px" py={0}
              bg={selected === c.key ? 'whiteAlpha.300' : 'var(--color-bg-subtle)'}
              color="inherit" borderColor="transparent">
              {i + 1}
            </Kbd>
          )}
        </Chip>
      ))}
      {chips.length === 0 && (
        <Text fontSize="0.7rem" color="var(--color-text-muted)" whiteSpace="nowrap">
          Add pin types in Settings to quick-add.
        </Text>
      )}
    </Flex>
  );
}
