'use client';

// Full-screen editor, opened from a note so its scroll position and undo stay.

import { useRef } from 'react';
import NextLink from 'next/link';
import {
  HStack, IconButton, Modal, ModalOverlay, ModalContent, ModalHeader, ModalBody, ModalCloseButton, Tooltip,
} from '@chakra-ui/react';
import { FiExternalLink, FiSliders } from 'react-icons/fi';
import BuildEditor from '@/components/builds/BuildEditor';
import { buildStore } from '@/components/builds/useBuild';

export default function BuildEditorModal({ gameId, ptId, buildId, onClose, notesApi }) {
  const contentRef = useRef(null);
  const close = () => { buildStore.flush(gameId, buildId); onClose(); };
  return (
    <Modal isOpen onClose={close} size="full" scrollBehavior="inside"
      initialFocusRef={contentRef} returnFocusOnClose={false}>
      <ModalOverlay />
      <ModalContent ref={contentRef} tabIndex={-1} _focus={{ outline: 'none' }}>
        <ModalHeader fontSize="sm" py={2.5} pr={12}>
          <HStack spacing={2}>
            <FiSliders size={14} style={{ color: 'var(--color-accent)' }} aria-hidden="true" />
            <span>Edit build</span>
            <Tooltip label="Open in Builds tab" hasArrow placement="bottom" openDelay={300}>
              <IconButton as={NextLink} size="xs" variant="ghost" icon={<FiExternalLink size={13} />}
                aria-label="Open in Builds tab" title="Open in Builds tab"
                href={`/game/${gameId}/${ptId}/builds?build=${buildId}`}
                onClick={() => buildStore.flush(gameId, buildId)} />
            </Tooltip>
          </HStack>
        </ModalHeader>
        <ModalCloseButton />
        <ModalBody p={0} display="flex" flexDirection="column" overflow="hidden">
          <BuildEditor gameId={gameId} ptId={ptId} buildId={buildId} notesApi={notesApi} />
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
