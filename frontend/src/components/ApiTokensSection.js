'use client';

import { useState, useEffect } from 'react';
import {
  Button, VStack, HStack, Text, Input, IconButton, Select, Badge, Box, useToast,
} from '@chakra-ui/react';
import { FiTrash2, FiCopy } from 'react-icons/fi';
import { api } from '@/utils/api';
import ConfirmButton from '@/components/ConfirmButton';

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString() : '—');

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback for non-secure contexts (plain HTTP dev)
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

export default function ApiTokensSection({ isOpen }) {
  const toast = useToast();
  const [tokens,   setTokens]   = useState([]);
  const [name,     setName]     = useState('');
  const [scope,    setScope]    = useState('read');
  const [expiry,   setExpiry]   = useState('90');
  const [creating, setCreating] = useState(false);
  const [newToken, setNewToken] = useState(null); // plaintext, shown once
  const [confirmRevoke, setConfirmRevoke] = useState(null); // token id awaiting a second click

  useEffect(() => {
    if (confirmRevoke == null) return;
    const timer = setTimeout(() => setConfirmRevoke(null), 6000);
    return () => clearTimeout(timer);
  }, [confirmRevoke]);

  const load = () =>
    api.tokens.list().then((rows) => setTokens(Array.isArray(rows) ? rows : [])).catch(() => {});

  // Load on open; drop any plaintext when the modal closes
  useEffect(() => {
    if (isOpen) load();
    else { setNewToken(null); setConfirmRevoke(null); setName(''); setScope('read'); setExpiry('90'); }
  }, [isOpen]);

  const handleCreate = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setCreating(true);
    try {
      const created = await api.tokens.create({
        name: trimmed,
        scope,
        expiresInDays: expiry === 'never' ? null : Number(expiry),
      });
      setNewToken(created.token);
      setName('');
      load();
    } catch (err) {
      toast({ title: 'Error creating token', description: err.message, status: 'error', duration: 4000 });
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (t) => {
    if (confirmRevoke !== t.id) { setConfirmRevoke(t.id); return; }
    setConfirmRevoke(null);
    try {
      await api.tokens.revoke(t.id);
      setTokens((prev) => prev.filter((x) => x.id !== t.id));
    } catch (err) {
      toast({ title: 'Error revoking token', description: err.message, status: 'error', duration: 4000 });
    }
  };

  const handleCopy = async () => {
    const ok = await copyText(newToken);
    toast({ title: ok ? 'Token copied' : 'Copy failed — select and copy it manually',
      status: ok ? 'success' : 'warning', duration: 2000 });
  };

  const inputStyle = {
    bg: 'var(--color-bg-page)', borderColor: 'var(--color-border)',
    _focus: { borderColor: 'var(--color-accent)', boxShadow: '0 0 0 1px var(--color-accent)' },
  };

  return (
    <div className="settings-section">
      <p className="settings-label">API Tokens</p>
      <Text fontSize="xs" color="var(--color-text-muted)" mb={3}>
        Let other services call the API with <code>Authorization: Bearer &lt;token&gt;</code>.
        Treat tokens like passwords. Tokens stay valid after you change your password; revoke
        them individually here.
      </Text>

      {newToken && (
        <Box mb={3} px={3} py={2} borderRadius="md"
          bg="var(--color-warning-subtle)" borderWidth="1px" borderColor="var(--color-warning)">
          <Text fontSize="xs" color="var(--color-warning)" fontWeight="600" mb={2}>
            Copy your new token now. You won&apos;t see it again.
          </Text>
          <HStack>
            <Input size="sm" readOnly value={newToken} fontFamily="mono"
              onFocus={(e) => e.target.select()} {...inputStyle} />
            <IconButton size="sm" variant="primary" aria-label="Copy token" icon={<FiCopy size={14} />}
              onClick={handleCopy} />
          </HStack>
          <Button size="xs" variant="ghost" mt={2} onClick={() => setNewToken(null)}>
            I&apos;ve saved it
          </Button>
        </Box>
      )}

      <VStack spacing={1} align="stretch" mb={3}>
        {tokens.length === 0 && (
          <Text fontSize="xs" color="var(--color-text-muted)">No API tokens yet.</Text>
        )}
        {tokens.map((t) => {
          const expired = t.expires_at && new Date(t.expires_at) <= new Date();
          return (
            <HStack key={t.id} justify="space-between" align="flex-start"
              px={2} py={1} borderRadius="md"
              bg="var(--color-bg-page)" borderWidth="1px" borderColor="var(--color-border-subtle)">
              <VStack align="start" spacing={0.5} minW={0}>
                <HStack spacing={2}>
                  <Text fontSize="xs" fontWeight="600" color="var(--color-text-primary)" noOfLines={1}>
                    {t.name}
                  </Text>
                  <Badge fontSize="0.6rem" style={{
                    background: t.scope === 'write' ? 'var(--color-accent-subtle)' : 'var(--color-bg-hover)',
                    color: t.scope === 'write' ? 'var(--color-accent)' : 'var(--color-text-muted)',
                  }}>
                    {t.scope}
                  </Badge>
                </HStack>
                <Text fontSize="xs" fontFamily="mono" color="var(--color-text-muted)">{t.token_prefix}…</Text>
                <Text fontSize="xs" color="var(--color-text-muted)">
                  Created {fmtDate(t.created_at)} · Last used {t.last_used_at ? fmtDate(t.last_used_at) : 'never'} ·{' '}
                  {expired
                    ? <Text as="span" color="var(--color-danger)">expired {fmtDate(t.expires_at)}</Text>
                    : <>Expires {t.expires_at ? fmtDate(t.expires_at) : 'never'}</>}
                </Text>
              </VStack>
              <ConfirmButton armed={confirmRevoke === t.id} label={`Revoke ${t.name}`} confirmLabel="Revoke?"
                icon={<FiTrash2 size={13} />} _hover={{ color: 'var(--color-danger)' }}
                onClick={() => handleRevoke(t)} onDisarm={() => setConfirmRevoke(null)} />
            </HStack>
          );
        })}
      </VStack>

      {confirmRevoke != null && (
        <Text role="alert" fontSize="xs" color="var(--color-danger)" mb={2}>
          Anything using this token will stop working.
        </Text>
      )}

      <VStack spacing={2} align="stretch">
        <Input size="sm" placeholder="Token name (e.g. home-server)" maxLength={100}
          value={name} onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') handleCreate(); }} {...inputStyle} />
        <HStack>
          <Select size="sm" value={scope} onChange={(e) => setScope(e.target.value)} {...inputStyle}>
            <option value="read">Read only</option>
            <option value="write">Read &amp; write</option>
          </Select>
          <Select size="sm" value={expiry} onChange={(e) => setExpiry(e.target.value)} {...inputStyle}>
            <option value="30">30 days</option>
            <option value="90">90 days</option>
            <option value="365">365 days</option>
            <option value="never">Never expires</option>
          </Select>
        </HStack>
        <Button size="sm" variant="primary" alignSelf="flex-start" isLoading={creating} isDisabled={!name.trim()}
          onClick={handleCreate}>
          Create Token
        </Button>
      </VStack>
    </div>
  );
}
