'use client';

import { useState, useEffect, useRef } from 'react';
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalCloseButton,
  ModalBody, ModalFooter, Button, HStack, VStack, Text, Image,
  Box, Divider, useToast, IconButton, Tooltip, Flex, useBreakpointValue,
} from '@chakra-ui/react';
import {
  FiFileText, FiMap, FiTrash2, FiEdit2, FiRefreshCw, FiPaperclip, FiTarget,
  FiPlus, FiChevronRight, FiChevronDown, FiX, FiClock,
} from 'react-icons/fi';
import Loading from '@/components/Loading';
import { interactiveProps } from '@/utils/a11y.mjs';

import { useRouter } from 'next/navigation';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { api, getApiBase } from '@/utils/api';
import { useFocus } from '@/context/FocusContext';

import { DEFAULT_PLATFORMS } from '@/constants/platforms';
import { PT_STATUS_STYLE } from '@/constants/playthroughs';
import RatingPopover from '@/components/RatingPopover';
import { TAG_CONFIG, BacklogIcon, WishlistIcon, FavoriteIcon } from '@/constants/tags';
import { ptDisplayLabel } from '@/utils/playthroughs';
import { coverSrc, fallbackToGenericCover } from '@/utils/cover';

import { RatingBadge, StatusBadge, SessionRow, AddSessionRow } from '@/components/SessionRows';
import { derivePlaythroughStatus, ptSummaryLine } from '@/utils/sessions.mjs';
import HoldToDelete from './HoldToDelete';

const info = (color = 'var(--color-text-muted)') => ({
  margin: 0, fontSize: '0.75rem', lineHeight: '1.4', color,
});

// ── Playthrough row (collapsible) ─────────────────────────────────────────────
function PlaythroughRow({ pt, allPlaythroughs, gameId, onUpdated, onDeleted, updateSessions }) {
  const toast  = useToast();
  const router = useRouter();
  // Bigger touch targets on phones, kept on the same row as the label.
  const isMobile = useBreakpointValue({ base: true, md: false }, { ssr: false });
  const [open, setOpen] = useState(pt.status === 'playing' || pt.status === 'pend');
  const [addingSession, setAddingSession] = useState(false);
  const sessions = pt.sessions || [];
  const [editingLabel, setEditingLabel] = useState(false);
  const [labelDraft, setLabelDraft]     = useState(pt.label || '');
  const [savingLabel, setSavingLabel]   = useState(false);

  const handleDeletePT = async () => {
    try {
      await api.playthroughs.delete(pt.id);
      onDeleted(pt.id);
    } catch (err) {
      toast({ title: 'Error deleting playthrough', description: err.message, status: 'error', duration: 3000 });
    }
  };

  const handleSessionUpdated = (updated) => {
    updateSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    onUpdated();
  };

  const handleSessionDeleted = (sessionId) => {
    updateSessions((prev) => prev.filter((s) => s.id !== sessionId));
    onUpdated();
  };

  const handleSessionAdded = (session) => {
    updateSessions((prev) => [...prev, session]);
    onUpdated();
  };

  const handleLabelSave = async () => {
    const trimmed = labelDraft.trim().slice(0, 24);
    setSavingLabel(true);
    try {
      await api.playthroughs.update(pt.id, { label: trimmed || null });
      pt.label = trimmed || null; // optimistic update in-place
      onUpdated();
    } catch (err) {
      toast({ title: 'Error saving label', description: err.message, status: 'error', duration: 3000 });
    } finally {
      setSavingLabel(false);
      setEditingLabel(false);
    }
  };

  const currentStatus  = derivePlaythroughStatus(sessions, pt.status);
  const ptWithSessions = { ...pt, sessions, status: currentStatus };
  const summary        = ptSummaryLine(ptWithSessions);

  return (
    <Box borderWidth="1px" borderColor="var(--color-border-subtle)" borderRadius="md" overflow="hidden" mb={2}>
      {/* Header */}
      <HStack
        px={3} py={1} justify="space-between" align={isMobile ? 'center' : 'flex-start'} cursor="pointer"
        bg="var(--color-bg-subtle)" _hover={{ bg: 'var(--color-bg-hover)' }}
        aria-expanded={open}
        {...interactiveProps(() => { if (open) setAddingSession(false); setOpen(!open); })}
      >
        <HStack spacing={2} flex={1} minW={0}>
          <Box color="var(--color-text-muted)" flexShrink={0} display="inline-flex">
            {open ? <FiChevronDown size={13} /> : <FiChevronRight size={13} />}
          </Box>
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0px' }} onClick={(e) => editingLabel && e.stopPropagation()}>
            {editingLabel ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <input
                  autoFocus
                  value={labelDraft}
                  maxLength={24}
                  onChange={(e) => setLabelDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleLabelSave();
                    if (e.key === 'Escape') { setEditingLabel(false); setLabelDraft(pt.label || ''); }
                  }}
                  style={{
                    fontSize: '0.875rem', fontWeight: 600, background: 'var(--color-bg-page)',
                    border: '1px solid var(--color-accent)', borderRadius: 'var(--radius-xs)',
                    padding: '1px 6px', color: 'var(--color-text-primary)', width: '140px',
                  }}
                />
                <Button size="xs" variant="primary"
                  isLoading={savingLabel} onClick={handleLabelSave}>Save</Button>
                <Button size="xs" variant="ghost"
                  onClick={(e) => { e.stopPropagation(); setEditingLabel(false); setLabelDraft(pt.label || ''); }}>
                  Cancel
                </Button>
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ fontSize: '0.875rem', fontWeight: 600, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', color: 'var(--color-text-primary)' }}>
                  {ptDisplayLabel(pt, allPlaythroughs)}
                </span>
                <Tooltip label="Edit label" hasArrow placement="top" openDelay={400}>
                  <IconButton size="xs" variant="ghost" aria-label="Edit label"
                    icon={<FiEdit2 size={10} />}
                    color="var(--color-text-muted)" _hover={{ color: 'var(--color-text-primary)' }}
                    minWidth="16px" height="16px"
                    onClick={(e) => { e.stopPropagation(); setEditingLabel(true); }}
                  />
                </Tooltip>
              </div>
            )}
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', minWidth: 0, overflow: 'hidden' }}>
              {pt.platform && <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', whiteSpace: 'nowrap', flexShrink: 0 }}>{pt.platform}</span>}
              {summary && <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>{pt.platform ? `· ${summary}` : summary}</span>}
            </div>
          </div>
        </HStack>

        <HStack spacing={1} flexShrink={0} onClick={(e) => e.stopPropagation()}>
          <Tooltip label="Notes" hasArrow placement="top" openDelay={400}>
            <IconButton size={isMobile ? 'sm' : 'xs'} variant="ghost" aria-label="Notes" icon={<FiFileText size={isMobile ? 18 : 11} />}
              color="var(--color-text-muted)" _hover={{ color: 'var(--color-text-primary)' }}
              onClick={() => router.push(`/game/${gameId}/${pt.id}/notes`)} />
          </Tooltip>
          <Tooltip label="Maps" hasArrow placement="top" openDelay={400}>
            <IconButton size={isMobile ? 'sm' : 'xs'} variant="ghost" aria-label="Maps" icon={<FiMap size={isMobile ? 18 : 11} />}
              color="var(--color-text-muted)" _hover={{ color: 'var(--color-text-primary)' }}
              onClick={() => router.push(`/game/${gameId}/${pt.id}/map`)} />
          </Tooltip>
        </HStack>
      </HStack>

      {/* Sessions table */}
      {open && (
        <Box borderTopWidth="1px" borderColor="var(--color-border-subtle)" overflowX="auto">
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: 'var(--color-bg-page)' }}>
                <th style={{ ...info(), padding: '5px 8px', textAlign: 'left', fontWeight: 600, width: '28px' }}>#</th>
                <th style={{ ...info(), padding: '5px 8px', textAlign: 'left' }}>Start</th>

                <th style={{ ...info(), padding: '5px 8px', textAlign: 'left' }}>End</th>
                <th style={{ ...info(), padding: '5px 8px', textAlign: 'left' }}>Status</th>
                <th style={{ ...info(), padding: '5px 8px', textAlign: 'right' }}>Days</th>
                <th style={{ width: '72px' }} />
              </tr>

            </thead>
            <tbody>
              {sessions.map((s, i) => (
                <SessionRow
                  key={s.id} session={s} index={i} ptId={pt.id}
                  onUpdated={handleSessionUpdated}
                  onDeleted={handleSessionDeleted}
                />
              ))}
              {addingSession && (
                <AddSessionRow ptId={pt.id} onAdded={handleSessionAdded} onClose={() => setAddingSession(false)} />
              )}
            </tbody>
          </table>
        </Box>
      )}

      {/* Footer: status + rating left, add session + delete right; shown collapsed or expanded */}
      <HStack px={3} py={1.5} justify="space-between"
        borderTopWidth="1px" borderColor="var(--color-border-subtle)" bg="var(--color-bg-subtle)">
        <HStack spacing={2}>
          <StatusBadge status={currentStatus} />
          <RatingPopover pt={pt} onUpdated={onUpdated} />
        </HStack>
        <HStack spacing={1}>
          {!addingSession && (
            <button
              // Expands the card too, since the form lives in the sessions table
              onClick={() => { setOpen(true); setAddingSession(true); }}
              style={{
                fontSize: '0.7rem', color: 'var(--color-accent)', background: 'none',
                border: '1px dashed var(--color-accent)', borderRadius: '4px',
                padding: isMobile ? '5px 10px' : '3px 10px', cursor: 'pointer', whiteSpace: 'nowrap',
              }}
            >
              + Add session
            </button>
          )}
          <HoldToDelete onDelete={handleDeletePT} label="" size={isMobile ? 'sm' : 'xs'} icon={<FiTrash2 size={isMobile ? 14 : 11} />} />
        </HStack>
      </HStack>
    </Box>
  );
}

// ── Inline Sync Panel ─────────────────────────────────────────────────────────

function SyncPanel({ game, onSynced, onCancel }) {
  const toast      = useToast();
  const [candidates, setCandidates] = useState(null);
  const [selected,   setSelected]   = useState(null);
  const [searching,  setSearching]  = useState(true);
  const [syncing,    setSyncing]    = useState(false);
  const panelRef = useRef(null);

  useEffect(() => {
    panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, []);

  useEffect(() => {
    api.igdb.search(game.title).then((results) => {
      setCandidates(results);
      if (results.length === 1) setSelected(results[0]);
    }).catch(() => {
      toast({ title: 'IGDB search failed', status: 'error', duration: 3000 });
      setCandidates([]);
    }).finally(() => setSearching(false));
  }, [game.title]);

  const handleSync = async () => {
    if (!selected) return;
    setSyncing(true);
    try {
      await api.games.update(game.id, {
        title:             selected.title,
        cover_url:         selected.cover_url,
        summary:           selected.summary,
        genres:            selected.genres,
        series:            selected.series,
        developer:         selected.developer,
        publisher:         selected.publisher,
        time_to_beat:      selected.time_to_beat,
        releases:          selected.releases,
        tag:               game.tag,
        igdb_id:           selected.igdb_id,
        rating:            selected.rating,
        aggregated_rating: selected.aggregated_rating,
      });
      toast({
        title: 'Sync complete',
        description: `"${selected.title}" has been updated with the latest information from IGDB.`,
        status: 'success',
        duration: 3500,
      });
      onSynced?.();
    } catch (err) {
      toast({
        title: 'Sync failed',
        description: err.message || 'Could not update game information. Please try again.',
        status: 'error',
        duration: 4000,
      });
    } finally {
      setSyncing(false);
    }
  };

  const noneFound = candidates !== null && candidates.length === 0;

  return (
    <Box ref={panelRef} borderWidth="1px" borderColor="var(--color-accent)" borderRadius="md"
      bg="var(--color-bg-subtle)" overflow="hidden">

      {/* Panel header */}
      <HStack px={3} py={2} justify="space-between"
        borderBottomWidth="1px" borderColor="var(--color-border-subtle)">
        <HStack spacing={2}>
          <FiRefreshCw size={12} color="var(--color-accent)" />
          <Text fontSize="xs" fontWeight="600" color="var(--color-accent)">
            Sync from IGDB
          </Text>
        </HStack>
        <IconButton size="xs" variant="ghost" aria-label="Cancel sync"
          icon={<FiX size={13} />}
          color="var(--color-text-muted)" _hover={{ color: 'var(--color-text-primary)' }}
          onClick={onCancel} />
      </HStack>

      {/* Panel body */}
      <Box px={3} py={2}>
        {searching && (
          <Loading compact size="xs" py={2} justify="flex-start" label={`Searching IGDB for “${game.title}”…`} />
        )}

        {noneFound && (
          <Text fontSize="xs" color="var(--color-text-muted)" py={2} m={0}>
            No matching game found on IGDB.
          </Text>
        )}

        {candidates !== null && candidates.length === 1 && (
          <VStack spacing={2} align="stretch">
            <Text fontSize="xs" color="var(--color-text-muted)" m={0}>
              Found one match — confirm to sync:
            </Text>
            <SyncCandidate candidate={candidates[0]} selected onClick={null} />
          </VStack>
        )}

        {candidates !== null && candidates.length > 1 && (
          <VStack spacing={2} align="stretch">
            <Text fontSize="xs" color="var(--color-text-muted)" m={0}>
              Multiple matches found — select one:
            </Text>
            {candidates.map((c) => (
              <SyncCandidate key={c.igdb_id} candidate={c}
                selected={selected?.igdb_id === c.igdb_id}
                onClick={() => setSelected(c)} />
            ))}
          </VStack>
        )}

        {!searching && !noneFound && (
          <HStack justify="flex-end" mt={2} spacing={2}>
            <Button size="xs" variant="ghost" onClick={onCancel}>Cancel</Button>
            <Button size="xs" variant="primary"
              isDisabled={!selected} isLoading={syncing} onClick={handleSync}>
              Sync
            </Button>
          </HStack>
        )}
      </Box>
    </Box>
  );
}

function SyncCandidate({ candidate, selected, onClick }) {
  const year   = candidate.releases?.find((r) => r.date)
    ? new Date(candidate.releases.find((r) => r.date).date).getFullYear()
    : null;
  const devPub = [candidate.developer, candidate.publisher].filter(Boolean).join(' | ');
  return (
    <Box p={2} borderRadius="md" borderWidth="1px"
      cursor={onClick ? 'pointer' : 'default'}
      borderColor={selected ? 'var(--color-accent)' : 'var(--color-border-subtle)'}
      bg={selected ? 'var(--color-accent-subtle)' : 'var(--color-bg-page)'}
      {...(onClick ? interactiveProps(onClick, { label: `Select ${candidate.title}` }) : {})}
      _hover={onClick ? { borderColor: 'var(--color-accent)' } : {}}
      transition="all 0.15s"
    >
      <HStack spacing={2} align="start">
        <Image loading="lazy" decoding="async" src={coverSrc(candidate.cover_url)} alt={candidate.title} onError={fallbackToGenericCover}
          w="32px" h="42px" objectFit="cover" borderRadius="sm" flexShrink={0} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', flex: 1, minWidth: 0 }}>
          <span style={{ fontSize: '0.75rem', fontWeight: 600, lineHeight: '1.3', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--color-text-primary)' }}>
            {candidate.title}
          </span>
          {(year || devPub) && (
            <span style={{ fontSize: '0.75rem', lineHeight: '1.3', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--color-text-muted)' }}>
              {[year, devPub].filter(Boolean).join(' · ')}
            </span>
          )}
          {candidate.releases?.length > 0 && (
            <span style={{ fontSize: '0.7rem', lineHeight: '1.4', color: 'var(--color-text-muted)' }}>
              {[...new Set(candidate.releases.map(r => r.platform).filter(Boolean))].join(' · ')}
           </span>
          )}
        </div>
      </HStack>
    </Box>
  );
}

function AttachmentRow({ att, apiBase, onDeleted }) {
  const toast = useToast();

  const handleDelete = async () => {
    try {
      await api.attachments.delete(att.id);
      onDeleted(att.id);
    } catch (err) {
      toast({ title: 'Cannot delete', description: err.message, status: 'error', duration: 4000 });
    }
  };

  return (
    <div style={{
      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      padding: '3px 6px',
      borderRadius: '4px',
      background: 'var(--color-bg-subtle)',
      border: '1px solid var(--color-border-subtle)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }}>
        <div style={{
          width: '20px', height: '20px', borderRadius: '3px', flexShrink: 0,
          overflow: 'hidden', background: 'var(--color-bg-page)',
          border: '1px solid var(--color-border-subtle)',
        }}>
          <img
            src={`${apiBase}${att.url}`}
            alt={att.original_name || att.filename}
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
        </div>
        <span style={{
          fontSize: '0.72rem', color: 'var(--color-text-primary)',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {att.original_name || att.filename}
        </span>
      </div>

      <HoldToDelete
        onDelete={handleDelete}
        size="xs"
        icon={<FiTrash2 size={10} />}
      />
    </div>
  );
}

// ── Add playthrough form ──────────────────────────────────────────────────────

function AddPlaythroughForm({ gameId, platforms, onAdded, onCancel }) {
  const toast = useToast();
  const [platform,       setPlatform]       = useState('');
  const [customPlatform, setCustomPlatform] = useState('');
  const [saving,         setSaving]         = useState(false);

  const handleAdd = async () => {
    const plat = platform === '__custom__' ? customPlatform.trim() : platform;
    if (!plat) {
      toast({ title: 'Platform is required', status: 'warning', duration: 2500 });
      return;
    }
    setSaving(true);
    try {
      const pt = await api.playthroughs.create(gameId, { platform: plat });
      onAdded(pt);

    } catch (err) {
      toast({ title: 'Error', description: err.message, status: 'error', duration: 3000 });
    } finally {
      setSaving(false);
    }
  };

  const selectStyle = {
    fontSize: '0.875rem', padding: '0.375rem 0.75rem',
    background: 'var(--color-bg-page)', border: '1px solid var(--color-border)',
    borderRadius: '6px', color: 'var(--color-text-primary)', width: '100%',
  };

  return (
    <Box p={3} borderWidth="1px" borderColor="var(--color-border-subtle)" borderRadius="md" bg="var(--color-bg-subtle)">
      <VStack spacing={2} align="stretch">
        <select value={platform} onChange={(e) => setPlatform(e.target.value)} style={selectStyle}>
          <option value="">Select platform…</option>
          {platforms.map((p) => <option key={p} value={p}>{p}</option>)}
          <option value="__custom__">Other…</option>
        </select>

        {platform === '__custom__' && (
          <input
            placeholder="Enter platform name"
            value={customPlatform}
            onChange={(e) => setCustomPlatform(e.target.value)}
            style={selectStyle}
          />
        )}

        <HStack justify="flex-end">
          <Button size="xs" variant="ghost" onClick={onCancel}>Cancel</Button>
          <Button size="xs" variant="primary" isLoading={saving} onClick={handleAdd}>
            Save
          </Button>
        </HStack>
      </VStack>
    </Box>

  );

}

// ── Main modal ────────────────────────────────────────────────────────────────

// ── Remark field ─────────────────────────────────────────────────────────────
// Markdown-rendered text with an edit icon on hover; click the icon to edit inline.
// `template` prefills the editor when the field is empty; saving it untouched keeps the field empty.
const WISHLIST_REMARKS_TEMPLATE = '- Platform: \n- JP version supports EN: ';

const remarkTextareaStyle = {
  width: '100%', resize: 'vertical', padding: '8px 10px',
  fontSize: '0.8rem', lineHeight: 1.6,
  background: 'var(--color-bg-page)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-sm)',
  color: 'var(--color-text-primary)',
};

const remarkMarkdownComponents = {
  a: ({ node, ...props }) => <a target="_blank" rel="noopener noreferrer" {...props} />,
};

function RemarkField({ label, value, placeholder, emptyText, template, onSave, mt }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft]     = useState(value);
  const [saving, setSaving]   = useState(false);

  const startEdit = () => { setDraft(value || template || ''); setEditing(true); };
  const cancel    = () => { setDraft(value); setEditing(false); };

  const save = async () => {
    setSaving(true);
    try {
      const unchangedTemplate = template && draft.trim() === template.trim();
      if (await onSave(unchangedTemplate ? '' : draft)) setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); cancel(); }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save();
  };

  return (
    <Box mt={mt} role="group">
      <HStack spacing={1} mb={2}>
        <Text fontSize="sm" fontWeight="600" color="var(--color-text-secondary)">
          {label}
        </Text>
        {!editing && (
          <Tooltip label={`Edit ${label.toLowerCase()}`} hasArrow placement="top" openDelay={400}>
            <IconButton size="xs" variant="ghost" aria-label={`Edit ${label.toLowerCase()}`}
              icon={<FiEdit2 size={11} />}
              color="var(--color-text-muted)" _hover={{ color: 'var(--color-text-primary)' }}
              minWidth="18px" height="18px"
              opacity={0} _groupHover={{ opacity: 1 }} _focusVisible={{ opacity: 1 }}
              sx={{ '@media (hover: none)': { opacity: 1 } }}
              onClick={startEdit}
            />
          </Tooltip>
        )}
      </HStack>
      {editing ? (
        <>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            rows={3}
            autoFocus
            onFocus={(e) => {
              // With a fresh template, put the caret after the first label
              if (template && draft === template) {
                const pos = template.indexOf('\n');
                e.target.setSelectionRange(pos, pos);
              }
            }}
            style={remarkTextareaStyle}
          />
          <HStack justify="flex-end" mt={2} spacing={1}>
            <Button size="xs" variant="ghost" onClick={cancel}>
              Cancel
            </Button>
            <Button size="xs" variant="primary" isLoading={saving} onClick={save}>
              Save
            </Button>
          </HStack>
        </>
      ) : value ? (
        <Box className="notes-preview-content remark-md" fontSize="0.8rem" lineHeight={1.6} color="var(--color-text-primary)" wordBreak="break-word">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={remarkMarkdownComponents}>{value}</ReactMarkdown>
        </Box>
      ) : (
        <Text fontSize="0.8rem" color="var(--color-text-muted)" fontStyle="italic">
          {emptyText}
        </Text>
      )}
    </Box>
  );
}

export default function GameDetailModal({ game, isOpen, onClose, onUpdated, onDeleted }) {
  const toast  = useToast();
  const router = useRouter();
  const { isFocused, setFocus, clearFocus } = useFocus();
  const focusBtnRef  = useRef(null);
  const addPtBtnRef  = useRef(null);


  const [listStatus,      setListStatus]      = useState(game?.tag ?? null);
  const [playthroughs,    setPlaythroughs]    = useState(game?.playthroughs || []);
  const [deleting,        setDeleting]        = useState(false);
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const [releasesExpanded, setReleasesExpanded] = useState(false);
  const [attachmentsExpanded, setAttachmentsExpanded] = useState(false);
  const [attachments,         setAttachments]         = useState(null); // null = not yet fetched
  const [apiBase,             setApiBase]             = useState('');
  const [showAddPT,       setShowAddPT]       = useState(false);
  const [showSync,        setShowSync]        = useState(false);
  const [editingTitle,    setEditingTitle]    = useState(false);
  const [titleDraft,      setTitleDraft]      = useState('');
  const [savingTitle,     setSavingTitle]     = useState(false);
  const [localTitle,      setLocalTitle]      = useState(game?.title || '');
  const [platforms,       setPlatforms]       = useState(DEFAULT_PLATFORMS);
  const [hasIgdbCredentials, setHasIgdbCredentials] = useState(false);
  const [localRating,           setLocalRating]           = useState(game?.rating             ?? null);
  const [localAggregatedRating, setLocalAggregatedRating] = useState(game?.aggregated_rating  ?? null);
  const [remarksDraft,          setRemarksDraft]          = useState(game?.remarks             || '');
  const [wishlistRemarksDraft,  setWishlistRemarksDraft]  = useState(game?.wishlist_remarks    || '');

  useEffect(() => {
    if (game) {
      setListStatus(game.tag ?? null);
      setPlaythroughs(game.playthroughs || []);
      setSummaryExpanded(false);
      setReleasesExpanded(false);
      setAttachmentsExpanded(false);
      setAttachments(null);
      setShowAddPT(false);
      setShowSync(false);
      setEditingTitle(false);
      setTitleDraft('');
      setLocalTitle(game.title || '');
      setLocalRating(game.rating ?? null);
      setLocalAggregatedRating(game.aggregated_rating ?? null);
      setRemarksDraft(game.remarks || '');
      setWishlistRemarksDraft(game.wishlist_remarks || '');
    }
  }, [game]);

  useEffect(() => {
    if (!isOpen) return;
    api.igdb.getCredentials().then((creds) => {
      const hasCreds = !!creds.igdb_client_id && !!creds.igdb_client_secret;
      setHasIgdbCredentials(hasCreds);
      if (hasCreds && game?.igdb_id && game?.rating == null && game?.aggregated_rating == null) {
        api.games.fetchRatings(game.id)
          .then(({ rating, aggregated_rating }) => {
            setLocalRating(rating);
            setLocalAggregatedRating(aggregated_rating);
            onUpdated?.();
          })
          .catch(() => {});
      }
    }).catch(() => setHasIgdbCredentials(false));
    getApiBase().then(setApiBase).catch(() => {});
  }, [isOpen]);

  // Focus the relevant header button after the modal animation settles
  useEffect(() => {
    if (!isOpen) return;
    const t = setTimeout(() => {
      const hasNoPlaythroughs = !playthroughs || playthroughs.length === 0;
      const focused = game && isFocused(game.id);
      if (hasNoPlaythroughs && !focused) {
        addPtBtnRef.current?.focus();
      } else {
        focusBtnRef.current?.focus();
      }
    }, 150);
    return () => clearTimeout(t);
  }, [isOpen]);

  // Load user's configured platform list
  useEffect(() => {
    api.settings.get('platforms').then((val) => {
      if (Array.isArray(val) && val.length > 0) setPlatforms(val);
    }).catch(() => {});
  }, []);

  if (!game) return null;

  const handleTagChange = async (val) => {
    const newTag = listStatus === val ? null : val;
    setListStatus(newTag);
    try {
      await api.games.updateTag(game.id, newTag);
      onUpdated?.();
    } catch {
      toast({ title: 'Error updating tag', status: 'error', duration: 3000 });
      setListStatus(game.tag ?? null);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await api.games.delete(game.id);
      toast({ title: `"${game.title}" deleted`, status: 'success', duration: 2500 });
      onDeleted?.();
      onClose();
    } catch (err) {
      toast({ title: 'Error', description: err.message, status: 'error', duration: 4000 });
    } finally {
      setDeleting(false);
    }
  };

  const handleTitleSave = async () => {
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === game.title) { setEditingTitle(false); return; }
    setSavingTitle(true);
    try {
      await api.games.update(game.id, {
        title:        trimmed,
        cover_url:    game.cover_url,
        summary:      game.summary,
        genres:       game.genres,
        series:       game.series,
        developer:    game.developer,
        publisher:    game.publisher,
        time_to_beat: game.time_to_beat,
        releases:     game.releases,
        tag:          game.tag,
      });
      setLocalTitle(trimmed);
      toast({ title: 'Title updated', status: 'success', duration: 2000 });
      onUpdated?.();
      setEditingTitle(false);
    } catch (err) {
      toast({ title: 'Failed to update title', description: err.message, status: 'error', duration: 3000 });
    } finally {
      setSavingTitle(false);
    }
  };

  // Both fields share one endpoint; send the edited one plus the other's saved value
  const handleRemarksSave = async (changes) => {
    const next = { remarks: remarksDraft, wishlist_remarks: wishlistRemarksDraft, ...changes };
    try {
      await api.games.updateRemarks(game.id, {
        remarks:          next.remarks          || null,
        wishlist_remarks: next.wishlist_remarks || null,
      });
      setRemarksDraft(next.remarks);
      setWishlistRemarksDraft(next.wishlist_remarks);
      toast({ title: 'Remarks saved', status: 'success', duration: 2000 });
      onUpdated?.();
      return true;
    } catch (err) {
      toast({ title: 'Failed to save remarks', description: err.message, status: 'error', duration: 3000 });
      return false;
    }
  };

  const releases         = game.releases || [];
  const firstReleaseYear = releases.find((r) => r.date)?.date
    ? new Date(releases.find((r) => r.date).date).getFullYear()
    : null;
  const devPub = [game.developer, game.publisher].filter(Boolean).join(' | ');

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="2xl" isCentered scrollBehavior="inside">
      <ModalOverlay />
      <ModalContent
        // dvh tracks iOS Safari's visible area (vh includes the space under its
        // bottom toolbar, which clipped the footer); vh stays as the fallback.
        sx={{ maxHeight: '90vh', '@supports (height: 100dvh)': { maxHeight: '90dvh' } }}
      >
        {/* Header */}
        <ModalHeader pr={12}>
        <Flex align={{ base: 'stretch', md: 'center' }} direction={{ base: 'column', md: 'row' }}
          gap={2} minW={0}>
          {editingTitle ? (
            <HStack flex={1} minW={0} spacing={1}>
              <input
                autoFocus
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleTitleSave();
                  if (e.key === 'Escape') setEditingTitle(false);
                }}
                style={{
                  flex: 1, minWidth: 0,
                  fontSize: 'inherit', fontWeight: 'inherit',
                  background: 'var(--color-bg-page)',
                  border: '1px solid var(--color-accent)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '2px 8px',
                  color: 'var(--color-text-primary)',
                }}
              />
              <Button size="xs" variant="primary"
                isLoading={savingTitle} onClick={handleTitleSave} flexShrink={0}>
                Save
              </Button>
              <Button size="xs" variant="ghost" flexShrink={0}
                onClick={() => setEditingTitle(false)}>
                Cancel
              </Button>
            </HStack>
          ) : (
            <HStack flex={1} minW={0} spacing={1}>
              <Text noOfLines={{ base: 2, md: 1 }} flex={1} minW={0}>{localTitle}</Text>
              {(() => {
                const derivedStatus = playthroughs.some(pt => pt.status === 'playing') ? 'playing'
                  : playthroughs.some(pt => pt.status === 'pend') ? 'pend'
                  : null;
                if (!derivedStatus) return null;
                const isPlaying = derivedStatus === 'playing';
                const st = PT_STATUS_STYLE[derivedStatus] || PT_STATUS_STYLE.pend;
                return (
                  <Tooltip label="Derived from playthrough status" hasArrow placement="bottom" openDelay={300}>
                    <span style={{
                      display: 'inline-block', flexShrink: 0,
                      fontSize: '9px', fontWeight: 700, letterSpacing: '0.1em',
                      textTransform: 'uppercase',
                      padding: '2px 7px', borderRadius: 'var(--radius-xs)',
                      background: st.background,
                      color: st.color,
                      border: `1px solid ${st.border}`,
                      cursor: 'default',
                    }}>
                      {isPlaying ? 'Playing' : 'Pended'}
                    </span>
                  </Tooltip>
                );
              })()}
              <Tooltip label="Edit title" hasArrow placement="top" openDelay={400}>
                <IconButton
                  size="xs" variant="ghost" aria-label="Edit title"
                  icon={<FiEdit2 size={12} />}
                  color="var(--color-text-muted)" _hover={{ color: 'var(--color-text-primary)' }}
                  flexShrink={0}
                  onClick={() => { setTitleDraft(localTitle); setEditingTitle(true); }}
                />
              </Tooltip>
            </HStack>
          )}
          {!editingTitle && (
            <div style={{ display: 'flex', gap: '4px', flexShrink: 0, alignItems: 'center' }}>
              {Object.entries(TAG_CONFIG).filter(([key]) => key !== 'playing').map(([key, cfg]) => (
                <Tooltip key={key} label={listStatus === key ? `Remove ${cfg.label}` : cfg.label} hasArrow placement="bottom" openDelay={300}>
                  <button
                    type="button"
                    aria-label={listStatus === key ? `Remove ${cfg.label}` : cfg.label}
                    aria-pressed={listStatus === key}
                    onClick={() => handleTagChange(key)}
                    style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      width: '28px', height: '28px', borderRadius: 'var(--radius-sm)',
                      border: `1px solid ${listStatus === key ? cfg.border : 'var(--color-border)'}`,
                      background: listStatus === key ? cfg.bg : 'transparent',
                      color: listStatus === key ? cfg.color : 'var(--color-text-muted)',
                      cursor: 'pointer', transition: 'all 0.15s',
                    }}
                  >
                    <cfg.Icon />
                  </button>
                </Tooltip>
              ))}
              {/* In Focus toggle */}
              {(() => {
                const focused = isFocused(game.id);
                const hasPts  = playthroughs.length > 0;
                const label   = focused ? 'Remove from Focus' : hasPts ? 'Set In Focus' : 'Add a playthrough to set In Focus';
                const handleFocusClick = async () => {
                  if (focused) { await clearFocus(); return; }
                  if (!hasPts) return;
                  const pt = playthroughs.find(p => p.status === 'playing')
                    ?? playthroughs.find(p => p.status === 'pend')
                    ?? playthroughs[0];
                  await setFocus({ gameId: String(game.id), ptId: String(pt.id), gameTitle: localTitle, coverUrl: game.cover_url ?? null });
                };
                return (
                  <Tooltip label={label} hasArrow placement="bottom" openDelay={0}>
                    <button
                      type="button"
                      ref={focusBtnRef}
                      aria-label={label}
                      aria-pressed={focused}
                      onClick={handleFocusClick}
                      disabled={!hasPts && !focused}
                      style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        width: '28px', height: '28px', borderRadius: 'var(--radius-sm)',
                        border: `1px solid ${focused ? 'var(--color-gold)' : 'var(--color-border)'}`,
                        background: focused ? 'var(--color-gold-subtle)' : 'transparent',
                        color: focused ? 'var(--color-gold)' : 'var(--color-text-muted)',
                        cursor: (!hasPts && !focused) ? 'default' : 'pointer',
                        opacity: (!hasPts && !focused) ? 0.4 : 1,
                        transition: 'all 0.15s',
                      }}
                    >
                      <FiTarget size={13} />
                    </button>
                  </Tooltip>
                );
              })()}
            </div>
          )}
        </Flex>
        </ModalHeader>
        <ModalCloseButton />

        <ModalBody py={4} overflowY="auto">
          <VStack spacing={4} align="stretch">
            {/* Cover + core info + synopsis */}
            <HStack spacing={4} align="stretch">
              <Image loading="lazy" decoding="async" src={coverSrc(game.cover_url)} alt={game.title} onError={fallbackToGenericCover} borderRadius="md"
                w="180px" h="240px" objectFit="cover" flexShrink={0} />
              <VStack align="start" spacing={1} flex={1} minW={0} h="240px">
                <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
                  {firstReleaseYear && <span style={info()}>{firstReleaseYear}</span>}
                  {game.time_to_beat && (
                    <span style={{ ...info(), display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <FiClock size={11} /> Estimated Completion: ~{game.time_to_beat}h
                    </span>
                  )}
                </div>
                {devPub           && <span style={info()}>{devPub}</span>}
                {game.genres?.length > 0 && <span style={info()}>{game.genres.join(', ')}</span>}
                {game.series      && <span style={info()}>Series: {game.series}</span>}
                {(localAggregatedRating != null || localRating != null) && (
                  <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                    {localAggregatedRating != null && (
                      <RatingBadge score={localAggregatedRating} label="Critics" />
                    )}
                    {localRating != null && (
                      <RatingBadge score={localRating} label="Users" />
                    )}
                  </div>
                )}

                {/* Synopsis — fills remaining height */}
                {game.summary && (
                  <Box flex={1} overflowY="auto" mt={1} pr={1} w="100%" minH={0}
                    sx={{ '&::-webkit-scrollbar': { width: '4px' }, '&::-webkit-scrollbar-thumb': { background: 'var(--color-border)' } }}>
                    <Text fontSize="xs" color="var(--color-text-secondary)" lineHeight="1.6" m={0}>
                      {game.summary}
                    </Text>
                  </Box>
                )}
              </VStack>
            </HStack>
            {/* Releases */}
            {releases.length > 0 && (
            <Box>
              <button
                type="button"
                aria-expanded={releasesExpanded}
                onClick={() => setReleasesExpanded((v) => !v)}
                style={{
                  display: 'flex', alignItems: 'center', gap: '4px',
                  fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase',
                  letterSpacing: '0.05em', color: 'var(--color-text-secondary)',
                  background: 'none', border: 'none', cursor: 'pointer',
                  marginBottom: releasesExpanded ? '6px' : 0,
                }}
                >
                {releasesExpanded ? <FiChevronDown size={13} /> : <FiChevronRight size={13} />}
                Releases
              </button>
              {releasesExpanded && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  {releases.map((r, i) => (
                    <div key={i} style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={info()}>{r.platform || '—'}</span>
                      <span style={info()}>{r.human || r.date || '—'}</span>
                    </div>
                  ))}
                </div>
              )}
            </Box>
            )}

            {showSync && (
            <SyncPanel
              game={{ ...game, title: localTitle }}
                onSynced={() => { setShowSync(false); onUpdated?.(); }}
                onCancel={() => setShowSync(false)}
              />
            )}

            <Divider borderColor="var(--color-border-subtle)" />

            {/* Playthroughs */}
            <Box>
              <HStack justify="space-between" mb={2}>
                <Text fontSize="sm" fontWeight="600" color="var(--color-text-secondary)">Playthroughs</Text>
                <Tooltip label="Add playthrough" hasArrow placement="top" openDelay={0}>
                  <Button ref={addPtBtnRef} size="xs" leftIcon={<FiPlus size={12} />} variant="ghost"
                    onClick={() => setShowAddPT((v) => !v)}>
                    Add
                  </Button>
                </Tooltip>
              </HStack>

              {showAddPT && (
                <Box mb={2}>
                  <AddPlaythroughForm
                    gameId={game.id}
                    platforms={platforms}
                    onAdded={(pt) => { setPlaythroughs((prev) => [...prev, pt]); setShowAddPT(false); onUpdated?.(); }}
                    onCancel={() => setShowAddPT(false)}
                  />
                </Box>
              )}

              {playthroughs.length === 0 && !showAddPT && (
                <Text fontSize="xs" color="var(--color-text-muted)" fontStyle="italic">
                  No playthroughs yet. Add one to start tracking sessions.
                </Text>
              )}

              {playthroughs.map((pt, i) => (
                <PlaythroughRow
                  key={pt.id} pt={pt} allPlaythroughs={playthroughs} gameId={game.id}
                  updateSessions={change => setPlaythroughs(prev => prev.map(row =>
                    row.id === pt.id ? { ...row, sessions: change(row.sessions || []) } : row
                  ))}
                  onUpdated={() => onUpdated?.()}
                  onDeleted={(ptId) => { setPlaythroughs((prev) => prev.filter((p) => p.id !== ptId)); onUpdated?.(); }}
                />
              ))}
            </Box>

            {/* ── Remarks ───────────────────────────────────────────────── */}
            <Divider borderColor="var(--color-border-subtle)" />
            <Box>
              <RemarkField
                label="Remarks"
                value={remarksDraft}
                placeholder="Add your notes or thoughts about this game…"
                emptyText="No remarks yet."
                onSave={(v) => handleRemarksSave({ remarks: v })}
              />
              {listStatus === 'wishlist' && (
                <RemarkField
                  mt={3}
                  label="Wishlist Remarks"
                  value={wishlistRemarksDraft}
                  placeholder="On which platform you want to play this game? Does the JP version supports English?"
                  template={WISHLIST_REMARKS_TEMPLATE}
                  emptyText="No wishlist remarks yet."
                  onSave={(v) => handleRemarksSave({ wishlist_remarks: v })}
                />
              )}
            </Box>

            {/* ── Attachments ───────────────────────────────────────────── */}
            <Divider borderColor="var(--color-border-subtle)" />
            <Box>
              {/* Collapsible header — same style as Releases */}
              <button
                onClick={async () => {
                  const next = !attachmentsExpanded;
                  setAttachmentsExpanded(next);
                  // Lazy-load on first expand
                  if (next && attachments === null) {
                    try {
                      const data = await api.attachments.list(game.id);
                      setAttachments(data);
                    } catch (err) {
                      toast({ title: 'Failed to load attachments', description: err.message, status: 'error', duration: 3000 });
                      setAttachments([]);
                    }
                  }
                }}
                style={{
                  display: 'flex', alignItems: 'center', gap: '4px',
                  fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase',
                  letterSpacing: '0.05em', color: 'var(--color-text-secondary)',
                  background: 'none', border: 'none', cursor: 'pointer',
                  marginBottom: attachmentsExpanded ? '8px' : 0,
                  width: '100%', textAlign: 'left',
                }}
              >
                {attachmentsExpanded
                  ? <FiChevronDown size={13} />
                  : <FiChevronRight size={13} />}
                <FiPaperclip size={11} style={{ marginLeft: '2px' }} />
                <span style={{ marginLeft: '4px' }}>Attachments</span>
                {attachments !== null && (
                  <span style={{
                    fontWeight: 400, textTransform: 'none',
                    marginLeft: '4px', color: 'var(--color-text-muted)',
                  }}>
                    ({attachments.length})
                  </span>
                )}
              </button>

              {attachmentsExpanded && (
                <Box>
                  {/* Loading */}
                  {attachments === null && <Loading compact py={4} />}

                  {/* Empty */}
                  {attachments !== null && attachments.length === 0 && (
                    <Text fontSize="xs" color="var(--color-text-muted)" fontStyle="italic">
                      No attachments yet. Upload images in Notes or Maps to see them here.
                    </Text>
                  )}

                  {/* Lists */}
                  {attachments !== null && attachments.length > 0 && (
                    <VStack spacing={3} align="stretch">
                      {/* Notes Images */}
                      {attachments.filter(a => a.set_type === 'notes').length > 0 && (
                        <Box>
                          <Text fontSize="xs" fontWeight={600} textTransform="uppercase"
                            letterSpacing="0.05em" mb={1.5}
                            style={{ color: 'var(--color-text-muted)' }}>
                            Notes Images
                          </Text>
                          <VStack spacing={1} align="stretch">
                            {attachments
                              .filter(a => a.set_type === 'notes')
                              .map(att => (
                                <AttachmentRow
                                  key={att.id}
                                  att={att}
                                  apiBase={apiBase}
                                  onDeleted={(id) => setAttachments(prev => prev.filter(a => a.id !== id))}
                                />
                              ))}
                          </VStack>
                        </Box>
                      )}

                      {/* Map Images */}
                      {attachments.filter(a => a.set_type === 'maps').length > 0 && (
                        <Box>
                          <Text fontSize="xs" fontWeight={600} textTransform="uppercase"
                            letterSpacing="0.05em" mb={1.5}
                            style={{ color: 'var(--color-text-muted)' }}>
                            Map Images
                          </Text>
                          <VStack spacing={1} align="stretch">
                            {attachments
                              .filter(a => a.set_type === 'maps')
                              .map(att => (
                                <AttachmentRow
                                  key={att.id}
                                  att={att}
                                  apiBase={apiBase}
                                  onDeleted={(id) => setAttachments(prev => prev.filter(a => a.id !== id))}
                                />
                              ))}
                          </VStack>
                        </Box>
                      )}
                    </VStack>
                  )}
                </Box>
              )}
            </Box>
          </VStack>
        </ModalBody>
        <ModalFooter pb="calc(var(--chakra-space-4) + env(safe-area-inset-bottom, 0px))">
          <HStack justify="space-between" w="full">
            <HStack spacing={2}>
              <HoldToDelete onDelete={handleDelete} />
              {!showSync && (
                <Tooltip
                  label="Set IGDB credentials in Settings to use Sync"
                  isDisabled={hasIgdbCredentials}
                  hasArrow
                  placement="top"
                  openDelay={300}
                >
                <Button size="sm" variant="ghost" leftIcon={<FiRefreshCw size={13} />}
                  isDisabled={!hasIgdbCredentials}
                  onClick={() => setShowSync(true)}>
                  Sync
                </Button>
                </Tooltip>
              )}
            </HStack>
            <Button size="sm" variant="ghost" onClick={onClose}>
              Close
            </Button>
          </HStack>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
