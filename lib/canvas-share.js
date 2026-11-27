// Shared <canvas> helpers + PNG sharing for the Chanda progress picture.
// Copied from Bonrapi (kilat/app/lib/canvas-share.js), product polish Job 7, 2026-11-26 (QR drawing left out).
// Pure where possible; the share/download functions touch navigator/document only when present.

export const BRAND_MARK_SRC = './icons/icon-192.png';

let brandMarkImage = null;
let brandMarkPromise = null;

/** Load the app icon once so the card can draw it. Resolves to the image, or null outside the DOM / on error. */
export function loadBrandMark(src = BRAND_MARK_SRC) {
  if (brandMarkImage) return Promise.resolve(brandMarkImage);
  if (typeof Image === 'undefined') return Promise.resolve(null);
  if (!brandMarkPromise) {
    brandMarkPromise = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        brandMarkImage = img;
        resolve(img);
      };
      img.onerror = () => {
        brandMarkPromise = null;
        resolve(null);
      };
      img.src = src;
    });
  }
  return brandMarkPromise;
}

export function drawRoundedRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

/**
 * Break `text` into lines no wider than `maxWidth` (word wrap), at most `maxLines` lines;
 * the last line gets an ellipsis when text is cut. `measure(str)` returns a width.
 */
export function wrapText(text, maxWidth, measure, maxLines = 3) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  let i = 0;
  for (; i < words.length; i++) {
    const next = cur ? `${cur} ${words[i]}` : words[i];
    if (measure(next) <= maxWidth || !cur) {
      cur = next;
    } else {
      lines.push(cur);
      cur = words[i];
      if (lines.length === maxLines) break;
    }
  }
  if (lines.length < maxLines && cur) {
    lines.push(cur);
    cur = '';
    i = words.length;
  }
  if (i < words.length || cur) {
    let last = lines[lines.length - 1] || '';
    while (last && measure(`${last}…`) > maxWidth) last = last.slice(0, -1);
    lines[lines.length - 1] = `${last.trimEnd()}…`;
  }
  return lines;
}

/** Convert canvas to PNG Blob. */
export function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to generate PNG blob'));
      }, 'image/png');
    } else {
      reject(new Error('Canvas toBlob not supported'));
    }
  });
}

/** Trigger a browser download of a Blob (no-op outside the DOM). */
export function downloadBlob(blob, filename) {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return false;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
  return true;
}

/**
 * Share a file + text through the Web Share API, falling back to a PNG download.
 * `nav` / `FileCtor` / `download` are injectable for tests.
 * @returns {Promise<{method:'web-share'|'cancelled'|'download'|'none', size:number}>}
 */
export async function shareOrDownloadBlob({
  blob,
  filename,
  title,
  text,
  forceDownload = false,
  mime = 'image/png',
  nav = typeof navigator !== 'undefined' ? navigator : null,
  FileCtor = typeof File !== 'undefined' ? File : null,
  download = downloadBlob
}) {
  if (!forceDownload && nav && typeof nav.share === 'function' && FileCtor) {
    const file = new FileCtor([blob], filename, { type: mime });
    if (!nav.canShare || nav.canShare({ files: [file] })) {
      try {
        await nav.share({ title, text, files: [file] });
        return { method: 'web-share', size: blob.size };
      } catch (err) {
        // User closed the share sheet: do not force a download on them
        if (err && err.name === 'AbortError') return { method: 'cancelled', size: blob.size };
        // Any other share failure falls through to the download
      }
    }
  }
  const ok = download(blob, filename);
  return { method: ok ? 'download' : 'none', size: blob.size };
}
