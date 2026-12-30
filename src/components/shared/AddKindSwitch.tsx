/**
 * The control at the top of «افزودن» (patterns.md §۳): یادداشت · فکر · مبنا · خروجی (§۱۷۸). The draft under it stays; only what it is to be changes.
 */
import React from 'react';
import { SegmentedControl } from '../../ui';
import { ADD_KINDS } from '../../core/addRequest';
import type { AddDraft, DraftKind } from '../../core/addDraft';
import { switchKind } from '../../services/addBox';

export const AddKindSwitch: React.FC<{ wid: string; draft: Pick<AddDraft, 'id' | 'kind'>; /** the box shown for this kind goes away */ onLeave?: () => void }> = ({ wid, draft, onLeave }) => (
  <SegmentedControl
    label="چه چیزی اضافه می‌کنی؟" fullWidth value={draft.kind} items={ADD_KINDS}
    onChange={(id) => { if (id !== draft.kind) { switchKind(wid, draft.id, id as DraftKind); onLeave?.(); } }}
  />
);
