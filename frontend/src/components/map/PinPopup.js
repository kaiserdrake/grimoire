'use client';

// ── Pin popup content and phone bottom sheet ─────────────────────────────────
// Presentational only: no Leaflet import, no API calls. The page owns the data
// and passes callbacks. Desktop renders <PinPopupContent> inside the Leaflet
// popup (MapCanvas `renderPopup`); phones render <PinSheet>, the same content in
// a Chakra bottom Drawer.
//
// <PinPopupContent> props:
//   pin                 object, required. Uses id, label, displayLabel, description,
//                       color ("color:icon"), found, and iconSrc (from decoratePins; the
//                       category's vetted image URL or null, drawn by CategoryIcon).
//   categoryLabel       string, optional. Shown under the title, e.g. "Group · Label" or
//                       "Chest · Uncategorised" (falls back to the icon's type label).
//   trackable           bool. Shows the full-width "Mark found" / "Found ✓" button.
//   isLocked            bool. Phone lock: hides note editing, Edit and Delete
//                       (found and link stay available).
//   onSaveDescription   (pin, text) => void. Called on textarea blur or Ctrl/Cmd+Enter.
//   onToggleFound       (pin) => void.
//   onToggleTrackable   (pin) => void. Flips "track progress" for the pin's category
//                       (the page decides with planTrackToggle); `trackable` is the current state. The switch
//                       is shown only when not `isLocked`.
//   onCopyLink          (pin) => void.
//   onEdit              (pin) => void. Opens the full pin editor.
//   onDelete            (pin) => void. Fired after a 1.8 s hold on the delete button.
//
// <PinSheet> props: all of the above, plus
//   isOpen              bool.
//   onClose             () => void.
//   (`pin` may be null while closed.)
//
// The note is rendered as markdown (react-markdown + remark-gfm, no raw HTML).
// Only http(s), mailto and relative URLs survive; anything else (javascript:,
// data:, vbscript:, ...) is dropped. Links open in a new tab with
// rel="noopener noreferrer".

import { useState, useRef, useCallback, useEffect } from 'react';
import {
  Box, Flex, Text, Button, Textarea, Tooltip, Switch,
  Drawer, DrawerOverlay, DrawerContent, DrawerBody, DrawerCloseButton,
} from '@chakra-ui/react';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { FiCheck, FiLink, FiEdit2, FiTrash2 } from 'react-icons/fi';
import { parsePinStyle, pinTypeLabel } from '@/constants/pins';
import CategoryIcon from './CategoryIcon';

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

const markdownSx = {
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

// ── Hold-to-delete (same timing as the page's HoldToDelete) ───────────────────
const HOLD_DURATION = 1800;

function HoldDeleteButton({ onDelete }) {
  const [progress, setProgress] = useState(0);
  const startRef = useRef(null);
  const rafRef   = useRef(null);
  const firedRef = useRef(false);

  const reset = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    startRef.current = null;
    setProgress(0);
  }, []);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  const tick = useCallback(() => {
    if (!startRef.current) return;
    const p = Math.min((Date.now() - startRef.current) / HOLD_DURATION, 1);
    setProgress(p);
    if (p < 1) { rafRef.current = requestAnimationFrame(tick); }
    else if (!firedRef.current) { firedRef.current = true; reset(); onDelete(); }
  }, [onDelete, reset]);

  const start = (e) => {
    e.preventDefault();
    e.stopPropagation();
    startRef.current = Date.now();
    firedRef.current = false;
    rafRef.current = requestAnimationFrame(tick);
  };
  const stop = (e) => {
    e.stopPropagation();
    if (!firedRef.current) reset();
  };

  const holding = progress > 0;
  return (
    <Tooltip label="Hold to delete" hasArrow placement="top" openDelay={400}>
      <Button
        size="sm" variant="ghost" flex="1" position="relative" overflow="hidden"
        aria-label="Hold to delete pin"
        leftIcon={<FiTrash2 />}
        color={holding ? 'var(--color-danger)' : 'var(--color-text-muted)'}
        _hover={{ bg: 'var(--color-bg-hover)', color: 'var(--color-danger)' }}
        onMouseDown={start} onMouseUp={stop} onMouseLeave={stop}
        onTouchStart={start} onTouchEnd={stop} onTouchCancel={stop}
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.preventDefault()}
      >
        <Box
          position="absolute" left={0} bottom={0} h="2px"
          bg="var(--color-danger)" w={`${progress * 100}%`} pointerEvents="none"
        />
        Delete
      </Button>
    </Tooltip>
  );
}

// ── Popup content ─────────────────────────────────────────────────────────────
export function PinPopupContent({
  pin, categoryLabel, trackable = false, isLocked = false,
  onSaveDescription, onToggleFound, onToggleTrackable, onCopyLink, onEdit, onDelete,
}) {
  const [editing, setEditing] = useState(false);
  const savedRef = useRef(false);

  // A different pin opened in the same popup: leave edit mode.
  useEffect(() => { setEditing(false); }, [pin?.id]);
  useEffect(() => { if (isLocked) setEditing(false); }, [isLocked]);

  if (!pin) return null;

  const { color, icon } = parsePinStyle(pin.color);
  const title = pin.displayLabel || pin.label || 'Untitled pin';
  const category = categoryLabel || pinTypeLabel(icon);
  const note = pin.description || '';
  const isFound = !!pin.found;

  const startEdit = () => { savedRef.current = false; setEditing(true); };
  const save = (text) => {
    if (savedRef.current) return;
    savedRef.current = true;
    setEditing(false);
    onSaveDescription?.(pin, text);
  };
  const cancel = () => { savedRef.current = true; setEditing(false); };

  const stop = (e) => e.stopPropagation();

  return (
    <Box minW="200px" maxW="320px" onClick={stop} onDoubleClick={stop} onWheel={stop}>
      {/* Header: icon, title, category */}
      <Flex align="center" gap={2} mb={2} pr={4}>
        <Box flexShrink={0}><CategoryIcon color={color} icon={icon} iconSrc={pin.iconSrc || null} size={26} /></Box>
        <Box minW={0}>
          <Text fontWeight={600} fontSize="0.9rem" lineHeight={1.3} color="var(--color-text-primary)"
            noOfLines={2} title={title}>
            {title}
          </Text>
          <Text fontSize="0.7rem" color="var(--color-text-muted)" noOfLines={1}>{category}</Text>
        </Box>
      </Flex>

      {/* Note */}
      {editing ? (
        <Textarea
          key={pin.id}
          autoFocus
          size="sm"
          rows={4}
          fontSize="0.8rem"
          defaultValue={note}
          placeholder="Add a note… (markdown, Ctrl+Enter to save)"
          bg="var(--color-bg-subtle)"
          borderColor="var(--color-border)"
          color="var(--color-text-primary)"
          onBlur={(e) => save(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(e.currentTarget.value); }
            else if (e.key === 'Escape') { e.preventDefault(); cancel(); }
          }}
        />
      ) : note ? (
        <Box sx={markdownSx} maxH="40vh" overflowY="auto">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents} urlTransform={safeUrl}>
            {note}
          </ReactMarkdown>
        </Box>
      ) : (
        !isLocked && (
          <Text fontSize="0.75rem" color="var(--color-text-muted)" fontStyle="italic">No note yet.</Text>
        )
      )}
      {!isLocked && !editing && (
        <Button size="xs" variant="link" mt={1} color="var(--color-text-muted)"
          _hover={{ color: 'var(--color-text-primary)' }} onClick={startEdit}>
          {note ? 'Edit note' : 'Add a note'}
        </Button>
      )}

      {/* Found */}
      {trackable && (
        <Button
          size="sm" w="100%" mt={3}
          leftIcon={<FiCheck />}
          variant={isFound ? 'solid' : 'outline'}
          bg={isFound ? 'var(--color-accent)' : 'transparent'}
          color={isFound ? 'white' : 'var(--color-text-primary)'}
          borderColor="var(--color-border)"
          _hover={{ bg: isFound ? 'var(--color-accent-hover)' : 'var(--color-bg-hover)' }}
          title={isFound ? 'Found, click to unmark' : 'Mark as found'}
          onClick={() => onToggleFound?.(pin)}
        >
          {isFound ? 'Found ✓' : 'Mark found'}
        </Button>
      )}

      {/* Track progress for this pin type (unlocked only) */}
      {!isLocked && (
        <Flex as="label" align="center" justify="space-between" gap={2} mt={3} cursor="pointer">
          <Text fontSize="0.75rem" color="var(--color-text-muted)">Track progress for this type</Text>
          <Switch size="sm" isChecked={trackable} onChange={() => onToggleTrackable?.(pin)} />
        </Flex>
      )}

      {/* Actions */}
      <Flex gap={1} mt={2} pt={2} borderTop="1px solid var(--color-border-subtle)">
        <Tooltip label="Copy link to this pin" hasArrow placement="top" openDelay={400}>
          <Button size="sm" variant="ghost" flex="1" leftIcon={<FiLink />}
            color="var(--color-text-muted)" _hover={{ bg: 'var(--color-bg-hover)', color: 'var(--color-text-primary)' }}
            onClick={() => onCopyLink?.(pin)}>
            Link
          </Button>
        </Tooltip>
        {!isLocked && (
          <>
            <Tooltip label="Edit pin" hasArrow placement="top" openDelay={400}>
              <Button size="sm" variant="ghost" flex="1" leftIcon={<FiEdit2 />}
                color="var(--color-text-muted)" _hover={{ bg: 'var(--color-bg-hover)', color: 'var(--color-text-primary)' }}
                onClick={() => onEdit?.(pin)}>
                Edit
              </Button>
            </Tooltip>
            <HoldDeleteButton onDelete={() => onDelete?.(pin)} />
          </>
        )}
      </Flex>
    </Box>
  );
}

// ── Phone bottom sheet ────────────────────────────────────────────────────────
export function PinSheet({ isOpen, onClose, pin, ...contentProps }) {
  return (
    <Drawer isOpen={isOpen && !!pin} onClose={onClose} placement="bottom">
      <DrawerOverlay bg="blackAlpha.300" />
      <DrawerContent
        bg="var(--color-bg-surface)"
        borderTopRadius="12px"
        maxH="75vh"
        pb="env(safe-area-inset-bottom)"
      >
        <Box mx="auto" mt={2} w="36px" h="4px" borderRadius="full" bg="var(--color-border)" />
        <DrawerCloseButton color="var(--color-text-muted)" />
        <DrawerBody pt={3} pb={4} overflowY="auto">
          {pin && (
            <Box sx={{ '& > div': { maxW: 'none' } }}>
              <PinPopupContent pin={pin} {...contentProps} />
            </Box>
          )}
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  );
}

export default PinPopupContent;
