import { getStore } from '@netlify/blobs';

export const config = {
  path: '/uploads/:fileId',
};

const MAX_RANGE_CHUNK = 4 * 1024 * 1024; // Keep responses safely under Netlify's 6MB cap

export default async (req, context) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const fileId = context.params?.fileId;
  if (!fileId || !/^[a-zA-Z0-9._-]{4,48}$/.test(fileId)) {
    return new Response('Invalid file ID', { status: 400 });
  }

  try {
    const store = getStore('jeeb-mail');
    const meta = await store.get(`media/${fileId}/meta`, { type: 'json' });
    if (!meta || !meta.totalSize) {
      return new Response('Not Found', { status: 404 });
    }

    const totalSize = Number(meta.totalSize);
    const mime = meta.mime || 'application/octet-stream';
    const partSizes = Array.isArray(meta.partSizes) ? meta.partSizes : [totalSize];

    const baseHeaders = {
      'Content-Type': mime,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'public, max-age=31536000, immutable',
    };

    if (req.method === 'HEAD') {
      return new Response(null, {
        status: 200,
        headers: {
          ...baseHeaders,
          'Content-Length': String(totalSize),
        },
      });
    }

    const rangeHeader = req.headers.get('range');
    let start = 0;
    let end = totalSize - 1;
    let isPartial = false;

    if (rangeHeader) {
      const m = rangeHeader.match(/bytes=(\d*)-(\d*)/);
      if (m) {
        start = m[1] ? parseInt(m[1], 10) : 0;
        end = m[2] ? parseInt(m[2], 10) : totalSize - 1;
        if (Number.isNaN(start) || Number.isNaN(end) || start >= totalSize || start > end) {
          return new Response(null, {
            status: 416,
            headers: { 'Content-Range': `bytes */${totalSize}` },
          });
        }
        end = Math.min(end, totalSize - 1, start + MAX_RANGE_CHUNK - 1);
        isPartial = true;
      }
    } else if (totalSize > MAX_RANGE_CHUNK) {
      // Serve first 4MB as 206 so player switches cleanly to Range requests
      end = MAX_RANGE_CHUNK - 1;
      isPartial = true;
    }

    const outLen = end - start + 1;
    const output = new Uint8Array(outLen);
    let writeOffset = 0;
    let partStart = 0;

    for (let i = 0; i < partSizes.length; i++) {
      const partLen = partSizes[i];
      const partEnd = partStart + partLen - 1;

      if (partEnd >= start && partStart <= end) {
        const buf = await store.get(`media/${fileId}/part-${i}`, { type: 'arrayBuffer' });
        if (!buf) {
          return new Response('Media chunk missing', { status: 404 });
        }
        const u8 = new Uint8Array(buf);
        const sliceStart = Math.max(0, start - partStart);
        const sliceEnd = Math.min(partLen, end - partStart + 1);
        const sub = u8.subarray(sliceStart, sliceEnd);
        output.set(sub, writeOffset);
        writeOffset += sub.byteLength;
      }

      partStart += partLen;
      if (partStart > end) break;
    }

    const headers = {
      ...baseHeaders,
      'Content-Length': String(outLen),
    };
    if (isPartial) {
      headers['Content-Range'] = `bytes ${start}-${end}/${totalSize}`;
    }

    return new Response(output, {
      status: isPartial ? 206 : 200,
      headers,
    });
  } catch (err) {
    return new Response(err?.message || 'Error loading media', { status: 500 });
  }
};
