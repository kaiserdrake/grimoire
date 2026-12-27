'use client';

// How a session looks on the timeline and in the period list.

import { FiPlay, FiCheck, FiPause, FiX } from 'react-icons/fi';
import { PT_STATUS_LABELS } from '@/constants/playthroughs';
import { coverSrc, fallbackToGenericCover } from '@/utils/cover';

// Status is carried by icon, text and border style, never by colour alone.
export const STATUS_ICONS = {
  playing:   FiPlay,
  completed: FiCheck,
  pend:      FiPause,
  dropped:   FiX,
};

export function StatusIcon({ status, size = 11 }) {
  const Icon = STATUS_ICONS[status];
  return <Icon size={size} aria-hidden="true" style={{ flexShrink: 0 }} />;
}

export function StatusBadge({ status }) {
  return (
    <span className="tl-badge" data-status={status}>
      <StatusIcon status={status} size={10} />
      {PT_STATUS_LABELS[status]}
    </span>
  );
}

export function SessionCover({ url }) {
  return (
    <img
      className="tl-cover"
      loading="lazy"
      decoding="async"
      draggable={false}
      src={coverSrc(url?.replace('t_cover_big', 't_cover_small'))}
      alt=""
      onError={fallbackToGenericCover}
    />
  );
}

const fmt = (date, withYear) => date.toLocaleDateString(
  undefined,
  { month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}) },
);

export function fmtSpan({ start, end, ongoing }, { year = false } = {}) {
  const withYear = year || start.getFullYear() !== end.getFullYear();
  if (ongoing) return `${fmt(start, withYear)} → ongoing`;
  if (start.getTime() === end.getTime()) return fmt(start, withYear);
  return `${fmt(start, withYear)} → ${fmt(end, withYear)}`;
}

// Pointer and keyboard-focus highlighting of every session of one game. Focus
// that the browser does not mark visible (a click, or focus moved by code)
// highlights nothing.
export function highlightProps(gameId, onHighlight) {
  return {
    onPointerEnter: (e) => { if (e.pointerType === 'mouse') onHighlight(gameId); },
    onPointerLeave: () => onHighlight(null),
    onFocus: (e) => { if (e.currentTarget.matches(':focus-visible')) onHighlight(gameId); },
    onBlur: () => onHighlight(null),
  };
}

export const highlightClass = (gameId, activeGameId) => {
  if (activeGameId === null) return '';
  return gameId === activeGameId ? ' is-related' : ' is-dimmed';
};
