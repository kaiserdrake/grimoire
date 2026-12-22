'use client';

import { useState, useCallback, useRef } from 'react';

export const LABEL_WIDTH = 160;
const chartWidth = zoom => Math.max(600, zoom * 900);

// Shared zoom + horizontal-scroll controller so the Gantt and the Personal
// Rating graph stay in lock-step. Any registered scroll container is kept at the
// same scrollLeft, and `zoom` drives both charts' inner content width.
export default function useChartViewport() {
  const [zoom, setZoomState] = useState(1);
  const zoomRef       = useRef(1);
  const scrollersRef  = useRef(new Set());
  const lastScrollRef = useRef(0);

  const setZoom = useCallback((next) => {
    const z = Math.max(0.3, Math.min(10, next));
    zoomRef.current = z;
    setZoomState(z);
  }, []);

  const registerScroller = useCallback((el) => {
    if (!el) return;
    scrollersRef.current.add(el);
    if (Math.abs(el.scrollLeft - lastScrollRef.current) > 0.5) el.scrollLeft = lastScrollRef.current;
  }, []);

  const unregisterScroller = useCallback((el) => {
    if (el) scrollersRef.current.delete(el);
  }, []);

  const setScrollLeft = useCallback((sl, except) => {
    const v = Math.max(0, sl);
    lastScrollRef.current = v;
    scrollersRef.current.forEach((el) => {
      if (el !== except && Math.abs(el.scrollLeft - v) > 0.5) el.scrollLeft = v;
    });
  }, []);

  const reset = useCallback(() => {
    zoomRef.current = 1;
    setZoomState(1);
    lastScrollRef.current = 0;
    scrollersRef.current.forEach((el) => { el.scrollLeft = 0; });
  }, []);

  // Both charts use the same sticky label width and scroll coordinates.
  const attachWheel = useCallback((outer, body) => {
    if (!outer || !body) return;
    const handleWheel = (event) => {
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
      const previous = zoomRef.current;
      setZoom(previous * factor);
      const cursor = event.clientX - body.getBoundingClientRect().left - LABEL_WIDTH;
      const scale = chartWidth(zoomRef.current) / chartWidth(previous);
      const left = (cursor + body.scrollLeft) * scale - cursor;
      requestAnimationFrame(() => setScrollLeft(left));
    };
    outer.addEventListener('wheel', handleWheel, { passive: false });
    return () => outer.removeEventListener('wheel', handleWheel);
  }, [setZoom, setScrollLeft]);

  return { innerWidth: chartWidth(zoom), attachWheel, registerScroller, unregisterScroller, setScrollLeft, reset };
}
