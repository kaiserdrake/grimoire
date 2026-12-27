// Pure piecewise-linear pixel TimeScale and rating-cover cluster layout shared
// by the Gantt chart and Personal Rating graph on the Timeline (/calendar) page.

export const MIN_YEAR_PX          = 120;
export const BREAK_PX             = 40;
export const MIN_GAP_YEARS        = 2;
export const MIN_VIEWPORT_TRACK_W = 320;
export const MAX_ZOOM             = 10;
export const TODAY_RIGHT_MARGIN   = 48;

export const COVER_RADIUS = 15; // RATING_CIRCLE (30) / 2
export const COLLIDE_X    = 26;
export const COLLIDE_Y    = 26;
export const TARGET_STEP  = 26;
export const MIN_STEP     = 16;
export const SOFT_SPAN    = 96;

// Packed swimlanes: sessions narrower than SHORT_PILL_PX become cover pins.
export const SHORT_PILL_PX    = 58;
export const PIN_PILL_W       = 36;

export const MONTH_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

export function parseDate(str) {
  if (!str) return null;
  const [y, m, d] = str.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function diffDays(a, b) {
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / 86400000);
}

export function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function endOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0);
}

/**
 * Determine which calendar years in [rangeStart, rangeEnd] are active:
 * - any year overlapped by at least one session (including multi-year spans)
 * - the year containing `today` (if `today` falls within the range)
 */
export function findActiveYears(rangeStart, rangeEnd, sessions = [], today = new Date()) {
  const startYear = rangeStart.getFullYear();
  const endYear   = rangeEnd.getFullYear();
  const active    = new Set();

  for (const s of sessions) {
    const sStart = parseDate(s.start_date);
    if (!sStart) continue;
    const sEnd = s.end_date ? parseDate(s.end_date) : today;
    if (sEnd < rangeStart || sStart > rangeEnd) continue;
    const y0 = Math.max(startYear, sStart.getFullYear());
    const y1 = Math.min(endYear, sEnd.getFullYear());
    for (let y = y0; y <= y1; y++) active.add(y);
  }

  if (today && today >= rangeStart && today <= rangeEnd) {
    active.add(today.getFullYear());
  }

  return active;
}

/**
 * Partition [rangeStart, rangeEnd] into contiguous active `span` segments
 * interleaved with collapsed `break` segments (only when `collapseEmptyYears`
 * is true and a gap has >= `minGapYears` consecutive empty years).
 */
function buildRawSegments(rangeStart, rangeEnd, sessions, today, collapseEmptyYears, minGapYears) {
  const startYear = rangeStart.getFullYear();
  const endYear   = rangeEnd.getFullYear();

  if (!collapseEmptyYears || startYear >= endYear) {
    return [{
      type: 'span',
      start: rangeStart,
      end: rangeEnd,
      startYear,
      endYear,
      days: diffDays(rangeStart, rangeEnd) + 1,
    }];
  }

  const activeYears = findActiveYears(rangeStart, rangeEnd, sessions, today);
  if (activeYears.size === 0) {
    return [{
      type: 'span',
      start: rangeStart,
      end: rangeEnd,
      startYear,
      endYear,
      days: diffDays(rangeStart, rangeEnd) + 1,
    }];
  }

  // Classify each year as collapsed-gap vs kept.
  const collapsed = new Set();
  let y = startYear;
  while (y <= endYear) {
    if (activeYears.has(y)) {
      y++;
      continue;
    }
    const runStart = y;
    while (y <= endYear && !activeYears.has(y)) y++;
    const runEnd = y - 1;
    if (runEnd - runStart + 1 >= minGapYears) {
      for (let gy = runStart; gy <= runEnd; gy++) collapsed.add(gy);
    }
  }

  // Walk years to emit merged span and break segments.
  const raw = [];
  let cur = startYear;
  while (cur <= endYear) {
    if (collapsed.has(cur)) {
      const fromYear = cur;
      while (cur <= endYear && collapsed.has(cur)) cur++;
      const toYear = cur - 1;
      raw.push({
        type: 'break',
        fromYear,
        toYear,
        count: toYear - fromYear + 1,
      });
    } else {
      const spanStartYear = cur;
      while (cur <= endYear && !collapsed.has(cur)) cur++;
      const spanEndYear = cur - 1;
      const start = spanStartYear === startYear ? rangeStart : new Date(spanStartYear, 0, 1);
      const end   = spanEndYear   === endYear   ? rangeEnd   : new Date(spanEndYear, 11, 31);
      raw.push({
        type: 'span',
        start,
        end,
        startYear: spanStartYear,
        endYear: spanEndYear,
        days: diffDays(start, end) + 1,
      });
    }
  }

  return raw;
}

/**
 * Create a shared pixel-based piecewise-linear TimeScale for both charts.
 */
export function createTimeScale({
  rangeStart,
  rangeEnd,
  sessions = [],
  containerWidth = 1098,
  labelWidth = 160,
  zoom = 1,
  collapseEmptyYears = false,
  today = new Date(),
  minTrackW = 0, // zoom-1 floor for narrow screens; zooming out still fits the viewport
  minYearPx = MIN_YEAR_PX,
  breakPx = BREAK_PX,
  minGapYears = MIN_GAP_YEARS,
}) {
  const viewportTrackW = Math.max(MIN_VIEWPORT_TRACK_W, containerWidth - labelWidth);
  const rawSegments    = buildRawSegments(rangeStart, rangeEnd, sessions, today, collapseEmptyYears, minGapYears);

  const breaksCount     = rawSegments.filter((s) => s.type === 'break').length;
  const breaksW         = breaksCount * breakPx;
  const totalActiveDays = rawSegments.reduce((sum, s) => (s.type === 'span' ? sum + s.days : sum), 0);
  const activeYears     = totalActiveDays / 365.25;
  const effectiveMinYr  = collapseEmptyYears ? minYearPx : 0;

  const fitActiveW  = Math.max(0, viewportTrackW - breaksW);
  const baseActiveW = Math.max(fitActiveW, minTrackW - breaksW, activeYears * effectiveMinYr);

  const minZoom     = baseActiveW > 0 ? Math.min(1, Math.max(0.1, fitActiveW / baseActiveW)) : 1;
  const clampedZoom = Math.max(minZoom, Math.min(MAX_ZOOM, zoom));

  const activeW    = baseActiveW * clampedZoom;
  const trackWidth = activeW + breaksW;
  const innerWidth = labelWidth + trackWidth;
  const pxPerYear  = activeYears > 0 ? activeW / activeYears : 0;

  let cursorX = 0;
  const segments = rawSegments.map((seg) => {
    const width = seg.type === 'break'
      ? breakPx
      : (totalActiveDays > 0 ? (seg.days / totalActiveDays) * activeW : 0);
    const placed = { ...seg, x: cursorX, width };
    cursorX += width;
    return placed;
  });

  const spans = segments.filter((s) => s.type === 'span');
  const breaks = segments.filter((s) => s.type === 'break');

  function findSpanForDate(date) {
    for (const seg of spans) {
      if (date >= seg.start && date <= seg.end) return seg;
    }
    return null;
  }

  function dateToPx(date) {
    if (!date) return 0;
    if (date <= rangeStart) return 0;
    if (date >= rangeEnd) return trackWidth;
    const seg = findSpanForDate(date);
    if (seg) {
      const offsetDays = diffDays(seg.start, date);
      return seg.x + (offsetDays / seg.days) * seg.width;
    }
    // Defensive fallback if a date falls inside a collapsed break.
    const yr = date.getFullYear();
    for (const b of breaks) {
      if (yr >= b.fromYear && yr <= b.toYear) return b.x + b.width / 2;
    }
    return 0;
  }

  // Exclusive right-edge pixel for a bar ending on `date` (inclusive day).
  function dateEndToPx(date) {
    if (!date) return 0;
    if (date < rangeStart) return 0;
    if (date >= rangeEnd) return trackWidth;
    const seg = findSpanForDate(date);
    if (seg) {
      const offsetDays = diffDays(seg.start, date) + 1;
      return seg.x + (offsetDays / seg.days) * seg.width;
    }
    return dateToPx(date);
  }

  function todayPx() {
    if (!today || today < rangeStart || today > rangeEnd) return null;
    return dateToPx(today);
  }

  function getResetScrollLeft() {
    if (trackWidth <= viewportTrackW) return 0;
    const tPx = todayPx();
    if (tPx !== null) {
      return Math.max(0, Math.min(trackWidth - viewportTrackW, tPx - viewportTrackW + TODAY_RIGHT_MARGIN));
    }
    return 0;
  }

  return {
    rangeStart,
    rangeEnd,
    segments,
    spans,
    breaks,
    viewportTrackW,
    baseActiveW,
    activeW,
    breaksW,
    trackWidth,
    innerWidth,
    pxPerYear,
    minZoom,
    maxZoom: MAX_ZOOM,
    zoom: clampedZoom,
    dateToPx,
    dateEndToPx,
    findSpanForDate,
    todayPx,
    getResetScrollLeft,
  };
}

/**
 * 3-tier adaptive header ticks driven by `timeScale.pxPerYear`:
 *   Tier 1 (< 110 px/yr):  Years only, stepped by Math.max(1, Math.ceil(48 / pxPerYear)).
 *   Tier 2 (110 - 419):    Every active year + Jan / Jul.
 *   Tier 3 (>= 420):       Every active year + all 12 months.
 */
export function buildHeaderTicks(timeScale) {
  const { rangeStart, rangeEnd, segments, pxPerYear, dateToPx } = timeScale;
  const multiYear = rangeEnd.getFullYear() > rangeStart.getFullYear();

  const tier = pxPerYear < 110 ? 1 : pxPerYear < 420 ? 2 : 3;
  const showMonths = tier >= 2;
  const showYears  = tier === 1 ? true : multiYear;
  const headerHeight = tier === 1 ? 22 : (multiYear ? 36 : 18);

  const yearTicks  = [];
  const monthTicks = [];
  const yearLines  = [];

  const yearStep = tier === 1 ? Math.max(1, Math.ceil(48 / Math.max(1, pxPerYear))) : 1;
  const monthStep = tier === 2 ? 6 : 1;

  let lastYearLabelX = -Infinity;

  for (let si = 0; si < segments.length; si++) {
    const seg = segments[si];
    if (seg.type !== 'span') continue;

    const followedByBreak = si + 1 < segments.length && segments[si + 1].type === 'break';
    const segRight = seg.x + seg.width;

    // Year ticks & faint vertical year divider lines inside this span
    for (let yr = seg.startYear; yr <= seg.endYear; yr++) {
      const jan1 = new Date(yr, 0, 1);
      const isFirstInSpan = yr === seg.startYear;
      const tickDate = isFirstInSpan && seg.start > jan1 ? seg.start : jan1;
      const x = isFirstInSpan ? seg.x : dateToPx(tickDate);

      if (!isFirstInSpan) {
        yearLines.push(x);
      }

      if (showYears) {
        const matchesStep = (yr - seg.startYear) % yearStep === 0;
        const hasClearance = x - lastYearLabelX >= 40;
        const hasRoomBeforeBreak = !followedByBreak || (segRight - x >= 26);
        if (matchesStep && hasClearance && hasRoomBeforeBreak) {
          yearTicks.push({ label: String(yr), x });
          lastYearLabelX = x;
        }
      }
    }

    // Month ticks (Tier 2 & Tier 3)
    if (showMonths) {
      let cursor = startOfMonth(seg.start);
      while (cursor <= seg.end) {
        if (cursor.getMonth() % monthStep === 0) {
          const tickDate = cursor < seg.start ? seg.start : cursor;
          const x = dateToPx(tickDate);
          const nearTrailingBreak = followedByBreak && (segRight - x < 24);
          if (!nearTrailingBreak) {
            monthTicks.push({ label: MONTH_SHORT[cursor.getMonth()], x });
          }
        }
        cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
      }
    }
  }

  return { tier, showYears, showMonths, headerHeight, yearTicks, monthTicks, yearLines };
}

/**
 * Deterministic horizontal cluster-fan layout for overlapping Personal Rating covers.
 * Height (y) stays untouched; overlapping covers fan out along X with:
 *   step = Math.max(MIN_STEP, Math.min(TARGET_STEP, SOFT_SPAN / (n - 1)))
 * clamped as a unit to the active span segment bounds.
 */
export function computeCoverLayout(points, timeScale) {
  const result = new Map();
  if (!points || points.length === 0) return result;

  // Map each point to its span bounds so nudged covers never cross into breaks.
  const enriched = points.map((p) => {
    const seg = p.date ? timeScale.findSpanForDate(p.date) : null;
    const segMin = seg ? seg.x + COVER_RADIUS : COVER_RADIUS;
    const segMax = seg ? Math.max(segMin, seg.x + seg.width - COVER_RADIUS) : Math.max(COVER_RADIUS, timeScale.trackWidth - COVER_RADIUS);
    return {
      ...p,
      segId: seg ? seg.x : -1,
      segMin,
      segMax,
    };
  });

  // Deterministic ordering by (x0, id).
  enriched.sort((a, b) => (a.x0 - b.x0) || String(a.id).localeCompare(String(b.id)));

  // Connected components of colliding points within the same span segment.
  const visited = new Array(enriched.length).fill(false);
  const clusters = [];

  for (let i = 0; i < enriched.length; i++) {
    if (visited[i]) continue;
    const queue = [i];
    visited[i] = true;
    const cluster = [];
    while (queue.length > 0) {
      const idx = queue.shift();
      const a = enriched[idx];
      cluster.push(a);
      for (let j = 0; j < enriched.length; j++) {
        if (visited[j]) continue;
        const b = enriched[j];
        if (a.segId !== b.segId) continue;
        if (Math.abs(a.x0 - b.x0) < COLLIDE_X && Math.abs(a.y - b.y) < COLLIDE_Y) {
          visited[j] = true;
          queue.push(j);
        }
      }
    }
    clusters.push(cluster);
  }

  for (const cluster of clusters) {
    cluster.sort((a, b) => (a.x0 - b.x0) || String(a.id).localeCompare(String(b.id)));
    const { segMin, segMax } = cluster[0];

    if (cluster.length === 1) {
      const p = cluster[0];
      const x = Math.max(segMin, Math.min(segMax, p.x0));
      result.set(p.id, { x, x0: p.x0, nudged: Math.abs(x - p.x0) > 4 });
      continue;
    }

    const n = cluster.length;
    const step = Math.max(MIN_STEP, Math.min(TARGET_STEP, SOFT_SPAN / (n - 1)));
    const totalSpan = step * (n - 1);
    const meanX = cluster.reduce((sum, p) => sum + p.x0, 0) / n;

    let startX = meanX - totalSpan / 2;
    let endX = startX + totalSpan;

    // Shift cluster inward as a unit if it exceeds segment bounds.
    if (endX > segMax) {
      const shift = endX - segMax;
      startX -= shift;
      endX -= shift;
    }
    if (startX < segMin) {
      const shift = segMin - startX;
      startX += shift;
      endX += shift;
    }

    const available = Math.max(0, segMax - segMin);
    const fitsAtStep = totalSpan <= available;
    const actualStep = fitsAtStep ? step : (n > 1 ? available / (n - 1) : 0);
    const actualStart = fitsAtStep ? startX : segMin;

    for (let k = 0; k < n; k++) {
      const p = cluster[k];
      const x = actualStart + k * actualStep;
      result.set(p.id, { x, x0: p.x0, nudged: Math.abs(x - p.x0) > 4 });
    }
  }

  return result;
}

/**
 * Horizontal geometry for one session pill. `tickX` is always the true start
 * date; a cover pin may be pulled left so it stays inside its own year span
 * (never over a break column or past the end of the track).
 */
export function sessionPillGeometry(start, end, timeScale) {
  const tickX = timeScale.dateToPx(start);
  const rawW = Math.max(0, timeScale.dateEndToPx(end) - tickX);
  if (rawW >= SHORT_PILL_PX) return { left: tickX, width: rawW, tickX, short: false };

  const width = Math.max(PIN_PILL_W, rawW);
  const span = timeScale.findSpanForDate(start);
  const minX = span ? span.x : 0;
  const maxX = span ? span.x + span.width : timeScale.trackWidth;
  const left = Math.max(minX, Math.min(tickX, maxX - width));
  return { left, width, tickX, short: true };
}

/**
 * Greedy interval packing: each item ({ left, width }, in pixels) goes to the
 * first lane that is free where it starts, which gives the fewest lanes. Uses
 * the rendered width, so widened cover pins never collide.
 */
export function packSessionLanes(items, gap = 0) {
  const sorted = [...items].sort((a, b) => (a.left - b.left) || (b.width - a.width));
  const laneEnds = [];
  const placed = sorted.map((item) => {
    // Half a pixel of slack: back-to-back days meet at the same float edge.
    let lane = laneEnds.findIndex((end) => end + gap <= item.left + 0.5);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = item.left + item.width;
    return { ...item, lane };
  });
  return { items: placed, laneCount: laneEnds.length };
}

/** One pixel cell per calendar month, for the clickable month headers. */
export function buildMonthCells(timeScale) {
  const cells = [];
  for (const seg of timeScale.spans) {
    let cursor = startOfMonth(seg.start);
    while (cursor <= seg.end) {
      const year = cursor.getFullYear();
      const month = cursor.getMonth();
      const last = endOfMonth(cursor);
      const x = timeScale.dateToPx(cursor < seg.start ? seg.start : cursor);
      const right = timeScale.dateEndToPx(last > seg.end ? seg.end : last);
      cells.push({
        key: `${year}-${String(month + 1).padStart(2, '0')}`,
        year,
        month,
        x,
        width: Math.max(0, right - x),
      });
      cursor = new Date(year, month + 1, 1);
    }
  }
  return cells;
}
