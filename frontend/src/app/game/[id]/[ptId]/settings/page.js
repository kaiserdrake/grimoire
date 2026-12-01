'use client';

import { useState, useEffect, useRef } from 'react';
import {
  Flex, HStack, VStack, Box, Text, Heading, Button, IconButton, Spinner,
  Input, Select, Tooltip, useToast,
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalBody, ModalFooter, ModalCloseButton,
} from '@chakra-ui/react';
import { FiPlus, FiTrash2, FiSettings, FiMap, FiTag, FiLink, FiCheck, FiCamera, FiHardDrive, FiSearch } from 'react-icons/fi';
import Navbar from '@/components/Navbar';
import GameTabBar from '@/components/GameTabBar';
import GameDetailModal from '@/components/GameDetailModal';
import RecentDrawer from '@/components/RecentDrawer';
import { SnapshotCameraSetting } from '@/components/CameraCapture';
import { useAuth } from '@/context/AuthContext';
import { api, getApiBase } from '@/utils/api';
import { PIN_COLORS, PIN_TYPES, PinIcon } from '@/constants/pins';
import { slugifyGroup, normalizeIcon, resolveGroupCodes } from '@/utils/noteIcons';

// ── Section wrapper ────────────────────────────────────────────────────────────
function Section({ id, icon: Icon, title, description, children }) {
  return (
    <Box
      id={id}
      mb={3}
      style={{
        background: 'var(--color-bg-surface)',
        border: '1px solid var(--color-border)',
        borderRadius: 'var(--radius-md)',
        padding: '0.85rem 1rem',
      }}
    >
      <HStack spacing={2} mb={0.5}>
        <Icon size={13} style={{ color: 'var(--color-accent)' }} />
        <Heading size="xs" style={{ color: 'var(--color-text-primary)' }}>{title}</Heading>
      </HStack>
      {description && (
        <Text fontSize="11px" mb={3} style={{ color: 'var(--color-text-muted)' }}>{description}</Text>
      )}
      {children}
    </Box>
  );
}

// ── Color swatch picker ─────────────────────────────────────────────────────────
function ColorPicker({ value, onChange }) {
  return (
    <HStack spacing={1}>
      {PIN_COLORS.map(c => (
        <Box
          key={c}
          as="button"
          w="16px" h="16px" borderRadius="full"
          background={`var(--color-pin-${c})`}
          onClick={() => onChange(c)}
          style={{
            outline: value === c ? '2px solid var(--color-accent)' : '2px solid transparent',
            outlineOffset: '1px',
            cursor: 'pointer',
          }}
        />
      ))}
    </HStack>
  );
}

// ── Unused images cleanup ──────────────────────────────────────────────────────
const formatBytes = (bytes) => {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
};

const SET_LABELS = { notes: 'Notes', maps: 'Maps' };

// Lists this game's notes/maps images that nothing shows any more and deletes them.
// The server re-checks each one at delete time, so an image put back into a note
// after the scan is kept.
function UnusedImages({ gameId, apiBase }) {
  const toast = useToast();
  const [items, setItems]       = useState(null); // null until the first scan
  const [scanning, setScanning] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirm, setConfirm]   = useState(false);

  useEffect(() => {
    if (!confirm) return;
    const t = setTimeout(() => setConfirm(false), 4000);
    return () => clearTimeout(t);
  }, [confirm]);

  const scan = async () => {
    setScanning(true);
    setConfirm(false);
    try { setItems(await api.attachments.unused(gameId)); }
    catch (err) { toast({ title: 'Scan failed', description: err.message, status: 'error', duration: 4000 }); }
    finally { setScanning(false); }
  };

  const remove = async () => {
    if (!confirm) { setConfirm(true); return; }
    setConfirm(false);
    setDeleting(true);
    try {
      const { deleted, freed, kept } = await api.attachments.deleteUnused(gameId, items.map(a => a.id));
      toast({
        title: `Deleted ${deleted} image${deleted === 1 ? '' : 's'} · freed ${formatBytes(freed)}`,
        description: kept ? `${kept} kept — in use again since the scan.` : undefined,
        status: 'success', duration: 4000,
      });
      setItems(await api.attachments.unused(gameId));
    } catch (err) {
      toast({ title: 'Delete failed', description: err.message, status: 'error', duration: 4000 });
    } finally {
      setDeleting(false);
    }
  };

  const total = (items || []).reduce((n, a) => n + (Number(a.file_size) || 0), 0);

  return (
    <>
      <HStack spacing={2} mb={items?.length ? 3 : 0}>
        <Button size="xs" leftIcon={<FiSearch size={11} />} onClick={scan} isLoading={scanning}
          style={{ background: 'var(--color-bg-subtle)', color: 'var(--color-text-secondary)', border: 'none' }}>
          {items ? 'Scan again' : 'Scan'}
        </Button>
        {items?.length > 0 && (
          <Button size="xs" leftIcon={<FiTrash2 size={11} />} onClick={remove} isLoading={deleting}
            style={{
              background: confirm ? 'var(--color-danger)' : 'var(--color-bg-subtle)',
              color: confirm ? 'white' : 'var(--color-danger)', border: 'none',
            }}>
            {confirm
              ? `Click again to delete ${items.length}`
              : `Delete ${items.length} (${formatBytes(total)})`}
          </Button>
        )}
        {items?.length === 0 && (
          <Text fontSize="xs" style={{ color: 'var(--color-text-muted)' }}>No unused images.</Text>
        )}
      </HStack>
      {items?.length > 0 && (
        <Flex wrap="wrap" gap={2}>
          {items.map(a => (
            <Box key={a.id} title={a.original_name || a.url}
              style={{ width: '96px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', overflow: 'hidden' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`${apiBase}${a.url}`} alt={a.original_name || ''} loading="lazy"
                style={{ width: '96px', height: '64px', objectFit: 'cover', display: 'block', background: 'var(--color-bg-subtle)' }} />
              <Text fontSize="10px" px={1.5} py={0.5} noOfLines={1} style={{ color: 'var(--color-text-muted)' }}>
                {SET_LABELS[a.set_type] ?? a.set_type} · {formatBytes(a.file_size)}
              </Text>
            </Box>
          ))}
        </Flex>
      )}
    </>
  );
}

export default function GameSettingsPage({ params }) {
  const { id, ptId } = params;
  const toast = useToast();
  const { user } = useAuth();

  const [game, setGame]                 = useState(null);
  const [playthroughs, setPlaythroughs] = useState([]);
  const [loading, setLoading]           = useState(true);
  const [gameModalOpen, setGameModalOpen] = useState(false);
  const [recentOpen, setRecentOpen]     = useState(false);
  const [apiBase, setApiBase]           = useState('');

  // ── Auto-save status: 'idle' | 'saving' | 'saved' ───────────────────────────
  const [saveState, setSaveState] = useState('idle');
  const skipNextSave = useRef(true); // skip the state change caused by initial load

  // ── Map defaults: [{ icon, color, label }] ──────────────────────────────────
  const [mapDefaults, setMapDefaults] = useState([]);
  // ── Note icon groups: [{ name, icons: [url] }] ──────────────────────────────
  const [iconGroups, setIconGroups]   = useState([]);

  // ── URL-based icon add ──────────────────────────────────────────────────────
  const [urlModalIdx, setUrlModalIdx] = useState(null); // group index awaiting a URL
  const [urlInput,    setUrlInput]    = useState('');
  const [addingUrl,   setAddingUrl]   = useState(false);

  useEffect(() => {
    getApiBase().then(setApiBase).catch(() => {});
  }, []);

  useEffect(() => {
    if (!user) return;
    const load = async () => {
      try {
        const [g, pts, mapDef, iconDef] = await Promise.all([
          api.games.get(id),
          api.playthroughs.list(id),
          api.settings.get(`map_defaults_${id}`).catch(() => null),
          api.settings.get(`note_icons_${id}`).catch(() => null),
        ]);
        setGame(g);
        setPlaythroughs(pts);
        setMapDefaults(Array.isArray(mapDef) ? mapDef : []);
        // Normalize stored icons (legacy bare URL strings → { url, name, code }).
        setIconGroups((Array.isArray(iconDef) ? iconDef : []).map(g => ({
          name: g.name,
          icons: (g.icons || []).map((ic, i) => normalizeIcon(ic, i)),
        })));
      } catch (err) {
        toast({ title: 'Failed to load settings', description: err.message, status: 'error', duration: 4000 });
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [id, user]);

  // Jump to a #hash section (e.g. #map-defaults) once the page has rendered.
  useEffect(() => {
    if (loading || typeof window === 'undefined' || !window.location.hash) return;
    const el = document.getElementById(window.location.hash.slice(1));
    if (el) el.scrollIntoView({ block: 'start' });
  }, [loading]);

  // ── Debounced auto-save whenever settings change ────────────────────────────
  useEffect(() => {
    if (loading) return;
    if (skipNextSave.current) { skipNextSave.current = false; return; }
    setSaveState('saving');
    const t = setTimeout(async () => {
      try {
        const cleanedDefaults = mapDefaults
          .map(d => ({
            icon: d.icon,
            color: d.color,
            label: (d.label || '').trim(),
            category: (d.category || '').trim(),
            trackable: !!d.trackable,
            // 0 / absent means "always shown"; anything else is the zoom
            // percentage this type starts appearing at.
            minZoom: Number(d.minZoom) > 0 ? Number(d.minZoom) : 0,
          }))
          .filter(d => d.label);
        const cleanedGroups = iconGroups
          .map(g => {
            const valid = (g.icons || []).filter(ic => ic.url);
            const codes = resolveGroupCodes(valid); // auto-suffix duplicate codes
            return {
              name: slugifyGroup(g.name),
              icons: valid.map((ic, i) => ({
                url: ic.url,
                name: (ic.name || '').trim(),
                code: codes[i],
              })),
            };
          })
          .filter(g => g.name);
        await Promise.all([
          api.settings.set(`map_defaults_${id}`, cleanedDefaults),
          api.settings.set(`note_icons_${id}`, cleanedGroups),
        ]);
        setSaveState('saved');
      } catch (err) {
        setSaveState('idle');
        toast({ title: 'Auto-save failed', description: err.message, status: 'error', duration: 4000 });
      }
    }, 800);
    return () => clearTimeout(t);
  }, [mapDefaults, iconGroups, loading]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Map defaults ────────────────────────────────────────────────────────────
  const addDefault = () =>
    setMapDefaults(prev => [...prev, { icon: PIN_TYPES[0].id, color: PIN_COLORS[0], label: '', category: '', trackable: false, minZoom: 0 }]);
  const updateDefault = (idx, patch) =>
    setMapDefaults(prev => prev.map((d, i) => (i === idx ? { ...d, ...patch } : d)));
  const removeDefault = (idx) =>
    setMapDefaults(prev => prev.filter((_, i) => i !== idx));

  // ── Icon groups ───────────────────────────────────────────────────────────
  const addGroup = () =>
    setIconGroups(prev => [...prev, { name: `group_${prev.length + 1}`, icons: [] }]);
  const updateGroupName = (idx, name) =>
    setIconGroups(prev => prev.map((g, i) => (i === idx ? { ...g, name } : g)));
  const removeGroup = (idx) =>
    setIconGroups(prev => prev.filter((_, i) => i !== idx));
  const removeIcon = (gIdx, iIdx) =>
    setIconGroups(prev => prev.map((g, i) =>
      i === gIdx ? { ...g, icons: g.icons.filter((_, j) => j !== iIdx) } : g));
  const updateIcon = (gIdx, iIdx, patch) =>
    setIconGroups(prev => prev.map((g, i) =>
      i === gIdx
        ? { ...g, icons: g.icons.map((ic, j) => (j === iIdx ? { ...ic, ...patch } : ic)) }
        : g));

  const openUrlModal = (idx) => { setUrlModalIdx(idx); setUrlInput(''); };

  const handleAddUrl = async () => {
    const url = urlInput.trim();
    if (!url || urlModalIdx == null) return;
    const idx = urlModalIdx;
    setAddingUrl(true);
    try {
      const att = await api.attachments.fromUrl(id, 'icons', url);
      setIconGroups(prev => prev.map((g, i) => {
        if (i !== idx) return g;
        const icons = g.icons || [];
        return { ...g, icons: [...icons, { url: att.url, name: '', code: String(icons.length + 1).padStart(2, '0') }] };
      }));
      setUrlModalIdx(null);
      setUrlInput('');
    } catch (err) {
      toast({ title: 'Failed to fetch image', description: err.message, status: 'error', duration: 4000 });
    } finally {
      setAddingUrl(false);
    }
  };

  if (!user) return (
    <>
      <Navbar />
      <div className="page-container" style={{ textAlign: 'center', paddingTop: '4rem' }}>
        <Text style={{ color: 'var(--color-text-muted)' }}>Please sign in to view settings.</Text>
      </div>
    </>
  );

  return (
    <>
      <Navbar />
      <GameTabBar gameId={id} ptId={ptId} hasPlaythroughs={loading || playthroughs.length > 0} />
      <RecentDrawer isOpen={recentOpen} onToggle={() => setRecentOpen(o => !o)} />

      {loading ? (
        <Flex justify="center" align="center" style={{ height: '60vh' }}>
          <Spinner style={{ color: 'var(--color-accent)' }} />
        </Flex>
      ) : (
        <Box style={{ maxWidth: '760px', margin: '0 auto', padding: '1rem 1rem 3rem' }}>
          <Flex align="center" justify="space-between" mb={4} gap={3} wrap="wrap">
            <HStack spacing={2} minW={0}>
              <FiSettings size={15} style={{ color: 'var(--color-accent)', flexShrink: 0 }} />
              <Heading size="sm" style={{ color: 'var(--color-text-primary)' }}>Settings</Heading>
              <Text fontSize="xs" noOfLines={1} style={{ color: 'var(--color-text-muted)' }}>
                · {game?.title}
              </Text>
            </HStack>
            {/* Auto-save status */}
            <HStack spacing={1.5} flexShrink={0} style={{ color: 'var(--color-text-muted)' }}>
              {saveState === 'saving' && (
                <><Spinner size="xs" style={{ color: 'var(--color-accent)' }} /><Text fontSize="xs">Saving…</Text></>
              )}
              {saveState === 'saved' && (
                <><FiCheck size={13} style={{ color: 'var(--color-success, #48bb78)' }} /><Text fontSize="xs">Saved</Text></>
              )}
            </HStack>
          </Flex>

          {/* ── Note Icons ── */}
          <Section
            icon={FiTag}
            title="Note Icons"
            description="Create icon groups and add icons by URL. Give each icon a Name (shown as a tooltip on hover) and a Code (the suffix after the group name). Reference an icon in notes by typing :icon[group_code] or via the toolbar tag button."
          >
            {iconGroups.length === 0 ? (
              <Text fontSize="xs" mb={2} style={{ color: 'var(--color-text-muted)', fontStyle: 'italic' }}>
                No icon groups yet.
              </Text>
            ) : (
              <VStack spacing={2} align="stretch" mb={2}>
                {iconGroups.map((g, gIdx) => {
                  const slug = slugifyGroup(g.name) || 'group';
                  const resolvedCodes = resolveGroupCodes(g.icons);
                  return (
                    <Box key={gIdx} style={{ border: '1px solid var(--color-border-subtle)', borderRadius: 'var(--radius-sm)', padding: '0.6rem' }}>
                      <HStack spacing={2} mb={2}>
                        <Input
                          size="xs"
                          value={g.name}
                          onChange={e => updateGroupName(gIdx, e.target.value)}
                          placeholder="group name"
                          style={{ background: 'var(--color-bg-subtle)', borderColor: 'var(--color-border)', color: 'var(--color-text-primary)', maxWidth: '180px' }}
                        />
                        <Text fontSize="10px" style={{ color: 'var(--color-text-muted)' }}>
                          → :icon[{slug}_&lt;code&gt;]
                        </Text>
                        <Box flex={1} />
                        <Tooltip label="Remove group" hasArrow placement="top" openDelay={300}>
                          <IconButton
                            icon={<FiTrash2 size={12} />}
                            size="xs"
                            variant="ghost"
                            aria-label="Remove group"
                            onClick={() => removeGroup(gIdx)}
                            style={{ color: 'var(--color-text-muted)', minWidth: '24px' }}
                          />
                        </Tooltip>
                      </HStack>

                      {(g.icons || []).length > 0 && (
                        <VStack spacing={1.5} align="stretch" mb={2}>
                          {/* Header row */}
                          <HStack spacing={2} px={1} style={{ color: 'var(--color-text-muted)' }}>
                            <Text fontSize="10px" textTransform="uppercase" letterSpacing="0.06em" style={{ width: '44px' }}>Icon</Text>
                            <Text fontSize="10px" textTransform="uppercase" letterSpacing="0.06em" flex={1}>Name</Text>
                            <Text fontSize="10px" textTransform="uppercase" letterSpacing="0.06em" style={{ width: '160px' }}>Code</Text>
                            <Box style={{ width: '24px' }} />
                          </HStack>

                          {(g.icons || []).map((ic, iIdx) => {
                            const token = `${slug}_${resolvedCodes[iIdx]}`;
                            return (
                              <HStack key={iIdx} spacing={2} align="flex-start">
                                <Box style={{
                                  width: '44px', height: '40px', flexShrink: 0,
                                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                                  background: 'var(--color-bg-page)',
                                  border: '1px solid var(--color-border-subtle)',
                                  borderRadius: 'var(--radius-sm)',
                                }}>
                                  <img
                                    src={ic.url.startsWith('http') ? ic.url : `${apiBase}${ic.url}`}
                                    alt={ic.name || token}
                                    style={{ maxHeight: '32px', maxWidth: '38px', objectFit: 'contain' }}
                                  />
                                </Box>
                                <Input
                                  size="xs" flex={1}
                                  value={ic.name}
                                  onChange={e => updateIcon(gIdx, iIdx, { name: e.target.value })}
                                  placeholder="Tooltip name"
                                  style={{ background: 'var(--color-bg-subtle)', borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' }}
                                />
                                <Box style={{ width: '160px' }}>
                                  <Input
                                    size="xs"
                                    value={ic.code}
                                    onChange={e => updateIcon(gIdx, iIdx, { code: e.target.value })}
                                    placeholder="code"
                                    style={{ background: 'var(--color-bg-subtle)', borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' }}
                                  />
                                  <Text fontSize="9px" mt={0.5} noOfLines={1} style={{ color: 'var(--color-text-muted)' }}>
                                    :icon[{token}]
                                  </Text>
                                </Box>
                                <Tooltip label="Remove icon" hasArrow placement="top" openDelay={300}>
                                  <IconButton
                                    icon={<FiTrash2 size={12} />}
                                    size="xs" variant="ghost"
                                    aria-label="Remove icon"
                                    onClick={() => removeIcon(gIdx, iIdx)}
                                    style={{ color: 'var(--color-text-muted)', minWidth: '24px' }}
                                  />
                                </Tooltip>
                              </HStack>
                            );
                          })}
                        </VStack>
                      )}

                      <Button
                        size="xs"
                        leftIcon={<FiLink size={12} />}
                        onClick={() => openUrlModal(gIdx)}
                        variant="ghost"
                        style={{ color: 'var(--color-text-secondary)', border: '1px dashed var(--color-border)' }}
                      >
                        Add icon URL
                      </Button>
                    </Box>
                  );
                })}
              </VStack>
            )}

            <Button
              size="xs"
              leftIcon={<FiPlus size={12} />}
              onClick={addGroup}
              variant="ghost"
              style={{ color: 'var(--color-accent)', border: '1px dashed var(--color-border)' }}
            >
              Add group
            </Button>
          </Section>

          {/* ── Snapshot Camera ── */}
          <Section
            icon={FiCamera}
            title="Snapshot Camera"
            description="Camera used by one-click snapshot cells in note tables (;img). Saved for this browser on this device, so it applies to every game. Use Test snapshot to check the framing."
          >
            <SnapshotCameraSetting />
          </Section>

          {/* ── Map Defaults ── */}
          <Section
            id="map-defaults"
            icon={FiMap}
            title="Map Defaults"
            description="Map a pin type + color to a default label and category. In the map editor these appear as one-click markers and as the legend. Enable Track to count found/total progress for that type, and set From zoom to keep a dense type hidden until the map is zoomed in that far."
          >
            {mapDefaults.length === 0 ? (
              <Text fontSize="xs" mb={2} style={{ color: 'var(--color-text-muted)', fontStyle: 'italic' }}>
                No defaults yet.
              </Text>
            ) : (
              <VStack spacing={1.5} align="stretch" mb={2}>
                {/* Header row */}
                <HStack spacing={2.5} px={1} style={{ color: 'var(--color-text-muted)' }}>
                  <Text fontSize="10px" textTransform="uppercase" letterSpacing="0.06em" style={{ width: '140px' }}>Type</Text>
                  <Text fontSize="10px" textTransform="uppercase" letterSpacing="0.06em" style={{ width: '110px' }}>Color</Text>
                  <Text fontSize="10px" textTransform="uppercase" letterSpacing="0.06em" flex={1}>Label</Text>
                  <Text fontSize="10px" textTransform="uppercase" letterSpacing="0.06em" style={{ width: '130px' }}>Category</Text>
                  <Text fontSize="10px" textTransform="uppercase" letterSpacing="0.06em" style={{ width: '70px', textAlign: 'center' }}>From zoom</Text>
                  <Text fontSize="10px" textTransform="uppercase" letterSpacing="0.06em" style={{ width: '40px', textAlign: 'center' }}>Track</Text>
                  <Box style={{ width: '24px' }} />
                </HStack>

                {/* Reusable list of existing category names for quick reuse */}
                <datalist id="map-default-categories">
                  {[...new Set(mapDefaults.map(d => (d.category || '').trim()).filter(Boolean))].map(c => (
                    <option key={c} value={c} />
                  ))}
                </datalist>

                {mapDefaults.map((d, idx) => (
                  <HStack key={idx} spacing={2.5} align="center">
                    {/* Type */}
                    <HStack spacing={1} style={{ width: '140px' }}>
                      <PinIcon color={d.color} icon={d.icon} size={18} />
                      <Select
                        size="xs"
                        value={d.icon}
                        onChange={e => updateDefault(idx, { icon: e.target.value })}
                        style={{ background: 'var(--color-bg-subtle)', borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' }}
                      >
                        {PIN_TYPES.map(t => (
                          <option key={t.id} value={t.id} style={{ background: 'var(--color-bg-surface)' }}>
                            {t.label}
                          </option>
                        ))}
                      </Select>
                    </HStack>
                    {/* Color */}
                    <Box style={{ width: '110px' }}>
                      <ColorPicker value={d.color} onChange={c => updateDefault(idx, { color: c })} />
                    </Box>
                    {/* Label */}
                    <Input
                      size="xs"
                      flex={1}
                      value={d.label}
                      onChange={e => updateDefault(idx, { label: e.target.value })}
                      placeholder="e.g. Rare Item A"
                      style={{ background: 'var(--color-bg-subtle)', borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' }}
                    />
                    {/* Category */}
                    <Input
                      size="xs"
                      style={{ width: '130px', background: 'var(--color-bg-subtle)', borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' }}
                      list="map-default-categories"
                      value={d.category || ''}
                      onChange={e => updateDefault(idx, { category: e.target.value })}
                      placeholder="e.g. Items"
                    />
                    {/* Minimum zoom — keeps a dense type off the map until the
                        camera is close enough for it to be readable. */}
                    <Tooltip
                      label="Hide this type until the map is zoomed to at least this percentage. Blank or 0 always shows it."
                      hasArrow placement="top" openDelay={300}
                    >
                      <Input
                        size="xs"
                        type="number"
                        min={0}
                        max={800}
                        step={10}
                        style={{ width: '70px', background: 'var(--color-bg-subtle)', borderColor: 'var(--color-border)', color: 'var(--color-text-primary)', textAlign: 'center' }}
                        value={d.minZoom || ''}
                        onChange={e => updateDefault(idx, { minZoom: Number(e.target.value) || 0 })}
                        placeholder="any"
                      />
                    </Tooltip>
                    {/* Track progress toggle */}
                    <Tooltip label={d.trackable ? 'Tracking found/total' : 'Track found/total progress'} hasArrow placement="top" openDelay={300}>
                      <Box
                        as="button"
                        type="button"
                        onClick={() => updateDefault(idx, { trackable: !d.trackable })}
                        aria-label="Toggle progress tracking"
                        style={{
                          width: '40px', height: '24px',
                          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                          borderRadius: '6px',
                          cursor: 'pointer',
                          border: d.trackable ? '1px solid var(--color-accent)' : '1px solid var(--color-border)',
                          background: d.trackable ? 'var(--color-accent)' : 'var(--color-bg-subtle)',
                          color: d.trackable ? 'white' : 'var(--color-text-muted)',
                          transition: 'background 0.1s, border-color 0.1s, color 0.1s',
                        }}
                      >
                        <FiCheck size={13} />
                      </Box>
                    </Tooltip>
                    {/* Delete */}
                    <Tooltip label="Remove" hasArrow placement="top" openDelay={300}>
                      <IconButton
                        icon={<FiTrash2 size={12} />}
                        size="xs"
                        variant="ghost"
                        aria-label="Remove default"
                        onClick={() => removeDefault(idx)}
                        style={{ color: 'var(--color-text-muted)', minWidth: '24px' }}
                      />
                    </Tooltip>
                  </HStack>
                ))}
              </VStack>
            )}

            <Button
              size="xs"
              leftIcon={<FiPlus size={12} />}
              onClick={addDefault}
              variant="ghost"
              style={{ color: 'var(--color-accent)', border: '1px dashed var(--color-border)' }}
            >
              Add default
            </Button>
          </Section>

          {/* ── Unused Images ── */}
          <Section
            icon={FiHardDrive}
            title="Unused Images"
            description="Images uploaded to this game's notes and maps that nothing shows any more, such as replaced snapshots or images removed from a note. Deleting them frees disk space. Images still used by a note, a map, a map pin or a pinned bulletin are never listed; preset icons are not included."
          >
            <UnusedImages gameId={id} apiBase={apiBase} />
          </Section>
        </Box>
      )}

      {/* ── Add-icon-by-URL modal ── */}
      <Modal isOpen={urlModalIdx != null} onClose={() => setUrlModalIdx(null)} size="sm" isCentered>
        <ModalOverlay />
        <ModalContent style={{ background: 'var(--color-bg-surface)', border: '1px solid var(--color-border)', color: 'var(--color-text-primary)' }}>
          <ModalHeader fontSize="sm">Add icon from URL</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <Input
              size="sm"
              autoFocus
              value={urlInput}
              onChange={e => setUrlInput(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') handleAddUrl(); }}
              placeholder="https://example.com/icon.png"
              style={{ background: 'var(--color-bg-subtle)', borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' }}
            />
            <Text fontSize="xs" mt={2} style={{ color: 'var(--color-text-muted)' }}>
              The image is downloaded and hosted locally.
            </Text>
          </ModalBody>
          <ModalFooter gap={2}>
            <Button size="sm" variant="ghost" onClick={() => setUrlModalIdx(null)}
              style={{ color: 'var(--color-text-secondary)' }}>
              Cancel
            </Button>
            <Button size="sm" isLoading={addingUrl} loadingText="Adding…" isDisabled={!urlInput.trim()}
              onClick={handleAddUrl}
              style={{ background: 'var(--color-accent)', color: 'white', border: 'none' }}>
              Add
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {game && (
        <GameDetailModal
          game={game}
          isOpen={gameModalOpen}
          onClose={() => setGameModalOpen(false)}
          onUpdated={() => api.games.get(id).then(setGame).catch(() => {})}
          onDeleted={() => setGameModalOpen(false)}
        />
      )}
    </>
  );
}
