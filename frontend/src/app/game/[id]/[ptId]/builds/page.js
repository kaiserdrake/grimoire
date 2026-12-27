'use client';

// The Builds tab: a game's character builds. They belong to the game, not to a
// playthrough, so every playthrough shows the same list. ?build=<id> selects one.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import {
  Button, Flex, IconButton, Modal, ModalOverlay, ModalContent, ModalHeader, ModalBody, ModalCloseButton,
  Tooltip, useToast,
} from '@chakra-ui/react';
import { FiCopy, FiFolder, FiPlus, FiSidebar, FiSliders } from 'react-icons/fi';
import Navbar from '@/components/Navbar';
import GameTabBar from '@/components/GameTabBar';
import SignInPrompt from '@/components/SignInPrompt';
import EmptyState from '@/components/EmptyState';
import HoldToDelete from '@/components/HoldToDelete';
import Loading from '@/components/Loading';
import BuildEditor from '@/components/builds/BuildEditor';
import NewBuildForm from '@/components/builds/NewBuildForm';
import { buildStore, createBuild, useBuildEntry } from '@/components/builds/useBuild';
import { LIMITS, clip, normalizeData } from '@/utils/buildCalc.mjs';
import { useAuth } from '@/context/AuthContext';
import { useLastVisited } from '@/context/LastVisitedContext';
import { api } from '@/utils/api';

function BuildListItem({ gameId, buildId, active, locked, onSelect, onDuplicate, onDelete }) {
  const { build } = useBuildEntry(gameId, buildId);
  if (!build) return null;
  return (
    <div className={`build-list-item${active ? ' active' : ''}`}>
      <button type="button" className="build-list-main" aria-current={active ? 'true' : undefined} onClick={onSelect}>
        <span className="build-list-title-row">
          <FiSliders size={11} style={{ flexShrink: 0, opacity: active ? 1 : 0.65 }} aria-hidden="true" />
          <span className="build-ellipsis build-list-name">{build.name}</span>
        </span>
        <span className="build-ellipsis build-muted build-list-sub">
          {[build.subtitle, new Date(build.updated_at).toLocaleDateString()].filter(Boolean).join(' · ')}
        </span>
      </button>
      {!locked && (
        <>
          <Tooltip label="Duplicate build" hasArrow placement="top" openDelay={300}>
            <IconButton size="xs" variant="ghost" icon={<FiCopy size={12} />} title="Duplicate build"
              aria-label={`Duplicate ${build.name}`} onClick={() => onDuplicate(build)} />
          </Tooltip>
          <HoldToDelete onDelete={() => onDelete(buildId)} />
        </>
      )}
    </div>
  );
}

export default function BuildsPage() {
  const { id: gameId, ptId } = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const { user, loading: authLoading } = useAuth();
  const { recordVisit } = useLastVisited();

  const [game, setGame] = useState(null);
  const [ids, setIds] = useState(null); // null while loading
  const [failed, setFailed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [isMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches);
  // Phones start locked, like Notes and Maps; a build just created is editable.
  const [locked, setLocked] = useState(isMobile);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const wanted = Number(searchParams.get('build')) || null;
  const selected = wanted ?? ids?.[0] ?? null;
  const userId = user?.id;

  const select = useCallback((buildId) => {
    router.replace(buildId ? `?build=${buildId}` : '?', { scroll: false });
    if (isMobile && buildId) setSidebarOpen(false);
  }, [router, isMobile]);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const rows = await api.builds.list(gameId);
      rows.forEach((row) => buildStore.prime(gameId, row));
      setIds(rows.map((row) => row.id));
    } catch {
      setFailed(true);
    }
  }, [gameId]);

  useEffect(() => {
    if (!userId) return;
    load();
    api.games.get(gameId).then(setGame).catch(() => {});
  }, [userId, gameId, load]);

  // Phones show the build picked by the link rather than the list.
  useEffect(() => { if (isMobile && wanted) setSidebarOpen(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (game) recordVisit(gameId, ptId, game.title, game.cover_url);
  }, [game?.id, ptId]); // eslint-disable-line react-hooks/exhaustive-deps

  // "Open data note" leaves for the Notes tab; a new note needs no extra step here.
  const notesApi = useMemo(() => ({
    open: (noteId, notePtId) => router.push(`/game/${gameId}/${notePtId}/notes?fileId=${noteId}`),
    created: () => {},
  }), [router, gameId]);

  const added = (build) => {
    setIds((list) => [...(list ?? []), build.id]);
    setLocked(false);
    setCreating(false);
    select(build.id);
  };

  const duplicate = async (build) => {
    try {
      added(await createBuild(gameId, {
        name: clip(`${build.name} (copy)`, LIMITS.name), subtitle: build.subtitle, data: normalizeData(build.data),
      }));
    } catch (err) {
      toast({ title: 'Could not duplicate', description: err.message, status: 'error', duration: 4000 });
    }
  };

  const remove = async (buildId) => {
    buildStore.drop(gameId, buildId);
    setIds((list) => list.filter((x) => x !== buildId));
    if (buildId === selected) select(null);
    try {
      await api.builds.delete(gameId, buildId);
    } catch (err) {
      toast({ title: 'Could not delete', description: err.message, status: 'error', duration: 4000 });
      load();
    }
  };

  if (authLoading) return (<><Navbar /><Loading /></>);
  if (!user) return (
    <>
      <Navbar />
      <div className="page-container" style={{ textAlign: 'center', paddingTop: '4rem' }}>
        <SignInPrompt>Please sign in to view builds.</SignInPrompt>
      </div>
    </>
  );

  const none = ids !== null && ids.length === 0 && !wanted;
  const showSidebar = !none && (sidebarOpen || !selected);

  return (
    <>
      <Navbar />
      <GameTabBar gameId={gameId} ptId={ptId} hasPlaythroughs={game ? game.playthroughs?.length > 0 : undefined} />
      <div className={`notes-workspace${showSidebar ? '' : ' notes-sidebar-collapsed'}`}>
        {showSidebar && (
          <div className="notes-sidebar">
            <div className="notes-sidebar-header">
              <span className="notes-sidebar-title-btn" title={game?.title} style={{ cursor: 'default' }}>
                <FiFolder size={13} style={{ flexShrink: 0, color: 'var(--color-accent)' }} />
                <span className="notes-sidebar-title-text">{game?.title ?? '…'}</span>
              </span>
            </div>
            <div className="notes-sidebar-tree">
              {(ids ?? []).map((buildId) => (
                <BuildListItem key={buildId} gameId={gameId} buildId={buildId} active={buildId === selected}
                  locked={locked} onSelect={() => select(buildId)} onDuplicate={duplicate} onDelete={remove} />
              ))}
            </div>
            <div className="notes-sidebar-footer">
              {/* With no builds there is no Lock toggle, so creating stays possible. */}
              <button type="button" className="notes-sidebar-footer-btn" onClick={() => setCreating(true)}
                disabled={locked && ids?.length !== 0} title={locked && ids?.length !== 0 ? 'Unlock to add builds' : undefined}>
                <FiPlus size={12} /> New build
              </button>
            </div>
          </div>
        )}

        <div className="notes-editor-area">
          {failed ? (
            <Flex direction="column" gap={2} justify="center" align="center" height="100%">
              <span className="build-muted">Could not load the builds.</span>
              <Button size="sm" variant="secondary" onClick={load}>Retry</Button>
            </Flex>
          ) : ids === null ? (
            <Flex justify="center" align="center" height="100%"><Loading /></Flex>
          ) : none ? (
            <EmptyState icon={<FiSliders size={22} />} title="No builds yet"
              description="Plan a character from your own attributes, equipment and skill trees."
              action={<Button size="sm" variant="primary" onClick={() => setCreating(true)}>Create build</Button>} />
          ) : (
            <>
              {selected ? (
                <BuildEditor key={selected} gameId={gameId} ptId={ptId} buildId={selected} locked={locked}
                  onToggleLock={() => setLocked((v) => !v)} notesApi={notesApi}
                  sidebarToggle={(
                    <Tooltip label={showSidebar ? 'Hide build list' : 'Show build list'} openDelay={400}>
                      <IconButton size="xs" variant="ghost" icon={<FiSidebar size={13} />}
                        aria-label={showSidebar ? 'Hide build list' : 'Show build list'}
                        title={showSidebar ? 'Hide build list' : 'Show build list'}
                        aria-pressed={showSidebar}
                        onClick={() => setSidebarOpen((v) => !v)}
                        style={{ color: showSidebar ? 'var(--color-accent)' : 'var(--color-text-muted)', flexShrink: 0 }} />
                    </Tooltip>
                  )} />
              ) : (
                <div className="notes-editor-topbar build-topbar">
                  <Tooltip label={showSidebar ? 'Hide build list' : 'Show build list'} openDelay={400}>
                    <IconButton size="xs" variant="ghost" icon={<FiSidebar size={13} />}
                      aria-label={showSidebar ? 'Hide build list' : 'Show build list'}
                      title={showSidebar ? 'Hide build list' : 'Show build list'}
                      aria-pressed={showSidebar}
                      onClick={() => setSidebarOpen((v) => !v)}
                      style={{ color: showSidebar ? 'var(--color-accent)' : 'var(--color-text-muted)', flexShrink: 0 }} />
                  </Tooltip>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {creating && (
        <Modal isOpen onClose={() => setCreating(false)} size="sm" isCentered returnFocusOnClose={false}>
          <ModalOverlay />
          <ModalContent mx={3}>
            <ModalHeader fontSize="sm">New build</ModalHeader>
            <ModalCloseButton />
            <ModalBody pb={4}>
              <NewBuildForm onCancel={() => setCreating(false)}
                onCreate={async ({ openEditor, ...input }) => added(await createBuild(gameId, input))} />
            </ModalBody>
          </ModalContent>
        </Modal>
      )}
    </>
  );
}
