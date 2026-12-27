'use client';

import { Button, Flex, Text } from '@chakra-ui/react';
import { FiX } from 'react-icons/fi';
import { filterChips, isDefaultFilters } from '@/utils/libraryView.mjs';

function Chip({ label, onRemove, removeLabel }) {
  return (
    <Button size="xs" variant="secondary" h={{ base: '32px', md: '24px' }} borderRadius="full" fontWeight={500}
      rightIcon={<FiX size={12} />} iconSpacing={1.5} aria-label={removeLabel} onClick={onRemove}>
      {label}
    </Button>
  );
}

// The strip under the dashboard toolbar: how many games are listed, and why.
export default function LibrarySummary({
  filters, games, shown, activeFilters, search, sortLabel,
  onFiltersChange, onClearSearch, onClearSort, onReset,
}) {
  const defaultFilters = isDefaultFilters(activeFilters);
  const changed = !defaultFilters || !!sortLabel || !!search;
  if (!changed && shown.length === games.length) return null;

  const { mode, chips } = filterChips({
    keys: filters.map((f) => f.key), active: activeFilters, games, shown,
  });
  const labelOf = (key) => filters.find((f) => f.key === key)?.label ?? key;

  return (
    <Flex align="center" wrap="wrap" gap={2} fontSize="xs" color="var(--color-text-muted)">
      <Text as="span" role="status" fontWeight={600} color="var(--color-text-secondary)"
        sx={{ fontVariantNumeric: 'tabular-nums' }}>
        {shown.length} of {games.length} games
      </Text>
      {chips.length > 0 && <Text as="span">{mode === 'hidden' ? 'Hidden:' : 'Only:'}</Text>}
      {mode === 'hidden'
        ? chips.map(({ key, count }) => (
          <Chip key={key} label={`${labelOf(key)} ${count}`} removeLabel={`Show ${labelOf(key)} games (${count} hidden)`}
            onRemove={() => onFiltersChange([...activeFilters, key])} />
        ))
        : chips.map((key) => (
          <Chip key={key} label={labelOf(key)} removeLabel={`Remove ${labelOf(key)} filter`}
            // Removing the last one would list nothing, so it restores the defaults.
            onRemove={() => onFiltersChange(chips.length > 1 ? activeFilters.filter((f) => f !== key) : null)} />
        ))}
      {sortLabel && <Chip label={`Sort: ${sortLabel}`} removeLabel="Reset sort order" onRemove={onClearSort} />}
      {search && <Chip label={`Search: “${search}”`} removeLabel="Clear search" onRemove={onClearSearch} />}
      {changed && (
        <Button size="xs" variant="ghost" h={{ base: '32px', md: '24px' }} onClick={onReset}>Reset</Button>
      )}
    </Flex>
  );
}
