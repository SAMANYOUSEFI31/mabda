import crypto from 'node:crypto';
import type { SqlDatabase } from './sql/types.ts';

/**
 * Items whose effect still points at a section that was removed (decisions §۱۹۵). Between migration 45 and this one a removal moved an
 * item and left its effect behind, so it applied nowhere and nothing said so. Each recorded removal is gone through again, oldest first,
 * by the rule of today: the effect goes where the content went; where nothing was moved, or the record was cleared, it only leaves the
 * section that is gone. What was archived with its section keeps its own as history, and gets one that stands on the way back
 * (objectRow.ts); one already brought back applies in the section it is in now.
 *
 * Nothing is lost by it: no text is touched, the sections it pointed at stay in a Change of the item, and a removal that can still be
 * brought back learns what was changed, so its «برگرداندن» returns this too.
 *
 * Self-contained on purpose (a later edit of src/core must not change what an old database becomes). Used by migration 46, and by every
 * restore of data written before it. Idempotent: a second run finds nothing.
 */
export const EFFECT_FOLLOWS_AT = 46;

interface Item { id: string; user_id: string; workspace_id: string; node_id: string; status: string; version: number; effect_nodes: string }
interface Batch { id: string; payload: string; undone_at: string | null }
interface Removal { mode?: 'move' | 'archive'; target?: string; nodes?: Array<{ id: string }>; archived?: Record<string, string>; effect?: Record<string, { was: string[]; now: string[] }> }

const list = (v: string): string[] => { try { const x = JSON.parse(v) as unknown; return Array.isArray(x) ? x.filter((i): i is string => typeof i === 'string') : []; } catch { return []; } };
const REASON = 'بخشی که این مورد در آن اثر داشت پیش از این حذف شده بود و اثرش جا مانده بود؛ درست شد.';

export function moveDeadEffects(db: SqlDatabase, scope?: { userId: string; workspaceId: string }): number {
  const items = db.prepare(`SELECT id, user_id, workspace_id, node_id, status, version, effect_nodes FROM context_objects WHERE effect_nodes IS NOT NULL${scope ? ' AND user_id = ? AND workspace_id = ?' : ''} ORDER BY id`).all(...(scope ? [scope.userId, scope.workspaceId] : [])) as Item[];
  const spaces = new Map<string, Item[]>();
  for (const o of items) { const k = JSON.stringify([o.user_id, o.workspace_id]); spaces.set(k, [...(spaces.get(k) ?? []), o]); }
  let moved = 0;
  for (const [key, own] of spaces) {
    const [userId, workspaceId] = JSON.parse(key) as [string, string];
    const live = new Set((db.prepare('SELECT id FROM tree_nodes WHERE user_id = ? AND workspace_id = ?').all(userId, workspaceId) as Array<{ id: string }>).map((n) => n.id));
    const dead = own.map((o) => ({ o, was: list(o.effect_nodes), now: list(o.effect_nodes) })).filter((x) => x.was.some((p) => !live.has(p)));
    if (!dead.length) continue;
    const past = (o: Item) => o.status === 'Archived' || o.status === 'Superseded';
    const batches = db.prepare("SELECT id, payload, undone_at FROM removal_batches WHERE user_id = ? AND workspace_id = ? AND kind = 'node' ORDER BY created_at, id").all(userId, workspaceId) as Batch[];
    for (const b of batches) {
      if (b.undone_at && !b.undone_at.startsWith('dismissed:')) continue; // brought back: its sections stand again
      let r: Removal;
      try { r = JSON.parse(b.payload) as Removal; } catch { continue; }
      const gone = new Set((r.nodes ?? []).map((n) => n.id).filter((id) => !live.has(id)));
      const effect: NonNullable<Removal['effect']> = {};
      for (const x of dead) {
        if (!x.now.some((p) => gone.has(p)) || (r.mode !== 'move' && past(x.o) && gone.has(x.o.node_id))) continue;
        const to = r.mode === 'move' ? r.target : r.archived?.[x.o.id] ? x.o.node_id : undefined;
        const now = [...new Set(x.now.flatMap((p) => (!gone.has(p) ? [p] : to ? [to] : [])))];
        effect[x.o.id] = { was: x.now, now };
        x.now = now;
      }
      if (!b.undone_at && Object.keys(effect).length) db.prepare('UPDATE removal_batches SET payload = ? WHERE id = ? AND user_id = ? AND workspace_id = ?').run(JSON.stringify({ ...r, effect: { ...effect, ...r.effect } }), b.id, userId, workspaceId);
    }
    for (const { o, was, now } of dead) {
      const stands = past(o) ? now : now.filter((p) => live.has(p)); // no record says where it went: never guessed
      if (JSON.stringify(stands) === JSON.stringify(was)) continue;
      db.prepare('UPDATE context_objects SET effect_nodes = ? WHERE id = ? AND user_id = ? AND workspace_id = ?').run(JSON.stringify(stands), o.id, userId, workspaceId);
      db.prepare('INSERT INTO context_changes (id,user_id,workspace_id,object_id,from_version,to_version,kind,actor,actor_label,reason,before,after,at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(`chg_${crypto.randomBytes(9).toString('hex')}`, userId, workspaceId, o.id, o.version, o.version, 'edited', 'system', null, REASON, JSON.stringify({ effectNodeIds: was }), JSON.stringify({ effectNodeIds: stands }), new Date().toISOString());
      moved += 1;
    }
  }
  return moved;
}
