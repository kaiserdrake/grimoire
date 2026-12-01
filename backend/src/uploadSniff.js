// Content check for multipart uploads. The client-declared MIME type and file
// extension are never trusted: the stored type and extension come from the
// file's magic bytes (same sniffer as the URL fetch in safeFetch.js).
import fs from 'fs/promises';
import path from 'path';
import { sniffImage } from './safeFetch.js';

export const UPLOAD_EXT_BY_MIME = Object.freeze({
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
});

export const UPLOAD_MAX_DIMENSION = 16384; // px per side, matches safeFetch

const REJECT_TYPE = 'Only PNG, JPEG, GIF or WebP images are allowed.';
const REJECT_DIM = `Image dimensions must be 1 to ${UPLOAD_MAX_DIMENSION} px per side.`;

// Pure check on a buffer. -> { ok: true, mime, ext } | { ok: false, status, message }
export function checkUploadBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) return { ok: false, status: 415, message: REJECT_TYPE };
  const img = sniffImage(buf);
  if (!img || !UPLOAD_EXT_BY_MIME[img.mime]) return { ok: false, status: 415, message: REJECT_TYPE };
  if (!img.width || !img.height || img.width > UPLOAD_MAX_DIMENSION || img.height > UPLOAD_MAX_DIMENSION) {
    return { ok: false, status: 415, message: REJECT_DIM };
  }
  return { ok: true, mime: img.mime, ext: UPLOAD_EXT_BY_MIME[img.mime] };
}

// Checks a file multer has written, then renames it to <uuid><sniffed ext>.
// On rejection the file is deleted. Returns the check result plus, when ok,
// the new `filename` and `filePath`.
export async function finalizeUploadedFile(filePath) {
  let result;
  try {
    result = checkUploadBuffer(await fs.readFile(filePath));
  } catch {
    result = { ok: false, status: 400, message: 'Could not read the uploaded file.' };
  }
  if (!result.ok) {
    await fs.unlink(filePath).catch(() => {});
    return result;
  }
  const dir = path.dirname(filePath);
  const stem = path.basename(filePath).replace(/\.[^.]*$/, '');
  const filename = `${stem}${result.ext}`;
  const finalPath = path.join(dir, filename);
  if (finalPath !== filePath) await fs.rename(filePath, finalPath);
  return { ...result, filename, filePath: finalPath };
}
