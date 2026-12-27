'use client';

import { useState, useEffect, useRef } from 'react';
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalCloseButton,
  ModalBody, Button, Input, HStack, VStack, Text, Image, Box,
  useToast, Tabs, TabList, Tab, TabPanels, TabPanel,
  Badge, FormControl, FormLabel,
} from '@chakra-ui/react';
import EmptyState from '@/components/EmptyState';
import { FiSearch, FiAlertTriangle } from 'react-icons/fi';
import Loading from '@/components/Loading';
import { api } from '@/utils/api';
import { coverSrc, fallbackToGenericCover } from '@/utils/cover';

import { TAG_CONFIG, BacklogIcon, WishlistIcon, FavoriteIcon, DroppedIcon } from '@/constants/tags';

function TagToggle({ value, onChange }) {
  return (
    <HStack spacing={1} flexWrap="wrap">
      {/* 'playing' is a playthrough status, not a game tag (the DB enum rejects it). */}
      {Object.entries(TAG_CONFIG).filter(([key]) => key !== 'playing').map(([key, cfg]) => (
        <Box
          key={key}
          as="button"
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(value === key ? null : key)}
          title={value === key ? `${cfg.label} (click to remove)` : `Mark as ${cfg.label}`}
          px={2} py={1} borderRadius="md" borderWidth="1px"
          display="flex" alignItems="center" gap="5px"
          fontSize="xs" fontWeight="600"
          transition="all 0.15s"
          style={{
            background:  value === key ? cfg.bg     : 'transparent',
            borderColor: value === key ? cfg.border : 'var(--color-border)',
            color:       value === key ? cfg.color  : 'var(--color-text-muted)',
            cursor: 'pointer',
          }}
        >
          <cfg.Icon />
          <span>{cfg.label}</span>
        </Box>
      ))}
    </HStack>
  );
}

export default function AddGameModal({ isOpen, onClose, onAdded }) {
  const toast = useToast();

  const [query,     setQuery]     = useState('');
  const [results,   setResults]   = useState([]);

  const [searching, setSearching] = useState(false);
  const [emptyQuery, setEmptyQuery] = useState(null); // last search that found nothing
  const [tabIndex,  setTabIndex]  = useState(0);
  const [manual,    setManual]    = useState({ title: '', tag: null, cover_url: '' });
  const [adding,    setAdding]    = useState(false);

  const [hasIgdbCredentials, setHasIgdbCredentials] = useState(true);

  useEffect(() => {
  if (!isOpen) return;
  api.igdb.getCredentials().then((creds) => {
    setHasIgdbCredentials(!!creds.igdb_client_id && !!creds.igdb_client_secret);
  }).catch(() => setHasIgdbCredentials(false));
}, [isOpen]);

  const handleSearch = async () => {
    if (!query.trim()) return;
    setSearching(true);
    setResults([]);
    setEmptyQuery(null);
    try {
      const data = await api.igdb.search(query);
      setResults(data);
      if (data.length === 0) setEmptyQuery(query.trim());
    } catch (err) {
      toast({ title: 'Search failed', description: err.message, status: 'error', duration: 4000 });
    } finally {
      setSearching(false);
    }
  };

  const handleAddFromIGDB = async (game, tag) => {
    setAdding(true);
    try {
      const created = await api.games.create({ ...game, tag });
      toast({ title: `"${game.title}" added!`, status: 'success', duration: 2500 });
      onAdded?.(created);
      handleClose();
    } catch (err) {
      toast({ title: 'Error', description: err.message, status: 'error', duration: 4000 });
    } finally {
      setAdding(false);
    }
  };

  const addManuallyInstead = () => {
    if (!emptyQuery.startsWith('id:')) setManual((m) => ({ ...m, title: m.title || emptyQuery }));
    setTabIndex(1);
  };

  const handleAddManual = async (e) => {
    e.preventDefault();
    if (adding) return;
    if (!manual.title.trim()) {
      toast({ title: 'Title is required', status: 'warning', duration: 3000 });
      return;
    }
    setAdding(true);
    try {
      const created = await api.games.create(manual);
      toast({ title: `"${manual.title}" added!`, status: 'success', duration: 2500 });
      onAdded?.(created);
      handleClose();
    } catch (err) {
      toast({ title: 'Error', description: err.message, status: 'error', duration: 4000 });
    } finally {
      setAdding(false);
    }
  };

  const handleClose = () => {
    setQuery('');
    setResults([]);
    setEmptyQuery(null);
    setTabIndex(0);
    setManual({ title: '', tag: null, cover_url: '' });
    onClose();
  };

  const contentRef = useRef(null);

  return (
    <Modal isOpen={isOpen} onClose={handleClose} size="xl" isCentered scrollBehavior="inside"
      initialFocusRef={contentRef} returnFocusOnClose={false}>
      <ModalOverlay />
      <ModalContent ref={contentRef} tabIndex={-1} _focus={{ outline: 'none' }} maxH="85vh">
        <ModalHeader>
          Add Game
        </ModalHeader>

        <ModalCloseButton />
        <ModalBody py={4}>
          <Tabs variant="unstyled" size="sm" index={tabIndex} onChange={setTabIndex}>
            <TabList mb={4}>
              <Tab
                color="var(--color-text-muted)" bg="transparent" borderRadius="md"
                _selected={{ bg: 'var(--color-accent-subtle)', color: 'var(--color-accent)', fontWeight: 600 }}
                _hover={{ color: 'var(--color-text-primary)' }}
              >
              Search IGDB
              </Tab>
              <Tab
                color="var(--color-text-muted)" bg="transparent" borderRadius="md"
                _selected={{ bg: 'var(--color-accent-subtle)', color: 'var(--color-accent)', fontWeight: 600 }}
                _hover={{ color: 'var(--color-text-primary)' }}
              >
              Add Manually
              </Tab>
            </TabList>
            <TabPanels>

            {/* ── IGDB Tab ── */}
            <TabPanel p={0}>
              <VStack spacing={4} align="stretch">
                {!hasIgdbCredentials ? (
                  <Box
                    px={3}
                    py={2}
                    borderRadius="md"
                    bg="var(--color-warning-subtle)"
                    borderWidth="1px"
                    borderColor="var(--color-warning)"
                  >
                    <HStack spacing={2} align="flex-start" color="var(--color-warning)">
                      <Box flexShrink={0} mt="2px"><FiAlertTriangle size={14} /></Box>
                      <Text fontSize="xs" fontWeight="500" m={0}>
                        IGDB credentials not set — game search is unavailable.
                        Go to <strong>Settings → IGDB Integration</strong> to configure them.
                      </Text>
                    </HStack>
                  </Box>
                ) : (
                  <>
                    <HStack>
                      <Input
                        placeholder="Search games on IGDB… or type id:XXXXX"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                        bg="var(--color-bg-subtle)"
                        borderColor="var(--color-border)"
                        _focus={{
                           borderColor: 'var(--color-accent)',
                           boxShadow: '0 0 0 1px var(--color-accent)',
                         }}
                       />
                      <Button
                        variant="primary"
                        onClick={handleSearch}
                        isLoading={searching}
                        leftIcon={<FiSearch size={14} />}
                        flexShrink={0}
                      >
                         Search
                       </Button>
                     </HStack>

                     {searching && <Loading compact label="Searching IGDB…" py={6} />}

                     {!searching && emptyQuery && (
                       <EmptyState compact role="status" icon={<FiSearch size={16} />}
                         title={`No games found for “${emptyQuery}”`}
                         description="Check the spelling, or add it by hand."
                         action={<Button size="xs" variant="secondary" onClick={addManuallyInstead}>Add manually</Button>} />
                     )}

                     {results.map((game) => (
                       <IGDBResultCard
                         key={game.igdb_id}
                         game={game}
                         onAdd={handleAddFromIGDB}
                         adding={adding}
                       />
                     ))}
                   </>
                 )}
               </VStack>
              </TabPanel>

              {/* ── Manual Tab ── */}
              <TabPanel p={0}>
                <VStack as="form" onSubmit={handleAddManual} spacing={3} align="stretch">
                  <FormControl isRequired>
                    <FormLabel fontSize="sm" color="var(--color-text-secondary)" mb={1}>Title</FormLabel>
                    <Input
                      value={manual.title}
                      onChange={(e) => setManual({ ...manual, title: e.target.value })}
                      bg="var(--color-bg-subtle)"
                      borderColor="var(--color-border)"
                      _focus={{ borderColor: 'var(--color-accent)', boxShadow: '0 0 0 1px var(--color-accent)' }}
                    />
                  </FormControl>
                  <FormControl>
                    <FormLabel fontSize="sm" color="var(--color-text-secondary)" mb={1}>Cover URL (optional)</FormLabel>
                    <Input
                      value={manual.cover_url}
                      onChange={(e) => setManual({ ...manual, cover_url: e.target.value })}
                      bg="var(--color-bg-subtle)"
                      borderColor="var(--color-border)"
                      _focus={{ borderColor: 'var(--color-accent)', boxShadow: '0 0 0 1px var(--color-accent)' }}
                    />
                  </FormControl>
                  <TagToggle value={manual.tag} onChange={(t) => setManual({ ...manual, tag: t })} />
                  <Button type="submit" variant="primary" isLoading={adding}>
                    Add Game
                  </Button>
                </VStack>
              </TabPanel>

            </TabPanels>

          </Tabs>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}

// ── IGDB Result Card ──────────────────────────────────────────────────────────
// Uses plain div/span instead of Chakra Text (<p>) to avoid browser default margins

function IGDBResultCard({ game, onAdd, adding }) {
  const [tag, setTag] = useState(null);

  const firstRelease = game.releases?.find((r) => r.date)?.date;
  const year         = firstRelease ? new Date(firstRelease).getFullYear() : null;
  const devPub       = [game.developer, game.publisher].filter(Boolean).join(' · ');
  const metaLine     = [year, devPub, game.time_to_beat ? `~${game.time_to_beat}h` : null].filter(Boolean).join(' · ');

  return (
    <Box
      p={3} borderRadius="md"
      borderWidth="1px" borderColor="var(--color-border-subtle)"
      bg="var(--color-bg-subtle)"
      _hover={{ borderColor: 'var(--color-border)', bg: 'var(--color-bg-hover)' }}
      transition="all 0.15s"
    >
      <HStack spacing={3} align="start">
        <Image loading="lazy" decoding="async" src={coverSrc(game.cover_url)} alt={game.title} onError={fallbackToGenericCover}
          w="52px" h="70px" objectFit="cover" borderRadius="sm" flexShrink={0}
        />

        {/* Info — plain divs/spans, no <p> default margins */}
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, gap: '4px' }}>
          <span style={{ fontWeight: 600, fontSize: '0.875rem', lineHeight: '1.3', color: 'var(--color-text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {game.title}
          </span>


          {metaLine && (
            <span style={{ fontSize: '0.75rem', lineHeight: '1.4', color: 'var(--color-text-muted)' }}>
              {metaLine}
            </span>
          )}

          {game.genres?.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
              {game.genres.slice(0, 3).map((g) => (
                <Badge key={g} fontSize="0.6rem" variant="subtle"
                  style={{ background: 'var(--color-accent-subtle)', color: 'var(--color-accent)' }}
                >{g}</Badge>
              ))}
            </div>
          )}

          {game.releases?.length > 0 && (
            <span style={{ fontSize: '0.72rem', lineHeight: '1.4', color: 'var(--color-text-muted)' }}>
              {[...new Set(game.releases.map(r => r.platform).filter(Boolean))].join(' · ')}
            </span>
          )}

          {game.summary && (
            <span style={{ fontSize: '0.75rem', lineHeight: '1.5', color: 'var(--color-text-muted)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
              {game.summary}
            </span>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '2px' }}>
            <TagToggle value={tag} onChange={setTag} />
            <Button size="xs"
              variant="primary"
              isLoading={adding}
              onClick={() => onAdd(game, tag)}
            >
              Add
            </Button>
          </div>
        </div>
      </HStack>
    </Box>
  );
}
