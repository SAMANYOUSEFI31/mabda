/**
 * A path of section names, the one way it is written (decisions §۱۳۰). It keeps the last name whole and leaves other names
 * out as src/core/pathForms.ts says; `wrap` is for a place with room to break lines, where nothing is left out. Each name takes
 * its own direction, so Persian and Latin names keep their order. The whole path is always there for a screen reader, on hover
 * (title), and, where the line stands in a control that can be focused, under it on keyboard focus.
 */
import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { PATH_SEP, fitPath, formText, fullPathText, pathForms } from '../core/pathForms.ts';
import type { PathForm } from '../core/pathForms.ts';
import { cx } from './cx.ts';
import { replayOn } from './privacy.tsx';

const Names = ({ form }: { form: PathForm }) => (
  <>{form.map((s, i) => <Fragment key={i}>{i > 0 && ` ${PATH_SEP} `}{s === null ? '…' : <bdi>{s}</bdi>}</Fragment>)}</>
);

let pen: CanvasRenderingContext2D | null | undefined;
/** the width of a line of text in an element's own type, without putting a second copy of the words on the page */
const widthIn = (el: Element) => {
  pen ??= document.createElement('canvas').getContext('2d');
  const s = getComputedStyle(el);
  if (pen) pen.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
  return (text: string) => pen?.measureText(text).width ?? 0;
};

/** would any of these names, with the prefix, need a second line in this box? Asked once for the whole page and again only when
 *  the box or the font changes, so a bar that keeps that room does not grow and shrink under the reader (§۱۳۰) */
export function useTwoLines(box: RefObject<HTMLElement | null>, names: string[] | undefined, prefix = '') {
  const [two, setTwo] = useState(false);
  const key = names?.join('\u0000') ?? '';
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !names?.length) return undefined;
    const fit = () => { const width = widthIn(el); setTwo(names.some((n) => width(prefix + n) > el.clientWidth - 1)); };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    document.fonts?.addEventListener?.('loadingdone', fit);
    return () => { watch.disconnect(); document.fonts?.removeEventListener?.('loadingdone', fit); };
  }, [box, key, prefix]); // eslint-disable-line react-hooks/exhaustive-deps
  return two;
}

export function SectionPath({ path, prefix, wrap, className }: { path: string[]; prefix?: ReactNode; wrap?: boolean; className?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const lead = useRef<HTMLSpanElement>(null);
  const [form, setForm] = useState<PathForm>(path);
  /** the last name alone is longer than the line: the one case that takes a second line */
  const [cut, setCut] = useState(false);
  const key = path.join('\u0000');

  useLayoutEffect(() => {
    if (wrap) return undefined;
    const el = box.current;
    if (!el) return undefined;
    const fit = () => {
      const width = widthIn(el);
      // the room after the prefix; a pixel to spare, since a canvas and the page round differently
      const room = el.clientWidth - (lead.current ? width(lead.current.textContent ?? '') : 0) - 1;
      const next = fitPath(pathForms(path), (f) => width(formText(f)) <= room);
      setForm(next);
      setCut(width(formText(next)) > room);
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    // the web font arrives after the first paint, and its letters are not the fallback's width
    document.fonts?.addEventListener?.('loadingdone', fit);
    return () => { watch.disconnect(); document.fonts?.removeEventListener?.('loadingdone', fit); };
  }, [key, wrap, prefix]); // eslint-disable-line react-hooks/exhaustive-deps

  if (wrap) return <span className={className}>{prefix}<Names form={path} /></span>;
  const shortened = cut || formText(form) !== formText(path);
  // a replay of a session masks text, not attributes: her section names never go into one
  const full = shortened && !replayOn() ? fullPathText(path) : undefined;
  return (
    <span ref={box} className={cx('mb-path', className)} title={full} data-full={full}>
      <span ref={lead} hidden>{prefix}</span>
      {cut
        // only the name remains: it wraps with the prefix as one paragraph (two lines, then «…»)
        ? <span className="line-clamp-2 break-words" aria-hidden="true">{prefix}<bdi data-path="">{path[path.length - 1]}</bdi></span>
        : (
          <span className="block overflow-hidden whitespace-nowrap" aria-hidden={shortened || undefined}>
            {prefix}<span data-path=""><Names form={form} /></span>
          </span>
        )}
      {shortened && <span className="sr-only">{prefix}<Names form={path} /></span>}
    </span>
  );
}
