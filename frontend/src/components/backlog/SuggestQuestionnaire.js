'use client';

import {
  Box, VStack, HStack, Text, Wrap, WrapItem, Radio, RadioGroup, Button, ButtonGroup,
} from '@chakra-ui/react';

const Q = ({ title, hint, children }) => (
  <Box bg="var(--color-bg-surface)" border="1px solid var(--color-border)" borderRadius="var(--radius-md)" p={3}>
    <Text fontSize="13px" fontWeight="700" color="var(--color-text-primary)">{title}</Text>
    {hint && <Text fontSize="10px" color="var(--color-text-muted)" mb={2}>{hint}</Text>}
    <Box mt={hint ? 0 : 2}>{children}</Box>
  </Box>
);

const Radios = ({ value, onChange, options }) => (
  <RadioGroup value={value} onChange={onChange}>
    <Wrap spacing={4}>
      {options.map(([v, label]) => (
        <WrapItem key={v}>
          <Radio value={v} size="sm"><Text fontSize="12px">{label}</Text></Radio>
        </WrapItem>
      ))}
    </Wrap>
  </RadioGroup>
);

const Importance = ({ value, onChange, isDisabled }) => (
  <HStack spacing={2} mt={2}>
    <Text fontSize="10px" color="var(--color-text-muted)" textTransform="uppercase" letterSpacing="0.08em">Importance</Text>
    <ButtonGroup size="xs" isAttached variant="outline" isDisabled={isDisabled}>
      {[[0, 'Off'], [1, 'Some'], [2, 'Strong']].map(([w, label]) => (
        <Button
          key={w}
          onClick={() => onChange(w)}
          aria-pressed={value === w}
          style={value === w ? { background: 'var(--color-accent)', color: 'var(--color-accent-text)' } : undefined}
        >
          {label}
        </Button>
      ))}
    </ButtonGroup>
  </HStack>
);

const Chips = ({ items, counts, selected, onToggle }) => (
  items.length === 0 ? (
    <Text fontSize="11px" color="var(--color-text-muted)">None available in this list.</Text>
  ) : (
    <Wrap spacing={1.5}>
      {items.map((item) => {
        const on = selected.includes(item);
        return (
          <WrapItem key={item}>
            <Button
              size="xs"
              variant="outline"
              aria-pressed={on}
              onClick={() => onToggle(item)}
              style={on ? { background: 'var(--color-accent)', color: 'var(--color-accent-text)', borderColor: 'var(--color-accent)' } : undefined}
            >
              {item} <Text as="span" ml={1} opacity={0.7}>×{counts[item]}</Text>
            </Button>
          </WrapItem>
        );
      })}
    </Wrap>
  )
);

const Coverage = ({ n, total, what }) => (
  <Text fontSize="10px" color="var(--color-text-muted)" mt={1}>{n} of {total} games have {what}</Text>
);

const toggle = (list, item) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

// Controlled form. `prefs` is a normalized prefs object, `options` is optionsFor(games).
export default function SuggestQuestionnaire({ prefs, options, onChange }) {
  const set = (patch) => onChange({ ...prefs, ...patch });
  const cov = options.coverage;
  const ratingCov = prefs.rating.source === 'critics' ? cov.critic
    : prefs.rating.source === 'players' ? cov.rating : Math.max(cov.critic, cov.rating);

  return (
    <VStack spacing={3} align="stretch">
      <Q title="How long should the next game be?">
        <Radios
          value={prefs.length.dir}
          onChange={(dir) => set({ length: { ...prefs.length, dir } })}
          options={[['shortest', 'Shortest first'], ['longest', 'Longest first'], ['none', "Doesn't matter"]]}
        />
        <Importance
          value={prefs.length.weight}
          isDisabled={prefs.length.dir === 'none'}
          onChange={(weight) => set({ length: { ...prefs.length, weight } })}
        />
        <Coverage n={cov.ttb} total={cov.total} what="a time to beat" />
      </Q>

      <Q title="Do ratings matter?" hint="Prefer highly rated games. Set importance to Off to ignore ratings.">
        <Radios
          value={prefs.rating.source}
          onChange={(source) => set({ rating: { ...prefs.rating, source } })}
          options={[['critics', 'Critics'], ['players', 'Players'], ['both', 'Both']]}
        />
        <Importance value={prefs.rating.weight} onChange={(weight) => set({ rating: { ...prefs.rating, weight } })} />
        <Coverage n={ratingCov} total={cov.total} what="a rating" />
      </Q>

      <Q title="Play a platform first?" hint="Pick none to ignore platform.">
        <Chips
          items={options.platforms}
          counts={options.platformCounts}
          selected={prefs.platforms}
          onToggle={(p) => set({ platforms: toggle(prefs.platforms, p) })}
        />
      </Q>

      <Q title="Backlog or wishlist first?">
        <Radios
          value={prefs.tagFirst}
          onChange={(tagFirst) => set({ tagFirst })}
          options={[['backlog', 'Backlog first'], ['wishlist', 'Wishlist first'], ['mixed', 'Mixed']]}
        />
      </Q>

      <Q title="Newer or older games?">
        <Radios
          value={prefs.release.dir}
          onChange={(dir) => set({ release: { ...prefs.release, dir } })}
          options={[['newer', 'Newer first'], ['older', 'Older first'], ['none', "Doesn't matter"]]}
        />
        <Importance
          value={prefs.release.weight}
          isDisabled={prefs.release.dir === 'none'}
          onChange={(weight) => set({ release: { ...prefs.release, weight } })}
        />
        <Coverage n={cov.release} total={cov.total} what="a release date" />
      </Q>

      <Q title="Favourite genres?" hint="Pick none to ignore genres.">
        <Chips
          items={options.genres}
          counts={options.genreCounts}
          selected={prefs.genres.selected}
          onToggle={(g) => set({ genres: { ...prefs.genres, selected: toggle(prefs.genres.selected, g) } })}
        />
        <Importance
          value={prefs.genres.weight}
          isDisabled={prefs.genres.selected.length === 0}
          onChange={(weight) => set({ genres: { ...prefs.genres, weight } })}
        />
      </Q>
    </VStack>
  );
}
