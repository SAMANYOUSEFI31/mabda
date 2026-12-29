/**
 * The shape of what is sent to the server: which fields, and what kind of thing each one is (docs/decisions §۱۵۶; the table: contract.ts).
 *
 * One description gives two things: the TypeScript type both sides are written against, and the check at the server's door. It says only the
 * KIND of a thing (a text, a number, a list …). Whether the value is a good one (an empty title, a day that is no day) is the rule of the
 * act itself, which answers in words about that field.
 */
export interface Shape<T> {
  /** where it does not fit, as a path of field names; nothing when it fits */
  misfit(v: unknown, at: string): string | undefined;
  /** may be left out */
  mayMiss?: true;
  /** `null` has no meaning here: it says the same as leaving the field out. JSON has no «undefined», and a number that is no number travels as `null` */
  noNull?: true;
  /** only for the type system */
  readonly is?: T;
}
export type Of<S> = S extends Shape<infer T> ? T : never;

const kind = <T,>(ok: (v: unknown) => boolean): Shape<T> => ({ misfit: (v, at) => (ok(v) ? undefined : at) });
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export const text = kind<string>((v) => typeof v === 'string');
/** a text that names one of a few things; whether it is one of them is asked by the act, which can say what is wrong with it */
export const word = <T extends string>() => text as unknown as Shape<T>;
export const num = kind<number>((v) => typeof v === 'number');
export const flag = kind<boolean>((v) => typeof v === 'boolean');
/** a thing looked at by the act itself, field by field, before it is stored: nothing is promised about it here */
export const loose = <T,>() => kind<T>(() => true);
export const listOf = <T,>(one: Shape<T>): Shape<T[]> => ({
  misfit: (v, at) => { if (!Array.isArray(v)) return at; for (const [i, x] of v.entries()) { const bad = one.misfit(x, `${at}[${i}]`); if (bad) return bad; } return undefined; },
});
export const orNull = <T,>(one: Shape<T>): Shape<T | null> => ({ misfit: (v, at) => (v === null ? undefined : one.misfit(v, at)) });
export type Missable<T> = Shape<T> & { mayMiss: true };
const orNothing = <T,>(one: Shape<T>): Shape<T> => ({ misfit: (v, at) => (v === undefined ? undefined : one.misfit(v, at)), ...(one.misfit(null, '?') === undefined ? {} : { noNull: true }) });
export const opt = <T,>(one: Shape<T>): Missable<T> => ({ ...orNothing(one), mayMiss: true });

/** the page always says it; when it is missing, the act itself says in words what she has to choose, so the door leaves it to the act */
export const asked = orNothing;

type Fields = Record<string, Shape<unknown>>;
type MissableOf<F> = { [K in keyof F]: F[K] extends { mayMiss: true } ? K : never }[keyof F];
type Flat<T> = { [K in keyof T]: T[K] };
export type FieldsOf<F> = Flat<{ [K in Exclude<keyof F, MissableOf<F>>]: Of<F[K]> } & { [K in MissableOf<F>]?: Of<F[K]> }>;
/** a `null` that says nothing is taken out of what was sent, so the act has one way to read «not said» */
export const fields = <F extends Fields>(f: F): Shape<FieldsOf<F>> => ({
  misfit: (v, at) => {
    if (!isRecord(v)) return at;
    for (const [k, one] of Object.entries(f)) if (one.noNull && Object.hasOwn(v, k) && v[k] === null) delete v[k];
    for (const [k, one] of Object.entries(f)) { const bad = one.misfit(Object.hasOwn(v, k) ? v[k] : undefined, at ? `${at}.${k}` : k); if (bad) return bad; }
    return undefined;
  },
});
/** a whole record the page got from the server and sends back: these fields must be there, the rest is its type's */
export const recordOf = <T,>(needs: { [K in keyof T]?: Shape<NonNullable<T[K]>> }): Shape<T> => ({ misfit: fields(needs as Fields).misfit });
