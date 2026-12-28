import React from 'react';
import type { ContextObject } from '../../types';
import { TextBody } from '../../ui';

/** The unapproved draft an item keeps while it is not in force (decisions §۱۴۱): its text can be read, and nothing is asked about it yet.
 *  The room above is the wider one, so the caption belongs to the draft under it and not to the text over it. */
export const HeldDraft: React.FC<{ of: Pick<ContextObject, 'title' | 'heldDraft'>; note?: string }> = ({ of, note }) => {
  const d = of.heldDraft;
  if (!d) return null;
  return (
    <div className="flex flex-col gap-stack-xs pt-inset-lg" data-testid="held-draft">
      <span className="label-sm text-text-subtle">پیش‌نویس تأییدنشده{d.title && d.title !== of.title ? ` با عنوان «${d.title}»` : ''}</span>
      <TextBody text={d.content} />
      {note && <p className="body-sm text-text-subtle">{note}</p>}
    </div>
  );
};
