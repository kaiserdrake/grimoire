// Chakra `sx` for a rendered pin note (PinMarkdown): the Map page popup and map embeds.
export const markdownSx = {
  fontSize: '0.8rem',
  lineHeight: 1.5,
  color: 'var(--color-text-secondary)',
  wordBreak: 'break-word',
  'p, ul, ol, pre, table, blockquote': { mb: '0.4em' },
  '& > *:last-child': { mb: 0 },
  'ul, ol': { pl: '1.2em' },
  a: { color: 'var(--color-accent)', textDecoration: 'underline' },
  code: { fontSize: '0.9em', px: '0.25em', borderRadius: '3px', bg: 'var(--color-bg-subtle)' },
  pre: { p: '0.4em', borderRadius: '4px', bg: 'var(--color-bg-subtle)', overflowX: 'auto' },
  'pre code': { p: 0, bg: 'transparent' },
  blockquote: { pl: '0.6em', borderLeft: '2px solid var(--color-border)', color: 'var(--color-text-muted)' },
  table: { borderCollapse: 'collapse', display: 'block', overflowX: 'auto' },
  'th, td': { border: '1px solid var(--color-border-subtle)', px: '0.4em', py: '0.1em' },
  img: { maxW: '100%', borderRadius: '4px' },
  'h1, h2, h3, h4, h5, h6': { fontWeight: 600, fontSize: '0.9rem', mb: '0.3em', color: 'var(--color-text-primary)' },
};
