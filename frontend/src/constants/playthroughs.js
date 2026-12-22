export const PT_STATUS_LABELS = {
  playing:   'Playing',
  completed: 'Completed',
  pend:      'Pended',
  dropped:   'Dropped',
};

export const PT_STATUS_COLORS = {
  playing:   'var(--color-status-playing)',
  completed: 'var(--color-status-completed)',
  pend:      'var(--color-status-pend)',
  dropped:   'var(--color-status-dropped)',
};

// Personal satisfaction scale (low → high). The stored rating is a continuous
// float in [1, 5]; these are the reference levels used for axis labels/tooltips.
export const SATISFACTION_SCALE = [
  { value: 1, label: 'Not good' },
  { value: 2, label: 'Okay' },
  { value: 3, label: 'Good' },
  { value: 4, label: 'Very Good' },
  { value: 5, label: 'Epic' },
];

export const PT_STATUS_STYLE = {
  playing:   { color: 'var(--color-status-playing)',   background: 'var(--color-status-bg-playing)',   border: 'var(--color-status-playing)'   },
  completed: { color: 'var(--color-status-completed)', background: 'var(--color-status-bg-completed)', border: 'var(--color-status-completed)' },
  pend:      { color: 'var(--color-status-pend)',      background: 'var(--color-status-bg-pend)',      border: 'var(--color-status-pend)'      },
  dropped:   { color: 'var(--color-status-dropped)',   background: 'var(--color-status-bg-dropped)',   border: 'var(--color-status-dropped)'   },
};

export const GANTT_STATUS_COLORS = {
  playing:   { bg: 'var(--color-gantt-playing-bg)',   text: 'var(--color-gantt-playing-text)',   border: 'var(--color-gantt-playing-border)'   },
  completed: { bg: 'var(--color-gantt-completed-bg)', text: 'var(--color-gantt-completed-text)', border: 'var(--color-gantt-completed-border)' },
  pend:      { bg: 'var(--color-gantt-pend-bg)',      text: 'var(--color-gantt-pend-text)',      border: 'var(--color-gantt-pend-border)'      },
  dropped:   { bg: 'var(--color-gantt-dropped-bg)',   text: 'var(--color-gantt-dropped-text)',   border: 'var(--color-gantt-dropped-border)'   },
};
