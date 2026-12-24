/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ContextType } from '../types';

/**
 * The kinds of «مبنا», named in ONE place (decisions.md §۸۳/§۸۵): every label, chip, search group and sentence reads its word
 * here. A kind this build does not know (one a newer build or a newer server stored) is read as «مورد», never a crash or
 * «undefined»: an open tab of an older build, a rollback or an imported file can meet one (docs/architecture.md §۱۲).
 */
export const KIND_WORD: Record<ContextType, string> = { Fact: 'واقعیت', Decision: 'تصمیم', Constraint: 'خط قرمز' };
/** the indefinite form, «واقعیتی» */
export const KIND_INDEFINITE: Record<ContextType, string> = { Fact: 'واقعیتی', Decision: 'تصمیمی', Constraint: 'خط قرمزی' };

export const isKnownKind = (t: unknown): t is ContextType => typeof t === 'string' && Object.prototype.hasOwnProperty.call(KIND_WORD, t);
/** the kind's word; an unknown kind is «مورد» */
export const kindWord = (t: string | undefined | null): string => (isKnownKind(t) ? KIND_WORD[t] : 'مورد');
export const kindIndefinite = (t: string | undefined | null): string => (isKnownKind(t) ? KIND_INDEFINITE[t] : 'موردی');
