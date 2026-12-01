'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Flex, HStack, VStack, Text, Button, Spinner, useToast, IconButton,
  Box, Input, Popover, PopoverTrigger, PopoverContent,
  PopoverBody, FormControl, FormLabel, Textarea,
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalCloseButton,
  ModalBody, ModalFooter, Tabs, TabList, Tab, TabPanels, TabPanel,
  Tooltip, Menu, MenuButton, MenuList, MenuItem,
} from '@chakra-ui/react';
import { ChevronDownIcon, ChevronRightIcon } from '@chakra-ui/icons';
import { FiMap, FiUpload, FiX, FiPlus, FiFolder, FiTrash2, FiImage, FiList, FiMaximize, FiSearch, FiZoomIn, FiZoomOut, FiCrosshair, FiTarget, FiSliders, FiSidebar, FiLock, FiUnlock, FiFilter, FiHelpCircle, FiLayers, FiMoreHorizontal } from 'react-icons/fi';
import { TbMapPin, TbRoute } from 'react-icons/tb';
import Navbar from '@/components/Navbar';
import { useAuth } from '@/context/AuthContext';
import { useLastVisited } from '@/context/LastVisitedContext';
import { useTabState } from '@/context/TabStateContext';
import GameDetailModal from '@/components/GameDetailModal';
import RecentDrawer from '@/components/RecentDrawer';
import GameTabBar from '@/components/GameTabBar';
import CameraCapture from '@/components/CameraCapture';
import SidebarSortControl, { useSidebarSort } from '@/components/SidebarSortControl';
import dynamic from 'next/dynamic';
import MapLegend, { MapLegendDrawer } from '@/components/map/MapLegend';
import { PinPopupContent, PinSheet } from '@/components/map/PinPopup';
import QuickAddBar, { quickAddChips, quickAddKeyForDigit, loadQuickAdd, saveQuickAdd } from '@/components/map/QuickAddBar';
import ShortcutHelp from '@/components/map/ShortcutHelp';
import FloorSwitcher from '@/components/map/FloorSwitcher';
import FloorParentModal from '@/components/map/FloorParentModal';
import CategoryIcon from '@/components/map/CategoryIcon';
import { disambiguatePinLabels, refitPins, legendProgress } from '@/utils/mapPins.mjs';
import {
  decoratePins, buildCategoryLegend, minZoomByCategory, trackableKeySet, translateHiddenTypes,
  migrateQuickKey, groupPinsByMap, planTrackToggle, legendKeyOf, styleString,
} from '@/utils/mapCategories.mjs';
import { encodeCamera, parseCameraHash } from '@/utils/mapGeo.mjs';
import {
  buildMapTree, regionOf, adjacentFloor, regionPins, mapLabels, hasFloors, floorCandidates,
  effectiveScope, applyLayout, promoteFloorsOf, countUnfound, regionDate,
} from '@/utils/mapFloors.mjs';
import MapSearch from '@/components/MapSearch';
import { api, getApiBase } from '@/utils/api';
import { useRouter } from 'next/navigation';
import { ptSidebarLabel } from '@/utils/playthroughs';
import { copyText } from '@/utils/clipboard';
import {
  PIN_COLORS, PIN_TYPES, parsePinStyle, pinTypeLabel, encodePinStyle,
} from '@/constants/pins';

// ── Deep-link encoding ────────────────────────────────────────────────────────
// The map and pin ride in the query string; the camera rides in the hash as
// "centre-x, centre-y, scale" (parseCameraHash / encodeCamera in mapGeo.mjs).
// The centre is in the same 0-100 percentages as pins, which mean the same thing
// on any window size.
function readUrlTarget() {
  if (typeof window === 'undefined') return {};
  const params = new URLSearchParams(window.location.search);
  const mapId = Number(params.get('map'));
  const pinId = Number(params.get('pin'));
  return {
    mapId: Number.isFinite(mapId) && mapId > 0 ? mapId : null,
    pinId: Number.isFinite(pinId) && pinId > 0 ? pinId : null,
    cam: parseCameraHash(window.location.hash),
  };
}

// Leaflet touches `window` at import, so the canvas loads on the client only.
const MapCanvas = dynamic(() => import('@/components/map/MapCanvas'), {
  ssr: false,
  loading: () => (
    <Flex justify="center" align="center" height="100%">
      <Spinner style={{ color: 'var(--color-accent)' }} />
    </Flex>
  ),
});

// Marker display preferences, per game, in localStorage.
const MARKER_DEFAULTS = { size: 28, scaleWithMap: false, cluster: true };

// A labelled on/off row for the marker-display popover.
function MarkerToggle({ label, hint, on, onToggle }) {
  return (
    // A bare <button> keeps the platform's grey button face, which has nothing to
    // do with this theme — reset it to a plain clickable row.
    <Box
      as="button"
      type="button"
      onClick={onToggle}
      textAlign="left"
      width="100%"
      style={{
        background: 'transparent',
        border: 'none',
        padding: 0,
        font: 'inherit',
        color: 'inherit',
        cursor: 'pointer',
      }}
    >
      <HStack justify="space-between" align="center" spacing={2}>
        <Text fontSize="11px" style={{ color: 'var(--color-text-primary)' }}>{label}</Text>
        <Box style={{
          width: '30px', height: '17px', flexShrink: 0,
          borderRadius: '999px',
          background: on ? 'var(--color-accent)' : 'var(--color-bg-subtle)',
          border: `1px solid ${on ? 'var(--color-accent)' : 'var(--color-border)'}`,
          position: 'relative',
          transition: 'background 0.12s, border-color 0.12s',
        }}>
          <Box style={{
            position: 'absolute', top: '1px', left: on ? '14px' : '1px',
            width: '13px', height: '13px', borderRadius: '50%',
            background: on ? '#fff' : 'var(--color-text-muted)',
            transition: 'left 0.12s',
          }} />
        </Box>
      </HStack>
      <Text fontSize="10px" mt="2px" style={{ color: 'var(--color-text-muted)', lineHeight: 1.35 }}>
        {hint}
      </Text>
    </Box>
  );
}

// ── Hold-to-delete ────────────────────────────────────────────────────────────
const HOLD_DURATION = 1800;

function HoldToDelete({ onDelete, inMap = false }) {
  const [progress, setProgress] = useState(0);
  const [holding,  setHolding]  = useState(false);
  const startRef = useRef(null);
  const rafRef   = useRef(null);
  const firedRef = useRef(false);

  const tick = useCallback(() => {
    if (!startRef.current) return;
    const p = Math.min((Date.now() - startRef.current) / HOLD_DURATION, 1);
    setProgress(p);
    if (p < 1) { rafRef.current = requestAnimationFrame(tick); }
    else if (!firedRef.current) { firedRef.current = true; onDelete(); reset(); }
  }, [onDelete]);

  const reset = () => {
    cancelAnimationFrame(rafRef.current);
    startRef.current = null;
    firedRef.current = false;
    setProgress(0);
    setHolding(false);
  };

  const start = (e) => {
    e.preventDefault();
    e.stopPropagation();
    startRef.current = Date.now();
    firedRef.current = false;
    setHolding(true);
    rafRef.current = requestAnimationFrame(tick);
  };

  const stop = (e) => {
    e.stopPropagation();
    if (!firedRef.current) reset();
  };

  const radius = 10;
  const svgSize = radius * 2 + 4;
  const circumference = 2 * Math.PI * radius;

  return (
    <Tooltip label="Hold to delete" hasArrow placement="top" openDelay={400}>
    <Box as="button"
        display="inline-flex" alignItems="center" justifyContent="center"
        borderRadius={inMap ? '4px' : 'md'}
        border="none"
        cursor="pointer"
        background="transparent"
        style={inMap
          ? { width: '22px', height: '22px', padding: 2, transition: 'color 0.15s, background 0.15s' }
          : { padding: 2, transition: 'color 0.15s' }}
        color={holding
          ? (inMap ? 'rgba(255,120,120,0.9)' : 'var(--color-danger)')
          : (inMap ? 'rgba(255,255,255,0.45)' : 'var(--color-text-muted)')}
        onMouseDown={start} onMouseUp={stop} onMouseLeave={stop}
        onTouchStart={start} onTouchEnd={stop}
      >
        <svg width={svgSize} height={svgSize} style={{ overflow: 'visible' }}>
          <circle cx={svgSize/2} cy={svgSize/2} r={radius}
            fill="none" stroke="var(--color-border)" strokeWidth="2" />
          {holding && (
            <circle cx={svgSize/2} cy={svgSize/2} r={radius}
              fill="none" stroke="var(--color-danger)" strokeWidth="2"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - progress)}
              strokeLinecap="round"
              transform={`rotate(-90 ${svgSize/2} ${svgSize/2})`}
            />
          )}
          <FiTrash2
            x={svgSize/2 - 6} y={svgSize/2 - 6}
            width={12} height={12}
          />
        </svg>
      </Box>
    </Tooltip>
  );
}

// ── Load an image's intrinsic size ────────────────────────────────────────────
function loadImageSize(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload  = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = reject;
    img.src = src;
  });
}

// ── Toast body for a quick-added pin, with Undo ───────────────────────────────
function UndoToast({ text, onUndo, onClose }) {
  return (
    <HStack spacing={2} px={3} py={2} borderRadius="md" style={{
      background: 'var(--color-bg-surface)',
      border: '1px solid var(--color-border)',
      color: 'var(--color-text-primary)',
      boxShadow: '0 4px 16px rgba(0,0,0,0.4)',
    }}>
      <Text fontSize="sm">{text}</Text>
      <Button size="xs" variant="ghost" onClick={onUndo} style={{ color: 'var(--color-accent)' }}>Undo</Button>
      <IconButton icon={<FiX size={12} />} size="xs" variant="ghost" aria-label="Dismiss" onClick={onClose}
        style={{ color: 'var(--color-text-muted)' }} />
    </HStack>
  );
}

// ── Pin Modal (Add & Edit) ────────────────────────────────────────────────────
function PinModal({ isOpen, onClose, onSave, onDelete, pin, defaultLabel, categories = [] }) {
  const [label,  setLabel]  = useState('');
  const [desc,   setDesc]   = useState('');
  const [color,  setColor]  = useState('blue');
  const [icon,   setIcon]   = useState('location');
  // The picked category's id, or null for "Custom" (a free colour and icon).
  const [categoryId, setCategoryId] = useState(null);
  const [saving, setSaving] = useState(false);
  const labelRef = useRef(null);

  const isEdit = Boolean(pin);
  const picked = categoryId !== null ? categories.find(c => c.id === categoryId) : null;

  useEffect(() => {
    if (isOpen) {
      if (isEdit) {
        const { color: c, icon: ic } = parsePinStyle(pin.color);
        const cid = pin.category_id != null && categories.some(x => x.id === pin.category_id) ? pin.category_id : null;
        setLabel(pin.label || '');
        setDesc(pin.description || '');
        setColor(c);
        setIcon(ic);
        setCategoryId(cid);
      } else {
        setLabel(defaultLabel || '');
        setDesc('');
        setColor('blue');
        setIcon('location');
        setCategoryId(null);
      }
      setSaving(false);
      setTimeout(() => labelRef.current?.focus(), 50);
    }
  }, [isOpen, pin]);

  // Picking a category sets the pin's type; the label follows only while it is
  // empty or still the previous category's label. "Custom" keeps the current
  // colour and icon as a free style.
  const pickCategory = (c) => {
    if (c === null) {
      if (picked) { const s = parsePinStyle(styleString(picked)); setColor(s.color); setIcon(s.icon); }
      setCategoryId(null);
      return;
    }
    if (!label.trim() || (picked && label === picked.label)) setLabel(c.label);
    setCategoryId(c.id);
  };

  const handleSave = async () => {
    if (!label.trim()) return;
    setSaving(true);
    try {
      await onSave({
        label: label.trim(),
        description: desc.trim() || null,
        color: picked ? styleString(picked) : encodePinStyle(color, icon),
        category_id: picked ? picked.id : null,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSave(); }
  };

  const chipStyle = (active) => ({
    display: 'inline-flex', alignItems: 'center', gap: '5px',
    padding: '3px 8px 3px 5px',
    borderRadius: '999px',
    border: active ? '1px solid var(--color-accent)' : '1px solid var(--color-border)',
    background: active ? 'var(--color-accent-subtle)' : 'var(--color-bg-subtle)',
    color: 'var(--color-text-primary)',
    cursor: 'pointer',
    fontSize: '11px',
    transition: 'border-color 0.1s, background 0.1s',
  });

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="sm" isCentered closeOnEsc closeOnOverlayClick={false}>
      <ModalOverlay style={{ background: 'rgba(0,0,0,0.5)' }} />
      <ModalContent style={{
        background: 'var(--color-bg-surface)',
        border: '1px solid var(--color-border)',
        color: 'var(--color-text-primary)',
      }}>
        <ModalHeader fontSize="sm" pb={2}>{isEdit ? 'Edit Pin' : 'Add Pin'}</ModalHeader>
        <ModalCloseButton />
        <ModalBody>
          <VStack spacing={3} align="stretch">
            {/* Pin types: pick one, or Custom for a free colour and icon */}
            {categories.length > 0 && (
              <FormControl>
                <FormLabel fontSize="xs" style={{ color: 'var(--color-text-secondary)' }}>Pin type</FormLabel>
                <Box display="flex" flexWrap="wrap" gap={1.5}>
                  {categories.map(c => (
                    <Box
                      as="button"
                      key={c.id}
                      type="button"
                      aria-pressed={categoryId === c.id}
                      onClick={() => pickCategory(c)}
                      style={chipStyle(categoryId === c.id)}
                    >
                      <CategoryIcon color={c.color} icon={c.icon} iconSrc={c.icon_src} size={16} />
                      <span>{c.label}</span>
                    </Box>
                  ))}
                  <Box
                    as="button"
                    type="button"
                    aria-pressed={categoryId === null}
                    onClick={() => pickCategory(null)}
                    style={chipStyle(categoryId === null)}
                  >
                    <span>Custom</span>
                  </Box>
                </Box>
              </FormControl>
            )}

            <FormControl isRequired>
              <FormLabel fontSize="xs" style={{ color: 'var(--color-text-secondary)' }}>Label</FormLabel>
              <Input
                ref={labelRef}
                size="sm"
                value={label}
                onChange={e => setLabel(e.target.value)}
                onKeyDown={handleKeyDown}
                style={{ background: 'var(--color-bg-subtle)', borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' }}
              />

            </FormControl>
            <FormControl>
              <FormLabel fontSize="xs" style={{ color: 'var(--color-text-secondary)' }}>Description</FormLabel>
              <Textarea
                size="sm"
                value={desc}
                onChange={e => setDesc(e.target.value)}
                placeholder="Optional description"
                rows={2}
                style={{ background: 'var(--color-bg-subtle)', borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' }}
              />
            </FormControl>

            {categoryId === null && (
              <>
            {/* Pin type selector */}
            <FormControl>
              <FormLabel fontSize="xs" style={{ color: 'var(--color-text-secondary)' }}>Type</FormLabel>
              <Box display="grid" gridTemplateColumns="repeat(6, 1fr)" gap={1}>
                {PIN_TYPES.map(t => (
                  <Tooltip key={t.id} label={t.label} hasArrow placement="top" openDelay={200}>
                    <Box
                      as="button"
                      onClick={() => setIcon(t.id)}
                      style={{
                        padding: '4px',
                        borderRadius: '6px',
                        border: icon === t.id ? '2px solid var(--color-accent)' : '2px solid transparent',
                        background: icon === t.id ? 'var(--color-accent-subtle)' : 'var(--color-bg-subtle)',
                        cursor: 'pointer',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        transition: 'border-color 0.1s, background 0.1s',
                      }}
                    >
                      <div style={{ width: 24, height: 24 }}>
                        {t.svg(`var(--color-pin-${color})`)}
                      </div>
                    </Box>
                  </Tooltip>
                ))}
              </Box>
            </FormControl>

            {/* Color selector */}
            <FormControl>
              <FormLabel fontSize="xs" style={{ color: 'var(--color-text-secondary)' }}>Color</FormLabel>
              <HStack spacing={2}>
                {PIN_COLORS.map(c => (
                  <Box
                    key={c}
                    as="button"
                    w="20px" h="20px" borderRadius="full"
                    background={`var(--color-pin-${c})`}
                    onClick={() => setColor(c)}
                    style={{
                      outline: color === c ? '2px solid var(--color-accent)' : '2px solid transparent',
                      outlineOffset: '2px',
                      cursor: 'pointer',
                    }}
                  />
                ))}
              </HStack>
            </FormControl>
              </>
            )}
          </VStack>
        </ModalBody>
        <ModalFooter gap={2} pt={2}>
          {isEdit && (
            <HoldToDelete onDelete={onDelete} />
          )}
          <div style={{ flex: 1 }} />
          <Button size="sm" variant="ghost" onClick={onClose}
            style={{ color: 'var(--color-text-secondary)' }}>
            Cancel
          </Button>
          <Button size="sm" isLoading={saving} isDisabled={!label.trim()}
            onClick={handleSave}
            style={{ background: 'var(--color-accent)', color: 'white' }}>
            {isEdit ? 'Save' : 'Add Pin'}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}

// ── Sidebar ───────────────────────────────────────────────────────────────────
function Sidebar({
  game, playthroughs, treeByPt, mapsByPt, pinsByMap,
  activeMapId, activePinId, isLocked, onLayerAction,
  onSelectMap, onSelectPin, onNewMap, onDeleteMap,
  initialPtId, onOpenGame, gameId,
  sort, onToggleSortMode, onToggleSortDir,
}) {
  const router = useRouter();
  const [expandedPts,  setExpandedPts]  = useState({});
  const [expandedMaps, setExpandedMaps] = useState({});

  // Auto-expand initial playthrough
  useEffect(() => {
    if (initialPtId) setExpandedPts(prev => ({ ...prev, [initialPtId]: true }));
  }, [initialPtId]);

  const togglePt  = (id) => setExpandedPts(prev  => ({ ...prev, [id]: !prev[id]  }));
  const toggleMap = (id) => setExpandedMaps(prev => ({ ...prev, [id]: !prev[id] }));

  return (
    <div className="notes-sidebar">
      {/* Header */}
      <div className="notes-sidebar-header">
        <button className="notes-sidebar-title-btn" onClick={onOpenGame} title={game?.title}>
          <FiFolder size={13} style={{ flexShrink: 0, color: 'var(--color-accent)' }} />
          <span className="notes-sidebar-title-text">{game?.title ?? '…'}</span>
        </button>
        <SidebarSortControl sort={sort} onToggleMode={onToggleSortMode} onToggleDir={onToggleSortDir} />
      </div>

      {/* Tree */}
      <div className="notes-sidebar-tree">
        {playthroughs.map((pt, i) => {
          const tree   = treeByPt[pt.id] || [];
          const ptMaps = mapsByPt[pt.id] || [];
          const ptOpen = !!expandedPts[pt.id];

          return (
            <div key={pt.id}>
              {/* Playthrough folder row */}
              <div
                className="notes-sidebar-folder"
                onClick={() => togglePt(pt.id)}
              >
                {ptOpen
                  ? <ChevronDownIcon  boxSize={3} style={{ flexShrink: 0 }} />
                  : <ChevronRightIcon boxSize={3} style={{ flexShrink: 0 }} />}
                <FiFolder size={12} style={{
                  flexShrink: 0,
                  color: ptOpen ? 'var(--color-accent)' : 'var(--color-text-muted)',
                }} />
                <Tooltip label={pt.platform} hasArrow placement="right" openDelay={300}>
                  <Text fontSize="11px" noOfLines={1} flex={1} style={{ color: 'var(--color-text-secondary)' }}>
                    {ptSidebarLabel(pt, playthroughs)}
                  </Text>
                </Tooltip>
                <IconButton
                  icon={<FiPlus size={10} />}
                  size="xs" variant="ghost" aria-label="Add map"
                  onClick={e => { e.stopPropagation(); onNewMap(pt.id); }}
                  style={{ color: 'var(--color-text-muted)', minWidth: '18px', height: '18px' }}
                />
              </div>

              {/* Maps under this playthrough */}
              {ptOpen && (
                <div className="notes-sidebar-files">
                  {tree.length === 0 && (
                    <Text fontSize="10px" style={{
                      color: 'var(--color-text-muted)',
                      paddingLeft: '2rem',
                      fontStyle: 'italic',
                    }}>
                      No maps
                    </Text>
                  )}

                  {tree.map(node => {
                    const renderRow = (map, floorIndex) => {
                      const isFloor  = floorIndex != null;
                      const mapOpen  = !!expandedMaps[map.id];
                      const isActive = map.id === activeMapId;
                      const rawPins  = pinsByMap[map.id] || [];
                      const pins     = disambiguatePinLabels(rawPins);
                      const withFloors = !isFloor && node.floors.length > 0;
                      const candidates = floorCandidates(map, ptMaps);
                      let makeFloorTip = null;
                      if (hasFloors(map.id, ptMaps)) makeFloorTip = 'Has floors. Move them first.';
                      else if (candidates.length === 0) makeFloorTip = 'No other base map in this playthrough';

                      return (
                        <div key={map.id}>
                          {/* Map row */}
                          <div
                            className={`notes-sidebar-file${isActive ? ' active' : ''}`}
                            style={{ paddingLeft: isFloor ? '2.8rem' : '1.8rem' }}
                            onClick={() => { onSelectMap(pt.id, map); }}
                          >
                            {/* Expand/collapse pins toggle */}
                            <Box
                              as="span"
                              display="inline-flex"
                              alignItems="center"
                              onClick={e => { e.stopPropagation(); toggleMap(map.id); }}
                              style={{ flexShrink: 0, cursor: 'pointer' }}
                            >
                              {mapOpen
                                ? <ChevronDownIcon  boxSize={3} />
                                : <ChevronRightIcon boxSize={3} />}
                            </Box>
                            {isFloor ? <FiLayers size={11} style={{ flexShrink: 0 }} /> : <FiMap size={11} style={{ flexShrink: 0 }} />}
                            <Text fontSize="11px" noOfLines={1} flex={1}>
                              {map.name}
                            </Text>
                            {isActive && !isLocked && (
                              <Menu isLazy placement="bottom-end">
                                <MenuButton
                                  as={IconButton}
                                  icon={<FiMoreHorizontal size={12} />}
                                  size="xs" variant="ghost" aria-label="Map actions"
                                  onClick={e => e.stopPropagation()}
                                  style={{ color: 'var(--color-text-muted)', minWidth: '18px', height: '18px' }}
                                />
                                <MenuList
                                  onClick={e => e.stopPropagation()}
                                  bg="var(--color-bg-surface)" borderColor="var(--color-border)"
                                  minW="170px" fontSize="xs" zIndex={20}
                                >
                                  <MenuItem fontSize="xs" onClick={() => onLayerAction('rename', map)}>Rename…</MenuItem>
                                  {!isFloor && (
                                    <>
                                      <MenuItem fontSize="xs" onClick={() => onLayerAction('addFloor', map)}>Add floor…</MenuItem>
                                      <Tooltip label={makeFloorTip} isDisabled={!makeFloorTip} hasArrow placement="left">
                                        <span>
                                          <MenuItem fontSize="xs" isDisabled={!!makeFloorTip}
                                            onClick={() => onLayerAction('makeFloor', map)}>
                                            Make floor of…
                                          </MenuItem>
                                        </span>
                                      </Tooltip>
                                    </>
                                  )}
                                  {isFloor && (
                                    <>
                                      <MenuItem fontSize="xs" isDisabled={floorIndex <= 0}
                                        onClick={() => onLayerAction('up', map)}>Move up</MenuItem>
                                      <MenuItem fontSize="xs" isDisabled={floorIndex >= node.floors.length - 1}
                                        onClick={() => onLayerAction('down', map)}>Move down</MenuItem>
                                      <MenuItem fontSize="xs" onClick={() => onLayerAction('moveBase', map)}>Move to another base…</MenuItem>
                                      <MenuItem fontSize="xs" onClick={() => onLayerAction('detach', map)}>Make separate map</MenuItem>
                                    </>
                                  )}
                                </MenuList>
                              </Menu>
                            )}
                            {isActive && (
                              withFloors
                                ? (
                                  <Tooltip label="Its floors become separate maps." hasArrow placement="top">
                                    <span><HoldToDelete onDelete={() => onDeleteMap(map.id)} /></span>
                                  </Tooltip>
                                )
                                : <HoldToDelete onDelete={() => onDeleteMap(map.id)} />
                            )}
                          </div>

                          {/* Pins under this map */}
                          {mapOpen && pins.map(pin => (
                            <div
                              key={pin.id}
                              className={`notes-sidebar-file${pin.id === activePinId ? ' active' : ''}`}
                              style={{ paddingLeft: isFloor ? '3.8rem' : '3rem' }}
                              onClick={() => onSelectPin(pin.id, pt.id, map)}
                            >
                              <Box
                                w="8px" h="8px" borderRadius="full" flexShrink={0}
                                background={`var(--color-pin-${parsePinStyle(pin.color).color})`}
                              />
                              <Text fontSize="10px" noOfLines={1} flex={1}>
                                {pin.displayLabel}
                              </Text>
                            </div>
                          ))}
                        </div>
                      );
                    };

                    return (
                      <div key={node.map.id}>
                        {renderRow(node.map, null)}
                        {node.floors.map((f, i) => renderRow(f, i))}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Rename modal ──────────────────────────────────────────────────────────────
// onConfirm(name) returns a promise; the modal closes unless it resolves false.
function RenameMapModal({ map, onClose, onConfirm }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (map) { setName(map.name ?? ''); setBusy(false); } }, [map]);
  const trimmed = name.trim();
  const canSave = trimmed.length > 0 && trimmed.length <= 100 && trimmed !== map?.name;
  const save = async () => {
    if (!canSave || busy) return;
    setBusy(true);
    const ok = await onConfirm(map, trimmed);
    setBusy(false);
    if (ok !== false) onClose();
  };
  return (
    <Modal isOpen={!!map} onClose={onClose} size="sm" isCentered>
      <ModalOverlay />
      <ModalContent style={{
        background: 'var(--color-bg-surface)',
        border: '1px solid var(--color-border)',
        color: 'var(--color-text-primary)',
      }}>
        <ModalHeader fontSize="sm">Rename map</ModalHeader>
        <ModalCloseButton />
        <ModalBody>
          <Input size="sm" value={name} maxLength={100} autoFocus
            onChange={e => setName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); save(); } }}
            aria-label="Map name"
            style={{ background: 'var(--color-bg-subtle)', borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' }}
          />
        </ModalBody>
        <ModalFooter gap={2}>
          <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button size="sm" isLoading={busy} isDisabled={!canSave} onClick={save}
            style={{ background: 'var(--color-accent)', color: 'white' }}>
            Save
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}

// ── Map Modal ─────────────────────────────────────────────────────────────
// mode: 'create' adds a new map (asks for a name); 'update' swaps the image of an
// existing map (keeps its name, pins and other data) and re-fits the pins.
function NewMapModal({ isOpen, onClose, onConfirm, uploading, gameId, apiBase, mode = 'create', title }) {
  const isUpdate = mode === 'update';
  const [name,       setName]       = useState('');
  const [tab,        setTab]        = useState(0);
  const [file,       setFile]       = useState(null);
  const [urlInput,   setUrlInput]   = useState('');
  const [attachments, setAttachments] = useState([]);
  const [selectedAtt, setSelectedAtt] = useState(null);
  const toast = useToast();

  useEffect(() => {
    if (!isOpen) return;
    setName(''); setFile(null); setUrlInput(''); setSelectedAtt(null); setTab(0);
    api.attachments.list(gameId, 'maps').then(setAttachments).catch(() => {});
  }, [isOpen, gameId]);

  const hasImage  = file || urlInput.trim() || selectedAtt;
  const canSubmit = isUpdate ? hasImage : (name.trim() && hasImage);

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="md" isCentered>
      <ModalOverlay />
      <ModalContent style={{
        background: 'var(--color-bg-surface)',
        border: '1px solid var(--color-border)',
        color: 'var(--color-text-primary)',
      }}>
        <ModalHeader fontSize="sm">{isUpdate ? 'Update Map Image' : (title ?? 'Add Map')}</ModalHeader>
        <ModalCloseButton />
        <ModalBody>
          <VStack spacing={4} align="stretch">
            {isUpdate ? (
              <Text fontSize="xs" style={{ color: 'var(--color-text-muted)' }}>
                Pick a new image for this map. Pins and other data are kept; pin positions
                are re-fitted to the new image.
              </Text>
            ) : (
              <FormControl isRequired>
                <FormLabel fontSize="xs" style={{ color: 'var(--color-text-secondary)' }}>Map Name</FormLabel>
                <Input size="sm" value={name} onChange={e => setName(e.target.value)}
                  placeholder="e.g. World Map"
                  style={{ background: 'var(--color-bg-subtle)', borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' }}
                />
              </FormControl>
            )}

            <Tabs index={tab} onChange={setTab} size="sm" variant="enclosed">
              <TabList mb={3}>
                <Tab fontSize="xs" color="var(--color-text-muted)" bg="transparent" borderRadius="md"
                  _selected={{ bg: 'var(--color-accent-subtle)', color: 'var(--color-accent)', fontWeight: 600 }}
                  _hover={{ color: 'var(--color-text-primary)' }}>Existing</Tab>
                <Tab fontSize="xs" color="var(--color-text-muted)" bg="transparent" borderRadius="md"
                  _selected={{ bg: 'var(--color-accent-subtle)', color: 'var(--color-accent)', fontWeight: 600 }}
                  _hover={{ color: 'var(--color-text-primary)' }}>Upload</Tab>
                <Tab fontSize="xs" color="var(--color-text-muted)" bg="transparent" borderRadius="md"
                  _selected={{ bg: 'var(--color-accent-subtle)', color: 'var(--color-accent)', fontWeight: 600 }}
                  _hover={{ color: 'var(--color-text-primary)' }}>URL</Tab>
                <Tab fontSize="xs" color="var(--color-text-muted)" bg="transparent" borderRadius="md"
                  _selected={{ bg: 'var(--color-accent-subtle)', color: 'var(--color-accent)', fontWeight: 600 }}
                  _hover={{ color: 'var(--color-text-primary)' }}>Camera</Tab>
              </TabList>
              <TabPanels>
                {/* Existing attachments tab */}
                <TabPanel p={0} pt={3}>
                  {attachments.length === 0 ? (
                    <Text fontSize="xs" style={{ color: 'var(--color-text-muted)', fontStyle: 'italic' }}>
                      No existing map images
                    </Text>
                  ) : (
                    <Box display="grid" gridTemplateColumns="repeat(3, 1fr)" gap={2}>
                      {attachments.map(att => (
                        <Box
                          key={att.id}
                          as="button"
                          borderRadius="md"
                          overflow="hidden"
                          onClick={() => setSelectedAtt(att)}
                          style={{
                            border: selectedAtt?.id === att.id
                              ? '2px solid var(--color-accent)'
                              : '1px solid var(--color-border-subtle)',
                            cursor: 'pointer', padding: 0,
                            display: 'flex', flexDirection: 'column', alignItems: 'stretch',
                            transition: 'border-color 0.1s',
                          }}>
                          <Box h="72px" overflow="hidden" style={{ background: 'var(--color-bg-page)' }}>
                            <img
                              src={`${apiBase}${att.url}`}
                              alt={att.original_name || att.filename}
                              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                            />
                          </Box>
                          <Box px={1} py={0.5}>
                            <Text fontSize="9px" noOfLines={1} style={{ color: 'var(--color-text-muted)', textAlign: 'left' }}>
                              {att.original_name || att.filename}
                            </Text>
                          </Box>
                        </Box>
                      ))}
                    </Box>
                  )}
                </TabPanel>

                {/* Upload tab */}
                <TabPanel p={0}>
                  <Box
                    as="label" htmlFor="map-upload"
                    display="flex" flexDirection="column" alignItems="center" justifyContent="center"
                    py={6} cursor="pointer"
                    style={{
                      background: 'var(--color-bg-subtle)',
                      border: '2px dashed var(--color-border)',
                      borderRadius: 'var(--radius-md)',
                      color: 'var(--color-text-muted)',
                    }}
                  >
                    <FiUpload size={24} style={{ marginBottom: '0.5rem' }} />
                    <Text fontSize="sm">{file ? file.name : 'Click to upload image'}</Text>
                    <input id="map-upload" type="file" accept="image/png,image/jpeg,image/webp,image/gif" style={{ display: 'none' }}
                      onChange={e => setFile(e.target.files[0] || null)} />
                  </Box>
                </TabPanel>

                {/* URL tab */}
                <TabPanel p={0} pt={3}>
                  <FormControl>
                    <FormLabel fontSize="xs" style={{ color: 'var(--color-text-secondary)' }}>Image URL</FormLabel>
                    <Input size="sm" value={urlInput} onChange={e => setUrlInput(e.target.value)}
                      placeholder="https://..."
                      style={{ background: 'var(--color-bg-subtle)', borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' }}
                    />
                  </FormControl>
                </TabPanel>

                {/* Camera tab */}
                <TabPanel p={0} pt={3}>
                  <CameraCapture active={isOpen && tab === 3} onCapture={setFile} />
                </TabPanel>
              </TabPanels>
            </Tabs>
          </VStack>
        </ModalBody>
        <ModalFooter>
          <HStack spacing={2}>
            <Button size="sm" variant="ghost" onClick={onClose}
              style={{ color: 'var(--color-text-secondary)' }}>
              Cancel
            </Button>
            <Button size="sm" isLoading={uploading} loadingText={isUpdate ? 'Updating…' : 'Uploading…'} spinnerPlacement="start"
              isDisabled={!canSubmit}
              onClick={() => onConfirm({
                name: name.trim(),
                attachmentId: tab === 0 ? selectedAtt?.id : undefined,
                file: (tab === 1 || tab === 3) ? file : null,
                url: tab === 2 ? urlInput.trim() : null,
              })}
              style={{ background: 'var(--color-accent)', color: 'white', border: 'none' }}
            >
              {isUpdate ? 'Update Image' : (tab === 0 ? 'Use Image' : 'Upload')}
            </Button>
          </HStack>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function MapPage({ params }) {
  const { id, ptId: initialPtId } = params;
  const toast   = useToast();
  const { user } = useAuth();
  const [apiBase, setApiBase] = useState('');
  const { visitMap } = useLastVisited();
  const { mapState, setMapState } = useTabState();
  const [gameModalOpen, setGameModalOpen] = useState(false);
  const mapStateRef = useRef(mapState);
  mapStateRef.current = mapState;

  // ── Data state ──────────────────────────────────────────────────────────────
  const [game,         setGame]         = useState(null);
  const [playthroughs, setPlaythroughs] = useState([]);
  const [mapsByPt,     setMapsByPt]     = useState({});
  const [pinsByMap,    setPinsByMap]    = useState({});
  const { sort: mapSort, toggleMode: toggleSortMode, toggleDir: toggleSortDir, sortItems: sortMaps } =
    useSidebarSort('grimoire:mapsSort');

  // Sidebar map lists under the user's chosen sort (recent/alphabetical, asc/desc).
  const sortedMapsByPt = useMemo(() => {
    const out = {};
    for (const ptId of Object.keys(mapsByPt)) {
      out[ptId] = sortMaps(mapsByPt[ptId], m => m.name, m => m.updated_at ?? m.created_at);
    }
    return out;
  }, [mapsByPt, sortMaps]);

  // The sidebar tree: bases sorted by the chosen sort (a region sorts by its newest
  // member); floors keep their layer order.
  const treeByPt = useMemo(() => {
    const out = {};
    for (const ptId of Object.keys(mapsByPt)) {
      out[ptId] = sortMaps(buildMapTree(mapsByPt[ptId]), n => n.map.name, n => regionDate(n));
    }
    return out;
  }, [mapsByPt, sortMaps]);
  const labelById = useMemo(() => mapLabels(mapsByPt), [mapsByPt]);
  const regionIdByMap = useMemo(() => {
    const out = new Map();
    for (const ptId of Object.keys(mapsByPt)) {
      for (const n of buildMapTree(mapsByPt[ptId])) {
        out.set(n.map.id, n.map.id);
        for (const f of n.floors) out.set(f.id, n.map.id);
      }
    }
    return out;
  }, [mapsByPt]);

  // Bump a map's modified date locally so "recent" sorting reflects pin/image edits
  // without a refetch (the backend bumps updated_at on the same operations).
  const touchMap = (mapId) => {
    const now = new Date().toISOString();
    setMapsByPt(prev => {
      const next = {};
      for (const ptId of Object.keys(prev)) {
        next[ptId] = prev[ptId].map(m => m.id === mapId ? { ...m, updated_at: now } : m);
      }
      return next;
    });
  };
  // The game's pin types (API rows with `icon_src`). [] when the load failed: every pin then shows as Uncategorised.
  const [categories,   setCategories]   = useState([]);
  const [categoriesState, setCategoriesState] = useState('loading'); // 'loading' | 'ok' | 'failed'
  const categoriesById = useMemo(() => new Map(categories.map(c => [c.id, c])), [categories]);
  const [loading,      setLoading]      = useState(true);

  // ── Legend / visibility state ───────────────────────────────────────────────
  const [hiddenTypes, setHiddenTypes] = useState(() => new Set()); // legend keys (c:<id> / u:<color:icon>) hidden on the map
  const [legendScope, setLegendScope] = useState('map');  // 'map' | 'region' | 'pt' — which counts the legend shows
  const [legendQuery, setLegendQuery] = useState('');     // legend search text
  const [mapsOpen,    setMapsOpen]    = useState(true);   // sidebar "Maps" section expanded
  const [legendOpen,  setLegendOpen]  = useState(true);   // sidebar "Legend" section expanded
  const [hideFound,    setHideFound]    = useState(false);  // hide markers already found
  const soloRef = useRef(null);                             // { key, saved: Set } for "Only this"
  const [filtersOpen, setFiltersOpen]   = useState(false);  // phones: the legend drawer
  const [helpOpen,    setHelpOpen]      = useState(false);  // keyboard shortcut help
  const [quickKey,    setQuickKey]      = useState(null);   // quick-add key (`c:<id>`) or null = ask

  // ── Active selection (persisted via TabStateContext) ────────────────────────
  const [openPinId, setOpenPinId] = useState(null);

  const [recentOpen, setRecentOpen] = useState(false);

  const activeMap   = mapState.activeMap;
  const activePtId  = mapState.activePtId;
  const activePinId = mapState.activePinId;

  const setActiveMap   = (map) => setMapState((s) => ({ ...s, activeMap: map ?? null, activeMapId: map?.id ?? null }));
  const setActivePtId  = (val) => setMapState((s) => ({ ...s, activePtId: val }));
  const setActivePinId = (val) => setMapState((s) => ({ ...s, activePinId: val }));

  // ── Tool mode: 'none' | 'pin' | 'path' ────────────────────────────────────
  const [toolMode, setToolMode] = useState('none');

  // ── Phones: view first ──────────────────────────────────────────────────────
  // On a phone the map opens locked: no adding, editing, moving or deleting pins,
  // only viewing, marking found and copying links. Unlock is per visit (not saved).
  const [isMobile] = useState(() =>
    typeof window !== 'undefined' && !!window.matchMedia?.('(max-width: 768px)').matches);
  const [mobileUnlocked, setMobileUnlocked] = useState(false);
  const isLocked = isMobile && !mobileUnlocked;

  // Sidebar (maps + legend) starts collapsed. Desktop remembers the last choice;
  // phones always start collapsed and fold it away after a map or pin is picked.
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    if (typeof window === 'undefined' || isMobile) return false;
    try { return localStorage.getItem('grimoire:mapSidebarOpen') === '1'; } catch { return false; }
  });
  const toggleSidebar = () => setSidebarOpen((open) => {
    if (!isMobile) { try { localStorage.setItem('grimoire:mapSidebarOpen', open ? '0' : '1'); } catch {} }
    return !open;
  });

  // ── Find-a-marker palette ───────────────────────────────────────────────────
  const [searchOpen, setSearchOpen] = useState(false);

  // ── Keyboard navigation ─────────────────────────────────────────────────────
  // One listener for the page's lifetime, delegating to a handler rebuilt each
  // render. Binding the handler directly would re-attach it on every camera
  // frame, since the state it reads changes that often.
  const keyHandlerRef = useRef(null);
  useEffect(() => {
    const onKey = (e) => keyHandlerRef.current?.(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Remembers where "next unfound" got to, so repeated presses walk the list
  // instead of bouncing between the two markers nearest the camera.
  const lastUnfoundRef = useRef(null);

  // ── Marker display: size, whether markers zoom with the map, clustering ─────
  const [markerPrefs, setMarkerPrefs] = useState(() => {
    if (typeof window === 'undefined') return MARKER_DEFAULTS;
    try {
      const saved = JSON.parse(localStorage.getItem(`grimoire:mapMarkers:${id}`) || 'null');
      if (saved && typeof saved === 'object') return { ...MARKER_DEFAULTS, ...saved };
    } catch {}
    return MARKER_DEFAULTS;
  });
  const updateMarkerPrefs = (patch) => setMarkerPrefs(prev => {
    const next = { ...prev, ...patch };
    try { localStorage.setItem(`grimoire:mapMarkers:${id}`, JSON.stringify(next)); } catch {}
    return next;
  });

  // ── Camera: owned by MapCanvas, which hands back an API through onReady ─────
  // `cam` pairs the API with the map it was built for, so a camera call can
  // never land on the previous map while a switch is still settling.
  const [cam,    setCam]    = useState(null);  // { api, mapId }
  const [camera, setCamera] = useState(null);  // last { cx, cy, scale, minScale, maxScale }
  const activeMapIdRef = useRef(null);
  activeMapIdRef.current = activeMap?.id ?? null;
  const camApi   = cam && cam.mapId === activeMap?.id ? cam.api : null;
  const view     = camApi && camera ? { scale: camera.scale } : null;
  const minScale = camera?.minScale ?? 0;
  const maxScale = camera?.maxScale ?? Infinity;

  // A camera carried in a link: handed to MapCanvas as `initialCamera` for that
  // map's first build, then dropped.
  const initialCamRef = useRef(null); // { mapId, cam }

  const handleCanvasReady = (api) => {
    if (!api) { setCam(null); setCamera(null); return; }
    setCam({ api, mapId: activeMapIdRef.current });
    const v = api.getView();
    setCamera(v ? { cx: v.cx, cy: v.cy, scale: v.scale, minScale: api.minScale, maxScale: api.maxScale } : null);
    if (initialCamRef.current?.mapId === activeMapIdRef.current) initialCamRef.current = null;
  };

  // A jump to a pin on another map has to wait until that map is built.
  const pendingViewRef = useRef(null); // { mapId, focus?: {x,y,scale} }
  useEffect(() => {
    const target = pendingViewRef.current;
    if (!target || !camApi || activeMap?.id !== target.mapId) return;
    pendingViewRef.current = null;
    if (target.focus) camApi.focusOn(target.focus.x, target.focus.y, { scale: target.focus.scale });
  }, [camApi, activeMap?.id]);

  // ── Deep links ──────────────────────────────────────────────────────────────
  // The address bar tracks map, selected pin and camera, so a location can be
  // bookmarked, pasted into a note, or opened on another device. Written with
  // history.replaceState rather than the Next router: this fires every time the
  // camera settles and must not re-render the tree.
  useEffect(() => {
    if (!activeMap || !camApi || !camera) return;
    const t = setTimeout(() => {
      const c = camApi.centerPercent();
      if (!c) return;
      const params = new URLSearchParams(window.location.search);
      params.set('map', String(activeMap.id));
      if (activePinId != null) params.set('pin', String(activePinId));
      else params.delete('pin');
      // Carry the existing state object through — the App Router keeps its own
      // routing data in there, and nulling it breaks in-app back/forward.
      window.history.replaceState(window.history.state, '',
        `${window.location.pathname}?${params}${encodeCamera(c)}`);
    }, 300);
    return () => clearTimeout(t);
  }, [activeMap, activePinId, camApi, camera]);

  // ── Pin placement — modal flow ─────────────────────────────────────────────
  const [pendingPin,      setPendingPin]      = useState(null); // { x_percent, y_percent }
  const [showPinModal,    setShowPinModal]    = useState(false);
  const [editingPin, setEditingPin] = useState(null); // pin object being edited


  // ── Path drawing ───────────────────────────────────────────────────────────
  // Only one path at a time; stored as array of { x_percent, y_percent, id }
  const [pathWaypoints, setPathWaypoints] = useState([]);

  // ── Upload modal ─────────────────────────────────────────────────────────────
  const [newMapPtId, setNewMapPtId] = useState(null);
  const [newMapFloorOf, setNewMapFloorOf] = useState(null); // base map a new map is attached to, or null
  const [parentModal, setParentModal] = useState(null);     // { map, mode: 'make' | 'move' }
  const [renaming, setRenaming] = useState(null);           // map being renamed
  const [uploading,  setUploading]  = useState(false);

  // ── Update-image modal ───────────────────────────────────────────────────────
  const [updatingImage, setUpdatingImage] = useState(false); // modal open flag
  const [savingImage,    setSavingImage]   = useState(false); // in-flight flag

  // ── Register last visited ───────────────────────────────────────────────────
  useEffect(() => {
    if (game) visitMap(id, initialPtId, game.title, game.cover_url ?? null);
  }, [game]);

  // ── Load all playthroughs + their maps ─────────────────────────────────────
  useEffect(() => {
    if (!user) return;
    const load = async () => {
      try {
        const [g, pts] = await Promise.all([
          api.games.get(id),
          api.playthroughs.list(id),
        ]);
        setGame(g);
        setPlaythroughs(pts);

        // Pin types: a failure leaves [] (all pins Uncategorised) and keeps the hidden set unmigrated.
        try {
          setCategories(await api.mapCategories.list(id));
          setCategoriesState('ok');
        } catch {
          setCategories([]);
          setCategoriesState('failed');
        }

        const mapLists = await Promise.all(pts.map(pt => api.maps.list(pt.id)));
        const byPt = {};
        pts.forEach((pt, i) => { byPt[pt.id] = mapLists[i]; });
        setMapsByPt(byPt);

        const allMaps    = Object.values(byPt).flat();

        // Eager-load pins for every map so the sidebar tree and the per-game
        // pin statistics are accurate without waiting for each map to be opened.
        // One request for the whole game. A 404 means a backend that predates it:
        // fall back to one call per map.
        const allMapIds = allMaps.map(m => m.id);
        let pinsObj;
        try {
          pinsObj = groupPinsByMap(await api.pins.listForGame(id), allMapIds);
        } catch (err) {
          if (err?.status !== 404) throw err;
          const pinLists = await Promise.all(allMaps.map(m => api.pins.list(m.id).catch(() => [])));
          pinsObj = {};
          allMaps.forEach((m, i) => { pinsObj[m.id] = pinLists[i]; });
        }
        setPinsByMap(pinsObj);

        const ptOf = (mapId) => Object.keys(byPt).find((ptId) =>
          byPt[ptId].some((m) => m.id === mapId)
        );

        // A link in the address bar outranks whatever map the session last had
        // open — following it is the whole point of pasting one.
        const url = readUrlTarget();
        const linkedMap = url.mapId != null ? allMaps.find((m) => m.id === url.mapId) : null;

        const savedMapId = mapStateRef.current.activeMapId;
        const restoredMap = !linkedMap && savedMapId != null
          ? allMaps.find((m) => m.id == savedMapId)
          : null;

        if (linkedMap) {
          if (url.cam) initialCamRef.current = { mapId: linkedMap.id, cam: url.cam };
          const linkedPinId = (pinsObj[linkedMap.id] || []).some(p => p.id === url.pinId) ? url.pinId : null;
          await selectMap(ptOf(linkedMap.id), linkedMap, byPt);
          if (linkedPinId != null) { setActivePinId(linkedPinId); setOpenPinId(linkedPinId); }
        } else if (restoredMap) {
          setActivePtId(ptOf(restoredMap.id));
        } else {
          const initialPt = pts.find(p => String(p.id) === String(initialPtId)) ?? pts[0];
          if (initialPt) {
            // Open whichever map the sidebar will show first under the current sort.
            const firstMap = sortMaps(buildMapTree(byPt[initialPt.id] || []), n => n.map.name, n => regionDate(n))[0]?.map;
            if (firstMap) await selectMap(initialPt.id, firstMap, byPt);
          }
        }
      } catch (err) {
        toast({ title: 'Failed to load', description: err.message, status: 'error', duration: 4000 });
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [id, user]);

  // The canvas needs the real image URL up front: a relative one would 404 against
  // the frontend and show an error until the base arrives.
  const [apiBaseReady, setApiBaseReady] = useState(false);
  useEffect(() => {
    getApiBase().then(setApiBase).catch(() => {}).finally(() => setApiBaseReady(true));
  }, []);

  // The remembered quick-add category for this game, migrated to a `c:<id>` key
  // once the categories are known (an old "color:icon" maps to the first type
  // with that style; anything stale becomes "ask").
  useEffect(() => {
    const stored = loadQuickAdd(id);
    if (categoriesState === 'loading') { setQuickKey(stored); return; }
    if (categoriesState === 'failed') { setQuickKey(null); return; }
    const migrated = migrateQuickKey(stored, categories);
    setQuickKey(migrated);
    if (migrated !== stored) saveQuickAdd(id, migrated);
  }, [id, categoriesState]);

  // ── Hidden legend keys, per game ─────────────────────────────────────────────
  // `map_hidden_categories_<id>`. When it has never been written, translate the
  // old `map_hidden_types_<id>` ("color:icon" keys) once and save the result. The
  // old key is left alone (a rollback reads it).
  useEffect(() => {
    if (!user || categoriesState === 'loading') return;
    let cancelled = false;
    (async () => {
      try {
        const val = await api.settings.get(`map_hidden_categories_${id}`);
        if (cancelled) return;
        if (Array.isArray(val)) { setHiddenTypes(new Set(val)); return; }
        const old = await api.settings.get(`map_hidden_types_${id}`);
        if (cancelled) return;
        const keys = translateHiddenTypes(Array.isArray(old) ? old : [], categories);
        setHiddenTypes(new Set(keys));
        if (categoriesState === 'ok') api.settings.set(`map_hidden_categories_${id}`, keys).catch(() => {});
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [id, user, categoriesState]);

  // ── Hide-found switch, per game ─────────────────────────────────────────────
  useEffect(() => {
    if (!user) return;
    api.settings.get(`map_hide_found_${id}`)
      .then(val => setHideFound(val === true))
      .catch(() => {});
  }, [id, user]);

  const applyHideFound = (next) => {
    setHideFound(next);
    api.settings.set(`map_hide_found_${id}`, next).catch(() => {});
  };

  // Persist the hidden-types set (per game) and update local state in one step.
  const applyHiddenTypes = (nextSet) => {
    setHiddenTypes(nextSet);
    api.settings.set(`map_hidden_categories_${id}`, [...nextSet]).catch(() => {});
  };

  const toggleTypeHidden = (key) => {
    const next = new Set(hiddenTypes);
    if (next.has(key)) next.delete(key); else next.add(key);
    applyHiddenTypes(next);
  };

  // ── Select a map — loads its pins ──────────────────────────────────────────
  // `keepTool` (floor switches) keeps the pin tool on; the path tool always resets,
  // since waypoints belong to one map.
  const selectMap = async (ptId, map, currentMapsByPt = mapsByPt, { keepTool = false } = {}) => {
    setActiveMap(map);
    setActivePtId(ptId);
    setActivePinId(null);
    setOpenPinId(null);
    setToolMode(m => (keepTool && m === 'pin' ? 'pin' : 'none'));
    setPendingPin(null);
    setShowPinModal(false);
    setPathWaypoints([]);

    if (!pinsByMap[map.id]) {
      try {
        const pinsData = await api.pins.list(map.id);
        setPinsByMap(prev => ({ ...prev, [map.id]: pinsData }));
      } catch (err) {
        toast({ title: 'Failed to load pins', description: err.message, status: 'error', duration: 3000 });
      }
    }
  };

  // ── Floor switching ─────────────────────────────────────────────────────────
  // Carry the view to the other floor (MapCanvas fits instead when the aspect
  // ratios differ), keep the pin tool on, and close the popup (selectMap does).
  const goToFloor = (target) => {
    if (!target || target.id === activeMap?.id) return false;
    const c = camApi?.centerPercent();
    const size = camApi?.imageSize;
    if (c && size) initialCamRef.current = { mapId: target.id, cam: { ...c, fromSize: size } };
    selectMap(activePtId, target, mapsByPt, { keepTool: true });
    return true;
  };
  const switchFloor = (dir) => {
    if (!activeMap) return false;
    const r = regionOf(activeMap.id, mapsByPt[activePtId] || []);
    return r ? goToFloor(adjacentFloor(r, activeMap.id, dir)) : false;
  };

  // Zoom percentage each pin type starts appearing at (0 = always visible),
  // from the game's pin types. Used to filter the canvas, and to stop a jump
  // landing on a marker that its own rule is currently hiding.
  const minZoomByKey = useMemo(() => minZoomByCategory(categories), [categories]);

  // The zoom to arrive at when flying to a pin: never below 100%, and never
  // below whatever its type needs to be on screen at all.
  const arrivalScale = (pin) => {
    const min = minZoomByKey.get(legendKeyOf(pin, categoriesById)) || 0;
    return Math.max(camera?.scale ?? 1, 1, min / 100);
  };

  // ── Select a pin from the sidebar, or from search ───────────────────────────
  // Fly the camera to it as well, so a pin that is off-screen (or on a map zoomed
  // out far enough that it is a speck) actually comes into view. The pin need not
  // belong to the active map: the tree lists pins under every map, so a jump can
  // mean switching maps first.
  const handleSelectPin = async (pinId, ptId, map) => {
    const owner = map ?? activeMap;
    if (!owner) return;
    const pin = (pinsByMap[owner.id] || []).find(p => p.id === pinId);
    if (!pin) return;

    if (owner.id !== activeMap?.id) {
      // The camera can't fly until the incoming map has been built, so hand the
      // target to the effect above and let it finish.
      pendingViewRef.current = {
        mapId: owner.id,
        focus: { x: pin.x_percent, y: pin.y_percent, scale: arrivalScale(pin) },
      };
      await selectMap(ptId ?? activePtId, owner);
    } else {
      camApi?.focusOn(pin.x_percent, pin.y_percent, { scale: arrivalScale(pin) });
    }
    // selectMap clears the selection, so claim it back afterwards either way.
    setActivePinId(pinId);
    setOpenPinId(pinId);
  };

  // ── Create map ──────────────────────────────────────────────────────────────
  const handleCreateMap = async ({ name, attachmentId, file, url }) => {
    if (!newMapPtId) return;
    setUploading(true);
    let created = null;
    try {
      let attachmentIdToUse = attachmentId;
      if (!attachmentIdToUse) {
        const attachment = file
          ? await api.attachments.upload(id, 'maps', file)
          : await api.attachments.fromUrl(id, 'maps', url);
        attachmentIdToUse = attachment.id;
      }
      created = await api.maps.create(newMapPtId, { name, attachment_id: attachmentIdToUse });
    } catch (err) {
      toast({ title: 'Failed to create map', description: err.message, status: 'error', duration: 4000 });
    } finally {
      setUploading(false);
      if (created) {
        const ptId = newMapPtId;
        setMapsByPt(prev => ({ ...prev, [ptId]: [...(prev[ptId] || []), created] }));
        let opened = created;
        if (newMapFloorOf) {
          const res = await handleSetLayer(created.id, { parent_map_id: newMapFloorOf.id }, {
            failTitle: "Map created, but it couldn't be made a floor.",
          });
          const row = res?.maps?.find(r => r.id === created.id);
          if (row) opened = { ...created, parent_map_id: row.parent_map_id, layer_order: row.layer_order };
        }
        await selectMap(ptId, opened);
        setNewMapPtId(null);  // ← modal closes only after spinner has been visible
        setNewMapFloorOf(null);
      }
    }
  };

  // ── Update map image ──────────────────────────────────────────────────────────
  // Resolves the chosen image to an attachment, re-fits the existing pins to the
  // new image's dimensions, then swaps the image. Pins and other map data are kept.
  const handleUpdateMapImage = async ({ attachmentId, file, url }) => {
    if (!activeMap) return;
    const mapId = activeMap.id;
    setSavingImage(true);
    let done = false;
    try {
      // 1. Resolve the new image to an attachment (same flow as map creation).
      //    Upload/URL return the record directly; an existing pick needs a lookup.
      let attachmentIdToUse = attachmentId;
      let newAttUrl = null;
      if (!attachmentIdToUse) {
        const attachment = file
          ? await api.attachments.upload(id, 'maps', file)
          : await api.attachments.fromUrl(id, 'maps', url);
        attachmentIdToUse = attachment.id;
        newAttUrl = attachment.url;
      } else {
        const existing = (await api.attachments.list(id, 'maps')).find(a => a.id === attachmentIdToUse);
        newAttUrl = existing?.url ?? null;
      }

      // 2. Measure both images so pins can be re-fitted to the new aspect ratio.
      const oldSize = camApi?.imageSize ?? null;
      let newSize = null;
      if (newAttUrl) {
        try { newSize = await loadImageSize(`${apiBase}${newAttUrl}`); } catch { /* keep percentages */ }
      }

      const currentPins = pinsByMap[mapId] || [];
      const refitted = refitPins(currentPins, oldSize, newSize);

      // 3. Persist the swap + new pin positions in one call.
      const updated = await api.maps.updateImage(mapId, {
        attachment_id: attachmentIdToUse,
        pins: refitted,
      });

      // 4. Reflect the change locally.
      const refitById = new Map(refitted.map(p => [p.id, p]));
      setPinsByMap(prev => ({
        ...prev,
        [mapId]: (prev[mapId] || []).map(p => {
          const r = refitById.get(p.id);
          return r ? { ...p, x_percent: r.x_percent, y_percent: r.y_percent } : p;
        }),
      }));
      const newImageUrl = updated.image_url;
      setMapState(s => ({
        ...s,
        activeMap: s.activeMap?.id === mapId ? { ...s.activeMap, image_url: newImageUrl } : s.activeMap,
      }));
      setMapsByPt(prev => {
        const next = { ...prev };
        for (const ptId of Object.keys(next)) {
          next[ptId] = next[ptId].map(m => m.id === mapId ? { ...m, image_url: newImageUrl, updated_at: new Date().toISOString() } : m);
        }
        return next;
      });
      // The new image has its own aspect ratio — drop the stored camera so the
      // map re-fits instead of keeping a zoom framed for the old one.
      camApi?.clearMapView(mapId);
      done = true;
    } catch (err) {
      toast({ title: 'Failed to update image', description: err.message, status: 'error', duration: 4000 });
    } finally {
      setSavingImage(false);
      if (done) setUpdatingImage(false);
    }
  };

  // ── Delete map ──────────────────────────────────────────────────────────────
  const handleDeleteMap = async (mapId) => {
    try {
      await api.maps.delete(mapId);

      const ptId = Object.keys(mapsByPt).find(ptId =>
        mapsByPt[ptId].some(m => m.id === mapId)
      );
      const deleted = ptId ? mapsByPt[ptId].find(m => m.id === mapId) : null;

      // The server promoted the deleted base's floors (FK SET NULL): mirror it.
      let promoted = 0;
      const filtered = {};
      for (const k of Object.keys(mapsByPt)) filtered[k] = mapsByPt[k].filter(m => m.id !== mapId);
      const res = promoteFloorsOf(filtered, mapId);
      promoted = res.promoted;
      const nextByPt = res.next;
      setMapsByPt(nextByPt);
      setPinsByMap(prev => { const next = { ...prev }; delete next[mapId]; return next; });
      if (promoted > 0) {
        toast({ title: `${promoted} floor${promoted === 1 ? ' is' : 's are'} now separate map${promoted === 1 ? '' : 's'}`, status: 'info', duration: 3000 });
      }

      if (activeMap?.id === mapId) {
        const left = nextByPt[ptId] || [];
        const former = deleted?.parent_map_id != null ? left.find(m => m.id === deleted.parent_map_id) : null;
        const first = former ?? sortMaps(buildMapTree(left), n => n.map.name, n => regionDate(n))[0]?.map;
        if (first) {
          await selectMap(ptId, first, nextByPt);
        } else {
          setActiveMap(null);
          setActivePtId(null);
        }
      }
    } catch (err) {
      toast({ title: 'Failed to delete map', description: err.message, status: 'error', duration: 3000 });
    }
  };

  // ── Floors and layers ───────────────────────────────────────────────────────
  // One map's place in a region changes on the server, which decides the order;
  // local state follows its answer (no optimistic update). Returns the response,
  // or null on failure (a toast explains; a 409 reloads that playthrough's maps).
  const handleSetLayer = async (mapId, body, { failTitle = "Couldn't change the layout" } = {}) => {
    const ptId = Object.keys(mapsByPt).find(k => mapsByPt[k].some(m => m.id === mapId)) ?? activePtId;
    try {
      const res = await api.maps.setLayer(mapId, body);
      setMapsByPt(prev => applyLayout(prev, res.maps));
      setMapState(st => {
        const row = st.activeMap ? res.maps.find(r => r.id === st.activeMap.id) : null;
        return row
          ? { ...st, activeMap: { ...st.activeMap, parent_map_id: row.parent_map_id, layer_order: row.layer_order } }
          : st;
      });
      return res;
    } catch (err) {
      toast({ title: failTitle, description: err.message, status: 'error', duration: 4000 });
      if (err?.status === 409 && ptId != null) {
        api.maps.list(ptId)
          .then(list => setMapsByPt(prev => ({ ...prev, [ptId]: list })))
          .catch(() => {});
      }
      return null;
    }
  };

  const handleRenameMap = async (map, name) => {
    try {
      const updated = await api.maps.rename(map.id, name);
      const newName = updated?.name ?? name;
      setMapsByPt(prev => {
        const next = {};
        for (const k of Object.keys(prev)) next[k] = prev[k].map(m => m.id === map.id ? { ...m, name: newName } : m);
        return next;
      });
      setMapState(st => (st.activeMap?.id === map.id ? { ...st, activeMap: { ...st.activeMap, name: newName } } : st));
      return true;
    } catch (err) {
      toast({ title: 'Failed to rename map', description: err.message, status: 'error', duration: 4000 });
      return false;
    }
  };

  const handleLayerAction = (action, map) => {
    const region = regionOf(map.id, mapsByPt[activePtId] || []);
    switch (action) {
      case 'rename':   setRenaming(map); break;
      case 'addFloor': setNewMapFloorOf(map); setNewMapPtId(activePtId); break;
      case 'makeFloor': setParentModal({ map, mode: 'make' }); break;
      case 'moveBase':  setParentModal({ map, mode: 'move' }); break;
      case 'detach':   handleSetLayer(map.id, { parent_map_id: null }); break;
      case 'up': case 'down': {
        if (!region) break;
        const floorIdx = region.members.findIndex(m => m.id === map.id) - 1;
        if (floorIdx < 0) break;
        handleSetLayer(map.id, {
          parent_map_id: region.base.id,
          position: floorIdx + (action === 'up' ? -1 : 1),
        });
        break;
      }
      default: break;
    }
  };

  // ── Map click (MapCanvas reports image clicks, not pan tails or marker clicks) ─
  const handleMapClick = (x, y, ev) => {
    setOpenPinId(null);
    setActivePinId(null);
    if (toolMode === 'pin') {
      // A chosen category adds the pin at once; Shift+click or "None" asks.
      if (quickChip && !ev?.shiftKey) { quickAddPin(x, y, quickChip); return; }
      setPendingPin({ x_percent: x, y_percent: y });
      setShowPinModal(true);
    } else if (toolMode === 'path') {
      setPathWaypoints(prev => [...prev, { x_percent: x, y_percent: y, id: Date.now() }]);
    }
  };

  // ── Quick-add: create the pin straight away, with a 5 s Undo ────────────────
  const quickAddPin = async (x, y, chip) => {
    if (!activeMap) return;
    const mapId = activeMap.id;
    try {
      const pin = await api.pins.create(mapId, {
        x_percent: x,
        y_percent: y,
        label: chip.label,
        description: null,
        color: styleString(chip),
        category_id: chip.id,
      });
      setPinsByMap(prev => ({ ...prev, [mapId]: [...(prev[mapId] || []), pin] }));
      touchMap(mapId);
      toast({
        duration: 5000,
        position: 'bottom',
        render: ({ onClose }) => (
          <UndoToast
            text={`Added ${chip.label}`}
            onClose={onClose}
            onUndo={() => { onClose(); undoQuickAdd(mapId, pin.id); }}
          />
        ),
      });
    } catch (err) {
      toast({ title: 'Failed to save pin', description: err.message, status: 'error', duration: 3000 });
    }
  };

  const undoQuickAdd = async (mapId, pinId) => {
    try {
      await api.pins.delete(mapId, pinId);
      setPinsByMap(prev => ({ ...prev, [mapId]: (prev[mapId] || []).filter(p => p.id !== pinId) }));
      touchMap(mapId);
      setOpenPinId(cur => (cur === pinId ? null : cur));
    } catch (err) {
      toast({ title: 'Failed to undo', description: err.message, status: 'error', duration: 3000 });
    }
  };

  // ── A marker was clicked ────────────────────────────────────────────────────
  const handlePinClick = (pin) => {
    if (toolMode === 'pin') { openEditPin(pin); return; }
    setOpenPinId(prev => prev === pin.id ? null : pin.id);
    setActivePinId(pin.id);
  };

  // ── Right-click / long-press on the map adds a pin (unlocked only) ──────────
  const handleAddAt = (x, y) => {
    if (!activeMap || isLocked) return;
    setOpenPinId(null);
    setActivePinId(null);
    setEditingPin(null);
    setPendingPin({ x_percent: x, y_percent: y });
    setShowPinModal(true);
  };

  // ── Save pin from modal ─────────────────────────────────────────────────────
  const handleAddPin = async ({ label, description, color, category_id }) => {
    try {
      const pin = await api.pins.create(activeMap.id, {
        ...pendingPin,
        label,
        description,
        color,
        category_id,
      });
      setPinsByMap(prev => ({ ...prev, [activeMap.id]: [...(prev[activeMap.id] || []), pin] }));
      touchMap(activeMap.id);
      setPendingPin(null);
      setShowPinModal(false);
      // Stay in pin mode so user can keep adding pins
    } catch (err) {
      toast({ title: 'Failed to save pin', description: err.message, status: 'error', duration: 3000 });
      throw err; // let modal know to stop loading
    }
  };

  const handleCancelPinModal = () => {
    setPendingPin(null);
    setShowPinModal(false);
  };

  // ── Edit existing pin ───────────────────────────────────────────────────────
  const handleEditPin = async ({ label, description, color, category_id }) => {
    try {
      const updated = await api.pins.update(activeMap.id, editingPin.id, { label, description, color, category_id });
      setPinsByMap(prev => ({
        ...prev,
        [activeMap.id]: prev[activeMap.id].map(p => p.id === updated.id ? updated : p),
      }));
      touchMap(activeMap.id);
      setEditingPin(null);
    } catch (err) {
      toast({ title: 'Failed to update pin', description: err.message, status: 'error', duration: 3000 });
      throw err;
    }
  };

  const openEditPin = (pin) => {
    setEditingPin(pin);
  };

  // ── Save an inline-edited pin note/description (from the bubble) ────────────
  const handleSaveDescription = async (pin, text) => {
    const next = (text || '').trim();
    if (next === (pin.description || '')) return; // unchanged
    setPinsByMap(prev => ({
      ...prev,
      [activeMap.id]: (prev[activeMap.id] || []).map(p => p.id === pin.id ? { ...p, description: next || null } : p),
    }));
    try {
      await api.pins.update(activeMap.id, pin.id, {
        label: pin.label, description: next || null, color: pin.color,
      });
      touchMap(activeMap.id);
    } catch (err) {
      setPinsByMap(prev => ({
        ...prev,
        [activeMap.id]: (prev[activeMap.id] || []).map(p => p.id === pin.id ? { ...p, description: pin.description } : p),
      }));
      toast({ title: 'Failed to save note', description: err.message, status: 'error', duration: 3000 });
    }
  };

  // ── Copy a link that opens this map, centred on this pin ────────────────────
  const handleCopyPinLink = async (pin) => {
    if (!activeMap) return;
    const params = new URLSearchParams(window.location.search);
    params.set('map', String(activeMap.id));
    params.set('pin', String(pin.id));
    const cam = { x: pin.x_percent, y: pin.y_percent, scale: Math.max(view?.scale ?? 1, 1) };
    const link = `${window.location.origin}${window.location.pathname}?${params}${encodeCamera(cam)}`;

    const ok = await copyText(link);
    toast(ok
      ? { title: 'Link copied', status: 'success', duration: 1500 }
      : { title: 'Could not copy the link', description: link, status: 'error', duration: 6000 });
  };

  // ── Toggle a pin's "found" progress flag (trackable types only) ─────────────
  const handleToggleFound = async (pin) => {
    const next = !pin.found;
    // Optimistic local update
    setPinsByMap(prev => ({
      ...prev,
      [activeMap.id]: (prev[activeMap.id] || []).map(p => p.id === pin.id ? { ...p, found: next } : p),
    }));
    try {
      await api.pins.update(activeMap.id, pin.id, {
        label: pin.label, description: pin.description, color: pin.color, found: next,
      });
      touchMap(activeMap.id);
    } catch (err) {
      // Revert on failure
      setPinsByMap(prev => ({
        ...prev,
        [activeMap.id]: (prev[activeMap.id] || []).map(p => p.id === pin.id ? { ...p, found: pin.found } : p),
      }));
      toast({ title: 'Failed to update progress', description: err.message, status: 'error', duration: 3000 });
    }
  };

  // ── Toggle "track progress" for a pin's type ────────────────────────────────
  // planTrackToggle decides: flip the pin's own type, adopt the built-in type
  // that already has this style, or create a type and adopt into it.
  const refreshCategoriesAndPins = async () => {
    const [cats, pins] = await Promise.all([api.mapCategories.list(id), api.pins.listForGame(id)]);
    const allMapIds = Object.values(mapsByPt).flat().map(m => m.id);
    setCategories(cats);
    setPinsByMap(prev => ({ ...prev, ...groupPinsByMap(pins, allMapIds) }));
  };

  const handleToggleTrackable = async (pin) => {
    const allPins = Object.values(pinsByMap).flat();
    const plan = planTrackToggle(pin, categories, allPins, pinTypeLabel(parsePinStyle(pin.color).icon));
    const prev = categories;
    try {
      if (plan.action === 'patch') {
        setCategories(cs => cs.map(c => c.id === plan.id ? { ...c, trackable: plan.trackable } : c));
        try {
          const updated = await api.mapCategories.update(plan.id, { trackable: plan.trackable });
          setCategories(cs => cs.map(c => c.id === updated.id ? updated : c));
        } catch (err) {
          setCategories(prev);
          throw err;
        }
        return;
      }
      if (plan.action === 'adopt') {
        await api.mapCategories.adopt(plan.id);
        if (plan.alsoTrack) await api.mapCategories.update(plan.id, { trackable: true });
      } else {
        const created = await api.mapCategories.create(id, plan.body);
        await api.mapCategories.adopt(created.id);
      }
      await refreshCategoriesAndPins();
    } catch (err) {
      toast({ title: 'Failed to update tracking', description: err.message, status: 'error', duration: 3000 });
      // A half-done adopt/create may have changed things: resync quietly.
      if (plan.action !== 'patch') refreshCategoriesAndPins().catch(() => {});
    }
  };

  // ── Delete pin ──────────────────────────────────────────────────────────────
  const handleDeletePin = async (pinId) => {
    try {
      await api.pins.delete(activeMap.id, pinId);
      setPinsByMap(prev => ({
        ...prev,
        [activeMap.id]: prev[activeMap.id].filter(p => p.id !== pinId),
      }));
      touchMap(activeMap.id);
      if (activePinId === pinId) setActivePinId(null);
      if (openPinId   === pinId) setOpenPinId(null);
    } catch (err) {
      toast({ title: 'Failed to delete pin', description: err.message, status: 'error', duration: 3000 });
    }
  };

  // ── Pin drag (MapCanvas calls this after a marker is dropped) ───────────────
  // Resolve false to put the marker back where it was.
  const handlePinMove = async (pinId, x, y) => {
    if (!activeMap) return false;
    const mapId = activeMap.id;
    const pin = (pinsByMap[mapId] || []).find(p => p.id === pinId);
    if (!pin) return false;
    try {
      await api.pins.update(mapId, pinId, {
        label: pin.label,
        description: pin.description,
        color: pin.color,
        x_percent: x,
        y_percent: y,
      });
    } catch (err) {
      toast({ title: 'Failed to move pin', description: err.message, status: 'error', duration: 3000 });
      return false;
    }
    setPinsByMap(prev => ({
      ...prev,
      [mapId]: (prev[mapId] || []).map(p => p.id === pinId ? { ...p, x_percent: x, y_percent: y } : p),
    }));
    touchMap(mapId);
    return true;
  };

  // ── Delete waypoint ─────────────────────────────────────────────────────────
  const handleDeleteWaypoint = (wpId) => {
    setPathWaypoints(prev => prev.filter(wp => wp.id !== wpId));
  };

  // ── Toggle tool mode ────────────────────────────────────────────────────────
  const toggleTool = (mode) => {
    setToolMode(prev => {
      if (prev === mode) {
        // Deactivate
        setPendingPin(null);
        setShowPinModal(false);
        return 'none';
      }
      // Switch mode — clear path if switching away from path
      if (mode !== 'path') setPathWaypoints([]);
      setPendingPin(null);
      setShowPinModal(false);
      return mode;
    });
  };

  // ── Derived pin data (hooks: these stay above the sign-in return) ───────────
  const activePins = useMemo(
    () => (activeMap ? (pinsByMap[activeMap.id] || []) : []),
    [activeMap, pinsByMap]);
  const currentPtPins = useMemo(
    () => (mapsByPt[activePtId] || []).flatMap(m => pinsByMap[m.id] || []),
    [mapsByPt, activePtId, pinsByMap]);
  // The open map's region (base plus floors), always from mapsByPt (never the
  // activeMap snapshot, which can be stale after a layout edit).
  const activePtMaps = useMemo(() => mapsByPt[activePtId] || [], [mapsByPt, activePtId]);
  const region = useMemo(
    () => (activeMap ? regionOf(activeMap.id, activePtMaps) : null),
    [activeMap, activePtMaps]);
  const regionSize = region?.members.length ?? 1;
  const currentRegionPins = useMemo(
    () => (region ? regionPins(region, pinsByMap) : []),
    [region, pinsByMap]);
  // Decorated pins (legendKey, categoryId, iconSrc) feed the canvas, popups and filters.
  const decoratedPins = useMemo(() => decoratePins(activePins, categoriesById), [activePins, categoriesById]);
  const canvasPins = useMemo(() => disambiguatePinLabels(decoratedPins), [decoratedPins]);
  const openPin = useMemo(
    () => (openPinId != null ? canvasPins.find(p => p.id === openPinId) ?? null : null),
    [openPinId, canvasPins]);

  // Pin types configured as progress-trackable (Settings → "Track"), as legend keys.
  const trackableKeys = useMemo(() => trackableKeySet(categories), [categories]);

  // One legend entry per pin type, tallied for the chosen scope.
  const scopeUsed     = effectiveScope(legendScope, regionSize);
  const legendPins    = scopeUsed === 'pt' ? currentPtPins : scopeUsed === 'region' ? currentRegionPins : activePins;
  const legendEntries = useMemo(() => buildCategoryLegend(legendPins, categories), [legendPins, categories]);
  const progress      = useMemo(() => legendProgress(legendEntries), [legendEntries]);

  // Unfound trackable pins per region member, for the switcher badges and the
  // "u" toast. Empty when the game tracks nothing.
  const unfoundById = useMemo(() => {
    const out = new Map();
    if (!region || region.members.length < 2 || trackableKeys.size === 0) return out;
    for (const m of region.members) {
      out.set(m.id, countUnfound(decoratePins(pinsByMap[m.id] || [], categoriesById), trackableKeys));
    }
    return out;
  }, [region, pinsByMap, categoriesById, trackableKeys]);

  if (!user) return (
    <>
      <Navbar />
      <div className="page-container" style={{ textAlign: 'center', paddingTop: '4rem' }}>
        <Text style={{ color: 'var(--color-text-muted)' }}>Please sign in to view maps.</Text>
      </div>
    </>
  );

  const allTypeKeys = legendEntries.map(e => e.key);

  const showAllTypes = () => { soloRef.current = null; applyHiddenTypes(new Set()); };
  const hideAllTypes = () => { soloRef.current = null; applyHiddenTypes(new Set(allTypeKeys)); };
  const setTypesHidden = (keys, hidden) => {
    const next = new Set(hiddenTypes);
    keys.forEach(k => { if (hidden) next.add(k); else next.delete(k); });
    applyHiddenTypes(next);
  };

  // "Only this": hide every other type, remembering what was hidden before. The
  // same type again (while it is still the only one shown) restores that set.
  const soloType = (key) => {
    const others = allTypeKeys.filter(k => k !== key);
    const isSolo = !hiddenTypes.has(key) && others.every(k => hiddenTypes.has(k));
    if (isSolo && soloRef.current?.key === key) {
      applyHiddenTypes(soloRef.current.saved);
      soloRef.current = null;
      return;
    }
    soloRef.current = { key, saved: new Set(hiddenTypes) };
    applyHiddenTypes(new Set(others));
  };

  const legendProps = {
    entries: legendEntries,
    progress,
    hiddenTypes,
    query: legendQuery,
    onQueryChange: setLegendQuery,
    scope: scopeUsed,
    showRegion: regionSize > 1,
    onScopeChange: setLegendScope,
    hideFound,
    onToggleHideFound: () => applyHideFound(!hideFound),
    onToggleType: toggleTypeHidden,
    onSetTypesHidden: setTypesHidden,
    onSolo: soloType,
    onShowAll: showAllTypes,
    onHideAll: hideAllTypes,
    settingsHref: `/game/${id}/${initialPtId}/settings#map-defaults`,
  };

  // ── Quick-add (pin mode) ────────────────────────────────────────────────────
  const quickChips = quickAddChips(categories);
  const quickChip  = quickChips.find(c => c.key === quickKey) || null;
  const selectQuick = (key) => { setQuickKey(key); saveQuickAdd(id, key); };

  // Pins the legend hasn't hidden. This is the set navigation works over —
  // "find me the next unfound chest" shouldn't care how far the camera is
  // zoomed out, only whether you've filtered that type away.
  const typeVisiblePins = decoratedPins.filter(p => !hiddenTypes.has(p.legendKey));
  const visibleActivePins = hideFound ? typeVisiblePins.filter(p => !p.found) : typeVisiblePins;

  // ── Popup content ───────────────────────────────────────────────────────────
  const categoryLabelOf = (pin) => {
    const c = pin.categoryId != null ? categoriesById.get(pin.categoryId) : null;
    if (c) return c.group_name ? `${c.group_name} · ${c.label}` : c.label;
    return `${pinTypeLabel(parsePinStyle(pin.color).icon)} · Uncategorised`;
  };
  const popupProps = (pin) => ({
    categoryLabel: categoryLabelOf(pin),
    trackable: trackableKeys.has(pin.legendKey),
    isLocked,
    onSaveDescription: handleSaveDescription,
    onToggleFound: handleToggleFound,
    onToggleTrackable: handleToggleTrackable,
    onCopyLink: handleCopyPinLink,
    onEdit: openEditPin,
    onDelete: (p) => handleDeletePin(p.id),
  });
  const renderPinPopup = (pin) => <PinPopupContent pin={pin} {...popupProps(pin)} />;
  const renderWaypointPopup = (wp, idx) => (
    <Flex align="center" justify="space-between" gap={2} style={{ color: 'var(--color-text-primary)' }}>
      <Text fontSize="xs">
        {idx === 0 ? 'Start' : idx === pathWaypoints.length - 1 ? 'End' : `Waypoint ${idx + 1}`}
      </Text>
      <IconButton
        icon={<FiTrash2 size={11} />}
        size="xs"
        variant="ghost"
        aria-label="Delete waypoint"
        onClick={(e) => { e.stopPropagation(); handleDeleteWaypoint(wp.id); }}
        style={{ color: 'var(--color-danger)', minWidth: '22px', height: '22px' }}
      />
    </Flex>
  );

  // ── Navigation ──────────────────────────────────────────────────────────────
  const unfoundPins = typeVisiblePins.filter(p => !p.found && trackableKeys.has(p.legendKey));

  const goToPin = (pin) => {
    setActivePinId(pin.id);
    setOpenPinId(pin.id);
    camApi?.focusOn(pin.x_percent, pin.y_percent, { scale: arrivalScale(pin) });
  };

  // Walks the un-found markers. The first press starts from whatever is nearest
  // the middle of the screen; after that it advances through a stable order, so
  // repeated presses sweep the map instead of ping-ponging between neighbours.
  const jumpToNextUnfound = () => {
    if (unfoundPins.length === 0) {
      let others = 0;
      for (const [mid, n] of unfoundById) if (mid !== activeMap?.id) others += n;
      toast({
        title: others > 0
          ? `Nothing left on this floor · ${others} on other floors ([ / ])`
          : 'Nothing left to find on this map',
        status: 'info', duration: 2000,
      });
      return;
    }
    const at = unfoundPins.findIndex(p => p.id === lastUnfoundRef.current);
    let target;
    if (at >= 0) {
      target = unfoundPins[(at + 1) % unfoundPins.length];
    } else {
      const c = camApi?.centerPercent();
      target = c
        ? unfoundPins.reduce((best, p) => {
            const d = (p.x_percent - c.x) ** 2 + (p.y_percent - c.y) ** 2;
            return d < best.d ? { p, d } : best;
          }, { p: unfoundPins[0], d: Infinity }).p
        : unfoundPins[0];
    }
    lastUnfoundRef.current = target.id;
    goToPin(target);
  };

  const cyclePin = (dir) => {
    const list = visibleActivePins;
    if (list.length === 0) return;
    const at = list.findIndex(p => p.id === activePinId);
    goToPin(at < 0
      ? (dir > 0 ? list[0] : list[list.length - 1])
      : list[(at + dir + list.length) % list.length]);
  };

  // Live handler behind the one keydown listener registered above.
  const otherModalOpen = showPinModal || editingPin !== null || !!newMapPtId
    || updatingImage || gameModalOpen || searchOpen || filtersOpen
    || parentModal !== null || renaming !== null;
  const anyModalOpen = otherModalOpen || helpOpen;

  keyHandlerRef.current = (e) => {
    const t = e.target;
    const typing = t instanceof HTMLElement &&
      (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

    // Search is reachable from anywhere, including mid-edit. Everything else
    // waits until nothing is capturing the keyboard.
    if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      setSearchOpen(true);
      return;
    }
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    // The help toggles itself, so its own open state must not block it.
    if (e.key === '?') {
      if (helpOpen || !otherModalOpen) { e.preventDefault(); setHelpOpen(o => !o); }
      return;
    }
    if (anyModalOpen) return;
    if (e.key === '/') { e.preventDefault(); setSearchOpen(true); return; }
    if (!activeMap) return;

    // In pin mode the digits pick the quick-add category (0 = ask every time).
    if (toolMode === 'pin' && !isLocked && /^[0-9]$/.test(e.key)) {
      if (e.key === '0') selectQuick(null);
      else {
        const key = quickAddKeyForDigit(categories, e.key);
        if (!key) return;
        selectQuick(key);
      }
      e.preventDefault();
      return;
    }

    const step = e.shiftKey ? 240 : 80;
    switch (e.key) {
      case 'ArrowLeft':  case 'a': case 'A': camApi?.panBy(step, 0);  break;
      case 'ArrowRight': case 'd': case 'D': camApi?.panBy(-step, 0); break;
      case 'ArrowUp':    case 'w': case 'W': camApi?.panBy(0, step);  break;
      case 'ArrowDown':  case 's': case 'S': camApi?.panBy(0, -step); break;
      case '+': case '=': camApi?.zoomIn();  break;
      case '-': case '_': camApi?.zoomOut(); break;
      case '1': camApi?.zoomTo(1);   break;
      case 'f': case 'F': camApi?.fitToView(); break;
      case 'c': case 'C': if (visibleActivePins.length) camApi?.frameAll(visibleActivePins); break;
      case 'n': case 'N': cyclePin(1);  break;
      case 'p': case 'P': cyclePin(-1); break;
      case '[': case 'PageUp':   if (!switchFloor(-1)) return; break;
      case ']': case 'PageDown': if (!switchFloor(1)) return; break;
      case 'u': case 'U': jumpToNextUnfound(); break;
      case 'h': case 'H': applyHideFound(!hideFound); break;
      case 'l': case 'L': toggleSidebar(); break;
      case 'q': case 'Q': if (isLocked) return; toggleTool('pin'); break;
      case 'Escape':
        if (toolMode !== 'none') toggleTool(toolMode);
        else if (openPinId != null) setOpenPinId(null);
        else return;
        break;
      default: return;
    }
    e.preventDefault();
  };

  return (
    <>
      <Navbar />
      <GameTabBar gameId={id} ptId={activePtId || initialPtId} hasPlaythroughs={loading || playthroughs.length > 0} />
      <RecentDrawer isOpen={recentOpen} onToggle={() => setRecentOpen(o => !o)} />

      {/* With no map open the sidebar is the only way in, so it stays visible. */}
      <div className={`notes-workspace map-workspace${!loading && (sidebarOpen || !activeMap) ? '' : ' notes-sidebar-collapsed'}`}>

        {/* ── Left: collapsible Maps + Legend sidebar ── */}
        {loading || !(sidebarOpen || !activeMap) ? null : (
          <div className="map-sidebar">

            {/* MAPS section — playthrough → map tree */}
            <div className={`map-sidebar-section${mapsOpen ? ' open' : ''}`}>
              <button className="map-sidebar-section-header" onClick={() => setMapsOpen(o => !o)}>
                {mapsOpen ? <ChevronDownIcon boxSize={3} /> : <ChevronRightIcon boxSize={3} />}
                <FiFolder size={12} />
                <span>Maps</span>
              </button>
              {mapsOpen && (
                <div className="map-sidebar-section-body map-sidebar-maps">
                  <Sidebar
                    game={game}
                    playthroughs={playthroughs}
                    treeByPt={treeByPt}
                    mapsByPt={mapsByPt}
                    pinsByMap={pinsByMap}
                    isLocked={isLocked}
                    onLayerAction={handleLayerAction}
                    activeMapId={activeMap?.id}
                    activePinId={activePinId}
                    onSelectMap={(...args) => { if (isMobile) setSidebarOpen(false); return selectMap(...args); }}
                    onSelectPin={(...args) => { if (isMobile) setSidebarOpen(false); return handleSelectPin(...args); }}
                    onNewMap={(ptId) => setNewMapPtId(ptId)}
                    onDeleteMap={handleDeleteMap}
                    initialPtId={initialPtId}
                    onOpenGame={() => setGameModalOpen(true)}
                    gameId={id}
                    sort={mapSort}
                    onToggleSortMode={toggleSortMode}
                    onToggleSortDir={toggleSortDir}
                  />
                </div>
              )}
            </div>

            {/* LEGEND section — pin types, visibility, progress. On phones the
                same legend opens from the "Filters" button instead. */}
            {!isMobile && (
              <div className={`map-sidebar-section${legendOpen ? ' open' : ''}`}>
                <button className="map-sidebar-section-header" onClick={() => setLegendOpen(o => !o)}>
                  {legendOpen ? <ChevronDownIcon boxSize={3} /> : <ChevronRightIcon boxSize={3} />}
                  <FiList size={12} />
                  <span>Legend</span>
                </button>
                {legendOpen && (
                  <div className="map-sidebar-section-body">
                    <MapLegend {...legendProps} showTip={!isLocked} />
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ── Right: Canvas area ── */}
        <div className="notes-editor-area">
          {loading ? (
            <Flex justify="center" align="center" height="100%">
              <Spinner style={{ color: 'var(--color-accent)' }} />
            </Flex>
          ) : (
            <>
              {/* Topbar */}
              <div className="notes-editor-topbar">
                <HStack spacing={2} minW={0} flex={1}>
                  {activeMap && (
                    <Tooltip label={sidebarOpen ? 'Hide maps & legend (L)' : 'Show maps & legend (L)'} hasArrow placement="bottom" openDelay={300}>
                      <IconButton icon={<FiSidebar size={13} />} size="xs" variant="ghost"
                        aria-label={sidebarOpen ? 'Hide maps and legend' : 'Show maps and legend'} aria-pressed={sidebarOpen}
                        onClick={toggleSidebar}
                        style={{ color: sidebarOpen ? 'var(--color-accent)' : 'var(--color-text-muted)', flexShrink: 0 }} />
                    </Tooltip>
                  )}
                  <FiMap size={12} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />
                  <Text fontSize="xs" noOfLines={1} minW={0} style={{ color: 'var(--color-text-muted)' }}>
                    {activeMap ? (labelById.get(activeMap.id) ?? activeMap.name) : 'No map selected'}
                  </Text>

                  {/* Quick access toolbar — inline after filename */}
                  {activeMap && (
                    <HStack spacing={1} ml={1} flexShrink={0}>
                      {!isLocked && (<>
                      <Tooltip label={toolMode === 'pin' ? 'Cancel Pin' : 'Add Pin'} hasArrow placement="bottom" openDelay={300}>
                        <IconButton
                          icon={<TbMapPin size={15} />}
                          size="xs"
                          aria-label="Add Pin"
                          onClick={() => toggleTool('pin')}
                          style={{
                            background: toolMode === 'pin' ? 'var(--color-accent)' : 'var(--color-bg-subtle)',
                            color: toolMode === 'pin' ? 'white' : 'var(--color-text-secondary)',
                            border: '1px solid var(--color-border)',
                          }}
                        />
                      </Tooltip>
                      <Tooltip label={toolMode === 'path' ? 'Finish Path' : 'Create Path'} hasArrow placement="bottom" openDelay={300}>
                        <IconButton
                          icon={<TbRoute size={15} />}
                          size="xs"
                          aria-label="Create Path"
                          onClick={() => toggleTool('path')}
                          style={{
                            background: toolMode === 'path' ? 'var(--color-accent)' : 'var(--color-bg-subtle)',
                            color: toolMode === 'path' ? 'white' : 'var(--color-text-secondary)',
                            border: '1px solid var(--color-border)',
                          }}
                        />
                      </Tooltip>
                      </>)}

                      {/* Find a marker anywhere in this game */}
                      <Tooltip label="Find a pin (Ctrl+K)" hasArrow placement="bottom" openDelay={300}>
                        <IconButton
                          icon={<FiSearch size={14} />}
                          size="xs"
                          aria-label="Find a pin"
                          onClick={() => setSearchOpen(true)}
                          style={{
                            background: 'var(--color-bg-subtle)',
                            color: 'var(--color-text-secondary)',
                            border: '1px solid var(--color-border)',
                          }}
                        />
                      </Tooltip>

                      {/* Phones: the legend lives in a drawer */}
                      {isMobile && (
                        <Tooltip label="Filters" hasArrow placement="bottom" openDelay={300}>
                          <IconButton
                            icon={<FiFilter size={14} />}
                            size="xs"
                            aria-label="Filters"
                            onClick={() => setFiltersOpen(true)}
                            style={{
                              background: 'var(--color-bg-subtle)',
                              color: 'var(--color-text-secondary)',
                              border: '1px solid var(--color-border)',
                            }}
                          />
                        </Tooltip>
                      )}

                      {isMobile ? (
                        // Phones: pinch zooms; the buttons live behind one compact "%" button.
                        <Popover placement="bottom-end" isLazy>
                          <PopoverTrigger>
                            <button className="map-zoom-level" aria-label="Zoom" disabled={!view}
                              style={{ border: '1px solid var(--color-border)', borderRadius: '4px', height: '24px' }}>
                              {view ? `${Math.round(view.scale * 100)}%` : '—'}
                            </button>
                          </PopoverTrigger>
                          <PopoverContent className="map-marker-popover" width="auto">
                            <PopoverBody>
                              <HStack spacing={1}>
                      <div className="map-zoom-controls">
                        <Tooltip label="Zoom out" hasArrow placement="bottom" openDelay={300}>
                          <button
                            className="map-zoom-btn"
                            aria-label="Zoom out"
                            onClick={() => camApi?.zoomOut()}
                            disabled={!view || view.scale <= minScale}
                          >
                            <FiZoomOut size={13} />
                          </button>
                        </Tooltip>
                        <Tooltip label="Zoom to 100%" hasArrow placement="bottom" openDelay={300}>
                          <button
                            className="map-zoom-level"
                            aria-label="Zoom to actual size"
                            onClick={() => camApi?.zoomTo(1)}
                            disabled={!view}
                          >
                            {view ? `${Math.round(view.scale * 100)}%` : '—'}
                          </button>
                        </Tooltip>
                        <Tooltip label="Zoom in" hasArrow placement="bottom" openDelay={300}>
                          <button
                            className="map-zoom-btn"
                            aria-label="Zoom in"
                            onClick={() => camApi?.zoomIn()}
                            disabled={!view || view.scale >= maxScale}
                          >
                            <FiZoomIn size={13} />
                          </button>
                        </Tooltip>
                      </div>

                      {/* Fit the whole map into the canvas */}
                      <Tooltip label="Fit to screen" hasArrow placement="bottom" openDelay={300}>
                        <IconButton
                          icon={<FiMaximize size={14} />}
                          size="xs"
                          aria-label="Fit to screen"
                          onClick={() => camApi?.fitToView()}
                          style={{
                            background: 'var(--color-bg-subtle)',
                            color: 'var(--color-text-secondary)',
                            border: '1px solid var(--color-border)',
                          }}
                        />
                      </Tooltip>

                              </HStack>
                            </PopoverBody>
                          </PopoverContent>
                        </Popover>
                      ) : (
                        <>
                      {/* Camera controls — zoom out / level / zoom in */}
                      <div className="map-zoom-controls">
                        <Tooltip label="Zoom out" hasArrow placement="bottom" openDelay={300}>
                          <button
                            className="map-zoom-btn"
                            aria-label="Zoom out"
                            onClick={() => camApi?.zoomOut()}
                            disabled={!view || view.scale <= minScale}
                          >
                            <FiZoomOut size={13} />
                          </button>
                        </Tooltip>
                        <Tooltip label="Zoom to 100%" hasArrow placement="bottom" openDelay={300}>
                          <button
                            className="map-zoom-level"
                            aria-label="Zoom to actual size"
                            onClick={() => camApi?.zoomTo(1)}
                            disabled={!view}
                          >
                            {view ? `${Math.round(view.scale * 100)}%` : '—'}
                          </button>
                        </Tooltip>
                        <Tooltip label="Zoom in" hasArrow placement="bottom" openDelay={300}>
                          <button
                            className="map-zoom-btn"
                            aria-label="Zoom in"
                            onClick={() => camApi?.zoomIn()}
                            disabled={!view || view.scale >= maxScale}
                          >
                            <FiZoomIn size={13} />
                          </button>
                        </Tooltip>
                      </div>

                      {/* Fit the whole map into the canvas */}
                      <Tooltip label="Fit to screen" hasArrow placement="bottom" openDelay={300}>
                        <IconButton
                          icon={<FiMaximize size={14} />}
                          size="xs"
                          aria-label="Fit to screen"
                          onClick={() => camApi?.fitToView()}
                          style={{
                            background: 'var(--color-bg-subtle)',
                            color: 'var(--color-text-secondary)',
                            border: '1px solid var(--color-border)',
                          }}
                        />
                      </Tooltip>

                        </>
                      )}

                      {/* Jump to the next marker still to be found */}
                      <Tooltip
                        label={unfoundPins.length
                          ? `Next unfound — ${unfoundPins.length} left (U)`
                          : 'Nothing left to find'}
                        hasArrow placement="bottom" openDelay={300}
                      >
                        <IconButton
                          icon={<FiTarget size={14} />}
                          size="xs"
                          aria-label="Next unfound marker"
                          onClick={jumpToNextUnfound}
                          isDisabled={unfoundPins.length === 0}
                          style={{
                            background: 'var(--color-bg-subtle)',
                            color: 'var(--color-text-secondary)',
                            border: '1px solid var(--color-border)',
                          }}
                        />
                      </Tooltip>

                      {/* Marker display — size, zoom behaviour, clustering */}
                      <Popover placement="bottom-end" closeOnBlur>
                        <PopoverTrigger>
                          <IconButton
                            icon={<FiSliders size={14} />}
                            size="xs"
                            aria-label="Marker display"
                            style={{
                              background: 'var(--color-bg-subtle)',
                              color: 'var(--color-text-secondary)',
                              border: '1px solid var(--color-border)',
                            }}
                          />
                        </PopoverTrigger>
                        <PopoverContent className="map-marker-popover" width="230px">
                          <PopoverBody>
                            <VStack align="stretch" spacing={3}>
                              <Box>
                                <HStack justify="space-between" mb={1}>
                                  <Text fontSize="10px" textTransform="uppercase" letterSpacing="0.06em"
                                        style={{ color: 'var(--color-text-muted)' }}>
                                    Marker size
                                  </Text>
                                  <Text fontSize="10px" style={{ color: 'var(--color-text-muted)' }}>
                                    {markerPrefs.size}px
                                  </Text>
                                </HStack>
                                <input
                                  type="range"
                                  min={14}
                                  max={64}
                                  step={2}
                                  value={markerPrefs.size}
                                  onChange={e => updateMarkerPrefs({ size: Number(e.target.value) })}
                                />
                              </Box>
                              <MarkerToggle
                                label="Scale with the map"
                                hint="Markers grow and shrink with the zoom instead of holding one size."
                                on={markerPrefs.scaleWithMap}
                                onToggle={() => updateMarkerPrefs({ scaleWithMap: !markerPrefs.scaleWithMap })}
                              />
                              <MarkerToggle
                                label="Group crowded markers"
                                hint="Collapses pile-ups into a count bubble; click one to zoom into it."
                                on={markerPrefs.cluster}
                                onToggle={() => updateMarkerPrefs({ cluster: !markerPrefs.cluster })}
                              />
                            </VStack>
                          </PopoverBody>
                        </PopoverContent>
                      </Popover>

                      {/* Frame every pin currently shown */}
                      <Tooltip label="Frame all pins" hasArrow placement="bottom" openDelay={300}>
                        <IconButton
                          icon={<FiCrosshair size={14} />}
                          size="xs"
                          aria-label="Frame all pins"
                          onClick={() => camApi?.frameAll(visibleActivePins)}
                          isDisabled={visibleActivePins.length === 0}
                          style={{
                            background: 'var(--color-bg-subtle)',
                            color: 'var(--color-text-secondary)',
                            border: '1px solid var(--color-border)',
                          }}
                        />
                      </Tooltip>

                      {/* Update map image — keeps pins & data */}
                      {!isLocked && (
                      <Tooltip label="Update image" hasArrow placement="bottom" openDelay={300}>
                        <IconButton
                          icon={<FiImage size={14} />}
                          size="xs"
                          aria-label="Update image"
                          onClick={() => setUpdatingImage(true)}
                          style={{
                            background: 'var(--color-bg-subtle)',
                            color: 'var(--color-text-secondary)',
                            border: '1px solid var(--color-border)',
                          }}
                        />
                      </Tooltip>
                      )}

                      {!isMobile && (
                        <Tooltip label="Keyboard shortcuts (?)" hasArrow placement="bottom" openDelay={300}>
                          <IconButton
                            icon={<FiHelpCircle size={14} />}
                            size="xs"
                            aria-label="Keyboard shortcuts"
                            onClick={() => setHelpOpen(true)}
                            style={{
                              background: 'var(--color-bg-subtle)',
                              color: 'var(--color-text-secondary)',
                              border: '1px solid var(--color-border)',
                            }}
                          />
                        </Tooltip>
                      )}

                      {/* Phones only: unlock to edit pins, lock to go back to viewing */}
                      {isMobile && (
                        <IconButton
                          icon={isLocked ? <FiUnlock size={14} /> : <FiLock size={14} />}
                          size="xs"
                          aria-label={isLocked ? 'Unlock to edit pins' : 'Lock (view only)'}
                          onClick={() => {
                            if (!isLocked) { setToolMode('none'); setPendingPin(null); setShowPinModal(false); setPathWaypoints([]); }
                            setMobileUnlocked(isLocked);
                          }}
                          style={{
                            background: isLocked ? 'var(--color-bg-subtle)' : 'var(--color-accent-subtle)',
                            color: isLocked ? 'var(--color-text-secondary)' : 'var(--color-accent)',
                            border: '1px solid var(--color-border)',
                          }}
                        />
                      )}

                    </HStack>
                  )}
                </HStack>
              </div>

              {/* Canvas — a fixed window; the camera moves the map beneath it */}
              {/* Canvas — Leaflet owns pan, zoom, markers and clusters */}
              <Box flex={1} position="relative" overflow="hidden" p={activeMap ? 0 : 4}>
                {!activeMap ? (
                  <Flex
                    direction="column" align="center" justify="center"
                    height="100%"
                    style={{
                      color: 'var(--color-text-muted)',
                      border: '2px dashed var(--color-border)',
                      borderRadius: 'var(--radius-md)',
                    }}
                  >
                    <FiMap size={32} style={{ marginBottom: '0.75rem', opacity: 0.4 }} />
                    <Text fontSize="sm">No map selected.</Text>
                    <Text fontSize="xs" mt={1}>In the <strong>Maps</strong> section on the left, click + on a playthrough to add a map.</Text>
                  </Flex>

                ) : (
                  <>
                    {/* Mode hint banner — floated over the canvas rather than
                        stacked above it, so it never eats space the fit
                        calculation has already handed to the map. */}
                    {toolMode !== 'none' && (
                      <Box className="map-hint" px={3} py={2} borderRadius="md" style={{
                        background: 'var(--color-accent-subtle)',
                        border: '1px solid var(--color-accent)',
                        color: 'var(--color-accent)',
                        fontSize: '0.8rem',
                        fontWeight: 600,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.75rem',
                      }}>
                        <Box flex={1} minW={0}>
                          <span>
                            {toolMode === 'pin'
                              ? (quickChip
                                  ? `Click to add ${quickChip.label}${isMobile ? '' : ' · Shift+click to add details'}`
                                  : 'Click anywhere on the map to place a pin')
                              : pathWaypoints.length === 0
                                ? 'Click to set the start of the path'
                                : `${pathWaypoints.length} waypoint${pathWaypoints.length > 1 ? 's' : ''} — keep clicking to add more`}
                          </span>
                          {toolMode === 'pin' && categories.length > 0 && (
                            <Box mt={2}>
                              <QuickAddBar
                                categories={categories}
                                selected={quickChip?.key ?? null}
                                onSelect={selectQuick}
                                showHints={!isMobile}
                              />
                            </Box>
                          )}
                        </Box>
                        <Box
                          as="button"
                          aria-label="Leave pin mode"
                          onClick={() => toggleTool(toolMode)}
                          style={{
                            background: 'none', border: 'none', cursor: 'pointer',
                            color: 'var(--color-accent)', display: 'flex', alignItems: 'center',
                          }}
                        >
                          <FiX size={14} />
                        </Box>
                      </Box>
                    )}

                    {apiBaseReady && (
                      <MapCanvas
                        gameId={id}
                        mapId={activeMap.id}
                        imageUrl={`${apiBase}${activeMap.image_url}`}
                        pins={canvasPins}
                        hiddenKeys={hiddenTypes}
                        hideFound={hideFound}
                        minZoomByKey={minZoomByKey}
                        markerPrefs={markerPrefs}
                        openPinId={openPinId}
                        editable={!isLocked}
                        toolMode={toolMode}
                        pendingPin={pendingPin}
                        pathWaypoints={pathWaypoints}
                        initialCamera={initialCamRef.current?.mapId === activeMap.id ? initialCamRef.current.cam : undefined}
                        renderPopup={isMobile ? undefined : renderPinPopup}
                        renderWaypointPopup={renderWaypointPopup}
                        onReady={handleCanvasReady}
                        onCameraChange={setCamera}
                        onMapClick={handleMapClick}
                        onAddAt={handleAddAt}
                        onPinClick={handlePinClick}
                        onPinMove={handlePinMove}
                        onClosePopup={() => setOpenPinId(null)}
                      />
                    )}

                    {region && region.members.length > 1 && (
                      <FloorSwitcher
                        members={region.members}
                        activeId={activeMap.id}
                        unfoundById={unfoundById}
                        onSelect={goToFloor}
                        compact={isMobile}
                      />
                    )}
                  </>
                )}
              </Box>
            </>
          )}
        </div>
      </div>

      {game && (
        <GameDetailModal
          game={game}
          isOpen={gameModalOpen}
          onClose={() => setGameModalOpen(false)}
          onUpdated={() => api.games.get(id).then(setGame).catch(() => {})}
          onDeleted={() => setGameModalOpen(false)}
        />
      )}

      {/* ── Pin Modal ── */}
      <PinModal
        isOpen={showPinModal || editingPin !== null}
        onClose={() => {
          if (editingPin) { setEditingPin(null); }
          else { handleCancelPinModal(); }
        }}
        onSave={editingPin ? handleEditPin : handleAddPin}
        pin={editingPin ?? undefined}
        defaultLabel={`Pin ${activePins.length + 1}`}
        categories={categories}
      />

      {/* ── Phones: the pin as a bottom sheet (desktop uses the Leaflet popup) ── */}
      {isMobile && (
        <PinSheet
          isOpen={openPinId != null}
          onClose={() => setOpenPinId(null)}
          pin={openPin}
          {...(openPin ? popupProps(openPin) : {})}
        />
      )}

      {/* ── Phones: legend / filters drawer ── */}
      {isMobile && (
        <MapLegendDrawer isOpen={filtersOpen} onClose={() => setFiltersOpen(false)} {...legendProps} />
      )}

      <ShortcutHelp isOpen={helpOpen} onClose={() => setHelpOpen(false)} />

      {/* ── Map Modal ── */}
      <NewMapModal
        isOpen={!!newMapPtId}
        onClose={() => { setNewMapPtId(null); setNewMapFloorOf(null); }}
        onConfirm={handleCreateMap}
        title={newMapFloorOf ? `Add floor to ${newMapFloorOf.name}` : undefined}
        uploading={uploading}
        apiBase={apiBase}
        gameId={id}
      />

      {/* ── Floors: pick a base; rename ── */}
      <FloorParentModal
        isOpen={parentModal !== null}
        onClose={() => setParentModal(null)}
        map={parentModal?.map ?? null}
        candidates={parentModal ? floorCandidates(parentModal.map, activePtMaps) : []}
        title={parentModal?.mode === 'move' ? 'Move to another base…' : 'Make floor of…'}
        onConfirm={async (baseId) => !!(await handleSetLayer(parentModal.map.id, { parent_map_id: baseId }))}
      />
      <RenameMapModal map={renaming} onClose={() => setRenaming(null)} onConfirm={handleRenameMap} />

      {/* ── Update Map Image Modal ── */}
      <NewMapModal
        mode="update"
        isOpen={updatingImage}
        onClose={() => setUpdatingImage(false)}
        onConfirm={handleUpdateMapImage}
        uploading={savingImage}
        apiBase={apiBase}
        gameId={id}
      />

      {/* ── Find a marker ── Mounted only while open: its index spans every pin
          in the game, and the page re-renders once per frame while the camera
          moves. */}
      {searchOpen && (
        <MapSearch
          isOpen
          onClose={() => setSearchOpen(false)}
          playthroughs={playthroughs}
          mapsByPt={sortedMapsByPt}
          mapLabelById={labelById}
          regionIdByMap={regionIdByMap}
          pinsByMap={pinsByMap}
          categoriesById={categoriesById}
          activeMapId={activeMap?.id ?? null}
          onSelect={(pin, map, ptId) => handleSelectPin(pin.id, ptId, map)}
        />
      )}
    </>
  );
}
