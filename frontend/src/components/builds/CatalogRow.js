'use client';

// What one item or skill of the data note shows in a list.
//   icon   a picture before the name
//   used   the build has it already
//   note   said after the name, e.g. its group

import { fillName, fillStyle } from '@/components/builds/FillPicker';
import ModList from '@/components/builds/ModList';

export default function CatalogRow({ entry, stats, icon, used, note }) {
  return (
    <>
      <span className="build-catalog-top">
        {entry.fill && (
          <span className="build-swatch build-book-dot" style={fillStyle(entry.fill)}
            role="img" aria-label={fillName(entry.fill)} title={fillName(entry.fill)} />
        )}
        {icon}
        <span className="build-item-name">{entry.name}</span>
        {entry.max != null && <span className="build-muted tabular-nums">max {entry.max}</span>}
        {note && <span className="build-muted">{note}</span>}
        {used && <span className="build-catalog-badge">In build</span>}
      </span>
      {entry.mods?.length > 0 && <span className="build-mods"><ModList mods={entry.mods} stats={stats} /></span>}
    </>
  );
}
