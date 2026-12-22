'use client';

import { memo, useEffect, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkDirective from 'remark-directive';
import remarkFrontmatter from 'remark-frontmatter';
import rehypeRaw from 'rehype-raw';
import { makeRemarkNoteTablePlugin } from '@/utils/noteTables';
import { makeRemarkMetaPlugin } from '@/utils/metaBlocks';
import { makeRemarkFrontmatterPlugin } from '@/utils/frontmatter';
import { makeRemarkGamepadPlugin } from '@/utils/gamepad';
import { makeRemarkNoteIconPlugin } from '@/utils/noteIcons';
import { rehypeHeadingIds } from '@/utils/headings';
import { rehypePreviewSource } from '@/utils/noteEdits.mjs';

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
// frontmatter panel are unaffected.
function makeRehypeBlockEditor(target) {
  return () => (tree) => {
    const t = target;
    if (!t || t.append) return;
    tree.children = (tree.children || []).map((node) => (
      node.type === 'element' && node.position?.start?.line === t.start
        ? { type: 'element', tagName: 'block-editor', data: { target }, properties: { 'data-start': t.start, 'data-end': t.end }, children: [] }
        : node
    ));
  };
}

function NotePreview({ content, gamepad, iconMap, components, editBlock, onReady }) {
  useEffect(onReady, [onReady]);
  const remarkPlugins = useMemo(
    // The note-table plugin runs directly after the meta plugin (which restores
    // `:check` & co. from directive nodes to text) and before the gamepad/icon
    // plugins, so it still sees each cell's text nodes intact.
    () => [remarkGfm, remarkFrontmatter, makeRemarkFrontmatterPlugin(), remarkDirective, makeRemarkMetaPlugin(), makeRemarkNoteTablePlugin(), makeRemarkGamepadPlugin(gamepad), makeRemarkNoteIconPlugin(iconMap)],
    [gamepad, iconMap],
  );
  const rehypePlugins = useMemo(() => [rehypeRaw, rehypeSourceLine, rehypeHeadingIds, rehypePreviewSource, makeRehypeBlockEditor(editBlock)], [editBlock]);
  return (
    <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={components}>
      {content}
    </ReactMarkdown>
  );
}

export default memo(NotePreview);
