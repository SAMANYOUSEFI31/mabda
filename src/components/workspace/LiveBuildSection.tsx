/**
 * «نسخهٔ زنده» inside «افراد آزمون» (only the owner): which build the server runs, since when, and the kinds of request it answered
 * slowly (server/speed.ts, decisions §۱۵۲). No person, space or text is in it.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Button, ErrorState, List, ListItem, PageSkeleton, formatJalaliDateTime, formatNumber } from '../../ui';
import { ownerApi } from '../../services/dataApi';
import type { LiveInfo } from '../../services/dataApi';

const seconds = (ms: number) => `${formatNumber(ms / 1000, 1)} ثانیه`;

export const LiveBuildSection: React.FC<{ open: boolean }> = ({ open }) => {
  const [live, setLive] = useState<LiveInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => { setError(null); try { setLive(await ownerApi.live()); } catch (e) { setError((e as Error).message); } }, []);
  useEffect(() => { if (open) void load(); }, [open, load]);
  const { build, speed } = live ?? {};
  return (
    <section className="flex flex-col gap-stack-sm border-t border-border-default pt-inset-lg" aria-labelledby="live-h">
      <div className="flex flex-col gap-stack-xs">
        <h3 id="live-h" className="label text-text-default">نسخهٔ زنده</h3>
        <p className="body-sm text-text-subtle">سرور کدام نسخه را اجرا می‌کند و کدام درخواست‌ها را کند جواب داده. فقط زمان خود سرور است، نه اینترنت افراد.</p>
      </div>
      {error ? <ErrorState title="نسخهٔ زنده باز نشد" description={error} onRetry={() => void load()} />
        : !build || !speed ? <PageSkeleton label="در حال آوردن نسخهٔ زنده" />
        : (
          <>
            <List label="نسخهٔ زنده">
              <ListItem title="شناسهٔ نسخه" description={build.commit ? undefined : 'هنگام ساخت معلوم نبود. با متغیر MABDA_COMMIT در ساخت، این‌جا دیده می‌شود.'}
                trailing={build.commit ? <span dir="ltr" className="select-all">{build.commit.slice(0, 8)}</span> : 'نامعلوم'} />
              {build.builtAt && <ListItem title="ساخته شد" trailing={formatJalaliDateTime(build.builtAt)} />}
              <ListItem title="سرور روشن شد" trailing={formatJalaliDateTime(speed.since)} />
            </List>
            {!speed.slow.length
              ? <p className="body-sm text-text-subtle">از آن وقت {formatNumber(speed.requests)} درخواست جواب گرفته و هیچ‌کدام بیش از {seconds(speed.slowMs)} طول نکشیده است.</p>
              : (
                <>
                  <p className="body-sm text-text-subtle">درخواست‌هایی که از آن وقت بیش از {seconds(speed.slowMs)} طول کشیده‌اند:</p>
                  <List label={`درخواست‌هایی که بیش از ${seconds(speed.slowMs)} طول کشیدند`}>
                    {speed.slow.map((r) => (
                      <ListItem key={r.name} title={<span dir="ltr">{r.name}</span>}
                        description={`${formatNumber(r.slow)} بار از ${formatNumber(r.count)} بار کند بود؛ معمولاً ${seconds(r.medianMs)}، بدترین ${seconds(r.worstMs)}`} />
                    ))}
                  </List>
                </>
              )}
            <div><Button size="sm" variant="ghost" iconStart="RefreshCw" onClick={() => void load()}>تازه کردن</Button></div>
          </>
        )}
    </section>
  );
};
