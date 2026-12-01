'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Flex, HStack, Text, Button, Spinner, useToast, IconButton, Box, Tooltip,
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalCloseButton, ModalBody,
  Tabs, TabList, Tab, TabPanels, TabPanel, Input, FormControl, FormLabel,
  ModalFooter, VStack,
  Popover, PopoverTrigger, PopoverContent, PopoverBody, Portal,
} from '@chakra-ui/react';
import { ChevronRightIcon, ChevronDownIcon } from '@chakra-ui/icons';
import { FiSave, FiPlus, FiTrash2, FiFileText, FiFolder, FiHelpCircle, FiBold, FiItalic, FiCode, FiList, FiMinus, FiImage, FiUpload, FiLink, FiGrid, FiEye, FiEdit3, FiMap, FiTag, FiSearch, FiLayers, FiLock, FiUnlock, FiCamera, FiCopy, FiCheckSquare, FiColumns, FiPlusSquare, FiSidebar, FiCheckCircle } from 'react-icons/fi';
import { BsController } from 'react-icons/bs';
import { TbPin } from 'react-icons/tb';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkDirective from 'remark-directive';
import remarkFrontmatter from 'remark-frontmatter';
import rehypeRaw from 'rehype-raw';
import Navbar from '@/components/Navbar';
import GameDetailModal from '@/components/GameDetailModal';
import NotesDrawer from '@/components/NotesDrawer';
import RecentDrawer from '@/components/RecentDrawer';
import SidebarSortControl, { useSidebarSort } from '@/components/SidebarSortControl';
import GameTabBar from '@/components/GameTabBar';
import CameraCapture, { captureCameraFrame } from '@/components/CameraCapture';
import { useAuth } from '@/context/AuthContext';
import { api, getApiBase } from '@/utils/api';
import { copyText } from '@/utils/clipboard';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLastVisited } from '@/context/LastVisitedContext';
import { useTabState } from '@/context/TabStateContext';
import { ptSidebarLabel } from '@/utils/playthroughs';
import { detectGamepad, makeRemarkGamepadPlugin, GAMEPAD_MAP, PICKER_SECTIONS } from '@/utils/gamepad';
import { makeRemarkNoteIconPlugin, buildIconMap, iconTokenFor, normalizeIcon } from '@/utils/noteIcons';
import { makeRemarkNoteTablePlugin } from '@/utils/noteTables';
import { makeRemarkMetaPlugin } from '@/utils/metaBlocks';
import { makeRemarkFrontmatterPlugin } from '@/utils/frontmatter';
import NoteTable from '@/components/NoteTable';
import { slugify, rehypeHeadingIds, withHeadingSlugs } from '@/utils/headings';
import TierList from '@/components/TierList';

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

// ── Table row / column insertion ─────────────────────────────────────────────
// Used by the toolbar's "Add table row/column" — on a textarea at the cursor, or in
// render-edit on the table cell last clicked in the preview. Both work on lines of
// the markdown source; `at` is the 0-based line the cursor / clicked row is on.
const TABLE_DELIM_RE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

const lineOffset = (lines, i) => lines.slice(0, i).reduce((n, l) => n + l.length + 1, 0);

// The table (header line index `start`, last row `end`) that line `at` belongs to.
function findTableBlock(lines, at) {
  const isRow = (l) => l != null && l.trim() !== '' && l.includes('|');
  if (!isRow(lines[at])) return null;
  let start = at;
  while (isRow(lines[start - 1])) start--;
  let end = at;
  while (isRow(lines[end + 1])) end++;
  if (start + 1 > end || !TABLE_DELIM_RE.test(lines[start + 1])) return null;
  return { start, end };
}

// Offsets of the pipes that separate cells (escaped `\|` excluded).
const pipePositions = (line) => [...line.matchAll(/(?<!\\)\|/g)].map(m => m.index);

// Index of the cell `col` points into on `line` (0-based, ignoring a leading pipe).
function cellIndexAt(line, col) {
  const pipes = pipePositions(line);
  const lead = line.trim().startsWith('|') ? 1 : 0;
  return Math.max(0, pipes.filter(p => p < col).length - lead);
}

// Insert a blank row below line `at` (below the delimiter when `at` is the header).
// Cells are seeded like the preview's "+ Row": `[ ]` under `:check` columns, `-`
// under `:prio`.
function tableRowInsertion(text, at) {
  const lines = text.split('\n');
  const t = findTableBlock(lines, at);
  if (!t) return null;
  const header = lines[t.start].trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
  const cells = header.split(/(?<!\\)\|/).map((cell) => (
    /:(check|checkbox)(?![a-z0-9])/i.test(cell) ? '[ ]'
      : /:(prio|priority)(?![a-z0-9])/i.test(cell) ? '-'
      : ''
  ));
  const after = Math.max(at, t.start + 1);
  const insertAt = lineOffset(lines, after + 1) - 1;
  return { insertAt, insert: `\n| ${cells.join(' | ')} |`, caret: insertAt + 3 };
}

// Insert a column to the right of cell `cell` on every line of the table holding
// line `at`. `kind: 'check'` makes it a `:check` column of unticked `[ ]` boxes.
// Returns the table's source range, its replacement, and the range of the new
// header's name (so it can be selected for renaming).
function tableColumnInsertion(text, at, cell, kind = 'text') {
  const lines = text.split('\n');
  const t = findTableBlock(lines, at);
  if (!t) return null;
  const NAME = kind === 'check' ? 'Done' : 'New column';
  const header = kind === 'check' ? `${NAME} :check` : NAME;
  const blank = kind === 'check' ? '[ ]' : '';
  let nameAt = 0;
  const out = lines.slice(t.start, t.end + 1).map((line, i) => {
    const value = i === 0 ? header : i === 1 ? '---' : blank;
    const pipes = pipePositions(line);
    const lead = line.trim().startsWith('|') ? 1 : 0;
    const endPipe = pipes[cell + lead];
    if (endPipe == null) {
      // Short row or no trailing pipe: append as the last cell.
      const base = line.replace(/\s+$/, '');
      if (i === 0) nameAt = base.length + 3;
      return base.endsWith('|') ? `${base} ${value} |` : `${base} | ${value}`;
    }
    if (i === 0) nameAt = endPipe + 2;
    return `${line.slice(0, endPipe + 1)} ${value} |${line.slice(endPipe + 1)}`;
  });
  const start = lineOffset(lines, t.start);
  const end = lineOffset(lines, t.end) + lines[t.end].length;
  return { start, end, replacement: out.join('\n'), select: [start + nameAt, start + nameAt + NAME.length] };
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

  return (
    <Modal isOpen={isOpen} onClose={handleClose} isCentered size="md" returnFocusOnClose={false}>
      <ModalOverlay backdropFilter="blur(4px)" />
      <ModalContent style={{
        background: 'var(--color-bg-surface)',
        border: '1px solid var(--color-border)',
        color: 'var(--color-text-primary)',
      }}>
        <ModalHeader style={{ borderBottom: '1px solid var(--color-border-subtle)', fontSize: '0.95rem' }}>
          Insert Image
        </ModalHeader>
        <ModalCloseButton />
        <ModalBody py={4}>
          <Tabs index={tabIndex} onChange={setTabIndex} size="sm" variant="unstyled">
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
                <CameraCapture active={isOpen && tabIndex === 3} onCapture={setFile} />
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
                style={{ background: 'var(--color-accent)', color: 'white', border: 'none' }}>
                Insert
              </Button>
            </HStack>
          </ModalFooter>
        )}
      </ModalContent>
    </Modal>
  );
}

// ── Source-line mapping ───────────────────────────────────────────────────
// Tags each top-level preview block with the markdown line it starts on, so the
// block matching the editor cursor can be highlighted.
function rehypeSourceLine() {
  const tag = (node) => {
    const line = node.type === 'element' && node.position?.start?.line;
    if (line) {
      node.properties = node.properties || {};
      node.properties['data-source-line'] = line;
    }
  };
  return (tree) => {
    // Top-level blocks (paragraphs, headings, lists, tables, …). Their full line
    // range lets render-edit mode swap one block for its raw markdown.
    for (const node of tree.children || []) {
      tag(node);
      const pos = node.type === 'element' && node.position;
      if (pos?.start?.line && pos?.end?.line) {
        node.properties['data-block-start'] = pos.start.line;
        node.properties['data-block-end']   = pos.end.line;
      }
    }
    // Also tag table rows so the cursor highlights a single row, not the whole table.
    const visit = (node) => {
      if (node.type === 'element' && node.tagName === 'tr') tag(node);
      for (const child of node.children || []) visit(child);
    };
    visit(tree);
  };
}

// ── Render-edit mode ──────────────────────────────────────────────────────
// The top-level block being edited is replaced by a <block-editor> element, which
// markdownComponents renders as a textarea over that block's markdown lines. The
// rest of the note renders as usual, so list numbering, table indexes and the
// frontmatter panel are unaffected. Reads a ref because react-markdown re-runs its
// plugins on every render, and a stable plugin list keeps NoteTable state intact.
function makeRehypeBlockEditor(targetRef) {
  return () => (tree) => {
    const t = targetRef.current;
    if (!t || t.append) return;
    tree.children = (tree.children || []).map((node) => (
      node.type === 'element' && node.position?.start?.line === t.start
        ? { type: 'element', tagName: 'block-editor', properties: { 'data-start': t.start, 'data-end': t.end }, children: [] }
        : node
    ));
  };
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
function MarkdownToolbar({ textareaRef, onChange, onOpenImageModal, platform, iconGroups, apiBase,
  ensureTarget = (fn) => fn(), onPopover, onPreviewTable }) {
  const apply = (before, after = '', placeholder = '') => ensureTarget(() => {
    if (!textareaRef.current) return;
    insertAtCursor(textareaRef.current, before, after, placeholder);
    onChange(textareaRef.current.value);
  }, after ? { before, after } : null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);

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
    null,
    { icon: <BsController size={12} />, label: 'Insert gamepad button', action: () => openPicker(setPickerOpen) },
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
    </div>
  );
}

// ── Markdown help modal ───────────────────────────────────────────────────────
function MarkdownHelpModal({ isOpen, onClose }) {
  const SECTIONS = [
    { heading: 'Text formatting', rows: [['**bold**','Bold'],['*italic*','Italic'],['~~strikethrough~~','Strikethrough'],['`inline code`','Inline code']] },
    { heading: 'Headings',        rows: [['# H1','Heading 1'],['## H2','Heading 2'],['### H3','Heading 3']] },
    { heading: 'Lists',           rows: [['- item','Bullet list'],['1. item','Numbered list'],['- [ ] task','Task list']] },
    { heading: 'Other',           rows: [['> quote','Blockquote'],['---','Horizontal rule'],['[text](url)','Link'],['![alt](url)','Image'],['| A | B |','Table'],[':btn[cross]', 'Gamepad button (canonical name)'],['```code```','Code block']] },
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
  return (
    <Modal isOpen={isOpen} onClose={onClose} isCentered size="sm">
      <ModalOverlay backdropFilter="blur(4px)" />
      <ModalContent style={{
        background: 'var(--color-bg-surface)', border: '1px solid var(--color-border)',
        color: 'var(--color-text-primary)', maxHeight: '80vh', overflowY: 'auto',
      }}>
        <ModalHeader style={{ borderBottom: '1px solid var(--color-border-subtle)', fontSize: '0.9rem' }}>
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
        borderRadius: '3px', color: 'var(--color-text-primary)',
        fontSize: '0.8rem', padding: '1px 4px', width: '100%', outline: 'none',
      }}
    />
  );
}

// ── Sidebar ───────────────────────────────────────────────────────────────────
function Sidebar({ game, playthroughs, filesByPt, activePtId, activeFileId,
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
                onClick={() => togglePt(pt.id)}>
                {isOpen
                  ? <ChevronDownIcon  boxSize={3} style={{ flexShrink: 0 }} />
                  : <ChevronRightIcon boxSize={3} style={{ flexShrink: 0 }} />}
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
                      onClick={() => onSelectFile(pt.id, file.id)}>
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
}

// ── Hold-to-delete ────────────────────────────────────────────────────────────
const HOLD_DURATION = 1800;

function HoldToDelete({ onDelete }) {
  const [progress, setProgress] = useState(0);
  const [holding,  setHolding]  = useState(false);
  const startRef = useRef(null);
  const rafRef   = useRef(null);
  const firedRef = useRef(false);

  const tick = useCallback(() => {
    if (!startRef.current) return;
    const p = Math.min((Date.now() - startRef.current) / HOLD_DURATION, 1);
    setProgress(p);
    if (p < 1) { rafRef.current = requestAnimationFrame(tick); }
    else if (!firedRef.current) { firedRef.current = true; onDelete(); reset(); }
  }, [onDelete]);

  const reset = () => {
    cancelAnimationFrame(rafRef.current);
    startRef.current = null;
    firedRef.current = false;
    setProgress(0);
    setHolding(false);
  };

  const start = (e) => {
    e.preventDefault(); e.stopPropagation();
    startRef.current = Date.now(); firedRef.current = false;
    setHolding(true); rafRef.current = requestAnimationFrame(tick);
  };
  const stop = (e) => { e.stopPropagation(); if (!firedRef.current) reset(); };

  const radius = 10;
  const svgSize = radius * 2 + 4;
  const circumference = 2 * Math.PI * radius;

  return (
    <Tooltip label="Hold to delete" hasArrow placement="top" openDelay={400}>
      <Box as="button" display="inline-flex" alignItems="center" justifyContent="center"
        borderRadius="md" border="none" cursor="pointer" background="none"
        color={holding ? 'var(--color-danger)' : 'var(--color-text-muted)'}
        onMouseDown={start} onMouseUp={stop} onMouseLeave={stop}
        onTouchStart={start} onTouchEnd={stop}
        style={{ padding: '1px', flexShrink: 0 }}>
        {holding ? (
          <svg width={svgSize} height={svgSize} style={{ display: 'block' }}>
            <circle cx={svgSize/2} cy={svgSize/2} r={radius} fill="none" stroke="var(--color-danger)" strokeOpacity={0.2} strokeWidth={2} />
            <circle cx={svgSize/2} cy={svgSize/2} r={radius} fill="none" stroke="var(--color-danger)" strokeWidth={2}
              strokeDasharray={circumference} strokeDashoffset={circumference * (1 - progress)}
              strokeLinecap="round" transform={`rotate(-90 ${svgSize/2} ${svgSize/2})`} />
          </svg>
        ) : (
          <FiTrash2 size={11} />
        )}
      </Box>
    </Tooltip>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function NotesPage({ params }) {
  const { id, ptId: initialPtId } = params;
  const toast    = useToast();
  const { user } = useAuth();
  const { visitNotes } = useLastVisited();
  const { notesState, setNotesState } = useTabState();
  const router = useRouter();
  const searchParams = useSearchParams();
  // Incremented each render pass to assign 1-based index to each NoteTable
  const tableCounterRef = useRef(0);

  const [game, setGame]                     = useState(null);
  const [playthroughs, setPlaythroughs]     = useState([]);
  const [filesByPt, setFilesByPt]           = useState({});
  const { sort: fileSort, toggleMode: toggleSortMode, toggleDir: toggleSortDir, sortItems: sortFiles } =
    useSidebarSort('grimoire:notesSort');
  const [apiBase, setApiBase]               = useState('');
  const [iconGroups, setIconGroups]         = useState([]); // [{ name, icons: [url] }]

  const [renamingTopbar, setRenamingTopbar] = useState(false);
  const [loading, setLoading]               = useState(true);
  const [saving, setSaving]                 = useState(false);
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
  const [isMobile] = useState(() =>
    typeof window !== 'undefined' && !!window.matchMedia?.('(max-width: 768px)').matches);
  const [mobileUnlocked, setMobileUnlocked] = useState({});
  // File browser starts collapsed. Desktop remembers the last choice; phones always
  // start collapsed and fold it away again after a file is picked.
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    if (typeof window === 'undefined' || isMobile) return false;
    try { return localStorage.getItem('grimoire:notesSidebarOpen') === '1'; } catch { return false; }
  });
  const toggleSidebar = () => setSidebarOpen((open) => {
    if (!isMobile) { try { localStorage.setItem('grimoire:notesSidebarOpen', open ? '0' : '1'); } catch {} }
    return !open;
  });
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
  const [recentOpen, setRecentOpen]         = useState(false);

  // ── All persisted via TabStateContext (survives tab switches) ─────────────
  const activePtId   = notesState.activePtId;
  const activeFileId = notesState.activeFileId;
  const content      = notesState.content;
  const saved        = notesState.saved;

  const setActivePtId   = (val) => setNotesState((s) => ({ ...s, activePtId: val }));
  const setActiveFileId = (val) => setNotesState((s) => ({ ...s, activeFileId: val }));
  const setContent      = (val) => setNotesState((s) => ({ ...s, content: val }));
  const setSaved        = (val) => setNotesState((s) => ({ ...s, saved: val }));

  const [activeLine, setActiveLine]       = useState(null);
  const [isLoadingFile, setIsLoadingFile] = useState(false);

  const saveTimer        = useRef(null);
  const textareaRef      = useRef(null);
  const previewRef       = useRef(null);
  const lastNavSlug      = useRef(null); // last heading slug auto-scrolled from the URL
  const contentRef       = useRef(content); // kept in sync below — lets markdownComponents read latest content without being a dep
  const isPresentModeRef = useRef(false);
  const editBlockRef     = useRef(null);
  const blockTaRef       = useRef(null);  // textarea of the open render-edit block
  const blockHoldRef     = useRef(false); // keeps that block open while a picker/modal has focus
  const pendingToolRef   = useRef(null);  // toolbar action waiting for a block to open

  // Keep contentRef current so markdownComponents can read it without being recreated.
  contentRef.current = content;

  // Lock state is per active note file.
  // While a new file is loading, keep the previous file's lock state so the
  // editor/preview layout doesn't flash between modes before content arrives.
  const isPresentMode = isLoadingFile
    ? isPresentModeRef.current
    : !!(activeFileId != null && (lockedFiles[activeFileId] || (isMobile && !mobileUnlocked[activeFileId])));
  if (!isLoadingFile) isPresentModeRef.current = isPresentMode;
  const isRenderEdit = !isPresentMode && editMode === 'render';
  editBlockRef.current = editBlock;

  const changeEditMode = (mode) => {
    setEditMode(mode);
    try { localStorage.setItem('grimoire:notesEditMode', mode); } catch {}
  };

  // Drop an open block editor when the note or the mode changes underneath it.
  useEffect(() => { setEditBlock(null); }, [activeFileId, isRenderEdit]);

  const toggleLocked = () => {
    if (activeFileId == null) return;
    if (isMobile) {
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

  const isDirty = content !== saved;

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
    lastCellRef.current = e.target.closest?.('td, th') ?? null;
    if (!isPresentMode) return;
    const el = e.target.closest?.('[data-source-line]');
    if (!el) return;
    setActiveLine(Number(el.getAttribute('data-source-line')));
  }, [isPresentMode]);

  // Render-edit: double-click a top-level block to edit its markdown in place.
  // Controls inside the preview (table cells, checkboxes, links…) keep their own
  // double-click; a handled one calls preventDefault.
  const handlePreviewDoubleClick = useCallback((e) => {
    if (!isRenderEdit || e.defaultPrevented) return;
    if (e.target.closest?.('input, textarea, button, select, a')) return;
    const el = e.target.closest?.('[data-block-start]');
    if (!el || !previewRef.current?.contains(el)) return;
    const start = Number(el.getAttribute('data-block-start'));
    const end   = Number(el.getAttribute('data-block-end'));
    if (!start || !end) return;
    e.preventDefault();
    window.getSelection?.()?.removeAllRanges();
    setEditBlock({ start, end, original: contentRef.current.split('\n').slice(start - 1, end).join('\n') });
  }, [isRenderEdit]);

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
    const load = async () => {
      try {
        const [g, pts] = await Promise.all([api.games.get(id), api.playthroughs.list(id)]);

        setGame(g);
        setPlaythroughs(pts);
        const fileLists = await Promise.all(pts.map(pt => api.noteFiles.list(pt.id)));
        const byPt = {};
        pts.forEach((pt, i) => { byPt[pt.id] = fileLists[i]; });
        setFilesByPt(byPt);

        // If we already have this file open in context, don't re-fetch — just restore UI
        const urlFileId = searchParams.get('fileId') ? Number(searchParams.get('fileId')) : null;
        const savedFileId = notesState.activeFileId;
        const allFiles = Object.values(byPt).flat();
        const restoredFile = urlFileId
          ? allFiles.find(f => f.id === urlFileId)
          : savedFileId ? allFiles.find(f => f.id === savedFileId) : null;

        if (restoredFile) {
          const restoredPtId = Object.keys(byPt).find(ptId =>
            byPt[ptId].some(f => f.id === restoredFile.id)
          );
          setActivePtId(restoredPtId);
          setActiveFileId(restoredFile.id);
          if (urlFileId) {
            const file = await api.noteFiles.get(restoredFile.id);
            setContent(file.content || '');
            setSaved(file.content || '');
          }
        } else {
          const targetPt = pts.find(p => String(p.id) === String(initialPtId)) ?? pts[0];
          if (targetPt) {
            // Open whichever file the sidebar will show first under the current sort.
            const files = sortFiles(byPt[targetPt.id] || [], f => f.title, f => f.updated_at ?? f.created_at);
            if (files.length > 0) await openFile(targetPt.id, files[0].id);
            else setActivePtId(targetPt.id);
          }
        }
      } catch (err) {
        toast({ title: 'Failed to load', description: err.message, status: 'error', duration: 4000 });
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [id, user]);

  const openFile = async (ptId, fileId) => {
    clearTimeout(saveTimer.current);
    if (isDirty && activeFileId) { await api.noteFiles.save(activeFileId, { content }); setSaved(content); }
    setIsLoadingFile(true);
    setActivePtId(ptId);
    setActiveFileId(fileId);
    // Write fileId to the URL so users can copy the address bar to deep-link.
    // Drop any heading anchor — it belonged to the previously open file.
    const params = new URLSearchParams(searchParams.toString());
    params.set('fileId', fileId);
    params.delete('heading');
    lastNavSlug.current = null;
    router.replace(`?${params.toString()}`, { scroll: false });
    try {
      const file = await api.noteFiles.get(fileId);
      setContent(file.content || '');
      setSaved(file.content || '');
    } catch (err) {
      toast({ title: 'Failed to open file', description: err.message, status: 'error', duration: 3000 });
    } finally {
      setIsLoadingFile(false);
    }
  };

  // Resolves true once the text is stored (callers that must wait for that check it).
  const save = useCallback(async (text) => {
    if (!activeFileId) return false;
    setSaving(true);
    try {
      const updated = await api.noteFiles.save(activeFileId, { content: text });
      setSaved(text);
      // Keep the sidebar's modified date current so "recent" sorting stays live.
      setFilesByPt(prev => {
        const next = { ...prev };
        for (const ptId of Object.keys(next)) {
          next[ptId] = next[ptId].map(f => f.id === activeFileId ? { ...f, updated_at: updated.updated_at } : f);
        }
        return next;
      });
      return true;
    }
    catch (err) { toast({ title: 'Auto-save failed', description: err.message, status: 'error', duration: 3000 }); return false; }
    finally { setSaving(false); }
  }, [activeFileId]);

  const handleChange = (e) => {
    const val = e.target.value;
    setContent(val);
    updateCursorLine();
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => save(val), 2000);
  };

  const handleManualSave = () => { clearTimeout(saveTimer.current); save(content); };
  useEffect(() => () => clearTimeout(saveTimer.current), []);

  // Apply an edit made from the rendered preview back to the markdown source, then
  // persist via the normal debounced save. Reads the live content from a ref so the
  // callback identity survives typing — see markdownComponents below.
  const applySourceChange = useCallback((next) => {
    // Update the ref now, not on the next render, so a second preview edit in the
    // same tick (e.g. a cell editor committing just before a table insert) builds
    // on this one instead of the stale text.
    contentRef.current = next;
    setContent(next);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => save(next), 2000);
  }, [save]);

  // Replace a ```tier block (by its line range) with regenerated body text.
  // Used by the interactive TierList.
  const persistTierBlock = useCallback((position, body) => {
    if (!position) return;
    const lines = contentRef.current.split('\n');
    const block = '```tier\n' + body + '\n```';
    applySourceChange([
      ...lines.slice(0, position.start.line - 1),
      block,
      ...lines.slice(position.end.line),
    ].join('\n'));
  }, [applySourceChange]);

  // Replace a source range [start, end) — used by note-table checkbox toggles and
  // priority nudges, which carry the offsets of their token in the markdown, and by
  // inline text-cell edits.
  // `expected`, when given, is what the range must still hold — async writers (the
  // table camera button, the cell editor) pass it so an edit made while they waited
  // isn't clobbered.
  const persistSourceRange = useCallback((start, end, text, expected) => {
    if (!Number.isInteger(start) || !Number.isInteger(end)) return;
    const cur = contentRef.current;
    if (expected != null && cur.slice(start, end) !== expected) {
      toast({ title: 'Note changed meanwhile — table edit not applied', status: 'warning', duration: 3000 });
      return;
    }
    applySourceChange(cur.slice(0, start) + text + cur.slice(end));
  }, [applySourceChange, toast]);

  // Render-edit commit: swap lines [start, end] for the edited text. Bails if those
  // lines changed since editing began (e.g. a checkbox toggled meanwhile).
  const commitBlock = useCallback((target, text) => {
    setEditBlock(null);
    const { start, end, original } = target;
    if (text === original) return;
    const lines = contentRef.current.split('\n');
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
  }, [applySourceChange, toast]);

  // Render-edit "Add block": append a new block to the end of the note.
  const appendBlock = useCallback((text) => {
    setEditBlock(null);
    const add = text.replace(/\n+$/, '');
    if (!add.trim()) return;
    const cur = contentRef.current.replace(/\s+$/, '');
    applySourceChange(cur ? `${cur}\n\n${add}\n` : `${add}\n`);
  }, [applySourceChange]);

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
    const el = anchor?.closest?.('td[data-cell-kind="text"][data-src-start], [data-block-start]');
    if (!el) return false;

    const src = contentRef.current;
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
    persistSourceRange(from + at, from + at + text.length, before + text + after, text);
    return true;
  }, [persistSourceRange, toast]);

  const ensureBlockTarget = useCallback((fn, wrap) => {
    if (toolTargetRef.current) { fn(); return; }
    if (wrap && wrapPreviewSelection(wrap)) return;
    pendingToolRef.current = fn;
    setEditBlock({ append: true });
  }, [toolTargetRef, wrapPreviewSelection]);
  // Render-edit "Add table row/column" (kind 'row' | 'text' | 'check') with no editor open: act on the table cell
  // that's focused (cell editor), holds the selection, or was last clicked.
  const previewTableAction = useCallback((kind) => {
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

    const cur = contentRef.current;
    if (kind === 'row') {
      const r = tableRowInsertion(cur, line - 1);
      if (r) { applySourceChange(cur.slice(0, r.insertAt) + r.insert + cur.slice(r.insertAt)); return; }
    } else {
      const r = tableColumnInsertion(cur, line - 1, col, kind);
      if (r) { applySourceChange(cur.slice(0, r.start) + r.replacement + cur.slice(r.end)); return; }
    }
    toast({ title: 'Could not find that table in the markdown', status: 'warning', duration: 3000 });
  }, [applySourceChange, toast]);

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
  const clearTableImage = useCallback(async (start, end, expected) => {
    const cur = contentRef.current;
    if (cur.slice(start, end) !== expected) {
      toast({ title: 'Note changed meanwhile — image not removed', status: 'warning', duration: 3000 });
      return;
    }
    const next = cur.slice(0, start) + cur.slice(end);
    applySourceChange(next);
    clearTimeout(saveTimer.current); // save now rather than after the debounce
    if (!(await save(next))) return;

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
  }, [id, save, applySourceChange, toast]);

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
      router.replace(`?${params.toString()}`, { scroll: false });
    }
    return !!el;
  }, [router]);

  // Deep-link: when the URL carries a ?heading=<slug>, scroll the preview to it
  // once the file's content has rendered. Guarded so typing (which changes
  // `content` but not the slug) doesn't keep yanking the scroll position.
  useEffect(() => {
    const slug = searchParams.get('heading');
    if (!slug) { lastNavSlug.current = null; return; }
    if (!content || lastNavSlug.current === slug) return;
    // The preview may not be painted yet on first load — retry briefly.
    let tries = 0;
    const tryScroll = () => {
      if (navigateSection(slug, { writeUrl: false })) {
        lastNavSlug.current = slug;
      } else if (tries++ < 10) {
        setTimeout(tryScroll, 100);
      }
    };
    const t = setTimeout(tryScroll, 50);
    return () => clearTimeout(t);
  }, [content, searchParams, navigateSection]);

  const handleImageInsert = (markdown) => {
    if (isRenderEdit && toolTargetRef.current) {
      insertAtCursor(toolTargetRef.current, markdown);
      return;
    }
    const ta = textareaRef.current;
    if (ta) {
      insertAtCursor(ta, markdown);
      const newVal = ta.value;
      setContent(newVal);
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => save(newVal), 2000);
    } else {
      const newVal = content + '\n' + markdown;
      setContent(newVal);
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => save(newVal), 2000);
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

  const handleNewFile = async (ptId) => {
    try {
      const file = await api.noteFiles.create(ptId, { title: 'Untitled' });
      setFilesByPt(prev => ({ ...prev, [ptId]: [...(prev[ptId] || []), file] }));
      await openFile(ptId, file.id);
    } catch (err) { toast({ title: 'Failed to create file', description: err.message, status: 'error', duration: 3000 }); }
  };

  const handleDeleteFile = async (ptId, fileId) => {
    try {
      await api.noteFiles.delete(fileId);
      const remaining = (filesByPt[ptId] || []).filter(f => f.id !== fileId);
      setFilesByPt(prev => ({ ...prev, [ptId]: remaining }));
      if (activeFileId === fileId) {
        const displayed = sortFiles(remaining, f => f.title, f => f.updated_at ?? f.created_at);
        if (displayed.length > 0) await openFile(ptId, displayed[0].id);
        else { setActiveFileId(null); setContent(''); setSaved(''); }
      }
    } catch (err) { toast({ title: 'Failed to delete file', description: err.message, status: 'error', duration: 3000 }); }
  };

  const handleRenameFile = async (fileId, title) => {
    try {
      const updated = await api.noteFiles.save(fileId, { title });
      setFilesByPt(prev => {
        const next = { ...prev };
        for (const ptId of Object.keys(next)) next[ptId] = next[ptId].map(f => f.id === fileId ? { ...f, title, updated_at: updated.updated_at } : f);
        return next;
      });
    } catch (err) { toast({ title: 'Rename failed', description: err.message, status: 'error', duration: 3000 }); }
  };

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

  // Stable plugin/component identities for the markdown preview. Recreating these
  // inline on every render makes react-markdown remount custom components (e.g.
  // NoteTable), which would wipe a table's active filter and sort. That is why the
  // preview→source callbacks below read `contentRef` instead of closing over
  // `content`: depending on `content` would rebuild them on every keystroke.
  // These hooks must run before any early return below to satisfy the Rules of Hooks.
  const remarkPlugins = useMemo(
    // The note-table plugin runs directly after the meta plugin (which restores
    // `:check` & co. from directive nodes to text) and before the gamepad/icon
    // plugins, so it still sees each cell's text nodes intact.
    () => [remarkGfm, remarkFrontmatter, makeRemarkFrontmatterPlugin(), remarkDirective, makeRemarkMetaPlugin(), makeRemarkNoteTablePlugin(), makeRemarkGamepadPlugin(gamepad), makeRemarkNoteIconPlugin(iconMap)],
    [gamepad, iconMap],
  );
  const rehypePlugins = useMemo(() => [rehypeRaw, rehypeSourceLine, rehypeHeadingIds, makeRehypeBlockEditor(editBlockRef)], []);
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
      const idx = ++tableCounterRef.current;
      // Tables are keyed st1, st2, … by their order on the page. Accept a bare
      // `st` as a convenience alias for the first table.
      const fromUrl = searchParams.get(`st${idx}`) ?? (idx === 1 ? searchParams.get('st') : null);
      const init = props['data-search-cols'] ? (fromUrl ?? '') : '';
      return <NoteTable tableIndex={idx} initialSearch={init} onSourceEdit={persistSourceRange} onCaptureImage={captureTableImage} onClearImage={clearTableImage} locked={isPresentMode} {...props} />;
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
              headings={extractHeadings(contentRef.current).map(h => ({ ...h, slug: slugify(h.text) }))}
              position={node.position}
              onPersist={isPresentMode ? undefined : persistTierBlock}
              onNavigateSection={navigateSection}
            />
          </div>
        );
      }
      return <pre {...props}>{children}</pre>;
    },
    'block-editor': () => {
      const target = editBlockRef.current;
      if (!target || target.append) return null;
      return <BlockEditor initial={target.original} onCommit={(text) => commitBlock(target, text)} onCancel={() => setEditBlock(null)}
        taRef={blockTaRef} holdRef={blockHoldRef} onReady={handleBlockReady} />;
    },
  }), [iconMap, searchParams, persistTierBlock, persistSourceRange, captureTableImage, clearTableImage, navigateSection, isPresentMode, commitBlock, handleBlockReady]);

  if (!user) return (
    <>
      <Navbar />
      <div className="page-container" style={{ textAlign: 'center', paddingTop: '4rem' }}>
        <Text style={{ color: 'var(--color-text-muted)' }}>Please sign in to view notes.</Text>
      </div>
    </>
  );

  return (
    <>
      <Navbar />
      <GameTabBar gameId={id} ptId={activePtId || initialPtId} hasPlaythroughs={loading || playthroughs.length > 0} />
      {/* With no note open the file browser is the only way in, so it stays visible. */}
      <div className={`notes-workspace${!loading && (sidebarOpen || !activeFileId) ? '' : ' notes-sidebar-collapsed'}`}>

        {/* ── Left: Sidebar ── */}
        {loading || !(sidebarOpen || !activeFileId) ? null : (
          <Sidebar
            game={game}
            playthroughs={playthroughs}
            filesByPt={sortedFilesByPt}
            activePtId={activePtId}
            activeFileId={activeFileId}
            onSelectFile={(ptId, fileId) => { if (isMobile) setSidebarOpen(false); return openFile(ptId, fileId); }}
            onNewFile={handleNewFile}
            onDeleteFile={handleDeleteFile}
            onRenameFile={handleRenameFile}
            onOpenGame={() => setGameModalOpen(true)}
            initialPtId={initialPtId}
            gameId={id}
            sort={fileSort}
            onToggleSortMode={toggleSortMode}
            onToggleSortDir={toggleSortDir}
          />
        )}

        {/* ── Right: Editor ── */}
        <div className="notes-editor-area">

          {loading ? (
            <Flex justify="center" align="center" height="100%">
              <Spinner style={{ color: 'var(--color-accent)' }} />
            </Flex>
          ) : activeFileId ? (
            <>
              <div className="notes-editor-topbar">
              <HStack spacing={1} minW={0} flex={1}>
                <Tooltip label={sidebarOpen ? 'Hide files' : 'Show files'} openDelay={400}>
                  <IconButton icon={<FiSidebar size={13} />} size="xs" variant="ghost"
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
                <HStack spacing={2} flexShrink={0}>
                  {isMobile ? (
                    // Phones: the slider lives in a popover behind a compact "100%" button.
                    <Popover placement="bottom-end" isLazy>
                      <PopoverTrigger>
                        <button className="notes-zoom-reset notes-zoom-button" aria-label="Zoom">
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
                  ) : (
                    <>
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
                    </>
                  )}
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
                      color: isDirty ? 'white' : 'var(--color-text-muted)', border: 'none',
                    }}>
                    Save
                  </Button> }
                  <Button
                    size="xs"
                    leftIcon={<TbPin size={12} />}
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
                    <Tooltip label="Copy raw markdown URL">
                      <IconButton
                        icon={<FiCopy size={13} />}
                        size="xs"
                        aria-label="Copy raw markdown URL"
                        style={{
                          background: 'var(--color-bg-subtle)',
                          color: 'var(--color-text-muted)', border: 'none',
                        }}
                        onClick={async () => {
                          const base = await getApiBase();
                          const url = `${base}/api/note-files/${activeFileId}/raw`;
                          const ok = await copyText(url);
                          toast(ok
                            ? { title: 'URL copied', status: 'success', duration: 2000, isClosable: true }
                            // Show the URL so it can still be copied by hand.
                            : { title: 'Could not copy the URL', description: url, status: 'error', duration: 8000, isClosable: true });
                        }}
                      />
                    </Tooltip>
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
              </div>

              {isRenderEdit && (
                <MarkdownToolbar
                  textareaRef={toolTargetRef}
                  onChange={() => {}}
                  onOpenImageModal={() => ensureBlockTarget(() => { holdBlock(true); setImageModalOpen(true); })}
                  ensureTarget={ensureBlockTarget}
                  onPopover={holdBlock}
                  onPreviewTable={previewTableAction}
                  platform={gamepad}
                  iconGroups={iconGroups}
                  apiBase={apiBase}
                />
              )}

              {/* ── Split pane: editor left, preview right ── */}
              <div className="notes-split-pane" style={isLoadingFile ? { opacity: 0, pointerEvents: 'none' } : undefined}>
                {!isPresentMode && !isRenderEdit && <div className="notes-editor-body">
                  <MarkdownToolbar
                    textareaRef={textareaRef}
                    onChange={(val) => {
                      setContent(val);
                      clearTimeout(saveTimer.current);
                      saveTimer.current = setTimeout(() => save(val), 2000);
                    }}
                    onOpenImageModal={() => setImageModalOpen(true)}
                    platform={gamepad}
                    iconGroups={iconGroups}
                    apiBase={apiBase}
                  />
                  <textarea
                    ref={textareaRef}
                    className="notes-textarea notes-textarea-full"
                    value={content}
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
                    ? (tableCounterRef.current = 0, <ReactMarkdown
                        remarkPlugins={remarkPlugins}
                        rehypePlugins={rehypePlugins}
                        components={markdownComponents}
                      >{content}</ReactMarkdown>)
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

                {/* TOC drawer + pull tab */}
                <NotesDrawer
                  isOpen={drawerOpen}
                  onToggle={() => setDrawerOpen(o => !o)}
                  activeTab={drawerTab}
                  onTabChange={setDrawerTab}
                  headings={withHeadingSlugs(extractHeadings(content))}
                  onHeadingClick={(h) => {
                    // Scroll the preview and deep-link the section — works whether
                    // locked/present or split.
                    lastNavSlug.current = h.slug;
                    navigateSection(h.slug);
                    // In edit mode, also move the editor caret to the heading.
                    if (!isPresentMode && textareaRef.current) {
                      const idx = content.indexOf(h.text);
                      if (idx >= 0) {
                        textareaRef.current.focus();
                        textareaRef.current.setSelectionRange(idx, idx);
                        textareaRef.current.scrollTop =
                          (idx / content.length) * textareaRef.current.scrollHeight;
                      }
                    }
                  }}
                />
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

      {game && (
        <GameDetailModal game={game} isOpen={gameModalOpen}
          onClose={() => setGameModalOpen(false)}
          onUpdated={() => api.games.get(id).then(setGame).catch(() => {})}
          onDeleted={() => setGameModalOpen(false)} />
      )}
      <MarkdownHelpModal isOpen={helpOpen} onClose={() => setHelpOpen(false)} />
      <ImageUploadModal
        isOpen={imageModalOpen}
        onClose={() => { setImageModalOpen(false); if (blockHoldRef.current) holdBlock(false); }}
        onInsert={handleImageInsert}
        gameId={id}
      />
      {/* Standalone Recent/Bulletin drawer — only for the no-file empty state.
          When a file is open, NotesDrawer (which also has the CONTENTS/TOC tab)
          is rendered instead; showing both stacks them on the same edge and
          hides the TOC. */}
      {!activeFile && <RecentDrawer isOpen={recentOpen} onToggle={() => setRecentOpen(o => !o)} />}
    </>
  );
}
