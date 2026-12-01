'use client';

import { Menu, MenuButton, MenuList, MenuItem } from '@chakra-ui/react';
import { FiChevronUp, FiChevronDown, FiLayers } from 'react-icons/fi';

// Floor switcher for a region (a base map plus its floors). Presentational: no
// Leaflet, no fetching, no state. The page does the switching (goToFloor).
//
// Desktop: a vertical nav at the canvas's right edge (.map-floor-switcher in
// globals.css; render it inside the position:relative canvas box). Up button,
// one button per member in region order (base first), down button. The active
// member has aria-current="true".
// Phones (compact): one pill at the bottom right (.map-floor-pill) with the
// current name and "2/4", opening a menu that lists the members.
//
// Props:
//   members       region members in region order (regionOf(...).members): [{id, name}]
//   activeId      id of the open map
//   unfoundById   optional Map<mapId, number> of unfound trackable pins; a badge shows
//                 when > 0 (empty or omitted when the game tracks nothing)
//   onSelect(map) called with the chosen member (not for the active one)
//   compact       phone layout (the pill and menu), default false
const MAX_NAME = 14;

const shortName = (name) => {
  const s = String(name ?? '');
  return s.length > MAX_NAME ? `${s.slice(0, MAX_NAME - 1)}…` : s;
};

export default function FloorSwitcher({ members, activeId, unfoundById, onSelect, compact = false }) {
  const list = members || [];
  if (list.length < 2) return null;
  const index = list.findIndex(m => m.id === activeId);
  const active = index >= 0 ? list[index] : null;
  const unfound = (id) => (unfoundById && unfoundById.get ? unfoundById.get(id) : 0) || 0;
  const go = (m) => { if (m && m.id !== activeId) onSelect(m); };

  if (compact) {
    return (
      <Menu placement="top-end" isLazy>
        <MenuButton
          type="button"
          className="map-floor-pill"
          aria-label={`Floors: ${active ? active.name : 'none selected'}, ${index + 1} of ${list.length}`}
        >
          <FiLayers size={14} aria-hidden />
          <span className="map-floor-pill-name">{active ? active.name : 'Floors'}</span>
          <span className="map-floor-pill-count">{index + 1}/{list.length}</span>
        </MenuButton>
        <MenuList bg="var(--color-bg-surface)" borderColor="var(--color-border)"
          color="var(--color-text-primary)" maxH="50vh" overflowY="auto" zIndex={1500}>
          {list.map(m => (
            <MenuItem key={m.id} bg="transparent" fontSize="sm"
              fontWeight={m.id === activeId ? 700 : 400}
              aria-current={m.id === activeId ? 'true' : undefined}
              onClick={() => go(m)}>
              {m.name}{unfound(m.id) > 0 ? ` (${unfound(m.id)})` : ''}
            </MenuItem>
          ))}
        </MenuList>
      </Menu>
    );
  }

  const prev = index > 0 ? list[index - 1] : null;
  const next = index >= 0 && index < list.length - 1 ? list[index + 1] : null;
  return (
    <nav className="map-floor-switcher" aria-label="Floors">
      <button type="button" onClick={() => go(prev)} disabled={!prev}
        title="Previous floor ([)" aria-label="Previous floor">
        <FiChevronUp size={14} aria-hidden />
      </button>
      {list.map(m => (
        <button key={m.id} type="button" onClick={() => go(m)}
          aria-current={m.id === activeId ? 'true' : undefined}
          title={m.name}>
          <span>{shortName(m.name)}</span>
          {unfound(m.id) > 0 && (
            <span className="map-floor-badge" aria-label={`${unfound(m.id)} unfound`}>{unfound(m.id)}</span>
          )}
        </button>
      ))}
      <button type="button" onClick={() => go(next)} disabled={!next}
        title="Next floor (])" aria-label="Next floor">
        <FiChevronDown size={14} aria-hidden />
      </button>
    </nav>
  );
}
