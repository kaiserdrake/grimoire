'use client';

// Adds attributes or skills the data note lists and the build doesn't have yet.
// A select and a button, so arrowing through the choices adds nothing.

import { useState } from 'react';
import { Button, IconButton, Select, Tooltip } from '@chakra-ui/react';
import { FiPlus, FiPlusCircle } from 'react-icons/fi';

export default function NotePicker({ what, names, onAdd }) {
  const [choice, setChoice] = useState('');
  if (!names.length) return null;
  const chosen = names.includes(choice) ? choice : '';
  return (
    <div className="build-row build-wrap">
      <Select size="xs" w="auto" maxW="220px" className="build-field build-picker"
        value={chosen} aria-label={`${what} in the data note`}
        onChange={(e) => setChoice(e.target.value)}>
        <option value="">{what} in the note…</option>
        {names.map((n) => <option key={n} value={n}>{n}</option>)}
      </Select>
      <Tooltip label={`Add selected ${what.toLowerCase()}`} hasArrow placement="top" openDelay={300}>
        <IconButton size="xs" variant="secondary" icon={<FiPlus size={13} />}
          aria-label={`Add selected ${what.toLowerCase()}`} title={`Add selected ${what.toLowerCase()}`}
          isDisabled={!chosen} onClick={() => { onAdd([chosen]); setChoice(''); }} />
      </Tooltip>
      <Tooltip label={`Add all ${names.length} from note`} hasArrow placement="top" openDelay={300}>
        <Button size="xs" variant="ghost" leftIcon={<FiPlusCircle size={12} />}
          onClick={() => onAdd(names)}>
          All ({names.length})
        </Button>
      </Tooltip>
    </div>
  );
}
