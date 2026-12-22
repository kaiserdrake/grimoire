// Take the new server value unless the draft holds unsaved edits.
// `prevSaved` is undefined when there is nothing to preserve (first load, other record).
export function syncDraft(draft, prevSaved, nextSaved) {
  return prevSaved === undefined || draft === prevSaved ? nextSaved : draft;
}
