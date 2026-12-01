'use client';

// ── Pin markers on a Leaflet map ──────────────────────────────────────────────
// Plain Leaflet markers (not React components: thousands of them would re-render
// for nothing), diffed against the `pins` prop by id. Clustered with
// leaflet.markercluster when `markerPrefs.cluster`, else a plain layer group.
// The open pin lives in its own unclustered layer, so its highlight and popup
// anchor are never swallowed by a bubble.
//
// Imported only by MapCanvas (Leaflet touches `window` at import).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet.markercluster'; // attaches L.markerClusterGroup to the global L set by leaflet
import { percentToLatLng, latLngToPercent, minZoomPercentToZoom } from '@/utils/mapGeo.mjs';
import { typeKey } from '@/utils/mapPins.mjs';
import { pinDivIcon, clusterDivIcon, safeStyle } from './pinIcons';

if (typeof L.markerClusterGroup !== 'function') {
  // leaflet.markercluster 1.5.3 is a UMD build that extends the global `L`; if a
  // bundler change ever breaks that, fail loudly instead of drawing nothing.
  throw new Error('leaflet.markercluster did not register L.markerClusterGroup');
}

const CLUSTER_PX = 46; // screen-space clustering radius, as in the old viewer
const OPEN_Z = 1000;   // keeps the open pin above its neighbours

const canHover = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(hover: hover)').matches;

// How many of the sorted thresholds a zoom has passed. Only a change in this
// number can change what the minZoom gate shows, so pans and most zooms are free.
const bandOf = (zoom, thresholds) => {
  let n = 0;
  while (n < thresholds.length && zoom >= thresholds[n]) n++;
  return n;
};

function iconCreateFunction(cluster) {
  const children = cluster.getAllChildMarkers();
  const colors = new Map();
  let found = 0;
  for (const m of children) {
    const c = m.options.pinColor;
    colors.set(c, (colors.get(c) || 0) + 1);
    if (m.options.pinFound) found++;
  }
  // The bubble wears whichever colour dominates it.
  let color = 'blue', best = -1;
  colors.forEach((n, c) => { if (n > best) { best = n; color = c; } });
  return clusterDivIcon(children.length, color, found === children.length);
}

/**
 * @param {L.Map|null} map
 * @param {object} o
 * @param {{w:number,h:number}|null} o.imageSize natural image size
 * @param {Array} o.pins pins of the map, decorated by decoratePins ({id, x_percent, y_percent, color, found,
 *   label, displayLabel?, legendKey, categoryId, iconSrc}); legendKey falls back to `u:<color:icon>`
 * @param {Set<string>} [o.hiddenKeys] hidden legend keys (`c:<id>` / `u:<color:icon>`)
 * @param {boolean} [o.hideFound]
 * @param {Map<string,number>} [o.minZoomByKey] legend key → min zoom percent (minZoomByCategory)
 * @param {{size:number, scaleWithMap:boolean, cluster:boolean}} o.markerPrefs
 * @param {number|null} [o.openPinId]
 * @param {boolean} [o.editable] markers may be dragged (see MapCanvas)
 * @param {string} [o.toolMode] 'none' | 'pin' | 'path'
 * @param {(pin, originalEvent) => void} [o.onPinClick]
 * @param {(pinId, xPct, yPct) => (void|boolean|Promise)} [o.onPinMove]
 * @returns {{ showPin(pinId): Promise<boolean> }}
 */
export function usePinLayer(map, o) {
  const {
    imageSize, pins, hiddenKeys, hideFound, minZoomByKey, markerPrefs,
    openPinId = null, editable = false, toolMode = 'none',
  } = o;
  const size = markerPrefs?.size ?? 28;
  const cluster = markerPrefs?.cluster ?? true;
  const scaleWithMap = !!markerPrefs?.scaleWithMap;

  // Latest callbacks, read by marker listeners attached once per marker.
  const cbRef = useRef(o);
  cbRef.current = o;

  // id → { marker, pin, sig, layer: 'group' | 'open' | null, label }
  const entriesRef = useRef(new Map());
  const layersRef = useRef(null); // { group, open, clustered }

  // ── Layers ────────────────────────────────────────────────────────────────
  const [layers, setLayers] = useState(null);
  useEffect(() => {
    if (!map) return undefined;
    const makeGroup = () => (cluster
      ? L.markerClusterGroup({
          maxClusterRadius: CLUSTER_PX,
          chunkedLoading: true,
          showCoverageOnHover: false,
          spiderfyOnMaxZoom: true,
          zoomToBoundsOnClick: true,
          iconCreateFunction,
        })
      : L.layerGroup());
    const open = L.layerGroup();
    // `group` is swapped in place (see below); readers go through this object.
    const next = { group: makeGroup(), open, clustered: cluster };
    next.group.addTo(map);
    open.addTo(map);

    // markercluster builds one grid per integer zoom when it is added, down to
    // floor(map.getMinZoom()), and later inserts down to the *current* floor. So
    // when the floor changes (MapCanvas re-derives minZoom from the viewport on
    // resize), rebuild the group at once, inside the same event, before any
    // zoom can reach a level it has no grid for.
    let builtFloor = Math.floor(map.getMinZoom());
    const onLevels = () => {
      const f = Math.floor(map.getMinZoom());
      if (!cluster || f === builtFloor) return;
      builtFloor = f;
      const old = next.group;
      const members = old.getLayers();
      old.clearLayers(); // also detaches its listeners from the markers
      map.removeLayer(old);
      next.group = makeGroup();
      next.group.addTo(map);
      if (members.length) next.group.addLayers(members);
    };
    map.on('zoomlevelschange', onLevels);

    layersRef.current = next;
    setLayers(next);
    return () => {
      map.off('zoomlevelschange', onLevels);
      map.removeLayer(next.group);
      map.removeLayer(open);
      // Markers are rebuilt into the next group; drop them with this one.
      entriesRef.current.forEach(e => e.marker.off());
      entriesRef.current = new Map();
      layersRef.current = null;
      setLayers(null);
    };
  }, [map, cluster]);

  // ── minZoom gate ──────────────────────────────────────────────────────────
  const thresholds = useMemo(() => {
    const t = new Set();
    minZoomByKey?.forEach(pct => {
      const z = minZoomPercentToZoom(pct);
      if (Number.isFinite(z)) t.add(z);
    });
    return [...t].sort((a, b) => a - b);
  }, [minZoomByKey]);

  const [band, setBand] = useState(0);
  useEffect(() => {
    if (!map) return undefined;
    const update = () => setBand(bandOf(map.getZoom(), thresholds));
    update();
    map.on('zoomend', update);
    return () => map.off('zoomend', update);
  }, [map, thresholds]);

  // ── Scale with map ────────────────────────────────────────────────────────
  // A CSS variable on the container scales every marker's artwork; icons are
  // not rebuilt per zoom.
  useEffect(() => {
    if (!map) return undefined;
    const el = map.getContainer();
    if (!scaleWithMap) { el.style.removeProperty('--pin-zoom-scale'); return undefined; }
    const update = () => el.style.setProperty('--pin-zoom-scale', String(2 ** map.getZoom()));
    update();
    map.on('zoom', update);
    return () => { map.off('zoom', update); el.style.removeProperty('--pin-zoom-scale'); };
  }, [map, scaleWithMap]);

  // ── Diff ──────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!map || !layers || !imageSize) return;
    const { open } = layers;
    const group = () => layers.group; // may be swapped by a min-zoom rebuild
    const entries = entriesRef.current;
    const hover = canHover();
    const zoom = map.getZoom();

    const toRemove = [], toAdd = [];        // cluster/layer group, batched
    // Added to the open layer only after the group removals: a marker moving
    // from the group would otherwise be taken off the map by that removal.
    const toOpen = [];
    const seen = new Set();

    const detach = (e) => {
      if (e.layer === 'group') toRemove.push(e.marker);
      else if (e.layer === 'open') open.removeLayer(e.marker);
      e.layer = null;
    };

    for (const pin of pins || []) {
      seen.add(pin.id);
      const style = safeStyle(pin.color);
      const key = pin.legendKey || `u:${typeKey(style.color, style.icon)}`;
      const iconSrc = pin.iconSrc || null;
      const isOpen = pin.id === openPinId;
      const minZ = minZoomPercentToZoom(minZoomByKey?.get(key));
      const visible = !hiddenKeys?.has(key)
        && !(hideFound && pin.found)
        && (isOpen || zoom >= minZ);

      let e = entries.get(pin.id);
      if (!visible) {
        if (e) { detach(e); e.pin = pin; }
        continue;
      }

      const latlng = percentToLatLng(pin.x_percent, pin.y_percent, imageSize);
      const found = !!pin.found;
      const label = pin.displayLabel ?? pin.label ?? '';
      const draggable = !!editable && (toolMode === 'pin' || isOpen);
      const want = isOpen ? 'open' : 'group';

      if (!e) {
        const marker = L.marker(latlng, {
          icon: pinDivIcon(pin.color, size, { found, open: isOpen, iconSrc }),
          keyboard: false,
          riseOnHover: true,
          autoPanOnFocus: false,
          draggable,
          zIndexOffset: isOpen ? OPEN_Z : 0,
          pinColor: style.color,
          pinFound: found,
        });
        e = { marker, pin, layer: null, pos: `${pin.x_percent},${pin.y_percent}`, look: '', label: null };
        const entry = e;
        marker.on('click', (ev) => {
          marker.closeTooltip();
          cbRef.current.onPinClick?.(entry.pin, ev.originalEvent);
        });
        marker.on('dragstart', () => marker.closeTooltip());
        marker.on('dragend', () => {
          const from = percentToLatLng(entry.pin.x_percent, entry.pin.y_percent, imageSize);
          const ll = marker.getLatLng();
          const p = latLngToPercent(ll.lat, ll.lng, imageSize, { clamp: true });
          marker.setLatLng(percentToLatLng(p.x, p.y, imageSize));
          const revert = () => marker.setLatLng(from);
          try {
            const r = cbRef.current.onPinMove?.(entry.pin.id, p.x, p.y);
            if (r === false) revert();
            else if (r && typeof r.then === 'function') {
              r.then(ok => { if (ok === false) revert(); }, revert);
            }
          } catch { revert(); }
        });
        if (hover) {
          const span = document.createElement('span');
          span.textContent = label; // never an HTML string
          e.label = span;
          marker.bindTooltip(span, {
            direction: 'top', offset: [0, -size / 2], className: 'map-pin-label', opacity: 1,
          });
        }
        entries.set(pin.id, e);
      } else {
        e.pin = pin;
        const pos = `${pin.x_percent},${pin.y_percent}`;
        if (pos !== e.pos) {
          e.pos = pos;
          // A moved marker inside a cluster group is taken out and put back so
          // it re-clusters; markercluster tracks members by their old position.
          if (e.layer === 'group' && layers.clustered) {
            group().removeLayer(e.marker);
            e.layer = null;
          }
          e.marker.setLatLng(latlng);
        }
        if (e.label && e.label.textContent !== label) e.label.textContent = label;
      }

      const look = `${style.color}:${style.icon}:${iconSrc || ''}:${found}:${isOpen}:${size}`;
      if (look !== e.look) {
        e.look = look;
        e.marker.options.pinColor = style.color;
        e.marker.options.pinFound = found;
        e.marker.setIcon(pinDivIcon(pin.color, size, { found, open: isOpen, iconSrc }));
        e.marker.setZIndexOffset(isOpen ? OPEN_Z : 0);
        const tip = e.marker.getTooltip();
        if (tip) tip.options.offset = L.point(0, -size / 2);
      }

      e.marker.options.draggable = draggable;
      if (e.marker.dragging) {
        if (draggable) e.marker.dragging.enable(); else e.marker.dragging.disable();
      }

      if (e.layer !== want) {
        if (e.layer) detach(e);
        if (want === 'open') toOpen.push(e.marker);
        else toAdd.push(e.marker);
        e.layer = want;
      }
    }

    // Pins that are gone from the map.
    entries.forEach((e, id) => {
      if (seen.has(id)) return;
      detach(e);
      e.marker.off();
      entries.delete(id);
    });

    if (layers.clustered) {
      if (toRemove.length) {
        const g = group();
        g.removeLayers(toRemove);
        // markercluster 1.5.3's bulk removeLayers (unlike removeLayer) leaves its
        // dragstart/move/dragend handlers on the markers. A marker moved to the open
        // layer and then dragged would be re-added to the cluster group behind our
        // back, and vanish when its popup closes. Unbind them here.
        if (g._childMarkerEventHandlers) toRemove.forEach(m => m.off(g._childMarkerEventHandlers, g));
      }
      if (toAdd.length) group().addLayers(toAdd);
    } else {
      toRemove.forEach(m => group().removeLayer(m));
      toAdd.forEach(m => group().addLayer(m));
    }
    toOpen.forEach(m => open.addLayer(m));
    // `band` is a dependency only so crossing a minZoom threshold re-filters.
  }, [map, layers, imageSize, pins, hiddenKeys, hideFound, minZoomByKey, size,
      openPinId, editable, toolMode, band]);

  // ── Un-cluster a pin (search, deep link, next/previous) ───────────────────
  const showPin = useCallback((pinId) => new Promise((resolve) => {
    const e = entriesRef.current.get(pinId);
    const ls = layersRef.current;
    if (!e || !e.layer || !ls) { resolve(false); return; }
    if (e.layer === 'open' || !ls.clustered) { resolve(true); return; }
    ls.group.zoomToShowLayer(e.marker, () => resolve(true));
  }), []);

  return useMemo(() => ({ showPin }), [showPin]);
}

export default usePinLayer;
