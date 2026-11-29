#!/usr/bin/env node
/**
 * Generates ornate 9-slice pixel-art UI frame PNGs (stored in src/assets/ui/)
 * so every panel, arena border, summoning tile, card frame, and button uses
 * genuine pixel-art forged stone/iron/gold framing instead of plain CSS lines.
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

class PixelImg {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.buf = Buffer.alloc(w * h * 4);
  }

  set(x, y, color) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const idx = (y * this.w + x) * 4;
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

  /**
   * Mirrors a pixel across all 4 corners symmetrically!
   */
  sym4(x, y, color) {
    this.set(x, y, color);
    this.set(this.w - 1 - x, y, color);
    this.set(x, this.h - 1 - y, color);
    this.set(this.w - 1 - x, this.h - 1 - y, color);
  }

  save(name) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(
      path.join(OUT_DIR, name),
      encodePng(this.w, this.h, this.buf)
    );
  }
}

/**
 * Helper to draw an ornate stepped-corner RPG pixel frame with
 * beveled metallic edges, corner clasps/rivets, subtle stone texture, and dark outline.
 */
function buildOrnateFrame(size, palette, options = {}) {
  const img = new PixelImg(size, size);
  const ink = hex('#06070d');
  const outer = hex(palette.outer);
  const mid = hex(palette.mid);
  const hi = hex(palette.hi);
  const shade = hex(palette.shade);
  const rivet = hex(palette.rivet);
  const rivetHi = hex(palette.rivetHi);
  const fill = palette.fill ? hex(palette.fill, palette.fillAlpha ?? 232) : null;
  const fillAlt = palette.fillAlt
    ? hex(palette.fillAlt, palette.fillAlpha ?? 232)
    : null;
  const notch = options.notch ?? 3;
  const borderW = options.borderW ?? 6;

  // 1. Interior fill (optional dithered dungeon stone texture)
  if (fill) {
    for (let y = borderW; y < size - borderW; y += 1) {
      for (let x = borderW; x < size - borderW; x += 1) {
        const useAlt = fillAlt && ((x + y) % 4 === 0 || (x * 3 + y * 5) % 11 === 0);
        img.set(x, y, useAlt ? fillAlt : fill);
      }
    }
  }

  // 2. Stepped bevel outer bands (leaving rounded/notched pixel corners transparent!)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = Math.min(x, size - 1 - x);
      const dy = Math.min(y, size - 1 - y);
      const cornerDist = dx + dy;
      if (cornerDist < notch) continue; // chamfered pixel corner!

      const inBorder = dx < borderW || dy < borderW;
      if (!inBorder) continue;

      // Outer 1px ink outline + chamfer diagonal outline
      if (dx === 0 || dy === 0 || cornerDist === notch) {
        img.set(x, y, ink);
        continue;
      }

      // Inner 1px ink trim separating frame from content
      if (dx === borderW - 1 || dy === borderW - 1) {
        img.set(x, y, ink);
        continue;
      }

      // Metallic bevel shading (top/left brighter, bottom/right shaded)
      const isTopOrLeft = y < borderW || x < borderW;
      const isSecondRing = dx === 1 || dy === 1;
      const isInnerEdge = dx === borderW - 2 || dy === borderW - 2;

      if (isSecondRing) {
        img.set(x, y, isTopOrLeft ? hi : shade);
      } else if (isInnerEdge) {
        img.set(x, y, isTopOrLeft ? shade : outer);
      } else {
        // Textured iron/stone mid-band with periodic pixel rivets/grooves
        const along = dx < dy ? y : x;
        if (along % 6 === 0) {
          img.set(x, y, shade);
        } else if (along % 6 === 1) {
          img.set(x, y, outer);
        } else {
          img.set(x, y, mid);
        }
      }
    }
  }

  // 3. Ornate forged corner clasps + gleaming corner studs/gems
  if (options.ornateCorners !== false) {
    const clasp = borderW + 3;
    for (let cy = 1; cy < clasp; cy += 1) {
      for (let cx = 1; cx < clasp; cx += 1) {
        if (cx + cy <= notch) continue;
        if (cx + cy > clasp + 2) continue;
        if (cx === clasp - 1 || cy === clasp - 1 || cx + cy === clasp + 2) {
          img.sym4(cx, cy, ink);
        } else if (cx === 2 || cy === 2) {
          img.sym4(cx, cy, rivetHi);
        } else {
          img.sym4(cx, cy, rivet);
        }
      }
    }
    // Bright pixel gem / rivet highlight right at the corner boss
    img.sym4(3, 3, rivetHi);
    img.sym4(4, 3, rivetHi);
    img.sym4(3, 4, rivet);
    img.sym4(4, 4, shade);
  }

  // 4. Optional glowing rune dots along the carved stone frame (for Arena & Targets)
  if (options.runeColor) {
    const rune = hex(options.runeColor);
    const runeBright = hex('#ffffff');
    const midPt = Math.floor(size / 2);
    for (const offset of [-1, 0, 1]) {
      img.set(midPt + offset, Math.floor(borderW / 2), rune);
      img.set(midPt + offset, size - 1 - Math.floor(borderW / 2), rune);
      img.set(Math.floor(borderW / 2), midPt + offset, rune);
      img.set(size - 1 - Math.floor(borderW / 2), midPt + offset, rune);
    }
    img.set(midPt, Math.floor(borderW / 2), runeBright);
    img.set(midPt, size - 1 - Math.floor(borderW / 2), runeBright);
    img.set(Math.floor(borderW / 2), midPt, runeBright);
    img.set(size - 1 - Math.floor(borderW / 2), midPt, runeBright);
  }

  return img;
}

// 1. Standard Dark-Iron LitRPG Window Panel (48x48, slice 14)
buildOrnateFrame(
  48,
  {
    outer: '#3a466b',
    mid: '#566796',
    hi: '#9eb1e3',
    shade: '#212942',
    rivet: '#c99732',
    rivetHi: '#ffe58a',
    fill: '#14192b',
    fillAlt: '#1a2036',
    fillAlpha: 242,
  },
  { notch: 3, borderW: 6 }
).save('panel_iron.png');

// 2. Gilded Champion Gold Window Panel (48x48, slice 14)
buildOrnateFrame(
  48,
  {
    outer: '#8f6014',
    mid: '#d49a2a',
    hi: '#fff0a6',
    shade: '#543508',
    rivet: '#ffcf4d',
    rivetHi: '#ffffff',
    fill: '#181c30',
    fillAlt: '#1f253d',
    fillAlpha: 245,
  },
  { notch: 3, borderW: 6, runeColor: '#3df2ff' }
).save('panel_gold.png');

// 3. Colosseum Carved Obsidian & Brass Arena Border (64x64, slice 18, hollow center!)
buildOrnateFrame(
  64,
  {
    outer: '#3f4969',
    mid: '#5d6b94',
    hi: '#a3b3de',
    shade: '#1d2236',
    rivet: '#d99e2b',
    rivetHi: '#fff1ad',
    fill: null, // transparent center so the arena dungeon backdrop shows through!
  },
  { notch: 5, borderW: 8, runeColor: '#ffd24a' }
).save('arena_frame.png');

// 4. Empty Dungeon Summoning Tile (48x48, slice 14, recessed carved stone)
buildOrnateFrame(
  48,
  {
    outer: '#2a3352',
    mid: '#3e4c75',
    hi: '#6e81b8',
    shade: '#161b2e',
    rivet: '#5b70a8',
    rivetHi: '#a4b9f0',
    fill: '#0e1324',
    fillAlt: '#13192e',
    fillAlpha: 175,
  },
  { notch: 4, borderW: 5, runeColor: '#4e78c9' }
).save('slot_empty.png');

// 5. Glowing Emerald/Gold Valid Target Summoning Tile (48x48, slice 14)
buildOrnateFrame(
  48,
  {
    outer: '#1a7a36',
    mid: '#38d964',
    hi: '#c4ffd0',
    shade: '#0d451d',
    rivet: '#ffd24a',
    rivetHi: '#ffffff',
    fill: '#12331f',
    fillAlt: '#194529',
    fillAlpha: 185,
  },
  { notch: 4, borderW: 5, runeColor: '#ffe966' }
).save('slot_target.png');

// 6. Collectible Card Frame — Iron (48x48, slice 12, hollow center for faction gradient)
buildOrnateFrame(
  48,
  {
    outer: '#3b4463',
    mid: '#64739e',
    hi: '#b5c4eb',
    shade: '#1c2133',
    rivet: '#99a8d4',
    rivetHi: '#ffffff',
    fill: null,
  },
  { notch: 3, borderW: 5 }
).save('card_frame_iron.png');

// 7. Collectible Card Frame — Playable Gold (48x48, slice 12, hollow center)
buildOrnateFrame(
  48,
  {
    outer: '#946314',
    mid: '#e0a52b',
    hi: '#fff2a6',
    shade: '#4f3207',
    rivet: '#ffd454',
    rivetHi: '#ffffff',
    fill: null,
  },
  { notch: 3, borderW: 5 }
).save('card_frame_gold.png');

// 8. Pixel Button — Steel (32x32, slice 8)
buildOrnateFrame(
  32,
  {
    outer: '#2d375c',
    mid: '#4d5d91',
    hi: '#9eb2eb',
    shade: '#191f36',
    rivet: '#7b8fc7',
    rivetHi: '#dce6ff',
    fill: '#232c4d',
    fillAlt: '#2a3459',
    fillAlpha: 255,
  },
  { notch: 2, borderW: 4, ornateCorners: false }
).save('btn_steel.png');

// 9. Pixel Button — Combat Crimson (32x32, slice 8)
buildOrnateFrame(
  32,
  {
    outer: '#7d1620',
    mid: '#cc2938',
    hi: '#ff9ca6',
    shade: '#470a10',
    rivet: '#ff6675',
    rivetHi: '#ffe0e4',
    fill: '#b31f2e',
    fillAlt: '#c42737',
    fillAlpha: 255,
  },
  { notch: 2, borderW: 4, ornateCorners: false }
).save('btn_crimson.png');

// 10. Pixel Button — End Turn Gold (32x32, slice 8)
buildOrnateFrame(
  32,
  {
    outer: '#8f5d0e',
    mid: '#dea126',
    hi: '#fff2a8',
    shade: '#543305',
    rivet: '#ffcf4d',
    rivetHi: '#ffffff',
    fill: '#d9981e',
    fillAlt: '#e6a829',
    fillAlpha: 255,
  },
  { notch: 2, borderW: 4, ornateCorners: false }
).save('btn_gold.png');

// 11. Pixel Button — Confirm Emerald (32x32, slice 8)
buildOrnateFrame(
  32,
  {
    outer: '#14662a',
    mid: '#2eb84f',
    hi: '#a6ffba',
    shade: '#0a3b17',
    rivet: '#54e877',
    rivetHi: '#e3ffe9',
    fill: '#21943d',
    fillAlt: '#27a846',
    fillAlpha: 255,
  },
  { notch: 2, borderW: 4, ornateCorners: false }
).save('btn_emerald.png');

console.log('Generated 11 ornate 9-slice pixel-art UI frames in src/assets/ui/');
