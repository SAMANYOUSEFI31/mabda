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
    : `سرور بالا نیامد: فایل‌های ساخته‌شدهٔ برنامه نیستند (${distPath}/index.html). اول bun run build را اجرا کن، بعد bun run start. برای کار روی کد: bun run dev`;
}
