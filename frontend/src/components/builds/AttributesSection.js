'use client';

// Stats of one attributes section, each showing the total over the whole build.
// A value comes from the data note unless it is set here. Tap a stat for where
// the total comes from. The stats can be set out in columns, fewer where narrow.

import { useState } from 'react';
import { IconButton, Select, Tooltip } from '@chakra-ui/react';
import { FiAlertTriangle, FiArrowDown, FiArrowUp, FiChevronDown, FiChevronRight, FiRotateCcw } from 'react-icons/fi';
import HoldToDelete from '@/components/HoldToDelete';
import BuildField, { anyText } from '@/components/builds/BuildField';
import AddRow from '@/components/builds/AddRow';
import NotePicker from '@/components/builds/NotePicker';
import { problemText } from '@/components/builds/problemText';
import {
  LIMITS, MISSING, addNoteStats, addStat, formatNumber, formatSigned, moveStat, nameKey, parseValue, removeStat,
  resolveStat, sectionsOfType, setStatColumns, updateStat,
} from '@/utils/buildCalc.mjs';

function StatRow({ stat, resolved, total, sectionId, index, count, canDefine, open, onToggle, onChange }) {
  const amount = (s) => `${s.kind === 'base' ? formatNumber(s.value) : formatSigned(s.value)}${total.suffix}`;
  const { status, noteBase } = resolved;
  const overridden = status === 'override';
  const missing = MISSING.includes(status);
  const listed = overridden || status === 'note' || status === 'no-number';
  // An emptied value goes back to the note's.
  const parseBase = (t) => (t.trim() ? parseValue(t) : listed ? 'note' : null);
  const setBase = (base) => onChange((d) => updateStat(d, sectionId, stat.id, { base: base === 'note' ? null : base }));
  return (
    <div className={`build-stat${open ? ' open' : ''}`}>
      <button type="button" className="build-stat-row" aria-expanded={open} onClick={onToggle}
        title={total.sources.map((s) => `${s.label}: ${amount(s)}`).join(' · ')}>
        <span className="build-stat-chevron" aria-hidden="true">
          {open ? <FiChevronDown size={11} /> : <FiChevronRight size={11} />}
        </span>
        <span className="build-stat-name">
          {missing && <FiAlertTriangle className="build-flag" size={12} aria-label="Missing from the data note" />}
          {stat.name}
          {overridden && <span className="build-badge">overridden</span>}
        </span>
        <span className="build-stat-total tabular-nums">{formatNumber(total.total)}{total.suffix}</span>
        {total.bonus !== 0 && (
          <span className={`build-delta tabular-nums${total.bonus < 0 ? ' down' : ''}`}>{formatSigned(total.bonus)}</span>
        )}
      </button>
      {open && (
        <div className="build-stat-detail">
          {missing && (
            <div className="build-warning">
              <FiAlertTriangle size={12} aria-hidden="true" />{problemText(status, stat.name, '“# Attributes”')}
            </div>
          )}
          {total.sources.map((s) => (
            <div key={s.key} className="build-source">
              <span>{s.label}{s.detail && <span className="build-muted"> · {s.detail}</span>}</span>
              <span className="tabular-nums">{amount(s)}</span>
            </div>
          ))}
          {overridden && (
            <div className="build-source">
              <span className="build-muted">
                Set on this build; the note says {noteBase === null ? 'no number' : `${formatNumber(noteBase)}${total.suffix}`}
              </span>
              {canDefine && (
                <Tooltip label="Reset to data note value" hasArrow placement="top" openDelay={300}>
                  <IconButton size="xs" variant="ghost" icon={<FiRotateCcw size={12} />}
                    aria-label="Reset to note value" title="Reset to data note value"
                    onClick={() => setBase('note')} />
                </Tooltip>
              )}
            </div>
          )}
          {canDefine && (
            <div className="build-stat-edit">
              <BuildField lazy label="Stat name" value={stat.name} maxLength={LIMITS.statName}
                onCommit={(name) => onChange((d) => updateStat(d, sectionId, stat.id, { name: name.trim() }))} />
              <div className="build-row">
                <BuildField label="Base value" value={stat.base ?? ''} parse={parseBase} inputMode="decimal"
                  placeholder={listed && noteBase !== null ? `${noteBase} from the note` : 'Base value'}
                  onCommit={setBase} />
                <BuildField label="Suffix" placeholder={resolved.suffix || 'Suffix, e.g. %'} value={stat.suffix}
                  parse={anyText} maxLength={LIMITS.suffix}
                  onCommit={(suffix) => onChange((d) => updateStat(d, sectionId, stat.id, { suffix }))} />
              </div>
              <div className="build-row">
                <Tooltip label="Move stat up" hasArrow placement="top" openDelay={300}>
                  <IconButton size="xs" variant="ghost" icon={<FiArrowUp size={12} />}
                    aria-label="Move stat up" title="Move stat up"
                    isDisabled={index === 0} onClick={() => onChange((d) => moveStat(d, sectionId, stat.id, -1))} />
                </Tooltip>
                <Tooltip label="Move stat down" hasArrow placement="top" openDelay={300}>
                  <IconButton size="xs" variant="ghost" icon={<FiArrowDown size={12} />}
                    aria-label="Move stat down" title="Move stat down"
                    isDisabled={index === count - 1} onClick={() => onChange((d) => moveStat(d, sectionId, stat.id, 1))} />
                </Tooltip>
                <span className="build-push">
                  <HoldToDelete onDelete={() => onChange((d) => removeStat(d, sectionId, stat.id))} />
                </span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function AttributesSection({ section, data, note, totals, canDefine, onChange }) {
  const [openId, setOpenId] = useState(null);
  const listed = note?.catalog?.attributes;
  const used = new Set(sectionsOfType(data, 'attributes').flatMap((s) => s.stats).map((x) => nameKey(x.name)));
  const spare = [...listed?.values() ?? []].map((a) => a.name).filter((name) => !used.has(nameKey(name)));
  const columns = section.columns ?? 1;
  const rows = section.stats.map((stat, i) => (
    <StatRow key={stat.id} stat={stat} resolved={resolveStat(data.noteId, stat, note)}
      total={totals.stats.get(nameKey(stat.name))} sectionId={section.id}
      index={i} count={section.stats.length} canDefine={canDefine} open={openId === stat.id}
      onToggle={() => setOpenId(openId === stat.id ? null : stat.id)} onChange={onChange} />
  ));
  return (
    <div className="build-pane">
      {canDefine && (
        <label className="build-columns">
          <span className="build-muted">Columns</span>
          <Select size="xs" w="auto" className="build-field build-picker" value={columns}
            onChange={(e) => onChange((d) => setStatColumns(d, section.id, Number(e.target.value)))}>
            {Array.from({ length: LIMITS.statColumns }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
          </Select>
        </label>
      )}
      {section.stats.length === 0 && <div className="build-empty">No stats yet.</div>}
      {columns > 1 ? <div className="build-stats" style={{ '--stat-columns': columns }}>{rows}</div> : rows}
      {canDefine && (
        <>
          <NotePicker what="Attributes" names={spare}
            onAdd={(names) => onChange((d) => addNoteStats(d, section.id, names))} />
          {/* A name the note lists takes its value from there. */}
          <AddRow placeholder="New stat" maxLength={LIMITS.statName} disabled={section.stats.length >= LIMITS.stats}
            onAdd={(name) => onChange((d) => addStat(d, section.id, { name, base: listed?.has(nameKey(name)) ? null : 0 }))} />
        </>
      )}
    </div>
  );
}
