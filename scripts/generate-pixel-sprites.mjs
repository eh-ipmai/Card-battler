#!/usr/bin/env node
/**
 * Generates rich 256x256 Hi-Bit / 64-Bit pixel-driven fantasy card illustrations
 * (using layered volumetric glow, rim-lit shaded forms, textured stone/forest
 * dungeon environments, and crisp dark outlines) for the Water & Nature roster.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZE = 256;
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

class HiBitCanvas {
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

  /**
   * Rich atmospheric dungeon/landscape gradient with subtle hi-bit ordered dither & stone horizon.
   */
  atmosphere(topHex, midHex, botHex, glowX, glowY, glowHex, glowR = 135) {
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
        const glowAmt = Math.max(0, 1 - d / glowR);
        const gPow = glowAmt * glowAmt * 0.62;
        const grain = (hash2d(x >> 1, y >> 1) - 0.5) * 10;

        // Subtle vignette toward edges
        const edgeD = Math.hypot((x - 128) / 150, (y - 128) / 150);
        const vig = Math.max(0, (edgeD - 0.65) * 85);

        const col = [
          Math.max(0, Math.min(255, Math.round(base[0] + cGlow[0] * gPow + grain - vig))),
          Math.max(0, Math.min(255, Math.round(base[1] + cGlow[1] * gPow + grain - vig))),
          Math.max(0, Math.min(255, Math.round(base[2] + cGlow[2] * gPow + grain - vig))),
          255,
        ];
        this.blend(x, y, col);
      }
    }
  }

  radialGlow(cx, cy, r, colorHex, maxAlpha = 180) {
    const c = hex(colorHex);
    const r2 = r * r;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y += 1) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x += 1) {
        const d2 = (x - cx) ** 2 + (y - cy) ** 2;
        if (d2 >= r2) continue;
        const falloff = 1 - Math.sqrt(d2) / r;
        const alpha = Math.round(falloff * falloff * maxAlpha);
        this.blend(x, y, [c[0], c[1], c[2], alpha], true);
      }
    }
  }

  /**
   * 3D-shaded sphere/ellipse with directional rim light & crisp dark ink outline!
   */
  shadedEllipse(cx, cy, rx, ry, darkHex, midHex, hiHex, rimHex = null, outlinePx = 2) {
    const cDark = hex(darkHex);
    const cMid = hex(midHex);
    const cHi = hex(hiHex);
    const cRim = rimHex ? hex(rimHex) : null;
    const ink = hex('#060810');

    const pad = outlinePx + 2;
    for (let y = Math.floor(cy - ry - pad); y <= Math.ceil(cy + ry + pad); y += 1) {
      for (let x = Math.floor(cx - rx - pad); x <= Math.ceil(cx + rx + pad); x += 1) {
        const nx = (x - cx) / rx;
        const ny = (y - cy) / ry;
        const dist = Math.hypot(nx, ny);
        const outEdge = 1 + outlinePx / Math.min(rx, ry);

        if (dist > outEdge) continue;
        if (dist > 1) {
          this.blend(x, y, ink);
          continue;
        }

        // Directional top-left lighting + bottom-right ambient occlusion
        const light = Math.max(0, Math.min(1, 0.55 - nx * 0.42 - ny * 0.52));
        let col =
          light < 0.5
            ? mix(cDark, cMid, light * 2)
            : mix(cMid, cHi, (light - 0.5) * 2);

        if (cRim && dist > 0.78 && nx > 0.15) {
          col = mix(col, cRim, ((dist - 0.78) / 0.22) * 0.75);
        }

        const n = (hash2d(x >> 1, y >> 1) - 0.5) * 10;
        this.blend(x, y, [
          Math.max(0, Math.min(255, Math.round(col[0] + n))),
          Math.max(0, Math.min(255, Math.round(col[1] + n))),
          Math.max(0, Math.min(255, Math.round(col[2] + n))),
          255,
        ]);
      }
    }
  }

  stroke(x0, y0, x1, y1, width, colorHex, additive = false) {
    const c = hex(colorHex);
    const steps = Math.max(Math.hypot(x1 - x0, y1 - y0), 1);
    const r = width / 2;
    for (let i = 0; i <= steps; i += 1) {
      const px = x0 + ((x1 - x0) * i) / steps;
      const py = y0 + ((y1 - y0) * i) / steps;
      for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy += 1) {
        for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx += 1) {
          const d = Math.hypot(dx, dy);
          if (d <= r) {
            const a = additive ? Math.round((1 - d / (r + 0.5)) * 220) : 255;
            this.blend(px + dx, py + dy, [c[0], c[1], c[2], a], additive);
          }
        }
      }
    }
  }

  sparkle(x, y, r, colorHex) {
    this.radialGlow(x, y, r * 3, colorHex, 150);
    this.stroke(x - r, y, x + r, y, 2, '#ffffff', true);
    this.stroke(x, y - r, x, y + r, 2, '#ffffff', true);
  }

  polygon(points, darkHex, midHex, hiHex, outline = true) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [px, py] of points) {
      minX = Math.min(minX, px);
      maxX = Math.max(maxX, px);
      minY = Math.min(minY, py);
      maxY = Math.max(maxY, py);
    }
    const cDark = hex(darkHex);
    const cMid = hex(midHex);
    const cHi = hex(hiHex);

    const inside = (x, y) => {
      let ok = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [xi, yi] = points[i];
        const [xj, yj] = points[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
          ok = !ok;
        }
      }
      return ok;
    };

    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y += 1) {
      for (let x = Math.floor(minX); x <= Math.ceil(maxX); x += 1) {
        if (!inside(x, y)) continue;
        const t = (y - minY) / Math.max(1, maxY - minY);
        const col = t < 0.5 ? mix(cHi, cMid, t * 2) : mix(cMid, cDark, (t - 0.5) * 2);
        const n = (hash2d(x >> 1, y >> 1) - 0.5) * 12;
        this.blend(x, y, [
          Math.max(0, Math.min(255, Math.round(col[0] + n))),
          Math.max(0, Math.min(255, Math.round(col[1] + n))),
          Math.max(0, Math.min(255, Math.round(col[2] + n))),
          255,
        ]);
      }
    }

    if (outline) {
      for (let i = 0; i < points.length; i += 1) {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        this.stroke(a[0], a[1], b[0], b[1], 3, '#060810');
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

// 1. water_002: Frost Sniper (Hi-Bit Blizzard Marksman)
{
  const g = new HiBitCanvas();
  g.atmosphere('#071226', '#10294f', '#0a1830', 180, 95, '#3df2ff', 170);
  // Jagged frozen peaks in background
  g.polygon([[0, 210], [52, 118], [105, 195], [168, 92], [255, 185], [255, 255], [0, 255]], '#0a1b36', '#153463', '#275996', false);

  // Flowing frost mantle & armored shoulders
  g.polygon([[48, 252], [68, 128], [136, 128], [162, 252]], '#0d264d', '#1c5296', '#4aa8ff');
  g.shadedEllipse(104, 152, 44, 32, '#133566', '#266bc2', '#70c4ff', '#d6fbff', 3);

  // Pointed assassin frost hood + deep shadow face + glowing cyan eyes
  g.polygon([[64, 122], [104, 38], [148, 118], [104, 138]], '#0d2954', '#2265b8', '#78ccff');
  g.shadedEllipse(106, 98, 24, 22, '#050812', '#0a1024', '#162345', null, 2);
  g.radialGlow(98, 96, 14, '#3df2ff', 220);
  g.radialGlow(116, 96, 14, '#3df2ff', 220);
  g.shadedEllipse(98, 96, 5, 3, '#3df2ff', '#b8fdff', '#ffffff', null, 0);
  g.shadedEllipse(116, 96, 5, 3, '#3df2ff', '#b8fdff', '#ffffff', null, 0);

  // Crystalline ice crossbow + blazing frozen lance
  g.stroke(118, 152, 224, 96, 14, '#060810');
  g.stroke(118, 152, 224, 96, 9, '#5ec2ff');
  g.stroke(170, 56, 204, 168, 12, '#060810');
  g.stroke(170, 56, 204, 168, 7, '#a8f4ff');
  g.stroke(148, 138, 242, 86, 6, '#3df2ff', true);
  g.stroke(148, 138, 242, 86, 3, '#ffffff', true);
  g.radialGlow(236, 88, 38, '#3df2ff', 210);
  g.sparkle(236, 88, 16, '#9ef7ff');
  for (const [x, y, r] of [[42, 64, 5], [218, 42, 6], [232, 162, 5], [70, 188, 4], [198, 210, 5]]) {
    g.sparkle(x, y, r, '#b8f7ff');
  }
  g.save('water_002.png');
}

// 2. water_003: Tidal Wave (Colossal Arcane Surge)
{
  const g = new HiBitCanvas();
  g.atmosphere('#060e21', '#0e2852', '#081833', 130, 110, '#24b0ff', 190);
  g.shadedEllipse(136, 214, 135, 68, '#082552', '#10498f', '#2482d6', '#7ce8ff', 2);
  g.shadedEllipse(118, 164, 108, 86, '#0b346e', '#1a6ec4', '#4ec4ff', '#d6fbff', 3);
  g.shadedEllipse(96, 116, 78, 66, '#1458a8', '#2f9ef0', '#8ee3ff', '#ffffff', 3);
  // Hollow swirling interior curl
  g.shadedEllipse(134, 108, 46, 40, '#071733', '#0d2a57', '#174580', null, 2);

  // Roaring sea-foam crest & arcane spray
  for (const [cx, cy, r] of [
    [122, 56, 26], [156, 66, 24], [186, 88, 22], [90, 64, 24],
    [60, 88, 20], [204, 124, 24], [176, 152, 20],
  ]) {
    g.shadedEllipse(cx, cy, r, r * 0.85, '#6cd4ff', '#c9f8ff', '#ffffff', null, 2);
  }
  g.radialGlow(148, 82, 75, '#4ee8ff', 140);
  for (const [x, y, r] of [[218, 52, 8], [232, 92, 6], [178, 34, 7], [46, 54, 6], [228, 168, 7]]) {
    g.sparkle(x, y, r, '#b8faff');
  }
  g.save('water_003.png');
}

// 3. water_004: Storm Sprite (Crackling Thunder Elemental)
{
  const g = new HiBitCanvas();
  g.atmosphere('#080c24', '#162354', '#0b1330', 128, 120, '#3beeff', 180);
  // Sweeping jagged lightning wings
  const leftWing = [[124, 120], [24, 42], [72, 94], [18, 108], [84, 134], [52, 166], [116, 144]];
  const rightWing = [[132, 120], [232, 42], [184, 94], [238, 108], [172, 134], [204, 166], [140, 144]];
  g.polygon(leftWing, '#1552b5', '#2ea8ff', '#aef7ff');
  g.polygon(rightWing, '#1552b5', '#2ea8ff', '#aef7ff');

  // Crackling yellow-white thunderbolts
  g.stroke(128, 120, 42, 54, 7, '#ffe94d', true);
  g.stroke(128, 120, 214, 54, 7, '#ffe94d', true);
  g.stroke(128, 154, 94, 204, 10, '#3beeff', true);
  g.stroke(94, 204, 152, 236, 9, '#ffe94d', true);

  // Radiant sprite core & fierce glowing eyes
  g.radialGlow(128, 120, 82, '#3beeff', 200);
  g.shadedEllipse(128, 120, 42, 44, '#1558bd', '#33b8ff', '#d9fcff', '#ffffff', 3);
  g.shadedEllipse(112, 114, 9, 6, '#ff9d00', '#ffe94d', '#ffffff', null, 1);
  g.shadedEllipse(144, 114, 9, 6, '#ff9d00', '#ffe94d', '#ffffff', null, 1);
  g.sparkle(42, 54, 10, '#ffe94d');
  g.sparkle(214, 54, 10, '#ffe94d');
  g.sparkle(128, 52, 9, '#b8faff');
  g.save('water_004.png');
}

// 4. nature_001: Briar Golem (Ancient Mossy Stone Sentinel)
{
  const g = new HiBitCanvas();
  g.atmosphere('#08170f', '#153624', '#0c2116', 128, 115, '#54f074', 175);
  // Hulking stone shoulders & armored monolith chest
  g.polygon([[42, 246], [50, 88], [206, 88], [214, 246]], '#252e2b', '#4d5e57', '#899e94');
  g.shadedEllipse(62, 112, 38, 34, '#29332f', '#576b63', '#9db3a9', '#6eff88', 3);
  g.shadedEllipse(194, 112, 38, 34, '#29332f', '#576b63', '#9db3a9', '#6eff88', 3);

  // Embedded monolithic head + blazing emerald rune eyes
  g.polygon([[86, 96], [96, 44], [160, 44], [170, 96]], '#28332f', '#53665e', '#92a89e');
  g.radialGlow(110, 72, 22, '#9eff4d', 230);
  g.radialGlow(146, 72, 22, '#9eff4d', 230);
  g.shadedEllipse(110, 72, 9, 5, '#42c94d', '#baff59', '#ffffff', null, 1);
  g.shadedEllipse(146, 72, 9, 5, '#42c94d', '#baff59', '#ffffff', null, 1);

  // Massive armored fists
  g.shadedEllipse(38, 178, 32, 42, '#242e2a', '#4f6159', '#8da398', '#6eff88', 3);
  g.shadedEllipse(218, 178, 32, 42, '#242e2a', '#4f6159', '#8da398', '#6eff88', 3);

  // Living glowing thorny vines wrapped across the golem
  g.stroke(46, 112, 210, 196, 18, '#07140b');
  g.stroke(46, 112, 210, 196, 12, '#238c3e');
  g.stroke(52, 110, 206, 190, 5, '#7aff88');
  g.stroke(210, 112, 46, 196, 18, '#07140b');
  g.stroke(210, 112, 46, 196, 12, '#238c3e');
  g.stroke(204, 110, 52, 190, 5, '#7aff88');
  for (const [x, y] of [[78, 124], [128, 154], [178, 180], [176, 128], [80, 182]]) {
    g.sparkle(x, y, 7, '#a8ff66');
  }
  g.save('nature_001.png');
}

// 5. nature_002: Oak Behemoth (Colossal Ancient Ent Boss)
{
  const g = new HiBitCanvas();
  g.atmosphere('#0d0f24', '#1d2b38', '#102418', 128, 130, '#a8ff59', 190);
  // Sweeping horned oak branches + lush glowing emerald canopy
  g.stroke(94, 86, 22, 18, 22, '#090b08');
  g.stroke(94, 86, 22, 18, 15, '#6b3e1f');
  g.stroke(162, 86, 234, 18, 22, '#090b08');
  g.stroke(162, 86, 234, 18, 15, '#6b3e1f');
  for (const [x, y, r] of [[44, 34, 30], [92, 34, 28], [128, 26, 34], [164, 34, 28], [212, 34, 30]]) {
    g.shadedEllipse(x, y, r, r * 0.8, '#135424', '#269e43', '#75f27d', '#e3ff78', 3);
  }

  // Towering gnarled trunk body
  g.shadedEllipse(128, 142, 72, 76, '#2e1a0d', '#63391d', '#996036', '#69e874', 3);

  // Blazing ancient golden-emerald rune core + fierce eyes
  g.radialGlow(128, 146, 56, '#b8ff4d', 220);
  g.shadedEllipse(128, 146, 22, 26, '#1c8033', '#75ff66', '#fff799', null, 2);
  g.radialGlow(102, 92, 18, '#ffe959', 230);
  g.radialGlow(154, 92, 18, '#ffe959', 230);
  g.shadedEllipse(102, 92, 10, 6, '#e09b16', '#ffe959', '#ffffff', null, 1);
  g.shadedEllipse(154, 92, 10, 6, '#e09b16', '#ffe959', '#ffffff', null, 1);

  // Colossal smashing bark fists + ground shockwave
  g.shadedEllipse(44, 192, 34, 36, '#2b180c', '#5e361b', '#915b33', '#7aff88', 3);
  g.shadedEllipse(212, 192, 34, 36, '#2b180c', '#5e361b', '#915b33', '#7aff88', 3);
  g.stroke(18, 234, 238, 234, 9, '#69ff7a', true);
  g.stroke(38, 242, 218, 242, 4, '#fff27a', true);
  g.save('nature_002.png');
}

// 6. nature_003: Spring Sprout (Enchanted Leaf-Knight Spirit)
{
  const g = new HiBitCanvas();
  g.atmosphere('#0a2117', '#164530', '#0c261b', 128, 118, '#8cff66', 180);
  // Flowing enchanted leaf cape
  g.polygon([[60, 236], [84, 124], [164, 124], [186, 236]], '#114d28', '#22964b', '#5ee87d');

  // Twin dynamic sprout crest leaves
  g.polygon([[128, 86], [68, 22], [116, 42]], '#176e30', '#3ad65b', '#b5ff80');
  g.polygon([[128, 86], [192, 28], [146, 52]], '#135c28', '#2bb84c', '#8cff73');

  // Agile spirit knight head & heroic glowing eyes
  g.shadedEllipse(128, 116, 42, 40, '#196e31', '#38cf58', '#a3ff80', '#f0ff9e', 3);
  g.radialGlow(112, 114, 16, '#e3ff78', 220);
  g.radialGlow(144, 114, 16, '#e3ff78', 220);
  g.shadedEllipse(112, 114, 7, 9, '#123819', '#cfff66', '#ffffff', null, 1);
  g.shadedEllipse(144, 114, 7, 9, '#123819', '#cfff66', '#ffffff', null, 1);

  // Glowing emerald leaf blade
  g.stroke(162, 174, 234, 98, 16, '#07140c');
  g.stroke(162, 174, 234, 98, 10, '#5ef274');
  g.stroke(166, 170, 232, 100, 4, '#ffffff', true);

  // Orbiting radiant healing magic orbs
  for (const [x, y, r] of [[44, 88, 12], [58, 192, 10], [208, 186, 11], [196, 62, 9]]) {
    g.radialGlow(x, y, r * 2.8, '#9eff66', 190);
    g.shadedEllipse(x, y, r, r, '#24a845', '#b5ff78', '#ffffff', null, 1);
  }
  g.save('nature_003.png');
}

// 7. nature_004: Mossy Amulet (Legendary Healing Relic)
{
  const g = new HiBitCanvas();
  g.atmosphere('#081712', '#123326', '#091c15', 128, 134, '#54f078', 190);
  g.radialGlow(128, 136, 112, '#36e36a', 175);

  // Golden pendant chain
  g.stroke(72, 10, 128, 68, 10, '#070a08');
  g.stroke(72, 10, 128, 68, 6, '#e0a92b');
  g.stroke(184, 10, 128, 68, 10, '#070a08');
  g.stroke(184, 10, 128, 68, 6, '#e0a92b');

  // Sculpted antique gold medallion frame
  g.shadedEllipse(128, 142, 60, 72, '#69430a', '#d99e26', '#fff29c', '#ffffff', 3);

  // Faceted glowing emerald centerpiece gem
  g.shadedEllipse(128, 142, 34, 46, '#0c5c29', '#24d95d', '#baffc9', '#ffffff', 3);
  g.radialGlow(128, 142, 48, '#6eff8a', 170);
  g.polygon([[118, 114], [134, 118], [124, 146], [110, 138]], '#8aff9c', '#d6ffde', '#ffffff', false);

  // Living golden-green vines wrapping the amulet
  g.stroke(66, 168, 190, 114, 12, '#07140b');
  g.stroke(66, 168, 190, 114, 7, '#30bf4d');
  g.stroke(74, 178, 184, 174, 10, '#07140b');
  g.stroke(74, 178, 184, 174, 6, '#5ef073');

  for (const [x, y, r] of [[52, 86, 9], [204, 82, 10], [56, 204, 8], [202, 198, 9], [128, 44, 8]]) {
    g.sparkle(x, y, r, '#fff08a');
  }
  g.save('nature_004.png');
}

// 8. nature_005: Wild Growth (Arcane Root Armor Surge)
{
  const g = new HiBitCanvas();
  g.atmosphere('#07140d', '#11301e', '#0a1f13', 128, 138, '#5ef073', 190);
  g.radialGlow(128, 142, 105, '#42e368', 160);

  // Spiraling armored roots erupting upward
  const roots = [
    [[66, 244], [48, 168], [94, 102], [78, 36]],
    [[128, 246], [164, 172], [104, 106], [134, 24]],
    [[190, 244], [208, 162], [156, 96], [186, 40]],
  ];
  for (const pts of roots) {
    for (let i = 0; i < pts.length - 1; i += 1) {
      g.stroke(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 24, '#07120a');
      g.stroke(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 16, '#237530');
      g.stroke(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 8, '#54e065');
      g.stroke(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 3, '#c7ff8c', true);
    }
  }

  // Luminous protective energy rings & golden pollen motes
  for (let i = 0; i < 36; i += 1) {
    const a1 = (Math.PI * 2 * i) / 36;
    const a2 = (Math.PI * 2 * (i + 1)) / 36;
    g.stroke(
      128 + Math.cos(a1) * 92,
      146 + Math.sin(a1) * 26,
      128 + Math.cos(a2) * 92,
      146 + Math.sin(a2) * 26,
      6,
      '#8cff73',
      true
    );
  }
  for (const [x, y, r] of [[54, 72, 9], [204, 88, 9], [116, 68, 8], [168, 182, 8], [72, 198, 7], [128, 24, 10]]) {
    g.sparkle(x, y, r, '#ffe966');
  }
  g.save('nature_005.png');
}

console.log('Generated 8 lush 256x256 hi-bit 64-bit illustrations in public/assets/cards/');
