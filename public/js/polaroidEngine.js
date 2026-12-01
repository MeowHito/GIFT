/**
 * Cute Polaroid Frame Renderer & Animated GIF Generator
 * Supports 4 adorable Polaroid templates + 4 cartoon sticker themes
 * Generates both high-res static PNG Polaroids and looping animated GIFs!
 */

import { encodeAnimatedGif } from './gifEncoder.js';

export const POLAROID_STYLES = [
  {
    id: 'strip4',
    name: 'Photo Strip 4',
    thaiName: 'โพลาลอยด์ยาว 4 รูป',
    slots: 4,
    width: 340,
    height: 920,
    gifWidth: 260,
    gifHeight: 704,
    bg: '#FFFDF7',
    accent: '#FFE4EC',
    border: '#F8C8D8',
  },
  {
    id: 'strip3',
    name: 'Pink Strip 3',
    thaiName: 'โพลาลอยด์ยาว 3 รูป',
    slots: 3,
    width: 340,
    height: 760,
    gifWidth: 260,
    gifHeight: 582,
    bg: '#FFF6F9',
    accent: '#FFD6E5',
    border: '#F4A9C2',
  },
  {
    id: 'grid2x2',
    name: 'Kawaii 2×2',
    thaiName: 'โพลาลอยด์ 4 ช่องคู่',
    slots: 4,
    width: 520,
    height: 640,
    gifWidth: 340,
    gifHeight: 418,
    bg: '#FFFDF7',
    accent: '#FCE4EC',
    border: '#F3D1DC',
  },
  {
    id: 'classic',
    name: 'Classic Cute',
    thaiName: 'โพลาลอยด์เดี่ยว (สลับรูป)',
    slots: 4,
    width: 440,
    height: 550,
    gifWidth: 320,
    gifHeight: 400,
    bg: '#FFFFFF',
    accent: '#FFE9F0',
    border: '#F5D0DC',
  },
];

export const STICKER_THEMES = [
  { id: 'bunny', label: 'น้องกระต่าย', emoji: '🐰' },
  { id: 'bear', label: 'น้องหมี', emoji: '🧸' },
  { id: 'kitty', label: 'น้องแมว', emoji: '🐱' },
  { id: 'hearts', label: 'หัวใจ & โบว์', emoji: '🎀' },
];

export function getStyleConfig(styleId) {
  return POLAROID_STYLES.find((s) => s.id === styleId) || POLAROID_STYLES[0];
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawCoverImage(ctx, img, x, y, w, h, radius = 8) {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.clip();

  const imgRatio = img.width / img.height;
  const boxRatio = w / h;
  let drawW, drawH, offsetX, offsetY;

  if (imgRatio > boxRatio) {
    drawH = h;
    drawW = h * imgRatio;
    offsetX = x - (drawW - w) / 2;
    offsetY = y;
  } else {
    drawW = w;
    drawH = w / imgRatio;
    offsetX = x;
    offsetY = y - (drawH - h) / 2;
  }

  ctx.drawImage(img, offsetX, offsetY, drawW, drawH);

  // Subtle warm film glow overlay
  ctx.fillStyle = 'rgba(255, 240, 235, 0.05)';
  ctx.fillRect(x, y, w, h);
  ctx.restore();

  // Inner soft frame stroke
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.strokeStyle = 'rgba(109, 76, 65, 0.14)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

function drawEmptySlot(ctx, x, y, w, h, idx, radius = 8) {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = '#FDF4F7';
  ctx.fill();
  ctx.setLineDash([6, 6]);
  ctx.strokeStyle = '#E8B8C8';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = '#D4A0B0';
  ctx.font = '600 18px "Quicksand", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`Photo ${idx + 1}`, x + w / 2, y + h / 2);
  ctx.restore();
}

/* --- Cute Hand-Drawn Cartoon Stickers rendered cleanly on Canvas --- */

function drawMiniHeart(ctx, x, y, size, color = '#F48FB1', tilt = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  ctx.scale(size / 20, size / 20);
  ctx.beginPath();
  ctx.moveTo(0, 6);
  ctx.bezierCurveTo(-12, -4, -14, -14, -6, -14);
  ctx.bezierCurveTo(-2, -14, 0, -10, 0, -8);
  ctx.bezierCurveTo(0, -10, 2, -14, 6, -14);
  ctx.bezierCurveTo(14, -14, 12, -4, 0, 6);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = '#6D4C41';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();
}

function drawSparkle(ctx, x, y, size, color = '#F6C86E') {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(0, -size);
  ctx.quadraticCurveTo(0, 0, size, 0);
  ctx.quadraticCurveTo(0, 0, 0, size);
  ctx.quadraticCurveTo(0, 0, -size, 0);
  ctx.quadraticCurveTo(0, 0, 0, -size);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function drawRibbonBow(ctx, x, y, scale = 1, tilt = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  ctx.scale(scale, scale);
  ctx.fillStyle = '#F8BBD0';
  ctx.strokeStyle = '#6D4C41';
  ctx.lineWidth = 2.2;

  // Left loop
  ctx.beginPath();
  ctx.ellipse(-12, -2, 11, 7, -0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Right loop
  ctx.beginPath();
  ctx.ellipse(12, -2, 11, 7, 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Tails
  ctx.beginPath();
  ctx.moveTo(-4, 4);
  ctx.lineTo(-10, 16);
  ctx.moveTo(4, 4);
  ctx.lineTo(10, 16);
  ctx.stroke();
  // Center knot
  ctx.beginPath();
  ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
  ctx.fillStyle = '#F48FB1';
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawCuteBunnySticker(ctx, x, y, scale = 1, wobble = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(wobble);
  ctx.scale(scale, scale);

  // White sticker outline halo
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#FFFFFF';
  ctx.fillStyle = '#FFFDF9';

  // Ears
  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.translate(dir * 8, -22);
    ctx.rotate(dir * 0.16);
    ctx.beginPath();
    ctx.ellipse(0, 0, 6.5, 16, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFDF9';
    ctx.fill();
    ctx.strokeStyle = '#6D4C41';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    // Inner pink ear
    ctx.beginPath();
    ctx.ellipse(0, 1, 3.2, 10, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#FAD1DF';
    ctx.fill();
    ctx.restore();
  }

  // Head
  ctx.beginPath();
  ctx.ellipse(0, 0, 21, 17, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFDF9';
  ctx.fill();
  ctx.strokeStyle = '#6D4C41';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Blushing cheeks
  ctx.fillStyle = 'rgba(244, 143, 177, 0.55)';
  ctx.beginPath();
  ctx.ellipse(-11, 4, 4.2, 2.5, 0, 0, Math.PI * 2);
  ctx.ellipse(11, 4, 4.2, 2.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Eyes
  ctx.fillStyle = '#5D4037';
  ctx.beginPath();
  ctx.arc(-7, -1, 2.2, 0, Math.PI * 2);
  ctx.arc(7, -1, 2.2, 0, Math.PI * 2);
  ctx.fill();

  // Cute mouth (w)
  ctx.strokeStyle = '#5D4037';
  ctx.lineWidth = 1.8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-3, 4);
  ctx.quadraticCurveTo(-1.5, 7, 0, 4.5);
  ctx.quadraticCurveTo(1.5, 7, 3, 4);
  ctx.stroke();

  ctx.restore();
}

function drawCuteBearSticker(ctx, x, y, scale = 1, wobble = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(wobble);
  ctx.scale(scale, scale);

  // Round ears
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(dir * 15, -13, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = '#EBC8A4';
    ctx.fill();
    ctx.strokeStyle = '#6D4C41';
    ctx.lineWidth = 2.3;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(dir * 15, -13, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = '#F7C9D4';
    ctx.fill();
  }

  // Head
  ctx.beginPath();
  ctx.ellipse(0, 0, 21, 18, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#EBC8A4';
  ctx.fill();
  ctx.strokeStyle = '#6D4C41';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Muzzle
  ctx.beginPath();
  ctx.ellipse(0, 4, 8, 6, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#FFF7EC';
  ctx.fill();

  // Blushing cheeks
  ctx.fillStyle = 'rgba(244, 143, 177, 0.5)';
  ctx.beginPath();
  ctx.ellipse(-12, 4, 3.8, 2.3, 0, 0, Math.PI * 2);
  ctx.ellipse(12, 4, 3.8, 2.3, 0, 0, Math.PI * 2);
  ctx.fill();

  // Eyes & nose
  ctx.fillStyle = '#5D4037';
  ctx.beginPath();
  ctx.arc(-8, -2, 2.1, 0, Math.PI * 2);
  ctx.arc(8, -2, 2.1, 0, Math.PI * 2);
  ctx.ellipse(0, 2.5, 2.4, 1.7, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawCuteKittySticker(ctx, x, y, scale = 1, wobble = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(wobble);
  ctx.scale(scale, scale);

  // Pointy ears
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(dir * 6, -14);
    ctx.lineTo(dir * 18, -24);
    ctx.lineTo(dir * 20, -6);
    ctx.closePath();
    ctx.fillStyle = '#FFFDF9';
    ctx.fill();
    ctx.strokeStyle = '#6D4C41';
    ctx.lineWidth = 2.3;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  // Head
  ctx.beginPath();
  ctx.ellipse(0, 0, 21, 17, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFDF9';
  ctx.fill();
  ctx.strokeStyle = '#6D4C41';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Cute pink forehead bow
  drawRibbonBow(ctx, 11, -14, 0.55, 0.3);

  // Blushing cheeks
  ctx.fillStyle = 'rgba(244, 143, 177, 0.52)';
  ctx.beginPath();
  ctx.ellipse(-11, 4, 3.8, 2.2, 0, 0, Math.PI * 2);
  ctx.ellipse(11, 4, 3.8, 2.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Whiskers
  ctx.strokeStyle = '#6D4C41';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-17, 1); ctx.lineTo(-24, 0);
  ctx.moveTo(-17, 5); ctx.lineTo(-24, 6);
  ctx.moveTo(17, 1); ctx.lineTo(24, 0);
  ctx.moveTo(17, 5); ctx.lineTo(24, 6);
  ctx.stroke();

  // Eyes & smile
  ctx.fillStyle = '#5D4037';
  ctx.beginPath();
  ctx.arc(-7, -1, 2.1, 0, Math.PI * 2);
  ctx.arc(7, -1, 2.1, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(-2.5, 3.5);
  ctx.quadraticCurveTo(0, 6.5, 2.5, 3.5);
  ctx.stroke();

  ctx.restore();
}

function drawStickerSet(ctx, theme, w, h, animPhase = 0) {
  const wobble = Math.sin(animPhase * Math.PI * 0.5) * 0.1;
  const bounce = Math.cos(animPhase * Math.PI * 0.5) * 2.5;
  const s = w / 340;

  // Top tape strip
  ctx.save();
  ctx.translate(w / 2, 12 * s);
  ctx.rotate(-0.04);
  ctx.fillStyle = 'rgba(248, 187, 208, 0.55)';
  ctx.fillRect(-36 * s, -8 * s, 72 * s, 16 * s);
  ctx.restore();

  if (theme === 'bunny') {
    drawCuteBunnySticker(ctx, 42 * s, h - 38 * s + bounce, 0.92 * s, wobble - 0.08);
    drawMiniHeart(ctx, w - 34 * s, 32 * s - bounce, 14 * s, '#F48FB1', 0.25 + wobble);
    drawSparkle(ctx, w - 50 * s, h - 42 * s, 9 * s, '#F6C86E');
    drawMiniHeart(ctx, w - 28 * s, h - 24 * s, 10 * s, '#F8BBD0', -0.2);
  } else if (theme === 'bear') {
    drawCuteBearSticker(ctx, w - 42 * s, h - 36 * s + bounce, 0.95 * s, -wobble + 0.08);
    drawSparkle(ctx, 32 * s, 32 * s, 11 * s, '#F6C86E');
    drawMiniHeart(ctx, 38 * s, h - 32 * s - bounce, 13 * s, '#F48FB1', -0.2 + wobble);
    drawSparkle(ctx, w - 26 * s, 40 * s, 8 * s, '#F48FB1');
  } else if (theme === 'kitty') {
    drawCuteKittySticker(ctx, 44 * s, h - 36 * s + bounce, 0.92 * s, wobble - 0.05);
    drawRibbonBow(ctx, w - 38 * s, 28 * s, 0.85 * s, 0.2 + wobble);
    drawMiniHeart(ctx, w - 34 * s, h - 32 * s - bounce, 12 * s, '#F48FB1', 0.2);
  } else {
    drawRibbonBow(ctx, 44 * s, 28 * s, 0.9 * s, -0.2 + wobble);
    drawMiniHeart(ctx, w - 38 * s, h - 34 * s + bounce, 17 * s, '#F48FB1', 0.18 + wobble);
    drawMiniHeart(ctx, 36 * s, h - 34 * s - bounce, 13 * s, '#F8BBD0', -0.22 - wobble);
    drawSparkle(ctx, w - 36 * s, 34 * s, 10 * s, '#F6C86E');
  }
}

/**
 * Draw a single Polaroid canvas frame.
 * @param {HTMLCanvasElement} canvas
 * @param {object} opts
 *   - styleId: 'strip4' | 'strip3' | 'grid2x2' | 'classic'
 *   - images: HTMLImageElement[]
 *   - caption: string
 *   - dateLabel: string
 *   - stickerTheme: 'bunny' | 'bear' | 'kitty' | 'hearts'
 *   - activeIndex: number (for classic or animated highlight/cycling)
 *   - animPhase: number (0..3 for subtle sticker animation)
 *   - cycleMode: boolean (when true, cycles photos across frames for animated GIF)
 */
export function drawPolaroidFrame(canvas, opts) {
  const {
    styleId = 'strip4',
    images = [],
    caption = '',
    dateLabel = '',
    stickerTheme = 'bunny',
    activeIndex = 0,
    animPhase = 0,
    cycleMode = false,
    widthOverride = null,
    heightOverride = null,
  } = opts;

  const cfg = getStyleConfig(styleId);
  const w = widthOverride || cfg.width;
  const h = heightOverride || cfg.height;
  canvas.width = w;
  canvas.height = h;

  const ctx = canvas.getContext('2d');
  const scale = w / cfg.width;

  // Base paper background
  ctx.fillStyle = cfg.bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle pastel polka dot pattern for strip3 / grid2x2
  if (styleId === 'strip3' || styleId === 'grid2x2') {
    ctx.fillStyle = 'rgba(244, 143, 177, 0.12)';
    const step = 28 * scale;
    for (let y = step / 2; y < h; y += step) {
      for (let x = step / 2; x < w; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, 2.5 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Outer cute frame border
  ctx.strokeStyle = cfg.border;
  ctx.lineWidth = 4 * scale;
  ctx.strokeRect(2 * scale, 2 * scale, w - 4 * scale, h - 4 * scale);

  // Subtle top header label
  ctx.fillStyle = '#B48894';
  ctx.font = `600 ${Math.round(12 * scale)}px "Quicksand", sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('♡  SPECIAL DELIVERY  ♡', w / 2, 26 * scale);

  // Helper to get image for a slot (with cycling in GIF mode if requested)
  const getImgForSlot = (slotIdx) => {
    if (images.length === 0) return null;
    if (styleId === 'classic') {
      return images[activeIndex % images.length];
    }
    if (cycleMode && images.length > 1) {
      return images[(slotIdx + activeIndex) % images.length];
    }
    return images[slotIdx] || null;
  };

  if (styleId === 'strip4' || styleId === 'strip3') {
    const count = styleId === 'strip4' ? 4 : 3;
    const padX = 24 * scale;
    const topY = 40 * scale;
    const bottomFooter = 96 * scale;
    const gap = 14 * scale;
    const slotW = w - padX * 2;
    const slotH = (h - topY - bottomFooter - gap * (count - 1)) / count;

    for (let i = 0; i < count; i++) {
      const y = topY + i * (slotH + gap);
      const img = getImgForSlot(i);
      if (img) {
        drawCoverImage(ctx, img, padX, y, slotW, slotH, 10 * scale);
      } else {
        drawEmptySlot(ctx, padX, y, slotW, slotH, i, 10 * scale);
      }
    }
  } else if (styleId === 'grid2x2') {
    const padX = 26 * scale;
    const topY = 44 * scale;
    const gap = 14 * scale;
    const slotW = (w - padX * 2 - gap) / 2;
    const slotH = slotW * 1.02;

    for (let i = 0; i < 4; i++) {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = padX + col * (slotW + gap);
      const y = topY + row * (slotH + gap);
      const img = getImgForSlot(i);
      if (img) {
        drawCoverImage(ctx, img, x, y, slotW, slotH, 10 * scale);
      } else {
        drawEmptySlot(ctx, x, y, slotW, slotH, i, 10 * scale);
      }
    }
  } else {
    // Classic Polaroid
    const padX = 28 * scale;
    const topY = 44 * scale;
    const slotW = w - padX * 2;
    const slotH = slotW * 0.96;
    const img = getImgForSlot(0);
    if (img) {
      drawCoverImage(ctx, img, padX, topY, slotW, slotH, 8 * scale);
    } else {
      drawEmptySlot(ctx, padX, topY, slotW, slotH, 0, 8 * scale);
    }

    // Little indicator dots if multiple photos
    if (images.length > 1) {
      const dotY = topY + slotH + 16 * scale;
      const spacing = 12 * scale;
      const startX = w / 2 - ((images.length - 1) * spacing) / 2;
      for (let i = 0; i < images.length; i++) {
        ctx.beginPath();
        ctx.arc(startX + i * spacing, dotY, (i === activeIndex % images.length ? 4 : 2.5) * scale, 0, Math.PI * 2);
        ctx.fillStyle = i === activeIndex % images.length ? '#F2789F' : '#EAC5D1';
        ctx.fill();
      }
    }
  }

  // Handwritten caption & date in bottom footer
  const footerCenterY = h - 46 * scale;
  const safeCaption = (caption || 'our little memory ♡').trim();
  ctx.fillStyle = '#5D4037';
  ctx.font = `600 ${Math.round(18 * scale)}px "Mali", "Quicksand", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Clamp caption length visually
  const maxTextW = w - 110 * scale;
  let displayCaption = safeCaption;
  while (ctx.measureText(displayCaption).width > maxTextW && displayCaption.length > 4) {
    displayCaption = displayCaption.slice(0, -2) + '…';
  }
  ctx.fillText(displayCaption, w / 2, footerCenterY - 8 * scale);

  const dateText = dateLabel || new Date().toLocaleDateString('th-TH', { day: '2-digit', month: 'short', year: 'numeric' });
  ctx.fillStyle = '#A68882';
  ctx.font = `500 ${Math.round(12 * scale)}px "Quicksand", sans-serif`;
  ctx.fillText(dateText, w / 2, footerCenterY + 16 * scale);

  // Cute cartoon stickers on frame!
  drawStickerSet(ctx, stickerTheme, w, h, animPhase);
}

/**
 * Generates an animated Polaroid GIF Blob where photos alternate/cycle smoothly
 * inside the exact chosen Polaroid style with lively cartoon stickers!
 */
export async function generatePolaroidGifBlob({
  styleId,
  photoUrls,
  caption,
  dateLabel,
  stickerTheme,
}) {
  const cfg = getStyleConfig(styleId);
  const images = await Promise.all(photoUrls.map((u) => loadImage(u)));
  const frameCount = Math.max(images.length, 2);
  const frames = [];

  for (let i = 0; i < frameCount; i++) {
    const c = document.createElement('canvas');
    drawPolaroidFrame(c, {
      styleId,
      images,
      caption,
      dateLabel,
      stickerTheme,
      activeIndex: i,
      animPhase: i,
      cycleMode: true,
      widthOverride: cfg.gifWidth,
      heightOverride: cfg.gifHeight,
    });
    frames.push(c);
  }

  return encodeAnimatedGif(frames, 750);
}

/**
 * Generates a high-resolution static PNG Blob of the Polaroid.
 */
export async function generatePolaroidPngBlob({
  styleId,
  photoUrls,
  caption,
  dateLabel,
  stickerTheme,
}) {
  const images = await Promise.all(photoUrls.map((u) => loadImage(u)));
  const c = document.createElement('canvas');
  drawPolaroidFrame(c, {
    styleId,
    images,
    caption,
    dateLabel,
    stickerTheme,
    activeIndex: 0,
    animPhase: 0,
    cycleMode: false,
  });

  return new Promise((resolve) => c.toBlob((blob) => resolve(blob), 'image/png'));
}
