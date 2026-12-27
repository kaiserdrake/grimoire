'use client';

// Toolbar (status filters, view, zoom) and layout for the swimlanes, the period
// list and the Personal Rating graph below them.

import { useState, useMemo } from 'react';
import { Button, Text } from '@chakra-ui/react';
import { FiBarChart2, FiList, FiSidebar, FiZoomIn, FiZoomOut, FiRotateCcw, FiCalendar, FiEyeOff } from 'react-icons/fi';
import EmptyState from '@/components/EmptyState';
import { PT_STATUS_LABELS } from '@/constants/playthroughs';
import { STATUS_KEYS, toSessionItems, buildMonthBuckets } from './periods.mjs';
import SwimlaneChart from './SwimlaneChart';
import PeriodLedger from './PeriodLedger';
import { StatusIcon } from './sessionDisplay';

function ToggleButton({ active, children, ...props }) {
  return (
    <Button
      size="xs"
      variant="secondary"
      className="tl-touch"
      aria-pressed={active}
      bg={active ? 'var(--color-accent-subtle)' : undefined}
      color={active ? 'var(--color-accent)' : 'var(--color-text-secondary)'}
      borderColor={active ? 'var(--color-accent)' : undefined}
      gap={1}
      {...props}
    >
      {children}
    </Button>
  );
}

export default function TimelineWorkspace({
  sessions, rangeStart, rangeEnd, rangeKey, today, viewport, options, onOptions, phone, onOpenGame, children,
}) {
  const { hidden = [], sortKey = 'played', sortDir = 'desc', panel = true } = options;
  // Phones default to the period list until the user picks a view.
  const view = options.view ?? (phone ? 'list' : 'timeline');

  const [activeGame, setActiveGame] = useState(null);
  // A picked month belongs to the range it was picked in.
  const [picked, setPicked] = useState({ rangeKey: null, month: null });
  const selectedMonth = picked.rangeKey === rangeKey ? picked.month : null;

  const items = useMemo(
    () => toSessionItems(sessions, rangeStart, rangeEnd, { today, hidden: options.hidden }),
    [sessions, rangeStart, rangeEnd, today, options.hidden]
  );
  const buckets = useMemo(() => buildMonthBuckets(items, { sortKey, sortDir }), [items, sortKey, sortDir]);
  const gameCount = new Set(items.map((i) => i.session.game_id)).size;
  const activeGameId = items.some((i) => i.session.game_id === activeGame) ? activeGame : null;

  const docked = view === 'timeline' && panel;
  const { timeScale } = viewport;

  const toggleStatus = (status) => onOptions({
    hidden: hidden.includes(status) ? hidden.filter((s) => s !== status) : [...hidden, status],
  });

  const selectMonth = (month) => {
    const next = month === selectedMonth ? null : month;
    setPicked({ rangeKey, month: next });
    if (next && !panel) onOptions({ panel: true });
  };

  const sortBy = (key) => onOptions(
    key === sortKey ? { sortDir: sortDir === 'asc' ? 'desc' : 'asc' } : { sortKey: key, sortDir: 'desc' }
  );

  const ledger = (
    <PeriodLedger
      buckets={buckets}
      docked={docked}
      selectedMonth={selectedMonth}
      onClearMonth={() => setPicked({ rangeKey, month: null })}
      sortKey={sortKey}
      sortDir={sortDir}
      onSort={sortBy}
      activeGameId={activeGameId}
      onHighlight={setActiveGame}
      onOpenGame={onOpenGame}
    />
  );

  return (
    <>
      <div className="tl-toolbar">
        <div className="tl-group" role="group" aria-label="View">
          <ToggleButton active={view === 'timeline'} onClick={() => onOptions({ view: 'timeline' })}>
            <FiBarChart2 size={12} /> Timeline
          </ToggleButton>
          <ToggleButton active={view === 'list'} onClick={() => onOptions({ view: 'list' })}>
            <FiList size={12} /> List
          </ToggleButton>
          {view === 'timeline' && (
            <ToggleButton active={panel} onClick={() => onOptions({ panel: !panel })}>
              <FiSidebar size={12} /> Period panel
            </ToggleButton>
          )}
        </div>
        {timeScale && (
          <div className="tl-group" role="group" aria-label="Zoom">
            <Button
              size="xs" variant="secondary" className="tl-touch" aria-label="Zoom out" title="Zoom out"
              isDisabled={timeScale.zoom <= timeScale.minZoom + 1e-6}
              onClick={() => viewport.zoomBy(-1)}
            >
              <FiZoomOut size={13} />
            </Button>
            <Text fontSize="xs" fontWeight="700" color="var(--color-text-primary)" minW="42px" textAlign="center" m={0}>
              {Math.round(timeScale.zoom * 100)}%
            </Text>
            <Button
              size="xs" variant="secondary" className="tl-touch" aria-label="Zoom in" title="Zoom in"
              isDisabled={timeScale.zoom >= timeScale.maxZoom - 1e-6}
              onClick={() => viewport.zoomBy(1)}
            >
              <FiZoomIn size={13} />
            </Button>
            <Button size="xs" variant="secondary" className="tl-touch" gap={1} onClick={viewport.reset}>
              <FiRotateCcw size={12} /> Reset
            </Button>
          </div>
        )}
      </div>

      <div className="tl-toolbar">
        <div className="tl-group" role="group" aria-label="Show statuses">
          {STATUS_KEYS.map((status) => {
            const shown = !hidden.includes(status);
            return (
              <button
                key={status}
                type="button"
                className="tl-chip tl-touch"
                data-status={status}
                aria-pressed={shown}
                onClick={() => toggleStatus(status)}
              >
                {shown ? <StatusIcon status={status} /> : <FiEyeOff size={11} aria-hidden="true" />}
                <span>{PT_STATUS_LABELS[status]}</span>
              </button>
            );
          })}
        </div>
        <Text fontSize="xs" color="var(--color-text-muted)" m={0}>
          {gameCount} {gameCount === 1 ? 'game' : 'games'} · {items.length} {items.length === 1 ? 'session' : 'sessions'}
        </Text>
      </div>

      <div className={`tl-workspace${docked ? ' has-panel' : ''}`}>
        {/* The measured column: the rating graph below is always the same width. */}
        <div ref={viewport.containerRef} className="tl-area-main">
          {view === 'list' ? ledger : !timeScale || items.length === 0 ? (
            <EmptyState
              icon={<FiCalendar size={22} />}
              title="No sessions in this period."
              description={hidden.length > 0 ? 'Some statuses are hidden.' : undefined}
            />
          ) : (
            <SwimlaneChart
              key={rangeKey}
              items={items}
              viewport={viewport}
              today={today}
              selectedMonth={selectedMonth}
              onSelectMonth={selectMonth}
              activeGameId={activeGameId}
              onHighlight={setActiveGame}
              onOpenGame={onOpenGame}
            />
          )}
        </div>
        {docked && <div className="tl-area-panel">{ledger}</div>}
        <div className="tl-area-rating">{children}</div>
      </div>
    </>
  );
}
