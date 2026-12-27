'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { Drawer, DrawerOverlay, DrawerContent, DrawerHeader, DrawerCloseButton, IconButton, Tooltip } from '@chakra-ui/react';
import { FiBook, FiBookOpen, FiClock, FiAlignLeft, FiTarget } from 'react-icons/fi';
import EmptyState from '@/components/EmptyState';
import dynamic from 'next/dynamic';
import HoldToDelete from './HoldToDelete';
import { interactiveProps } from '@/utils/a11y.mjs';
import { useLastVisited } from '@/context/LastVisitedContext';
import { useAuth } from '@/context/AuthContext';
import { useFocus } from '@/context/FocusContext';
import useBulletinReader from './useBulletinReader';
import { useIsMobile } from './useIsMobile';
import { useNavSlot } from '@/utils/navSlot';
import { api } from '@/utils/api';

const BulletinReader = dynamic(() => import('./BulletinReader'));

export default function RecentDrawer({ isOpen, onToggle, activeTab: tab, onTabChange, headings, onHeadingClick }) {
  const [localTab, setLocalTab] = useState('recent');
  const changeTab = onTabChange ?? setLocalTab;
  const router = useRouter();
  const { recentGames } = useLastVisited();
  const { user } = useAuth();
  const { focusGame } = useFocus();
  const activeTab = !user ? 'bulletin' : (tab ?? localTab);
  const [bulletinPosts, setBulletinPosts] = useState([]);
  const { readPost, readLoading, handleRead, handleCloseRead } = useBulletinReader();

  const navigate = (href) => { onToggle(); router.push(href); };

  // Phones close the panel before jumping to a heading: it covers the text, and
  // the editor can't take the caret while the panel holds focus.
  const isMobile = useIsMobile();
  const slot = useNavSlot();
  const jumpTo = useRef(null);
  const [jumping, setJumping] = useState(false);
  useEffect(() => { if (isOpen) setJumping(false); }, [isOpen]);
  const handleHeading = (h) => {
    const editing = document.querySelector('.notes-block-editor');
    if (!isMobile && !editing) { onHeadingClick(h); return; }
    jumpTo.current = h;
    setJumping(true);
    onToggle();
  };
  const runJump = () => {
    const h = jumpTo.current;
    jumpTo.current = null;
    if (h) onHeadingClick(h);
  };

  const loadBulletin = useCallback(async () => {
    try {
      const posts = await api.bulletin.list();
      setBulletinPosts(posts);
    } catch {}
  }, []);

  useEffect(() => {
    if (isOpen && activeTab === 'bulletin') loadBulletin();
  }, [isOpen, activeTab, loadBulletin]);

  const handleDelete = async (postId) => {
    try {
      await api.bulletin.delete(postId);
      setBulletinPosts(prev => prev.filter(p => p.id !== postId));
    } catch {}
  };

  const [panelName, PanelIcon] = activeTab === 'contents' ? ['Contents', FiAlignLeft]
    : activeTab === 'bulletin' ? ['Bulletin', FiBookOpen]
    : ['Recent', FiClock];

  return (
    <>
      {slot && createPortal(
        <Tooltip label={panelName} hasArrow placement="bottom" openDelay={300}>
          <IconButton size="sm" variant="ghost" borderRadius="full" aria-label={`${panelName} panel`}
            aria-haspopup="dialog" aria-expanded={!!isOpen} icon={<PanelIcon size={16} />} onClick={onToggle}
            color="var(--color-text-secondary)" />
        </Tooltip>,
        slot
      )}

      <Drawer isOpen={!!isOpen} onClose={onToggle} placement="right"
        returnFocusOnClose={!jumping} onCloseComplete={runJump}>
        <DrawerOverlay bg="blackAlpha.400" />
        <DrawerContent className="recent-drawer" maxW="min(320px, 85vw)" bg="var(--color-bg-surface)"
          color="var(--color-text-primary)">
          <DrawerHeader fontSize="sm" py={3} px={3}>{panelName}</DrawerHeader>
          <DrawerCloseButton />

          {/* Tab bar */}
          {user && <div className="recent-drawer-tabs">
            <button
              className={`recent-drawer-tab${activeTab === 'recent' ? ' active' : ''}`}
              onClick={() => changeTab('recent')}
            >
              RECENT
            </button>
            <button
              className={`recent-drawer-tab${activeTab === 'bulletin' ? ' active' : ''}`}
              onClick={() => changeTab('bulletin')}
            >
              BULLETIN
            </button>
            {headings && <button
              className={`recent-drawer-tab${activeTab === 'contents' ? ' active' : ''}`}
              onClick={() => changeTab('contents')}
            >
              CONTENTS
            </button>}
          </div>}

          {/* Body */}
          <div className="recent-drawer-body">
            {activeTab === 'recent' ? (
              recentGames.length === 0 ? (
                <EmptyState compact title="Open a game's Notes or Map to see it here." />
              ) : (
                recentGames.map((entry) => (
                  <RecentGameRow
                    key={entry.gameId}
                    entry={entry}
                    isInFocus={focusGame != null && String(focusGame.gameId) === String(entry.gameId)}
                    onClick={() => navigate(`/game/${entry.gameId}/${entry.ptId}/playthrough`)}
                  />
                ))
              )
            ) : activeTab === 'bulletin' ? (
              bulletinPosts.length === 0 ? (
                <EmptyState compact title="No bulletin posts yet." />
              ) : (
                bulletinPosts.map(post => (
                  <BulletinRow
                    key={post.id}
                    post={post}
                    canDelete={user?.role === 'Admin' || user?.id === post.user_id}
                    onRead={() => handleRead(post)}
                    onDelete={() => handleDelete(post.id)}
                  />
                ))
              )
            ) : (
              headings.length === 0 ? (
                <EmptyState compact title="No headings yet." />
              ) : (
                headings.map((h, i) => (
                  <button
                    key={i}
                    className="recent-drawer-toc-item"
                    style={{ paddingLeft: `${(h.level - 1) * 0.75 + 0.75}rem` }}
                    onClick={() => handleHeading(h)}
                  >
                    {h.text}
                  </button>
                ))
              )
            )}
          </div>
        </DrawerContent>
      </Drawer>

      {/* Read modal */}
      {(readPost || readLoading) && (
        <BulletinReader
          post={readPost}
          loading={readLoading}
          onClose={handleCloseRead}
        />
      )}
    </>
  );
}

// ── RecentGameRow ────────────────────
export function RecentGameRow({ entry, isInFocus, onClick }) {
  const hasCover = !!entry.coverUrl;

  return (
    <div
      className="recent-drawer-game-row recent-drawer-game-row--clickable"
      {...interactiveProps(onClick, { label: `Open ${entry.gameTitle || 'Untitled'}` })}
      style={{
        backgroundImage:    hasCover ? `url(${entry.coverUrl})` : 'none',
        backgroundSize:     'cover',
        backgroundPosition: 'center 40%',
        backgroundColor:    'var(--color-bg-subtle)',
      }}
    >
      {hasCover && (
        <div style={{
          position: 'absolute', inset: 0,
          background: 'linear-gradient(to right, rgba(0,0,0,0.75) 0%, rgba(0,0,0,0.5) 55%, rgba(0,0,0,0.7) 100%)',
        }} />
      )}
      <div className="recent-drawer-game-content">
        <span className="recent-drawer-game-title" style={{ color: hasCover ? '#fff' : 'var(--color-text-primary)' }}>
          {entry.gameTitle || 'Untitled'}
        </span>
        {isInFocus && (
          <span style={{
            flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: '2px',
            fontSize: '8px', fontWeight: 700,
            padding: '1px 5px', borderRadius: 'var(--radius-xs)',
            background: hasCover ? 'var(--color-gold-solid-bg)' : 'var(--color-gold-subtle)',
            color: hasCover ? 'var(--color-gold-solid-text)' : 'var(--color-gold)',
            textTransform: 'uppercase', letterSpacing: '0.05em',
          }}>
            <FiTarget size={7} />
            in focus
          </span>
        )}
      </div>
    </div>
  );
}

// ── BulletinRow ───────────────────────────────────────────────────────────────
function BulletinRow({ post, canDelete, onRead, onDelete }) {
  const hasCover = !!post.cover_url;

  const readBg     = hasCover ? 'rgba(255,255,255,0.15)' : 'transparent';
  const readBorder = hasCover ? '1px solid rgba(255,255,255,0.35)' : '1px solid var(--color-border)';
  const readColor  = hasCover ? '#fff' : 'var(--color-text-secondary)';
  const readHover  = hasCover ? 'rgba(255,255,255,0.28)' : 'var(--color-bg-hover)';

  return (
    <div
      className="recent-drawer-game-row"
      style={{
        backgroundImage:    hasCover ? `url(${post.cover_url})` : 'none',
        backgroundSize:     'cover',
        backgroundPosition: 'center 40%',
        backgroundColor:    'var(--color-bg-subtle)',
        height: '56px',
      }}

    >
      {hasCover && (
        <div style={{
          position: 'absolute', inset: 0,
          background: 'linear-gradient(to right, rgba(0,0,0,0.80) 0%, rgba(0,0,0,0.55) 55%, rgba(0,0,0,0.75) 100%)',
        }} />
      )}
      <div className="recent-drawer-game-content">
        {/* Left: title + game name */}
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '1px' }}>
          <span className="recent-drawer-game-title" style={{ color: hasCover ? '#fff' : 'var(--color-text-primary)', fontSize: '11px' }}>
            {post.title || 'Untitled'}
          </span>
          {post.game_title && (
            <span style={{
              fontSize: '9px', fontWeight: 400,
              color: hasCover ? 'rgba(255,255,255,0.65)' : 'var(--color-text-muted)',
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
            }}>
              {post.game_title}
            </span>
          )}
        </div>
        {/* Right: action buttons */}
        <div className="recent-drawer-game-actions">
          <button
            onClick={onRead}
            className="recent-drawer-action-btn"
            style={{ background: readBg, border: readBorder, color: readColor }}
            onMouseEnter={e => { e.currentTarget.style.background = readHover; }}
            onMouseLeave={e => { e.currentTarget.style.background = readBg; }}
          >
            <FiBook size={9} /><span>READ</span>
          </button>
          {canDelete && (
            <HoldToDelete bulletin onDelete={onDelete} hasCover={hasCover} />
          )}
        </div>
      </div>
    </div>
  );
}
