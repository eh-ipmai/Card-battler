#!/usr/bin/env node
/**
 * Optimizes Tide-Crab-tier .jpg assets in public/assets/ for fast browser & iPad loading.
 * - Cards & mage portraits: resized to max 512x512 (never upscaled), stripped metadata, progressive JPEG q86.
 * - Arena background: preserves full resolution, stripped metadata, progressive JPEG q85.
 *
 * Uses ImageMagick (`magick` or `convert`). Safe to re-run; only replaces a file when smaller.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

function findImageMagick() {
  for (const bin of ['magick', 'convert']) {
    try {
      execFileSync(bin, ['-version'], { stdio: 'ignore' });
      return bin;
    } catch {
      // try next
    }
  }
  return null;
}

function optimizeFile(bin, filePath, { maxDim, quality }) {
  const before = fs.statSync(filePath).size;
  const tmpPath = path.join(
    os.tmpdir(),
    `cb-opt-${process.pid}-${path.basename(filePath)}`
  );
  const args = [filePath];
  if (maxDim) {
    args.push('-resize', `${maxDim}x${maxDim}>`);
  }
  args.push(
    '-strip',
    '-interlace',
    'Plane',
    '-sampling-factor',
    '4:2:0',
    '-quality',
    String(quality),
    tmpPath
  );
  try {
    execFileSync(bin, args, { stdio: 'pipe' });
    const after = fs.statSync(tmpPath).size;
    if (after > 0 && after < before) {
      fs.copyFileSync(tmpPath, filePath);
      return { before, after, changed: true };
    }
    return { before, after: before, changed: false };
  } finally {
    if (fs.existsSync(tmpPath)) {
      fs.unlinkSync(tmpPath);
    }
  }
}

const bin = findImageMagick();
if (!bin) {
  console.error('ImageMagick (`magick` or `convert`) not found on PATH.');
  process.exit(1);
}

const targets = [];
for (const sub of ['cards', 'mages']) {
  const dir = path.join(ROOT, 'public', 'assets', sub);
  if (!fs.existsSync(dir)) continue;
  for (const name of fs.readdirSync(dir)) {
    if (name.endsWith('.jpg') || name.endsWith('.jpeg')) {
      targets.push({
        filePath: path.join(dir, name),
        maxDim: 512,
        quality: 86,
      });
    }
  }
}

const arenaBg = path.join(ROOT, 'public', 'assets', 'arena_bg.jpg');
if (fs.existsSync(arenaBg)) {
  targets.push({ filePath: arenaBg, maxDim: null, quality: 85 });
}

let totalBefore = 0;
let totalAfter = 0;
let optimizedCount = 0;

for (const t of targets) {
  const res = optimizeFile(bin, t.filePath, t);
  totalBefore += res.before;
  totalAfter += res.after;
  if (res.changed) optimizedCount++;
}

const mb = (bytes) => (bytes / (1024 * 1024)).toFixed(2);
console.log(
  `Optimized ${optimizedCount}/${targets.length} JPG assets: ${mb(totalBefore)} MB -> ${mb(totalAfter)} MB (saved ${mb(totalBefore - totalAfter)} MB)`
);
