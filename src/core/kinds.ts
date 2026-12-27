/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ContextType } from '../types';

/**
 * The kinds of «مبنا», named in ONE place (decisions §۸۳/§۸۵): every label, chip, search group and sentence reads its word
 * here. A kind this build does not know (one a newer build or a newer server stored) is read as «مورد», never a crash or
 * «undefined»: an open tab of an older build, a rollback or an imported file can meet one (docs/current/engineering/architecture.md §۱۲).
 */
export const KIND_WORD: Record<ContextType, string> = { Fact: 'واقعیت', Observation: 'مشاهده', Decision: 'تصمیم', Principle: 'اصل', Constraint: 'خط قرمز' };
/** the indefinite form, «واقعیتی» */
export const KIND_INDEFINITE: Record<ContextType, string> = { Fact: 'واقعیتی', Observation: 'مشاهده‌ای', Decision: 'تصمیمی', Principle: 'اصلی', Constraint: 'خط قرمزی' };

export const isKnownKind = (t: unknown): t is ContextType => typeof t === 'string' && Object.prototype.hasOwnProperty.call(KIND_WORD, t);
/** the kind's word; an unknown kind is «مورد» */
export const kindWord = (t: string | undefined | null): string => (isKnownKind(t) ? KIND_WORD[t] : 'مورد');
export const kindIndefinite = (t: string | undefined | null): string => (isKnownKind(t) ? KIND_INDEFINITE[t] : 'موردی');

/** the order a person meets them in (pickers, groups): what is, what happened, what was chosen, what guides, what binds */
export const KIND_ORDER: ContextType[] = ['Fact', 'Observation', 'Decision', 'Principle', 'Constraint'];

/**
 * The kinds a build before «اصل» and «مشاهده» knows, and the nearest of them for each newer kind: what the server shows a client
 * that does not say it knows them (server/db/kindsCompat.ts; architecture §۱۲ ۵ب). An Observation reads as a Fact, a Principle
 * as a Decision: the text, the place and the state are the same, only the finer kind is not shown there.
 */
export const KINDS_VERSION = 2;
export const OLDER_KIND: Partial<Record<ContextType, ContextType>> = { Observation: 'Fact', Principle: 'Decision' };

/** binding on the choices below it (the order of decisions, «چه چیزی این‌جا به کار می‌رود»): a choice, a guide, a red line */
export const isBinding = (t: string): boolean => t === 'Decision' || t === 'Principle' || t === 'Constraint';

/** a choice: one made at a point in time (تصمیم) or a standing guide for later ones (اصل); both read alike where a choice binds */
export const isChoice = (t: string): boolean => t === 'Decision' || t === 'Principle';

/** where a kind applies when nobody said: a red line and a principle everywhere, the rest where they sit in the tree */
export const defaultReach = (t: string): 'global' | 'position' => (t === 'Constraint' || t === 'Principle' ? 'global' : 'position');

/** the one name of each reach, in every label and sentence (decisions §۱۲۸): an item always reaches the sub-sections too, so «این بخش» alone is never said */
export const REACH_WORD: Record<'global' | 'position', string> = { global: 'همه‌جا', position: 'این بخش و زیربخش‌ها' };

/** a record of what happened on a day: it does not go stale when what it rests on changes (decisions §۸۳) */
export const isRecordOfEvent = (t: string): boolean => t === 'Observation';
/** the kinds whose reach she chooses in the form («همه‌جا» / «این بخش و زیربخش‌ها»); the rest apply where they sit */
export const hasReachChoice = (t: string): boolean => t === 'Constraint' || t === 'Principle';

/** the question and example of «افزودن» follow the kind (a decision is not «درست», a principle is not a fact): picking a kind
 *  teaches what it is with no extra line; the default kind keeps the plain question */
export const KIND_ASK: Record<ContextType, string> = { Fact: 'چه چیزی درست است؟', Observation: 'چه دیدی یا چه شد؟', Decision: 'چه تصمیمی گرفتی؟', Principle: 'چه چیزی راهنمای انتخاب‌هایت است؟', Constraint: 'چه کاری هرگز نباید بشود؟' };
export const KIND_EXAMPLE: Record<ContextType, string> = {
  Fact: 'مثلاً: جلسهٔ هفتگی دوشنبه‌هاست.',
  Observation: 'مثلاً: سه مشتری این هفته از دیر رسیدن بسته گفتند.',
  Decision: 'مثلاً: از ماه بعد، ارسال سفارش بالای یک میلیون رایگان است.',
  Principle: 'مثلاً: کیفیت را فدای سرعت نمی‌کنیم، مگر دلیل روشنی باشد.',
  Constraint: 'مثلاً: شمارهٔ مشتری را به هیچ‌کس نمی‌دهیم.',
};
