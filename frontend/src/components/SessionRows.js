'use client';

import { useEffect, useState } from 'react';
import { Box, Button, HStack, IconButton, Tooltip, useToast } from '@chakra-ui/react';
import { FiEdit2, FiPlusCircle, FiTrash2 } from 'react-icons/fi';
import { PT_STATUS_LABELS, PT_STATUS_STYLE } from '@/constants/playthroughs';
import { fmtDate, sessionDays } from '@/utils/sessions.mjs';
import { api } from '@/utils/api';
import HoldToDelete from './HoldToDelete';
import { useIsMobile } from './useIsMobile';

const info = (color = 'var(--color-text-muted)') => ({
  margin: 0, fontSize: '0.75rem', lineHeight: '1.4', color,
});

const ratingColor = (score) => {
  if (score >= 75) return 'var(--color-success)';
  if (score >= 50) return 'var(--color-warning)';
  return 'var(--color-danger)';
};

export function RatingBadge({ score, label }) {
  const bg = ratingColor(score);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px' }}>
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontWeight: 800, fontSize: '0.95rem', color: bg, letterSpacing: '-0.5px',
      }}>
        {Math.round(score)}
      </div>
      <span style={{
        fontSize: '0.58rem', fontWeight: 700, textTransform: 'uppercase',
        letterSpacing: '0.07em', color: 'var(--color-text-muted)',
      }}>
        {label}
      </span>
    </div>
  );
}

const inputStyle = {
  fontSize: '0.75rem', padding: '2px 6px',
  background: 'var(--color-bg-page)', border: '1px solid var(--color-border)',
  borderRadius: '4px', color: 'var(--color-text-primary)',
};

// ── Status badge ──────────────────────────────────────────────────────────────

export function StatusBadge({ status }) {
  const st = PT_STATUS_STYLE[status] || PT_STATUS_STYLE.pend;
  return (
    <Box
      px={1.5} py={0.5} borderRadius="sm" fontSize="0.65rem" fontWeight="600" display="inline-block"
      style={{ background: st.background, color: st.color }}
    >
      {PT_STATUS_LABELS[status]}
    </Box>
  );
}

// Phones: the edit/add form as a stacked grid instead of table columns.
function StackedSessionForm({ startDate, setStartDate, endDate, setEndDate, status, setStatus, actions }) {
  return (
    <tr style={{ background: 'var(--color-bg-subtle)', borderBottom: '1px solid var(--color-border-subtle)' }}>
      <td colSpan={6} style={{ padding: '8px' }}>
        <div className="session-form">
          <label>Start
            <input type="date" style={inputStyle} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </label>
          <label>End
            <input type="date" style={inputStyle} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </label>
          <label className="wide">Status
            <select style={inputStyle} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="playing">Playing</option>
              <option value="pend">Pended</option>
              <option value="completed">Completed</option>
              <option value="dropped">Dropped</option>
            </select>
          </label>
        </div>
        {actions}
      </td>
    </tr>
  );
}

// ── Session row ───────────────────────────────────────────────────────────────

export function SessionRow({ session, index, ptId, onUpdated, onDeleted }) {
  const toast = useToast();
  const isMobile = useIsMobile();
  const [editing,   setEditing]   = useState(false);
  const [startDate, setStartDate] = useState(session.start_date?.slice(0, 10) || '');
  const [endDate,   setEndDate]   = useState(session.end_date?.slice(0, 10) || '');
  const [status,    setStatus]    = useState(session.status);
  const [saving,    setSaving]    = useState(false);

  useEffect(() => {
    if (!editing) {
      setStartDate(session.start_date?.slice(0, 10) || '');
      setEndDate(session.end_date?.slice(0, 10) || '');
      setStatus(session.status);
    }
  }, [session.start_date, session.end_date, session.status, editing]);

  const days    = sessionDays(session);

  const ongoing = !session.end_date;

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await api.sessions.update(ptId, session.id, {
        start_date: startDate,
        end_date:   endDate || null,
        status,
      });

      onUpdated(updated);
      setEditing(false);
    } catch (err) {
      toast({ title: 'Error saving session', description: err.message, status: 'error', duration: 3000 });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    try {
      await api.sessions.delete(ptId, session.id);
      onDeleted(session.id);
    } catch (err) {
      toast({ title: 'Error deleting session', description: err.message, status: 'error', duration: 3000 });
    }
  };

  const handleAddToday = async () => {
    const today = new Date().toISOString().slice(0, 10);
    setSaving(true);
    try {
      const updated = await api.sessions.update(ptId, session.id, { end_date: today });
      onUpdated(updated);
    } catch (err) {
      toast({ title: 'Error updating session', description: err.message, status: 'error', duration: 3000 });
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    const actions = (
      <HStack justify="space-between">
        <HoldToDelete onDelete={handleDelete} size="xs" icon={<FiTrash2 size={11} />} />
        <HStack spacing={2}>
          <Button size="xs" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
          <Button size="xs" variant="primary" isLoading={saving} onClick={handleSave}>Save</Button>
        </HStack>
      </HStack>
    );
    if (isMobile) {
      return (
        <StackedSessionForm startDate={startDate} setStartDate={setStartDate} endDate={endDate} setEndDate={setEndDate}
          status={status} setStatus={setStatus} actions={actions} />
      );
    }
    return (
      <>
        <tr style={{ background: 'var(--color-bg-subtle)', borderBottom: '1px solid var(--color-border-subtle)' }}>
          <td style={{ ...info(), padding: '6px 8px', width: '28px' }}>{index + 1}</td>
          <td style={{ padding: '6px 8px' }}>
            <input type="date" style={{ ...inputStyle, width: '130px' }} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </td>
          <td style={{ padding: '6px 8px' }}>
            <input type="date" style={{ ...inputStyle, width: '130px' }} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </td>
          <td style={{ padding: '6px 8px' }}>
            <select value={status} onChange={(e) => setStatus(e.target.value)} style={{ ...inputStyle, width: '110px' }}>
              <option value="playing">Playing</option>
              <option value="pend">Pended</option>
              <option value="completed">Completed</option>
              <option value="dropped">Dropped</option>
            </select>
          </td>
          <td style={{ ...info(), padding: '6px 8px', textAlign: 'right' }}>—</td>
          <td style={{ padding: '6px 8px' }} />
        </tr>
        {/* Buttons on their own row — Delete left, Cancel/Save right */}
        <tr style={{ background: 'var(--color-bg-subtle)', borderBottom: '1px solid var(--color-border-subtle)' }}>
          <td colSpan={6} style={{ padding: '4px 8px 8px' }}>
            {actions}
          </td>
        </tr>
      </>
    );
  }

  return (
    <tr style={{ borderBottom: '1px solid var(--color-border-subtle)' }}>
      <td style={{ ...info(), padding: '6px 8px', width: '28px' }}>{index + 1}</td>
      <td style={{ padding: '6px 8px' }}>
        <span style={info()}>{fmtDate(session.start_date)}</span>
      </td>
      <td style={{ padding: '6px 8px' }}>
        {ongoing
          ? <HStack spacing={1}><Box w="6px" h="6px" borderRadius="full" bg="var(--color-accent)" /><span style={info('var(--color-accent)')}>ongoing</span></HStack>
          : <span style={info()}>{fmtDate(session.end_date)}</span>
        }
      </td>
      <td style={{ padding: '6px 8px' }}><StatusBadge status={session.status} /></td>
      <td style={{ ...info(), padding: '6px 8px', textAlign: 'right', color: ongoing ? 'var(--color-accent)' : undefined }}>
        {ongoing ? `+${days}` : days}
      </td>
      <td style={{ padding: '6px 8px', textAlign: 'right' }}>
        <HStack spacing={1} justify="flex-end">
          <Tooltip label="Edit" hasArrow placement="top" openDelay={400}>
            <IconButton size="xs" variant="ghost" aria-label="Edit session" icon={<FiEdit2 size={11} />}
              color="var(--color-text-muted)" _hover={{ color: 'var(--color-text-primary)' }}
              onClick={() => setEditing(true)} />
          </Tooltip>
          {session.status === 'playing' && (
          <Tooltip label="Set end to today" hasArrow placement="top" openDelay={400}>
            <IconButton size="xs" variant="ghost" aria-label="Set end date to today" icon={<FiPlusCircle size={12} />}
              color="var(--color-text-muted)" _hover={{ color: 'var(--color-accent)' }}
              isLoading={saving} onClick={handleAddToday} />
          </Tooltip>
          )}
    </HStack>
    </td>
    </tr>
  );
}

// ── Add session row ───────────────────────────────────────────────────────────

// The add-session form. Opened from the playthrough footer's "+ Add session".
export function AddSessionRow({ ptId, onAdded, onClose }) {
  const toast = useToast();
  const isMobile = useIsMobile();
  const [startDate, setStartDate] = useState('');
  const [endDate,   setEndDate]   = useState('');
  const [status,    setStatus]    = useState('playing');
  const [saving,    setSaving]    = useState(false);

  const handleAdd = async () => {
    if (!startDate) {
      toast({ title: 'Start date is required', status: 'warning', duration: 2500 });
      return;
    }
    setSaving(true);
    try {
      const session = await api.sessions.create(ptId, {
        start_date: startDate,
        end_date:   endDate || null,
        status,

      });
      onAdded(session);
      onClose();
    } catch (err) {
      toast({ title: 'Error adding session', description: err.message, status: 'error', duration: 3000 });
    } finally {
      setSaving(false);
    }
  };

  const actions = (
    <HStack spacing={2}>
      <Button size="xs" variant="ghost" onClick={onClose}>Cancel</Button>
      <Button size="xs" variant="primary" isLoading={saving} onClick={handleAdd}>Add</Button>
    </HStack>
  );

  if (isMobile) {
    return (
      <StackedSessionForm startDate={startDate} setStartDate={setStartDate} endDate={endDate} setEndDate={setEndDate}
        status={status} setStatus={setStatus} actions={actions} />
    );
  }

  // Open state: inputs on first row, buttons on second row
  return (
    <>
      <tr style={{ background: 'var(--color-bg-subtle)', borderBottom: '1px solid var(--color-border-subtle)' }}>

        <td style={{ ...info(), padding: '6px 8px', width: '28px' }}>—</td>
        <td style={{ padding: '6px 8px' }}>
          <input type="date" style={{ ...inputStyle, width: '130px' }} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </td>
        <td style={{ padding: '6px 8px' }}>
          <input type="date" style={{ ...inputStyle, width: '130px' }} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </td>
        <td style={{ padding: '6px 8px' }}>
          <select value={status} onChange={(e) => setStatus(e.target.value)} style={{ ...inputStyle, width: '110px' }}>
            <option value="playing">Playing</option>
            <option value="pend">Pended</option>
            <option value="completed">Completed</option>
            <option value="dropped">Dropped</option>
          </select>
        </td>
        <td /><td />
      </tr>
      <tr style={{ background: 'var(--color-bg-subtle)', borderBottom: '1px solid var(--color-border-subtle)' }}>
        <td colSpan={6} style={{ padding: '4px 8px 8px' }}>
          {actions}
        </td>
      </tr>
    </>
  );
}
