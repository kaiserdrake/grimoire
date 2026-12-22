'use client';

import { Box, Flex, Text } from '@chakra-ui/react';

/**
 * Shared empty state for pages, panels, modals, and drawers.
 *
 * Props:
 *   icon        - React element (e.g. <FiBookOpen size={22} />)
 *   title       - Primary message (string or node)
 *   description - Optional secondary hint (string or node)
 *   action      - Optional CTA element (e.g. <Button variant="primary">...)
 *   compact     - Tighter spacing for drawers and sidebars
 */
export default function EmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
  ...rest
}) {
  return (
    <Flex
      direction="column"
      align="center"
      justify="center"
      textAlign="center"
      py={compact ? 5 : 12}
      px={compact ? 3 : 6}
      gap={compact ? 1.5 : 2.5}
      {...rest}
    >
      {icon && (
        <Flex
          align="center"
          justify="center"
          w={compact ? '32px' : '44px'}
          h={compact ? '32px' : '44px'}
          borderRadius="var(--radius-md)"
          bg="var(--color-bg-subtle)"
          color="var(--color-text-muted)"
          border="1px solid var(--color-border-subtle)"
          aria-hidden="true"
        >
          {icon}
        </Flex>
      )}
      {title && (
        <Text
          fontSize={compact ? 'xs' : 'md'}
          fontWeight={compact ? 500 : 600}
          color={compact ? 'var(--color-text-muted)' : 'var(--color-text-secondary)'}
          m={0}
        >
          {title}
        </Text>
      )}
      {description && (
        <Text
          fontSize={compact ? 'xs' : 'sm'}
          color="var(--color-text-muted)"
          maxW="360px"
          m={0}
        >
          {description}
        </Text>
      )}
      {action && <Box mt={compact ? 1 : 2}>{action}</Box>}
    </Flex>
  );
}
