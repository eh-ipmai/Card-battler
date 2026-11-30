#!/usr/bin/env node
/**
 * Generates 256x256 hi-bit card art, Frost & Umbra mage portraits, and 128x32
 * 4-frame sprite sheets so all 5 factions (Tech, Fire, Water, Nature, Shadow)
 * have complete, pure single-color 24-card decks.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZE = 256;
const CARDS_DIR = path.resolve('public/assets/cards');
const MAGES_DIR = path.resolve('public/assets/mages');
const SPRITES_DIR = path.resolve('public/assets/sprites');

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
  const c = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * c),
    Math.round(a[1] + (b[1] - a[1]) * c),
    Math.round(a[2] + (b[2] - a[2]) * c),
    Math.round(a[3] + (b[3] - a[3]) * c),
  ];
}

function hash2d(x, y) {
  let n = (x * 374761393 + y * 668265263) ^ 0x5bf03635;
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

class Canvas {
  constructor(w = SIZE, h = SIZE) {
    this.w = w;
    this.h = h;
    this.buf = Buffer.alloc(w * h * 4);
  }

  blend(x, y, col, additive = false) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.w || iy >= this.h) return;
    const a = col[3] / 255;
    if (a <= 0) return;
    const idx = (iy * this.w + ix) * 4;
    if (additive) {
      this.buf[idx] = Math.min(255, Math.round(this.buf[idx] + col[0] * a));
      this.buf[idx + 1] = Math.min(255, Math.round(this.buf[idx + 1] + col[1] * a));
      this.buf[idx + 2] = Math.min(255, Math.round(this.buf[idx + 2] + col[2] * a));
      this.buf[idx + 3] = 255;
      return;
    }
    if (a >= 1 || this.buf[idx + 3] === 0) {
      this.buf[idx] = col[0];
      this.buf[idx + 1] = col[1];
      this.buf[idx + 2] = col[2];
      this.buf[idx + 3] = col[3];
      return;
    }
    this.buf[idx] = Math.round(col[0] * a + this.buf[idx] * (1 - a));
    this.buf[idx + 1] = Math.round(col[1] * a + this.buf[idx + 1] * (1 - a));
    this.buf[idx + 2] = Math.round(col[2] * a + this.buf[idx + 2] * (1 - a));
    this.buf[idx + 3] = 255;
  }

  bg(topHex, midHex, botHex, glowX, glowY, glowHex, glowR = 145) {
    const cTop = hex(topHex);
    const cMid = hex(midHex);
    const cBot = hex(botHex);
    const cGlow = hex(glowHex);
    for (let y = 0; y < this.h; y += 1) {
      for (let x = 0; x < this.w; x += 1) {
        const v = y / (this.h - 1);
        const base =
          v < 0.55
            ? mix(cTop, cMid, v / 0.55)
            : mix(cMid, cBot, (v - 0.55) / 0.45);
        const d = Math.hypot(x - glowX, y - glowY);
        const g = Math.max(0, 1 - d / glowR);
        const gp = g * g * 0.65;
        const grain = (hash2d(x >> 1, y >> 1) - 0.5) * 9;
        const edgeD = Math.hypot((x - 128) / 148, (y - 128) / 148);
        const vig = Math.max(0, (edgeD - 0.65) * 85);
        this.blend(x, y, [
          Math.max(0, Math.min(255, Math.round(base[0] + cGlow[0] * gp + grain - vig))),
          Math.max(0, Math.min(255, Math.round(base[1] + cGlow[1] * gp + grain - vig))),
          Math.max(0, Math.min(255, Math.round(base[2] + cGlow[2] * gp + grain - vig))),
          255,
        ]);
      }
    }
  }

  glow(cx, cy, r, colorHex, maxAlpha = 180) {
    const c = hex(colorHex);
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y += 1) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x += 1) {
        const d = Math.hypot(x - cx, y - cy);
        if (d >= r) continue;
        const f = 1 - d / r;
        this.blend(x, y, [c[0], c[1], c[2], Math.round(f * f * maxAlpha)], true);
      }
    }
  }

  ellipse(cx, cy, rx, ry, darkHex, midHex, hiHex, rimHex = null, outline = 3) {
    const cD = hex(darkHex);
    const cM = hex(midHex);
    const cH = hex(hiHex);
    const cR = rimHex ? hex(rimHex) : null;
    const ink = hex('#080b12');
    for (let y = Math.floor(cy - ry - outline - 2); y <= Math.ceil(cy + ry + outline + 2); y += 1) {
      for (let x = Math.floor(cx - rx - outline - 2); x <= Math.ceil(cx + rx + outline + 2); x += 1) {
        const nx = (x - cx) / rx;
        const ny = (y - cy) / ry;
        const d = Math.hypot(nx, ny);
        if (d > 1 + outline / Math.min(rx, ry)) continue;
        if (d > 1) {
          this.blend(x, y, ink);
          continue;
        }
        const shade = Math.max(0, Math.min(1, 0.55 - nx * 0.42 - ny * 0.48));
        let col = shade < 0.5 ? mix(cD, cM, shade * 2) : mix(cM, cH, (shade - 0.5) * 2);
        if (cR && d > 0.82 && nx > 0.1) {
          col = mix(col, cR, (d - 0.82) / 0.18);
        }
        this.blend(x, y, col);
      }
    }
  }

  rect(x0, y0, w, h, darkHex, hiHex, outline = 3) {
    const cD = hex(darkHex);
    const cH = hex(hiHex);
    const ink = hex('#080b12');
    for (let y = Math.floor(y0 - outline); y <= Math.ceil(y0 + h + outline); y += 1) {
      for (let x = Math.floor(x0 - outline); x <= Math.ceil(x0 + w + outline); x += 1) {
        if (x < x0 || x > x0 + w || y < y0 || y > y0 + h) {
          this.blend(x, y, ink);
          continue;
        }
        const t = Math.max(0, Math.min(1, 1 - (y - y0) / Math.max(1, h)));
        this.blend(x, y, mix(cD, cH, t));
      }
    }
  }

  line(x0, y0, x1, y1, thickness, colorHex, additive = false) {
    const c = hex(colorHex);
    const steps = Math.max(2, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const cx = x0 + (x1 - x0) * t;
      const cy = y0 + (y1 - y0) * t;
      for (let dy = -thickness; dy <= thickness; dy += 1) {
        for (let dx = -thickness; dx <= thickness; dx += 1) {
          if (dx * dx + dy * dy <= thickness * thickness) {
            this.blend(cx + dx, cy + dy, c, additive);
          }
        }
      }
    }
  }

  tri(x0, y0, x1, y1, x2, y2, colorHex, outline = true) {
    const c = hex(colorHex);
    const ink = hex('#080b12');
    const minX = Math.floor(Math.min(x0, x1, x2)) - 2;
    const maxX = Math.ceil(Math.max(x0, x1, x2)) + 2;
    const minY = Math.floor(Math.min(y0, y1, y2)) - 2;
    const maxY = Math.ceil(Math.max(y0, y1, y2)) + 2;
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(area) < 0.01) return;
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const w0 = ((x1 - x) * (y2 - y) - (x2 - x) * (y1 - y)) / area;
        const w1 = ((x2 - x) * (y0 - y) - (x0 - x) * (y2 - y)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 >= 0 && w1 >= 0 && w2 >= 0) {
          if (outline && (w0 < 0.08 || w1 < 0.08 || w2 < 0.08)) {
            this.blend(x, y, ink);
          } else {
            this.blend(x, y, c);
          }
        }
      }
    }
  }

  stars(count, seed = 1, colorHex = '#ffffff') {
    const c = hex(colorHex);
    for (let i = 0; i < count; i += 1) {
      const sx = Math.floor(hash2d(i * 17 + seed, seed * 3) * 236) + 10;
      const sy = Math.floor(hash2d(seed * 7, i * 29 + seed) * 236) + 10;
      const rad = 1 + (i % 3);
      for (let k = -rad; k <= rad; k += 1) {
        this.blend(sx + k, sy, c, true);
        this.blend(sx, sy + k, c, true);
      }
    }
  }

  save(filepath) {
    fs.mkdirSync(path.dirname(filepath), { recursive: true });
    fs.writeFileSync(filepath, encodePng(this.w, this.h, this.buf));
  }
}

function generateMages() {
  // Frost Mage (Mono-Water)
  {
    const c = new Canvas();
    c.bg('#071a33', '#12406e', '#050f20', 128, 120, '#6be7ff', 170);
    c.stars(22, 101, '#d8f8ff');
    c.ellipse(128, 224, 82, 54, '#133a6b', '#2274bd', '#7ce8ff');
    // Ice crown hood
    c.tri(128, 26, 62, 140, 194, 140, '#1e66ad');
    c.ellipse(128, 124, 38, 44, '#0c1c30', '#183454', '#28527d');
    c.ellipse(112, 120, 10, 7, '#5cf2ff', '#ffffff', '#ffffff', null, 1);
    c.ellipse(144, 120, 10, 7, '#5cf2ff', '#ffffff', '#ffffff', null, 1);
    c.tri(128, 48, 114, 82, 142, 82, '#99f0ff');
    c.glow(128, 124, 82, '#38d9ff', 120);
    c.save(path.join(MAGES_DIR, 'water_mage.png'));
  }

  // Umbra Mage (Mono-Shadow)
  {
    const c = new Canvas();
    c.bg('#130524', '#300c52', '#090312', 128, 120, '#e04dff', 170);
    c.stars(24, 202, '#f5c2ff');
    c.ellipse(128, 224, 84, 54, '#2a0d47', '#5e1e99', '#a552ff');
    c.tri(128, 28, 58, 144, 198, 144, '#43146e');
    c.ellipse(128, 126, 38, 44, '#0b0414', '#160826', '#240f3d');
    c.ellipse(112, 122, 11, 7, '#ff4df2', '#ffffff', '#ffffff', null, 1);
    c.ellipse(144, 122, 11, 7, '#ff4df2', '#ffffff', '#ffffff', null, 1);
    c.glow(128, 122, 86, '#c74dff', 130);
    c.save(path.join(MAGES_DIR, 'shadow_mage.png'));
  }
}

function drawCreatureCard(id, palette, style, seed) {
  const c = new Canvas();
  const [bg1, bg2, bg3, glowCol, dark, mid, hi, eyeCol] = palette;
  c.bg(bg1, bg2, bg3, 128, 122, glowCol, 160);
  c.stars(16, seed, hi);

  if (style === 'guardian') {
    c.rect(58, 112, 140, 110, dark, mid, 4);
    c.ellipse(128, 92, 46, 42, dark, mid, hi, glowCol, 3);
    c.ellipse(128, 182, 58, 36, mid, hi, '#ffffff', glowCol, 3);
  } else if (style === 'winged') {
    c.tri(128, 134, 14, 58, 36, 174, dark);
    c.tri(128, 134, 242, 58, 220, 174, dark);
    c.ellipse(128, 168, 48, 52, dark, mid, hi);
    c.ellipse(128, 102, 38, 38, dark, mid, hi, glowCol, 3);
  } else if (style === 'striker') {
    c.tri(78, 98, 62, 42, 114, 78, mid);
    c.tri(178, 98, 194, 42, 142, 78, mid);
    c.ellipse(128, 178, 54, 46, dark, mid, hi);
    c.ellipse(128, 116, 46, 42, dark, mid, hi, glowCol, 3);
  } else if (style === 'mystic') {
    c.tri(128, 44, 68, 148, 188, 148, dark);
    c.ellipse(128, 198, 62, 46, dark, mid, hi);
    c.ellipse(128, 114, 34, 34, '#0b0e18', dark, mid);
  } else {
    // colossus
    c.ellipse(128, 168, 72, 62, dark, mid, hi, glowCol, 4);
    c.ellipse(128, 98, 48, 46, dark, mid, hi, glowCol, 4);
    c.tri(92, 68, 74, 24, 112, 56, hi);
    c.tri(164, 68, 182, 24, 144, 56, hi);
  }

  // Glowing eyes
  c.ellipse(112, 110, 9, 7, eyeCol, '#ffffff', '#ffffff', null, 1);
  c.ellipse(144, 110, 9, 7, eyeCol, '#ffffff', '#ffffff', null, 1);
  c.glow(128, 124, 82, glowCol, 95);
  c.save(path.join(CARDS_DIR, `${id}.png`));
}

function drawSpellOrRelicCard(id, palette, motif, seed) {
  const c = new Canvas();
  const [bg1, bg2, bg3, glowCol, dark, mid, hi] = palette;
  c.bg(bg1, bg2, bg3, 128, 128, glowCol, 170);
  c.stars(22, seed, hi);
  c.glow(128, 128, 110, glowCol, 150);

  if (motif === 'bolt') {
    c.tri(214, 46, 54, 158, 96, 200, mid);
    c.tri(214, 46, 86, 166, 118, 184, hi, false);
    c.line(42, 214, 206, 54, 5, '#ffffff', true);
  } else if (motif === 'wave') {
    for (let i = 0; i < 5; i += 1) {
      const y = 76 + i * 26;
      c.line(26, y, 230, y - 22, 8, i % 2 === 0 ? mid : hi, true);
    }
    c.ellipse(128, 128, 66, 44, dark, mid, hi, glowCol, 3);
  } else if (motif === 'buff') {
    c.ellipse(128, 128, 72, 72, dark, mid, hi, glowCol, 4);
    c.tri(128, 56, 84, 134, 172, 134, '#ffffff');
    c.rect(112, 134, 32, 54, hi, '#ffffff', 2);
  } else if (motif === 'relic') {
    c.ellipse(128, 140, 60, 48, dark, mid, hi, '#ffd454', 4);
    c.tri(80, 116, 68, 56, 108, 102, '#ffd454');
    c.tri(128, 98, 128, 42, 148, 102, '#ffd454');
    c.tri(176, 116, 188, 56, 148, 102, '#ffd454');
    c.ellipse(128, 142, 22, 22, glowCol, hi, '#ffffff', null, 2);
  } else {
    // siphon / orb
    c.ellipse(128, 128, 62, 62, dark, mid, hi, glowCol, 4);
    c.ellipse(128, 128, 30, 30, glowCol, '#ffffff', '#ffffff', null, 2);
  }

  c.save(path.join(CARDS_DIR, `${id}.png`));
}

function generateSpriteSheets(creatures) {
  for (const [id, primary, accent] of creatures) {
    const c = new Canvas(128, 32);
    for (let f = 0; f < 4; f += 1) {
      const cx = f * 32 + 16;
      const bob = f === 1 ? -2 : f === 3 ? 1 : 0;
      c.ellipse(cx, 20 + bob, 9, 8, primary, primary, accent, null, 1);
      c.ellipse(cx, 11 + bob, 6, 6, accent, accent, '#ffffff', null, 1);
    }
    c.save(path.join(SPRITES_DIR, `${id}_sheet.png`));
  }
}

const FIRE_PAL = ['#290906', '#5e160a', '#140404', '#ff6a1f', '#8a180c', '#e64217', '#ffb703', '#fff3a8'];
const WATER_PAL = ['#07182e', '#103c66', '#050d1a', '#38d9ff', '#124d85', '#2296e8', '#99f0ff', '#e6fcff'];
const NATURE_PAL = ['#091f10', '#164d24', '#061209', '#57f074', '#145926', '#2cb84d', '#a8ff60', '#f0ffd6'];
const SHADOW_PAL = ['#120521', '#2e0d4d', '#090312', '#c74dff', '#3c1266', '#8a2be2', '#ff70f0', '#ffe0ff'];

generateMages();

// New Mono-Fire cards (fire_009 .. fire_012)
drawCreatureCard('fire_009', FIRE_PAL, 'mystic', 9);
drawCreatureCard('fire_010', FIRE_PAL, 'guardian', 10);
drawSpellOrRelicCard('fire_011', FIRE_PAL, 'buff', 11);
drawSpellOrRelicCard('fire_012', FIRE_PAL, 'bolt', 12);

// New Mono-Water cards (water_008 .. water_012)
drawSpellOrRelicCard('water_008', WATER_PAL, 'buff', 18);
drawCreatureCard('water_009', WATER_PAL, 'mystic', 19);
drawSpellOrRelicCard('water_010', WATER_PAL, 'relic', 20);
drawCreatureCard('water_011', WATER_PAL, 'striker', 21);
drawCreatureCard('water_012', WATER_PAL, 'colossus', 22);

// New Mono-Nature cards (nature_008 .. nature_012)
drawCreatureCard('nature_008', NATURE_PAL, 'striker', 28);
drawCreatureCard('nature_009', NATURE_PAL, 'striker', 29);
drawSpellOrRelicCard('nature_010', NATURE_PAL, 'bolt', 30);
drawCreatureCard('nature_011', NATURE_PAL, 'guardian', 31);
drawSpellOrRelicCard('nature_012', NATURE_PAL, 'wave', 32);

// New Mono-Shadow cards (shadow_002 .. shadow_012)
drawCreatureCard('shadow_002', SHADOW_PAL, 'striker', 42);
drawCreatureCard('shadow_003', SHADOW_PAL, 'guardian', 43);
drawCreatureCard('shadow_004', SHADOW_PAL, 'winged', 44);
drawCreatureCard('shadow_005', SHADOW_PAL, 'mystic', 45);
drawCreatureCard('shadow_006', SHADOW_PAL, 'guardian', 46);
drawCreatureCard('shadow_007', SHADOW_PAL, 'colossus', 47);
drawCreatureCard('shadow_008', SHADOW_PAL, 'winged', 48);
drawSpellOrRelicCard('shadow_009', SHADOW_PAL, 'bolt', 49);
drawSpellOrRelicCard('shadow_010', SHADOW_PAL, 'buff', 50);
drawSpellOrRelicCard('shadow_011', SHADOW_PAL, 'wave', 51);
drawSpellOrRelicCard('shadow_012', SHADOW_PAL, 'relic', 52);

generateSpriteSheets([
  ['fire_009', '#e64217', '#ffb703'],
  ['fire_010', '#8a180c', '#ff6a1f'],
  ['water_009', '#2296e8', '#99f0ff'],
  ['water_011', '#124d85', '#38d9ff'],
  ['water_012', '#2296e8', '#7ce8ff'],
  ['nature_008', '#2cb84d', '#a8ff60'],
  ['nature_009', '#145926', '#57f074'],
  ['nature_011', '#2cb84d', '#ffd454'],
  ['shadow_002', '#8a2be2', '#ff70f0'],
  ['shadow_003', '#3c1266', '#c74dff'],
  ['shadow_004', '#8a2be2', '#e04dff'],
  ['shadow_005', '#3c1266', '#ff70f0'],
  ['shadow_006', '#2e0d4d', '#c74dff'],
  ['shadow_007', '#8a2be2', '#ff4df2'],
  ['shadow_008', '#5e1e99', '#ff70f0'],
]);

console.log('Generated all mono-color deck art, mage portraits, and sprite sheets.');
