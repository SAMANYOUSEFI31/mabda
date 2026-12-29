/**
 * Section templates and grey samples (invisible to every AI path and engine). A space's starting tree and its examples are made with
 * the space (server/db/repo/workspaces.ts, src/core/spaceTemplates.ts).
 * Registered on the shared router by routes.ts in the original order (Express matches in order).
 */
import type { NodeTemplate } from '../../../src/core/templates.ts';
import type { RouteContext } from './context.ts';
import type { WorkstreamSpec } from '../../../src/types/index.ts';
import { RepoError, newId } from '../repo.ts';
import { nodeTemplateOf, nodeTemplateToStart, workstreamTemplateOf } from '../../../src/core/templates.ts';
import { planNodes } from '../../../src/core/startTemplate.ts';
import type { StartTemplate } from '../../../src/core/startTemplate.ts';
import { ALL_START_TEMPLATES, asSection } from '../../../src/core/spaceTemplates.ts';
import { BLANK_START } from '../../../src/core/specs.ts';
import type { Scope } from '../repo.ts';

export function registerStartersRoutes(ctx: RouteContext): void {
  const { repo, router, scopeOf, body, wrap, userOf } = ctx;
  /** remove the examples (all, or only those of some nodes) */
  router.post('/workspaces/:wid/samples/delete', wrap((req, res) => {
    const s = scopeOf(req);
    const ids = Array.isArray(body(req).nodeIds) ? (body(req).nodeIds as unknown[]).map(String) : undefined;
    res.json({ removed: repo.deleteSamples(s, ids), state: () => ({ samples: repo.listSampleObjects(s) }) });
  }));
  router.get('/templates', wrap((req, res) => { res.json({ templates: repo.listTemplates(userOf(req)) }); }));
  router.delete('/templates/:id', wrap((req, res) => { const template = repo.listTemplates(userOf(req)).find((t) => t.id === req.params.id); repo.deleteTemplate(userOf(req), req.params.id); res.json({ ok: true, template }); }));
  router.post('/workspaces/:wid/templates/restore', wrap((req, res) => { const s = scopeOf(req); const t = body(req).template as { id: string; kind: 'node' | 'workstream'; name: string; payload: unknown; createdAt: string }; if (!t?.id) throw new RepoError('invalid', 'قالب نامعتبر است.'); repo.saveTemplate(s, t.kind, t.name, t.payload, t.createdAt, t.id); res.json({ templates: repo.listTemplates(userOf(req)) }); }));
  /** save a node (with its sub-tree and knowledge) or a custom workstream as the user's own template */
  router.post('/workspaces/:wid/templates', wrap((req, res) => {
    const s = scopeOf(req);
    const b = body(req);
    if (b.kind === 'node') {
      const t = nodeTemplateOf(String(b.sourceId ?? ''), repo.listNodes(s), repo.listObjects(s));
      if (!t) throw new RepoError('not_found', 'بخش پیدا نشد.');
      res.json({ id: repo.saveTemplate(s, 'node', String(b.name ?? t.root.label), t) });
    } else if (b.kind === 'workstream') {
      const spec = repo.listSpecs(s).find((x) => x.id === b.sourceId);
      if (!spec) throw new RepoError('not_found', 'فقط جریان کار خودت را می‌شود قالب کرد.');
      res.json({ id: repo.saveTemplate(s, 'workstream', String(b.name ?? spec.title), workstreamTemplateOf(spec)) });
    } else throw new RepoError('invalid', 'نوع قالب نامعتبر است.');
  }));
  /** bring a template in: a node template → child nodes + grey examples under `parentId`; a workstream template → a custom workstream */
  router.post('/workspaces/:wid/templates/:id/apply', wrap((req, res) => {
    const s = scopeOf(req);
    const t = repo.listTemplates(userOf(req)).find((x) => x.id === req.params.id);
    if (!t) throw new RepoError('not_found', 'قالب پیدا نشد.');
    if (t.kind === 'workstream') {
      const spec = { ...(t.payload as Omit<WorkstreamSpec, 'id'>), id: newId('spec') } as WorkstreamSpec;
      res.json({ spec: repo.saveSpec(s, spec) });
      return;
    }
    // the saved node is read as a start template (one data format): its nodes are planned, then created under the chosen place
    res.json(bring(s, nodeTemplateToStart(t.payload as NodeTemplate, t.id), placeOf(s, body(req).parentId), true));
  }));
  /**
   * bring a READY template (one a space can start from, src/core/spaceTemplates.ts) into a space that already has its tree: a
   * shop branch into a personal space, a health record into a family one. It comes in as ONE section (`asSection`), with its
   * grey examples only when she asks for them. «بدون قالب» is not a template to bring.
   */
  router.post('/workspaces/:wid/start-templates/:id/apply', wrap((req, res) => {
    const s = scopeOf(req);
    const t = ALL_START_TEMPLATES.find((x) => x.id === req.params.id && x.id !== BLANK_START.id);
    if (!t) throw new RepoError('not_found', 'قالب پیدا نشد.');
    res.json(bring(s, asSection(t), placeOf(s, body(req).parentId), body(req).withSamples === true));
  }));
  /** where a template goes: under a section of this space she picked, or a new top section (no id, or one that is gone) */
  const placeOf = (s: Scope, raw: unknown): string | undefined => (typeof raw === 'string' && raw && repo.listNodes(s).some((n) => n.id === raw) ? raw : undefined);
  const bring = (s: Scope, tpl: StartTemplate, parentId: string | undefined, withSamples: boolean) => {
    const plan = planNodes(tpl, repo.listNodes(s), parentId, (k) => k);
    const made = new Map<string, string>(); // template key → the node id that was really created
    for (const n of plan) {
      const node = repo.createNode(s, { parentId: (n.parentId && made.get(n.parentId)) || parentId, label: n.label, description: n.description });
      made.set(n.key, node.id);
    }
    let added = 0;
    if (withSamples) for (const o of tpl.samples) { const nid = made.get(o.node); if (nid && repo.createSample(s, { type: o.type, title: o.title, content: o.content, nodeId: nid, facets: o.facets, slotKey: o.slotKey })) added++; }
    return { added, rootId: made.get(tpl.nodes[0].key), state: () => ({ nodes: repo.listNodes(s), samples: repo.listSampleObjects(s) }) };
  };
}
