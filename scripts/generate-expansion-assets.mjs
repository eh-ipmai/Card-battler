#!/usr/bin/env node
/**
 * Generates crisp 256x256 hi-bit card illustrations, Dr. Rickard Burpchez mage portrait,
 * and 128x32 4-frame sprite sheets for the expanded 24-card decks and the hilariously
 * offbrand Dimension C-138 deck.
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

  bg(topHex, midHex, botHex, glowX, glowY, glowHex, glowR = 140) {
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

  portalSwirl(cx, cy, r, c1 = '#21d64a', c2 = '#b8ff3b', c3 = '#0c4f21') {
    this.glow(cx, cy, r * 1.35, c1, 160);
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y += 1) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x += 1) {
        const dx = x - cx;
        const dy = y - cy;
        const d = Math.hypot(dx, dy);
        if (d > r) continue;
        const ang = Math.atan2(dy, dx);
        const swirl = Math.sin(ang * 5 + d * 0.16);
        const col = swirl > 0.35 ? hex(c2) : swirl > -0.35 ? hex(c1) : hex(c3);
        this.blend(x, y, col);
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

function drawSpikyHair(c, cx, cy, colHex, count = 9) {
  for (let i = 0; i < count; i += 1) {
    const a = Math.PI + (Math.PI * i) / (count - 1);
    const bx = cx + Math.cos(a) * 44;
    const by = cy + Math.sin(a) * 34;
    const tx = cx + Math.cos(a) * 86;
    const ty = cy + Math.sin(a) * 76;
    c.tri(
      bx - Math.sin(a) * 16,
      by + Math.cos(a) * 16,
      bx + Math.sin(a) * 16,
      by - Math.cos(a) * 16,
      tx,
      ty,
      colHex
    );
  }
}

function generateCardArt() {
  // 0. Dr. Rickard Burpchez (Mage Portrait)
  {
    const c = new Canvas();
    c.bg('#081f1a', '#103b2a', '#071411', 128, 128, '#46ff6b', 165);
    c.portalSwirl(128, 122, 102);
    // Lab coat shoulders
    c.ellipse(128, 224, 84, 52, '#9eb4c4', '#dcebf5', '#ffffff');
    c.rect(108, 184, 40, 72, '#3ba7bf', '#7ce8ff', 2);
    // Wild spiky cyan hair
    drawSpikyHair(c, 128, 108, '#7ad7f0', 9);
    // Head
    c.ellipse(128, 122, 42, 52, '#b8a898', '#dfd2c4', '#f2e8dc');
    // Thick cyan unibrow
    c.rect(96, 98, 64, 10, '#4bb3d1', '#7ad7f0', 2);
    // Manic eyes
    c.ellipse(112, 118, 12, 12, '#ccd6dc', '#ffffff', '#ffffff', null, 2);
    c.ellipse(144, 118, 12, 12, '#ccd6dc', '#ffffff', '#ffffff', null, 2);
    c.ellipse(112, 118, 3, 3, '#050508', '#050508', '#050508', null, 0);
    c.ellipse(144, 118, 3, 3, '#050508', '#050508', '#050508', null, 0);
    // Smug grin + neon green drool!
    c.line(108, 146, 148, 142, 3, '#10141c');
    c.ellipse(140, 154, 7, 11, '#29bf47', '#66ff7a', '#ccffd1', null, 2);
    // Glowing portal flask
    c.ellipse(194, 186, 20, 22, '#22aa44', '#5eff74', '#d4ffdc');
    c.glow(194, 186, 38, '#57ff6a', 175);
    c.save(path.join(MAGES_DIR, 'rickard_mage.png'));
  }

  // 1. Nervous Morthy (rm_001)
  {
    const c = new Canvas();
    c.bg('#112438', '#1a3b52', '#0b1522', 128, 130, '#ffd454', 140);
    c.portalSwirl(128, 112, 86, '#1db844', '#9eff4a', '#0c401c');
    // Yellow shirt
    c.ellipse(128, 224, 72, 48, '#b88d14', '#f5cc2e', '#fff07c');
    // Curly brown hair
    c.ellipse(128, 92, 54, 40, '#4f2c14', '#7a4924', '#9e6234');
    // Round nervous head
    c.ellipse(128, 122, 42, 42, '#c2997c', '#ebcab0', '#ffe3cc');
    // Huge worried eyes
    c.ellipse(112, 118, 13, 13, '#d0d8e0', '#ffffff', '#ffffff', null, 2);
    c.ellipse(144, 118, 13, 13, '#d0d8e0', '#ffffff', '#ffffff', null, 2);
    c.ellipse(112, 118, 3, 3, '#080b12', '#080b12', '#080b12', null, 0);
    c.ellipse(144, 118, 3, 3, '#080b12', '#080b12', '#080b12', null, 0);
    // Wavy nervous mouth + sweat drop
    c.line(114, 144, 124, 139, 3, '#14141c');
    c.line(124, 139, 134, 144, 3, '#14141c');
    c.line(134, 144, 144, 139, 3, '#14141c');
    c.ellipse(166, 108, 6, 10, '#24a0ff', '#7ce8ff', '#ffffff', null, 2);
    // Glowing Guard energy shield in front
    c.ellipse(128, 210, 56, 28, '#2ca2ff', '#7ce8ff', '#ffffff', '#ffd454', 3);
    c.glow(128, 210, 62, '#3df2ff', 135);
    c.save(path.join(CARDS_DIR, 'rm_001.png'));
  }

  // 2. Mr. Do-Stuff (rm_002)
  {
    const c = new Canvas();
    c.bg('#0c1f3a', '#163f6b', '#091529', 128, 120, '#38f2ff', 155);
    c.stars(16, 2, '#99f0ff');
    // Red summon box at bottom
    c.rect(74, 198, 108, 44, '#1b4f8a', '#3996eb', 3);
    c.ellipse(128, 198, 20, 10, '#a81828', '#ff3b52', '#ff99a4', null, 2);
    // Blue helpful goblin body + head
    c.ellipse(128, 178, 34, 42, '#1f88cc', '#4dc3ff', '#a8e8ff');
    c.ellipse(128, 106, 40, 42, '#1f88cc', '#4dc3ff', '#a8e8ff');
    // Tiny orange hair tuft
    c.tri(116, 66, 128, 42, 136, 66, '#ff8826');
    c.tri(126, 66, 142, 46, 144, 68, '#ffaa3b');
    // Manic cheerful eyes & giant smile
    c.ellipse(112, 102, 10, 11, '#d8e4ec', '#ffffff', '#ffffff', null, 2);
    c.ellipse(144, 102, 10, 11, '#d8e4ec', '#ffffff', '#ffffff', null, 2);
    c.ellipse(112, 102, 3, 3, '#050810', '#050810', '#050810', null, 0);
    c.ellipse(144, 102, 3, 3, '#050810', '#050810', '#050810', null, 0);
    c.ellipse(128, 128, 22, 10, '#8a1424', '#d92b42', '#ffffff', null, 2);
    c.glow(128, 120, 74, '#38f2ff', 95);
    c.save(path.join(CARDS_DIR, 'rm_002.png'));
  }

  // 3. Gherkin Rickard (rm_003)
  {
    const c = new Canvas();
    c.bg('#0d2414', '#1b4a24', '#08170c', 128, 128, '#7cff47', 155);
    c.glow(128, 128, 100, '#38ff5c', 110);
    // Makeshift metal exo-arms
    c.line(82, 148, 36, 118, 9, '#7a8a99');
    c.line(174, 148, 220, 118, 9, '#7a8a99');
    c.ellipse(34, 116, 14, 14, '#596673', '#9eb0bf', '#e2edf5');
    c.ellipse(222, 116, 14, 14, '#596673', '#9eb0bf', '#e2edf5');
    // Lumpy green pickle body!
    c.ellipse(128, 134, 44, 88, '#176628', '#34b848', '#8cff66', '#ccff88', 4);
    // Pickle bumps
    c.ellipse(104, 82, 7, 7, '#1d7a30', '#4ad45c', '#a8ff80', null, 1);
    c.ellipse(152, 168, 8, 8, '#1d7a30', '#4ad45c', '#a8ff80', null, 1);
    c.ellipse(102, 186, 7, 7, '#1d7a30', '#4ad45c', '#a8ff80', null, 1);
    // Cyan unibrow + manic fierce face!
    c.rect(98, 94, 60, 10, '#44a8c7', '#7ce8ff', 2);
    c.ellipse(113, 114, 11, 11, '#dce8ee', '#ffffff', '#ffffff', null, 2);
    c.ellipse(143, 114, 11, 11, '#dce8ee', '#ffffff', '#ffffff', null, 2);
    c.ellipse(113, 114, 3, 3, '#050810', '#050810', '#050810', null, 0);
    c.ellipse(143, 114, 3, 3, '#050810', '#050810', '#050810', null, 0);
    // Shouting toothy grin
    c.ellipse(128, 144, 24, 13, '#7a0f1d', '#d4223a', '#ffffff', null, 2);
    c.rect(110, 136, 36, 5, '#d8e4ec', '#ffffff', 1);
    c.save(path.join(CARDS_DIR, 'rm_003.png'));
  }

  // 4. Squatty Cat (rm_004)
  {
    const c = new Canvas();
    c.bg('#2b1208', '#52220e', '#170804', 128, 128, '#ff7b24', 145);
    // Pointed cat ears
    c.tri(74, 104, 66, 38, 114, 78, '#e87d24');
    c.tri(182, 104, 190, 38, 142, 78, '#e87d24');
    // Shaggy orange cat head & body
    c.ellipse(128, 212, 56, 46, '#9e440c', '#eb7b1e', '#ffba52');
    c.ellipse(128, 118, 56, 48, '#a64b0f', '#f08222', '#ffbf59');
    // Huge wild yellow eyes
    c.ellipse(106, 112, 16, 16, '#c78a0a', '#ffda33', '#fff7a8', null, 2);
    c.ellipse(150, 112, 16, 16, '#c78a0a', '#ffda33', '#fff7a8', null, 2);
    c.ellipse(106, 112, 5, 9, '#080b12', '#080b12', '#080b12', null, 0);
    c.ellipse(150, 112, 5, 9, '#080b12', '#080b12', '#080b12', null, 0);
    // Jagged chaotic grin
    c.ellipse(128, 144, 28, 14, '#5e0a14', '#b81a2c', '#ff6678', null, 2);
    c.tri(108, 136, 116, 136, 112, 148, '#ffffff', false);
    c.tri(140, 136, 148, 136, 144, 148, '#ffffff', false);
    c.glow(128, 128, 92, '#ff6a1f', 80);
    c.save(path.join(CARDS_DIR, 'rm_004.png'));
  }

  // 5. Avian-Dude (rm_005)
  {
    const c = new Canvas();
    c.bg('#182418', '#2c422c', '#0c140e', 128, 118, '#ffd454', 150);
    // Broad feathered wings!
    c.tri(128, 140, 14, 72, 34, 178, '#7a5230');
    c.tri(128, 140, 242, 72, 222, 178, '#7a5230');
    c.tri(128, 148, 30, 102, 54, 186, '#a67244');
    c.tri(128, 148, 226, 102, 202, 186, '#a67244');
    // Armored crimson chest
    c.ellipse(128, 212, 54, 48, '#7a1c22', '#c9343e', '#ff7078');
    // Feathered crest + stoic avian helm
    c.ellipse(128, 112, 38, 42, '#5e3c22', '#94623b', '#c48f5c');
    c.tri(128, 52, 104, 88, 152, 88, '#d9483b');
    // Golden beak & stern eyes
    c.tri(128, 118, 114, 138, 142, 138, '#ffb824');
    c.ellipse(112, 108, 7, 5, '#ffd454', '#fff3a8', '#ffffff', null, 1);
    c.ellipse(144, 108, 7, 5, '#ffd454', '#fff3a8', '#ffffff', null, 1);
    c.glow(128, 108, 70, '#ffd454', 90);
    c.save(path.join(CARDS_DIR, 'rm_005.png'));
  }

  // 6. Scary Larry (rm_006)
  {
    const c = new Canvas();
    c.bg('#1a0826', '#3a104f', '#0d0414', 128, 128, '#ff3366', 150);
    // Striped red & green nightmare sweater
    c.ellipse(128, 218, 66, 52, '#7d1424', '#c92238', '#ff546b');
    c.rect(74, 194, 108, 12, '#175e29', '#2eb84f', 1);
    c.rect(68, 218, 120, 12, '#175e29', '#2eb84f', 1);
    // Spooky head + fedora hat
    c.ellipse(128, 126, 38, 44, '#7d4d42', '#b87665', '#dba08e');
    c.ellipse(128, 86, 62, 12, '#3d2414', '#6b4124', '#8c5934');
    c.rect(94, 48, 68, 38, '#3d2414', '#6b4124', 2);
    // Glowing sinister eyes
    c.ellipse(112, 122, 9, 6, '#ff3355', '#ff99aa', '#ffffff', null, 1);
    c.ellipse(144, 122, 9, 6, '#ff3355', '#ff99aa', '#ffffff', null, 1);
    // Bladed silver claws!
    for (let i = 0; i < 4; i += 1) {
      c.line(182 + i * 10, 190, 212 + i * 10, 124, 3, '#d8e8f5');
      c.line(74 - i * 10, 190, 44 - i * 10, 124, 3, '#d8e8f5');
    }
    c.glow(128, 128, 92, '#c74dff', 85);
    c.save(path.join(CARDS_DIR, 'rm_006.png'));
  }

  // 7. Floating Space Melon (rm_007)
  {
    const c = new Canvas();
    c.bg('#08081c', '#181442', '#050410', 128, 128, '#9d4edd', 160);
    c.stars(32, 7, '#d8ecff');
    // Giant hovering cosmic stone head!
    c.glow(128, 128, 112, '#7b42f5', 110);
    c.ellipse(128, 132, 74, 88, '#4a4e69', '#8a8da8', '#c9cbe0', '#9d4edd', 4);
    // Heavy brow ridge
    c.rect(78, 92, 100, 16, '#393d54', '#727694', 2);
    // Glowing cosmic eyes
    c.ellipse(104, 118, 14, 10, '#22a7ff', '#7ce8ff', '#ffffff', null, 2);
    c.ellipse(152, 118, 14, 10, '#22a7ff', '#7ce8ff', '#ffffff', null, 2);
    // Giant stern nose & shouting mouth
    c.rect(118, 114, 20, 42, '#5c607d', '#9fa3bf', 2);
    c.ellipse(128, 178, 30, 14, '#18142e', '#322b59', '#6e64a3', null, 2);
    c.save(path.join(CARDS_DIR, 'rm_007.png'));
  }

  // 8. Mecha-Pug Sniffles (rm_008)
  {
    const c = new Canvas();
    c.bg('#101c2e', '#1c3352', '#0a101c', 128, 128, '#38f2ff', 150);
    // Towering metallic mech shoulders & cannon arms
    c.rect(36, 134, 46, 86, '#48596e', '#9ab0c7', 3);
    c.rect(174, 134, 46, 86, '#48596e', '#9ab0c7', 3);
    c.rect(72, 144, 112, 92, '#52657d', '#a9bfd6', 3);
    // Glowing reactor core
    c.ellipse(128, 190, 20, 20, '#1c88ff', '#5cf2ff', '#ffffff', null, 2);
    c.glow(128, 190, 42, '#38f2ff', 160);
    // Fluffy white little dog head in cockpit!
    c.ellipse(90, 96, 18, 28, '#aeb8c2', '#e2ebf2', '#ffffff');
    c.ellipse(166, 96, 18, 28, '#aeb8c2', '#e2ebf2', '#ffffff');
    c.ellipse(128, 102, 38, 34, '#c2ccd6', '#edf4fa', '#ffffff');
    // High-tech cyan visor
    c.rect(96, 92, 64, 16, '#1482c9', '#5cf2ff', 2);
    c.ellipse(128, 116, 6, 4, '#1a1c24', '#2c3040', '#484f66', null, 1);
    c.save(path.join(CARDS_DIR, 'rm_008.png'));
  }

  // 9. Interdimensional Swirl Gun (rm_009)
  {
    const c = new Canvas();
    c.bg('#081f12', '#103b22', '#05120a', 176, 108, '#46ff6b', 160);
    c.portalSwirl(178, 108, 66);
    // Sleek white sci-fi blaster barrel & handle
    c.rect(36, 112, 96, 36, '#8c9aa8', '#eef6fc', 3);
    c.rect(48, 148, 28, 62, '#62707d', '#b8c7d4', 3);
    // Glowing green portal fluid bulb on top!
    c.ellipse(90, 96, 22, 24, '#1ba83a', '#57ff70', '#d8ffe0');
    c.glow(90, 96, 46, '#46ff6b', 175);
    // Green laser beam into the portal
    c.line(132, 128, 178, 108, 7, '#a8ff4a', true);
    c.save(path.join(CARDS_DIR, 'rm_009.png'));
  }

  // 10. Mega-Fruit Juice (rm_010)
  {
    const c = new Canvas();
    c.bg('#1c0d2e', '#361857', '#0e071a', 128, 128, '#a8ff60', 155);
    c.glow(128, 132, 96, '#8cff3b', 135);
    // Bubbling glass beaker
    c.tri(128, 56, 66, 210, 190, 210, '#38d964');
    c.ellipse(128, 172, 54, 42, '#1d8a3b', '#4dff70', '#d4ffdc');
    // Spiky alien mega-fruit hovering above
    c.ellipse(128, 86, 32, 42, '#6b1da8', '#b84dff', '#f0b8ff');
    c.tri(128, 30, 116, 56, 140, 56, '#70ff4d');
    // Rising neon bubbles
    c.ellipse(106, 132, 9, 9, '#57ff70', '#c8ff8c', '#ffffff', null, 1);
    c.ellipse(148, 118, 7, 7, '#57ff70', '#c8ff8c', '#ffffff', null, 1);
    c.save(path.join(CARDS_DIR, 'rm_010.png'));
  }

  // 11. Vat of Faux Acid (rm_011)
  {
    const c = new Canvas();
    c.bg('#0c1f10', '#1c421e', '#071209', 128, 110, '#7dff3b', 165);
    // Steel vat rim & body
    c.rect(36, 124, 184, 104, '#3a4654', '#7a8a9c', 4);
    // Glowing neon green acid pool!
    c.ellipse(128, 124, 92, 34, '#24a836', '#7dff3b', '#e2ff99', '#ffffff', 3);
    c.glow(128, 118, 94, '#66ff47', 145);
    // Fake floating cartoon skull & bubbles!
    c.ellipse(116, 114, 18, 16, '#c2c8cf', '#eef4fa', '#ffffff', null, 2);
    c.ellipse(110, 114, 4, 4, '#080b12', '#080b12', '#080b12', null, 0);
    c.ellipse(122, 114, 4, 4, '#080b12', '#080b12', '#080b12', null, 0);
    c.ellipse(166, 98, 14, 14, '#36cc47', '#9cff59', '#ffffff', null, 2);
    c.ellipse(82, 82, 11, 11, '#36cc47', '#9cff59', '#ffffff', null, 2);
    c.save(path.join(CARDS_DIR, 'rm_011.png'));
  }

  // 12. Plumbus Deluxe (rm_012)
  {
    const c = new Canvas();
    c.bg('#241226', '#4a204d', '#140917', 128, 128, '#ffd454', 150);
    c.stars(18, 12, '#ffe899');
    c.glow(128, 132, 92, '#ff9ec7', 135);
    // Iconic pink mysterious household appliance!
    c.ellipse(128, 184, 52, 42, '#b35b7a', '#f28eb0', '#ffc4d9');
    c.ellipse(128, 122, 24, 44, '#b35b7a', '#f28eb0', '#ffc4d9');
    c.ellipse(128, 86, 44, 24, '#9c4867', '#e07a9f', '#ffb8d1');
    c.ellipse(174, 134, 22, 16, '#b35b7a', '#f28eb0', '#ffc4d9');
    c.glow(128, 124, 52, '#ffd454', 110);
    c.save(path.join(CARDS_DIR, 'rm_012.png'));
  }

  // 13. Microverse Car Battery (rm_013)
  {
    const c = new Canvas();
    c.bg('#0d1a2e', '#1a385c', '#080f1c', 128, 128, '#38f2ff', 160);
    // Futuristic metal battery casing
    c.rect(48, 56, 160, 152, '#3d4c5e', '#8aa0b8', 4);
    c.rect(74, 34, 28, 22, '#c98814', '#ffd454', 2);
    c.rect(154, 34, 28, 22, '#c98814', '#ffd454', 2);
    // Glass viewport showing tiny glowing micro-planet!
    c.rect(68, 76, 120, 112, '#071226', '#10284a', 3);
    c.ellipse(128, 132, 38, 38, '#1a75d1', '#38d985', '#b8ff99', '#38f2ff', 2);
    c.glow(128, 132, 68, '#38f2ff', 150);
    c.line(80, 90, 112, 118, 2, '#ffd454', true);
    c.line(176, 90, 144, 118, 2, '#ffd454', true);
    c.save(path.join(CARDS_DIR, 'rm_013.png'));
  }

  // 14. Council of Rickards (rm_014)
  {
    const c = new Canvas();
    c.bg('#081724', '#103647', '#050d14', 128, 120, '#38f2ff', 165);
    c.portalSwirl(128, 124, 98, '#1ba84a', '#7dff66', '#0a3d1c');
    // Three lab-coat Rickards side-by-side!
    for (const [ox, oy, scale] of [
      [66, 142, 0.72],
      [190, 142, 0.72],
      [128, 126, 0.92],
    ]) {
      drawSpikyHair(c, ox, oy - 16 * scale, '#7ad7f0', 7);
      c.ellipse(ox, oy + 66 * scale, 40 * scale, 34 * scale, '#9eb4c4', '#dcebf5', '#ffffff');
      c.ellipse(ox, oy, 28 * scale, 34 * scale, '#b8a898', '#dfd2c4', '#f2e8dc');
      c.rect(ox - 20 * scale, oy - 14 * scale, 40 * scale, 7 * scale, '#4bb3d1', '#7ad7f0', 1);
      c.ellipse(ox - 9 * scale, oy - 2 * scale, 7 * scale, 7 * scale, '#d8e4ec', '#ffffff', '#ffffff', null, 1);
      c.ellipse(ox + 9 * scale, oy - 2 * scale, 7 * scale, 7 * scale, '#d8e4ec', '#ffffff', '#ffffff', null, 1);
    }
    c.save(path.join(CARDS_DIR, 'rm_014.png'));
  }

  // 15. Pyro Hound (fire_006)
  {
    const c = new Canvas();
    c.bg('#290a06', '#5c180a', '#140504', 128, 128, '#ff6a1f', 160);
    c.glow(128, 128, 96, '#ff5a1f', 130);
    c.tri(84, 96, 70, 42, 112, 78, '#ff5a1f');
    c.tri(172, 96, 186, 42, 144, 78, '#ff5a1f');
    c.ellipse(128, 178, 56, 44, '#7a190a', '#d93814', '#ff9924');
    c.ellipse(128, 114, 48, 42, '#8a1e0a', '#eb4714', '#ffb703');
    c.ellipse(108, 108, 10, 7, '#ffd454', '#fff3a8', '#ffffff', null, 1);
    c.ellipse(148, 108, 10, 7, '#ffd454', '#fff3a8', '#ffffff', null, 1);
    c.save(path.join(CARDS_DIR, 'fire_006.png'));
  }

  // 16. Meteor Barrage (fire_007)
  {
    const c = new Canvas();
    c.bg('#1c0814', '#4d1414', '#140606', 148, 108, '#ff7b24', 165);
    for (const [mx, my, r] of [
      [78, 96, 26],
      [158, 152, 34],
      [172, 74, 20],
    ]) {
      c.line(mx - 65, my - 65, mx, my, Math.round(r * 0.7), '#ff6a1f', true);
      c.glow(mx, my, r * 1.9, '#ffb703', 160);
      c.ellipse(mx, my, r, r, '#401a14', '#8f3018', '#ff9e24');
    }
    c.save(path.join(CARDS_DIR, 'fire_007.png'));
  }

  // 17. Inferno Drake (fire_008)
  {
    const c = new Canvas();
    c.bg('#240808', '#5e140c', '#140404', 128, 116, '#ffb703', 165);
    c.tri(128, 134, 10, 56, 36, 174, '#9e1c14');
    c.tri(128, 134, 246, 56, 220, 174, '#9e1c14');
    c.ellipse(128, 168, 48, 56, '#8a1414', '#d92818', '#ff7b24');
    c.ellipse(128, 96, 36, 36, '#8a1414', '#e8341c', '#ffb703');
    c.tri(100, 76, 84, 34, 118, 66, '#ffd454');
    c.tri(156, 76, 172, 34, 138, 66, '#ffd454');
    c.ellipse(114, 92, 8, 6, '#ffd454', '#ffffff', '#ffffff', null, 1);
    c.ellipse(142, 92, 8, 6, '#ffd454', '#ffffff', '#ffffff', null, 1);
    c.glow(128, 134, 72, '#ffb703', 130);
    c.save(path.join(CARDS_DIR, 'fire_008.png'));
  }

  // 18. Tesla Turret (tech_004)
  {
    const c = new Canvas();
    c.bg('#0d1624', '#1a2f47', '#080c14', 128, 108, '#38f2ff', 160);
    c.rect(74, 152, 108, 72, '#4a586b', '#9ab0c7', 3);
    c.rect(104, 88, 48, 68, '#8a6214', '#ffd454', 3);
    c.ellipse(128, 74, 28, 28, '#1a96ff', '#5cf2ff', '#ffffff');
    c.glow(128, 74, 68, '#38f2ff', 175);
    c.line(128, 74, 48, 42, 3, '#7ce8ff', true);
    c.line(128, 74, 208, 46, 3, '#7ce8ff', true);
    c.line(128, 74, 198, 114, 3, '#ffd454', true);
    c.save(path.join(CARDS_DIR, 'tech_004.png'));
  }

  // 19. Aegis Core (tech_005)
  {
    const c = new Canvas();
    c.bg('#0a1c26', '#143c4d', '#060e14', 128, 128, '#ffd454', 165);
    c.glow(128, 128, 108, '#38f2ff', 145);
    c.ellipse(128, 128, 76, 76, '#1460a8', '#38c8ff', '#e6fcff', '#ffd454', 4);
    c.ellipse(128, 128, 44, 44, '#b87d14', '#ffd454', '#ffffff', null, 3);
    c.save(path.join(CARDS_DIR, 'tech_005.png'));
  }

  // 20. Coral Guardian (water_005)
  {
    const c = new Canvas();
    c.bg('#081e33', '#104469', '#051221', 128, 128, '#7ce8ff', 155);
    c.ellipse(128, 174, 66, 58, '#16527a', '#2994c9', '#7ce8ff');
    c.ellipse(128, 100, 44, 42, '#16527a', '#2ea4db', '#a8f2ff');
    // Pink glowing coral antlers!
    c.line(98, 72, 62, 34, 8, '#ff6b9d');
    c.line(158, 72, 194, 34, 8, '#ff6b9d');
    c.line(128, 62, 128, 28, 7, '#ff8fb8');
    c.ellipse(112, 98, 9, 7, '#7ce8ff', '#ffffff', '#ffffff', null, 1);
    c.ellipse(144, 98, 9, 7, '#7ce8ff', '#ffffff', '#ffffff', null, 1);
    c.save(path.join(CARDS_DIR, 'water_005.png'));
  }

  // 21. Abyssal Kraken (water_006)
  {
    const c = new Canvas();
    c.bg('#061226', '#0e2c52', '#040a14', 128, 124, '#22a7ff', 165);
    // Tentacles curling upward
    for (const [tx, ty] of [
      [42, 176],
      [76, 198],
      [180, 198],
      [214, 176],
    ]) {
      c.line(128, 168, tx, ty, 12, '#2472b8');
      c.ellipse(tx, ty, 14, 14, '#1b5a94', '#38a4eb', '#a8e8ff');
    }
    c.ellipse(128, 114, 54, 64, '#143c6e', '#2672bd', '#70ccff');
    c.ellipse(106, 124, 12, 8, '#ffd454', '#fff3a8', '#ffffff', null, 1);
    c.ellipse(150, 124, 12, 8, '#ffd454', '#fff3a8', '#ffffff', null, 1);
    c.glow(128, 124, 90, '#22a7ff', 100);
    c.save(path.join(CARDS_DIR, 'water_006.png'));
  }

  // 22. Frostbite Bolt (water_007)
  {
    const c = new Canvas();
    c.bg('#08172b', '#12385e', '#050d1a', 128, 128, '#7ce8ff', 165);
    c.glow(128, 128, 96, '#38d9ff', 155);
    c.tri(216, 48, 56, 164, 92, 200, '#7ce8ff');
    c.tri(216, 48, 86, 168, 114, 184, '#ffffff', false);
    c.stars(18, 22, '#e6fcff');
    c.save(path.join(CARDS_DIR, 'water_007.png'));
  }

  // 23. Thorn Archer (nature_006)
  {
    const c = new Canvas();
    c.bg('#0a1f12', '#174724', '#06120a', 128, 128, '#57f074', 150);
    c.ellipse(128, 206, 56, 48, '#144d22', '#268a3b', '#57d96c');
    // Hooded ranger
    c.tri(128, 52, 74, 146, 182, 146, '#1f7030');
    c.ellipse(128, 112, 26, 26, '#0b1c12', '#142e1d', '#1f452d');
    c.ellipse(118, 110, 6, 4, '#a8ff60', '#ffffff', '#ffffff', null, 0);
    c.ellipse(138, 110, 6, 4, '#a8ff60', '#ffffff', '#ffffff', null, 0);
    // Glowing emerald bow & arrow
    c.line(182, 72, 182, 184, 5, '#8a5926');
    c.line(124, 128, 212, 128, 3, '#a8ff60', true);
    c.save(path.join(CARDS_DIR, 'nature_006.png'));
  }

  // 24. Sunpetal Blessing (nature_007)
  {
    const c = new Canvas();
    c.bg('#0d2414', '#1d4d26', '#08170c', 128, 128, '#ffd454', 170);
    c.glow(128, 128, 110, '#a8ff60', 150);
    for (let i = 0; i < 8; i += 1) {
      const a = (Math.PI * 2 * i) / 8;
      c.ellipse(
        128 + Math.cos(a) * 44,
        128 + Math.sin(a) * 44,
        24,
        24,
        '#29b84d',
        '#7dff70',
        '#f2ffba'
      );
    }
    c.ellipse(128, 128, 30, 30, '#e89e14', '#ffd454', '#ffffff');
    c.stars(20, 24, '#fff7c2');
    c.save(path.join(CARDS_DIR, 'nature_007.png'));
  }
}

function generateSpriteSheets() {
  const sprites = [
    ['rm_001', '#f5cc2e', '#7a4924'],
    ['rm_002', '#4dc3ff', '#ff8826'],
    ['rm_003', '#34b848', '#7ce8ff'],
    ['rm_004', '#f08222', '#ffda33'],
    ['rm_005', '#94623b', '#d9483b'],
    ['rm_006', '#c92238', '#2eb84f'],
    ['rm_007', '#8a8da8', '#7ce8ff'],
    ['rm_008', '#edf4fa', '#5cf2ff'],
    ['rm_014', '#dcebf5', '#7ad7f0'],
    ['fire_006', '#eb4714', '#ffd454'],
    ['fire_008', '#d92818', '#ffb703'],
    ['tech_004', '#9ab0c7', '#5cf2ff'],
    ['water_005', '#2994c9', '#ff6b9d'],
    ['water_006', '#2672bd', '#70ccff'],
    ['nature_006', '#268a3b', '#a8ff60'],
  ];

  for (const [id, primary, accent] of sprites) {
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

generateCardArt();
generateSpriteSheets();
console.log('Generated expansion card art, Rickard mage portrait, and sprite sheets.');
