'use client';

import dynamic from 'next/dynamic';
import { cellIndexAt, lineOffset, tableColumnInsertion, tableRowInsertion, replacePreviewRange } from '@/utils/noteEdits.mjs';
import { memo, useSyncExternalStore, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Flex, HStack, Text, Button, Spinner, useToast, IconButton, Box, Tooltip,
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalCloseButton, ModalBody,
  Tabs, TabList, Tab, TabPanels, TabPanel, Input, FormControl, FormLabel,
  ModalFooter, VStack,
  Popover, PopoverTrigger, PopoverContent, PopoverBody, Portal,
  Menu, MenuButton, MenuList, MenuItem, MenuItemOption, MenuOptionGroup, MenuDivider,
} from '@chakra-ui/react';
import {
  FiSave, FiPlus, FiFileText, FiFolder, FiHelpCircle, FiBold, FiItalic,
  FiCode, FiList, FiMinus, FiImage, FiUpload, FiLink, FiGrid, FiEye, FiEdit3,
  FiMap, FiTag, FiSearch, FiLayers, FiLock, FiUnlock, FiCamera, FiCheckSquare,
  FiColumns, FiPlusSquare, FiSidebar, FiCheckCircle, FiChevronRight, FiChevronDown,
  FiCpu, FiBookmark, FiSliders, FiMoreVertical,
} from 'react-icons/fi';
import Loading from '@/components/Loading';
import { interactiveProps } from '@/utils/a11y.mjs';
import ShareLinkControls, { ShareLinkMenuItems } from '@/components/ShareLinkControls';
import SidebarDrawer from '@/components/SidebarDrawer';
import { useIsMobile } from '@/components/useIsMobile';
import SignInPrompt from '@/components/SignInPrompt';
import Navbar from '@/components/Navbar';
import { loadGameFiles, prepareNoteRead } from '@/utils/gameFiles.mjs';
import HoldToDelete from '@/components/HoldToDelete';
import { GameDetailModal, CameraCapture } from '@/components/LazyModals';
import RecentDrawer from '@/components/RecentDrawer';
import SidebarSortControl, { useSidebarSort } from '@/components/SidebarSortControl';
import GameTabBar from '@/components/GameTabBar';
import { captureCameraFrame } from '@/utils/camera';
import { useAuth } from '@/context/AuthContext';
import { api, getApiBase } from '@/utils/api';
import { copyText } from '@/utils/clipboard';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLastVisited } from '@/context/LastVisitedContext';
import { useTabState } from '@/context/TabStateContext';
import { ptSidebarLabel } from '@/utils/playthroughs';
import { detectGamepad, GAMEPAD_MAP, PICKER_SECTIONS } from '@/utils/gamepad';
import { buildIconMap, iconTokenFor, normalizeIcon } from '@/utils/noteIcons';
import NoteTable from '@/components/NoteTable';
import { slugify, withHeadingSlugs } from '@/utils/headings';
import TierList from '@/components/TierList';
import MapEmbed from '@/components/MapEmbed';
import MapEmbedPicker from '@/components/MapEmbedPicker';
import BuildEmbed from '@/components/BuildEmbed';
import BuildEmbedPicker from '@/components/BuildEmbedPicker';
import { formatBuildBlock, formatMapBlock, retargetBuildBlock, retargetMapBlock } from '@/utils/embedBlocks.mjs';

const NotePreview = dynamic(() => import('@/components/NotePreview'));
const BuildEditorModal = dynamic(() => import('@/components/builds/BuildEditorModal'), { ssr: false });

function SourceEditor({ session, textareaRef, ...props }) {
  const { content } = useSyncExternalStore(session.subscribe, session.current, session.current);
  return <textarea {...props} ref={textareaRef} value={content} />;
}

// ── Markdown editor helpers ───────────────────────────────────────────────────
function insertAtCursor(textarea, before, after = '', placeholder = '') {
  const start = textarea.selectionStart;
  const end   = textarea.selectionEnd;
  const selected = textarea.value.slice(start, end) || placeholder;
  const inserted = before + selected + after;
  textarea.focus();
  document.execCommand('insertText', false, inserted);
  const newStart = start + before.length;
  const newEnd   = newStart + selected.length;
  textarea.setSelectionRange(newStart, newEnd);
}

// Textarea wrappers: edit through execCommand so Ctrl+Z undoes them.
const caretLine = (ta) => ta.value.slice(0, ta.selectionStart).split('\n').length - 1;

function insertTableRow(textarea) {
  const res = tableRowInsertion(textarea.value, caretLine(textarea));
  if (!res) return false;
  textarea.focus();
  textarea.setSelectionRange(res.insertAt, res.insertAt);
  document.execCommand('insertText', false, res.insert);
  textarea.setSelectionRange(res.caret, res.caret);
  return true;
}

function insertTableColumn(textarea, kind) {
  const at = caretLine(textarea);
  const lines = textarea.value.split('\n');
  const col = textarea.selectionStart - lineOffset(lines, at);
  const res = tableColumnInsertion(textarea.value, at, cellIndexAt(lines[at] ?? '', col), kind);
  if (!res) return false;
  textarea.focus();
  textarea.setSelectionRange(res.start, res.end);
  document.execCommand('insertText', false, res.replacement);
  textarea.setSelectionRange(...res.select);
  return true;
}

// Inline React component to render a single button (used in picker)
function GpBtn({ canonical, platform }) {
  const map = GAMEPAD_MAP[platform] || GAMEPAD_MAP.playstation;
  const btn = map[canonical] || { glyph: canonical, cls: 'gp-btn-pill' };
  return <span className={btn.cls}>{btn.glyph}</span>;
}

// Toolbar picker popover
function GamepadPicker({ platform, onInsert, onClose }) {
  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 300,
        background: 'rgba(0,0,0,0.4)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        backdropFilter: 'blur(2px)',
      }}
      onMouseDown={onClose}
    >
      <div
        className="gp-picker"
        style={{ position: 'static', boxShadow: '0 8px 32px rgba(0,0,0,0.3)' }}
        onMouseDown={e => e.stopPropagation()}
      >
        {PICKER_SECTIONS.map(sec => (
          <div key={sec.label}>
            <div className="gp-picker-section">{sec.label}</div>
            <div className="gp-picker-row">
              {sec.btns.map(canonical => {
                const map = GAMEPAD_MAP[platform] || GAMEPAD_MAP.playstation;
                const btn = map[canonical] || { html: `<span class="gp-btn-pill">${canonical}</span>` };
                return (
                  <button key={canonical} className="gp-picker-btn"
                    onMouseDown={(e) => { e.preventDefault(); onInsert(canonical); }}>
                    <span dangerouslySetInnerHTML={{ __html: btn.html }} />
                    <span className="gp-picker-label">{canonical}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Note icon preset picker ─────────────────────────────────────────────────
function NoteIconPicker({ iconGroups, apiBase, onInsert, onClose }) {
  const groups = (iconGroups || []).filter(g => (g.icons || []).length > 0);
  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 300,
        background: 'rgba(0,0,0,0.4)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        backdropFilter: 'blur(2px)',
      }}
      onMouseDown={onClose}
    >
      <div
        className="gp-picker"
        style={{ position: 'static', boxShadow: '0 8px 32px rgba(0,0,0,0.3)' }}
        onMouseDown={e => e.stopPropagation()}
      >
        {groups.length === 0 ? (
          <div style={{ padding: '0.5rem 0.25rem', maxWidth: '240px' }}>
            <div style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
              No icon presets yet.
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)', marginTop: '2px' }}>
              Add icon groups in the Settings tab.
            </div>
          </div>
        ) : groups.map(g => (
          <div key={g.name}>
            <div className="gp-picker-section">{g.name}</div>
            <div className="gp-picker-row">
              {g.icons.map((icon, i) => {
                const { url, name, code } = normalizeIcon(icon, i);
                const token = iconTokenFor(g.name, code);
                return (
                  <button key={token} className="gp-picker-btn" title={name || token}
                    onMouseDown={(e) => { e.preventDefault(); onInsert(token); }}>
                    <img
                      className="note-icon"
                      src={url.startsWith('http') ? url : `${apiBase}${url}`}
                      alt={name || token}
                      style={{ height: '26px' }}
                      draggable={false}
                    />
                    <span className="gp-picker-label">{name || token}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Image Upload Modal ────────────────────────────────────────────────────────
function ImageUploadModal({ isOpen, onClose, onInsert, gameId }) {
  const toast = useToast();

  const [tabIndex,     setTabIndex]     = useState(0);   // 0=existing, 1=upload, 2=url, 3=camera
  const [file,         setFile]         = useState(null);
  const [url,          setUrl]          = useState('');
  const [uploading,    setUploading]    = useState(false);
  const [existing,     setExisting]     = useState(null);
  const [loadingExist, setLoadingExist] = useState(false);
  const [apiBase,      setApiBase]      = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setLoadingExist(true);
    api.attachments.list(gameId, 'notes')
      .then(data => setExisting(data))
      .catch(() => setExisting([]))
      .finally(() => setLoadingExist(false));
    getApiBase().then(setApiBase).catch(() => {});
  }, [isOpen, gameId]);

  const reset = () => { setFile(null); setUrl(''); setTabIndex(0); setExisting(null); };
  const handleClose = () => { reset(); onClose(); };

  const handlePickExisting = (att) => {
    const label = att.original_name || att.filename;
    onInsert(`![${label}](${apiBase}${att.url})`)
    handleClose();
  };

  const handleInsert = async () => {
    setUploading(true);
    let inserted = null;
    try {
      const attachment = (tabIndex === 1 || tabIndex === 3)
        ? await api.attachments.upload(gameId, 'notes', file)
        : await api.attachments.fromUrl(gameId, 'notes', url.trim());

      const label = attachment.original_name || 'image';
      inserted = `![${label}](${apiBase}${attachment.url})`;
    } catch (err) {
      toast({ title: 'Upload failed', description: err.message, status: 'error', duration: 4000 });
    } finally {
      setUploading(false);
      if (inserted) { onInsert(inserted); handleClose(); }
    }
  };

  const canInsert = (tabIndex === 1 || tabIndex === 3) ? !!file : tabIndex === 2 ? !!url.trim() : false;

  const contentRef = useRef(null);
  return (
    <Modal isOpen={isOpen} onClose={handleClose} isCentered size="md"
      initialFocusRef={contentRef} returnFocusOnClose={false}>
      <ModalOverlay />
      <ModalContent ref={contentRef} tabIndex={-1} _focus={{ outline: 'none' }}>
        <ModalHeader fontSize="0.95rem">
          Insert Image
        </ModalHeader>
        <ModalCloseButton />
        <ModalBody py={4}>
          <Tabs index={tabIndex} onChange={next => { setFile(null); setTabIndex(next); }} size="sm" variant="unstyled">
            <TabList mb={3}>
              <Tab fontSize="xs" color="var(--color-text-muted)" bg="transparent" borderRadius="md"
                _selected={{ bg: 'var(--color-accent-subtle)', color: 'var(--color-accent)', fontWeight: 600 }}
                _hover={{ color: 'var(--color-text-primary)' }}>
                <HStack spacing={1}><FiImage size={11} /><span>Existing</span></HStack>
              </Tab>
              <Tab fontSize="xs" color="var(--color-text-muted)" bg="transparent" borderRadius="md"
                _selected={{ bg: 'var(--color-accent-subtle)', color: 'var(--color-accent)', fontWeight: 600 }}
                _hover={{ color: 'var(--color-text-primary)' }}>
                <HStack spacing={1}><FiUpload size={11} /><span>Upload</span></HStack>
              </Tab>
              <Tab fontSize="xs" color="var(--color-text-muted)" bg="transparent" borderRadius="md"
                _selected={{ bg: 'var(--color-accent-subtle)', color: 'var(--color-accent)', fontWeight: 600 }}
                _hover={{ color: 'var(--color-text-primary)' }}>
                <HStack spacing={1}><FiLink size={11} /><span>From URL</span></HStack>
              </Tab>
              <Tab fontSize="xs" color="var(--color-text-muted)" bg="transparent" borderRadius="md"
                _selected={{ bg: 'var(--color-accent-subtle)', color: 'var(--color-accent)', fontWeight: 600 }}
                _hover={{ color: 'var(--color-text-primary)' }}>
                <HStack spacing={1}><FiCamera size={11} /><span>Camera</span></HStack>
              </Tab>
            </TabList>
            <TabPanels>
              <TabPanel p={0}>
                {loadingExist ? (
                  <Box display="flex" justifyContent="center" py={6}>
                    <Spinner size="sm" style={{ color: 'var(--color-accent)' }} />
                  </Box>
                ) : existing && existing.length === 0 ? (
                  <Box py={6} textAlign="center">
                    <Text fontSize="sm" style={{ color: 'var(--color-text-muted)', fontStyle: 'italic' }}>
                      No images uploaded yet for this game&apos;s notes.
                    </Text>
                    <Text fontSize="xs" mt={1} style={{ color: 'var(--color-text-muted)' }}>
                      Use the Upload or From URL tab to add one.
                    </Text>
                  </Box>
                ) : (
                  <Box maxH="260px" overflowY="auto" display="grid" gridTemplateColumns="repeat(3, 1fr)" gap={2}
                    sx={{ '&::-webkit-scrollbar': { width: '4px' }, '&::-webkit-scrollbar-thumb': { background: 'var(--color-border)' } }}>
                    {(existing || []).map(att => (
                      <Box key={att.id} as="button" onClick={() => handlePickExisting(att)}
                        borderRadius="md" overflow="hidden"
                        style={{
                          background: 'var(--color-bg-subtle)', border: '1px solid var(--color-border-subtle)',
                          cursor: 'pointer', padding: 0, display: 'flex', flexDirection: 'column',
                          alignItems: 'stretch', transition: 'border-color 0.1s',
                        }}
                        _hover={{ borderColor: 'var(--color-accent)' }}>
                        <Box h="72px" overflow="hidden" style={{ background: 'var(--color-bg-page)' }}>
                          <img src={`${apiBase}${att.url}`}
                            alt={att.original_name || att.filename}
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        </Box>
                        <Box px={1} py={0.5}>
                          <Text fontSize="9px" noOfLines={1} style={{ color: 'var(--color-text-muted)', textAlign: 'left' }}>
                            {att.original_name || att.filename}
                          </Text>
                        </Box>
                      </Box>
                    ))}
                  </Box>
                )}
              </TabPanel>
              <TabPanel p={0}>
                <Box as="label" htmlFor="note-img-upload"
                  display="flex" flexDirection="column" alignItems="center" justifyContent="center"
                  py={6} cursor="pointer"
                  style={{
                    background: 'var(--color-bg-subtle)', border: '2px dashed var(--color-border)',
                    borderRadius: 'var(--radius-md)', color: 'var(--color-text-muted)',
                  }}>
                  <FiUpload size={22} style={{ marginBottom: '0.4rem' }} />
                  <Text fontSize="sm">{file ? file.name : 'Click to select an image'}</Text>
                  <Text fontSize="xs" mt={0.5}>PNG, JPG, WebP, GIF</Text>
                  <input id="note-img-upload" type="file" accept="image/png,image/jpeg,image/webp,image/gif"
                    style={{ display: 'none' }} onChange={e => setFile(e.target.files[0] || null)} />
                </Box>
              </TabPanel>
              <TabPanel p={0}>
                <VStack spacing={2} align="stretch">
                  <Input value={url} onChange={e => setUrl(e.target.value)}
                    placeholder="https://example.com/image.png" size="sm"
                    style={{ background: 'var(--color-bg-subtle)', borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' }} />
                  <Text fontSize="xs" style={{ color: 'var(--color-text-muted)' }}>
                    Image will be downloaded and hosted locally.
                  </Text>
                </VStack>
              </TabPanel>
              <TabPanel p={0}>
                {isOpen && tabIndex === 3 && <CameraCapture active onCapture={setFile} />}
              </TabPanel>
            </TabPanels>
          </Tabs>
        </ModalBody>
        {tabIndex > 0 && (
          <ModalFooter style={{ borderTop: '1px solid var(--color-border-subtle)' }}>
            <HStack spacing={2}>
              <Button size="sm" variant="ghost" onClick={handleClose}>Cancel</Button>
              <Button size="sm" isLoading={uploading} loadingText="Uploading…" spinnerPlacement="start"
                isDisabled={!canInsert} onClick={handleInsert}
                style={{ background: 'var(--color-accent)', color: 'var(--color-accent-text)', border: 'none' }}>
                Insert
              </Button>
            </HStack>
          </ModalFooter>
        )}
      </ModalContent>
    </Modal>
  );
}

// Inline markdown editor for one block. Blur or Ctrl/Cmd+Enter commits, Escape
// cancels. Grows with its content. `taRef` exposes the textarea to the toolbar;
// while `holdRef.current` is set (a toolbar picker or the image modal is open) a
// blur doesn't commit. `onReady` fires once it's mounted and focused.
function BlockEditor({ initial, onCommit, onCancel, placeholder, taRef, holdRef, onReady }) {
  const [val, setVal] = useState(initial);
  const ref  = useRef(null);
  const done = useRef(false);

  useEffect(() => {
    const ta = ref.current;
    if (!ta) return;
    if (taRef) taRef.current = ta;
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
    onReady?.();
    return () => { if (taRef && taRef.current === ta) taRef.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const ta = ref.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${ta.scrollHeight + 2}px`;
  }, [val]);

  const finish = (commit) => {
    if (done.current) return;
    done.current = true;
    if (commit) onCommit(val); else onCancel();
  };

  return (
    <textarea
      ref={ref}
      className="notes-block-editor"
      value={val}
      rows={1}
      spellCheck
      placeholder={placeholder}
      onChange={(e) => setVal(e.target.value)}
      onBlur={() => { if (!holdRef?.current) finish(true); }}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
        else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); finish(true); }
      }}
    />
  );
}

// ── Table of contents helpers ─────────────────────────────────────────────
function extractHeadings(markdown) {
  const lines = markdown.split('\n');
  return lines.reduce((acc, line) => {
    const m = line.match(/^(#{1,3})\s+(.+)/);
    if (m) acc.push({ level: m[1].length, text: m[2].trim() });
    return acc;
  }, []);
}

// ── Markdown toolbar ──────────────────────────────────────────────────────────
// `ensureTarget(fn, wrap)` runs fn once `textareaRef` points at a textarea
// (render-edit opens a new block first when none is being edited, or applies an
// inline `wrap` such as bold straight to text selected in the preview). `onPopover(open)` reports a
// picker opening/closing, so render-edit can keep its block open meanwhile.
// `onPreviewTable(kind)` handles "Add table row/column" when there's no textarea
// to act on (render-edit), using the table cell last clicked in the preview.
const MarkdownToolbar = memo(function MarkdownToolbar({ textareaRef, onChange, onOpenImageModal, platform, iconGroups, apiBase,
  ensureTarget = (fn) => fn(), onPopover, onPreviewTable, gameId, onOpenBuild }) {
  const apply = (before, after = '', placeholder = '') => ensureTarget(() => {
    if (!textareaRef.current) return;
    insertAtCursor(textareaRef.current, before, after, placeholder);
    onChange(textareaRef.current.value);
  }, after ? { before, after } : null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [mapPickerOpen, setMapPickerOpen] = useState(false);
  const [buildPickerOpen, setBuildPickerOpen] = useState(false);

  const tableAction = (kind) => {
    const ta = textareaRef.current;
    if (ta?.tagName === 'TEXTAREA') {
      if (kind === 'row' ? insertTableRow(ta) : insertTableColumn(ta, kind)) onChange(ta.value);
      return;
    }
    onPreviewTable?.(kind);
  };

  const openPicker = (setOpen) => ensureTarget(() => { onPopover?.(true); setOpen(true); });
  const closePicker = (setOpen) => { setOpen(false); onPopover?.(false); };

  const insertBtn = (canonical) => {
    if (textareaRef.current) {
      insertAtCursor(textareaRef.current, `:btn[${canonical}]`);
      onChange(textareaRef.current.value);
    }
    closePicker(setPickerOpen);
  };

  const insertIcon = (token) => {
    if (textareaRef.current) {
      insertAtCursor(textareaRef.current, `:icon[${token}]`);
      onChange(textareaRef.current.value);
    }
    closePicker(setIconPickerOpen);
  };

  const insertMap = (choice) => {
    if (textareaRef.current) {
      insertAtCursor(textareaRef.current, `\n${formatMapBlock(choice)}\n`);
      onChange(textareaRef.current.value);
    }
    closePicker(setMapPickerOpen);
  };

  const insertBuild = (buildId, { openEditor } = {}) => {
    if (textareaRef.current) {
      insertAtCursor(textareaRef.current, `\n${formatBuildBlock(buildId)}\n`);
      onChange(textareaRef.current.value);
    }
    closePicker(setBuildPickerOpen);
    if (openEditor) onOpenBuild?.(buildId);
  };

  const ITEMS = [
    { icon: <FiBold size={12} />,   label: 'Bold',        action: () => apply('**', '**', 'bold text') },
    { icon: <FiItalic size={12} />, label: 'Italic',      action: () => apply('*', '*', 'italic text') },
    { icon: <FiCode size={12} />,   label: 'Inline code', action: () => apply('`', '`', 'code') },
    null,
    { icon: <FiList size={12} />,   label: 'Bullet list', action: () => apply('- ', '', 'list item') },
    { icon: <span style={{ fontSize: '0.65rem', fontWeight: 700 }}>H1</span>, label: 'Heading 1', action: () => apply('# ', '', 'Heading') },
    { icon: <span style={{ fontSize: '0.65rem', fontWeight: 700 }}>H2</span>, label: 'Heading 2', action: () => apply('## ', '', 'Heading') },
    { icon: <FiMinus size={12} />,  label: 'Divider',     action: () => apply('\n---\n') },
    null,
    { icon: <FiImage size={12} />,  label: 'Insert image', action: onOpenImageModal },
    null,
    { icon: <FiGrid size={12} />,   label: 'Insert table', action: () => apply(
      '\n| Column 1 | Column 2 | Column 3 |\n| --- | --- | --- |\n| ',
      ' | cell | cell |\n',
      'cell'
    )},
    { icon: <FiSearch size={12} />, label: 'Insert searchable table', action: () => apply(
      '\n| Column 1 :search | Column 2 | Column 3 |\n| --- | --- | --- |\n| ',
      ' | cell | cell |\n',
      'cell'
    )},
    { icon: <FiCheckSquare size={12} />, label: 'Insert task table (checkbox + priority)', action: () => apply(
      '\n| Task :search | Done :check :sort1 | Priority :prio :sort2 | Remarks |\n| --- | --- | --- | --- |\n| ',
      ' | [ ] | Medium |  |\n',
      'First task'
    )},
    { icon: <FiPlusSquare size={12} />, label: 'Add table row below the current row', action: () => tableAction('row') },
    { icon: <FiSidebar size={12} style={{ transform: 'scaleX(-1)' }} />, label: 'Add table column right of the current column', action: () => tableAction('text') },
    { icon: <FiCheckCircle size={12} />, label: 'Add checkbox column (Done :check) right of the current column', action: () => tableAction('check') },
    { icon: <FiLayers size={12} />, label: 'Insert tier list', action: () => apply(
      '\n```tier\nS: \nA: \nB: \nC: \nD: \nUnranked: \n```\n'
    )},
    { icon: <FiMap size={12} />, label: 'Insert map', action: () => openPicker(setMapPickerOpen) },
    { icon: <FiSliders size={12} />, label: 'Insert build', action: () => openPicker(setBuildPickerOpen) },
    null,
    { icon: <FiCpu size={12} />, label: 'Insert gamepad button', action: () => openPicker(setPickerOpen) },
    { icon: <FiTag size={12} />, label: 'Insert preset icon', action: () => openPicker(setIconPickerOpen) },
  ];

  return (
    // Buttons don't take focus, so the textarea keeps its selection (and an open
    // render-edit block doesn't commit on blur).
    <div className="notes-toolbar" style={{ position: 'relative' }}
      onMouseDown={(e) => { if (e.target.closest?.('.notes-toolbar-btn')) e.preventDefault(); }}>
      {ITEMS.map((item, i) =>
        item === null
          ? <div key={i} className="notes-toolbar-sep" />
          : (
            <Tooltip key={i} label={item.label} fontSize="xs" placement="bottom" openDelay={400} hasArrow>
              <button className="notes-toolbar-btn" onClick={item.action} type="button">{item.icon}</button>
            </Tooltip>
          )
      )}
      {pickerOpen && (
        <GamepadPicker
          platform={platform}
          onInsert={insertBtn}
          onClose={() => closePicker(setPickerOpen)}
        />
      )}
      {iconPickerOpen && (
        <NoteIconPicker
          iconGroups={iconGroups}
          apiBase={apiBase}
          onInsert={insertIcon}
          onClose={() => closePicker(setIconPickerOpen)}
        />
      )}
      {mapPickerOpen && (
        <MapEmbedPicker gameId={gameId} onSelect={insertMap} onClose={() => closePicker(setMapPickerOpen)} />
      )}
      {buildPickerOpen && (
        <BuildEmbedPicker gameId={gameId} onSelect={insertBuild} onClose={() => closePicker(setBuildPickerOpen)} />
      )}
    </div>
  );
});

// ── Markdown help modal ───────────────────────────────────────────────────────
function MarkdownHelpModal({ isOpen, onClose }) {
  const SECTIONS = [
    { heading: 'Text formatting', rows: [['**bold**','Bold'],['*italic*','Italic'],['~~strikethrough~~','Strikethrough'],['`inline code`','Inline code']] },
    { heading: 'Headings',        rows: [['# H1','Heading 1'],['## H2','Heading 2'],['### H3','Heading 3']] },
    { heading: 'Lists',           rows: [['- item','Bullet list'],['1. item','Numbered list'],['- [ ] task','Task list']] },
    { heading: 'Other',           rows: [['> quote','Blockquote'],['---','Horizontal rule'],['[text](url)','Link'],['![alt](url)','Image'],['| A | B |','Table'],[':btn[cross]', 'Gamepad button (canonical name)'],['```code```','Code block'],['```map```','Map embed (Insert map button)'],['```build```','Character build (Insert build button)']] },
    { heading: 'Table headers',   rows: [
      ['| Name :search |','Filter box for this column'],
      ['| Done :check |','Cells hold [ ] / [x] as checkboxes'],
      ['| Done :check :hidedone |','Ticked rows start hidden (Hide/Show done toggle)'],
      ['| Date :reverse |','Rows start bottom-to-top (Reverse toggle)'],
      ['| Priority :prio |','Cells hold Critical…Low with ▲▼ controls'],
      ['| Snapshot :img |','Image thumbnails + one-click camera snapshot'],
      ['| Done :sort1 |','Sort by this column first'],
      ['| Priority :sort2desc |','…then by this one, descending'],
    ] },
  ];
  const contentRef = useRef(null);
  return (
    <Modal isOpen={isOpen} onClose={onClose} isCentered size="sm" scrollBehavior="inside"
      initialFocusRef={contentRef} returnFocusOnClose={false}>
      <ModalOverlay />
      <ModalContent ref={contentRef} tabIndex={-1} _focus={{ outline: 'none' }} maxH="80vh">
        <ModalHeader fontSize="0.9rem">
          Markdown Reference
        </ModalHeader>
        <ModalCloseButton />
        <ModalBody py={3}>
          {SECTIONS.map(sec => (
            <Box key={sec.heading} mb={3}>
              <Text fontSize="xs" fontWeight={700} textTransform="uppercase" letterSpacing="0.06em"
                mb={1.5} style={{ color: 'var(--color-text-muted)' }}>{sec.heading}</Text>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <tbody>
                  {sec.rows.map(([syntax, desc]) => (
                    <tr key={syntax}>
                      <td style={{ padding: '3px 8px 3px 0', width: '50%' }}>
                        <code style={{
                          background: 'var(--color-bg-subtle)',
                          border: '1px solid var(--color-border-subtle)',
                          borderRadius: '3px', padding: '1px 5px', fontSize: '0.78rem',
                          color: 'var(--color-accent)', fontFamily: 'monospace', whiteSpace: 'pre',
                        }}>{syntax}</code>
                      </td>
                      <td style={{ padding: '3px 0', fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>{desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Box>
          ))}
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}

// ── Inline rename input ───────────────────────────────────────────────────────
function RenameInput({ value, onConfirm, onCancel }) {
  const [val, setVal] = useState(value);
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  return (
    <input ref={ref} value={val}
      onChange={e => setVal(e.target.value)}
      onKeyDown={e => {
        if (e.key === 'Enter') onConfirm(val.trim() || 'Untitled');
        if (e.key === 'Escape') onCancel();
      }}
      onBlur={() => onConfirm(val.trim() || 'Untitled')}
      style={{
        background: 'var(--color-bg-page)', border: '1px solid var(--color-accent)',
        borderRadius: 'var(--radius-xs)', color: 'var(--color-text-primary)',
        fontSize: '0.8rem', padding: '1px 4px', width: '100%',
      }}
    />
  );
}

// ── Sidebar ───────────────────────────────────────────────────────────────────
const Sidebar = memo(function Sidebar({ game, playthroughs, filesByPt, activePtId, activeFileId,
  onSelectFile, onNewFile, onDeleteFile, onRenameFile, onOpenGame, initialPtId, gameId,
  sort, onToggleSortMode, onToggleSortDir }) {
  const router = useRouter();
  const [expandedPts, setExpandedPts] = useState(() => {
    const init = {};
    if (initialPtId) init[initialPtId] = true;
    return init;
  });
  const [renamingFileId, setRenamingFileId] = useState(null);
  const togglePt = (ptId) => setExpandedPts(p => ({ ...p, [ptId]: !p[ptId] }));

  // Auto-expand the PT that owns the active file when restored from context
  useEffect(() => {
    if (activePtId) setExpandedPts(p => ({ ...p, [activePtId]: true }));
  }, [activePtId]);

  return (
    <div className="notes-sidebar">
      <div className="notes-sidebar-header">
        <button className="notes-sidebar-title-btn" onClick={onOpenGame} title="Open game details">
          <FiFolder size={13} style={{ flexShrink: 0, color: 'var(--color-accent)' }} />
          <span className="notes-sidebar-title-text">{game?.title ?? '…'}</span>
        </button>
        <SidebarSortControl sort={sort} onToggleMode={onToggleSortMode} onToggleDir={onToggleSortDir} />
      </div>
      <div className="notes-sidebar-tree">
        {playthroughs.map((pt, i) => {
          const files = filesByPt[pt.id] || [];
          const isOpen = !!expandedPts[pt.id];
          const isActivePt = pt.id === activePtId;
          return (
            <div key={pt.id}>
              <div className={`notes-sidebar-folder${isActivePt ? ' active-folder' : ''}`}
                aria-expanded={isOpen}
                {...interactiveProps(() => togglePt(pt.id))}>
                {isOpen
                  ? <FiChevronDown  size={12} style={{ flexShrink: 0 }} />
                  : <FiChevronRight size={12} style={{ flexShrink: 0 }} />}
                <FiFolder size={12} style={{ flexShrink: 0, color: isOpen ? 'var(--color-accent)' : 'var(--color-text-muted)' }} />
                <Tooltip label={pt.platform} hasArrow placement="right" openDelay={300}>
                  <Text fontSize="11px" noOfLines={1} flex={1}>{ptSidebarLabel(pt, playthroughs)}</Text>
                </Tooltip>
                <IconButton icon={<FiPlus size={10} />} size="xs" variant="ghost" aria-label="New file"
                  onClick={e => { e.stopPropagation(); onNewFile(pt.id); }}
                  style={{ color: 'var(--color-text-muted)', minWidth: '18px', height: '18px' }} />
              </div>
              {isOpen && (
                <div className="notes-sidebar-files">
                  {files.length === 0 && (
                    <Text fontSize="10px" style={{ color: 'var(--color-text-muted)', paddingLeft: '2rem', fontStyle: 'italic' }}>
                      No files
                    </Text>
                  )}
                  {files.map(file => (
                    <div key={file.id}
                      className={`notes-sidebar-file${file.id === activeFileId ? ' active' : ''}`}
                      {...interactiveProps(() => onSelectFile(pt.id, file.id))}>
                      <FiFileText size={11} style={{ flexShrink: 0 }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        {renamingFileId === file.id ? (
                          <RenameInput value={file.title}
                            onConfirm={title => { onRenameFile(file.id, title); setRenamingFileId(null); }}
                            onCancel={() => setRenamingFileId(null)} />
                        ) : (
                          <Text fontSize="11px" noOfLines={1}
                            onDoubleClick={e => { e.stopPropagation(); setRenamingFileId(file.id); }}>
                            {file.title}
                          </Text>
                        )}
                      </div>
                      {file.id === activeFileId && (
                        <HoldToDelete onDelete={() => onDeleteFile(pt.id, file.id)} />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
});

// ── Main page ─────────────────────────────────────────────────────────────────
export default function NotesPage({ params }) {
  const { id, ptId: initialPtId } = params;
  const toast    = useToast();
  const { user } = useAuth();
  const { visitNotes } = useLastVisited();
  const { noteSession } = useTabState();
  const notesState = useSyncExternalStore(noteSession.subscribe, noteSession.preview, noteSession.preview);
  const dirty = () => noteSession.current().content !== noteSession.current().saved;
  const isDirty = useSyncExternalStore(noteSession.subscribe, dirty, dirty);
  const [previewReady, setPreviewReady] = useState(false);
  const onPreviewReady = useCallback(() => setPreviewReady(true), []);
  const router = useRouter();
  const searchParams = useSearchParams();
  // URL search terms seed tables only when they mount.
  const tableParams = useRef(searchParams);
  tableParams.current = searchParams;

  const [game, setGame]                     = useState(null);
  const [playthroughs, setPlaythroughs]     = useState([]);
  const [filesByPt, setFilesByPt]           = useState({});
  const { sort: fileSort, toggleMode: toggleSortMode, toggleDir: toggleSortDir, sortItems: sortFiles } =
    useSidebarSort('grimoire:notesSort');
  const [apiBase, setApiBase]               = useState('');
  const [iconGroups, setIconGroups]         = useState([]); // [{ name, icons: [url] }]

  const [renamingTopbar, setRenamingTopbar] = useState(false);
  const [loading, setLoading]               = useState(true);
  const [gameModalOpen, setGameModalOpen]   = useState(false);
  const [helpOpen, setHelpOpen]             = useState(false);
  // Locked = render-only (no editor). Persisted per note file across reloads/tab switches.
  const [lockedFiles, setLockedFiles]       = useState(() => {
    if (typeof window === 'undefined') return {};
    try { return JSON.parse(localStorage.getItem('grimoire:notesLocked') || '{}') || {}; }
    catch { return {}; }
  });
  // Phones are for reading: every note opens locked (rendered) there unless it was
  // unlocked on this device during this visit. Not persisted, so a reload reads again.
  const isMobile = useIsMobile();
  const [viewFirst] = useState(isMobile); // decided once: a resize must not lock a note mid-edit
  const [mobileUnlocked, setMobileUnlocked] = useState({});
  // File browser starts collapsed. Desktop remembers the last choice; on phones it
  // is a drawer that starts closed and folds away again after a file is picked.
  const [deskSidebarOpen, setDeskSidebarOpen] = useState(() => {
    if (typeof window === 'undefined') return false;
    try { return localStorage.getItem('grimoire:notesSidebarOpen') === '1'; } catch { return false; }
  });
  const [drawerSidebarOpen, setDrawerSidebarOpen] = useState(false);
  const sidebarOpen = isMobile ? drawerSidebarOpen : deskSidebarOpen;
  const toggleSidebar = () => {
    if (isMobile) return setDrawerSidebarOpen((open) => !open);
    setDeskSidebarOpen((open) => {
      try { localStorage.setItem('grimoire:notesSidebarOpen', open ? '0' : '1'); } catch {}
      return !open;
    });
  };
  // How an unlocked note is edited: 'split' (markdown editor beside the preview) or
  // 'render' (edit blocks in place in the preview). Global, not per file.
  const [editMode, setEditMode]             = useState(() => {
    if (typeof window === 'undefined') return 'split';
    try { return localStorage.getItem('grimoire:notesEditMode') === 'render' ? 'render' : 'split'; }
    catch { return 'split'; }
  });
  // Render-edit target: { start, end, original } line range, or { append: true }.
  const [editBlock, setEditBlock]           = useState(null);
  const [imageModalOpen, setImageModalOpen] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [drawerOpen, setDrawerOpen]         = useState(false);
  const [drawerTab,  setDrawerTab]          = useState('recent');
  const [publishing, setPublishing]         = useState(false);
  const [previewZoom, setPreviewZoom]       = useState(100);

  // ── All persisted via TabStateContext (survives tab switches) ─────────────
  const activePtId   = notesState.activePtId;
  const activeFileId = notesState.activeFileId;
  const content      = notesState.content;
  const saved        = notesState.saved;
  const saving       = notesState.saving;

  const [activeLine, setActiveLine]       = useState(null);
  // The full-screen build editor lives here, so re-rendering the preview can't close it.
  const [editorBuildId, setEditorBuildId] = useState(null);
  // For build data notes. Stable, so the preview's components aren't remade; `open` is set below.
  const openItemNoteRef = useRef(null);
  const buildNotes = useMemo(() => ({
    open: (noteId, notePtId) => openItemNoteRef.current?.(noteId, notePtId),
    created: (notePtId, file) => setFilesByPt((prev) => ({ ...prev, [notePtId]: [...(prev[notePtId] || []), file] })),
  }), []);
  const [isLoadingFile, setIsLoadingFile] = useState(false);

  const openRequest = useRef(0);
  const saveTimer        = useRef(null);
  const textareaRef      = useRef(null);
  const previewRef       = useRef(null);
  const lastNavSlug      = useRef(null); // last heading slug auto-scrolled from the URL
  const isPresentModeRef = useRef(false);
  const blockTaRef       = useRef(null);  // textarea of the open render-edit block
  const blockHoldRef     = useRef(false); // keeps that block open while a picker/modal has focus
  const pendingToolRef   = useRef(null);  // toolbar action waiting for a block to open

  // Lock state is per active note file.
  // While a new file is loading, keep the previous file's lock state so the
  // editor/preview layout doesn't flash between modes before content arrives.
  const isPresentMode = isLoadingFile
    ? isPresentModeRef.current
    : !!(activeFileId != null && (lockedFiles[activeFileId] || (viewFirst && !mobileUnlocked[activeFileId])));
  if (!isLoadingFile) isPresentModeRef.current = isPresentMode;
  const isRenderEdit = !isPresentMode && editMode === 'render';

  const changeEditMode = (mode) => {
    setEditMode(mode);
    try { localStorage.setItem('grimoire:notesEditMode', mode); } catch {}
  };

  // Drop an open block editor when the note or the mode changes underneath it.
  useEffect(() => { setEditBlock(null); }, [activeFileId, isRenderEdit]);

  const toggleLocked = () => {
    if (activeFileId == null) return;
    if (viewFirst) {
      // Unlocking also drops a saved lock; locking just returns to the mobile default.
      const unlocking = isPresentMode;
      setMobileUnlocked((prev) => {
        const next = { ...prev };
        if (unlocking) next[activeFileId] = true;
        else delete next[activeFileId];
        return next;
      });
      if (!unlocking || !lockedFiles[activeFileId]) return;
    }
    setLockedFiles((prev) => {
      const next = { ...prev };
      if (next[activeFileId]) delete next[activeFileId];
      else next[activeFileId] = true;
      try { localStorage.setItem('grimoire:notesLocked', JSON.stringify(next)); } catch {}
      return next;
    });
  };


  // Sync the editor cursor's line to the matching preview block.
  const updateCursorLine = useCallback(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    const line = ta.value.slice(0, ta.selectionStart).split('\n').length;
    setActiveLine(line);
  }, []);

  // In Present mode there's no editor caret, so let a click on the preview move
  // the row highlight to the clicked block.
  const lastCellRef = useRef(null); // table cell last clicked in the preview
  const handlePreviewClick = useCallback((e) => {
    // Tables inside an embed (a pin's note) aren't part of this note.
    lastCellRef.current = e.target.closest?.('.note-embed-shell') ? null : e.target.closest?.('td, th') ?? null;
    if (!isPresentMode) return;
    const el = e.target.closest?.('[data-source-line]');
    if (!el) return;
    setActiveLine(Number(el.getAttribute('data-source-line')));
  }, [isPresentMode]);

  // Render-edit: double-click a top-level block to edit its markdown in place.
  // Controls inside the preview (table cells, checkboxes, links…) keep their own
  // double-click; a handled one calls preventDefault.
  const handlePreviewDoubleClick = useCallback((e) => {
    if (content !== noteSession.current().content || !isRenderEdit || e.defaultPrevented) return;
    if (e.target.closest?.('input, textarea, button, select, a, .note-embed-shell')) return;
    const el = e.target.closest?.('[data-block-start]');
    if (!el || !previewRef.current?.contains(el)) return;
    const start = Number(el.getAttribute('data-block-start'));
    const end   = Number(el.getAttribute('data-block-end'));
    if (!start || !end) return;
    e.preventDefault();
    window.getSelection?.()?.removeAllRanges();
    setEditBlock({ start, end, original: noteSession.current().content.split('\n').slice(start - 1, end).join('\n') });
  }, [isRenderEdit, content, noteSession]);

  // Highlight the top-level preview block that contains the cursor line.
  useEffect(() => {
    const container = previewRef.current;
    if (!container) return;
    const els = container.querySelectorAll('[data-source-line]');
    let active = null;
    els.forEach((el) => {
      el.classList.remove('notes-preview-line-active');
      const ln = Number(el.getAttribute('data-source-line'));
      if (activeLine != null && ln <= activeLine &&
          (!active || ln > Number(active.getAttribute('data-source-line')))) {
        active = el;
      }
    });
    if (active) active.classList.add('notes-preview-line-active');
  }, [activeLine, content, isPresentMode]);

  useEffect(() => {
    if (game) visitNotes(id, initialPtId, game.title, game.cover_url ?? null);
  }, [game]);

  useEffect(() => { getApiBase().then(setApiBase).catch(() => {}); }, []);

  // ── Load this game's note icon presets ──────────────────────────────────────
  useEffect(() => {
    if (!user) return;
    api.settings.get(`note_icons_${id}`)
      .then(val => setIconGroups(Array.isArray(val) ? val : []))
      .catch(() => {});
  }, [id, user]);

  const iconMap = useMemo(() => buildIconMap(iconGroups, apiBase), [iconGroups, apiBase]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const load = async () => {
      try {
        const urlFileId = Number(searchParams.get('fileId'));
        const { activeFileId: savedFileId, activePtId: savedPtId } = noteSession.current();
        const knownFile = urlFileId || (String(savedPtId) === String(initialPtId) ? savedFileId : null);
        let read = prepareNoteRead(noteSession, knownFile, api.noteFiles.get);
        const listFiles = async ptId => {
          const files = await api.noteFiles.list(ptId);
          if (!cancelled && !knownFile && !savedFileId && String(ptId) === String(initialPtId)) {
            const first = sortFiles(files, f => f.title, f => f.updated_at ?? f.created_at)[0];
            read = prepareNoteRead(noteSession, first?.id, api.noteFiles.get);
          }
          return files;
        };
        const [g, { pts, byPt }] = await Promise.all([
          api.games.get(id),
          loadGameFiles(api, id, initialPtId, listFiles),
        ]);
        if (cancelled) return;
        setGame(g);
        setPlaythroughs(pts);
        setFilesByPt(byPt);

        // Refresh clean notes, including a cached file opened via a deep link.
        const allFiles = Object.values(byPt).flat();
        const restoredFile = urlFileId
          ? allFiles.find(f => f.id === urlFileId)
          : savedFileId ? allFiles.find(f => f.id === savedFileId) : null;

        if (restoredFile) {
          const restoredPtId = Object.keys(byPt).find(ptId =>
            byPt[ptId].some(f => f.id === restoredFile.id)
          );
          await openFile(restoredPtId, restoredFile.id, false, read);
        } else {
          const targetPt = pts.find(p => String(p.id) === String(initialPtId)) ?? pts[0];
          if (targetPt) {
            // Open whichever file the sidebar will show first under the current sort.
            const files = sortFiles(byPt[targetPt.id] || [], f => f.title, f => f.updated_at ?? f.created_at);
            if (files.length > 0) await openFile(targetPt.id, files[0].id, true, read);
            else await openFile(targetPt.id, null, false);
          } else await openFile(null, null, false);
        }
      } catch (err) {
        if (!cancelled) toast({ title: 'Failed to load', description: err.message, status: 'error', duration: 4000 });
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
      noteSession.cancelOpen();
    };
  }, [id, user]);

  const write = useCallback(async (fileId, text, keepalive = false) => {
    try {
      const updated = await api.noteFiles.save(fileId, { content: text }, keepalive);
      if (noteSession.current().activeFileId !== fileId) return false;
      // Keep the sidebar's modified date current so "recent" sorting stays live.
      setFilesByPt(prev => {
        const next = { ...prev };
        for (const ptId of Object.keys(next)) {
          next[ptId] = next[ptId].map(f => f.id === fileId ? { ...f, updated_at: updated.updated_at } : f);
        }
        return next;
      });
      return true;
    }
    catch (err) {
      if (noteSession.current().activeFileId === fileId) {
        if (err.status === 404) return 'missing';
        toast({ title: 'Save failed', description: err.message, status: 'error', duration: 4000 });
      }
      return false;
    }
  }, [noteSession, toast]);

  const flush = useCallback((keepalive = false) => {
    clearTimeout(saveTimer.current);
    return noteSession.flush((fileId, text) => write(fileId, text, keepalive));
  }, [noteSession, write]);

  useEffect(() => {
    const hide = () => flush(true);
    const visibility = () => { if (document.hidden) hide(); };
    document.addEventListener('visibilitychange', visibility);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      hide();
    };
  }, [flush]);

  const openFile = useCallback(async (ptId, fileId, updateUrl = true, read = api.noteFiles.get) => {
    const request = ++openRequest.current;
    clearTimeout(saveTimer.current);
    setIsLoadingFile(true);
    try {
      const discard = () => window.confirm('Save failed. Discard unsaved changes and switch notes? Cancel to keep editing.');
      if (!await noteSession.open(ptId, fileId, read, write, discard) || !updateUrl) return;
      // Drop the heading anchor from the previously open file.
      const params = new URLSearchParams(searchParams.toString());
      params.set('fileId', fileId);
      params.delete('heading');
      lastNavSlug.current = null;
      router.replace(`?${params.toString()}`, { scroll: false });
    } catch (err) {
      toast({ title: 'Failed to open file', description: err.message, status: 'error', duration: 3000 });
    } finally {
      if (request === openRequest.current) setIsLoadingFile(false);
    }
  }, [noteSession, write, searchParams, router, toast]);

  // Update immediately so consecutive preview edits build on the latest text.
  const applySourceChange = useCallback((next, typing = false) => {
    if (!noteSession.edit(activeFileId, next, typing)) return false;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(flush, 2000);
    return true;
  }, [activeFileId, noteSession, flush]);

  const handleChange = (e) => {
    applySourceChange(e.target.value, true);
    updateCursorLine();
  };

  const handleManualSave = () => flush();

  // Replace a ```tier block (by its line range) with regenerated body text.
  // Used by the interactive TierList.
  const persistTierBlock = useCallback((source, position, body) => {
    if (!position || source !== noteSession.current().content) return;
    const lines = noteSession.current().content.split('\n');
    const block = '```tier\n' + body + '\n```';
    applySourceChange([
      ...lines.slice(0, position.start.line - 1),
      block,
      ...lines.slice(position.end.line),
    ].join('\n'));
  }, [noteSession, applySourceChange]);

  // "Pick map" on a ```map embed whose map is gone.
  const persistMapBlock = useCallback((source, position, choice) => {
    if (!position || source !== noteSession.current().content) return;
    const next = retargetMapBlock(source, position.start.line, position.end.line, choice);
    if (next != null) applySourceChange(next);
  }, [noteSession, applySourceChange]);

  // "Choose another build" / "Create build" on a ```build embed whose build is gone.
  const persistBuildBlock = useCallback((source, position, buildId) => {
    if (!position || source !== noteSession.current().content) return;
    const next = retargetBuildBlock(source, position.start.line, position.end.line, buildId);
    if (next != null) applySourceChange(next);
  }, [noteSession, applySourceChange]);

  // "Edit syntax" on an embed: render-edit opens the block, split view selects
  // its first body line in the editor.
  const editEmbedSyntax = useCallback((source, position) => {
    // A block editor committing on blur can shift lines before the preview catches up.
    if (!position || source !== noteSession.current().content) return;
    const lines = noteSession.current().content.split('\n');
    const { line: start } = position.start;
    const { line: end } = position.end;
    if (isRenderEdit) {
      setEditBlock({ start, end, original: lines.slice(start - 1, end).join('\n') });
      return;
    }
    const ta = textareaRef.current;
    if (!ta) return;
    const from = lines.slice(0, start).reduce((n, l) => n + l.length + 1, 0);
    ta.focus();
    ta.setSelectionRange(from, from + (lines[start]?.length ?? 0));
    updateCursorLine();
  }, [noteSession, isRenderEdit, updateCursorLine]);

  // Replace a source range [start, end) — used by note-table checkbox toggles and
  // priority nudges, which carry the offsets of their token in the markdown, and by
  // inline text-cell edits.
  const persistSourceRange = useCallback((source, start, end, text, expected) => {
    const next = replacePreviewRange(noteSession.current().content, source, start, end, text, expected);
    if (next == null) {
      toast({ title: 'Note changed meanwhile — edit not applied', status: 'warning', duration: 3000 });
      return;
    }
    applySourceChange(next);
  }, [noteSession, applySourceChange, toast]);

  // Render-edit commit: swap lines [start, end] for the edited text. Bails if those
  // lines changed since editing began (e.g. a checkbox toggled meanwhile).
  const commitBlock = useCallback((target, text) => {
    setEditBlock(null);
    const { start, end, original } = target;
    if (text === original) return;
    const lines = noteSession.current().content.split('\n');
    if (lines.slice(start - 1, end).join('\n') !== original) {
      toast({ title: 'Note changed meanwhile — block edit not applied', status: 'warning', duration: 3000 });
      return;
    }
    const replacement = text.replace(/\n+$/, '');
    applySourceChange([
      ...lines.slice(0, start - 1),
      ...(replacement ? replacement.split('\n') : []),
      ...lines.slice(end),
    ].join('\n'));
  }, [noteSession, applySourceChange, toast]);

  // Render-edit "Add block": append a new block to the end of the note.
  const appendBlock = useCallback((text) => {
    setEditBlock(null);
    const add = text.replace(/\n+$/, '');
    if (!add.trim()) return;
    const cur = noteSession.current().content.replace(/\s+$/, '');
    applySourceChange(cur ? `${cur}\n\n${add}\n` : `${add}\n`);
  }, [noteSession, applySourceChange]);

  // Render-edit toolbar plumbing. A toolbar action with no block open starts a new
  // block at the end of the note and runs once that editor is mounted.
  // The toolbar types into whichever preview editor has focus — an open table-cell
  // editor or a block editor — falling back to the open block editor.
  const toolTargetRef = useMemo(() => ({
    get current() {
      const a = typeof document !== 'undefined' ? document.activeElement : null;
      if (a && previewRef.current?.contains(a) && a.matches?.('.md-cell-edit, .notes-block-editor')) return a;
      return blockTaRef.current;
    },
  }), []);

  // Bold/italic/code with text selected in the rendered preview (nothing open in an
  // editor): find that text in the source of its table cell or block and wrap it.
  // Repeated text is told apart by counting earlier occurrences in the rendered text.
  const wrapPreviewSelection = useCallback(({ before, after }) => {
    const sel = window.getSelection?.();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
    const range = sel.getRangeAt(0);
    const root = previewRef.current;
    if (!root?.contains(range.commonAncestorContainer)) return false;
    const raw = sel.toString();
    const text = raw.trim();
    if (!text || text.includes('\n')) return false;

    const anchor = range.commonAncestorContainer.nodeType === 1
      ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement;
    if (anchor?.closest?.('.note-embed-shell')) return false;
    const el = anchor?.closest?.('td[data-cell-kind="text"][data-src-start], [data-block-start]');
    if (!el) return false;

    const src = noteSession.current().content;
    let from, to;
    if (el.hasAttribute('data-src-start')) {
      from = Number(el.getAttribute('data-src-start'));
      to   = Number(el.getAttribute('data-src-end'));
    } else {
      const lines = src.split('\n');
      const startLine = Number(el.getAttribute('data-block-start'));
      const endLine   = Number(el.getAttribute('data-block-end'));
      from = lines.slice(0, startLine - 1).reduce((n, l) => n + l.length + 1, 0);
      to   = from + lines.slice(startLine - 1, endLine).join('\n').length;
    }
    if (!Number.isInteger(from) || !Number.isInteger(to)) return false;

    // Which occurrence of `text` in the rendered element the selection is.
    const pre = document.createRange();
    pre.setStart(el, 0);
    pre.setEnd(range.startContainer, range.startOffset);
    const selStart = pre.toString().length + (raw.length - raw.trimStart().length);
    const rendered = el.textContent || '';
    let nth = 0;
    for (let i = rendered.indexOf(text); i !== -1 && i < selStart; i = rendered.indexOf(text, i + text.length)) nth++;

    const slice = src.slice(from, to);
    let at = -1;
    for (let i = 0, pos = slice.indexOf(text); pos !== -1; i++, pos = slice.indexOf(text, pos + text.length)) {
      at = pos;
      if (i === nth) break;
    }
    if (at === -1) {
      toast({ title: 'Could not find the selected text in the markdown — double-click to edit it', status: 'info', duration: 3000 });
      return true;
    }
    sel.removeAllRanges();
    persistSourceRange(content, from + at, from + at + text.length, before + text + after, text);
    return true;
  }, [content, noteSession, persistSourceRange, toast]);

  const ensureBlockTarget = useCallback((fn, wrap) => {
    if (toolTargetRef.current) { fn(); return; }
    if (wrap && wrapPreviewSelection(wrap)) return;
    pendingToolRef.current = fn;
    setEditBlock({ append: true });
  }, [toolTargetRef, wrapPreviewSelection]);
  // Render-edit "Add table row/column" (kind 'row' | 'text' | 'check') with no editor open: act on the table cell
  // that's focused (cell editor), holds the selection, or was last clicked.
  const previewTableAction = useCallback((kind) => {
    if (content !== noteSession.current().content) return;
    const root = previewRef.current;
    const inPreview = (el) => el && el.isConnected && root?.contains(el);
    const active = document.activeElement;
    const editing = inPreview(active) && active.matches?.('.md-cell-edit') ? active : null;
    const anchor = window.getSelection?.()?.anchorNode;
    const anchorEl = anchor && (anchor.nodeType === 1 ? anchor : anchor.parentElement);
    const cell = [editing?.closest('td, th'), anchorEl?.closest?.('td, th'), lastCellRef.current]
      .find(inPreview);
    const line = Number(cell?.closest('tr')?.getAttribute('data-source-line'));
    if (!cell || !line) {
      toast({ title: 'Click a table cell first', status: 'info', duration: 2500 });
      return;
    }
    const col = cell.cellIndex;
    editing?.blur(); // commits a pending cell edit first

    const cur = noteSession.current().content;
    if (kind === 'row') {
      const r = tableRowInsertion(cur, line - 1);
      if (r) { applySourceChange(cur.slice(0, r.insertAt) + r.insert + cur.slice(r.insertAt)); return; }
    } else {
      const r = tableColumnInsertion(cur, line - 1, col, kind);
      if (r) { applySourceChange(cur.slice(0, r.start) + r.replacement + cur.slice(r.end)); return; }
    }
    toast({ title: 'Could not find that table in the markdown', status: 'warning', duration: 3000 });
  }, [content, noteSession, applySourceChange, toast]);

  const handleBlockReady = useCallback(() => {
    const fn = pendingToolRef.current;
    pendingToolRef.current = null;
    fn?.();
  }, []);
  const holdBlock = useCallback((open) => {
    blockHoldRef.current = open;
    if (!open) blockTaRef.current?.focus();
  }, []);

  // Clearing a `:img` table cell: take the image out of the note, save at once (the
  // server won't delete a file a saved note still references), then delete the
  // attachment so its file stops using disk space. A 409 means another note in this
  // game still shows the same image, so the file is kept — nothing to report.
  const clearTableImage = useCallback(async (source, start, end, expected) => {
    const cur = noteSession.current().content;
    if (cur !== source || cur.slice(start, end) !== expected) {
      toast({ title: 'Note changed meanwhile — image not removed', status: 'warning', duration: 3000 });
      return;
    }
    const next = cur.slice(0, start) + cur.slice(end);
    if (!applySourceChange(next) || !await flush()) return;

    const src = /\]\(([^)\s]+)/.exec(expected)?.[1] ?? '';
    const at = src.indexOf('/uploads/games/');
    if (at === -1) return; // an external image — no file of ours to delete
    const url = src.slice(at);
    try {
      const attachments = await api.attachments.list(id, 'notes');
      const att = attachments.find(a => a.url === url);
      if (att) await api.attachments.delete(att.id);
    } catch (err) {
      if (err.status !== 409) {
        toast({ title: 'Image removed from the note, but its file could not be deleted', description: err.message, status: 'warning', duration: 4000 });
      }
    }
  }, [id, noteSession, flush, applySourceChange, toast]);

  // One-click snapshot for `:img` table cells: grab a frame from the remembered
  // camera, upload it to the game's notes attachments, hand back its markdown.
  const captureTableImage = useCallback(async () => {
    try {
      const file = await captureCameraFrame();
      const [attachment, base] = await Promise.all([api.attachments.upload(id, 'notes', file), getApiBase()]);
      return `![snapshot](${base}${attachment.url})`;
    } catch (err) {
      toast({ title: 'Snapshot failed', description: err.message, status: 'error', duration: 4000 });
      return null;
    }
  }, [id, toast]);

  // Scroll the preview to a heading id and reflect it in the URL so the address
  // bar can be copied as a deep-link to that section. Works in split, locked and
  // present mode since the preview is always rendered. `writeUrl=false` is used by
  // the URL-driven scroll so it doesn't redundantly rewrite the param.
  const navigateSection = useCallback((slug, { writeUrl = true } = {}) => {
    if (!slug) return false;
    const el = previewRef.current?.querySelector('#' + (window.CSS?.escape ? CSS.escape(slug) : slug));
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (writeUrl) {
      const params = new URLSearchParams(window.location.search);
      params.set('heading', slug);
      lastNavSlug.current = slug;
      window.history.replaceState(window.history.state, '', `?${params}${window.location.hash}`);
    }
    return !!el;
  }, []);

  // Deep-link: when the URL carries a ?heading=<slug>, scroll the preview to it
  // once the file's content has rendered. Guarded so typing (which changes
  // `content` but not the slug) doesn't keep yanking the scroll position.
  useEffect(() => {
    const slug = searchParams.get('heading');
    if (!slug) { lastNavSlug.current = null; return; }
    if (!previewReady || loading || isLoadingFile || !content || lastNavSlug.current === slug) return;
    if (navigateSection(slug, { writeUrl: false })) lastNavSlug.current = slug;
  }, [previewReady, loading, isLoadingFile, content, searchParams, navigateSection]);

  const handleImageInsert = (markdown) => {
    if (activeFileId !== noteSession.current().activeFileId) return;
    if (isRenderEdit && toolTargetRef.current) {
      insertAtCursor(toolTargetRef.current, markdown);
      return;
    }
    const ta = textareaRef.current;
    if (ta) {
      insertAtCursor(ta, markdown);
      applySourceChange(ta.value);
    } else {
      applySourceChange(noteSession.current().content + '\n' + markdown);
    }
  };

  const handlePublish = async () => {
    if (!activeFileId) return;
    setPublishing(true);
    try {
      await api.bulletin.publish({ note_file_id: activeFileId });
      toast({ title: 'Published to bulletin!', status: 'success', duration: 2500 });
    } catch (err) {

      toast({
        title: 'Publish failed',

        description: err.message,
        status: 'error',
        duration: 3000,
      });
    } finally {
      setPublishing(false);
    }
  };

  const handleDragOver = (e) => {
    if (!activeFileId) return;
    const hasImage = Array.from(e.dataTransfer.items).some(i => i.kind === 'file' && i.type.startsWith('image/'));
    if (hasImage) { e.preventDefault(); setIsDraggingOver(true); }
  };
  const handleDragLeave = () => setIsDraggingOver(false);
  const handleDrop = async (e) => {
    setIsDraggingOver(false);
    if (!activeFileId) return;
    const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/'));
    if (files.length === 0) return;
    e.preventDefault();
    const base = await getApiBase();
    for (const file of files) {
      try {
        const attachment = await api.attachments.upload(id, 'notes', file);
        handleImageInsert(`![${attachment.original_name || 'image'}](${base}${attachment.url})`);
      } catch (err) {
        toast({ title: `Failed to upload ${file.name}`, description: err.message, status: 'error', duration: 4000 });
      }
    }
  };

  const handleNewFile = useCallback(async (ptId) => {
    try {
      const file = await api.noteFiles.create(ptId, { title: 'Untitled' });
      setFilesByPt(prev => ({ ...prev, [ptId]: [...(prev[ptId] || []), file] }));
      await openFile(ptId, file.id);
    } catch (err) { toast({ title: 'Failed to create file', description: err.message, status: 'error', duration: 3000 }); }
  }, [openFile, toast]);

  const handleDeleteFile = useCallback(async (ptId, fileId) => {
    try {
      await api.noteFiles.delete(fileId);
      const remaining = (filesByPt[ptId] || []).filter(f => f.id !== fileId);
      setFilesByPt(prev => ({ ...prev, [ptId]: remaining }));
      if (noteSession.current().activeFileId === fileId) {
        clearTimeout(saveTimer.current);
        noteSession.select(ptId, null);
        const displayed = sortFiles(remaining, f => f.title, f => f.updated_at ?? f.created_at);
        if (displayed.length > 0) await openFile(ptId, displayed[0].id);
      }
    } catch (err) { toast({ title: 'Failed to delete file', description: err.message, status: 'error', duration: 3000 }); }
  }, [filesByPt, noteSession, sortFiles, openFile, toast]);

  const handleRenameFile = useCallback(async (fileId, title) => {
    try {
      const updated = await api.noteFiles.save(fileId, { title });
      setFilesByPt(prev => {
        const next = { ...prev };
        for (const ptId of Object.keys(next)) next[ptId] = next[ptId].map(f => f.id === fileId ? { ...f, title, updated_at: updated.updated_at } : f);
        return next;
      });
    } catch (err) { toast({ title: 'Rename failed', description: err.message, status: 'error', duration: 3000 }); }
  }, [toast]);

  const selectFile = useCallback((ptId, fileId) => {
    setDrawerSidebarOpen(false);
    return openFile(ptId, fileId);
  }, [openFile]);
  openItemNoteRef.current = (noteId, notePtId) => {
    setEditorBuildId(null);
    selectFile(notePtId, noteId);
  };
  const openGame = useCallback(() => setGameModalOpen(true), []);
  const openImageModal = useCallback(() => setImageModalOpen(true), []);

  // Sidebar file lists under the user's chosen sort (recent/alphabetical, asc/desc).
  const sortedFilesByPt = useMemo(() => {
    const out = {};
    for (const ptId of Object.keys(filesByPt)) {
      out[ptId] = sortFiles(filesByPt[ptId], f => f.title, f => f.updated_at ?? f.created_at);
    }
    return out;
  }, [filesByPt, sortFiles]);

  const activeFile = activeFileId ? Object.values(filesByPt).flat().find(f => f.id === activeFileId) : null;
  const activePt = playthroughs.find(p => String(p.id) === String(activePtId));
  const gamepad  = useMemo(() => detectGamepad(activePt?.platform), [activePt?.platform]);

  const headings = useMemo(() => withHeadingSlugs(extractHeadings(content)), [content]);
  // Keep the renderer types stable across edits and URL changes. Each node
  // carries its own source snapshot for validating preview actions.
  // Headings render with a hover "#" anchor that copies a deep-link to the section
  // (and scrolls to it). The id is assigned by rehypeHeadingIds. Works in locked /
  // present mode too, since the preview is the visible pane there.
  const makeHeading = (Tag) => {
    const Heading = ({ node, children, ...props }) => {
      const id = props.id;
      const copyLink = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!id) return;
        navigateSection(id); // scroll + reflect ?heading in the URL
        const params = new URLSearchParams(window.location.search);
        params.set('heading', id);
        const url = `${window.location.origin}${window.location.pathname}?${params.toString()}`;
        copyText(url).then((ok) => toast(ok
          ? { title: 'Section link copied', status: 'success', duration: 1500 }
          : { title: 'Could not copy the link', description: url, status: 'error', duration: 6000, isClosable: true }));
      };
      return (
        <Tag {...props} className="notes-heading-anchor">
          {children}
          <button type="button" className="notes-heading-link"
            onClick={copyLink} aria-label="Copy link to this section" title="Copy link to this section">
            #
          </button>
        </Tag>
      );
    };
    Heading.displayName = `Heading(${Tag})`;
    return Heading;
  };

  const markdownComponents = useMemo(() => ({
    h1: makeHeading('h1'),
    h2: makeHeading('h2'),
    h3: makeHeading('h3'),
    h4: makeHeading('h4'),
    h5: makeHeading('h5'),
    h6: makeHeading('h6'),
    img: ({ node, ...props }) => (
      <div className="img-resizer"><img alt="" {...props} /></div>
    ),
    table: ({ node, ...props }) => {
      // The frontmatter properties panel renders a plain table — keep it out of
      // the searchable-table flow so it doesn't consume a `st` index.
      if (typeof props.className === 'string' && props.className.includes('note-frontmatter')) {
        return <table {...props} />;
      }
      const { source, tableIndex: idx } = node.data;
      // Tables are keyed st1, st2, … by their order on the page. Accept a bare
      // `st` as a convenience alias for the first table.
      const fromUrl = tableParams.current.get(`st${idx}`) ?? (idx === 1 ? tableParams.current.get('st') : null);
      const init = props['data-search-cols'] ? (fromUrl ?? '') : '';
      return (
        <NoteTable tableIndex={idx} initialSearch={init} locked={isPresentMode}
          onSourceEdit={(...args) => persistSourceRange(source, ...args)}
          onCaptureImage={captureTableImage}
          onClearImage={(...args) => clearTableImage(source, ...args)}
          {...props} />
      );
    },
    pre: ({ node, children, ...props }) => {
      const codeEl = node?.children?.[0];
      const cls = codeEl?.properties?.className;
      if (Array.isArray(cls) && cls.includes('language-tier')) {
        const raw = (codeEl.children?.[0]?.value || '').replace(/\n$/, '');
        return (
          <div data-block-start={props['data-block-start']} data-block-end={props['data-block-end']}>
            <TierList
              raw={raw}
              iconMap={iconMap}
              headings={extractHeadings(node.data.source).map(h => ({ ...h, slug: slugify(h.text) }))}
              position={node.position}
              onPersist={isPresentMode ? undefined : (...args) => persistTierBlock(node.data.source, ...args)}
              onNavigateSection={navigateSection}
            />
          </div>
        );
      }
      if (Array.isArray(cls) && cls.includes('language-map')) {
        const raw = (codeEl.children?.[0]?.value || '').replace(/\n$/, '');
        // Only a top-level block can be opened in place by render-edit.
        const canEdit = !isPresentMode && (!isRenderEdit || !!props['data-block-start']);
        return (
          <div className="note-embed-shell" data-source-line={props['data-source-line']}
            data-block-start={props['data-block-start']} data-block-end={props['data-block-end']}>
            <MapEmbed
              raw={raw}
              gameId={id}
              onPickMap={isPresentMode ? undefined : (choice) => persistMapBlock(node.data.source, node.position, choice)}
              onEditSyntax={canEdit ? () => editEmbedSyntax(node.data.source, node.position) : undefined}
            />
          </div>
        );
      }
      if (Array.isArray(cls) && cls.includes('language-build')) {
        const raw = (codeEl.children?.[0]?.value || '').replace(/\n$/, '');
        const canEdit = !isPresentMode && (!isRenderEdit || !!props['data-block-start']);
        return (
          <div className="note-embed-shell" data-source-line={props['data-source-line']}
            data-block-start={props['data-block-start']} data-block-end={props['data-block-end']}>
            <BuildEmbed
              raw={raw}
              gameId={id}
              noteLocked={isPresentMode}
              onPickBuild={isPresentMode ? undefined : (buildId) => persistBuildBlock(node.data.source, node.position, buildId)}
              onEditSyntax={canEdit ? () => editEmbedSyntax(node.data.source, node.position) : undefined}
              onOpenEditor={setEditorBuildId}
              notesApi={buildNotes}
            />
          </div>
        );
      }
      return <pre {...props}>{children}</pre>;
    },
    'block-editor': ({ node }) => {
      const target = node.data.target;
      if (!target || target.append) return null;
      return <BlockEditor initial={target.original} onCommit={(text) => commitBlock(target, text)} onCancel={() => setEditBlock(null)}
        taRef={blockTaRef} holdRef={blockHoldRef} onReady={handleBlockReady} />;
    },
  }), [iconMap, persistTierBlock, persistSourceRange, captureTableImage, clearTableImage, navigateSection, isPresentMode, commitBlock, handleBlockReady, id, isRenderEdit, persistMapBlock, persistBuildBlock, buildNotes, editEmbedSyntax]);

  if (!user) return (
    <>
      <Navbar />
      <div className="page-container" style={{ textAlign: 'center', paddingTop: '4rem' }}>
        <SignInPrompt>Please sign in to view notes.</SignInPrompt>
      </div>
    </>
  );

  const inlineSidebar = !loading && (!activeFileId || (!isMobile && sidebarOpen));
  const sidebar = (
    <Sidebar
      game={game}
      playthroughs={playthroughs}
      filesByPt={sortedFilesByPt}
      activePtId={activePtId}
      activeFileId={activeFileId}
      onSelectFile={selectFile}
      onNewFile={handleNewFile}
      onDeleteFile={handleDeleteFile}
      onRenameFile={handleRenameFile}
      onOpenGame={openGame}
      initialPtId={initialPtId}
      gameId={id}
      sort={fileSort}
      onToggleSortMode={toggleSortMode}
      onToggleSortDir={toggleSortDir}
    />
  );

  return (
    <>
      <Navbar />
      <GameTabBar gameId={id} ptId={activePtId || initialPtId} hasPlaythroughs={loading || playthroughs.length > 0} />
      {/* With no note open the file browser is the only way in, so it stays visible. */}
      <div className={`notes-workspace${inlineSidebar ? '' : ' notes-sidebar-collapsed'}${inlineSidebar && isMobile ? ' ws-browse' : ''}`}>

        {/* ── Left: Sidebar ── */}
        {inlineSidebar && sidebar}
        {isMobile && !inlineSidebar && !loading && (
          <SidebarDrawer title="Files" isOpen={sidebarOpen} onClose={() => setDrawerSidebarOpen(false)}>
            {sidebar}
          </SidebarDrawer>
        )}

        {/* ── Right: Editor ── */}
        <div className="notes-editor-area">

          {loading ? (
            <Flex justify="center" align="center" height="100%">
              <Loading />
            </Flex>
          ) : activeFileId ? (
            <>
              <div className="notes-editor-topbar">
              <HStack spacing={1} minW={0} flex={1}>
                <Tooltip label={sidebarOpen ? 'Hide files' : 'Show files'} openDelay={400} isDisabled={isMobile}>
                  <IconButton className="ws-tap" icon={<FiSidebar size={13} />} size="xs" variant="ghost"
                    aria-label={sidebarOpen ? 'Hide files' : 'Show files'} aria-pressed={sidebarOpen}
                    onClick={toggleSidebar}
                    style={{ color: sidebarOpen ? 'var(--color-accent)' : 'var(--color-text-muted)', flexShrink: 0 }} />
                </Tooltip>
                <FiFileText size={12} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />
                {renamingTopbar ? (
                  <RenameInput
                    value={activeFile?.title ?? 'Untitled'}
                    onConfirm={(title) => {
                      handleRenameFile(activeFileId, title);
                      setRenamingTopbar(false);
                    }}
                    onCancel={() => setRenamingTopbar(false)}
                  />
                ) : (
                  <Text
                    fontSize="xs" noOfLines={1} minW={0}
                    style={{ color: 'var(--color-text-muted)', cursor: 'default' }}
                    title="Double-click to rename"
                    onDoubleClick={() => setRenamingTopbar(true)}
                  >
                    {activeFile?.title ?? 'Untitled'}
                  </Text>
                )}
                </HStack>
                {isMobile ? (
                  // Phones: save and lock stay in the bar, the rest lives in the overflow menu.
                  <HStack spacing={1} flexShrink={0}>
                    {/* The zoom slider sits in a popover behind a compact "100%" button. */}
                    <Popover placement="bottom-end" isLazy>
                      <PopoverTrigger>
                        <button className="notes-zoom-reset notes-zoom-button ws-tap" aria-label="Zoom">
                          <FiSearch size={11} /> {previewZoom}%
                        </button>
                      </PopoverTrigger>
                      <Portal>
                        <PopoverContent w="220px" bg="var(--color-bg-surface)" borderColor="var(--color-border)">
                          <PopoverBody>
                            <HStack spacing={2}>
                              <input
                                type="range" min={100} max={300} step={10}
                                value={previewZoom}
                                onChange={e => setPreviewZoom(Number(e.target.value))}
                                className="notes-zoom-slider" style={{ flex: 1 }}
                              />
                              <span className="notes-zoom-label">{previewZoom}%</span>
                              <button className="notes-zoom-reset" onClick={() => setPreviewZoom(100)}
                                disabled={previewZoom === 100}>Reset</button>
                            </HStack>
                          </PopoverBody>
                        </PopoverContent>
                      </Portal>
                    </Popover>
                    {!isPresentMode && saving && <Spinner size="xs" style={{ color: 'var(--color-accent)' }} />}
                    {!isPresentMode && <IconButton className="ws-tap" size="sm" aria-label="Save" icon={<FiSave size={15} />}
                      onClick={handleManualSave} isDisabled={!isDirty || saving}
                      style={{
                        background: isDirty ? 'var(--color-accent)' : 'transparent',
                        color: isDirty ? 'var(--color-accent-text)' : 'var(--color-text-muted)', border: 'none',
                      }} />}
                    <IconButton className="ws-tap" size="sm" variant="ghost" onClick={toggleLocked}
                      aria-label={isPresentMode ? 'Unlock' : 'Lock'}
                      icon={isPresentMode ? <FiUnlock size={15} /> : <FiLock size={15} />}
                      style={{ color: 'var(--color-text-muted)' }} />
                    <Menu placement="bottom-end">
                      <MenuButton as={IconButton} className="ws-tap" size="sm" variant="ghost" aria-label="More actions"
                        icon={<FiMoreVertical size={16} />} style={{ color: 'var(--color-text-muted)' }} />
                      <Portal>
                        <MenuList fontSize="sm" minW="220px">
                          {!isPresentMode && (
                            <>
                              <MenuOptionGroup type="radio" value={editMode} onChange={changeEditMode}>
                                <MenuItemOption value="split">Side-by-side editing</MenuItemOption>
                                <MenuItemOption value="render">Render editing</MenuItemOption>
                              </MenuOptionGroup>
                              <MenuDivider />
                            </>
                          )}
                          <MenuItem icon={<FiBookmark size={13} />} onClick={handlePublish} isDisabled={publishing}>
                            Pin to bulletin
                          </MenuItem>
                          {isPresentMode && activeFileId != null && (
                            <ShareLinkMenuItems key={`${user?.id}-${activeFileId}`} fileId={activeFileId} />
                          )}
                          {!isPresentMode && (
                            <MenuItem icon={<FiHelpCircle size={13} />} onClick={() => setHelpOpen(true)}>Markdown help</MenuItem>
                          )}
                        </MenuList>
                      </Portal>
                    </Menu>
                  </HStack>
                ) : (
                <HStack spacing={2} flexShrink={0}>
                  {previewZoom !== 100 && (
                    <button className="notes-zoom-reset" onClick={() => setPreviewZoom(100)}>Reset</button>
                  )}
                  <input
                    type="range" min={100} max={300} step={10}
                    value={previewZoom}
                    onChange={e => setPreviewZoom(Number(e.target.value))}
                    className="notes-zoom-slider"
                  />
                  <span className="notes-zoom-label">{previewZoom}%</span>
                  {!isPresentMode && saving && (
                    <HStack spacing={1}>
                      <Spinner size="xs" style={{ color: 'var(--color-accent)' }} />
                      <Text fontSize="xs" style={{ color: 'var(--color-text-muted)' }}>Saving…</Text>
                    </HStack>
                  )}
                  {!isPresentMode && !saving && !isDirty && saved && (
                    <Text fontSize="xs" style={{ color: 'var(--color-text-muted)' }}>Saved</Text>
                  )}
                  {!isPresentMode && <IconButton icon={<FiHelpCircle size={14} />} size="xs" variant="ghost"
                    aria-label="Markdown help" onClick={() => setHelpOpen(true)}
                    style={{ color: 'var(--color-text-muted)' }} /> }
                  {!isPresentMode && <Button size="xs" leftIcon={<FiSave size={11} />}
                    onClick={handleManualSave} isLoading={saving} isDisabled={!isDirty}
                    style={{
                      background: isDirty ? 'var(--color-accent)' : 'var(--color-bg-subtle)',
                      color: isDirty ? 'var(--color-accent-text)' : 'var(--color-text-muted)', border: 'none',
                    }}>
                    Save
                  </Button> }
                  <Button
                    size="xs"
                    leftIcon={<FiBookmark size={12} />}
                    onClick={handlePublish}
                    isLoading={publishing}
                    style={{
                      background: 'var(--color-bg-subtle)',
                      color: 'var(--color-text-muted)', border: 'none',
                    }}
                  >
                    Pin
                  </Button>
                  {isPresentMode && activeFileId != null && (
                    <ShareLinkControls key={`${user?.id}-${activeFileId}`} fileId={activeFileId} />
                  )}
                  {!isPresentMode && (
                    <HStack spacing={0} className="notes-mode-switch">
                      <Tooltip label="Side by side: markdown editor + preview">
                        <IconButton icon={<FiColumns size={12} />} size="xs" aria-label="Side-by-side editing"
                          onClick={() => changeEditMode('split')}
                          className={editMode === 'split' ? 'active' : undefined} />
                      </Tooltip>
                      <Tooltip label="Render edit: double-click a block to edit it">
                        <IconButton icon={<FiEdit3 size={12} />} size="xs" aria-label="Render editing"
                          onClick={() => changeEditMode('render')}
                          className={editMode === 'render' ? 'active' : undefined} />
                      </Tooltip>
                    </HStack>
                  )}
                  <Button size="xs"
                    leftIcon={isPresentMode ? <FiUnlock size={11} /> : <FiLock size={11} />}
                    onClick={toggleLocked}
                    style={{
                      background: 'var(--color-bg-subtle)',
                      color: 'var(--color-text-muted)', border: 'none',
                    }}>
                    {isPresentMode ? 'Unlock' : 'Lock'}
                  </Button>
                </HStack>
                )}
              </div>

              {isRenderEdit && (
                <MarkdownToolbar
                  gameId={id}
                  textareaRef={toolTargetRef}
                  onChange={() => {}}
                  onOpenImageModal={() => ensureBlockTarget(() => { holdBlock(true); setImageModalOpen(true); })}
                  ensureTarget={ensureBlockTarget}
                  onPopover={holdBlock}
                  onPreviewTable={previewTableAction}
                  onOpenBuild={setEditorBuildId}
                  platform={gamepad}
                  iconGroups={iconGroups}
                  apiBase={apiBase}
                />
              )}

              {/* ── Split pane: editor left, preview right ── */}
              <div className="notes-split-pane" style={isLoadingFile ? { opacity: 0, pointerEvents: 'none' } : undefined}>
                {!isPresentMode && !isRenderEdit && <div className="notes-editor-body">
                  <MarkdownToolbar
                    gameId={id}
                    textareaRef={textareaRef}
                    onChange={applySourceChange}
                    onOpenImageModal={openImageModal}
                    onOpenBuild={setEditorBuildId}
                    platform={gamepad}
                    iconGroups={iconGroups}
                    apiBase={apiBase}
                  />
                  <SourceEditor
                    session={noteSession}
                    textareaRef={textareaRef}
                    className="notes-textarea notes-textarea-full"
                    onChange={handleChange}
                    onSelect={updateCursorLine}
                    onClick={updateCursorLine}
                    onKeyUp={updateCursorLine}
                    placeholder={`# Notes\n\nStart writing…\n\nMarkdown supported:\n- **bold**, *italic*, \`code\`\n- # Headings, > Blockquotes\n- | Tables |\n- ![alt](image-url) for images\n\nDrag & drop images to upload them.`}
                    spellCheck
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                    style={isDraggingOver ? { outline: '2px solid var(--color-accent)', outlineOffset: '-2px' } : undefined}
                  />
                </div>}

                {!isPresentMode && !isRenderEdit && <div className="notes-split-divider" />}

                <div ref={previewRef}
                  className={`notes-preview-content notes-preview-split${isRenderEdit ? ' notes-render-edit' : ''}`}
                  style={{ zoom: `${previewZoom}%`, cursor: isPresentMode ? 'pointer' : undefined }}
                  onClick={handlePreviewClick}
                  onDoubleClick={handlePreviewDoubleClick}>
                  {content.trim()
                    ? <NotePreview key={activeFileId} content={content} gamepad={gamepad} iconMap={iconMap}
                        editBlock={editBlock} components={markdownComponents} onReady={onPreviewReady} />
                    : !isRenderEdit && <Text style={{ color: 'var(--color-text-muted)', fontStyle: 'italic' }}>Nothing to preview yet…</Text>
                  }
                  {isRenderEdit && (editBlock?.append
                    ? <BlockEditor initial="" placeholder="Write markdown…  (Ctrl+Enter to finish, Esc to cancel)"
                        onCommit={appendBlock} onCancel={() => setEditBlock(null)}
                        taRef={blockTaRef} holdRef={blockHoldRef} onReady={handleBlockReady} />
                    : (
                      <button type="button" className="notes-add-block"
                        onClick={(e) => { e.stopPropagation(); setEditBlock({ append: true }); }}>
                        <FiPlus size={11} /> {content.trim() ? 'Add block' : 'Start writing'}
                      </button>
                    ))}
                </div>


              </div>
            </>
          ) : (
            <Flex justify="center" align="center" height="100%">
              <Text style={{ color: 'var(--color-text-muted)', fontStyle: 'italic' }}>
                {playthroughs.length === 0
                  ? 'No playthroughs yet. Add one from the game page.'
                  : 'Select a file or create a new one.'}
              </Text>
            </Flex>
          )}
        </div>
      </div>

      {game && gameModalOpen && (
        <GameDetailModal game={game} isOpen={gameModalOpen}
          onClose={() => setGameModalOpen(false)}
          onUpdated={() => api.games.get(id).then(setGame).catch(() => {})}
          onDeleted={() => setGameModalOpen(false)} />
      )}
      <MarkdownHelpModal isOpen={helpOpen} onClose={() => setHelpOpen(false)} />
      {editorBuildId && (
        <BuildEditorModal gameId={id} ptId={activePtId || initialPtId} buildId={editorBuildId}
          notesApi={buildNotes} onClose={() => setEditorBuildId(null)} />
      )}
      <ImageUploadModal
        isOpen={imageModalOpen}
        onClose={() => { setImageModalOpen(false); if (blockHoldRef.current) holdBlock(false); }}
        onInsert={handleImageInsert}
        gameId={id}
      />
      <RecentDrawer
        isOpen={drawerOpen}
        onToggle={() => setDrawerOpen(o => !o)}
        activeTab={!activeFile && drawerTab === 'contents' ? 'recent' : drawerTab}
        onTabChange={setDrawerTab}
        headings={activeFile ? headings : undefined}
        onHeadingClick={(h) => {
          // Scroll the preview and deep-link the section — works whether
          // locked/present or split.
          lastNavSlug.current = h.slug;
          navigateSection(h.slug);
          // In edit mode, also move the editor caret to the heading.
          if (!isPresentMode && textareaRef.current) {
            const source = textareaRef.current.value;
            const idx = source.indexOf(h.text);
            if (idx >= 0) {
              textareaRef.current.focus();
              textareaRef.current.setSelectionRange(idx, idx);
              textareaRef.current.scrollTop =
                (idx / source.length) * textareaRef.current.scrollHeight;
            }
          }
        }}
      />
    </>
  );
}
