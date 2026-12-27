'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Flex, HStack, Text, Button, useToast, Box, Tooltip,
} from '@chakra-ui/react';
import { FiTarget, FiChevronRight, FiBookOpen, FiPlus } from 'react-icons/fi';
import EmptyState from '@/components/EmptyState';
import Loading from '@/components/Loading';
import SignInPrompt from '@/components/SignInPrompt';
import Navbar from '@/components/Navbar';
import GameTabBar from '@/components/GameTabBar';
import RecentDrawer from '@/components/RecentDrawer';
import { GameDetailModal } from '@/components/LazyModals';
import PlaythroughCard from '@/components/PlaythroughCard';
import AddPlaythroughForm from '@/components/AddPlaythroughForm';
import RemarkField, { WISHLIST_REMARKS_TEMPLATE } from '@/components/RemarkField';
import { useAuth } from '@/context/AuthContext';
import { useFocus } from '@/context/FocusContext';
import { useLastVisited } from '@/context/LastVisitedContext';
import { api } from '@/utils/api';
import { useRouter } from 'next/navigation';
import { DEFAULT_PLATFORMS } from '@/constants/platforms';
import { coverSrc, fallbackToGenericCover } from '@/utils/cover';
import { FavoriteIcon } from '@/constants/tags';

import { RatingBadge } from '@/components/SessionRows';

// Below the navbar and game tab bar; dvh excludes mobile browser toolbars.
const VIEWPORT_HEIGHT = {
  height: 'calc(100vh - 94px - var(--bottom-nav-h, 0px))',
  '@supports (height: 100dvh)': { height: 'calc(100dvh - 94px - var(--bottom-nav-h, 0px))' },
};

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
  const [showAddPT,             setShowAddPT]             = useState(false);
  const [addedPtId,             setAddedPtId]             = useState(null);
  const [platforms,             setPlatforms]             = useState(DEFAULT_PLATFORMS);

  const refreshGame = useCallback(async () => {
    try {
      setGame(await api.games.get(id));
    } catch (err) {
      toast({ title: 'Failed to load', description: err.message, status: 'error', duration: 4000 });
    }
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!user) return;
    refreshGame().finally(() => setLoading(false));
    api.settings.get('platforms').then((val) => {
      if (Array.isArray(val) && val.length > 0) setPlatforms(val);
    }).catch(() => {});
  }, [user, refreshGame]);

  // After an add or delete here, the tabs must not keep pointing at a playthrough
  // that isn't there.
  const changePlaythroughs = (next) => {
    setGame((g) => ({ ...g, playthroughs: next }));
    if (next.length && !next.some((p) => String(p.id) === String(ptId))) {
      router.replace(`/game/${id}/${next[0].id}/playthrough`);
    } else refreshGame();
  };

  const saveRemarks = async (changes) => {
    const next = { remarks: game.remarks || '', wishlist_remarks: game.wishlist_remarks || '', ...changes };
    const payload = { remarks: next.remarks || null, wishlist_remarks: next.wishlist_remarks || null };
    try {
      await api.games.updateRemarks(game.id, payload);
    } catch (err) {
      toast({ title: 'Failed to save remarks', description: err.message, status: 'error', duration: 3000 });
      return false;
    }
    setGame((g) => ({ ...g, ...payload }));
    refreshGame();
    return true;
  };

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
                await refreshGame();
              }}
            />

            {/* Section header */}
            <HStack justify="space-between" mb={2}>
              <Text fontSize="0.72rem" fontWeight={700} textTransform="uppercase" letterSpacing="0.08em"
                m={0} style={{ color: 'var(--color-text-muted)' }}>
                Playthroughs
              </Text>
              {playthroughs.length > 0 && (
                <Button size="xs" variant="ghost" leftIcon={<FiPlus size={12} />} aria-expanded={showAddPT}
                  onClick={() => setShowAddPT((v) => !v)}>
                  Add playthrough
                </Button>
              )}
            </HStack>

            {showAddPT && (
              <Box mb={2}>
                <AddPlaythroughForm
                  gameId={game.id}
                  platforms={platforms}
                  onAdded={(pt) => {
                    setShowAddPT(false);
                    setAddedPtId(pt.id);
                    changePlaythroughs([...playthroughs, pt]);
                  }}
                  onCancel={() => setShowAddPT(false)}
                />
              </Box>
            )}

            {playthroughs.length === 0 ? !showAddPT && (
              <Box borderWidth="1px" borderStyle="solid" borderColor="var(--color-border-subtle)" borderRadius="var(--radius-md)">
                <EmptyState compact title="No playthroughs yet."
                  action={(
                    <Button size="sm" variant="primary" leftIcon={<FiPlus size={13} />} onClick={() => setShowAddPT(true)}>
                      Add playthrough
                    </Button>
                  )} />
              </Box>
            ) : (
              playthroughs.map(pt => (
                <PlaythroughCard
                  key={pt.id}
                  pt={pt}
                  allPlaythroughs={playthroughs}
                  gameId={game.id}
                  defaultOpen={String(pt.id) === String(ptId) || pt.id === addedPtId}
                  updateSessions={(change) => setGame((g) => ({
                    ...g,
                    playthroughs: g.playthroughs.map((row) => (row.id === pt.id ? { ...row, sessions: change(row.sessions || []) } : row)),
                  }))}
                  onUpdated={refreshGame}
                  onDeleted={(deletedId) => changePlaythroughs(playthroughs.filter((row) => row.id !== deletedId))}
                />
              ))
            )}

            {/* Remarks */}
            <Box mt={4}>
              <RemarkField
                label="Remarks"
                value={game.remarks || ''}
                placeholder="Add your notes or thoughts about this game…"
                emptyText="No remarks yet."
                onSave={(v) => saveRemarks({ remarks: v })}
              />
              {game.tag === 'wishlist' && (
                <RemarkField
                  mt={3}
                  label="Wishlist Remarks"
                  value={game.wishlist_remarks || ''}
                  placeholder="On which platform you want to play this game? Does the JP version supports English?"
                  template={WISHLIST_REMARKS_TEMPLATE}
                  emptyText="No wishlist remarks yet."
                  onSave={(v) => saveRemarks({ wishlist_remarks: v })}
                />
              )}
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
