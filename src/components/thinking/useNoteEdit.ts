import { useState } from 'react';

/** a note opened for editing in its own place (a card on the canvas, a row under a section): `base` is the version she opened; `noteId` where `id` is the card's */
export interface NoteEdit { id: string; noteId?: string; text: string; base?: string; saving?: boolean }

/**
 * One note being edited in place. From «ذخیره» to the answer the words stand still (`saving`), and the answer closes this very edit: not
 * another note she opened meanwhile (docs/decisions §۱۵۹). A refusal gives the same words back to go on with.
 */
export function useNoteEdit(onSave: (e: NoteEdit) => Promise<boolean>) {
  const [editing, setEditing] = useState<NoteEdit | null>(null);
  const save = async () => {
    if (!editing || editing.saving || !editing.text.trim()) return;
    const mine = { ...editing, saving: true };
    setEditing(mine);
    let ok = false;
    try { ok = await onSave(mine); } finally { setEditing((cur) => (cur !== mine ? cur : ok ? null : editing)); }
  };
  return {
    editing, save, start: (e: Omit<NoteEdit, 'saving'>) => setEditing(e),
    /** what is on its way does not change: written on, it would be another edit, and the answer would no longer find it to close */
    write: (text: string) => setEditing((cur) => (!cur || cur.saving ? cur : { ...cur, text })),
    cancel: () => setEditing(null),
  };
}
