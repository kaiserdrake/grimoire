'use client';

// Dragging onto a grid with a mouse or pen, on pointer events: native drag and
// drop doesn't start from a button in every browser. Touch is left alone, so a
// swipe scrolls; tapping does the same job there.
//
// Put gridRef on the grid and data-cell="col,row" on everything droppable, and
// spread handle(payload, label) on what can be dragged.
//   drag   null, or { payload, label, x, y, over } while dragging
//   onDrop (payload, col, row)

import { useEffect, useRef, useState } from 'react';

const THRESHOLD = 5; // px before a press becomes a drag

export default function useGridDrag(onDrop) {
  const [drag, setDrag] = useState(null);
  const gridRef = useRef(null);
  const stop = useRef(null);
  const swallow = useRef(false); // the click that can follow a drag
  const drop = useRef(onDrop);
  drop.current = onDrop;
  useEffect(() => () => stop.current?.(), []);

  const cellAt = (x, y) => {
    const cell = document.elementFromPoint(x, y)?.closest('[data-cell]');
    return cell && gridRef.current?.contains(cell) ? cell.dataset.cell : null;
  };

  const start = (payload, label) => (e) => {
    if (e.pointerType === 'touch' || e.button !== 0) return;
    stop.current?.();
    const { pointerId, clientX, clientY } = e;
    let moved = false;
    let cancelled = false;

    const move = (ev) => {
      if (ev.pointerId !== pointerId) return;
      if (!ev.buttons) return end(ev); // the release was missed
      if (!moved && Math.hypot(ev.clientX - clientX, ev.clientY - clientY) < THRESHOLD) return;
      moved = true;
      if (!cancelled) setDrag({ payload, label, x: ev.clientX, y: ev.clientY, over: cellAt(ev.clientX, ev.clientY) });
    };
    const end = (ev) => {
      if (ev.pointerId !== pointerId) return;
      stop.current?.();
      setDrag(null);
      if (!moved) return;
      swallow.current = true;
      setTimeout(() => { swallow.current = false; }, 0); // a click would come before this
      const cell = ev.type === 'pointerup' && !cancelled ? cellAt(ev.clientX, ev.clientY) : null;
      if (cell) drop.current(payload, ...cell.split(',').map(Number));
    };
    const escape = (ev) => {
      if (ev.key !== 'Escape' || !moved || cancelled) return;
      ev.preventDefault();
      ev.stopPropagation(); // not also the modal around it
      cancelled = true;
      setDrag(null);
    };

    stop.current = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('keydown', escape, true);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('keydown', escape, true);
  };

  const handle = (payload, label) => ({
    onPointerDown: start(payload, label),
    onClickCapture: (e) => {
      if (!swallow.current) return;
      e.preventDefault();
      e.stopPropagation();
    },
  });

  const cancel = () => { stop.current?.(); setDrag(null); };

  return { drag, gridRef, handle, cancel };
}
