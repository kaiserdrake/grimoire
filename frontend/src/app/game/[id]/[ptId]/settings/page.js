'use client';

import { useState, useEffect, useRef } from 'react';
import {
  Flex, HStack, VStack, Box, Text, Heading, Button, IconButton, Spinner,
  Input, Tooltip, useToast,
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalBody, ModalFooter, ModalCloseButton,
} from '@chakra-ui/react';
import { FiPlus, FiTrash2, FiSettings, FiMap, FiTag, FiLink, FiCheck, FiCamera, FiHardDrive, FiSearch } from 'react-icons/fi';
import SignInPrompt from '@/components/SignInPrompt';
import Navbar from '@/components/Navbar';
import GameTabBar from '@/components/GameTabBar';
import { GameDetailModal } from '@/components/LazyModals';
import RecentDrawer from '@/components/RecentDrawer';
import { SnapshotCameraSetting } from '@/components/SnapshotCameraSetting';
import { useAuth } from '@/context/AuthContext';
import { useIsMobile } from '@/components/useIsMobile';
import ConfirmButton from '@/components/ConfirmButton';
import Loading from '@/components/Loading';
import { api, getApiBase } from '@/utils/api';
import MapCategoriesEditor from '@/components/settings/MapCategoriesEditor';
import { slugifyGroup, normalizeIcon, resolveGroupCodes } from '@/utils/noteIcons';

// ── Section wrapper ────────────────────────────────────────────────────────────
function Section({ id, icon: Icon, title, description, children, aside }) {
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
        <Box flex={1} />
        {aside}
      </HStack>
      {description && (
        <Text fontSize="11px" mb={3} style={{ color: 'var(--color-text-muted)' }}>{description}</Text>
      )}
      {children}
    </Box>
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
              color: confirm ? 'var(--color-text-inverse)' : 'var(--color-danger)', border: 'none',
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
  const isMobile = useIsMobile();
  const [apiBase, setApiBase]           = useState('');

  // ── Auto-save status: 'idle' | 'saving' | 'saved' ───────────────────────────
  const [saveState, setSaveState] = useState('idle');
  const skipNextSave = useRef(true); // skip the state change caused by initial load

  // ── Note icon groups: [{ name, icons: [url] }] ──────────────────────────────
  const [iconGroups, setIconGroups]   = useState([]);

  // ── URL-based icon add ──────────────────────────────────────────────────────
  const [urlModalIdx, setUrlModalIdx] = useState(null); // group index awaiting a URL
  const [armedGroup, setArmedGroup]   = useState(null); // icon group awaiting a second click
  useEffect(() => {
    if (armedGroup == null) return;
    const timer = setTimeout(() => setArmedGroup(null), 6000);
    return () => clearTimeout(timer);
  }, [armedGroup]);
  const [urlInput,    setUrlInput]    = useState('');
  const [addingUrl,   setAddingUrl]   = useState(false);

  useEffect(() => {
    getApiBase().then(setApiBase).catch(() => {});
  }, []);

  useEffect(() => {
    if (!user) return;
    const load = async () => {
      try {
        const [g, pts, iconDef] = await Promise.all([
          api.games.get(id),
          api.playthroughs.list(id),
          api.settings.get(`note_icons_${id}`).catch(() => null),
        ]);
        setGame(g);
        setPlaythroughs(pts);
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
        await api.settings.set(`note_icons_${id}`, cleanedGroups);
        setSaveState('saved');
      } catch (err) {
        setSaveState('idle');
        toast({ title: 'Auto-save failed', description: err.message, status: 'error', duration: 4000 });
      }
    }, 800);
    return () => clearTimeout(t);
  }, [iconGroups, loading]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Icon groups ───────────────────────────────────────────────────────────
  const addGroup = () =>
    setIconGroups(prev => [...prev, { name: `group_${prev.length + 1}`, icons: [] }]);
  const updateGroupName = (idx, name) =>
    setIconGroups(prev => prev.map((g, i) => (i === idx ? { ...g, name } : g)));
  // A group with icons takes a second, labelled click; an empty one goes at once.
  const removeGroup = (idx) => {
    if ((iconGroups[idx]?.icons || []).length && armedGroup !== idx) { setArmedGroup(idx); return; }
    setArmedGroup(null);
    setIconGroups(prev => prev.filter((_, i) => i !== idx));
  };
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
        <SignInPrompt>Please sign in to view settings.</SignInPrompt>
      </div>
    </>
  );

  return (
    <>
      <Navbar />
      <GameTabBar gameId={id} ptId={ptId} hasPlaythroughs={loading || playthroughs.length > 0} />
      <RecentDrawer isOpen={recentOpen} onToggle={() => setRecentOpen(o => !o)} />

      {loading ? (
        <Loading fullHeight />
      ) : (
        <Box className="settings-tight" style={{ maxWidth: '960px', margin: '0 auto', padding: '1rem 1rem 3rem' }}>
          <Flex align="center" justify="space-between" mb={4} gap={3} wrap="wrap">
            <HStack spacing={2} minW={0}>
              <FiSettings size={15} style={{ color: 'var(--color-accent)', flexShrink: 0 }} />
              <Heading size="sm" style={{ color: 'var(--color-text-primary)' }}>Settings</Heading>
              <Text fontSize="xs" noOfLines={1} style={{ color: 'var(--color-text-muted)' }}>
                · {game?.title}
              </Text>
            </HStack>
          </Flex>

          {/* ── Note Icons ── */}
          <Section
            icon={FiTag}
            title="Note Icons"
            aside={(
              <HStack role="status" spacing={1.5} flexShrink={0} minH="18px" style={{ color: 'var(--color-text-muted)' }}>
                {saveState === 'saving' && (
                  <><Spinner size="xs" style={{ color: 'var(--color-accent)' }} /><Text fontSize="xs">Saving…</Text></>
                )}
                {saveState === 'saved' && (
                  <><FiCheck size={13} style={{ color: 'var(--color-success, #48bb78)' }} /><Text fontSize="xs">Saved</Text></>
                )}
              </HStack>
            )}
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
                        <Text fontSize="10px" flexShrink={0} whiteSpace="nowrap" style={{ color: 'var(--color-text-muted)' }}>
                          → :icon[{slug}_&lt;code&gt;]
                        </Text>
                        <Box flex={1} />
                        <ConfirmButton armed={armedGroup === gIdx} label="Remove group"
                          icon={<FiTrash2 size={12} />} onClick={() => removeGroup(gIdx)}
                          onDisarm={() => setArmedGroup(null)} />
                      </HStack>
                      {armedGroup === gIdx && (
                        <Text role="alert" fontSize="xs" mb={2} textAlign="right" style={{ color: 'var(--color-danger)' }}>
                          Removes {g.icons.length} icon{g.icons.length === 1 ? '' : 's'}. Notes using :icon[{slug}_…] will stop showing them.
                        </Text>
                      )}

                      {(g.icons || []).length > 0 && (
                        <VStack spacing={1.5} align="stretch" mb={2}>
                          {/* Header row */}
                          <HStack spacing={2} px={1} display={isMobile ? 'none' : 'flex'} style={{ color: 'var(--color-text-muted)' }}>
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
                                <Flex flex={1} minW={0} gap={isMobile ? 1 : 2} direction={isMobile ? 'column' : 'row'} align="stretch">
                                <Input
                                  size="xs" flex={isMobile ? 'none' : 1}
                                  value={ic.name}
                                  onChange={e => updateIcon(gIdx, iIdx, { name: e.target.value })}
                                  placeholder="Tooltip name"
                                  style={{ background: 'var(--color-bg-subtle)', borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' }}
                                />
                                <Box style={{ width: isMobile ? '100%' : '160px' }}>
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
                                </Flex>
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

          {/* ── Map pin types ── */}
          <Section
            id="map-defaults"
            icon={FiMap}
            title="Map pin types"
            description="Pin types for this game's maps: an icon (built-in or an uploaded image), a color, a label and an optional group. They appear as one-click markers, in the legend and in the pin editor. Enable Track to count found/total progress for a type, and set From zoom to keep a dense type hidden until the map is zoomed in that far. Use the arrows to set the order."
          >
            <MapCategoriesEditor gameId={id} apiBase={apiBase} />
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
      <Modal isOpen={urlModalIdx != null} onClose={() => setUrlModalIdx(null)} size="sm" isCentered returnFocusOnClose={false}>
        <ModalOverlay />
        <ModalContent className="settings-tight">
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
            <Button size="sm" variant="ghost" onClick={() => setUrlModalIdx(null)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" isLoading={addingUrl} loadingText="Adding…" isDisabled={!urlInput.trim()}
              onClick={handleAddUrl}>
              Add
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {game && gameModalOpen && (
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
