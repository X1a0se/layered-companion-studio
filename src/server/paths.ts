// Dual-root path abstraction separating read-only application assets from the
// portable read-write user data directory placed alongside the executable.
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface StudioPaths {
  /** Read-only application root (dist/ assets). In dev mode this equals dataRoot. */
  appRoot: string;
  /** Read-only extra resources root (docs/, characters/templates/, seed/). In dev mode this equals dataRoot. */
  resourcesRoot: string;
  /** Read-write portable user data directory (models/, characters/, memory/, config/). */
  dataRoot: string;
}

/** Creates a single-root StudioPaths for dev mode, Vite plugins, and unit tests. */
export function devStudioPaths(root: string): StudioPaths {
  return { appRoot: root, resourcesRoot: root, dataRoot: root };
}

/** Normalizes either a plain root string or a StudioPaths object into StudioPaths. */
export function normalizeStudioPaths(rootOrPaths: string | StudioPaths): StudioPaths {
  return typeof rootOrPaths === 'string' ? devStudioPaths(rootOrPaths) : rootOrPaths;
}

/**
 * Resolves StudioPaths for Electron or standalone Node execution.
 * In packaged Electron apps, user data sits next to `execPath` so users can
 * inspect/import models, back up memory, and upgrade the app without data loss.
 */
export function resolvePortablePaths(opts: {
  isPackaged: boolean;
  appPath: string;
  resourcesPath?: string;
  execPath?: string;
}): StudioPaths {
  if (!opts.isPackaged) {
    return devStudioPaths(opts.appPath);
  }
  const execDir = dirname(opts.execPath ?? process.execPath);
  const procResources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  return {
    appRoot: opts.appPath,
    resourcesRoot: opts.resourcesPath ?? procResources ?? opts.appPath,
    dataRoot: execDir,
  };
}

function copyDirNonDestructive(srcDir: string, dstDir: string): void {
  if (!existsSync(srcDir)) return;
  mkdirSync(dstDir, { recursive: true });
  for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
    const src = join(srcDir, entry.name);
    const dst = join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyDirNonDestructive(src, dst);
    } else if (!existsSync(dst)) {
      copyFileSync(src, dst);
    }
  }
}

/**
 * Ensures portable user-data directories exist and seeds default character files
 * only when missing, so upgrading the application never overwrites user edits.
 */
export function ensurePortableDataLayout(paths: StudioPaths): void {
  for (const rel of ['models', 'characters', 'memory', 'memory/shared', 'memory/characters', 'config']) {
    mkdirSync(join(paths.dataRoot, rel), { recursive: true });
  }
  if (paths.resourcesRoot !== paths.dataRoot) {
    const seedChars = join(paths.resourcesRoot, 'seed', 'characters');
    if (existsSync(seedChars)) {
      copyDirNonDestructive(seedChars, join(paths.dataRoot, 'characters'));
    }
  }
}
