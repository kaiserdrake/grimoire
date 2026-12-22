'use client';

import { Flex, Spinner, Text } from '@chakra-ui/react';

/**
 * Shared loading indicator for pages, panels, modals, and drawers.
 *
 * Props:
 *   label      - Optional visible label alongside/below spinner
 *   compact    - Inline/tight padding for drawers, lists, and cards
 *   fullHeight - Full-page centered layout (minH="60vh")
 *   size       - Chakra Spinner size ('xs' | 'sm' | 'md' | 'lg')
 */
export default function Loading({
  label,
  compact = false,
  fullHeight = false,
  size,
  ...rest
}) {
  const spinnerSize = size || (fullHeight ? 'lg' : compact ? 'sm' : 'md');
  return (
    <Flex
      role="status"
      aria-live="polite"
      direction={compact ? 'row' : 'column'}
      align="center"
      justify="center"
      gap={compact ? 2 : 3}
      minH={fullHeight ? '60vh' : undefined}
      py={fullHeight ? 0 : compact ? 3 : 12}
      px={compact ? 2 : 4}
      {...rest}
    >
      <Spinner
        size={spinnerSize}
        color="var(--color-accent)"
        thickness={spinnerSize === 'xs' || spinnerSize === 'sm' ? '2px' : '3px'}
      />
      {label && (
        <Text fontSize={compact ? 'xs' : 'sm'} color="var(--color-text-muted)" m={0}>
          {label}
        </Text>
      )}
    </Flex>
  );
}
