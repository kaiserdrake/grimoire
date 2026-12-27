'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Flex, HStack, Text, Button, useToast, Box, Tooltip,
} from '@chakra-ui/react';
import { FiTarget, FiChevronDown, FiChevronRight, FiBookOpen } from 'react-icons/fi';
import EmptyState from '@/components/EmptyState';
import Loading from '@/components/Loading';
import { interactiveProps } from '@/utils/a11y.mjs';
import SignInPrompt from '@/components/SignInPrompt';
import Navbar from '@/components/Navbar';
import GameTabBar from '@/components/GameTabBar';
import RecentDrawer from '@/components/RecentDrawer';
import { GameDetailModal } from '@/components/LazyModals';
import RatingPopover from '@/components/RatingPopover';
import { useAuth } from '@/context/AuthContext';
import { useFocus } from '@/context/FocusContext';
import { useLastVisited } from '@/context/LastVisitedContext';
import { api } from '@/utils/api';
import { useRouter } from 'next/navigation';
import { ptDisplayLabel } from '@/utils/playthroughs';
import { coverSrc, fallbackToGenericCover } from '@/utils/cover';
import { syncDraft } from '@/utils/drafts.mjs';
import { FavoriteIcon } from '@/constants/tags';

import { RatingBadge, StatusBadge, SessionRow, AddSessionRow } from '@/components/SessionRows';
import { derivePlaythroughStatus, ptSummaryLine } from '@/utils/sessions.mjs';

// ── Playthrough card (collapsible) ────────────────────────────────────────────
function PlaythroughCard({ pt, allPlaythroughs, defaultOpen, onUpdated }) {
  const [open, setOpen] = useState(defaultOpen);
  const [adding, setAdding] = useState(false);
  const sessions = pt.sessions || [];
  const status = derivePlaythroughStatus(sessions, pt.status);
  const summary = ptSummaryLine(pt);

  return (
    <Box borderWidth="1px" borderColor="var(--color-border-subtle)" borderRadius="md" overflow="hidden" mb={2}>
      {/* Header */}
      <HStack
        px={3} py={1.5} justify="space-between" align="center" cursor="pointer"
        bg="var(--color-bg-subtle)" _hover={{ bg: 'var(--color-bg-hover)' }}
        aria-expanded={open}
        {...interactiveProps(() => setOpen(v => !v))}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0 }}>
          <span style={{ color: 'var(--color-text-muted)', flexShrink: 0, lineHeight: 1, display: 'inline-flex' }}>
            {open ? <FiChevronDown size={14} /> : <FiChevronRight size={14} />}
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', lineHeight: 1.2 }}>
              <span style={{
                fontSize: '0.875rem', fontWeight: 600, color: 'var(--color-text-primary)',
                overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis',
              }}>
                {ptDisplayLabel(pt, allPlaythroughs)}
              </span>
              <StatusBadge status={status} />
            </div>
            {(pt.platform || summary) && (
              <div style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)', lineHeight: 1.2, marginTop: '2px' }}>
                {[pt.platform, summary].filter(Boolean).join(' · ')}
              </div>
            )}
          </div>
        </div>

        <HStack spacing={1} flexShrink={0} onClick={(e) => e.stopPropagation()}>
          <RatingPopover pt={pt} onUpdated={onUpdated} />
        </HStack>
      </HStack>

      {/* Sessions table */}
      {open && (
        <Box borderTopWidth="1px" borderColor="var(--color-border-subtle)" overflowX="auto">
          <table className="session-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: 'var(--color-bg-page)' }}>
                {['#', 'Start', 'End', 'Status', 'Days', ''].map((h, i) => (
                  <th key={i} style={{
                    padding: '5px 10px', textAlign: i === 4 ? 'right' : 'left',
                    fontSize: '0.7rem', fontWeight: 600, color: 'var(--color-text-muted)',
                    borderBottom: '1px solid var(--color-border-subtle)',
                    width: i === 0 ? '32px' : i === 5 ? '80px' : 'auto',
                  }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sessions.map((s, i) => (
                <SessionRow
                  key={s.id} session={s} index={i} ptId={pt.id}
                  onUpdated={onUpdated}
                  onDeleted={onUpdated}
                />
              ))}
              {adding && <AddSessionRow ptId={pt.id} onAdded={onUpdated} onClose={() => setAdding(false)} />}
            </tbody>
          </table>
          {!adding && <Button size="xs" variant="ghost" m={2} onClick={() => setAdding(true)}>+ Add session</Button>}
        </Box>
      )}
    </Box>
  );
}

// Below the navbar and game tab bar; dvh excludes mobile browser toolbars.
const VIEWPORT_HEIGHT = { height: 'calc(100vh - 94px)', '@supports (height: 100dvh)': { height: 'calc(100dvh - 94px)' } };

// ── Game info card ────────────────────────────────────────────────────────────
function GameInfoCard({ game, onOpenModal, focusGame, isFocused, setFocus, clearFocus, playthroughs, onTagUpdate }) {
  const [synopsisOpen, setSynopsisOpen] = useState(false);
  if (!game) return null;

  const leftMeta = [
    game.genres?.length && { label: 'Genres',     value: game.genres.join(', ') },
    game.developer      && { label: 'Developer',  value: game.developer },
    game.publisher      && { label: 'Publisher',  value: game.publisher },
    game.series         && { label: 'Series',     value: Array.isArray(game.series) ? game.series.join(', ') : game.series },
  ].filter(Boolean);

  const hasRatings  = game.aggregated_rating != null || game.rating != null;
  const hasRightCol = hasRatings || game.time_to_beat;
  const focused = isFocused(game.id);
  const hasPts  = playthroughs.length > 0;

  const handleFocusToggle = async () => {
    if (focused) { await clearFocus(); return; }
    if (!hasPts) return;
    const pt = playthroughs.find(p => p.status === 'playing')
      ?? playthroughs.find(p => p.status === 'pend')
      ?? playthroughs[0];
    await setFocus({ gameId: String(game.id), ptId: String(pt.id), gameTitle: game.title, coverUrl: game.cover_url ?? null });
  };

  const metaLabel = {
    fontSize: '0.6rem', fontWeight: 700, textTransform: 'uppercase',
    letterSpacing: '0.06em', color: 'var(--color-text-muted)',
  };
  const metaValue = { fontSize: '0.78rem', color: 'var(--color-text-secondary)' };

  return (
    <Box mb={5} p={4} borderWidth="1px" borderColor="var(--color-border-subtle)" borderRadius="md"
      bg="var(--color-bg-subtle)">

      {/* ── Top row: cover + two-column details (stacked on phones) ── */}
      <Flex gap="14px" direction={{ base: 'column', sm: 'row' }} align={{ base: 'stretch', sm: 'flex-start' }}>

        {/* Cover */}
        <Box flexShrink={0} alignSelf={{ base: 'center', sm: 'flex-start' }} borderRadius="md" overflow="hidden" w="105px" h="140px"
          boxShadow="0 2px 8px rgba(0,0,0,0.25)">
          <img loading="lazy" decoding="async" src={coverSrc(game.cover_url)} alt={game.title} onError={fallbackToGenericCover}
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
        </Box>

        {/* Details */}
        <div style={{ flex: 1, minWidth: 0 }}>

          {/* Title + action buttons */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '10px' }}>
            <button onClick={onOpenModal} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', flex: 1, minWidth: 0 }}>
              <span style={{ fontFamily: 'var(--font-display)', fontSize: '1.15rem', fontWeight: 700, color: 'var(--color-text-primary)', lineHeight: 1.15 }}>
                {game.title}
              </span>
            </button>
            <Tooltip label={game.tag === 'favorite' ? 'Remove from Favorites' : 'Mark as Favorite'} hasArrow placement="top" openDelay={200}>
              <button type="button" aria-label={game.tag === 'favorite' ? 'Remove from Favorites' : 'Mark as Favorite'} onClick={() => onTagUpdate?.(game.tag === 'favorite' ? null : 'favorite')} style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                width: '30px', height: '30px', borderRadius: 'var(--radius-sm)', border: 'none',
                background: game.tag === 'favorite' ? 'var(--color-gold-subtle)' : 'transparent',
                color: game.tag === 'favorite' ? 'var(--color-gold)' : 'var(--color-text-muted)',
                cursor: 'pointer', flexShrink: 0, transition: 'all 0.15s',
              }}>
                <FavoriteIcon size={15} />
              </button>
            </Tooltip>
            <Tooltip label={focused ? 'Remove from Focus' : hasPts ? 'Set In Focus' : 'Add a playthrough first'} hasArrow placement="top" openDelay={200}>
              <button type="button" aria-label={focused ? 'Remove from Focus' : 'Set In Focus'} onClick={handleFocusToggle} disabled={!hasPts && !focused} style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                width: '30px', height: '30px', borderRadius: 'var(--radius-sm)', border: 'none',
                background: focused ? 'var(--color-gold-subtle)' : 'transparent',
                color: focused ? 'var(--color-gold)' : 'var(--color-text-muted)',
                cursor: (!hasPts && !focused) ? 'default' : 'pointer',
                opacity: (!hasPts && !focused) ? 0.4 : 1,
                flexShrink: 0, transition: 'all 0.15s',
              }}>
                <FiTarget size={15} />
              </button>
            </Tooltip>
          </div>

          {/* Two-column meta */}
          <Flex gap="16px" direction={{ base: 'column', sm: 'row' }}>

            {/* Left col: genres / dev / pub / series */}
            {leftMeta.length > 0 && (
              <div style={{ flex: 1, minWidth: 0 }}>
                {leftMeta.map(({ label, value }) => (
                  <div key={label} style={{ display: 'flex', alignItems: 'baseline', gap: '5px', lineHeight: 1.65 }}>
                    <span style={{ ...metaLabel, minWidth: '62px', flexShrink: 0 }}>{label}</span>
                    <span style={metaValue}>{value}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Right col: ratings + time to beat */}
            {hasRightCol && (
              <Flex flexShrink={0} direction={{ base: 'row', sm: 'column' }} gap={{ base: '16px', sm: '8px' }} align="flex-start">
                {hasRatings && (
                  <div style={{ display: 'flex', gap: '8px' }}>
                    {game.aggregated_rating != null && <RatingBadge score={game.aggregated_rating} label="Critics" />}
                    {game.rating != null            && <RatingBadge score={game.rating}            label="Users"   />}
                  </div>
                )}
                {game.time_to_beat && (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px' }}>
                    <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--color-text-secondary)' }}>
                      ~{game.time_to_beat}h
                    </span>
                    <span style={{ ...metaLabel }}>To beat</span>
                  </div>
                )}
              </Flex>
            )}
          </Flex>
        </div>
      </Flex>

      {/* ── Synopsis (collapsible) ── */}
      {game.summary && (
        <div style={{ marginTop: '10px', borderTop: '1px solid var(--color-border-subtle)', paddingTop: '8px' }}>
          <button type="button" aria-expanded={synopsisOpen} onClick={() => setSynopsisOpen(v => !v)} style={{
            display: 'flex', alignItems: 'center', gap: '4px',
            background: 'none', border: 'none', padding: 0, cursor: 'pointer',
            fontSize: '0.65rem', fontWeight: 700, textTransform: 'uppercase',
            letterSpacing: '0.06em', color: 'var(--color-text-muted)',
          }}>
            <FiChevronRight
              size={13}
              style={{ transform: synopsisOpen ? 'rotate(90deg)' : 'none', transition: 'transform 0.15s' }}
            />
            Synopsis
          </button>
          {synopsisOpen && (
            <p style={{
              margin: '6px 0 0', fontSize: '0.78rem', color: 'var(--color-text-secondary)',
              lineHeight: 1.65,
            }}>
              {game.summary}
            </p>
          )}
        </div>
      )}

    </Box>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function PlaythroughPage({ params }) {
  const { id, ptId } = params;
  const toast    = useToast();
  const router   = useRouter();
  const { user } = useAuth();
  const { isFocused, focusGame, setFocus, clearFocus } = useFocus();
  const { visitNotes } = useLastVisited();

  const [game,                  setGame]                  = useState(null);
  const playthroughs = game?.playthroughs || [];
  const [loading,               setLoading]               = useState(true);
  const [recentOpen,            setRecentOpen]            = useState(false);
  const [gameModalOpen,         setGameModalOpen]         = useState(false);
  const [remarksDraft,          setRemarksDraft]          = useState('');
  const [wishlistRemarksDraft,  setWishlistRemarksDraft]  = useState('');
  const [savingRemarks,         setSavingRemarks]         = useState(false);

  // Last remarks seen on the server, so a reload doesn't overwrite unsaved typing.
  const savedRemarksRef = useRef({});

  const applyGame = useCallback((g) => {
    const prev = savedRemarksRef.current;
    const next = { gameId: g.id, remarks: g.remarks || '', wishlist: g.wishlist_remarks || '' };
    savedRemarksRef.current = next;
    const sameGame = prev.gameId === next.gameId;
    setGame(g);
    setRemarksDraft(draft => syncDraft(draft, sameGame ? prev.remarks : undefined, next.remarks));
    setWishlistRemarksDraft(draft => syncDraft(draft, sameGame ? prev.wishlist : undefined, next.wishlist));
  }, []);

  const refreshGame = useCallback(async () => {
    try {
      applyGame(await api.games.get(id));
    } catch (err) {
      toast({ title: 'Failed to load', description: err.message, status: 'error', duration: 4000 });
    }
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!user) return;
    refreshGame().finally(() => setLoading(false));
  }, [user, refreshGame]);

  if (!user) return (
    <>
      <Navbar />
      <GameTabBar gameId={id} ptId={ptId} hasPlaythroughs={loading || playthroughs.length > 0} />
      <Flex justify="center" align="center" sx={VIEWPORT_HEIGHT}>
        <SignInPrompt>Please sign in.</SignInPrompt>
      </Flex>
    </>
  );

  return (
    <>
      <Navbar />
      <GameTabBar gameId={id} ptId={ptId} hasPlaythroughs={loading || playthroughs.length > 0} />
      <RecentDrawer isOpen={recentOpen} onToggle={() => setRecentOpen(o => !o)} />

      <Box sx={VIEWPORT_HEIGHT} overflowY="auto" py={{ base: 3, md: 6 }} px={{ base: 3, md: 8 }}
        maxW="860px" mx="auto" boxSizing="border-box">
        {loading ? (
          <Loading py={16} />
        ) : !game ? (
          <EmptyState icon={<FiBookOpen size={22} />} title="Game not found." />
        ) : (
          <>
            <GameInfoCard
              game={game}
              onOpenModal={() => setGameModalOpen(true)}
              focusGame={focusGame}
              isFocused={isFocused}
              setFocus={setFocus}
              clearFocus={clearFocus}
              playthroughs={playthroughs}
              onTagUpdate={async (tag) => {
                await api.games.updateTag(game.id, tag);
                applyGame(await api.games.get(id));
              }}
            />

            {/* Section header */}
            <Text fontSize="0.72rem" fontWeight={700} textTransform="uppercase" letterSpacing="0.08em"
              mb={2} style={{ color: 'var(--color-text-muted)' }}>
              Playthroughs
            </Text>

            {playthroughs.length === 0 ? (
              <Box borderWidth="1px" borderColor="var(--color-border-subtle)" borderRadius="var(--radius-md)">
                <EmptyState compact title="No playthroughs yet. Open the game detail to add one." />
              </Box>
            ) : (
              playthroughs.map(pt => (
                <PlaythroughCard
                  key={pt.id}
                  pt={pt}
                  allPlaythroughs={playthroughs}
                  defaultOpen={String(pt.id) === String(ptId)}
                  onUpdated={refreshGame}
                />
              ))
            )}

            {/* Remarks */}
            <Box mt={4}>
              <Text fontSize="0.72rem" fontWeight={700} textTransform="uppercase" letterSpacing="0.08em"
                mb={2} style={{ color: 'var(--color-text-muted)' }}>
                Remarks
              </Text>
              <textarea
                value={remarksDraft}
                onChange={(e) => setRemarksDraft(e.target.value)}
                placeholder="Add your notes or thoughts about this game…"
                rows={3}
                style={{
                  width: '100%', resize: 'vertical', padding: '8px 10px',
                  fontSize: '0.8rem', lineHeight: 1.6,
                  background: 'var(--color-bg-subtle)',
                  border: '1px solid var(--color-border-subtle)',
                  borderRadius: 'var(--radius-sm)',
                  color: 'var(--color-text-primary)',
                }}
              />
              {game.tag === 'wishlist' && (
                <>
                  <Text fontSize="0.72rem" fontWeight={700} textTransform="uppercase" letterSpacing="0.08em"
                    mt={3} mb={2} style={{ color: 'var(--color-text-muted)' }}>
                    Wishlist Remarks
                  </Text>
                  <textarea
                    value={wishlistRemarksDraft}
                    onChange={(e) => setWishlistRemarksDraft(e.target.value)}
                    placeholder="On which platform you want to play this game? Does the JP version supports English?"
                    rows={3}
                    style={{
                      width: '100%', resize: 'vertical', padding: '8px 10px',
                      fontSize: '0.8rem', lineHeight: 1.6,
                      background: 'var(--color-bg-subtle)',
                      border: '1px solid var(--color-border-subtle)',
                      borderRadius: 'var(--radius-sm)',
                      color: 'var(--color-text-primary)',
                    }}
                  />
                </>
              )}
              <HStack justify="flex-end" mt={2}>
                <Button
                  size="xs"
                  variant="primary"
                  isLoading={savingRemarks}
                  onClick={async () => {
                    setSavingRemarks(true);
                    try {
                      await api.games.updateRemarks(game.id, {
                        remarks:          remarksDraft         || null,
                        wishlist_remarks: wishlistRemarksDraft || null,
                      });
                      applyGame(await api.games.get(id));
                      toast({ title: 'Remarks saved', status: 'success', duration: 2000 });
                    } catch (err) {
                      toast({ title: 'Failed to save remarks', description: err.message, status: 'error', duration: 3000 });
                    } finally {
                      setSavingRemarks(false);
                    }
                  }}
                >
                  Save
                </Button>
              </HStack>
            </Box>
          </>
        )}
      </Box>

      {game && gameModalOpen && (
        <GameDetailModal
          game={game}
          isOpen={gameModalOpen}
          onClose={() => setGameModalOpen(false)}
          onUpdated={refreshGame}
          onDeleted={() => router.push('/')}
        />
      )}
    </>
  );
}
