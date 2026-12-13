/**
 * Phase 2 — Live Neo Geo Pixel-Art Cruncher & Optional CRT Scanline Controller.
 * Downscales any high-res card/portrait/arena image onto a crisp low-res pixel
 * grid with ordered 4x4 Bayer dithering + Neo Geo color quantization, then
 * caches the resulting data URL for instant nearest-neighbor rendering.
 */

const CRT_STORAGE_KEY = 'card_battler_crt_v1';

const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

const crunchCache = new Map<string, Promise<string>>();

export function isCrtEnabled(): boolean {
  try {
    return window.localStorage.getItem(CRT_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setCrtEnabled(enabled: boolean): void {
  document.body.classList.toggle('crt-mode', enabled);
  try {
    window.localStorage.setItem(CRT_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors in restricted browsing contexts
  }
}

export function syncCrtFromStorage(): boolean {
  const enabled = isCrtEnabled();
  document.body.classList.toggle('crt-mode', enabled);
  return enabled;
}

/**
 * Downscales an image URL to `gridSize x gridSize` pixels with Neo Geo
 * ordered Bayer dithering, contrast punch, and palette quantization.
 */
export function crunchImageToPixelDataUrl(
  srcUrl: string,
  gridSize = 64,
  levels = 6
): Promise<string> {
  const key = `${srcUrl}::${gridSize}::${levels}`;
  const existing = crunchCache.get(key);
  if (existing) {
    return existing;
  }

  const job = new Promise<string>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = Math.max(16, Math.round(gridSize));
        const aspect =
          img.naturalWidth > 0 && img.naturalHeight > 0
            ? img.naturalHeight / img.naturalWidth
            : 1;
        const h = Math.max(16, Math.round(w * aspect));

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(srcUrl);
          return;
        }

        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(img, 0, 0, w, h);

        const imgData = ctx.getImageData(0, 0, w, h);
        const data = imgData.data;
        const step = 255 / Math.max(1, levels - 1);
        const ditherSpread = step * 0.48;

        for (let y = 0; y < h; y += 1) {
          for (let x = 0; x < w; x += 1) {
            const idx = (y * w + x) * 4;
            if (data[idx + 3] < 16) continue;

            // Ordered 4x4 Bayer threshold centered in [-0.5, 0.5]
            const bayer = BAYER_4X4[y & 3][x & 3] / 16 - 0.5;
            const offset = bayer * ditherSpread;

            // Subtle Neo Geo arcade contrast & warm saturation kick
            let r = (data[idx] - 128) * 1.14 + 128;
            let g = (data[idx + 1] - 128) * 1.14 + 128;
            let b = (data[idx + 2] - 128) * 1.14 + 128;

            const luma = 0.299 * r + 0.587 * g + 0.114 * b;
            r = luma + (r - luma) * 1.18 + offset;
            g = luma + (g - luma) * 1.18 + offset;
            b = luma + (b - luma) * 1.18 + offset;

            data[idx] = Math.max(0, Math.min(255, Math.round(r / step) * step));
            data[idx + 1] = Math.max(0, Math.min(255, Math.round(g / step) * step));
            data[idx + 2] = Math.max(0, Math.min(255, Math.round(b / step) * step));
          }
        }

        ctx.putImageData(imgData, 0, 0);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(srcUrl);
      }
    };
    img.onerror = () => resolve(srcUrl);
    img.src = srcUrl;
  });

  crunchCache.set(key, job);
  return job;
}
