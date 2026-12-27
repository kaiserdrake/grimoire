'use client';

/**
 * MapCanvas: the Leaflet map viewer (plain leaflet@1.9.4, no react-leaflet).
 *
 * Client-only. Leaflet touches `window` at import, so load it with
 *   const MapCanvas = dynamic(() => import('@/components/map/MapCanvas'), { ssr: false });
 * Only this file, usePinLayer.js and pinIcons.js may import leaflet.
 *
 * Geometry: a y-down CRS.Simple in which one map unit is one natural image px,
 * and one ImageOverlay at the image's natural size. A pin at (x%, y%) sits at
 * LatLng(y/100*h, x/100*w); the old viewer's `scale` is exactly 2^zoom (see
 * utils/mapGeo.mjs). Zoom is continuous (zoomSnap 0), limited to
 * [floor(fitZoom - 1), 3] (scale 8); the lower limit follows the box size.
 *
 * ── Props ────────────────────────────────────────────────────────────────────
 *   gameId          Game id; cameras persist under localStorage
 *                   `grimoire:mapCam:<gameId>` = { [mapId]: {cx, cy, scale} | null }.
 *                   A map missing there falls back (read only) to the old
 *                   `grimoire:mapView:<gameId>` screen-offset camera, converted.
 *   mapId           Active map id. Changing mapId or imageUrl builds a fresh map.
 *   imageUrl        Absolute image URL (plain cross-origin <img>, no crossOrigin).
 *   pins            Pins of this map, decorated (decoratePins): {id, x_percent, y_percent, color ("color:icon"),
 *                  legendKey, categoryId, iconSrc,
 *                   found, label, displayLabel?}. displayLabel (else label) is the
 *                   hover label, inserted with textContent.
 *   hiddenKeys      Set of hidden legend keys (`c:<id>` / `u:<color:icon>`).
 *   hideFound       Hide pins with `found`.
 *   minZoomByKey    Map legend key → min zoom percent (minZoomByCategory) (0 = always). The open pin
 *                   is exempt.
 *   markerPrefs     {size, scaleWithMap, cluster} (as the page's marker prefs).
 *   openPinId       Highlighted pin; kept out of clusters; its popup is shown.
 *   editable        Unlocked/editing allowed. When true, contextmenu / long-press
 *                   calls onAddAt, and markers are draggable in pin mode
 *                   (toolMode 'pin') or when they are the open pin (the old rule).
 *                   When false, no drag and the browser's own context menu.
 *   toolMode        'none' | 'pin' | 'path'. Not 'none': crosshair cursor and no
 *                   double-click zoom (two quick placements must not zoom).
 *   pendingPin      {x_percent, y_percent} | null: pulsing ghost dot.
 *   pathWaypoints   [{id, x_percent, y_percent}]: polyline + numbered markers.
 *   initialCamera   {x, y, scale} (percent centre, as in the URL hash) applied
 *                   instead of the stored camera when a map is built. Read only
 *                   at build time. Optional `fromSize` {w, h}: the pixel size of
 *                   the image the camera was taken on (a floor switch). The view
 *                   is carried to this image with carryCamera (same part of the
 *                   image on screen); if the aspect ratios differ the map is
 *                   fitted instead and the stored camera is ignored.
 *                   May be a function (viewport, size) => camera | null; a still
 *                   embed asks it again when its box changes size.
 *   renderPopup(pin)            Desktop popup content for the open pin (React,
 *                               rendered with a portal, so page context such as
 *                               Chakra and toasts works). Omit it (e.g. on phones,
 *                               where the page shows a bottom sheet) for no popup.
 *   renderWaypointPopup(wp, i)  Content of a waypoint's popup (opened on click).
 *   onReady(api|null)   Called with the camera API once a map is built and its
 *                       camera set, and with null when it is torn down (map
 *                       switch, image swap, unmount). The api object is stable.
 *   onCameraChange(cam) On every `moveend`: {cx, cy, scale, zoom, minScale, maxScale}.
 *   onMapClick(xPct, yPct, event)  A click on the image (not after a drag, not on
 *                       a marker). Clicks outside the image are not reported.
 *   onAddAt(xPct, yPct) Right-click or long-press on the image, only when
 *                       `editable`. Long-press: Leaflet's tapHold on iOS Safari,
 *                       the browser's native contextmenu elsewhere.
 *   onPinClick(pin, event)
 *   onPinMove(pinId, xPct, yPct)   After a marker drag (clamped to 0-100). Return
 *                       false or a rejecting promise (or one resolving false) to
 *                       put the marker back.
 *   onClosePopup()      The user closed the pin popup (its close button, a click
 *                       on the map background, or opening a waypoint popup).
 *   embed           A static, read-only picture inside a note: never editable, no
 *                   pan or zoom (so the page scrolls over it), and the stored
 *                   cameras are neither read nor written (initialCamera, else fit).
 *                   Pin clicks still reach onPinClick. Fixed for the mount.
 *   interactive     With `embed`: allow pan and zoom (the area picker's preview).
 *                   Still read-only and nothing stored.
 *
 * ── Camera API ─────────────────────────────────────────────────────────
 *   zoomIn() / zoomOut()          one 1.25x step about the centre
 *   zoomTo(scale)                 absolute scale (1 = natural size)
 *   panBy(dx, dy)                 moves the *image* by dx,dy screen px
 *                                 (ArrowLeft → panBy(step, 0))
 *   fitToView()                   animated fit of the whole image
 *   focusOn(x%, y%, {scale, animate = true})  centre a point; animate false jumps
 *   frameAll(points)              fit pins ({x_percent, y_percent}), 15% floor
 *   centerPercent() → {x, y, scale} | null    (feeds encodeCamera)
 *   getView() → {cx, cy, scale} | null
 *   getZoom() → number | null
 *   showPin(pinId) → Promise<boolean>   un-cluster a pin (zoomToShowLayer); false
 *                                 if the pin isn't drawn (filtered/unknown)
 *   clearMapView(mapId)           forget a map's camera (stores null so the old
 *                                 key isn't used either) and re-fit if active
 *   imageSize, viewportSize, minScale, maxScale   live getters
 * Keyboard pan/zoom stays in the page (Leaflet's keyboard handler is off).
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Spinner } from '@chakra-ui/react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import './leafletMap.css';
import {
  percentToLatLng, latLngToPercent, imageBounds, scaleToZoom, zoomToScale,
  clampZoom, minZoomFor, frameBounds, MAX_ZOOM, ZOOM_STEP,
  cameraKey, legacyCameraKey, parseCameraStore, parseLegacyCameraStore, resolveStoredCamera,
} from '@/utils/mapGeo.mjs';
import { carryCamera } from '@/utils/mapFloors.mjs';
import { usePinLayer } from './usePinLayer';
import { ghostDivIcon, waypointDivIcon } from './pinIcons';

// y grows downward, like image pixels, so there are no sign flips.
const CRS_IMAGE = L.extend({}, L.CRS.Simple, { transformation: new L.Transformation(1, 0, 1, 0) });

const CANVAS_PAD = 16;   // fit padding, as before
const FRAME_PAD = 72;    // frameAll padding, as before
const PERSIST_MS = 200;

// Leaflet stops mousedown/touchstart at a popup's container so a press there
// doesn't pan the map. React listens at its root, above the map, so that would
// also hide those events from the React content portalled into the popup (e.g.
// a hold-to-delete button). Let them bubble, and hold the map still for the
// duration of the press instead. Clicks already bubble (Leaflet ignores clicks
// inside popups via a flag); dblclick, contextmenu and wheel stay stopped.
// Re-measure, re-position and re-pan an open popup without touching its content
// (popup.update() would detach and re-append the content node). Leaflet 1.9.4
// internals, pinned in package.json; falls back to update() if they ever vanish.
function relayoutPopup(popup) {
  if (!popup?.isOpen()) return;
  if (typeof popup._updateLayout !== 'function' || typeof popup._updatePosition !== 'function') {
    popup.update();
    return;
  }
  popup._updateLayout();
  popup._updatePosition();
  if (typeof popup._adjustPan === 'function') popup._adjustPan();
}

function letReactSeePresses(popup, map) {
  const el = popup.getElement();
  if (!el || el._grimoirePresses) return;
  el._grimoirePresses = true;
  L.DomEvent.off(el, 'mousedown touchstart', L.DomEvent.stopPropagation);
  const hold = () => {
    if (!map.dragging?.enabled()) return;
    map.dragging.disable();
    const release = () => {
      window.removeEventListener('mouseup', release, true);
      window.removeEventListener('touchend', release, true);
      window.removeEventListener('touchcancel', release, true);
      map.dragging.enable();
    };
    window.addEventListener('mouseup', release, true);
    window.addEventListener('touchend', release, true);
    window.addEventListener('touchcancel', release, true);
  };
  el.addEventListener('mousedown', hold, true);
  el.addEventListener('touchstart', hold, { capture: true, passive: true });
}

const readJson = (key) => { try { return localStorage.getItem(key); } catch { return null; } };

export default function MapCanvas(props) {
  const {
    gameId, mapId, imageUrl, pins, hiddenKeys, hideFound, minZoomByKey, markerPrefs,
    openPinId = null, toolMode = 'none', pendingPin = null,
    pathWaypoints, renderPopup, renderWaypointPopup, embed = false,
  } = props;
  const editable = !embed && !!props.editable;

  // Latest props for Leaflet listeners and the stable api.
  const propsRef = useRef(props);
  propsRef.current = props;

  // ── Natural image size ────────────────────────────────────────────────────
  const [loaded, setLoaded] = useState(null); // { url, w, h }
  const [loadError, setLoadError] = useState(false);
  useEffect(() => {
    if (!imageUrl) return undefined;
    let alive = true;
    setLoadError(false);
    const img = new Image();
    const done = () => {
      if (!alive) return;
      if (img.naturalWidth && img.naturalHeight) {
        setLoaded({ url: imageUrl, w: img.naturalWidth, h: img.naturalHeight });
      } else setLoadError(true);
    };
    img.onload = done;
    img.onerror = () => { if (alive) setLoadError(true); };
    img.src = imageUrl;
    // decode() also waits for the pixels, so the first frame isn't blank.
    img.decode?.().then(done, () => {});
    return () => { alive = false; img.onload = null; img.onerror = null; };
  }, [imageUrl]);
  const imageSize = loaded && loaded.url === imageUrl ? loaded : null;
  const sizeKey = imageSize ? `${imageSize.w}x${imageSize.h}` : '';

  // ── Leaflet map ───────────────────────────────────────────────────────────
  const outerRef = useRef(null);
  const hostRef = useRef(null);
  const [lmap, setLmap] = useState(null);
  const ctxRef = useRef(null); // { map, size, bounds, mapId, hasCamera, autoFitting, autoFit }
  const closingRef = useRef(false); // set while we close the pin popup ourselves
  const popupRef = useRef(null);    // the desktop pin popup (L.popup)

  // Camera store for this game (new key only; the old key is read, never written).
  const storeRef = useRef({});
  const flushRef = useRef(null);
  const writeStore = (immediate) => {
    if (propsRef.current.embed) return;
    clearTimeout(flushRef.current);
    const key = cameraKey(propsRef.current.gameId);
    const data = storeRef.current;
    const write = () => { try { localStorage.setItem(key, JSON.stringify(data)); } catch {} };
    if (immediate) write(); else flushRef.current = setTimeout(write, PERSIST_MS);
  };

  const pinLayer = usePinLayer(lmap, {
    imageSize, pins, hiddenKeys, hideFound, minZoomByKey, markerPrefs, openPinId, editable, toolMode,
    onPinClick: (...a) => propsRef.current.onPinClick?.(...a),
    onPinMove: (...a) => propsRef.current.onPinMove?.(...a),
  });
  const pinLayerRef = useRef(pinLayer);
  pinLayerRef.current = pinLayer;

  // The stable camera API.
  const api = useMemo(() => {
    const cur = () => ctxRef.current;
    const pct = (ll, size) => latLngToPercent(ll.lat, ll.lng, size);
    const zoomFor = (map, scale) => clampZoom(scaleToZoom(scale), map.getMinZoom(), map.getMaxZoom());
    const fitNow = (c, animate) => c.map.fitBounds(c.bounds, { padding: [CANVAS_PAD, CANVAS_PAD], animate });
    const camApi = {
      zoomIn() { cur()?.map.zoomIn(ZOOM_STEP); },
      zoomOut() { cur()?.map.zoomOut(ZOOM_STEP); },
      zoomTo(scale) {
        const c = cur(); if (!c || !(scale > 0)) return;
        c.map.setZoom(zoomFor(c.map, scale));
      },
      panBy(dx, dy) { cur()?.map.panBy([-dx, -dy], { animate: false }); },
      fitToView() { const c = cur(); if (c) fitNow(c, true); },
      focusOn(x, y, { scale, animate = true } = {}) {
        const c = cur(); if (!c) return;
        const ll = percentToLatLng(x, y, c.size);
        const z = scale > 0 ? zoomFor(c.map, scale) : c.map.getZoom();
        if (animate) c.map.flyTo(ll, z, { duration: 0.35 });
        else c.map.setView(ll, z, { animate: false });
      },
      frameAll(points) {
        const c = cur(); const b = c && frameBounds(points, c.size);
        if (b) c.map.fitBounds(b, { padding: [FRAME_PAD, FRAME_PAD], maxZoom: MAX_ZOOM });
      },
      centerPercent() {
        const c = cur(); if (!c) return null;
        const p = pct(c.map.getCenter(), c.size);
        return { x: p.x, y: p.y, scale: zoomToScale(c.map.getZoom()) };
      },
      getView() {
        const v = camApi.centerPercent();
        return v && { cx: v.x, cy: v.y, scale: v.scale };
      },
      getZoom() { return cur()?.map.getZoom() ?? null; },
      showPin(pinId) { return pinLayerRef.current.showPin(pinId); },
      clearMapView(id) {
        if (id == null) return;
        storeRef.current = { ...storeRef.current, [id]: null };
        writeStore(true);
        const c = cur();
        if (c && c.mapId === id) { c.hasCamera = false; c.autoFit(); }
      },
      get imageSize() { const c = cur(); return c ? { w: c.size.w, h: c.size.h } : null; },
      get viewportSize() {
        const c = cur(); if (!c) return null;
        const s = c.map.getSize(); return { w: s.x, h: s.y };
      },
      get minScale() { const c = cur(); return c ? zoomToScale(c.map.getMinZoom()) : null; },
      get maxScale() { return zoomToScale(MAX_ZOOM); },
    };
    return camApi;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Build one Leaflet map per (map, image); a map switch or image swap gets a
  // fresh map with correct bounds and limits.
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !imageSize) return undefined;
    const size = { w: imageSize.w, h: imageSize.h };
    const bounds = L.latLngBounds(imageBounds(size));
    const map = L.map(host, {
      crs: CRS_IMAGE,
      zoomSnap: 0,
      zoomDelta: ZOOM_STEP,
      wheelPxPerZoomLevel: 120,
      keyboard: false,
      boxZoom: false,              // shift+click is quick-add's "ask" gesture
      attributionControl: false,
      zoomControl: false,
      maxBounds: bounds.pad(0.25),
      maxBoundsViscosity: 0.9,
      maxZoom: MAX_ZOOM,
      doubleClickZoom: (propsRef.current.toolMode ?? 'none') === 'none',
      // Embedded in a note: leave wheel, touch and drag to the page.
      ...(propsRef.current.embed && !propsRef.current.interactive && {
        dragging: false, scrollWheelZoom: false, touchZoom: false,
        doubleClickZoom: false, tapHold: false,
      }),
    });
    L.imageOverlay(imageUrl, bounds, { interactive: false, className: 'map-image-overlay' }).addTo(map);

    const setLimits = () => {
      // A box with no size yet (hidden, not laid out) has no fit; the resize
      // observer sets the limits once it has one. Whole levels only:
      // leaflet.markercluster's top level sits at minZoom - 1 and is never
      // drawn if minZoom is fractional.
      const s = map.getSize();
      const min = minZoomFor({ w: s.x, h: s.y }, size, CANVAS_PAD);
      if (min != null) map.setMinZoom(min);
    };

    const ctx = { map, size, bounds, mapId, hasCamera: false, autoFitting: false, autoFit: null };
    ctx.autoFit = () => {
      ctx.autoFitting = true;
      map.fitBounds(bounds, { padding: [CANVAS_PAD, CANVAS_PAD], animate: false });
      ctx.autoFitting = false;
    };

    // Camera events: persist user/page moves (never the automatic fit) and report.
    const camera = () => {
      const c = map.getCenter();
      const p = latLngToPercent(c.lat, c.lng, size);
      return { cx: p.x, cy: p.y, scale: zoomToScale(map.getZoom()) };
    };
    const report = (cam) => propsRef.current.onCameraChange?.({
      ...cam, zoom: map.getZoom(),
      minScale: zoomToScale(map.getMinZoom()), maxScale: zoomToScale(MAX_ZOOM),
    });
    const onMoveEnd = () => {
      const cam = camera();
      if (!ctx.autoFitting && mapId != null) {
        ctx.hasCamera = true;
        storeRef.current = { ...storeRef.current, [mapId]: cam };
        writeStore(false);
      }
      report(cam);
    };

    // Map 'click' fires only for the background (markers don't bubble clicks).
    // It closes the pin popup as a user close, then reports the point. The
    // popup's own closeOnClick is off: it would also fire for a click on another
    // marker (Leaflet's preclick reaches the map), closing the popup just before
    // the page moves it.
    const onClick = (e) => {
      if (popupRef.current?.isOpen()) popupRef.current.remove();
      const p = latLngToPercent(e.latlng.lat, e.latlng.lng, size);
      if (p.x < 0 || p.x > 100 || p.y < 0 || p.y > 100) return;
      propsRef.current.onMapClick?.(p.x, p.y, e.originalEvent);
    };

    // Initial camera: the page's (deep link / pending fly-to), else stored, else fit.
    setLimits();
    const isEmbed = !!propsRef.current.embed;
    storeRef.current = isEmbed ? {} : parseCameraStore(readJson(cameraKey(propsRef.current.gameId)));
    const vp = map.getSize();
    const wanted = propsRef.current.initialCamera;
    const initial = typeof wanted === 'function' ? wanted({ w: vp.x, h: vp.y }, size) : wanted;
    const stored = isEmbed ? null : resolveStoredCamera({
      store: storeRef.current,
      legacyStore: parseLegacyCameraStore(readJson(legacyCameraKey(propsRef.current.gameId))),
      mapId, viewport: { w: vp.x, h: vp.y }, size,
    });
    const carrying = !!(initial && initial.fromSize && initial.scale > 0);
    const start = carrying
      ? carryCamera(initial, initial.fromSize, size) // null: fit, ignoring the stored camera
      : initial && initial.scale > 0
        ? { cx: initial.x, cy: initial.y, scale: initial.scale }
        : stored;
    ctx.autoFitting = true; // building the view isn't a user move
    if (start) {
      ctx.hasCamera = carrying || !!stored || !!initial;
      map.setView(percentToLatLng(start.cx, start.cy, size),
        clampZoom(scaleToZoom(start.scale), map.getMinZoom(), MAX_ZOOM), { animate: false });
    } else {
      map.fitBounds(bounds, { padding: [CANVAS_PAD, CANVAS_PAD], animate: false });
    }
    ctx.autoFitting = false;

    map.on('moveend', onMoveEnd);
    map.on('click', onClick);

    // The sidebar toggle doesn't fire a window resize: watch the box itself.
    let ro = null;
    if (typeof ResizeObserver !== 'undefined' && outerRef.current) {
      ro = new ResizeObserver(() => {
        // Keeping the centre through a resize isn't a user move for a map that
        // is only auto-fitted; it is re-fitted instead.
        ctx.autoFitting = !ctx.hasCamera;
        map.invalidateSize({ animate: false });
        setLimits();
        // A still embed's focus depends on its box, so work it out again.
        const { embed: isStill, interactive, initialCamera: focus } = propsRef.current;
        if (isStill && !interactive && typeof focus === 'function') {
          const s = map.getSize();
          const next = focus({ w: s.x, h: s.y }, size);
          ctx.hasCamera = next?.scale > 0;
          if (ctx.hasCamera) {
            map.setView(percentToLatLng(next.x, next.y, size),
              clampZoom(scaleToZoom(next.scale), map.getMinZoom(), MAX_ZOOM), { animate: false });
          }
        }
        if (!ctx.hasCamera) ctx.autoFit();
        ctx.autoFitting = false;
      });
      ro.observe(outerRef.current);
    }

    ctxRef.current = ctx;
    setLmap(map);
    report(camera()); // the starting camera (not stored)
    propsRef.current.onReady?.(api);

    return () => {
      ro?.disconnect();
      clearTimeout(flushRef.current);
      // Flush a pending camera write for the map being left.
      // An embed has an empty store: writing it would wipe the user's cameras.
      if (!propsRef.current.embed) {
        try { localStorage.setItem(cameraKey(propsRef.current.gameId), JSON.stringify(storeRef.current)); } catch {}
      }
      ctxRef.current = null;
      setLmap(null);
      propsRef.current.onReady?.(null);
      // Removing the map removes its popups: that isn't the user closing one.
      closingRef.current = true;
      map.remove();
      closingRef.current = false;
    };
  // A new map per map id and image; everything else is applied live below.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapId, imageUrl, sizeKey]);

  // Tool modes: no double-click zoom while placing.
  useEffect(() => {
    if (!lmap || embed) return;
    if (toolMode === 'none') lmap.doubleClickZoom.enable();
    else lmap.doubleClickZoom.disable();
  }, [lmap, toolMode, embed]);

  // Right-click / long-press to add. Only listened for when editable, so a
  // locked view keeps the browser's own context menu (Leaflet calls
  // preventDefault whenever a contextmenu listener exists).
  useEffect(() => {
    if (!lmap || !editable || !imageSize) return undefined;
    const onContext = (e) => {
      const p = latLngToPercent(e.latlng.lat, e.latlng.lng, imageSize);
      if (p.x < 0 || p.x > 100 || p.y < 0 || p.y > 100) return;
      propsRef.current.onAddAt?.(p.x, p.y);
    };
    lmap.on('contextmenu', onContext);
    return () => lmap.off('contextmenu', onContext);
  }, [lmap, editable, imageSize]);

  // ── Ghost dot ─────────────────────────────────────────────────────────────
  const ghostX = pendingPin?.x_percent, ghostY = pendingPin?.y_percent;
  useEffect(() => {
    if (!lmap || !imageSize || ghostX == null || ghostY == null || !ghostDivIcon) return undefined;
    const m = L.marker(percentToLatLng(ghostX, ghostY, imageSize), {
      icon: ghostDivIcon, interactive: false, keyboard: false, zIndexOffset: 2000,
    }).addTo(lmap);
    return () => { m.remove(); };
  }, [lmap, imageSize, ghostX, ghostY]);

  // ── Path: polyline and numbered waypoints ─────────────────────────────────
  const [wpPopupEl] = useState(() => (typeof document === 'undefined' ? null : document.createElement('div')));
  const [openWpId, setOpenWpId] = useState(null);
  const wpPopupRef = useRef(null);
  const wpMarkersRef = useRef(new Map());
  useEffect(() => {
    const wps = pathWaypoints || [];
    if (!lmap || !imageSize || wps.length === 0) return undefined;
    const group = L.layerGroup().addTo(lmap);
    if (wps.length >= 2) {
      L.polyline(wps.map(w => percentToLatLng(w.x_percent, w.y_percent, imageSize)), {
        className: 'map-path', weight: 3, opacity: 0.9, lineJoin: 'round', lineCap: 'round',
        interactive: false,
      }).addTo(group);
    }
    const markers = new Map();
    wps.forEach((wp, i) => {
      const m = L.marker(percentToLatLng(wp.x_percent, wp.y_percent, imageSize), {
        icon: waypointDivIcon(i), keyboard: false, zIndexOffset: 500,
      });
      m.on('click', () => setOpenWpId(wp.id));
      m.addTo(group);
      markers.set(wp.id, m);
    });
    wpMarkersRef.current = markers;
    return () => { wpMarkersRef.current = new Map(); group.remove(); };
  }, [lmap, imageSize, pathWaypoints]);

  const openWpIndex = openWpId == null ? -1 : (pathWaypoints || []).findIndex(w => w.id === openWpId);
  const openWp = openWpIndex >= 0 ? pathWaypoints[openWpIndex] : null;
  useEffect(() => {
    if (!lmap || !imageSize || !openWp || !renderWaypointPopup || !wpPopupEl) {
      if (wpPopupRef.current) { wpPopupRef.current.remove(); wpPopupRef.current = null; }
      if (openWpId != null && !openWp) setOpenWpId(null);
      return;
    }
    let popup = wpPopupRef.current;
    if (!popup) {
      popup = L.popup({ className: 'map-waypoint-popup', offset: [0, -4], maxWidth: 200, autoPan: true });
      popup.setContent(wpPopupEl);
      popup.on('add', () => letReactSeePresses(popup, lmap));
      popup.on('remove', () => { if (wpPopupRef.current === popup) { wpPopupRef.current = null; setOpenWpId(null); } });
      wpPopupRef.current = popup;
    }
    popup.setLatLng(percentToLatLng(openWp.x_percent, openWp.y_percent, imageSize));
    if (!popup.isOpen()) popup.openOn(lmap);
  }, [lmap, imageSize, openWp, openWpId, renderWaypointPopup, wpPopupEl]);
  useEffect(() => () => { wpPopupRef.current = null; setOpenWpId(null); }, [lmap]);

  // ── Desktop pin popup ─────────────────────────────────────────────────────
  // A plain L.popup whose content is a DOM node; React renders into it through
  // a portal below, so the page's context (Chakra theme, toasts, auth) applies.
  // Controlled by openPinId; a user close (button, map click) calls onClosePopup.
  const [popupEl] = useState(() => (typeof document === 'undefined' ? null : document.createElement('div')));
  const openPin = openPinId == null ? null : (pins || []).find(p => p.id === openPinId) || null;
  const showPopup = !!(lmap && imageSize && openPin && renderPopup && popupEl);
  const markerSize = markerPrefs?.size ?? 28;
  useEffect(() => {
    if (!showPopup) {
      if (popupRef.current) {
        closingRef.current = true;
        popupRef.current.remove();
        closingRef.current = false;
        popupRef.current = null;
      }
      return;
    }
    let popup = popupRef.current;
    if (!popup) {
      popup = L.popup({
        className: 'map-pin-popup', maxWidth: 340, minWidth: 220, autoPan: true, closeOnClick: false,
        autoPanPadding: [24, 24], offset: [0, -markerSize / 2],
      });
      popup.setContent(popupEl);
      popup.on('add', () => letReactSeePresses(popup, lmap));
      popup.on('remove', () => {
        if (popupRef.current !== popup) return;
        popupRef.current = null;
        if (!closingRef.current) propsRef.current.onClosePopup?.();
      });
      popupRef.current = popup;
    }
    popup.options.offset = L.point(0, -markerSize / 2);
    popup.setLatLng(percentToLatLng(openPin.x_percent, openPin.y_percent, imageSize));
    if (!popup.isOpen()) popup.openOn(lmap);
  }, [showPopup, lmap, imageSize, openPin?.id, openPin?.x_percent, openPin?.y_percent, markerSize, popupEl]);
  // A torn-down map takes its popup with it.
  useEffect(() => () => { popupRef.current = null; }, [lmap]);

  // Content size changes (markdown, edit mode) re-layout and re-pan the popup.
  // Not popup.update(): Leaflet's update() also runs _updateContent(), which detaches
  // and re-appends our React content node. That blurs a focused note textarea (it
  // saves and closes on blur), so editing the note fought with every resize.
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => {
      relayoutPopup(popupRef.current);
      relayoutPopup(wpPopupRef.current);
    });
    if (popupEl) ro.observe(popupEl);
    if (wpPopupEl) ro.observe(wpPopupEl);
    return () => ro.disconnect();
  }, [popupEl, wpPopupEl]);
  useLayoutEffect(() => {
    relayoutPopup(popupRef.current);
  }, [openPinId]);

  // Unmount: flush the pending camera write.
  useEffect(() => () => clearTimeout(flushRef.current), []);

  return (
    <div ref={outerRef} className={`map-canvas${toolMode !== 'none' ? ' map-canvas--tool' : ''}`}>
      {!imageSize && (
        <div className="map-canvas-loading">
          {loadError ? 'Could not load the map image.' : <Spinner size="lg" />}
        </div>
      )}
      {imageSize && <div key={`${mapId}:${imageUrl}:${sizeKey}`} ref={hostRef} style={{ width: '100%', height: '100%' }} />}
      {showPopup && createPortal(renderPopup(openPin), popupEl)}
      {lmap && openWp && renderWaypointPopup && wpPopupEl
        && createPortal(renderWaypointPopup(openWp, openWpIndex), wpPopupEl)}
    </div>
  );
}
