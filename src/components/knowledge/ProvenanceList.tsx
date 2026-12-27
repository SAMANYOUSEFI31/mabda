/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import type { Provenance, ProvenanceLink } from '../../core/provenance';
import { Button, Icon } from '../../ui';
import type { IconName } from '../../ui';

const ICON: Record<ProvenanceLink['kind'], IconName> = { thought: 'Thought', source: 'Quote', replaced: 'Replace', replacedBy: 'Replace', output: 'Package' };

/** «منشأ»: where a piece of knowledge came from and where it went. Quiet by design (a small list, only what exists); each link goes to its target. */
export const ProvenanceList: React.FC<{ provenance: Provenance; onOpen: (l: ProvenanceLink) => void }> = ({ provenance, onOpen }) => {
  if (!provenance.links.length) return <p className="body-sm text-text-subtle" data-testid="provenance-empty">خودت مستقیم نوشته‌ای. الان خروجی‌ای از این استفاده نمی‌کند.</p>;
  return (
    <ul className="flex flex-col gap-stack-xs" aria-label="منشأ" data-testid="provenance">
      {provenance.links.map((l, i) => (
        <li key={`${l.kind}-${i}`} className="body-sm flex flex-wrap items-start justify-between gap-inline-sm text-text-default">
          <span className="flex min-w-space-0 items-start gap-inline-xs"><span className="mb-lead text-icon-subtle"><Icon name={ICON[l.kind]} size="md" /></span><span>{l.text}</span></span>
          {l.target && <span className="mb-lead"><Button size="sm" variant="ghost" onClick={() => onOpen(l)}>باز کردن</Button></span>}
        </li>
      ))}
    </ul>
  );
};
