import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createTimeScale,
  buildHeaderTicks,
  computeCoverLayout,
  findActiveYears,
  sessionPillGeometry,
  packSessionLanes,
  buildMonthCells,
  SHORT_PILL_PX,
  PIN_PILL_W,
  MIN_YEAR_PX,
  BREAK_PX,
  TARGET_STEP,
  MIN_STEP,
  COVER_RADIUS,
} from '../src/app/calendar/timeScale.mjs';

const d = (y, m, day) => new Date(y, m - 1, day);

// ── Active year detection & collapsing ────────────────────────────────────────

test('findActiveYears includes multi-year spanning sessions and today', () => {
  const sessions = [
    { start_date: '2020-06-01', end_date: '2022-02-15' },
  ];
  const active = findActiveYears(d(2019, 1, 1), d(2025, 12, 31), sessions, d(2025, 5, 10));
  assert.deepEqual([...active].sort((a, b) => a - b), [2020, 2021, 2022, 2025]);
});

test('createTimeScale collapses runs >= 2 empty years only when collapseEmptyYears is true', () => {
  const sessions = [
    { start_date: '1998-03-01', end_date: '1998-04-01' },
    { start_date: '2018-01-10', end_date: '2019-06-01' },
    // 2020 is a single empty year -> should NOT collapse
    { start_date: '2021-05-01', end_date: '2021-06-01' },
    // 2022-2023 is 2 empty years -> SHOULD collapse
    { start_date: '2024-02-01', end_date: '2026-11-01' },
  ];

  const allTime = createTimeScale({
    rangeStart: d(1998, 1, 1),
    rangeEnd: d(2026, 12, 31),
    sessions,
    containerWidth: 1098,
    labelWidth: 160,
    zoom: 1,
    collapseEmptyYears: true,
    today: d(2026, 12, 22),
  });

  assert.equal(allTime.breaks.length, 2);
  assert.deepEqual(
    allTime.breaks.map((b) => ({ fromYear: b.fromYear, toYear: b.toYear, count: b.count, width: b.width })),
    [
      { fromYear: 1999, toYear: 2017, count: 19, width: BREAK_PX },
      { fromYear: 2022, toYear: 2023, count: 2, width: BREAK_PX },
    ]
  );
  // 2018-2021 stays a single span because 2020 is only 1 empty year
  assert.equal(allTime.spans.length, 3);
  assert.equal(allTime.spans[1].startYear, 2018);
  assert.equal(allTime.spans[1].endYear, 2021);

  // With collapseEmptyYears: false (e.g. Year-by-year / short preset), empty range never collapses
  const emptyYear = createTimeScale({
    rangeStart: d(2015, 1, 1),
    rangeEnd: d(2015, 12, 31),
    sessions: [],
    containerWidth: 1098,
    labelWidth: 160,
    zoom: 1,
    collapseEmptyYears: false,
    today: d(2026, 12, 22),
  });
  assert.equal(emptyYear.breaks.length, 0);
  assert.equal(emptyYear.spans.length, 1);
  assert.equal(emptyYear.trackWidth, 1098 - 160);
});

// ── Width formula, minZoom, zoom, and reset scroll ───────────────────────────

test('width formula: zoom=1 uses 120px/yr minimum, minZoom fits viewport with zero dead space, breaks stay fixed', () => {
  // 12 active years (2015..2026) + 1 break (2000..2014) + 1999 = 13 active years
  const sessions = [
    { start_date: '1999-01-01', end_date: '1999-12-31' },
    { start_date: '2015-01-01', end_date: '2026-12-31' },
  ];
  const common = {
    rangeStart: d(1999, 1, 1),
    rangeEnd: d(2026, 12, 31),
    sessions,
    containerWidth: 1098,
    labelWidth: 160,
    collapseEmptyYears: true,
    today: d(2026, 12, 22),
  };

  const ts1 = createTimeScale({ ...common, zoom: 1 });
  assert.equal(ts1.viewportTrackW, 938);
  assert.equal(ts1.breaksW, 40);
  assert.ok(Math.abs(ts1.pxPerYear - MIN_YEAR_PX) < 0.5, `expected ~120 px/yr, got ${ts1.pxPerYear}`);
  assert.ok(ts1.trackWidth > ts1.viewportTrackW);
  assert.ok(ts1.minZoom < 1);

  // Zooming out below minZoom clamps to minZoom and fills viewportTrackW exactly (zero dead space)
  const tsOut = createTimeScale({ ...common, zoom: 0.05 });
  assert.ok(Math.abs(tsOut.trackWidth - tsOut.viewportTrackW) < 1e-6);
  assert.equal(tsOut.breaks[0].width, BREAK_PX);

  // Zooming in scales active width only; break width remains fixed at 40px
  const tsIn = createTimeScale({ ...common, zoom: 3 });
  assert.equal(tsIn.breaks[0].width, BREAK_PX);
  assert.ok(Math.abs(tsIn.activeW - ts1.activeW * 3) < 1e-6);

  // Open at Today: scrollLeft puts today near the right edge
  const resetScroll = ts1.getResetScrollLeft();
  const maxScroll = ts1.trackWidth - ts1.viewportTrackW;
  assert.ok(resetScroll > 0 && resetScroll <= maxScroll);
  assert.ok(Math.abs(resetScroll - maxScroll) < 50);
});

test('dateToPx is monotonic across spans and breaks', () => {
  const sessions = [
    { start_date: '2010-01-01', end_date: '2010-12-31' },
    { start_date: '2020-01-01', end_date: '2020-12-31' },
  ];
  const ts = createTimeScale({
    rangeStart: d(2010, 1, 1),
    rangeEnd: d(2020, 12, 31),
    sessions,
    containerWidth: 1000,
    labelWidth: 160,
    collapseEmptyYears: true,
    today: d(2020, 6, 15),
  });
  const p1 = ts.dateToPx(d(2010, 1, 1));
  const p2 = ts.dateToPx(d(2010, 7, 1));
  const p3 = ts.dateToPx(d(2020, 1, 1));
  const p4 = ts.dateToPx(d(2020, 12, 31));
  assert.equal(p1, 0);
  assert.ok(p2 > p1);
  assert.ok(p3 >= p2 + BREAK_PX);
  assert.equal(p4, ts.trackWidth);
});

// ── 3-tier adaptive header ticks ─────────────────────────────────────────────

test('buildHeaderTicks adapts across all 3 pxPerYear tiers and includes first year', () => {
  const sessions = [
    { start_date: '2010-01-01', end_date: '2026-12-31' },
  ];
  const base = {
    rangeStart: d(2010, 1, 1),
    rangeEnd: d(2026, 12, 31),
    sessions,
    containerWidth: 1098,
    labelWidth: 160,
    collapseEmptyYears: true,
    today: d(2026, 12, 22),
  };

  // Tier 1: zoomed out (< 110 px/yr) -> years only, stepped, includes 2010
  const tsTier1 = createTimeScale({ ...base, zoom: 0.1 });
  const t1 = buildHeaderTicks(tsTier1);
  assert.equal(t1.tier, 1);
  assert.equal(t1.showMonths, false);
  assert.equal(t1.headerHeight, 22);
  assert.equal(t1.yearTicks[0].label, '2010');
  for (let i = 1; i < t1.yearTicks.length; i++) {
    assert.ok(t1.yearTicks[i].x - t1.yearTicks[i - 1].x >= 40);
  }

  // Tier 2: default All time (~120 px/yr) -> every year + Jan/Jul
  const tsTier2 = createTimeScale({ ...base, zoom: 1 });
  const t2 = buildHeaderTicks(tsTier2);
  assert.equal(t2.tier, 2);
  assert.equal(t2.showMonths, true);
  assert.equal(t2.headerHeight, 36);
  assert.equal(t2.yearTicks[0].label, '2010');
  assert.equal(t2.yearTicks[t2.yearTicks.length - 1].label, '2026');
  const t2MonthLabels = new Set(t2.monthTicks.map((m) => m.label));
  assert.deepEqual([...t2MonthLabels].sort(), ['Jan', 'Jul']);

  // Tier 3: zoomed in (>= 420 px/yr) -> all 12 months
  const tsTier3 = createTimeScale({ ...base, zoom: 4 });
  const t3 = buildHeaderTicks(tsTier3);
  assert.equal(t3.tier, 3);
  assert.equal(t3.showMonths, true);
  const t3MonthLabels = new Set(t3.monthTicks.map((m) => m.label));
  assert.equal(t3MonthLabels.size, 12);

  // Single-year preset omits year row (headerHeight 18) and renders all 12 months
  const tsYear = createTimeScale({
    rangeStart: d(2026, 1, 1),
    rangeEnd: d(2026, 12, 31),
    sessions: [],
    containerWidth: 1098,
    labelWidth: 160,
    collapseEmptyYears: false,
    today: d(2026, 12, 22),
  });
  const ty = buildHeaderTicks(tsYear);
  assert.equal(ty.tier, 3);
  assert.equal(ty.showYears, false);
  assert.equal(ty.headerHeight, 18);
  assert.equal(ty.monthTicks.length, 12);
});

// ── Cover cluster-fan layout ─────────────────────────────────────────────────

test('computeCoverLayout separates 2-4 covers at TARGET_STEP, 6 covers smoothly, and floors 8+ covers at MIN_STEP', () => {
  const ts = createTimeScale({
    rangeStart: d(2026, 1, 1),
    rangeEnd: d(2026, 12, 31),
    sessions: [],
    containerWidth: 1098,
    labelWidth: 160,
    collapseEmptyYears: false,
    today: d(2026, 12, 22),
  });

  const midDate = d(2026, 6, 15);
  const midX = ts.dateToPx(midDate);

  // Different ratings on the same date do NOT collide
  const diffY = computeCoverLayout([
    { id: 'a', x0: midX, y: 50, date: midDate },
    { id: 'b', x0: midX, y: 120, date: midDate },
  ], ts);
  assert.equal(diffY.get('a').x, midX);
  assert.equal(diffY.get('b').x, midX);
  assert.equal(diffY.get('a').nudged, false);

  // 3 colliding covers -> TARGET_STEP (26px) spacing
  const three = computeCoverLayout(
    ['p1', 'p2', 'p3'].map((id) => ({ id, x0: midX, y: 100, date: midDate })),
    ts
  );
  const xs3 = ['p1', 'p2', 'p3'].map((id) => three.get(id).x);
  assert.ok(Math.abs((xs3[1] - xs3[0]) - TARGET_STEP) < 1e-6);
  assert.ok(Math.abs((xs3[2] - xs3[1]) - TARGET_STEP) < 1e-6);

  // 6 colliding covers -> step = 96 / 5 = 19.2px
  const sixIds = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'];
  const six = computeCoverLayout(
    sixIds.map((id) => ({ id, x0: midX, y: 100, date: midDate })),
    ts
  );
  const xs6 = sixIds.map((id) => six.get(id).x);
  assert.ok(Math.abs((xs6[1] - xs6[0]) - 19.2) < 1e-6);

  // 8 colliding covers -> floored at MIN_STEP (16px) so every cover stays clickable
  const eightIds = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8'];
  const eight = computeCoverLayout(
    eightIds.map((id) => ({ id, x0: midX, y: 100, date: midDate })),
    ts
  );
  const xs8 = eightIds.map((id) => eight.get(id).x);
  for (let i = 1; i < xs8.length; i++) {
    assert.ok(Math.abs((xs8[i] - xs8[i - 1]) - MIN_STEP) < 1e-6);
  }
});

test('computeCoverLayout shifts edge clusters inward as a unit without crossing segment bounds', () => {
  const ts = createTimeScale({
    rangeStart: d(2026, 1, 1),
    rangeEnd: d(2026, 12, 31),
    sessions: [],
    containerWidth: 1098,
    labelWidth: 160,
    collapseEmptyYears: false,
    today: d(2026, 12, 22),
  });

  const endDate = d(2026, 12, 31);
  const endX = ts.dateToPx(endDate);
  const ids = ['e1', 'e2', 'e3', 'e4', 'e5', 'e6'];
  const layout = computeCoverLayout(
    ids.map((id) => ({ id, x0: endX, y: 100, date: endDate })),
    ts
  );
  const xs = ids.map((id) => layout.get(id).x);
  assert.ok(xs[xs.length - 1] <= ts.trackWidth - COVER_RADIUS + 1e-6);
  assert.ok(xs[0] >= COVER_RADIUS - 1e-6);
  for (let i = 1; i < xs.length; i++) {
    assert.ok(xs[i] - xs[i - 1] >= MIN_STEP - 1e-6);
  }
});

// ── Packed swimlanes ─────────────────────────────────────────────────────────

const yearScale = (extra = {}) => createTimeScale({
  rangeStart: d(2026, 1, 1),
  rangeEnd: d(2026, 12, 31),
  containerWidth: 730,
  labelWidth: 0,
  today: d(2026, 12, 27),
  ...extra,
});

test('packSessionLanes reuses the first free lane, so lanes follow concurrency', () => {
  const { items, laneCount } = packSessionLanes([
    { id: 'late', left: 300, width: 50 },
    { id: 'long', left: 0, width: 200 },
    { id: 'overlap', left: 50, width: 100 },
    { id: 'third', left: 60, width: 40 },
    { id: 'next', left: 200, width: 60 },
  ]);
  assert.equal(laneCount, 3);
  assert.deepEqual(
    Object.fromEntries(items.map((i) => [i.id, i.lane])),
    { long: 0, overlap: 1, third: 2, next: 0, late: 0 },
  );
});

test('packSessionLanes honours the gap, tolerates float edges and handles no items', () => {
  const touching = [{ left: 0, width: 100.0000001 }, { left: 100, width: 10 }];
  assert.equal(packSessionLanes(touching).laneCount, 1);
  assert.equal(packSessionLanes(touching, 4).laneCount, 2);
  assert.deepEqual(packSessionLanes([]), { items: [], laneCount: 0 });
});

test('sessionPillGeometry widens short sessions to a pin that stays inside the track', () => {
  const ts = yearScale(); // 2px per day
  const long = sessionPillGeometry(d(2026, 3, 1), d(2026, 4, 29), ts);
  assert.equal(long.short, false);
  assert.ok(long.width >= SHORT_PILL_PX);
  assert.equal(long.left, long.tickX);

  const oneDay = sessionPillGeometry(d(2026, 3, 21), d(2026, 3, 21), ts);
  assert.equal(oneDay.short, true);
  assert.equal(oneDay.width, PIN_PILL_W);
  assert.equal(oneDay.left, oneDay.tickX);

  const lastDay = sessionPillGeometry(d(2026, 12, 30), d(2026, 12, 31), ts);
  assert.equal(lastDay.left, ts.trackWidth - PIN_PILL_W);
  assert.ok(lastDay.tickX > lastDay.left);

  // Two 1-day sessions a week apart collide as pins and need two lanes.
  const near = [d(2026, 3, 1), d(2026, 3, 8)].map((day) => sessionPillGeometry(day, day, ts));
  assert.equal(packSessionLanes(near).laneCount, 2);
});

test('sessionPillGeometry keeps a pin out of the following year break', () => {
  const ts = createTimeScale({
    rangeStart: d(2020, 1, 1),
    rangeEnd: d(2026, 12, 31),
    sessions: [{ start_date: '2020-12-30', end_date: '2020-12-30' }],
    containerWidth: 900,
    labelWidth: 0,
    collapseEmptyYears: true,
    today: d(2026, 12, 27),
  });
  const pin = sessionPillGeometry(d(2020, 12, 30), d(2020, 12, 30), ts);
  assert.ok(pin.left + pin.width <= ts.breaks[0].x + 1e-6);
});

test('buildMonthCells tiles each span with one cell per month and skips break years', () => {
  const ts = yearScale();
  const cells = buildMonthCells(ts);
  assert.equal(cells.length, 12);
  assert.equal(cells[0].key, '2026-01');
  assert.equal(cells[0].x, 0);
  for (let i = 1; i < cells.length; i++) {
    assert.ok(Math.abs(cells[i - 1].x + cells[i - 1].width - cells[i].x) < 1e-6);
  }
  const gappy = createTimeScale({
    rangeStart: d(2020, 1, 1),
    rangeEnd: d(2026, 12, 31),
    sessions: [{ start_date: '2020-02-01', end_date: '2020-03-01' }],
    labelWidth: 0,
    collapseEmptyYears: true,
    today: d(2026, 12, 27),
  });
  assert.deepEqual([...new Set(buildMonthCells(gappy).map((c) => c.year))], [2020, 2026]);
});

test('minTrackW gives narrow screens a wider default track that can still zoom out to fit', () => {
  const narrow = yearScale({ containerWidth: 340, minTrackW: 640 });
  assert.equal(narrow.trackWidth, 640);
  assert.ok(narrow.getResetScrollLeft() > 0);
  assert.ok(Math.abs(yearScale({ containerWidth: 340, minTrackW: 640, zoom: 0.1 }).trackWidth - 340) < 1e-6);
  assert.equal(yearScale({ minTrackW: 640 }).trackWidth, 730);
});
