// Server-side checks for uploads to the `icons` attachment set (map category icons and note icons).
// Pure: no I/O. The caller reads the file into a Buffer and renames the stored file using `ext`.
import { sniffImage } from './safeFetch.js';

export const ICON_MAX_BYTES = 2 * 1024 * 1024;
export const ICON_MAX_DIM = 2048;
export const EXT_BY_MIME = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
};

const TYPE_MSG = 'Icons must be PNG, JPEG, GIF or WebP.';

/**
 * @param {Buffer} buf
 * @returns {{ok:true, mime:string, ext:string, width:number, height:number}
 *         | {ok:false, status:number, message:string}}
 */
export function checkIconImage(buf) {
  if (!Buffer.isBuffer(buf)) return { ok: false, status: 415, message: TYPE_MSG };
  if (buf.length > ICON_MAX_BYTES) {
    return { ok: false, status: 413, message: 'Icon is too large (max 2 MB).' };
  }
  let info = null;
  try { info = sniffImage(buf); } catch { info = null; }
  if (!info || !EXT_BY_MIME[info.mime]) return { ok: false, status: 415, message: TYPE_MSG };
  const { mime, width, height } = info;
  if (!(width >= 1 && height >= 1 && width <= ICON_MAX_DIM && height <= ICON_MAX_DIM)) {
    return { ok: false, status: 415, message: `Icon dimensions must be 1 to ${ICON_MAX_DIM} px per side.` };
  }
  return { ok: true, mime, ext: EXT_BY_MIME[mime], width, height };
}
