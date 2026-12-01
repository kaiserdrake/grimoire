'use client';

// ── Quick-add chip strip (pin mode) ───────────────────────────────────────────
// Presentational: the page owns the selection and what a map click does with it.
//
// <QuickAddBar> props:
//   defaults     array, the game's map defaults [{ icon, color, label, category, trackable }].
//                Duplicates of the same "color:icon" are collapsed (first wins).
//   selected     string | null. The selected chip's key ("color:icon"), or null for
//                "None (ask)" (a map click opens the pin dialog).
//   onSelect     (key: string | null) => void.
//   showHints    bool, default true. Shows the 1–9 keyboard hint on the first nine chips.
//
// Helpers for the page (same chip order as the bar):
//   quickAddChips(defaults)          -> [{ key, color, icon, label, category, trackable }]
//   quickAddKeyForDigit(defaults, d) -> chip key for digit '1'..'9', or undefined
//                                       (digits pick categories; "None" has no digit)
//   loadQuickAdd(gameId)             -> stored key | null (localStorage grimoire:mapQuickAdd:<gameId>)
//   saveQuickAdd(gameId, key)        -> persists key, or removes it for null

import { Box, Flex, Text, Kbd } from '@chakra-ui/react';
import { PinIcon, pinTypeLabel } from '@/constants/pins';

const storageKey = (gameId) => `grimoire:mapQuickAdd:${gameId}`;

export function quickAddChips(defaults = []) {
  const seen = new Set();
  const chips = [];
  (Array.isArray(defaults) ? defaults : []).forEach((d) => {
    if (!d || !d.color || !d.icon) return;
    const key = `${d.color}:${d.icon}`;
    if (seen.has(key)) return;
    seen.add(key);
    chips.push({
      key,
      color: d.color,
      icon: d.icon,
      label: d.label || pinTypeLabel(d.icon),
      category: d.category || '',
      trackable: !!d.trackable,
    });
  });
  return chips;
}

export function quickAddKeyForDigit(defaults, digit) {
  const n = Number(digit);
  if (!Number.isInteger(n) || n < 1 || n > 9) return undefined;
  return quickAddChips(defaults)[n - 1]?.key;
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
      color={active ? 'white' : 'var(--color-text-secondary)'}
      _hover={active ? undefined : { bg: 'var(--color-bg-hover)', color: 'var(--color-text-primary)' }}
      transition="background 0.15s, color 0.15s"
    >
      {children}
    </Box>
  );
}

export default function QuickAddBar({ defaults = [], selected = null, onSelect, showHints = true }) {
  const chips = quickAddChips(defaults);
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
          title={`${c.label}${c.category ? ` (${c.category})` : ''}${showHints && i < 9 ? `, key ${i + 1}` : ''}`}
        >
          <PinIcon color={c.color} icon={c.icon} size={16} />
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
          Add categories in Map Defaults to quick-add.
        </Text>
      )}
    </Flex>
  );
}
