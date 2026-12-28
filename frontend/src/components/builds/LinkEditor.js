'use client';

// One link between two skills: its kind and direction, and delete. A select and
// a button, so it works by tap and keyboard.

import { IconButton, Select, Tooltip } from '@chakra-ui/react';
import { FiTrash2 } from 'react-icons/fi';
import { removeLink, skillName, updateLink } from '@/utils/buildCalc.mjs';

export default function LinkEditor({ section, link, onChange }) {
  const name = (id) => {
    const node = section.nodes.find((n) => n.id === id);
    return node ? skillName(node) : '?';
  };
  const a = name(link.from);
  const b = name(link.to);
  const set = (value) => onChange((d) => updateLink(d, section.id, link.id,
    value === 'line' ? { kind: 'line' }
      : value === 'back' ? { kind: 'arrow', from: link.to, to: link.from } : { kind: 'arrow' }));
  return (
    <div className="build-row build-link-editor">
      <Select size="xs" flex={1} className="build-field" aria-label={`Link between ${a} and ${b}`}
        value={link.kind === 'line' ? 'line' : 'forward'} onChange={(e) => set(e.target.value)}>
        <option value="forward">{a} → {b} (needed first)</option>
        <option value="back">{b} → {a} (needed first)</option>
        <option value="line">{a} — {b} (line only)</option>
      </Select>
      <Tooltip label="Delete link" hasArrow placement="top" openDelay={300}>
        <IconButton size="xs" variant="ghost" icon={<FiTrash2 size={12} />}
          aria-label={`Delete the link between ${a} and ${b}`} title="Delete link"
          _hover={{ color: 'var(--color-danger)', bg: 'var(--color-bg-hover)' }}
          onClick={() => onChange((d) => removeLink(d, section.id, link.id))} />
      </Tooltip>
    </div>
  );
}
