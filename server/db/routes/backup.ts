/**
 * A workspace's own backup file and its restore (server/db/workspaceBackup.ts).
 * Registered last on the shared router by routes.ts (new paths; the earlier order is unchanged).
 */
import { tehranDay } from '../../../src/core/tehranDate.ts';
import express from 'express';
import type { Response } from 'express';
import type { RouteContext } from './context.ts';
import { exportWorkspace, restoreWorkspace } from '../workspaceBackup.ts';

/**
 * The file's name says whose space it is, in her words: «مبدأ-زندگی من-2026-11-30.json» (RFC 6266/5987 `filename*`, which every
 * current browser reads), with a plain-letters name for an old one. A Persian name used to become «mabda-----2026-11-30.json».
 */
export function backupDisposition(name: string, slug: string | undefined, day: string): string {
  const clean = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  const full = `مبدأ-${clean(name) || 'فضا'}-${day}.json`;
  const ascii = `mabda-${(slug ?? '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'space'}-${day}.json`;
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(full)}`;
}

export function registerBackupRoutes(ctx: RouteContext): void {
  const { repo, clock, on, scopeOf, body, wrap, userOf } = ctx;
  on('GET /workspaces/:wid/backup', wrap((req, res) => {
    const s = scopeOf(req);
    const b = exportWorkspace(repo, s, clock());
    res.setHeader('Content-Disposition', backupDisposition(b.workspace.name, b.workspace.slug, tehranDay(b.exportedAt)));
    res.setHeader('Cache-Control', 'no-store');
    (res as unknown as Response).json(b); // a file she keeps, not an answer the page reads
  }));
  // a backup with files can be larger than an ordinary request (server/app.ts lets this path through its 10 MB parser)
  on('POST /backup/restore', express.json({ limit: '60mb' }), wrap((req, res) => {
    const workspace = restoreWorkspace(repo, userOf(req), body(req).backup, clock());
    res.json({ workspace, workspaces: repo.listWorkspaces(userOf(req)) });
  }));
}
