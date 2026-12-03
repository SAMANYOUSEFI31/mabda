/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { resolveNodeId } from '../../core/nodeTree';
import { PlacePicker } from '../shared/PlacePicker';
import React, { useState } from 'react';
import { GapItem, ReadinessResult, WorkstreamSpec } from '../../types';
import type { ContextObject, TreeNode } from '../../types';
import { GapHaveDialog } from '../home/GapHaveDialog';
import { Badge, Button, Card, GapBadge, Icon, Progress, ReadinessBadge, TextField, formatNumber, Caution } from '../../ui';

interface GapEnginePanelProps {
  spec: WorkstreamSpec;
  readiness: ReadinessResult;
  onAnswerGap: (gap: GapItem, answer: string) => void;
  onProceedAnyway: () => void;
  nodes?: TreeNode[];
  objects?: ContextObject[];
  onBindGap?: (object: ContextObject, gap: GapItem) => Promise<ContextObject | undefined>;
}

export const GapEnginePanel: React.FC<GapEnginePanelProps> = ({
  spec,
  readiness,
  onAnswerGap,
  onProceedAnyway,
  nodes,
  objects = [],
  onBindGap,
}) => {
  const [haveGap, setHaveGap] = useState<GapItem | null>(null);
  const [customAnswers, setCustomAnswers] = useState<Record<string, string>>({});
  const [expandedGapKey, setExpandedGapKey] = useState<string | null>(
    readiness.gaps.length > 0 ? readiness.gaps[0].key : null
  );

  // the spec's node is a hint (NEW-01): the answer's section is shown and can be changed before it is saved;
  // when the hinted node is gone, the default place of the tree is preselected, never silently used
  const [placeOf, setPlaceOf] = useState<Record<string, string>>({});
  const placeFor = (gap: GapItem) => placeOf[gap.key] ?? resolveNodeId(nodes ?? [], gap.nodeId);
  const answer = (gap: GapItem, v: string) => onAnswerGap({ ...gap, nodeId: placeFor(gap) }, v);
  const submitCustom = (gap: GapItem) => {
    const v = customAnswers[gap.key]?.trim();
    if (v) answer(gap, v);
  };

  return (
    <Card panel className="flex flex-col gap-stack-md">
      {onBindGap && <GapHaveDialog gap={haveGap} objects={objects} nodes={nodes ?? []} onClose={() => setHaveGap(null)} onPick={(object) => onBindGap(object, haveGap!)} />}
      {/* Header & readiness */}
      <div className="flex flex-col justify-between gap-inline-lg border-b border-border-default pb-inset-lg md:flex-row md:items-center">
        <div className="flex flex-col gap-stack-xs">
          <div className="flex flex-wrap items-center gap-inline-sm">
            <h3 className="title-3 text-text-default">چه چیزی کم است؟</h3>
            <ReadinessBadge value={readiness.status} />
          </div>
          <p className="body-sm text-text-subtle">{readiness.summary}</p>
        </div>

        <div className="flex min-w-overlay-xs shrink-0 flex-col gap-stack-xs rounded-control border border-border-default bg-surface-sunken px-inset-lg py-inset-md">
          <span className="caption text-text-subtle">آمادگی برای ساخت خروجی</span>
          <span className="text-numeric tabular-nums text-text-default">{formatNumber(readiness.score)}٪</span>
          <Progress value={readiness.score} label="آمادگی خروجی" showValue={false} intent={readiness.score >= 85 ? 'success' : 'warning'} />
        </div>
      </div>

      {/* Gaps */}
      <div className="flex flex-col gap-stack-md">
        <h4 className="headline text-text-default">جاهای خالیِ شناسایی‌شده ({formatNumber(readiness.gaps.length)} مورد)</h4>

        {readiness.gaps.length === 0 ? (
          <div className="flex flex-col items-center gap-stack-sm rounded-control-sm border border-border-success-subtle bg-surface-sunken p-inset-xl text-center">
            <Icon name="CircleCheck" size="2xl" className="text-icon-success" />
            <p className="headline text-text-success">به همهٔ پرسش‌های این جریان جواب داده‌ای.</p>
            <p className="body-sm text-text-subtle">خروجی‌های این جریان کار آمادهٔ ساختن‌اند.</p>
          </div>
        ) : (
          <div className="flex flex-col gap-stack-md">
            {readiness.gaps.map((gap, idx) => {
              const isExpanded = expandedGapKey === gap.key;
              return (
                <div key={gap.key} className="overflow-hidden rounded-control border border-border-default bg-surface-sunken">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => setExpandedGapKey(isExpanded ? null : gap.key)}
                    className="flex min-h-touch-comfortable w-full items-center justify-between gap-inline-md p-inset-lg text-start transition-colors hover:bg-interaction-hover active:bg-interaction-pressed"
                  >
                    <span className="flex items-start gap-inline-md">
                      <span className="grid size-space-6 shrink-0 place-items-center rounded-pill bg-bg-neutral-subtle label-sm tabular-nums text-text-subtle">
                        {formatNumber(idx + 1)}
                      </span>
                      <span className="flex flex-col gap-stack-xs">
                        <span className="flex flex-wrap items-center gap-inline-sm">
                          <span className="headline text-text-default">{gap.label}</span>
                          <GapBadge value={gap.importance} />
                          {gap.status === 'ambiguous' && <Caution>مبهم</Caution>}
                        </span>
                        <span className="body-sm text-text-subtle">{gap.question}</span>
                      </span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-inline-xs body-sm text-text-subtle">
                      {isExpanded ? 'بستن' : 'پاسخ و تکمیل'}
                      <Icon name={isExpanded ? 'ChevronUp' : 'ChevronDown'} size="md" />
                    </span>
                  </button>

                  {isExpanded && (
                    <div className="flex flex-col gap-stack-md border-t border-border-default bg-surface-raised p-inset-lg">
                      {/* where the answer goes comes first: it is decided before «ثبت پاسخ» or a suggested answer is tapped */}
                      <PlacePicker nodes={nodes ?? []} label="پاسخ در این بخش ثبت می‌شود" value={placeFor(gap)} onChange={(v) => setPlaceOf((m) => ({ ...m, [gap.key]: v }))} />
                      {onBindGap && <Button variant="ghost" className="self-start" iconStart="Link2" onClick={() => setHaveGap({ ...gap, nodeId: placeFor(gap) })}>دارمش</Button>}
                      {gap.suggestedAnswers.length > 0 && (
                        <div className="flex flex-wrap gap-inline-sm">
                          {gap.suggestedAnswers.map((ans, aIdx) => (
                            <Button key={aIdx} variant="secondary" onClick={() => answer(gap, ans)}>«{ans}»</Button>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-col items-stretch gap-inline-sm sm:flex-row sm:items-end">
                        <TextField
                          label="پاسخ خودت"
                          placeholder="پاسخ…"
                          value={customAnswers[gap.key] || ''}
                          onChange={(e) => setCustomAnswers({ ...customAnswers, [gap.key]: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') submitCustom(gap);
                          }}
                        />
                        <Button variant="secondary" className="shrink-0" disabled={!customAnswers[gap.key]?.trim()} onClick={() => submitCustom(gap)}>
                          ثبت پاسخ
                        </Button>
                      </div>

                      {/* no «نادیده گرفتن» here: it saved nothing and only said the gap «no longer blocks», which was not true (the
                          gap came back on the next look). Going ahead with a gap open is «ادامه با همین‌ها», below */}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {readiness.gaps.length > 0 && (
        <div className="flex flex-col gap-inline-md border-t border-border-default pt-inset-md sm:flex-row sm:items-center sm:justify-between">
          <span className="body-sm text-text-warning">
            جاهای خالی راهنما هستند، نه مانع؛ می‌توانی با همین‌ها ادامه بدهی.
          </span>
          <Button variant="secondary" iconEnd="ArrowLeft" onClick={onProceedAnyway}>
            ادامه با همین‌ها
          </Button>
        </div>
      )}
    </Card>
  );
};
