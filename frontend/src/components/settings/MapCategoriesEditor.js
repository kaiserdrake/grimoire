'use client';

// "Map pin types" editor for the game Settings page. Rows save through the
// category API: each row PATCHes only the fields that changed, debounced 600 ms
// per row and flushed on blur and on unmount. An error toasts and resets the
// list to the server copy. Reorder, add, delete and adopt save immediately.

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  HStack, VStack, Box, Text, Button, IconButton, Input, Select, Tooltip, Spinner, useToast, Flex,
} from '@chakra-ui/react';
import { useIsMobile } from '../useIsMobile';
import ConfirmButton from '../ConfirmButton';
import Loading from '../Loading';
import { FiPlus, FiTrash2, FiCheck, FiArrowUp, FiArrowDown } from 'react-icons/fi';
import CategoryIcon from '@/components/map/CategoryIcon';
import CategoryIconPicker from '@/components/settings/CategoryIconPicker';
import { api } from '@/utils/api';
import { PIN_TYPES } from '@/constants/pins';
import { PIN_COLORS, uncategorisedStyles, moveItem, iconAttachmentId } from '@/utils/mapCategories.mjs';

const IMAGE_OPTION = '__image__';
const DEBOUNCE_MS = 600;

const field = { background: 'var(--color-bg-subtle)', borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' };
const headStyle = { fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.06em' };
const pinTypeLabel = (id) => PIN_TYPES.find(t => t.id === id)?.label || id;

function ColorPicker({ value, onChange }) {
  return (
    <HStack spacing={1}>
      {PIN_COLORS.map(c => (
        <Box key={c} as="button" type="button" aria-label={c} w="16px" h="16px" borderRadius="full"
          background={`var(--color-pin-${c})`} onClick={() => onChange(c)}
          style={{
            outline: value === c ? '2px solid var(--color-accent)' : '2px solid transparent',
            outlineOffset: '1px', cursor: 'pointer',
          }} />
      ))}
    </HStack>
  );
}

export default function MapCategoriesEditor({ gameId, apiBase }) {
  const toast = useToast();
  const isMobile = useIsMobile();
  const [cats, setCats]       = useState(null); // null until first load
  const [pins, setPins]       = useState([]);
  const [saveState, setSaveState] = useState('idle'); // 'idle' | 'saving' | 'saved'
  const [pickerFor, setPickerFor] = useState(null); // category id
  const [confirmDel, setConfirmDel] = useState(null);
  const [focusId, setFocusId] = useState(null);
  const [busyKey, setBusyKey] = useState(null);     // adopt/create row in flight
  const pending = useRef(new Map());                // id -> { patch, timer }
  const inflight = useRef(0);
  const labelRefs = useRef(new Map());

  const fail = useCallback((title, err) =>
    toast({ title, description: err.message, status: 'error', duration: 5000 }), [toast]);

  const reload = useCallback(async () => {
    try {
      const [list, allPins] = await Promise.all([
        api.mapCategories.list(gameId),
        api.pins.listForGame(gameId).catch(() => []),
      ]);
      setCats(list);
      setPins(allPins);
    } catch (err) {
      setCats(prev => prev ?? []);
      fail('Failed to load pin types', err);
    }
  }, [gameId, fail]);

  useEffect(() => { reload(); }, [reload]);

  // ── Per-row saving ──────────────────────────────────────────────────────────
  const send = useCallback(async (id, patch) => {
    inflight.current++;
    setSaveState('saving');
    try {
      const saved = await api.mapCategories.update(id, patch);
      // Take over only what the server derives, so typing in progress isn't overwritten.
      setCats(prev => (prev || []).map(c => (c.id === id ? { ...c, icon_src: saved.icon_src, icon_url: saved.icon_url } : c)));
      if (--inflight.current === 0) setSaveState('saved');
    } catch (err) {
      inflight.current--;
      if (inflight.current === 0) setSaveState('idle');
      fail('Could not save pin type', err); // e.g. 400: the row is reset to the server copy
      reload();
    }
  }, [fail, reload]);

  const flush = useCallback((id) => {
    const p = pending.current.get(id);
    if (!p) return;
    clearTimeout(p.timer);
    pending.current.delete(id);
    send(id, p.patch);
  }, [send]);

  const edit = (id, patch, { immediate = false } = {}) => {
    setCats(prev => prev.map(c => (c.id === id ? { ...c, ...patch } : c)));
    const p = pending.current.get(id) || { patch: {} };
    clearTimeout(p.timer);
    p.patch = { ...p.patch, ...patch };
    pending.current.set(id, p);
    setSaveState('saving');
    if (immediate) flush(id);
    else p.timer = setTimeout(() => flush(id), DEBOUNCE_MS);
  };

  // Flush everything still waiting when the page closes.
  useEffect(() => () => {
    pending.current.forEach((p, id) => { clearTimeout(p.timer); api.mapCategories.update(id, p.patch).catch(() => {}); });
    pending.current.clear();
  }, []);

  const flushAll = () => { [...pending.current.keys()].forEach(flush); };

  // ── Add, delete, reorder ────────────────────────────────────────────────────
  const add = async () => {
    flushAll();
    try {
      const cat = await api.mapCategories.create(gameId, { label: 'New type', color: 'blue', icon: 'location' });
      setCats(prev => [...prev, cat]);
      setFocusId(cat.id);
    } catch (err) { fail('Could not add pin type', err); }
  };

  useEffect(() => {
    if (focusId == null) return;
    const el = labelRefs.current.get(focusId);
    if (el) { el.focus(); el.select(); setFocusId(null); }
  }, [focusId, cats]);

  useEffect(() => {
    if (confirmDel == null) return;
    const t = setTimeout(() => setConfirmDel(null), 4000);
    return () => clearTimeout(t);
  }, [confirmDel]);

  const remove = async (c) => {
    if ((c.pin_count || 0) > 0 && confirmDel !== c.id) { setConfirmDel(c.id); return; }
    setConfirmDel(null);
    const p = pending.current.get(c.id);
    if (p) { clearTimeout(p.timer); pending.current.delete(c.id); }
    try {
      await api.mapCategories.delete(c.id);
      setCats(prev => prev.filter(x => x.id !== c.id));
      reload(); // pins of this type are Uncategorised now
    } catch (err) { fail('Could not delete pin type', err); }
  };

  const move = async (idx, delta) => {
    flushAll();
    const before = cats;
    const next = moveItem(cats, idx, delta);
    setCats(next);
    try { setCats(await api.mapCategories.reorder(gameId, next.map(c => c.id))); }
    catch (err) { setCats(before); fail('Could not reorder', err); }
  };

  // ── Uncategorised styles ────────────────────────────────────────────────────
  const adoptStyle = async (u) => {
    setBusyKey(u.key);
    try {
      if (u.adoptCategoryId !== null) {
        await api.mapCategories.adopt(u.adoptCategoryId);
      } else {
        const cat = await api.mapCategories.create(gameId, {
          label: (u.label || pinTypeLabel(u.icon)).slice(0, 80), color: u.color, icon: u.icon,
        });
        await api.mapCategories.adopt(cat.id);
      }
      await reload();
    } catch (err) { fail('Could not adopt pins', err); await reload(); }
    finally { setBusyKey(null); }
  };

  if (cats === null) return <Loading compact />;

  const groups = [...new Set(cats.map(c => (c.group_name || '').trim()).filter(Boolean))];
  const unc = uncategorisedStyles(pins, cats);
  const pickerCat = cats.find(c => c.id === pickerFor);

  return (
    <>
      <HStack spacing={1.5} justify="flex-end" mb={1} minH="16px" style={{ color: 'var(--color-text-muted)' }}>
        {saveState === 'saving' && (<><Spinner size="xs" style={{ color: 'var(--color-accent)' }} /><Text fontSize="xs">Saving…</Text></>)}
        {saveState === 'saved' && (<><FiCheck size={13} style={{ color: 'var(--color-success, #48bb78)' }} /><Text fontSize="xs">Saved</Text></>)}
      </HStack>

      {cats.length === 0 ? (
        <Text fontSize="xs" mb={2} style={{ color: 'var(--color-text-muted)', fontStyle: 'italic' }}>No pin types yet.</Text>
      ) : (
        <VStack spacing={1.5} align="stretch" mb={2} overflowX="auto">
          <HStack spacing={2} px={1} minW="720px" display={isMobile ? 'none' : 'flex'} style={{ color: 'var(--color-text-muted)' }}>
            <Text style={{ ...headStyle, width: '52px' }}>Order</Text>
            <Text style={{ ...headStyle, width: '150px' }}>Icon</Text>
            <Text style={{ ...headStyle, width: '124px' }}>Color</Text>
            <Text style={headStyle} flex={1}>Label</Text>
            <Text style={{ ...headStyle, width: '110px' }}>Group</Text>
            <Text style={{ ...headStyle, width: '62px', textAlign: 'center' }}>From zoom</Text>
            <Text style={{ ...headStyle, width: '36px', textAlign: 'center' }}>Track</Text>
            <Text style={{ ...headStyle, width: '36px', textAlign: 'center' }}>Pins</Text>
            <Box style={{ width: '24px' }} />
          </HStack>

          <datalist id="map-category-groups">
            {groups.map(g => <option key={g} value={g} />)}
          </datalist>

          {cats.map((c, idx) => {
            const isImg = iconAttachmentId(c.icon) !== null;
            const missing = isImg && !c.icon_src;
            const orderButtons = (
            <HStack spacing={0} style={{ width: '52px' }}>
              <IconButton icon={<FiArrowUp size={12} />} size="xs" variant="ghost" aria-label="Move up"
                isDisabled={idx === 0} onClick={() => move(idx, -1)} style={{ minWidth: '24px', color: 'var(--color-text-muted)' }} />
              <IconButton icon={<FiArrowDown size={12} />} size="xs" variant="ghost" aria-label="Move down"
                isDisabled={idx === cats.length - 1} onClick={() => move(idx, 1)} style={{ minWidth: '24px', color: 'var(--color-text-muted)' }} />
            </HStack>
            );
            const iconSelect = (
            <HStack spacing={1} style={{ width: isMobile ? '100%' : '150px' }}>
              <Tooltip label="Choose an image" hasArrow placement="top" openDelay={300}>
                <Box as="button" type="button" onClick={() => setPickerFor(c.id)} style={{ cursor: 'pointer', display: 'flex' }} aria-label="Choose an image">
                  <CategoryIcon color={c.color} icon={c.icon} iconSrc={c.icon_src} size={22} />
                </Box>
              </Tooltip>
              <Select size="xs" value={isImg ? IMAGE_OPTION : c.icon}
                onChange={e => (e.target.value === IMAGE_OPTION ? setPickerFor(c.id) : edit(c.id, { icon: e.target.value }, { immediate: true }))}
                style={field}>
                {PIN_TYPES.map(t => (
                  <option key={t.id} value={t.id} style={{ background: 'var(--color-bg-surface)' }}>{t.label}</option>
                ))}
                <option value={IMAGE_OPTION} style={{ background: 'var(--color-bg-surface)' }}>Image…</option>
              </Select>
            </HStack>
            );
            const colorField = (
            <Box style={{ width: isMobile ? 'auto' : '124px' }}>
              <ColorPicker value={c.color} onChange={col => edit(c.id, { color: col }, { immediate: true })} />
              {missing && (
                <Text fontSize="9px" style={{ color: 'var(--color-danger)' }}>Image missing, pick another</Text>
              )}
            </Box>
            );
            const labelInput = (
            <Input size="xs" flex={1} value={c.label} maxLength={80} placeholder="e.g. Rare Item A"
              ref={el => { if (el) labelRefs.current.set(c.id, el); else labelRefs.current.delete(c.id); }}
              onChange={e => edit(c.id, { label: e.target.value })}
              onBlur={() => flush(c.id)}
              isInvalid={!c.label.trim()} style={field} />
            );
            const groupInput = (
            <Input size="xs" list="map-category-groups" value={c.group_name || ''} placeholder="e.g. Items"
              onChange={e => edit(c.id, { group_name: e.target.value })}
              onBlur={() => flush(c.id)}
              style={{ ...field, width: isMobile ? '100%' : '110px' }} />
            );
            const zoomInput = (
            <Tooltip label="Hide this type until the map is zoomed to at least this percentage. Blank or 0 always shows it."
              hasArrow placement="top" openDelay={300}>
              <Input size="xs" type="number" min={0} max={800} step={10} placeholder="any"
                value={c.min_zoom || ''}
                onChange={e => edit(c.id, { min_zoom: Number(e.target.value) || 0 })}
                onBlur={() => flush(c.id)}
                style={{ ...field, width: '62px', textAlign: 'center' }} />
            </Tooltip>
            );
            const trackToggle = (
            <Tooltip label={c.trackable ? 'Tracking found/total' : 'Track found/total progress'} hasArrow placement="top" openDelay={300}>
              <Box as="button" type="button" aria-label="Toggle progress tracking"
                onClick={() => edit(c.id, { trackable: !c.trackable }, { immediate: true })}
                style={{
                  width: '36px', height: '24px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  borderRadius: '6px', cursor: 'pointer',
                  border: c.trackable ? '1px solid var(--color-accent)' : '1px solid var(--color-border)',
                  background: c.trackable ? 'var(--color-accent)' : 'var(--color-bg-subtle)',
                  color: c.trackable ? 'var(--color-accent-text)' : 'var(--color-text-muted)',
                }}>
                <FiCheck size={13} />
              </Box>
            </Tooltip>
            );
            const armed = confirmDel === c.id;
            const removeButton = (
              <ConfirmButton armed={armed} label="Remove pin type" confirmLabel="Remove?"
                icon={<FiTrash2 size={12} />} onClick={() => remove(c)} onDisarm={() => setConfirmDel(null)} />
            );
            const removeWarning = armed && (
              <Text role="alert" fontSize="xs" textAlign="right" style={{ color: 'var(--color-danger)' }}>
                {c.pin_count} pin{c.pin_count === 1 ? '' : 's'} will become Uncategorised.
              </Text>
            );
            if (isMobile) {
              return (
                <VStack key={c.id} align="stretch" spacing={2} p={2} borderWidth="1px" borderStyle="solid"
                  borderColor="var(--color-border-subtle)" borderRadius="md">
                  <HStack justify="space-between">
                    {orderButtons}
                    <Text fontSize="xs" flex={1} style={{ color: 'var(--color-text-muted)' }}>
                      {c.pin_count || 0} pin{c.pin_count === 1 ? '' : 's'}
                    </Text>
                    {removeButton}
                  </HStack>
                  {removeWarning}
                  {iconSelect}
                  <Flex gap={2}>{labelInput}</Flex>
                  <Flex gap={2} align="flex-end">
                    <Box flex={1} minW={0}><Text style={headStyle} mb="2px">Group</Text>{groupInput}</Box>
                    <Box><Text style={headStyle} mb="2px">From zoom</Text>{zoomInput}</Box>
                  </Flex>
                  <HStack justify="space-between">
                    {colorField}
                    <HStack spacing={1.5}><Text style={headStyle}>Track</Text>{trackToggle}</HStack>
                  </HStack>
                </VStack>
              );
            }
            return (
              <Box key={c.id} minW="720px">
              <HStack spacing={2} align="center">
                {orderButtons}
                {iconSelect}
                {colorField}
                {labelInput}
                {groupInput}
                {zoomInput}
                {trackToggle}
                <Text fontSize="xs" style={{ width: '36px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
                  {c.pin_count || 0}
                </Text>
                {removeButton}
              </HStack>
              {removeWarning}
              </Box>
            );
          })}
        </VStack>
      )}

      <Button size="xs" leftIcon={<FiPlus size={12} />} onClick={add} variant="ghost"
        style={{ color: 'var(--color-accent)', border: '1px dashed var(--color-border)' }}>
        Add type
      </Button>

      {unc.length > 0 && (
        <Box mt={4}>
          <Text fontSize="xs" fontWeight="semibold" mb={0.5} style={{ color: 'var(--color-text-primary)' }}>Uncategorised styles</Text>
          <Text fontSize="11px" mb={2} style={{ color: 'var(--color-text-muted)' }}>
            Pins placed without a type. Add them to a matching type, or create a type from their style.
          </Text>
          <VStack spacing={1.5} align="stretch">
            {unc.map(u => {
              const target = u.adoptCategoryId !== null ? cats.find(c => c.id === u.adoptCategoryId) : null;
              return (
                <HStack key={u.key} spacing={2}>
                  <CategoryIcon color={u.color} icon={u.icon} size={20} />
                  <Text fontSize="xs" flex={1} noOfLines={1} style={{ color: 'var(--color-text-secondary)' }}>
                    {u.label || pinTypeLabel(u.icon)} · {u.count} pin{u.count === 1 ? '' : 's'}
                  </Text>
                  <Button size="xs" isLoading={busyKey === u.key} isDisabled={busyKey !== null && busyKey !== u.key}
                    leftIcon={target ? <FiCheck size={11} /> : <FiPlus size={11} />}
                    onClick={() => adoptStyle(u)}
                    style={{ background: 'var(--color-bg-subtle)', color: 'var(--color-text-secondary)', border: 'none' }}>
                    {target ? `Add to "${target.label}"` : 'Create type'}
                  </Button>
                </HStack>
              );
            })}
          </VStack>
        </Box>
      )}

      <CategoryIconPicker
        isOpen={pickerCat !== undefined}
        onClose={() => setPickerFor(null)}
        gameId={gameId}
        apiBase={apiBase}
        color={pickerCat?.color}
        current={pickerCat?.icon}
        onSelect={(icon) => { if (pickerCat) edit(pickerCat.id, { icon }, { immediate: true }); }}
      />
    </>
  );
}
