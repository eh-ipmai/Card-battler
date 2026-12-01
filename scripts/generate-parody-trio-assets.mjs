#!/usr/bin/env node
/**
 * Generates crisp 256x256 hi-bit procedural pixel card art, 3 Mage portraits,
 * and 128x32 4-frame creature sprite sheets for the 3 parody mono-color decks:
 *  - Space Skirmish: Episode IV-ish (Shadow, sw_001..sw_014)
 *  - Super Plumber Bros: Spore Kingdom (Fire, mb_001..mb_014)
 *  - Lord of the Bling: Second Breakfast (Light, lr_001..lr_014)
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZE = 256;
const FRAME = 32;
const FRAMES = 4;
const CARDS_DIR = path.resolve('public/assets/cards');
const MAGES_DIR = path.resolve('public/assets/mages');
const SPRITES_DIR = path.resolve('public/assets/sprites');

fs.mkdirSync(CARDS_DIR, { recursive: true });
fs.mkdirSync(MAGES_DIR, { recursive: true });
fs.mkdirSync(SPRITES_DIR, { recursive: true });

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

  bg(topHex, midHex, botHex, glowX, glowY, glowHex, glowR = 135) {
    const cTop = hex(topHex);
    const cMid = hex(midHex);
    const cBot = hex(botHex);
    const cGlow = hex(glowHex);
    for (let y = 0; y < this.h; y += 1) {
      const ty = y / this.h;
      const base = ty < 0.55 ? mix(cTop, cMid, ty / 0.55) : mix(cMid, cBot, (ty - 0.55) / 0.45);
      for (let x = 0; x < this.w; x += 1) {
        const dx = x - glowX;
        const dy = y - glowY;
        const d = Math.sqrt(dx * dx + dy * dy);
        const g = Math.max(0, 1 - d / glowR);
        const dither = ((x ^ y) & 1) ? 0.03 : -0.03;
        const col = mix(base, cGlow, Math.max(0, Math.min(1, g * g * 0.72 + dither)));
        this.blend(x, y, col);
      }
    }
  }

  stars(seed, count = 42, colorHex = '#e6f4ff') {
    const c = hex(colorHex);
    for (let i = 0; i < count; i += 1) {
      const sx = Math.floor(hash2d(i + seed * 17, seed * 3) * this.w);
      const sy = Math.floor(hash2d(seed * 7, i + seed * 31) * (this.h * 0.78));
      const bright = hash2d(i, seed) > 0.65;
      this.blend(sx, sy, [c[0], c[1], c[2], bright ? 235 : 140], true);
      if (bright) {
        this.blend(sx + 1, sy, [c[0], c[1], c[2], 110], true);
        this.blend(sx - 1, sy, [c[0], c[1], c[2], 110], true);
        this.blend(sx, sy + 1, [c[0], c[1], c[2], 110], true);
        this.blend(sx, sy - 1, [c[0], c[1], c[2], 110], true);
      }
    }
  }

  glow(cx, cy, r, colorHex, intensity = 0.55) {
    const c = hex(colorHex);
    const minX = Math.max(0, Math.floor(cx - r));
    const maxX = Math.min(this.w - 1, Math.ceil(cx + r));
    const minY = Math.max(0, Math.floor(cy - r));
    const maxY = Math.min(this.h - 1, Math.ceil(cy + r));
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const d = Math.hypot(x - cx, y - cy);
        if (d < r) {
          const k = Math.pow(1 - d / r, 2) * intensity;
          this.blend(x, y, [c[0], c[1], c[2], Math.round(255 * k)], true);
        }
      }
    }
  }

  rect(x, y, w, h, colorHex, alpha = 255) {
    const c = hex(colorHex, alpha);
    for (let dy = 0; dy < h; dy += 1) {
      for (let dx = 0; dx < w; dx += 1) {
        this.blend(x + dx, y + dy, c);
      }
    }
  }

  circle(cx, cy, r, colorHex, outlineHex = null, outlineW = 3) {
    const c = hex(colorHex);
    const o = outlineHex ? hex(outlineHex) : null;
    const rr = r + (o ? outlineW : 0);
    for (let y = Math.floor(cy - rr); y <= Math.ceil(cy + rr); y += 1) {
      for (let x = Math.floor(cx - rr); x <= Math.ceil(cx + rr); x += 1) {
        const d = Math.hypot(x - cx, y - cy);
        if (d <= r) {
          const shade = (y - (cy - r)) / (r * 2);
          const shaded = shade > 0.7 ? mix(c, [10, 8, 16, 255], 0.28) : shade < 0.25 ? mix(c, [255, 255, 255, 255], 0.2) : c;
          this.blend(x, y, shaded);
        } else if (o && d <= r + outlineW) {
          this.blend(x, y, o);
        }
      }
    }
  }

  ellipse(cx, cy, rx, ry, colorHex, outlineHex = null, outlineW = 3) {
    const c = hex(colorHex);
    const o = outlineHex ? hex(outlineHex) : null;
    const orx = rx + (o ? outlineW : 0);
    const ory = ry + (o ? outlineW : 0);
    for (let y = Math.floor(cy - ory); y <= Math.ceil(cy + ory); y += 1) {
      for (let x = Math.floor(cx - orx); x <= Math.ceil(cx + orx); x += 1) {
        const nd = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
        const od = ((x - cx) / orx) ** 2 + ((y - cy) / ory) ** 2;
        if (nd <= 1) {
          const shade = (y - (cy - ry)) / (ry * 2);
          const shaded = shade > 0.72 ? mix(c, [8, 8, 16, 255], 0.25) : c;
          this.blend(x, y, shaded);
        } else if (o && od <= 1) {
          this.blend(x, y, o);
        }
      }
    }
  }

  line(x0, y0, x1, y1, width, colorHex, additive = false) {
    const c = hex(colorHex);
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.5));
    const r = width / 2;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const cx = x0 + (x1 - x0) * t;
      const cy = y0 + (y1 - y0) * t;
      for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy += 1) {
        for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx += 1) {
          if (dx * dx + dy * dy <= r * r) {
            this.blend(cx + dx, cy + dy, c, additive);
          }
        }
      }
    }
  }

  triangle(x0, y0, x1, y1, x2, y2, colorHex, outlineHex = null) {
    const c = hex(colorHex);
    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
    const maxX = Math.min(this.w - 1, Math.ceil(Math.max(x0, x1, x2)));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
    const maxY = Math.min(this.h - 1, Math.ceil(Math.max(y0, y1, y2)));
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(area) < 0.001) return;
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const w0 = ((x1 - x) * (y2 - y) - (x2 - x) * (y1 - y)) / area;
        const w1 = ((x2 - x) * (y0 - y) - (x0 - x) * (y2 - y)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 >= 0 && w1 >= 0 && w2 >= 0) {
          this.blend(x, y, c);
        }
      }
    }
    if (outlineHex) {
      this.line(x0, y0, x1, y1, 3, outlineHex);
      this.line(x1, y1, x2, y2, 3, outlineHex);
      this.line(x2, y2, x0, y0, 3, outlineHex);
    }
  }

  ring(cx, cy, r, thickness, colorHex, additive = false) {
    const c = hex(colorHex);
    const rOuter = r + thickness / 2;
    const rInner = Math.max(0, r - thickness / 2);
    for (let y = Math.floor(cy - rOuter); y <= Math.ceil(cy + rOuter); y += 1) {
      for (let x = Math.floor(cx - rOuter); x <= Math.ceil(cx + rOuter); x += 1) {
        const d = Math.hypot(x - cx, y - cy);
        if (d >= rInner && d <= rOuter) {
          this.blend(x, y, c, additive);
        }
      }
    }
  }

  pixelate(block = 2) {
    if (block <= 1) return;
    for (let y = 0; y < this.h; y += block) {
      for (let x = 0; x < this.w; x += block) {
        const idx = (y * this.w + x) * 4;
        const r = this.buf[idx];
        const g = this.buf[idx + 1];
        const b = this.buf[idx + 2];
        const a = this.buf[idx + 3];
        for (let dy = 0; dy < block && y + dy < this.h; dy += 1) {
          for (let dx = 0; dx < block && x + dx < this.w; dx += 1) {
            const j = ((y + dy) * this.w + (x + dx)) * 4;
            this.buf[j] = r;
            this.buf[j + 1] = g;
            this.buf[j + 2] = b;
            this.buf[j + 3] = a;
          }
        }
      }
    }
  }

  save(filepath) {
    this.pixelate(2);
    fs.writeFileSync(filepath, encodePng(this.w, this.h, this.buf));
  }
}

// Helper for drawing a 4-frame 128x32 pixel sprite sheet from a compact palette spec
function saveSpriteSheet(id, spec) {
  const sheetW = FRAME * FRAMES;
  const rgba = Buffer.alloc(sheetW * FRAME * 4);
  const body = hex(spec.body);
  const accent = hex(spec.accent);
  const hi = hex(spec.hi || '#fff4c8');
  const eye = hex(spec.eye || '#ffe45e');
  const outline = hex('#100c18');

  const put = (f, x, y, col) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= FRAME || iy >= FRAME) return;
    const idx = (iy * sheetW + (f * FRAME + ix)) * 4;
    rgba[idx] = col[0];
    rgba[idx + 1] = col[1];
    rgba[idx + 2] = col[2];
    rgba[idx + 3] = col[3];
  };

  for (let f = 0; f < FRAMES; f += 1) {
    const bob = f === 1 ? -1 : f === 3 ? 1 : 0;
    const armShift = f === 1 ? -1 : f === 2 ? 1 : 0;
    const cx = 16;
    const cy = 17 + bob;

    // Fill silhouette into a 32x32 grid first so we can auto-outline
    const grid = new Map();
    const mark = (x, y, col) => {
      const ix = Math.round(x);
      const iy = Math.round(y);
      if (ix >= 1 && iy >= 1 && ix < FRAME - 1 && iy < FRAME - 1) {
        grid.set(`${ix},${iy}`, col);
      }
    };

    const fillOval = (ox, oy, rx, ry, col) => {
      for (let dy = -ry; dy <= ry; dy += 1) {
        for (let dx = -rx; dx <= rx; dx += 1) {
          if ((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) <= 1) {
            mark(ox + dx, oy + dy, col);
          }
        }
      }
    };

    const fillBox = (bx, by, bw, bh, col) => {
      for (let dy = 0; dy < bh; dy += 1) {
        for (let dx = 0; dx < bw; dx += 1) {
          mark(bx + dx, by + dy, col);
        }
      }
    };

    // Legs
    fillBox(cx - 4, cy + 6, 3, 5, body);
    fillBox(cx + 1, cy + 6, 3, 5, body);

    if (spec.shape === 'round') {
      fillOval(cx, cy, 8, 8, body);
      fillOval(cx, cy - 3, 6, 4, accent);
    } else if (spec.shape === 'tall') {
      fillBox(cx - 5, cy - 3, 10, 10, body);
      fillOval(cx, cy - 7, 5, 5, accent);
      fillBox(cx - 7, cy - 2 + armShift, 2, 6, accent);
      fillBox(cx + 5, cy - 2 - armShift, 2, 6, accent);
    } else if (spec.shape === 'winged') {
      fillOval(cx, cy, 6, 7, body);
      fillOval(cx - 9, cy - 2 + armShift, 5, 3, accent);
      fillOval(cx + 9, cy - 2 + armShift, 5, 3, accent);
      fillOval(cx, cy - 7, 4, 4, hi);
    } else {
      // Heroic humanoid / creature
      fillOval(cx, cy + 1, 6, 6, body);
      fillOval(cx, cy - 6, 5, 5, accent);
      fillBox(cx - 8, cy - 1 + armShift, 3, 5, body);
      fillBox(cx + 5, cy - 1 - armShift, 3, 5, body);
    }

    // Weapon / aura prop on right side
    if (spec.prop === 'saber') {
      fillBox(cx + 7, cy - 11 + armShift, 2, 11, hi);
    } else if (spec.prop === 'staff') {
      fillBox(cx + 7, cy - 10 + armShift, 2, 16, accent);
      fillOval(cx + 8, cy - 11 + armShift, 2, 2, hi);
    } else if (spec.prop === 'shield') {
      fillBox(cx - 10, cy - 3, 4, 8, hi);
    }

    // Eyes
    mark(cx - 2, cy - 6, eye);
    mark(cx + 2, cy - 6, eye);

    // 1px dark outline
    for (const key of grid.keys()) {
      const [gx, gy] = key.split(',').map(Number);
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nk = `${gx + dx},${gy + dy}`;
        if (!grid.has(nk)) {
          put(f, gx + dx, gy + dy, outline);
        }
      }
    }
    for (const [key, col] of grid.entries()) {
      const [gx, gy] = key.split(',').map(Number);
      put(f, gx, gy, col);
    }
  }

  fs.writeFileSync(path.join(SPRITES_DIR, `${id}_sheet.png`), encodePng(sheetW, FRAME, rgba));
}

function drawCardArt(id, theme, drawSubject) {
  const c = new Canvas(SIZE, SIZE);
  if (theme === 'sw') {
    c.bg('#0b0718', '#1f103d', '#090612', 128, 112, '#8b3dff', 145);
    c.stars(id.charCodeAt(4) + id.charCodeAt(5), 55, '#d8d4ff');
  } else if (theme === 'mb') {
    c.bg('#2a0d0b', '#7a1f16', '#1e0908', 128, 108, '#ff7b24', 148);
    c.stars(id.charCodeAt(4) + 21, 32, '#ffd966');
  } else {
    c.bg('#131b2b', '#2b3954', '#131622', 128, 96, '#ffd859', 152);
    c.stars(id.charCodeAt(4) + 55, 36, '#fff3b8');
  }
  drawSubject(c);
  // Subtle dark-fantasy vignette floor shadow
  c.ellipse(128, 232, 94, 18, '#07060d');
  c.save(path.join(CARDS_DIR, `${id}.png`));
}

// =========================================================================
// 1. SPACE SKIRMISH: EPISODE IV-ISH (Shadow — sw_001..sw_014 + Mage)
// =========================================================================
drawCardArt('sw_001', 'sw', (c) => {
  // Bucket-Helm Trooper
  c.glow(188, 96, 56, '#ff3355', 0.65);
  c.ellipse(128, 195, 50, 56, '#e5ebf5', '#13131f', 4);
  c.circle(128, 106, 46, '#f4f7fc', '#13131f', 4);
  c.rect(94, 98, 68, 14, '#13131f');
  c.rect(104, 102, 20, 7, '#29293e');
  c.rect(132, 102, 20, 7, '#29293e');
  c.rect(116, 128, 24, 10, '#2a2d40');
  c.line(156, 160, 236, 80, 7, '#ff3b5c', true);
  c.line(156, 160, 236, 80, 3, '#fff0f5', true);
});

drawCardArt('sw_002', 'sw', (c) => {
  // Trash-Can Astromech
  c.glow(128, 90, 70, '#3df2ff', 0.6);
  c.rect(86, 118, 84, 86, '#edf2fa', '#141726');
  c.circle(128, 116, 42, '#cfd8e8', '#141726', 4);
  c.rect(86, 114, 84, 12, '#2d68ff');
  c.rect(100, 134, 56, 14, '#2d68ff');
  c.circle(128, 100, 12, '#111522', '#2d68ff', 3);
  c.circle(128, 100, 5, '#ff3b5c');
  c.rect(72, 146, 16, 62, '#d8e0ed');
  c.rect(168, 146, 16, 62, '#d8e0ed');
  c.line(128, 92, 196, 48, 8, '#3df2ff', true);
});

drawCardArt('sw_003', 'sw', (c) => {
  // Fuzzball Co-Pilot
  c.glow(128, 128, 80, '#a552ff', 0.45);
  c.ellipse(128, 178, 62, 66, '#6e4226', '#160d08', 4);
  c.circle(128, 98, 44, '#7d4d2c', '#160d08', 4);
  c.line(84, 130, 174, 212, 14, '#2c2938');
  for (let i = 0; i < 5; i += 1) {
    c.rect(94 + i * 16, 140 + i * 14, 10, 8, '#cfd9e8');
  }
  c.circle(114, 92, 5, '#ffe066');
  c.circle(142, 92, 5, '#ffe066');
  c.ellipse(128, 112, 12, 7, '#22140e');
});

drawCardArt('sw_004', 'sw', (c) => {
  // Scoundrel Smuggler
  c.glow(190, 118, 60, '#ff4d94', 0.65);
  c.ellipse(120, 186, 44, 54, '#f0e6d2', '#14121f', 4);
  c.rect(86, 136, 22, 78, '#1f2233');
  c.rect(132, 136, 22, 78, '#1f2233');
  c.circle(120, 96, 30, '#f2c19b', '#14121f', 4);
  c.ellipse(120, 74, 32, 16, '#593722', '#14121f', 3);
  c.line(156, 152, 238, 106, 8, '#ff4d6d', true);
  c.line(156, 152, 238, 106, 3, '#ffffff', true);
});

drawCardArt('sw_005', 'sw', (c) => {
  // Swamp Frog Master
  c.glow(128, 126, 78, '#4dff88', 0.55);
  c.triangle(44, 118, 96, 104, 96, 132, '#5cb85c', '#132414');
  c.triangle(212, 118, 160, 104, 160, 132, '#5cb85c', '#132414');
  c.ellipse(128, 190, 44, 48, '#bfa580', '#1c1710', 4);
  c.circle(128, 122, 34, '#62c462', '#132414', 4);
  c.circle(115, 118, 6, '#ffe875');
  c.circle(141, 118, 6, '#ffe875');
  c.line(174, 96, 174, 222, 7, '#6e4728');
  c.glow(174, 92, 26, '#57f074', 0.8);
});

drawCardArt('sw_006', 'sw', (c) => {
  // Laser-Sword Farmboy
  c.glow(178, 92, 85, '#3df2ff', 0.72);
  c.ellipse(116, 186, 44, 56, '#ede2cc', '#16131f', 4);
  c.circle(116, 102, 28, '#f5c79e', '#16131f', 4);
  c.ellipse(116, 82, 30, 14, '#e6b84c', '#16131f', 3);
  c.line(146, 172, 220, 40, 12, '#3df2ff', true);
  c.line(146, 172, 220, 40, 5, '#ffffff', true);
  c.line(136, 190, 150, 164, 10, '#80889c');
});

drawCardArt('sw_007', 'sw', (c) => {
  // Jetpack Bounty Dude
  c.glow(104, 206, 56, '#ff6b24', 0.75);
  c.glow(152, 206, 56, '#ff6b24', 0.75);
  c.ellipse(128, 166, 44, 48, '#3f6e52', '#101a14', 4);
  c.circle(128, 98, 38, '#4a7d5c', '#101a14', 4);
  c.rect(100, 92, 56, 12, '#10141c');
  c.rect(122, 98, 12, 32, '#10141c');
  c.rect(158, 56, 6, 44, '#cfd8e8');
  c.triangle(92, 200, 114, 200, 103, 240, '#ffae2b');
  c.triangle(142, 200, 164, 200, 153, 240, '#ffae2b');
});

drawCardArt('sw_008', 'sw', (c) => {
  // Dark Asthma Lord
  c.glow(178, 118, 90, '#ff2644', 0.75);
  c.triangle(128, 70, 56, 232, 200, 232, '#151522', '#06060a');
  c.ellipse(128, 176, 48, 52, '#222233', '#08080f', 4);
  c.rect(110, 156, 36, 24, '#393d54');
  c.rect(116, 162, 8, 8, '#ff334b');
  c.rect(130, 162, 8, 8, '#3df2ff');
  c.circle(128, 104, 38, '#1a1a28', '#05050a', 4);
  c.triangle(86, 112, 128, 66, 170, 112, '#232336', '#05050a');
  c.ellipse(114, 104, 9, 6, '#ff334b');
  c.ellipse(142, 104, 9, 6, '#ff334b');
  c.line(162, 184, 232, 52, 13, '#ff2644', true);
  c.line(162, 184, 232, 52, 5, '#ffd9e0', true);
});

drawCardArt('sw_009', 'sw', (c) => {
  // Wrinkle-Emperor Zap
  c.glow(128, 128, 110, '#b55cff', 0.75);
  c.triangle(128, 48, 54, 232, 202, 232, '#171026', '#06040d');
  c.circle(128, 108, 30, '#3a2b4a', '#0a0714', 4);
  c.circle(118, 108, 6, '#ffe44d');
  c.circle(138, 108, 6, '#ffe44d');
  // Crackling lightning bolts from both hands
  c.line(78, 148, 32, 118, 6, '#6bf0ff', true);
  c.line(78, 148, 26, 172, 6, '#b55cff', true);
  c.line(178, 148, 224, 112, 6, '#6bf0ff', true);
  c.line(178, 148, 230, 174, 6, '#b55cff', true);
  c.line(128, 148, 48, 62, 4, '#ffffff', true);
  c.line(128, 148, 208, 62, 4, '#ffffff', true);
});

drawCardArt('sw_010', 'sw', (c) => {
  // Glow-Stick Overdrive
  c.glow(128, 128, 115, '#c74dff', 0.72);
  c.line(54, 206, 204, 48, 22, '#c74dff', true);
  c.line(54, 206, 204, 48, 9, '#ffffff', true);
  c.line(42, 218, 76, 184, 16, '#8992a8');
  c.ring(136, 122, 62, 6, '#ff6bf2', true);
});

drawCardArt('sw_011', 'sw', (c) => {
  // Mind-Pinch Squeeze
  c.glow(128, 124, 96, '#d94dff', 0.72);
  c.ring(128, 124, 72, 8, '#b55cff', true);
  c.ring(128, 124, 46, 6, '#ff59f2', true);
  c.circle(128, 124, 20, '#ffffff');
  c.line(56, 124, 106, 124, 8, '#ff59f2', true);
  c.line(200, 124, 150, 124, 8, '#ff59f2', true);
});

drawCardArt('sw_012', 'sw', (c) => {
  // Moon-Base Superlaser
  c.glow(128, 128, 112, '#4dff5e', 0.72);
  c.circle(86, 128, 66, '#707a91', '#141724', 4);
  c.circle(106, 106, 22, '#4a5266', '#141724', 3);
  c.line(106, 106, 246, 134, 18, '#4dff5e', true);
  c.line(106, 106, 246, 134, 7, '#f2ffd9', true);
});

drawCardArt('sw_013', 'sw', (c) => {
  // Hologram Distress Call
  c.glow(128, 128, 104, '#3df2ff', 0.78);
  c.ellipse(128, 208, 56, 16, '#2f3d59', '#0f1626', 4);
  c.triangle(128, 202, 72, 62, 184, 62, '#3df2ff');
  c.circle(128, 108, 22, '#c8fbff', '#1e8cff', 3);
  c.ellipse(128, 154, 24, 34, '#92f4ff', '#1e8cff', 3);
  for (let y = 66; y < 194; y += 8) {
    c.rect(74, y, 108, 2, '#132842', 110);
  }
});

drawCardArt('sw_014', 'sw', (c) => {
  // Suspiciously Round Moon
  c.glow(128, 128, 108, '#9d4edd', 0.65);
  c.circle(128, 128, 76, '#848fa8', '#141724', 5);
  c.rect(52, 124, 152, 8, '#3b4254');
  c.circle(152, 98, 24, '#565f75', '#141724', 4);
  c.circle(152, 98, 8, '#4dff5e');
  c.glow(152, 98, 30, '#4dff5e', 0.75);
});

// Mage portrait: Dark Invader
{
  const c = new Canvas(SIZE, SIZE);
  c.bg('#090514', '#261042', '#0a0612', 128, 106, '#ff2644', 142);
  c.stars(99, 48, '#e3d9ff');
  c.glow(184, 128, 88, '#ff2644', 0.7);
  c.triangle(128, 62, 46, 250, 210, 250, '#161624', '#05050a');
  c.circle(128, 114, 48, '#232338', '#06060d', 5);
  c.triangle(74, 126, 128, 56, 182, 126, '#2b2b44', '#06060d');
  c.ellipse(110, 116, 11, 7, '#ff334b');
  c.ellipse(146, 116, 11, 7, '#ff334b');
  c.triangle(128, 132, 110, 154, 146, 154, '#3d425c', '#06060d');
  c.line(184, 218, 228, 44, 14, '#ff2644', true);
  c.line(184, 218, 228, 44, 5, '#fff0f3', true);
  c.save(path.join(MAGES_DIR, 'space_skirmish_mage.png'));
}

// =========================================================================
// 2. SUPER PLUMBER BROS: SPORE KINGDOM (Fire — mb_001..mb_014 + Mage)
// =========================================================================
drawCardArt('mb_001', 'mb', (c) => {
  // Grumpy Walking Shroom
  c.glow(128, 122, 84, '#ff8824', 0.55);
  c.ellipse(104, 208, 24, 14, '#241510', '#0a0504', 3);
  c.ellipse(152, 208, 24, 14, '#241510', '#0a0504', 3);
  c.ellipse(128, 174, 34, 32, '#f5d2a4', '#26140c', 4);
  c.triangle(128, 58, 56, 156, 200, 156, '#a65726', '#26140c');
  c.ellipse(128, 146, 72, 26, '#a65726', '#26140c', 4);
  c.line(94, 118, 120, 130, 7, '#1a0c08');
  c.line(162, 118, 136, 130, 7, '#1a0c08');
  c.circle(110, 134, 8, '#ffffff');
  c.circle(146, 134, 8, '#ffffff');
  c.circle(112, 134, 4, '#111111');
  c.circle(144, 134, 4, '#111111');
});

drawCardArt('mb_002', 'mb', (c) => {
  // Green-Cap Nervous Bro
  c.glow(128, 120, 84, '#47e66a', 0.55);
  c.ellipse(128, 186, 40, 52, '#2d5ce6', '#101836', 4);
  c.rect(96, 142, 64, 22, '#27b848');
  c.circle(128, 104, 30, '#f7cca6', '#21130e', 4);
  c.ellipse(128, 78, 38, 18, '#27b848', '#0f2b14', 4);
  c.rect(108, 112, 40, 10, '#3d2415');
  c.circle(116, 100, 5, '#111111');
  c.circle(140, 100, 5, '#111111');
});

drawCardArt('mb_003', 'mb', (c) => {
  // Helmet Shell-Turtle
  c.glow(128, 138, 86, '#ff5924', 0.65);
  c.ellipse(128, 154, 68, 52, '#e6392e', '#260b09', 5);
  c.ellipse(128, 192, 68, 16, '#f7f2dc', '#260b09', 4);
  c.circle(128, 140, 18, '#ff7342', '#260b09', 3);
  c.circle(88, 154, 14, '#ff7342', '#260b09', 3);
  c.circle(168, 154, 14, '#ff7342', '#260b09', 3);
  c.line(44, 152, 74, 152, 6, '#ffe066', true);
  c.line(182, 152, 216, 152, 6, '#ffe066', true);
});

drawCardArt('mb_004', 'mb', (c) => {
  // Tongue-Flick Green Dino
  c.glow(128, 128, 84, '#57f074', 0.55);
  c.ellipse(116, 174, 44, 48, '#3fd654', '#102913', 4);
  c.ellipse(116, 182, 26, 32, '#f7f7f0');
  c.circle(118, 108, 30, '#3fd654', '#102913', 4);
  c.circle(154, 114, 24, '#3fd654', '#102913', 4);
  c.circle(114, 86, 12, '#ffffff', '#102913', 3);
  c.circle(116, 86, 5, '#111111');
  c.line(168, 126, 232, 108, 10, '#ff4d6d');
  c.circle(232, 108, 9, '#ff4d6d');
});

drawCardArt('mb_005', 'mb', (c) => {
  // Chomp-Pipe Flesh-Plant
  c.glow(178, 84, 62, '#ff6b24', 0.72);
  c.rect(86, 160, 84, 72, '#22b84a', '#0c2914');
  c.rect(76, 148, 104, 22, '#2fd657', '#0c2914');
  c.line(128, 150, 128, 114, 12, '#27b848');
  c.circle(128, 96, 38, '#e62e3d', '#24080b', 4);
  c.circle(108, 86, 8, '#ffffff');
  c.circle(142, 76, 7, '#ffffff');
  c.triangle(134, 96, 174, 74, 174, 116, '#1c0608');
  c.circle(196, 84, 18, '#ff991f', '#ff3b1f', 4);
  c.circle(196, 84, 9, '#fff5b8');
});

drawCardArt('mb_006', 'mb', (c) => {
  // Parasol Monarch Peach-y
  c.glow(128, 112, 92, '#ff8ad4', 0.65);
  c.triangle(128, 126, 72, 228, 184, 228, '#ff7ec3', '#3b1029');
  c.circle(128, 104, 26, '#fbd1b2', '#3b1029', 4);
  c.ellipse(128, 86, 30, 16, '#ffe052', '#3b1029', 3);
  c.triangle(114, 72, 128, 52, 142, 72, '#ffd454', '#3b1029');
  c.ellipse(184, 86, 42, 18, '#ff59a8', '#3b1029', 4);
  c.line(184, 86, 166, 166, 5, '#ffd454');
});

drawCardArt('mb_007', 'mb', (c) => {
  // Chained Barking Iron-Ball
  c.glow(128, 118, 92, '#ff4d24', 0.65);
  c.line(54, 214, 112, 152, 10, '#8992a8');
  c.circle(140, 116, 58, '#232633', '#07080d', 5);
  c.circle(118, 92, 12, '#ffffff', '#07080d', 3);
  c.circle(116, 92, 5, '#111111');
  c.triangle(142, 116, 206, 92, 202, 152, '#ff334b', '#07080d');
  c.triangle(162, 106, 174, 102, 168, 122, '#ffffff');
  c.triangle(180, 100, 192, 96, 186, 116, '#ffffff');
});

drawCardArt('mb_008', 'mb', (c) => {
  // Spiky Lava Turtle-King
  c.glow(128, 120, 108, '#ff521f', 0.78);
  c.ellipse(128, 166, 68, 62, '#2e8c40', '#122414', 5);
  c.ellipse(128, 174, 46, 52, '#f7d86a', '#261a08', 4);
  c.circle(128, 98, 36, '#4cb848', '#122414', 4);
  c.ellipse(128, 72, 28, 14, '#ff4524', '#260a06', 3);
  c.triangle(88, 86, 68, 62, 102, 74, '#f7f2dc', '#122414');
  c.triangle(168, 86, 188, 62, 154, 74, '#f7f2dc', '#122414');
  c.circle(114, 96, 6, '#ff263b');
  c.circle(142, 96, 6, '#ff263b');
  c.glow(196, 116, 44, '#ffaa1f', 0.8);
});

drawCardArt('mb_009', 'mb', (c) => {
  // Rainbow Star Plumber
  c.glow(128, 120, 112, '#ffe04d', 0.85);
  c.ring(128, 128, 84, 8, '#3df2ff', true);
  c.ring(128, 128, 66, 8, '#ff4df2', true);
  c.ring(128, 128, 48, 8, '#ffe04d', true);
  c.ellipse(128, 178, 42, 48, '#ff453a', '#260808', 4);
  c.circle(128, 108, 30, '#fff2b2', '#260808', 4);
  c.ellipse(128, 84, 38, 16, '#ffd454', '#260808', 4);
  c.rect(106, 116, 44, 10, '#381e12');
});

drawCardArt('mb_010', 'mb', (c) => {
  // Mega Growth Toadstool
  c.glow(128, 120, 98, '#ff592e', 0.72);
  c.ellipse(128, 178, 42, 40, '#fae0be', '#26140b', 4);
  c.ellipse(128, 112, 72, 54, '#f03232', '#260808', 5);
  c.circle(128, 98, 22, '#ffffff');
  c.circle(78, 118, 16, '#ffffff');
  c.circle(178, 118, 16, '#ffffff');
  c.rect(116, 168, 6, 16, '#141010');
  c.rect(134, 168, 6, 16, '#141010');
});

drawCardArt('mb_011', 'mb', (c) => {
  // Spicy Fire-Blossom
  c.glow(128, 106, 102, '#ff6e1f', 0.82);
  c.line(128, 146, 128, 224, 12, '#2fd657');
  c.ellipse(98, 192, 26, 12, '#2fd657', '#0d2612', 3);
  c.ellipse(158, 192, 26, 12, '#2fd657', '#0d2612', 3);
  c.ellipse(128, 106, 62, 46, '#ff4d1f', '#290a06', 5);
  c.ellipse(128, 106, 42, 30, '#ffae1f');
  c.ellipse(128, 106, 22, 16, '#fff8cc');
  c.rect(118, 98, 5, 14, '#1a0c08');
  c.rect(133, 98, 5, 14, '#1a0c08');
});

drawCardArt('mb_012', 'mb', (c) => {
  // Blue Spiky Wing-Shell
  c.glow(128, 128, 104, '#24a8ff', 0.82);
  c.triangle(42, 92, 94, 126, 68, 152, '#ffffff', '#102442');
  c.triangle(214, 92, 162, 126, 188, 152, '#ffffff', '#102442');
  c.ellipse(128, 144, 58, 48, '#1e88ff', '#0b1c38', 5);
  c.triangle(128, 70, 112, 106, 144, 106, '#ffffff', '#0b1c38');
  c.triangle(88, 104, 80, 134, 108, 122, '#ffffff', '#0b1c38');
  c.triangle(168, 104, 176, 134, 148, 122, '#ffffff', '#0b1c38');
});

drawCardArt('mb_013', 'mb', (c) => {
  // Green Extra-Life Shroom
  c.glow(128, 120, 98, '#3df06e', 0.78);
  c.ellipse(128, 178, 42, 40, '#fae0be', '#122614', 4);
  c.ellipse(128, 112, 72, 54, '#26cc54', '#0b2613', 5);
  c.circle(128, 98, 22, '#ffffff');
  c.circle(78, 118, 16, '#ffffff');
  c.circle(178, 118, 16, '#ffffff');
  c.rect(116, 168, 6, 16, '#141010');
  c.rect(134, 168, 6, 16, '#141010');
});

drawCardArt('mb_014', 'mb', (c) => {
  // Question-Mark Brick Block
  c.glow(128, 128, 108, '#ffd454', 0.8);
  c.rect(64, 64, 128, 128, '#f5a623', '#2b1606');
  c.rect(72, 72, 112, 112, '#ffcb3d');
  c.circle(84, 84, 6, '#8a4c0b');
  c.circle(172, 84, 6, '#8a4c0b');
  c.circle(84, 172, 6, '#8a4c0b');
  c.circle(172, 172, 6, '#8a4c0b');
  // Sparkling golden coin popping out above!
  c.ellipse(128, 42, 16, 22, '#fff078', '#8a4c0b', 4);
  // Stylized diamond emblem in center (zero text/letters)
  c.triangle(128, 90, 96, 128, 160, 128, '#fff7cc', '#783c08');
  c.triangle(128, 166, 96, 128, 160, 128, '#ffe066', '#783c08');
});

// Mage portrait: Marv, Red-Cap Plumber
{
  const c = new Canvas(SIZE, SIZE);
  c.bg('#2b0c0a', '#8c2318', '#1a0706', 128, 104, '#ff9824', 148);
  c.stars(42, 36, '#ffe57f');
  c.glow(184, 176, 62, '#ff6b1f', 0.8);
  c.ellipse(128, 198, 56, 56, '#2653d9', '#101836', 5);
  c.rect(86, 152, 84, 24, '#e62e2e');
  c.circle(108, 184, 8, '#ffd454');
  c.circle(148, 184, 8, '#ffd454');
  c.circle(128, 110, 38, '#f7c9a1', '#24120c', 5);
  c.ellipse(128, 80, 48, 22, '#e62e2e', '#240808', 5);
  c.rect(98, 118, 60, 14, '#3b2112');
  c.circle(114, 104, 6, '#141010');
  c.circle(142, 104, 6, '#141010');
  c.circle(192, 166, 22, '#ff8c1a', '#ff2e1a', 4);
  c.circle(192, 166, 10, '#fff7cc');
  c.save(path.join(MAGES_DIR, 'plumber_mage.png'));
}

// =========================================================================
// 3. LORD OF THE BLING: SECOND BREAKFAST (Light — lr_001..lr_014 + Mage)
// =========================================================================
drawCardArt('lr_001', 'lr', (c) => {
  // Barefoot Ring-Hiker
  c.glow(128, 128, 88, '#ffd454', 0.65);
  c.triangle(128, 96, 72, 224, 184, 224, '#2f6e42', '#0f2416');
  c.circle(128, 98, 28, '#f5caa4', '#1f140d', 4);
  c.ellipse(128, 78, 30, 14, '#472c1b', '#1f140d', 3);
  c.ring(128, 156, 16, 6, '#ffd454', true);
  c.line(166, 168, 212, 88, 7, '#6bf0ff', true);
});

drawCardArt('lr_002', 'lr', (c) => {
  // Loyal Tater-Gardener
  c.glow(128, 124, 82, '#ffd454', 0.55);
  c.ellipse(128, 184, 48, 52, '#5c4732', '#1c150e', 4);
  c.circle(128, 104, 28, '#f5c79e', '#1c150e', 4);
  c.ellipse(128, 84, 30, 14, '#b87a3d', '#1c150e', 3);
  // Heroic frying pan shield!
  c.circle(184, 154, 32, '#3d4559', '#12151f', 4);
  c.line(154, 184, 126, 212, 10, '#3d4559');
});

drawCardArt('lr_003', 'lr', (c) => {
  // Sneaky Cave-Riddler
  c.glow(128, 134, 86, '#ffd454', 0.6);
  c.ellipse(128, 178, 42, 38, '#a6a89e', '#1a1c1a', 4);
  c.circle(128, 118, 30, '#b8bab0', '#1a1c1a', 4);
  c.circle(114, 114, 10, '#3df2ff', '#1a1c1a', 3);
  c.circle(142, 114, 10, '#3df2ff', '#1a1c1a', 3);
  c.ring(128, 176, 16, 6, '#ffd454', true);
});

drawCardArt('lr_004', 'lr', (c) => {
  // Blonde Elf Bow-Surfer
  c.glow(166, 112, 78, '#7ce8ff', 0.65);
  c.ellipse(116, 182, 38, 54, '#2d7a4f', '#0d2618', 4);
  c.circle(116, 100, 26, '#fae0c5', '#1c1610', 4);
  c.ellipse(116, 86, 30, 18, '#ffe270', '#1c1610', 3);
  c.ring(168, 132, 46, 6, '#d9a441');
  c.line(124, 132, 224, 96, 6, '#7ce8ff', true);
});

drawCardArt('lr_005', 'lr', (c) => {
  // Grumpy Braided Axe-Dwarf
  c.glow(128, 130, 86, '#ffb833', 0.55);
  c.ellipse(128, 184, 58, 48, '#8a2b2b', '#240b0b', 4);
  c.circle(128, 108, 32, '#f2be99', '#240b0b', 4);
  c.triangle(128, 186, 88, 116, 168, 116, '#c95a22', '#240b0b');
  c.ellipse(128, 86, 36, 16, '#8c96ab', '#181c26', 4);
  c.line(184, 72, 184, 218, 9, '#6e4526');
  c.ellipse(184, 104, 34, 22, '#cfd8e8', '#181c26', 4);
});

drawCardArt('lr_006', 'lr', (c) => {
  // Brooding Ranger Heir
  c.glow(178, 98, 86, '#ffe57f', 0.7);
  c.triangle(128, 94, 62, 232, 194, 232, '#2d3b32', '#0d1410');
  c.circle(128, 96, 26, '#f2c19b', '#17110d', 4);
  c.ellipse(128, 80, 28, 16, '#2e221b', '#17110d', 3);
  c.line(150, 186, 222, 48, 10, '#e8f4ff', true);
  c.line(136, 164, 174, 182, 8, '#ffd454');
});

drawCardArt('lr_007', 'lr', (c) => {
  // Slow-Talking Tree-Elder
  c.glow(128, 118, 98, '#57f074', 0.62);
  c.ellipse(128, 84, 78, 48, '#2b8a3e', '#0d2613', 4);
  c.rect(92, 98, 72, 128, '#6b472a', '#1f130b');
  c.circle(114, 128, 8, '#ffe052');
  c.circle(142, 128, 8, '#ffe052');
  c.triangle(128, 188, 100, 146, 156, 146, '#3fa34d', '#0d2613');
});

drawCardArt('lr_008', 'lr', (c) => {
  // Convenience Giant Eagle
  c.glow(128, 118, 110, '#ffe478', 0.78);
  c.triangle(128, 116, 18, 66, 78, 154, '#8c5a32', '#1f130a');
  c.triangle(128, 116, 238, 66, 178, 154, '#8c5a32', '#1f130a');
  c.ellipse(128, 146, 38, 46, '#754724', '#1f130a', 4);
  c.circle(128, 96, 26, '#fff7e6', '#1f130a', 4);
  c.triangle(128, 104, 116, 120, 140, 120, '#ffb81c', '#1f130a');
});

drawCardArt('lr_009', 'lr', (c) => {
  // Shadow-Flame Bridge Demon
  c.glow(128, 120, 116, '#ff521f', 0.82);
  c.triangle(128, 114, 24, 52, 74, 176, '#2a1624', '#0a0509');
  c.triangle(128, 114, 232, 52, 182, 176, '#2a1624', '#0a0509');
  c.ellipse(128, 166, 54, 60, '#2e1a21', '#0a0509', 5);
  c.circle(128, 98, 34, '#381d22', '#0a0509', 4);
  c.line(96, 86, 68, 46, 11, '#ff7b1f');
  c.line(160, 86, 188, 46, 11, '#ff7b1f');
  c.circle(116, 98, 7, '#ffdd33');
  c.circle(140, 98, 7, '#ffdd33');
  c.line(174, 148, 236, 94, 9, '#ff881f', true);
});

drawCardArt('lr_010', 'lr', (c) => {
  // Elven Travel Cracker
  c.glow(128, 128, 96, '#80ff99', 0.72);
  c.ellipse(128, 128, 74, 62, '#2eb84f', '#0d2e16', 5);
  c.rect(88, 92, 80, 72, '#f5d284', '#6b4518');
  c.line(88, 92, 168, 164, 4, '#c48d3b');
  c.line(168, 92, 88, 164, 4, '#c48d3b');
});

drawCardArt('lr_011', 'lr', (c) => {
  // You Shall Not Advance!
  c.glow(128, 118, 118, '#fff299', 0.9);
  c.ring(128, 128, 82, 8, '#ffd454', true);
  c.ring(128, 128, 52, 6, '#ffffff', true);
  c.line(128, 42, 128, 224, 12, '#8c6239');
  c.circle(128, 56, 22, '#ffffff', '#ffd454', 5);
});

drawCardArt('lr_012', 'lr', (c) => {
  // Volcano Jewelry Toss
  c.glow(128, 108, 114, '#ff6e1f', 0.82);
  c.triangle(128, 86, 26, 240, 230, 240, '#2e1d26', '#0c070b');
  c.triangle(128, 86, 96, 140, 160, 140, '#ff591f');
  c.ring(128, 72, 26, 8, '#ffd454', true);
  c.line(128, 86, 72, 28, 7, '#ffaa24', true);
  c.line(128, 86, 184, 28, 7, '#ffaa24', true);
});

drawCardArt('lr_013', 'lr', (c) => {
  // Second Breakfast Basket
  c.glow(128, 126, 96, '#ffe066', 0.72);
  c.ring(128, 116, 48, 8, '#a66b32');
  c.ellipse(128, 166, 68, 42, '#c7853e', '#361f0b', 5);
  c.ellipse(104, 134, 22, 14, '#f5c26b', '#4d2b0d', 3);
  c.ellipse(146, 132, 24, 14, '#d9483b', '#4d140d', 3);
  c.circle(128, 122, 16, '#fff2b2', '#6b4214', 3);
});

drawCardArt('lr_014', 'lr', (c) => {
  // The One Shiny Ring
  c.glow(128, 128, 112, '#ffb81c', 0.85);
  c.ring(128, 128, 62, 18, '#ffd454');
  c.ring(128, 128, 62, 6, '#fff7cc', true);
  c.ring(128, 128, 74, 3, '#ff6e1f', true);
});

// Mage portrait: Grandalf the Mildly Gray
{
  const c = new Canvas(SIZE, SIZE);
  c.bg('#111829', '#2b3957', '#101421', 128, 96, '#ffe066', 152);
  c.stars(77, 44, '#fff6cc');
  c.glow(194, 96, 68, '#ffffff', 0.85);
  c.triangle(128, 108, 52, 248, 204, 248, '#6a748a', '#161a24');
  c.circle(128, 118, 32, '#f2c7a4', '#161a24', 4);
  c.triangle(128, 214, 92, 132, 164, 132, '#e6edf7', '#161a24');
  c.triangle(128, 20, 74, 98, 182, 98, '#545f75', '#161a24');
  c.ellipse(128, 98, 62, 14, '#545f75', '#161a24', 4);
  c.circle(116, 114, 5, '#1c2436');
  c.circle(140, 114, 5, '#1c2436');
  c.line(194, 84, 194, 236, 10, '#78502c');
  c.circle(194, 86, 16, '#ffffff', '#ffd454', 4);
  c.save(path.join(MAGES_DIR, 'ring_fellowship_mage.png'));
}

// =========================================================================
// 4. 4-FRAME 128x32 SPRITE SHEETS FOR ALL 27 NEW CREATURES
// =========================================================================
const CREATURE_SPRITES = [
  // Space Skirmish (Shadow)
  ['sw_001', { body: '#e6ecf5', accent: '#ffffff', eye: '#1a1c29', shape: 'hero', prop: 'saber' }],
  ['sw_002', { body: '#dce4f2', accent: '#2d68ff', eye: '#ff3b5c', shape: 'round' }],
  ['sw_003', { body: '#6e4226', accent: '#8c5633', eye: '#ffe066', shape: 'tall', prop: 'shield' }],
  ['sw_004', { body: '#2a2d40', accent: '#f0e2c8', eye: '#ff4d6d', shape: 'hero', prop: 'saber' }],
  ['sw_005', { body: '#bfa580', accent: '#5cb85c', eye: '#ffe875', shape: 'round', prop: 'staff' }],
  ['sw_006', { body: '#ede2cc', accent: '#e6b84c', hi: '#3df2ff', eye: '#3df2ff', shape: 'hero', prop: 'saber' }],
  ['sw_007', { body: '#3f6e52', accent: '#4a7d5c', hi: '#ff7b24', eye: '#11161f', shape: 'winged' }],
  ['sw_008', { body: '#1c1c2b', accent: '#2b2b42', hi: '#ff2644', eye: '#ff334b', shape: 'tall', prop: 'saber' }],
  ['sw_009', { body: '#1a112b', accent: '#4a2f6e', hi: '#6bf0ff', eye: '#ffe44d', shape: 'tall', prop: 'staff' }],
  // Super Plumber Bros (Fire)
  ['mb_001', { body: '#a65726', accent: '#f5d2a4', eye: '#ffffff', shape: 'round' }],
  ['mb_002', { body: '#2d5ce6', accent: '#27b848', eye: '#141414', shape: 'tall', prop: 'shield' }],
  ['mb_003', { body: '#e6392e', accent: '#f7f2dc', eye: '#ffe066', shape: 'round' }],
  ['mb_004', { body: '#3fd654', accent: '#f7f7f0', eye: '#141414', shape: 'hero' }],
  ['mb_005', { body: '#22b84a', accent: '#e62e3d', hi: '#ff991f', eye: '#ffffff', shape: 'tall' }],
  ['mb_006', { body: '#ff7ec3', accent: '#ffe052', hi: '#ff59a8', eye: '#3b1029', shape: 'hero', prop: 'staff' }],
  ['mb_007', { body: '#232633', accent: '#ff334b', eye: '#ffffff', shape: 'round' }],
  ['mb_008', { body: '#2e8c40', accent: '#ff4524', hi: '#f7d86a', eye: '#ff263b', shape: 'tall', prop: 'shield' }],
  ['mb_009', { body: '#ff453a', accent: '#ffd454', hi: '#3df2ff', eye: '#ffffff', shape: 'hero', prop: 'saber' }],
  // Lord of the Bling (Light)
  ['lr_001', { body: '#2f6e42', accent: '#f5caa4', hi: '#6bf0ff', eye: '#1c140e', shape: 'hero', prop: 'saber' }],
  ['lr_002', { body: '#5c4732', accent: '#b87a3d', hi: '#8992a8', eye: '#1c140e', shape: 'hero', prop: 'shield' }],
  ['lr_003', { body: '#9fa398', accent: '#b8bab0', hi: '#ffd454', eye: '#3df2ff', shape: 'round' }],
  ['lr_004', { body: '#2d7a4f', accent: '#ffe270', hi: '#7ce8ff', eye: '#1c1610', shape: 'tall', prop: 'staff' }],
  ['lr_005', { body: '#8a2b2b', accent: '#c95a22', hi: '#cfd8e8', eye: '#1c140e', shape: 'hero', prop: 'shield' }],
  ['lr_006', { body: '#2d3b32', accent: '#f2c19b', hi: '#e8f4ff', eye: '#1c140e', shape: 'tall', prop: 'saber' }],
  ['lr_007', { body: '#6b472a', accent: '#2b8a3e', eye: '#ffe052', shape: 'tall', prop: 'shield' }],
  ['lr_008', { body: '#754724', accent: '#8c5a32', hi: '#fff7e6', eye: '#ffb81c', shape: 'winged' }],
  ['lr_009', { body: '#2e1a21', accent: '#ff521f', hi: '#ffae2b', eye: '#ffdd33', shape: 'winged', prop: 'saber' }],
];

for (const [id, spec] of CREATURE_SPRITES) {
  saveSpriteSheet(id, spec);
}

console.log(
  `Generated 42 parody cards, 3 mage portraits, and ${CREATURE_SPRITES.length} creature sprite sheets!`
);
