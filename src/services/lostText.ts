/**
 * What the person had written in a part of the page that broke while drawing. React takes that part away with the text in it,
 * so the boundary reads every field just BEFORE the page changes and, after it, keeps the texts whose field is gone. Nothing is
 * stored and nothing is sent: the text is shown back to her, to copy (docs/current/flows/saving-and-offline.md).
 */
const TYPED = new Set(['', 'text', 'tel', 'url', 'email', 'number']); // a search or a password is not a writing to give back

type Field = HTMLInputElement | HTMLTextAreaElement;
export type FieldsNow = Array<{ field: Field; text: string }>;

export function fieldsNow(root: ParentNode = document): FieldsNow {
  return [...root.querySelectorAll<Field>('textarea, input')]
    .filter((f) => !f.readOnly && !f.disabled && (f.tagName === 'TEXTAREA' || TYPED.has(f.getAttribute('type') ?? '')))
    .map((field) => ({ field, text: field.value }))
    .filter((x) => x.text.trim() !== '');
}

/** the texts whose field left the page, each once, in the order they stood */
export const lostTexts = (before: FieldsNow): string => [...new Set(before.filter((x) => !x.field.isConnected).map((x) => x.text))].join('\n\n');
