/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { waitingExceptions } from '../../core/effectiveContext';
import { labelOf } from '../../core/nodeTree';
import { SaidText } from '../shared/Names';
import type { ContextObject, ContextRelationship, TreeNode } from '../../types';

/** what approving a proposal sets aside, and where: approving it IS the approval of its exception, so every place she approves says it
 *  before the press (decisions §۱۲۸, §۱۳۴) */
export const WaitingAside: React.FC<{ item: ContextObject; replaces?: ContextObject; objects: ContextObject[]; nodes: TreeNode[]; relationships: ContextRelationship[] }> = ({ item, replaces, objects, nodes, relationships }) => {
  const aside = waitingExceptions(item, objects, nodes, relationships, replaces);
  if (!aside.length) return null;
  return <p className="body-sm text-text-default" data-testid="waiting-exception"><SaidText said={['با تأیید این، ', { names: aside.map((x) => x.title) }, ` در «${labelOf(nodes, item.nodeId, item.nodeId)}» و زیربخش‌هایش دیگر به کار نمی‌رود.`]} /></p>;
};
