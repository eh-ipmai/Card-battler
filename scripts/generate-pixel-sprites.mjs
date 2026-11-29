#!/usr/bin/env node
/**
 * Generates crisp 64x64 32-bit pixel art PNG sprites (using built-in node:zlib)
 * for cards that need local sandbox pixel art assets.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZE = 64;
const OUT_DIR = path.resolve('public/assets/cards');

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
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * stride] = 0; // filter none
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

function hex(str) {
  const clean = str.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
    255,
  ];
}

class PixelCanvas {
  constructor(w = SIZE, h = SIZE) {
    this.w = w;
    this.h = h;
    this.buf = Buffer.alloc(w * h * 4);
  }

  set(x, y, color) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.w || iy >= this.h) return;
    const idx = (iy * this.w + ix) * 4;
    this.buf[idx] = color[0];
    this.buf[idx + 1] = color[1];
    this.buf[idx + 2] = color[2];
    this.buf[idx + 3] = color[3];
  }

  rect(x, y, w, h, color) {
    for (let dy = 0; dy < h; dy += 1) {
      for (let dx = 0; dx < w; dx += 1) {
        this.set(x + dx, y + dy, color);
      }
    }
  }

  circle(cx, cy, r, color) {
    for (let y = -r; y <= r; y += 1) {
      for (let x = -r; x <= r; x += 1) {
        if (x * x + y * y <= r * r) {
          this.set(cx + x, cy + y, color);
        }
      }
    }
  }

  ellipse(cx, cy, rx, ry, color) {
    for (let y = -ry; y <= ry; y += 1) {
      for (let x = -rx; x <= rx; x += 1) {
        if ((x * x) / (rx * rx) + (y * y) / (ry * ry) <= 1) {
          this.set(cx + x, cy + y, color);
        }
      }
    }
  }

  line(x0, y0, x1, y1, color, thickness = 1) {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= steps; i += 1) {
      const x = x0 + ((x1 - x0) * i) / steps;
      const y = y0 + ((y1 - y0) * i) / steps;
      if (thickness <= 1) {
        this.set(x, y, color);
      } else {
        this.circle(x, y, Math.floor(thickness / 2), color);
      }
    }
  }

  ditherBg(topHex, midHex, botHex, starHex = null) {
    const cTop = hex(topHex);
    const cMid = hex(midHex);
    const cBot = hex(botHex);
    const cStar = starHex ? hex(starHex) : null;

    for (let y = 0; y < this.h; y += 1) {
      for (let x = 0; x < this.w; x += 1) {
        const checker = (x + y) % 2 === 0;
        let col = cMid;
        if (y < 18) col = cTop;
        else if (y < 24) col = checker ? cTop : cMid;
        else if (y < 44) col = cMid;
        else if (y < 50) col = checker ? cMid : cBot;
        else col = cBot;
        this.set(x, y, col);
      }
    }

    // Cracked pixel ground tiles
    const floorDark = [
      Math.max(0, cBot[0] - 18),
      Math.max(0, cBot[1] - 18),
      Math.max(0, cBot[2] - 18),
      255,
    ];
    for (let x = 0; x < this.w; x += 12) {
      this.line(x, 52, x - 4, 63, floorDark);
    }
    this.line(0, 52, 63, 52, floorDark);

    if (cStar) {
      const pts = [
        [8, 9],
        [52, 11],
        [18, 16],
        [45, 22],
        [57, 30],
        [6, 33],
      ];
      for (const [sx, sy] of pts) {
        this.set(sx, sy, cStar);
      }
    }
  }

  save(filename) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(
      path.join(OUT_DIR, filename),
      encodePng(this.w, this.h, this.buf)
    );
  }
}

// 1. water_002: Frost Sniper
{
  const c = new PixelCanvas();
  c.ditherBg('#091329', '#12284d', '#0c1c38', '#9eeeff');
  const outline = hex('#070d1a');
  const cloakDark = hex('#143c73');
  const cloakMid = hex('#246ab8');
  const cloakLight = hex('#5cb8ff');
  const ice = hex('#c9f8ff');
  const glow = hex('#4df7ff');

  // Hooded silhouette & cloak
  c.ellipse(26, 42, 14, 15, outline);
  c.ellipse(26, 42, 12, 13, cloakDark);
  c.ellipse(24, 40, 8, 11, cloakMid);
  c.rect(18, 34, 4, 16, cloakLight);

  // Hood & glowing eyes
  c.circle(26, 23, 11, outline);
  c.circle(26, 23, 9, cloakMid);
  c.circle(23, 20, 5, cloakLight);
  c.ellipse(27, 24, 6, 5, outline);
  c.rect(25, 23, 2, 2, glow);
  c.rect(30, 23, 2, 2, glow);

  // Crystal ice crossbow + blazing frozen bolt
  c.line(30, 34, 54, 24, outline, 5);
  c.line(30, 34, 54, 24, cloakLight, 3);
  c.line(42, 15, 48, 39, outline, 4);
  c.line(42, 15, 48, 39, ice, 2);
  c.line(36, 32, 60, 21, glow, 2);
  c.circle(59, 21, 3, ice);
  c.circle(59, 21, 1, hex('#ffffff'));
  // Blizzard sparks
  for (const [x, y] of [
    [52, 13],
    [57, 29],
    [49, 44],
    [13, 24],
    [38, 11],
  ]) {
    c.rect(x, y, 2, 2, ice);
  }
  c.save('water_002.png');
}

// 2. water_003: Tidal Wave
{
  const c = new PixelCanvas();
  c.ditherBg('#071226', '#0d2647', '#0a1b36', '#72d8ff');
  const deep = hex('#0e3f80');
  const mid = hex('#1d72c9');
  const bright = hex('#45baff');
  const foam = hex('#d9fcff');
  const white = hex('#ffffff');

  // Sweeping wave body
  c.ellipse(34, 48, 32, 16, deep);
  c.ellipse(30, 40, 26, 20, mid);
  c.ellipse(24, 30, 18, 16, bright);
  c.circle(32, 25, 11, hex('#0d2647')); // hollow curl interior

  // Cresting foam claws
  for (const [cx, cy, r] of [
    [35, 15, 7],
    [43, 18, 6],
    [49, 24, 5],
    [25, 16, 6],
    [16, 23, 5],
    [52, 34, 6],
  ]) {
    c.circle(cx, cy, r, foam);
    c.circle(cx - 1, cy - 1, Math.max(1, r - 3), white);
  }
  // Arcane water spray droplets
  for (const [x, y] of [
    [54, 12],
    [58, 20],
    [45, 9],
    [12, 13],
    [58, 42],
    [8, 42],
  ]) {
    c.rect(x, y, 2, 2, white);
  }
  c.save('water_003.png');
}

// 3. water_004: Storm Sprite
{
  const c = new PixelCanvas();
  c.ditherBg('#0a1026', '#16234d', '#0e1736', '#a8f2ff');
  const outline = hex('#080c1c');
  const bolt = hex('#ffe94d');
  const cyan = hex('#3beeff');
  const white = hex('#ffffff');
  const blue = hex('#2478e8');

  // Jagged lightning wings
  c.line(32, 30, 8, 12, blue, 5);
  c.line(32, 30, 8, 12, cyan, 3);
  c.line(8, 12, 18, 28, bolt, 2);
  c.line(32, 30, 56, 12, blue, 5);
  c.line(32, 30, 56, 12, cyan, 3);
  c.line(56, 12, 46, 28, bolt, 2);

  // Sprite core body
  c.circle(32, 30, 11, outline);
  c.circle(32, 30, 9, blue);
  c.circle(32, 29, 7, cyan);
  c.circle(32, 28, 4, white);

  // Fierce eyes
  c.rect(28, 27, 2, 3, outline);
  c.rect(34, 27, 2, 3, outline);
  c.rect(28, 27, 2, 1, bolt);
  c.rect(34, 27, 2, 1, bolt);

  // Speed comet tail + lightning zigzags
  c.line(32, 40, 22, 52, cyan, 4);
  c.line(22, 52, 38, 58, bolt, 3);
  c.line(14, 42, 24, 34, bolt, 2);
  c.line(50, 42, 40, 34, bolt, 2);
  c.save('water_004.png');
}

// 4. nature_001: Briar Golem
{
  const c = new PixelCanvas();
  c.ditherBg('#0c1b14', '#163324', '#0f2419', '#8cff9b');
  const outline = hex('#08120c');
  const stoneDark = hex('#3a4540');
  const stoneMid = hex('#5c6e65');
  const stoneLight = hex('#889e92');
  const vine = hex('#23853b');
  const leaf = hex('#52e06b');
  const eye = hex('#b8ff4d');

  // Hulking stone shoulders & torso
  c.rect(12, 18, 40, 32, outline);
  c.rect(14, 20, 36, 28, stoneDark);
  c.rect(16, 21, 32, 22, stoneMid);
  c.rect(18, 21, 24, 6, stoneLight);

  // Head embedded in armor
  c.rect(22, 11, 20, 12, outline);
  c.rect(24, 13, 16, 8, stoneMid);
  c.rect(26, 16, 4, 3, eye);
  c.rect(34, 16, 4, 3, eye);

  // Massive fists & thorny vine shield
  c.rect(6, 28, 12, 22, outline);
  c.rect(8, 30, 8, 18, stoneMid);
  c.rect(46, 28, 12, 22, outline);
  c.rect(48, 30, 8, 18, stoneMid);

  // Glowing thorny vines wrapped across body
  c.line(12, 26, 52, 44, vine, 4);
  c.line(14, 26, 50, 42, leaf, 2);
  c.line(50, 24, 14, 44, vine, 4);
  c.line(48, 24, 16, 42, leaf, 2);

  // Legs
  c.rect(16, 48, 12, 11, outline);
  c.rect(18, 49, 8, 9, stoneDark);
  c.rect(36, 48, 12, 11, outline);
  c.rect(38, 49, 8, 9, stoneDark);
  c.save('nature_001.png');
}

// 5. nature_002: Oak Behemoth
{
  const c = new PixelCanvas();
  c.ditherBg('#121329', '#1e2638', '#14291c', '#d8ff75');
  const outline = hex('#0a0d0a');
  const barkDark = hex('#3d2514');
  const barkMid = hex('#693f22');
  const barkLight = hex('#945f36');
  const canopy = hex('#1f7a34');
  const leafBright = hex('#59e368');
  const core = hex('#ffe959');

  // Towering horned oak branches
  c.line(22, 18, 6, 4, outline, 6);
  c.line(22, 18, 6, 4, barkMid, 4);
  c.line(42, 18, 58, 4, outline, 6);
  c.line(42, 18, 58, 4, barkMid, 4);
  for (const [x, y, r] of [
    [10, 8, 6],
    [54, 8, 6],
    [32, 8, 7],
    [20, 10, 5],
    [44, 10, 5],
  ]) {
    c.circle(x, y, r, canopy);
    c.circle(x - 1, y - 1, Math.max(2, r - 3), leafBright);
  }

  // Massive ent torso
  c.ellipse(32, 34, 18, 18, outline);
  c.ellipse(32, 34, 16, 16, barkDark);
  c.ellipse(31, 33, 13, 14, barkMid);
  c.rect(24, 22, 4, 22, barkLight);

  // Glowing ancient rune chest core & fierce eyes
  c.circle(32, 35, 6, canopy);
  c.circle(32, 35, 4, leafBright);
  c.circle(32, 35, 2, core);
  c.rect(25, 21, 4, 3, core);
  c.rect(35, 21, 4, 3, core);

  // Smashing titan fists + emerald shockwave
  c.circle(11, 46, 8, outline);
  c.circle(11, 46, 6, barkMid);
  c.circle(53, 46, 8, outline);
  c.circle(53, 46, 6, barkMid);
  c.line(6, 56, 58, 56, leafBright, 2);
  c.line(12, 59, 52, 59, core, 1);
  c.save('nature_002.png');
}

// 6. nature_003: Spring Sprout
{
  const c = new PixelCanvas();
  c.ditherBg('#0d241b', '#174030', '#102b1f', '#b5ff9e');
  const outline = hex('#08170f');
  const greenDark = hex('#1d7536');
  const greenMid = hex('#3ac958');
  const greenBright = hex('#8dff73');
  const cape = hex('#219653');
  const orb = hex('#d4ff8a');

  // Flowing leaf cape
  c.ellipse(28, 42, 14, 13, outline);
  c.ellipse(28, 42, 12, 11, cape);

  // Agile sprout-knight head & twin sprout leaves
  c.circle(32, 30, 11, outline);
  c.circle(32, 30, 9, greenMid);
  c.circle(30, 27, 5, greenBright);
  c.line(32, 19, 22, 8, outline, 5);
  c.line(32, 19, 22, 8, greenBright, 3);
  c.line(32, 19, 44, 9, outline, 5);
  c.line(32, 19, 44, 9, greenMid, 3);

  // Heroic eyes & glowing leaf blade
  c.rect(28, 29, 3, 3, outline);
  c.rect(35, 29, 3, 3, outline);
  c.rect(29, 29, 2, 2, orb);
  c.rect(36, 29, 2, 2, orb);

  c.line(42, 42, 56, 26, outline, 5);
  c.line(42, 42, 56, 26, greenBright, 3);
  c.line(42, 42, 56, 26, hex('#ffffff'), 1);

  // Orbiting healing orbs
  for (const [x, y] of [
    [12, 22],
    [16, 48],
    [52, 46],
    [48, 16],
  ]) {
    c.circle(x, y, 3, greenDark);
    c.circle(x, y, 2, orb);
  }
  c.save('nature_003.png');
}

// 7. nature_004: Mossy Amulet
{
  const c = new PixelCanvas();
  c.ditherBg('#0a1a15', '#133025', '#0b1f18', '#a8ff8a');
  const outline = hex('#07120c');
  const goldDark = hex('#8f6416');
  const goldMid = hex('#e0ab2b');
  const goldBright = hex('#ffe97d');
  const gemDark = hex('#147d3d');
  const gemMid = hex('#2ee069');
  const gemBright = hex('#bfffc6');
  const vine = hex('#259942');

  // Radiant healing aura behind amulet
  c.circle(32, 34, 21, hex('#1a4a33'));
  c.circle(32, 34, 15, hex('#236b44'));

  // Chain
  c.line(20, 6, 32, 18, goldMid, 2);
  c.line(44, 6, 32, 18, goldMid, 2);

  // Ornate gold frame
  c.ellipse(32, 35, 14, 17, outline);
  c.ellipse(32, 35, 12, 15, goldDark);
  c.ellipse(32, 34, 10, 13, goldMid);
  c.ellipse(30, 29, 7, 6, goldBright);

  // Glowing emerald core gem
  c.ellipse(32, 35, 7, 10, outline);
  c.ellipse(32, 35, 6, 9, gemDark);
  c.ellipse(32, 35, 5, 7, gemMid);
  c.rect(30, 30, 3, 4, gemBright);
  c.rect(30, 30, 1, 2, hex('#ffffff'));

  // Living vine wrap & sparkles
  c.line(18, 42, 46, 28, vine, 3);
  c.line(20, 44, 44, 42, vine, 2);
  for (const [x, y] of [
    [13, 24],
    [51, 22],
    [15, 50],
    [50, 48],
    [32, 11],
  ]) {
    c.rect(x, y, 2, 2, goldBright);
  }
  c.save('nature_004.png');
}

// 8. nature_005: Wild Growth
{
  const c = new PixelCanvas();
  c.ditherBg('#091710', '#122e1f', '#0d2116', '#9eff8a');
  const outline = hex('#07120b');
  const rootDark = hex('#2b5c25');
  const rootMid = hex('#3ec44e');
  const rootBright = hex('#9eff70');
  const gold = hex('#ffe966');

  // Spiraling armored roots erupting upward
  const curves = [
    [
      [18, 58],
      [12, 40],
      [24, 24],
      [20, 10],
    ],
    [
      [32, 58],
      [42, 42],
      [26, 26],
      [34, 8],
    ],
    [
      [46, 58],
      [52, 38],
      [38, 22],
      [48, 12],
    ],
  ];
  for (const pts of curves) {
    for (let i = 0; i < pts.length - 1; i += 1) {
      c.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], outline, 7);
      c.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], rootDark, 5);
      c.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], rootMid, 3);
      c.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], rootBright, 1);
    }
  }

  // Protective energy aura rings & golden sparks
  c.ellipse(32, 36, 22, 7, rootBright);
  c.ellipse(32, 36, 19, 5, hex('#122e1f'));
  for (const [x, y] of [
    [14, 18],
    [52, 24],
    [28, 16],
    [40, 44],
    [18, 48],
    [32, 6],
  ]) {
    c.rect(x, y, 2, 2, gold);
  }
  c.save('nature_005.png');
}

console.log('Generated 8 crisp 64x64 32-bit pixel art PNG sprites in public/assets/cards/');
