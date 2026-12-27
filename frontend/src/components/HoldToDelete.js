'use client';

import { useState, useRef, useEffect } from 'react';
import { Box, Button, Tooltip } from '@chakra-ui/react';
import { FiTrash2 } from 'react-icons/fi';

const HOLD_DURATION = 1800;

export function useHoldToConfirm(onConfirm) {
  const [progress, setProgress] = useState(0);
  const frame = useRef(null);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  function stop(event) {
    event?.stopPropagation();
    cancelAnimationFrame(frame.current);
    frame.current = null;
    setProgress(0);
  }

  function start(event) {
    event.preventDefault();
    event.stopPropagation();
    if (event.currentTarget.disabled || event.button > 0 || frame.current != null) return;
    const startTime = performance.now();
    function tick() {
      const fraction = (performance.now() - startTime) / HOLD_DURATION;
      if (fraction >= 1) {
        stop();
        onConfirm();
      } else {
        setProgress(fraction);
        frame.current = requestAnimationFrame(tick);
      }
    }
    frame.current = requestAnimationFrame(tick);
  }

  return { progress, handlers: {
    onPointerDown: start, onPointerUp: stop, onPointerLeave: stop, onPointerCancel: stop,
    onClick: e => e.stopPropagation(), onContextMenu: e => e.preventDefault(),
  } };
}

export default function HoldToDelete({ onDelete, label = '', size = 'xs', icon, pin, bulletin, hasCover }) {
  const { progress, handlers } = useHoldToConfirm(onDelete);
  const holding = progress > 0;
  const color = bulletin && hasCover ? '#fca5a5' : 'var(--color-danger)';
  const radius = bulletin ? 7 : size === 'xs' ? 10 : 12;
  const svgSize = radius * 2 + 4;
  const circumference = 2 * Math.PI * radius;
  // Over a cover the reds stay fixed: they sit on a dark scrim in both themes.
  const overlay = bulletin && hasCover;
  return (
    <Tooltip label="Hold to delete" hasArrow placement="top" openDelay={400}>
      {pin ? (
        <Button size="sm" variant="ghost" flex="1" position="relative" overflow="hidden"
          aria-label="Hold to delete pin" {...handlers}
          color={holding ? color : 'var(--color-text-muted)'} _hover={{ color }}>
          <Box position="absolute" left={0} bottom={0} h="2px" bg={color} w={`${progress * 100}%`} />
          <FiTrash2 />
        </Button>
      ) : (
        <Box as="button" type="button" {...handlers} userSelect="none"
          aria-label={label || (bulletin ? 'Hold to delete bulletin post' : 'Hold to delete')}
          className={bulletin ? 'recent-drawer-action-btn' : undefined}
          display="inline-flex" alignItems="center" gap="6px" p="2px" borderRadius="md"
          border={!bulletin ? 'none' : overlay ? '1px solid rgba(220,38,38,0.5)'
            : '1px solid color-mix(in srgb, var(--color-danger) 50%, transparent)'}
          bg={overlay ? 'rgba(220,38,38,0.55)' : 'transparent'}
          color={holding || bulletin ? color : 'var(--color-text-muted)'} _hover={{ color }}>
          <Box position="relative" display="inline-flex" alignItems="center" justifyContent="center"
            w={svgSize + 'px'} h={svgSize + 'px'}>
            <svg width={svgSize} height={svgSize} style={{ position: 'absolute', transform: 'rotate(-90deg)' }}>
              <circle cx="50%" cy="50%" r={radius} fill="none" stroke={color} strokeWidth="2" opacity="0.2" />
              <circle cx="50%" cy="50%" r={radius} fill="none" stroke={color} strokeWidth="2"
                strokeDasharray={circumference} strokeDashoffset={circumference * (1 - progress)} />
            </svg>
            {icon || <FiTrash2 size={bulletin ? 9 : 12} />}
          </Box>
          {label}
        </Box>
      )}
    </Tooltip>
  );
}
