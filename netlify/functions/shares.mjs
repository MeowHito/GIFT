import { getStore } from '@netlify/blobs';
import crypto from 'node:crypto';

export const config = {
  path: ['/api/shares', '/api/shares/:id'],
};

const VALID_TYPES = new Set(['song', 'note', 'photo', 'gift']);

function jsonRes(status, data) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function generateId(length = 7) {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export default async (req, context) => {
  const store = getStore('jeeb-mail');

  // GET /api/shares/:id
  if (req.method === 'GET') {
    const id = context.params?.id;
    if (!id || !/^[a-zA-Z0-9_-]{4,24}$/.test(id)) {
      return jsonRes(400, { error: 'Invalid share ID' });
    }
    try {
      const data = await store.get(`shares/${id}`, { type: 'json' });
      if (!data) {
        return jsonRes(404, { error: 'Mail not found' });
      }
      return jsonRes(200, data);
    } catch {
      return jsonRes(500, { error: 'Could not read mail' });
    }
  }

  // POST /api/shares
  if (req.method === 'POST') {
    let body;
    try {
      body = await req.json();
    } catch {
      return jsonRes(400, { error: 'Invalid JSON payload' });
    }

    if (!body || !VALID_TYPES.has(body.type)) {
      return jsonRes(400, { error: 'Invalid mail type' });
    }

    const id = generateId(7);
    const record = {
      id,
      type: body.type,
      createdAt: new Date().toISOString(),
      sender: typeof body.sender === 'string' ? body.sender.slice(0, 80).trim() : '',
      recipient: typeof body.recipient === 'string' ? body.recipient.slice(0, 80).trim() : '',
    };

    if (body.type === 'song') {
      record.message = typeof body.message === 'string' ? body.message.slice(0, 1000) : '';
      record.songMode = body.songMode === 'file' ? 'file' : 'link';
      record.songUrl = typeof body.songUrl === 'string' ? body.songUrl.slice(0, 2000).trim() : '';

      if (record.songMode === 'file') {
        if (typeof body.mediaUrl === 'string' && body.mediaUrl.startsWith('/uploads/')) {
          record.mediaUrl = body.mediaUrl;
          record.mediaMime = typeof body.mediaMime === 'string' ? body.mediaMime : 'audio/mpeg';
          record.mediaName = typeof body.mediaName === 'string' ? body.mediaName.slice(0, 140) : 'clip';
          record.clipStart = typeof body.clipStart === 'number' && body.clipStart >= 0 ? body.clipStart : 0;
          record.clipEnd = typeof body.clipEnd === 'number' && body.clipEnd > 0 ? body.clipEnd : null;
        } else {
          return jsonRes(400, { error: 'Missing uploaded audio/video URL' });
        }
      } else if (!record.songUrl) {
        return jsonRes(400, { error: 'Please provide a song link' });
      }
    }

    if (body.type === 'note') {
      record.title = typeof body.title === 'string' ? body.title.slice(0, 120) : '';
      record.text = typeof body.text === 'string' ? body.text.slice(0, 5000) : '';
      record.paperTheme = typeof body.paperTheme === 'string' ? body.paperTheme.slice(0, 30) : 'cream';
      if (typeof body.drawingUrl === 'string' && body.drawingUrl.startsWith('/uploads/')) {
        record.drawingUrl = body.drawingUrl;
        record.hasDrawing = true;
      } else if (Array.isArray(body.drawingStrokes) && body.drawingStrokes.length > 0) {
        record.drawingStrokes = body.drawingStrokes;
        record.hasDrawing = true;
      } else {
        record.hasDrawing = false;
      }
    }

    if (body.type === 'photo') {
      record.style = typeof body.style === 'string' ? body.style.slice(0, 40) : 'strip4';
      record.caption = typeof body.caption === 'string' ? body.caption.slice(0, 160) : '';
      record.stickerTheme = typeof body.stickerTheme === 'string' ? body.stickerTheme.slice(0, 30) : 'bunny';
      record.dateLabel = typeof body.dateLabel === 'string' ? body.dateLabel.slice(0, 40) : '';
      record.photos = Array.isArray(body.photos)
        ? body.photos.filter((u) => typeof u === 'string' && u.startsWith('/uploads/')).slice(0, 4)
        : [];
      if (record.photos.length === 0) {
        return jsonRes(400, { error: 'Please attach at least one photo' });
      }
    }

    if (body.type === 'gift') {
      record.giftId = typeof body.giftId === 'string' ? body.giftId.slice(0, 40) : 'rose';
      record.message = typeof body.message === 'string' ? body.message.slice(0, 1000) : '';
    }

    try {
      await store.setJSON(`shares/${id}`, record);
      return jsonRes(201, { id, url: `/m/${id}` });
    } catch (err) {
      return jsonRes(500, { error: err?.message || 'Could not save mail' });
    }
  }

  return jsonRes(405, { error: 'Method Not Allowed' });
};
