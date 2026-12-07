/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import type { ContextObject, TreeNode } from '../../types';
import { Button } from '../../ui';
import { TruthList } from '../shared/TruthList';

interface Props {
  /** the truths that may be chosen */
  options: ContextObject[];
  nodes: TreeNode[];
  value?: string;
  onChange: (id: string | undefined) => void;
}

/**
 * ONE truth inside a form («به‌روزرسانی حقیقتی دیگر…» of the import). The list every choice of a truth uses (TruthList), in its own
 * bounded box: found by name, or by its section when the name is not remembered. It showed nothing until letters were typed and
 * then only six, so a truth she could not name could not be chosen (§۷۸). The chosen one is a chip that clears with one tap.
 */
export const TruthPicker: React.FC<Props> = ({ options, nodes, value, onChange }) => {
  const chosen = value ? options.find((o) => o.id === value) : undefined;
  if (chosen) {
    return (
      <div className="flex flex-col gap-stack-xs" role="group" aria-label="کدام حقیقت؟">
        <span className="label text-text-default">کدام حقیقت؟</span>
        <div><Button personal type="button" size="sm" variant="secondary" iconStart="BookOpen" iconEnd="X" aria-label={`برداشتن ${chosen.title}`} onClick={() => onChange(undefined)}>{chosen.title}</Button></div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-stack-xs">
      <span className="label text-text-default">کدام حقیقت؟</span>
      <TruthList bounded items={options} nodes={nodes} label="کدام حقیقت؟" mode="single" selected={[]} onToggle={(id) => onChange(id)} empty="حقیقتی نیست." />
    </div>
  );
};
