'use client';

import { useState, useEffect, useRef } from 'react';
import { Box, Button, HStack, IconButton, Text, Tooltip } from '@chakra-ui/react';
import { FiEdit2 } from 'react-icons/fi';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { syncDraft } from '@/utils/drafts.mjs';

// ── Remark field ─────────────────────────────────────────────────────────────
// Markdown-rendered text with an edit icon on hover; click the icon to edit inline.
// `template` prefills the editor when the field is empty; saving it untouched keeps the field empty.
export const WISHLIST_REMARKS_TEMPLATE = '- Platform: \n- JP version supports EN: ';

const remarkTextareaStyle = {
  width: '100%', resize: 'vertical', padding: '8px 10px',
  fontSize: '0.8rem', lineHeight: 1.6,
  background: 'var(--color-bg-page)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-sm)',
  color: 'var(--color-text-primary)',
};

const remarkMarkdownComponents = {
  a: ({ node, ...props }) => <a target="_blank" rel="noopener noreferrer" {...props} />,
};

export default function RemarkField({ label, value, placeholder, emptyText, template, onSave, mt }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft]     = useState(value);
  const [saving, setSaving]   = useState(false);
  const seenValue = useRef(value);

  // A newer value from elsewhere replaces an untouched draft, never typed text.
  useEffect(() => {
    const previous = seenValue.current;
    seenValue.current = value;
    if (editing) setDraft((current) => syncDraft(current, previous, value));
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  const startEdit = () => { setDraft(value || template || ''); setEditing(true); };
  const cancel    = () => { setDraft(value); setEditing(false); };

  const save = async () => {
    setSaving(true);
    try {
      const unchangedTemplate = template && draft.trim() === template.trim();
      if (await onSave(unchangedTemplate ? '' : draft)) setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); cancel(); }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save();
  };

  return (
    <Box mt={mt} role="group">
      <HStack spacing={1} mb={2}>
        <Text fontSize="sm" fontWeight="600" color="var(--color-text-secondary)">
          {label}
        </Text>
        {!editing && (
          <Tooltip label={`Edit ${label.toLowerCase()}`} hasArrow placement="top" openDelay={400}>
            <IconButton size="xs" variant="ghost" aria-label={`Edit ${label.toLowerCase()}`}
              icon={<FiEdit2 size={11} />}
              color="var(--color-text-muted)" _hover={{ color: 'var(--color-text-primary)' }}
              minWidth="18px" height="18px"
              opacity={0} _groupHover={{ opacity: 1 }} _focusVisible={{ opacity: 1 }}
              sx={{ '@media (hover: none)': { opacity: 1 } }}
              onClick={startEdit}
            />
          </Tooltip>
        )}
      </HStack>
      {editing ? (
        <>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            rows={3}
            autoFocus
            onFocus={(e) => {
              // With a fresh template, put the caret after the first label
              if (template && draft === template) {
                const pos = template.indexOf('\n');
                e.target.setSelectionRange(pos, pos);
              }
            }}
            style={remarkTextareaStyle}
          />
          <HStack justify="flex-end" mt={2} spacing={1}>
            <Button size="xs" variant="ghost" onClick={cancel}>
              Cancel
            </Button>
            <Button size="xs" variant="primary" isLoading={saving} onClick={save}>
              Save
            </Button>
          </HStack>
        </>
      ) : value ? (
        <Box className="notes-preview-content remark-md" fontSize="0.8rem" lineHeight={1.6} color="var(--color-text-primary)" wordBreak="break-word">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={remarkMarkdownComponents}>{value}</ReactMarkdown>
        </Box>
      ) : (
        <Text fontSize="0.8rem" color="var(--color-text-muted)" fontStyle="italic">
          {emptyText}
        </Text>
      )}
    </Box>
  );
}
