#!/usr/bin/env node
/**
 * Generates ultra-crisp 64-bit / Hi-Bit pixel-driven 9-slice UI frame PNGs
 * (128x128 & 96x96 native resolution — fine 1px filigree, faceted corner gems,
 * hammered iron & antique gold bevel shading, and carved rune stone altars).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT_DIR = path.resolve('src/assets/ui');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * stride] = 0;
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function hex(str, alpha = 255) {
  const clean = str.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
    alpha,
  ];
}

function mix(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
    Math.round(a[3] + (b[3] - a[3]) * t),
  ];
}

function hash2d(x, y) {
  let n = (x * 374761393 + y * 668265263) ^ 0x5bf03635;
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

class HiBitImg {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.buf = Buffer.alloc(w * h * 4);
  }

  blend(x, y, color) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.w || iy >= this.h) return;
    const a = color[3] / 255;
    if (a <= 0) return;
    const idx = (iy * this.w + ix) * 4;
    if (a >= 1 || this.buf[idx + 3] === 0) {
      this.buf[idx] = color[0];
      this.buf[idx + 1] = color[1];
      this.buf[idx + 2] = color[2];
      this.buf[idx + 3] = color[3];
      return;
    }
    const dstA = this.buf[idx + 3] / 255;
    const outA = a + dstA * (1 - a);
    this.buf[idx] = Math.round((color[0] * a + this.buf[idx] * dstA * (1 - a)) / outA);
    this.buf[idx + 1] = Math.round((color[1] * a + this.buf[idx + 1] * dstA * (1 - a)) / outA);
    this.buf[idx + 2] = Math.round((color[2] * a + this.buf[idx + 2] * dstA * (1 - a)) / outA);
    this.buf[idx + 3] = Math.round(outA * 255);
  }

  sym4(x, y, color) {
    this.blend(x, y, color);
    this.blend(this.w - 1 - x, y, color);
    this.blend(x, this.h - 1 - y, color);
    this.blend(this.w - 1 - x, this.h - 1 - y, color);
  }

  save(filename) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(
      path.join(OUT_DIR, filename),
      encodePng(this.w, this.h, this.buf)
    );
  }
}

/**
 * Generates an intricate 64-bit hi-bit sculpted frame with:
 * - Chamfered multi-step corners (organic silhouette, no harsh box corners)
 * - Smooth brushed-metal / carved-stone directional lighting bevel
 * - Subtle 1px micro-grain & inlaid filigree channel
 * - Faceted glowing crystal corner gems set into ornate metallic clasps
 */
function buildHiBitFrame(size, pal, opts = {}) {
  const img = new HiBitImg(size, size);
  const ink = hex('#05060b');
  const dark = hex(pal.dark);
  const mid = hex(pal.mid);
  const light = hex(pal.light);
  const spec = hex(pal.spec);
  const trim = hex(pal.trim);
  const gemDark = hex(pal.gemDark ?? pal.trim);
  const gemMid = hex(pal.gemMid ?? pal.spec);
  const gemHi = hex('#ffffff');

  const borderW = opts.borderW ?? 11;
  const notch = opts.notch ?? 7;
  const hasFill = Boolean(pal.fillTop);
  const fillTop = hasFill ? hex(pal.fillTop, pal.fillAlpha ?? 238) : null;
  const fillBot = hasFill ? hex(pal.fillBot ?? pal.fillTop, pal.fillAlpha ?? 238) : null;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = Math.min(x, size - 1 - x);
      const dy = Math.min(y, size - 1 - y);
      const cDist = dx + dy;

      if (cDist < notch) continue;

      const inBorder = dx < borderW || dy < borderW;
      if (!inBorder) {
        if (hasFill) {
          const v = y / (size - 1);
          let col = mix(fillTop, fillBot, v);
          // Fine hi-bit stone/slate micro-dither texture
          const n = (hash2d(x, y) - 0.5) * 14;
          // Soft inner ambient occlusion shadow right inside the carved frame
          const innerDist = Math.min(dx - borderW, dy - borderW);
          const ao = innerDist < 6 ? (6 - innerDist) * 4.5 : 0;
          col = [
            Math.max(0, Math.min(255, Math.round(col[0] + n - ao))),
            Math.max(0, Math.min(255, Math.round(col[1] + n - ao))),
            Math.max(0, Math.min(255, Math.round(col[2] + n - ao))),
            col[3],
          ];
          img.blend(x, y, col);
        }
        continue;
      }

      // Crisp 1px dark outer & inner outline
      if (dx === 0 || dy === 0 || cDist === notch) {
        img.blend(x, y, ink);
        continue;
      }
      if (dx === borderW - 1 || dy === borderW - 1) {
        img.blend(x, y, ink);
        continue;
      }

      const dEdge = Math.min(dx, dy);
      const isTopLeft = y < borderW || x < borderW;
      const grain = (hash2d(x, y) - 0.5) * 16;

      // Sculpted multi-ring metallic/stone bevel
      let base;
      if (dEdge === 1) {
        base = isTopLeft ? spec : dark;
      } else if (dEdge === 2) {
        base = isTopLeft ? light : mix(dark, mid, 0.4);
      } else if (dEdge === borderW - 2) {
        base = isTopLeft ? dark : light;
      } else if (dEdge === Math.floor(borderW / 2)) {
        // Recessed filigree inlay channel with fine rhythmic notches
        const along = dx < dy ? y : x;
        base = along % 8 < 2 ? dark : trim;
      } else {
        const t = dEdge / borderW;
        base = mix(isTopLeft ? light : mid, dark, t * 0.65);
      }

      img.blend(x, y, [
        Math.max(0, Math.min(255, Math.round(base[0] + grain))),
        Math.max(0, Math.min(255, Math.round(base[1] + grain))),
        Math.max(0, Math.min(255, Math.round(base[2] + grain))),
        255,
      ]);
    }
  }

  // Ornate sculpted corner medallions & faceted glowing crystal gems
  if (opts.cornerGems !== false) {
    const cx = borderW - 1;
    const cy = borderW - 1;
    const claspR = opts.claspRadius ?? 7;

    for (let y = 1; y <= cx + claspR; y += 1) {
      for (let x = 1; x <= cy + claspR; x += 1) {
        if (x + y <= notch) continue;
        const dist = Math.hypot(x - cx, y - cy);
        if (dist > claspR) continue;

        if (dist > claspR - 1.1) {
          img.sym4(x, y, ink);
        } else if (dist > claspR - 2.6) {
          const hiSide = x + y < cx + cy;
          img.sym4(x, y, hiSide ? spec : trim);
        } else if (dist > claspR - 3.6) {
          img.sym4(x, y, ink);
        } else {
          // Faceted glowing jewel inside the corner clasp
          const facet = (x - cx) + (y - cy);
          if (facet < -1.5) img.sym4(x, y, gemHi);
          else if (facet < 1.2) img.sym4(x, y, gemMid);
          else img.sym4(x, y, gemDark);
        }
      }
    }
  }

  // Fine engraved rune accents along the center of each border side
  if (opts.edgeRuneColor) {
    const rune = hex(opts.edgeRuneColor);
    const runeGlow = hex(opts.edgeRuneColor, 110);
    const midPt = Math.floor(size / 2);
    const band = Math.floor(borderW / 2);
    for (let k = -4; k <= 4; k += 1) {
      const col = Math.abs(k) <= 2 ? rune : runeGlow;
      img.blend(midPt + k, band, col);
      img.blend(midPt + k, size - 1 - band, col);
      img.blend(band, midPt + k, col);
      img.blend(size - 1 - band, midPt + k, col);
    }
    img.blend(midPt, band, hex('#ffffff'));
    img.blend(midPt, size - 1 - band, hex('#ffffff'));
    img.blend(band, midPt, hex('#ffffff'));
    img.blend(size - 1 - band, midPt, hex('#ffffff'));
  }

  return img;
}

// 1. Hi-Bit Carved Obsidian & Antique Gold Colosseum Arena Frame (128x128, hollow center)
buildHiBitFrame(
  128,
  {
    dark: '#1b2033',
    mid: '#3e4a6e',
    light: '#7e90bf',
    spec: '#c9d7fa',
    trim: '#c9932e',
    gemDark: '#104f9e',
    gemMid: '#3ad4ff',
  },
  { borderW: 15, notch: 10, claspRadius: 9, edgeRuneColor: '#ffd454' }
).save('arena_frame.png');

// 2. Hi-Bit Forged Iron RPG Window Panel (96x96)
buildHiBitFrame(
  96,
  {
    dark: '#1a2033',
    mid: '#3b476b',
    light: '#7889b8',
    spec: '#b8c8f2',
    trim: '#b88628',
    gemDark: '#164d8f',
    gemMid: '#4cc9ff',
    fillTop: '#171c2e',
    fillBot: '#0e1220',
    fillAlpha: 242,
  },
  { borderW: 10, notch: 6, claspRadius: 6.5 }
).save('panel_iron.png');

// 3. Hi-Bit Gilded Champion Panel (96x96)
buildHiBitFrame(
  96,
  {
    dark: '#4a2e08',
    mid: '#b8821d',
    light: '#f5c956',
    spec: '#fff7c2',
    trim: '#ffd866',
    gemDark: '#0f6a9e',
    gemMid: '#5cf0ff',
    fillTop: '#1d2136',
    fillBot: '#111424',
    fillAlpha: 245,
  },
  { borderW: 10, notch: 6, claspRadius: 6.5, edgeRuneColor: '#5cf0ff' }
).save('panel_gold.png');

// 4. Hi-Bit Carved Obsidian Summoning Altar Tile (96x96 — recessed stone with arcane corners)
buildHiBitFrame(
  96,
  {
    dark: '#121626',
    mid: '#2b3554',
    light: '#596b9e',
    spec: '#94a8de',
    trim: '#3a578f',
    gemDark: '#143b73',
    gemMid: '#4da3ff',
    fillTop: '#0d1221',
    fillBot: '#090c17',
    fillAlpha: 165,
  },
  { borderW: 8, notch: 7, claspRadius: 5.5, edgeRuneColor: '#4da3ff' }
).save('slot_empty.png');

// 5. Hi-Bit Luminous Emerald/Gold Target Rune Tile (96x96)
buildHiBitFrame(
  96,
  {
    dark: '#0c401c',
    mid: '#239e46',
    light: '#69f088',
    spec: '#d6ffde',
    trim: '#ffd859',
    gemDark: '#a67408',
    gemMid: '#ffe866',
    fillTop: '#123620',
    fillBot: '#0a1f13',
    fillAlpha: 185,
  },
  { borderW: 8, notch: 7, claspRadius: 5.5, edgeRuneColor: '#ffe866' }
).save('slot_target.png');

// 6. Hi-Bit Collectible Card Frame — Forged Steel (96x96, hollow center)
buildHiBitFrame(
  96,
  {
    dark: '#181e2e',
    mid: '#445175',
    light: '#8b9cc9',
    spec: '#d4e0ff',
    trim: '#6e7da8',
    gemDark: '#233b6e',
    gemMid: '#6ea8ff',
  },
  { borderW: 8, notch: 6, claspRadius: 5.2 }
).save('card_frame_iron.png');

// 7. Hi-Bit Collectible Card Frame — Ornate Gold (96x96, hollow center)
buildHiBitFrame(
  96,
  {
    dark: '#4d3007',
    mid: '#c48b20',
    light: '#fad05c',
    spec: '#fff7c4',
    trim: '#ffdf73',
    gemDark: '#14629c',
    gemMid: '#59ecff',
  },
  { borderW: 8, notch: 6, claspRadius: 5.5 }
).save('card_frame_gold.png');

// 8–11. Hi-Bit Sculpted Metallic Buttons (64x64)
buildHiBitFrame(
  64,
  {
    dark: '#14192b',
    mid: '#34426e',
    light: '#768bc7',
    spec: '#c7d6ff',
    trim: '#566aa3',
    fillTop: '#293459',
    fillBot: '#18203b',
    fillAlpha: 255,
  },
  { borderW: 6, notch: 4, cornerGems: false }
).save('btn_steel.png');

buildHiBitFrame(
  64,
  {
    dark: '#470a11',
    mid: '#b01c2c',
    light: '#f56271',
    spec: '#ffc7cd',
    trim: '#e03a4b',
    fillTop: '#cc2334',
    fillBot: '#80111c',
    fillAlpha: 255,
  },
  { borderW: 6, notch: 4, cornerGems: false }
).save('btn_crimson.png');

buildHiBitFrame(
  64,
  {
    dark: '#4f3004',
    mid: '#c78816',
    light: '#ffe06e',
    spec: '#fff8cf',
    trim: '#f0b835',
    fillTop: '#f0b735',
    fillBot: '#b3750e',
    fillAlpha: 255,
  },
  { borderW: 6, notch: 4, cornerGems: false }
).save('btn_gold.png');

buildHiBitFrame(
  64,
  {
    dark: '#0a3b17',
    mid: '#1f963d',
    light: '#6bf088',
    spec: '#d4ffdd',
    trim: '#36c959',
    fillTop: '#2db84e',
    fillBot: '#166e2c',
    fillAlpha: 255,
  },
  { borderW: 6, notch: 4, cornerGems: false }
).save('btn_emerald.png');

console.log('Generated 11 hi-bit 64-bit sculpted UI frames in src/assets/ui/');
