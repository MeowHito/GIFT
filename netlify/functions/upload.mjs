import { getStore } from '@netlify/blobs';
import crypto from 'node:crypto';

export const config = {
  path: '/api/upload',
};

const ALLOWED_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/wav',
  'audio/ogg',
  'audio/webm',
  'audio/aac',
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

function jsonRes(status, data) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function makeId(len = 10) {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += chars[bytes[i] % chars.length];
  return out;
}

export default async (req) => {
  if (req.method !== 'POST') {
    return jsonRes(405, { error: 'Method not allowed' });
  }

  try {
    const url = new URL(req.url);
    const rawFileId = url.searchParams.get('fileId') || makeId(10);
    if (!/^[a-zA-Z0-9_-]{6,32}$/.test(rawFileId)) {
      return jsonRes(400, { error: 'Invalid fileId' });
    }

    const part = Math.max(0, parseInt(url.searchParams.get('part') || '0', 10) || 0);
    const total = Math.max(1, Math.min(20, parseInt(url.searchParams.get('total') || '1', 10) || 1));
    const rawMime = (url.searchParams.get('mime') || req.headers.get('content-type') || 'application/octet-stream')
      .split(';')[0]
      .trim()
      .toLowerCase();

    const mime = rawMime === 'audio/mp3' ? 'audio/mpeg' : rawMime === 'video/quicktime' ? 'video/mp4' : rawMime;
    if (!ALLOWED_MIMES.has(rawMime) && !ALLOWED_MIMES.has(mime)) {
      return jsonRes(400, { error: `Unsupported file type: ${rawMime}` });
    }

    const arrayBuffer = await req.arrayBuffer();
    if (!arrayBuffer || arrayBuffer.byteLength === 0) {
      return jsonRes(400, { error: 'Empty upload chunk' });
    }
    if (arrayBuffer.byteLength > 4.8 * 1024 * 1024) {
      return jsonRes(413, { error: 'Chunk too large' });
    }

    const store = getStore('jeeb-mail');
    await store.set(`media/${rawFileId}/part-${part}`, arrayBuffer);

    // Update / create manifest when last chunk arrives (or pass partSizes from client)
    if (part === total - 1) {
      const partSizesParam = url.searchParams.get('partSizes');
      let partSizes = [];
      if (partSizesParam) {
        partSizes = partSizesParam.split(',').map((n) => parseInt(n, 10)).filter((n) => n > 0);
      }
      if (partSizes.length !== total) {
        // Fallback: single-part or compute sizes from stored blobs
        if (total === 1) {
          partSizes = [arrayBuffer.byteLength];
        } else {
          partSizes = [];
          for (let i = 0; i < total; i++) {
            const buf = await store.get(`media/${rawFileId}/part-${i}`, { type: 'arrayBuffer' });
            if (!buf) return jsonRes(400, { error: `Missing chunk ${i}` });
            partSizes.push(buf.byteLength);
          }
        }
      }
      const totalSize = partSizes.reduce((a, b) => a + b, 0);
      await store.setJSON(`media/${rawFileId}/meta`, {
        mime,
        totalParts: total,
        partSizes,
        totalSize,
        createdAt: new Date().toISOString(),
      });
    }

    return jsonRes(201, {
      fileId: rawFileId,
      part,
      total,
      url: `/uploads/${rawFileId}`,
      mime,
    });
  } catch (err) {
    return jsonRes(500, { error: err?.message || 'Upload failed' });
  }
};
