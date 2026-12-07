/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Button } from '../../ui';

/**
 * The way back after a copy: she pasted the request in another tool and returns. The line stands where she returns (Home and
 * «خروجی‌ها», the two places a request starts from), and its «وارد کردن متن» is bound to THAT request, so the answer finds its
 * output even when the other tool dropped the marker line (decisions.md §۷۸).
 */
export const PendingAnswer: React.FC<{ onImport: () => void; onDismiss: () => void }> = ({ onImport, onDismiss }) => (
  <div role="status" className="flex flex-wrap items-center justify-between gap-inline-sm rounded-control border border-border-default p-inset-md">
    <p className="body-sm text-text-subtle">درخواست را کپی کردی؛ اگر جوابش آماده است، متن را اینجا وارد کن.</p>
    <span className="flex flex-wrap gap-inline-xs">
      <Button variant="secondary" iconStart="FolderInput" onClick={onImport}>وارد کردن متن</Button>
      <Button variant="ghost" onClick={onDismiss}>فعلاً نه</Button>
    </span>
  </div>
);
