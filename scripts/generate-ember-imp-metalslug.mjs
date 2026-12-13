#!/usr/bin/env node
/**
 * Generates a hand-crafted 48x48 x 12-frame (192x144) Metal Slug / Neo Geo style
 * RGBA pixel-art spritesheet for Ember Imp (fire_001):
 *   Row 0 (y=0..47):   IDLE   — 4-frame bouncy arcade fighting stance
 *   Row 1 (y=48..95):  ATTACK — 4-frame wind-up -> blazing claw smear -> strike -> recoil
 *   Row 2 (y=96..143): HURT   — 4-frame white hit-flash -> cartoon knockback -> stagger -> recover
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const FRAME_W = 48;
const FRAME_H = 48;
const COLS = 4;
const ROWS = 3;
const SHEET_W = FRAME_W * COLS;
const SHEET_H = FRAME_H * ROWS;

// Rich Neo Geo / Metal Slug volcanic imp palette (RGBA)
const PAL = {
  outline: [17, 10, 20, 255],       // Deep ink black-purple outline
  skinDark: [36, 30, 44, 255],      // Deep obsidian shadow
  skinMid: [66, 56, 76, 255],       // Volcanic charcoal body
  skinHi: [104, 92, 116, 255],      // Rim highlight on brow/shoulders/muscles
  hornDark: [44, 24, 30, 255],
  hornHi: [110, 62, 58, 255],
  clothDark: [72, 42, 24, 255],     // Torn leather loincloth
  clothMid: [118, 72, 38, 255],
  clothHi: [162, 106, 56, 255],
  flameDeep: [184, 30, 20, 255],    // Deep crimson flame base
  flameRed: [232, 62, 24, 255],     // Hot red-orange
  flameOrg: [255, 134, 24, 255],    // Bright arcade orange
  flameYel: [255, 224, 56, 255],    // Canary yellow flame core
  flameWht: [255, 252, 214, 255],   // Blinding white-yellow hot tip
  eyeGlow: [255, 232, 48, 255],
  eyeCore: [255, 255, 230, 255],
  toothWht: [250, 246, 232, 255],
  smokeDark: [56, 50, 68, 255],
  smokeHi: [102, 95, 118, 255],
  flashWht: [255, 255, 240, 255],
  flashYel: [255, 236, 130, 255],
};

function createCanvas(w, h) {
  return { w, h, data: new Uint8Array(w * h * 4) };
}

function setPx(c, x, y, rgba) {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= c.w || iy >= c.h) return;
  const idx = (iy * c.w + ix) * 4;
  c.data[idx] = rgba[0];
  c.data[idx + 1] = rgba[1];
  c.data[idx + 2] = rgba[2];
  c.data[idx + 3] = rgba[3];
}

function getAlpha(c, x, y) {
  if (x < 0 || y < 0 || x >= c.w || y >= c.h) return 0;
  return c.data[(y * c.w + x) * 4 + 3];
}

function fillEllipse(c, cx, cy, rx, ry, rgba) {
  const x0 = Math.floor(cx - rx - 1);
  const x1 = Math.ceil(cx + rx + 1);
  const y0 = Math.floor(cy - ry - 1);
  const y1 = Math.ceil(cy + ry + 1);
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1.0) {
        setPx(c, x, y, rgba);
      }
    }
  }
}

function drawThickLine(c, x0, y0, x1, y1, radius, rgba) {
  const dist = Math.max(1, Math.hypot(x1 - x0, y1 - y0));
  const steps = Math.ceil(dist * 1.6);
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const px = x0 + (x1 - x0) * t;
    const py = y0 + (y1 - y0) * t;
    if (radius <= 0.6) {
      setPx(c, px, py, rgba);
    } else {
      fillEllipse(c, px, py, radius, radius, rgba);
    }
  }
}

function drawQuadCurve(c, x0, y0, cx, cy, x1, y1, rStart, rEnd, rgba) {
  const steps = 28;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const inv = 1 - t;
    const px = inv * inv * x0 + 2 * inv * t * cx + t * t * x1;
    const py = inv * inv * y0 + 2 * inv * t * cy + t * t * y1;
    const r = rStart + (rEnd - rStart) * t;
    if (r <= 0.6) setPx(c, px, py, rgba);
    else fillEllipse(c, px, py, r, r, rgba);
  }
}

function drawFlameTuft(c, bx, by, tipX, tipY, width) {
  // Base red-orange body
  const steps = 16;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const px = bx + (tipX - bx) * t;
    const py = by + (tipY - by) * t;
    const r = Math.max(0.55, width * (1 - t * 0.85));
    const col =
      t < 0.28
        ? PAL.flameRed
        : t < 0.62
          ? PAL.flameOrg
          : t < 0.86
            ? PAL.flameYel
            : PAL.flameWht;
    fillEllipse(c, px, py, r, r, col);
  }
  // Hot bright inner core
  for (let i = 0; i <= 10; i += 1) {
    const t = i / 10;
    const px = bx + (tipX - bx) * t * 0.72;
    const py = by + (tipY - by) * t * 0.72;
    const r = Math.max(0.5, width * 0.48 * (1 - t * 0.85));
    fillEllipse(c, px, py, r, r, t < 0.5 ? PAL.flameYel : PAL.flameWht);
  }
}

function applyPixelOutline(c, outlineRgba) {
  const copy = new Uint8Array(c.data);
  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  for (let y = 0; y < c.h; y += 1) {
    for (let x = 0; x < c.w; x += 1) {
      if (getAlpha(c, x, y) > 0) continue;
      let touches = false;
      for (const [dx, dy] of dirs) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < c.w && ny < c.h) {
          if (copy[(ny * c.w + nx) * 4 + 3] > 0) {
            touches = true;
            break;
          }
        }
      }
      if (touches) {
        setPx(c, x, y, outlineRgba);
      }
    }
  }
}

function drawClawHand(c, x, y, dirX, spread = 0, superHot = false) {
  // Glowing magma hand palm
  fillEllipse(c, x, y, 2.5, 2.3, superHot ? PAL.flameWht : PAL.flameRed);
  fillEllipse(c, x + dirX * 0.4, y - 0.3, 1.7, 1.5, superHot ? PAL.flameWht : PAL.flameOrg);
  // 3 sharp blazing curved claws
  const clawOffsets = [
    [dirX * 3.2, -2.1 - spread],
    [dirX * 3.9, 0.2],
    [dirX * 2.8, 2.4 + spread],
  ];
  for (const [ox, oy] of clawOffsets) {
    drawThickLine(c, x + dirX, y, x + ox, y + oy, 0.75, PAL.flameYel);
    setPx(c, x + ox, y + oy, PAL.flameWht);
  }
}

function drawEmberImpFrame(pose) {
  const c = createCanvas(FRAME_W, FRAME_H);
  const {
    cx,
    hipY,
    headDx = 0,
    headDy = 0,
    backFootX,
    backFootY,
    frontFootX,
    frontFootY,
    backHandX,
    backHandY,
    frontHandX,
    frontHandY,
    tailCtrlX,
    tailCtrlY,
    tailTipX,
    tailTipY,
    flameLean = 0,
    flameBoost = 0,
    expression = 'smirk', // 'smirk' | 'yell' | 'wince'
    slashArc = false,
    slashFade = false,
    whiteFlash = false,
    sparks = [],
  } = pose;

  const torsoY = hipY - 6;
  const shoulderY = hipY - 10;
  const headX = cx + 1 + headDx;
  const headY = hipY - 17 + headDy;

  // 1. FIERY CURVED TAIL (behind body)
  drawQuadCurve(c, cx - 2, hipY, tailCtrlX, tailCtrlY, tailTipX, tailTipY, 1.6, 0.75, PAL.skinDark);
  drawQuadCurve(c, cx - 2, hipY - 0.5, tailCtrlX, tailCtrlY - 0.5, tailTipX, tailTipY - 0.4, 0.8, 0.4, PAL.skinMid);
  // Blazing flame tip on tail
  drawFlameTuft(c, tailTipX, tailTipY, tailTipX - 2 + flameLean * 0.5, tailTipY - 6 - flameBoost, 2.7);
  drawFlameTuft(c, tailTipX, tailTipY, tailTipX + 2 + flameLean * 0.3, tailTipY - 4, 1.8);

  // 2. BACK ARM (behind torso)
  drawThickLine(c, cx - 3, shoulderY + 1, backHandX, backHandY, 1.7, PAL.skinDark);
  drawThickLine(c, cx - 3, shoulderY, backHandX, backHandY - 0.5, 1.0, PAL.skinMid);
  drawClawHand(c, backHandX, backHandY, -1, 0.3, slashArc);

  // 3. BACK LEG + GLOWING CLAW FOOT
  const backKneeX = (cx - 2 + backFootX) * 0.5 - 1.5;
  const backKneeY = (hipY + backFootY) * 0.5 - 1;
  drawThickLine(c, cx - 2, hipY, backKneeX, backKneeY, 2.1, PAL.skinDark);
  drawThickLine(c, backKneeX, backKneeY, backFootX, backFootY, 1.9, PAL.skinDark);
  drawThickLine(c, cx - 2, hipY, backKneeX, backKneeY - 0.4, 1.1, PAL.skinMid);
  // Glowing fiery toes
  fillEllipse(c, backFootX + 1, backFootY + 0.5, 2.5, 1.5, PAL.flameDeep);
  setPx(c, backFootX + 2, backFootY + 1, PAL.flameOrg);
  setPx(c, backFootX + 3, backFootY + 1, PAL.flameYel);

  // 4. FRONT LEG + GLOWING CLAW FOOT
  const frontKneeX = (cx + 2 + frontFootX) * 0.5 + 2;
  const frontKneeY = (hipY + frontFootY) * 0.5 - 1.2;
  drawThickLine(c, cx + 2, hipY, frontKneeX, frontKneeY, 2.2, PAL.skinDark);
  drawThickLine(c, frontKneeX, frontKneeY, frontFootX, frontFootY, 2.0, PAL.skinMid);
  drawThickLine(c, cx + 2, hipY - 0.4, frontKneeX + 0.4, frontKneeY - 0.5, 1.1, PAL.skinHi);
  // Lava vein on thigh
  setPx(c, frontKneeX - 1, frontKneeY - 1, PAL.flameRed);
  setPx(c, frontKneeX, frontKneeY, PAL.flameOrg);
  // Fiery front toes
  fillEllipse(c, frontFootX + 1.5, frontFootY + 0.5, 2.7, 1.6, PAL.flameRed);
  setPx(c, frontFootX + 3, frontFootY + 1, PAL.flameYel);
  setPx(c, frontFootX + 4, frontFootY + 1, PAL.flameWht);

  // 5. OBSIDIAN VOLCANIC TORSO + LAVA FISSURES + TORN LOINCLOTH
  fillEllipse(c, cx, torsoY, 4.6, 5.2, PAL.skinDark);
  fillEllipse(c, cx + 0.6, torsoY - 0.6, 3.6, 4.3, PAL.skinMid);
  fillEllipse(c, cx + 1.4, torsoY - 1.5, 2.0, 2.2, PAL.skinHi);
  // Glowing volcanic chest cracks
  setPx(c, cx + 1, torsoY - 1, PAL.flameRed);
  setPx(c, cx + 2, torsoY, PAL.flameOrg);
  setPx(c, cx + 1, torsoY + 1, PAL.flameYel);
  setPx(c, cx, torsoY, PAL.flameRed);
  // Torn leather loincloth
  fillEllipse(c, cx, hipY + 0.5, 4.8, 2.2, PAL.clothDark);
  fillEllipse(c, cx + 0.5, hipY, 3.8, 1.4, PAL.clothMid);
  setPx(c, cx + 1, hipY - 1, PAL.clothHi);
  setPx(c, cx + 2, hipY - 1, PAL.clothHi);
  // Jagged loincloth flap
  drawThickLine(c, cx + 1, hipY + 1, cx + 2, hipY + 4, 1.1, PAL.clothMid);
  setPx(c, cx - 2, hipY + 3, PAL.clothDark);

  // 6. BLAZING METAL SLUG FLAME HAIR (behind & above head)
  const hairBaseY = headY - 3;
  drawFlameTuft(c, headX - 4, hairBaseY + 1, headX - 9 + flameLean, hairBaseY - 6 - flameBoost, 3.0);
  drawFlameTuft(c, headX - 2, hairBaseY, headX - 4 + flameLean, hairBaseY - 9 - flameBoost, 3.3);
  drawFlameTuft(c, headX + 1, hairBaseY - 1, headX + 1 + flameLean, hairBaseY - 10 - flameBoost, 3.5);
  drawFlameTuft(c, headX + 3, hairBaseY, headX + 6 + flameLean, hairBaseY - 8 - flameBoost, 3.0);
  drawFlameTuft(c, headX + 5, hairBaseY + 2, headX + 8 + flameLean, hairBaseY - 3 - flameBoost * 0.5, 2.2);

  // 7. EXPRESSIVE IMP HEAD, POINTED EARS, SMALL HORNS, GLOWING EYES & GRIN
  // Back pointed ear
  drawThickLine(c, headX - 4, headY, headX - 9, headY - 3, 1.3, PAL.skinDark);
  setPx(c, headX - 6, headY - 1, PAL.skinMid);
  setPx(c, headX - 7, headY - 2, PAL.skinHi);
  // Head cranium (slightly chunkier Metal Slug arcade proportions + warm rim light)
  fillEllipse(c, headX, headY, 5.8, 5.3, PAL.skinDark);
  fillEllipse(c, headX + 0.8, headY - 0.5, 4.8, 4.4, PAL.skinMid);
  fillEllipse(c, headX + 1.8, headY - 1.9, 2.8, 2.2, PAL.skinHi);
  // Warm firelight reflection on forehead from flame hair!
  setPx(c, headX, headY - 4, PAL.flameRed);
  setPx(c, headX + 1, headY - 4, PAL.flameOrg);
  setPx(c, headX + 2, headY - 4, PAL.flameRed);
  // Front pointed ear
  drawThickLine(c, headX - 3, headY + 1, headX - 7, headY - 1, 1.1, PAL.skinMid);
  setPx(c, headX - 5, headY, PAL.flameDeep);
  // Little obsidian imp horns peeking through flame brow
  drawThickLine(c, headX - 1, headY - 4, headX - 3, headY - 7, 1.0, PAL.hornDark);
  setPx(c, headX - 2, headY - 6, PAL.hornHi);
  drawThickLine(c, headX + 3, headY - 4, headX + 5, headY - 7, 1.0, PAL.hornDark);
  setPx(c, headX + 4, headY - 6, PAL.hornHi);

  // Face expression
  if (expression === 'wince') {
    // Classic Metal Slug cartoon '> <' hurt eyes!
    setPx(c, headX, headY - 1, PAL.eyeGlow);
    setPx(c, headX + 1, headY, PAL.eyeGlow);
    setPx(c, headX, headY + 1, PAL.eyeGlow);
    setPx(c, headX + 4, headY - 1, PAL.eyeGlow);
    setPx(c, headX + 3, headY, PAL.eyeGlow);
    setPx(c, headX + 4, headY + 1, PAL.eyeGlow);
    // Open grimace mouth
    fillEllipse(c, headX + 2.2, headY + 2.8, 2.0, 1.4, PAL.outline);
    setPx(c, headX + 1, headY + 2, PAL.toothWht);
    setPx(c, headX + 3, headY + 2, PAL.toothWht);
  } else {
    // Fierce fiery brow ridge
    setPx(c, headX - 1, headY - 2, PAL.flameRed);
    setPx(c, headX, headY - 2, PAL.flameOrg);
    setPx(c, headX + 3, headY - 2, PAL.flameOrg);
    setPx(c, headX + 4, headY - 2, PAL.flameRed);
    // Left glowing eye (angled fierce)
    setPx(c, headX - 1, headY - 1, PAL.flameOrg);
    setPx(c, headX, headY - 1, PAL.eyeGlow);
    setPx(c, headX + 1, headY, PAL.eyeCore);
    setPx(c, headX, headY, PAL.eyeGlow);
    // Right glowing eye
    setPx(c, headX + 3, headY, PAL.eyeCore);
    setPx(c, headX + 4, headY - 1, PAL.eyeGlow);
    setPx(c, headX + 4, headY, PAL.eyeGlow);
    setPx(c, headX + 5, headY - 1, PAL.flameOrg);

    if (expression === 'yell') {
      fillEllipse(c, headX + 2.3, headY + 2.8, 2.3, 1.6, PAL.flameDeep);
      setPx(c, headX + 1, headY + 2, PAL.toothWht);
      setPx(c, headX + 2, headY + 2, PAL.toothWht);
      setPx(c, headX + 3, headY + 2, PAL.toothWht);
      setPx(c, headX + 2, headY + 3, PAL.flameYel);
    } else {
      // Mischievous Ember Imp grin
      setPx(c, headX + 0.5, headY + 2.5, PAL.outline);
      setPx(c, headX + 1.5, headY + 2.8, PAL.toothWht);
      setPx(c, headX + 2.5, headY + 2.8, PAL.toothWht);
      setPx(c, headX + 3.5, headY + 2.4, PAL.toothWht);
      setPx(c, headX + 4.3, headY + 1.9, PAL.outline);
    }
  }

  // 8. FRONT ARM & BLAZING MAGMA CLAW
  const elbowX = (cx + 3 + frontHandX) * 0.5;
  const elbowY = (shoulderY + frontHandY) * 0.5 + 1.5;
  drawThickLine(c, cx + 3, shoulderY + 1, elbowX, elbowY, 1.8, PAL.skinDark);
  drawThickLine(c, elbowX, elbowY, frontHandX, frontHandY, 1.7, PAL.skinMid);
  drawThickLine(c, cx + 3, shoulderY, elbowX, elbowY - 0.5, 0.9, PAL.skinHi);
  drawClawHand(c, frontHandX, frontHandY, 1, slashArc ? 1.2 : 0.4, slashArc);

  // 9. METAL SLUG ATTACK BLAZING CLAW SMEAR ARC!
  if (slashArc) {
    // Bold sweeping fiery crescent across front-right of sprite (clamped neatly inside 48x48!)
    for (let i = 0; i <= 26; i += 1) {
      const t = i / 26;
      const a = -1.2 + t * 2.35;
      const rad = 13.5;
      const sx = cx + 4 + Math.cos(a) * rad;
      const sy = hipY - 9 + Math.sin(a) * rad * 1.04;
      const thick = Math.sin(t * Math.PI) * 3.1 + 0.6;
      fillEllipse(c, sx, sy, thick, thick, PAL.flameRed);
      fillEllipse(c, sx + 0.7, sy, thick * 0.72, thick * 0.72, PAL.flameOrg);
      fillEllipse(c, sx + 1.3, sy, thick * 0.45, thick * 0.45, PAL.flameYel);
      if (t > 0.2 && t < 0.8) {
        fillEllipse(c, sx + 1.7, sy, thick * 0.25, thick * 0.25, PAL.flameWht);
      }
    }
    // 3 distinct claw slash streak lines
    drawQuadCurve(c, cx + 6, hipY - 20, cx + 20, hipY - 11, cx + 10, hipY + 3, 1.0, 0.5, PAL.flameWht);
    drawQuadCurve(c, cx + 4, hipY - 18, cx + 16, hipY - 10, cx + 8, hipY + 2, 0.9, 0.5, PAL.flameYel);
  } else if (slashFade) {
    // Lingering Metal Slug smoke & ember slash puffs
    fillEllipse(c, cx + 16, hipY - 15, 2.5, 2.5, PAL.smokeDark);
    fillEllipse(c, cx + 15.5, hipY - 15.5, 1.4, 1.4, PAL.smokeHi);
    fillEllipse(c, cx + 18, hipY - 7, 2.8, 2.8, PAL.flameOrg);
    fillEllipse(c, cx + 17.5, hipY - 7.5, 1.5, 1.5, PAL.flameYel);
    fillEllipse(c, cx + 13, hipY - 1, 2.2, 2.2, PAL.smokeDark);
  }

  // 10. FLOATING EMBER SPARKS / HIT STAR
  for (const sp of sparks) {
    if (sp.kind === 'hitstar') {
      drawThickLine(c, sp.x - 5, sp.y, sp.x + 5, sp.y, 0.8, PAL.flameOrg);
      drawThickLine(c, sp.x, sp.y - 5, sp.x, sp.y + 5, 0.8, PAL.flameOrg);
      drawThickLine(c, sp.x - 3, sp.y - 3, sp.x + 3, sp.y + 3, 0.6, PAL.flameYel);
      drawThickLine(c, sp.x - 3, sp.y + 3, sp.x + 3, sp.y - 3, 0.6, PAL.flameYel);
      fillEllipse(c, sp.x, sp.y, 2.0, 2.0, PAL.flameWht);
    } else if (sp.kind === 'smoke') {
      fillEllipse(c, sp.x, sp.y, 2.1, 2.1, PAL.smokeDark);
      setPx(c, sp.x - 1, sp.y - 1, PAL.smokeHi);
    } else {
      setPx(c, sp.x, sp.y, sp.hot ? PAL.flameWht : PAL.flameYel);
      setPx(c, sp.x, sp.y + 1, PAL.flameOrg);
    }
  }

  // 11. WHITE HIT-FLASH OVERRIDE (Classic SNK 1-frame impact silhouette blink!)
  if (whiteFlash) {
    for (let i = 0; i < c.data.length; i += 4) {
      if (c.data[i + 3] > 0) {
        const lum = c.data[i] + c.data[i + 1] + c.data[i + 2];
        const col = lum > 260 ? PAL.flashWht : PAL.flashYel;
        c.data[i] = col[0];
        c.data[i + 1] = col[1];
        c.data[i + 2] = col[2];
        c.data[i + 3] = 255;
      }
    }
  }

  // 12. CRISP 1PX METAL SLUG INK OUTLINE AROUND ENTIRE SILHOUETTE
  applyPixelOutline(c, PAL.outline);

  return c;
}

// ============================================================================
// 12 EXPRESSIVE ANIMATION FRAMES (4 IDLE, 4 ATTACK, 4 HURT)
// ============================================================================
const FRAMES = [
  // ROW 0: IDLE (4-frame bouncy Metal Slug fighting stance)
  [
    // Idle 0 — Balanced crouch
    {
      cx: 23, hipY: 34,
      backFootX: 16, backFootY: 44, frontFootX: 28, frontFootY: 44,
      backHandX: 14, backHandY: 28, frontHandX: 32, frontHandY: 27,
      tailCtrlX: 7, tailCtrlY: 34, tailTipX: 10, tailTipY: 21,
      flameLean: -1, flameBoost: 0,
      sparks: [{ x: 14, y: 12, hot: true }, { x: 35, y: 18, hot: false }],
    },
    // Idle 1 — Deep crouch squat (knees bent, flame dips & widens)
    {
      cx: 23, hipY: 36, headDy: 1,
      backFootX: 15, backFootY: 44, frontFootX: 29, frontFootY: 44,
      backHandX: 13, backHandY: 30, frontHandX: 31, frontHandY: 29,
      tailCtrlX: 6, tailCtrlY: 36, tailTipX: 9, tailTipY: 24,
      flameLean: 0.5, flameBoost: -1,
      sparks: [{ x: 12, y: 16, hot: false }, { x: 36, y: 14, hot: true }],
    },
    // Idle 2 — Energetic spring up (claws surge, flame hair spikes!)
    {
      cx: 24, hipY: 34, headDy: 0,
      backFootX: 17, backFootY: 45, frontFootX: 28, frontFootY: 44,
      backHandX: 15, backHandY: 27, frontHandX: 34, frontHandY: 26,
      tailCtrlX: 8, tailCtrlY: 32, tailTipX: 12, tailTipY: 20,
      flameLean: 1.5, flameBoost: 1.5,
      sparks: [{ x: 18, y: 7, hot: true }, { x: 34, y: 12, hot: true }, { x: 9, y: 15, hot: false }],
    },
    // Idle 3 — Settle bob
    {
      cx: 23, hipY: 33, headDy: 0,
      backFootX: 16, backFootY: 44, frontFootX: 29, frontFootY: 44,
      backHandX: 14, backHandY: 27, frontHandX: 33, frontHandY: 26,
      tailCtrlX: 7, tailCtrlY: 33, tailTipX: 10, tailTipY: 20,
      flameLean: -0.5, flameBoost: 1,
      sparks: [{ x: 26, y: 7, hot: true }, { x: 11, y: 19, hot: false }],
    },
  ],

  // ROW 1: ATTACK (Wind-Up -> Blazing Claw Smear -> Strike -> Recoil)
  [
    // Attack 0 — Coiled crouch wind-up (drawn back, fierce battle yell!)
    {
      cx: 19, hipY: 36, headDx: -2, headDy: 1,
      backFootX: 12, backFootY: 44, frontFootX: 25, frontFootY: 44,
      backHandX: 10, backHandY: 31, frontHandX: 25, frontHandY: 26,
      tailCtrlX: 5, tailCtrlY: 38, tailTipX: 7, tailTipY: 25,
      flameLean: -3.5, flameBoost: 2, expression: 'yell',
      sparks: [{ x: 28, y: 24, hot: true }, { x: 26, y: 29, hot: true }, { x: 11, y: 14, hot: false }],
    },
    // Attack 1 — EXPLOSIVE BLAZING CLAW SLASH SMEAR!
    {
      cx: 23, hipY: 34, headDx: 2, headDy: 0,
      backFootX: 13, backFootY: 44, frontFootX: 30, frontFootY: 45,
      backHandX: 13, backHandY: 26, frontHandX: 35, frontHandY: 26,
      tailCtrlX: 6, tailCtrlY: 32, tailTipX: 6, tailTipY: 21,
      flameLean: -3.5, flameBoost: 1.5, expression: 'yell',
      slashArc: true,
      sparks: [{ x: 42, y: 14, hot: true }, { x: 41, y: 31, hot: true }],
    },
    // Attack 2 — Follow-through lunging strike + smoking slash trail
    {
      cx: 26, hipY: 34, headDx: 2, headDy: 0,
      backFootX: 15, backFootY: 44, frontFootX: 34, frontFootY: 44,
      backHandX: 15, backHandY: 27, frontHandX: 36, frontHandY: 31,
      tailCtrlX: 8, tailCtrlY: 32, tailTipX: 8, tailTipY: 21,
      flameLean: -2, flameBoost: 1, expression: 'smirk',
      slashFade: true,
      sparks: [{ x: 41, y: 20, hot: true }, { x: 37, y: 35, hot: false }],
    },
    // Attack 3 — Snappy hop back into stance
    {
      cx: 23, hipY: 33, headDx: 0, headDy: 0,
      backFootX: 16, backFootY: 43, frontFootX: 29, frontFootY: 44,
      backHandX: 14, backHandY: 27, frontHandX: 32, frontHandY: 26,
      tailCtrlX: 7, tailCtrlY: 33, tailTipX: 10, tailTipY: 20,
      flameLean: 0, flameBoost: 1, expression: 'smirk',
      sparks: [{ x: 38, y: 24, kind: 'smoke' }, { x: 34, y: 17, hot: true }],
    },
  ],

  // ROW 2: HURT / HIT (White Impact Flash -> Knockback -> Stagger -> Recover)
  [
    // Hurt 0 — 1-Frame Blinding White Hit-Flash + Impact Starburst!
    {
      cx: 19, hipY: 33, headDx: -3, headDy: -1,
      backFootX: 13, backFootY: 43, frontFootX: 24, frontFootY: 42,
      backHandX: 11, backHandY: 24, frontHandX: 28, frontHandY: 22,
      tailCtrlX: 5, tailCtrlY: 32, tailTipX: 7, tailTipY: 19,
      flameLean: -4, flameBoost: 1, expression: 'wince',
      whiteFlash: true,
      sparks: [{ x: 31, y: 24, kind: 'hitstar' }],
    },
    // Hurt 1 — Cartoon Knockback Wince ('> <' eyes, sparks & smoke!)
    {
      cx: 18, hipY: 34, headDx: -3, headDy: 0,
      backFootX: 11, backFootY: 44, frontFootX: 23, frontFootY: 41,
      backHandX: 10, backHandY: 25, frontHandX: 27, frontHandY: 23,
      tailCtrlX: 4, tailCtrlY: 34, tailTipX: 6, tailTipY: 22,
      flameLean: -4.5, flameBoost: -1, expression: 'wince',
      sparks: [
        { x: 32, y: 22, kind: 'hitstar' },
        { x: 34, y: 16, kind: 'smoke' },
        { x: 29, y: 31, hot: true },
      ],
    },
    // Hurt 2 — Skidding stagger back on heels
    {
      cx: 20, hipY: 36, headDx: -2, headDy: 1,
      backFootX: 12, backFootY: 44, frontFootX: 26, frontFootY: 44,
      backHandX: 12, backHandY: 32, frontHandX: 29, frontHandY: 28,
      tailCtrlX: 5, tailCtrlY: 36, tailTipX: 8, tailTipY: 25,
      flameLean: -2.5, flameBoost: -1, expression: 'wince',
      sparks: [{ x: 26, y: 42, kind: 'smoke' }, { x: 14, y: 42, kind: 'smoke' }],
    },
    // Hurt 3 — Fierce recovery snap!
    {
      cx: 22, hipY: 34, headDx: 0, headDy: 0,
      backFootX: 15, backFootY: 44, frontFootX: 28, frontFootY: 44,
      backHandX: 13, backHandY: 28, frontHandX: 31, frontHandY: 27,
      tailCtrlX: 7, tailCtrlY: 34, tailTipX: 10, tailTipY: 21,
      flameLean: -1, flameBoost: 1, expression: 'yell',
      sparks: [{ x: 24, y: 9, hot: true }],
    },
  ],
];

// Minimal zero-dependency PNG encoder (RGBA, 8-bit, filter 0)
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, combined, crcBuf]);
}

function encodePng(w, h, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = w * 4;
  const raw = Buffer.alloc(h * (stride + 1));
  for (let y = 0; y < h; y += 1) {
    raw[y * (stride + 1)] = 0; // filter None
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(
      raw,
      y * (stride + 1) + 1
    );
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// Assemble 192x144 spritesheet (4 cols x 3 rows of 48x48)
const sheet = createCanvas(SHEET_W, SHEET_H);
for (let row = 0; row < ROWS; row += 1) {
  for (let col = 0; col < COLS; col += 1) {
    const frame = drawEmberImpFrame(FRAMES[row][col]);
    for (let y = 0; y < FRAME_H; y += 1) {
      for (let x = 0; x < FRAME_W; x += 1) {
        const sIdx = (y * FRAME_W + x) * 4;
        const a = frame.data[sIdx + 3];
        if (a === 0) continue;
        const dx = col * FRAME_W + x;
        const dy = row * FRAME_H + y;
        const dIdx = (dy * SHEET_W + dx) * 4;
        sheet.data[dIdx] = frame.data[sIdx];
        sheet.data[dIdx + 1] = frame.data[sIdx + 1];
        sheet.data[dIdx + 2] = frame.data[sIdx + 2];
        sheet.data[dIdx + 3] = a;
      }
    }
  }
}

const outPath = path.resolve('public/assets/sprites/fire_001_metalslug.png');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, encodePng(SHEET_W, SHEET_H, sheet.data));
console.log(`Generated ${outPath} (${SHEET_W}x${SHEET_H}, ${COLS}x${ROWS} frames of ${FRAME_W}x${FRAME_H})`);
