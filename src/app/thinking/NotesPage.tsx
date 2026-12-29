/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** «یادداشت»: every note and file of the space, kept as it is (decisions §۱۷۶). */

import { PageHead } from '../../ui';
import { NotesList } from './NotesList';
import type { NotesListProps } from './NotesList';
import type { ReadyScope } from '../shared';

export type NotesPageProps = Omit<NotesListProps, 'within'> & Pick<ReadyScope, 'currentWorkspace'>;

export function NotesPage(p: NotesPageProps) {
  return (
    <div className="mb-page-frame space-y-stack-lg">
      <PageHead
        title="یادداشت" context={p.currentWorkspace.name}
        info={{ term: 'یادداشت', text: 'متنی که همان‌طور که هست نگه داشته‌ای، مثل صورت‌جلسه یا یک پیام، و فایل‌ها. هر خطش بعداً می‌تواند فکر شود یا به مبنا برود؛ خود یادداشت می‌ماند.' }}
        tools={<span id="notes-filter-slot" className="contents" />}
        more={p.data.files.length ? [{ label: 'فایل‌ها', icon: 'Paperclip', onSelect: () => p.setFilesOpen(true) }] : []}
      />
      <NotesList {...p} />
    </div>
  );
}
