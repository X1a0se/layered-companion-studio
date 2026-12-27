// Prepares clean Android assets in dist/ (NO bundled Flandre model assets, honoring MODEL_LICENSE.md)
// and generates high-DPI Android adaptive launcher icons from the geometric electron/icon.png only.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';

const root = process.cwd();
const distDir = join(root, 'dist');
const distModelsDir = join(distDir, 'models');

function prepareCleanModelsDir() {
  // Never bundle models/flandre assets into APK (MODEL_LICENSE.md prohibits redistribution).
  rmSync(distModelsDir, { recursive: true, force: true });
  mkdirSync(distModelsDir, { recursive: true });
  writeFileSync(join(distModelsDir, 'index.json'), JSON.stringify([]), 'utf8');

  // Remove any previously bundled background image if present
  rmSync(join(distDir, 'backgrounds', 'flandre-room.jpg'), { force: true });
  console.log('[android-assets] Prepared clean dist/models/index.json (no bundled model assets).');
}

function resizeCropPng(src, cropX, cropY, cropW, cropH, outW, outH, circular = false, padRatio = 0) {
  const dst = new PNG({ width: outW, height: outH });
  const cx = outW / 2;
  const cy = outH / 2;
  const rad = Math.min(cx, cy) * (1 - padRatio);
  const innerW = outW * (1 - padRatio * 2);
  const innerH = outH * (1 - padRatio * 2);
  const offX = outW * padRatio;
  const offY = outH * padRatio;

  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const dstIdx = (y * outW + x) * 4;
      if (!circular && padRatio === 0) {
        dst.data[dstIdx] = 28;
        dst.data[dstIdx + 1] = 20;
        dst.data[dstIdx + 2] = 36;
        dst.data[dstIdx + 3] = 255;
      }

      const ux = (x + 0.5 - offX) / innerW;
      const uy = (y + 0.5 - offY) / innerH;
      if (ux < 0 || ux > 1 || uy < 0 || uy > 1) continue;

      const sy = cropY + uy * cropH;
      const sx = cropX + ux * cropW;
      const y0 = Math.max(0, Math.min(src.height - 1, Math.floor(sy)));
      const y1 = Math.max(0, Math.min(src.height - 1, y0 + 1));
      const x0 = Math.max(0, Math.min(src.width - 1, Math.floor(sx)));
      const x1 = Math.max(0, Math.min(src.width - 1, x0 + 1));
      const fx = sx - x0;
      const fy = sy - y0;

      const idx00 = (y0 * src.width + x0) * 4;
      const idx10 = (y0 * src.width + x1) * 4;
      const idx01 = (y1 * src.width + x0) * 4;
      const idx11 = (y1 * src.width + x1) * 4;

      const rgba = [0, 0, 0, 0];
      for (let c = 0; c < 4; c++) {
        const top = src.data[idx00 + c] * (1 - fx) + src.data[idx10 + c] * fx;
        const bot = src.data[idx01 + c] * (1 - fx) + src.data[idx11 + c] * fx;
        rgba[c] = top * (1 - fy) + bot * fy;
      }

      const a = rgba[3] / 255;
      if (!circular && padRatio === 0) {
        dst.data[dstIdx] = Math.round(rgba[0] * a + 28 * (1 - a));
        dst.data[dstIdx + 1] = Math.round(rgba[1] * a + 20 * (1 - a));
        dst.data[dstIdx + 2] = Math.round(rgba[2] * a + 36 * (1 - a));
        dst.data[dstIdx + 3] = 255;
      } else {
        dst.data[dstIdx] = Math.round(rgba[0]);
        dst.data[dstIdx + 1] = Math.round(rgba[1]);
        dst.data[dstIdx + 2] = Math.round(rgba[2]);
        dst.data[dstIdx + 3] = Math.round(rgba[3]);
      }

      if (circular) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d > rad) {
          dst.data[dstIdx + 3] = 0;
        } else if (d > rad - 1.5) {
          dst.data[dstIdx + 3] = Math.round(dst.data[dstIdx + 3] * ((rad - d) / 1.5));
        }
      }
    }
  }
  return dst;
}

function generateAndroidIcons() {
  const androidRes = join(root, 'android', 'app', 'src', 'main', 'res');
  if (!existsSync(androidRes)) {
    console.log('[android-assets] android/app/src/main/res not yet present, skipping icon generation.');
    return;
  }

  // Strictly use the geometric crystal app icon (never Flandre model artwork).
  const iconPath = join(root, 'electron', 'icon.png');
  if (!existsSync(iconPath)) {
    console.log('[android-assets] electron/icon.png not found, skipping icon generation.');
    return;
  }
  const srcPng = PNG.sync.read(readFileSync(iconPath));

  const densities = [
    { dir: 'mipmap-mdpi', icon: 48, fg: 108 },
    { dir: 'mipmap-hdpi', icon: 72, fg: 162 },
    { dir: 'mipmap-xhdpi', icon: 96, fg: 216 },
    { dir: 'mipmap-xxhdpi', icon: 144, fg: 324 },
    { dir: 'mipmap-xxxhdpi', icon: 192, fg: 432 },
  ];

  for (const d of densities) {
    const dirPath = join(androidRes, d.dir);
    mkdirSync(dirPath, { recursive: true });
    const sq = resizeCropPng(srcPng, 0, 0, srcPng.width, srcPng.height, d.icon, d.icon, false, 0.1);
    const rd = resizeCropPng(srcPng, 0, 0, srcPng.width, srcPng.height, d.icon, d.icon, true, 0.08);
    const fg = resizeCropPng(srcPng, 0, 0, srcPng.width, srcPng.height, d.fg, d.fg, true, 0.22);
    writeFileSync(join(dirPath, 'ic_launcher.png'), PNG.sync.write(sq));
    writeFileSync(join(dirPath, 'ic_launcher_round.png'), PNG.sync.write(rd));
    writeFileSync(join(dirPath, 'ic_launcher_foreground.png'), PNG.sync.write(fg));
  }

  const valuesDir = join(androidRes, 'values');
  mkdirSync(valuesDir, { recursive: true });
  writeFileSync(
    join(valuesDir, 'ic_launcher_background.xml'),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#1C1424</color>\n</resources>\n`,
    'utf8',
  );
  console.log('[android-assets] Generated Android launcher icons from electron/icon.png.');
}

prepareCleanModelsDir();
generateAndroidIcons();
