'use client';

// A searchable list of the data note's skills, or a slot's items: a dropdown at
// its button, a bottom sheet on a phone. It is a popover in the top layer, so
// neither a scrolling frame nor a modal clips it, while it stays where it is in
// the DOM (a modal's focus trap and Escape keep working).
//   anchor()       what the dropdown sits at
//   opener()       the button that opened it, which also closes it
//   label, noun    what is picked: "Skill for this slot", "skills"
//   entries        { name, mods, max?, fill?, group?, icon?, notes? }; with none,
//                  `children` (why, and what to do) show instead, per `stage`
//   groups         group names, in order
//   stats          the build's attribute stats, for the pills
//   filterStats    attributes offered as chips
//   tuck           colour and attribute chips stay behind a "Filters" button
//   current, used  the picked name, and the nameKeys the build has
//   recent         storage key of the recent picks
//   icon(entry)    a picture before the name
//   onPick(name), onClear
//   onClose(focus) focus is true when it should go back to the opener
//   edit           { label, icon, run, popup } in the footer
//   create         { label(query), run(query, group) } when nothing matches

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Button, IconButton, Input, Tooltip, VisuallyHidden } from '@chakra-ui/react';
import { FiFilter, FiX } from 'react-icons/fi';
import CatalogRow from '@/components/builds/CatalogRow';
import FilterChips from '@/components/builds/FilterChips';
import { fillName } from '@/components/builds/FillPicker';
import { useMediaQuery } from '@/components/builds/useBuild';
import { nameKey } from '@/utils/buildCalc.mjs';
import { addRecent, facets, pickerRows, readRecent } from '@/utils/catalogSearch.mjs';

const GAP = 6;
const EDGE = 8;
const MAX_HEIGHT = 440;
const PAGE = 10;
const SHEET = '(max-width: 640px)'; // the same as the .sheet rules' phones

export default function CatalogPicker({
  anchor, opener, label, noun, entries, stage, groups = [], stats, filterStats = [], tuck, current = '', used, recent,
  icon, onPick, onClear, onClose, edit, create, children,
}) {
  const id = useId();
  const ref = useRef(null);
  const panelRef = useRef(null);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const stepped = useRef(false); // the highlight moved by key, so follow it
  const sheet = useMediaQuery(SHEET);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const [fill, setFill] = useState('');
  const [statKey, setStatKey] = useState('');
  const [more, setMore] = useState(false); // the tucked filters show
  const [active, setActive] = useState(null); // nameKey of the highlighted row; null: the first
  const [recents] = useState(() => (recent ? readRecent(recent) : []));

  const list = entries.length > 0;
  const offered = facets(entries, groups, filterStats);
  const inGroup = offered.groups.find((g) => nameKey(g) === group) ?? '';
  const stat = offered.stats.find((s) => nameKey(s.name) === statKey) ?? null;
  const view = pickerRows(entries, { query, group: inGroup, fill, stat, current, recent: recents });
  const at = Math.max(0, view.rows.findIndex((e) => nameKey(e.name) === active));
  const highlighted = view.rows[at];
  const optionId = (entry) => `${id}-${view.rows.indexOf(entry)}`;

  const pick = (entry) => {
    if (recent) addRecent(recent, entry.name);
    onPick(entry.name);
  };
  // A changed search or filter starts again at the first match.
  const filter = (set, value) => {
    set(value);
    setActive(null);
    if (listRef.current) listRef.current.scrollTop = 0;
  };

  // Under the button, or above it when there is more room there; always on screen.
  const place = () => {
    const layer = ref.current;
    if (!layer) return;
    const { style } = layer;
    if (sheet) {
      // The visible part of the window: iOS lays its keyboard over the page.
      const visible = window.visualViewport;
      style.left = style.bottom = style.maxHeight = '';
      style.top = visible ? `${visible.offsetTop}px` : '';
      style.height = visible ? `${visible.height}px` : '';
      return;
    }
    const node = anchor();
    if (!node) return;
    const box = node.getBoundingClientRect();
    // A sphere's label hangs below its node.
    const bottom = Math.max(box.bottom, node.querySelector('.build-orb-label')?.getBoundingClientRect().bottom ?? 0);
    const below = window.innerHeight - bottom - GAP - EDGE;
    const above = box.top - GAP - EDGE;
    // By room alone, so typing never flips it; the near edge stays at the button.
    const down = below >= 320 || below >= above;
    const height = Math.min(MAX_HEIGHT, window.innerHeight - 2 * EDGE, Math.max(160, down ? below : above));
    style.height = '';
    style.maxHeight = `${height}px`;
    style.top = down ? `${Math.max(EDGE, Math.min(window.innerHeight - height - EDGE, bottom + GAP))}px` : 'auto';
    style.bottom = down ? 'auto' : `${Math.max(EDGE, window.innerHeight - box.top + GAP)}px`;
    const left = box.left + box.width / 2 - layer.offsetWidth / 2;
    style.left = `${Math.max(EDGE, Math.min(document.documentElement.clientWidth - layer.offsetWidth - EDGE, left))}px`;
  };
  const latest = useRef();
  latest.current = { place, opener, onClose };

  useLayoutEffect(() => { ref.current.showPopover?.(); }, []);
  // After every render: the entries may arrive late.
  useLayoutEffect(place);
  useEffect(() => {
    // Scrolling the list itself moves nothing.
    const again = (e) => { if (!(e.target instanceof Node && ref.current.contains(e.target))) latest.current.place(); };
    const outside = (e) => {
      // The button that opened it closes it itself.
      if (!ref.current.contains(e.target) && !latest.current.opener()?.contains(e.target)) latest.current.onClose(false);
    };
    const visible = window.visualViewport;
    window.addEventListener('scroll', again, true);
    window.addEventListener('resize', again);
    visible?.addEventListener('resize', again);
    visible?.addEventListener('scroll', again);
    document.addEventListener('pointerdown', outside, true);
    return () => {
      window.removeEventListener('scroll', again, true);
      window.removeEventListener('resize', again);
      visible?.removeEventListener('resize', again);
      visible?.removeEventListener('scroll', again);
      document.removeEventListener('pointerdown', outside, true);
    };
  }, []);

  // Start in the search field, or on the first button, also once loading is over.
  // In the click's own commit, or a phone wouldn't raise its keyboard.
  useLayoutEffect(() => {
    const now = document.activeElement;
    if (ref.current.contains(now) && now !== panelRef.current) return;
    const first = list ? inputRef.current : panelRef.current.querySelector('.build-catalog-help button');
    (first ?? panelRef.current).focus({ preventScroll: true });
  }, [list, stage]);

  useEffect(() => {
    if (!stepped.current) return;
    stepped.current = false;
    const box = listRef.current;
    const row = box?.querySelector('.active');
    if (!row) return;
    const frame = box.getBoundingClientRect();
    const { top, bottom } = row.getBoundingClientRect();
    if (at === 0) box.scrollTop = 0; // with the section's label
    else if (top < frame.top) box.scrollTop -= frame.top - top;
    else if (bottom > frame.bottom) box.scrollTop += bottom - frame.bottom;
  });

  const onKeyDown = (e) => {
    if (e.nativeEvent.isComposing) return;
    const done = () => {
      e.preventDefault();
      e.stopPropagation(); // not also the modal around it
    };
    if (e.key === 'Escape') {
      done();
      if (query) {
        filter(setQuery, '');
        inputRef.current?.focus();
      } else onClose(true);
      return;
    }
    const buttons = [...ref.current.querySelectorAll('input, button:not(:disabled)')];
    if (e.key === 'Tab') {
      // Tabbing past either end closes it.
      const edge = e.shiftKey ? buttons[0] : buttons.at(-1);
      if (!edge || document.activeElement === edge || document.activeElement === panelRef.current) {
        done();
        onClose(true);
      }
      return;
    }
    if (!list) {
      const i = buttons.indexOf(document.activeElement);
      const to = { ArrowDown: (i + 1) % buttons.length, ArrowUp: i <= 0 ? buttons.length - 1 : i - 1 }[e.key];
      if (to === undefined || !buttons.length) return;
      e.preventDefault();
      buttons[to].focus();
      return;
    }
    if (e.target !== inputRef.current) return;
    const last = view.rows.length - 1;
    const to = {
      ArrowDown: at >= last ? 0 : at + 1,
      ArrowUp: at <= 0 ? last : at - 1,
      PageDown: Math.min(last, at + PAGE),
      PageUp: Math.max(0, at - PAGE),
      // With text in the field they move the caret.
      ...(query ? {} : { Home: 0, End: last }),
    }[e.key];
    if (to !== undefined) {
      e.preventDefault();
      if (!view.rows[to]) return;
      stepped.current = true;
      setActive(nameKey(view.rows[to].name));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (highlighted) pick(highlighted);
    }
  };

  const toggle = (value, now, set) => () => filter(set, now === value ? '' : value);
  const groupChips = offered.groups.length ? [
    { key: '', label: 'All', pressed: !inGroup, toggle: () => filter(setGroup, '') },
    ...offered.groups.map((name) => ({
      key: nameKey(name), label: name, pressed: inGroup === name, toggle: toggle(nameKey(name), group, setGroup),
    })),
  ] : [];
  const statChips = offered.stats.map((s) => ({
    key: `stat:${nameKey(s.name)}`, label: s.name, pressed: stat === s, toggle: toggle(nameKey(s.name), statKey, setStatKey),
  }));
  const fillChips = offered.fills.map((value) => ({
    key: `fill:${value}`, label: fillName(value), fill: value, pressed: fill === value, toggle: toggle(value, fill, setFill),
  }));
  // Hidden filters are never left on.
  const showMore = () => {
    if (more) {
      filter(setFill, '');
      setStatKey('');
    }
    setMore(!more);
  };

  const close = sheet && (
    <IconButton size="sm" variant="ghost" flexShrink={0} icon={<FiX size={16} />} aria-label="Close" title="Close"
      onClick={() => onClose(true)} />
  );

  return (
    <div ref={ref} popover="manual" className={`build-catalog${sheet ? ' sheet' : ''}`} onKeyDown={onKeyDown}
      // A tap beside the sheet closes it; nothing behind hears of clicks in here.
      onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(true); }}>
      <div ref={panelRef} className="build-catalog-panel" role="dialog" aria-label={label} tabIndex={-1}>
        {!list && (
          <>
            {sheet && <div className="build-catalog-head build-row"><span className="build-item-name">{label}</span><span className="build-push">{close}</span></div>}
            <div className="build-catalog-help">{children}</div>
          </>
        )}
        {list && (
          <>
            <div className="build-catalog-head">
              <div className="build-row">
                <Input ref={inputRef} size="sm" className="build-field" role="combobox" aria-expanded="true"
                  aria-controls={`${id}-list`} aria-autocomplete="list"
                  aria-activedescendant={highlighted ? optionId(highlighted) : undefined}
                  aria-label={`Search ${noun}`} placeholder={`Search ${noun}…`} value={query}
                  autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} enterKeyHint="done"
                  onChange={(e) => filter(setQuery, e.target.value)} />
                {tuck && (fillChips.length > 0 || statChips.length > 0) && (
                  <Tooltip label="Filter by colour or attribute" hasArrow placement="top" openDelay={300}
                    isDisabled={sheet}>
                    <IconButton size="sm" variant={more ? 'primary' : 'ghost'} flexShrink={0} icon={<FiFilter size={14} />}
                      aria-label="Filters" aria-expanded={more} onMouseDown={(e) => e.preventDefault()} onClick={showMore} />
                  </Tooltip>
                )}
                {close}
              </div>
              <FilterChips label={tuck ? 'Group' : 'Attribute'} chips={tuck ? groupChips : statChips} />
              {tuck && more && <FilterChips label="Colour and attribute" chips={[...fillChips, ...statChips]} />}
            </div>
            <div ref={listRef} className="build-catalog-list">
              <div id={`${id}-list`} role="listbox" aria-label={label}>
                {view.sections.map((section) => (
                  <div key={section.key} role="group" aria-labelledby={`${id}-${section.key}`}>
                    <div id={`${id}-${section.key}`} role="presentation" className="build-catalog-label">{section.label}</div>
                    {section.rows.map((entry) => {
                      const key = nameKey(entry.name);
                      return (
                        <div key={key} id={optionId(entry)} role="option" aria-selected={key === nameKey(current)}
                          className={`build-catalog-option${entry === highlighted ? ' active' : ''}`}
                          title={entry.notes || undefined} onMouseDown={(e) => e.preventDefault()}
                          onMouseMove={() => { if (entry !== highlighted) setActive(key); }} onClick={() => pick(entry)}>
                          <CatalogRow entry={entry} stats={stats} icon={icon?.(entry)} used={used?.has(key)} />
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
              {view.hidden > 0 && <div className="build-catalog-empty build-muted">{view.hidden} more. Type to narrow the list.</div>}
              {view.total === 0 && (
                <div className="build-catalog-empty">
                  <span className="build-muted">No matching {noun}.</span>
                  {create && query.trim() && (
                    <Button size="xs" variant="secondary" maxW="100%" onClick={() => create.run(query.trim(), inGroup)}>
                      <span className="build-catalog-clip">{create.label(query.trim())}</span>
                    </Button>
                  )}
                </div>
              )}
              <VisuallyHidden role="status">{query || inGroup || fill || stat ? `${view.total} matches` : ''}</VisuallyHidden>
            </div>
            {((current && onClear) || edit) && (
              <div className="build-catalog-head foot build-row">
                {current && onClear && <Button size="xs" variant="ghost" onClick={onClear}>Clear slot</Button>}
                {edit && (
                  <Button size="xs" variant="ghost" className="build-push" leftIcon={edit.icon}
                    aria-haspopup={edit.popup} onClick={edit.run}>
                    {edit.label}
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
