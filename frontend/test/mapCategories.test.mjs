import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PIN_COLORS, PIN_TYPE_IDS, OTHER_GROUP, UNCATEGORISED,
  styleString, iconAttachmentId, legendKeyOf, decoratePins,
  isSafeIconSrc, withIconSrc, escapeAttr,
  buildCategoryLegend, groupCategoryLegend, minZoomByCategory, trackableKeySet,
  translateHiddenTypes, categoryChips, migrateQuickKey, groupPinsByMap,
  uncategorisedStyles, planTrackToggle, typeMatches, moveItem,
} from '../src/utils/mapCategories.mjs';

const cat = (id, extra = {}) => ({
  id, label: `C${id}`, group_name: '', color: 'blue', icon: 'location',
  trackable: false, min_zoom: 0, sort_order: id, ...extra,
});
const pin = (id, color, extra = {}) => ({ id, map_id: 1, label: `P${id}`, color, found: false, ...extra });

test('PIN_COLORS and PIN_TYPE_IDS match constants/pins.js', () => {
  const src = readFileSync(new URL('../src/constants/pins.js', import.meta.url), 'utf8');
  const colors = /export const PIN_COLORS = \[([^\]]*)\]/.exec(src)[1].match(/'([^']+)'/g).map(s => s.slice(1, -1));
  assert.deepEqual(PIN_COLORS, colors);
  const types = src.slice(src.indexOf('export const PIN_TYPES'), src.indexOf('export function parsePinStyle'));
  const ids = [...types.matchAll(/^\s{4}id: '([a-z]+)',/gm)].map(m => m[1]);
  assert.deepEqual(PIN_TYPE_IDS, ids);
});

test('styleString parity table (same rows as the backend test)', () => {
  const rows = [
    [{ color: 'blue', icon: 'location' }, 'blue:location'],
    [{ color: 'red', icon: 'treasure' }, 'red:treasure'],
    [{ color: 'orange', icon: 'att:12' }, 'orange:location'],
    [{ color: 'green', icon: 'att:1' }, 'green:location'],
  ];
  for (const [c, want] of rows) assert.equal(styleString(c), want);
});

test('iconAttachmentId', () => {
  assert.equal(iconAttachmentId('att:12'), 12);
  assert.equal(iconAttachmentId('att:123456789'), 123456789);
  for (const bad of ['location', 'att:0', 'att:01', 'att:-1', 'att:1e3', 'att:1234567890', 'ATT:1', 'att:', null, undefined, 5]) {
    assert.equal(iconAttachmentId(bad), null, String(bad));
  }
});

test('legendKeyOf and decoratePins', () => {
  assert.equal(legendKeyOf({ category_id: 7, color: 'red:quest' }), 'c:7');
  assert.equal(legendKeyOf({ category_id: null, color: 'red:quest' }), 'u:red:quest');
  assert.equal(legendKeyOf({ color: 'red' }), 'u:red:location');
  assert.equal(legendKeyOf({}), 'u:blue:location');
  const byId = new Map([[7, cat(7)]]);
  assert.equal(legendKeyOf({ category_id: 8, color: 'red:quest' }, byId), 'u:red:quest', 'stale id');

  const withImg = cat(9, { icon: 'att:3', icon_src: 'https://api.example/uploads/games/1/icons/a.png' });
  const out = decoratePins(
    [pin(1, 'blue:location', { category_id: 7 }), pin(2, 'red:quest'), pin(3, 'x:y', { category_id: 9 }), pin(4, 'blue:location', { category_id: 99 })],
    new Map([[7, cat(7)], [9, withImg]]),
  );
  assert.deepEqual(out.map(p => p.legendKey), ['c:7', 'u:red:quest', 'c:9', 'u:blue:location']);
  assert.deepEqual(out.map(p => p.categoryId), [7, null, 9, null]);
  assert.deepEqual(out.map(p => p.iconSrc), [null, null, withImg.icon_src, null]);
  assert.equal(out[0].label, 'P1');
});

test('decoratePins does not mutate and accepts arrays and objects', () => {
  const pins = [pin(1, 'blue:location', { category_id: 7 })];
  const out = decoratePins(pins, [cat(7)]);
  assert.equal(out[0].legendKey, 'c:7');
  assert.equal('legendKey' in pins[0], false);
  assert.equal(decoratePins(pins, { 7: cat(7) })[0].categoryId, 7);
});

const BASE = 'https://api.example';
const GOOD = '/uploads/games/12/icons/3f2a-9b.png';

test('isSafeIconSrc accepts stored icon URLs', () => {
  assert.equal(isSafeIconSrc(BASE + GOOD), true);
  assert.equal(isSafeIconSrc('http://100.64.0.1:3002' + GOOD), true);
  assert.equal(isSafeIconSrc(BASE + '/uploads/games/1/icons/a.JPEG'.replace('JPEG', 'jpeg')), true);
  assert.equal(isSafeIconSrc(BASE + '/uploads/games/1/icons/a.webp'), true);
});

test('isSafeIconSrc rejects hostile and malformed input', () => {
  const bad = [
    'javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)',
    'data:image/png;base64,AAAA', 'data:text/html,<script>1</script>',
    'blob:https://api.example/abc', 'file:///etc/passwd', 'ftp://api.example' + GOOD,
    '//evil.example' + GOOD, GOOD, '/uploads/games/1/icons/a.png', '', null, undefined, 42, {},
    BASE + '/uploads/../uploads/games/1/icons/../../../etc/passwd.png',
    BASE + '/uploads/games/1/icons/../../x.png',
    BASE + '/uploads/games/1/icons/%2e%2e/x.png',
    BASE + '/uploads/games/1/icons/a%2fb.png',
    BASE + '/uploads/games/1/icons/a"onerror="x.png',
    BASE + '/uploads/games/1/icons/a<b.png',
    BASE + '/uploads/games/1/icons/a>b.png',
    BASE + "/uploads/games/1/icons/a'b.png",
    BASE + '/uploads/games/1/icons/a`b.png',
    BASE + '/uploads/games/1/icons/a b.png',
    BASE + '/uploads/games/1/icons/a\tb.png',
    BASE + '/uploads/games/1/icons/a\nb.png',
    BASE + '/uploads/games/1/icons/a\\b.png',
    BASE + '/uploads/games/1/notes/a.png',
    BASE + '/uploads/games/1/maps/a.png',
    BASE + '/uploads/games/x/icons/a.png',
    BASE + '/uploads/games/1/icons/a.svg',
    BASE + '/uploads/games/1/icons/a.html',
    BASE + '/uploads/games/1/icons/a.png.html',
    BASE + '/uploads/games/1/icons/.png',
    BASE + '/uploads/games/1/icons/sub/a.png',
    BASE + GOOD + '?x=1', BASE + GOOD + '?', BASE + GOOD + '#frag', BASE + GOOD + '#',
    'https://user:pw@api.example' + GOOD, 'https://user@api.example' + GOOD,
    'https://api.example"onload="x' + GOOD,
    'https://api.example' + GOOD + '"',
    'https://x.example/evil/uploads/games/1/icons/a.png',
    'a'.repeat(3000),
  ];
  for (const b of bad) assert.equal(isSafeIconSrc(b), false, JSON.stringify(b));
});

test('withIconSrc builds a vetted URL or null', () => {
  const c = { id: 1, icon: 'att:3', icon_url: GOOD };
  assert.equal(withIconSrc(c, BASE).icon_src, BASE + GOOD);
  assert.equal(withIconSrc(c, BASE + '/').icon_src, BASE + GOOD);
  assert.equal(withIconSrc(c, BASE + '///').icon_src, BASE + GOOD);
  assert.equal(withIconSrc(c, 'http://100.64.0.1:3002').icon_src, 'http://100.64.0.1:3002' + GOOD);
  assert.equal(withIconSrc(c, BASE).id, 1);
  assert.equal('icon_src' in c, false, 'input not mutated');

  const badUrls = [
    null, undefined, '', 42, 'javascript:alert(1)', '//evil.example/uploads/games/1/icons/a.png',
    'https://evil.example' + GOOD, '/uploads/../uploads/games/1/icons/a.png',
    '/uploads/games/1/icons/a".png', '/uploads/games/1/icons/a<b>.png',
    '/uploads/games/1/notes/a.png', '/uploads/games/1/icons/a.png?x=1', '/uploads/games/1/icons/a.png#x',
    '/uploads/games/1/icons/a.svg', '@evil.example/uploads/games/1/icons/a.png',
  ];
  for (const u of badUrls) assert.equal(withIconSrc({ icon_url: u }, BASE).icon_src, null, String(u));

  for (const base of [null, undefined, '', 'javascript:alert(1)', 'data:text/html,x', 'ftp://x', '//evil', 'https://u:p@h', 'https://h?x=', 'https://h/"', 42]) {
    assert.equal(withIconSrc(c, base).icon_src, null, String(base));
  }
  // userinfo smuggled through the base
  assert.equal(withIconSrc({ icon_url: GOOD }, 'https://evil.example@').icon_src, null);
  assert.equal(withIconSrc(null, BASE), null);
});

test('escapeAttr', () => {
  assert.equal(escapeAttr('plain-1_2.png'), 'plain-1_2.png');
  assert.equal(escapeAttr(`a"b'c<d>e&f\`g`), 'a&quot;b&#39;c&lt;d&gt;e&amp;f&#96;g');
  assert.equal(escapeAttr('&amp;'), '&amp;amp;');
  assert.equal(escapeAttr('" onerror="alert(1)'), '&quot; onerror=&quot;alert(1)');
  assert.equal(escapeAttr('<img src=x onerror=1>'), '&lt;img src=x onerror=1&gt;');
  assert.equal(escapeAttr(null), '');
  assert.equal(escapeAttr(undefined), '');
  assert.equal(escapeAttr(5), '5');
});

const cats = [
  cat(1, { label: 'Chest', group_name: 'Loot', color: 'red', icon: 'treasure', trackable: true, sort_order: 1 }),
  cat(2, { label: 'Boss', group_name: '', color: 'purple', icon: 'battle', sort_order: 2 }),
  cat(3, { label: 'Gem', group_name: 'Loot', color: 'green', icon: 'att:5', icon_src: 'https://a.example/uploads/games/1/icons/g.png', trackable: true, sort_order: 3 }),
  cat(4, { label: 'Note', group_name: 'Lore', color: 'blue', icon: 'quest', sort_order: 4 }),
];

test('buildCategoryLegend: order, zero rows, found only for trackable, uncategorised', () => {
  const pins = [
    pin(1, 'red:treasure', { category_id: 1, found: true }),
    pin(2, 'red:treasure', { category_id: 1 }),
    pin(3, 'purple:battle', { category_id: 2, found: true }),
    pin(4, 'green:location', { category_id: 3, found: true }),
    pin(5, 'blue:location', { label: 'Cave' }),
    pin(6, 'blue:location', { label: 'Cave' }),
    pin(7, 'blue:location', { label: 'Camp' }),
    pin(8, 'red', { label: 'Old' }),
    pin(9, 'red:treasure', { category_id: 404, label: 'Stale' }),
  ];
  const e = buildCategoryLegend(pins, [cats[3], cats[0], cats[2], cats[1]]); // shuffled input
  assert.deepEqual(e.map(x => x.key), ['c:1', 'c:2', 'c:3', 'c:4', 'u:blue:location', 'u:red:location', 'u:red:treasure']);
  assert.deepEqual(e[0], {
    key: 'c:1', categoryId: 1, name: 'Chest', group: 'Loot', color: 'red', icon: 'treasure',
    iconSrc: null, trackable: true, count: 2, found: 1,
  });
  assert.equal(e[1].group, OTHER_GROUP);
  assert.equal(e[1].found, 0, 'found not counted for a non-trackable type');
  assert.equal(e[1].count, 1);
  assert.equal(e[2].iconSrc, 'https://a.example/uploads/games/1/icons/g.png');
  assert.equal(e[3].count, 0);
  const u = e[4];
  assert.deepEqual([u.categoryId, u.name, u.group, u.trackable, u.count, u.found, u.iconSrc], [null, 'Cave', UNCATEGORISED, false, 3, 0, null]);
  assert.equal(e[6].name, 'Stale');
});

test('buildCategoryLegend with no categories', () => {
  const e = buildCategoryLegend([pin(1, 'red:quest')], []);
  assert.equal(e.length, 1);
  assert.equal(e[0].key, 'u:red:quest');
  assert.deepEqual(buildCategoryLegend([], []), []);
  assert.deepEqual(buildCategoryLegend(null, null), []);
});

test('groupCategoryLegend: group order, Other then Uncategorised last, query', () => {
  const entries = buildCategoryLegend([pin(1, 'blue:location'), pin(2, 'red:quest', { category_id: 4 })], cats);
  const g = groupCategoryLegend(entries);
  assert.deepEqual(g.map(x => x.group), ['Loot', 'Lore', OTHER_GROUP, UNCATEGORISED]);
  assert.deepEqual(g[0].rows.map(r => r.key), ['c:1', 'c:3']);

  // a group first seen after Other still sorts before it
  const rev = groupCategoryLegend([
    { name: 'A', group: OTHER_GROUP }, { name: 'B', group: UNCATEGORISED }, { name: 'C', group: 'Zed' },
  ]);
  assert.deepEqual(rev.map(x => x.group), ['Zed', OTHER_GROUP, UNCATEGORISED]);

  assert.deepEqual(groupCategoryLegend(entries, 'chest').map(x => x.group), ['Loot']);
  assert.deepEqual(groupCategoryLegend(entries, 'LOOT').map(x => x.rows.length), [2]);
  assert.deepEqual(groupCategoryLegend(entries, 'uncat').map(x => x.group), [UNCATEGORISED]);
  assert.deepEqual(groupCategoryLegend(entries, 'zzz'), []);
  assert.deepEqual(groupCategoryLegend([], ''), []);
});

test('minZoomByCategory and trackableKeySet', () => {
  const list = [cat(1, { min_zoom: 150 }), cat(2), cat(3, { min_zoom: 0, trackable: true }), cat(4, { trackable: 'yes' })];
  const m = minZoomByCategory(list);
  assert.deepEqual([...m], [['c:1', 150]]);
  assert.equal(m.get('c:2') || 0, 0);
  assert.deepEqual([...trackableKeySet(list)], ['c:3']);
  assert.equal(minZoomByCategory(null).size, 0);
  assert.equal(trackableKeySet(undefined).size, 0);
});

test('translateHiddenTypes', () => {
  const list = [
    cat(1, { color: 'red', icon: 'treasure' }),
    cat(2, { color: 'red', icon: 'treasure' }),
    cat(3, { color: 'green', icon: 'att:5' }),
    cat(4, { color: 'blue', icon: 'quest' }),
  ];
  assert.deepEqual(
    translateHiddenTypes(['red:treasure', 'blue:battle', 'green:location', 'red:treasure'], list),
    ['c:1', 'c:2', 'u:red:treasure', 'u:blue:battle', 'c:3', 'u:green:location'],
  );
  assert.deepEqual(translateHiddenTypes([], list), []);
  assert.deepEqual(translateHiddenTypes(null, list), []);
  assert.deepEqual(translateHiddenTypes(['blue:quest', 5, '', null], []), ['u:blue:quest']);
});

test('categoryChips', () => {
  const chips = categoryChips([cats[1], cats[2], cats[0]]);
  assert.deepEqual(chips.map(c => c.key), ['c:1', 'c:2', 'c:3']);
  assert.deepEqual(chips[0], {
    key: 'c:1', id: 1, label: 'Chest', group: 'Loot', color: 'red', icon: 'treasure', iconSrc: null, trackable: true,
  });
  assert.equal(chips[2].iconSrc, 'https://a.example/uploads/games/1/icons/g.png');
  assert.deepEqual(categoryChips(null), []);
});

test('migrateQuickKey', () => {
  assert.equal(migrateQuickKey('c:2', cats), 'c:2');
  assert.equal(migrateQuickKey('c:99', cats), null);
  assert.equal(migrateQuickKey('red:treasure', cats), 'c:1');
  assert.equal(migrateQuickKey('green:location', cats), 'c:3', 'image type draws as green:location');
  assert.equal(migrateQuickKey('red:skull', cats), null);
  assert.equal(migrateQuickKey('u:red:treasure', cats), null);
  assert.equal(migrateQuickKey(null, cats), null);
  assert.equal(migrateQuickKey('', cats), null);
  assert.equal(migrateQuickKey(12, cats), null);
  const dup = [cat(5, { color: 'red', icon: 'treasure', sort_order: 2 }), cat(6, { color: 'red', icon: 'treasure', sort_order: 1 })];
  assert.equal(migrateQuickKey('red:treasure', dup), 'c:6', 'first in sort order wins');
});

test('groupPinsByMap keeps empty maps and drops unknown maps', () => {
  const pins = [pin(1, 'a', { map_id: 2 }), pin(2, 'a', { map_id: 1 }), pin(3, 'a', { map_id: 2 }), pin(4, 'a', { map_id: 9 })];
  const g = groupPinsByMap(pins, [1, 2, 3]);
  assert.deepEqual(g[1].map(p => p.id), [2]);
  assert.deepEqual(g[2].map(p => p.id), [1, 3]);
  assert.deepEqual(g[3], []);
  assert.equal(9 in g, false);
  assert.deepEqual(groupPinsByMap(null, [1]), { 1: [] });
  assert.deepEqual(groupPinsByMap([], []), {});
});

test('uncategorisedStyles', () => {
  const pins = [
    pin(1, 'blue:quest', { label: 'Note' }),
    pin(2, 'red:treasure', { label: 'Chest' }), pin(3, 'red:treasure', { label: 'Chest' }), pin(4, 'red:treasure', { label: 'Box' }),
    pin(5, 'red:treasure', { category_id: 1 }),
    pin(6, 'red:treasure', { category_id: 404, label: 'Stale' }),
    pin(7, 'green:location', { label: 'Gem' }),
    pin(8, 'blue'),
  ];
  const out = uncategorisedStyles(pins, cats);
  assert.deepEqual(out.map(o => o.key), ['u:red:treasure', 'u:blue:quest', 'u:green:location', 'u:blue:location']);
  assert.deepEqual(out[0], {
    key: 'u:red:treasure', style: 'red:treasure', color: 'red', icon: 'treasure', count: 4, label: 'Chest', adoptCategoryId: 1,
  });
  assert.equal(out[1].adoptCategoryId, 4);
  assert.equal(out[2].adoptCategoryId, null, 'image types are never adopt targets');
  assert.equal(out[3].adoptCategoryId, null);
  assert.deepEqual(uncategorisedStyles([], cats), []);
});

test('planTrackToggle: patch, adopt, create', () => {
  assert.deepEqual(planTrackToggle(pin(1, 'red:treasure', { category_id: 1 }), cats, []), { action: 'patch', id: 1, trackable: false });
  assert.deepEqual(planTrackToggle(pin(1, 'purple:battle', { category_id: 2 }), cats, []), { action: 'patch', id: 2, trackable: true });

  // adopt: type exists, not yet trackable -> also track
  assert.deepEqual(planTrackToggle(pin(2, 'purple:battle'), cats, []), { action: 'adopt', id: 2, alsoTrack: true });
  // adopt: type already trackable -> no extra patch
  assert.deepEqual(planTrackToggle(pin(2, 'red:treasure'), cats, []), { action: 'adopt', id: 1, alsoTrack: false });
  // a stale category id is treated as uncategorised
  assert.equal(planTrackToggle(pin(2, 'red:treasure', { category_id: 404 }), cats, []).action, 'adopt');

  const pins = [pin(1, 'orange:skull', { label: 'Skull' }), pin(2, 'orange:skull', { label: 'Bones' }), pin(3, 'orange:skull', { label: 'Bones' }), pin(4, 'orange:skull', { label: 'X', category_id: 1 })];
  assert.deepEqual(planTrackToggle(pins[0], cats, pins), {
    action: 'create', body: { label: 'Bones', color: 'orange', icon: 'skull', trackable: true },
  });
  // no label anywhere -> fallback, then the icon id
  const bare = { id: 9, color: 'red:quest', label: '' };
  assert.equal(planTrackToggle(bare, [], [], 'Quest').body.label, 'Quest');
  assert.equal(planTrackToggle(bare, [], []).body.label, 'quest');
  // an image-icon type with the same drawn style is not an adopt target
  const onlyImg = [cat(3, { color: 'green', icon: 'att:5' })];
  assert.equal(planTrackToggle(pin(1, 'green:location'), onlyImg, []).action, 'create');
  // bare legacy colour
  assert.deepEqual(planTrackToggle(pin(1, 'red', { label: 'Old' }), [], []).body, { label: 'Old', color: 'red', icon: 'location', trackable: true });
  // long labels are capped at the 80-char API limit
  assert.equal(planTrackToggle(pin(1, 'red:quest', { label: 'x'.repeat(200) }), [], []).body.label.length, 80);
});

test('typeMatches', () => {
  const chest = cats[0];
  assert.equal(typeMatches(pin(1, 'red:treasure', { category_id: 1 }), chest, 'ches'), true);
  assert.equal(typeMatches(pin(1, 'red:treasure', { category_id: 1 }), chest, 'CHEST'), true);
  assert.equal(typeMatches(pin(1, 'red:treasure', { category_id: 1 }), chest, 'loot'), true, 'group name');
  assert.equal(typeMatches(pin(1, 'red:treasure', { category_id: 1 }), chest, 'boss'), false);
  assert.equal(typeMatches(pin(1, 'red:treasure', { category_id: 1 }), chest, 'uncategorised'), false);
  assert.equal(typeMatches(pin(1, 'red:treasure'), undefined, 'uncategorised'), true);
  assert.equal(typeMatches(pin(1, 'red:treasure'), null, 'Uncategorized'), true);
  assert.equal(typeMatches(pin(1, 'red:treasure'), null, 'treasure'), true, 'icon id for uncategorised');
  assert.equal(typeMatches(pin(1, 'red:treasure'), null, 'boss'), false);
  assert.equal(typeMatches(pin(1, 'red:treasure'), chest, ''), true);
  assert.equal(typeMatches(pin(1, 'red:treasure'), null, undefined), true);
});

test('moveItem', () => {
  const l = ['a', 'b', 'c'];
  assert.deepEqual(moveItem(l, 1, -1), ['b', 'a', 'c']);
  assert.deepEqual(moveItem(l, 1, 1), ['a', 'c', 'b']);
  assert.deepEqual(moveItem(l, 0, 2), ['b', 'c', 'a']);
  assert.deepEqual(moveItem(l, 0, -1), l);
  assert.deepEqual(moveItem(l, 2, 1), l);
  assert.deepEqual(moveItem(l, 5, -1), l);
  assert.deepEqual(moveItem(l, -1, 1), l);
  assert.deepEqual(moveItem(l, 1, 0), l);
  assert.deepEqual(moveItem(l, 1.5, 1), l);
  assert.notEqual(moveItem(l, 0, -1), l, 'always a copy');
  assert.deepEqual(l, ['a', 'b', 'c']);
  assert.deepEqual(moveItem(null, 0, 1), []);
});
