'use client';

// Modal to choose a pin type icon: a built-in type or an image of the game's
// `icons` set (shared with note icons). Images can be uploaded, fetched from a
// URL or deleted (the server answers 409 while a type uses the image).
//
// Props: isOpen, onClose, gameId, apiBase, color (pin colour for previews),
//        current (the type's icon value), onSelect(iconValue: 'treasure' | 'att:<id>').

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Flex, HStack, Box, Text, Button, Input, Spinner, Tooltip, IconButton, useToast,
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalBody, ModalCloseButton,
} from '@chakra-ui/react';
import { FiUpload, FiLink, FiTrash2 } from 'react-icons/fi';
import CategoryIcon from '@/components/map/CategoryIcon';
import { api } from '@/utils/api';
import { PIN_TYPES } from '@/constants/pins';
import { withIconSrc } from '@/utils/mapCategories.mjs';

const ACCEPT = 'image/png,image/jpeg,image/gif,image/webp';

const tileStyle = (active) => ({
  display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px',
  width: '72px', padding: '6px 4px', cursor: 'pointer',
  background: active ? 'var(--color-bg-subtle)' : 'transparent',
  border: active ? '1px solid var(--color-accent)' : '1px solid var(--color-border-subtle)',
  borderRadius: 'var(--radius-sm)',
  color: 'var(--color-text-secondary)',
});

export default function CategoryIconPicker({ isOpen, onClose, gameId, apiBase, color = 'blue', current, onSelect }) {
  const toast = useToast();
  const fileRef = useRef(null);
  const [images, setImages]     = useState(null); // null while loading
  const [busy, setBusy]         = useState(false);
  const [url, setUrl]           = useState('');
  const [confirmId, setConfirmId] = useState(null);

  const load = useCallback(async () => {
    try { setImages(await api.attachments.list(gameId, 'icons')); }
    catch (err) {
      setImages([]);
      toast({ title: 'Failed to load icons', description: err.message, status: 'error', duration: 4000 });
    }
  }, [gameId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isOpen) return;
    setImages(null); setUrl(''); setConfirmId(null);
    load();
  }, [isOpen, load]);

  useEffect(() => {
    if (confirmId == null) return;
    const t = setTimeout(() => setConfirmId(null), 4000);
    return () => clearTimeout(t);
  }, [confirmId]);

  const choose = (icon) => { onSelect(icon); onClose(); };

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const att = await api.attachments.upload(gameId, 'icons', file);
      await load();
      choose(`att:${att.id}`);
    } catch (err) {
      // 413 (too large) and 415 (type or dimensions) carry the server's explanation.
      toast({ title: 'Upload failed', description: err.message, status: 'error', duration: 6000 });
    } finally { setBusy(false); }
  };

  const addUrl = async () => {
    const u = url.trim();
    if (!u) return;
    setBusy(true);
    try {
      const att = await api.attachments.fromUrl(gameId, 'icons', u);
      setUrl('');
      await load();
      choose(`att:${att.id}`);
    } catch (err) {
      toast({ title: 'Failed to fetch image', description: err.message, status: 'error', duration: 6000 });
    } finally { setBusy(false); }
  };

  const removeImage = async (id) => {
    if (confirmId !== id) { setConfirmId(id); return; }
    setConfirmId(null);
    try {
      await api.attachments.delete(id);
      setImages(prev => (prev || []).filter(a => a.id !== id));
    } catch (err) {
      // 409: the image is still the icon of a pin type.
      toast({ title: 'Cannot delete image', description: err.message, status: 'error', duration: 6000 });
    }
  };

  const field = { background: 'var(--color-bg-subtle)', borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' };
  const label = { fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-text-muted)' };

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="lg" isCentered scrollBehavior="inside">
      <ModalOverlay />
      <ModalContent className="settings-tight" style={{ background: 'var(--color-bg-surface)', border: '1px solid var(--color-border)', color: 'var(--color-text-primary)' }}>
        <ModalHeader fontSize="sm">Choose an icon</ModalHeader>
        <ModalCloseButton />
        <ModalBody pb={4}>
          <Text mb={1.5} style={label}>Built-in</Text>
          <Flex wrap="wrap" gap={2} mb={4}>
            {PIN_TYPES.map(t => (
              <button key={t.id} type="button" style={tileStyle(current === t.id)} onClick={() => choose(t.id)}>
                <CategoryIcon color={color} icon={t.id} size={26} />
                <span style={{ fontSize: '10px' }}>{t.label}</span>
              </button>
            ))}
          </Flex>

          <Text mb={1.5} style={label}>Images</Text>
          {images === null ? (
            <Spinner size="sm" style={{ color: 'var(--color-accent)' }} />
          ) : images.length === 0 ? (
            <Text fontSize="xs" mb={2} style={{ color: 'var(--color-text-muted)', fontStyle: 'italic' }}>
              No images yet. Upload one below.
            </Text>
          ) : (
            <Flex wrap="wrap" gap={2} mb={3}>
              {images.map(a => {
                const src = withIconSrc({ icon_url: a.url }, apiBase).icon_src;
                const active = current === `att:${a.id}`;
                return (
                  <Box key={a.id} position="relative">
                    <button type="button" style={tileStyle(active)} title={a.original_name || ''} onClick={() => choose(`att:${a.id}`)}>
                      <CategoryIcon color={color} icon={`att:${a.id}`} iconSrc={src} size={26} />
                      <span style={{ fontSize: '10px', maxWidth: '64px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {a.original_name || `#${a.id}`}
                      </span>
                    </button>
                    <Tooltip label={confirmId === a.id ? 'Click again to delete' : 'Delete image'} hasArrow placement="top" openDelay={300}>
                      <IconButton
                        icon={<FiTrash2 size={10} />} size="xs" variant="ghost" aria-label="Delete image"
                        onClick={() => removeImage(a.id)}
                        style={{
                          position: 'absolute', top: 0, right: 0, minWidth: '20px', height: '20px',
                          color: confirmId === a.id ? 'var(--color-danger)' : 'var(--color-text-muted)',
                        }}
                      />
                    </Tooltip>
                  </Box>
                );
              })}
            </Flex>
          )}

          <input ref={fileRef} type="file" accept={ACCEPT} onChange={onFile} style={{ display: 'none' }} />
          <HStack spacing={2} mb={1} flexWrap="wrap">
            <Button size="xs" leftIcon={<FiUpload size={11} />} isLoading={busy} onClick={() => fileRef.current?.click()}
              style={{ background: 'var(--color-bg-subtle)', color: 'var(--color-text-secondary)', border: 'none' }}>
              Upload
            </Button>
            <Input size="xs" flex={1} minW="160px" value={url} placeholder="https://example.com/icon.png"
              onChange={e => setUrl(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') addUrl(); }}
              style={field} />
            <Button size="xs" leftIcon={<FiLink size={11} />} isDisabled={!url.trim() || busy} onClick={addUrl}
              style={{ background: 'var(--color-bg-subtle)', color: 'var(--color-text-secondary)', border: 'none' }}>
              From URL
            </Button>
          </HStack>
          <Text fontSize="10px" style={{ color: 'var(--color-text-muted)' }}>
            PNG, JPEG, GIF or WebP, up to 2 MiB and 2048 px per side. Images are shared with note icons.
          </Text>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
