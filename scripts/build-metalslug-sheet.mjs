#!/usr/bin/env node
/**
 * High-Craft Metal Slug / CPS-2 Pixel-Art Spritesheet Assembler
 * Converts chroma-keyed (#00FF00) AI-painted pixel poses into a razor-crisp,
 * foot-aligned, ink-outlined 80x80 x 12-frame (320x240) transparent RGBA PNG.
 *
 * Usage:
 *   node scripts/build-metalslug-sheet.mjs \
 *     --idle <path> --idle2 <path> --windup <path> --attack <path> --hurt <path> \
 *     --out public/assets/sprites/fire_001_metalslug.png
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const FRAME_SIZE = 80;
const COLS = 4;
const ROWS = 3;
const SHEET_W = FRAME_SIZE * COLS;
const SHEET_H = FRAME_SIZE * ROWS;

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i += 2) {
    const key = argv[i]?.replace(/^--/, '');
    const val = argv[i + 1];
    if (key && val) args[key] = val;
  }
  return args;
}

/**
 * Uses ImageMagick to decode any JPG/PNG to raw 8-bit RGBA bytes + dimensions.
 */
function loadImageRgba(filePath) {
  const dimOut = execFileSync('magick', ['identify', '-format', '%w %h', filePath], {
    encoding: 'utf8',
  }).trim();
  const [w, h] = dimOut.split(/\s+/).map(Number);
  const raw = execFileSync('magick', [filePath, '-depth', '8', 'rgba:-'], {
    maxBuffer: 64 * 1024 * 1024,
  });
  return { w, h, data: new Uint8Array(raw) };
}

/**
 * Flood-fills chroma-key green from image edges + strips enclosed green cavities
 * + performs green-spill decontamination on boundary pixels.
 */
function keyOutChromaGreen(img) {
  const { w, h, data } = img;
  const total = w * h;
  const isBg = new Uint8Array(total);
  const visited = new Uint8Array(total);

  const isGreenBg = (idx) => {
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const maxRB = Math.max(r, b);
    // Pure or JPEG-compressed bright chroma green
    return g > 105 && g - maxRB > 36 && g > maxRB * 1.24;
  };

  // 1. Edge flood-fill (handles anti-aliased green fringe cleanly)
  const queue = new Int32Array(total);
  let qHead = 0;
  let qTail = 0;

  const tryPush = (x, y) => {
    const pos = y * w + x;
    if (visited[pos]) return;
    visited[pos] = 1;
    if (isGreenBg(pos * 4)) {
      isBg[pos] = 1;
      queue[qTail++] = pos;
    }
  };

  for (let x = 0; x < w; x += 1) {
    tryPush(x, 0);
    tryPush(x, h - 1);
  }
  for (let y = 0; y < h; y += 1) {
    tryPush(0, y);
    tryPush(w - 1, y);
  }

  while (qHead < qTail) {
    const pos = queue[qHead++];
    const x = pos % w;
    const y = (pos - x) / w;
    if (x > 0) tryPush(x - 1, y);
    if (x < w - 1) tryPush(x + 1, y);
    if (y > 0) tryPush(x, y - 1);
    if (y < h - 1) tryPush(x, y + 1);
  }

  // 2. Also remove interior enclosed bright chroma-green pockets (e.g., inside tail loop)
  for (let pos = 0; pos < total; pos += 1) {
    if (isBg[pos]) continue;
    const idx = pos * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const maxRB = Math.max(r, b);
    if (g > 155 && g - maxRB > 65 && g > maxRB * 1.45) {
      isBg[pos] = 1;
    }
  }

  // 3. Dilate removal by 1px into noisy JPEG green halo fringe
  const erodeMask = new Uint8Array(isBg);
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const pos = y * w + x;
      if (isBg[pos]) continue;
      if (
        isBg[pos - 1] ||
        isBg[pos + 1] ||
        isBg[pos - w] ||
        isBg[pos + w]
      ) {
        const idx = pos * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const maxRB = Math.max(r, b);
        if (g > 85 && g - maxRB > 20) {
          erodeMask[pos] = 1;
        }
      }
    }
  }

  // 4. Write alpha=0 for bg & decontaminate green spill on remaining silhouette edges
  for (let pos = 0; pos < total; pos += 1) {
    const idx = pos * 4;
    if (erodeMask[pos]) {
      data[idx] = 0;
      data[idx + 1] = 0;
      data[idx + 2] = 0;
      data[idx + 3] = 0;
    } else {
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      // Ember Imp has zero green in its palette (obsidian, fire, yellow, brown)!
      // Gently clamp any green chroma bleed to max(r, b) so edges are razor-clean.
      if (g > r + 12 && g > b + 12) {
        data[idx + 1] = Math.min(g, Math.max(r, b));
      }
      data[idx + 3] = 255;
    }
  }
}

function getBoundingBox(img) {
  let minX = img.w;
  let minY = img.h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < img.h; y += 1) {
    for (let x = 0; x < img.w; x += 1) {
      if (img.data[(y * img.w + x) * 4 + 3] > 128) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return { minX, minY, maxX, maxY, bw: maxX - minX + 1, bh: maxY - minY + 1 };
}

/**
 * Downscales cropped RGBA sprite cleanly into a crisp FRAME_SIZE x FRAME_SIZE
 * pixel-art cell with hard alpha cutoff, Neo Geo contrast/quantization,
 * foot-baseline alignment, and a 1px dark ink pixel outline.
 */
function rasterizeToSpriteCell(
  img,
  targetHeightPx,
  offsetX = 0,
  offsetY = 0,
  maxWidthPx = FRAME_SIZE - 4
) {
  const box = getBoundingBox(img);
  const out = {
    w: FRAME_SIZE,
    h: FRAME_SIZE,
    data: new Uint8Array(FRAME_SIZE * FRAME_SIZE * 4),
  };
  if (box.bw <= 0 || box.bh <= 0) return out;

  const maxW = Math.min(FRAME_SIZE - 2, maxWidthPx);
  const maxH = Math.min(FRAME_SIZE - 4, targetHeightPx);
  const scale = Math.min(maxW / box.bw, maxH / box.bh);
  const dstW = Math.max(1, Math.round(box.bw * scale));
  const dstH = Math.max(1, Math.round(box.bh * scale));

  // Center horizontally, anchor feet cleanly near bottom (y = FRAME_SIZE - 3)
  const startX = Math.round((FRAME_SIZE - dstW) / 2) + offsetX;
  const startY = FRAME_SIZE - 3 - dstH + offsetY;

  for (let dy = 0; dy < dstH; dy += 1) {
    const sy0 = box.minY + (dy / dstH) * box.bh;
    const sy1 = box.minY + ((dy + 1) / dstH) * box.bh;
    const iy0 = Math.max(0, Math.floor(sy0));
    const iy1 = Math.min(img.h - 1, Math.ceil(sy1) - 1);

    for (let dx = 0; dx < dstW; dx += 1) {
      const sx0 = box.minX + (dx / dstW) * box.bw;
      const sx1 = box.minX + ((dx + 1) / dstW) * box.bw;
      const ix0 = Math.max(0, Math.floor(sx0));
      const ix1 = Math.min(img.w - 1, Math.ceil(sx1) - 1);

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let opaqueCount = 0;
      let totalCount = 0;

      for (let sy = iy0; sy <= iy1; sy += 1) {
        for (let sx = ix0; sx <= ix1; sx += 1) {
          const sIdx = (sy * img.w + sx) * 4;
          totalCount += 1;
          if (img.data[sIdx + 3] > 128) {
            sumR += img.data[sIdx];
            sumG += img.data[sIdx + 1];
            sumB += img.data[sIdx + 2];
            opaqueCount += 1;
          }
        }
      }

      if (totalCount === 0 || opaqueCount / totalCount < 0.42) continue;

      const ox = startX + dx;
      const oy = startY + dy;
      if (ox < 1 || oy < 1 || ox >= FRAME_SIZE - 1 || oy >= FRAME_SIZE - 1) continue;

      // Crisp 32-bit arcade quantization (step of 16 keeps rich cel shading without mud)
      let r = sumR / opaqueCount;
      let g = sumG / opaqueCount;
      let b = sumB / opaqueCount;

      // Slight Neo Geo saturation & contrast boost
      r = Math.max(0, Math.min(255, (r - 128) * 1.08 + 128));
      g = Math.max(0, Math.min(255, (g - 128) * 1.08 + 128));
      b = Math.max(0, Math.min(255, (b - 128) * 1.08 + 128));

      const q = (v) => Math.max(0, Math.min(255, Math.round(v / 16) * 16));
      const oIdx = (oy * FRAME_SIZE + ox) * 4;
      out.data[oIdx] = q(r);
      out.data[oIdx + 1] = q(g);
      out.data[oIdx + 2] = q(b);
      out.data[oIdx + 3] = 255;
    }
  }

  // Crisp 1px Metal Slug dark ink outline around any silhouette pixel touching alpha=0
  const copy = new Uint8Array(out.data);
  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  for (let y = 1; y < FRAME_SIZE - 1; y += 1) {
    for (let x = 1; x < FRAME_SIZE - 1; x += 1) {
      const idx = (y * FRAME_SIZE + x) * 4;
      if (copy[idx + 3] > 0) continue;
      let touches = false;
      for (const [nx, ny] of dirs) {
        if (copy[((y + ny) * FRAME_SIZE + (x + nx)) * 4 + 3] > 0) {
          touches = true;
          break;
        }
      }
      if (touches) {
        out.data[idx] = 18;
        out.data[idx + 1] = 11;
        out.data[idx + 2] = 22;
        out.data[idx + 3] = 255;
      }
    }
  }

  return out;
}

function setPx(cell, x, y, rgba) {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= cell.w || iy >= cell.h) return;
  const idx = (iy * cell.w + ix) * 4;
  cell.data[idx] = rgba[0];
  cell.data[idx + 1] = rgba[1];
  cell.data[idx + 2] = rgba[2];
  cell.data[idx + 3] = rgba[3];
}

function drawEmberSpark(cell, x, y, hot = true) {
  setPx(cell, x, y - 1, [18, 11, 22, 255]);
  setPx(cell, x, y + 2, [18, 11, 22, 255]);
  setPx(cell, x - 1, y, [18, 11, 22, 255]);
  setPx(cell, x + 2, y, [18, 11, 22, 255]);
  setPx(cell, x, y, hot ? [255, 252, 210, 255] : [255, 216, 56, 255]);
  setPx(cell, x + 1, y, [255, 134, 24, 255]);
  setPx(cell, x, y + 1, [232, 62, 24, 255]);
}

function drawSmokePuff(cell, cx, cy, r) {
  for (let dy = -r - 1; dy <= r + 1; dy += 1) {
    for (let dx = -r - 1; dx <= r + 1; dx += 1) {
      const d = Math.hypot(dx, dy);
      if (d <= r + 0.9 && d > r) {
        setPx(cell, cx + dx, cy + dy, [18, 11, 22, 255]);
      } else if (d <= r) {
        const isHi = dx < 0 && dy < 0;
        setPx(
          cell,
          cx + dx,
          cy + dy,
          isHi ? [126, 118, 144, 255] : [64, 58, 78, 255]
        );
      }
    }
  }
}

function drawHitStarburst(cell, cx, cy, r) {
  for (let i = -r; i <= r; i += 1) {
    setPx(cell, cx + i, cy, [255, 134, 24, 255]);
    setPx(cell, cx, cy + i, [255, 134, 24, 255]);
    if (Math.abs(i) <= Math.round(r * 0.7)) {
      setPx(cell, cx + i, cy + i, [255, 228, 72, 255]);
      setPx(cell, cx + i, cy - i, [255, 228, 72, 255]);
    }
  }
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      if (Math.hypot(dx, dy) <= 2.3) {
        setPx(cell, cx + dx, cy + dy, [255, 255, 240, 255]);
      }
    }
  }
}

function makeWhiteFlashCopy(cell) {
  const out = { w: cell.w, h: cell.h, data: new Uint8Array(cell.data) };
  for (let i = 0; i < out.data.length; i += 4) {
    if (out.data[i + 3] === 0) continue;
    const isInk = out.data[i] <= 24 && out.data[i + 1] <= 18 && out.data[i + 2] <= 28;
    if (isInk) continue;
    const lum = out.data[i] + out.data[i + 1] + out.data[i + 2];
    if (lum > 240) {
      out.data[i] = 255;
      out.data[i + 1] = 255;
      out.data[i + 2] = 240;
    } else {
      out.data[i] = 255;
      out.data[i + 1] = 236;
      out.data[i + 2] = 148;
    }
  }
  return out;
}

// Zero-dependency PNG encoder
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const combined = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, combined, crcBuf]);
}

function encodePng(w, h, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = w * 4;
  const raw = Buffer.alloc(h * (stride + 1));
  for (let y = 0; y < h; y += 1) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(
      raw,
      y * (stride + 1) + 1
    );
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function blitCell(sheet, cell, col, row) {
  for (let y = 0; y < FRAME_SIZE; y += 1) {
    for (let x = 0; x < FRAME_SIZE; x += 1) {
      const sIdx = (y * FRAME_SIZE + x) * 4;
      if (cell.data[sIdx + 3] === 0) continue;
      const dIdx = ((row * FRAME_SIZE + y) * SHEET_W + (col * FRAME_SIZE + x)) * 4;
      sheet.data[dIdx] = cell.data[sIdx];
      sheet.data[dIdx + 1] = cell.data[sIdx + 1];
      sheet.data[dIdx + 2] = cell.data[sIdx + 2];
      sheet.data[dIdx + 3] = cell.data[sIdx + 3];
    }
  }
}

const args = parseArgs(process.argv);
if (!args.idle || !args.attack || !args.hurt || !args.out) {
  console.error('Missing required --idle --attack --hurt --out arguments');
  process.exit(1);
}

const loadKeyed = (p) => {
  const img = loadImageRgba(p);
  keyOutChromaGreen(img);
  return img;
};

const idleImg = loadKeyed(args.idle);
const idle2Img = args.idle2 ? loadKeyed(args.idle2) : idleImg;
const windupImg = args.windup ? loadKeyed(args.windup) : idle2Img;
const attackImg = loadKeyed(args.attack);
const hurtImg = loadKeyed(args.hurt);

// Row 0: IDLE (4 expressive Metal Slug breathing/bouncing frames)
const idleF0 = rasterizeToSpriteCell(idleImg, 72, 0, 0);
drawEmberSpark(idleF0, 16, 18, true);
drawEmberSpark(idleF0, 62, 24, false);

const idleF1 = rasterizeToSpriteCell(idle2Img, 70, 0, 1);
drawEmberSpark(idleF1, 19, 13, false);
drawEmberSpark(idleF1, 60, 19, true);

const idleF2 = rasterizeToSpriteCell(idleImg, 73, 1, -2);
drawEmberSpark(idleF2, 24, 9, true);
drawEmberSpark(idleF2, 58, 13, true);
drawEmberSpark(idleF2, 14, 24, false);

const idleF3 = rasterizeToSpriteCell(idle2Img, 71, 0, 0);
drawEmberSpark(idleF3, 52, 10, true);
drawEmberSpark(idleF3, 18, 22, false);

// Row 1: ATTACK (Wind-Up -> Blazing Claw Slash -> Follow-through -> Recoil)
const atkF0 = rasterizeToSpriteCell(windupImg, 70, -2, 1, 76);
drawEmberSpark(atkF0, 50, 36, true);
drawEmberSpark(atkF0, 56, 42, true);
drawEmberSpark(atkF0, 22, 18, false);

const atkF1 = rasterizeToSpriteCell(attackImg, 74, 0, -2, 78);
drawEmberSpark(atkF1, 72, 16, true);
drawEmberSpark(atkF1, 74, 48, true);

const atkF2 = rasterizeToSpriteCell(attackImg, 74, 1, 0, 78);
drawSmokePuff(atkF2, 68, 28, 4);
drawSmokePuff(atkF2, 64, 54, 3);
drawEmberSpark(atkF2, 73, 38, true);

const atkF3 = rasterizeToSpriteCell(idleImg, 72, -1, 0, 74);
drawSmokePuff(atkF3, 64, 40, 3);
drawEmberSpark(atkF3, 58, 28, false);

// Row 2: HURT (Blinding White Flash -> Knockback -> Skid Stagger -> Recover)
const hurtBase = rasterizeToSpriteCell(hurtImg, 72, -3, -1);
const hurtF0 = makeWhiteFlashCopy(hurtBase);
drawHitStarburst(hurtF0, 52, 38, 7);

const hurtF1 = rasterizeToSpriteCell(hurtImg, 72, -4, 0);
drawHitStarburst(hurtF1, 56, 36, 5);
drawSmokePuff(hurtF1, 60, 26, 3);

const hurtF2 = rasterizeToSpriteCell(hurtImg, 69, -6, 2);
drawSmokePuff(hurtF2, 22, 70, 4);
drawSmokePuff(hurtF2, 46, 70, 3);

const hurtF3 = rasterizeToSpriteCell(idle2Img, 71, -1, 0);
drawEmberSpark(hurtF3, 38, 12, true);

const sheet = {
  w: SHEET_W,
  h: SHEET_H,
  data: new Uint8Array(SHEET_W * SHEET_H * 4),
};

const grid = [
  [idleF0, idleF1, idleF2, idleF3],
  [atkF0, atkF1, atkF2, atkF3],
  [hurtF0, hurtF1, hurtF2, hurtF3],
];

for (let r = 0; r < ROWS; r += 1) {
  for (let c = 0; c < COLS; c += 1) {
    blitCell(sheet, grid[r][c], c, r);
  }
}

const outPath = path.resolve(args.out);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, encodePng(SHEET_W, SHEET_H, sheet.data));
console.log(`Built high-craft Metal Slug sheet: ${outPath} (${SHEET_W}x${SHEET_H}, ${COLS}x${ROWS} of ${FRAME_SIZE}x${FRAME_SIZE})`);
