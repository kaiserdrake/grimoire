'use client';

import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { createTimeScale, MAX_ZOOM } from './timeScale.mjs';

export const LABEL_WIDTH = 160;
const DEFAULT_CONTAINER_WIDTH = 1098;

// Shared ResizeObserver + TimeScale + zoom + horizontal-scroll controller so
// the Gantt and the Personal Rating graph stay in exact pixel lock-step.
export default function useChartViewport({
  rangeStart,
  rangeEnd,
  sessions,
  collapseEmptyYears = false,
  today,
} = {}) {
  const [zoom, setZoomState] = useState(1);
  const [containerWidth, setContainerWidth] = useState(DEFAULT_CONTAINER_WIDTH);
  // Width of the Gantt body's vertical scrollbar (0 with overlay scrollbars).
  // The other scrollers reserve the same space so their scroll ranges match.
  const [gutter, setGutter] = useState(0);

  const scrollersRef  = useRef(new Set());
  const lastScrollRef = useRef(0);
  const observerRef   = useRef(null);

  // Measure the shared outer chart wrapper width so both charts fill 100% of
  // the available width with zero dead space.
  const containerRef = useCallback((node) => {
    if (observerRef.current) {
      observerRef.current.disconnect();
      observerRef.current = null;
    }
    if (!node) return;
    const measure = () => {
      // Subtract 2px for the 1px left + 1px right chart border.
      const w = Math.max(480, Math.floor(node.clientWidth) - 2);
      setContainerWidth((prev) => (prev === w ? prev : w));
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(node);
      observerRef.current = ro;
    }
  }, []);

  useEffect(() => () => {
    if (observerRef.current) observerRef.current.disconnect();
  }, []);

  const timeScale = useMemo(() => {
    if (!rangeStart || !rangeEnd) return null;
    return createTimeScale({
      rangeStart,
      rangeEnd,
      sessions,
      containerWidth: containerWidth - gutter,
      labelWidth: LABEL_WIDTH,
      zoom,
      collapseEmptyYears,
      today,
    });
  }, [rangeStart, rangeEnd, sessions, containerWidth, gutter, zoom, collapseEmptyYears, today]);

  const timeScaleRef = useRef(timeScale);
  timeScaleRef.current = timeScale;

  const setZoom = useCallback((next) => {
    const ts = timeScaleRef.current;
    const minZ = ts ? ts.minZoom : 0.1;
    const z = Math.max(minZ, Math.min(MAX_ZOOM, next));
    setZoomState(z);
  }, []);

  const registerScroller = useCallback((el) => {
    if (!el) return;
    scrollersRef.current.add(el);
    if (Math.abs(el.scrollLeft - lastScrollRef.current) > 0.5) {
      el.scrollLeft = lastScrollRef.current;
    }
  }, []);

  const unregisterScroller = useCallback((el) => {
    if (el) scrollersRef.current.delete(el);
  }, []);

  const setScrollLeft = useCallback((sl, except) => {
    const v = Math.max(0, sl);
    lastScrollRef.current = v;
    scrollersRef.current.forEach((el) => {
      if (el !== except && Math.abs(el.scrollLeft - v) > 0.5) {
        el.scrollLeft = v;
      }
    });
  }, []);

  const reset = useCallback(() => {
    setZoomState(1);
    requestAnimationFrame(() => {
      const ts = timeScaleRef.current;
      const target = ts ? ts.getResetScrollLeft() : 0;
      lastScrollRef.current = target;
      scrollersRef.current.forEach((el) => {
        el.scrollLeft = target;
      });
    });
  }, []);

  // Bare-wheel zooms, except over a vertically overflowing body, where it scrolls
  // the rows (Ctrl/Cmd + wheel still zooms). Horizontal swipes pan natively.
  const attachWheel = useCallback((outer, body) => {
    if (!outer || !body) return;
    const handleWheel = (event) => {
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      const zoomKey = event.ctrlKey || event.metaKey;
      if (!zoomKey && body.scrollHeight > body.clientHeight && body.contains(event.target)) return;
      event.preventDefault();
      const ts = timeScaleRef.current;
      if (!ts) return;
      const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
      const prevZoom = ts.zoom;
      const nextZoom = Math.max(ts.minZoom, Math.min(ts.maxZoom, prevZoom * factor));
      if (Math.abs(nextZoom - prevZoom) < 1e-6) return;

      const cursor = event.clientX - body.getBoundingClientRect().left - LABEL_WIDTH;
      const prevTrack = ts.trackWidth;
      const nextTrack = ts.baseActiveW * nextZoom + ts.breaksW;
      const scale = prevTrack > 0 ? nextTrack / prevTrack : 1;
      const left = (cursor + body.scrollLeft) * scale - cursor;

      setZoomState(nextZoom);
      requestAnimationFrame(() => setScrollLeft(left));
    };
    outer.addEventListener('wheel', handleWheel, { passive: false });
    return () => outer.removeEventListener('wheel', handleWheel);
  }, [setScrollLeft]);

  return {
    containerRef,
    timeScale,
    innerWidth: timeScale ? timeScale.innerWidth : DEFAULT_CONTAINER_WIDTH,
    attachWheel,
    registerScroller,
    unregisterScroller,
    setScrollLeft,
    reset,
    gutter,
    setGutter,
  };
}
