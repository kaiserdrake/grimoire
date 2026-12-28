'use client';

// The build data note's format, with a button that copies it: the text is meant
// for an AI chat, which then writes a note to paste back (see noteFormat.mjs).
//   finalFocusRef  where the focus returns, when the opener is gone

import { useEffect, useState } from 'react';
import {
  Button, Modal, ModalBody, ModalCloseButton, ModalContent, ModalFooter, ModalHeader, ModalOverlay,
} from '@chakra-ui/react';
import { FiCheck, FiCopy } from 'react-icons/fi';
import { copyText } from '@/utils/clipboard';
import { fillName, fillStyle } from '@/components/builds/FillPicker';
import { COLOR_LOOKS, ELEMENT_LOOKS, noteFormatPrompt } from '@/utils/noteFormat.mjs';

export default function NoteFormatModal({ onClose, finalFocusRef }) {
  const [copied, setCopied] = useState(null); // null | 'ok' | 'failed'
  const text = noteFormatPrompt();
  useEffect(() => {
    if (copied !== 'ok') return undefined;
    const reset = setTimeout(() => setCopied(null), 2500);
    return () => clearTimeout(reset);
  }, [copied]);

  return (
    <Modal isOpen onClose={onClose} size={{ base: 'full', sm: 'lg' }} scrollBehavior="inside"
      finalFocusRef={finalFocusRef}>
      <ModalOverlay />
      <ModalContent>
        <ModalHeader fontSize="sm" pr={12}>Data note format</ModalHeader>
        <ModalCloseButton />
        <ModalBody pb={2}>
          <p className="build-format-intro">
            A build data note lists attributes, items and skills in markdown. Copy the text below into an AI chat to have
            one written for your game, or follow it yourself. Paste the answer into Library → Paste import, or into a new
            note that you then choose as the build’s data note.
          </p>
          <p className="build-muted">Skill colours, written as in “(max 3, fire)”:</p>
          {[ELEMENT_LOOKS, COLOR_LOOKS].map((list) => (
            <ul key={Object.keys(list)[0]} className="build-swatches build-format-colors">
              {Object.keys(list).map((fill) => (
                <li key={fill} className="build-row" style={fillStyle(fill)}>
                  <span className="build-swatch" aria-hidden="true" />{fillName(fill)}
                </li>
              ))}
            </ul>
          ))}
          <pre className="build-format-text" tabIndex={0} aria-label="Format instructions">{text}</pre>
        </ModalBody>
        <ModalFooter gap={2}>
          <span className="build-muted build-format-status" role="status">
            {copied === 'ok' ? 'Copied.' : copied === 'failed' ? 'Could not copy. Select the text above instead.' : ''}
          </span>
          <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
          <Button size="sm" variant="primary" leftIcon={copied === 'ok' ? <FiCheck size={13} /> : <FiCopy size={13} />}
            onClick={async () => setCopied(await copyText(text) ? 'ok' : 'failed')}>
            Copy
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
