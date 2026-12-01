import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  PIN_COLORS, PIN_TYPE_IDS, parseId, iconAttachmentId, parseLegacyKey, styleString, STYLE_SQL,
  validateCategoryInput, normaliseLegacyDefault, resolvePinCategoryUpdate, MAP_CATEGORY_DDL,
} from '../src/mapCategories.js';

describe('allowlist parity with frontend/src/constants/pins.js', () => {
  test('colours and icon ids', () => {
    assert.deepEqual(PIN_COLORS, ['blue', 'red', 'green', 'yellow', 'purple', 'orange']);
    assert.deepEqual(PIN_TYPE_IDS, ['treasure', 'quest', 'exclamation', 'question', 'battle', 'location']);
  });
});

describe('parseId', () => {
  test('accepts positive ints and digit strings up to 2^31-1', () => {
    assert.equal(parseId(1), 1);
    assert.equal(parseId('42'), 42);
    assert.equal(parseId(2147483647), 2147483647);
    assert.equal(parseId('2147483647'), 2147483647);
  });
  test('rejects everything else', () => {
    for (const v of [0, -1, 1.5, 2147483648, '2147483648', '0', '01', '1e3', ' 1', '1 ', 'abc', '', null, undefined, true, [], {}, NaN, Infinity]) {
      assert.equal(parseId(v), null, String(v));
    }
  });
});

describe('iconAttachmentId', () => {
  test('valid and invalid', () => {
    assert.equal(iconAttachmentId('att:12'), 12);
    assert.equal(iconAttachmentId('att:123456789'), 123456789);
    for (const v of ['att:0', 'att:-1', 'att:1e3', 'att:1234567890', 'ATT:1', 'att:', 'att:01', 'treasure', null, 5]) {
      assert.equal(iconAttachmentId(v), null, String(v));
    }
  });
});

describe('parseLegacyKey', () => {
  test('extracts the game id', () => {
    assert.equal(parseLegacyKey('map_defaults_7'), 7);
    assert.equal(parseLegacyKey('map_defaults_123456789'), 123456789);
  });
  test('rejects other keys', () => {
    for (const v of ['map_defaults_', 'map_defaults_0', 'map_defaults_1234567890', 'map_defaults_1a',
      'map_hidden_types_1', 'xmap_defaults_1', 'map_defaults_-1', null, 5]) {
      assert.equal(parseLegacyKey(v), null, String(v));
    }
  });
});

// Same table as the frontend styleString test.
const STYLE_TABLE = [
  [{ color: 'blue', icon: 'location' }, 'blue:location'],
  [{ color: 'red', icon: 'treasure' }, 'red:treasure'],
  [{ color: 'green', icon: 'att:12' }, 'green:location'],
  [{ color: 'orange', icon: 'att:123456789' }, 'orange:location'],
  [{ color: 'purple', icon: 'battle' }, 'purple:battle'],
];

describe('styleString', () => {
  for (const [cat, expected] of STYLE_TABLE) {
    test(`${cat.color}/${cat.icon} -> ${expected}`, () => assert.equal(styleString(cat), expected));
  }
  test('STYLE_SQL mirrors the same rule', () => {
    const sql = STYLE_SQL('c');
    assert.match(sql, /c\.icon LIKE 'att:%'/);
    assert.match(sql, /c\.color \|\| ':location'/);
    assert.throws(() => STYLE_SQL('c; DROP TABLE x'));
  });
});

describe('validateCategoryInput (create)', () => {
  test('label required, defaults filled', () => {
    const r = validateCategoryInput({ label: '  Chest  ' });
    assert.equal(r.ok, true);
    assert.deepEqual(r.value, {
      label: 'Chest', group_name: '', color: 'blue', icon: 'location', trackable: false, min_zoom: 0,
    });
    assert.equal(validateCategoryInput({}).ok, false);
    assert.equal(validateCategoryInput({ label: '   ' }).ok, false);
    assert.equal(validateCategoryInput({ label: 5 }).ok, false);
  });
  test('non-object bodies fail', () => {
    for (const b of [null, undefined, 'x', 5, []]) assert.equal(validateCategoryInput(b).ok, false);
  });
  test('length limits error rather than truncate', () => {
    assert.equal(validateCategoryInput({ label: 'a'.repeat(80) }).ok, true);
    assert.equal(validateCategoryInput({ label: 'a'.repeat(81) }).ok, false);
    assert.equal(validateCategoryInput({ label: 'x', group_name: 'g'.repeat(60) }).ok, true);
    assert.equal(validateCategoryInput({ label: 'x', group_name: 'g'.repeat(61) }).ok, false);
    assert.equal(validateCategoryInput({ label: 'x', group_name: 5 }).ok, false);
    // code points, like Postgres char_length
    assert.equal(validateCategoryInput({ label: '😀'.repeat(80) }).ok, true);
  });
  test('group_name is trimmed', () => {
    assert.equal(validateCategoryInput({ label: 'x', group_name: ' Loot ' }).value.group_name, 'Loot');
  });
  test('colour and icon allowlists', () => {
    assert.equal(validateCategoryInput({ label: 'x', color: 'pink' }).ok, false);
    assert.equal(validateCategoryInput({ label: 'x', color: 5 }).ok, false);
    assert.equal(validateCategoryInput({ label: 'x', icon: 'sword' }).ok, false);
    for (const color of PIN_COLORS) assert.equal(validateCategoryInput({ label: 'x', color }).ok, true);
    for (const icon of PIN_TYPE_IDS) assert.equal(validateCategoryInput({ label: 'x', icon }).ok, true);
  });
  test('att: icons', () => {
    assert.equal(validateCategoryInput({ label: 'x', icon: 'att:12' }).ok, true);
    for (const icon of ['att:0', 'att:-1', 'att:1e3', 'att:1234567890', 'ATT:1']) {
      assert.equal(validateCategoryInput({ label: 'x', icon }).ok, false, icon);
    }
  });
  test('trackable must be a real boolean', () => {
    assert.equal(validateCategoryInput({ label: 'x', trackable: true }).value.trackable, true);
    for (const t of ['true', 1, 0, null, 'yes']) assert.equal(validateCategoryInput({ label: 'x', trackable: t }).ok, false);
  });
  test('min_zoom must be an integer 0..800', () => {
    assert.equal(validateCategoryInput({ label: 'x', min_zoom: 0 }).ok, true);
    assert.equal(validateCategoryInput({ label: 'x', min_zoom: 800 }).ok, true);
    for (const z of ['100', 801, -1, 1.5, null, NaN]) assert.equal(validateCategoryInput({ label: 'x', min_zoom: z }).ok, false, String(z));
  });
  test('sort_order and unknown keys are ignored', () => {
    const r = validateCategoryInput({ label: 'x', sort_order: 9, id: 3, user_id: 2, foo: 1 });
    assert.equal(r.ok, true);
    assert.equal('sort_order' in r.value, false);
    assert.equal('foo' in r.value, false);
    assert.equal('user_id' in r.value, false);
  });
  test('errors collect every problem', () => {
    const r = validateCategoryInput({ label: '', color: 'pink', icon: 'x' });
    assert.equal(r.ok, false);
    assert.ok(r.errors.length >= 3);
  });
});

describe('validateCategoryInput (partial)', () => {
  const p = (b) => validateCategoryInput(b, { partial: true });
  test('empty or only-ignored patch fails', () => {
    assert.equal(p({}).ok, false);
    assert.equal(p({ sort_order: 3, foo: 1 }).ok, false);
  });
  test('returns only supplied fields', () => {
    const r = p({ color: 'red' });
    assert.equal(r.ok, true);
    assert.deepEqual(r.value, { color: 'red' });
    assert.deepEqual(p({ label: ' A ', min_zoom: 5 }).value, { label: 'A', min_zoom: 5 });
  });
  test('supplied fields are still validated', () => {
    assert.equal(p({ label: '' }).ok, false);
    assert.equal(p({ icon: 'att:0' }).ok, false);
    assert.equal(p({ trackable: 'true' }).ok, false);
    assert.equal(p({ min_zoom: 801 }).ok, false);
  });
});

describe('normaliseLegacyDefault', () => {
  const base = { label: 'Chest', category: 'Loot', color: 'red', icon: 'treasure', trackable: true, minZoom: 150 };
  test('valid entry', () => {
    assert.deepEqual(normaliseLegacyDefault(base), {
      label: 'Chest', group_name: 'Loot', color: 'red', icon: 'treasure', trackable: true, min_zoom: 150,
    });
  });
  test('missing category and minZoom', () => {
    const r = normaliseLegacyDefault({ label: 'A', color: 'blue', icon: 'quest' });
    assert.equal(r.group_name, '');
    assert.equal(r.min_zoom, 0);
    assert.equal(r.trackable, false);
  });
  test('minZoom rounding and clamping', () => {
    const z = (minZoom) => normaliseLegacyDefault({ ...base, minZoom }).min_zoom;
    assert.equal(z(150.4), 150);
    assert.equal(z(150.5), 151);
    assert.equal(z(5000), 800);
    assert.equal(z(0), 0);
    assert.equal(z(-3), 0);
    assert.equal(z('200'), 0);
    assert.equal(z(NaN), 0);
    assert.equal(z(Infinity), 0);
    assert.equal(z(null), 0);
  });
  test('only a real true tracks', () => {
    for (const t of ['yes', 'true', 1, {}, [], null]) assert.equal(normaliseLegacyDefault({ ...base, trackable: t }).trackable, false);
  });
  test('unknown colour or icon, blank label, junk -> null', () => {
    assert.equal(normaliseLegacyDefault({ ...base, color: 'pink' }), null);
    assert.equal(normaliseLegacyDefault({ ...base, color: 'blue:location' }), null);
    assert.equal(normaliseLegacyDefault({ ...base, icon: 'sword' }), null);
    assert.equal(normaliseLegacyDefault({ ...base, label: '   ' }), null);
    assert.equal(normaliseLegacyDefault({ ...base, label: 5 }), null);
    for (const v of [null, undefined, 'x', 5, []]) assert.equal(normaliseLegacyDefault(v), null);
  });
  test('trims and truncates', () => {
    assert.equal(normaliseLegacyDefault({ ...base, label: '  hi ' }).label, 'hi');
    assert.equal(normaliseLegacyDefault({ ...base, label: 'a'.repeat(200) }).label.length, 80);
    assert.equal(normaliseLegacyDefault({ ...base, category: 'g'.repeat(100) }).group_name.length, 60);
    assert.equal(normaliseLegacyDefault({ ...base, category: ' Loot ' }).group_name, 'Loot');
  });
});

describe('resolvePinCategoryUpdate', () => {
  test('key absent keeps the current category', () => {
    assert.deepEqual(resolvePinCategoryUpdate(false, undefined, 7), { ok: true, action: 'keep', categoryId: 7 });
    assert.deepEqual(resolvePinCategoryUpdate(false, undefined, null), { ok: true, action: 'keep', categoryId: null });
    assert.deepEqual(resolvePinCategoryUpdate(false, undefined, undefined), { ok: true, action: 'keep', categoryId: null });
    // a stray value is irrelevant when the key is absent
    assert.equal(resolvePinCategoryUpdate(false, 'junk', 7).categoryId, 7);
  });
  test('null un-links', () => {
    assert.deepEqual(resolvePinCategoryUpdate(true, null, 7), { ok: true, action: 'unlink', categoryId: null });
  });
  test('an int sets', () => {
    assert.deepEqual(resolvePinCategoryUpdate(true, 9, 7), { ok: true, action: 'set', categoryId: 9 });
    assert.deepEqual(resolvePinCategoryUpdate(true, 9, null), { ok: true, action: 'set', categoryId: 9 });
  });
  test('anything else is invalid', () => {
    for (const v of [0, -1, 1.5, '5', 'abc', true, {}, [], undefined, NaN, 2147483648]) {
      const r = resolvePinCategoryUpdate(true, v, 7);
      assert.equal(r.ok, false, String(v));
      assert.equal(r.error, 'Unknown pin type.');
    }
  });
});

describe('MAP_CATEGORY_DDL', () => {
  test('is idempotent SQL in dependency order', () => {
    assert.ok(MAP_CATEGORY_DDL.length >= 7);
    for (const s of MAP_CATEGORY_DDL) assert.match(s, /IF NOT EXISTS/);
    const idx = (re) => MAP_CATEGORY_DDL.findIndex((s) => re.test(s));
    assert.ok(idx(/CREATE TABLE IF NOT EXISTS map_categories/) < idx(/ADD COLUMN IF NOT EXISTS category_id/));
    assert.ok(idx(/ON DELETE SET NULL/) >= 0);
  });
});

import { isValidPinStyle } from '../src/mapCategories.js';
test('isValidPinStyle accepts allowlisted color and color:icon only', () => {
  for (const ok of ['blue', 'red:treasure', 'orange:location']) assert.equal(isValidPinStyle(ok), true, ok);
  for (const bad of ['', 'pink', 'blue:', 'blue:att:3', 'blue:treasure:x', 'red;x', '<b>', null, 3, 'BLUE']) {
    assert.equal(isValidPinStyle(bad), false, String(bad));
  }
});
