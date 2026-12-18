// Variants of a recipe ("פשטידת בצל" from "פשטידת חצילים", "טבעוני"): the page's "גרסה" picker shows
// one at a time. A variant keeps one entry per step of the recipe, saying only what changes there:
// a new instruction, ingredients replaced or removed (by their place in the step), and ingredients
// only it adds. Stored that way (here, in Convex and in the built pages); written as text keys in the
// YAML (readVariants / variantsYaml), where a key is a line's text as the base recipe shows it.
import { scale, type Amount } from './scale';
import { MAX_TITLE } from '../../convex/validators';

export interface Step { do: Amount; add: Amount[] }
export interface VariantStep {
  do?: Amount;
  swap?: { i: number; to: Amount | null }[]; // the step's ingredient i, replaced, or removed (null)
  extra?: Amount[]; // after the step's own ingredients
}
export interface Variant { name: string; title?: string; steps: VariantStep[] }

export const BASE_NAME = 'רגיל'; // the base recipe in the picker, unless the recipe names it
export const MAX_VARIANTS = 5;

// A line as the base recipe shows it, the way keys are written
export const plain = (a: Amount) => scale(a, 1).replace(/[⁦-⁩]/g, '').trim().replace(/\s+/g, ' ');

export function applyVariant(steps: Step[], variant: Variant | undefined): Step[] {
  if (!variant) return steps;
  return steps.map((s, k) => {
    const c = variant.steps[k] ?? {};
    const add = s.add.flatMap((a, i) => {
      const swap = c.swap?.find((x) => x.i === i);
      return swap ? (swap.to === null ? [] : [swap.to]) : [a];
    });
    return { do: c.do ?? s.do, add: [...add, ...(c.extra ?? [])] };
  });
}

// Recipes from before variants carried a "vegan" form on an amount: read them as a "טבעוני" variant
export function variantsOf(steps: Step[], variants: Variant[] | undefined): Variant[] {
  if (variants?.length) return variants;
  const vegan = (a: Amount) => (typeof a === 'string' ? undefined : a.vegan);
  if (!steps.some((s) => [s.do, ...s.add].some(vegan))) return [];
  return [{
    name: 'טבעוני',
    steps: steps.map((s) => {
      const swap = s.add.flatMap((a, i) => (vegan(a) ? [{ i, to: vegan(a)! }] : []));
      return { ...(vegan(s.do) && { do: vegan(s.do) }), ...(swap.length && { swap }) };
    }),
  }];
}

// Every ingredient any variant uses, for the search
export const variantIngredients = (variants: Variant[]) =>
  variants.flatMap((v) => v.steps.flatMap((c) => [...(c.swap ?? []).flatMap((x) => (x.to ? [x.to] : [])), ...(c.extra ?? [])]));

// --- The YAML block --------------------------------------------------------------------------------

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]++;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length];
}

const quote = (s: string) => `"${s}"`;

// A line of the recipe: an instruction (i = -1) or an ingredient
interface Spot { k: number; i: number; text: string }

function spots(steps: Step[]): Spot[] {
  return steps.flatMap((s, k) => [{ k, i: -1, text: plain(s.do) }, ...s.add.map((a, i) => ({ k, i, text: plain(a) }))]);
}

function notFound(text: string, all: Spot[], where: string): Error {
  const near = all.map((s) => s.text).filter((t, n, a) => a.indexOf(t) === n)
    .map((t) => [t, distance(text, t)] as const).sort((x, y) => x[1] - y[1])[0];
  const hint = near && near[1] <= Math.max(2, text.length / 3) ? ` אולי התכוונת ל${quote(near[0])}?` : '';
  return new Error(`${where}: לא נמצא ${quote(text)} במתכון.${hint}`);
}

// A step by its number ("3") or its instruction's text
function stepOf(key: string, steps: Step[], all: Spot[], where: string): number {
  if (/^\d+$/.test(key.trim())) {
    const k = Number(key) - 1;
    if (k < 0 || k >= steps.length) throw new Error(`${where}: אין שלב ${key} במתכון`);
    return k;
  }
  const found = all.filter((s) => s.i === -1 && s.text === key.trim());
  if (!found.length) throw notFound(key.trim(), all.filter((s) => s.i === -1), where);
  if (found.length > 1) throw new Error(`${where}: יש כמה שלבים ${quote(key.trim())}. כתבו את מספר השלב במקום`);
  return found[0].k;
}

// The lines a key names: every line with that text, or "<step> / <text>" for one step only
function linesOf(key: string, steps: Step[], all: Spot[], where: string): Spot[] {
  const text = key.trim().replace(/\s+/g, ' ');
  const whole = all.filter((s) => s.text === text);
  if (whole.length) return whole;
  const cut = text.indexOf(' / ');
  if (cut > 0) {
    const k = stepOf(text.slice(0, cut), steps, all, where);
    const line = text.slice(cut + 3).trim();
    const inStep = all.filter((s) => s.k === k && s.text === line);
    if (inStep.length) return inStep;
    throw notFound(line, all.filter((s) => s.k === k), `${where} (שלב ${k + 1})`);
  }
  throw notFound(text, all, where);
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The `variants` block of a recipe's YAML, resolved against its steps. `value` reads a replacement or an
 *  added line (a string is kept as it is: the editor and the build each read plain lines their own way). */
export function readVariants(raw: unknown, steps: Step[], value: (v: unknown, where: string) => Amount): Variant[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw new Error('variants צריך להיות רשימה של גרסאות');
  if (raw.length > MAX_VARIANTS) throw new Error(`אפשר עד ${MAX_VARIANTS} גרסאות`);
  const all = spots(steps);
  const names = new Set<string>();
  return raw.map((v, n) => {
    if (!isObject(v)) throw new Error(`גרסה ${n + 1}: צריך name, ואחריו replace, remove או add`);
    const name = typeof v.name === 'string' || typeof v.name === 'number' ? String(v.name).trim() : '';
    if (!name) throw new Error(`גרסה ${n + 1}: חסר שם (name)`);
    if (names.has(name)) throw new Error(`יש שתי גרסאות בשם ${quote(name)}`);
    names.add(name);
    const where = `בגרסה ${quote(name)}`;
    const out: VariantStep[] = steps.map(() => ({}));

    if (v.replace != null) {
      if (!isObject(v.replace)) throw new Error(`${where}: replace צריך שורות של "מה שהיה: מה שבמקומו"`);
      for (const [key, to] of Object.entries(v.replace)) {
        for (const s of linesOf(key, steps, all, where)) {
          const amount = value(to, `${where}, ${quote(key)}`);
          if (s.i === -1) out[s.k].do = amount;
          else (out[s.k].swap ??= []).push({ i: s.i, to: amount });
        }
      }
    }
    if (v.remove != null) {
      for (const key of [v.remove].flat()) {
        for (const s of linesOf(String(key), steps, all, where)) {
          if (s.i === -1) throw new Error(`${where}: אי אפשר להסיר הוראה (${quote(s.text)}). אפשר להחליף אותה`);
          const swaps = (out[s.k].swap ??= []);
          if (swaps.some((x) => x.i === s.i)) throw new Error(`${where}: ${quote(s.text)} גם מוחלף וגם מוסר`);
          swaps.push({ i: s.i, to: null });
        }
      }
    }
    if (v.add != null) {
      if (!isObject(v.add)) throw new Error(`${where}: add צריך שורות של "שלב: [מצרכים]"`);
      for (const [key, items] of Object.entries(v.add)) {
        const k = stepOf(key, steps, all, where);
        for (const item of [items].flat()) (out[k].extra ??= []).push(value(item, `${where}, ${quote(key)}`));
      }
    }
    const title = typeof v.title === 'string' ? v.title.trim() : '';
    if (title.length > MAX_TITLE) throw new Error(`${where}: השם ארוך מדי (${title.length} תווים, ואפשר עד ${MAX_TITLE})`);
    return { name, ...(title && { title }), steps: out };
  });
}

/** Variants as the YAML block (the inverse of readVariants). `value` writes a replacement: a plain line where
 *  that reads back the same, the full amount otherwise. */
export function variantsYaml(variants: Variant[], steps: Step[], value: (a: Amount) => unknown): Record<string, unknown>[] {
  const all = spots(steps);
  const count = (t: string) => all.filter((s) => s.text === t).length;
  const stepKey = (k: number) => {
    const t = plain(steps[k].do);
    return all.filter((s) => s.i === -1 && s.text === t).length === 1 ? t : String(k + 1);
  };
  const lineKey = (k: number, i: number) => {
    const t = plain(i === -1 ? steps[k].do : steps[k].add[i]);
    return count(t) === 1 ? t : `${stepKey(k)} / ${t}`;
  };
  return variants.map((v) => {
    const replace: Record<string, unknown> = {};
    const remove: string[] = [];
    const add: Record<string, unknown[]> = {};
    v.steps.forEach((c, k) => {
      if (k >= steps.length) return;
      if (c.do !== undefined) replace[lineKey(k, -1)] = value(c.do);
      for (const x of c.swap ?? []) {
        if (x.i >= steps[k].add.length) continue;
        if (x.to === null) remove.push(lineKey(k, x.i));
        else replace[lineKey(k, x.i)] = value(x.to);
      }
      if (c.extra?.length) add[stepKey(k)] = c.extra.map(value);
    });
    return {
      name: v.name,
      ...(v.title && { title: v.title }),
      ...(Object.keys(replace).length && { replace }),
      ...(remove.length && { remove }),
      ...(Object.keys(add).length && { add }),
    };
  });
}

// The owner's recipe files: a replacement is written like any amount there (a plain string never doubles)
export const ownVariants = (raw: unknown, steps: Step[]) =>
  readVariants(raw, steps, (v, where) => {
    if (typeof v === 'string' || (v && typeof v === 'object' && !Array.isArray(v))) return v as Amount;
    if (typeof v === 'number') return String(v);
    throw new Error(`${where}: צריך להיות שורת טקסט`);
  });
