#!/usr/bin/env node
/**
 * Generates 12 transparent-background 4-frame 32-bit pixel sprite sheets (128x32 PNG)
 * for all Creature cards in src/data/cards.json so summoned units come alive
 * standing on top of their elemental card pedestals!
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const FRAME = 32;
const FRAMES = 4;
const OUT_DIR = path.resolve('public/assets/sprites');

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
  ihdr[8] = 8;
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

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

class SpriteFrame {
  constructor(w = FRAME, h = FRAME) {
    this.w = w;
    this.h = h;
    this.buf = Buffer.alloc(w * h * 4); // transparent RGBA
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

  alphaAt(x, y) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0;
    return this.buf[(y * this.w + x) * 4 + 3];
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

  /**
   * Auto-adds a crisp 1px dark pixel outline around all opaque pixels for
   * authentic 32-bit SNES/GBA readability over any background!
   */
  addOutline(outlineColor = hex('#080912')) {
    const toOutline = [];
    for (let y = 0; y < this.h; y += 1) {
      for (let x = 0; x < this.w; x += 1) {
        if (this.alphaAt(x, y) === 0) {
          if (
            this.alphaAt(x - 1, y) > 0 ||
            this.alphaAt(x + 1, y) > 0 ||
            this.alphaAt(x, y - 1) > 0 ||
            this.alphaAt(x, y + 1) > 0
          ) {
            toOutline.push([x, y]);
          }
        }
      }
    }
    for (const [x, y] of toOutline) {
      this.set(x, y, outlineColor);
    }
  }
}

function buildSheet(filename, drawFrameFn) {
  const sheetW = FRAME * FRAMES;
  const sheetH = FRAME;
  const out = Buffer.alloc(sheetW * sheetH * 4);

  for (let f = 0; f < FRAMES; f += 1) {
    const frame = new SpriteFrame(FRAME, FRAME);
    drawFrameFn(frame, f);
    frame.addOutline();

    for (let y = 0; y < FRAME; y += 1) {
      for (let x = 0; x < FRAME; x += 1) {
        const srcIdx = (y * FRAME + x) * 4;
        const dstIdx = (y * sheetW + (f * FRAME + x)) * 4;
        out[dstIdx] = frame.buf[srcIdx];
        out[dstIdx + 1] = frame.buf[srcIdx + 1];
        out[dstIdx + 2] = frame.buf[srcIdx + 2];
        out[dstIdx + 3] = frame.buf[srcIdx + 3];
      }
    }
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, filename), encodePng(sheetW, sheetH, out));
}

const bob = [0, -1, -2, -1];
const breathe = [0, 0, 1, 0];

// 1. fire_001: Ember Imp (bouncing flame-haired speedster)
buildSheet('fire_001_sheet.png', (g, f) => {
  const dy = bob[f];
  const red = hex('#c92a1e');
  const orange = hex('#ff6a1a');
  const yellow = hex('#ffe64d');
  const white = hex('#ffffff');
  const horn = hex('#3b1818');

  // Flickering fire hair spikes
  const hairShift = f % 2 === 0 ? 0 : 1;
  g.line(16, 11 + dy, 11 + hairShift, 3 + dy, orange, 3);
  g.line(16, 11 + dy, 16 - hairShift, 2 + dy, yellow, 3);
  g.line(16, 11 + dy, 22 - hairShift, 4 + dy, orange, 3);
  g.set(15 + hairShift, 2 + dy, white);

  // Imp head & horns
  g.circle(16, 13 + dy, 5, red);
  g.circle(15, 12 + dy, 3, orange);
  g.line(12, 9 + dy, 9, 6 + dy, horn, 2);
  g.line(20, 9 + dy, 23, 6 + dy, horn, 2);
  // Glowing eyes
  g.rect(14, 12 + dy, 2, 2, yellow);
  g.rect(18, 12 + dy, 2, 2, yellow);

  // Lithe body + slashing glowing claws
  g.ellipse(16, 21 + dy, 4, 4, red);
  g.line(12, 20 + dy, 7, 17 + (f % 2), orange, 2);
  g.line(20, 20 + dy, 26, 16 - (f % 2), orange, 2);
  g.set(27, 15 - (f % 2), yellow);
  g.set(6, 16 + (f % 2), yellow);

  // Legs (running stride)
  const stride = f % 2 === 0 ? 2 : -1;
  g.line(14, 24 + dy, 12 - stride, 29, red, 2);
  g.line(18, 24 + dy, 20 + stride, 29, red, 2);
});

// 2. fire_002: Cinder Archer (drawing molten bow)
buildSheet('fire_002_sheet.png', (g, f) => {
  const dy = breathe[f];
  const bone = hex('#e8dec8');
  const armor = hex('#4a2024');
  const cloak = hex('#a6211e');
  const flame = hex('#ff7b1c');
  const bright = hex('#fff066');

  // Cloak + torso
  g.ellipse(13, 21 + dy, 5, 6, cloak);
  g.rect(10, 16 + dy, 6, 8, armor);
  g.line(11, 25 + dy, 10, 30, armor, 2);
  g.line(15, 25 + dy, 17, 30, armor, 2);

  // Hooded skull helm & glowing ember eyes
  g.circle(13, 11 + dy, 4, cloak);
  g.circle(14, 11 + dy, 3, bone);
  g.set(15, 10 + dy, bright);
  g.set(13, 10 + dy, flame);

  // Molten bow & pulsing fire arrow
  const pull = f === 2 ? -2 : f === 1 ? -1 : 0;
  g.line(21, 9 + dy, 24, 17 + dy, flame, 2);
  g.line(24, 17 + dy, 21, 25 + dy, flame, 2);
  g.line(21, 10 + dy, 19 + pull, 17 + dy, bone, 1);
  g.line(21, 24 + dy, 19 + pull, 17 + dy, bone, 1);
  // Blazing arrow
  g.line(16 + pull, 17 + dy, 28, 17 + dy, bright, 1);
  g.circle(27, 17 + dy, f % 2 === 0 ? 2 : 1, flame);
  g.set(28, 17 + dy, hex('#ffffff'));
});

// 3. fire_003: Magma Rhino (armored lava boss snorting sparks)
buildSheet('fire_003_sheet.png', (g, f) => {
  const dy = breathe[f];
  const obs = hex('#2c2838');
  const slate = hex('#4d4661');
  const lava = hex('#ff5917');
  const hot = hex('#ffe659');

  // Massive armored body
  g.ellipse(14, 19 + dy, 9, 7, obs);
  g.ellipse(13, 17 + dy, 7, 4, slate);
  // Pulsing magma cracks
  const glow = f % 2 === 0 ? hot : lava;
  g.line(9, 17 + dy, 16, 21 + dy, lava, 2);
  g.line(10, 17 + dy, 15, 20 + dy, glow, 1);
  g.line(15, 14 + dy, 19, 18 + dy, glow, 1);

  // Charging head + white-hot fiery horn
  g.circle(22, 18 + dy, 5, obs);
  g.circle(22, 17 + dy, 3, slate);
  g.set(23, 16 + dy, hot);
  g.line(25, 16 + dy, 29, 10 + dy, lava, 3);
  g.line(26, 15 + dy, 29, 9 + dy, hot, 1);
  if (f >= 2) {
    g.set(29, 8 + dy, hex('#ffffff'));
    g.set(26, 22, glow); // snorted spark
  }

  // Heavy stomping legs
  const stomp = f === 1 ? -1 : 0;
  g.rect(7, 24 + dy, 4, 6, obs);
  g.rect(13, 24 + dy + stomp, 4, 6, obs);
  g.rect(19, 24 + dy, 4, 6, obs);
});

// 4. tech_001: Tin Sentinel (clockwork shield-knight with rotating gear)
buildSheet('tech_001_sheet.png', (g, f) => {
  const dy = breathe[f];
  const steel = hex('#6e7c96');
  const steelHi = hex('#a6b6d4');
  const brass = hex('#d99b1e');
  const visor = f % 2 === 0 ? hex('#ffe84d') : hex('#ff9924');

  // Spinning brass back-gear
  g.circle(11, 13 + dy, 4, brass);
  const gx = f % 2 === 0 ? 1 : 0;
  g.set(11 + gx, 8 + dy, hex('#ffe073'));
  g.set(6, 13 + dy + gx, hex('#ffe073'));

  // Bulky mech torso & dome helmet
  g.rect(9, 13 + dy, 12, 11, steel);
  g.rect(10, 14 + dy, 9, 4, steelHi);
  g.rect(11, 8 + dy, 8, 6, steel);
  g.rect(13, 10 + dy, 5, 2, visor); // glowing visor

  // Legs
  g.rect(10, 24 + dy, 4, 6, steel);
  g.rect(16, 24 + dy, 4, 6, steel);

  // Massive Guard Tower Shield planted in front
  g.rect(20, 12 + dy, 7, 17, brass);
  g.rect(21, 14 + dy, 5, 13, steelHi);
  g.rect(23, 16 + dy, 1, 9, visor);
});

// 5. tech_002: Spark Drone (hovering bot with spinning cyan rings)
buildSheet('tech_002_sheet.png', (g, f) => {
  const dy = bob[f] - 2;
  const brass = hex('#c98e26');
  const steel = hex('#52607a');
  const cyan = hex('#3df2ff');
  const white = hex('#ffffff');

  // Spinning plasma halo rings
  const rx = f % 2 === 0 ? 11 : 9;
  g.ellipse(16, 16 + dy, rx, 3, cyan);
  g.ellipse(16, 16 + dy, Math.max(2, rx - 2), 2, steel);

  // Armored core sphere + glowing optical lens
  g.circle(16, 16 + dy, 6, brass);
  g.circle(16, 16 + dy, 4, steel);
  g.circle(18, 16 + dy, 2, cyan);
  g.set(19, 15 + dy, white);

  // Top tesla antenna + crackling arcs
  g.line(16, 10 + dy, 16, 5 + dy, steel, 2);
  g.circle(16, 5 + dy, 2, f % 2 === 0 ? cyan : white);
  if (f % 2 === 0) {
    g.line(8, 12 + dy, 4, 16 + dy, cyan, 1);
    g.line(24, 12 + dy, 28, 16 + dy, cyan, 1);
  } else {
    g.line(9, 21 + dy, 5, 25 + dy, cyan, 1);
    g.line(23, 21 + dy, 27, 25 + dy, cyan, 1);
  }
});

// 6. shadow_001: Dusk Stalker (leaping phantom shadow wolf)
buildSheet('shadow_001_sheet.png', (g, f) => {
  const dy = bob[f];
  const dark = hex('#2a1247');
  const mid = hex('#5c2499');
  const neon = hex('#d066ff');
  const eye = hex('#ff4df2');

  // Undulating smoke tail
  const tailY = f % 2 === 0 ? 14 : 18;
  g.line(10, 21 + dy, 4, tailY + dy, mid, 3);
  g.set(3, tailY - 1 + dy, neon);

  // Sleek wolf torso & pointed ears
  g.ellipse(15, 20 + dy, 7, 5, dark);
  g.ellipse(16, 19 + dy, 5, 3, mid);
  g.circle(21, 14 + dy, 5, dark);
  g.line(18, 10 + dy, 16, 5 + dy, mid, 2);
  g.line(22, 10 + dy, 22, 5 + dy, mid, 2);
  // Glowing eyes
  g.rect(21, 13 + dy, 2, 2, eye);
  g.set(22, 13 + dy, hex('#ffffff'));

  // Twin spectral violet claws
  const slash = f % 2 === 0 ? 1 : -1;
  g.line(22, 20 + dy, 28, 22 + slash + dy, neon, 2);
  g.line(22, 22 + dy, 27, 26 + slash + dy, neon, 1);
  g.line(11, 24 + dy, 9, 29, dark, 2);
  g.line(17, 24 + dy, 19, 29, dark, 2);
});

// 7. water_001: Tide Crab (clacking armored crystal crab)
buildSheet('water_001_sheet.png', (g, f) => {
  const dy = breathe[f];
  const deep = hex('#124b94');
  const mid = hex('#2488e8');
  const aqua = hex('#69e8ff');
  const white = hex('#ffffff');

  // Spiky crystal carapace
  g.ellipse(16, 20 + dy, 9, 6, deep);
  g.ellipse(16, 18 + dy, 7, 4, mid);
  // Glowing aqua runes
  g.rect(14, 17 + dy, 4, 2, f % 2 === 0 ? aqua : white);

  // Eye stalks
  g.line(13, 14 + dy, 12, 11 + dy, mid, 2);
  g.line(19, 14 + dy, 20, 11 + dy, mid, 2);
  g.set(12, 11 + dy, white);
  g.set(20, 11 + dy, white);

  // Massive snapping claws (open/close animation!)
  const snap = f % 2 === 0 ? 0 : 2;
  g.circle(6, 14 + dy - snap, 4, mid);
  g.set(7, 13 + dy - snap, aqua);
  g.circle(26, 14 + dy + snap, 4, mid);
  g.set(25, 13 + dy + snap, aqua);

  // Crab legs
  for (const lx of [9, 13, 19, 23]) {
    g.line(lx, 24 + dy, lx + (lx < 16 ? -2 : 2), 29, deep, 2);
  }
});

// 8. water_002: Frost Sniper (hooded ice archer + glowing crystal bow)
buildSheet('water_002_sheet.png', (g, f) => {
  const dy = breathe[f];
  const cloak = hex('#1a4c8f');
  const light = hex('#4da8ff');
  const ice = hex('#c9f8ff');
  const cyan = hex('#3df2ff');

  // Cloak + legs
  g.ellipse(13, 21 + dy, 5, 6, cloak);
  g.rect(10, 17 + dy, 3, 9, light);
  g.line(11, 25 + dy, 10, 30, cloak, 2);
  g.line(15, 25 + dy, 17, 30, cloak, 2);

  // Ice hood & glowing cyan eyes
  g.circle(13, 11 + dy, 5, cloak);
  g.circle(12, 10 + dy, 3, light);
  g.rect(13, 10 + dy, 3, 2, hex('#081021'));
  g.set(14, 10 + dy, cyan);
  g.set(16, 10 + dy, cyan);

  // Crystal crossbow + pulsing frozen shard
  g.line(16, 18 + dy, 27, 15 + dy, ice, 2);
  g.line(23, 10 + dy, 25, 22 + dy, light, 2);
  g.circle(28, 15 + dy, f % 2 === 0 ? 2 : 1, cyan);
  g.set(28, 15 + dy, hex('#ffffff'));
});

// 9. water_004: Storm Sprite (crackling electric speedster)
buildSheet('water_004_sheet.png', (g, f) => {
  const dy = bob[f] - 2;
  const blue = hex('#2478e8');
  const cyan = hex('#42f2ff');
  const bolt = hex('#ffe94d');
  const white = hex('#ffffff');

  // Flapping jagged lightning wings
  const wingUp = f % 2 === 0 ? -3 : 2;
  g.line(16, 15 + dy, 4, 10 + wingUp + dy, blue, 3);
  g.line(16, 15 + dy, 5, 10 + wingUp + dy, cyan, 1);
  g.line(16, 15 + dy, 28, 10 + wingUp + dy, blue, 3);
  g.line(16, 15 + dy, 27, 10 + wingUp + dy, cyan, 1);

  // Glowing electric core + eyes
  g.circle(16, 15 + dy, 5, blue);
  g.circle(16, 15 + dy, 3, cyan);
  g.set(15, 14 + dy, bolt);
  g.set(18, 14 + dy, bolt);
  g.set(16, 13 + dy, white);

  // Zigzag comet tail
  g.line(16, 20 + dy, 13 + (f % 2) * 4, 26 + dy, bolt, 2);
  g.line(13 + (f % 2) * 4, 26 + dy, 17, 30, cyan, 1);
});

// 10. nature_001: Briar Golem (mossy stone tank flexing fists)
buildSheet('nature_001_sheet.png', (g, f) => {
  const dy = breathe[f];
  const stone = hex('#5c6e65');
  const stoneHi = hex('#8ea699');
  const vine = hex('#289c45');
  const leaf = hex('#63f079');
  const eye = hex('#d8ff4d');

  // Massive stone shoulders + head
  g.rect(7, 10 + dy, 18, 13, stone);
  g.rect(9, 11 + dy, 14, 4, stoneHi);
  g.rect(12, 6 + dy, 8, 5, stone);
  g.rect(13, 8 + dy, 2, 2, eye);
  g.rect(17, 8 + dy, 2, 2, eye);

  // Thorny vine sash
  g.line(8, 13 + dy, 24, 21 + dy, vine, 3);
  g.line(9, 13 + dy, 23, 20 + dy, leaf, 1);

  // Flexing stone fists
  const flex = f % 2 === 0 ? 0 : -2;
  g.rect(3, 15 + dy + flex, 5, 9, stoneHi);
  g.rect(24, 15 + dy - flex, 5, 9, stoneHi);

  // Thick legs
  g.rect(9, 23 + dy, 5, 7, stone);
  g.rect(18, 23 + dy, 5, 7, stone);
});

// 11. nature_002: Oak Behemoth (towering horned ent boss)
buildSheet('nature_002_sheet.png', (g, f) => {
  const dy = breathe[f];
  const bark = hex('#663d20');
  const barkHi = hex('#945d35');
  const canopy = hex('#1f8037');
  const leaf = hex('#5ef073');
  const core = f % 2 === 0 ? hex('#ffe959') : hex('#9eff59');

  // Swaying horned canopy crown
  const sway = f === 1 ? -1 : f === 3 ? 1 : 0;
  g.line(11, 10 + dy, 5 + sway, 3 + dy, bark, 3);
  g.line(21, 10 + dy, 27 + sway, 3 + dy, bark, 3);
  g.circle(8 + sway, 5 + dy, 3, canopy);
  g.circle(16 + sway, 4 + dy, 4, canopy);
  g.circle(24 + sway, 5 + dy, 3, canopy);
  g.circle(15 + sway, 3 + dy, 2, leaf);

  // Colossal trunk body + glowing golden chest rune
  g.ellipse(16, 18 + dy, 8, 9, bark);
  g.rect(12, 11 + dy, 3, 12, barkHi);
  g.circle(16, 18 + dy, 3, canopy);
  g.circle(16, 18 + dy, 2, core);
  g.set(13, 11 + dy, core);
  g.set(19, 11 + dy, core);

  // Smashing branch arms + roots
  g.circle(5, 22 + dy + (f % 2), 4, bark);
  g.circle(27, 22 + dy - (f % 2), 4, bark);
  g.rect(10, 26 + dy, 5, 5, bark);
  g.rect(17, 26 + dy, 5, 5, bark);
});

// 12. nature_003: Spring Sprout (eager emerald leaf-knight with orbiting healing orbs)
buildSheet('nature_003_sheet.png', (g, f) => {
  const dy = bob[f];
  const green = hex('#2ebd4f');
  const bright = hex('#88ff6e');
  const cape = hex('#1d823b');
  const orb = hex('#e3ff85');

  // Cape & agile body
  g.ellipse(14, 21 + dy, 5, 6, cape);
  g.circle(16, 15 + dy, 5, green);
  g.circle(15, 14 + dy, 3, bright);

  // Twin bouncy sprout leaves
  const leafTilt = f % 2 === 0 ? 0 : 1;
  g.line(16, 10 + dy, 11 - leafTilt, 4 + dy, bright, 2);
  g.line(16, 10 + dy, 21 + leafTilt, 5 + dy, green, 2);

  // Bright eyes + leaf sword
  g.set(15, 15 + dy, orb);
  g.set(18, 15 + dy, orb);
  g.line(20, 20 + dy, 27, 13 + dy, bright, 2);
  g.set(27, 13 + dy, hex('#ffffff'));

  // Orbiting healing orb (revolves around sprite across 4 frames!)
  const orbPos = [
    [6, 14],
    [10, 25],
    [25, 24],
    [24, 9],
  ][f];
  g.circle(orbPos[0], orbPos[1], 2, orb);

  // Feet
  g.rect(13, 26 + dy, 2, 4, green);
  g.rect(17, 26 + dy, 2, 4, green);
});

console.log('Generated 12 transparent 4-frame 128x32 animated sprite sheets in public/assets/sprites/');
