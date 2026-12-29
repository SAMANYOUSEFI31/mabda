/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AppCoreScope } from '../shell/useAppCore';

export type NodeActionsScope = ReturnType<typeof useNodeActions>;

export function useNodeActions(p: AppCoreScope) {
  const { attempt } = p;
  // ── tree nodes ──────────────────────────────────────────────────────────────────────────────────
  const nodeOp = async (fn: () => Promise<unknown>) => {
    const r = await attempt(fn);
    if (!r) throw new Error('node op failed');
  };
  return { nodeOp };
}
