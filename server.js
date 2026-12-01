'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3456;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const SHARES_DIR = path.join(DATA_DIR, 'shares');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

// Ensure data directories exist
fs.mkdirSync(SHARES_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.webm': 'video/webm',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

const DATA_URL_EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mp4',
};

const MAX_BODY_BYTES = 75 * 1024 * 1024; // 75 MB limit for mp3/mp4/photos

function generateId(length = 7) {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readRequestBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function saveDataUrl(dataUrl, prefix) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) {
    return null;
  }
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;

  const mime = match[1].toLowerCase().trim();
  const base64Data = match[2];
  const ext = DATA_URL_EXT[mime];
  if (!ext) {
    throw Object.assign(new Error(`Unsupported file type: ${mime}`), { statusCode: 400 });
  }

  const buffer = Buffer.from(base64Data, 'base64');
  const filename = `${prefix}.${ext}`;
  const filePath = path.join(UPLOADS_DIR, filename);
  fs.writeFileSync(filePath, buffer);
  return {
    url: `/uploads/${filename}`,
    mime,
    size: buffer.length,
  };
}

function serveFileWithRange(req, res, filePath, cacheControl = 'public, max-age=3600') {
  let stat;
  try {
    stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
  } catch {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const fileSize = stat.size;
  const range = req.headers.range;

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;

    if (Number.isNaN(start) || start >= fileSize || end >= fileSize || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
      res.end();
      return;
    }

    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': fileSize,
    'Accept-Ranges': 'bytes',
    'Cache-Control': cacheControl,
  });
  fs.createReadStream(filePath).pipe(res);
}

async function handleCreateShare(req, res) {
  try {
    const raw = await readRequestBody(req);
    let body;
    try {
      body = JSON.parse(raw.toString('utf8'));
    } catch {
      return sendJson(res, 400, { error: 'Invalid JSON payload' });
    }

    const validTypes = new Set(['song', 'note', 'photo', 'gift']);
    if (!body || !validTypes.has(body.type)) {
      return sendJson(res, 400, { error: 'Invalid mail type' });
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
      record.songTitle = typeof body.songTitle === 'string' ? body.songTitle.slice(0, 160).trim() : '';

      if (record.songMode === 'file' && typeof body.mediaUrl === 'string' && body.mediaUrl.startsWith('/uploads/')) {
        record.mediaUrl = body.mediaUrl;
        record.mediaMime = typeof body.mediaMime === 'string' ? body.mediaMime : 'audio/mpeg';
        record.mediaName = typeof body.mediaName === 'string' ? body.mediaName.slice(0, 140) : 'clip';
        record.clipStart = typeof body.clipStart === 'number' && body.clipStart >= 0 ? body.clipStart : 0;
        record.clipEnd = typeof body.clipEnd === 'number' && body.clipEnd > 0 ? body.clipEnd : null;
      } else if (record.songMode === 'file' && body.mediaDataUrl) {
        const saved = saveDataUrl(body.mediaDataUrl, `${id}-media`);
        if (!saved) {
          return sendJson(res, 400, { error: 'Invalid media file data' });
        }
        record.mediaUrl = saved.url;
        record.mediaMime = saved.mime;
        record.mediaName = typeof body.mediaName === 'string' ? body.mediaName.slice(0, 140) : 'clip';
        record.clipStart = typeof body.clipStart === 'number' && body.clipStart >= 0 ? body.clipStart : 0;
        record.clipEnd = typeof body.clipEnd === 'number' && body.clipEnd > 0 ? body.clipEnd : null;
      } else if (record.songMode === 'link' && !record.songUrl) {
        return sendJson(res, 400, { error: 'Please provide a song link or upload an MP3/MP4 file' });
      }
    }

    if (body.type === 'note') {
      record.title = typeof body.title === 'string' ? body.title.slice(0, 120) : '';
      record.text = typeof body.text === 'string' ? body.text.slice(0, 5000) : '';
      record.paperTheme = typeof body.paperTheme === 'string' ? body.paperTheme.slice(0, 30) : 'cream';
      record.hasDrawing = Boolean(body.drawingUrl || body.drawingDataUrl || (Array.isArray(body.drawingStrokes) && body.drawingStrokes.length));

      if (typeof body.drawingUrl === 'string' && body.drawingUrl.startsWith('/uploads/')) {
        record.drawingUrl = body.drawingUrl;
      } else if (body.drawingDataUrl) {
        const saved = saveDataUrl(body.drawingDataUrl, `${id}-drawing`);
        if (saved) {
          record.drawingUrl = saved.url;
        }
      } else if (Array.isArray(body.drawingStrokes) && body.drawingStrokes.length) {
        record.drawingStrokes = body.drawingStrokes;
      }
    }

    if (body.type === 'photo') {
      record.style = typeof body.style === 'string' ? body.style.slice(0, 40) : 'strip4';
      record.caption = typeof body.caption === 'string' ? body.caption.slice(0, 160) : '';
      record.stickerTheme = typeof body.stickerTheme === 'string' ? body.stickerTheme.slice(0, 30) : 'bunny';
      record.dateLabel = typeof body.dateLabel === 'string' ? body.dateLabel.slice(0, 40) : '';
      record.photos = [];

      if (!Array.isArray(body.photos) || body.photos.length === 0) {
        return sendJson(res, 400, { error: 'Please attach at least one photo' });
      }

      const maxPhotos = 4;
      for (let i = 0; i < Math.min(body.photos.length, maxPhotos); i++) {
        const entry = body.photos[i];
        if (typeof entry === 'string' && entry.startsWith('/uploads/')) {
          record.photos.push(entry);
        } else {
          const saved = saveDataUrl(entry, `${id}-photo-${i + 1}`);
          if (saved) {
            record.photos.push(saved.url);
          }
        }
      }

      if (record.photos.length === 0) {
        return sendJson(res, 400, { error: 'Could not process uploaded photos' });
      }
    }

    if (body.type === 'gift') {
      record.giftId = typeof body.giftId === 'string' ? body.giftId.slice(0, 40) : 'rose';
      record.message = typeof body.message === 'string' ? body.message.slice(0, 1000) : '';
      record.customTag = typeof body.customTag === 'string' ? body.customTag.slice(0, 80) : '';
    }

    const sharePath = path.join(SHARES_DIR, `${id}.json`);
    fs.writeFileSync(sharePath, JSON.stringify(record, null, 2), 'utf8');

    return sendJson(res, 201, {
      id,
      url: `/m/${id}`,
    });
  } catch (err) {
    const code = err.statusCode || 500;
    return sendJson(res, code, { error: err.message || 'Server error' });
  }
}

function handleGetShare(req, res, id) {
  if (!/^[a-zA-Z0-9_-]{4,24}$/.test(id)) {
    return sendJson(res, 400, { error: 'Invalid share ID' });
  }
  const sharePath = path.join(SHARES_DIR, `${id}.json`);
  if (!fs.existsSync(sharePath)) {
    return sendJson(res, 404, { error: 'Mail not found' });
  }
  try {
    const data = JSON.parse(fs.readFileSync(sharePath, 'utf8'));
    return sendJson(res, 200, data);
  } catch {
    return sendJson(res, 500, { error: 'Could not read mail' });
  }
}

async function handleChunkUpload(req, res, parsedUrl) {
  try {
    const fileId = parsedUrl.searchParams.get('fileId') || generateId(10);
    if (!/^[a-zA-Z0-9_-]{6,32}$/.test(fileId)) {
      return sendJson(res, 400, { error: 'Invalid fileId' });
    }
    const part = Math.max(0, parseInt(parsedUrl.searchParams.get('part') || '0', 10) || 0);
    const total = Math.max(1, parseInt(parsedUrl.searchParams.get('total') || '1', 10) || 1);
    const rawMime = (parsedUrl.searchParams.get('mime') || req.headers['content-type'] || 'application/octet-stream')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const mime = rawMime === 'audio/mp3' ? 'audio/mpeg' : rawMime === 'video/quicktime' ? 'video/mp4' : rawMime;

    const buf = await readRequestBody(req, 10 * 1024 * 1024);
    const targetPath = path.join(UPLOADS_DIR, fileId);
    if (part === 0) {
      fs.writeFileSync(targetPath, buf);
    } else {
      fs.appendFileSync(targetPath, buf);
    }
    if (part === total - 1) {
      fs.writeFileSync(path.join(UPLOADS_DIR, `${fileId}.meta.json`), JSON.stringify({ mime }));
    }
    return sendJson(res, 201, { fileId, part, total, url: `/uploads/${fileId}`, mime });
  } catch (err) {
    return sendJson(res, err.statusCode || 500, { error: err.message || 'Upload failed' });
  }
}

const server = http.createServer((req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(parsedUrl.pathname);

  // API routes
  if (pathname === '/api/health' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/upload' && req.method === 'POST') {
    return handleChunkUpload(req, res, parsedUrl);
  }

  if (pathname === '/api/shares' && req.method === 'POST') {
    return handleCreateShare(req, res);
  }

  const shareMatch = pathname.match(/^\/api\/shares\/([^/]+)$/);
  if (shareMatch && req.method === 'GET') {
    return handleGetShare(req, res, shareMatch[1]);
  }

  // Uploaded media files
  const uploadMatch = pathname.match(/^\/uploads\/([a-zA-Z0-9._-]+)$/);
  if (uploadMatch && (req.method === 'GET' || req.method === 'HEAD')) {
    const base = path.basename(uploadMatch[1]);
    const filePath = path.join(UPLOADS_DIR, base);
    const metaPath = path.join(UPLOADS_DIR, `${base}.meta.json`);
    if (fs.existsSync(metaPath) && !path.extname(base)) {
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        if (meta.mime) {
          MIME_TYPES[''] = meta.mime;
        }
      } catch {}
    }
    return serveFileWithRange(req, res, filePath, 'public, max-age=31536000, immutable');
  }

  // Share viewer routes -> serve index.html
  if (pathname === '/' || /^\/m\/[a-zA-Z0-9_-]+$/.test(pathname)) {
    return serveFileWithRange(req, res, path.join(PUBLIC_DIR, 'index.html'), 'no-cache');
  }

  // Static assets inside /public
  const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  const resolved = path.join(PUBLIC_DIR, safePath);
  if (resolved.startsWith(PUBLIC_DIR) && fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
    const isAsset = pathname.startsWith('/assets/');
    return serveFileWithRange(
      req,
      res,
      resolved,
      isAsset ? 'public, max-age=86400' : 'no-cache'
    );
  }

  // Fallback 404
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not Found');
});

server.listen(PORT, HOST, () => {
  console.log(`Jeeb Mail server running at http://localhost:${PORT}`);
});
