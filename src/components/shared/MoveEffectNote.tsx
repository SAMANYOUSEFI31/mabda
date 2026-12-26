/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import type { Said } from '../../core/said';
import { saidText } from '../../core/said';
import { Alert } from '../../ui';
import { SaidText } from './Names';

/** what a move changes, before it is saved: the same words for one item, for several, and for a whole section */
export const MoveEffectNote: React.FC<{ said: Said[] }> = ({ said }) => (said.length === 0 ? null : (
  <div data-testid="move-effect">
    <Alert intent="warning" title="بعد از جابه‌جایی چیزی عوض می‌شود">
      <ul className="list-inside list-disc">{said.map((x) => <li key={saidText(x)}><SaidText said={x} /></li>)}</ul>
    </Alert>
  </div>
));
