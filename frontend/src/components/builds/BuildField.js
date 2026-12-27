'use client';

// A text input bound to one value. `parse` returns null while the text isn't
// valid; blur goes back to the last committed value. Each valid value is
// committed as typed, or with `lazy` once: on blur, Enter or removal (for
// renames, so half-typed names never take effect).

import { useEffect, useRef, useState } from 'react';
import { Input } from '@chakra-ui/react';

export const requiredText = (t) => (t.trim() ? t : null);
export const anyText = (t) => t;

export default function BuildField({
  value, onCommit, parse = requiredText, lazy = false, label, size = 'xs', className = '', ...props
}) {
  const [draft, setDraft] = useState(null); // null while not being typed in
  const pending = useRef(null);
  const latest = useRef({});
  latest.current = { value, onCommit };
  const commit = () => {
    const next = pending.current;
    pending.current = null;
    if (next !== null && next !== latest.current.value) latest.current.onCommit(next);
  };
  useEffect(() => commit, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Input size={size} className={`build-field ${className}`} aria-label={label} title={label}
      value={draft ?? String(value ?? '')}
      onChange={(e) => {
        setDraft(e.target.value);
        pending.current = parse(e.target.value);
        if (!lazy) commit();
      }}
      onKeyDown={(e) => { if (lazy && e.key === 'Enter') commit(); }}
      onBlur={() => { commit(); setDraft(null); }}
      {...props} />
  );
}
