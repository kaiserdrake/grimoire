// ── Table row / column insertion ─────────────────────────────────────────────
// Used by the toolbar's "Add table row/column" — on a textarea at the cursor, or in
// render-edit on the table cell last clicked in the preview. Both work on lines of
// the markdown source; `at` is the 0-based line the cursor / clicked row is on.
const TABLE_DELIM_RE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

export const lineOffset = (lines, i) => lines.slice(0, i).reduce((n, l) => n + l.length + 1, 0);

// The table (header line index `start`, last row `end`) that line `at` belongs to.
function findTableBlock(lines, at) {
  const isRow = (l) => l != null && l.trim() !== '' && l.includes('|');
  if (!isRow(lines[at])) return null;
  let start = at;
  while (isRow(lines[start - 1])) start--;
  let end = at;
  while (isRow(lines[end + 1])) end++;
  if (start + 1 > end || !TABLE_DELIM_RE.test(lines[start + 1])) return null;
  return { start, end };
}

// Offsets of the pipes that separate cells (escaped `\|` excluded).
const pipePositions = (line) => [...line.matchAll(/(?<!\\)\|/g)].map(m => m.index);

// Index of the cell `col` points into on `line` (0-based, ignoring a leading pipe).
export function cellIndexAt(line, col) {
  const pipes = pipePositions(line);
  const lead = line.trim().startsWith('|') ? 1 : 0;
  return Math.max(0, pipes.filter(p => p < col).length - lead);
}

// Insert a blank row below line `at` (below the delimiter when `at` is the header).
// Cells are seeded like the preview's "+ Row": `[ ]` under `:check` columns, `-`
// under `:prio`.
export function tableRowInsertion(text, at) {
  const lines = text.split('\n');
  const t = findTableBlock(lines, at);
  if (!t) return null;
  const header = lines[t.start].trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
  const cells = header.split(/(?<!\\)\|/).map((cell) => (
    /:(check|checkbox)(?![a-z0-9])/i.test(cell) ? '[ ]'
      : /:(prio|priority)(?![a-z0-9])/i.test(cell) ? '-'
      : ''
  ));
  const after = Math.max(at, t.start + 1);
  const insertAt = lineOffset(lines, after + 1) - 1;
  return { insertAt, insert: `\n| ${cells.join(' | ')} |`, caret: insertAt + 3 };
}

// Insert a column to the right of cell `cell` on every line of the table holding
// line `at`. `kind: 'check'` makes it a `:check` column of unticked `[ ]` boxes.
// Returns the table's source range, its replacement, and the range of the new
// header's name (so it can be selected for renaming).
export function tableColumnInsertion(text, at, cell, kind = 'text') {
  const lines = text.split('\n');
  const t = findTableBlock(lines, at);
  if (!t) return null;
  const NAME = kind === 'check' ? 'Done' : 'New column';
  const header = kind === 'check' ? `${NAME} :check` : NAME;
  const blank = kind === 'check' ? '[ ]' : '';
  let nameAt = 0;
  const out = lines.slice(t.start, t.end + 1).map((line, i) => {
    const value = i === 0 ? header : i === 1 ? '---' : blank;
    const pipes = pipePositions(line);
    const lead = line.trim().startsWith('|') ? 1 : 0;
    const endPipe = pipes[cell + lead];
    if (endPipe == null) {
      // Short row or no trailing pipe: append as the last cell.
      const base = line.replace(/\s+$/, '');
      if (i === 0) nameAt = base.length + 3;
      return base.endsWith('|') ? `${base} ${value} |` : `${base} | ${value}`;
    }
    if (i === 0) nameAt = endPipe + 2;
    return `${line.slice(0, endPipe + 1)} ${value} |${line.slice(endPipe + 1)}`;
  });
  const start = lineOffset(lines, t.start);
  const end = lineOffset(lines, t.end) + lines[t.end].length;
  return { start, end, replacement: out.join('\n'), select: [start + nameAt, start + nameAt + NAME.length] };
}

// Even an empty insertion or a repeated token needs the exact preview snapshot.
export function replacePreviewRange(current, source, start, end, text, expected) {
  if (current !== source || !Number.isInteger(start) || !Number.isInteger(end)
      || start < 0 || end < start || end > source.length) return null;
  if (expected != null && source.slice(start, end) !== expected) return null;
  return source.slice(0, start) + text + source.slice(end);
}

export function rehypePreviewSource() {
  return (tree, file) => {
    let index = 0;
    function visit(node) {
      if (node.tagName === 'table' && !String(node.properties?.className).includes('note-frontmatter')) {
        node.data = { ...node.data, source: file.value, tableIndex: ++index };
      } else if (node.tagName === 'pre') {
        node.data = { ...node.data, source: file.value };
      }
      node.children?.forEach(visit);
    }
    visit(tree);
  };
}
