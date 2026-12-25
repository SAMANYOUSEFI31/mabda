import type { ContextStatus } from '../types';

/** not truth yet: a suggestion nobody confirmed. A truth that needs a look («Needs Review») IS truth and is «قدیمی», never this (§۹۲) */
export const isProposal = (item: { status: ContextStatus }): boolean => item.status === 'Proposed';

export const isActiveContext = (item: { status: ContextStatus }): boolean =>
  item.status !== 'Archived' && item.status !== 'Superseded';
