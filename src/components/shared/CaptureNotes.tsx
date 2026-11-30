/**
 * What the thought boxes say back about the text, the same in «افزودن ← فکر» (QuickCaptureDialog) and «افزودن فکر» (ThoughtDialog):
 * why the kind is what it is, and whether the same words are already here. Each line says only what it read (the precision rule,
 * src/core/knowledgeGuess.ts): no line when there is nothing certain to say.
 */
import React, { useMemo } from 'react';
import type { ContextObject, Thought } from '../../types';
import { Alert } from '../../ui';
import { findExactDuplicate, findNearDuplicate } from '../../core/quickCapture';
import { isQuestionLine } from '../../core/thinkingMarkers';
import type { ThinkingKind } from '../../core/thinkingMarkers';

const clip = (t: string) => (t.length > 80 ? `${t.slice(0, 80)}…` : t);

/** «سؤال» was read from a line that ends with «؟», or the kind came from a typed word; nothing when it is the plain default */
export function kindNote(text: string, kind: ThinkingKind, typedWord?: string): string | null {
  if (typedWord) return `نوع از «${typedWord}:» خوانده شد؛ این واژه در متن نمی‌ماند.`;
  if (kind === 'question' && text.split('\n').some((l) => isQuestionLine(l))) return 'با «؟» پرسیده‌ای؛ برای همین سؤال گذاشته شد.';
  return null;
}

/** the same thought or truth is already written: the same text (a warning), or the same words in another order (a quiet line) */
export const DuplicateNotice: React.FC<{ text: string; thoughts: Thought[]; objects: ContextObject[]; enabled?: boolean; extra?: { label: string } | null }> = ({ text, thoughts, objects, enabled = true, extra }) => {
  const exact = useMemo(() => (enabled ? findExactDuplicate(text, thoughts, objects) : null), [enabled, text, thoughts, objects]);
  const near = useMemo(() => (enabled && !exact && !extra ? findNearDuplicate(text, thoughts, objects) : null), [enabled, exact, extra, text, thoughts, objects]);
  if (exact) return (
    <Alert intent="warning" title="تکراری است">
      {exact.kind === 'thought' ? 'همین فکر پیش‌تر ثبت شده' : 'همین دانش پیش‌تر ثبت شده'}: «{clip(exact.text)}». اگر باز هم می‌خواهی، اضافه‌اش کن.
    </Alert>
  );
  if (extra) return <p className="body-sm text-text-subtle" data-testid="quick-capture-maybe-dup">شاید تکراری باشد: {extra.label}</p>;
  if (near) return <p className="body-sm text-text-subtle" data-testid="quick-capture-maybe-dup">همین واژه‌ها را پیش‌تر نوشته‌ای: «{clip(near.text)}».</p>;
  return null;
};
