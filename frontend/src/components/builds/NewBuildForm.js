'use client';

// Name and subtitle of a new, blank build.
// onCreate({ name, subtitle, openEditor }) may reject; its message is shown.

import { useState } from 'react';
import { Button, Checkbox, FormControl, FormLabel, HStack, Input, Text, VStack } from '@chakra-ui/react';
import { LIMITS } from '@/utils/buildCalc.mjs';

export default function NewBuildForm({ onCreate, onCancel, offerEditor = false }) {
  const [name, setName] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [openEditor, setOpenEditor] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await onCreate({ name: name.trim(), subtitle: subtitle.trim(), openEditor });
    } catch (err) {
      setError(err?.message || 'Could not create the build.');
      setBusy(false);
    }
  };

  return (
    <VStack as="form" spacing={3} align="stretch" onSubmit={submit}>
      <FormControl>
        <FormLabel fontSize="xs" mb={1} style={{ color: 'var(--color-text-secondary)' }}>Name</FormLabel>
        <Input size="sm" className="build-field" value={name} maxLength={LIMITS.name} autoFocus
          onChange={(e) => setName(e.target.value)} />
      </FormControl>
      <FormControl>
        <FormLabel fontSize="xs" mb={1} style={{ color: 'var(--color-text-secondary)' }}>Subtitle (optional)</FormLabel>
        <Input size="sm" className="build-field" value={subtitle} maxLength={LIMITS.subtitle}
          placeholder="e.g. level 24"
          onChange={(e) => setSubtitle(e.target.value)} />
      </FormControl>
      {offerEditor && (
        <Checkbox size="sm" isChecked={openEditor} onChange={(e) => setOpenEditor(e.target.checked)}>
          <Text fontSize="xs" style={{ color: 'var(--color-text-secondary)' }}>Open the editor afterwards</Text>
        </Checkbox>
      )}
      {error && <Text fontSize="xs" role="alert" style={{ color: 'var(--color-danger)' }}>{error}</Text>}
      <HStack justify="flex-end" spacing={2} pt={1}>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button size="sm" variant="primary" type="submit" isLoading={busy} isDisabled={!name.trim()}>
          Create build
        </Button>
      </HStack>
    </VStack>
  );
}
