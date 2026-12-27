'use client';

// Modal-style picker for ```map blocks, used by the notes toolbar ("Insert map")
// and by an embed ("Pick map", "Change focus"). Two steps: a map, then what to
// show of it. With `mapId` it opens at the second step.
// onSelect({ id }) whole map, ({ id, pin }) a pin, ({ id, cam, frame }) an area.
// `current` {cam, frame, pin} and `height` are the block being changed. Nothing
// is written here: no pins, no saved camera.

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import { Button, HStack, IconButton, Spinner } from '@chakra-ui/react';
import { FiMap, FiMinus, FiPlus } from 'react-icons/fi';
import { api } from '@/utils/api';
import { loadGameFiles } from '@/utils/gameFiles.mjs';
import { buildMapTree } from '@/utils/mapFloors.mjs';
import { EMBED_HEIGHT, embedCamera } from '@/utils/embedBlocks.mjs';
import { ptSidebarLabel } from '@/utils/playthroughs';
import { parsePinStyle, pinTypeLabel } from '@/constants/pins';
import { EMBED_MARKER_PREFS, loadEmbedMap } from '@/components/mapEmbedData';

const MapCanvas = dynamic(() => import('@/components/map/MapCanvas'), {
  ssr: false,
  loading: () => <Spinner size="sm" />,
});

// Mouse presses must not move focus out of the note editor.
const keepFocus = (e) => e.preventDefault();

const MODES = [['whole', 'Whole map'], ['pin', 'A pin'], ['area', 'An area']];

const typeLabel = (pin, categoriesById) => {
  const c = categoriesById.get(pin.categoryId);
  if (c) return c.group_name ? `${c.group_name} · ${c.label}` : c.label;
  return pinTypeLabel(parsePinStyle(pin.color).icon);
};

function PinList({ data, onPick }) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const rows = data.pins
    .map((pin) => ({ pin, type: typeLabel(pin, data.categoriesById) }))
    .filter(({ pin, type }) => `${pin.displayLabel} ${type}`.toLowerCase().includes(needle));
  return (
    <>
      <input className="map-embed-picker-search" type="search" value={query}
        placeholder="Search pins" aria-label="Search pins" onChange={(e) => setQuery(e.target.value)} />
      <div className="map-embed-picker-list">
        {rows.length === 0 && (
          <div className="map-embed-note">{data.pins.length ? 'No matching pins.' : 'This map has no pins.'}</div>
        )}
        {rows.map(({ pin, type }) => (
          <Button key={pin.id} size="sm" variant="ghost" justifyContent="space-between" flexShrink={0}
            gap={3} onMouseDown={keepFocus} onClick={() => onPick(pin.id)}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{pin.displayLabel || 'Unlabelled pin'}</span>
            <span style={{ fontWeight: 400, color: 'var(--color-text-muted)' }}>{type}</span>
          </Button>
        ))}
      </div>
    </>
  );
}

// A box as tall as the embed, to pan and zoom to the area wanted.
function AreaPreview({ gameId, data, current, height, onUse }) {
  const [camApi, setCamApi] = useState(null);
  const point = current?.cam ? null : data.pins.find((p) => p.id === current?.pin) ?? null;
  const use = () => {
    const cam = camApi?.centerPercent();
    const frame = camApi?.viewportSize;
    if (cam && frame) onUse({ cam, frame });
  };
  return (
    <>
      <div className="map-embed-preview" style={{ height }}>
        <MapCanvas
          embed
          interactive
          gameId={gameId}
          mapId={data.map.id}
          imageUrl={`${data.apiBase}${data.map.image_url}`}
          pins={data.pins}
          markerPrefs={EMBED_MARKER_PREFS}
          openPinId={current?.pin ?? null}
          initialCamera={(viewport, size) => embedCamera({
            cam: current?.cam, frame: current?.frame, point, viewport, size,
          })}
          onReady={setCamApi}
        />
      </div>
      <div className="map-embed-note">
        Drag and zoom to the area. All of it stays visible on narrower screens.
      </div>
      <HStack spacing={1}>
        <IconButton size="sm" variant="secondary" icon={<FiMinus size={14} />} aria-label="Zoom out"
          onMouseDown={keepFocus} onClick={() => camApi?.zoomOut()} />
        <IconButton size="sm" variant="secondary" icon={<FiPlus size={14} />} aria-label="Zoom in"
          onMouseDown={keepFocus} onClick={() => camApi?.zoomIn()} />
        <Button size="sm" variant="primary" ml="auto" isDisabled={!camApi}
          onMouseDown={keepFocus} onClick={use}>
          Use this view
        </Button>
      </HStack>
    </>
  );
}

function FocusStep({ gameId, mapId, current, height, onSelect }) {
  const [data, setData] = useState(null);
  const [mode, setMode] = useState(current?.cam ? 'area' : current?.pin ? 'pin' : null);
  useEffect(() => {
    let alive = true;
    loadEmbedMap(gameId, mapId).then((res) => { if (alive) setData(res); });
    return () => { alive = false; };
  }, [gameId, mapId]);

  return (
    <>
      <HStack spacing={1} mb={2} flexWrap="wrap">
        {MODES.map(([key, label]) => (
          <Button key={key} size="sm" variant={mode === key ? 'primary' : 'secondary'}
            aria-pressed={mode === key} onMouseDown={keepFocus}
            onClick={() => (key === 'whole' ? onSelect({ id: mapId }) : setMode(key))}>
            {label}
          </Button>
        ))}
      </HStack>
      {mode && !data && <Spinner size="sm" alignSelf="center" m={3} />}
      {mode && data && data.status !== 'ok' && <div className="map-embed-note">Could not load the map.</div>}
      {mode === 'pin' && data?.status === 'ok' && (
        <PinList data={data} onPick={(pin) => onSelect({ id: mapId, pin })} />
      )}
      {mode === 'area' && data?.status === 'ok' && (data.map.image_url
        ? <AreaPreview gameId={gameId} data={data} current={current} height={height}
            onUse={(view) => onSelect({ id: mapId, ...view })} />
        : <div className="map-embed-note">This map has no image.</div>
      )}
    </>
  );
}

function MapList({ gameId, onPick }) {
  const [data, setData] = useState(null); // { pts, byPt } | { error }
  useEffect(() => {
    let alive = true;
    loadGameFiles(api, gameId, null, api.maps.list)
      .then((res) => { if (alive) setData(res); }, (error) => { if (alive) setData({ error }); });
    return () => { alive = false; };
  }, [gameId]);

  const groups = (data?.pts || [])
    .map((pt) => ({ pt, nodes: buildMapTree(data.byPt[pt.id] || []) }))
    .filter((g) => g.nodes.length > 0);

  const row = (map, isFloor) => (
    <Button key={map.id} size="sm" variant="ghost" justifyContent="flex-start" flexShrink={0}
      pl={isFloor ? 8 : 3} leftIcon={<FiMap size={12} />}
      onMouseDown={keepFocus} onClick={() => onPick(map.id)}>
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{map.name}</span>
    </Button>
  );

  return (
    <div className="map-embed-picker-list">
      {!data && <Spinner size="sm" alignSelf="center" m={3} />}
      {data?.error && <div className="map-embed-note">Could not load the maps.</div>}
      {data?.pts && groups.length === 0 && (
        <div className="map-embed-note">No maps yet. Add one in the Maps tab.</div>
      )}
      {groups.map(({ pt, nodes }) => (
        <div key={pt.id} style={{ display: 'flex', flexDirection: 'column' }}>
          {groups.length > 1 && <div className="gp-picker-section">{ptSidebarLabel(pt, data.pts)}</div>}
          {nodes.flatMap(({ map, floors }) => [row(map, false), ...floors.map((f) => row(f, true))])}
        </div>
      ))}
    </div>
  );
}

export default function MapEmbedPicker({
  gameId, mapId, current, height = EMBED_HEIGHT.fallback, onSelect, onClose,
}) {
  const [picked, setPicked] = useState(null);
  const chosen = mapId ?? picked;

  // Focus stays in the note editor, so Escape is caught on the document, before
  // the editor sees it (there it would close the block and strand this picker).
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      closeRef.current();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, []);

  return createPortal(
    <div className="map-embed-picker-backdrop" onMouseDown={(e) => { e.preventDefault(); onClose(); }}>
      <div className={`map-embed-picker${chosen ? ' map-embed-picker--focus' : ''}`}
        role="dialog" aria-label={chosen ? 'Choose what to show' : 'Choose a map'}
        // The search box is the one thing that must be able to take focus.
        onMouseDown={(e) => { if (!e.target.closest('input')) e.preventDefault(); e.stopPropagation(); }}
        onClick={(e) => e.stopPropagation()}>
        {chosen
          // `current` describes the block's own map only.
          ? <FocusStep gameId={gameId} mapId={chosen} current={mapId ? current : undefined}
              height={height} onSelect={onSelect} />
          : <MapList gameId={gameId} onPick={setPicked} />}
        <HStack justify="flex-end" mt={2}>
          {picked && !mapId && (
            <Button size="xs" variant="ghost" mr="auto" onMouseDown={keepFocus} onClick={() => setPicked(null)}>Back</Button>
          )}
          <Button size="xs" variant="ghost" onMouseDown={keepFocus} onClick={onClose}>Cancel</Button>
        </HStack>
      </div>
    </div>,
    document.body,
  );
}
