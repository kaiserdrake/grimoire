export function fmtDate(dateStr) {
  if (!dateStr) return '—';

  return new Date(dateStr).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function sessionDays(session) {
  const start = new Date(session.start_date);
  const end   = session.end_date ? new Date(session.end_date) : new Date();
  return Math.max(0, Math.round((end - start) / 86400000));
}

export function ptTotalDays(pt) {
  return (pt.sessions || []).reduce((sum, s) => sum + sessionDays(s), 0);
}

export function ptSummaryLine(pt) {
  const sessions = pt.sessions || [];
  const total    = ptTotalDays(pt);
  const ongoing  = sessions.some((s) => !s.end_date);
  const count    = sessions.length;
  const parts    = [];
  if (count > 0) parts.push(`${count} session${count !== 1 ? 's' : ''}`);
  if (total > 0) parts.push(`${total}d${ongoing ? ' + ongoing' : ''}`);
  else if (ongoing) parts.push('ongoing');
  return parts.join(' · ');
}

// Mirror the backend's rule: playthrough status = status of latest session by start_date desc
export function derivePlaythroughStatus(sessions, fallback) {
  if (!sessions || sessions.length === 0) return fallback;
  const sorted = [...sessions].sort((a, b) => {
    const d = new Date(b.start_date) - new Date(a.start_date);
    return d !== 0 ? d : new Date(b.created_at) - new Date(a.created_at);
  });
  return sorted[0].status ?? fallback;
}
