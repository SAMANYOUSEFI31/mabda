/**
 * «شروع سریع چه ساخت»: what the quick start left in the workspace, node by node — approved vs waiting — so the user is not left
 * with «done» and no map. Pure; the dialog adds the «ببین» links.
 */

import type { ContextObject, TreeNode } from '../types';

import { labelOf } from './nodeTree';
export interface QuickStartRow { nodeId: string; label: string; confirmed: number; proposed: number }
export interface QuickStartSummary { rows: QuickStartRow[]; confirmed: number; proposed: number }

export function quickStartSummary(objects: Array<Pick<ContextObject, 'nodeId' | 'status'>>, nodes: Array<Pick<TreeNode, 'id' | 'label'>>): QuickStartSummary {
  const by = new Map<string, QuickStartRow>();
  for (const o of objects) {
    const row = by.get(o.nodeId) ?? { nodeId: o.nodeId, label: labelOf(nodes, o.nodeId, ''), confirmed: 0, proposed: 0 };
    if (o.status === 'Confirmed') row.confirmed++; else row.proposed++;
    by.set(o.nodeId, row);
  }
  const rows = [...by.values()].sort((a, b) => nodes.findIndex((n) => n.id === a.nodeId) - nodes.findIndex((n) => n.id === b.nodeId));
  return { rows, confirmed: rows.reduce((s, r) => s + r.confirmed, 0), proposed: rows.reduce((s, r) => s + r.proposed, 0) };
}

/** one question of «شروع سریع»: its answer becomes approved knowledge of this kind, under this title, in this branch (a hint) */
export interface QuickStartQuestion { key: string; label: string; type: ContextObject['type']; title: string; nodeId: string; multiline?: boolean;
  /** the item of a workflow (`requiredContext.key`) that asks the very same thing: its answer fills that item, or Home would ask for
   *  what she has just written (§۱۱۰) */
  slotKey?: string;
  /** the item asks for more than this question: it is filled only when that other one is answered too */
  slotWith?: string }

const WORK: QuickStartQuestion[] = [
  { key: 'domain', label: 'روی چه کاری کار می‌کنی؟', type: 'Fact', title: 'حوزهٔ کسب‌وکار و تخصص', nodeId: 'business', slotKey: 'domain_field' },
  { key: 'audience', label: 'مخاطب اصلی تو کیست؟', type: 'Decision', title: 'مخاطب اصلی', nodeId: 'business', slotKey: 'target_audience' },
  { key: 'problem', label: 'بزرگ‌ترین دردِ مشتری‌ات چیست؟', type: 'Fact', title: 'معضل اصلی مخاطب', nodeId: 'business', multiline: true, slotKey: 'core_problem' },
  { key: 'value', label: 'چطور آن درد را حل می‌کنی؟', type: 'Decision', title: 'پیشنهاد ارزش و راه‌حل', nodeId: 'product', multiline: true, slotKey: 'value_proposition' },
  { key: 'difference', label: 'چه چیزی تو را از بقیه جدا می‌کند؟', type: 'Fact', title: 'تمایز کلیدی', nodeId: 'brand', slotKey: 'differentiation' },
];
const PERSONAL: QuickStartQuestion[] = [
  { key: 'values', label: 'چه چیزی در زندگی‌ات از بقیه مهم‌تر است؟', type: 'Fact', title: 'ارزش‌ها و اولویت‌ها', nodeId: 'me', multiline: true },
  { key: 'redline', label: 'چه کاری را هرگز نمی‌کنی، هر چه بشود؟', type: 'Constraint', title: 'خط قرمز شخصی', nodeId: 'me' },
  { key: 'health', label: 'چه چیزی دربارهٔ سلامتت باید همیشه یادت بماند؟', type: 'Fact', title: 'نکتهٔ مهم سلامت', nodeId: 'health', multiline: true },
  { key: 'plan', label: 'مهم‌ترین برنامهٔ چند ماه آینده‌ات چیست؟', type: 'Decision', title: 'برنامهٔ پیش رو', nodeId: 'plans' },
  { key: 'learning', label: 'این روزها دنبال یاد گرفتن چه چیزی هستی؟', type: 'Fact', title: 'یادگیری این روزها', nodeId: 'learning' },
];
const PROJECT: QuickStartQuestion[] = [
  { key: 'goal', label: 'این پروژه برای چیست؟', type: 'Fact', title: 'هدف پروژه', nodeId: 'goal', multiline: true, slotKey: 'project_goal', slotWith: 'done' },
  { key: 'done', label: 'کی و با چه نشانه‌ای تمام است؟', type: 'Decision', title: 'معیار پایان', nodeId: 'goal' },
  { key: 'out', label: 'چه چیزی در این پروژه نیست یا نباید انجام شود؟', type: 'Constraint', title: 'بیرون از دامنه', nodeId: 'scope' },
  { key: 'people', label: 'چه کسانی درگیرند و هر کدام چه می‌خواهند؟', type: 'Fact', title: 'آدم‌های پروژه', nodeId: 'people', multiline: true, slotKey: 'project_people' },
  { key: 'decision', label: 'مهم‌ترین تصمیمی که تا الان گرفته شده چیست؟', type: 'Decision', title: 'تصمیم اصلی تا امروز', nodeId: 'decisions' },
];
const EMPTY: QuickStartQuestion[] = [
  { key: 'what', label: 'این فضا برای چیست؟', type: 'Fact', title: 'این فضا برای چیست', nodeId: 'notes' },
  { key: 'truth', label: 'مهم‌ترین چیزی که درست است و نباید فراموش شود؟', type: 'Fact', title: 'مهم‌ترین نکته', nodeId: 'notes', multiline: true },
  { key: 'decided', label: 'چه تصمیمی گرفته‌ای که باید یادت بماند؟', type: 'Decision', title: 'تصمیم مهم', nodeId: 'notes' },
  { key: 'never', label: 'چه کاری را نباید کرد؟', type: 'Constraint', title: 'خط قرمز', nodeId: 'notes' },
];

/** the workflow item an answer fills, given what else was answered */
export const quickStartSlot = (q: QuickStartQuestion, answers: Record<string, string>): { slotKey?: string } =>
  (q.slotKey && (!q.slotWith || answers[q.slotWith]?.trim()) ? { slotKey: q.slotKey } : {});

/**
 * The questions are asked of the space's own TREE, not of its kind alone (the user, twice: a «مالی و قراردادها» space was asked
 * about health). One rule: a kind's set is asked only where every section it writes into is in this space — the tree it was
 * written for (a personal space is never asked about customers, audience.md); any other tree (another template, or sections she
 * renamed or removed) gets the general questions, written into her first section. So no answer lands in a section she does not have.
 */
export function quickStartQuestions(purpose: 'personal' | 'work' | 'project' | 'other' | undefined, nodes: Array<Pick<TreeNode, 'id'>>, firstNodeId: string): QuickStartQuestion[] {
  const own = purpose === 'personal' ? PERSONAL : purpose === 'project' ? PROJECT : purpose === 'other' ? EMPTY : WORK;
  const ids = new Set(nodes.map((n) => n.id));
  if (own.every((q) => ids.has(q.nodeId))) return own;
  return EMPTY.map((q) => (ids.has(q.nodeId) ? q : { ...q, nodeId: firstNodeId }));
}

/** «چند سؤال» on an empty Home opens «شروع سریع» straight on its questions (no «which way?» step first): read once as it opens */
let startOnQuestions = false;
export const openQuickStartOnQuestions = (on: boolean): void => { startOnQuestions = on; };
/** read without clearing (a state initializer may run twice under StrictMode); the dialog clears it once mounted */
export const quickStartOnQuestions = (): boolean => startOnQuestions;
