/**
 * The one boundary around every part of the page that can break on its own (a page, a dialog) and around the whole page. It tells
 * two faults apart, because the way out differs:
 *  · the part did not ARRIVE (`ChunkLoadError`): the network, and «دوباره» loads it again;
 *  · the part arrived and BROKE while drawing: our fault. It says so, the report is sent (no user text), and what she had
 *    written in that part and is not saved is given back to copy.
 */
import React from 'react';
import type { ReactNode } from 'react';
import { Alert, Button, ErrorState, Textarea } from '../ui';
import { reportError } from '../services/errorReport';
import { fieldsNow, lostTexts } from '../services/lostText';
import type { FieldsNow } from '../services/lostText';

/** the code of a part of the page could not be fetched */
export class ChunkLoadError extends Error { name = 'ChunkLoadError'; }

interface Props { children: ReactNode; /** `page`: in its place · `dialog`: a bar at the foot of the screen · `root`: the whole page */ place: 'page' | 'dialog' | 'root'; /** before drawing again */ onRetry?: () => void; /** where she is: a fault belongs to its own page or space, not to the next one */ resetKey?: string }
interface State { error: Error | null; attempt: number; text: string }

const Lost: React.FC<{ text: string }> = ({ text }) => {
  const [copied, setCopied] = React.useState(false);
  return (
    <div className="flex w-full max-w-overlay-sm flex-col items-start gap-stack-xs">
      <Textarea personal readOnly rows={4} label="نوشته‌ای که ذخیره نشده بود" hint="پیش از «تلاش دوباره» کپی‌اش کن، چون آن صفحه از نو باز می‌شود." value={text} onFocus={(e) => e.currentTarget.select()} />
      <Button size="sm" variant="secondary" iconStart={copied ? 'Check' : 'Copy'} onClick={() => { void navigator.clipboard?.writeText(text).then(() => setCopied(true), () => { /* it is selected on focus: she copies it by hand */ }); }}>{copied ? 'کپی شد' : 'کپی نوشته'}</Button>
    </div>
  );
};

export class FaultBoundary extends React.Component<Props, State> {
  state: State = { error: null, attempt: 0, text: '' };

  static getDerivedStateFromError(error: unknown): Partial<State> { return { error: error instanceof Error ? error : new Error(String(error)) }; }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    if (!(error instanceof ChunkLoadError)) reportError(error, { componentStack: info.componentStack ?? undefined });
  }

  // the last moment her fields are still on the page
  getSnapshotBeforeUpdate(_: Props, prev: State): FieldsNow | null { return this.state.error && !prev.error ? fieldsNow() : null; }

  componentDidUpdate(was: Props, _: State, before: FieldsNow | null) {
    if (this.state.error && was.resetKey !== this.props.resetKey) { this.retry(); return; }
    const text = before ? lostTexts(before) : '';
    if (text) this.setState({ text });
  }

  retry = () => { this.props.onRetry?.(); this.setState((s) => ({ error: null, attempt: s.attempt + 1, text: '' })); };

  render() {
    const { error, attempt, text } = this.state;
    const { place, children } = this.props;
    if (!error) return <React.Fragment key={attempt}>{children}</React.Fragment>;
    const lost = text ? <Lost text={text} /> : null;
    const saved = 'آنچه ذخیره کرده‌ای سر جایش است.';
    const box = place === 'dialog' ? 'fixed bottom-space-2 start-space-2 end-space-2 z-dialog mx-auto flex max-w-overlay-xs flex-col gap-stack-sm' : 'flex flex-col gap-stack-md p-inset-lg';
    if (error instanceof ChunkLoadError) return (
      <div className={box} data-fault="load">
        <Alert intent="danger" title="این بخش بار نشد" action={<Button size="sm" variant="secondary" onClick={this.retry}>تلاش دوباره</Button>}>
          اینترنتت را نگاه کن و «تلاش دوباره» را بزن. {saved}
        </Alert>
        {lost}
      </div>
    );
    if (place === 'dialog') return (
      <div className={box} data-fault="draw">
        <Alert intent="danger" title="این پنجره درست باز نشد" action={<Button size="sm" variant="secondary" onClick={this.retry}>تلاش دوباره</Button>}>
          ایراد از مبدأ است، نه از تو. {saved}
          {lost}
        </Alert>
      </div>
    );
    const screen = (
      <>
        <ErrorState
          title={place === 'root' ? 'این صفحه درست نمایش داده نشد' : 'این بخش درست نمایش داده نشد'}
          description={`ایراد از مبدأ است، نه از تو. ${saved} «تلاش دوباره» را بزن؛ اگر باز هم نشد، صفحه را از نو باز کن.`}
          details={`${error.name}: ${error.message}`}
        />
        {lost}
        <div className="flex flex-wrap gap-inline-sm">
          <Button variant="secondary" iconStart="RotateCcw" onClick={this.retry}>تلاش دوباره</Button>
          <Button variant="ghost" iconStart="RefreshCw" onClick={() => window.location.reload()}>باز کردن دوبارهٔ صفحه</Button>
        </div>
      </>
    );
    return place === 'root'
      ? <div className="min-h-screen bg-surface-page text-text-default" data-fault="draw"><main className="max-w-wide mx-auto w-full px-inset-lg sm:px-inset-2xl py-inset-xl flex flex-col gap-stack-md">{screen}</main></div>
      : <div className={box} data-fault="draw">{screen}</div>;
  }
}
