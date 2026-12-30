/**
 * Context pack (copy for any AI), AI requests and the pasted-answer import.
 * Registered on the shared router by routes.ts in the original order (Express matches in order).
 */
import type { ParsedBlock } from '../../../src/core/answerParser.ts';
import type { RouteContext } from './context.ts';
import type { Scope } from '../repo.ts';
import { KIND_LABEL, isRequestKind } from '../../../src/core/aiRequest.ts';
import { PACK_MARKER_RE, buildContextPack, withMarker } from '../../../src/core/contextPack.ts';
import { needsReview } from '../../../src/core/decisionGraph.ts';
import { RepoError, newId } from '../repo.ts';
import { enabledBuiltInSpecs } from '../../../src/core/specs.ts';
import { ledgerEntryFromUsage } from '../../../src/core/ledger.ts';
import { parseByHeadings } from '../../../src/core/answerParser.ts';
import { olderBlock } from '../kindsCompat.ts';
import { parseByStructure } from '../../../src/core/answerStructure.ts';
import { rawImportTitle } from '../../../src/core/importFlow.ts';
import { renderAiRequest } from '../aiRequests.ts';
import { toAiError } from '../../ai/errors.ts';
import { userOf as aiUserOf } from '../../ai/routes.ts';
import { LIMITS, importTextLimitMessage, thoughtsPerRequestMessage } from '../../../src/core/limits.ts';
import { SCOPE_LOST_FA, scopeLost, scopeSeeds } from '../../../src/core/packScope.ts';
import { labelOf } from '../../../src/core/nodeTree.ts';
import { listNames } from '../../../src/core/said.ts';

export function registerPacksRoutes(ctx: RouteContext): void {
  const { repo, ai, clock, on, scopeOf, body, wrap, wrapAsync } = ctx;
  const specList = (s: Scope) => [...repo.listSpecs(s), ...enabledBuiltInSpecs(repo.getWorkspace(s.userId, s.workspaceId))];
  on('POST /workspaces/:wid/packs', wrap((req, res) => {
    const s = scopeOf(req);
    const ws = repo.getWorkspace(s.userId, s.workspaceId)!;
    const b = body(req);
    const spec = typeof b.specId === 'string' ? specList(s).find((x) => x.id === b.specId) : undefined;
    if (b.specId && !spec) throw new RepoError('not_found', 'spec پیدا نشد.');
    const deliverable = spec && typeof b.deliverableId === 'string' ? spec.deliverables.find((d) => d.id === b.deliverableId) : undefined;
    const nodeId = typeof b.nodeId === 'string' && b.nodeId ? b.nodeId : undefined;
    if (nodeId && !repo.listNodes(s).some((n) => n.id === nodeId)) throw new RepoError('not_found', SCOPE_LOST_FA);
    const id = newId('pack');
    const objects = repo.engineObjects(s), relationships = repo.listRelationships(s), changes = repo.listChanges(s);
    const pack = buildContextPack({ packId: id, workspaceName: ws.name, nodes: repo.listNodes(s), objects, spec, deliverable, judgments: repo.listJudgments(s), targetNodeId: nodeId, relationships, now: clock(), reviews: new Set(needsReview(objects, relationships, changes).keys()), metrics: { metrics: repo.listMetrics(s), measurements: repo.listMeasurements(s), changes } });
    const title = deliverable ? `${spec!.title} ‹ ${deliverable.title}` : spec ? spec.title : `کل ${ws.name}`;
    const saved = repo.savePack(s, { title, specId: spec?.id, deliverableId: deliverable?.id, refs: pack.refs, tokens: pack.tokens }, id);
    res.json({ id: saved.id, title, createdAt: saved.createdAt, markdown: pack.markdown, tokens: pack.tokens, chars: pack.chars, counts: pack.counts });
  }));
  // «درخواست برای AI»: kind + one line (+ scope) → the assembled prompt. `record` stores the pack (lineage for the import of the answer); a preview does not
  on('POST /workspaces/:wid/ai-requests', wrap((req, res) => {
    const s = scopeOf(req);
    const ws = repo.getWorkspace(s.userId, s.workspaceId)!;
    const b = body(req);
    if (!isRequestKind(b.kind)) throw new RepoError('invalid', 'نوع کار نامعتبر است.');
    const request = typeof b.request === 'string' ? b.request.trim() : '';
    const record = b.record === true;
    if (b.thoughtIds !== undefined && (!Array.isArray(b.thoughtIds) || b.thoughtIds.some((id: unknown) => typeof id !== 'string'))) {
      throw new RepoError('invalid', 'فهرست فکرهای انتخاب‌شده معتبر نیست.');
    }
    const thoughtIds = Array.isArray(b.thoughtIds) ? [...new Set((b.thoughtIds as string[]).filter(Boolean))] : undefined;
    if (thoughtIds && thoughtIds.length > LIMITS.thoughtsPerRequest) throw new RepoError('invalid', thoughtsPerRequestMessage());
    // one record per copy: an id that already has one is an earlier copy, whose answer may still be on its way (§۱۳۴)
    const packId = typeof b.packId === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(b.packId) && !repo.getPack(s, b.packId) ? b.packId : newId('rq');
    const strings = (v: unknown): string[] | undefined => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && !!x.trim()))] : undefined);
    const withChildren = typeof b.withChildren === 'boolean' ? b.withChildren : undefined;
    const nodes = repo.listNodes(s);
    const scope = scopeSeeds(nodes, [...(strings(b.scopeNodeIds) ?? []), ...(typeof b.scopeNodeId === 'string' ? [b.scopeNodeId] : [])], withChildren ?? true);
    // a preview shows that nothing is left to read; a copy of it would be a request about nothing
    if (record && scopeLost(scope)) throw new RepoError('invalid', SCOPE_LOST_FA);
    const extraIds = strings(b.extraIds), excludeIds = strings(b.excludeIds), facets = strings(b.facets), only = b.only === true;
    const r = renderAiRequest(repo, s, {
      kind: b.kind, request, scopeNodeIds: [...scope.picked, ...scope.missing], withChildren,
      tokenBudget: typeof b.tokenBudget === 'number' ? b.tokenBudget : undefined, extraIds, excludeIds, only, packId, thoughtIds, facets,
    }, clock());
    // the line is optional (decisions §۲۴): without it the record is named by where it is about, like a saved pack is
    const where = scope.whole ? `کل ${ws.name}` : listNames(scope.picked.map((id) => labelOf(nodes, id, '')).filter(Boolean)).slice(0, 60);
    // what was asked, kept with the record so «درخواست دوباره» opens the same request (kind, line, sections), not an empty one
    // «درخواست دوباره» of an output: the answer is offered as an update of that output (only one of this space's own)
    const replaces = typeof b.replaces === 'string' && repo.getDeliverable(s, b.replaces) ? b.replaces : undefined;
    // the sections are the ones that were read
    const spec = { kind: b.kind, request, scopeNodeIds: scope.picked, withChildren, ...(facets?.length ? { facets } : {}), extraIds: extraIds ?? [], ...(excludeIds?.length ? { excludeIds } : {}), ...(only ? { only } : {}), ...(replaces ? { replaces } : {}) };
    const kept = record ? repo.recordCopy(s, { title: `${KIND_LABEL[b.kind]} — ${(request || where).slice(0, 60)}`, refs: r.refs, tokens: r.tokens, request: spec }, packId) : packId;
    res.json({ ...r, markdown: withMarker(r.markdown, packId, kept), packId: kept, recorded: record });
  }));
  on('GET /workspaces/:wid/packs', wrap((req, res) => { res.json({ packs: repo.listPacks(scopeOf(req)) }); }));
  on('GET /workspaces/:wid/packs/:id', wrap((req, res) => {
    const p = repo.getPack(scopeOf(req), req.params.id);
    if (!p) throw new RepoError('not_found', 'این درخواست پیدا نشد.');
    res.json({ pack: p });
  }));

  /** pasted answer → blocks: headings first (free, instant), the cheap decision layer only when there are none */
  on('POST /workspaces/:wid/imports/parse', wrapAsync(async (req, res) => {
    const s = scopeOf(req);
    const text = String(body(req).text ?? '').trim();
    if (!text) throw new RepoError('invalid', 'متنی برای وارد کردن چسبانده نشده است.');
    if (text.length > LIMITS.importTextChars) throw new RepoError('invalid', importTextLimitMessage());
    // the mark in the text names the exact copy, so it wins; her own pick is for a text whose mark is lost or names no record here
    const marked = text.match(PACK_MARKER_RE)?.[1], picked = typeof body(req).packId === 'string' ? String(body(req).packId) : '';
    const pack = (marked ? repo.getPack(s, marked) : undefined) ?? (picked ? repo.getPack(s, picked) : undefined);
    let blocks: ParsedBlock[] | null = parseByHeadings(text);
    let method: 'headings' | 'structure' | 'ai' | 'raw' = 'headings';
    let warning: string | undefined;
    // no Mabda headings: the answer's own shape (its headings, paragraphs, lists, tables), cut by rules — free, instant, no model
    if (!blocks) { blocks = parseByStructure(text); if (blocks) method = 'structure'; }
    if (!blocks) {
      try {
        const ctl = new AbortController();
        res.on('close', () => { if (!res.writableEnded) ctl.abort('client'); });
        const r = await ai.parseExternal(aiUserOf(req), text, ctl.signal);
        blocks = r.blocks;
        method = 'ai';
        repo.addLedger(s, ledgerEntryFromUsage({ workspaceId: s.workspaceId, action: 'تقسیم پاسخ بیرونی به بلوک', mode: 'import_parse', usage: r.usage, id: newId('led') }));
        if (r.truncated) warning = 'متن بلند بود؛ فقط اولش تقسیم شد.';
      } catch (e) {
        // no headings and no AI: keep the text as ONE block — never invent a structure
        blocks = [{ id: 'r1', kind: 'paragraph', title: rawImportTitle(text), markdown: text, method: 'raw' }];
        method = 'raw';
        const err = toAiError(e);
        // no model in this copy (the decision layer is off or has no key) is not a failure to report: the text simply had no parts
        // to cut by rules. Only a real failure of a configured layer says so (and «بعداً دوباره» is true only then)
        // a plain text that came as one item needs no words either: the review shows one item, with «هر خط جدا» beside it (§۹۸)
        warning = err.kind === 'disabled'
          ? undefined
          : `سرتیتر قابل‌تشخیص نبود و تقسیم هوشمند هم انجام نشد (${err.message}). متن یک‌جا آمد.`;
      }
    }
    if (res.locals.olderKinds) blocks = blocks.map(olderBlock); // an open tab of an older build has no row for the two newer kinds
    res.json({ blocks, method, warning, packId: pack?.id ?? null, ...(marked && !pack ? { packUnknown: true } : {}), packTitle: pack?.title ?? null, packSpecId: pack?.specId ?? null, packDeliverableId: pack?.deliverableId ?? null, packReplaces: pack?.request?.replaces ?? null, usedContext: pack?.refs ?? [], state: () => ({ ledger: repo.listLedger(s) }) });
  }));
}
