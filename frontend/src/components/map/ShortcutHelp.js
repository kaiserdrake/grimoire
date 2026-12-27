'use client';

// ── Map keyboard shortcut help (opened with `?`) ──────────────────────────────
// <ShortcutHelp> props:
//   isOpen    bool.
//   onClose   () => void.
//
// `MAP_SHORTCUTS` is exported so the README / other views can list the same set.
// Keep it in sync with the key handler in app/game/[id]/[ptId]/map/page.js.

import { useRef } from 'react';
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalCloseButton, ModalBody,
  Box, Flex, Text, Kbd,
} from '@chakra-ui/react';

export const MAP_SHORTCUTS = [
  {
    group: 'Move around',
    items: [
      { keys: [['W', 'A', 'S', 'D'], ['←', '↑', '→', '↓']], desc: 'Pan the map (hold Shift for bigger steps)' },
      { keys: [['+'], ['-']], desc: 'Zoom in / out (= and _ also work)' },
      { keys: [['1']], desc: 'Zoom to 100% (outside pin mode)' },
      { keys: [['F']], desc: 'Fit the map to the view' },
      { keys: [['C']], desc: 'Frame all visible pins' },
      { keys: [['['], [']']], desc: 'Previous / next floor (PageUp / PageDown also work)' },
    ],
  },
  {
    group: 'Pins',
    items: [
      { keys: [['N'], ['P']], desc: 'Next / previous pin' },
      { keys: [['U']], desc: 'Jump to the next unfound pin' },
      { keys: [['H']], desc: 'Hide / show found pins' },
      { keys: [['/'], ['Ctrl', 'K'], ['Cmd', 'K']], desc: 'Search pins' },
    ],
  },
  {
    group: 'Adding pins',
    items: [
      { keys: [['Q']], desc: 'Pin mode with the last quick-add category' },
      { keys: [['1', '–', '9']], desc: 'Pick a quick-add category (in pin mode)' },
      { keys: [['0']], desc: 'Quick-add None: ask for details (in pin mode)' },
      { keys: [['Shift', 'click']], desc: 'Add a pin and ask for its details (in pin mode)' },
      { keys: [['Right-click'], ['Long-press']], desc: 'Add a pin here' },
    ],
  },
  {
    group: 'General',
    items: [
      { keys: [['L']], desc: 'Show / hide the sidebar' },
      { keys: [['Esc']], desc: 'Leave the current tool, else close the popup' },
      { keys: [['?']], desc: 'Show this help' },
    ],
  },
];

const MODIFIERS = new Set(['Ctrl', 'Cmd', 'Shift']);

// A combo is a list of keys shown side by side; a modifier gets a "+" after it,
// and '–' is a range separator.
function Combo({ combo }) {
  return (
    <Box as="span" display="inline-flex" alignItems="center" gap="3px">
      {combo.map((k, i) => (k === '–'
        ? <Text as="span" key={i} fontSize="0.75rem" color="var(--color-text-muted)">–</Text>
        : (
          <Box as="span" key={i} display="inline-flex" alignItems="center" gap="3px">
            {i > 0 && MODIFIERS.has(combo[i - 1]) && (
              <Text as="span" fontSize="0.7rem" color="var(--color-text-muted)">+</Text>
            )}
            <Kbd fontSize="0.7rem" bg="var(--color-bg-subtle)" color="var(--color-text-primary)"
              borderColor="var(--color-border)">
              {k}
            </Kbd>
          </Box>
        )))}
    </Box>
  );
}

export default function ShortcutHelp({ isOpen, onClose }) {
  const contentRef = useRef(null);
  return (
    <Modal isOpen={isOpen} onClose={onClose} size="md" scrollBehavior="inside" isCentered
      initialFocusRef={contentRef} returnFocusOnClose={false}>
      <ModalOverlay />
      <ModalContent ref={contentRef} tabIndex={-1} _focus={{ outline: 'none' }} mx={3}>
        <ModalHeader fontSize="md">Map shortcuts</ModalHeader>
        <ModalCloseButton />
        <ModalBody pb={5}>
          {MAP_SHORTCUTS.map((section) => (
            <Box key={section.group} mb={4} _last={{ mb: 0 }}>
              <Text fontSize="0.7rem" fontWeight={600} textTransform="uppercase" letterSpacing="0.05em"
                color="var(--color-text-muted)" mb={1.5}>
                {section.group}
              </Text>
              {section.items.map((item) => (
                <Flex key={item.desc} align="center" justify="space-between" gap={3} py={1}
                  borderBottom="1px solid var(--color-border-subtle)" _last={{ borderBottom: 'none' }}>
                  <Text fontSize="0.8rem" color="var(--color-text-secondary)">{item.desc}</Text>
                  <Flex align="center" gap={1.5} flexShrink={0} wrap="wrap" justify="flex-end">
                    {item.keys.map((combo, i) => (
                      <Box as="span" key={i} display="inline-flex" alignItems="center" gap={1.5}>
                        {i > 0 && <Text as="span" fontSize="0.7rem" color="var(--color-text-muted)">or</Text>}
                        <Combo combo={combo} />
                      </Box>
                    ))}
                  </Flex>
                </Flex>
              ))}
            </Box>
          ))}
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
