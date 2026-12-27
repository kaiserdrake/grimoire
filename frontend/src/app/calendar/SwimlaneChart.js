'use client';

// Packed cover swimlanes: sessions share as few lanes as their overlap allows,
// with month headers that pick a period.

import { useState, useEffect, useLayoutEffect, useCallback, useRef, useMemo } from 'react';
import { PT_STATUS_LABELS } from '@/constants/playthroughs';
import { buildHeaderTicks, buildMonthCells, sessionPillGeometry, packSessionLanes } from './timeScale.mjs';
import { monthLabel } from './periods.mjs';
import { BreakLabels, BreakColumns, YearGridlines } from './TimelineParts';
import { SessionCover, StatusIcon, fmtSpan, highlightProps, highlightClass } from './sessionDisplay';

const LANE_H    = 44;
const LANES_TOP = 18; // room for the "Today" tag
const SUB_MIN_W = 135;
const TITLE_MIN_W = 80; // below this a title is only a stray letter or two
const DRAG_SLOP = 4;

function MonthButtons({ cells, selectedMonth, todayKey, onSelectMonth, compact }) {
  const rowRef = useRef(null);
  const [focusKey, setFocusKey] = useState(null);
  // One tab stop for the whole row; arrow keys move between months.
  const tabKey = [focusKey, selectedMonth, todayKey].find((key) => cells.some((c) => c.key === key))
    ?? cells[cells.length - 1]?.key;

  const onKeyDown = (e, index) => {
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: cells.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    rowRef.current?.children[Math.max(0, Math.min(cells.length - 1, next))]?.focus();
  };

  return (
    <div ref={rowRef} role="group" aria-label="Pick a month" className="tl-months">
      {cells.map((cell, index) => {
        const name = monthLabel(cell.key);
        const short = name.slice(0, 3);
        return (
          <button
            key={cell.key}
            type="button"
            className="tl-month"
            style={{ left: `${cell.x}px`, width: `${cell.width}px` }}
            tabIndex={cell.key === tabKey ? 0 : -1}
            aria-pressed={cell.key === selectedMonth}
            aria-label={name}
            title={`What was I playing in ${name}?`}
            onClick={() => onSelectMonth(cell.key)}
            onFocus={() => setFocusKey(cell.key)}
            onKeyDown={(e) => onKeyDown(e, index)}
          >
            {compact ? '' : cell.width >= 30 ? short : cell.width >= 12 ? short[0] : ''}
          </button>
        );
      })}
    </div>
  );
}

export default function SwimlaneChart({
  items, viewport, today, selectedMonth, onSelectMonth, activeGameId, onHighlight, onOpenGame,
}) {
  const { timeScale, attachWheel, registerScroller, unregisterScroller, setScrollLeft, gutter, setGutter } = viewport;

  const ticks = useMemo(() => buildHeaderTicks(timeScale), [timeScale]);
  const cells = useMemo(() => buildMonthCells(timeScale), [timeScale]);
  const { items: pills, laneCount } = useMemo(() => packSessionLanes(items.map((item) => ({
    ...item,
    ...sessionPillGeometry(item.clampedStart, item.clampedEnd, timeScale),
  }))), [items, timeScale]);

  const todayX = timeScale.todayPx();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  // Too zoomed out for a letter per month: keep the cells clickable and fall
  // back to the sparse Jan / Jul ticks.
  const compact = cells.every((c) => c.width < 12);
  const selected = cells.find((c) => c.key === selectedMonth);

  const headerRef = useRef(null);
  const bodyRef   = useRef(null);
  const outerRef  = useRef(null);
  const dragRef   = useRef({ dragging: false, moved: false, startX: 0, startScrollLeft: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const handleMouseDown = useCallback((e) => {
    if (e.button !== 0) return;
    dragRef.current = {
      dragging: true, moved: false, startX: e.clientX, startScrollLeft: bodyRef.current?.scrollLeft ?? 0,
    };
    setIsDragging(true);
  }, []);

  useEffect(() => {
    const onMove = (e) => {
      const drag = dragRef.current;
      if (!drag.dragging) return;
      const dx = e.clientX - drag.startX;
      if (Math.abs(dx) > DRAG_SLOP) drag.moved = true;
      setScrollLeft(drag.startScrollLeft - dx);
    };
    const onUp = () => {
      if (!dragRef.current.dragging) return;
      dragRef.current.dragging = false;
      setIsDragging(false);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    return () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
  }, [setScrollLeft]);

  // Releasing a pan over a pill must not open the game. Keyboard clicks
  // (detail 0) are never part of a drag.
  const handleClickCapture = (e) => {
    if (e.detail !== 0 && dragRef.current.moved) e.stopPropagation();
    dragRef.current.moved = false;
  };

  useLayoutEffect(() => {
    const b = bodyRef.current;
    setGutter(b ? b.offsetWidth - b.clientWidth : 0);
    return () => setGutter(0);
  }, [laneCount, setGutter]);

  // Register header + body with the shared viewport so scroll stays in sync.
  useEffect(() => {
    const h = headerRef.current, b = bodyRef.current;
    if (h) registerScroller(h);
    if (b) registerScroller(b);
    return () => { if (h) unregisterScroller(h); if (b) unregisterScroller(b); };
  }, [registerScroller, unregisterScroller]);

  const onScrollerScroll = (e) => setScrollLeft(e.currentTarget.scrollLeft, e.currentTarget);

  useEffect(() => attachWheel(outerRef.current, bodyRef.current), [attachWheel]);

  const headerHeight = ticks.showYears ? 42 : 26;

  return (
    <div ref={outerRef} className="tl-card">
      <div
        ref={headerRef}
        onScroll={onScrollerScroll}
        className="tl-scroll tl-header"
        style={{ borderRight: `${gutter}px solid var(--color-bg-subtle)` }}
      >
        <div style={{ width: `${timeScale.trackWidth}px`, height: `${headerHeight}px`, position: 'relative' }}>
          {ticks.showYears && ticks.yearTicks.map((t) => (
            <span key={t.label} className="tl-tick tl-tick-year" style={{ left: `${t.x}px`, top: '3px' }}>
              {t.label}
            </span>
          ))}
          <MonthButtons
            cells={cells}
            selectedMonth={selectedMonth}
            todayKey={todayKey}
            onSelectMonth={onSelectMonth}
            compact={compact}
          />
          {compact && ticks.showMonths && ticks.monthTicks.map((t, i) => (
            <span key={`m-${i}`} className="tl-tick" style={{ left: `${t.x}px`, bottom: '5px' }}>
              {t.label}
            </span>
          ))}
          <BreakLabels breaks={timeScale.breaks} />
        </div>
      </div>

      <div
        ref={bodyRef}
        onScroll={onScrollerScroll}
        onMouseDown={handleMouseDown}
        onClickCapture={handleClickCapture}
        className={`tl-scroll tl-body${isDragging ? ' is-dragging' : ''}`}
      >
        <div
          style={{
            width: `${timeScale.trackWidth}px`,
            height: `${LANES_TOP + Math.max(2, laneCount) * LANE_H}px`,
            position: 'relative',
            overflow: 'clip',
          }}
        >
          {selected && <div className="tl-month-band" style={{ left: `${selected.x}px`, width: `${selected.width}px` }} />}
          {!compact && cells.map((c) => (
            <div key={c.key} className="tl-gridline" style={{ left: `${c.x}px` }} />
          ))}
          <YearGridlines yearLines={ticks.yearLines} />
          <BreakColumns breaks={timeScale.breaks} />
          {todayX !== null && (
            <div className="tl-today" style={{ left: `${Math.min(todayX, timeScale.trackWidth - 2)}px` }}>
              <span className={todayX > timeScale.trackWidth - 24 ? 'is-end' : undefined}>Today</span>
            </div>
          )}

          {pills.map((pill) => {
            const { session, status, ongoing, short } = pill;
            const statusLabel = PT_STATUS_LABELS[status];
            const dates = fmtSpan(pill);
            const platform = session.platform ? ` · ${session.platform}` : '';
            return (
              <button
                key={session.id}
                type="button"
                className={`tl-pill${short ? ' is-short' : ''}${ongoing ? ' is-ongoing' : ''}${highlightClass(session.game_id, activeGameId)}`}
                data-status={status}
                style={{
                  left: `${pill.left}px`,
                  width: `${short ? pill.width : pill.width - 2}px`,
                  top: `${LANES_TOP + pill.lane * LANE_H}px`,
                }}
                aria-label={`${session.game_title}, ${statusLabel}, ${fmtSpan(pill, { year: true })}${platform}`}
                title={`${session.game_title} (${statusLabel}) · ${dates}${platform}`}
                onClick={() => { onHighlight(null); onOpenGame(session.game_id); }}
                {...highlightProps(session.game_id, onHighlight)}
              >
                {short ? (
                  <>
                    <SessionCover url={session.cover_url} />
                    <span className="tl-pin-status"><StatusIcon status={status} size={9} /></span>
                    <span className="tl-pin-tick" style={{ left: `${Math.max(0, pill.tickX - pill.left)}px` }} />
                  </>
                ) : (
                  <span className="tl-pill-inner">
                    <SessionCover url={session.cover_url} />
                    {pill.width < TITLE_MIN_W ? <StatusIcon status={status} /> : (
                      <span className="tl-pill-text">
                        <span className={`tl-pill-title${pill.width >= SUB_MIN_W ? '' : ' is-wrapped'}`}>
                          <StatusIcon status={status} />
                          <span>{session.game_title}</span>
                        </span>
                        {pill.width >= SUB_MIN_W && <span className="tl-pill-sub">{dates}</span>}
                      </span>
                    )}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
