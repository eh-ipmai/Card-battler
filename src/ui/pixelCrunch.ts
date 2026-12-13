/**
 * Phase 2 — Global Neo Geo Pixel-Art Cruncher & Optional CRT Scanline Controller.
 * Downscales card art, portraits, standees, and the arena floor onto crisp
 * low-res pixel grids with 4x4 Bayer dithering + Neo Geo palette quantization,
 * keeping a synchronous memory cache so re-renders never flicker.
 */

const CRT_STORAGE_KEY = 'card_battler_crt_v1';
const PIXEL_CRUNCH_STORAGE_KEY = 'card_battler_pixel_crunch_v1';

const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

const crunchPromiseCache = new Map<string, Promise<string>>();
const crunchResolvedCache = new Map<string, string>();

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
 * Global Phase 2 pixel-crunch defaults to ON so every card, portrait, and
 * arena floor matches the crunchy Neo Geo / Metal Slug sprites seamlessly.
 */
export function isPixelCrunchEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(PIXEL_CRUNCH_STORAGE_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function setPixelCrunchEnabled(enabled: boolean): void {
  document.body.classList.toggle('pixel-crunch-off', !enabled);
  try {
    window.localStorage.setItem(PIXEL_CRUNCH_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

export function syncVisualModesFromStorage(): { crt: boolean; pixelCrunch: boolean } {
  const crt = syncCrtFromStorage();
  const pixelCrunch = isPixelCrunchEnabled();
  document.body.classList.toggle('pixel-crunch-off', !pixelCrunch);
  return { crt, pixelCrunch };
}

export function getCachedCrunchUrl(
  srcUrl: string,
  gridSize = 64,
  levels = 6
): string | null {
  return crunchResolvedCache.get(`${srcUrl}::${gridSize}::${levels}`) ?? null;
}

/**
 * Downscales an image URL to `gridSize` px wide with Neo Geo ordered 4x4
 * Bayer dithering, contrast punch, and palette quantization.
 */
export function crunchImageToPixelDataUrl(
  srcUrl: string,
  gridSize = 64,
  levels = 6
): Promise<string> {
  const key = `${srcUrl}::${gridSize}::${levels}`;
  const resolved = crunchResolvedCache.get(key);
  if (resolved) {
    return Promise.resolve(resolved);
  }
  const existing = crunchPromiseCache.get(key);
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

            const bayer = BAYER_4X4[y & 3][x & 3] / 16 - 0.5;
            const offset = bayer * ditherSpread;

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
        const out = canvas.toDataURL('image/png');
        crunchResolvedCache.set(key, out);
        resolve(out);
      } catch {
        resolve(srcUrl);
      }
    };
    img.onerror = () => resolve(srcUrl);
    img.src = srcUrl;
  });

  crunchPromiseCache.set(key, job);
  return job;
}

/**
 * Hydrates all `<img data-crunch-src="...">` elements inside `root` with their
 * 64px Neo Geo Bayer-dithered data URLs (or restores originals when disabled).
 */
export function hydratePixelCrunchedImages(root: HTMLElement): void {
  const enabled = isPixelCrunchEnabled();
  const imgs = root.querySelectorAll<HTMLImageElement>('img[data-crunch-src]');
  imgs.forEach((img) => {
    const raw = img.dataset.crunchSrc;
    if (!raw) return;
    if (!enabled) {
      if (img.getAttribute('src') !== raw) {
        img.src = raw;
      }
      img.classList.remove('is-pixel-crunched');
      return;
    }

    img.classList.add('is-pixel-crunched');
    const grid = Number(img.dataset.crunchGrid || '64');
    const levels = Number(img.dataset.crunchLevels || '6');
    const cached = getCachedCrunchUrl(raw, grid, levels);
    if (cached) {
      if (img.src !== cached) {
        img.src = cached;
      }
      return;
    }
    void crunchImageToPixelDataUrl(raw, grid, levels).then((dataUrl) => {
      if (img.isConnected && isPixelCrunchEnabled()) {
        img.src = dataUrl;
      }
    });
  });
}
