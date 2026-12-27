'use client';

import { useState } from 'react';
import { FiLink, FiX } from 'react-icons/fi';
import Loading from '@/components/Loading';
import { detectGamepad, makeRemarkGamepadPlugin } from '@/utils/gamepad';
import { makeRemarkNoteTablePlugin } from '@/utils/noteTables';
import NoteTable from '@/components/NoteTable';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkDirective from 'remark-directive';
import remarkFrontmatter from 'remark-frontmatter';
import rehypeRaw from 'rehype-raw';
import { makeRemarkMetaPlugin } from '@/utils/metaBlocks';
import { makeRemarkFrontmatterPlugin } from '@/utils/frontmatter';
import { copyText } from '@/utils/clipboard';

export default function BulletinReader({ post, loading, onClose }) {
  const [copied, setCopied] = useState(false);
  const [zoom, setZoom] = useState(100);
  const gamepad = detectGamepad(post?.platform);

  const handleCopyLink = () => {
    const url = `${window.location.origin}/#bulletin-${post.id}`;
    copyText(url).then((ok) => {
      if (!ok) return;

      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 200,
        background: 'rgba(0,0,0,0.6)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        backdropFilter: 'blur(4px)',

      }}
      onClick={onClose}
    >
      <div
        style={{
          background: 'var(--color-bg-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-md)',
          width: 'min(1100px, 95vw)',
          maxHeight: '92vh',
          display: 'flex', flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: 'var(--shadow-lg)',
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '12px 16px',
          borderBottom: '1px solid var(--color-border-subtle)',
          flexShrink: 0,
          gap: '8px',
        }}>
          <span style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--color-text-primary)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {loading ? 'Loading…' : (post?.title || 'Note')}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
            {zoom !== 100 && (
              <button className="notes-zoom-reset" onClick={() => setZoom(100)}>Reset</button>
            )}
            <input
              type="range" min={100} max={300} step={10}
              value={zoom}
              onChange={e => setZoom(Number(e.target.value))}
              className="notes-zoom-slider"
            />
            <span className="notes-zoom-label">{zoom}%</span>
            {post && (
              <button
                onClick={handleCopyLink}
                title={copied ? 'Copied!' : 'Copy shareable link'}
                style={{
                  background: 'none', border: 'none',
                  cursor: 'pointer', borderRadius: '4px',
                  color: copied ? 'var(--color-accent)' : 'var(--color-text-muted)',
                  padding: '2px 4px', display: 'flex', alignItems: 'center',
                  transition: 'color 0.15s',
                }}
              >
                <FiLink size={13} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              style={{
                background: 'none', border: 'none', cursor: 'pointer',
                color: 'var(--color-text-muted)', display: 'inline-flex', alignItems: 'center',
                padding: '4px', borderRadius: 'var(--radius-xs)',
              }}
            ><FiX size={16} /></button>
          </div>
        </div>
        {/* Content */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '1rem 1.25rem' }}>
          <div className="notes-preview-content" style={{ zoom: `${zoom}%` }}>
          {loading ? (
            <Loading compact label="Loading…" />

          ) : post?.content?.trim() ? (
            <ReactMarkdown
              remarkPlugins={[remarkGfm, remarkFrontmatter, makeRemarkFrontmatterPlugin(), remarkDirective, makeRemarkMetaPlugin(), makeRemarkNoteTablePlugin(), makeRemarkGamepadPlugin(gamepad)]}
              rehypePlugins={[rehypeRaw]}
              components={{
                img: ({ node, ...props }) => (
                  <div className="img-resizer"><img alt="" {...props} /></div>
                ),
                // No onSourceEdit: the bulletin preview is read-only, so checkboxes
                // and priority pills render disabled (search + sorting still work).
                // Map and build embeds need the owner's data; say so instead of showing the block.
                pre: ({ node, ...props }) => {
                  const cls = node?.children?.[0]?.properties?.className;
                  if (cls?.includes?.('language-map')) {
                    return <div className="map-embed map-embed-problem">Embedded map (shown only in the note itself).</div>;
                  }
                  if (cls?.includes?.('language-build')) {
                    return <div className="map-embed map-embed-problem">Embedded build (shown only in the note itself).</div>;
                  }
                  return <pre {...props} />;
                },
                table: ({ node, ...props }) => (
                  props.className?.includes?.('note-frontmatter')
                    ? <table {...props} />
                    : <NoteTable {...props} />
                ),
              }}
            >{post.content}</ReactMarkdown>
          ) : (
            <div style={{ color: 'var(--color-text-muted)', fontStyle: 'italic', fontSize: '0.875rem' }}>
              Nothing to display.
            </div>
          )}
          </div>
        </div>
      </div>
    </div>
  );
}
