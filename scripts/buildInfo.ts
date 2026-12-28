/**
 * Which commit a build was made from, asked while building (vite.config.ts) and written beside the built files for the server to read
 * (server/buildInfo.ts). No git program is needed, only its files: the Docker image has none. When it cannot be known it is left out;
 * the page then says so instead of showing a guess.
 */
import fs from 'node:fs';
import path from 'node:path';

const SHA = /^[0-9a-f]{40}$/;
const read = (f: string): string => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };

export function commitOf(root: string, env: Record<string, string | undefined> = process.env): string | undefined {
  const given = env.MABDA_COMMIT?.trim().toLowerCase() ?? '';
  if (/^[0-9a-f]{7,40}$/.test(given)) return given;
  const git = path.join(root, '.git');
  const head = read(path.join(git, 'HEAD'));
  if (SHA.test(head)) return head;
  const ref = /^ref: (refs\/[\w./-]+)$/.exec(head)?.[1];
  if (!ref) return undefined;
  const loose = read(path.join(git, ref));
  if (SHA.test(loose)) return loose;
  const packed = read(path.join(git, 'packed-refs')).split('\n').find((l) => l.endsWith(` ${ref}`))?.split(' ')[0] ?? '';
  return SHA.test(packed) ? packed : undefined;
}
