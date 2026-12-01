import { CuteDrawingCanvas } from './drawingCanvas.js';
import { parseSongLink } from './songParser.js';
import {
  POLAROID_STYLES,
  STICKER_THEMES,
  getStyleConfig,
  loadImage,
  drawPolaroidFrame,
  generatePolaroidGifBlob,
  generatePolaroidPngBlob,
} from './polaroidEngine.js';
import { GIFTS, getGiftById, spawnParticles } from './gifts.js';
import {
  encodePayloadToHash,
  decodePayloadFromHash,
  shrinkDataUrlForHash,
  saveLocalShare,
  loadLocalShare,
} from './shareCodec.js';

const appEl = document.getElementById('app');
const topBarEl = document.getElementById('topBar');
const backBtn = document.getElementById('backBtn');
const backBtnLabel = document.getElementById('backBtnLabel');
const particleLayer = document.getElementById('particleLayer');
const shareModal = document.getElementById('shareModal');
const closeShareModalBtn = document.getElementById('closeShareModal');
const shareLinkInput = document.getElementById('shareLinkInput');
const copyShareBtn = document.getElementById('copyShareBtn');
const nativeShareBtn = document.getElementById('nativeShareBtn');
const previewShareBtn = document.getElementById('previewShareBtn');
const toastEl = document.getElementById('toast');

let toastTimer = null;
let activeCleanup = null;

// Preload parcel open image so opening transition is instantaneous
const preloadOpen = new Image();
preloadOpen.src = '/assets/parcel-open.png';

/* ==========================================================================
   Utility Helpers
   ========================================================================== */

function showToast(msg, duration = 2600) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.add('hidden');
  }, duration);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function setTopBar(visible, label = 'กลับ', onBack = null) {
  if (!visible) {
    topBarEl.classList.add('hidden');
    backBtn.onclick = null;
    return;
  }
  topBarEl.classList.remove('hidden');
  backBtnLabel.textContent = label;
  backBtn.onclick = onBack;
}

function runCleanup() {
  if (typeof activeCleanup === 'function') {
    try {
      activeCleanup();
    } catch {}
    activeCleanup = null;
  }
}

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/**
 * Downscales large phone camera photos cleanly to <=1200px JPEG for crisp Polaroids & fast sharing
 */
function compressImageFile(file, maxDim = 1200, quality = 0.88) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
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
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function dataUrlToBlob(dataUrl) {
  const [header, b64] = dataUrl.split(',');
  const mime = (header.match(/data:([^;]+)/) || ['', 'application/octet-stream'])[1];
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function randomFileId(len = 10) {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const buf = new Uint8Array(len);
  crypto.getRandomValues(buf);
  let out = '';
  for (let i = 0; i < len; i++) out += chars[buf[i] % chars.length];
  return out;
}

/**
 * Uploads any Blob/File in 2.8MB binary chunks to /api/upload (works on Netlify Blobs & local Node server!)
 * Returns { url, mime } on success, or null if backend /api/upload is unavailable (pure static host).
 */
async function uploadBinaryFile(blob, mimeOverride = '', onProgress = null) {
  const CHUNK_SIZE = Math.floor(2.8 * 1024 * 1024);
  const mime = (mimeOverride || blob.type || 'application/octet-stream').split(';')[0].trim();
  const total = Math.max(1, Math.ceil(blob.size / CHUNK_SIZE));
  const fileId = randomFileId(10);

  const partSizes = [];
  for (let i = 0; i < total; i++) {
    const start = i * CHUNK_SIZE;
    const end = Math.min(blob.size, start + CHUNK_SIZE);
    partSizes.push(end - start);
  }

  let lastResult = null;
  for (let i = 0; i < total; i++) {
    const start = i * CHUNK_SIZE;
    const end = Math.min(blob.size, start + CHUNK_SIZE);
    const chunk = blob.slice(start, end);
    const params = new URLSearchParams({
      fileId,
      part: String(i),
      total: String(total),
      mime,
      partSizes: partSizes.join(','),
    });

    const res = await fetch(`/api/upload?${params.toString()}`, {
      method: 'POST',
      headers: { 'Content-Type': mime },
      body: chunk,
    });

    const contentType = res.headers.get('content-type') || '';
    if (res.status === 404 || res.status === 405 || !contentType.includes('application/json')) {
      return null; // Pure static host without backend functions
    }

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'อัปโหลดไฟล์ไม่สำเร็จ');
    }
    lastResult = data;
    if (onProgress) onProgress(Math.round(((i + 1) / total) * 100));
  }

  return lastResult;
}

async function createSharePayload(payload, onStatus = null) {
  // 1. Pre-upload binary media via /api/upload (Netlify Blobs / Node server) for short universal /m/:id links
  let backendAvailable = true;
  const serverPayload = { ...payload };

  try {
    if (payload.type === 'song' && payload.songMode === 'file' && payload.mediaFile) {
      if (onStatus) onStatus('กำลังอัปโหลดไฟล์เพลง/คลิป... 0%');
      const uploaded = await uploadBinaryFile(payload.mediaFile, payload.mediaMime, (pct) => {
        if (onStatus) onStatus(`กำลังอัปโหลดไฟล์เพลง/คลิป... ${pct}%`);
      });
      if (!uploaded) {
        backendAvailable = false;
      } else {
        serverPayload.mediaUrl = uploaded.url;
        serverPayload.mediaMime = uploaded.mime;
        delete serverPayload.mediaFile;
        delete serverPayload.mediaDataUrl;
      }
    }

    if (backendAvailable && payload.type === 'note' && payload.drawingDataUrl) {
      if (onStatus) onStatus('กำลังอัปโหลดรูปวาด... 🎨');
      const uploaded = await uploadBinaryFile(dataUrlToBlob(payload.drawingDataUrl), 'image/png');
      if (!uploaded) {
        backendAvailable = false;
      } else {
        serverPayload.drawingUrl = uploaded.url;
        delete serverPayload.drawingDataUrl;
      }
    }

    if (backendAvailable && payload.type === 'photo' && Array.isArray(payload.photos)) {
      const uploadedUrls = [];
      for (let i = 0; i < payload.photos.length; i++) {
        if (onStatus) onStatus(`กำลังอัปโหลดรูปที่ ${i + 1}/${payload.photos.length}... 📸`);
        const uploaded = await uploadBinaryFile(dataUrlToBlob(payload.photos[i]), 'image/jpeg');
        if (!uploaded) {
          backendAvailable = false;
          break;
        }
        uploadedUrls.push(uploaded.url);
      }
      if (backendAvailable) {
        serverPayload.photos = uploadedUrls;
      }
    }

    if (backendAvailable) {
      if (onStatus) onStatus('กำลังสร้างลิ้งค์พัสดุ... 🎀');
      const res = await fetch('/api/shares', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(serverPayload),
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        return await res.json();
      }
      if (res.status !== 404 && res.status !== 405 && contentType.includes('application/json')) {
        const errData = await res.json();
        throw new Error(errData.error || 'ไม่สามารถสร้างลิ้งค์ได้');
      }
    }
  } catch (err) {
    if (err && err.message && !String(err.message).includes('fetch') && !String(err.message).includes('JSON')) {
      throw err;
    }
  }

  // 2. Zero-Backend Static Fallback (only when hosted on pure static hosts without Netlify Functions)
  const staticRecord = { ...payload, id: Math.random().toString(36).slice(2, 8) };
  delete staticRecord.mediaFile;

  if (staticRecord.type === 'note' && staticRecord.drawingStrokes) {
    delete staticRecord.drawingDataUrl;
  }

  if (staticRecord.type === 'photo' && Array.isArray(staticRecord.photos)) {
    const count = staticRecord.photos.length;
    const maxDim = count >= 3 ? 320 : 420;
    const quality = count >= 3 ? 0.62 : 0.72;
    staticRecord.photos = await Promise.all(
      staticRecord.photos.map((p) => shrinkDataUrlForHash(p, maxDim, quality))
    );
  }

  if (staticRecord.type === 'song' && staticRecord.songMode === 'file') {
    throw new Error('ระบบอัปโหลดไฟล์ MP3/MP4 ยังไม่พร้อมบนโฮสต์นี้ ลองรอ Netlify deploy เสร็จแล้วรีเฟรช หรือใช้ลิ้งค์ YouTube/Spotify แทนก่อนนะ 🎵');
  }

  const hash = await encodePayloadToHash(staticRecord);
  return { id: staticRecord.id, url: `/${hash}` };
}

function openShareModal(sharePath, notice = '') {
  const fullUrl = `${window.location.origin}${sharePath}`;
  shareLinkInput.value = fullUrl;
  previewShareBtn.href = sharePath;
  previewShareBtn.onclick = (e) => {
    if (sharePath.startsWith('/#')) {
      e.preventDefault();
      shareModal.classList.add('hidden');
      window.location.hash = sharePath.slice(1);
      init();
    }
  };
  const subEl = shareModal.querySelector('.modal-sub');
  if (subEl) {
    subEl.textContent = notice || 'ส่งลิ้งค์นี้ให้คนพิเศษ พอเขาแตะเปิดกล่อง พัสดุจะสั่นแล้วเปิดเซอร์ไพรส์ออกมาเลย!';
  }
  shareModal.classList.remove('hidden');

  if (navigator.share) {
    nativeShareBtn.classList.remove('hidden');
    nativeShareBtn.onclick = async () => {
      try {
        await navigator.share({
          title: "You've got mail ♡",
          text: 'มีพัสดุเล็กๆ ส่งมาให้เธอลองเปิดดูนะ ♡',
          url: fullUrl,
        });
      } catch {}
    };
  } else {
    nativeShareBtn.classList.add('hidden');
  }
}

closeShareModalBtn.onclick = () => shareModal.classList.add('hidden');
shareModal.addEventListener('click', (e) => {
  if (e.target === shareModal) shareModal.classList.add('hidden');
});

copyShareBtn.onclick = async () => {
  const text = shareLinkInput.value;
  try {
    await navigator.clipboard.writeText(text);
    showToast('คัดลอกลิ้งค์เรียบร้อยแล้ว ♡');
  } catch {
    shareLinkInput.select();
    document.execCommand('copy');
    showToast('คัดลอกลิ้งค์เรียบร้อยแล้ว ♡');
  }
};

/* ==========================================================================
   1. LANDING PARCEL UNBOXING SCREEN (Both Creator & Recipient!)
   ========================================================================== */

function renderParcelLanding({ recipientData = null, onOpened }) {
  runCleanup();
  setTopBar(false);

  const toText = recipientData?.recipient
    ? `<div class="mail-sub-recipient">ถึง ${escapeHtml(recipientData.recipient)} ♡</div>`
    : '';

  appEl.innerHTML = `
    <section class="parcel-screen view-enter">
      <h1 class="mail-headline">You've got mail</h1>
      ${toText}
      <button id="parcelBtn" class="parcel-stage" type="button" aria-label="แตะเพื่อเปิดกล่องพัสดุ">
        <div class="parcel-shadow"></div>
        <img id="parcelImg" src="/assets/parcel-closed.png" alt="กล่องพัสดุน่ารัก" class="parcel-img art-blend is-idle" />
      </button>
      <p id="tapHint" class="tap-hint">tap to open</p>
    </section>
  `;

  const parcelBtn = document.getElementById('parcelBtn');
  const parcelImg = document.getElementById('parcelImg');
  const tapHint = document.getElementById('tapHint');

  let opened = false;
  parcelBtn.addEventListener('click', () => {
    if (opened) return;
    opened = true;
    parcelBtn.disabled = true;

    // 1. Shake vigorously
    parcelImg.classList.remove('is-idle');
    parcelImg.classList.add('is-shaking');
    tapHint.classList.add('fade-out');

    // 2. Pop open + particle burst
    setTimeout(() => {
      parcelImg.classList.remove('is-shaking');
      parcelImg.src = '/assets/parcel-open.png';
      parcelImg.classList.add('is-opened');

      const particles = recipientData?.type === 'gift'
        ? getGiftById(recipientData.giftId).particles
        : ['🩷', '✨', '💌', '🌸', '💕'];
      spawnParticles(particleLayer, particles, 26);

      // 3. Transition into menu or recipient surprise
      setTimeout(() => {
        onOpened();
      }, 760);
    }, 560);
  });
}

/* ==========================================================================
   2. CREATOR MENU (4 Cute Illustrated Options: Song, Note, Photo, Gift)
   ========================================================================== */

function renderCreatorMenu() {
  runCleanup();
  setTopBar(true, 'หน้ากล่อง', () => {
    renderParcelLanding({ onOpened: renderCreatorMenu });
  });

  appEl.innerHTML = `
    <section class="menu-screen view-enter">
      <div class="menu-header">
        <span class="menu-badge">♡ เลือกของที่จะใส่ในกล่องพัสดุ</span>
        <h2 class="menu-title">วันนี้ส่งอะไรไปจีบดีนะ?</h2>
        <p class="menu-sub">เลือก 1 อย่างแล้วห่อเป็นลิ้งค์น่ารักๆ ส่งให้คนพิเศษได้เลย</p>
      </div>

      <div class="menu-grid">
        <button class="menu-card" type="button" data-route="song">
          <div class="menu-card-art">
            <img src="/assets/icon-song.png" alt="Song" class="art-blend" />
          </div>
          <span class="menu-card-label">Song</span>
          <span class="menu-card-hint">ส่งเพลงแทนใจ / คลิปท่อนโปรด</span>
        </button>

        <button class="menu-card" type="button" data-route="note">
          <div class="menu-card-art">
            <img src="/assets/icon-note.png" alt="Note" class="art-blend" />
          </div>
          <span class="menu-card-label">Note</span>
          <span class="menu-card-hint">เขียนข้อความ + วาดรูปน่ารักๆ</span>
        </button>

        <button class="menu-card" type="button" data-route="photo">
          <div class="menu-card-art">
            <img src="/assets/icon-photo.png" alt="Photo" class="art-blend" />
          </div>
          <span class="menu-card-label">Photo</span>
          <span class="menu-card-hint">กรอบโพลาลอยด์ + GIF ขยับได้</span>
        </button>

        <button class="menu-card" type="button" data-route="gift">
          <div class="menu-card-art">
            <img src="/assets/icon-gift.png" alt="Gift" class="art-blend" />
          </div>
          <span class="menu-card-label">Gift</span>
          <span class="menu-card-hint">ของขวัญแทนความรู้สึก</span>
        </button>
      </div>
    </section>
  `;

  appEl.querySelectorAll('.menu-card').forEach((card) => {
    card.addEventListener('click', () => {
      const route = card.dataset.route;
      if (route === 'song') renderSongComposer();
      if (route === 'note') renderNoteComposer();
      if (route === 'photo') renderPhotoComposer();
      if (route === 'gift') renderGiftComposer();
    });
  });
}

/* ==========================================================================
   3A. SONG COMPOSER
   ========================================================================== */

function renderSongComposer() {
  runCleanup();
  setTopBar(true, 'เลือกเมนู', renderCreatorMenu);

  let songMode = 'link'; // 'link' | 'file'
  let mediaFile = null;
  let mediaPreviewUrl = null;
  let mediaMime = '';
  let mediaName = '';

  activeCleanup = () => {
    if (mediaPreviewUrl) URL.revokeObjectURL(mediaPreviewUrl);
  };

  appEl.innerHTML = `
    <section class="studio-shell view-enter">
      <div class="studio-head">
        <div class="studio-head-icon">
          <img src="/assets/icon-song.png" alt="Song" class="art-blend" />
        </div>
        <div>
          <h2 class="studio-title">ส่งเพลงแทนใจ (Song)</h2>
          <p class="studio-sub">วางลิ้งค์ YouTube, Spotify, Apple Music หรือแนบไฟล์ MP3/MP4 ท่อนโปรด</p>
        </div>
      </div>

      <div class="seg-tabs" role="tablist">
        <button type="button" class="seg-tab active" data-mode="link">🔗 ใส่ลิ้งค์เพลง</button>
        <button type="button" class="seg-tab" data-mode="file">🎵 แนบไฟล์ MP3 / MP4</button>
      </div>

      <!-- Link Mode -->
      <div id="songLinkPane" class="field-group">
        <label class="field-label" for="songUrlInput">ลิ้งค์เพลง (YouTube / Spotify / Apple Music / อื่นๆ)</label>
        <input id="songUrlInput" class="cute-input" type="url" placeholder="วางลิ้งค์เพลงที่นี่ เช่น https://open.spotify.com/track/..." />
        <div id="songLinkPreview" class="song-preview-box hidden"></div>
      </div>

      <!-- File Mode -->
      <div id="songFilePane" class="field-group hidden">
        <label class="field-label">อัปโหลดไฟล์ MP3 หรือ MP4 (เลือกตัดเฉพาะท่อนโปรดได้ด้วยนะ)</label>
        <div id="mediaDropzone" class="upload-dropzone">
          <div class="upload-dropzone-icon">🎧</div>
          <div class="upload-dropzone-title" id="mediaDropTitle">แตะเพื่อเลือกไฟล์ MP3 / MP4</div>
          <div class="upload-dropzone-sub">รองรับ .mp3, .mp4, .m4a, .wav สูงสุด 45MB</div>
          <input id="mediaFileInput" type="file" accept="audio/mpeg,audio/mp4,audio/wav,audio/ogg,video/mp4,video/webm,.mp3,.mp4,.m4a" class="hidden" />
        </div>
        <div id="mediaFilePreview" class="song-preview-box hidden"></div>
      </div>

      <div class="field-group">
        <label class="field-label" for="songMessage">ข้อความถึงคนพิเศษ (จะแสดงอยู่ด้านบนเพลง)</label>
        <textarea id="songMessage" class="cute-textarea" placeholder="ฟังเพลงนี้ทีไร คิดถึงเธอทุกทีเลย... ♡"></textarea>
      </div>

      <div class="two-col field-group">
        <div>
          <label class="field-label" for="songRecipient">ถึง (ไม่บังคับ)</label>
          <input id="songRecipient" class="cute-input" type="text" placeholder="ชื่อคนพิเศษ" maxlength="60" />
        </div>
        <div>
          <label class="field-label" for="songSender">จาก (ไม่บังคับ)</label>
          <input id="songSender" class="cute-input" type="text" placeholder="ชื่อเรา" maxlength="60" />
        </div>
      </div>

      <button id="shareSongBtn" type="button" class="btn-primary">
        <span>ห่อกล่องและสร้างลิ้งค์แชร์ ♡</span>
      </button>
    </section>
  `;

  const tabs = appEl.querySelectorAll('.seg-tab');
  const linkPane = document.getElementById('songLinkPane');
  const filePane = document.getElementById('songFilePane');
  const urlInput = document.getElementById('songUrlInput');
  const linkPreview = document.getElementById('songLinkPreview');
  const mediaDropzone = document.getElementById('mediaDropzone');
  const mediaFileInput = document.getElementById('mediaFileInput');
  const mediaDropTitle = document.getElementById('mediaDropTitle');
  const mediaFilePreview = document.getElementById('mediaFilePreview');
  const shareSongBtn = document.getElementById('shareSongBtn');

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      tabs.forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      songMode = tab.dataset.mode;
      linkPane.classList.toggle('hidden', songMode !== 'link');
      filePane.classList.toggle('hidden', songMode !== 'file');
    });
  });

  // Live song link preview
  let previewDebounce = null;
  urlInput.addEventListener('input', () => {
    clearTimeout(previewDebounce);
    previewDebounce = setTimeout(() => {
      const val = urlInput.value.trim();
      if (!val) {
        linkPreview.classList.add('hidden');
        linkPreview.innerHTML = '';
        return;
      }
      const parsed = parseSongLink(val);
      linkPreview.classList.remove('hidden');
      if (parsed.provider === 'youtube') {
        linkPreview.innerHTML = `
          <iframe class="song-embed-frame song-embed-yt" src="${escapeHtml(parsed.previewEmbedUrl)}" allow="autoplay; encrypted-media" allowfullscreen></iframe>
        `;
      } else if (parsed.provider === 'spotify') {
        linkPreview.innerHTML = `
          <iframe class="song-embed-frame" style="height:${parsed.height}px" src="${escapeHtml(parsed.previewEmbedUrl)}" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"></iframe>
        `;
      } else if (parsed.provider === 'apple') {
        linkPreview.innerHTML = `
          <iframe class="song-embed-frame" style="height:${parsed.height}px" allow="autoplay *; encrypted-media *;" src="${escapeHtml(parsed.previewEmbedUrl)}"></iframe>
        `;
      } else if (parsed.provider === 'audio') {
        linkPreview.innerHTML = `<audio controls src="${escapeHtml(parsed.embedUrl)}" style="width:100%"></audio>`;
      } else if (parsed.provider === 'video') {
        linkPreview.innerHTML = `<video controls src="${escapeHtml(parsed.embedUrl)}" style="width:100%;max-height:220px;border-radius:10px"></video>`;
      } else {
        linkPreview.innerHTML = `<div style="font-size:0.84rem;color:var(--ink-soft)">✨ พร้อมแนบลิ้งค์จาก <strong>${escapeHtml(parsed.label || 'ลิงก์เพลง')}</strong></div>`;
      }
    }, 350);
  });

  // File upload handler
  mediaDropzone.addEventListener('click', () => mediaFileInput.click());
  mediaDropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    mediaDropzone.classList.add('drag-over');
  });
  mediaDropzone.addEventListener('dragleave', () => mediaDropzone.classList.remove('drag-over'));
  mediaDropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    mediaDropzone.classList.remove('drag-over');
    if (e.dataTransfer.files?.[0]) handleMediaFile(e.dataTransfer.files[0]);
  });
  mediaFileInput.addEventListener('change', () => {
    if (mediaFileInput.files?.[0]) handleMediaFile(mediaFileInput.files[0]);
  });

  async function handleMediaFile(file) {
    if (file.size > 35 * 1024 * 1024) {
      showToast('ไฟล์ใหญ่เกิน 35MB น้า ลองตัดให้สั้นลงอีกนิดนะ');
      return;
    }
    try {
      if (mediaPreviewUrl) URL.revokeObjectURL(mediaPreviewUrl);
      mediaFile = file;
      mediaPreviewUrl = URL.createObjectURL(file);
      mediaMime = file.type || (file.name.toLowerCase().endsWith('.mp4') ? 'video/mp4' : 'audio/mpeg');
      mediaName = file.name;
      mediaDropTitle.textContent = `เลือกแล้ว: ${file.name}`;

      const isVideo = mediaMime.startsWith('video/');
      mediaFilePreview.classList.remove('hidden');
      mediaFilePreview.innerHTML = `
        ${isVideo
          ? `<video id="composerMediaEl" controls playsinline src="${mediaPreviewUrl}" class="custom-video-player"></video>`
          : `<audio id="composerMediaEl" controls src="${mediaPreviewUrl}" style="width:100%"></audio>`
        }
        <div class="clip-trim-row">
          <div>
            <label class="field-label" for="clipStartInput" style="font-size:0.76rem">เริ่มท่อนที่ (วินาที)</label>
            <input id="clipStartInput" class="cute-input" type="number" min="0" step="1" value="0" style="padding:8px 10px;font-size:0.86rem" />
          </div>
          <div>
            <label class="field-label" for="clipEndInput" style="font-size:0.76rem">จบที่ (วินาที / เว้นว่าง=จบเพลง)</label>
            <input id="clipEndInput" class="cute-input" type="number" min="0" step="1" placeholder="เล่นจนจบ" style="padding:8px 10px;font-size:0.86rem" />
          </div>
        </div>
      `;
    } catch {
      showToast('ไม่สามารถอ่านไฟล์นี้ได้ ลองเลือกไฟล์ใหม่นะ');
      mediaDropTitle.textContent = 'แตะเพื่อเลือกไฟล์ MP3 / MP4';
    }
  }

  shareSongBtn.addEventListener('click', async () => {
    const message = document.getElementById('songMessage').value.trim();
    const sender = document.getElementById('songSender').value.trim();
    const recipient = document.getElementById('songRecipient').value.trim();

    if (songMode === 'link' && !urlInput.value.trim()) {
      showToast('อย่าลืมใส่ลิ้งค์เพลงก่อนนะ 🎵');
      urlInput.focus();
      return;
    }
    if (songMode === 'file' && !mediaFile) {
      showToast('อย่าลืมเลือกไฟล์ MP3 หรือ MP4 ก่อนนะ 🎧');
      return;
    }

    const clipStartEl = document.getElementById('clipStartInput');
    const clipEndEl = document.getElementById('clipEndInput');
    const clipStart = clipStartEl ? Math.max(0, Number(clipStartEl.value) || 0) : 0;
    const clipEndRaw = clipEndEl && clipEndEl.value !== '' ? Number(clipEndEl.value) : null;
    const clipEnd = clipEndRaw && clipEndRaw > clipStart ? clipEndRaw : null;

    shareSongBtn.disabled = true;
    shareSongBtn.innerHTML = '<span>กำลังห่อพัสดุ... 🎀</span>';
    try {
      const res = await createSharePayload({
        type: 'song',
        songMode,
        songUrl: urlInput.value.trim(),
        mediaFile: songMode === 'file' ? mediaFile : null,
        mediaMime,
        mediaName,
        clipStart,
        clipEnd,
        message,
        sender,
        recipient,
      }, (statusText) => {
        shareSongBtn.innerHTML = `<span>${escapeHtml(statusText)}</span>`;
      });
      openShareModal(res.url, res.notice || '');
    } catch (err) {
      showToast(err.message);
    } finally {
      shareSongBtn.disabled = false;
      shareSongBtn.innerHTML = '<span>ห่อกล่องและสร้างลิ้งค์แชร์ ♡</span>';
    }
  });
}

/* ==========================================================================
   3B. NOTE COMPOSER (with iPad / Mobile Touch & Pencil Drawing Canvas)
   ========================================================================== */

function renderNoteComposer() {
  runCleanup();
  setTopBar(true, 'เลือกเมนู', renderCreatorMenu);

  let paperTheme = 'cream';
  let drawingPad = null;

  const swatches = [
    { color: '#5D4037', name: 'โกโก้' },
    { color: '#EE6C96', name: 'ชมพูเข้ม' },
    { color: '#F6A5C0', name: 'ชมพูอ่อน' },
    { color: '#E57373', name: 'แดงกุหลาบ' },
    { color: '#F2B866', name: 'เหลืองเนย' },
    { color: '#81C784', name: 'เขียวมิ้นท์' },
    { color: '#7BB6E6', name: 'ฟ้าพาสเทล' },
    { color: '#B39DDB', name: 'ม่วงลาเวนเดอร์' },
  ];

  appEl.innerHTML = `
    <section class="studio-shell view-enter">
      <div class="studio-head">
        <div class="studio-head-icon">
          <img src="/assets/icon-note.png" alt="Note" class="art-blend" />
        </div>
        <div>
          <h2 class="studio-title">เขียนโน้ต & วาดรูป (Note)</h2>
          <p class="studio-sub">เขียนความในใจ พร้อมวาดรูปน่ารักๆ รองรับทั้งมือถือและ iPad Apple Pencil</p>
        </div>
      </div>

      <div class="field-group">
        <label class="field-label">เลือกโทนสีกระดาษ</label>
        <div class="paper-theme-row">
          <button type="button" class="paper-chip active" data-paper="cream">ครีมอุ่น 🧈</button>
          <button type="button" class="paper-chip" data-paper="pink">ชมพูนม 🍓</button>
          <button type="button" class="paper-chip" data-paper="mint">มิ้นท์อ่อน 🌿</button>
        </div>
      </div>

      <div id="notePaperBox" class="lined-note-paper paper-cream field-group">
        <input id="noteTitleInput" class="cute-input" type="text" placeholder="หัวข้อโน้ต เช่น ถึงคนน่ารักของฉัน ♡" style="margin-bottom:10px;background:rgba(255,255,255,0.72)" maxlength="100" />
        <textarea id="noteTextInput" class="lined-textarea" placeholder="เขียนความในใจตรงนี้ได้เลย..."></textarea>
      </div>

      <!-- Drawing Studio -->
      <div class="draw-panel field-group">
        <div class="draw-header">
          <span class="field-label" style="margin:0">🎨 วาดรูปแนบไปในกระดาษ (ไม่บังคับ)</span>
          <span class="draw-badge">รองรับ iPad / Mobile</span>
        </div>

        <div class="draw-toolbar">
          <div class="swatch-row" id="swatchRow">
            ${swatches.map((s, idx) => `
              <button type="button" class="color-swatch ${idx === 0 ? 'active' : ''}" data-color="${s.color}" title="${s.name}" style="background:${s.color}"></button>
            `).join('')}
          </div>
          <div class="tool-btn-row">
            <button type="button" id="eraserBtn" class="mini-tool-btn">ยางลบ</button>
            <button type="button" id="undoBtn" class="mini-tool-btn">↶ ย้อน</button>
            <button type="button" id="redoBtn" class="mini-tool-btn">↷ ทำซ้ำ</button>
            <button type="button" id="clearCanvasBtn" class="mini-tool-btn">ล้าง</button>
          </div>
        </div>

        <div class="size-row">
          <span>ขนาดเส้น</span>
          <input id="brushSizeSlider" type="range" min="2" max="18" value="5" class="size-slider" />
          <span id="brushSizeVal">5px</span>
        </div>

        <div class="canvas-frame">
          <canvas id="noteDrawingCanvas" class="drawing-canvas"></canvas>
        </div>
        <div class="field-hint">💡 ถ้าวาดรูปไว้ ตอนคนรับเปิดกล่องจะมีแถบให้เลื่อนคลี่กระดาษออกมาดูรูปวาดด้วยนะ!</div>
      </div>

      <div class="two-col field-group">
        <div>
          <label class="field-label" for="noteRecipient">ถึง (ไม่บังคับ)</label>
          <input id="noteRecipient" class="cute-input" type="text" placeholder="ชื่อคนพิเศษ" maxlength="60" />
        </div>
        <div>
          <label class="field-label" for="noteSender">จาก (ไม่บังคับ)</label>
          <input id="noteSender" class="cute-input" type="text" placeholder="ลงชื่อเรา" maxlength="60" />
        </div>
      </div>

      <button id="shareNoteBtn" type="button" class="btn-primary">
        <span>พับโน้ตใส่กล่องและสร้างลิ้งค์ ♡</span>
      </button>
    </section>
  `;

  // Initialize Drawing Canvas
  const canvasEl = document.getElementById('noteDrawingCanvas');
  drawingPad = new CuteDrawingCanvas(canvasEl, {
    initialColor: '#5D4037',
    initialSize: 5,
  });
  activeCleanup = () => drawingPad.destroy();

  // Paper theme toggle
  const paperBox = document.getElementById('notePaperBox');
  appEl.querySelectorAll('.paper-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      appEl.querySelectorAll('.paper-chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      paperTheme = chip.dataset.paper;
      paperBox.className = `lined-note-paper paper-${paperTheme} field-group`;
    });
  });

  // Color swatches
  const eraserBtn = document.getElementById('eraserBtn');
  appEl.querySelectorAll('.color-swatch').forEach((sw) => {
    sw.addEventListener('click', () => {
      appEl.querySelectorAll('.color-swatch').forEach((s) => s.classList.remove('active'));
      sw.classList.add('active');
      eraserBtn.classList.remove('active');
      drawingPad.setColor(sw.dataset.color);
    });
  });

  eraserBtn.addEventListener('click', () => {
    const next = !eraserBtn.classList.contains('active');
    eraserBtn.classList.toggle('active', next);
    drawingPad.setEraser(next);
  });

  document.getElementById('undoBtn').addEventListener('click', () => drawingPad.undo());
  document.getElementById('redoBtn').addEventListener('click', () => drawingPad.redo());
  document.getElementById('clearCanvasBtn').addEventListener('click', () => drawingPad.clear());

  const brushSlider = document.getElementById('brushSizeSlider');
  const brushSizeVal = document.getElementById('brushSizeVal');
  brushSlider.addEventListener('input', () => {
    brushSizeVal.textContent = `${brushSlider.value}px`;
    drawingPad.setSize(Number(brushSlider.value));
  });

  // Submit Note
  const shareNoteBtn = document.getElementById('shareNoteBtn');
  shareNoteBtn.addEventListener('click', async () => {
    const title = document.getElementById('noteTitleInput').value.trim();
    const text = document.getElementById('noteTextInput').value.trim();
    const recipient = document.getElementById('noteRecipient').value.trim();
    const sender = document.getElementById('noteSender').value.trim();
    const drawingDataUrl = drawingPad.toDataURL();
    const drawingStrokes = drawingPad.toCompactStrokes();

    if (!text && !drawingDataUrl) {
      showToast('ลองเขียนข้อความ หรือวาดรูปน่ารักๆ ก่อนแชร์นะ ✏️');
      return;
    }

    shareNoteBtn.disabled = true;
    shareNoteBtn.innerHTML = '<span>กำลังพับจดหมายใส่กล่อง... 💌</span>';
    try {
      const res = await createSharePayload({
        type: 'note',
        title,
        text,
        paperTheme,
        drawingDataUrl,
        drawingStrokes,
        recipient,
        sender,
      });
      openShareModal(res.url, res.notice || '');
    } catch (err) {
      showToast(err.message);
    } finally {
      shareNoteBtn.disabled = false;
      shareNoteBtn.innerHTML = '<span>พับโน้ตใส่กล่องและสร้างลิ้งค์ ♡</span>';
    }
  });
}

/* ==========================================================================
   3C. PHOTO POLAROID COMPOSER
   ========================================================================== */

function renderPhotoComposer() {
  runCleanup();
  setTopBar(true, 'เลือกเมนู', renderCreatorMenu);

  let selectedStyle = 'strip4';
  let selectedSticker = 'bunny';
  let uploadedDataUrls = []; // max 4 compressed data URLs
  let loadedImages = [];

  appEl.innerHTML = `
    <section class="studio-shell view-enter">
      <div class="studio-head">
        <div class="studio-head-icon">
          <img src="/assets/icon-photo.png" alt="Photo" class="art-blend" />
        </div>
        <div>
          <h2 class="studio-title">ทำโพลาลอยด์น่ารักๆ (Photo)</h2>
          <p class="studio-sub">ใส่รูป 1–4 รูป เลือกกรอบ & ตัวการ์ตูนติดกรอบ ตอนส่งไปจะเล่นเป็น GIF ขยับได้ด้วย!</p>
        </div>
      </div>

      <div class="field-group">
        <label class="field-label">1. เลือกรูปแบบโพลาลอยด์</label>
        <div class="style-grid" id="styleGrid">
          ${POLAROID_STYLES.map((st) => `
            <button type="button" class="style-pill ${st.id === selectedStyle ? 'active' : ''}" data-style="${st.id}">
              <span class="style-pill-name">${st.name}</span>
              <span class="style-pill-sub">${st.thaiName}</span>
            </button>
          `).join('')}
        </div>
      </div>

      <div class="field-group">
        <label class="field-label">2. เลือกตัวการ์ตูนติดกรอบ</label>
        <div class="sticker-row" id="stickerRow">
          ${STICKER_THEMES.map((sk) => `
            <button type="button" class="sticker-btn ${sk.id === selectedSticker ? 'active' : ''}" data-sticker="${sk.id}">
              ${sk.emoji} ${sk.label}
            </button>
          `).join('')}
        </div>
      </div>

      <div class="field-group">
        <label class="field-label">3. แนบรูปภาพ (สูงสุด 4 รูป — ใส่แล้วเข้ารูปในโพลาลอยด์ทันที)</label>
        <div id="photoDropzone" class="upload-dropzone" style="padding:16px">
          <div class="upload-dropzone-icon">📸</div>
          <div class="upload-dropzone-title">แตะเพื่อเลือกรูปภาพ (เลือกพร้อมกันได้ 1–4 รูป)</div>
          <div class="upload-dropzone-sub" id="photoCountHint">ยังไม่ได้เลือกรูป (0/4)</div>
          <input id="photoFileInput" type="file" accept="image/*" multiple class="hidden" />
        </div>
        <div id="photoThumbs" class="photo-thumbs"></div>
      </div>

      <div class="field-group">
        <label class="field-label" for="polaroidCaption">ข้อความสั้นๆ ใต้โพลาลอยด์</label>
        <input id="polaroidCaption" class="cute-input" type="text" placeholder="เช่น our cute memories ♡" maxlength="44" />
      </div>

      <!-- Live Polaroid Preview -->
      <div class="polaroid-preview-stage">
        <div style="font-size:0.78rem;color:var(--ink-muted);margin-bottom:10px">✨ พรีวิวโพลาลอยด์ของคุณ</div>
        <canvas id="polaroidPreviewCanvas" class="polaroid-live-canvas"></canvas>
      </div>

      <div class="two-col field-group">
        <div>
          <label class="field-label" for="photoRecipient">ถึง (ไม่บังคับ)</label>
          <input id="photoRecipient" class="cute-input" type="text" placeholder="ชื่อคนพิเศษ" maxlength="60" />
        </div>
        <div>
          <label class="field-label" for="photoSender">จาก (ไม่บังคับ)</label>
          <input id="photoSender" class="cute-input" type="text" placeholder="ชื่อเรา" maxlength="60" />
        </div>
      </div>

      <button id="sharePhotoBtn" type="button" class="btn-primary">
        <span>ห่อโพลาลอยด์และสร้างลิ้งค์แชร์ ♡</span>
      </button>
    </section>
  `;

  const previewCanvas = document.getElementById('polaroidPreviewCanvas');
  const photoDropzone = document.getElementById('photoDropzone');
  const photoFileInput = document.getElementById('photoFileInput');
  const photoThumbs = document.getElementById('photoThumbs');
  const photoCountHint = document.getElementById('photoCountHint');
  const captionInput = document.getElementById('polaroidCaption');
  const sharePhotoBtn = document.getElementById('sharePhotoBtn');

  function redrawPreview() {
    drawPolaroidFrame(previewCanvas, {
      styleId: selectedStyle,
      images: loadedImages,
      caption: captionInput.value,
      stickerTheme: selectedSticker,
      activeIndex: 0,
      animPhase: 0,
      cycleMode: false,
    });
  }

  function renderThumbs() {
    photoCountHint.textContent = uploadedDataUrls.length
      ? `เลือกแล้ว ${uploadedDataUrls.length}/4 รูป (แตะเพิ่มหรือลบได้)`
      : 'ยังไม่ได้เลือกรูป (0/4)';

    photoThumbs.innerHTML = uploadedDataUrls.map((src, idx) => `
      <div class="photo-thumb-item">
        <img src="${src}" alt="Photo ${idx + 1}" />
        <button type="button" class="thumb-remove-btn" data-idx="${idx}" aria-label="ลบรูป">✕</button>
      </div>
    `).join('');

    photoThumbs.querySelectorAll('.thumb-remove-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const i = Number(btn.dataset.idx);
        uploadedDataUrls.splice(i, 1);
        loadedImages.splice(i, 1);
        renderThumbs();
        redrawPreview();
      });
    });
  }

  async function addPhotoFiles(fileList) {
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    const remaining = 4 - uploadedDataUrls.length;
    if (remaining <= 0) {
      showToast('ใส่รูปครบ 4 รูปแล้วน้า ลบรูปเก่าออกก่อนได้นะ');
      return;
    }

    const toAdd = files.slice(0, remaining);
    for (const file of toAdd) {
      try {
        const compressed = await compressImageFile(file);
        const img = await loadImage(compressed);
        uploadedDataUrls.push(compressed);
        loadedImages.push(img);
      } catch {
        showToast('อ่านรูปบางไฟล์ไม่ได้ ลองใหม่อีกครั้งนะ');
      }
    }
    renderThumbs();
    redrawPreview();
  }

  appEl.querySelectorAll('.style-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      appEl.querySelectorAll('.style-pill').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      selectedStyle = btn.dataset.style;
      redrawPreview();
    });
  });

  appEl.querySelectorAll('.sticker-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      appEl.querySelectorAll('.sticker-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      selectedSticker = btn.dataset.sticker;
      redrawPreview();
    });
  });

  captionInput.addEventListener('input', redrawPreview);

  photoDropzone.addEventListener('click', () => photoFileInput.click());
  photoDropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    photoDropzone.classList.add('drag-over');
  });
  photoDropzone.addEventListener('dragleave', () => photoDropzone.classList.remove('drag-over'));
  photoDropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    photoDropzone.classList.remove('drag-over');
    if (e.dataTransfer.files?.length) addPhotoFiles(e.dataTransfer.files);
  });
  photoFileInput.addEventListener('change', () => {
    if (photoFileInput.files?.length) addPhotoFiles(photoFileInput.files);
    photoFileInput.value = '';
  });

  redrawPreview();

  sharePhotoBtn.addEventListener('click', async () => {
    if (uploadedDataUrls.length === 0) {
      showToast('อย่าลืมเลือกรูปภาพอย่างน้อย 1 รูปก่อนนะ 📸');
      return;
    }

    sharePhotoBtn.disabled = true;
    sharePhotoBtn.innerHTML = '<span>กำลังอัดรูปโพลาลอยด์... 📸</span>';
    try {
      const res = await createSharePayload({
        type: 'photo',
        style: selectedStyle,
        stickerTheme: selectedSticker,
        caption: captionInput.value.trim(),
        dateLabel: new Date().toLocaleDateString('th-TH', { day: '2-digit', month: 'short', year: 'numeric' }),
        photos: uploadedDataUrls,
        recipient: document.getElementById('photoRecipient').value.trim(),
        sender: document.getElementById('photoSender').value.trim(),
      }, (statusText) => {
        sharePhotoBtn.innerHTML = `<span>${escapeHtml(statusText)}</span>`;
      });
      openShareModal(res.url, res.notice || '');
    } catch (err) {
      showToast(err.message);
    } finally {
      sharePhotoBtn.disabled = false;
      sharePhotoBtn.innerHTML = '<span>ห่อโพลาลอยด์และสร้างลิ้งค์แชร์ ♡</span>';
    }
  });
}

/* ==========================================================================
   3D. GIFT COMPOSER (8 Romantic Cute Gifts!)
   ========================================================================== */

function renderGiftComposer() {
  runCleanup();
  setTopBar(true, 'เลือกเมนู', renderCreatorMenu);

  let selectedGiftId = GIFTS[0].id;
  let userEditedMsg = false;

  appEl.innerHTML = `
    <section class="studio-shell view-enter">
      <div class="studio-head">
        <div class="studio-head-icon">
          <img src="/assets/icon-gift.png" alt="Gift" class="art-blend" />
        </div>
        <div>
          <h2 class="studio-title">เลือกของขวัญแทนใจ (Gift)</h2>
          <p class="studio-sub">เลือกของขวัญสุดน่ารักที่จะเด้งออกมาตอนคนพิเศษเปิดกล่องพัสดุ</p>
        </div>
      </div>

      <div class="field-group">
        <label class="field-label">เลือกของขวัญ (8 แบบแทนความรัก)</label>
        <div class="gift-grid" id="giftGrid">
          ${GIFTS.map((g) => `
            <button type="button" class="gift-option-card ${g.id === selectedGiftId ? 'active' : ''}" data-gift="${g.id}">
              <img src="${g.image}" alt="${g.thaiName}" class="gift-option-img art-blend" />
              <span class="gift-option-name">${g.thaiName}</span>
            </button>
          `).join('')}
        </div>
      </div>

      <div class="field-group">
        <label class="field-label" for="giftMessage">การ์ดข้อความแนบของขวัญ</label>
        <textarea id="giftMessage" class="cute-textarea">${escapeHtml(GIFTS[0].defaultMsg)}</textarea>
      </div>

      <div class="two-col field-group">
        <div>
          <label class="field-label" for="giftRecipient">ถึง (ไม่บังคับ)</label>
          <input id="giftRecipient" class="cute-input" type="text" placeholder="ชื่อคนพิเศษ" maxlength="60" />
        </div>
        <div>
          <label class="field-label" for="giftSender">จาก (ไม่บังคับ)</label>
          <input id="giftSender" class="cute-input" type="text" placeholder="ชื่อเรา" maxlength="60" />
        </div>
      </div>

      <button id="shareGiftBtn" type="button" class="btn-primary">
        <span>ห่อของขวัญแล้วสร้างลิ้งค์แชร์ 🎁</span>
      </button>
    </section>
  `;

  const giftMsgEl = document.getElementById('giftMessage');
  giftMsgEl.addEventListener('input', () => {
    userEditedMsg = true;
  });

  appEl.querySelectorAll('.gift-option-card').forEach((card) => {
    card.addEventListener('click', () => {
      appEl.querySelectorAll('.gift-option-card').forEach((c) => c.classList.remove('active'));
      card.classList.add('active');
      selectedGiftId = card.dataset.gift;
      const g = getGiftById(selectedGiftId);
      if (!userEditedMsg || GIFTS.some((x) => x.defaultMsg === giftMsgEl.value.trim())) {
        giftMsgEl.value = g.defaultMsg;
        userEditedMsg = false;
      }
    });
  });

  const shareGiftBtn = document.getElementById('shareGiftBtn');
  shareGiftBtn.addEventListener('click', async () => {
    shareGiftBtn.disabled = true;
    shareGiftBtn.innerHTML = '<span>กำลังผูกโบว์ของขวัญ... 🎀</span>';
    try {
      const res = await createSharePayload({
        type: 'gift',
        giftId: selectedGiftId,
        message: giftMsgEl.value.trim(),
        recipient: document.getElementById('giftRecipient').value.trim(),
        sender: document.getElementById('giftSender').value.trim(),
      });
      openShareModal(res.url);
    } catch (err) {
      showToast(err.message);
    } finally {
      shareGiftBtn.disabled = false;
      shareGiftBtn.innerHTML = '<span>ห่อของขวัญแล้วสร้างลิ้งค์แชร์ 🎁</span>';
    }
  });
}

/* ==========================================================================
   4. RECIPIENT VIEWS (Shown AFTER the Recipient opens their Shaking Parcel!)
   ========================================================================== */

function renderSendOwnFooter() {
  return `
    <div class="footer-send-own">
      <a href="/" class="btn-outline" style="font-size:0.84rem;padding:9px 16px">💌 อยากส่งพัสดุกลับไปจีบบ้าง? สร้างเลย</a>
    </div>
  `;
}

function renderRecipientSong(data) {
  runCleanup();
  setTopBar(true, 'สร้างพัสดุบ้าง', () => { window.location.href = '/'; });

  const fromLine = data.sender ? `<div class="recipient-from">จาก ${escapeHtml(data.sender)} ♡</div>` : '';
  const msgBanner = (data.message || data.sender)
    ? `
      <div class="recipient-message-banner">
        ${fromLine}
        <p class="recipient-msg-text">${escapeHtml(data.message || 'ส่งเพลงนี้มาให้ฟังนะ 🎵')}</p>
      </div>
    `
    : '';

  let playerMarkup = '';
  const isFileMode = data.songMode === 'file' && data.mediaUrl;
  const isVideo = isFileMode && String(data.mediaMime || '').startsWith('video/');

  if (isFileMode) {
    playerMarkup = `
      <div class="vinyl-player-card">
        ${isVideo
          ? `<video id="recMediaEl" class="custom-video-player" playsinline controls src="${escapeHtml(data.mediaUrl)}"></video>`
          : `
            <div class="vinyl-disc-wrap">
              <div id="vinylDisc" class="vinyl-disc"></div>
            </div>
            <div style="font-size:0.86rem;font-weight:600;color:var(--ink-main);margin-bottom:4px">
              ${escapeHtml(data.mediaName || 'Special Song Clip ♡')}
            </div>
            <audio id="recMediaEl" preload="auto" src="${escapeHtml(data.mediaUrl)}"></audio>
          `
        }
        <div class="audio-controls-row">
          <button id="playToggleBtn" type="button" class="play-circle-btn" aria-label="เล่น/หยุด">▶</button>
          <input id="seekBar" type="range" min="0" max="100" value="0" step="0.1" class="seek-bar" />
          <span id="timeLabel" class="time-label">0:00 / 0:00</span>
        </div>
        ${(data.clipStart || data.clipEnd)
          ? `<div class="field-hint" style="margin-top:8px">🎵 เล่นท่อนพิเศษ ${formatTime(data.clipStart || 0)} – ${data.clipEnd ? formatTime(data.clipEnd) : 'จบเพลง'}</div>`
          : ''
        }
      </div>
    `;
  } else {
    const parsed = parseSongLink(data.songUrl);
    if (parsed.provider === 'youtube') {
      playerMarkup = `
        <div class="vinyl-player-card">
          <iframe class="song-embed-frame song-embed-yt" src="${escapeHtml(parsed.embedUrl)}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>
          <div style="margin-top:12px">
            <a href="${escapeHtml(parsed.originalUrl)}" target="_blank" rel="noopener" class="btn-soft">เปิดฟังเต็มๆ บน ${escapeHtml(parsed.label)} ↗</a>
          </div>
        </div>
      `;
    } else if (parsed.provider === 'spotify') {
      playerMarkup = `
        <div class="vinyl-player-card">
          <iframe class="song-embed-frame" style="height:${parsed.height}px" src="${escapeHtml(parsed.embedUrl)}" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"></iframe>
          <div style="margin-top:12px">
            <a href="${escapeHtml(parsed.originalUrl)}" target="_blank" rel="noopener" class="btn-soft">เปิดใน Spotify ↗</a>
          </div>
        </div>
      `;
    } else if (parsed.provider === 'apple') {
      playerMarkup = `
        <div class="vinyl-player-card">
          <iframe class="song-embed-frame" style="height:${parsed.height}px" allow="autoplay *; encrypted-media *;" src="${escapeHtml(parsed.embedUrl)}"></iframe>
          <div style="margin-top:12px">
            <a href="${escapeHtml(parsed.originalUrl)}" target="_blank" rel="noopener" class="btn-soft">เปิดใน Apple Music ↗</a>
          </div>
        </div>
      `;
    } else if (parsed.provider === 'audio') {
      playerMarkup = `
        <div class="vinyl-player-card">
          <audio controls autoplay src="${escapeHtml(parsed.embedUrl)}" style="width:100%"></audio>
        </div>
      `;
    } else if (parsed.provider === 'video') {
      playerMarkup = `
        <div class="vinyl-player-card">
          <video controls autoplay playsinline src="${escapeHtml(parsed.embedUrl)}" class="custom-video-player"></video>
        </div>
      `;
    } else {
      playerMarkup = `
        <div class="vinyl-player-card">
          <div style="font-size:2.2rem;margin-bottom:8px">🎵</div>
          <p style="margin:0 0 14px;color:var(--ink-soft);font-size:0.92rem">กดปุ่มด้านล่างเพื่อเปิดฟังเพลงที่ส่งมาให้เลย</p>
          <a href="${escapeHtml(parsed.originalUrl)}" target="_blank" rel="noopener" class="btn-primary">เปิดฟังเพลงเลย ↗</a>
        </div>
      `;
    }
  }

  appEl.innerHTML = `
    <section class="recipient-card view-enter">
      ${msgBanner}
      ${playerMarkup}
      ${renderSendOwnFooter()}
    </section>
  `;

  // Wire custom MP3/MP4 player controls & clip looping
  if (isFileMode) {
    const mediaEl = document.getElementById('recMediaEl');
    const playBtn = document.getElementById('playToggleBtn');
    const seekBar = document.getElementById('seekBar');
    const timeLabel = document.getElementById('timeLabel');
    const vinylDisc = document.getElementById('vinylDisc');

    const startSec = Number(data.clipStart) || 0;
    const endSec = data.clipEnd ? Number(data.clipEnd) : null;

    const updatePlayState = (playing) => {
      playBtn.textContent = playing ? '❚❚' : '▶';
      if (vinylDisc) vinylDisc.classList.toggle('is-playing', playing);
    };

    mediaEl.addEventListener('loadedmetadata', () => {
      if (startSec > 0 && startSec < mediaEl.duration) {
        mediaEl.currentTime = startSec;
      }
      const total = endSec ? Math.min(endSec, mediaEl.duration) : mediaEl.duration;
      timeLabel.textContent = `${formatTime(startSec)} / ${formatTime(total)}`;
    });

    mediaEl.addEventListener('timeupdate', () => {
      const dur = mediaEl.duration || 1;
      const effectiveEnd = endSec ? Math.min(endSec, dur) : dur;
      if (endSec && mediaEl.currentTime >= effectiveEnd) {
        mediaEl.currentTime = startSec;
        mediaEl.play().catch(() => {});
      }
      const pct = Math.min(100, Math.max(0, (mediaEl.currentTime / dur) * 100));
      seekBar.value = pct;
      timeLabel.textContent = `${formatTime(mediaEl.currentTime)} / ${formatTime(effectiveEnd)}`;
    });

    mediaEl.addEventListener('play', () => updatePlayState(true));
    mediaEl.addEventListener('pause', () => updatePlayState(false));
    mediaEl.addEventListener('ended', () => updatePlayState(false));

    playBtn.addEventListener('click', () => {
      if (mediaEl.paused) {
        if (endSec && mediaEl.currentTime >= endSec) mediaEl.currentTime = startSec;
        mediaEl.play().catch(() => {});
      } else {
        mediaEl.pause();
      }
    });

    seekBar.addEventListener('input', () => {
      if (mediaEl.duration) {
        mediaEl.currentTime = (Number(seekBar.value) / 100) * mediaEl.duration;
      }
    });

    // Attempt autoplay right after user's tap-to-open gesture
    mediaEl.play().catch(() => {
      updatePlayState(false);
    });

    activeCleanup = () => {
      mediaEl.pause();
    };
  }
}

function renderRecipientNote(data) {
  runCleanup();
  setTopBar(true, 'สร้างพัสดุบ้าง', () => { window.location.href = '/'; });

  const paperClass = `paper-${['cream', 'pink', 'mint'].includes(data.paperTheme) ? data.paperTheme : 'cream'}`;

  // Support both server PNG URL and compact vector strokes (static Vercel/Netlify mode)
  const resolvedDrawingUrl = data.drawingUrl
    || data.drawingDataUrl
    || (data.drawingStrokes ? CuteDrawingCanvas.renderStrokesToDataURL(data.drawingStrokes) : null);

  const drawingUnfoldHtml = resolvedDrawingUrl
    ? `
      <div class="unfold-section">
        <div id="unfoldTrigger" class="unfold-trigger" role="button" tabindex="0" aria-expanded="false">
          <div class="unfold-grip"></div>
          <div id="unfoldLabel">มีรูปวาดซ่อนอยู่ด้านใน! แตะหรือเลื่อนลงเพื่อคลี่กระดาษ ♡</div>
          <span id="unfoldArrow" class="unfold-arrow">↓</span>
        </div>
        <div id="unfoldWrap" class="unfold-paper-wrap">
          <div class="unfold-paper-inner">
            <div class="unfolded-drawing-card">
              <img src="${escapeHtml(resolvedDrawingUrl)}" alt="รูปวาดจากคนพิเศษ" class="unfolded-drawing-img" />
            </div>
          </div>
        </div>
      </div>
    `
    : '';

  appEl.innerHTML = `
    <section class="recipient-card view-enter">
      <div class="letter-sheet ${paperClass}">
        <div class="letter-tape"></div>
        ${data.title ? `<h2 class="letter-title">${escapeHtml(data.title)}</h2>` : ''}
        <p class="letter-body">${escapeHtml(data.text || '♡')}</p>
        ${data.sender ? `<div class="letter-sign">— ${escapeHtml(data.sender)} ♡</div>` : ''}
      </div>
      ${drawingUnfoldHtml}
      ${renderSendOwnFooter()}
    </section>
  `;

  if (resolvedDrawingUrl) {
    const trigger = document.getElementById('unfoldTrigger');
    const wrap = document.getElementById('unfoldWrap');
    const label = document.getElementById('unfoldLabel');
    const arrow = document.getElementById('unfoldArrow');
    let isUnfolded = false;

    function setUnfolded(next) {
      if (isUnfolded === next) return;
      isUnfolded = next;
      wrap.classList.toggle('is-open', isUnfolded);
      trigger.setAttribute('aria-expanded', String(isUnfolded));
      if (isUnfolded) {
        label.textContent = 'คลี่กระดาษแล้ว ♡ (แตะเพื่อพับเก็บ)';
        arrow.textContent = '↑';
        spawnParticles(particleLayer, ['🩷', '✨', '✏️', '🌸'], 16);
      } else {
        label.textContent = 'มีรูปวาดซ่อนอยู่ด้านใน! แตะหรือเลื่อนลงเพื่อคลี่กระดาษ ♡';
        arrow.textContent = '↓';
      }
    }

    // Tap / click support
    trigger.addEventListener('click', () => setUnfolded(!isUnfolded));
    trigger.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setUnfolded(!isUnfolded);
      }
    });

    // Swipe / pull down gesture support (especially nice on mobile & iPad!)
    let startY = null;
    trigger.addEventListener('pointerdown', (e) => {
      startY = e.clientY;
    });
    trigger.addEventListener('pointermove', (e) => {
      if (startY === null) return;
      const dy = e.clientY - startY;
      if (dy > 26 && !isUnfolded) {
        setUnfolded(true);
        startY = null;
      } else if (dy < -26 && isUnfolded) {
        setUnfolded(false);
        startY = null;
      }
    });
    trigger.addEventListener('pointerup', () => { startY = null; });
    trigger.addEventListener('pointercancel', () => { startY = null; });
  }
}

async function renderRecipientPhoto(data) {
  runCleanup();
  setTopBar(true, 'สร้างพัสดุบ้าง', () => { window.location.href = '/'; });

  const fromHtml = data.sender
    ? `<div class="recipient-from" style="margin-bottom:8px">โพลาลอยด์จาก ${escapeHtml(data.sender)} ♡</div>`
    : '';

  appEl.innerHTML = `
    <section class="recipient-card view-enter">
      ${fromHtml}
      <div id="saveStatusPill" class="save-status-pill">✨ กำลังสร้างโพลาลอยด์ GIF ขยับได้...</div>

      <div class="polaroid-preview-stage" style="margin-top:4px">
        <img id="polaroidGifEl" class="polaroid-gif-img is-wiggling hidden" alt="Animated Polaroid GIF" />
        <canvas id="polaroidFallbackCanvas" class="polaroid-live-canvas"></canvas>
      </div>

      <div class="action-row">
        <button id="downloadGifBtn" type="button" class="btn-soft" disabled>บันทึก GIF ขยับได้ 🎞️</button>
        <button id="downloadPngBtn" type="button" class="btn-outline" disabled>บันทึกภาพ PNG 📸</button>
      </div>

      ${renderSendOwnFooter()}
    </section>
  `;

  const savePill = document.getElementById('saveStatusPill');
  const gifImgEl = document.getElementById('polaroidGifEl');
  const fallbackCanvas = document.getElementById('polaroidFallbackCanvas');
  const downloadGifBtn = document.getElementById('downloadGifBtn');
  const downloadPngBtn = document.getElementById('downloadPngBtn');

  let gifBlob = null;
  let pngBlob = null;
  let gifObjectUrl = null;
  let animInterval = null;

  activeCleanup = () => {
    clearInterval(animInterval);
    if (gifObjectUrl) URL.revokeObjectURL(gifObjectUrl);
  };

  try {
    // Immediate canvas animation while GIF encodes in background
    const images = await Promise.all((data.photos || []).map((u) => loadImage(u)));
    let tick = 0;
    const drawTick = () => {
      drawPolaroidFrame(fallbackCanvas, {
        styleId: data.style || 'strip4',
        images,
        caption: data.caption || '',
        dateLabel: data.dateLabel || '',
        stickerTheme: data.stickerTheme || 'bunny',
        activeIndex: tick,
        animPhase: tick,
        cycleMode: true,
      });
      tick++;
    };
    drawTick();
    animInterval = setInterval(drawTick, 750);

    // Encode real looping GIF + static PNG
    const opts = {
      styleId: data.style || 'strip4',
      photoUrls: data.photos || [],
      caption: data.caption || '',
      dateLabel: data.dateLabel || '',
      stickerTheme: data.stickerTheme || 'bunny',
    };

    [gifBlob, pngBlob] = await Promise.all([
      generatePolaroidGifBlob(opts),
      generatePolaroidPngBlob(opts),
    ]);

    clearInterval(animInterval);
    gifObjectUrl = URL.createObjectURL(gifBlob);
    gifImgEl.src = gifObjectUrl;
    gifImgEl.classList.remove('hidden');
    fallbackCanvas.classList.add('hidden');

    downloadGifBtn.disabled = false;
    downloadPngBtn.disabled = false;

    const baseName = `polaroid-${data.id || 'jeeb'}`;
    downloadGifBtn.onclick = () => {
      triggerBlobDownload(gifBlob, `${baseName}.gif`);
      showToast('บันทึกโพลาลอยด์ GIF แล้ว ♡');
    };
    downloadPngBtn.onclick = () => {
      triggerBlobDownload(pngBlob, `${baseName}.png`);
      showToast('บันทึกภาพโพลาลอยด์ PNG แล้ว ♡');
    };

    // Auto-save to recipient's device upon opening as requested!
    triggerBlobDownload(gifBlob, `${baseName}.gif`);
    savePill.textContent = '✓ บันทึกโพลาลอยด์ GIF เข้าเครื่องให้แล้วนะ ♡';
    showToast('บันทึกโพลาลอยด์เข้าเครื่องให้แล้ว ♡');
  } catch (err) {
    savePill.textContent = '♡ โพลาลอยด์ขยับได้พร้อมแล้ว';
    console.error(err);
  }
}

function renderRecipientGift(data) {
  runCleanup();
  setTopBar(true, 'สร้างพัสดุบ้าง', () => { window.location.href = '/'; });

  const gift = getGiftById(data.giftId);

  appEl.innerHTML = `
    <section class="recipient-card view-enter">
      <div class="gift-reveal-stage">
        <div class="gift-reveal-aura" style="background:${gift.bgGlow}"></div>
        <img src="${gift.image}" alt="${escapeHtml(gift.thaiName)}" class="gift-reveal-img art-blend" />
        <h2 class="gift-reveal-name">${escapeHtml(gift.thaiName)}</h2>
        <p class="gift-reveal-sub">${escapeHtml(gift.tagline)}</p>
      </div>

      <div class="recipient-message-banner">
        ${data.sender ? `<div class="recipient-from">จาก ${escapeHtml(data.sender)} ♡</div>` : ''}
        <p class="recipient-msg-text">${escapeHtml(data.message || gift.defaultMsg)}</p>
      </div>

      <button id="replayBurstBtn" type="button" class="btn-soft">
        โปรยความรักอีกครั้ง ${gift.particles[0]}
      </button>

      ${renderSendOwnFooter()}
    </section>
  `;

  // Extra burst on reveal!
  spawnParticles(particleLayer, gift.particles, 30);

  document.getElementById('replayBurstBtn').addEventListener('click', () => {
    spawnParticles(particleLayer, gift.particles, 28);
  });
}

function renderNotFound() {
  runCleanup();
  setTopBar(false);
  appEl.innerHTML = `
    <section class="recipient-card view-enter" style="max-width:400px">
      <div class="modal-parcel-mini">
        <img src="/assets/parcel-closed.png" alt="Not found" class="art-blend" />
      </div>
      <h2 class="studio-title" style="margin-bottom:8px">ไม่พบพัสดุกล่องนี้น้า</h2>
      <p class="studio-sub" style="margin-bottom:18px">ลิ้งค์อาจจะไม่ถูกต้อง หรือพัสดุถูกเก็บไปแล้ว</p>
      <a href="/" class="btn-primary">กลับไปสร้างพัสดุใหม่ ♡</a>
    </section>
  `;
}

/* ==========================================================================
   5. APP BOOTSTRAP & ROUTING
   ========================================================================== */

function launchRecipientExperience(data) {
  shareModal.classList.add('hidden');
  renderParcelLanding({
    recipientData: data,
    onOpened: () => {
      if (data.type === 'song') renderRecipientSong(data);
      else if (data.type === 'note') renderRecipientNote(data);
      else if (data.type === 'photo') renderRecipientPhoto(data);
      else if (data.type === 'gift') renderRecipientGift(data);
      else renderNotFound();
    },
  });
}

async function init() {
  // 1. Zero-backend stateless share link (#m=...) for Vercel / Netlify
  if (window.location.hash && window.location.hash.startsWith('#m=')) {
    try {
      const data = await decodePayloadFromHash(window.location.hash);
      if (data && data.type) {
        launchRecipientExperience(data);
        return;
      }
    } catch {
      renderNotFound();
      return;
    }
  }

  // 2. Local IndexedDB preview link (#local=...) for huge MP3/MP4 files on static hosts
  if (window.location.hash && window.location.hash.startsWith('#local=')) {
    const localId = window.location.hash.slice('#local='.length).trim();
    try {
      const data = await loadLocalShare(localId);
      if (data && data.type) {
        launchRecipientExperience(data);
        return;
      }
    } catch {}
    renderNotFound();
    return;
  }

  // 3. Server-backed short share link (/m/:id)
  const pathMatch = window.location.pathname.match(/^\/m\/([a-zA-Z0-9_-]+)$/);
  if (pathMatch) {
    const shareId = pathMatch[1];
    try {
      const res = await fetch(`/api/shares/${encodeURIComponent(shareId)}`);
      if (!res.ok) {
        renderNotFound();
        return;
      }
      const data = await res.json();
      launchRecipientExperience(data);
    } catch {
      renderNotFound();
    }
    return;
  }

  // 4. Default creator flow: shaking parcel -> tap to open -> 4 cute options!
  renderParcelLanding({
    onOpened: renderCreatorMenu,
  });
}

window.addEventListener('hashchange', () => {
  init();
});

init();
