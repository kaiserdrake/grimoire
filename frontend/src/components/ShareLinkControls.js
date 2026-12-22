'use client';

import { useEffect, useState } from 'react';
import { Button, HStack, IconButton, Tooltip, useToast } from '@chakra-ui/react';
import { FiCopy } from 'react-icons/fi';
import { api } from '@/utils/api';
import { copyText } from '@/utils/clipboard';

const getUrl = (fileId, reset) => fileId == null
  ? api.focusReadmeUrl(reset)
  : api.noteFiles.rawUrl(fileId, reset);

export default function ShareLinkControls({ fileId }) {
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

  return (
    <HStack>
      {fileId == null ? (
        <Button size="xs" isDisabled={busy || !url} onClick={copy}>Copy focus README URL</Button>
      ) : (
        <Tooltip label="Copy raw markdown URL">
          <IconButton icon={<FiCopy size={13} />} size="xs" aria-label="Copy raw markdown URL"
            style={{ background: 'var(--color-bg-subtle)', color: 'var(--color-text-muted)', border: 'none' }}
            isDisabled={busy || !url} onClick={copy} />
        </Tooltip>
      )}
      <Button size="xs" variant="ghost" isDisabled={busy} onClick={reset}>Reset link</Button>
    </HStack>
  );
}
