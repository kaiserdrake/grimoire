export function bulletinPostId(hash) {
  const match = /^#bulletin-(\d+)$/.exec(hash);
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
