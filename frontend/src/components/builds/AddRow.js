'use client';

// Single-input "add" row: Enter or the button adds, then clears.

import { useState } from 'react';
import { IconButton, Input, Tooltip } from '@chakra-ui/react';
import { FiPlus } from 'react-icons/fi';

export default function AddRow({ placeholder, maxLength, onAdd, disabled }) {
  const [name, setName] = useState('');
  const submit = (e) => {
    e.preventDefault();
    if (!name.trim() || disabled) return;
    onAdd(name.trim());
    setName('');
  };
  return (
    <form className="build-add" onSubmit={submit}>
      <Input size="xs" className="build-field" value={name} maxLength={maxLength} placeholder={placeholder}
        aria-label={placeholder} onChange={(e) => setName(e.target.value)} />
      <Tooltip label={`Add ${placeholder.toLowerCase()}`} hasArrow placement="top" openDelay={300}>
        <IconButton type="submit" size="xs" variant="secondary" icon={<FiPlus size={13} />}
          aria-label={`Add ${placeholder.toLowerCase()}`} title={`Add ${placeholder.toLowerCase()}`}
          isDisabled={!name.trim() || disabled} />
      </Tooltip>
    </form>
  );
}
