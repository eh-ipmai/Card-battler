#!/usr/bin/env node
/**
 * Generates crisp 256x256 hi-bit brick-ninja card art, Sensei Woo mage portrait,
 * and 128x32 4-frame sprite sheets for the Mono-Fire Brickjago: Spin-Fu Monastery deck!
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

  bg(topHex, midHex, botHex, glowX, glowY, glowHex, glowR = 150) {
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

  stars(count, seed = 1, colorHex = '#ffd454') {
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

  /** Draws a crisp iconic brick-ninja figure with colored hood, yellow visor slot, and glowing weapon! */
  brickNinja(hoodDark, hoodMid, hoodHi, glowHex, weaponType = 'katana', skinHex = '#ffd83d') {
    // Glowing golden-fire dojo aura behind ninja
    this.glow(128, 128, 108, glowHex, 145);

    // Weapon behind or beside torso
    if (weaponType === 'katana') {
      this.line(48, 206, 208, 46, 6, '#e6f0f8');
      this.line(48, 206, 208, 46, 3, '#ffd454', true);
    } else if (weaponType === 'scythe') {
      this.line(188, 224, 188, 52, 6, '#d99814');
      this.tri(188, 52, 118, 42, 166, 90, '#ffd454');
    } else if (weaponType === 'nunchucks') {
      this.line(44, 176, 84, 122, 5, '#ffd454');
      this.line(172, 122, 212, 176, 5, '#ffd454');
      this.line(84, 122, 172, 122, 3, '#5cf2ff', true);
    } else if (weaponType === 'shuriken') {
      this.tri(198, 66, 178, 96, 218, 96, '#99f0ff');
      this.tri(198, 116, 178, 86, 218, 86, '#ffffff');
    } else if (weaponType === 'samurai') {
      this.tri(80, 68, 52, 34, 108, 60, '#ffd454');
      this.tri(176, 68, 204, 34, 148, 60, '#ffd454');
    } else if (weaponType === 'jade') {
      this.line(46, 52, 210, 204, 6, '#57ff70', true);
      this.line(210, 52, 46, 204, 6, '#ffd454', true);
    }

    // Brick-style trapezoidal torso + gi belt
    this.rect(74, 158, 108, 82, hoodDark, hoodMid, 4);
    this.rect(76, 198, 104, 14, '#c78810', '#ffd454', 2);
    // Brick-style ninja hood (cylindrical head + wrap)
    this.rect(86, 66, 84, 86, hoodDark, hoodHi, 4);
    // Headband sash
    this.rect(84, 78, 88, 14, '#b87d14', '#ffd454', 2);
    // Visor cutout showing yellow brick face (or titanium for Zane-Bot!)
    this.rect(96, 98, 64, 24, skinHex, skinHex, 2);
    // Determined ninja eyes + eyebrows
    this.ellipse(112, 111, 6, 5, '#080b12', '#080b12', '#080b12', null, 0);
    this.ellipse(144, 111, 6, 5, '#080b12', '#080b12', '#080b12', null, 0);
    this.line(102, 101, 122, 106, 2, '#080b12');
    this.line(154, 101, 134, 106, 2, '#080b12');
  }

  save(filepath) {
    fs.mkdirSync(path.dirname(filepath), { recursive: true });
    fs.writeFileSync(filepath, encodePng(this.w, this.h, this.buf));
  }
}

function generateBrickjagoArt() {
  // Mage Portrait: Sensei Woo
  {
    const c = new Canvas();
    c.bg('#2b0c06', '#611d0d', '#140504', 128, 128, '#ffd454', 175);
    c.stars(18, 70, '#ffe899');
    // Dojo robe
    c.rect(72, 166, 112, 82, '#c9c2b2', '#ffffff', 4);
    c.rect(72, 206, 112, 14, '#b87d14', '#ffd454', 2);
    // Yellow brick head
    c.rect(92, 92, 72, 72, '#d9a81e', '#ffdf4d', 3);
    // Iconic wide golden conical bamboo hat!
    c.tri(128, 30, 20, 106, 236, 106, '#e8b931');
    c.line(24, 106, 232, 106, 4, '#8f6210');
    // Wise eyes + epic long white beard!
    c.ellipse(112, 118, 5, 5, '#080b12', '#080b12', '#080b12', null, 0);
    c.ellipse(144, 118, 5, 5, '#080b12', '#080b12', '#080b12', null, 0);
    c.tri(128, 224, 92, 134, 164, 134, '#f2f6fa');
    // Bamboo bo staff
    c.line(208, 44, 208, 244, 6, '#9e6224');
    c.glow(128, 112, 95, '#ffd454', 120);
    c.save(path.join(MAGES_DIR, 'brickjago_mage.png'));
  }

  // nj_001: Kyle, Red Flame-Brick
  {
    const c = new Canvas();
    c.bg('#2e0906', '#6e160c', '#140404', 128, 126, '#ff6a1f', 165);
    c.brickNinja('#8a1118', '#e02424', '#ff5947', '#ff6a1f', 'katana');
    c.save(path.join(CARDS_DIR, 'nj_001.png'));
  }

  // nj_002: Cole-Train, Boulder-Brick
  {
    const c = new Canvas();
    c.bg('#24120c', '#4a2614', '#120806', 128, 128, '#ffb703', 160);
    c.brickNinja('#1a1c24', '#343847', '#585f75', '#ffb703', 'scythe');
    c.save(path.join(CARDS_DIR, 'nj_002.png'));
  }

  // nj_003: Jay-Zapped, Chatter-Brick
  {
    const c = new Canvas();
    c.bg('#1a0d26', '#4a1b1e', '#0d0614', 128, 128, '#5cf2ff', 165);
    c.brickNinja('#104494', '#2274e0', '#63b8ff', '#5cf2ff', 'nunchucks');
    c.save(path.join(CARDS_DIR, 'nj_003.png'));
  }

  // nj_004: Zane-Bot, Frost-Droid
  {
    const c = new Canvas();
    c.bg('#241214', '#4f1e24', '#12080a', 128, 128, '#99f0ff', 165);
    c.brickNinja('#9eb0bf', '#dce8f2', '#ffffff', '#7ce8ff', 'shuriken', '#b8d4e8');
    c.save(path.join(CARDS_DIR, 'nj_004.png'));
  }

  // nj_005: Nya-Wave, Samurai-X
  {
    const c = new Canvas();
    c.bg('#2b0a12', '#661426', '#140508', 128, 128, '#ffd454', 165);
    c.brickNinja('#6e1022', '#bd1c3a', '#ff526e', '#ffd454', 'samurai');
    c.save(path.join(CARDS_DIR, 'nj_005.png'));
  }

  // nj_006: Loyd, The Jade Chosen
  {
    const c = new Canvas();
    c.bg('#241806', '#52320a', '#120a04', 128, 128, '#7dff59', 170);
    c.brickNinja('#136624', '#24b842', '#7dff70', '#57ff70', 'jade');
    c.save(path.join(CARDS_DIR, 'nj_006.png'));
  }

  // nj_007: Lord Garma-Done (4-armed villain!)
  {
    const c = new Canvas();
    c.bg('#1f0618', '#520d26', '#0d030a', 128, 126, '#ff3355', 170);
    // Four dark arms wielding 4 golden/crimson blades!
    c.line(80, 174, 24, 122, 8, '#1f1a29');
    c.line(80, 206, 22, 186, 8, '#1f1a29');
    c.line(176, 174, 232, 122, 8, '#1f1a29');
    c.line(176, 206, 234, 186, 8, '#1f1a29');
    c.line(24, 122, 42, 48, 4, '#ffd454', true);
    c.line(232, 122, 214, 48, 4, '#ffd454', true);
    // Dark samurai helmet + rib armor
    c.rect(76, 154, 104, 86, '#14101c', '#332945', 4);
    c.rect(86, 74, 84, 78, '#14101c', '#2c223b', 4);
    c.tri(128, 30, 82, 76, 174, 76, '#2e223d');
    c.tri(86, 76, 48, 40, 102, 74, '#ffd454');
    c.tri(170, 76, 208, 40, 154, 74, '#ffd454');
    // Glowing red villain eyes!
    c.ellipse(110, 114, 9, 6, '#ff2442', '#ff8090', '#ffffff', null, 1);
    c.ellipse(146, 114, 9, 6, '#ff2442', '#ff8090', '#ffffff', null, 1);
    c.glow(128, 120, 96, '#ff3355', 110);
    c.save(path.join(CARDS_DIR, 'nj_007.png'));
  }

  // nj_008: Pythor the Noodle-King
  {
    const c = new Canvas();
    c.bg('#240826', '#521440', '#120412', 128, 128, '#ff70f0', 160);
    // Sinuous purple snake neck & hood
    c.ellipse(128, 206, 62, 44, '#4f1875', '#8f30c9', '#d88cff');
    c.ellipse(128, 114, 38, 56, '#5c1c87', '#a63ee6', '#ebb8ff');
    // Sly crimson snake eyes & fangs
    c.ellipse(112, 102, 9, 6, '#ff2e4c', '#ff99aa', '#ffffff', null, 1);
    c.ellipse(144, 102, 9, 6, '#ff2e4c', '#ff99aa', '#ffffff', null, 1);
    c.tri(112, 134, 120, 134, 116, 150, '#ffffff', false);
    c.tri(136, 134, 144, 134, 140, 150, '#ffffff', false);
    c.glow(128, 118, 86, '#ff4df2', 100);
    c.save(path.join(CARDS_DIR, 'nj_008.png'));
  }

  // nj_009: Golden Spin-Dragon
  {
    const c = new Canvas();
    c.bg('#291204', '#6b2e08', '#140802', 128, 122, '#ffd454', 180);
    c.stars(24, 99, '#fff7c2');
    c.tri(128, 136, 10, 44, 42, 174, '#e69b14');
    c.tri(128, 136, 246, 44, 214, 174, '#e69b14');
    c.ellipse(128, 170, 50, 56, '#b86e0c', '#f5b822', '#fff099');
    c.ellipse(128, 96, 38, 38, '#c77c0e', '#ffd454', '#ffffff');
    c.tri(98, 72, 78, 24, 118, 62, '#ffffff');
    c.tri(158, 72, 178, 24, 138, 62, '#ffffff');
    c.ellipse(114, 92, 8, 6, '#38f2ff', '#ffffff', '#ffffff', null, 1);
    c.ellipse(142, 92, 8, 6, '#38f2ff', '#ffffff', '#ffffff', null, 1);
    c.glow(128, 122, 105, '#ffd454', 150);
    c.save(path.join(CARDS_DIR, 'nj_009.png'));
  }

  // nj_010: Spin-Fu Tornado!
  {
    const c = new Canvas();
    c.bg('#290906', '#61190b', '#140404', 128, 128, '#ffb703', 175);
    c.glow(128, 128, 118, '#ff6a1f', 155);
    // Giant swirling crimson & gold tornado cone!
    for (let i = 0; i < 8; i += 1) {
      const y = 52 + i * 24;
      const rx = 86 - i * 8;
      c.ellipse(
        128 + (i % 2 === 0 ? -6 : 6),
        y,
        Math.max(18, rx),
        15,
        i % 2 === 0 ? '#cc2414' : '#d98810',
        i % 2 === 0 ? '#ff5a1f' : '#ffd454',
        '#fff7c2',
        null,
        2
      );
    }
    c.stars(22, 110, '#fff3b0');
    c.save(path.join(CARDS_DIR, 'nj_010.png'));
  }

  // nj_011: Sword of Blazing Gold
  {
    const c = new Canvas();
    c.bg('#2b0d06', '#69210a', '#140603', 128, 128, '#ffd454', 175);
    c.glow(128, 128, 110, '#ffb703', 165);
    c.line(54, 206, 206, 54, 12, '#ffd454');
    c.line(54, 206, 206, 54, 5, '#ffffff', true);
    c.line(62, 146, 110, 194, 8, '#c77c0e');
    c.stars(20, 111, '#fff3a8');
    c.save(path.join(CARDS_DIR, 'nj_011.png'));
  }

  // nj_012: Shuriken Flurry
  {
    const c = new Canvas();
    c.bg('#240a0c', '#57161a', '#120506', 128, 128, '#ffd454', 165);
    for (const [sx, sy, r] of [
      [88, 92, 42],
      [164, 152, 52],
      [166, 74, 28],
    ]) {
      c.glow(sx, sy, r * 1.4, '#ffb703', 120);
      c.tri(sx, sy - r, sx - r * 0.35, sy, sx + r * 0.35, sy, '#ffd454');
      c.tri(sx, sy + r, sx - r * 0.35, sy, sx + r * 0.35, sy, '#ffd454');
      c.tri(sx - r, sy, sx, sy - r * 0.35, sx, sy + r * 0.35, '#fff3a8');
      c.tri(sx + r, sy, sx, sy - r * 0.35, sx, sy + r * 0.35, '#fff3a8');
      c.ellipse(sx, sy, r * 0.22, r * 0.22, '#240a0c', '#3d1414', '#5c1c1c', null, 2);
    }
    c.save(path.join(CARDS_DIR, 'nj_012.png'));
  }

  // nj_013: Sensei's Magic Kettle
  {
    const c = new Canvas();
    c.bg('#241208', '#54290e', '#120804', 128, 128, '#ffd454', 165);
    c.glow(128, 118, 98, '#7dff70', 125);
    // Golden teapot + glowing restorative steam!
    c.ellipse(128, 162, 62, 48, '#a66810', '#e6a322', '#fff099');
    c.ellipse(128, 116, 36, 14, '#c77c0e', '#ffd454', '#ffffff');
    c.line(180, 152, 214, 122, 8, '#e6a322');
    c.ellipse(128, 72, 28, 18, '#57f074', '#a8ff60', '#ffffff', null, 0);
    c.stars(18, 113, '#d4ffdc');
    c.save(path.join(CARDS_DIR, 'nj_013.png'));
  }

  // nj_014: Flying Pirate Barge
  {
    const c = new Canvas();
    c.bg('#1c0b14', '#541b14', '#0e0508', 128, 120, '#ff8c24', 170);
    // Crimson dragon sails!
    c.tri(128, 34, 72, 146, 142, 146, '#d92626');
    c.tri(174, 58, 138, 146, 204, 146, '#ff6a1f');
    // Wooden ship hull + golden dragon figurehead + jet flames!
    c.rect(42, 152, 172, 44, '#5e3214', '#a65c26', 4);
    c.tri(42, 152, 14, 128, 48, 192, '#ffd454');
    c.glow(214, 178, 44, '#5cf2ff', 175);
    c.glow(128, 134, 86, '#ffb703', 95);
    c.save(path.join(CARDS_DIR, 'nj_014.png'));
  }
}

function generateSpriteSheets() {
  const creatures = [
    ['nj_001', '#e02424', '#ffd454'],
    ['nj_002', '#343847', '#ffb703'],
    ['nj_003', '#2274e0', '#5cf2ff'],
    ['nj_004', '#dce8f2', '#7ce8ff'],
    ['nj_005', '#bd1c3a', '#ffd454'],
    ['nj_006', '#24b842', '#7dff70'],
    ['nj_007', '#2c223b', '#ff3355'],
    ['nj_008', '#8f30c9', '#ff70f0'],
    ['nj_009', '#f5b822', '#fff099'],
  ];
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

generateBrickjagoArt();
generateSpriteSheets();
console.log('Generated Brickjago: Spin-Fu Monastery card art, Sensei Woo portrait, and sprite sheets.');
