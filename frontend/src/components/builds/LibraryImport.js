'use client';

// Paste import: a build data file, or part of one, from an AI chat; what it would
// add and change; and only then, on request, one write of the ticked entries.
//   content        the note as last read
//   text, onText   what is pasted
//   onApply(changes, { added, changed })

import { useDeferredValue, useMemo, useState } from 'react';
import { Button, Checkbox, Textarea } from '@chakra-ui/react';
import { FiAlertTriangle, FiArrowLeft, FiCheck, FiCopy } from 'react-icons/fi';
import ModList from '@/components/builds/ModList';
import { fillName } from '@/components/builds/FillPicker';
import { copyText } from '@/utils/clipboard';
import { noteFormatPrompt } from '@/utils/noteFormat.mjs';
import { diffPaste } from '@/utils/noteImport.mjs';

const PAGE = 100;
const STATUS = { new: 'New', changed: 'Changed', same: 'Unchanged', invalid: 'Can’t import' };

// Each field the paste would replace: what the note has, then what it would get.
function changes(row) {
  const now = row.current;
  const next = row.change?.fields ?? {};
  const colour = (value) => (value ? fillName(value) : 'none');
  const short = (text) => (!text ? 'none' : text.length > 60 ? `${text.slice(0, 60)}…` : text);
  return row.differs.map((field) => ({
    group: () => `group ${now.group || 'none'} → ${next.group}`,
    max: () => `max rank ${now.max} → ${next.max}`,
    fill: () => `colour ${colour(now.fill)} → ${colour(next.fill)}`,
    modsText: () => `${row.kind === 'attribute' ? 'value' : 'modifiers'} ${short(now.modsText)} → ${short(next.modsText)}`,
    description: () => `description ${short(now.notes)} → ${short(row.entry.notes)}`,
    icon: () => (now.icon ? 'another image' : 'adds an image'),
  })[field]());
}

export default function LibraryImport({ content, text, onText, stats, locked, saving, error, onBack, onApply }) {
  const [picks, setPicks] = useState({}); // id → ticked, where it was changed
  const [shown, setShown] = useState(PAGE);
  const [copied, setCopied] = useState(null);
  const pasted = useDeferredValue(text);
  const { rows, warnings } = useMemo(
    () => (pasted.trim() ? diffPaste(content, pasted) : { rows: [], warnings: [] }),
    [content, pasted],
  );
  const applies = (row) => Boolean(row.change) && (picks[row.id] ?? row.ticked);
  const chosen = rows.filter(applies);
  const count = (status) => rows.filter((r) => r.status === status).length;
  const summary = Object.keys(STATUS).map((s) => count(s) && `${count(s)} ${STATUS[s].toLowerCase()}`).filter(Boolean).join(' · ');
  // New and changed first: the unchanged need no decision.
  const order = { invalid: 0, changed: 1, new: 2, same: 3 };
  const sorted = [...rows].sort((a, b) => order[a.status] - order[b.status]);

  const prompt = async () => setCopied(await copyText(noteFormatPrompt()) ? 'ok' : 'failed');

  return (
    <div className="build-import">
      <div className="build-import-source">
        <div className="build-row build-wrap">
          <Button size="sm" variant="ghost" leftIcon={<FiArrowLeft size={13} />} onClick={onBack}>Library</Button>
          <Button size="sm" variant="secondary" className="build-push"
            leftIcon={copied === 'ok' ? <FiCheck size={13} /> : <FiCopy size={13} />} onClick={prompt}>
            Copy AI prompt
          </Button>
        </div>
        <p className="build-muted">
          Paste a whole build data file or just a part, such as “# Skills” or “## Ring”. Nothing is deleted, and whatever
          an entry leaves out is kept.
        </p>
        {copied && (
          <p className="build-muted" role="status">
            {copied === 'ok' ? 'Copied. Paste it into an AI chat.' : 'Could not copy. It is under Data note format (?).'}
          </p>
        )}
        <Textarea className="build-field build-import-text" aria-label="Markdown to import" value={text} autoFocus
          placeholder={'# Skills\n## Frost\n- Glacial Lance (max 5, Ice): Cold damage +6%\n  Pierces frozen foes.'}
          spellCheck={false} onChange={(e) => { onText(e.target.value); setPicks({}); setShown(PAGE); }} />
      </div>
      <div className="build-import-preview">
        <div className="build-row build-wrap">
          <strong>Preview</strong>
          <span className="build-muted tabular-nums build-push" role="status">
            {summary || (pasted.trim() ? 'Nothing to import was found' : 'Nothing pasted yet')}
          </span>
        </div>
        {error && <div className="build-warning" role="alert"><FiAlertTriangle size={12} aria-hidden="true" />{error}</div>}
        {warnings.map((w) => (
          <div key={w} className="build-warning"><FiAlertTriangle size={12} aria-hidden="true" />{w}</div>
        ))}
        <ul className="build-import-rows">
          {sorted.slice(0, shown).map((row) => (
            <li key={row.id} className={`build-import-row ${row.status}`}>
              <Checkbox isChecked={applies(row)} isDisabled={!row.change || locked}
                aria-label={`Import ${row.name}`}
                onChange={(e) => setPicks((p) => ({ ...p, [row.id]: e.target.checked }))} />
              <div className="build-import-main">
                <div className="build-row build-wrap">
                  <span className={`build-import-badge ${row.status}`}>{STATUS[row.status]}</span>
                  <span className="build-item-name">{row.name}</span>
                  <span className="build-muted">
                    {row.kind === 'attribute' ? `Attribute · ${row.entry.modsText || 'no value'}`
                      : `${row.kind === 'item' ? 'Item' : 'Skill'} · ${row.group || 'Ungrouped'}`}
                  </span>
                </div>
                {row.problem && <div className="build-muted">{row.problem}</div>}
                {row.status === 'changed' && changes(row).map((line) => <div key={line} className="build-muted">{line}</div>)}
                {row.status === 'new' && row.entry.mods?.length > 0 && (
                  <div className="build-mods"><ModList mods={row.entry.mods} stats={stats} /></div>
                )}
              </div>
            </li>
          ))}
        </ul>
        {sorted.length > shown && (
          <Button size="xs" variant="secondary" alignSelf="center" flexShrink={0} onClick={() => setShown(shown + PAGE)}>
            Show more ({sorted.length - shown})
          </Button>
        )}
        <div className="build-row build-import-foot">
          <Button size="sm" variant="primary" className="build-push" isLoading={saving}
            isDisabled={locked || !chosen.length || pasted !== text}
            onClick={() => onApply(chosen.map((r) => r.change), {
              added: chosen.filter((r) => r.status === 'new').length,
              changed: chosen.filter((r) => r.status === 'changed').length,
            })}>
            {chosen.length ? `Apply ${chosen.length} to note` : 'Apply to note'}
          </Button>
        </div>
      </div>
    </div>
  );
}
