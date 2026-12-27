'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, ModalOverlay, ModalContent, Input, Text } from '@chakra-ui/react';
import { FiSearch, FiMap, FiCheck } from 'react-icons/fi';
import { parsePinStyle, pinTypeLabel } from '@/constants/pins';
import { ptSidebarLabel } from '@/utils/playthroughs';
import { typeMatches, iconAttachmentId } from '@/utils/mapCategories.mjs';
import CategoryIcon from '@/components/map/CategoryIcon';

const MAX_RESULTS = 50;

// `is:` / `type:` tokens are pulled out of the query; whatever is left is the
// free text matched against labels and notes.
function parseQuery(raw) {
  const filters = { found: null, type: null };
  const words = [];
  raw.trim().split(/\s+/).filter(Boolean).forEach((w) => {
    const m = /^(is|type):(.+)$/i.exec(w);
    if (!m) { words.push(w.toLowerCase()); return; }
    const [, key, value] = m;
    if (key.toLowerCase() === 'is') {
      if (/^unfound$/i.test(value)) filters.found = false;
      else if (/^found$/i.test(value)) filters.found = true;
      else words.push(w.toLowerCase());
    } else {
      filters.type = value.toLowerCase();
    }
  });
  return { filters, text: words.join(' ') };
}

// Lower is better. A label match beats a note match, a prefix beats a hit
// anywhere, and the map already open wins ties — jumping across maps should be
// deliberate, not the default.
function score(entry, text, activeMapId, activeRegionId) {
  const label = (entry.pin.label || '').toLowerCase();
  const note  = (entry.pin.description || '').toLowerCase();
  let s;
  if (!text) s = 40;
  else if (label.startsWith(text)) s = 0;
  else if (label.includes(text)) s = 10;
  else if (entry.typeName.toLowerCase().includes(text)) s = 20;
  else if (note.includes(text)) s = 30;
  else return null;
  if (entry.map.id === activeMapId) return s;
  // Same region (base + floors) beats other maps; without region data, everything else is 1.
  return s + (activeRegionId != null && entry.regionId === activeRegionId ? 0.5 : 1);
}

// Category lookup accepting a Map, an array of categories, or an { id: category } object.
function toCategoryMap(c) {
  if (c instanceof Map) return c;
  if (Array.isArray(c)) return new Map(c.map(x => [x.id, x]));
  return new Map(Object.entries(c || {}).map(([k, v]) => [Number(k), v]));
}

// Find-a-marker palette: searches every pin in the game — not just the open map
// — and hands the chosen one back for the caller to switch to and fly at.
//
// Props:
//   isOpen, onClose   modal state
//   playthroughs      playthrough list
//   mapsByPt          { [ptId]: maps[] }
//   pinsByMap         { [mapId]: pins[] }
//   categoriesById    the game's pin types: Map, array or { id: category } object
//                     (replaces the old `mapDefaults` prop). Supplies each row's
//                     icon/colour, the `type:` filter and the trackable/found badge.
//   activeMapId       map currently open (wins ties in ranking)
//   mapLabelById      optional Map<mapId, label> (mapLabels from mapFloors.mjs): the "where"
//                     column shows "Base › Floor"; falls back to the map's name
//   regionIdByMap     optional Map<mapId, baseMapId>: maps in the open map's region rank
//                     after the open map and before other maps
//   onSelect          (pin, map, playthroughId) => void
// Keyboard: Ctrl+K and `/` open the palette (handled by the caller); arrows,
// Home/End, Enter and Esc work inside it.
export default function MapSearch({
  isOpen, onClose, playthroughs, mapsByPt, pinsByMap, categoriesById,
  activeMapId, onSelect, mapLabelById, regionIdByMap,
}) {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const listRef = useRef(null);

  // Every pin in the game, flattened once with the context each row displays.
  const entries = useMemo(() => {
    const cats = toCategoryMap(categoriesById);
    const out = [];
    (playthroughs || []).forEach((pt) => {
      (mapsByPt[pt.id] || []).forEach((map) => {
        (pinsByMap[map.id] || []).forEach((pin) => {
          const rawId = pin.category_id ?? pin.categoryId;
          const category = rawId === null || rawId === undefined || rawId === ''
            ? null : (cats.get(Number(rawId)) || null);
          const own = parsePinStyle(pin.color);
          const style = category
            ? {
                color: category.color,
                icon: category.icon,
                iconSrc: iconAttachmentId(category.icon) !== null ? (category.icon_src || null) : null,
              }
            : { color: own.color, icon: own.icon, iconSrc: null };
          out.push({
            pin, map, pt, style, category,
            regionId: regionIdByMap?.get(map.id) ?? map.id,
            typeName: category ? String(category.label || '') : pinTypeLabel(own.icon),
            trackable: !!category?.trackable,
          });
        });
      });
    });
    return out;
  }, [playthroughs, mapsByPt, pinsByMap, categoriesById, regionIdByMap]);

  const activeRegionId = activeMapId == null ? null : (regionIdByMap?.get(activeMapId) ?? activeMapId);

  const { filters, text } = useMemo(() => parseQuery(query), [query]);

  const results = useMemo(() => {
    const scored = [];
    for (const entry of entries) {
      if (filters.found !== null && !!entry.pin.found !== filters.found) continue;
      if (filters.type && !typeMatches(entry.pin, entry.category, filters.type)) continue;
      const s = score(entry, text, activeMapId, activeRegionId);
      if (s === null) continue;
      scored.push({ entry, s });
    }
    scored.sort((a, b) => a.s - b.s || a.entry.pin.id - b.entry.pin.id);
    return scored.slice(0, MAX_RESULTS).map(r => r.entry);
  }, [entries, filters.found, filters.type, text, activeMapId, activeRegionId]);

  const total = useMemo(() => {
    if (!filters.type && filters.found === null && !text) return entries.length;
    return entries.filter((entry) => {
      if (filters.found !== null && !!entry.pin.found !== filters.found) return false;
      if (filters.type && !typeMatches(entry.pin, entry.category, filters.type)) return false;
      return score(entry, text, activeMapId, activeRegionId) !== null;
    }).length;
  }, [entries, filters.found, filters.type, text, activeMapId, activeRegionId]);

  // A fresh query starts at the top; reopening starts clean.
  useEffect(() => { setCursor(0); }, [query]);
  useEffect(() => { if (isOpen) { setQuery(''); setCursor(0); } }, [isOpen]);

  // Keep the highlighted row in view as the cursor walks past the fold.
  useEffect(() => {
    const el = listRef.current?.querySelector('[data-active="true"]');
    el?.scrollIntoView({ block: 'nearest' });
  }, [cursor, results]);

  // The chip writes the same `is:unfound` token a keyboard user would type.
  const unfoundOnly = filters.found === false;
  const toggleUnfound = () => setQuery((q) => {
    const rest = q.split(/\s+/).filter((w) => w && !/^is:(un)?found$/i.test(w));
    if (unfoundOnly) return rest.join(' ');
    return rest.length ? `is:unfound ${rest.join(' ')}` : 'is:unfound ';
  });

  const choose = (entry) => {
    if (!entry) return;
    onClose();
    onSelect(entry.pin, entry.map, entry.pt.id);
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown')      { e.preventDefault(); setCursor(c => Math.min(c + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp')   { e.preventDefault(); setCursor(c => Math.max(c - 1, 0)); }
    else if (e.key === 'Home')      { e.preventDefault(); setCursor(0); }
    else if (e.key === 'End')       { e.preventDefault(); setCursor(results.length - 1); }
    else if (e.key === 'Enter')     { e.preventDefault(); choose(results[cursor]); }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="lg" isCentered scrollBehavior="inside" returnFocusOnClose={false}>
      <ModalOverlay />
      <ModalContent className="map-search" mt="12vh" alignSelf="flex-start">
        <div className="map-search-field">
          <FiSearch size={14} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />
          <Input
            autoFocus
            variant="unstyled"
            placeholder="Search every pin in this game…"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            style={{ fontSize: '0.9rem', color: 'var(--color-text-primary)' }}
          />
          <Text fontSize="10px" style={{ color: 'var(--color-text-muted)', flexShrink: 0, whiteSpace: 'nowrap' }}>
            {results.length === 0 ? 'no matches' : `${Math.min(results.length, total)} of ${total}`}
          </Text>
        </div>

        <div className="map-search-filters">
          <button type="button" className="map-search-chip" aria-pressed={unfoundOnly}
            onMouseDown={(e) => e.preventDefault()} onClick={toggleUnfound}>
            Unfound
          </button>
        </div>

        <div className="map-search-results" ref={listRef}>
          {results.length === 0 ? (
            <div className="map-search-empty">
              <Text fontSize="xs">Nothing matches that.</Text>
              <Text fontSize="10px" mt={1}>
                Try a label, a word from a note, <code>is:unfound</code>, or <code>type:treasure</code>.
              </Text>
            </div>
          ) : results.map((entry, i) => (
            <div
              key={`${entry.map.id}:${entry.pin.id}`}
              data-active={i === cursor}
              className="map-search-row"
              onMouseEnter={() => setCursor(i)}
              onClick={() => choose(entry)}
            >
              <div className="map-search-icon">
                <CategoryIcon color={entry.style.color} icon={entry.style.icon} iconSrc={entry.style.iconSrc} size={18} />
              </div>
              <div className="map-search-text">
                <div className="map-search-label">
                  {entry.pin.label}
                  {entry.trackable && entry.pin.found && (
                    <span className="map-search-found"><FiCheck size={9} /> found</span>
                  )}
                </div>
                {entry.pin.description && (
                  <div className="map-search-note">{entry.pin.description}</div>
                )}
              </div>
              <div className="map-search-where">
                <FiMap size={10} style={{ flexShrink: 0 }} />
                <span>{mapLabelById?.get(entry.map.id) ?? entry.map.name}</span>
                <span className="map-search-pt">{ptSidebarLabel(entry.pt, playthroughs)}</span>
              </div>
            </div>
          ))}
        </div>

        <div className="map-search-footer">
          <span className="map-search-keys"><kbd>↑</kbd><kbd>↓</kbd> move</span>
          <span className="map-search-keys"><kbd>↵</kbd> jump</span>
          <span className="map-search-keys"><kbd>esc</kbd> close</span>
          <span className="map-search-hint">Filters: is:unfound · type:chest</span>
        </div>
      </ModalContent>
    </Modal>
  );
}
