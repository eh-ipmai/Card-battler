#!/usr/bin/env node
/**
 * Master Hi-Def Painterly Card & Mage Illustration Generator (384x384 RGBA PNG).
 * Upgrades ALL procedurally generated cards & mage portraits across every deck
 * (Pocket-Critters, Brickjago, Dimension C-138, Mono-Fire, Mono-Water, Mono-Nature,
 * Mono-Shadow, and Tech) with volumetric lighting, scenic layered backdrops,
 * cel/painterly specular highlights, rim lights, depth bokeh, and crisp ink outlines,
 * plus 128x32 4-frame sprite sheets for the new Pocket-Critters creatures.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZE = 384;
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
  const idat = zlib.deflateSync(raw, { level: 6 });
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

function smoothNoise(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2d(ix, iy);
  const b = hash2d(ix + 1, iy);
  const c = hash2d(ix, iy + 1);
  const d = hash2d(ix + 1, iy + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x, y) {
  return (
    smoothNoise(x, y) * 0.58 +
    smoothNoise(x * 2.1, y * 2.1) * 0.28 +
    smoothNoise(x * 4.3, y * 4.3) * 0.14
  );
}

/**
 * Rich 384x384 Painterly Canvas with virtual 256x256 coordinate mapping
 * so every stroke automatically renders at crisp 1.5x HD with anti-aliased edges,
 * volumetric clouds/nebulae, specular highlights, rim lighting, and cinematic bokeh!
 */
class PainterCanvas {
  constructor(w = SIZE, h = SIZE) {
    this.w = w;
    this.h = h;
    this.scale = w / 256;
    this.buf = Buffer.alloc(w * h * 4);
  }

  px(ix, iy, col, additive = false) {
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
    if (a >= 0.999 || this.buf[idx + 3] === 0) {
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

  /** Scenic painterly environment backdrop with volumetric clouds, rays, and horizon! */
  scene(topHex, midHex, botHex, glowHex, style = 'fantasy', seed = 1) {
    const cTop = hex(topHex);
    const cMid = hex(midHex);
    const cBot = hex(botHex);
    const cGlow = hex(glowHex);
    const gx = this.w * 0.5;
    const gy = this.h * 0.44;
    const maxR = this.w * 0.62;

    for (let y = 0; y < this.h; y += 1) {
      const v = y / (this.h - 1);
      for (let x = 0; x < this.w; x += 1) {
        const u = x / (this.w - 1);
        const base =
          v < 0.56
            ? mix(cTop, cMid, v / 0.56)
            : mix(cMid, cBot, (v - 0.56) / 0.44);

        const n = fbm(u * 4.5 + seed * 3.1, v * 4.5 + seed * 1.7);
        const d = Math.hypot(x - gx, y - gy);
        const radial = Math.max(0, 1 - d / maxR);
        const ang = Math.atan2(y - gy, x - gx);
        const rays = Math.pow(Math.max(0, Math.sin(ang * 9 + seed)), 3) * radial * 0.28;
        const glowAmt = radial * radial * 0.62 + rays;

        // Subtle atmospheric cloud band or horizon mountain ridge
        let cloud = (n - 0.48) * 42;
        if (style === 'tallgrass' && v > 0.68) {
          const grassWave = Math.sin(u * 38 + n * 4) * 0.04;
          if (v > 0.72 + grassWave) {
            cloud -= 28;
          }
        } else if (style === 'dojo' && v > 0.72) {
          cloud -= 24;
        } else if (style === 'space') {
          cloud *= 1.45;
        }

        // Rich cinematic vignette
        const edge = Math.hypot((u - 0.5) * 1.9, (v - 0.5) * 1.9);
        const vig = Math.max(0, (edge - 0.62) * 105);

        this.px(x, y, [
          Math.max(0, Math.min(255, Math.round(base[0] + cGlow[0] * glowAmt + cloud - vig))),
          Math.max(0, Math.min(255, Math.round(base[1] + cGlow[1] * glowAmt + cloud - vig))),
          Math.max(0, Math.min(255, Math.round(base[2] + cGlow[2] * glowAmt + cloud - vig))),
          255,
        ]);
      }
    }

    // Horizon silhouettes (mountains / tall grass / dojo eaves)
    if (style === 'tallgrass') {
      for (let i = 0; i < 18; i += 1) {
        const bx = (i / 17) * 256 + (hash2d(i, seed) - 0.5) * 16;
        const bh = 28 + hash2d(seed, i) * 34;
        this.tri(bx - 12, 256, bx + 12, 256, bx + (i % 2 === 0 ? 7 : -7), 256 - bh, '#0f4722', false);
      }
    } else if (style === 'dojo') {
      this.rect(0, 208, 256, 48, '#26100a', '#4a1c10', 0);
      for (let x = 20; x < 256; x += 44) {
        this.line(x, 208, x, 256, 2, '#140705');
      }
    } else if (style === 'volcano' || style === 'ocean') {
      const ridgeCol = style === 'volcano' ? '#1c080a' : '#081b33';
      for (let i = 0; i < 5; i += 1) {
        const px = i * 64;
        this.tri(px - 40, 256, px + 88, 256, px + 24, 178 + (i % 2) * 22, ridgeCol, false);
      }
    }
  }

  glow(cx, cy, r, colorHex, maxAlpha = 185) {
    const sx = cx * this.scale;
    const sy = cy * this.scale;
    const sr = r * this.scale;
    const c = hex(colorHex);
    for (let y = Math.floor(sy - sr); y <= Math.ceil(sy + sr); y += 1) {
      for (let x = Math.floor(sx - sr); x <= Math.ceil(sx + sr); x += 1) {
        const d = Math.hypot(x - sx, y - sy);
        if (d >= sr) continue;
        const f = 1 - d / sr;
        this.px(x, y, [c[0], c[1], c[2], Math.round(f * f * maxAlpha)], true);
      }
    }
  }

  /** Anti-aliased 3D shaded sphere/ellipse with directional light, specular highlight, rim light & ink outline! */
  ellipse(cx, cy, rx, ry, darkHex, midHex, hiHex, rimHex = null, outline = 2.6, spec = true) {
    const sx = cx * this.scale;
    const sy = cy * this.scale;
    const srx = Math.max(1, rx * this.scale);
    const sry = Math.max(1, ry * this.scale);
    const sout = outline * this.scale;
    const cD = hex(darkHex);
    const cM = hex(midHex);
    const cH = hex(hiHex);
    const cR = rimHex ? hex(rimHex) : null;
    const ink = hex('#090b12');
    const pad = Math.ceil(sout + 3);

    for (let y = Math.floor(sy - sry - pad); y <= Math.ceil(sy + sry + pad); y += 1) {
      for (let x = Math.floor(sx - srx - pad); x <= Math.ceil(sx + srx + pad); x += 1) {
        const nx = (x - sx) / srx;
        const ny = (y - sy) / sry;
        const d = Math.hypot(nx, ny);
        const outerEdge = 1 + sout / Math.min(srx, sry);
        if (d > outerEdge + 0.04) continue;

        if (d > 1) {
          const edgeAlpha = Math.max(0, Math.min(1, (outerEdge + 0.04 - d) / 0.06));
          this.px(x, y, [ink[0], ink[1], ink[2], Math.round(255 * edgeAlpha)]);
          continue;
        }

        // Rich key-light + ambient occlusion + glossy specular highlight
        const shade = Math.max(0, Math.min(1, 0.56 - nx * 0.44 - ny * 0.48));
        let col = shade < 0.5 ? mix(cD, cM, shade * 2) : mix(cM, cH, (shade - 0.5) * 2);

        if (spec) {
          const specD = Math.hypot(nx + 0.36, ny + 0.38);
          if (specD < 0.36) {
            const sp = Math.pow(1 - specD / 0.36, 2) * 0.42;
            col = mix(col, [255, 255, 255, 255], sp);
          }
        }

        if (cR && d > 0.76 && (nx > 0.05 || ny < -0.1)) {
          col = mix(col, cR, Math.min(1, ((d - 0.76) / 0.24) * 0.85));
        }
        this.px(x, y, col);
      }
    }
  }

  /** Rounded beveled rectangle with metallic/gloss shading and crisp outline. */
  rect(x0, y0, w, h, darkHex, hiHex, outline = 2.5, radius = 6) {
    const sx0 = x0 * this.scale;
    const sy0 = y0 * this.scale;
    const sw = w * this.scale;
    const sh = h * this.scale;
    const sr = Math.min(radius * this.scale, sw * 0.45, sh * 0.45);
    const sout = outline * this.scale;
    const cD = hex(darkHex);
    const cH = hex(hiHex);
    const ink = hex('#090b12');
    const pad = Math.ceil(sout + 2);

    for (let y = Math.floor(sy0 - pad); y <= Math.ceil(sy0 + sh + pad); y += 1) {
      for (let x = Math.floor(sx0 - pad); x <= Math.ceil(sx0 + sw + pad); x += 1) {
        const cx = Math.max(sx0 + sr, Math.min(sx0 + sw - sr, x));
        const cy = Math.max(sy0 + sr, Math.min(sy0 + sh - sr, y));
        const dist = Math.hypot(x - cx, y - cy) - sr;
        if (dist > sout + 1) continue;
        if (dist > 0) {
          const aa = Math.max(0, Math.min(1, sout + 1 - dist));
          this.px(x, y, [ink[0], ink[1], ink[2], Math.round(255 * aa)]);
          continue;
        }
        const ty = Math.max(0, Math.min(1, 1 - (y - sy0) / Math.max(1, sh)));
        const tx = Math.max(0, Math.min(1, 1 - (x - sx0) / Math.max(1, sw)));
        let col = mix(cD, cH, ty * 0.7 + tx * 0.3);
        // Subtle glossy top bevel highlight
        if (y - sy0 < 6 * this.scale) {
          col = mix(col, [255, 255, 255, 255], 0.22);
        }
        this.px(x, y, col);
      }
    }
  }

  line(x0, y0, x1, y1, thickness, colorHex, additive = false) {
    const sx0 = x0 * this.scale;
    const sy0 = y0 * this.scale;
    const sx1 = x1 * this.scale;
    const sy1 = y1 * this.scale;
    const r = Math.max(1, thickness * this.scale);
    const c = hex(colorHex);
    const steps = Math.max(2, Math.ceil(Math.hypot(sx1 - sx0, sy1 - sy0)));
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const cx = sx0 + (sx1 - sx0) * t;
      const cy = sy0 + (sy1 - sy0) * t;
      for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy += 1) {
        for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx += 1) {
          const d = Math.hypot(dx, dy);
          if (d <= r) {
            const aa = Math.min(1, (r - d) * 1.4);
            this.px(Math.round(cx + dx), Math.round(cy + dy), [c[0], c[1], c[2], Math.round(c[3] * aa)], additive);
          }
        }
      }
    }
  }

  tri(x0, y0, x1, y1, x2, y2, colorHex, outline = true, hiHex = null) {
    const sx0 = x0 * this.scale;
    const sy0 = y0 * this.scale;
    const sx1 = x1 * this.scale;
    const sy1 = y1 * this.scale;
    const sx2 = x2 * this.scale;
    const sy2 = y2 * this.scale;
    const c = hex(colorHex);
    const cH = hiHex ? hex(hiHex) : mix(c, [255, 255, 255, 255], 0.28);
    const ink = hex('#090b12');
    const minX = Math.floor(Math.min(sx0, sx1, sx2)) - 2;
    const maxX = Math.ceil(Math.max(sx0, sx1, sx2)) + 2;
    const minY = Math.floor(Math.min(sy0, sy1, sy2)) - 2;
    const maxY = Math.ceil(Math.max(sy0, sy1, sy2)) + 2;
    const area = (sx1 - sx0) * (sy2 - sy0) - (sx2 - sx0) * (sy1 - sy0);
    if (Math.abs(area) < 0.01) return;
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const w0 = ((sx1 - x) * (sy2 - y) - (sx2 - x) * (sy1 - y)) / area;
        const w1 = ((sx2 - x) * (sy0 - y) - (sx0 - x) * (sy2 - y)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 >= 0 && w1 >= 0 && w2 >= 0) {
          if (outline && (w0 < 0.065 || w1 < 0.065 || w2 < 0.065)) {
            this.px(x, y, ink);
          } else {
            this.px(x, y, mix(c, cH, w0 * 0.55));
          }
        }
      }
    }
  }

  /** Expressive anime/cartoon eye with iris, pupil, and crisp white catchlight! */
  eye(cx, cy, rx, ry, irisHex = '#111622', whiteBg = true) {
    if (whiteBg) {
      this.ellipse(cx, cy, rx, ry, '#ccd6e0', '#ffffff', '#ffffff', null, 1.8, false);
    }
    this.ellipse(cx, cy + 0.5, rx * 0.55, ry * 0.62, '#07090f', irisHex, irisHex, null, 0, false);
    this.ellipse(cx - rx * 0.25, cy - ry * 0.25, Math.max(1.8, rx * 0.24), Math.max(1.8, ry * 0.24), '#ffffff', '#ffffff', '#ffffff', null, 0, false);
  }

  portalSwirl(cx, cy, r, c1 = '#21d64a', c2 = '#b8ff3b', c3 = '#0a4a1e') {
    const sx = cx * this.scale;
    const sy = cy * this.scale;
    const sr = r * this.scale;
    this.glow(cx, cy, r * 1.45, c1, 175);
    const col1 = hex(c1);
    const col2 = hex(c2);
    const col3 = hex(c3);
    for (let y = Math.floor(sy - sr); y <= Math.ceil(sy + sr); y += 1) {
      for (let x = Math.floor(sx - sr); x <= Math.ceil(sx + sr); x += 1) {
        const dx = x - sx;
        const dy = y - sy;
        const d = Math.hypot(dx, dy);
        if (d > sr) continue;
        const ang = Math.atan2(dy, dx);
        const swirl = Math.sin(ang * 5 + d * 0.12) + Math.cos(ang * 3 - d * 0.08) * 0.45;
        const fade = 1 - Math.pow(d / sr, 3);
        const base = swirl > 0.4 ? col2 : swirl > -0.35 ? col1 : col3;
        this.px(x, y, [base[0], base[1], base[2], Math.round(255 * fade)]);
      }
    }
  }

  /** Floating glowing sparks & foreground depth bokeh orbs for AAA polish! */
  sparkles(count, seed = 1, colorHex = '#fff3b0', bokehHex = null) {
    const c = hex(colorHex);
    for (let i = 0; i < count; i += 1) {
      const sx = hash2d(i * 19 + seed, seed * 5) * 232 + 12;
      const sy = hash2d(seed * 11, i * 31 + seed) * 232 + 12;
      const rad = (1.5 + (i % 3)) * this.scale;
      const ix = Math.round(sx * this.scale);
      const iy = Math.round(sy * this.scale);
      for (let k = -Math.ceil(rad * 1.5); k <= Math.ceil(rad * 1.5); k += 1) {
        const fade = Math.max(0, 1 - Math.abs(k) / (rad * 1.6));
        const col = [c[0], c[1], c[2], Math.round(240 * fade)];
        this.px(ix + k, iy, col, true);
        this.px(ix, iy + k, col, true);
      }
      if (bokehHex && i % 5 === 0) {
        this.glow(sx, sy, 14 + (i % 10), bokehHex, 55);
      }
    }
  }

  /** Dramatic gold/elemental frame sheen & subtle corner light polish. */
  finishPolish(accentHex, seed = 1) {
    this.sparkles(16, seed, '#ffffff', accentHex);
    // Subtle top-left rim light wash
    this.glow(36, 26, 95, accentHex, 42);
  }

  save(filepath) {
    fs.mkdirSync(path.dirname(filepath), { recursive: true });
    fs.writeFileSync(filepath, encodePng(this.w, this.h, this.buf));
  }
}

function drawSpikyHair(c, cx, cy, colHex, hiHex, count = 9, scale = 1) {
  for (let i = 0; i < count; i += 1) {
    const a = Math.PI + (Math.PI * i) / (count - 1);
    const bx = cx + Math.cos(a) * 42 * scale;
    const by = cy + Math.sin(a) * 32 * scale;
    const tx = cx + Math.cos(a) * 88 * scale;
    const ty = cy + Math.sin(a) * 78 * scale;
    c.tri(
      bx - Math.sin(a) * 16 * scale,
      by + Math.cos(a) * 16 * scale,
      bx + Math.sin(a) * 16 * scale,
      by - Math.cos(a) * 16 * scale,
      tx,
      ty,
      colHex,
      true,
      hiHex
    );
  }
}

function drawBrickNinjaHD(c, hoodDark, hoodMid, hoodHi, glowHex, weaponType = 'katana', skinHex = '#ffd83d') {
  c.glow(128, 128, 118, glowHex, 155);
  if (weaponType === 'katana') {
    c.line(42, 212, 214, 42, 7, '#d8e8f5');
    c.line(42, 212, 214, 42, 3, '#ffd454', true);
    c.line(48, 174, 82, 208, 5, '#ffd454');
  } else if (weaponType === 'scythe') {
    c.line(192, 226, 192, 50, 6, '#e6a322');
    c.tri(192, 48, 112, 38, 168, 92, '#ffd454', true, '#ffffff');
  } else if (weaponType === 'nunchucks') {
    c.line(42, 180, 84, 120, 6, '#ffd454');
    c.line(172, 120, 214, 180, 6, '#ffd454');
    c.line(84, 120, 172, 120, 4, '#5cf2ff', true);
  } else if (weaponType === 'shuriken') {
    for (const [sx, sy] of [[200, 82], [54, 90]]) {
      c.tri(sx, sy - 24, sx - 10, sy, sx + 10, sy, '#99f0ff');
      c.tri(sx, sy + 24, sx - 10, sy, sx + 10, sy, '#99f0ff');
      c.tri(sx - 24, sy, sx, sy - 10, sx, sy + 10, '#ffffff');
      c.tri(sx + 24, sy, sx, sy - 10, sx, sy + 10, '#ffffff');
    }
  } else if (weaponType === 'samurai') {
    c.tri(80, 66, 46, 26, 108, 58, '#ffd454', true, '#ffffff');
    c.tri(176, 66, 210, 26, 148, 58, '#ffd454', true, '#ffffff');
  } else if (weaponType === 'jade') {
    c.line(44, 50, 212, 206, 7, '#46ff6b', true);
    c.line(212, 50, 44, 206, 7, '#ffd454', true);
  }

  // Glossy brick torso, dragon emblem, golden belt & shoulder pauldrons
  c.ellipse(72, 174, 22, 20, hoodDark, hoodMid, hoodHi, '#ffd454', 2.4);
  c.ellipse(184, 174, 22, 20, hoodDark, hoodMid, hoodHi, '#ffd454', 2.4);
  c.rect(74, 158, 108, 86, hoodDark, hoodMid, 3, 10);
  c.rect(76, 198, 104, 14, '#b87a10', '#ffd454', 2, 3);
  c.ellipse(128, 180, 14, 14, '#c77c0e', '#ffd454', '#ffffff', null, 2);

  // Sculpted ninja cowl + golden headband + glossy visor
  c.rect(86, 64, 84, 88, hoodDark, hoodHi, 3, 18);
  c.rect(84, 78, 88, 14, '#b87a10', '#ffd454', 2, 4);
  c.rect(96, 98, 64, 25, skinHex, '#fff099', 2, 6);
  c.eye(112, 111, 6.5, 5.5, '#090b12', true);
  c.eye(144, 111, 6.5, 5.5, '#090b12', true);
  c.line(100, 100, 122, 106, 2.5, '#090b12');
  c.line(156, 100, 134, 106, 2.5, '#090b12');
}

function generatePocketCrittersDeck() {
  // Mage Portrait: Trainer Ashy Ketch-All
  {
    const c = new PainterCanvas();
    c.scene('#0a2e1a', '#1d753b', '#081f10', '#ffd454', 'tallgrass', 301);
    // Green & gold trainer jacket + backpack straps
    c.ellipse(128, 228, 84, 54, '#135929', '#29b852', '#7dff8c', '#ffd454');
    c.rect(108, 180, 40, 76, '#142640', '#2b548a', 2, 4);
    // Spiky dark hair peeking under cap
    drawSpikyHair(c, 128, 118, '#10141f', '#2e3852', 7, 0.86);
    // Expressive anime face
    c.ellipse(128, 128, 44, 46, '#c79678', '#f5ccb0', '#ffe8d6', '#ffd454');
    c.eye(112, 124, 9, 10, '#2e1d14');
    c.eye(144, 124, 9, 10, '#2e1d14');
    // Signature lightning cheek marks + big confident grin
    c.line(94, 136, 102, 132, 2, '#6b4423');
    c.line(154, 132, 162, 136, 2, '#6b4423');
    c.ellipse(128, 150, 16, 8, '#a81c2c', '#e6394e', '#ffffff', null, 1.8);
    // Iconic red-and-white Trainer Cap!
    c.ellipse(128, 88, 52, 28, '#9e141c', '#e82432', '#ff707a');
    c.rect(102, 74, 52, 24, '#dce8f2', '#ffffff', 2, 6);
    c.rect(74, 96, 108, 12, '#8a1018', '#e82432', 2, 4);
    // Glowing Capture Sphere in hand!
    c.ellipse(196, 188, 22, 22, '#dce8f2', '#ffffff', '#ffffff');
    c.rect(174, 166, 44, 22, '#b81422', '#ff3b4e', 2, 12);
    c.line(174, 188, 218, 188, 3, '#090b12');
    c.ellipse(196, 188, 7, 7, '#a8b8c8', '#ffffff', '#ffffff', null, 2);
    c.glow(196, 188, 46, '#ffd454', 150);
    c.finishPolish('#7dff70', 301);
    c.save(path.join(MAGES_DIR, 'pokecritters_mage.png'));
  }

  // pk_001: Zappy-Chu
  {
    const c = new PainterCanvas();
    c.scene('#142e12', '#2f6e24', '#0b1c0a', '#ffe047', 'tallgrass', 302);
    c.glow(128, 132, 118, '#ffd454', 155);
    // Jagged lightning-bolt tail!
    c.line(166, 184, 218, 140, 10, '#ffd454');
    c.line(218, 140, 192, 118, 10, '#ffd454');
    c.line(192, 118, 232, 72, 11, '#fff380');
    // Long pointed yellow ears with black tips!
    c.tri(92, 92, 48, 30, 116, 76, '#ffd833', true, '#fff799');
    c.tri(68, 58, 48, 30, 82, 50, '#14161f', false);
    c.tri(164, 92, 208, 30, 140, 76, '#ffd833', true, '#fff799');
    c.tri(188, 58, 208, 30, 174, 50, '#14161f', false);
    // Cute chubby electric mouse body & head
    c.ellipse(128, 186, 52, 48, '#cc940c', '#ffd833', '#fff799', '#ffffff');
    c.ellipse(128, 118, 50, 44, '#cc940c', '#ffd833', '#fff799', '#ffffff');
    c.eye(108, 112, 9, 10, '#10141c', false);
    c.eye(148, 112, 9, 10, '#10141c', false);
    // Bright crimson electric cheeks!
    c.ellipse(90, 130, 11, 11, '#c91422', '#ff3344', '#ff99a4', null, 1.5);
    c.ellipse(166, 130, 11, 11, '#c91422', '#ff3344', '#ff99a4', null, 1.5);
    c.glow(90, 130, 26, '#ffe047', 120);
    c.glow(166, 130, 26, '#ffe047', 120);
    c.line(118, 132, 128, 138, 2.5, '#090b12');
    c.line(128, 138, 138, 132, 2.5, '#090b12');
    c.line(42, 82, 82, 126, 3, '#fff799', true);
    c.line(174, 126, 214, 96, 3, '#fff799', true);
    c.finishPolish('#ffe047', 302);
    c.save(path.join(CARDS_DIR, 'pk_001.png'));
  }

  // pk_002: Onion-Saur
  {
    const c = new PainterCanvas();
    c.scene('#0c2b18', '#1d6936', '#081a0e', '#7dff70', 'tallgrass', 303);
    // Giant lush emerald bulb on back!
    c.ellipse(128, 106, 58, 52, '#14692b', '#2ec954', '#a8ff70', '#ffffff');
    c.tri(128, 36, 98, 86, 158, 86, '#38d95c', true, '#c8ff8c');
    // Spotted teal critter body & sturdy legs
    c.ellipse(128, 178, 66, 48, '#1a7570', '#3ec4b8', '#99f5ea', '#a8ff70');
    c.ellipse(94, 152, 12, 9, '#125450', '#1d7a74', '#2ea89f', null, 1);
    c.ellipse(162, 154, 11, 8, '#125450', '#1d7a74', '#2ea89f', null, 1);
    // Determined crimson eyes & grin
    c.eye(104, 172, 11, 10, '#d92238');
    c.eye(152, 172, 11, 10, '#d92238');
    c.line(106, 198, 150, 198, 3, '#090b12');
    c.tri(110, 198, 118, 198, 114, 208, '#ffffff', false);
    c.tri(138, 198, 146, 198, 142, 208, '#ffffff', false);
    c.finishPolish('#57f074', 303);
    c.save(path.join(CARDS_DIR, 'pk_002.png'));
  }

  // pk_003: Squirt-Turtle
  {
    const c = new PainterCanvas();
    c.scene('#0a2433', '#1a665e', '#071720', '#7ce8ff', 'ocean', 304);
    // Curly aqua tail & brown-rimmed shell
    c.ellipse(186, 184, 34, 26, '#2694d9', '#66ccff', '#d4f6ff');
    c.ellipse(128, 178, 60, 56, '#7a441a', '#c97c36', '#ffd28c');
    c.ellipse(128, 184, 48, 44, '#c7a852', '#ffe699', '#fff7d4');
    // Round blue turtle head
    c.ellipse(128, 106, 48, 44, '#1b7ec9', '#4dc3ff', '#b8ebff', '#ffffff');
    // Iconic triangular cool-guy shades!!
    c.tri(78, 92, 126, 98, 106, 124, '#10141f', true, '#485878');
    c.tri(178, 92, 130, 98, 150, 124, '#10141f', true, '#485878');
    c.line(78, 96, 178, 96, 3, '#10141f');
    c.line(110, 132, 146, 130, 3, '#090b12');
    c.finishPolish('#7ce8ff', 304);
    c.save(path.join(CARDS_DIR, 'pk_003.png'));
  }

  // pk_004: Jiggly-Balloony
  {
    const c = new PainterCanvas();
    c.scene('#29122e', '#692866', '#17091c', '#ffb8e6', 'tallgrass', 305);
    c.glow(128, 128, 112, '#ff8cd4', 145);
    // Pointed pink cat ears & curly tuft
    c.tri(84, 86, 60, 36, 114, 68, '#ff9ed8', true, '#ffd8f0');
    c.tri(172, 86, 196, 36, 142, 68, '#ff9ed8', true, '#ffd8f0');
    // Giant round puff body
    c.ellipse(128, 136, 72, 70, '#c75a9e', '#ff9ed8', '#ffe0f4', '#ffffff');
    c.ellipse(128, 76, 22, 18, '#c75a9e', '#ff9ed8', '#ffe0f4', null, 2);
    // Huge sparkling teal eyes
    c.eye(100, 130, 18, 18, '#22b8c9');
    c.eye(156, 130, 18, 18, '#22b8c9');
    c.ellipse(128, 162, 12, 10, '#8a1c3b', '#ff5488', '#ffb8cc', null, 2);
    // Floating musical notes & marker microphone!
    c.line(194, 158, 214, 132, 5, '#2b3852');
    c.ellipse(216, 128, 9, 9, '#1b8a44', '#57f074', '#ffffff', null, 2);
    c.finishPolish('#ffb8e6', 305);
    c.save(path.join(CARDS_DIR, 'pk_004.png'));
  }

  // pk_005: Meow-Payday
  {
    const c = new PainterCanvas();
    c.scene('#2b1e0a', '#694914', '#171006', '#ffd454', 'tallgrass', 306);
    c.tri(86, 94, 58, 36, 114, 72, '#e6d4a8', true, '#fff5d8');
    c.tri(170, 94, 198, 36, 142, 72, '#e6d4a8', true, '#fff5d8');
    c.ellipse(128, 192, 52, 48, '#b8a070', '#f2e4bd', '#fff9e6');
    c.ellipse(128, 118, 54, 46, '#b8a070', '#f2e4bd', '#fff9e6', '#ffd454');
    // Shiny golden coin amulet right on forehead!
    c.ellipse(128, 86, 13, 20, '#b87d10', '#ffd454', '#ffffff', null, 2);
    c.eye(104, 120, 11, 13, '#10141c');
    c.eye(152, 120, 11, 13, '#10141c');
    c.line(64, 122, 86, 126, 2.5, '#090b12');
    c.line(192, 122, 170, 126, 2.5, '#090b12');
    c.ellipse(128, 146, 20, 10, '#8a1424', '#e02840', '#ffffff', null, 2);
    c.finishPolish('#ffd454', 306);
    c.save(path.join(CARDS_DIR, 'pk_005.png'));
  }

  // pk_006: Psy-Quack
  {
    const c = new PainterCanvas();
    c.scene('#142438', '#225e66', '#091420', '#5cf2ff', 'tallgrass', 307);
    c.glow(128, 92, 95, '#38f2ff', 145);
    c.ellipse(128, 188, 60, 54, '#cc9410', '#ffda3b', '#fff599');
    c.ellipse(128, 112, 48, 44, '#cc9410', '#ffda3b', '#fff599', '#5cf2ff');
    // Three tiny black head feathers
    c.line(128, 68, 118, 44, 3, '#10141c');
    c.line(128, 68, 128, 40, 3, '#10141c');
    c.line(128, 68, 138, 44, 3, '#10141c');
    // Confused wide eyes + cream duck bill + hands clutching head!
    c.eye(106, 104, 13, 13, '#090b12');
    c.eye(150, 104, 13, 13, '#090b12');
    c.ellipse(128, 134, 34, 18, '#c9b48a', '#f5e6c4', '#ffffff', null, 2);
    c.ellipse(76, 112, 14, 18, '#cc9410', '#ffda3b', '#fff599');
    c.ellipse(180, 112, 14, 18, '#cc9410', '#ffda3b', '#fff599');
    c.finishPolish('#5cf2ff', 307);
    c.save(path.join(CARDS_DIR, 'pk_006.png'));
  }

  // pk_007: Snore-Lump
  {
    const c = new PainterCanvas();
    c.scene('#0c2924', '#1b5e54', '#071714', '#a8ff99', 'tallgrass', 308);
    // Pointed teal ears
    c.tri(86, 76, 74, 36, 110, 62, '#1d5e6b');
    c.tri(170, 76, 182, 36, 146, 62, '#1d5e6b');
    // Colossal round belly & cozy cream tummy!
    c.ellipse(128, 184, 92, 74, '#144452', '#26788a', '#66b8c7', '#a8ff99');
    c.ellipse(128, 192, 68, 56, '#c7b892', '#f5e8c8', '#ffffff');
    // Sleepy round head with closed happy eyes
    c.ellipse(128, 96, 52, 44, '#144452', '#26788a', '#66b8c7');
    c.ellipse(128, 104, 40, 32, '#c7b892', '#f5e8c8', '#ffffff');
    c.line(102, 98, 120, 98, 3.5, '#090b12');
    c.line(136, 98, 154, 98, 3.5, '#090b12');
    c.ellipse(128, 118, 14, 7, '#a82236', '#e6475e', '#ffffff', null, 1.5);
    c.finishPolish('#7dff8c', 308);
    c.save(path.join(CARDS_DIR, 'pk_007.png'));
  }

  // pk_008: Char-Lizard King
  {
    const c = new PainterCanvas();
    c.scene('#241406', '#612a0c', '#120804', '#ff9924', 'volcano', 309);
    // Huge dragon wings with teal inner membranes!
    c.tri(128, 142, 8, 38, 34, 178, '#166e66', true, '#38c9b8');
    c.tri(128, 142, 248, 38, 222, 178, '#166e66', true, '#38c9b8');
    // Roaring orange fire-lizard body & cream belly
    c.ellipse(128, 184, 54, 56, '#b8420c', '#f57c22', '#ffba59');
    c.ellipse(128, 192, 34, 42, '#c9b46e', '#ffe899', '#ffffff');
    // Horned dragon head
    c.tri(100, 74, 82, 28, 118, 64, '#f57c22');
    c.tri(156, 74, 174, 28, 138, 64, '#f57c22');
    c.ellipse(128, 102, 40, 38, '#b8420c', '#f57c22', '#ffba59', '#ffd454');
    c.eye(112, 96, 8, 7, '#22a7ff');
    c.eye(144, 96, 8, 7, '#22a7ff');
    // Blazing tail flame!
    c.glow(214, 202, 48, '#ff6a1f', 180);
    c.ellipse(214, 202, 18, 24, '#ff5a1f', '#ffb703', '#ffffff', null, 1.5);
    c.finishPolish('#ffb703', 309);
    c.save(path.join(CARDS_DIR, 'pk_008.png'));
  }

  // pk_009: Geng-Grin
  {
    const c = new PainterCanvas();
    c.scene('#140826', '#3d1666', '#0a0414', '#e04dff', 'space', 310);
    c.glow(128, 132, 116, '#9d4edd', 155);
    // Pointed ghost ears & spiky crown
    c.tri(78, 92, 44, 34, 114, 72, '#4d2280', true, '#9b59e6');
    c.tri(178, 92, 212, 34, 142, 72, '#4d2280', true, '#9b59e6');
    c.tri(128, 42, 108, 78, 148, 78, '#5c2999', true, '#a866f0');
    // Round mischievous purple shadow body
    c.ellipse(128, 144, 76, 70, '#36145c', '#6e32b5', '#b57aff', '#ff4df2');
    // Slanted sinister red eyes!
    c.tri(86, 112, 120, 128, 94, 138, '#ff2442', true, '#ff99a4');
    c.tri(170, 112, 136, 128, 162, 138, '#ff2442', true, '#ff99a4');
    // Giant iconic wide white grin!
    c.ellipse(128, 164, 48, 20, '#dce8f2', '#ffffff', '#ffffff', null, 2.5);
    for (let x = 92; x <= 164; x += 14) {
      c.line(x, 148, x, 180, 1.8, '#140826');
    }
    c.finishPolish('#ff4df2', 310);
    c.save(path.join(CARDS_DIR, 'pk_009.png'));
  }

  // pk_010: Mew-Too-Strong
  {
    const c = new PainterCanvas();
    c.scene('#120a2e', '#321c6e', '#080517', '#c77dff', 'space', 311);
    c.glow(128, 122, 124, '#b84dff', 165);
    // Long curling purple psychic tail
    c.line(128, 198, 212, 178, 12, '#8f42cc');
    c.line(212, 178, 198, 94, 11, '#b566f2');
    // Sleek silver-lavender psychic humanoid silhouette
    c.ellipse(128, 186, 46, 54, '#8f8aa8', '#d2cce6', '#ffffff', '#c77dff');
    c.ellipse(128, 188, 24, 34, '#6b2ca3', '#a652f0', '#e0b8ff');
    // Iconic dual cat-like psychic horns & fierce purple eyes
    c.tri(102, 74, 86, 36, 118, 66, '#d2cce6');
    c.tri(154, 74, 170, 36, 138, 66, '#d2cce6');
    c.ellipse(128, 100, 38, 36, '#8f8aa8', '#d2cce6', '#ffffff', '#e0b8ff');
    c.eye(112, 96, 9, 6, '#9d4edd');
    c.eye(144, 96, 9, 6, '#9d4edd');
    // Orbiting psychic energy spheres in both hands!
    c.glow(58, 152, 34, '#ff70f0', 180);
    c.ellipse(58, 152, 14, 14, '#a64dff', '#ff99f5', '#ffffff', null, 1.5);
    c.glow(198, 152, 34, '#5cf2ff', 180);
    c.ellipse(198, 152, 14, 14, '#22a7ff', '#99f0ff', '#ffffff', null, 1.5);
    c.finishPolish('#e04dff', 311);
    c.save(path.join(CARDS_DIR, 'pk_010.png'));
  }

  // pk_011: Capture Sphere Toss
  {
    const c = new PainterCanvas();
    c.scene('#0c2918', '#1d6638', '#07170d', '#ffd454', 'tallgrass', 312);
    c.glow(128, 128, 116, '#ff4757', 145);
    // Speed lines & gleaming Capture Sphere!
    c.line(22, 224, 108, 148, 8, '#ffe899', true);
    c.ellipse(128, 128, 72, 72, '#b8c8d8', '#eef6fc', '#ffffff', '#ffd454', 3.5);
    // Crimson upper hemisphere
    for (let y = 52; y <= 128; y += 1) {
      const dy = (y - 128) / 72;
      const halfW = Math.sqrt(Math.max(0, 1 - dy * dy)) * 72;
      c.line(128 - halfW, y, 128 + halfW, y, 1.5, y < 96 ? '#ff4757' : '#d41c2c');
    }
    c.line(54, 128, 202, 128, 7, '#090b12');
    c.ellipse(128, 128, 22, 22, '#10141f', '#1c2233', '#303a52', null, 2);
    c.ellipse(128, 128, 13, 13, '#b8d8ff', '#ffffff', '#ffffff', null, 1.5);
    c.glow(128, 128, 42, '#ffd454', 155);
    c.finishPolish('#ffd454', 312);
    c.save(path.join(CARDS_DIR, 'pk_011.png'));
  }

  // pk_012: Rare Sugar Cube
  {
    const c = new PainterCanvas();
    c.scene('#0b2436', '#1b5e54', '#07141f', '#5cf2ff', 'tallgrass', 313);
    c.glow(128, 128, 118, '#7ce8ff', 170);
    // Wrapped glowing sky-blue candy!
    c.tri(76, 128, 26, 86, 36, 170, '#38c8ff', true, '#d8f8ff');
    c.tri(180, 128, 230, 86, 220, 170, '#38c8ff', true, '#d8f8ff');
    c.ellipse(128, 128, 60, 56, '#1482c9', '#4dc8ff', '#ffffff', '#ffd454', 3.5);
    c.tri(128, 86, 108, 146, 148, 146, '#ffd454', true, '#ffffff');
    c.finishPolish('#ffd454', 313);
    c.save(path.join(CARDS_DIR, 'pk_012.png'));
  }

  // pk_013: Hyper-Beam Sweep
  {
    const c = new PainterCanvas();
    c.scene('#142914', '#386b1c', '#0b170a', '#ffd454', 'tallgrass', 314);
    c.glow(128, 128, 126, '#ffd454', 175);
    c.line(18, 198, 238, 58, 36, '#ff8c24', true);
    c.line(18, 198, 238, 58, 22, '#ffd454', true);
    c.line(18, 198, 238, 58, 10, '#ffffff', true);
    c.ellipse(68, 166, 36, 36, '#ffb703', '#fff3a8', '#ffffff', null, 0);
    c.finishPolish('#fff3a8', 314);
    c.save(path.join(CARDS_DIR, 'pk_013.png'));
  }

  // pk_014: Critter-Center Nurse Bell
  {
    const c = new PainterCanvas();
    c.scene('#241224', '#5c224a', '#120814', '#57f074', 'tallgrass', 315);
    c.glow(128, 128, 114, '#57f074', 155);
    // Gleaming pink & gold healing machine bell with emerald cross!
    c.ellipse(128, 152, 68, 58, '#b84d7a', '#ff8cb8', '#ffe0ee', '#ffd454', 3.5);
    c.rect(58, 194, 140, 22, '#b87d14', '#ffd454', 2.5, 8);
    c.rect(116, 114, 24, 68, '#24b84d', '#7dff8c', 2, 4);
    c.rect(94, 136, 68, 24, '#24b84d', '#7dff8c', 2, 4);
    c.finishPolish('#57f074', 315);
    c.save(path.join(CARDS_DIR, 'pk_014.png'));
  }

  // Sprite sheets for Pocket-Critters creatures
  const creatures = [
    ['pk_001', '#ffd833', '#ff3344'],
    ['pk_002', '#3ec4b8', '#2ec954'],
    ['pk_003', '#4dc3ff', '#c97c36'],
    ['pk_004', '#ff9ed8', '#22b8c9'],
    ['pk_005', '#f2e4bd', '#ffd454'],
    ['pk_006', '#ffda3b', '#5cf2ff'],
    ['pk_007', '#26788a', '#f5e8c8'],
    ['pk_008', '#f57c22', '#166e66'],
    ['pk_009', '#6e32b5', '#ff2442'],
    ['pk_010', '#d2cce6', '#a652f0'],
  ];
  for (const [id, primary, accent] of creatures) {
    const c = new PainterCanvas(128, 32);
    c.scale = 1;
    for (let f = 0; f < 4; f += 1) {
      const cx = f * 32 + 16;
      const bob = f === 1 ? -2 : f === 3 ? 1 : 0;
      c.ellipse(cx, 20 + bob, 9, 8, primary, primary, accent, null, 1);
      c.ellipse(cx, 11 + bob, 6, 6, accent, accent, '#ffffff', null, 1);
    }
    c.save(path.join(SPRITES_DIR, `${id}_sheet.png`));
  }
}

function upgradeBrickjagoHD() {
  // Sensei Woo HD
  {
    const c = new PainterCanvas();
    c.scene('#2e0c06', '#73230f', '#140504', '#ffd454', 'dojo', 401);
    c.rect(72, 164, 112, 86, '#bdb5a4', '#ffffff', 3, 12);
    c.rect(72, 206, 112, 14, '#b87d14', '#ffd454', 2, 3);
    c.rect(92, 92, 72, 72, '#d9a81e', '#ffe666', 3, 14);
    c.tri(128, 24, 16, 108, 240, 108, '#d9a422', true, '#fff099');
    c.line(22, 108, 234, 108, 4.5, '#7a520c');
    c.eye(112, 118, 6, 5.5, '#090b12', true);
    c.eye(144, 118, 6, 5.5, '#090b12', true);
    c.tri(128, 230, 90, 134, 166, 134, '#e6edf2', true, '#ffffff');
    c.line(210, 40, 210, 248, 6, '#a66828');
    c.finishPolish('#ffd454', 401);
    c.save(path.join(MAGES_DIR, 'brickjago_mage.png'));
  }

  const ninjas = [
    ['nj_001', '#2e0906', '#73170d', '#140404', '#8a1118', '#e02424', '#ff5947', '#ff6a1f', 'katana', '#ffd83d'],
    ['nj_002', '#24120c', '#522a16', '#120806', '#1a1c24', '#343847', '#626a82', '#ffb703', 'scythe', '#ffd83d'],
    ['nj_003', '#1a0d26', '#541e22', '#0d0614', '#104494', '#2274e0', '#6bc0ff', '#5cf2ff', 'nunchucks', '#ffd83d'],
    ['nj_004', '#241214', '#57222a', '#12080a', '#8fa3b5', '#dce8f2', '#ffffff', '#7ce8ff', 'shuriken', '#b8d8ee'],
    ['nj_005', '#2b0a12', '#6e162a', '#140508', '#6e1022', '#bd1c3a', '#ff5974', '#ffd454', 'samurai', '#ffd83d'],
    ['nj_006', '#241806', '#59360b', '#120a04', '#136624', '#24b842', '#7dff70', '#57ff70', 'jade', '#ffd83d'],
  ];
  ninjas.forEach(([id, b1, b2, b3, d, m, h, g, w, skin], idx) => {
    const c = new PainterCanvas();
    c.scene(b1, b2, b3, g, 'dojo', 410 + idx);
    drawBrickNinjaHD(c, d, m, h, g, w, skin);
    c.finishPolish(g, 410 + idx);
    c.save(path.join(CARDS_DIR, `${id}.png`));
  });

  // Lord Garma-Done HD
  {
    const c = new PainterCanvas();
    c.scene('#1f0618', '#590f2b', '#0d030a', '#ff3355', 'volcano', 420);
    c.line(80, 174, 22, 118, 9, '#1f1a29');
    c.line(80, 206, 20, 186, 9, '#1f1a29');
    c.line(176, 174, 234, 118, 9, '#1f1a29');
    c.line(176, 206, 236, 186, 9, '#1f1a29');
    c.line(22, 118, 42, 42, 5, '#ffd454', true);
    c.line(234, 118, 214, 42, 5, '#ffd454', true);
    c.rect(76, 154, 104, 88, '#14101c', '#3c3052', 3.5, 10);
    c.rect(86, 72, 84, 80, '#14101c', '#322745', 3.5, 14);
    c.tri(128, 26, 80, 76, 176, 76, '#2e223d', true, '#5e487a');
    c.tri(86, 76, 44, 34, 102, 74, '#ffd454', true, '#ffffff');
    c.tri(170, 76, 212, 34, 154, 74, '#ffd454', true, '#ffffff');
    c.eye(110, 114, 9, 6.5, '#ff2442', false);
    c.eye(146, 114, 9, 6.5, '#ff2442', false);
    c.finishPolish('#ff3355', 420);
    c.save(path.join(CARDS_DIR, 'nj_007.png'));
  }

  // Pythor, Golden Spin-Dragon, Spin-Fu Tornado, Sword of Gold, Shuriken Flurry, Magic Kettle, Pirate Barge HD
  {
    const c = new PainterCanvas();
    c.scene('#240826', '#591645', '#120412', '#ff70f0', 'dojo', 421);
    c.ellipse(128, 206, 64, 46, '#4f1875', '#8f30c9', '#e099ff', '#ff70f0');
    c.ellipse(128, 114, 38, 56, '#5c1c87', '#a63ee6', '#f2c4ff', '#ffd454');
    c.eye(112, 102, 9, 6, '#ff2e4c');
    c.eye(144, 102, 9, 6, '#ff2e4c');
    c.tri(112, 134, 120, 134, 116, 152, '#ffffff', false);
    c.tri(136, 134, 144, 134, 140, 152, '#ffffff', false);
    c.finishPolish('#ff70f0', 421);
    c.save(path.join(CARDS_DIR, 'nj_008.png'));
  }
  {
    const c = new PainterCanvas();
    c.scene('#291204', '#75330a', '#140802', '#ffd454', 'volcano', 422);
    c.tri(128, 136, 8, 40, 42, 178, '#e69b14', true, '#fff099');
    c.tri(128, 136, 248, 40, 214, 178, '#e69b14', true, '#fff099');
    c.ellipse(128, 170, 52, 58, '#b86e0c', '#f5b822', '#fff7b8', '#ffffff');
    c.ellipse(128, 94, 40, 40, '#c77c0e', '#ffd454', '#ffffff', '#fff7c2');
    c.tri(96, 72, 76, 20, 118, 60, '#ffd454', true, '#ffffff');
    c.tri(160, 72, 180, 20, 138, 60, '#ffd454', true, '#ffffff');
    c.eye(114, 92, 8.5, 6.5, '#38f2ff');
    c.eye(142, 92, 8.5, 6.5, '#38f2ff');
    c.finishPolish('#ffd454', 422);
    c.save(path.join(CARDS_DIR, 'nj_009.png'));
  }
  {
    const c = new PainterCanvas();
    c.scene('#290906', '#6b1c0c', '#140404', '#ffb703', 'dojo', 423);
    c.glow(128, 128, 122, '#ff6a1f', 165);
    for (let i = 0; i < 8; i += 1) {
      const y = 50 + i * 24;
      const rx = 88 - i * 8;
      c.ellipse(128 + (i % 2 === 0 ? -7 : 7), y, Math.max(20, rx), 15, i % 2 === 0 ? '#cc2414' : '#d98810', i % 2 === 0 ? '#ff5a1f' : '#ffd454', '#ffffff', '#fff3b0', 2);
    }
    c.finishPolish('#ffd454', 423);
    c.save(path.join(CARDS_DIR, 'nj_010.png'));
  }
  {
    const c = new PainterCanvas();
    c.scene('#2b0d06', '#73240a', '#140603', '#ffd454', 'dojo', 424);
    c.glow(128, 128, 118, '#ffb703', 175);
    c.line(52, 208, 208, 52, 13, '#ffd454');
    c.line(52, 208, 208, 52, 6, '#ffffff', true);
    c.line(60, 144, 112, 196, 9, '#c77c0e');
    c.finishPolish('#fff3a8', 424);
    c.save(path.join(CARDS_DIR, 'nj_011.png'));
  }
  {
    const c = new PainterCanvas();
    c.scene('#240a0c', '#5e181d', '#120506', '#ffd454', 'dojo', 425);
    for (const [sx, sy, r] of [[86, 92, 44], [164, 152, 54], [168, 72, 30]]) {
      c.glow(sx, sy, r * 1.45, '#ffb703', 135);
      c.tri(sx, sy - r, sx - r * 0.35, sy, sx + r * 0.35, sy, '#ffd454', true, '#ffffff');
      c.tri(sx, sy + r, sx - r * 0.35, sy, sx + r * 0.35, sy, '#ffd454', true, '#ffffff');
      c.tri(sx - r, sy, sx, sy - r * 0.35, sx, sy + r * 0.35, '#fff3a8', true, '#ffffff');
      c.tri(sx + r, sy, sx, sy - r * 0.35, sx, sy + r * 0.35, '#fff3a8', true, '#ffffff');
      c.ellipse(sx, sy, r * 0.22, r * 0.22, '#240a0c', '#3d1414', '#5c1c1c', null, 2);
    }
    c.finishPolish('#ffd454', 425);
    c.save(path.join(CARDS_DIR, 'nj_012.png'));
  }
  {
    const c = new PainterCanvas();
    c.scene('#241208', '#5c2d10', '#120804', '#7dff70', 'dojo', 426);
    c.glow(128, 114, 105, '#7dff70', 140);
    c.ellipse(128, 164, 64, 50, '#a66810', '#e6a322', '#fff7c2', '#ffd454', 3.5);
    c.ellipse(128, 118, 38, 14, '#c77c0e', '#ffd454', '#ffffff', null, 2);
    c.line(182, 154, 218, 122, 8, '#e6a322');
    c.ellipse(128, 70, 30, 18, '#57f074', '#a8ff60', '#ffffff', null, 0);
    c.finishPolish('#a8ff60', 426);
    c.save(path.join(CARDS_DIR, 'nj_013.png'));
  }
  {
    const c = new PainterCanvas();
    c.scene('#1c0b14', '#5e1f16', '#0e0508', '#ff8c24', 'ocean', 427);
    c.tri(128, 30, 70, 148, 144, 148, '#d92626', true, '#ff8070');
    c.tri(176, 56, 138, 148, 206, 148, '#ff6a1f', true, '#ffd454');
    c.rect(40, 152, 176, 46, '#5e3214', '#b5662a', 3.5, 10);
    c.tri(40, 152, 12, 124, 48, 194, '#ffd454', true, '#ffffff');
    c.glow(216, 178, 48, '#5cf2ff', 180);
    c.finishPolish('#ffb703', 427);
    c.save(path.join(CARDS_DIR, 'nj_014.png'));
  }
}

function upgradeDimensionC138HD() {
  // Dr. Rickard Burpchez HD
  {
    const c = new PainterCanvas();
    c.scene('#081f1a', '#124530', '#071411', '#46ff6b', 'space', 501);
    c.portalSwirl(128, 122, 108);
    c.ellipse(128, 226, 86, 54, '#9eb4c4', '#dcebf5', '#ffffff', '#7ce8ff');
    c.rect(108, 184, 40, 72, '#3ba7bf', '#8cf0ff', 2, 4);
    drawSpikyHair(c, 128, 106, '#63c5e0', '#b8f2ff', 9);
    c.ellipse(128, 122, 42, 52, '#b8a898', '#dfd2c4', '#f7efe6', '#7dff8c');
    c.rect(96, 97, 64, 10, '#4bb3d1', '#8cf0ff', 2, 4);
    c.eye(112, 118, 12, 12, '#080b12');
    c.eye(144, 118, 12, 12, '#080b12');
    c.line(108, 146, 148, 142, 3, '#10141c');
    c.ellipse(140, 154, 7, 11, '#29bf47', '#66ff7a', '#d4ffdc', null, 1.8);
    c.ellipse(194, 186, 20, 22, '#22aa44', '#5eff74', '#e6ffea', '#ffd454');
    c.glow(194, 186, 44, '#57ff6a', 180);
    c.finishPolish('#57ff6a', 501);
    c.save(path.join(MAGES_DIR, 'rickard_mage.png'));
  }

  // rm_001 Nervous Morthy HD
  {
    const c = new PainterCanvas();
    c.scene('#112438', '#1d455e', '#0b1522', '#ffd454', 'space', 502);
    c.portalSwirl(128, 112, 92, '#1db844', '#9eff4a', '#0c401c');
    c.ellipse(128, 224, 74, 50, '#b88d14', '#f5cc2e', '#fff799');
    c.ellipse(128, 92, 54, 40, '#4f2c14', '#824f28', '#b0703e');
    c.ellipse(128, 122, 42, 42, '#c2997c', '#ebcab0', '#ffe8d6');
    c.eye(112, 118, 13, 13, '#090b12');
    c.eye(144, 118, 13, 13, '#090b12');
    c.line(114, 144, 124, 139, 3, '#14141c');
    c.line(124, 139, 134, 144, 3, '#14141c');
    c.line(134, 144, 144, 139, 3, '#14141c');
    c.ellipse(166, 108, 6, 10, '#24a0ff', '#7ce8ff', '#ffffff', null, 1.5);
    c.ellipse(128, 210, 58, 28, '#2ca2ff', '#7ce8ff', '#ffffff', '#ffd454', 3);
    c.finishPolish('#3df2ff', 502);
    c.save(path.join(CARDS_DIR, 'rm_001.png'));
  }

  // rm_002 Mr. Do-Stuff HD
  {
    const c = new PainterCanvas();
    c.scene('#0c1f3a', '#18497a', '#091529', '#38f2ff', 'space', 503);
    c.rect(74, 198, 108, 46, '#1b4f8a', '#42a2f5', 3, 8);
    c.ellipse(128, 198, 20, 10, '#a81828', '#ff3b52', '#ffb8c0', null, 2);
    c.ellipse(128, 178, 34, 42, '#1f88cc', '#4dc3ff', '#c4f0ff');
    c.ellipse(128, 106, 40, 42, '#1f88cc', '#4dc3ff', '#c4f0ff', '#ffffff');
    c.tri(116, 66, 128, 40, 136, 66, '#ff8826', true, '#ffd454');
    c.tri(126, 66, 144, 44, 144, 68, '#ffaa3b', true, '#fff099');
    c.eye(112, 102, 10, 11, '#080b12');
    c.eye(144, 102, 10, 11, '#080b12');
    c.ellipse(128, 128, 22, 10, '#8a1424', '#e62e47', '#ffffff', null, 2);
    c.finishPolish('#5cf2ff', 503);
    c.save(path.join(CARDS_DIR, 'rm_002.png'));
  }

  // rm_003 Gherkin Rickard HD
  {
    const c = new PainterCanvas();
    c.scene('#0d2414', '#1d5428', '#08170c', '#7cff47', 'space', 504);
    c.glow(128, 128, 110, '#38ff5c', 130);
    c.line(82, 148, 34, 116, 9, '#7a8a99');
    c.line(174, 148, 222, 116, 9, '#7a8a99');
    c.ellipse(34, 116, 15, 15, '#596673', '#a6b8c7', '#ffffff');
    c.ellipse(222, 116, 15, 15, '#596673', '#a6b8c7', '#ffffff');
    c.ellipse(128, 134, 44, 88, '#176628', '#34b848', '#99ff70', '#d8ff99', 3.5);
    c.ellipse(104, 82, 7, 7, '#1d7a30', '#4ad45c', '#b8ff99', null, 1);
    c.ellipse(152, 168, 8, 8, '#1d7a30', '#4ad45c', '#b8ff99', null, 1);
    c.ellipse(102, 186, 7, 7, '#1d7a30', '#4ad45c', '#b8ff99', null, 1);
    c.rect(98, 94, 60, 10, '#44a8c7', '#8cf0ff', 2, 4);
    c.eye(113, 114, 11, 11, '#080b12');
    c.eye(143, 114, 11, 11, '#080b12');
    c.ellipse(128, 144, 24, 13, '#7a0f1d', '#d9223a', '#ffffff', null, 2);
    c.rect(110, 136, 36, 5, '#dce8f2', '#ffffff', 1, 2);
    c.finishPolish('#7cff47', 504);
    c.save(path.join(CARDS_DIR, 'rm_003.png'));
  }

  // Remaining Dimension C-138 HD upgrades (rm_004 .. rm_014)
  {
    const c = new PainterCanvas();
    c.scene('#2b1208', '#5c2610', '#170804', '#ff7b24', 'volcano', 505);
    c.tri(74, 104, 64, 34, 114, 78, '#e87d24', true, '#ffd454');
    c.tri(182, 104, 192, 34, 142, 78, '#e87d24', true, '#ffd454');
    c.ellipse(128, 212, 56, 46, '#9e440c', '#eb7b1e', '#ffc966');
    c.ellipse(128, 118, 56, 48, '#a64b0f', '#f08222', '#ffd170', '#ffd454');
    c.eye(106, 112, 15, 15, '#e8a80a', true);
    c.eye(150, 112, 15, 15, '#e8a80a', true);
    c.ellipse(128, 144, 28, 14, '#5e0a14', '#c91c30', '#ff8090', null, 2);
    c.finishPolish('#ff8c24', 505);
    c.save(path.join(CARDS_DIR, 'rm_004.png'));
  }
  {
    const c = new PainterCanvas();
    c.scene('#182418', '#304a30', '#0c140e', '#ffd454', 'fantasy', 506);
    c.tri(128, 140, 12, 68, 34, 180, '#7a5230', true, '#c48f5c');
    c.tri(128, 140, 244, 68, 222, 180, '#7a5230', true, '#c48f5c');
    c.ellipse(128, 212, 54, 48, '#7a1c22', '#c9343e', '#ff8088');
    c.ellipse(128, 112, 38, 42, '#5e3c22', '#94623b', '#d4a06e', '#ffd454');
    c.tri(128, 48, 102, 88, 154, 88, '#d9483b', true, '#ff8c7a');
    c.tri(128, 118, 114, 138, 142, 138, '#ffb824', true, '#fff099');
    c.eye(112, 108, 7.5, 5.5, '#ffd454');
    c.eye(144, 108, 7.5, 5.5, '#ffd454');
    c.finishPolish('#ffd454', 506);
    c.save(path.join(CARDS_DIR, 'rm_005.png'));
  }
  {
    const c = new PainterCanvas();
    c.scene('#1a0826', '#421259', '#0d0414', '#ff3366', 'space', 507);
    c.ellipse(128, 218, 66, 52, '#7d1424', '#c92238', '#ff667a');
    c.rect(74, 194, 108, 12, '#175e29', '#34cc59', 1, 2);
    c.rect(68, 218, 120, 12, '#175e29', '#34cc59', 1, 2);
    c.ellipse(128, 126, 38, 44, '#7d4d42', '#b87665', '#e6ad9c');
    c.ellipse(128, 86, 64, 12, '#3d2414', '#6b4124', '#99623a');
    c.rect(94, 48, 68, 38, '#3d2414', '#7a4b29', 2, 6);
    c.eye(112, 122, 9, 6, '#ff3355', false);
    c.eye(144, 122, 9, 6, '#ff3355', false);
    for (let i = 0; i < 4; i += 1) {
      c.line(182 + i * 10, 190, 212 + i * 10, 122, 3.5, '#e2f0fa');
      c.line(74 - i * 10, 190, 44 - i * 10, 122, 3.5, '#e2f0fa');
    }
    c.finishPolish('#ff3366', 507);
    c.save(path.join(CARDS_DIR, 'rm_006.png'));
  }
  {
    const c = new PainterCanvas();
    c.scene('#08081c', '#1c184d', '#050410', '#9d4edd', 'space', 508);
    c.glow(128, 128, 118, '#7b42f5', 130);
    c.ellipse(128, 132, 74, 88, '#4a4e69', '#8a8da8', '#d6d8eb', '#b87aff', 3.5);
    c.rect(78, 92, 100, 16, '#393d54', '#7e82a3', 2, 5);
    c.eye(104, 118, 14, 10, '#22a7ff');
    c.eye(152, 118, 14, 10, '#22a7ff');
    c.rect(118, 114, 20, 42, '#5c607d', '#aeb2cc', 2, 5);
    c.ellipse(128, 178, 30, 14, '#18142e', '#322b59', '#7d72b8', null, 2);
    c.finishPolish('#7ce8ff', 508);
    c.save(path.join(CARDS_DIR, 'rm_007.png'));
  }
  {
    const c = new PainterCanvas();
    c.scene('#101c2e', '#1e395c', '#0a101c', '#38f2ff', 'space', 509);
    c.rect(36, 134, 46, 88, '#48596e', '#a8bed4', 3, 8);
    c.rect(174, 134, 46, 88, '#48596e', '#a8bed4', 3, 8);
    c.rect(72, 144, 112, 94, '#52657d', '#b8cde0', 3, 10);
    c.ellipse(128, 190, 20, 20, '#1c88ff', '#5cf2ff', '#ffffff', null, 2);
    c.glow(128, 190, 48, '#38f2ff', 175);
    c.ellipse(90, 96, 18, 28, '#aeb8c2', '#e2ebf2', '#ffffff');
    c.ellipse(166, 96, 18, 28, '#aeb8c2', '#e2ebf2', '#ffffff');
    c.ellipse(128, 102, 38, 34, '#c2ccd6', '#edf4fa', '#ffffff');
    c.rect(96, 92, 64, 16, '#1482c9', '#7ce8ff', 2, 5);
    c.ellipse(128, 116, 6, 4, '#1a1c24', '#2c3040', '#484f66', null, 1);
    c.finishPolish('#38f2ff', 509);
    c.save(path.join(CARDS_DIR, 'rm_008.png'));
  }
  {
    const c = new PainterCanvas();
    c.scene('#081f12', '#124528', '#05120a', '#46ff6b', 'space', 510);
    c.portalSwirl(178, 108, 70);
    c.rect(34, 112, 98, 36, '#8c9aa8', '#f5fafe', 3, 8);
    c.rect(46, 148, 28, 64, '#62707d', '#c4d2de', 3, 6);
    c.ellipse(90, 96, 22, 24, '#1ba83a', '#57ff70', '#e6ffea');
    c.glow(90, 96, 52, '#46ff6b', 180);
    c.line(132, 128, 178, 108, 8, '#b8ff4a', true);
    c.finishPolish('#7dff66', 510);
    c.save(path.join(CARDS_DIR, 'rm_009.png'));
  }
  {
    const c = new PainterCanvas();
    c.scene('#1c0d2e', '#3e1c63', '#0e071a', '#a8ff60', 'space', 511);
    c.glow(128, 132, 108, '#8cff3b', 150);
    c.tri(128, 52, 64, 212, 192, 212, '#38d964', true, '#b8ff8c');
    c.ellipse(128, 172, 54, 42, '#1d8a3b', '#4dff70', '#e6ffea');
    c.ellipse(128, 86, 32, 42, '#6b1da8', '#b84dff', '#f5c4ff', '#a8ff60');
    c.tri(128, 28, 116, 56, 140, 56, '#70ff4d', true, '#e2ff99');
    c.finishPolish('#a8ff60', 511);
    c.save(path.join(CARDS_DIR, 'rm_010.png'));
  }
  {
    const c = new PainterCanvas();
    c.scene('#0c1f10', '#1f4a22', '#071209', '#7dff3b', 'space', 512);
    c.rect(36, 124, 184, 106, '#3a4654', '#8a9aad', 3.5, 10);
    c.ellipse(128, 124, 92, 34, '#24a836', '#7dff3b', '#ebffad', '#ffffff', 3);
    c.glow(128, 118, 104, '#66ff47', 160);
    c.ellipse(116, 114, 18, 16, '#c2c8cf', '#eef4fa', '#ffffff', null, 2);
    c.ellipse(110, 114, 4, 4, '#080b12', '#080b12', '#080b12', null, 0);
    c.ellipse(122, 114, 4, 4, '#080b12', '#080b12', '#080b12', null, 0);
    c.ellipse(166, 96, 14, 14, '#36cc47', '#9cff59', '#ffffff', null, 2);
    c.finishPolish('#7dff3b', 512);
    c.save(path.join(CARDS_DIR, 'rm_011.png'));
  }
  {
    const c = new PainterCanvas();
    c.scene('#241226', '#522457', '#140917', '#ffd454', 'space', 513);
    c.glow(128, 132, 104, '#ff9ec7', 150);
    c.ellipse(128, 184, 52, 42, '#b35b7a', '#f28eb0', '#ffd4e4', '#ffd454');
    c.ellipse(128, 122, 24, 44, '#b35b7a', '#f28eb0', '#ffd4e4');
    c.ellipse(128, 86, 44, 24, '#9c4867', '#e07a9f', '#ffc4d9');
    c.ellipse(174, 134, 22, 16, '#b35b7a', '#f28eb0', '#ffd4e4');
    c.finishPolish('#ffd454', 513);
    c.save(path.join(CARDS_DIR, 'rm_012.png'));
  }
  {
    const c = new PainterCanvas();
    c.scene('#0d1a2e', '#1c3d63', '#080f1c', '#38f2ff', 'space', 514);
    c.rect(48, 56, 160, 152, '#3d4c5e', '#9ab0c7', 3.5, 12);
    c.rect(74, 34, 28, 22, '#c98814', '#ffd454', 2, 4);
    c.rect(154, 34, 28, 22, '#c98814', '#ffd454', 2, 4);
    c.rect(68, 76, 120, 112, '#071226', '#14335e', 3, 8);
    c.ellipse(128, 132, 38, 38, '#1a75d1', '#38d985', '#c8ffad', '#38f2ff', 2);
    c.glow(128, 132, 74, '#38f2ff', 165);
    c.finishPolish('#38f2ff', 514);
    c.save(path.join(CARDS_DIR, 'rm_013.png'));
  }
  {
    const c = new PainterCanvas();
    c.scene('#081724', '#123e52', '#050d14', '#38f2ff', 'space', 515);
    c.portalSwirl(128, 124, 102, '#1ba84a', '#7dff66', '#0a3d1c');
    for (const [ox, oy, scale] of [[66, 142, 0.72], [190, 142, 0.72], [128, 126, 0.92]]) {
      drawSpikyHair(c, ox, oy - 16 * scale, '#63c5e0', '#b8f2ff', 7, scale);
      c.ellipse(ox, oy + 66 * scale, 40 * scale, 34 * scale, '#9eb4c4', '#dcebf5', '#ffffff');
      c.ellipse(ox, oy, 28 * scale, 34 * scale, '#b8a898', '#dfd2c4', '#f7efe6');
      c.rect(ox - 20 * scale, oy - 14 * scale, 40 * scale, 7 * scale, '#4bb3d1', '#8cf0ff', 1, 2);
      c.eye(ox - 9 * scale, oy - 2 * scale, 7 * scale, 7 * scale, '#080b12');
      c.eye(ox + 9 * scale, oy - 2 * scale, 7 * scale, 7 * scale, '#080b12');
    }
    c.finishPolish('#38f2ff', 515);
    c.save(path.join(CARDS_DIR, 'rm_014.png'));
  }
}

function upgradeElementalDecksHD() {
  // Frost Mage & Umbra Mage HD portraits
  {
    const c = new PainterCanvas();
    c.scene('#071a33', '#14497d', '#050f20', '#6be7ff', 'ocean', 601);
    c.ellipse(128, 224, 84, 54, '#133a6b', '#2274bd', '#99f0ff', '#ffffff');
    c.tri(128, 22, 58, 142, 198, 142, '#1e66ad', true, '#7ce8ff');
    c.ellipse(128, 124, 38, 44, '#0c1c30', '#183454', '#2c5b8a');
    c.eye(112, 120, 10, 7, '#5cf2ff', false);
    c.eye(144, 120, 10, 7, '#5cf2ff', false);
    c.tri(128, 44, 114, 82, 142, 82, '#99f0ff', true, '#ffffff');
    c.finishPolish('#5cf2ff', 601);
    c.save(path.join(MAGES_DIR, 'water_mage.png'));
  }
  {
    const c = new PainterCanvas();
    c.scene('#130524', '#380f5e', '#090312', '#e04dff', 'space', 602);
    c.ellipse(128, 224, 86, 54, '#2a0d47', '#5e1e99', '#b866ff', '#ff4df2');
    c.tri(128, 24, 56, 146, 200, 146, '#43146e', true, '#a552ff');
    c.ellipse(128, 126, 38, 44, '#0b0414', '#160826', '#281045');
    c.eye(112, 122, 11, 7, '#ff4df2', false);
    c.eye(144, 122, 11, 7, '#ff4df2', false);
    c.finishPolish('#ff4df2', 602);
    c.save(path.join(MAGES_DIR, 'shadow_mage.png'));
  }

  const FIRE_PAL = ['#290906', '#66180b', '#140404', '#ff6a1f', '#8a180c', '#e64217', '#ffb703', '#fff3a8', 'volcano'];
  const WATER_PAL = ['#07182e', '#124473', '#050d1a', '#38d9ff', '#124d85', '#2296e8', '#99f0ff', '#e6fcff', 'ocean'];
  const NATURE_PAL = ['#091f10', '#195729', '#061209', '#57f074', '#145926', '#2cb84d', '#a8ff60', '#f0ffd6', 'tallgrass'];
  const SHADOW_PAL = ['#120521', '#350f59', '#090312', '#c74dff', '#3c1266', '#8a2be2', '#ff70f0', '#ffe0ff', 'space'];
  const TECH_PAL = ['#0d1624', '#1d3652', '#080c14', '#38f2ff', '#4a586b', '#8aa0b8', '#ffd454', '#ffffff', 'space'];

  function renderHDCreature(id, pal, style, seed) {
    const [b1, b2, b3, glowCol, dark, mid, hi, eyeCol, env] = pal;
    const c = new PainterCanvas();
    c.scene(b1, b2, b3, glowCol, env, seed);
    if (style === 'guardian') {
      c.rect(56, 110, 144, 114, dark, mid, 3.5, 14);
      c.ellipse(128, 92, 46, 42, dark, mid, hi, glowCol, 3);
      c.ellipse(128, 182, 58, 36, mid, hi, '#ffffff', glowCol, 3);
    } else if (style === 'winged') {
      c.tri(128, 134, 12, 52, 36, 178, dark, true, mid);
      c.tri(128, 134, 244, 52, 220, 178, dark, true, mid);
      c.ellipse(128, 168, 48, 54, dark, mid, hi, glowCol);
      c.ellipse(128, 100, 38, 38, dark, mid, hi, glowCol, 3);
    } else if (style === 'striker') {
      c.tri(76, 98, 58, 38, 114, 78, mid, true, hi);
      c.tri(180, 98, 198, 38, 142, 78, mid, true, hi);
      c.ellipse(128, 178, 54, 46, dark, mid, hi, glowCol);
      c.ellipse(128, 116, 46, 42, dark, mid, hi, glowCol, 3);
    } else if (style === 'mystic') {
      c.tri(128, 40, 66, 148, 190, 148, dark, true, mid);
      c.ellipse(128, 198, 62, 46, dark, mid, hi, glowCol);
      c.ellipse(128, 114, 34, 34, '#0b0e18', dark, mid);
    } else {
      c.ellipse(128, 168, 72, 62, dark, mid, hi, glowCol, 3.5);
      c.ellipse(128, 98, 48, 46, dark, mid, hi, glowCol, 3.5);
      c.tri(92, 68, 72, 22, 112, 56, hi, true, '#ffffff');
      c.tri(164, 68, 184, 22, 144, 56, hi, true, '#ffffff');
    }
    c.eye(112, 110, 9, 7, eyeCol, false);
    c.eye(144, 110, 9, 7, eyeCol, false);
    c.finishPolish(glowCol, seed);
    c.save(path.join(CARDS_DIR, `${id}.png`));
  }

  function renderHDSpell(id, pal, motif, seed) {
    const [b1, b2, b3, glowCol, dark, mid, hi, , env] = pal;
    const c = new PainterCanvas();
    c.scene(b1, b2, b3, glowCol, env, seed);
    c.glow(128, 128, 118, glowCol, 165);
    if (motif === 'bolt') {
      c.tri(216, 44, 52, 160, 96, 202, mid, true, hi);
      c.line(40, 216, 208, 52, 6, '#ffffff', true);
    } else if (motif === 'wave') {
      for (let i = 0; i < 5; i += 1) {
        const y = 76 + i * 26;
        c.line(24, y, 232, y - 24, 9, i % 2 === 0 ? mid : hi, true);
      }
      c.ellipse(128, 128, 66, 44, dark, mid, hi, glowCol, 3);
    } else if (motif === 'buff') {
      c.ellipse(128, 128, 72, 72, dark, mid, hi, glowCol, 3.5);
      c.tri(128, 54, 84, 134, 172, 134, '#ffffff', true, '#ffffff');
      c.rect(112, 134, 32, 54, hi, '#ffffff', 2, 4);
    } else {
      c.ellipse(128, 140, 60, 48, dark, mid, hi, '#ffd454', 3.5);
      c.tri(80, 116, 66, 52, 108, 102, '#ffd454', true, '#ffffff');
      c.tri(128, 98, 128, 38, 148, 102, '#ffd454', true, '#ffffff');
      c.tri(176, 116, 190, 52, 148, 102, '#ffd454', true, '#ffffff');
      c.ellipse(128, 142, 22, 22, glowCol, hi, '#ffffff', null, 2);
    }
    c.finishPolish(glowCol, seed);
    c.save(path.join(CARDS_DIR, `${id}.png`));
  }

  // Upgrade Fire, Tech, Water, Nature, Shadow expansion cards to 384x384 HD!
  renderHDCreature('fire_006', FIRE_PAL, 'striker', 610);
  renderHDSpell('fire_007', FIRE_PAL, 'bolt', 611);
  renderHDCreature('fire_008', FIRE_PAL, 'winged', 612);
  renderHDCreature('fire_009', FIRE_PAL, 'mystic', 613);
  renderHDCreature('fire_010', FIRE_PAL, 'guardian', 614);
  renderHDSpell('fire_011', FIRE_PAL, 'buff', 615);
  renderHDSpell('fire_012', FIRE_PAL, 'bolt', 616);

  renderHDCreature('tech_004', TECH_PAL, 'guardian', 620);
  renderHDSpell('tech_005', TECH_PAL, 'buff', 621);

  renderHDCreature('water_005', WATER_PAL, 'guardian', 630);
  renderHDCreature('water_006', WATER_PAL, 'colossus', 631);
  renderHDSpell('water_007', WATER_PAL, 'bolt', 632);
  renderHDSpell('water_008', WATER_PAL, 'buff', 633);
  renderHDCreature('water_009', WATER_PAL, 'mystic', 634);
  renderHDSpell('water_010', WATER_PAL, 'relic', 635);
  renderHDCreature('water_011', WATER_PAL, 'striker', 636);
  renderHDCreature('water_012', WATER_PAL, 'colossus', 637);

  renderHDCreature('nature_006', NATURE_PAL, 'mystic', 640);
  renderHDSpell('nature_007', NATURE_PAL, 'relic', 641);
  renderHDCreature('nature_008', NATURE_PAL, 'striker', 642);
  renderHDCreature('nature_009', NATURE_PAL, 'striker', 643);
  renderHDSpell('nature_010', NATURE_PAL, 'bolt', 644);
  renderHDCreature('nature_011', NATURE_PAL, 'guardian', 645);
  renderHDSpell('nature_012', NATURE_PAL, 'wave', 646);

  renderHDCreature('shadow_002', SHADOW_PAL, 'striker', 650);
  renderHDCreature('shadow_003', SHADOW_PAL, 'guardian', 651);
  renderHDCreature('shadow_004', SHADOW_PAL, 'winged', 652);
  renderHDCreature('shadow_005', SHADOW_PAL, 'mystic', 653);
  renderHDCreature('shadow_006', SHADOW_PAL, 'guardian', 654);
  renderHDCreature('shadow_007', SHADOW_PAL, 'colossus', 655);
  renderHDCreature('shadow_008', SHADOW_PAL, 'winged', 656);
  renderHDSpell('shadow_009', SHADOW_PAL, 'bolt', 657);
  renderHDSpell('shadow_010', SHADOW_PAL, 'buff', 658);
  renderHDSpell('shadow_011', SHADOW_PAL, 'wave', 659);
  renderHDSpell('shadow_012', SHADOW_PAL, 'relic', 660);
}

generatePocketCrittersDeck();
upgradeBrickjagoHD();
upgradeDimensionC138HD();
upgradeElementalDecksHD();
console.log('Generated Pocket-Critters deck art and upgraded all procedural deck illustrations to 384x384 HD!');
