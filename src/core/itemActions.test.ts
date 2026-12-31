/** What an item offers, by what it is and the state it is in (docs/decisions §۱۲۶). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTS, ITEM_ACTS, WHEN, actRow, actsOf } from './itemActions.ts';
import type { ActId, ItemKind, ItemState } from './itemActions.ts';

const flat = <K extends ItemKind>(k: K, s: ItemState[K]) => actsOf(k, s).flatMap((g) => g.acts as ActId[]);
const thought = { open: true, settles: true, choice: false, plain: true, relied: false };

test('every kind of open thought has the same acts, but for what the kind itself means', () => {
  const idea = flat('thought', thought);
  assert.deepEqual(flat('thought', { ...thought, choice: true }).filter((a) => a !== 'options'), idea, 'an open decision only adds its options');
  assert.deepEqual(flat('thought', { ...thought, settles: false }), idea.filter((a) => a !== 'toBasis'), 'an assumption only lacks the straight way to «مبنا» (§۵۸)');
  assert.ok(idea.includes('setAside') && idea.includes('toSection'));
});

test('an open thought still offers «تبدیل به یادداشت»; one that holds more than words is refused with the reason, not hidden', () => {
  assert.ok(flat('thought', thought).includes('toNote'));
  assert.ok(flat('thought', { ...thought, plain: false }).includes('toNote'));
});

test('no thought is stuck: a raw assumption can be set aside, one she relies on is reviewed instead', () => {
  assert.ok(flat('thought', { ...thought, settles: false }).includes('setAside'));
  assert.ok(!flat('thought', { ...thought, settles: false, relied: true }).includes('setAside'));
});

test('a closed thought is only read', () => {
  assert.deepEqual(flat('thought', { ...thought, open: false }), ['goSection', 'history']);
});

test('«ویرایش» of an output stands beside «کپی», so its menu does not repeat it; one that is behind also keeps «درخواست دوباره» on the row', () => {
  const s = { stale: false, managed: false, critique: false, linked: true, earlier: false };
  assert.ok(!flat('output', s).includes('edit') && !flat('output', { ...s, stale: true }).includes('edit'));
  assert.deepEqual(flat('output', s).filter((a) => !flat('output', { ...s, stale: true }).includes(a)), ['rerequest']);
});

test('a card has the board\'s acts for what it is', () => {
  const s = { many: true, picked: false, of: 'basis' as const, confirmed: true, free: true, placed: true };
  assert.deepEqual(flat('card', s), ['pickMore', 'unconfirm', 'connect', 'offBoard']);
  assert.deepEqual(flat('card', { ...s, of: 'thought', placed: false }), ['pickMore']);
  assert.deepEqual(flat('card', { ...s, of: 'note' }).at(-1), 'offBoard'); // whatever was put on the board can be taken off it (§۱۷۳)
  assert.deepEqual(flat('card', { ...s, of: 'other', placed: false }), []);
});

test('where a thing belongs is an act of the thing, not of the board it is seen on', () => {
  assert.ok(flat('thought', thought).includes('changeSection'));
  assert.ok(flat('note', { whole: false, earlier: false }).includes('changeSection'));
  assert.ok(flat('basis', { confirmed: true, monitored: false }).includes('changeSection'));
});

/** two ids with one name: the same words for the same act on two kinds of thing */
const SAME_NAME: Array<[ActId, ActId, string]> = [['linkBasis', 'connect', 'both rest this on an item of «مبنا»: from the menu of an output, and from a card']];
test('one act, one name: no name stands for two acts, and no kind of thing lists an act twice', () => {
  const seen = new Map<string, ActId>();
  for (const [id, a] of Object.entries(ACTS) as Array<[ActId, { label: string }]>) {
    const other = seen.get(a.label);
    if (other) assert.ok(SAME_NAME.some(([x, y]) => (x === other && y === id) || (x === id && y === other)), `«${a.label}» names both ${other} and ${id}`);
    seen.set(a.label, id);
  }
  const used = new Set<string>();
  for (const [kind, groups] of Object.entries(ITEM_ACTS)) {
    const acts = groups.flatMap((g) => [...g.acts] as string[]);
    assert.equal(new Set(acts).size, acts.length, kind);
    acts.forEach((a) => used.add(a));
    for (const a of Object.keys(WHEN[kind as ItemKind])) assert.ok(acts.includes(a), `WHEN.${kind}.${a} is not an act of ${kind}`);
  }
  assert.deepEqual(Object.keys(ACTS).filter((a) => !used.has(a)), [], 'an act no kind of thing has');
});

test('names keep the label grammar: no imperative, and «…» only comes from `asks`', () => {
  for (const [id, a] of Object.entries(ACTS)) assert.ok(!/…|(^|\s)(کن|بزن|بساز|ببر|بگذار|برو|بردار)(\s|$)/.test(a.label), `${id}: ${a.label}`);
  assert.equal(actRow('changeSection'), 'تغییر بخش…');
  assert.equal(actRow('toNote'), 'تبدیل به یادداشت');
});
