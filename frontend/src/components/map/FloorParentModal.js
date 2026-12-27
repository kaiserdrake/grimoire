'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalCloseButton, ModalBody, ModalFooter,
  Button, Radio, RadioGroup, Stack, Text,
} from '@chakra-ui/react';

// "Make floor of…" / "Move to another base…": pick the base map a map joins.
// Chakra only; names are rendered as React text. The page builds `candidates`
// with floorCandidates(map, mapsInPlaythrough) from mapFloors.mjs.
//
// Props:
//   isOpen, onClose
//   map          the map being moved ({id, name}); null while closed
//   candidates   base maps it may join: [{id, name}] (may be empty: shows an empty state)
//   title        optional heading, default "Make floor of…"
//   onConfirm(baseId)  may return a promise; the modal closes when it resolves, and stays
//                open (Confirm re-enabled) when it rejects or returns false
export default function FloorParentModal({ isOpen, onClose, map, candidates, title = 'Make floor of…', onConfirm }) {
  const list = candidates || [];
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);

  // Reopening starts with nothing chosen.
  useEffect(() => { if (isOpen) { setValue(''); setBusy(false); } }, [isOpen, map?.id]);

  const confirm = async () => {
    if (!value || busy) return;
    setBusy(true);
    let ok = true;
    try { ok = (await onConfirm(Number(value))) !== false; } catch { ok = false; }
    setBusy(false);
    if (ok) onClose();
  };

  const contentRef = useRef(null);

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="sm" isCentered
      initialFocusRef={contentRef} returnFocusOnClose={false}>
      <ModalOverlay />
      <ModalContent ref={contentRef} tabIndex={-1} _focus={{ outline: 'none' }} mx={3}>
        <ModalHeader fontSize="md">{title}</ModalHeader>
        <ModalCloseButton />
        <ModalBody>
          {map && (
            <Text fontSize="xs" color="var(--color-text-muted)" mb={3}>
              Choose the base map that <strong>{map.name}</strong> becomes a floor of.
            </Text>
          )}
          {list.length === 0 ? (
            <Text fontSize="sm" fontStyle="italic" color="var(--color-text-muted)">
              No other base map in this playthrough.
            </Text>
          ) : (
            <RadioGroup value={value} onChange={setValue}>
              <Stack spacing={2} maxH="45vh" overflowY="auto">
                {list.map(b => (
                  <Radio key={b.id} value={String(b.id)} size="sm">{b.name}</Radio>
                ))}
              </Stack>
            </RadioGroup>
          )}
        </ModalBody>
        <ModalFooter gap={2}>
          <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button size="sm" variant="primary" onClick={confirm}
            isDisabled={!value || list.length === 0} isLoading={busy}>
            Confirm
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
