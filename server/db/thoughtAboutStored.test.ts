import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from './database.ts';
import { Repo } from './repo.ts';
import { aboutOf, aboutToken } from '../../src/core/thoughtAbout.ts';
import type { Workspace } from '../../src/types/index.ts';

/**
 * What the page showed as linked when a thought was written is what is stored (decisions §۱۶۱). `aboutOf` is what the page reads, so
 * every case asks the same of both: a new thought, and a thought whose text is changed to name the item.
 */
const fresh = () => {
  const repo = new Repo(openDatabase(':memory:'));
  repo.saveWorkspace('local', { id: 'w1', name: 'w1', slug: 'w1', description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' } as Workspace);
  const s = { userId: 'local', workspaceId: 'w1' };
  const node = repo.listNodes(s)[0].id;
  const item = (title: string) => repo.createObject(s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title, content: `متن ${title}`, nodeId: node }).id;
  const archive = (id: string) => repo.updateObject(s, id, { status: 'Archived' }, { reason: 'بایگانی' });
  /** the page's answer, and the stored one after writing it new and after editing it in */
  const links = (text: string) => {
    const seen = aboutOf(text, repo.listObjects(s), repo.listNodes(s));
    const made = repo.insertThought(s, { nodeId: node, kind: null, text });
    const edited = repo.reviseThought(s, repo.insertThought(s, { nodeId: node, kind: null, text: 'چیز دیگری' }).id, text).thought;
    const stored = (t: typeof made) => ({ objectIds: t.aboutObjectIds ?? [], nodeIds: t.aboutNodeIds ?? [] });
    assert.deepEqual(stored(made), seen, 'a new thought');
    assert.deepEqual(stored(edited), seen, 'an edited thought');
    return seen;
  };
  return { repo, s, node, item, archive, links };
};

test('an archived item and a new one of the same name: the new one is meant', () => {
  const { item, archive, links } = fresh();
  archive(item('قیمت اشتراک'));
  const now = item('قیمت اشتراک');
  assert.deepEqual(links('گران نیست؟ @«قیمت اشتراک»'), { objectIds: [now], nodeIds: [] });
});

test('only an archived item has the name: nothing is linked, as on the page', () => {
  const { item, archive, links } = fresh();
  archive(item('قیمت اشتراک'));
  assert.deepEqual(links('گران نیست؟ @«قیمت اشتراک»'), { objectIds: [], nodeIds: [] });
});

test('a name with «» in it, or longer than a reference holds, is found by the words the picker writes', () => {
  const { item, links } = fresh();
  for (const title of ['شعار «ساده» بماند', 'خیلی '.repeat(40).trim()]) {
    const id = item(title);
    assert.deepEqual(links(`این بهتر است ${aboutToken(title)}`), { objectIds: [id], nodeIds: [] });
  }
});

test('two items of one name are not guessed', () => {
  const { item, links } = fresh();
  item('ساعت کار'); item('ساعت کار');
  assert.deepEqual(links('عوض شود @«ساعت کار»'), { objectIds: [], nodeIds: [] });
  // and a section of that name is not taken in their place
  const { item: put, links: ask, repo, s: scope } = fresh();
  const section = repo.listNodes(scope)[0].label;
  put(section); put(section);
  assert.deepEqual(ask(`عوض شود @«${section}»`), { objectIds: [], nodeIds: [] });
});

test('a link that is there stays when its item is archived and the thought is edited', () => {
  const { repo, s, node, item, archive } = fresh();
  const id = item('قیمت اشتراک');
  const t = repo.insertThought(s, { nodeId: node, kind: null, text: 'گران نیست؟ @«قیمت اشتراک»' });
  archive(id);
  assert.deepEqual(repo.reviseThought(s, t.id, 'شاید گران است @«قیمت اشتراک»').thought.aboutObjectIds, [id]);
});
