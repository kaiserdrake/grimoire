'use client';

// A build's sections in order, shared by the ```build embed and the editor.
// Half-width sections sit side by side where there is room.
//   canPlay    gear, ranks and node positions can change
//   canDefine  sections and their contents can be added, changed and removed
//   onChange   (fn) => void, fn(data) returns the new data
//   note       the cache entry of the build's data note
//   notesApi   { open(noteId, ptId), created(ptId, file), ptId? () } for data notes
//   noteSlot   where the data note's controls go (with canDefine)
// The Build Library is hosted here: the sections and the note bar open it with
// openLibrary(where to start, the element that gets the focus back).

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  AlertDialog, AlertDialogBody, AlertDialogContent, AlertDialogFooter, AlertDialogHeader, AlertDialogOverlay,
  Button, IconButton, Tooltip,
} from '@chakra-ui/react';
import { FiAlertTriangle, FiArrowDown, FiArrowUp, FiColumns, FiGrid, FiList, FiShare2, FiSquare, FiTrash2 } from 'react-icons/fi';
import BuildField, { anyText } from '@/components/builds/BuildField';
import BuildNoteBar, { giveFocusBack } from '@/components/builds/BuildNoteBar';
import AttributesSection from '@/components/builds/AttributesSection';
import EquipmentSection from '@/components/builds/EquipmentSection';
import SkillTreeSection from '@/components/builds/SkillTreeSection';
import {
  LIMITS, SECTION_LABELS, SECTION_TYPES, addSection, moveSection, removeSection, updateSection,
} from '@/utils/buildCalc.mjs';

const BuildLibrary = dynamic(() => import('@/components/builds/BuildLibrary'), { ssr: false });

const BODIES = { attributes: AttributesSection, equipment: EquipmentSection, skills: SkillTreeSection };
const ICONS = { attributes: FiList, equipment: FiGrid, skills: FiShare2 };

function SectionHeader({ section, index, count, canDefine, onChange, onRemove }) {
  const Icon = ICONS[section.type];
  const title = section.title || SECTION_LABELS[section.type];
  if (!canDefine) {
    return (
      <div className="build-section-head">
        <Icon size={12} style={{ color: 'var(--color-accent)', flexShrink: 0 }} aria-hidden="true" />
        <span className="build-pane-label">{title}</span>
      </div>
    );
  }
  const half = section.width === 'half';
  const widthLabel = half ? 'Half width — click for full' : 'Full width — click for half';
  return (
    <div className="build-section-head">
      <Icon size={12} style={{ color: 'var(--color-accent)', flexShrink: 0 }} aria-hidden="true" />
      <BuildField className="build-section-title" label="Section title" placeholder={SECTION_LABELS[section.type]}
        value={section.title} parse={anyText} maxLength={LIMITS.title}
        onCommit={(value) => onChange((d) => updateSection(d, section.id, { title: value }))} />
      <Tooltip label={widthLabel} hasArrow placement="top" openDelay={300}>
        <IconButton size="xs" variant="ghost" flexShrink={0}
          icon={half ? <FiColumns size={12} /> : <FiSquare size={12} />}
          title={widthLabel}
          aria-label={`Width: ${half ? 'half' : 'full'}. Switch`}
          onClick={() => onChange((d) => updateSection(d, section.id, { width: half ? 'full' : 'half' }))} />
      </Tooltip>
      <Tooltip label={`Move ${title} up`} hasArrow placement="top" openDelay={300}>
        <IconButton size="xs" variant="ghost" icon={<FiArrowUp size={12} />}
          aria-label={`Move ${title} up`} title={`Move ${title} up`}
          isDisabled={index === 0} onClick={() => onChange((d) => moveSection(d, section.id, -1))} />
      </Tooltip>
      <Tooltip label={`Move ${title} down`} hasArrow placement="top" openDelay={300}>
        <IconButton size="xs" variant="ghost" icon={<FiArrowDown size={12} />}
          aria-label={`Move ${title} down`} title={`Move ${title} down`}
          isDisabled={index === count - 1} onClick={() => onChange((d) => moveSection(d, section.id, 1))} />
      </Tooltip>
      <Tooltip label={`Remove ${title}`} hasArrow placement="top" openDelay={300}>
        <IconButton size="xs" variant="ghost" icon={<FiTrash2 size={12} />}
          aria-label={`Remove ${title}`} title={`Remove ${title}`}
          _hover={{ color: 'var(--color-danger)', bg: 'var(--color-bg-hover)' }}
          onClick={() => onRemove(section)} />
      </Tooltip>
    </div>
  );
}

function ConfirmRemove({ section, onConfirm, onCancel }) {
  const cancelRef = useRef(null);
  return (
    <AlertDialog isOpen onClose={onCancel} leastDestructiveRef={cancelRef} isCentered>
      <AlertDialogOverlay />
      <AlertDialogContent mx={3}>
        <AlertDialogHeader fontSize="sm">Remove {section.title || SECTION_LABELS[section.type]}?</AlertDialogHeader>
        <AlertDialogBody fontSize="sm">
          Everything in this section goes with it. The build data note is not touched.
        </AlertDialogBody>
        <AlertDialogFooter gap={2}>
          <Button size="sm" variant="ghost" ref={cancelRef} onClick={onCancel}>Cancel</Button>
          <Button size="sm" variant="danger" onClick={onConfirm}>Remove section</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export default function BuildSheet({
  gameId, ptId, data, note, totals, canPlay, canDefine, onChange, notesApi, emptyAction, noteSlot,
}) {
  const [removing, setRemoving] = useState(null);
  const [library, setLibrary] = useState(null); // where it starts, or null while closed
  const libraryOpener = useRef(null);
  useEffect(() => { if (!canDefine) setRemoving(null); }, [canDefine]);
  // A locked build writes nothing, the note included.
  useEffect(() => { if (!canPlay) setLibrary(null); }, [canPlay]);
  const openLibrary = (start, opener) => {
    libraryOpener.current = opener ?? null;
    setLibrary(start);
  };
  const { noteId } = data;
  return (
    <div className="build-sheet-wrap">
      {canDefine && (
        <BuildNoteBar gameId={gameId} ptId={ptId} data={data} note={note} onChange={onChange}
          notesApi={notesApi} openLibrary={openLibrary} slot={noteSlot} />
      )}
      {note?.status === 'missing' && (
        <div className="build-warning build-sheet-note">
          <FiAlertTriangle size={12} aria-hidden="true" />The build data note is missing or was deleted.
        </div>
      )}
      {data.sections.length === 0 && (
        <div className="build-empty build-empty-sheet">This build has no sections yet. {emptyAction}</div>
      )}
      {totals.missing > 0 && (
        <div className="build-warning build-sheet-note">
          <FiAlertTriangle size={12} aria-hidden="true" />
          {totals.missing === 1 ? '1 entry is' : `${totals.missing} entries are`} missing from the build data, so totals
          leave {totals.missing === 1 ? 'it' : 'them'} out.
        </div>
      )}
      {totals.loading && <div className="build-muted build-sheet-note">Loading the build data note…</div>}
      <div className="build-sheet">
        {data.sections.map((section, i) => {
          const Body = BODIES[section.type];
          return (
            <section key={section.id} className={`build-section${section.width === 'half' ? ' half' : ''}`}
              aria-label={section.title || SECTION_LABELS[section.type]}>
              <SectionHeader section={section} index={i} count={data.sections.length} canDefine={canDefine}
                onChange={onChange} onRemove={setRemoving} />
              <Body gameId={gameId} ptId={ptId} section={section} data={data} note={note} totals={totals}
                canPlay={canPlay} canDefine={canDefine} onChange={onChange} notesApi={notesApi} openLibrary={openLibrary} />
            </section>
          );
        })}
      </div>
      {canDefine && (
        <div className="build-add-section">
          <span className="build-muted">Add section</span>
          {SECTION_TYPES.map((type) => {
            const Icon = ICONS[type];
            return (
              <Button key={type} size="xs" variant="ghost" leftIcon={<Icon size={12} />}
                isDisabled={data.sections.length >= LIMITS.sections}
                style={{ color: 'var(--color-text-secondary)', border: '1px dashed var(--color-border)' }}
                onClick={() => onChange((d) => addSection(d, type))}>
                {SECTION_LABELS[type]}
              </Button>
            );
          })}
        </div>
      )}
      {library && canPlay && noteId && (
        <BuildLibrary gameId={gameId} noteId={noteId} data={data} stats={totals.stats} initial={library}
          onChange={onChange} finalFocusRef={libraryOpener}
          onClose={() => { setLibrary(null); giveFocusBack(libraryOpener); }}
          onOpenNote={notesApi && note?.status === 'ok'
            ? () => { setLibrary(null); notesApi.open(noteId, note.ptId); } : undefined} />
      )}
      {removing && canDefine && (
        <ConfirmRemove section={removing} onCancel={() => setRemoving(null)}
          onConfirm={() => { onChange((d) => removeSection(d, removing.id)); setRemoving(null); }} />
      )}
    </div>
  );
}
