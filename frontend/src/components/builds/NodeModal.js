'use client';

// Create or edit a skill defined on the build: name, ranks and modifiers per
// rank, typed the way the data note writes them. Links are edited in the tree.

import { useState } from 'react';
import {
  Button, FormControl, FormLabel, Input, Modal, ModalOverlay, ModalContent, ModalHeader,
  ModalBody, ModalFooter, ModalCloseButton, Text, VStack,
} from '@chakra-ui/react';
import ModList from '@/components/builds/ModList';
import { LIMITS, formatModifier, parseModifiers } from '@/utils/buildCalc.mjs';

export default function NodeModal({ node, stats, onSave, onClose }) {
  const [name, setName] = useState(node.name);
  const [max, setMax] = useState(String(node.max));
  const [modText, setModText] = useState(() => (node.mods ?? []).map(formatModifier).join(', '));
  const [error, setError] = useState('');
  const { mods, rest } = parseModifiers(modText);

  const submit = (e) => {
    e.preventDefault();
    if (!name.trim()) return setError('Give the skill a name.');
    const ranks = Number(max);
    if (!Number.isInteger(ranks) || ranks < 1 || ranks > LIMITS.maxRank) {
      return setError(`Ranks go from 1 to ${LIMITS.maxRank}.`);
    }
    if (rest.length) return setError(`Not a modifier: ${rest.join(', ')}. Write it like “Int +2”.`);
    if (mods.length > LIMITS.mods) return setError(`A skill can modify at most ${LIMITS.mods} stats.`);
    return onSave({ ...node, name: name.trim(), max: ranks, mods });
  };

  return (
    <Modal isOpen onClose={onClose} size="sm" isCentered scrollBehavior="inside">
      <ModalOverlay />
      <ModalContent as="form" onSubmit={submit} mx={3}>
        <ModalHeader fontSize="sm">{node.id ? 'Edit skill' : 'New skill'}</ModalHeader>
        <ModalCloseButton />
        <ModalBody>
          <VStack spacing={3} align="stretch">
            <FormControl>
              <FormLabel fontSize="xs" mb={1} style={{ color: 'var(--color-text-secondary)' }}>Name</FormLabel>
              <Input size="sm" className="build-field" value={name} maxLength={LIMITS.nodeName} autoFocus
                onChange={(e) => setName(e.target.value)} />
            </FormControl>
            <FormControl>
              <FormLabel fontSize="xs" mb={1} style={{ color: 'var(--color-text-secondary)' }}>Maximum rank</FormLabel>
              <Input size="sm" className="build-field" inputMode="numeric" value={max}
                onChange={(e) => setMax(e.target.value)} />
            </FormControl>
            <FormControl>
              <FormLabel fontSize="xs" mb={1} style={{ color: 'var(--color-text-secondary)' }}>Modifiers per rank</FormLabel>
              <Input size="sm" className="build-field" placeholder="Int +2, Crit % +1" value={modText}
                onChange={(e) => setModText(e.target.value)} />
            </FormControl>
            {mods.length > 0 && <div className="build-mods"><ModList mods={mods} stats={stats} /></div>}
            {error && <Text fontSize="xs" role="alert" style={{ color: 'var(--color-danger)' }}>{error}</Text>}
          </VStack>
        </ModalBody>
        <ModalFooter gap={2}>
          <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button size="sm" variant="primary" type="submit">Save skill</Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
