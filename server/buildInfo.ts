/** The build that runs now, for the owner: written beside the built files by vite.config.ts. In development there is none. */
import fs from 'node:fs';
import path from 'node:path';

/** a dot-file, so the static server never hands it to visitors */
export const BUILD_FILE = '.build.json';
export interface BuildInfo { commit?: string; builtAt?: string }

export function readBuildInfo(distPath: string): BuildInfo {
  try {
    const b = JSON.parse(fs.readFileSync(path.join(distPath, BUILD_FILE), 'utf8')) as Record<string, unknown>;
    return {
      ...(typeof b.commit === 'string' && /^[0-9a-f]{7,40}$/.test(b.commit) ? { commit: b.commit } : {}),
      ...(typeof b.builtAt === 'string' && !Number.isNaN(Date.parse(b.builtAt)) ? { builtAt: b.builtAt } : {}),
    };
  } catch { return {}; }
}
