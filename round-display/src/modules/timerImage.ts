import { DISPLAY_HEIGHT, DISPLAY_WIDTH } from '../shared/types';
import { encodeRgbaToRgb565 } from '../shared/imageEncoding';

/** Center-crops an image file to a 360x360 square and returns it as a JPEG data URL. */
export async function cropImageToDisplay(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = DISPLAY_WIDTH;
  canvas.height = DISPLAY_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  const scale = Math.max(DISPLAY_WIDTH / bitmap.width, DISPLAY_HEIGHT / bitmap.height);
  const w = bitmap.width * scale;
  const h = bitmap.height * scale;
  ctx.drawImage(bitmap, (DISPLAY_WIDTH - w) / 2, (DISPLAY_HEIGHT - h) / 2, w, h);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.9);
}

/** Converts a stored 360x360 data URL into the device's circular RGB565 format. */
export async function dataUrlToRgb565(dataUrl: string): Promise<Uint8Array> {
  const image = new Image();
  image.src = dataUrl;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = DISPLAY_WIDTH;
  canvas.height = DISPLAY_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.drawImage(image, 0, 0, DISPLAY_WIDTH, DISPLAY_HEIGHT);
  return encodeRgbaToRgb565(ctx.getImageData(0, 0, DISPLAY_WIDTH, DISPLAY_HEIGHT).data);
}
