/**
 * File upload, quota, text and delete.
 * Registered on the shared router by routes.ts in the original order (Express matches in order).
 */
import multer from 'multer';
import type { RouteContext } from './context.ts';
import { MAX_FILE_BYTES } from '../../files/extract.ts';
import { RepoError } from '../repo.ts';
import { userOf as aiUserOf } from '../../ai/routes.ts';

export function registerFilesRoutes(ctx: RouteContext): void {
  const { repo, files, router, scopeOf, body, wrap, wrapAsync, userOf } = ctx;
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE_BYTES, files: 1 } });
  router.get('/workspaces/:wid/files/quota', wrap((req, res) => { res.json(files.quota(scopeOf(req))); }));
  router.post('/workspaces/:wid/files', upload.single('file'), wrapAsync(async (req, res, store) => {
    const s = scopeOf(req);
    if (!req.file) throw new RepoError('invalid', 'فایلی ارسال نشده است.');
    // browsers send the name as latin1 bytes inside multipart; restore UTF-8 names (Persian file names)
    const name = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    const nodeId = typeof req.body?.nodeId === 'string' && req.body.nodeId ? req.body.nodeId : undefined;
    res.json(await files.upload(s, { name, mime: req.file.mimetype, buffer: req.file.buffer, nodeId }, store));
  }));
  // the whole text of one kept file, only when she opens it: the list never carries it
  router.get('/workspaces/:wid/files/:id/text', wrap((req, res) => {
    const text = repo.getFileText(scopeOf(req), req.params.id);
    if (text === undefined) throw new RepoError('not_found', 'متن این فایل پیدا نشد.');
    res.json({ text });
  }));
  router.post('/workspaces/:wid/files/:id/process', wrapAsync(async (req, res, store) => {
    const s = scopeOf(req);
    const r = await files.process(s, req.params.id, aiUserOf(req), store);
    res.json({ ...r, workspace: repo.getWorkspace(s.userId, s.workspaceId), quota: files.quota(s) });
  }));
  router.post('/workspaces/:wid/files/:id/move', wrap((req, res) => {
    const nodeId = body(req).nodeId;
    if (typeof nodeId !== 'string' || !nodeId) throw new RepoError('invalid', 'بخش مقصد را انتخاب کن.');
    res.json({ file: repo.moveFile(scopeOf(req), req.params.id, nodeId) });
  }));
  router.delete('/workspaces/:wid/files/:id', wrap((req, res) => { repo.deleteFile(scopeOf(req), req.params.id); res.json({ ok: true }); }));
}
