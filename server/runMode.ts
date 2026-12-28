/**
 * Development is asked for by name (`bun run dev`); every other value of NODE_ENV, and none at all, is the server people use: sign-in is
 * required, the built files are served, backups run. So a forgotten setting lands on the safe side.
 */
import fs from 'node:fs';
import path from 'node:path';

export const isDevelopment = (env: NodeJS.ProcessEnv = process.env): boolean => env.NODE_ENV === 'development';

/** what is wrong with the built files, or null; asked before the database is opened */
export function missingBuild(distPath: string): string | null {
  return fs.existsSync(path.join(distPath, 'index.html')) ? null
    : `The built files are missing (${distPath}/index.html). Run \`bun run build\` before \`bun run start\`, or \`bun run dev\` to work on the code.`;
}
