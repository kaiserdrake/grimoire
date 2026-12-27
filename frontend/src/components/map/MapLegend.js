'use client';

import Link from 'next/link';
import { memo, useMemo, useRef } from 'react';
import {
  Drawer, DrawerOverlay, DrawerContent, DrawerHeader, DrawerBody, DrawerCloseButton,
} from '@chakra-ui/react';
import { FiEye, FiEyeOff } from 'react-icons/fi';
import CategoryIcon from './CategoryIcon';
import { legendProgress, visibilityState } from '@/utils/mapPins.mjs';
import { groupCategoryLegend } from '@/utils/mapCategories.mjs';

// The map legend: pin types grouped by category, with show/hide per type, per
// group and for everything, "only this", hide found, search, Map/Region/Playthrough
// scope and found progress. Rendered in the sidebar (MapLegend), and in a
// bottom drawer on phones (MapLegendDrawer). Purely presentational: no Leaflet,
// no fetching, no state of its own. Everything is the page's, so both places
// show the same thing.
//
// "Only this" is lifted to the page: onSolo(key) is called on Alt-click of a
// row and on its hover/focus "only" button. The page keeps the hidden set from
// before the solo in a ref; a second onSolo on the same key (while that type is
// still the only one shown) restores it.
//
// Props (MapLegend):
//   entries           legend entries for the current scope (buildCategoryLegend from
//                     mapCategories.mjs: {key, name, group, color, icon, iconSrc, trackable,
//                     count, found}; keys are `c:<id>` / `u:<color:icon>`)
//                     (the old `defaults` prop is removed; order comes from the entries)
//   progress          optional { found, total, percent } (legendProgress); computed
//                     from `entries` when omitted
//   hiddenTypes       Set of hidden legend keys (`c:<id>` / `u:<color:icon>`)
//   query / onQueryChange(text)
//   scope ('map' | 'region' | 'pt') / onScopeChange(scope)
//                     (the page passes the effective scope: 'region' on a standalone map
//                     falls back to 'map' via effectiveScope in mapFloors.mjs)
//   showRegion                       show the Region scope button (the open map has floors or
//                                    is a floor: its region has 2+ members), default false
//   hideFound / onToggleHideFound()
//   onToggleType(key)                plain click on a row
//   onSetTypesHidden(keys, hidden)   group header: a whole group at once
//   onSolo(key)                      "only this"; again on the same key restores
//   onShowAll() / onHideAll()
//   settingsHref                     optional; "Manage pin types" link at the bottom
//                                    (the game's Settings → Map pin types)
//   showTip                          the right-click hint (desktop, unlocked), default true
//
// Props (MapLegendDrawer): isOpen, onClose, title (default "Filters"), plus every
// MapLegend prop (showTip defaults to false there).
function MapLegend({
  entries, progress: progressProp, hiddenTypes, query, onQueryChange,
  scope, onScopeChange, hideFound, onToggleHideFound, onToggleType, onSetTypesHidden,
  onSolo, onShowAll, onHideAll, settingsHref, showTip = true, showRegion = false,
}) {
  const groups   = useMemo(() => groupCategoryLegend(entries, query), [entries, query]);
  const computed = useMemo(() => (progressProp ? null : legendProgress(entries)), [progressProp, entries]);
  const progress = progressProp || computed;

  return (
    <>
      <div className="map-legend-header">
        {progress.total > 0 && (
          <div className="map-legend-progress" title="Found markers of the tracked types">
            <div className="map-legend-progress-text">
              <span>Found {progress.found} / {progress.total}</span>
              <span className="map-legend-progress-pct">{progress.percent}%</span>
            </div>
            <div className="map-legend-progress-bar"
              role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent}
              aria-label="Found progress">
              <div style={{ width: `${progress.percent}%` }} />
            </div>
          </div>
        )}
        <div className="map-legend-actions">
          <button className="map-legend-action" onClick={onShowAll}>SHOW ALL</button>
          <button className="map-legend-action" onClick={onHideAll}>HIDE ALL</button>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={hideFound}
          className={`map-legend-switch${hideFound ? ' on' : ''}`}
          onClick={onToggleHideFound}
          title="Hide markers already found (H)"
        >
          <span>Hide found</span>
          <span className="map-legend-switch-track"><span className="map-legend-switch-thumb" /></span>
        </button>
        <input
          className="map-legend-search"
          placeholder="Search…"
          value={query}
          onChange={e => onQueryChange(e.target.value)}
        />
        <div className="map-legend-scope">
          <button className={scope === 'map' ? 'active' : ''} onClick={() => onScopeChange('map')}
            aria-pressed={scope === 'map'}>Map</button>
          {showRegion && (
            <button className={scope === 'region' ? 'active' : ''} onClick={() => onScopeChange('region')}
              aria-pressed={scope === 'region'} title="This map and its floors">Region</button>
          )}
          <button className={scope === 'pt'  ? 'active' : ''} onClick={() => onScopeChange('pt')}
            aria-pressed={scope === 'pt'}>Playthrough</button>
        </div>
        <div className="map-legend-tip">
          {showTip ? 'Tip: right-click the map to add a pin. ' : ''}Alt-click a type to show only it.
        </div>
      </div>

      <div className="map-legend-body">
        {groups.length === 0 ? (
          <div className="map-legend-empty">
            No pin types yet. Add pin types in Settings, or place pins on the map.
          </div>
        ) : groups.map(group => {
          const keys  = group.rows.map(r => r.key);
          const state = visibilityState(keys, hiddenTypes);
          const gp    = legendProgress(group.rows);
          return (
            <div key={group.group} className="map-legend-group">
              <button
                type="button"
                className={`map-legend-cat map-legend-cat--${state}`}
                onClick={() => onSetTypesHidden(keys, state !== 'none')}
                title={state === 'none' ? 'Show this group' : 'Hide this group'}
                aria-label={`${group.group}: ${state === 'none' ? 'show' : 'hide'} group`}
              >
                <span className="map-legend-cat-eye" aria-hidden>
                  {state === 'none' ? <FiEyeOff size={11} /> : <FiEye size={11} />}
                </span>
                <span className="map-legend-cat-name">{group.group}</span>
                {gp.total > 0 && <span className="map-legend-cat-count">{gp.found}/{gp.total}</span>}
              </button>
              {group.rows.map(row => {
                const hidden = hiddenTypes.has(row.key);
                return (
                  <div key={row.key} className="map-legend-row-wrap">
                    <button
                      className={`map-legend-row${hidden ? ' map-legend-row--hidden' : ''}`}
                      onClick={(e) => (e.altKey ? onSolo(row.key) : onToggleType(row.key))}
                      title={hidden ? 'Hidden — click to show' : 'Click to hide'}
                    >
                      <span className="map-legend-row-icon">
                        <CategoryIcon color={row.color} icon={row.icon} iconSrc={row.iconSrc} size={16} />
                      </span>
                      <span className="map-legend-row-name">{row.name || '(unnamed)'}</span>
                      <span className="map-legend-row-count">
                        {row.trackable ? `${row.found}/${row.count}` : row.count}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="map-legend-only"
                      onClick={() => onSolo(row.key)}
                      title="Show only this type (Alt-click). Again to restore."
                      aria-label={`Show only ${row.name || 'this type'}`}
                    >
                      only
                    </button>
                  </div>
                );
              })}
            </div>
          );
        })}
        {settingsHref && (
          <div className="map-legend-tip">
            <Link href={settingsHref} style={{ textDecoration: 'underline' }}>Manage pin types</Link>
          </div>
        )}
      </div>
    </>
  );
}

const MemoMapLegend = memo(MapLegend);
export default MemoMapLegend;

// Phones: the same legend in a Chakra bottom drawer, so the map stays in view.
export function MapLegendDrawer({ isOpen, onClose, title = 'Filters', showTip = false, ...legendProps }) {
  const drawerRef = useRef(null);
  return (
    <Drawer isOpen={isOpen} placement="bottom" onClose={onClose}
      initialFocusRef={drawerRef} returnFocusOnClose={false}>
      <DrawerOverlay />
      <DrawerContent ref={drawerRef} tabIndex={-1} _focus={{ outline: 'none' }} className="map-legend-drawer">
        <DrawerCloseButton />
        <DrawerHeader fontSize="sm" py={3}>{title}</DrawerHeader>
        <DrawerBody>
          <MemoMapLegend {...legendProps} showTip={showTip} />
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  );
}
