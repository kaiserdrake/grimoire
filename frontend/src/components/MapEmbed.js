'use client';

// ── ```map embed ──────────────────────────────────────────────────────────────
// A read-only picture of a game map inside a note. It only ever reads: no pin,
// map or saved-camera writes. Data and Leaflet load once it is near the
// viewport. Tapping a pin shows its label and note in a card inside the frame
// (a Leaflet popup would be clipped, or would have to pan the static map).
//
//   raw           block body (see utils/embedBlocks.mjs)
//   gameId        the note's game
//   onPickMap     (choice) => void, another map or focus; set when unlocked
//   onEditSyntax  () => void; set when the note is unlocked

import { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import NextLink from 'next/link';
import { Box, Button, IconButton, Skeleton } from '@chakra-ui/react';
import { FiAlertTriangle, FiCode, FiCrosshair, FiExternalLink, FiMap, FiX } from 'react-icons/fi';
import { embedCamera, mapDeepLink, parseMapBlock } from '@/utils/embedBlocks.mjs';
import { EMBED_MARKER_PREFS, loadEmbedMap } from '@/components/mapEmbedData';
import MapEmbedPicker from '@/components/MapEmbedPicker';
import { markdownSx } from '@/components/map/pinMarkdownSx';

const MapCanvas = dynamic(() => import('@/components/map/MapCanvas'), {
  ssr: false,
  loading: () => <Skeleton height="100%" startColor="var(--color-bg-subtle)" endColor="var(--color-border-subtle)" />,
});
const PinMarkdown = dynamic(() => import('@/components/map/PinMarkdown'));

function useNearViewport() {
  const ref = useRef(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (near || !ref.current) return undefined;
    if (typeof IntersectionObserver === 'undefined') { setNear(true); return undefined; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setNear(true);
    }, { rootMargin: '200px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [near]);
  return [ref, near];
}

function useMapData(gameId, mapId, enabled) {
  const [result, setResult] = useState(null); // { mapId, status, map, pins, categoriesById, apiBase }
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled || !mapId) return undefined;
    let alive = true;
    setResult(null);
    loadEmbedMap(gameId, mapId).then((data) => { if (alive) setResult({ mapId, ...data }); });
    return () => { alive = false; };
  }, [gameId, mapId, enabled, attempt]);
  return [result?.mapId === mapId ? result : null, () => setAttempt((n) => n + 1)];
}

function PinCard({ pin, category, onClose }) {
  const note = (pin.description || '').trim();
  return (
    <div className="map-embed-pin-card" role="dialog" aria-label={pin.displayLabel || 'Pin'}>
      <div className="map-embed-pin-head">
        <span className="map-embed-pin-title">{pin.displayLabel || category?.label || 'Unlabelled pin'}</span>
        <IconButton size="xs" variant="ghost" icon={<FiX size={14} />} aria-label="Close pin" onClick={onClose} />
      </div>
      {note && (
        <Box className="map-embed-pin-note" sx={markdownSx}>
          <PinMarkdown note={note} />
        </Box>
      )}
    </div>
  );
}

export default function MapEmbed({ raw, gameId, onPickMap, onEditSyntax }) {
  const { id: mapId, cam, frame, pin: blockPinId, height } = useMemo(() => parseMapBlock(raw), [raw]);
  const [ref, near] = useNearViewport();
  const [data, retry] = useMapData(gameId, mapId, near);
  const [picking, setPicking] = useState(false);
  // The pin from the block is highlighted from the start; its card opens on a tap.
  const [selected, setSelected] = useState({ id: blockPinId, open: false });
  useEffect(() => { setSelected({ id: blockPinId, open: false }); }, [mapId, blockPinId]);

  const ok = data?.status === 'ok' ? data : null;
  const pins = ok?.pins ?? [];
  const categoriesById = ok?.categoriesById;
  // view: wins; without it the block's pin is centred.
  const point = cam ? null : pins.find((p) => p.id === blockPinId) ?? null;
  const openPin = selected.open ? pins.find((p) => p.id === selected.id) : null;
  const close = () => setSelected((s) => ({ ...s, open: false }));

  const picker = picking && onPickMap && (
    <MapEmbedPicker gameId={gameId}
      onClose={() => setPicking(false)}
      // With a working map this is "Change focus"; otherwise pick a map first.
      mapId={ok ? mapId : undefined} current={{ cam, frame, pin: blockPinId }} height={height}
      onSelect={(choice) => { setPicking(false); onPickMap(choice); }} />
  );
  const editButton = onEditSyntax && (
    <IconButton size="xs" variant="ghost" icon={<FiCode size={13} />}
      aria-label="Edit syntax" title="Edit syntax" onClick={onEditSyntax} />
  );

  if (!mapId || data?.status === 'missing' || data?.status === 'error') {
    const message = !mapId ? 'This map block has no valid id.'
      : data.status === 'missing' ? `Map #${mapId} is no longer available.`
        : `Could not load map #${mapId}.`;
    return (
      <div ref={ref} className="map-embed map-embed-problem">
        <FiAlertTriangle size={14} aria-hidden="true" />
        <span className="map-embed-problem-text">{message}</span>
        {data?.status === 'error' && <Button size="xs" variant="secondary" onClick={retry}>Retry</Button>}
        {data?.status !== 'error' && onPickMap && (
          <Button size="xs" variant="secondary" onClick={() => setPicking(true)}>Pick map</Button>
        )}
        {editButton}
        {picker}
      </div>
    );
  }

  return (
    <div ref={ref} className="map-embed">
      <div className="map-embed-bar">
        <FiMap size={13} aria-hidden="true" />
        <span className="map-embed-title">{ok?.map.name ?? `Map #${mapId}`}</span>
        {ok && (
          <span className="map-embed-count tabular-nums">
            · {ok.pins.length} {ok.pins.length === 1 ? 'pin' : 'pins'}
          </span>
        )}
        <span className="map-embed-actions">
          {ok && onPickMap && (
            <IconButton size="xs" variant="ghost" icon={<FiCrosshair size={13} />}
              aria-label="Change focus" title="Change focus" onClick={() => setPicking(true)} />
          )}
          {editButton}
          {ok && (
            <Button as={NextLink} size="xs" variant="secondary" leftIcon={<FiExternalLink size={11} />}
              style={{ textDecoration: 'none', color: 'var(--color-text-primary)' }}
              href={mapDeepLink({
                gameId, ptId: ok.map.playthrough_id, mapId,
                pin: pins.some((p) => p.id === blockPinId) ? blockPinId : null, cam,
              })}>
              Open in map
            </Button>
          )}
        </span>
      </div>
      <div className="map-embed-frame" style={{ height }}>
        {!ok && <Skeleton height="100%" startColor="var(--color-bg-subtle)" endColor="var(--color-border-subtle)" />}
        {ok && !ok.map.image_url && <div className="map-embed-note">This map has no image.</div>}
        {ok && ok.map.image_url && (
          <MapCanvas
            // initialCamera is only read when the canvas is built.
            key={JSON.stringify([cam, frame, point?.id, point?.x_percent, point?.y_percent])}
            embed
            gameId={gameId}
            mapId={mapId}
            imageUrl={`${ok.apiBase}${ok.map.image_url}`}
            pins={pins}
            markerPrefs={EMBED_MARKER_PREFS}
            openPinId={selected.id}
            initialCamera={(viewport, size) => embedCamera({ cam, frame, point, viewport, size })}
            onPinClick={(p) => setSelected({ id: p.id, open: true })}
            onMapClick={close}
          />
        )}
        {openPin && (
          <PinCard key={openPin.id} pin={openPin} category={categoriesById?.get(openPin.categoryId)} onClose={close} />
        )}
      </div>
      {picker}
    </div>
  );
}
