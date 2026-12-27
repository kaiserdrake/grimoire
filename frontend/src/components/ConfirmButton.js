'use client';

import { useRef } from 'react';
import { Button, Tooltip } from '@chakra-ui/react';

// A second click sooner than this is a double-tap, not a decision.
const ARM_DELAY = 350;

// Two-step destructive button. The second step is written on the button itself, so
// it reads on touch screens where a tooltip never shows. It is one <button> in both
// states, so keyboard focus stays on it while it is armed.
//
// The parent owns `armed`: the first click should set it, the next one should act.
export default function ConfirmButton({
  armed, label, confirmLabel = 'Delete?', icon, onClick, onDisarm, ...rest
}) {
  const armedAt = useRef(0);
  const click = (e) => {
    if (!armed) armedAt.current = e.timeStamp;
    else if (e.timeStamp - armedAt.current < ARM_DELAY) return;
    onClick(e);
  };
  return (
    <Tooltip label={label} hasArrow placement="top" openDelay={300} isDisabled={armed || typeof icon === 'string'}>
      <Button
        size="xs" variant="ghost" flexShrink={0} minW="24px" px={armed ? 2 : 0}
        color={armed ? 'var(--color-danger)' : 'var(--color-text-muted)'}
        aria-label={armed ? `${confirmLabel} ${label}` : label}
        onClick={click}
        onKeyDown={(e) => {
          if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault(); // a held key is one press
          if (armed && e.key === 'Escape') { e.stopPropagation(); onDisarm?.(); }
        }}
        {...rest}
      >
        {armed ? confirmLabel : icon}
      </Button>
    </Tooltip>
  );
}
