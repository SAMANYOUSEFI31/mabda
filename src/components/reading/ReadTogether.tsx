/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo } from 'react';
import type { ReadDoc, ReadScope } from '../../core/readTogether';
import { UNSETTLED, partAnchor, PART } from '../../core/readTogether';
import { stripAbout } from '../../core/thoughtAbout';
import { hasMarkdown } from '../../core/answerStructure';
import { nestHeadings } from '../../core/contextMarkdown';
import { Button, EmptyState, Markdown, Menu, Nuqta, PageHead, formatNumber } from '../../ui';
import { Facts } from '../shared/Facts';
import { DocReader } from '../knowledge/DocReader';

interface Props {
  scope: ReadScope;
  /** the label's or the section's name */
  name: string;
  doc: ReadDoc;
  /** every label that gathers something, and the main sections: where one set is left for another */
  sets: Array<{ label: string; count: number }>;
  sections: Array<{ id: string; label: string }>;
  numbers?: Map<string, string>;
  sectionName: (nodeId: string) => string;
  onScope: (scope: ReadScope) => void;
  onBack: () => void;
  onOpenWaiting: () => void;
}

const count = (n: number, word: string) => (n ? [`${formatNumber(n)} ${word}`] : []);

/** paper is white: the page is printed in the light colours whatever the screen is on, and gets its own back after */
const useLightPrint = () => useEffect(() => {
  const root = document.documentElement; let dark = false;
  const before = () => { dark = root.classList.contains('dark'); root.classList.remove('dark'); };
  const after = () => { if (dark) root.classList.add('dark'); };
  window.addEventListener('beforeprint', before); window.addEventListener('afterprint', after);
  return () => { window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after); };
}, []);

/**
 * «خواندن با هم» (decisions §۱۳۳): one label, or one section, read as one text. The drawing is «سند»'s own (DocReader: outline, where she is,
 * numbers, copy, download). What is not settled is a part of its own at the end, on the dashed ground a thought has everywhere, so
 * it is told apart by its place, its words and its shape, never by colour alone.
 */
export const ReadTogether: React.FC<Props> = ({ scope, name, doc, sets, sections, numbers, sectionName, onScope, onBack, onOpenWaiting }) => {
  useLightPrint();
  const kind = scope.nodeId ? 'بخش' : 'برچسب';
  const summary = [...count(doc.basis.length, 'مورد مبنا'), ...count(doc.outputs.length, 'خروجی'), ...count(doc.thoughts.length, 'فکر باز')].join('، ');
  const anchors = useMemo(() => [{ id: partAnchor('thoughts'), text: PART.thoughts, kind: 'node' as const }], []);
  const open = doc.thoughts.length > 0 && (
    <section className="mt-stack-xl flex flex-col gap-stack-md" aria-labelledby={partAnchor('thoughts')} data-testid="read-open">
      <Markdown variant="document" anchors={anchors}>{`# ${PART.thoughts}`}</Markdown>
      <p className="body-sm text-text-subtle">{UNSETTLED}</p>
      <ul className="flex flex-col gap-stack-xs">
        {doc.thoughts.map((t) => {
          const text = stripAbout(t.text) || t.text;
          return (
            <li key={t.key} data-knowledge="thought" data-lead="body" className="mb-knowledge mb-card--pad-md flex items-start gap-inline-sm">
              <Nuqta state="thought" className="mb-knowledge__nuqta" />
              <div className="flex min-w-space-0 flex-1 flex-col gap-stack-xs">
                {hasMarkdown(text) ? <Markdown>{nestHeadings(text, 4)}</Markdown> : <span className="body whitespace-pre-wrap text-text-default">{text}</span>}
                <Facts thought={t.kind ?? undefined} sections={scope.nodeId === t.nodeId ? [] : [sectionName(t.nodeId)].filter(Boolean)} />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
  return (
    <div className="mb-page-frame flex flex-col gap-stack-lg" data-testid="read-together">
      <div className="flex flex-col items-start gap-stack-sm">
        <Button size="sm" variant="ghost" iconStart="ArrowRight" onClick={onBack}>برگشت</Button>
        <div className="w-full"><PageHead
          title="خواندن با هم" context={name}
          info={{ term: 'خواندن با هم', text: 'همهٔ مبنا، خروجی‌ها و فکرهای باز یک برچسب یا یک بخش، در یک صفحه و همیشه همان که امروز هست. برای مجموعهٔ تازه، به هر چه می‌خواهی کنار هم بخوانی یک برچسب بزن.' }}
          tools={(
            <Menu
              label="چه چیزی را بخوانی؟"
              align="end"
              filter={{ label: 'جست‌وجوی برچسب و بخش', over: 7 }}
              trigger={<Button personal size="sm" variant="secondary" iconStart={scope.nodeId ? 'FolderTree' : 'TagIcon'} iconEnd="ChevronDown" aria-label={`${kind}: ${name}`}>{name}</Button>}
              items={[
                ...(sets.length ? [{ divider: true, heading: 'برچسب‌ها' }] : []),
                ...sets.map((s) => ({ label: `${s.label} (${formatNumber(s.count)})`, icon: s.label === scope.label ? 'Check' as const : 'TagIcon' as const, onSelect: () => onScope({ label: s.label }) })),
                ...(sections.length ? [{ divider: true, heading: 'بخش‌ها' }] : []),
                ...sections.map((s) => ({ label: s.label, icon: s.id === scope.nodeId ? 'Check' as const : 'FolderTree' as const, onSelect: () => onScope({ nodeId: s.id }) })),
              ]}
            />
          )}
        /></div>
      </div>
      <DocReader
        key={scope.nodeId ?? scope.label}
        markdown={doc.text}
        page={doc.page}
        tail={open || undefined}
        title={name}
        outline={doc.outline}
        numbers={numbers}
        unwritten={!doc.text}
        fileName={name}
        onPrint={() => window.print()}
        notice={summary || doc.waiting ? (
          <p className="body-sm flex flex-wrap items-center gap-inline-sm text-text-subtle" role="status">
            {summary && <span>{summary}</span>}
            {doc.waiting > 0 && <Button size="sm" variant="ghost" iconEnd="ChevronLeft" onClick={onOpenWaiting}>{formatNumber(doc.waiting)} {doc.text ? 'پیشنهاد منتظر، بیرون از این متن' : 'پیشنهاد منتظر'}</Button>}
          </p>
        ) : undefined}
        empty={<EmptyState title={doc.waiting ? `هر چه در ${kind} «${name}» هست منتظر تأیید توست` : `در ${kind} «${name}» چیزی برای خواندن نیست`} description={scope.nodeId ? 'مبنا، خروجی و فکرهای این بخش و زیربخش‌هایش این‌جا می‌آیند.' : 'هر مورد مبنا، خروجی یا فکری که این برچسب را بگیرد این‌جا می‌آید.'} />}
      />
    </div>
  );
};
