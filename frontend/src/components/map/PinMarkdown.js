'use client';

import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';

// ── Safe markdown ────────────────────────────────────────────────────────────
const SAFE_SCHEME = /^(https?|mailto):/i;
const ANY_SCHEME  = /^[a-z][a-z0-9+.-]*:/i;

// Exported for tests. Returns '' for anything that isn't http(s), mailto or a
// relative URL.
export function safeUrl(url) {
  // Browsers ignore control characters and spaces inside a scheme ("java\tscript:"),
  // so drop them before checking.
  const out = defaultUrlTransform(String(url ?? ''));
  const cleaned = Array.from(out)
    .filter((ch) => { const c = ch.charCodeAt(0); return c > 0x20 && c !== 0x7f; })
    .join('');
  if (!cleaned) return '';
  if (ANY_SCHEME.test(cleaned) && !SAFE_SCHEME.test(cleaned)) return '';
  return out;
}

const markdownComponents = {
  a: ({ node, href, children, ...props }) => (href
    ? <a {...props} href={href} target="_blank" rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}>{children}</a>
    : <span>{children}</span>),
  img: ({ node, src, alt, ...props }) => (src
    // User content from arbitrary URLs: next/image can't optimise it.
    // eslint-disable-next-line @next/next/no-img-element
    ? <img {...props} src={src} alt={alt || ''} loading="lazy" referrerPolicy="no-referrer" />
    : null),
};

export default function PinMarkdown({ note }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents} urlTransform={safeUrl}>
      {note}
    </ReactMarkdown>
  );
}
