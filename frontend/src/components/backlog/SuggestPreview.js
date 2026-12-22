'use client';

import { useState } from 'react';
import { Box, Flex, HStack, Text, SimpleGrid, Tooltip, useBreakpointValue } from '@chakra-ui/react';
import { coverSrc, fallbackToGenericCover } from '@/utils/cover';

const badgeFor = (delta) => {
  if (delta === null) return { text: 'new', color: 'var(--color-accent)' };
  if (delta > 0) return { text: `▲${delta}`, color: 'var(--color-success)' };
  if (delta < 0) return { text: `▼${-delta}`, color: 'var(--color-danger)' };
  return { text: '=', color: 'var(--color-text-muted)' };
};

const Row = ({ game, rank, badge, was, reasons, hover, onHover }) => {
  const highlighted = hover === game.id;
  const row = (
    <Flex
      align="center" h="40px" px={2} gap={2}
      border={`1px solid ${highlighted ? 'var(--color-accent)' : 'var(--color-border)'}`}
      bg={highlighted ? 'var(--color-accent-subtle)' : 'var(--color-bg-surface)'}
      borderRadius="6px"
      tabIndex={0}
      onMouseEnter={() => onHover(game.id)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(game.id)}
      onBlur={() => onHover(null)}
    >
      <Text fontSize="11px" fontWeight="700" color="var(--color-text-muted)" w="22px" textAlign="right" flexShrink={0}>{rank}</Text>
      <Box
        as="img" loading="lazy" decoding="async" src={coverSrc(game.cover_url)} alt="" onError={fallbackToGenericCover}
        w="22px" h="30px" borderRadius="3px" flexShrink={0} objectFit="cover"
      />
      <Text fontSize="12px" fontWeight="600" color="var(--color-text-primary)" noOfLines={1} flex={1} minW={0}>
        {game.title}
      </Text>
      {was && <Text fontSize="10px" color="var(--color-text-muted)" flexShrink={0}>{was}</Text>}
      {badge && (
        <Text fontSize="11px" fontWeight="700" flexShrink={0} style={{ color: badge.color }}>{badge.text}</Text>
      )}
    </Flex>
  );
  return reasons?.length ? <Tooltip label={reasons.join(' · ')} openDelay={300} placement="top-start">{row}</Tooltip> : row;
};

const ColHead = ({ children }) => (
  <Text fontSize="10px" color="var(--color-text-muted)" fontWeight="600" textTransform="uppercase" letterSpacing="0.08em" mb={1.5}>
    {children}
  </Text>
);

// Pure display. `current` and `suggested` are game objects in order, `diff` is diffOrders(...),
// `reasons` is the map from suggestOrder.
export default function SuggestPreview({ current, suggested, diff, reasons }) {
  const [hover, setHover] = useState(null);
  const wide = useBreakpointValue({ base: false, md: true }, { ssr: false });
  const deltaById = Object.fromEntries(diff.rows.map((r) => [r.id, r]));
  const curTop = current[0]?.title;
  const sugTop = suggested[0]?.title;

  return (
    <Box>
      <Box mb={3}>
        <Text fontSize="13px" color="var(--color-text-primary)">
          Play next: <b>{curTop || '—'}</b> → <b>{sugTop || '—'}</b>
        </Text>
        <Text fontSize="11px" color="var(--color-text-muted)">
          {diff.moved} moved · {diff.unchanged} unchanged · {diff.added} new
        </Text>
      </Box>
      <SimpleGrid columns={{ base: 1, md: 2 }} spacing={3}>
        {wide && (
          <Box>
            <ColHead>Current</ColHead>
            <Flex direction="column" gap={1}>
              {current.map((g, i) => (
                <Row key={g.id} game={g} rank={i + 1} hover={hover} onHover={setHover} />
              ))}
            </Flex>
          </Box>
        )}
        <Box>
          <ColHead>Suggested</ColHead>
          <Flex direction="column" gap={1}>
            {suggested.map((g, i) => {
              const r = deltaById[g.id];
              return (
                <Row
                  key={g.id} game={g} rank={i + 1}
                  badge={badgeFor(r ? r.delta : null)}
                  was={!wide && r && r.from !== null ? `was #${r.from}` : null}
                  reasons={reasons?.[g.id]}
                  hover={hover} onHover={setHover}
                />
              );
            })}
          </Flex>
        </Box>
      </SimpleGrid>
    </Box>
  );
}
