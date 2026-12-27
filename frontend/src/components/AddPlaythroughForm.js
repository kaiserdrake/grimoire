'use client';

import { useState } from 'react';
import { Box, Button, HStack, VStack, useToast } from '@chakra-ui/react';
import { api } from '@/utils/api';

export default function AddPlaythroughForm({ gameId, platforms, onAdded, onCancel }) {
  const toast = useToast();
  const [platform,       setPlatform]       = useState('');
  const [customPlatform, setCustomPlatform] = useState('');
  const [saving,         setSaving]         = useState(false);

  const handleAdd = async () => {
    const plat = platform === '__custom__' ? customPlatform.trim() : platform;
    if (!plat) {
      toast({ title: 'Platform is required', status: 'warning', duration: 2500 });
      return;
    }
    setSaving(true);
    try {
      const pt = await api.playthroughs.create(gameId, { platform: plat });
      onAdded(pt);

    } catch (err) {
      toast({ title: 'Error', description: err.message, status: 'error', duration: 3000 });
    } finally {
      setSaving(false);
    }
  };

  const selectStyle = {
    fontSize: '0.875rem', padding: '0.375rem 0.75rem',
    background: 'var(--color-bg-page)', border: '1px solid var(--color-border)',
    borderRadius: '6px', color: 'var(--color-text-primary)', width: '100%',
  };

  return (
    <Box p={3} borderWidth="1px" borderColor="var(--color-border-subtle)" borderRadius="md" bg="var(--color-bg-subtle)">
      <VStack spacing={2} align="stretch">
        <select aria-label="Platform" autoFocus value={platform} onChange={(e) => setPlatform(e.target.value)} style={selectStyle}>
          <option value="">Select platform…</option>
          {platforms.map((p) => <option key={p} value={p}>{p}</option>)}
          <option value="__custom__">Other…</option>
        </select>

        {platform === '__custom__' && (
          <input
            placeholder="Enter platform name"
            value={customPlatform}
            onChange={(e) => setCustomPlatform(e.target.value)}
            style={selectStyle}
          />
        )}

        <HStack justify="flex-end">
          <Button size="xs" variant="ghost" onClick={onCancel}>Cancel</Button>
          <Button size="xs" variant="primary" isLoading={saving} onClick={handleAdd}>
            Save
          </Button>
        </HStack>
      </VStack>
    </Box>

  );

}
