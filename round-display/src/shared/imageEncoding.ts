import {
  DISPLAY_HEIGHT,
  DISPLAY_RADIUS,
  DISPLAY_WIDTH,
  LayoutPreset,
  MacroSlotPage,
} from './types';
import { buildLayoutGeometry, CENTER_X, CENTER_Y } from './geometry';

export const RGB565_IMAGE_BYTES = DISPLAY_WIDTH * DISPLAY_HEIGHT * 2; // 259,200 bytes
export const IMAGE_CHUNK_RAW_BYTES = 6144; // 6KB raw -> 8,192 chars base64 (safe inside 24KB frame)

// Standard IEEE 802.3 CRC32 table (matches ESP32-S3 firmware ImageManager::crc32)
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function formatCrc32Hex(crc: number): string {
  return (crc >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

/**
 * Converts 8-bit RGB to 16-bit RGB565 (big-endian/little-endian packed by caller).
 */
export function rgb888ToRgb565(r: number, g: number, b: number): number {
  return ((r & 0xf8) << 8) | ((g & 0xfc) << 3) | (b >> 3);
}

/**
 * Encodes a 360x360 RGBA buffer into 259,200-byte RGB565 Little-Endian (matches uint16_t on ESP32-S3).
 * Pixels outside the circular display radius are masked to 0x0000 for clean edges.
 */
export function encodeRgbaToRgb565(
  rgba: Uint8ClampedArray,
  width = DISPLAY_WIDTH,
  height = DISPLAY_HEIGHT,
  circularMask = true
): Uint8Array {
  const out = new Uint8Array(width * height * 2);
  const cx = width / 2;
  const cy = height / 2;
  const r2 = (Math.min(width, height) / 2) ** 2;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      let rgb565 = 0x0000;
      if (!circularMask || (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r2) {
        const p = idx * 4;
        rgb565 = rgb888ToRgb565(rgba[p], rgba[p + 1], rgba[p + 2]);
      }
      // Little-Endian uint16_t storage for direct ESP32-S3 uint16_t* draw16bitRGBBitmap
      out[idx * 2] = rgb565 & 0xff;
      out[idx * 2 + 1] = (rgb565 >> 8) & 0xff;
    }
  }
  return out;
}

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  let binary = '';
  const step = 0x4000;
  for (let i = 0; i < bytes.length; i += step) {
    const sub = bytes.subarray(i, Math.min(i + step, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

export function base64ToUint8(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function splitRgb565IntoBase64Chunks(
  bytes: Uint8Array,
  chunkRawBytes = IMAGE_CHUNK_RAW_BYTES
): string[] {
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += chunkRawBytes) {
    const slice = bytes.subarray(offset, Math.min(offset + chunkRawBytes, bytes.length));
    chunks.push(uint8ToBase64(slice));
  }
  return chunks;
}

export function pageHasCustomVisualAssets(page: MacroSlotPage): boolean {
  if (page.backgroundImage?.dataUrl) return true;
  return page.buttons.some((b) => Boolean(b.icon?.dataUrl));
}

interface MinimalImageLike {
  width: number;
  height: number;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  src: string;
}

interface MinimalCanvasContext2D {
  fillStyle: string;
  globalAlpha: number;
  save(): void;
  restore(): void;
  beginPath(): void;
  arc(x: number, y: number, r: number, s: number, e: number): void;
  closePath(): void;
  clip(): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  drawImage(img: MinimalImageLike, dx: number, dy: number, dw: number, dh: number): void;
  getImageData(sx: number, sy: number, sw: number, sh: number): { data: Uint8ClampedArray };
}

interface MinimalCanvasLike {
  width: number;
  height: number;
  getContext(type: '2d'): MinimalCanvasContext2D | null;
}

function loadHtmlImage(dataUrl: string): Promise<MinimalImageLike> {
  const ImageCtor = (globalThis as unknown as { Image?: new () => MinimalImageLike }).Image;
  if (!ImageCtor) {
    return Promise.reject(new Error('Image API가 없는 환경입니다.'));
  }
  return new Promise((resolve, reject) => {
    const img = new ImageCtor();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('이미지를 디코딩하지 못했습니다.'));
    img.src = dataUrl;
  });
}

export interface BakedPageImageResult {
  hasVisualAsset: boolean;
  imageId: string | null;
  rgb565: Uint8Array | null;
  crc32: number;
  chunks: string[];
}

/**
 * Composites a page's background image and all button transparent PNG icons onto a 360x360 canvas,
 * then encodes to RGB565 + Base64 chunks for lossless alpha-blended rendering on ESP32-S3.
 */
export async function bakePageToRgb565(
  page: MacroSlotPage,
  fallbackBgColor: string,
  fallbackLayout: LayoutPreset
): Promise<BakedPageImageResult> {
  if (!pageHasCustomVisualAssets(page)) {
    return {
      hasVisualAsset: false,
      imageId: null,
      rgb565: null,
      crc32: 0,
      chunks: [],
    };
  }

  const doc = (globalThis as unknown as {
    document?: { createElement: (tag: string) => MinimalCanvasLike };
  }).document;

  if (!doc) {
    throw new Error('Canvas baking requires a browser/Electron renderer context.');
  }

  const canvas = doc.createElement('canvas');
  canvas.width = DISPLAY_WIDTH;
  canvas.height = DISPLAY_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D Canvas 컨텍스트를 생성할 수 없습니다.');
  }

  // 1. Fill base background color inside circular clip
  ctx.save();
  ctx.beginPath();
  ctx.arc(CENTER_X, CENTER_Y, DISPLAY_RADIUS, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  ctx.fillStyle = page.backgroundColor || fallbackBgColor || '#0F172A';
  ctx.fillRect(0, 0, DISPLAY_WIDTH, DISPLAY_HEIGHT);

  // 2. Draw background image if present
  if (page.backgroundImage?.dataUrl) {
    try {
      const bgImg = await loadHtmlImage(page.backgroundImage.dataUrl);
      ctx.drawImage(bgImg, 0, 0, DISPLAY_WIDTH, DISPLAY_HEIGHT);
    } catch {
      // Keep solid fallback background color if background image failed to decode
    }
  }

  // 3. Composite transparent PNG icons for each enabled button/zone
  const layout = page.layout || fallbackLayout || LayoutPreset.RADIAL_6_CENTER;
  const radialGeoms =
    layout === LayoutPreset.CUSTOM_ZONES ? [] : buildLayoutGeometry(layout);

  for (const btn of page.buttons) {
    if (!btn.enabled || !btn.icon?.dataUrl) continue;
    try {
      const iconImg = await loadHtmlImage(btn.icon.dataUrl);
      const scale = Math.min(2.0, Math.max(0.2, btn.icon.scale ?? 0.72));
      const offsetX = btn.icon.offsetX ?? 0;
      const offsetY = btn.icon.offsetY ?? 0;
      const opacity = Math.min(1.0, Math.max(0.1, btn.icon.opacity ?? 1.0));

      let centerX = CENTER_X;
      let centerY = CENTER_Y;
      let baseSize = 64;

      if (layout === LayoutPreset.CUSTOM_ZONES && btn.rect) {
        centerX = btn.rect.x + btn.rect.w / 2;
        centerY = btn.rect.y + btn.rect.h / 2;
        baseSize = Math.min(btn.rect.w, btn.rect.h);
      } else {
        const geom = radialGeoms.find((g) => g.slotIndex === btn.slotIndex);
        if (!geom) continue;
        centerX = geom.buttonX;
        centerY = geom.buttonY;
        baseSize = geom.buttonRadius * 1.65;
      }

      const targetMax = baseSize * scale;
      const aspect = iconImg.width / Math.max(1, iconImg.height);
      const drawW = aspect >= 1 ? targetMax : targetMax * aspect;
      const drawH = aspect >= 1 ? targetMax / aspect : targetMax;

      ctx.save();
      ctx.globalAlpha = opacity;
      ctx.drawImage(
        iconImg,
        centerX + offsetX - drawW / 2,
        centerY + offsetY - drawH / 2,
        drawW,
        drawH
      );
      ctx.restore();
    } catch {
      // Ignore broken icon asset without aborting other buttons
    }
  }

  ctx.restore();

  const imgData = ctx.getImageData(0, 0, DISPLAY_WIDTH, DISPLAY_HEIGHT);
  const rgb565 = encodeRgbaToRgb565(imgData.data, DISPLAY_WIDTH, DISPLAY_HEIGHT, true);
  const crc32 = computeCrc32(rgb565);
  const imageId = `img-${formatCrc32Hex(crc32)}`;
  const chunks = splitRgb565IntoBase64Chunks(rgb565, IMAGE_CHUNK_RAW_BYTES);

  return {
    hasVisualAsset: true,
    imageId,
    rgb565,
    crc32,
    chunks,
  };
}
