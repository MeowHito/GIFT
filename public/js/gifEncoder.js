/**
 * Pure JavaScript Animated GIF89a Encoder (Median-Cut / 6x6x6+Gray palette + LZW)
 * Zero dependencies — turns an array of HTMLCanvasElement frames into a real looping .gif Blob.
 */

function buildWebSafePastelPalette() {
  // 256-color palette: 6x6x6 RGB cube (216 colors) + 40 warm pastel & grayscale shades
  const palette = new Uint8Array(256 * 3);
  let idx = 0;

  // 6x6x6 uniform cube
  const steps = [0, 51, 102, 153, 204, 255];
  for (let r = 0; r < 6; r++) {
    for (let g = 0; g < 6; g++) {
      for (let b = 0; b < 6; b++) {
        palette[idx * 3] = steps[r];
        palette[idx * 3 + 1] = steps[g];
        palette[idx * 3 + 2] = steps[b];
        idx++;
      }
    }
  }

  // Extra 40 pastel cream/pink/skin/soft grays so Polaroids look buttery & soft
  const extras = [
    [255, 253, 247], [253, 246, 236], [255, 244, 248], [255, 228, 236],
    [248, 187, 208], [244, 143, 177], [236, 112, 150], [255, 214, 224],
    [255, 238, 226], [247, 222, 205], [232, 200, 160], [214, 176, 140],
    [168, 128, 105], [109, 76, 65],   [93, 64, 55],    [255, 245, 204],
    [255, 229, 153], [220, 242, 225], [212, 235, 248], [234, 222, 248],
    [245, 245, 245], [235, 235, 235], [225, 225, 225], [215, 215, 215],
    [192, 192, 192], [176, 176, 176], [160, 160, 160], [140, 140, 140],
    [120, 120, 120], [96, 96, 96],    [78, 78, 78],    [60, 60, 60],
    [42, 42, 42],    [24, 24, 24],    [255, 240, 245], [252, 228, 236],
    [248, 205, 218], [240, 170, 190], [250, 235, 215], [242, 226, 210],
  ];
  for (let i = 0; i < extras.length && idx < 256; i++) {
    palette[idx * 3] = extras[i][0];
    palette[idx * 3 + 1] = extras[i][1];
    palette[idx * 3 + 2] = extras[i][2];
    idx++;
  }
  return palette;
}

const GLOBAL_PALETTE = buildWebSafePastelPalette();

function quantizeFrame(imageData) {
  const { data, width, height } = imageData;
  const indexed = new Uint8Array(width * height);
  // 5-bit RGB lookup cache for speed
  const cache = new Int16Array(32768).fill(-1);

  for (let p = 0, i = 0; i < indexed.length; i++, p += 4) {
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    let best = cache[key];
    if (best === -1) {
      let bestDist = Infinity;
      for (let c = 0; c < 256; c++) {
        const dr = r - GLOBAL_PALETTE[c * 3];
        const dg = g - GLOBAL_PALETTE[c * 3 + 1];
        const db = b - GLOBAL_PALETTE[c * 3 + 2];
        const dist = dr * dr * 2 + dg * dg * 4 + db * db * 3;
        if (dist < bestDist) {
          bestDist = dist;
          best = c;
          if (dist === 0) break;
        }
      }
      cache[key] = best;
    }
    indexed[i] = best;
  }
  return indexed;
}

function lzwEncode(indexedPixels, minCodeSize = 8) {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  const out = [];
  let bitBuffer = 0;
  let bitCount = 0;
  const subBlock = [];

  function flushSubBlock() {
    if (subBlock.length === 0) return;
    out.push(subBlock.length);
    for (let i = 0; i < subBlock.length; i++) out.push(subBlock[i]);
    subBlock.length = 0;
  }

  function writeCode(code, size) {
    bitBuffer |= code << bitCount;
    bitCount += size;
    while (bitCount >= 8) {
      subBlock.push(bitBuffer & 0xff);
      bitBuffer >>= 8;
      bitCount -= 8;
      if (subBlock.length === 255) flushSubBlock();
    }
  }

  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  const dict = new Map();

  function resetDict() {
    dict.clear();
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
  }

  writeCode(clearCode, codeSize);

  if (indexedPixels.length > 0) {
    let prefix = indexedPixels[0];
    for (let i = 1; i < indexedPixels.length; i++) {
      const k = indexedPixels[i];
      const key = (prefix << 8) | k;
      const found = dict.get(key);
      if (found !== undefined) {
        prefix = found;
      } else {
        writeCode(prefix, codeSize);
        if (nextCode < 4096) {
          dict.set(key, nextCode++);
          if (nextCode > (1 << codeSize) && codeSize < 12) {
            codeSize++;
          }
        } else {
          writeCode(clearCode, codeSize);
          resetDict();
        }
        prefix = k;
      }
    }
    writeCode(prefix, codeSize);
  }

  writeCode(eoiCode, codeSize);
  if (bitCount > 0) {
    subBlock.push(bitBuffer & 0xff);
  }
  flushSubBlock();
  out.push(0x00); // block terminator
  return out;
}

/**
 * Encodes an array of canvases (all same width/height) into a looping GIF89a Blob.
 * @param {HTMLCanvasElement[]} canvases
 * @param {number} delayMs - frame delay in milliseconds (e.g., 700)
 * @returns {Blob}
 */
export function encodeAnimatedGif(canvases, delayMs = 700) {
  if (!canvases || canvases.length === 0) {
    throw new Error('No frames to encode');
  }
  const width = canvases[0].width;
  const height = canvases[0].height;
  const delayCs = Math.max(2, Math.round(delayMs / 10)); // centiseconds

  const bytes = [];
  const pushStr = (s) => {
    for (let i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i));
  };
  const pushU16 = (v) => {
    bytes.push(v & 0xff, (v >> 8) & 0xff);
  };

  // Header
  pushStr('GIF89a');

  // Logical Screen Descriptor
  pushU16(width);
  pushU16(height);
  bytes.push(0xf7); // Global color table flag (1), color res (7), sort (0), size (7 -> 256 colors)
  bytes.push(0x00); // Background color index
  bytes.push(0x00); // Pixel aspect ratio

  // Global Color Table (256 * 3 bytes)
  for (let i = 0; i < GLOBAL_PALETTE.length; i++) {
    bytes.push(GLOBAL_PALETTE[i]);
  }

  // Netscape 2.0 Application Extension (infinite loop)
  bytes.push(0x21, 0xff, 0x0b);
  pushStr('NETSCAPE2.0');
  bytes.push(0x03, 0x01, 0x00, 0x00, 0x00);

  for (const canvas of canvases) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const imgData = ctx.getImageData(0, 0, width, height);
    const indexed = quantizeFrame(imgData);

    // Graphic Control Extension
    bytes.push(0x21, 0xf9, 0x04, 0x04);
    pushU16(delayCs);
    bytes.push(0x00, 0x00);

    // Image Descriptor
    bytes.push(0x2c);
    pushU16(0); // left
    pushU16(0); // top
    pushU16(width);
    pushU16(height);
    bytes.push(0x00); // no local color table

    // Image Data
    bytes.push(8); // LZW min code size
    const compressed = lzwEncode(indexed, 8);
    for (let i = 0; i < compressed.length; i++) {
      bytes.push(compressed[i]);
    }
  }

  // Trailer
  bytes.push(0x3b);

  return new Blob([new Uint8Array(bytes)], { type: 'image/gif' });
}
