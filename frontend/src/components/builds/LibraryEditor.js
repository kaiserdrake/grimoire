'use client';

// The Library's edit pane: one skill or item, new or from the note. It holds no
// state of its own but the "new group" field.
//   form, onForm   { name, group, max, fill, modsText, description, icon }
//   groups         the groups or slot types on offer
//   attributes     offered to insert into the modifiers
//   mode           'add' | 'edit'
//   onBack         given on a phone, where the pane covers the list

import { useState } from 'react';
import {
  Button, FormControl, FormLabel, IconButton, Input, Select, Textarea, Tooltip,
} from '@chakra-ui/react';
import { FiAlertTriangle, FiArrowLeft, FiCopy, FiList, FiTrash2 } from 'react-icons/fi';
import FillPicker from '@/components/builds/FillPicker';
import ModList from '@/components/builds/ModList';
import { parseModifiers } from '@/utils/buildCalc.mjs';
import { LIMITS } from '@/utils/noteCatalog.mjs';

const NEW = '\u0000new'; // no group can be this

const Label = ({ children }) => (
  <FormLabel fontSize="xs" mb={1} style={{ color: 'var(--color-text-secondary)' }}>{children}</FormLabel>
);

export default function LibraryEditor({
  kind, mode, form, onForm, groups, attributes, stats, apiBase, locked, saving, dirty, error, hint, nameRef, modsRef,
  onSave, onSaveNew, onDuplicate, onDelete, onBack,
}) {
  const [typing, setTyping] = useState(false); // a new group's name
  const item = kind === 'item';
  const heading = item ? 'Slot type' : 'Group';
  const set = (key) => (e) => onForm({ ...form, [key]: e.target.value });
  const { mods, rest } = parseModifiers(form.modsText);
  const known = groups.includes(form.group);
  const custom = typing || (item && groups.length === 0);
  const insert = (stat) => {
    const name = stat.suffix === '%' && !stat.name.endsWith('%') ? `${stat.name} %` : stat.name;
    const text = form.modsText.trim().replace(/,$/, '');
    onForm({ ...form, modsText: `${text ? `${text}, ` : ''}${name} +` });
    modsRef.current?.focus();
  };
  const src = form.icon.startsWith('/uploads/') ? `${apiBase}${form.icon}` : /^https?:\/\//i.test(form.icon) ? form.icon : '';

  return (
    <>
      <div className="build-library-edit-head">
        {onBack && (
          <Button size="sm" variant="ghost" leftIcon={<FiArrowLeft size={13} />} onClick={onBack}>Back</Button>
        )}
        <strong className="build-catalog-clip">{mode === 'add' ? 'New' : 'Edit'} {kind}</strong>
        {mode === 'edit' && (
          <span className="build-push build-row">
            <Tooltip label="Duplicate" hasArrow placement="top" openDelay={300}>
              <IconButton size="sm" variant="ghost" icon={<FiCopy size={13} />} aria-label="Duplicate"
                isDisabled={locked || saving} onClick={onDuplicate} />
            </Tooltip>
            <Tooltip label="Delete" hasArrow placement="top" openDelay={300}>
              <IconButton size="sm" variant="ghost" icon={<FiTrash2 size={13} />} aria-label="Delete"
                isDisabled={locked || saving} onClick={onDelete} />
            </Tooltip>
          </span>
        )}
      </div>
      <form id="build-library-form" className="build-library-form" onSubmit={(e) => { e.preventDefault(); onSave(); }}>
        <fieldset disabled={locked}>
          <FormControl>
            <Label>Name</Label>
            <Input ref={nameRef} size="sm" className="build-field" value={form.name}
              maxLength={item ? LIMITS.itemName : LIMITS.skillName} onChange={set('name')} />
          </FormControl>
          <div className="build-row">
            <FormControl>
              <Label>{heading}</Label>
              {custom ? (
                <div className="build-row">
                  <Input size="sm" className="build-field" value={form.group} maxLength={LIMITS.group} autoFocus={typing}
                    placeholder={item ? 'e.g. Ring' : 'None'} onChange={set('group')} />
                  {groups.length > 0 && (
                    <IconButton size="sm" variant="ghost" icon={<FiList size={13} />} aria-label="Choose from the list"
                      title="Choose from the list" onClick={() => setTyping(false)} />
                  )}
                </div>
              ) : (
                <Select size="sm" className="build-field" value={form.group}
                  onChange={(e) => {
                    if (e.target.value !== NEW) return onForm({ ...form, group: e.target.value });
                    setTyping(true);
                    return onForm({ ...form, group: '' });
                  }}>
                  {!item && <option value="">Ungrouped</option>}
                  {item && !form.group && <option value="" disabled>Slot type…</option>}
                  {form.group && !known && <option value={form.group}>{form.group}</option>}
                  {groups.map((g) => <option key={g} value={g}>{g}</option>)}
                  <option value={NEW}>New {heading.toLowerCase()}…</option>
                </Select>
              )}
            </FormControl>
            {!item && (
              <FormControl w="5.5rem" flexShrink={0}>
                <Label>Max rank</Label>
                <Input size="sm" className="build-field" inputMode="numeric" value={form.max} onChange={set('max')} />
              </FormControl>
            )}
          </div>
          {!item && (
            <div className="build-library-fill">
              <FillPicker value={form.fill} onChange={(fill) => onForm({ ...form, fill })} />
            </div>
          )}
          {item && (
            <FormControl>
              <Label>Icon address (optional)</Label>
              <div className="build-row">
                {src && <img className="note-icon build-item-icon" src={src} alt="" referrerPolicy="no-referrer" />}
                <Input size="sm" className="build-field" value={form.icon} maxLength={LIMITS.icon} inputMode="url"
                  autoCapitalize="off" spellCheck={false} placeholder="/uploads/… or https://…" onChange={set('icon')} />
              </div>
            </FormControl>
          )}
          <FormControl>
            <Label>Modifiers{item ? '' : ' per rank'}</Label>
            <Input ref={modsRef} size="sm" className="build-field" placeholder="Int +2, Crit % +1" value={form.modsText}
              maxLength={LIMITS.modsText} onChange={set('modsText')} />
          </FormControl>
          {attributes.length > 0 && (
            <div className="build-library-stats" role="group" aria-label="Add an attribute to the modifiers">
              {attributes.map((stat) => (
                <button type="button" key={stat.name} className="build-filter-chip" onClick={() => insert(stat)}>+ {stat.name}</button>
              ))}
            </div>
          )}
          {(mods.length > 0 || rest.length > 0) && (
            <div className="build-mods"><ModList mods={mods} effects={rest} stats={stats} /></div>
          )}
          <FormControl>
            <Label>Description</Label>
            <Textarea size="sm" className="build-field" rows={4} value={form.description}
              maxLength={LIMITS.description} onChange={set('description')} />
          </FormControl>
          {hint && <div className="build-muted">{hint}</div>}
        </fieldset>
        {error && <div className="build-warning" role="alert"><FiAlertTriangle size={12} aria-hidden="true" />{error}</div>}
      </form>
      <div className="build-library-edit-foot">
        <span className="build-muted" role="status">{locked ? 'Note locked' : mode === 'add' ? 'Not in the note yet' : dirty ? 'Unsaved changes' : 'Saved in note'}</span>
        <Button size="sm" variant="ghost" className="build-push" isDisabled={locked || saving} onClick={onSaveNew}>
          Save &amp; New
        </Button>
        <Button size="sm" variant="primary" type="submit" form="build-library-form" isLoading={saving} isDisabled={locked}>
          Save to note
        </Button>
      </div>
    </>
  );
}
