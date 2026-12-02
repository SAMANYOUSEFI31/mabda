/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import type { ContextObject, TreeNode } from '../../types';
import { normalizeFa } from '../../core/contextEngine';
import { labelOf } from '../../core/nodeTree';
import { Button, Icon, TextField } from '../../ui';

interface Props {
  label: string;
  /** the truths that may be chosen */
  options: ContextObject[];
  nodes: TreeNode[];
  value?: string;
  onChange: (id: string | undefined) => void;
}

const SHOWN = 6;
/** one way of writing: the shared fold (ی/ي، ک/ك، hamza, digits, half-space) and, beside it, the same text with no spaces at all, so
 *  «میخواهم», «می خواهم» and «می‌خواهم» find each other */
const folds = (s: string) => { const n = normalizeFa(s); return [n, n.replace(/\s+/g, '')]; };

/**
 * ONE truth, chosen by typing a few letters (the pattern of «دربارهٔ…» and «وابسته به»: AboutPicker, RelationPicker). A flat list of
 * every truth of the space was a 43-line select in the sample space. Nothing is listed until something is typed; Enter takes the
 * first match; the chosen one is a chip that clears with one tap.
 */
export const TruthPicker: React.FC<Props> = ({ label, options, nodes, value, onChange }) => {
  const [q, setQ] = useState('');
  const chosen = value ? options.find((o) => o.id === value) : undefined;
  const matches = useMemo(() => {
    const [n, flat] = folds(q.trim());
    if (!n) return [];
    return options.filter((o) => { const [t, tf] = folds(`${o.title} ${labelOf(nodes, o.nodeId, '')}`); return t.includes(n) || tf.includes(flat); }).slice(0, SHOWN);
  }, [q, options, nodes]);
  const pick = (id: string) => { onChange(id); setQ(''); };
  if (chosen) {
    return (
      <div className="flex flex-col gap-stack-xs" role="group" aria-label={label}>
        <span className="label text-text-default">{label}</span>
        <div><Button personal type="button" size="sm" variant="secondary" iconStart="BookOpen" iconEnd="X" aria-label={`برداشتن ${chosen.title}`} onClick={() => onChange(undefined)}>{chosen.title}</Button></div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-stack-xs">
      <TextField
        label={label} iconStart="Search" value={q} placeholder="چند حرف از عنوان…" enterKeyHint="search"
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && matches[0]) { e.preventDefault(); pick(matches[0].id); } }}
      />
      {matches.length > 0 && (
        <ul className="flex flex-col gap-stack-xs" aria-label={`نتیجهٔ جستجو برای ${label}`}>
          {matches.map((o) => (
            <li key={o.id}>
              <button type="button" onClick={() => pick(o.id)} className="body flex min-h-touch w-full items-center gap-inline-sm rounded-control-sm border border-border-subtle px-inset-md text-start text-text-default hover:bg-interaction-hover">
                <Icon name="BookOpen" size="md" className="text-icon-subtle" />
                <span className="min-w-space-0 flex-1">{o.title}</span>
                <span className="caption shrink-0 text-text-subtle">{labelOf(nodes, o.nodeId, 'بی‌بخش')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {q.trim() && matches.length === 0 && <p className="body-sm text-text-subtle">حقیقتی با این نام پیدا نشد.</p>}
    </div>
  );
};
