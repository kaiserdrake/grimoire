'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalCloseButton, ModalBody,
  Box, Flex, HStack, VStack, Text, SimpleGrid,
  Badge, Tooltip, Button, IconButton, Input, useToast,
} from '@chakra-ui/react';
import { FiClock, FiMonitor, FiMenu, FiCompass, FiEdit2, FiList, FiChevronUp, FiChevronDown } from 'react-icons/fi';
import EmptyState from '@/components/EmptyState';
import Loading from '@/components/Loading';
import { interactiveProps } from '@/utils/a11y.mjs';
import { api } from '@/utils/api';
import {
  normalizePrefs, getPlatforms, optionsFor, suggestOrder, diffOrders, mergeSavedOrder,
} from '@/utils/backlogSuggest.mjs';
import SuggestQuestionnaire from '@/components/backlog/SuggestQuestionnaire';
import SuggestPreview from '@/components/backlog/SuggestPreview';
import { coverSrc, fallbackToGenericCover } from '@/utils/cover';

// ── Icons ─────────────────────────────────────────────────────────────────────
const ClockIcon      = () => <FiClock size={13} />;
const ControllerIcon = () => <FiMonitor size={13} />;
const DragIcon       = () => <FiMenu size={13} />;
const SuggestIcon    = () => <FiCompass size={13} />;
const EditIcon       = () => <FiEdit2 size={11} />;

// ── Helpers ───────────────────────────────────────────────────────────────────
const fmtHours = (h) => {
  if (!h) return null;
  if (h < 1) return `${Math.round(h * 60)}m`;
  return `${h % 1 === 0 ? h : h.toFixed(1)}h`;
};

// ── Stat Card ─────────────────────────────────────────────────────────────────
const StatCard = ({ label, value, sub, accent }) => (
  <Box bg="var(--color-bg-surface)" border="1px solid var(--color-border)" borderRadius="var(--radius-md)" p={3} minW={0}>
    <Text fontSize="10px" color="var(--color-text-muted)" fontWeight="600" textTransform="uppercase" letterSpacing="0.08em" mb={1}>{label}</Text>
    <Text fontSize="20px" fontWeight="800" color={accent || 'var(--color-text-primary)'} lineHeight="1.1" style={{ fontVariantNumeric: 'tabular-nums' }}>{value}</Text>
    {sub && <Text fontSize="10px" color="var(--color-text-muted)" mt={0.5}>{sub}</Text>}
  </Box>
);

// ── Priority Row ──────────────────────────────────────────────────────────────
// Fixed height, cover-as-background (matching RecentDrawer style)
const ROW_HEIGHT = '68px';

const PriorityRow = ({ game, rank, isTop, isLast, onMove, onDragStart, onDragEnter, onDragEnd, onTimeUpdated, onOpen }) => {
  const [editing, setEditing]   = useState(false);
  const [inputVal, setInputVal] = useState('');
  const [saving, setSaving]     = useState(false);
  const inputRef = useRef(null);

  const platforms = getPlatforms(game);
  const hours     = fmtHours(game.time_to_beat);
  const hasCover  = !!game.cover_url;

  const startEdit = (e) => {
    e.stopPropagation();
    setInputVal(game.time_to_beat != null ? String(game.time_to_beat) : '');
    setEditing(true);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const cancelEdit = (e) => { e?.stopPropagation(); setEditing(false); };

  const commitEdit = async (e) => {
    e?.stopPropagation();
    const parsed = parseInt(inputVal, 10);
    const newVal = isNaN(parsed) || parsed <= 0 ? null : parsed;
    setSaving(true);
    try {
      await api.games.update(game.id, {
        title: game.title, cover_url: game.cover_url, summary: game.summary,
        genres: game.genres, series: game.series, developer: game.developer,
        publisher: game.publisher, time_to_beat: newVal, releases: game.releases,
      });
      onTimeUpdated(game.id, newVal);
      setEditing(false);
    } catch { /**/ } finally { setSaving(false); }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') commitEdit(e);
    if (e.key === 'Escape') cancelEdit(e);
  };

  // Text colors depend on whether there's a cover (dark overlay means white text)
  const textPrimary = hasCover ? '#fff' : 'var(--color-text-primary)';
  const textMuted   = hasCover ? 'rgba(255,255,255,0.65)' : 'var(--color-text-muted)';
  const chipBg      = hasCover ? 'rgba(255,255,255,0.15)' : 'var(--color-bg-hover)';

  return (
    <Box
      position="relative"
      height={ROW_HEIGHT}
      overflow="hidden"
      borderRadius="8px"
      border={`1px solid ${isTop ? 'var(--color-accent)' : 'var(--color-border)'}`}
      cursor={editing ? 'default' : 'grab'}
      draggable={!editing}
      onDragStart={editing ? undefined : onDragStart}
      onDragEnter={editing ? undefined : onDragEnter}
      onDragEnd={editing ? undefined : onDragEnd}
      {...(editing ? {} : interactiveProps(() => onOpen(game), { label: `Open ${game.title}` }))}
      // cover-as-background
      backgroundImage={hasCover ? `url(${game.cover_url})` : 'none'}
      backgroundSize="cover"
      backgroundPosition="center 30%"
      backgroundColor={isTop ? 'var(--color-accent-subtle)' : 'var(--color-bg-surface)'}
      _hover={{ borderColor: 'var(--color-accent)' }}
      transition="border-color 0.15s"
      userSelect="none"
    >
      {/* Dark gradient overlay (same as RecentDrawer) */}
      {hasCover && (
        <Box
          position="absolute" inset={0}
          background="linear-gradient(to right, rgba(0,0,0,0.82) 0%, rgba(0,0,0,0.55) 60%, rgba(0,0,0,0.75) 100%)"
        />
      )}

      {/* Content layer */}
      <Flex
        position="relative" zIndex={1}
        align="center" h="100%" px={3} gap={2.5}
      >
        {/* Drag handle (mouse), and up / down buttons for touch and keyboard */}
        <Box color={textMuted} flexShrink={0} opacity={editing ? 0.3 : 1} display={{ base: 'none', md: 'block' }}><DragIcon /></Box>
        <Flex direction="column" flexShrink={0} ml={-1} onClick={(e) => e.stopPropagation()}>
          {[[-1, 'up', FiChevronUp, rank === 1], [1, 'down', FiChevronDown, isLast]].map(([delta, word, Chevron, atEnd]) => (
            <IconButton key={word} size="xs" variant="ghost" minW="28px" h="28px"
              icon={<Chevron size={14} />} aria-label={`Move ${game.title} ${word}`}
              data-move={`${game.id}:${delta}`} isDisabled={atEnd || editing}
              color={textMuted} _hover={{ bg: hasCover ? 'rgba(255,255,255,0.15)' : 'var(--color-bg-hover)' }}
              onClick={() => onMove(delta)} />
          ))}
        </Flex>

        {/* Title + platforms (left, grows) */}
        <Box flex={1} minW={0}>
          <HStack spacing={1.5} mb={0.5}>
            <Text fontSize="13px" fontWeight="700" color={textPrimary} noOfLines={1} lineHeight="1.2">
              {game.title}
            </Text>
          </HStack>
          <HStack spacing={1.5}>
            {platforms.slice(0, 2).map((p) => (
              <Text key={p} fontSize="10px" color={textMuted} bg={chipBg} px={1.5} py={0.5} borderRadius="4px" flexShrink={0}>
                {p}
              </Text>
            ))}
          </HStack>
        </Box>

        {/* Time to beat — right-aligned, inline editable */}
        <Box flexShrink={0} onClick={(e) => e.stopPropagation()}>
          {editing ? (
            <HStack spacing={1}>
              <Input
                ref={inputRef}
                value={inputVal}
                onChange={(e) => setInputVal(e.target.value.replace(/[^0-9]/g, ''))}
                onKeyDown={handleKeyDown}
                placeholder="hours"
                type="text"
                inputMode="numeric"
                w="60px"
                h="22px"
                fontSize="11px"
                bg={hasCover ? 'rgba(0,0,0,0.5)' : 'var(--color-bg-surface)'}
                color={textPrimary}
                borderColor="var(--color-accent)"
                borderRadius="4px"
                px={1.5}
                _focus={{ boxShadow: 'none', borderColor: 'var(--color-accent)' }}
                userSelect="text"
                cursor="text"
              />
              <Text fontSize="10px" color={textMuted}>hrs</Text>
              <Button
                size="xs"
                variant="primary"
                isLoading={saving}
                onClick={commitEdit}
                borderRadius="var(--radius-xs)"
                h="22px"
                px={2}
                fontSize="10px"
              >
                Save
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={cancelEdit}
                style={{ color: hasCover ? 'rgba(255,255,255,0.7)' : 'var(--color-text-muted)' }}
                h="22px"
                px={1.5}
                fontSize="10px"
              >
                Cancel
              </Button>
            </HStack>
          ) : (
            <Tooltip label={hours ? 'Edit time to beat' : 'Add time to beat'} openDelay={400}>
              <Box
                as="button"
                type="button"
                display="inline-flex"
                alignItems="center"
                gap={1}
                cursor="pointer"
                onClick={startEdit}
                bg="transparent"
                border="none"
                px={1.5} py={1} borderRadius="var(--radius-xs)"
                _hover={{ bg: hasCover ? 'rgba(255,255,255,0.1)' : 'var(--color-bg-hover)' }}
              >
                <Box color={hours ? textMuted : 'var(--color-accent)'}><ClockIcon /></Box>
                <Text fontSize="11px" color={hours ? textMuted : 'var(--color-accent)'} whiteSpace="nowrap">
                  {hours || 'Add time'}
                </Text>
                <Box color={textMuted} opacity={0.6}><EditIcon /></Box>
              </Box>
            </Tooltip>
          )}
        </Box>

        <Box flexShrink={0} alignSelf="center" minW="30px" px={1.5} py={0.5} borderRadius="var(--radius-xs)" bg={chipBg} textAlign="center">
          <Text m={0} fontSize="13px" fontWeight="700" lineHeight="1.4" fontFamily="mono" color={textPrimary}
            sx={{ fontVariantNumeric: 'tabular-nums' }}>
            {rank}
          </Text>
        </Box>
      </Flex>
    </Box>
  );
};

// ── Active Game Card (horizontal strip) ───────────────────────────────────────
const CARD_W = '90px';
const CARD_H = '120px';

const ActiveGameCard = ({ game }) => {
  const activePT    = (game.playthroughs || []).find(pt => pt.status === 'playing' || pt.status === 'pend');
  const status      = activePT?.status ?? 'playing';
  const statusBg    = status === 'playing' ? 'var(--color-status-bg-playing)' : 'var(--color-status-bg-pend)';
  const statusFg    = status === 'playing' ? 'var(--color-status-playing)' : 'var(--color-status-pend)';
  const statusLabel = status === 'playing' ? 'PLAYING' : 'PENDED';

  return (
    <Box flexShrink={0} w={CARD_W}>
      {/* Cover */}
      <Box
        position="relative" w={CARD_W} h={CARD_H}
        borderRadius="var(--radius-sm)" overflow="hidden"
        border="1px solid var(--color-border)"
        bg="var(--color-bg-hover)"
        mb={1.5}
      >
        <Box as="img" loading="lazy" decoding="async" src={coverSrc(game.cover_url)} alt={game.title} onError={fallbackToGenericCover}
          position="absolute" inset={0} w="100%" h="100%"
          style={{ objectFit: 'cover' }}
        />
        {/* Status pill overlay — top-left */}
        <Box
          position="absolute" top="5px" left="5px"
          px="5px" py="2px" borderRadius="var(--radius-xs)"
          fontSize="8px" fontWeight="700" letterSpacing="0.08em"
          style={{ background: statusBg, color: statusFg, border: `1px solid ${statusFg}` }}
        >
          {statusLabel}
        </Box>
      </Box>
      {/* Title below cover */}
      <Text fontSize="10px" fontWeight="600" color="var(--color-text-primary)"
        noOfLines={2} lineHeight="1.3" textAlign="center">
        {game.title}
      </Text>
    </Box>
  );
};

// ── Modal ─────────────────────────────────────────────────────────────────────
export default function ExamineBacklogModal({ isOpen, onClose, onOpenGame }) {
  const [games, setGames]             = useState([]);
  const [activeGames, setActiveGames] = useState([]);
  const [ordered, setOrdered]         = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving]   = useState(false);
  const [mode, setMode]       = useState('list');   // 'list' | 'questionnaire' | 'preview'
  const [prefs, setPrefs]     = useState(() => normalizePrefs(null));
  const [applying, setApplying] = useState(false);
  const toast = useToast();
  const dragSrc   = useRef(null);
  const orderedRef = useRef([]);   // kept in sync so handleDragEnd can read latest

  // Keep ref in sync with state
  useEffect(() => { orderedRef.current = ordered; }, [ordered]);

  // Load on open
  useEffect(() => {
    if (!isOpen) return;
    setMode('list');
    setLoading(true);
    (async () => {
      try {
        const [allGamesResult, savedResult, prefsResult] = await Promise.allSettled([
          api.games.list(),
          api.settings.get('backlog_priority'),
          api.settings.get('backlog_suggest_prefs'),
        ]);
        const allGames = allGamesResult.status === 'fulfilled' ? allGamesResult.value : [];
        const savedIds = savedResult.status === 'fulfilled' && Array.isArray(savedResult.value) ? savedResult.value : [];

        const priorityGames = allGames.filter(g => g.tag === 'backlog' || g.tag === 'wishlist');
        const active = allGames.filter(g =>
          (g.playthroughs || []).some(pt => pt.status === 'playing' || pt.status === 'pend')
        );

        setGames(priorityGames);
        setActiveGames(active);

        const loadedPrefs = normalizePrefs(prefsResult.status === 'fulfilled' ? prefsResult.value : null);
        setPrefs(loadedPrefs);
        setOrdered(mergeSavedOrder(priorityGames, savedIds, loadedPrefs));
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    })();
  }, [isOpen]);

  // ── Drag handlers ────────────────────────────────────────────────────────────
  const handleDragStart = useCallback((idx) => { dragSrc.current = idx; }, []);

  const handleDragEnter = useCallback((idx) => {
    if (dragSrc.current === null || dragSrc.current === idx) return;
    setOrdered((prev) => {
      const next = [...prev];
      const [item] = next.splice(dragSrc.current, 1);
      next.splice(idx, 0, item);
      dragSrc.current = idx;
      return next;
    });
  }, []);

  // Saves are queued so quick moves can't land on the server out of order.
  const saveQueue = useRef(Promise.resolve());
  const pendingSaves = useRef(0);
  const saveOrder = useCallback((list) => {
    const ids = list.map((g) => g.id);
    pendingSaves.current += 1;
    setSaving(true);
    saveQueue.current = saveQueue.current
      .then(() => api.settings.set('backlog_priority', ids))
      .catch(() => toast({ title: 'Failed to save priority', status: 'error', duration: 3000, isClosable: true }))
      .finally(() => { pendingSaves.current -= 1; if (!pendingSaves.current) setSaving(false); });
  }, [toast]);

  // Auto-save on drop
  const handleDragEnd = useCallback(() => {
    dragSrc.current = null;
    saveOrder(orderedRef.current);
  }, [saveOrder]);

  const handleMove = useCallback((idx, delta) => {
    const next = [...orderedRef.current];
    const to = idx + delta;
    if (to < 0 || to >= next.length) return;
    const [item] = next.splice(idx, 1);
    next.splice(to, 0, item);
    orderedRef.current = next;
    setOrdered(next);
    saveOrder(next);
    // Moving the row drops focus; put it back (on the other arrow at either end).
    requestAnimationFrame(() => {
      const find = (d) => contentRef.current?.querySelector(`[data-move="${item.id}:${d}"]:not([disabled])`);
      (find(delta) ?? find(-delta))?.focus();
    });
  }, [saveOrder]);

  // ── Suggest (nothing is written until Apply) ─────────────────────────────────
  const options = useMemo(() => optionsFor(games), [games]);

  const suggestion = useMemo(() => {
    if (mode === 'list') return null;
    const currentIds = ordered.map((g) => g.id);
    const { ids, reasons } = suggestOrder(games, prefs, currentIds);
    const byId = Object.fromEntries(games.map((g) => [g.id, g]));
    return { ids, reasons, games: ids.map((id) => byId[id]), diff: diffOrders(currentIds, ids) };
  }, [mode, games, prefs, ordered]);

  const applySuggestion = async () => {
    if (!suggestion) return;
    setApplying(true);
    try {
      await api.settings.set('backlog_priority', suggestion.ids);
    } catch {
      toast({ title: 'Failed to save the new order', status: 'error', duration: 3000, isClosable: true });
      setApplying(false);
      return;
    }
    setOrdered(suggestion.games);
    try {
      await api.settings.set('backlog_suggest_prefs', prefs);
      toast({ title: 'Order applied', status: 'success', duration: 2000, isClosable: true });
    } catch {
      toast({ title: 'Order applied, but your answers could not be saved', status: 'warning', duration: 4000, isClosable: true });
    }
    setApplying(false);
    setMode('list');
  };

  // Update time_to_beat in local state after inline edit
  const handleTimeUpdated = useCallback((gameId, newTime) => {
    const update = (list) => list.map((g) => g.id === gameId ? { ...g, time_to_beat: newTime } : g);
    setGames((prev) => update(prev));
    setOrdered((prev) => update(prev));
  }, []);

  // ── Stats ─────────────────────────────────────────────────────────────────────
  const gamesWithTTB = games.filter((g) => g.time_to_beat);
  const totalHours   = gamesWithTTB.reduce((s, g) => s + g.time_to_beat, 0);
  const avgHours     = gamesWithTTB.length ? totalHours / gamesWithTTB.length : 0;
  const shortest     = gamesWithTTB.length ? gamesWithTTB.reduce((a, b) => a.time_to_beat < b.time_to_beat ? a : b) : null;

  const contentRef = useRef(null);
  const platformCounts = options.platformCounts;
  const topPlatforms = Object.entries(platformCounts).sort((a, b) => b[1] - a[1]).slice(0, 5);

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="xl" scrollBehavior="inside" isCentered
      initialFocusRef={contentRef} returnFocusOnClose={false}>
      <ModalOverlay />
      <ModalContent
        ref={contentRef}
        tabIndex={-1}
        _focus={{ outline: 'none' }}
        maxW={mode === 'preview' ? '900px' : '680px'}
        mx={4}
      >
        <ModalHeader pb={2}>
          <HStack justify="space-between" align="center" pr={8}>
            <Box>
              <Text fontSize="18px" fontWeight="800" color="var(--color-text-primary)" letterSpacing="-0.02em">
                Examine Backlog
              </Text>
              <Text fontSize="12px" color="var(--color-text-muted)" fontWeight="400" mt={0.5}>
                {loading ? 'Loading…' : `${games.length} game${games.length !== 1 ? 's' : ''} in backlog & wishlist`}
                {saving && <Text as="span" ml={2} fontSize="11px" color="var(--color-accent)">Saving…</Text>}
              </Text>
            </Box>
            <Tooltip label="Suggest an order (preview first)">
              <Button
                size="xs"
                variant="ghost"
                leftIcon={<SuggestIcon />}
                onClick={() => setMode('questionnaire')}
                isDisabled={loading || games.length === 0 || mode !== 'list'}
                color="var(--color-text-muted)"
                _hover={{ color: 'var(--color-text-primary)' }}
              >
                Suggest
              </Button>
            </Tooltip>
          </HStack>
        </ModalHeader>
        <ModalCloseButton top={4} right={4} />

        <ModalBody pb={6}>
          {loading ? (
            <Loading py={12} label="Loading backlog…" />
          ) : games.length === 0 ? (
            <EmptyState
              icon={<FiList size={22} />}
              title="No games in your backlog or wishlist yet."
            />
          ) : mode === 'questionnaire' ? (
            <VStack spacing={4} align="stretch">
              <SuggestQuestionnaire prefs={prefs} options={options} onChange={(p) => setPrefs(normalizePrefs(p))} />
              <Text fontSize="12px" color="var(--color-text-muted)">
                Play next would be: <b style={{ color: 'var(--color-text-primary)' }}>{suggestion?.games[0]?.title || '—'}</b>
              </Text>
              <HStack justify="flex-end">
                <Button size="sm" variant="ghost" onClick={() => setMode('list')}>Cancel</Button>
                <Button size="sm" variant="primary" onClick={() => setMode('preview')}>
                  Preview
                </Button>
              </HStack>
            </VStack>
          ) : mode === 'preview' && suggestion ? (
            <VStack spacing={4} align="stretch">
              <HStack justify="flex-end">
                <Button size="sm" variant="ghost" onClick={() => setMode('list')} isDisabled={applying}>Discard</Button>
                <Button size="sm" variant="secondary" onClick={() => setMode('questionnaire')} isDisabled={applying}>Change answers</Button>
                <Button size="sm" variant="primary" isLoading={applying} onClick={applySuggestion}>
                  Apply
                </Button>
              </HStack>
              <SuggestPreview current={ordered} suggested={suggestion.games} diff={suggestion.diff} reasons={suggestion.reasons} />
            </VStack>
          ) : (
            <VStack spacing={5} align="stretch">
              {/* Stats */}
              <SimpleGrid columns={{ base: 2, sm: 4 }} spacing={2}>
                <StatCard label="Total Games" value={games.length} sub={`${gamesWithTTB.length} with estimates`} />
                <StatCard label="Total Hours" value={fmtHours(totalHours) || '—'} sub="estimated total" accent="var(--color-accent)" />
                <StatCard label="Avg. Per Game" value={avgHours ? fmtHours(avgHours) : '—'} sub="avg time to beat" />
                <StatCard label="Quick Win" value={shortest ? fmtHours(shortest.time_to_beat) : '—'} sub={shortest?.title || 'no data'} accent="var(--color-success)" />
              </SimpleGrid>

              {/* Platform breakdown */}
              {topPlatforms.length > 0 && (
                <Box bg="var(--color-bg-surface)" border="1px solid var(--color-border)" borderRadius="var(--radius-md)" p={3}>
                  <Text fontSize="10px" color="var(--color-text-muted)" fontWeight="600" textTransform="uppercase" letterSpacing="0.08em" mb={2}>
                    By Platform
                  </Text>
                  <HStack spacing={2} flexWrap="wrap">
                    {topPlatforms.map(([platform, count]) => (
                      <HStack key={platform} spacing={1} bg="var(--color-bg-subtle)" border="1px solid var(--color-border)" px={2} py={0.5} borderRadius="var(--radius-xs)">
                        <Box color="var(--color-text-muted)"><ControllerIcon /></Box>
                        <Text fontSize="11px" color="var(--color-text-primary)" fontWeight="600">{platform}</Text>
                        <Text fontSize="11px" color="var(--color-text-muted)">×{count}</Text>
                      </HStack>
                    ))}
                  </HStack>
                </Box>
              )}

              {/* Currently Playing & Pended */}
              {activeGames.length > 0 && (
                <Box
                  bg="var(--color-accent-subtle)"
                  border="1px solid var(--color-accent)"
                  borderRadius="10px"
                  p={3}
                >
                  <HStack spacing={2} mb={3}>
                    {/* Pulsing live dot */}
                    <Box position="relative" w="8px" h="8px" flexShrink={0}>
                      <Box position="absolute" inset={0} borderRadius="full" bg="var(--color-accent)"
                        style={{ animation: 'ping 1.5s cubic-bezier(0,0,0.2,1) infinite', opacity: 0.6 }} />
                      <Box position="absolute" inset={0} borderRadius="full" bg="var(--color-accent)" />
                    </Box>
                    <Text fontSize="11px" fontWeight="700" color="var(--color-accent)"
                      textTransform="uppercase" letterSpacing="0.1em">
                      Now Playing & Pended
                    </Text>
                    <Box
                      ml={1} px={1.5} py={0.5} borderRadius="4px"
                      bg="var(--color-accent)" fontSize="10px"
                      fontWeight="700" color="var(--color-accent-text)"
                    >
                      {activeGames.length}
                    </Box>
                  </HStack>
                  <HStack spacing={3} overflowX="auto" pb={1} align="flex-start"
                    css={{ '&::-webkit-scrollbar': { height: '4px' }, '&::-webkit-scrollbar-thumb': { background: 'var(--color-accent)' } }}>
                    {activeGames.map(g => <ActiveGameCard key={g.id} game={g} />)}
                  </HStack>
                </Box>
              )}


              {/* Play Next callout */}
              {ordered.length > 0 && (() => {
                const top = ordered[0];
                const topPlatforms = getPlatforms(top);
                const topHours = fmtHours(top.time_to_beat);
                return (
                  <Flex
                    gap={4} p={3}
                    bg="var(--color-accent-subtle)"
                    border="1px solid var(--color-border)"
                    borderRadius="var(--radius-md)"
                    align="flex-start"
                  >
                    {/* Large cover card */}
                    <Box
                      as="img"
                      loading="lazy" decoding="async"
                      src={coverSrc(top.cover_url)}
                      alt={top.title}
                      onError={fallbackToGenericCover}
                      w="90px"
                      h="120px"
                      borderRadius="7px"
                      objectFit="cover"
                      flexShrink={0}
                      boxShadow="0 4px 16px rgba(0,0,0,0.35)"
                    />

                    {/* Details */}
                    <Box flex={1} minW={0} pt={0.5}>
                      <HStack spacing={2} mb={1}>
                        <Badge
                          fontSize="8px" px={1.5} py={0.5} borderRadius="3px"
                          textTransform="uppercase" colorScheme="blue"
                        >
                          Play Next
                        </Badge>
                      </HStack>
                      <Text fontSize="16px" fontWeight="800" color="var(--color-text-primary)" noOfLines={2} lineHeight="1.25" mb={2}>
                        {top.title}
                      </Text>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                        {topHours && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                            <Box color="var(--color-accent)" display="flex"><ClockIcon /></Box>
                            <span style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>~{topHours} to beat</span>
                          </div>
                        )}
                        {topPlatforms.length > 0 && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                            <Box color="var(--color-text-muted)" display="flex"><ControllerIcon /></Box>
                            {topPlatforms.slice(0, 3).map((p) => (
                              <span key={p} style={{
                                fontSize: '11px', color: 'var(--color-text-muted)',
                                background: 'var(--color-bg-hover)',
                                padding: '1px 6px', borderRadius: '4px',
                              }}>{p}</span>
                            ))}
                          </div>
                        )}
                        {top.genres?.length > 0 && (
                          <span style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
                            {top.genres.slice(0, 3).join(' · ')}
                          </span>
                        )}
                      </div>
                    </Box>
                  </Flex>
                );
              })()}

              {/* Priority list */}
              <VStack spacing={1.5} align="stretch">
                <Box>
                  <Text fontSize="10px" color="var(--color-text-muted)" fontWeight="600" textTransform="uppercase" letterSpacing="0.08em">
                    Priority Order
                  </Text>
                  <Text fontSize="10px" color="var(--color-text-muted)">
                    Drag rows or use the arrows to reorder — priority saves automatically. Click a row to open its details.
                  </Text>
                </Box>
                {ordered.map((game, idx) => (
                  <PriorityRow
                    key={game.id}
                    game={game}
                    rank={idx + 1}
                    isTop={idx === 0}
                    isLast={idx === ordered.length - 1}
                    onMove={(delta) => handleMove(idx, delta)}
                    onDragStart={() => handleDragStart(idx)}
                    onDragEnter={() => handleDragEnter(idx)}
                    onDragEnd={handleDragEnd}
                    onTimeUpdated={handleTimeUpdated}
                    onOpen={onOpenGame}
                  />
                ))}
              </VStack>
            </VStack>
          )}
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
