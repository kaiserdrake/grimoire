'use client';

// "What was I playing?": the games active in each month.

import { Button, Text } from '@chakra-ui/react';
import { FiArrowUp, FiArrowDown, FiCalendar } from 'react-icons/fi';
import EmptyState from '@/components/EmptyState';
import { monthLabel } from './periods.mjs';
import { SessionCover, StatusBadge, fmtSpan, highlightProps, highlightClass } from './sessionDisplay';

const SORTS = [
  { key: 'played',  label: 'Played',   name: 'Sort by play date' },
  { key: 'release', label: 'Released', name: 'Sort by game release date' },
];

function SortButtons({ sortKey, sortDir, onSort }) {
  return (
    <div className="tl-group" role="group" aria-label="Sort the period list">
      {SORTS.map(({ key, label, name }) => {
        const active = sortKey === key;
        const direction = sortDir === 'asc' ? 'oldest first' : 'newest first';
        return (
          <Button
            key={key}
            size="xs"
            variant="secondary"
            className="tl-touch"
            aria-pressed={active}
            aria-label={active ? `${name}, ${direction}` : name}
            title={active ? `${name} (${direction})` : name}
            bg={active ? 'var(--color-accent-subtle)' : undefined}
            color={active ? 'var(--color-accent)' : 'var(--color-text-muted)'}
            borderColor={active ? 'var(--color-accent)' : undefined}
            onClick={() => onSort(key)}
            gap={1}
          >
            {label}
            {active && (sortDir === 'asc' ? <FiArrowUp size={11} /> : <FiArrowDown size={11} />)}
          </Button>
        );
      })}
    </div>
  );
}

export default function PeriodLedger({
  buckets, docked, selectedMonth, onClearMonth, sortKey, sortDir, onSort,
  activeGameId, onHighlight, onOpenGame,
}) {
  const visible = selectedMonth ? buckets.filter((b) => b.key === selectedMonth) : buckets;

  return (
    <section className={`tl-card tl-ledger${docked ? ' is-docked' : ''}`} aria-label="What was I playing?">
      <div className="tl-ledger-head">
        <Text as="h3" fontSize="xs" fontWeight="700" color="var(--color-text-primary)" m={0} aria-live="polite">
          {selectedMonth ? `Playing in ${monthLabel(selectedMonth)}` : 'What was I playing?'}
        </Text>
        {selectedMonth && (
          <Button size="xs" variant="secondary" className="tl-touch" onClick={onClearMonth}>Show all</Button>
        )}
        <SortButtons sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
      </div>

      <div className="tl-ledger-body">
        {visible.length === 0 ? (
          <EmptyState
            compact
            icon={<FiCalendar size={16} />}
            title={selectedMonth ? `No games played in ${monthLabel(selectedMonth)}.` : 'No sessions in this period.'}
          />
        ) : visible.map((bucket) => (
          <div key={bucket.key} className="tl-month-group">
            <div className="tl-month-head">
              <h4>{bucket.label}</h4>
              <span>{bucket.gameCount} {bucket.gameCount === 1 ? 'game' : 'games'}</span>
            </div>
            <ul className="tl-entries">
              {bucket.entries.map((entry) => {
                const { session, status, days } = entry;
                return (
                  <li key={session.id}>
                    <button
                      type="button"
                      className={`tl-entry${highlightClass(session.game_id, activeGameId)}`}
                      onClick={() => { onHighlight(null); onOpenGame(session.game_id); }}
                      {...highlightProps(session.game_id, onHighlight)}
                    >
                      <SessionCover url={session.cover_url} />
                      <span className="tl-entry-info">
                        <span className="tl-entry-title">{session.game_title}</span>
                        <span className="tl-entry-dates">{fmtSpan(entry)} · {days}d</span>
                        <span className="tl-entry-tags">
                          <StatusBadge status={status} />
                          {session.platform && <span className="tl-platform">{session.platform}</span>}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
