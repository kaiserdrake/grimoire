'use client';

import { useEffect, useState } from 'react';
import {
  Button, HStack, IconButton, MenuItem, Popover, PopoverBody, PopoverContent, PopoverTrigger,
  Portal, VStack, useToast,
} from '@chakra-ui/react';
import { FiCopy, FiRefreshCw, FiShare2 } from 'react-icons/fi';
import { api } from '@/utils/api';
import { copyText } from '@/utils/clipboard';

const getUrl = (fileId, reset) => fileId == null
  ? api.focusReadmeUrl(reset)
  : api.noteFiles.rawUrl(fileId, reset);

function useShareLink(fileId) {
  const toast = useToast();
  const [url, setUrl] = useState(null);
  const [busy, setBusy] = useState(true);
  const label = fileId == null ? 'focus README' : 'raw markdown';

  // Prefetch so Safari sees the clipboard write during the click gesture.
  useEffect(() => {
    let cancelled = false;
    getUrl(fileId).then(link => {
      if (!cancelled) setUrl(link);
    }).catch(() => {
      if (!cancelled) toast({ title: 'Could not get share URL', status: 'error' });
    }).finally(() => {
      if (!cancelled) setBusy(false);
    });
    return () => { cancelled = true; };
  }, [fileId, toast]);

  const copy = async () => {
    if (await copyText(url)) toast({ title: 'URL copied', status: 'success', duration: 2000 });
    else window.prompt('Copy this link manually', url);
  };

  const reset = async () => {
    if (!window.confirm(`Reset the ${label} link? The old link will stop working immediately.`)) return;
    setBusy(true);
    try {
      setUrl(await getUrl(fileId, true));
      toast({ title: 'Link reset. You can now copy the new URL.', status: 'success' });
    } catch {
      setUrl(null);
      toast({ title: 'Could not confirm reset. Reopen to reload the link.', status: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return { busy, url, copy, reset };
}

// The same two actions as rows of an overflow menu.
export function ShareLinkMenuItems({ fileId }) {
  const { busy, url, copy, reset } = useShareLink(fileId);
  return (
    <>
      <MenuItem icon={<FiCopy size={13} />} isDisabled={busy || !url} onClick={copy}>Copy raw markdown URL</MenuItem>
      <MenuItem icon={<FiRefreshCw size={13} />} isDisabled={busy} onClick={reset}>Reset link</MenuItem>
    </>
  );
}

// Note files: a Share popover. Without a fileId (focus README): two inline buttons.
export default function ShareLinkControls({ fileId }) {
  const { busy, url, copy, reset } = useShareLink(fileId);

  if (fileId == null) {
    return (
      <HStack>
        <Button size="xs" isDisabled={busy || !url} onClick={copy}>Copy focus README URL</Button>
        <Button size="xs" variant="ghost" isDisabled={busy} onClick={reset}>Reset link</Button>
      </HStack>
    );
  }

  return (
    <Popover placement="bottom-end" returnFocusOnClose={false}>
      <PopoverTrigger>
        <IconButton icon={<FiShare2 size={13} />} size="xs" aria-label="Share"
          style={{ background: 'var(--color-bg-subtle)', color: 'var(--color-text-muted)', border: 'none' }} />
      </PopoverTrigger>
      <Portal>
        <PopoverContent width="auto">
          <PopoverBody>
            <VStack align="stretch" spacing={1}>
              <Button size="xs" variant="ghost" justifyContent="flex-start" leftIcon={<FiCopy size={12} />}
                isDisabled={busy || !url} onClick={copy}>Copy raw markdown URL</Button>
              <Button size="xs" variant="ghost" justifyContent="flex-start" leftIcon={<FiRefreshCw size={12} />}
                isDisabled={busy} onClick={reset}>Reset link</Button>
            </VStack>
          </PopoverBody>
        </PopoverContent>
      </Portal>
    </Popover>
  );
}
