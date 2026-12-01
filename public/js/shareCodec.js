/**
 * Zero-Backend Share Codec for Static Hosting (Vercel / Netlify / GitHub Pages)
 * Compresses parcel payloads into URL hash fragments (#m=...) using native deflate-raw,
 * and provides an IndexedDB fallback (#local=...) for large MP3/MP4 files tested on the same device.
 */

function bytesToBase64Url(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str) {
  let b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function compressBytes(inputBytes) {
  if (typeof CompressionStream === 'undefined') {
    // Prefix 0 = uncompressed
    const out = new Uint8Array(inputBytes.length + 1);
    out[0] = 0;
    out.set(inputBytes, 1);
    return out;
  }
  const cs = new CompressionStream('deflate-raw');
  const writer = cs.writable.getWriter();
  writer.write(inputBytes);
  writer.close();
  const buf = await new Response(cs.readable).arrayBuffer();
  const compressed = new Uint8Array(buf);
  const out = new Uint8Array(compressed.length + 1);
  out[0] = 1; // Prefix 1 = deflate-raw
  out.set(compressed, 1);
  return out;
}

async function decompressBytes(prefixedBytes) {
  const flag = prefixedBytes[0];
  const body = prefixedBytes.subarray(1);
  if (flag === 0) return body;
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(body);
  writer.close();
  const buf = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(buf);
}

export async function encodePayloadToHash(payload) {
  const json = JSON.stringify(payload);
  const raw = new TextEncoder().encode(json);
  const packed = await compressBytes(raw);
  return `#m=${bytesToBase64Url(packed)}`;
}

export async function decodePayloadFromHash(hashStr) {
  const clean = (hashStr || '').replace(/^#m=/, '').trim();
  if (!clean) return null;
  const packed = base64UrlToBytes(clean);
  const raw = await decompressBytes(packed);
  const json = new TextDecoder().decode(raw);
  return JSON.parse(json);
}

/**
 * Re-compresses photo data URLs into compact JPEG/WebP thumbnails so 1-4 Polaroid photos
 * fit comfortably inside a shareable static URL (#m=...) on Vercel / Netlify!
 */
export function shrinkDataUrlForHash(dataUrl, maxDim = 380, quality = 0.68) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height / width) * maxDim);
          width = maxDim;
        } else {
          width = Math.round((width / height) * maxDim);
          height = maxDim;
        }
      }
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = reject;
    img.src = dataUrl;
  });
}

/* --- IndexedDB local fallback for huge MP3/MP4 files on static hosts --- */

const DB_NAME = 'jeeb_mail_local';
const STORE_NAME = 'shares';

function openLocalDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveLocalShare(payload) {
  const id = Math.random().toString(36).slice(2, 9);
  const db = await openLocalDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put({ ...payload, id }, id);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  return { id, url: `/#local=${id}`, isLocalOnly: true };
}

export async function loadLocalShare(id) {
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}
