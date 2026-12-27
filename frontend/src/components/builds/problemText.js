// Why something a build uses can't be read from its data note (see the
// resolve functions in utils/buildShared.mjs). `where` names its place there.

export const problemText = (status, name, where) => ({
  'no-note': `No build data note is chosen, so “${name}” can’t be read.`,
  'note-missing': `The build data note is missing, so “${name}” can’t be read.`,
  'entry-missing': `“${name}” is not listed under ${where} in the build data note.`,
  'type-missing': `The build data note has no ${where} heading, so “${name}” is missing.`,
  'no-number': `The build data note gives no number for “${name}”.`,
}[status]);
