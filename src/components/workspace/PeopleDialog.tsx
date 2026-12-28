/**
 * «افراد آزمون» (only the owner, only online with sign-in): make a personal link for each tester, replace a lost link, turn a
 * person off, see what broke on testers' devices, read the test's measures and export its raw record, and take a copy of the whole database. Built only from src/ui.
 */
import { OWNER_NOTICE_VERSION } from '../../core/ownerNotice';
import React, { useEffect, useState } from 'react';
import { Alert, Button, Dialog, EmptyState, ErrorState, List, ListItem, Menu, PageSkeleton, TextField, formatJalaliDateTime, formatNumber, toFaDigits } from '../../ui';
import { ownerApi } from '../../services/dataApi';
import { LiveBuildSection } from './LiveBuildSection';
import { TestDataSection } from './TestDataSection';
import type { ErrorReportInfo, PersonInfo, TesterGroup } from '../../services/dataApi';
import { testerCode } from '../../core/testerCode';
import { copyText } from '../../services/clipboard';

interface Props { open: boolean; onClose: () => void }

/** how this person gets in: their masked number (isolated, so its digits keep their order in the Persian line) and who made the account */
const whoLine = (p: PersonInfo) => [p.phone ? `\u2066${toFaDigits(p.phone)}\u2069` : '', p.joinedVia === 'signup' ? 'خودش ثبت‌نام کرد' : '']
  .filter(Boolean).map((t) => `${t}، `).join('');

export const PeopleDialog: React.FC<Props> = ({ open, onClose }) => {
  const [people, setPeople] = useState<PersonInfo[] | null>(null);
  const [errors, setErrors] = useState<ErrorReportInfo[]>([]);
  /** the newest first, thirty at a time, each step one tap (it stopped at thirty with no way to the rest) */
  const [errorsShown, setErrorsShown] = useState(30);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<{ name: string; link: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [cutNotes, setCutNotes] = useState<{ cut: number; inThoughts: number } | null>(null);
  const [kpiVersion, setKpiVersion] = useState(0);

  const load = async () => {
    setLoadError(null);
    try {
      const [p, e] = await Promise.all([ownerApi.people(), ownerApi.errors()]);
      setPeople(p.people); setErrors(e.errors);
      ownerApi.cutNotes().then(setCutNotes, () => setCutNotes(null)); // a number beside the backups: its absence stops nothing
    } catch (err) { setLoadError((err as Error).message); }
  };
  useEffect(() => { if (open) { setFresh(null); setCopied(false); setActionError(null); void load(); } }, [open]);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setActionError(null);
    try { await fn(); } catch (err) { setActionError((err as Error).message); } finally { setBusy(false); }
  };
  const invite = () => act(async () => {
    const r = await ownerApi.invite(name);
    setFresh({ name: r.person.name, link: r.link }); setCopied(false); setName('');
    await load();
  });
  const replace = (p: PersonInfo) => act(async () => { const r = await ownerApi.newLink(p.id); setFresh({ name: p.name, link: r.link }); setCopied(false); await load(); });
  const toggle = (p: PersonInfo) => act(async () => { await ownerApi.setDisabled(p.id, !p.disabledAt); await load(); });
  const setGroup = (p: PersonInfo, group: TesterGroup) => act(async () => { await ownerApi.setGroup(p.id, group); await load(); setKpiVersion((v) => v + 1); });
  const copy = async () => setCopied(await copyText(fresh!.link)); // the selection copy too, where the Clipboard API is refused

  return (
    <Dialog open={open} onClose={onClose} activityKey="people" title="افراد آزمون" description="هر کس فقط دادهٔ خودش را می‌بیند. لینک شخصی برای دعوت است، و برای کسی که رمزش را گم کرده." size="lg">
      <div className="flex flex-col gap-stack-lg">
        <form className="flex flex-col gap-stack-sm" onSubmit={(e) => { e.preventDefault(); if (name.trim() && !busy) void invite(); }}>
          <TextField label="نام نفر تازه" hint="فقط برای اینکه خودت بدانی لینک مال کیست." value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          <div><Button type="submit" variant="primary" iconStart="Link2" disabled={!name.trim() || busy}>ساختن لینک</Button></div>
        </form>

        {fresh && (
          <Alert intent="success" title={`لینک «${fresh.name}» آماده است`}>
            <div className="flex flex-col gap-stack-sm">
              <TextField label="لینک شخصی" value={fresh.link} readOnly dir="ltr" onFocus={(e) => e.currentTarget.select()} />
              <p>این لینک فقط همین یک بار دیده می‌شود. فقط برای همین نفر بفرستش؛ هر کس داشته باشدش، دادهٔ او را می‌بیند. اگر گم شد، «لینک تازه» را بزن.</p>
              <div><Button variant="secondary" iconStart={copied ? 'Check' : 'Copy'} onClick={() => void copy()}>{copied ? 'کپی شد' : 'کپی لینک'}</Button></div>
            </div>
          </Alert>
        )}
        {actionError && <Alert intent="danger" title="انجام نشد">{actionError}</Alert>}

        <section className="flex flex-col gap-stack-sm" aria-labelledby="people-h">
          <h3 id="people-h" className="label text-text-default">افراد</h3>
          {loadError ? <ErrorState title="فهرست باز نشد" description={loadError} onRetry={() => void load()} />
            : !people ? <PageSkeleton label="در حال آوردن فهرست" />
            : !people.length ? <EmptyState title="هنوز کسی نیامده" description="کسی ثبت‌نام نکرده و لینکی هم نساخته‌ای." />
            : (
              <List label="افراد آزمون">
                {people.map((p) => (
                  <ListItem
                    key={p.id}
                    title={p.name}
                    description={whoLine(p) + (p.disabledAt ? 'خاموش: لینکش کار نمی‌کند (داده‌اش می‌ماند)' : p.lastSeenAt ? `آخرین بار: ${formatJalaliDateTime(p.lastSeenAt)}، ${(p.consentVersion ?? 0) >= OWNER_NOTICE_VERSION ? 'خوش‌آمد آزمایشی را دیده' : 'هنوز وارد برنامه نشده'}، کد بازپخش ${testerCode(p.id)}` : `هنوز وارد نشده، کد بازپخش ${testerCode(p.id)}`)}
                    trailing={(
                      <span className="flex flex-wrap gap-inline-xs">
                        <Menu
                          label="نقش در آمار آزمون"
                          align="end"
                          trigger={<Button size="sm" variant="ghost" iconEnd="ChevronDown" disabled={busy}>{p.group === 'internal' ? 'داخلی' : p.group === 'assisted' ? 'حضوری' : 'آزمون‌گر'}</Button>}
                          items={[
                            { label: 'آزمون‌گر عادی (در آمار)', onSelect: () => void setGroup(p, 'tester') },
                            { label: 'داخلی (خارج از آمار)', onSelect: () => void setGroup(p, 'internal') },
                            { label: 'تست حضوری (خارج از آمار)', onSelect: () => void setGroup(p, 'assisted') },
                          ]}
                        />
                        <Button size="sm" variant="ghost" iconStart="RefreshCw" disabled={busy} onClick={() => void replace(p)}>لینک تازه</Button>
                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void toggle(p)}>{p.disabledAt ? 'روشن کردن' : 'خاموش کردن'}</Button>
                      </span>
                    )}
                  />
                ))}
              </List>
            )}
        </section>

        <section className="flex flex-col gap-stack-sm border-t border-border-default pt-inset-lg" aria-labelledby="errors-h">
          <div className="flex flex-col gap-stack-xs">
            <h3 id="errors-h" className="label text-text-default">خطاهای گزارش‌شده</h3>
            <p className="body-sm text-text-subtle">آنچه روی دستگاه افراد یا سرور خراب شد؛ بدون هیچ متنی که نوشته‌اند.</p>
          </div>
          {!errors.length ? <p className="body-sm text-text-subtle">خطایی گزارش نشده است.</p> : (
            <List label="خطاهای گزارش‌شده">
              {errors.slice(0, errorsShown).map((e) => (
                <ListItem key={e.id} title={<span dir="ltr">{e.name}: {e.message || '—'}</span>} description={`${formatJalaliDateTime(e.createdAt)}، ${e.source === 'server' ? 'سرور' : 'دستگاه'}، ${people?.find((p) => p.id === e.userId)?.name ?? (e.userId === 'owner' ? 'خودت' : 'نامعلوم')}${e.path ? `، ${e.path}` : ''}`} />
              ))}
            </List>
          )}
          {errors.length > errorsShown && <div><Button size="sm" variant="ghost" onClick={() => setErrorsShown((n) => n + 30)}>نمایش بیشتر ({formatNumber(Math.min(30, errors.length - errorsShown))} از {formatNumber(errors.length - errorsShown)})</Button></div>}
        </section>

        <LiveBuildSection open={open} />

        <TestDataSection open={open} refreshKey={kpiVersion} />

        <section className="flex flex-col gap-stack-sm border-t border-border-default pt-inset-lg" aria-labelledby="backup-h">
          <div className="flex flex-col gap-stack-xs">
            <h3 id="backup-h" className="label text-text-default">پشتیبان کل داده‌ها</h3>
            <p className="body-sm text-text-subtle">سرور هر روز یک نسخه می‌سازد و ۱۴ نسخهٔ آخر را نگه می‌دارد؛ ولی اگر پوشه‌اش روی دیسک ماندگار نباشد، با هر به‌روزرسانی سرور پاک می‌شوند. پیش از هر به‌روزرسانی، با این دکمه یک نسخهٔ کامل بگیر. این فایل نوشته‌های همه را بی رمز دارد؛ روی دستگاهی نگهش دار که قفل دارد.</p>
          </div>
          {cutNotes && <p className="body-sm text-text-subtle">{cutNotes.cut ? `${formatNumber(cutNotes.cut)} یادداشت نشانهٔ کوتاه شدن روی بوم را دارد؛ ${cutNotes.inThoughts ? `متن کامل ${formatNumber(cutNotes.inThoughts)} تا در فکرها هست` : 'متن کامل هیچ‌کدام در فکرها نیست'}.` : 'هیچ یادداشتی نشانهٔ کامل کوتاه شدن روی بوم را ندارد.'}</p>}
          <div><Button variant="secondary" iconStart="Download" onClick={() => { window.location.href = ownerApi.backupUrl; }}>دانلود نسخهٔ کامل</Button></div>
        </section>
      </div>
    </Dialog>
  );
};
