#!/usr/bin/env node
/**
 * High-Craft Metal Slug / CPS-2 Pixel-Art Spritesheet Assembler
 * Supports BOTH:
 *   1) Individual poses: --idle <p> [--idle2 <p>] [--windup <p>] --attack <p> --hurt <p>
 *   2) Single 3-pose horizontal strip: --strip <p> (LEFT=Idle, CENTER=Attack, RIGHT=Hurt)
 *
 * Supports selectable chroma-key background: --key green | magenta | cyan (default: green)
 * Outputs a razor-crisp, foot-aligned, ink-outlined 80x80 x 12-frame (320x240) RGBA PNG.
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

function makeKeyPredicates(keyColor) {
  if (keyColor === 'magenta') {
    return {
      isBg: (r, g, b) => r > 115 && b > 115 && Math.min(r, b) - g > 38 && r > g * 1.3 && b > g * 1.3,
      isStrictInterior: (r, g, b) => r > 155 && b > 155 && Math.min(r, b) - g > 72 && Math.abs(r - b) < 60,
      isFringe: (r, g, b) => r > 85 && b > 85 && Math.min(r, b) - g > 22,
      decontaminate: (data, idx) => {
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        if (r > g + 20 && b > g + 20 && Math.abs(r - b) < 55) {
          const cap = Math.min(r, b, g + 16);
          data[idx] = Math.min(r, cap + 14);
          data[idx + 2] = Math.min(b, cap + 14);
        }
      },
    };
  }
  if (keyColor === 'cyan') {
    return {
      isBg: (r, g, b) => g > 115 && b > 115 && Math.min(g, b) - r > 38 && g > r * 1.3 && b > r * 1.3,
      isStrictInterior: (r, g, b) => g > 155 && b > 155 && Math.min(g, b) - r > 72 && Math.abs(g - b) < 60,
      isFringe: (r, g, b) => g > 85 && b > 85 && Math.min(g, b) - r > 22,
      decontaminate: (data, idx) => {
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        if (g > r + 24 && b > r + 24 && Math.abs(g - b) < 50) {
          const cap = Math.min(g, b, r + 18);
          data[idx + 1] = Math.min(g, cap + 14);
          data[idx + 2] = Math.min(b, cap + 14);
        }
      },
    };
  }
  // Default: chroma green (#00FF00)
  return {
    isBg: (r, g, b) => {
      const maxRB = Math.max(r, b);
      return g > 105 && g - maxRB > 36 && g > maxRB * 1.24;
    },
    isStrictInterior: (r, g, b) => {
      const maxRB = Math.max(r, b);
      return g > 155 && g - maxRB > 65 && g > maxRB * 1.45;
    },
    isFringe: (r, g, b) => {
      const maxRB = Math.max(r, b);
      return g > 85 && g - maxRB > 20;
    },
    decontaminate: (data, idx) => {
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      if (g > r + 12 && g > b + 12) {
        data[idx + 1] = Math.min(g, Math.max(r, b));
      }
    },
  };
}

function keyOutChroma(img, keyColor = 'green') {
  const { w, h, data } = img;
  const total = w * h;
  const isBg = new Uint8Array(total);
  const visited = new Uint8Array(total);
  const pred = makeKeyPredicates(keyColor);

  const queue = new Int32Array(total);
  let qHead = 0;
  let qTail = 0;

  const tryPush = (x, y) => {
    const pos = y * w + x;
    if (visited[pos]) return;
    visited[pos] = 1;
    const idx = pos * 4;
    if (pred.isBg(data[idx], data[idx + 1], data[idx + 2])) {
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

  for (let pos = 0; pos < total; pos += 1) {
    if (isBg[pos]) continue;
    const idx = pos * 4;
    if (pred.isStrictInterior(data[idx], data[idx + 1], data[idx + 2])) {
      isBg[pos] = 1;
    }
  }

  const erodeMask = new Uint8Array(isBg);
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const pos = y * w + x;
      if (isBg[pos]) continue;
      if (isBg[pos - 1] || isBg[pos + 1] || isBg[pos - w] || isBg[pos + w]) {
        const idx = pos * 4;
        if (pred.isFringe(data[idx], data[idx + 1], data[idx + 2])) {
          erodeMask[pos] = 1;
        }
      }
    }
  }

  for (let pos = 0; pos < total; pos += 1) {
    const idx = pos * 4;
    if (erodeMask[pos]) {
      data[idx] = 0;
      data[idx + 1] = 0;
      data[idx + 2] = 0;
      data[idx + 3] = 0;
    } else {
      pred.decontaminate(data, idx);
      data[idx + 3] = 255;
    }
  }
}

function cropSubImage(img, x0, x1) {
  const cw = Math.max(1, x1 - x0);
  const out = { w: cw, h: img.h, data: new Uint8Array(cw * img.h * 4) };
  for (let y = 0; y < img.h; y += 1) {
    for (let x = 0; x < cw; x += 1) {
      const sIdx = (y * img.w + (x0 + x)) * 4;
      const dIdx = (y * cw + x) * 4;
      out.data[dIdx] = img.data[sIdx];
      out.data[dIdx + 1] = img.data[sIdx + 1];
      out.data[dIdx + 2] = img.data[sIdx + 2];
      out.data[dIdx + 3] = img.data[sIdx + 3];
    }
  }
  return out;
}

/**
 * Splits a 3-pose horizontal chroma-keyed strip into 3 cleanly separated images
 * by finding the two emptiest vertical valley columns near 1/3 and 2/3 width.
 */
function splitThreePoseStrip(img) {
  const { w, h, data } = img;
  const colCounts = new Int32Array(w);
  for (let x = 0; x < w; x += 1) {
    let count = 0;
    for (let y = 0; y < h; y += 1) {
      if (data[(y * w + x) * 4 + 3] > 128) count += 1;
    }
    colCounts[x] = count;
  }

  const findBestSplit = (minFrac, maxFrac) => {
    const lo = Math.floor(w * minFrac);
    const hi = Math.floor(w * maxFrac);
    let bestX = Math.floor((lo + hi) / 2);
    let bestScore = Infinity;
    for (let x = lo; x <= hi; x += 1) {
      // Smooth 5px window so single stray sparks don't mislead the cut
      let score = 0;
      for (let dx = -2; dx <= 2; dx += 1) {
        score += colCounts[Math.max(0, Math.min(w - 1, x + dx))];
      }
      if (score < bestScore) {
        bestScore = score;
        bestX = x;
      }
    }
    return bestX;
  };

  const cut1 = findBestSplit(0.24, 0.44);
  const cut2 = findBestSplit(0.56, 0.76);
  return [
    cropSubImage(img, 0, cut1),
    cropSubImage(img, cut1, cut2),
    cropSubImage(img, cut2, w),
  ];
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

function rasterizeToSpriteCell(
  img,
  targetHeightPx,
  offsetX = 0,
  offsetY = 0,
  maxWidthPx = FRAME_SIZE - 4,
  squashX = 1.0,
  squashY = 1.0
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
  const baseScale = Math.min(maxW / box.bw, maxH / box.bh);
  const dstW = Math.max(1, Math.min(FRAME_SIZE - 2, Math.round(box.bw * baseScale * squashX)));
  const dstH = Math.max(1, Math.min(FRAME_SIZE - 3, Math.round(box.bh * baseScale * squashY)));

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

      let r = Math.max(0, Math.min(255, (sumR / opaqueCount - 128) * 1.08 + 128));
      let g = Math.max(0, Math.min(255, (sumG / opaqueCount - 128) * 1.08 + 128));
      let b = Math.max(0, Math.min(255, (sumB / opaqueCount - 128) * 1.08 + 128));

      const q = (v) => Math.max(0, Math.min(255, Math.round(v / 16) * 16));
      const oIdx = (oy * FRAME_SIZE + ox) * 4;
      out.data[oIdx] = q(r);
      out.data[oIdx + 1] = q(g);
      out.data[oIdx + 2] = q(b);
      out.data[oIdx + 3] = 255;
    }
  }

  // Crisp 1px Metal Slug dark ink outline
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
        setPx(cell, cx + dx, cy + dy, isHi ? [126, 118, 144, 255] : [64, 58, 78, 255]);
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
const keyColor = args.key || 'green';
if (!args.out || (!args.strip && (!args.idle || !args.attack || !args.hurt))) {
  console.error('Usage: --strip <path> --out <path> [--key green|magenta|cyan]');
  process.exit(1);
}

const loadKeyed = (p) => {
  const img = loadImageRgba(p);
  keyOutChroma(img, keyColor);
  return img;
};

let idleImg;
let idle2Img;
let windupImg;
let attackImg;
let hurtImg;

if (args.strip) {
  const stripImg = loadKeyed(args.strip);
  const [pIdle, pAttack, pHurt] = splitThreePoseStrip(stripImg);
  idleImg = pIdle;
  idle2Img = pIdle;
  windupImg = pIdle;
  attackImg = pAttack;
  hurtImg = pHurt;
} else {
  idleImg = loadKeyed(args.idle);
  idle2Img = args.idle2 ? loadKeyed(args.idle2) : idleImg;
  windupImg = args.windup ? loadKeyed(args.windup) : idle2Img;
  attackImg = loadKeyed(args.attack);
  hurtImg = loadKeyed(args.hurt);
}

const isStrip = Boolean(args.strip);

// Row 0: IDLE (4 bouncy Metal Slug arcade frames)
const idleF0 = rasterizeToSpriteCell(idleImg, 70, 0, 0, 74, 1.0, 1.0);
const idleF1 = rasterizeToSpriteCell(
  idle2Img,
  70,
  0,
  1,
  76,
  isStrip ? 1.06 : 1.0,
  isStrip ? 0.93 : 1.0
);
const idleF2 = rasterizeToSpriteCell(
  idleImg,
  72,
  1,
  -3,
  74,
  isStrip ? 0.96 : 1.0,
  isStrip ? 1.04 : 1.0
);
const idleF3 = rasterizeToSpriteCell(
  idle2Img,
  70,
  0,
  0,
  74,
  isStrip ? 1.02 : 1.0,
  isStrip ? 0.98 : 1.0
);
drawEmberSpark(idleF2, 16, 14, true);
drawEmberSpark(idleF3, 62, 18, false);

// Row 1: ATTACK (Coiled Wind-Up -> Full Attack Pose -> Smoke Follow-Through -> Recoil)
const atkF0 = rasterizeToSpriteCell(
  windupImg,
  68,
  -4,
  1,
  76,
  isStrip ? 1.08 : 1.0,
  isStrip ? 0.9 : 1.0
);
drawEmberSpark(atkF0, 52, 34, true);
drawEmberSpark(atkF0, 58, 42, false);

const atkF1 = rasterizeToSpriteCell(attackImg, 74, 1, -2, 78, 1.0, 1.0);
drawEmberSpark(atkF1, 70, 18, true);
drawEmberSpark(atkF1, 72, 48, true);

const atkF2 = rasterizeToSpriteCell(attackImg, 74, 3, 0, 78, 1.02, 0.98);
drawSmokePuff(atkF2, 68, 28, 4);
drawSmokePuff(atkF2, 64, 54, 3);

const atkF3 = rasterizeToSpriteCell(idleImg, 70, -1, 0, 74, 1.0, 1.0);
drawSmokePuff(atkF3, 64, 40, 3);

// Row 2: HURT (1-Frame White Flash -> Knockback -> Skid Dust -> Recovery)
const hurtBase = rasterizeToSpriteCell(hurtImg, 72, -2, -1, 76, 1.0, 1.0);
const hurtF0 = makeWhiteFlashCopy(hurtBase);
drawHitStarburst(hurtF0, 52, 36, 7);

const hurtF1 = rasterizeToSpriteCell(hurtImg, 72, -3, 0, 76, 1.0, 1.0);
drawHitStarburst(hurtF1, 56, 34, 5);
drawSmokePuff(hurtF1, 60, 24, 3);

const hurtF2 = rasterizeToSpriteCell(hurtImg, 69, -5, 2, 76, 1.04, 0.94);
drawSmokePuff(hurtF2, 22, 70, 4);
drawSmokePuff(hurtF2, 46, 70, 3);

const hurtF3 = rasterizeToSpriteCell(idle2Img, 70, -1, 0, 74, 1.0, 1.0);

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
console.log(`Built Metal Slug sheet (${keyColor} key): ${outPath} (${SHEET_W}x${SHEET_H})`);
