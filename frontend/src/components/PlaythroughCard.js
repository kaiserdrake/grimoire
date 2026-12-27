'use client';

import { useState } from 'react';
import { Box, Button, HStack, IconButton, Tooltip, useToast, useBreakpointValue } from '@chakra-ui/react';
import { FiFileText, FiMap, FiTrash2, FiEdit2, FiChevronRight, FiChevronDown } from 'react-icons/fi';
import { useRouter } from 'next/navigation';
import { api } from '@/utils/api';
import { interactiveProps } from '@/utils/a11y.mjs';
import { ptDisplayLabel } from '@/utils/playthroughs';
import { derivePlaythroughStatus, ptSummaryLine } from '@/utils/sessions.mjs';
import { StatusBadge, SessionRow, AddSessionRow } from '@/components/SessionRows';
import RatingPopover from '@/components/RatingPopover';
import EmptyState from '@/components/EmptyState';
import HoldToDelete from '@/components/HoldToDelete';

const info = (color = 'var(--color-text-muted)') => ({
  margin: 0, fontSize: '0.75rem', lineHeight: '1.4', color,
});

// One playthrough, collapsible: label, sessions, rating, links and delete. Used by the
// game detail modal and the Playthrough page.
export default function PlaythroughCard({ pt, allPlaythroughs, gameId, onUpdated, onDeleted, updateSessions, defaultOpen }) {
  const toast  = useToast();
  const router = useRouter();
  // Bigger touch targets on phones, kept on the same row as the label.
  const isMobile = useBreakpointValue({ base: true, md: false }, { ssr: false });
  const [open, setOpen] = useState(defaultOpen ?? (pt.status === 'playing' || pt.status === 'pend'));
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
      {open && sessions.length === 0 && !addingSession && (
        <Box borderTopWidth="1px" borderColor="var(--color-border-subtle)">
          <EmptyState compact py={3} title="No sessions yet." />
        </Box>
      )}
      {open && (sessions.length > 0 || addingSession) && (
        <Box borderTopWidth="1px" borderColor="var(--color-border-subtle)" overflowX="auto">
          <table className="session-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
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
