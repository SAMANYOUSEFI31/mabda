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
    {/* one change is its own sentence; a title over it («چیزی عوض می‌شود») said less than the line under it */}
    {said.length === 1 ? <Alert intent="warning"><SaidText said={said[0]} /></Alert> : (
      <Alert intent="warning" title="با این جابه‌جایی">
        <ul className="list-inside list-disc">{said.map((x) => <li key={saidText(x)}><SaidText said={x} /></li>)}</ul>
      </Alert>
    )}
  </div>
));
