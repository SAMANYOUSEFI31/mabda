/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { needsNumbers, sectionNumbers } from '../../core/nodeTree';
import { formatNumber } from '../../ui';
import React, { useState } from 'react';
import type { ContextObject, ContextRelationship, TreeNode } from '../../types';
import { contextDoc } from '../../core/contextMarkdown';
import { Dialog, Button, EmptyState } from '../../ui';
import { DocReader } from './DocReader';

interface Props {
  nodeId: string | null;
  nodes: TreeNode[];
  objects: ContextObject[];
  relationships?: ContextRelationship[];
  onClose: () => void;
}

/** «سند این بخش»: the node and everything under it as a typeset document (copy and download give its Markdown). */
export const NodeReaderDialog: React.FC<Props> = ({ nodeId, nodes, objects, relationships = [], onClose }) => {
  const [refs, setRefs] = useState(false);
  const node = nodes.find((n) => n.id === nodeId);
  const doc = nodeId ? contextDoc({ nodes, objects, nodeId, refs, relationships }) : undefined;
  const markdown = doc?.markdown ?? '';
  const numbers = needsNumbers(nodes, (doc?.outline ?? []).filter((i) => i.kind === 'node').map((i) => i.refId)) ? sectionNumbers(nodes, formatNumber) : undefined;
  return (
    <Dialog
      open={!!nodeId && !!node}
      onClose={onClose}
      size="xl"
      title={node ? `سند: ${node.label}` : 'سند'}
      description="همهٔ مبنای این بخش و زیربخش‌هایش، همان‌طور که در خروجی‌ها می‌رود."
      footer={<Button variant="secondary" data-cancel onClick={onClose}>بستن</Button>}
    >
      <DocReader
        markdown={markdown}
        marks={doc?.outline}
        numbers={numbers}
        fileName={node?.label ?? 'context'}
        refs={{ checked: refs, onChange: setRefs }}
        empty={<EmptyState title="چیزی از مبنا در این بخش نیست" />}
      />
    </Dialog>
  );
};
