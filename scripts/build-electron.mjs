import { build } from 'esbuild';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';

const root = process.cwd();
const outDir = join(root, 'dist-electron');
mkdirSync(outDir, { recursive: true });

// Generate a clean crimson-and-gold crystal diamond icon if none exists yet.
const iconPath = join(root, 'electron', 'icon.png');
if (!existsSync(iconPath)) {
  const size = 256;
  const png = new PNG({ width: size, height: size });
  const cx = size / 2;
  const cy = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const dx = (x - cx) / cx;
      const dy = (y - cy) / cy;
      const r2 = dx * dx + dy * dy;
      if (r2 > 0.92 * 0.92) {
        png.data[idx + 3] = 0;
        continue;
      }
      // Dark rounded badge background
      let r = 24;
      let g = 18;
      let b = 30;
      const d = Math.abs(dx) + Math.abs(dy);
      if (r2 > 0.80 * 0.80) {
        // Golden rim
        r = 235;
        g = 190;
        b = 102;
      } else if (d < 0.62) {
        // Crimson crystal diamond
        const t = d / 0.62;
        r = Math.round(255 - 55 * t);
        g = Math.round(70 + 15 * (1 - t));
        b = Math.round(105 + 35 * (1 - t));
        if (dx < 0 && dy < 0 && d < 0.42) {
          r = Math.min(255, r + 32);
          g = Math.min(255, g + 42);
          b = Math.min(255, b + 48);
        }
      }
      png.data[idx] = r;
      png.data[idx + 1] = g;
      png.data[idx + 2] = b;
      png.data[idx + 3] = 255;
    }
  }
  writeFileSync(iconPath, PNG.sync.write(png));
  console.log('[build-electron] generated electron/icon.png');
}

const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: false,
  logLevel: 'info',
  external: ['electron', 'msedge-tts', 'mpg123-decoder', 'pngjs', 'fflate'],
};

await build({
  ...common,
  entryPoints: [join(root, 'electron', 'main.ts')],
  outfile: join(outDir, 'main.cjs'),
});

await build({
  ...common,
  entryPoints: [join(root, 'electron', 'preload.ts')],
  outfile: join(outDir, 'preload.cjs'),
});

console.log('[build-electron] done');
