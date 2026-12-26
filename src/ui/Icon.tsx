import type { SVGProps } from 'react';
import {
  X, TriangleAlert, OctagonAlert, Info, ChevronDown, ChevronUp, ChevronLeft, ChevronRight,
  LoaderCircle, Minus, ArrowLeft, ArrowRight, Plus, Flame, Search, Trash2, Bell, CalendarDays, ChartColumn,
  User, Settings, Ellipsis, Copy, Inbox, Pencil, Share2,
  // Extra names the Mabda app needs (all from lucide).
  Menu, Building2, MessageSquare, Network, Palette, Tag as TagIcon, Shield,
  CreditCard, TrendingUp, Target, Send, RefreshCw, Eye, Lock, Layers, Table2,
  History, Wallet, Undo2, Clock, FolderTree, Link2, Archive, CircleDot,
  ZoomIn, ZoomOut, Maximize, Workflow,
  Globe, StickyNote, Keyboard, Redo2, Minimize2, PanelRight, PanelLeft, Map as MapIcon, Filter, SlidersHorizontal, Fullscreen, PictureInPicture2, CornerDownLeft,
  SunMoon, RotateCcw, Compass, Gauge, ChevronsUpDown, Circle, Signpost, Binoculars,
  // one icon, one meaning (docs/current/design/system/iconography.md «یک آیکن، یک معنا»)
  CircleDashed, FlaskConical, Replace, Footprints, GitCompareArrows, Combine, Library,
  MapPin, GraduationCap, Move, Split, FolderPlus, CopyPlus, ArrowDownFromLine, Paperclip, Hash, Printer, Code, SearchCheck,
  Shapes, EyeOff, Ban, Focus, LayoutTemplate, Users, ScanSearch, FileX, LayoutGrid, CalendarCheck, CalendarX, Bookmark, ListPlus,
  Heading, Bold, Table, SquareCode, ListIndentIncrease, ListIndentDecrease, BookOpenText, Presentation,
  ExternalLink, Download, Upload, FolderInput, PackageOpen, LogOut, BookUp,
  createLucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cx } from './cx.ts';

/**
 * Icons that move a PART of themselves (motion.md «آیکن و نشان»). Same drawing as lucide (ISC, v0.546), with a class on the one
 * stroke that carries the meaning, so CSS can move or write just that stroke. Nothing here moves unless an ancestor asks for it:
 *  · `mb-ink`  the stroke that is «written in» (pathLength 1): the door of the house, the glass of the bulb, the spine of the book,
 *              the fold of the box when a destination becomes the current one; the tick of a check when something is done.
 */
const ink = { className: 'mb-ink', pathLength: '1' } as const;
// «خانه»: the door swings open on its hinge and closes behind you
const InkHouse = createLucideIcon('house', [
  ['path', { d: 'M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', key: 'r6nss1' }],
  ['path', { d: 'M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8', key: '5wwlr5', className: 'mb-door' }],
]);
// «فکر»: the bulb lights: four short rays are drawn out from it and fade (they are not there otherwise)
const ray = { className: 'mb-ray', pathLength: '1' } as const;
const InkLightbulb = createLucideIcon('lightbulb', [
  ['path', { d: 'M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5', key: '1gvzjb' }],
  ['path', { d: 'M9 18h6', key: 'x1upvd' }],
  ['path', { d: 'M10 22h4', key: 'ceow96' }],
  ['path', { d: 'M3.6 8.5H1.6', key: 'mb-ray-1', ...ray }],
  ['path', { d: 'M20.4 8.5h2', key: 'mb-ray-2', ...ray }],
  ['path', { d: 'M5 3.4 3.6 2', key: 'mb-ray-3', ...ray }],
  ['path', { d: 'M19 3.4 20.4 2', key: 'mb-ray-4', ...ray }],
]);
// «حقیقت» is read: when it becomes the current place a page turns, the left leaf lifting over the spine to the right, the way a
// Persian book is read. The leaf (`mb-turn`) is a copy of the left page's outline, invisible except while it turns.
const InkBookOpen = createLucideIcon('book-open', [
  ['path', { d: 'M12 7v14', key: '1akyts' }],
  ['path', { d: 'M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z', key: 'ruj8y' }],
  ['path', { d: 'M12 7a4 4 0 0 0-4-4H3a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h6a3 3 0 0 1 3 3', key: 'mb-leaf', className: 'mb-turn' }],
]);
const InkCheck = createLucideIcon('check', [['path', { d: 'M20 6 9 17l-5-5', key: '1gmf2c', ...ink }]]);
const InkCircleCheck = createLucideIcon('circle-check', [
  ['circle', { cx: '12', cy: '12', r: '10', key: '1mglay' }],
  ['path', { d: 'm9 12 2 2 4-4', key: 'dzmm74', ...ink }],
]);
// the two lists are drawn for an RTL text: the marker on the right, the lines to its left (lucide draws them LTR). Digits are
// never mirrored, so «۱ ۲» is drawn again, not flipped (HIG «Right to left»: numbers keep their shape)
const ListRtl = createLucideIcon('list-rtl', [
  ['path', { d: 'M21 6h.01', key: 'd1' }], ['path', { d: 'M21 12h.01', key: 'd2' }], ['path', { d: 'M21 18h.01', key: 'd3' }],
  ['path', { d: 'M3 6h13', key: 'l1' }], ['path', { d: 'M3 12h13', key: 'l2' }], ['path', { d: 'M3 18h13', key: 'l3' }],
]);
// the numbers are the ones she writes, «۱» and «۲» (Persian digits, src/ui/format.ts), drawn in the same 1.75 round stroke: «1 2» in a
// Persian list's toolbar was the one Latin numeral left in the interface
const ListOrderedRtl = createLucideIcon('list-ordered-rtl', [
  ['path', { d: 'M3 6h10', key: 'l1' }], ['path', { d: 'M3 12h10', key: 'l2' }], ['path', { d: 'M3 18h10', key: 'l3' }],
  ['path', { d: 'M17.6 3.6c.9 1.1 1.3 2.9 1.3 6.4', key: 'fa1' }],
  ['path', { d: 'M18.8 20.6c0-2.3-.3-4.3-1.1-6.4M17.7 14.2c.8 1 1.7.9 2-.4', key: 'fa2' }],
]);
// a quotation in a Persian text has its bar on the RIGHT, where the lines start (lucide draws it on the left, for LTR); drawn
// again rather than flipped, like the lists above
const TextQuoteRtl = createLucideIcon('text-quote-rtl', [
  ['path', { d: 'M7 5h14', key: 'q1' }], ['path', { d: 'M3 12h13', key: 'q2' }], ['path', { d: 'M3 19h13', key: 'q3' }], ['path', { d: 'M21 12v7', key: 'qb' }],
]);
// the rest of the drawings that hold WRITING, written the way Persian is (the basis: iconography.md «آیکنی که نوشته در خود دارد»):
// a line of text starts at the right and its ragged end is on the left; a list's marker and a tree's root are on the right; a tick
// keeps its shape (it is a sign, not writing) and only moves to the line's start. Same strokes as lucide, placed again.
const ListChecksRtl = createLucideIcon('list-checks-rtl', [
  ['path', { d: 'M3 5h8', key: 'l1' }], ['path', { d: 'M3 12h8', key: 'l2' }], ['path', { d: 'M3 19h8', key: 'l3' }],
  ['path', { d: 'm15 7 2 2 4-4', key: 'c1' }], ['path', { d: 'm15 17 2 2 4-4', key: 'c2' }],
]);
const ListTreeRtl = createLucideIcon('list-tree-rtl', [
  ['path', { d: 'M16 5H3', key: 'l1' }], ['path', { d: 'M11 12H3', key: 'l2' }], ['path', { d: 'M11 19H3', key: 'l3' }],
  ['path', { d: 'M21 10a2 2 0 0 1-2 2h-3', key: 't1' }], ['path', { d: 'M21 5v12a2 2 0 0 1-2 2h-3', key: 't2' }],
]);
// «افزودن زیربخش»: one vertical trunk on the right (RTL) with a single horizontal branch to one sub-section folder
const SubSectionRtl = createLucideIcon('sub-section-rtl', [
  ['path', { d: 'M21 5v8a2 2 0 0 1-2 2h-2', key: 't' }],
  ['path', { d: 'M4 19a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1h3.1a1 1 0 0 1 .8.4l.8 1.2a1 1 0 0 0 .8.4H13a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1Z', key: 'f' }],
]);
const ListPlusRtl = createLucideIcon('list-plus-rtl', [
  ['path', { d: 'M8 5h13', key: 'l1' }], ['path', { d: 'M13 12h8', key: 'l2' }], ['path', { d: 'M8 19h13', key: 'l3' }],
  ['path', { d: 'M6 9v6', key: 'p1' }], ['path', { d: 'M3 12h6', key: 'p2' }],
]);
const FileTextRtl = createLucideIcon('file-text-rtl', [
  ['path', { d: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z', key: 'f' }], ['path', { d: 'M14 2v4a2 2 0 0 0 2 2h4', key: 'fold' }],
  ['path', { d: 'M16 9h-2', key: 'l1' }], ['path', { d: 'M16 13H8', key: 'l2' }], ['path', { d: 'M16 17H8', key: 'l3' }],
]);
const InkOutput = createLucideIcon('output', [
  ['path', { d: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z', key: 'f' }],
  ['path', { d: 'M14 2v4a2 2 0 0 0 2 2h4', key: 'fold' }],
  ['path', { d: 'M16 12H8', key: 'l1' }],
  ['path', { d: 'M16 17H8', key: 'l2', ...ink }],
]);
const ScanTextRtl = createLucideIcon('scan-text-rtl', [
  ['path', { d: 'M3 7V5a2 2 0 0 1 2-2h2', key: 'a' }], ['path', { d: 'M17 3h2a2 2 0 0 1 2 2v2', key: 'b' }],
  ['path', { d: 'M21 17v2a2 2 0 0 1-2 2h-2', key: 'c' }], ['path', { d: 'M7 21H5a2 2 0 0 1-2-2v-2', key: 'd' }],
  ['path', { d: 'M17 8H9', key: 'l1' }], ['path', { d: 'M17 12H7', key: 'l2' }], ['path', { d: 'M17 16h-6', key: 'l3' }],
]);
// «منبع»: Persian quotes with «», not with the Latin “ (every quotation in Mabda's own text is «…»): one pair, open and close
const QuoteFa = createLucideIcon('quote-fa', [
  ['path', { d: 'm5.5 8-3.5 4 3.5 4', key: 'o1' }], ['path', { d: 'm9.5 8-3.5 4 3.5 4', key: 'o2' }],
  ['path', { d: 'm14.5 8 3.5 4-3.5 4', key: 'c1' }], ['path', { d: 'm18.5 8 3.5 4-3.5 4', key: 'c2' }],
]);
// «؟» as Persian writes it: the hook opens the other way (the Latin «?» mirrored, which is how the Persian mark is drawn), and its
// dot is Mabda's own reed-pen dot, the diamond of «نقطه» (Nuqta.tsx), filled with the icon's ink (docs/current/design/system/iconography.md
// «راهنما»; identity.md «نقطه»). The circle and the bubble are lucide's, unchanged.
const FA_HOOK = 'M14.91 9a3 3 0 0 0-5.83 1c0 2 3 3 3 3';
const FA_DOT = 'M12 15.75 13.4 17.15 12 18.55 10.6 17.15z';
const dot = { d: FA_DOT, fill: 'currentColor', stroke: 'none' } as const;
const CircleHelpFa = createLucideIcon('circle-help-fa', [
  ['circle', { cx: '12', cy: '12', r: '10', key: 'c' }], ['path', { d: FA_HOOK, key: 'h' }], ['path', { ...dot, key: 'd' }],
]);
const MessageCircleQuestionFa = createLucideIcon('message-circle-question-fa', [
  ['path', { d: 'M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719', key: 'b' }],
  ['path', { d: FA_HOOK, key: 'h' }], ['path', { ...dot, key: 'd' }],
]);

const ICONS = {
  Check: InkCheck, X, TriangleAlert, OctagonAlert, Info, CircleCheck: InkCircleCheck, ChevronDown, ChevronLeft, ChevronRight, LoaderCircle,
  Minus, ArrowLeft, Plus, Flame, Search, Trash2, Bell, House: InkHouse, CalendarDays, ChartColumn, User, Settings, Ellipsis,
  Copy, Inbox, Pencil, Share2, LogOut, ExternalLink,
  ChevronUp, ArrowRight, Menu, Download, Building2, MessageSquare, Lightbulb: InkLightbulb, Network, Palette, TagIcon,
  Shield, BookOpen: InkBookOpen, CreditCard, TrendingUp, FileText: FileTextRtl, Target, Package: InkOutput, Send, RefreshCw, Eye, Lock,
  Layers, Table2, Upload, History, Wallet, Undo2, Clock, FolderTree, ListChecks: ListChecksRtl, Link2, Archive,
  CircleDot, ZoomIn, ZoomOut, Maximize, Workflow,
  CircleHelp: CircleHelpFa, Globe, StickyNote, Keyboard, Redo2, Minimize2, PanelRight, PanelLeft, Map: MapIcon, Filter, SlidersHorizontal, Fullscreen, PictureInPicture2, CornerDownLeft,
  SunMoon, FolderInput, PackageOpen, RotateCcw, Compass, Gauge, ChevronsUpDown, Circle, Signpost, Binoculars,
  CircleDashed, FlaskConical, MessageCircleQuestion: MessageCircleQuestionFa, BookUp, Replace, Footprints, GitCompareArrows, Combine, ListTree: ListTreeRtl, Library,
  MapPin, GraduationCap, Move, Split, FolderPlus, SubSection: SubSectionRtl, CopyPlus, ArrowDownFromLine, ScanText: ScanTextRtl, Paperclip, Hash, Printer, Code, SearchCheck,
  Shapes, EyeOff, Ban, Focus, Quote: QuoteFa, LayoutTemplate, Users, ScanSearch, FileX, LayoutGrid, CalendarCheck, CalendarX, Bookmark, ListPlus: ListPlusRtl,
  Heading, Bold, List: ListRtl, ListOrdered: ListOrderedRtl, TextQuote: TextQuoteRtl, Table, SquareCode, ListIndentIncrease, ListIndentDecrease,
  BookOpenText, Presentation,
} as const;

export type IconName = keyof typeof ICONS;
export const ICON_NAMES = Object.keys(ICONS) as IconName[];
export type IconSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl';

/** px values mirror --icon-* tokens (lucide needs a number for the SVG box). */
const SIZE_PX: Record<IconSize, number> = { xs: 12, sm: 14, md: 16, lg: 20, xl: 24, '2xl': 32, '3xl': 48 };

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'name' | 'ref'> {
  name: IconName;
  size?: IconSize;
  /** write the icon's `mb-ink` stroke in once, as it appears: a check that says «done» (motion.md «آیکن و نشان») */
  draw?: boolean;
}

/**
 * true from the render where `on` turns true until it turns false again, but never on the first render: a thing that is already
 * current when the page opens is still; only a change the person caused gets the one-time movement (motion.md «بار اول بی‌حرکت»).
 */
export function useBecame(on: boolean): boolean {
  const first = useRef(true);
  const [became, setBecame] = useState(false);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setBecame(on);
  }, [on]);
  return became && on;
}

/** iconography.md «راست‌به‌چپ»: icons whose drawing says a direction in time or flow turn around in RTL (undo points back = right).
 *  Arrows and chevrons are chosen by meaning at each use (ChevronLeft = «forward» in Persian), so they are not in this list. */
const MIRRORED: ReadonlySet<string> = new Set(['Undo2', 'Redo2', 'Send', 'LogIn', 'LogOut', 'ListIndentIncrease', 'ListIndentDecrease']);

/** motion.md «پاسخ به نشانگر»: the «go» marks, each with the way it points. Pointing never moves a button's icon; at the end of a ROW,
 *  CARD or LINK a go mark leans 2px its own way (left / right), and a ▾ that opens something turns over while open (down). This map
 *  is the only place an icon's name meets its motion: the icon carries `data-go="<kind>"` and the CSS speaks only of kinds, never of
 *  names (iconMotion.test.ts). */
export type GoKind = 'left' | 'right' | 'down';
export const GO: Readonly<Partial<Record<IconName, GoKind>>> = {
  ArrowLeft: 'left', ChevronLeft: 'left', ArrowRight: 'right', ChevronRight: 'right', ChevronDown: 'down',
};
export const GOES: ReadonlySet<IconName> = new Set(Object.keys(GO) as IconName[]);

export function Icon({ name, size = 'md', className, draw, ...rest }: IconProps) {
  const Cmp = ICONS[name];
  if (!Cmp) return null;
  return <Cmp size={SIZE_PX[size]} strokeWidth={1.75} aria-hidden="true" data-draw={draw || undefined} data-go={GO[name]} className={cx('mb-icon', GOES.has(name) && 'mb-icon--go', MIRRORED.has(name) && 'mb-icon--mirror', className)} {...rest} />;
}

/** Status intent -> icon, mirrors the DS (icon + words, never color alone). */
export const STATUS_ICON = {
  info: 'Info',
  success: 'CircleCheck',
  warning: 'TriangleAlert',
  danger: 'OctagonAlert',
} as const satisfies Record<string, IconName>;
