export const BacklogIcon = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <line x1="9" y1="6" x2="21" y2="6" /><line x1="9" y1="12" x2="21" y2="12" /><line x1="9" y1="18" x2="21" y2="18" />
    <polyline points="3 6 4 7 6 5" /><polyline points="3 12 4 13 6 11" /><polyline points="3 18 4 19 6 17" />
  </svg>
);

export const WishlistIcon = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
  </svg>
);

export const FavoriteIcon = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
  </svg>
);

export const DroppedIcon = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10" />
    <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
  </svg>
);

export const PlayingIcon = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
    <polygon points="5 3 19 12 5 21 5 3" />
  </svg>
);

export const CompletedIcon = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

export const PendedIcon = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
    <rect x="6" y="4" width="4" height="16" rx="1" />
    <rect x="14" y="4" width="4" height="16" rx="1" />
  </svg>
);

export const OtherIcon = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
    <circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />
  </svg>
);

export const GroupIcon = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="3" y1="6" x2="21" y2="6" />
    <line x1="3" y1="12" x2="21" y2="12" />
    <line x1="3" y1="19" x2="21" y2="19" />
    <rect x="16" y="9" width="5" height="6" rx="1" fill="currentColor" stroke="none" />
  </svg>
);

export const TAG_CONFIG = {
  playing:  { label: 'Playing',  color: 'var(--color-status-playing)', bg: 'var(--color-status-bg-playing)', border: 'var(--color-status-playing)', Icon: PlayingIcon  },
  backlog:  { label: 'Backlog',  color: 'var(--color-status-backlog)', bg: 'var(--color-status-bg-backlog)', border: 'var(--color-status-backlog)', Icon: BacklogIcon  },
  wishlist: { label: 'Wishlist', color: 'var(--color-tag-wishlist)',   bg: 'var(--color-tag-bg-wishlist)',   border: 'var(--color-tag-wishlist)',   Icon: WishlistIcon },
  favorite: { label: 'Favorite', color: 'var(--color-tag-favorite)',   bg: 'var(--color-tag-bg-favorite)',   border: 'var(--color-tag-favorite)',   Icon: FavoriteIcon },
  dropped:  { label: 'Dropped',  color: 'var(--color-status-dropped)', bg: 'var(--color-status-bg-dropped)', border: 'var(--color-status-dropped)', Icon: DroppedIcon  },
};

export const TAG_STYLE = {
  playing:   { color: 'var(--color-status-playing)',   bg: 'var(--color-status-bg-playing)',   background: 'var(--color-status-bg-playing)',   border: 'var(--color-status-playing)'   },
  backlog:   { color: 'var(--color-status-backlog)',   bg: 'var(--color-status-bg-backlog)',   background: 'var(--color-status-bg-backlog)',   border: 'var(--color-status-backlog)'   },
  wishlist:  { color: 'var(--color-tag-wishlist)',     bg: 'var(--color-tag-bg-wishlist)',     background: 'var(--color-tag-bg-wishlist)',     border: 'var(--color-tag-wishlist)'     },
  favorite:  { color: 'var(--color-tag-favorite)',     bg: 'var(--color-tag-bg-favorite)',     background: 'var(--color-tag-bg-favorite)',     border: 'var(--color-tag-favorite)'     },
  completed: { color: 'var(--color-status-completed)', bg: 'var(--color-status-bg-completed)', background: 'var(--color-status-bg-completed)', border: 'var(--color-status-completed)' },
  pend:      { color: 'var(--color-status-pend)',      bg: 'var(--color-status-bg-pend)',      background: 'var(--color-status-bg-pend)',      border: 'var(--color-status-pend)'      },
  dropped:   { color: 'var(--color-status-dropped)',   bg: 'var(--color-status-bg-dropped)',   background: 'var(--color-status-bg-dropped)',   border: 'var(--color-status-dropped)'   },
  other:     { color: 'var(--color-tag-other)',        bg: 'var(--color-tag-bg-other)',        background: 'var(--color-tag-bg-other)',        border: 'var(--color-tag-other)'        },
};

