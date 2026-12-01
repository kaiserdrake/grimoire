import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  OTHER_CAT, parseStyle, typeKey, pinTypeKey,
  disambiguatePinLabels, refitPins,
  buildLegend, groupLegend, legendProgress, visibilityState, toggleTrackable,
} from '../src/utils/mapPins.mjs';

const pin = (id, x, y, extra = {}) => ({ id, x_percent: x, y_percent: y, label: `P${id}`, color: 'blue:location', ...extra });

test('parseStyle and pinTypeKey apply the defaults', () => {
  assert.deepEqual(parseStyle(null), { color: 'blue', icon: 'location' });
  assert.deepEqual(parseStyle('red'), { color: 'red', icon: 'location' });
  assert.equal(pinTypeKey({ color: 'green:treasure' }), 'green:treasure');
  assert.equal(pinTypeKey({}), 'blue:location');
  assert.equal(typeKey('red', 'skull'), 'red:skull');
});

test('disambiguatePinLabels numbers duplicates only', () => {
  const out = disambiguatePinLabels([
    { id: 1, label: 'Chest' }, { id: 2, label: 'Boss' }, { id: 3, label: 'Chest' },
  ]);
  assert.deepEqual(out.map(p => p.displayLabel), ['Chest (1)', 'Boss', 'Chest (2)']);
});

test('quick-add pins sharing a category label are numbered in order', () => {
  // Quick-add stores the bare category label; numbering is display-only.
  const input = [{ id: 1, label: 'Chest' }, { id: 2, label: 'Chest' }, { id: 3, label: 'Chest' }];
  const out = disambiguatePinLabels(input);
  assert.deepEqual(out.map(p => p.displayLabel), ['Chest (1)', 'Chest (2)', 'Chest (3)']);
  assert.deepEqual(out.map(p => p.label), ['Chest', 'Chest', 'Chest']);
  assert.equal(input[0].displayLabel, undefined); // input not mutated
});

test('refitPins keeps percentages when the aspect ratio is unchanged', () => {
  const pins = [pin(1, 10, 20), pin(2, 75, 50)];
  const out = refitPins(pins, { w: 1000, h: 500 }, { w: 2000, h: 1000 });
  assert.deepEqual(out, [
    { id: 1, x_percent: 10, y_percent: 20 },
    { id: 2, x_percent: 75, y_percent: 50 },
  ]);
});

test('refitPins letterboxes into a wider image', () => {
  // A square image into a 2:1 one: content is centred, half the width.
  const out = refitPins([pin(1, 0, 0), pin(2, 100, 100), pin(3, 50, 50)],
    { w: 100, h: 100 }, { w: 200, h: 100 });
  assert.deepEqual(out.map(p => [p.x_percent, p.y_percent]), [[25, 0], [75, 100], [50, 50]]);
});

test('refitPins without sizes returns the positions unchanged', () => {
  assert.deepEqual(refitPins([pin(1, 3, 4)], null, { w: 1, h: 1 }), [{ id: 1, x_percent: 3, y_percent: 4 }]);
});

const DEFAULTS = [
  { color: 'yellow', icon: 'treasure', label: 'Chest', category: 'Loot', trackable: true },
  { color: 'red', icon: 'skull', label: 'Boss', category: 'Enemies' },
  { color: 'green', icon: 'star', label: 'Shard', category: 'Loot', trackable: true },
];

test('buildLegend lists every default plus present extras', () => {
  const pins = [
    pin(1, 0, 0, { color: 'yellow:treasure', found: true }),
    pin(2, 0, 0, { color: 'yellow:treasure' }),
    pin(3, 0, 0, { color: 'purple:flag', label: 'Camp' }),
    pin(4, 0, 0, { color: 'purple:flag', label: 'Camp' }),
    pin(5, 0, 0, { color: 'purple:flag', label: 'Tent', found: true }),
  ];
  const entries = buildLegend(pins, DEFAULTS);
  assert.deepEqual(entries.map(e => [e.key, e.category, e.count, e.found]), [
    ['yellow:treasure', 'Loot', 2, 1],
    ['red:skull', 'Enemies', 0, 0],
    ['green:star', 'Loot', 0, 0],
    ['purple:flag', OTHER_CAT, 3, 0], // non-default types never track
  ]);
  assert.equal(entries[3].name, 'Camp'); // most common label names the type
  assert.equal(entries[3].trackable, false);
});

test('groupLegend orders categories by defaults, OTHER last, and filters', () => {
  const entries = buildLegend([pin(1, 0, 0, { color: 'purple:flag' })], DEFAULTS);
  assert.deepEqual(groupLegend(entries, DEFAULTS).map(g => g.category), ['Loot', 'Enemies', OTHER_CAT]);
  const q = groupLegend(entries, DEFAULTS, ' shard ');
  assert.deepEqual(q.map(g => [g.category, g.rows.map(r => r.name)]), [['Loot', ['Shard']]]);
  // A category name match keeps the whole group.
  assert.equal(groupLegend(entries, DEFAULTS, 'loot')[0].rows.length, 2);
  // An unnamed entry doesn't break the search.
  const unnamed = [{ key: 'x:y', name: undefined, category: OTHER_CAT }];
  assert.deepEqual(groupLegend(unnamed, [], 'zzz'), []);
});

test('legendProgress sums trackable entries only', () => {
  const p = legendProgress([
    { trackable: true, found: 37, count: 100 },
    { trackable: true, found: 0, count: 20 },
    { trackable: false, found: 5, count: 50 },
  ]);
  assert.deepEqual(p, { found: 37, total: 120, percent: 31 });
  assert.deepEqual(legendProgress([]), { found: 0, total: 0, percent: 0 });
});

test('visibilityState is tri-state', () => {
  const hidden = new Set(['a']);
  assert.equal(visibilityState(['b', 'c'], hidden), 'all');
  assert.equal(visibilityState(['a', 'b'], hidden), 'some');
  assert.equal(visibilityState(['a'], hidden), 'none');
});

test('toggleTrackable flips an existing entry and keeps the rest', () => {
  const defs = [
    { icon: 'chest', color: 'red', label: 'Chest', category: 'LOOT', trackable: false, minZoom: 50 },
    { icon: 'star', color: 'blue', label: 'Star', category: '', trackable: true, minZoom: 0 },
  ];
  const on = toggleTrackable(defs, { color: 'red:chest' }, 'x');
  assert.equal(on[0].trackable, true);
  assert.equal(on[0].minZoom, 50);
  assert.equal(on[0].label, 'Chest');
  assert.equal(on[1], defs[1]);
  assert.equal(defs[0].trackable, false); // input untouched
  assert.equal(toggleTrackable(on, { color: 'red:chest' })[0].trackable, false);
});

test('toggleTrackable appends a trackable entry when the type has none', () => {
  const out = toggleTrackable([], { color: 'green:flag' }, 'Flag');
  assert.deepEqual(out, [{ icon: 'flag', color: 'green', label: 'Flag', category: '', trackable: true, minZoom: 0 }]);
  assert.equal(toggleTrackable(undefined, { color: null }, 'Pin')[0].icon, 'location');
});
