/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * What she can do with an item: ONE list for the whole product (docs/decisions §۱۲۶). `ACTS` gives each act its one name and one icon;
 * `ITEM_ACTS` says which acts a kind of thing has and in what order; `WHEN` says which of them its STATE allows. A menu is never
 * written by hand: it is this list, with the place's own handlers (src/components/shared/itemMenu.ts), so the same thing offers the
 * same acts by the same names wherever it is met. Two items differ here only by what they are or by the state they are in.
 *
 * To add an act: a row in ACTS, its place in ITEM_ACTS, and its condition in WHEN if it has one. Typecheck then stops at every place
 * that shows the item until it either does the act or says why not (`notHere`).
 */

/** `asks`: something she has to choose before it happens that the name alone does not say, so its row ends with «…» (content.md rule 10) */
export interface ActWords { label: string; icon: string; asks?: true; danger?: true }

export const ACTS = {
  // the item itself
  edit: { label: 'ویرایش', icon: 'Pencil' },
  open: { label: 'باز کردن', icon: 'BookOpen' },
  // made from it, or what it turns into («تبدیل» = it stops being what it was)
  derive: { label: 'فکر تازه از این', icon: 'CopyPlus' },
  thinkAbout: { label: 'فکر دربارهٔ این', icon: 'Thought' },
  session: { label: 'کار در نشست', icon: 'NotebookPen' },
  options: { label: 'گزینه‌ها', icon: 'ListTree' },
  toSection: { label: 'تبدیل به بخش', icon: 'FolderPlus', asks: true },
  toNote: { label: 'تبدیل به یادداشت', icon: 'StickyNote' },
  toThought: { label: 'تبدیل به فکر', icon: 'Thought' },
  toBasis: { label: 'به مبنا', icon: 'BookUp', asks: true },
  // where it goes, what it was
  goSection: { label: 'رفتن به بخش', icon: 'FolderTree' },
  request: { label: 'درخواست برای ابزار دیگر', icon: 'PackageOpen' },
  history: { label: 'تاریخچه', icon: 'History' },
  versions: { label: 'نسخه‌های قبلی', icon: 'History' },
  // an output
  critique: { label: 'نقد و چک‌لیست', icon: 'SearchCheck' },
  rebuild: { label: 'بازسازی', icon: 'RefreshCw' },
  rerequest: { label: 'درخواست دوباره', icon: 'RefreshCw' },
  linkBasis: { label: 'وصل کردن', icon: 'Link2' },
  place: { label: 'بخش و برچسب', icon: 'TagIcon' },
  // an item of «مبنا»
  stopMonitor: { label: 'قطع پایش', icon: 'TrendingUp' },
  // a section
  thoughts: { label: 'فکرها', icon: 'Thought' },
  read: { label: 'خواندن با هم', icon: 'BookOpenText' },
  thread: { label: 'گفتگوی متمرکز', icon: 'MessageSquare' },
  addBasis: { label: 'مبنا', icon: 'BookOpen' },
  addThought: { label: 'فکر', icon: 'Thought' },
  addNote: { label: 'یادداشت', icon: 'StickyNote' },
  addOutput: { label: 'خروجی', icon: 'Package' },
  addFile: { label: 'فایل', icon: 'Upload' },
  addSection: { label: 'زیربخش', icon: 'SubSection' },
  coach: { label: 'مربی دانش', icon: 'GraduationCap' },
  saveTemplate: { label: 'ذخیره به‌عنوان قالب', icon: 'LayoutTemplate' },
  rename: { label: 'تغییر نام', icon: 'Pencil' },
  reorder: { label: 'جابه‌جایی و ترتیب', icon: 'Move', asks: true },
  // a card on a board
  pickMore: { label: 'افزودن به انتخاب', icon: 'SquareCheck' },
  pickLess: { label: 'برداشتن از انتخاب', icon: 'SquareCheck' },
  confirm: { label: 'تأیید', icon: 'Check', asks: true },
  unconfirm: { label: 'برگرداندن به پیشنهاد', icon: 'Undo2', asks: true },
  changeSection: { label: 'تغییر بخش', icon: 'Move', asks: true },
  makeSection: { label: 'ساخت بخش', icon: 'FolderPlus' },
  connect: { label: 'وصل کردن', icon: 'Link2' },
  around: { label: 'دور این مورد', icon: 'Focus' },
  onBoard: { label: 'گذاشتن روی بوم', icon: 'Presentation' },
  offBoard: { label: 'برداشتن از بوم', icon: 'Presentation' },
  // letting it go: aside (it is closed, her words stay) · archived (it comes back) · deleted
  setAside: { label: 'کنار گذاشتن', icon: 'Minus' },
  archive: { label: 'بایگانی', icon: 'Archive' },
  delete: { label: 'حذف', icon: 'Trash2', danger: true },
} as const satisfies Record<string, ActWords>;
export type ActId = keyof typeof ACTS;

interface Group { heading?: string; acts: readonly ActId[] }

/**
 * The acts of each kind of thing, in order: its own next step (a button where the row has room for one) · change it or make something from it · see it or send it · let it go. A line stands between
 * two groups. `card` is not a kind of thing but the board it stands on: what is done with a card, after the item's own acts.
 */
export const ITEM_ACTS = {
  thought: [{ acts: ['options', 'toBasis'] }, { acts: ['session'] }, { acts: ['edit', 'changeSection', 'derive', 'toSection', 'toNote'] }, { acts: ['goSection', 'request', 'history'] }, { acts: ['setAside'] }],
  note: [{ acts: ['edit', 'changeSection', 'toBasis', 'toThought', 'versions'] }, { acts: ['delete'] }],
  basis: [{ acts: ['open', 'changeSection', 'thinkAbout', 'stopMonitor'] }, { acts: ['archive'] }],
  output: [{ acts: ['edit', 'critique', 'rebuild', 'rerequest', 'thinkAbout', 'toBasis', 'linkBasis', 'place', 'versions'] }, { acts: ['archive', 'delete'] }],
  section: [
    { heading: 'این بخش', acts: ['thoughts', 'request', 'read', 'thread'] },
    { heading: 'افزودن', acts: ['addBasis', 'addThought', 'addNote', 'addOutput', 'addFile', 'addSection'] },
    { heading: 'مدیریت بخش', acts: ['coach', 'saveTemplate', 'rename', 'reorder'] },
    { acts: ['delete'] },
  ],
  card: [{ heading: 'روی بوم', acts: ['pickMore', 'pickLess', 'confirm', 'unconfirm', 'makeSection', 'connect', 'around', 'onBoard', 'offBoard'] }],
} as const satisfies Record<string, readonly Group[]>;
export type ItemKind = keyof typeof ITEM_ACTS;
export type ActOf<K extends ItemKind> = (typeof ITEM_ACTS)[K][number]['acts'][number];

/** what the acts of each kind depend on: facts about the item (or the board), never which page it is on */
export interface ItemState {
  /** `settles`: it can go to «مبنا» as it is (an assumption only by its review, §۵۸) · `choice`: an open decision · `plain`: nothing but words, so a note can hold all of it (noteRecord.onlyWords) · `relied`: an assumption she works on, which requests carry */
  thought: { open: boolean; settles: boolean; choice: boolean; plain: boolean; relied: boolean };
  /** `whole`: all of it could be one thought (noteRecord.wholeNote) · `asks`: nothing but thoughts, with an open question among them: each goes to «مبنا» on its own (§۱۷۲) */
  note: { whole: boolean; earlier: boolean; asks?: boolean };
  basis: { confirmed: boolean; monitored: boolean };
  /** `managed`: Mabda's own (frozen) AI can write it again */
  output: { stale: boolean; managed: boolean; critique: boolean; linked: boolean; earlier: boolean };
  /** `folded`: its «افزودن به مبنا» button has no room beside the title */
  section: { managed: boolean; folded: boolean };
  card: { many: boolean; picked: boolean; of: 'thought' | 'note' | 'basis' | 'other'; confirmed: boolean; free: boolean; placed: boolean };
}

/** the condition of an act; an act that is not here is always there */
export const WHEN: { [K in ItemKind]: { [A in ActOf<K>]?: (s: ItemState[K]) => boolean } } = {
  thought: {
    options: (s) => s.open && s.choice, toBasis: (s) => s.open && s.settles, session: (s) => s.open,
    edit: (s) => s.open, changeSection: (s) => s.open, derive: (s) => s.open, toSection: (s) => s.open, request: (s) => s.open,
    toNote: (s) => s.open && s.plain,
    // requests are built on an assumption she works on: it is reviewed («غلط بود»، «دیگر رویش کار نمی‌کنم»), never dropped in silence
    setAside: (s) => s.open && !s.relied,
  },
  note: { toBasis: (s) => !s.asks, toThought: (s) => s.whole, versions: (s) => s.earlier },
  // a thought about an item stands on what is settled; a proposal is answered instead
  basis: { thinkAbout: (s) => s.confirmed, stopMonitor: (s) => s.monitored },
  output: {
    critique: (s) => s.critique,
    // behind its basis, correcting it and asking again are the row's own visible steps, not lines of the menu too; the same for naming
    // the basis of one that rests on nothing yet
    edit: (s) => !s.stale, rebuild: (s) => s.managed && !s.stale, rerequest: (s) => !s.managed && !s.stale, linkBasis: (s) => s.linked,
    versions: (s) => s.earlier,
  },
  section: { thread: (s) => s.managed, addFile: (s) => s.managed, coach: (s) => s.managed, addBasis: (s) => s.folded },
  card: {
    pickMore: (s) => s.many && s.of !== 'other' && !s.picked, pickLess: (s) => s.many && s.picked,
    confirm: (s) => s.of === 'basis' && !s.confirmed, unconfirm: (s) => s.of === 'basis' && s.confirmed,
    makeSection: (s) => s.free && s.of === 'note', connect: (s) => s.of === 'basis',
    around: (s) => s.of === 'basis' && !s.many, onBoard: (s) => s.of === 'basis' && s.many && !s.placed, offBoard: (s) => s.many && s.placed,
  },
};

/** the groups of acts an item in this state has, empty ones left out */
export function actsOf<K extends ItemKind>(kind: K, state: ItemState[K]): Array<{ heading?: string; acts: Array<ActOf<K>> }> {
  const when = WHEN[kind] as Partial<Record<ActId, (s: ItemState[K]) => boolean>>;
  return (ITEM_ACTS[kind] as readonly Group[])
    .map((g) => ({ ...(g.heading ? { heading: g.heading } : {}), acts: g.acts.filter((a) => when[a]?.(state) ?? true) as Array<ActOf<K>> }))
    .filter((g) => g.acts.length > 0);
}

/** its name as a menu row: with «…» when something has to be chosen first. A button that opens a picker keeps the bare name */
export const actRow = (act: ActId): string => { const a: ActWords = ACTS[act]; return a.asks ? `${a.label}…` : a.label; };
