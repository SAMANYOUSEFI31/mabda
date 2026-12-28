/**
 * What a report about a fault may say (decisions §۱۶۲). It keeps what is known to be the program's and nothing else: a message is stored
 * only as one of the forms written here, with «…» where the form has a variable part. What matches no form is stored as `UNKNOWN`. So a
 * person's words cannot pass, however a library quotes them, and a new library cannot open a hole: at worst its message is not known yet.
 *
 * One rule for the page (src/services/errorReport.ts) and the server (server/diagnostics.ts). The page cleans before sending, the server
 * again because it does not trust the page. In a form: `*` is any text and is dropped; `#` is a number of up to six digits and is kept;
 * `@` is a name in our own database («thoughts.id») and `$` a name of the browser («appendChild»), both kept. Use the last three only
 * where the engine itself fills the place.
 */
export const UNKNOWN = 'پیام ناشناخته';

/** what the browsers, React and our own page say. The first that fits is taken, so the exact ones stand before the loose ones */
export const PAGE_FORMS: readonly string[] = [
  'not stored', 'one act of this space at a time',
  UNKNOWN,
  // ours (server/diagnostics.test.ts fails when a message we throw has no form)
  'create failed', 'node delete failed', 'node op failed', 'step failed', 'non-error thrown', 'cycle in deliverable dependencies',
  'useToast must be used inside <ToastProvider>', 'useAiStatus must be used inside <AiStatusProvider>',
  'این فایل JSON معتبر نیست.', 'این فایل یک بوم JSON Canvas نیست.',
  'Thought identity is required before promotion.', 'The selected Knowledge type does not match this Thought.',
  // React
  'Minified React error ##*', 'Rendered more hooks than during the previous render*', 'Rendered fewer hooks than expected*',
  'Maximum update depth exceeded*', 'Too many re-renders*', 'Invalid hook call*', 'Objects are not valid as a React child*', 'Element type is invalid*',
  // the network and the pieces of the app
  'Failed to fetch dynamically imported module*', 'error loading dynamically imported module*', 'Importing a module script failed*', 'Unable to preload CSS for *',
  '* is not a valid JavaScript MIME type*', 'Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource*', 'network error', 'fetch failed',
  'Script error*', 'signal is aborted without reason', 'The user aborted a request*', 'The operation was aborted*', 'This operation was aborted', 'Fetch is aborted',
  // the page and the browser's own stores
  'Failed to execute \'$\' on \'$\': The node to be removed is not a child of this node*', 'Failed to execute \'$\' on \'$\': The node before which the new node is to be inserted is not a child of this node*',
  'Failed to execute \'$\' on \'$\': The new child element contains the parent*', 'Failed to execute \'$\' on \'$\': * is not a valid selector*', 'Failed to execute \'$\' on \'$\': * exceeded the quota*',
  'Failed to execute \'$\' on \'$\': * could not be cloned*', 'Failed to execute \'$\' on \'$\': parameter # is not of type *', 'Failed to execute \'$\' on \'$\': # argument* required, but only # present*',
  'Failed to execute \'$\' on \'$\'*', 'Failed to construct \'$\'*', 'Failed to read the \'$\' property from \'$\'*', 'Failed to set the \'$\' property on \'$\'*',
  'The object can not be found here*', 'The operation is insecure*', 'The quota has been exceeded*', '* could not be cloned*', 'Document is not focused*', 'Write permission denied*',
  'The request is not allowed by the user agent or the platform in the current context*', 'ResizeObserver loop completed with undelivered notifications*', 'ResizeObserver loop limit exceeded',
  'signal timed out', 'Could not resolve * as a font*', 'Failed to register a ServiceWorker*', 'Invalid URL', 'Invalid URL: *',
  // JSON
  'Unexpected end of JSON input', 'Unexpected token *', 'Unexpected non-whitespace character after JSON*', 'Unterminated string in JSON*', 'Bad control character in string literal in JSON*',
  'Expected * in JSON at position *', 'JSON Parse error: *', 'JSON.parse: *', '* is not valid JSON', 'Converting circular structure to JSON*',
  // the language: Chrome, Safari, Firefox
  'Cannot read properties of undefined (reading *)', 'Cannot read properties of null (reading *)', 'Cannot set properties of undefined (setting *)', 'Cannot set properties of null (setting *)',
  'Cannot destructure property * of * as it is undefined*', 'Cannot destructure property * of * as it is null*', 'Cannot destructure * as it is undefined*', 'Cannot destructure * as it is null*',
  'undefined is not an object*', 'null is not an object*', 'Can\'t find variable: *', 'Attempted to assign to readonly property*', 'Right side of assignment cannot be destructured',
  'can\'t access property *, * is undefined', 'can\'t access property *, * is null', 'can\'t access lexical declaration * before initialization', 'too much recursion',
  'Cannot access * before initialization', 'Cannot convert undefined or null to object', 'Cannot convert * to a BigInt', 'Cannot mix BigInt and other types*', 'Assignment to constant variable*',
  'Cannot assign to read only property * of *', 'Cannot add property *, object is not extensible', 'Cannot delete property * of *', 'Class constructor * cannot be invoked without *',
  'Maximum call stack size exceeded*', 'Invalid array length', 'Invalid string length', 'Invalid time value', 'Invalid Date', 'Invalid count value: *', 'Invalid regular expression*',
  'Reduce of empty array with no initial value', 'URI malformed', 'Invalid language tag: *', 'Incorrect locale information provided', 'toFixed() digits argument must be between # and #',
  'Iterator value * is not an entry object', 'Cannot convert a Symbol value to a string', 'Do not know how to serialize a BigInt', 'Value * out of range for *', 'The normalization form should be one of *',
  'Object.defineProperty called on non-object', 'Cannot create proxy with a non-object*', 'Invalid value used as weak map key', 'Invalid value used in weak set',
  '* is not a function or its return value is not iterable', '* is not a function*', '* is not iterable*', '* is not a constructor*', '* is not defined', '* is not an object*', '* is undefined', '* is null',
];

const VARIABLE: Record<string, string> = { '*': '[^]*?', '$': '([A-Za-z]\\w{0,40})', '#': '(\\d{1,6})', '@': '([a-z][a-z0-9_]*(?:\\.[a-z][a-z0-9_]*)?(?:, [a-z][a-z0-9_]*(?:\\.[a-z][a-z0-9_]*)?)*)' };
/** `##` is a number sign and then a number, as React writes its error codes */
const partsOf = (form: string): string[] => form.replace('##', '\u0000#').split(/([*#@$])/);
const readers = new Map<string, RegExp>();
const readerOf = (form: string): RegExp => {
  let re = readers.get(form);
  if (!re) readers.set(form, re = new RegExp(`^${partsOf(form).map((p) => VARIABLE[p] ?? p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('\u0000', '#')).join('')}$`));
  return re;
};

/** the form a message has, in the form's own words; never a piece of the message, but a number or a name in code where the form keeps one */
export function scrubMessage(v: unknown, forms: readonly string[] = PAGE_FORMS): string {
  if (typeof v !== 'string') return UNKNOWN;
  const said = v.trim().slice(0, 600);
  for (const form of forms) {
    const m = readerOf(form).exec(said);
    if (!m) continue;
    let kept = 0;
    return partsOf(form).map((p) => (p === '*' ? '…' : p === '#' || p === '@' || p === '$' ? m[++kept] : p.replace('\u0000', '#'))).join('');
  }
  return UNKNOWN;
}

/** «at fn (file:line:col)», «at file:line:col», «fn@file:line:col»: a name of the code, a file of the code, a place in it */
const PLACE = /^(?:at (?:([\w$.<>[\] ]{1,90}) \()?|([\w$.<>/*]{0,90})@)((?:https?:\/\/[\w.:-]+|file:\/\/)?\/[\w@.+~/-]*\.(?:[cm]?js|tsx?)|node:[\w/]+)(?:\?[^\s():]*)?:(\d{1,7})(?::(\d{1,7}))?\)?$/;

/** where in the code it broke: the lines that are a place, each written again from its parts. Browsers put the message at the head of the
 *  stack; no line of it is a place */
export function scrubStack(v: unknown, maxLines = 12): string | undefined {
  if (typeof v !== 'string' || !v) return undefined;
  const lines: string[] = [];
  for (const l of v.split('\n')) {
    const m = PLACE.exec(l.trim());
    if (!m) continue;
    const fn = m[1] ?? m[2], at = `${m[3]}:${m[4]}${m[5] ? `:${m[5]}` : ''}`;
    lines.push(fn ? `at ${fn} (${at})` : `at ${at}`);
    if (lines.length === maxLines) break;
  }
  return lines.length ? lines.join('\n') : undefined;
}

/** a page path without query or hash (an invite code lives in the hash; search text could live in the query) */
export const scrubPath = (v: unknown): string | undefined =>
  (typeof v === 'string' && v.startsWith('/') ? v.split(/[?#]/)[0].replace(/[^\x20-\x7E]+/g, '…').slice(0, 120) : undefined);

/** the type of an error: a name in code, else «Error» */
export const scrubName = (v: unknown): string => (typeof v === 'string' && /^[A-Za-z][A-Za-z0-9_.]{0,59}$/.test(v) ? v : 'Error');
