'use client';

import { useState, useEffect, useLayoutEffect, useCallback, useRef, useMemo } from 'react';
import { Box, HStack, VStack, Text, Button, useToast, Tooltip, Input } from '@chakra-ui/react';
import {
  FiArrowLeft, FiArrowRight, FiChevronDown, FiChevronUp, FiAward, FiStar,
  FiBarChart2, FiCalendar, FiBookOpen, FiX, FiRepeat, FiArrowUp, FiArrowDown,
} from 'react-icons/fi';
import useChartViewport, { LABEL_WIDTH } from './useChartViewport';
import {
  buildHeaderTicks,
  computeCoverLayout,
  parseDate,
  diffDays,
  startOfMonth,
  endOfMonth,
} from './timeScale.mjs';
import EmptyState from '@/components/EmptyState';
import Loading from '@/components/Loading';
import { interactiveProps } from '@/utils/a11y.mjs';
import SignInPrompt from '@/components/SignInPrompt';
import Navbar from '@/components/Navbar';
import { GameDetailModal } from '@/components/LazyModals';
import RecentDrawer from '@/components/RecentDrawer';
import { useAuth } from '@/context/AuthContext';
import { useTabState } from '@/context/TabStateContext';
import { api } from '@/utils/api';
import { coverSrc, fallbackToGenericCover } from '@/utils/cover';
import { SATISFACTION_SCALE, GANTT_STATUS_COLORS } from '@/constants/playthroughs';

// ── Color by playthrough status (unified tokens) ─────────────────────────────
function statusColor(status) {
  return GANTT_STATUS_COLORS[status] || GANTT_STATUS_COLORS.pend;
}

// ── Date helpers ──────────────────────────────────────────────────────────────
function addDays(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

function fmtMonthYear(date) {
  return date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}

function fmtDay(date) {
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// ── Build Gantt rows grouped by game ─────────────────────────────────────────
function buildGanttRows(sessions, rangeStart, rangeEnd, timeScale, sortKey = 'date', sortDir = 'asc') {
  const byGame = new Map();
  for (const s of sessions) {
    const start = parseDate(s.start_date);
    const today = new Date();
    const end   = s.end_date ? parseDate(s.end_date) : today;

    if (end < rangeStart || start > rangeEnd) continue;

    if (!byGame.has(s.game_id)) {
      byGame.set(s.game_id, {
        game_id:    s.game_id,
        game_title: s.game_title,
        cover_url:  s.cover_url,
        releases:   s.game_releases,
        bars:       [],
      });
    }

    const clampedStart = start < rangeStart ? rangeStart : start;
    const clampedEnd   = end   > rangeEnd   ? rangeEnd   : end;

    const leftPx  = timeScale.dateToPx(clampedStart);
    const rightPx = timeScale.dateEndToPx(clampedEnd);
    const widthPx = Math.max(MIN_BAR_W, rightPx - leftPx);

    byGame.get(s.game_id).bars.push({
      leftPx,
      widthPx,
      startDate: start,
      endDate:   s.end_date ? parseDate(s.end_date) : new Date(),
      rawSession: s,
    });
  }

  const rows = [...byGame.values()];
  rows.sort((a, b) => {
    let cmp = 0;
    if (sortKey === 'date') {
      const aDate = a.releases?.find(r => r.date)?.date ?? '';
      const bDate = b.releases?.find(r => r.date)?.date ?? '';
      cmp = aDate.localeCompare(bDate);
    } else if (sortKey === 'playthrough') {
      const aMin = Math.min(...a.bars.map(bar => bar.startDate.getTime()));
      const bMin = Math.min(...b.bars.map(bar => bar.startDate.getTime()));
      cmp = aMin - bMin;
    }
    return sortDir === 'asc' ? cmp : -cmp;
  });

  return rows;
}

// ── Shared Timeline Header + Gridlines + Break Columns ───────────────────────
function TimelineHeader({ timeScale, ticks }) {
  return (
    <div style={{ display: 'flex', width: `${timeScale.innerWidth}px` }}>
      {/* Sticky corner matching the frozen left label column */}
      <div
        style={{
          width: `${LABEL_WIDTH}px`,
          flexShrink: 0,
          position: 'sticky',
          left: 0,
          zIndex: 20,
          background: 'var(--color-bg-subtle)',
          borderRight: '1px solid var(--color-border-subtle)',
        }}
      />
      <div
        style={{
          width: `${timeScale.trackWidth}px`,
          flexShrink: 0,
          position: 'relative',
          height: `${ticks.headerHeight + 10}px`,
          padding: '6px 0 4px',
        }}
      >
        {ticks.showYears && ticks.yearTicks.map((t, i) => (
          <span
            key={`y-${i}`}
            style={{
              position: 'absolute',
              left: `${t.x}px`,
              top: '6px',
              fontSize: '0.65rem',
              fontWeight: 700,
              color: 'var(--color-text-muted)',
              whiteSpace: 'nowrap',
              userSelect: 'none',
            }}
          >
            {t.label}
          </span>
        ))}
        {ticks.showMonths && ticks.monthTicks.map((t, i) => (
          <span
            key={`m-${i}`}
            style={{
              position: 'absolute',
              left: `${t.x}px`,
              top: ticks.showYears ? '22px' : '6px',
              fontSize: '0.65rem',
              color: 'var(--color-text-muted)',
              whiteSpace: 'nowrap',
              userSelect: 'none',
            }}
          >
            {t.label}
          </span>
        ))}
        {timeScale.breaks.map((b, i) => (
          <Tooltip
            key={`brk-${i}`}
            label={`${b.count} empty years (${b.fromYear}–${b.toYear})`}
            hasArrow
            placement="top"
            openDelay={150}
          >
            <div
              style={{
                position: 'absolute',
                left: `${b.x}px`,
                width: `${b.width}px`,
                top: 0,
                bottom: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'var(--color-bg-page)',
                borderLeft: '1px dashed var(--color-border)',
                borderRight: '1px dashed var(--color-border)',
                fontSize: '0.58rem',
                fontWeight: 700,
                lineHeight: 1.1,
                color: 'var(--color-text-muted)',
                userSelect: 'none',
                cursor: 'default',
                zIndex: 5,
              }}
            >
              <span>//</span>
              <span>{b.count}y</span>
            </div>
          </Tooltip>
        ))}
      </div>
    </div>
  );
}

function YearGridlines({ yearLines }) {
  return yearLines.map((x, i) => (
    <div
      key={`yl-${i}`}
      style={{
        position: 'absolute',
        left: `${x}px`,
        top: 0,
        bottom: 0,
        width: '1px',
        background: 'var(--color-border-subtle)',
        pointerEvents: 'none',
      }}
    />
  ));
}

function BreakColumns({ breaks }) {
  return breaks.map((b, i) => (
    <div
      key={`bc-${i}`}
      style={{
        position: 'absolute',
        left: `${b.x}px`,
        width: `${b.width}px`,
        top: 0,
        bottom: 0,
        backgroundColor: 'var(--color-bg-page)',
        backgroundImage: `repeating-linear-gradient(
          -45deg,
          transparent,
          transparent 5px,
          var(--color-border-subtle) 5px,
          var(--color-border-subtle) 6px
        )`,
        borderLeft: '1px dashed var(--color-border)',
        borderRight: '1px dashed var(--color-border)',
        pointerEvents: 'none',
        zIndex: 2,
      }}
    />
  ));
}

// ── Gantt Chart ───────────────────────────────────────────────────────────────
const ROW_HEIGHT   = 40;
const MIN_BAR_W    = 6;

function GanttChart({ sessions, rangeStart, rangeEnd, onBarClick, onGameClick, sortKey, sortDir, viewport }) {
  const { timeScale, innerWidth, attachWheel, registerScroller, unregisterScroller, setScrollLeft, gutter, setGutter } = viewport;
  const rows   = useMemo(
    () => (timeScale ? buildGanttRows(sessions, rangeStart, rangeEnd, timeScale, sortKey, sortDir) : []),
    [sessions, rangeStart, rangeEnd, timeScale, sortKey, sortDir]
  );
  const ticks  = useMemo(() => (timeScale ? buildHeaderTicks(timeScale) : null), [timeScale]);
  const todayX = timeScale ? timeScale.todayPx() : null;

  const headerRef  = useRef(null);
  const bodyRef    = useRef(null);
  const outerRef   = useRef(null);

  const dragRef = useRef({ dragging: false, startX: 0, startScrollLeft: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const handleMouseDown = useCallback((e) => {
    if (e.button !== 0) return;
    dragRef.current = { dragging: true, startX: e.clientX, startScrollLeft: bodyRef.current?.scrollLeft ?? 0 };
    setIsDragging(true);
  }, []);

  useEffect(() => {
    const onMove = (e) => {
      if (!dragRef.current.dragging) return;
      const dx = e.clientX - dragRef.current.startX;
      setScrollLeft(dragRef.current.startScrollLeft - dx);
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

  const hasRows = rows.length > 0;

  useLayoutEffect(() => {
    const b = bodyRef.current;
    setGutter(b ? b.offsetWidth - b.clientWidth : 0);
  }, [rows.length, setGutter]);

  // Register header + body with the shared viewport so scroll stays in sync.
  useEffect(() => {
    const h = headerRef.current, b = bodyRef.current;
    if (h) registerScroller(h);
    if (b) registerScroller(b);
    return () => { if (h) unregisterScroller(h); if (b) unregisterScroller(b); };
  }, [hasRows, registerScroller, unregisterScroller]);

  const onScrollerScroll = (e) => setScrollLeft(e.currentTarget.scrollLeft, e.currentTarget);

  useEffect(() => attachWheel(outerRef.current, bodyRef.current), [attachWheel, hasRows]);

  if (!timeScale || !ticks || rows.length === 0) {
    return (
      <EmptyState
        icon={<FiCalendar size={22} />}
        title="No sessions in this period."
      />
    );
  }

  return (
    <Box ref={outerRef} border="1px solid var(--color-border)" borderRadius="8px" overflow="hidden" bg="var(--color-bg-surface)">
      {/* ── Header: sticky label spacer + tick area ── */}
      <div
        ref={headerRef}
        onScroll={onScrollerScroll}
        style={{
          overflowX: 'auto',
          overflowY: 'hidden',
          scrollbarWidth: 'thin',
          scrollbarColor: 'var(--color-border) transparent',
          borderBottom: '1px solid var(--color-border-subtle)',
          borderRight: `${gutter}px solid var(--color-bg-subtle)`,
          background: 'var(--color-bg-subtle)',
        }}
      >
        <TimelineHeader timeScale={timeScale} ticks={ticks} />
      </div>

      {/* ── Body: rows + bars ── */}
      <div
        ref={bodyRef}
        onScroll={onScrollerScroll}
        onMouseDown={handleMouseDown}
        style={{
          overflowX: 'auto',
          overflowY: 'auto',
          maxHeight: '480px',
          overscrollBehaviorY: 'contain',
          scrollbarWidth: 'thin',
          scrollbarColor: 'var(--color-border) transparent',
          cursor: isDragging ? 'grabbing' : 'grab',
          userSelect: isDragging ? 'none' : 'auto',
        }}
      >
        <div style={{ width: `${innerWidth}px` }}>
          {rows.map((row) => (
            <div key={row.game_id} style={{
              display: 'flex', alignItems: 'center',
              height: `${ROW_HEIGHT}px`,
              borderBottom: '1px solid var(--color-border-subtle)',
            }}>
              {/* Frozen game label */}
              <div
                style={{
                  width: `${LABEL_WIDTH}px`, flexShrink: 0, paddingLeft: '10px', paddingRight: '12px',
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-accent)',
                  cursor: 'pointer', transition: 'opacity 0.12s',
                  position: 'sticky', left: 0,
                  background: 'var(--color-bg-surface)',
                  borderRight: '1px solid var(--color-border-subtle)',
                  height: '100%', display: 'flex', alignItems: 'center',
                  zIndex: 10,
                }}
                {...interactiveProps(() => onGameClick(row), { label: `Open ${row.game_title}` })}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {row.game_title}
                </span>
              </div>

              {/* Bar track */}
              <div style={{
                width: `${timeScale.trackWidth}px`, flexShrink: 0, position: 'relative',
                height: `${ROW_HEIGHT - 12}px`,
                background: 'var(--color-bg-subtle)',
              }}>
                <YearGridlines yearLines={ticks.yearLines} />
                <BreakColumns breaks={timeScale.breaks} />

                {todayX !== null && (
                  <div style={{
                    position: 'absolute', left: `${todayX}px`,
                    top: '-4px', bottom: '-4px', width: '2px',
                    background: 'var(--color-accent)', opacity: 0.7,
                    zIndex: 8, pointerEvents: 'none',
                  }} />
                )}

                {row.bars.map((bar, bi) => {
                  const col       = statusColor(bar.rawSession.status);
                  const isOngoing = !bar.rawSession.end_date;
                  const label     = isOngoing
                    ? `${fmtDay(bar.startDate)} → ongoing`
                    : `${fmtDay(bar.startDate)} → ${fmtDay(bar.endDate)}`;

                  return (
                    <Tooltip key={bi} label={label} hasArrow placement="top" openDelay={200}>
                      <div
                        {...interactiveProps(() => onBarClick(bar.rawSession), { label: `${row.game_title}: ${label}` })}
                        style={{
                          position: 'absolute',
                          left: `${bar.leftPx}px`,
                          width: `${bar.widthPx}px`,
                          top: '4px', bottom: '4px',
                          background: col.border,
                          border: `1px solid ${col.border}`,
                          borderRadius: '3px',
                          cursor: 'pointer',
                          transition: 'opacity 0.12s',
                          boxSizing: 'border-box',
                          zIndex: 4,
                          ...(isOngoing ? {
                            backgroundImage: `repeating-linear-gradient(
                              -45deg, transparent, transparent 4px,
                              rgba(255,255,255,0.25) 4px, rgba(255,255,255,0.25) 8px
                            )`,
                          } : {}),
                        }}
                      />
                    </Tooltip>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </Box>
  );
}

// ── Stats Panel helpers ───────────────────────────────────────────────────────

const PIE_COLORS = [
  '#6aaae8', '#5bbfa3', '#e8a030', '#9e9e9e', '#b088e8',
  '#e8806a', '#88c05a', '#e8c46a', '#6ac4e8', '#c46ae8',
  '#e86aaa', '#6ae8b0', '#aae86a', '#e8e86a', '#6a8ae8',
];

function buildPieSlices(data) {
  const total = data.reduce((s, d) => s + d.value, 0);
  if (total === 0) return [];
  let cumAngle = -Math.PI / 2;
  return data.map((d, i) => {
    const angle = (d.value / total) * 2 * Math.PI;
    const start = cumAngle;
    const end   = cumAngle + angle;
    cumAngle    = end;
    const r = 80, cx = 100, cy = 100;
    const x1 = cx + r * Math.cos(start), y1 = cy + r * Math.sin(start);
    const x2 = cx + r * Math.cos(end),   y2 = cy + r * Math.sin(end);
    const largeArc = angle > Math.PI ? 1 : 0;
    const path = angle >= 2 * Math.PI - 0.001
      ? `M ${cx} ${cy} m -${r} 0 a ${r} ${r} 0 1 1 ${2 * r} 0 a ${r} ${r} 0 1 1 -${2 * r} 0`
      : `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
    return {
      path, color: PIE_COLORS[i % PIE_COLORS.length],
      label: d.label, value: d.value,
      pct: Math.round((d.value / total) * 100),
    };
  });
}

function PieChart({ data, title }) {
  const [hovered, setHovered] = useState(null);
  const slices = buildPieSlices(data);

  if (data.length === 0) {
    return (
      <Box>
        <Text fontSize="xs" fontWeight="700" color="var(--color-text-secondary)" mb={1}>{title}</Text>
        <Text fontSize="xs" color="var(--color-text-muted)" fontStyle="italic">No data</Text>
      </Box>
    );
  }

  return (
    <Box>
      <Text fontSize="xs" fontWeight="700" color="var(--color-text-secondary)" mb={1}>{title}</Text>
      {/* Pie + legend stacked vertically so each chart is self-contained in its grid cell */}
      <Box>
        <svg width="140" height="140" viewBox="0 0 200 200" style={{ display: 'block', marginBottom: '6px' }}>
          {slices.map((s, i) => (
            <path
              key={i} d={s.path} fill={s.color}
              opacity={hovered === null || hovered === i ? 1 : 0.4}
              style={{ cursor: 'pointer', transition: 'opacity 0.15s' }}
              onMouseEnter={() => setHovered(i)}
              onMouseLeave={() => setHovered(null)}
            />
          ))}
        </svg>
        <div style={{
          display: 'flex', flexDirection: 'column', gap: '2px',
          maxHeight: `${7 * 18}px`, overflowY: 'auto',
          scrollbarWidth: 'thin',
          scrollbarColor: 'var(--color-border) transparent',
        }}>
          {slices.map((s, i) => (
            <div
              key={i}
              style={{
                display: 'flex', alignItems: 'center', gap: '5px',
                opacity: hovered === null || hovered === i ? 1 : 0.4,
                transition: 'opacity 0.15s', cursor: 'default',
                lineHeight: '1.2',
              }}
              onMouseEnter={() => setHovered(i)}
              onMouseLeave={() => setHovered(null)}
            >
              <div style={{
                width: '7px', height: '7px', borderRadius: '1px',
                background: s.color, flexShrink: 0, marginTop: '1px',
              }} />
              <span style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {s.label}{' '}
                <span style={{ color: 'var(--color-text-secondary)', fontWeight: 600 }}>{s.pct}%</span>
                <span style={{ fontSize: '0.65rem' }}> ({s.value})</span>
              </span>
            </div>
          ))}
        </div>
      </Box>
    </Box>
  );
}

// ── Top 20 List ───────────────────────────────────────────────────────────────

const SETTINGS_KEY = 'top20_games';

function Top20List({ games, onOpenGame }) {
  const [entries,     setEntries]     = useState(null); // null = loading
  const [editingId,   setEditingId]   = useState(null);
  const [draft,       setDraft]       = useState('');
  const [saving,      setSaving]      = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch,  setShowSearch]  = useState(false);
  const searchRef = useRef(null);
  const toast = useToast();

  useEffect(() => {
    api.settings.get(SETTINGS_KEY)
      .then(val => setEntries(Array.isArray(val) ? val : []))
      .catch(() => setEntries([]));
  }, []);

  // Close search dropdown on outside click
  useEffect(() => {
    if (!showSearch) return;
    const handler = (e) => {
      if (searchRef.current && !searchRef.current.contains(e.target)) {
        setShowSearch(false);
        setSearchQuery('');
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showSearch]);

  const persist = async (next) => {
    setSaving(true);
    try {
      await api.settings.set(SETTINGS_KEY, next);
      setEntries(next);
    } catch {
      toast({ title: 'Failed to save', status: 'error', duration: 2000 });
    } finally {
      setSaving(false);
    }
  };

  const moveUp = (i) => {
    if (i === 0) return;
    const next = [...entries];
    [next[i - 1], next[i]] = [next[i], next[i - 1]];
    persist(next);
  };

  const moveDown = (i) => {
    if (i === entries.length - 1) return;
    const next = [...entries];
    [next[i], next[i + 1]] = [next[i + 1], next[i]];
    persist(next);
  };

  const remove = (i) => persist(entries.filter((_, idx) => idx !== i));

  const commitEdit = (i) => {
    if (!draft.trim()) { setEditingId(null); return; }
    const next = [...entries];
    next[i] = draft.trim();
    setEditingId(null);
    persist(next);
  };

  const addFromSearch = (title) => {
    if (entries.length >= 20) return;
    setShowSearch(false);
    setSearchQuery('');
    persist([...entries, title]);
  };

  // Suggestions: user's library filtered by query, excluding already-listed titles
  const suggestions = searchQuery.trim().length > 0
    ? (games || [])
        .filter(g =>
          g.title.toLowerCase().includes(searchQuery.toLowerCase()) &&
          !entries.includes(g.title)
        )
        .slice(0, 8)
    : [];

  if (entries === null) {
    return <Loading compact size="xs" py={2} />;
  }

  return (
    <Box>
      <HStack mb={1.5} justify="space-between">
        <HStack spacing={1.5} color="var(--color-gold)">
          <FiAward size={13} />
          <Text fontSize="xs" fontWeight="700" color="var(--color-text-secondary)">
            Top 20 Games of All Time
          </Text>
        </HStack>
        {entries.length < 20 && (
          <Button
            size="xs" variant="ghost" p={0} h="16px" minW="auto"
            fontSize="xs"
            color="var(--color-text-muted)"
            _hover={{ color: 'var(--color-accent)' }}
            isDisabled={saving}
            onClick={() => {
              setShowSearch(true);
              setTimeout(() => document.getElementById('top20-search')?.focus(), 50);
            }}
          >
            + Add
          </Button>
        )}
      </HStack>

      {/* Search input + dropdown */}
      {showSearch && (
        <Box ref={searchRef} position="relative" mb={2}>
          <Input
            id="top20-search"
            autoFocus
            size="xs"
            placeholder="Search your games…"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Escape') { setShowSearch(false); setSearchQuery(''); }
            }}
            style={{
              fontSize: '0.75rem',
              background: 'var(--color-bg-page)',
              border: '1px solid var(--color-accent)',
              borderRadius: '4px',
              color: 'var(--color-text-primary)',
            }}
          />
          {(suggestions.length > 0 || searchQuery.trim().length > 0) && (
            <Box
              position="absolute" top="100%" left={0} right={0} zIndex={50}
              bg="var(--color-bg-surface)"
              border="1px solid var(--color-border)"
              borderRadius="4px"
              boxShadow="0 4px 12px rgba(0,0,0,0.15)"
              mt="2px" maxH="200px" overflowY="auto"
            >
              {suggestions.length > 0 ? suggestions.map((g) => (
                <Box
                  key={g.id}
                  px={2} py={1.5}
                  cursor="pointer"
                  _hover={{ bg: 'var(--color-bg-hover)' }}
                  onMouseDown={() => addFromSearch(g.title)}
                >
                  <HStack spacing={2}>
                    <img
                      loading="lazy" decoding="async"
                      src={coverSrc(g.cover_url?.replace('t_cover_big', 't_thumb'))}
                      alt=""
                      onError={fallbackToGenericCover}
                      style={{ width: '18px', height: '24px', objectFit: 'cover', borderRadius: '2px', flexShrink: 0 }}
                    />
                    <Text fontSize="xs" color="var(--color-text-primary)" noOfLines={1}>{g.title}</Text>
                  </HStack>
                </Box>
              )) : (
                <Box px={2} py={1.5}>
                  <Text fontSize="xs" color="var(--color-text-muted)" fontStyle="italic">No matches in your library</Text>
                </Box>
              )}
            </Box>
          )}
        </Box>
      )}

      {entries.length === 0 && !showSearch && (
        <Text fontSize="xs" color="var(--color-text-muted)" fontStyle="italic">
          No entries yet. Click + Add to build your list.
        </Text>
      )}

      <VStack spacing={0} align="stretch">
        {entries.map((entry, i) => (
          <HStack
            key={i} spacing={1.5} py="2px"
            borderBottom="1px solid var(--color-border-subtle)"
            _hover={{ bg: 'var(--color-bg-hover)' }}
            px={1} borderRadius="sm"
          >
            <Text
              fontSize="xs" fontWeight="700"
              color={i < 3 ? 'var(--color-gold)' : 'var(--color-text-muted)'}
              w="20px" textAlign="right" flexShrink={0}
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {i + 1}.
            </Text>

            {editingId === i ? (
              <Input
                autoFocus size="xs" value={draft}
                onChange={e => setDraft(e.target.value)}
                onBlur={() => commitEdit(i)}
                onKeyDown={e => {
                  if (e.key === 'Enter') commitEdit(i);
                  if (e.key === 'Escape') setEditingId(null);
                }}
                style={{
                  flex: 1, fontSize: '0.72rem', padding: '1px 4px',
                  background: 'var(--color-bg-page)',
                  border: '1px solid var(--color-accent)',
                  borderRadius: '3px',
                  color: 'var(--color-text-primary)',
                }}
              />
            ) : (
              <Text
                fontSize="xs" flex={1}
                color={entry ? 'var(--color-text-primary)' : 'var(--color-text-muted)'}
                fontStyle={entry ? 'normal' : 'italic'}
                cursor={entry ? 'pointer' : 'default'} noOfLines={1}
                {...(entry ? interactiveProps(() => {
                  const match = games?.find(g => g.title === entry);
                  if (match && onOpenGame) onOpenGame(match.id);
                }, { label: `Open ${entry}` }) : {})}
                onDoubleClick={() => { setEditingId(i); setDraft(entry); }}
                _hover={{ color: entry ? 'var(--color-accent)' : undefined }}
                title={entry ? 'Click to open · Double-click to rename' : undefined}
              >
                {entry || 'Click to set title…'}
              </Text>
            )}

            <HStack spacing={0.5} flexShrink={0}>
              <Button
                className="top20-action-btn"
                size="xs" variant="ghost" p={0} h="22px" minW="22px"
                aria-label={`Move ${entry || 'item'} up`}
                color="var(--color-text-muted)" _hover={{ color: 'var(--color-text-primary)', bg: 'var(--color-bg-hover)' }}
                isDisabled={i === 0 || saving}
                onClick={() => moveUp(i)}
              ><FiChevronUp size={12} /></Button>
              <Button
                className="top20-action-btn"
                size="xs" variant="ghost" p={0} h="22px" minW="22px"
                aria-label={`Move ${entry || 'item'} down`}
                color="var(--color-text-muted)" _hover={{ color: 'var(--color-text-primary)', bg: 'var(--color-bg-hover)' }}
                isDisabled={i === entries.length - 1 || saving}
                onClick={() => moveDown(i)}
              ><FiChevronDown size={12} /></Button>
              <Button
                className="top20-action-btn"
                size="xs" variant="ghost" p={0} h="22px" minW="22px"
                aria-label={`Remove ${entry || 'item'}`}
                color="var(--color-text-muted)" _hover={{ color: 'var(--color-danger)', bg: 'var(--color-bg-hover)' }}
                isDisabled={saving}
                onClick={() => remove(i)}
              ><FiX size={12} /></Button>
            </HStack>
          </HStack>
        ))}
      </VStack>
    </Box>
  );
}

// ── Stats Panel ───────────────────────────────────────────────────────────────

function StatsPanel({ sessions, games, onOpenGame }) {
  const [open, setOpen] = useState(false);

  const genreData = (() => {
    const counts = {};
    for (const g of games) {
      for (const genre of (g.genres || [])) {
        counts[genre] = (counts[genre] || 0) + 1;
      }
    }
    return Object.entries(counts).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  })();

  const playedGameIds = new Set(sessions.map(s => s.game_id));

  const playedGenreData = (() => {
    const counts = {};
    for (const g of games) {
      if (!playedGameIds.has(g.id)) continue;
      const genres = g.genres || [];
      if (genres.length === 0) counts['Unknown'] = (counts['Unknown'] || 0) + 1;
      for (const genre of genres) counts[genre] = (counts[genre] || 0) + 1;
    }
    return Object.entries(counts).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  })();

  const platformData = (() => {
    const counts = {};
    for (const s of sessions) {
      const p = s.platform || 'Unknown';
      counts[p] = (counts[p] || 0) + 1;
    }
    return Object.entries(counts).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  })();

  // Count distinct games that had at least one session starting in each calendar year
  const gamesPerYearData = (() => {
    // Map year → Set of game_ids
    const byYear = {};
    for (const s of sessions) {
      const year = s.start_date?.slice(0, 4);
      if (!year) continue;
      if (!byYear[year]) byYear[year] = new Set();
      byYear[year].add(s.game_id);
    }
    return Object.entries(byYear)
      .map(([label, ids]) => ({ label, value: ids.size }))
      .sort((a, b) => b.label.localeCompare(a.label)); // latest year first
  })();

  const totalGames        = games.length;
  const totalPlayed       = playedGameIds.size;
  const totalPlaythroughs = games.reduce((s, g) => s + (g.playthroughs?.length || 0), 0);

  return (
    <Box mb={4} border="1px solid var(--color-border)" borderRadius="8px" overflow="hidden">

      {/* ── Compact header toggle ── */}
      <HStack
        px={3} py={1.5}
        justify="space-between"
        cursor="pointer"
        bg="var(--color-bg-subtle)"
        _hover={{ bg: 'var(--color-bg-hover)' }}
        aria-expanded={open}
        {...interactiveProps(() => setOpen(v => !v))}
        userSelect="none"
      >
        <HStack spacing={3}>
          <HStack spacing={1.5} color="var(--color-accent)">
            <FiBarChart2 size={13} />
            <Text fontSize="xs" fontWeight="700" color="var(--color-text-primary)">All-time Statistics</Text>
          </HStack>
          <HStack spacing={1.5}>
            <Text fontSize="xs" color="var(--color-text-muted)">{totalGames} games</Text>
            <Text fontSize="xs" color="var(--color-text-muted)">·</Text>
            <Text fontSize="xs" color="var(--color-text-muted)">{totalPlayed} played</Text>
            <Text fontSize="xs" color="var(--color-text-muted)">·</Text>
            <Text fontSize="xs" color="var(--color-text-muted)">{totalPlaythroughs} playthroughs</Text>
          </HStack>
        </HStack>
        <Box color="var(--color-text-muted)" display="inline-flex">
          {open ? <FiChevronUp size={13} /> : <FiChevronDown size={13} />}
        </Box>
      </HStack>

      {/* ── Collapsible body ── */}
      {open && (
        <Box px={3} py={3} bg="var(--color-bg-surface)">
          {/*
            Two-column layout on md+:
              col 1 (left)  — summary numbers + pie charts
              col 2 (right) — Top 20 list
          */}
          <Box
            display="grid"
            gridTemplateColumns={{ base: '1fr', md: '3fr 2fr' }}
            gap={4}
            alignItems="flex-start"
          >
            {/* ── Left: summary + charts ── */}
            <Box>
              {/* Compact summary row */}
              <HStack spacing={5} mb={3} flexWrap="wrap">
                {[
                  { label: 'Total Games',  value: totalGames },
                  { label: 'Games Played', value: totalPlayed },
                  { label: 'Playthroughs', value: totalPlaythroughs },
                ].map(stat => (
                  <Box key={stat.label}>
                    <Text fontSize="md" fontWeight="800" color="var(--color-accent)" lineHeight="1.1">
                      {stat.value}
                    </Text>
                    <Text fontSize="xs" color="var(--color-text-muted)">{stat.label}</Text>
                  </Box>
                ))}
              </HStack>

              {/* Pie charts — 2 per row */}
              <Box
                display="grid"
                gridTemplateColumns="1fr 1fr"
                gap={3}
              >
                <PieChart data={genreData}       title="Genres in Library" />
                <PieChart data={playedGenreData} title="Genres Played" />
                <PieChart data={platformData}    title="Sessions per Platform" />
                <PieChart data={gamesPerYearData} title="Games Played per Year" />
              </Box>
            </Box>

            {/* ── Right: Top 20 ── */}
            <Box
              border="1px solid var(--color-border-subtle)"
              borderRadius="6px"
              p={2}
              bg="var(--color-bg-subtle)"
            >
              <Top20List games={games} onOpenGame={onOpenGame} />
            </Box>
          </Box>
        </Box>
      )}
    </Box>
  );
}

// ── Range Stats Panel ───────────────────────────────────────────────────────
// Statistics that follow the time-range selected for the Gantt chart below.
// A session is counted if it overlaps the selected range (same rule the Gantt uses).

function sessionOverlapsRange(s, rangeStart, rangeEnd) {
  const start = parseDate(s.start_date);
  if (!start) return false;
  const end = s.end_date ? parseDate(s.end_date) : new Date();
  return end >= rangeStart && start <= rangeEnd;
}

function RangeStatsPanel({ sessions, games, rangeStart, rangeEnd, title }) {
  const [open, setOpen] = useState(false);
  const rangeSessions = sessions.filter(s => sessionOverlapsRange(s, rangeStart, rangeEnd));
  const rangeGameIds  = new Set(rangeSessions.map(s => s.game_id));

  const gamesPlayedCount  = rangeGameIds.size;
  const playthroughsCount = rangeSessions.length;
  const completedCount    = rangeSessions.filter(s => s.status === 'completed').length;

  // "New to Me": games whose first-ever session start falls inside the selected range.
  const newGamesCount = (() => {
    const firstStart = {};
    for (const s of sessions) {
      const start = parseDate(s.start_date);
      if (!start) continue;
      if (!firstStart[s.game_id] || start < firstStart[s.game_id]) firstStart[s.game_id] = start;
    }
    return [...rangeGameIds].filter(id => {
      const fs = firstStart[id];
      return fs && fs >= rangeStart && fs <= rangeEnd;
    }).length;
  })();

  const gamesData = (() => {
    const counts = {};
    for (const s of rangeSessions) counts[s.game_title] = (counts[s.game_title] || 0) + 1;
    const entries = Object.entries(counts).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
    if (entries.length > 10) {
      const othersVal = entries.slice(9).reduce((s, d) => s + d.value, 0);
      return [...entries.slice(0, 9), { label: 'Others', value: othersVal }];
    }
    return entries;
  })();

  const genreData = (() => {
    const counts = {};
    for (const g of games) {
      if (!rangeGameIds.has(g.id)) continue;
      const genres = g.genres || [];
      if (genres.length === 0) counts['Unknown'] = (counts['Unknown'] || 0) + 1;
      for (const genre of genres) counts[genre] = (counts[genre] || 0) + 1;
    }
    return Object.entries(counts).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  })();

  const platformData = (() => {
    const counts = {};
    for (const s of rangeSessions) {
      const p = s.platform || 'Unknown';
      counts[p] = (counts[p] || 0) + 1;
    }
    return Object.entries(counts).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  })();

  const statusData = (() => {
    const counts = {};
    for (const s of rangeSessions) {
      const label = s.status === 'pend' ? 'Pended'
        : s.status ? s.status.charAt(0).toUpperCase() + s.status.slice(1)
        : 'Unknown';
      counts[label] = (counts[label] || 0) + 1;
    }
    return Object.entries(counts).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  })();

  return (
    <Box mb={4} border="1px solid var(--color-border)" borderRadius="8px" overflow="hidden">
      <HStack
        px={3} py={1.5}
        justify="space-between"
        cursor="pointer"
        bg="var(--color-bg-subtle)"
        _hover={{ bg: 'var(--color-bg-hover)' }}
        aria-expanded={open}
        {...interactiveProps(() => setOpen(v => !v))}
        userSelect="none"
      >
        <HStack spacing={3}>
          <HStack spacing={1.5} color="var(--color-accent)">
            <FiCalendar size={13} />
            <Text fontSize="xs" fontWeight="700" color="var(--color-text-primary)">{title}</Text>
          </HStack>
          <HStack spacing={1.5}>
            <Text fontSize="xs" color="var(--color-text-muted)">{gamesPlayedCount} games</Text>
            <Text fontSize="xs" color="var(--color-text-muted)">·</Text>
            <Text fontSize="xs" color="var(--color-text-muted)">{playthroughsCount} playthroughs</Text>
            <Text fontSize="xs" color="var(--color-text-muted)">·</Text>
            <Text fontSize="xs" color="var(--color-text-muted)">{completedCount} completed</Text>
          </HStack>
        </HStack>
        <Box color="var(--color-text-muted)" display="inline-flex">
          {open ? <FiChevronUp size={13} /> : <FiChevronDown size={13} />}
        </Box>
      </HStack>

      {open && (
      <Box px={3} py={3} bg="var(--color-bg-surface)">
        <HStack spacing={5} mb={4} flexWrap="wrap">
          {[
            { label: 'Games Played', value: gamesPlayedCount },
            { label: 'Playthroughs', value: playthroughsCount },
            { label: 'Completed',    value: completedCount },
            { label: 'New to Me',    value: newGamesCount },
          ].map(stat => (
            <Box key={stat.label}>
              <Text fontSize="md" fontWeight="800" color="var(--color-accent)" lineHeight="1.1">{stat.value}</Text>
              <Text fontSize="xs" color="var(--color-text-muted)">{stat.label}</Text>
            </Box>
          ))}
        </HStack>

        <Box display="grid" gridTemplateColumns={{ base: '1fr 1fr', xl: '1fr 1fr 1fr 1fr' }} gap={4} mb={5}>
          <PieChart data={gamesData}    title="Games Played" />
          <PieChart data={genreData}    title="Genres Played" />
          <PieChart data={platformData} title="Platforms" />
          <PieChart data={statusData}   title="Status Breakdown" />
        </Box>
      </Box>
      )}
    </Box>
  );
}

// Human-readable title for the selected range preset.
function rangeStatsTitle(preset, statsYear) {
  switch (preset) {
    case '3m':   return 'Last 3 Months';
    case '6m':   return 'Last 6 Months';
    case 'year': return `Year by Year (${statsYear})`;
    case 'all':  return 'All Time';
    default:     return 'Selected Range';
  }
}

// ── Range presets ─────────────────────────────────────────────────────────────
function getRangeForPreset(preset, refDate) {
  const today = refDate || new Date();
  if (preset === '3m') {
    const start = new Date(today.getFullYear(), today.getMonth() - 2, 1);
    const end   = endOfMonth(today);
    return { start, end };
  }
  if (preset === '6m') {
    const start = new Date(today.getFullYear(), today.getMonth() - 5, 1);
    const end   = endOfMonth(today);
    return { start, end };
  }
  if (preset === 'year') {
    const start = new Date(today.getFullYear(), 0, 1);
    const end   = new Date(today.getFullYear(), 11, 31);
    return { start, end };
  }
  if (preset === 'all') return null;
  return null;
}

// ── Personal Rating graph ──────────────────────────────────────────────────────
// A scatter of playthroughs: X = time (shares the gantt's range), Y = personal
// satisfaction (continuous 1–5). Each point is a circular game cover that can be
// dragged vertically to set its rating; a click (no drag) opens the game.

const RATING_PLOT_H = 220;   // plot area height in px
const RATING_INSET  = 34;    // vertical padding so edge circles + drag arrows aren't clipped
const RATING_CIRCLE = 30;    // cover diameter in px
const RATING_MIN = SATISFACTION_SCALE[0].value;                         // 1
const RATING_MAX = SATISFACTION_SCALE[SATISFACTION_SCALE.length - 1].value; // 5

const RATING_USABLE_TOP    = RATING_INSET;
const RATING_USABLE_BOTTOM = RATING_PLOT_H - RATING_INSET;

// Hides the horizontal scrollbar on the rating body (mirrors the gantt body)
const RATING_BODY_STYLE = (
  <style>{`.rating-body::-webkit-scrollbar { display: none; }`}</style>
);

function ratingToY(r) {
  const t = (r - RATING_MIN) / (RATING_MAX - RATING_MIN);
  return RATING_USABLE_BOTTOM - t * (RATING_USABLE_BOTTOM - RATING_USABLE_TOP);
}
function yToRating(y) {
  const t = (RATING_USABLE_BOTTOM - y) / (RATING_USABLE_BOTTOM - RATING_USABLE_TOP);
  return Math.min(RATING_MAX, Math.max(RATING_MIN, RATING_MIN + t * (RATING_MAX - RATING_MIN)));
}
const round2 = (n) => Math.round(n * 100) / 100;

function nearestSatisfaction(r) {
  return SATISFACTION_SCALE.reduce((best, lvl) =>
    Math.abs(lvl.value - r) < Math.abs(best.value - r) ? lvl : best
  );
}

function PersonalRatingPanel({ sessions, rangeStart, rangeEnd, onOpenGame, onRated, viewport }) {
  const toast = useToast();
  const [open, setOpen] = useState(true);
  // playthrough_id → in-flight drag value; dropped once the saved value is reloaded
  // so a rating changed elsewhere (game detail / focus page) is not masked.
  const [overrides, setOverrides] = useState({});
  const plotRef         = useRef(null);
  const headerRef       = useRef(null);
  const bodyRef         = useRef(null);
  const outerRef        = useRef(null);
  const dragRef         = useRef(null); // { ptId, gameId, startX, startY, moved }
  const frozenLayoutRef = useRef(new Map());
  const [draggingId, setDraggingId] = useState(null);
  const [hoveredId,  setHoveredId]  = useState(null);

  const { timeScale, innerWidth, attachWheel, registerScroller, unregisterScroller, setScrollLeft } = viewport;

  const ticks  = useMemo(() => (timeScale ? buildHeaderTicks(timeScale) : null), [timeScale]);
  const todayX = timeScale ? timeScale.todayPx() : null;

  // One point per playthrough, anchored at its end date (latest session end;
  // ongoing sessions count as today), kept only if that anchor is in range.
  const { points, serverRatings } = useMemo(() => {
    const byPt = new Map();
    const ratings = {};
    for (const s of sessions) {
      const start = parseDate(s.start_date);
      if (!start) continue;
      const end = s.end_date ? parseDate(s.end_date) : new Date();
      ratings[s.playthrough_id] = s.rating == null ? 2 : Number(s.rating);
      const cur = byPt.get(s.playthrough_id);
      if (!cur) {
        byPt.set(s.playthrough_id, {
          playthrough_id: s.playthrough_id,
          game_id: s.game_id,
          game_title: s.game_title,
          cover_url: s.cover_url,
          maxEnd: end,
        });
      } else if (end > cur.maxEnd) {
        cur.maxEnd = end;
      }
    }
    const arr = [];
    if (timeScale) {
      for (const p of byPt.values()) {
        if (p.maxEnd < rangeStart || p.maxEnd > rangeEnd) continue;
        arr.push({ ...p, x0: timeScale.dateToPx(p.maxEnd) });
      }
    }
    return { points: arr, serverRatings: ratings };
  }, [sessions, rangeStart, rangeEnd, timeScale]);

  const getRating = useCallback((ptId) => {
    const v = overrides[ptId] ?? serverRatings[ptId];
    return v == null ? 2 : v;
  }, [overrides, serverRatings]);

  // Cluster-fan X layout; frozen while a cover is being dragged vertically so
  // neighboring covers don't jitter sideways mid-drag.
  const coverLayout = useMemo(() => {
    if (!timeScale) return new Map();
    if (draggingId !== null && frozenLayoutRef.current.size > 0) {
      return frozenLayoutRef.current;
    }
    const layout = computeCoverLayout(
      points.map((p) => ({
        id: p.playthrough_id,
        x0: p.x0,
        y: ratingToY(getRating(p.playthrough_id)),
        date: p.maxEnd,
      })),
      timeScale
    );
    frozenLayoutRef.current = layout;
    return layout;
  }, [points, getRating, timeScale, draggingId]);

  const onCircleMouseDown = (e, p) => {
    e.preventDefault();
    e.stopPropagation();
    dragRef.current = { ptId: p.playthrough_id, gameId: p.game_id, startX: e.clientX, startY: e.clientY, moved: false };
    setDraggingId(p.playthrough_id);
  };

  // Vertical-only drag to set the rating; a click (no drag) opens the game.
  useEffect(() => {
    const onMove = (e) => {
      const d = dragRef.current;
      if (!d || !plotRef.current) return;
      if (Math.abs(e.clientX - d.startX) > 4 || Math.abs(e.clientY - d.startY) > 4) d.moved = true;
      const rect = plotRef.current.getBoundingClientRect();
      const r = yToRating(e.clientY - rect.top);
      d.value = r;
      setOverrides((o) => ({ ...o, [d.ptId]: r }));
    };
    const onUp = () => {
      const d = dragRef.current;
      if (!d) return;
      dragRef.current = null;
      setDraggingId(null);
      // Release the point back to the server value (unless it is being dragged again).
      const clearOverride = () => {
        if (dragRef.current?.ptId === d.ptId) return;
        setOverrides((o) => { const n = { ...o }; delete n[d.ptId]; return n; });
      };
      if (!d.moved) {
        clearOverride();
        onOpenGame(d.gameId);
        return;
      }
      if (d.value == null) { clearOverride(); return; }
      api.playthroughs.update(d.ptId, { rating: round2(d.value) })
        // Reload first, so the rest of the page sees the new rating and the point
        // doesn't snap back to the old value while the fetch is in flight.
        .then(() => onRated?.())
        .catch((err) => {
          toast({ title: 'Could not save rating', description: err.message, status: 'error', duration: 3000 });
        })
        .finally(clearOverride);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    return () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
  }, [onOpenGame, onRated, toast]);

  const hasPoints = points.length > 0;

  // Register header + body with the shared viewport (sync zoom/scroll with the gantt).
  useEffect(() => {
    const h = headerRef.current, b = bodyRef.current;
    if (h) registerScroller(h);
    if (b) registerScroller(b);
    return () => { if (h) unregisterScroller(h); if (b) unregisterScroller(b); };
  }, [hasPoints, open, registerScroller, unregisterScroller]);

  const onScrollerScroll = (e) => setScrollLeft(e.currentTarget.scrollLeft, e.currentTarget);

  useEffect(() => attachWheel(outerRef.current, bodyRef.current), [attachWheel, hasPoints, open]);

  return (
    <Box mb={4} border="1px solid var(--color-border)" borderRadius="8px" overflow="hidden" bg="var(--color-bg-surface)">
      {/* ── Collapsible header ── */}
      <HStack
        px={3} py={1.5}
        justify="space-between"
        cursor="pointer"
        bg="var(--color-bg-subtle)"
        _hover={{ bg: 'var(--color-bg-hover)' }}
        borderBottom={open ? '1px solid var(--color-border-subtle)' : undefined}
        aria-expanded={open}
        {...interactiveProps(() => setOpen(v => !v))}
        userSelect="none"
      >
        <HStack spacing={3}>
          <HStack spacing={1.5} color="var(--color-gold)">
            <FiStar size={13} />
            <Text fontSize="xs" fontWeight="700" color="var(--color-text-primary)">Personal Rating</Text>
          </HStack>
          <Text fontSize="xs" color="var(--color-text-muted)">{points.length} playthroughs · drag a cover up/down to rate</Text>
        </HStack>
        <Box color="var(--color-text-muted)" display="inline-flex">
          {open ? <FiChevronUp size={13} /> : <FiChevronDown size={13} />}
        </Box>
      </HStack>

      {open && (
        !timeScale || !ticks || points.length === 0 ? (
          <Box px={3} py={3} bg="var(--color-bg-surface)">
            <EmptyState compact icon={<FiStar size={16} />} title="No playthroughs in this period." />
          </Box>
        ) : (
          <Box ref={outerRef} position="relative" bg="var(--color-bg-surface)">
            {RATING_BODY_STYLE}

            {/* ── Tick header (sticky label corner + shared ticks) ── */}
            <div
              ref={headerRef}
              onScroll={onScrollerScroll}
              style={{
                overflowX: 'auto',
                overflowY: 'hidden',
                scrollbarWidth: 'thin',
                scrollbarColor: 'var(--color-border) transparent',
                borderBottom: '1px solid var(--color-border-subtle)',
                borderRight: `${viewport.gutter}px solid var(--color-bg-subtle)`,
                background: 'var(--color-bg-subtle)',
              }}
            >
              <TimelineHeader timeScale={timeScale} ticks={ticks} />
            </div>

            {/* ── Body: Y labels (sticky) + scatter area ── */}
            <div
              ref={bodyRef}
              onScroll={onScrollerScroll}
              className="rating-body"
              style={{
                overflowX: 'auto', overflowY: 'hidden', scrollbarWidth: 'none',
                borderRight: `${viewport.gutter}px solid var(--color-bg-surface)`,
              }}
            >
              <div style={{ display: 'flex', width: `${innerWidth}px` }}>
                {/* Frozen Y-axis labels */}
                <div style={{
                  width: `${LABEL_WIDTH}px`, flexShrink: 0,
                  position: 'sticky', left: 0, zIndex: 10,
                  background: 'var(--color-bg-surface)',
                  borderRight: '1px solid var(--color-border-subtle)',
                  height: `${RATING_PLOT_H}px`,
                }}>
                  {SATISFACTION_SCALE.map((lvl) => (
                    <span key={lvl.value} style={{
                      position: 'absolute', right: '10px', top: `${ratingToY(lvl.value)}px`,
                      transform: 'translateY(-50%)', textAlign: 'right',
                      fontSize: '0.64rem', fontWeight: 600, color: 'var(--color-text-muted)',
                      whiteSpace: 'nowrap', userSelect: 'none',
                    }}>{lvl.label}</span>
                  ))}
                </div>

                {/* Scatter track */}
                <div
                  ref={plotRef}
                  style={{
                    width: `${timeScale.trackWidth}px`, flexShrink: 0,
                    position: 'relative', height: `${RATING_PLOT_H}px`,
                    background: 'var(--color-bg-subtle)',
                  }}
                >
                  <YearGridlines yearLines={ticks.yearLines} />
                  <BreakColumns breaks={timeScale.breaks} />

                  {/* Gridlines per satisfaction level */}
                  {SATISFACTION_SCALE.map((lvl) => (
                    <div key={lvl.value} style={{
                      position: 'absolute', left: 0, right: 0, top: `${ratingToY(lvl.value)}px`,
                      height: '1px', background: 'var(--color-border-subtle)', pointerEvents: 'none',
                    }} />
                  ))}

                  {/* Today marker */}
                  {todayX !== null && (
                    <div style={{
                      position: 'absolute', left: `${todayX}px`, top: 0, bottom: 0,
                      width: '2px', background: 'var(--color-accent)', opacity: 0.6,
                      zIndex: 8, pointerEvents: 'none',
                    }} />
                  )}

                  {/* True-date cue when hovering a nudged cover */}
                  {hoveredId !== null && draggingId === null && (() => {
                    const pos = coverLayout.get(hoveredId);
                    if (!pos || !pos.nudged) return null;
                    return (
                      <div style={{
                        position: 'absolute', left: `${pos.x0}px`, top: 0, bottom: 0,
                        width: '1px', background: 'var(--color-accent)', opacity: 0.45,
                        zIndex: 9, pointerEvents: 'none',
                      }} />
                    );
                  })()}

                  {/* Points */}
                  {points.map((p) => {
                    const r         = getRating(p.playthrough_id);
                    const cy        = ratingToY(r);
                    const pos       = coverLayout.get(p.playthrough_id);
                    const cx        = pos ? pos.x : p.x0;
                    const isDrag    = draggingId === p.playthrough_id;
                    const isHovered = hoveredId === p.playthrough_id;
                    const nearest   = nearestSatisfaction(r);
                    const thumb     = p.cover_url ? p.cover_url.replace('t_cover_big', 't_thumb') : null;
                    const arrowStyle = {
                      position: 'absolute', left: '50%', transform: 'translateX(-50%)',
                      fontSize: '9px', lineHeight: 1, color: 'var(--color-accent)',
                      pointerEvents: 'none', textShadow: '0 1px 2px rgba(0,0,0,0.45)',
                    };
                    return (
                      <Tooltip
                        key={p.playthrough_id}
                        label={`${p.game_title} — ${nearest.label} (${fmtDay(p.maxEnd)})`}
                        hasArrow
                        placement="top"
                        openDelay={200}
                        isDisabled={isDrag}
                      >
                        <div
                          onMouseDown={(e) => onCircleMouseDown(e, p)}
                          onMouseEnter={() => setHoveredId(p.playthrough_id)}
                          onMouseLeave={() => setHoveredId((prev) => (prev === p.playthrough_id ? null : prev))}
                          style={{
                            position: 'absolute',
                            left: `${cx}px`, top: `${cy}px`,
                            transform: 'translate(-50%, -50%)',
                            width: `${RATING_CIRCLE}px`, height: `${RATING_CIRCLE}px`,
                            cursor: isDrag ? 'grabbing' : 'grab',
                            zIndex: isDrag ? 30 : isHovered ? 25 : 5,
                            userSelect: 'none',
                          }}
                        >
                          {/* Up/down hint shown only while dragging (vertical-only) */}
                          {isDrag && <span style={{ ...arrowStyle, top: '-13px' }}>▲</span>}
                          {isDrag && <span style={{ ...arrowStyle, bottom: '-13px' }}>▼</span>}

                          {/* Round cover with subtle separation ring for avatar-stack overlap */}
                          <div style={{
                            width: '100%', height: '100%', borderRadius: '50%', overflow: 'hidden',
                            background: 'var(--color-bg-surface)',
                            border: '1.5px solid var(--color-bg-subtle)',
                            boxSizing: 'border-box',
                            boxShadow: isDrag ? '0 2px 10px rgba(0,0,0,0.4)' : '0 1px 3px rgba(0,0,0,0.25)',
                          }}>
                            {thumb ? (
                              <img
                                loading="lazy" decoding="async"
                                src={thumb}
                                alt=""
                                draggable={false}
                                onError={fallbackToGenericCover}
                                style={{ width: '100%', height: '100%', objectFit: 'cover', pointerEvents: 'none' }}
                              />
                            ) : (
                              <div style={{
                                width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                                fontSize: '0.7rem', fontWeight: 700, color: 'var(--color-text-muted)',
                              }}>{p.game_title?.charAt(0) || '?'}</div>
                            )}
                          </div>
                        </div>
                      </Tooltip>
                    );
                  })}
                </div>
              </div>
            </div>
          </Box>
        )
      )}
    </Box>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────
export default function CalendarPage() {
  const { user } = useAuth();
  const toast    = useToast();
  const [today]  = useState(() => new Date());

  const [sessions,     setSessions]     = useState([]);
  const [games,        setGames]        = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [selectedGame, setSelectedGame] = useState(null);
  const [loadingGame,  setLoadingGame]  = useState(false);
  const [recentOpen, setRecentOpen] = useState(false);

  const { calendarState, setCalendarState } = useTabState();
  const preset    = calendarState.preset;
  const setPreset = (val) => setCalendarState((s) => ({ ...s, preset: val }));

  // Selected year for the "Year by year" preset (defaults to the current year).
  const currentYear = today.getFullYear();
  const [statsYear, setStatsYear] = useState(currentYear);

  const [ganttSortKey, setGanttSortKey] = useState('date');
  const [ganttSortDir, setGanttSortDir] = useState('desc');

  const range = useMemo(() => {
    if (preset === 'all') {
      if (sessions.length === 0) return getRangeForPreset('6m', today);
      const allStarts = sessions.map(s => parseDate(s.start_date));
      const allEnds   = sessions.map(s => s.end_date ? parseDate(s.end_date) : today);
      const minDate   = new Date(Math.min(...allStarts.map(d => d.getTime())));
      const maxDate   = new Date(Math.max(...allEnds.map(d => d.getTime())));
      return { start: startOfMonth(minDate), end: endOfMonth(maxDate) };
    }
    if (preset === 'year') {
      return { start: new Date(statsYear, 0, 1), end: new Date(statsYear, 11, 31) };
    }
    return getRangeForPreset(preset, today);
  }, [preset, statsYear, sessions, today]);

  // Shared TimeScale + zoom/scroll for the Gantt + Personal Rating charts.
  const chartViewport = useChartViewport({
    rangeStart: range.start,
    rangeEnd: range.end,
    sessions,
    collapseEmptyYears: preset === 'all',
    today,
  });
  // Reset zoom and scroll to Today when the visible time range changes or finishes loading.
  useEffect(() => {
    if (!loading) chartViewport.reset();
  }, [preset, statsYear, loading]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleGanttSort = (key) => {
    if (ganttSortKey === key) {
      setGanttSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setGanttSortKey(key);
      setGanttSortDir(key === 'date' ? 'desc' : 'asc');
    }
  };

  // `quiet` reloads without the spinner, so in-place edits (e.g. a rating change)
  // don't tear down the charts and lose their zoom/scroll state.
  const fetchSessions = useCallback(async ({ quiet = false } = {}) => {
    if (!user) return;
    if (!quiet) setLoading(true);
    try {
      const [sessionData, gameData] = await Promise.all([
        api.calendar.sessions(),
        api.games.list(),
      ]);
      setSessions(sessionData);
      setGames(gameData);
    } catch (err) {
      toast({ title: 'Error loading calendar', description: err.message, status: 'error', duration: 3000 });
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [user]);

  const refreshQuietly = useCallback(() => fetchSessions({ quiet: true }), [fetchSessions]);

  useEffect(() => { fetchSessions(); }, [fetchSessions]);

  const openGame = useCallback(async (gameId) => {
    if (loadingGame) return;
    setLoadingGame(true);
    try {
      const game = await api.games.get(gameId);
      setSelectedGame(game);
    } catch (err) {
      toast({ title: 'Could not load game', description: err.message, status: 'error', duration: 3000 });
    } finally {
      setLoadingGame(false);
    }
  }, [loadingGame, toast]);

  const handleBarClick  = useCallback((session) => openGame(session.game_id), [openGame]);
  const handleGameClick = useCallback((row)     => openGame(row.game_id),     [openGame]);

  const PRESETS = [
    { key: '3m',   label: '3 months' },
    { key: '6m',   label: '6 months' },
    { key: 'year', label: 'Year by year' },
    { key: 'all',  label: 'All time'  },
  ];

  return (
    <>
      <Navbar />
      <RecentDrawer isOpen={recentOpen} onToggle={() => setRecentOpen(o => !o)} />
      <div className="page-container">
        <Box maxW="1100px" mx="auto">

          {!user ? (
            <Box textAlign="center" py={16}>
              <SignInPrompt>Please sign in to view the calendar.</SignInPrompt>
            </Box>
          ) : loading ? (
            <Loading py={16} />
          ) : (
            <>
              <StatsPanel sessions={sessions} games={games} onOpenGame={openGame} />

              {/* ── Toolbar ── */}
              <HStack mb={4} justify="space-between" align="center" flexWrap="wrap" gap={2}>
                <Text fontSize="lg" fontWeight="700" color="var(--color-text-primary)">
                  Playthroughs
                </Text>
                <HStack spacing={1}>
                  {PRESETS.map((p) => (
                    <Button
                      key={p.key}
                      size="xs"
                      variant={preset === p.key ? 'solid' : 'outline'}
                      bg={preset === p.key ? 'var(--color-accent)' : 'transparent'}
                      color={preset === p.key ? 'white' : 'var(--color-text-secondary)'}
                      borderColor="var(--color-border)"
                      _hover={{
                        bg:          preset === p.key ? 'var(--color-accent)' : 'var(--color-bg-subtle)',
                        borderColor: 'var(--color-accent)',
                      }}
                      onClick={() => setPreset(p.key)}
                    >
                      {p.label}
                    </Button>
                  ))}

                  {/* Year navigation — only for the "Year by year" preset */}
                  {preset === 'year' && (
                    <HStack spacing={0.5} ml={1}>
                      <Tooltip label="Previous year" hasArrow placement="bottom" openDelay={400}>
                        <Button
                          size="xs" variant="secondary"
                          onClick={() => setStatsYear((y) => y - 1)}
                          aria-label="Previous year"
                        >
                          <FiArrowLeft size={12} />
                        </Button>
                      </Tooltip>
                      <Text fontSize="xs" fontWeight="700" color="var(--color-text-primary)" minW="34px" textAlign="center">
                        {statsYear}
                      </Text>
                      <Tooltip label="Next year" hasArrow placement="bottom" openDelay={400}>
                        <Button
                          size="xs" variant="secondary"
                          isDisabled={statsYear >= currentYear}
                          onClick={() => setStatsYear((y) => Math.min(currentYear, y + 1))}
                          aria-label="Next year"
                        >
                          <FiArrowRight size={12} />
                        </Button>
                      </Tooltip>
                    </HStack>
                  )}

                  <Box w="1px" h="20px" bg="var(--color-border)" mx={1} flexShrink={0} />
                  <Tooltip label={`Sort by game release date (${ganttSortKey === 'date' ? ganttSortDir : 'asc'})`} hasArrow placement="bottom" openDelay={400}>
                    <Button
                      size="xs" variant="secondary"
                      aria-label="Sort by game release date"
                      bg={ganttSortKey === 'date' ? 'var(--color-accent-subtle)' : undefined}
                      color={ganttSortKey === 'date' ? 'var(--color-accent)' : 'var(--color-text-muted)'}
                      borderColor={ganttSortKey === 'date' ? 'var(--color-accent)' : undefined}
                      onClick={() => toggleGanttSort('date')}
                      gap={1}
                    >
                      <FiCalendar size={12} />
                      {ganttSortKey === 'date' && (ganttSortDir === 'asc' ? <FiArrowUp size={11} /> : <FiArrowDown size={11} />)}
                    </Button>
                  </Tooltip>
                  <Tooltip label={`Sort by playthrough count (${ganttSortKey === 'playthrough' ? ganttSortDir : 'asc'})`} hasArrow placement="bottom" openDelay={400}>
                    <Button
                      size="xs" variant="secondary"
                      aria-label="Sort by playthrough count"
                      bg={ganttSortKey === 'playthrough' ? 'var(--color-accent-subtle)' : undefined}
                      color={ganttSortKey === 'playthrough' ? 'var(--color-accent)' : 'var(--color-text-muted)'}
                      borderColor={ganttSortKey === 'playthrough' ? 'var(--color-accent)' : undefined}
                      onClick={() => toggleGanttSort('playthrough')}
                      gap={1}
                    >
                      <FiRepeat size={12} />
                      {ganttSortKey === 'playthrough' && (ganttSortDir === 'asc' ? <FiArrowUp size={11} /> : <FiArrowDown size={11} />)}
                    </Button>
                  </Tooltip>
                </HStack>
              </HStack>

              {/* ── Range-following statistics (tracks the preset above) ── */}
              <RangeStatsPanel
                sessions={sessions}
                games={games}
                rangeStart={range.start}
                rangeEnd={range.end}
                title={rangeStatsTitle(preset, statsYear)}
              />

              {/* ── Status legend ── */}
              <HStack mb={4} spacing={3} flexWrap="wrap">
                {Object.entries(GANTT_STATUS_COLORS).map(([status, col]) => (
                  <HStack key={status} spacing={1.5}>
                    <Box w="10px" h="10px" borderRadius="2px" bg={col.border} border={`1px solid ${col.border}`} flexShrink={0} />
                    <Text fontSize="xs" color="var(--color-text-muted)" textTransform="capitalize">
                      {status === 'pend' ? 'Pended' : status.charAt(0).toUpperCase() + status.slice(1)}
                    </Text>
                  </HStack>
                ))}
              </HStack>

              <Box ref={chartViewport.containerRef}>
                <GanttChart
                  key={preset === 'year' ? `year-${statsYear}` : preset}
                  sessions={sessions}
                  rangeStart={range.start}
                  rangeEnd={range.end}
                  onBarClick={handleBarClick}
                  onGameClick={handleGameClick}
                  sortKey={ganttSortKey}
                  sortDir={ganttSortDir}
                  viewport={chartViewport}
                />

                {/* ── Personal Rating graph (shares the gantt's range & TimeScale) ── */}
                <Box mt={4}>
                  <PersonalRatingPanel
                    sessions={sessions}
                    rangeStart={range.start}
                    rangeEnd={range.end}
                    onOpenGame={openGame}
                    onRated={refreshQuietly}
                    viewport={chartViewport}
                  />
                </Box>
              </Box>
            </>
          )}

        </Box>
      </div>

      {selectedGame && (
        <GameDetailModal
          game={selectedGame}
          isOpen={!!selectedGame}
          onClose={() => setSelectedGame(null)}
          onUpdated={refreshQuietly}
          onDeleted={() => { refreshQuietly(); setSelectedGame(null); }}
        />
      )}
    </>
  );
}
